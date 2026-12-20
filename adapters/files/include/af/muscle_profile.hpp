#pragma once

#include <af/muscle.hpp>
#include <filesystem>
#include <iosfwd>
#include <string>

namespace af {
// Names are UTF-8 and travel with the route array. Loading an editor project
// imports only its muscle layer, never its drive, keys or playback settings.
struct MuscleProfile {
    MuscleRig rig{};
    std::array<std::string, max_muscles> names{};
};

[[nodiscard]] bool presetProfile(Species, MuscleProfile& out, bool anatomical = false) noexcept;
[[nodiscard]] bool loadProfile(const std::filesystem::path&, Species, MuscleProfile& out) noexcept;
[[nodiscard]] bool writeProfile(std::ostream&, const MuscleProfile&) noexcept;
[[nodiscard]] bool saveProfile(const std::filesystem::path&, const MuscleProfile&) noexcept;
} // namespace af
