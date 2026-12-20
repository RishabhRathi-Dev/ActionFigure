#pragma once

#include <af/model.hpp>
#include <numbers>

namespace af::jump_detail {
inline constexpr double turn = std::numbers::pi / 9;

inline Vec3 bendDirection(Species species, std::string_view role) noexcept {
    const double side = role.starts_with("Left") ? 1 : -1;
    const double spread = species == Species::crocodile ? 1.9 : .072;
    return {role.ends_with("shoulder") ? -1. : 1., spread*side, 0};
}
} // namespace af
