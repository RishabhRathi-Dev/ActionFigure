#include <af/body.hpp>

#include <algorithm>
#include <cmath>
#include <utility>

namespace af {
namespace {

// Example animation proxies, not biological measurements. Each row budgets
// 100% of the unloaded mass. The cheetah adopts chapter 57's illustrative
// 40 kg split (25.6 kg torso, four 2.4 kg legs, 3.6 kg neck/head, 1.2 kg tail).
// No joint's mass is inferred from the display radius or the current pose.
struct Profile {
    double kg, height, loadKg;
    Prop load;
    double torso, hind, fore, head, tail, trunk;
};

constexpr std::array profiles{
    Profile{  75, 1.8,  1.2, Prop::sword, 50, 32, 10,  8,  0, 0}, // human
    Profile{ 330, 2.3,  5.0, Prop::stone, 36, 31,  4,  8, 21, 0}, // dinosaur
    Profile{ 150, 0.5,  1.2, Prop::fish,  49, 10,  8, 14, 19, 0}, // crocodile
    Profile{  40, 1.0, 0.65, Prop::fish,  64, 12, 12,  9,  3, 0}, // cheetah
    Profile{ 850, 4.5,  0.4, Prop::grass, 52, 12, 12, 22,  2, 0}, // giraffe
    Profile{3200, 2.9, 28.0, Prop::tree,  54, 12, 12, 16,  1, 5}, // elephant
};

struct Binding {
    std::string_view name;
    int parent;
    double mass;
    bool foot;
    bool required{};
    bool refitted{};
};

struct Layout {
    std::array<Binding, max_joints> entries{};
    int count{};
    int grip{-1};
    int rightHip{-1};

    constexpr int add(std::string_view name, int parent, double mass, bool foot = false) {
        entries.at(count) = {name, parent, mass, foot};
        return count++;
    }
};

// Compile the built-in label and parent tables once. Only the point masses,
// rest lengths and dense indices survive in a runtime instance.
constexpr Layout makeLayout(Species species) {
    const auto& p = profiles.at(static_cast<std::size_t>(species));
    const double unit = p.kg / 100;
    const bool biped = species == Species::human || species == Species::dinosaur;
    Layout rig;
    const double body = p.torso * unit / 25.6;
    const int pelvis = rig.add("Pelvis", -1, 9 * body);
    const int spine = rig.add("Spine", pelvis, 7.6 * body);
    const int chest = rig.add("Chest", spine, 9 * body);

    // Lump each upper/lower segment equally onto its two ends. Of the
    // 0.4/2.4 paw budget per leg, reserve a positive share for the toe.
    const auto leg = [&](int mount, bool left, bool front, double m) {
        const int knee = rig.add(front ? (left ? "Left elbow" : "Right elbow")
                                       : (left ? "Left knee" : "Right knee"), mount, m / 2.4);
        const int ankle = rig.add(front ? (left ? "Left wrist" : "Right wrist")
                                        : (left ? "Left ankle" : "Right ankle"), knee, m * .60 / 2.4);
        const int pad = rig.add(front ? (left ? "Left paw" : "Right paw")
                                      : (left ? "Left foot" : "Right foot"), ankle, m * .14 / 2.4, true);
        rig.add(front ? (left ? "Left claw" : "Right claw")
                      : (left ? "Left toe" : "Right toe"), pad, m * .06 / 2.4);
    };
    for (const bool left : {true, false}) {
        const double rear = unit * p.hind / 2;
        const int hip = rig.add(left ? "Left hip" : "Right hip", pelvis, rear * .25);
        if (!left) rig.rightHip = hip;
        leg(hip, left, false, rear);
        const double front = unit * p.fore / 2;
        const int shoulder = rig.add(left ? "Left shoulder" : "Right shoulder", chest, front * .25);
        if (biped) {
            const int elbow = rig.add(left ? "Left elbow" : "Right elbow", shoulder, front * .40);
            const int wrist = rig.add(left ? "Left wrist" : "Right wrist", elbow, front * .23);
            const int hand = rig.add(left ? "Left hand" : "Right hand", wrist, front * .12);
            if (!left) rig.grip = hand;
        } else {
            leg(shoulder, left, true, front);
        }
    }

    // A linear taper keeps mass at the base without making the tip massless.
    const auto chain = [&](int start, bool trunk, double mass) {
        constexpr std::array tailNames{"Tail 1", "Tail 2", "Tail 3", "Tail 4",
                                       "Tail 5", "Tail 6", "Tail 7", "Tail tip"};
        constexpr std::array trunkNames{"Trunk 1", "Trunk 2", "Trunk 3", "Trunk 4",
                                        "Trunk 5", "Trunk 6", "Trunk 7", "Trunk tip"};
        const auto& names = trunk ? trunkNames : tailNames;
        int weight = 8; // 8 + 7 + ... + 1 = 36
        for (const auto* name : names) {
            start = rig.add(name, start, mass * weight-- / 36);
        }
        return start;
    };
    const double h = p.head * unit;
    if (species == Species::giraffe) {
        const int base = rig.add("Neck base", chest, h * .35);
        const int neck = rig.add("Neck", base, h * .30);
        const int head = rig.add("Head", neck, h * .22);
        for (const bool left : {true, false}) {
            rig.add(left ? "Left horn" : "Right horn", head, h * .005);
            rig.add(left ? "Left ear" : "Right ear", head, h * .005);
        }
        rig.add("Snout", head, h * .05);
        rig.grip = rig.add("Jaw", head, h * .06);
    } else if (species == Species::elephant) {
        const int neck = rig.add("Neck", chest, h * .22);
        const int head = rig.add("Head", neck, h * .62);
        for (const bool left : {true, false}) {
            rig.add(left ? "Left ear" : "Right ear", head, h * .05);
            const int tusk = rig.add(left ? "Left tusk" : "Right tusk", head, h * .02);
            rig.add(left ? "Left tusk tip" : "Right tusk tip", tusk, h * .01);
        }
        rig.grip = chain(head, true, p.trunk * unit);
    } else {
        const int neck = rig.add("Neck", chest, h / 3);
        const int head = rig.add("Head", neck, h * (species == Species::human ? .60 : .42));
        if (species == Species::human) {
            rig.add("Face", head, h / 15);
        } else {
            rig.add("Snout", head, h * .12);
            int hinge = head;
            if (species == Species::cheetah) {
                rig.add("Left ear", head, h * .01);
                rig.add("Right ear", head, h * .01);
            } else {
                hinge = rig.add("Hinge", head, h * .02);
            }
            const int jaw = rig.add("Jaw", hinge, h * (2.0 / 3 - .56));
            if (!biped) rig.grip = jaw;
        }
    }
    if (p.tail > 0) chain(pelvis, false, p.tail * unit);
    // The contact planners address each leg as five contiguous drivers.
    // Only the distal four are moved separately during foot refitting.
    for (int i = 0; i < 3; ++i) rig.entries.at(i).required = true;
    for (int i = 3; i < rig.count; ++i) {
        if (!rig.entries.at(i).foot) continue;
        for (int j = i-3; j <= i+1; ++j) {
            rig.entries.at(j).required = true;
            rig.entries.at(j).refitted = j > i-3;
        }
    }
    return rig;
}

constexpr std::array layouts{
    makeLayout(Species::human), makeLayout(Species::dinosaur), makeLayout(Species::crocodile),
    makeLayout(Species::cheetah), makeLayout(Species::giraffe), makeLayout(Species::elephant)
};

const Binding* driver(Species species, int source) noexcept {
    const auto s = static_cast<std::size_t>(species);
    if (s >= layouts.size() || source < 0 || source >= layouts[s].count) return nullptr;
    return &layouts[s].entries[static_cast<std::size_t>(source)];
}

bool validLabel(std::string_view name) noexcept {
    // The same labels are emitted as UTF-8, CSV cells and GLB node names.
    if (name.empty() || name.size() > 48 || name.back() == ' ' ||
        name.find_first_of("=+-@ ") == 0 || name.find_first_of(",\"") != name.npos) return false;
    for (std::size_t i = 0; i < name.size();) {
        const auto first = static_cast<unsigned char>(name[i++]);
        if (first < 0x20 || first == 0x7f) return false;
        if (first < 0x80) continue;
        if (first < 0xc2 || first > 0xf4) return false;
        const std::size_t extra = first < 0xe0 ? 1 : first < 0xf0 ? 2 : 3;
        if (extra > name.size() - i) return false;
        const auto next = static_cast<unsigned char>(name[i]);
        // Exclude overlong encodings, surrogates and values above U+10FFFF.
        if ((first == 0xe0 && next < 0xa0) || (first == 0xed && next >= 0xa0) ||
            (first == 0xf0 && next < 0x90) || (first == 0xf4 && next >= 0x90)) return false;
        for (std::size_t n = 0; n < extra; ++n)
            if ((static_cast<unsigned char>(name[i++]) & 0xc0) != 0x80) return false;
    }
    return true;
}

bool reserved(std::string_view name) noexcept {
    return name == "Prop centre" || name == "Prop Sword" || name == "Prop Stone" ||
           name == "Prop Fish" || name == "Prop Grass" || name == "Prop Tree";
}

// Validate before indexing any of the fixed-size arrays. Gaps in the
// template are allowed, but drivers retain their order and ancestry.
bool resolve(const Layout& base, const RigDesign& design, Layout& rig, double& mass) noexcept {
    const auto& bones = design.bones;
    if (bones.empty() || bones.size() > max_joints || !validLabel(design.name) ||
        !(design.size >= .5 && design.size <= 2) || design.grip < 0 ||
        static_cast<std::size_t>(design.grip) >= bones.size()) return false;
    std::array<int, max_joints> mapped{};
    mapped.fill(-1);
    int next = 0;
    double kg = 0;
    for (std::size_t i = 0; i < bones.size(); ++i) {
        const auto& bone = bones[i];
        if (!validLabel(bone.name) || reserved(bone.name) ||
            !(bone.radius >= .001 && bone.radius <= 2 && bone.mass >= .001 && bone.mass <= 1e4) ||
            (i == 0 ? bone.parent != -1 || bone.source != 0 :
                      bone.parent < 0 || static_cast<std::size_t>(bone.parent) >= i)) return false;
        for (std::size_t j = 0; j < i; ++j)
            if (bone.name == bones[j].name) return false;
        const auto index = static_cast<int>(i);
        if (bone.source == -1) {
            next = base.count; // no more drivers after a free segment
            const auto distance = length(bone.offset);
            if (!(distance >= .005 && distance <= 5) || bone.scale != 1 ||
                rig.entries[static_cast<std::size_t>(bone.parent)].refitted) return false;
            rig.add(bone.name, bone.parent, bone.mass);
        } else {
            if (bone.source < next || bone.source >= base.count ||
                bone.offset.x != 0 || bone.offset.y != 0 || bone.offset.z != 0 ||
                !(bone.scale >= .25 && bone.scale <= 4)) return false;
            const auto k = static_cast<std::size_t>(bone.source);
            const auto& original = base.entries[k];
            if ((original.required && bone.scale != 1) ||
                (i && bone.parent != mapped[static_cast<std::size_t>(original.parent)])) return false;
            rig.add(bone.name, bone.parent, bone.mass, original.foot);
            rig.entries[i].refitted = original.refitted;
            mapped[k] = index;
            next = bone.source + 1;
        }
        kg += bone.mass;
    }
    for (std::size_t i = 0; i < static_cast<std::size_t>(base.count); ++i)
        if (base.entries[i].required && mapped[i] < 0) return false;
    rig.rightHip = mapped[static_cast<std::size_t>(base.rightHip)];
    rig.grip = design.grip;
    mass = kg;
    return !rig.entries[static_cast<std::size_t>(rig.grip)].refitted;
}

template<class F>
bool withDesign(const Pose& pose, const Profile& p, const Layout& base, F operation) noexcept {
    if (!pose.design) return operation(p, base);
    Layout rig;
    Profile custom = p;
    if (!resolve(base, *pose.design, rig, custom.kg)) return false;
    custom.height *= pose.design->size;
    return operation(custom, rig);
}

// Bound distances before subsequent squared-distance and inertia products.
// These limits describe supported animation scenes in SI units.
bool bounded(Vec3 v) noexcept {
    return finite(v) && std::max({std::abs(v.x), std::abs(v.y), std::abs(v.z)}) <= 1e6;
}

bool matches(double value, double expected) noexcept {
    return std::abs(value - expected) <= 1e-8 * std::max(1.0, expected);
}

bool compatible(const Pose& pose, const Profile& p, const Layout& rig) noexcept {
    if (pose.count != static_cast<std::size_t>(rig.count) ||
        !(pose.duration > 0 && pose.duration <= 3600 && pose.travel >= 0 && pose.travel <= 1e6)) {
        return false;
    }
    const auto& a = pose.prop;
    if (a.kind == Prop::none) {
        return a.joint == -1 && a.length == 0 && a.axis.x == 0 && a.axis.y == 0 && a.axis.z == 0;
    }
    return a.kind == p.load && a.joint == rig.grip && a.length >= 1e-4 && a.length <= 20 &&
           finite(a.axis) && matches(length(a.axis), 1.0);
}

// Template bindings are trusted only after checking species and count.
bool jointGeometry(const Pose& pose, std::size_t i, const Binding& b, double& distance) noexcept {
    const Joint& j = pose.joints[i];
    if (j.parent != b.parent || j.name != b.name || j.foot != b.foot ||
        (j.planted && !j.foot) || !bounded(j.position) || !(j.radius > 0 && j.radius <= 10)) {
        return false;
    }
    if (i == 0) {
        distance = 0;
        return true;
    }
    distance = length(j.position - pose.joints[static_cast<std::size_t>(b.parent)].position);
    // Subtracting translated endpoints can round a legal 5 m offset at
    // size 2 slightly above 10 m. Keep the input limits exact in resolve().
    return distance >= 1e-4 && distance <= 10 + 1e-9;
}

bool compileResolved(Species species, const Pose& pose, const Profile& p, const Layout& rig,
                     double loadScale, BodyModel& out) noexcept {
    if (!compatible(pose, p, rig)) return false;

    BodyModel candidate;
    candidate.species = species;
    candidate.prop = pose.prop.kind;
    candidate.height = p.height;
    candidate.rightHip = static_cast<std::size_t>(rig.rightHip);
    candidate.custom = static_cast<bool>(pose.design);
    if (pose.design) candidate.size = pose.design->size;
    candidate.count = pose.count;
    for (std::size_t i = 0; i < pose.count; ++i) {
        const Binding& b = rig.entries[i];
        double rest{};
        if (!jointGeometry(pose, i, b, rest)) return false;
        candidate.points[i] = {b.parent, b.mass, rest, b.foot};
    }
    if (candidate.prop != Prop::none) {
        candidate.propMass = p.loadKg * loadScale;
        candidate.points[candidate.count++] = {rig.grip, candidate.propMass, pose.prop.length * .5, false};
    }
    candidate.totalMass = p.kg + candidate.propMass;
    out = candidate;
    return true;
}

bool resolvedTargets(const BodyModel& model, const Pose& pose, const Profile& p, const Layout& rig,
                     PointVectors& out) noexcept {
    const bool loaded = model.prop != Prop::none;
    if (!compatible(pose, p, rig) || pose.prop.kind != model.prop ||
        model.rightHip != static_cast<std::size_t>(rig.rightHip) ||
        model.size != (pose.design ? pose.design->size : 1) ||
        model.count != pose.count + (loaded ? 1 : 0) || model.height != p.height ||
        !std::isfinite(model.propMass) || !std::isfinite(model.totalMass) ||
        !matches(model.totalMass, p.kg + model.propMass)) return false;

    std::array<Vec3, max_points> candidate{};
    for (std::size_t i = 0; i < pose.count; ++i) {
        const Binding& b = rig.entries[i];
        const BodyPoint& point = model.points[i];
        double distance{};
        if (!jointGeometry(pose, i, b, distance) || point.parent != b.parent || point.foot != b.foot ||
            point.mass != b.mass || !matches(point.rest, distance) ||
            (i == 0 && point.rest != 0)) return false;
        candidate[i] = pose.joints[i].position;
    }
    if (loaded) {
        const auto& a = pose.prop;
        const auto& point = model.points[pose.count];
        if (point.parent != rig.grip || point.foot || point.mass != model.propMass ||
            !(point.mass >= p.loadKg * .1 && point.mass <= p.loadKg * 5) ||
            !matches(point.rest, a.length * .5)) return false;
        candidate[pose.count] = candidate[static_cast<std::size_t>(rig.grip)] + a.axis * point.rest;
        if (!bounded(candidate[pose.count])) return false;
    } else if (model.propMass != 0) {
        return false;
    }
    out = candidate;
    return true;
}

} // namespace

bool requiredSource(Species species, int source) noexcept {
    const auto* original = driver(species, source);
    return original && original->required;
}

bool refittedSource(Species species, int source) noexcept {
    const auto* original = driver(species, source);
    return original && original->refitted;
}

bool validRig(Species species, const RigDesign& design) noexcept {
    const auto s = static_cast<std::size_t>(species);
    double kg{};
    Layout rig;
    return s < layouts.size() && resolve(layouts[s], design, rig, kg);
}

std::string_view sourceName(Species species, const Pose& pose, std::size_t index) noexcept {
    if (index >= pose.count || index >= max_joints) return {};
    if (!pose.design) return pose.joints[index].name;
    if (index >= pose.design->bones.size()) return {};
    const auto* original = driver(species, pose.design->bones[index].source);
    return original ? original->name : std::string_view{};
}

// A bare scaffold, a customized template and a published take all use
// the same driver motion. The compact indices also become solver indices.
bool bindDesign(Species species, const RigPtr& design, const Pose& driverPose, Pose& out) noexcept {
    BodyModel checked;
    if (!design || driverPose.design || !validRig(species, *design) ||
        !compileBody(species, driverPose, 1, checked)) return false;
    Pose result;
    result.design = design;
    const double size = design->size;
    result.count = design->bones.size();
    result.travel = driverPose.travel * size;
    // Dynamic similarity at fixed gravity: lengths scale as time squared.
    result.duration = driverPose.duration * std::sqrt(size);
    result.prop = driverPose.prop;
    if (result.prop.kind != Prop::none) result.prop.joint = design->grip;
    for (std::size_t i = 0; i < result.count; ++i) {
        const auto& bone = design->bones[i];
        auto& joint = result.joints[i];
        joint.name = bone.name;
        joint.parent = bone.parent;
        joint.radius = bone.radius * size;
        if (bone.source < 0) {
            const auto parent = static_cast<std::size_t>(bone.parent);
            joint.position = result.joints[parent].position + bone.offset * size;
            continue;
        }
        const auto source = static_cast<std::size_t>(bone.source);
        if (source >= driverPose.count) return false;
        const auto& original = driverPose.joints[source];
        joint.foot = original.foot;
        joint.planted = original.planted;
        joint.position = original.position * size;
        if (i > 0) {
            const auto parent = static_cast<std::size_t>(bone.parent);
            const auto root = driverPose.joints[static_cast<std::size_t>(original.parent)].position;
            const auto shift = result.joints[parent].position - root * size;
            joint.position = joint.position + shift + (original.position - root) * (size * (bone.scale - 1));
        }
    }
    if (!compileBody(species, result, 1, checked)) return false;
    out = std::move(result);
    return true;
}

bool compileBody(Species species, const Pose& pose, double loadScale, BodyModel& out) noexcept {
    const auto s = static_cast<std::size_t>(species);
    if (s >= layouts.size() || !(loadScale >= .1 && loadScale <= 5)) return false;
    return withDesign(pose, profiles[s], layouts[s], [&](const Profile& p, const Layout& rig) {
        return compileResolved(species, pose, p, rig, loadScale, out);
    });
}

bool bodyTargets(const BodyModel& model, const Pose& pose, PointVectors& out) noexcept {
    const auto s = static_cast<std::size_t>(model.species);
    if (s >= layouts.size() || model.custom != static_cast<bool>(pose.design)) return false;
    return withDesign(pose, profiles[s], layouts[s], [&](const Profile& p, const Layout& rig) {
        return resolvedTargets(model, pose, p, rig, out);
    });
}

} // namespace af
