#include <af/catch.hpp>

#include <algorithm>
#include <charconv>
#include <cmath>
#include <exception>
#include <iomanip>
#include <iostream>
#include <iterator>
#include <string_view>
#include <system_error>

namespace {
using namespace af;
using Text = std::string_view;

constexpr Text help =
    "Usage: actionfigure-catch [--duration S] [--gravity G] [--mass KG] [--length M]\n"
    "       [--speed M/S] [--spin RAD/S] [--left-x M] [--right-x M]\n"
    "       [--left-gap M] [--right-gap M] [--left-speed M/S] [--right-speed M/S]\n"
    "       [--left-mass KG] [--right-mass KG] [--base-mass KG]\n"
    "Defaults: 3 kg bar, 1.2 m long, speed -2 m/s, level, gravity 9.81 m/s^2.\n"
    "Hands start at x = -0.30 and +0.45 m. Positive gap lowers a hand.\n"
    "Omitted hand/base masses mean zero mobility. Default duration is 1/240 s.\n"
    "Outputs an event CSV. Upward and counterclockwise are positive.\n"
    "Example with the left hand 3 mm lower\n"
    "  ./actionfigure-catch --left-gap 0.003 > staggered.csv\n";

struct Request {
    CatchModel model{};
    CatchState state{};
    double seconds{1.0 / 240};
};

bool parse(int argc, char** argv, Request& request) noexcept {
    if (argc % 2 == 0) return false;
    auto& m = request.model;
    auto& s = request.state;
    enum class Unit { direct, gap, mass };
    struct Option {
        Text flag;
        double& value;
        Unit unit{Unit::direct};
        bool used{};
    };
    Option options[]{
        {"--duration", request.seconds}, {"--gravity", m.gravity},
        {"--mass", m.mass}, {"--length", m.length}, {"--speed", s.speed}, {"--spin", s.spin},
        {"--left-x", m.arm[0]}, {"--right-x", m.arm[1]},
        {"--left-gap", s.palmHeight[0], Unit::gap}, {"--right-gap", s.palmHeight[1], Unit::gap},
        {"--left-speed", s.palmSpeed[0]}, {"--right-speed", s.palmSpeed[1]},
        {"--left-mass", m.palmMobility[0], Unit::mass},
        {"--right-mass", m.palmMobility[1], Unit::mass},
        {"--base-mass", m.baseMobility, Unit::mass},
    };
    for (int i = 1; i < argc; i += 2) {
        const auto option = std::ranges::find(options, Text{argv[i]}, &Option::flag);
        if (option == std::end(options) || option->used) return false;
        const Text token{argv[i + 1]};
        if (token.empty()) return false;
        const auto end = token.data() + token.size();
        double value{};
        const auto [next, error] = std::from_chars(token.data(), end, value);
        if (error != std::errc{} || next != end || !std::isfinite(value)) return false;
        if (option->unit == Unit::mass) {
            if (value < .01) return false;
            value = 1 / value;
        } else if (option->unit == Unit::gap) {
            if (value < 0) return false;
            value = -value;
        }
        option->value = value;
        option->used = true;
    }
    return true;
}

void row(Text event, const CatchState& s, double dt, PalmPair impact, PalmPair force) {
    std::cout << event << ',' << s.time << ',' << dt << ',' << s.height << ',' << s.angle
              << ',' << s.speed << ',' << s.spin << ',' << s.palmHeight[0] << ',' << s.palmHeight[1]
              << ',' << s.palmSpeed[0] << ',' << s.palmSpeed[1] << ',' << impact[0] << ',' << impact[1]
              << ',' << force[0] << ',' << force[1] << ',' << dt * force[0] << ',' << dt * force[1]
              << '\n';
}
} // namespace

int main(int argc, char** argv) try {
    std::ios::sync_with_stdio(false);
    if (argc == 2 && Text{argv[1]} == "--help") {
        std::cout << help;
        return std::cout.flush() ? 0 : 1;
    }
    Request request;
    if (!parse(argc, argv, request)) {
        std::cerr << "Invalid, repeated or missing option.\n" << help;
        return 2;
    }
    const auto trial = trialCatch(request.state, request.model, request.seconds);
    if (!trial) {
        std::cerr << "Trial rejected. Check the geometry, input bounds and 0.05 rad angle limit.\n";
        return 1;
    }
    std::cout << std::setprecision(16)
              << "event,time_s,duration_s,height_m,angle_rad,speed_m_s,spin_rad_s,"
                 "left_height_m,right_height_m,left_speed_m_s,right_speed_m_s,"
                 "left_impact_Ns,right_impact_Ns,left_support_N,right_support_N,"
                 "left_support_Ns,right_support_Ns\n";
    row("initial", request.state, 0, {}, {});
    for (std::size_t i = 0; i < trial->count; ++i) {
        const auto& segment = trial->intervals.at(i);
        const auto j = segment.impact;
        row(j[0] > 0 || j[1] > 0 ? "impact" : "interval", segment.start, segment.duration,
            j, segment.support);
    }
    row("end", trial->end, 0, {}, {});
    return std::cout.flush() ? 0 : 1;
} catch (const std::exception& error) {
    std::cerr << "Catch failed: " << error.what() << '\n';
    return 1;
}
