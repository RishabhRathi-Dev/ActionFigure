#include "mechanics.hpp"

#include <algorithm>

namespace af::mechanics {
namespace {

// Each parent carries six ideal offset attachment sites. They translate
// with that parent and rotate with the whole body's hip/chest frame.
// This is a synthetic transmission for a rod model without link twist.
struct Frame {
    std::size_t right{};
    Vec3 a{}, b{};
    double width{}, span{};
    std::array<Vec3, 3> axis{};

    bool bind(const BodyModel& model, const PointVectors& p) noexcept {
        // Built-in joint order has been checked by bodyTargets.
        right = model.species == Species::human || model.species == Species::dinosaur ? 12 : 13;
        a = p[3] - p[right];
        b = p[2] - p[0];
        width = norm(a);
        if (!(width > 1e-6)) return false;
        const auto y = a / width;
        const auto torso = b - y * dot(y, b);
        span = norm(torso);
        if (!(span > 1e-6)) return false;
        const auto z = torso / span;
        axis = {cross(y, z), y, z};
        return finite(axis[0]);
    }

    // Pull back the attachment moment through the frame Jacobian. With
    // the hip axis fixed, only chest motion along X rotates the frame
    // about Y. Hip motion supplies the remaining two components.
    void react(Vec3 moment, PointVectors& impulse) const noexcept {
        const auto chest = axis[0] * (dot(moment, axis[1]) / span);
        const auto hip = cross(moment - cross(b, chest), axis[1]) / width;
        impulse[2] = impulse[2] + chest;
        impulse[0] = impulse[0] - chest;
        impulse[3] = impulse[3] + hip;
        impulse[right] = impulse[right] - hip;
    }
};

} // namespace

bool recruit(const BodyModel& model, const BodyState& state, PointVectors& requests,
             double dt, const PhysicsSettings& settings, Channels& activation,
             LocomotionReport& report) noexcept {
    Frame frame;
    if (!frame.bind(model, state.position)) return false;
    // Installed force is independent of payload and scene gravity. The
    // exact first-order response gives both endpoint and mean activation.
    constexpr double tau = .002;
    const double limit = settings.capacity * (8 * 9.81) * (model.totalMass - model.propMass);
    const double response = -std::expm1(-dt / tau);
    const double retained = response * tau / dt;
    Vec3 moment{};
    for (std::size_t i = model.count; --i > 0;) {
        const auto& link = model.points[i];
        const auto parent = static_cast<std::size_t>(link.parent);
        requests[parent] = requests[parent] + requests[i];
        const auto r = state.position[i] - state.position[parent];
        const double d = .5 * link.rest;
        if (!(dot(r,r) > 1e-12)) return false;
        // Only the transverse part is controllable. The actual cables
        // also compress the rod. Leave that load to the constraint solve.
        const auto transverse = requests[i] - r * (dot(r, requests[i]) / dot(r,r));
        Vec3 pull{};
        for (std::size_t j = 0; j < 3; ++j) {
            const auto axis = frame.axis[j];
            const std::array<Vec3, 2> paths{axis*d - r, axis*(-d) - r};
            std::array<double, 2> lengths{}, gains{};
            double need = dot(transverse, axis);
            for (std::size_t k = 0; k < 2; ++k) {
                const double old = state.activation[i][2*j+k];
                lengths[k] = norm(paths[k]);
                if (!(old >= 0 && old <= 1 && lengths[k] > 1e-8)) return false;
                gains[k] = limit * dt * d / lengths[k];
                need -= (k == 0 ? 1 : -1) * retained * old * gains[k];
            }
            if (!std::isfinite(need)) return false;
            for (std::size_t k = 0; k < 2; ++k) {
                const auto channel = 2*j+k;
                const double old = state.activation[i][channel];
                const double wanted = settings.strength > 0 ? std::max(0., k == 0 ? need : -need) : 0;
                const double available = (1 - retained) * gains[k];
                const double excitation = available > 0 ? std::min(1., wanted / available) : 0;
                const double end = old + response * (excitation - old);
                const double tension = limit * (retained * old + (1 - retained) * excitation);
                activation[i][channel] = end;
                report.tension[i][channel] = tension;
                report.peakActivation = std::max(report.peakActivation, end);
                report.peakTension = std::max(report.peakTension, tension);
                report.saturated += wanted > available;
                ++report.routes;
                pull = pull + paths[k] * (dt * tension / lengths[k]);
            }
        }
        report.impulse[i] = report.impulse[i] + pull;
        report.impulse[parent] = report.impulse[parent] - pull;
        moment = moment - cross(r, pull);
    }
    frame.react(moment, report.impulse);
    return finite(moment);
}
} // namespace af::mechanics
