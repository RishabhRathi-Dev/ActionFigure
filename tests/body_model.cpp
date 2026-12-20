#include <af/body.hpp>
#include <af/motion.hpp>

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <type_traits>

namespace {
using namespace af;
using Targets = std::array<Vec3, max_points>;

void check(bool condition, const char* reason) {
    if (!condition) throw std::runtime_error(reason);
}

constexpr double nanValue = std::numeric_limits<double>::quiet_NaN();

struct Case {
    Species species;
    double body, load;
    int pads;
};

void checkClip(const Case& c, bool acting, double scale) {
    Controls controls{.species = c.species, .acting = acting};
    Pose pose;
    BodyModel rig;
    check(sample(controls, pose) && compileBody(c.species, pose, scale, rig), "built-in rig rejected");
    const double load = acting ? c.load * scale : 0;
    check(rig.species == c.species && rig.prop == pose.prop.kind, "wrong binding");
    check(rig.count == pose.count + (acting ? 1 : 0), "wrong point count");
    check(rig.propMass == load && rig.totalMass == c.body + load, "wrong total mass");
    double total = 0;
    int pads = 0;
    for (std::size_t i = 0; i < rig.count; ++i) {
        const auto& point = rig.points.at(i);
        total += point.mass;
        pads += point.foot;
        check(point.mass > 0, "massless point");
        if (i < pose.count) {
            check(point.parent == pose.joints.at(i).parent && point.foot == pose.joints.at(i).foot,
                  "parent or foot binding changed");
        } else {
            check(point.parent == pose.prop.joint && !point.foot && point.mass == load, "invalid grip");
        }
    }
    check(std::abs(total - rig.totalMass) < 1e-9 && pads == c.pads, "incorrect mass budget or pad count");

    // Translate a moving rig, preserving its compiled lengths and loaded COM.
    for (int step = 0; step <= 240; ++step) {
        controls.phase = step / 240.0;
        check(sample(controls, pose), "planner failed");
        for (std::size_t i = 0; i < pose.count; ++i) {
            pose.joints.at(i).position.x += pose.travel * controls.phase;
        }
        Targets points;
        check(bodyTargets(rig, pose, points), "reference rejected");
        Vec3 firstMoment{};
        for (std::size_t i = 0; i < pose.count; ++i) {
            const auto& point = rig.points.at(i);
            const auto target = points.at(i);
            check(length(target - pose.joints.at(i).position) == 0, "world translation lost");
            firstMoment = firstMoment + target * point.mass;
            if (i == 0) {
                check(point.parent == -1 && point.rest == 0, "root is tethered");
            } else {
                check(std::abs(length(target - points.at(point.parent)) - point.rest) < 1e-10,
                      "length drift over cycle");
            }
        }
        if (acting) {
            const Vec3 massPoint = points.at(pose.count);
            const Vec3 grip = points.at(pose.prop.joint);
            const Vec3 expected = grip + pose.prop.axis * (pose.prop.length * .5);
            check(length(expected - massPoint) < 1e-10, "prop centre offset");
            firstMoment = firstMoment + massPoint * load;
        }
        const auto center = firstMoment / rig.totalMass;
        check(finite(center) && center.z > 0 && center.z < rig.height, "unexpected centre of mass");
    }
}

void checkRejection() {
    Pose pose;
    BodyModel rig;
    check(sample({.acting = true}, pose) && compileBody(Species::human, pose, 1, rig), "setup failed");
    const auto original = rig;
    auto rejectPose = [&](Pose bad) {
        check(!compileBody(Species::human, bad, 1, rig), "malformed rig compiled");
        Targets out;
        out.fill({7, 8, 9});
        check(!bodyTargets(original, bad, out), "malformed targets accepted");
        for (const auto p : out) check(p.x == 7 && p.y == 8 && p.z == 9, "partial target write");
    };
    auto bad = pose;
    bad.count = std::numeric_limits<std::size_t>::max();
    rejectPose(bad);
    bad = pose;
    bad.joints[0].parent = 0;
    rejectPose(bad);
    bad = pose;
    bad.joints[1].parent = std::numeric_limits<int>::max();
    rejectPose(bad);
    bad = pose;
    bad.joints[1].name = bad.joints[0].name;
    rejectPose(bad);
    bad = pose;
    bad.joints[1].position = bad.joints[0].position;
    rejectPose(bad);
    bad = pose;
    bad.joints[1].radius = nanValue;
    rejectPose(bad);
    bad = pose;
    bad.joints[0].position.x = nanValue;
    rejectPose(bad);
    bad = pose;
    bad.duration = std::numeric_limits<double>::infinity();
    rejectPose(bad);
    bad = pose;
    bad.travel = -1;
    rejectPose(bad);
    bad = pose;
    bad.joints[1].foot = true;
    rejectPose(bad);
    bad = pose;
    bad.joints[2].planted = true;
    rejectPose(bad);
    bad = pose;
    bad.prop.joint = -2;
    rejectPose(bad);
    bad = pose;
    bad.prop.kind = Prop::fish;
    rejectPose(bad);
    bad = pose;
    bad.prop.axis = {1, 1, 0};
    rejectPose(bad);
    bad = pose;
    bad.prop.length = nanValue;
    rejectPose(bad);
    bad = pose;
    bad.prop.kind = Prop::none;
    rejectPose(bad);

    for (double invalid : {nanValue, .099, 5.01}) {
        check(!compileBody(Species::human, pose, invalid, rig), "invalid load scale");
    }
    for (auto other : {Species::elephant, static_cast<Species>(255)}) {
        check(!compileBody(other, pose, 1, rig), "invalid species");
    }
    check(rig.count == original.count && rig.totalMass == original.totalMass, "partial model write");
    Targets out;
    check(bodyTargets(rig, pose, out), "previous rig corrupted");
    bad = pose;
    bad.joints[2].position.x += .1;
    check(!bodyTargets(rig, bad, out), "rest geometry mismatch");
    bad = pose;
    bad.prop = {};
    check(!bodyTargets(rig, bad, out), "load disappeared");
    rig.points[0].mass = nanValue;
    check(!bodyTargets(rig, pose, out), "nonfinite mass");
    rig = original;
    rig.count = max_points + 1;
    check(!bodyTargets(rig, pose, out), "model capacity exceeded");
    rig = original;
    rig.points.at(rig.count - 1).parent = -1;
    check(!bodyTargets(rig, pose, out), "detached prop");
}

} // namespace

int main() try {
    static_assert(std::is_trivially_copyable_v<BodyModel>);
    constexpr Case cases[]{
        {Species::human, 75, 1.2, 2}, {Species::dinosaur, 330, 5, 2},
        {Species::crocodile, 150, 1.2, 4}, {Species::cheetah, 40, .65, 4},
        {Species::giraffe, 850, .4, 4}, {Species::elephant, 3200, 28, 4},
    };
    for (const auto& c : cases) {
        checkClip(c, false, 1);
        for (double scale : {.1, 1.0, 5.0}) checkClip(c, true, scale);
    }
    checkRejection();
    std::cout << "Six mechanical rigs, 24 moving reference trials and rejection checks passed.\n";
    return 0;
} catch (const std::exception& error) {
    std::cerr << "Body model regression failed: " << error.what() << '\n';
    return 1;
}
