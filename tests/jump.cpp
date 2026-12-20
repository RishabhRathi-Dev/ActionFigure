#include <af/jump.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <limits>
#include <numbers>
#include <stdexcept>

namespace {
using namespace af;

void check(bool ok, const char* issue) {
    if (!ok) throw std::runtime_error(issue);
}

struct Trial {
    Species species;
    double apex, distance;
};

constexpr Trial trials[]{
    {Species::human, .18, .62}, {Species::dinosaur, .18, .77},
    {Species::crocodile, .045, .20}, {Species::cheetah, .18, .67},
    {Species::giraffe, .20, .90}, {Species::elephant, .12, .58},
};

Vec3 centre(const BodyModel& rig, const PointVectors& points) {
    Vec3 moment{};
    for (std::size_t i = 0; i < rig.count; ++i) moment = moment + rig.points.at(i).mass * points.at(i);
    return moment / rig.totalMass;
}

double yaw(const Pose& pose) {
    const auto span = pose.joints.at(3).position - pose.joints.at(0).position;
    return std::atan2(-span.x, span.y);
}

void checkPath(const Trial& trial, Controls controls, const PhysicsSettings& settings) {
    const bool leap = settings.movement == Movement::leap;
    // At fixed nominal force ratio, distance scales with flight time
    // squared, hence with apex. No cap is needed at or above that lift.
    const double stride = leap ? std::min(controls.stride, controls.lift) : 0;
    const double travel = trial.distance * stride;
    const double apex = trial.apex * controls.lift;
    const double angle = leap ? std::numbers::pi / 9 : 0;
    Pose start, end;
    BodyModel rig;
    controls.phase = 0;
    check(jumpTarget(controls, settings, start), "missing start");
    check(compileBody(trial.species, start, settings.loadScale, rig), "invalid reference rig");
    check((rig.propMass > 0) == controls.acting, "incorrect prop");
    controls.phase = 1;
    check(jumpTarget(controls, settings, end), "missing finish");
    check(std::abs(yaw(end) - yaw(start) - angle) < 1e-10, "incorrect final heading");
    const double flight = std::sqrt(8 * apex / settings.gravity);
    const double release = .5 * (1 - flight / start.duration);
    check(release > 0 && release < .5, "missing ground or air phase");
    const double nominal = (7 * driveTimeScale + 2) * std::sqrt(2 * trial.apex / settings.gravity);
    const double scale = leap ? std::max({1., stride, std::sqrt(controls.lift)}) : std::sqrt(controls.lift);
    const double reserve = driveTimeScale * (scale * std::sqrt(8 * trial.apex / settings.gravity) - flight);
    check(std::abs(start.duration - nominal * scale - reserve) < 1e-12, "incorrect support time");
    auto planned = settings;
    check(launchPlan(controls, start, planned) && planned.launch &&
          std::abs(planned.launch->time - release * start.duration) < 1e-12,
          "incorrect time to takeoff");

    auto samplePoints = [&](double phase, Pose& pose) {
        controls.phase = phase;
        check(jumpTarget(controls, settings, pose), "unreachable target");
        check(pose.duration == start.duration && pose.travel == travel, "variable timing or travel");
        PointVectors result;
        check(bodyTargets(rig, pose, result), "changed binding or bone length");
        return result;
    };

    constexpr int steps = 400;
    const double dt = start.duration / steps;
    Vec3 initial{}, previous{}, before{};
    double minHeight = 0, peakDrive = 0;
    for (int step = 0; step <= steps; ++step) {
        const double phase = static_cast<double>(step) / steps;
        Pose pose;
        const auto positions = samplePoints(phase, pose);
        const auto com = centre(rig, positions);
        if (step == 0) initial = com;
        const auto shift = com - initial;
        minHeight = std::min(minHeight, shift.z);
        check(std::abs(shift.y) < 1e-9, "COM veered off course");
        const bool flying = phase > release && phase < 1 - release;
        for (std::size_t i = 0; i < rig.count; ++i) {
            const Vec3 p = positions.at(i);
            check(p.z >= 0, "point beneath floor");
            if (!rig.points.at(i).foot) continue;
            check(pose.joints.at(i).planted != flying, "invalid contact schedule");
            if (flying) {
                check(p.z > 0, "foot failed to clear floor");
                if (step == steps / 2) check(p.z > apex, "missing tuck");
            } else {
                const Pose& anchor = phase < .5 ? start : end;
                check(p.z == 0 && length(p - anchor.joints.at(i).position) < 1e-10,
                      "sliding foot in support");
            }
        }
        if (flying) {
            const double offset = (phase - .5) * start.duration;
            check(std::abs(shift.z - (apex - .5 * settings.gravity * offset * offset)) < 1e-9,
                  "incorrect ballistic path");
        }
        if (step >= 2) {
            const Vec3 accel = (com - 2 * previous + before) / (dt * dt);
            const Vec3 force = accel / settings.gravity + Vec3{0, 0, 1};
            check(force.z >= -1e-5, "downward support force");
            peakDrive = std::max(peakDrive, force.z);
            if (flying && phase - 2.0 / steps > release) {
                check(length(force) < 1e-5, "external impulse during flight");
            }
            const double demand = trial.distance / (trial.apex * std::pow(2 + driveTimeScale, 2));
            check(demand < settings.friction &&
                  std::hypot(force.x, force.y) <= demand * force.z + 2e-5,
                  "leap exceeds nominal traction budget");
        }
        before = previous;
        previous = com;
    }
    check(minHeight < -.8 * apex, "missing crouch");
    check(peakDrive > 3 && peakDrive < 4.2, "drive outside force budget");
    check(length(previous - initial - Vec3{travel, 0, 0}) < 1e-9, "incorrect COM destination");

    // Probe both sides of contact changes. Include the grip load when
    // checking rest at the endpoints and continuous velocity at toe-off.
    constexpr double delta = 1e-6;
    for (const double phase : {0.0, release, 1 - release, 1.0}) {
        Pose pose;
        const auto prior = samplePoints(std::max(0.0, phase - delta), pose);
        const auto now = samplePoints(phase, pose);
        const auto next = samplePoints(std::min(1.0, phase + delta), pose);
        for (std::size_t i = 0; i < rig.count; ++i) {
            const Vec3 jump = next.at(i) - 2 * now.at(i) + prior.at(i);
            check(length(jump) / (delta * start.duration) < .002, "discontinuous velocity");
        }
    }
}

void rejected() {
    Pose out;
    out.travel = 123;
    auto reject = [&](Controls c, PhysicsSettings settings) {
        check(!jumpTarget(c, settings, out), "invalid input accepted");
        check(out.travel == 123 && out.count == 0, "partial jump output");
    };
    PhysicsSettings settings{.movement = Movement::jump};
    reject({.phase = std::numeric_limits<double>::quiet_NaN()}, settings);
    reject({.species = static_cast<Species>(255)}, settings);
    reject({.phase = 1.1}, settings);
    reject({}, {});
    reject({}, {.movement = static_cast<Movement>(255)});
    reject({}, {.loadScale = 0, .movement = Movement::jump});
    reject({}, {.gravity = 0, .movement = Movement::leap});

    Pose start;
    check(jumpTarget({}, settings, start) && launchPlan({}, start, settings), "launch plan rejected");
    const auto validGoal = *settings.launch;
    for (double duration : {std::numeric_limits<double>::denorm_min(), 3600.}) {
        start.duration = duration;
        check(!launchPlan({}, start, settings), "launch accepted mismatched timing");
        check(settings.launch && settings.launch->time == validGoal.time &&
              length(settings.launch->momentum - validGoal.momentum) == 0, "launch mutated on failure");
    }
}
} // namespace

int main() try {
    for (const Trial& trial : trials) {
        for (const auto movement : {Movement::jump, Movement::leap}) {
            for (bool loaded : {false, true}) {
                Controls controls{.species = trial.species, .acting = loaded};
                checkPath(trial, controls, {.movement = movement});
            }
            for (double lift : {.5, 1.5}) {
                for (double stride : {.5, 1.2}) {
                    const Controls controls{.species = trial.species, .stride = stride, .lift = lift,
                                            .action = 0, .acting = true};
                    checkPath(trial, controls, {.loadScale = 5, .movement = movement});
                }
            }
        }
    }
    rejected();
    std::cout << "72 jump and turning leap trajectories passed on six rigs.\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << "Jump planning failed: " << e.what() << '\n';
    return 1;
}
