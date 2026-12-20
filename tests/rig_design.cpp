#include <af/anatomy.hpp>
#include <af/jump.hpp>
#include <af/motion.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <numbers>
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

// Reconstruct the airborne centre from every particle including the prop.
void checkHeavyArc(Controls c, const PhysicsSettings& settings) {
    constexpr std::array apex{.18, .18, .045, .18, .20, .12};
    const double height = c.design->size * c.lift * apex.at(static_cast<std::size_t>(c.species));
    const double nominal = (7 * driveTimeScale + 2) * std::sqrt(2 * height / settings.gravity);
    Pose start;
    require(jumpTarget(c, settings, start), "missing heavy feet launch");
    const double duration = start.duration;
    const double release = .5 * (1 - std::sqrt(8 * height / settings.gravity) / duration);
    const bool scaffoldOnly = std::all_of(c.design->bones.begin(), c.design->bones.end(),
        [&](const RigBone& bone) { return bone.source < 0 || requiredSource(c.species, bone.source); });
    if (settings.movement == Movement::jump || scaffoldOnly)
        require(std::abs(duration - nominal) < 1e-12 && std::abs(release - launchPhase) < 1e-12,
                "changed bare support or vertical jump timing");
    else
        require(duration > nominal && duration < 1.5 * nominal, "missing heavy branch turn reserve");
    auto planned = settings;
    require(launchPlan(c, start, planned) && planned.launch &&
            std::abs(planned.launch->time - release * duration) < 1e-12, "heavy feet launch timing");
    BodyModel model;
    Vec3 origin{}, previous{}, previousStep{};
    int airborne = 0;
    for (int step = 0; step <= 120; ++step) {
        c.phase = step / 120.;
        Pose pose;
        require(jumpTarget(c, settings, pose) && std::abs(pose.duration - duration) < 1e-12,
                "heavy feet jump planning or timing");
        if (!step) require(compileBody(c.species, pose, 1, model), "heavy feet binding");
        PointVectors positions{};
        require(bodyTargets(model, pose, positions), "heavy feet geometry");
        Vec3 com{};
        for (std::size_t i = 0; i < model.count; ++i)
            com = com + positions[i] * model.points[i].mass;
        com = com / model.totalMass;
        if (!step) origin = com;
        if (c.phase <= release || c.phase >= 1 - release) continue;
        const double dt = (c.phase - .5) * duration;
        const double z = height - .5 * settings.gravity * dt * dt;
        require(std::abs(com.z - origin.z - z) < 1e-10 && std::abs(com.y - origin.y) < 1e-10,
                "heavy feet ballistic COM");
        if (airborne >= 2) require(std::abs(com.x - previous.x - previousStep.x) < 1e-10,
                                   "heavy feet airborne thrust");
        if (step == 60 || settings.movement == Movement::jump)
            require(std::abs(com.x - origin.x - .5 * pose.travel) < 1e-10, "heavy feet airborne travel");
        previousStep = com - previous;
        previous = com;
        ++airborne;
    }
}

void checkHeavyMotion(const Controls& controls, PhysicsSettings settings, Movement movement) {
    settings.movement = movement;
    const bool walking = movement == Movement::walk;
    const int cycles = walking ? 5 : 1;
    if (!walking) checkHeavyArc(controls, settings);
    PhysicsClip clip;
    require(simulate(controls, settings, clip, {}, 1, nullptr, cycles), "heavy feet simulation");
    require(clip.frames.size() == static_cast<std::size_t>(120 * cycles + 1), "heavy feet frames");
    double kg = 0;
    for (const auto& bone : controls.design->bones) kg += bone.mass;
    require(std::abs(clip.mass - clip.propMass - kg) < 1e-8 &&
            (clip.propMass > 0) == controls.acting, "heavy feet mass or payload changed");
    for (const auto& f : clip.frames) {
        require(f.pose.design == controls.design && f.pose.travel == clip.travel,
                "heavy feet lost design or travel");
        require(f.assistForce == 0 && f.motorWork == 0 && f.maxStretch < 1e-7,
                "heavy feet guide, motor or stretched link");
        require(f.trackingError < .05 && f.slip < .05, "heavy feet drift or skid");
        if (walking && &f != &clip.frames.front()) require(f.contacts > 0, "heavy walk lost support");
    }
    const auto& first = clip.frames.front();
    const auto& last = clip.frames.back();
    require(last.contacts > 0, "heavy feet finish unsupported");
    if (!walking) require(clip.frames[60].contacts == 0, "heavy feet never left ground");
    if (movement == Movement::jump) return;
    Pose planned;
    require(walking ? sample(controls, planned) : jumpTarget(controls, settings, planned),
            "heavy feet travel planning");
    const double minTravel = .05 * std::min(controls.lift, 1 / controls.lift);
    require(clip.travel == cycles * planned.travel && planned.travel > minTravel &&
            std::abs(last.com.x - first.com.x - clip.travel) < .03, "heavy feet forward travel");
    if (movement == Movement::leap) {
        const auto heading = [](const Pose& pose) {
            const auto hip = pose.joints[3].position - pose.joints[0].position;
            return std::atan2(-hip.x, hip.y);
        };
        const auto degrees = (heading(last.pose) - heading(first.pose)) * 180 / std::numbers::pi;
        require(std::abs(degrees - 20) < .5, "heavy feet incomplete turn");
    }
}

// Uniform joint masses put much more weight on the fixed feet than the
// default proxies. Check the payload-inclusive COM independently of the
// planner, including the ballistic arc between takeoff and landing.
void heavyFeet(Species species) {
    constexpr std::array mass{3., 10., 4., 1., 21., 65.};
    const auto index = static_cast<std::size_t>(species);
    auto rig = scaffold(species);
    for (auto& b : rig.bones) b.mass = mass.at(index);
    rig.size = 1.05;
    rig.grip = static_cast<int>(rig.bones.size());
    rig.bones.push_back({"Crest", 2, -1, {.15, 0, .18}, .018, .5});
    Controls c{species};
    c.design = std::make_shared<const RigDesign>(rig);
    PhysicsSettings settings;
    settings.movement = Movement::jump;
    settings.assisted = false;
    settings.muscleOnly = true;
    for (const bool loaded : {false, true}) {
        c.acting = loaded;
        for (auto movement : {Movement::walk, Movement::jump, Movement::leap})
            checkHeavyMotion(c, settings, movement);
        auto extended = c;
        extended.stride = 1.2;
        checkHeavyMotion(extended, settings, Movement::leap);
        for (double lift : {.5, 1.5}) {
            extended.lift = lift;
            checkHeavyMotion(extended, settings, Movement::jump);
            checkHeavyMotion(extended, settings, Movement::leap);
        }
    }
}

void fullCheetahTurn() {
    Controls c{Species::cheetah};
    auto rig = original(c.species);
    for (auto& bone : rig.bones) bone.mass = 1;
    rig.size = 1.05;
    rig.grip = static_cast<int>(rig.bones.size());
    rig.bones.push_back({"Crest", 2, -1, {.15, 0, .18}, .018, .5});
    c.design = std::make_shared<const RigDesign>(rig);
    PhysicsSettings settings;
    settings.assisted = false;
    settings.muscleOnly = true;
    for (bool loaded : {false, true}) {
        c.acting = loaded;
        for (double stride : {1., 1.2}) {
            c.stride = stride;
            checkHeavyMotion(c, settings, Movement::leap);
        }
    }
}

void shortHumanTurn() {
    Controls c{Species::human};
    auto rig = scaffold(c.species);
    rig.size = .95;
    rig.grip = static_cast<int>(rig.bones.size());
    rig.bones.push_back({"Fin", 2, -1, {.05, 0, .08}, .01, .05});
    c.design = std::make_shared<const RigDesign>(rig);
    Pose neutral;
    AnatomicalProfile anatomy;
    require(sample(c, neutral) && anatomicalMuscles(c.species, neutral, anatomy), "compact anatomy");
    PhysicsSettings settings;
    settings.movement = Movement::leap;
    c.lift = .5;
    for (int drive : {0, 1, 2}) for (bool loaded : {false, true}) {
        settings.assisted = drive == 0;
        settings.muscleOnly = drive == 2;
        c.acting = loaded;
        for (double stride : {1., 1.2}) {
            c.stride = stride;
            PhysicsClip clip;
            require(simulate(c, settings, clip, {}, 1, &anatomy.rig), "compact low turn");
            require(std::abs(clip.travel - .62 * rig.size * c.lift) < 1e-10,
                    "compact low turn distance");
            for (const auto& frame : clip.frames)
                require(frame.trackingError < .003 && frame.slip < .02 && !frame.limitTick,
                        "compact low turn grip or tracking");
        }
    }

    c.acting = true;
    c.lift = c.stride = 1;
    for (int drive : {0, 1, 2}) for (double load : {.1, .2, 1., 5.}) {
        settings.assisted = drive == 0;
        settings.muscleOnly = drive == 2;
        settings.loadScale = load;
        PhysicsClip clip;
        require(simulate(c, settings, clip, {}, 1, &anatomy.rig) && clip.frames.size() == 121,
                "compact sword turn");
        require(std::abs(clip.propMass - 1.2 * load) < 1e-10 &&
                std::abs(clip.travel - .62 * rig.size) < 1e-10 &&
                std::abs(clip.frames.back().com.x - clip.frames.front().com.x - clip.travel) < .003,
                "compact sword mass or travel changed");
        require(!clip.frames[60].contacts && clip.frames.back().contacts > 0,
                "compact sword takeoff or landing");
        auto authored = c;
        for (std::size_t i = 0; i < clip.frames.size(); ++i) {
            const auto& frame = clip.frames[i];
            authored.phase = static_cast<double>(i) / 120;
            Pose target;
            require(jumpTarget(authored, settings, target) && frame.pose.prop.joint == rig.grip &&
                    length(frame.pose.prop.axis - target.prop.axis) < .01,
                    "compact sword lost grip or authored turn");
            require(frame.trackingError < .003 && frame.slip < .02 && !frame.limitTick &&
                    frame.maxStretch < 1e-7 && (settings.assisted || frame.assistForce == 0),
                    "compact sword tracking or support");
        }
    }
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

void bareHumanWalk() {
    Controls c{Species::human};
    PhysicsSettings settings;
    settings.assisted = false;
    settings.muscleOnly = true;
    auto rig = scaffold(c.species);
    // No arms to counter the leg swing. Check sustained balance at
    // both scale limits, including a load attached to the torso.
    for (double size : {.5, 1., 2.}) {
        rig.size = size;
        c.design = std::make_shared<const RigDesign>(rig);
        for (bool loaded : {false, true}) {
            c.acting = loaded;
            PhysicsClip clip;
            require(simulate(c, settings, clip, {}, 1, nullptr, 5), "bare continuous walk");
            for (const auto& f : clip.frames) {
                require(f.trackingError < .05 * size, "bare walk drift");
                require(&f == &clip.frames.front() || f.contacts > 0, "bare walk lost pad support");
            }
        }
    }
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
    // A normal mass distribution, even on a bare frame, retains the full stride.
    Pose standard;
    require(sample(Controls{species}, standard) && pose.travel == standard.travel * rig.size,
            "ordinary custom stride changed");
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
                if (compact && species == Species::human && movement == Movement::walk) {
                    require(f.trackingError < .025 && f.slip < .05, "bare walk skidded");
                    require(&f == &clip.frames.front() || f.contacts > 0, "bare walk on toes alone");
                }
            }
        }
    }
}
} // namespace

int main() try {
    boundaries();
    rootGrip();
    for (int s = 0; s < 6; ++s) {
        longestLink(static_cast<Species>(s));
        heavyFeet(static_cast<Species>(s));
    }
    editAndFit();
    bareHumanWalk();
    shortHumanTurn();
    fullCheetahTurn();
    for (int s = 0; s < 6; ++s)
        for (bool compact : {false, true}) exercise(static_cast<Species>(s), compact);
    return 0;
} catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
}
