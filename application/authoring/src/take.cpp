#include <af/take.hpp>
#include <af/motion_math.hpp>
#include <af/motion.hpp>
#include <af/ik.hpp>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <utility>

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
    return Rotation{{0, 0, motion_math::sine(a.z)}, motion_math::cosine(a.z)} *
           Rotation{{0, motion_math::sine(a.y), 0}, motion_math::cosine(a.y)} *
           Rotation{{motion_math::sine(a.x), 0, 0}, motion_math::cosine(a.x)};
}
// All built-in legs are mount -> bend -> ankle -> pad -> toe. Preserve
// the original swing as well as stance so the two meet without a snap.
// The solver still integrates the resulting targets without pinning feet.
bool preserveFeet(const Pose& base, std::span<const Key> keys, const Take& take,
                  double phase, Pose& pose) noexcept {
    std::array<bool, max_joints> keyed{};
    for (const auto& key : keys) keyed[static_cast<std::size_t>(key.joint)] = true;
    const auto& b = base.joints;
    auto& q = pose.joints;
    for (std::size_t i = 0; i < pose.count; ++i) {
        if (!b[i].foot) continue;
        if (i < 3 || i + 1 >= pose.count) return false;
        for (auto j = i - 2; j <= i + 1; ++j)
            if (b[j].parent != static_cast<int>(j - 1)) return false;
        if (keyed[i-2] || keyed[i-1] || keyed[i]) continue;
        // The toe rotates about the pad. Its own channel survives an
        // upstream torso edit without moving the ankle or breaking stance.
        const auto toe = keyed[i+1]
            ? rotation(take.angles(static_cast<int>(i + 1), phase)).apply(b[i+1].position - b[i].position)
            : b[i+1].position - b[i].position;
        // Leave unrelated branches (such as a keyed head) bit-for-bit alone.
        if (length(b[i-1].position - q[i-1].position) <= 1e-12 &&
            length(b[i].position - q[i].position) <= 1e-12) {
            if (keyed[i+1]) q[i+1].position = q[i].position + toe;
            continue;
        }
        const auto root = q[i-3].position;
        const auto thigh = q[i-2].position - root;
        const auto axis = normalized(q[i-1].position - root);
        const auto pole = thigh - dot(thigh, axis) * axis;
        const auto upper = length(b[i-2].position - b[i-3].position);
        const auto lower = length(b[i-1].position - b[i-2].position);
        if (!solveTwoLink(root, b[i-1].position, pole, upper, lower, q[i-2].position)) return false;
        q[i-1] = b[i-1];
        q[i] = b[i];
        q[i+1] = b[i+1];
        if (keyed[i+1]) q[i+1].position = q[i].position + toe;
    }
    return true;
}
} // namespace

bool refitSupport(const Pose& base, Pose& edited) noexcept {
    if (!base.count || base.count > max_joints || base.count != edited.count ||
        base.design != edited.design) return false;
    Pose fitted = edited;
    if (!preserveFeet(base, {}, Take{}, 0, fitted)) return false;
    edited = std::move(fitted);
    return true;
}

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

bool Take::evaluate(double phase, Pose& out, FootPlacement feet) const noexcept {
    if (feet != FootPlacement::authored && feet != FootPlacement::preserveGait) return false;
    auto request = settings_;
    request.phase = phase;
    Pose base;
    if (!sample(request, base)) return false;
    if (count_ == 0) {
        out = base;
        return true;
    }
    Pose result = base;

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
        auto& edited = result.joints[i];
        edited.position = result.joints[p].position +
                          orientation[i].apply(joint.position - base.joints[p].position);
        // An authored override may break the original contact.
        if (edited.planted && length(edited.position - joint.position) > 1e-6) {
            edited.planted = false;
        }
    }
    // A custom grip may be attached directly to the root.
    if (base.prop.joint >= 0) {
        result.prop.axis = orientation[static_cast<std::size_t>(base.prop.joint)].apply(base.prop.axis);
    }
    if (feet == FootPlacement::preserveGait &&
        !preserveFeet(base, std::span(keys_).first(count_), *this, phase, result)) return false;
    out = result;
    return true;
}
} // namespace af
