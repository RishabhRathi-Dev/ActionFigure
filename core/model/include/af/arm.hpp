#pragma once

#include <af/math.hpp>
#include <cstdint>

namespace af {

// Loaded-arm fixture, chapter 47. The clock starts at the disturbance at B.
inline constexpr double armTickSeconds = 1.0 / 240;
inline constexpr double armPreload = 276.505; // N
inline constexpr std::uint32_t maxArmSubsteps = 1024;

struct ArmInput {
    double downwardForce{10}; // N at the hand. Negative lifts the hand.
    double capacity{270};     // Positive shoulder active source, N
    double excitation{1};     // [0, 1]
    double friction{0.30};
    std::uint32_t substeps{1};
    bool shelf{true};
};

enum class Support { absent, separated, sticking, sliding };

struct ArmState {
    std::uint64_t tick{};
    Vec3 angleDelta{}; // Shoulder, elbow, wrist relative to B, radians
    Vec3 velocity{};   // Same joint order, rad/s
    double activation{armPreload / 300};
    double fibre{};    // Cumulative displacement, m
    double tension{armPreload};
    double normalForce{};  // Tick average, N up
    double tangentForce{}; // Tick average, N forward
    double markerError{};  // Actual distance from B by nonlinear FK, m
    // Static shoulder demand above active capacity in Nm, ignoring shelf
    // support and passive tissue. Independent of the measured pose error.
    double shoulderShortfall{};
    Support support{Support::absent}; // Last substep
};

} // namespace af
