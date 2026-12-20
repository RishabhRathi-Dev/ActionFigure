#pragma once

#include <af/muscle.hpp>

namespace af {
// SI units, except for explicitly labelled degrees. The assumed stress is
// along the fibres. Projection onto the cable happens exactly once.
struct MuscleArchitecture {
    double massKg{}, fibreM{}, pennationDeg{}, stressPa{300000};
};
struct MuscleEstimate {
    double areaM2{}, forceN{};
};

struct AnatomicalProfile {
    MuscleRig rig{};
    std::array<std::string_view, max_muscles> names{}; // static labels
    std::array<MuscleArchitecture, max_muscles> inputs{};
};

[[nodiscard]] bool estimateMuscle(MuscleArchitecture, MuscleEstimate&) noexcept;
// Supply the unloaded reference pose of the built-in rig. The estimates
// describe optional custom routes. They do not resize the balance controller.
[[nodiscard]] bool anatomicalMuscles(Species, const Pose&, AnatomicalProfile&) noexcept;
} // namespace af
