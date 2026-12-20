#pragma once

#include <af/body_session.hpp>

#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace audit {

// Remove all measured external impulses and each reported cable load.
// A hidden servo could conserve global momentum, but could not leave a
// purely axial reaction across every cut in the tree.
inline void locomotion(const af::BodySession& body, const af::BodyState& old,
                       const af::PhysicsSettings& settings) {
    using namespace af;
    const auto& model = body.model();
    const auto& next = body.state();
    const auto& report = body.report();
    const auto& drive = report.locomotion;
    const double dt = body.dt(), tol = 1e-8 * model.totalMass;
    const double capacity = (model.totalMass - model.propMass) * 9.81 * 8 * settings.capacity;
    const double response = 1 - std::exp(-dt / .002);
    if (report.assistForce != 0 || report.work.motors != 0 || report.work.guide != 0 ||
        drive.routes != 6 * static_cast<int>(model.count-1) || drive.saturated ||
        !(drive.peakTension > 0 && drive.peakTension <= capacity))
        throw std::runtime_error("unexpected drive or saturated route");
    Vec3 force{}, torque{};
    double work{}, peak{}, activation{};
    PointVectors reaction{};
    for (std::size_t i = 0; i < model.count; ++i) {
        for (std::size_t k = 0; k < 6; ++k) {
            const double start = old.activation[i][k], end = next.activation[i][k];
            const double command = start + (end-start)/response;
            const double tension = drive.tension[i][k];
            const double mean = command - (end-start)*.002/dt;
            if (!(end >= 0 && end <= 1 && command >= -1e-12 && command <= 1+1e-12 &&
                  tension >= 0 && tension <= capacity && std::abs(mean * capacity - tension) <= tol))
                throw std::runtime_error("invalid excitation or tension");
            peak = std::max(peak, tension);
            activation = std::max(activation, end);
        }
        const auto j = drive.impulse[i];
        force = force + j;
        torque = torque + cross(old.position[i] - old.position[0], j);
        work += dot(j, (old.velocity[i] + next.velocity[i]) * .5);
        const auto dv = next.velocity[i] - old.velocity[i] + Vec3{0,0,dt*settings.gravity};
        reaction[i] = model.points[i].mass * dv - report.contact[i] - j;
    }
    if (drive.peakTension != peak || drive.peakActivation != activation ||
        !(length(force) <= tol && length(torque) <= tol && std::abs(work-drive.work) <= tol &&
          std::abs(work-report.work.muscle) <= tol && std::abs(report.work.residual()) <= tol))
        throw std::runtime_error("actuator impulse, torque or work mismatch");
    for (std::size_t i = model.count; --i > 0;) {
        const auto parent = static_cast<std::size_t>(model.points[i].parent);
        const auto axis = normalized(old.position[i] - old.position[parent]);
        if (!(length(cross(axis, reaction[i])) <= tol))
            throw std::runtime_error("unexplained transverse drive");
        reaction[parent] = reaction[parent] + reaction[i];
    }
    if (!(length(reaction[0]) <= tol)) throw std::runtime_error("unexplained root drive");
}

} // namespace audit
