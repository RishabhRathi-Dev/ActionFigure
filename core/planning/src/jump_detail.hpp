#pragma once

#include <af/body.hpp>
#include <numbers>

namespace af::jump_detail {
inline constexpr double turn = std::numbers::pi / 9;

// Missing forearms reduce the yaw inertia available to arrest a turn.
inline bool compactHuman(const BodyModel& model, const Pose& pose) noexcept {
    if (model.species != Species::human || !model.custom || pose.count > pose.joints.size())
        return false;
    int wrists = 0;
    for (std::size_t i = 0; i < pose.count; ++i) {
        const auto role = sourceName(model.species, pose, i);
        if (role == "Left wrist" || role == "Right wrist") ++wrists;
    }
    return wrists < 2;
}

inline Vec3 bendDirection(Species species, std::string_view role) noexcept {
    const double side = role.starts_with("Left") ? 1 : -1;
    const double spread = species == Species::crocodile ? 1.9 : .072;
    return {role.ends_with("shoulder") ? -1. : 1., spread*side, 0};
}
} // namespace af
