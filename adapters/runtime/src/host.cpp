#include <af/host.h>
#include <af/runtime.hpp>

#include <new>
#include <type_traits>

static_assert(sizeof(af_input_v1) == 40 && std::is_trivially_copyable_v<af_input_v1>);
static_assert(sizeof(af_sample_v1) == 120 && std::is_trivially_copyable_v<af_sample_v1>);

struct af_arm_v1 {
    af::ArmSession session;
};

// The C boundary is the only transfer of ownership. No allocator or C++
// exception crosses it. C++ consumers use unique_ptr, managed ones SafeHandle.
af_arm_v1* af_create_v1() noexcept {
    return new (std::nothrow) af_arm_v1{};
}

void af_release_v1(af_arm_v1* arm) noexcept {
    delete arm;
}

int32_t af_advance_v1(af_arm_v1* arm, uint64_t tick, const af_input_v1* input) noexcept {
    if (!arm || !input || input->shelf > 1) return AF_INVALID_ARGUMENT;
    if (tick == 0 || tick - 1 != arm->session.state().tick) return AF_WRONG_TICK;
    const af::ArmInput command{input->downward_force, input->capacity, input->excitation,
                               input->friction, input->substeps, input->shelf == 1};
    return arm->session.advance(tick, command) ? AF_OK : AF_REJECTED;
}

int32_t af_read_v1(const af_arm_v1* arm, af_sample_v1* out) noexcept {
    if (!arm || !out) return AF_INVALID_ARGUMENT;
    const auto s = arm->session.state();
    uint32_t support{};
    switch (s.support) {
    case af::Support::absent: support = AF_ABSENT; break;
    case af::Support::separated: support = AF_SEPARATED; break;
    case af::Support::sticking: support = AF_STICKING; break;
    case af::Support::sliding: support = AF_SLIDING; break;
    default: return AF_REJECTED;
    }
    *out = {s.tick, support, 0,
            s.angleDelta.x, s.angleDelta.y, s.angleDelta.z,
            s.velocity.x, s.velocity.y, s.velocity.z,
            s.activation, s.fibre, s.tension,
            s.normalForce, s.tangentForce, s.markerError, s.shoulderShortfall};
    return AF_OK;
}
