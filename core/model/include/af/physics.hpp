#pragma once

#include <af/muscle.hpp>
#include <optional>

namespace af {

enum class Movement : std::uint8_t { walk, jump, leap };

struct LaunchGoal {
    Vec3 momentum{}; // angular momentum about COM at release (kg m^2/s)
    double time{}; // seconds after the initial state
};

struct DriveCondition {
    std::size_t point{}; // incoming rod, zero means no local change
    int channel{-1};     // −1 selects the whole group
    double scale{1};
    double responseMs{2};
};

struct PhysicsSettings {
    double friction{0.8};
    double loadScale{1};
    double strength{1}; // 0 disables motors
    Vec3 push{};        // N s, consumed once at 25% by the preview adapter
    bool assisted{true};
    double gravity{9.81};
    Movement movement{Movement::walk};
    std::optional<LaunchGoal> launch{};
    bool muscleOnly{}; // generated tension actuators, no guide or direct motors
    double capacity{1}; // scale installed locomotor force independently of the planner
    DriveCondition condition{};
    std::uint64_t excitationStartTick{}; // optional settling period before the authored muscle clock
    std::uint64_t excitationTicks{}; // continuous recordings can span many shorter plans
};

// Three antagonist pairs per incoming rod. Within each joint the order
// is +X, -X, +Y, -Y, +Z, -Z in the moving hip/chest frame. Root is unused.
using Channels = std::array<std::array<double, 6>, max_points>;

enum class DriveBound { none, capacity, response };

struct DriveLimit {
    std::size_t point{}, channel{};
    DriveBound reason{};
    double requested{}, available{}; // equivalent full-excitation cable force in N
    double missed{};                 // undelivered mean force along the chosen axis in N
};

struct LocomotionReport {
    PointVectors impulse{}; // all endpoint and moving-origin reactions, N s
    Channels tension{};     // interval means in N
    double peakTension{}, peakActivation{}, work{};
    int saturated{}, routes{};
    DriveLimit limit{}; // largest missed force this interval
};

struct BodyState {
    std::uint64_t tick{};
    PointVectors position{};
    PointVectors velocity{};
    PointVectors target{};
    PointVectors targetVelocity{};
    MuscleState muscles{};
    Channels activation{};
};

// Joules over one accepted tick. Work uses the midpoint velocity dotted
// with each impulse. The rod projection and semi-implicit gravity update
// can dissipate or add numerical energy, so both remain separate.
struct WorkBalance {
    double kinetic{}, potential{}; // endpoint changes
    double motors{}, guide{}, floor{}, push{}, muscle{};
    double rods{}, integration{};

    [[nodiscard]] double residual() const noexcept {
        return kinetic + potential - motors - muscle - guide - floor - push - rods - integration;
    }
};

// Largest vertical floor reaction (contact impulse / dt) across accepted
// solver intervals. Equal peaks retain the first interval. Tick zero means
// no positive contact so far. Time marks the end of the measured interval.
struct FloorPeak {
    double force{}; // N
    std::uint64_t tick{};
    double seconds{};
};

struct StepReport {
    PointVectors contact{}; // floor impulse per particle, N s
    PointVectors assist{};  // explicit external guide impulse per particle
    Vec3 com{};
    Vec3 groundForce{};
    double trackingError{}; // max position error (m)
    double maxStretch{};    // max absolute constraint error (m)
    double slip{};          // max loaded pad speed (m/s)
    double assistForce{};   // sum of guide force magnitudes (N)
    int contacts{};         // loaded pads
    WorkBalance work{};
    MuscleReport muscles{};
    LocomotionReport locomotion{};
};

[[nodiscard]] bool valid(const PhysicsSettings& settings) noexcept;
} // namespace af
