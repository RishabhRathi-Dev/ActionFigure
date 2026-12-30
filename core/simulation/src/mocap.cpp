#include <af/ik.hpp>
#include <af/mocap.hpp>
#include "mechanics.hpp"

#include <algorithm>
#include <cmath>
#include <span>

namespace af {
namespace {
using Pads = std::span<const std::size_t>;
// A heavy prop can reverse about a very short custom grip in one frame.
// Refine that interval without multiplying an already long sample by 128.
constexpr unsigned clearanceRetry = 2;
constexpr unsigned maxTicks = 960;

Vec3 horizontal(Vec3 v) noexcept { return {v.x, v.y, 0}; }

bool isProp(const BodyModel& model, std::size_t point) noexcept {
    return model.prop != Prop::none && point + 1 == model.count;
}

// Restore the measured length while respecting the floor. For the prop
// the particle is halfway along the shaft, so test the far tip as well.
Vec3 aboveFloor(Vec3 start, Vec3 axis, double distance, bool prop) noexcept {
    const auto bottom = -start.z * (prop ? .5 : 1.);
    if (axis.z * distance >= bottom) return start + axis * distance;
    auto direction = normalized(horizontal(axis));
    if (length(direction) == 0) direction = {1,0,0};
    const auto span = std::sqrt(std::max(0., distance*distance - bottom*bottom));
    return start + direction * span + Vec3{0,0,bottom};
}

// If a fast turn passes through vertical, radial floor projection can
// reverse the horizontal direction instantly. On a recovery pass route
// around the blocked arc on one side of the endpoint chord. Preserve
// the component along the chord and solve the orthogonal component
// from the rod length, including the full tip of an attached prop.
Vec3 clearTurn(Vec3 a, Vec3 b, Vec3 axis, double height, double span) noexcept {
    if (axis.z * span >= -height || dot(horizontal(a),horizontal(b)) >= 0) return axis;
    auto side = normalized(cross(b-a,Vec3{0,0,1}));
    if (length(side) < .5) return axis;
    if (dot(side,a) < 0) side = -side;
    const auto offset = dot(axis,side);
    const auto z = -height/span;
    const auto reach = std::sqrt(std::max(0.,offset*offset + axis.z*axis.z - z*z));
    return horizontal(axis) + side*(reach-offset) + Vec3{0,0,z};
}

// Use the observed bend plane, including when the target passes through
// the old knee ray. Never swap knee branches to force an unreachable step.
void plant(const BodyModel& model, PointVectors& p, std::size_t pad, const FootAnchor& anchor,
           bool keepHeel = false) noexcept {
    const auto hip = p[pad-3], knee = p[pad-2], ankle = p[pad-1];
    const auto upper = model.points[pad-2].rest, lower = model.points[pad-1].rest;
    const auto axis = normalized(ankle-hip);
    auto pole = knee-hip - axis*dot(knee-hip,axis);
    const auto reserve = .42*std::min({length(pole),upper,lower});
    if (length(pole) < 1e-5) pole = horizontal(anchor.heading);
    const auto reach = std::sqrt(upper*upper-reserve*reserve)
                     + std::sqrt(lower*lower-reserve*reserve);
    // A digitigrade ankle can be far behind its pad. Preserve its measured
    // rake, translating the two together. Scale the correction limits by
    // leg reach relative to the original 0.927 m human calibration.
    const auto sole = p[pad]-ankle;
    const auto floor = std::max(0.,-sole.z);
    const auto scale = std::max(.25,(upper+lower)/.927);
    // Allow a confirmed contact to take up more of the displacement
    // on turns. As the foot releases, taper both the position request
    // and its safety budget. The knee and ankle have independent limits.
    const auto confidence = std::min(1.,3*anchor.weight);
    const auto limit = (.18+.12*confidence)*scale;
    const auto kneeLimit = (.15+.05*confidence)*scale;
    const auto step = mechanics::limited(horizontal(anchor.pad-p[pad])*confidence, limit);
    // Retain part of the measured bend. A completely straight leg makes
    // the knee hypersensitive to tiny variations in the hip height.
    Vec3 bend{}, goal{};
    double accepted=0, rejected=1;
    for (int i=0; i<13; ++i) {
        const double fraction = i ? .5*(accepted+rejected) : 1.;
        auto point = ankle + step*fraction;
        point.z = std::max(floor, ankle.z + (floor-ankle.z)*anchor.weight*fraction);
        // Let a planted foot roll onto the toe when a straightening
        // knee cannot reach the requested flat sole. Project in 3D
        // before imposing the pitch limit to avoid a lateral knee pop.
        point = hip + mechanics::limited(point-hip,reach);
        point.z = std::clamp(point.z,floor, floor+.35*model.points[pad+1].rest+
                             (1.-anchor.weight*fraction)*std::max(0.,ankle.z-floor));
        // For the last grounded heel, shorten the horizontal reach
        // instead of gaining reach by lifting the entire foot.
        if (keepHeel) point.z = floor;
        const auto dz = hip.z-point.z;
        if (std::abs(dz) <= reach) {
            const auto radius = std::sqrt(std::max(0.,reach*reach-dz*dz));
            const auto planar = mechanics::limited(horizontal(point-hip),radius);
            point = {hip.x+planar.x,hip.y+planar.y,point.z};
            Vec3 candidate{};
            if (solveTwoLink(hip,point,pole,upper,lower,candidate) && candidate.z >= 0 &&
                length(candidate-knee) <= kneeLimit && length(point-ankle) <= limit+.02*scale) {
                accepted = fraction;
                goal = point;
                bend = candidate;
                if (i == 0) break;
                continue;
            }
        }
        rejected = fraction;
    }
    if (accepted == 0) return;
    const auto toe = normalized(p[pad+1]-p[pad]);
    const bool planted = std::min(p[pad].z,p[pad+1].z) <= 1e-6 && anchor.weight == 1.;
    const auto flat = normalized(horizontal(anchor.heading));
    const auto blend = anchor.weight*accepted;
    auto turn = normalized(toe*(1-blend)+flat*blend);
    p[pad-2] = bend;
    p[pad-1] = goal;
    p[pad] = goal + sole;
    if (p[pad].z > 0 && blend > 0) {
        const auto pitch = std::max(-.35,-p[pad].z/model.points[pad+1].rest);
        auto heading = normalized(horizontal(turn));
        if (length(heading) < .5) heading = flat;
        // A partial horizontal reach must not release a verified
        // support when a rising heel transfers the load to the toe.
        const auto y = planted && p[pad].z > 1e-6 ? pitch : (1-blend)*toe.z + blend*pitch;
        turn = heading*std::sqrt(std::max(0.,1-y*y)) + Vec3{0,0,y};
    }
    p[pad+1] = aboveFloor(p[pad],length(turn) > 0 ? turn : toe,model.points[pad+1].rest,false);
}

// At the edge of a plant, horizontal IK may raise the last supporting
// heel. Only roll a previously grounded toe toward the floor, and only
// when the entire body would otherwise float. Minimize the pitch change.
void retainSupport(const BodyModel& model, Pads pads, const MocapSample& sample,
                   PointVectors& p) noexcept {
    constexpr double floorTolerance = 1e-6;
    for (auto pad : pads)
        if (std::min(p[pad].z,p[pad+1].z) <= floorTolerance) return;
    auto best = std::cos(.13); // at most 7.5 degrees
    std::size_t chosen = 0;
    Vec3 tip{};
    for (std::size_t i = 0; i < pads.size(); ++i) {
        const auto pad = pads[i];
        if (sample.feet[i].weight == 0 ||
            std::min(sample.points[pad].z,sample.points[pad+1].z) > floorTolerance) continue;
        const auto span = model.points[pad+1].rest;
        const auto height = p[pad].z;
        // Allow less than 0.07 degrees of extra pitch at the reach limit.
        if (height > .351*span) continue;
        const auto toe = p[pad+1]-p[pad];
        const auto planar = normalized(horizontal(toe));
        const auto reach = std::sqrt(span*span-height*height);
        const auto direction = planar*reach - Vec3{0,0,height};
        const auto similarity = dot(toe,direction)/(span*span);
        if (similarity > best) {
            best = similarity;
            chosen = pad+1;
            tip = p[pad]+direction;
        }
    }
    if (chosen) {
        p[chosen] = tip;
        return;
    }

    // A raised toe cannot always roll down within the pitch limit.
    // Retry one original heel strike, choosing the smallest heel lift.
    // Rebuild its four links from the observed axes so the retry uses
    // the original knee branch and the same length and floor checks.
    auto retry = pads.size();
    for (std::size_t i = 0; i < pads.size(); ++i) {
        const auto pad = pads[i];
        if (sample.feet[i].weight > 0 && std::abs(sample.points[pad].z) <= floorTolerance &&
            (retry == pads.size() || p[pad].z < p[pads[retry]].z)) retry = i;
    }
    if (retry == pads.size()) return;
    const auto pad = pads[retry];
    for (auto j = pad-2; j <= pad+1; ++j) {
        const auto axis = normalized(sample.points[j]-sample.points[j-1]);
        p[j] = aboveFloor(p[j-1],axis,model.points[j].rest,false);
    }
    plant(model,p,pad,sample.feet[retry],true);
}

bool prepare(const BodyModel& model, Pads pads, const MocapSample& sample, PointVectors& target) noexcept {
    const auto& points = sample.points;
    if (!finite(points[0]) || points[0].z < 0 || length(points[0]) > 1000) return false;
    target[0] = points[0];
    for (std::size_t i = 1; i < model.count; ++i) {
        const auto& link = model.points[i];
        const auto parent = static_cast<std::size_t>(link.parent);
        const auto d = points[i]-points[parent];
        const auto distance = length(d);
        if (!(distance > 1e-8) || std::abs(distance-link.rest) > 1e-4) return false;
        target[i] = aboveFloor(target[parent],normalized(d),link.rest,isProp(model,i));
    }
    for (std::size_t leg = 0; leg < pads.size(); ++leg) {
        const auto& foot = sample.feet[leg];
        if (!(foot.weight >= 0 && foot.weight <= 1)) return false;
        if (foot.weight == 0) continue;
        if (!finite(foot.pad) || !finite(foot.heading) || length(foot.pad) > 1000 ||
            std::abs(foot.pad.z) > 1e-6 || std::abs(length(horizontal(foot.heading))-1) > 1e-4)
            return false;
        plant(model,target,pads[leg],foot);
    }
    retainSupport(model,pads,sample,target);
    return true;
}

// A measured motion can turn more than 90 degrees between two samples.
// Chord interpolation alone collapses a rod on a half turn.
Vec3 swing(Vec3 a, Vec3 b, double t) noexcept {
    const auto u = normalized(a), v = normalized(b);
    const auto cosine = std::clamp(dot(u,v),-1.,1.);
    if (cosine > .7) return normalized(u*(1-t)+v*t);
    auto tangent = v-u*cosine;
    if (length(tangent) < 1e-9)
        tangent = cross(u,std::abs(u.z) < .8 ? Vec3{0,0,1} : Vec3{1,0,0});
    const auto angle = std::acos(cosine)*t;
    return u*std::cos(angle) + normalized(tangent)*std::sin(angle);
}

// Between sparse poses a straight leg can swing through the floor. Clipping
// the ankle or its nearly vertical sole separately tips the pad sideways.
// On retry, bend just this leg to clear the floor with its measured pitch.
void clearSwing(const BodyModel& model, const PointVectors& from, const PointVectors& to,
                std::size_t pad, double t, bool allowLift, PointVectors& guide) noexcept {
    const auto segment = [&](std::size_t i) {
        return swing(from[i]-from[i-1],to[i]-to[i-1],t)*model.points[i].rest;
    };
    const auto sole = segment(pad), toe = segment(pad+1);
    auto ankle = guide[pad-2] + segment(pad-1);
    // Later retries may release a sliding contact by up to 5 mm. The arch
    // vanishes at both keys and a stationary foot keeps its support.
    const auto travel = std::max(length(to[pad]-from[pad]),length(to[pad+1]-from[pad+1]));
    const auto clearance = allowLift ? 4*t*(1-t)*std::min(.005,.1*travel) : 0.;
    const auto floor = std::max(0.,clearance - sole.z - std::min(0.,toe.z));
    if (allowLift) {
        // A deep crouch can rotate both links through the floor. The
        // chord in hip space stays inside maximum reach even on a turn.
        const auto start = from[pad-1]-from[pad-3], end = to[pad-1]-to[pad-3];
        ankle = guide[pad-3] + start*(1-t)+end*t;
    } else if (ankle.z >= floor) return;
    ankle.z = std::max(ankle.z,floor);
    const auto pole = [&](const PointVectors& p) {
        const auto leg = normalized(p[pad-1]-p[pad-3]);
        const auto upper = p[pad-2]-p[pad-3];
        const auto bend = upper-leg*dot(leg,upper);
        return length(bend) > 1e-5 ? normalized(bend) : normalized(p[pad+1]-p[pad]);
    };
    const auto hip = guide[pad-3];
    const auto upper = model.points[pad-2].rest, lower = model.points[pad-1].rest;
    Vec3 knee{};
    if (!solveTwoLink(hip,ankle,swing(pole(from),pole(to),t),upper,lower,knee)) return;
    if (knee.z < 0) {
        // Keep the current bend branch through a low crouch. Dropping
        // the IK solution here can instantly flip the sole sideways.
        knee = aboveFloor(hip,normalized(knee-hip),upper,false);
        if (knee.z+lower < floor) return;
        const Vec3 plane{0,0,floor};
        ankle = aboveFloor(knee-plane,normalized(ankle-knee),lower,false)+plane;
    }
    guide[pad-2] = knee;
    guide[pad-1] = ankle;
    guide[pad] = ankle+sole;
    guide[pad+1] = guide[pad]+toe;
}

bool integrate(const BodyModel& model, Pads pads, const PointVectors& from, const PointVectors& to,
               double dt, double mu, unsigned attempt, MocapResult& result, PointVectors& residual) noexcept {
    auto previous = from;
    auto& x = result.points;
    const auto h = dt/result.ticks;
    const bool chord = attempt >= clearanceRetry;
    PointVectors guide{}, free{}, velocity{};
    for (unsigned k = 1; k <= result.ticks; ++k) {
        const auto t = static_cast<double>(k)/result.ticks;
        guide[0] = from[0]*(1-t)+to[0]*t;
        for (std::size_t i=1; i<model.count; ++i) {
            const auto& link = model.points[i];
            const auto parent = static_cast<std::size_t>(link.parent);
            const auto a = from[i]-from[parent], b = to[i]-to[parent];
            const auto prop = isProp(model,i);
            auto dir = swing(a,b,t);
            if (chord && k < result.ticks)
                dir = clearTurn(a,b,dir,guide[parent].z,link.rest*(prop ? 2 : 1));
            guide[i] = aboveFloor(guide[parent],dir,link.rest,prop);
        }
        if (attempt && k < result.ticks)
            for (auto pad : pads) clearSwing(model,from,to,pad,t,chord,guide);
        // Feed forward the measured change in velocity. Only damp residual
        // velocity and position error, never the performer's velocity. The
        // captured flight already includes gravity. During support the
        // guide transfers the body's weight to pads in contact. The floor
        // solver determines the normal and friction impulses.
        // A late retry can discard accumulated tracking lag and use the
        // complete chord to the next guide as the solver's initial guess.
        for (std::size_t i=0; i<model.count; ++i)
            free[i] = chord ? (guide[i]-x[i])/h
                            : (guide[i]-previous[i]+.65*(previous[i]-x[i]))/h + residual[i]*.2;
        // A rolling foot may have only its toe down. Transfer pressure
        // away from fast sliding contacts instead of braking a swing
        // with the entire weight of the body.
        std::array<double,max_mocap_feet> confidence{};
        std::array<std::size_t,max_mocap_feet> site{};
        double sum = 0;
        for (std::size_t side=0; side<pads.size(); ++side) {
            const auto pad = pads[side];
            const auto i = site[side] = guide[pad].z <= guide[pad+1].z+1e-8 ? pad : pad+1;
            if (guide[i].z > 1e-6) continue;
            const auto speed = length(horizontal(guide[i]-previous[i]))/h;
            // The guide carries the remainder when no foot is
            // convincingly stationary. Avoid a discontinuous threshold.
            confidence[side] = 1/(1+100*speed*speed);
            sum += confidence[side];
        }
        for (std::size_t side=0; side<pads.size(); ++side) {
            const auto i = site[side];
            const auto load = 9.81*model.totalMass*h*confidence[side]/std::max(1.,sum);
            free[i].z -= load/model.points[i].mass;
        }
        StepReport report{};
        if (!mechanics::constrain(model,x,free,h,mu,velocity,report,chord ? &guide : nullptr)) return false;
        // Retry before a raked pad accumulates enough sliding error to
        // visibly jump on release. Allow temporary deflection between
        // sparse keys during recovery, but require a close endpoint.
        const auto tolerance = !chord ? .005 : (k == result.ticks ? .01 : .08);
        for (std::size_t i=0; i<model.count; ++i) {
            x[i] = x[i] + velocity[i]*h;
            if (!finite(x[i]) || x[i].z < -1e-7 || length(x[i]-guide[i]) > tolerance) return false;
            residual[i] = velocity[i] - (guide[i]-previous[i])/h;
            result.normalImpulse += report.contact[i].z;
        }
        if (model.prop != Prop::none) {
            const auto prop = model.count-1;
            const auto& link = model.points[prop];
            const auto grip = static_cast<std::size_t>(link.parent);
            const auto center = aboveFloor(x[grip],normalized(x[prop]-x[grip]),link.rest,true);
            if (!finite(center) || length(center-guide[prop]) > tolerance) return false;
            residual[prop] = residual[prop] + (center-x[prop])/h;
            x[prop] = center;
        }
        previous = guide;
    }
    return std::isfinite(result.normalImpulse);
}
} // namespace

bool MocapCorrector::begin(Species species, const Pose& stance, double load, double friction) noexcept {
    BodyModel body;
    if (!(friction >= 0 && friction <= 2) || !compileBody(species,stance,load,body)) return false;
    // Design compilation preserves the complete mount/knee/ankle/pad/toe
    // chains, even when optional drivers disappear and indices change.
    std::array<std::size_t,max_mocap_feet> pads{};
    std::size_t count = 0;
    for (std::size_t i=0; i<stance.count; ++i) {
        if (!body.points[i].foot) continue;
        if (count == pads.size() || i < 3 || i+1 >= stance.count) return false;
        for (auto j=i-2; j<=i+1; ++j)
            if (body.points[j].parent != static_cast<int>(j-1)) return false;
        pads[count++] = i;
    }
    if (!count) return false;
    footCount_ = count;
    pads_ = pads;
    model_ = body;
    friction_ = friction;
    started_ = false;
    residual_ = {};
    return true;
}

bool MocapCorrector::guide(const MocapSample& sample, PointVectors& out) const noexcept {
    PointVectors next{};
    if (!model_.count || !prepare(model_,{pads_.data(),footCount_},sample,next)) return false;
    out = next;
    return true;
}

bool MocapCorrector::advance(const MocapSample& sample, double seconds, MocapResult& out) noexcept {
    PointVectors next{};
    const Pads pads{pads_.data(),footCount_};
    if (!model_.count || !(seconds >= .001 && seconds <= 1.) || !prepare(model_,pads,sample,next))
        return false;
    MocapResult trial{};
    auto residual = residual_;
    if (!started_) {
        trial.points = next;
    } else {
        auto steps = static_cast<unsigned>(std::ceil(120*seconds-1e-9));
        for (unsigned attempt = 0; ; ++attempt) {
            trial = {positions_,0,0,steps};
            residual = residual_;
            if (integrate(model_,pads,target_,next,seconds,friction_,attempt,trial,residual)) break;
            if (steps == maxTicks) return false;
            steps = std::min(maxTicks,steps*2);
        }
    }
    for (std::size_t i=0; i<model_.count; ++i)
        trial.maxCorrection = std::max(trial.maxCorrection,length(sample.points[i]-trial.points[i]));
    positions_ = trial.points;
    target_ = next;
    residual_ = residual;
    started_ = true;
    out = trial;
    return true;
}
} // namespace af
