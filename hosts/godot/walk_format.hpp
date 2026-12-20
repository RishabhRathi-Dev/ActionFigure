#pragma once
#include <af/model.hpp>
#include <bit>
#include <cmath>
#include <cstdint>
#include <limits>

namespace walk {
// Little-endian IEEE-754 samples for the Windows x64 host. Header fields
// are version, rig variant, interval count and joint count. Each frame has
// one (x, y, z, planted) record per joint, then (axis x, y, z, 0).
using Header = std::array<std::uint32_t, 4>;
using Record = std::array<double, 4>;
static_assert(sizeof(Header) == 16 && sizeof(Record) == 32 &&
              std::numeric_limits<double>::is_iec559 && std::endian::native == std::endian::little);

constexpr std::uint32_t version = 0x31574641; // AFW1
constexpr double rate = 250;

inline unsigned intervals(const af::Pose& pose) noexcept {
    const double ticks = pose.duration * rate;
    if (!(ticks >= 1 && ticks <= 600) || std::abs(ticks - std::round(ticks)) > 1e-8) return 0;
    return static_cast<unsigned>(std::round(ticks));
}
} // namespace walk
