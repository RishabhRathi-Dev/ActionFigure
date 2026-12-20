#pragma once

#include <af/physics.hpp>

namespace af {
// Uniform samples including both endpoints, in model coordinates.
// Each sample contains one unit local rotation per channel.
struct RecordedRotation {
    Vec3 v{};
    double w{1};
};
struct RecordedJump {
    double apex{}, lift{1};
};
struct Recording {
    double seconds{};
    std::vector<std::size_t> joints;
    std::vector<RecordedRotation> rotations;
    std::vector<RecordedJump> jumps;
};
struct RecordedFrame {
    PointVectors solved{}, target{}; // optional final entry is the prop centre
    std::array<bool, max_joints> planted{};
    Vec3 com{};
    double force{}, error{}, slip{}, assist{}, authoredActivation{};
    int contacts{};
};
struct RecordingResult {
    std::vector<RecordedFrame> frames;
    double peakError{}, peakSlip{}, peakForce{}, peakAssist{}, peakStretch{};
    double peakTime{};
    int ticks{};
};

// Neutral metadata and grip shared by the native and WASM recording readers.
[[nodiscard]] bool recordingStance(Controls controls, double load, Pose& out) noexcept;
// Supply the neutral recordingStance, whose duration is one nominal jump.
[[nodiscard]] bool validRecording(const Recording& input, const Pose& stance) noexcept;

enum class RecordingStatus { ok, invalid, timing, reach, balance, simulation };
// Keep a single body, contact history and muscle state through the entire
// take. Failed attempts never publish a partially solved clip.
[[nodiscard]] RecordingStatus simulateRecording(Controls controls, PhysicsSettings settings,
    const Recording& input, RecordingResult& output, const MuscleRig* muscles = nullptr);
} // namespace af
