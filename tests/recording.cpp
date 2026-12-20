#include <af/recording.hpp>
#include <af/motion.hpp>

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;
void check(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}
void exercise(Controls c, double duration = 3) {
    Pose base;
    check(sample(c,base),"base");
    std::size_t head = 0;
    while (head < base.count && base.joints[head].name != "Head") ++head;
    check(head < base.count,"head");
    Recording input{duration,{head},{{},{{0,std::sin(.13),0},std::cos(.13)}},{{1.5,1}}};
    if (duration > 6) input.jumps.push_back({6,.75});
    PhysicsSettings drive{.assisted=false,.muscleOnly=true};
    RecordingResult r;
    MuscleRig rig;
    rig.count = 1;
    rig.muscles[0] = {.origin={1},.insertion={static_cast<int>(head)},.capacity=.01,
        .excitation=1,.restLength=2,.onset=.8,.release=.9};
    const auto status = simulateRecording(c,drive,input,r,duration > 6 ? &rig : nullptr);
    std::cout << int(c.species) << " load " << c.acting << " duration " << duration
              << " status " << int(status) << " peak " << r.peakError << " slip " << r.peakSlip
              << " stretch " << r.peakStretch << " force " << r.peakForce << '\n';
    check(status == RecordingStatus::ok,"recording");
    check(r.frames.size() == static_cast<std::size_t>(duration*60)+1 && r.peakAssist == 0,"clock/guide");
    if (duration > 6)
        check(r.frames[600].authoredActivation == 0 && r.frames[660].authoredActivation > .99 &&
              r.frames[720].authoredActivation < .001,"authored muscle clock");
    check(r.peakError < .003 && r.peakSlip < .002 && r.peakStretch < 1e-7,"tracking");
    for (const auto& jump : input.jumps) {
        const auto apex = static_cast<std::size_t>(jump.apex*60);
        const auto& f = r.frames[apex];
        check(!f.contacts && f.force == 0 && f.com.z > r.frames.front().com.z+.015,"airborne");
        check(length((r.frames[apex-1].com+r.frames[apex+1].com-2*f.com)*3600+Vec3{0,0,9.81}) < 1e-5,
              "ballistic acceleration");
        check(r.frames[apex-48].contacts && r.frames[apex+48].contacts,"ground");
    }
    check(r.frames.back().contacts && r.peakForce > 0,"landing");
    check(r.supportedLandings == input.jumps.size(),"substep landings");
    // Even at a day per timeline, retain the entire short flight
    // within the first window. Cancellation must stop the next solve.
    RecordingStream stream;
    auto sparse = input;
    sparse.seconds = max_recording_seconds;
    sparse.jumps = {{2,.5}};
    check(stream.begin(c,drive,sparse)==RecordingStatus::ok &&
          stream.frameCount()==max_recording_samples && stream.advance()==RecordingStatus::ok,"long clock");
    bool airborne = false;
    double prior = -1;
    for (const auto& frame : stream.window().frames) {
        check(frame.seconds > prior,"strict time");
        prior = frame.seconds;
        if (std::abs(frame.seconds-2)<.003 && frame.force==0) airborne=true;
    }
    check(airborne && stream.window().supportedLandings==1,"preserved flight between sparse samples");
    check(stream.advance([](int){return false;})==RecordingStatus::cancelled && stream.done(),"cancel");
    check(length(r.frames.back().target[head]-r.frames.front().target[head]) > .002,"no wrap");
    check(length(r.frames.back().solved[head]-r.frames.front().solved[head]) > .002,"solved endpoint");
    Pose neutral;
    check(recordingStance(c,1,neutral), "neutral");
    auto adjacent = input;
    adjacent.seconds = 6;
    adjacent.jumps = {{1.01,1},{1.01+neutral.duration,1}};
    check(validRecording(adjacent,neutral),"exactly adjacent jumps");
    adjacent.jumps.back().apex -= 1e-6;
    check(!validRecording(adjacent,neutral),"real overlap");
    if (!c.acting && c.species==Species::human) {
        adjacent.seconds = 36;
        adjacent.jumps.clear();
        for (int i=0; i<22; ++i) adjacent.jumps.push_back({1+i*neutral.duration,1});
        check(stream.begin(c,drive,adjacent)==RecordingStatus::ok &&
              stream.advance()==RecordingStatus::ok,"bounded look-ahead across adjacent launches");
    }
    const auto count = r.frames.size();
    input.jumps.push_back(input.jumps.back());
    check(simulateRecording(c,drive,input,r) == RecordingStatus::timing,"overlap");
    input.jumps.clear();
    input.rotations.back().w = std::numeric_limits<double>::quiet_NaN();
    check(simulateRecording(c,drive,input,r) == RecordingStatus::invalid && r.frames.size()==count,"atomic");
}
}
int main() {
    try {
        for (int i = 0; i < 6; ++i)
            for (bool load : {false,true}) exercise({.species=static_cast<af::Species>(i),.acting=load});
        exercise({.acting=true},13);
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
