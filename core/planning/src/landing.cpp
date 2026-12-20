#include <af/balance.hpp>
#include <af/ik.hpp>
#include <af/support.hpp>
#include "jump_detail.hpp"
#include <af/motion_limits.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

namespace af {
namespace {
// Six impulse-balance equations per interior sample, three adjacent samples
// per pose variable. Store only the lower 18 diagonals of the Gram matrix.
constexpr std::size_t dof = 6;
constexpr std::size_t bandwidth = 3 * dof;
using Shift = std::array<double, dof>;
using Band = std::array<double, bandwidth>;
constexpr std::array<Vec3, 3> axis{{{1,0,0}, {0,1,0}, {0,0,1}}};

template<std::size_t N>
void write(std::array<double, N>& a, std::size_t i, Vec3 v, Vec3 w) noexcept {
    a[i] = v.x;
    a[i+1] = v.y;
    a[i+2] = v.z;
    a[i+3] = w.x;
    a[i+4] = w.y;
    a[i+5] = w.z;
}

// Find the minimum weighted departure from the authored pose and nominal
// pad loads subject to the linearized equations J x = b. Solve
// (J S² Jᵀ) y = b, then recover x = S² Jᵀ y. No dense trajectory matrix.
class Projection {
    std::vector<Band> lower;
    std::vector<double> rhs;

public:
    explicit Projection(std::size_t rows) : lower(rows), rhs(rows) {}

    void demand(std::size_t row, Vec3 f, Vec3 moment) noexcept {
        writeSpan(row, f);
        writeSpan(row + 3, moment);
    }

    template<std::size_t N>
    void add(std::size_t first, const std::array<double, N>& column,
             double scale, double current) noexcept {
        static_assert(N <= bandwidth);
        for (std::size_t i = 0; i < N; ++i) {
            rhs[first+i] += column[i] * current;
            const double weight = column[i] * scale * scale;
            for (std::size_t j = 0; j <= i; ++j)
                lower[first+i][i-j] += weight * column[j];
        }
    }

    bool solve() noexcept {
        // In-place Cholesky factorization and forward substitution.
        for (std::size_t i = 0; i < rhs.size(); ++i) {
            const auto width = std::min(i, bandwidth-1);
            for (auto k = width+1; k > 0; --k) {
                const auto d = k-1;
                const auto j = i-d;
                double v = lower[i][d];
                for (auto h = d+1; h <= width; ++h) v -= lower[i][h] * lower[j][h-d];
                if (d == 0) {
                    if (!(v > 0) || !std::isfinite(v)) return false;
                    lower[i][0] = std::sqrt(v);
                    rhs[i] /= lower[i][0];
                } else {
                    lower[i][d] = v / lower[j][0];
                    rhs[i] -= lower[i][d] * rhs[j];
                }
            }
        }
        for (auto i = rhs.size(); i > 0; --i) {
            const auto j = i-1;
            for (std::size_t d = 1; d < bandwidth && j+d < rhs.size(); ++d)
                rhs[j] -= lower[j+d][d] * rhs[j+d];
            rhs[j] /= lower[j][0];
            if (!std::isfinite(rhs[j])) return false;
        }
        return true;
    }

    template<std::size_t N>
    double project(std::size_t first, const std::array<double, N>& column, double scale) const noexcept {
        double sum = 0;
        for (std::size_t i = 0; i < N; ++i) sum += column[i] * rhs[first+i];
        return sum * scale * scale;
    }

private:
    void writeSpan(std::size_t row, Vec3 v) noexcept {
        rhs[row] = v.x;
        rhs[row+1] = v.y;
        rhs[row+2] = v.z;
    }
};

struct Sample {
    PointVectors reference{}, x{};
    Vec3 origin{}, com{};
    Shift shift{};
    std::array<Band, dof> jacobian{};
    double normal{}; // nominal load times dt² / total mass
    std::array<double, 8> share{};
    std::array<Vec3, 4> pole{};
    std::array<Vec3, 8> load{};
};

Vec3 center(const BodyModel& model, const PointVectors& x) noexcept {
    Vec3 c{};
    for (std::size_t i = 0; i < model.count; ++i)
        c = c + x[i] * (model.points[i].mass / model.totalMass);
    return c;
}

struct Stance {
    std::array<std::size_t, 8> site{};
    std::size_t count{};
    bool compactTurn{};
    double soleCenter{.5};
    std::span<const Pose> prior{};

    // Rotate about the authored COM, keeping the planted feet still.
    // Connecting the knees again also updates the true mass distribution.
    bool fit(const BodyModel& model, const Sample& s, const Shift& q,
             PointVectors& out) const noexcept {
        const Vec3 translation{q[0], q[1], q[2]}, rotation{q[3], q[4], q[5]};
        const auto angle = length(rotation);
        const double sine = angle < 1e-7 ? 1 : std::sin(angle)/angle;
        const double cosine = angle < 1e-7 ? .5 : (1-std::cos(angle))/(angle*angle);
        for (std::size_t i = 0; i < model.count; ++i) {
            const auto r = cross(rotation, s.reference[i]-s.origin);
            out[i] = s.reference[i] + translation + sine*r + cosine*cross(rotation, r);
        }
        for (std::size_t j = 0; j < count; j += 2) {
            const auto i = site[j];
            for (auto k = i-1; k <= i+1; ++k) out[k] = s.reference[k];
            if (!solveTwoLink(out[i-3], out[i-1], s.pole[j/2], model.points[i-2].rest,
                              model.points[i-1].rest, out[i-2])) return false;
        }
        // On a compact torso the balance correction can whip a light
        // blade past the drive limit. Keep its authored turning direction
        // relative to the moving grip. Do this inside every fit so the
        // projection still accounts for the blade's inertia and moment.
        if (compactTurn && model.prop == Prop::sword) {
            const auto blade = model.count - 1;
            const auto grip = static_cast<std::size_t>(model.points[blade].parent);
            out[blade] = out[grip] + (s.reference[blade] - s.reference[grip]);
        }
        return true;
    }

    bool prepare(const BodyModel& model, std::span<Pose> world, std::span<Sample> path,
                 double weight, double crouch) noexcept {
        const auto& start = world.front();
        for (std::size_t t = 0; t < world.size(); ++t) {
            if (world[t].duration != start.duration || world[t].travel != start.travel ||
                !bodyTargets(model, world[t], path[t].reference)) return false;
            path[t].origin = center(model, path[t].reference);
        }
        for (std::size_t i = 0; i < start.count; ++i) {
            if (!model.points[i].foot) continue;
            if (i < 3 || i+1 >= start.count || count+2 > site.size()) return false;
            site[count++] = i;
            site[count++] = i+1;
        }
        if (!count) return false;
        for (std::size_t t = 0; t < path.size(); ++t) {
            auto& s = path[t];
            auto& x = s.reference;
            const bool leap = start.travel > 0;
            // Give the human knees room to reach the turning landing.
            if (crouch > 0)
                for (std::size_t i = 0; i < model.count; ++i) x[i].z -= crouch;
            const double angle = leap ? (s.origin.x-path.front().origin.x)*jump_detail::turn/start.travel : 0;
            const auto c = std::cos(angle), sn = std::sin(angle);
            bool grounded = t > 0 && t+1 < path.size();
            for (std::size_t j = 0; j < count; j += 2) {
                const auto i = site[j];
                const auto p = jump_detail::bendDirection(model.species, sourceName(model.species, start, i-3));
                s.pole[j/2] = {p.x*c-p.y*sn, p.x*sn+p.y*c, 0};
                for (auto k = i-1; k <= i+1; ++k) x[k] = world[t].joints[k].position;
                grounded = grounded && x[i].z < 1e-10 && world[t+1].joints[i].position.z < 1e-10;
                const auto toe = x[i+1] - x[i];
                const double reach = model.points[i+1].rest;
                // A vertical toe has no defined heading on the support plane.
                if (std::hypot(toe.x, toe.y) < 1e-8 * reach) return false;
                const auto forward = normalized({toe.x, toe.y, 0});
                x[i+1] = x[i] + forward * reach;
                if (count == 4) {
                    // Center the two soles, with room to push off the toes
                    // and brake on the heels as the feet turn in flight.
                    const auto yaw = std::atan2(forward.y, forward.x);
                    const auto turn = yaw / jump_detail::turn;
                    const double offset = compactTurn ? .10 : .20;
                    const double shift = prior.empty()
                        ? path.front().origin.x - start.joints[i].position.x -
                          soleCenter*reach + (leap ? (2*turn-1)*reach*offset : 0)
                        : prior.front().joints[i].position.x - start.joints[i].position.x;
                    for (auto k = i-1; k <= i+1; ++k) x[k] = x[k] + forward*shift;
                }
            }
            if (grounded) {
                const double force = path[t-1].origin.z + path[t+1].origin.z - 2*s.origin.z + weight;
                if (force > 1e-6 * weight) {
                    s.normal = force;
                    SupportPolygon support;
                    for (std::size_t j = 0; j < count; ++j) support.point[support.count++] = x[site[j]];
                    // Share biped loads equally. On four feet leave reserve
                    // for yaw while loading the fore and hind legs by reach.
                    (void)support.project({s.origin.x,s.origin.y,0}, count == 4 ? .25 : .04);
                    s.share = support.weight;
                }
            }
        }
        for (std::size_t t = 0; t < prior.size(); ++t) {
            // plan() leaves the first two shifts pinned. Preserve the
            // previous solve's position and secant, even during flight.
            if (!bodyTargets(model, prior[t], path[t].reference)) return false;
            path[t].origin = center(model, path[t].reference);
        }
        // Re-centering biped soles changes COM travel. Compensate with
        // matching torso and foot progress, preserving the stance anchors.
        if (count == 4 && start.travel > 0) {
            auto& a = path.front();
            auto& b = path.back();
            if (!fit(model, a, {}, a.x) || !fit(model, b, {}, b.x)) return false;
            auto error = Vec3{start.travel,0,0} - (center(model,b.x)-center(model,a.x));
            error.z = 0;
            for (auto& s : path) {
                auto& x = s.reference;
                const auto toe = x[site[1]] - x[site[0]];
                const double body = (s.origin.x-a.origin.x)/start.travel;
                const double foot = std::atan2(toe.y, toe.x)/jump_detail::turn;
                for (std::size_t i = 0; i < model.count; ++i) x[i] = x[i] + body*error;
                for (std::size_t j = 0; j < count; j += 2)
                    for (auto k = site[j]-1; k <= site[j]+1; ++k)
                        x[k] = x[k] + (foot-body)*error;
            }
        }
        return true;
    }
};

// Scales for translation in metres and rotation in radians. Vertical
// changes are more expensive to preserve crouch depth and jump height.
constexpr Shift scales{.08, .06, .012, .06, .06, .20};

bool linearize(const BodyModel& model, const Stance& stance,
               std::span<Sample> path, std::size_t k, Vec3 weight, Projection& system) noexcept {
    auto& s = path[k];
    for (std::size_t d = 0; d < dof; ++d) {
        auto q = s.shift;
        constexpr double step = 2e-6;
        q[d] += step;
        PointVectors perturbed{};
        if (!stance.fit(model, s, q, perturbed)) return false;
        auto& column = s.jacobian[d];
        for (auto t = k-1; t <= k+1; ++t) {
            Vec3 f{}, moment{};
            for (std::size_t i = 0; i < model.count; ++i) {
                const auto dx = (perturbed[i]-s.x[i]) * (model.points[i].mass/(model.totalMass*step));
                const auto df = dx * (t == k ? -2. : 1.);
                f = f + df;
                moment = moment + cross(path[t].x[i]-path[t].com, df);
                // The pivot is held fixed during this linear solve. The
                // central sample changes both the arm and acceleration.
                if (t == k) moment = moment + cross(dx, path[t-1].x[i]+path[t+1].x[i]-2*s.x[i]+weight);
            }
            write(column, (t+1-k)*dof, f, moment);
        }
        system.add((k-2)*dof, column, scales[d], s.shift[d]);
    }
    return true;
}

// The loads are variables of the planning problem only. The runtime
// independently enforces unilateral contact and the friction cones.
void loads(const Stance& stance, Sample& s, std::size_t row, Projection& system,
           bool recover) noexcept {
    if (s.normal == 0) return;
    for (std::size_t j = 0; j < stance.count; ++j) {
        const auto arm = s.x[stance.site[j]] - s.com;
        Vec3 load{0,0,s.normal*s.share[j]};
        const auto sigma = s.normal * std::sqrt(s.share[j]/static_cast<double>(stance.count));
        for (std::size_t d = 0; d < axis.size(); ++d) {
            Shift column{};
            write(column, 0, -axis[d], -cross(arm, axis[d]));
            const double shear = stance.compactTurn ? .04 : .11;
            const auto scale = (d == 2 ? .20 : shear) * sigma;
            if (recover) load = load + axis[d]*system.project(row, column, scale);
            else system.add(row, column, scale, -dot(load, axis[d]));
        }
        if (recover) s.load[j] = load;
    }
}

bool plan(const BodyModel& model, const Stance& stance,
          std::span<Sample> path, Vec3 weight, double dt) {
    const auto n = path.size()-1;
    // Removing upper-body mass can slow convergence of the coupled
    // contact and torso solve. Keep the same residual requirement.
    const int limit = model.custom ? 32 : 12;
    for (int iteration = 0; iteration < limit; ++iteration) {
        for (std::size_t t = 0; t <= n; ++t) {
            auto& s = path[t];
            if (!stance.fit(model, s, s.shift, s.x)) return false;
            s.com = center(model, s.x);
        }
        Projection system((n-1)*dof);
        double residual = 0;
        for (std::size_t t = 1; t < n; ++t) {
            auto& s = path[t];
            auto f = path[t-1].com + path[t+1].com - 2*s.com + weight;
            Vec3 moment{};
            for (std::size_t i = 0; i < model.count; ++i) {
                const auto delta = path[t-1].x[i] + path[t+1].x[i] - 2*s.x[i];
                moment = moment + (model.points[i].mass/model.totalMass)*cross(s.x[i]-s.com, delta);
            }
            const auto row = (t-1)*dof;
            system.demand(row, -f, -moment);
            for (std::size_t j = 0; j < stance.count; ++j) {
                f = f - s.load[j];
                moment = moment - cross(s.x[stance.site[j]] - s.com, s.load[j]);
            }
            if (!finite(f) || !finite(moment)) return false;
            residual = std::max({residual, length(f), length(moment)});
            loads(stance, s, row, system, false);
        }
        // Residuals above are dt² times specific force and torque.
        // Allow for roundoff in the band solve on the finer replay grid.
        if (iteration >= 5 && residual < .001*dt*dt) return true;
        // Pin the first and last two samples so the solve cannot inject a
        // launch velocity or discard momentum at the end of the clip.
        for (std::size_t k = 2; k <= n-2; ++k)
            if (!linearize(model, stance, path, k, weight, system)) return false;
        if (!system.solve()) return false;
        for (std::size_t k = 2; k <= n-2; ++k)
            for (std::size_t d = 0; d < dof; ++d)
                path[k].shift[d] = system.project((k-2)*dof, path[k].jacobian[d], scales[d]);
        for (std::size_t t = 1; t < n; ++t)
            loads(stance, path[t], (t-1)*dof, system, true);
    }
    return false;
}
} // namespace

static bool solveBalance(const BodyModel& model, double dt, double gravity, std::span<Pose> world,
                         std::span<const Pose> prior) {
    if (world.size() < 121 || world.size() > 6001 || !(dt >= .0005 && dt <= 1./120) ||
        !(gravity > 0 && gravity <= 30) ||
        std::abs(dt*static_cast<double>(world.size()-1)-world.front().duration) > 1e-8) return false;
    std::vector<Sample> path;
    const double weight = gravity*dt*dt;
    const bool turningHuman = world.front().travel > 0 && model.species == Species::human;
    // Without both forearms a small change in sole shear can spin the
    // lighter torso fast enough to saturate the grip drive. Keep support
    // closer to the middle of the foot, penalize shear in the projection
    // and leave more knee flexion to accommodate the turn.
    if (world.front().count > world.front().joints.size()) return false;
    const bool compactTurn = turningHuman && planning_detail::compactHuman(model.species, world.front());
    const auto solve = [&](double crouch, bool compact = false, double soleCenter = .5) {
        path.assign(world.size(), Sample{});
        Stance stance;
        stance.prior = prior;
        stance.compactTurn = compact;
        stance.soleCenter = soleCenter;
        if (!stance.prepare(model, world, path, weight, crouch * model.size) ||
            !plan(model, stance, path, {0,0,weight}, dt)) return false;
        for (const auto& s : path)
            for (std::size_t i = 0; i < model.count; ++i)
                if (!finite(s.x[i]) || s.x[i].z < -1e-8) return false;
        return true;
    };
    // Recentring a heavy sole shifts the actual COM along with it. Bias
    // placement toward the toe and leave knee reserve to absorb the
    // resulting pitch in a human. A low, splayed crocodile needs a much
    // smaller reserve to make room for its turning landing.
    const auto mass = planning_detail::supportMass(model.species, world.front().design);
    bool solved = false;
    if (model.species == Species::human && (compactTurn || mass.blend > 0)) {
        const auto base = turningHuman ? .07 : 0.;
        const auto crouch = compactTurn ? .15 : base + (.15 - base) * mass.blend;
        solved = solve(crouch, compactTurn, .5 + .5 * mass.blend);
    } else if (model.species == Species::crocodile && world.front().travel > 0 && mass.blend > 0) {
        solved = solve(.03 * mass.blend);
    }
    // A shortened leg or a low attachment can make a deep crouch
    // unreachable. Retain both ordinary fits as fallbacks for custom rigs.
    if (!solved) solved = solve(turningHuman ? .07 : 0);
    if (!solved && turningHuman && model.custom) solved = solve(.11);
    if (!solved) return false;
    for (std::size_t t = 0; t < world.size(); ++t) {
        auto& pose = world[t];
        const auto& x = path[t].x;
        for (std::size_t i = 0; i < pose.count; ++i) pose.joints[i].position = x[i];
        if (model.prop != Prop::none)
            pose.prop.axis = normalized(x[pose.count]-x[static_cast<std::size_t>(pose.prop.joint)]);
    }
    return true;
}

bool balanceJump(const BodyModel& model, double dt, double gravity, std::span<Pose> world) {
    return solveBalance(model,dt,gravity,world,{});
}

bool continueBalance(const BodyModel& model, double dt, double gravity, std::span<Pose> world,
                     std::span<const Pose,2> prior) {
    return !world.empty() && world.front().travel == 0 && solveBalance(model,dt,gravity,world,prior);
}
} // namespace af
