#pragma once

#include "paint.hpp"
#include "trial.hpp"

namespace lab {
using af::Vec3;

struct Extent {
    Vec3 lo{1e20, 1e20, 1e20}, hi{-1e20, -1e20, -1e20};

    void include(Vec3 point, double r) {
        lo.x = std::min(lo.x, point.x - r);
        lo.y = std::min(lo.y, point.y - r);
        lo.z = std::min(lo.z, point.z - r);
        hi.x = std::max(hi.x, point.x + r);
        hi.y = std::max(hi.y, point.y + r);
        hi.z = std::max(hi.z, point.z + r);
    }
    void include(const af::Pose& pose, double travel) {
        for (std::size_t i = 0; i < pose.count; ++i) {
            const auto& j = pose.joints[i];
            include(j.position - Vec3{travel, 0, 0}, j.radius);
        }
        if (pose.prop.kind != af::Prop::none) {
            const auto& p = pose.prop;
            const Vec3 tip = pose.joints.at(p.joint).position + p.axis * p.length;
            include(tip - Vec3{travel, 0, 0}, .12 * p.length);
        }
    }
    void fit(const Session& session) {
        *this = {};
        const auto* clip = session.clip();
        for (int i = 0; i <= session.lastFrame(); ++i) {
            include(session.reference(i), session.targetOffset(i));
            if (clip) include(clip->frames.at(i).pose, session.trialOffset(i));
        }
    }
};

struct Orbit {
    double yaw{.52}, pitch{.23}, zoom{1};
};

class Projection {
    Point offset_;
    Vec3 origin_, right_, up_, depth_;
    float scale_;

    static double extent(Vec3 axis, Vec3 span) {
        return std::abs(axis.x) * span.x + std::abs(axis.y) * span.y + std::abs(axis.z) * span.z;
    }

  public:
    Projection(const Extent& e, const Orbit& orbit, Box area) {
        const double yaw = orbit.yaw, pitch = orbit.pitch;
        right_ = {std::cos(yaw), std::sin(yaw), 0};
        depth_ = {std::sin(yaw) * std::cos(pitch), -std::cos(yaw) * std::cos(pitch), std::sin(pitch)};
        up_ = af::cross(depth_, right_);
        origin_ = (e.hi + e.lo) * .5;
        offset_ = center(area);
        const Vec3 span = e.hi - e.lo;
        const double zoom = std::min(area.Width / std::max(.1, extent(right_, span)),
                                     area.Height / std::max(.1, extent(up_, span)));
        scale_ = static_cast<float>(zoom * .93 * orbit.zoom);
    }
    Point project(Vec3 p) const {
        p = p - origin_;
        return offset_ + Point{scale_ * static_cast<float>(af::dot(right_, p)),
                               -scale_ * static_cast<float>(af::dot(up_, p))};
    }
    float size(double v) const { return scale_ * static_cast<float>(v); }
    double depth(Vec3 p) const { return af::dot(p, depth_); }
    void grid(Paint& g, double travel) const {
        const double cell = size(.25) < 22 ? .5 : .25;
        const double shift = std::fmod(travel, 5 * cell);
        const double centerX = std::round(origin_.x / (5 * cell)) * (5 * cell);
        for (int i = -30; i <= 30; ++i) {
            const auto color = i % 5 ? 0x18a0a7c4 : 0x32b5bcd9;
            const double x = centerX + i * cell - shift, y = i * cell;
            g.line(project({x, -30 * cell, 0}), project({x, 30 * cell, 0}), color);
            g.line(project({centerX - 30 * cell, y, 0}), project({centerX + 30 * cell, y, 0}), color);
        }
    }
};

inline RGB32 tint(std::string_view name) {
    return name.starts_with("Left") ? mint : name.starts_with("Right") ? apricot : lilac;
}

inline void stickFigure(Paint& g, const af::Pose& pose, const Projection& projection, RGB32 color,
                        float width, bool dots, double travel = 0) {
    const auto project = [&](Vec3 p) { return projection.project(p - Vec3{travel, 0, 0}); };
    for (std::size_t i = 1; i < pose.count; ++i) {
        const auto& j = pose.joints[i];
        const auto p = project(j.position);
        g.line(project(pose.joints.at(j.parent).position), p, color, width);
        if (dots) g.oval(circle(p, width * 1.02f), color);
    }
    if (pose.prop.kind != af::Prop::none) {
        const auto& prop = pose.prop;
        const Vec3 p = pose.joints.at(prop.joint).position;
        g.line(project(p), project(p + prop.axis * prop.length), color, width);
    }
}

inline void drawProp(Paint& g, af::Prop prop, Point a, Point b, float scale) {
    const Point delta = b - a;
    const float length = std::max(.1f, norm(delta));
    const auto v = times(Point{-delta.Y, delta.X}, scale / length);
    const auto p = [&](float x, float y) { return a + times(delta, x) + times(v, y); };
    switch (prop) {
    case af::Prop::sword:
        g.line(p(-.16f, 0), p(.15f, 0), 0xff945b40, scale * .06f);
        g.polygon({p(.13f, -.05f), p(.13f, .05f), p(.84f, .05f), b, p(.84f, -.05f)}, 0xffebf8ff);
        g.polygon({p(.13f, 0), p(.13f, .05f), p(.84f, .05f), b}, 0xff74a5e9);
        g.line(p(.13f, .16f), p(.13f, -.16f), gold, scale * .04f);
        g.oval(circle(p(-.16f, 0), .043f * scale), gold);
        break;
    case af::Prop::stone:
        g.polygon(
            {p(-.1f, -.33f), p(.12f, -.62f), p(.81f, -.55f), b, p(.85f, .46f), p(.26f, .66f), p(-.1f, .39f)},
            0xff876e5d);
        g.polygon({p(.12f, -.62f), p(.81f, -.55f), b, p(.45f, .16f)}, 0xffcfb59c);
        g.polygon({p(.45f, .16f), b, p(.85f, .46f), p(.26f, .66f)}, 0xffa38777);
        break;
    case af::Prop::fish:
        g.polygon({p(.39f, 0), p(1, -.49f), p(.85f, 0), p(1, .49f)}, 0xffff8951);
        g.line(p(-.55f, 0), p(.24f, 0), 0xffffb96f, scale * .58f);
        g.line(p(.22f, -.17f), p(.22f, .17f), 0xffed844a, scale * .08f);
        g.oval(circle(p(-.55f, .13f), .093f * scale), ink);
        g.oval(circle(p(-.55f, .13f), .058f * scale), base);
        break;
    case af::Prop::grass:
        for (int i = -3; i <= 3; ++i) {
            const float u = i * .13f;
            g.polygon({p(-.11f, 0), p(.73f, u + .05f), p(1, u * 1.48f), p(.7f, u - .05f)},
                      i % 2 ? 0xffacd966 : 0xff74bd68);
        }
        break;
    case af::Prop::tree:
        g.line(p(-.16f, 0), p(.86f, 0), 0xffc8834e, scale * .13f);
        g.ball(p(.65f, -.22f), scale * .21f, 0xff9ecd71, 0xff33754d);
        g.ball(p(.75f, .22f), scale * .21f, 0xff79c785, 0xff317952);
        g.ball(p(.87f, 0), scale * .26f, 0xffb7e77c, 0xff46935a);
        break;
    case af::Prop::none:
        break;
    }
}

inline void segment(Paint& g, Point a, Point b, float r, RGB32 detail, bool band) {
    const Point vector = b - a;
    const auto length = norm(vector);
    if (length < 1) return;
    const auto edge = times(Point{-vector.Y, vector.X}, r / length);
    const auto p = [&](float s, float u) { return a + times(vector, s) + times(edge, u); };
    g.polygon({p(.02f, .45f), p(.18f, .97f), p(.87f, .57f), p(.98f, .37f), p(.98f, -.39f), p(.87f, -.57f),
               p(.18f, -.97f), p(.02f, -.45f)},
              0xffd7d9eb);
    g.polygon({p(.18f, .97f), p(.87f, .57f), p(.87f, .09f), p(.18f, .16f)}, 0xff9b9fb8);
    g.line(p(.2f, -.69f), p(.83f, -.41f), 0xcaffffff, r * .2f);
    if (band && length > r * 2)
        g.polygon({p(.23f, -.96f), p(.23f, .96f), p(.33f, .89f), p(.33f, -.89f)}, detail);
}

inline void drawSkeleton(Paint& g, const Projection& project, const af::Pose& pose, double travel,
                         af::Species species) {
    struct Item {
        double depth;
        std::size_t joint;
        enum Kind { shaft, node, attachment } kind;
    };
    std::array<Item, 2 * af::max_joints + 1> list{};
    std::size_t count = 0;
    const auto local = [&](std::size_t i) { return pose.joints.at(i).position - Vec3{travel, 0, 0}; };
    const auto pos = [&](std::size_t i) { return project.project(local(i)); };
    for (std::size_t i = 0; i < pose.count; ++i) {
        const auto& j = pose.joints[i];
        const double depth = project.depth(local(i));
        // The extra radius keeps a socket visible above its incoming shaft.
        list[count++] = {depth + j.radius, i, Item::node};
        if (j.parent >= 0) list[count++] = {.5 * (depth + project.depth(local(j.parent))), i, Item::shaft};
        if (j.foot) {
            const auto pad = local(i);
            const auto p = project.project({pad.x, pad.y, 0});
            const float r = std::max(5.f, project.size(j.radius * 2.4));
            const Box footprint{p.X - r, p.Y - r * .36f, r * 2, r * .72f};
            g.oval(footprint, 0x8004050a);
            if (j.planted) g.ring(footprint, tint(af::sourceName(species, pose, i)), 2);
        }
    }
    if (pose.prop.kind != af::Prop::none) {
        const auto index = static_cast<std::size_t>(pose.prop.joint);
        list[count++] = {project.depth(local(index) + pose.prop.axis * (pose.prop.length * .5)), index,
                         Item::attachment};
    }
    std::sort(list.begin(), list.begin() + count,
              [](const Item& a, const Item& b) { return a.depth < b.depth; });
    for (std::size_t k = 0; k < count; ++k) {
        const auto item = list[k];
        const auto& j = pose.joints[item.joint];
        const auto p = pos(item.joint);
        const bool human = species == af::Species::human;
        // User labels never choose the decoration or hide a free branch.
        const auto role = af::sourceName(species, pose, item.joint);
        const bool head = role == "Head", trunk = role.starts_with("Trunk");
        const bool marker = role.starts_with("Tail") || trunk || role.ends_with("ear");
        const float r = std::max(2.5f, project.size(j.radius));
        const auto color = tint(role);
        if (item.kind == Item::attachment) {
            const auto& prop = pose.prop;
            drawProp(g, prop.kind, p, project.project(local(item.joint) + prop.axis * prop.length),
                     project.size(prop.length));
        } else if (item.kind == Item::shaft) {
            const float thickness = head && human ? .5f : 1.f;
            segment(g, pos(j.parent), p, r * thickness, color, color != lilac && !marker);
        } else if (head) {
            g.ball(p, r * 1.07f, 0xffffffff, 0xff9399b7);
            if (human) {
                const Box mask{p.X - r * .68f, p.Y - r * .39f, r * 1.55f, r * .84f};
                g.oval(mask, 0xff24273c);
                g.line({p.X - .24f * r, p.Y}, {p.X + .64f * r, p.Y}, mint, r * .1f);
            } else {
                g.oval(circle(p, .3f * r), 0xff26273a);
                g.oval(circle(p, .13f * r), mint);
            }
        } else if (marker) {
            g.ball(p, r * .73f, 0xffeceffa, 0xff858aa9);
        } else if (role != "Face") {
            g.ball(p, r * .87f, 0xff666a86, 0xff171827);
            g.oval(circle(p, r * .44f), color);
        }
    }
}

inline void drawRoute(Paint& g, const Projection& projection, const af::Pose& pose, double travel,
                      const af::Muscle& muscle, double tension) {
    const auto site = [&](af::MuscleAnchor anchor) {
        const auto& child = pose.joints.at(anchor.joint);
        const auto parent = pose.joints.at(child.parent).position;
        return projection.project(parent + (child.position - parent) * anchor.fraction - Vec3{travel, 0, 0});
    };
    const auto origin = site(muscle.origin), insertion = site(muscle.insertion);
    // Show the two directions of pull for each cable span. Each end
    // pulls toward its neighbour, including both forces on a guide.
    // Screen-space arrow size encodes visibility only, never Newtons.
    const auto arrow = [&](Point start, Point end) {
        const auto distance = norm(end - start);
        if (tension <= 0 || distance < 20) return;
        const auto axis = times(end - start, 1.f / distance);
        const auto tip = start + times(axis, std::min(22.f, distance * .44f));
        const auto tail = tip - times(axis, std::min(8.f, distance * .22f));
        const auto side = times(Point{-axis.Y, axis.X}, 4.f);
        g.polygon({tip, tail + side, tail - side}, ink);
    };
    const auto span = [&](Point a, Point b) {
        g.line(a, b, base, 6);
        g.line(a, b, tension > 0 ? gold : soft, 3);
        arrow(a, b);
        arrow(b, a);
    };
    const auto marker = [&](Point p, RGB32 color) {
        g.oval(circle(p, 5), color);
        g.ring(circle(p, 5), base, 1.8f);
    };
    if (muscle.guide.joint > 0) {
        const auto guide = site(muscle.guide);
        span(origin, guide);
        span(guide, insertion);
        marker(guide, gold);
    } else {
        span(origin, insertion);
    }
    marker(origin, mint);
    marker(insertion, apricot);
}

inline void drawForce(Paint& g, const Projection& projection, const af::PhysicsFrame& frame, double travel,
                      double mass) {
    const auto c = frame.com - Vec3{travel, 0, 0};
    const auto start = projection.project(c);
    const auto foot = projection.project({c.x, c.y, 0});
    g.line(start, foot, 0x90e8d985);
    g.oval(circle(foot, 3), gold);
    // Draw a 70-pixel vector for one Earth body weight.
    const auto vector =
        times(projection.project(c + frame.groundForce) - start, 70.f / projection.size(mass * 9.81));
    const auto length = norm(vector);
    if (length > 5) {
        const auto along = times(vector, 1.f / length);
        const auto tip = start + times(along, std::min(length, 140.f));
        const auto perp = times(Point{-along.Y, along.X}, 5.f);
        const auto tail = tip - times(along, 10.f);
        g.line(start, tail, mint, 2.6f);
        g.polygon({tip, tail + perp, tail - perp}, mint);
    }
    g.oval(circle(start, 7), gold);
    g.ring(circle(start, 7), base, 2);
    g.oval(circle(start, 2), base);
}
} // namespace lab
