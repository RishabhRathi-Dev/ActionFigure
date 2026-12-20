#pragma once

#include <af/body.hpp>
#include <optional>

namespace af {

enum class Movement : std::uint8_t { walk, jump, leap };

struct LaunchGoal {
    Vec3 momentum{}; // angular momentum about COM at release (kg m^2/s)
    double time{}; // seconds after the initial state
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
};

using PointVectors = std::array<Vec3, max_points>;

struct BodyState {
    std::uint64_t tick{};
    PointVectors position{};
    PointVectors velocity{};
    PointVectors target{};
    PointVectors targetVelocity{};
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
};

[[nodiscard]] bool valid(const PhysicsSettings& settings) noexcept;
} // namespace af
