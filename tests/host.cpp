#include <af/host.h>

#include <cmath>
#include <cstring>
#include <iostream>
#include <limits>
#include <memory>
#include <stdexcept>

namespace {
using Handle = std::unique_ptr<af_arm_v1, decltype(&af_release_v1)>;

void check(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

af_sample_v1 readSample(const Handle& arm) {
    af_sample_v1 out{};
    check(af_read_v1(arm.get(), &out) == AF_OK, "read failed");
    return out;
}

void sameSample(const af_sample_v1& a, const af_sample_v1& b) {
    // The v1 layout has exactly 120 bytes of fields and no padding.
    static_assert(sizeof(af_sample_v1) == 120);
    check(std::memcmp(&a, &b, sizeof(a)) == 0, "different sample on read or replay");
}

af_sample_v1 replay(const Handle& arm, int renderPasses) {
    af_input_v1 input{10, 270, 1, 0.30, 1, 1};
    check(af_advance_v1(arm.get(), 1, &input) == AF_OK, "first tick failed");
    const auto first = readSample(arm);
    check(first.tick == 1 && first.support == AF_STICKING &&
          std::abs(first.wrist_rate - 0.0452994553) < 1e-9, "invalid supported trial");
    for (int i = 0; i < renderPasses; ++i) sameSample(first, readSample(arm));

    input.downward_force = -10;
    check(af_advance_v1(arm.get(), 1, &input) == AF_WRONG_TICK, "double integration");
    check(af_advance_v1(arm.get(), 3, &input) == AF_WRONG_TICK, "skipped a tick");
    input.friction = std::numeric_limits<double>::quiet_NaN();
    check(af_advance_v1(arm.get(), 2, &input) == AF_REJECTED, "bad input accepted");
    sameSample(first, readSample(arm));

    input.friction = 0.30;
    check(af_advance_v1(arm.get(), 2, &input) == AF_OK, "retry failed");
    const auto second = readSample(arm);
    check(second.tick == 2 && second.support == AF_SEPARATED && second.normal_force == 0 &&
          second.tangent_force == 0, "load reversal failed");
    return second;
}
} // namespace

int main() try {
    Handle live{af_create_v1(), af_release_v1};
    Handle copy{af_create_v1(), af_release_v1};
    check(live && copy, "session creation failed");
    check(af_read_v1(live.get(), nullptr) == AF_INVALID_ARGUMENT, "null read accepted");
    check(af_advance_v1(live.get(), 1, nullptr) == AF_INVALID_ARGUMENT, "null input accepted");
    af_input_v1 badFlag{10, 270, 1, 0.30, 1, 2};
    check(af_advance_v1(live.get(), 1, &badFlag) == AF_INVALID_ARGUMENT, "bad shelf accepted");
    auto saved = replay(live, 7);
    check(readSample(copy).tick == 0, "state shared between sessions");
    live.reset();
    check(af_read_v1(nullptr, &saved) == AF_INVALID_ARGUMENT, "null handle accepted");
    sameSample(saved, replay(copy, 0));
    return 0;
} catch (const std::exception& error) {
    std::cerr << "Native host probe failed: " << error.what() << '\n';
    return 1;
}
