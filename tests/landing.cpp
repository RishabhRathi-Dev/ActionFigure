#include <af/balance.hpp>
#include "locomotion.hpp"
#include <af/body_session.hpp>
#include <af/jump.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <limits>
#include <numbers>
#include <stdexcept>
#include <string_view>
#include <vector>

namespace {
using namespace af;

struct Rig {
    Species species;
    std::string_view label;
    Prop prop;
    std::string_view grip;
    double kg, loadKg, apex, travel;
};

constexpr Rig rigs[]{
    {Species::human, "Human", Prop::sword, "Right hand", 75, 1.2, .18, .62},
    {Species::dinosaur, "Dinosaur", Prop::stone, "Right hand", 330, 5, .18, .77},
    {Species::crocodile, "Crocodile", Prop::fish, "Jaw", 150, 1.2, .045, .20},
    {Species::cheetah, "Cheetah", Prop::fish, "Jaw", 40, .65, .18, .67},
    {Species::giraffe, "Giraffe", Prop::grass, "Jaw", 850, .4, .20, .90},
    {Species::elephant, "Elephant", Prop::tree, "Trunk tip", 3200, 28, .12, .58},
};

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

Vec3 mean(const BodyModel& model, const PointVectors& field) {
    Vec3 sum{};
    for (std::size_t i = 0; i < model.count; ++i) sum = sum + model.points[i].mass * field[i];
    return sum / model.totalMass;
}

void checkFrame(const PhysicsFrame& frame, const BodySession& session, const Pose& first) {
    const auto& pose = frame.pose;
    const auto& state = session.state();
    const auto& report = session.report();
    require(pose.count == first.count && pose.prop.kind == first.prop.kind &&
            pose.prop.joint == first.prop.joint && pose.prop.length == first.prop.length, "rig or grip changed");
    require(length(frame.com - report.com) < 1e-8 && length(frame.groundForce - report.groundForce) < 1e-6 &&
            frame.assistForce == 0 && frame.contacts == report.contacts, "preview and solver reports differ");
    for (std::size_t i = 0; i < pose.count; ++i) {
        const auto& joint = pose.joints[i];
        require(joint.name == first.joints[i].name && joint.parent == first.joints[i].parent &&
                joint.foot == first.joints[i].foot && joint.planted == (joint.foot && report.contact[i].z > 1e-10),
                "incorrect joint or contact binding");
        require(length(joint.position - state.position[i]) <= 1e-8, "preview moved a simulated joint");
    }
    if (pose.prop.kind == Prop::none) return;
    const auto grip = pose.joints.at(pose.prop.joint).position;
    const auto payload = grip + .5 * pose.prop.length * pose.prop.axis;
    require(std::abs(length(pose.prop.axis) - 1) < 1e-8 &&
            length(payload - state.position.at(pose.count)) <= 1e-6, "preview detached payload");
}

struct Metrics {
    double inAir{}, flight{}, gap{}, rise{}, peakForce{}, slip{}, drift{}, travelError{}, headingError{};
    int flights{};
    bool supported{};
    std::array<double, max_points> sliding{};
    Vec3 landed{};
};

// Reconstruct internal impulses without using the controller's ledger. In this
// semi-implicit scheme impulses act at old sites before drifting at final speed.
void auditStep(const BodyModel& model, const BodySession& session, const BodyState& old,
               const PhysicsSettings& settings, Vec3 origin, Metrics& m) {
    const auto& state = session.state();
    const auto& r = session.report();
    const double dt = session.dt();
    const Vec3 gravity{0, 0, -settings.gravity};
    const Vec3 centre = mean(model, old.position);
    Vec3 impulse{}, torqueImpulse{}, ground{};
    double internalWork{}, floorWork{};
    double gap = std::numeric_limits<double>::infinity();
    int pads{};
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto& point = model.points[i];
        const auto p = old.position[i], q = state.position[i];
        const auto u = old.velocity[i], v = state.velocity[i];
        const auto j = r.contact[i];
        require(length(r.assist[i]) == 0 && length(q - p - dt * v) <= 1e-9, "guide or position reset");
        if (i > 0) {
            const double span = length(q - state.position.at(point.parent));
            require(std::abs(span - point.rest) <= 1e-6, "rod stretch");
        }
        require(q.z >= -1e-6 && j.z >= 0 && (j.z <= 1e-9 || q.z <= 1e-6), "unilateral contact failure");
        const double speed = std::hypot(v.x, v.y);
        const double friction = settings.friction * j.z;
        require(std::hypot(j.x, j.y) <= friction + 1e-9 &&
                std::abs(j.x * v.x + j.y * v.y + friction * speed) <= 1e-6 * (1 + j.z),
                "invalid sliding friction");
        const bool sole = point.foot || (i > 0 && model.points[i-1].foot);
        if (sole) gap = std::min(gap, q.z);
        if (j.z > 1e-10) {
            require(sole, "body or payload struck floor");
            if (point.foot) ++pads;
            m.sliding[i] += speed * dt;
            m.slip = std::max(m.slip, m.sliding[i]);
        }
        const auto internal = point.mass * (v - u - dt * gravity) - j;
        impulse = impulse + internal;
        torqueImpulse = torqueImpulse + cross(p - centre, internal);
        internalWork += .5 * dot(u + v, internal);
        floorWork += .5 * dot(u + v, j);
        ground = ground + j;
    }
    const double tolerance = model.totalMass * 1e-8;
    require(length(impulse) <= tolerance && length(torqueImpulse) <= 10 * tolerance, "momentum mismatch");
    require(length(ground / dt - r.groundForce) <= 1e-6 && r.contacts == pads &&
            length(mean(model, state.position) - r.com) <= 1e-8, "incorrect mass or contact report");
    const auto& w = r.work;
    require(w.guide == 0 && w.push == 0 && (settings.muscleOnly || w.muscle == 0) && std::abs(w.residual()) <= tolerance &&
            std::abs(floorWork - w.floor) <= tolerance &&
            std::abs(internalWork - w.motors - w.muscle - w.rods) <= tolerance, "unexplained energy transfer");
    m.peakForce = std::max(m.peakForce, r.groundForce.z / (model.totalMass * settings.gravity));
    if (ground.z == 0) {
        require(m.supported, "launched before loading soles");
        const auto acceleration = (mean(model, state.velocity) - mean(model, old.velocity)) / dt;
        require(length(acceleration - gravity) <= 1e-5, "non-ballistic COM in flight");
        m.inAir += dt;
        m.flight = std::max(m.flight, m.inAir);
        m.gap = std::max(m.gap, gap);
        m.rise = std::max(m.rise, r.com.z - origin.z);
    } else {
        if (pads) m.supported = true;
        if (m.inAir >= .08) ++m.flights;
        m.inAir = 0;
    }
}

std::size_t find(const Pose& pose, std::string_view label) {
    for (std::size_t i = 0; i < pose.count; ++i) if (pose.joints[i].name == label) return i;
    throw std::runtime_error("missing anatomical axis");
}

void checkHold(const BodySession& session, const Pose& goal, Vec3 origin, Metrics& m) {
    const auto& r = session.report();
    const auto& p = session.state().position;
    require(r.contacts > 0, "lost loaded pad support after landing");
    m.drift = std::max(m.drift, length(r.com - m.landed));
    const auto error = r.com - origin - Vec3{goal.travel, 0, 0};
    m.travelError = std::max(m.travelError, std::hypot(error.x, error.y));
    require(std::abs(error.z) <= .05 * session.model().height, "standing height not recovered");
    for (const auto axis : {"Left hip", "Chest"}) {
        const auto i = find(goal, axis);
        const auto expected = goal.joints[i].position - goal.joints[0].position;
        const auto actual = p[i] - p[0];
        require(dot(normalized(expected), normalized(actual)) >= std::cos(std::numbers::pi / 12),
                "hip or trunk tilted more than 15 degrees");
        if (goal.joints[i].name == "Left hip") {
            const auto yaw = std::atan2(cross(expected, actual).z, expected.x * actual.x + expected.y * actual.y);
            m.headingError = std::max(m.headingError, std::abs(yaw) * 180 / std::numbers::pi);
        }
    }
}

void trial(const Rig& rig, Movement movement, bool loaded, int rate, bool muscleOnly) {
    Controls c{.species = rig.species, .acting = loaded};
    PhysicsSettings settings{.assisted = false, .movement = movement, .muscleOnly = muscleOnly};
    Pose first;
    BodyModel model;
    require(jumpTarget(c, settings, first) && compileBody(rig.species, first, settings.loadScale, model),
            "invalid starting pose");
    require(first.travel == (movement == Movement::jump ? 0 : rig.travel) &&
            first.prop.kind == (loaded ? rig.prop : Prop::none) && model.propMass == (loaded ? rig.loadKg : 0) &&
            model.totalMass == rig.kg + model.propMass, "wrong goal or mass");
    if (loaded) require(first.joints.at(first.prop.joint).name == rig.grip, "incorrect grip");

    const int stride = static_cast<int>(std::ceil(first.duration * 240 / steps)) * rate;
    const int ticks = steps * stride;
    const double dt = first.duration / ticks;
    PhysicsClip clip;
    if (rate == 1) {
        require(simulate(c, settings, clip), "preview failed");
        require(clip.frames.size() == steps + 1 && clip.ticks == ticks && clip.duration == first.duration &&
                clip.travel == first.travel && clip.mass == model.totalMass && clip.propMass == model.propMass,
                "preview changed the grid, motion or load");
    }
    require(launchPlan(c, first, settings), "invalid launch plan");
    std::vector<Pose> poses(ticks + 1);
    for (int t = 0; t <= ticks; ++t) {
        c.phase = static_cast<double>(t) / ticks;
        require(jumpTarget(c, settings, poses[t]), "invalid authored pose");
    }
    if (rig.species == Species::crocodile && movement == Movement::jump && !loaded && rate == 1) {
        auto bad = poses;
        const auto i = find(bad.back(), "Left foot");
        auto& toe = bad.back().joints.at(i+1);
        toe.position = bad.back().joints.at(i).position + Vec3{0,0,model.points.at(i+1).rest};
        PointVectors points{};
        require(bodyTargets(model, bad.back(), points), "vertical toe test malformed");
        require(!balanceJump(model, dt, settings.gravity, bad), "undefined sole heading accepted");
        require(length(bad.front().joints.at(i+1).position-poses.front().joints.at(i+1).position) == 0,
                "bad sole changed earlier frame");
        for (double invalid : {0., dt*1.5, std::numeric_limits<double>::quiet_NaN()})
            require(!balanceJump(model, invalid, settings.gravity, poses), "invalid interval accepted");
        require(!balanceJump(model, dt, 0, poses) && !balanceJump(model, dt, settings.gravity, {}),
                "invalid planning input accepted");
    }
    const auto goal = poses.back();
    require(balanceJump(model, dt, settings.gravity, poses), "balance plan rejected");
    BodySession body;
    require(body.begin(rig.species, poses[0], poses[1], settings, dt), "could not start replay");
    const auto origin = mean(model, body.state().position);
    require(length(mean(model, body.state().velocity)) < .05, "initial launch velocity injected");
    if (rate == 1) checkFrame(clip.frames.front(), body, first);
    Metrics m;
    // Continue the same live session through a half-second standing hold.
    const auto end = ticks + static_cast<int>(std::ceil(.5 / dt));
    for (int t = 1; t <= end; ++t) {
        const auto old = body.state();
        require(body.advance(t, poses.at(std::min(t, ticks))), "integration rejected");
        if (settings.muscleOnly) audit::locomotion(body, old, settings);
        auditStep(model, body, old, settings, origin, m);
        if (rate == 1 && t <= ticks && t % stride == 0) checkFrame(clip.frames.at(t / stride), body, first);
        if (t == ticks) m.landed = body.report().com;
        if (t >= ticks) checkHold(body, goal, origin, m);
    }
    const double speed = length(mean(model, body.state().velocity));
    std::cout << ", flight " << m.flight << " s, clearance " << m.gap << " m, rise " << m.rise
              << " m, peak vertical force " << m.peakForce << " BW, slip " << m.slip
              << " m, travel error " << m.travelError << " m, heading error " << m.headingError
              << " deg, hold drift " << m.drift << " m, final speed " << speed << " m/s\n";
    require(m.flights == 1 && m.gap > .03 && m.rise > .03, "expected a single clear flight");
    require(std::abs(m.rise - rig.apex) <= .25 * rig.apex, "missed authored apex");
    require(m.travelError <= .001 && m.headingError <= .1, "missed landing position or direction");
    require(m.drift <= .001 && speed < .001, "failed to settle");
    require(m.peakForce <= 5 && m.slip <= .001, "excessive load or sole slip");
}
} // namespace

int main(int argc, char** argv) {
    const bool muscleOnly = argc == 2 && std::string_view(argv[1]) == "--muscles";
    int failed{};
    for (int rate : {1, 2}) for (const auto& rig : rigs) {
        for (auto movement : {Movement::jump, Movement::leap}) for (bool loaded : {false, true}) {
            std::cout << rig.label << (movement == Movement::jump ? " jump" : " leap")
                      << (loaded ? " loaded" : " empty") << " at " << rate << 'x';
            try {
                trial(rig, movement, loaded, rate, muscleOnly);
            } catch (const std::exception& error) {
                ++failed;
                std::cout << " failed (" << error.what() << ")\n";
            }
        }
    }
    return failed ? 1 : 0;
}
