#include "ProbeReplay.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FActionFigureReplayTest, "ActionFigure.Runtime.LoadReversal",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FActionFigureReplayTest::RunTest(const FString&)
{
    ActionFigureProbe::FReplay Replay;
    if (Replay.Step() != ActionFigureProbe::EStatus::Running)
    {
        AddError(TEXT("Support or duplicate rejection failed"));
        return false;
    }
    if (Replay.Step() != ActionFigureProbe::EStatus::Passed ||
        Replay.Step() != ActionFigureProbe::EStatus::Passed)
    {
        AddError(TEXT("Load reversal or terminal replay failed"));
        return false;
    }
    return true;
}
#endif
