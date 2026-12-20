#pragma once
#include <af/physics.hpp>

#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <cstdint>
#include <limits>
#include <span>
#include <type_traits>

namespace motion {
// Little-endian IEEE-754 samples for the Windows x64 host. Header fields
// are version, motion variant, interval count and joint count. Each frame
// including tick zero has (x, y, z, planted) per joint then (axis x, y, z, 0).
using Header = std::array<std::uint32_t, 4>;
using Record = std::array<double, 4>;
static_assert(sizeof(Header) == 16 && sizeof(Record) == 32 &&
              std::numeric_limits<double>::is_iec559 && std::endian::native == std::endian::little);

constexpr std::uint32_t version = 0x314d4641; // AFM1
// AFM2 walks insert WalkMeta and the exact authoring inputs between the
// header and the target records. No solved positions or forces are stored.
constexpr std::uint32_t walkVersion = 0x324d4641; // AFM2
// AFM3 reuses this layout for jumps and leaps. Follow the eight controls
// with a launch record (angular momentum x, y, z and time) before frame 0.
constexpr std::uint32_t airVersion = 0x334d4641; // AFM3
// AFM4 uses the same recipe and optional launch, followed by one RigHeader
// and exactly Header[3] RigBone records before the first frame. The runtime
// rebinds its own neutral template, so files cannot redefine driver roles.
constexpr std::uint32_t designVersion = 0x344d4641; // AFM4
using Label = std::array<char, 48>; // UTF-8 bytes, zero-padded
struct RigHeader {
    Label name{};
    std::uint32_t length{};
    std::int32_t grip{};
    double size{};
};
struct RigBone {
    Label name{};
    std::uint32_t length{};
    std::int32_t parent{}, source{};
    std::uint32_t reserved{};
    double x{}, y{}, z{}, radius{}, mass{}, scale{};
};
static_assert(std::is_trivially_copyable_v<RigHeader> && sizeof(RigHeader) == 64 &&
              std::is_trivially_copyable_v<RigBone> && sizeof(RigBone) == 112);
constexpr std::size_t designBytes(std::size_t count) noexcept {
    return sizeof(RigHeader) + count * sizeof(RigBone);
}
using WalkMeta = std::array<double, 4>; // duration, travel, recipe size in doubles, refinement
static_assert(sizeof(WalkMeta) == 32);
constexpr std::size_t walkPrefix = 8, keyWidth = 5, maxKeys = 256;
constexpr std::size_t maxRecipe = walkPrefix + keyWidth * maxKeys;
constexpr unsigned walkIntervals = 120, maxRefinement = 4, maxWalkSteps = 6000;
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

// Mirror the preview adapter's fixed clock. Each refinement restarts the
// entire action with more ticks per authored interval. Zero means invalid.
inline unsigned sampleSteps(double duration, unsigned refinement) noexcept {
    if (!(duration > 0 && duration <= 30) || refinement > maxRefinement) return 0;
    auto stride = static_cast<unsigned>(std::ceil(duration * 240 / walkIntervals));
    for (unsigned i = 0; i < refinement; ++i) stride += std::max(1u, stride / 2);
    const auto steps = stride * walkIntervals;
    return steps && steps <= maxWalkSteps && duration / steps >= .0005 ? steps : 0;
}

// Shared wire validation. The runtime needs no editable Take or planner.
// Each key stores (joint, step, X, Y, Z) with angles in degrees.
inline bool readRecipe(std::size_t id, std::span<const double> values, std::size_t joints,
                       af::Controls& controls, af::PhysicsSettings& settings) noexcept {
    if (id >= variants || !joints || joints > af::max_joints ||
        values.size() < walkPrefix || values.size() > maxRecipe ||
        (values.size() - walkPrefix) % keyWidth != 0) return false;
    const auto kind = movement(id);
    if (kind != af::Movement::walk &&
        (values.size() != walkPrefix || values[0] != 1 || values[4] != 9.81)) return false;
    const af::Controls c{.species = static_cast<af::Species>((id % rigs) / 2),
                         .stride = values[1], .lift = values[2], .action = values[3],
                         .acting = id % 2 != 0};
    const af::PhysicsSettings s{.friction = values[5], .loadScale = values[6],
                                .strength = values[7], .assisted = assisted(id), .gravity = values[4],
                                .movement = kind};
    if (!(values[0] >= .25 && values[0] <= 2) || !af::valid(c) || !af::valid(s)) return false;
    for (auto i = walkPrefix; i < values.size(); i += keyWidth) {
        const auto joint = values[i], step = values[i+1];
        if (!(joint >= 0 && joint < static_cast<double>(joints) && joint == std::floor(joint)) ||
            !(step >= 0 && step < walkIntervals && step == std::floor(step))) return false;
        for (auto k = i+2; k < i+keyWidth; ++k)
            if (!(std::abs(values[k]) <= 180)) return false;
        for (auto j = walkPrefix; j < i; j += keyWidth)
            if (values[j] == joint && values[j+1] == step) return false;
    }
    controls = c;
    settings = s;
    return true;
}

struct Plan {
    unsigned steps;
    double duration, travel;
    af::LaunchGoal launch;
};
} // namespace motion
