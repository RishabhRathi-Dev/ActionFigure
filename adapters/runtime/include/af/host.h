#ifndef AF_HOST_H
#define AF_HOST_H

#include <stdint.h>

#ifdef _WIN32
#ifdef AF_RUNTIME_EXPORTS
#define AF_API __declspec(dllexport)
#else
#define AF_API __declspec(dllimport)
#endif
#define AF_CALL __cdecl
#else
#define AF_API __attribute__((visibility("default")))
#define AF_CALL
#endif

#ifdef __cplusplus
#define AF_NOEXCEPT noexcept
extern "C" {
#else
#define AF_NOEXCEPT
#endif

// Version 1 uses the chapter 47 loaded arm, SI units and a 240 Hz clock.
typedef struct af_arm_v1 af_arm_v1;

enum {
    AF_OK = 0,
    AF_INVALID_ARGUMENT = 1,
    AF_WRONG_TICK = 2,
    AF_REJECTED = 3
};

enum {
    AF_ABSENT = 0,
    AF_SEPARATED = 1,
    AF_STICKING = 2,
    AF_SLIDING = 3
};

typedef struct af_input_v1 {
    double downward_force, capacity, excitation, friction;
    uint32_t substeps;
    uint32_t shelf; // 0 or 1
} af_input_v1;

typedef struct af_sample_v1 {
    uint64_t tick;
    uint32_t support, reserved;
    double shoulder_delta, elbow_delta, wrist_delta;
    double shoulder_rate, elbow_rate, wrist_rate;
    double activation, fibre, tension;
    double normal_force, tangent_force, marker_error, shoulder_shortfall;
} af_sample_v1;

// The library owns allocation and destruction. A successful create returns
// one exclusive handle. Serialize access and release exactly once before
// unloading the library. The library never retains the caller's buffers.
AF_API af_arm_v1* AF_CALL af_create_v1(void) AF_NOEXCEPT;
AF_API void AF_CALL af_release_v1(af_arm_v1* arm) AF_NOEXCEPT;

// Advance once per simulation tick, starting at 1. Errors preserve the
// previous sample. Any number of render callbacks may read the same tick.
AF_API int32_t AF_CALL af_advance_v1(af_arm_v1* arm, uint64_t tick,
                                     const af_input_v1* input) AF_NOEXCEPT;
AF_API int32_t AF_CALL af_read_v1(const af_arm_v1* arm, af_sample_v1* out) AF_NOEXCEPT;

#ifdef __cplusplus
}
#endif
#undef AF_NOEXCEPT
#undef AF_CALL
#undef AF_API
#endif
