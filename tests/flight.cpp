#include <af/anatomy.hpp>
#include <af/body.hpp>
#include <af/motion.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <limits>
#include <memory>
#include <numbers>
#include <stdexcept>
#include <string>
#include <string_view>

namespace {
using namespace af;

struct Case {
    Species species;
    std::string_view name;
    Prop prop;
    std::string_view grip;
};

constexpr Case cases[]{
    {Species::human, "Human", Prop::sword, "Right hand"},
    {Species::dinosaur, "Dinosaur", Prop::stone, "Right hand"},
    {Species::crocodile, "Crocodile", Prop::fish, "Jaw"},
    {Species::cheetah, "Cheetah", Prop::fish, "Jaw"},
    {Species::giraffe, "Giraffe", Prop::grass, "Jaw"},
    {Species::elephant, "Elephant", Prop::tree, "Trunk tip"},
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

Vec3 average(const BodyModel& model, const PointVectors& values) {
    Vec3 total{};
    for (std::size_t i = 0; i < model.count; ++i) total = total + model.points[i].mass * values[i];
    return total / model.totalMass;
}

// Reconstruct the airborne interval from actual foot positions and forces.
// This also catches an adapter that exports its planned pose instead of the
// simulated one, or drops the load when reconstructing world coordinates.
void takeoff(const Case& scene, Movement movement, bool loaded) {
    const Controls input{.species = scene.species, .acting = loaded};
    const PhysicsSettings settings{.movement = movement};
    PhysicsClip clip;
    require(simulate(input, settings, clip), "could not simulate takeoff");
    const auto& frames = clip.frames;
    require(frames.size() > 3 && clip.duration > 0, "too few flight samples");
    const auto& start = frames.front();
    const double dt = clip.duration / static_cast<double>(frames.size() - 1);
    BodyModel model;
    require(compileBody(scene.species, start.pose, 1, model), "malformed initial physical pose");
    limit(clip.mass - model.totalMass, 1e-9, "clip mass");
    limit(clip.propMass - model.propMass, 1e-9, "clip load");
    double highestGap{}, rise{}, flightTime{};
    bool supported = false, airborne = false, landed = false;
    for (std::size_t t = 1; t < frames.size(); ++t) {
        const auto& f = frames[t];
        const auto& pose = f.pose;
        require(pose.count == start.pose.count && pose.prop.kind == (loaded ? scene.prop : Prop::none),
                "takeoff changed rig or load");
        double gap = std::numeric_limits<double>::infinity();
        PointVectors positions{};
        for (std::size_t i = 0; i < pose.count; ++i) {
            const auto& j = pose.joints[i];
            require(finite(j.position), "nonfinite flight state");
            positions[i] = j.position;
            if (j.foot) gap = std::min(gap, j.position.z);
        }
        if (loaded) {
            const auto& grip = pose.joints.at(pose.prop.joint);
            require(grip.name == scene.grip, "wrong grip during flight");
            limit(norm(pose.prop.axis) - 1, 1e-8, "prop axis magnitude");
            limit(pose.prop.length - start.pose.prop.length, 1e-8, "prop length changed");
            positions.at(pose.count) = grip.position + .5 * pose.prop.length * pose.prop.axis;
        }
        limit(norm(average(model, positions) - f.com), 5e-4, "airborne mass distribution");
        limit(f.maxStretch, 5e-4, "airborne rod stretch");
        limit(f.trackingError, .001, "guided flight tracking");
        limit(f.slip, .001, "guided pad slip");
        require(gap >= -1e-5, "landing below floor");
        highestGap = std::max(highestGap, gap);
        rise = std::max(rise, f.com.z - start.com.z);
        if (f.contacts > 0) {
            limit(gap, 1e-5, "grounded above floor");
            require(f.groundForce.z > 0, "reported contact without a force");
            if (airborne) landed = true;
            supported = true;
        } else if (gap > .001) {
            require(supported, "flight without takeoff support");
            airborne = true;
            flightTime += dt;
            require(norm(f.groundForce) == 0 && f.assistForce == 0, "external force in flight");
            // A decimated frame can span the instant of launch or landing.
            // Use only interior intervals for the second difference.
            if (t >= 3 && t + 1 < frames.size() && frames[t + 1].contacts == 0 &&
                frames[t - 1].contacts == 0 && frames[t - 2].contacts == 0 && frames[t - 3].contacts == 0) {
                const auto accel = (f.com - 2 * frames[t - 1].com + frames[t - 2].com) / (dt * dt);
                limit(norm(accel + Vec3{0, 0, settings.gravity}), 1e-5, "non-ballistic COM flight");
            }
        }
    }
    const double forward = frames.back().com.x - start.com.x;
    std::cout << scene.name << (movement == Movement::jump ? " jump" : " leap")
              << (loaded ? " loaded" : " unloaded") << ", COM rise " << rise << " m, flight "
              << flightTime << " s, clearance " << highestGap << " m, travel " << forward << " m\n";
    require(landed && frames.back().contacts > 0, "missing landing or final support");
    require(flightTime >= .08 && highestGap > .03 && rise > .03, "insufficient flight");
    if (movement == Movement::jump) limit(forward, .1, "forward drift in standing jump");
    else require(forward > .1, "leap lacks forward motion");
}

// A full uniform-mass design keeps the tail and neck inertia absent on
// the bare support fixtures. Exercise both generated and authored pulls.
void lowTurn(const Case& scene, bool loaded, bool custom) {
    constexpr std::array mass{3., 10., 4., 1., 21., 65.};
    constexpr std::array apex{.18, .18, .045, .18, .20, .12};
    constexpr std::array distance{.62, .77, .20, .67, .90, .58};
    const auto index = static_cast<std::size_t>(scene.species);
    Controls c{.species = scene.species, .stride = 1.2, .lift = .5};
    if (custom) {
        RigDesign rig;
        require(describeRig(c.species, rig), "missing template");
        for (auto& bone : rig.bones) bone.mass = mass.at(index);
        rig.size = 1.05;
        rig.grip = static_cast<int>(rig.bones.size());
        rig.bones.push_back({"Crest", 2, -1, {.15, 0, .18}, .018, .5});
        c.design = std::make_shared<const RigDesign>(rig);
    }
    const double size = custom ? c.design->size : 1;
    Pose neutral;
    AnatomicalProfile anatomy;
    require(sample(c, neutral) && anatomicalMuscles(c.species, neutral, anatomy), "missing anatomy");
    c.acting = loaded;
    const PhysicsSettings settings{.assisted = false, .movement = Movement::leap, .muscleOnly = true};
    for (bool authored : {false, true}) {
        PhysicsClip clip;
        require(simulate(c, settings, clip, {}, 1, authored ? &anatomy.rig : nullptr), "low turn rejected");
        require(clip.frames.size() == 121 && (clip.propMass > 0) == loaded, "low turn binding");
        const auto& first = clip.frames.front();
        const auto& last = clip.frames.back();
        require(clip.travel > .05 && clip.travel <= distance.at(index) * size * c.lift + 1e-12,
                "low turn outside traction envelope");
        require(!clip.frames[60].contacts && last.contacts, "missing low flight or landing");
        limit(clip.frames[60].com.z - first.com.z - apex.at(index) * size * c.lift, .006, "low apex");
        limit(norm(last.com - first.com - Vec3{clip.travel, 0, 0}), .03, "low turn destination");
        const auto yaw = [](const Pose& p) {
            const auto hip = p.joints[3].position - p.joints[0].position;
            return std::atan2(-hip.x, hip.y);
        };
        limit((yaw(last.pose) - yaw(first.pose)) * 180 / std::numbers::pi - 20, .5, "low turn heading");
        for (const auto& f : clip.frames) {
            require(f.pose.design == c.design && f.pose.prop.kind == (loaded ? scene.prop : Prop::none),
                    "low turn lost rig or prop");
            require(f.assistForce == 0 && f.motorWork == 0 && !f.limitTick, "unexpected external drive");
            limit(f.maxStretch, 1e-7, "low turn link stretch");
            limit(f.trackingError, .05, "low turn tracking");
            limit(f.slip, .05, "low turn slip");
        }
    }
}

// A chest impulse should engage the stance guide even though deterministic
// playback of a balanced flight requires almost no external correction.
void disturbedLeap() {
    PhysicsSettings settings{.push = {0, 1, 0}, .movement = Movement::leap};
    PhysicsClip clip;
    require(simulate(Controls{.acting = true}, settings, clip), "disturbed leap rejected");
    double reaction = 0;
    for (const auto& f : clip.frames) {
        if (!f.contacts) require(f.assistForce == 0, "unsupported guide after push");
        reaction = std::max(reaction, f.assistForce);
    }
    require(reaction > 1, "missing stance guide response");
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
    for (const auto& scene : cases) {
        for (bool loaded : {false, true}) {
            run(scene.name, loaded ? "loaded jump" : "jump", [&] { takeoff(scene, Movement::jump, loaded); });
            run(scene.name, loaded ? "loaded leap" : "leap", [&] { takeoff(scene, Movement::leap, loaded); });
            run(scene.name, loaded ? "loaded low turn" : "low turn", [&] { lowTurn(scene, loaded, false); });
            run(scene.name, loaded ? "loaded custom low turn" : "custom low turn",
                [&] { lowTurn(scene, loaded, true); });
        }
    }
    run("Human", "disturbed leap", disturbedLeap);
    return failures == 0 ? 0 : 1;
}
