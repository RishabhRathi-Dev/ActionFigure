#include <af/preview.hpp>
#include <af/body_session.hpp>
#include <af/jump.hpp>
#include <af/balance.hpp>

#include <algorithm>
#include <cmath>
#include <utility>

namespace af {
namespace {
void capture(const BodySession& session, const Pose& target, PhysicsClip& clip) {
    auto& f = clip.frames.emplace_back();
    const auto& report = session.report();
    const auto& positions = session.state().position;
    f.com = report.com;
    f.groundForce = report.groundForce;
    f.contacts = report.contacts;
    f.muscles = report.muscles.samples;
    f.muscleScale = report.muscles.scale;
    f.peakTension = report.locomotion.peakTension;
    f.peakActivation = report.locomotion.peakActivation;
    f.motorWork = report.work.motors;
    f.locomotorWork = report.locomotion.work;
    f.saturated = report.locomotion.saturated;
    f.routes = report.locomotion.routes;
    f.activation = session.state().activation;
    f.tension = report.locomotion.tension;
    f.maxStretch = report.maxStretch;
    f.trackingError = report.trackingError;
    f.slip = report.slip;
    f.assistForce = report.assistForce;
    f.pose = target;
    auto& p = f.pose;
    p.duration = clip.duration;
    p.travel = clip.travel;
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
              std::span<const Key> keys, double speed, const MuscleRig* muscles, int walkCycles) {
    if (!valid(controls) || !valid(settings) || !(speed >= .25 && speed <= 2)) return false;
    const bool walking = settings.movement == Movement::walk;
    if (walkCycles < 1 || walkCycles > max_walk_cycles ||
        (walkCycles > 1 && (!walking || !settings.muscleOnly))) return false;
    Take take;
    if (walking ? !take.replace(controls, keys) : (!keys.empty() || speed != 1)) return false;
    const auto sample = [&](double phase, Pose& p) {
        if (!walking) {
            auto c = controls;
            c.phase = phase;
            return jumpTarget(c, settings, p);
        }
        if (!take.evaluate(phase, p, FootPlacement::preserveGait)) return false;
        p.duration /= speed;
        for (std::size_t i = 0; i < p.count; ++i) p.joints[i].position.x += phase * p.travel;
        return true;
    };
    Pose first, target;
    if (!sample(0, first)) return false;
    PhysicsClip clip;
    clip.species = controls.species;
    clip.movement = settings.movement;
    clip.muscleOnly = settings.muscleOnly;
    clip.cycles = walkCycles;
    clip.duration = first.duration * walkCycles;
    clip.travel = first.travel * walkCycles;
    if (!(first.duration > 0 && first.duration <= 30 && clip.duration <= 120)) return false;
    auto planned = settings;
    if (!walking && !launchPlan(controls, first, planned)) return false;
    const auto frameCount = static_cast<std::size_t>(steps * walkCycles + 1);
    clip.frames.reserve(frameCount);

    // Each attempt starts from the same authored pose. Resample its forward
    // difference at the new rate and keep a fixed dt through the entire clip.
    // Preserve 120 uniform intervals per stride and kick once at 25% of the run.
    static_assert(steps % 4 == 0);
    int stride = static_cast<int>(std::ceil(first.duration * 240 / steps));
    constexpr int maxRetries = 4;
    for (int attempt = 0; attempt <= maxRetries; ++attempt) {
        const int perCycle = stride * steps;
        clip.ticks = perCycle * walkCycles;
        const double dt = first.duration / perCycle;
        BodySession session;
        if (dt < 1.0 / 2000) return false;
        std::vector<Pose> cycle;
        if ((!settings.assisted || !walking) && settings.strength > 0 && settings.gravity > 0) {
            BodyModel model;
            if (!compileBody(controls.species, first, settings.loadScale, model)) return false;
            cycle.resize(static_cast<std::size_t>(perCycle) + 1);
            for (int t = 0; t <= perCycle; ++t)
                if (!sample(static_cast<double>(t) / perCycle, cycle[t])) return false;
            const auto plan = walking ? balanceWalk : balanceJump;
            if (!plan(model, dt, settings.gravity, cycle)) return false;
        }
        const auto& start = cycle.empty() ? first : cycle[0];
        if (cycle.empty() && !sample(1.0 / perCycle, target)) return false;
        if (!session.begin(controls.species, start, cycle.empty() ? target : cycle[1], planned, dt, muscles,
                           cycle.empty() || !walking ? nullptr : &cycle[perCycle-1])) return false;

        clip.mass = session.model().totalMass;
        clip.propMass = session.model().propMass;
        clip.frames.clear();
        capture(session, start, clip);
        DriveLimit firstLimit{};
        int limitTick{}, limitPads{};
        for (int t = 1; t <= clip.ticks; ++t) {
            // Do not restart the body or the activation filters at a seam.
            // Targets retain one stride's duration for phase-based excitation.
            // Only sampled poses carry the complete take's duration and travel.
            const int lap = (t - 1) / perCycle;
            const int local = t - lap * perCycle;
            if (!cycle.empty()) target = cycle[local];
            else if (t > 1 && !sample(static_cast<double>(local) / perCycle, target)) return false;
            if (lap) {
                for (std::size_t i = 0; i < target.count; ++i)
                    target.joints[i].position.x += lap * first.travel;
            }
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
            const auto& report = session.report();
            if (!limitTick && report.locomotion.limit.reason != DriveBound::none) {
                firstLimit = report.locomotion.limit;
                limitTick = t;
                limitPads = report.contacts;
            }
            if (t % stride == 0) {
                capture(session, target, clip);
                auto& frame = clip.frames.back();
                frame.limit = firstLimit;
                frame.limitTick = limitTick;
                frame.limitPads = limitPads;
            }
        }
        if (clip.frames.size() == frameCount) {
            clip.floorPeak = session.floorPeak();
            out = std::move(clip);
            return true;
        }
        stride += std::max(1, stride / 2);
    }
    return false;
}
} // namespace af
