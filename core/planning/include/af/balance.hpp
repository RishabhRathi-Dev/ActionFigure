#pragma once

#include <af/body.hpp>
#include <span>

namespace af {
// World positions from one full walking cycle, including the closing sample.
// Compensate for the planned support sequence before forward integration.
// No positional correction is applied to the physical simulation.
[[nodiscard]] bool balanceWalk(const BodyModel& model, double dt, double gravity,
                               std::span<Pose> world);
// Finite, non-looping launch and landing. Includes both endpoints at rest.
[[nodiscard]] bool balanceJump(const BodyModel& model, double dt, double gravity,
                               std::span<Pose> world);
} // namespace af
