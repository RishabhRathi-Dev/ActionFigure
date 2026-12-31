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

void checkJumpCurves() {
    using namespace af;
    Take take;
    // The launch preparation crosses the loop boundary. Flight has unequal
    // ascent and descent times, and each leg tucks by a different amount.
    const auto key = [](int joint, int step, double height) {
        return Key{joint, step, {}, Vec3{0, 0, height}};
    };
    const auto jump = [&](double depth) {
        return std::array{
            key(0, 114, -depth), key(0, 4, 0), key(0, 28, .18), key(0, 44, 0), key(0, 51, -depth),
            key(6, 4, 0), key(6, 28, .26), key(6, 44, 0),
            key(15, 4, 0), key(15, 28, .22), key(15, 44, 0)};
    };
    const auto at = [&](double step, int joint = 0) {
        return take.offset(joint, (step < 0 ? step + steps : step) / steps).z;
    };
    const auto near = [](double a, double b) { return std::abs(a - b) < 1e-11; };
    const auto slope = [&](double step, double h) { return (at(step + h) - at(step)) / h; };
    auto keys = jump(.09);
    require(take.replace({}, keys), "tucked jump");
    for (int i = 0; i <= 64; ++i) {
        const double t = i / 64.;
        const double arc = .18 * t * (2 - t);
        const double fold = t * t * t * (10 + t * (6 * t - 15));
        for (double step : {4 + 24 * t, 44 - 16 * t}) {
            require(near(at(step), arc), "lost parabolic pelvis");
            require(near(at(step, 6) - at(step), .08 * fold) &&
                    near(at(step, 15) - at(step), .04 * fold), "incorrect relative tuck");
        }
    }
    for (double h : {-1e-5, 1e-5}) {
        require(std::abs(slope(4, h) - .36 / 24) < 1e-7 &&
                std::abs(slope(44, h) + .36 / 16) < 1e-7, "lost contact velocity");
        for (double step : {-6., 28., 51.})
            require(std::abs(slope(step, h)) < 1e-7, "moving at compression or apex");
    }
    // The cap prevents a shallow compression from overshooting either key.
    require(take.replace({}, jump(.01)), "shallow jump");
    for (int i = 0; i <= 128; ++i) {
        const double t = i / 128.;
        const double expected = -.01 * (1 - t * t * t);
        require(near(at(-6 + 10 * t), expected) && near(at(51 - 7 * t), expected),
                "unbounded compression tangent");
    }

    // Changing the foot tracks must also clear cached crouch tangents.
    Take ordinary;
    require(ordinary.replace({}, std::span(keys).first<5>()), "standard crouch");
    keys[9].offset->z = .18;
    require(take.replace({}, keys) && at(16) == ordinary.offset(0, 16. / steps).z &&
            at(0) == ordinary.offset(0, 0).z, "partial tuck reinterpreted as a jump");
    keys[6].offset->z = .18;
    require(take.replace({}, keys) && near(at(16), .135) && near(at(36), .135) &&
            at(0) == ordinary.offset(0, 0).z, "rigid jump changed its original crouch");
    keys = jump(.09);
    for (auto& k : keys) k.offset->z += .01;
    require(ordinary.replace({}, std::span(keys).first<5>()) && take.replace({}, keys) &&
            at(16) == ordinary.offset(0, 16. / steps).z, "nonzero baseline mistaken for takeoff");
}

void checkJumpGeometry() {
    using namespace af;
    for (int id = 0; id <= 6; ++id) {
        Controls c{.species = static_cast<Species>(id % 6), .acting = true};
        Take neutral, jump;
        Pose base, pose;
        require(neutral.replace(c, {}) && neutral.evaluate(0, base), "jump baseline");
        if (id == 6) {
            // Refitted joints cannot accept custom children. The hip can.
            RigDesign rig{"Hip attachment", {}, base.prop.joint};
            for (std::size_t i = 0; i < base.count; ++i) {
                const auto& j = base.joints[i];
                rig.bones.push_back({std::string(j.name), j.parent, static_cast<int>(i), {}, .02, 1});
            }
            rig.bones.push_back({"Pouch", 3, -1, {.05, .1, -.08}, .02, .2});
            c.design = std::make_shared<const RigDesign>(rig);
            require(neutral.replace(c, {}) && neutral.evaluate(0, base), "custom jump baseline");
        }
        std::vector<Key> keys;
        for (std::size_t i = 0; i < base.count; ++i) {
            if (i && !base.joints[i].foot) continue;
            const auto j = static_cast<int>(i);
            keys.push_back({j, 100, {}, Vec3{}});
            keys.push_back({j, 4, {}, Vec3{.07, -.02, i ? .16 : .13}});
            keys.push_back({j, 34, {}, Vec3{}});
        }
        require(jump.replace(c, keys), "jump keys");
        const auto original = [&](int step) {
            Pose p;
            require(neutral.evaluate(static_cast<double>(step) / steps, p), "gait control pose");
            return p.joints[0].position;
        };
        const auto start = original(100), land = original(34);
        const auto apex = original(4) + Vec3{.07, -.02, .13};
        for (int n = 0; n <= 2 * steps; ++n) {
            const double phase = n / (2. * steps);
            require(neutral.evaluate(phase, base) &&
                    jump.evaluate(phase, pose, FootPlacement::preserveGait), "jump IK");
            if (n >= 200 || n <= 68) {
                const double step = n * .5 - (n >= 200 ? steps : 0);
                const auto edge = step < 4 ? start : land;
                const double d = std::abs(step - 4) / (step < 4 ? 24 : 30);
                auto expected = apex + d * (edge - apex);
                expected.z = apex.z + d * d * (edge.z - apex.z);
                require(length(pose.joints[0].position - expected) < 1e-10,
                        "gait distorted wrapped world trajectory");
            }
            for (std::size_t i = 1; i < pose.count; ++i) {
                const auto parent = static_cast<std::size_t>(base.joints[i].parent);
                const auto span = [&](const Pose& p) {
                    return length(p.joints[i].position - p.joints[parent].position);
                };
                require(std::abs(span(base) - span(pose)) < 1e-10, "jump stretched a link");
                if (n != 224 || !base.joints[i].foot) continue;
                const auto delta = pose.joints[i].position - base.joints[i].position;
                const auto pelvis = pose.joints[0].position - base.joints[0].position;
                require(length(delta - pelvis - Vec3{0, 0, .5 * .03}) < 1e-10 &&
                        !pose.joints[i].planted, "lost wrapped takeoff or foot clearance");
            }
        }
    }
}

void checkDisplacedLanding() {
    using namespace af;
    Take neutral, jump;
    Pose base, pose;
    require(neutral.replace({}, {}), "landing baseline");
    const auto pelvis = [&](int step) {
        require(neutral.evaluate(static_cast<double>(step) / steps, base), "landing waypoint");
        return base.joints[0].position;
    };
    const auto a = pelvis(104), m = pelvis(2), b = pelvis(20);
    const Vec3 drift{.4, -.16, 0};
    auto middle = .5 * (a + b + drift) - m;
    middle.z = .23;
    std::vector<Key> keys;
    for (const int j : {0, 6, 15}) {
        keys.push_back({j, 104, {}, Vec3{}});
        keys.push_back({j, 2, {}, middle + Vec3{0, 0, j ? .08 : 0}});
        keys.push_back({j, 20, {}, drift});
        keys.push_back({j, 44, {}, drift});
        keys.push_back({j, 80, {}, Vec3{}});
    }
    keys.push_back({0, 26, {}, drift + Vec3{0, 0, -.03}});
    keys.push_back({1, 110, {0, 4, 0}});
    require(jump.replace({}, keys) && jump.angles(1, 110. / steps).y == 4, "mid-air rotation");
    for (int n = 0; n <= 72; ++n) {
        const double step = 104 + n * .5;
        const double phase = std::fmod(step, steps) / steps;
        require(jump.evaluate(phase, pose), "forward flight");
        const auto p = pose.joints[0].position + Vec3{pose.travel * step / steps};
        const auto start = a + Vec3{pose.travel * 104 / steps};
        const auto end = b + drift + Vec3{pose.travel * 140 / steps};
        const auto line = start + (end - start) * (n / 72.);
        require(std::hypot(p.x - line.x, p.y - line.y) < 1e-11, "changed horizontal speed");
    }
    for (int step = 20; step <= 55; ++step) {
        const double phase = static_cast<double>(step) / steps;
        require(neutral.evaluate(phase, base) && jump.evaluate(phase, pose), "landing fit");
        for (const std::size_t j : {6, 15}) {
            require(pose.joints[j].planted == (step <= 44 && base.joints[j].planted),
                    "incorrect translated support");
            if (step <= 44)
                require(length(pose.joints[j].position - base.joints[j].position - drift) < 1e-11,
                        "translated landing slipped");
        }
    }

    // On a long, shallow arc the underlying gait rises higher than the
    // authored lift. Exact cancellation would push the toes through zero.
    keys.clear();
    for (const int j : {0, 6, 15}) {
        keys.push_back({j, 80, {}, Vec3{}});
        keys.push_back({j, 0, {}, Vec3{0, 0, j ? .009 : .005}});
        keys.push_back({j, 40, {}, Vec3{}});
    }
    require(jump.replace({}, keys), "shallow flight");
    for (int n = 0; n <= 160; ++n) {
        require(jump.evaluate(std::fmod(80 + n * .5, steps) / steps, pose), "shallow arc fit");
        for (std::size_t i = 0; i < pose.count; ++i)
            require(pose.joints[i].position.z >= -1e-9, "arc pushed point through floor");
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
    checkJumpCurves();
    checkJumpGeometry();
    checkDisplacedLanding();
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
