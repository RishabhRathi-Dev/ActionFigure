#include <af/glb.hpp>
#include <nlohmann/json.hpp>

#include <array>
#include <bit>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <string_view>

namespace {
using namespace af;
using Json = nlohmann::json;
namespace fs = std::filesystem;

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

std::uint32_t word(std::string_view bytes, std::size_t at) {
    std::uint32_t value = 0;
    for (unsigned i = 0; i < 4; ++i)
        value |= static_cast<std::uint32_t>(static_cast<unsigned char>(bytes.at(at + i))) << (8 * i);
    return value;
}

std::string encode(const PhysicsClip& clip, bool travel) {
    std::ostringstream output;
    require(writeGlb(output, clip, travel), "GLB rejected a simulation");
    return output.str();
}

// Check one contiguous float accessor and its byte range before decoding.
struct Track {
    std::string_view data;
    std::size_t width;

    double at(std::size_t t, std::size_t component) const {
        return std::bit_cast<float>(word(data, (t * width + component) * 4));
    }
};

// Decode glTF xyzw rotations as matrices. Compose columns and origins so
// agreement cannot be caused by sharing the writer's quaternion operations.
struct Transform {
    Vec3 p{}, i{1,0,0}, j{0,1,0}, k{0,0,1};
    Vec3 vector(Vec3 v) const { return v.x * i + v.y * j + v.z * k; }
    Transform child(Vec3 offset, const std::array<double,4>& q) const {
        const auto [x, y, z, w] = q;
        return {p + vector(offset),
                vector({1 - 2*(y*y + z*z), 2*(x*y + w*z), 2*(x*z - w*y)}),
                vector({2*(x*y - w*z), 1 - 2*(x*x + z*z), 2*(y*z + w*x)}),
                vector({2*(x*z + w*y), 2*(y*z - w*x), 1 - 2*(x*x + y*y)})};
    }
};

void check(const PhysicsClip& clip, bool travel, std::string_view bytes) {
    require(word(bytes, 0) == 0x46546c67 && word(bytes, 4) == 2 && word(bytes, 8) == bytes.size(),
            "GLB header");
    const std::size_t jsonLength = word(bytes, 12);
    require(jsonLength % 4 == 0 && word(bytes, 16) == 0x4e4f534a, "JSON chunk");
    const auto doc = Json::parse(bytes.substr(20, jsonLength));
    const auto binary = bytes.substr(28 + jsonLength);
    require(word(bytes, 20 + jsonLength) == binary.size() && binary.size() % 4 == 0 &&
            word(bytes, 24 + jsonLength) == 0x004e4942 && doc.at("buffers").size() == 1 &&
            doc.at("buffers").at(0).at("byteLength") == binary.size(), "binary chunk");
    require(doc.at("asset").at("version") == "2.0" &&
            doc.at("asset").at("generator") == "ActionFigure Studio" &&
            doc.at("scene") == 0 && doc.at("scenes").size() == 1 &&
            doc.at("scenes").at(0).at("nodes") == Json::array({0}), "asset metadata");

    const auto& pose = clip.frames.front().pose;
    const auto count = pose.count + (pose.prop.kind != Prop::none);
    const auto n = clip.frames.size();
    const auto& nodes = doc.at("nodes");
    const auto& animation = doc.at("animations").at(0);
    const auto& accessors = doc.at("accessors");
    require(nodes.size() == count && doc.at("animations").size() == 1 &&
            animation.at("channels").size() == 2 * count && animation.at("samplers").size() == 2 * count &&
            accessors.size() == 2 * count + 1 && doc.at("bufferViews").size() == accessors.size(),
            "missing nodes or tracks");
    std::size_t cursor = 0;
    const auto readTrack = [&](std::size_t index, const char* type, std::size_t width) {
        const auto& a = accessors.at(index);
        const auto& view = doc.at("bufferViews").at(index);
        const auto size = n * width * 4;
        require(a.at("bufferView") == index && a.at("componentType") == 5126 && a.at("type") == type &&
                a.at("count") == n && view.at("buffer") == 0 && view.at("byteOffset") == cursor &&
                view.at("byteLength") == size && size + cursor <= binary.size(), "bad track bounds");
        cursor += size;
        return Track{binary.substr(cursor - size, size), width};
    };
    const auto times = readTrack(0, "SCALAR", 1);
    require(accessors.at(0).at("min").at(0) == 0 &&
            accessors.at(0).at("max").at(0) == times.at(n - 1, 0), "bad time bounds");
    for (std::size_t t = 0; t < n; ++t)
        require(times.at(t, 0) == static_cast<float>(static_cast<double>(t) * clip.duration /
                static_cast<double>(n - 1)), "timeline drift");

    std::vector<Transform> world(count * n);
    constexpr std::array props{"Prop Sword", "Prop Stone", "Prop Fish", "Prop Fish", "Prop Grass", "Prop Tree"};
    for (std::size_t i = 0; i < count; ++i) {
        const bool prop = i == pose.count;
        const auto& node = nodes.at(i);
        if (prop) {
            require(node.at("name") == props.at(static_cast<std::size_t>(clip.species)) &&
                    node.at("extras").at("length") == pose.prop.length, "wrong prop metadata");
        } else {
            require(node.at("name").get<std::string>() == pose.joints[i].name, "wrong joint label");
        }
        Json children = Json::array();
        for (std::size_t c = 1; c < count; ++c) {
            const int parent = c == pose.count ? pose.prop.joint : pose.joints[c].parent;
            if (parent == static_cast<int>(i)) children.push_back(c);
        }
        require(node.value("children", Json::array()) == children, "wrong hierarchy");

        const auto channel = [&](std::size_t index, const char* path, const char* type, std::size_t width) {
            const auto& ch = animation.at("channels").at(index);
            const auto& sampler = animation.at("samplers").at(index);
            require(ch.at("sampler") == index && ch.at("target").at("node") == i &&
                    ch.at("target").at("path") == path && sampler.at("input") == 0 &&
                    sampler.at("interpolation") == "LINEAR" && sampler.at("output") == index + 1,
                    "broken animation channel");
            const auto track = readTrack(index + 1, type, width);
            for (std::size_t c = 0; c < width; ++c)
                require(node.at(path).at(c).get<float>() == track.at(0, c), "incorrect first transform");
            return track;
        };
        const auto position = channel(2 * i, "translation", "VEC3", 3);
        const auto rotation = channel(2 * i + 1, "rotation", "VEC4", 4);
        std::array<double, 4> previous{};
        const auto parent = static_cast<std::size_t>(prop ? pose.prop.joint : pose.joints[i].parent);
        for (std::size_t t = 0; t < n; ++t) {
            const auto& sample = clip.frames[t].pose;
            std::array<double, 4> q{};
            double norm = 0, continuity = 0;
            for (std::size_t c = 0; c < 4; ++c) {
                q[c] = rotation.at(t, c);
                norm += q[c] * q[c];
                continuity += q[c] * previous[c];
            }
            require(std::abs(norm - 1) < 2e-7 && continuity >= -1e-7, "bad quaternion or sign flip");
            previous = q;
            const Vec3 offset{position.at(t, 0), position.at(t, 1), position.at(t, 2)};
            const Transform base = i ? world.at(parent * n + t) : Transform{};
            auto& actual = world.at(i * n + t);
            actual = base.child(offset, q);
            const auto p = sample.joints[prop ? parent : i].position;
            const auto dx = travel ? 0 : clip.travel * static_cast<double>(t) / static_cast<double>(n - 1);
            const Vec3 expected{p.x - dx, p.z, -p.y};
            require(length(actual.p - expected) < 5e-6, "joint drift");
            if (!i) {
                require(q[3] == 1, "unexpected root rotation");
                continue;
            }
            const auto axis = prop ? sample.prop.axis : normalized(p - sample.joints[parent].position);
            const Vec3 up{axis.x, axis.z, -axis.y};
            require(length(actual.j - up) < 2e-6, "bone axis drift");
            if (prop) {
                const auto tip = actual.p + actual.j * pose.prop.length;
                require(length(offset) == 0 && length(tip - expected - up * pose.prop.length) < 5e-6,
                        "prop separated from grip");
            }
        }
    }
    require(cursor == binary.size(), "unclaimed bytes");
}

struct Scratch {
    fs::path path = fs::current_path() / ("ActionFigure-GLB-" +
        std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
    Scratch() {
        path += u8"-力.glb";
        require(!fs::exists(path), "scratch collision");
    }
    ~Scratch() {
        std::error_code ec;
        fs::remove(path, ec);
    }
    Scratch(const Scratch&) = delete;
    Scratch& operator=(const Scratch&) = delete;
};

void invalid() {
    Scratch scratch;
    PhysicsClip clip;
    require(simulate({.acting = true}, {}, clip), "reference trial");
    const auto original = encode(clip, true);
    require(saveGlb(scratch.path, clip, false) && saveGlb(scratch.path, clip, true), "save failed");
    std::ostringstream output;
    output.setstate(std::ios::badbit);
    require(!writeGlb(output, clip, true) && !saveGlb({}, clip, true), "bad destination accepted");
    output.clear();
    const auto reject = [&] {
        require(!writeGlb(output, clip, false) && output.str().empty() && !saveGlb(scratch.path, clip, true),
                "invalid clip accepted or partially emitted");
    };
    const auto bad = [&](auto& field, auto value) {
        const auto saved = field;
        field = value;
        reject();
        field = saved;
    };
    auto& pose = clip.frames.back().pose;
    bad(clip.species, Species::dinosaur);
    bad(clip.movement, static_cast<Movement>(255));
    bad(clip.cycles, max_walk_cycles + 1);
    bad(clip.duration, std::numeric_limits<double>::quiet_NaN());
    bad(clip.travel, -1.);
    bad(clip.ticks, 0);
    bad(clip.ticks, 1 + clip.ticks);
    bad(clip.mass, std::numeric_limits<double>::infinity());
    bad(clip.propMass, 0.);
    bad(pose.count, max_joints + 1);
    bad(pose.duration, pose.duration * .5);
    bad(pose.joints[1].parent, 1);
    bad(pose.joints[1].name, "unbound");
    bad(pose.joints[1].position.z, std::numeric_limits<double>::infinity());
    bad(pose.joints[1].position.z, pose.joints[1].position.z + .01);
    bad(pose.prop.kind, Prop::fish);
    bad(pose.prop.axis, Vec3{});
    bad(pose.prop.length, pose.prop.length * .5);
    bad(pose.prop.joint, -1);
    clip.frames.pop_back();
    reject();
    clip.frames.clear();
    reject();
    std::ifstream file(scratch.path, std::ios::binary);
    std::ostringstream saved;
    saved << file.rdbuf();
    require(saved.str() == original, "existing file damaged");
}
} // namespace

int main() try {
    for (auto species : {Species::human, Species::dinosaur, Species::crocodile,
                         Species::cheetah, Species::giraffe, Species::elephant})
        for (bool acting : {false, true})
            for (auto movement : {Movement::walk, Movement::jump, Movement::leap}) {
                PhysicsClip clip;
                const int cycles = movement == Movement::walk ? max_walk_cycles : 1;
                require(simulate({.species = species, .acting = acting},
                                {.assisted = false, .movement = movement, .muscleOnly = true},
                                clip, {}, 1, nullptr, cycles), "simulation failed");
                for (bool travel : {false, true}) check(clip, travel, encode(clip, travel));
            }
    invalid();
    std::cout << "72 GLB hierarchy, timing and transform round-trips and failure checks passed\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
