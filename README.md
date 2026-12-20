# ActionFigure

**Windows** — In the extracted package, open **ActionFigure Lab.exe**. From a local Release build open `build/native/Release/actionfigure-lab.exe`. The native [Physics Lab](apps/desktop/README.md) starts with the human skeleton. Press **Space** to play, **P** to add a sword, then choose **Leap**. Compare the target against the physical response, change the load or kick, and scrub the contact graph.

**Browser** — Open [ActionFigure.html](ActionFigure.html) directly in Chrome or Edge. Download the file first if you are reading this on GitHub. Studio provides editable pose keys, physics playback and GLB export. It needs WebGL 2 and runs offline. The two interfaces use the same C++20 simulation and trial adapter. The browser runs the compiled WebAssembly in a separate worker. JavaScript provides the controls and 3D display.

## Make a take

1. Press **Space** to play the default human walk. Drag empty space to orbit, right-drag to pan, and scroll to zoom. **F** reframes the rig.
2. Choose a performance. Turn down **Intensity** for a plain carry. Adjust **Stride length**, **Step height** or **Speed**. Enable **Root motion** to advance by one stride per cycle.
3. Click or drag a bone. In **Pose**, set the angles for its incoming segment. Its pivot is the parent joint. The pelvis turns the whole figure. The first key applies to the entire loop. Scrub to another step and drag again to shape the motion. Cyan and amber timeline bars indicate planted feet. Edits can move a foot away from its planned contact.
4. **Save** downloads the current rig's editable `.af.json` take. **Open** restores it. Each rig keeps its own unsaved edits in memory while the page is open. Save each take you want to keep before closing.
5. **Export GLB** bakes a named skeletal hierarchy and any prop socket into a glTF 2.0 binary clip. The file contains 121 samples over the selected motion. It carries joint motion, grip direction and prop length. The Studio mannequin and prop meshes stay in the viewport. Use the [Blender add-on](hosts/blender/README.md) to turn the clip into an editable armature and Action.

| Rig | Walk | Acting while walking | Attachment |
| --- | --- | --- | --- |
| Human | Biped | Sword slash | Right hand |
| Dinosaur | Biped | Stone lift | Right hand |
| Crocodile | Quadruped | Fish shake | Jaw |
| Cheetah | Quadruped | Fish snatch | Jaw |
| Giraffe | Quadruped | Grass pluck | Jaw |
| Elephant | Quadruped | Tree lift | Trunk tip |

Use **←** and **→** to step, **Home** for the beginning, **K** to key a selected bone, **Delete** to remove its current key, **Ctrl+Z** and **Ctrl+Y** for history, and **V** to focus the viewport. Use **?** for help.

## Run a full-body trial

1. Choose a rig and a prop or plain walk. In **Motion**, set stride, lift and intensity. Intensity zero gives a carry. In Studio, enable **Root motion** to see forward travel and include it in the exported clip.
2. Open **Physics**. Choose **Walk**, **Jump** or **Turning leap**. The jumps are one-shot actions with a crouch, push-off, tucked flight and landing. They use the selected prop posture, require 1× speed and do not accept walk pose keys. Use **Motion** or **Pose** to return to the editable walk.
3. Drag a slider and press **Run trial**. Set the floor friction, drive strength, prop mass multiplier or a lateral impulse. The kick in m/s multiplies the total mass to give the impulse in N·s. The guide supplies a measured external stabilizing torque during support. Turn it off to test how the character responds without it.
4. Scrub to see actual loaded feet, tracking error, guide effort, floor load and slip. **Save** preserves the editable take and trial settings. **Open** re-simulates a saved trial. **Export GLB** writes the displayed result. The native Lab exports world-space point data as CSV.
5. Try **Mechanics lab** in Studio for the two-palm catch, latched door, loaded arm, strap and wind experiments. Select a parameter, click a chart to compare channels at one instant, then export the trace.

The authored walk uses two-link inverse kinematics. The simulator advances a point mass at every joint with fixed-length links, a payload at the prop midpoint and frictional contact against a level floor. Each new attempt keeps a fixed rate of at least 240 Hz. A failed numerical trial may restart at a finer rate up to 2,000 Hz. Rejected results are never exported. The exported 121 samples can miss force peaks between frames. Disable looping to inspect the end of a nonperiodic action.

These are animation fixtures. Masses and jump heights are illustrative. The model has no anatomical muscle calibration, volumetric self-collision, terrain or arbitrary mesh import. Unassisted rigs can fall. Setting motor strength to zero can cause a rejected collapse. A guide force is visible in the readout and separate from the floor reaction. An assisted trajectory does not establish an animal's real jumping ability.

## Native tools

Use a C++20 compiler and CMake 3.23 or later. On Windows use a Visual Studio x64 developer shell with the C++ AddressSanitizer component. Start in the repository root.

```powershell
cmake --preset native
cmake --build --preset native
ctest --preset native
cmake --preset asan
cmake --build --preset asan
ctest --preset asan
```

With a Visual Studio generator the executables are in `build/native/Release`. With a single-configuration generator the default location is `build/native`.

```powershell
./build/native/Release/actionfigure.exe human act --frames 120 --travel > sword.csv
./build/native/Release/actionfigure-arm.exe --friction 0.08 --substeps 2
./build/native/Release/actionfigure-physics.exe human leap --prop > leap.csv
./build/native/Release/actionfigure-physics.exe elephant walk --prop --load 2 > tree.csv
./build/native/Release/actionfigure-physics.exe --matrix > matrix.csv
./build/native/Release/actionfigure-scenarios.exe door 50 > door.csv
./build/native/Release/actionfigure-catch.exe --left-gap 0.003 > catch.csv
./build/native/Release/actionfigure-audit.exe 2400 > timing.csv
```

- [Two-hand catch](apps/catch/README.md) reports impulse events and subsequent support separately. [Sustained audit](apps/audit/README.md) measures time per tick and energy accounting for six walking characters, alone and together.
- [CLI and AF1 worker](adapters/worker/README.md) sample the six procedural performances. The worker uses standard input and output. No background service is installed.
- [Blender 4.5](hosts/blender/README.md) supports GLB import, native physical trials, local authored takes and a 12-scene sample. Each import creates an independent armature and Action.
- [Godot 4.4.1](hosts/godot/README.md) includes the arm probe, sampled sword-leap playback and a live Windows comparison using a native extension. Press **Space** in LiveBody to kick the human and **R** to reset.
- [Unreal Engine 5](hosts/unreal/README.md) includes a Win64 runtime probe. Its standalone DLL helper passed. In-engine verification requires an Unreal SDK.
- [C runtime boundary](adapters/runtime/include/af/host.h) exposes exclusive session handles, a fixed tick and copied results. Configure separate build trees with `-DAF_BUILD_AUTHORING=OFF` or `-DAF_BUILD_RUNTIME=OFF` to isolate the two branches.

## Rebuild Studio

Use Node 24, npm and [WASI SDK 27](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-27). Set `WASI_SDK_PATH` to the unpacked SDK directory. The Windows default is `build/tools/wasi-sdk-27.0-x86_64-windows`. A rebuild replaces the generated HTML. Make source changes in `apps/studio`, `adapters/studio` and the native libraries.

```powershell
npm ci --ignore-scripts
npm run build
npm run check
npm test
npm run test:ui
node scripts/examples.mjs out/Examples
npm run physics:examples
```

The UI regression uses locally installed Chrome. Set `CHROME_CHANNEL=msedge` to use Edge. Native parity checks use the built CLI when available. Browser export checks use the Khronos glTF validator and a separate GLB reader. The standalone HTML embeds the Three.js license.

To prepare the Windows package, build the native tools, Studio and examples first. Then follow the [Blender packaging commands](hosts/blender/README.md) and run `python scripts/package-windows.py`. Generated archives and examples go under `out/` and stay out of source control. The Windows package includes the native Lab, Studio, seven command-line tools, Blender files, 12 authored GLBs and 36 physical GLBs. Godot probes build separately.

See [PROGRESS.md](PROGRESS.md) for review findings and measured results. The [original design](docs/physics-animation/README.md) remains separate from the implementation record.
