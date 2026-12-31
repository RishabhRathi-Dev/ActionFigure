#pragma once

#include <af/model.hpp>
#include <optional>
#include <span>

namespace af {

inline constexpr int steps = 120;
inline constexpr std::size_t max_keys = 256;

struct Key {
    int joint{};
    int step{}; // 0..119. The closing sample is the start of the next loop.
    Vec3 degrees{}; // additive X, Y, Z rotations about the parent joint
    // Metres (forward, left, up) from the gait's pelvis or foot pad.
    // An explicit zero pad offset still identifies an IK target.
    std::optional<Vec3> offset{};
};

// Free posing is the editor default. A physical walk keeps the planned
// sole path unless the author explicitly keyed the lower limb.
enum class FootPlacement { authored, preserveGait };

// Restore all ankle and sole targets after a continuous upper-body edit.
// On an unreachable pose, leave the edit untouched.
[[nodiscard]] bool refitSupport(const Pose& base, Pose& edited) noexcept;

// A Take owns its keys. It never stores views into editor or adapter memory.
class Take {
public:
    [[nodiscard]] bool replace(Controls settings, std::span<const Key> keys) noexcept;
    [[nodiscard]] bool evaluate(double phase, Pose& out,
                                FootPlacement feet = FootPlacement::authored) const noexcept;
    [[nodiscard]] Vec3 angles(int joint, double phase) const noexcept;
    [[nodiscard]] Vec3 offset(int joint, double phase) const noexcept;

private:
    struct VerticalArc {
        enum Kind { regular, rigid, tuck, push, absorb } kind{};
        double amount{}; // Signed pelvis rise for tuck, or contact slope times span for push/absorb.
        // Treadmill-space endpoints including the gait's own sway and bounce.
        // The independent linear travel term commutes with interpolation.
        bool trajectory{};
        Vec3 from{}, to{};
    };
    template<bool Position>
    Vec3 curve(int joint, double phase, std::optional<Vec3>* trajectory = nullptr) const noexcept;

    Controls settings_{};
    std::array<Key, max_keys> keys_{};
    // Indexed by the first step of a synchronized flight or its adjoining crouch.
    std::array<VerticalArc, steps> vertical_{};
    std::size_t count_{};
    bool padTargets_{};
};
} // namespace af
