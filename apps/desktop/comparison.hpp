#pragma once

#include <af/preview.hpp>
#include <algorithm>
#include <optional>
#include <vector>

namespace lab {
// Retain only positions, render geometry and centres of mass. No channels,
// diagnostics, worker handles or references into the active clip are copied.
class Comparison {
    struct Frame {
        af::Pose pose;
        af::Vec3 center;
    };
    std::vector<Frame> frames_;
    af::Species species_{};
    af::Movement motion_{};

  public:
    bool visible{};
    struct Difference {
        std::size_t joint{};
        double distance{}; // greatest world-space joint displacement in metres
        double center{};   // includes the carried load
    };

    bool capture(const af::PhysicsClip* accepted) noexcept try {
        if (!accepted || accepted->cycles < 1 || accepted->cycles > af::max_walk_cycles ||
            accepted->frames.size() != static_cast<std::size_t>(accepted->cycles * af::steps + 1)) return false;
        const auto& first = accepted->frames.front().pose;
        if (!first.count || first.count > af::max_joints ||
            (first.design && first.design->bones.size() != first.count)) return false;
        std::vector<Frame> next;
        next.reserve(accepted->frames.size());
        for (const auto& f : accepted->frames) {
            if (f.pose.count != first.count || f.pose.design != first.design) return false;
            next.push_back({f.pose, f.com});
        }
        frames_.swap(next);
        species_ = accepted->species;
        motion_ = accepted->movement;
        visible = true;
        return true;
    } catch (...) {
        return false; // Keep A on allocation failure.
    }

    bool captured() const noexcept { return !frames_.empty(); }
    void clear() noexcept {
        std::vector<Frame>{}.swap(frames_);
        visible = false;
    }

    // Match samples by normalized motion phase. Retiming, mass and prop
    // changes are meaningful comparisons. Different bones are not.
    bool matches(const af::PhysicsClip* b) const noexcept {
        if (!captured() || !b || b->species != species_ || b->movement != motion_ ||
            b->frames.size() != frames_.size()) return false;
        const auto& left = frames_.front().pose;
        const auto& right = b->frames.front().pose;
        if (left.count != right.count || (right.design && right.design->bones.size() != right.count))
            return false;
        for (std::size_t i = 0; i < left.count; ++i) {
            if (left.joints[i].parent != right.joints[i].parent ||
                left.joints[i].name != right.joints[i].name) return false;
            const auto source = [i](const af::Pose& p) {
                return p.design ? p.design->bones[i].source : static_cast<int>(i);
            };
            if (source(left) != source(right)) return false;
        }
        return true;
    }

    const af::Pose& pose(std::size_t t) const { return frames_.at(t).pose; }
    std::optional<Difference> compare(const af::PhysicsClip* b, std::size_t t) const noexcept {
        if (!matches(b) || t >= frames_.size()) return {};
        const auto& a = frames_[t];
        const auto& f = b->frames[t];
        if (f.pose.count != a.pose.count) return {};
        Difference result;
        result.center = af::length(a.center - f.com);
        for (std::size_t i = 0; i < a.pose.count; ++i) {
            const auto delta = af::length(a.pose.joints[i].position - f.pose.joints[i].position);
            if (delta > result.distance) {
                result.distance = delta;
                result.joint = i;
            }
        }
        return result;
    }
};
} // namespace lab
