#include <af/runtime.hpp>
#include <af/simulation.hpp>

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;

void require(bool ok, const char* label) {
    if (!ok) throw std::runtime_error(label);
}

void near(double actual, double expected, double tolerance, const char* label) {
    if (!(std::abs(actual - expected) <= tolerance)) {
        std::cerr << label << " measured " << actual << ", expected " << expected << '\n';
        throw std::runtime_error(label);
    }
}

void same(const ArmState& a, const ArmState& b) {
    require(a.tick == b.tick && a.support == b.support &&
            length(a.velocity - b.velocity) == 0 && length(a.angleDelta - b.angleDelta) == 0 &&
            a.fibre == b.fibre && a.activation == b.activation && a.tension == b.tension &&
            a.normalForce == b.normalForce && a.tangentForce == b.tangentForce &&
            a.markerError == b.markerError && a.shoulderShortfall == b.shoulderShortfall,
            "committed sample differs");
}

void testEquilibrium() {
    ArmSession session;
    ArmInput initial;
    initial.capacity = 300;
    initial.excitation = armPreload / initial.capacity;
    initial.downwardForce = 0;
    initial.shelf = false;
    for (std::uint64_t tick = 1; tick <= 240; ++tick) {
        const auto state = session.advance(tick, initial).value();
        near(state.tension, armPreload, 1e-10, "equilibrium tension");
        near(length(state.velocity), 0, 1e-10, "equilibrium velocity");
        near(state.markerError, 0, 1e-10, "equilibrium position");
        require(state.shoulderShortfall == 0, "unexpected overload");
    }
}

void checkStickingEnergy(const ArmState& s) {
    // Independent scalar projection onto (1, 0, -5.5), chapter 47.9.
    // The hand is stationary to first order, so the shelf and the
    // disturbance do no discrete work. All terms below are in joules.
    const auto square = [](double x) { return x * x; };
    const double kinetic = 0.5 * 0.222833333333333 * square(s.velocity.x);
    const double stored = 0.5 * (5000 * square(s.fibre) + 402.5 * square(s.angleDelta.x));
    const double tendon = (square(s.tension) - square(armPreload)) / (2 * 20000);
    const double work = -270 * s.activation * s.fibre - 0.05 * armPreload * s.angleDelta.x;
    const double viscous = (100 * square(s.fibre) + 8.05 * square(s.angleDelta.x)) / armTickSeconds;
    const double loss = kinetic + stored + square(s.tension - armPreload) / (2 * 20000);
    near(kinetic, 0.00000755807, 1e-11, "sticking kinetic energy");
    near(viscous, 0.00654956451, 1e-11, "physical dissipation");
    near(loss, 0.00339994659, 1e-11, "integration loss");
    near(kinetic + stored + tendon, work - viscous - loss, 1e-12, "energy balance");
}

void testSupport() {
    const auto free = ArmSession{}.advance(1, {.shelf = false}).value();
    require(free.support == Support::absent, "unexpected shelf");
    near(free.velocity.z, -0.280442507, 1e-8, "free wrist rate");
    near(free.tension, 266.10260, 1e-5, "free tendon");
    const auto dry = ArmSession{}.advance(1, {.friction = 0}).value();
    require(dry.support == Support::sliding && dry.tangentForce == 0, "frictionless shelf");
    near(dry.normalForce, 10.027996, 1e-6, "frictionless normal");
    near(dry.velocity.z, 0.03102551, 1e-8, "frictionless wrist rate");

    const auto supported = ArmSession{}.advance(1).value();
    require(supported.support == Support::sticking, "sticking rejected");
    near(supported.velocity.x, -0.0082362646, 1e-10, "shoulder rate");
    near(supported.velocity.y, 0, 1e-12, "elbow rate");
    near(supported.velocity.z, 0.0452994553, 1e-10, "wrist reversal");
    near(supported.activation, 0.9294308013, 1e-10, "activation");
    near(supported.fibre, 0.00052230615, 1e-11, "fibre displacement");
    near(supported.tension, 266.09319474, 1e-8, "tendon");
    near(supported.normalForce, 10.050173, 1e-6, "normal");
    near(supported.tangentForce, 0.771220, 1e-6, "tangent");
    near(supported.markerError, 1.46e-9, 1e-11, "nonlinear drift");
    near(supported.shoulderShortfall, 5.82525, 1e-10, "unsupported shoulder deficit");
    require(free.shoulderShortfall == supported.shoulderShortfall &&
            free.markerError > 0.00014, "support confused load with tracking error");

    checkStickingEnergy(supported);
    const auto slip = ArmSession{}.advance(1, {.friction = 0.03}).value();
    require(slip.support == Support::sliding, "slip rejected");
    near(slip.normalForce * armTickSeconds, 0.0418193921, 1e-10, "slip impulse");
    near(slip.tangentForce, 0.03 * slip.normalForce, 1e-12, "friction at cone edge");
    near(slip.velocity.z, 0.03659834, 1e-8, "slipping wrist rate");
    const auto lift = ArmSession{}.advance(1, {.downwardForce = -10}).value();
    require(lift.support == Support::separated && lift.normalForce == 0 &&
            lift.tangentForce == 0, "shelf pulled on released hand");
    std::cout << "Wrist " << free.velocity.z << " free, " << supported.velocity.z
              << " supported rad/s, tension " << supported.tension << " N\n";
}

void testRefinement() {
    const auto coarse = ArmSession{}.advance(1, {.friction = 0.08}).value();
    const auto split = ArmSession{}.advance(1, {.friction = 0.08, .substeps = 2}).value();
    require(coarse.support == Support::sticking && split.support == Support::sliding,
            "marginal surface missed slip");
    near(-std::sqrt(2.0) / 9 * split.velocity.y, -0.00004475, 1e-8, "split slip speed");
    const auto fine = ArmSession{}.advance(1, {.substeps = 1024}).value();
    near(fine.velocity.x, -0.00719285, 1e-8, "refined shoulder rate");
    near(fine.tension, 262.84667, 1e-5, "refined tendon");
    near(fine.normalForce, 9.97907, 1e-5, "mean refined normal");
    near(fine.tangentForce, 0.55219, 1e-5, "mean refined tangent");
}

void testTransactions() {
    ArmSession session;
    require(!session.advance(0) && !session.advance(2), "out-of-order initial tick");
    const auto first = session.advance(1).value();
    auto checkpoint = session;
    const double nan = std::numeric_limits<double>::quiet_NaN();
    for (const auto& invalid : {ArmInput{.friction = -1}, ArmInput{.friction = nan},
                               ArmInput{.downwardForce = nan}, ArmInput{.capacity = -1},
                               ArmInput{.capacity = std::numeric_limits<double>::infinity()},
                               ArmInput{.excitation = 1.01}, ArmInput{.excitation = nan},
                               ArmInput{.substeps = 0}, ArmInput{.substeps = maxArmSubsteps + 1}}) {
        require(!session.advance(2, invalid), "invalid trial accepted");
        same(session.state(), first);
    }
    require(!session.advance(1) && !session.advance(3), "stale or skipped tick");
    // Finite stress input with a released hand. A negative tendon tension
    // lies outside this fixture's domain. Discard every provisional substep.
    require(!session.advance(2, {.downwardForce = 1e7, .substeps = 128, .shelf = false}),
            "slack-tendon trajectory accepted");
    same(session.state(), first);
    const auto second = session.advance(2, {.substeps = 4}).value();
    same(first, checkpoint.state());
    same(second, checkpoint.advance(2, {.substeps = 4}).value());
    same(second, session.state());

    const auto free = session.advance(3, {.shelf = false}).value();
    require(!session.advance(4), "inserted shelf through penetrated hand");
    same(free, session.state());
    auto inconsistent = first;
    inconsistent.tension += 1;
    require(!trialArm(inconsistent, {}), "inconsistent series state accepted");
    auto last = first;
    last.tick = std::numeric_limits<std::uint64_t>::max();
    require(!trialArm(last, {}), "tick overflow");
}
} // namespace

int main() try {
    testEquilibrium();
    testSupport();
    testRefinement();
    testTransactions();
    return 0;
} catch (const std::exception& error) {
    std::cerr << "Arm runtime regression failed: " << error.what() << '\n';
    return 1;
}
