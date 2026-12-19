#include <af/take.hpp>

// Exactly one writer per WebAssembly instance. Results are copied by the JS
// adapter before the next call. The fixed buffers never resize or allocate.
namespace {
af::Take take;
std::array<af::Key, af::max_keys> staged{};
std::size_t count{};
bool overflow{};
af::Pose frame;
std::array<double, 9 + 9 * af::max_joints> output{};
std::array<double, 3> edit{};
}

#define AF_EXPORT(name) extern "C" __attribute__((export_name(#name)))

AF_EXPORT(beginEdit) void beginEdit() {
    count = 0;
    overflow = false;
}

AF_EXPORT(appendKey) bool appendKey(int joint, int step, double x, double y, double z) {
    if (count == staged.size()) {
        overflow = true;
        return false;
    }
    staged[count++] = {joint, step, {x, y, z}};
    return true;
}

AF_EXPORT(commitEdit) bool commitEdit(int species, double stride, double lift, double action, int acting) {
    if (overflow || species < 0 || species > static_cast<int>(af::Species::elephant) ||
        (acting != 0 && acting != 1)) return false;
    return take.replace({static_cast<af::Species>(species), 0, stride, lift, action, acting != 0},
                        std::span(staged).first(count));
}

AF_EXPORT(angles) const double* angles(int joint, double phase) {
    const auto a = take.angles(joint, phase);
    edit = {a.x, a.y, a.z};
    return edit.data();
}

AF_EXPORT(evaluate) const double* evaluate(double phase) {
    if (!take.evaluate(phase, frame)) return nullptr;
    const auto& prop = frame.prop;
    std::size_t pos = 0;
    const auto put = [&](double v) { output[pos++] = v; };
    put(static_cast<double>(frame.count));
    put(frame.travel);
    put(frame.duration);
    put(static_cast<int>(prop.kind));
    put(prop.joint);
    put(prop.axis.x);
    put(prop.axis.y);
    put(prop.axis.z);
    put(prop.length);
    for (std::size_t i = 0; i < frame.count; ++i) {
        const auto& j = frame.joints[i];
        put(j.parent);
        put(j.position.x);
        put(j.position.y);
        put(j.position.z);
        put(j.radius);
        put(j.foot);
        put(j.planted);
        put(reinterpret_cast<std::uintptr_t>(j.name.data()));
        put(static_cast<double>(j.name.size()));
    }
    return output.data();
}
