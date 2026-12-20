#include <af/motion_file.hpp>

#include <chrono>
#include <cmath>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <locale>
#include <sstream>
#include <stdexcept>

namespace {
using namespace af;
namespace fs = std::filesystem;
void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

struct Scratch {
    fs::path directory = fs::current_path() / ("motion-" +
        std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
    fs::path path = directory / u8"跳.afmotion.json";
    Scratch() { require(fs::create_directory(directory), "scratch collision"); }
    Scratch(const Scratch&) = delete;
    Scratch& operator=(const Scratch&) = delete;
    ~Scratch() {
        std::error_code ec;
        fs::remove(path, ec);
        fs::remove(directory, ec);
    }
    void write(const std::string& data) const {
        std::ofstream file(path, std::ios::binary);
        file << data;
        file.close();
        require(file.good(), "write fixture");
    }
};

std::string document(const Project& take, std::size_t head) {
    std::ostringstream text;
    text << R"({"format":"ActionFigure motion","version":1,"take":)";
    require(writeProject(text, take), "embed project");
    text << R"(,"track":{"seconds":3,"joints":[)" << head
         << R"(],"rotations":[0,0,0,1,0,0.09983341664682815,0,0.9950041652780258],)"
         << R"("jumps":[{"apex":1.5,"lift":1}]}})";
    return text.str();
}

void replay(const Scratch& file, Species species, bool acting) {
    Project p;
    p.controls = {.species = species, .acting = acting};
    p.profile.rig.species = species;
    p.physics = {.assisted = false, .movement = Movement::jump, .muscleOnly = true};
    p.travel = false;
    Pose base;
    require(recordingStance(p.controls, p.physics.loadScale, base), "stance");
    std::size_t head = 0;
    while (head < base.count && base.joints[head].name != "Head") ++head;
    require(head < base.count, "head");
    file.write(document(p, head));
    MotionFile input;
    RecordingResult result;
    Pose stance;
    require(loadMotion(file.path, input) && solveMotion(input, stance, result), "native recording");
    require(result.frames.size() == 181 && result.ticks == 720 && stance.duration == 3 &&
            result.peakAssist == 0 && result.peakError < .003, "clock or drive");
    require(result.frames.front().contacts && !result.frames[90].contacts &&
            result.frames[90].force == 0 && result.frames.back().contacts, "flight and landing");
    for (const auto& f : result.frames) {
        for (bool target : {false, true}) {
            Pose pose;
            const auto& x = target ? f.target : f.solved;
            require(recordingPose(stance, f, target, pose) && pose.count == base.count, "display pose");
            for (std::size_t j = 0; j < pose.count; ++j)
                require(length(pose.joints[j].position - x[j]) == 0 &&
                        pose.joints[j].planted == (pose.joints[j].foot && f.planted[j]), "point or support");
            require((pose.prop.kind != Prop::none) == acting, "payload");
            if (acting) {
                const auto grip = static_cast<std::size_t>(pose.prop.joint);
                require(length(x[grip] + pose.prop.axis * (.5 * pose.prop.length) - x[pose.count]) < 1e-7,
                        "payload centre");
            }
        }
    }
    const auto* frames = result.frames.data();
    input.take.travel = true;
    require(!solveMotion(input, stance, result) && result.frames.data() == frames, "unsafe replacement");
    auto bad = result.frames.front();
    bad.solved[0].x = std::numeric_limits<double>::infinity();
    Pose untouched;
    require(!recordingPose(stance, bad, false, untouched) && untouched.count == 0, "non-finite pose");
    if (acting) {
        stance.prop.joint = -1;
        require(!recordingPose(stance, result.frames.back(), true, untouched), "negative grip");
    }
}

void malformed(const Scratch& file) {
    Project p;
    p.physics.movement = Movement::jump;
    p.travel = false;
    const auto source = document(p, 1);
    MotionFile accepted;
    file.write(std::string(1024 * 1024, ' ') + source);
    require(loadMotion(file.path, accepted), "recording over one MiB");
    const auto* previous = accepted.track.rotations.data();
    auto reject = [&](const std::string& before, const std::string& after) {
        auto data = source;
        data.replace(data.find(before), before.size(), after);
        file.write(data);
        require(!loadMotion(file.path, accepted) && accepted.track.rotations.data() == previous,
                "bad input replaced capture");
    };
    reject("ActionFigure motion", "ActionFigure");
    reject("\"version\":1", "\"version\":2");
    reject("\"seconds\":3", "\"seconds\":3,\"seconds\":2");
    reject("\"seconds\":3", "\"seconds\":86401");
    reject("\"seconds\":3", "\"seconds\":null");
    reject("[1]", "[0]");
    reject("[1]", "[1.99]");
    reject("[1]", "[1e35]");
    reject("[0,0,0,1", "[0,0,0,0");
    reject("[0,0,0,1", "[0,0,0");
    reject("\"apex\":1.5", "\"apex\":0.01");
    reject("\"lift\":1", "\"lift\":2");
    reject("\"seconds\":3", std::string(1, '\0') + "\"seconds\":3");
    file.write(source);
    fs::resize_file(file.path, 192 * 1024 * 1024 + 1);
    require(!loadMotion(file.path, accepted) && accepted.track.rotations.data() == previous, "size bound");
}

void dense(const Scratch& file) {
    Project p;
    p.physics.movement = Movement::jump;
    p.travel = false;
    std::ostringstream encoded;
    require(writeProject(encoded, p), "dense project");
    auto text = std::string(R"({"format":"ActionFigure motion","version":1,"take":)") + encoded.str() +
                R"(,"track":{"seconds":86400,"joints":[1],"jumps":[],"rotations":[)";
    for (std::size_t i = 0; i < max_recording_samples; ++i) text += (i == 0 ? "0,0,0,1" : ",0,0,0,1");
    MotionFile accepted;
    file.write(text + "]}}");
    require(loadMotion(file.path, accepted) && accepted.track.rotations.size() == max_recording_samples,
            "dense recording");
    file.write(text + ",0,0,0,1]}}");
    require(!loadMotion(file.path, accepted) && accepted.track.rotations.size() == max_recording_samples,
            "excess row");
    std::stop_source cancel;
    cancel.request_stop();
    Pose stance;
    RecordingResult result;
    require(!solveMotion(accepted,stance,result,cancel.get_token()) && result.frames.empty(),"cancel");
}

// Optional cross-host parity stream. Keep model axes and include the
// unnormalized prop point so the comparison measures actual positions.
void emit(const fs::path& path) {
    MotionFile input;
    Pose stance;
    RecordingResult result;
    require(loadMotion(path, input) && solveMotion(input, stance, result), "motion import failed");
    const auto count = stance.count + (stance.prop.kind != Prop::none);
    std::cout.imbue(std::locale::classic());
    std::cout << std::setprecision(17);
    for (const auto& f : result.frames) {
        std::cout << f.force << ' ' << f.contacts;
        for (std::size_t j = 0; j < count; ++j) {
            const auto& v = f.solved[j];
            std::cout << ' ' << v.x << ' ' << v.y << ' ' << v.z;
        }
        std::cout << '\n';
    }
    require(std::cout.good(), "parity output");
}
} // namespace

int main(int argc, char** argv) try {
    if (argc == 2) {
        emit(argv[1]);
        return 0;
    }
    require(argc == 1, "expected one optional motion path");
    Scratch file;
    for (int species = 0; species < 6; ++species)
        for (bool acting : {false, true}) replay(file, static_cast<af::Species>(species), acting);
    malformed(file);
    dense(file);
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
