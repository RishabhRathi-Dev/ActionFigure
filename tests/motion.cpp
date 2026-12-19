#include <af/ik.hpp>
#include <af/motion.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <string_view>

namespace {
using namespace af;

struct Scenario {
    std::string_view name;
    Species species;
    int feet;
    Prop prop;
    std::string_view grip;
};

constexpr Scenario scenarios[] = {
    {"Human", Species::human, 2, Prop::sword, "Right hand"},
    {"Dinosaur", Species::dinosaur, 2, Prop::stone, "Right hand"},
    {"Crocodile", Species::crocodile, 4, Prop::fish, "Jaw"},
    {"Cheetah", Species::cheetah, 4, Prop::fish, "Jaw"},
    {"Giraffe", Species::giraffe, 4, Prop::grass, "Jaw"},
    {"Elephant", Species::elephant, 4, Prop::tree, "Trunk tip"},
};

constexpr double tolerance = 1e-7; // metres, before export or display interpolation
constexpr int intervals = 240;

// Keep checks active in optimized and sanitizer builds.
void check(bool condition, std::string_view message, std::string_view joint = {}) {
    if (!condition) {
        throw std::runtime_error(std::string(message) + (joint.empty() ? "" : " at " + std::string(joint)));
    }
}

double distance(Vec3 a, Vec3 b) {
    return std::hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

Pose readPose(Controls controls) {
    Pose pose;
    check(sample(controls, pose), "Valid sample rejected");
    check(pose.count > 0 && pose.count <= pose.joints.size(), "Invalid joint count");
    return pose;
}

void checkEqual(const Pose& a, const Pose& b) {
    check(a.count == b.count && a.travel == b.travel && a.duration == b.duration, "Clip changed");
    check(a.prop.kind == b.prop.kind && a.prop.joint == b.prop.joint && a.prop.length == b.prop.length &&
              distance(a.prop.axis, b.prop.axis) == 0,
          "Attachment changed");
    for (std::size_t i = 0; i < a.count; ++i) {
        const auto& x = a.joints.at(i);
        const auto& y = b.joints.at(i);
        check(x.name == y.name && x.parent == y.parent && x.radius == y.radius && x.foot == y.foot &&
                  x.planted == y.planted && distance(x.position, y.position) == 0,
              "Joint changed", x.name);
    }
}

void checkRejection() {
    const auto original = readPose({.species = Species::elephant, .phase = 0.37, .acting = true});
    auto reject = [&](Controls input) {
        auto out = original;
        check(!valid(input) && !sample(input, out), "Accepted invalid request");
        checkEqual(original, out);
    };
    reject({.species = static_cast<Species>(255)});
    reject({.phase = -0.01});
    reject({.phase = 1.01});
    reject({.stride = 0.49});
    reject({.stride = 1.21});
    reject({.lift = 0.49});
    reject({.lift = 1.51});
    reject({.action = -0.01});
    reject({.action = 1.01});
    constexpr double inf = std::numeric_limits<double>::infinity();
    for (const auto field : {&Controls::phase, &Controls::stride, &Controls::lift, &Controls::action}) {
        for (const double value : {std::nan(""), inf, -inf}) {
            Controls input;
            input.*field = value;
            reject(input);
        }
    }
}

void checkIK() {
    // Off-origin, unequal links and a pole with a component along the reach axis.
    const Vec3 root{3, -2, 1};
    const Vec3 target{3, 2, 1};
    Vec3 elbow;
    check(solveTwoLink(root, target, {0, 1, -1}, 3, 5, elbow), "Reachable target rejected");
    check(distance(elbow, {3, -2, -2}) < tolerance, "Incorrect bend direction");
    check(solveTwoLink(root, target, {0, 0, 1}, 3, 5, elbow) && distance(elbow, {3, -2, 4}) < tolerance,
          "Reversing the pole did not reverse the bend");
    check(solveTwoLink(root, target, {0, 0, 1}, 2, 2, elbow) && distance(elbow, {3, 0, 1}) < tolerance,
          "Straight reach failed");
    auto reject = [&](Vec3 end, Vec3 pole, double upper, double lower) {
        const Vec3 saved = elbow;
        check(!solveTwoLink(root, end, pole, upper, lower, elbow), "Invalid solve accepted");
        check(distance(elbow, saved) == 0, "Failed IK changed prior result");
    };
    reject(root, {0, 0, 1}, 1, 1);
    reject(target, {0, 1, 0}, 3, 5);
    reject(target, {0, 0, 1}, 1, 1);
    reject(target, {0, 0, 1}, 1, 6);
    reject(target, {0, 0, 1}, 4, 0);
    reject(target, {0, 0, 1}, std::numeric_limits<double>::infinity(), 5);
    reject({3, std::nan(""), 1}, {0, 0, 1}, 3, 5);
}

void checkRig(const Scenario& scene, const Pose& rig) {
    check(std::isfinite(rig.duration) && rig.duration > 0 && std::isfinite(rig.travel) && rig.travel > 0,
          "Invalid duration or distance");
    int feet = 0;
    for (std::size_t i = 0; i < rig.count; ++i) {
        const auto& j = rig.joints[i];
        check(!j.name.empty(), "Missing joint name");
        for (std::size_t k = 0; k < i; ++k) {
            check(j.name != rig.joints[k].name, "Duplicate joint name", j.name);
        }
        check(i == 0 ? j.parent == -1 : j.parent >= 0 && static_cast<std::size_t>(j.parent) < i,
              "Invalid parent", j.name);
        check(std::isfinite(j.radius) && j.radius >= 0, "Invalid radius", j.name);
        feet += j.foot;
    }
    check(feet == scene.feet, "Wrong number of feet");
}

double boneLength(const Pose& pose, std::size_t child) {
    const auto& j = pose.joints.at(child);
    return distance(j.position, pose.joints.at(static_cast<std::size_t>(j.parent)).position);
}

struct Foot {
    int landings{};
    int stance{};
    double clearance{};
    double slip{};
};

void checkFrame(const Pose& rig, const Pose& last, const Pose& pose,
                std::array<Foot, max_joints>& feet, int minimumSupport) {
    check(pose.count == rig.count && pose.duration == rig.duration && pose.travel == rig.travel,
          "Clip metadata varies over time");
    int planted = 0;
    int touchdowns = 0;
    for (std::size_t i = 0; i < pose.count; ++i) {
        const auto& baseline = rig.joints[i];
        const auto& prev = last.joints[i];
        const auto& j = pose.joints[i];
        check(j.parent == baseline.parent && j.name == baseline.name && j.radius == baseline.radius &&
                  j.foot == baseline.foot,
              "Topology changed", baseline.name);
        check(std::isfinite(j.position.x) && std::isfinite(j.position.y) && std::isfinite(j.position.z),
              "Nonfinite joint", j.name);
        check(j.position.z >= -tolerance, "Below ground", j.name);
        check(distance(prev.position, j.position) < 0.10, "Position jump over 10 cm in 1/240 cycle", j.name);
        if (i > 0) {
            const auto restLength = boneLength(rig, i);
            check(restLength > tolerance && std::abs(boneLength(pose, i) - restLength) < tolerance,
                  "Collapsed or stretched bone", j.name);
        }
        if (!j.foot) {
            check(!j.planted, "Non-foot marked as planted", j.name);
            continue;
        }
        auto& foot = feet[i];
        foot.clearance = std::max(foot.clearance, j.position.z);
        if (j.planted) {
            ++planted;
            ++foot.stance;
            check(std::abs(j.position.z) < tolerance, "Floating support", j.name);
            if (prev.planted) {
                // Undo the treadmill frame. Sum path lengths so opposing errors cannot cancel.
                Vec3 world = j.position;
                world.x += pose.travel / intervals;
                foot.slip += distance(world, prev.position);
            } else {
                ++touchdowns;
                ++foot.landings;
            }
        }
    }
    check(planted >= minimumSupport, "Insufficient support during walk");
    check(touchdowns <= 1, "Simultaneous footfalls during walk");
}

Vec3 checkProp(const Scenario& scene, const Pose& pose, int gripIndex, double length) {
    const auto& prop = pose.prop;
    check(prop.kind == scene.prop && prop.joint == gripIndex && gripIndex >= 0 &&
              static_cast<std::size_t>(gripIndex) < pose.count,
          "Missing or detached prop");
    const auto& joint = pose.joints.at(static_cast<std::size_t>(gripIndex));
    check(joint.name == scene.grip && !joint.foot, "Wrong grip", joint.name);
    check(std::isfinite(length) && length > 0 && prop.length == length &&
              std::abs(distance({}, prop.axis) - 1) < tolerance,
          "Invalid prop length or axis");
    return joint.position;
}

struct Metrics {
    double clearance{};
    double slip{};
    double travel{};
    double gesture{};
};

Metrics checkCycle(const Scenario& scene, Controls controls) try {
    const auto start = readPose(controls);
    checkRig(scene, start);
    auto previous = start;
    std::array<Foot, max_joints> feet{};
    Metrics metrics{.travel = start.travel};
    double low = 0;
    double high = 0;
    for (int i = 1; i <= intervals; ++i) {
        controls.phase = static_cast<double>(i) / intervals;
        const auto pose = readPose(controls);
        checkFrame(start, previous, pose, feet, scene.feet / 2);
        if (controls.acting) {
            const auto& prop = start.prop;
            const Vec3 grip = checkProp(scene, pose, prop.joint, prop.length);
            check(distance(previous.prop.axis, pose.prop.axis) < 0.25, "Prop orientation jump");
            Controls neutral = controls;
            neutral.action = 0;
            const Vec3 carry = checkProp(scene, readPose(neutral), prop.joint, prop.length);
            // Compare against a plain carry at the same stride phase to exclude gait motion.
            const double delta = scene.species == Species::crocodile ? grip.y - carry.y : grip.z - carry.z;
            low = i == 1 ? delta : std::min(low, delta);
            high = i == 1 ? delta : std::max(high, delta);
        } else {
            check(pose.prop.kind == Prop::none && pose.prop.joint == -1, "Unexpected prop during walk");
        }
        previous = pose;
    }
    checkEqual(start, previous); // includes the seam and each contact flag
    for (std::size_t i = 0; i < start.count; ++i) {
        if (!start.joints[i].foot) {
            continue;
        }
        const auto& f = feet[i];
        const auto name = start.joints[i].name;
        check(f.landings == 1 && f.stance >= intervals / 2 && f.stance < intervals, "Invalid gait", name);
        check(f.clearance > 0.01, "Foot did not lift", name);
        check(f.slip < tolerance, "Planted foot slipped", name);
        metrics.clearance = std::max(metrics.clearance, f.clearance);
        metrics.slip = std::max(metrics.slip, f.slip);
    }
    metrics.gesture = high - low;
    if (controls.acting && controls.action == 1) {
        check(metrics.gesture > 0.025, "No distinct prop gesture");
    }
    return metrics;
} catch (const std::runtime_error&) {
    std::cerr << (controls.acting ? "Action" : "Walk") << " at phase " << controls.phase
              << ", stride " << controls.stride << ", lift " << controls.lift << ", strength " << controls.action
              << '\n';
    throw;
}

void exercise(const Scenario& scene) {
    const auto walk = checkCycle(scene, {.species = scene.species});
    const auto action = checkCycle(scene, {.species = scene.species, .acting = true});
    std::cout << scene.name << " walk + action, travel " << walk.travel << " m, max slip "
              << std::max(walk.slip, action.slip) << " m, grip excursion vs carry " << action.gesture << " m\n";
    for (const double stride : {0.5, 1.2}) {
        for (const double lift : {0.5, 1.5}) {
            const auto edge = checkCycle(scene, {scene.species, 0, stride, lift, 1, true});
            check(stride < 1 ? edge.travel < action.travel : edge.travel > action.travel,
                  "Stride control did not affect travel");
            check(lift < 1 ? edge.clearance < action.clearance : edge.clearance > action.clearance,
                  "Lift control did not affect clearance");
        }
    }
}
} // namespace

int main() {
    std::string_view current = "Input and IK";
    try {
        checkIK();
        checkRejection();
        for (const auto& scene : scenarios) {
            current = scene.name;
            exercise(scene);
        }
    } catch (const std::exception& error) {
        std::cerr << current << " failed: " << error.what() << '\n';
        return 1;
    }
    return 0;
}
