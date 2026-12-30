#include <af/mocap.hpp>
#include <af/motion.hpp>
#include <af/recording.hpp>
#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <memory>
#include <numbers>
#include <stdexcept>
#include <string>
#include <utility>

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
        if (model.prop != Prop::none && i+1 == model.count)
            check(2*p.z-result.points[parent].z >= -1e-7,"prop tip clearance");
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
    check(!session.begin(human.species,stance,1,3) && session.begin(human.species,stance,1,.8),"friction");
    for (std::size_t i=0; i<2; ++i) {
        const auto p = base.points[6+9*i];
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
    // A reachable shift on a planted turn used to exhaust the planar
    // correction limit and drag both pads. Preserve the guiding pose.
    auto turning = session;
    for (unsigned n=1; n<=24; ++n) {
        auto pose = base;
        for (auto& p : pose.points) p.y += .23*std::sin(n*std::numbers::pi/24);
        MocapResult turn;
        check(turning.advance(pose,dt,turn),"wide stance shift");
        rigid(model,turn);
        check(length(turn.points[0]-pose.points[0]) < .002,"preserve body shift");
        for (std::size_t i=0; i<2; ++i) {
            const auto pad = 6+9*i;
            check(length(turn.points[pad]-base.feet[i].pad) < .002,"reachable turn contact");
        }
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
    // Near maximum reach, a fading anchor rolls the heel up. One toe
    // must still carry support, without forcing both soles flat.
    auto rolling = end;
    for (std::size_t i=0; i<2; ++i) {
        const auto j = 3+9*i;
        for (std::size_t b=1; b<=4; ++b)
            rolling.points[j+b] = end.points[j] + (end.points[3+b]-end.points[3]);
        rolling.feet[i] = {rolling.points[j+3]+Vec3{.025,0,0},{1,0,0},.25};
    }
    check(session.begin(human.species,stance,1,.8) && session.advance(rolling,dt,result),"roll support");
    rigid(model,result);
    check(result.points[6].z > .001 && result.points[15].z > .001,"rolling heel lift");
    check(std::min(result.points[7].z,result.points[16].z) < 1e-6,"last rolling support");
    check(std::max(result.points[7].z,result.points[16].z) > .001,"other toe remains free");

    // A heel strike with the toe still pointing up cannot transfer to
    // toe support without a sudden pitch change. The opposite leg swings.
    auto strike = end;
    strike.points[7] = strike.points[6] +
        normalized(Vec3{1,0,.36}) * model.points[7].rest;
    strike.feet[0] = {strike.points[6]+Vec3{.11,0,0},{1,0,0},.64};
    for (std::size_t j=13; j<=16; ++j) {
        const auto d = strike.points[j]-strike.points[12];
        strike.points[j] = strike.points[12]+Vec3{-d.z,d.y,d.x};
    }
    check(session.begin(human.species,stance,1,.8) && session.advance(strike,dt,result),"heel strike");
    rigid(model,result);
    check(result.points[6].z < 1e-6 && result.points[7].z > .001,"retain heel without toe snap");
    check(length(result.points[15]-strike.points[15]) < .002,"free swinging leg");
    for (auto& point : strike.points) point.z += .15;
    check(session.begin(human.species,stance,1,.8) && session.advance(strike,dt,result),"airborne strike");
    check(result.points[6].z > .02,"partial anchor does not invent support");

    for (double interval : {1./30.,1./6.,.5}) {
        check(session.begin(human.species,stance,1,.8) && session.advance(start,interval,result),"sweep start");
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
    check(session.begin(human.species,stance,1,.8),"reset");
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
        check(session.begin(human.species,stance,1,.8) && session.advance(low,dt,result),"low sword");
        rigid(model,result);
    }
}

void lowTurn(bool loaded) {
    const Controls controls{.species=Species::crocodile,.acting=loaded};
    Pose stance;
    MocapCorrector session;
    check(recordingStance(controls,1,stance) && session.begin(controls.species,stance,1,.8),"low hinge");
    const auto& body = session.model();
    MocapSample base;
    check(bodyTargets(body,stance,base.points),"jaw stance");
    std::size_t jaw = 0;
    while (jaw < stance.count && stance.joints[jaw].name != "Jaw") ++jaw;
    check(jaw < stance.count,"jaw driver");
    const auto hinge = base.points[static_cast<std::size_t>(body.points[jaw].parent)];
    const auto rest = body.points[jaw].rest;
    check(rest > hinge.z && hinge.z > 0,"jaw longer than clearance");
    // Both endpoints are clear. The shortest spherical arc between
    // them passes through vertical below the floor, where a radial
    // projection alone would reverse the horizontal direction instantly.
    const auto drop = .85 * hinge.z;
    const auto span = std::sqrt(rest*rest - drop*drop);
    for (const auto lateral : {Vec3{span,0,0}, Vec3{0,span,0}}) {
        check(session.begin(controls.species,stance,1,.8),"reset low turn");
        for (double sign : {-1.,1.,-1.}) {
            auto pose = base;
            pose.points[jaw] = hinge + lateral*sign - Vec3{0,0,drop};
            if (loaded) pose.points[stance.count] = pose.points[jaw]+Vec3{0,0,body.points[stance.count].rest};
            MocapResult result;
            check(session.advance(pose,1./30.,result),"jaw sweep through vertical");
            rigid(body,result);
            check(length(result.points[jaw]-pose.points[jaw]) < .001,"jaw endpoint");
            check(length(result.points[0]-base.points[0]) < .001,"stationary body");
        }
    }
}

// Remove optional drivers, rename all required roles and attach a new
// grip. Bipeds lose both arms, changing the second leg's dense indices.
RigPtr compact(Species species, double scale, bool fill) {
    RigDesign base;
    check(describeRig(species,base),"template");
    RigDesign rig{"Compact",{},2,scale};
    std::array<int,max_joints> indices{};
    for (auto bone : base.bones) {
        if (!requiredSource(species,bone.source)) continue;
        indices.at(bone.source) = static_cast<int>(rig.bones.size());
        bone.name = "Bone " + std::to_string(bone.source);
        if (bone.parent >= 0) bone.parent = indices.at(bone.parent);
        rig.bones.push_back(bone);
    }
    do {
        rig.grip = static_cast<int>(rig.bones.size());
        rig.bones.push_back({"Extra " + std::to_string(rig.grip),2,-1,{.08,0,.08},.01,.1});
    } while (fill && rig.bones.size() < max_joints);
    check(validRig(species,rig),"valid design");
    return std::make_shared<const RigDesign>(std::move(rig));
}

void exercise(MocapCorrector& session, Species species, bool loaded, RigPtr design) {
    std::cout << "Mocap species " << static_cast<int>(species) << ", loaded " << loaded
              << ", design " << (design ? design->bones.size() : 0) << '\n';
    const Controls controls{.species=species,.acting=loaded,.design=design};
    constexpr double load = 1.5, dt = 1./30.;
    Pose stance;
    check(recordingStance(controls,load,stance),"recording stance");
    check(session.begin(species,stance,load,.8),"rig binding");
    const auto& body = session.model();
    check(body.custom == !!design && body.count == stance.count + (loaded ? 1 : 0),"model shape");
    check(session.footCount() == (species <= Species::dinosaur ? 2 : 4),"pad count");
    if (loaded && design) check(body.points[stance.count].parent == design->grip,"custom grip");
    MocapSample rest;
    check(bodyTargets(body,stance,rest.points),"stance targets");
    std::size_t foot = 0;
    for (std::size_t i=0; i<stance.count; ++i) {
        if (!body.points[i].foot) continue;
        const auto pad = rest.points[i];
        rest.feet.at(foot++) = {{pad.x,pad.y,0},{1,0,0},1};
    }
    MocapResult result;
    PointVectors guide{};
    for (int n=0; n<=12; ++n) {
        auto moving = rest;
        const auto shift = body.size*.01*std::sin(n*.35);
        for (auto& p : moving.points) p.x += shift;
        check(session.guide(moving,guide),"evaluate reachable pose");
        check(session.advance(moving,dt,result),"guided motion");
        if (n==0) for (std::size_t i=0; i<body.count; ++i)
            check(length(guide[i]-result.points[i]) == 0,"preview must not start integration");
        rigid(body,result);
        check(n ? result.normalImpulse > 0 : result.ticks == 0,"support load or fresh session");
        check(length(moving.points[0]-result.points[0]) < .0001,"follow the guide");
        for (std::size_t pad=0; pad<stance.count; ++pad) {
            if (!body.points[pad].foot) continue;
            check(length(result.points[pad]-rest.points[pad]) < .001,"anchor each pad");
            check(length(result.points[pad-1]-rest.points[pad-1]) < .001,"keep ankle rake");
        }
    }
    auto invalid = rest;
    invalid.feet[foot-1].heading = {};
    const auto saved = guide;
    check(!session.guide(invalid,guide),"reject invalid guide");
    for (std::size_t i=0; i<body.count; ++i)
        check(length(guide[i]-saved[i]) == 0,"failed guide must be atomic");
    check(!session.advance(invalid,dt,result),"validate final foot");
    if (loaded) {
        auto low = rest;
        const auto grip = static_cast<std::size_t>(stance.prop.joint);
        low.points[stance.count] = low.points[grip]-Vec3{0,0,body.points[stance.count].rest};
        check(session.advance(low,dt,result),"prop rotation");
        rigid(body,result);
    }
    // A guided slide across a grippy surface must not trap the raked
    // pad for several frames and then snap it back to the target.
    check(session.begin(species,stance,load,2),"high friction binding");
    rest.feet = {};
    for (int n=0; n<=12; ++n) {
        auto sliding = rest;
        for (auto& p : sliding.points) p.x += .012*n;
        check(session.advance(sliding,dt,result),"guided slide");
        rigid(body,result);
        for (std::size_t i=0; i<stance.count; ++i) {
            if (!body.points[i].foot) continue;
            check(length(sliding.points[i]-result.points[i]) <= .01,"sliding pad lag");
        }
    }
}
} // namespace

int main() {
    try {
        run(false);
        run(true);
        lowTurn(false);
        lowTurn(true);
        MocapCorrector session;
        for (const auto species : {Species::human, Species::dinosaur, Species::crocodile,
                                   Species::cheetah, Species::giraffe, Species::elephant}) {
            for (bool loaded : {false,true}) {
                exercise(session,species,loaded,{});
                exercise(session,species,loaded,compact(species,.65,false));
                exercise(session,species,loaded,compact(species,1.7,true));
            }
        }
        std::cout << "Mocap support, motion, release, load and atomic rejection passed\n";
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
