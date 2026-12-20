#pragma once

#include <af/physics.hpp>
#include <af/take.hpp>
#include <vector>

namespace af {
struct PhysicsFrame {
    Pose pose{}; // full forward translation in metres
    Vec3 com{};
    Vec3 groundForce{};
    double trackingError{};
    double maxStretch{};
    double slip{};
    double assistForce{};
    int contacts{};
    std::array<MuscleSample, max_muscles> muscles{};
    double muscleScale{1};
    // Last accepted solver interval at this sample. Work is in joules,
    // tension in newtons. These are not sums across decimated intervals.
    double peakTension{}, peakActivation{}, motorWork{}, locomotorWork{};
    int saturated{}, routes{};
    Channels activation{}, tension{};
    // First deficit to date, including intervals between exported samples.
    DriveLimit limit{};
    int limitTick{}, limitPads{};
};

inline constexpr int max_walk_cycles = 5;

struct PhysicsClip {
    std::vector<PhysicsFrame> frames;
    Species species{};
    Movement movement{};
    bool muscleOnly{};
    double duration{};
    double mass{}; // includes prop
    double propMass{};
    double travel{}; // planned forward travel, used for treadmill view
    int cycles{1}; // continuous muscle walks, with 120 sample intervals per stride
    int ticks{}; // successful fixed-rate integration intervals, dt = duration / ticks
    FloorPeak floorPeak{}; // includes solver intervals between captured frames
};

// Offline only. Failure leaves out unchanged. Each frame retains its design
// for the lifetime of custom joint labels. Includes the last physical sample.
[[nodiscard]] bool simulate(const Controls& controls, const PhysicsSettings& settings,
                            PhysicsClip& out, std::span<const Key> keys = {}, double speed = 1,
                            const MuscleRig* muscles = nullptr, int walkCycles = 1);
} // namespace af
