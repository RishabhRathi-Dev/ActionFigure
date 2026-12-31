#include <af/project.hpp>
#include "codec.hpp"

#include <cmath>
#include <sstream>
#include <stdexcept>
#include <utility>

namespace af {
namespace {
using files::Json;
using files::number;

// Validate the floating-point value before narrowing, including when the
// producer used a whole JSON number with a decimal or exponent.
int index(const Json& value, int low, int high) {
    const auto n = number(value);
    if (!(n >= low && n <= high && n == std::trunc(n))) throw std::invalid_argument("Invalid index");
    return static_cast<int>(n);
}

bool readPhysics(const Json& data, Project& p) {
    auto& s = p.physics;
    s.movement = static_cast<Movement>(index(data.at("movement"), 0, 2));
    s.assisted = data.at("assisted").get<bool>();
    s.muscleOnly = data.value("muscleOnly", false);
    s.loadScale = number(data.at("load"));
    s.friction = number(data.at("friction"));
    s.strength = number(data.at("strength"));
    p.kick = number(data.at("kick"));
    if (data.contains("gravity")) s.gravity = number(data.at("gravity"));
    if (data.contains("capacity")) s.capacity = number(data.at("capacity"));
    if (data.contains("cycles")) p.cycles = index(data.at("cycles"), 1, max_walk_cycles);
    if (data.contains("condition")) {
        if (!s.muscleOnly) return false;
        const auto& local = data.at("condition");
        s.condition = {static_cast<std::size_t>(index(local.at("point"), 0, static_cast<int>(max_joints))),
                       index(local.at("channel"), -1, 5), number(local.at("scale")),
                       number(local.at("responseMs"))};
    }
    return valid(s);
}

} // namespace

bool files::prepareProject(const Project& p, PhysicsSettings& settings) {
    const auto& s = p.physics;
    const bool walk = s.movement == Movement::walk;
    if (!valid(s) || p.controls.phase != 0 || s.launch || s.push.x != 0 || s.push.y != 0 || s.push.z != 0 ||
        p.cycles < 1 || p.cycles > max_walk_cycles || (p.cycles > 1 && !(walk && s.muscleOnly)) ||
        !(p.speed >= .25 && p.speed <= 2 && p.kick >= -.3 && p.kick <= .3) ||
        (!walk && (!p.keys.empty() || p.speed != 1 || s.gravity != 9.81)) ||
        p.controls.species != p.profile.rig.species || !files::validProfile(p.profile, p.controls.design)) return false;
    Take authored;
    Pose first;
    if (!authored.replace(p.controls, p.keys) || !authored.evaluate(0, first) ||
        s.condition.point >= first.count + p.controls.acting) return false;
    settings = s;
    if (p.kick != 0) {
        BodyModel model;
        if (!compileBody(p.controls.species, first, s.loadScale, model)) return false;
        settings.push.y = model.totalMass * p.kick;
    }
    return true;
}

bool files::readProject(const Json& data, Project& out) {
    if (!data.is_object() || number(data.at("version")) != 1) return false;
    Project candidate;
    auto& c = candidate.controls;
    c.species = static_cast<Species>(index(data.at("species"), 0, static_cast<int>(Species::elephant)));
    c.design = files::readDesign(data, c.species);
    c.acting = data.at("acting").get<bool>();
    c.stride = number(data.at("stride"));
    c.lift = number(data.at("lift"));
    c.action = number(data.at("action"));
    candidate.speed = number(data.at("speed"));
    candidate.travel = data.at("travel").get<bool>();
    candidate.reviewed = data.contains("review");
    const auto& keys = data.at("keys");
    if (!keys.is_array() || keys.size() > max_keys) return false;
    candidate.keys.reserve(keys.size());
    for (const auto& k : keys) {
        const auto& a = k.at("degrees");
        if (!a.is_array() || a.size() != 3) return false;
        Key key{index(k.at("joint"), 0, static_cast<int>(max_joints) - 1),
                index(k.at("step"), 0, steps - 1),
                {number(a[0]), number(a[1]), number(a[2])}};
        if (k.contains("offset")) {
            // Studio stores key translations in its Y-up viewport axes.
            // The native evaluator uses forward, left, up.
            const auto& v = k.at("offset");
            if (!v.is_array() || v.size() != 3) return false;
            key.offset = Vec3{number(v[0]), -number(v[2]), number(v[1])};
        }
        candidate.keys.push_back(key);
    }
    if (data.contains("physics") && !readPhysics(data.at("physics"), candidate)) return false;
    candidate.profile.rig.species = c.species;
    if (data.contains("muscles") && !files::readProfile(data, c.species, candidate.profile, c.design)) return false;
    PhysicsSettings settings;
    if (!prepareProject(candidate, settings)) return false;
    out = std::move(candidate);
    return true;
}

// Read the entire graph before publishing the shared, immutable design.
// Reject explicit null and incomplete designs instead of reverting to a template.
RigPtr files::readDesign(const Json& data, Species species) {
    if (!data.contains("design")) return {};
    const auto& obj = data.at("design");
    const auto& rows = obj.at("bones");
    if (!rows.is_array() || rows.empty() || rows.size() > max_joints)
        throw std::invalid_argument("Invalid bone count");
    const auto last = static_cast<int>(rows.size()) - 1;
    RigDesign design;
    design.name = obj.at("name").get<std::string>();
    design.size = number(obj.at("size"));
    design.grip = index(obj.at("grip"), 0, last);
    design.bones.reserve(rows.size());
    for (const auto& row : rows) {
        const auto& v = row.at("offset");
        if (!v.is_array() || v.size() != 3) throw std::invalid_argument("Invalid offset");
        RigBone b;
        b.name = row.at("name").get<std::string>();
        b.parent = index(row.at("parent"), -1, last);
        b.source = index(row.at("source"), -1, static_cast<int>(max_joints) - 1);
        b.offset = {number(v[0]), number(v[1]), number(v[2])};
        b.radius = number(row.at("radius"));
        b.mass = number(row.at("mass"));
        b.scale = number(row.at("scale"));
        design.bones.push_back(std::move(b));
    }
    if (!validRig(species, design)) throw std::invalid_argument("Incompatible rig");
    return std::make_shared<const RigDesign>(std::move(design));
}

files::Json files::encodeDesign(const RigDesign& design) {
    auto rows = Json::array();
    for (const auto& b : design.bones) {
        rows.push_back({{"name", b.name}, {"parent", b.parent}, {"source", b.source},
                        {"offset", {b.offset.x, b.offset.y, b.offset.z}},
                        {"radius", b.radius}, {"mass", b.mass}, {"scale", b.scale}});
    }
    return {{"name", design.name}, {"size", design.size}, {"grip", design.grip}, {"bones", std::move(rows)}};
}

bool decodeProject(std::string_view text, Project& out) noexcept try {
    return files::readProject(files::decode(text), out);
} catch (...) { return false; }

bool loadProject(const std::filesystem::path& path, Project& out) noexcept try {
    return files::readProject(files::read(path), out);
} catch (...) { return false; }

bool writeProject(std::ostream& output, const Project& p) noexcept try {
    PhysicsSettings checked;
    if (!output || !files::prepareProject(p, checked)) return false;
    const auto& c = p.controls;
    const auto& s = p.physics;
    Json physics{{"movement", static_cast<int>(s.movement)}, {"friction", s.friction}, {"load", s.loadScale},
                 {"strength", s.strength}, {"gravity", s.gravity}, {"assisted", s.assisted}, {"kick", p.kick},
                 {"muscleOnly", s.muscleOnly}, {"capacity", s.capacity}};
    if (p.cycles > 1) physics["cycles"] = p.cycles;
    const auto& local = s.condition;
    if (local.point || local.responseMs != 2) {
        physics["condition"] = {{"point", local.point}, {"channel", local.channel},
                                {"scale", local.scale}, {"responseMs", local.responseMs}};
    }
    Json keys = Json::array();
    for (const auto& key : p.keys) {
        const auto& a = key.degrees;
        Json row{{"joint", key.joint}, {"step", key.step}, {"degrees", {a.x, a.y, a.z}}};
        if (key.offset) {
            const auto v = *key.offset;
            row["offset"] = {v.x, v.z, -v.y};
        }
        keys.push_back(std::move(row));
    }
    Json data{{"version", 1}, {"species", static_cast<int>(c.species)}, {"acting", c.acting},
                    {"stride", c.stride}, {"lift", c.lift}, {"action", c.action}, {"speed", p.speed},
                    {"travel", p.travel}, {"keys", std::move(keys)}, {"muscles", files::routes(p.profile)},
                    {"preview", "physics"}, {"physics", std::move(physics)}};
    if (c.design) data["design"] = files::encodeDesign(*c.design);
    return static_cast<bool>(output << data.dump(2) << '\n');
} catch (...) { return false; }

bool saveProject(const std::filesystem::path& path, const Project& p) noexcept try {
    std::ostringstream buffer;
    return writeProject(buffer, p) && files::publish(path, buffer.view());
} catch (...) { return false; }

bool simulateProject(const Project& p, PhysicsClip& out) noexcept try {
    PhysicsSettings settings;
    if (!files::prepareProject(p, settings)) return false;
    const auto* muscles = p.profile.rig.count ? &p.profile.rig : nullptr;
    return simulate(p.controls, settings, out, p.keys, p.speed, muscles, p.cycles);
} catch (...) { return false; }
} // namespace af
