#pragma once
#include <af/physics.hpp>

#include <array>
#include <bit>
#include <cstdint>
#include <limits>

namespace motion {
// Little-endian IEEE-754 samples for the Windows x64 host. Header fields
// are version, motion variant, interval count and joint count. Each frame
// including tick zero has (x, y, z, planted) per joint then (axis x, y, z, 0).
using Header = std::array<std::uint32_t, 4>;
using Record = std::array<double, 4>;
static_assert(sizeof(Header) == 16 && sizeof(Record) == 32 &&
              std::numeric_limits<double>::is_iec559 && std::endian::native == std::endian::little);

constexpr std::uint32_t version = 0x314d4641; // AFM1
constexpr unsigned rigs = 12; // species x prop choice
constexpr unsigned variants = 6 * rigs;
constexpr double walkRate = 250;

// Keep existing asset IDs stable. Each group has a distinct set of targets.
// Groups 0/1 are walks, 2/3 assisted jumps/leaps, 4/5 unassisted jumps/leaps.
constexpr af::Movement movement(std::size_t id) noexcept {
    const auto group = id / rigs;
    if (group < 2) return af::Movement::walk;
    return group % 2 == 0 ? af::Movement::jump : af::Movement::leap;
}
constexpr bool assisted(std::size_t id) noexcept {
    const auto group = id / rigs;
    return group == 0 || group == 2 || group == 3;
}

struct Plan {
    unsigned steps;
    double duration, travel;
    af::LaunchGoal launch;
};
} // namespace motion
