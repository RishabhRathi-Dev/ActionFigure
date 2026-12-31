#include <af/take.hpp>
#include <af/motion_math.hpp>
#include <af/motion.hpp>
#include <af/ik.hpp>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <ranges>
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

double spacing(const Key& a, const Key& b) noexcept {
    return b.step - a.step + (b.step < a.step ? steps : 0);
}

// Recognize only an explicit, synchronized takeoff or landing. An intervening
// key on any pad, even a zero guard, breaks that side of the flight.
bool flightEdge(const Key& a, const Key& b) noexcept {
    if (!a.offset || !b.offset) return false;
    const double x = a.offset->z, y = b.offset->z;
    return (std::abs(x) <= 1e-6 && y > .001) || (std::abs(y) <= 1e-6 && x > .001);
}

bool padsMatch(std::span<const Key> keys, const Pose& rig, const Key& a, const Key& b, bool& tucked) noexcept {
    const bool rising = b.offset->z > a.offset->z;
    const auto& contact = rising ? a : b;
    const auto& apex = rising ? b : a;
    bool rigid = true;
    tucked = true;
    for (std::size_t i = 0; i < rig.count; ++i) {
        if (!rig.joints[i].foot) continue;
        const auto pad = std::ranges::equal_range(keys, static_cast<int>(i), {}, &Key::joint);
        const auto start = std::ranges::lower_bound(pad, a.step, {}, &Key::step);
        if (start == pad.end() || start->step != a.step) return false;
        const auto end = start + 1 == pad.end() ? pad.begin() : start + 1;
        if (end->step != b.step || !flightEdge(*start, *end)) return false;
        if (std::abs((rising ? start : end)->offset->z - contact.offset->z) > 1e-6) return false;
        const double lift = (rising ? end : start)->offset->z - apex.offset->z;
        rigid &= std::abs(lift) <= 1e-6;
        tucked &= lift > .001;
    }
    // Different limbs can fold by different amounts. A solitary raised
    // foot or a small discrepancy between keys is still an ordinary edit.
    return rigid || tucked;
}

// A translated landing still cancels the treadmill's travel while the pad
// holds the same ground offset. A moving target does not supply that support.
bool heldPad(std::span<const Key> keys, int joint, double phase, Vec3 shift) noexcept {
    if (length(shift) <= 1e-6) return true;
    if (std::abs(shift.z) > 1e-6) return false;
    const auto pad = std::ranges::equal_range(keys, joint, {}, &Key::joint);
    if (pad.size() == 1) return true;
    const double time = phase * steps;
    for (auto a = pad.begin(); a != pad.end(); ++a) {
        const auto b = a + 1 == pad.end() ? pad.begin() : a + 1;
        if (length(*a->offset - *b->offset) > 1e-9) continue;
        const double t = time - a->step + (time < a->step - 1e-9 ? steps : 0);
        if (t <= spacing(*a, *b) + 1e-9 || t >= steps - 1e-9) return true;
    }
    return false;
}

// Shift every point together after fitting the limbs. A very small jump or
// low accessory may leave too little clearance to cancel all downward bob.
void alignFlight(Pose& pose, Vec3 target) noexcept {
    auto delta = target - pose.joints[0].position;
    if (delta.z < 0) {
        const auto clear = [&](double z) { delta.z = std::max(delta.z, -std::max(0., z)); };
        for (std::size_t i = 0; i < pose.count; ++i) clear(pose.joints[i].position.z);
        if (pose.prop.joint >= 0) {
            const auto grip = static_cast<std::size_t>(pose.prop.joint);
            clear(pose.joints[grip].position.z + pose.prop.length * pose.prop.axis.z);
        }
    }
    for (std::size_t i = 0; i < pose.count; ++i) {
        pose.joints[i].position = pose.joints[i].position + delta;
        pose.joints[i].planted = false;
    }
}

// A periodic shape-preserving cubic (PCHIP). Use the same velocity
// on both sides of a passing pose, including the seam. An axis only comes
// to rest at a reversal or hold. Angles are authored offsets, so keep
// their signed values even when a shorter path exists around the circle.
template<class Value>
Vec3 tangent(const Key& a, const Key& b, const Key& c, Value value) noexcept {
    const double left = spacing(a, b), right = spacing(b, c);
    const auto incoming = (value(b) - value(a)) / left;
    const auto outgoing = (value(c) - value(b)) / right;
    const auto slope = [left, right](double u, double v) {
        if (u == 0 || v == 0 || (u < 0) != (v < 0)) return 0.0;
        // Weighted harmonic mean for uneven key spacing. Scale by the
        // smaller slope to avoid dividing by tiny changes.
        const double w = (left + 2 * right) / (3 * (left + right));
        return std::abs(u) < std::abs(v) ? u / (w + (1 - w) * (u / v))
                                        : v / (1 - w + w * (v / u));
    };
    return {slope(incoming.x, outgoing.x), slope(incoming.y, outgoing.y),
            slope(incoming.z, outgoing.z)};
}

// All built-in legs are mount -> bend -> ankle -> pad -> toe. Preserve
// the original swing as well as stance so the two meet without a snap.
// The solver still integrates the resulting targets without pinning feet.
bool preserveFeet(const Pose& base, std::span<const Key> keys, const Take& take,
                  double phase, Pose& pose, FootPlacement feet) noexcept {
    std::array<bool, max_joints> keyed{}, targets{};
    for (const auto& key : keys) {
        const auto index = static_cast<std::size_t>(key.joint);
        if (key.offset) targets[index] = true;
        else keyed[index] = true;
    }
    const auto& b = base.joints;
    auto& q = pose.joints;
    for (std::size_t i = 0; i < pose.count; ++i) {
        if (!b[i].foot || (!targets[i] && feet == FootPlacement::authored)) continue;
        if (i < 3 || i + 1 >= pose.count) return false;
        for (auto j = i - 2; j <= i + 1; ++j)
            if (b[j].parent != static_cast<int>(j - 1)) return false;
        if (keyed[i-2] || keyed[i-1] || keyed[i]) continue;
        // A pad target steers the ankle, sole and toe as a unit. The
        // translation is relative to the unedited gait, independent of
        // where the pelvis moved. Unkeyed supports keep the old path.
        auto shift = targets[i] ? take.offset(static_cast<int>(i), phase) : Vec3{};
        if (targets[i]) {
            if (b[i].position.z + shift.z < -1e-9) return false;
            shift.z = std::max(shift.z, -b[i].position.z);
        }
        const auto ankle = b[i-1].position + shift;
        const auto pad = b[i].position + shift;
        // The toe rotates about the pad. Its own channel survives an
        // upstream torso edit without moving the ankle or breaking stance.
        const auto toe = keyed[i+1]
            ? rotation(take.angles(static_cast<int>(i + 1), phase)).apply(b[i+1].position - b[i].position)
            : b[i+1].position - b[i].position;
        const bool planted = b[i].planted &&
                             (!targets[i] || heldPad(keys, static_cast<int>(i), phase, shift));
        // Leave unrelated branches (such as a keyed head) bit-for-bit alone.
        if (targets[i] && (ankle.z < 0 || pad.z + toe.z < -1e-9)) return false;
        if (length(ankle - q[i-1].position) <= 1e-12 &&
            length(pad - q[i].position) <= 1e-12) {
            q[i].planted = planted;
            if (keyed[i+1]) q[i+1].position = q[i].position + toe;
            continue;
        }
        const auto root = q[i-3].position;
        const auto thigh = q[i-2].position - root;
        const auto axis = normalized(q[i-1].position - root);
        auto pole = thigh - dot(thigh, axis) * axis;
        const auto target = normalized(ankle - root);
        const double alignment = dot(axis, target);
        if (!keys.empty() && alignment < .5) {
            // Projecting the edited bend into the target plane loses an
            // entire component at 90 degrees and can flip the knee. Fade
            // to shortest-arc transport as that projection degenerates.
            // Leave small edits and the recording refit exactly as before.
            const auto t = std::clamp(1 - 2 * alignment, 0., 1.);
            const auto weight = t * t * (3 - 2 * t);
            // Keep the factor (1 + alignment) instead of dividing by
            // it. Opposite axes have no unique shortest arc, so let the
            // gait's original bend plane take over as that term vanishes.
            pole = pole * (1 + alignment) - (axis + target) * (weight * dot(pole, target));
            if (alignment < -.5) {
                const auto leg = normalized(b[i-1].position - b[i-3].position);
                const auto top = b[i-2].position - b[i-3].position;
                const auto bend = top - leg * dot(top, leg);
                const double bias = 1 + 2 * alignment;
                const auto prior = (bend - target * dot(bend, target)) * (bias * bias);
                // Extreme twist can oppose that bend. Limit amplification
                // from normalizing nearly cancelling directions to 3x.
                if (3 * length(pole + prior) < length(pole) + length(prior)) return false;
                pole = pole + prior;
            }
        }
        const auto upper = length(b[i-2].position - b[i-3].position);
        const auto lower = length(b[i-1].position - b[i-2].position);
        if (!solveTwoLink(root, ankle, pole, upper, lower, q[i-2].position)) return false;
        // A folded limb can still reach its pad with the elbow under the
        // floor. Reject that support rather than switching bend branches.
        if (!keys.empty() && (root.z < 0 || q[i-2].position.z < 0)) return false;
        q[i-1] = b[i-1];
        q[i] = b[i];
        q[i+1] = b[i+1];
        if (targets[i]) {
            q[i-1].position = ankle;
            q[i].position = pad;
            q[i+1].position = b[i+1].position + shift;
            q[i].planted = planted;
        }
        if (keyed[i+1]) q[i+1].position = q[i].position + toe;
    }
    return true;
}
} // namespace

bool refitSupport(const Pose& base, Pose& edited) noexcept {
    if (!base.count || base.count > max_joints || base.count != edited.count ||
        base.design != edited.design) return false;
    Pose fitted = edited;
    if (!preserveFeet(base, {}, Take{}, 0, fitted, FootPlacement::preserveGait)) return false;
    edited = std::move(fitted);
    return true;
}

bool Take::replace(Controls settings, std::span<const Key> keys) noexcept {
    Pose probe;
    if (keys.size() > max_keys || !sample(settings, probe)) return false;
    bool targets = false;
    for (std::size_t i = 0; i < keys.size(); ++i) {
        const auto& k = keys[i];
        const auto a = k.degrees;
        if (k.joint < 0 || static_cast<std::size_t>(k.joint) >= probe.count ||
            k.step < 0 || k.step >= steps || !finite(a) ||
            std::max({std::abs(a.x), std::abs(a.y), std::abs(a.z)}) > 180) return false;
        if (k.offset) {
            const auto d = *k.offset;
            if (!finite(d) || std::max({std::abs(d.x), std::abs(d.y), std::abs(d.z)}) > 2) return false;
            if (k.joint != 0) {
                if (!probe.joints[static_cast<std::size_t>(k.joint)].foot ||
                    a.x != 0 || a.y != 0 || a.z != 0) return false;
                // One leg cannot use a pad trajectory and FK overrides at
                // the same time. The toe still has its own rotation channel.
                for (const auto& other : keys)
                    if (!other.offset && other.joint >= k.joint - 2 && other.joint <= k.joint)
                        return false;
                targets = true;
            }
        }
        for (const auto& other : keys.first(i)) {
            if (k.joint == other.joint && k.step == other.step) return false;
        }
    }
    std::copy(keys.begin(), keys.end(), keys_.begin());
    count_ = keys.size();
    padTargets_ = targets;
    // Group the private copy once so sampling can find adjacent keys
    // without rescanning every channel for each joint in every frame.
    const auto sorted = std::span(keys_).first(count_);
    std::ranges::sort(sorted, {}, [](const Key& k) {
        return std::pair{k.joint, k.step};
    });
    vertical_.fill({});
    if (padTargets_) {
        const auto root = std::ranges::equal_range(sorted, 0, {}, &Key::joint);
        const auto endpoint = [&](const Key& key, Vec3& point) {
            auto request = settings;
            request.phase = static_cast<double>(key.step) / steps;
            Pose base;
            if (!sample(request, base)) return false;
            point = base.joints[0].position + *key.offset;
            return true;
        };
        for (auto a = root.begin(); a != root.end(); ++a) {
            const auto b = a + 1 == root.end() ? root.begin() : a + 1;
            bool tucked;
            if (!flightEdge(*a, *b) || !padsMatch(sorted, probe, *a, *b, tucked)) continue;
            const auto rise = b->offset->z - a->offset->z;
            auto& arc = vertical_[static_cast<std::size_t>(a->step)];
            arc = {tucked ? VerticalArc::tuck : VerticalArc::rigid, rise};
            if (!tucked) continue;

            // Root and pad keys bound the path. An independent rotation
            // still applies in FK while the whole pose follows the arc.
            arc.trajectory = endpoint(*a, arc.from) && endpoint(*b, arc.to);

            // Carry the flight velocity through ground contact. Limit the
            // Hermite tangent to three times the secant so a shallow crouch
            // cannot dip below its key, even on a long preparation.
            const bool rising = rise > 0;
            const auto contact = rising ? a : b;
            const auto crouch = rising ? (a == root.begin() ? root.end() : a) - 1
                                       : (b + 1 == root.end() ? root.begin() : b + 1);
            if (!crouch->offset || crouch->offset->z >= 0) continue;
            const double depth = contact->offset->z - crouch->offset->z;
            if (depth <= 0) continue;
            const auto start = rising ? crouch : contact;
            const double width = spacing(*start, rising ? *contact : *crouch);
            const double slope = 2 * std::abs(rise) / spacing(*a, *b);
            vertical_[static_cast<std::size_t>(start->step)] =
                {rising ? VerticalArc::push : VerticalArc::absorb, std::min(slope * width, 3 * depth)};
        }
    }
    settings_ = settings;
    return true;
}

template<bool Position>
Vec3 Take::curve(int joint, double phase, std::optional<Vec3>* trajectory) const noexcept {
    if (!(phase >= 0 && phase <= 1)) return {};
    const auto keys = std::span(keys_).first(count_);
    const auto value = [](const Key& key) {
        if constexpr (Position) return key.offset.value_or(Vec3{});
        else return key.degrees;
    };
    const auto track = std::ranges::equal_range(keys, joint, {}, &Key::joint);
    if (track.empty()) return {};
    if (track.size() == 1) return value(track.front());

    const double time = phase * steps;
    auto b = std::ranges::lower_bound(track, time, {}, &Key::step);
    if (b == track.end()) b = track.begin();
    const auto a = (b == track.begin() ? track.end() : b) - 1;
    const double width = spacing(*a, *b);
    const double elapsed = time - a->step + (time < a->step ? steps : 0);
    if (elapsed < 1e-9) return value(*a);
    if (width - elapsed < 1e-9) return value(*b);
    const double t = elapsed / width;
    const double blend = t * t * (3 - 2 * t);
    auto result = value(*a) + blend * (value(*b) - value(*a));
    if (track.size() > 2) {
        const auto before = (a == track.begin() ? track.end() : a) - 1;
        const auto after = b + 1 == track.end() ? track.begin() : b + 1;
        const auto start = tangent(*before, *a, *b, value);
        const auto end = tangent(*a, *b, *after, value);
        result = result + (width * t * (1 - t)) * ((1 - t) * start - t * end);
    }
    if constexpr (Position) {
        const auto& arc = vertical_[static_cast<std::size_t>(a->step)];
        if (arc.kind == VerticalArc::regular || !a->offset || !b->offset) return result;
        const double from = a->offset->z, change = b->offset->z - from;
        if (arc.kind == VerticalArc::rigid || arc.kind == VerticalArc::tuck) {
            // Common parabolic motion plus a relative fold with zero speed
            // and acceleration at the ground and apex, in either direction.
            const double rise = arc.kind == VerticalArc::rigid ? change : arc.amount;
            const double ballistic = rise > 0 ? t * (2 - t) : t * t;
            const double fold = t * t * t * (10 + t * (6 * t - 15));
            if (arc.trajectory) {
                // Equal horizontal root and pad offsets must stay equal
                // despite different surrounding crouch and recovery keys.
                result = *a->offset + t * (*b->offset - *a->offset);
                if (trajectory) {
                    auto point = arc.from + t * (arc.to - arc.from);
                    point.z = arc.from.z + ballistic * (arc.to.z - arc.from.z);
                    *trajectory = point;
                }
            }
            result.z = from + rise * ballistic + (change - rise) * fold;
        } else if (joint == 0) {
            const double contact = arc.kind == VerticalArc::push ? t : 1 - t;
            result.z = from + change * blend - arc.amount * t * (1 - t) * contact;
        }
    }
    return result;
}

Vec3 Take::angles(int joint, double phase) const noexcept {
    return curve<false>(joint, phase);
}

Vec3 Take::offset(int joint, double phase) const noexcept {
    return curve<true>(joint, phase);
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
    std::optional<Vec3> trajectory;
    result.joints[0].position = base.joints[0].position + curve<true>(0, phase, &trajectory);
    if (result.joints[0].position.z < 0) return false;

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
    if ((feet == FootPlacement::preserveGait || padTargets_) &&
        !preserveFeet(base, std::span(keys_).first(count_), *this, phase, result, feet)) return false;
    if (trajectory) alignFlight(result, *trajectory);
    out = result;
    return true;
}
} // namespace af
