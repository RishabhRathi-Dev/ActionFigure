#pragma once

#include <af/project.hpp>
#include <nlohmann/json.hpp>
#include <string_view>

namespace af::files {
using Json = nlohmann::json;
struct JsonLimits {
    std::size_t bytes{1048576};
    std::size_t events{65536};
};
double number(const Json&);
Json decode(std::string_view, JsonLimits = {});
Json read(const std::filesystem::path&, JsonLimits = {});
bool readProject(const Json&, Project&);
bool prepareProject(const Project&, PhysicsSettings&);
RigPtr readDesign(const Json&, Species);
Json encodeDesign(const RigDesign&);
bool validProfile(const MuscleProfile&, const RigPtr&);
bool readProfile(const Json&, Species, MuscleProfile&, const RigPtr&);
Json routes(const MuscleProfile&);
bool publish(const std::filesystem::path&, std::string_view bytes);
} // namespace af::files
