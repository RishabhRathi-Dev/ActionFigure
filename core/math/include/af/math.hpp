#pragma once

#include <cmath>

namespace af {
struct Vec3 {
    double x{}, y{}, z{};
};

constexpr Vec3 operator+(Vec3 a, Vec3 b) noexcept { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
constexpr Vec3 operator-(Vec3 a, Vec3 b) noexcept { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
constexpr Vec3 operator-(Vec3 a) noexcept { return {-a.x, -a.y, -a.z}; }
constexpr Vec3 operator*(Vec3 a, double s) noexcept { return {a.x * s, a.y * s, a.z * s}; }
constexpr Vec3 operator*(double s, Vec3 a) noexcept { return a * s; }
constexpr Vec3 operator/(Vec3 a, double s) noexcept { return {a.x / s, a.y / s, a.z / s}; }
constexpr double dot(Vec3 a, Vec3 b) noexcept { return a.x * b.x + a.y * b.y + a.z * b.z; }
constexpr Vec3 cross(Vec3 a, Vec3 b) noexcept {
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline double length(Vec3 a) noexcept {
    // Check before squaring. Even three terms of 2^1022 sum to a finite
    // result. A nonzero square below 2^-1022 can lose significant bits.
    const auto safe = [](double v) noexcept {
        return v == 0 || (std::abs(v) >= 0x1p-511 && std::abs(v) <= 0x1p511);
    };
    if (safe(a.x) && safe(a.y) && safe(a.z)) return std::sqrt(dot(a, a));
    return std::hypot(std::hypot(a.x, a.y), a.z);
}
inline bool finite(Vec3 a) noexcept {
    return std::isfinite(a.x) && std::isfinite(a.y) && std::isfinite(a.z);
}
inline Vec3 normalized(Vec3 a) noexcept {
    const double magnitude = length(a);
    return magnitude > 0 && std::isfinite(magnitude) ? a / magnitude : Vec3{};
}
} // namespace af
