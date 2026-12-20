#pragma once

#include <af/body.hpp>
#include <algorithm>
#include <cmath>

namespace af {
// The nominal drive takes .82 v/g. A nominal ground interval lasts
// 3.5 drives and flight takes 2 v/g. A turn can extend both ground
// intervals without changing either the drive or ballistic interval.
inline constexpr double driveTimeScale = .82;
inline constexpr double launchPhase = (3.5 * driveTimeScale) / (7 * driveTimeScale + 2);

// The compiler and live motion reader must agree on effective distances
// and times, including when the player ships without the planner.
namespace planning_detail {

// A custom support chain includes the bend joint, ankle, pad and toe.
// When these particles carry most of the mass, a template-sized swing
// can demand more friction than a planted pad can supply. Reduce travel
// smoothly from 35% to 60% in bipeds, or 25% to 50% when both pairs
// of legs constrain torso travel. At the upper end, use the freely
// translating fraction of the body as the scale.
// These are conservative gait limits, not estimates of available force.
// Exclude props so adding a carry cannot change the stride or landing.
struct SupportMass {
    double blend{};
    double stride{1};
    double turnScale{1};
};

inline SupportMass supportMass(Species species, const RigPtr& design) noexcept {
    if (!design || design->bones.size() > max_joints) return {};
    double total = 0, refitted = 0, branches = 0;
    for (const auto& bone : design->bones) {
        total += bone.mass;
        if (refittedSource(species, bone.source)) refitted += bone.mass;
        if (!requiredSource(species, bone.source)) branches += bone.mass;
    }
    if (!(total > 0 && refitted >= 0 && refitted < total)) return {};
    const double fraction = refitted / total;
    const bool biped = species == Species::human || species == Species::dinosaur;
    const double onset = biped ? .35 : .25;
    const double t = std::clamp((fraction - onset) / .25, 0., 1.);
    const double blend = t*t*(3 - 2*t);
    // Optional branch mass is a proxy for yaw inertia. Templates put
    // 12–33% in arms, necks, tails and trunks. Fade out the turn reserve
    // on bare support frames and add time for unusually heavy branches.
    // This estimates the time to distribute the turn in the balance
    // solve. The authored in-flight yaw curve itself is unchanged.
    const double share = branches / total;
    const double turn = std::sqrt(std::max(std::min(1., share / .10), share / .35));
    return {blend, 1 - blend*fraction, turn};
}

// Missing forearms reduce the yaw inertia available to arrest a turn.
inline bool compactHuman(Species species, const Pose& pose) noexcept {
    if (species != Species::human || !pose.design || pose.count > pose.joints.size()) return false;
    int wrists = 0;
    for (std::size_t i = 0; i < pose.count; ++i) {
        const auto role = sourceName(species, pose, i);
        if (role == "Left wrist" || role == "Right wrist") ++wrists;
    }
    return wrists < 2;
}

struct AirLimits {
    double stride{}, driveScale{1};
    double extraGround{}; // additional v/g before propulsion and after braking

    double releasePhase() const noexcept {
        const double ground = 3.5 * driveTimeScale + extraGround;
        return ground / (2 * ground + 2);
    }
};

// Expects validated controls and a bound rig. Preserve the template
// force budget even on a low arc. Deliberately changing the floor
// friction still tests the same motion against a different surface.
inline AirLimits airLimits(const Controls& c, const Pose& pose, SupportMass mass, bool leap) noexcept {
    // Heavy legs get a shorter drive to limit crouch depth at high lift.
    const double drive = 1 / (1 + mass.blend * std::max(0., c.lift - 1));
    if (!leap) return {0, drive, 0};
    const bool biped = c.species == Species::human || c.species == Species::dinosaur;
    const double reserve = biped ? mass.stride : 1 / (1 + .2 * mass.blend);
    const double lowArc = mass.blend * std::max(0., 1 - c.lift);
    double stride = c.stride * mass.stride * reserve * (1 - lowArc) * drive;
    if (compactHuman(c.species, pose)) stride = std::min(stride, 1.);

    // For drive duration d v/g, distance L and apex h, the sin²
    // propulsion curve bounds |Fx|/Fz by L / (h (2+d)²). Keep that
    // upper bound at or below each template's nominal turn demand.
    const double ratio = (2 + driveTimeScale * drive) / (2 + driveTimeScale);
    stride = std::min(stride, c.lift * ratio * ratio);

    // A fixed turn still needs yaw impulse when the flight gets shorter.
    // Keep the average travel speed and turn rate within the template
    // envelope. Add the time lost from each shorter drive to the
    // associated preload or settling window so the balance solve
    // has room to distribute pad shear.
    const double minimum = std::max(stride, mass.turnScale);
    const double shortfall = std::max(0., minimum / std::sqrt(c.lift) - 1);
    const double extra = (3.5 * driveTimeScale + 1 + driveTimeScale) * shortfall;
    return {stride, drive, extra};
}
} // namespace planning_detail
} // namespace af
