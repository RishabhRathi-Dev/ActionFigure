#include "ActionFigureProbe/Source/ActionFigureProbe/Private/ProbeReplay.h"

int main()
{
    using namespace ActionFigureProbe;
    for (int i = 0; i < 32; ++i) {
        FReplay replay;
        if (replay.Step() != EStatus::Running || replay.Step() != EStatus::Passed ||
            replay.Step() != EStatus::Passed) return 1;
    }
    return 0;
}
