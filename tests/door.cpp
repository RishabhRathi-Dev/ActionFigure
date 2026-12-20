#include <af/door.hpp>

#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;

void check(bool ok, const char* reason) {
    if (!ok) throw std::runtime_error(reason);
}

void near(double actual, double expected, const char* reason, double tolerance = 1e-10) {
    if (!(std::abs(actual - expected) <= tolerance)) {
        std::cerr << reason << " expected " << expected << " got " << actual << '\n';
        throw std::runtime_error(reason);
    }
}

void checkHold() {
    const auto a = loadedReach(0).value();
    const auto b = loadedReach(1).value();
    near(length(a.grip - Vec3{.35, 0, 1.1}), 0, "grip A");
    near(length(a.elbow - Vec3{0, 0, 1.1}), 0, "initial elbow branch");
    near(length(b.grip - Vec3{.55, 0, 1.4}), 0, "grip B");
    near(length(a.velocity) + length(b.velocity), 0, "nonstationary endpoints");
    near(length(a.torque - Vec3{5.83695, 5.83695, 1.17720}), 0, "A torque");
    near(length(b.torque - Vec3{13.32525, 4.80145, 1.17720}), 0, "B torque");
    const auto empty = loadedReach(1, {.payload = 0}).value();
    near(length(b.grip - empty.grip), 0, "mass edit changed pose");
    near(b.torque.x - empty.torque.x, 9.81 * .55, "missing load contribution");
    near(length(empty.torque - Vec3{7.92975, 1.91295, .1962}), 0, "unloaded torque");

    const auto before = loadedReach(std::nextafter(1.2, 0.0)).value();
    const auto weakened = loadedReach(72.0 / 60).value();
    near(before.shoulderLimit, 14.5, "premature capacity change");
    near(weakened.shoulderLimit, 13, "preload scaled with active cable");
    near(weakened.shoulderShortfall, .32525, "hold shortage");
    near(length(before.torque - weakened.torque), 0, "capacity altered request");
    near(length(before.grip - weakened.grip), 0, "capacity jumped position");
    near(length(before.velocity - weakened.velocity), 0, "capacity jumped velocity");
    near(loadedReach(1.5, {.payload = 0}).value().shoulderShortfall, 0, "feasible hold");
}

double elbowPeak(double duration, ReachTiming timing) {
    const ReachFixture f{.duration = duration, .timing = timing};
    double peak = 0;
    for (int i = 0; i <= 10000; ++i) {
        const auto sample = loadedReach(duration * i / 10000, f).value();
        near(length(sample.elbow - Vec3{0, 0, 1.4}), .30, "upper length");
        near(length(sample.grip - Vec3{.10, 0, 0} - sample.elbow), .25, "forearm length");
        peak = std::max(peak, sample.torque.y);
    }
    return peak;
}

void checkTiming() {
    const auto quarter = loadedReach(.25).value();
    near(length(quarter.torque - Vec3{8.72648, 6.67762, 1.37970}), 0, "quarter audit", 1e-5);
    const auto middle = loadedReach(.5).value();
    near(length(middle.torque - Vec3{9.81740, 5.31376, 1.17720}), 0, "midpoint inertia", 1e-5);
    const auto early = loadedReach(.5, {.timing = ReachTiming::early}).value();
    near(length(early.grip - Vec3{.48125, 0, 1.296875}), 0, "shifted midpoint");
    near(elbowPeak(1, ReachTiming::even), 6.750, "one-second even peak", .0005);
    near(elbowPeak(1, ReachTiming::early), 7.142, "one-second early peak", .0005);
    const double evenPeak = elbowPeak(40.0 / 60, ReachTiming::even);
    const double earlyPeak = elbowPeak(40.0 / 60, ReachTiming::early);
    near(evenPeak, 7.903, "short even peak", .0005);
    near(earlyPeak, 8.780, "short early peak", .0005);
    check(evenPeak < 8 && earlyPeak > 8, "timing failed to expose elbow limit");
}

void checkDoor() {
    DoorSession press;
    near(press.advance(1).value().handleForce(), 0, "force before touch");
    near(press.advance(1.2).value().requestedImpulse, 3, "ramp area");
    const auto before = press.advance(84.0 / 60, KeySide::before).value();
    near(before.requested, 30, "requested press");
    near(before.firstBound, 40, "healthy bound");
    near(before.handleImpulse(), 9, "healthy impulse");
    check(!before.capacityEvents, "early event");
    auto restartBefore = press;
    const auto after = press.advance(1.4).value();
    check(after.capacityEvents == 1, "missed event");
    near(after.retained, .5, "retained capacity");
    near(after.firstBound, 20, "weakened bound");
    near(after.handleForce(), 20, "weakened force");
    near(after.requested, before.requested, "capacity overwrote command");
    near(after.handleImpulse(), before.handleImpulse(), "event added impulse");
    near(openingAcceleration(after.handleForce()).value(), 10.0 / 6, "opened after key");
    near(openingAcceleration(before.handleForce()).value(), 3, "opened before key");
    near(openingAcceleration(20, {.radius = .4}).value(), 2.0 / 6, "changed hinge geometry");
    auto restartAfter = press;
    const auto retry = press.advance(1.4).value();
    check(retry.capacityEvents == 1 && retry.retained == .5, "duplicate capacity loss");
    check(!press.advance(1.4, KeySide::before), "rewound across event without checkpoint");
    check(!press.advance(1.39), "accepted backwards clock");
    near(press.state().handleImpulse(), after.handleImpulse(), "failed update changed history");

    const auto one = press.advance(96.0 / 60).value();
    near(one.requestedImpulse - one.handleImpulse(), 2, "single-hand deficit");
    const auto both = press.advance(102.0 / 60).value();
    near(both.first, 20, "primary contribution");
    near(both.second, 10, "compensation");
    near(both.requestedImpulse - both.handleImpulse(), 2.5, "ramp deficit");
    const auto fade = press.advance(114.0 / 60).value();
    near(fade.first, 10, "first hand fade");
    near(fade.second, 5, "second hand fade");
    const auto end = press.advance(2.5).value();
    near(end.requestedImpulse, 24, "requested impulse");
    near(end.handleImpulse(), 21.5, "ideal handle impulse");
    near(end.handleForce(), 0, "residual force after release");
    for (auto* checkpoint : {&restartBefore, &restartAfter}) {
        const auto resumed = checkpoint->advance(2.5).value();
        near(resumed.firstImpulse, end.firstImpulse, "restart first-hand impulse");
        near(resumed.secondImpulse, end.secondImpulse, "restart second-hand impulse");
        check(resumed.capacityEvents == 1 && resumed.retained == .5, "restart repeated capacity loss");
    }
}

void changedHistory() {
    const auto healthy = DoorSession({.capacityTime = std::nullopt}).advance(2).value();
    near(healthy.handleImpulse(), 24, "dropped key undetected");
    check(!healthy.capacityEvents, "invented event");
    const auto late = DoorSession({.capacityTime = 34.0 / 24}).advance(2).value();
    near(late.handleImpulse() - 21.5, 10.0 / 60, "display-rounded key");
    const auto shorter = DoorSession({.handLever = .125}).advance(1.4).value();
    near(shorter.firstBound, 32, "retained outdated lever");
    near(shorter.first, 30, "revised hand force");
    const auto clipped = DoorSession({.capacityTime = 0, .secondLimit = 0}).advance(1.2).value();
    near(clipped.firstImpulse, 8.0 / 3, "did not split the initial saturation crossing");
    for (int fps : {24, 30, 60, 120, 240}) {
        DoorSession session;
        for (int frame = 0; frame <= 2 * fps; ++frame)
            check(session.advance(static_cast<double>(frame) / fps).has_value(), "scheduled update");
        near(session.state().handleImpulse(), 21.5, "display-dependent impulse");
        check(session.state().capacityEvents == 1, "display-dependent event");
    }
}

void invalid() {
    constexpr double nan = std::numeric_limits<double>::quiet_NaN();
    check(!loadedReach(nan) && !loadedReach(-1) && !loadedReach(0, {.duration = 0}) &&
          !loadedReach(0, {.payload = -1}) && !loadedReach(0, {.retained = 1.01}) &&
          !loadedReach(0, {.timing = static_cast<ReachTiming>(88)}), "bad reach accepted");
    check(!DoorSession({.handLever = 0}).advance(1) &&
          !DoorSession({.capacityTime = nan}).advance(1) &&
          !DoorSession({.retained = -.3}).advance(1) &&
          !DoorSession({.request = nan}).advance(1), "bad press accepted");
    DoorSession session;
    check(!session.advance(nan) && !session.advance(2.6) &&
          !session.advance(1, static_cast<KeySide>(2)), "bad time or event side");
    near(session.state().seconds, 0, "failed update advanced time");
    check(!openingAcceleration(nan) && !openingAcceleration(20, {.inertia = 0}) &&
          !openingAcceleration(20, {.radius = -1}), "bad opening calculation");
}
} // namespace

int main() try {
    checkHold();
    checkTiming();
    checkDoor();
    changedHistory();
    invalid();
    std::cout << "Loaded arm, timing, capacity, door force, release and restart passed.\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << "Arm or door reference failed: " << e.what() << '\n';
    return 1;
}
