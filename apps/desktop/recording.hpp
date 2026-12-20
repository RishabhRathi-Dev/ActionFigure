#pragma once

#include "scene.hpp"
#include <af/motion_file.hpp>

#include <chrono>
#include <filesystem>
#include <format>
#include <future>
#include <limits>

namespace lab {
// A play-once recording has its own clock and camera. Never substitute
// these samples for Session's editable, 120-interval trial.
class RecordingPlayer final {
    struct Clip {
        af::Pose stance;
        af::RecordingResult result;
        af::Species species{};
        double duration{};
        Extent extent;
        std::vector<double> apices;
        std::size_t landed{};
        bool warning{};

        bool fit() {
            if (result.frames.size() < 2 || !(duration > 0)) return false;
            af::Pose pose;
            for (const auto& frame : result.frames) {
                for (bool planned : {false, true}) {
                    if (!af::recordingPose(stance, frame, planned, pose)) return false;
                    extent.include(pose, 0);
                }
            }
            // Count only distinct flights with support from loaded feet.
            // A ground reaction through the prop or torso is insufficient.
            const auto end = result.frames.size() - 1;
            const auto supported = [&](std::size_t k) {
                const auto& f = result.frames[k];
                return f.force > 0 && f.contacts > 0;
            };
            const auto time = [&](std::size_t k) { return k * duration / end; };
            for (std::size_t i = 0; i < apices.size(); ++i) {
                const auto a = static_cast<std::size_t>(std::llround(apices[i] * end / duration));
                if (a > end || result.frames[a].force != 0) continue;
                auto left = a, right = a;
                while (left && !supported(left)) --left;
                while (right < end && !supported(right)) ++right;
                if (supported(left) && supported(right) && (!i || time(left) > apices[i - 1]) &&
                    (i + 1 == apices.size() || time(right) <= apices[i + 1])) ++landed;
            }
            warning = result.peakSlip > .1 || result.peakError > .05 || landed != apices.size() ||
                      !supported(end);
            return true;
        }
    };
    using Owner = std::unique_ptr<Clip>;
    std::future<Owner> pending_;
    Owner clip_;
    bool visible_{}, playing_{}, overlay_{true};
    double seconds_{};
    Orbit orbit_{};
    Box back_{}, toggle_{}, overlayButton_{}, fit_{}, bar_{}, stage_{};
    enum class Drag { none, scrub, orbit } drag_{};
    Point prior_{};

    // The job owns its inputs and never accesses the window. Leaving the
    // view before completion drops the result on the following timer poll.
    static Owner load(const std::filesystem::path& path) {
        af::MotionFile file;
        auto clip = std::make_unique<Clip>();
        if (!af::loadMotion(path, file) || !af::solveMotion(file, clip->stance, clip->result)) return {};
        clip->species = file.take.controls.species;
        clip->duration = file.track.seconds;
        for (const auto& jump : file.track.jumps) clip->apices.push_back(jump.apex);
        if (!clip->fit()) return {};
        return clip;
    }

    std::size_t last() const { return clip_->result.frames.size() - 1; }
    void seek(std::size_t i) {
        playing_ = false;
        seconds_ = clip_->duration * (static_cast<double>(std::min(i, last())) / last());
    }
    void toggle() {
        if (!playing_ && seconds_ >= clip_->duration) seconds_ = 0;
        playing_ = !playing_;
    }

  public:
    bool visible() const noexcept { return visible_; }
    bool ready() const noexcept { return clip_ != nullptr; }
    bool loading() const noexcept { return pending_.valid(); }
    bool playing() const noexcept { return playing_; }
    std::size_t index() const {
        if (!clip_) return 0;
        if (seconds_ >= clip_->duration) return last();
        const double frame = seconds_ * last() / clip_->duration;
        // Preserve exact step/seek samples through a floating-point round trip.
        const double tolerance = 4 * std::numeric_limits<double>::epsilon() * std::max(1., frame);
        return std::min(last() - 1, static_cast<std::size_t>(std::floor(frame + tolerance)));
    }
    bool open(const std::filesystem::path& path) {
        if (visible_ || loading()) return false;
        try {
            pending_ = std::async(std::launch::async, load, path);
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
        if (loading() && pending_.wait_for(std::chrono::milliseconds(0)) == std::future_status::ready) {
            Owner next;
            try {
                next = pending_.get();
            } catch (...) {
                next.reset();
            }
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
            visible_ = playing_ = false;
            clip_.reset();
            release();
            return;
        }
        if (!ready()) return;
        if (code == VK_LEFT) seek(index() ? index() - 1 : 0);
        else if (code == VK_RIGHT) seek(index() + 1);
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
            seek(static_cast<std::size_t>(std::llround(u * last())));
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
        button(back_, L"Back to trial");
        g.label(L"Video recording", {170, 0, 195, 68}, 20, ink, true);
        if (!ready()) {
            g.centered(loading() ? L"Simulating motion and contacts…"
                                 : L"Could not solve this recording. Check the .afmotion.json file and jump marks in Studio.",
                       {20, h / 2 - 26, w - 40, 52}, 17, loading() ? soft : gold);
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
        if (!c.apices.empty())
            g.right(std::format(L"{} / {} supported landings", c.landed, c.apices.size()),
                    {w - 320, 75, 296, 35}, 15, c.landed == c.apices.size() ? mint : gold, true);
        g.label(std::format(L"Peak floor {:.0f} N at {:.3f} s    ·    Peak error {:.2f} mm    ·    Peak slip {:.2f} mm/s",
                            result.peakForce, result.peakTime, result.peakError * 1000, result.peakSlip * 1000),
                {24, h - 180, w - 48, 35}, 14, c.warning ? gold : soft);
        g.block({0, h - 140, w, 140}, panel);
        toggle_ = {24, h - 118, 100, 44};
        button(toggle_, playing_ ? L"Pause" : seconds_ >= c.duration ? L"Replay" : L"Play", true);
        bar_ = {152, h - 118, w - 390, 44};
        const auto at = [&](double time) {
            return Point{bar_.X + bar_.Width * static_cast<float>(time / c.duration), center(bar_).Y};
        };
        g.line(at(0), at(c.duration), rule, 6);
        g.line(at(0), at(seconds_), lilac, 6);
        for (double apex : c.apices) {
            const auto p = at(apex);
            g.line({p.X, p.Y - 14}, {p.X, p.Y + 14}, gold, 2);
        }
        g.oval(circle(at(seconds_), 7), ink);
        g.right(std::format(L"{:.3f} / {:.3f} s", seconds_, c.duration), {w - 225, h - 118, 200, 44}, 16);
        g.centered(L"Gold marks jump apices     ·     Drag to orbit     ·     Wheel to zoom     ·     Space to play or pause     ·     ← → to step     ·     Esc to return",
                   {20, h - 60, w - 40, 40}, 14, soft);
    }
};
} // namespace lab
