#include "motion_format.hpp"

#include <af/balance.hpp>
#include <af/glb.hpp>
#include <af/model.hpp>
#include <af/project.hpp>
#include <af/jump.hpp>
#include <af/motion.hpp>
#include <af/take.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>

#include <array>
#include <charconv>
#include <cstring>
#include <filesystem>
#include <limits>
#include <memory>
#include <span>
#include <sstream>
#include <string_view>
#include <utility>
#include <vector>

namespace {
using namespace godot;
static_assert(af::steps == motion::walkIntervals && af::max_keys == motion::maxKeys);

// The portable project supplies the immutable skeleton. The editable recipe
// supplies the current motion, so both the loaded and unloaded version can
// use the same design without rewriting a document for every draft change.
bool readDesign(std::int64_t id, const String& text, af::RigPtr& out) {
    constexpr std::int64_t maxBytes = 256 * 1024;
    if (id < 0 || id >= motion::variants || text.is_empty() || text.length() > maxBytes) return false;
    const auto utf8 = text.utf8();
    if (utf8.length() <= 0 || utf8.length() > maxBytes) return false;
    const std::string_view json(utf8.get_data(), static_cast<std::size_t>(utf8.length()));
    af::Project project;
    if (!af::decodeProject(json, project) || project.reviewed || !project.controls.design ||
        project.controls.species != static_cast<af::Species>((id % motion::rigs) / 2)) return false;
    out = std::move(project.controls.design);
    return true;
}

// One owned authoring request. Draft previews and compiled walks use
// identical input validation, including the selected skeleton's key range.
struct WalkInput {
    af::Controls controls;
    af::PhysicsSettings settings;
    af::Take take;

    bool load(std::int64_t index, const PackedFloat64Array& values, const af::RigPtr& design = {}) {
        if (index < 0 || index >= 2 * motion::rigs ||
            values.size() < static_cast<std::int64_t>(motion::walkPrefix) ||
            values.size() > static_cast<std::int64_t>(motion::maxRecipe)) return false;
        const std::span recipe(values.ptr(), static_cast<std::size_t>(values.size()));
        const auto countLimit = design ? design->bones.size() : af::max_joints;
        if (!motion::readRecipe(static_cast<std::size_t>(index), recipe, countLimit, controls, settings))
            return false;
        controls.design = design;
        std::array<af::Key, af::max_keys> keys{};
        std::size_t count = 0;
        for (auto i = motion::walkPrefix; i < recipe.size(); i += motion::keyWidth) {
            keys[count++] = {static_cast<int>(recipe[i]), static_cast<int>(recipe[i+1]),
                             {recipe[i+2], recipe[i+3], recipe[i+4]}};
        }
        return take.replace(controls, std::span(keys).first(count));
    }

    bool draft(std::int64_t index, const PackedFloat64Array& values,
               std::int64_t step, af::Pose& pose, const String& project) {
        // The editor works on the authored treadmill pose before stance
        // planning. Step zero is also the closing pose of a stride.
        af::RigPtr design;
        return step >= 0 && step < af::steps && (project.is_empty() || readDesign(index, project, design)) &&
               load(index, values, design) &&
               take.evaluate(static_cast<double>(step) / af::steps, pose);
    }
};

// Compile one stride of goals at the preview adapter's sample times. Godot
// owns the resulting bytes. AFBody integrates those goals on each live tick.
bool planWalk(const WalkInput& walk, double speed, unsigned refinement, std::vector<af::Pose>& goals) {
    const auto sample = [&](double phase, af::Pose& pose) {
        if (!walk.take.evaluate(phase, pose, af::FootPlacement::preserveGait)) return false;
        pose.duration /= speed;
        for (std::size_t i = 0; i < pose.count; ++i)
            pose.joints[i].position.x += phase * pose.travel;
        return true;
    };
    af::Pose first;
    if (!sample(0, first)) return false;
    const auto steps = motion::sampleSteps(first.duration, refinement);
    if (!steps) return false;
    goals.resize(steps + 1);
    goals.front() = first;
    for (unsigned i = 1; i <= steps; ++i)
        if (!sample(static_cast<double>(i) / steps, goals[i])) return false;

    const auto& settings = walk.settings;
    if (settings.assisted || settings.strength == 0 || settings.gravity == 0) return true;
    af::BodyModel model;
    return af::compileBody(walk.controls.species, first, settings.loadScale, model) &&
           af::balanceWalk(model, first.duration / steps, settings.gravity, goals);
}

// The launch goal is measured on the authored arc, before the optional
// stance and landing corrections. Keep the runtime independent of planning.
bool planAir(af::Controls input, af::PhysicsSettings& settings, unsigned refinement,
             std::vector<af::Pose>& goals) {
    af::Pose first;
    if (!af::jumpTarget(input, settings, first) || !af::launchPlan(input, first, settings))
        return false;
    const auto steps = motion::sampleSteps(first.duration, refinement);
    if (!steps) return false;
    goals.resize(steps + 1);
    goals.front() = first;
    for (unsigned i = 1; i <= steps; ++i) {
        input.phase = static_cast<double>(i) / steps;
        if (!af::jumpTarget(input, settings, goals[i])) return false;
    }
    if (settings.assisted || settings.strength == 0) return true;
    af::BodyModel model;
    return af::compileBody(input.species, first, settings.loadScale, model) &&
           af::balanceJump(model, first.duration / steps, settings.gravity, goals);
}

PackedByteArray encode(std::uint32_t id, std::span<const double> recipe, unsigned refinement,
                       std::span<const af::Pose> goals, const af::PhysicsSettings& settings) {
    const auto& first = goals.front();
    const auto& launch = settings.launch;
    const auto& design = first.design;
    const auto version = design ? motion::designVersion : launch ? motion::airVersion : motion::walkVersion;
    const motion::Header header{version, id,
                                static_cast<std::uint32_t>(goals.size()-1),
                                static_cast<std::uint32_t>(first.count)};
    const motion::WalkMeta meta{first.duration, first.travel, static_cast<double>(recipe.size()),
                                static_cast<double>(refinement)};
    const auto size = sizeof(header) + sizeof(meta) + recipe.size_bytes() +
                      (launch ? sizeof(motion::Record) : 0) +
                      (design ? motion::designBytes(first.count) : 0) +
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
    if (launch) {
        const auto& m = launch->momentum;
        const motion::Record record{m.x, m.y, m.z, launch->time};
        append(record.data(), sizeof(record));
    }
    if (design) {
        motion::RigHeader block;
        if (design->bones.size() != first.count || design->name.size() > block.name.size()) return {};
        std::memcpy(block.name.data(), design->name.data(), design->name.size());
        block.length = static_cast<std::uint32_t>(design->name.size());
        block.grip = design->grip;
        block.size = design->size;
        append(&block, sizeof(block));
        for (const auto& b : design->bones) {
            motion::RigBone bone;
            if (b.name.size() > bone.name.size()) return {};
            std::memcpy(bone.name.data(), b.name.data(), b.name.size());
            bone.length = static_cast<std::uint32_t>(b.name.size());
            bone.parent = b.parent;
            bone.source = b.source;
            bone.x = b.offset.x;
            bone.y = b.offset.y;
            bone.z = b.offset.z;
            bone.radius = b.radius;
            bone.mass = b.mass;
            bone.scale = b.scale;
            append(&bone, sizeof(bone));
        }
    }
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
        ClassDB::bind_method(D_METHOD("bake_project", "text", "absolute_path"), &AFWalkCompiler::bake_project);
        ClassDB::bind_method(D_METHOD("preview_design", "text"), &AFWalkCompiler::preview_design);
        ClassDB::bind_method(D_METHOD("design_template", "species"), &AFWalkCompiler::design_template);
        ClassDB::bind_method(D_METHOD("source_role", "species", "source"), &AFWalkCompiler::source_role);
        ClassDB::bind_method(D_METHOD("angles", "id", "recipe", "joint", "step", "project_text"),
                             &AFWalkCompiler::angles, DEFVAL(String{}));
        ClassDB::bind_method(D_METHOD("pose_walk", "id", "recipe", "step", "project_text"),
                             &AFWalkCompiler::pose_walk, DEFVAL(String{}));
        ClassDB::bind_method(D_METHOD("compile_designed", "id", "recipe", "refinement", "project_text"),
                             &AFWalkCompiler::compile_designed);
        ClassDB::bind_method(D_METHOD("compile_walk", "id", "recipe", "refinement"),
                             &AFWalkCompiler::compile_walk, DEFVAL(0));
        ClassDB::bind_method(D_METHOD("compile_air", "id", "recipe", "refinement"),
                             &AFWalkCompiler::compile_air, DEFVAL(0));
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

    std::int64_t source_role(std::int64_t species, std::int64_t source) const noexcept {
        if (species < 0 || species >= motion::rigs / 2 || source < 0 || source >= 80) return 0;
        const auto s = static_cast<af::Species>(species);
        const auto joint = static_cast<int>(source);
        return af::refittedSource(s, joint) ? 2 : af::requiredSource(s, joint) ? 1 : 0;
    }

    String design_template(std::int64_t species) const try {
        if (species < 0 || species >= motion::rigs / 2) return {};
        af::Project project;
        project.controls.species = project.profile.rig.species = static_cast<af::Species>(species);
        project.physics.assisted = false;
        project.physics.muscleOnly = true;
        af::RigDesign design;
        if (!af::describeRig(project.controls.species, design)) return {};
        project.controls.design = std::make_shared<const af::RigDesign>(std::move(design));
        std::ostringstream stream;
        if (!af::writeProject(stream, project)) return {};
        const auto text = stream.view();
        return String::utf8(text.data(), static_cast<std::int64_t>(text.size()));
    } catch (...) {
        return {};
    }

    // Offline solve with custom topology, directly into the baked viewer.
    // No temporary file is published and no live body state is modified.
    PackedByteArray preview_design(const String& text) const try {
        constexpr std::int64_t maxBytes = 256 * 1024;
        if (text.is_empty() || text.length() > maxBytes) return {};
        const auto utf8 = text.utf8();
        if (utf8.length() <= 0 || utf8.length() > maxBytes) return {};
        const std::string_view json(utf8.get_data(), static_cast<std::size_t>(utf8.length()));
        af::Project project;
        af::PhysicsClip clip;
        std::ostringstream stream(std::ios::binary);
        if (!af::decodeProject(json, project) || project.reviewed || !project.controls.design ||
            !af::simulateProject(project, clip) || !af::writeGlb(stream, clip, project.travel)) return {};
        const auto bytes = stream.view();
        PackedByteArray result;
        if (bytes.empty() || bytes.size() > 2 * 1024 * 1024 ||
            result.resize(static_cast<std::int64_t>(bytes.size())) != 0) return {};
        std::memcpy(result.ptrw(), bytes.data(), bytes.size());
        return result;
    } catch (...) {
        return {};
    }

    // Bake the portable project using the same clock and atomic file
    // publication as the batch tool. Neither live body is advanced here.
    bool bake_project(const String& text, const String& absolute_path) const try {
        constexpr std::int64_t maxBytes = 256 * 1024; // Projects.MAX_BYTES
        if (text.is_empty() || text.length() > maxBytes || absolute_path.is_empty() ||
            absolute_path.length() > 32767 || absolute_path.get_extension().nocasecmp_to("glb") != 0)
            return false;
        const std::u32string_view name(absolute_path.ptr(), static_cast<std::size_t>(absolute_path.length()));
        if (name.find(U'\0') != name.npos || name.find(U':', 2) != name.npos) return false;
        const std::filesystem::path destination(name);
        if (!destination.is_absolute() || !destination.has_extension()) return false;

        const auto utf8 = text.utf8();
        if (utf8.length() <= 0 || utf8.length() > maxBytes) return false;
        const std::string_view json(utf8.get_data(), static_cast<std::size_t>(utf8.length()));
        af::Project project;
        af::PhysicsClip clip;
        return af::decodeProject(json, project) && !project.reviewed &&
               af::simulateProject(project, clip) && af::saveGlb(destination, clip, project.travel);
    } catch (...) {
        return false;
    }

    PackedFloat64Array angles(std::int64_t index, const PackedFloat64Array& values,
                              std::int64_t joint, std::int64_t step, const String& project) const try {
        WalkInput walk;
        af::Pose pose;
        if (joint < 0 || !walk.draft(index, values, step, pose, project) ||
            static_cast<std::size_t>(joint) >= pose.count) return {};
        const auto a = walk.take.angles(static_cast<int>(joint), static_cast<double>(step) / af::steps);
        return {a.x, a.y, a.z};
    } catch (...) {
        return {};
    }

    PackedVector3Array pose_walk(std::int64_t index, const PackedFloat64Array& values,
                                 std::int64_t step, const String& project) const try {
        WalkInput walk;
        af::Pose pose;
        af::BodyModel model;
        af::PointVectors points{};
        // bodyTargets includes the prop's centre at half its length from
        // the grip, matching the order of AFBody.get_positions().
        if (!walk.draft(index, values, step, pose, project) ||
            !af::compileBody(walk.controls.species, pose, walk.settings.loadScale, model) ||
            !af::bodyTargets(model, pose, points)) return {};
        PackedVector3Array result;
        if (result.resize(static_cast<std::int64_t>(model.count)) != 0) return {};
        auto* out = result.ptrw();
        for (std::size_t i = 0; i < model.count; ++i) {
            const auto p = points[i];
            out[i] = Vector3(static_cast<real_t>(p.x), static_cast<real_t>(p.z), static_cast<real_t>(-p.y));
        }
        return result;
    } catch (...) {
        return {};
    }

    PackedByteArray compile_walk(std::int64_t index, const PackedFloat64Array& values,
                                 std::int64_t refinement) const try {
        if (index < 0 || index >= 2 * motion::rigs) return {};
        return compile(index, values, refinement, {});
    } catch (...) {
        return {};
    }

    PackedByteArray compile_air(std::int64_t index, const PackedFloat64Array& values,
                                std::int64_t refinement) const try {
        if (index < 2 * motion::rigs || index >= motion::variants) return {};
        return compile(index, values, refinement, {});
    } catch (...) {
        return {};
    }

    PackedByteArray compile_designed(std::int64_t index, const PackedFloat64Array& values,
                                     std::int64_t refinement, const String& project) const try {
        af::RigPtr design;
        if (!readDesign(index, project, design)) return {};
        return compile(index, values, refinement, design);
    } catch (...) {
        return {};
    }

private:
    static PackedByteArray compile(std::int64_t index, const PackedFloat64Array& values,
                                   std::int64_t refinement, const af::RigPtr& design) {
        if (refinement < 0 || refinement > motion::maxRefinement ||
            values.size() < static_cast<std::int64_t>(motion::walkPrefix) ||
            values.size() > static_cast<std::int64_t>(motion::maxRecipe)) return {};
        const std::span recipe(values.ptr(), static_cast<std::size_t>(values.size()));
        const auto id = static_cast<std::uint32_t>(index);
        const auto level = static_cast<unsigned>(refinement);
        std::vector<af::Pose> goals;
        if (motion::movement(id) == af::Movement::walk) {
            WalkInput walk;
            if (!walk.load(index, values, design) || !planWalk(walk, recipe[0], level, goals)) return {};
            return encode(id, recipe, level, goals, walk.settings);
        }
        af::Controls input;
        af::PhysicsSettings settings;
        if (!motion::readRecipe(id, recipe, af::max_joints, input, settings)) return {};
        input.design = design;
        if (!planAir(input, settings, level, goals) || !settings.launch) return {};
        return encode(id, recipe, level, goals, settings);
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
