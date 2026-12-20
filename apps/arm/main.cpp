#include <af/runtime.hpp>

#include <charconv>
#include <cmath>
#include <exception>
#include <iomanip>
#include <iostream>
#include <string_view>
#include <system_error>

namespace {
constexpr std::string_view help =
    "Usage: actionfigure-arm [--force N] [--capacity N] [--excitation 0..1]\n"
    "                        [--friction MU] [--substeps 1..1024]\n"
    "Compare one 1/240 s loaded-arm interval with and without shelf support.\n"
    "  --force       Extra force at the hand, positive down (default 10 N)\n"
    "  --capacity    Shoulder active force at full activation (default 270 N)\n"
    "  --excitation  Shoulder command (default 1)\n"
    "  --friction    Shelf friction coefficient (default 0.30)\n"
    "  --substeps    Equal intervals within the same tick (default 1)\n"
    "Example with lower shelf friction and two substeps\n"
    "  ./actionfigure-arm --friction 0.08 --substeps 2\n";

template<class T>
bool readNumber(std::string_view text, T& out) noexcept {
    if (text.empty()) return false;
    const auto end = text.data() + text.size();
    const auto [next, error] = std::from_chars(text.data(), end, out);
    return error == std::errc{} && next == end && std::isfinite(out);
}

bool parse(int argc, char** argv, af::ArmInput& input) noexcept {
    if (argc % 2 == 0 || argc > 11) return false;
    bool force{}, capacity{}, excitation{}, friction{}, substeps{};
    for (int i = 1; i < argc; i += 2) {
        const std::string_view option = argv[i], value = argv[i + 1];
        if (option == "--force" && !force) {
            if (!readNumber(value, input.downwardForce)) return false;
            force = true;
        } else if (option == "--capacity" && !capacity) {
            if (!readNumber(value, input.capacity) || input.capacity < 0) return false;
            capacity = true;
        } else if (option == "--excitation" && !excitation) {
            if (!readNumber(value, input.excitation) ||
                input.excitation < 0 || input.excitation > 1) return false;
            excitation = true;
        } else if (option == "--friction" && !friction) {
            if (!readNumber(value, input.friction) || input.friction < 0) return false;
            friction = true;
        } else if (option == "--substeps" && !substeps) {
            if (!readNumber(value, input.substeps) || input.substeps == 0 ||
                input.substeps > af::maxArmSubsteps) return false;
            substeps = true;
        } else {
            return false;
        }
    }
    return true;
}

std::string_view contact(af::Support state) noexcept {
    switch (state) {
    case af::Support::absent: return "absent";
    case af::Support::separated: return "separated";
    case af::Support::sticking: return "sticking";
    case af::Support::sliding: return "sliding";
    }
    return "unknown";
}

void compare(const af::ArmState& free, const af::ArmState& shelf) {
    const auto row = [](std::string_view label, auto a, auto b) {
        std::cout << std::left << std::setw(34) << label << std::right
                  << std::setw(20) << a << std::setw(20) << b << '\n';
    };
    row("Chapter 47, frozen geometry", "No shelf", "Shelf");
    row("Contact at tick end", contact(free.support), contact(shelf.support));
    row("Shoulder speed (rad/s)", free.velocity.x, shelf.velocity.x);
    row("Elbow speed (rad/s)", free.velocity.y, shelf.velocity.y);
    row("Wrist speed (rad/s)", free.velocity.z, shelf.velocity.z);
    row("Fibre displacement (mm)", 1000 * free.fibre, 1000 * shelf.fibre);
    row("Tendon tension (N)", free.tension, shelf.tension);
    row("Mean upward reaction (N)", free.normalForce, shelf.normalForce);
    row("Mean forward reaction (N)", free.tangentForce, shelf.tangentForce);
    row("Marker error (mm)", 1000 * free.markerError, 1000 * shelf.markerError);
    std::cout << "Static shoulder shortfall before support and passive forces (Nm) "
              << free.shoulderShortfall << '\n';
}
} // namespace

int main(int argc, char** argv) try {
    if (argc == 2 && std::string_view(argv[1]) == "--help") {
        std::cout << help;
        return 0;
    }
    af::ArmInput input;
    if (!parse(argc, argv, input)) {
        std::cerr << "Invalid, missing or repeated option.\n" << help;
        return 2;
    }
    const auto shelf = af::ArmSession{}.advance(1, input);
    input.shelf = false;
    const auto free = af::ArmSession{}.advance(1, input);
    if (!shelf || !free) {
        std::cerr << "Trial rejected by the loaded-arm model. No comparison available.\n";
        return 1;
    }
    std::cout << std::setprecision(9)
              << "1/240 s, " << input.substeps << " substep(s), extra load " << input.downwardForce
              << " N down, friction " << input.friction << '\n'
              << "Capacity " << input.capacity << " N, excitation " << input.excitation << "\n\n";
    compare(*free, *shelf);
    return std::cout.flush() ? 0 : 1;
} catch (const std::exception& error) {
    std::cerr << "Arm comparison failed: " << error.what() << '\n';
    return 1;
}
