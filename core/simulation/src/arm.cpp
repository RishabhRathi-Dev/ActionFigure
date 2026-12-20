#include <af/simulation.hpp>
#include <af/contact_pair.hpp>

#include <algorithm>
#include <cmath>
#include <limits>
#include <numbers>

namespace af {
namespace {

// Chapter 47.2. Fixed marker Jacobian and mass of the three rods plus the
// 1 kg payload. Gravity and the opposing drives cancel at the preloaded pose.
constexpr Vec3 normal{0.55, 53.0 / 180, 0.10};
constexpr Vec3 tangent{0, -std::numbers::sqrt2 / 9, 0};
constexpr double radius = 0.05;
constexpr double tendonK = 20'000;
constexpr double fibreK = 5'000;
constexpr double viscosity = 100;
constexpr double activationTime = 0.040;
constexpr Vec3 jointK{100, 40, 10};
constexpr Vec3 damping{2, 0.8, 0.2};
constexpr Vec3 diagonal = Vec3{3592, 998, 68} / 6000;
constexpr double m21 = 1467.0 / 6000, m31 = 392.0 / 6000, m32 = 208.0 / 6000;

Vec3 mass(Vec3 v) noexcept {
    return {dot({diagonal.x, m21, m31}, v),
            dot({m21, diagonal.y, m32}, v),
            dot({m31, m32, diagonal.z}, v)};
}

Vec3 componentProduct(Vec3 a, Vec3 b) noexcept {
    return {a.x * b.x, a.y * b.y, a.z * b.z};
}

// Specialized lower Cholesky factor. The fixed positive definite mass
// matrix receives only positive diagonal increments over the allowed steps.
struct Factor {
    double l11, l21, l31, l22, l32, l33;

    explicit Factor(Vec3 d) noexcept
        : l11(std::sqrt(d.x)), l21(m21 / l11), l31(m31 / l11),
          l22(std::sqrt(d.y - l21 * l21)), l32((m32 - l31 * l21) / l22),
          l33(std::sqrt(d.z - l31 * l31 - l32 * l32)) {}

    Vec3 solve(Vec3 b) const noexcept {
        const double a = b.x / l11;
        const double c = (b.y - l21 * a) / l22;
        const double z = (b.z - l31 * a - l32 * c) / (l33 * l33);
        const double y = (c - l32 * z) / l22;
        return {(a - l21 * y - l31 * z) / l11, y, z};
    }
};

struct Reaction {
    double up{}, forward{}; // Impulses, N s
    Support support{Support::absent};
};

// Columns of the joint response to a unit normal or tangent impulse.
struct Shelf {
    Vec3 up, forward;
    double nn, nt, tt;

    explicit Shelf(const Factor& system) noexcept
        : up(system.solve(normal)), forward(system.solve(tangent)),
          nn(dot(normal, up)), nt(dot(normal, forward)), tt(dot(tangent, forward)) {}

    std::optional<Reaction> resolve(Vec3 free, double gapRate, double friction) const noexcept {
        const double n = dot(normal, free) + gapRate;
        if (n >= 0) return Reaction{0, 0, Support::separated};
        const double t = dot(tangent, free);
        const auto [status, pn, pt] = solveContactPair(nn, nt, tt, -n, -t, 1e-9);
        if (status != PairStatus::unique) return std::nullopt;
        if (pn >= 0 && std::abs(pt) <= friction * pn) {
            return Reaction{pn, pt, Support::sticking};
        }
        // If the tangential equality fails, re-solve both components at
        // the cone boundary. Clipping pt alone leaves normal velocity.
        const double ratio = std::copysign(friction, pt);
        const double response = nn + ratio * nt;
        if (!(response > 0)) return std::nullopt;
        const double impulse = -n / response;
        return Reaction{impulse, ratio * impulse, Support::sliding};
    }
};

double markerDistance(Vec3 q) noexcept {
    const auto turn = [](double x, double z, double a) {
        return Vec3{x * std::cos(a) - z * std::sin(a), 0, x * std::sin(a) + z * std::cos(a)};
    };
    constexpr double x = 23.0 / 90, z = -std::numbers::sqrt2 / 9;
    const Vec3 marker = turn(x, z, q.x) + turn(0.45 - x, -z, q.x + q.y)
                      + turn(0.10, 0, q.x + q.y + q.z);
    return length(marker - Vec3{0.55, 0, 0});
}

bool valid(const ArmState& state, const ArmInput& input) noexcept {
    return state.tick < std::numeric_limits<std::uint64_t>::max() &&
           finite(state.angleDelta) && finite(state.velocity) &&
           state.activation >= 0 && state.activation <= 1 && std::isfinite(state.fibre) &&
           state.tension >= 0 && std::isfinite(state.tension) &&
           std::abs(state.tension - (armPreload - tendonK * (radius * state.angleDelta.x +
                                                            state.fibre))) <= 1e-8 &&
           std::isfinite(input.downwardForce) && input.capacity >= 0 && std::isfinite(input.capacity) &&
           input.excitation >= 0 && input.excitation <= 1 &&
           input.friction >= 0 && std::isfinite(input.friction) &&
           input.substeps > 0 && input.substeps <= maxArmSubsteps;
}

} // namespace

std::optional<ArmState> trialArm(ArmState state, const ArmInput& input) noexcept {
    if (!valid(state, input)) return std::nullopt;
    const double h = armTickSeconds / input.substeps;
    const double decay = std::exp(-h / activationTime);
    const double fibreTangent = fibreK + viscosity / h;
    const double combined = fibreTangent + tendonK;
    const double series = fibreTangent * tendonK / combined;
    const Vec3 stiffness = jointK + Vec3{radius * radius * series, 0, 0};
    const Factor system(diagonal + damping * h + stiffness * (h * h));
    const Shelf shelf(system);
    double up = 0, forward = 0;

    for (std::uint32_t i = 0; i < input.substeps; ++i) {
        const double activation = std::lerp(input.excitation, state.activation, decay);
        const double active = input.capacity * activation;
        const double previousRoute = armPreload - tendonK * radius * state.angleDelta.x;
        const double fixedFibre = (previousRoute - active + viscosity * state.fibre / h) / combined;
        const double fixedTension = previousRoute - tendonK * fixedFibre;
        const Vec3 fixedDrive{radius * (fixedTension - armPreload), 0, 0};
        const Vec3 load = normal * input.downwardForce;
        const Vec3 rhs = mass(state.velocity)
                       + (fixedDrive - load - componentProduct(jointK, state.angleDelta)) * h;
        const Vec3 free = system.solve(rhs);
        if (!finite(free)) return std::nullopt;

        Reaction reaction;
        Vec3 velocity = free;
        if (input.shelf) {
            // Never insert a shelf through a previously unsupported hand.
            const double gap = dot(normal, state.angleDelta);
            if (!(gap >= -1e-11)) return std::nullopt;
            const double gapRate = std::max(0.0, gap) / h;
            const auto candidate = shelf.resolve(free, gapRate, input.friction);
            if (!candidate) return std::nullopt;
            reaction = *candidate;
            velocity = free + shelf.up * reaction.up + shelf.forward * reaction.forward;
            const double residual = dot(normal, velocity) + gapRate;
            const double slip = dot(tangent, velocity);
            if (!(reaction.up >= 0 && residual >= -1e-9 &&
                  (reaction.up == 0 || residual <= 1e-9) &&
                  std::abs(reaction.forward) <= input.friction * reaction.up + 1e-12 &&
                  reaction.forward * slip <= 1e-12 &&
                  (reaction.support != Support::sticking || std::abs(slip) <= 1e-9))) {
                return std::nullopt;
            }
        }

        const Vec3 q = state.angleDelta + velocity * h;
        const double fibre = fixedFibre - tendonK * radius * h * velocity.x / combined;
        const double tension = armPreload - tendonK * (radius * q.x + fibre);
        const double fibreForce = active + fibreK * fibre + viscosity * (fibre - state.fibre) / h;
        // Recheck the physical impulse and the series force independently
        // before accepting this substep. A slack tendon needs another model.
        const Vec3 drive{radius * (tension - armPreload), 0, 0};
        const Vec3 passive = componentProduct(jointK, q) + componentProduct(damping, velocity);
        const Vec3 impulse = (drive - load - passive) * h
                           + normal * reaction.up + tangent * reaction.forward;
        if (!(finite(q) && finite(velocity) && tension >= 0 &&
              std::abs(tension - fibreForce) <= 1e-8 &&
              length(mass(velocity - state.velocity) - impulse) <= 1e-9)) {
            return std::nullopt;
        }
        state.angleDelta = q;
        state.velocity = velocity;
        state.activation = activation;
        state.fibre = fibre;
        state.tension = tension;
        state.support = reaction.support;
        up += reaction.up;
        forward += reaction.forward;
    }

    ++state.tick;
    state.normalForce = up / armTickSeconds;
    state.tangentForce = forward / armTickSeconds;
    state.markerError = markerDistance(state.angleDelta);
    state.shoulderShortfall = std::max(0.0, radius * (armPreload - input.capacity)
                                            + normal.x * input.downwardForce);
    if (!std::isfinite(state.normalForce) || !std::isfinite(state.tangentForce) ||
        !std::isfinite(state.markerError) || !std::isfinite(state.shoulderShortfall)) {
        return std::nullopt;
    }
    return state;
}

} // namespace af
