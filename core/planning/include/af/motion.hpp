#pragma once

#include <af/model.hpp>

namespace af {

// Evaluate one authored pose without allocation or previous-frame state.
// On an invalid request or an unsatisfied reach constraint, out is unchanged.
[[nodiscard]] bool sample(const Controls& controls, Pose& out) noexcept;

} // namespace af
