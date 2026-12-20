#pragma once

#include <af/math.hpp>
#include <array>
#include <cstdint>
#include <optional>

namespace af {

// Chapter 16.7 manufactured test element. All quantities use SI units.
// The tangent after yield is k*H/(k+H), distinct from hardening H.
struct StrapLaw {
    double stiffness{20000};
    double hardening{20000};
    double yieldForce{300};
    double ruptureExtension{.045};
};

struct StrapState {
    std::uint64_t tick{};
    double time{}, extension{}, permanent{}, tension{};
    double work{}, elasticEnergy{}, hardeningEnergy{}, plasticLoss{}, fractureLoss{};
    std::optional<double> brokenAt{}; // absolute time of the first separation
};

struct StrapInterval {
    double impulse{}, work{}, peakForce{};
    std::optional<double> breakFraction{}; // only set during the crossing interval
};

// The extension is prescribed and linear within one interval. A copied
// owner is a complete checkpoint, including permanent set and event history.
class Strap {
public:
    [[nodiscard]] bool reset(StrapLaw law) noexcept;
    [[nodiscard]] bool advance(std::uint64_t tick, double extension, double dt) noexcept;
    [[nodiscard]] const StrapState& state() const noexcept { return state_; }
    [[nodiscard]] const StrapInterval& interval() const noexcept { return interval_; }

private:
    StrapLaw law_{};
    StrapState state_{};
    StrapInterval interval_{};
};

struct RigidMotion {
    Vec3 centre{}, velocity{}, spin{};
};

// Split a rigid compound without a burst impulse. Separation is the world
// vector from the first piece's centre to the second at the instant of break.
[[nodiscard]] bool splitPair(RigidMotion parent, std::array<double, 2> masses, Vec3 separation,
                             std::array<RigidMotion, 2>& pieces) noexcept;

struct AirFlow {
    Vec3 velocity{}; // m/s
    double density{1.2}; // kg/m^3
    double normalCoefficient{1};
};

struct AirLoad {
    Vec3 force{}, moment{}; // N and N m about the coordinate origin
};

using Triangle = std::array<Vec3, 3>;

// One two-sided face, with a uniform air velocity sampled at its centroid.
[[nodiscard]] bool triangleDrag(const Triangle& points, const Triangle& velocities,
                               AirFlow air, AirLoad& load) noexcept;

struct CapeGrid {
    int columns{6}, rows{8}; // 1..256 cells across and down
    double width{.6}, drop{.8}, arealMass{.25};
};

struct CapeState {
    std::uint64_t tick{};
    double angle{}, rate{}; // radians from hanging down towards +X, rad/s
    AirLoad air{}; // load on the geometry at the start of the last step
};

// A single swing degree of freedom about the horizontal top edge. Resolution
// controls surface quadrature. Inertia is that of the continuous rectangle.
// The explicit load sample supports intervals up to 1/60 s and angular
// increments up to half a radian. A rejected step leaves the state intact.
class HingedCape {
public:
    [[nodiscard]] bool reset(CapeGrid grid) noexcept;
    [[nodiscard]] bool advance(std::uint64_t tick, AirFlow air, double dt) noexcept;
    [[nodiscard]] std::optional<double> nodeMass(int column, int row) const noexcept;
    [[nodiscard]] const CapeState& state() const noexcept { return state_; }
    [[nodiscard]] double mass() const noexcept { return grid_.width * grid_.drop * grid_.arealMass; }

private:
    CapeGrid grid_{};
    CapeState state_{};
};
} // namespace af
