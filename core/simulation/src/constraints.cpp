#include "mechanics.hpp"

#include <algorithm>

namespace af::mechanics {
namespace {
using Scalars = std::array<double, max_points>;

// Condense a child subtree into its parent's inverse mass. The row for a
// rigid rod is n.(v_child - v_parent) = b. Eliminating one subtree costs
// a single rank-one update, even when its parent has several children.
struct Edge {
    std::size_t parent{};
    Vec3 n{}, parentGain{}, childGain{};
    double distance{};
};

struct RodTree {
    std::array<Edge, max_points> edges{};
    std::size_t count{};

    bool factor(const BodyModel& model, const PointVectors& x) noexcept {
        count = model.count;
        if (count == 0 || count > max_points) return false;
        std::array<Symmetric, max_points> inv{};
        for (std::size_t i = 0; i < count; ++i) {
            const double a = 1 / model.points[i].mass;
            inv[i] = {a, a, a};
        }
        for (std::size_t i = count; --i > 0;) {
            auto& e = edges[i];
            e.parent = static_cast<std::size_t>(model.points[i].parent);
            if (e.parent >= i) return false;
            const auto d = x[i] - x[e.parent];
            e.distance = norm(d);
            if (!(e.distance > 1e-6) || std::abs(e.distance - model.points[i].rest) > 1e-5) return false;
            e.n = d / e.distance;
            const auto child = inv[i].apply(e.n);
            const auto parent = inv[e.parent].apply(e.n);
            const double w = dot(child, e.n);
            const double sum = w + dot(parent, e.n);
            if (!(w > 0 && sum > 0)) return false;
            e.childGain = child / w;
            e.parentGain = parent / sum;
            inv[e.parent].addOuter(parent, -1 / sum);
        }
        return true;
    }

    void project(PointVectors& v, const Scalars& b) const noexcept {
        for (std::size_t i = count; --i > 0;) {
            const auto& e = edges[i];
            auto& p = v[e.parent];
            p = p + e.parentGain * (dot(e.n, v[i] - p) - b[i]);
        }
        for (std::size_t i = 1; i < count; ++i) {
            const auto& e = edges[i];
            v[i] = v[i] + e.childGain * (b[i] - dot(e.n, v[i] - v[e.parent]));
        }
    }

    // Impulses act on the old axes so they create no net angular impulse.
    // Correct the axial velocity to account for transverse chord shortening.
    bool refine(const BodyModel& model, const PointVectors& v, double dt,
                Scalars& b, double& change, double relaxation) const noexcept {
        change = 0;
        for (std::size_t i = 1; i < count; ++i) {
            const auto& e = edges[i];
            const auto rel = v[i] - v[e.parent];
            const auto tangent = rel - e.n * dot(e.n, rel);
            const double rest = model.points[i].rest;
            const double along2 = rest*rest - dt*dt * dot(tangent, tangent);
            if (!(along2 > 0)) return false;
            const double along = std::sqrt(along2);
            change = std::max(change, std::abs(along - e.distance - dt * b[i]));
            b[i] += relaxation * ((along - e.distance) / dt - b[i]);
        }
        return true;
    }
};

// Three columns map a contact impulse to *all* constrained velocities.
// They include the reaction through the skeleton and the payload.
struct Site {
    std::size_t point{};
    std::array<PointVectors, 3> response{};
    double inverseNormal{}, tangentStep{};

    bool prepare(const BodyModel& model, const RodTree& tree, std::size_t i) noexcept {
        point = i;
        const auto w = 1 / model.points[i].mass;
        response[0][i].x = w;
        response[1][i].y = w;
        response[2][i].z = w;
        const Scalars zero{};
        for (auto& column : response) tree.project(column, zero);
        const auto xx = response[0][i].x;
        const auto yy = response[1][i].y;
        const auto xy = response[0][i].y;
        const auto zz = response[2][i].z;
        if (!(xx > 0 && yy > 0 && zz > 0)) return false;
        inverseNormal = 1 / zz;
        tangentStep = 2 / (xx + yy + std::sqrt((xx-yy)*(xx-yy) + 4*xy*xy));
        return true;
    }

    void apply(PointVectors& v, Vec3 j, std::size_t count) const noexcept {
        for (std::size_t k = 0; k < count; ++k) {
            v[k] = v[k] + response[0][k]*j.x + response[1][k]*j.y + response[2][k]*j.z;
        }
    }

    double sweep(PointVectors& v, Vec3& j, double gapRate, double mu, std::size_t count,
                 double relaxation) const noexcept {
        const auto prior = j;
        const double vn = v[point].z + gapRate;
        const double normal = std::max(0.0, j.z - relaxation * inverseNormal * vn);
        const auto afterNormal = v[point] + response[2][point] * (normal - j.z);
        const auto friction = limited({j.x - tangentStep*afterNormal.x,
                                       j.y - tangentStep*afterNormal.y, 0}, mu * normal);
        j = {friction.x, friction.y, normal};
        const auto delta = j - prior;
        if (dot(delta,delta) > 0) apply(v, delta, count);
        return std::max(std::abs(delta.z)/inverseNormal,
                        std::max(std::abs(delta.x),std::abs(delta.y))/tangentStep);
    }
};

struct Floor {
    // Four feet plus reserve for body, toe and prop impacts. A pile-up that
    // exhausts the workspace rejects the tick instead of dropping contacts.
    std::array<Site, 32> sites{};
    std::array<bool, max_points> active{};
    std::size_t count{};

    // Two adjacent sliding contacts can share a nearly horizontal rod
    // (e.g. pad and toe at touchdown). Opposed impulses along that rod
    // leave every constrained velocity unchanged. Redistribute that part
    // of the impulse before continuing the ordinary friction solve.
    void redistribute(const RodTree& tree, const Scalars& b, const PointVectors& x,
                      double dt, double mu, PointVectors& contact) const noexcept {
        if (mu == 0) return;
        for (std::size_t i = 0; i < count; ++i) {
            const auto k = sites[i].point;
            if (k == 0) continue;
            const auto& edge = tree.edges[k];
            const auto p = edge.parent;
            auto& a = contact[k];
            auto& c = contact[p];
            if (!(a.z > 0 && c.z > 0)) continue;
            const double slip = b[k] + edge.n.z * ((x[k].z - x[p].z) / dt);
            const auto axis = slip > 0 ? edge.n : -edge.n;
            const auto inside = [mu](Vec3 j) {
                return j.z >= 0 && j.x*j.x + j.y*j.y <= mu*mu*j.z*j.z;
            };
            // Opposed shifts preserve the sum of both normal impulses.
            // Convexity makes the feasible interval contiguous from zero.
            const auto reach = [&](Vec3 direction) {
                double lo = 0, hi = 2 * (a.z + c.z) * (1 + mu);
                for (int j = 0; j < 40; ++j) {
                    const double mid = .5 * (lo + hi);
                    const auto shift = direction * mid;
                    if (inside(a - shift) && inside(c + shift)) lo = mid;
                    else hi = mid;
                }
                return lo;
            };
            // With no relative axial motion either contact can carry the
            // shear. Center its feasible interval so one cone cannot stall
            // at its rim while the other still has traction to spare.
            // During separation use the boundary that resists that motion.
            const double amount = std::abs(slip) < 1e-9
                ? .5 * (reach(axis) - reach(-axis)) : reach(axis);
            a = a - axis * amount;
            c = c + axis * amount;
        }
    }

    bool solve(const BodyModel& model, const RodTree& tree, const PointVectors& x, double dt,
               double mu, PointVectors& v, PointVectors& contact, const Scalars& b) noexcept {
        for (std::size_t i = 0; i < count; ++i) sites[i].apply(v, contact[sites[i].point], model.count);
        for (int sweep = 0; sweep < 2048; ++sweep) {
            double residual = 0;
            for (std::size_t i = 0; i < model.count; ++i) {
                if (active[i] || x[i].z + dt*v[i].z >= -1e-12) continue;
                if (count == sites.size() || !sites[count].prepare(model, tree, i)) return false;
                active[i] = true;
                ++count;
            }
            // At high friction the two projections may oscillate. Damp
            // the normal update while keeping the impulse inside its cone.
            const double relaxation = sweep < 20 ? 1.0 : .35;
            for (std::size_t i = 0; i < count; ++i) {
                const auto& site = sites[i];
                const auto k = site.point;
                const double delta = site.sweep(v, contact[k], x[k].z/dt, mu, model.count, relaxation);
                residual = std::max(residual, delta);
            }
            if (residual < 1e-8) break;
            if (sweep == 15 || sweep == 127 || sweep == 511 || sweep == 1023)
                redistribute(tree, b, x, dt, mu, contact);
        }
        // Reject a contact set that has not met the actual gap/slip law.
        for (std::size_t i = 0; i < model.count; ++i) {
            const auto j = contact[i];
            const double vn = x[i].z/dt + v[i].z;
            const auto tangent = Vec3{v[i].x, v[i].y, 0};
            if (!(vn >= -1e-6 && (j.z == 0 || (vn <= 1e-6 &&
                  std::abs(dot(tangent, j) + mu*j.z*norm(tangent)) < 1e-6*(1+j.z))))) return false;
        }
        return true;
    }
};
} // namespace

bool constrain(const BodyModel& model, const PointVectors& x, const PointVectors& free,
               double dt, double friction, PointVectors& v, StepReport& report,
               const PointVectors* nextGuide) noexcept {
    RodTree tree;
    if (!tree.factor(model, x)) return false;
    Floor floor;
    Scalars b{};
    if (nextGuide) {
        // A guided velocity already describes a finite chord. Starting
        // from a tangent can generate a large artificial normal reaction
        // on a raked foot, trapping a moving pad in static friction.
        // Only the initial axial guess changes. Refinement below still
        // enforces every rod, unilateral contact and friction tolerance.
        for (std::size_t i = 1; i < model.count; ++i) {
            const auto& edge = tree.edges[i];
            const auto chord = ((*nextGuide)[i] - x[i]) - ((*nextGuide)[edge.parent] - x[edge.parent]);
            b[i] = dot(edge.n, chord) / dt;
        }
    }
    // A retimed landing can take hundreds of iterations near simultaneous
    // pad and toe contact. Keep a hard limit even for a stalled solve.
    for (int iter = 0; iter < 320; ++iter) {
        v = free;
        tree.project(v, b);
        if (!floor.solve(model, tree, x, dt, friction, v, report.contact, b)) return false;
        double change;
        // Under-relax difficult impacts but test convergence on the full
        // geometric residual, independent of the chosen update size.
        if (!tree.refine(model, v, dt, b, change, iter < 8 ? 1.0 : .45)) return false;
        if (change < 1e-9) return true;
    }
    return false;
}
} // namespace af::mechanics
