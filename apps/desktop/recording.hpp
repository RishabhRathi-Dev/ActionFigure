#pragma once

#include "scene.hpp"
#include <af/motion_file.hpp>

#include <atomic>
#include <chrono>
#include <filesystem>
#include <format>
#include <future>
#include <iterator>
#include <limits>
#include <memory>
#include <numeric>
#include <span>
#include <stop_token>

namespace lab {
namespace recording_detail {
inline std::wstring clockText(double seconds) {
    // Round once, before splitting into time units. Carry to the next
    // minute, hour or day even at 59.9995 s.
    const auto ms = std::llround(seconds * 1000);
    return std::format(L"{:02}:{:02}:{:02}.{:03}", ms / 3600000, ms / 60000 % 60,
                       ms / 1000 % 60, ms % 1000);
}
// The solver can spend extra samples around individual flights. Playback
// holds the previous key until its successor, while seeks snap to the
// nearest observation with ties going to the earlier frame, as in Studio.
inline std::size_t frameIndex(std::span<const double> times, double seconds) {
    const auto next = std::upper_bound(times.begin(), times.end(), seconds);
    if (next == times.begin()) return 0;
    return static_cast<std::size_t>(next - times.begin() - 1);
}
inline std::size_t nearestFrame(std::span<const double> times, double seconds) {
    const auto i = frameIndex(times, seconds);
    return i + 1 < times.size() && times[i + 1] - seconds < seconds - times[i] ? i + 1 : i;
}
} // namespace recording_detail

// A play-once recording has its own clock and camera. Never substitute
// these samples for Session's editable, 120-interval trial.
class RecordingPlayer final {
    struct Clip {
        af::Pose stance;
        af::RecordingResult result;
        af::Species species{};
        double duration{};
        Extent extent;
        std::vector<double> times;
        std::vector<std::size_t> jumpFrames;
        bool warning{};

        bool fit(std::stop_token stop, std::span<const af::RecordedJump> jumps) {
            if (result.frames.size() < 2 || !(duration > 0) || result.frames.front().seconds != 0)
                return false;
            const double tolerance = 16 * std::numeric_limits<double>::epsilon() * std::max(1., duration);
            if (std::abs(result.frames.back().seconds - duration) > tolerance) return false;
            // A compact index avoids touching thousands of bytes of joint
            // data for every probe while dragging across a long take.
            times.reserve(result.frames.size());
            af::Pose pose;
            for (const auto& frame : result.frames) {
                if (stop.stop_requested() || !std::isfinite(frame.seconds) ||
                    (!times.empty() && frame.seconds <= times.back())) return false;
                times.push_back(frame.seconds);
                for (bool planned : {false, true}) {
                    if (!af::recordingPose(stance, frame, planned, pose)) return false;
                    extent.include(pose, 0);
                }
            }
            // Absorb any final rounding of tick * dt at the exact clip end.
            if (times[times.size() - 2] >= duration) return false;
            times.back() = duration;
            for (const auto& jump : jumps)
                jumpFrames.push_back(recording_detail::nearestFrame(times, jump.apex));
            // Count landings at full solver rate independent of display sampling.
            const auto& final = result.frames.back();
            warning = result.peakSlip > .1 || result.peakError > .05 ||
                      result.supportedLandings != jumps.size() || !final.contacts || final.force <= 0;
            return true;
        }
    };
    using Owner = std::unique_ptr<Clip>;
    using Progress = std::shared_ptr<std::atomic<int>>;
    std::stop_source stop_{std::nostopstate};
    Progress progress_;
    int percent_{};
    std::future<Owner> pending_;
    Owner clip_;
    bool visible_{}, playing_{}, overlay_{true};
    double seconds_{};
    Orbit orbit_{};
    Box back_{}, toggle_{}, overlayButton_{}, fit_{}, bar_{}, stage_{};
    enum class Drag { none, scrub, orbit } drag_{};
    Point prior_{};

    // The job owns its inputs. A stop token and atomic progress are the
    // only communication with the window before future::get publishes.
    static Owner load(const std::filesystem::path& path, std::stop_token stop, Progress progress) {
        af::MotionFile file;
        auto clip = std::make_unique<Clip>();
        if (stop.stop_requested() || !af::loadMotion(path, file) || stop.stop_requested() ||
            !af::solveMotion(file, clip->stance, clip->result, stop, progress.get())) return {};
        clip->species = file.take.controls.species;
        clip->duration = file.track.seconds;
        if (!clip->fit(stop, file.track.jumps)) return {};
        return clip;
    }

    std::size_t last() const { return clip_->result.frames.size() - 1; }
    void seek(std::size_t i) {
        playing_ = false;
        seconds_ = clip_->times[std::min(i, last())];
    }
    void skip(double offset) {
        const double time = std::clamp(seconds_ + offset, 0., clip_->duration);
        seek(recording_detail::nearestFrame(clip_->times, time));
    }
    void jump(bool next) {
        const auto& marks = clip_->jumpFrames;
        if (next) {
            const auto it = std::upper_bound(marks.begin(), marks.end(), index());
            seek(it == marks.end() ? last() : *it);
        } else {
            const auto it = std::lower_bound(marks.begin(), marks.end(), index());
            seek(it == marks.begin() ? 0 : *std::prev(it));
        }
    }
    void toggle() {
        if (!playing_ && seconds_ >= clip_->duration) seconds_ = 0;
        playing_ = !playing_;
    }

  public:
    ~RecordingPlayer() { stop_.request_stop(); }
    bool visible() const noexcept { return visible_; }
    bool ready() const noexcept { return clip_ != nullptr; }
    bool loading() const noexcept { return pending_.valid(); }
    int progress() const noexcept { return percent_; }
    bool playing() const noexcept { return playing_; }
    std::size_t index() const {
        return clip_ ? recording_detail::frameIndex(clip_->times, seconds_) : 0;
    }
    bool open(const std::filesystem::path& path) {
        if (visible_ || loading()) return false;
        try {
            stop_ = std::stop_source{};
            progress_ = std::make_shared<std::atomic<int>>(0);
            percent_ = 0;
            pending_ = std::async(std::launch::async, load, path, stop_.get_token(), progress_);
        } catch (...) {
            return false;
        }
        visible_ = true;
        overlay_ = true;
        orbit_ = {};
        seconds_ = 0;
        return true;
    }
    bool tick(double elapsed) {
        if (loading()) {
            if (pending_.wait_for(std::chrono::milliseconds(0)) != std::future_status::ready) {
                const int old = percent_;
                percent_ = std::clamp(progress_->load(std::memory_order_relaxed), 0, 100);
                return visible_ && old != percent_;
            }
            Owner next;
            try {
                next = pending_.get();
            } catch (...) {
                next.reset();
            }
            progress_.reset();
            if (!visible_) return false;
            clip_ = std::move(next);
            playing_ = ready();
            return true;
        }
        if (!playing_ || !(elapsed > 0)) return false;
        const auto before = index();
        seconds_ = std::min(seconds_ + elapsed, clip_->duration);
        playing_ = seconds_ < clip_->duration;
        return !playing_ || before != index();
    }
    void key(WPARAM code, bool repeat) {
        if (code == VK_ESCAPE) {
            stop_.request_stop();
            visible_ = playing_ = false;
            clip_.reset();
            release();
            return;
        }
        if (!ready()) return;
        if (code == VK_LEFT) seek(index() ? index() - 1 : 0);
        else if (code == VK_RIGHT) seek(index() + 1);
        else if (code == 'J') skip(-10);
        else if (code == 'L') skip(10);
        else if (code == VK_PRIOR) jump(false);
        else if (code == VK_NEXT) jump(true);
        else if (code == VK_HOME) seek(0);
        else if (code == VK_END) seek(last());
        else if (!repeat && code == VK_SPACE) toggle();
        else if (!repeat && code == 'G') overlay_ = !overlay_;
        else if (!repeat && code == 'F') orbit_ = {};
    }
    void wheel(int delta) {
        orbit_.zoom = std::clamp(orbit_.zoom * std::pow(1.12, delta / 120.), .25, 5.);
    }
    void release() noexcept { drag_ = Drag::none; }
    bool move(Point p) {
        if (!ready() || drag_ == Drag::none) return false;
        if (drag_ == Drag::orbit) {
            orbit_.yaw -= .009 * (p.X - prior_.X);
            orbit_.pitch = std::clamp(orbit_.pitch + .008 * (p.Y - prior_.Y), .04, 1.55);
        } else {
            const double u = std::clamp((p.X - bar_.X) / bar_.Width, 0.f, 1.f);
            seek(recording_detail::nearestFrame(clip_->times, u * clip_->duration));
        }
        prior_ = p;
        return true;
    }
    bool press(Point p) {
        if (back_.Contains(p)) key(VK_ESCAPE, false);
        else if (!ready()) return false;
        else if (toggle_.Contains(p)) toggle();
        else if (overlayButton_.Contains(p)) overlay_ = !overlay_;
        else if (fit_.Contains(p)) orbit_ = {};
        else {
            prior_ = p;
            if (bar_.Contains(p)) drag_ = Drag::scrub;
            else if (stage_.Contains(p)) drag_ = Drag::orbit;
            return move(p);
        }
        return false;
    }

    void paint(Paint& g, float w, float h) {
        g.block({0, 0, w, h}, base);
        g.block({0, 0, w, 68}, panel);
        back_ = {20, 15, 124, 38};
        const auto button = [&](Box b, std::wstring_view label, bool on = false) {
            g.card(b, on ? focus : tile, 7, on ? lilac : rule);
            g.centered(label, b, 14, on ? lilac : ink, true);
        };
        button(back_, loading() ? L"Cancel" : L"Back to trial");
        g.label(L"Video recording", {170, 0, 195, 68}, 20, ink, true);
        if (!ready()) {
            if (loading()) {
                g.centered(std::format(L"Simulating motion and contacts    {}%", percent_),
                           {20, h / 2 - 52, w - 40, 42}, 17, soft);
                g.card({w / 2 - 210, h / 2, 420, 8}, rule);
                g.card({w / 2 - 210, h / 2, 4.2f * percent_, 8}, mint);
                g.centered(L"Press Esc to cancel and return to your trial.",
                           {20, h / 2 + 20, w - 40, 30}, 14, muted);
            } else {
                g.centered(L"Could not solve this recording. Check the .afmotion.json file and jump marks in Studio.",
                           {20, h / 2 - 26, w - 40, 52}, 17, gold);
            }
            return;
        }
        const auto& c = *clip_;
        const auto& result = c.result;
        const auto& current = result.frames.at(index());
        const auto name = c.stance.design ? wide(c.stance.design->name)
                                         : std::wstring(presets.at(static_cast<std::size_t>(c.species)).name);
        g.label(name, {370, 0, w - 630, 68}, 16, soft);
        overlayButton_ = {w - 242, 15, 144, 38};
        fit_ = {w - 88, 15, 68, 38};
        button(overlayButton_, L"Target overlay", overlay_);
        button(fit_, L"Fit");
        stage_ = {0, 68, w, h - 208};
        const Projection projection(c.extent, orbit_, {24, 118, w - 48, h - 280});
        g.clip(stage_);
        projection.grid(g, 0);
        af::Pose pose;
        if (af::recordingPose(c.stance, current, false, pose))
            drawSkeleton(g, projection, pose, 0, c.species);
        if (overlay_ && af::recordingPose(c.stance, current, true, pose))
            stickFigure(g, pose, projection, 0xab93cafa, 3, true);
        g.unclip();
        const auto contact = current.force > 0 ? std::format(L"{} loaded pads", current.contacts)
                                               : std::wstring(L"Airborne");
        g.label(std::format(L"{}    ·    Floor {:.0f} N    ·    Guide {:.0f} N    ·    Error {:.2f} mm",
                            contact, current.force, current.assist, current.error * 1000),
                {24, 75, w - 48, 35}, 15, mint, true);
        if (!c.jumpFrames.empty())
            g.right(std::format(L"{} / {} supported landings", result.supportedLandings, c.jumpFrames.size()),
                    {w - 320, 75, 296, 35}, 15, result.supportedLandings == c.jumpFrames.size() ? mint : gold, true);
        using recording_detail::clockText;
        g.label(std::format(L"Peak floor {:.0f} N at {}    ·    Peak error {:.2f} mm    ·    Peak slip {:.2f} mm/s",
                            result.peakForce, clockText(result.peakTime), result.peakError * 1000, result.peakSlip * 1000),
                {24, h - 180, w - 48, 35}, 14, c.warning ? gold : soft);
        g.block({0, h - 140, w, 140}, panel);
        toggle_ = {24, h - 118, 100, 44};
        button(toggle_, playing_ ? L"Pause" : seconds_ >= c.duration ? L"Replay" : L"Play", true);
        bar_ = {152, h - 118, w - 432, 44};
        const auto at = [&](double time) {
            return Point{bar_.X + bar_.Width * static_cast<float>(time / c.duration), center(bar_).Y};
        };
        g.line(at(0), at(c.duration), rule, 6);
        g.line(at(0), at(seconds_), lilac, 6);
        float previous = -10;
        for (const auto frame : c.jumpFrames) {
            const auto p = at(c.times[frame]);
            if (p.X - previous < 3) continue;
            previous = p.X;
            g.line({p.X, p.Y - 14}, {p.X, p.Y + 14}, gold, 2);
        }
        g.oval(circle(at(seconds_), 7), ink);
        g.right(std::format(L"{} / {}", clockText(seconds_), clockText(c.duration)), {w - 268, h - 118, 244, 44}, 16);
        g.centered(L"PgUp / PgDn   jump marks    ·    J / L   ±10 s    ·    ← →   step    ·    Space   play or pause    ·    Drag to orbit    ·    Scroll to zoom    ·    Esc   return",
                   {20, h - 60, w - 40, 40}, 14, soft);
    }
};
} // namespace lab
