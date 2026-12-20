#pragma once

#include <af/physics.hpp>
#include <af/motion_limits.hpp>

namespace af {
// One non-looping world-space jump or turning leap, at Earth gravity.
// Phase 0 and 1 are at rest. Lift scales the apex. The requested stride
// can be shortened for traction or reach. Turns can extend preparation
// and settling. Pose::travel and duration report the effective motion.
// The output is unchanged for unsupported settings or unreachable poses.
[[nodiscard]] bool jumpTarget(const Controls& controls, const PhysicsSettings& settings,
                              Pose& world) noexcept;

// Plan the angular momentum target at takeoff from the flight reference.
// On failure, leave the caller's settings untouched.
[[nodiscard]] bool launchPlan(const Controls& controls, const Pose& start,
                              PhysicsSettings& settings) noexcept;
} // namespace af
