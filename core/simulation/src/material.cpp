#include <af/material.hpp>

#include <algorithm>
#include <cmath>

namespace af {

bool Strap::reset(StrapLaw law) noexcept {
    const double limit = law.stiffness * law.ruptureExtension;
    if (!(law.stiffness > 0 && law.hardening >= 0 && law.yieldForce > 0 &&
          law.yieldForce < limit && std::isfinite(limit) &&
          std::isfinite(law.stiffness + law.hardening) &&
          std::isfinite(law.yieldForce + law.hardening * law.ruptureExtension))) return false;
    law_ = law;
    state_ = {};
    interval_ = {};
    return true;
}

bool Strap::advance(std::uint64_t tick, double extension, double dt) noexcept {
    const double time = state_.time + dt;
    if (!tick || tick - 1 != state_.tick || !std::isfinite(extension) ||
        !(time > state_.time && std::isfinite(time))) return false;

    StrapState next = state_;
    next.tick = tick;
    next.extension = extension;
    next.time = time;
    StrapInterval step;
    if (!state_.brokenAt) {
        const double k = law_.stiffness, h = law_.hardening;
        const double p = state_.permanent;
        const double end = std::min(extension, law_.ruptureExtension);
        const double delta = extension - state_.extension;
        if (!std::isfinite(delta)) return false;
        const double trial = k * std::max(0.0, end) - law_.yieldForce;
        next.permanent = std::max(p, trial / (k + h));
        next.tension = k * std::max(0.0, end - next.permanent);
        next.elasticEnergy = .5 * next.tension * (next.tension / k);
        next.hardeningEnergy = .5 * h * next.permanent * next.permanent;
        next.plasticLoss = law_.yieldForce * next.permanent;

        // Integrate the taut part in extension space, cutting it at the
        // current yield point. Unloading uses the old permanent set.
        const double low = std::max(p, std::min(state_.extension, end));
        const double high = std::max(p, std::max(state_.extension, end));
        const double onset = p + (law_.yieldForce + h * p) / k;
        const double mid = std::clamp(onset, low, high);
        const double elastic = .5 * k * ((low - p) + (mid - p)) * (mid - low);
        const double plastic = .5 * (k * (mid - p) + next.tension) * (high - mid);
        step.work = std::copysign(elastic + plastic, delta);
        step.impulse = (delta == 0 ? state_.tension : step.work / delta) * dt;
        step.peakForce = std::max(state_.tension, next.tension);
        next.work += step.work;
        if (extension >= law_.ruptureExtension) {
            step.breakFraction = (end - state_.extension) / delta;
            next.brokenAt = state_.time + dt * *step.breakFraction;
            // Dissipative release. No elastic energy is credited to recoil.
            next.fractureLoss = next.elasticEnergy;
            next.elasticEnergy = 0;
            next.tension = 0;
        }
        if (!std::isfinite(step.impulse) || !std::isfinite(next.work) ||
            !std::isfinite(next.elasticEnergy + next.fractureLoss) ||
            !std::isfinite(next.hardeningEnergy + next.plasticLoss)) return false;
    }
    state_ = next;
    interval_ = step;
    return true;
}

bool splitPair(RigidMotion parent, std::array<double, 2> masses, Vec3 separation,
               std::array<RigidMotion, 2>& pieces) noexcept {
    const double total = masses[0] + masses[1];
    if (!(masses[0] > 0 && masses[1] > 0 && std::isfinite(total)) ||
        !finite(parent.centre) || !finite(parent.velocity) || !finite(parent.spin) ||
        !finite(separation) || !(length(separation) > 0)) return false;
    const auto piece = [&](double scale) {
        const Vec3 r = separation * scale;
        return RigidMotion{parent.centre + r, parent.velocity + cross(parent.spin, r), parent.spin};
    };
    const std::array next{piece(-masses[1] / total), piece(masses[0] / total)};
    for (const auto& p : next) if (!finite(p.centre) || !finite(p.velocity)) return false;
    pieces = next;
    return true;
}

bool triangleDrag(const Triangle& points, const Triangle& velocities, AirFlow air, AirLoad& load) noexcept {
    if (!finite(air.velocity) || !(air.density >= 0 && std::isfinite(air.density) &&
        air.normalCoefficient >= 0 && std::isfinite(air.normalCoefficient))) return false;
    for (std::size_t i = 0; i < 3; ++i) {
        if (!finite(points[i]) || !finite(velocities[i])) return false;
    }
    const auto a = .5 * cross(points[1] - points[0], points[2] - points[0]);
    const double area = length(a);
    if (!std::isfinite(area)) return false;
    if (area == 0) {
        load = {};
        return true;
    }
    const auto n = a / area;
    const auto velocity = (velocities[0] + velocities[1] + velocities[2]) / 3;
    const auto centroid = (points[0] + points[1] + points[2]) / 3;
    const double speed = dot(air.velocity - velocity, n);
    const auto force = n * (.5 * air.density * air.normalCoefficient * area * speed * std::abs(speed));
    const auto moment = cross(centroid, force);
    if (!finite(force) || !finite(moment)) return false;
    load = {force, moment};
    return true;
}

bool HingedCape::reset(CapeGrid grid) noexcept {
    const double m = grid.width * grid.drop * grid.arealMass;
    const double inertia = m * grid.drop * grid.drop / 3;
    if (!(grid.columns > 0 && grid.columns <= 256 && grid.rows > 0 && grid.rows <= 256 &&
          grid.width > 0 && grid.drop > 0 && grid.arealMass > 0 &&
          inertia > 0 && std::isfinite(inertia) && .25 * m / (grid.columns * grid.rows) > 0)) return false;
    grid_ = grid;
    state_ = {};
    return true;
}

std::optional<double> HingedCape::nodeMass(int column, int row) const noexcept {
    if (column < 0 || column > grid_.columns || row < 0 || row > grid_.rows) return {};
    const int across = column == 0 || column == grid_.columns ? 1 : 2;
    const int along = row == 0 || row == grid_.rows ? 1 : 2;
    return mass() * (.25 * across * along) / (grid_.columns * grid_.rows);
}

bool HingedCape::advance(std::uint64_t tick, AirFlow air, double dt) noexcept {
    if (!tick || tick - 1 != state_.tick || !(dt > 0 && dt <= 1.0 / 60)) return false;
    const auto s = std::sin(state_.angle), c = std::cos(state_.angle);
    const Vec3 spin{0, -state_.rate, 0};
    const auto node = [&](int i, int j) {
        const auto depth = grid_.drop * (static_cast<double>(j) / grid_.rows);
        const auto lateral = grid_.width * (static_cast<double>(i) / grid_.columns - .5);
        return Vec3{s * depth, lateral, -c * depth};
    };
    AirLoad total{};
    const auto accumulate = [&](Vec3 a, Vec3 b, Vec3 d) {
        AirLoad face;
        if (!triangleDrag({a, b, d}, {cross(spin, a), cross(spin, b), cross(spin, d)}, air, face))
            return false;
        total.force = total.force + face.force;
        total.moment = total.moment + face.moment;
        return true;
    };
    for (int i = 0; i < grid_.columns; ++i) {
        for (int j = 0; j < grid_.rows; ++j) {
            const Vec3 a = node(i, j), b = node(i, j + 1);
            const Vec3 d = node(i + 1, j + 1), e = node(i + 1, j);
            if (!accumulate(a, b, d) || !accumulate(a, d, e)) return false;
        }
    }
    const double inertia = mass() * grid_.drop * grid_.drop / 3;
    const double torque = -total.moment.y - mass() * 9.81 * (.5 * grid_.drop) * s;
    const double rate = state_.rate + dt * torque / inertia;
    const double angle = state_.angle + dt * rate;
    if (!finite(total.force) || !finite(total.moment) || !std::isfinite(angle) ||
        !(std::abs(dt * rate) <= .5)) return false;
    state_ = {tick, angle, rate, total};
    return true;
}

} // namespace af
