#include <af/glb.hpp>
#include "codec.hpp"

#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <cstdint>
#include <limits>
#include <ostream>
#include <string>
#include <vector>

namespace af {
namespace {
using files::Json;
constexpr std::array speciesNames{"Human", "Dinosaur", "Crocodile", "Cheetah", "Giraffe", "Elephant"};
constexpr std::array motionNames{"Walk", "Jump", "Turning leap"};
constexpr std::array propNames{"", "Prop Sword", "Prop Stone", "Prop Fish", "Prop Grass", "Prop Tree"};

// Bind every frame against the model's trusted labels, parents and grip.
// Accepted physical samples may differ from the initial rod lengths by
// the solver's tolerance. Authored targets have a tighter tolerance.
bool validClip(const PhysicsClip& clip) {
    if (clip.species > Species::elephant || clip.movement > Movement::leap ||
        clip.cycles < 1 || clip.cycles > max_walk_cycles ||
        (clip.cycles > 1 && (!clip.muscleOnly || clip.movement != Movement::walk)) ||
        !(clip.duration > 0 && clip.duration <= 120 && clip.duration <= 30 * clip.cycles)) return false;
    const int intervals = steps * clip.cycles;
    if (clip.frames.size() != static_cast<std::size_t>(intervals + 1) ||
        clip.ticks <= 0 || clip.ticks % intervals != 0) return false;
    const auto dt = clip.duration / clip.ticks;
    if (dt < 1. / 2000 - 1e-12 || dt > 1. / 240 + 1e-12) return false;

    BodyModel initial;
    const auto& start = clip.frames.front().pose;
    if (!compileBody(clip.species, start, 1, initial) ||
        !(clip.propMass >= .1 * initial.propMass && clip.propMass <= 5 * initial.propMass) ||
        !(std::abs(clip.mass - (initial.totalMass - initial.propMass + clip.propMass)) <= 1e-8)) return false;
    for (const auto& frame : clip.frames) {
        const auto& pose = frame.pose;
        BodyModel current;
        if (pose.duration != clip.duration || pose.travel != clip.travel ||
            pose.design != start.design || pose.prop.kind != start.prop.kind || pose.prop.length != start.prop.length ||
            !compileBody(clip.species, pose, 1, current)) return false;
        for (std::size_t i = 1; i < initial.count; ++i)
            if (std::abs(current.points[i].rest - initial.points[i].rest) > 1e-6) return false;
    }
    return true;
}

// glTF uses a right-handed, Y-up frame. The engine is forward-left-up.
Vec3 gltf(Vec3 v) { return {v.x, v.z, -v.y}; }

struct Rotation {
    Vec3 v{};
    double w{1};

    Rotation inverse() const { return {-v, w}; }
    Vec3 rotate(Vec3 a) const {
        const auto t = 2 * cross(v, a);
        return a + w * t + cross(v, t);
    }
    Rotation unit() const {
        const auto scale = 1 / std::sqrt(dot(v, v) + w * w);
        return {scale * v, scale * w};
    }
    Rotation operator*(Rotation b) const {
        return {v * b.w + w * b.v + cross(v, b.v), w * b.w - dot(v, b.v)};
    }
};

// Convert the columns of a right-handed orthonormal basis to a quaternion.
// Use the trace when positive, otherwise divide by the largest vector component.
Rotation orientation(Vec3 y, Vec3 pole) {
    const auto x = normalized(cross(y, pole));
    const auto z = cross(x, y);
    const auto trace = x.x + y.y + z.z;
    if (trace > 0) {
        const auto s = 2 * std::sqrt(1 + trace);
        return Rotation{{(y.z - z.y) / s, (z.x - x.z) / s, (x.y - y.x) / s}, .25 * s}.unit();
    }
    if (x.x > y.y && x.x > z.z) {
        const auto s = 2 * std::sqrt(1 + x.x - y.y - z.z);
        return Rotation{{.25 * s, (y.x + x.y) / s, (z.x + x.z) / s}, (y.z - z.y) / s}.unit();
    }
    if (y.y > z.z) {
        const auto s = 2 * std::sqrt(1 + y.y - x.x - z.z);
        return Rotation{{(y.x + x.y) / s, .25 * s, (z.y + y.z) / s}, (z.x - x.z) / s}.unit();
    }
    const auto s = 2 * std::sqrt(1 + z.z - x.x - y.y);
    return Rotation{{(z.x + x.z) / s, (z.y + y.z) / s, .25 * s}, (x.y - y.x) / s}.unit();
}

// As in Studio, choose one pole per track. Switching between axes mid-clip
// would add sudden roll even when the simulated endpoint moves smoothly.
bool selectPole(const std::vector<Vec3>& directions, Vec3& pole) {
    constexpr Vec3 candidates[]{{0,0,1}, {1,0,0}, {0,1,0}, {1,1,1}, {1,-1,1}, {-1,1,1}, {1,1,-1}};
    double best = -1;
    for (const auto basis : candidates) {
        const auto v = normalized(basis);
        double score = 1;
        for (const auto axis : directions) score = std::min(score, 1 - std::abs(dot(axis, v)));
        if (score > best) {
            best = score;
            pole = v;
        }
    }
    return best > 1e-12;
}

void word(std::string& bytes, std::uint32_t value) {
    for (unsigned shift = 0; shift < 32; shift += 8)
        bytes.push_back(static_cast<char>((value >> shift) & 0xff));
}

struct Animation {
    Json nodes = Json::array();
    Json views = Json::array();
    Json accessors = Json::array();
    Json channels = Json::array();
    Json samplers = Json::array();
    std::string binary;

    // Dense float32 blocks need no alignment padding. Match the reader's
    // sample bounds and always write little endian, independent of the host.
    template<std::size_t Width>
    bool store(const std::vector<std::array<double, Width>>& samples, const char* type) {
        static_assert(std::numeric_limits<float>::is_iec559 && sizeof(float) == 4);
        const auto start = binary.size();
        for (const auto& row : samples) {
            for (const double v : row) {
                if (!(std::abs(v) <= 1000)) return false;
                word(binary, std::bit_cast<std::uint32_t>(static_cast<float>(v)));
            }
        }
        accessors.push_back({{"bufferView", views.size()}, {"count", samples.size()},
                             {"componentType", 5126}, {"type", type}});
        views.push_back({{"buffer", 0}, {"byteOffset", start}, {"byteLength", binary.size() - start}});
        return true;
    }

    bool timeline(const PhysicsClip& clip) {
        std::vector<std::array<double, 1>> times(clip.frames.size());
        const auto end = static_cast<double>(times.size() - 1);
        for (std::size_t t = 0; t < times.size(); ++t)
            times[t][0] = static_cast<double>(t) * clip.duration / end;
        if (!store(times, "SCALAR")) return false;
        accessors[0]["min"] = {0};
        accessors[0]["max"] = {static_cast<float>(times.back()[0])};
        return true;
    }

    template<std::size_t Width>
    bool track(const char* path, const char* type, const std::vector<std::array<double, Width>>& samples) {
        if (!store(samples, type)) return false;
        nodes.back()[path] = samples.front();
        channels.push_back({{"sampler", samplers.size()},
                            {"target", {{"node", nodes.size() - 1}, {"path", path}}}});
        samplers.push_back({{"input", 0}, {"output", accessors.size() - 1}, {"interpolation", "LINEAR"}});
        return true;
    }
};

bool animate(const PhysicsClip& clip, bool travel, Animation& result) {
    const auto& first = clip.frames.front().pose;
    const auto count = first.count + (first.prop.kind != Prop::none);
    const auto frames = clip.frames.size();
    result.binary.reserve(frames * (1 + 7 * count) * sizeof(float));
    if (!result.timeline(clip)) return false;

    std::vector<Rotation> world(count * frames);
    std::vector<Vec3> offsets(frames), axes(frames);
    std::vector<std::array<double, 3>> translations(frames);
    std::vector<std::array<double, 4>> rotations(frames);
    for (std::size_t i = 0; i < count; ++i) {
        const bool prop = i == first.count;
        const auto parent = prop ? first.prop.joint : first.joints[i].parent;
        const auto p = static_cast<std::size_t>(parent >= 0 ? parent : 0);
        if (i) result.nodes[p]["children"].push_back(i);
        if (prop) {
            result.nodes.push_back({{"name", propNames.at(static_cast<std::size_t>(first.prop.kind))},
                                    {"extras", {{"length", first.prop.length}}}});
        } else {
            result.nodes.push_back({{"name", first.joints[i].name}});
        }
        for (std::size_t t = 0; t < frames; ++t) {
            const auto& pose = clip.frames[t].pose;
            if (prop) {
                offsets[t] = {};
                axes[t] = gltf(pose.prop.axis);
            } else if (!i) {
                offsets[t] = gltf(pose.joints[0].position);
                if (!travel) offsets[t].x -= clip.travel * static_cast<double>(t) / static_cast<double>(frames - 1);
            } else {
                offsets[t] = gltf(pose.joints[i].position - pose.joints[p].position);
                axes[t] = normalized(offsets[t]);
            }
        }
        Vec3 pole{};
        if (i && !selectPole(axes, pole)) return false;
        Rotation previous;
        for (std::size_t t = 0; t < frames; ++t) {
            const auto inverse = world[p * frames + t].inverse();
            const auto local = inverse.rotate(offsets[t]);
            auto& global = world[i * frames + t];
            if (i) global = orientation(axes[t], pole);
            auto q = (inverse * global).unit();
            if (t && dot(previous.v, q.v) + previous.w * q.w < 0) q = {-q.v, -q.w};
            translations[t] = {local.x, local.y, local.z};
            rotations[t] = {q.v.x, q.v.y, q.v.z, q.w};
            previous = q;
        }
        if (!result.track("translation", "VEC3", translations) ||
            !result.track("rotation", "VEC4", rotations)) return false;
    }
    return true;
}

bool encode(const PhysicsClip& clip, bool travel, std::string& bytes) {
    if (!validClip(clip)) return false;
    Animation a;
    if (!animate(clip, travel, a)) return false;

    const auto& design = clip.frames.front().pose.design;
    const auto name = (design ? design->name : std::string(speciesNames.at(static_cast<std::size_t>(clip.species)))) + " · " +
                      motionNames.at(static_cast<std::size_t>(clip.movement)) + " · Physics";
    Json animation{{"name", name}, {"channels", std::move(a.channels)}, {"samplers", std::move(a.samplers)}};
    Json doc{{"asset", {{"version", "2.0"}, {"generator", "ActionFigure Studio"}}},
             {"scene", 0}, {"scenes", Json::array({{{"nodes", {0}}}})}, {"nodes", std::move(a.nodes)},
             {"buffers", Json::array({{{"byteLength", a.binary.size()}}})},
             {"bufferViews", std::move(a.views)}, {"accessors", std::move(a.accessors)}};
    if (design) {
        auto radii = Json::array(), sources = Json::array();
        for (const auto& bone : design->bones) {
            radii.push_back(bone.radius);
            sources.push_back(bone.source);
        }
        doc["asset"]["extras"]["actionFigureRig"] = {
            {"species", static_cast<int>(clip.species)}, {"grip", design->grip}, {"size", design->size},
            {"radii", std::move(radii)}, {"sources", std::move(sources)}};
    }
    doc["animations"] = Json::array();
    doc["animations"].push_back(std::move(animation));
    auto text = doc.dump();
    while (text.size() % 4) text += ' ';
    const auto size = 28 + text.size() + a.binary.size();
    if (text.size() > 1024 * 1024 || size > 8 * 1024 * 1024) return false;
    bytes.reserve(size);
    word(bytes, 0x46546c67); // glTF
    word(bytes, 2);
    word(bytes, static_cast<std::uint32_t>(size));
    word(bytes, static_cast<std::uint32_t>(text.size()));
    word(bytes, 0x4e4f534a); // JSON
    bytes += text;
    word(bytes, static_cast<std::uint32_t>(a.binary.size()));
    word(bytes, 0x004e4942); // BIN
    bytes += a.binary;
    return true;
}
} // namespace

bool writeGlb(std::ostream& output, const PhysicsClip& clip, bool travel) noexcept try {
    std::string bytes;
    if (!output || !encode(clip, travel, bytes)) return false;
    output.write(bytes.data(), static_cast<std::streamsize>(bytes.size()));
    return output.good();
} catch (...) { return false; }

bool saveGlb(const std::filesystem::path& path, const PhysicsClip& clip, bool travel) noexcept try {
    std::string bytes;
    return !path.empty() && encode(clip, travel, bytes) && files::publish(path, bytes);
} catch (...) { return false; }
} // namespace af
