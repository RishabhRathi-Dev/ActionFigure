#include <af/experiments.hpp>

#include <algorithm>
#include <charconv>
#include <cmath>
#include <exception>
#include <iomanip>
#include <iostream>
#include <limits>
#include <string_view>
#include <system_error>

namespace {
using namespace af;
using Text = std::string_view;

void usage(std::ostream& out) {
    out << "Usage: actionfigure-scenarios <experiment> <value>\n"
           "Outputs 121 equally spaced samples as CSV, including both endpoints.\n";
    for (const auto& info : experimentInfo) {
        out << "  " << info.name << "  " << info.input << "  " << info.low << ".." << info.high
            << "  (" << info.seconds << " s)  " << info.channels << '\n';
    }
    out << "Example with the left hand 3 mm lower\n"
           "  ./actionfigure-scenarios catch 3 > staggered.csv\n"
           "Catch impulses include impact and continuous support up to each sample.\n"
           "Door and reach show ideal force allocation and required joint moments.\n"
           "Strap extension peaks at 0.5 s. Cape wind turns off at 0.5 s.\n";
}

bool number(Text arg, double& out) noexcept {
    if (arg.empty()) return false;
    const auto end = arg.data() + arg.size();
    const auto [next, error] = std::from_chars(arg.data(), end, out);
    return error == std::errc{} && end == next && std::isfinite(out);
}
} // namespace

int main(int argc, char** argv) try {
    std::ios::sync_with_stdio(false);
    if (argc == 2 && Text{argv[1]} == "--help") {
        usage(std::cout);
        return std::cout.flush() ? 0 : 1;
    }
    const auto info = std::ranges::find(experimentInfo, argc > 1 ? Text{argv[1]} : Text{},
                                        &ExperimentInfo::name);
    double value{};
    if (argc != 3 || info == experimentInfo.end() || !number(argv[2], value) ||
        value < info->low || value > info->high) {
        usage(std::cerr);
        return 2;
    }
    ExperimentTrace trace;
    if (!experiment(static_cast<int>(info - experimentInfo.begin()), value, trace)) {
        std::cerr << "Experiment failed. No trace written.\n";
        return 1;
    }
    std::cout << std::setprecision(std::numeric_limits<double>::max_digits10)
              << "time_s," << info->channels << '\n';
    for (std::size_t i = 0; i < trace.size(); ++i) {
        const auto& point = trace[i];
        const double t = info->seconds * static_cast<double>(i) / (trace.size() - 1);
        std::cout << t << ',' << point.a << ',' << point.b << ',' << point.c << '\n';
    }
    if (std::cout.flush()) return 0;
    std::cerr << "Output failed. Discard partial CSV.\n";
    return 1;
} catch (const std::exception& error) {
    std::cerr << "Experiment failed: " << error.what() << '\n';
    return 1;
}
