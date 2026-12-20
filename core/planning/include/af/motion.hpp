#pragma once

#include <af/model.hpp>

namespace af {

// Neutral toe elevation in the authored gait, in radians. The stance
// planner removes this pitch while retaining deliberate changes.
inline constexpr double walkToeElevation = .05;

// Create a fully editable, value-owned snapshot of a built-in skeleton.
[[nodiscard]] bool describeRig(Species species, RigDesign& out);

// Evaluate one authored pose without allocation or previous-frame state.
// On an invalid request or an unsatisfied reach constraint, out is unchanged.
[[nodiscard]] bool sample(const Controls& controls, Pose& out) noexcept;

} // namespace af
