#include <af/exchange.hpp>

#include <algorithm>
#include <cmath>
#include <limits>

namespace af {
namespace {
bool bounded(const Pair& values) noexcept {
    return std::abs(values[0]) <= 1e4 && std::abs(values[1]) <= 1e4;
}
bool validPair(const PairState& s) noexcept {
    return s.owner <= Owner::host && s.changes <= s.tick && bounded(s.x) && bounded(s.v) &&
           (!s.locked || (s.x[0] == s.x[1] && s.v[0] == s.v[1]));
}
bool agrees(double a, double b) noexcept {
    return std::abs(a-b) <= 1e-9 * (1 + std::abs(a));
}
} // namespace

bool ExchangeSession::begin(const PairModel& model, PairState initial) noexcept {
    if (!validPair(initial) || !(model.dt >= 1e-6 && model.dt <= .1) ||
        !(model.spring == 0 || (model.spring >= 1e-12 && model.spring <= 1e7))) return false;
    for (auto mass : model.mass)
        if (!(mass >= .001 && mass <= 1e5)) return false;
    model_ = model;
    last_ = {initial};
    ready_ = true;
    return true;
}

std::optional<Receipt> ExchangeSession::solve(const Exchange& input) const noexcept {
    const auto& prior = last_.end;
    if (!ready_ || prior.tick == std::numeric_limits<std::uint64_t>::max() ||
        input.tick != prior.tick + 1 || input.nextOwner > Owner::host ||
        input.event > GripEvent::release || !bounded(input.push)) return std::nullopt;
    Receipt candidate{prior};
    auto& s = candidate.end;
    s.owner = input.nextOwner;
    ++s.tick;
    if (input.event != GripEvent::keep) {
        if (input.event == GripEvent::capture) {
            if (s.locked || std::abs(s.x[0]-s.x[1]) > 1e-10) return std::nullopt;
            s.locked = true;
        } else {
            if (!s.locked) return std::nullopt;
            s.locked = false;
        }
        ++s.changes;
    }
    const auto [m, n] = model_.mass;
    const double h = model_.dt, sum = m+n, reduced = m*n/sum;
    for (std::size_t i = 0; i < 2; ++i) {
        s.v[i] += input.push[i]/model_.mass[i];
        candidate.externalWork += .5 * (s.v[i]+prior.v[i]) * input.push[i];
    }
    const auto before = s.v;
    const double u = (m*s.v[0] + n*s.v[1])/sum;
    const double centre = (m*s.x[0] + n*s.x[1])/sum + h*u;
    const double q = s.x[0] - s.x[1], v = s.v[0] - s.v[1];
    double offset{}, rate{};
    if (s.locked) {
        // An ideal inelastic latch removes relative kinetic energy.
        candidate.captureLoss = .5 * (reduced*v*v + model_.spring*q*q);
    } else if (model_.spring > 0) {
        // The free pair decomposes into centre drift and a single harmonic
        // mode. Exact propagation provides an independent phase reference.
        const auto omega = std::sqrt(model_.spring / reduced);
        const auto c = std::cos(omega*h), d = std::sin(omega*h);
        offset = c*q + d*v/omega;
        rate = c*v - d*q*omega;
    } else {
        offset = q + h*v;
        rate = v;
    }
    s.x = {centre + n*offset/sum, centre - m*offset/sum};
    s.v = {u + n*rate/sum, u - m*rate/sum};
    candidate.reaction = n * (s.v[1] - before[1]);
    if (!validPair(s)) return std::nullopt;
    return candidate;
}

bool ExchangeSession::advance(const Exchange& input) noexcept {
    if (last_.end.owner != Owner::core) return false;
    const auto trial = solve(input);
    if (!trial) return false;
    last_ = *trial;
    return true;
}

bool ExchangeSession::acceptHost(const Exchange& input, const Receipt& observed) noexcept {
    if (last_.end.owner != Owner::host || !validPair(observed.end)) return false;
    const auto ref = solve(input);
    if (!ref || ref->end.tick != observed.end.tick || ref->end.owner != observed.end.owner ||
        ref->end.changes != observed.end.changes || ref->end.locked != observed.end.locked ||
        !agrees(ref->reaction, observed.reaction) || !agrees(ref->externalWork, observed.externalWork) ||
        !(observed.captureLoss >= 0) || !agrees(ref->captureLoss, observed.captureLoss)) return false;
    for (std::size_t i = 0; i < 2; ++i)
        if (!agrees(ref->end.x[i], observed.end.x[i]) || !agrees(ref->end.v[i], observed.end.v[i])) return false;
    last_ = observed;
    return true;
}
} // namespace af
