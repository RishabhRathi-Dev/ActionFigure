#pragma once

#include <array>
#include <cstdint>
#include <optional>

namespace af {
// Chapter 27 two-body experiment. One signed axis. Particle zero is the
// approaching tool. Particle one is the receiving hand. Units are SI.
using Pair = std::array<double, 2>;
enum class Owner : std::uint8_t { core, host };
enum class GripEvent : std::uint8_t { keep, capture, release };

struct PairModel {
    Pair mass{2, 6};
    double dt{1.0 / 240};
    double spring{}; // optional bilateral spring at zero relative offset
};

struct PairState {
    std::uint64_t tick{};
    std::uint64_t changes{};
    Owner owner{};
    bool locked{};
    Pair x{}, v{1, 0};
};

struct Exchange {
    std::uint64_t tick{};
    Owner nextOwner{};
    GripEvent event{};
    Pair push{}; // external impulses applied at interval start
};

struct Receipt {
    PairState end{};
    double reaction{}; // signed impulse into the hand from tool
    double externalWork{}, captureLoss{};
};

// Use one instance per interaction and serialize calls. A change of owner
// is part of accepting the previous owner's final interval. Reconciliation
// never applies a second impact. Instances are value-owned checkpoints.
class ExchangeSession {
public:
    bool begin(const PairModel& model, PairState initial = {}) noexcept;
    [[nodiscard]] bool advance(const Exchange& input) noexcept;
    [[nodiscard]] bool acceptHost(const Exchange& input, const Receipt& observed) noexcept;
    [[nodiscard]] const Receipt& last() const noexcept { return last_; }

private:
    [[nodiscard]] std::optional<Receipt> solve(const Exchange& input) const noexcept;
    PairModel model_{};
    Receipt last_{};
    bool ready_{};
};
} // namespace af
