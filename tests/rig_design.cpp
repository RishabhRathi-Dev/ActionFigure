#include <af/anatomy.hpp>
#include <af/motion.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;

void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

RigDesign original(Species species) {
    RigDesign rig;
    require(describeRig(species, rig) && validRig(species, rig), "template description");
    return rig;
}

RigDesign scaffold(Species species) {
    auto rig = original(species);
    std::array<int, max_joints> remap{};
    RigDesign result{"Scaffold", {}, 2};
    for (const auto& originalBone : rig.bones) {
        if (!requiredSource(species, originalBone.source)) continue;
        auto bone = originalBone;
        remap.at(bone.source) = static_cast<int>(result.bones.size());
        if (bone.parent >= 0) bone.parent = remap.at(bone.parent);
        bone.name = "Anchor " + std::to_string(bone.source);
        result.bones.push_back(bone);
    }
    return result;
}

void boundaries() {
    constexpr auto human = Species::human;
    auto rig = original(human);
    const auto reject = [&](auto edit) {
        auto bad = rig;
        edit(bad);
        require(!validRig(human, bad), "invalid design accepted");
        Controls c{human};
        c.design = std::make_shared<const RigDesign>(bad);
        Pose out;
        out.duration = 99;
        require(!sample(c, out) && out.duration == 99, "partial pose publication");
    };
    reject([](auto& r) { r.name.clear(); });
    reject([](auto& r) { r.name = std::string(49, 'a'); });
    reject([](auto& r) { r.size = std::numeric_limits<double>::quiet_NaN(); });
    reject([](auto& r) { r.bones[0].source = -1; });
    reject([](auto& r) { r.bones[1].parent = -1; });
    reject([](auto& r) { r.bones[1].source = std::numeric_limits<int>::max(); });
    reject([](auto& r) { r.bones[1].name = r.bones[2].name; });
    reject([](auto& r) { r.bones[1].name = "=bad"; });
    reject([](auto& r) { r.bones[1].name = "Prop Sword"; });
    reject([](auto& r) { r.bones[1].name = "\xED\xA0\x80"; });
    reject([](auto& r) { r.bones[1].name = "\xF0\x9F"; });
    reject([](auto& r) { r.bones[2].mass = 0; });
    reject([](auto& r) { r.bones[2].radius = std::numeric_limits<double>::infinity(); });
    reject([](auto& r) { r.bones[3].scale = 1.2; });
    reject([](auto& r) { r.bones[4].offset.z = .1; });
    reject([](auto& r) { r.bones.erase(r.bones.begin() + 7); });
    reject([](auto& r) { r.grip = 4; });
    reject([](auto& r) { r.grip = -1; });
    reject([](auto& r) { r.bones.push_back({"Cycle", 24, -1, {0, 0, .1}, .01, .2}); });
    reject([](auto& r) { r.bones.push_back({"Pad child", 6, -1, {0, 0, .1}, .01, .2}); });
    reject([](auto& r) { r.bones.push_back({"Null", 2, -1, {}, .01, .2}); });
    while (rig.bones.size() < max_joints) {
        const auto i = rig.bones.size();
        rig.bones.push_back({"Branch " + std::to_string(i), 2, -1, {.1, 0, i * .001}, .01, .1});
    }
    require(validRig(human, rig), "maximum capacity");
    reject([](auto& r) { r.bones.push_back({"Too many", 2, -1, {.1, 0, .1}, .01, .2}); });
    Controls c{human};
    c.acting = true;
    c.design = std::make_shared<const RigDesign>(rig);
    Pose pose;
    BodyModel model;
    require(sample(c, pose) && compileBody(human, pose, 1, model) && model.count == max_points,
            "maximum capacity with payload");
    PointVectors targets{};
    require(bodyTargets(model, pose, targets), "maximum capacity target");
    pose.design.reset();
    require(!bodyTargets(model, pose, targets), "lost custom binding");
}

void longestLink(Species species) {
    auto rig = scaffold(species);
    rig.size = 2;
    rig.bones.push_back({"Beam", 2, -1, {5, 0, 0}, .01, .2});
    Controls c{species};
    c.design = std::make_shared<const RigDesign>(rig);
    PhysicsClip clip;
    require(simulate(c, {}, clip) && clip.frames.size() == 121, "translated 10 m link");
    auto pose = clip.frames.front().pose;
    pose.joints[pose.count-1].position = pose.joints[2].position + Vec3{10.0001,0,0};
    BodyModel model;
    require(!compileBody(species, pose, 1, model), "link over ten metres");
}

void rootGrip() {
    RigDesign design = scaffold(Species::human);
    design.grip = 0;
    Controls c;
    c.acting = true;
    c.design = std::make_shared<const RigDesign>(design);
    Pose before, after;
    const std::array keys{Key{0, 0, {0, 0, 90}}};
    Take take;
    require(sample(c, before) && take.replace(c, keys) && take.evaluate(0, after), "pelvis grip");
    const auto a = before.prop.axis;
    require(after.prop.joint == 0 && length(after.prop.axis - Vec3{-a.y, a.x, a.z}) < 1e-10,
            "root turn must rotate the prop");
}

void editAndFit() {
    constexpr auto human = Species::human;
    auto rig = scaffold(human);
    rig.bones.push_back({"Mât", 2, -1, {0, 0, .2}, .03, 1});
    rig.grip = 13;
    Controls c{human};
    c.acting = true;
    c.design = std::make_shared<const RigDesign>(rig);
    const std::array keys{Key{13, 0, {0, 90, 0}}};
    Take take;
    require(take.replace(c, keys), "keying user joint");
    Pose pose;
    require(take.evaluate(0, pose), "evaluating user joint");
    const auto offset = pose.joints[13].position - pose.joints[2].position;
    require(length(offset - Vec3{.2, 0, 0}) < 1e-10 && pose.prop.joint == 13, "keyed attachment");
    BodyModel model;
    require(compileBody(human, pose, 1, model) && model.rightHip == 8 &&
            model.points[14].parent == 13, "compacted body binding");
    Muscle m{{1, .8}, {13, .5}};
    require(fitMuscle(model, pose, m) && m.restLength > 0, "fit user route");
    const auto body = model;
    PointVectors checked{};
    ++model.rightHip;
    require(!bodyTargets(model, pose, checked), "wrong muscle frame");
    model = body;
    model.points[13].mass += .2;
    require(!bodyTargets(model, pose, checked), "changed mass");
    c.design.reset();
    take = {};
    rig.bones.clear();
    require(pose.joints[13].name == "Mât" && bodyTargets(body, pose, checked),
            "pose must retain its original labels");
}

void exercise(Species species, bool compact) {
    auto rig = compact ? scaffold(species) : original(species);
    auto parent = 2;
    if (!compact) {
        // A tail descendant must follow crouch rotation even after renaming.
        if (species != Species::human) parent = static_cast<int>(rig.bones.size()) - 1;
        for (auto& bone : rig.bones) {
            if (!requiredSource(species, bone.source)) bone.scale = 1.01;
            bone.name = "Joint " + std::to_string(bone.source);
        }
    }
    rig.size = compact ? .95 : 1.05;
    rig.bones.push_back({"Fin", parent, -1, {.05, 0, .08}, .01, .05});
    if (compact) rig.grip = static_cast<int>(rig.bones.size()) - 1;
    Controls c{species};
    c.design = std::make_shared<const RigDesign>(rig);
    Pose pose;
    BodyModel model;
    require(sample(c, pose) && compileBody(species, pose, 1, model), "sampling");
    MuscleRig presets;
    AnatomicalProfile anatomy;
    require(defaultMuscles(model, pose, presets) && presets.count >= 4 &&
            anatomicalMuscles(species, pose, anatomy) && anatomy.rig.count >= 6, "driver presets");
    require(muscleName(presets.muscles[0], pose, species) == "Left knee" &&
            muscleName(presets.muscles[compact && species <= Species::dinosaur ? 2 : 4],
                       pose, species) == "Left hip", "compacted preset names");
    double kg = 0;
    for (const auto& b : rig.bones) kg += b.mass;
    PhysicsSettings settings;
    settings.assisted = false;
    settings.muscleOnly = true;
    for (bool loaded : {false, true}) {
        c.acting = loaded;
        for (auto movement : {Movement::walk, Movement::jump, Movement::leap}) {
            settings.movement = movement;
            std::cout << rig.name << ' ' << static_cast<int>(species) << " prop=" << loaded
                      << " movement=" << static_cast<int>(movement) << '\n';
            PhysicsClip clip;
            require(simulate(c, settings, clip, {}, 1, &anatomy.rig), "trial failed");
            require(clip.frames.size() == 121 && std::abs(clip.mass - clip.propMass - kg) < 1e-8,
                    "unexpected mass or duration");
            for (const auto& f : clip.frames) {
                const auto& p = f.pose;
                require(p.count == rig.bones.size() && p.design == c.design &&
                        p.prop.joint == (loaded ? rig.grip : -1), "custom topology changed");
                const auto link = p.joints[p.count - 1].position - p.joints[parent].position;
                require(std::abs(length(link) - rig.size * length(rig.bones.back().offset)) < 1e-7 &&
                        f.maxStretch < 1e-7, "custom branch stretched");
                require(f.assistForce == 0 && f.motorWork == 0, "unexpected guide or motor");
            }
        }
    }
}
} // namespace

int main() try {
    boundaries();
    rootGrip();
    for (int s = 0; s < 6; ++s) longestLink(static_cast<Species>(s));
    editAndFit();
    for (int s = 0; s < 6; ++s)
        for (bool compact : {false, true}) exercise(static_cast<Species>(s), compact);
    return 0;
} catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
}
