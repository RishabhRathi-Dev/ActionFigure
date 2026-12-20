#include <af/body_session.hpp>
#include <af/motion.hpp>

#include <algorithm>
#include <array>
#include <charconv>
#include <chrono>
#include <cmath>
#include <iostream>
#include <string_view>
#include <vector>

namespace {
using namespace af;
using Clock = std::chrono::steady_clock;
constexpr double hz = 240;
constexpr double dt = 1 / hz;
constexpr double budgetUs = 767; // chapter 31 example budget for a whole group
constexpr std::array subjects{"human","dinosaur","crocodile","cheetah","giraffe","elephant"};
constexpr std::string_view help =
    "Usage: actionfigure-audit [ticks from 120 to 144000]\n"
    "Measure all six rigs individually and together, with and without props.\n"
    "Each row covers the requested ticks at 240 Hz (default 2400 ticks, 10 s).\n"
    "Writes timing, tracking and energy measurements to stdout as CSV.\n"
    "Example for a one-second trial per row\n"
    "  ./actionfigure-audit 240 > audit.csv\n";

struct Walker {
    Controls control{};
    double duration{};
    BodySession body;
    double peakError{}, peakResidual{}, motorWork{}, guideWork{}, floorWork{}, pushWork{}, numerical{};
    int supported{};

    bool plan(int tick, Pose& target) const {
        const double cycle = tick * dt / duration;
        auto c = control;
        c.phase = cycle - std::floor(cycle);
        if (!sample(c, target)) return false;
        for (std::size_t j = 0; j < target.count; ++j)
            target.joints[j].position.x += cycle * target.travel;
        return true;
    }

    bool begin(std::size_t i, bool loaded) {
        control = {.species = static_cast<Species>(i), .acting = loaded};
        Pose initial, next;
        if (!sample(control, initial)) return false;
        duration = initial.duration;
        return plan(1, next) && body.begin(control.species, initial, next, {}, dt);
    }

    bool advance(int tick) {
        Pose target;
        // A short sideways disturbance once per second, with alternating sign.
        const double kick = tick % 240 == 84 ? (tick % 480 == 84 ? .025 : -.025) : 0;
        const auto mass = body.model().totalMass;
        if (!plan(tick, target) || !body.advance(tick, target, {0, kick * mass, 0})) return false;
        const auto& r = body.report();
        peakError = std::max(peakError, r.trackingError);
        const auto& w = r.work;
        peakResidual = std::max(peakResidual, std::abs(w.residual()) / mass);
        motorWork += w.motors;
        guideWork += w.guide;
        floorWork += w.floor;
        pushWork += w.push;
        numerical += w.rods + w.integration;
        supported += r.contacts > 0;
        return peakResidual <= 1e-8;
    }
};

bool run(int ticks, std::size_t first, std::size_t count, bool loaded) {
    std::vector<double> times(static_cast<std::size_t>(ticks));
    std::vector<Walker> walkers(count);
    const auto start = Clock::now();
    for (std::size_t i = 0; i < count; ++i)
        if (!walkers[i].begin(first+i, loaded)) return false;
    using Micros = std::chrono::duration<double,std::micro>;
    const auto setup = Micros(Clock::now()-start).count();
    int misses = 0, streak = 0, longest = 0;
    double disturbancePeak = 0;
    for (int t = 1; t <= ticks; ++t) {
        const auto begin = Clock::now();
        for (std::size_t i = 0; i < count; ++i) {
            if (!walkers[i].advance(t)) {
                std::cerr << subjects[first+i] << " failed at tick " << t << '\n';
                return false;
            }
        }
        const auto elapsed = Micros(Clock::now()-begin).count();
        times[static_cast<std::size_t>(t-1)] = elapsed;
        if (t % 240 == 84) disturbancePeak = std::max(disturbancePeak, elapsed);
        const bool late = elapsed > budgetUs;
        misses += late;
        streak = late ? streak + 1 : 0;
        longest = std::max(longest, streak);
    }
    const double cold = times.front();
    std::sort(times.begin(), times.end());
    const auto percentile = [&](int pc) { return times[(times.size()*pc + 99)/100 - 1]; };
    double error{}, residual{}, motors{}, guide{}, floor{}, push{}, numerical{};
    int supported{};
    for (const auto& w : walkers) {
        error = std::max(error, w.peakError);
        residual = std::max(residual, w.peakResidual);
        motors += w.motorWork;
        guide += w.guideWork;
        floor += w.floorWork;
        push += w.pushWork;
        numerical += w.numerical;
        supported += w.supported;
    }
    std::cout << (count == 1 ? subjects[first] : "six") << ',' << loaded << ',' << ticks << ','
              << count * sizeof(Walker) << ',' << setup << ',' << cold << ',' << percentile(50)
              << ',' << percentile(95) << ',' << percentile(99) << ',' << times.back() << ','
              << disturbancePeak << ',' << misses << ',' << longest << ',' << supported << ','
              << error << ',' << residual << ',' << motors << ',' << guide << ',' << floor
              << ',' << push << ',' << numerical << '\n';
    return std::cout.good();
}
} // namespace

int main(int argc, char** argv) try {
    int ticks = 2400;
    if (argc == 2) {
        const std::string_view text{argv[1]};
        if (text == "--help") {
            std::cout << help;
            return std::cout.flush() ? 0 : 1;
        }
        const auto end = text.data() + text.size();
        const auto result = std::from_chars(text.data(), end, ticks);
        if (result.ec != std::errc{} || result.ptr != end || ticks < 120 || ticks > 144000) {
            std::cerr << help;
            return 2;
        }
    } else if (argc != 1) {
        std::cerr << help;
        return 2;
    }
    std::cout << "rig,loaded,ticks,walker_bytes,setup_us,first_us,p50_us,p95_us,p99_us,max_us,"
                 "kick_max_us,over_767_us,longest_streak,supported_body_ticks,max_error_m,"
                 "residual_J_per_kg,motors_J,guide_J,floor_J,push_J,rod_and_integrator_J\n";
    for (bool loaded : {false,true}) {
        for (std::size_t i = 0; i < subjects.size(); ++i)
            if (!run(ticks, i, 1, loaded)) return 1;
        if (!run(ticks, 0, subjects.size(), loaded)) return 1;
    }
    return std::cout.flush() ? 0 : 1;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
