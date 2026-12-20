#include <af/body_session.hpp>
#include <af/dynamics.hpp>
#include <af/motion.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

void near(double actual, double expected, const char* message, double tolerance = 1e-10) {
    if (!(std::abs(actual - expected) <= tolerance)) {
        std::cerr << message << " expected " << expected << " got " << actual << '\n';
        throw std::runtime_error(message);
    }
}

Pose target(Controls input, double phase) {
    input.phase = phase;
    Pose pose;
    require(sample(input, pose), "invalid walk target");
    for (std::size_t i = 0; i < pose.count; ++i) pose.joints.at(i).position.x += phase * pose.travel;
    return pose;
}

MuscleRig presets(Controls input) {
    BodyModel model;
    MuscleRig rig;
    const auto start = target(input, 0);
    require(compileBody(input.species, start, 1, model) && defaultMuscles(model, start, rig),
            "cannot prepare muscle rig");
    return rig;
}

// Distinguish work evaluated at the old virtual velocities from actual
// midpoint impulse work. The former tests cable routing. The latter enters
// the exact discrete kinetic energy balance, including the other motors.
void checkWork(const BodySession& body, const BodyState& old) {
    const auto& report = body.report();
    const auto& w = report.work;
    const auto& model = body.model();
    const auto& next = body.state();
    double initialWork = 0, midpointWork = 0, change = 0;
    Vec3 net{}, moment{};
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto j = report.muscles.impulse[i];
        const auto mean = .5 * (old.velocity[i] + next.velocity[i]);
        net = net + j;
        moment = moment + cross(old.position[i], j);
        initialWork += dot(j, old.velocity[i]);
        midpointWork += dot(j, mean);
        change += model.points[i].mass * (dot(next.velocity[i] - old.velocity[i], mean) +
                                         9.81 * (next.position[i].z - old.position[i].z));
    }
    near(length(net), 0, "muscle injected linear momentum");
    near(length(moment), 0, "muscle injected angular momentum");
    near(initialWork, report.muscles.work, "virtual work");
    near(midpointWork, w.muscle, "actual muscle work");
    const double other = w.motors + w.floor + w.guide + w.rods + w.integration;
    near(change, other + midpointWork, "unaccounted energy", 1e-8 * model.totalMass);
    near(w.push, 0, "unexpected push");
}

double compare(const PhysicsClip& original, const PhysicsClip& trial) {
    require(original.frames.size() == steps + 1 && trial.frames.size() == steps + 1 &&
            original.duration == trial.duration && original.mass == trial.mass, "clip layout changed");
    double maximum = 0;
    for (std::size_t t = 0; t < original.frames.size(); ++t) {
        const auto& a = original.frames[t].pose;
        const auto& b = trial.frames[t].pose;
        require(a.count == b.count && a.prop.joint == b.prop.joint, "rig mismatch");
        for (std::size_t i = 0; i < a.count; ++i) {
            const double d = length(a.joints.at(i).position - b.joints.at(i).position);
            require(std::isfinite(d), "invalid particle motion");
            maximum = std::max(maximum, d);
        }
    }
    return maximum;
}

void walk(Controls input) {
    auto rig = presets(input);
    PhysicsClip baseline, inactive, active;
    require(simulate(input, {}, baseline) && simulate(input, {}, inactive, {}, 1, &rig),
            "passive baseline rejected");
    near(compare(baseline, inactive), 0, "inactive muscles changed trajectories", 0);
    require(baseline.ticks == inactive.ticks, "inactive rig changed rate");
    for (std::size_t i = 0; i < baseline.frames.size(); ++i) {
        const auto& a = baseline.frames[i];
        const auto& b = inactive.frames[i];
        require(length(a.com - b.com) == 0 && length(a.groundForce - b.groundForce) == 0 &&
                length(a.pose.prop.axis - b.pose.prop.axis) == 0 && a.contacts == b.contacts &&
                a.assistForce == b.assistForce, "inactive rig changed physics");
    }

    rig.muscles[0].excitation = .6;
    require(simulate(input, {}, active, {}, 1, &rig), "excited preview rejected");
    const auto displacement = compare(baseline, active);
    require(displacement > 1e-6, "reported excitation had no effect on motion");
    const int ticks = active.ticks;
    require(ticks > 0 && ticks % steps == 0, "invalid preview rate");
    const double dt = active.duration / ticks;
    const auto pull = rig.muscles[0];
    BodySession run;
    require(run.begin(input.species, target(input, 0), target(input, 1.0 / ticks), {}, dt, &rig),
            "muscle session rejected");
    rig = {}; // the session must own its compiled routes
    double absoluteWork = 0;
    for (int i = 1; i <= ticks; ++i) {
        const auto old = run.state();
        require(run.advance(i, target(input, static_cast<double>(i) / ticks)), "muscle step rejected");
        const auto& report = run.report();
        const auto& cable = report.muscles.samples[0];
        const double start = std::exp(-(i - 1) * dt / pull.activationTime);
        const double end = std::exp(-i * dt / pull.activationTime);
        const double mean = pull.excitation * (1 - (start - end) * pull.activationTime / dt);
        near(cable.activation, pull.excitation * (1 - end), "activation history");
        near(cable.tension, mean * pull.capacity * report.muscles.scale, "integrated tension", 1e-8);
        near(cable.work, -dt * cable.rate * cable.tension, "individual virtual work");
        checkWork(run, old);
        absoluteWork += std::abs(report.work.muscle);
        if (i % (ticks / steps) == 0) {
            const auto& frame = active.frames.at(i / (ticks / steps));
            near(frame.muscles[0].activation, cable.activation, "preview activation");
            near(frame.muscles[0].tension, cable.tension, "preview tension");
            near(frame.muscleScale, report.muscles.scale, "preview limiter");
            near(length(frame.com - report.com), 0, "preview state differs from replay");
        }
    }
    require(absoluteWork > 1e-6, "active route did no work");
    std::cout << "Rig " << static_cast<int>(input.species) << (input.acting ? " loaded" : " empty")
              << ", peak displacement " << displacement << " m, absolute muscle work " << absoluteWork << " J\n";
}

void same(const BodySession& a, const BodySession& b) {
    const auto& x = a.state();
    const auto& y = b.state();
    require(x.tick == y.tick && x.muscles.revision == y.muscles.revision &&
            x.muscles.activation == y.muscles.activation && x.muscles.count == y.muscles.count &&
            x.muscles.species == y.muscles.species && a.report().work.muscle == b.report().work.muscle &&
            a.report().muscles.work == b.report().muscles.work, "muscle history or work changed");
    for (std::size_t i = 0; i < a.model().count; ++i) {
        require(length(x.position[i] - y.position[i]) == 0 && length(x.velocity[i] - y.velocity[i]) == 0 &&
                length(a.report().muscles.impulse[i] - b.report().muscles.impulse[i]) == 0,
                "particle or cable impulse changed");
    }
}

void rollback() {
    constexpr double dt = 1.0 / 240;
    const Controls input{.acting = true};
    auto rig = presets(input);
    rig.muscles[0].excitation = 1;
    const auto start = target(input, 0);
    const auto first = target(input, dt / start.duration);
    const auto second = target(input, 2 * dt / start.duration);
    BodySession run;
    require(run.begin(input.species, start, first, {}, dt, &rig) && run.advance(1, first),
            "could not start rollback case");
    auto checkpoint = run;

    // An excessive but finite impulse reaches the constraint solve after
    // activation has already evolved in the trial state.
    require(!run.advance(2, second, {0, 100000, 0}), "impossible update succeeded");
    same(run, checkpoint);
    auto malformed = rig;
    malformed.muscles.at(malformed.count - 1).capacity = std::numeric_limits<double>::quiet_NaN();
    require(!run.begin(input.species, start, first, {}, dt, &malformed), "invalid reset succeeded");
    same(run, checkpoint);
    require(run.advance(2, second) && checkpoint.advance(2, second), "retry rejected");
    same(run, checkpoint);
    near(run.report().muscles.samples[0].activation, 1 - std::exp(-2 * dt / rig.muscles[0].activationTime),
         "activation advanced twice");

    PhysicsClip clip;
    require(simulate(input, {}, clip), "rollback preview fixture");
    const auto* storage = clip.frames.data();
    require(!simulate(input, {}, clip, {}, 1, &malformed) && storage == clip.frames.data(),
            "failed preview replaced committed clip");
}

void foreignRig() {
    // Both rigs start from an empty activation history. A foreign route
    // could otherwise apply one end of a force outside the smaller body.
    constexpr double dt = 1.0 / 240;
    const Controls other{.species = Species::elephant};
    const auto elephant = target(other, 0);
    auto routes = presets(other);
    routes.muscles[0].origin = {1, .5};
    routes.muscles[0].insertion = {static_cast<int>(elephant.count) - 1, .5};
    routes.muscles[0].excitation = 1;
    BodyModel large;
    CompiledMuscles compiled;
    require(compileBody(other.species, elephant, 1, large) && compileMuscles(large, routes, compiled),
            "foreign fixture failed");

    const PhysicsSettings settings{.strength = 0, .assisted = false, .gravity = 0};
    auto human = target({}, 0);
    for (std::size_t i = 0; i < human.count; ++i) human.joints[i].position.z += 2;
    BodySession run;
    require(run.begin(Species::human, human, human, settings, dt), "isolated trial failed");
    BodyState next;
    StepReport report;
    require(!trialBody(run.model(), run.state(), settings, dt, human, {}, next, report, &compiled),
            "foreign compiled route accepted");
}
} // namespace

int main() {
    try {
        for (auto species : {Species::human, Species::dinosaur, Species::crocodile, Species::cheetah,
                             Species::giraffe, Species::elephant}) {
            for (bool loaded : {false, true}) walk({.species = species, .acting = loaded});
        }
        rollback();
        foreignRig();
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
