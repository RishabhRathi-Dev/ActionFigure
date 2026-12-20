#include <af/dynamics.hpp>
#include <af/support.hpp>
#include "mechanics.hpp"

#include <algorithm>
#include <limits>

namespace af {
namespace {
using namespace mechanics;

bool isBiped(const BodyModel& model) noexcept {
    return model.species == Species::human || model.species == Species::dinosaur;
}

// A chest impulse induces roll as well as translation. About the floor
// point directly under the COM, the roll component is Hx - M*h*vy.
// Express the roll due to velocity errors as extra lateral drift.
double rollVelocity(const BodyModel& model, const BodyState& state, Vec3 com) noexcept {
    double roll = 0;
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto dv = state.velocity[i] - state.targetVelocity[i];
        roll += model.points[i].mass * cross(state.position[i] - com, dv).x;
    }
    return -roll / (model.totalMass * std::max(.1, com.z));
}

// On a planned stance the flat forefoot can oppose yaw by shearing against
// the rear pad. Each request remains within the individual friction cone.
void stanceDrive(const BodyModel& model, const BodyState& state, const PointVectors& goals,
                 const PhysicsSettings& settings, double dt, PointVectors& drive) noexcept {
    SupportPolygon pads;
    std::array<std::size_t, 8> index{};
    Vec3 moment{}, required{};
    // Use a slower correction for the body than for individual limb motors.
    // Asking the ground to resolve the full pose error in one step unloads
    // a pad after even a small disturbance.
    constexpr double rate = 3; // s^-1
    const auto com = center(model, state.position);
    // Repeated vertical jumps give the narrow human stance little time
    // to settle a heading error before the next release. Dampen only the
    // yaw mode about the loaded COM. Keep translation and pressure intact.
    const bool settleYaw = model.species == Species::human && settings.movement == Movement::jump &&
                           !settings.assisted;
    constexpr double yawRate = 20; // s^-1
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto dv = state.targetVelocity[i] - state.velocity[i];
        const auto dx = state.target[i] - state.position[i];
        const auto base = (goals[i] - state.target[i]) / dt - state.targetVelocity[i];
        const auto demand = model.points[i].mass * (base + dt*(Vec3{0,0,settings.gravity} +
                           dx*(rate*rate) + dv*(2*rate)));
        required = required + demand;
        moment = moment + cross(state.position[i],demand);
        if (settleYaw) {
            const auto delta = (yawRate-rate) * ((yawRate+rate)*dx + 2*dv);
            moment.z += dt * model.points[i].mass * cross(state.position[i]-com,delta).z;
        }
        const bool pad = model.points[i].foot || (i > 0 && model.points[i-1].foot);
        if (pad && pads.count < index.size() && goals[i].z < 1e-8 &&
            state.target[i].z < 1e-8 && state.position[i].z < .03) {
            const auto p = state.position[i];
            index[pads.count] = i;
            pads.point[pads.count++] = {p.x,p.y,0};
        }
    }
    if (!pads.count || required.z <= 0) return;
    const auto normal = std::min(required.z, 55 * model.totalMass * dt * settings.strength);
    // Apply any change to total vertical drive through the COM. The
    // requested pressure must be independent of the world origin.
    moment = moment + cross(com, {0,0,normal-required.z});
    // During double support steer towards the decaying lateral mode of
    // the incoming foot. For e = COM error relative to that foot, e' =
    // -sqrt(g/h)*e cancels the growing mode of the inverted pendulum.
    // Replace only the lateral feedback, preserving the COM moment.
    if (settings.movement == Movement::walk && pads.count > 2 && isBiped(model)) {
        auto front = model.count;
        for (std::size_t j = 0; j < pads.count; ++j) {
            const auto i = index[j];
            if (model.points[i].foot && (front == model.count || state.target[i].x > state.target[front].x))
                front = i;
        }
        if (front != model.count) {
            const auto omega = std::sqrt(settings.gravity / std::max(.1, com.z));
            const auto offset = state.position[front].y - state.target[front].y;
            const auto delta = com.y - center(model, state.target).y;
            const auto drift = center(model, state.velocity).y - center(model, state.targetVelocity).y;
            constexpr double captureRate = 50; // s^-1
            const auto demand = captureRate * (omega * (offset - delta) - drift - rollVelocity(model, state, com));
            const auto change = dt * model.totalMass * (demand + rate*rate*delta + 2*rate*drift);
            required.y += change;
            moment = moment + cross(com, {0, change, 0});
        }
    }
    const Vec3 requested{-moment.y/normal, moment.x/normal, 0};
    // With the crocodile's low COM, even a small pressure error costs
    // significant traction (normal / height below). Use half the planned
    // 1.2% per-site reserve for feedback on that sprawling stance.
    const bool sprawling = settings.movement == Movement::walk && model.species == Species::crocodile;
    const auto reserve = pads.count == 2 ? .18 : (sprawling ? .006 : .012);
    const auto pressure = pads.project(requested, reserve);
    // When the desired pressure falls outside support, modify the
    // tangential request to preserve pitch and roll about the COM.
    const auto height = std::max(.1, com.z);
    const auto lateral = limited(Vec3{required.x, required.y, 0} +
                                 (requested-pressure)*(normal/height), .6 * settings.friction * normal);
    const double yaw = moment.z - cross(pressure, lateral).z + cross(com, lateral-required).z;
    double spread = 0;
    for (std::size_t j = 0; j < pads.count; ++j) {
        const auto r = pads.point[j] - pressure;
        spread += dot(r,r) * pads.weight[j];
    }
    for (std::size_t j = 0; j < pads.count; ++j) {
        const auto r = pads.point[j] - pressure;
        const auto shear = spread > 1e-12 ? Vec3{-r.y,r.x,0} * (yaw/spread) : Vec3{};
        const auto tangent = limited(lateral + shear, .78 * settings.friction * normal);
        drive[index[j]] = drive[index[j]] - pads.weight[j] * (tangent + Vec3{0,0,normal});
    }
}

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
               PointVectors& motor, Channels& activation, StepReport& report) noexcept {
    const Vec3 gravity{0, 0, -settings.gravity};
    const auto c = center(model, state.position);
    const bool balancing = !settings.assisted && settings.movement == Movement::walk;
    const double rate = (balancing ? 28 : 65) * std::sqrt(settings.strength);
    const double inv = 1 / (1 + 2*rate*dt + rate*rate*dt*dt);
    PointVectors drive{};
    const bool biped = isBiped(model);
    const bool stepping = balancing && (settings.muscleOnly || biped);
    Vec3 landing{}, translation{}, drift{};
    double pathCenter = 0;
    if (stepping) {
        // Linear inverted pendulum capture point relative to the plan.
        // Lead the swinging foot, leaving the actual landing to contact.
        const auto velocity = center(model, state.velocity) - center(model, state.targetVelocity);
        const double horizon = std::sqrt(std::max(0., c.z) / std::max(.1, settings.gravity));
        const auto planned = center(model, state.target);
        const auto displacement = c - planned;
        if (biped) {
            // Track the upper body relative to its displaced COM. Bound
            // only the additional reach, leaving room to take another
            // step even after moving far from the authored path.
            translation = {displacement.x, displacement.y, 0};
            drift = {velocity.x, velocity.y, 0};
            pathCenter = planned.y;
            const auto capture = drift + Vec3{0, rollVelocity(model, state, c), 0};
            landing = translation + limited(capture * horizon, model.height * .10);
        } else {
            landing = displacement + velocity * horizon;
            landing = limited({landing.x,landing.y,0}, model.height * .15);
        }
    }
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
        if ((settings.movement != Movement::walk || !settings.assisted) && settings.strength > 0) {
            auto dv = state.targetVelocity[i] - state.velocity[i];
            auto dx = state.target[i] - state.position[i];
            if (stepping) {
                const bool ankle = i+1 < model.count && model.points[i+1].foot;
                const bool toe = i > 0 && model.points[i-1].foot;
                if (ankle || model.points[i].foot || toe) {
                    const auto pad = ankle ? i+1 : toe ? i-1 : i;
                    if (goals[pad].z > 1e-6) {
                        auto reach = landing;
                        if (biped) {
                            // Bias toward the midline for the next support transfer.
                            // Spend at most a quarter of the lateral lead, keeping
                            // total extra reach within 0.125 body heights.
                            const auto side = state.target[pad].y - pathCenter;
                            const auto lateral = std::abs(landing.y - translation.y) * .25;
                            reach.y -= std::clamp(side, -lateral, lateral);
                        }
                        dx = dx + reach;
                        dv = dv + drift;
                    } else if (!ankle) {
                        dx.x = dx.y = 0;
                    } else if (biped) {
                        // Pose the stance ankle relative to the actual
                        // pad, allowing a recovery step to bear weight.
                        dx.x += state.position[pad].x - state.target[pad].x;
                        dx.y += state.position[pad].y - state.target[pad].y;
                    }
                } else if (biped) {
                    dx = dx + translation;
                    dv = dv + drift;
                }
            }
            command = (goalVelocity - state.targetVelocity[i]) / dt +
                      ((dx + dv*dt) * (rate*rate) + (2*rate) * dv) * inv;
        }
        const auto accel = flying ? command : limited(command - gravity, 145 * settings.strength);
        drive[i] = accel * (model.points[i].mass * dt);
    }
    if (settings.strength == 0) {
        // With the command off, stored activation still decays.
        if (!settings.muscleOnly) return true;
        drive = {};
    } else if (!settings.assisted || settings.movement != Movement::walk)
        stanceDrive(model, state, goals, settings, dt, drive);
    else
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
    // The balanced targets already include the launch angular momentum.
    // Driving toward the original authored spin as well would overcorrect
    // after the planner moves the feet. Guide only the residual stance torque.
    const auto guide = settings.assisted && supported ? limited(angular, 120 * dt * settings.strength) : Vec3{};
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto r = state.position[i] - c;
        const double m = model.points[i].mass;
        const auto internal = drive[i]/m - linear - cross(angular,r);
        report.assist[i] = cross(guide,r) * m;
        report.assistForce += norm(report.assist[i]) / dt;
        if (settings.muscleOnly) {
            drive[i] = (m * scale) * internal;
        } else {
            motor[i] = (m * scale) * internal;
            free[i] = free[i] + scale * internal + report.assist[i] / m;
        }
    }
    if (settings.muscleOnly) {
        if (!recruit(model, state, drive, dt, settings, activation, report.locomotion))
            return false;
        for (std::size_t i = 0; i < model.count; ++i)
            free[i] = free[i] + report.locomotion.impulse[i] / model.points[i].mass;
    }
    return true;
}

// For each subtree, the net impulse after removing all known drives and
// contacts must lie along the old parent rod. Recover that scalar impulse
// by a reverse pass, then measure its work on the two ends. Any unmatched
// transverse work remains visible in the independent endpoint balance.
bool account(const BodyModel& model, const BodyState& state, const PointVectors& free,
             const BodyState& next, const PointVectors& motor, Vec3 push, double gravity,
             double dt, StepReport& report) noexcept {
    auto& w = report.work;
    PointVectors reaction{};
    const Vec3 g{0, 0, -gravity};
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto m = model.points[i].mass;
        const auto before = state.velocity[i], after = next.velocity[i];
        const auto mean = (before + after) * .5;
        const auto external = i == 2 ? push : Vec3{};
        const double locomotion = dot(report.locomotion.impulse[i], mean);
        w.kinetic += .5 * m * (dot(after, after) - dot(before, before));
        w.potential += m * gravity * (next.position[i].z - state.position[i].z);
        w.motors += dot(motor[i], mean);
        report.locomotion.work += locomotion;
        w.muscle += dot(report.muscles.impulse[i], mean) + locomotion;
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
    if (&state == &next || !valid(settings) || settings.condition.point >= model.count ||
        !(dt >= .0005 && dt <= 1.0/120) ||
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
    PointVectors motor{};
    next.activation = {};
    if (!driveBody(model, state, next.target, settings, dt, free, motor, next.activation, report))
        return false;
    next.muscles = state.muscles;
    if (muscles && muscles->count()) {
        // The clip duration includes retiming. Excitation is phase-based
        // while the activation time constant always remains in seconds.
        const double phaseStep = settings.excitationTicks
            ? 1./static_cast<double>(settings.excitationTicks) : dt / target.duration;
        const bool started = state.tick >= settings.excitationStartTick;
        const double elapsed = started ? static_cast<double>(state.tick-settings.excitationStartTick)*phaseStep : 0;
        const bool excite = started && (settings.movement == Movement::walk || elapsed < 1. - 1e-12);
        const double phase = std::fmod(elapsed, 1.);
        if (!muscles->matches(model) ||
            !stepMuscles(*muscles, state.position, state.velocity, dt, next.muscles,
                         report.muscles, phase, phaseStep, excite)) return false;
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
           account(model, state, free, next, motor, impulse, settings.gravity, dt, report);
}
} // namespace af
