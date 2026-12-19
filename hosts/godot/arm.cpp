#include <af/runtime.hpp>

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/godot.hpp>

namespace {
using namespace godot;

// One main-thread session per engine-owned instance. Host reads copy scalar
// values from the last committed step and never initiate another solve.
class AFArm : public RefCounted {
    GDCLASS(AFArm, RefCounted)
    af::ArmSession session_;

protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("advance", "tick", "downward_force"), &AFArm::advance);
        ClassDB::bind_method(D_METHOD("get_tick"), &AFArm::get_tick);
        ClassDB::bind_method(D_METHOD("get_wrist_rate"), &AFArm::get_wrist_rate);
        ClassDB::bind_method(D_METHOD("get_normal_force"), &AFArm::get_normal_force);
        ClassDB::bind_method(D_METHOD("get_shortfall"), &AFArm::get_shortfall);
        ClassDB::bind_method(D_METHOD("get_tension"), &AFArm::get_tension);
    }

public:
    bool advance(std::int64_t tick, double force) {
        return tick > 0 && session_.advance(static_cast<std::uint64_t>(tick),
                                           {.downwardForce = force}).has_value();
    }
    std::int64_t get_tick() const { return static_cast<std::int64_t>(session_.state().tick); }
    double get_wrist_rate() const { return session_.state().velocity.z; }
    double get_normal_force() const { return session_.state().normalForce; }
    double get_shortfall() const { return session_.state().shoulderShortfall; }
    double get_tension() const { return session_.state().tension; }
};

void initialize(ModuleInitializationLevel level) {
    if (level == MODULE_INITIALIZATION_LEVEL_SCENE) {
        GDREGISTER_CLASS(AFArm);
    }
}
} // namespace

extern "C" GDExtensionBool GDE_EXPORT af_godot_init(
    GDExtensionInterfaceGetProcAddress resolve, GDExtensionClassLibraryPtr library,
    GDExtensionInitialization* initialization) {
    godot::GDExtensionBinding::InitObject module(resolve, library, initialization);
    module.register_initializer(initialize);
    module.set_minimum_library_initialization_level(godot::MODULE_INITIALIZATION_LEVEL_SCENE);
    return module.init();
}
