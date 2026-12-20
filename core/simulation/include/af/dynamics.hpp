#pragma once

#include <af/physics.hpp>

namespace af {
// Internal transition for a validated session. The solver is not allowed
// to mutate its inputs. On rejection the caller discards both trial buffers.
[[nodiscard]] bool trialBody(const BodyModel& model, const BodyState& state,
                             const PhysicsSettings& settings, double dt, const Pose& target,
                             Vec3 impulse, BodyState& next, StepReport& report,
                             const CompiledMuscles* muscles = nullptr) noexcept;
} // namespace af
