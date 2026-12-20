#include <af/csv.hpp>

#include <cmath>
#include <iomanip>
#include <limits>
#include <locale>
#include <sstream>

namespace af {
bool writePhysicsCsv(std::ostream& output, const PhysicsClip& clip) {
    if (!output || clip.cycles < 1 || clip.cycles > max_walk_cycles ||
        clip.frames.size() != static_cast<std::size_t>(steps * clip.cycles + 1) ||
        !(clip.duration > 0 && clip.duration <= 120 && clip.duration <= 30 * clip.cycles) ||
        !std::isfinite(clip.duration) || !(clip.mass > 0) || !std::isfinite(clip.mass) ||
        !(clip.propMass >= 0 && clip.propMass < clip.mass)) return false;

    // Keep the caller's locale, stream precision and formatting unchanged.
    std::ostringstream data;
    data.imbue(std::locale::classic());
    data << std::setprecision(15)
         << "frame,time_s,point,parent,x_m,y_m,z_m,loaded_pad,mass_kg,prop_kg,"
            "com_x,com_y,com_z,floor_x_N,floor_y_N,floor_z_N,guide_N,"
            "tracking_m,stretch_m,slip_m_s,contacts\n";
    const auto& first = clip.frames.front().pose;
    const auto count = first.count;
    if ((first.prop.kind == Prop::none) != (clip.propMass == 0) ||
        first.prop.kind > Prop::tree) return false;
    if (!count || count > max_joints) return false;
    for (std::size_t t = 0; t < clip.frames.size(); ++t) {
        const auto& f = clip.frames[t];
        const auto& pose = f.pose;
        if (pose.count != count || !finite(f.com) || !finite(f.groundForce) ||
            !std::isfinite(f.assistForce) || !std::isfinite(f.trackingError) ||
            !std::isfinite(f.maxStretch) || !std::isfinite(f.slip)) return false;
        if (f.assistForce < 0 || f.trackingError < 0 || f.maxStretch < 0 || f.slip < 0 ||
            f.groundForce.z < 0 || pose.prop.kind != first.prop.kind ||
            pose.prop.joint != first.prop.joint || pose.prop.length != first.prop.length) return false;
        const auto row = [&](std::string_view name, int parent, Vec3 p, bool loaded) {
            if (!finite(p) || name.empty() || name.find_first_of(",\r\n\"") != name.npos ||
                name.find_first_of("=+-@\t ") == 0) return false;
            data << t << ',' << static_cast<double>(t) * clip.duration / (steps * clip.cycles) << ',' << name << ',' << parent << ','
                 << p.x << ',' << p.y << ',' << p.z << ',' << loaded << ',' << clip.mass << ','
                 << clip.propMass << ',' << f.com.x << ',' << f.com.y << ',' << f.com.z << ','
                 << f.groundForce.x << ',' << f.groundForce.y << ',' << f.groundForce.z << ','
                 << f.assistForce << ',' << f.trackingError << ',' << f.maxStretch << ','
                 << f.slip << ',' << f.contacts << '\n';
            return data.good();
        };
        int contacts = 0;
        for (std::size_t i = 0; i < count; ++i) {
            const auto& j = pose.joints[i];
            if ((i == 0 ? j.parent != -1 : j.parent < 0 || static_cast<std::size_t>(j.parent) >= i) ||
                j.name != first.joints[i].name || j.parent != first.joints[i].parent ||
                (j.planted && !j.foot)) return false;
            contacts += j.planted;
            if (!row(j.name, j.parent, j.position, j.planted)) return false;
        }
        if (contacts != f.contacts) return false;
        const auto& prop = pose.prop;
        if (prop.kind != Prop::none) {
            const auto grip = static_cast<std::size_t>(prop.joint);
            if (!(prop.length > 0) || !(std::abs(length(prop.axis) - 1) < 1e-7)) return false;
            if (grip >= count || !row("Prop centre", prop.joint, pose.joints[grip].position +
                                      prop.axis * (.5 * prop.length), false)) return false;
        }
    }
    const auto text = data.view();
    output.write(text.data(), static_cast<std::streamsize>(text.size()));
    return output.good();
}

bool writeDriveCsv(std::ostream& output, const PhysicsClip& clip, std::size_t point) {
    if (!output || !clip.muscleOnly || clip.species > Species::elephant ||
        clip.movement > Movement::leap || clip.cycles < 1 || clip.cycles > max_walk_cycles ||
        (clip.cycles > 1 && clip.movement != Movement::walk) ||
        !(clip.duration > 0 && clip.duration <= 120 && clip.duration <= 30 * clip.cycles)) return false;
    const int intervals = steps * clip.cycles;
    if (clip.frames.size() != static_cast<std::size_t>(intervals + 1) ||
        clip.ticks <= 0 || clip.ticks % intervals != 0) return false;
    const double dt = clip.duration / clip.ticks;
    if (dt < 1. / 2000 - 1e-12 || dt > 1. / 240 + 1e-12) return false;
    const auto& first = clip.frames.front().pose;
    const bool loaded = first.prop.kind != Prop::none;
    if (!first.count || first.count > max_joints || first.prop.kind > Prop::tree ||
        (loaded && static_cast<std::size_t>(first.prop.joint) >= first.count) ||
        !point || point >= first.count + loaded) return false;
    const int routes = 6 * static_cast<int>(first.count + loaded - 1);

    // Keep the schema synchronized with Studio's jointTrace. Frame zero has
    // no preceding solver interval, so its activation and force are omitted.
    std::ostringstream data;
    data.imbue(std::locale::classic());
    data << std::setprecision(std::numeric_limits<double>::max_digits10)
         << "species,movement,loaded,point,step,tick,seconds,"
            "activation_pos_X,mean_tension_N_pos_X,activation_neg_X,mean_tension_N_neg_X,"
            "activation_pos_Y,mean_tension_N_pos_Y,activation_neg_Y,mean_tension_N_neg_Y,"
            "activation_pos_Z,mean_tension_N_pos_Z,activation_neg_Z,mean_tension_N_neg_Z\n";
    for (int step = 1; step <= intervals; ++step) {
        const auto& f = clip.frames[static_cast<std::size_t>(step)];
        if (f.routes != routes || f.pose.count != first.count ||
            f.pose.prop.kind != first.prop.kind || f.pose.prop.joint != first.prop.joint ||
            (point < first.count && (f.pose.joints[point].parent != first.joints[point].parent ||
                                     f.pose.joints[point].name != first.joints[point].name))) return false;
        data << static_cast<int>(clip.species) << ',' << static_cast<int>(clip.movement) << ','
             << loaded << ',' << point << ',' << step << ',' << step * (clip.ticks / intervals)
             << ',' << clip.duration * step / intervals;
        for (std::size_t k = 0; k < f.activation[point].size(); ++k) {
            const double a = f.activation[point][k], t = f.tension[point][k];
            if (!(a >= 0 && a <= 1 && t >= 0) || !std::isfinite(t)) return false;
            // Scale -0 is valid. Emit canonical unsigned zeros for every host.
            data << ',' << (a == 0 ? 0. : a) << ',' << (t == 0 ? 0. : t);
        }
        data << '\n';
        if (!data) return false;
    }
    const auto text = data.view();
    output.write(text.data(), static_cast<std::streamsize>(text.size()));
    return output.good();
}
} // namespace af
