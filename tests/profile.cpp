#include <af/ik.hpp>
#include <af/profile.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <limits>
#include <numbers>
#include <stdexcept>

namespace {
using af::Vec3;
using namespace af::profile;
constexpr double rad = std::numbers::pi / 180;
constexpr Vec3 down{0, 0, -1};
constexpr Vec3 gripOffset{0.10, 0, 0};

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

void near(double actual, double expected, double tolerance, const char* label) {
    if (!(std::abs(actual - expected) <= tolerance)) {
        std::cerr << label << " measured " << actual << ", expected " << expected << '\n';
        throw std::runtime_error(label);
    }
}

struct Channels {
    double x, z, trunk, shoulder, elbow, wrist, head, freeArm;
};

constexpr Channels lift[] = {
#include "../fixtures/profile/lift.inc"
};
static_assert(std::size(lift) == 91);

Vec3 along(double degrees, double distance) {
    return {distance * std::cos(degrees * rad), 0, distance * std::sin(degrees * rad)};
}

double angle(Vec3 v) {
    return std::atan2(v.z, v.x) / rad;
}

Vec3 shoulder(const Channels& c) {
    return Vec3{c.x, 0, c.z} + along(90 + c.trunk, 0.50);
}

Vec3 grip(const Channels& c) {
    const double upper = c.trunk + c.shoulder;
    const double lower = upper + c.elbow;
    return shoulder(c) + along(upper, 0.30) + along(lower, 0.25) + along(lower + c.wrist, 0.10);
}

Channels bindArm(Channels body, Vec3 pin) {
    const Vec3 root = shoulder(body);
    const Vec3 wrist = pin - gripOffset;
    Vec3 elbow;
    require(af::solveTwoLink(root, wrist, down, 0.30, 0.25, elbow), "unreachable human wrist");
    const double upper = angle(elbow - root);
    const double lower = angle(wrist - elbow);
    body.shoulder = upper - body.trunk;
    body.elbow = lower - upper;
    body.wrist = -lower;
    return body;
}

// Chapter 62.6 uses the same hesitant body with an uninterrupted working
// hand in its control take. Quantize *after* IK to match the source precision.
Channels evenControl(double f) {
    const auto ease = [f](double a, double b) {
        return sample({}, (f - a) / (b - a)).value();
    };
    const double retreat = ease(0, 28) - ease(28, 66);
    const double trunk = -4 * ease(0, 24) + 3 * ease(24, 40) - 2 * ease(40, 72);
    const double amount = ease(0, 60);
    auto c = bindArm({-0.03 * retreat, 0.90 - 0.02 * retreat, trunk, 0, 0, 0, 0, 0},
                     {0.35 + 0.20 * amount, 0, 1.10 + 0.30 * amount});
    c.x = std::round(c.x * 1e4) / 1e4;
    c.z = std::round(c.z * 1e4) / 1e4;
    const auto rounded = [](double a) { return std::round(a * 100) / 100; };
    c.trunk = rounded(c.trunk);
    c.shoulder = rounded(c.shoulder);
    c.elbow = rounded(c.elbow);
    c.wrist = rounded(c.wrist);
    return c;
}

Clock testLift() {
    std::array<Vec3, std::size(lift)> poses{};
    for (std::size_t i = 0; i < poses.size(); ++i) {
        poses[i] = grip(lift[i]);
        if (i >= 60) {
            require(length(poses[i] - Vec3{0.55, 0, 1.40}) < 0.0002, "arrival hold drift");
        }
    }
    near(poses[21].x, 0.373995, 1e-6, "grip x");
    near(poses[21].z, 1.135983, 1e-6, "grip z");
    const auto active = std::span{poses}.first<61>();
    const auto fit = fitLine(active, 0.0001).value();
    const auto clock = fit.selected.clock;
    near(clock.stop * 60, 18, 1e-10, "check begins");
    near(clock.restart * 60, 24, 1e-10, "check ends");
    near(clock.amount, 0.11999414, 1e-7, "check progress");
    near(fit.selected.rms, 0.00004129, 1e-8, "fit RMS");
    near(fit.maxDeviation, 0.000108, 1e-6, "perpendicular error");
    near(fit.noDwell.rms, 0.004100, 1e-6, "instant check RMS");
    near(fit.even.rms, 0.071556, 1e-6, "single rise RMS");
    require(fitLine(active, 0.1).value().selected.clock.stop == 1,
            "uncertainty should favour single rise");

    std::array<Vec3, 61> even{};
    for (std::size_t i = 0; i < even.size(); ++i) {
        const auto body = evenControl(static_cast<double>(i));
        near(body.x, lift[i].x, 1e-9, "control pelvis x");
        near(body.z, lift[i].z, 1e-9, "control pelvis z");
        near(body.trunk, lift[i].trunk, 1e-9, "control trunk");
        even[i] = grip(body);
    }
    const auto control = fitLine(even).value();
    near(control.even.rms, 0.0000412, 1e-7, "control RMS");
    near(std::min(control.noDwell.rms, control.dwell.rms), 0.002327, 1e-6, "control pair RMS");
    require(control.selected.clock.stop == 1, "false hold on the even control");
    std::cout << "91 poses, check " << clock.stop * 60 << '-' << clock.restart * 60
              << " at " << clock.amount * 100 << "%, RMS " << fit.selected.rms * 1000
              << " mm, even control RMS " << control.even.rms * 1000 << " mm\n";

    // Turn the XZ plane onto YZ, reflect height, change metres to centimetres
    // and translate the origin. Timing should survive all these operations.
    for (auto& p : active) p = {4, 7 + 100 * p.x, 2 - 100 * p.z};
    const auto transformed = fitLine(active).value().selected;
    near(transformed.clock.stop, clock.stop, 1e-12, "transformed stop");
    near(transformed.clock.restart, clock.restart, 1e-12, "transformed restart");
    near(transformed.clock.amount, clock.amount, 1e-12, "transformed progress");
    near(transformed.rms, 100 * fit.selected.rms, 1e-12, "transformed RMS");
    return clock;
}

void testCrank(Clock clock) {
    // Use chapter 64.4's editable rounded handle only after blind extraction.
    clock.amount = std::round(clock.amount * 100) / 100;
    const Vec3 pivot{0.29, 0, 1.02};
    const Vec3 pin = pivot + along(90 - 60 * sample(clock, 0.35).value(), 0.30);
    const auto human = bindArm(lift[21], pin);
    near(human.shoulder, -66.52, 0.01, "crank shoulder");
    near(human.elbow, 131.83, 0.01, "crank elbow");
    near(human.wrist, -61.37, 0.01, "crank wrist");
    near(length(grip(human) - pin), 0, 1e-12, "human pin contact");

    const Vec3 machinePivot{0.40, 0, 0};
    const Vec3 base{0.09, 0, 0};
    const auto machinePin = [machinePivot](double degrees) {
        return machinePivot + along(90 - degrees, 0.30);
    };
    Vec3 elbow{1, 2, 3};
    require(!af::solveTwoLink({}, machinePin(60), down, 0.35, 0.25, elbow),
            "original mount should fail at the end");
    near(length(elbow - Vec3{1, 2, 3}), 0, 0, "failure changed joint");
    require(af::solveTwoLink({}, machinePin(27.27), down, 0.35, 0.25, elbow) &&
            !af::solveTwoLink({}, machinePin(27.28), down, 0.35, 0.25, elbow),
            "original mount reach boundary");

    // Chapter 64.8. Bake 50 Hz scalar keys, then check contact and intended
    // trajectory independently at 40 subdivisions of every key interval.
    struct Key { double crank, first, bend; };
    std::array<Key, 76> keys{};
    for (std::size_t i = 0; i < keys.size(); ++i) {
        const double phase = static_cast<double>(i) / 75;
        const double crank = 60 * sample(clock, phase, Restart::plateau).value();
        const Vec3 target = machinePin(crank);
        require(af::solveTwoLink(base, target, down, 0.35, 0.25, elbow), "shifted mount failed");
        const double first = angle(elbow - base);
        keys[i] = {crank, first, angle(target - elbow) - first};
        if (phase >= clock.stop && phase <= clock.restart) {
            near(crank, 7.2, 1e-12, "retimed check");
        }
    }
    near(keys.back().first, 5.58, 0.01, "machine first link");
    near(keys.back().bend, 22.07, 0.01, "machine bend");
    double maxGap = 0, maxError = 0;
    for (std::size_t i = 0; i + 1 < keys.size(); ++i) {
        const auto a = keys[i], b = keys[i + 1];
        for (int j = 0; j <= 40; ++j) {
            const double t = j / 40.0;
            const double first = std::lerp(a.first, b.first, t);
            const double bend = std::lerp(a.bend, b.bend, t);
            const Vec3 tool = base + along(first, 0.35) + along(first + bend, 0.25);
            const double phase = (static_cast<double>(i) + t) / 75;
            const double goal = 60 * sample(clock, phase, Restart::plateau).value();
            maxGap = std::max(maxGap, length(tool - machinePin(std::lerp(a.crank, b.crank, t))));
            maxError = std::max(maxError, length(tool - machinePin(goal)));
        }
    }
    near(maxGap, 0.00000657, 1e-8, "baked pin contact");
    near(maxError, 0.00010598, 1e-8, "baked pin path");
    std::cout << "50 Hz crank, max contact gap " << 1000 * maxGap
              << " mm, max path error " << 1000 * maxError << " mm\n";
}

void testInvalidInput() {
    const double nan = std::numeric_limits<double>::quiet_NaN();
    std::array<Vec3, 5> points{};
    require(!fitLine(points), "degenerate path");
    points.back().x = 1;
    require(!fitLine(points, -1) && !fitLine(points, nan), "invalid uncertainty");
    points[1].y = nan;
    require(!fitLine(points), "non-finite track");
    std::array<Vec3, maxSamples + 1> tooLong{};
    tooLong.back().x = 1;
    require(!fitLine(tooLong) && !fitLine({}), "unsupported track size");
    require(!sample({}, nan) && !sample({0.5, 0.4, 0.3}, 0.2) &&
            !sample({0.5, 1, 0.5}, 0.9) && !sample({0.1, 0.4, nan}, 0.2), "invalid clock");
}
} // namespace

int main() try {
    testInvalidInput();
    testCrank(testLift());
    return 0;
} catch (const std::exception& error) {
    std::cerr << "Profile regression failed: " << error.what() << '\n';
    return 1;
}
