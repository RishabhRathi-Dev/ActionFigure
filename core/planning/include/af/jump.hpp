#pragma once

#include <af/physics.hpp>

namespace af {
// The drive takes .82 v/g, preload takes 2.5 drives, flight takes 2 v/g.
inline constexpr double driveTimeScale = .82;
inline constexpr double launchPhase = (3.5 * driveTimeScale) / (7 * driveTimeScale + 2);

// One non-looping world-space jump or turning leap, at Earth gravity.
// Phase 0 and 1 are at rest. Lift scales the apex, stride the leap distance.
// The output is unchanged for unsupported settings or unreachable poses.
[[nodiscard]] bool jumpTarget(const Controls& controls, const PhysicsSettings& settings,
                              Pose& world) noexcept;

// Plan the angular momentum target at takeoff from the flight reference.
// On failure, leave the caller's settings untouched.
[[nodiscard]] bool launchPlan(const Controls& controls, const Pose& start,
                              PhysicsSettings& settings) noexcept;
} // namespace af
