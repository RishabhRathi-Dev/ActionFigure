#pragma once

#include <af/arm.hpp>
#include <optional>

namespace af {

// Single-writer session. Copying a session creates a detached checkpoint.
// Samples returned to a reader are values and outlive subsequent updates.
class ArmSession {
public:
    [[nodiscard]] ArmState state() const noexcept { return committed_; }

    // Tick numbering starts at 1. A rejected or out-of-order step changes
    // neither the committed tick nor any physical state.
    [[nodiscard]] std::optional<ArmState> advance(std::uint64_t tick,
                                                  const ArmInput& input = {}) noexcept;

private:
    ArmState committed_{};
};

} // namespace af
