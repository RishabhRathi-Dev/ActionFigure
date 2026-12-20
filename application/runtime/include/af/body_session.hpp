#pragma once

#include <af/physics.hpp>

namespace af {

// Positions, velocities and target poses are all in world space.
// Copying this owner creates an independent checkpoint, including history.
class BodySession {
public:
    [[nodiscard]] bool begin(Species species, const Pose& start, const Pose& next,
                             const PhysicsSettings& settings, double dt,
                             const MuscleRig* muscles = nullptr,
                             const Pose* penultimate = nullptr) noexcept;
    // The supplied impulse acts once on the torso at this interval's start.
    [[nodiscard]] bool advance(std::uint64_t tick, const Pose& target,
                               Vec3 impulse = {}) noexcept;
    [[nodiscard]] const BodyState& state() const noexcept { return state_; }
    [[nodiscard]] const StepReport& report() const noexcept { return report_; }
    [[nodiscard]] const BodyModel& model() const noexcept { return model_; }
    [[nodiscard]] double dt() const noexcept { return dt_; }

private:
    BodyModel model_{};
    CompiledMuscles muscles_{};
    PhysicsSettings settings_{};
    double dt_{};
    BodyState state_{};
    StepReport report_{};
};
} // namespace af
