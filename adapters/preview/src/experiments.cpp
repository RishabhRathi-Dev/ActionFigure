#include <af/experiments.hpp>

#include <af/catch.hpp>
#include <af/door.hpp>
#include <af/material.hpp>

#include <algorithm>
#include <cmath>
#include <numbers>

namespace af {
namespace {

constexpr std::size_t intervals = ExperimentTrace{}.size() - 1;
static_assert(intervals == 120);

bool barCatch(double gapMm, ExperimentTrace& data) noexcept {
    constexpr CatchModel model;
    constexpr double inertia = model.mass * model.length * model.length / 12;
    constexpr double duration = experimentInfo[0].seconds;
    const auto trial = trialCatch({.palmHeight = {-gapMm / 1000, 0}}, model, duration);
    if (!trial) return false;

    // Sample the event ledger. A fixed 120-step overlap test would quantise
    // the second hit and could miss simultaneous support from the first palm.
    for (std::size_t i = 0; i < data.size(); ++i) {
        const double t = duration * static_cast<double>(i) / intervals;
        auto& sample = data[i];
        for (std::size_t j = 0; j < trial->count; ++j) {
            const auto& event = trial->intervals[j];
            if (event.start.time > t) break;
            const double elapsed = std::min(t - event.start.time, event.duration);
            sample.a += event.impact[0] + elapsed * event.support[0];
            sample.b += event.impact[1] + elapsed * event.support[1];
            const double torque = model.arm[0] * event.support[0] + model.arm[1] * event.support[1];
            sample.c = event.start.spin + elapsed * torque / inertia;
        }
    }
    return true;
}

bool doorPress(double percent, ExperimentTrace& data) noexcept {
    DoorSession press({.retained = percent / 100});
    for (std::size_t i = 0; i < data.size(); ++i) {
        const auto frame = press.advance(experimentInfo[1].seconds * static_cast<double>(i) / intervals);
        if (!frame) return false;
        data[i] = {frame->first, frame->second, frame->requested};
    }
    return true;
}

bool reach(double payloadKg, ExperimentTrace& data) noexcept {
    for (std::size_t i = 0; i < data.size(); ++i) {
        const double t = experimentInfo[2].seconds * static_cast<double>(i) / intervals;
        const auto reference = loadedReach(t, {.payload = payloadKg});
        if (!reference) return false;
        data[i] = {reference->torque.x, reference->shoulderLimit, reference->torque.y};
    }
    return true;
}

bool extendStrap(double peakMm, ExperimentTrace& data) noexcept {
    Strap strap;
    if (!strap.reset({})) return false;
    constexpr double dt = experimentInfo[3].seconds / intervals;
    for (std::size_t i = 1; i < data.size(); ++i) {
        const double fraction = 2 * static_cast<double>(std::min(i, intervals - i)) / intervals;
        const double mm = peakMm * fraction;
        if (!strap.advance(i, mm / 1000, dt)) return false;
        const auto& s = strap.state();
        data[i] = {s.tension, 1000 * s.permanent, mm};
    }
    return true;
}

bool gust(double speed, ExperimentTrace& data) noexcept {
    HingedCape cape;
    if (!cape.reset({})) return false;
    constexpr std::size_t ticks = 2 * intervals;
    constexpr double dt = experimentInfo[4].seconds / ticks;
    // advance reports the load at the start of a tick. Pair that force with
    // the same pre-step geometry, including a final force probe at t = 1.
    for (std::size_t tick = 0; tick <= ticks; ++tick) {
        const double wind = tick < ticks / 2 ? speed : 0;
        const double angle = cape.state().angle;
        const double rate = cape.state().rate;
        if (!cape.advance(tick + 1, {.velocity = {wind, 0, 0}}, dt)) return false;
        if (tick % 2 == 0)
            data[tick / 2] = {angle * (180 / std::numbers::pi), cape.state().air.force.x, rate};
    }
    return true;
}

} // namespace

bool experiment(int kind, double value, ExperimentTrace& out) noexcept {
    using Evaluate = bool (*)(double, ExperimentTrace&) noexcept;
    constexpr std::array<Evaluate, 5> evaluate{barCatch, doorPress, reach, extendStrap, gust};
    static_assert(evaluate.size() == experimentInfo.size());
    const auto index = static_cast<std::size_t>(kind);
    if (index >= evaluate.size()) return false;
    const auto& info = experimentInfo[index];
    if (!(value >= info.low && value <= info.high)) return false;
    ExperimentTrace candidate{};
    if (!evaluate[index](value, candidate)) return false;
    for (const auto& s : candidate) {
        if (!std::isfinite(s.a) || !std::isfinite(s.b) || !std::isfinite(s.c)) return false;
    }
    out = candidate;
    return true;
}
} // namespace af
