#include <af/csv.hpp>
#include <af/muscle_profile.hpp>

#include <charconv>
#include <iostream>
#include <limits>
#include <locale>
#include <sstream>
#include <stdexcept>
#include <string>

namespace {
using namespace af;
void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

struct DecimalComma final : std::numpunct<char> {
    DecimalComma() : std::numpunct<char>(1) {} // owned by the caller
    char do_decimal_point() const override { return ','; }
};

void check(const PhysicsClip& clip, std::size_t point) {
    DecimalComma comma;
    std::ostringstream stream;
    stream.imbue(std::locale(std::locale::classic(), &comma));
    stream.precision(2);
    require(writeDriveCsv(stream, clip, point), "trace failed");
    require(stream.precision() == 2 && std::use_facet<std::numpunct<char>>(stream.getloc()).decimal_point() == ',',
            "stream formatting changed");
    std::istringstream data(stream.str());
    std::string row;
    require(std::getline(data, row) && row.starts_with("species,movement,loaded,point,step,tick,seconds,") &&
            row.ends_with("activation_neg_Z,mean_tension_N_neg_Z"), "header");
    const int intervals = steps * clip.cycles;
    for (int step = 1; step <= intervals; ++step) {
        require(static_cast<bool>(std::getline(data, row)), "missing sample");
        const char* p = row.data();
        const auto end = p + row.size();
        const auto field = [&](double expected, bool last = false) {
            double actual{};
            const auto [next, ec] = std::from_chars(p, end, actual);
            require(ec == std::errc{} && actual == expected, "incorrect trace value");
            require(last ? next == end : next < end && *next == ',', "column count");
            p = last ? next : next + 1;
        };
        const auto& frame = clip.frames.at(static_cast<std::size_t>(step));
        field(static_cast<double>(clip.species));
        field(static_cast<double>(clip.movement));
        field(clip.propMass > 0 ? 1 : 0);
        field(static_cast<double>(point));
        field(step);
        field(clip.ticks * step / intervals);
        field(clip.duration * step / intervals);
        for (std::size_t k = 0; k < 6; ++k) {
            field(frame.activation[point][k]);
            field(frame.tension[point][k], k == 5);
        }
    }
    require(!std::getline(data, row), "unexpected extra sample");
}

void reject(const PhysicsClip& clip, std::size_t point) {
    std::ostringstream out;
    out << "keep";
    require(!writeDriveCsv(out, clip, point) && out.str() == "keep", "malformed history wrote partial CSV");
}

void failures() {
    PhysicsClip clip;
    reject(clip, 1);
    require(simulate({}, {.assisted = false, .muscleOnly = true}, clip), "baseline");
    reject(clip, 0);
    reject(clip, clip.frames.front().pose.count);
    reject(clip, std::numeric_limits<std::size_t>::max());
    std::ostringstream broken;
    broken.setstate(std::ios::badbit);
    require(!writeDriveCsv(broken, clip, 1), "bad stream");
    const auto corrupt = [&](auto& field, auto invalid) {
        const auto saved = field;
        field = invalid;
        reject(clip, 1);
        field = saved;
    };
    auto& f = clip.frames.back();
    corrupt(clip.muscleOnly, false);
    corrupt(clip.species, static_cast<Species>(255));
    corrupt(clip.movement, static_cast<Movement>(255));
    corrupt(clip.cycles, 0);
    corrupt(clip.ticks, 0);
    corrupt(clip.ticks, clip.ticks + 1);
    corrupt(clip.ticks, steps);
    corrupt(clip.ticks, 100 * steps);
    corrupt(clip.duration, std::numeric_limits<double>::infinity());
    corrupt(f.routes, f.routes - 6);
    corrupt(f.pose.count, max_joints + 1);
    corrupt(f.pose.prop.kind, Prop::sword);
    corrupt(f.pose.joints[1].parent, 1);
    corrupt(f.activation[1][5], std::numeric_limits<double>::quiet_NaN());
    corrupt(f.activation[1][1], 1.1);
    corrupt(f.activation[1][0], -1.);
    corrupt(f.tension[1][5], std::numeric_limits<double>::infinity());
    corrupt(f.tension[1][2], -.1);
    f.activation[1][0] = f.tension[1][0] = -0.;
    check(clip, 1);
    std::ostringstream out;
    require(writeDriveCsv(out, clip, 1) && out.view().find(",-") == std::string_view::npos,
            "negative zero in unsigned field");
    clip.frames.pop_back();
    reject(clip, 1);
}
} // namespace

int main() try {
    failures();
    for (auto species : {Species::human, Species::dinosaur, Species::crocodile,
                         Species::cheetah, Species::giraffe, Species::elephant}) {
        MuscleProfile profile;
        require(presetProfile(species, profile, true), "anatomy");
        for (bool acting : {false, true}) {
            const Controls c{.species = species, .acting = acting};
            for (auto movement : {Movement::walk, Movement::jump, Movement::leap}) {
                const PhysicsSettings s{.assisted = false, .movement = movement, .muscleOnly = true};
                for (int cycles : {1, 5}) {
                    if (cycles > 1 && movement != Movement::walk) continue;
                    PhysicsClip clip;
                    require(simulate(c, s, clip, {}, 1, &profile.rig, cycles), "calibrated trial");
                    require(clip.species == species && clip.movement == movement && clip.muscleOnly &&
                            clip.cycles == cycles && (clip.propMass > 0) == acting, "metadata");
                    check(clip, 5);
                    if (acting) check(clip, clip.frames.front().pose.count);
                }
            }
        }
    }
    std::cout << "48 calibrated trials, 72 joint and grip traces verified\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
