#pragma once

#include <cmath>
#include <limits>

// These scalar functions are shared by the native and WebAssembly solvers.
// A different last bit in a target can change the contact sequence several
// strides later. Keep basic operations in the same order on both platforms.
namespace af::motion_math {
namespace detail {
// With |x| <= pi/4 the first omitted terms of the sine and cosine series
// are both below 2.1e-18. The compiler can discard the unused polynomial.
inline double smallSine(double x) noexcept {
    const double s = -x * x;
    double p = 1. / 355687428096000.; // 1 / 17!
    p = 1. / 1307674368000. + s * p;
    p = 1. / 6227020800. + s * p;
    p = 1. / 39916800. + s * p;
    p = 1. / 362880. + s * p;
    p = 1. / 5040. + s * p;
    p = 1. / 120. + s * p;
    p = 1. / 6. + s * p;
    return x + (x * s) * p;
}

inline double smallCosine(double x) noexcept {
    const double s = -x * x;
    double p = 1. / 20922789888000.; // 1 / 16!
    p = 1. / 87178291200. + s * p;
    p = 1. / 479001600. + s * p;
    p = 1. / 3628800. + s * p;
    p = 1. / 40320. + s * p;
    p = 1. / 720. + s * p;
    p = 1. / 24. + s * p;
    p = .5 + s * p;
    return 1. + s * p;
}

inline double wave(double radians, unsigned offset) noexcept {
    // Gait, IK corrections and cyclic keys use small, bounded angles.
    // Reject non-finite or out-of-domain inputs before integer conversion.
    if (!(std::abs(radians) <= 256)) return std::numeric_limits<double>::quiet_NaN();
    const double turns = std::round(radians * 0x1.45f306dc9c883p-1);
    // Split pi/2 so the first multiplication is exact and the low bits
    // survive cancellation close to any multiple of a quarter turn.
    const double x = (radians - turns * 0x1.921fb544p+0) - turns * 0x1.0b4611a626331p-34;
    const auto quadrant = (static_cast<unsigned>(static_cast<int>(turns)) + offset) % 4;
    const double y = (quadrant & 1) ? smallCosine(x) : smallSine(x);
    return quadrant < 2 ? y : -y;
}
} // namespace detail

inline double sine(double x) noexcept { return detail::wave(x, 0); }
inline double cosine(double x) noexcept { return detail::wave(x, 1); }

// 1 - exp(-x) for a nonnegative activation interval in time constants.
// Evaluate the series on [0, 1/8] without subtracting nearly equal numbers.
// If y is the response for x, y*(2-y) is the response for 2x.
inline double response(double x) noexcept {
    if (!(x >= 0)) return std::numeric_limits<double>::quiet_NaN();
    if (x >= 38) return 1.;
    unsigned halves = 0;
    while (x > .125) {
        x *= .5;
        ++halves;
    }
    double p = 1. / 479001600.; // 1 / 12!
    p = 1. / 39916800. - x * p;
    p = 1. / 3628800. - x * p;
    p = 1. / 362880. - x * p;
    p = 1. / 40320. - x * p;
    p = 1. / 5040. - x * p;
    p = 1. / 720. - x * p;
    p = 1. / 120. - x * p;
    p = 1. / 24. - x * p;
    p = 1. / 6. - x * p;
    p = .5 - x * p;
    double y = x * (1. - x * p);
    for (unsigned i = 0; i < halves; ++i) y *= 2. - y;
    return y;
}
} // namespace af::motion_math
