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
    std::size_t rightHip{}; // compacted index of the driver used for muscle reactions
    double size{1};
    bool custom{};
};

// Retrieve the original semantic role even if a driver has been renamed.
// Free segments have no role. No display label controls physical behavior.
[[nodiscard]] std::string_view sourceName(Species, const Pose&, std::size_t index) noexcept;

// Map a validated stock driver to an owned design. This operation also
// reconstructs neutral geometry in runtimes that have no motion planner.
[[nodiscard]] bool bindDesign(Species, const RigPtr&, const Pose& driver, Pose& out) noexcept;

// Compile a template or a custom rig. The payload scale is in [0.1, 5].
// Both operations leave their destination unchanged on failure.
[[nodiscard]] bool compileBody(Species species, const Pose& pose, double loadScale,
                               BodyModel& out) noexcept;

// Targets use the supplied world coordinates. The caller applies root travel.
[[nodiscard]] bool bodyTargets(const BodyModel& model, const Pose& pose,
                               std::array<Vec3, max_points>& out) noexcept;

} // namespace af
