#include "walk_format.hpp"
#include <af/motion.hpp>
#include <af/balance.hpp>

#include <cmath>
#include <filesystem>
#include <fstream>
#include <iomanip>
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

bool writeWalk(std::ostream& metadata, const std::filesystem::path& folder, int id) {
    af::Controls c{.species = static_cast<af::Species>((id % 12) / 2), .acting = id % 2 != 0};
    af::Pose pose;
    if (!af::sample(c, pose)) return false;
    const auto steps = walk::intervals(pose);
    if (!steps) return false;
    std::vector<af::Pose> goals(steps + 1);
    for (unsigned t = 0; t <= steps; ++t) {
        c.phase = double(t) / steps;
        auto& frame = goals[t];
        if (!af::sample(c, frame) || frame.count != pose.count) return false;
        for (std::size_t j = 0; j < frame.count; ++j)
            frame.joints[j].position.x += c.phase * frame.travel;
    }
    if (id >= 12) {
        af::BodyModel model;
        if (!af::compileBody(c.species, pose, 1, model) ||
            !af::balanceWalk(model, 1.0 / walk::rate, 9.81, goals)) return false;
    }
    writeBind(metadata, goals.front());
    std::ofstream data(folder / (std::to_string(id) + ".afwalk"), std::ios::binary);
    const walk::Header header{walk::version, static_cast<unsigned>(id), steps, static_cast<unsigned>(pose.count)};
    data.write(reinterpret_cast<const char*>(header.data()), sizeof(header));
    for (unsigned t = 1; t <= steps; ++t) {
        const auto& frame = goals[t];
        for (std::size_t i = 0; i < frame.count; ++i) {
            const auto& j = frame.joints[i];
            const auto p = j.position;
            const walk::Record r{p.x, p.y, p.z, j.planted ? 1. : 0.};
            data.write(reinterpret_cast<const char*>(r.data()), sizeof(r));
        }
        const auto axis = frame.prop.axis;
        const walk::Record r{axis.x, axis.y, axis.z, 0.};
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
             << "#pragma once\n#include <af/model.hpp>\nnamespace walk {\n"
                "inline constexpr af::Pose bind[]{\n";
    for (int id = 0; id < 24; ++id)
        if (!writeWalk(metadata, argv[2], id)) return 1;
    metadata << "};\n}\n";
    metadata.close();
    return metadata ? 0 : 1;
}
