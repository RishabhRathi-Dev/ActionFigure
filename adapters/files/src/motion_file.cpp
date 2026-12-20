#include <af/motion_file.hpp>
#include "codec.hpp"

#include <cmath>
#include <utility>

namespace af {
namespace {
// Up to 16 quaternion channels plus project metadata and jump marks.
// Leave the normal project and profile budgets intact.
constexpr files::JsonLimits motionLimits{192 * 1024 * 1024,
    max_recording_samples * 16 * 4 + 65536 + 8 * max_recording_jumps};

bool stanceFor(const Project& take, Pose& stance) noexcept {
    return take.physics.movement == Movement::jump && !take.travel &&
           recordingStance(take.controls, take.physics.loadScale, stance);
}

bool readTrack(const files::Json& data, const Pose& stance, Recording& track) {
    using files::number;
    const auto& joints = data.at("joints");
    const auto& values = data.at("rotations");
    const auto& jumps = data.at("jumps");
    if (!joints.is_array() || joints.empty() || joints.size() > 16 ||
        !values.is_array() || values.size() % (4 * joints.size()) ||
        values.size() < 8 * joints.size() || values.size() > max_recording_samples * 4 * joints.size() ||
        !jumps.is_array() || jumps.size() > max_recording_jumps) return false;
    track.seconds = number(data.at("seconds"));
    for (const auto& field : joints) {
        const double j = number(field);
        if (!(j > 0 && j < static_cast<double>(stance.count) && j == std::trunc(j))) return false;
        track.joints.push_back(static_cast<std::size_t>(j));
    }
    track.rotations.reserve(values.size() / 4);
    for (std::size_t i = 0; i < values.size(); i += 4) {
        track.rotations.push_back({{number(values[i]), number(values[i+1]), number(values[i+2])},
                                   number(values[i+3])});
    }
    for (const auto& jump : jumps)
        track.jumps.push_back({number(jump.at("apex")), number(jump.at("lift"))});
    return validRecording(track, stance);
}
} // namespace

bool loadMotion(const std::filesystem::path& path, MotionFile& out) noexcept try {
    const auto data = files::read(path, motionLimits);
    MotionFile candidate;
    Pose stance;
    if (data.at("format") != "ActionFigure motion" || files::number(data.at("version")) != 1 ||
        !files::readProject(data.at("take"), candidate.take) || !stanceFor(candidate.take, stance) ||
        !readTrack(data.at("track"), stance, candidate.track)) return false;
    out = std::move(candidate);
    return true;
} catch (...) { return false; }

bool solveMotion(const MotionFile& file, Pose& stance, RecordingResult& out,
                 std::stop_token stop, std::atomic<int>* progress) noexcept try {
    if (stop.stop_requested()) return false;
    const auto& take = file.take;
    PhysicsSettings settings;
    Pose base;
    if (!files::prepareProject(take, settings) || !stanceFor(take, base)) return false;
    const auto* muscles = take.profile.rig.count ? &take.profile.rig : nullptr;
    const auto update = [&](int percent) {
        if (progress) progress->store(percent,std::memory_order_relaxed);
        return !stop.stop_requested();
    };
    if (simulateRecording(take.controls, settings, file.track, out, muscles, update) != RecordingStatus::ok)
        return false;
    base.duration = file.track.seconds;
    stance = std::move(base);
    return true;
} catch (...) { return false; }

bool recordingPose(const Pose& stance, const RecordedFrame& frame, bool planned, Pose& out) noexcept {
    if (!stance.count || stance.count > max_joints) return false;
    const auto& points = planned ? frame.target : frame.solved;
    Pose candidate = stance;
    for (std::size_t i = 0; i < candidate.count; ++i) {
        if (!finite(points[i])) return false;
        auto& joint = candidate.joints[i];
        joint.position = points[i];
        joint.planted = joint.foot && frame.planted[i];
    }
    auto& prop = candidate.prop;
    if (prop.kind != Prop::none) {
        if (prop.joint < 0 || static_cast<std::size_t>(prop.joint) >= candidate.count) return false;
        const auto offset = points[candidate.count] - points[static_cast<std::size_t>(prop.joint)];
        prop.axis = normalized(offset);
        if (dot(prop.axis, prop.axis) < .99) return false;
    }
    out = std::move(candidate);
    return true;
}
} // namespace af
