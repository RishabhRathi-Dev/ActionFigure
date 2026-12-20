#include "motion_format.hpp"
#include <af/jump.hpp>
#include <af/motion.hpp>
#include <af/balance.hpp>

#include <cmath>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <locale>
#include <vector>

namespace {
void vector(std::ostream& out, af::Vec3 v) {
    out << '{' << v.x << ',' << v.y << ',' << v.z << '}';
}

// Only the bind poses and static rig labels are compiled into the extension.
void writeBind(std::ostream& out, const af::Pose& pose) {
    out << "af::Pose{{\n";
    for (std::size_t i = 0; i < pose.count; ++i) {
        const auto& j = pose.joints[i];
        out << "af::Joint{" << std::quoted(j.name) << ',' << j.parent << ',';
        vector(out, j.position);
        out << ',' << j.radius << ',' << j.foot << ',' << j.planted << "},\n";
    }
    out << "}," << pose.count << ",{static_cast<af::Prop>(" << int(pose.prop.kind)
        << ")," << pose.prop.joint << ',';
    vector(out, pose.prop.axis);
    out << ',' << pose.prop.length << "}," << pose.travel << ',' << pose.duration << "},\n";
}

bool writeMotion(const std::filesystem::path& folder, unsigned id, motion::Plan& plan) {
    af::Controls c{.species = static_cast<af::Species>((id % motion::rigs) / 2), .acting = id % 2 != 0};
    af::PhysicsSettings settings;
    settings.movement = motion::movement(id);
    settings.assisted = motion::assisted(id);
    const bool walking = settings.movement == af::Movement::walk;
    af::Pose pose;
    if (walking) {
        if (!af::sample(c, pose)) return false;
    } else if (!af::jumpTarget(c, settings, pose) || !af::launchPlan(c, pose, settings)) {
        return false;
    }
    // Keep an integer number of intervals across each exact ballistic arc.
    // The launch grid matches the native preview's 120 export intervals.
    const double ticks = walking ? pose.duration * motion::walkRate : 120 * std::ceil(2 * pose.duration);
    if (!(ticks >= 1 && ticks <= 1200) || std::abs(ticks - std::round(ticks)) > 1e-8) return false;
    const auto steps = static_cast<unsigned>(std::round(ticks));
    plan = {steps, pose.duration, pose.travel, settings.launch.value_or(af::LaunchGoal{})};
    std::vector<af::Pose> goals(steps + 1);
    for (unsigned t = 0; t <= steps; ++t) {
        c.phase = double(t) / steps;
        auto& frame = goals[t];
        if (walking) {
            if (!af::sample(c, frame)) return false;
            for (std::size_t j = 0; j < frame.count; ++j)
                frame.joints[j].position.x += c.phase * frame.travel;
        } else if (!af::jumpTarget(c, settings, frame)) {
            return false;
        }
        if (frame.count != pose.count) return false;
    }
    if (!settings.assisted || !walking) {
        af::BodyModel model;
        if (!af::compileBody(c.species, pose, settings.loadScale, model)) return false;
        const bool planned = walking
            ? af::balanceWalk(model, 1.0 / motion::walkRate, settings.gravity, goals)
            : af::balanceJump(model, pose.duration / steps, settings.gravity, goals);
        if (!planned) return false;
    }
    std::ofstream data(folder / (std::to_string(id) + ".afmotion"), std::ios::binary);
    const motion::Header header{motion::version, id, steps, static_cast<unsigned>(pose.count)};
    data.write(reinterpret_cast<const char*>(header.data()), sizeof(header));
    for (const auto& frame : goals) {
        for (std::size_t i = 0; i < frame.count; ++i) {
            const auto& j = frame.joints[i];
            const auto p = j.position;
            const motion::Record r{p.x, p.y, p.z, j.planted ? 1. : 0.};
            data.write(reinterpret_cast<const char*>(r.data()), sizeof(r));
        }
        const auto axis = frame.prop.axis;
        const motion::Record r{axis.x, axis.y, axis.z, 0.};
        data.write(reinterpret_cast<const char*>(r.data()), sizeof(r));
    }
    data.close();
    return data.good();
}
} // namespace

int main(int argc, char** argv) {
    if (argc != 3) return 1;
    std::ofstream metadata(argv[1], std::ios::binary);
    metadata.imbue(std::locale::classic());
    metadata << std::setprecision(std::numeric_limits<double>::max_digits10)
             << "#pragma once\n#include \"motion_format.hpp\"\nnamespace motion {\n"
                "inline const af::Pose bind[]{\n";
    for (unsigned id = 0; id < motion::rigs; ++id) {
        af::Controls c{.species = static_cast<af::Species>(id / 2), .acting = id % 2 != 0};
        af::Pose pose;
        if (!af::sample(c, pose)) return 1;
        writeBind(metadata, pose);
    }
    metadata << "};\ninline constexpr Plan plans[]{\n";
    for (unsigned id = 0; id < motion::variants; ++id) {
        motion::Plan plan{};
        if (!writeMotion(argv[2], id, plan)) {
            std::cerr << "Cannot generate motion " << id << '\n';
            return 1;
        }
        metadata << "Plan{" << plan.steps << ',' << plan.duration << ',' << plan.travel << ",{";
        vector(metadata, plan.launch.momentum);
        metadata << ',' << plan.launch.time << "}},\n";
    }
    metadata << "};\n}\n";
    metadata.close();
    return metadata ? 0 : 1;
}
