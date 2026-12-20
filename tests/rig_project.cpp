#include <af/csv.hpp>
#include <af/glb.hpp>
#include <af/motion.hpp>
#include <af/project.hpp>

#include <chrono>
#include <cmath>
#include <iostream>
#include <memory>
#include <sstream>
#include <stdexcept>

namespace {
using namespace af;

void require(bool passed, const char* what) {
    if (!passed) throw std::runtime_error(what);
}

std::string encode(const Project& p) {
    std::ostringstream data;
    require(writeProject(data, p), "could not write custom project");
    return data.str();
}

Project makeExample(Species species) {
    RigDesign design;
    require(describeRig(species, design), "template unavailable");
    design.name = "Crested rig";
    design.bones[2].name = "Centre · chest";
    const auto extra = static_cast<int>(design.bones.size());
    design.bones.push_back({"Crest", 2, -1, {-.04, .01, .09}, .013, .1});
    Project p;
    p.controls = {.species = species, .design = std::make_shared<const RigDesign>(std::move(design))};
    p.physics = {.assisted = false, .muscleOnly = true};
    p.profile.rig.species = species;
    p.profile.rig.count = 1;
    p.profile.names[0] = "Crest extension";
    auto& m = p.profile.rig.muscles[0];
    m.origin = {2, .75};
    m.insertion = {extra, .6};
    m.capacity = .02;
    m.excitation = .2;
    m.onset = .1;
    m.release = .5;
    Pose pose;
    BodyModel body;
    require(sample(p.controls, pose) && compileBody(species, pose, 1, body) &&
            fitMuscle(body, pose, m), "unable to bind new branch");
    return p;
}

void checkProject(Species species) {
    Project p = makeExample(species);
    const auto extra = static_cast<int>(p.controls.design->bones.size() - 1);
    for (const auto movement : {Movement::walk, Movement::jump, Movement::leap}) {
        p.physics.movement = movement;
        p.keys.clear();
        if (movement == Movement::walk) p.keys = {{extra, 0, {}}, {extra, 55, {0, 4, 0}}};
        for (const bool prop : {false, true}) {
            p.controls.acting = prop;
            Project restored;
            const auto bytes = encode(p);
            require(decodeProject(bytes, restored) && encode(restored) == bytes, "round-trip changed rig");
            PhysicsClip clip;
            require(simulateProject(restored, clip), "simulation failed");
            restored = {}; // The clip must own all joint labels after the input project is gone.
            require(clip.frames.size() == 121 && clip.frames[40].muscles[0].tension > 0, "inactive pull");
            for (const auto& f : clip.frames) {
                const auto& pose = f.pose;
                require(pose.design && pose.design->name == "Crested rig" &&
                        pose.count == p.controls.design->bones.size() &&
                        pose.joints[extra].parent == 2 && pose.joints[extra].name == "Crest" &&
                        pose.joints[2].name == "Centre · chest" &&
                        (prop ? pose.prop.joint == p.controls.design->grip : pose.prop.kind == Prop::none),
                        "skeleton or grip changed");
            }
            std::ostringstream csv, glb(std::ios::binary);
            require(writePhysicsCsv(csv, clip) && csv.view().find(",Crest,2,") != std::string_view::npos,
                    "branch missing from CSV");
            require(writeGlb(glb, clip, true), "GLB export failed");
            require(glb.view().find("\"actionFigureRig\"") != std::string_view::npos, "GLB missing rig metadata");
            require(glb.view().find("Crested rig") != std::string_view::npos &&
                    glb.view().find("\"name\":\"Crest\"") != std::string_view::npos, "branch missing from GLB");
            clip.frames.back().pose.design.reset();
            std::ostringstream bad;
            require(!writeGlb(bad, clip, false) && bad.str().empty(), "mixed skeletons accepted");
        }
    }
}

void checkRejected() {
    auto p = makeExample(Species::human);
    const auto original = encode(p);
    const auto prior = p.controls.design;
    const auto invalid = [&](std::string_view old, std::string_view replacement) {
        auto data = original;
        const auto where = data.find(old);
        require(where != std::string::npos, "missing field in test");
        data.replace(where, old.size(), replacement);
        require(!decodeProject(data, p) && prior == p.controls.design && encode(p) == original,
                "invalid design changed previous project");
    };
    invalid("\"design\": {", "\"design\": null, \"other\": {");
    invalid("\"parent\": -1", "\"parent\": 0");
    invalid("\"source\": -1", "\"source\": 3.5");
    invalid("\"name\": \"Crest\"", "\"name\": \"Spine\"");
    invalid("\"joint\": 24", "\"joint\": 25");
    invalid("\"size\": 1.0", "\"size\": false");
    invalid("\"offset\": [", "\"offset\": [0,");
    invalid("\"grip\": ", "\"grip\": 999, \"other\": ");
    auto copy = *prior;
    copy.bones.back().parent = 999;
    p.controls.design = std::make_shared<const RigDesign>(copy);
    std::ostringstream buffer;
    require(!writeProject(buffer, p) && buffer.str().empty(), "invalid graph encoded");
}

struct File {
    std::filesystem::path path = std::filesystem::current_path() /
        ("custom-muscles-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) + ".json");
    ~File() {
        std::error_code error;
        std::filesystem::remove(path, error);
    }
};

void checkProfiles() {
    const auto p = makeExample(Species::human);
    const auto& design = p.controls.design;
    File temp;
    MuscleProfile loaded;
    require(saveProfile(temp.path, p.profile, design) &&
            loadProfile(temp.path, Species::human, loaded, design) &&
            loaded.names[0] == p.profile.names[0], "custom profile round-trip");
    auto mismatch = *design;
    mismatch.bones.back().name = "Different";
    require(!loadProfile(temp.path, Species::human, loaded) &&
            !loadProfile(temp.path, Species::human, loaded, std::make_shared<const RigDesign>(mismatch)) &&
            loaded.names[0] == p.profile.names[0], "mismatched profile rewired another skeleton");
    require(presetProfile(Species::human, loaded, false, design) && loaded.rig.count &&
            presetProfile(Species::human, loaded, true, design) && loaded.rig.count,
            "renamed bone broke preset fitting");
}
} // namespace

int main() try {
    checkRejected();
    checkProfiles();
    for (int i = 0; i < 6; ++i) {
        std::cout << "Custom rig " << i << '\n';
        checkProject(static_cast<Species>(i));
    }
    std::cout << "36 custom rig trials with fitted pulls and GLB export passed\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
