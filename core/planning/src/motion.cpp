#include <af/motion.hpp>
#include <af/motion_limits.hpp>
#include <af/body.hpp>
#include <af/motion_math.hpp>
#include <af/ik.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <string_view>
#include <utility>

namespace af {
namespace {

using Name = std::string_view;
constexpr double turn = 6.283185307179586;

// A branch cursor is a value, never a reference into the growing pose.
struct Node {
    int id{-1};
    Vec3 point{};
};

struct Skeleton {
    Pose pose{};
    bool ok{true};

    Node add(Name name, Node parent, Vec3 offset, double radius,
             bool foot = false, bool planted = false) noexcept {
        const Vec3 point = parent.point + offset;
        if (!ok || pose.count >= pose.joints.size() || !finite(point) ||
            length(offset) < 1e-6 || !(radius > 0)) {
            ok = false;
            return {};
        }
        const auto index = pose.count++;
        pose.joints[index] = {name, parent.id, point, radius, foot, planted};
        return {static_cast<int>(index), point};
    }

    void grasp(Node grip, Prop kind, Vec3 axis, double size) noexcept {
        pose.prop = {kind, grip.id, normalized(axis), size};
        ok = ok && grip.id >= 0 && length(pose.prop.axis) > 0.99;
    }
};

// Elevation is an angle above horizontal. Positive yaw turns toward +Y.
Vec3 aim(double elevation, double yaw = 0) noexcept {
    const double horizontal = motion_math::cosine(elevation);
    return {horizontal * motion_math::cosine(yaw), horizontal * motion_math::sine(yaw), motion_math::sine(elevation)};
}

double ease(double t) noexcept {
    t = std::clamp(t, 0.0, 1.0);
    return t * t * t * (10 + t * (-15 + 6 * t));
}

// One authored beat with separate preparation, accent and recovery.
double pulse(double t, double start, double peak, double end) noexcept {
    return t < peak ? ease((t - start) / (peak - start))
                    : ease((end - t) / (end - peak));
}

struct Leg {
    double upper, lower;
    double ankleHeight, rake; // length, then angle from vertical at the pad
    double track, toe, clearance;
    double radius;
};

struct Walk {
    double seconds, travel, duty, foreDelay;
    double height, halfWidth, sway, bounce;
    double backLength, slope;
    Leg rear, front;
};

// Authored proxy proportions in metres. The longer stride presets need
// spare reach at both ends of stance, even when the torso twists.
constexpr Walk human{
    1.08, 1.06, .60, 0,  .933, .106, .036, .034,  .46, 1.49,
    {.466, .461, .082, .08, .092, .161, .119, .059}, {}};
constexpr Walk dinosaur{
    1.38, 1.51, .62, 0,  1.32, .237, .058, .034,  .98, .43,
    {.64, .625, .398, .51, .198, .312, .182, .098}, {}};
constexpr Walk crocodile{
    1.66, .429, .69, .25,  .257, .178, .024, .009,  1.018, -.015,
    {.23, .215, .057, .24, .369, .131, .068, .045},
    {.203, .192, .05, .18, .339, .108, .056, .042}};
constexpr Walk cheetah{
    .94, .794, .61, .22,  .679, .102, .019, .013,  .806, -.014,
    {.317, .294, .237, .56, .079, .101, .102, .045},
    {.318, .301, .169, .065, .081, .102, .095, .042}};
constexpr Walk giraffe{
    1.86, 2.173, .65, .13,  2.143, .21, .055, .024,  1.623, .155,
    {.876, .835, .789, .246, .182, .158, .204, .09},
    {1.02, .96, .698, .02, .174, .164, .231, .079}};
constexpr Walk elephant{
    2.12, 1.403, .72, .26,  1.817, .442, .034, .018,  2.01, .021,
    {.884, .823, .312, .175, .407, .228, .144, .192},
    {.911, .826, .313, .02, .418, .227, .131, .193}};

const Walk& gait(Species species) noexcept {
    switch (species) {
    case Species::human: return human;
    case Species::dinosaur: return dinosaur;
    case Species::crocodile: return crocodile;
    case Species::cheetah: return cheetah;
    case Species::giraffe: return giraffe;
    case Species::elephant: return elephant;
    }
    return human; // 'valid' screens out unknown species before dispatch.
}

struct Side {
    double sign;
    Name hip, knee, ankle, foot, toe;
    Name shoulder, elbow, wrist, hand, paw, claw;
    Name ear, horn, tusk, tuskTip;
};
constexpr std::array<Side, 2> sides{{
    {1, "Left hip", "Left knee", "Left ankle", "Left foot", "Left toe",
     "Left shoulder", "Left elbow", "Left wrist", "Left hand", "Left paw", "Left claw",
     "Left ear", "Left horn", "Left tusk", "Left tusk tip"},
    {-1, "Right hip", "Right knee", "Right ankle", "Right foot", "Right toe",
     "Right shoulder", "Right elbow", "Right wrist", "Right hand", "Right paw", "Right claw",
     "Right ear", "Right horn", "Right tusk", "Right tusk tip"}
}};

struct Motion {
    const Controls& control;
    const Walk& walk;
    double phase;
    double angle; // zero at mid-stance on the left rear
    double effort;
    double accent;
};

// During stance, the pad travels backwards by exactly one stride per
// cycle, cancelling root motion. During flight, add one smooth forward
// stride. Forward velocity and acceleration match at the boundaries.
// The sine-squared vertical arch starts and ends at rest.
void placeLeg(Skeleton& rig, const Motion& m, const Side& side, Node mount,
              double center, bool front) noexcept {
    const Walk& walk = m.walk;
    const Leg& leg = front ? walk.front : walk.rear;
    double t = m.phase - (front ? walk.foreDelay : 0) - (side.sign < 0 ? .5 : 0);
    if (t < 0) {
        t += 1;
    }
    const bool planted = t <= walk.duty;
    const double swing = planted ? 0 : (t - walk.duty) / (1 - walk.duty);
    const double lift = motion_math::sine(.5 * turn * swing);
    const double height = leg.clearance * m.control.lift * lift * lift;
    const double shift = rig.pose.travel * (.5 * walk.duty - t + ease(swing));
    const Vec3 pad{center + leg.ankleHeight * motion_math::sine(leg.rake) + shift,
                   side.sign * leg.track, height};
    const double rake = leg.rake + .19 * lift * lift;
    const Vec3 ankle = pad + Vec3{-motion_math::sine(rake), 0, motion_math::cosine(rake)} * leg.ankleHeight;

    // Crocodilian limbs splay laterally. In upright animals the elbow
    // folds backward and the knee folds forward, close to the XZ plane.
    const double splay = m.control.species == Species::crocodile ? 1.9 : .072;
    const Vec3 pole{front ? -1.0 : 1.0, splay * side.sign, 0};
    Vec3 bend;
    if (!solveTwoLink(mount.point, ankle, pole, leg.upper, leg.lower, bend)) {
        rig.ok = false;
        return;
    }
    const Node knee = rig.add(front ? side.elbow : side.knee, mount, bend - mount.point, leg.radius);
    const Node joint = rig.add(front ? side.wrist : side.ankle, knee, ankle - bend, leg.radius * .79);
    const Node sole = rig.add(front ? side.paw : side.foot, joint, pad - ankle, leg.radius * .71,
                              true, planted);
    rig.add(front ? side.claw : side.toe, sole, aim(walkToeElevation) * leg.toe, leg.radius * .64);
}

struct Body {
    Node pelvis, chest;
    double rearX, frontX;
};

Body torso(Skeleton& rig, const Motion& m) noexcept {
    const Walk& walk = m.walk;
    const bool upright = m.control.species == Species::human;
    const bool dino = m.control.species == Species::dinosaur;
    const bool croc = m.control.species == Species::crocodile;
    const double rearX = upright ? 0 : (dino ? -.19 : -.5 * walk.backLength * motion_math::cosine(walk.slope));
    const double frontX = rearX + walk.backLength * motion_math::cosine(walk.slope);
    const double sway = walk.sway * motion_math::cosine(m.angle);
    // Lengthening a human step lowers the pelvis slightly to leave knee
    // extension in reserve as the trailing ankle begins to lift.
    const double crouch = upright ? .018 * ease((m.control.stride - 1) / .2) : 0;
    const double drop = walk.bounce * (motion_math::cosine(2 * m.angle) - .5 * m.accent) - crouch;
    const Node pelvis = rig.add("Pelvis", {}, {rearX, sway, walk.height + drop}, walk.halfWidth * .68);

    const double lean = upright ? -.115 * m.accent : (dino ? .089 * m.accent : 0);
    const double pitch = walk.slope + lean + .012 * motion_math::sine(2 * m.angle);
    const double twist = (croc ? .072 : .022) * motion_math::sine(m.angle);
    const Node spine = rig.add("Spine", pelvis, aim(pitch, twist) * (.43 * walk.backLength),
                              walk.halfWidth * .76);
    const Node chest = rig.add("Chest", spine, aim(pitch, -twist * .35) * (.57 * walk.backLength),
                              walk.halfWidth * .94);
    return {pelvis, chest, rearX, frontX};
}

void limbs(Skeleton& rig, const Motion& m, const Body& body) noexcept {
    const bool upright = m.control.species == Species::human;
    const bool dino = m.control.species == Species::dinosaur;
    for (const auto& side : sides) {
        const double s = side.sign;
        const double twist = .113 * motion_math::sine(m.angle);
        const Vec3 hipAxis{-motion_math::sine(twist), motion_math::cosine(twist), 0};
        const Node hip = rig.add(side.hip, body.pelvis, hipAxis * (s * m.walk.halfWidth),
                                 m.walk.rear.radius);
        placeLeg(rig, m, side, hip, body.rearX, false);
        const double turnAngle = upright ? twist - .32 * m.accent : twist;
        const Vec3 shoulderAxis{motion_math::sine(turnAngle), motion_math::cosine(turnAngle), 0};
        const double width = upright ? .206 : m.walk.halfWidth;
        const Node shoulder = rig.add(side.shoulder, body.chest, shoulderAxis * (s * width),
                                      width * .27);
        if (!upright && !dino) {
            placeLeg(rig, m, side, shoulder, body.frontX, true);
            continue;
        }

        // A carried object fixes the acting arm's base posture; the free
        // arm continues to swing in opposition to its leg.
        const bool holding = s < 0 && m.control.acting;
        const double pendulum = s * motion_math::sine(m.angle) * m.control.stride;
        double upper = -.25 * turn + .36 * pendulum;
        double lower = upper + .41 + .13 * pendulum;
        if (dino) {
            upper = -1.71 + .17 * pendulum;
            lower = -.34 + .16 * pendulum;
        }
        if (holding) {
            upper = (dino ? -1.36 : -1.24) + .74 * m.accent + .038 * pendulum;
            lower = (dino ? -.36 : -.28) + 1.03 * m.accent;
        }
        const Node elbow = rig.add(side.elbow, shoulder, aim(upper) * (dino ? .243 : .305), .048);
        const Node wrist = rig.add(side.wrist, elbow, aim(lower) * (dino ? .232 : .273), .039);
        const Node hand = rig.add(side.hand, wrist, aim(lower) * .096, .041);
        if (holding) {
            if (dino) {
                rig.grasp(hand, Prop::stone, aim(1.32 + .31 * m.accent), .275);
            } else {
                rig.grasp(hand, Prop::sword, aim(.505 + 1.31 * m.accent, -.12), .802);
            }
        }
    }
}

struct Tail {
    double length, base, tip; // arc length and endpoint elevations
    double radius, wave;
};

void tail(Skeleton& rig, const Motion& m, Node pelvis, Tail style) noexcept {
    constexpr std::array<Name, 8> names{
        "Tail 1", "Tail 2", "Tail 3", "Tail 4", "Tail 5", "Tail 6", "Tail 7", "Tail tip"};
    Node joint = pelvis;
    for (std::size_t i = 0; i < names.size(); ++i) {
        const double u = static_cast<double>(i) / (names.size() - 1);
        const double lag = m.angle - 3.7 * u;
        const double yaw = .5 * turn + style.wave * motion_math::sine(lag) * (.55 + u);
        const double elevation = style.base + (style.tip - style.base) * u +
                                 .055 * motion_math::sine(lag - .4) - .09 * m.accent * (1 - u);
        joint = rig.add(names[i], joint, aim(elevation, yaw) * (style.length / names.size()),
                        style.radius * (1 - .78 * u));
    }
}

void humanHead(Skeleton& rig, const Motion& m, Node chest) noexcept {
    const Node neck = rig.add("Neck", chest, aim(1.51 - .13 * m.accent) * .114, .057);
    const Node head = rig.add("Head", neck, aim(1.48) * .143, .101);
    rig.add("Face", head, aim(-.105 - .13 * m.accent, .055 * motion_math::sine(m.angle)) * .102, .039);
}

void dinosaurHead(Skeleton& rig, const Motion& m, Node chest) noexcept {
    const double tilt = .19 * m.accent + .037 * motion_math::cosine(2 * m.angle);
    const Node neck = rig.add("Neck", chest, aim(.97 - tilt) * .322, .146);
    const Node head = rig.add("Head", neck, aim(.42 - tilt) * .281, .183);
    rig.add("Snout", head, aim(-.26 - tilt) * .471, .136);
    const Node hinge = rig.add("Hinge", head, {0, 0, -.157}, .087);
    rig.add("Jaw", hinge, aim(-.25 - tilt) * .437, .069);
}

void crocodileHead(Skeleton& rig, const Motion& m, Node chest) noexcept {
    // A short, sideways shake travels from the neck to the snout.
    const double shake = .59 * m.effort * motion_math::sine(2 * turn * m.phase) *
                         pulse(m.phase, .04, .48, .93);
    const double yaw = shake - .08 * motion_math::sine(m.angle);
    const double lift = .135 * m.accent;
    const Node neck = rig.add("Neck", chest, aim(.148 + lift, yaw * .63) * .189, .121);
    const Node head = rig.add("Head", neck, aim(.106 + lift, yaw) * .178, .134);
    rig.add("Snout", head, aim(-.112 + lift, yaw) * .413, .078);
    const Node hinge = rig.add("Hinge", head, {0, 0, -.08}, .046);
    const Node jaw = rig.add("Jaw", hinge, aim(-.131 + lift, yaw) * .398, .042);
    if (m.control.acting) {
        rig.grasp(jaw, Prop::fish, aim(-.171, yaw - 1.47), .209);
    }
}

void cheetahHead(Skeleton& rig, const Motion& m, Node chest) noexcept {
    // Dip to secure the fish before lifting, then settle back into stride.
    const double dip = pulse(m.phase, .02, .24, .42);
    const double lift = .56 * m.accent - .45 * m.effort * dip;
    const Node neck = rig.add("Neck", chest, aim(.55 + lift) * .199, .073);
    const Node head = rig.add("Head", neck, aim(.33 + lift) * .154, .107);
    const double pitch = -.31 + lift + .045 * motion_math::cosine(2 * m.angle);
    rig.add("Snout", head, aim(pitch) * .148, .056);
    for (const auto& side : sides) {
        rig.add(side.ear, head, {-.016, side.sign * .075, .103}, .028);
    }
    const Node jaw = rig.add("Jaw", head, aim(pitch - .47) * .133, .045);
    if (m.control.acting) {
        rig.grasp(jaw, Prop::fish, aim(-.74 + lift, -1.01), .183);
    }
}

void giraffeHead(Skeleton& rig, const Motion& m, Node chest) noexcept {
    const double pull = m.effort * pulse(m.phase, .39, .64, .99);
    const double tilt = -.39 * m.accent + .19 * pull + .016 * motion_math::sine(2 * m.angle);
    const Node base = rig.add("Neck base", chest, aim(1.06 + tilt) * .651, .189);
    const Node neck = rig.add("Neck", base, aim(1.18 + tilt) * .61, .146);
    const Node head = rig.add("Head", neck, aim(1.06 + tilt) * .573, .132);
    for (const auto& side : sides) {
        rig.add(side.horn, head, {-.033, side.sign * .077, .204}, .034);
        rig.add(side.ear, head, {-.084, side.sign * .225, .079}, .057);
    }
    rig.add("Snout", head, aim(-.29 + tilt) * .451, .109);
    const Node jaw = rig.add("Jaw", head, aim(-.51 + tilt) * .462, .071);
    if (m.control.acting) {
        rig.grasp(jaw, Prop::grass, aim(-.79 + tilt, -.27), .394);
    }
}

void elephantHead(Skeleton& rig, const Motion& m, Node chest) noexcept {
    const Node neck = rig.add("Neck", chest, aim(.39 + .08 * m.accent) * .408, .313);
    const Node head = rig.add("Head", neck, aim(.19 + .18 * m.accent) * .531, .531);
    for (const auto& side : sides) {
        const double yaw = (1.79 + .19 * motion_math::cosine(m.angle)) * side.sign;
        rig.add(side.ear, head, aim(-.34, yaw) * .734, .243);
        const Node tusk = rig.add(side.tusk, head, {.325, side.sign * .225, -.436}, .083);
        rig.add(side.tuskTip, tusk, aim(.136, .19 * side.sign) * .586, .057);
    }

    constexpr std::array<Name, 8> names{
        "Trunk 1", "Trunk 2", "Trunk 3", "Trunk 4", "Trunk 5", "Trunk 6", "Trunk 7", "Trunk tip"};
    constexpr std::array<double, 8> bend{-.39, -.97, -1.24, -1.28, -1.13, -.92, -.48, .21};
    Node joint = head;
    for (std::size_t i = 0; i < names.size(); ++i) {
        const double u = static_cast<double>(i) / (names.size() - 1);
        const double curl = m.effort * pulse(m.phase, .05 + .13 * u, .39 + .15 * u, 1);
        const double swing = .108 * motion_math::sine(m.angle - 1.6 * u);
        const Vec3 axis = aim(bend[i] + (.21 + .88 * u) * curl, swing);
        joint = rig.add(names[i], joint, axis * .246, .171 - .081 * u);
    }
    if (m.control.acting) {
        rig.grasp(joint, Prop::tree, aim(.64 + .85 * m.accent), 1.35);
    }
}

} // namespace

bool describeRig(Species species, RigDesign& out) {
    constexpr const char* names[]{"Human", "Dinosaur", "Crocodile", "Cheetah", "Giraffe", "Elephant"};
    Pose pose;
    BodyModel body;
    Controls request{species};
    request.acting = true;
    if (!sample(request, pose) || !compileBody(species, pose, 1, body)) return false;
    RigDesign result;
    result.name = names[static_cast<std::size_t>(species)];
    result.grip = pose.prop.joint;
    result.bones.reserve(pose.count);
    for (std::size_t i = 0; i < pose.count; ++i) {
        const auto& joint = pose.joints[i];
        result.bones.push_back({std::string(joint.name), joint.parent, static_cast<int>(i),
                                {}, joint.radius, body.points[i].mass});
    }
    if (!validRig(species, result)) return false;
    out = std::move(result);
    return true;
}

bool sample(const Controls& controls, Pose& out) noexcept {
    if (!valid(controls)) {
        return false;
    }
    const Walk& walk = gait(controls.species);
    const double phase = controls.phase == 1 ? 0 : controls.phase;
    const double effort = controls.acting ? controls.action : 0;
    // The sword rises slowly then cuts quickly. Other actions have a more
    // gradual release. No beat survives the loop boundary.
    const double beat = controls.species == Species::human ? pulse(phase, .04, .43, .66)
                                                          : pulse(phase, .03, .47, .96);
    const Motion motion{controls, walk, phase, turn * (phase - .5 * walk.duty), effort, effort * beat};
    Skeleton rig;
    const auto mass = planning_detail::supportMass(controls.species, controls.design);
    rig.pose.travel = walk.travel * controls.stride * mass.stride;
    rig.pose.duration = walk.seconds;
    const Body body = torso(rig, motion);
    limbs(rig, motion, body);
    if (!rig.ok) {
        return false;
    }
    switch (controls.species) {
    case Species::human:
        humanHead(rig, motion, body.chest);
        break;
    case Species::dinosaur:
        dinosaurHead(rig, motion, body.chest);
        tail(rig, motion, body.pelvis, {2.31, -.31, -.018, .217, .145});
        break;
    case Species::crocodile:
        crocodileHead(rig, motion, body.chest);
        tail(rig, motion, body.pelvis, {1.32, -.159, .054, .134, .31});
        break;
    case Species::cheetah:
        cheetahHead(rig, motion, body.chest);
        tail(rig, motion, body.pelvis, {.949, -.776, .232, .054, .225});
        break;
    case Species::giraffe:
        giraffeHead(rig, motion, body.chest);
        tail(rig, motion, body.pelvis, {1.102, -1.06, -1.46, .061, .281});
        break;
    case Species::elephant:
        elephantHead(rig, motion, body.chest);
        tail(rig, motion, body.pelvis, {1.296, -1.04, -1.48, .083, .193});
        break;
    }
    if (!rig.ok) {
        return false;
    }
    if (controls.design) return bindDesign(controls.species, controls.design, rig.pose, out);
    out = rig.pose;
    return true;
}

} // namespace af
