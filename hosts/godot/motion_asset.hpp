#pragma once

#include "motion_bind.hpp"
#include <af/body.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>

#include <cstring>
#include <iterator>
#include <optional>

namespace motion {
static_assert(std::size(bind) == rigs && std::size(plans) == variants);

class Asset final {
    godot::PackedByteArray bytes_; // copy-on-write owner independent of the caller
    std::size_t id_{};
    af::Pose start_{};

    Asset(std::size_t id, const godot::PackedByteArray& bytes)
        : bytes_(bytes), id_(id), start_(bind[id % rigs]) {
        start_.duration = plans[id].duration;
        start_.travel = plans[id].travel;
    }

public:
    const af::Pose& start() const noexcept { return start_; }
    // Adjacent entries share a skeleton. Fit the same neutral, unloaded
    // posture even when the selected action starts with a prop in hand.
    const af::Pose& neutral() const noexcept { return bind[2 * (id_ % rigs / 2)]; }
    bool matches(const godot::PackedByteArray& other) const noexcept {
        return bytes_.size() == other.size() &&
               std::memcmp(bytes_.ptr(), other.ptr(), static_cast<std::size_t>(bytes_.size())) == 0;
    }
    std::size_t id() const noexcept { return id_; }
    unsigned steps() const noexcept { return plans[id_].steps; }
    double dt() const noexcept {
        return movement(id_) == af::Movement::walk ? 1.0 / walkRate : start_.duration / steps();
    }
    af::Species species() const noexcept { return static_cast<af::Species>((id_ % rigs) / 2); }

    // Index and allocation bounds come from the compiled rig. The file
    // cannot control offsets, allocate arbitrary counts or supply labels.
    bool target(unsigned step, af::Pose& out) const {
        if (step > steps()) return false;
        out = start();
        const auto offset = sizeof(Header) + step * (out.count + 1) * sizeof(Record);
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
        if (index < 0 || index >= std::ssize(plans)) return std::nullopt;
        const auto id = static_cast<std::size_t>(index);
        const auto& pose = bind[id % rigs];
        const unsigned steps = plans[id].steps;
        const auto size = sizeof(Header) + (steps + 1) * (pose.count + 1) * sizeof(Record);
        if (!steps || bytes.size() != static_cast<std::int64_t>(size)) return std::nullopt;
        const Header expected{version, static_cast<unsigned>(id), steps, static_cast<unsigned>(pose.count)};
        if (std::memcmp(expected.data(), bytes.ptr(), sizeof(expected))) return std::nullopt;
        Asset candidate(id, bytes);
        af::BodyModel model;
        if (!af::compileBody(candidate.species(), pose, 1, model)) return std::nullopt;
        af::Pose frame;
        std::array<af::Vec3, af::max_points> points{};
        for (unsigned t = 0; t <= steps; ++t) {
            if (!candidate.target(t, frame) || !af::bodyTargets(model, frame, points)) return std::nullopt;
            if (t == 0) candidate.start_ = frame;
        }
        return candidate;
    }
};
} // namespace motion
