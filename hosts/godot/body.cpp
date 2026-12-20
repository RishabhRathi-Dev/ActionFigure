#include "motion_asset.hpp"
#include <af/body_session.hpp>
#include <af/anatomy.hpp>
#include <godot_cpp/variant/dictionary.hpp>

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>
#include <godot_cpp/variant/packed_int32_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <iterator>
#include <optional>

namespace {
using namespace godot;

struct LiveState {
    af::BodySession body;
    double impulseResidual{};
    af::Vec3 holdStart{};
    std::array<double, 6> releasedActivation{};
    af::DriveLimit firstLimit{};
    std::int64_t limitTick{};
    int limitPads{};
};

// Each instance has one exclusive owner at a time. Checkpoints are
// deep copies, and all host-facing arrays contain values, never borrowed views.
class AFBody : public RefCounted {
    GDCLASS(AFBody, RefCounted)
    LiveState live_;
    std::optional<LiveState> saved_;
    std::optional<motion::Asset> motion_;
    af::PhysicsSettings settings_;
    af::MuscleRig muscles_;
    bool ready_{};
    std::int64_t cycles_{1};
    double projectKick_{}; // lateral velocity increment in m/s

    static bool begin(LiveState& state, const motion::Asset& asset, const af::PhysicsSettings& settings,
                      const af::MuscleRig& rig) {
        af::Pose next, previous;
        if (!asset.target(1, next)) return false;
        const bool balanced = settings.movement == af::Movement::walk && !settings.assisted &&
                              settings.strength > 0 && settings.gravity > 0;
        if (balanced && !asset.target(asset.steps() - 1, previous)) return false;
        if (!state.body.begin(asset.species(), asset.start(), next, settings, asset.dt(), &rig,
                              balanced ? &previous : nullptr)) return false;
        // A route fitted at neutral must still have a usable path on the
        // actual starting posture. Validation never changes the slack length.
        return af::validMuscleProfile(state.body.model(), asset.start(), rig);
    }

    bool apply(const af::MuscleRig& rig, bool keepCheckpoint = false) {
        LiveState initial;
        if (!motion_ || !begin(initial, *motion_, settings_, rig)) return false;
        live_ = initial;
        muscles_ = rig;
        if (!keepCheckpoint) saved_.reset();
        return true;
    }

protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("load_motion", "id", "asset", "assisted", "muscle_only", "capacity"),
                             &AFBody::load_motion, DEFVAL(false), DEFVAL(1.0));
        ClassDB::bind_method(D_METHOD("set_condition", "point", "channel", "scale", "tau_ms"),
                             &AFBody::set_condition);
        ClassDB::bind_method(D_METHOD("get_condition"), &AFBody::get_condition);
        ClassDB::bind_method(D_METHOD("get_limit"), &AFBody::get_limit);
        ClassDB::bind_method(D_METHOD("get_drive"), &AFBody::get_drive);
        ClassDB::bind_method(D_METHOD("get_routes"), &AFBody::get_routes);
        ClassDB::bind_method(D_METHOD("set_walk_cycles", "count"), &AFBody::set_walk_cycles);
        ClassDB::bind_method(D_METHOD("set_project_kick", "delta_v"), &AFBody::set_project_kick);
        ClassDB::bind_method(D_METHOD("get_project_kick"), &AFBody::get_project_kick);
        ClassDB::bind_method(D_METHOD("set_walk_kick", "delta_v"), &AFBody::set_walk_kick);
        ClassDB::bind_method(D_METHOD("get_walk_kick"), &AFBody::get_walk_kick);
        ClassDB::bind_method(D_METHOD("fork_start", "capacity"), &AFBody::fork_start);
        ClassDB::bind_method(D_METHOD("restart"), &AFBody::restart);
        ClassDB::bind_method(D_METHOD("restart_loop"), &AFBody::restart_loop);
        ClassDB::bind_method(D_METHOD("drop_prop"), &AFBody::drop_prop);
        ClassDB::bind_method(D_METHOD("get_muscle_names"), &AFBody::get_muscle_names);
        ClassDB::bind_method(D_METHOD("get_anatomy"), &AFBody::get_anatomy);
        ClassDB::bind_method(D_METHOD("estimate_muscle", "mass_kg", "fibre_m", "pennation_deg", "stress_pa"),
                             &AFBody::estimate_muscle);
        ClassDB::bind_method(D_METHOD("get_profile"), &AFBody::get_profile);
        ClassDB::bind_method(D_METHOD("set_profile", "values"), &AFBody::set_profile);
        ClassDB::bind_method(D_METHOD("muscle_sample", "index"), &AFBody::muscle_sample);
        ClassDB::bind_method(D_METHOD("get_labels"), &AFBody::get_labels);
        ClassDB::bind_method(D_METHOD("get_roles"), &AFBody::get_roles);
        ClassDB::bind_method(D_METHOD("get_design_name"), &AFBody::get_design_name);
        ClassDB::bind_method(D_METHOD("get_design_size"), &AFBody::get_design_size);
        ClassDB::bind_method(D_METHOD("get_parents"), &AFBody::get_parents);
        ClassDB::bind_method(D_METHOD("get_radii"), &AFBody::get_radii);
        ClassDB::bind_method(D_METHOD("get_travel"), &AFBody::get_travel);
        ClassDB::bind_method(D_METHOD("get_dt"), &AFBody::get_dt);
        ClassDB::bind_method(D_METHOD("get_height"), &AFBody::get_height);
        ClassDB::bind_method(D_METHOD("matches_motion", "bytes"), &AFBody::matches_motion);
        ClassDB::bind_method(D_METHOD("get_motion_bytes"), &AFBody::get_motion_bytes);
        ClassDB::bind_method(D_METHOD("get_motion_recipe"), &AFBody::get_motion_recipe);
        ClassDB::bind_method(D_METHOD("get_walk_recipe"), &AFBody::get_walk_recipe);
        ClassDB::bind_method(D_METHOD("get_refinement"), &AFBody::get_refinement);
        ClassDB::bind_method(D_METHOD("get_motion_id"), &AFBody::get_motion_id);
        ClassDB::bind_method(D_METHOD("get_action_steps"), &AFBody::get_action_steps);
        ClassDB::bind_method(D_METHOD("get_steps"), &AFBody::get_steps);
        ClassDB::bind_method(D_METHOD("get_hold_drift"), &AFBody::get_hold_drift);
        ClassDB::bind_method(D_METHOD("get_com_speed"), &AFBody::get_com_speed);
        ClassDB::bind_method(D_METHOD("is_standing"), &AFBody::is_standing);
        ClassDB::bind_method(D_METHOD("get_mass"), &AFBody::get_mass);
        ClassDB::bind_method(D_METHOD("advance", "tick", "impulse_ns"), &AFBody::advance);
        ClassDB::bind_method(D_METHOD("save_checkpoint"), &AFBody::save_checkpoint);
        ClassDB::bind_method(D_METHOD("restore_checkpoint"), &AFBody::restore_checkpoint);
        ClassDB::bind_method(D_METHOD("branch_checkpoint"), &AFBody::branch_checkpoint);
        ClassDB::bind_method(D_METHOD("get_tick"), &AFBody::get_tick);
        ClassDB::bind_method(D_METHOD("get_positions"), &AFBody::get_positions);
        ClassDB::bind_method(D_METHOD("sample_walk", "tick", "steps"), &AFBody::sample_walk);
        ClassDB::bind_method(D_METHOD("get_measurements"), &AFBody::get_measurements);
        ClassDB::bind_method(D_METHOD("get_floor_peak"), &AFBody::get_floor_peak);
        ClassDB::bind_method(D_METHOD("get_history"), &AFBody::get_history);
    }

public:
    bool load_motion(std::int64_t id, const PackedByteArray& bytes, bool assisted,
                     bool muscle_only, double capacity) {
        auto asset = motion::Asset::open(id, bytes);
        if (!asset || asset->settings().assisted != assisted) return false;
        auto settings = asset->settings();
        settings.muscleOnly = muscle_only;
        settings.capacity = capacity;
        if (!af::valid(settings)) return false;
        LiveState initial;
        af::MuscleRig rig;
        af::BodyModel model;
        if (!af::compileBody(asset->species(), asset->neutral(), settings.loadScale, model) ||
            !af::defaultMuscles(model, asset->neutral(), rig) ||
            !begin(initial, *asset, settings, rig)) return false;
        live_ = initial;
        muscles_ = rig;
        motion_ = std::move(asset);
        settings_ = settings;
        saved_.reset();
        cycles_ = 1;
        projectKick_ = 0;
        ready_ = true;
        return true;
    }

    // Opt into a continuous world-space walk before the first step.
    // A checkpoint owns its original horizon, so disallow changes once saved.
    bool set_walk_cycles(std::int64_t count) {
        if (!ready_ || !settings_.muscleOnly || settings_.movement != af::Movement::walk ||
            get_tick() != 0 || saved_ || count < 1 || count > 64) return false;
        cycles_ = count;
        return true;
    }

    // Like the horizon, the project kick is fixed once a checkpoint exists.
    bool set_project_kick(double delta_v) {
        if (!ready_ || get_tick() != 0 || saved_ || !(delta_v >= -.3 && delta_v <= .3)) return false;
        projectKick_ = delta_v;
        return true;
    }
    double get_project_kick() const { return projectKick_; }
    bool set_walk_kick(double delta_v) {
        return settings_.movement == af::Movement::walk && set_project_kick(delta_v);
    }
    double get_walk_kick() const {
        return settings_.movement == af::Movement::walk ? projectKick_ : 0;
    }

    bool restart() { return apply(muscles_); }

    // A batch frame may cross a take boundary and then fail on a different
    // body. Only restart the same completed take, preserving its rollback.
    bool restart_loop() {
        return ready_ && get_tick() == get_steps() && apply(muscles_, true);
    }

    // Rebuild from the same owned motion without consuming a checkpoint or
    // copying a partially released state. Used to stage edits and seeks.
    Ref<AFBody> fork_start(double capacity) const {
        if (!ready_ || !motion_ || (!settings_.muscleOnly && capacity != 1)) return {};
        auto settings = settings_;
        settings.capacity = capacity;
        if (!af::valid(settings)) return {};
        Ref<AFBody> branch;
        branch.instantiate();
        if (branch.is_null()) return {};
        branch->motion_ = motion_;
        branch->settings_ = settings;
        branch->cycles_ = cycles_;
        branch->projectKick_ = projectKick_;
        if (!branch->apply(muscles_)) return {};
        branch->ready_ = true;
        return branch;
    }

    bool set_condition(std::int64_t point, std::int64_t channel, double scale, double tau_ms) {
        if (!motion_ || !settings_.muscleOnly || point < 0 || point >= std::int64_t(af::max_points) ||
            channel < -1 || channel >= 6) return false;
        auto settings = settings_;
        settings.condition = {static_cast<std::size_t>(point), static_cast<int>(channel), scale, tau_ms};
        LiveState initial;
        if (!begin(initial, *motion_, settings, muscles_)) return false;
        settings_ = settings;
        live_ = initial;
        saved_.reset();
        return true;
    }

    PackedFloat64Array get_condition() const {
        if (!ready_ || !settings_.muscleOnly) return {};
        const auto& c = settings_.condition;
        return {static_cast<double>(c.point), static_cast<double>(c.channel), c.scale, c.responseMs};
    }

    PackedFloat64Array get_limit() const {
        if (!live_.limitTick) return {};
        const auto& c = live_.firstLimit;
        return {static_cast<double>(live_.limitTick), static_cast<double>(c.point),
                static_cast<double>(c.channel), static_cast<double>(c.reason),
                static_cast<double>(live_.limitPads), c.requested, c.available};
    }

    PackedFloat64Array drop_prop() {
        PackedFloat64Array result;
        if (!motion_ || get_tick() >= get_action_steps() || result.resize(8) != 0) return {};
        const auto radius = std::clamp(.12 * motion_->start().prop.length, .06, .16);
        const auto& body = live_.body;
        if (body.state().position[body.model().count-1].z <= radius) return {};
        af::ReleasedProp prop;
        const auto activation = body.state().activation[body.model().count - 1];
        if (!live_.body.releaseProp(prop)) return {};
        live_.releasedActivation = activation;
        const double values[]{prop.mass, prop.position.x, prop.position.z, -prop.position.y,
                              prop.velocity.x, prop.velocity.z, -prop.velocity.y, radius};
        std::copy(std::begin(values), std::end(values), result.ptrw());
        return result;
    }

    PackedStringArray get_muscle_names() const {
        PackedStringArray names;
        for (std::size_t i = 0; i < muscles_.count; ++i) {
            const auto label = motion_ && motion_->start().design
                ? af::muscleName(muscles_.muscles[i], motion_->neutral(), motion_->species())
                : af::muscleName(i);
            names.push_back(String::utf8(label.data(), static_cast<std::int64_t>(label.size())));
        }
        return names;
    }

    // Three (child, fraction) anchors, six force-law parameters, then
    // normalized onset and release. A guide of -1 means direct routing.
    static PackedFloat64Array profile_values(const af::MuscleRig& rig) {
        PackedFloat64Array values;
        for (std::size_t i = 0; i < rig.count; ++i) {
            const auto& muscle = rig.muscles[i];
            for (const auto& a : {muscle.origin, muscle.insertion, muscle.guide}) {
                values.push_back(a.joint);
                values.push_back(a.fraction);
            }
            values.push_back(muscle.capacity);
            values.push_back(muscle.excitation);
            values.push_back(muscle.restLength);
            values.push_back(muscle.stiffness);
            values.push_back(muscle.damping);
            values.push_back(muscle.activationTime);
            values.push_back(muscle.onset);
            values.push_back(muscle.release);
        }
        return values;
    }

    PackedFloat64Array get_profile() const { return profile_values(muscles_); }

    Dictionary get_anatomy() const {
        if (!motion_) return {};
        // The unloaded neutral walk is embedded with the rig, independent of
        // the selected action, current posture, payload and contact history.
        const auto species = motion_->species();
        af::AnatomicalProfile profile;
        if (!af::anatomicalMuscles(species, motion_->neutral(), profile)) return {};
        PackedStringArray names;
        PackedFloat64Array inputs;
        for (std::size_t i = 0; i < profile.rig.count; ++i) {
            const auto name = profile.names[i];
            names.push_back(String::utf8(name.data(), static_cast<std::int64_t>(name.size())));
            const auto& a = profile.inputs[i];
            for (double v : {a.massKg, a.fibreM, a.pennationDeg, a.stressPa}) inputs.push_back(v);
        }
        Dictionary result;
        result["names"] = names;
        result["inputs"] = inputs;
        result["values"] = profile_values(profile.rig);
        return result;
    }

    PackedFloat64Array estimate_muscle(double mass, double fibre, double angle, double stress) const {
        af::MuscleEstimate result;
        if (!af::estimateMuscle({mass, fibre, angle, stress}, result)) return {};
        return {result.areaM2, result.forceN};
    }

    bool set_profile(const PackedFloat64Array& values) {
        constexpr std::int64_t stride = 14;
        if (!motion_ || values.size() % stride || values.size() > stride * std::int64_t(af::max_muscles))
            return false;
        af::BodyModel bind;
        const auto& neutral = motion_->neutral();
        if (!af::compileBody(motion_->species(), neutral, settings_.loadScale, bind)) return false;
        auto rig = muscles_;
        rig.count = static_cast<std::size_t>(values.size() / stride);
        ++rig.revision;
        std::int64_t cursor = 0;
        for (std::size_t i = 0; i < rig.count; ++i) {
            auto& muscle = rig.muscles[i];
            for (auto* a : {&muscle.origin, &muscle.insertion, &muscle.guide}) {
                const double joint = values.get(cursor++);
                if (!(joint >= -1 && joint < af::max_joints) || joint != std::floor(joint)) return false;
                a->joint = static_cast<int>(joint);
                a->fraction = values.get(cursor++);
            }
            muscle.capacity = values.get(cursor++);
            muscle.excitation = values.get(cursor++);
            const double requestedRest = values.get(cursor++);
            muscle.stiffness = values.get(cursor++);
            muscle.damping = values.get(cursor++);
            muscle.activationTime = values.get(cursor++);
            muscle.onset = values.get(cursor++);
            muscle.release = values.get(cursor++);
            if (!af::fitMuscle(bind, neutral, muscle)) return false;
            // A zero length requests refitting after an anchor edit.
            if (requestedRest != 0) muscle.restLength = requestedRest;
        }
        return apply(rig);
    }

    PackedFloat64Array muscle_sample(std::int64_t index) const {
        if (index < 0 || index >= static_cast<std::int64_t>(muscles_.count)) return {};
        const auto i = static_cast<std::size_t>(index);
        const auto& m = live_.body.report().muscles;
        const auto& s = m.samples[i];
        double length = s.length;
        if (!get_tick()) {
            auto bind = muscles_.muscles[i];
            if (!motion_ || !af::fitMuscle(live_.body.model(), motion_->start(), bind)) return {};
            length = bind.restLength;
        }
        return {length, s.rate, s.tension, s.activation, s.work, m.scale};
    }

    PackedStringArray get_labels() const {
        PackedStringArray result;
        if (!motion_) return result;
        const auto& initial = motion_->start();
        for (std::size_t i = 0; i < initial.count; ++i) {
            const auto name = initial.joints[i].name;
            result.push_back(String::utf8(name.data(), static_cast<std::int64_t>(name.size())));
        }
        return result;
    }
    PackedStringArray get_roles() const {
        PackedStringArray result;
        if (!motion_) return result;
        const auto& pose = motion_->start();
        for (std::size_t i = 0; i < pose.count; ++i) {
            const auto role = af::sourceName(motion_->species(), pose, i);
            result.push_back(role.empty() ? String{} :
                String::utf8(role.data(), static_cast<std::int64_t>(role.size())));
        }
        return result;
    }
    String get_design_name() const {
        if (!motion_ || !motion_->start().design) return {};
        const auto& name = motion_->start().design->name;
        return String::utf8(name.data(), static_cast<std::int64_t>(name.size()));
    }
    double get_design_size() const {
        return motion_ && motion_->start().design ? motion_->start().design->size : 1.;
    }
    PackedInt32Array get_parents() const {
        PackedInt32Array result;
        const auto& model = live_.body.model();
        for (std::size_t i = 0; i < model.count; ++i) result.push_back(model.points[i].parent);
        return result;
    }
    PackedFloat64Array get_radii() const {
        PackedFloat64Array result;
        if (motion_) {
            const auto& initial = motion_->start();
            for (std::size_t i = 0; i < initial.count; ++i) result.push_back(initial.joints[i].radius);
        }
        return result;
    }
    double get_dt() const { return motion_ ? motion_->dt() : 0; }
    double get_height() const { return live_.body.report().com.z; }
    double get_travel() const { return motion_ ? motion_->start().travel * static_cast<double>(cycles_) : 0; }
    bool matches_motion(const PackedByteArray& bytes) const { return motion_ && motion_->matches(bytes); }
    PackedByteArray get_motion_bytes() const { return motion_ ? motion_->bytes() : PackedByteArray{}; }
    PackedFloat64Array get_motion_recipe() const { return motion_ ? motion_->recipe() : PackedFloat64Array{}; }
    PackedFloat64Array get_walk_recipe() const {
        return settings_.movement == af::Movement::walk ? get_motion_recipe() : PackedFloat64Array{};
    }
    std::int64_t get_refinement() const { return motion_ ? motion_->refinement() : 0; }
    std::int64_t get_motion_id() const { return motion_ ? static_cast<std::int64_t>(motion_->id()) : -1; }
    std::int64_t get_action_steps() const { return motion_ ? motion_->steps() : 0; }
    std::int64_t get_steps() const {
        if (!motion_ || settings_.assisted || settings_.movement == af::Movement::walk)
            return get_action_steps() * cycles_;
        // Continue integrating against the final goal for at least half a second.
        return get_action_steps() + static_cast<std::int64_t>(std::ceil(0.5 / motion_->dt()));
    }
    double get_hold_drift() const {
        return settings_.movement == af::Movement::walk || get_tick() <= get_action_steps() ? 0 : af::length(live_.body.report().com - live_.holdStart);
    }
    double get_com_speed() const {
        if (!ready_) return 0;
        const auto& model = live_.body.model();
        af::Vec3 momentum{};
        for (std::size_t i = 0; i < model.count; ++i)
            momentum = momentum + model.points[i].mass * live_.body.state().velocity[i];
        return af::length(momentum) / model.totalMass;
    }
    bool is_standing() const {
        const auto& report = live_.body.report();
        if (!ready_ || !report.contacts) return false;
        const auto& model = live_.body.model();
        for (std::size_t i = 0; i < model.count; ++i) {
            // Each canonical pad is followed by its toe. No other particle
            // (including a prop) may help support the body during the hold.
            const bool toe = i > 0 && model.points[i - 1].foot;
            if (report.contact[i].z > 1e-10 && !model.points[i].foot && !toe) return false;
        }
        return true;
    }
    double get_mass() const { return live_.body.model().totalMass; }
    bool save_checkpoint() {
        if (!ready_) return false;
        saved_ = live_;
        return true;
    }
    bool restore_checkpoint() {
        if (!saved_) return false;
        live_ = *saved_;
        return true;
    }
    // Try a late event on a separate owner. Discarding the branch cannot
    // invalidate the caller's speculative state or consume its checkpoint.
    Ref<AFBody> branch_checkpoint() const {
        if (!ready_ || !motion_ || !saved_) return {};
        Ref<AFBody> branch;
        branch.instantiate();
        if (branch.is_null()) return {};
        branch->motion_ = motion_;
        branch->settings_ = settings_;
        branch->muscles_ = muscles_;
        branch->cycles_ = cycles_;
        branch->projectKick_ = projectKick_;
        branch->live_ = *saved_;
        branch->ready_ = true;
        return branch;
    }
    std::int64_t get_tick() const {
        return ready_ ? static_cast<std::int64_t>(live_.body.state().tick) : -1;
    }

    bool advance(std::int64_t tick, Vector3 impulse) {
        if (!motion_ || tick != get_tick() + 1 || tick > get_steps()) return false;
        af::Pose target;
        const auto action = get_action_steps();
        const auto cycle = cycles_ > 1 ? (tick - 1) / action : 0;
        const auto frame = static_cast<unsigned>(std::min(tick - cycle * action, action));
        if (!motion_->target(frame, target)) return false;
        if (cycle > 0) {
            const double offset = motion_->start().travel * static_cast<double>(cycle);
            for (std::size_t i = 0; i < target.count; ++i)
                target.joints[i].position.x += offset;
        }
        if (live_.body.model().prop == af::Prop::none) target.prop = {};
        // Godot is Y up. The solver uses Z up and positive Y to the left.
        af::Vec3 kick{impulse.x, -impulse.z, impulse.y};
        // Keep the portable input in double precision. The native preview
        // applies one chest impulse at 25% of the action, across all
        // walking strides but excluding the live landing hold.
        if (projectKick_ != 0 && tick == (action * cycles_) / 4)
            kick.y += get_mass() * projectKick_;
        const auto before = live_.body.state().velocity;
        if (!live_.body.advance(static_cast<std::uint64_t>(tick), target, kick)) return false;

        // Check the net linear impulse independently of the motion target.
        const auto& body = live_.body;
        const auto& report = body.report();
        af::Vec3 balance = -kick;
        for (std::size_t i = 0; i < body.model().count; ++i) {
            const auto change = body.state().velocity[i] - before[i] + af::Vec3{0, 0, settings_.gravity * motion_->dt()};
            balance = balance + body.model().points[i].mass * change - report.contact[i] - report.assist[i];
        }
        live_.impulseResidual = af::length(balance);
        if (!live_.limitTick && report.locomotion.limit.reason != af::DriveBound::none) {
            live_.firstLimit = report.locomotion.limit;
            live_.limitTick = tick;
            live_.limitPads = report.contacts;
        }
        if (tick == get_action_steps()) live_.holdStart = report.com;
        return true;
    }

    PackedVector3Array get_positions() const { return positions_before(0); }

    // The UI uses the edited clock. The reference has reached the first
    // tick at or after that time. Reverse a fraction of the last Euler
    // displacement for display only. Never interpolate the physical state.
    PackedVector3Array sample_walk(std::int64_t tick, std::int64_t steps) const {
        if (!ready_ || settings_.movement != af::Movement::walk || steps < 1 ||
            steps > 64 * motion::maxWalkSteps || tick < 0 || tick > steps) return {};
        const auto back = get_tick() * steps - tick * get_steps();
        if (back < 0 || back >= steps) return {};
        return positions_before(get_dt() * static_cast<double>(back) / static_cast<double>(steps));
    }

private:
    PackedVector3Array positions_before(double seconds) const {
        PackedVector3Array result;
        const auto count = live_.body.model().count;
        if (!ready_ || result.resize(static_cast<std::int64_t>(count)) != 0) return {};
        auto* data = result.ptrw();
        for (std::size_t i = 0; i < count; ++i) {
            auto p = live_.body.state().position[i];
            if (seconds > 0) p = p - live_.body.state().velocity[i] * seconds;
            data[i] = Vector3(static_cast<real_t>(p.x), static_cast<real_t>(p.z), static_cast<real_t>(-p.y));
        }
        return result;
    }

public:
    PackedFloat64Array get_drive() const {
        if (!ready_) return {};
        const auto& report = live_.body.report();
        const auto& drive = report.locomotion;
        return {settings_.muscleOnly ? 1.0 : 0.0, settings_.capacity, drive.peakTension,
                drive.peakActivation, static_cast<double>(drive.saturated),
                static_cast<double>(drive.routes), drive.work, report.work.motors};
    }

    // Separate sample buffer keeps the original history offsets stable.
    // Each joint after the root has six (activation, mean tension) pairs.
    PackedFloat64Array get_routes() const {
        PackedFloat64Array result;
        if (!ready_ || !settings_.muscleOnly) return result;
        const auto& body = live_.body;
        // A release changes topology after the interval. Keep its final
        // grip sample with the corresponding work until the next step.
        const auto routes = body.report().locomotion.routes;
        if (routes <= 0 || result.resize(2 * routes) != 0) return {};
        auto* out = result.ptrw();
        for (std::size_t i = 1; i <= static_cast<std::size_t>(routes) / 6; ++i) {
            const auto& activation = i == body.model().count ? live_.releasedActivation
                                                              : body.state().activation[i];
            for (std::size_t k = 0; k < 6; ++k) {
                *out++ = activation[k];
                *out++ = body.report().locomotion.tension[i][k];
            }
        }
        return result;
    }

    PackedFloat64Array get_floor_peak() const {
        if (!ready_) return {};
        const auto p = live_.body.floorPeak();
        return {p.force, static_cast<double>(p.tick), p.seconds};
    }

    PackedFloat64Array get_measurements() const {
        if (!ready_) return {};
        const auto& r = live_.body.report();
        const auto& work = r.work;
        return {static_cast<double>(r.contacts), r.groundForce.z, r.assistForce, r.trackingError,
                r.maxStretch, r.slip, live_.impulseResidual, work.residual() / live_.body.model().totalMass,
                work.kinetic, work.potential, work.motors, work.guide, work.floor, work.push,
                work.rods, work.integration, work.muscle};
    }

    // Compare full precision history and impulses after rejection and replay.
    // Display coordinates use floats, which would hide small divergences.
    PackedFloat64Array get_history() const {
        PackedFloat64Array result;
        if (!ready_) return result;
        const auto& s = live_.body.state();
        const auto& r = live_.body.report();
        const auto count = live_.body.model().count;
        const af::PointVectors* fields[]{&s.position, &s.velocity, &s.target, &s.targetVelocity,
                                        &r.contact, &r.assist};
        const double summary[]{static_cast<double>(s.tick), r.com.x, r.com.y, r.com.z,
                               r.groundForce.x, r.groundForce.y, r.groundForce.z};
        const auto size = std::size(summary) + 3 * count * std::size(fields) + muscles_.count;
        if (result.resize(static_cast<std::int64_t>(size)) != 0) return {};
        auto* out = result.ptrw();
        for (double value : summary) *out++ = value;
        for (std::size_t i = 0; i < muscles_.count; ++i) *out++ = s.muscles.activation[i];
        for (const auto* field : fields) {
            for (std::size_t i = 0; i < count; ++i) {
                const auto v = (*field)[i];
                *out++ = v.x;
                *out++ = v.y;
                *out++ = v.z;
            }
        }
        return result;
    }
};
void initialize(ModuleInitializationLevel level) {
    if (level == MODULE_INITIALIZATION_LEVEL_SCENE) {
        GDREGISTER_CLASS(AFBody);
    }
}
} // namespace

extern "C" GDExtensionBool GDE_EXPORT af_body_init(
    GDExtensionInterfaceGetProcAddress resolve, GDExtensionClassLibraryPtr library,
    GDExtensionInitialization* initialization) {
    godot::GDExtensionBinding::InitObject module(resolve, library, initialization);
    module.register_initializer(initialize);
    module.set_minimum_library_initialization_level(godot::MODULE_INITIALIZATION_LEVEL_SCENE);
    return module.init();
}
