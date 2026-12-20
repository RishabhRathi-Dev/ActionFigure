#include <af/balance.hpp>
#include <af/motion_math.hpp>
#include <af/ik.hpp>
#include <af/motion.hpp>
#include <af/retime.hpp>
#include <af/support.hpp>

#include <algorithm>
#include <cmath>
#include <limits>
#include <vector>

namespace af {
namespace {
struct Row {
    Vec3 rhs{}, shift{};
    double diagonal{}, coupling{};
};

struct Sample : Row {
    PointVectors x{};
    Vec3 pressure{};
};

// Solve -s[i-1] + D[i] s[i] - s[i+1] = b[i] on a ring. Eliminate
// samples 1..n-1 while keeping the unknown s[0] as an affine term.
template<class T>
bool solve(std::vector<T>& cycle) {
    const auto n = cycle.size();
    for (std::size_t i = 1; i < n; ++i) {
        auto& row = cycle[i];
        row.coupling = (i == 1 || i == n-1) ? 1. : 0.;
        if (i > 1) {
            const auto& last = cycle[i-1];
            row.diagonal -= last.diagonal;
            row.rhs = row.rhs + last.rhs;
            row.coupling += last.coupling;
        }
        if (!(row.diagonal > 0)) return false;
        row.diagonal = 1 / row.diagonal;
        row.rhs = row.rhs * row.diagonal;
        row.coupling *= row.diagonal;
    }
    for (std::size_t i = n-1; --i > 0;) {
        auto& row = cycle[i];
        row.rhs = row.rhs + cycle[i+1].rhs * row.diagonal;
        row.coupling += cycle[i+1].coupling * row.diagonal;
    }
    const double pivot = cycle[0].diagonal - cycle[1].coupling - cycle.back().coupling;
    if (!(pivot > 1e-10)) return false;
    const auto first = (cycle[0].rhs + cycle[1].rhs + cycle.back().rhs) / pivot;
    cycle[0].shift = cycle[0].shift + first;
    for (std::size_t i = 1; i < n; ++i)
        cycle[i].shift = cycle[i].shift + cycle[i].rhs + first * cycle[i].coupling;
    return true;
}

// In fast biped walks the vertical bob can almost unload the only
// supporting leg. Begin reducing the bob at 0.6g downward COM
// acceleration and taper the target to 0.4g at nominal free fall.
// Lower high samples towards the lowest COM and refit planted legs.
bool reduceBob(const BodyModel& model, std::span<Sample> cycle, double dt, double gravity) noexcept {
    const auto n = cycle.size();
    double lowest = std::numeric_limits<double>::max();
    double downward = 0;
    for (std::size_t t = 0; t < n; ++t) {
        const auto& prev = cycle[t ? t-1 : n-1].x;
        const auto& next = cycle[(t+1)%n].x;
        double height = 0, second = 0;
        for (std::size_t i = 0; i < model.count; ++i) {
            const auto z = cycle[t].x[i].z;
            const auto mass = model.points[i].mass;
            height += mass * z;
            second += mass * ((z - prev[i].z) + (z - next[i].z));
        }
        lowest = std::min(lowest, height);
        downward = std::max(downward, second);
        // Reuse the workspace before assembling the pressure equations.
        cycle[t].rhs.z = height;
    }
    const double gravityScale = dt * dt * model.totalMass * gravity;
    const auto onset = .6 * gravityScale;
    const auto limit = std::max(.4 * gravityScale, onset - .5 * (downward - onset));
    const auto fraction = downward > onset ? 1 - limit / downward : 0;
    if (fraction == 0) return false;
    for (auto& s : cycle) s.shift.z = fraction * (lowest - s.rhs.z) / model.totalMass;
    return true;
}

struct Stance {
    std::array<std::size_t, 4> feet{};
    std::size_t count{};
    double stepOffset{}, drop{};
    bool turnKnees{};

    static Vec3 turn(Vec3 r, double angle) noexcept {
        return {motion_math::cosine(angle)*r.x - motion_math::sine(angle)*r.y, motion_math::cosine(angle)*r.y + motion_math::sine(angle)*r.x, r.z};
    }

    // Level the neutral forefoot without deleting a keyed heading or
    // pitch change. Fade the levelling rotation near the vertical,
    // where even a tiny edit can reverse the horizontal heading.
    static bool toeTarget(Vec3 authored, double rest, Vec3& offset) noexcept {
        const auto c = motion_math::cosine(walkToeElevation);
        const auto s = motion_math::sine(walkToeElevation);
        if (length(authored - Vec3{rest*c, 0, rest*s}) < 1e-12) {
            offset = {rest, 0, 0};
            return true;
        }
        const auto horizontal = length({authored.x, authored.y, 0});
        if (horizontal <= 1e-12 * rest) {
            offset = authored;
            return true;
        }
        const auto u = std::min(1., horizontal / (2 * s * rest));
        const auto correction = walkToeElevation * u*u * (3 - 2*u);
        const auto cosine = motion_math::cosine(correction);
        const auto sine = motion_math::sine(correction);
        const auto scale = (horizontal*cosine + authored.z*sine) / horizontal;
        const auto height = authored.z*cosine - horizontal*sine;
        offset = {authored.x*scale, authored.y*scale, std::abs(height) < 1e-12 ? 0 : height};
        return finite(offset);
    }

    Vec3 ankle(const Pose& original, std::size_t foot) const noexcept {
        const Vec3 pad = original.joints[foot].position;
        auto r = original.joints[foot-1].position - pad;
        const double s = std::clamp(-stepOffset / length(r), -.95, .95);
        const double c = std::sqrt(1 - s*s);
        return pad + Vec3{stepOffset, 0, 0} +
               Vec3{r.x*c + r.z*s, r.y, r.z*c - r.x*s};
    }

    bool refit(const BodyModel& model, std::span<const Pose> world, std::vector<Sample>& cycle,
               const std::vector<Row>& yaw) {
        for (std::size_t t = 0; t < cycle.size(); ++t) {
            for (std::size_t j = 0; j < count; ++j) {
                const auto i = feet[j];
                const auto offset = world[t].joints[0].position + turn(world[t].joints[i-3].position -
                                    world[t].joints[0].position, yaw[t].shift.x) + cycle[t].shift - ankle(world[t],i);
                const double reach = .999 * (model.points[i-2].rest + model.points[i-1].rest);
                const double square = reach*reach - offset.x*offset.x - offset.y*offset.y;
                if (!(square > 0)) return false;
                drop = std::max(drop, offset.z - std::sqrt(square));
            }
        }
        for (std::size_t t = 0; t < cycle.size(); ++t) {
            const auto& original = world[t];
            auto& x = cycle[t].x;
            if (!bodyTargets(model, original, x)) return false;
            const auto root = x[0];
            for (std::size_t i = 0; i < model.count; ++i)
                x[i] = root + turn(x[i]-root, yaw[t].shift.x) + cycle[t].shift - Vec3{0, 0, drop};
            for (std::size_t j = 0; j < count; ++j) {
                const auto i = feet[j];
                x[i] = original.joints[i].position + Vec3{stepOffset, 0, 0};
                Vec3 toe;
                if (!toeTarget(original.joints[i+1].position - original.joints[i].position,
                               model.points[i+1].rest, toe)) return false;
                x[i+1] = x[i] + toe;
                x[i-1] = ankle(original, i);
                const auto axis = normalized(original.joints[i-1].position - original.joints[i-3].position);
                const auto thigh = original.joints[i-2].position - original.joints[i-3].position;
                auto pole = thigh - axis * dot(axis, thigh);
                if (turnKnees) pole = turn(pole, yaw[t].shift.x);
                if (!solveTwoLink(x[i-3], x[i-1], pole, model.points[i-2].rest,
                                  model.points[i-1].rest, x[i-2])) return false;
            }
        }
        return true;
    }
};
} // namespace

bool balanceWalk(const BodyModel& model, double dt, double gravity, std::span<Pose> output) {
    std::span<Pose> world = output;
    if (world.size() < 121 || world.size() > 6001 || !(dt >= .0005 && dt <= 1./120) ||
        !(gravity > 0 && gravity <= 30)) return false;
    PointVectors checked{};
    const auto& start = world.front();
    for (const auto& pose : world) {
        if (pose.duration != start.duration || pose.travel != start.travel ||
            !bodyTargets(model, pose, checked)) return false;
    }
    const Vec3 stride{start.travel, 0, 0};
    PointVectors first{};
    if (!bodyTargets(model, start, first)) return false;
    for (std::size_t i = 0; i < model.count; ++i)
        if (length(checked[i] - first[i] - stride) > 1e-7) return false;
    std::vector<Pose> adjusted;
    if (model.species == Species::crocodile) {
        adjusted.assign(output.begin(), output.end());
        world = adjusted;
        if (!retimeCrocodile(model, world)) return false;
    }
    const auto n = world.size() - 1;
    std::vector<Sample> cycle(n);
    std::vector<Row> yaw(n);
    Stance stance;
    for (std::size_t i = 0; i < world.front().count; ++i) {
        if (!model.points[i].foot) continue;
        if (i < 3 || i+1 >= world.front().count || stance.count == stance.feet.size()) return false;
        stance.feet[stance.count++] = i;
    }
    // Initial placement offsets for these two example feet. The flat toe
    // moves the center of support forward. A slight crouch also keeps the
    // human knee away from full extension during torso rotation.
    if (model.species == Species::human) {
        stance.stepOffset = -.045 * model.size;
        stance.drop = .022 * model.size;
        // Without both swinging forearms, the torso has little yaw
        // inertia to oppose a swinging leg. Turn each bend plane with
        // the pelvis so the knees share that angular impulse. Leave
        // extra reach for the refit without moving the stance pads.
        if (model.custom) {
            int wrists = 0;
            for (std::size_t i = 0; i < start.count; ++i) {
                const auto role = sourceName(model.species, start, i);
                if (role == "Left wrist" || role == "Right wrist") ++wrists;
            }
            stance.turnKnees = wrists < 2;
            if (stance.turnKnees) stance.drop = .04 * model.size;
        }
    }
    if (model.species == Species::dinosaur) stance.stepOffset = -.24 * model.size;
    if (!stance.refit(model, world, cycle, yaw)) return false;
    if (stance.count == 2 && reduceBob(model, cycle, dt, gravity) &&
        !stance.refit(model, world, cycle, yaw)) return false;
    // Solve for a periodic COM shift from the desired ground pressure.
    // The linearization treats the whole body as translating together.
    // Recompute the true centroidal moment after each fixed-foot IK pass.
    for (int pass = 0; pass < 18; ++pass) {
        for (std::size_t t = 0; t < n; ++t) {
            const auto& prev = cycle[t ? t-1 : n-1].x;
            const auto& next = cycle[(t+1)%n].x;
            auto& s = cycle[t];
            Vec3 moment{}, force{}, com{};
            double height = 0;
            SupportPolygon pads;
            for (std::size_t i = 0; i < model.count; ++i) {
                const double mass = model.points[i].mass;
                const auto x = s.x[i];
                const Vec3 second = (next[i] - x) + (prev[i] - x) +
                                    (t == 0 ? -stride : t == n-1 ? stride : Vec3{});
                const auto demand = mass * (second / (dt*dt) + Vec3{0,0,gravity});
                height += mass * x.z;
                com = com + x * mass;
                force = force + demand;
                moment = moment + cross(x, demand);
                if (model.points[i].foot && x.z <= 1e-9 && next[i].z <= 1e-9) {
                    pads.point[pads.count++] = x;
                    // Match the contact horizon used by stance drive.
                    // A raised toe cannot carry the pressure of its heel.
                    if (s.x[i+1].z <= 1e-9 && next[i+1].z <= 1e-9)
                        pads.point[pads.count++] = s.x[i+1];
                }
            }
            // This walking controller needs at least a support segment.
            // Balancing on a single point requires a different controller.
            if (pads.count < 2 || !(height > 0)) return false;
            if (pass == 0) {
                const auto normal = std::max(force.z, .1 * model.totalMass * gravity);
                s.pressure = pads.project({-moment.y / normal, moment.x / normal, 0},
                                          pads.count == 2 ? .40 : (stance.count == 2 ? .035 : .012));
            }
            const auto residual = moment - cross(s.pressure, force);
            s.diagonal = 2 + dt*dt * force.z / height;
            s.rhs = Vec3{residual.y, -residual.x, 0} * (.55 * dt*dt / height);
            if (stance.count != 2) continue;
            // A single heel and toe have little yaw leverage. Turn the
            // upper body instead, with a stronger return to authored yaw
            // during double support. Relax both coupled solves to damp IK.
            com = com / model.totalMass;
            double inertia = 0;
            for (std::size_t i = 0; i < model.count; ++i) {
                const auto r = s.x[i] - com;
                inertia += model.points[i].mass * (r.x*r.x + r.y*r.y);
            }
            if (!(inertia > 1e-10)) return false;
            const double k = pads.count == 2 ? 30. : 120.;
            auto& a = yaw[t];
            a.diagonal = 2 + dt*dt * k;
            a.rhs = Vec3{.45 * (residual.z / inertia - k * a.shift.x) * dt*dt,0,0};
        }
        if (!solve(cycle) || (stance.count == 2 && !solve(yaw)) ||
            !stance.refit(model, world, cycle, yaw)) return false;
    }
    for (const auto& s : cycle)
        for (std::size_t i = 0; i < model.count; ++i)
            if (!finite(s.x[i]) || s.x[i].z < -1e-8) return false;
    for (std::size_t i = 0; i < world.front().count; ++i) {
        for (std::size_t t = 0; t < n; ++t) world[t].joints[i].position = cycle[t].x[i];
        world[n].joints[i].position = cycle.front().x[i] + stride;
    }
    if (model.prop != Prop::none) {
        for (std::size_t t = 0; t <= n; ++t)
            world[t].prop.axis = Stance::turn(world[t].prop.axis, yaw[t%n].shift.x);
    }
    if (!adjusted.empty()) std::copy(world.begin(), world.end(), output.begin());
    return true;
}
} // namespace af
