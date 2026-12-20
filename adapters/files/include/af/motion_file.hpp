#pragma once

#include <af/project.hpp>
#include <af/recording.hpp>
#include <atomic>
#include <stop_token>

namespace af {
// A play-once Studio recording owns its drive, rig, muscles and channels.
// The source video and estimates are deliberately absent from the document.
struct MotionFile {
    Project take;
    Recording track;
};

// Invalid inputs and cancellation leave the previous recording unchanged.
[[nodiscard]] bool loadMotion(const std::filesystem::path&, MotionFile&) noexcept;
[[nodiscard]] bool solveMotion(const MotionFile&, Pose& stance, RecordingResult&,
                               std::stop_token stop = {}, std::atomic<int>* progress = nullptr) noexcept;
[[nodiscard]] bool recordingPose(const Pose& stance, const RecordedFrame&, bool planned, Pose& out) noexcept;
} // namespace af
