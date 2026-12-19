#include <af/profile.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>

namespace af::profile {
namespace {

double rise(double u) noexcept {
    u = std::clamp(u, 0.0, 1.0);
    // Evaluate the shorter side to avoid cancellation near the upper limit.
    const double v = std::min(u, 1 - u);
    const double first = v * v * v * (10 + v * (-15 + 6 * v));
    return u < 0.5 ? first : 1 - first;
}

double plateau(double u) noexcept {
    constexpr double ramp = 0.4;
    constexpr double speed = 1 / (1 - ramp);
    if (u >= ramp && u <= 1 - ramp) {
        return speed * (u - ramp / 2);
    }
    const double v = std::min(u, 1 - u) / ramp;
    const double integral = speed * ramp * v * v * v * (1 - v / 2);
    return u < ramp ? integral : 1 - integral;
}

using Track = std::array<double, maxSamples>;

// Express each residual as y - amount * x. At frame a the first rise
// has finished and the second has not started, so sum(x*x) is at least 1.
Estimate fitPair(std::span<const double> progress, double distance,
                 std::size_t a, std::size_t b) noexcept {
    const double last = static_cast<double>(progress.size() - 1);
    const double start = static_cast<double>(a);
    const double end = static_cast<double>(b);
    Track x{}, y{};
    double xx = 0;
    double xy = 0;
    for (std::size_t i = 0; i < progress.size(); ++i) {
        const double f = static_cast<double>(i);
        const double second = rise((f - end) / (last - end));
        x[i] = rise(f / start) - second;
        y[i] = progress[i] - second;
        xx += x[i] * x[i];
        xy += x[i] * y[i];
    }
    const double amount = std::clamp(xy / xx, 0.0, 1.0);
    double sum = 0;
    for (std::size_t i = 0; i < progress.size(); ++i) {
        const double error = y[i] - amount * x[i];
        sum += error * error;
    }
    return {{start / last, end / last, amount}, distance * std::sqrt(sum / (last + 1))};
}

} // namespace

std::optional<double> sample(Clock clock, double phase, Restart shape) noexcept {
    if (!std::isfinite(phase) || !(clock.stop > 0 && clock.stop <= clock.restart &&
                                  clock.restart <= 1 && clock.amount >= 0 && clock.amount <= 1) ||
        (clock.restart == 1 && clock.amount != 1) ||
        (shape != Restart::quintic && shape != Restart::plateau)) {
        return std::nullopt;
    }
    if (phase <= 0) return 0;
    if (phase >= 1) return 1;
    if (phase < clock.stop) return clock.amount * rise(phase / clock.stop);
    if (phase <= clock.restart) return clock.amount;
    const double u = (phase - clock.restart) / (1 - clock.restart);
    const double stroke = shape == Restart::quintic ? rise(u) : plateau(u);
    return clock.amount + (1 - clock.amount) * stroke;
}

std::optional<LineFit> fitLine(std::span<const Vec3> points, double uncertainty) noexcept {
    if (points.size() < 4 || points.size() > maxSamples ||
        !std::isfinite(uncertainty) || uncertainty < 0) {
        return std::nullopt;
    }
    const Vec3 path = points.back() - points.front();
    const double distance = length(path);
    if (!std::isfinite(distance) || distance < 1e-9) return std::nullopt;

    LineFit result;
    Track progress{};
    const Vec3 axis = path / distance;
    const auto last = points.size() - 1;
    double sum = 0;
    for (std::size_t i = 0; i <= last; ++i) {
        const Vec3 offset = points[i] - points.front();
        const double along = dot(offset, axis);
        const double deviation = length(offset - axis * along);
        if (!std::isfinite(deviation)) return std::nullopt;
        result.maxDeviation = std::max(result.maxDeviation, deviation);
        progress[i] = along / distance;
        const double error = progress[i] - rise(static_cast<double>(i) / static_cast<double>(last));
        sum += error * error;
    }
    result.even.rms = distance * std::sqrt(sum / static_cast<double>(points.size()));
    if (!std::isfinite(result.even.rms)) return std::nullopt;
    result.noDwell.rms = result.dwell.rms = std::numeric_limits<double>::infinity();
    for (std::size_t a = 1; a < last; ++a) {
        for (std::size_t b = a; b < last; ++b) {
            auto& best = a == b ? result.noDwell : result.dwell;
            const auto pair = fitPair({progress.data(), points.size()}, distance, a, b);
            if (pair.rms < best.rms) best = pair;
        }
    }
    if (!std::isfinite(result.dwell.rms) || !std::isfinite(result.noDwell.rms)) return std::nullopt;
    const double smallest = std::min({result.even.rms, result.noDwell.rms, result.dwell.rms});
    result.selected = result.dwell;
    if (result.noDwell.rms - smallest <= uncertainty) result.selected = result.noDwell;
    if (result.even.rms - smallest <= uncertainty) result.selected = result.even;
    return result;
}

} // namespace af::profile
