# Godot loaded-arm replay

This Windows x64 probe links the C++20 `af_runtime` static library into a native GDExtension. Each Godot `AFArm` object owns one `ArmSession` by value. GDScript supplies the tick and load on the main thread. Getters copy scalar measurements and never advance the solver. This probe exercises the chapter 47 fixture only.

## Set up an isolated toolchain

Use an x64 Visual Studio developer PowerShell with CMake 3.23+, Ninja and Python 3 on PATH. Run commands from the repository root. Put downloads in the ignored `build/godot-tools` directory.

1. Obtain the [Godot 4.4.1 Windows x64 editor](https://github.com/godotengine/godot/releases/download/4.4.1-stable/Godot_v4.4.1-stable_win64.exe.zip) and matching [export templates](https://github.com/godotengine/godot/releases/download/4.4.1-stable/Godot_v4.4.1-stable_export_templates.tpz). Compare `Get-FileHash -Algorithm SHA512` against the [published checksums](https://github.com/godotengine/godot/releases/download/4.4.1-stable/SHA512-SUMS.txt).
2. Extract both editor executables directly into `build/godot-tools/godot/`. Create an empty file named `_sc_` beside them to keep editor settings local. From the template ZIP archive extract `templates/windows_release_x86_64.exe` and `templates/windows_release_x86_64_console.exe` directly into `build/godot-tools/godot/editor_data/export_templates/4.4.1.stable/`.
3. Extract the [godot-cpp 4.4.1 source ZIP](https://codeload.github.com/godotengine/godot-cpp/zip/e4b7c25e721ce3435a029087e3917a30aa73f06b) into `build/godot-tools`, retaining its top-level directory. Its SHA-256 is `cf34a6171930417b6b5d4635bdc375eb8a3fa9d6d22517103937672d9b3c93dc`.

An existing matching editor and installed Windows template also work. Supply the path to its console executable with `-Godot` when invoking the verification script.

## Build and test

```powershell
$cpp = (Resolve-Path build/godot-tools/godot-cpp-e4b7c25e721ce3435a029087e3917a30aa73f06b).Path
cmake -G Ninja -S hosts/godot -B build/godot-ninja -DCMAKE_BUILD_TYPE=Release "-DGODOT_CPP=$cpp"
cmake --build build/godot-ninja --target af_godot --parallel 8
./hosts/godot/verify.ps1
```

CMake stages the scene under `build/godot-ninja/project`. Rebuild after editing the scene or extension. Verification imports the project, plays it headlessly, exports a Windows release, then runs the independent `release/ArmReplay.exe` with its PCK and DLL. Both runs must exit successfully and print `AF_REPLAY_OK ticks=72 rejected=288`. The exported game also checks its release feature flag.

The 240 Hz physics callback changes the applied force from 10 N to 15 N at tick 25 and to −10 N at tick 49. The script checks the initial wrist velocity, the changed shoulder shortfall and separation from the shelf. On every tick it rejects a duplicate, an old tick, a skipped tick and a non-finite load. The resulting measurements must equal those of an independent instance that receives one valid update per tick.

The p50 and p95 times cover the accepted GDScript-to-native call only. The microsecond timer can round short calls to zero. This short replay is a host integration check, with no frame-budget guarantee.
