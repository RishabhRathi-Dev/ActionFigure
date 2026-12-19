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
}

int main() try {
    using namespace af;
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
