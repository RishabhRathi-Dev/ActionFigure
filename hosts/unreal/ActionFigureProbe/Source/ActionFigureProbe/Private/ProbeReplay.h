#pragma once

#include <af/host.h>
#include <cmath>
#include <cstring>
#include <memory>

// Shared by the Unreal ticker, automation test and standalone DLL smoke test.
// Each callback consumes one recorded tick, independent of display delta.
namespace ActionFigureProbe
{
enum class EStatus { Running, Passed, Failed };

class FReplay final
{
public:
    EStatus Step() noexcept
    {
        if (Status != EStatus::Running) return Status;
        const af_input_v1 Input{NextTick == 1 ? 10.0 : -10.0, 270, 1, 0.30, 1, 1};
        af_sample_v1 Published{}, Repeated{};
        static_assert(sizeof(Published) == 120, "Unexpected v1 ABI layout");
        if (!Arm || af_advance_v1(Arm.get(), NextTick, &Input) != AF_OK ||
            af_read_v1(Arm.get(), &Published) != AF_OK || Published.tick != NextTick ||
            af_advance_v1(Arm.get(), NextTick, &Input) != AF_WRONG_TICK ||
            af_read_v1(Arm.get(), &Repeated) != AF_OK ||
            std::memcmp(&Published, &Repeated, sizeof(Published)) != 0)
        {
            Status = EStatus::Failed;
        }
        else if (NextTick == 1)
        {
            if (Published.support == AF_STICKING && Published.normal_force > 0 &&
                std::abs(Published.wrist_rate - 0.0452994553) < 1e-8)
            {
                ++NextTick;
            }
            else
            {
                Status = EStatus::Failed;
            }
        }
        else
        {
            const bool Released = Published.support == AF_SEPARATED &&
                                  Published.normal_force == 0 && Published.tangent_force == 0;
            Status = Released ? EStatus::Passed : EStatus::Failed;
        }
        return Status;
    }

private:
    std::unique_ptr<af_arm_v1, decltype(&af_release_v1)> Arm{af_create_v1(), af_release_v1};
    uint64_t NextTick{1};
    EStatus Status{EStatus::Running};
};
}
