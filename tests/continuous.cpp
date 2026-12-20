#include <af/csv.hpp>
#include <af/muscle_profile.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <cmath>
#include <iostream>
#include <sstream>
#include <stdexcept>

namespace {
using namespace af;
void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

constexpr PhysicsSettings drive{.assisted = false, .muscleOnly = true};

void walk(Controls c) {
    MuscleProfile p;
    require(presetProfile(c.species, p, true), "anatomical preset");
    auto& knee = p.rig.muscles[0];
    // Carry measurable activation across each boundary, including the first.
    knee.onset = .55;
    knee.release = 1;
    knee.activationTime = .15;
    PhysicsClip single, run;
    require(simulate(c, drive, single, {}, 1, &p.rig) &&
            simulate(c, drive, run, {}, 1, &p.rig, 5), "five strides");
    require(run.ticks == 5 * single.ticks && run.travel == 5 * single.travel &&
            run.duration == 5 * single.duration && run.frames.size() == steps * 5 + 1, "clock");
    double previous = 0;
    for (std::size_t i = 0; i < run.frames.size(); ++i) {
        const auto& f = run.frames[i];
        if (i <= steps) {
            const auto& other = single.frames[i];
            require(f.tension == other.tension && f.activation == other.activation &&
                    length(f.com - other.com) == 0, "prefix changed");
        }
        require(f.pose.travel == run.travel && f.pose.duration == run.duration &&
                (f.pose.prop.kind != Prop::none) == c.acting, "wrong sample");
        if (!i) continue;
        require(f.contacts > 0 && f.assistForce == 0 && f.motorWork == 0 &&
                f.maxStretch < 1e-6 && !f.limitTick, "support or drive");
        const bool active = (i - 1) % steps >= 66;
        const double command = active ? knee.excitation : 0;
        const double dt = single.duration / steps;
        const double next = command + (previous - command) * std::exp(-dt / knee.activationTime);
        require(std::abs(f.muscles[0].activation - next) < 1e-11, "broken activation at seam");
        previous = next;
    }
    const auto displacement = run.frames.back().com.x - run.frames.front().com.x;
    require(std::abs(displacement - run.travel) < .02, "wrong forward travel");
    if (c.species == Species::human && c.acting) {
        std::ostringstream out;
        require(writePhysicsCsv(out, run), "five-cycle CSV");
        const auto rows = out.view();
        require(std::count(rows.begin(), rows.end(), '\n') ==
                static_cast<std::ptrdiff_t>(1 + run.frames.size() * (1 + run.frames[0].pose.count)),
                "wrong CSV point count");
        require(rows.find("\n600,5.4,Pelvis,") != rows.npos, "last CSV time");
        run.cycles = 3;
        require(!writePhysicsCsv(out, run), "inconsistent length accepted");
    }
}

void rejectionAndPush() {
    PhysicsClip run;
    run.ticks = 147;
    for (int cycles : {-1, 0, 6, 2147483647})
        require(!simulate({}, drive, run, {}, 1, nullptr, cycles) && run.ticks == 147, "bad count");
    auto jump = drive;
    jump.movement = Movement::jump;
    require(!simulate({}, jump, run, {}, 1, nullptr, 2) &&
            !simulate({}, {}, run, {}, 1, nullptr, 2) && run.ticks == 147, "unsupported mode");
    auto kick = drive;
    kick.push.y = 1;
    PhysicsClip calm;
    require(simulate({}, drive, calm, {}, 1, nullptr, 3) &&
            simulate({}, kick, run, {}, 1, nullptr, 3), "three strides");
    for (int i = 0; i < 90; ++i)
        require(length(calm.frames[i].com - run.frames[i].com) == 0, "early kick");
    require(length(calm.frames[90].com - run.frames[90].com) > 1e-10, "missed kick");
}
} // namespace

int main() try {
    for (int i = 0; i < 6; ++i)
        for (bool prop : {false, true}) walk({.species = static_cast<Species>(i), .acting = prop});
    rejectionAndPush();
    std::cout << "12 continuous walks, 60 strides, 7200 activation checks\n";
    return 0;
} catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
}
