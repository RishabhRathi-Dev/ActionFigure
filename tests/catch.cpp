#include <af/catch.hpp>
#include <af/contact_pair.hpp>

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <utility>

namespace {
using namespace af;
constexpr double tick = 1.0 / 240;

void check(bool ok, const char* label) {
    if (!ok) throw std::runtime_error(label);
}

void near(double actual, double expected, const char* label) {
    if (!(std::abs(actual - expected) <= 1e-9)) {
        std::cerr << label << " expected " << expected << " got " << actual << '\n';
        throw std::runtime_error(label);
    }
}

CatchTrial solve(CatchState s = {}, const CatchModel& m = {}, double dt = tick) {
    const auto trial = trialCatch(s, m, dt);
    check(trial && trial->count > 0 && trial->count <= trial->intervals.size(), "trial rejected");
    const auto& end = trial->end;
    double clock = s.time;
    PalmPair impact{}, continuous{};
    for (std::size_t k = 0; k < trial->count; ++k) {
        const auto& segment = trial->intervals.at(k);
        const auto& p = segment.start;
        near(p.time, clock, "event time discontinuity");
        check(segment.duration >= 0, "negative interval");
        clock += segment.duration;
        for (std::size_t i = 0; i < 2; ++i) {
            check(segment.impact[i] >= 0 && segment.support[i] >= 0, "tensile reaction");
            if (segment.impact[i] > 0 || segment.support[i] > 0) {
                near(p.height + m.arm[i] * p.angle, p.palmHeight[i], "force across open gap");
                near(p.speed + m.arm[i] * p.spin, p.palmSpeed[i], "loaded point relative speed");
            }
            impact[i] += segment.impact[i];
            continuous[i] += segment.support[i] * segment.duration;
        }
    }
    near(clock, s.time + dt, "lost interval remainder");
    near(end.time, clock, "end clock");
    const double total = impact[0] + impact[1] + continuous[0] + continuous[1];
    near(trial->gravityImpulse, -m.mass * m.gravity * dt, "gravity impulse");
    near(m.mass * (end.speed - s.speed), total + trial->gravityImpulse, "bar linear momentum");
    near(m.mass * m.length * m.length / 12 * (end.spin - s.spin), trial->angularImpulse,
         "bar angular momentum");
    double torque = 0;
    for (std::size_t i = 0; i < 2; ++i) {
        near(impact[i], trial->impactImpulse[i], "impact ledger");
        near(continuous[i], trial->supportImpulse[i], "support ledger");
        const double load = impact[i] + continuous[i];
        torque += load * m.arm[i];
        near(end.palmSpeed[i] - s.palmSpeed[i], -load * m.palmMobility[i] - total * m.baseMobility,
             "palm and shared base reaction");
        check(end.height + m.arm[i] * end.angle >= end.palmHeight[i] - 1e-9, "penetration");
    }
    near(torque, trial->angularImpulse, "angular ledger");
    return *trial;
}

void simultaneous() {
    const auto narrow = solve({}, {.arm = {-.0005, .0005}});
    for (std::size_t i = 0; i < 2; ++i) {
        near(narrow.impactImpulse[i], 3, "narrow grip impact");
        near(narrow.intervals[0].support[i], 14.715, "narrow grip support");
    }

    const auto trial = solve();
    check(trial.count == 1, "split simultaneous hit");
    const auto& hit = trial.intervals.front();
    near(hit.impact[0], 3.6, "left impact");
    near(hit.impact[1], 2.4, "right impact");
    near(hit.support[0], 17.658, "left support");
    near(hit.support[1], 11.772, "right support");
    near(trial.end.speed, 0, "bar failed to stop");
    near(trial.end.spin, 0, "bar acquired spin");
    near(trial.end.angle, 0, "bar tilted");
}

void staggered() {
    const CatchState initial{.palmHeight = {-.003, 0}};
    const auto trial = solve(initial);
    check(trial.count == 2, "missed second impact");
    const auto& first = trial.intervals[0];
    near(first.impact[0], 0, "early left contact");
    near(first.impact[1], 96.0 / 43, "first right impact");
    near(first.start.speed, -54.0 / 43, "post-impact speed");
    near(first.start.spin, 120.0 / 43, "post-impact spin");
    const double closingSpeed = 90.0 / 43;
    near(first.start.speed - .30 * first.start.spin, -closingSpeed, "left closing speed");
    near(first.duration, .001428329923410638, "gravity-corrected event time");
    near(solve(initial, {.gravity = 0}).intervals[0].duration, .003 / closingSpeed,
         "zero gravity transit time");
    check(trial.intervals[1].impact[0] > 0 && trial.intervals[1].impact[1] > 0,
          "second hit omitted prior contact");
    near(trial.end.angle, .004, "final slope");
    near(trial.end.height, -.0018, "final centre height");
    near(trial.end.spin, 0, "residual spin");
    near(trial.end.speed, 0, "residual speed");
    // Split across the collision. The second trial must see the original
    // support constraint and complete the interval without double counting.
    const auto a = solve(initial, {}, .001);
    const auto b = solve(a.end, {}, tick - .001);
    near(b.end.angle, trial.end.angle, "split angle");
    near(b.end.height, trial.end.height, "split height");
    for (std::size_t i = 0; i < 2; ++i) {
        near(a.impactImpulse[i] + b.impactImpulse[i], trial.impactImpulse[i], "split impulses");
        near(a.supportImpulse[i] + b.supportImpulse[i], trial.supportImpulse[i], "split forces");
    }
    // Mirroring the receiving pose reverses spin but preserves hit timing.
    const auto reflected = solve({.palmHeight = {0, -.003}}, {.arm = {-.45, .30}});
    near(reflected.intervals[0].duration, first.duration, "mirror time");
    near(reflected.intervals[0].impact[0], first.impact[1], "mirror impulse");
    near(reflected.intervals[0].start.spin, -first.start.spin, "mirror spin");
}

void finiteHands() {
    const CatchModel model{.arm = {-.3, .3}, .palmMobility = {.5, .5}, .baseMobility = .1,
                           .gravity = 0};
    const auto hit = solve({}, model);
    const double expected = 2 / (2.0 / 3 + .5 + 2 * .1);
    near(hit.impactImpulse[0], expected, "left finite mass");
    near(hit.impactImpulse[1], expected, "right finite mass");
    near(hit.end.speed, -.7 * expected, "base-coupled receiving speed");
    near(hit.end.spin, 0, "finite symmetric contact spin");
    // Repeated release and recontact can fit in a single tick when the two
    // sliders approach at different speeds. All micro-impulses must balance.
    const CatchState moving{.speed = -.216408, .spin = .487899, .palmSpeed = {.225222, .268995}};
    const CatchModel receiving{.arm = {.240879, -.0710091}, .palmMobility = {.667276, .108511},
                               .baseMobility = .0206749, .gravity = 19.1312};
    const auto alternating = solve(moving, receiving);
    check(alternating.count > 8, "lost alternating contacts");
    // Permute the array order independently of the physical positions.
    for (double leftGap : {0.0, .00001, .003, .01}) {
        for (double rightGap : {0.0, .00001, .003, .01}) {
            for (double mobility : {0.0, .1, .5, 1.0}) {
                CatchState state{.palmHeight = {-leftGap, -rightGap}};
                CatchModel m{.palmMobility = {mobility, 2 * mobility}, .baseMobility = .1 * mobility};
                const auto forward = solve(state, m);
                std::swap(state.palmHeight[0], state.palmHeight[1]);
                std::swap(m.arm[0], m.arm[1]);
                std::swap(m.palmMobility[0], m.palmMobility[1]);
                const auto reverse = solve(state, m);
                check(forward.count == reverse.count, "order-dependent event count");
                for (std::size_t k = 0; k < forward.count; ++k) {
                    const auto& a = forward.intervals.at(k);
                    const auto& b = reverse.intervals.at(k);
                    near(a.duration, b.duration, "order-dependent event time");
                    near(a.start.speed, b.start.speed, "order-dependent bar speed");
                    near(a.start.spin, b.start.spin, "order-dependent bar spin");
                    for (std::size_t i = 0; i < 2; ++i) {
                        near(a.impact[i], b.impact[1-i], "order-dependent impulse");
                        near(a.support[i], b.support[1-i], "order-dependent support");
                    }
                }
            }
        }
    }
}

void branches() {
    const auto one = solve({}, {.arm = {.1, .45}});
    check(one.impactImpulse[0] > 0 && one.impactImpulse[1] == 0 && one.supportImpulse[1] == 0,
          "palm pulled on bar");
    check(one.end.height + .45 * one.end.angle > 0, "far palm failed to separate");
    const auto coupled = solve({.speed = -.95, .spin = -1.75}, {.arm = {-.6, .6}});
    check(coupled.impactImpulse[0] > 0 && coupled.impactImpulse[1] > 0,
          "impulse failed to engage initially opening row");
    const auto recatch = solve({.speed = .01});
    check(recatch.count == 2 && recatch.intervals[0].impact[0] == 0, "early impulse on upward bar");
    near(recatch.intervals[0].duration, .02 / 9.81, "return time");
    const auto boundary = solve({.palmHeight = {-.002, -.002}}, {.gravity = 0}, .001);
    near(boundary.end.speed, 0, "impact at endpoint was delayed");
    near(solve(boundary.end, {.gravity = 0}).impactImpulse[0], 0, "repeated endpoint impact");
}

void hardConstraints() {
    using enum PairStatus;
    const auto solved = solveContactPair(2, -1, 2, 0, 3, 1e-12);
    check(solved.status == unique && solved.first == 1 && solved.second == 2, "independent contacts");
    for (double unit : {1e-8, 1., 1e8}) {
        const auto same = solveContactPair(unit, unit, unit, 2, 2, 1e-12);
        check(same.status == redundant && !same.first && !same.second, "duplicate row invented loads");
        check(solveContactPair(unit, unit, unit, 2, 3, 1e-12).status == incompatible, "conflicting rows");
        check(solveContactPair(unit, -unit, unit, -2, 2, 1e-12).status == redundant, "opposite rows");
        check(solveContactPair(unit, -unit, unit, 2, 2, 1e-12).status == incompatible, "opposite targets");
    }
    check(solveContactPair(9, 3, 1, 3, 1, 0).status == redundant, "scaled rows");
    check(solveContactPair(1, 3, 9, 1, 3, 0).status == redundant, "swapped rows");
    check(solveContactPair(1, 1, 1, 1, 1 + 1e-9, 1e-8).status == redundant, "row tolerance");
    check(solveContactPair(1, std::nextafter(1., 0.), 1, 1, 2, 1e-9).status == unresolved, "near-singular");
    check(solveContactPair(1, -1 + 0x1p-27, 1, 1, 0, 1e-10).status == unresolved,
          "rounded dot hid a contact error");
    check(solveContactPair(0x1p-250, 0x1p-250, 0x1p-250, 0, 0x1p-900, 0).status == incompatible,
          "tiny target conflict");
    check(solveContactPair(1, 2, 1, 1, 1, 0).status == invalid, "indefinite contact response");
    check(solveContactPair(0, 0, 1, 1, 1, 0).status == invalid, "zero mobility");
    check(solveContactPair(1, 0, 1, 1, 1, -1).status == invalid, "negative tolerance");
    check(solveContactPair(1, 0, 1, NAN, 1, 1e-9).status == invalid, "nonfinite target");
}

void rejection() {
    const double nan = std::numeric_limits<double>::quiet_NaN();
    check(!trialCatch({}, {}, nan), "nonfinite duration");
    check(!trialCatch({}, {}, 0), "zero duration");
    check(!trialCatch({}, {.mass = 0}, tick), "massless bar");
    check(!trialCatch({}, {.arm = {.3, .3}}, tick), "coincident constraints");
    check(!trialCatch({}, {.arm = {-.61, .4}}, tick), "hand outside bar");
    check(!trialCatch({}, {.palmMobility = {0, -1}}, tick), "negative mobility");
    check(!trialCatch({.speed = nan}, {}, tick), "nonfinite velocity");
    check(!trialCatch({.palmHeight = {.01, 0}}, {}, tick), "initial overlap");
    CatchState accepted{.palmHeight = {-1, 0}};
    const auto candidate = trialCatch(accepted, {}, .05);
    if (candidate) accepted = candidate->end;
    check(!candidate && accepted.speed == -2 && accepted.time == 0, "failed trial committed impact");
    near(solve(accepted).impactImpulse[1], 96.0 / 43, "retry after failed interval");
}
} // namespace

int main() try {
    hardConstraints();
    simultaneous();
    staggered();
    finiteHands();
    branches();
    rejection();
    std::cout << "Bar catch timing, order, impulse and force ledgers, release and rollback passed.\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << "Catch regression failed: " << e.what() << '\n';
    return 1;
}
