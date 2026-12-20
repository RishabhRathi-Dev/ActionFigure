#pragma once

#include <af/body.hpp>

namespace af {

inline constexpr std::size_t max_muscles = 32;
inline constexpr std::uint32_t muscle_version = 1;
inline constexpr double max_muscle_capacity = 100000; // N
inline constexpr double max_muscle_stiffness = 200000; // N/m
inline constexpr double max_muscle_damping = 5000; // N s/m
inline constexpr double max_muscle_acceleration = 20; // m/s² at any driven particle
inline constexpr double min_muscle_length = 1e-5, max_muscle_length = 100; // m
inline constexpr double min_activation_time = .001, max_activation_time = 2; // s

// Linear coordinate along a skeleton segment. Fraction 0 is the parent,
// 1 the named child joint. The optional guide uses joint -1 when absent.
struct MuscleAnchor {
    int joint{-1};
    double fraction{1};
};

struct Muscle {
    MuscleAnchor origin{}, insertion{};
    double capacity{};     // active source at full activation, N
    double excitation{};   // [0, 1]
    double restLength{};   // passive spring slack length, m
    double stiffness{};    // N/m
    double damping{};      // N s/m
    double activationTime{.04}; // exponential time constant in seconds
    MuscleAnchor guide{};
    double onset{}, release{1}; // excitation on [onset, release) in cycle fractions
};

struct MuscleRig {
    std::array<Muscle, max_muscles> muscles{};
    std::size_t count{};
    Species species{};
    std::uint32_t version{muscle_version};
    std::uint64_t revision{1}; // increment when replacing the route layout
};

struct MuscleState {
    std::array<double, max_muscles> activation{};
    std::uint64_t revision{}; // zero starts a fresh history
    std::size_t count{};
    Species species{};
};

struct MuscleSample {
    double length{}, rate{}; // m and m/s, positive lengthening
    double tension{}, activation{}; // interval mean N and endpoint activation [0, 1]
    double work{}; // J, step-start virtual work on the skeleton
    Vec3 momentArm{}; // world m, per unit tension about the insertion's parent
};

struct MuscleReport {
    std::array<MuscleSample, max_muscles> samples{};
    PointVectors impulse{}; // N s, add once before enforcing constraints
    double work{};
    double scale{1}; // shared drive limiter, [0, 1]
};

class CompiledMuscles {
public:
    [[nodiscard]] std::size_t count() const noexcept { return rig_.count; }
    [[nodiscard]] bool matches(const BodyModel&) const noexcept;
    // Revalidate existing routes after a change to the attached load.
    [[nodiscard]] bool rebind(const BodyModel& body) noexcept {
        return compileMuscles(body, rig_, *this);
    }

private:
    friend bool compileMuscles(const BodyModel&, const MuscleRig&, CompiledMuscles&) noexcept;
    friend bool stepMuscles(const CompiledMuscles&, const PointVectors&, const PointVectors&,
                            double, MuscleState&, MuscleReport&, double, double, bool) noexcept;
    MuscleRig rig_{};
    std::array<int, max_points> parents_{};
    std::array<double, max_points> mass_{};
    std::array<double, max_points> rest_{};
    std::size_t points_{};
    Prop prop_{};
};

// Names identify preset slots. The actual editable attachments are joint IDs.
[[nodiscard]] std::string_view muscleName(std::size_t index) noexcept;
[[nodiscard]] std::string_view muscleName(const Muscle&, const Pose&, Species) noexcept;
[[nodiscard]] bool defaultMuscles(const BodyModel&, const Pose&, MuscleRig&) noexcept;
[[nodiscard]] bool fitMuscle(const BodyModel&, const Pose&, Muscle&) noexcept;
// Editor boundary. Reject collapsed spans in the bind pose without changing
// explicitly authored slack lengths. Runtime compilation needs topology only.
[[nodiscard]] bool validMuscleProfile(const BodyModel&, const Pose&, const MuscleRig&) noexcept;
[[nodiscard]] bool compileMuscles(const BodyModel&, const MuscleRig&, CompiledMuscles&) noexcept;
// dt is in seconds. Phase starts in [0, 1] and advances by phaseStep in (0, 1].
// A tick may cross the loop seam. Activation history carries across that seam.
// After a finite clip set excite=false for relaxation with passive forces intact.
[[nodiscard]] bool stepMuscles(const CompiledMuscles&, const PointVectors& position,
                               const PointVectors& velocity, double dt, MuscleState& state,
                               MuscleReport& report, double phase = 0, double phaseStep = 1,
                               bool excite = true) noexcept;

} // namespace af
