#include <af/take.hpp>
#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

void checkCurves() {
    using namespace af;
    Take take;
    // Unequal intervals, a passing pose on the seam, reversals and a
    // held axis. Supply them out of order with an unrelated channel.
    const std::array track{Key{1, 0, {20, 20, -5}}, Key{1, 15, {35, 5, 10}},
                           Key{1, 45, {95, 5, -10}}, Key{1, 95, {-5, 45, -5}}};
    const Key held{2, 13, {-30, 0, 40}};
    const std::array keys{track[2], held, track[0], track[3], track[1]};
    require(take.replace({}, keys), "uneven track");
    const auto at = [&](double step) { return take.angles(1, step / steps); };
    for (std::size_t i = 0; i < track.size(); ++i) {
        const auto& a = track[i];
        const auto& b = track[(i + 1) % track.size()];
        auto prior = at(a.step);
        require(length(prior - a.degrees) == 0, "changed keyed pose");
        for (int sample = 1; sample <= 256; ++sample) {
            const double step = a.step + ((b.step ? b.step : steps) - a.step) * sample / 256.0;
            const auto p = at(step);
            const auto between = [](double x, double from, double to) {
                return x >= std::min(from, to) && x <= std::max(from, to);
            };
            require(between(p.x, prior.x, b.degrees.x) && between(p.y, prior.y, b.degrees.y) &&
                    between(p.z, prior.z, b.degrees.z), "curve reversed or overshot");
            require(length(take.angles(2, step / steps) - held.degrees) == 0, "single key drifted");
            prior = p;
        }
    }
    constexpr double h = 1e-5;
    // At step 15 the X slopes are 1 and 2 degrees per step over 15 and
    // 30 steps. Their weighted harmonic mean is 9/7. Y holds and Z turns.
    const auto checkSpeed = [&](int step, Vec3 expected) {
        const auto left = (at(step) - at((step ? step : steps) - h)) / h;
        const auto right = (at(step + h) - at(step)) / h;
        require(length(left - expected) < 1e-5 && length(right - expected) < 1e-5,
                "key velocity mismatch");
    };
    checkSpeed(0, {1, -1, 0});
    checkSpeed(15, {9.0 / 7, 0, 0});
    checkSpeed(45, {});
    require(length(at(0) - at(steps)) == 0, "open curve seam");

    const std::array turn{Key{1, 0, {180}}, Key{1, 24, {-180}}};
    require(take.replace({}, turn) && at(6).x == 123.75 && at(12).x == 0,
            "changed two-key ease or wrapped signed rotation");
}

void checkOffsets() {
    using namespace af;
    Take take;
    const Vec3 shift{.002, -.003, -.012};
    const Vec3 lift{.004, .002, .016};
    for (int id = 0; id < 6; ++id) {
        const Controls c{.species = static_cast<Species>(id), .acting = true};
        Pose base, planted, raw;
        require(take.replace(c, {}) && take.evaluate(0, base), "translation baseline");
        for (std::size_t pad = 0; pad < base.count; ++pad) {
            if (!base.joints[pad].foot) continue;
            const auto j = static_cast<int>(pad);
            const std::array keys{Key{0, 0, {}, shift}, Key{j, 0, {}, lift}, Key{j, 12, {}, Vec3{}}};
            require(take.replace(c, keys) && take.evaluate(0, raw) &&
                    take.evaluate(0, planted, FootPlacement::preserveGait), "translated leg fit");
            require(length(planted.joints[0].position - base.joints[0].position - shift) < 1e-12 &&
                    length(planted.joints[2].position - base.joints[2].position - shift) < 1e-12,
                    "pelvis shift lost before FK");
            require(!planted.joints[pad].planted && !raw.joints[pad].planted, "lifted contact");
            for (std::size_t i = 1; i < base.count; ++i) {
                const auto p = static_cast<std::size_t>(base.joints[i].parent);
                const double rest = length(base.joints[i].position - base.joints[p].position);
                require(std::abs(length(planted.joints[i].position - planted.joints[p].position) - rest)
                            < 1e-10, "translation stretched link");
                if (!base.joints[i].foot) continue;
                for (const auto k : {i-1, i, i+1}) {
                    const auto start = base.joints[k].position;
                    require(length(planted.joints[k].position - start - (i == pad ? lift : Vec3{}))
                                < 1e-11, "plant moved unrelated support");
                    require(length(raw.joints[k].position - start - (i == pad ? lift : shift))
                                < 1e-11, "free pose lost pad IK or pinned another leg");
                }
            }
            require(take.evaluate(.1, raw) && length(take.offset(j, .1)) == 0,
                    "zero offset did not retain IK");
        }
    }

    const std::array pelvis{Key{0, 0, {}}, Key{0, 10, {2}, shift}, Key{0, 20, {4}, 2 * shift}};
    require(take.replace({}, pelvis) && length(take.offset(0, 0)) == 0 &&
            length(take.offset(0, 10.0 / steps) - shift) == 0 &&
            length(take.offset(0, 5.0 / steps) - .375 * shift) < 1e-12,
            "translation curve lost a pose or passing velocity");
    const auto nan = std::numeric_limits<double>::quiet_NaN();
    for (const auto& bad : {Key{1, 0, {}, Vec3{}}, Key{0, 0, {}, Vec3{nan}},
                            Key{0, 0, {}, Vec3{0, 0, 2.1}}, Key{6, 0, {1}, lift}})
        require(!take.replace({}, {&bad, 1}), "invalid translation");
    for (int joint : {4, 5, 6}) {
        const std::array mixed{Key{joint, 5, {}}, Key{6, 0, {}, Vec3{}}};
        require(!take.replace({}, mixed), "accepted conflicting leg controls");
    }
    Pose pose;
    require(take.evaluate(0, pose), "failed update destroyed valid take");
    const Vec3 previous = pose.joints[6].position;
    for (auto unreachable : {Vec3{0, 0, -.001}, Vec3{2, 0, 0}}) {
        const std::array keys{Key{6, 0, {}, unreachable}};
        require(take.replace({}, keys) && !take.evaluate(0, pose) &&
                length(pose.joints[6].position - previous) == 0, "invalid foot target published");
    }
}

void checkStance() {
    using namespace af;
    for (int id = 0; id < 6; ++id) for (bool acting : {false, true}) {
        Controls c{.species = static_cast<Species>(id), .acting = acting};
        Take neutral, edited;
        require(neutral.replace(c, {}), "neutral rig");
        for (int joint : {0, 1, 2}) {
            const std::array keys{Key{joint, 40, {0, 1, 0}}, Key{joint, 75, {-.1, -1, .2}}};
            require(edited.replace(c, keys), "torso keys");
            bool changed = false;
            for (int step = 0; step <= steps; ++step) {
                const double phase = static_cast<double>(step) / steps;
                Pose base, pose;
                require(neutral.evaluate(phase, base) &&
                        edited.evaluate(phase, pose, FootPlacement::preserveGait), "walk refit");
                for (std::size_t i = 1; i < pose.count; ++i) {
                    const auto& a = base.joints[i];
                    const auto& b = pose.joints[i];
                    const auto p = static_cast<std::size_t>(a.parent);
                    const auto rest = length(a.position - base.joints[p].position);
                    require(std::abs(length(b.position - pose.joints[p].position) - rest) < 1e-10,
                            "keyed rod changed length");
                    changed |= length(a.position - b.position) > 1e-4;
                    if (!a.foot) continue;
                    for (auto j : {i - 1, i, i + 1})
                        require(length(base.joints[j].position - pose.joints[j].position) < 1e-11 &&
                                base.joints[j].planted == pose.joints[j].planted, "lost pad trajectory");
                }
            }
            require(changed, "missing torso motion");
        }
        const std::array direct{Key{4, 0, {0, 1, 0}}};
        Pose raw, target;
        require(edited.replace(c, direct) && edited.evaluate(0, raw) &&
                edited.evaluate(0, target, FootPlacement::preserveGait), "explicit leg");
        require(length(raw.joints[6].position - target.joints[6].position) == 0, "overrode explicit knee");
        // Raising the elephant's forequarters this far puts the shoulders
        // outside the reach of both fixed front paws.
        if (c.species != Species::elephant) continue;
        Pose unchanged = target;
        const std::array impossible{Key{1, 0, {0, -90, 0}}};
        require(edited.replace(c, impossible) && !edited.evaluate(0, target, FootPlacement::preserveGait) &&
                length(target.joints[6].position - unchanged.joints[6].position) == 0, "failed IK publication");
    }
}
}

int main() try {
    using namespace af;
    checkCurves();
    checkOffsets();
    checkStance();
    Take take;
    Pose base, pose;
    const Controls input{.acting = true};
    require(take.replace(input, {}) && take.evaluate(0, base), "default take");
    const int hand = base.prop.joint;
    const int arm = base.joints.at(hand).parent;
    const std::array<Key, 2> keys{{{arm, 30, {0, 90, 0}}, {arm, 90, {0, 0, 0}}}};
    require(take.replace(input, keys), "valid keys");
    require(take.angles(arm, 0).y == 45 && take.angles(arm, 1).y == 45, "circular blend");
    require(take.angles(arm, .25).y == 90 && take.angles(arm, .75).y == 0, "exact keys");
    require(take.evaluate(0, pose), "evaluate keys");
    require(length(pose.prop.axis - base.prop.axis) > .5, "prop failed to follow edit");
    require(length(pose.joints.at(hand).position - base.joints.at(hand).position) > .15,
            "missing descendant motion");
    const auto bone = [](const Pose& p, std::size_t i) {
        const auto& j = p.joints.at(i);
        return length(j.position - p.joints.at(j.parent).position);
    };
    for (std::size_t i = 1; i < pose.count; ++i) {
        require(std::abs(bone(pose, i) - bone(base, i)) < 1e-10, "bone length changed");
    }

    const auto checkpoint = take;
    const double nan = std::numeric_limits<double>::quiet_NaN();
    for (const Key key : {Key{-1}, Key{100}, Key{arm, -1}, Key{arm, steps},
                          Key{arm, 1, {181}}, Key{arm, 2, {0, nan, 0}}}) {
        require(!take.replace(input, {&key, 1}), "invalid key accepted");
    }
    std::array<Key, max_keys + 1> excess{};
    require(!take.replace(input, excess) && !take.replace(input, std::span(excess).first<2>()),
            "excess or duplicate keys");
    require(!take.evaluate(nan, pose) && pose.prop.joint == hand, "invalid phase mutated pose");
    require(take.angles(arm, 0).y == 45, "failed update destroyed previous keys");
    require(take.replace(input, {}) && checkpoint.angles(arm, 0).y == 45, "snapshot mutated");

    const Key tilt{0, 0, {0, 30, 0}};
    require(take.replace(input, {&tilt, 1}) && take.evaluate(0, pose), "tilt");
    require(std::none_of(pose.joints.begin(), pose.joints.end(),
                         [](const auto& j) { return j.planted; }), "false contact after edit");
    return 0;
} catch (const std::exception& e) {
    std::cerr << "Take regression failed: " << e.what() << '\n';
    return 1;
}
