#include "Modules/ModuleManager.h"
#include "Containers/Ticker.h"
#include "Logging/LogMacros.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ProbeReplay.h"
#include <optional>

DEFINE_LOG_CATEGORY_STATIC(LogActionFigureProbe, Log, All);

class FActionFigureProbeModule final : public IModuleInterface
{
public:
    void StartupModule() override
    {
        if (!FParse::Param(FCommandLine::Get(), TEXT("ActionFigureProbe"))) return;
        Replay.emplace();
        TickHandle = FTSTicker::GetCoreTicker().AddTicker(
            FTickerDelegate::CreateRaw(this, &FActionFigureProbeModule::OnTick), 0.0f);
    }

    void ShutdownModule() override
    {
        if (TickHandle.IsValid()) FTSTicker::RemoveTicker(TickHandle);
        Replay.reset();
    }

private:
    bool OnTick(float)
    {
        const auto Status = Replay->Step();
        if (Status == ActionFigureProbe::EStatus::Running) return true;
        if (Status == ActionFigureProbe::EStatus::Passed)
        {
            UE_LOG(LogActionFigureProbe, Display, TEXT("ActionFigure replay passed"));
        }
        else
        {
            UE_LOG(LogActionFigureProbe, Error, TEXT("ActionFigure replay failed"));
        }
        Replay.reset();
        return false;
    }

    FTSTicker::FDelegateHandle TickHandle;
    std::optional<ActionFigureProbe::FReplay> Replay;
};

IMPLEMENT_MODULE(FActionFigureProbeModule, ActionFigureProbe)
