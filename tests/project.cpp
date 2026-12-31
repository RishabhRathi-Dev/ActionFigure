#include <af/project.hpp>
#include <chrono>
#include <fstream>
#include <iostream>
#include <limits>
#include <sstream>
#include <stdexcept>

namespace {
using namespace af;
namespace fs = std::filesystem;

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

struct Scratch {
    fs::path path = fs::current_path() / ("ActionFigure-project-" +
         std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
    Scratch() {
        path += u8"-力.af.json";
        require(!fs::exists(path), "scratch collision");
    }
    ~Scratch() {
        std::error_code ec;
        fs::remove(path, ec);
    }
    Scratch(const Scratch&) = delete;
    Scratch& operator=(const Scratch&) = delete;
};

std::string encode(const Project& p) {
    std::ostringstream buffer;
    require(writeProject(buffer, p), "project encoding failed");
    return buffer.str();
}

void roundtrip(const fs::path& path, Species species, bool acting, Movement movement) {
    Project p;
    p.controls = {.species = species, .acting = acting};
    p.physics = {.loadScale = 1.05, .assisted = false, .movement = movement, .muscleOnly = true};
    p.physics.condition = {5, 4, .95, 1.95};
    p.travel = !acting;
    p.kick = .005;
    require(presetProfile(species, p.profile, true), "missing anatomy");
    if (movement == Movement::walk) {
        p.speed = .9;
        p.physics.gravity = 9.75;
        p.cycles = 2;
        Take original;
        Pose pose;
        require(original.replace(p.controls, {}) && original.evaluate(0, pose), "bind");
        int head = -1;
        for (std::size_t i = 0; i < pose.count; ++i)
            if (pose.joints[i].name == "Head") head = static_cast<int>(i);
        require(head > 0, "head");
        p.keys = {{head, 40, {0, 1., 0}}, {head, 75, {-.25, .25, .5}}};
    }
    const auto saved = encode(p);
    require(saveProject(path, p), "save failed");
    Project loaded;
    require(loadProject(path, loaded) && encode(loaded) == saved, "changed project");
    const auto framed = "prefix" + saved + "suffix";
    require(decodeProject(std::string_view(framed).substr(6, saved.size()), loaded) &&
            encode(loaded) == saved && !loaded.reviewed, "in-memory project changed");
    PhysicsClip replay, expected;
    require(simulateProject(loaded, replay), "replay failed");
    if (movement == Movement::walk) {
        auto torso = loaded;
        torso.keys = {{1, 40, {0, .04, 0}}, {1, 75, {-.01, .01, .02}}};
        PhysicsClip anchored;
        require(simulateProject(torso, anchored), "keyed walk lost stance");
        for (std::size_t i = 1; i < anchored.frames.size(); ++i) {
            const auto& frame = anchored.frames[i];
            require(frame.assistForce == 0 && frame.motorWork == 0 && frame.maxStretch < 1.1e-9,
                    "keyed walk added guidance or stretch");
            require(frame.contacts > 0, "lost support");
            for (std::size_t j = 0; j < frame.pose.count; ++j)
                require(frame.pose.joints[j].position.z >= -1e-8, "keyed walk below floor");
        }
        const auto* previous = anchored.frames.data();
        torso.keys = {{4, 0, {0, 1, 0}}};
        require(!simulateProject(torso, anchored) && anchored.frames.data() == previous,
                "unsupported leg edit changed accepted take");
    }
    auto s = p.physics;
    s.push.y = p.kick * replay.mass;
    require(simulate(p.controls, s, expected, p.keys, p.speed, &p.profile.rig, p.cycles), "reference failed");
    require(replay.frames.size() == expected.frames.size() && replay.ticks == expected.ticks &&
            replay.duration == expected.duration && replay.travel == expected.travel, "time or travel changed");
    for (std::size_t i = 0; i < expected.frames.size(); ++i) {
        const auto& a = replay.frames[i];
        const auto& b = expected.frames[i];
        require(a.activation == b.activation && a.tension == b.tension && a.contacts == b.contacts &&
                length(a.com - b.com) == 0 && a.limitTick == b.limitTick && a.pose.count == b.pose.count &&
                a.assistForce == 0 && a.motorWork == 0, "physical history changed");
        for (std::size_t j = 0; j < b.pose.count; ++j)
            require(length(a.pose.joints[j].position - b.pose.joints[j].position) == 0, "lost pose");
        if (acting) require(length(a.pose.prop.axis - b.pose.prop.axis) == 0, "lost grip");
    }
}

void offsets() {
    const std::string start = R"({"version":1,"species":0,"stride":1,"lift":1,"action":1,)"
                              R"("speed":1,"acting":false,"travel":true,"keys":[)"
                              R"({"joint":0,"step":0,"degrees":[0,1,0],"offset":)";
    const std::string end = R"(},{"joint":6,"step":10,"degrees":[0,0,0],"offset":[0,0,0]},)"
                            R"({"joint":6,"step":20,"degrees":[0,0,0],"offset":[0,0.04,0]},)"
                            R"({"joint":1,"step":20,"degrees":[0,1,0]}]})";
    Project p;
    require(decodeProject(start + "[0.002,-0.01,0.005]" + end, p), "read Studio translations");
    require(p.keys.size() == 4 && p.keys[0].offset &&
            length(*p.keys[0].offset - Vec3{.002, -.005, -.01}) == 0 &&
            p.keys[1].offset && length(*p.keys[1].offset) == 0 &&
            p.keys[2].offset && p.keys[2].offset->z == .04 && !p.keys[3].offset,
            "changed key axes, units or IK membership");
    const auto saved = encode(p);
    Project copy;
    require(decodeProject(saved, copy) && encode(copy) == saved &&
            copy.keys[1].offset && !copy.keys[3].offset, "offset round trip");
    for (auto invalid : {"null", "{}", "[1,0]", "[1,0,0,0]", "[true,0,0]", "[0,0,-3]"})
        require(!decodeProject(start + invalid + end, copy) && encode(copy) == saved,
                "bad offset accepted or replaced project");
}

void invalid(const fs::path& path) {
    Project p;
    p.controls.acting = true;
    p.keys = {{1, 3, {1, 0, 0}}};
    require(saveProject(path, p), "initial save");
    const auto original = encode(p);
    Project loaded;
    require(decodeProject("{\"review\":{}," + original.substr(1), loaded) &&
            loaded.reviewed, "lost review marker");
    require(loadProject(path, loaded), "initial read");
    PhysicsClip clip;
    require(simulateProject(loaded, clip), "initial trial");
    const auto* storage = clip.frames.data();
    const auto bad = [&](auto& field, auto value) {
        const auto saved = field;
        field = value;
        require(!saveProject(path, p) && loadProject(path, loaded) && encode(loaded) == original,
                "invalid save replaced existing file");
        require(!simulateProject(p, clip) && storage == clip.frames.data(), "failed replay replaced clip");
        field = saved;
    };
    bad(p.speed, 0.);
    bad(p.cycles, 2);
    bad(p.physics.movement, Movement::leap);
    bad(p.physics.push.x, 1.);
    bad(p.profile.rig.species, Species::giraffe);
    bad(p.physics.gravity, std::numeric_limits<double>::quiet_NaN());
    bad(p.keys[0].step, steps);
    bad(p.kick, -.301);
    bad(p.keys, std::vector<Key>{p.keys[0], p.keys[0]});
    for (const auto& corrupt : {std::string("{}"), original + "tail", original + char(0),
                               "{\"speed\":1," + original.substr(1), original + std::string(1048576, ' '),
                               original + std::string(1, '\0') + original,
                               std::string(60, '[') + original + std::string(60, ']')}) {
        require(!decodeProject(corrupt, loaded) && encode(loaded) == original,
                "bad in-memory project accepted or replaced previous project");
        std::ofstream file(path, std::ios::binary | std::ios::trunc);
        file << corrupt;
        file.close();
        require(file.good() && !loadProject(path, loaded) && encode(loaded) == original, "bad project accepted");
    }
}
} // namespace

int main() try {
    Scratch scratch;
    for (auto species : {Species::human, Species::dinosaur, Species::crocodile,
                         Species::cheetah, Species::giraffe, Species::elephant})
        for (bool acting : {false, true})
            for (auto movement : {Movement::walk, Movement::jump, Movement::leap})
                roundtrip(scratch.path, species, acting, movement);
    invalid(scratch.path);
    offsets();
    std::cout << "36 calibrated project round-trips and failure checks passed\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
