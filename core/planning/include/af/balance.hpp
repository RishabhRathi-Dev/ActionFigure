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
// Continue from the last two planned samples of an in-place recording.
// Their positions and velocity are boundary conditions, including the soles.
[[nodiscard]] bool continueBalance(const BodyModel& model, double dt, double gravity,
                                   std::span<Pose> world, std::span<const Pose,2> prior);
} // namespace af
