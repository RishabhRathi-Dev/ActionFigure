#include <af/body_session.hpp>
#include <af/balance.hpp>
#include <af/csv.hpp>
#include <af/preview.hpp>

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <iostream>
#include <limits>
#include <locale>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>

namespace {
using namespace af;
constexpr double nanValue = std::numeric_limits<double>::quiet_NaN();

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

void close(double actual, double expected, const char* name) {
    if (!(std::abs(actual - expected) <= 1e-11 * std::max(1., std::abs(expected)))) {
        std::cerr << name << " expected " << expected << " got " << actual << '\n';
        throw std::runtime_error(name);
    }
}

PhysicsClip preview(Controls c, PhysicsSettings settings = {}, double speed = 1) {
    PhysicsClip clip;
    require(simulate(c, settings, clip, {}, speed), "valid preview rejected");
    require(clip.frames.size() == steps + 1 && clip.duration > 0, "incomplete preview");
    require(clip.ticks > 0 && clip.ticks % steps == 0, "invalid integration stride");
    require(clip.duration / clip.ticks >= 1.0 / 2000 && clip.duration / clip.ticks <= 1.0 / 240,
            "integration interval outside supported bounds");
    const auto& peak = clip.floorPeak;
    require(peak.tick <= static_cast<std::uint64_t>(clip.ticks) &&
            (peak.tick == 0) == (peak.force == 0), "invalid peak tick");
    close(peak.seconds, clip.duration * static_cast<double>(peak.tick) / clip.ticks, "peak interval end");
    const auto& start = clip.frames.front().pose;
    for (const auto& f : clip.frames) {
        require(peak.force >= f.groundForce.z, "solver peak below a sample");
        const auto& p = f.pose;
        require(p.count == start.count && p.prop.kind == start.prop.kind, "rig changed during preview");
        close(p.duration, clip.duration, "pose duration");
        int active = 0;
        for (std::size_t i = 0; i < p.count; ++i) {
            const auto& joint = p.joints.at(i);
            require(finite(joint.position), "non-finite preview");
            if (joint.planted) {
                require(joint.foot && std::abs(joint.position.z) < 1e-6, "invalid loaded pad");
                ++active;
            }
        }
        require(active == f.contacts, "planned stance leaked into measured contact");
    }
    return clip;
}

// Locale facets constructed with a nonzero reference count remain owned
// by the caller, so this test can use a stack object with a known lifetime.
struct CommaDecimal : std::numpunct<char> {
    CommaDecimal() : std::numpunct<char>(std::size_t{1}) {}
    char do_decimal_point() const override { return ','; }
};

std::string csv(const PhysicsClip& clip) {
    CommaDecimal facet;
    const std::locale locale(std::locale::classic(), &facet);
    std::ostringstream out;
    out.imbue(locale);
    out << std::fixed << std::boolalpha;
    out.precision(2);
    out.width(6);
    const auto flags = out.flags();
    require(writePhysicsCsv(out, clip), "valid CSV rejected");
    require(out.flags() == flags && out.precision() == 2 && out.width() == 6 && out.getloc() == locale,
            "CSV changed the caller's formatting");
    return out.str();
}

std::string_view take(std::string_view& text, char separator) {
    const auto end = text.find(separator);
    require(end != text.npos, "truncated CSV record");
    const auto field = text.substr(0, end);
    text.remove_prefix(end + 1);
    return field;
}

void checkCsv(const PhysicsClip& clip) {
    const auto buffer = csv(clip);
    std::string_view text = buffer;
    constexpr std::string_view header =
        "frame,time_s,point,parent,x_m,y_m,z_m,loaded_pad,mass_kg,prop_kg,"
        "com_x,com_y,com_z,floor_x_N,floor_y_N,floor_z_N,guide_N,"
        "tracking_m,stretch_m,slip_m_s,contacts";
    require(take(text, '\n') == header, "CSV units or labels changed");
    for (int t = 0; t <= steps; ++t) {
        const auto& f = clip.frames.at(t);
        const auto row = [&](std::string_view name, int parent, Vec3 pos, bool loaded) {
            const auto number = [&](double expected, char separator = ',') {
                const auto field = take(text, separator);
                const auto end = field.data() + field.size();
                double n{};
                const auto result = std::from_chars(field.data(), end, n);
                require(result.ec == std::errc{} && result.ptr == end, "invalid numeric field");
                close(n, expected, "CSV value");
            };
            number(t);
            number(clip.duration * t / steps);
            require(take(text, ',') == name, "incorrect point label");
            number(parent);
            number(pos.x);
            number(pos.y);
            number(pos.z);
            number(loaded ? 1 : 0);
            number(clip.mass);
            number(clip.propMass);
            number(f.com.x);
            number(f.com.y);
            number(f.com.z);
            number(f.groundForce.x);
            number(f.groundForce.y);
            number(f.groundForce.z);
            number(f.assistForce);
            number(f.trackingError);
            number(f.maxStretch);
            number(f.slip);
            number(f.contacts, '\n');
        };
        for (std::size_t i = 0; i < f.pose.count; ++i) {
            const auto& joint = f.pose.joints.at(i);
            row(joint.name, joint.parent, joint.position, joint.planted);
        }
        const auto& prop = f.pose.prop;
        if (prop.kind != Prop::none) {
            const auto grip = f.pose.joints.at(prop.joint).position;
            row("Prop centre", prop.joint, grip + prop.axis * (prop.length / 2), false);
        }
    }
    require(text.empty(), "extra CSV rows");
}

void checkEdits() {
    for (auto rig : {Species::human, Species::dinosaur, Species::crocodile, Species::cheetah,
                     Species::giraffe, Species::elephant}) {
        const auto plain = preview({.species = rig});
        const Controls acting{.species = rig, .acting = true};
        const auto base = preview(acting);
        require(plain.propMass == 0 && base.propMass > 0, "missing load");
        close(base.mass, plain.mass + base.propMass, "total mass");
        for (double scale : {.1, 5.}) {
            const auto edited = preview(acting, {.loadScale = scale});
            close(edited.propMass, scale * base.propMass, "scaled prop mass");
            close(edited.mass, plain.mass + edited.propMass, "scaled total mass");
            require(length(edited.frames.front().com - base.frames.front().com) > 1e-6,
                    "load edit did not move centre of mass");
        }
        checkCsv(base);
    }

    const auto plain = preview({});
    checkCsv(plain);
    for (double speed : {.25, 1.25, 1.85, 2.}) {
        const auto clip = preview({.acting = speed == 1.25}, {}, speed);
        close(clip.duration * speed, plain.duration, "retimed duration");
        close(clip.travel, plain.travel, "retimed distance");
        const double travel = clip.frames.back().pose.joints[0].position.x -
                              clip.frames.front().pose.joints[0].position.x;
        require(std::abs(travel - clip.travel) < .1 * clip.travel, "lost world translation");
    }

    const Controls human{.acting = true};
    const auto original = preview(human);
    const auto grip = original.frames.front().pose.prop.joint;
    std::array keys{Key{grip, 0, {}}, Key{grip, steps / 2, {0, 20, 0}}};
    PhysicsClip edited;
    require(simulate(human, {}, edited, keys), "keyed preview rejected");
    keys.fill({});
    const auto& a = original.frames.at(steps / 2).pose.prop;
    const auto& b = edited.frames.at(steps / 2).pose.prop;
    require(a.joint == b.joint && length(b.axis - a.axis) > .10, "grip key did not rotate the sword");
    checkCsv(edited);
}

void checkPush() {
    // Without lateral traction, the centre of mass must drift linearly
    // after one known impulse even as the limbs and contacts keep changing.
    const Controls c{.acting = true};
    PhysicsSettings settings{.friction = 0};
    const auto reference = preview(c, settings);
    constexpr double dv = .1;
    settings.push.y = dv * reference.mass;
    const auto pushed = preview(c, settings);
    const auto frameDt = pushed.duration / steps;
    const auto at = steps / 4;
    const auto displacement = [&](int i) {
        return pushed.frames.at(i).com.y - reference.frames.at(i).com.y;
    };
    for (int i = 0; i < at; ++i) close(displacement(i), 0, "early push");
    require(displacement(at) > 0 && displacement(at) <= dv * frameDt, "late or excessive push");
    for (int i = at + 1; i <= steps; ++i) {
        close(displacement(i) - displacement(i - 1), dv * frameDt, "repeated or missing push");
    }
    checkCsv(pushed);
}

// Independently run the chosen fixed rate. Even a late failed attempt must
// leave no prefix of an earlier integration or extra impulse in the clip.
void replay(const PhysicsClip& clip, Controls controls, const PhysicsSettings& settings) {
    Take take;
    require(take.replace(controls, {}), "could not prepare reference");
    const auto target = [&](int t) {
        const double phase = static_cast<double>(t) / clip.ticks;
        Pose p;
        require(take.evaluate(phase, p, FootPlacement::preserveGait), "reference sample rejected");
        for (std::size_t i = 0; i < p.count; ++i) p.joints[i].position.x += phase * p.travel;
        return p;
    };
    BodySession body;
    std::vector<Pose> planned;
    for (int t = 0; t <= clip.ticks; ++t) planned.push_back(target(t));
    close(clip.duration, planned.front().duration, "replay duration");
    const double dt = clip.duration / clip.ticks;
    BodyModel model;
    if (!settings.assisted)
        require(compileBody(controls.species, planned.front(), settings.loadScale, model) &&
                balanceWalk(model, dt, settings.gravity, planned), "replay plan failed");
    const auto begin = [&]() {
        return body.begin(controls.species, planned[0], planned[1], settings, dt,
                          nullptr, settings.assisted ? nullptr : &planned.at(clip.ticks-1));
    };
    require(begin(), "replay initialization failed");
    FloorPeak expected{};
    const int stride = clip.ticks / steps;
    for (int t = 0; t <= clip.ticks; ++t) {
        const auto kick = t == stride * (steps / 4) ? settings.push : Vec3{};
        if (t > 0) require(body.advance(t, planned.at(t), kick), "fixed-rate replay failed");
        const auto force = body.report().groundForce.z;
        if (force > expected.force) expected = {force, static_cast<std::uint64_t>(t), t * dt};
        require(body.floorPeak().tick == expected.tick && body.floorPeak().force == expected.force,
                "running peak lost a solver step");
        if (t % stride != 0) continue;
        const auto& f = clip.frames.at(t / stride);
        const auto& r = body.report();
        close(length(f.com - r.com), 0, "replay centre of mass");
        close(length(f.groundForce - r.groundForce), 0, "replay contact force");
        close(f.trackingError, r.trackingError, "replay tracking error");
        close(f.slip, r.slip, "replay slip");
        require(f.contacts == r.contacts, "replay support mismatch");
        for (std::size_t i = 0; i < f.pose.count; ++i) {
            close(length(f.pose.joints[i].position - body.state().position[i]), 0, "replay pose");
        }
    }
    close(clip.floorPeak.force, expected.force, "replay peak force");
    close(clip.floorPeak.seconds, expected.seconds, "replay peak interval end");
    require(clip.floorPeak.tick == expected.tick, "replay peak tick");
    const BodySession checkpoint = body;
    require(!body.advance(1, planned[1]) && body.floorPeak().tick == expected.tick &&
            body.floorPeak().force == expected.force, "failed advance changed peak");
    require(begin() && !body.floorPeak().tick && body.floorPeak().force == 0 &&
            body.floorPeak().seconds == 0, "restart retained prior peak");
    body = checkpoint;
    require(body.floorPeak().tick == expected.tick && body.floorPeak().force == expected.force &&
            body.floorPeak().seconds == expected.seconds, "checkpoint lost peak");
}

void checkRetries() {
    for (auto rig : {Species::human, Species::dinosaur, Species::crocodile, Species::cheetah,
                     Species::giraffe, Species::elephant}) {
        for (bool loaded : {false, true}) {
            const Controls input{.species = rig, .acting = loaded};
            const auto clip = preview(input);
            replay(clip, input, {});
            if (rig == Species::human && !loaded) {
                for (const auto& f : clip.frames)
                    require(clip.floorPeak.force > f.groundForce.z, "missed between-frame maximum");
            }
        }
        for (auto movement : {Movement::walk, Movement::jump, Movement::leap}) {
            for (bool loaded : {false, true}) {
                const Controls input{.species = rig, .acting = loaded};
                const PhysicsSettings settings{.assisted = false, .movement = movement};
                const auto clip = preview(input, settings);
                for (const auto& f : clip.frames) {
                    require(f.assistForce == 0 && finite(f.com) && finite(f.groundForce) &&
                            f.maxStretch <= 1e-6, "invalid unassisted result");
                }
            }
        }
    }
    const Controls input{.species = Species::dinosaur, .acting = true};
    const auto defaultRate = preview(input);
    const PhysicsSettings settings{.push = {0, .1 * defaultRate.mass, 0}, .assisted = false};
    const auto retried = preview(input, settings);
    require(retried.ticks >= defaultRate.ticks, "retry coarsened the time grid");
    replay(retried, input, settings);
}

void checkRejection() {
    PhysicsClip clip = preview({.acting = true});
    const auto snapshot = csv(clip);
    const auto* storage = clip.frames.data();
    const auto ticks = clip.ticks;
    const auto peak = clip.floorPeak;
    const auto rejected = [&](bool success) {
        require(!success && clip.frames.data() == storage && clip.ticks == ticks &&
                clip.floorPeak.force == peak.force && clip.floorPeak.tick == peak.tick &&
                clip.floorPeak.seconds == peak.seconds,
                "rejected preview replaced previous data");
    };
    for (double speed : {nanValue, 0., .249, 2.001}) rejected(simulate({}, {}, clip, {}, speed));
    rejected(simulate({.phase = nanValue}, {}, clip));
    rejected(simulate({}, {.gravity = nanValue}, clip));
    const std::array duplicate{Key{2, 0, {}}, Key{2, 0, {0, 30, 0}}};
    rejected(simulate({}, {}, clip, duplicate));
    const std::array valid{Key{2, 1, {}}};
    rejected(simulate({}, {.movement = Movement::leap}, clip, valid));
    rejected(simulate({}, {.movement = Movement::jump}, clip, {}, .5));
    // A finite impulse can still force an invalid trial after many good frames.
    rejected(simulate({}, {.push = {0, 100000, 0}}, clip));
    require(csv(clip) == snapshot, "rejected preview left partial results");

    const auto rejectCsv = [&](auto corrupt) {
        auto damaged = clip;
        corrupt(damaged);
        std::ostringstream out;
        out << "prior";
        require(!writePhysicsCsv(out, damaged) && out.str() == "prior", "invalid CSV or partial output");
    };
    rejectCsv([](auto& s) { s.frames.pop_back(); });
    rejectCsv([](auto& s) { s.propMass = -1; });
    rejectCsv([](auto& s) { s.duration = std::numeric_limits<double>::max(); });
    rejectCsv([](auto& s) { s.frames.back().pose.count = max_joints + 1; });
    rejectCsv([](auto& s) { s.frames.front().pose.joints[1].parent = 1; });
    rejectCsv([](auto& s) { s.frames.back().pose.joints[1].position.x = nanValue; });
    rejectCsv([](auto& s) { s.frames.back().pose.prop.joint = -1; });
    rejectCsv([](auto& s) { s.frames.back().pose.prop.axis = {}; });
    rejectCsv([](auto& s) { s.frames.back().pose.prop.kind = Prop::grass; });
    rejectCsv([](auto& s) { s.frames.back().contacts += 1; });
    rejectCsv([](auto& s) { s.frames.back().slip = -1; });
    rejectCsv([](auto& s) { s.frames.back().groundForce.y = nanValue; });
    rejectCsv([](auto& s) { s.frames.front().pose.joints[0].name = "=1+1"; });
    rejectCsv([](auto& s) { s.frames.front().pose.joints[0].name = "a,b"; });
    rejectCsv([](auto& s) { s.frames.front().pose.joints[0].name = "a\nb"; });
    std::ostringstream broken;
    broken.setstate(std::ios::failbit);
    require(!writePhysicsCsv(broken, clip), "failed stream accepted");
}
} // namespace

int main() {
    try {
        checkEdits();
        checkPush();
        checkRetries();
        checkRejection();
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
