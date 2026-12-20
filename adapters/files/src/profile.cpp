#include <af/muscle_profile.hpp>
#include <af/take.hpp>
#include <af/anatomy.hpp>
#include "codec.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <memory>
#include <set>
#include <sstream>
#include <stdexcept>
#include <vector>

namespace af {
namespace files {

bool reference(Species species, const RigPtr& design, Pose& pose, BodyModel& body) {
    Take take;
    return take.replace({.species = species, .design = design}, {}) && take.evaluate(0, pose) &&
           compileBody(species, pose, 1, body);
}

// JSON validates UTF-8. Mirror Studio's 64 UTF-16 unit limit, including pairs.
bool validName(const std::string& name) {
    if (name.empty() || name.size() > 192) return false;
    int units = 0;
    bool visible = false;
    for (unsigned char c : name) {
        if (c < 32 || c == 127) return false;
        if ((c & 0xc0) != 0x80) units += c >= 0xf0 ? 2 : 1;
        visible |= c != ' ';
    }
    return visible && units <= 64;
}

bool validProfile(const MuscleProfile& p, const RigPtr& design) {
    Pose pose;
    BodyModel body;
    if (!reference(p.rig.species, design, pose, body) || !validMuscleProfile(body, pose, p.rig)) return false;
    return std::all_of(p.names.begin(), p.names.begin() + p.rig.count, validName);
}

double number(const Json& value) {
    if (!value.is_number()) throw std::invalid_argument("Expected number");
    return value.get<double>();
}

MuscleAnchor anchor(const Json& value) {
    const double joint = number(value.at("joint"));
    if (!(joint >= -1 && joint < max_joints && std::trunc(joint) == joint))
        throw std::invalid_argument("Invalid joint");
    return {static_cast<int>(joint), number(value.at("fraction"))};
}

Json decode(std::string_view text, JsonLimits limits) {
    if (text.empty() || text.size() > limits.bytes || text.find('\0') != text.npos) return {};
    std::vector<std::set<std::string>> fields;
    std::size_t events = 0;
    return Json::parse(text, [&](int depth, Json::parse_event_t event, Json& parsed) {
        using Event = Json::parse_event_t;
        if (depth > 32 || ++events > limits.events) throw std::invalid_argument("Document too complex");
        if (event == Event::object_start) fields.emplace_back();
        if (event == Event::object_end) fields.pop_back();
        if (event == Event::key && !fields.back().insert(parsed.get<std::string>()).second)
            throw std::invalid_argument("Duplicate field");
        return true;
    });
}

Json encode(MuscleAnchor site) {
    return {{"joint", site.joint}, {"fraction", site.fraction}};
}
} // namespace files

namespace {
using namespace files;
bool makePreset(Species species, MuscleProfile& out, AnatomicalProfile* preset, const RigPtr& design) {
    Pose pose;
    BodyModel body;
    MuscleProfile p;
    if (!reference(species, design, pose, body)) return false;
    if (preset) {
        if (!anatomicalMuscles(species, pose, *preset)) return false;
        p.rig = preset->rig;
        for (std::size_t i = 0; i < p.rig.count; ++i) p.names[i] = preset->names[i];
    } else {
        if (!defaultMuscles(body, pose, p.rig)) return false;
        for (std::size_t i = 0; i < p.rig.count; ++i)
            p.names[i] = design ? muscleName(p.rig.muscles[i], pose, species) : muscleName(i);
    }
    out = std::move(p);
    return true;
}
} // namespace

bool presetProfile(Species species, MuscleProfile& out, bool anatomical, const RigPtr& design) noexcept try {
    AnatomicalProfile preset;
    return makePreset(species, out, anatomical ? &preset : nullptr, design);
} catch (...) { return false; }

files::Json files::read(const std::filesystem::path& path, JsonLimits limits) {
    std::ifstream input(path, std::ios::binary | std::ios::ate);
    const auto size = input.tellg();
    if (size <= 0 || size > static_cast<std::streamoff>(limits.bytes)) return {};
    std::string text(static_cast<std::size_t>(size), '\0');
    if (!input.seekg(0).read(text.data(), static_cast<std::streamsize>(size)) ||
        input.peek() != std::char_traits<char>::eof() || input.bad()) return {};
    return decode(text, limits);
}

bool loadProfile(const std::filesystem::path& path, Species species, MuscleProfile& out,
                 const RigPtr& design) noexcept try {
    const auto root = files::read(path);
    const auto& take = root.contains("take") ? root.at("take") : root;
    const auto source = files::readDesign(take, species);
    // Attachments use dense indices. Matching species alone cannot guarantee
    // that a custom bone still exists or has the intended parent.
    if (bool(source) != bool(design)) return false;
    if (source) {
        if (source->bones.size() != design->bones.size()) return false;
        for (std::size_t i = 0; i < source->bones.size(); ++i) {
            const auto& a = source->bones[i];
            const auto& b = design->bones[i];
            if (a.name != b.name || a.parent != b.parent || a.source != b.source) return false;
        }
    }
    return files::readProfile(take, species, out, design);
} catch (...) { return false; }

bool files::readProfile(const Json& take, Species species, MuscleProfile& out, const RigPtr& design) {
    const auto& rows = take.at("muscles");
    if (number(take.at("version")) != 1 || number(take.at("species")) != static_cast<int>(species) ||
        !rows.is_array() || rows.size() > max_muscles) return false;
    MuscleProfile p;
    p.rig.species = species;
    for (const auto& row : rows) {
        const auto i = p.rig.count++;
        p.names[i] = row.at("name").get<std::string>();
        auto& m = p.rig.muscles[i];
        m.origin = anchor(row.at("origin"));
        m.insertion = anchor(row.at("insertion"));
        m.guide = anchor(row.at("guide"));
        m.capacity = number(row.at("capacity"));
        m.excitation = number(row.at("excitation"));
        m.restLength = number(row.at("restLength"));
        m.stiffness = number(row.at("stiffness"));
        m.damping = number(row.at("damping"));
        m.activationTime = number(row.at("activationTime"));
        if (row.contains("onset")) m.onset = number(row.at("onset"));
        if (row.contains("release")) m.release = number(row.at("release"));
    }
    if (!validProfile(p, design)) return false;
    out = std::move(p);
    return true;
}

files::Json files::routes(const MuscleProfile& p) {
    auto rows = Json::array();
    for (std::size_t i = 0; i < p.rig.count; ++i) {
        const auto& m = p.rig.muscles[i];
        rows.push_back({{"name", p.names[i]}, {"origin", encode(m.origin)},
                        {"insertion", encode(m.insertion)}, {"guide", encode(m.guide)},
                        {"capacity", m.capacity}, {"excitation", m.excitation},
                        {"restLength", m.restLength}, {"stiffness", m.stiffness},
                        {"damping", m.damping}, {"activationTime", m.activationTime},
                        {"onset", m.onset}, {"release", m.release}});
    }
    return rows;
}

namespace {
bool write(std::ostream& output, const MuscleProfile& p, const AnatomicalProfile* estimates,
           const RigPtr& design) {
    if (!validProfile(p, design)) return false;
    Json take{{"version", 1}, {"species", static_cast<int>(p.rig.species)},
                    {"stride", 1}, {"lift", 1}, {"action", 1}, {"speed", 1},
                    {"acting", false}, {"travel", true}, {"keys", Json::array()},
                    {"muscles", routes(p)}};
    if (design) take["design"] = encodeDesign(*design);
    if (estimates) {
        auto parameters = Json::array();
        for (std::size_t i = 0; i < p.rig.count; ++i) {
            const auto& a = estimates->inputs[i];
            parameters.push_back({{"massKg", a.massKg}, {"fibreM", a.fibreM},
                                  {"pennationDeg", a.pennationDeg}, {"stressPa", a.stressPa}});
        }
        take["architecture"] = std::move(parameters);
    }
    return static_cast<bool>(output << take.dump(2) << '\n');
}
} // namespace

bool writeProfile(std::ostream& output, const MuscleProfile& p, const RigPtr& design) noexcept try {
    return write(output, p, nullptr, design);
} catch (...) { return false; }

bool writePresets(std::ostream& output, Species species, bool anatomical, const RigPtr& design) noexcept try {
    MuscleProfile p;
    AnatomicalProfile preset;
    auto* inputs = anatomical ? &preset : nullptr;
    return makePreset(species, p, inputs, design) && write(output, p, inputs, design);
} catch (...) { return false; }

bool saveProfile(const std::filesystem::path& path, const MuscleProfile& p, const RigPtr& design) noexcept try {
    std::ostringstream buffer;
    return writeProfile(buffer, p, design) && files::publish(path, buffer.view());
} catch (...) { return false; }

bool files::publish(const std::filesystem::path& path, std::string_view bytes) {
    if (path.empty() || bytes.empty() || bytes.size() > JsonLimits{}.bytes) return false;
    auto temp = path;
    temp += "." + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) + ".part";
    // Exclusive creation keeps a collision from truncating an unrelated file.
#ifdef _WIN32
    std::FILE* handle{};
    if (_wfopen_s(&handle, temp.c_str(), L"wbx")) return false;
#else
    auto* handle = std::fopen(temp.c_str(), "wbx");
#endif
    std::unique_ptr<std::FILE, decltype(&std::fclose)> file(handle, std::fclose);
    if (!file) return false;
    const auto written = std::fwrite(bytes.data(), 1, bytes.size(), file.get());
    std::error_code error;
    if (std::fclose(file.release()) == 0 && written == bytes.size()) {
        std::filesystem::rename(temp, path, error);
        if (!error) return true;
    }
    std::filesystem::remove(temp, error);
    return false;
}
} // namespace af
