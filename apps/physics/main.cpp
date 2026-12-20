#include <af/csv.hpp>
#include <af/glb.hpp>
#include <af/project.hpp>
#include <af/anatomy.hpp>
#include <af/muscle_profile.hpp>
#include <af/motion.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <charconv>
#include <chrono>
#include <cmath>
#include <exception>
#include <filesystem>
#include <iomanip>
#include <iostream>
#include <iterator>
#include <limits>
#include <memory>
#include <string_view>
#include <system_error>
#include <vector>

namespace {
using namespace af;
using Text = std::string_view;

constexpr Text help =
    "Usage: actionfigure-physics --matrix [--muscles]\n"
    "       actionfigure-physics --project take.af.json [--trace point | --floor-peak | --bake | --glb output.glb]\n"
    "       actionfigure-physics --project take.af.json --presets [--anatomy]\n"
    "       actionfigure-physics <species> --design\n"
    "       actionfigure-physics <species> --presets [--anatomy]\n"
    "       actionfigure-physics --estimate mass_kg fibre_m pennation_deg stress_Pa\n"
    "       actionfigure-physics <species> walk|jump|leap [--prop] [--unassisted | --muscles [--capacity 0..2]]\n"
    "         [--cycles 1..5] [--trace point | --floor-peak] [--profile take.af.json] [--condition point channel scale response_ms]\n"
    "         [--stride 0.5..1.2] [--lift 0.5..1.5] [--action 0..1] [--load 0.1..5]\n"
    "         [--strength 0..2] [--friction 0..2] [--push x y z]\n"
    "Species: human, dinosaur, crocodile, cheetah, giraffe, elephant\n"
    "Project CSV is in world coordinates. --glb and --bake follow the project root motion setting.\n"
    "--design writes an editable project. Use --project with --presets to fit pulls to its bones.\n"
    "Use --prop with --action and --load. A push applies an impulse in N s at 25%.\n"
    "Use --cycles only with walk --muscles. Each cycle has 120 output intervals.\n"
    "Use --muscles --trace point to write a joint or grip drive CSV (1-based, root excluded).\n"
    "Use --condition with --muscles. Choose channel 0..5 or -1 for the whole group,\n"
    "capacity scale 0..1 and response time 1..50 ms.\n"
    "Writes world-space particle CSV to stdout. --matrix instead writes measured\n"
    "metrics and simulation wall times for 36 default clips with and without props.\n"
    "--floor-peak writes JSON for the largest vertical floor reaction across all solver steps,\n"
    "with its first tick and interval end time. Tick zero means no positive reaction.\n"
    "Examples from the executable directory\n"
    "  ./actionfigure-physics human walk --floor-peak\n"
    "  ./actionfigure-physics human --design > rig.af.json\n"
    "  ./actionfigure-physics --project rig.af.json --presets --anatomy > profile.af.json\n"
    "  ./actionfigure-physics human leap --prop > sword.csv\n"
    "  ./actionfigure-physics crocodile walk --muscles --prop --cycles 3 --trace 5 > drive.csv\n"
    "  ./actionfigure-physics --matrix --muscles > matrix.csv\n";

struct Subject { Text name; Species id; };
struct Motion { Text name; Movement id; };
constexpr Subject subjects[]{
    {"human", Species::human}, {"dinosaur", Species::dinosaur}, {"crocodile", Species::crocodile},
    {"cheetah", Species::cheetah}, {"giraffe", Species::giraffe}, {"elephant", Species::elephant},
};
constexpr Motion motions[]{
    {"walk", Movement::walk}, {"jump", Movement::jump}, {"leap", Movement::leap},
};

bool number(Text input, double& value) noexcept {
    if (input.empty()) return false;
    const auto end = input.data() + input.size();
    const auto [next, error] = std::from_chars(input.data(), end, value);
    return error == std::errc{} && next == end && std::isfinite(value);
}

template<class T>
bool integer(Text input, T& value) noexcept {
    const auto end = input.data() + input.size();
    const auto result = std::from_chars(input.data(), end, value);
    return result.ec == std::errc{} && result.ptr == end;
}

bool parse(int argc, const char* const* argv, Controls& c, PhysicsSettings& settings,
           int& profile, int& cycles, std::size_t& trace, bool& peak) noexcept {
    if (argc < 3) return false;
    const auto subject = std::ranges::find(subjects, Text{argv[1]}, &Subject::name);
    const auto motion = std::ranges::find(motions, Text{argv[2]}, &Motion::name);
    if (subject == std::end(subjects) || motion == std::end(motions)) return false;
    c.species = subject->id;
    settings.movement = motion->id;
    struct Option { Text name; double& value; bool propOnly{}; bool used{}; };
    Option options[]{
        {"--stride", c.stride}, {"--lift", c.lift}, {"--action", c.action, true},
        {"--load", settings.loadScale, true}, {"--strength", settings.strength},
        {"--friction", settings.friction}, {"--capacity", settings.capacity},
    };
    bool pushed = false, conditioned = false, repeated = false;
    for (int i = 3; i < argc; ++i) {
        const Text flag = argv[i];
        if (flag == "--prop" && !c.acting) {
            c.acting = true;
        } else if ((flag == "--unassisted" || flag == "--muscles") && settings.assisted) {
            settings.assisted = false;
            settings.muscleOnly = flag == "--muscles";
        } else if (flag == "--floor-peak" && !peak && !trace) {
            peak = true;
        } else if (flag == "--trace" && !trace && !peak && i + 1 < argc) {
            if (!integer(argv[++i], trace) || !trace || trace >= max_points) return false;
        } else if (flag == "--cycles" && !repeated && i + 1 < argc) {
            if (!integer(argv[++i], cycles) || cycles < 1 || cycles > max_walk_cycles) return false;
            repeated = true;
        } else if (flag == "--profile" && !profile && i + 1 < argc) {
            profile = ++i;
        } else if (flag == "--condition" && !conditioned) {
            auto& local = settings.condition;
            if (argc - i < 5 || !integer(argv[i+1], local.point) || !integer(argv[i+2], local.channel) ||
                !number(argv[i+3], local.scale) || !number(argv[i+4], local.responseMs)) return false;
            i += 4;
            conditioned = true;
        } else if (flag == "--push" && !pushed) {
            auto& p = settings.push;
            if (argc - i < 4 || !number(argv[i+1], p.x) ||
                !number(argv[i+2], p.y) || !number(argv[i+3], p.z)) return false;
            pushed = true;
            i += 3;
        } else {
            const auto option = std::ranges::find(options, flag, &Option::name);
            if (option == std::end(options) || option->used || ++i == argc ||
                !number(argv[i], option->value)) return false;
            option->used = true;
        }
    }
    for (const auto& option : options)
        if (option.used && ((option.propOnly && !c.acting) ||
                            (option.name == "--capacity" && !settings.muscleOnly))) return false;
    return (!repeated || (settings.muscleOnly && settings.movement == Movement::walk)) &&
           ((!conditioned && !trace) || settings.muscleOnly) && valid(c) && valid(settings);
}

int writePeak(const PhysicsClip& clip) {
    const auto& peak = clip.floorPeak;
    std::cout << std::setprecision(17) << "{\"forceN\":" << peak.force << ",\"tick\":" << peak.tick
              << ",\"seconds\":" << peak.seconds << ",\"ticks\":" << clip.ticks
              << ",\"duration\":" << clip.duration << "}\n";
    return std::cout.flush() ? 0 : 1;
}

bool measure(const Subject& subject, const Motion& motion, bool loaded, bool muscles) {
    using Clock = std::chrono::steady_clock;
    const Controls controls{.species = subject.id, .acting = loaded};
    const PhysicsSettings settings{.assisted = !muscles, .movement = motion.id, .muscleOnly = muscles};
    PhysicsClip clip;
    const auto start = Clock::now();
    if (!simulate(controls, settings, clip) || clip.frames.size() != steps + 1) return false;
    const std::chrono::duration<double, std::milli> elapsed = Clock::now() - start;
    const Vec3 origin = clip.frames.front().com;
    double rise{}, clearance{}, assist{}, tracking{}, stretch{}, slip{};
    for (const auto& f : clip.frames) {
        if (muscles && (f.assistForce != 0 || f.motorWork != 0 ||
                        (&f != &clip.frames.front() && (f.peakTension <= 0 || f.saturated)))) return false;
        if (!finite(f.com) || !finite(f.groundForce) || !std::isfinite(f.assistForce) ||
            !std::isfinite(f.trackingError) || !std::isfinite(f.maxStretch) ||
            !std::isfinite(f.slip)) return false;
        double lowestPad = std::numeric_limits<double>::infinity();
        for (std::size_t i = 0; i < f.pose.count; ++i) {
            const auto& joint = f.pose.joints.at(i);
            if (!finite(joint.position)) return false;
            if (joint.foot) lowestPad = std::min(lowestPad, joint.position.z);
        }
        if (!std::isfinite(lowestPad)) return false;
        clearance = std::max(clearance, lowestPad);
        rise = std::max(rise, f.com.z - origin.z);
        assist = std::max(assist, f.assistForce);
        tracking = std::max(tracking, f.trackingError);
        stretch = std::max(stretch, f.maxStretch);
        slip = std::max(slip, f.slip);
    }
    std::cout << subject.name << ',' << motion.name << ',' << loaded << ',' << clip.mass << ','
              << clip.propMass << ',' << clip.duration << ',' << clip.frames.size() << ','
              << elapsed.count() << ',' << clip.travel << ',' << clip.frames.back().com.x - origin.x
              << ',' << rise << ',' << clearance << ',' << clip.floorPeak.force << ',' << assist << ','
              << tracking << ',' << stretch << ',' << slip << ',' << clip.ticks << '\n';
    return std::cout.good();
}

bool matrix(bool muscles) {
    std::cout << std::setprecision(10)
              << "species,movement,loaded,mass_kg,prop_kg,duration_s,frames,simulation_ms,"
                 "planned_travel_m,com_dx_m,com_rise_m,all_pads_clearance_m,peak_floor_z_N,"
                 "peak_guide_N,max_tracking_m,max_stretch_m,max_slip_m_s,ticks\n";
    for (const auto& subject : subjects) {
        for (const auto& motion : motions) {
            for (bool loaded : {false, true}) {
                if (!measure(subject, motion, loaded, muscles)) {
                    std::cerr << "Failed " << subject.name << ' ' << motion.name
                              << (loaded ? " with prop.\n" : " without prop.\n");
                    return false;
                }
            }
        }
    }
    return true;
}
} // namespace

#if defined(_WIN32) && defined(_MSC_VER)
int wmain(int argc, wchar_t** native) try {
    // Flags and enum names are ASCII. Keep the original wide file path.
    std::vector<std::string> arguments;
    for (int i = 0; i < argc; ++i) {
        const std::wstring_view arg{native[i]};
        arguments.emplace_back();
        for (wchar_t c : arg) arguments.back() += c < 128 ? static_cast<char>(c) : '?';
    }
    std::vector<const char*> argv;
    for (const auto& arg : arguments) argv.push_back(arg.c_str());
    const auto* flags = argv.data();
#else
int main(int argc, char** argv) try {
    const auto* flags = argv;
    const auto* native = argv;
#endif
    std::ios::sync_with_stdio(false);
    if (argc == 2 && Text{argv[1]} == "--help") {
        std::cout << help;
        return std::cout.flush() ? 0 : 1;
    }
    if (argc == 3 && Text{argv[2]} == "--design") {
        const auto subject = std::ranges::find(subjects, Text{argv[1]}, &Subject::name);
        RigDesign design;
        if (subject == std::end(subjects) || !describeRig(subject->id, design)) return 2;
        Project p;
        p.controls.species = p.profile.rig.species = subject->id;
        p.controls.design = std::make_shared<const RigDesign>(std::move(design));
        return writeProject(std::cout, p) && std::cout.flush() ? 0 : 1;
    }
    if (argc >= 2 && Text{argv[1]} == "--project") {
        Project p;
        std::size_t trace{};
        const bool bake = argc == 4 && Text{argv[3]} == "--bake";
        const bool peak = argc == 4 && Text{argv[3]} == "--floor-peak";
        const bool monitor = argc == 5 && Text{argv[3]} == "--trace" && integer(argv[4], trace) &&
                             trace > 0 && trace < max_points;
        const bool glb = argc == 5 && Text{argv[3]} == "--glb";
        const bool presets = (argc == 4 || (argc == 5 && Text{argv[4]} == "--anatomy")) &&
                             Text{argv[3]} == "--presets";
        if (glb) {
            const std::filesystem::path output{native[4]};
            const auto ext = output.extension();
            std::error_code error;
            if ((ext != ".glb" && ext != ".GLB") || std::filesystem::equivalent(output, native[2], error)) {
                std::cerr << "Choose a separate .glb output file.\n";
                return 2;
            }
        }
        if ((!bake && !peak && !monitor && !glb && !presets && argc != 3) || !loadProject(native[2], p) ||
            (monitor && !p.physics.muscleOnly)) {
            std::cerr << "Invalid physical project or unsupported project options.\n";
            return 2;
        }
        if (presets)
            return writePresets(std::cout, p.controls.species, argc == 5, p.controls.design) &&
                   std::cout.flush() ? 0 : 1;
        PhysicsClip clip;
        if (!simulateProject(p, clip)) {
            std::cerr << "Project simulation rejected.\n";
            return 1;
        }
        if (peak) return writePeak(clip);
        if (glb) {
            if (saveGlb(native[4], clip, p.travel)) return 0;
            std::cerr << "Could not write GLB.\n";
            return 1;
        }
        if (bake && !p.travel) {
            const double count = static_cast<double>(clip.frames.size() - 1);
            for (std::size_t step = 0; step < clip.frames.size(); ++step) {
                auto& f = clip.frames[step];
                const double shift = clip.travel * static_cast<double>(step) / count;
                f.com.x -= shift;
                for (std::size_t j = 0; j < f.pose.count; ++j) f.pose.joints[j].position.x -= shift;
            }
        }
        if (monitor && trace >= clip.frames.front().pose.count + p.controls.acting) {
            std::cerr << "Requested joint or grip is unavailable.\n";
            return 2;
        }
        const bool ok = monitor ? writeDriveCsv(std::cout, clip, trace) : writePhysicsCsv(std::cout, clip);
        return ok && std::cout.flush() ? 0 : 1;
    }
    if (argc == 6 && Text{argv[1]} == "--estimate") {
        MuscleArchitecture a;
        MuscleEstimate result;
        if (!number(argv[2], a.massKg) || !number(argv[3], a.fibreM) ||
            !number(argv[4], a.pennationDeg) || !number(argv[5], a.stressPa) ||
            !estimateMuscle(a, result)) return 2;
        std::cout << std::setprecision(17) << "{\"areaM2\":" << result.areaM2
                  << ",\"forceN\":" << result.forceN << "}\n";
        return std::cout.flush() ? 0 : 1;
    }
    if ((argc == 3 || (argc == 4 && Text{argv[3]} == "--anatomy")) && Text{argv[2]} == "--presets") {
        const auto subject = std::ranges::find(subjects, Text{argv[1]}, &Subject::name);
        return subject != std::end(subjects) && writePresets(std::cout, subject->id, argc == 4) &&
               std::cout.flush() ? 0 : 2;
    }
    if ((argc == 2 || (argc == 3 && Text{argv[2]} == "--muscles")) && Text{argv[1]} == "--matrix") {
        if (matrix(argc == 3) && std::cout.flush()) return 0;
    } else {
        Controls controls;
        PhysicsSettings settings;
        int profile{}, cycles = 1;
        std::size_t trace{};
        MuscleProfile custom;
        bool peak{};
        if (!parse(argc, flags, controls, settings, profile, cycles, trace, peak)) {
            std::cerr << help;
            return 2;
        }
        if (profile && !loadProfile(native[profile], controls.species, custom)) {
            std::cerr << "Unable to read a valid muscle profile for this skeleton.\n";
            return 2;
        }
        PhysicsClip clip;
        if (simulate(controls, settings, clip, {}, 1, profile ? &custom.rig : nullptr, cycles)) {
            if (peak) return writePeak(clip);
            if (trace && trace >= clip.frames.front().pose.count + controls.acting) {
                std::cerr << "Trace point is outside this skeleton and its active grip.\n";
                return 2;
            }
            if ((trace ? writeDriveCsv(std::cout, clip, trace) : writePhysicsCsv(std::cout, clip)) &&
                std::cout.flush()) return 0;
        }
    }
    std::cerr << "Simulation or output failed. Discard partial CSV.\n";
    return 1;
} catch (const std::exception& error) {
    std::cerr << "Simulation failed: " << error.what() << '\n';
    return 1;
}
