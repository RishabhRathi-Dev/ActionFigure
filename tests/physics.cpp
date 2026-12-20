#include <af/body.hpp>
#include <af/body_session.hpp>
#include <af/dynamics.hpp>
#include <af/motion.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace {
using namespace af;

struct Case {
    Species species;
    std::string_view name;
    Prop prop;
    std::string_view grip;
    int feet;
};

constexpr Case cases[]{
    {Species::human, "Human", Prop::sword, "Right hand", 2},
    {Species::dinosaur, "Dinosaur", Prop::stone, "Right hand", 2},
    {Species::crocodile, "Crocodile", Prop::fish, "Jaw", 4},
    {Species::cheetah, "Cheetah", Prop::fish, "Jaw", 4},
    {Species::giraffe, "Giraffe", Prop::grass, "Jaw", 4},
    {Species::elephant, "Elephant", Prop::tree, "Trunk tip", 4},
};

void require(bool ok, std::string_view message) {
    if (!ok) throw std::runtime_error(std::string(message));
}

void limit(double value, double bound, std::string_view label) {
    if (!(std::abs(value) <= bound)) {
        std::cerr << label << " measured " << value << ", bound " << bound << '\n';
        throw std::runtime_error(std::string(label));
    }
}

double norm(Vec3 v) { return std::hypot(v.x, v.y, v.z); }

// Always advance in an inertial frame. A repeating treadmill pose would
// manufacture backwards displacement during stance at each cycle boundary.
Pose world(Controls request, double cycle) {
    request.phase = cycle - std::floor(cycle);
    Pose target;
    require(sample(request, target), "planner rejected a valid sample");
    for (std::size_t i = 0; i < target.count; ++i) {
        target.joints.at(i).position.x += target.travel * cycle;
    }
    return target;
}

// Independent mass and impulse accounting, in SI units. A tracking aid
// is an external force. It may never be hidden in the floor reaction.
Vec3 average(const BodyModel& model, const PointVectors& values) {
    Vec3 total{};
    for (std::size_t i = 0; i < model.count; ++i) total = total + model.points[i].mass * values[i];
    return total / model.totalMass;
}

void checkStep(const BodySession& session, const BodyState& before, const PhysicsSettings& settings,
               Vec3 push = {}) {
    const auto& model = session.model();
    const auto& next = session.state();
    const auto& report = session.report();
    const auto dt = session.dt();
    require(model.count > 2 && model.count <= max_points, "invalid model size");
    require(next.tick == before.tick + 1, "tick count");
    double stretch = 0, effort = 0, slip = 0, tracking = 0;
    double mechanical = 0, contactWork = 0, guideWork = 0;
    int pads = 0;
    Vec3 floor{}, guide{}, torqueError{};
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto& node = model.points.at(i);
        const auto p = next.position[i];
        const auto contact = report.contact[i];
        const auto assist = report.assist[i];
        require(finite(p) && finite(next.velocity[i]) && finite(next.target[i]) &&
                finite(contact) && finite(assist), "nonfinite body state or impulse");
        if (i != 0) {
            const auto parent = static_cast<std::size_t>(node.parent);
            const auto distance = norm(p - next.position.at(parent));
            stretch = std::max(stretch, std::abs(distance - node.rest));
        }
        if (!settings.assisted || settings.strength == 0) require(norm(assist) == 0, "hidden world assistance");
        require(contact.z >= 0, "tensile floor reaction");
        require(std::hypot(contact.x, contact.y) <= settings.friction * contact.z + 1e-9,
                "floor impulse exceeds isotropic friction cone");
        const auto v = next.velocity[i];
        const auto mean = .5 * (v + before.velocity[i]);
        mechanical += node.mass * (dot(mean, v - before.velocity[i]) +
            settings.gravity * (p.z - before.position[i].z));
        contactWork += dot(contact, mean);
        guideWork += dot(assist, mean);
        const auto work = contact.x * v.x + contact.y * v.y;
        const auto loss = settings.friction * contact.z * std::hypot(v.x, v.y);
        limit(work + loss, 1e-6 * (1 + contact.z), "sliding friction failed to oppose slip");
        require(p.z >= -1e-5, "ground penetration");
        if (contact.z > 1e-9) limit(p.z, 1e-5, "floor load at an open gap");
        if (node.foot && contact.z > 1e-10) {
            ++pads;
            slip = std::max(slip, std::hypot(v.x, v.y));
        }
        tracking = std::max(tracking, norm(next.target[i] - next.position[i]));
        floor = floor + contact;
        guide = guide + assist;
        effort += norm(assist);
        const auto dv = next.velocity[i] - before.velocity[i] + Vec3{0, 0, settings.gravity * dt};
        const auto external = contact + assist + (i == 2 ? push : Vec3{});
        torqueError = torqueError + cross(before.position[i], node.mass * dv - external);
    }
    const Vec3 gravity{0, 0, -settings.gravity};
    const Vec3 change = average(model, next.velocity) - average(model, before.velocity);
    const Vec3 impulse = (floor + guide + push) / model.totalMass + gravity * dt;
    const auto& w = report.work;
    limit(w.residual() / model.totalMass, 1e-8, "unaccounted work per kg");
    limit(mechanical - w.kinetic - w.potential, 1e-8, "mechanical energy change");
    limit(contactWork - w.floor, 1e-9, "contact work");
    limit(guideWork - w.guide, 1e-9, "external torque work");
    if (!settings.strength) limit(w.motors, 1e-9, "passive motors performed work");
    limit(w.push - .5 * dot(push, next.velocity[2]+before.velocity[2]), 1e-9, "push work");
    limit(norm(change - impulse), 1e-8, "net momentum residual per kg");
    limit(norm(guide) / model.totalMass, 1e-8, "stance torque caused translation");
    limit(norm(torqueError) / model.totalMass, 1e-7, "angular impulse error per kg");
    limit(norm(average(model, next.position) - report.com), 1e-9, "incorrect COM");
    limit(norm(floor / dt - report.groundForce), 1e-6, "incorrect ground force");
    limit(effort / dt - report.assistForce, 1e-6, "incorrect guide force");
    limit(stretch - report.maxStretch, 1e-9, "incorrect length diagnostic");
    limit(stretch, 1e-6, "rod or attachment stretch");
    require(pads == report.contacts, "incorrect loaded pad count");
    require(pads > 0 || report.assistForce == 0, "guide torque without stance");
    limit(slip - report.slip, 1e-9, "incorrect slip diagnostic");
    limit(tracking - report.trackingError, 1e-9, "incorrect tracking diagnostic");
}

struct Foot {
    int loaded{};
    double clearance{};
    double slip{};
};

struct Cycle {
    double support{};
    double travel{};
    double maxSlip{};
    double maxStretch{};
    double peakGuide{};
    double peakError{};
    std::vector<double> gesture;
};

Cycle simulateWalk(const Case& scene, bool payload, double intensity = 1) try {
    const Controls controls{.species = scene.species, .action = intensity, .acting = payload};
    const auto start = world(controls, 0);
    const auto ticks = static_cast<std::uint64_t>(std::round(start.duration * 240));
    const double intervals = static_cast<double>(ticks);
    const double dt = start.duration / intervals;
    const PhysicsSettings settings{};
    BodySession run;
    require(run.begin(scene.species, start, world(controls, 1 / intervals), settings, dt),
            "could not start dynamic walk");
    const auto& model = run.model();
    require(model.count == start.count + static_cast<std::size_t>(payload), "missing physical points");
    require(model.prop == (payload ? scene.prop : Prop::none), "wrong attachment");
    if (payload) {
        require(model.propMass > 0 && model.points.at(start.count).parent == start.prop.joint &&
                start.joints.at(start.prop.joint).name == scene.grip, "prop mass or grip");
        limit(model.points.at(start.count).rest - .5 * start.prop.length, 1e-9, "prop mass offset");
    }
    Cycle result;
    std::array<Foot, max_points> feet{};
    std::uint64_t supported{};
    for (std::uint64_t t = 1; t <= ticks; ++t) {
        const auto pose = world(controls, static_cast<double>(t) / intervals);
        const auto before = run.state();
        const auto lastContact = run.report().contact;
        if (!run.advance(t, pose)) {
            std::cerr << "Rejected nominal tick " << t << '/' << ticks << '\n';
            throw std::runtime_error("valid walk rejected");
        }
        checkStep(run, before, settings);
        const auto& r = run.report();
        const auto& p = run.state().position;
        bool support = false;
        for (std::size_t i = 0; i < model.count; ++i) {
            if (!model.points[i].foot) continue;
            auto& foot = feet[i];
            foot.clearance = std::max(foot.clearance, p[i].z);
            // Count actual supporting impulses, without consulting the gait plan.
            if (r.contact[i].z <= 1e-9) continue;
            support = true;
            ++foot.loaded;
            if (lastContact[i].z > 1e-9) {
                const Vec3 shift = p[i] - before.position[i];
                foot.slip += std::hypot(shift.x, shift.y);
            }
        }
        supported += support;
        const double weight = model.totalMass * settings.gravity;
        result.support += r.groundForce.z / (weight * intervals);
        result.peakGuide = std::max(result.peakGuide, r.assistForce / weight);
        result.maxStretch = std::max(result.maxStretch, r.maxStretch);
        result.peakError = std::max(result.peakError, r.trackingError);
        if (payload) {
            // Compare the grip relative to the trunk, independent of forward drift.
            const Vec3 grip = p.at(start.prop.joint) - p[0];
            result.gesture.push_back(scene.species == Species::crocodile ? grip.y : grip.z);
        }
    }
    result.travel = run.state().position[0].x - start.joints[0].position.x;
    int pads = 0;
    for (std::size_t i = 0; i < model.count; ++i) {
        if (!model.points[i].foot) continue;
        ++pads;
        const auto& foot = feet[i];
        require(foot.loaded > intervals / 4 && foot.loaded < .90 * intervals, "missing stance or swing");
        require(foot.clearance > .01, "pad never cleared ground by one centimetre");
        result.maxSlip = std::max(result.maxSlip, foot.slip);
    }
    std::cout << scene.name << (payload ? (intensity > 0 ? " action" : " carry") : " walk")
              << ", mean floor load " << result.support << " BW, support fraction "
              << static_cast<double>(supported) / intervals << ", peak guide " << result.peakGuide
              << " BW, travel " << result.travel << " m, max slip " << result.maxSlip
              << " m, max stretch " << result.maxStretch << " m, peak tracking error "
              << result.peakError << " m\n";
    require(pads == scene.feet, "incorrect pad count");
    require(static_cast<double>(supported) >= .99 * intervals, "unsupported gait");
    limit(result.support - 1, .05, "unexpected mean ground reaction in body weights");
    limit(result.travel - start.travel, .05 * start.travel, "incorrect stride displacement");
    limit(result.maxSlip, .005, "one pad slid more than 5 mm in one cycle");
    limit(result.peakError, .05, "walk tracking error");
    return result;
} catch (const std::exception&) {
    std::cerr << "During " << scene.name << (payload ? (intensity > 0 ? " action" : " carry") : " walk") << '\n';
    throw;
}

void checkWalks(const Case& scene) {
    simulateWalk(scene, false);
    const auto carry = simulateWalk(scene, true, 0);
    const auto act = simulateWalk(scene, true);
    require(!act.gesture.empty() && act.gesture.size() == carry.gesture.size(), "inconsistent sample counts");
    double low{}, high{};
    for (std::size_t i = 0; i < carry.gesture.size(); ++i) {
        const double difference = act.gesture[i] - carry.gesture[i];
        low = i == 0 ? difference : std::min(low, difference);
        high = i == 0 ? difference : std::max(high, difference);
    }
    require(high - low >= .025, "gesture indistinguishable from carrying");
}

// Ceil and round can put a touchdown on opposite sides of a step boundary.
// Exercise both sides, including high friction and maximum motor strength.
void checkBoundaries(const Case& scene) {
    const Controls input{.species = scene.species, .acting = true};
    const auto start = world(input, 0);
    const auto cycle = [&](int hz, PhysicsSettings settings) {
        const int ticks = static_cast<int>(std::ceil(start.duration * hz));
        BodySession body;
        require(body.begin(input.species, start, world(input, 1.0 / ticks), settings, start.duration / ticks),
                "could not start contact stress trial");
        for (int t = 1; t <= ticks; ++t) {
            const auto before = body.state();
            const auto goal = world(input, static_cast<double>(t) / ticks);
            if (!body.advance(t, goal)) {
                std::cerr << "Rejected tick " << t << '/' << ticks << " at friction " << settings.friction
                          << ", motor strength " << settings.strength << '\n';
                throw std::runtime_error("valid contact trial rejected");
            }
            checkStep(body, before, settings);
        }
    };
    cycle(240, {});
    cycle(240, {.friction = 2});
    cycle(120, {.friction = 2});
    cycle(120, {.strength = 2});
}

// Translation should decouple from internal motion while airborne, even
// with an active limb trying to track a time-varying target.
Pose elevated(Controls request, double cycle, double height = 3) {
    auto pose = world(request, cycle);
    for (std::size_t i = 0; i < pose.count; ++i) {
        pose.joints[i].position.z += height;
        pose.joints[i].planted = false;
    }
    return pose;
}

double flight(int hz, bool moving) {
    const Controls input{.species = Species::human, .acting = true};
    const auto start = elevated(input, 0);
    const double dt = 1.0 / hz;
    const PhysicsSettings settings{.strength = moving ? 1.0 : 0.0, .assisted = false};
    BodySession body;
    require(body.begin(input.species, start, start, settings, dt), "cannot start airborne trial");
    const Vec3 origin = average(body.model(), body.state().position);
    const auto impulse = body.model().totalMass * Vec3{.04, -.08, 0};
    const int ticks = hz / 4;
    for (int i = 1; i <= ticks; ++i) {
        const auto target = moving ? elevated(input, i * dt / start.duration) : start;
        const auto before = body.state();
        const auto push = i == 1 ? impulse : Vec3{};
        require(body.advance(i, target, push), "flight trial rejected");
        checkStep(body, before, settings, push);
        require(body.report().contacts == 0 && norm(body.report().groundForce) == 0, "force in flight");
    }
    const double duration = ticks * dt;
    const Vec3 ballistic = origin + duration * impulse / body.model().totalMass
                         - Vec3{0, 0, settings.gravity * duration * duration * .5};
    const double error = norm(average(body.model(), body.state().position) - ballistic);
    // Semi-implicit integration at h has g*T*h/2 vertical truncation error.
    limit(error, settings.gravity * duration * dt * .5 + 1e-8, "flight path drift");
    return error;
}

// Drop a loaded body without any planned stance. Contact should appear at
// the geometric crossing, and the passive collision should dissipate energy.
void drop() {
    constexpr double dt = 1.0 / 240, height = .05;
    const PhysicsSettings settings{.strength = 0, .assisted = false};
    const auto pose = elevated({.acting = true}, 0, height);
    BodySession body;
    require(body.begin(Species::human, pose, pose, settings, dt), "cannot start passive drop");
    const auto energy = [&] {
        double total = 0;
        for (std::size_t i = 0; i < body.model().count; ++i) {
            const auto v = body.state().velocity[i];
            const auto z = body.state().position[i].z;
            total += body.model().points.at(i).mass * (.5 * dot(v, v) + settings.gravity * z);
        }
        return total;
    };
    const double initial = energy();
    int touchdown = 0;
    for (int i = 1; i <= 36; ++i) {
        const auto before = body.state();
        require(body.advance(i, pose), "passive drop rejected");
        checkStep(body, before, settings);
        if (!touchdown && body.report().contacts > 0) touchdown = i;
        require(energy() <= initial + 1e-6, "passive contact created energy");
    }
    limit(touchdown * dt - std::sqrt(2 * height / settings.gravity), dt, "incorrect impact time");
}

void same(const BodySession& a, const BodySession& b) {
    require(a.state().tick == b.state().tick && a.dt() == b.dt() &&
            a.model().totalMass == b.model().totalMass && a.model().count == b.model().count,
            "tick or model changed");
    for (std::size_t i = 0; i < a.model().count; ++i) {
        require(norm(a.state().position[i] - b.state().position[i]) == 0 &&
                norm(a.state().velocity[i] - b.state().velocity[i]) == 0 &&
                norm(a.state().target[i] - b.state().target[i]) == 0 &&
                norm(a.state().targetVelocity[i] - b.state().targetVelocity[i]) == 0 &&
                norm(a.report().contact[i] - b.report().contact[i]) == 0 &&
                norm(a.report().assist[i] - b.report().assist[i]) == 0,
                "particle or reaction changed");
    }
    require(a.report().contacts == b.report().contacts && a.report().maxStretch == b.report().maxStretch &&
            a.report().slip == b.report().slip && a.report().trackingError == b.report().trackingError &&
            a.report().assistForce == b.report().assistForce && norm(a.report().com - b.report().com) == 0 &&
            norm(a.report().groundForce - b.report().groundForce) == 0, "diagnostic changed");
}

void transactions() {
    const Controls input{.species = Species::elephant, .acting = true};
    const auto start = world(input, 0);
    const double dt = 1.0 / 240;
    const auto first = world(input, dt / start.duration);
    const auto second = world(input, 2 * dt / start.duration);
    const auto nan = std::numeric_limits<double>::quiet_NaN();
    BodySession body;
    require(!body.advance(1, first), "uninitialized session advanced");
    require(body.begin(input.species, start, first, {}, dt) && body.advance(1, first), "fixture failed");
    auto checkpoint = body;
    for (const auto invalid : {0.0, -dt, nan, 1.0 / 60, 1.0 / 2001}) {
        require(!body.begin(input.species, start, first, {}, invalid), "invalid interval accepted");
        same(body, checkpoint);
    }
    for (const auto invalid : {PhysicsSettings{.friction = -1}, PhysicsSettings{.friction = 2.01},
                               PhysicsSettings{.gravity = nan}, PhysicsSettings{.gravity = 31},
                               PhysicsSettings{.loadScale = 0}, PhysicsSettings{.loadScale = 6},
                               PhysicsSettings{.strength = -1}, PhysicsSettings{.strength = 2.01},
                               PhysicsSettings{.push = {nan, 0, 0}},
                               PhysicsSettings{.movement = static_cast<Movement>(255)},
                               PhysicsSettings{.launch = LaunchGoal{{}, .5}},
                               PhysicsSettings{.movement = Movement::jump, .launch = LaunchGoal{{0, nan, 0}, .5}}}) {
        require(!body.begin(input.species, start, first, invalid, dt), "invalid settings accepted");
        same(body, checkpoint);
    }
    auto damaged = second;
    damaged.joints.at(second.count - 1).position.x = nan;
    require(!body.advance(1, second) && !body.advance(3, second) &&
            !body.advance(2, second, {nan, 0, 0}) && !body.advance(2, second, {1e6, 0, 0}) &&
            !body.advance(2, world({}, 0)) && !body.advance(2, damaged), "invalid update accepted");
    same(body, checkpoint);

    // The low-level transition must reject forged states before indexing
    // their arrays, and reject an aliased trial before touching the source.
    StepReport report;
    BodyState next, forged = body.state();
    require(!trialBody(body.model(), forged, {}, dt, second, {}, forged, report), "aliased state accepted");
    limit(norm(forged.target[0] - body.state().target[0]), 0, "aliased input mutated");
    forged.tick = std::numeric_limits<std::uint64_t>::max();
    require(!trialBody(body.model(), forged, {}, dt, second, {}, next, report), "tick overflow accepted");
    forged = body.state();
    forged.velocity.at(body.model().count - 1).z = nan;
    require(!trialBody(body.model(), forged, {}, dt, second, {}, next, report), "NaN velocity accepted");
    auto badModel = body.model();
    badModel.points.at(1).parent = std::numeric_limits<int>::max();
    require(!trialBody(badModel, body.state(), {}, dt, second, {}, next, report), "invalid parent accepted");
    badModel = body.model();
    badModel.count = std::numeric_limits<std::size_t>::max();
    require(!trialBody(badModel, body.state(), {}, dt, second, {}, next, report), "invalid count accepted");

    const BodyState prior = body.state();
    const Vec3 push{0, 160, 0};
    require(body.advance(2, second, push), "valid retry failed");
    checkStep(body, prior, {}, push);
    require(checkpoint.state().tick == 1 && checkpoint.advance(2, second, push), "copy not independent");
    same(body, checkpoint);
}

void checkFrictionAndLoad() {
    const Controls input{.species = Species::human, .acting = true};
    const double dt = 1.0 / 240;
    const auto start = world(input, 0);
    const auto first = world(input, dt / start.duration);
    BodySession light, heavy;
    const PhysicsSettings a{.friction = 0, .loadScale = .1};
    const PhysicsSettings b{.friction = 0, .loadScale = 5};
    require(light.begin(input.species, start, first, a, dt) &&
            heavy.begin(input.species, start, first, b, dt), "load comparison failed");
    double divergence = 0;
    bool supported = false;
    for (int i = 1; i <= 60; ++i) {
        const auto pose = world(input, i * dt / start.duration);
        const auto oldLight = light.state(), oldHeavy = heavy.state();
        require(light.advance(i, pose) && heavy.advance(i, pose), "frictionless trial rejected");
        checkStep(light, oldLight, a);
        checkStep(heavy, oldHeavy, b);
        supported = supported || heavy.report().contacts > 0;
        for (std::size_t j = 0; j < start.count; ++j) {
            divergence = std::max(divergence, norm(heavy.state().position[j] - light.state().position[j]));
        }
    }
    require(supported && divergence > 1e-6, "prop mass failed to affect the body");
}

} // namespace

int main() {
    int failures = 0;
    const auto run = [&](std::string_view rig, std::string_view test, auto check) {
        try {
            check();
        } catch (const std::exception& e) {
            ++failures;
            std::cerr << rig << ' ' << test << " failed (" << e.what() << ")\n";
        }
    };
    run("Session", "transaction and replay", transactions);
    run("Human", "friction and load", checkFrictionAndLoad);
    run("Human", "passive drop", drop);
    run("Human", "ballistics", [] {
        const double coarse = flight(120, false);
        const double normal = flight(240, false);
        const double fine = flight(480, false);
        require(normal <= .51 * coarse + 1e-8 && fine <= .51 * normal + 1e-8, "step refinement failed");
        flight(240, true);
    });
    for (const auto& scene : cases) {
        run(scene.name, "walks", [&] { checkWalks(scene); });
        run(scene.name, "contact boundaries", [&] { checkBoundaries(scene); });
    }
    return failures == 0 ? 0 : 1;
}
