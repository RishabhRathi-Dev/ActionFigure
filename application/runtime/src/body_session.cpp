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
    return true;
}

bool BodySession::advance(std::uint64_t tick, const Pose& target, Vec3 impulse) noexcept {
    if (tick == 0 || tick - 1 != state_.tick) return false;
    BodyState next;
    StepReport report;
    if (!trialBody(model_, state_, settings_, dt_, target, impulse, next, report, &muscles_)) return false;
    state_ = next;
    report_ = report;
    return true;
}
} // namespace af
