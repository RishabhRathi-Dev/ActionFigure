#include <af/take.hpp>
#include <af/motion.hpp>

#include <algorithm>
#include <cmath>
#include <numbers>

namespace af {
namespace {
struct Rotation {
    Vec3 axis{};
    double w{1};

    Vec3 apply(Vec3 v) const noexcept {
        const Vec3 t = 2 * cross(axis, v);
        return v + w * t + cross(axis, t);
    }
};

Rotation operator*(Rotation a, Rotation b) noexcept {
    return {a.w * b.axis + b.w * a.axis + cross(a.axis, b.axis),
            a.w * b.w - dot(a.axis, b.axis)};
}

Rotation rotation(Vec3 degrees) noexcept {
    constexpr double half = std::numbers::pi / 360;
    const auto a = degrees * half;
    return Rotation{{0, 0, std::sin(a.z)}, std::cos(a.z)} *
           Rotation{{0, std::sin(a.y), 0}, std::cos(a.y)} *
           Rotation{{std::sin(a.x), 0, 0}, std::cos(a.x)};
}
} // namespace

bool Take::replace(Controls settings, std::span<const Key> keys) noexcept {
    Pose probe;
    if (keys.size() > max_keys || !sample(settings, probe)) return false;
    for (std::size_t i = 0; i < keys.size(); ++i) {
        const auto& k = keys[i];
        const auto a = k.degrees;
        if (k.joint < 0 || static_cast<std::size_t>(k.joint) >= probe.count ||
            k.step < 0 || k.step >= steps || !finite(a) ||
            std::max({std::abs(a.x), std::abs(a.y), std::abs(a.z)}) > 180) return false;
        for (const auto& other : keys.first(i)) {
            if (k.joint == other.joint && k.step == other.step) return false;
        }
    }
    std::copy(keys.begin(), keys.end(), keys_.begin());
    count_ = keys.size();
    settings_ = settings;
    return true;
}

Vec3 Take::angles(int joint, double phase) const noexcept {
    if (!(phase >= 0 && phase <= 1)) return {};
    const double time = phase * steps;
    double before = steps + 1, after = steps + 1;
    Vec3 a{}, b{};
    for (std::size_t i = 0; i < count_; ++i) {
        const auto& k = keys_[i];
        if (k.joint != joint) continue;
        double delta = time - k.step;
        if (std::abs(delta) < 1e-9 || std::abs(delta) == steps) return k.degrees;
        if (delta < 0) delta += steps;
        if (delta < before) {
            before = delta;
            a = k.degrees;
        }
        if (steps - delta < after) {
            after = steps - delta;
            b = k.degrees;
        }
    }
    const double t = before / (before + after);
    const double blend = t * t * (3 - 2 * t);
    return a + blend * (b - a);
}

bool Take::evaluate(double phase, Pose& out) const noexcept {
    auto request = settings_;
    request.phase = phase;
    Pose base;
    if (!sample(request, base)) return false;
    out = base;
    if (count_ == 0) return true;

    std::array<Rotation, max_joints> orientation{};
    for (std::size_t i = 0; i < base.count; ++i) {
        const auto& joint = base.joints[i];
        const auto local = rotation(angles(static_cast<int>(i), phase));
        if (joint.parent < 0) {
            orientation[i] = local;
            continue;
        }
        const auto p = static_cast<std::size_t>(joint.parent);
        orientation[i] = orientation[p] * local;
        auto& edited = out.joints[i];
        edited.position = out.joints[p].position +
                          orientation[i].apply(joint.position - base.joints[p].position);
        // An authored override may break the original contact.
        if (edited.planted && length(edited.position - joint.position) > 1e-6) {
            edited.planted = false;
        }
        if (base.prop.joint == static_cast<int>(i)) {
            out.prop.axis = orientation[i].apply(base.prop.axis);
        }
    }
    return true;
}
} // namespace af
