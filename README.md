# ActionFigure

**Open [ActionFigure.html](ActionFigure.html) from your computer** in Chrome or Edge. The file includes the editor, the 3D renderer and the C++20 motion core compiled to WebAssembly. It runs offline and needs WebGL 2. If you are reading this on GitHub, download the file first.

## Make a take

1. Press **Space** to play the default human walk. Drag empty space to orbit, right-drag to pan, and scroll to zoom. **F** reframes the rig.
2. Choose a performance. Turn down **Intensity** for a plain carry. Adjust **Stride length**, **Step height** or **Speed**. Enable **Root motion** to advance by one stride per cycle.
3. Click or drag a bone. In **Pose**, set the angles for its incoming segment. Its pivot is the parent joint. The pelvis turns the whole figure. The first key applies to the entire loop. Scrub to another step and drag again to shape the motion. Cyan and amber timeline bars indicate planted feet. Edits can move a foot away from its planned contact.
4. **Save** downloads the current rig's editable `.af.json` take. **Open** restores it. Each rig keeps its own unsaved edits in memory while the page is open. Save each take you want to keep before closing.
5. **Export GLB** bakes a named skeletal hierarchy and any prop socket into a glTF 2.0 binary clip. The file contains 121 samples over one cycle. It carries joint motion, grip direction and prop length. The Studio mannequin and prop meshes stay in the viewport. Use the [Blender add-on](hosts/blender/README.md) to turn the clip into an editable armature and Action.

| Rig | Walk | Acting while walking | Attachment |
| --- | --- | --- | --- |
| Human | Biped | Sword slash | Right hand |
| Dinosaur | Biped | Stone lift | Right hand |
| Crocodile | Quadruped | Fish shake | Jaw |
| Cheetah | Quadruped | Fish snatch | Jaw |
| Giraffe | Quadruped | Grass pluck | Jaw |
| Elephant | Quadruped | Tree lift | Trunk tip |

Use **←** and **→** to step, **Home** for the beginning, **K** to key a selected bone, **Delete** to remove its current key, **Ctrl+Z** and **Ctrl+Y** for history, and **V** to focus the viewport. Use **?** for help.

The walks use authored trajectories and two-link inverse kinematics. Props follow their grip. The separate loaded-arm experiment evaluates forces and shelf contact for the geometry in [chapter 47](docs/physics-animation/47-arm-step.md). Whole-body balance, arbitrary mesh import and collision dynamics are outside this build.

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
```

- [CLI and AF1 worker](adapters/worker/README.md) sample the six procedural performances. The worker uses standard input and output. No background service is installed.
- [Blender 4.5](hosts/blender/README.md) supports GLB import, optional local worker generation and a 12-scene sample.
- [Godot 4.4.1](hosts/godot/README.md) includes a native extension and an exported Windows replay test for the arm.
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
```

The UI regression uses locally installed Chrome. Set `CHROME_CHANNEL=msedge` to use Edge. Native parity checks use the built CLI when available. Browser export checks use the Khronos glTF validator and a separate GLB reader. The standalone HTML embeds the Three.js license.

To prepare the Windows package, build the native tools, Studio and examples first. Then follow the [Blender packaging commands](hosts/blender/README.md) and run `python scripts/package-windows.py`. Generated archives and examples go under `out/` and stay out of source control.

See [PROGRESS.md](PROGRESS.md) for review findings and measured results. The [original design](docs/physics-animation/README.md) remains separate from the implementation record.
