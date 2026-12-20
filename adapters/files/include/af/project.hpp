#pragma once

#include <af/muscle_profile.hpp>
#include <af/preview.hpp>
#include <string_view>

namespace af {
// The editable physical layer of a Studio v1 take. Input owns all route names,
// controls and pose keys. World impulse and launch state are derived at run time.
struct Project {
    Controls controls{};
    PhysicsSettings physics{};
    MuscleProfile profile{};
    std::vector<Key> keys;
    double speed{1};
    double kick{}; // lateral change in velocity in m/s at one quarter of the run
    int cycles{1};
    bool travel{true};
    bool reviewed{}; // Studio revision history stays in the original document
};

// Both readers validate the full UTF-8 document (at most 1 MiB) before
// replacing out. The returned project owns its keys and route names.
[[nodiscard]] bool decodeProject(std::string_view text, Project& out) noexcept;
[[nodiscard]] bool loadProject(const std::filesystem::path&, Project& out) noexcept;
[[nodiscard]] bool writeProject(std::ostream&, const Project&) noexcept;
[[nodiscard]] bool saveProject(const std::filesystem::path&, const Project&) noexcept;
[[nodiscard]] bool simulateProject(const Project&, PhysicsClip& out) noexcept;
} // namespace af
