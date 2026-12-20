#include <af/muscle_profile.hpp>
#include <af/preview.hpp>
#include <chrono>
#include <fstream>
#include <iostream>
#include <sstream>
#include <stdexcept>

namespace {
using namespace af;
void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

std::string encode(const MuscleProfile& p) {
    std::ostringstream sink;
    require(writeProfile(sink, p), "serialization");
    return sink.str();
}

void interchange(const std::filesystem::path& path, Species species) {
    MuscleProfile draft;
    require(presetProfile(species, draft), "presets");
    draft.names[0] = "Left \"pull\" · 力 🐘";
    auto& m = draft.rig.muscles[0];
    m.excitation = .35;
    m.onset = .1;
    m.release = .4;
    require(saveProfile(path, draft), "write");
    const auto expected = encode(draft);
    MuscleProfile imported;
    require(loadProfile(path, species, imported) && expected == encode(imported), "round trip");
    draft.rig.muscles[0].capacity = -1;
    require(!saveProfile(path, draft) && loadProfile(path, species, imported) &&
            expected == encode(imported), "bad replacement clobbered original");
    const auto wrong = species == Species::human ? Species::elephant : Species::human;
    require(!loadProfile(path, wrong, imported) && expected == encode(imported), "rig mismatch");
    for (bool acting : {false, true}) {
        const Controls c{.species = species, .acting = acting};
        const PhysicsSettings settings{.assisted = false, .muscleOnly = true};
        PhysicsClip baseline, trial;
        require(simulate(c, settings, baseline) &&
                simulate(c, settings, trial, {}, 1, &imported.rig), "profile preview");
        const auto& middle = trial.frames.at(36);
        require(middle.muscles[0].tension > 0 && !middle.motorWork && !middle.assistForce, "no pull");
        const auto joint = static_cast<std::size_t>(m.insertion.joint);
        require(length(middle.pose.joints.at(joint).position -
                       baseline.frames.at(36).pose.joints.at(joint).position) > 1e-10, "inert profile");
    }
}

void corrupt(const std::filesystem::path& path) {
    MuscleProfile p;
    require(presetProfile(Species::human, p), "default");
    const auto original = encode(p);
    auto replace = [&](const std::string& text) {
        std::ofstream file(path, std::ios::binary);
        file << text;
        require(file.good(), "fixture");
    };
    replace("{\"take\":" + original + "}");
    require(loadProfile(path, Species::human, p) && encode(p) == original, "wrapped take");
    const auto bad = [&](const std::string& text) {
        replace(text);
        require(!loadProfile(path, Species::human, p) && encode(p) == original, "unsafe load");
    };
    auto collapsed = original;
    auto setFraction = [&](const std::string& anchor, const std::string& value) {
        const auto start = collapsed.find("\"fraction\":", collapsed.find(anchor)) + 11;
        collapsed.replace(start, collapsed.find(',', start) - start, value);
    };
    setFraction("\"origin\"", "1");
    setFraction("\"insertion\"", "1e-8");
    bad(collapsed);
    bad(original.substr(0, original.size()-3));
    bad(original + '\0' + "garbage");
    bad(original + std::string(1048576, ' '));
    bad("{\"species\":0," + original.substr(1));
    bad("{\"junk\":" + std::string(5000, '[') + "0" + std::string(5000, ']') + "," + original.substr(1));
    for (const char* value : {"true", "1e99", "2.5", "null", "\"4\"", "0", "-2"}) {
        auto broken = original;
        const auto start = broken.find("\"joint\":", broken.find("\"origin\"")) + 8;
        broken.replace(start, broken.find('}', start) - start, value);
        bad(broken);
    }
}

void diagnostics() {
    PhysicsSettings settings{.assisted = false, .muscleOnly = true, .capacity = .45};
    PhysicsClip trial;
    require(simulate({.acting = true}, settings, trial), "limited walk");
    const auto& last = trial.frames.back();
    require(last.limitTick > 0 && last.limit.missed > 0 && last.limit.point > 0, "missed limit");
    for (std::size_t i = 0; i < trial.frames.size(); ++i) {
        const auto& f = trial.frames[i];
        const bool hit = i * trial.ticks / steps >= static_cast<std::size_t>(last.limitTick);
        require(f.limitTick == (hit ? last.limitTick : 0) &&
                (!hit || (f.limit.missed == last.limit.missed && f.limitPads == last.limitPads)),
                "inconsistent limit history");
        double tension{}, activation{};
        for (std::size_t j = 0; j < max_points; ++j) {
            for (int k = 0; k < 6; ++k) {
                tension = std::max(tension, f.tension[j][k]);
                activation = std::max(activation, f.activation[j][k]);
            }
        }
        require(tension == f.peakTension && activation == f.peakActivation, "channel peaks");
    }
}
} // namespace

int main() try {
    const auto id = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto path = std::filesystem::path("muscles-" + std::to_string(id) + ".af.json");
    for (int i = 0; i < 6; ++i) interchange(path, static_cast<Species>(i));
    corrupt(path);
    std::filesystem::remove(path);
    diagnostics();
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
