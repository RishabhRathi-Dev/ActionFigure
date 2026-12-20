#pragma once

#include <af/math.hpp>
#include <optional>

namespace af::tool {

// Columns are orthonormal. An axis convention may include one reflection.
// Apply unit conversions separately. Angular velocities never scale with length.
struct Frame {
    Vec3 origin{};
    Vec3 x{1, 0, 0}, y{0, 1, 0}, z{0, 0, 1};

    [[nodiscard]] Vec3 direction(Vec3 v) const noexcept { return x * v.x + y * v.y + z * v.z; }
    [[nodiscard]] Vec3 point(Vec3 p) const noexcept { return origin + direction(p); }
    [[nodiscard]] Vec3 axial(Vec3 v) const noexcept { return dot(cross(x, y), z) * direction(v); }
};

[[nodiscard]] std::optional<Frame> compose(const Frame& parent, const Frame& local) noexcept;
[[nodiscard]] std::optional<Frame> relative(const Frame& parent, const Frame& world) noexcept;

// Uniform box, XZ plane, principal spin about negative Y. SI units.
struct Throw {
    Vec3 start{0, 0, 1}, goal{4, 0, 1}, grip{.15, 0, 0};
    double halfX{.2}, halfZ{.1}, mass{2};
    double duration{1}, gravity{9.81}, turns{1};
};

struct Flight {
    Frame body;
    Vec3 velocity, angular;
    double angle{}; // unwrapped radians about negative Y

    [[nodiscard]] Vec3 velocityAt(Vec3 local) const noexcept {
        return velocity + cross(angular, body.direction(local));
    }
};

struct Panel { // solid across Y
    double left{1.99}, right{2.01}, bottom{}, top{2.1};
};

struct Sweep {
    enum class Result { clear, hit, unresolved } result{Result::unresolved};
    // For a hit the first contact lies between the certified clear prefix
    // and an actual overlap sample. Grazing may remain unresolved.
    double clearUntil{}, witnessTime{};
};

enum class Constraint { pin, weld };
struct Stop {
    Vec3 velocity, angular, impulse; // after capture, and impulse applied at grip
    double coupleY{}; // additional angular impulse about Y
    double beforeJ{}, afterJ{};
};

// All queries use the proposed unobstructed path. A capture at arrival is
// physically meaningful only if the tool reaches that point without impact.
[[nodiscard]] std::optional<Flight> sample(const Throw& shot, double seconds) noexcept;
[[nodiscard]] std::optional<Sweep> sweep(const Throw& shot, Panel panel) noexcept;
[[nodiscard]] std::optional<Stop> capture(const Throw& shot, Constraint constraint) noexcept;

} // namespace af::tool
