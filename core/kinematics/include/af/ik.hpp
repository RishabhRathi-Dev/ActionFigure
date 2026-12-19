#pragma once

#include <af/math.hpp>

namespace af {

// Find the bend joint of a rigid chain. The pole is a direction, projected
// onto the plane perpendicular to target - root. Impossible targets and
// ambiguous bend planes fail without modifying joint.
[[nodiscard]] bool solveTwoLink(Vec3 root, Vec3 target, Vec3 pole, double upper,
                                double lower, Vec3& joint) noexcept;

} // namespace af
