#pragma once

#include <af/body.hpp>

namespace af {
// A stationary foot observed in world space. Weight ramps on the edges
// of support. Zero weight leaves the moving foot free.
struct FootAnchor {
    Vec3 pad{}, heading{};
    double weight{};
};

struct MocapSample {
    PointVectors points{}; // Z up, metres. The optional last point is the prop centre.
    std::array<FootAnchor, 2> feet{};
};

struct MocapResult {
    PointVectors points{};
    double normalImpulse{}; // N s over this sample interval
    double maxCorrection{}; // metres
    unsigned ticks{};
};

// One session per continuous shot. The measured trajectory provides an
// external guide. The contact solve is shared with full-body simulation.
// Do not carry a contact impulse or a previous target through a cut.
class MocapCorrector {
public:
    [[nodiscard]] bool begin(const Pose& human, double load, double friction) noexcept;
    // The first frame initializes the state. Failure leaves both the state
    // and the caller's output untouched, including after a failed substep.
    [[nodiscard]] bool advance(const MocapSample&, double seconds, MocapResult&) noexcept;

private:
    BodyModel model_{};
    PointVectors target_{}, positions_{}, residual_{};
    double friction_{};
    bool started_{};
};
} // namespace af
