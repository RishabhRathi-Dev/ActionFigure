#pragma once

#include <af/arm.hpp>
#include <optional>

namespace af {

// One tick of the frozen-geometry model at pose B. The caller owns the
// complete candidate. Failure discards any completed internal substeps.
[[nodiscard]] std::optional<ArmState> trialArm(ArmState state, const ArmInput& input) noexcept;

} // namespace af
