#pragma once

#include <af/muscle_profile.hpp>
#include <nlohmann/json.hpp>
#include <string_view>

namespace af::files {
using Json = nlohmann::json;
double number(const Json&);
Json decode(std::string_view);
Json read(const std::filesystem::path&);
bool validProfile(const MuscleProfile&);
bool readProfile(const Json&, Species, MuscleProfile&);
Json routes(const MuscleProfile&);
bool publish(const std::filesystem::path&, std::string_view bytes);
} // namespace af::files
