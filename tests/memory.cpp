#include <af/balance.hpp>
#include <af/body_session.hpp>
#include <af/jump.hpp>
#include <af/motion.hpp>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <new>
#include <stdexcept>
#include <vector>
#ifdef _WIN32
#include <malloc.h>
#endif

// Isolated test executable. Observe replaceable C++ allocation functions
// on the stepping thread only. Direct malloc, stack space, host rendering
// and solver setup are outside this measurement. Run separately from ASan.
namespace heap {
struct Counts {
    struct Block { void* address{}; std::size_t bytes{}; };
    std::array<Block, 16> blocks{};
    std::size_t allocations{}, frees{}, live{}, peak{};
    bool overflow{};

    void add(void* p, std::size_t bytes) noexcept {
        ++allocations;
        for (auto& block : blocks) {
            if (block.address) continue;
            if (bytes > std::numeric_limits<std::size_t>::max() - live) {
                overflow = true;
                return;
            }
            block = {p, bytes};
            live += bytes;
            peak = std::max(peak, live);
            return;
        }
        overflow = true;
    }

    void remove(void* p) noexcept {
        ++frees; // Include frees of storage acquired before observation.
        for (auto& block : blocks) {
            if (block.address != p) continue;
            live -= block.bytes;
            block = {};
            return;
        }
    }
};

thread_local Counts* current{};

class Observe {
    Counts* previous_{current};
public:
    explicit Observe(Counts& counts) noexcept { current = &counts; }
    ~Observe() { current = previous_; }
    Observe(const Observe&) = delete;
    Observe& operator=(const Observe&) = delete;
};

void* acquire(std::size_t bytes, std::size_t alignment = 0) {
    const auto size = std::max(bytes, std::size_t{1});
    void* p = nullptr;
    if (!alignment) {
        p = std::malloc(size);
    } else {
#ifdef _WIN32
        p = _aligned_malloc(size, alignment);
#else
        if (posix_memalign(&p, std::max(alignment, sizeof(void*)), size) != 0) p = nullptr;
#endif
    }
    if (!p) throw std::bad_alloc{};
    if (current) current->add(p, bytes);
    return p;
}

void release(void* p, bool aligned = false) noexcept {
    if (!p) return;
    if (current) current->remove(p);
#ifdef _WIN32
    if (aligned) return _aligned_free(p);
#else
    (void)aligned;
#endif
    std::free(p);
}
} // namespace heap

// Standard nothrow forms delegate to the corresponding throwing forms.
using Align = std::align_val_t;
void* operator new(std::size_t n) { return heap::acquire(n); }
void* operator new[](std::size_t n) { return heap::acquire(n); }
void* operator new(std::size_t n, Align a) { return heap::acquire(n, static_cast<std::size_t>(a)); }
void* operator new[](std::size_t n, Align a) { return heap::acquire(n, static_cast<std::size_t>(a)); }
void operator delete(void* p) noexcept { heap::release(p); }
void operator delete[](void* p) noexcept { heap::release(p); }
void operator delete(void* p, std::size_t) noexcept { heap::release(p); }
void operator delete[](void* p, std::size_t) noexcept { heap::release(p); }
void operator delete(void* p, Align) noexcept { heap::release(p, true); }
void operator delete[](void* p, Align) noexcept { heap::release(p, true); }
void operator delete(void* p, std::size_t, Align) noexcept { heap::release(p, true); }
void operator delete[](void* p, std::size_t, Align) noexcept { heap::release(p, true); }

namespace {
using namespace af;
using Clock = std::chrono::steady_clock;

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

void calibrate() {
    heap::Counts c;
    {
        heap::Observe guard(c);
        auto* a = ::operator new(23);
        auto* b = ::operator new[](64, Align{64}, std::nothrow);
        ::operator delete(a, std::size_t{23});
        auto* d = ::operator new[](7, std::nothrow);
        ::operator delete[](b, Align{64});
        ::operator delete[](d);
    }
    require(!heap::current && !c.overflow && c.allocations == 3 && c.frees == 3 &&
            c.peak == 87 && c.live == 0, "heap probe calibration failed");
}

struct Run {
    heap::Counts counts;
    std::vector<Clock::duration> times;
    std::size_t variants{}, holdTicks{}, maxPoints{};
};

void trial(Controls c, Movement action, bool viaPoint, Run& run) {
    PhysicsSettings settings{.assisted = false, .movement = action, .muscleOnly = true};
    const bool walk = action == Movement::walk;
    Pose first;
    require(walk ? sample(c, first) : jumpTarget(c, settings, first) && launchPlan(c, first, settings),
            "start pose rejected");
    BodyModel model;
    MuscleRig rig;
    require(compileBody(c.species, first, settings.loadScale, model) &&
            defaultMuscles(model, first, rig) && rig.count > 0, "invalid rig");
    require(c.acting == (model.prop != Prop::none), "prop missing or unexpected");
    // Repeat preset paths at low excitation to exercise every route slot.
    for (auto i = rig.count; i < max_muscles; ++i)
        rig.muscles[i] = rig.muscles[i % rig.count];
    rig.count = max_muscles;
    for (auto& route : rig.muscles) {
        route.excitation = .0001;
        if (viaPoint) {
            route.guide = {route.origin.joint, .8};
            require(fitMuscle(model, first, route), "could not fit routed muscle");
            route.stiffness = .01;
            route.damping = .0001;
            route.release = .975;
        }
    }

    // Match the bundled Godot clocks and half-second landing hold.
    const double intervals = walk ? first.duration * 250 : 120 * std::ceil(2 * first.duration);
    require(intervals >= 1 && intervals <= 1200 && std::abs(intervals - std::round(intervals)) <= 1e-8,
            "invalid motion clock");
    const auto ticks = static_cast<std::size_t>(std::round(intervals));
    const double dt = first.duration / static_cast<double>(ticks);
    require(dt >= .0005 && dt <= .01, "invalid solver step");
    const auto hold = walk ? 0 : static_cast<std::size_t>(std::ceil(.5 / dt));
    std::vector<Pose> goals(ticks + 1);
    for (std::size_t t = 0; t <= ticks; ++t) {
        c.phase = static_cast<double>(t) / static_cast<double>(ticks);
        auto& p = goals[t];
        require(walk ? sample(c, p) : jumpTarget(c, settings, p), "target rejected");
        if (walk)
            for (std::size_t j = 0; j < p.count; ++j) p.joints[j].position.x += c.phase * p.travel;
    }
    const auto plan = walk ? balanceWalk : balanceJump;
    require(plan(model, dt, settings.gravity, goals), "planning failed");
    BodySession start;
    require(start.begin(c.species, goals[0], goals[1], settings, dt, &rig,
                        walk ? &goals[ticks - 1] : nullptr), "session rejected");
    run.maxPoints = std::max(run.maxPoints, model.count);
    run.holdTicks += hold;
    ++run.variants;
    for (bool measure : {false, true}) {
        auto body = start;
        bool airborne = false;
        for (std::size_t t = 1; t <= ticks + hold; ++t) {
            const auto& goal = goals[std::min(t, ticks)];
            if (!measure) {
                require(body.advance(t, goal), "warm-up failed");
                continue;
            }
            bool ok;
            const auto begin = Clock::now();
            {
                heap::Observe guard(run.counts);
                ok = body.advance(t, goal);
            }
            const auto elapsed = Clock::now() - begin;
            run.times.push_back(elapsed);
            const auto& r = body.report();
            require(ok && body.state().tick == t && body.state().muscles.count == max_muscles &&
                    r.locomotion.routes == static_cast<int>(6 * (model.count - 1)) &&
                    r.assistForce == 0 && r.work.motors == 0, "missing muscle-only tick");
            for (const auto& sample : r.muscles.samples)
                require(sample.tension > 0, "unexercised route");
            if (walk || t > ticks)
                require(r.contacts > 0, "lost foot support");
            else if (r.groundForce.z == 0)
                airborne = true;
        }
        require(!measure || walk || airborne, "no airborne interval");
        require(body.report().contacts > 0, "lost final support");
    }
}
} // namespace

int main() try {
    calibrate();
    Run run;
    for (const auto species : {Species::human, Species::dinosaur, Species::crocodile,
                               Species::cheetah, Species::giraffe, Species::elephant})
        for (bool loaded : {false, true})
            for (auto motion : {Movement::walk, Movement::jump, Movement::leap})
                for (bool viaPoint : {false, true})
                    trial({.species = species, .acting = loaded}, motion, viaPoint, run);
    require(run.variants == 72 && !run.times.empty(), "incomplete matrix");
    auto& samples = run.times;
    std::sort(samples.begin(), samples.end());
    const auto us = [&](std::size_t percentile) {
        const auto index = (samples.size() * percentile + 99) / 100 - 1;
        return std::chrono::duration<double, std::micro>(samples.at(index)).count();
    };
    const auto& c = run.counts;
    std::cout << "variants=" << run.variants << " ticks=" << samples.size() << " hold=" << run.holdTicks
              << " max_points=" << run.maxPoints << " custom_routes=" << max_muscles
              << " session_bytes=" << sizeof(BodySession) << " allocations=" << c.allocations
              << " frees=" << c.frees << " peak_live_bytes=" << c.peak
              << " p50_us=" << us(50) << " p95_us=" << us(95) << " p99_us=" << us(99)
              << " max_us=" << us(100) << '\n';
    require(!c.overflow && !c.allocations && !c.frees && !c.peak, "heap activity during BodySession::advance");
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
