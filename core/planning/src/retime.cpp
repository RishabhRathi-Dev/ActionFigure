#include <af/retime.hpp>
#include <af/motion_math.hpp>
#include <af/ik.hpp>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <vector>

namespace af {
namespace {
// The four pads in the authored crocodile rig lift a quarter-cycle apart.
// A .24 swing leaves .01 cycles of overlap, so an entire integration step
// at the lowest export resolution (120 intervals) fits between two swings.
constexpr double authored = .31;
constexpr double shortened = .24;
constexpr double midpoint = 1 - .5 * authored;

double advance(double u) noexcept {
    return u * u * u * (10 + u * (-15 + 6 * u));
}

double lift(double u) noexcept {
    if (u <= 0 || u >= 1) return 0;
    const double sine = motion_math::sine(std::numbers::pi * u);
    return sine * sine;
}

struct Edit {
    std::size_t tick{}, pad{};
    Vec3 bend{}, ankle{}, sole{}, toe{};
    bool planted{};
};

bool refit(const BodyModel& model, const Pose& pose, double phase, Edit& edit) noexcept {
    const double before = std::clamp(.5 + (phase - midpoint) / authored, 0., 1.);
    const double after = std::clamp(.5 + (phase - midpoint) / shortened, 0., 1.);
    const double height = lift(after);
    const auto i = edit.pad;
    const auto& joints = pose.joints;
    const auto pad = joints[i].position;
    // Apply only the difference in the authored quintic and sin² curves.
    // This keeps the original footholds, lift scale and stride. Inside the
    // shorter swing, lift(before) is bounded away from zero.
    edit.sole = pad;
    edit.sole.x += pose.travel * (advance(after) - advance(before));
    edit.sole.z = height > 0 ? pad.z * height / lift(before) : 0.;
    edit.planted = height == 0;
    edit.toe = edit.sole + (joints[i+1].position - pad);
    const double rotation = .19 * (height - lift(before));
    const double c = motion_math::cosine(rotation), s = motion_math::sine(rotation);
    const auto r = joints[i-1].position - pad;
    edit.ankle = edit.sole + Vec3{c*r.x - s*r.z, r.y, s*r.x + c*r.z};
    const auto root = joints[i-3].position;
    const auto axis = normalized(joints[i-1].position - root);
    const auto thigh = joints[i-2].position - root;
    const auto pole = thigh - dot(thigh, axis) * axis;
    return solveTwoLink(root, edit.ankle, pole, model.points[i-2].rest,
                        model.points[i-1].rest, edit.bend);
}
} // namespace

bool retimeCrocodile(const BodyModel& model, std::span<Pose> world) {
    if (model.species != Species::crocodile || world.size() < 121 || world.size() > 6001)
        return false;
    const auto n = world.size() - 1;
    std::vector<Edit> edits;
    edits.reserve(2 * world.size());
    PointVectors checked{};
    for (std::size_t t = 0; t <= n; ++t) {
        const auto& pose = world[t];
        if (!bodyTargets(model, pose, checked) || pose.travel != world.front().travel) return false;
        const auto phase = static_cast<double>(t % n) / static_cast<double>(n);
        double delay = 0;
        for (std::size_t i = 0; i < pose.count; ++i) {
            if (!model.points[i].foot) continue;
            // Binding order checked by bodyTargets: left rear, left front,
            // right rear, right front.
            const double local = phase - delay + (phase < delay ? 1. : 0.);
            delay += .25;
            if (local <= 1 - authored) continue;
            if (i < 3 || i + 1 >= pose.count) return false;
            auto& edit = edits.emplace_back();
            edit.tick = t;
            edit.pad = i;
            if (!refit(model, pose, local, edit)) return false;
        }
    }
    for (const auto& edit : edits) {
        auto& joints = world[edit.tick].joints;
        const auto i = edit.pad;
        joints[i-2].position = edit.bend;
        joints[i-1].position = edit.ankle;
        joints[i].position = edit.sole;
        joints[i].planted = edit.planted;
        joints[i+1].position = edit.toe;
    }
    return true;
}
} // namespace af
