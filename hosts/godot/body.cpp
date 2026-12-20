#include "walk_goals.hpp"
#include <af/body_session.hpp>

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>

#include <cstdint>
#include <iterator>
#include <optional>

namespace {
using namespace godot;

constexpr af::PhysicsSettings settings{};
constexpr double dt = 1.0 / 250;
static_assert(std::size(walk::goals) == 271 && walk::goals[0].duration == 270 * dt);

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
    bool ready_{};

protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("advance", "tick", "impulse_ns"), &AFBody::advance);
        ClassDB::bind_method(D_METHOD("save_checkpoint"), &AFBody::save_checkpoint);
        ClassDB::bind_method(D_METHOD("restore_checkpoint"), &AFBody::restore_checkpoint);
        ClassDB::bind_method(D_METHOD("get_tick"), &AFBody::get_tick);
        ClassDB::bind_method(D_METHOD("get_positions"), &AFBody::get_positions);
        ClassDB::bind_method(D_METHOD("get_measurements"), &AFBody::get_measurements);
        ClassDB::bind_method(D_METHOD("get_history"), &AFBody::get_history);
    }

public:
    AFBody() {
        ready_ = live_.body.begin(af::Species::human, walk::goals[0], walk::goals[1], settings, dt);
    }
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
        if (!ready_ || tick != get_tick() + 1 || tick >= std::ssize(walk::goals)) return false;
        // Godot is Y up. The solver uses Z up and positive Y to the left.
        const af::Vec3 kick{impulse.x, -impulse.z, impulse.y};
        const auto before = live_.body.state().velocity;
        if (!live_.body.advance(static_cast<std::uint64_t>(tick), walk::goals[tick], kick)) return false;

        // Check the net linear impulse independently of the motion target.
        const auto& body = live_.body;
        const auto& report = body.report();
        af::Vec3 balance = -kick;
        for (std::size_t i = 0; i < body.model().count; ++i) {
            const auto change = body.state().velocity[i] - before[i] + af::Vec3{0, 0, settings.gravity * dt};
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
                work.rods, work.integration};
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
        const auto size = std::size(summary) + 3 * count * std::size(fields);
        if (result.resize(static_cast<std::int64_t>(size)) != 0) return {};
        auto* out = result.ptrw();
        for (double value : summary) *out++ = value;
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
