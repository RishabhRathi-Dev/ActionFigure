#pragma once

#include <af/project.hpp>
#include <af/recording.hpp>

namespace af {
// A play-once Studio recording owns its drive, rig, muscles and channels.
// The source video and estimates are deliberately absent from the document.
struct MotionFile {
    Project take;
    Recording track;
};

// All outputs are unchanged on failure. The file is bounded to 16 MiB.
[[nodiscard]] bool loadMotion(const std::filesystem::path&, MotionFile&) noexcept;
[[nodiscard]] bool solveMotion(const MotionFile&, Pose& stance, RecordingResult&) noexcept;
[[nodiscard]] bool recordingPose(const Pose& stance, const RecordedFrame&, bool planned, Pose& out) noexcept;
} // namespace af
