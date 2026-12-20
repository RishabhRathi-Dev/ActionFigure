#pragma once

#include <array>
#include <cstddef>
#include <optional>

namespace af {

using PalmPair = std::array<double, 2>;

// Chapter 43.3. Planar normal contact near the horizontal receiving pose.
// Upward and counterclockwise are positive. The signed moment arms remain
// fixed, so gap[i] = height + arm[i] * angle - palmHeight[i].
struct CatchModel {
    double mass{3};       // kg
    double length{1.2};   // m
    PalmPair arm{-.30, .45};
    PalmPair palmMobility{}; // inverse effective mass (1/kg), zero for a fixed slider
    double baseMobility{};   // common vertical torso response in 1/kg
    double gravity{9.81};    // bar only, hands are gravity compensated
};

struct CatchState {
    double time{};
    double height{};
    double angle{};
    double speed{-2};
    double spin{};
    PalmPair palmHeight{};
    PalmPair palmSpeed{}; // world velocity, including any common base motion
};

struct CatchInterval {
    CatchState start{};    // immediately after the impulse
    double duration{};     // s until next event or end of trial
    PalmPair impact{};     // upward impulse on the bar, N s
    PalmPair support{};    // continuous upward force on the bar, N
};

struct CatchTrial {
    CatchState end{};
    // Yielding hands can alternate brief impacts before settling together.
    std::array<CatchInterval, 64> intervals{};
    std::size_t count{};
    PalmPair impactImpulse{};
    PalmPair supportImpulse{};
    double gravityImpulse{}; // signed, N s
    double angularImpulse{}; // about bar centre, N m s
};

// The candidate owns its event history. Commit trial.end only on success.
// Reject overlap, invalid input, event overflow or |angle| beyond .05 rad.
// A contact exactly at the endpoint is resolved before the trial returns.
[[nodiscard]] std::optional<CatchTrial> trialCatch(CatchState state, const CatchModel& model,
                                                 double seconds) noexcept;

} // namespace af
