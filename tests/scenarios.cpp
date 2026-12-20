#include <af/experiments.hpp>

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;

void check(bool ok, const char* reason) {
    if (!ok) throw std::runtime_error(reason);
}

void near(double value, double expected, const char* reason) {
    check(std::abs(value - expected) < 1e-8, reason);
}

ExperimentTrace run(int kind, double value) {
    ExperimentTrace trace{};
    check(experiment(kind, value, trace), "experiment rejected");
    for (const auto& s : trace)
        check(std::isfinite(s.a) && std::isfinite(s.b) && std::isfinite(s.c), "nonfinite sample");
    return trace;
}

void catchTrace() {
    const auto level = run(0, 0);
    near(level.front().a, 3.6, "left impact");
    near(level.front().b, 2.4, "right impact");
    const auto late = run(0, 3);
    near(late.front().a, 0, "early left support");
    near(late.front().b, 96.0 / 43, "first palm impulse");
    near(late.front().c, 120.0 / 43, "first spin");
    check(late[41].a == 0 && late[42].a > 3.6, "3 mm contact time");
    near(late[42].c, 0, "remaining spin");
    for (std::size_t i = 0; i < level.size(); ++i) {
        const double t = static_cast<double>(i) / (240 * 120);
        near(level[i].a + level[i].b, 6 + 3 * 9.81 * t, "incomplete support integral");
        near(late[i].c * .36, .45 * late[i].b - .30 * late[i].a, "angular impulse");
        if (i > 0)
            check(late[i].a >= late[i-1].a && late[i].b >= late[i-1].b, "impulse decreased");
    }
    near(late.back().a, level.back().a, "final left impulse");
    near(late.back().b, level.back().b, "final right impulse");
}

void doorAndReach() {
    const auto half = run(1, 50);
    near(half[67].a, 30, "door early capacity change");
    near(half[68].a, 20, "door delayed capacity change");
    near(half[68].c, 30, "lost door request");
    near(half[80].b, 20.0 / 3, "second hand ramp");
    near(half[84].a + half[84].b, 30, "missing second hand");
    near(half[96].a + half[96].b, 0, "door release");
    near(run(1, 75)[84].b, 0, "unneeded compensation");
    near(run(1, 0)[68].a, 0, "zero retained capacity");

    const auto loaded = run(2, 1);
    near(loaded[80].a, 13.32525, "loaded shoulder");
    near(loaded[80].c, 4.80145, "loaded elbow");
    near(loaded[95].b, 14.5, "early cable change");
    near(loaded[96].a - loaded[96].b, .32525, "frame 72 shortage");
    near(loaded.back().a - run(2, 0).back().a, 9.81 * .55, "payload contribution");
}

void strapAndCape() {
    const auto strap = run(3, 30);
    near(strap[20].a, 200, "fresh extension");
    near(strap[60].a, 450, "peak tension");
    near(strap[100].a, 50, "unload history");
    near(strap[100].c, strap[20].c, "history positions disagree");
    near(strap.back().b, 7.5, "permanent set");
    near(run(3, 45)[60].a, 0, "missed exact rupture");
    const auto broken = run(3, 60);
    near(broken[44].a, 590, "premature rupture");
    for (std::size_t i = 45; i < broken.size(); ++i) {
        near(broken[i].a, 0, "broken strap carried force");
        near(broken[i].b, 15, "changed set after rupture");
    }
    near(broken[60].c, 60, "extension stopped at rupture");

    for (const auto& still : run(4, 0))
        check(still.a == 0 && still.b == 0 && still.c == 0, "windless cape moved");
    const auto windy = run(4, 5);
    near(windy.front().a, 0, "nonzero initial angle");
    near(windy.front().b, .5 * 1.2 * .6 * .8 * 25, "initial wind load");
    near(windy.front().c, 0, "nonzero initial rate");
    near(windy[60].a, 91.7575541015, "cape degrees or integration rate");
    near(windy[60].b, -.000574938778, "force and geometry out of phase");
    near(windy.back().c, -2.6337356044, "remaining angular rate");
}

void boundaries() {
    constexpr double inf = std::numeric_limits<double>::infinity();
    constexpr double nan = std::numeric_limits<double>::quiet_NaN();
    ExperimentTrace previous{};
    previous.fill({1, 2, 3});
    const auto invalid = [&](int kind, double value) {
        check(!experiment(kind, value, previous), "invalid experiment accepted");
        for (const auto& s : previous)
            check(s.a == 1 && s.b == 2 && s.c == 3, "failed experiment wrote partial output");
    };
    invalid(-1, 0);
    invalid(static_cast<int>(experimentInfo.size()), 0);
    for (std::size_t i = 0; i < experimentInfo.size(); ++i) {
        const int kind = static_cast<int>(i);
        const auto& info = experimentInfo[i];
        run(kind, info.low);
        run(kind, info.high);
        invalid(kind, std::nextafter(info.low, -inf));
        invalid(kind, std::nextafter(info.high, inf));
        invalid(kind, nan);
        invalid(kind, inf);
    }
}
} // namespace

int main() try {
    static_assert(ExperimentTrace{}.size() == 121);
    catchTrace();
    doorAndReach();
    strapAndCape();
    boundaries();
    std::cout << "Five reference experiments, sample timing and rejection checks passed.\n";
    return 0;
} catch (const std::exception& error) {
    std::cerr << "Experiment regression failed: " << error.what() << '\n';
    return 1;
}
