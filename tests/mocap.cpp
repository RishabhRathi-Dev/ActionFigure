#include <af/mocap.hpp>
#include <af/recording.hpp>
#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;
void check(bool value, const char* text) {
    if (!value) throw std::runtime_error(text);
}

void rigid(const BodyModel& model, const MocapResult& result) {
    for (std::size_t i=0; i<model.count; ++i) {
        const auto p = result.points[i];
        check(finite(p) && p.z >= -1e-7,"floor");
        if (!i) continue;
        const auto& rod = model.points[i];
        const auto parent = static_cast<std::size_t>(rod.parent);
        check(std::abs(length(p-result.points[parent])-rod.rest) < 1e-6,"rod length");
        if (i==24) check(2*p.z-result.points[parent].z >= -1e-7,"weapon tip clearance");
    }
}

void run(bool acting) {
    Pose stance;
    BodyModel model;
    const Controls human{.species=Species::human,.acting=acting};
    check(recordingStance(human,1,stance) && compileBody(Species::human,stance,1,model),"human");
    MocapSample base;
    check(bodyTargets(model,stance,base.points),"target");
    MocapCorrector session;
    MocapResult result;
    constexpr double dt = 1./30.;
    check(!session.advance(base,dt,result),"uninitialized");
    check(!session.begin(stance,1,3) && session.begin(stance,1,.8),"friction");
    for (std::size_t i=0; i<2; ++i) {
        const auto p = base.points[5+9*i];
        base.feet[i] = {{p.x,p.y,0},{1,0,0},1};
    }
    for (unsigned n=0; n<=30; ++n) {
        auto pose = base;
        const auto shift = .065*std::sin(n*.15);
        for (auto& p : pose.points) p.x += shift;
        check(session.advance(pose,dt,result),"plant solve");
        rigid(model,result);
        check(!n || (result.ticks >= 4 && result.normalImpulse > 0),"loaded support");
        check(length(result.points[0]-pose.points[0]) < .002,"preserve pelvis");
        check(length(result.points[19]-pose.points[19]) < .002,"preserve strike");
        check(length(result.points[6]-base.feet[0].pad) < .002,"stationary left");
        check(length(result.points[15]-base.feet[1].pad) < .002,"stationary right");
    }
    auto twin = session;
    const auto previous = result;
    auto invalid = base;
    invalid.feet[0].weight = std::numeric_limits<double>::quiet_NaN();
    check(!session.advance(invalid,dt,result),"invalid weight");
    invalid = base;
    invalid.points[5].z += .02;
    check(!session.advance(invalid,dt,result),"invalid length");
    check(!session.advance(base,-1,result) && !session.advance(base,2,result),"bad time");
    check(result.ticks == previous.ticks && result.normalImpulse == previous.normalImpulse,"atomic output");
    MocapResult duplicate;
    check(twin.advance(base,dt,duplicate) && session.advance(base,dt,result),"retry");
    for (std::size_t i=0; i<model.count; ++i)
        check(length(result.points[i]-duplicate.points[i]) == 0,"atomic state");

    // A straight leg sweeps through the support plane between sparse
    // samples. Its vertical sole must not be tipped sideways by the floor.
    const auto stride = [&](double sign) {
        auto step = base;
        step.feet = {};
        auto& p = step.points;
        const auto reach = model.points[4].rest + model.points[5].rest;
        const auto drop = p[3].z - model.points[6].rest;
        const auto span = std::sqrt(reach*reach - drop*drop);
        p[5] = p[3] + Vec3{sign*span,0,-drop};
        p[4] = p[3] + (p[5]-p[3]) * (model.points[4].rest/reach);
        p[6] = {p[5].x,p[5].y,0};
        p[7] = p[6] + Vec3{model.points[7].rest,0,0};
        return step;
    };
    const auto start = stride(-1), end = stride(1);
    for (double interval : {1./30.,1./6.,.5}) {
        check(session.begin(stance,1,.8) && session.advance(start,interval,result),"sweep start");
        check(session.advance(end,interval,result),"sparse foot sweep");
        rigid(model,result);
        check(result.normalImpulse > 0,"sweep support impulse");
        check(length(result.points[6]-end.points[6]) < .002,"sweep foot endpoint");
        check(length(result.points[0]-end.points[0]) < .002,"sweep hip endpoint");
        check(length(result.points[15]-end.points[15]) < .002,"opposite support");
        check(session.advance(start,interval,result),"reverse foot sweep");
        rigid(model,result);
        check(length(result.points[6]-start.points[6]) < .002,"reverse sweep endpoint");
    }

    // A new take starts in mid-air. No pad may inherit the old support.
    check(session.begin(stance,1,.8),"reset");
    base.feet = {};
    for (unsigned n=0; n<=12; ++n) {
        auto flying = base;
        const double time = n*dt;
        for (auto& p : flying.points) {
            p.z += .32-4.905*(time-.2)*(time-.2);
            p.x += time*2;
        }
        check(session.advance(flying,dt,result),"travel");
        check(result.normalImpulse == 0,"air contact");
        check(length(result.points[0]-flying.points[0]) < 1e-5,"air trajectory");
        rigid(model,result);
    }
    if (acting) {
        auto low = base;
        for (auto& p : low.points) p.z -= .4;
        low.points[24] = low.points[20]-Vec3{0,0,model.points[24].rest};
        check(session.begin(stance,1,.8) && session.advance(low,dt,result),"low sword");
        rigid(model,result);
    }
}
} // namespace

int main() {
    try {
        run(false);
        run(true);
        std::cout << "Mocap support, motion, release, load and atomic rejection passed\n";
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
