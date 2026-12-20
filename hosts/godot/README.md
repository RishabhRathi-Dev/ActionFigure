# Godot integration checks

## Offline skeletal playback

This separate Windows x64 check loads the human turning leap with root travel and a sword. It uses the stock Godot 4.4.1 editor and Windows export template from steps 1–2 below. The scene has no GDExtension or solver dependency.

From the repository root, build the native CLI and [Studio](../../README.md#rebuild-studio) with their usual prerequisites. Then generate the physics clips and run the probe.

```powershell
cmake --preset native
cmake --build --preset native --target actionfigure-physics
npm run build
node scripts/physics-examples.mjs
./hosts/godot/verify-playback.ps1
```

The script stages an isolated project under `build/godot-playback`. It pairs the WebAssembly export `out/PhysicsExamples/human-leap-prop.glb` with fresh CSV from `actionfigure-physics.exe human leap --prop`. Both files are embedded as raw data in the Windows PCK. Each run uses `GLTFDocument` at runtime and drives an `AnimationPlayer` manually on the 120 source intervals. This preserves the forward root translation in the scene. It compares the final world positions of 24 hierarchy nodes and the sword centre at all 121 sample times, including the endpoints. The conversion from native metres to Godot metres is `(x, z, -y)`. The sword extends along local positive Y from the right hand.

The probe requires forward pelvis travel above 0.1 m and simultaneous foot clearance above 0.03 m. The per-sample limits are 0.1 mm for the pelvis, right hand and sword centre and 1 mm for the other joints. These limits apply to this fixture. A tighter 0.1 mm whole-body check failed at the lower legs. Both the headless project and the exported `release/MotionCheck.exe` produced the same results on Godot 4.4.1 stable Windows x64.

| Measurement over 121 samples | Measured value |
| --- | ---: |
| Forward pelvis travel | 0.624566 m |
| Peak clearance of the lower foot | 0.285276 m |
| Maximum pelvis deviation | 0.000154 mm |
| Maximum right-hand deviation | 0.000845 mm |
| Maximum sword centre deviation | 0.000829 mm |
| Maximum point deviation | 0.604147 mm |
| RMS over 3,025 point samples | 0.062001 mm |

Both runs must exit successfully and print `AF_PLAYBACK_OK samples=121 points=25`. Look in `build/godot-playback/release/{project,packaged}.log` for the measurements in metres. To exercise the mismatch guard, rerun with `-Clip out/PhysicsExamples/human-jump-prop.glb -Build build/godot-mismatch`. The standing jump failed the pelvis comparison at sample 34. Separate checks also rejected a truncated CSV and a 20 mm right-hand shift at sample 60.

The tested asset is a hierarchy of animated `Node3D` transforms. Mesh skinning, root extraction into a character controller, blending, inter-sample accuracy and live full-body control remain outside this probe.

## Native loaded-arm replay

This Windows x64 probe links the C++20 `af_runtime` static library into a native GDExtension. Each Godot `AFArm` object owns one `ArmSession` by value. GDScript supplies the tick and load on the main thread. Getters copy scalar measurements and never advance the solver. This probe exercises the chapter 47 fixture only.

### Set up an isolated toolchain

Use an x64 Visual Studio developer PowerShell with CMake 3.23+, Ninja and Python 3 on PATH. Run commands from the repository root. Put downloads in the ignored `build/godot-tools` directory.

1. Obtain the [Godot 4.4.1 Windows x64 editor](https://github.com/godotengine/godot/releases/download/4.4.1-stable/Godot_v4.4.1-stable_win64.exe.zip) and matching [export templates](https://github.com/godotengine/godot/releases/download/4.4.1-stable/Godot_v4.4.1-stable_export_templates.tpz). Compare `Get-FileHash -Algorithm SHA512` against the [published checksums](https://github.com/godotengine/godot/releases/download/4.4.1-stable/SHA512-SUMS.txt).
2. Extract both editor executables directly into `build/godot-tools/godot/`. Create an empty file named `_sc_` beside them to keep editor settings local. From the template ZIP archive extract `templates/windows_release_x86_64.exe` and `templates/windows_release_x86_64_console.exe` directly into `build/godot-tools/godot/editor_data/export_templates/4.4.1.stable/`.
3. Extract the [godot-cpp 4.4.1 source ZIP](https://codeload.github.com/godotengine/godot-cpp/zip/e4b7c25e721ce3435a029087e3917a30aa73f06b) into `build/godot-tools`, retaining its top-level directory. Its SHA-256 is `cf34a6171930417b6b5d4635bdc375eb8a3fa9d6d22517103937672d9b3c93dc`.

An existing matching editor and installed Windows template also work. Supply the path to its console executable with `-Godot` when invoking the verification script.

### Build and test the arm

```powershell
$cpp = (Resolve-Path build/godot-tools/godot-cpp-e4b7c25e721ce3435a029087e3917a30aa73f06b).Path
cmake -G Ninja -S hosts/godot -B build/godot-ninja -DCMAKE_BUILD_TYPE=Release "-DGODOT_CPP=$cpp"
cmake --build build/godot-ninja --target af_godot --parallel 8
./hosts/godot/verify.ps1
```

CMake stages the scene under `build/godot-ninja/project`. Rebuild after editing the scene or extension. Verification imports the project, plays it headlessly, exports a Windows release, then runs the independent `release/ArmReplay.exe` with its PCK and DLL. Both runs must exit successfully and print `AF_REPLAY_OK ticks=72 rejected=288`. The exported game also checks its release feature flag.

The 240 Hz physics callback changes the applied force from 10 N to 15 N at tick 25 and to −10 N at tick 49. The script checks the initial wrist velocity, the changed shoulder shortfall and separation from the shelf. On every tick it rejects a duplicate, an old tick, a skipped tick and a non-finite load. The resulting measurements must equal those of an independent instance that receives one valid update per tick.

The p50 and p95 times cover the accepted GDScript-to-native call only. The microsecond timer can round short calls to zero. This short replay is a host integration check, with no frame-budget guarantee.
