#include <af/runtime.hpp>
#include <af/simulation.hpp>

namespace af {

std::optional<ArmState> ArmSession::advance(std::uint64_t tick, const ArmInput& input) noexcept {
    if (tick == 0 || tick - 1 != committed_.tick) return std::nullopt;
    const auto trial = trialArm(committed_, input);
    if (trial) committed_ = *trial;
    return trial;
}

} // namespace af
