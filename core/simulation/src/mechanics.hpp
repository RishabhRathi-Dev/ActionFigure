#pragma once

#include <af/physics.hpp>
#include <cmath>

namespace af::mechanics {

inline double norm(Vec3 a) noexcept { return std::sqrt(dot(a, a)); }

inline Vec3 limited(Vec3 v, double bound) noexcept {
    const auto squared = dot(v, v);
    return squared > bound * bound ? v * (bound / std::sqrt(squared)) : v;
}

inline Vec3 center(const BodyModel& model, const PointVectors& positions) noexcept {
    Vec3 sum{};
    for (std::size_t i = 0; i < model.count; ++i) {
        sum = sum + positions[i] * model.points[i].mass;
    }
    return sum / model.totalMass;
}

// Symmetric spatial 3x3 block. Keep one triangle and support rank-one updates.
struct Symmetric {
    double xx{}, yy{}, zz{}, xy{}, xz{}, yz{};

    Vec3 apply(Vec3 v) const noexcept {
        return {xx*v.x + xy*v.y + xz*v.z, xy*v.x + yy*v.y + yz*v.z, xz*v.x + yz*v.y + zz*v.z};
    }

    void addOuter(Vec3 r, double weight) noexcept {
        const auto t = r * weight;
        xx += r.x*t.x;
        yy += r.y*t.y;
        zz += r.z*t.z;
        xy += r.x*t.y;
        xz += r.x*t.z;
        yz += r.y*t.z;
    }

    // Used only for the locked inertia of an already validated 3D pose.
    bool solve(Vec3 b, Vec3& out) const noexcept {
        const Vec3 x{xx, xy, xz}, y{xy, yy, yz}, z{xz, yz, zz};
        const auto d = dot(x, cross(y,z));
        const auto scale = xx + yy + zz;
        if (!(d > 1e-14 * scale * scale * scale)) return false;
        out = {dot(cross(y,z),b)/d, dot(cross(z,x),b)/d, dot(cross(x,y),b)/d};
        return finite(out);
    }
};

bool recruit(const BodyModel& model, const BodyState& state, PointVectors& requests,
             double dt, const PhysicsSettings& settings, Channels& activation,
             LocomotionReport& report) noexcept;

bool constrain(const BodyModel& model, const PointVectors& x, const PointVectors& free,
               double dt, double friction, PointVectors& v, StepReport& report,
               const PointVectors* nextGuide = nullptr) noexcept;

} // namespace af::mechanics
