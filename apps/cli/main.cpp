#include <af/worker.hpp>

#include <array>
#include <exception>
#include <iostream>
#include <string_view>

namespace {
constexpr std::string_view help =
    "Usage: actionfigure <species> walk|act [--frames 1..600 | --phase 0..1]\n"
    "       [--stride 0.5..1.2] [--lift 0.5..1.5] [--action 0..1] [--travel]\n"
    "Species: human, dinosaur, crocodile, cheetah, giraffe, elephant\n"
    "Use walk for an empty rig or act for its prop gesture. --travel adds forward motion.\n"
    "Writes joint CSV to stdout. A cycle includes its endpoint (default 60 intervals).\n"
    "Examples from the executable directory\n"
    "  ./actionfigure human act --frames 120 --travel > sword.csv\n"
    "  ./actionfigure crocodile walk --phase 0.25 > pose.csv\n";
}

int main(int argc, char** argv) try {
    std::ios::sync_with_stdio(false);
    if (argc == 2 && std::string_view(argv[1]) == "--help") {
        std::cout << help;
        return 0;
    }
    std::array<std::string_view, af::worker::maxArguments> args{};
    const auto count = argc > 1 ? static_cast<std::size_t>(argc - 1) : 0;
    if (count <= args.size()) {
        for (std::size_t i = 0; i < count; ++i) args[i] = argv[i + 1];
        if (const auto request = af::worker::parse(std::span(args).first(count))) {
            if (af::worker::writeCsv(std::cout, *request) && std::cout.flush()) return 0;
            std::cerr << "Bake or output failed. Discard partial CSV.\n";
            return 1;
        }
    }
    std::cerr << help;
    return 2;
} catch (const std::exception& error) {
    std::cerr << "Bake failed: " << error.what() << '\n';
    return 1;
}
