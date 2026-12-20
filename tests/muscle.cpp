#include <af/motion.hpp>
#include <af/muscle.hpp>

#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <numbers>
#include <stdexcept>
#include <type_traits>

namespace {
using namespace af;
constexpr double dt = 1.0 / 240;
constexpr double nanValue = std::numeric_limits<double>::quiet_NaN();

void check(bool ok, const char* label) {
    if (!ok) throw std::runtime_error(label);
}

void near(double measured, double expected, const char* label) {
    check(std::abs(measured - expected) <= 1e-9, label);
}

void mechanics(const BodyModel& body, const PointVectors& x, const PointVectors& v,
               const MuscleReport& report) {
    Vec3 impulse{}, moment{};
    double work = 0;
    for (std::size_t i = 0; i < body.count; ++i) {
        const auto j = report.impulse.at(i);
        check(finite(j) && length(j) <= body.points.at(i).mass * max_muscle_acceleration * dt + 1e-11,
              "particle acceleration bound");
        impulse = impulse + j;
        moment = moment + cross(x.at(i), j);
        work += dot(v.at(i), j);
    }
    near(length(impulse), 0, "muscles generated net momentum");
    near(length(moment), 0, "muscles generated net angular momentum");
    near(work, report.work, "particle work differs from virtual work");
}

void walk(Species species, bool loaded) {
    Controls controls{.species = species, .acting = loaded};
    Pose pose;
    BodyModel body;
    MuscleRig rig;
    CompiledMuscles model;
    PointVectors x{}, v{};
    check(sample(controls, pose) && compileBody(species, pose, 1, body) &&
          defaultMuscles(body, pose, rig) && compileMuscles(body, rig, model) &&
          bodyTargets(body, pose, x), "failed to compile preset");
    check(rig.species == species && rig.count == model.count() && rig.count >= 9, "wrong preset");
    MuscleState state;
    MuscleReport report;
    check(stepMuscles(model, x, v, dt, state, report), "inactive preset rejected");
    for (const auto j : report.impulse) near(length(j), 0, "inactive preset produced impulse");
    for (std::size_t i = 0; i < rig.count; ++i) {
        auto& muscle = rig.muscles.at(i);
        check(!muscleName(i).empty() && muscle.capacity > 0, "unnamed or ineffective preset");
        near(muscle.restLength, report.samples.at(i).length, "wrong preset rest geometry");
        muscle.excitation = .6;
        if (i % 2) {
            muscle.onset = .203;
            muscle.release = .608;
        }
    }
    const double rest = rig.muscles[0].restLength;
    rig.muscles[0].origin.fraction = .8;
    check(fitMuscle(body, pose, rig.muscles[0]) && rig.muscles[0].restLength != rest,
          "attachment edit did not refit length");
    ++rig.revision;
    check(compileMuscles(body, rig, model), "edited rig rejected");
    check(!stepMuscles(model, x, v, dt, state, report), "stale activation history reused");
    state = {};
    const auto count = rig.count;
    rig = {}; // compiled routes must own their data
    for (int frame = 1; frame <= 240; ++frame) {
        controls.phase = frame / 240.0;
        const auto previous = x;
        check(sample(controls, pose) && bodyTargets(body, pose, x), "bad walk");
        for (std::size_t i = 0; i < body.count; ++i) {
            x[i].x += pose.travel * controls.phase;
            v[i] = (x[i] - previous[i]) / dt;
        }
        check(stepMuscles(model, x, v, dt, state, report, (frame - 1) * dt, dt),
              "walk muscle step failed");
        mechanics(body, x, v, report);
        double sum = 0;
        for (std::size_t i = 0; i < count; ++i) {
            const auto& s = report.samples.at(i);
            const double onset = i % 2 ? .203 : 0;
            const double release = i % 2 ? .608 : 1;
            const double time = frame * dt;
            const double rise = std::max(0.0, std::min(time, release) - onset);
            const double decay = std::max(0.0, time - release);
            check(s.length > 0 && (rise > 0 ? s.tension > 0 : s.tension == 0) &&
                  finite(s.momentArm), "bad cable tension");
            near(s.activation, -.6 * std::expm1(-rise / .04) * std::exp(-decay / .04),
                 "activation timing");
            near(s.work, -s.tension * s.rate * dt, "cable work sign");
            sum += s.work;
        }
        near(report.work, sum, "missing cable work");
        if (loaded) near(length(report.impulse.at(pose.count)), 0, "muscle pinned to payload");
    }
}

struct Jaw {
    BodyModel body{};
    MuscleRig rig{};
    PointVectors position{}, velocity{};

    explicit Jaw(double q = 0) {
        // Chapter 51.4. The endpoints are halfway along two 80 mm segments.
        body.count = 4;
        body.totalMass = 80;
        body.points[0] = {-1, 20, 0, false};
        body.points[1] = {0, 20, .08, false};
        body.points[2] = {0, 20, .08, false};
        body.points[3] = {0, 20, .06, false};
        position[1] = {.08, 0, 0};
        position[2] = {.08 * std::sin(q), -.08 * std::cos(q), 0};
        position[3] = {0, .06, 0};
        velocity[2] = cross({0, 0, 1}, position[2]);
        rig.count = 1;
        rig.muscles[0] = {{1, .5}, {2, .5}, 100, 1, .04};
    }

    MuscleReport pull() const {
        CompiledMuscles model;
        MuscleState state;
        state.revision = rig.revision;
        state.species = rig.species;
        state.count = rig.count;
        state.activation[0] = 1;
        MuscleReport report;
        check(compileMuscles(body, rig, model) &&
              stepMuscles(model, position, velocity, dt, state, report), "jaw solve");
        mechanics(body, position, velocity, report);
        return report;
    }
};

void leverage() {
    constexpr double limit = std::numbers::pi / 6;
    for (const double angle : {-limit, 0.0, limit}) {
        const auto s = Jaw(angle).pull().samples[0];
        const double delta = angle - std::numbers::pi / 2;
        near(s.length, .04 * std::sqrt(2 - 2 * std::cos(delta)), "jaw route length");
        near(s.momentArm.z, .04 * std::cos(.5 * delta), "jaw leverage");
        near(s.rate, -s.momentArm.z, "jaw shortening speed");
        near(s.tension, 100, "jaw active pull");
        constexpr double h = 1e-5;
        const double plus = Jaw(angle + h).pull().samples[0].length;
        const double minus = Jaw(angle - h).pull().samples[0].length;
        near(s.momentArm.z, (minus - plus) / (2 * h), "negative length derivative");
    }
    const auto low = Jaw(-limit).pull().samples[0];
    near(low.tension * low.momentArm.z, 2, "jaw torque at weakest pose");

    Jaw guided;
    guided.rig.muscles[0].guide = {3, 1};
    guided.velocity[3] = {1, 0, 0};
    const auto routed = guided.pull();
    check(length(routed.impulse[3]) > 0 && routed.samples[0].length > low.length,
          "missing guide reaction");
    near(routed.samples[0].momentArm.z, 0, "zero leverage at aligned guide");
}

void mechanicsLimits() {
    Jaw jaw;
    auto& m = jaw.rig.muscles[0];
    m.capacity = 0;
    m.stiffness = 1000;
    const auto stretched = jaw.pull().samples[0];
    near(stretched.tension, 1000 * (stretched.length - .04), "passive spring");
    m.damping = max_muscle_damping;
    near(jaw.pull().samples[0].tension, 0, "damper pushed on shortening cable");
    jaw.velocity[2] = -jaw.velocity[2];
    check(jaw.pull().work < 0, "lengthening failed to absorb work");
    m.restLength = .1;
    near(jaw.pull().samples[0].tension, 0, "slack passive tension");
    m.capacity = max_muscle_capacity;
    m.stiffness = max_muscle_stiffness;
    jaw.rig.muscles.fill(m);
    jaw.rig.count = max_muscles;
    const auto bounded = jaw.pull();
    check(bounded.scale > 0 && bounded.scale < 1, "aggregate limiter inactive");

    jaw.rig.count = 1;
    m.excitation = 0;
    m.capacity = 100;
    MuscleState state;
    state.revision = jaw.rig.revision;
    state.species = jaw.rig.species;
    state.count = jaw.rig.count;
    state.activation[0] = 1;
    CompiledMuscles model;
    MuscleReport report;
    check(compileMuscles(jaw.body, jaw.rig, model) &&
          stepMuscles(model, jaw.position, jaw.velocity, dt, state, report), "relaxation step");
    near(state.activation[0], std::exp(-dt / .04), "relaxation history");
    const double decay = -.04 * std::expm1(-dt / .04) / dt;
    near(report.samples[0].tension, 100 * decay, "relaxation impulse");
    state.revision = 0; // stale activation must not survive a fresh start
    m.excitation = 1;
    check(compileMuscles(jaw.body, jaw.rig, model) &&
          stepMuscles(model, jaw.position, jaw.velocity, dt, state, report), "onset step");
    near(state.activation[0], -std::expm1(-dt / .04), "fresh activation");
    near(report.samples[0].tension, 100 * (1 - decay), "first impulse integration");
    const double previous = state.activation[0];
    check(stepMuscles(model, jaw.position, jaw.velocity, dt, state, report, 0, .01, false),
          "post-clip relaxation step");
    near(state.activation[0], previous * std::exp(-dt / .04), "pulse restarted after landing");
    near(report.samples[0].tension, previous * 100 * decay, "post-clip impulse");
}

void windows() {
    Jaw jaw;
    auto& m = jaw.rig.muscles[0];
    m.onset = .25;
    m.release = .75;
    m.excitation = .8;
    m.stiffness = 1000;
    m.damping = 5;
    CompiledMuscles model;
    check(compileMuscles(jaw.body, jaw.rig, model), "window compile");
    MuscleState initial;
    initial.revision = jaw.rig.revision;
    initial.count = 1;
    initial.species = jaw.rig.species;
    initial.activation[0] = .3;
    const double ratio = dt / m.activationTime;
    const auto verify = [&](double phase, double step, double duty, double pulse) {
        auto state = initial;
        MuscleReport report;
        check(stepMuscles(model, jaw.position, jaw.velocity, dt, state, report, phase, step),
              "window crossing rejected");
        mechanics(jaw.body, jaw.position, jaw.velocity, report);
        const auto& s = report.samples[0];
        const double endpoint = .3 * std::exp(-ratio) + m.excitation * pulse;
        // Independent integral from tau * (a1 - a0) = integral(u - a).
        const double mean = duty * m.excitation + (.3 - endpoint) / ratio;
        const double passive = m.stiffness * (s.length - m.restLength) + m.damping * s.rate;
        near(state.activation[0], endpoint, "window history");
        near(s.activation, endpoint, "window sample");
        near(s.tension, m.capacity * mean + passive, "window mean and passive pull");
        return report;
    };
    const double half = -std::expm1(-.5 * ratio);
    const double quarter = -std::expm1(-.25 * ratio);
    verify(0, .25, 0, 0);                               // ends at onset
    verify(.75, .25, 0, 0);                             // starts at release
    verify(.25, .5, 1, -std::expm1(-ratio));            // exactly on
    verify(0, .5, .5, half);                            // partial rise
    verify(.5, .5, .5, half * std::exp(-.5 * ratio));   // partial decay
    verify(1, .5, .5, half);                            // wrap at start
    verify(.5, 1, .5, quarter * (1 + std::exp(-.75 * ratio)));
    const auto whole = verify(0, 1, .5, half * std::exp(-.25 * ratio));

    // Changing the tick partition must preserve the endpoint and accumulated
    // impulse for fixed geometry, even if the edges fall inside different ticks.
    for (int n : {2, 4, 7, 59}) {
        auto state = initial;
        Vec3 impulse{};
        double work = 0;
        for (int i = 0; i < n; ++i) {
            MuscleReport report;
            check(stepMuscles(model, jaw.position, jaw.velocity, dt / n, state, report,
                              static_cast<double>(i) / n, 1.0 / n), "partition rejected");
            impulse = impulse + report.impulse[2];
            work += report.work;
        }
        near(length(impulse - whole.impulse[2]), 0, "partition changed impulse");
        near(work, whole.work, "partition changed work");
        near(state.activation[0], whole.samples[0].activation, "partition changed history");
    }

    m.activationTime = max_activation_time;
    m.release = m.onset + 1e-6;
    m.stiffness = m.damping = 0;
    MuscleState fresh;
    MuscleReport shortPulse;
    check(compileMuscles(jaw.body, jaw.rig, model) &&
          stepMuscles(model, jaw.position, jaw.velocity, 1e-7, fresh, shortPulse),
          "narrow pulse rejected");
    check(shortPulse.samples[0].tension > 0 && shortPulse.samples[0].tension < 1e-11 &&
          fresh.activation[0] > 0, "narrow pulse lost");
}

void rejection() {
    Jaw jaw;
    CompiledMuscles model;
    check(compileMuscles(jaw.body, jaw.rig, model), "fixture setup failed");
    check(model.matches(jaw.body), "matching model rejected");
    const auto reject = [&](MuscleRig bad) {
        check(!compileMuscles(jaw.body, bad, model) && model.count() == 1, "bad rig accepted");
    };
    auto rig = jaw.rig;
    rig.version++;
    reject(rig);
    rig = jaw.rig;
    rig.revision = 0;
    reject(rig);
    rig = jaw.rig;
    rig.count = max_muscles + 1;
    reject(rig);
    rig = jaw.rig;
    rig.species = Species::elephant;
    reject(rig);
    for (int index : {-1, 0, 4, std::numeric_limits<int>::max()}) {
        rig = jaw.rig;
        rig.muscles[0].origin.joint = index;
        reject(rig);
    }
    for (const auto field : {&Muscle::excitation, &Muscle::capacity, &Muscle::restLength,
                             &Muscle::stiffness, &Muscle::damping, &Muscle::activationTime,
                             &Muscle::onset, &Muscle::release}) {
        rig = jaw.rig;
        rig.muscles[0].*field = nanValue;
        reject(rig);
    }
    rig = jaw.rig;
    rig.muscles[0].onset = -.1;
    reject(rig);
    rig.muscles[0].onset = .5;
    for (double end : {.4, .5, 1.1}) {
        rig.muscles[0].release = end;
        reject(rig);
    }
    rig = jaw.rig;
    rig.muscles[0].guide = rig.muscles[0].origin;
    reject(rig);
    rig = jaw.rig;
    rig.muscles[0].insertion.fraction = -.1;
    reject(rig);
    auto body = jaw.body;
    body.species = Species::elephant;
    check(!model.matches(body), "foreign rig accepted");
    body = jaw.body;
    body.points[1].parent = 1;
    check(!model.matches(body) && !compileMuscles(body, jaw.rig, model), "cycle accepted");
    body = jaw.body;
    body.points[2].mass = 0;
    check(!compileMuscles(body, jaw.rig, model), "zero point mass accepted");

    MuscleState state;
    MuscleReport report;
    report.work = 99;
    const auto invalidStep = [&](double duration, double phase = 0, double phaseStep = 1) {
        check(!stepMuscles(model, jaw.position, jaw.velocity, duration, state, report, phase, phaseStep),
              "bad step accepted");
        check(state.revision == 0 && report.work == 99, "step published partial results");
    };
    invalidStep(nanValue);
    invalidStep(0);
    invalidStep(1);
    for (double value : {-.1, 1.1, nanValue, std::numeric_limits<double>::infinity()}) {
        invalidStep(dt, value);
        invalidStep(dt, 0, value);
    }
    invalidStep(dt, 0, 0);
    state.activation[0] = 2;
    invalidStep(dt);
    state = {};
    jaw.velocity[0].x = nanValue;
    invalidStep(dt);
    jaw.velocity = {};
    jaw.position[2] = jaw.position[1];
    invalidStep(dt);
}
} // namespace

int main() try {
    static_assert(std::is_trivially_copyable_v<CompiledMuscles>);
    for (auto species : {Species::human, Species::dinosaur, Species::crocodile,
                         Species::cheetah, Species::giraffe, Species::elephant})
        for (bool loaded : {false, true}) walk(species, loaded);
    leverage();
    mechanicsLimits();
    windows();
    rejection();
    std::cout << "Twelve moving muscle rigs, timed excitation, leverage, momentum, work and rollback passed.\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << "Muscle regression failed: " << e.what() << '\n';
    return 1;
}
