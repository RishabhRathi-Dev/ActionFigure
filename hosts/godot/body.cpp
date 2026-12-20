#include "walk_asset.hpp"
#include <af/body_session.hpp>

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>
#include <godot_cpp/variant/packed_int32_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

#include <cstdint>
#include <iterator>
#include <optional>

namespace {
using namespace godot;

constexpr double dt = 1.0 / walk::rate;

struct LiveState {
    af::BodySession body;
    double impulseResidual{};
};

// The main physics thread owns one live state per instance. Checkpoints are
// deep copies, and all host-facing arrays contain values, never borrowed views.
class AFBody : public RefCounted {
    GDCLASS(AFBody, RefCounted)
    LiveState live_;
    std::optional<LiveState> saved_;
    std::optional<walk::Asset> walk_;
    af::PhysicsSettings settings_;
    af::MuscleRig muscles_;
    bool ready_{};

    static bool begin(LiveState& state, const walk::Asset& asset, const af::PhysicsSettings& settings,
                      const af::MuscleRig& rig) {
        af::Pose next, previous;
        if (!asset.target(1, next)) return false;
        if (!settings.assisted && !asset.target(asset.steps() - 1, previous)) return false;
        return state.body.begin(asset.species(), asset.start(), next, settings, dt, &rig,
                                settings.assisted ? nullptr : &previous);
    }

    bool apply(const af::MuscleRig& rig) {
        LiveState initial;
        if (!walk_ || !begin(initial, *walk_, settings_, rig)) return false;
        live_ = initial;
        muscles_ = rig;
        saved_.reset();
        return true;
    }

protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("load_walk", "id", "asset", "assisted"), &AFBody::load_walk);
        ClassDB::bind_method(D_METHOD("restart"), &AFBody::restart);
        ClassDB::bind_method(D_METHOD("get_muscle_names"), &AFBody::get_muscle_names);
        ClassDB::bind_method(D_METHOD("get_profile"), &AFBody::get_profile);
        ClassDB::bind_method(D_METHOD("set_profile", "values"), &AFBody::set_profile);
        ClassDB::bind_method(D_METHOD("muscle_sample", "index"), &AFBody::muscle_sample);
        ClassDB::bind_method(D_METHOD("get_labels"), &AFBody::get_labels);
        ClassDB::bind_method(D_METHOD("get_parents"), &AFBody::get_parents);
        ClassDB::bind_method(D_METHOD("get_radii"), &AFBody::get_radii);
        ClassDB::bind_method(D_METHOD("get_travel"), &AFBody::get_travel);
        ClassDB::bind_method(D_METHOD("get_steps"), &AFBody::get_steps);
        ClassDB::bind_method(D_METHOD("get_mass"), &AFBody::get_mass);
        ClassDB::bind_method(D_METHOD("advance", "tick", "impulse_ns"), &AFBody::advance);
        ClassDB::bind_method(D_METHOD("save_checkpoint"), &AFBody::save_checkpoint);
        ClassDB::bind_method(D_METHOD("restore_checkpoint"), &AFBody::restore_checkpoint);
        ClassDB::bind_method(D_METHOD("get_tick"), &AFBody::get_tick);
        ClassDB::bind_method(D_METHOD("get_positions"), &AFBody::get_positions);
        ClassDB::bind_method(D_METHOD("get_measurements"), &AFBody::get_measurements);
        ClassDB::bind_method(D_METHOD("get_history"), &AFBody::get_history);
    }

public:
    bool load_walk(std::int64_t id, const PackedByteArray& bytes, bool assisted) {
        if ((id < 12) != assisted) return false;
        auto asset = walk::Asset::open(id, bytes);
        if (!asset) return false;
        af::PhysicsSettings settings;
        settings.assisted = assisted;
        LiveState initial;
        af::MuscleRig rig;
        af::BodyModel model;
        if (!af::compileBody(asset->species(), asset->start(), settings.loadScale, model) ||
            !af::defaultMuscles(model, asset->start(), rig) ||
            !begin(initial, *asset, settings, rig)) return false;
        live_ = initial;
        muscles_ = rig;
        walk_ = std::move(asset);
        settings_ = settings;
        saved_.reset();
        ready_ = true;
        return true;
    }

    bool restart() { return apply(muscles_); }

    PackedStringArray get_muscle_names() const {
        PackedStringArray names;
        for (std::size_t i = 0; i < muscles_.count; ++i) {
            const auto label = af::muscleName(i);
            names.push_back(String::utf8(label.data(), static_cast<std::int64_t>(label.size())));
        }
        return names;
    }

    // Each route uses three (child, fraction) anchors followed by six
    // force-law parameters. A guide joint of -1 means direct routing.
    PackedFloat64Array get_profile() const {
        PackedFloat64Array values;
        for (std::size_t i = 0; i < muscles_.count; ++i) {
            const auto& muscle = muscles_.muscles[i];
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
        }
        return values;
    }

    bool set_profile(const PackedFloat64Array& values) {
        constexpr std::int64_t stride = 12;
        if (!walk_ || values.size() % stride || values.size() > stride * std::int64_t(af::max_muscles))
            return false;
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
            if (!af::fitMuscle(live_.body.model(), walk_->start(), muscle)) return false;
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
            if (!walk_ || !af::fitMuscle(live_.body.model(), walk_->start(), bind)) return {};
            length = bind.restLength;
        }
        return {length, s.rate, s.tension, s.activation, s.work, m.scale};
    }

    PackedStringArray get_labels() const {
        PackedStringArray result;
        if (!walk_) return result;
        const auto& initial = walk_->start();
        for (std::size_t i = 0; i < initial.count; ++i) {
            const auto name = initial.joints[i].name;
            result.push_back(String::utf8(name.data(), static_cast<std::int64_t>(name.size())));
        }
        return result;
    }
    PackedInt32Array get_parents() const {
        PackedInt32Array result;
        const auto& model = live_.body.model();
        for (std::size_t i = 0; i < model.count; ++i) result.push_back(model.points[i].parent);
        return result;
    }
    PackedFloat64Array get_radii() const {
        PackedFloat64Array result;
        if (walk_) {
            const auto& initial = walk_->start();
            for (std::size_t i = 0; i < initial.count; ++i) result.push_back(initial.joints[i].radius);
        }
        return result;
    }
    double get_travel() const { return walk_ ? walk_->start().travel : 0; }
    std::int64_t get_steps() const { return walk_ ? walk_->steps() : 0; }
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
    std::int64_t get_tick() const {
        return ready_ ? static_cast<std::int64_t>(live_.body.state().tick) : -1;
    }

    bool advance(std::int64_t tick, Vector3 impulse) {
        if (!walk_ || tick != get_tick() + 1 || tick > walk_->steps()) return false;
        af::Pose target;
        if (!walk_->target(static_cast<unsigned>(tick), target)) return false;
        // Godot is Y up. The solver uses Z up and positive Y to the left.
        const af::Vec3 kick{impulse.x, -impulse.z, impulse.y};
        const auto before = live_.body.state().velocity;
        if (!live_.body.advance(static_cast<std::uint64_t>(tick), target, kick)) return false;

        // Check the net linear impulse independently of the motion target.
        const auto& body = live_.body;
        const auto& report = body.report();
        af::Vec3 balance = -kick;
        for (std::size_t i = 0; i < body.model().count; ++i) {
            const auto change = body.state().velocity[i] - before[i] + af::Vec3{0, 0, settings_.gravity * dt};
            balance = balance + body.model().points[i].mass * change - report.contact[i] - report.assist[i];
        }
        live_.impulseResidual = af::length(balance);
        return true;
    }

    PackedVector3Array get_positions() const {
        PackedVector3Array result;
        const auto count = live_.body.model().count;
        if (!ready_ || result.resize(static_cast<std::int64_t>(count)) != 0) return {};
        auto* data = result.ptrw();
        for (std::size_t i = 0; i < count; ++i) {
            const auto p = live_.body.state().position[i];
            data[i] = Vector3(static_cast<real_t>(p.x), static_cast<real_t>(p.z), static_cast<real_t>(-p.y));
        }
        return result;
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
