#include <af/muscle_profile.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <cstddef>
#include <iostream>

namespace {
using namespace af;
constexpr PhysicsSettings drive{.assisted = false, .muscleOnly = true};

bool recovery(const Controls& controls, double& worstSpeed) {
    MuscleProfile profile;
    if (!presetProfile(controls.species, profile, true)) return false;
    PhysicsClip calm;
    if (!simulate(controls, drive, calm, {}, 1, &profile.rig, 5) ||
        calm.frames.size() != 5 * steps + 1 || !(calm.duration > 0)) return false;
    const auto dt = calm.duration / (5 * steps);
    // At one quarter of the run, four cycles put the kick on a seam.
    // Five move it into single support or a different stance transition.
    for (const int cycles : {4, 5}) {
        for (const double kick : {-.10, .10}) {
            auto settings = drive;
            settings.push.y = calm.mass * kick;
            PhysicsClip run;
            const auto end = static_cast<std::size_t>(cycles * steps);
            if (!simulate(controls, settings, run, {}, 1, &profile.rig, cycles) ||
                run.frames.size() != end + 1 || run.mass != calm.mass ||
                run.ticks * 5 != calm.ticks * cycles) return false;
            const auto offset = [&](std::size_t i) { return run.frames[i].com - calm.frames[i].com; };
            if (length(offset(end / 4 - 1)) != 0 || !(offset(end / 4).y * kick > 0)) return false;
            for (std::size_t i = 1; i <= end; ++i) {
                const auto& f = run.frames[i];
                if (!(f.groundForce.z > 0 && f.com.z > .85 * calm.frames.front().com.z &&
                      f.assistForce == 0 && f.motorWork == 0 && f.maxStretch < 1e-6)) return false;
            }
            // A recovery step can move the body off the original path.
            // Compare the full last quarter-stride with an unpushed twin
            // so authored sway cancels and one brief stop cannot pass.
            for (auto i = end - steps / 4 + 1; i <= end; ++i) {
                const auto speed = length(offset(i) - offset(i - 1)) / dt;
                if (!(speed < .06)) {
                    std::cerr << "kick " << kick << ", cycles " << cycles << ", sample " << i
                              << ", speed error " << speed << '\n';
                    return false;
                }
                worstSpeed = std::max(worstSpeed, speed);
            }
        }
    }
    return true;
}
} // namespace

int main() {
    double worstSpeed = 0;
    for (int species = 0; species < 6; ++species) {
        for (const bool loaded : {false, true}) {
            const af::Controls controls{.species = static_cast<af::Species>(species), .acting = loaded};
            if (!recovery(controls, worstSpeed)) {
                std::cerr << "Recovery failed for species " << species << ", prop " << loaded << '\n';
                return 1;
            }
        }
    }
    std::cout << "48 walk recoveries, largest final COM speed error " << worstSpeed << " m/s\n";
}
