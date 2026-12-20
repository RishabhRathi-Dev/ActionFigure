#include <af/anatomy.hpp>
#include <af/motion.hpp>
#include <af/muscle_profile.hpp>
#include <af/preview.hpp>

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;
void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

void calibration() {
    MuscleEstimate output;
    require(estimateMuscle({.106, .1, 60}, output) && std::abs(output.areaM2 - .001) < 1e-15 &&
            std::abs(output.forceN - 150) < 1e-10, "PCSA or pennation");
    for (const auto& bad : {MuscleArchitecture{0, .2}, {-2, .2}, {1, 0}, {1, .1, 90},
                            {1, .1, -1}, {1, .1, 0, 0}, {1, .1, 0, std::numeric_limits<double>::quiet_NaN()},
                            {100, .001}}) {
        require(!estimateMuscle(bad, output) && std::abs(output.forceN - 150) < 1e-10,
                "invalid estimate changed result");
    }
}

void subject(Species species) {
    Pose bind;
    BodyModel body;
    AnatomicalProfile anatomy;
    MuscleProfile file;
    require(sample({species}, bind) && compileBody(species, bind, 1, body) &&
            anatomicalMuscles(species, bind, anatomy) && presetProfile(species, file, true),
            "unavailable anatomy");
    const auto& rig = anatomy.rig;
    require(rig.count >= 13 && rig.count == file.rig.count, "region count");
    for (const auto i : {0, 2, 4, 6, 8, 11}) {
        require(anatomy.inputs[i].fibreM == anatomy.inputs[i+1].fibreM &&
                rig.muscles[i].capacity == rig.muscles[i+1].capacity, "asymmetric capacity");
    }
    double mass = 0;
    for (std::size_t i = 0; i < rig.count; ++i) {
        const auto& m = rig.muscles[i];
        const auto& a = anatomy.inputs[i];
        mass += a.massKg;
        auto fitted = m;
        require(fitMuscle(body, bind, fitted) && fitted.restLength == m.restLength, "bind length");
        require(file.names[i] == anatomy.names[i] &&
                std::abs(file.rig.muscles[i].capacity - m.capacity) <= 1e-9, "adapter drift");
        const double projected = a.massKg * std::cos(a.pennationDeg * std::acos(-1.) / 180);
        require(std::abs(m.capacity * 1060 * a.fibreM / a.stressPa - projected) < 1e-10, "mass");
    }
    require(mass < body.totalMass, "mass budget");
    Pose loaded;
    require(sample({.species = species, .acting = true}, loaded) &&
            !anatomicalMuscles(species, loaded, anatomy) && anatomy.rig.count == file.rig.count,
            "must calibrate unloaded");
    for (auto movement : {Movement::walk, Movement::jump, Movement::leap}) {
        for (bool acting : {false, true}) {
            const Controls controls{.species = species, .acting = acting};
            const PhysicsSettings settings{.assisted = false, .movement = movement, .muscleOnly = true};
            PhysicsClip clip;
            require(simulate(controls, settings, clip, {}, 1, &rig), "rejected anatomy");
            double peak = 0;
            int airborne = 0;
            for (const auto& frame : clip.frames) {
                const auto& knee = frame.muscles[0];
                require(frame.motorWork == 0 && frame.assistForce == 0 && frame.maxStretch < 1e-6 &&
                        frame.saturated == 0 && frame.muscleScale == 1, "support, stretch or saturation");
                require(knee.tension >= 0 && knee.tension <= .010001 * rig.muscles[0].capacity, "tension");
                if (&frame != &clip.frames.front()) {
                    for (std::size_t i = 0; i < rig.count; ++i)
                        require(length(frame.muscles[i].momentArm) > 1e-6, "no leverage");
                }
                peak = std::max(peak, knee.tension);
                if (!frame.contacts && &frame != &clip.frames.front()) ++airborne;
            }
            require(clip.frames.back().contacts && peak > .009 * rig.muscles[0].capacity &&
                    (movement == Movement::walk ? !airborne : airborne > 2), "contact or pull");
        }
    }
    std::cout << int(species) << " regions " << rig.count << " mass_kg " << mass
              << " knee_N " << rig.muscles[0].capacity << '\n';
}
} // namespace

int main() try {
    calibration();
    for (int i = 0; i < 6; ++i) subject(static_cast<Species>(i));
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
