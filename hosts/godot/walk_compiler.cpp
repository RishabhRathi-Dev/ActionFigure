#include "motion_format.hpp"

#include <af/balance.hpp>
#include <af/take.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>

#include <array>
#include <charconv>
#include <cstring>
#include <limits>
#include <span>
#include <string_view>
#include <vector>

namespace {
using namespace godot;
static_assert(af::steps == motion::walkIntervals && af::max_keys == motion::maxKeys);

// Compile one stride of goals at the preview adapter's sample times. Godot
// owns the resulting bytes. AFBody integrates those goals on each live tick.
bool planWalk(std::size_t id, std::span<const double> recipe, unsigned refinement,
              std::vector<af::Pose>& goals) {
    af::Controls controls;
    af::PhysicsSettings settings;
    if (!motion::readRecipe(id, recipe, af::max_joints, controls, settings)) return false;
    std::array<af::Key, af::max_keys> keys{};
    std::size_t count = 0;
    for (auto i = motion::walkPrefix; i < recipe.size(); i += motion::keyWidth) {
        keys[count++] = {static_cast<int>(recipe[i]), static_cast<int>(recipe[i+1]),
                         {recipe[i+2], recipe[i+3], recipe[i+4]}};
    }
    af::Take take;
    // Take validates key indices against the selected skeleton itself.
    if (!take.replace(controls, std::span(keys).first(count))) return false;
    const auto sample = [&](double phase, af::Pose& pose) {
        if (!take.evaluate(phase, pose, af::FootPlacement::preserveGait)) return false;
        pose.duration /= recipe[0];
        for (std::size_t i = 0; i < pose.count; ++i)
            pose.joints[i].position.x += phase * pose.travel;
        return true;
    };
    af::Pose first;
    if (!sample(0, first)) return false;
    const auto steps = motion::walkSteps(first.duration, refinement);
    if (!steps) return false;
    goals.resize(steps + 1);
    goals.front() = first;
    for (unsigned i = 1; i <= steps; ++i)
        if (!sample(static_cast<double>(i) / steps, goals[i])) return false;

    if (settings.assisted || settings.strength == 0 || settings.gravity == 0) return true;
    af::BodyModel model;
    return af::compileBody(controls.species, first, settings.loadScale, model) &&
           af::balanceWalk(model, first.duration / steps, settings.gravity, goals);
}

PackedByteArray encode(std::uint32_t id, std::span<const double> recipe, unsigned refinement,
                       std::span<const af::Pose> goals) {
    const auto& first = goals.front();
    const motion::Header header{motion::walkVersion, id, static_cast<std::uint32_t>(goals.size()-1),
                                static_cast<std::uint32_t>(first.count)};
    const motion::WalkMeta meta{first.duration, first.travel, static_cast<double>(recipe.size()),
                                static_cast<double>(refinement)};
    const auto size = sizeof(header) + sizeof(meta) + recipe.size_bytes() +
                      goals.size() * (first.count + 1) * sizeof(motion::Record);
    PackedByteArray bytes;
    if (bytes.resize(static_cast<std::int64_t>(size)) != 0) return {};
    auto* cursor = bytes.ptrw();
    const auto append = [&](const void* data, std::size_t n) {
        std::memcpy(cursor, data, n);
        cursor += n;
    };
    append(header.data(), sizeof(header));
    append(meta.data(), sizeof(meta));
    append(recipe.data(), recipe.size_bytes());
    for (const auto& frame : goals) {
        if (frame.count != first.count) return {};
        for (std::size_t j = 0; j <= frame.count; ++j) {
            const bool prop = j == frame.count;
            const auto p = prop ? frame.prop.axis : frame.joints[j].position;
            const motion::Record r{p.x, p.y, p.z, !prop && frame.joints[j].planted ? 1. : 0.};
            append(r.data(), sizeof(r));
        }
    }
    return bytes;
}

// This GDExtension belongs to the standalone authoring tool only. A game
// can load the separate AFBody extension without any authoring dependency.
class AFWalkCompiler : public RefCounted {
    GDCLASS(AFWalkCompiler, RefCounted)
protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("parse_number", "text"), &AFWalkCompiler::parse_number);
        ClassDB::bind_method(D_METHOD("format_number", "value"), &AFWalkCompiler::format_number);
        ClassDB::bind_method(D_METHOD("compile_walk", "id", "recipe", "refinement"),
                             &AFWalkCompiler::compile_walk, DEFVAL(0));
    }

public:
    // A one-ULP change in speed at a clock boundary can add 120 ticks.
    // Keep the JSON number round trip independent of UI display precision.
    double parse_number(const String& text) const {
        constexpr auto invalid = std::numeric_limits<double>::quiet_NaN();
        if (text.is_empty() || text.length() > 768) return invalid;
        const auto token = text.utf8();
        const std::string_view number(token.get_data(), static_cast<std::size_t>(token.length()));
        const auto start = number.starts_with('-') ? 1u : 0u;
        const auto digit = [&](std::size_t i) {
            return i < number.size() && number[i] >= '0' && number[i] <= '9';
        };
        if (!digit(start) || (number[start] == '0' && digit(start + 1))) return invalid;
        const auto dot = number.find('.');
        if (dot != std::string_view::npos && !digit(dot + 1)) return invalid;
        const auto end = token.get_data() + token.length();
        double value{};
        const auto result = std::from_chars(token.get_data(), end, value);
        return result.ec == std::errc{} && result.ptr == end && std::isfinite(value) ? value : invalid;
    }

    String format_number(double value) const {
        if (!std::isfinite(value)) return {};
        char token[64]{};
        const auto result = std::to_chars(token, token + sizeof(token) - 1, value);
        return result.ec == std::errc{} ? String::utf8(token) : String{};
    }

    PackedByteArray compile_walk(std::int64_t index, const PackedFloat64Array& values,
                                 std::int64_t refinement) const try {
        if (index < 0 || index >= 2 * motion::rigs ||
            refinement < 0 || refinement > motion::maxRefinement ||
            values.size() < static_cast<std::int64_t>(motion::walkPrefix) ||
            values.size() > static_cast<std::int64_t>(motion::maxRecipe)) return {};
        const std::span recipe(values.ptr(), static_cast<std::size_t>(values.size()));
        const auto id = static_cast<std::uint32_t>(index);
        const auto level = static_cast<unsigned>(refinement);
        std::vector<af::Pose> goals;
        if (!planWalk(id, recipe, level, goals)) return {};
        return encode(id, recipe, level, goals);
    } catch (...) {
        return {};
    }
};

void initialize(ModuleInitializationLevel level) {
    if (level == MODULE_INITIALIZATION_LEVEL_SCENE) {
        GDREGISTER_CLASS(AFWalkCompiler);
    }
}
} // namespace

extern "C" GDExtensionBool GDE_EXPORT af_compiler_init(
    GDExtensionInterfaceGetProcAddress resolve, GDExtensionClassLibraryPtr library,
    GDExtensionInitialization* initialization) {
    godot::GDExtensionBinding::InitObject module(resolve, library, initialization);
    module.register_initializer(initialize);
    module.set_minimum_library_initialization_level(godot::MODULE_INITIALIZATION_LEVEL_SCENE);
    return module.init();
}
