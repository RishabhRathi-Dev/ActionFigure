#include <af/balance.hpp>
#include <af/body_session.hpp>
#include <af/jump.hpp>

#include <algorithm>
#include <cmath>
#include <iostream>
#include <stdexcept>
#include <vector>

namespace {
using namespace af;

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

bool same(Vec3 a, Vec3 b) {
    return a.x == b.x && a.y == b.y && a.z == b.z;
}

bool same(const ReleasedProp& a, const ReleasedProp& b) {
    return a.kind == b.kind && a.mass == b.mass &&
           same(a.position, b.position) && same(a.velocity, b.velocity);
}

void sameHistory(const BodySession& a, const BodySession& b, std::size_t count) {
    const auto& x = a.state();
    const auto& y = b.state();
    require(a.dt() == b.dt() && x.tick == y.tick &&
            x.muscles.revision == y.muscles.revision && x.muscles.count == y.muscles.count &&
            x.muscles.species == y.muscles.species && x.muscles.activation == y.muscles.activation,
            "clock or activation history changed");
    for (std::size_t i = 0; i < count; ++i) {
        require(same(x.position[i], y.position[i]) && same(x.velocity[i], y.velocity[i]) &&
                same(x.target[i], y.target[i]) && same(x.targetVelocity[i], y.targetVelocity[i]),
                "particle or target history changed");
    }
}

void rejected(BodySession& session) {
    const auto previous = session;
    ReleasedProp out{Prop::tree, 999, {1,2,3}, {4,5,6}};
    const auto sentinel = out;
    require(!session.releaseProp(out) && same(sentinel, out), "invalid release modified output");
    require(session.model().prop == previous.model().prop &&
            session.model().count == previous.model().count &&
            session.model().totalMass == previous.model().totalMass &&
            same(session.report().com, previous.report().com), "invalid release changed model or report");
    sameHistory(session, previous, previous.model().count);
}

struct Totals {
    Vec3 first{}, linear{}, angular{};
    double mass{}, energy{};

    void add(double kg, Vec3 p, Vec3 v) {
        first = first + kg*p;
        linear = linear + kg*v;
        angular = angular + kg*cross(p, v);
        mass += kg;
        energy += kg*(.5*dot(v, v) + 9.81*p.z);
    }
};

Totals measure(const BodySession& body) {
    Totals t;
    for (std::size_t i = 0; i < body.model().count; ++i)
        t.add(body.model().points[i].mass, body.state().position[i], body.state().velocity[i]);
    require(std::abs(t.mass - body.model().totalMass) < 1e-9 &&
            length(t.first / t.mass - body.report().com) < 1e-9, "wrong mass or COM after release");
    return t;
}

// A released point has no intrinsic spin. Its angular momentum about the
// same world origin and its mechanical energy leave with the payload.
void verifySplit(const BodySession& loaded, const BodySession& body, const ReleasedProp& prop) {
    const auto n = body.model().count;
    require(n + 1 == loaded.model().count && body.model().prop == Prop::none &&
            body.model().propMass == 0 && prop.kind == loaded.model().prop &&
            prop.mass == loaded.model().propMass && prop.mass > 0 &&
            same(prop.position, loaded.state().position.at(n)) &&
            same(prop.velocity, loaded.state().velocity.at(n)), "wrong payload handoff");
    sameHistory(loaded, body, n);
    const auto before = measure(loaded);
    auto after = measure(body);
    after.add(prop.mass, prop.position, prop.velocity);
    const auto& w = loaded.report().work;
    const auto& v = body.report().work;
    require(w.kinetic == v.kinetic && w.potential == v.potential && w.motors == v.motors &&
            w.rods == v.rods && w.floor == v.floor && w.muscle == v.muscle &&
            w.integration == v.integration, "release rewrote the preceding work record");
    const double tolerance = before.mass * 1e-12;
    require(std::abs(before.mass-after.mass) < tolerance && length(before.first-after.first) < tolerance &&
            length(before.linear-after.linear) < tolerance && length(before.angular-after.angular) < tolerance &&
            std::abs(before.energy-after.energy) < tolerance, "release injected a discontinuity");
}

void boundary(Species species, const Pose& apex, const Pose& next, double dt) {
    // Isolate the mode guards from the contact guard with airborne poses.
    for (const auto& settings : {PhysicsSettings{.movement = Movement::jump},
                                 PhysicsSettings{.assisted = false, .movement = Movement::walk}}) {
        BodySession body;
        require(body.begin(species, apex, next, settings, dt) && body.advance(1, next) &&
                body.report().groundForce.z == 0, "invalid unsupported-mode fixture");
        rejected(body);
    }
    BodySession plain;
    const PhysicsSettings free{.assisted = false, .movement = Movement::jump};
    require(plain.begin(species, apex, next, free, dt), "invalid no-muscle fixture");
    rejected(plain); // An airborne initial pose has no accepted interval yet.
    require(plain.advance(1, next), "no-muscle advance failed");
    const auto loaded = plain;
    ReleasedProp out;
    require(plain.releaseProp(out), "no-muscle release failed");
    verifySplit(loaded, plain, out);
}

void trial(Species species, Movement movement) {
    Controls c{.species = species, .acting = true};
    PhysicsSettings settings{.assisted = false, .movement = movement};
    Pose first;
    BodyModel model;
    require(jumpTarget(c, settings, first) && launchPlan(c, first, settings) &&
            compileBody(species, first, settings.loadScale, model), "loaded jump setup failed");
    const int ticks = 120 * static_cast<int>(std::ceil(2 * first.duration));
    const int apex = ticks / 2;
    const double dt = first.duration / ticks;
    std::vector<Pose> path(ticks+1);
    for (int t = 0; t <= ticks; ++t) {
        c.phase = static_cast<double>(t) / ticks;
        require(jumpTarget(c, settings, path[t]), "jump target unavailable");
    }
    require(balanceJump(model, dt, settings.gravity, path), "launch projection failed");
    if (species == Species::human && movement == Movement::jump)
        boundary(species, path[apex], path[apex+1], dt);

    // The contraction spans the release. A restarted controller would
    // produce a different first post-release activation even at the same pose.
    MuscleRig rig;
    require(defaultMuscles(model, path.front(), rig), "cannot fit loaded muscles");
    auto& pulse = rig.muscles[0];
    pulse.onset = .45;
    pulse.release = .55;
    pulse.excitation = .05;
    BodySession body;
    require(body.begin(species, path[0], path[1], settings, dt, &rig), "cannot begin release trial");
    rejected(body);
    for (int t = 1; t <= apex; ++t) {
        require(body.advance(t, path[t]), "pre-release advance rejected");
        if (t == 1) {
            require(body.report().contacts > 0, "expected grounded first tick");
            rejected(body);
        }
    }
    require(body.report().groundForce.z == 0 && body.state().muscles.activation[0] > .01,
            "expected active flight at release");
    const auto checkpoint = body;
    ReleasedProp payload;
    require(body.releaseProp(payload), "airborne release rejected");
    verifySplit(checkpoint, body, payload);
    rejected(body);
    require(!body.advance(apex+1, path[apex+1]), "stale loaded target accepted");
    verifySplit(checkpoint, body, payload);

    // Retry from an independent loaded checkpoint, with no rejected inputs.
    auto replay = checkpoint;
    ReleasedProp second;
    require(replay.releaseProp(second) && same(payload, second), "checkpoint changed payload transfer");
    const int end = ticks + static_cast<int>(std::ceil(.5 / dt));
    Vec3 landed{};
    double drift = 0;
    for (int t = apex+1; t <= end; ++t) {
        auto goal = path[std::min(t,ticks)];
        goal.prop = {};
        require(body.advance(t, goal) && replay.advance(t, goal), "post-release advance rejected");
        sameHistory(body, replay, body.model().count);
        const auto& r = body.report();
        require(r.assistForce == 0 && r.work.guide == 0 && r.work.push == 0 &&
                std::abs(r.work.residual()) < 1e-8 * body.model().totalMass, "external work after release");
        if (t == apex+1) {
            const double old = checkpoint.state().muscles.activation[0];
            const double expected = pulse.excitation + (old-pulse.excitation)*std::exp(-dt/pulse.activationTime);
            require(std::abs(body.state().muscles.activation[0]-expected) < 1e-10 &&
                    r.muscles.samples[0].tension > 0, "release reset muscle state");
            const auto before = measure(checkpoint);
            const auto after = measure(body);
            const auto expectedP = before.linear - payload.mass*payload.velocity +
                                   Vec3{0,0,-settings.gravity*dt*after.mass};
            require(r.groundForce.z == 0 && length(after.linear-expectedP) < 1e-8*after.mass,
                    "lost ballistic momentum after release");
        }
        for (std::size_t i = 0; i < body.model().count; ++i) {
            const auto& points = body.model().points;
            const bool sole = points[i].foot || (i > 0 && points[i-1].foot);
            require(body.state().position[i].z >= -1e-6 && (sole || r.contact[i].z <= 1e-10),
                    "non-foot impact after release");
        }
        if (t == ticks) landed = r.com;
        if (t >= ticks) {
            require(r.contacts > 0, "landing lost support");
            drift = std::max(drift, length(r.com-landed));
        }
    }
    const auto final = measure(body);
    const double speed = length(final.linear)/final.mass;
    std::cout << "Rig " << static_cast<int>(species) << (movement == Movement::jump ? " jump" : " leap")
              << ", released " << payload.mass << " kg, hold drift " << drift
              << " m, final speed " << speed << " m/s\n";
    require(drift < .015 && speed < .02, "failed to settle after release");
}
} // namespace

int main() try {
    BodySession empty;
    rejected(empty);
    for (auto species : {Species::human, Species::dinosaur, Species::crocodile,
                         Species::cheetah, Species::giraffe, Species::elephant})
        for (auto movement : {Movement::jump, Movement::leap}) trial(species, movement);
    return 0;
} catch (const std::exception& error) {
    std::cerr << "Prop release regression failed: " << error.what() << '\n';
    return 1;
}
