#include <af/body_session.hpp>
#include <af/dynamics.hpp>
#include <af/take.hpp>

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;

void check(bool passed, const char* what) {
    if (!passed) throw std::runtime_error(what);
}

// Hold mean tensions fixed and perturb every particle. The change in total
// weighted cable length measures work independently of reaction scattering.
double potential(const BodyModel& model, const PointVectors& x, const Channels& tension) {
    const auto right = model.species <= Species::dinosaur ? 12 : 13;
    const auto y = normalized(x[3] - x[right]);
    const auto forward = normalized(cross(y, x[2] - x[0]));
    const Vec3 axes[]{forward, y, cross(forward, y)};
    double sum{};
    for (std::size_t i = 1; i < model.count; ++i) {
        const auto& rod = model.points[i];
        for (std::size_t k = 0; k < 6; ++k) {
            const auto site = x.at(rod.parent) + axes[k/2] * (k%2 ? -.5 : .5) * rod.rest;
            sum += tension[i][k] * length(site - x[i]);
        }
    }
    return sum;
}

void checkWork(const BodyModel& model, const BodyState& old, const LocomotionReport& drive, double dt) {
    constexpr double h = 1e-6;
    PointVectors plus{}, minus{};
    double work{};
    for (std::size_t i = 0; i < model.count; ++i) {
        const double t = static_cast<double>(i + old.tick);
        const Vec3 v{std::sin(2*t), std::cos(3*t), std::sin(5*t)};
        plus[i] = old.position[i] + h*v;
        minus[i] = old.position[i] - h*v;
        work += dot(drive.impulse[i], v);
    }
    const double delta = potential(model, plus, drive.tension) - potential(model, minus, drive.tension);
    check(std::abs(work + dt * delta / (2*h)) < 1e-8 * model.totalMass, "moving-site work");
}

void probe(Species species, bool acting) {
    Take take;
    check(take.replace({.species = species, .acting = acting}, {}), "take");
    Pose first;
    check(take.evaluate(0, first), "sample");
    constexpr double dt = .004;
    PhysicsSettings s{.assisted = false, .muscleOnly = true};
    BodySession initial;
    check(initial.begin(species, first, first, s, dt), "initial");
    const auto& model = initial.model();
    const auto start = initial.state();
    BodyState next;
    StepReport report;
    for (double bad : {-1., 2.01, std::numeric_limits<double>::quiet_NaN()}) {
        s.capacity = bad;
        check(!trialBody(model, start, s, dt, first, {}, next, report), "invalid capacity");
    }
    s.capacity = 1;
    s.assisted = true;
    check(!valid(s), "muscle drive with guide");
    s.assisted = false;
    auto invalid = start;
    invalid.activation[2][1] = std::numeric_limits<double>::quiet_NaN();
    check(!trialBody(model, invalid, s, dt, first, {}, next, report), "invalid memory");
    invalid = start;
    invalid.position[2] = invalid.position[0];
    check(!trialBody(model, invalid, s, dt, first, {}, next, report), "missing torso axis");

    s.capacity = 0;
    check(trialBody(model, start, s, dt, first, {}, next, report), "passive step");
    check(report.locomotion.saturated > 0 && report.locomotion.peakTension == 0 &&
          report.work.motors == 0 && report.work.muscle == 0 && report.assistForce == 0,
          "unexpected passive drive");
    const auto passive = next;
    s.capacity = .005;
    auto current = start;
    for (int t = 0; t < 12; ++t) {
        check(trialBody(model, current, s, dt, first, {}, next, report), "limited step");
        check(report.locomotion.saturated > 0 && report.locomotion.peakActivation > .5,
              "missing saturation");
        checkWork(model, current, report.locomotion, dt);
        current = next;
    }
    s.strength = 0;
    check(trialBody(model, current, s, dt, first, {}, next, report), "decay");
    check(report.locomotion.peakTension > 0 && report.locomotion.saturated == 0, "lost history");
    for (std::size_t i = 1; i < model.count; ++i) {
        for (std::size_t k = 0; k < 6; ++k)
            check(std::abs(next.activation[i][k] - std::exp(-dt/.002)*current.activation[i][k]) < 1e-14,
                  "unexpected excitation");
    }
    check(initial.advance(1, first), "powered step");
    check(length(initial.state().velocity[0] - passive.velocity[0]) > .0001, "no effect of ablation");

    // On a cold start the largest tension is a static requirement. Give
    // just that route 10% spare capacity and slow its response. Its first
    // interval now has insufficient time, despite enough static strength.
    const auto& powered = initial.report().locomotion;
    s.strength = 1;
    s.capacity = 1;
    for (std::size_t i = 1; i < model.count; ++i) {
        for (int k = 0; k < 6; ++k) {
            if (powered.tension[i][k] == powered.peakTension)
                s.condition = {i, k, powered.peakTension * 1.1 / (8 * 9.81 * (model.totalMass - model.propMass)), 4};
        }
    }
    const auto point = s.condition.point;
    const auto channel = static_cast<std::size_t>(s.condition.channel);
    check(point > 0 && channel < 6 && s.condition.scale <= 1, "dominant route");
    for (const auto reason : {DriveBound::response, DriveBound::capacity}) {
        if (reason == DriveBound::capacity) {
            s.condition.scale = 0;
            s.condition.responseMs = 2;
        }
        check(trialBody(model, start, s, dt, first, {}, next, report), "conditioned trial");
        const auto& drive = report.locomotion;
        const auto& limit = drive.limit;
        check(limit.reason == reason && limit.point == point && limit.channel == channel &&
              limit.requested > limit.available && limit.missed > 0, "wrong limiting channel");
        if (reason == DriveBound::capacity)
            check(limit.available == 0 && drive.tension[point][channel] == 0, "disabled route pulled");
        checkWork(model, start, drive, dt);
        for (std::size_t i = 1; i < model.count; ++i)
            for (std::size_t k = 0; k < 6; ++k)
                if (i != point || k != channel)
                    check(std::abs(drive.tension[i][k] - powered.tension[i][k]) < 1e-8,
                          "unexpected weakening on a different route");
    }
    s.condition.channel = -1;
    check(trialBody(model, start, s, dt, first, {}, next, report), "disabled group");
    for (double value : report.locomotion.tension[point]) check(value == 0, "group still active");
    for (DriveCondition bad : {DriveCondition{model.count}, DriveCondition{0, 1},
                               DriveCondition{1, 6}, DriveCondition{1, -1, 1.1},
                               DriveCondition{1, -1, 1, .9}, DriveCondition{1, -1, 1, 50.1}}) {
        s.condition = bad;
        check(!trialBody(model, start, s, dt, first, {}, next, report), "invalid local condition");
    }
}
} // namespace

int main() {
    for (int rig = 0; rig < 6; ++rig) {
        for (bool acting : {false, true}) {
            try {
                probe(static_cast<af::Species>(rig), acting);
            } catch (const std::exception& e) {
                std::cerr << rig << " acting=" << acting << " failed " << e.what() << '\n';
                return 1;
            }
        }
    }
}
