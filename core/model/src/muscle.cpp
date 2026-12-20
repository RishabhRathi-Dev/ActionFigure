#include <af/muscle.hpp>
#include <af/motion_math.hpp>

#include <algorithm>
#include <cmath>
#include <iterator>

namespace af {
namespace {

using Parents = std::array<int, max_points>;

struct Preset {
    std::string_view name, from, to;
};

// These are cable controls for the example rigs. Their names describe the
// landmarks they cross. They do not imply a fixed direction of joint torque.
constexpr Preset presets[]{
    {"Left knee", "Left knee", "Left ankle"},
    {"Right knee", "Right knee", "Right ankle"},
    {"Left elbow", "Left elbow", "Left wrist"},
    {"Right elbow", "Right elbow", "Right wrist"},
    {"Left hip", "Spine", "Left knee"},
    {"Right hip", "Spine", "Right knee"},
    {"Left shoulder", "Chest", "Left elbow"},
    {"Right shoulder", "Chest", "Right elbow"},
    {"Neck", "Chest", "Head"},
    {"Tail", "Tail 1", "Tail 4"},
    {"Trunk", "Trunk 2", "Trunk 6"},
};
static_assert(std::size(presets) <= max_muscles);

int findJoint(Species species, const Pose& pose, std::string_view name) noexcept {
    for (std::size_t i = 1; i < pose.count; ++i)
        if (sourceName(species, pose, i) == name) return static_cast<int>(i);
    return -1;
}

bool validAnchor(MuscleAnchor a, std::size_t count) noexcept {
    return a.joint > 0 && static_cast<std::size_t>(a.joint) < count &&
           a.fraction >= 0 && a.fraction <= 1;
}

bool validRoute(const Muscle& m, const BodyModel& model, std::size_t count) noexcept {
    if (!validAnchor(m.origin, count) || !validAnchor(m.insertion, count)) return false;
    if (m.guide.joint != -1 && !validAnchor(m.guide, count)) return false;
    if (!(m.guide.fraction >= 0 && m.guide.fraction <= 1)) return false;
    const auto endpoint = [&](MuscleAnchor a) {
        if (a.fraction == 0) return model.points[static_cast<std::size_t>(a.joint)].parent;
        return a.fraction == 1 ? a.joint : -1;
    };
    const auto distinct = [&](MuscleAnchor a, MuscleAnchor b) {
        if (a.joint == b.joint) return a.fraction != b.fraction;
        return endpoint(a) < 0 || endpoint(a) != endpoint(b);
    };
    if (m.guide.joint == -1)
        return m.origin.joint != m.insertion.joint && distinct(m.origin, m.insertion);
    return (m.origin.joint != m.insertion.joint || m.guide.joint != m.origin.joint) &&
           distinct(m.origin, m.guide) && distinct(m.guide, m.insertion);
}

bool validParameters(const Muscle& m) noexcept {
    return m.capacity >= 0 && m.capacity <= max_muscle_capacity &&
           m.excitation >= 0 && m.excitation <= 1 &&
           m.onset >= 0 && m.onset < m.release && m.release <= 1 &&
           m.restLength >= min_muscle_length && m.restLength <= max_muscle_length &&
           m.stiffness >= 0 && m.stiffness <= max_muscle_stiffness &&
           m.damping >= 0 && m.damping <= max_muscle_damping &&
           m.activationTime >= min_activation_time && m.activationTime <= max_activation_time;
}

struct Activation {
    double endpoint, mean;
};

// Exact endpoint and time integral for a held command. Using the endpoint
// to drive the whole tick nearly doubles a first impulse. The series avoids
// cancellation in the mean for short intervals, including near a window edge.
Activation hold(double old, double command, double interval) noexcept {
    const double blend = motion_math::response(interval);
    const double meanBlend = interval < 1e-4
        ? interval * (.5 - interval * (1.0 / 6 - interval / 24))
        : 1 - blend / interval;
    return {std::clamp(old + blend * (command - old), 0.0, 1.0),
            old + meanBlend * (command - old)};
}

Activation activate(const Muscle& m, double old, double dt, double phase, double phaseStep) noexcept {
    const double interval = dt / m.activationTime;
    if ((m.onset == 0 && m.release == 1) || m.excitation == 0)
        return hold(old, m.excitation, interval);

    // Split at command edges in chronological order. Use fractions of the
    // tick so an edge inside even a very short tick has the correct weight.
    double cursor = 0;
    double mean = 0;
    const auto advance = [&](double offset, double command) {
        if (offset <= 0) return;
        const double end = offset >= phaseStep ? 1 : offset / phaseStep;
        if (end <= cursor) return;
        const double share = end - cursor;
        const auto part = hold(old, command, share * interval);
        old = part.endpoint;
        mean += share * part.mean;
        cursor = end;
    };
    advance(m.onset - phase, 0);
    advance(m.release - phase, m.excitation);
    // At most one wrap since a tick cannot exceed a full cycle.
    const double seam = 1 - phase;
    if (phaseStep > seam) {
        advance(seam + m.onset, 0);
        advance(seam + m.release, m.excitation);
    }
    advance(phaseStep, 0);
    return {old, std::clamp(mean, 0.0, 1.0)};
}

struct Site {
    std::size_t parent, child;
    double fraction;

    Vec3 value(const PointVectors& x) const noexcept {
        return x[parent] * (1 - fraction) + x[child] * fraction;
    }
};

Site site(MuscleAnchor anchor, const Parents& parents) noexcept {
    const auto child = static_cast<std::size_t>(anchor.joint);
    return {static_cast<std::size_t>(parents[child]), child, anchor.fraction};
}

struct Route {
    std::array<Site, 3> sites{};
    std::array<Vec3, 3> direction{}; // force at each site per newton of tension
    std::size_t count{};
    double length{}, rate{};
};

bool measure(const Muscle& m, const Parents& parents, const PointVectors& x,
             const PointVectors& v, Route& route) noexcept {
    route.sites[route.count++] = site(m.origin, parents);
    if (m.guide.joint != -1) route.sites[route.count++] = site(m.guide, parents);
    route.sites[route.count++] = site(m.insertion, parents);
    for (std::size_t i = 1; i < route.count; ++i) {
        const auto& from = route.sites[i-1];
        const auto& to = route.sites[i];
        const Vec3 span = to.value(x) - from.value(x);
        const double distance = length(span);
        if (!(distance >= min_muscle_length && distance <= max_muscle_length)) return false;
        const Vec3 direction = span / distance;
        route.length += distance;
        route.rate += dot(direction, to.value(v) - from.value(v));
        route.direction[i-1] = route.direction[i-1] + direction;
        route.direction[i] = route.direction[i] - direction;
    }
    return route.length <= max_muscle_length && std::isfinite(route.rate);
}

bool fit(const BodyModel& model, const PointVectors& x, const Parents& parents,
         Muscle& muscle) noexcept {
    const auto joints = model.count - (model.prop == Prop::none ? 0 : 1);
    Route route;
    if (!validRoute(muscle, model, joints) || !measure(muscle, parents, x, {}, route)) return false;
    muscle.restLength = route.length;
    return true;
}

// Distribute force with the same weights as the attachment's position.
// This is the transpose of the velocity map and preserves power and moment.
// The lever is for rotating the entire insertion branch about its parent.
void scatter(const Route& route, const Parents& parents, const PointVectors& position,
             double impulse, PointVectors& result, Vec3& lever) noexcept {
    const auto& end = route.sites[route.count - 1];
    const auto apply = [&](std::size_t i, Vec3 direction) {
        result[i] = result[i] + impulse * direction;
        auto branch = i;
        while (branch > end.child) branch = static_cast<std::size_t>(parents[branch]);
        if (branch == end.child)
            lever = lever + cross(position[i] - position[end.parent], direction);
    };
    for (std::size_t i = 0; i < route.count; ++i) {
        const auto& s = route.sites[i];
        apply(s.parent, route.direction[i] * (1 - s.fraction));
        apply(s.child, route.direction[i] * s.fraction);
    }
}

} // namespace

std::string_view muscleName(std::size_t index) noexcept {
    return index < std::size(presets) ? presets[index].name : "Custom";
}

std::string_view muscleName(const Muscle& muscle, const Pose& pose, Species species) noexcept {
    const auto from = sourceName(species, pose, static_cast<std::size_t>(muscle.origin.joint));
    const auto to = sourceName(species, pose, static_cast<std::size_t>(muscle.insertion.joint));
    for (const auto& preset : presets)
        if (preset.from == from && preset.to == to) return preset.name;
    return "Custom";
}

bool fitMuscle(const BodyModel& model, const Pose& pose, Muscle& muscle) noexcept {
    PointVectors x{};
    if (!bodyTargets(model, pose, x)) return false;
    Parents parents{};
    for (std::size_t i = 0; i < pose.count; ++i) parents[i] = model.points[i].parent;
    return fit(model, x, parents, muscle);
}

bool defaultMuscles(const BodyModel& model, const Pose& pose, MuscleRig& out) noexcept {
    PointVectors x{};
    if (!bodyTargets(model, pose, x)) return false;
    Parents parents{};
    for (std::size_t i = 0; i < pose.count; ++i) parents[i] = model.points[i].parent;
    MuscleRig rig;
    rig.species = model.species;
    for (const auto& preset : presets) {
        const int from = findJoint(model.species, pose, preset.from);
        const int to = findJoint(model.species, pose, preset.to);
        if (from < 0 || to < 0) continue;
        auto& muscle = rig.muscles[rig.count++];
        muscle.origin = {from, .35};
        muscle.insertion = {to, .6};
        if (!fit(model, x, parents, muscle)) return false;
        // Set a full isolated pull below the shared safety limit. Passive
        // terms and excitation start at zero so presets alone exert no force.
        const auto effective = [&](MuscleAnchor a) {
            const auto s = site(a, parents);
            return std::min(model.points[s.parent].mass / (1 - s.fraction),
                            model.points[s.child].mass / s.fraction);
        };
        muscle.capacity = std::min(max_muscle_capacity,
                                   12 * std::min(effective(muscle.origin), effective(muscle.insertion)));
    }
    out = rig;
    return true;
}

bool compileMuscles(const BodyModel& model, const MuscleRig& rig, CompiledMuscles& out) noexcept {
    const bool loaded = model.prop != Prop::none;
    if (model.species > Species::elephant || model.prop > Prop::tree ||
        model.count < 3 || model.count > max_joints + (loaded ? 1 : 0) ||
        rig.species != model.species || rig.version != muscle_version || !rig.revision ||
        rig.count > max_muscles) return false;
    const auto joints = model.count - (loaded ? 1 : 0);
    CompiledMuscles candidate;
    double total = 0;
    for (std::size_t i = 0; i < model.count; ++i) {
        const auto& point = model.points[i];
        if (!(point.mass >= 1e-6 && point.mass <= 1e6)) return false;
        if (i == 0) {
            if (point.parent != -1 || point.rest != 0) return false;
        } else if (point.parent < 0 || static_cast<std::size_t>(point.parent) >= i ||
                   !(point.rest >= 1e-6 && point.rest <= 100)) return false;
        candidate.parents_[i] = point.parent;
        candidate.mass_[i] = point.mass;
        candidate.rest_[i] = point.rest;
        total += point.mass;
    }
    if (!(std::abs(total - model.totalMass) <= 1e-9 * total) ||
        model.propMass != (loaded ? candidate.mass_[joints] : 0)) return false;
    for (std::size_t i = 0; i < rig.count; ++i) {
        const auto& muscle = rig.muscles[i];
        if (!validParameters(muscle) || !validRoute(muscle, model, joints)) return false;
    }
    candidate.points_ = model.count;
    candidate.prop_ = model.prop;
    candidate.rig_ = rig;
    out = candidate;
    return true;
}

bool CompiledMuscles::matches(const BodyModel& model) const noexcept {
    if (!points_ || model.species != rig_.species || model.prop != prop_ || model.count != points_)
        return false;
    for (std::size_t i = 0; i < points_; ++i) {
        const auto& point = model.points[i];
        if (point.parent != parents_[i] || point.mass != mass_[i] ||
            !(std::abs(point.rest - rest_[i]) <= 1e-9)) return false;
    }
    return true;
}

bool validMuscleProfile(const BodyModel& body, const Pose& pose, const MuscleRig& rig) noexcept {
    CompiledMuscles compiled;
    if (!compileMuscles(body, rig, compiled)) return false;
    for (std::size_t i = 0; i < rig.count; ++i) {
        auto probe = rig.muscles[i];
        if (!fitMuscle(body, pose, probe)) return false;
    }
    return true;
}

bool stepMuscles(const CompiledMuscles& model, const PointVectors& position,
                 const PointVectors& velocity, double dt, MuscleState& state,
                 MuscleReport& report, double phase, double phaseStep, bool excite) noexcept {
    const auto& rig = model.rig_;
    if (!model.points_ || !(dt >= 1e-7 && dt <= .02) ||
        !(phase >= 0 && phase <= 1 && phaseStep > 0 && phaseStep <= 1) ||
        (state.revision && (state.revision != rig.revision || state.species != rig.species ||
                            state.count != rig.count))) return false;
    for (std::size_t i = 0; i < model.points_; ++i) {
        if (!(dot(position[i], position[i]) <= 1e12 && dot(velocity[i], velocity[i]) <= 1e6))
            return false;
    }
    MuscleReport candidate;
    MuscleState next;
    next.revision = rig.revision;
    next.count = rig.count;
    next.species = rig.species;
    for (std::size_t i = 0; i < rig.count; ++i) {
        const auto& m = rig.muscles[i];
        const double old = state.revision ? state.activation[i] : 0;
        Route route;
        if (!(state.activation[i] >= 0 && state.activation[i] <= 1) ||
            !measure(m, model.parents_, position, velocity, route)) return false;
        auto& sample = candidate.samples[i];
        sample.length = route.length;
        sample.rate = route.rate;
        const auto activation = excite ? activate(m, old, dt, phase, phaseStep)
                                       : hold(old, 0, dt / m.activationTime);
        sample.activation = next.activation[i] = activation.endpoint;
        // A parallel contractile source and passive tension-only spring.
        // A slack passive branch does not transmit damping or compression.
        const double stretch = route.length - m.restLength;
        const double passive = stretch > 0 ? std::max(0.0, m.stiffness * stretch + m.damping * route.rate) : 0;
        sample.tension = std::min(max_muscle_capacity, m.capacity * activation.mean + passive);
        scatter(route, model.parents_, position, sample.tension * dt,
                candidate.impulse, sample.momentArm);
    }
    // Scale the entire field, never individual particles. Clamping one end
    // of a cable independently would inject momentum into a free character.
    for (std::size_t i = 0; i < model.points_; ++i) {
        const double limit = model.mass_[i] * max_muscle_acceleration * dt;
        const double demand = length(candidate.impulse[i]);
        if (demand > limit) candidate.scale = std::min(candidate.scale, limit / demand);
    }
    for (std::size_t i = 0; i < model.points_; ++i)
        candidate.impulse[i] = candidate.impulse[i] * candidate.scale;
    for (std::size_t i = 0; i < rig.count; ++i) {
        auto& sample = candidate.samples[i];
        sample.tension *= candidate.scale;
        sample.work = -sample.tension * sample.rate * dt;
        candidate.work += sample.work;
    }
    report = candidate;
    state = next;
    return true;
}
} // namespace af
