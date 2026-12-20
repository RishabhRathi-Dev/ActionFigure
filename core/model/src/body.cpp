#include <af/body.hpp>

#include <algorithm>
#include <cmath>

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
};

struct Layout {
    std::array<Binding, max_joints> entries{};
    int count{};
    int grip{-1};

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
    return rig;
}

constexpr std::array layouts{
    makeLayout(Species::human), makeLayout(Species::dinosaur), makeLayout(Species::crocodile),
    makeLayout(Species::cheetah), makeLayout(Species::giraffe), makeLayout(Species::elephant)
};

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
    return distance >= 1e-4 && distance <= 10;
}

} // namespace

bool compileBody(Species species, const Pose& pose, double loadScale, BodyModel& out) noexcept {
    const auto s = static_cast<std::size_t>(species);
    if (s >= layouts.size() || !(loadScale >= .1 && loadScale <= 5)) return false;
    const auto& p = profiles[s];
    const auto& rig = layouts[s];
    if (!compatible(pose, p, rig)) return false;

    BodyModel candidate;
    candidate.species = species;
    candidate.prop = pose.prop.kind;
    candidate.height = p.height;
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

bool bodyTargets(const BodyModel& model, const Pose& pose, std::array<Vec3, max_points>& out) noexcept {
    const auto s = static_cast<std::size_t>(model.species);
    if (s >= layouts.size()) return false;
    const auto& p = profiles[s];
    const auto& rig = layouts[s];
    const bool loaded = model.prop != Prop::none;
    if (!compatible(pose, p, rig) || pose.prop.kind != model.prop ||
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

} // namespace af
