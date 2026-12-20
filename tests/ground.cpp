// Chapters 62.6, 62.7 and 62.9. Reconstruct the loaded side-view lift from the
// authored controls. Ground pressure is a result, never an input to IK.
#include <af/ik.hpp>
#include <af/profile.hpp>
#include <af/support.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <iostream>
#include <limits>
#include <numbers>
#include <stdexcept>

namespace {
using af::Vec3;
constexpr double rad = std::numbers::pi / 180;
constexpr double rear = -.24, front = .29, margin = .015;

void require(bool pass, const char* label) {
    if (!pass) throw std::runtime_error(label);
}

void near(double actual, double expected, double tolerance, const char* label) {
    if (!(std::abs(actual - expected) <= tolerance)) {
        std::cerr << label << " measured " << actual << ", expected " << expected << '\n';
        throw std::runtime_error(label);
    }
}

struct Take {
    double end = 56, lean = 11, swing = 1;
    bool even = false;
};

// For a rod of fixed length L the spin moment is m L² phi'' / 12.
// With r from one end to the other, r cross r'' gives L² phi''.
// This avoids differentiating a wrapped angle. The disk uses m R² / 2.
struct Piece {
    double mass;
    Vec3 center, axis{};
    double factor = 0;
};

Piece rod(double mass, Vec3 start, Vec3 end) {
    return {mass, .5 * (start + end), end - start, 1. / 12};
}

Vec3 bend(Vec3 start, Vec3 end, double upper, double lower, double sign) {
    const auto delta = end - start;
    Vec3 joint;
    require(af::solveTwoLink(start, end, sign * Vec3{-delta.z, 0, delta.x}, upper, lower, joint),
            "unreachable lift");
    return joint;
}

struct Pose {
    std::array<Piece, 15> pieces;
    std::array<Vec3, 5> chain;
};

Pose pose(Take take, double frame) {
    const auto ease = [frame](double a, double b) {
        return af::profile::sample({}, (frame-a)/(b-a)).value();
    };
    const auto direction = [](double degrees) -> Vec3 {
        return {std::cos(rad * degrees), 0, std::sin(rad * degrees)};
    };
    // Successive quintic strokes in the angry take. Metres and degrees.
    const double travel = -.02*ease(0,19) + .05*ease(19,53) - .02*ease(53,82);
    const double drop = .02*ease(0,19) - .015*ease(19,53);
    const double lean = -4*ease(0,18) + (take.lean+4)*ease(18,take.end) +
                        (4-take.lean)*ease(take.end,86);
    const double pitch = -7*ease(0,16) + 16*ease(16,48) - 4*ease(48,76);
    const double freeArm = -12 + take.swing*(10*ease(0,22) - 47*ease(22,68) + 25*ease(68,90));
    const Vec3 hip{travel, 0, .90-drop};
    const Vec3 spine = direction(90-lean), facing = direction(90-pitch);
    const Vec3 shoulder = hip + .5*spine;
    const Vec3 head = shoulder + .1*spine + .105*facing;
    const Vec3 freeElbow = shoulder + .30*direction(freeArm-90);
    const Vec3 freeWrist = freeElbow + .25*direction(freeArm-68);
    const Vec3 freeHand = freeWrist + .10*direction(freeArm-68);

    // Normalized integral of u^4 (1-u)^2, following the initial draw-back.
    const double u = std::clamp((frame-15)/45, 0., 1.);
    const double rise = u*u*u*u*u*(21 + u*(-35 + 15*u));
    const double s = take.even ? ease(0,60) : -.05*ease(0,15) + 1.05*rise;
    const Vec3 hand{.35 + .20*s, 0, 1.10 + .30*s};
    const Vec3 wrist = hand - Vec3{.10, 0, 0};
    const Vec3 elbow = bend(shoulder, wrist, .30, .25, -1);
    constexpr Vec3 back{-.17, 0, .07}, ahead{.13, 0, .07}, foot{.045, 0, -.035};
    const Vec3 knee1 = bend(hip, back, .445, .445, 1);
    const Vec3 knee2 = bend(hip, ahead, .445, .445, 1);
    return {{{
        rod(35, hip, shoulder), {5.2, head, .095*facing, .5},
        rod(2, shoulder, elbow), rod(1, elbow, wrist), rod(.4, wrist, hand), {1, hand},
        rod(2, shoulder, freeElbow), rod(1, freeElbow, freeWrist), rod(.4, freeWrist, freeHand),
        rod(7, hip, knee1), rod(3.5, knee1, back), {1, back + foot},
        rod(7, hip, knee2), rod(3.5, knee2, ahead), {1, ahead + foot}
    }}, {hip, shoulder, elbow, wrist, hand}};
}

// Chapter 62.7, frame 36. A column rotates one local angle with the
// downstream local angles fixed. Solving IK again would lock the marker.
void contributions() {
    constexpr double h = .00375;
    const auto chain = [](double f) { return pose({}, f).chain; };
    const auto prior = chain(36-2*h), before = chain(36-h), now = chain(36);
    const auto after = chain(36+h), next = chain(36+2*h);
    const auto rate = [](auto a, auto b, auto c, auto d) {
        return (a - d + 8*(c-b)) / (12*h/60);
    };
    using Angles = std::array<double, 4>;
    const auto relative = [](const auto& points) {
        Angles q{};
        double parent = 0;
        for (std::size_t i = 0; i < q.size(); ++i) {
            const auto r = points[i+1] - points[i];
            const double angle = std::atan2(r.z, r.x);
            q[i] = angle - parent;
            parent = angle;
        }
        return q;
    };
    const auto hand = [&](const Angles& q) {
        constexpr std::array lengths{.50, .30, .25, .10};
        auto p = now.front();
        double angle = 0;
        for (std::size_t i = 0; i < q.size(); ++i) {
            angle += q[i];
            p = p + lengths[i]*Vec3{std::cos(angle), 0, std::sin(angle)};
        }
        return p;
    };

    const auto a = relative(prior), b = relative(before), q = relative(now);
    const auto c = relative(after), d = relative(next);
    near(af::length(hand(q) - now.back()), 0, 1e-12, "forward grip");
    constexpr std::array expected{.1949, .1650, -.1287, 0.};
    constexpr double step = 1e-5;
    auto velocity = rate(prior.front(), before.front(), after.front(), next.front());
    near(velocity.x, .1654, .00005, "base contribution");
    for (std::size_t i = 0; i < q.size(); ++i) {
        auto minus = q, plus = q;
        minus[i] -= step;
        plus[i] += step;
        const auto finite = (hand(plus) - hand(minus)) / (2*step);
        const auto column = af::cross({0,-1,0}, now.back() - now[i]);
        near(af::length(column - finite), 0, 1e-9, "grip Jacobian");
        const auto contribution = column * rate(a[i], b[i], c[i], d[i]);
        near(contribution.x, expected[i], .00005, "joint contribution");
        velocity = velocity + contribution;
    }
    near(velocity.x, .3966, .00005, "horizontal grip velocity");
    const auto direct = rate(prior.back(), before.back(), after.back(), next.back());
    near(af::length(velocity - direct), 0, 1e-9, "joint velocity sum");
}

struct Reaction {
    Vec3 force{};
    double moment{}, com{};
};

Reaction ground(Take take, double frame, double h) {
    const auto pieces = [&](double f) { return pose(take, f).pieces; };
    const auto a = pieces(frame-2*h), b = pieces(frame-h), c = pieces(frame);
    const auto d = pieces(frame+h), e = pieces(frame+2*h);
    const double dt = h / 60;
    Reaction r;
    for (std::size_t i = 0; i < c.size(); ++i) {
        const auto acceleration = [&](Vec3 Piece::*p) {
            const Vec3 before = b[i].*p - c[i].*p, after = d[i].*p - c[i].*p;
            return (16*(before+after) - (a[i].*p-c[i].*p) - (e[i].*p-c[i].*p))/(12*dt*dt);
        };
        const auto& part = c[i];
        const Vec3 load = part.mass * (acceleration(&Piece::center) + Vec3{0,0,9.81});
        r.force = r.force + load;
        // Positive from forward to up in the XZ plane, i.e. minus world Y.
        r.moment -= af::cross(part.center, load).y +
                    part.mass*part.factor*af::cross(part.axis, acceleration(&Piece::axis)).y;
        r.com += part.mass*part.center.x / 71;
    }
    return r;
}

bool supported(double p, double reserve) {
    af::SupportPolygon pads;
    pads.count = 4;
    pads.point = {{{rear,0,0}, {-.01,0,0}, {.06,0,0}, {front,0,0}}};
    // Four sole endpoints symmetric about mid-stance. A minimum weight w
    // on every site moves each outer edge in by 2*w*(front-rear).
    const double w = reserve / (2*(front-rear));
    const auto actual = pads.project({p,0,0}, w);
    near(actual.x, std::clamp(p, rear+reserve, front-reserve), 1e-10, "support projection");
    double sum = 0, moment = 0;
    for (std::size_t i = 0; i < pads.count; ++i) {
        require(pads.weight[i] >= w-1e-13, "negative support or lost reserve");
        sum += pads.weight[i];
        moment += pads.weight[i]*pads.point[i].x;
    }
    near(sum, 1, 1e-12, "normal load distribution");
    near(moment, actual.x, 1e-12, "pressure from load distribution");
    return std::abs(actual.x-p) <= 1e-10;
}

struct Span {
    double low = std::numeric_limits<double>::infinity(), high = -low;
    double vertical = low, friction = 0;
    bool physical = true, preferred = true;
};

Span sample(Take take, int subdivisions = 40) {
    Span range;
    for (int i = 0; i <= 90*subdivisions; ++i) {
        const auto r = ground(take, double(i)/subdivisions, .15/subdivisions);
        require(r.force.z > 0 && std::abs(r.force.x) <= .50*r.force.z, "ground force");
        const auto p = r.moment / r.force.z;
        range.low = std::min(range.low, p);
        range.high = std::max(range.high, p);
        range.vertical = std::min(range.vertical, r.force.z);
        range.friction = std::max(range.friction, std::abs(r.force.x)/r.force.z);
        range.physical &= supported(p, 0);
        range.preferred &= supported(p, margin);
    }
    return range;
}
} // namespace

int main() try {
    contributions();
    const auto reaction = ground({}, 48.3, .00375);
    near(reaction.com, .0903, .00005, "horizontal mass centre");
    near(reaction.force.x, -102.07, .005, "horizontal load");
    near(reaction.force.z, 692.58, .005, "vertical load");
    near(reaction.moment, 187.37, .005, "moment about ground origin");

    // Pressure endpoints in the chapter are rounded to 0.01 cm.
    constexpr double tolerance = .00005;
    for (double end = 46; end <= 56; ++end) {
        const auto span = sample({end});
        require(span.physical == (end >= 52), "sole edge classification");
        require(span.preferred == (end == 56), "reserve timing");
        if (end == 46 || end == 56) {
            near(span.low, end == 46 ? -.2453 : -.1892, tolerance, "rear pressure");
            near(span.high, end == 46 ? .2954 : .2705, tolerance, "front pressure");
            const auto coarse = sample({end}, 20);
            near(span.low, coarse.low, .00002, "rear pressure refinement");
            near(span.high, coarse.high, .00002, "front pressure refinement");
        }
        if (end == 56) {
            near(span.vertical, 626.1, .05, "minimum vertical force");
            near(span.friction, .180, .0005, "peak shear ratio");
        }
    }

    for (double lean = 6; lean <= 11; lean += .5) {
        const auto span = sample({46, lean});
        require(span.preferred == (lean <= 9), "reserve lean");
    }
    constexpr std::array peaks{.2817, .2800, .2780, .2759, .2734, .2705};
    for (std::size_t i = 0; i < peaks.size(); ++i) {
        const auto span = sample({56, 11, static_cast<double>(i)/5});
        near(span.high, peaks[i], tolerance, "free-arm pressure");
        require(span.physical && span.preferred == (i >= 4), "free-arm reserve");
    }
    // Even easing instead of the original grip invalidates the 9 degree option.
    const auto even = sample({46, 9, 1, true});
    require(!even.physical, "even grip lost edge failure");
    near(even.high, .3075, tolerance, "even grip pressure");
    std::cout << "Grip Jacobian, ground reactions, support timing and free-arm reserve passed\n";
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
