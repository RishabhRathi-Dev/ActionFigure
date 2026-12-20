#include <af/jump.hpp>
#include "jump_detail.hpp"
#include "support_mass.hpp"

#include <af/ik.hpp>
#include <af/motion.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <numbers>

namespace af {
namespace {

constexpr double g = 9.81;
constexpr double pi = std::numbers::pi;

// Authored stress tests. The mid-stance sample sets a static upper-body and
// carry posture. Reserve leg extension for the instant after pad release.
struct Style {
    double stance, reserve, apex, travel;
    double rearRake, frontRake, tailRaise;
};

constexpr std::array styles{
    Style{.300, .070, .18, .62, .080, .000, 0},    // human
    Style{.310, .050, .18, .77, .510, .000, 0},    // dinosaur
    Style{.345, .000, .045, .20, .240, .180, .13}, // crocodile
    Style{.305, .045, .18, .67, .560, .065, .27},  // cheetah
    Style{.325, .080, .20, .90, .246, .020, 0},    // giraffe
    Style{.360, .070, .12, .58, .175, .020, 0},    // elephant
};

double ease(double t) noexcept {
    return t * t * t * (10 + t * (-15 + 6 * t));
}

struct Path {
    double duration, height, progress, padHeight, padProgress;
    bool airborne;
};

// Integrate a nonnegative normal force in body weights. During propulsion
// N/(mg) = 1 - 3r^2 + 2r^3 + A sin^2(pi r). Its integral sets takeoff speed
// and its second integral sets crouch depth. Reverse the curve for landing.
Path trajectory(double phase, double apex, double driveScale) noexcept {
    const double v = std::sqrt(2 * g * apex);
    const double flight = 2 * v / g;
    // Shorten propulsion when a heavy stance would need to fold beyond
    // its reach. Give that time to lowering so release, duration and
    // airborne motion stay fixed. Reintegrate the force below at this
    // drive duration to retain the exact takeoff speed and COM height.
    const double nominal = driveTimeScale * v / g;
    const double drive = nominal * driveScale;
    const double lower = 2.5 * nominal + (nominal - drive);
    const double release = 2.5 * nominal + nominal;
    const double duration = 2 * release + flight;
    const double t = phase * duration;
    const bool landing = phase > .5;
    const double elapsed = std::min(t, duration - t);
    const double depth = .5 * v * drive + .1 * g * drive * drive;
    double height{}, progress{};
    if (elapsed < lower) {
        height = -depth * ease(elapsed / lower);
    } else if (elapsed <= release) {
        const double r = (elapsed - lower) / drive;
        const double r2 = r * r;
        const double wave = (std::cos(2 * pi * r) - 1) / (4 * pi * pi);
        const double amplitude = 1 + 2 * v / (g * drive);
        const double integral = .5 * r2 + wave;
        height = -depth + g * drive * drive *
            (r2 * r2 * (.1 * r - .25) + .5 * amplitude * integral);
        progress = drive * integral / (flight + drive);
    } else {
        const double u = (t - release) / flight;
        const double arc = 4 * u * (1 - u);
        // A straight COM chord at constant horizontal speed. The feet tuck
        // independently and have zero speed at both contact transitions.
        return {duration, apex * arc, (.5 * drive + u * flight) / (flight + drive),
                1.5 * apex * arc * arc, ease(u), true};
    }
    return {duration, height, landing ? 1 - progress : progress, 0, landing ? 1.0 : 0.0, false};
}

struct Yaw {
    double c, s;
    explicit Yaw(double angle) noexcept : c(std::cos(angle)), s(std::sin(angle)) {}
    Vec3 apply(Vec3 p) const noexcept {
        return {p.x * c - p.y * s, p.x * s + p.y * c, p.z};
    }
};

struct Leg {
    std::size_t pad{};
    Vec3 pole{};
};

struct Stance {
    std::array<Leg, 4> legs{};
    std::size_t count{};
    std::array<bool, max_joints> distal{};

    bool bend(const BodyModel& model, Pose& pose, Yaw yaw) const noexcept {
        for (std::size_t leg = 0; leg < count; ++leg) {
            const std::size_t i = legs[leg].pad;
            if (!solveTwoLink(pose.joints[i-3].position, pose.joints[i-1].position,
                              yaw.apply(legs[leg].pole), model.points[i-2].rest,
                              model.points[i-1].rest, pose.joints[i-2].position)) return false;
        }
        return true;
    }
};

bool prepare(const BodyModel& model, const Style& style, double inset,
             Pose& pose, Stance& stance) noexcept {
    const Vec3 shift{0, -pose.joints[0].position.y, -style.reserve * model.size};
    const bool croc = model.species == Species::crocodile;
    const Vec3 pelvis = pose.joints[0].position + shift;
    const double c = std::cos(style.tailRaise), s = std::sin(style.tailRaise);
    std::array<bool, max_joints> raised{};
    for (std::size_t i = 0; i < pose.count; ++i) {
        auto& joint = pose.joints[i];
        joint.position = joint.position + shift;
        // Keep long low tails clear of the floor at maximum crouch.
        // A custom child attached to a tail must follow its parent's rotation.
        if (style.tailRaise != 0 && (sourceName(model.species, pose, i).starts_with("Tail ") ||
            (i > 0 && raised[static_cast<std::size_t>(joint.parent)]))) {
            raised[i] = true;
            const Vec3 p = joint.position - pelvis;
            joint.position = pelvis + Vec3{c * p.x + s * p.z, p.y, c * p.z - s * p.x};
        }
    }
    for (std::size_t i = 0; i < pose.count; ++i) {
        if (!pose.joints[i].foot) continue;
        // compileBody has checked each canonical mount/knee/ankle/pad/toe chain.
        if (i < 3 || i + 1 >= pose.count || stance.count == stance.legs.size()) return false;
        const auto& mount = pose.joints[i-3];
        const auto role = sourceName(model.species, pose, i-3);
        const bool front = role.ends_with("shoulder");
        const double side = role.starts_with("Left") ? 1 : -1;
        const double rake = front ? style.frontRake : style.rearRake;
        const double ankle = model.points[i].rest;
        const double track = mount.position.y + (croc ? .15 * model.size * side : 0);
        const double x = mount.position.x + (front ? -inset : inset) * model.size;
        const Vec3 pad{x + ankle * std::sin(rake), track, 0};
        pose.joints[i-1].position = {x, track, ankle * std::cos(rake)};
        pose.joints[i].position = pad;
        pose.joints[i+1].position = pad + Vec3{std::cos(.05), 0, std::sin(.05)} * model.points[i+1].rest;
        for (std::size_t j = i - 2; j <= i + 1; ++j) stance.distal[j] = true;
        stance.legs[stance.count++] = {i, jump_detail::bendDirection(model.species, role)};
    }
    return stance.bend(model, pose, Yaw{0});
}

Vec3 centre(const BodyModel& model, const Pose& pose) noexcept {
    Vec3 sum{};
    for (std::size_t i = 0; i < pose.count; ++i)
        sum = sum + pose.joints[i].position * model.points[i].mass;
    if (model.propMass > 0) {
        const auto grip = static_cast<std::size_t>(pose.prop.joint);
        sum = sum + (pose.joints[grip].position + pose.prop.axis * (.5 * pose.prop.length)) * model.propMass;
    }
    return sum / model.totalMass;
}

} // namespace

bool jumpTarget(const Controls& controls, const PhysicsSettings& settings, Pose& world) noexcept {
    if (!valid(controls) || !valid(settings) || settings.movement == Movement::walk ||
        settings.gravity != g) return false;
    const auto& style = styles[static_cast<std::size_t>(controls.species)];
    Controls stand = controls;
    stand.phase = style.stance;
    stand.lift = stand.stride = 1;
    Pose pose;
    BodyModel model;
    Stance stance;
    const bool leap = settings.movement == Movement::leap;
    const auto mass = planning_detail::supportMass(controls.species, controls.design);
    const double lowArc = mass.blend * std::max(0., 1 - controls.lift);
    // In a short crocodile turn, bring the heavy pads closer to the
    // trunk centre (up to 12 cm at unit scale) to reduce yaw excursion.
    const double inset = leap && controls.species == Species::crocodile ? .24 * lowArc : 0;
    if (!sample(stand, pose) || !compileBody(stand.species, pose, settings.loadScale, model) ||
        !prepare(model, style, inset, pose, stance)) return false;

    // The lift range limits this factor to [2/3, 1]. At full blend,
    // v * drive stays constant above nominal lift, capping crouch depth.
    const double driveScale = 1 / (1 + mass.blend * std::max(0., controls.lift - 1));
    const Path path = trajectory(controls.phase, style.apex * controls.lift * model.size, driveScale);
    pose.duration = path.duration;
    // Keep the full turn and ballistic height. With heavy legs, leave
    // fore-aft reserve to brake over two short soles or to keep a four-
    // foot landing in reach even at the largest stride setting (1.2).
    // Report the effective distance to launch planning, preview and export.
    const auto reserve = stance.count == 2 ? mass.stride : 1 / (1 + .2 * mass.blend);
    // Flight time squared scales with lift. Shorter arcs and briefer
    // drives need less travel to bound the required horizontal force.
    double stride = controls.stride * mass.stride * reserve * (1 - lowArc) * driveScale;
    if (leap && jump_detail::compactHuman(model, pose))
        stride = std::min({stride, controls.lift, 1.});
    pose.travel = leap ? style.travel * stride * model.size : 0;
    const double angle = leap ? jump_detail::turn : 0;
    const Yaw bodyYaw{angle * path.progress}, padYaw{angle * path.padProgress};
    const Vec3 origin = centre(model, pose);
    const Vec3 goal = origin + Vec3{pose.travel * path.progress, 0, path.height};
    const Vec3 padGoal = origin + Vec3{pose.travel * path.padProgress, 0, path.padHeight};
    for (std::size_t i = 0; i < pose.count; ++i) {
        auto& joint = pose.joints[i];
        const Vec3 offset = joint.position - origin;
        joint.position = stance.distal[i] ? padGoal + padYaw.apply(offset)
                                          : goal + bodyYaw.apply(offset);
        joint.planted = joint.foot && !path.airborne;
    }
    pose.prop.axis = bodyYaw.apply(pose.prop.axis);

    // Solve translation and knee positions together. Reaching with the legs
    // shifts the COM, so a ballistic pelvis alone would imply an external
    // force during flight. Keep every ankle fixed during these corrections.
    constexpr int standardPasses = 24;
    const int limit = model.custom ? 3 * standardPasses : standardPasses;
    double gain = 1;
    for (int iteration = 0; iteration < limit; ++iteration) {
        if (!stance.bend(model, pose, bodyYaw)) return false;
        const Vec3 error = goal - centre(model, pose);
        if (length(error) < 1e-11) {
            world = pose;
            return true;
        }
        // A custom rig can carry most of its mass on the fixed ankle, pad
        // and toe. A translation of the mobile group then moves the whole
        // COM by only its mass fraction. Precondition slow solves by that
        // fraction and continue refitting the knees at each iteration.
        if (iteration + 1 == standardPasses && model.custom) {
            double fixed = 0;
            for (std::size_t j = 0; j < stance.count; ++j) {
                const auto i = stance.legs[j].pad;
                fixed += model.points[i-1].mass + model.points[i].mass + model.points[i+1].mass;
            }
            if (!(model.totalMass > fixed)) return false;
            gain = model.totalMass / (model.totalMass - fixed);
        }
        for (std::size_t i = 0; i < pose.count; ++i) {
            if (!stance.distal[i]) pose.joints[i].position = pose.joints[i].position + gain * error;
        }
    }
    return false;
}

namespace {
Vec3 centroid(const BodyModel& model, const PointVectors& points) noexcept {
    Vec3 result{};
    for (std::size_t i = 0; i < model.count; ++i) result = result + model.points[i].mass * points[i];
    return result / model.totalMass;
}
} // namespace

// Match the angular momentum averaged over the airborne reference. The
// instantaneous value just before release overweights the stationary feet.
bool launchPlan(const Controls& c, const Pose& start, PhysicsSettings& settings) noexcept {
    if (settings.movement == Movement::walk || !valid(c) || !valid(settings)) return false;
    BodyModel model;
    if (!compileBody(c.species, start, settings.loadScale, model)) return false;
    constexpr int intervals = 24;
    constexpr double release = launchPhase;
    constexpr double width = (1 - 2*release);
    PointVectors previous{};
    Vec3 sum{};
    for (int k = 0; k <= intervals; ++k) {
        auto input = c;
        input.phase = release + width * k / intervals;
        Pose p;
        PointVectors next{};
        if (!jumpTarget(input, settings, p) || p.duration != start.duration ||
            p.travel != start.travel || !bodyTargets(model, p, next)) return false;
        const auto com = centroid(model, next);
        for (std::size_t i = 0; i < model.count; ++i) {
            next[i] = next[i] - com;
            sum = sum + model.points[i].mass * cross(previous[i], next[i]);
        }
        previous = next;
    }
    auto candidate = settings;
    candidate.launch = LaunchGoal{sum / (width * start.duration), release * start.duration};
    if (!valid(candidate)) return false;
    settings = candidate;
    return true;
}

} // namespace af
