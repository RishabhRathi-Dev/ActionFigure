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
constexpr unsigned variants = 4 * rigs;
constexpr double walkRate = 250;

// The two walk modes need different motor targets. The jumps share an
// authored trajectory and angular momentum target between balance modes.
constexpr af::Movement movement(std::size_t id) noexcept {
    return id < 2 * rigs ? af::Movement::walk :
           id < 3 * rigs ? af::Movement::jump : af::Movement::leap;
}

struct Plan {
    unsigned steps;
    double duration, travel;
    af::LaunchGoal launch;
};
} // namespace motion
