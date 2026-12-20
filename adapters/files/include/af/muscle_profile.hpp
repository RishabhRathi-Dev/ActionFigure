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

[[nodiscard]] bool presetProfile(Species, MuscleProfile& out, bool anatomical = false,
                                 const RigPtr& design = {}) noexcept;
// For authoring tools. Anatomy output includes editable estimates alongside
// the ordinary, self-contained profile. Imported files use the saved forces.
[[nodiscard]] bool writePresets(std::ostream&, Species, bool anatomical, const RigPtr& design = {}) noexcept;
[[nodiscard]] bool loadProfile(const std::filesystem::path&, Species, MuscleProfile& out,
                               const RigPtr& design = {}) noexcept;
[[nodiscard]] bool writeProfile(std::ostream&, const MuscleProfile&, const RigPtr& design = {}) noexcept;
[[nodiscard]] bool saveProfile(const std::filesystem::path&, const MuscleProfile&, const RigPtr& design = {}) noexcept;
} // namespace af
