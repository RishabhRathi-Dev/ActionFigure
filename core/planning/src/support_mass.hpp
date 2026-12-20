#pragma once

#include <af/model.hpp>
#include <algorithm>

namespace af::planning_detail {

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
};

inline SupportMass supportMass(Species species, const RigPtr& design) noexcept {
    if (!design || design->bones.size() > max_joints) return {};
    double total = 0, refitted = 0;
    for (const auto& bone : design->bones) {
        total += bone.mass;
        if (refittedSource(species, bone.source)) refitted += bone.mass;
    }
    if (!(total > 0 && refitted >= 0 && refitted < total)) return {};
    const double fraction = refitted / total;
    const bool biped = species == Species::human || species == Species::dinosaur;
    const double onset = biped ? .35 : .25;
    const double t = std::clamp((fraction - onset) / .25, 0., 1.);
    const double blend = t*t*(3 - 2*t);
    return {blend, 1 - blend*fraction};
}
} // namespace af::planning_detail
