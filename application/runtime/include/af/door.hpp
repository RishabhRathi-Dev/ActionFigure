#pragma once

#include <af/math.hpp>
#include <optional>

namespace af {

// Chapter 31 diagnostic references. Times are physical seconds from frame
// zero, independently of the display rate. No dynamic tracking is assumed.
enum class ReachTiming { even, early };

struct ReachFixture {
    double duration{1};
    double payload{1};       // kg at the grip
    ReachTiming timing{ReachTiming::even};
    double capacityTime{1.2};
    double retained{.9};     // fraction of the positive shoulder cable capacity
};

struct ReachSample {
    Vec3 grip{};             // world metres, X forward, Z up
    Vec3 velocity{};         // grip m/s
    Vec3 elbow{};
    Vec3 torque{};           // shoulder, elbow, wrist in N m
    double shoulderLimit{};
    double shoulderShortfall{};
};

// The arm holds at B after arrival. Each sample includes the payload once.
[[nodiscard]] std::optional<ReachSample> loadedReach(double seconds,
                                                     const ReachFixture& fixture = {}) noexcept;

enum class KeySide { before, after };

struct DoorFixture {
    std::optional<double> capacityTime{1.4}; // omit the key to keep full capacity
    double retained{.5};
    double handLever{.20};    // perpendicular arm of the first hand force, m
    double request{30};       // N at full press
    double secondLimit{10};   // N, zero for a single hand
};

struct DoorState {
    double seconds{};
    unsigned capacityEvents{};
    double retained{1};
    double firstBound{};      // N
    double requested{};
    double first{};
    double second{};
    double requestedImpulse{}; // signed handle contributions in N s
    double firstImpulse{};
    double secondImpulse{};
    [[nodiscard]] double handleForce() const noexcept { return first + second; }
    [[nodiscard]] double handleImpulse() const noexcept { return firstImpulse + secondImpulse; }
};

// Latched, quasi-static allocation. A value copy includes the schedule,
// integrals and event cursor. Restore an earlier copy to seek backwards.
class DoorSession {
public:
    explicit DoorSession(DoorFixture fixture = {}) noexcept;
    [[nodiscard]] DoorState state() const noexcept { return state_; }
    [[nodiscard]] std::optional<DoorState> advance(double seconds, KeySide side = KeySide::after) noexcept;

private:
    DoorFixture fixture_;
    DoorState state_;
};

struct DoorHinge {
    double radius{.8};       // perpendicular lever, m
    double inertia{6};       // kg m^2
    double opposition{6};    // prescribed opposing moment, N m
};

// Instantaneous angular acceleration (rad/s^2) just after latch removal.
[[nodiscard]] std::optional<double> openingAcceleration(double handleForce,
                                                        const DoorHinge& hinge = {}) noexcept;
} // namespace af
