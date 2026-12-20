#include <af/material.hpp>

#include <array>
#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <utility>

namespace {
using namespace af;
constexpr auto nanValue = std::numeric_limits<double>::quiet_NaN();

void require(bool ok, const char* reason) {
    if (!ok) throw std::runtime_error(reason);
}

void near(double actual, double expected, const char* reason, double tolerance = 1e-10) {
    if (!(std::abs(actual - expected) <= tolerance)) {
        std::cerr << reason << " expected " << expected << " got " << actual << '\n';
        throw std::runtime_error(reason);
    }
}

void checkEnergy(const Strap& s) {
    const auto& x = s.state();
    near(x.elasticEnergy + x.hardeningEnergy + x.plasticLoss + x.fractureLoss, x.work, "strap work");
    require(x.tension >= 0 && s.interval().impulse >= 0, "compressive tension");
}

void loadingHistory() {
    Strap s;
    constexpr double dt = 1.0 / 120;
    require(s.advance(1, .010, dt), "initial load");
    const auto fresh = s;
    near(s.state().tension, 200, "initial tension");
    near(s.state().work, 1, "initial elastic energy");
    require(s.advance(2, .015, dt) && s.advance(3, .030, dt), "loading failed");
    near(s.state().tension, 450, "post-yield tangent");
    near(s.state().permanent, .0075, "permanent set");
    near(s.state().work, 7.875, "first loading work");
    near(s.state().elasticEnergy, 5.0625, "recoverable work");
    checkEnergy(s);

    const auto peak = s;
    require(s.advance(4, .020, dt), "unload");
    near(s.state().tension, 250, "unload slope");
    require(s.advance(5, -.005, dt), "shorten into slack");
    near(s.state().tension, 0, "slack tension");
    near(s.state().work, 2.8125, "unrecovered work");
    near(s.interval().impulse, .5 * 250 * dt * .5, "slack crossing impulse");
    require(s.advance(6, .010, dt), "reload");
    near(s.state().extension, fresh.state().extension, "same pose");
    near(s.state().tension, 50, "permanent set missing after reload");
    require(s.advance(7, .030, dt), "reload to maximum");
    near(s.state().permanent, peak.state().permanent, "spurious yield on reloading");
    near(s.state().work, peak.state().work, "replay work");
    checkEnergy(s);

    require(s.advance(8, .042, dt), "approach rupture");
    near(s.state().tension, 570, "pre-rupture tension");
    const auto before = s;
    require(s.advance(9, .048, dt), "cross rupture");
    const auto after = s;
    near(s.interval().breakFraction.value(), .5, "rupture fraction");
    near(s.state().brokenAt.value() - before.state().time, dt * .5, "rupture instant");
    near(s.interval().peakForce, 600, "limiting force");
    near(s.interval().impulse, 2.4375, "partial-interval impulse");
    near(s.state().permanent, .015, "plastic flow continued after rupture");
    near(s.state().work, 15.75, "rupture work");
    near(s.state().fractureLoss, 9, "elastic release budget");
    near(s.state().plasticLoss, 4.5, "plastic loss");
    near(s.state().hardeningEnergy, 2.25, "hardening storage");
    checkEnergy(s);

    // Seek to each side. Splitting at the event must preserve impulse and
    // work. At or after rupture a later pull cannot emit a second event.
    s = before;
    require(s.advance(9, .045, dt / 2), "event endpoint");
    near(s.interval().breakFraction.value(), 1, "event at right boundary");
    near(s.state().brokenAt.value(), after.state().brokenAt.value(), "seek time");
    near(s.interval().impulse, after.interval().impulse, "event split impulse");
    for (auto branch : {s, after}) {
        int events = branch.interval().breakFraction.has_value() ? 1 : 0;
        for (double x : {.048, 0., .050}) {
            require(branch.advance(branch.state().tick + 1, x, dt), "post-rupture advance");
            events += branch.interval().breakFraction.has_value();
            near(branch.state().tension, 0, "reattached without reset");
            near(branch.interval().impulse, 0, "double impulse on resume");
            near(branch.state().work, after.state().work, "post-rupture work");
            checkEnergy(branch);
        }
        require(events == 1, "duplicate separation");
    }

    s = before;
    require(!s.advance(8, .05, dt) && !s.advance(10, .05, dt) && !s.advance(9, nanValue, dt) &&
            !s.advance(9, .05, 0) && !s.reset({.stiffness = nanValue}) &&
            !s.reset({.ruptureExtension = .001}), "invalid strap input");
    require(!s.state().brokenAt && s.advance(9, .048, dt), "failed trial damaged checkpoint");
    near(s.interval().impulse, after.interval().impulse, "retry after invalid data");

    require(s.reset({.hardening = 0}) && s.advance(1, .030, dt), "perfect plasticity");
    near(s.state().tension, 300, "perfectly plastic limit");
    require(s.advance(2, .030, dt), "stationary endpoint");
    near(s.interval().impulse, 300 * dt, "zero-work holding impulse");
    checkEnergy(s);

    // Cross slack, yield and rupture in one interval at 1 m/s. The force
    // integral must equal the sum of any subdivision of this same path.
    require(s.reset({}) && s.advance(1, -.010, .010), "slack approach");
    auto split = s;
    require(s.advance(2, .050, .060), "single-step rupture");
    near(s.interval().impulse, 15.75, "slack-to-rupture impulse");
    double impulse = 0;
    for (int i = 1; i <= 60; ++i) {
        require(split.advance(i + 1, (i - 10) * .001, .001), "subdivided pull");
        checkEnergy(split);
        impulse += split.interval().impulse;
    }
    near(impulse, s.interval().impulse, "interval refinement changed impulse");
    near(split.state().brokenAt.value(), s.state().brokenAt.value(), "interval refinement changed event");
}

void fragments() {
    const RigidMotion parent{{2, 1, 3}, {}, {0, 0, 4}};
    std::array<RigidMotion, 2> pieces;
    require(splitPair(parent, {1, 1}, {.2, 0, 0}, pieces), "rigid split");
    near(pieces[0].velocity.y, -.4, "left fragment velocity");
    near(pieces[1].velocity.y, .4, "right fragment velocity");
    double energy = 0;
    Vec3 linear{}, angular{};
    constexpr double inertia = .003; // per piece about its own spin axis
    for (const auto& p : pieces) {
        energy += .5 * dot(p.velocity, p.velocity);
        linear = linear + p.velocity;
        angular = angular + cross(p.centre, p.velocity) + inertia * p.spin;
    }
    near(energy, .16, "orbital energy");
    near(length(linear), 0, "split linear momentum");
    near(length(angular - (2 * (inertia + .01)) * parent.spin), 0, "split angular momentum");

    const RigidMotion moving{{2, -1, 4}, {1, 3, -2}, {2, -1, .4}};
    require(splitPair(moving, {3, 1}, {.1, .3, -.4}, pieces), "asymmetric split");
    near(length(3 * pieces[0].centre + pieces[1].centre - 4 * moving.centre), 0, "split centroid");
    near(length(3 * pieces[0].velocity + pieces[1].velocity - 4 * moving.velocity), 0, "moving split");
    const auto original = pieces;
    require(!splitPair(parent, {1, 0}, {1, 0, 0}, pieces) &&
            !splitPair(parent, {1, 1}, {0, nanValue, 0}, pieces), "invalid split");
    near(length(original[0].velocity - pieces[0].velocity), 0, "partial fragment publication");
}

void drag() {
    const Triangle points{Vec3{}, Vec3{0, .4, 0}, Vec3{0, 0, .4}};
    const AirFlow wind{{5, 0, 0}};
    AirLoad f;
    require(triangleDrag(points, {}, wind, f), "stationary triangle");
    near(f.force.x, 1.2, "broadside load");
    const Vec3 centroid{0, .4 / 3, .4 / 3};
    near(length(f.moment - cross(centroid, f.force)), 0, "centre of pressure");
    auto flipped = points;
    std::swap(flipped[1], flipped[2]);
    require(triangleDrag(flipped, {}, wind, f), "winding");
    near(f.force.x, 1.2, "winding-dependent force");
    require(triangleDrag(points, {}, {{0, 5, 0}}, f), "edgewise wind");
    near(length(f.force), 0, "tangential wind");
    require(triangleDrag(points, {wind.velocity, wind.velocity, wind.velocity}, wind, f), "co-motion");
    near(length(f.force), 0, "relative wind");
    require(triangleDrag(points, {}, {{-10, 0, 0}}, f), "reverse wind");
    near(f.force.x, -4.8, "signed quadratic scaling");
    require(!triangleDrag(points, {}, {.density = -1}, f), "negative density");
    near(f.force.x, -4.8, "invalid flow mutated force");
    require(triangleDrag({}, {}, wind, f), "zero area");
    near(length(f.force), 0, "degenerate triangle");

    // Section 5.3. A supported 2 kg test plate with A = .08 m^2 has
    // beta = .024 /m. Check semi-implicit integration against exact travel.
    double previous = 1;
    for (int hz : {60, 120, 240}) {
        double x = 0;
        Vec3 v{5 - std::expm1(.024) / .024, 0, 0};
        for (int i = 0; i < hz; ++i) {
            require(triangleDrag(points, {v, v, v}, wind, f), "rail trial");
            v = v + f.force / (2 * hz);
            x += v.x / hz;
        }
        const auto error = std::abs(x - 4);
        require(error < .51 * previous, "rail failed to converge");
        previous = error;
    }
    near(previous, .000051201, "240 Hz rail error", 1e-9);
}

double cape(int refinement) {
    const CapeGrid grid{6 * refinement, 8 * refinement};
    HingedCape panel;
    require(panel.reset(grid), "cape grid");
    double sum = 0;
    for (int j = 0; j <= grid.rows; ++j) {
        for (int i = 0; i <= grid.columns; ++i) sum += panel.nodeMass(i, j).value();
    }
    near(sum, .12, "resolution changed mass");
    near(panel.mass(), sum, "mass partition");
    near(panel.mass() * 9.81, 1.1772, "cape weight");
    near(panel.nodeMass(0, 0).value(), .000625 / (refinement * refinement), "corner mass");
    near(panel.nodeMass(1, 1).value(), .0025 / (refinement * refinement), "interior mass");
    require(!panel.nodeMass(-1, 0) && !panel.nodeMass(grid.columns + 1, 0), "invalid node mass");
    constexpr double dt = 1.0 / 240;
    const AirFlow gust{{4, 0, 0}};
    require(panel.advance(1, gust, dt), "first gust");
    near(panel.state().air.force.x, 4.608, "resolution changed force");
    near(panel.state().air.moment.y, -1.8432, "resolution changed hinge moment");
    near(panel.state().rate, 72 * dt, "duplicated gust or incorrect inertia");
    const auto first = panel;
    require(!panel.advance(1, gust, dt) && !panel.advance(3, gust, dt) &&
            !panel.advance(2, {{nanValue, 0, 0}}, dt) && !panel.reset({.columns = 0}) &&
            !panel.advance(2, {{1000, 0, 0}}, dt) && !panel.reset({.rows = 257}),
            "invalid cape update");
    near(panel.state().rate, first.state().rate, "rejected step mutated cape");
    for (int i = 2; i <= 24; ++i) require(panel.advance(i, gust, dt), "gust response");
    const auto checkpoint = panel;
    require(panel.advance(25, {}, dt), "gust ceased");
    require(panel.state().angle > checkpoint.state().angle && panel.state().rate < checkpoint.state().rate,
            "missing inertial follow-through");
    require(panel.state().air.force.x < 0, "still air failed to oppose motion");
    for (int i = 26; i <= 240; ++i) require(panel.advance(i, {}, dt), "damped motion");
    const auto angle = panel.state().angle;
    require(angle < 0, "no restoring swing");
    panel = checkpoint;
    for (int i = 25; i <= 240; ++i) require(panel.advance(i, {}, dt), "restored motion");
    near(panel.state().angle, angle, "checkpoint replay");
    return angle;
}
} // namespace

int main() {
    try {
        loadingHistory();
        fragments();
        drag();
        const auto coarse = cape(1);
        const auto fine = cape(2);
        std::cout << "Cape angles after 1 s on 6x8 and 12x16 grids were " << coarse << ", " << fine << " rad\n";
        near(coarse, fine, "cape refinement", .01);
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
