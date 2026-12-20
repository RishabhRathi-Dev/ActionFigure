#pragma once

#include <af/preview.hpp>
#include <filesystem>
#include <iosfwd>

namespace af {
// Encode the accepted samples in Studio's animation-only GLB 2.0 subset.
// A false travel flag removes planned root travel but keeps physical drift.
// The stream must be binary. Validation completes before the first byte is
// written. Use saveGlb to replace a file only after successful encoding.
[[nodiscard]] bool writeGlb(std::ostream&, const PhysicsClip&, bool travel) noexcept;
[[nodiscard]] bool saveGlb(const std::filesystem::path&, const PhysicsClip&, bool travel) noexcept;
} // namespace af
