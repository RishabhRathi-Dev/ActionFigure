#pragma once

#include <af/model.hpp>

namespace af {

inline constexpr std::size_t max_points = max_joints + 1;
using PointVectors = std::array<Vec3, max_points>;

struct BodyPoint {
    int parent{-1};
    double mass{}; // kg at this particle
    double rest{}; // m from parent, zero only at the free root
    bool foot{};   // candidate ground pad, independent of the planned footfall
};

// Value-owned data, in skeleton order. A held prop adds one final particle
// at its centre of mass, half a prop length along its axis from the grip.
struct BodyModel {
    std::array<BodyPoint, max_points> points{};
    std::size_t count{};
    double totalMass{}; // kg, including the load once
    double propMass{};
    double height{};    // nominal standing height in metres
    Species species{};
    Prop prop{};
};

// Compile one of the six built-in rigs. The payload scale is in [0.1, 5].
// Both operations leave their destination unchanged on failure.
[[nodiscard]] bool compileBody(Species species, const Pose& pose, double loadScale,
                               BodyModel& out) noexcept;

// Targets use the supplied world coordinates. The caller applies root travel.
[[nodiscard]] bool bodyTargets(const BodyModel& model, const Pose& pose,
                               std::array<Vec3, max_points>& out) noexcept;

} // namespace af
