#include <af/preview.hpp>
#include <af/recording.hpp>
#include <af/mocap.hpp>
#include <af/anatomy.hpp>
#include <af/motion.hpp>
#include <af/experiments.hpp>

// No operating system streams are installed in the isolated reactor.
// Convert fatal libc++abi diagnostics into a trap handled by its owner.
extern "C" [[noreturn]] void __wrap___abort_message(const char*, ...) { __builtin_trap(); }

// The prebuilt libc++ string/memory routines also have a weak diagnostic
// hook. This reactor has no WASI file descriptors, even on fatal errors.
_LIBCPP_BEGIN_NAMESPACE_STD
void __libcpp_verbose_abort(const char*, ...) noexcept { __builtin_trap(); }
_LIBCPP_END_NAMESPACE_STD

// Exactly one writer per WebAssembly instance. Results are copied by the JS
// adapter before the next call. Each clip owns all its frames. No heap view crosses calls.
namespace {
af::Take take;
af::FootPlacement placement{};
// Check the export knots and the intervening half-steps before publishing
// a planted edit. The continuous player normally evaluates its exact phase.
constexpr int fitSteps = 2 * af::steps;
af::Controls controls;
af::RigDesign standard;
std::shared_ptr<af::RigDesign> draft;
std::array<char, 48> label{};
std::array<double, 6> boneInfo{};
af::PhysicsClip clip;
af::Recording recording;
af::RecordingStream stream;
af::MocapCorrector corrector;
// One bounded reactor row. Compiled joint locations and optional prop
// axis precede each foot's planar pad X/Z, heading X/Z and weight.
std::array<double,3*af::max_points + 5*af::max_mocap_feet + 3> mocap{};
bool correcting{};
std::array<double, 12 + 7 * af::max_points> recordedFrame{};
af::MuscleRig stagedRig, activeRig;
std::array<double, 20> route{};
std::array<double, 2> estimate{};
std::array<double, 1 + 6 * af::max_muscles> muscleStats{};
std::array<double, 8 + 12 * (af::max_points - 1)> driveStats{};

bool reference(int species, af::Pose& pose, af::BodyModel& body, const af::RigPtr& design) {
    if (species < 0 || species > static_cast<int>(af::Species::elephant)) return false;
    const auto id = static_cast<af::Species>(species);
    af::Controls neutral{id};
    neutral.design = design;
    return af::sample(neutral, pose) && af::compileBody(id, pose, 1, body);
}
std::array<double, 17> stats{};
std::array<af::Key, af::max_keys> keys{};
std::size_t keyCount{};
bool ready{};
std::array<af::Key, af::max_keys> staged{};
std::size_t count{};
bool overflow{};
bool stagedOffsets{}, fitted{};
af::Pose frame;
std::array<double, 9 + 9 * af::max_joints> output{};
std::array<double, 3> edit{};
}

#define AF_EXPORT(name) extern "C" __attribute__((export_name(#name)))

AF_EXPORT(beginEdit) void beginEdit() {
    correcting = false;
    draft.reset();
    stagedRig = {};
    count = 0;
    overflow = false;
    stagedOffsets = false;
}

// The JS boundary copies bounded UTF-8 labels into a dedicated scratch area.
// No caller supplies raw application pointers. A failed edit never mutates
// an active design or a pose still holding a view of its names.
AF_EXPORT(rigTemplate) int rigTemplate(int species) {
    if (species < 0 || species > static_cast<int>(af::Species::elephant) ||
        !af::describeRig(static_cast<af::Species>(species), standard)) return -1;
    return standard.grip;
}

AF_EXPORT(sourceRole) int sourceRole(int species, int source) {
    if (source < 0 || species < 0 || species > static_cast<int>(af::Species::elephant)) return 0;
    const auto s = static_cast<af::Species>(species);
    return af::refittedSource(s, source) ? 2 : af::requiredSource(s, source) ? 1 : 0;
}

AF_EXPORT(templateBone) const double* templateBone(unsigned i) {
    if (i >= standard.bones.size()) return nullptr;
    const auto& b = standard.bones[i];
    boneInfo = {static_cast<double>(b.parent), b.radius, b.mass,
                static_cast<double>(reinterpret_cast<std::uintptr_t>(b.name.data())),
                static_cast<double>(b.name.size()), static_cast<double>(standard.bones.size())};
    return boneInfo.data();
}

AF_EXPORT(rigLabel) char* rigLabel() { return label.data(); }

AF_EXPORT(beginRig) bool beginRig(unsigned bytes, int grip, double size) {
    if (draft || !bytes || bytes > label.size()) return false;
    draft = std::make_shared<af::RigDesign>();
    draft->bones.reserve(af::max_joints);
    draft->name.assign(label.data(), bytes);
    draft->grip = grip;
    draft->size = size;
    return true;
}

AF_EXPORT(appendBone) bool appendBone(unsigned bytes, int parent, int source, double x, double y,
                                     double z, double radius, double mass, double scale) {
    if (!draft || draft->bones.size() >= af::max_joints || !bytes || bytes > label.size())
        return false;
    draft->bones.push_back({std::string(label.data(), bytes), parent, source, {x, y, z}, radius, mass, scale});
    return true;
}

AF_EXPORT(presetMuscle) const double* presetMuscle(int species, unsigned slot, int anatomy) {
    af::Pose pose;
    af::BodyModel body;
    af::AnatomicalProfile profile;
    if (!reference(species, pose, body, static_cast<int>(controls.species) == species ? controls.design : nullptr) || (anatomy != 0 && anatomy != 1)) return nullptr;
    if (anatomy) {
        if (!af::anatomicalMuscles(static_cast<af::Species>(species), pose, profile)) return nullptr;
    } else if (!af::defaultMuscles(body, pose, profile.rig)) return nullptr;
    if (slot >= profile.rig.count) return nullptr;
    const auto& m = profile.rig.muscles[slot];
    const auto name = anatomy ? profile.names[slot] : af::muscleName(m, pose, body.species);
    const auto& a = profile.inputs[slot];
    route = {static_cast<double>(m.origin.joint), m.origin.fraction,
             static_cast<double>(m.insertion.joint), m.insertion.fraction,
             static_cast<double>(m.guide.joint), m.guide.fraction,
             m.capacity, m.excitation, m.restLength, m.stiffness, m.damping, m.activationTime, m.onset, m.release,
             static_cast<double>(reinterpret_cast<std::uintptr_t>(name.data())), static_cast<double>(name.size()),
             a.massKg, a.fibreM, a.pennationDeg, a.stressPa};
    return route.data();
}

AF_EXPORT(estimateMuscle) const double* estimateMuscle(double massKg, double fibreM,
                                                      double pennationDeg, double stressPa) {
    af::MuscleEstimate result;
    if (!af::estimateMuscle({massKg, fibreM, pennationDeg, stressPa}, result)) return nullptr;
    estimate = {result.areaM2, result.forceN};
    return estimate.data();
}

AF_EXPORT(fitRoute) double fitRoute(int species, int a, double u, int b, double v, int g, double w) {
    af::Pose pose;
    af::BodyModel body;
    af::Muscle m{{a, u}, {b, v}};
    m.guide = {g, w};
    return reference(species, pose, body, static_cast<int>(controls.species) == species ? controls.design : nullptr) && af::fitMuscle(body, pose, m) ? m.restLength : 0;
}

AF_EXPORT(appendMuscle) bool appendMuscle(int a, double u, int b, double v, int g, double w,
                                         double capacity, double excitation, double restLength,
                                         double stiffness, double damping, double time, double onset, double release) {
    if (stagedRig.count >= af::max_muscles) {
        overflow = true;
        return false;
    }
    stagedRig.muscles[stagedRig.count++] =
        {{a, u}, {b, v}, capacity, excitation, restLength, stiffness, damping, time, {g, w}, onset, release};
    return true;
}

AF_EXPORT(appendKey) bool appendKey(int joint, int step, double x, double y, double z,
                                    double dx, double dy, double dz, int hasOffset) {
    if (count == staged.size() || (hasOffset != 0 && hasOffset != 1)) {
        overflow = true;
        return false;
    }
    auto& key = staged[count++];
    key = {joint, step, {x, y, z}};
    if (hasOffset) {
        key.offset = af::Vec3{dx, dy, dz};
        stagedOffsets = true;
    }
    return true;
}

AF_EXPORT(commitEdit) int commitEdit(int species, double stride, double lift, double action, int acting,
                                    unsigned drivePoint, int plantFeet, double probePhase, int checkFloor) {
    if (overflow || species < 0 || species > static_cast<int>(af::Species::elephant) ||
        (acting != 0 && acting != 1) || (plantFeet != 0 && plantFeet != 1) || probePhase > 1) return false;
    af::Controls next{static_cast<af::Species>(species), 0, stride, lift, action, acting != 0};
    next.design = std::move(draft);
    if (drivePoint) {
        af::Pose pose;
        if (!af::sample(next, pose) || drivePoint >= pose.count + acting) return false;
    }
    stagedRig.species = next.species;
    if (stagedRig.count) {
        af::Pose pose;
        af::BodyModel body;
        if (!reference(species, pose, body, next.design) || !af::validMuscleProfile(body, pose, stagedRig)) return false;
    }
    af::Take candidate;
    if (!candidate.replace(next, std::span(staged).first(count))) return false;
    const auto mode = plantFeet ? af::FootPlacement::preserveGait : af::FootPlacement::authored;
    // Only an isolated scratch instance may probe a single pose while
    // fitting a drag. The editor still validates the whole candidate.
    const bool single = probePhase >= 0;
    const bool check = count && (plantFeet || stagedOffsets);
    if (check) {
        af::Pose probe;
        for (int i = 0; i <= (single ? 0 : fitSteps); ++i) {
            const double phase = single ? probePhase : static_cast<double>(i) / fitSteps;
            if (!candidate.evaluate(phase, probe, mode)) return -1;
            // Auto pose also moves remote branches such as jaws and tails.
            // Apply this extra constraint to generated poses only, so an
            // artist's existing free-rotation keys remain editable.
            if (checkFloor)
                for (std::size_t j = 0; j < probe.count; ++j)
                    if (probe.joints[j].position.z < -1e-7) return -2;
        }
    }
    take = std::move(candidate);
    placement = mode;
    fitted = check && !single;
    activeRig = stagedRig;
    controls = next;
    keyCount = count;
    keys = staged;
    ready = true;
    clip.frames.clear();
    return true;
}

AF_EXPORT(angles) const double* angles(int joint, double phase) {
    const auto a = take.angles(joint, phase);
    edit = {a.x, a.y, a.z};
    return edit.data();
}

AF_EXPORT(offset) const double* offset(int joint, double phase) {
    const auto v = take.offset(joint, phase);
    edit = {v.x, v.y, v.z};
    return edit.data();
}

static const double* pack() {
    const auto& prop = frame.prop;
    std::size_t pos = 0;
    const auto put = [&](double v) { output[pos++] = v; };
    put(static_cast<double>(frame.count));
    put(frame.travel);
    put(frame.duration);
    put(static_cast<int>(prop.kind));
    put(prop.joint);
    put(prop.axis.x);
    put(prop.axis.y);
    put(prop.axis.z);
    put(prop.length);
    for (std::size_t i = 0; i < frame.count; ++i) {
        const auto& j = frame.joints[i];
        put(j.parent);
        put(j.position.x);
        put(j.position.y);
        put(j.position.z);
        put(j.radius);
        put(j.foot);
        put(j.planted);
        put(reinterpret_cast<std::uintptr_t>(j.name.data()));
        put(static_cast<double>(j.name.size()));
    }
    return output.data();
}

AF_EXPORT(recordStance) const double* recordStance(double load) {
    return ready && af::recordingStance(controls,load,frame) ? pack() : nullptr;
}

// Keep the trajectory fit on the same point masses as the native
// constraint solve. The final particle, if present, is the prop centre.
AF_EXPORT(mocapMasses) const double* mocapMasses(double load) {
    af::BodyModel model;
    if (!recordStance(load) || !af::compileBody(controls.species,frame,load,model)) return nullptr;
    static std::array<double, 1 + af::max_points> masses{};
    masses[0] = static_cast<double>(model.count);
    for (std::size_t i=0; i<model.count; ++i) masses[i+1] = model.points[i].mass;
    return masses.data();
}

AF_EXPORT(beginMocap) double* beginMocap(double load, double friction) {
    correcting = recordStance(load) && corrector.begin(controls.species,frame,load,friction);
    if (!correcting) return nullptr;
    // Publish the actual widths once. The first input frame then reuses
    // these slots. No caller-supplied offset selects a native joint.
    mocap[0] = static_cast<double>(3*corrector.model().count);
    mocap[1] = static_cast<double>(5*corrector.footCount());
    return mocap.data();
}

static bool solveMocap(double seconds, unsigned stride, unsigned anchors, bool guideOnly) {
    const auto& model = corrector.model();
    if (!correcting || stride != 3*model.count || anchors != 5*corrector.footCount()) return false;
    const bool loaded = model.prop != af::Prop::none;
    const auto joints = model.count - (loaded ? 1u : 0u);
    af::MocapSample sample{};
    auto read = [](std::size_t k) { return af::Vec3{mocap[k],-mocap[k+2],mocap[k+1]}; };
    for (std::size_t i=0; i<joints; ++i) sample.points[i] = read(3*i);
    if (loaded) {
        const auto& link = model.points[joints];
        const auto grip = static_cast<std::size_t>(link.parent);
        sample.points[joints] = sample.points[grip] + read(3*joints)*link.rest;
    }
    for (std::size_t j=0; j<corrector.footCount(); ++j) {
        const auto k = stride+5*j;
        sample.feet[j] = {{mocap[k],-mocap[k+1],0},{mocap[k+2],-mocap[k+3],0},mocap[k+4]};
    }
    af::MocapResult result{};
    if (guideOnly) {
        if (!corrector.guide(sample,result.points)) return false;
    } else if (!corrector.advance(sample,seconds,result)) return false;
    auto put = [](std::size_t k, af::Vec3 v) {
        mocap[k] = v.x;
        mocap[k+1] = v.z;
        mocap[k+2] = -v.y;
    };
    for (std::size_t i=0; i<joints; ++i) put(3*i,result.points[i]);
    if (loaded) {
        const auto grip = static_cast<std::size_t>(model.points[joints].parent);
        put(3*joints,af::normalized(result.points[joints]-result.points[grip]));
    }
    mocap[stride+anchors] = result.ticks;
    mocap[stride+anchors+1] = result.normalImpulse;
    mocap[stride+anchors+2] = result.maxCorrection;
    return true;
}

AF_EXPORT(stepMocap) bool stepMocap(double seconds, unsigned stride, unsigned anchors) {
    return solveMocap(seconds,stride,anchors,false);
}

AF_EXPORT(guideMocap) bool guideMocap(unsigned stride, unsigned anchors) {
    return solveMocap(0,stride,anchors,true);
}

AF_EXPORT(beginRecording) void beginRecording(double seconds) {
    recording = {};
    recording.seconds = seconds;
}

AF_EXPORT(recordJoint) bool recordJoint(unsigned i) {
    if (recording.joints.size() >= 16 || i >= af::max_joints) return false;
    recording.joints.push_back(i);
    return true;
}

AF_EXPORT(recordRotation) bool recordRotation(double x, double y, double z, double w) {
    if (recording.rotations.size() >= af::max_recording_samples*16) return false;
    recording.rotations.push_back({{x,y,z},w});
    return true;
}

AF_EXPORT(recordJump) bool recordJump(double apex, double lift) {
    if (recording.jumps.size() >= af::max_recording_jumps) return false;
    recording.jumps.push_back({apex,lift});
    return true;
}

AF_EXPORT(solveRecording) int solveRecording(double mu, double load, double strength,
        int assist, double kick, int muscleOnly, double capacity, unsigned point, int channel,
        double scale, double responseMs) {
    if (!ready || keyCount || !(kick >= -.3 && kick <= .3)) return -1;
    af::PhysicsSettings s{.friction=mu,.loadScale=load,.strength=strength,
        .assisted=assist!=0,.movement=af::Movement::jump,.muscleOnly=muscleOnly!=0,
        .capacity=capacity,.condition={point,channel,scale,responseMs}};
    af::BodyModel model;
    if (!recordStance(load) || !af::compileBody(controls.species,frame,load,model)) return -1;
    s.push = {0,model.totalMass*kick,0};
    const auto status = stream.begin(controls,s,std::move(recording),activeRig.count ? &activeRig : nullptr);
    if (status != af::RecordingStatus::ok) return -static_cast<int>(status);
    stats[6] = model.totalMass;
    return static_cast<int>(stream.frameCount());
}

AF_EXPORT(nextWindow) int nextWindow() {
    const auto status = stream.advance();
    if (status != af::RecordingStatus::ok) return -static_cast<int>(status);
    const auto& recorded = stream.window();
    stats = {recorded.peakError, recorded.peakSlip, recorded.peakForce,
             recorded.peakAssist, recorded.peakStretch, recorded.peakTime, stats[6],
             static_cast<double>(recorded.supportedLandings)};
    return static_cast<int>(recorded.frames.size());
}

AF_EXPORT(recordPeaks) const double* recordPeaks() { return stats.data(); }

AF_EXPORT(recordPeakDetails) const double* recordPeakDetails() {
    const auto& r = stream.window();
    static std::array<double, 3> details{};
    details = {r.peakErrorTime, static_cast<double>(r.peakErrorPoint), r.peakSlipTime};
    return details.data();
}

AF_EXPORT(recordFrame) const double* recordFrame(unsigned i, unsigned points) {
    const auto& recorded = stream.window();
    if (i >= recorded.frames.size() || points > af::max_points) return nullptr;
    const auto& f = recorded.frames[i];
    std::size_t n = 0;
    const auto vec = [&](af::Vec3 v) {
        recordedFrame[n++] = v.x;
        recordedFrame[n++] = v.z;
        recordedFrame[n++] = -v.y;
    };
    vec(f.com);
    recordedFrame[n++] = f.force;
    recordedFrame[n++] = f.contacts;
    recordedFrame[n++] = f.error;
    recordedFrame[n++] = f.slip;
    recordedFrame[n++] = f.assist;
    for (unsigned j = 0; j < points; ++j) {
        vec(f.solved[j]);
        vec(f.target[j]);
        recordedFrame[n++] = j < af::max_joints && f.planted[j];
    }
    recordedFrame[n] = f.seconds;
    return recordedFrame.data();
}

AF_EXPORT(evaluate) const double* evaluate(double phase) {
    if (take.evaluate(phase, frame, placement)) return pack();
    // An extremely narrow reach violation between checks must never switch
    // to a free foot for one frame. Hold the closest validated pose instead.
    if (!fitted || !(phase >= 0 && phase <= 1)) return nullptr;
    const double held = static_cast<int>(phase * fitSteps + .5) / static_cast<double>(fitSteps);
    if (!take.evaluate(held, frame, placement)) return nullptr;
    // The viewport adds root travel at the requested phase, even on a hold.
    for (std::size_t i = 0; i < frame.count; ++i)
        frame.joints[i].position.x += (held - phase) * frame.travel;
    return pack();
}

AF_EXPORT(simulateBody) bool simulateBody(int movement, double mu, double load, double strength,
                                         int assist, double kick, double speed, int muscleOnly,
                                         double capacity, unsigned point, int channel, double scale,
                                         double responseMs, int cycles, double gravity) {
    clip.frames.clear();
    if (!ready || movement < 0 || movement > static_cast<int>(af::Movement::leap) ||
        (assist != 0 && assist != 1) || (muscleOnly != 0 && muscleOnly != 1) ||
        (!muscleOnly && capacity != 1) || !(kick >= -.3 && kick <= .3)) return false;
    af::PhysicsSettings settings{.friction = mu, .loadScale = load, .strength = strength,
        .assisted = assist != 0, .gravity = gravity, .movement = static_cast<af::Movement>(movement),
        .muscleOnly = muscleOnly != 0, .capacity = capacity,
        .condition = {point, channel, scale, responseMs}};
    if (kick != 0) {
        af::BodyModel model;
        if (!take.evaluate(0, frame) || !af::compileBody(controls.species, frame, load, model)) return false;
        settings.push = {0, model.totalMass * kick, 0};
    }
    return af::simulate(controls, settings, clip, std::span(keys).first(keyCount), speed,
                        activeRig.count ? &activeRig : nullptr, cycles);
}

AF_EXPORT(physicalFrame) const double* physicalFrame(unsigned i) {
    if (clip.frames.size() < 2 || i >= clip.frames.size()) return nullptr;
    const auto& f = clip.frames[i];
    frame = f.pose;
    // Studio and glTF baking both expect treadmill coordinates.
    const double dx = clip.travel * i / (af::steps * clip.cycles);
    for (std::size_t j = 0; j < frame.count; ++j) frame.joints[j].position.x -= dx;
    stats = {clip.mass, clip.propMass, f.com.x, f.com.y, f.com.z, f.groundForce.z,
             f.assistForce, f.trackingError, f.slip, f.maxStretch, static_cast<double>(clip.ticks),
             f.peakTension, f.peakActivation, f.motorWork, f.locomotorWork,
             static_cast<double>(f.saturated), static_cast<double>(f.routes)};
    return pack();
}

AF_EXPORT(physicalMuscles) const double* physicalMuscles(unsigned i) {
    if (i >= clip.frames.size()) return nullptr;
    const auto& f = clip.frames[i];
    muscleStats[0] = f.muscleScale;
    std::size_t n = 1;
    for (std::size_t j = 0; j < activeRig.count; ++j) {
        const auto& m = f.muscles[j];
        muscleStats[n++] = m.length;
        muscleStats[n++] = m.rate;
        muscleStats[n++] = m.tension;
        muscleStats[n++] = m.activation;
        muscleStats[n++] = m.work;
        muscleStats[n++] = af::length(m.momentArm);
    }
    return muscleStats.data();
}

AF_EXPORT(physicalDrive) const double* physicalDrive(unsigned i) {
    if (i >= clip.frames.size()) return nullptr;
    const auto& f = clip.frames[i];
    const auto count = f.pose.count + (f.pose.prop.kind != af::Prop::none);
    if (count > af::max_points) return nullptr;
    const auto& limit = f.limit;
    driveStats[0] = f.limitTick;
    driveStats[1] = static_cast<double>(limit.point);
    driveStats[2] = static_cast<double>(limit.channel);
    driveStats[3] = static_cast<int>(limit.reason);
    driveStats[4] = limit.requested;
    driveStats[5] = limit.available;
    driveStats[6] = limit.missed;
    driveStats[7] = f.limitPads;
    // The root has no incoming rod. A held prop adds one grip after the last joint.
    std::size_t at = 8;
    for (std::size_t point = 1; point < count; ++point) {
        for (std::size_t k = 0; k < 6; ++k) {
            driveStats[at++] = f.activation[point][k];
            driveStats[at++] = f.tension[point][k];
        }
    }
    return driveStats.data();
}

AF_EXPORT(physicalFloorPeak) const double* physicalFloorPeak() {
    if (clip.frames.empty()) return nullptr;
    static std::array<double, 3> peak{};
    peak = {clip.floorPeak.force, static_cast<double>(clip.floorPeak.tick), clip.floorPeak.seconds};
    return peak.data();
}

AF_EXPORT(physicalStats) const double* physicalStats() {
    return stats.data();
}

AF_EXPORT(experimentTrace) const double* experimentTrace(int kind, double value) {
    af::ExperimentTrace samples;
    static std::array<double, 1 + 3 * (af::steps + 1)> trace{};
    static_assert(samples.size() == af::steps + 1);
    if (!af::experiment(kind, value, samples)) return nullptr;
    trace[0] = af::experimentInfo[static_cast<std::size_t>(kind)].seconds;
    std::size_t n = 1;
    for (const auto& s : samples) {
        trace[n++] = s.a;
        trace[n++] = s.b;
        trace[n++] = s.c;
    }
    return trace.data();
}
