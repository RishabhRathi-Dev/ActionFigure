#pragma once

#include <af/muscle_profile.hpp>
#include <nlohmann/json.hpp>
#include <string_view>

namespace af::files {
using Json = nlohmann::json;
double number(const Json&);
Json decode(std::string_view);
Json read(const std::filesystem::path&);
RigPtr readDesign(const Json&, Species);
Json encodeDesign(const RigDesign&);
bool validProfile(const MuscleProfile&, const RigPtr&);
bool readProfile(const Json&, Species, MuscleProfile&, const RigPtr&);
Json routes(const MuscleProfile&);
bool publish(const std::filesystem::path&, std::string_view bytes);
} // namespace af::files
