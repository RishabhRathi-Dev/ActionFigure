#pragma once

#include <cmath>
#include <limits>

namespace af {
// Symmetric two-contact response [a b; b d] from a positive mass system.
// The two rows have the same units. Only an independent pair supplies
// multipliers. The caller still has to check unilateral and friction bounds.
enum class PairStatus { unique, redundant, incompatible, unresolved, invalid };
struct ContactPair {
    PairStatus status{PairStatus::invalid};
    double first{}, second{};
};

[[nodiscard]] inline ContactPair solveContactPair(double a, double b, double d,
                                                  double x, double y, double tolerance) noexcept {
    // Inputs to this small direct solve are bounded mobilities and speeds
    // or accelerations. Leave room for products, subtraction and division.
    constexpr double limit = 0x1p250;
    if (!(a >= 1 / limit && a <= limit && d >= 1 / limit && d <= limit &&
          std::abs(b) <= limit && std::abs(x) <= limit && std::abs(y) <= limit &&
          tolerance >= 0 && std::isfinite(tolerance))) return {};
    // Retain the rounding error of the subtracted product. This matters
    // when two nearby contacts have almost identical responses.
    const auto difference = [](double p, double q, double r, double s) {
        const double rs = r*s;
        return std::fma(p, q, -rs) - std::fma(r, s, -rs);
    };
    constexpr double eps = std::numeric_limits<double>::epsilon();
    const double ad = a * d, bb = b * b;
    const double det = ad - bb;
    if (det == 0 && difference(a, d, b, b) == 0) {
        // Exactly proportional rows. Compare targets in the weaker row's
        // units using the larger pivot, without inventing a load split.
        const double pivot = a >= d ? a : d;
        const double u = a >= d ? x : y, v = a >= d ? y : x;
        // Keep even subnormal targets representable in the cross-products.
        if (tolerance >= 2 * limit) return {PairStatus::redundant};
        const double scale = 0x1p500;
        const double error = difference(scale*pivot, v, scale*b, u);
        return {std::abs(error) <= scale*pivot*tolerance ? PairStatus::redundant : PairStatus::incompatible};
    }
    if (det < -16 * eps * ad) return {};
    if (det <= 16 * eps * ad) return {PairStatus::unresolved};
    // A rounded dot product can hide a large residual between opposing
    // loads. Recover both product errors and the addition error (TwoSum).
    const auto fits = [tolerance](double m, double u, double n, double v, double target) {
        const double p = m*u, q = n*v, sum = p + q;
        const double t = sum - p;
        const double roundoff = (p - (sum - t)) + (q - t);
        const double products = std::fma(m, u, -p) + std::fma(n, v, -q);
        return std::abs((sum - target) + (roundoff + products)) <= tolerance;
    };
    const auto accepted = [&](double u, double v) {
        return fits(a, u, b, v, x) && fits(b, u, d, v, y);
    };
    const double first = (d*x - b*y) / det;
    const double second = (a*y - b*x) / det;
    if (accepted(first, second)) return {PairStatus::unique, first, second};

    const double refinedDet = difference(a, d, b, b);
    const double u = difference(d, x, b, y) / refinedDet;
    const double v = difference(a, y, b, x) / refinedDet;
    if (accepted(u, v)) return {PairStatus::unique, u, v};
    return {PairStatus::unresolved};
}
} // namespace af
