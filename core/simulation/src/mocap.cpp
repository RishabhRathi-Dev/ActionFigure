#include <af/ik.hpp>
#include <af/mocap.hpp>
#include "mechanics.hpp"

#include <algorithm>
#include <cmath>

namespace af {
namespace {
constexpr std::array<std::size_t, 2> pads{6, 15};
constexpr unsigned lastRetry = 3;

Vec3 horizontal(Vec3 v) noexcept { return {v.x, v.y, 0}; }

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

// Use the observed bend plane, including when the target passes through
// the old knee ray. Never swap knee branches to force an unreachable step.
void plant(const BodyModel& model, PointVectors& p, std::size_t pad, const FootAnchor& anchor) noexcept {
    const auto hip = p[pad-3], knee = p[pad-2], ankle = p[pad-1];
    const auto upper = model.points[pad-2].rest, lower = model.points[pad-1].rest;
    const auto axis = normalized(ankle-hip);
    auto pole = knee-hip - axis*dot(knee-hip,axis);
    const auto reserve = .42*std::min({length(pole),upper,lower});
    if (length(pole) < 1e-5) pole = horizontal(anchor.heading);
    const auto reach = std::sqrt(upper*upper-reserve*reserve)
                     + std::sqrt(lower*lower-reserve*reserve);
    const auto step = mechanics::limited(horizontal(anchor.pad-ankle)*std::min(1.,3*anchor.weight), .18);
    // Retain part of the measured bend. A completely straight leg makes
    // the knee hypersensitive to tiny variations in the hip height.
    Vec3 bend{}, goal{};
    double accepted=0, rejected=1;
    for (int i=0; i<13; ++i) {
        const double fraction = i ? .5*(accepted+rejected) : 1.;
        auto point = ankle + step*fraction;
        point.z = std::max(model.points[pad].rest, ankle.z +
            (model.points[pad].rest-ankle.z)*anchor.weight*fraction);
        // Let a planted foot roll onto the toe when a straightening
        // knee cannot reach the requested flat sole. Project in 3D
        // before imposing the pitch limit to avoid a lateral knee pop.
        point = hip + mechanics::limited(point-hip,reach);
        point.z = std::clamp(point.z,model.points[pad].rest,
                             model.points[pad].rest+.35*model.points[pad+1].rest+
                             (1.-anchor.weight*fraction)*std::max(0.,ankle.z-model.points[pad].rest));
        const auto dz = hip.z-point.z;
        if (std::abs(dz) <= reach) {
            const auto radius = std::sqrt(std::max(0.,reach*reach-dz*dz));
            const auto planar = mechanics::limited(horizontal(point-hip),radius);
            point = {hip.x+planar.x,hip.y+planar.y,point.z};
            Vec3 candidate{};
            if (solveTwoLink(hip,point,pole,upper,lower,candidate) && candidate.z >= 0 &&
                length(candidate-knee) <= .15 && length(point-ankle) <= .2) {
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
    const auto flat = normalized(horizontal(anchor.heading));
    const auto blend = anchor.weight*accepted;
    auto turn = normalized(toe*(1-blend)+flat*blend);
    p[pad-2] = bend;
    p[pad-1] = goal;
    p[pad] = goal - Vec3{0,0,model.points[pad].rest};
    if (p[pad].z > 0 && blend > 0) {
        const auto pitch = std::max(-.35,-p[pad].z/model.points[pad+1].rest);
        auto heading = normalized(horizontal(turn));
        if (length(heading) < .5) heading = flat;
        const auto y = (1-blend)*toe.z + blend*pitch;
        turn = heading*std::sqrt(std::max(0.,1-y*y)) + Vec3{0,0,y};
    }
    p[pad+1] = aboveFloor(p[pad],length(turn) > 0 ? turn : toe,model.points[pad+1].rest,false);
}

bool prepare(const BodyModel& model, const MocapSample& sample, PointVectors& target) noexcept {
    const auto& points = sample.points;
    if (!finite(points[0]) || points[0].z < 0 || length(points[0]) > 1000) return false;
    target[0] = points[0];
    for (std::size_t i = 1; i < model.count; ++i) {
        const auto& link = model.points[i];
        const auto parent = static_cast<std::size_t>(link.parent);
        const auto d = points[i]-points[parent];
        if (!finite(d) || std::abs(length(d)-link.rest) > 1e-4) return false;
        target[i] = aboveFloor(target[parent],normalized(d),link.rest,i == 24);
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
    // A last retry may release a sliding contact by up to 5 mm. The arch
    // vanishes at both keys and a stationary foot keeps its support.
    const auto travel = std::max(length(to[pad]-from[pad]),length(to[pad+1]-from[pad+1]));
    const auto clearance = allowLift ? 4*t*(1-t)*std::min(.005,.1*travel) : 0.;
    const auto floor = std::max(0.,clearance - sole.z - std::min(0.,toe.z));
    if (ankle.z >= floor) return;
    ankle.z = floor;
    const auto pole = [&](const PointVectors& p) {
        const auto leg = normalized(p[pad-1]-p[pad-3]);
        const auto upper = p[pad-2]-p[pad-3];
        const auto bend = upper-leg*dot(leg,upper);
        return length(bend) > 1e-5 ? normalized(bend) : normalized(p[pad+1]-p[pad]);
    };
    Vec3 knee{};
    if (!solveTwoLink(guide[pad-3],ankle,swing(pole(from),pole(to),t),
                      model.points[pad-2].rest,model.points[pad-1].rest,knee) || knee.z < 0) return;
    guide[pad-2] = knee;
    guide[pad-1] = ankle;
    guide[pad] = ankle+sole;
    guide[pad+1] = guide[pad]+toe;
}

bool integrate(const BodyModel& model, const PointVectors& from, const PointVectors& to,
               double dt, double mu, unsigned attempt, MocapResult& result, PointVectors& residual) noexcept {
    auto previous = from;
    auto& x = result.points;
    const auto h = dt/result.ticks;
    PointVectors guide{}, free{}, velocity{};
    for (unsigned k = 1; k <= result.ticks; ++k) {
        const auto t = static_cast<double>(k)/result.ticks;
        guide[0] = from[0]*(1-t)+to[0]*t;
        for (std::size_t i=1; i<model.count; ++i) {
            const auto& link = model.points[i];
            const auto parent = static_cast<std::size_t>(link.parent);
            const auto dir = swing(from[i]-from[parent],to[i]-to[parent],t);
            guide[i] = aboveFloor(guide[parent],dir,link.rest,i == 24);
        }
        if (attempt && k < result.ticks)
            for (auto pad : pads) clearSwing(model,from,to,pad,t,attempt == lastRetry,guide);
        // Feed forward the measured change in velocity. Only damp residual
        // velocity and position error, never the performer's velocity. The
        // captured flight already includes gravity. During support the
        // guide transfers the body's weight to pads in contact. The floor
        // solver determines the normal and friction impulses.
        for (std::size_t i=0; i<model.count; ++i)
            free[i] = (guide[i]-previous[i]+.65*(previous[i]-x[i]))/h + residual[i]*.2;
        // A rolling foot may have only its toe down. Transfer pressure
        // away from fast sliding contacts instead of braking a swing
        // with the entire weight of the body.
        std::array<double,2> confidence{};
        std::array<std::size_t,2> site{};
        double sum = 0;
        for (std::size_t side=0; side<pads.size(); ++side) {
            const auto pad = pads[side];
            const auto i = site[side] = guide[pad].z <= guide[pad+1].z+1e-8 ? pad : pad+1;
            if (guide[i].z > 1e-6) continue;
            const auto speed = length(horizontal(guide[i]-previous[i]))/h;
            // The guide carries the remainder when neither foot is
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
        if (!mechanics::constrain(model,x,free,h,mu,velocity,report)) return false;
        for (std::size_t i=0; i<model.count; ++i) {
            x[i] = x[i] + velocity[i]*h;
            if (!finite(x[i]) || x[i].z < -1e-7 || length(x[i]-guide[i]) > .08) return false;
            residual[i] = velocity[i] - (guide[i]-previous[i])/h;
            result.normalImpulse += report.contact[i].z;
        }
        if (model.count == 25) {
            const auto& link = model.points[24];
            const auto center = aboveFloor(x[20],normalized(x[24]-x[20]),link.rest,true);
            if (!finite(center) || length(center-guide[24]) > .08) return false;
            residual[24] = residual[24] + (center-x[24])/h;
            x[24] = center;
        }
        previous = guide;
    }
    return std::isfinite(result.normalImpulse);
}
} // namespace

bool MocapCorrector::begin(const Pose& human, double load, double friction) noexcept {
    BodyModel body;
    if (!(friction >= 0 && friction <= 2) || human.count != 24 ||
        !compileBody(Species::human,human,load,body) || body.custom ||
        !body.points[pads[0]].foot || !body.points[pads[1]].foot) return false;
    model_ = body;
    friction_ = friction;
    started_ = false;
    residual_ = {};
    return true;
}

bool MocapCorrector::advance(const MocapSample& sample, double seconds, MocapResult& out) noexcept {
    PointVectors next{};
    if (!model_.count || !(seconds >= .001 && seconds <= 1.) || !prepare(model_,sample,next))
        return false;
    MocapResult trial{};
    auto residual = residual_;
    if (!started_) {
        trial.points = next;
    } else {
        const auto steps = static_cast<unsigned>(std::ceil(120*seconds-1e-9));
        for (unsigned attempt = 0; ; ++attempt) {
            trial = {positions_,0,0,steps << attempt};
            residual = residual_;
            if (integrate(model_,target_,next,seconds,friction_,attempt,trial,residual)) break;
            if (attempt == lastRetry) return false;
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
