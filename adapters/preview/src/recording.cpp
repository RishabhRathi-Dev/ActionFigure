#include <af/recording.hpp>
#include <af/balance.hpp>
#include <af/body_session.hpp>
#include <af/take.hpp>
#include <af/jump.hpp>

#include <algorithm>
#include <cmath>
#include <utility>

namespace af {
namespace {
using Q = RecordedRotation;
using Status = RecordingStatus;
Q operator+(Q a, Q b) noexcept { return {a.v+b.v, a.w+b.w}; }
Q operator*(Q a, double s) noexcept { return {a.v*s, a.w*s}; }
Q operator*(Q a, Q b) noexcept {
    return {a.w*b.v + b.w*a.v + cross(a.v,b.v), a.w*b.w-dot(a.v,b.v)};
}
double inner(Q a, Q b) noexcept { return dot(a.v,b.v)+a.w*b.w; }
Q nearSign(Q q, Q ref) noexcept { return inner(q,ref) < 0 ? q*(-1.) : q; }
Q unit(Q q) noexcept { return q*(1/std::sqrt(inner(q,q))); }
Vec3 rotate(Q q, Vec3 x) noexcept {
    const auto t = 2*cross(q.v,x);
    return x + q.w*t + cross(q.v,t);
}

// Interpolate in one hemisphere of S3. Mirroring the adjacent sample at
// either endpoint makes the tangent vanish without wrapping the recording.
Q sample(const Recording& input, std::size_t channel, double phase) noexcept {
    const auto n = input.joints.size();
    const auto last = input.rotations.size()/n-1;
    const double index = phase*static_cast<double>(last);
    const auto i = std::min(last-1, static_cast<std::size_t>(index));
    const double t = index-static_cast<double>(i);
    const auto get = [&](std::size_t j) { return input.rotations[j*n+channel]; };
    const Q b = get(i), c = nearSign(get(i+1),b);
    const Q a = i ? nearSign(get(i-1),b) : c;
    const Q d = i+1 < last ? nearSign(get(i+2),c) : b;
    return unit((b*(1+2*t) + (c+a*(-1.))*(.5*t))*((1-t)*(1-t)) +
                (c*(3-2*t) + (b+d*(-1.))*(.5*(1-t)))*(t*t));
}

bool orient(const Recording& input, double seconds, double fade, Pose& pose) noexcept {
    const double phase = std::clamp(seconds/input.seconds,0.,1.);
    std::array<Q,max_joints> q{};
    for (std::size_t i = 0; i < input.joints.size(); ++i) {
        auto r = sample(input,i,phase);
        if (fade < 1) r = unit(nearSign(r,{})*fade + Q{}*(1-fade));
        q[input.joints[i]] = r;
    }
    const Pose base = pose;
    for (std::size_t i = 1; i < pose.count; ++i) {
        const auto p = static_cast<std::size_t>(base.joints[i].parent);
        if (p >= i) return false;
        q[i] = q[p]*q[i];
        pose.joints[i].position = pose.joints[p].position +
            rotate(q[i],base.joints[i].position-base.joints[p].position);
    }
    if (pose.prop.joint >= 0)
        pose.prop.axis = rotate(q[static_cast<std::size_t>(pose.prop.joint)],base.prop.axis);
    // Preserve the launch reference's entire sole and refit each limb
    // before the support planner validates all rod lengths.
    return refitSupport(base,pose);
}

bool validate(const Recording& input, const Pose& pose) noexcept {
    const auto n = input.joints.size();
    if (pose.count > max_joints || !(pose.duration > 0 && pose.duration <= 30) ||
        !(input.seconds >= .2 && input.seconds <= 120) || n == 0 || n > 16 ||
        input.rotations.size()%n || input.rotations.size()/n < 2 ||
        input.rotations.size()/n > 3601 || input.jumps.size() > 128) return false;
    std::array<bool,max_joints> used{};
    for (std::size_t i = 0; i < pose.count; ++i) {
        if (!pose.joints[i].foot) continue;
        if (i < 3 || i+1 >= pose.count) return false;
        for (auto j = i-2; j <= i+1; ++j) used[j] = true;
    }
    for (auto j : input.joints) {
        if (!j || j >= pose.count || used[j]) return false;
        used[j] = true;
    }
    for (const auto& q : input.rotations)
        if (!(std::abs(inner(q,q)-1) < 1e-6)) return false;
    return true;
}

struct Arc { double start, end, lift; };
using Schedule = std::array<Arc,128>;

Status schedule(const Recording& input, const Pose& stance, Schedule& out) noexcept {
    if (!validate(input,stance)) return Status::invalid;
    std::size_t n = 0;
    for (const auto& [apex,lift] : input.jumps) {
        if (!(lift >= .5 && lift <= 1.5 && apex >= 0 && apex <= input.seconds)) return Status::invalid;
        const double half = stance.duration*std::sqrt(lift)*.5;
        // Adjacent windows may share one rest instant. Compare in
        // seconds with a tolerance well below the integration interval.
        constexpr double tolerance = 1e-12;
        if ((n && apex-half < out[n-1].end-tolerance) ||
            apex-half*(1-2*launchPhase) < 1./60-tolerance ||
            apex+half*(1-2*launchPhase) > input.seconds-1./60+tolerance)
            return Status::timing;
        out[n++] = {apex-half,apex+half,lift};
    }
    return Status::ok;
}

void capture(const BodySession& session, int tick, double dt, RecordingResult& result) {
    const auto& r = session.report();
    if (r.groundForce.z > result.peakForce) {
        result.peakForce = r.groundForce.z;
        result.peakTime = tick*dt;
    }
    result.peakError = std::max(result.peakError,r.trackingError);
    result.peakSlip = std::max(result.peakSlip,r.slip);
    result.peakAssist = std::max(result.peakAssist,r.assistForce);
    result.peakStretch = std::max(result.peakStretch,r.maxStretch);
    if (tick%4) return;
    auto& f = result.frames.emplace_back();
    f.solved = session.state().position;
    f.target = session.state().target;
    f.com = r.com;
    f.force = r.groundForce.z;
    f.error = r.trackingError;
    f.slip = r.slip;
    f.assist = r.assistForce;
    for (const auto& m : r.muscles.samples)
        f.authoredActivation = std::max(f.authoredActivation,m.activation);
    // Report a loaded foot only above numerical contact noise at impact.
    // Leave reaction forces, impulses and the physical state untouched.
    const auto& body = session.model();
    const double threshold = dt*body.totalMass*9.81*1e-7;
    for (std::size_t i = 0; i < std::min(body.count,max_joints); ++i) {
        f.planted[i] = body.points[i].foot && r.contact[i].z > threshold;
        if (f.planted[i]) ++f.contacts;
    }
}
} // namespace

bool recordingStance(Controls controls, double load, Pose& out) noexcept {
    controls.phase = 0;
    controls.lift = 1;
    return jumpTarget(controls,{.loadScale=load,.movement=Movement::jump},out);
}

bool validRecording(const Recording& input, const Pose& stance) noexcept {
    Schedule planned{};
    return schedule(input,stance,planned) == Status::ok;
}

RecordingStatus simulateRecording(Controls controls, PhysicsSettings settings,
    const Recording& input, RecordingResult& output, const MuscleRig* muscles) {
    settings.movement = Movement::jump;
    settings.launch.reset();
    controls.phase = 0;
    controls.lift = 1;
    Pose neutral;
    BodyModel model;
    if (!jumpTarget(controls,settings,neutral) ||
        !compileBody(controls.species,neutral,settings.loadScale,model)) return Status::invalid;

    Schedule planned{};
    const auto status = schedule(input,neutral,planned);
    if (status != Status::ok) return status;
    const auto arcs = std::span(planned).first(input.jumps.size());
    RecordingResult result;
    result.ticks = 4*static_cast<int>(std::ceil(input.seconds*60));
    result.frames.reserve(static_cast<std::size_t>(result.ticks/4)+1);
    const double dt = input.seconds/result.ticks;
    // Bounded look-ahead. Carry the final two planned samples into each
    // subsequent solve. Never truncate a launch in the look-ahead region.
    // Integrate the interior once, without reinitializing the body.
    const int padding = static_cast<int>(std::ceil(.75/dt));
    BodySession session;
    std::uint64_t clock = 0;
    std::array<Pose,2> prior{};
    for (int start = 0; start <= result.ticks;) {
        const int end = (result.ticks-start < 1680) ? result.ticks : start+1440;
        int left = start-padding, right = end+padding;
        for (const auto& arc : arcs) {
            if (left*dt > arc.start && left*dt < arc.end)
                left = static_cast<int>(std::floor(arc.start/dt));
            if (right*dt > arc.start && right*dt < arc.end)
                right = static_cast<int>(std::ceil(arc.end/dt));
        }
        left = start ? start-2 : left-padding;
        right += padding;
        if (right-left > 6000) return Status::timing;
        std::vector<Pose> path(static_cast<std::size_t>(right-left+1));
        auto arc = arcs.begin();
        for (int i = left; i <= right; ++i) {
            auto& p = path[static_cast<std::size_t>(i-left)];
            const double time = i*dt;
            while (arc != arcs.end() && time >= arc->end) ++arc;
            if (arc != arcs.end() && time >= arc->start && (start || i >= left+padding) && i <= right-padding) {
                controls.phase = (time-arc->start)/(arc->end-arc->start);
                controls.lift = arc->lift;
                if (!jumpTarget(controls,settings,p)) return Status::reach;
            } else p = neutral;
            p.duration = (right-left)*dt;
            const int fade = std::min(start ? padding : i-left,right-i);
            const double u = std::min(1.,static_cast<double>(fade)/padding);
            const double sampleTime = std::clamp(i,start ? left : left+padding,right-padding)*dt;
            if (!orient(input,sampleTime,u*u*(3-2*u),p)) return Status::reach;
        }
        const bool balanced = start ? continueBalance(model,dt,settings.gravity,path,prior)
                                    : balanceJump(model,dt,settings.gravity,path);
        if (!balanced) return Status::balance;
        const auto last = static_cast<std::size_t>(end-left);
        prior = {path[last-1],path[last]};
        // Excitation uses the recording clock, never the look-ahead
        // interval. Pre-roll warms up contact and passive muscle forces.
        for (auto& p : path) p.duration = input.seconds;
        if (!start) settings.excitationStartTick = static_cast<std::uint64_t>(-left);
        if (!start && !session.begin(controls.species,path[0],path[1],settings,dt,muscles))
            return Status::invalid;
        for (int t = start ? start : left+1; t <= end; ++t) {
            const auto& p = path[static_cast<std::size_t>(t-left)];
            const auto push = t == result.ticks/4 ? settings.push : Vec3{};
            if (!session.advance(++clock,p,push)) return Status::simulation;
            if (t >= 0) capture(session,t,dt,result);
        }
        start = end+1;
    }
    output = std::move(result);
    return Status::ok;
}
} // namespace af
