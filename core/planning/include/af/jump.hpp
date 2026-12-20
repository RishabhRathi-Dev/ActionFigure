#pragma once

#include <af/physics.hpp>

namespace af {
// The nominal drive takes .82 v/g. Preload and propulsion share 3.5
// nominal drives, so heavy legs can spend longer lowering without
// shifting takeoff. Flight takes 2 v/g.
inline constexpr double driveTimeScale = .82;
inline constexpr double launchPhase = (3.5 * driveTimeScale) / (7 * driveTimeScale + 2);

// One non-looping world-space jump or turning leap, at Earth gravity.
// Phase 0 and 1 are at rest. Lift scales the apex. The requested stride
// can be shortened for custom support and reach. Pose::travel reports
// the effective distance.
// The output is unchanged for unsupported settings or unreachable poses.
[[nodiscard]] bool jumpTarget(const Controls& controls, const PhysicsSettings& settings,
                              Pose& world) noexcept;

// Plan the angular momentum target at takeoff from the flight reference.
// On failure, leave the caller's settings untouched.
[[nodiscard]] bool launchPlan(const Controls& controls, const Pose& start,
                              PhysicsSettings& settings) noexcept;
} // namespace af
