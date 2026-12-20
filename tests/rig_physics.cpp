// Replay every accepted solver tick independently of the 120-interval preview.
// Fitting the visible skeleton alone cannot reveal an unbalanced impulse.
#include <af/anatomy.hpp>
#include <af/balance.hpp>
#include <af/body_session.hpp>
#include <af/jump.hpp>
#include <af/motion.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <memory>
#include <numbers>
#include <stdexcept>
#include <vector>

namespace {
using namespace af;

void require(bool ok, const char* why) {
    if (!ok) throw std::runtime_error(why);
}

RigDesign compact(Species species, double mass) {
    RigDesign base, rig{"Kite", {}, 2, .95};
    require(describeRig(species, base), "template");
    std::array<int, max_joints> indices{};
    for (auto bone : base.bones) {
        if (!requiredSource(species, bone.source)) continue;
        indices.at(bone.source) = static_cast<int>(rig.bones.size());
        if (bone.parent >= 0) bone.parent = indices.at(bone.parent);
        rig.bones.push_back(bone);
    }
    rig.grip = static_cast<int>(rig.bones.size());
    rig.bones.push_back({"Fin", 2, -1, {.05, 0, .08}, .01, mass});
    return rig;
}

struct Peaks {
    double tracking{}, slip{}, normal{};
    int ticks{};
};

void auditTick(const BodyModel& model, const PhysicsSettings& settings, double dt, const BodyState& before,
               const BodyState& after, const StepReport& report, Peaks& peaks) {
    Vec3 linear{}, angular{}, floor{}, guide{};
    double mechanical = 0, applied = 0, power = 0;
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto mass = model.points[i].mass;
        const auto v0 = before.velocity[i], v1 = after.velocity[i];
        const auto load = report.contact[i];
        const auto external = load + report.assist[i];
        const auto internal = mass * (v1 - v0 + Vec3{0, 0, settings.gravity * dt}) - external;
        linear = linear + internal;
        angular = angular + cross(before.position[i], internal);
        floor = floor + load;
        guide = guide + report.assist[i];
        mechanical += mass * (.5 * (dot(v1, v1) - dot(v0, v0)) +
                              settings.gravity * (after.position[i].z - before.position[i].z));
        applied += .5 * dot(external + report.muscles.impulse[i] + report.locomotion.impulse[i], v0 + v1);
        power += dot(report.muscles.impulse[i], v0) / dt;
        require(after.position[i].z >= -1e-7, "floor penetration");
        require(load.z >= -1e-10 && std::hypot(load.x, load.y) <= settings.friction * load.z + 1e-9,
                "contact outside friction cone");
        const auto friction = settings.friction * load.z;
        const auto speed = std::hypot(v1.x, v1.y);
        require(std::abs(load.x * v1.x + load.y * v1.y + friction * speed) <= 1e-6 * (1 + load.z),
                "friction does not oppose sliding");
        if (load.z > 1e-10) require(std::abs(after.position[i].z) < 1e-7, "force above floor");
        if (load.z > 1e-10 && settings.movement != Movement::walk)
            require(model.points[i].foot || (i > 0 && model.points[i-1].foot), "non-foot impact");
    }
    const double mass = model.totalMass;
    require(length(linear) / mass < 1e-9, "linear impulse");
    require(length(angular) / mass < 1e-9, "angular impulse");
    require(length(guide) / mass < 1e-9, "guide translated the body");
    require(length(floor / dt - report.groundForce) < 1e-6, "floor force");
    const auto& work = report.work;
    require(std::abs(mechanical - applied - work.motors - work.rods - work.integration) / mass < 1e-9,
            "energy balance");
    require(std::abs(power - report.muscles.work / dt) < 1e-7, "step-start muscle power");
    require(report.maxStretch < 1e-7, "rod length");
    if (!settings.assisted || !report.contacts)
        require(report.assistForce == 0 && work.guide == 0, "unexpected guide");
    if (settings.muscleOnly) require(work.motors == 0, "unexpected motor");
    peaks.tracking = std::max(peaks.tracking, report.trackingError);
    peaks.slip = std::max(peaks.slip, report.slip);
    peaks.normal = std::max(peaks.normal, report.groundForce.z);
    ++peaks.ticks;
}

Peaks replay(Controls c, PhysicsSettings settings, const MuscleRig* routes, const PhysicsClip& reference) {
    const bool flight = settings.movement != Movement::walk;
    const int ticks = reference.ticks;
    require(ticks > 0 && ticks % 120 == 0 && reference.frames.size() == 121, "sample clock");
    const double dt = reference.duration / ticks;
    std::vector<Pose> path(ticks + 1);
    Take take;
    require(take.replace(c, {}), "take");
    for (int t = 0; t <= ticks; ++t) {
        auto& pose = path[t];
        c.phase = static_cast<double>(t) / ticks;
        if (flight) {
            require(jumpTarget(c, settings, pose), "flight target");
        } else {
            require(take.evaluate(c.phase, pose, FootPlacement::preserveGait), "walk target");
            for (std::size_t i = 0; i < pose.count; ++i) pose.joints[i].position.x += c.phase * pose.travel;
        }
    }
    c.phase = 0;
    if (flight) require(launchPlan(c, path.front(), settings), "launch");
    BodyModel model;
    require(compileBody(c.species, path.front(), 1, model), "body");
    if (c.design && c.acting) {
        const auto grip = static_cast<std::size_t>(c.design->grip);
        require(model.points.at(grip).mass == c.design->bones.at(grip).mass, "changed grip mass");
        if (c.species == Species::human)
            require(model.prop == Prop::sword && model.propMass == 1.2, "changed sword mass");
    }
    if (!settings.assisted || flight) {
        const auto plan = flight ? balanceJump : balanceWalk;
        require(plan(model, dt, settings.gravity, path), "balance");
    }
    BodySession session;
    const auto* previous = !settings.assisted && !flight ? &path[ticks - 1] : nullptr;
    require(session.begin(c.species, path[0], path[1], settings, dt, routes, previous), "begin");
    Peaks peaks;
    for (int t = 1; t <= ticks; ++t) {
        const auto before = session.state();
        require(session.advance(t, path[t]), "runtime step");
        const auto& report = session.report();
        auditTick(model, settings, dt, before, session.state(), report, peaks);
        if (t % (ticks / 120) == 0) {
            const auto& sample = reference.frames.at(t / (ticks / 120));
            require(length(sample.com - report.com) < 1e-8, "runtime and preview COM");
        }
    }
    return peaks;
}

void exercise(bool bare, int mode, int species, bool prop, Movement movement, double gripMass) {
    Controls c{static_cast<Species>(species)};
    PhysicsSettings settings;
    settings.assisted = mode == 0;
    settings.muscleOnly = mode == 2;
    settings.movement = movement;
    if (bare) c.design = std::make_shared<const RigDesign>(compact(c.species, gripMass));
    Pose neutral;
    AnatomicalProfile anatomy;
    require(sample(c, neutral) && anatomicalMuscles(c.species, neutral, anatomy), "anatomy");
    c.acting = prop;
    const auto* routes = bare ? &anatomy.rig : nullptr;
    PhysicsClip clip;
    require(simulate(c, settings, clip, {}, 1, routes), "simulation rejected");
    const auto peaks = replay(c, settings, routes, clip);
    require(clip.floorPeak.force == peaks.normal, "incorrect full-rate reaction peak");
    if (movement != Movement::walk) {
        require(peaks.tracking < (bare ? .003 : .001), "flight tracking error");
        require(peaks.slip < (bare ? .02 : .001), "flight support slip");
        if (settings.assisted && prop && c.species == Species::human && movement == Movement::leap)
            require(peaks.tracking < .001 && peaks.slip < .001, "guided sword leap");
        const auto& first = clip.frames.front();
        const auto& last = clip.frames.back();
        require(last.contacts > 0 && std::abs(last.com.x - first.com.x - clip.travel) < .003,
                "missed landing");
        // The left hip and pelvis span gives heading independently of COM travel.
        const auto a = first.pose.joints[3].position - first.pose.joints[0].position;
        const auto b = last.pose.joints[3].position - last.pose.joints[0].position;
        const auto yaw = std::atan2(cross(a,b).z, a.x*b.x + a.y*b.y);
        const auto target = movement == Movement::leap ? std::numbers::pi / 9 : 0;
        require(std::abs(yaw - target) < std::numbers::pi / 180, "missed landing heading");
    }
    std::cout << bare << ',' << mode << ',' << species << ',' << prop << ',' << static_cast<int>(movement) << ',';
    if (bare) std::cout << gripMass;
    std::cout << ',' << peaks.ticks << ',' << peaks.tracking << ',' << peaks.slip << ',' << peaks.normal << '\n';
}
} // namespace

int main() try {
    std::cout << "compact,drive,species,prop,motion,grip_kg,ticks,tracking_m,slip_m_s,vertical_N\n";
    for (bool bare : {false, true}) for (int mode : {0, 1, 2}) for (int s = 0; s < 6; ++s) {
        for (bool prop : {false, true}) for (auto movement : {Movement::walk, Movement::jump, Movement::leap}) {
            exercise(bare, mode, s, prop, movement, .05);
        }
    }
    // Keep the original 100 g grip covered alongside the 50 g matrix.
    exercise(true, 0, 0, true, Movement::leap, .10);
    return 0;
} catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
}
