# ActionFigure for Godot

In the extracted Windows package, open `Godot/LiveBody.exe`. In a source build, use `build/godot-player/live-release/LiveBody.exe`. Press **F1** for the local guide. **Choose an editor** explains video transfer, and **Baked playback** covers the viewer.

## Bring video into Godot

For a travelling take on any stock or custom skeleton, check **Correct with physics** in Studio and use **Show original** to compare each foot plant against the reconstructed pose. For optional direction tracking enable the prop in Studio, choose **Track weapon from video**, set the search size and check the swing. For a fast swing, use 30 Hz and compare the right hand with the video on each side of an overlap. Orbit to inspect depth and check planted paws during a turn. Shift-click a visible tip in the capture editor to correct a reversed direction. Replay and export each take. Godot plays the baked result with those corrections already applied.

When you play a **Video motion** clip in this viewer, it also checks for toes and prop tips dipping through the floor between keys. It can bend the knee to lift a sole vertically or rotate the prop about its socket. Stepping to a saved key always shows the original export. Other GLB players use their own interpolation.

**Try the example first.** Choose **Project → Open baked GLB…** and select [Jump.glb](../../fixtures/video/Jump.glb). Press **Space** to pause. Step through takeoff and landing with **←** and **→**. Press **End** to inspect the raised hand in the last pose. Choose **Replay** to start again or **Esc** to return to the live rig.

| Goal | In Studio | In Godot |
| --- | --- | --- |
| Edit a repeating walk and test live physics | In **Video to rig**, switch to **Walk cycle**, trim one stride, then choose **Editable walk keys → Track movement → Test physics → Apply & play**. Save the physical `.af.json` project. | Choose **Project → Open project**. Try **Compare**, switch the prop with **P** or adjust keys with **K**. |
| Follow a human performance, including steps and turns | Choose any stock or custom rig, then a tracking method and **Track movement**. Use upper body for cropped footage or side and front markers for a single bone or prop. Split at cuts as needed. Compare **Play video motion** with the source, then **Export motion GLB**. | Choose **Project → Open baked GLB…**. The viewer follows the exported timing and holds the final pose. |
| Inspect a stationary physics recording | Track and check jumps. Choose **Playback → In-place physics test → Test in place → Play in-place test**. Choose **Export GLB**. | Use the same baked GLB viewer. |

To create a recording, open [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) or the offline `ActionFigure.html` in desktop Chrome or Edge, choose a rig and prop, then choose **Video to rig → Choose video**. Start with [Jump.webm](../../fixtures/video/Jump.webm) or your own footage. Choose **Track movement**. Check the detected jump marks, scrub to any missed high point and use **Mark apex here**. Leave room for takeoff and landing. The recording uses an in-place stance with vertical jumps. If a fast gesture is missing, shorten the range for a higher sampling rate. **Use full video** restores the full range for clips up to 24 hours.

**Save video motion** saves a travelling performance for Studio as `.afvideo`. **Save in-place test** keeps a separate `.afmotion.json` for replay in Studio or Windows Lab. Keep the source footage to revise tracking or jump marks. To change a recorded landing, solve again in Studio and export a new GLB. Use **Save take** for live Godot events such as manual pushes or prop releases.

## Export a baked GLB from Muscle Studio

Apply the current edits and choose **Project → Export baked GLB…**. Choose a local `.glb` file. The editor passes a validated project to the same C++ solver and glTF writer as the batch tool. It writes the file only after a successful bake. The solver retains the muscle profile, drive, walk timing and scheduled project impulse. Uncheck **Export root motion** for an in-place clip that preserves physical drift.

The offline solver samples every action at 120 intervals per stride or flight. It excludes the extra live landing hold. The editor pauses at the current tick without seeking either live body. **Save take** retains manually timed impulses and a prop release. To bake a project with those events removed, clear the manual impulses and switch off Drop at apex first.

Both release and project checks require `AF_GLB_EXPORT_OK variants=12 clips=60`. They export and re-read each keyed walk with both travel choices, a five-stride walk, a jump and a turning leap. They also check that invalid input leaves a previous GLB intact.

## Live physics for custom rigs

Save your take, then use **Project → Create rig**. Choose a movement base or start with just its support frame. Select the chest and choose **Add child**. Set its name, mass, radius and rest offset. **Prop grip** lets a branch hold the base's prop. **Create rig** starts a new walk and **Project → Edit rig** reopens the design. Editing retains keyed joints and existing muscle lengths. Refit routes after changing proportions if needed. The designer rejects invalid attachments without replacing the live pair. For trimming or mirroring branches, open the project in Studio.

Choose **Project → Open project** and select a custom `.af.json`. Press **Space** to play. **Compare** shows independent simulations of the same skeleton. Press **P** to attach the prop at the authored grip. Try **K** to key an added joint, or choose **Muscles only** and inspect it in **Drive monitor**. **Jump** and **Turning leap** have separate motion settings. Return to **Walk** for the walk keys.

Use **Save project** to keep the rig, current action, muscles and physics together. **Save profile** includes the skeleton so that **Open profile** can reject routes for a different design. Use **Save take** to keep a manual impulse or release. Save before choosing a rig card or pressing **1–6**, which returns to a bundled template and its own settings.

If a custom motion cannot run live but the offline solver accepts it, **Live unavailable · Baked preview** preserves the previous live take. Press **Esc** to return to it. Save a separate copy without reviews or protected ranges in Studio before opening a reviewed project here.

Each UI verification run checks 12 custom projects with renamed joints, a reduced skeleton, a keyed extension and both load choices. Look for `AF_CUSTOM_LIVE_OK variants=12 flights=24` and `AF_CUSTOM_BAKES_OK variants=12 frames=1452`.

## Baked playback in Muscle Studio

For the exact authored animation, use **Export GLB** from Studio's Motion or Pose tab, then **Project → Open baked GLB** in Godot. This also works for custom physical clips from Studio or the native tool.

Open **Project → Open baked GLB…** and pick an ActionFigure clip from Studio, Lab, Blender or the physics CLI. Space pauses or resumes, the arrow keys step through samples, Home and End seek, and F fits the camera. Esc returns to the paused live take. To change a muscle or contact, reopen the editable project in its authoring tool and export a new GLB. Events recorded only in a live take remain in that file.

The viewer accepts the ActionFigure animation-only GLB 2.0 layout for template and custom rigs. It validates the hierarchy and prop socket using the template or the embedded design metadata and ignores external resources. Ordinary clips are limited to 2 MiB and 601 samples. The viewer interpolates local translations and unit quaternions before composing world transforms. The prop proxy follows the socket's local positive Y axis. The camera follows the root. Between samples, standard glTF interpolation can move a planted foot slightly or shorten a bone. Use the arrow keys to inspect the solver samples. The player runs without a planner or an offline solve.

Only clips carrying the version 1 `asset.extras.actionFigureCapture` marker with `loop` set to false can use the extended limits of 24 hours, 108,001 samples and 256 MiB. Long recordings can have closer samples around jumps. Each arrow press moves one sample, so the time interval can vary. The baked viewer moves the root linearly and rotates links through their full arc between sparse recording keys. Other glTF viewers may interpolate the link offsets along straight lines and show shorter limbs during fast rotations.

Run `./hosts/godot/verify-live.ps1 -Baked out` to check 156 standard clips and the 12 torso and toe edits in `KeyedWalks` in both the project and the Windows player. The keyed test checks the toe at rest and at peak lift. After the offline playback check below, add `-Samples build/godot-playback/project` to compare 907,426 point positions with the native CSV samples.

## Offline skeletal playback

This Windows x64 check uses the stock Godot 4.4.1 editor and export template. It loads 156 GLBs covering all six characters with and without props. Each combination includes a walk, a jump and a turning leap with guided motors, free motors, muscles only, and muscles with an estimated regional profile. There are also 12 continuous five-stride walks. The playback scene runs without a GDExtension or solver.

From the repository root, build the native CLI and [Studio](../../README.md#rebuild-studio) with their usual prerequisites. Then generate the physics clips and run the probe.

```powershell
cmake --preset native
cmake --build --preset native --target actionfigure-physics
npm run build
npm run physics:examples
./hosts/godot/verify-playback.ps1
```

The script stages an isolated project under `build/godot-playback`. It pairs every WebAssembly export in `out/PhysicsExamples` with fresh world-space CSV from `actionfigure-physics.exe`. Names ending in `-free`, `-free-jump` or `-free-leap` before the optional `-prop` use `--unassisted`. The corresponding `-muscle`, `-muscle-jump` and `-muscle-leap` examples use `--muscles`. The 36 `-anatomy` examples combine `--muscles` with `--profile out/Anatomy/<rig>.af.json`. Each must differ measurably from the same trial without the pulse. The script embeds both inputs as raw data in the PCK. At runtime `GLTFDocument` loads each file, then `AnimationPlayer` advances through 120 intervals per stride or flight, including all 600 intervals of a five-stride walk. The native-to-Godot coordinate conversion is `(x, z, -y)`. The prop centre is half a prop length along its local positive Y axis.

On these rigs, direct rotation playback lost precision near certain joint orientations. For plain Node3D hierarchies, [quaternion_tracks.gd](playback/quaternion_tracks.gd) duplicates the animation and applies the imported rotations directly to each node's quaternion property. It preserves key values and times and receives no native pose data. Use `for_nodes(animation)` on these clips before playback. The helper rejects Skeleton3D bone paths.

The headless project and the exported Windows binary each compared 24,636 frames and 907,426 world point samples. Both passed the 10 µm per-point tolerance. The observed maximum was 5.758 µm and the RMS error was 0.257 µm. A separate sword leap still runs through the stock rotation tracks and retains the original 0.1 mm pelvis, grip and prop tolerance and 1 mm whole-body tolerance.

The same test steps the animation mixer halfway between every pair of keys. It compares the resulting world transforms with local translation and quaternion interpolation, and tracks foot motion across supported intervals. The position midway along a straight line between CSV samples is only a geometric reference. Rotating links can follow curves, and the source simulation itself can include foot slip. Look for `AF_PLAYBACK_MIDPOINTS_OK` in each run.

Look for `AF_PLAYBACK_MATRIX_OK clips=156 samples=24636 point_samples=907426`, `AF_PLAYBACK_ANATOMY_OK clips=36` and `AF_PLAYBACK_RAW_OK` in `build/godot-playback/release/{project,packaged}.log`. Override the GLB directory with `-Examples` and its matching profile directory with `-Anatomy`. The `-Walks` directory holds matching GLBs and `.af.json` files for the 601-sample cases. To exercise the mismatch guard, pass `-Clip out/PhysicsExamples/human-jump-prop.glb -Build build/godot-mismatch` to replace the expected sword leap with a standing jump.

The reported pelvis displacement can differ from the prescribed center of mass travel. The mixer checks the node hierarchy at keys and midpoints. The largest midpoint link length change was 7.03 mm on the crocodile leap. These checks do not establish exact physical trajectories between keys, skinning, root extraction or blending.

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

## Muscle Studio

Choose **Help** or press **F1** in live or baked playback. Follow **First steps** to compare a walk with and without a prop, or pick **Kick recovery** to open the packaged slow crocodile example. If you are editing motion, watching the drive monitor or reviewing a GLB, the guide opens on the relevant topic. Arrow keys change topics. Page Up and Page Down scroll. **Esc** or **F1** closes the guide and returns to the same playback state. Unapplied edits stay in place.

The headless `--exercise-ui` check sends mouse and key events to the guide and checks playback, motion drafts and shortcuts underneath. With `-Baked out` it also checks the GLB viewer. Look for `AF_HELP_OK topics=10`.

In **Custom muscles**, press **Load anatomy** to install estimated muscle groups for the current rig. This replaces the custom layer. **Estimate** opens mass (kg), fibre length (mm), pennation (degrees) and fibre stress (kPa) for a named region. **Apply force** writes the calculated capacity in N. A custom label starts with a 300 N example. The estimator inputs are temporary. See [calibration assumptions](../../README.md#calibrate-a-muscle).

The included left knee pulse lets you compare the reference and edited runs immediately. At high excitation, check **Drive scale** for force limiting. These custom pulls share a 20 m/s² acceleration limit. **Drive monitor** traces the separate tension pairs that control balance and locomotion. Exercise mode checks all 36 motion and payload combinations and reopens the resulting takes.

The native Godot application opens on a human walking with a sword. It runs two independent full-body simulations. The reference has the default muscles. The edited body accepts muscle changes and chest impulses. Both use the selected motion and drive. **Muscles only** is the default. It uses the free motion targets, foot placement feedback and finite tension actuators. The reference has full tension capacity. Drag **Tension scale** to weaken or strengthen the edited body, then release to replay. The readout shows the largest interval-mean tension, peak endpoint activation, channels at their limit and separate step work in joules. Low capacity can cause a fall or a rejected step.

Use the same Windows toolchain as the arm. The build helper `af_godot_reference` generates 72 world-space motion target files for the six species with and without props. Walks, standing jumps and turning leaps each have separate assisted and unassisted targets. Targets assume Earth gravity, level ground and the standard payload. The DLL links the runtime, solver, model and Godot bindings. It computes particle states and contact forces at runtime.

```powershell
$cpp = (Resolve-Path build/godot-tools/godot-cpp-e4b7c25e721ce3435a029087e3917a30aa73f06b).Path
cmake -G Ninja -S hosts/godot -B build/godot-player -DCMAKE_BUILD_TYPE=Release -DCMAKE_TRY_COMPILE_CONFIGURATION=Release "-DGODOT_CPP=$cpp"
cmake --build build/godot-player --target af_godot_body --parallel 6
$engine = "./build/godot-tools/godot/Godot_v4.4.1-stable_win64_console.exe"
& $engine --headless --path build/godot-player/live --script (Resolve-Path hosts/godot/generate-takes.gd).Path -- (Resolve-Path out).Path
./hosts/godot/verify-live.ps1 -Profiles out/Profiles -Takes out/Takes -Baked out
```

After building Studio, the native CLI and the Godot project, run `npm run test:walk-parity` from the repository root. It compares 120 disturbed walks using all three hosts, with and without props. It checks the live stage, project and take replay, clock, kick work, COM, contact impulses and ground forces. It leaves failing inputs under `build/walk-parity-*`. Use `-- --godot PATH --project DIR --native PATH --wasm PATH` to override individual build locations.

Open `build/godot-player/live-release/LiveBody.exe` with its siblings `LiveBody.pck`, `af_godot_body.dll` and `af_godot_compiler.dll`. For a different build folder, use that same path for `cmake -B`, `cmake --build` and `verify-live.ps1 -Build`.

### Edit a live walk

1. Choose **Walk** and press **K** or click **Edit walk**. The right panel replaces the muscle inspector until you click **Done**. Playback pauses when you open the editor.
2. In **Pose keys**, choose a joint and a step from 0 to 119. Try a small Y rotation on the spine. The right viewport previews the authored rotation before contact planning. Readouts still refer to the last simulation. Choose **Add key** or **Update key** to simulate both rigs. **Revert** discards the draft. Use the saved key list to revisit a pose or **Delete key** to remove it.
3. Under **Timing & physics**, change the speed, gait or physical settings. **Apply settings** replays to the corresponding stride phase. A recorded impulse follows its nearest new tick with the same momentum. If two impulses would occupy one tick, the editor keeps the previous walk and shows a warning. **Restore walk settings** resets the controls in the draft and keeps all keys.
4. Apply edits before changing selections, tabs or playback. Press **Space** to watch, then **Ctrl+Shift+S** to save a project or **Ctrl+S** for a live take with timed impulses.

### Try a walk, jump or turning leap

- Press **1** through **6** to select the human, dinosaur, crocodile, cheetah, giraffe or elephant. **P** toggles the sword, stone, fish, fish, grass or tree action for that species.
- The motion menu above the figures switches between **Walk**, **Jump** and **Turning leap**. Bundled walks run at 250 Hz. Keyed and retimed walks use an integer number of solver ticks per authored interval. With **Muscles only**, set **1 walk cycle** through **5 walk cycles** below the prop control. The camera follows world travel. Velocities, muscle activation and foot contacts carry over from each stride. Playback restarts after the last cycle. Each custom muscle window repeats every stride. Kicks happen only at their recorded ticks. Clear any later kicks before shortening a take. The jump and 20° turning leap use their exact ballistic durations and carry the chosen prop. The header shows the simulation rate. Press **Replay** to jump again.
- **Space** pauses or resumes. **Left** and **Right** step one simulation tick. **Home** rewinds. Drag the timeline to replay to any tick.
- Drag in either view to orbit, scroll to zoom and press **F** to fit. The camera follows forward travel. **Compare** switches between paired and edited views. The point difference is the largest separation across corresponding particles on the current frame.
- The **Drive** menu also offers **Motors** for direct internal actuation and **Motors + guide** for a stabilising torque during support. Both jump modes show the change in center of mass height from the starting stance. Flight is ballistic.
- On an unassisted jump or leap the lilac timeline strip marks the landing hold. The solver keeps running for at least half a second with the final target fixed. The display tracks center of mass drift since the start of the hold, current speed and loss of foot support. Try a chest impulse during the hold or scrub back to inspect the landing.
- **Kick left** or **Kick right** applies a lateral impulse of 0.05 m/s times the loaded mass at the next tick. Scrubbing and looping replay the recorded events. **Clear impulse** removes them all. Changing the rig, prop, motion or balance mode also clears events.

### Exchange a physical project

Use **Project → Open project** (Ctrl+Shift+O) and choose a version 1 `.af.json` from Studio, Windows Lab or Blender. Try `Walks/human-prop.af.json` in the Windows package. The five-stride sword walk opens paused at tick zero. Press **Space** to play. Change a muscle or a drive setting, then use **Project → Save project** (Ctrl+Shift+S) to save a separate copy for another editor. **Export root motion** preserves the project's forward travel preference for Studio and Blender. The live camera follows the body in either case.

The live project reader chooses the rig, prop, motion, drive, tension scale, local condition, response, cycles and custom muscles. A missing physics block starts a guided walk. A missing or empty muscle array clears the authored pulls. The built-in movement controller remains active. Projects use the receiving editor’s solver clock. Godot adds a landing hold to unassisted jumps and leaps.

Open `KeyedWalks/human-prop.af.json` as a project to run its 0.95× gait live. The spine shifts and the left toe lifts at step 88. Try a chest impulse or edit a muscle, then rewind. The editor keeps each rig's walk settings when you change drive, toggle the load or visit Jump. A custom walk can use up to 256 joint keys at steps 0–119, 0.25–2× speed and the same gait and physical controls as the offline solver.

The separate `AFWalkCompiler` extension prepares one stride or flight in memory. The AFM2 walk buffer contains a validated clock, exact numeric inputs and per-tick targets. AFM3 adds the launch time and momentum for a jump or leap. The game extension consumes this buffer without linking the planner. It solves live contact, muscle and prop dynamics from scratch. The editor tests both sides before publishing a new custom project. An invalid chain, timing or failed trial leaves the previous motion available.

Choose **Jump** or **Turning leap** and press **K**. The flight editor adjusts apex height, prop action, friction, mass, drive strength and lateral kick. Leaps also expose forward distance. Speed stays at 1× and gravity at 9.81 m/s². Walk keys remain on the walk. Each character remembers separate settings for its walk, jump and leap during this session.

A project kick acts at 25% of the action before the extra landing hold. Retiming maps manual pushes by flight phase up to touchdown. During the hold it preserves elapsed seconds on the ground to the nearest solver tick. A release stays at the apex. **Apply settings** checks the whole motion including the landing and any recorded events. If a setting is rejected, reduce the edit or choose **Revert**. The regression log includes `AF_AIR_EDITOR_OK variants=24 releases=12`.

Keep comparisons and protected poses in Studio. Use **Save take** for the exact live playhead, timed impulses and prop release. A project export with these events is refused. Use **Open profile** to bring in only the muscles of the currently selected species. This also accepts a Studio review document containing a take. The 1 MiB profile reader and 256 KiB project reader preserve the same binary64 muscle values. Both reject duplicate fields and trailing commas.

For a portable walk impulse, open **Edit walk → Timing & physics**. **Lateral kick** accepts −0.3 through +0.3 m/s. Positive moves left. The solver multiplies this value by total mass, including the scaled prop, and applies the impulse to the edited chest once at 25% of the whole run. Switching from one stride to four moves this event from a quarter of the first stride to the end of that stride. The editor checks the resized run before publishing it. With no recorded pushes, it can reduce the time step to stabilize the resized action. A recorded push pins the existing grid. The reference receives no kick.

The edited simulation determines the live time step. A **Refined** header shows when integration required a smaller time step. For edited walks the reference tries the same clock first. If it cannot finish, the player tries the other supported step sizes over exactly the same duration. The comparison label shows the reference rate when it differs. Only the displayed reference positions are interpolated between simulation ticks. The solver, saved kick and edited motion stay on their original clock. If every reference trial fails, the edited body remains playable alone. Native and WebAssembly builds now share the calculations for target rotations, rest lengths and muscle activation. The regression suite compares the same 120 disturbed walk projects through the last sample, including pad contacts and ground forces. During double support bipeds shift their weight towards the incoming foot. They account for torso roll when placing the next foot after a kick. At higher speeds the planner reduces vertical bounce to preserve traction. The crocodile uses a larger fraction of its foot pressure reserve for correction. These changes help the characters keep moving after a push. A recovery step may leave the character to one side of the original path. Repeated strides after a strong kick near ±0.30 m/s can still end in a fall.

If an older live take reports a motion digest mismatch, open its portable project and save a new take with this player. Fast biped walk targets may have changed. Keep the original player for replaying older recorded events against the original targets.

**Kick left**, **Kick right** and **Clear impulse** control additional manual impulses. These belong to the live take. They can coincide with the project kick. To remove the scheduled kick, use **Clear kick** under **Timing & physics** and apply the settings. Look for `AF_WALK_KICK_OK variants=12` in the UI checks.

The live walk check compares 1,452 poses from all twelve keyed walks with the paired GLBs, checks impulse replay and switches drive, load, motion and cycle count. Look for `AF_LIVE_KEYS_OK` and `AF_WALK_EDITOR_OK variants=12` in both UI logs. The project exchange check covers 108 rig, prop, motion and drive combinations, including all 12 five-stride muscle walks. Look for `AF_PROJECTS_OK variants=108 cycles=5` in both UI logs.

### Edit and share muscles

Choose a route, then raise excitation to see activation, tension and step work. **Show route** draws the cable and its attachments. The fraction runs from a bone's parent to the named joint. Changing an anchor or the optional guide refits the resting length in the unloaded neutral pose. Studio, Lab and Blender use this same pose. The measured length can differ at tick zero when balance or a prop changes posture. Explicit resting lengths survive opening a saved profile. **Parameters** edits the name, capacity, resting length, stiffness, damping and activation time. **+** copies the route with zero excitation. **−** removes it. Each rig can have 0–32 custom muscles in addition to the built-in locomotion routes. **Reset** restores a named preset. **Refit** on a custom route fits its length and clears excitation. **Reset rig** restores the species defaults.

Edits run on an independent copy through the current tick. A rejected drive, release or profile change keeps the previous settings, playhead, impulses and released prop. A newly queued kick is checked before being recorded. A later step may still fail as the motion unfolds. In that case the clock pauses at the last accepted pair.

Use **Parameters** to set onset and release as fractions of the motion. For example, onset 0.18 and release 0.55 drive the muscle from 18% to 55%. The strip below the timeline marks the selected window within the action. The landing hold is outside this window. Activation decays after release according to the time constant. Older profiles without these fields use the full interval.

The application retains edits per species for this session. **Save profile** writes local Studio version 1 JSON with the muscle array, selected rig and prop, default walking controls and no keys. **Open profile** reads only the muscle array from a matching profile or Studio take of up to 1 MiB and selects the first route with nonzero excitation. Save to a separate profile so you retain the original take's animation and timing. This profile format leaves out impulses and releases.

### Inspect a limiting pull

Select **Muscles only** and open **Drive monitor**. Pick a joint or the grip. The six bars show activation at the end of the selected interval. Tensions are averages over that interval. The axes move with the body.

1. Try the human sword walk. Choose **Left ankle** and **All six**, lower **Local capacity** to 12%, and press **Apply**. Compare the edited side with the full-strength reference.
2. Increase **Global response time** to 10 ms and apply again. This slows both activation and relaxation. Click the tick beside **First limit** to inspect the first missed request. The readout includes the channel, time, supporting pad count, equivalent force required to make the deadline and installed force.
3. **Reset** restores the 2 ms response and full local capacity. The main **Tension scale** is independent. **Custom muscles** edits the separate authored paths.

Local capacity changes one joint group or one pulling direction at a time. Applying a different condition replaces the old one. A **Capacity** limit means the static request exceeded the fully active cable's force in that direction. A **Response time** limit can arise when activation builds too slowly or the antagonist is still relaxing. If several channels bind on the first tick, the monitor chooses the largest shortfall in mean axis force. The diagnosis applies to the selected allocation. A different posture or distribution of tension might still work.

### Save the selected joint's trace

Open **Drive monitor**, select the desired joint and click **Export CSV** above the viewport. This resimulates the edited take on a separate body. It includes chest events, the selected drive condition, custom muscles, any planned release and the landing hold. Export requires a complete accepted run and foot support at the end. Use the first-limit control if the character falls. Export leaves the comparison and playhead intact.

- Each row covers one solver interval. The tick and time in seconds refer to its end. Activation is the endpoint value. Each force in newtons is a mean over the interval. The joint index is the original non-root particle index, with the grip particle last on a loaded motion.
- The columns before the six activation and tension pairs describe the whole body. The floor column is the vertical reaction. Generated drive work, motor work, guide work and chest impulse work are in joules. Custom muscle work is outside the generated drive column. Saturation counts cover all installed routes.
- A release flag marks the last interval under load. If you selected the grip, subsequent channel fields are empty. A zero would indicate an attached, unloaded channel.
- Keep the live take to reproduce the experiment. The numeric trace is for analysis.

### Muscle-only host API

Call `load_motion(id, bytes, false, true, 1.0)` with an unguided asset (12–23 or 48–71). The final two arguments select muscle drive and scale its installed force from 0 to 2. The older three-argument form keeps the original motors. To simulate uninterrupted world travel, call `set_walk_cycles(5)` on a fresh muscle-only walk before saving a checkpoint. The accepted range is 1–64. Advance through `get_steps()` with consecutive tick numbers. The editor bounds replay to five cycles. The live host API accepts up to 64.

`get_drive()` returns mode (1 for muscles), scale, peak tension in N, peak activation, saturated count, route count, generated muscle work and motor work. `get_routes()` holds each activation and mean tension pair, ordered by non-root joint then +X, −X, +Y, −Y, +Z, −Z in the hip/chest frame. Both describe the last accepted interval. Before step one the route array is empty. A grip release retains the final six grip readings for that interval. The next tick excludes them.

Each parent carries three pairs of offset sites. The frame rotates with the hip span and torso. The solver returns the site reactions to the body and includes the longitudinal compression in the rod solve. The planner still uses authored motion and balance feedback. The default response time is 2 ms, the offsets are half the link length and each channel can pull up to eight unloaded Earth weights. These are synthetic animation controls. They do not model anatomical strength or a specific animal's jumping capability.

Use `fork_start(capacity)` to create a new body at tick zero with the same motion, profile, drive condition and walk length. It returns null for an invalid scale. Motor drives require 1.0. Forking leaves the original body’s playhead and checkpoint intact. Replay any impulses and prop release on the copy.

Use `set_condition(point, channel, scale, tau_ms)` on a muscle-driven body. The original joint index includes an optional prop. Use −1 for all six directions, 0–5 for a single direction and 0–1 for the scale. Global response time spans 1–50 ms. `set_condition(0, -1, 1.0, 2.0)` restores the defaults. A successful change restarts the body and clears its checkpoint. `get_condition()` returns those four inputs. `get_limit()` returns an empty array or the first accepted tick with a shortfall, joint, channel, reason (1 for capacity, 2 for timing), pad count and requested and available forces in newtons.

The custom route inspector estimates work using the initial length rate. The full-body ledger uses impulse times midpoint velocity for all actuators. Its total can differ from the sum of custom inspector readings and generated work.

### Save or reopen a live take

Use **Save take** (Ctrl+S) to record the motion, rig, load, balance mode, muscle routes, playhead, timed chest impulses and planned release. **Open take** (Ctrl+O) restores it paused on the saved step. Press Space to continue. Six examples in `Takes` open with an active muscle selected and a midair impulse and release scheduled. The seventh, `human-ankle.aftake.json`, opens the monitor on a weakened ankle during a sword walk. The matching CSV covers all 270 ticks. Generate the examples from the six profiles with the command above, after running `node scripts/profile-examples.mjs` at the repository root.

Version 1 replays motor-driven takes. Version 2 records muscle-only takes and exact tension scale. Version 3 also preserves a local weakness or edited time constant. Version 4 includes the drive condition and the length of a multi-cycle walk. Version 5 adds exact binary64 walk inputs and the clock refinement for a custom walk. Version 6 adds the exact lateral kick of a walk project. Version 7 records a custom jump or leap, its launch inputs, refinement and project kick. Version 8 stores a custom rig design and the current **Export root motion** setting for any of the three actions. Reopening a flight on the same loaded design keeps the walk keys in this session. Save a separate project for each action you want to keep across sessions. The reader recompiles its targets, then verifies the digest and solver clock. The versioned `.aftake.json` format identifies motion by ID and SHA-256. Muscle values retain their binary64 representation. The reader checks the clock, bindings, ordered events and ranges, then re-simulates on a separate pair of bodies before replacing the displayed take. Future impulses can still cause a live step rejection. Regenerating a motion can invalidate older takes. Exact replay is tested within a matching build. Keep a GLB for playback independent of the solver.

### Release a prop

Enable **Drop at apex** on any unassisted jump or leap carrying a prop. During the edited run the load leaves at the middle tick. The gold sphere represents its center of mass. The scrubbable preview uses a closed-form ballistic arc with a frictionless inelastic floor. It retains the horizontal velocity. No intrinsic spin, detailed prop shape or secondary collision with the rig is modelled. Compare the edited rig against the reference, which keeps carrying the load.

For a game host, call `AFBody.drop_prop()` once during clear flight. It returns eight doubles in Godot coordinates. They are mass in kg, position XYZ in metres, velocity XYZ in m/s and a suggested sphere radius in metres. An empty result leaves the rig unchanged. The runtime removes the prop from the active point arrays while retaining the current tick, pose, velocities and muscle history. Restore the host object alongside any rig checkpoint to avoid duplicating a payload.

The separate `--exercise-release` test transfers all 12 airborne loads once with free motors and once with muscle drive to GodotPhysics3D at 250 Hz. Only Godot advances the loose spheres and resolves their floor contacts. The character keeps its own solver floor. The test checks the observed impulse against the change in momentum, allowing the measured one-tick reporting delay. The Windows run showed a maximum initial overlap of 26.158 mm and a settled error of 0.101 mm. No center crossed the plane. These figures apply to the dedicated test world with the penetration and contact recycling settings in the source file `hosts/godot/live/release_check.gd`.

The solver can reject a step after a disturbance or route edit. The app pauses and restores the last valid pair of states. Clear impulses, reduce excitation or reset the rig. The controller does not provide general fall recovery or two-way contact with other Godot bodies.

### What the verification checks

The script tests the headless project, exports Windows x64 and runs the standalone game. Both versions must report `AF_WALKS_OK variants=24 steps=9040`, `AF_FLIGHT_OK variants=48 steps=17280`, `AF_LANDING_OK variants=24` and `AF_STUDIO_OK variants=72`. Tests cover floor bounds, work and impulse residuals, asset validation, timed excitation, profile round trips, empty and oversized profiles, impulse replay and UI commands.

- `AF_LOCOMOTION_OK` covers 36 muscle-only variants, including five continuous walk cycles, grip release checkpoints, zero-capacity controls, flight and standing holds. `AF_MUSCLE_TAKES_OK` checks 36 reopened takes against the original channel histories.
- All unassisted motions must have zero external guide force and zero guide work on every tick. A regression test repeats the unassisted dinosaur walks with and without the stone, 0% or 30% knee excitation, and a quarter-cycle push of −0.05, 0 or +0.05 m/s times the loaded mass. All 12 combinations completed.
- The jump tests identify flight from zero ground reaction and require zero assistance, gravitational acceleration of the center of mass, takeoff support and a loaded pad after landing. Every unassisted landing must retain pad support through the hold without support from the body or prop. The test compares measured drift with the difference between full-precision center of mass positions and checks that the muscle excitation window does not repeat.
- With Studio examples available, run `./hosts/godot/verify-live.ps1 -Profiles out/Profiles` to open each JSON profile in the editor and play the corresponding unassisted walk with a prop. Both processes must report `AF_PROFILES_OK variants=6 steps=2260`. The same profiles then drive empty and loaded jumps and leaps. Midair kicks of ±0.05 m/s times the current mass must change lateral velocity by the corresponding amount. The 48 cases require a supported hold, clearance of the prop tip and exact replay from a checkpoint during the hold. Look for `AF_RECOVERY_OK variants=48 steps=23928`.

A separate assisted human sword check saves tick 24, then picks an event tick from 70 to 165. At the chosen tick it samples the sign and size of a 3–6 N·s impulse along Godot Z. It injects that impulse once through `AFBody.advance` and retains the exact input for replay. The control remains undisturbed.

- Independent native sessions must agree before the event, respond at the event, retain the sword and keep all particles above the floor within 1 µm. Peak chest displacement must exceed 0.5 mm.
- The disturbed session rejects 1,080 duplicate, stale, skipped or non-finite updates without changing its history or measurements. The probe also checks the limit at the end of the finite clip.
- It restores tick 24 by value and compares all 246 replayed steps with the first run, including positions, velocities, target history, per-point impulses and reported work. Equality is checked in double precision within that process.
- Each tick checks linear momentum against gravity, external input, contact impulses and explicit assistance. The maximum residual limits are 10⁻⁷ N·s for linear impulse, 10⁻⁸ J/kg for the work balance and 1 µm for link lengths.
- Success requires `AF_LIVE_OK ticks=270 replayed=246 rejected=1080` from both processes. Logs in `build/godot-player/live-release` include the applied event, support, deviations, work and timings.

### Measured run

One Godot 4.4.1 release run applied +3.420851 N·s at tick 159. Peak separation was 1.8177 mm at the chest and 0.0031 mm at the hand. At least one foot carried load on all 270 steps. Peak vertical ground reaction was 1,423.58 N and peak summed guide force was 958.19 N. The kick contributed 1.098738 J. Peak residuals were below 10⁻¹² N·s for linear impulse and approximately 10⁻¹⁵ J/kg for work.

| Timed segment, 270 samples | Median | p95 | p99 | Worst | Over 4 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| One disturbed GDScript-to-native advance | 12 µs | 16 µs | 18 µs | 21 µs | 0 |
| Both advances, both position reads and disturbed measurements | 28 µs | 38 µs | 41 µs | 119 µs | 0 |

Twenty further randomized release runs passed with no measured overruns in these segments. A separate native sweep tested all 96 event ticks at ±3 and ±6 N·s. All 384 variants finished. The minimum immediate chest response was 0.797 mm. The controller can keep the grip almost still despite a chest disturbance.

These timings cover one assisted rig against the solver's floor. They exclude drawing, validation, rollback and the rest of a game frame. General coupled collisions, production frame budgets and cross-machine determinism remain untested.

### Coupling, corrections and crowd workload

Run the following in an extracted Windows package to repeat the headless checks on motor-driven and muscle-driven sessions. The normal verification script also runs them in the project and the exported game.

```powershell
./Godot/LiveBody.exe --headless --fixed-fps 250 --quit-after 600 --log-file "$PWD/extension-results.log" -- --expect-release --exercise-extensions
```

- **Independent sessions** exercise two copies of all 36 unassisted motions. A 250 Hz host clock dispatches every due interval for 600 frames. Finished takes restart with their original state on the next due interval. The test checks work, impulses, guide, final support and exact agreement with both a duplicate and a separate serial replay. The frame time includes checkpoints, worker dispatch, waiting, per-tick measurements and the final commit. The report gives the worker wait time separately and counts frames above 4 ms. Times depend on CPU and system load. This workload excludes rendering and inter-character collision.
- **Continuous walking** covers five strides starting with the saved initial secant. Each subsequent stride carries the previous velocity and activation state into the next one. The editor also replays and exports five-cycle walks with a late impulse and a repeating custom muscle. Look for `AF_CONTINUOUS_OK variants=12 cycles=5 ticks=22600`.
- **Delayed inputs** compare two local sessions per motion. One misses a chest impulse, restores its pre-event checkpoint on arrival 12 ticks later and replays through the current tick. A speculative release is held until confirmation. The test rejects stale and duplicate inputs and compares full states and measurements with the uninterrupted peer. This exercises local correction logic only. It makes no claim about transport, remote clocks or cross-machine determinism.
- **Elastic pairs** connect a loaded rig to an empty one. A light spring joins the two chest points during the second half of the action. Both solvers receive equal and opposite impulses. An independent control for each body shows the response to the connection. The fixture measures the energy discrepancy, peak load, displacement and hold drift. This is a single spring interaction on parallel tracks.

### Run independent characters together

Use `live/body_batch.gd` in the Godot project. On the main thread, pass a typed `Array[AFBody]` of configured sources to `batch.configure(sources, 250)`. The batch owns a new copy of each take starting at tick zero. Changing the sources later leaves those copies alone. The second argument is the host rate in Hz (1–1000). A third argument of 1 forces serial dispatch. By default the batch uses up to eight worker tasks and leaves one logical processor available when possible.

Call `batch.dispatch(frame)` once per host frame, starting at 1. Read `batch.positions(index)` on the main thread after success. The returned positions are a snapshot in Godot coordinates. Calls out of order fail. A failed step restores the whole frame, including bodies that just looped. Retry the same frame or reconfigure the batch. Failed restoration invalidates the batch. A batch replays the configured project kick and continuous strides. Use a separate coupled simulation for characters that exchange forces.

The project verification also runs `check-batch.gd` with serial and worker dispatch. It forces each loaded and unloaded walk to reject a step, holds three frames of poses while playback continues, tests failed and successful replacement, then checks that the old bodies have been released. Each call to `positions()` returns a new array. Use `duplicate()` when multiple readers need to edit separate copies of the same array.
