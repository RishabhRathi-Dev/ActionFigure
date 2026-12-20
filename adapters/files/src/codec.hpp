#pragma once

#include <af/muscle_profile.hpp>
#include <nlohmann/json.hpp>

namespace af::files {
using Json = nlohmann::json;
double number(const Json&);
Json read(const std::filesystem::path&);
bool validProfile(const MuscleProfile&);
bool readProfile(const Json&, Species, MuscleProfile&);
Json routes(const MuscleProfile&);
bool publish(const std::filesystem::path&, std::string_view bytes);
} // namespace af::files
