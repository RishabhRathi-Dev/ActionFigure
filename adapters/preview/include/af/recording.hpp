#pragma once

#include <af/physics.hpp>
#include <functional>

namespace af {
inline constexpr double max_recording_seconds = 86400;
inline constexpr std::size_t max_recording_samples = 108001;
inline constexpr std::size_t max_recording_jumps = 4096;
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
    double seconds{}; // actual solver time, may be denser around a marked flight
    double force{}, error{}, slip{}, assist{}, authoredActivation{};
    int contacts{};
};
struct RecordingResult {
    std::vector<RecordedFrame> frames;
    double peakError{}, peakSlip{}, peakForce{}, peakAssist{}, peakStretch{};
    double peakTime{}; // floor reaction
    int ticks{};
    std::size_t supportedLandings{};
    double peakErrorTime{}, peakSlipTime{}; // seconds from the start, before display sampling
    std::size_t peakErrorPoint{}; // joint index or the prop centre after the last joint
};

// Neutral metadata and grip shared by the native and WASM recording readers.
[[nodiscard]] bool recordingStance(Controls controls, double load, Pose& out) noexcept;
// Supply the neutral recordingStance, whose duration is one nominal jump.
[[nodiscard]] bool validRecording(const Recording& input, const Pose& stance) noexcept;

enum class RecordingStatus { ok, invalid, timing, reach, balance, simulation, cancelled };
using RecordingProgress = std::function<bool(int)>; // percent complete, return false to cancel

// The runner owns its input and only the most recent window of samples.
// A window remains valid until the next advance. Peak statistics and
// landing counts are cumulative, including ticks between display frames.
class RecordingStream {
    struct Impl;
    std::unique_ptr<Impl> impl_;
public:
    RecordingStream();
    ~RecordingStream();
    [[nodiscard]] RecordingStatus begin(Controls controls, PhysicsSettings settings,
                                        Recording input, const MuscleRig* muscles = nullptr);
    [[nodiscard]] RecordingStatus advance(const RecordingProgress& progress = {});
    [[nodiscard]] std::size_t frameCount() const noexcept;
    [[nodiscard]] bool done() const noexcept;
    [[nodiscard]] const RecordingResult& window() const noexcept;
};
// Keep a single body, contact history and muscle state through the entire
// take. Failed attempts never publish a partially solved clip.
[[nodiscard]] RecordingStatus simulateRecording(Controls controls, PhysicsSettings settings,
    const Recording& input, RecordingResult& output, const MuscleRig* muscles = nullptr,
    const RecordingProgress& progress = {});
} // namespace af
