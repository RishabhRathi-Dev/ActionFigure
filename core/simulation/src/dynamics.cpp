#include <af/dynamics.hpp>
#include "mechanics.hpp"

#include <algorithm>
#include <limits>

namespace af {
namespace {
using namespace mechanics;

// A desired load is a motor command, never a prescribed ground reaction.
// Subtract a downward push from the driving limbs. The unilateral solver
// decides whether the ground can actually supply the opposing impulse.
void planSupport(const BodyModel& model, const BodyState& state, const PointVectors& goals,
                 const PhysicsSettings& settings, double dt, PointVectors& drive) noexcept {
    std::array<std::size_t, 4> pads{};
    std::size_t total = 0;
    const auto c = center(model, state.position);
    Vec3 moment{};
    Vec3 required{};
    for (std::size_t i = 0; i < model.count; ++i) {
        required = required + drive[i];
        moment = moment + cross(state.position[i] - c, drive[i]);
        if (total < pads.size() && model.points[i].foot && goals[i].z <= 1e-6 &&
            state.position[i].z < .003) pads[total++] = i;
    }
    if (!total || required.z <= 0) return;
    const double unloaded = model.totalMass - model.propMass;
    const double vertical = std::min(required.z, 55 * unloaded * dt * settings.strength);
    const Vec3 lateral = limited({required.x, required.y, 0}, vertical * settings.friction);
    const auto force = lateral + Vec3{0, 0, vertical};
    // Redistribute pressure between contacting pads to reduce the remaining
    // torque. Pair updates preserve total load and never request traction.
    std::array<double, 4> weight{};
    std::array<Vec3, 4> lever{};
    for (std::size_t i = 0; i < total; ++i) {
        weight[i] = 1.0 / static_cast<double>(total);
        lever[i] = cross(state.position[pads[i]] - c, force);
        moment = moment - lever[i] * weight[i];
    }
    constexpr double reserve = .03;
    for (int sweep = 0; sweep < 5; ++sweep) {
        for (std::size_t i = 0; i < total; ++i) {
            for (std::size_t j = i + 1; j < total; ++j) {
                const auto d = lever[i] - lever[j];
                if (dot(d,d) < 1e-16) continue;
                const auto a = std::clamp(dot(moment,d)/dot(d,d), std::min(0.0, reserve-weight[i]),
                                          std::max(0.0, weight[j]-reserve));
                weight[i] += a;
                weight[j] -= a;
                moment = moment - a * d;
            }
        }
    }
    for (std::size_t i = 0; i < total; ++i) {
        drive[pads[i]] = drive[pads[i]] - weight[i] * force;
    }
}

// Split a desired impulse field into translation, rotation and internal
// deformation in the mass metric. Neither muscles nor a world-space target
// may create net linear momentum. The optional stance guide supplies only
// the remaining torque and is included explicitly in the impulse ledger.
bool driveBody(const BodyModel& model, const BodyState& state, const PointVectors& goals,
               const PhysicsSettings& settings, double dt, PointVectors& free,
               StepReport& report) noexcept {
    const Vec3 gravity{0, 0, -settings.gravity};
    const auto c = center(model, state.position);
    const double rate = 65 * std::sqrt(settings.strength);
    const double inv = 1 / (1 + 2*rate*dt + rate*rate*dt*dt);
    PointVectors drive{};
    bool flying = settings.movement != Movement::walk;
    for (std::size_t i = 0; i < model.count; ++i) {
        if (model.points[i].foot && goals[i].z <= 1e-6) flying = false;
    }
    for (std::size_t i = 0; i < model.count; ++i) {
        free[i] = state.velocity[i] + gravity * dt;
        const auto goalVelocity = (goals[i] - state.target[i]) / dt;
        const auto error = goals[i] - state.position[i] - state.velocity[i] * dt;
        auto command = (error * (rate*rate) + (goalVelocity - state.velocity[i]) * (2*rate)) * inv;
        // Acceleration feedforward avoids a delayed push-off on non-looping trajectories.
        if (settings.movement != Movement::walk && settings.strength > 0) {
            const auto dv = state.targetVelocity[i] - state.velocity[i];
            const auto dx = state.target[i] - state.position[i];
            command = (goalVelocity - state.targetVelocity[i]) / dt +
                      ((dx + dv*dt) * (rate*rate) + (2*rate) * dv) * inv;
        }
        const auto accel = flying ? command : limited(command - gravity, 145 * settings.strength);
        drive[i] = accel * (model.points[i].mass * dt);
    }
    if (settings.strength == 0) return true;
    planSupport(model, state, goals, settings, dt, drive);

    Vec3 net{}, moment{};
    Symmetric inertia;
    bool supported = false;
    for (std::size_t i = 0; i < model.count; ++i) {
        const double m = model.points[i].mass;
        const auto r = state.position[i] - c;
        const double diagonal = m * dot(r,r);
        inertia.xx += diagonal;
        inertia.yy += diagonal;
        inertia.zz += diagonal;
        inertia.addOuter(r, -m);
        net = net + drive[i];
        moment = moment + cross(r, drive[i]);
        supported |= model.points[i].foot && state.position[i].z <= 1e-8 && goals[i].z <= 1e-6;
    }
    Vec3 angular;
    if (!inertia.solve(moment, angular)) return false;
    const auto linear = net / model.totalMass;
    double scale = 1;
    if (flying) {
        for (std::size_t i = 0; i < model.count; ++i) {
            const auto r = state.position[i] - c;
            const auto internal = drive[i]/model.points[i].mass - linear - cross(angular,r);
            const auto bound = 145 * settings.strength * dt;
            if (norm(internal) > bound) scale = std::min(scale, bound/norm(internal));
        }
    }
    // Blend towards the planned spin over the final 40 ms of support.
    // Once the last pad separates the body must conserve its own spin.
    Vec3 correction = angular;
    if (settings.launch && supported && settings.assisted) {
        const double remaining = settings.launch->time - static_cast<double>(state.tick) * dt;
        if (remaining >= 0 && remaining < .04) {
            Vec3 momentum{};
            for (std::size_t i = 0; i < model.count; ++i) {
                momentum = momentum + model.points[i].mass * cross(state.position[i]-c, state.velocity[i]);
            }
            Vec3 desired;
            if (!inertia.solve(settings.launch->momentum - momentum, desired)) return false;
            const double blend = std::min(1.0, (.04 - remaining) / .02);
            correction = (1 - blend) * angular + blend * desired * std::min(1.0, dt / .008);
        }
    }
    const auto guide = settings.assisted && supported ? limited(correction, 120 * dt * settings.strength) : Vec3{};
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto r = state.position[i] - c;
        const double m = model.points[i].mass;
        const auto internal = drive[i]/m - linear - cross(angular,r);
        report.assist[i] = cross(guide,r) * m;
        report.assistForce += norm(report.assist[i]) / dt;
        free[i] = free[i] + scale * internal + report.assist[i] / m;
    }
    return true;
}

// For each subtree, the net impulse after removing all known drives and
// contacts must lie along the old parent rod. Recover that scalar impulse
// by a reverse pass, then measure its work on the two ends. Any unmatched
// transverse work remains visible in the independent endpoint balance.
bool account(const BodyModel& model, const BodyState& state, const PointVectors& free,
             const BodyState& next, Vec3 push, double gravity, double dt, StepReport& report) noexcept {
    auto& w = report.work;
    PointVectors reaction{};
    const Vec3 g{0, 0, -gravity};
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto m = model.points[i].mass;
        const auto before = state.velocity[i], after = next.velocity[i];
        const auto mean = (before + after) * .5;
        const auto external = i == 2 ? push : Vec3{};
        const auto motor = m * (free[i] - before - g*dt) - external - report.assist[i];
        w.kinetic += .5 * m * (dot(after, after) - dot(before, before));
        w.potential += m * gravity * (next.position[i].z - state.position[i].z);
        w.motors += dot(motor - report.muscles.impulse[i], mean);
        w.muscle += dot(report.muscles.impulse[i], mean);
        w.guide += dot(report.assist[i], mean);
        w.floor += dot(report.contact[i], mean);
        w.push += dot(external, mean);
        w.integration += m * dt * dot(g, mean - after);
        reaction[i] = m * (after - free[i]) - report.contact[i];
    }
    for (std::size_t i = model.count; --i > 0;) {
        const auto parent = static_cast<std::size_t>(model.points[i].parent);
        const auto r = state.position[i] - state.position[parent];
        const auto axial = r * (dot(r, reaction[i]) / dot(r, r));
        const auto relative = state.velocity[i] - state.velocity[parent] +
                              next.velocity[i] - next.velocity[parent];
        w.rods += .5 * dot(axial, relative);
        reaction[parent] = reaction[parent] + reaction[i];
    }
    return std::isfinite(w.residual());
}
} // namespace

bool trialBody(const BodyModel& model, const BodyState& state, const PhysicsSettings& settings,
               double dt, const Pose& target, Vec3 impulse, BodyState& next, StepReport& report,
               const CompiledMuscles* muscles) noexcept {
    if (&state == &next || !valid(settings) || !(dt >= .0005 && dt <= 1.0/120) ||
        state.tick == std::numeric_limits<std::uint64_t>::max() ||
        !finite(impulse) || dot(impulse, impulse) > 1e10 ||
        !bodyTargets(model, target, next.target)) return false;

    for (std::size_t i = 0; i < model.count; ++i) {
        if (!finite(state.position[i]) || !finite(state.velocity[i]) || !finite(state.target[i]) ||
            !finite(state.targetVelocity[i]) ||
            norm(next.target[i] - state.target[i]) > 200 * dt) return false;
        next.targetVelocity[i] = (next.target[i] - state.target[i]) / dt;
    }
    PointVectors free{};
    report = {};
    if (!driveBody(model, state, next.target, settings, dt, free, report)) return false;
    next.muscles = state.muscles;
    if (muscles && muscles->count()) {
        if (!muscles->matches(model) ||
            !stepMuscles(*muscles, state.position, state.velocity, dt, next.muscles, report.muscles)) return false;
        for (std::size_t i = 0; i < model.count; ++i)
            free[i] = free[i] + report.muscles.impulse[i] / model.points[i].mass;
    }
    // The validated torso layout always places the chest at index two.
    free[2] = free[2] + impulse / model.points[2].mass;
    if (!constrain(model, state.position, free, dt, settings.friction, next.velocity, report)) return false;

    if (report.assistForce > 0) {
        bool loaded = false;
        for (std::size_t i = 0; i < model.count; ++i)
            loaded |= model.points[i].foot && report.contact[i].z > 1e-10;
        if (!loaded) {
            // The proposed contact was separating. Re-solve without a guide.
            auto passive = settings;
            passive.assisted = false;
            return trialBody(model, state, passive, dt, target, impulse, next, report, muscles);
        }
    }
    next.tick = state.tick + 1;
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto p = state.position[i] + next.velocity[i] * dt;
        if (!finite(p) || !finite(next.velocity[i]) || !finite(report.contact[i]) ||
            !finite(report.assist[i]) || p.z < -1e-7 || norm(next.velocity[i]) > 250) return false;
        next.position[i] = p;
        report.trackingError = std::max(report.trackingError, norm(p - next.target[i]));
        if (i > 0) {
            const auto& link = model.points[i];
            const auto d = p - next.position[static_cast<std::size_t>(link.parent)];
            report.maxStretch = std::max(report.maxStretch, std::abs(norm(d) - link.rest));
        }
        const auto j = report.contact[i];
        if (j.z > 1e-10) {
            report.groundForce = report.groundForce + j / dt;
            if (model.points[i].foot) {
                ++report.contacts;
                const auto v = next.velocity[i];
                report.slip = std::max(report.slip, std::sqrt(v.x*v.x + v.y*v.y));
            }
        }
    }
    report.com = center(model, next.position);
    return report.maxStretch <= 1e-6 && finite(report.com) && finite(report.groundForce) &&
           std::isfinite(report.assistForce) && std::isfinite(report.trackingError) &&
           account(model, state, free, next, impulse, settings.gravity, dt, report);
}
} // namespace af
