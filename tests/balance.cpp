#include <af/balance.hpp>
#include <af/motion.hpp>
#include "locomotion.hpp"
#include <af/body_session.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <numbers>
#include <stdexcept>
#include <string_view>
#include <vector>

namespace {
using namespace af;

struct Rig {
    Species species;
    std::string_view label;
    int pads;
};

constexpr Rig rigs[]{
    {Species::human, "Human", 2},
    {Species::dinosaur, "Dinosaur", 2},
    {Species::crocodile, "Crocodile", 4},
    {Species::cheetah, "Cheetah", 4},
    {Species::giraffe, "Giraffe", 4},
    {Species::elephant, "Elephant", 4},
};

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

Pose reference(const Take& take, int frame, int total = steps) {
    const double phase = static_cast<double>(frame) / total;
    Pose pose;
    require(take.evaluate(phase, pose), "invalid authored sample");
    for (std::size_t i = 0; i < pose.count; ++i) pose.joints.at(i).position.x += pose.travel * phase;
    return pose;
}

std::size_t indexOf(const Pose& pose, std::string_view name) {
    for (std::size_t i = 0; i < pose.count; ++i) {
        if (pose.joints.at(i).name == name) return i;
    }
    throw std::runtime_error("missing anatomical axis");
}

double deviation(Vec3 actual, Vec3 expected) {
    require(length(actual) > 1e-6 && length(expected) > 1e-6, "collapsed anatomical axis");
    const auto cosine = dot(normalized(actual), normalized(expected));
    return std::acos(std::clamp(cosine, -1., 1.)) * 180 / std::numbers::pi;
}

struct Pad {
    int loaded{};
    double clearance{}, path{};
};

struct Metrics {
    double peakCom{}, rmsCom{}, peakPoint{}, angle{}, slip{}, travelError{};
    int supported{};
    std::array<Pad, max_joints> pads{};
};

// Compare against the original authored world motion, independently of any
// balancing adjustments to the simulation's internal tracking reference.
Metrics measure(const PhysicsClip& clip, const Take& take, const BodyModel& model) {
    const auto start = reference(take, 0);
    const auto chest = indexOf(start, "Chest");
    const auto left = indexOf(start, "Left hip");
    const auto right = indexOf(start, "Right hip");
    Metrics metrics;
    double squares = 0;
    for (int t = 0; t <= steps; ++t) {
        const auto& f = clip.frames.at(t);
        const auto& pose = f.pose;
        require(finite(f.com) && finite(f.groundForce) && f.groundForce.z >= 0, "invalid physical frame");
        require(f.assistForce == 0, "guide impulse in unassisted trial");
        require(pose.count == start.count && pose.prop.kind == start.prop.kind &&
                pose.prop.joint == start.prop.joint, "rig or grip changed");
        const auto target = reference(take, t);
        PointVectors wanted{}, actual{};
        require(bodyTargets(model, target, wanted), "reference particle layout changed");
        int supporting = 0;
        for (std::size_t i = 0; i < pose.count; ++i) {
            const auto& j = pose.joints[i];
            require(j.name == start.joints[i].name && j.foot == model.points[i].foot &&
                    j.parent == model.points[i].parent, "changed joint binding");
            actual[i] = j.position;
            if (j.foot) metrics.pads[i].clearance = std::max(metrics.pads[i].clearance, j.position.z);
            if (!j.planted) continue;
            require(j.foot && std::abs(j.position.z) <= 1e-6, "unphysical pad contact");
            ++supporting;
            auto& pad = metrics.pads[i];
            ++pad.loaded;
            if (t > 0) {
                const auto& prior = clip.frames.at(t - 1).pose.joints[i];
                if (prior.planted) {
                    const Vec3 shift = j.position - prior.position;
                    pad.path += std::hypot(shift.x, shift.y);
                    metrics.slip = std::max(metrics.slip, pad.path);
                }
            }
        }
        require(f.contacts == supporting, "reported and visible contact disagree");
        if (t && supporting > 0) {
            require(f.groundForce.z > 0, "loaded pad without ground reaction");
            ++metrics.supported;
        }
        if (pose.prop.kind != Prop::none) {
            const auto& prop = pose.prop;
            require(std::abs(length(prop.axis) - 1) < 1e-8, "invalid load axis");
            actual.at(pose.count) = actual.at(prop.joint) + .5 * prop.length * prop.axis;
        }
        Vec3 com{}, referenceCom{};
        for (std::size_t i = 0; i < model.count; ++i) {
            const auto& point = model.points.at(i);
            require(finite(actual[i]) && actual[i].z >= -1e-6, "non-finite or penetrating particle");
            if (i > 0) {
                const double span = length(actual[i] - actual.at(point.parent));
                require(std::abs(span - point.rest) <= 1e-6, "link stretch");
            }
            com = com + point.mass * actual[i];
            referenceCom = referenceCom + point.mass * wanted[i];
            metrics.peakPoint = std::max(metrics.peakPoint, length(actual[i] - wanted[i]));
        }
        require(length(com / model.totalMass - f.com) < 1e-7, "inconsistent mass distribution");
        const double comError = length(com - referenceCom) / model.totalMass;
        metrics.peakCom = std::max(metrics.peakCom, comError);
        squares += (t == 0 || t == steps ? .5 : 1.) * comError * comError;
        metrics.angle = std::max({metrics.angle,
            deviation(actual[chest] - actual[0], wanted[chest] - wanted[0]),
            deviation(actual[left] - actual[right], wanted[left] - wanted[right])});
    }
    metrics.rmsCom = std::sqrt(squares / steps);
    const auto root = [](const PhysicsFrame& f) { return f.pose.joints[0].position; };
    const auto delta = root(clip.frames.back()) - root(clip.frames.front());
    metrics.travelError = length(delta - Vec3{start.travel, 0, 0}) / start.travel;
    return metrics;
}

// Use the preview's selected time grid and audit every integration interval,
// including contacts that occur between the exported poses. Symplectic Euler
// drifts positions along the final velocity, so impulses act at the old sites.
void auditStep(const BodySession& body, const BodyState& old, const PhysicsSettings& settings) {
    const auto& next = body.state();
    const auto& r = body.report();
    const auto& model = body.model();
    const auto& w = r.work;
    const double dt = body.dt();
    const Vec3 g{0, 0, -settings.gravity};
    Vec3 momentum{}, angular{}, floor{};
    double kinetic = 0, potential = 0, contactWork = 0, gravityWork = 0;
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto& node = model.points[i];
        const auto p = old.position[i], q = next.position[i];
        const auto u = old.velocity[i], v = next.velocity[i];
        const auto j = r.contact[i];
        const auto external = node.mass * dt * g + j;
        require(length(r.assist[i]) == 0, "hidden assistance between export samples");
        require(length(q - p - dt * v) < 1e-9, "post-step position adjustment");
        require(q.z >= -1e-6 && j.z >= 0 && (j.z <= 1e-9 || q.z <= 1e-6), "unilateral contact failure");
        require(std::hypot(j.x, j.y) <= settings.friction * j.z + 1e-9, "friction cone failure");
        const double frictionLoss = settings.friction * j.z * std::hypot(v.x, v.y);
        require(std::abs(j.x * v.x + j.y * v.y + frictionLoss) <= 1e-6 * (1 + j.z),
                "sliding friction violates maximum dissipation");
        floor = floor + j;
        momentum = momentum + node.mass * (v - u) - external;
        angular = angular + node.mass * (cross(q, v) - cross(p, u)) - cross(p, external);
        kinetic += .5 * node.mass * dot(u + v, v - u);
        potential -= node.mass * dot(g, q - p);
        contactWork += .5 * dot(j, u + v);
        gravityWork += .5 * dt * node.mass * dot(g, u + v);
    }
    const double mass = model.totalMass;
    require(length(momentum) <= 1e-8 * mass, "linear momentum mismatch");
    require(length(angular) <= 1e-7 * mass, "angular momentum mismatch");
    require(length(floor / dt - r.groundForce) < 1e-6, "floor ledger mismatch");
    require(w.guide == 0 && w.push == 0 && (settings.muscleOnly || w.muscle == 0), "unrequested external or muscle work");
    const double tolerance = 1e-8 * mass;
    require(std::abs(kinetic - w.kinetic) <= tolerance && std::abs(potential - w.potential) <= tolerance &&
            std::abs(contactWork - w.floor) <= tolerance &&
            std::abs(gravityWork + potential - w.integration) <= tolerance, "reported work mismatch");
    require(std::abs(kinetic - gravityWork - contactWork - w.motors - w.muscle - w.rods) <= tolerance,
            "unexplained energy transfer");
}

void auditIntegration(const PhysicsClip& clip, const BodyModel& model, const Take& take,
                      const PhysicsSettings& settings) {
    require(clip.ticks > 0 && clip.ticks % steps == 0, "invalid replay time grid");
    const double dt = clip.duration / clip.ticks;
    std::vector<Pose> samples;
    samples.reserve(clip.ticks + 1);
    for (int i = 0; i <= clip.ticks; ++i) samples.push_back(reference(take, i, clip.ticks));
    require(balanceWalk(model, dt, settings.gravity, samples), "could not reproduce planner");
    BodySession body;
    require(body.begin(model.species, samples[0], samples[1], settings, dt, nullptr, &samples.at(clip.ticks - 1)),
            "replay start failed");
    const int stride = clip.ticks / steps;
    for (int t = 1; t <= clip.ticks; ++t) {
        const auto old = body.state();
        require(body.advance(t, samples.at(t)), "replay step failed");
        if (settings.muscleOnly) audit::locomotion(body, old, settings);
        auditStep(body, old, settings);
        if (t % stride == 0) {
            const auto& frame = clip.frames.at(t / stride);
            for (std::size_t i = 0; i < frame.pose.count; ++i) {
                require(length(body.state().position[i] - frame.pose.joints[i].position) <= 1e-8,
                        "preview altered simulated positions");
            }
        }
    }
    if (!settings.muscleOnly) return;

    // Continue from the previous accepted state, including muscle memory.
    // Resetting the session each loop can hide unstable gaits.
    for (int cycle = 1; cycle < 5; ++cycle) {
        for (int t = 1; t <= clip.ticks; ++t) {
            auto goal = samples.at(t);
            for (std::size_t i = 0; i < goal.count; ++i)
                goal.joints[i].position.x += cycle * clip.travel;
            const auto old = body.state();
            require(body.advance(cycle * clip.ticks + t, goal), "continuous walk failed");
            audit::locomotion(body, old, settings);
            auditStep(body, old, settings);
            require(body.report().trackingError < .05 * model.height, "unstable repeated gait");
        }
    }
}

// At the vertical the heading flips by pi. A tiny edit must still produce
// a tiny change in the levelled target, including on the closing cycle.
Vec3 uprightToe(const Controls& controls, double offset) {
    const auto pitch = walkToeElevation * 180 / std::numbers::pi - 90 + offset;
    const std::array keys{Key{7, 74, {}}, Key{7, 88, {0, pitch, 0}}, Key{7, 99, {}}};
    Take take;
    require(take.replace(controls, keys), "vertical keys");
    std::vector<Pose> poses;
    constexpr int ticks = steps * 4;
    for (int i = 0; i <= ticks; ++i) poses.push_back(reference(take, i, ticks));
    BodyModel model;
    require(compileBody(controls.species, poses.front(), 1, model) &&
            balanceWalk(model, poses.front().duration / ticks, 9.81, poses), "vertical toe plan");
    const auto& joints = poses.at(88 * 4).joints;
    return normalized(joints[7].position - joints[6].position);
}

void toeKeys(const Rig& rig, bool loaded, bool muscleOnly) {
    const Controls controls{.species = rig.species, .acting = loaded};
    const PhysicsSettings settings{.assisted = false, .muscleOnly = muscleOnly};
    if (!muscleOnly) {
        for (const double offset : {-1e-6, 0., 1e-6})
            require(length(uprightToe(controls, offset) - Vec3{0, 0, 1}) < 2e-8, "vertical toe flipped");
    }
    const std::array turn{Key{7, 0, {0, 0, 12}}};
    const std::array lift{Key{7, 74, {}}, Key{7, 88, {0, -10, 0}}, Key{7, 99, {}}};
    PhysicsClip clip;
    for (const auto keys : {std::span<const Key>(turn), std::span<const Key>(lift)}) {
        require(simulate(controls, settings, clip, keys), "toe trial failed");
        const bool yaw = keys.size() == 1;
        const int step = yaw ? 0 : 88;
        const auto& joints = clip.frames[step].pose.joints;
        const auto unit = normalized(joints[7].position - joints[6].position);
        const auto angle = (yaw ? std::atan2(unit.y, unit.x) : std::asin(unit.z)) * 180 / std::numbers::pi;
        require(std::abs(angle - (yaw ? 12 : 10)) < (yaw ? 1e-7 : 2.), "ignored toe direction");
        for (std::size_t i = 1; i < clip.frames.size(); ++i) {
            const auto& frame = clip.frames[i];
            require(frame.contacts > 0 && frame.assistForce == 0 &&
                    (!muscleOnly || frame.motorWork == 0), "toe edit lost free stance");
            require(frame.pose.joints[7].position.z >= -1e-8 && frame.maxStretch < 1.1e-9,
                    "toe penetration or stretch");
        }
    }
    const auto* retained = clip.frames.data();
    const std::array down{Key{7, 0, {0, 4, 0}}};
    require(!simulate(controls, settings, clip, down) && retained == clip.frames.data(),
            "accepted subterranean toe target");
    if (rig.pads == 2) {
        const std::array heelOnly{Key{7, 0, {0, -1, 0}}};
        require(!simulate(controls, settings, clip, heelOnly) && retained == clip.frames.data(),
                "missing one-point support guard");
    }
}

void walk(const Rig& rig, bool loaded, bool muscleOnly) {
    const Controls controls{.species = rig.species, .acting = loaded};
    const PhysicsSettings settings{.assisted = false, .muscleOnly = muscleOnly};
    Take take;
    require(take.replace(controls, {}), "invalid take");
    const auto start = reference(take, 0);
    BodyModel model;
    require(compileBody(rig.species, start, settings.loadScale, model), "invalid rig");
    PhysicsClip clip;
    require(simulate(controls, settings, clip), "unassisted integration rejected");
    require(clip.frames.size() == steps + 1 && clip.duration == start.duration &&
            clip.mass == model.totalMass && clip.travel == start.travel, "changed gait or load");
    auditIntegration(clip, model, take, settings);
    const auto m = measure(clip, take, model);
    std::cout << rig.label << (loaded ? " with prop" : " empty")
              << ", support " << m.supported << '/' << steps
              << ", COM RMS/peak " << m.rmsCom << '/' << m.peakCom << " m"
              << ", peak marker " << m.peakPoint << " m, trunk/hips " << m.angle
              << " deg, slip " << m.slip << " m, stride error " << 100 * m.travelError << "%\n";

    require(m.supported >= .99 * steps, "insufficient grounded walking samples");
    require(m.slip <= .01, "a loaded pad slid more than one centimetre");
    require(m.travelError <= .05, "net travel off by more than five percent of stride");
    require(m.rmsCom <= .05 * model.height && m.peakCom <= .10 * model.height, "COM drift");
    require(m.peakPoint <= .20 * model.height, "excessive drift of a limb, spine, or payload");
    require(m.angle <= 20, "trunk or hip direction lost");
    int feet = 0;
    for (std::size_t i = 0; i < start.count; ++i) {
        if (!start.joints[i].foot) continue;
        ++feet;
        const auto& pad = m.pads[i];
        require(pad.loaded > steps / 4 && pad.loaded < .9 * steps && pad.clearance > .01,
                "each foot must support weight and swing clear of the floor");
    }
    require(feet == rig.pads, "wrong support layout");

    // A kick must have an observable effect without injecting a guide.
    // A recovery can step away from the plan and briefly unload the feet.
    for (double speed : {-.1, .1}) {
        auto disturbed = settings;
        disturbed.push = {0, speed * model.totalMass, 0};
        PhysicsClip kicked;
        require(simulate(controls, disturbed, kicked), "disturbance integration failed");
        const auto response = measure(kicked, take, model);
        require(response.supported >= .95 * steps, "lost support after kick");
        require(response.angle <= 30 && response.peakPoint <= .35 * model.height, "fell after kick");
        require(length(kicked.frames.at(steps/3).com - clip.frames.at(steps/3).com) > .001,
                "kick had no effect");
    }
}
} // namespace

int main(int argc, char** argv) {
    const bool muscleOnly = argc == 2 && std::string_view(argv[1]) == "--muscles";
    int failed = 0;
    for (const auto& rig : rigs) {
        for (const bool loaded : {false, true}) {
            try {
                walk(rig, loaded, muscleOnly);
                toeKeys(rig, loaded, muscleOnly);
            } catch (const std::exception& error) {
                ++failed;
                std::cerr << rig.label << (loaded ? " with prop" : " empty")
                          << " failed (" << error.what() << ")\n";
            }
        }
    }
    return failed ? 1 : 0;
}
