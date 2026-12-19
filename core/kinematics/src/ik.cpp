#include <af/ik.hpp>

#include <algorithm>
#include <cmath>

namespace af {

bool solveTwoLink(Vec3 root, Vec3 target, Vec3 pole, double upper, double lower,
                  Vec3& joint) noexcept {
    if (!finite(root) || !finite(target) || !finite(pole) ||
        !std::isfinite(upper) || !std::isfinite(lower) || upper <= 0 || lower <= 0) {
        return false;
    }

    const Vec3 delta = target - root;
    const double span = length(delta);
    const double scale = std::max(upper, lower);
    if (!std::isfinite(span) || span <= 1e-12 * scale ||
        span > upper + lower || span < std::abs(upper - lower)) {
        return false;
    }
    const Vec3 direction = delta / span;
    const Vec3 normal = cross(direction, normalized(pole));
    const double sine = length(normal);
    if (!std::isfinite(sine) || sine < 1e-10) {
        return false;
    }

    // The intersection of the two reach spheres is a circle. Work in units
    // of the longer link so the squared lengths cannot overflow.
    const Vec3 bend = cross(normal / sine, direction);
    const double u = upper / scale;
    const double v = lower / scale;
    const double d = span / scale;
    const double along = 0.5 * (d + (u - v) * (u + v) / d);
    const double offset = std::sqrt(std::max(0.0, (u - along) * (u + along)));
    const Vec3 candidate = root + (direction * along + bend * offset) * scale;
    if (!finite(candidate) ||
        !(std::abs(length(candidate - root) - upper) <= 1e-9 * scale) ||
        !(std::abs(length(candidate - target) - lower) <= 1e-9 * scale)) {
        return false;
    }
    joint = candidate;
    return true;
}

} // namespace af
