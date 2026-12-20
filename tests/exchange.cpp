#include <af/exchange.hpp>

#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
using namespace af;
void require(bool ok, const char* reason) {
    if (!ok) throw std::runtime_error(reason);
}
void near(double a, double b, const char* reason, double tolerance = 1e-10) {
    require(std::abs(a-b) <= tolerance, reason);
}

void transfer() {
    ExchangeSession session;
    PairState state;
    state.x[0] = -83.0 / 240;
    require(session.begin({}, state), "initialization");
    for (unsigned i = 1; i <= 83; ++i)
        require(session.advance({i, i == 83 ? Owner::host : Owner::core}), "handoff");
    const auto before = session;
    const Exchange grip{84, Owner::host, GripEvent::capture};
    // The host solves the impact by conservation of momentum. This result is
    // provided at the end of the interval, with no second integration.
    const double x = .25 / 240;
    Receipt capture{{84,1,Owner::host,true,{x,x},{.25,.25}},1.5,0,.75};
    require(!session.advance(grip), "second response owner");
    for (int i = 0; i < 6; ++i) {
        auto bad = capture;
        if (i == 0) bad.reaction *= 2;
        if (i == 1) bad.end.v = {-.5,.5}; // still has the correct total momentum
        if (i == 2) bad.end.x = {2*x,2*x};
        if (i == 3) bad.captureLoss = 0;
        if (i == 4) bad.end.owner = Owner::core;
        if (i == 5) bad.externalWork = std::numeric_limits<double>::quiet_NaN();
        require(!session.acceptHost(grip, bad) && session.last().end.tick == 83, "invalid host reply");
    }
    require(session.acceptHost(grip, capture), "host capture");
    auto after = session;
    require(!session.acceptHost(grip,capture), "duplicate capture");
    const Exchange reverse{85, Owner::core, GripEvent::keep, {-2,0}};
    // A reversed external impulse stops the locked pair. Its relative
    // velocity before the locking impulse accounts for 0.75 J of loss.
    Receipt stopped{{85,1,Owner::core,true,{x,x},{0,0}},-1.5,.5,.75};
    require(session.acceptHost(reverse, stopped), "change of load at handoff");
    require(!session.acceptHost(reverse, stopped), "duplicate report after return");
    const Exchange release{86, Owner::core, GripEvent::release, {2,0}};
    require(session.advance(release), "core resumed");
    const auto result = session.last();
    near(result.end.v[0],1,"tool release");
    near(result.end.v[1],0,"hand release");
    near(result.externalWork,1,"release work");
    require(result.end.changes == 2 && !result.end.locked, "lost capture or release");
    auto replay = before;
    require(replay.acceptHost(grip,capture), "restart before 84");
    for (auto* s : {&replay, &after}) {
        require(s->acceptHost(reverse, stopped) && s->advance(release), "resume after 84");
        require(s->last().end.x == result.end.x && s->last().end.v == result.end.v &&
                s->last().end.changes == 2, "checkpoint changed response");
    }
    require(!session.advance({87,Owner::core,GripEvent::release}), "release twice");
    require(!session.advance({87,Owner::core,GripEvent::capture}), "capture across a gap");
    require(!session.begin({.mass = {2,0}}) && session.last().end.tick == 86, "failed reset");
    require(!session.begin({.spring = 1e-300}), "underflowing spring");
}

void spring() {
    // Reduced mass 0.05 kg. Check the unforced mode over one physical
    // second against its continuous phase, not just its final amplitude.
    constexpr double k = 20000, amplitude = .01;
    const auto omega = std::sqrt(k/.05);
    for (const int rate : {240,480,960}) {
        ExchangeSession session;
        require(session.begin({{.1,.1},1.0/rate,k}, {.x={amplitude/2,-amplitude/2},.v={}}), "oscillator");
        for (int i = 1; i <= rate; ++i) {
            require(session.advance({static_cast<std::uint64_t>(i)}), "spring step");
            const auto& s = session.last().end;
            const double q = s.x[0]-s.x[1], v = s.v[0]-s.v[1];
            near(q,amplitude*std::cos(omega*i/rate),"spring phase");
            near(v,-omega*amplitude*std::sin(omega*i/rate),"spring rate");
            near(.5*(.05*v*v+k*q*q),1,"spring energy");
            near(s.x[0]+s.x[1],0,"centre drift");
        }
    }
    const double backwardEulerFraction = 1/(1+omega*omega/(240*240));
    require(backwardEulerFraction < .13, "dissipative negative control");
}

void captureLocally() {
    ExchangeSession s;
    require(s.begin({}) && s.advance({1,Owner::core,GripEvent::capture}), "local capture");
    near(s.last().reaction,1.5,"reaction");
    near(s.last().captureLoss,.75,"capture loss");
    near(s.last().end.v[0],.25,"tool speed");
    near(s.last().end.v[1],.25,"hand speed");
}
} // namespace

int main() try {
    captureLocally();
    transfer();
    spring();
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
