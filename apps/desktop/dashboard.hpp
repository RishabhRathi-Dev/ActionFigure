#pragma once

#include "scene.hpp"

#include <format>
#include <vector>

namespace lab {
enum class Action {
    none,
    rig,
    movement,
    prop,
    assisted,
    dynamic,
    muscles,
    target,
    guide,
    forces,
    fit,
    reset,
    exportCsv,
    play,
    previous,
    next,
    rewind,
    loop,
    scrub,
    orbit,
    speed,
    stride,
    lift,
    strength,
    friction,
    load,
    kick,
    intensity,
    gravity
};

struct Hit {
    Action action{};
    Box area{};
    int index{};
    double low{}, high{}, increment{};
    bool slider() const { return increment > 0; }
};

inline double& parameter(Trial& trial, Action control) {
    switch (control) {
    case Action::speed:
        return trial.speed;
    case Action::stride:
        return trial.controls.stride;
    case Action::lift:
        return trial.controls.lift;
    case Action::strength:
        return trial.physics.muscleOnly ? trial.tensionScale : trial.physics.strength;
    case Action::friction:
        return trial.physics.friction;
    case Action::load:
        return trial.physics.loadScale;
    case Action::kick:
        return trial.kick;
    case Action::intensity:
        return trial.controls.action;
    case Action::gravity:
        return trial.physics.gravity;
    default:
        throw std::logic_error("Unexpected parameter");
    }
}

class Dashboard {
    std::vector<Hit> hits_;
    std::vector<af::Pose> icons_;
    static constexpr float top = 60, left = 216, sidebar = 252, footer = 148;
    float width_{}, height_{};
    Extent bounds_;

    void button(Paint& g, Action id, Box b, std::wstring_view title, bool active = false, int index = 0,
                bool enabled = true) {
        if (enabled) hits_.push_back({id, b, index});
        const bool over = enabled && id == hover.action && hover.index == index;
        g.card(b, active ? focus : over ? rule : tile, 6, active ? 0x9ab79cff : 0);
        g.centered(title, b, 13, !enabled ? muted : active ? lilac : ink, active);
    }

    void slider(Paint& g, Action id, float x, float y, float w, std::wstring_view title, double low,
                double high, double increment, std::wstring_view suffix = L"", bool enabled = true) {
        const double value = parameter(session.trial, id);
        if (enabled) hits_.push_back({id, {x, y + 19, w, 26}, 0, low, high, increment});
        const auto tint = enabled ? lilac : muted;
        g.label(title, {x, y, w - 74, 21}, 13, enabled ? ink : muted);
        g.right(std::format(L"{:.2f}{}", value, suffix), {x + w - 85, y, 85, 21}, 13, tint);
        const float pos = x + w * static_cast<float>((value - low) / (high - low));
        const float middle = low < 0 ? x + w * .5f : x;
        g.line({x, y + 32}, {x + w, y + 32}, rule, 4);
        if (enabled) {
            g.line({middle, y + 32}, {pos, y + 32}, tint, 4);
            g.oval(circle({pos, y + 32}, hover.action == id ? 7.f : 5.7f), 0xffe1d5ff);
        }
    }

    void header(Paint& g) {
        g.block({0, 0, width_, top}, panel);
        g.line({0, top}, {width_, top}, rule);
        g.polygon({{19, 42}, {32, 18}, {36, 26}, {28, 42}}, lilac);
        g.polygon({{34, 42}, {40, 30}, {47, 42}}, lilac);
        g.oval(circle({42, 22}, 4), ink);
        g.label(L"ActionFigure", {54, 0, 141, top}, 20, ink, true);
        g.line({193, 18}, {193, 42}, rule);
        g.label(L"Physics Lab", {211, 0, 135, top}, 15, soft);
        const auto* clip = session.clip();
        const auto status = session.rejected() ? L"Edit rejected"
                            : session.busy()   ? L"Computing trial"
                            : clip             ? L"Trial ready"
                                               : L"Trial rejected";
        const auto color = session.rejected() ? apricot : session.busy() ? gold : clip ? mint : apricot;
        g.oval(circle({width_ - 398, 30}, 4), color);
        g.label(status, {width_ - 387, 0, 125, top}, 13, color);
        button(g, Action::reset, {width_ - 251, 13, 97, 34}, L"Reset trial");
        button(g, Action::exportCsv, {width_ - 144, 13, 126, 34}, L"Export trial CSV", clip != nullptr, 0,
               clip != nullptr);
    }

    void library(Paint& g) {
        const auto& t = session.trial;
        g.block({0, top, left, height_ - top - footer}, panel);
        g.line({left, top}, {left, height_ - footer}, rule);
        const float h = std::clamp((height_ - footer - top - 265) / 3, 83.f, 112.f);
        g.label(L"Rig library", {16, top + 6, 140, 37}, 16, ink, true);
        for (std::size_t i = 0; i < presets.size(); ++i) {
            const auto& pose = icons_[i];
            Box b{16 + 96.f * float(i % 2), top + 48 + (h + 8) * float(i / 2), 88, h};
            const bool selected = i == t.index();
            hits_.push_back({Action::rig, b, static_cast<int>(i)});
            const bool over = hover.action == Action::rig && hover.index == static_cast<int>(i);
            g.card(b, selected ? focus : over ? rule : tile, 8, selected ? lilac : rule);
            Extent box;
            box.include(pose, 0);
            const Projection p(box, {.28, .13, 1}, {b.X + 5, b.Y + 8, b.Width - 10, h - 38});
            stickFigure(g, pose, p, selected ? 0xffdfd3ff : soft, 2, true);
            if (selected) g.oval(circle({b.GetRight() - 9, b.Y + 10}, 3), lilac);
            g.centered(presets[i].name, {b.X, b.GetBottom() - 30, b.Width, 26}, 13, selected ? ink : soft);
        }
        float y = top + 3 * h + 86;
        g.line({16, y}, {left - 16, y}, rule);
        g.label(L"Movement", {16, y + 6, 170, 30}, 15, ink, true);
        constexpr std::array names{L"Walk", L"Jump", L"Leap"};
        for (int i = 0; i < 3; ++i)
            button(g, Action::movement, {16 + 63.f * i, y + 41, 58, 32}, names[i],
                   static_cast<int>(t.physics.movement) == i, i);
        button(g, Action::prop, {16, y + 85, 184, 34},
               std::format(L"{}   {}", t.controls.acting ? L"✓" : L"+", t.preset().action), t.controls.acting);
        slider(g, Action::intensity, 20, y + 134, 176, L"Intensity", 0, 1, .01, L"", t.controls.acting);
    }

    void controls(Paint& g) {
        const auto& t = session.trial;
        const float x = width_ - sidebar + 20, w = sidebar - 40;
        g.block({width_ - sidebar, top, sidebar, height_ - footer - top}, panel);
        g.line({x - 20, top}, {x - 20, height_ - footer}, rule);
        g.label(L"Trial settings", {x, top + 6, w, 37}, 16, ink, true);
        const float spacing = std::clamp((height_ - top - footer - 139) / 8, 46.f, 67.f);
        float y = top + 48;
        slider(g, Action::speed, x, y, w, L"Speed", .25, 2, .05, L"×", session.walking());
        slider(g, Action::stride, x, y += spacing, w, L"Stride", .5, 1.2, .01, L"×",
               t.physics.movement != af::Movement::jump);
        slider(g, Action::lift, x, y += spacing, w, L"Lift", .5, 1.5, .01, L"×");
        y += spacing;
        g.line({x, y}, {x + w, y}, rule);
        slider(g, Action::friction, x, y += 13, w, L"Floor friction", 0, 2, .01);
        slider(g, Action::strength, x, y += spacing, w, t.physics.muscleOnly ? L"Tension scale" : L"Motor strength", 0, 2, .01, L"×");
        slider(g, Action::gravity, x, y += spacing, w, L"Gravity", 0, 30, .01, L" m/s²", session.walking());
        slider(g, Action::load, x, y += spacing, w, L"Prop mass", .1, 5, .05, L"×", t.controls.acting);
        slider(g, Action::kick, x, y += spacing, w, L"Lateral kick", -.3, .3, .01, L" m/s");
        const auto* result = session.clip();
        g.label(result ? std::format(L"Kick at 25%  ·  {} steps", result->ticks) : L"One impulse at 25% of the trial.",
                {x, y + 48, w, 23}, 12, muted);
        if (const auto* clip = session.clip()) {
            g.label(std::format(L"{:.1f} kg total  ·  {:.2f} kg prop", clip->mass, clip->propMass),
                    {x, y + 72, w, 20}, 12, soft);
        }
    }

    void diagnostics(Paint& g, Box b) {
        g.card(b, 0xee181923, 9, rule);
        const auto* f = session.sample();
        if (!f) {
            g.centered(session.busy() ? L"Computing dynamics  ·  Showing the target"
                                      : L"Simulation rejected  ·  Showing the target  ·  Try Reset trial",
                       b, 14, gold);
            return;
        }
        auto cell = [&](int i, std::wstring_view title, std::wstring_view value, RGB32 color) {
            const float w = b.Width / 5, x = b.X + i * w;
            if (i) g.line({x, b.Y + 14}, {x, b.GetBottom() - 14}, rule);
            g.centered(title, {x, b.Y + 6, w, 21}, 12, muted);
            g.centered(value, {x, b.Y + 26, w, 26}, 14, color, true);
        };
        cell(0, L"Contacts", std::to_wstring(f->contacts), mint);
        cell(1, L"Max drift", std::format(L"{:.1f} mm", 1000 * f->trackingError), ink);
        cell(2, L"Stretch", std::format(L"{:.3f} mm", 1000 * f->maxStretch), ink);
        cell(3, L"Foot slip", std::format(L"{:.3f} m/s", f->slip), ink);
        if (session.trial.physics.muscleOnly)
            cell(4, L"Peak tension", std::format(L"{:.1f} N", f->peakTension), f->saturated ? gold : mint);
        else
            cell(4, L"Assist", std::format(L"{:.1f} N", f->assistForce), lilac);
    }

    void viewport(Paint& g) {
        const Box view{left, top, width_ - left - sidebar, height_ - top - footer};
        const Box stage{left + 12, top + 70, view.Width - 24, view.Height - 193};
        hits_.push_back({Action::orbit, view});
        g.clip(view);
        g.gradient(view, 0xff242735, 0xff1d202e);
        const Projection projection(bounds_, orbit, stage);
        const auto& ref = session.reference(session.frame);
        const auto* f = session.sample();
        const double dx = (f && !session.authored ? session.clip()->travel : ref.travel) * session.phase();
        projection.grid(g, dx);
        if (!f || session.authored) {
            drawSkeleton(g, projection, ref, 0, session.trial.controls.species);
        } else {
            if (session.ghost) stickFigure(g, ref, projection, 0xb4c4a4ff, 2.2f, false);
            drawSkeleton(g, projection, f->pose, dx, session.trial.controls.species);
            if (session.forces) drawForce(g, projection, *f, dx, session.clip()->mass);
        }
        const float start = left + 16, end = view.GetRight() - 16;
        button(g, Action::target, {start, top + 15, 73, 31}, L"Target", session.authored);
        button(g, Action::assisted, {start + 79, top + 15, 83, 31}, L"Assisted",
               !session.authored && session.trial.physics.assisted);
        button(g, Action::dynamic, {start + 168, top + 15, 75, 31}, L"Motors",
               !session.authored && !session.trial.physics.assisted && !session.trial.physics.muscleOnly);
        button(g, Action::muscles, {start + 249, top + 15, 88, 31}, L"Muscles",
               !session.authored && session.trial.physics.muscleOnly);
        button(g, Action::guide, {end - 229, top + 15, 80, 31}, L"Overlay", session.ghost, 0,
               !session.authored);
        button(g, Action::forces, {end - 143, top + 15, 76, 31}, L"Forces", session.forces, 0,
               !session.authored);
        button(g, Action::fit, {end - 61, top + 15, 61, 31}, L"Fit");
        const float status = view.GetBottom() - 111;
        if (session.authored && f) {
            g.label(L"Target preview  ·  Readings below belong to the trial.",
                    {start, status, view.Width - 32, 23}, 12, gold);
        } else if (session.forces && f) {
            g.oval(circle({start + 6, status + 12}, 4), gold);
            g.label(L"Center of mass", {start + 18, status, 110, 23}, 12, soft);
            g.line({start + 132, status + 12}, {start + 145, status + 12}, mint, 2);
            g.label(L"Ground reaction", {start + 151, status, 122, 23}, 12, soft);
        }
        g.right(L"Drag to orbit   ·   Scroll to zoom", {end - 226, status, 226, 23}, 12, muted);
        diagnostics(g, {start, view.GetBottom() - 79, end - start, 61});
        g.unclip();
    }

    void timeline(Paint& g) {
        const float y = height_ - footer;
        g.block({0, y, width_, footer}, panel);
        g.line({0, y}, {width_, y}, rule);
        g.line({left, y}, {left, height_}, rule);
        button(g, Action::rewind, {14, y + 31, 31, 34}, L"|◀");
        button(g, Action::previous, {51, y + 31, 29, 34}, L"‹");
        button(g, Action::play, {86, y + 27, 43, 42}, session.playing ? L"Ⅱ" : L"▶", true);
        button(g, Action::next, {135, y + 31, 29, 34}, L"›");
        button(g, Action::loop, {170, y + 31, 32, 34}, L"↻", loop);
        g.centered(std::format(L"{:03} / {}", session.frame, af::steps), {0, y + 75, left, 27}, 17, ink, true);
        g.centered(
            std::format(L"{:.2f} s  /  {:.2f} s", session.phase() * session.duration(), session.duration()),
            {0, y + 103, left, 24}, 12, muted);

        const float x = left + 150, w = width_ - x - 33;
        const auto tx = [x, w](int i) { return x + w * i / af::steps; };
        hits_.push_back({Action::scrub, {x, y + 10, w, footer - 20}});
        g.label(L"Trial sample", {left + 17, y + 10, 122, 24}, 12, soft);
        const auto* currentSample = session.sample();
        const auto reading = [](double value) {
            return value >= 10000 ? std::format(L"{:.1f} kN", value / 1000) : std::format(L"{:.0f} N", value);
        };
        const auto floorLoad = currentSample ? reading(currentSample->groundForce.z) : L"–";
        const auto guideForce = currentSample ? reading(currentSample->assistForce) : L"–";
        g.label(L"Floor", {left + 17, y + 41, 52, 24}, 12, mint);
        g.right(floorLoad, {left + 62, y + 41, 76, 24}, 12, mint);
        g.label(L"Assist", {left + 17, y + 73, 52, 24}, 12, lilac);
        g.right(guideForce, {left + 62, y + 73, 76, 24}, 12, lilac);
        g.label(L"Loaded pads", {left + 17, y + 105, 122, 24}, 12, soft);
        for (int i = 0; i <= af::steps; i += 10) {
            g.centered(std::to_wstring(i), {tx(i) - 20, y + 10, 40, 24}, 12, muted);
            g.line({tx(i), y + 35}, {tx(i), y + 128}, rule);
        }
        for (int i = 0; i < 3; ++i)
            g.card({x, y + 39 + 32.f * i, w, 27}, 0xb3272835, 3);
        if (const auto* clip = session.clip()) {
            const auto& f = clip->frames;
            const auto graph = [&](float bottom, auto get, RGB32 color) {
                double maxLoad = 1;
                for (const auto& frame : f)
                    maxLoad = std::max(maxLoad, get(frame));
                const auto at = [&](int i) {
                    return Point{tx(i), bottom - 22.f * float(get(f.at(i)) / maxLoad)};
                };
                for (int i = 1; i <= af::steps; ++i)
                    g.line(at(i - 1), at(i), color, 1.5f);
            };
            graph(y + 64, [](const auto& frame) { return frame.groundForce.z; }, mint);
            graph(y + 96, [](const auto& frame) { return frame.assistForce; }, lilac);
            for (int i = 0; i < af::steps; ++i) {
                int k = 0;
                const auto& pose = f.at(i).pose;
                for (std::size_t j = 0; j < pose.count; ++j) {
                    const auto& pad = pose.joints[j];
                    if (!pad.foot) continue;
                    const float h = session.trial.index() < 2 ? 12.f : 6.f;
                    if (pad.planted)
                        g.block({tx(i), y + 105 + h * k, w / af::steps + .3f, h - 1}, tint(pad.name));
                    ++k;
                }
            }
            if (session.trial.kick != 0) g.line({tx(30), y + 34}, {tx(30), y + 130}, gold, 1.4f);
        }
        const float current = tx(session.frame);
        g.line({current, y + 37}, {current, y + 131}, ink, 1.8f);
        g.polygon({{current - 6, y + 31}, {current + 6, y + 31}, {current, y + 40}}, ink);
    }

  public:
    Session session;
    Orbit orbit;
    Hit hover;
    bool loop{true};

    void resetView() {
        orbit = {};
        if (session.trial.controls.species == af::Species::human) orbit.yaw = -.47;
        if (session.trial.controls.species == af::Species::dinosaur) orbit.yaw = -.38;
    }
    Dashboard() {
        resetView();
        icons_.reserve(presets.size());
        for (std::size_t i = 0; i < presets.size(); ++i) {
            af::Take take;
            af::Pose pose;
            if (!take.replace({.species = static_cast<af::Species>(i)}, {}) || !take.evaluate(.08, pose))
                throw std::runtime_error("Invalid rig");
            icons_.push_back(pose);
        }
    }

    void fit() { bounds_.fit(session); }
    Hit hit(Point p) const {
        for (auto it = hits_.rbegin(); it != hits_.rend(); ++it)
            if (it->area.Contains(p)) return *it;
        return {};
    }
    void paint(Paint& g, float width, float height) {
        hits_.clear();
        width_ = width;
        height_ = height;
        g.block({0, 0, width, height}, base);
        header(g);
        viewport(g);
        library(g);
        controls(g);
        timeline(g);
    }
};
} // namespace lab
