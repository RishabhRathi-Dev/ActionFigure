#pragma once

#include <af/body.hpp>

namespace af {
inline constexpr std::size_t max_mocap_feet = 4;

// A stationary foot observed in world space. Weight ramps on the edges
// of support. Zero weight leaves the moving foot free.
struct FootAnchor {
    Vec3 pad{}, heading{};
    double weight{};
};

struct MocapSample {
    PointVectors points{}; // Z up, metres. The optional last point is the prop centre.
    // One anchor per foot in compiled skeleton order, including forepaws.
    std::array<FootAnchor, max_mocap_feet> feet{};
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
    [[nodiscard]] bool begin(Species, const Pose& stance, double load, double friction) noexcept;
    [[nodiscard]] const BodyModel& model() const noexcept { return model_; }
    [[nodiscard]] std::size_t footCount() const noexcept { return footCount_; }
    // Evaluate contact reach without consuming time, advancing the shot
    // or altering residual velocity. Failure leaves the output untouched.
    [[nodiscard]] bool guide(const MocapSample&, PointVectors& out) const noexcept;
    // The first frame initializes the state. Failure leaves both the state
    // and the caller's output untouched, including after a failed substep.
    [[nodiscard]] bool advance(const MocapSample&, double seconds, MocapResult&) noexcept;

private:
    BodyModel model_{};
    std::array<std::size_t, max_mocap_feet> pads_{};
    std::size_t footCount_{};
    PointVectors target_{}, positions_{}, residual_{};
    double friction_{};
    bool started_{};
};
} // namespace af
