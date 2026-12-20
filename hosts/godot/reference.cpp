#include <af/motion.hpp>

#include <fstream>
#include <iomanip>
#include <limits>
#include <locale>
#include <string_view>

namespace {
void vector(std::ostream& out, af::Vec3 v) {
    out << '{' << v.x << ',' << v.y << ',' << v.z << '}';
}

// Bake goals only. The released extension reads a bounded immutable array
// with static joint labels. It never parses files or invokes the planner.
bool writeGoals(std::ostream& out) {
    constexpr int intervals = 270;
    out.imbue(std::locale::classic());
    out << std::setprecision(std::numeric_limits<double>::max_digits10)
        << "#pragma once\n#include <af/model.hpp>\nnamespace walk {\n"
           "inline constexpr af::Pose goals[]{\n";
    for (int t = 0; t <= intervals; ++t) {
        const double phase = static_cast<double>(t) / intervals;
        af::Pose pose;
        if (!af::sample({.species = af::Species::human, .phase = phase, .acting = true}, pose) ||
            pose.count != 24 || pose.prop.kind != af::Prop::sword || pose.prop.joint != 20 ||
            pose.duration != 1.08) return false;
        out << "af::Pose{{\n";
        for (std::size_t i = 0; i < pose.count; ++i) {
            auto& j = pose.joints[i];
            j.position.x += phase * pose.travel;
            out << "af::Joint{" << std::quoted(j.name) << ',' << j.parent << ',';
            vector(out, j.position);
            out << ',' << j.radius << ',' << j.foot << ',' << j.planted << "},\n";
        }
        out << "}," << pose.count << ",{af::Prop::sword," << pose.prop.joint << ',';
        vector(out, pose.prop.axis);
        out << ',' << pose.prop.length << "}," << pose.travel << ',' << pose.duration << "},\n";
    }
    out << "};\n}\n";
    return out.good();
}
} // namespace

int main(int argc, char** argv) {
    if (argc != 2) return 1;
    std::ofstream file(argv[1], std::ios::binary);
    if (!file || !writeGoals(file)) return 1;
    file.close();
    return file ? 0 : 1;
}
