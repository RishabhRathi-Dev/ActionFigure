using System.IO;
using UnrealBuildTool;

public class ActionFigureProbe : ModuleRules
{
    public ActionFigureProbe(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PrivateDependencyModuleNames.Add("Core");

        string Root = Path.Combine(PluginDirectory, "Source", "ThirdParty", "ActionFigure");
        string Include = Path.Combine(Root, "include");
        string Import = Path.Combine(Root, "Win64", "actionfigure_runtime.lib");
        string Dll = Path.Combine(Root, "Win64", "actionfigure_runtime.dll");
        if (!File.Exists(Path.Combine(Include, "af", "host.h")) ||
            !File.Exists(Import) || !File.Exists(Dll))
        {
            throw new BuildException("Stage the ActionFigure runtime with hosts/unreal/stage.ps1 before copying the plugin.");
        }
        PrivateIncludePaths.Add(Include);
        PublicAdditionalLibraries.Add(Import);
        RuntimeDependencies.Add("$(BinaryOutputDir)/actionfigure_runtime.dll", Dll);
    }
}
