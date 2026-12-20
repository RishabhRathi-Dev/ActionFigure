#include <af/preview.hpp>
#include <af/body_session.hpp>
#include <af/jump.hpp>
#include <af/balance.hpp>

#include <algorithm>
#include <cmath>
#include <utility>

namespace af {
namespace {
Vec3 centroid(const BodyModel& model, const PointVectors& points) noexcept {
    Vec3 result{};
    for (std::size_t i = 0; i < model.count; ++i) result = result + model.points[i].mass * points[i];
    return result / model.totalMass;
}

// Match the angular momentum averaged over the airborne reference. The
// instantaneous value just before release overweights the stationary feet.
bool launchPlan(const Controls& c, const Pose& start, PhysicsSettings& settings) {
    BodyModel model;
    if (!compileBody(c.species, start, settings.loadScale, model)) return false;
    constexpr int intervals = 24;
    constexpr double release = launchPhase;
    constexpr double width = (1 - 2*release);
    PointVectors previous{};
    Vec3 sum{};
    for (int k = 0; k <= intervals; ++k) {
        auto input = c;
        input.phase = release + width * k / intervals;
        Pose p;
        PointVectors next{};
        if (!jumpTarget(input, settings, p) || !bodyTargets(model, p, next)) return false;
        const auto com = centroid(model, next);
        for (std::size_t i = 0; i < model.count; ++i) {
            next[i] = next[i] - com;
            sum = sum + model.points[i].mass * cross(previous[i], next[i]);
        }
        previous = next;
    }
    settings.launch = LaunchGoal{sum / (width * start.duration), release * start.duration};
    return true;
}

void capture(const BodySession& session, const Pose& target, PhysicsClip& clip) {
    auto& f = clip.frames.emplace_back();
    const auto& report = session.report();
    const auto& positions = session.state().position;
    f.com = report.com;
    f.groundForce = report.groundForce;
    f.contacts = report.contacts;
    f.muscles = report.muscles.samples;
    f.muscleScale = report.muscles.scale;
    f.maxStretch = report.maxStretch;
    f.trackingError = report.trackingError;
    f.slip = report.slip;
    f.assistForce = report.assistForce;
    f.pose = target;
    auto& p = f.pose;
    p.duration = clip.duration;
    for (std::size_t i = 0; i < p.count; ++i) {
        p.joints[i].position = positions[i];
        p.joints[i].planted = p.joints[i].foot && report.contact[i].z > 1e-10;
    }
    if (p.prop.kind != Prop::none) {
        p.prop.axis = normalized(positions[p.count] - positions[static_cast<std::size_t>(p.prop.joint)]);
    }
}
} // namespace

bool simulate(const Controls& controls, const PhysicsSettings& settings, PhysicsClip& out,
              std::span<const Key> keys, double speed, const MuscleRig* muscles) {
    if (!valid(controls) || !valid(settings) || !(speed >= .25 && speed <= 2)) return false;
    const bool walking = settings.movement == Movement::walk;
    Take take;
    if (walking ? !take.replace(controls, keys) : (!keys.empty() || speed != 1)) return false;
    const auto sample = [&](double phase, Pose& p) {
        if (!walking) {
            auto c = controls;
            c.phase = phase;
            return jumpTarget(c, settings, p);
        }
        if (!take.evaluate(phase, p)) return false;
        for (std::size_t i = 0; i < p.count; ++i) p.joints[i].position.x += phase * p.travel;
        return true;
    };
    Pose first, target;
    if (!sample(0, first)) return false;
    PhysicsClip clip;
    clip.duration = first.duration / speed;
    clip.travel = first.travel;
    if (!(clip.duration > 0 && clip.duration <= 30)) return false;
    auto planned = settings;
    if (!walking && !launchPlan(controls, first, planned)) return false;
    clip.frames.reserve(steps + 1);

    // Each attempt starts from the same authored pose. Resample its forward
    // difference at the new rate and keep a fixed dt through the entire clip.
    // Integer strides preserve all 121 export times, including the kick.
    static_assert(steps % 4 == 0);
    int stride = static_cast<int>(std::ceil(clip.duration * 240 / steps));
    constexpr int maxRetries = 4;
    for (int attempt = 0; attempt <= maxRetries; ++attempt) {
        clip.ticks = stride * steps;
        const double dt = clip.duration / clip.ticks;
        BodySession session;
        if (dt < 1.0 / 2000) return false;
        std::vector<Pose> cycle;
        if (walking && !settings.assisted && settings.strength > 0 && settings.gravity > 0) {
            BodyModel model;
            if (!compileBody(controls.species, first, settings.loadScale, model)) return false;
            cycle.resize(static_cast<std::size_t>(clip.ticks) + 1);
            for (int t = 0; t <= clip.ticks; ++t)
                if (!sample(static_cast<double>(t) / clip.ticks, cycle[t])) return false;
            if (!balanceWalk(model, dt, settings.gravity, cycle)) return false;
        }
        const auto& start = cycle.empty() ? first : cycle[0];
        if (cycle.empty() && !sample(1.0 / clip.ticks, target)) return false;
        if (!session.begin(controls.species, start, cycle.empty() ? target : cycle[1], planned, dt, muscles,
                           cycle.empty() ? nullptr : &cycle[clip.ticks-1])) return false;

        clip.mass = session.model().totalMass;
        clip.propMass = session.model().propMass;
        clip.frames.clear();
        capture(session, start, clip);
        for (int t = 1; t <= clip.ticks; ++t) {
            if (!cycle.empty()) target = cycle[t];
            else if (t > 1 && !sample(static_cast<double>(t) / clip.ticks, target)) return false;
            const Vec3 push = t == clip.ticks / 4 ? settings.push : Vec3{};
            if (!session.advance(t, target, push)) {
                // Do not hide a malformed or discontinuous authored target
                // by skipping it on another time grid.
                PointVectors points{};
                if (!bodyTargets(session.model(), target, points)) return false;
                for (std::size_t i = 0; i < session.model().count; ++i) {
                    if (length(points[i] - session.state().target[i]) > 200 * dt) return false;
                }
                break;
            }
            if (t % stride == 0) capture(session, target, clip);
        }
        if (clip.frames.size() == steps + 1) {
            out = std::move(clip);
            return true;
        }
        stride += std::max(1, stride / 2);
    }
    return false;
}
} // namespace af
