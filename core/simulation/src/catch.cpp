#include <af/catch.hpp>
#include <af/contact_pair.hpp>

#include <algorithm>
#include <cmath>
#include <limits>

namespace af {
namespace {

using Mask = std::array<bool, 2>;
constexpr double gapTolerance = 1e-10;
constexpr double speedTolerance = 1e-10;
constexpr double maxAngle = .05;
constexpr double never = std::numeric_limits<double>::infinity();

double gap(const CatchState& s, const CatchModel& m, std::size_t i) noexcept {
    return s.height + m.arm[i] * s.angle - s.palmHeight[i];
}

bool validState(const CatchState& s, const CatchModel& m) noexcept {
    if (!(s.time >= 0 && s.time <= 3600 && std::abs(s.height) <= 1e4 &&
          std::abs(s.angle) <= maxAngle && std::abs(s.speed) <= 1e3 &&
          std::abs(s.spin) <= 1e3)) return false;
    for (std::size_t i = 0; i < 2; ++i) {
        if (!(std::abs(s.palmHeight[i]) <= 1e4 && std::abs(s.palmSpeed[i]) <= 1e3 &&
              gap(s, m, i) >= -gapTolerance)) return false;
    }
    return true;
}

bool validModel(const CatchModel& m) noexcept {
    if (!(m.mass >= .01 && m.mass <= 1e4 && m.length >= .01 && m.length <= 20 &&
          m.gravity >= 0 && m.gravity <= 30 && m.baseMobility >= 0 && m.baseMobility <= 100 &&
          std::abs(m.arm[0] - m.arm[1]) >= 1e-4 * m.length)) return false;
    for (std::size_t i = 0; i < 2; ++i) {
        if (!(std::abs(m.arm[i]) <= .5 * m.length &&
              m.palmMobility[i] >= 0 && m.palmMobility[i] <= 100)) return false;
    }
    return true;
}

// The two velocity rows share the bar translation, rotation and receiving
// base. For forces the same matrix maps normal loads to gap accelerations.
struct Response {
    double a, b, d;

    bool solve(Mask eligible, PalmPair free, PalmPair& load) const noexcept {
        // Enumerate the four active sets. A separating row may need to join
        // the impact if the other palm's impulse would close its gap.
        const auto accept = [&](double left, double right) {
            if (!(left >= 0 && right >= 0)) return false;
            const PalmPair post{free[0] + a * left + b * right,
                                free[1] + b * left + d * right};
            const PalmPair trial{left, right};
            for (std::size_t i = 0; i < 2; ++i) {
                if (!eligible[i]) continue;
                if (!(post[i] >= -speedTolerance &&
                      (trial[i] == 0 || post[i] <= speedTolerance))) return false;
            }
            load = trial;
            return true;
        };
        if (accept(0, 0)) return true;
        if (eligible[0] && eligible[1]) {
            const auto pair = solveContactPair(a, b, d, -free[0], -free[1], speedTolerance);
            if (pair.status == PairStatus::unique && accept(pair.first, pair.second)) return true;
            if (pair.status == PairStatus::invalid) return false;
            // Failure of the two-row equality need not invalidate a
            // one-palm solution. Recheck both inequalities below.
        }
        return (eligible[0] && accept(-free[0] / a, 0)) ||
               (eligible[1] && accept(0, -free[1] / d));
    }
};

struct Change {
    double speed, spin;
    PalmPair palm;
};

Change response(const CatchModel& m, double inertia, PalmPair load) noexcept {
    const double total = load[0] + load[1];
    const double shared = m.baseMobility * total;
    return {total / m.mass, (load[0] * m.arm[0] + load[1] * m.arm[1]) / inertia,
            {-m.palmMobility[0] * load[0] - shared, -m.palmMobility[1] * load[1] - shared}};
}

double closingTime(double height, double speed, double acceleration) noexcept {
    // Earliest root with negative derivative. Rationalise the numerator
    // when descending to retain precision for very small palm offsets.
    const double discriminant = speed * speed - 2 * acceleration * height;
    if (discriminant <= 0) return never;
    const double root = std::sqrt(discriminant);
    if (speed < 0) return 2 * height / (root - speed);
    return acceleration < 0 ? -(speed + root) / acceleration : never;
}

bool integrate(CatchState& s, const CatchModel& m, const Change& a, double t) noexcept {
    const double halfSquare = .5 * t * t;
    if (a.spin != 0) {
        const double turn = -s.spin / a.spin;
        if (turn > 0 && turn < t && std::abs(s.angle + .5 * turn * s.spin) > maxAngle)
            return false;
    }
    s.time += t;
    s.height += t * s.speed + halfSquare * a.speed;
    s.angle += t * s.spin + halfSquare * a.spin;
    s.speed += t * a.speed;
    s.spin += t * a.spin;
    for (std::size_t i = 0; i < 2; ++i) {
        s.palmHeight[i] += t * s.palmSpeed[i] + halfSquare * a.palm[i];
        s.palmSpeed[i] += t * a.palm[i];
    }
    return validState(s, m);
}

} // namespace

std::optional<CatchTrial> trialCatch(CatchState s, const CatchModel& m, double seconds) noexcept {
    if (!(seconds >= 1e-7 && seconds <= .1) || !validModel(m) || !validState(s, m))
        return std::nullopt;
    const double inertia = m.mass * m.length * m.length / 12;
    const double shared = 1 / m.mass + m.baseMobility;
    const auto [x, y] = m.arm;
    const Response matrix{shared + x * x / inertia + m.palmMobility[0],
                          shared + x * y / inertia,
                          shared + y * y / inertia + m.palmMobility[1]};

    CatchTrial trial;
    double remaining = seconds;
    while (trial.count < trial.intervals.size()) {
        auto& segment = trial.intervals[trial.count++];
        PalmPair speed{};
        Mask touching{};
        for (std::size_t i = 0; i < 2; ++i) {
            touching[i] = gap(s, m, i) <= gapTolerance;
            speed[i] = s.speed + m.arm[i] * s.spin - s.palmSpeed[i];
        }
        if (!matrix.solve(touching, speed, segment.impact)) return std::nullopt;
        const auto delta = response(m, inertia, segment.impact);
        s.speed += delta.speed;
        s.spin += delta.spin;
        Mask resting{};
        for (std::size_t i = 0; i < 2; ++i) {
            s.palmSpeed[i] += delta.palm[i];
            speed[i] = s.speed + m.arm[i] * s.spin - s.palmSpeed[i];
            resting[i] = touching[i] && std::abs(speed[i]) <= speedTolerance;
        }
        if (!validState(s, m) || !matrix.solve(resting, {-m.gravity, -m.gravity}, segment.support))
            return std::nullopt;
        segment.start = s;
        auto acceleration = response(m, inertia, segment.support);
        acceleration.speed -= m.gravity;
        double next = never;
        for (std::size_t i = 0; i < 2; ++i) {
            if (resting[i]) continue; // support solve ensures nonnegative gap acceleration
            const double a = acceleration.speed + m.arm[i] * acceleration.spin - acceleration.palm[i];
            const double height = std::max(0.0, gap(s, m, i));
            next = std::min(next, closingTime(height, speed[i], a));
        }
        const double t = std::min(next, remaining);
        if (!(next > 0) || !integrate(s, m, acceleration, t)) return std::nullopt;
        segment.duration = t;
        for (std::size_t i = 0; i < 2; ++i) {
            trial.impactImpulse[i] += segment.impact[i];
            trial.supportImpulse[i] += t * segment.support[i];
            trial.angularImpulse += m.arm[i] * (segment.impact[i] + t * segment.support[i]);
        }
        if (next > remaining) {
            trial.gravityImpulse = -m.mass * m.gravity * seconds;
            trial.end = s;
            return trial;
        }
        remaining -= t;
    }
    return std::nullopt; // event budget exhausted, discard the entire candidate
}

} // namespace af
