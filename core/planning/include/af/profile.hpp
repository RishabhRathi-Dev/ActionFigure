#pragma once

#include <af/math.hpp>
#include <cstddef>
#include <optional>
#include <span>

namespace af::profile {

// All three values use normalized action coordinates. The default is a single rise.
struct Clock {
    double stop{1};
    double restart{1};
    double amount{1};
};

enum class Restart { quintic, plateau };

// Clamp times outside the action to the endpoints. The plateau variant adapts
// only the second stroke, with a 40/20/40 speed ramp as in chapter 64.7.
[[nodiscard]] std::optional<double> sample(Clock clock, double phase,
                                          Restart shape = Restart::quintic) noexcept;

struct Estimate {
    Clock clock{};
    double rms{}; // Along the line, metres
};

struct LineFit {
    Estimate even{};
    Estimate noDwell{};
    Estimate dwell{};
    Estimate selected{};
    double maxDeviation{}; // Perpendicular to the line, metres
};

// Offline exhaustive search over 4..maxSamples uniformly spaced world points.
// Pass the active interval including both endpoints, leaving out the final hold.
// Prefer the simplest timing within uncertainty (metres RMS) of the best fit.
inline constexpr std::size_t maxSamples = 241;
[[nodiscard]] std::optional<LineFit> fitLine(std::span<const Vec3> points,
                                             double uncertainty = 0) noexcept;

} // namespace af::profile
