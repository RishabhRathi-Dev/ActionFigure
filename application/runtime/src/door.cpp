#include <af/door.hpp>

#include <algorithm>
#include <array>
#include <cmath>

namespace af {
namespace {

struct Progress {
    double value, rate, acceleration;
};

// Rest-to-rest clocks from chapter 25. Differentiate in physical time.
Progress progress(double u, double duration, ReachTiming timing) noexcept {
    const double v = 1 - u;
    const double d2 = duration * duration;
    if (timing == ReachTiming::early) {
        return {u*u*u * (20 + u * (-45 + u * (36 - 10*u))),
                60*u*u*v*v*v / duration, 60*u*v*v * (2 - 5*u) / d2};
    }
    return {u*u*u * (10 + u * (-15 + 6*u)),
            30*u*u*v*v / duration, 60*u*v * (1 - 2*u) / d2};
}

Vec3 perpendicular(Vec3 p) noexcept { return {-p.z, 0, p.x}; }
double moment(Vec3 r, Vec3 force) noexcept { return r.x * force.z - r.z * force.x; }

// Shoulder-relative endpoints and accelerations. Hand orientation is fixed
// in world space. Each cut includes all distal uniform rods plus the load.
Vec3 requiredTorque(const std::array<Vec3, 4>& joint, const std::array<Vec3, 4>& accel,
                    const std::array<double, 3>& alpha, double payload) noexcept {
    constexpr std::array mass{2.0, 1.0, .4};
    constexpr Vec3 gravity{0, 0, -9.81};
    const auto torque = [&](std::size_t cut) {
        double net = moment(joint[3] - joint[cut], payload * (accel[3] - gravity));
        for (std::size_t i = cut; i < mass.size(); ++i) {
            const Vec3 r = joint[i+1] - joint[i];
            const Vec3 centre = joint[i] + .5 * r;
            const Vec3 a = .5 * (accel[i] + accel[i+1]);
            const double inertia = mass[i] * dot(r, r) / 12;
            net += moment(centre - joint[cut], mass[i] * (a - gravity)) + inertia * alpha[i];
        }
        return net;
    };
    return {torque(0), torque(1), torque(2)};
}

bool validFixture(const DoorFixture& f) noexcept {
    return (!f.capacityTime || (*f.capacityTime >= 0 && *f.capacityTime <= 2.5)) &&
           f.retained >= 0 && f.retained <= 1 && f.handLever >= .01 && f.handLever <= 2 &&
           f.request >= 0 && f.request <= 1000 && f.secondLimit >= 0 && f.secondLimit <= 1000;
}

double firstLimit(const DoorFixture& f, double retained) noexcept {
    return 200 * retained * .04 / f.handLever;
}

// The first hand clips during the rise. Once the second hand has joined,
// both shares fade together over the final twelve frames (chapter 20.5).
void loads(const DoorFixture& f, DoorState& state) noexcept {
    const double t = state.seconds;
    const double rise = std::clamp((t - 1) / .2, 0.0, 1.0);
    const double join = std::clamp((t - 1.6) / .1, 0.0, 1.0);
    const double fade = std::clamp((2 - t) / .2, 0.0, 1.0);
    const double request = f.request * rise;
    state.firstBound = firstLimit(f, state.retained);
    const double first = std::min(request, state.firstBound);
    state.requested = request * fade;
    state.first = first * fade;
    state.second = std::min(request - first, f.secondLimit) * join * fade;
}

// On each side of the capacity step these loads are piecewise linear.
// Split at every slope change, including any saturation during the rise.
void integrate(const DoorFixture& f, DoorState& state, double end) noexcept {
    const double bound = firstLimit(f, state.retained);
    const double saturation = f.request > bound ? 1 + .2 * bound / f.request : 1.2;
    for (const double knot : {1.0, saturation, 1.2, 1.6, 1.7, 1.8, 2.0, end}) {
        if (knot <= state.seconds || knot > end) continue;
        const double halfTime = .5 * (knot - state.seconds);
        const auto start = state;
        state.seconds = knot;
        loads(f, state);
        state.requestedImpulse += halfTime * (start.requested + state.requested);
        state.firstImpulse += halfTime * (start.first + state.first);
        state.secondImpulse += halfTime * (start.second + state.second);
    }
}
} // namespace

std::optional<ReachSample> loadedReach(double seconds, const ReachFixture& f) noexcept {
    if (!(seconds >= 0 && seconds <= 120 && f.duration >= 1.0/60 && f.duration <= 120 &&
          f.payload >= 0 && f.payload <= 100 && f.capacityTime >= 0 && f.capacityTime <= 120 &&
          f.retained >= 0 && f.retained <= 1) ||
        (f.timing != ReachTiming::even && f.timing != ReachTiming::early)) return std::nullopt;
    const Progress s = progress(std::min(1.0, seconds / f.duration), f.duration, f.timing);
    constexpr double upper = .30, lower = .25;
    constexpr Vec3 shoulder{0, 0, 1.4}, path{.2, 0, .3};
    const Vec3 wrist = Vec3{.25, 0, -.3} + path * s.value;
    const Vec3 hand = wrist + Vec3{.10, 0, 0};
    const Vec3 velocity = path * s.rate;
    const Vec3 acceleration = path * s.acceleration;

    // Circle intersection on the incoming elbow-down branch. The absolute
    // angular rates and accelerations use the same two-column Jacobian.
    const double d2 = dot(wrist, wrist);
    const double along = (upper*upper - lower*lower + d2) / (2 * d2);
    const double normal2 = upper*upper / d2 - along*along;
    if (!(normal2 > 0)) return std::nullopt;
    const Vec3 e = along * wrist - std::sqrt(normal2) * perpendicular(wrist);
    const Vec3 forearm = wrist - e;
    const double det = moment(e, forearm);
    if (!(det > 1e-10)) return std::nullopt;
    const double w1 = dot(forearm, velocity) / det, w2 = -dot(e, velocity) / det;
    const Vec3 rhs = acceleration + e * (w1*w1) + forearm * (w2*w2);
    const double a1 = dot(forearm, rhs) / det, a2 = -dot(e, rhs) / det;
    const Vec3 elbowAcceleration = a1 * perpendicular(e) - e * (w1*w1);
    const Vec3 torque = requiredTorque({Vec3{}, e, wrist, hand},
                                      {Vec3{}, elbowAcceleration, acceleration, acceleration},
                                      {a1, a2, 0}, f.payload);
    const double retained = seconds < f.capacityTime ? 1 : f.retained;
    // Only the positive source is weakened. The 10 N opposing cable stays taut.
    const double limit = .05 * (300 * retained - 10);
    return ReachSample{shoulder + hand, velocity, shoulder + e, torque, limit,
                       std::max(0.0, torque.x - limit)};
}

DoorSession::DoorSession(DoorFixture fixture) noexcept : fixture_(fixture) {
    if (validFixture(fixture_)) loads(fixture_, state_);
}

std::optional<DoorState> DoorSession::advance(double seconds, KeySide side) noexcept {
    if (!validFixture(fixture_) || !(seconds >= state_.seconds && seconds <= 2.5) ||
        (side != KeySide::before && side != KeySide::after)) return std::nullopt;
    const auto key = fixture_.capacityTime;
    if (key && seconds == *key && side == KeySide::before && state_.capacityEvents)
        return std::nullopt;

    auto next = state_;
    if (key && !next.capacityEvents && (seconds > *key || (seconds == *key && side == KeySide::after))) {
        integrate(fixture_, next, *key); // old limit owns the interval up to the event
        next.retained = fixture_.retained;
        ++next.capacityEvents;
        loads(fixture_, next);
    }
    integrate(fixture_, next, seconds);
    state_ = next;
    return next;
}

std::optional<double> openingAcceleration(double force, const DoorHinge& h) noexcept {
    if (!(force >= 0 && force <= 1000 && h.radius >= 0 && h.radius <= 20 &&
          h.inertia >= 1e-6 && h.inertia <= 1e6 && h.opposition >= 0 && h.opposition <= 1e6))
        return std::nullopt;
    return (force * h.radius - h.opposition) / h.inertia;
}
} // namespace af
