#pragma once

#include <af/preview.hpp>
#include <iosfwd>

namespace af {
[[nodiscard]] bool writePhysicsCsv(std::ostream& output, const PhysicsClip& clip);
// The root has no incoming actuator. Point pose.count is the optional prop grip.
[[nodiscard]] bool writeDriveCsv(std::ostream& output, const PhysicsClip& clip, std::size_t point);
} // namespace af
