#include <af/tool.hpp>

#include <cmath>
#include <iomanip>
#include <iostream>
#include <limits>
#include <numbers>
#include <stdexcept>

namespace {
using namespace af;
using namespace af::tool;
constexpr double pi = std::numbers::pi;

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

void near(Vec3 v, Vec3 expected, const char* message) {
    require(length(v - expected) < 1e-9, message);
}

void trajectory() {
    const Throw shot;
    auto release = sample(shot, 0).value();
    auto quarter = sample(shot, .25).value();
    auto apex = sample(shot, .5).value();
    auto end = sample(shot, 1).value();
    near(release.body.point(shot.grip), {.15, 0, 1}, "release grip");
    near(release.velocityAt(shot.grip), {4, 0, 4.905 + .3 * pi}, "release speed");
    near(quarter.body.point(shot.grip), {1, 0, 2.0696875}, "quarter turn");
    near(quarter.velocityAt(shot.grip), {4 - .3 * pi, 0, 2.4525}, "quarter velocity");
    near(apex.body.point(shot.grip), {1.85, 0, 2.22625}, "inverted grip");
    near(apex.velocityAt(shot.grip), {4, 0, -.3 * pi}, "descending grip");
    near(end.body.point(shot.grip), {4.15, 0, 1}, "arrival grip");
    near(end.velocityAt(shot.grip), {4, 0, -4.905 + .3 * pi}, "arrival velocity");
    near(release.body.x, end.body.x, "equal endpoint orientations");
    require(end.angle == 2 * pi && sample({.turns = -2}, 1).value().angle == -4 * pi, "lost winding");

    const auto corner = sample(shot, 11.0 / 24).value().body.point({-.2, 0, .1});
    near(corner, {2.00063659408, 0, 2.06937798335}, "obstructing corner");
    require(std::abs(apex.body.point({0, 0, .1}).z - 2.1 - .02625) < 1e-10, "apex clearance");
    const auto hit = sweep(shot, {}).value();
    // First contact precedes the corner entering the panel. Independently
    // solve local X = -0.2 for the panel's upper-left edge in the box frame.
    constexpr double contact = .4539531321467116;
    require(hit.result == Sweep::Result::hit && hit.clearUntil <= contact &&
            hit.witnessTime >= contact && hit.witnessTime - hit.clearUntil < 1e-8, "first impact");
    const auto local = relative(sample(shot, hit.witnessTime).value().body, Frame{{1.99, 0, 2.1}}).value();
    require(std::abs(local.origin.x + .2) < 1e-8 && std::abs(local.origin.z) < .1, "edge witness");
    require(sweep({.turns = 0}, {}).value().result == Sweep::Result::clear, "omitted turn control");
    require(sweep({.duration = 1.05}, {}).value().result == Sweep::Result::clear, "longer flight");
    require(sweep(shot, {-.1, .1}).value().witnessTime == 0, "initial overlap");
    std::cout << std::setprecision(12) << "First contact [" << hit.clearUntil << ", "
              << hit.witnessTime << "] s, corner z " << corner.z << " m\n";
}

void stopping() {
    const Throw shot;
    const auto pin = capture(shot, Constraint::pin).value();
    const auto weld = capture(shot, Constraint::weld).value();
    near(pin.velocity + cross(pin.angular, shot.grip), {}, "moving pin");
    near(pin.angular, {0, -21.45880225837, 0}, "pin momentum");
    near(pin.impulse, {-8, 0, 3.37235932249}, "pin reaction");
    require(std::abs(pin.coupleY) < 1e-12 && std::abs(pin.beforeJ - 40.7169986267) < 1e-8 &&
            std::abs(pin.afterJ - 18.0354742793) < 1e-8, "pin energy or couple");
    near(weld.impulse, {-8, 0, 9.81}, "weld reaction");
    require(std::abs(weld.coupleY - 1.68093951024) < 1e-9 && weld.afterJ == 0, "missing weld couple");
    std::cout << "Pin residual " << pin.afterJ << " J, weld couple " << weld.coupleY << " N m s\n";
}

void calibration() {
    // Chapter 29 forward-aligned axes, before any automatic GLB conversion.
    const Frame godot{{}, {0, 0, -1}, {-1, 0, 0}, {0, 1, 0}};
    const Frame unreal{{}, {1, 0, 0}, {0, -1, 0}, {0, 0, 1}};
    const Vec3 start{.35, 0, 1.1}, wrist{.45, 0, 1.4}, grip = wrist + Vec3{.10, 0, 0};
    const Vec3 marker = grip + Vec3{0, .05, 0};
    near(godot.point(start), {0, 1.1, -.35}, "Godot start");
    near(godot.point(wrist), {0, 1.4, -.45}, "Godot wrist");
    near(godot.point(grip), {0, 1.4, -.55}, "Godot grip");
    near(godot.point(marker), {-.05, 1.4, -.55}, "Godot lateral sign");
    near(100 * unreal.point(start), {35, 0, 110}, "Unreal start");
    near(100 * unreal.point(wrist), {45, 0, 140}, "Unreal wrist");
    near(100 * unreal.point(grip), {55, 0, 140}, "Unreal grip");
    near(100 * unreal.point(marker), {55, -5, 140}, "Unreal lateral sign");

    const auto release = sample({}, 0).value();
    const auto r = Throw{}.grip;
    near(cross(godot.axial(release.angular), godot.direction(r)), {0, .3 * pi, 0}, "Godot spin");
    near(cross(unreal.axial(release.angular), 100 * unreal.direction(r)), {0, 0, 30 * pi}, "Unreal spin");
    require(cross(unreal.direction(release.angular), unreal.direction(r)).z < 0, "reflection control");
    near(godot.direction({4, 0, 0}) * (.5 / 2), {0, 0, -1}, "4 N on 2 kg for half a second");

    const Frame bindHead{{0, 0, 1.4}}, bindBody{{.15, 0, 1.4}};
    const auto offset = relative(bindBody, bindHead).value();
    const Frame rig{{4, -2, .3}, {0, 1, 0}, {-1, 0, 0}, {0, 0, 1}};
    const Frame parent{{0, 0, 1.4}, {0, 0, 1}, {0, 1, 0}, {-1, 0, 0}};
    const auto body = compose(rig, bindBody).value();
    const auto head = relative(rig, compose(body, offset).value()).value();
    const auto child = relative(parent, head).value();
    const auto world = compose(rig, compose(parent, child).value()).value();
    near(world.origin, {4, -2, 1.7}, "head and COM confused");
    near(world.point({.3, 0, 0}), {4, -1.7, 1.7}, "30 cm arm");
    near(world.point({.55, .05, 0}), {3.95, -1.45, 1.7}, "marker or extra root motion");
    require(length(rig.point(world.origin) - world.origin) > 1, "double-root control");
}

void rejection() {
    constexpr double nan = std::numeric_limits<double>::quiet_NaN();
    require(!sample({}, nan) && !sample({}, -1) && !sample({}, 1.1), "time bounds");
    require(!capture({.mass = 0}, Constraint::pin) && !capture({}, static_cast<Constraint>(9)), "bad capture");
    require(!sweep({.duration = 0}, {}) && !sweep({}, {2, 1}) && !sweep({}, {.top = nan}), "bad sweep");
    const Frame scaled{{}, {2, 0, 0}};
    require(!compose({}, scaled) && !relative(scaled, {}), "scale treated as rigid");
}
} // namespace

int main() try {
    trajectory();
    stopping();
    calibration();
    rejection();
    return 0;
} catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
}
