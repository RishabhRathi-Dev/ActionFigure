#pragma once

#include <af/preview.hpp>
#include <iosfwd>

namespace af {
[[nodiscard]] bool writePhysicsCsv(std::ostream& output, const PhysicsClip& clip);
} // namespace af
