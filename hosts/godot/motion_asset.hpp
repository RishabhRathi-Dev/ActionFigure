#pragma once

#include "motion_bind.hpp"
#include <af/body.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>

#include <cmath>
#include <cstring>
#include <iterator>
#include <optional>
#include <span>

namespace motion {
static_assert(std::size(bind) == rigs && std::size(plans) == variants);

class Asset final {
    godot::PackedByteArray bytes_; // copy-on-write owner independent of the caller
    std::size_t id_{};
    af::Pose start_{};
    af::PhysicsSettings settings_{};
    unsigned steps_{}, refinement_{};
    std::size_t recipeSize_{};
    static constexpr auto recipeOffset = sizeof(Header) + sizeof(WalkMeta);

    Asset(std::size_t id, const godot::PackedByteArray& bytes)
        : bytes_(bytes), id_(id), start_(bind[id % rigs]), steps_(plans[id].steps) {
        start_.duration = plans[id].duration;
        start_.travel = plans[id].travel;
        settings_.movement = movement(id);
        settings_.assisted = assisted(id);
        if (settings_.movement != af::Movement::walk) settings_.launch = plans[id].launch;
    }

    std::size_t frameOffset() const noexcept {
        if (!recipeSize_) return sizeof(Header);
        return recipeOffset + recipeSize_ * sizeof(double) +
               (settings_.movement == af::Movement::walk ? 0 : sizeof(Record));
    }

    // Lift scales the ballistic height. Duration and time to takeoff
    // therefore scale with its square root, up to floating point rounding.
    bool readLaunch(double lift, double duration) {
        Record launch{};
        std::memcpy(launch.data(), bytes_.ptr() + frameOffset() - sizeof(launch), sizeof(launch));
        const auto& base = plans[id_];
        const double scale = std::sqrt(lift);
        constexpr double tolerance = 16 * std::numeric_limits<double>::epsilon();
        if (!(std::abs(duration - base.duration * scale) <= tolerance &&
              std::abs(launch[3] - base.launch.time * scale) <= tolerance)) return false;
        settings_.launch = af::LaunchGoal{{launch[0], launch[1], launch[2]}, launch[3]};
        return af::valid(settings_);
    }

    bool readInputs(std::uint32_t format) {
        const bool walking = settings_.movement == af::Movement::walk;
        if ((format == walkVersion) != walking ||
            bytes_.size() < static_cast<std::int64_t>(recipeOffset)) return false;
        WalkMeta meta{};
        std::memcpy(meta.data(), bytes_.ptr() + sizeof(Header), sizeof(meta));
        const auto [duration, travel, count, refinement] = meta;
        if (!(count >= walkPrefix && count <= maxRecipe && count == std::floor(count) &&
              refinement >= 0 && refinement <= maxRefinement && refinement == std::floor(refinement)))
            return false;
        recipeSize_ = static_cast<std::size_t>(count);
        refinement_ = static_cast<unsigned>(refinement);
        if (bytes_.size() < static_cast<std::int64_t>(frameOffset())) return false;
        std::array<double, maxRecipe> recipe{};
        std::memcpy(recipe.data(), bytes_.ptr() + recipeOffset, recipeSize_ * sizeof(double));
        af::Controls controls;
        if (!readRecipe(id_, std::span(recipe).first(recipeSize_), start_.count, controls, settings_) ||
            travel != start_.travel * controls.stride) return false;
        if (walking ? duration != start_.duration / recipe[0] : !readLaunch(controls.lift, duration))
            return false;
        steps_ = sampleSteps(duration, refinement_);
        if (!steps_ || steps_ > maxWalkSteps) return false;
        start_.duration = duration;
        start_.travel = travel;
        return true;
    }

public:
    const af::Pose& start() const noexcept { return start_; }
    const af::PhysicsSettings& settings() const noexcept { return settings_; }
    unsigned refinement() const noexcept { return refinement_; }
    godot::PackedByteArray bytes() const { return bytes_; }
    godot::PackedFloat64Array recipe() const {
        godot::PackedFloat64Array result;
        if (!recipeSize_ || result.resize(static_cast<std::int64_t>(recipeSize_)) != 0) return {};
        std::memcpy(result.ptrw(), bytes_.ptr() + recipeOffset, recipeSize_ * sizeof(double));
        return result;
    }
    // Adjacent entries share a skeleton. Fit the same neutral, unloaded
    // posture even when the selected action starts with a prop in hand.
    const af::Pose& neutral() const noexcept { return bind[2 * (id_ % rigs / 2)]; }
    bool matches(const godot::PackedByteArray& other) const noexcept {
        return bytes_.size() == other.size() &&
               std::memcmp(bytes_.ptr(), other.ptr(), static_cast<std::size_t>(bytes_.size())) == 0;
    }
    std::size_t id() const noexcept { return id_; }
    unsigned steps() const noexcept { return steps_; }
    double dt() const noexcept {
        if (!recipeSize_ && settings_.movement == af::Movement::walk) return 1.0 / walkRate;
        return start_.duration / steps_;
    }
    af::Species species() const noexcept { return static_cast<af::Species>((id_ % rigs) / 2); }

    // The complete layout is checked before publication. The rig alone
    // supplies names, hierarchy, contact eligibility and prop attachment.
    bool target(unsigned step, af::Pose& out) const {
        if (step > steps()) return false;
        out = start();
        const auto offset = frameOffset() + step * (out.count + 1) * sizeof(Record);
        const auto* base = bytes_.ptr() + offset;
        for (std::size_t i = 0; i <= out.count; ++i) {
            Record r{};
            std::memcpy(r.data(), base + i * sizeof(Record), sizeof(Record));
            const af::Vec3 p{r[0], r[1], r[2]};
            if (!af::finite(p) || !(r[3] == 0 || r[3] == 1)) return false;
            if (i == out.count) {
                if (r[3] != 0) return false;
                out.prop.axis = p;
            } else {
                out.joints[i].position = p;
                out.joints[i].planted = r[3] == 1;
            }
        }
        return true;
    }

    static std::optional<Asset> open(std::int64_t index, const godot::PackedByteArray& bytes) {
        if (index < 0 || index >= std::ssize(plans) ||
            bytes.size() < static_cast<std::int64_t>(sizeof(Header))) return std::nullopt;
        const auto id = static_cast<std::size_t>(index);
        const auto& pose = bind[id % rigs];
        Header header{};
        std::memcpy(header.data(), bytes.ptr(), sizeof(header));
        if (header[1] != id || header[3] != pose.count) return std::nullopt;
        Asset candidate(id, bytes);
        if (header[0] == walkVersion || header[0] == airVersion) {
            if (!candidate.readInputs(header[0])) return std::nullopt;
        } else if (header[0] != version) return std::nullopt;
        const auto steps = candidate.steps();
        const auto size = candidate.frameOffset() + (steps + 1) * (pose.count + 1) * sizeof(Record);
        if (!steps || header[2] != steps || bytes.size() != static_cast<std::int64_t>(size))
            return std::nullopt;
        af::BodyModel model;
        if (!af::compileBody(candidate.species(), pose, candidate.settings_.loadScale, model))
            return std::nullopt;
        af::Pose frame;
        af::PointVectors points{}, first{}, previous{};
        for (unsigned t = 0; t <= steps; ++t) {
            if (!candidate.target(t, frame) || !af::bodyTargets(model, frame, points)) return std::nullopt;
            if (t == 0) candidate.start_ = frame;
            if (header[0] == version) continue;
            // Check the same velocity envelope as trialBody, plus the
            // repeated stride closure, including the carried mass centre.
            if (t == 0) first = points;
            for (std::size_t i = 0; i < model.count; ++i) {
                if (t && af::length(points[i] - previous[i]) > 200 * candidate.dt()) return std::nullopt;
                if (header[0] == walkVersion && t == steps &&
                    af::length(points[i] - first[i] - af::Vec3{frame.travel, 0, 0}) > 1e-7)
                    return std::nullopt;
            }
            previous = points;
        }
        return candidate;
    }
};
} // namespace motion
