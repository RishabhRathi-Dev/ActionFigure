#include <af/anatomy.hpp>
#include <af/motion_math.hpp>
#include <cmath>
#include <numbers>

namespace af {
namespace {
// Each row consumes a share of one point's *existing* mass budget. No mass
// is added to the solver. Shares, fibre ratios and angles are animation priors.
// Named for the region crossed. Pull direction follows the actual pose.
struct Region {
    std::string_view name, origin, insertion, budget;
    double from, to, share, fibreRatio, angle;
};

constexpr Region regions[]{
    {"Left knee", "Left knee", "Left ankle", "Left knee", .26, .32, .22, .42, 15},
    {"Right knee", "Right knee", "Right ankle", "Right knee", .26, .32, .22, .42, 15},
    {"Left elbow", "Left elbow", "Left wrist", "Left elbow", .28, .28, .18, .48, 12},
    {"Right elbow", "Right elbow", "Right wrist", "Right elbow", .28, .28, .18, .48, 12},
    {"Left hip", "Spine", "Left knee", "Left hip", .3, .42, .31, .52, 18},
    {"Right hip", "Spine", "Right knee", "Right hip", .3, .42, .31, .52, 18},
    {"Left shoulder", "Chest", "Left elbow", "Left shoulder", .68, .38, .26, .53, 14},
    {"Right shoulder", "Chest", "Right elbow", "Right shoulder", .68, .38, .26, .53, 14},
    {"Left ankle", "Left ankle", "Left foot", "Left ankle", .24, .57, .15, .33, 21},
    {"Right ankle", "Right ankle", "Right foot", "Right ankle", .24, .57, .15, .33, 21},
};
constexpr Region cervical{"Neck", "Chest", "Head", "Neck", .64, .54, .18, .58, 10};
constexpr Region hands[]{
    // Forearm and hand are collinear on the bipeds. Cross the elbow
    // as well so the pull has a non-zero moment about the wrist.
    {"Left wrist", "Left elbow", "Left hand", "Left wrist", .72, .44, .09, .38, 10},
    {"Right wrist", "Right elbow", "Right hand", "Right wrist", .72, .44, .09, .38, 10},
};
constexpr Region paws[]{
    {"Left carpus", "Left wrist", "Left paw", "Left wrist", .3, .52, .13, .36, 16},
    {"Right carpus", "Right wrist", "Right paw", "Right wrist", .3, .52, .13, .36, 16},
};
constexpr Region jaw{"Jaw", "Snout", "Jaw", "Jaw", .32, .75, .14, .52, 17};
constexpr Region tail{"Tail base", "Spine", "Tail 3", "Tail 1", .27, .7, .35, .68, 9};
constexpr Region neck{"Neck base", "Chest", "Neck", "Neck base", .75, .35, .19, .56, 11};
constexpr Region trunk{"Trunk curl", "Trunk 1", "Trunk 5", "Trunk 2", .55, .62, .4, .72, 8};

int find(Species species, const Pose& pose, std::string_view name) noexcept {
    for (std::size_t i = 1; i < pose.count; ++i)
        if (sourceName(species, pose, i) == name) return static_cast<int>(i);
    return -1;
}
} // namespace

bool estimateMuscle(MuscleArchitecture a, MuscleEstimate& out) noexcept {
    if (!(a.massKg > 0 && a.massKg <= 1e4 && a.fibreM >= 1e-4 && a.fibreM <= 100 &&
          a.pennationDeg >= 0 && a.pennationDeg < 90 && a.stressPa > 0 && a.stressPa <= 1e7))
        return false;
    constexpr double density = 1060; // kg/m³
    const double area = a.massKg / (density * a.fibreM);
    const double force = area * a.stressPa * motion_math::cosine(a.pennationDeg * std::numbers::pi / 180);
    if (!(force > 0 && force <= max_muscle_capacity)) return false;
    out = {area, force};
    return true;
}

bool anatomicalMuscles(Species species, const Pose& pose, AnatomicalProfile& out) noexcept {
    BodyModel model;
    if (pose.prop.kind != Prop::none || !compileBody(species, pose, 1, model)) return false;
    AnatomicalProfile p;
    p.rig.species = species;
    std::array<double, max_points> shares{};
    auto append = [&](const Region& r) {
        const auto i = p.rig.count;
        const int budget = find(species, pose, r.budget);
        const int origin = find(species, pose, r.origin);
        const int insertion = find(species, pose, r.insertion);
        // Custom rigs may discard either side independently.
        if (budget < 0 || origin < 0 || insertion < 0) return static_cast<bool>(pose.design);
        if (i >= max_muscles) return false;
        const auto k = static_cast<std::size_t>(budget);
        shares[k] += r.share;
        if (shares[k] > 1) return false;
        auto& m = p.rig.muscles[i];
        m.origin = {origin, r.from};
        m.insertion = {insertion, r.to};
        if (!fitMuscle(model, pose, m)) return false;
        p.names[i] = r.name;
        p.inputs[i] = {model.points[k].mass * r.share, m.restLength * r.fibreRatio, r.angle};
        ++p.rig.count;
        return true;
    };
    // The reference is one instant of an asymmetric walk. Fit the actual
    // slack on each side but use a common fibre length for each limb pair.
    const auto pairs = [&]<std::size_t N>(const Region (&rows)[N]) {
        static_assert(N % 2 == 0);
        for (std::size_t i = 0; i < N; i += 2) {
            const auto first = p.rig.count;
            if (!append(rows[i]) || !append(rows[i + 1])) return false;
            if (p.rig.count - first < 2) continue;
            auto& left = p.inputs[first];
            auto& right = p.inputs[first + 1];
            const double mean = .5 * (left.fibreM + right.fibreM);
            left.fibreM = right.fibreM = mean;
        }
        return true;
    };
    const bool biped = species == Species::human || species == Species::dinosaur;
    if (!pairs(regions) || !append(cervical) || !pairs(biped ? hands : paws)) return false;
    if (species != Species::human && !append(tail)) return false;
    if (species != Species::human && species != Species::elephant && !append(jaw)) return false;
    if (species == Species::giraffe && !append(neck)) return false;
    if (species == Species::elephant && !append(trunk)) return false;
    for (std::size_t i = 0; i < p.rig.count; ++i) {
        MuscleEstimate estimate;
        if (!estimateMuscle(p.inputs[i], estimate)) return false;
        p.rig.muscles[i].capacity = estimate.forceN;
    }
    // A small visible demonstration. The same editable pulse is repeated on
    // each cycle. Passive parameters and the remaining drives start inactive.
    auto& sample = p.rig.muscles[0];
    sample.excitation = .01;
    sample.onset = .18;
    sample.release = .55;
    CompiledMuscles checked;
    if (!compileMuscles(model, p.rig, checked)) return false;
    out = p;
    return true;
}
} // namespace af
