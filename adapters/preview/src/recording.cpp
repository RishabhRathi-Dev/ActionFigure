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
        !(input.seconds >= .2 && input.seconds <= max_recording_seconds) || n == 0 || n > 16 ||
        input.rotations.size()%n || input.rotations.size()/n < 2 ||
        input.rotations.size()/n > max_recording_samples || input.jumps.size() > max_recording_jumps) return false;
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
using Schedule = std::array<Arc,max_recording_jumps>;

Status schedule(const Recording& input, const Pose& stance, Schedule& out) noexcept {
    if (!validate(input,stance)) return Status::invalid;
    std::size_t n = 0;
    for (const auto& [apex,lift] : input.jumps) {
        if (!(lift >= .5 && lift <= 1.5 && apex >= 0 && apex <= input.seconds)) return Status::invalid;
        const double half = stance.duration*std::sqrt(lift)*.5;
        // Adjacent windows may share one rest instant. Compare in
        // seconds with a tolerance well below the integration interval.
        constexpr double tolerance = 1e-9;
        if ((n && apex-half < out[n-1].end-tolerance) ||
            apex-half*(1-2*launchPhase) < 1./60-tolerance ||
            apex+half*(1-2*launchPhase) > input.seconds-1./60+tolerance)
            return Status::timing;
        out[n++] = {apex-half,apex+half,lift};
    }
    return Status::ok;
}

// At sparse display rates a complete flight can fit between two output
// times. Pin the apex, airborne samples and surrounding ground motion.
// Distribute the remaining sample budget proportionally between pins.
// All selected times are real integration ticks, with enough separation
// to remain distinct on a float32 glTF timeline even after 24 hours.
std::vector<int> displayTicks(std::span<const Arc> arcs, int ticks, int spacing, double dt) {
    std::vector<int> times;
    if (arcs.empty() || spacing*dt < 1./30) return times;
    const int gap = static_cast<int>(std::ceil(1./(60*dt)));
    std::vector<int> pins{0};
    for (const auto& arc : arcs) {
        const double apex = .5*(arc.start+arc.end);
        const double halfFlight = (.5-launchPhase)*(arc.end-arc.start);
        for (double offset : {-3.,-2.,-1.25,-.5,0.,.5,1.25,2.,3.}) {
            const int t = static_cast<int>(std::llround((apex+offset*halfFlight)/dt));
            if (t >= pins.back()+gap && t <= ticks-gap) pins.push_back(t);
        }
    }
    pins.push_back(ticks);
    const auto intervals = ticks/spacing;
    const auto extra = intervals-static_cast<int>(pins.size()-1);
    std::int64_t capacity = 0;
    for (std::size_t i = 1; i < pins.size(); ++i)
        capacity += (pins[i]-pins[i-1])/gap-1;
    if (extra < 0 || capacity < extra || capacity <= 0) return times;
    times.reserve(static_cast<std::size_t>(intervals)+1);
    times.push_back(0);
    std::int64_t accumulated = 0;
    for (std::size_t i = 1; i < pins.size(); ++i) {
        const int span = pins[i]-pins[i-1];
        const auto prior = accumulated;
        accumulated += span/gap-1;
        const auto n = 1 + accumulated*extra/capacity - prior*extra/capacity;
        for (std::int64_t j = 1; j <= n; ++j)
            times.push_back(pins[i-1]+static_cast<int>((j*span+n/2)/n));
    }
    return times;
}

void capture(const BodySession& session, double seconds, double dt, bool retain, RecordingResult& result) {
    const auto& r = session.report();
    if (r.groundForce.z > result.peakForce) {
        result.peakForce = r.groundForce.z;
        result.peakTime = seconds;
    }
    // The worst point can be the held prop. Find it only on a new maximum,
    // before discarding the integration ticks between display samples.
    if (r.trackingError > result.peakError) {
        result.peakError = r.trackingError;
        result.peakErrorTime = seconds;
        const auto& state = session.state();
        double largest = 0;
        for (std::size_t i = 0; i < session.model().count; ++i) {
            const auto delta = state.position[i] - state.target[i];
            const auto squared = dot(delta,delta);
            if (squared > largest) {
                largest = squared;
                result.peakErrorPoint = i;
            }
        }
    }
    if (r.slip > result.peakSlip) {
        result.peakSlip = r.slip;
        result.peakSlipTime = seconds;
    }
    result.peakAssist = std::max(result.peakAssist,r.assistForce);
    result.peakStretch = std::max(result.peakStretch,r.maxStretch);
    if (!retain) return;
    auto& f = result.frames.emplace_back();
    f.seconds = seconds;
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

struct RecordingStream::Impl {
    Controls controls;
    PhysicsSettings settings;
    MuscleRig muscles;
    Recording input;
    Pose neutral;
    BodyModel model;
    Schedule planned{};
    BodySession session;
    std::uint64_t clock{};
    std::array<Pose,2> prior{};
    RecordingResult result;
    double dt{};
    int padding{}, start{}, spacing{};
    std::size_t frameCount{}, nextJump{}, nextFrame{};
    std::vector<int> times;
    bool support{}, flying{};
    Status state{Status::invalid};

    Status prepare() {
        settings.movement = Movement::jump;
        settings.launch.reset();
        controls.phase = 0;
        controls.lift = 1;
        if (!jumpTarget(controls,settings,neutral) ||
            !compileBody(controls.species,neutral,settings.loadScale,model)) return Status::invalid;
        const auto status = schedule(input,neutral,planned);
        if (status != Status::ok) return status;
        // Keep the observation clock uniform. Reducing display samples
        // on long takes never changes the minimum integration rate.
        const int intervals = std::min(static_cast<int>(max_recording_samples-1),
                                       static_cast<int>(std::ceil(input.seconds*60)));
        spacing = std::max(4,static_cast<int>(std::ceil(input.seconds*240/intervals)));
        frameCount = static_cast<std::size_t>(intervals)+1;
        result.ticks = intervals*spacing;
        dt = input.seconds/result.ticks;
        times = displayTicks(std::span(planned).first(input.jumps.size()),result.ticks,spacing,dt);
        padding = static_cast<int>(std::ceil(.75/dt));
        return Status::ok;
    }

    void landing(int t) noexcept {
        // Flights can be shorter than an output interval on a long clip.
        // Observe support at every solver tick, once per scheduled apex.
        if (nextJump < input.jumps.size() &&
            t == static_cast<int>(std::llround(input.jumps[nextJump].apex/dt))) {
            flying = support && session.report().groundForce.z == 0;
            support = false;
            ++nextJump;
        }
        if (support || session.report().contacts == 0) return;
        for (std::size_t j = 0; j < model.count; ++j) {
            if (!model.points[j].foot || session.report().contact[j].z <= dt*model.totalMass*9.81*1e-7)
                continue;
            if (flying) ++result.supportedLandings;
            support = true;
            flying = false;
            break;
        }
    }

    Status advance(const RecordingProgress& progress) {
        if (state != Status::ok || start > result.ticks) return Status::invalid;
        if (progress && !progress(start*100/result.ticks)) return Status::cancelled;
        result.frames.clear();
        const auto arcs = std::span(planned).first(input.jumps.size());
        // Carry position and velocity through each planning boundary.
        const int end = (result.ticks-start < 1680) ? result.ticks : start+1440;
        int left = start-padding, right = end+padding;
        const double horizon = right*dt;
        for (const auto& arc : arcs) {
            if (arc.start > horizon) break;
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
            if (arc != arcs.end() && arc->start <= horizon && time >= arc->start &&
                (start || i >= left+padding) && i <= right-padding) {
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
        settings.excitationTicks = static_cast<std::uint64_t>(result.ticks);
        if (!start) settings.excitationStartTick = static_cast<std::uint64_t>(-left);
        if (!start && !session.begin(controls.species,path[0],path[1],settings,dt,muscles.count ? &muscles : nullptr))
            return Status::invalid;
        for (int t = start ? start : left+1; t <= end; ++t) {
            const auto& p = path[static_cast<std::size_t>(t-left)];
            const auto push = t == result.ticks/4 ? settings.push : Vec3{};
            if (!session.advance(++clock,p,push)) return Status::simulation;
            if (t >= 0) {
                landing(t);
                const bool retain = times.empty() ? t%spacing == 0 :
                                    nextFrame < times.size() && t == times[nextFrame];
                capture(session,t == result.ticks ? input.seconds : t*dt,dt,retain,result);
                if (retain) ++nextFrame;
            }
            if (progress && t%100 == 0 && !progress(std::max(0,t)*100/result.ticks))
                return Status::cancelled;
        }
        start = end+1;
        return Status::ok;
    }
};

RecordingStream::RecordingStream() : impl_(std::make_unique<Impl>()) {}
RecordingStream::~RecordingStream() = default;

RecordingStatus RecordingStream::begin(Controls controls, PhysicsSettings settings,
                                        Recording input, const MuscleRig* muscles) {
    auto job = std::make_unique<Impl>();
    job->controls = std::move(controls);
    job->settings = settings;
    job->input = std::move(input);
    if (muscles) job->muscles = *muscles;
    job->state = job->prepare();
    impl_ = std::move(job);
    return impl_->state;
}

RecordingStatus RecordingStream::advance(const RecordingProgress& progress) {
    impl_->state = impl_->advance(progress);
    return impl_->state;
}

bool RecordingStream::done() const noexcept {
    return impl_->state != Status::ok || impl_->start > impl_->result.ticks;
}

std::size_t RecordingStream::frameCount() const noexcept { return impl_->frameCount; }
const RecordingResult& RecordingStream::window() const noexcept { return impl_->result; }

RecordingStatus simulateRecording(Controls controls, PhysicsSettings settings,
    const Recording& input, RecordingResult& output, const MuscleRig* muscles,
    const RecordingProgress& progress) {
    RecordingStream stream;
    const auto status = stream.begin(std::move(controls),settings,input,muscles);
    if (status != Status::ok) return status;
    std::vector<RecordedFrame> frames;
    frames.reserve(stream.frameCount());
    while (!stream.done()) {
        const auto step = stream.advance(progress);
        if (step != Status::ok) return step;
        const auto& batch = stream.window().frames;
        frames.insert(frames.end(),batch.begin(),batch.end());
    }
    if (frames.size() != stream.frameCount()) return Status::simulation;
    if (progress && !progress(100)) return Status::cancelled;
    auto result = stream.window();
    result.frames = std::move(frames);
    output = std::move(result);
    return Status::ok;
}
} // namespace af
