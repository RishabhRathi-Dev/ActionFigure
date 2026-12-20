#pragma once

#include <af/body.hpp>
#include <span>

namespace af {
// Shorten each crocodile swing about its authored midpoint. Input is one
// uniformly sampled world-space cycle including its closing pose. No edits
// are published if a chain cannot be refitted.
[[nodiscard]] bool retimeCrocodile(const BodyModel& model, std::span<Pose> world);
} // namespace af
