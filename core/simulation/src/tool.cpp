#include <af/tool.hpp>

#include <algorithm>
#include <cmath>
#include <limits>
#include <numbers>

namespace af::tool {
namespace {
bool rigid(const Frame& f) noexcept {
    constexpr double tolerance = 1e-10;
    const auto unit = [](Vec3 v) { return std::abs(dot(v, v) - 1) <= tolerance; };
    return finite(f.origin) && unit(f.x) && unit(f.y) && unit(f.z) &&
           std::abs(dot(f.x, f.y)) <= tolerance && std::abs(dot(f.y, f.z)) <= tolerance &&
           std::abs(dot(f.z, f.x)) <= tolerance;
}

bool valid(const Throw& p) noexcept {
    const auto positive = [](double a) { return std::isfinite(a) && a > 0; };
    return finite(p.start) && finite(p.goal) && finite(p.grip) &&
           p.start.y == p.goal.y && p.grip.y == 0 &&
           positive(p.mass) && positive(p.halfX) && positive(p.halfZ) && positive(p.duration) &&
           p.gravity >= 0 && std::isfinite(p.gravity) && std::isfinite(p.turns);
}

// Maximum separating gap along the four unit face normals. A positive
// value is a lower bound on separation. Nonpositive means closed-set overlap.
double gap(const Throw& p, const Frame& box, const Panel& panel) noexcept {
    const Vec3 half{(panel.right - panel.left) * .5, 0, (panel.top - panel.bottom) * .5};
    const auto offset = box.origin - (Vec3{panel.left, 0, panel.bottom} + half);
    const auto separate = [&](Vec3 n) {
        const double width = p.halfX * std::abs(dot(n, box.x)) + p.halfZ * std::abs(dot(n, box.z));
        return std::abs(dot(offset, n)) - width - half.x * std::abs(n.x) - half.z * std::abs(n.z);
    };
    return std::max({separate({1, 0, 0}), separate({0, 0, 1}), separate(box.x), separate(box.z)});
}
} // namespace

std::optional<Frame> compose(const Frame& parent, const Frame& local) noexcept {
    if (!rigid(parent) || !rigid(local)) return std::nullopt;
    Frame result{parent.point(local.origin), parent.direction(local.x),
                 parent.direction(local.y), parent.direction(local.z)};
    if (!rigid(result)) return std::nullopt;
    return result;
}

std::optional<Frame> relative(const Frame& parent, const Frame& world) noexcept {
    const auto inverse = [&](Vec3 a) {
        return Vec3{dot(a, parent.x), dot(a, parent.y), dot(a, parent.z)};
    };
    if (!rigid(parent) || !rigid(world)) return std::nullopt;
    Frame result{inverse(world.origin - parent.origin), inverse(world.x), inverse(world.y), inverse(world.z)};
    if (!rigid(result)) return std::nullopt;
    return result;
}

std::optional<Flight> sample(const Throw& p, double seconds) noexcept {
    if (!valid(p) || !(seconds >= 0 && seconds <= p.duration)) return std::nullopt;
    const double phase = seconds / p.duration;
    const double turn = 2 * std::numbers::pi * p.turns;
    if (!std::isfinite(turn)) return std::nullopt;
    const double angle = phase * turn;
    const double c = std::cos(angle), s = std::sin(angle);
    const Vec3 up{0, 0, p.gravity};
    const Vec3 centre = (1 - phase) * p.start + phase * p.goal + .5 * seconds * (p.duration - seconds) * up;
    const Vec3 velocity = (p.goal - p.start) / p.duration + (.5 * p.duration - seconds) * up;
    Flight flight{{centre, {c, 0, s}, {0, 1, 0}, {-s, 0, c}}, velocity, {0, -turn / p.duration, 0}, angle};
    if (!finite(centre) || !finite(velocity) || !finite(flight.angular) ||
        !finite(flight.body.point(p.grip)) || !finite(flight.velocityAt(p.grip))) return std::nullopt;
    return flight;
}

std::optional<Sweep> sweep(const Throw& p, Panel panel) noexcept {
    const auto first = sample(p, 0), last = sample(p, p.duration);
    if (!first || !last || !(panel.left < panel.right && panel.bottom < panel.top)) return std::nullopt;

    // The midpoint separating axis stays fixed for the certificate. The
    // speed bound covers translation and every material point of the box,
    // even when its active separating axis changes within the interval.
    const double radius = std::hypot(p.halfX, p.halfZ);
    const double speed = std::max(length(first->velocity), length(last->velocity)) +
                         radius * std::abs(first->angular.y);
    const double scale = 1 + length(p.start) + length(p.goal) + radius + speed * p.duration +
                         std::abs(panel.left) + std::abs(panel.right) + std::abs(panel.top) +
                         std::abs(panel.bottom);
    if (!std::isfinite(scale)) return std::nullopt;
    const double margin = 64 * std::numeric_limits<double>::epsilon() * scale;
    using Result = Sweep::Result;
    if (gap(p, first->body, panel) <= 0) return Sweep{Result::hit, 0, 0};
    Sweep result{Result::unresolved, 0, p.duration};
    if (gap(p, last->body, panel) <= 0) result.result = Result::hit;

    int budget = 8192;
    const auto search = [&](auto& self, double a, double b, int depth) -> bool {
        if (a >= result.witnessTime || !budget) return true;
        --budget;
        const double mid = a + (b - a) * .5;
        const auto body = sample(p, mid);
        if (!body) return false;
        const double separation = gap(p, body->body, panel);
        if (separation > .5 * (b - a) * speed + margin) {
            if (result.clearUntil == a) result.clearUntil = b;
            return true;
        }
        if (separation <= 0 && mid < result.witnessTime) {
            result.result = Result::hit;
            result.witnessTime = mid;
        }
        if (!depth || mid == a || mid == b) return true;
        return self(self, a, mid, depth - 1) && self(self, mid, b, depth - 1);
    };
    if (!search(search, 0, p.duration, 34)) return std::nullopt;
    if (result.clearUntil == p.duration && result.result != Result::hit) result.result = Result::clear;
    return result;
}

std::optional<Stop> capture(const Throw& p, Constraint constraint) noexcept {
    const auto impact = sample(p, p.duration);
    if (!impact || (constraint != Constraint::pin && constraint != Constraint::weld)) return std::nullopt;
    const auto r = impact->body.direction(p.grip);
    const double inertia = p.mass * (p.halfX * p.halfX + p.halfZ * p.halfZ) / 3;
    const double aboutPin = inertia + p.mass * dot(r, r);
    if (!(inertia > 0 && std::isfinite(aboutPin))) return std::nullopt;
    const auto energy = [&](Vec3 v, Vec3 w) {
        return .5 * (p.mass * dot(v, v) + inertia * dot(w, w));
    };
    // Only a bilateral pin conserves angular momentum about the fixed grip.
    const double spin = inertia * impact->angular.y - cross(r, p.mass * impact->velocity).y;
    Stop stop{};
    if (constraint == Constraint::pin) stop.angular.y = spin / aboutPin;
    stop.velocity = -cross(stop.angular, r);
    stop.impulse = p.mass * (stop.velocity - impact->velocity);
    stop.coupleY = inertia * (stop.angular.y - impact->angular.y) - cross(r, stop.impulse).y;
    stop.beforeJ = energy(impact->velocity, impact->angular);
    stop.afterJ = energy(stop.velocity, stop.angular);
    if (!finite(stop.velocity) || !finite(stop.angular) || !finite(stop.impulse) ||
        !std::isfinite(stop.coupleY) || !std::isfinite(stop.beforeJ) || !std::isfinite(stop.afterJ))
        return std::nullopt;
    return stop;
}
} // namespace af::tool
