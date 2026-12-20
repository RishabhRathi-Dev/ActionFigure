#include <af/body_session.hpp>
#include <af/dynamics.hpp>

namespace af {
bool BodySession::begin(Species species, const Pose& start, const Pose& next,
                        const PhysicsSettings& settings, double dt, const MuscleRig* muscles,
                        const Pose* penultimate) noexcept {
    BodyModel model;
    BodyState state;
    PointVectors forward{};
    if (!valid(settings) || !(dt >= .0005 && dt <= 1.0/120) ||
        !compileBody(species, start, settings.loadScale, model) ||
        settings.condition.point >= model.count ||
        !bodyTargets(model, start, state.position) || !bodyTargets(model, next, forward)) return false;

    // A periodic reference supplies the preceding secant in the previous
    // cycle. This makes the first acceleration a true central difference.
    PointVectors prior{};
    if (penultimate && !bodyTargets(model, *penultimate, prior)) return false;
    StepReport report;
    state.target = state.position;
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto p = state.position[i];
        if (p.z < -1e-8) return false;
        const auto delta = penultimate ? p - prior[i] + Vec3{start.travel, 0, 0} : forward[i] - p;
        state.velocity[i] = delta / dt;
        state.targetVelocity[i] = state.velocity[i];
        if (length(state.velocity[i]) > 200) return false;
        report.com = report.com + p * (model.points[i].mass / model.totalMass);
    }
    CompiledMuscles routes;
    if (muscles && !compileMuscles(model, *muscles, routes)) return false;
    muscles_ = routes;
    model_ = model;
    settings_ = settings;
    dt_ = dt;
    state_ = state;
    report_ = report;
    floorPeak_ = {};
    return true;
}

bool BodySession::advance(std::uint64_t tick, const Pose& target, Vec3 impulse) noexcept {
    if (tick == 0 || tick - 1 != state_.tick) return false;
    BodyState next;
    StepReport report;
    if (!trialBody(model_, state_, settings_, dt_, target, impulse, next, report, &muscles_)) return false;
    state_ = next;
    report_ = report;
    if (report.groundForce.z > floorPeak_.force)
        floorPeak_ = {report.groundForce.z, tick, static_cast<double>(tick) * dt_};
    return true;
}

bool BodySession::releaseProp(ReleasedProp& out) noexcept {
    if (!state_.tick || model_.prop == Prop::none || settings_.assisted ||
        settings_.movement == Movement::walk || report_.groundForce.z != 0) return false;
    // The branch begins in flight. Do not transfer a point still touching
    // the environment or alter any velocity or muscle activation on release.
    for (std::size_t i = 0; i < model_.count; ++i)
        if (state_.position[i].z <= 1e-6 || report_.contact[i].z != 0) return false;

    BodyModel free = model_;
    const auto i = --free.count;
    free.points[i] = {};
    free.prop = Prop::none;
    free.totalMass -= model_.propMass;
    free.propMass = 0;
    if (muscles_.count() && !muscles_.rebind(free)) return false;

    out = {model_.prop, model_.propMass, state_.position[i], state_.velocity[i]};
    model_ = free;
    settings_.launch.reset();
    state_.activation[i] = {};
    if (settings_.condition.point == i) {
        settings_.condition.point = 0;
        settings_.condition.channel = -1;
        settings_.condition.scale = 1;
    }
    state_.position[i] = state_.velocity[i] = state_.target[i] = state_.targetVelocity[i] = {};
    report_.com = {};
    for (std::size_t j = 0; j < model_.count; ++j)
        report_.com = report_.com + state_.position[j] * (model_.points[j].mass / model_.totalMass);
    return true;
}
} // namespace af
