#pragma once

#include "help.hpp"
#include "comparison.hpp"
#include "scene.hpp"

#include <format>
#include <vector>

namespace lab {
enum class Page { trial, routes, pull, estimate, drive, pose, design };
constexpr std::array channelNames{L"+X", L"−X", L"+Y", L"−Y", L"+Z", L"−Z"};

enum class Action {
    none,
    help,
    helpTopic,
    rig,
    design,
    designName,
    designSize,
    designJoint,
    designPick,
    boneName,
    boneLength,
    boneMass,
    boneRadius,
    boneParent,
    boneOffset,
    appendBone,
    trimBone,
    grip,
    captureA,
    ghostA,
    clearA,
    movement,
    cycles,
    prop,
    assisted,
    dynamic,
    muscles,
    target,
    guide,
    forces,
    fit,
    reset,
    openProject,
    saveProject,
    travel,
    exportGlb,
    exportCsv,
    exportJointCsv,
    firstLimit,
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
    driveStrength,
    friction,
    load,
    kick,
    intensity,
    gravity,
    page,
    selectKey,
    keyJoint,
    keyStep,
    keyX,
    keyY,
    keyZ,
    resetKey,
    applyKey,
    deleteKey,
    route,
    add,
    remove,
    clear,
    presets,
    rename,
    fitRest,
    openProfile,
    saveProfile,
    origin,
    via,
    insertion,
    originFraction,
    guideFraction,
    insertionFraction,
    excitation,
    onset,
    release,
    capacity,
    response,
    slack,
    stiffness,
    damping,
    muscleMass,
    fibreLength,
    pennation,
    stress,
    resetEstimate,
    applyEstimate,
    point,
    monitor,
    channel,
    localScale,
    responseMs,
    resetDrive
};

struct Hit {
    Action action{};
    Box area{};
    int index{};
    double low{}, high{}, increment{};
    double units{1};
    bool number{};
    bool slider() const { return increment > 0; }
    bool editsProfile() const { return action >= Action::originFraction && action <= Action::damping; }
    bool estimates() const { return action >= Action::muscleMass && action <= Action::stress; }
    bool refits() const {
        return action == Action::originFraction || action == Action::guideFraction ||
               action == Action::insertionFraction;
    }
    // Large physical ranges need considerably more resolution near zero.
    bool angle() const { return action >= Action::keyX && action <= Action::keyZ; }
    bool poseInput() const { return action == Action::keyStep || angle(); }
    bool curved() const { return high >= 100 && !poseInput(); }
    double position(double value) const {
        if (angle()) return .5 + .5 * std::cbrt(value / high);
        if (estimates() && low > 0) return std::log(value / low) / std::log(high / low);
        const double fraction = (value - low) / (high - low);
        return curved() ? std::cbrt(fraction) : fraction;
    }
    double valueAt(double fraction) const {
        const double u = std::clamp(fraction, 0., 1.);
        if (angle()) {
            const double v = u * 2 - 1;
            const auto ticks = std::round((high / increment) * v * v * v);
            return ticks == 0 ? 0 : ticks * increment;
        }
        if (estimates() && low > 0) return std::clamp(low * std::pow(high / low, u), low, high);
        const double ticks = std::round((high - low) * (curved() ? u * u * u : u) / increment);
        return std::clamp(low + ticks * increment, low, high);
    }
};

inline double& parameter(Session& s, Action control) {
    auto& trial = s.trial;
    switch (control) {
    case Action::speed:
        return trial.speed;
    case Action::stride:
        return trial.controls.stride;
    case Action::lift:
        return trial.controls.lift;
    case Action::strength:
        return trial.physics.muscleOnly ? trial.tensionScale : trial.physics.strength;
    case Action::driveStrength:
        return trial.physics.strength;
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
    case Action::keyX:
        return s.keyEdit.degrees.x;
    case Action::keyY:
        return s.keyEdit.degrees.y;
    case Action::keyZ:
        return s.keyEdit.degrees.z;
    case Action::originFraction:
        return s.edits.route().origin.fraction;
    case Action::guideFraction:
        return s.edits.route().guide.fraction;
    case Action::insertionFraction:
        return s.edits.route().insertion.fraction;
    case Action::excitation:
        return s.edits.route().excitation;
    case Action::onset:
        return s.edits.route().onset;
    case Action::release:
        return s.edits.route().release;
    case Action::capacity:
        return s.edits.route().capacity;
    case Action::response:
        return s.edits.route().activationTime;
    case Action::slack:
        return s.edits.route().restLength;
    case Action::stiffness:
        return s.edits.route().stiffness;
    case Action::damping:
        return s.edits.route().damping;
    case Action::muscleMass:
        return s.estimate.input.massKg;
    case Action::fibreLength:
        return s.estimate.input.fibreM;
    case Action::pennation:
        return s.estimate.input.pennationDeg;
    case Action::stress:
        return s.estimate.input.stressPa;
    case Action::localScale:
        return s.edits.condition.scale;
    case Action::responseMs:
        return s.edits.condition.responseMs;
    default:
        throw std::logic_error("Unexpected parameter");
    }
}

inline double readParameter(Session& session, Action action) {
    return action == Action::keyStep ? session.poseStep() : parameter(session, action);
}

class Dashboard {
    std::vector<Hit> hits_;
    std::vector<af::Pose> icons_;
    static constexpr float top = 60, left = 216, sidebar = 252, footer = 148;
    float width_{}, height_{};
    Extent bounds_;
    bool helpOpen_{};
    int topic_{}, wheel_{};
    static constexpr int topicCount = static_cast<int>(std::size(helpTopics));

    void button(Paint& g, Action id, Box b, std::wstring_view title, bool active = false, int index = 0,
                bool enabled = true) {
        if (enabled) hits_.push_back({id, b, index});
        const bool over = enabled && id == hover.action && hover.index == index;
        g.card(b, active ? focus : over ? rule : tile, 6, active ? 0x9ab79cff : 0);
        g.centered(title, b, 13, !enabled ? muted : active ? lilac : ink, active);
    }

    void slider(Paint& g, Action id, float x, float y, float w, std::wstring_view title, double low,
                double high, double increment, std::wstring_view suffix = L"", bool enabled = true,
                double units = 1) {
        const double value = readParameter(session, id);
        Hit hit{id, {x, y + 20, w, 24}, 0, low, high, increment, units};
        const Box number{x + w - 106, y, 106, 20};
        if (enabled) {
            hits_.push_back(hit);
            hit.number = true;
            hit.area = number;
            hits_.push_back(hit);
        }
        const auto tint = enabled ? lilac : muted;
        g.label(title, {x, y, w - number.Width, 20}, 13, enabled ? ink : muted);
        if (enabled && hover.action == id && hover.number) g.card(number, tile);
        const auto reading = id == Action::keyStep ? std::to_wstring(session.poseStep())
                             : hit.estimates()     ? std::format(L"{:.6g}{}", value * units, suffix)
                                                   : std::format(L"{:.2f}{}", value * units, suffix);
        g.right(!enabled && id == Action::guideFraction ? L"–" : reading, number, 13, tint);
        const float pos = x + w * static_cast<float>(hit.position(value));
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
        const bool compact = width_ < 1320;
        if (!compact) g.label(L"Physics Lab", {211, 0, 135, top}, 15, soft);
        const float x = compact ? 203.f : 690.f;
        const bool changed = session.trial.changed || session.edits.changed;
        button(g, Action::openProject, {x, 13, compact ? 66.f : 99.f, 34},
               compact ? L"Open" : L"Open project", false, 0, !session.busy());
        button(g, Action::saveProject, {x + (compact ? 72.f : 106.f), 13, compact ? 72.f : 99.f, 34},
               compact ? (changed ? L"Save •" : L"Save") : (changed ? L"Save project •" : L"Save project"),
               changed, 0, session.clip() && !session.busy());
        button(g, Action::page, {356, 13, 128, 34},
               session.edits.changed ? L"Muscle editor •" : L"Muscle editor", musclePage(),
               static_cast<int>(musclePage() ? Page::trial : Page::routes));
        const bool canRepeat = session.trial.canRepeat();
        g.label(L"Cycles", {495, 0, 46, top}, 13, canRepeat ? ink : muted);
        for (int i = 1; i <= af::max_walk_cycles; ++i)
            button(g, Action::cycles, {541 + 26.f * (i - 1), 15, 23, 30}, std::to_wstring(i),
                   canRepeat && i == session.trial.cycles(), i, canRepeat);
        const auto* clip = session.clip();
        const auto status = session.opening()  ? L"Opening project"
                            : session.rejected() ? L"Edit rejected"
                            : session.busy()   ? L"Computing trial"
                            : clip             ? L"Trial ready"
                                               : L"Trial rejected";
        const auto color = session.rejected() ? apricot : session.busy() ? gold : clip ? mint : apricot;
        // At the smallest logical width make room for Help and keep the
        // full trial status visible while a computation is pending.
        const bool tight = width_ < (compact ? 1160 : 1390);
        const float dot = width_ - (tight ? 335 : 398);
        button(g, Action::help, {dot - (tight ? 66 : 80), 13, tight ? 53.f : 67.f, 34},
               tight ? L"Help" : L"Help   F1");
        g.oval(circle({dot, 30}, 4), color);
        g.label(status, {dot + 11, 0, tight ? 110.f : 125.f, top}, 13, color);
        const bool ready = clip && !session.busy();
        button(g, Action::exportGlb, {width_ - (tight ? 210 : 251), 13, tight ? 84.f : 97.f, 34},
               L"Export GLB", ready, 0, ready);
        button(g, Action::exportCsv, {width_ - (tight ? 119 : 144), 13, tight ? 101.f : 126.f, 34},
               tight ? L"Export CSV" : L"Export trial CSV", false, 0, ready);
    }

    void helpPanel(Paint& g) {
        // The editor remains visible through the scrim but owns no hits.
        hits_.clear();
        g.block({0, 0, width_, height_}, 0xb3090a11);
        constexpr float w = 986, h = 666, sidebarWidth = 238;
        const float x = (width_ - w) / 2, y = (height_ - h) / 2;
        const float body = x + sidebarWidth + 32, right = x + w - 32;
        const float nav = x + 14;
        const auto& topic = helpTopics[topic_];
        g.card({x, y + 6, w, h}, 0x5e000000, 14);
        g.card({x, y, w, h}, panel, 14, 0xff47495d);
        g.line({x + sidebarWidth, y + 1}, {x + sidebarWidth, y + h - 1}, rule);
        g.ring(circle({x + 36, y + 47}, 13), lilac, 2);
        g.centered(L"?", {x + 23, y + 32, 26, 28}, 17, lilac, true);
        g.label(L"Physics Lab Help", {x + 60, y + 26, 168, 40}, 18, ink, true);
        for (int i = 0; i < topicCount; ++i) {
            const Box row{nav, y + 90 + i * 45.f, sidebarWidth - 28, 39};
            hits_.push_back({Action::helpTopic, row, i});
            const bool active = topic_ == i;
            const bool over = hover.action == Action::helpTopic && hover.index == i;
            if (active || over) g.card(row, active ? focus : tile, 7);
            g.label(std::format(L"{:02}", i + 1), {nav + 12, row.Y, 29, row.Height}, 13,
                    active ? lilac : muted);
            g.label(helpTopics[i].name, {nav + 43, row.Y, row.Width - 51, row.Height},
                    15, active ? lilac : ink, active);
        }
        g.label(topic.title, {body, y + 25, right - body - 128, 43}, 25, ink, true);
        button(g, Action::help, {right - 108, y + 30, 108, 33}, L"Close   Esc");
        g.paragraph(topic.intro, {body, y + 77, right - body, 46}, 16, soft);
        g.line({body, y + 128}, {right, y + 128}, rule);
        int number = 0;
        for (const auto& step : topic.steps) {
            const float topY = y + 150 + number * 108.f;
            const float textX = body + 46;
            g.oval(circle({body + 15, topY + 15}, 15), 0xff203a40);
            g.centered(std::to_wstring(++number), {body, topY, 30, 29}, 15, mint, true);
            g.label(step.title, {textX, topY, right - textX, 29}, 17, ink, true);
            g.paragraph(step.text, {textX, topY + 32, right - textX, 71}, 16, soft);
        }
        const float footerY = y + h - 73;
        g.line({x + 1, footerY}, {x + w - 1, footerY}, rule);
        g.label(std::format(L"Topic {} of {}", topic_ + 1, topicCount),
                {x + 27, footerY, 170, 73}, 14, lilac, true);
        g.label(L"Arrow keys or scroll to change topics", {body, footerY, 360, 73}, 14, soft);
        button(g, Action::helpTopic, {right - 240, footerY + 19, 114, 35}, L"‹   Previous",
               false, topic_ - 1, topic_ > 0);
        button(g, Action::helpTopic, {right - 115, footerY + 19, 115, 35}, L"Next   ›",
               true, topic_ + 1, topic_ + 1 < topicCount);
    }

    void library(Paint& g) {
        const auto& t = session.trial;
        g.block({0, top, left, height_ - top - footer}, panel);
        g.line({left, top}, {left, height_ - footer}, rule);
        const float h = std::clamp((height_ - footer - top - 265) / 3, 83.f, 112.f);
        const auto label = t.controls.design ? L"Edit rig" : session.hasCustom() ? L"Custom  ▾" : L"+ Create rig";
        button(g, Action::design, {16, top + 9, 94, 30}, label, bool(t.controls.design), 0, !session.busy());
        button(g, Action::page, {115, top + 9, 85, 30}, L"Pose keys", page == Page::pose,
               static_cast<int>(page == Page::pose ? Page::trial : Page::pose), session.walking());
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
        g.label(L"Movement", {16, y + 6, 96, 30}, 15, ink, true);
        button(g, Action::reset, {115, y + 7, 85, 28}, L"Reset trial");
        constexpr std::array names{L"Walk", L"Jump", L"Leap"};
        for (int i = 0; i < 3; ++i)
            button(g, Action::movement, {16 + 63.f * i, y + 41, 58, 32}, names[i],
                   static_cast<int>(t.physics.movement) == i, i);
        button(g, Action::prop, {16, y + 85, 184, 34},
               std::format(L"{}   {}", t.controls.acting ? L"✓" : L"+", t.preset().action),
               t.controls.acting);
        slider(g, Action::intensity, 20, y + 134, 176, L"Intensity", 0, 1, .01, L"", t.controls.acting);
    }

    std::wstring pointName(std::size_t point) const {
        const auto& pose = session.reference(0);
        if (!point) return L"Choose a joint";
        return point == pose.count ? L"Prop grip" : wide(pose.joints.at(point).name);
    }

    void driveEditor(Paint& g, float x, float w) {
        const auto& c = session.edits.condition;
        if (!session.trial.physics.muscleOnly) {
            g.label(L"Inspect the generated cables", {x, 156, w, 22}, 14, ink, true);
            g.label(L"Run a muscle-driven trial to edit", {x, 187, w, 22}, 13, soft);
            g.label(L"their force limits and response.", {x, 209, w, 22}, 13, soft);
            button(g, Action::muscles, {x, 249, w, 33}, L"Run with muscles", true);
            return;
        }
        button(g, Action::point, {x, 147, w, 30}, L"Edit · " + pointName(c.point) + L"  ▾");
        button(g, Action::channel, {x, 183, w, 30},
               c.channel < 0 ? L"All six channels  ▾"
                             : std::format(L"Channel {}  ▾", channelNames.at(c.channel)),
               false, 0, c.point != 0);
        slider(g, Action::localScale, x, 220, w, L"Local capacity", 0, 1, .01, L"%", c.point != 0, 100);
        slider(g, Action::strength, x, 265, w, L"All capacities", 0, 2, .01, L"×");
        slider(g, Action::responseMs, x, 310, w, L"All responses", 1, 50, .1, L" ms");
        const auto watched = session.monitorPoint();
        button(g, Action::monitor, {x, 354, w, 28}, L"Monitor · " + pointName(watched) + L"  ▾");
        if (const auto readings = session.monitoredChannels()) {
            for (std::size_t i = 0; i < channelNames.size(); ++i) {
                const auto a = readings->activation[i];
                const float y = 386 + 17 * static_cast<float>(i);
                const bool reduced = watched == c.point && c.scale < 1 &&
                                     (c.channel < 0 || static_cast<std::size_t>(c.channel) == i);
                const auto color = reduced ? apricot : mint;
                g.label(channelNames[i], {x, y, 24, 17}, 12, color, true);
                g.card({x + 26, y + 5, 53, 6}, rule, 3);
                g.card({x + 26, y + 5, 53 * static_cast<float>(a), 6}, color, 3);
                g.right(std::format(L"{:.1f}%", 100 * a), {x + 81, y, 47, 17}, 12, color);
                g.right(std::format(L"{:.1f} N", readings->tension[i]), {x + 129, y, w - 129, 17}, 12);
            }
        } else {
            g.centered(L"No interval at this sample", {x, 386, w, 88}, 13, soft);
        }
        const auto first = session.firstLimitFrame();
        button(g, Action::firstLimit, {x, 492, 115, 29},
               first ? std::format(L"First limit · {}", first) : L"First limit", false, 0, first != 0);
        button(g, Action::resetDrive, {x + 121, 492, w - 121, 29}, L"Reset drive");
        const bool ready = session.canExportJoint() && !session.busy();
        button(g, Action::exportJointCsv, {x, 526, w, 29}, L"Export joint CSV", ready, 0, ready);
    }

    void estimateEditor(Paint& g, float x, float w) {
        const auto& estimate = session.estimate;
        g.label(estimate.matched ? L"Illustrative anatomy values" : L"Generic example for custom route",
                {x, 184, w, 22}, 13, soft);
        slider(g, Action::muscleMass, x, 212, w, L"Muscle mass", .000001, 1e4, .000001, L" kg");
        slider(g, Action::fibreLength, x, 257, w, L"Fibre length", .0001, 100, .0001, L" mm", true, 1000);
        slider(g, Action::pennation, x, 302, w, L"Pennation", 0, 89.99, .01, L"°");
        slider(g, Action::stress, x, 347, w, L"Fibre stress", 1, 1e7, 1, L" kPa", true, .001);
        af::MuscleEstimate output;
        const bool valid = af::estimateMuscle(estimate.input, output);
        g.card({x, 396, w, 82}, tile, 7);
        const auto row = [&](float y, std::wstring_view label, std::wstring_view text, RGB32 color) {
            g.label(label, {x + 10, y, 92, 22}, 13, soft);
            g.right(text, {x + 99, y, w - 109, 22}, 13, color, true);
        };
        if (valid) {
            row(402, L"Fibre area", std::format(L"{:.5g} cm²", output.areaM2 * 1e4), ink);
            row(426, L"Axial force", std::format(L"{:.6g} N", output.forceN), mint);
        } else {
            g.centered(std::format(L"Force exceeds {:.0f} N", af::max_muscle_capacity), {x, 401, w, 46}, 13,
                       gold);
        }
        row(450, L"Current limit", std::format(L"{:.6g} N", session.edits.route().capacity), lilac);
        g.label(L"Only the applied force is saved.", {x, 482, w, 22}, 12, soft);
        button(g, Action::resetEstimate, {x, 510, 86, 30}, L"Reset");
        button(g, Action::applyEstimate, {x + 92, 510, w - 92, 30}, L"Apply force", valid, 0, valid);
    }

    void editor(Paint& g, float x, float w) {
        const auto& profile = session.edits.profile;
        const auto& rig = profile.rig;
        g.label(L"Muscles", {x, top + 6, w, 37}, 16, ink, true);
        button(g, Action::page, {x + w - 72, 69, 72, 28}, L"‹ Trial", false, static_cast<int>(Page::trial));
        constexpr std::array names{L"Route", L"Pull", L"Estimate", L"Drive"};
        constexpr std::array widths{50.f, 38.f, 66.f, 46.f};
        float offset = x;
        for (std::size_t i = 0; i < names.size(); ++i) {
            const int tab = static_cast<int>(i) + 1;
            button(g, Action::page, {offset, 108, widths[i], 30}, names[i], static_cast<int>(page) == tab,
                   tab);
            offset += widths[i] + 4;
        }
        const float bottom = height_ - footer - 48;
        button(g, Action::openProfile, {x, bottom, 103, 32}, L"Load profile");
        button(g, Action::saveProfile, {x + 109, bottom, 103, 32}, L"Save profile", session.edits.changed);
        if (page == Page::drive) {
            driveEditor(g, x, w);
            return;
        }
        if (!rig.count) {
            g.label(L"No authored routes", {x, 163, w, 28}, 15, ink, true);
            g.label(L"Connect two bones, then set", {x, 194, w, 22}, 13, soft);
            g.label(L"excitation in Pull to apply force.", {x, 216, w, 22}, 13, soft);
            button(g, Action::presets, {x, 258, w, 34}, L"Load presets", true);
            button(g, Action::presets, {x, 300, w, 34}, L"Load anatomy", false, 1);
            button(g, Action::add, {x, 342, w, 34}, L"Add one route");
            return;
        }
        const auto i = session.edits.selected;
        button(g, Action::route, {x, 147, w - 69, 30},
               std::format(L"{} · {}  ▾", i + 1, wide(profile.names[i])));
        button(g, Action::rename, {x + w - 64, 147, 64, 30}, L"Rename");
        if (page == Page::estimate) {
            estimateEditor(g, x, w);
            return;
        }
        if (page == Page::pull) {
            slider(g, Action::excitation, x, 187, w, L"Excitation", 0, 1, .01, L"%", true, 100);
            slider(g, Action::onset, x, 232, w, L"Start", 0, 1, .01, L"%", true, 100);
            slider(g, Action::release, x, 277, w, L"Release", 0, 1, .01, L"%", true, 100);
            slider(g, Action::capacity, x, 322, w, L"Capacity", 0, af::max_muscle_capacity, .01, L" N");
            slider(g, Action::response, x, 367, w, L"Response", af::min_activation_time,
                   af::max_activation_time, .001, L" ms", true, 1000);
            slider(g, Action::slack, x, 412, w, L"Slack", af::min_muscle_length, af::max_muscle_length,
                   .00001, L" mm", true, 1000);
            slider(g, Action::stiffness, x, 457, w, L"Stiffness", 0, af::max_muscle_stiffness, .01, L" N/m");
            slider(g, Action::damping, x, 502, w, L"Damping", 0, af::max_muscle_damping, .01, L" Ns/m");
            return;
        }
        button(g, Action::add, {x, 184, 63, 30}, L"+ Add", false, 0, rig.count < af::max_muscles);
        button(g, Action::remove, {x + 68, 184, 72, 30}, L"Remove");
        button(g, Action::clear, {x + 145, 184, 67, 30}, L"Clear all");
        const auto site = [&](float y, std::wstring_view label, RGB32 color, Action joint, Action fraction,
                              af::MuscleAnchor anchor) {
            g.oval(circle({x + 5, y + 15}, 4), color);
            g.label(label, {x + 15, y, 57, 30}, 13, soft);
            const auto name = anchor.joint < 0 ? L"No guide" : pointName(anchor.joint);
            button(g, joint, {x + 75, y, w - 75, 30}, name + L"  ▾");
            slider(g, fraction, x, y + 34, w, L"From parent", 0, 1, .01, L"%", anchor.joint > 0, 100);
        };
        const auto& m = rig.muscles[i];
        site(230, L"Origin", mint, Action::origin, Action::originFraction, m.origin);
        site(320, L"Guide", gold, Action::via, Action::guideFraction, m.guide);
        site(410, L"Insertion", apricot, Action::insertion, Action::insertionFraction, m.insertion);
        button(g, Action::fitRest, {x, 510, 45, 30}, L"Refit");
        button(g, Action::presets, {x + 50, 510, 59, 30}, L"Presets");
        button(g, Action::presets, {x + 114, 510, 98, 30}, L"Load anatomy", false, 1);
    }

    void poseEditor(Paint& g, float x, float w) {
        const auto& edit = session.keyEdit;
        const auto& keys = session.trial.keys;
        const bool ready = session.canEditPose();
        const bool existing = session.hasPoseKey();
        const bool room = existing || keys.size() < af::max_keys;
        const bool preview = edit.changed();
        const auto& joint = session.reference(0).joints.at(edit.joint);
        g.label(L"Pose keys", {x, top + 6, w, 37}, 16, ink, true);
        button(g, Action::page, {x + w - 72, 69, 72, 28}, L"‹ Trial", false, static_cast<int>(Page::trial));
        button(g, Action::selectKey, {x, 108, w, 30},
               std::format(L"Select key  ·  {} / {}   ▾", keys.size(), af::max_keys), false, 0,
               ready && !keys.empty());
        g.label(L"Joint", {x, 146, 42, 30}, 13, soft);
        button(g, Action::keyJoint, {x + 44, 146, w - 44, 30},
               (edit.joint ? L"" : L"Root · ") + wide(joint.name) + L"  ▾", false, 0, ready);
        slider(g, Action::keyStep, x, 190, w, L"Step · 0–119", 0, af::steps - 1, 1, L"", ready);
        g.line({x, 244}, {x + w, 244}, rule);
        g.label(L"Additive rotation", {x, 254, w - 70, 30}, 14, ink, true);
        button(g, Action::resetKey, {x + w - 63, 254, 63, 30}, L"Revert", false, 0, ready && preview);
        slider(g, Action::keyX, x, 292, w, L"X · Forward", -180, 180, .1, L"°", ready && room);
        slider(g, Action::keyY, x, 342, w, L"Y · Left", -180, 180, .1, L"°", ready && room);
        slider(g, Action::keyZ, x, 392, w, L"Z · Up", -180, 180, .1, L"°", ready && room);
        const bool apply = ready && room && (!existing || preview);
        button(g, Action::applyKey, {x, 450, w - 101, 34}, existing ? L"Update key" : L"Add key",
               apply, 0, apply);
        button(g, Action::deleteKey, {x + w - 94, 450, 94, 34}, L"Delete key", false, 0,
               ready && existing && !preview);
        g.label(!room ? L"Key limit reached" : preview ? L"Preview only" :
                existing ? L"Key at this step" : L"Interpolated angles",
                {x, 498, w, 22}, 13, !room || preview ? gold : mint, true);
        g.label(!room ? L"Select a key to edit or delete." :
                preview ? L"Apply before changing steps." : L"Click an angle to type degrees.",
                {x, 522, w, 22}, 12, soft);
        g.label(L"Keys repeat each walk cycle.", {x, 544, w, 22}, 12, soft);
    }

    void designEditor(Paint& g, float x, float w) {
        const auto& control = session.trial.controls;
        const auto& rig = *control.design;
        const auto selected = boneIndex();
        const auto& b = rig.bones.at(selected);
        const bool custom = b.source < 0, ready = !session.busy();
        const bool anchored = af::refittedSource(control.species, b.source);
        const auto& bones = rig.bones;
        const auto field = [&](Action action, float y, std::wstring_view title, std::wstring_view value,
                               bool editable = true, int index = 0) {
            g.label(title, {x, y, 78, 30}, 13, soft);
            button(g, action, {x + 78, y, w - 78, 30}, value, false, index, ready && editable);
        };
        g.label(L"Rig designer", {x, top + 6, w, 37}, 16, ink, true);
        button(g, Action::page, {x + w - 72, 69, 72, 28}, L"‹ Trial", false, static_cast<int>(Page::trial));
        field(Action::designName, 107, L"Name", wide(rig.name));
        field(Action::designSize, 143, L"Size", std::format(L"{:.4g}×", rig.size));
        g.line({x, 184}, {x + w, 184}, rule);
        button(g, Action::designJoint, {x, 195, w - 70, 30},
               std::format(L"{} · {}  ▾", selected, wide(b.name)), true, 0, ready);
        button(g, Action::boneName, {x + w - 64, 195, 64, 30}, L"Rename", false, 0, ready);
        field(Action::boneParent, 231, L"Parent", b.parent == -1 ? L"Root" :
              wide(bones.at(b.parent).name) + (custom ? L"  ▾" : L""), custom);
        field(Action::boneMass, 267, L"Mass", std::format(L"{:.5g} kg", b.mass));
        field(Action::boneRadius, 303, L"Radius", std::format(L"{:.5g} mm", b.radius * 1000));
        if (custom) {
            field(Action::boneOffset, 339, L"X · Forward", std::format(L"{:.5g} m", b.offset.x));
            field(Action::boneOffset, 375, L"Y · Left", std::format(L"{:.5g} m", b.offset.y), true, 1);
            field(Action::boneOffset, 411, L"Z · Up", std::format(L"{:.5g} m", b.offset.z), true, 2);
        } else {
            const bool fixed = af::requiredSource(control.species, b.source);
            field(Action::boneLength, 339, L"Length", fixed ? L"From gait" :
                  std::format(L"{:.4g}×", b.scale), !fixed);
            g.paragraph(anchored ? L"The gait solves this chain. Choose the torso or a free bone to add a branch."
                       : L"Select a joint in the view or list. Add a child here, then pose it using Pose keys.",
                       {x, 381, w, 60}, 12, soft);
        }
        const bool last = selected + 1 == bones.size();
        button(g, Action::appendBone, {x, 455, 104, 32}, L"+ Add child", true, 0,
               ready && !anchored && bones.size() < af::max_joints);
        button(g, Action::trimBone, {x + 110, 455, w - 110, 32}, L"Remove", false, 0,
               ready && last && session.canTrimDesign());
        field(Action::grip, 497, L"Prop grip", wide(bones.at(rig.grip).name) + L"  ▾");
        g.label(std::format(L"{} bones  ·  {} gait", bones.size(), session.trial.preset().name),
                {x, 535, w, 23}, 13, mint, true);
        g.paragraph(custom && (!last || !session.canTrimDesign())
                        ? L"Remove the last free bone after clearing its grip, keys and pulls."
                        : L"Dimensions are before scaling. Use Save project to keep this rig.",
                    {x, 562, w, 43}, 12, soft);
    }

    void controls(Paint& g) {
        const auto& t = session.trial;
        const float x = width_ - sidebar + 20, w = sidebar - 40;
        g.block({width_ - sidebar, top, sidebar, height_ - footer - top}, panel);
        g.line({x - 20, top}, {x - 20, height_ - footer}, rule);
        if (page == Page::design && t.controls.design) {
            designEditor(g, x, w);
            return;
        }
        if (page == Page::pose && session.walking()) {
            poseEditor(g, x, w);
            return;
        }
        if (musclePage()) {
            editor(g, x, w);
            return;
        }
        g.label(L"Trial settings", {x, top + 6, 110, 37}, 16, ink, true);
        button(g, Action::travel, {x + w - 99, top + 9, 99, 30}, L"Root motion", t.travel);
        const int rows = t.physics.muscleOnly ? 9 : 8;
        const float spacing = std::clamp((height_ - top - footer - 125) / rows, 46.f, 67.f);
        float y = top + 48;
        slider(g, Action::speed, x, y, w, L"Speed", .25, 2, .05, L"×", session.walking());
        slider(g, Action::stride, x, y += spacing, w, L"Stride", .5, 1.2, .01, L"×",
               t.physics.movement != af::Movement::jump);
        slider(g, Action::lift, x, y += spacing, w, L"Lift", .5, 1.5, .01, L"×");
        y += spacing;
        g.line({x, y}, {x + w, y}, rule);
        slider(g, Action::friction, x, y += 13, w, L"Floor friction", 0, 2, .01);
        slider(g, Action::driveStrength, x, y += spacing, w, L"Drive strength", 0, 2, .01, L"×");
        if (t.physics.muscleOnly)
            slider(g, Action::strength, x, y += spacing, w, L"Tension scale", 0, 2, .01, L"×");
        slider(g, Action::gravity, x, y += spacing, w, L"Gravity", 0, 30, .01, L" m/s²", session.walking());
        slider(g, Action::load, x, y += spacing, w, L"Prop mass", .1, 5, .05, L"×", t.controls.acting);
        slider(g, Action::kick, x, y += spacing, w, L"Lateral kick", -.3, .3, .01, L" m/s");
        const auto* result = session.clip();
        g.label(result ? std::format(L"Kick at 25%  ·  {} steps", result->ticks)
                       : L"One impulse at 25% of the trial.",
                {x, y + 48, w, 23}, 12, muted);
        if (const auto* clip = session.clip()) {
            g.label(std::format(L"{:.1f} kg total  ·  {:.2f} kg prop", clip->mass, clip->propMass),
                    {x, y + 72, w, 20}, 12, soft);
        }
    }

    bool showingRoute() const {
        return (page == Page::routes || page == Page::pull || page == Page::estimate) &&
               session.edits.profile.rig.count;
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
        const bool showLimit = page == Page::drive && f->limitTick;
        const int count = showingRoute() ? 6 : showLimit ? 4 : 5;
        auto cell = [&](int i, std::wstring_view title, std::wstring_view value, RGB32 color) {
            const float w = b.Width / count, x = b.X + i * w;
            if (i) g.line({x, b.Y + 14}, {x, b.GetBottom() - 14}, rule);
            g.centered(title, {x, b.Y + 6, w, 21}, 12, muted);
            g.centered(value, {x, b.Y + 26, w, 26}, 14, color, true);
        };
        if (showingRoute()) {
            const auto& sample = f->muscles.at(session.edits.selected);
            if (sample.length <= 0) {
                g.centered(L"No muscle measurements at the initial pose. Advance one sample.", b, 13, soft);
                return;
            }
            cell(0, L"Tension", std::format(L"{:.1f} N", sample.tension), gold);
            cell(1, L"Activation", std::format(L"{:.1f}%", 100 * sample.activation), mint);
            cell(2, L"Length", std::format(L"{:.1f} mm", 1000 * sample.length), ink);
            cell(3, L"Length rate", std::format(L"{:.2f} m/s", sample.rate), ink);
            cell(4, L"Moment arm", std::format(L"{:.1f} mm", 1000 * af::length(sample.momentArm)), ink);
            cell(5, L"Tick work", std::format(L"{:.3g} J", sample.work), ink);
            return;
        }
        if (showLimit) {
            const auto& limit = f->limit;
            cell(0, std::format(L"First limit · tick {}", f->limitTick),
                 std::format(L"{} {}", pointName(limit.point), channelNames.at(limit.channel)), gold);
            cell(1, std::format(L"{} loaded pads", f->limitPads),
                 limit.reason == af::DriveBound::capacity ? L"Capacity" : L"Response", apricot);
            cell(2, L"Requested / available",
                 std::format(L"{:.0f} / {:.0f} N", limit.requested, limit.available), ink);
            cell(3, L"Missed axis force", std::format(L"{:.2f} N", limit.missed), gold);
            return;
        }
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
        const Box stage{left + 12, top + 91, view.Width - 24, view.Height - 214};
        hits_.push_back({Action::orbit, view});
        g.clip(view);
        g.gradient(view, 0xff242735, 0xff1d202e);
        const Projection projection(bounds_, orbit, stage);
        const auto& ref = session.reference(session.frame);
        const auto* f = session.sample();
        const double dx = session.trialOffset(session.frame);
        const double target = session.targetOffset(session.frame);
        projection.grid(g, dx);
        const bool editing = page == Page::pose && session.walking();
        af::Pose proposed;
        const bool preview = editing && session.previewPose(proposed);
        const auto difference = comparison.compare(session.clip(), session.frame);
        if (comparison.visible && difference && !preview && !session.authored)
            stickFigure(g, comparison.pose(session.frame), projection, 0xc060ded6, 2.5f, true, dx);
        if (preview) {
            stickFigure(g, ref, projection, 0xb4c4a4ff, 2.2f, false, target);
            drawSkeleton(g, projection, proposed, target, session.trial.controls.species);
        } else if (!f || session.authored) {
            drawSkeleton(g, projection, ref, target, session.trial.controls.species);
        } else {
            if (session.ghost) stickFigure(g, ref, projection, 0xb4c4a4ff, 2.2f, false, target);
            drawSkeleton(g, projection, f->pose, dx, session.trial.controls.species);
            if (session.forces) drawForce(g, projection, *f, dx, session.clip()->mass);
        }
        if (editing) {
            const bool physical = !preview && f && !session.authored;
            const auto& pose = preview ? proposed : physical ? f->pose : ref;
            const auto& joint = pose.joints.at(session.keyEdit.joint);
            const auto at = projection.project(joint.position - Vec3{physical ? dx : target, 0, 0});
            g.ring(circle(at, std::max(9.f, 5 + projection.size(joint.radius))), gold, 2);
        }
        if (page == Page::design && session.trial.controls.design) {
            const bool physical = f && !session.authored;
            const auto& pose = physical ? f->pose : ref;
            for (std::size_t i = 0; i < pose.count; ++i) {
                const auto& joint = pose.joints[i];
                const auto p = projection.project(joint.position - Vec3{physical ? dx : target, 0, 0});
                if (!session.busy() && view.Contains(p) && p.Y > top + 88 && p.Y < view.GetBottom() - 111)
                    hits_.push_back({Action::designPick, circle(p, 9), static_cast<int>(i)});
                if (boneIndex() == i)
                    g.ring(circle(p, std::max(9.f, 5 + projection.size(joint.radius))), gold, 2);
            }
        }
        if (showingRoute()) {
            const bool simulated = f && !session.authored;
            const auto tension = simulated ? f->muscles.at(session.edits.selected).tension : 0;
            drawRoute(g, projection, simulated ? f->pose : ref, simulated ? dx : target,
                      session.edits.route(), tension);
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
        const bool saved = comparison.captured();
        button(g, Action::captureA, {start, top + 52, 84, 29}, saved ? L"Replace A" : L"Capture A",
               false, 0, f && !preview && !session.authored && !session.busy());
        if (saved) {
            button(g, Action::ghostA, {start + 90, top + 52, 78, 29}, L"Ghost A", comparison.visible,
                   0, difference.has_value() && !preview && !session.authored);
            button(g, Action::clearA, {start + 174, top + 52, 65, 29}, L"Clear A");
            const Box label{start + 250, top + 52, end - start - 250, 29};
            if (!difference || session.authored || preview) {
                g.label(session.busy() ? L"A retained during simulation" : session.authored || preview ?
                        L"Choose a drive to compare" : L"Match A’s bones, motion and cycles", label, 13, muted);
            } else {
                const auto& d = *difference;
                g.label(std::format(L"Max {:.3g} mm   ·   COM {:.3g} mm   ·   {}",
                                    d.distance * 1000, d.center * 1000,
                                    d.distance > 0 ? wide(f->pose.joints.at(d.joint).name) : L"Aligned"),
                        label, 13, mint, true);
            }
        } else {
            g.label(L"Save a trial here to compare your next change.", {start + 96, top + 52, 338, 29},
                    12, muted);
        }
        const float status = view.GetBottom() - 111;
        if (preview) {
            g.label(L"Pose preview  ·  Trial measurements unchanged.",
                    {start, status, view.Width - 32, 23}, 12, gold);
        } else if (session.authored && f) {
            g.label(L"Target preview  ·  Readings below belong to the trial.",
                    {start, status, view.Width - 32, 23}, 12, gold);
        } else if (showingRoute()) {
            if (f && f->muscleScale < 1)
                g.label(std::format(L"Pull limited to {:.1f}%", 100 * f->muscleScale),
                        {start, status, 238, 23}, 13, gold);
            else if (f && f->muscles.at(session.edits.selected).tension > 0) {
                const auto& m = f->muscles.at(session.edits.selected);
                const auto power = -m.tension * m.rate;
                const auto torque = m.tension * af::length(m.momentArm);
                g.label(std::format(L"{}  ·  {:+.3g} W  ·  {:.3g} N·m", power > 0 ? L"Shortening" :
                                    power < 0 ? L"Lengthening" : L"Holding", power, torque),
                        {start, status, 328, 23}, 13, power < 0 ? apricot : mint, true);
            } else if (!session.frame)
                g.label(L"Step forward to measure this pull.", {start, status, 318, 23}, 12, soft);
            else if (page == Page::routes && session.edits.route().excitation == 0)
                g.label(L"Open Pull and raise excitation to apply force.", {start, status, 318, 23}, 12,
                        soft);
            else
                g.label(f ? L"No tension at this step." : L"Computing muscle response…",
                        {start, status, 318, 23}, 12, soft);
        } else if (session.forces && f) {
            g.oval(circle({start + 6, status + 12}, 4), gold);
            g.label(L"Center of mass", {start + 18, status, 110, 23}, 12, soft);
            g.line({start + 132, status + 12}, {start + 145, status + 12}, mint, 2);
            g.label(L"Ground reaction", {start + 151, status, 122, 23}, 12, soft);
        }
        if (f && !preview && !session.authored && !showingRoute() && session.clip()->floorPeak.tick) {
            const auto& peak = session.clip()->floorPeak;
            g.right(std::format(L"Peak floor {:.1f} N  ·  tick {}  ·  {:.4f} s",
                                peak.force, peak.tick, peak.seconds),
                    {end - 312, status, 312, 23}, 12, gold);
        } else {
            g.right(L"Drag to orbit   ·   Scroll to zoom", {end - 226, status, 226, 23}, 12, muted);
        }
        diagnostics(g, {start, view.GetBottom() - 79, end - start, 61});
        g.unclip();
    }

    void timeline(Paint& g) {
        const float y = height_ - footer;
        const int end = session.lastFrame();
        const int cycles = session.trial.cycles();
        g.block({0, y, width_, footer}, panel);
        g.line({0, y}, {width_, y}, rule);
        g.line({left, y}, {left, height_}, rule);
        button(g, Action::rewind, {14, y + 31, 31, 34}, L"|◀");
        button(g, Action::previous, {51, y + 31, 29, 34}, L"‹");
        button(g, Action::play, {86, y + 27, 43, 42}, session.playing ? L"Ⅱ" : L"▶", true);
        button(g, Action::next, {135, y + 31, 29, 34}, L"›");
        button(g, Action::loop, {170, y + 31, 32, 34}, L"↻", loop);
        g.centered(std::format(L"{:03} / {}", session.frame, end), {0, y + 75, left, 27}, 17, ink, true);
        g.centered(
            std::format(L"{:.2f} s  /  {:.2f} s", session.phase() * session.duration(), session.duration()),
            {0, y + 103, left, 24}, 12, muted);

        const float x = left + 150, w = width_ - x - 33;
        const auto tx = [x, w, end](int i) { return x + w * i / end; };
        hits_.push_back({Action::scrub, {x, y + 10, w, footer - 20}});
        const auto cycle = std::min(cycles, 1 + session.frame / af::steps);
        g.label(cycles > 1 ? std::format(L"Cycle {} / {}", cycle, cycles) : L"Trial sample",
                {left + 17, y + 10, 122, 24}, 12, soft);
        const auto* currentSample = session.sample();
        const auto reading = [](double value) {
            return value >= 10000 ? std::format(L"{:.1f} kN", value / 1000) : std::format(L"{:.0f} N", value);
        };
        const bool route = showingRoute();
        const auto index = session.edits.selected;
        const auto floorLoad =
            !currentSample ? L"–"
            : route        ? std::format(L"{:.1f}%", currentSample->muscles.at(index).activation * 100)
                           : reading(currentSample->groundForce.z);
        const auto guideForce = !currentSample ? L"–"
                                               : reading(route ? currentSample->muscles.at(index).tension
                                                               : currentSample->assistForce);
        g.label(route ? L"Activation" : L"Floor", {left + 17, y + 41, 68, 24}, 12, mint);
        g.right(floorLoad, {left + 62, y + 41, 76, 24}, 12, mint);
        g.label(route ? L"Tension" : L"Assist", {left + 17, y + 73, 52, 24}, 12, lilac);
        g.right(guideForce, {left + 62, y + 73, 76, 24}, 12, lilac);
        g.label(L"Loaded pads", {left + 17, y + 105, 122, 24}, 12, soft);
        // Show every seam while keeping at most fifteen intervals on the ruler.
        const int spacing = af::steps / ((12 + cycles - 1) / cycles);
        for (int i = 0; i <= end; i += spacing) {
            const bool seam = cycles > 1 && i % af::steps == 0;
            g.centered(std::to_wstring(i), {tx(i) - 20, y + 10, 40, 24}, 12, seam ? lilac : muted, seam);
            g.line({tx(i), y + 35}, {tx(i), y + 128}, rule);
        }
        for (int i = 0; i < 3; ++i) g.card({x, y + 39 + 32.f * i, w, 27}, 0xb3272835, 3);
        if (route) {
            const auto& m = session.edits.route();
            const float stride = w / cycles;
            for (int i = 0; i < cycles; ++i)
                g.block({x + stride * (i + float(m.onset)), y + 39, stride * float(m.release - m.onset), 27},
                        0x2263e1cb);
        }
        if (const auto* clip = session.clip()) {
            const auto& f = clip->frames;
            const auto graph = [&](float bottom, auto get, RGB32 color, double maxLoad = 0) {
                // Scale to the whole run so a 1% activation pulse remains visible.
                for (const auto& frame : f) maxLoad = std::max(maxLoad, get(frame));
                if (maxLoad == 0) maxLoad = 1;
                const auto at = [&](int i) {
                    return Point{tx(i), bottom - 22.f * float(get(f.at(i)) / maxLoad)};
                };
                for (int i = 1; i <= end; ++i) g.line(at(i - 1), at(i), color, 1.5f);
            };
            graph(
                y + 64,
                [=](const auto& frame) {
                    return route ? frame.muscles.at(index).activation : frame.groundForce.z;
                },
                mint, route ? 0 : clip->floorPeak.force);
            if (!route && clip->floorPeak.tick && clip->ticks > 0) {
                // Mark the actual solver interval, without moving a sampled value.
                const float at = x + w * static_cast<float>(clip->floorPeak.tick) / clip->ticks;
                g.line({at, y + 42}, {at, y + 64}, gold, 1);
                g.oval(circle({at, y + 42}, 3), gold);
            }
            graph(
                y + 96,
                [=](const auto& frame) {
                    return route ? frame.muscles.at(index).tension : frame.assistForce;
                },
                lilac);
            for (int i = 0; i < end; ++i) {
                int k = 0;
                const auto& pose = f.at(i).pose;
                for (std::size_t j = 0; j < pose.count; ++j) {
                    const auto& pad = pose.joints[j];
                    if (!pad.foot) continue;
                    const float h = session.trial.controls.species <= af::Species::dinosaur ? 12.f : 6.f;
                    if (pad.planted) {
                        const float start = std::round(tx(i));
                        g.block({start, y + 105 + h * k, std::round(tx(i + 1)) - start, h - 1},
                                tint(pad.name));
                    }
                    ++k;
                }
            }
        }
        for (int i = af::steps; i < end; i += af::steps)
            g.line({tx(i), y + 34}, {tx(i), y + 130}, 0x90b79cff, 1.2f);
        if (!session.trial.keys.empty()) {
            std::array<RGB32, af::steps> keyed{};
            for (const auto& key : session.trial.keys) {
                auto& color = keyed.at(key.step);
                if (!color) color = lilac;
                if (page == Page::pose && key.joint == session.keyEdit.joint) color = gold;
            }
            for (int i = 0; i < end; ++i) {
                if (!keyed[i % af::steps]) continue;
                const auto cx = tx(i);
                g.polygon({{cx, y + 130}, {cx - 4, y + 135}, {cx, y + 140}, {cx + 4, y + 135}},
                          keyed[i % af::steps]);
            }
        }
        if (session.trial.kick != 0) g.line({tx(end / 4), y + 34}, {tx(end / 4), y + 130}, gold, 1.4f);
        const float current = tx(session.frame);
        g.line({current, y + 37}, {current, y + 131}, ink, 1.8f);
        g.polygon({{current - 6, y + 31}, {current + 6, y + 31}, {current, y + 40}}, ink);
    }

  public:
    Session session;
    Comparison comparison;
    Page page{Page::trial};
    Orbit orbit;
    std::size_t selectedBone{2};
    std::size_t boneIndex() const {
        const auto& design = session.trial.controls.design;
        return design && selectedBone < design->bones.size() ? selectedBone : 2;
    }
    Hit hover;
    bool loop{true};

    bool helpOpen() const noexcept { return helpOpen_; }
    int helpTopic() const noexcept { return topic_; }
    void toggleHelp() {
        helpOpen_ = !helpOpen_;
        wheel_ = 0;
        // Do not reuse hits from the previous layer before the next paint.
        hits_.clear();
        hover = {};
    }
    void selectTopic(int index) {
        if (!helpOpen_) return;
        topic_ = std::clamp(index, 0, topicCount - 1);
        hover = {};
    }
    void scrollHelp(int delta) {
        wheel_ += delta;
        if (const int steps = wheel_ / WHEEL_DELTA) selectTopic(topic_ - steps);
        wheel_ %= WHEEL_DELTA;
    }
    bool helpKey(WPARAM key, bool repeat) {
        if (key == VK_F1 || (helpOpen_ && key == VK_ESCAPE)) {
            if (!repeat) toggleHelp();
            return true;
        }
        if (!helpOpen_) return false;
        switch (key) {
        case VK_HOME: selectTopic(0); break;
        case VK_END: selectTopic(topicCount - 1); break;
        case VK_LEFT:
        case VK_UP:
        case VK_PRIOR: selectTopic(topic_ - 1); break;
        case VK_RIGHT:
        case VK_DOWN:
        case VK_NEXT: selectTopic(topic_ + 1); break;
        }
        return true; // Consume all other editor shortcuts while modal.
    }

    bool musclePage() const { return page >= Page::routes && page <= Page::drive; }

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

    void fit() {
        bounds_.fit(session);
        if (comparison.visible && comparison.matches(session.clip())) {
            for (int i = 0; i <= session.lastFrame(); ++i)
                bounds_.include(comparison.pose(i), session.trialOffset(i));
        }
    }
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
        if (helpOpen_) helpPanel(g);
    }
};
} // namespace lab
