#pragma once

#include <af/math.hpp>
#include <algorithm>
#include <array>
#include <cstddef>

namespace af {
// A stance can have at most four feet with two contact sites each.
// Project onto their convex hull by transferring weight between pairs.
// A small per-site reserve leaves room for later feedback and yaw traction.
struct SupportPolygon {
    std::array<Vec3, 8> point{};
    std::array<double, 8> weight{};
    std::size_t count{};

    [[nodiscard]] Vec3 project(Vec3 desired, double reserve) noexcept {
        Vec3 center{};
        if (!count || count > point.size()) return center;
        for (std::size_t i = 0; i < count; ++i) {
            weight[i] = 1. / static_cast<double>(count);
            center = center + point[i] * weight[i];
        }
        reserve = std::clamp(reserve, 0., weight[0]);
        for (int sweep = 0; sweep < 20; ++sweep) {
            for (std::size_t i = 0; i < count; ++i) {
                for (std::size_t j = i+1; j < count; ++j) {
                    const auto d = point[i] - point[j];
                    if (dot(d,d) < 1e-16) continue;
                    const double share = std::clamp(dot(desired-center,d)/dot(d,d),
                        std::min(0., reserve-weight[i]), std::max(0., weight[j]-reserve));
                    weight[i] += share;
                    weight[j] -= share;
                    center = center + d * share;
                }
            }
            if (dot(desired-center,desired-center) < 1e-18) break;
        }
        return center;
    }
};
} // namespace af
