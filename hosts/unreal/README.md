# Unreal Engine 5 runtime probe

This Win64 x64 plugin exercises the [loaded arm](../../docs/physics-animation/47-arm-step.md) through the [versioned C ABI](../../adapters/runtime/include/af/host.h). It consumes one recorded 1/240 s interval per [core ticker callback](https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/Core/FTSTicker). The first tick presses down by 10 N. The second reverses the load and releases the hand from the shelf. Each tick deliberately repeats its command and checks that the runtime rejects the duplicate and preserves the sample. Render timing does not set the physical interval.

## Stage and check locally

From the repository root, use PowerShell 7 with the x64 Visual Studio developer environment and CMake on PATH.

```powershell
cmake --preset native
cmake --build --preset native --target actionfigure_runtime
./hosts/unreal/stage.ps1 -Verify
```

Use `-RuntimeDir` to select a different folder containing the x64 Release DLL and import library. The script copies both files and the ABI header into the plugin's ignored `Source/ThirdParty` directory. The optional verification compiles the same replay helper against the staged binaries and checks 32 independent sessions.

## Check inside Unreal

1. Copy the entire staged `ActionFigureProbe` folder into the `Plugins` folder of a C++ Unreal project. Include the generated files. Enable `ActionFigureProbe` in the project's `.uproject` plugins array and build the Development Editor Win64 target. The [module rules](ActionFigureProbe/Source/ActionFigureProbe/ActionFigureProbe.Build.cs) declare the import library and [stage the DLL](https://dev.epicgames.com/documentation/en-us/unreal-engine/integrating-third-party-libraries-into-unreal-engine) beside the module binary.
2. Run `ActionFigure.Runtime.LoadReversal` from the [Automation tab](https://dev.epicgames.com/documentation/en-us/unreal-engine/run-automation-tests-in-unreal-engine) in the editor. A pass requires both contact states, duplicate rejection and a stable terminal state.
3. Package a Development Win64 build. Launch the game with `-ActionFigureProbe -log`. Look for `ActionFigure replay passed` after two callbacks. The module starts the replay only when the flag is present.

The standalone DLL replay has been tested on Windows x64. UnrealBuildTool compilation, the editor automation test and packaged execution remain unverified. The probe has no scene, skeletal mesh or engine physics integration.
