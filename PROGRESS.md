# ActionFigure implementation log

The design references in `docs/physics-animation` are preserved as supplied.

## Repository baseline

- Initialized SHA-256 Git on main. The remote advertised SHA-256 and an unborn main branch.
- Reviewed the C++20 module, math, ownership, standalone editor and validation designs.
- Located the installed Visual Studio C++ compiler, CMake and AddressSanitizer runtime. Selected an offline Studio page with a WebAssembly build of the same core tested natively.
- Checked the supplied notes for local paths and credential markers before tracking them. Kept the duplicate archive and build tools outside the history.

## 1. Native foundation and reference motion

- Built the C++20 math, model, two-link IK and timing analysis targets. Reviewed validation for finite input, degenerate spans, failed IK without output mutation and bounded fit storage.
- Tested the 91-pose reference in Release and AddressSanitizer. The check spans frames 18–24 at 11.9994% with 0.04129 mm RMS error. No check was selected on the even control. Reflection, scaling and rotation preserved the timing.
- The original crank mount failed at 27.28 degrees. Moving the mount by 9 cm restored reach. A 50 Hz bake measured 0.00657 mm maximum pin gap and 0.10598 mm maximum path error across the sampled intervals.

## 2. Procedural walks and acting

- Added six rigs and gait schedules, pole-directed leg IK, contact markers, free arm and tail motion and attached gestures. The poses are authored kinematics. They do not predict balance or friction.
- Review caught an unreachable leg during a long human stride at phase 0.1375. Lowered the pelvis slightly at long strides and rechecked the parameter range. The development sweep sampled 1,022,400 human poses and 432,000 animal poses.
- Release and AddressSanitizer CTest passed. Automated checks cover every requested walk, gesture versus carrying, stride and lift extremes, loop closure, attachment, invalid input, bone lengths and footfalls. Largest integrated default stance slip was 1.23e-14 m or less. Grip excursions measured 0.315–1.063 m.
- Verified the first SHA-256 push to main.

## 3. Authoring, batch jobs and the loaded-arm runtime

- Added looped pose keys with bounded storage and transactional validation. Edits pivot around the parent, propagate down the hierarchy, rotate held props and release displaced contact flags. Invalid revisions leave the previous take intact.
- Added the CSV CLI and bounded AF1 worker with revision checks. Reviewed view lifetimes, counted input, output failure and request bounds.
- Implemented the isolated chapter 47 arm step and single-writer runtime. At the reference load the free wrist rate was −0.28044 rad/s and shelf-supported rate was +0.04530 rad/s. The step reports capacity shortfall independently of marker error.
- Five native suites passed in both Release and AddressSanitizer builds, including replay, slip, failed step rollback, timing, key ownership, malformed jobs and all 12 motion cases.

## 4. Studio adapter and export verification

- Compiled the same take evaluator for WebAssembly without host imports. Bounded the edit staging area and latched overflow rejection. Project loads copy recognized fields only and commit after complete validation.
- Implemented glTF 2.0 binary export with 121 local samples, continuous quaternion signs, optional forward translation and an oriented prop socket. The preview geometry stays in Studio.
- Fifteen Node tests passed, including native CSV parity, malformed projects, all 12 cases and a keyed clip. The independent glTF validator found no errors or warnings. Playback checks covered 1,573 key samples and 1,560 midpoints.
- Built the runtime-only arm diagnostic CLI. Verified default shelf versus unsupported trials, release, friction changes, substep refinement and rejection of malformed arguments.

## 5. Blender handoff

- Built a Blender 4.5 import add-on for Studio GLB. Bounds checks cover sizes, parent order, transforms and samples. The adapter creates a fresh armature and Action, with rollback on failure.
- Verified installation in an isolated profile and imported 12 examples and six edited traveling clips in Blender 4.5.3 LTS. Maximum tested endpoint error was 0.0052 mm. Malformed inputs and an injected failure preserved existing scene data.
- Reopened a sample .blend containing all 12 scenes and checked the framing across all displayed frames. Prop bones describe sockets and directions.

## 6. Host boundary

- Kept C++ object lifetimes behind a small versioned C interface. The owning native client uses a unique pointer with the library deleter. The managed probe wraps the handle in SafeHandle.
- Reviewed fixed record layouts, ownership on release, clock order, invalid pointers and separation of reads from writes. A bad command preserves the prior sample and allows a corrected retry.
- All seven native CTest entries passed in Release and AddressSanitizer builds, including native and C# clients of the same shared runtime.

## 7. First usable Studio

- Built an offline, single-file 3D editor with an immediately visible human rig, six selectable rigs, walk and prop presets, motion sliders, looping transport, leg contact strips, bone selection, keyed rotation, undo and redo.
- Reviewed material and geometry reuse, scene teardown, bounded history, versioned JSON validation and rejection of obsolete file reads. The browser test caught squeezed buttons in the rig list. Corrected the selector and inspected all six views.
- Chrome completed all 12 animation downloads and validation, playback and timeline checks, save and restore, invalid import rejection, key insertion and deletion, undo and redo, focus mode and responsive layout checks.

## 8. Direct manipulation and packaged replay

- Added pointer posing in the camera plane. The editor rotates a fixed-length branch and records a single undoable key per drag. The test grabbed the near upper arm, dragged it, verified a nonzero saved angle and restored the original with one Undo. The grid now carries its offset across repeated in-place loops.
- Reviewed Godot instance ownership and tick scheduling. Built and ran a native Godot 4.4.1 GDExtension and exported Windows release. Each accepted 72 ticks at 240 Hz with live force changes and rejected 288 invalid calls, matching a separate control instance.

## 9. Build separation and Unreal integration

- Built separate authoring-only and runtime-only configurations and ran their four and three tests, respectively. Each branch builds without the other branch's targets.
- Added the opt-in Unreal Engine 5 Win64 probe. Reviewed staged DLL ownership, duplicate tick rejection, ticker shutdown and the activation flag. The helper exercised 32 independent sessions against the staged DLL. UnrealBuildTool and an Unreal installation were unavailable, so the plugin's engine build, automation test and packaged run remain unverified.

## 10. Editor and camera review

- Fixed one-shot replay from the final step, keyboard key insertion after leaving Pose, focus-mode drag persistence, and touch access to Undo. Chose the equivalent Euler representation nearest the original key so small drags at a large pitch avoid unwanted half-turns.
- Front view could put a traveling crocodile behind the camera. A new projection test also caught clipping in a wide cheetah view. Camera fitting now accounts for the depth of all eight bounds corners.
- Rebuilt Studio and passed 18 Node tests including all four camera modes at three aspect ratios, a 140-degree elbow drag and replay across the loop seam. Formatting checks passed. The Chrome workflow ran before these last refinements. The in-app browser does not accept local file URLs.

## 11. Blender worker jobs

- Added a second Blender command for direct local AF1 jobs. A one-shot child receives a bounded request through a pipe. Revision, sample count, hierarchy, tick order, length and attachment checks run before scene writes. The watchdog has no Blender access and joins before returning.
- Rebuilt the add-on ZIP and tested it with Blender 4.5.3 and the Release worker. All 12 direct takes matched corresponding GLB endpoints within 0.004 mm. The test also covered travel at maximum stride, failed jobs, malformed or excessive data, and stale revisions. Bone roll is computed separately in this route.

## 12. Local delivery

- Rebuilt Release and AddressSanitizer and reran all seven tests in each configuration. Rebuilt the WebAssembly bundle, passed all 18 Node tests, and generated 12 example GLBs.
- Ran the packaged Blender importer and local worker together in a factory session with scripted auto-execution disabled. All 12 clips passed through each route. The intentional stale-reply test produced its expected rejection without modifying the scene.
- Packaged the standalone editor, sample .blend, add-on, example GLBs, three Windows command-line tools and usage notes. Checked all 23 ZIP entries and compared the packaged files byte-for-byte with their local sources.
- The editor and sources are tracked. Local build products, downloaded SDKs and the Windows ZIP remain outside Git. The supplied design files are unchanged.

## 13. Mechanical rigs

- Added a checked, value-owned mechanical layout for the six built-in skeletons. Every node has positive mass. Each attachment adds one particle at its midpoint and one rod connected to the grip. The body budgets and payloads are illustrative animation parameters.
- Reviewed all parent links, name and floor-pad bindings, lengths, finite inputs, units and rejected updates. Fixed-capacity storage holds no references to a source take.
- Eight Release and AddressSanitizer suites passed. The model tests compile 24 trials over 241 poses, including unloaded rigs and payload scales of 0.1, 1 and 5. Existing walk and gesture tests stayed green.

## 14. Forward dynamics and contact

- Added an allocation-free body session with checked initialization, an atomic tick and independent checkpoints. Gravity and the commanded torso impulse change linear momentum. Internal drives remove rigid translation and rotation. The optional stance guide supplies a measured external torque only while pads bear load.
- Projected the rod tree, distributed pad pressure and solved unilateral floor contact with Coulomb friction. A toe and a pad sharing a nearly horizontal link exposed slow convergence. Relaxation and redistribution of redundant axial impulse fixed the regression without loosening the contact law.
- Nine suites passed in Release and AddressSanitizer. They include 18 walk, carry and action trials, 24 additional walk conditions, momentum and torque closure, free fall, impact, malformed state and rollback. Maximum nominal integrated loaded-pad slip was 1.71 mm and peak tracking error was 17.21 mm. Collapse or extreme inputs can still cause a rejected step. The previous state remains available.

## 15. Jump planning

- Added one-shot crouch, push, tuck, flight, landing and recovery profiles. The forward leap also turns 20 degrees. Stance IK and the loaded centre of mass are solved together. The leap covers 0.20 to 0.90 m at the default stride, depending on the rig.
- The reference test passed 72 trajectories in Release and AddressSanitizer. It checks endpoint rest, reach, ground clearance, support, timing, yaw and the airborne parabola independently of the forward simulation. These are animation stress tests, including the elephant.

## 16. Physical playback, numerical review and batch tools

- Added a shared trial adapter and actionfigure-physics. Playback owns 121 samples, with the commanded push applied once at 25%. The export includes actual world-space joints, prop centre, loaded pads and instantaneous diagnostics. A failed trial leaves its previous output intact.
- Corrected excess pitch in human leaps by averaging the angular momentum over the planned flight, then steering towards it before release. Acceleration feedforward fixed delayed push-off and unstable landings on the crocodile. No guide is applied during free flight.
- Release and AddressSanitizer passed the physics, flight, preview and matrix suites. The 24 flight cases check support, clearance, COM acceleration, loaded grip, landing and forward displacement. An independent read of 160,446 native CSV rows matched all 36 default clips. Retiming tests exposed two cases that needed more geometric iterations. Increased the cap with early convergence and retained the tolerance.
- Walks can include pose keys. Jump and leap use their own fixed timing and unkeyed reference. Default flight errors can exceed 20 cm at individual points during the loaded human leap. This is a forward response, not an exact pose match.

## 17. Native Physics Lab

- Built a Win32 desktop host for the shared C++ trial adapter. The default human opens ready to play. All six rigs support target comparison, assisted and unassisted trials, movement choice, loads, disturbances, diagnostics, graph scrubbing and CSV export.
- Reviewed GDI+ resource lifetimes, value-owned requests, revision checks and the joining background thread. The worker coalesces slider edits and cannot publish a superseded result to the active take.
- The desktop smoke test passed in Release and AddressSanitizer. It exercises the worker and CSV route and renders all 36 default combinations offscreen. Inspected the human sword leap with planned overlay and force traces.

## 18. Two-hand catch

- Added the independent chapter 43.3 event solver and a CSV tool. It distinguishes instantaneous impact impulse from continuous support. The small-angle bar can contact fixed palms, yielding hands or hands on a shared moving base.
- Reviewed all active-contact combinations, finite input bounds, returning contacts and a second impact within one tick. Fixed the event capacity after a randomized sweep. All 100,000 trials then passed the split-step and hand-order comparison with the largest difference below 1.2e-10.
- Release and AddressSanitizer reproduced the 3.6 and 2.4 N s simultaneous impulses. Lowering the left hand 3 mm gave the right hand 2.232558 N s at the first impact and the second event at 1.428330 ms. This is a small-angle vertical apparatus with effective hand masses.

## 19. Offline WebAssembly Studio

- Added a Physics inspector with walk, jump and turning leap, friction, motor strength, payload mass, lateral impulse and a stance guide switch. A disposable background worker runs the shared solver outside the 3D rendering loop. A cancelled job cannot publish late or export stale motion.
- Physics settings travel with the editable take and undo history. Reopening a saved trial re-simulates it. Browser checks confirmed that a reopened sword leap exported a byte-identical GLB. Pose mode returns to the authored walk.
- Rebuilt the standalone file, including the bundled worker and a WebAssembly reactor with zero host imports. Prettier and all 58 Node tests passed without skips. Compared all 36 native and WASM clips, including the actual joint and prop positions and diagnostics. The GLBs passed validation and 121-sample reconstruction in Three.js. Headless Chrome passed offline playback, cancellation, editing, stale export, save and reopen checks.

## 20. Godot skeletal playback

- Tested the WASM human turning leap with a sword against the independent native world-space CSV. Used Godot 4.4.1 and the exported Windows release. The 121 timestamps covered 24 joint transforms and the sword centre. Both runs gave 0.604147 mm maximum and 0.062001 mm RMS deviation. The maximum sword discrepancy was 0.000829 mm.
- The tighter 0.1 mm whole-body limit failed on lower legs. Recorded the result and kept a 1 mm bound for those points and 0.1 mm for pelvis, hand and sword. Negative controls rejected a substituted jump, missing samples and a 20 mm hand offset.
- The packaged arm probe still passed 72 ticks and rejected 288 duplicate commands. The skeletal test covers sampled transform playback only.

## 21. Energy audit and sustained load

- Each physical tick now accounts for changes in kinetic and potential energy, motor work, the guide, the floor, the external push and numerical work from the rods and gravity integration. A reverse pass reconstructs axial rod impulses. Independent momentum and endpoint work tests passed in Release and AddressSanitizer.
- Ran actionfigure-audit with 2,400 ticks per row at 240 Hz on an AMD Ryzen 5 7600X, Windows build 26100, x64 Release. The six simultaneous loaded walkers took 168.4 µs median, 250 µs p99 and 444.6 µs worst in this run. The unloaded group took 134.8 µs median, 221.9 µs p99 and 797.5 µs worst. The illustrative 767 µs budget was missed once unloaded and zero times loaded.
- Each group had 14,400 supported body ticks. Maximum absolute work residual was below 2e-15 J/kg per step. Timings include sampling, integration and diagnostics on one CPU thread. They exclude rendering and host overhead. No hard real-time guarantee is inferred.

## 22. Step refinement and failure handling

- On a numerical rejection, offline trials can restart from the initial pose at a finer fixed rate up to four times, with a 2,000 Hz ceiling. Invalid inputs and discontinuous goals fail directly. Each attempt resamples its starting velocity, preserves frame times and submits one push at frame 30. Both front ends report the accepted tick count.
- All 36 assisted trials ran at the initial rate. All 36 unassisted cases and 36 unassisted cases with a lateral 0.1 m/s kick completed in native and WebAssembly with zero guide force. A replay from the accepted rate reproduced the exported poses and forces. All 432 walk-speed combinations completed.
- Unassisted rigs can tumble, with deviations up to 6.17 m in stress tests. Turning every motor off resulted in 30 rejected non-human pileups in the 36-case passive sweep. No partial clip was published. A successful solve does not imply balance.
- All 16 native suites passed in Release and AddressSanitizer. Prettier, 59 Node tests, the browser scenario and 36 fresh GLB exports passed.

## 23. Blender physical trials

- Added an explicit File → Import → ActionFigure Physics Trial operator. It runs only the selected local executable with bounded output, timeout and checked arguments. The GLB importer cannot launch a worker. The physics importer checks the entire response before creating an editable armature and separate Action.
- Blender 4.5.3 LTS passed all 36 GLBs, all 36 matching native trials and both original 12-clip routes. The worst sampled endpoint differences were 0.005254 mm through GLB and 0.005043 mm through the direct physical route. The rollback and no-executable checks passed. Rebuilt the add-on ZIP.

## 24. Packaged live host intervention

- Added a second Godot extension for the sword walk. The build-time planner emits reference targets. The game links the runtime, simulation, model and native Godot bindings. An independent control and a disturbed human advance at 250 Hz. Space applies a new kick and R resets the comparison.
- Both project and exported Windows game passed rollback from tick 24, including 246 repeated steps and 1,080 rejected invalid calls. Twenty additional randomized packaged runs and 384 native kick timings and magnitudes passed. A representative impulse of 3.420851 N s at tick 159 caused 1.8177 mm peak chest separation with support for all 270 ticks.
- Reviewed history ownership, momentum, work and exact replay within one process. For two solver calls plus readback the representative p99 was 41 µs and worst was 119 µs. The comparison uses a solver-owned ground plane. Window controls and drawing callbacks were exercised headlessly.

## 25. Authority transfer and recovery

- Added a one-axis, two-mass interaction with named response owners. An accepted interval alone can change the owner. Host reports are reconciled against the reference law, including energy, impulse, event count, velocity and position. A stale or incompatible report leaves the previous state intact.
- Reproduced the chapter 27 capture at 0.25 m/s, 1.5 N s and 0.75 J loss. Tested a host-owned impact at tick 84, changed loading before handback, then release under core ownership. Restarts on either side gave identical results. A duplicate internal impulse failed despite conserving total momentum.
- Checked the undamped 0.05 kg reduced-mass mode at 240, 480 and 960 Hz for a physical second. Phase and energy checks passed along with a dissipative negative control. Release and AddressSanitizer passed. This tests a local handoff protocol. A separate game engine has not assumed full-body contact ownership.

## 26. Reach, capacity and door events

- Added arm inverse dynamics and a checkpointable latched-door reference. Key-side evaluation distinguishes the force before and after frame 84 without consuming the capacity change twice. Integration splits at each load or capacity change.
- Release and AddressSanitizer reproduced the loaded hold, 7.903 versus 8.780 N m peak elbow demand, the 0.32525 N m shoulder shortfall and 24 versus 21.5 N s requested and delivered handle impulses. Separate samples gave instantaneous hinge accelerations of 3 and 1.667 rad/s². The reference does not model a subsequent door swing.
- A 5,000-case timing sweep gave a maximum impulse difference of 3.53e-12 N s. The tests also detect rounded timing and dropped events.

## 27. Material history and air loading

- Added a tension-only yielding strap with accumulated permanent extension, rupture time, work and dissipation. Tested checkpoint restoration, a momentum-preserving two-piece split, aerodynamic drag on either side of a triangle and a hinged rectangular cape at two resolutions.
- Release and AddressSanitizer showed 200 N versus 50 N at the same 10 mm extension after different histories. The rupture interval carried 2.4375 N s. Both cape grids gave 0.12 kg and 4.608 N. The angular difference at one second was below 0.001 rad. The cape uses a single swing coordinate and surface integration.

## 28. Frame calibration and spinning tool

- Added frame composition and inverse transforms with separate treatment for axial and polar vectors. The chapter 29 calibration checks a moving parent, reflected basis and lateral grip marker.
- Tested the chapter 10 tool with an unwrapped rotation, grip velocity, panel sweep and capture. The sweep located contact between 0.453953132092 and 0.453953132150 s, before the 24 fps corner sample. No-turn and longer-flight controls cleared. A pin left 18.035 J of kinetic energy. A weld required an extra 1.68094 N m s couple.
- Release and AddressSanitizer passed. A bounded search can return unresolved. Such a result cannot certify clearance.

## 29. Interactive Mechanics lab

- Studio now plots two-hand catch, latched door, loaded reach, yielding strap and hinged cape experiments. The time cursor shows three channels at each sample. The parameter slider recalculates the trace in the C++ core. The native actionfigure-scenarios command reads the same parameter and emits CSV.
- All five native experiment tests in the scenarios suite passed in Release and AddressSanitizer. Across 28 traces and 10,164 values the maximum native-to-WebAssembly difference was 1.43e-14. All 65 Node tests passed without skips. The offline browser test covered each plot, the simultaneous catch result and 121-row CSV export.

## 30. Editor transition review

- A worker cancellation could redraw a newly selected take with the old rig's visual objects. Deferred that redraw when a take swap is already about to rebuild the scene. Added a root-motion control in the Physics tab.
- The offline browser test now toggles the payload on a completed trial, changes root motion, reopens an unrelated saved rig during physics playback, checks the resulting export and then exercises rapid rig changes. It passed along with Prettier and all 65 Node tests.

## 31. Timeline and delivery checks

- Made the last physical sample accessible to scrubbing, stepping and non-looping playback. The cursor, numeric readout and displayed state now use the same sample index. Authored loops retain the distinct 0–119 key range. Chrome verified the physical 0 → 120 → 0 boundary with loaded feet.
- Final Windows Release and AddressSanitizer each passed 21 CTest suites. The isolated authoring build passed six suites and the runtime build passed eight. All 65 Node tests passed without skips. Rechecked formatting, browser interaction, GLB validation, application startup and the 36-case native rendering pass.
- Rebuilt the add-on and retested both routes for 12 authored and 36 physical clips in Blender. Rebuilt both Godot native extensions and reran all three probes in the project and exported Windows builds. Arm, baked leap and live intervention passed.
- Packaged the native Physics Lab, offline Studio, seven command-line tools, sample Blender project, add-on, guides and 48 GLBs. Verified all 67 entries, including a byte comparison of all source files.

### Scope against the supplied milestones

| Design area | Evidence in this build | Remaining limits |
| --- | --- | --- |
| Chapter 65.4, steps 1–3 | Reference lift, crank retargeting, checked GLBs, loaded arm, stale reply rejection and separate Blender Actions | Six predefined rigs and a compatible skeletal clip profile |
| Chapter 65.4, step 4 | Packaged Godot arm, sword leap and live kick. Unreal standalone DLL helper passed 32 sessions | Unreal Engine and its build tools were unavailable. In-engine and packaged Unreal runs remain unverified |
| Chapter 31, reference and delivery | The diagnostic scenes cover frame conversion, timing, capacity, load, catch, transfer, rotation, material history and wind. Both standalone front ends use the same C++ trial adapter | The reference cases are scoped models. They do not establish anatomical accuracy or arbitrary asset compatibility |
| Chapter 31, interaction and continuation | Live core-owned contact in Godot, checkpoints, measured reactions, work accounting and a one-axis host handoff test | Full-body host-owned collision transfer and hybrid solver coupling remain unverified |
| Chapter 31, extensions | Independent six-body timing, yielding strap, momentum-preserving separation and a hinged panel | General cloth, coupled crowds, network synchronization, unrestricted rig authoring and cross-engine determinism remain outside the verified build |

The supplied design files were left unchanged. Generated packages and engine exports stay local. The editor HTML, source, command scripts and tests are tracked.

## 32. Studio entry points and Godot priority

- The screenshot showed the unbuilt HTML template at apps/studio/index.html. Moved the build input to studio.template.html. Both index.html and apps/studio/index.html now open the checked-in standalone editor, including in file mode with no server.
- Chrome opened both entry points, verified the styled grid, all six rig controls and live playback, then ran the full editor regression. All checks passed offline.
- Godot is the primary engine target. Unreal is parked for future consideration and excluded from this phase and subsequent acceptance checks.

## 33. Editable muscle routes and forward simulation

- Added value-owned muscle definitions, presets and an optional routing point, body-bound compilation, exact activation history, tensile loading and signed work accounting in BodySession. The motor, muscle, guide and floor ledgers are separate. Studio's WASM boundary validates and copies the entire optional route array before committing a take.
- Independent review checked 1,620 routes using finite differences and virtual work. Fixed cross-skeleton binding, stale initial activation and interval averaging of the force. The old endpoint rule overestimated the first active impulse by 96.6% at 240 Hz and a 40 ms time constant.
- Release and ASan passed muscle, muscle_session, physics and preview. All 12 walk variants reproduce the inactive baseline exactly. The active knee changes peak positions by 1.46–3.26 mm. Seven WASM tests cover fitting, guided attachments, malformed edits, save/reload and loaded and unloaded movement. These are cable actuators with an acceleration limiter, not anatomically calibrated tissue.

## 34. Author muscle attachments in Studio

- Physics → Muscles now supports presets for all six rigs, adding and deleting routes, editing segment fractions, fitting rest length, optional guide placement and setting active and passive parameters. A projected line and three colored sites follow the posed figure. Changes go through the existing history and save/load path.
- Reviewed the live Chrome screenshot. The off-line browser regression exercised a sword leap, live force readings, rollback, undo/redo, save/reopen, adding and deleting a new route and the elephant trunk. Measurements start after the first completed step. Formatting passed.

## 35. Free walking, contact feasibility and disturbances

- The original authored poses required ground pressure outside the planted pads during most biped strides. Planned a periodic horizontal shift and biped yaw correction from centroidal moments, refit fixed-length legs, flattened toe support, and shortened the crocodile swing to keep at least three pads in stance. The prior-cycle secant initializes the first step. The preview keeps the original authored take intact.
- Split slower pressure feedback from limb tracking. Biped swing feet aim toward the capture point. The internal motor projection still removes net force and torque. Ground reactions are determined by unilateral contact. Fixed a friction iteration stall by centering redundant pad/toe shear at zero axial slip. A trial still rejects any contact that fails the existing physical checks.
- New substep audits replay each walk from the planned reference and check conservation, contact work, friction cones, zero guide impulses, and exact agreement with the published samples. All 12 default free walks support 120/120 intervals. Maximum observed stride error 0.594%, sampled loaded-foot path 7.04 mm, trunk or hip deviation 16.13°. No quality thresholds were loosened. A separate 24 trials applied ±0.1 m/s chest kicks at 25% of the walk and retained at least 95% support.
- Windows Release passed 24 suites and Node passed 78 tests. WASM also exercised active knee muscles through 12 free walks and 24 assisted jumps and turning leaps. Kicks, low friction and extreme edits can still cause falls. The solver does not guarantee recovery from arbitrary disturbances.

## 36. Godot Muscle Studio

- Godot 4.4.1 is now the main interactive engine host. Added a live two-view character editor, isolated reference and edited sessions, 0–32 named muscles per rig, route controls, replay, scrub, camera and a chest impulse. Default is the unassisted human sword walk. The runtime reads validated bounded goal assets and simulates each step with BodySession.
- All six species exchanged muscle profiles between Studio and Godot. The project and Windows release both passed 24 variants and 9,040 live steps at 250 Hz, the editor interaction suite, 246 steps of exact rollback and 1,080 invalid requests. Reviewed an OpenGL screenshot and repeated both exports after the solver changes. The packaged assisted kick test recorded a 16 µs single-step p95 and 32 µs paired p95 on this machine. This excludes rendering.
- This host accepts muscle definitions for the selected rig. It does not import arbitrary Studio pose tracks. Physics owns its level floor. Environment collisions are not transferred between Godot and the solver.

## 37. Compare authored takes and protect frames

- Studio Review stores a reference take A and editable B per rig. The ghost view compares authored poses at the same phase, reports joint displacement, marks changed steps, and supports explicit acceptance or an undoable revert. Save/reopen retains the reference, approval and an optional protected authored pose or contiguous range.
- Protected steps are checked across interpolated keys. Flat tracks may acquire boundary keys. Changes that move protected poses are rejected. A revert must restore the exact reference. Simulated frames are kept separate.
- Two isolated browser passes and the normal offline paths passed. Reverting reproduced the reference GLB byte for byte. Reviewed the laptop layout and reran the 78 Node tests. The full 24-suite AddressSanitizer build also passed after phases 33–36.

## 38. Share the airborne launch plan with engine adapters

- Moved angular momentum planning out of the preview adapter into af_planning. The engine goal generator can now use the same flight integration and timing as the standalone editor.
- Reviewed the public boundary and rejected mismatched travel or duration before publishing a launch. The Release jump test passed all 72 trajectories, including exercise of the new invalid-duration rollback guard.

## 39. Timed muscle excitation

- Added normalized onset and release to each route. Start and Release in Studio use percentages of the played clip. Response time stays in physical seconds. Old profiles default to excitation throughout the take.
- Split a solver tick at command boundaries and across the cycle seam for exact first-order activation and interval-mean active tension. Passive spring and damping remain independent. The tests cover short pulses, substep partitions, retimed clips and rejection of invalid windows without mutating the current take.
- Release passed 24 suites. Individual optimized and ASan muscle tests passed. All 79 Node tests and the offline Chrome suite passed, including duration scaling, editor rollback and saving timed pulls. Rebuilt both the standalone HTML and the 48 validated GLBs.

## 40. Verify every physical export in Godot

- Added the 12 free walks to the 36 existing physical GLBs. All 48 pass Khronos validation. The Godot 4.4.1 project and exported Windows player each consumed 5,808 samples and compared 213,928 world points to fresh native CSV. Every clip, prop and leap orientation passed. The largest difference was 1.527 µm and RMS was 0.198 µm.
- Default rotation playback lost up to 1.818 mm near singular joint orientations. Added a Node3D adapter that keeps the imported quaternion values and times, applies them to the quaternion property, and preserves the source clip. The unmodified sword leap remains a separate guard. Swapped motions, the wrong guide mode, a truncated reference and a displaced tree were rejected.
- Independent final balance review checked 5,040 unassisted simulation steps. No steps lacked support. Ground force ranged from 0.409 to 1.474 body weights. Peak link error was below 1 nm. Maximum accumulated slip at a loaded contact was 7.034 mm. Per-kilogram linear and angular impulse and energy residuals were under 2 × 10⁻¹⁵ in SI units.

## 41. Live jumps, turning leaps and timed profiles in Godot

- Added 24 airborne motions with an exact fixed simulation interval per clip. The live menu supports a standing jump and 20° turning leap for each loaded or empty rig. Ground assistance stays on for jump preparation and landing because unassisted landings were unreliable. Ballistic flight has zero guide and zero floor force. The user can still choose the balance mode for walks.
- Added the timed excitation fields, selected-window indicator and first-active-route selection on profile import. Generated six editable examples and verified them through both Studio and Godot. All six free walks with active pulls and props completed 2,260 Godot steps. A previous dinosaur rejection now passes with either sign of a 0.05 m/s kick, both empty and loaded, with and without 30% knee excitation.
- Project and packaged checks passed 24 walks (9,040 steps), 24 jumps and turning leaps (8,640 steps), all 48 editor configurations and the rollback test. Flight lasted 0.173–0.457 s. Worst landing heading error was 0.879°. Reviewed rendered human and dinosaur views and the muscle dialog. The latest core passed all 24 Release and 24 ASan tests, seven isolated authoring tests and eight isolated runtime tests.

## 42. Windows distribution and host review

- Made Godot the first application in the packaged instructions. Included the live player, matching PCK and extension, engine notices, six timed profiles, the offline Studio and both fixed launchers, native Lab and tools, the Blender add-on and project, 12 authored clips and 48 physical clips. The package writer verifies every file against its input and produces a SHA-256 sidecar.
- Blender 4.5.3 tested all 60 clips by GLB import and again through native generation. The Blender test now maps free walks to the unassisted controller. Each bake had its own Action and left the original intact.
- Verified all 93 archive entries and ran the extracted Godot motion and profile tests, the 36-case native matrix and rendering check, and Chrome's full editor test. The release and checksum are local outputs under out. Source, the standalone HTML and verification scripts are versioned.
- This delivery covers the six built-in characters on a level solver floor. It leaves unrestricted anatomical rig design, coupled environment contacts, reliable free jump landings and arbitrary disturbances as open research and engineering work. The supplied design references remain unchanged.

## 43. Free takeoff, ballistic flight and landing

- Reproduced the original failures with a half-second standing hold. Only 6 of the 24 unassisted jump and turning leap trials met the landing tests at each of two simulation rates. Implemented a bounded, banded least-squares projection of the full trajectory with fixed stance feet and free torso motion. The runtime uses internal motors, gravity and unilateral frictional contact. Planning loads never enter the simulator as external impulses. Timed muscle commands relax after a finite action.
- All six empty and loaded skeletons now pass both actions at the nominal and doubled rates, 48 trials in total. The native test reconstructs motion, impulse and work at every step. It requires one clear flight, no non-foot impacts, heading error under 0.1°, horizontal landing error, slip and drift at most 1 mm, and peak vertical load below five body weights. All 25 native Release tests passed.
- Independent maths review compared 17,280 derivative blocks and checked substitution in the band solver. Fixed and regression-tested a vertical toe with undefined heading. Independent physics review extended the hold to two seconds. Maximum measured load was 4.15 body weights and maximum accumulated loaded slip was 1.59 µm. These are animation fixtures on level ground.
- Rebuilt the offline editor. All 115 Node tests passed, including 72 GLB round trips and 72 native comparisons. Between MSVC and WASM the free jumps differed by at most 0.143 µm at markers and 0.000035 N/kg in vertical force. At first touch, pad identity can vary when total load is below one millionth of body weight. The test checks floor proximity there and preserves the original assisted and walk tolerances.

## 44. Unassisted jumps and landing holds in Godot

- Godot Muscle Studio now offers both balance modes on every motion. An unassisted jump or leap continues to integrate the live body for a half-second after the action. A separate timeline strip and center of mass drift and speed readings make the hold visible. Saved profiles use the original action duration.
- The project and Windows player passed 72 editor configurations, 9,040 walking steps, 17,280 jump and leap steps and 3,324 unassisted hold steps. Both passed a further 48 profiled jumps and leaps with opposite lateral kicks at the apex. These checked 23,928 steps, prop tips, velocity changes, support and replay after restoring a hold checkpoint. Worst hold drift was 8.647 mm.
- A separate maths reviewer measured an acceleration residual below 4.2 × 10⁻¹⁰ m/s² including three-axis impulses and active muscles. The physics reviewer verified 144 trials, including 71,784 ticks with zero guide work and no body or prop contact. The longest observed baseline drift was under 18 nm. Shortened spacing in the hold readout after reviewing large displacements.

## 45. Physical clip delivery to Godot and Blender

- Generated and validated 72 GLBs covering all six characters, both prop states, both assistance settings and all three motions. Added the free jumps and turning leaps to the package, both Blender paths and the independent Godot reader. Tightened the landing guard to require a loaded foot. A mislabeled assistance mode and a mismatched GLB were rejected.
- Godot 4.4.1 compared 320,892 points at 8,712 keys in both the project and Windows player. Peak error was 1.527 µm and RMS was 0.197 µm. Blender 4.5.3 verified all 72 GLBs and all 72 native bakes. The respective maxima were 5.466 and 5.899 µm.
- Independent maths review reconstructed all hierarchies in double precision and measured 0.462 µm maximum tip error over 4,356 samples. Clarified pelvis displacement versus COM travel in logs. Independent physics review found zero guide and final foot support for every free flight. Between exported keys the interpolation probe observed up to 1.41 mm link deviation on free jumps and 7.03 mm on one assisted crocodile leap. The accuracy claims apply at keys.

## 46. Transfer the load to Godot in flight

- Added Drop at apex to the Godot editor. The middle tick is the planned apex. Actual peak height can occur up to two ticks later in the default trials. A successful release removes exactly one mass without resetting the body or muscle history. Grounded, duplicate, assisted and stale-target operations are rejected. The editor uses a scrubbable ballistic sphere for the loose load.
- The separate host trial gives a GodotPhysics3D RigidBody3D exclusive ownership of each released mass. The project and packaged game both verified all 12 host landings, a maximum 26.158 mm transient overlap with the plane, 0.101 mm settled error and 0.00000053 N·s/kg impulse discrepancy accounting for the observed reporting delay. A point load carries no intrinsic spin. The rig and free load do not collide with each other.
- All 26 Release tests passed. The original 25 suites passed under AddressSanitizer, followed by the new release test under the same instrumentation. Independent maths review measured split energy residuals below 5.5 × 10⁻¹⁵ J/kg. Physics review ran 216 cases with early, planned and late releases, profiles, kicks and checkpoint replay. All holds retained support. Peak hold drift with disturbances was 15.30 mm.

## 47. Reopen live Godot takes

- Added Open take and Save take with a bounded, versioned JSON format. Saves include the active motion digest, exact muscle data, load, guide, current tick, chest events and release choice. Reopen checks the clock and asset and replays through the requested tick on independent bodies before publishing. The editor now frames the released sphere and aligns both comparison cameras while paused.
- All 72 variants reopened with identical state at the end of 29,644 simulation steps. Rejected altered digests, duplicate events and an impossible impulse. Verified six packaged example takes with profiles, kicks and apex releases. Rendered human and crocodile comparisons. Selected the first excited muscle on open after reviewing the rendered results.
- Independent maths review exercised 312 partial reopens and verified 7,668 projected payload frames. Independent physics review repeated 48 disturbed trials, comparing 37,368 states and measurements across corrections and verifying no support loss during 6,648 hold ticks. Both the Release and full AddressSanitizer runs passed all 26 suites. Reproducibility is scoped to the same build and assets.

## 48. Coupled motion, delayed inputs and packaged workload

- Added three repeatable Godot checks to the project, exported player and extracted-package verification. Each of 36 unassisted motions recovered a 12-tick-late input by restoring and replaying. They matched the uninterrupted histories and measurements at 16,052 ticks. Speculative ownership changes stayed pending and each of the 12 corrected releases was delivered once. An invalid finite correction originally consumed the prediction's checkpoint. The adapter now retries on a separate owner and publishes only after the entire replay succeeds. Oversized and in-range impossible corrections have dedicated rejection tests. This is a local delayed-input test.
- Paired an empty and a loaded body with a spring for each rig and action. All 18 pairs completed 8,242 paired ticks, with at least 5.54 mm response on both sides compared with independent controls. Worst hold drift was 2.00 mm. Peak discrepancy relative to initial spring energy was 6.38% using particle endpoints and 0.057% using positions centered to match midpoint impulse work. These tests cover a weak, explicitly coupled spring. They exclude body-to-body collision.
- On a Ryzen 5 7600X, the Windows player advanced 72 independent sessions, 2,652 particles and 720 muscle routes through 46,176 body steps over 600 host intervals. The serial headless median was 2.326 ms, p95 3.092 ms, p99 3.581 ms and maximum 3.854 ms. The project run missed the 4 ms target on two intervals, with an 8.472 ms maximum. Rendering and collision between characters are excluded. The measurements describe the sampled workload only.
- Independent maths review verified every host deadline and the correction counts. Independent physics review measured pair acceleration residuals below 2.51 × 10⁻¹⁰ m/s² and verified a second correction delay of 25 ticks. Three faulty coupling controls failed as expected. Browser review passed all 115 tests and the offline editor regression. All 72 regenerated physical GLBs remained byte-identical.
- The shipped scope covers the six authored rigs, the level solver floor and the specified host tests. General rig design, arbitrary mesh import, coupled production environments, muscle-only control, real network transport and broad material models remain outside this evidence. The supplied design documents are unchanged.

## 49. Drive all six bodies using tension alone

- Added an unguided muscle-only branch to the shared solver. The planner requests a balanced impulse field. Three opposing pairs per rod recruit bounded nonnegative tension in a moving hip/chest frame. Each site sends its reaction back to the body. A held load adds one synthetic grip transmission. Exact 2 ms activation dynamics, a half-link offset and a per-channel cap of eight unloaded Earth weights are engineering choices for these animation rigs. They are not anatomical measurements.
- Kept authored muscle routes separate. The generated bank keeps activation in value-owned session state and reports interval tensions, impulses, saturation and work. Motor work now comes from the specific motor command. Both the guide and direct motor paths stay off in muscle-only trials. The controller can still use pose references and foot placement feedback.
- A sustained trial exposed a loaded cheetah instability after the first stride. Enabled swing-foot feedback on quadrupeds in the new mode. Added five-cycle walks, empty and acting jump and leap holds at two rates, per-link residuals, a moving-attachment work check and weak, passive, invalid and deactivation cases. Fixed the zero-command branch to bypass stance division and allow residual tension to decay.
- All 29 Release and 29 AddressSanitizer suites passed. Rebuilt the offline HTML and passed 115 JavaScript tests. The independent maths reviewer exercised 12,000 randomized calls with worst normalized virtual-work discrepancy 1.03 × 10⁻¹². The independent physics reviewer reconstructed 111,480 powered steps, with worst unexplained transverse impulse 8.28 × 10⁻¹⁶ N·s/kg. Default trials had zero saturation, motor work and guide work. Removing capacity changed COM by at least 22.97 mm within 0.1 s.

## 50. Make muscle-only motion the default in Godot

- Added the Drive menu, editable tension scale, side-by-side reference, interval diagnostics and a version 2 take format. Version 1 motor takes still load. The six generated example takes combine the new drive with a timed custom muscle, midair chest impulse and a released payload. Added an optional continuous walk clock for live hosts. The single-cycle editor timeline still rewinds at its loop boundary.
- In both the Godot 4.4.1 project and Windows release, 36 cases took 34,564 steps including five continuous cycles per walk and 3,324 hold ticks. Peak activation was 63.891% and peak walking point error was 3.211% of nominal height. Both builds reopened 36 muscle takes and 72 older motor variants and passed the release and host integration tests. Checked the rendered human, crocodile and elephant layouts.
- Independent maths review compared 7,623,756 channel samples against the integrated activation law. Peak discrepancy was 2.2 × 10⁻¹¹ N. The physics reviewer tested 69,128 disturbed ticks at 80% and 100% strength and 289,280 continuous walking ticks over 64 cycles per walk. All retained zero motor and guide work. Both reviewers noted a discrepancy between reported route count and the samples at startup and release. Fixed the API to return only the last completed interval, including the released grip for one tick, and added startup, branch, release and restore tests. Reran the project and exported player.

## 51. Deliver muscle-only trials to native, WebAssembly and animation hosts

- Added Muscles in Windows Physics Lab, Muscles only in offline Studio and Blender, and `--muscles`, `--capacity` and `--matrix --muscles` in the CLI. Stored Studio drive mode and capacity alongside existing take settings. The preview reports sampled interval tension, activation, saturation and work. CSV and GLB preserve their existing motion formats. Added 36 muscle-only examples to the 72 motor examples.
- Passed native Release tests, targeted AddressSanitizer preview, desktop and both matrix checks, 158 JavaScript tests and the offline Chrome exercise including save, open and export. All 108 GLBs passed glTF validation. Godot project and exported player each compared 481,338 points at 13,068 keys with peak error 1.527 µm. Blender 4.5.3 checked the 108 imports and 108 native bakes with maxima of 5.466 and 6.275 µm.
- Independent maths review reconstructed all 160,446 muscle-only points and 2,178 prop tips. Worst GLB marker error was 0.421 µm and tip error 0.426 µm. Four native/WebAssembly crocodile contact flags disagreed near separation at total floor loads below 0.000164 N. Physics review found zero motor or guide work for 36 kicked trials at 80% force. At 1% capacity, collapsing trajectories could differ by 0.491 m between builds. At zero, 27 trials were rejected and nine fell. Cross-platform agreement is for nominal settings. Fixed a desktop mode switch that reset the user's strength setting.

## 52. Inspect activation and locate the first limiting channel

- Added a Godot Drive monitor with per-joint bars, six tension and activation readings, one local channel or joint capacity reduction, a global 1–50 ms response control and a first-limit seek button. The first accepted interval with a missed request records supporting pads and the largest mean force shortfall. It distinguishes static force from lag for this allocation. A different distribution of effort may still be feasible. A version 3 take stores nondefault conditions and replays the monitor from inputs.
- All 36 Godot condition edits, grip releases, reloads and prior UI suites passed the project and Windows player. The native tests now compare a true cold start by copying the state before advancing. All 30 Release and AddressSanitizer tests passed. The separate physics review reproduced 3,580,956 channel tensions within 1.46 × 10⁻¹¹ N and 72 cold-start failure classifications. All 36 disturbed runs replayed exactly and all 12 loaded flights released successfully.
- Independent maths review isolated 495 false alerts at disabled directions caused by projection roundoff. Added a 10⁻⁹ N threshold for reporting, leaving applied forces unchanged. All 7,740 single-channel ablations and 10,000 randomized calls passed recheck. Added a cold human hip regression. Rebuilt the player and offline HTML and repeated the Godot, native Release and 158 JavaScript tests after the diagnostic change.

## 53. Export drive histories and check live host interaction

- Added **Export CSV** for the monitored joint. A separate session replays each interval with the original condition, custom profile, chest impulses and release. The CSV records whole-body drive work, support, saturation and six selected channel pairs. A detached grip leaves blank channel fields after its final loaded interval. Checked every row against the live comparison for 36 motions, including disk readback. Both builds accepted seven example takes. The weak ankle walk opens at the largest point difference, 74.22 mm at tick 141. The first capacity limit is left ankle +X at 0.112 s.
- Repeated the 18 coupled pairs, 36 local rollback trials and 72-body workload with muscle drive. All 24 released payloads landed under Godot ownership. The exported Windows run advanced 46,176 muscle-driven steps with 16,200 channels across 600 serial host intervals. Median interval time was 2.524 ms, p99 was 3.714 ms, and two exceeded 4 ms. This is a headless measurement on one machine. The three affected native AddressSanitizer suites also passed after the diagnostic threshold change.
- Independent maths review integrated all 75,972 available channel pairs for 16,484 rows and verified 22,932 post-release blank pairs. Physics review measured coupled acceleration residuals below 2.50 × 10⁻¹⁰ m/s² and verified 36 additional corrections delayed by 27 ticks. Both reviewers reproduced the weak ankle example. The 270 ticks retained support, 57 intervals reached a limit, and both guide and motor work remained zero.

## 54. Author continuous muscle-driven walks

- The Godot walk editor now offers one to five consecutive cycles. It preserves velocity, activation and foot placement through each boundary. The camera travels with the plan, each custom excitation strip repeats at its authored phase, and an impulse stays attached to its absolute tick. Duration edits replay both sides independently and refuse to discard later impulses. The editor only resets the simulation at the end of the chosen run. The host API continues to support up to 64 cycles.
- Extended the CSV and time controls to the full duration. Live take version 4 stores the cycle count and exact condition. Versions 1–3 remain readable. The UI checks five-cycle replay and export for 12 empty and acting walks, totaling 22,600 steps. The shortened-take test preserves a fifth-cycle kick. Invalid and mismatched durations are rejected.
- Independent maths review exercised all 48 combinations of two to five cycles with and without loads, 63,280 custom activation intervals, 840 camera and clock checks, and 18,080 CSV rows. Physics review verified 48 stride boundaries and 24 opposite kicks with zero motor or guide work. All 22,600 ticks retained foot support. The largest final horizontal travel error was 3.021 mm. All 13,548 states sampled after reopen matched exactly.
- The delivered controller uses generated muscle routes on the six authored point-mass rigs and a level floor. The experiments do not establish anatomical muscle strength, general mesh or arbitrary physical rig authoring, obstacle negotiation, arbitrary contact environments, or a network transport. The supplied design documents are unchanged.

## 55. Exchange editable muscles across all four editors

- Promoted Muscles to its own Studio inspector tab with a direct switch to muscle drive. Studio and native Lab now expose per-channel force and activation, local channel reduction, global response and the first exact limiting interval, including ticks between displayed samples. Lab has a Route, Pull and Drive editor, per-rig drafts and a worker-owned copy of each request. Blender has editable scene properties, route fitting, load and save, and native physical bakes. All four hosts accept the same named version 1 muscle arrays. Blender also imports supported physics controls. Full live takes, offline previews and baked Actions retain different host-specific capabilities.
- Added native presets, profile import and local conditioning to actionfigure-physics. The adapter bounds files to 1 MiB, rejects duplicate keys and deep nesting, validates a full candidate and uses an exclusive sibling file for replacement. Vendored nlohmann/json 3.11.3 with its MIT licence. Covered six Unicode round trips, wrong rigs, failed writes, collapsed segments, explicit slack, active pulls, malformed and oversized files.
- Independent maths review reconstructed 2,987,280 tensions within 2.91 × 10⁻¹¹ N and checked 305,160 CSV rows across two matrices. The 24 first limits included 23 between samples. The most weakened loaded cheetah leap was rejected by both builds. Trajectories can diverge after saturation. Fixed Blender retaining a removed grip and added an unload test.
- Independent physics review checked 36 edited trials and 14,400 guided routes. All pulls changed the trajectory. Peak link error was below 10⁻⁹ m. Maximum net cable impulse was 4.56 × 10⁻¹⁵ N·s. The reviewer found near-zero spans that passed topology checks. Native, Lab and WebAssembly now test route geometry before accepting an edit.
- Passed 159 JavaScript tests including 108 native comparisons, Chrome offline editing and export, 36 custom Blender bakes plus both motor modes, native editor rendering, the Release walk, landing and matrix suites and targeted AddressSanitizer runs. Reset the browser fixture before coordinate picking so a physical preview cannot change its camera.

## 56. Calibrate regional muscle routes on the six example rigs

- Added Load anatomy and an editable capacity estimate to Godot, Studio, Windows Lab and Blender. The C++ model fits 89 routes on unloaded bind poses. The estimate uses assigned point-mass shares, fibre length, pennation and fibre stress. Each profile stores the applied force. The initial one-percent left knee pulse demonstrates the result. See README for assumptions and source. These are illustrative custom actuators. The locomotor controller retains its independent antagonist pairs.
- Candidate profile edits in Godot now replay on a separate body before replacing the edited side. The live project and exported Windows player each passed 36 anatomical motion and load combinations, 16,484 steps and exact take replays. Smallest maximum left ankle change was 0.178 mm. A rendered estimator test applied half the stress and measured half the capacity. All 166 JavaScript tests and offline browser exercise passed. Blender checked 36 calibrated and 36 manually edited bakes plus motor trials. Lab exercised four 36-case matrices.
- The independent maths reviewer identified posture-dependent strength differences in 34 of 36 bilateral pairs. Each now shares its average fibre length while retaining side-specific slack. The reviewer verified the corrected symmetry and checked 10,000 randomized estimates. Independent physics review found the two biped forearms collinear with their hands. The revised wrist routes cross the elbow. All 64,080 derivative and leverage checks passed with minimum moment arm 0.081 mm and maximum derivative error 3.42 × 10⁻¹¹ m.
- The physics check covered 51,048 Godot ticks with the knee example and simultaneous low activation, including three strides, flight and landing holds, with peak hold drift 0.182 mm. Every isolated full-excitation test hit the custom drive acceleration limit. The nominal estimated capacity can exceed the delivered force. The six illustrative bodies and their level-floor tests do not establish measured anatomy or real animal performance.

## 57. Check calibrated animation as baked data in both hosts

- Generated six reusable Studio profiles and 36 additional GLBs with calibrated knee pulls. All 144 physical clips passed glTF validation. Godot project and packaged playback checked 17,424 samples and 641,784 points each. Maximum deviation from native positions was 1.527 µm. Replacing a calibrated GLB with its ordinary muscle counterpart failed the comparison. Replacing its reference too failed the independent motion-change check.
- Blender imported 144 GLBs and repeated the first import to check independent Actions. All 144 matching native bakes passed, including the 36 profiles opened through the muscle sidebar. The largest errors were 6.778 µm for GLB playback and 6.275 µm for native bakes. The 204-entry Windows package passed extraction, CLI, Godot, offline browser and desktop checks.
- Independent maths review reconstructed 160,446 points and 2,178 prop tips in the calibrated files. Maximum errors were 0.378 and 0.443 µm. Added package checks for all attachment, timing, force and drive fields. Physics review compared 8,712 calibrated and control samples. Changes began at sample 22, after 18% onset. Peak changes ranged from 0.376 to 8.830 mm. All 24 flights retained at least 179 ms of airtime. The maximum ballistic acceleration error across 1,293 airborne checks was 1.31 × 10⁻¹⁰ m/s².
- All 32 native and AddressSanitizer suites passed during calibration work. The affected anatomy and profile suites passed again under AddressSanitizer after correcting the bilateral strengths and wrist routes.

## 58. Carry continuous walks through all four editors

- Studio, Windows Lab, the CLI and Blender now support one to five continuous muscle-driven strides, matching the Godot editor's range. A single session keeps contact, momentum and activation across each boundary. The offline trial kick fires once at 25% of the complete run. Preview, timeline, CSV, GLB and Blender Action use 120 intervals per stride and one final sample. Failed edits do not replace an approved clip. Long Blender replies use a per-rig, per-cycle bound. Leaving the muscle walk resets the cycle count in each editor.
- Passed 33 Release tests, 180 JavaScript tests, the local Chrome exercise including scrubbing frame 300 to authored pose 60, and Blender editor checks on 84 bakes. Added 12 five-cycle projects and GLBs. Godot project and packaged playback each verified 156 clips with 907,426 points over 24,636 frames. Peak error was 5.758 µm. Blender checked every key of the 12 continuous GLB and native imports at 601 samples apiece. Peak endpoint error was below 10 µm.
- Independent maths review confirmed exact prefix equality for 48 shorter runs, 265,642 reconstructed positions, 3,606 prop tips and 258,000 sampled channel rows. Maximum GLB position error was 0.709 µm. Independent physics replay covered 96 cases, 141,120 ticks, 240 seams, 48 kicks and 40,320 sampled states. All retained support without motor or guide work. Peak travel error was 3.51 mm. Rejection tests included 13 malformed CLI requests.

## 59. Compare the same joint without changing the drive

- Studio, Windows Lab, Blender 0.7.0 and the CLI now share a 19-column joint trace. Each noninitial sample carries endpoint activation and the last solver interval’s mean tension for all six channels. Lab and Blender distinguish the monitored joint or grip from the edited one. Lab’s First limit seeks to the next available sample and selects the limited joint. Blender caches a single validated response and hides it when the rig or trial changes. Godot retains its full-rate trace with event and work columns.
- Passed 34 native suites and 182 JavaScript tests, offline Chrome, Blender 4.5.3 with 84 bakes and 84 trace checks, and six affected AddressSanitizer suites. The Lab check includes locked destination files and observing another joint without replacing the accepted clip. CLI tests reject unavailable points, malformed clocks and bad channels without partial output. The final browser and Release runs include the fixes from both reviews.
- Independent maths review checked 825,600 rows over 96 calibrated trials and 46 first limits, 36 between samples. An additional 48 CLI and WebAssembly runs agreed to 0.063 N. The reviewer caught signed zero in CLI output, which now uses the same unsigned zero as Studio. Independent physics review found that switching inspected joints transferred a weakness in Lab. The reviewer verified the independent selector fix and checked 34,560 rows across 144 trials. Disabled channels delivered zero force and the maximum integrated activation discrepancy in tension was 4.37 × 10⁻¹¹ N.

## 60. Keep Godot refits and failed edits consistent

- Godot fits default and edited routes on the same unloaded neutral pose as the CLI, Lab, Blender and Studio. Explicit slack is preserved. Current segment length is measured on the actual loaded or balanced pose. The original round-trip assertion conflated these two quantities on variant 12. Its replacement independently reconstructs the live path from joint positions before testing a slack change. Rebuilt the seven example takes and added package checks for all nine neutral rest lengths in the weak-ankle example.
- A new independently owned start state supports replaying proposed settings, releases, cleared impulses and timeline seeks before replacing the accepted preview. The editor checks both sides before recording a kick. Names with ASCII controls, escaped NULs and malformed UTF-8 are rejected. Both the project and Windows player passed the 36 anatomical actions, 12 late rejection tests, 72 motor takes, 36 muscle takes, 24 contact handoffs, 48 recovery trials and five-stride tests. Each baked playback run passed 156 clips with a peak sample error of 5.758 µm.
- Independent maths review reconstructed 3,762 paths to within 5.33 × 10⁻¹⁵ m, checked 108 replays, and verified 80 backslash patterns after identifying a parser that silently removed NUL. Physics review caught a queued kick persisting after an apex release failed. The corrected paused and playing cases matched fresh replay over 25,524 ticks on 36 calibrated trials. Peak free-flight acceleration error was 3.73 × 10⁻¹⁰ m/s². All 12 released first mass moments agreed within 1.82 × 10⁻¹² kg·m.
- The 72-body serial stress test preserved matching histories across all 600 frames. During concurrent verification, 14 frames exceeded 4 ms in the exported muscle-only run and 24 in the project. The two-body editor timing probe missed no deadlines. These measurements are hardware and workload specific.

## 61. Exchange editable physical takes

- Studio, the Windows Lab, Blender and Godot share the version 1 .af.json project. A bounded C++ codec and the CLI load the rig, prop, gait, gravity, keys, root travel, muscle routes, condition and physics settings as one trial. Lab keeps the last accepted simulation when a replacement fails. Blender can edit keys, trace and bake a project. Studio can adjust gravity on walks. The distribution now includes 36 editable calibrated examples.
- Godot retains its prebuilt motion targets. It checks the live subset explicitly and preserves impulses and prop drops in live takes. Lab preserves imported keys but does not have Studio's pose editor. Offline jumps and leaps require the original timing and no pose keys. A spine edit that unloaded the front feet on four quadrupeds remains a separate planning issue.
- Release passed 35 tests. AddressSanitizer passed project, profile, preview and desktop tests. All 183 JavaScript tests passed. Blender 4.5.3 exercised 84 bakes and 84 traces plus 12 keyed, retimed walks. The Godot project and Windows player exercised 108 portable live projects each, including all 12 loaded and unloaded rigs and five-stride walks.
- Independent maths review compared 947,428 joint rows over 156 projects, with peak native vs WebAssembly error 0.129 µm and excitation error 3.19 × 10⁻¹⁶. Independent physics review checked 72 trials, including 693 contact-free acceleration samples within 1.02 × 10⁻¹⁰ m/s² of gravity. The reviewer found that Studio could accept incompatible jump settings as a physical project. Open and Save now check them before replacing a rig or exporting, with editable drafts still available in Pose.

## 62. Export and play baked motion across editors

- Native Lab exports the accepted trial with Ctrl+E. The physics CLI accepts `--project take.af.json --glb take.glb`. Blender 0.9.0 adds Export Physical GLB with validation before replacing an existing file. The animation contains local translations and unit quaternions, a timed prop socket and the requested root travel. Keep the editable file separately.
- Godot's Project menu opens baked ActionFigure GLBs, including offline settings the live solver cannot reproduce. Scrub, step, orbit, fit or return to the paused live take. Each import checks the rig, prop, clock, lengths and directions and decodes only bounded inline tracks. Both the project and the Windows player passed 156 clips and 907,426 positions against the solver, with a peak discrepancy of 3.056 µm. Live, recovery, handoff, ensemble and replay probes also passed.
- Release passed 36 tests. AddressSanitizer passed GLB and desktop. All 183 JavaScript tests passed, including 36 new native clips validated through glTF Validator and Three.js. Blender 4.5.3 checked 48 exports, 12 project round trips and 84 muscle trials. Offscreen renders checked Lab at two widths and Godot across three rigs. Native Windows file pickers were not exercised interactively.
- Independent maths review compared 533,052 points and 530,400 between-sample positions, peaking at 1.77 µm and 1.74 µm. A kicked zero-gravity walk drifted out of view on ten variants. The corrected camera kept every joint and prop tip in frame over all 96 review clips. Independent physics review found GLB sample errors under 0.615 µm over 72 exports. Between samples standard interpolation can shift a loaded foot by 0.942 mm and shorten a rod by 1.410 mm in these trials. Use frame stepping for exact sample inspection. The review also led to checks for malformed rigid links in Godot.

## 63. Edit walk poses in Lab and keep the gait through torso edits

- Lab now has a Pose keys panel. Press K on a walk to edit a joint at a stride step, preview XYZ angles, then apply, revert or remove a key. The panel reuses the project, history and background simulation path. Each rig and prop combination passed create, update, reopen, export and delete checks. Tests cover a rejected knee edit, step 119, the closing sample and the 256-key limit.
- A spine key displaced the right front pad on all four quadrupeds, reaching 0.972 mm below the floor on the elephant. Physical walks now solve the two links from the edited mount to the original ankle and keep the swing and stance trajectories before planning. The free posing view still shows authored rotations. An unreachable chain fails before publication. A 180° pelvis rotation was reachable on some rigs, so the negative reach test now uses the elephant's raised forequarters.
- All 36 Release suites, 183 JavaScript tests, the offline Chrome workflow and five AddressSanitizer suites passed. All 36 original portable physical trials including the spine regression passed in native and WebAssembly builds. Blender 4.5.3 passed 12 retimed, keyed project round trips and 48 exports. The maximum endpoint error was 3.374 µm.
- Independent maths review checked 34,656 poses with 3,106 unreachable results, 85,768 leg solves and 7,212 Lab timeline samples. Peak knee error was 3.31 × 10⁻¹⁵ m. Independent physics review checked 72 three-stride walks, 12,960 supported samples and 216 seam neighbours. Peak rod error was below 1 nm. The reviewer found that the balance pass flattened toe edits even when the author keyed the toe directly. That issue is tracked separately in phase 64.

## 64. Keep toe and claw motion in unassisted walks

- The planner levels the default toe elevation while preserving a deliberate change in heading or pitch. A toe key can follow a torso edit without overriding its ankle path. A raised toe contributes no support, and the walking controller rejects plans with fewer than two support sites. The live Godot target library remains unchanged. Use a paired GLB for keyed motion. The new KeyedWalks folder contains 12 projects and 12 matching clips with a spine rotation and a toe lift at step 88.
- All 36 native Release suites, 184 JavaScript tests and the offline Chrome workflow passed. Blender checked 48 exports and 12 edited project round trips with a peak endpoint error of 3.007 µm. Both Godot builds checked all 12 keyed clips and 156 standard clips. The standalone Godot animation import probe checked 907,426 sample positions with a maximum error of 5.758 µm. Under concurrent test load, the 72-body serial muscle stress test exceeded 4 ms on 39 of 600 exported frames.
- Independent maths review identified a 155.5 mm discontinuity from a two-millionth-degree change across vertical. The nominal pitch correction now fades to zero near either pole. The same change produced at most 64.3 nm of motion over the reviewed cases. Native and WebAssembly agreed to 6.55 × 10⁻¹⁴ m over 213,928 points. Regression tests cover both sides and the vertical itself.
- Independent physics review checked 128 trials and 164,160 ticks. All 261,868 airborne toe observations had zero floor impulse. The shipped key sequence repeated over three cycles stayed within 1.63% of rig height in the probe without the extra profile. A loaded cheetah with a continuously raised and turned front claw drifted 74.67% of its height in a three-stride motor stress run and 4.06% with muscle drive. The motor stress replay used the solver directly. The editor reserves multi-stride trials for muscle drive. Sustained contact edits can still destabilize a walk.

## 65. Compile and replay keyed, retimed walks live in Godot

- A separate editor extension compiles portable walk settings and up to 256 cyclic rotation keys. The runtime consumes validated, owned targets. Project import stages both bodies and trials the custom clock before publishing. Version 5 live takes preserve the exact inputs, clock refinement, impulses and target digest. Old assets and takes still work. Portable project kicks remain outside this phase.
- Project and exported Windows checks passed 72 motion variants, 108 project cases and all 12 keyed walks. The live solver stayed within 1.565 µm of the paired GLBs across 1,452 frames and 5,040 ticks. Compiler review exercised 192 walks. Runtime review rejected 1,740 mutated assets. The exported 72-body muscle stress run exceeded 4 ms on 9 of 600 frames.
- Independent maths review caught a decimal conversion error which added 120 ticks at a clock boundary. Native decimal parsing and formatting restored exact cycle lengths in all 132 cases including both elephant regressions. Across 24,612 frames, Godot, native and WebAssembly positions agreed within 0.961 nm.
- Independent physics review checked 48 trials over 29,760 ticks and 82,765 loaded contacts. Impulse and work residuals were below 2.1 × 10⁻¹⁵ per kg. The playback clock now retains fractional time at the loop boundary. All 12 variants matched expected ticks over 2,000 host updates.

## 66. Edit cyclic poses and timing inside Godot

- Press K in Walk to select a joint and stride step, inspect interpolated angles and preview a rotation with the prop attached. Add, update or delete keys. Timing and physics controls stage the full simulation before publishing either body. Retiming maps the playhead and each live impulse to the nearest new tick at the same stride phase. A collision between events rejects the change and keeps both the draft and previous trial.
- Headless controls exercised all twelve rig and prop combinations. The project and release verify the editor alongside the keyed GLB checks. Rendered the pose and settings panels with a sword. All 36 native tests and 184 JavaScript tests passed, including the WebAssembly comparisons. The Chrome workflow passed. Blender checked 12 edited projects and 48 exports with at most 3.007 µm endpoint error.
- Independent maths review found a step-zero edit jumping to the previous seam, and a typed giraffe speed of 0.465 becoming one binary step too small. Fixed both. The retest passed 2,880 seeks, 10,506 speed and rig combinations, 43,358 typed inputs and 57 angle boundaries. Matrix reconstruction agreed within 0.248 µm over 52,320 joint positions and 0.239 µm over 720 prop centres.
- Independent physics review exercised 48 trials, 39,120 ticks, 109,846 loaded contacts and 120 retimed impulses. Maximum rod error was 1 nm. Linear, angular and work residuals stayed below 4.1 × 10⁻¹⁵ per kg. Both bipeds kept foot support at 0.699× without pushes. Three alternating 0.05 m/s lateral pushes caused 102–206 ticks without loaded feet, often with other joints still in contact. The editor now pauses on restoring draft settings as well as direct input.

## 67. Keep scheduled walk impulses in projects, takes and traces

- The edited body applies one lateral chest impulse at 25% of the entire walk. It uses the exact velocity increment in m/s times the loaded mass. A manual push on that tick adds to the same impulse. Version 6 stores the scheduled input separately. Clear kick removes just that setting, including imported values smaller than a display increment. Traces fork the initial session without moving the playhead.
- The project checks cover 12 empty and loaded variants, changed cycle counts, coincident impulses, seek, replay, CSV and malformed inputs. Additional runtime and codec probes passed 60 kick trials, 216 round trips and 156 legacy cases. Two independent reviewers checked the integrated controls.
- Physics review covered 48 trials, 35,520 ticks, 98,552 loaded contacts and 120 retimed pushes. Linear, angular and work residuals stayed below 2.2 × 10⁻¹⁵ per kg. A five-stride resize could leave the dinosaur unable to complete the run. Resizing now checks the full horizon, retries the clock for a scheduled kick and preserves the original run on failure when recorded pushes lock the clock.
- Maths review caught the default reference changing the edited body's clock on two slow crocodile trials. The edited body now selects the grid. If the reference fails there, the editor disables comparison for that run. Bare and loaded crocodiles retained 2,880 and 14,400 ticks and exact replay. All 120 Godot trials agreed with native within 0.989 nm over 1,065,220 points. WebAssembly matched all 96 standard trials. Seven slow, disturbed stress runs diverged and one was rejected. These unstable cases still need a matching build or baked clip for repeatable playback.

## 68. Bake the open Godot project to GLB

- Project → Export baked GLB uses the bounded, in-memory Studio project decoder, native offline solver and atomic GLB writer. Export root motion toggles planned travel. Rejected drafts, recorded live pushes, releases, invalid projects and invalid destinations cannot silently replace an existing bake. The live playhead and both simulations stay unchanged. A full regression exposed a read past the last edited point when the reference retained a released prop. The comparison now uses only the points shared by both bodies.
- All 36 native Release suites passed. The editor check exported 60 clips with 13,020 frames including five-stride walks, keyed walks, jumps and turning leaps. In-place and travelling poses agreed within 0.954 µm after removing planned travel. Separate tests rejected 60 invalid writes without changing the existing file.
- Independent maths review compared 24 GLBs against a fresh native export. All were byte-identical. Across 106,964 points, independent matrix composition agreed with the native samples within 0.381 µm. Godot playback agreed within 1.565 µm and Blender 4.5.3 evaluated at subframes within 2.010 µm.
- Independent physics review checked 60 exports over 38,880 solver ticks and 426,530 points. All 24 flights finished supported. Across 645 airborne samples the largest gravity error from float playback was 0.00541 m/s². The largest apparent floor penetration of a loaded pad was 1.014 µm.

## 69. Edit and replay jumps and turning leaps in Godot

- Press K in Jump or Turning leap to adjust height, prop action and mass, friction, strength or the lateral kick. Turning leap also exposes forward distance. Each character keeps separate settings for the three motions. Flight timing follows the new height at fixed gravity. A scheduled push uses a quarter of the action, excluding the live landing hold. Manual pushes follow flight phase and then elapsed ground time. The release follows the new apex. AFM3 targets carry a validated launch and version 7 takes retain the original controls and clock.
- The integrated Godot controls passed 24 edited flights, 11,940 ticks and 12 apex releases, including retiming a take after touchdown. The compiler probe covered 72 custom flights, 30,240 action ticks, 7,512 hold ticks and 3,096 invalid inputs. Native and Godot positions agreed within 0.959 nm over 320,892 samples. The codec probe passed 216 cases and 97,608 replay ticks and rejected 5,832 malformed inputs. Versions 1–6 remained readable.
- Independent maths review exercised 72 edits, 28 clock changes, 32,640 old-to-new tick mappings, 312 timed pushes and 48 landing holds. Duration matched the analytical arc within 4 × 10⁻¹⁶ s. The largest shift at a rounded hold endpoint was 2.702 ms.
- Independent physics review covered 1,370,390 point updates, 169,048 loaded contacts, 72 coincident kicks and 12 releases. All 48 unassisted flights ended standing. Hold drift stayed within 8.654 mm and speed within 0.01164 m/s. Linear, angular and work residuals stayed below 8.7 × 10⁻¹⁵ per kg. Released poses kept every remaining joint state.

## 70. Measure heap activity during warmed full-body steps

- Added an isolated native regression for direct paths and paths through a guide point, each with all 32 custom routes active. The 72 runs cover all six rigs with and without props on walks, jumps and turning leaps. The probe calibrates its C++ allocation hooks and observes only the stepping thread inside BodySession::advance. It excludes direct malloc, stack, setup, host and rendering costs. AddressSanitizer runs separately.
- Across 32,968 measured ticks, including 6,648 landing hold ticks, no observed allocations or frees occurred. The peak live allocation observed during those steps was zero bytes. A session occupied 33,968 bytes in this build. Under concurrent load the measured median was 32.5 µs, p95 64.6 µs, p99 88.5 µs and maximum 317.2 µs. These are single-session observations. The 72-body serial Godot test can still exceed its 4 ms frame budget.
- Independent maths review checked both clock grids, percentile indices, calibration, nested scope restoration and the capacity guard. Independent physics review verified every route pulled on every measured tick and every loaded tick drove its prop. It also verified foot support throughout walks and holds and an airborne interval in each flight. Added these support and activation checks to the test.
- All 37 native Release tests passed, including this heap regression. Clean isolated builds also passed the eight runtime-only and seven authoring-only tests.

## 71. Keep disturbed walks consistent in WebAssembly and native builds

- Reproduced one rejected loaded crocodile walk and ten other mismatches on the previous builds. The largest error was 1.081 m for a dinosaur without its stone. The first difference appeared before integration, in the last bit of a computed rest length. Subsequent contact changes amplified it.
- Use the same ordered arithmetic for metre-scale lengths, bounded joint rotations, pennation and activation response. Guard extreme magnitudes before squaring. Disable fused contraction in the non-MSVC builds and retain precise floating point on MSVC. Rebuilt the offline HTML. A regression compares 120 serialized walk projects, ten per rig and prop state, against the native solver. It includes keyed timing, different drives, local weakness, load, lateral kicks and up to five strides.
- All 120 finished on both hosts. Across 28,920 frames and 1,065,220 points there were no pad mismatches. Maximum position, COM and vertical force differences against native CSV were 5.00 × 10⁻¹⁴ m, 4.99 × 10⁻¹⁴ m and 3.50 × 10⁻¹⁰ N. A separate instrumented run matched through 160,017 attempted solver ticks, including 12 retries.
- Independent maths review found no differences between MSVC and WASM for 109,199 scalar probes. The error against a high-precision oracle stayed below 2.23 × 10⁻¹⁶. Independent physics review found less than 1 nm of bone drift, with zero guide force and motor work on muscle-only walks. Nine disturbed biped runs still fell below 60% of starting COM height. Agreement does not guarantee recovery.
- Passed all 38 native Release and 305 JavaScript tests. Godot verified 24 walks, 48 flights and 24 landings. Both playback builds passed 156 clips and 907,426 point samples each. Blender verified 12 keyed projects and 48 exports. Rebuilt the example scenes and profiles. Keep the corresponding player for older digest-bound live takes.

## 72. Run 72 independent Godot bodies within a 250 Hz host loop

- Added a main-thread batch that forks each take, schedules up to eight Godot worker tasks, joins them and commits the frame together. A rejected step restores every affected session, including any that crossed a loop boundary. Added serial replay, injected failure tests and worker wait measurements in both motor and muscle runs. Every timed trial keeps 46,176 solver steps, 600 host frames, all six rigs with and without props, and all three motions.
- On this Ryzen 5 7600X, forced serial dispatch missed 4 ms on 31 of 1,200 frames with motor and muscle p99 of 3.684 and 4.595 ms. Five automatic repeats missed zero of 6,000 frames. Their worst p99 was 1.246 ms and maximum 1.926 ms. These are CPU timings without rendering or coupling. During parallel compilation, eight exported frames missed the budget with a worst worker wait of 21.959 ms. Repeating after compilation gave zero misses in 1,200 frames and a maximum of 0.986 ms. The OS and pool give no hard deadline guarantee.
- Independent maths review compared 226,080 snapshots at 1, 60, 250 and 997 Hz. Fixed a late tick after 18 hours on a 144 Hz clock. All 327,778 long-uptime probes now pass. Independent physics review matched 86,400 snapshots over 92,352 solver ticks against serial replay, confirmed support on 160 completed takes and release of 506 weak references. Native rejection and loop fault tests rolled back 864 and 1,440 body snapshots respectively.
- The headless editor ran out of memory while changing rigs hundreds of times before the first draw frame. Bound each viewport to two shared primitive meshes and reusable, reset nodes. Let deferred work finish between check groups. Thirty rapid switches dropped from 2,476 mesh nodes and 70.7 MB peak Godot memory to 106 nodes and 28.7 MB. Independent reviews matched 20,790 shape checks and 216 camera states. A 36-switch regression runs in project and release.
- Both Godot builds passed 108 project exchanges, 72 live variants, 36 anatomy and muscle takes, 12 keyed walks, 24 flight edits, 60 GLB exports, 156 baked clips, 24 releases and the full extension suite. The native AddressSanitizer run passed 37 tests.

## 73. Enforce the module boundaries and exercise clean consumers

- Added a repeatable chapter 66.7 check for the CMake File API graph, source includes, public header consumers, isolated builds and their executable link maps. The combined consumer exposed a real redefinition between the loaded arm contact enum and foot pressure geometry. Renamed the polygon to af::SupportPolygon. The arm enum retains its original name.
- Compiled 33 headers individually and together across 11 libraries. The runtime-only build passed nine tests without authoring. The authoring-only build passed eight without simulation. Neither link map contained an archive from the opposite branch. The probes and their corresponding adapters are required. Seventeen scratch fault injections were rejected. Tested on MSVC x64. Other linker formats have only synthetic map coverage.
- All 38 native Release suites passed. Independent maths review compared 120,000 pressure projections and their weights, bit for bit. Independent physics review reproduced 156 reference CSVs byte for byte, including all 907,426 rows. A reverse-order header consumer matched the C host on all four shelf regimes and passed 1,203 pressure checks. The WebAssembly rebuild left the offline editor unchanged.

## 74. Check contact rank, grip velocities and whole-body ground demand

- Added a shared two-row contact solve for the loaded shelf and two-palm catch. Distinguish dependent, inconsistent and unresolved rows before assigning impulses. A compensated residual exposed significant errors hidden by cancellation. Retry with compensated determinants, then recheck both equalities and the original contact bounds. A 1 mm grip separation now gives the analytical 3 N·s impact and 14.715 N support on each palm. The original duplicate-contact model guard remains.
- Reconstructed the chapter 62 loaded lift using the production movement profile, two-link IK and pressure projection. Four joint columns reproduce the marker velocity at frame 36. The early 11° lean exceeds both sole edges. Frame 52 is the first whole-frame option within the stance and frame 56 meets the 15 mm reserve. The free-arm sweep needs at least 80% on the tested menu. These are reference demands for the specified planar model.
- Independent maths review caught a concealed residual and a tiny contradictory pair. After correction all 40,104 precision probes passed. Analytical differentiation agreed on 208,858 support decisions. Independent physics review replaced rotational inertia with point pairs at the radii of gyration and reproduced all edge classifications. In 150,000 narrow catches the solver recovered 48,802 rejections without losing another trial. All 100,000 standard arm and bar results and 156 six-rig CSV references stayed unchanged. Near-coincident individual loads remain sensitive to small input differences. Some extreme synthetic loads change acceptance.
- Passed 39 native Release and 305 JavaScript tests, including all 120 disturbed walks against the rebuilt WebAssembly solver. A separate AddressSanitizer build passed the final contact, ground, math, runtime and native host tests.

## 75. Exercise Godot pose ownership through failed steps and replacement

- Integrated a headless batch lifetime regression into the live verification script. Alter a local copy of one walk target at tick 14 to request an impossible speed, keeping its bone lengths valid. Each rig with and without its prop takes a turn as the faulting body, with both serial and worker dispatch.
- At 50 Hz each batch completes two five-tick frames. Retry the rejected third frame three times, checking that all bodies stay at tick 10. Across 72 failures the 864 restored states matched. Hold three pose frames through 40 advances, reject an invalid replacement, continue the old batch and reload the same inputs. Every held pose survived releasing the 336 forked bodies. The disposal check uses weak references.
- Independent maths review confirmed the rejected body reached tick 13 while its peers reached 15. All 984 successful frame snapshots matched serial playback. A deliberately aliased array failed the retained-pose check. Independent physics review repeated the checks with one, two, five and eight tasks. All 1,728 rollback states matched, all 3,504 tracked references expired and 1,152 retained arrays stayed byte-identical.
- The final isolated builds verified 34 headers and 11 libraries. The Godot project passed 72 live variants and all six muscle profiles. The offline editor browser checks passed, and Blender passed 12 edited projects and 48 GLB exports with a maximum endpoint error of 3.007 µm.

## 76. Restore slow crocodile comparison playback

- Reproduced the two 0.465× three-stride failures with the original binary64 muscle profile. On the edited clocks the reference stopped at tick 2,347 of 2,880 empty and tick 12,167 of 14,400 carrying the fish. Retained that project in fixtures/walk because recalibration changes a few low bits and can mask the fault.
- Godot now retries only the unpushed reference on the other bounded walk grids over the same duration. Both references finished in 4,320 ticks. Integer ceiling arithmetic schedules the steps. Only the displayed reference points interpolate between ticks. Recorded events, muscle history and the edited body keep their own time step.
- Independent maths review checked 636,553 positions at 17,282 times. The worst difference before display rounding was 4.45e-16 m. Display error was at most 0.12 µm. All eight stride seams were exact. Interpolation during the original falls shortened displayed links by up to 2.73 mm between samples.
- Independent physics review matched serial runs for all 12 prop states and both slow cases, including 3,600 frames needing multiple reference steps, 12,240 needing none and 582 rollback checks. The largest work residual was 2.78e-14 J/kg and impulse residual 1.56e-12 N·s. The old crocodile controller could still lose support. That is a separate recovery issue.
- The Godot project and exported Windows player passed the new comparison, seek, save and reload checks plus the live suite. Both verification scripts require the two slow cases.

## 77. Recover support after a walk kick

- Bipeds now use the incoming stance pad to correct lateral velocity in double support. Track the trunk relative to the displaced centre of mass and the ankle relative to the planted foot. Limit the additional reach of the recovery step. The crocodile can spend half its planned pressure reserve on feedback. Applying that change to taller quadrupeds broke the two giraffe kick tests, so it is limited to the sprawling rig.
- For fast biped plans, taper the vertical excursion once nominal downward COM acceleration exceeds 0.6g, then refit the legs. Independent maths review reproduced the excursion change to within 3.1e-13 m, confirmed pressure and friction bounds and checked translation invariance. The final 2× IK solution still reaches 0.989g downward. This reduces bob without imposing a hard cap.
- Independent physics review compared the same projects before and after. In the 72 muscle-only cases, 9 falls below 60% starting height, 2,307 ticks without pad or toe support and 10,010 ticks with other contacts fell to zero over 98,280 new ticks. Both slow crocodiles finished at 2,880 steps with final marker error below 0.29 mm. Across the 120 cases, impulse mismatch was ≤4.74e-12 N·s and work residual ≤1.14e-14 J/kg.
- All 144 additional four- and five-stride nominal muscle walks with 0 or ±0.10 m/s kicks stayed supported. Lateral offset can persist. In a separate five-stride ±0.30 m/s stress test 11 of 24 fell. The 2× motor and guided trials can lose contact. The tests distinguish finishing a simulation from recovering balance.
- Passed 39 native and 305 JS tests, offline browser checks, 156 Godot baked clips and the live keyed, retiming and impulse checks for 12 variants. Check upright support and last-stride travel in the permanent WASM/native suite. The Godot test explicitly exercises both reference clock ratios and a refined recorded grid, even if the solver succeeds at the first rate. A deliberately invalid future event exercises resize rollback.

## 78. Preserve exact muscle values through both Godot import paths

- Shared the guarded binary64 JSON parser and formatter between projects and muscle presets. Open Profile still accepts a wrapped take up to 1 MiB. Reject duplicate object keys, trailing commas, malformed UTF-8 files, invalid sizes and fractional anchor indices before saving. Preserve the existing 256 KiB project and take-specific limits.
- The permanent checks compare every muscle field byte for byte across the 108 project and drive variants. The archived crocodile also runs through direct, preset and wrapped imports. A malformed anchor and a short value array are refused on export.
- Independent maths checks reproduced 12,079 finite doubles bit for bit and rejected 46 invalid inputs. The largest tested wrapper was 1,048,569 bytes. Independent physics checks compared 2,702 fields and 7,920 ticks for 12 keyed projects plus the archived fish. The three paths agreed on history, measurements and drive routes. Repeating with high-precision coefficients showed 6,846 distinct histories under the old reader and zero with the new one.
- Godot passed 108 project round trips, 24 walk, 48 flight and 24 landing checks. After reducing compiler concurrency, AddressSanitizer passed balance, muscle walk, continuous, muscle matrix, ground and runtime. Blender passed 12 keyed projects, 48 GLB exports and the direct and worker imports. Rebuilt the Blender example library.

## 79. Make the three-host disturbed walk comparison repeatable

- Extracted one 120-project generator for the existing tests and `npm run test:walk-parity`. The command runs the real headless editor, CLI and WebAssembly solver. It verifies the displayed joints and prop meshes separately from the full precision history and replays the saved takes. A failure keeps the input files for diagnosis.
- The independent maths and physics reviews checked coordinate conversion, treadmill travel, kick timing and the shape-specific grip transforms. Both identified missing checks on contact impulses and individual prop parts. The final test requires finite XYZ impulses, reconstructs all three components of ground force and checks the chest impulse work against the mean lateral velocity. Deliberately corrupted contact samples failed the independent reconstruction.
- Passed the 120 cases with 114,120 physical steps, 28,920 sampled frames and 1,065,220 point comparisons, including 14,460 prop midpoints and 62,618 loaded pad samples. Maximum solver position discrepancy was 0.996 nm, visible prop discrepancy 0.954 µm and ground force discrepancy 7.09e-11 N. Prettier passed.

## 80. Measure Godot animation playback between keys

- Split each imported animation interval into two advances. Verify the real midpoint against interpolated local transforms composed down the rig. Also measure link length change, grip, prop centre, supported foot motion and ground penetration against the sampled source. Preserve the raw sword trial. A forced nearest-neighbor mixer failed on the first human walk midpoint.
- Independent maths review reconstructed the transforms from raw GLBs in double precision. Peak measurements agreed to within 0.16 µm. Independent physics review counted 55,759 pairs of loaded foot samples and 1,971 changes of contact state. The test now requires those counts and checks penetration on every point.
- The project and Windows playback executable both passed 156 clips, 24,636 keys and 24,480 midpoint times. Across 901,680 midpoint positions, mixer error peaked at 3.881 µm and prop socket error at zero. The largest vertical deviation on loaded feet was 1.032 mm. Peak penetration was 0.0395 mm.
- Between keys the crocodile leap showed a maximum 7.025 mm visual shortening of a 50 mm paw segment. The sampled CSV cannot establish exact physical positions between keys. These are playback regression bounds, separate from solver stretch or contact timing.

## 81. Reduce residual roll and lateral drift after a kick

- Use roll from the body’s velocity error about its COM to adjust biped capture and the double-support command. Bias the swing foot towards the midline by up to a quarter of the lateral lead. Clamp this bias continuously at the midline. The additional reach stays within 12.5% of body height. No external balancing force is applied.
- The new native test compares 48 four- and five-stride walks at ±0.10 m/s to calm twins. Check the kick direction, ground load, height, zero guide and motor work and velocity error throughout the last quarter-stride. Peak error was 0.02973 m/s. Independent maths review recovered the velocity from solver history to 5.81e-13 m/s and checked the angular momentum calculation and reach bounds.
- Independent physics review confirmed support at all 272,160 ticks of the 144 extended moderate cases, including two profile choices. Worst final velocity error relative to the plan fell from 0.227 to 0.0368 m/s overall and 0.00667 m/s for bipeds. Position offsets reached 0.229 m. Of 24 five-stride ±0.30 m/s stress cases, seven still fell below 60% initial height. The other 17 are not all stable.
- Passed 40 native tests and 305 JS tests, browser checks and all 120 three-host comparisons with 62,611 loaded pad samples and <1 nm maximum solver position disagreement. In the baked references, the empty human motor and muscle walks each shortened one interval of pad loading. Independent CSV recount and both Godot playback builds agreed on 55,757 loaded intervals and 1,971 transitions over the 156 clips.

## 82. Ship editable kick and comparison projects

- Generate 12 five-stride muscle walks and include the original slow crocodile carrying a fish in `Recovery/`. Open the files as projects. Empty rigs receive +0.10 m/s and loaded rigs −0.10 m/s at 25% of the run. Check the initial response, support and final quarter-stride velocity against an unpushed twin before publishing. The Windows package verifier reopens each example in the extracted CLI.
- Independent maths review compared all 7,573 samples and 28,080 ticks in native and WASM. Every initial impulse response agreed with the ground-force change and applied impulse to within 1e-12 m. The physics review ran all 13 projects in Godot, checking both visible rigs, contact, impulse work, disk round trips and scrubbing. All 28,080 ticks remained supported. The largest final offset from the unpushed twin was 22.3 cm for the human with sword.
- Physics Lab’s session accepted all 13, preserved their project data and wrote GLBs. Blender opened, saved, reloaded, baked and exported every case. Across 278,999 endpoints per format the peak errors were 7.658 µm for native Actions and 2.919 µm for GLBs. Drive traces were exact. Blender saves the preview mode as physics.
- The final Godot live project and exported player passed all 72 variants, release, rollback, anatomy and continuous checks. In the exported player the two 72-body stress runs each covered 600 frames and 46,176 ticks. The slowest observed frames were 1.963 ms and 1.544 ms on this host.

## 83. Add offline workflow guides to all four editors

- Open Help or press F1 in Godot live and baked playback, Studio or Windows Lab. Blender's 3D Viewport sidebar has an ActionFigure Help panel. The README and Windows startup notes explain where to start and how to move work between applications.
- Godot's 10 topics include live comparison, editing, kick recovery and baking. The project and exported player passed modal input and playback checks, all 72 motion variants, 60 GLB exports, 156 baked clips and both slow comparisons. The checks include each species with and without its prop.
- Studio's 12 topics include a searchable index, diagrams of the six rigs, direct links to controls and contextual help from the Mechanics lab. Verified desktop and phone navigation, recovery from empty searches, shortcut isolation, muscle drafts and frozen playback. A test caught Esc also switching Pose to Motion. The dialog now consumes the key. Checked layout widths from 340 to 1440 px. All 305 JavaScript tests passed.
- Lab passed 44 offscreen page layouts across 11 topics, input checks and 36 trials. Blender 4.5.3 verified the packaged add-on's 13 topics, scaling, session state and cleanup. The 12 keyed and retimed projects, bakes, drive traces and 48 GLB exports passed with peak endpoint error 3.007 µm.
- Separate maths and physics reviews checked the guides against the implementation. Corrected the wording for stride-relative excitation, drift after travel removal, sample rounding and the effect of lift on airtime. No simulation equations changed.

## 84. Give each command-line tool a runnable example

- Added examples to all seven tools and explicit `--help` handling for the audit and streaming worker. With no arguments the worker still responds to AF1 input without any extra output. Both the native test suite and the Windows package verifier require successful help output.
- Separate maths and physics reviews checked the parameters, units, ranges and coordinate conventions. Clarified the distinction between 120 output intervals and internal solver steps, plus the muscle-only requirement and parameter ranges for drive conditioning.
- All 47 native tests passed. Ran each example from the help text. The crocodile trace contained 361 samples, the matrix covered 36 cases and the one-pose worker reply ended with the correct revision. An additional whole-group conditioning trial also passed.

## 85. Build and simulate custom skeletons

- The model now accepts an owned rig design in a project. The initial frames keep a driver for the torso and support chains of any of the six gaits. Optional branches can be removed, resized or replaced with custom bones. Names, parent indices, offsets, radius, mass and prop grip are validated before publication. Keys, muscles, trajectory planning, simulation and export use the compact skeleton. Immutable design ownership keeps UTF-8 labels alive after the source document is released.
- Added Create rig and Edit rig to Windows Lab with a separate custom slot. Capture A stores a physical result. Compare it against the next successful trial using the ghost, joint displacement and centre of mass at matching progress. The pull inspector includes power, torque and loaded cable directions. Save separate project files to keep multiple custom rigs in Lab.
- The native CLI accepts `human --design` and `--project file.af.json --presets` with optional `--anatomy`. GLB metadata carries the movement template, roles, radii, size and grip. Checks cover 36 native project trials plus 72 full and bare muscle-driven motions with anatomical routes, a new bone and both prop choices. A larger knee reserve recovered the bare human turning leap.
- Independent maths and physics reviews covered name ownership, scaling, power, support, root keys and grip binding. The longest legal 10 m link can round above its limit after translation. Added a 1 nm geometry tolerance while retaining exact authoring limits, six maximum-length trials, rejection of longer links and a pelvis-grip rotation check. All 49 native Release tests passed including Lab's offscreen UI and rollback checks.

## 86. Audit custom jump convergence

- An independently reproduced failure affected all six bare support frames with equal per-joint masses, with and without a payload. The stance solver translated the mobile joints by the whole-body centre-of-mass error even when much of the mass stayed on planted feet. It exhausted 24 iterations during the crouch.
- The original path remains unchanged for successful solves. A bounded fallback now accounts for the fixed ankle, pad and toe mass and refits the knees between corrections. Twelve additional straight jumps and landings pass, with the payload-inclusive airborne centre of mass following the ballistic arc to within 0.1 nm in the target planner.
- All 49 Release tests passed. This checks the planned arc and a successful physics run. A turning leap on an extreme mass distribution can still require unreachable leg positions or exceed available control authority.

## 87. Audit pad support and bare biped walking

- A successful solve hid a skid on the 0.95× bare human with a chest fin and anatomical pulse. Peak tracking error reached 425.64 mm, loaded pad slip reached 2.183 m/s and only toes supported the rig for 130 ticks. The fixed knee bend plane did not follow pelvis yaw after losing the arm counter-swing.
- The custom human controller now turns the bend plane with the pelvis when one or both wrist drivers are missing, with a 40 mm crouch scaled by rig size. The independent replay measured 7.51 mm tracking error and 0.236 mm/s peak slip without the prop, 2.61 mm and 9.24 mm/s with it. Both had zero toe-only ticks. All six new five-stride cases at 0.5×, 1× and 2× passed. All 49 Release tests passed again.
- The independent physics pass completed 108 stock and 107 compact trials. Momentum, angular impulse and work residuals per kg stayed below 8e-15 in their corresponding SI units. The maths review checked the yaw sign, knee projection, scaling and jump correction. One guided turning leap still rejected a 50 g fin carrying the 1.2 kg sword. A 100 g fin passed. Do not infer peak contact loads from the 120 output intervals alone.

## 88. Audit physical balances at every native solver step

- Added the `rig_physics` CTest and a CSV report on standard output. The grid covers six movement bases, two payload states, three actions, three drives and both stock and compact rigs. It replays the preview through BodySession and checks 82,320 solver steps across 216 required cases.
- Independent review added a friction direction check alongside the friction cone, floor complementarity, link length, linear and angular impulse, midpoint work, step-start power and sampled centre-of-mass checks. The 100 g sword grip case is required. A separate 50 g guided leap probe reports the rejection explicitly.
- Solver completion does not certify tracking. The 100 g guided human turning leap completed with 966 mm peak error. The same movement on the 50 g grip with muscles only tracked to 48 mm. Treat high-torque payloads on light custom branches as an open controller issue.

## 89. Build and compare physical projects in offline Studio

- Added Create rig with the full, support-only and current-take starting points. Joint IDs are remapped on pruning and payload moves. The audit caught a stale point selection when adding a branch or trimming arms, plus incorrect timeline colours after renaming feet. The monitor now follows a source, free branch or payload, and the timeline uses the underlying foot role.
- Kept the full muscle parameter set. Added attachment picking, a timed pulse, excitation, activation and tension curves, torque, power, and a second solution without the selected pull. Review captures the inputs for simulation A. It compares by progress or time with ghosting, measured shift, peak seek, contact loads, slip, revert and accept.
- All 327 Node tests passed, including 108 native comparisons and 72 custom physical GLB bakes. A separate maths check reconstructed 5,040 drive samples and 10,152 A/B samples. Additional checks for independent reference indices, maximum-shift joint and sample counts passed for all six bases.
- Headless Chrome passed the offline guide, 12 pulse trials, custom grip and keys, comparison, save, load, revert and all six walk and prop exports. The Windows machine exhausted available commit during concurrent tests. The repeat used a project-local temp folder and AF_LOW_MEMORY=1 for a 0.75 device pixel ratio at unchanged CSS viewport sizes.

## 90. Author custom rigs and bake them in Blender

- Packaged the Blender 0.11.0 add-on with named rig slots, parent and grip editing, neutral muscle fitting, remapped selections, and updated Help. Native validation precedes publication and stored projects remain independent, even with the same display name.
- Blender 4.5.3 passed 14 Help topics, 12 custom keyed projects and drive traces, 24 custom jump and leap bakes, 12 standard retimed projects, 48 standard exports and 84 edited, anatomical or multi-cycle trials. Both payload states were tested for all six bases. The maximum custom endpoint difference was 3.64 µm. Slack fitting differed by at most 0.178 µm.
- An 80-joint rig plus payload passed and the 81st bone was rejected without mutation. Tests used factory sessions, a project-local temporary directory and the packaged ZIP. The add-on uses a movement base and cannot convert an arbitrary Blender armature.

## 91. Build, edit and replay live custom rigs in Godot

- Project → Create rig and Edit rig stage detached designs for the compiler. The AFM4 runtime keeps the hierarchy, role bindings, grip, timing, keys and muscle profile. V8 live recordings preserve the design and root-motion export preference. Existing six-template sessions remain separate from the custom slot.
- Audit fixes include rejected leg-chain grips, numeric precision while inspecting joints, exact cycle seams, fitting unusually long branches and released props, and losing a walk when reopening another action of the same rig. The regression checks invalid geometry leaves the editor untouched. A final separate project test passed opening a different flight document with the same design and returning to the keyed walk.
- The project and exported Windows player passed live and baked exercises, including 12 custom live walks and 24 flights, 156 established GLBs, 60 exports, 108 project cases, both slow crocodile comparisons and the 72-body stress tests. Godot matched 56,386 positions in the 12 custom Studio clips to within 1.508 µm. The project and player both recorded zero steps over 4 ms in the two 600-frame ensemble runs. Timings are machine and load dependent.

## 92. Cross-host audit and custom example set

- Added 12 editable crest projects and matching validated GLBs to the examples command and Windows bundle. The packaged checks require the new designer, custom live and Studio comparison markers plus a native replay of each file. AUDIT.md describes the 216-case CSV, measurements, open issues and reproduction commands.
- The complete Release suite passed all 50 tests. The architecture verifier checked 34 headers and 11 libraries and built and tested the authoring and runtime configurations independently. Formatting passed. Cross-host walk parity covered 120 disturbed settings, 28,920 samples, 114,120 ticks and 1,065,220 points. Maximum position difference was below 1 nm. These comparisons use solver data before GLB quantisation.
- Windows ran short of memory and space on the system drive during overlapping checks. Repeated the affected suites separately with test temporary files on the project drive. No page-file changes or user application shutdowns were needed.

## 93. Guided launch and compact sword grip

- Guided jumps and turns now follow the balanced launch trajectory in native, WASM and Godot. The guide contributes a residual stance couple. Removed the second spin target. Compact human turns move the support closer to midfoot, reserve more knee bend and penalise rapid tangential force changes. The grip stays at 50 g and the sword at 1.2 kg.
- The 216-case grid now requires 50 g in every compact case. A separate 100 g sword leap is also mandatory. Both finished 360 ticks. The 50 g case reached 0.906 mm peak tracking error and 0.00151 mm/s loaded pad speed. All 72 walk rows matched the previous audit. Regression checks require landing heading and support, unchanged masses, no guide in flight and no non-foot impacts.
- Separate maths and physics reviews checked the impulse and torque balance, projection and actual pad loads. All 50 Release tests passed in the integrated build. The native/WASM comparison passed 108 clips using the projected-flight tolerance for both powered launch modes.

## 94. Equal-mass support frames and landing reach

- The planner smoothly reduces distance when an unusually large share of the custom rig's mass sits in the refitted legs. Planned travel feeds the poses, physics and exports. Normal rig distances, authored masses, timing, lift and 20° heading remain unchanged. The takeoff stance leaves additional knee and foot placement reserve. The 35–60% mass ramp is a conservative design choice.
- Separate maths and physics reviewers checked the ramp, exported units, yaw and traction. All 48 muscle-only cases on the equal-mass bare frames passed at normal lift, covering each species empty and loaded over five walking cycles, straight jumps and two turning strides. Worst sampled tracking was 17.47 mm for walking, 20.52 mm for normal turns and 26.92 mm for extended turns. The walking matrix never lost support.
- The integrated 50-test Release suite passed. Rebuilt and reran both rig suites after smoothing the transition between ordinary and heavy human crouches. Additional probes at minimum and maximum lift identified limited traction on low arcs and insufficient crouch reach at high lift. These are separate from the nominal matrix.

## 95. Full-rate ground reaction across hosts

- BodySession records the largest positive vertical ground reaction on accepted steps, including its first tick and interval end time. Studio trials and comparison, Windows Lab, Blender, the CLI and Godot expose this alongside the sampled readings. The live peak covers elapsed steps including landing hold. The offline peak covers the completed clip. Use the same interval for comparisons.
- The human guided walk peaks at 1,701.5 N at tick 175 (0.525 s). The playback samples miss this peak. The independent replay matched the reported full-rate value exactly on 217 rows. Both reviewers checked units, restart, rollback and checkpoint behaviour. Native, WASM, browser comparison, Blender custom cases and Godot project checks passed.
- Fresh native CSV counts and both Godot playback runs agree on 56,068 loaded intervals and 1,925 transitions. Only the 24 rebalanced guided flights changed their counts. The 156 baked clips covered 907,426 recorded positions and 901,680 midpoints.

## 96. Short arcs, high crouches and heavy feet

- A low, long turn with the 50 g grip had still failed at 0.5× lift and 1.2× stride. The compact human now bounds travel with lift while preserving the intended apex and turn. At those settings the guided sword test travels 0.2945 m, lands at 20° and stays within 0.885 mm sampled error. Regressions include all three drives.
- Heavy legs use a shorter propulsion phase at high lift. The planner reintegrates the force curve with the requested launch speed and retains the original flight duration. Low crocodile turns adjust the pad placement. The quadruped support ramp now spans 25–50% to cover the uniformly weighted full cheetah. The biped ramp is unchanged.
- Separate maths and physics checks covered the integrated curve, ankle reach, actual heading, ground reaction and masses. A 264-case investigation of bare equal-mass frames and 60 compact human turns passed. The full 50-test native suite passed, as did the two rig suites after adding all drives to the low turn regression. This does not guarantee arbitrary mass distributions or blade weights. See AUDIT.md.

## 97. Offline video poses, contact correction and replay

- Studio now embeds a local human detector and a two-marker tracker for any rig. Trim one repeating movement, choose body coverage or a branch, correct measurements, set smoothing and influence, and compare the target with the simulated preview. Applying uses that exact trial, with one undo. The footage stays on-device. Saved projects contain ordinary editable keys.
- Separate maths and physics reviews caught sparse parent interpolation, angular wrap, vanished textures, one-pixel motion and lower-leg keys that would have overridden planted pads. The contact option steers the mount, leaving footprint placement to the gait. Direct keys remain available. The optional speed search keeps keys fixed and tries slower timing when support or tracking suffers. The preview distinguishes pose correction from sampled solver error and foot slip.
- Passed 356 JS tests and the offline browser suite. Video checks covered invalid input, abort, no subject, editable marks, a moving two-marker recording, an optional panning human photo, save, GLB validation and undo. The 12 empty and loaded video transfers passed Godot, native and WASM playback over 1,452 frames and 53,482 points within 1 nm. Blender Actions and GLBs matched within 2.962 µm. This tests the transfer pipeline. It does not measure accuracy on a real recorded performance.
- The 120 existing disturbed walks passed across 1,065,220 point comparisons. The Godot project and player passed the live, custom, baked, release and 72-body checks. Both isolated architecture builds passed. Each editor includes directions for the shared capture workflow. See README.md and AUDIT.md for use and limits.

## 98. Reproducible automatic motion capture

- Included an original two-second animated arm raise, the captured 96-key project and the physics GLB in `fixtures/video`. The extracted-package test now sends the video through the actual offline detector and checks both wrists rise and lower before the seam. The initial extraction predated this fixture and failed the new file check, so the archive manifest now includes all three files.
- Independent maths and physics reviewers verified the recorded motion. At mid-cycle the wrists sit 234 and 248 mm above their shoulders. The solved upper body plays over the rig's walk. The peak sampled solver error was 0.824 mm. All 2,904 decoded GLB joint positions agreed with simulation within 0.1 µm.
- The cross-host replay now covers 14 video cases across Godot, native and WASM, with and without props. The 1,694 frames and 59,411 point comparisons passed within 1 nm. For a new take, select the intended prop before capturing to include its effect on the underlying arm motion.

## 99. Light blade on a compact turning human

- Preserved the blade's authored direction at the translating grip inside every balance fit. The projection still includes the blade mass and torque. The physical solver and actuator limits are unchanged.
- The 10% sword on the 50 g fin improved from 111.55 mm to 0.91 mm guided and from 95.66 mm to 1.26 mm or less without assistance. Both maths and physics reviewers checked the grip constraint, balance derivatives, inertia and load tests.
- Native rig design, flight, landing and the full six-rig audit passed with and without props (217 trials, 82,440 ticks). Extra replay covered 36 fin, load and drive combinations across 12,960 ticks with work, friction and impulse checks.

## 100. Non-looping baked playback in Godot and Blender

- Extended the validated animation-only GLB path to 7,201 timestamps over 120 seconds and 16 MiB for explicitly marked non-looping recordings. Ordinary animation limits remain in place. Godot holds the final sample and offers replay. Blender preserves clip timing with constant extrapolation.
- Independent maths and physics reviews verified size bounds, the common timeline, prop reconstruction and endpoint handling. Godot 4.4.1 and Blender 4.5.3 passed 27 transport fixtures, including all six rigs with and without props, a two-key clip, the full timeline and a custom 81-node case. Seven malformed files were rejected. Godot checked 1,082,922 points and Blender's maximum error was 5.47 µm.
- These fixtures used resampled jump exports. The recording solver and real capture exports are checked separately.

## 101. Traction and landing time for low turning leaps

- Bounded range by the available longitudinal reaction during propulsion. Added symmetric ground time for turn correction when the airborne interval is short. The requested lift still determines the ballistic interval. The Godot reader and live checks now use effective distance, duration and release phase.
- Independent maths and physics reviews checked the drive integral, timing, air momentum and 384 distinct full-rate trials. All six species passed with and without props, stock and full uniform-mass designs. The 144 half-lift tests include guided, motor and muscle drives with and without anatomical pulls. Maximum error was 1.884 mm and maximum slip was 22.65 mm/s. The 264-case lift sweep reached 3.554 mm and 13.67 mm/s. No actuator limits fired.
- All 51 native tests passed. The Godot project ran the 12 low-turn editor round trips, 48 flights, 24 landings and ordinary walk checks. The final extra support interval was verified independently in native runs. The refreshed host and browser builds are checked again during integration.

## 102. Continuous recording physics and measured landings

- Added a shared C++ solver for 0.2–120 seconds of uniformly sampled local rotations and one or more in-place launches. Up to 16 channels and 3,601 source samples are supported. The solver integrates one body at 240 Hz or faster with both endpoints retained. Bounded planning windows carry two previous poses, so the support anchors and launch velocities remain continuous.
- Separate maths and physics reviewers found early muscle excitation during warm-up and a planning seam with 1.626 m/s elephant foot slip. The recording clock now drives authored activation, and the planner preserves the previous position and velocity. After the fixes, 156 takeoffs and landings across the 12 rig and prop combinations had peak error 0.001011 mm and slip 0.00000517 mm/s in the 30.625 s head motion test. A forced crocodile jaw through the ground remains rejected.
- The native regression checks ballistic COM, absence of assistance, late excitation, final pose, contact, malformed data and a jump spanning two planning windows. All 51 native tests passed. An architecture check caught a direct IK dependency in the preview adapter. Shared the existing authoring foot refit instead. All 36 headers, 11 libraries and both isolated builds passed. The WASM bridge returns owned samples and substep peaks.

## 103. Full video capture, replay and export

- Added **Full video · play once** alongside the original walk workflow. Local footage can supply a 0.2–120 s performance, up to 3,601 observations, multiple detected or marked jumps, an inclusive scrubber and a held final pose. A separate 3D player shows the planned target, pad contact, force, tracking error and guide use. Studio saves a recording without footage and exports a marked GLB. Added the original Jump video, motion and GLB as offline fixtures.
- Independent reviewers reproduced reversed arm sweeps, occlusion snaps, rotation drift around closed paths, false jump detection from one raised foot and false landing claims on non-pad contact. Fixed the direction interpolation, stabilized nearly opposite vectors, separated ankle baselines and now require actual pad loads. In a noisy 216° sweep the maximum step fell from 71.66° to 4.01°. All 28 dedicated regression checks passed.
- The browser detected the sample jump, edited a marker, tested physics, displayed free flight, exported, reopened, held and replayed the recording offline. Twelve retargeted variations of the actual 3.5 s video passed with and without props. Each had 211 endpoint-inclusive samples and one supported landing. All GLBs validated. Godot checked 93,262 points within 1.3 µm of the solver. Blender checked all keys within 5 µm of the GLBs.
- Passed 384 JS tests, browser editor tests, 14 cyclic video transfers and 120 disturbed walk comparisons over 1,065,220 points within 1 nm. The refreshed Godot project and released player passed their simulation and baked suites. Capture uses an in-place stance. Full recordings travel to Godot and Blender as baked animations.

## 104. Native recording replay and parity

- Windows Lab opens Studio motion documents in a separate background job. It runs the native simulation and displays elapsed time, measured landings and the planned and physical poses. The final frame holds. Esc returns to the original trial. Unmapped custom branches stay visible and rendering uses bound roles after renames.
- Shared schedule validation, document limits, neutral stance and prop reconstruction across the native and WASM paths. An independent maths review caught floating-point overlap at exactly adjacent jumps and half-frame-early playback. The physics review caught an absent landing warning and checked the force and mass units. A 4.28 µN dinosaur contact differed by platform. Reporting now counts a pad above 10⁻⁷ body weights, leaving the solver and raw force untouched.
- The strict native and WASM comparison passed all 12 variants plus the saved example twice, with 9,002 frames and 326,158 point comparisons across the two runs. Maximum positional difference was 12.47 nm and force difference 0.000034 N. Counts matched exactly. Repeat the generated motion comparison with `npm run test:recording-parity`.
- Passed 52 Release tests and the 37-header architecture check. The Lab smoke run includes cancellation, malformed input, 12 recording opens, hold, scrub, replay and renamed custom rig rendering.

## 105. Full-length capture and continuous recording playback

- Raised the 120-second limit to 24 hours. Studio opens in Full video mode, shows the effective tracking rate and restores the full range on request. Studio and Windows Lab support clock-based seeking, jump navigation, progress and cancellation. Motion documents are limited to 192 MiB, 108,001 observations and 4,096 jump marks.
- The recording solver retains state across bounded windows and runs authored muscles on one recording clock. Separate maths and physics reviews found an overlap tolerance issue late in a recording, unbounded look-ahead on adjacent launches and short flights lost to display sampling. Added bounded scheduling and extra timestamps around marked jumps. Sparse first-window checks covered all six rigs and both prop states, including 72 timing probes. Physics review also identified human yaw drift on a sustained chain of adjacent jumps for follow-up.
- Passed all 52 native tests, 388 Node tests, the 37-header architecture check, Studio UI and recording parity (326,158 points within 12.47 nm). Chrome tracked a 123.5-second WebM with 1,483 observations, detected the apex at 121.583 s, confirmed the landing, held the final frame and exported a 5,025,888-byte GLB.
- A separate 7,250.5-second synthetic human and sword recording completed uninterrupted in WASM. It retained all three airborne apices including one at 7,249 seconds, with 108,001 display frames and a 76,049,616-byte GLB. The day-long checks cover scheduling and sparse sampling, not a full day of camera decoding or physics.

## 106. Full-duration baked video in Godot and Blender

- Extended the versioned, non-looping recording format to 108,001 keys, 24 hours and 256 MiB. Regular animation limits remain unchanged. Blender streams transforms into the action and checks the frame range before modifying the scene. At 24 hours use frame 1 and 12 fps. Godot keeps the double-precision playhead when locating individual keys and follows rigid link arcs between sparse capture poses.
- Stress checks used repeated sword jumps and irregular timestamps across 121, 601, 7,200 and 86,400 seconds. Godot checked 6,483,100 points, Blender imported the four timelines and ten malformed fixtures were rejected. All 12 ordinary exports stayed byte-identical. Blender's project, profile, clip and muscle checks passed. Godot's editor and release suites passed, including 156 clips and 907,426 reference positions.
- The independent maths review checked the 108,001-key long jump and suggested testing the last 15.625 ms at 24 hours. The physics review reproduced 6.27 mm of root timing error there and 17.66 mm of ankle shortening between two jump keys. Added a late-time interpolation regression. The corrected Godot viewer passed 2,202,300 link checks across 15 clips, including all six species with and without props. With normalized interpolation the worst link deviation was below 0.84 µm. Generic glTF players can still draw straight chords between keys.

## 107. Recover heading through repeated human jumps

- The 60-second, 33-jump human reproduction failed without a prop and reached 1.139 m tracking error with a sword. The maths review showed the yaw error continued to grow over 132 jumps even after a first correction passed the short trial. Increased unassisted human vertical jump yaw feedback to 20 s⁻¹ about the loaded centre of mass. The requested net impulse, pressure and traction limits stay unchanged. Single jumps use the same controller.
- All six rigs completed 33 consecutive jumps empty and loaded without assistance, 396 landings in total, with less than 50 nm peak error. The human completed 132 nominal and 132 maximum-lift jumps in each prop state with less than 10 nm error. Added native checks for those runs and an in-flight push during a 24-jump sequence. The independent physics review also confirmed 90 high jumps with moving head and 33 mixed-height jumps with head and arm rotations in each prop state. Both recovered from ±0.10 m/s kicks with transient slip. At ±0.30 m/s both stopped. See AUDIT.md.
- All 52 native and 388 JavaScript tests passed. Native and WASM replay matched within 12.47 nm over 326,158 positions. Regenerated the validated Jump GLB from the supplied motion. The final 7,250.5-second sword simulation retained all three landings and exported 76,049,540 bytes, with the last apex within 0.65 ms of the requested 7,249 s.
- Added the repeatable offline browser check `node tests/capture-ui.mjs --long`. The 123.5-second fixture places the original jump after 120 seconds. Short and long clips passed detection, editing, solving, jump seeking, export, reopen, hold and replay. The long clip also passed ten-second navigation. The 217-row full-rate audit was refreshed.

## 108. Recording guides and a static hosting check

- Updated the README, host guides and Windows start instructions. The file guide distinguishes editable physical projects, full motion recordings, Godot live takes and GLB bakes. Studio opens Help directly from video capture and recording playback. Closing Help returns to the loaded video or the paused frame. Lab has a dedicated jump walkthrough alongside troubleshooting. Godot and Blender explain the live walk and full recording paths, including timeline limits.
- Checked 15 Studio Help topics, 12 Lab pages at four widths, 10 Godot topics and 14 Blender topics. Passed 52 native tests, a repeat Lab smoke test, Blender help and extended capture import, Studio UI checks and the long-video browser workflow. The archive check found six links to source-only files. The packaged guides now identify those checkout paths explicitly.
- Added `npm run build:pages` and `npm run test:pages`. The test hosted the standalone editor at the project path on loopback and allowed only one HTML request. Local tracking, contextual Help, the WASM physics worker, GLB export, saving and reopening the jump all passed. The expected public Pages address returned 404. No publication, workflow or repository visibility change was made. See [the hosting guide](docs/github-pages.md).

## 109. GitHub Pages deployment and routing

- Published [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) with the [WASM Studio workflow](https://github.com/RishabhRathi-Dev/ActionFigure/actions/workflows/pages.yml). The source repository is public. GitHub's legacy branch build attempted to process the design documents with Jekyll and failed. Changed the Pages source to GitHub Actions and verified the setting. The [first successful deployment](https://github.com/RishabhRathi-Dev/ActionFigure/actions/runs/52539097161) used the SHA-256 checkout and the tested standalone editor.
- Staging emits one editor, three redirect files and a custom 404. Old Studio links retain the query and fragment while returning to the project root. Unknown URLs keep the 404 status and offer a path back. Recordings, sources and test output stay out of the artifact.
- Chrome passed local path checks at `/ActionFigure/`, `/` and `/Renamed.proj-1/`. The production test matched the deployed HTML to the checkout and passed direct entry, all six rig buttons, aliases, refresh, browser Back and nested 404 recovery. The jump example passed local detection, landing, GLB export, motion save, reopen, hold and replay on both the public and offline editors.
- Added `npm run test:pages:live` for a repeatable production check and regression tests for unsafe base paths and unexpected nested files. The [hosting guide](docs/github-pages.md) covers release, verification and troubleshooting.

## 110. Build Studio from source on every push to main

- The [Pages workflow](https://github.com/RishabhRathi-Dev/ActionFigure/actions/workflows/pages.yml) installs the verified WASI SDK 27 archive and locked Node dependencies, compiles the C++ reactor and embeds it with the checked pose model. Both Chrome suites and the WASM tests gate publication. The deployment job compares the public HTML with the SHA-256 digest of the staged file.
- The source checkout now tracks a single launcher template. Local builds generate the editor and both offline shortcuts, and Git ignores all three outputs. Hosted Help offers **Choose an editor → Download Studio for offline use**. Live verification compares the published revision to Git HEAD without requiring a local build.
- Passed 390 local tests including 108 native and WASM clip comparisons, then added and passed a separate invalid revision regression. Offline Chrome exported all six rigs with and without props. Staged Chrome checks passed the jump, aliases, Back, 404 recovery and byte-for-byte offline download at `/`, `/Renamed.proj-1/` and `/ActionFigure/`. Staging also rejects a missing editor and unexpected recordings.

## 111. Split video takes and inspect motion when physics reports a problem

- Studio now keeps up to 256 named takes per open video. Split at the playhead or proposed scene boundaries, set the range, rename and switch between takes. Tracked samples are shared. Landmark edits are copied on change, and only the active physics result stays in memory. Save each recording or GLB before closing the session.
- **Preview poses** and **Export raw GLB** use tracked poses before support planning, even when jump marks conflict. Completed solves remain playable with warnings. Solver ticks now identify the worst joint or prop and separate times for tracking and foot slip. **Go to peak** seeks the source video relative to the current take. The warning thresholds and landing criteria are unchanged.
- Jump detection checks both feet and the torso, rejects evidence across cuts and selects compatible launch and recovery windows. Smoothed swing directions use continuous rotations and time-based weights. Constrained support chains respect reach, and low branches stop before crossing the floor. The independent maths and physics reviews caught a jaw clearance discontinuity, shared boundary edits and a false jump across takes with the same background. Regression checks cover each case.
- An offline 125.83-second compilation yielded 24 candidate boundaries and two jump marks at 12 Hz. All six rigs with and without props completed both landings. All 50 separate human recordings with and without a sword solved, passed GLB validation and reopened in native playback. Native and WASM replay differed by less than 2.2 nm over 365,295 positions. These checks measure solver agreement. The proposed cuts still need visual review.
- With smoothing disabled on an eight-second trim, Chrome reproduced a 373.5 mm hand error. Both previews played and the peak button located the correct source time. Offline browser tests also covered a rejected solve, independent take settings, named exports, all six rigs and prop actions. Passed 52 native tests, 419 JavaScript tests and 13 cross-host recording trials. The source video and derived recordings stayed local.

## 112. Automatic per-take physics tuning and manual overrides

- **Test physics** starts with the selected controls. If necessary, it tries more smoothing and then lower video influence. Each trial reuses the tracked landmarks and preserves jump marks, timing, rig, prop and drive. Retry only physical failures. A passing result ends the search. Remaining warnings are ranked by end support, supported landings and the worst error relative to its threshold. Large trials release display buffers before retrying.
- **Tune all takes** checks tracked ranges serially, keeping a small report per take. The sliders show the actual selection. Move either to lock that take to manual values. Restore returns to the original controls. Independent maths and physics reviews caught stale results after landmark corrections and repeated reductions of influence. Offline Chrome verified that editing jump marks and dragging a shoulder both invalidate the fit and retune from the original values.
- The eight-second browser check kept 65% influence and raised smoothing from 0% to 15%. The 373.5 mm hand error and 65.3 mm/s slip both rounded to zero. Restoring the manual values reproduced the warning. All six species passed the tuning check with and without props.
- Starting from 100% influence and zero smoothing, 25 human takes with and without a sword needed 134 trials in total. All 50 passed at full influence, including 11 that initially failed to solve. Selected smoothing ranged from 0% to 80%. Maximum peak error was 47.48 mm and peak slip was 11.91 mm/s. All 50 GLBs validated and the recordings matched native replay within 2.4 nm. These candidate cuts and their motion data stayed local.
- All 427 JavaScript tests, 13 native/WASM recording comparisons, staged Pages, video and editor browser suites passed. The offline viewer check played all 50 clips and verified seeking, prop switching and export.

## 113. Human video motion and source comparison

- Reproduced a failure that passed the earlier solver checks. Relative rotations discarded the opening guard, a stationary target suppressed steps and hip travel, and solver error only measured agreement with that target. The in-place simulation remains available under its own controls.
- **Play video motion** fits the built-in Human to image landmarks and estimated 3D directions in a worker. The fit uses shared shoulder and hip axes, fixed lengths, separate shot windows, centred smoothing and optional depth travel. It estimates jump arcs from visible clearance and stabilizes stationary ankles with two-link IK. Users can adjust smoothing, depth and grip per take and edit jump marks and joint positions.
- The player synchronizes the original video and the reconstructed rig, supports single-sample checks and exports a non-looping GLB. The preview reports uncertain feet, hands, filled poses and the median projected wrist offset. Depth and sword orientation remain estimates. Fast occlusions and foot sliding still need visual review.
- Independent maths and physics reviews checked projection scales, angular changes, jump timing, knee direction and support anchors. Compared old and new GLBs against visible landmarks at matched times, including a second sampling rate, and inspected the guard, swings, turns, jumping attacks and landings beside the source. Landmark agreement measures projection quality. It cannot validate hidden anatomy or object trajectories. Private footage, comparisons and generated takes stayed local.
- Passed 448 JavaScript tests, 52 native tests and 13 native/WASM recording comparisons. Offline browser checks covered short and long captures, split playback, corrections, cancellation, GLB export, all six rigs with and without props, help and staged Pages routes. Checked both prop variants through the Godot baked viewer and Blender importer.

## 114. Guided contact correction and weapon tracking

- **Correct with physics** uses the shared native and WASM rigid-body constraints with a moving external guide. It preserves shot times and airborne motion. Visible stationary ankles supply contact intervals. A least-squares fit smooths plant and release, unwraps toe turns and resets at cuts. The two-link solve respects reach and knee bend. A sparse swing can retry with extra knee clearance between samples. Failed solves leave the source intact.
- **Show original** overlays the reconstructed motion before the guided pass. Turning off correction exports that reconstruction. The separate in-place simulation still supports its own tuning and replay. The moving guide does not establish independent balance.
- Short occlusions use nearby reliable directions and visible endpoints. The sword follows lines near the right wrist, estimates depth from the grip and accepts a reversed grip or a Shift-click direction mark. The tracker stores directional evidence and discards image pixels. Marks and motion settings stay with the take.
- Independent mathematical and physics reviews covered cut isolation, singular knee and toe directions, occlusions, timing, extreme friction and load, wrong weapon ends and low sampling rates. The video checks used all 30 takes unarmed and with a sword. Every comparable take reduced measured sliding, with one take lacking measurable plants. Rapid ankle direction and hip-relative ankle agreement still need review. Projected shaft direction is ambiguous when the grip is hidden. Private footage, annotations and generated motion stayed local.
- Passed 474 JavaScript tests, 53 native tests, the native mocap AddressSanitizer check and 13 native/WASM replay comparisons. Offline Chrome checked take controls, original overlays, manual weapon edits, long recordings, all six rigs with and without props and Pages routes. Verified the two automatic variants and the hand-reviewed variant through GLB validation, Godot, Blender and the offline review player. A separate subframe check found residual floor crossings during Godot interpolation.

## 115. Godot video contact interpolation

- The baked viewer checks floor clearance strictly between keys in stock Human video clips. A vertical correction moves the ankle, sole and toe together and projects the knee onto the intersection of the two link spheres. It preserves horizontal contact coordinates. The sword rotates about its grip when a clear pair of keys interpolates through the ground. A deliberately low blade at either endpoint disables this adjustment.
- Independent maths and physics checks reviewed the bend plane, singular cases and prop midpoint. Tested 15 interior times per interval across 90 local exports. The viewer retained the saved poses and eliminated measurable horizontal displacement from the correction. Foot and blade crossings were below one micrometre. The checks included over 3.9 million link-length comparisons, synthetic toe and blade crossings, an intentionally low key and the existing 156 baked fixtures.

## 116. Video motion for stock and custom skeletons

- Full-body capture measures the person once. Every target uses the same time samples, gap recovery, turn and jump estimates. Transfer uses the source roles of edited bones, the destination proportions, additional branches and the actual prop socket. Quadrupeds can step diagonally or reach with the performer's arms.
- Weapon direction tracking is optional and starts off. The search has short, medium and long settings, with manual marks and a reverse grip. Changing size or enabling tracking on an existing take rescans its missing measurements. The attached model stays the same.
- The native and WASM guided solve now sizes the pose and contact buffers from the rig. It retries difficult swings using a finite chord estimate and two-link leg placement. The Godot baked viewer projects named support roles and prop attachments between saved keys, including on renamed custom rigs.
- Separate maths and physics reviews checked singular configurations, grip clearance, edits to the skeleton and the limits of reach. All 53 native tests and the AddressSanitizer mocap check passed. The local 30-take matrix passed 1,320 reconstructions and GLB validations. Another 3,600 low-rate, friction, smoothing and load cases passed. Browser checks covered all six rigs and six edited versions with and without props. Godot checked 132 sampled exports at 194,040 times between keys. No source footage, detector samples or personal exports are included.
- These checks measure constraints and continuity. A monocular human performance cannot supply true animal forefoot contacts. Long bodies can still slide during tight turns, and a partly hidden shaft can point the wrong way. Compare against the footage before accepting a take.

## 117. Replay the performance that was saved

- Separated video playback from the fixed-stance test. Legacy recordings still simulate in Studio and Windows Lab. The player now states what the error measures. The in-place format omits the world-space pose history, so travel has to be reconstructed from footage.
- Added Studio .afvideo storage for the rig, uniform timeline, exact joint positions, prop directions and pre-correction comparison. Open uses a fresh core, validates a bounded binary header, checks dimensions before allocation and rejects bad times, lengths and nonfinite points. Playback requires no media access.
- Verified the full 24-hour sample ceiling with an 80-bone rig, compared the original and restored poses across the 30-take matrix, and checked byte-identical GLB export after reopening. Chrome tested the supplied legacy file and locally reconstructed travelling motions offline, with 24 stock and custom browser round trips. Passed 494 JavaScript checks and 13 native/WASM comparisons.
- Blender now fits handle corrections between video keys for validated foot and prop chains. Independent maths and physics reviews checked the two-link projection, quaternion controls and fallbacks. Tested 132 private GLBs and 194,040 intermediate poses. Saved keys stayed intact. Singular and extreme curves can still cross the floor between samples.

## 118. Mocap first across tracking methods

- All four tracking methods start in Video motion with guided physical correction enabled on stock and custom rigs. This applies to full-length recordings and repeating previews. Full body and upper body share their detector data. Side and front views share marked points. The separate in-place test and editable walk keys remain available under Playback.
- Upper-body capture reconstructs the visible torso and arms, infers hips for cropped inputs and holds an opening support stance. Estimated legs supply no jump or ankle observations. Marked footage can drive a single segment or direct a prop from grip to tip. Both partial modes allow manual jump marks and optional estimated travel. The Studio file keeps the view and repetition setting. GLBs contain a single pass.
- Independent maths and physics reviews found long forefoot excursions, an ambiguous half-turn, abrupt prop rotation on low grips and a vertical jaw swing through a floor constraint. Corrected the support geometry, turn bounds, estimated prop depth and native swing retry. Fitting depth cannot recover real off-camera movement. Two points specify only a planar direction, and estimated travel without visible feet can slide.
- The offline browser covered 96 method, skeleton and load combinations. The private video sweep checked 1,320 full-body cases and 3,240 partial cases with GLB validation. Marker stress inputs used pairs derived from visible landmarks. Browser checks used actual patch tracking. Separate cropped and stress runs covered 2,400 upper-body cases and 3,600 solver cases. The 53 native tests, mocap AddressSanitizer check, 104 focused video checks, 13 recording comparisons and 14 walk comparisons passed. Shortened the Windows help after its narrow-layout test caught overflow. Rebuilt the Blender package and checked all 14 help topics.

## 119. Name the selected video target

- Full body and Upper body now show the destination rig after an arrow each time the tool opens, including edited names. The source guidance still calls for one visible person. Side and front tracking remain available for other subjects.
- Updated Studio help and both written guides. Checked the menu in offline Chrome on all six stock rigs and six edited versions, with and without props. All 24 target setups and their four tracking methods passed. This change affects presentation only.

## 120. Keep the performance through contacts and occlusions

- Compared synchronized source and projected poses across all 30 local takes. Used the motion of visible wrists to guide the arm fit, carried missing limbs through torso turns and recovered short bilateral leg and arm misidentifications. The repairs leave the observation bank intact and skip manual landmarks.
- Separated toe heading from pitch. The contact fit now shares a difficult reach across nearby samples, allows toe pivots and releases low shuffles even when every other video sample repeats. An inferred quadruped forepaw can take a partial step toward a reachable contact while preserving body travel and lift.
- Optional shaft tracking now distinguishes single-hand evidence from sustained two-hand alignment. It discounts cropped wrists and keeps more time for a low socket to turn through a floor constraint. A second weapon, motion blur and long hidden intervals still need review. The animated prop has the target rig’s length and grip.
- Independent maths and physics reviews caught a cropped wrist reversing a blade, a compressed shuffle, a forepaw snapping at an elbow limit and a low prop reversing depth. Added regression cases for all four. The 539 JavaScript checks, 53 native checks and the native mocap AddressSanitizer check passed.
- Reconstructed and validated 1,320 full-body cases and 3,240 upper-body and marked cases across the stock rigs and six edited versions with and without props. The marked stress cases used landmark pairs. Also validated 360 separate exports with hand-guided weapon directions. The comparison against the previous release used automatic results only. Visible low-foot drift decreased across all tested targets. Quick turns, cropped steps and uncertain depth still produce slip. Footage, per-frame measurements and user exports stay local.

## 121. Foot support through turning captures

- Kept the shared contact goal conservative and gave strong anchors additional bounded reach. Knee travel and ankle travel have separate limits. A heel can lift onto its toe. During release the solver can restore a last grounded toe by a small pitch change only when the original frame had support.
- In full-body capture with physics on, inferred front paws can take staggered steps on fast turns. This leaves the hind timing, body direction, airborne poses and arm-driven paws alone. The pre-correction copy stays independent. The correction readout includes the step. At the edge of a fade the local weight now limits contributions from adjacent samples.
- Separate maths and physics reviews tested 720 stock and edited full-body cases on the 30 local takes, with and without the tracked prop. They caught a near-zero weight overflow, a toe heading jump on release, a tightly folded elbow spike and support gaps during heel rise. All 168 synthetic turn cases, 53 native tests and the AddressSanitizer mocap test passed.
- Compared the same pairs of low feet with visible slow source ankles during turns above 3 degrees per sample. Mean horizontal speed fell 12–40% versus phase 120 across the 24 setups, including pairs where a paw now takes a step. On pairs grounded in both versions the reduction was 26–40%. The independent high-swing speed check changed by less than 0.01%. The largest remaining slides occur on long-bodied rigs taking tight turns. Contact geometry does not establish free balance.

## 122. Recover the weapon end when hands overlap

- A single-hand fallback uses the holding forearm and nearby shaft observations. A sustained change of grip can override a shot-wide assumption. Cropped wrists, short projections, manual direction marks and the explicit reverse option are handled separately. The floor adjustment can keep both depth directions available until the shaft can rotate back through the camera plane.
- Compared automatic directions on the same 320 local human reference frames. Mean projected error fell from 27.05 to 22.84 degrees. Errors above 90 degrees fell from 40 to 31 with no new reversals in this sample. Four samples worsened by 22–31 degrees. Check crossed grips, two weapons and shafts seen end-on. Manually pinned takes are separate and were excluded from automatic scores.
- Independent maths and physics checks covered reversal symmetry, direction marks, low sample rates, cropped hands and low sockets. All 545 JavaScript tests passed. Reviewed source overlays and turn samples for all 30 takes. Validated 1,320 automatic and unarmed cases plus 360 hand-guided variants on six stock and six edited targets. All 1,680 baked files reopened in Godot at each key and midpoint. The original video, review player and exports stay local.

## 123. Refitting paws around tight turns

- Added a side-effect-free contact preview to the native solver and Studio bridge. It uses the same IK, floor limits and stance as integration. The turn fitter only adjusts inferred forepaws when physics correction is enabled. It tracks observed intervals separately so a genuine shuffle can separate two holds. Capture comparison, hind steps, arm-driven paws and flight retain their source paths.
- Estimated horizontal support motion on each side of a recovery step. Limited changes using the wrist reach disc, the angular margin of both foreleg links and a bound on their combined displacement. Applied corrections before integrating floor friction. Short and low-rate holds can benefit without adding a synthetic step.
- Independent maths and physics reviews found and addressed nearly straight wrists, elbow spikes and a false hold across a visible step. Verified 720 tracked and unarmed cases from 30 local takes on the six stock and six edited rigs. On the previous release’s grounded pairs with slow visible source ankles and more than three degrees of hip rotation per sample, mean horizontal speed fell 15–27% across the quadrupeds. No increase in intervals above 35 degrees for either foreleg link. Some individual contacts still slide, especially on the crocodile. These measurements include pivots.
- All 53 native tests, the AddressSanitizer mocap run and 168 synthetic turn trials passed. The synthetic cases cover missing observations, turns, reversals, deep crouches, scale changes, loaded and unloaded rigs. Neither source footage nor extracted poses are part of the repository.

## 124. Weapon direction through occlusion

- Used recent hand order through two-hand crossings. A single-hand fallback discounts weak sleeve lines when an arm is clearly extended and preserves sustained backswing evidence. Short hidden grips can bridge compatible sightings. Longer gaps, conflicting observations, explicit grip reversal, shot boundaries and hand-marked directions keep their own handling.
- Compared the last release and the new tracker against 320 sampled human shaft directions on each of two scans of the original video. Automatic errors over 90 degrees fell from 31 to 24 and from 30 to 23. No new sampled reversal appeared in either comparison. In the first scan the mean projected error fell from 22.84 to 19.81 degrees. The hand-guided versions did not contribute to the scores.
- For each reference sample, separately masked three or five frames of shaft evidence, with and without arm detections. With both arms and shaft hidden for five frames the wrong-end counts fell from 87 to 71 and 89 to 73. Long dropouts, two weapons, depth ambiguity and end-on projections still need manual review.
- Separate maths and physics reviews checked grip symmetry, manual marks, dropouts, shaft rates, floor clearance and preservation of the captured joints. All 551 JavaScript tests passed. The local matrix covered 1,320 full-body cases and 360 separately marked exports plus 3,240 upper-body and marker comparisons on six stock and six edited rigs. Video, pose data and review files stay local.

## 125. Foot contact through tight turns

- Applied the contact preview to measured biped feet and quadruped hind feet in Full body. Inferred front paws still have their own step recovery. Fit offsets in the horizontal plane, refit using the displacement each leg can reach and check both links across each interval. Keep the original swing and airborne measurements. Arm-driven front legs skip this fit.
- Separate maths and physics reviews caught close elbow passes on the elephant and cheetah. Added a conservative fallback and a crossing regression. Of 604,160 guide link checks, none exceeded the angular bound. The integrated count of intervals above 35 degrees for upper or lower links fell from 722 to 682 with no new cases. This guard does not enforce full-body self-collision.
- Compared 30 takes at 30 Hz on the six stock and six modified rigs, bare and with a tracked prop, against 85ba2c5. Across the 720 comparisons, mean horizontal pad speed during grounded turns fell 19.7–20.4% by rig group and load. The test holds the previous ground sample selection fixed. Its slow-ankle condition and three-degree hip-turn threshold include real toe pivots. Crocodile and elephant turns still have visible drift.
- The source pose stream remained unchanged. Peak root difference was under 0.020 mm. The 168 synthetic stress trials passed, including different scales, missing feet and lifted limbs. The tests exercise renamed custom bones and prop sockets. Personal footage and recordings stay local.

## 126. Covered swings and overlapping grips

- Recovered the projected heading through selected occlusions with compatible sightings no more than 0.85 seconds apart. Preserved variation in the hidden swing, camera depth, marks and shot boundaries. Rejected paths with fast wrist motion, sharp reversals near the gap or large angular travel. Nearby wrist evidence disambiguates a two-handed half-turn. A visible forearm and grip can resolve a brief overlap without changing the user's reverse setting.
- Independent maths and physics reviews exposed an exact half-turn rounding issue, a sparse-rate reversal and a scan-dependent error during an overhead crossing. Added regressions for all three. In the first scan the sampled crossing at 79.90 s improved from 173.23° to 19.52° of error. Both scans still had 22 of 320 automatic direction errors over 90°. The 3,840 masked cases had 41 fewer wrong ends and no new errors over that threshold. Long gaps and dual weapons remain ambiguous.
- Reviewed sampled turns and weapon headings in all 30 takes. Checked 1,320 full-body cases, 360 separate hand-guided exports and 3,240 partial-body and marker cases. Godot loaded all 1,680 full-body GLBs and checked 12,125,464 links. Blender parsed the same files and imported 192 clips with 29,112 sampled keys. All 560 JavaScript tests, 53 native tests and the AddressSanitizer mocap check passed.
- Updated Studio help, the main guide and audit. Added the [video motion guide](docs/video-mocap.md) to the Windows package. The local review player now compares foot travel on bipeds too. Private video, references and exported takes are excluded from the published build.

## 127. Recover the far side of a walking performer

- Reproduced the missing swing in an 11.88 s side view. Full-body video motion now estimates a walk's half-stride from alternating ankles and the near arm, then borrows the visible swing at that offset when the other arm is hidden. Reduced excess out-of-plane leg depth during the same steps. Each take has a recovery switch and playback reports the estimated side.
- Maths and physics reviews covered mirrored input, cadence, nonfinite and off-screen landmarks, jump marks, manual corrections, cuts and intermittent weapon evidence. Limited the rate of recovery around a visible hand and preserved the original frame timings. Added eight automated tests, including a single fast loop.
- Verified 48 exports across the six stock and six edited rigs, before and after recovery, with and without props. Studio round trips and GLB validation passed. Godot checked 1,246,960 links. Blender imported all 17,184 sample keys. The browser downloads matched the corresponding human GLBs byte for byte. The [audit](AUDIT.md#side-view-walking) records the measured changes and limits.

## 128. Keep the last heel grounded and flag a possible performer change

- Tested four camera views from the [Pose2Sim single-person demo](https://github.com/perfanalytics/pose2sim/tree/main/Pose2Sim/Demo_SinglePerson/videos) and the [Sports2D demo](https://github.com/davidpagnon/Sports2D/tree/main/Sports2D/Demo) offline. The outdoor shot switches subjects after a dropout. Capture now asks the user to check the performer at the suspect time. It can separate brief discontinuities without inventing the missing motion.
- In camera four a fading anchor lifted the last grounded heel by 11 and 21 mm on two samples. When a toe roll exceeds its pitch limit, the native solver now retries a measured heel strike at floor height with shorter reach. Both samples returned to contact. The toe can still turn sharply between adjacent holds. Airborne controls and the opposite swinging leg passed.
- Reviewed 144 stock and edited cases across the walk and the five public videos with and without props. All 53 native tests and the AddressSanitizer mocap test passed. Public and private video files stay out of the distribution.

## 129. Check left and right through a turn and refine visible arms

- Detected repeated whole-body label exchanges across a continuous shot. Required a clear anatomical reference and an abrupt change in the 3D shoulder line. Keep independently consistent arms and face direction. Respect manual marks and optical cuts. An uncertain trim can leave labels unresolved. Playback flags repaired takes for review.
- Fitted each visible elbow around the shoulder-to-wrist axis after transfer to preserve custom proportions. Limited changes to 50 mm and shared the remaining angular travel across neighbouring samples. Excluded sockets, branches, forearm grips and quadruped support chains where the adjustment could disturb another constraint. A disproportionate custom arm test reduced unintended wrist movement from 43 mm to zero before physics.
- Independent maths and physics checks covered the walk, a fresh scan of all 30 action takes, the four kick cameras and the outdoor clip. All 96 quadruped checks with the elbow pass enabled and disabled preserved front pad placement. Verified the slow loop window, manual marks, early arm reacquisition, motion through a turn and loss of tracking near a cut. See the [audit](AUDIT.md#more-camera-views-and-a-fresh-action-scan) for errors and remaining limits.
- Final action scan verification covered 1,320 exports and 166,144 samples across six templates and six custom variants with and without props, automatic shaft tracking and arm-driven quadrupeds. Every recording reopened and rebaked identically. GLB validation reported zero errors or warnings. All 574 JavaScript tests passed.

## 130. Recover lateral travel and release the heel during camera pans

- Matched floor texture outside the legs and compared its direction with visible low feet. Applied the estimated travel to the target before physics, reset it at cuts and kept the prop direction independent of translation. Added camera choices per take and a player that can follow the rig.
- Repaired brief leg swaps using corroborating strides on both sides of the error. Limited knee straightening during a releasing toe contact. Kept flat-footed fades unchanged after a broader adjustment increased jerk on loaded quadrupeds.
- Independent maths, physics and visual reviews covered the side walk, symmetric zoom, mirrored motion, knee release and edited poses. On the original walk, 349 independently selected stance intervals averaged 0.055 m/s of ground-plane motion on the human, down from 1.56. The rig travelled 18.08 m. This estimates distance from the rig, without a surveyed ground plane.
- Verified 24 stock and custom walking setups with and without props, their previous outputs, exact recording replay and all 48 GLB imports in Godot and Blender. Two short profile crossings no longer reverse the legs. Remaining heel-roll and knee-speed peaks warrant visual review.

## 131. Check a weapon across a crossed grip

- Tested a second width of image contrast for weak weapon sightings. Required a visible grip, rejected lines towards the shoulder and checked either side of a brief crossing. Rejected alternating faint end points. Increased the number of angular smoothing passes only for a tracked prop with smoothing enabled.
- Separate reviewers checked equations, physics and source images. The two observation banks, 6,400 masked trials, opposite grips, manual marks and pixel bounds informed the changes. All 169 video tests passed. The 30-take human replay improved from 22 to 19 of 320 reference projections over 90° and from 19.42° to 18.45° mean error. 244 were within 20° versus 245 previously. Additional angular passes traded 0.39° mean error for fewer abrupt 3D turns.
- The reference measures individual projected directions, not a count of visible 3D reversals. In two flagged frames the requested right-hand weapon is hidden or cropped. The labelled set and footage stay local. A single socket cannot follow two weapons simultaneously.

## 132. Keep a fast marked swing in depth and reuse corrections on other rigs

- Fitted the unknown depth of conflicting projected tip directions. Restore the inferred tilt wherever the neighbouring keys allow it. Finish free runs in time order, then check tip clearance with room to turn into depth and back. The playback view warns when it inferred a shorter projection for fast marks.
- Added Save marks, Load marks and Next mark. Loading validates source metadata and sample times before applying changes. Existing edits take priority. A local file of 67 reviewed directions accompanies the private player and is excluded from the public build.
- Replayed the action video from Chrome, detected 30 takes and validated 1,320 automatic and 360 assisted GLB and Studio recording round trips. Godot and Blender also imported 120 human files. The player passed 30 synchronized peak checks, all 240 export links, relinking checks on the walk and narrow-screen checks. See AUDIT.md for error distributions and remaining issues.

## 133. Limit fast body turns before solving a long rig

- The high velocity at the elephant's grip in take 16 originated in a rapid change of torso heading. Spread extreme turns in either direction around the action. Derive the limit from horizontal reach, maintain the continuous rotation across ±180 degrees and keep chest interpolation on the pelvis side of the antipode. Added a per-take opt-out.
- The more aggressive 6 rad/s candidate lowered peak trunk speed further but increased forefoot slide and moved the chest farther from the source. Kept the 8–12 rad/s range. Independent reviews checked winding, sparse observations, shot boundaries, turn fidelity and measured foot motion. All seven recordings ran on six stock and six edited skeletons with and without props. Repeated the 1,320 automatic and 360 assisted action cases. The side walk was unchanged. See AUDIT.md for tradeoffs.

## 134. Follow the hand and weapon through a crossing

- Used a bounded window of grayscale exposures to separate shaft motion from stationary texture. Aligned the samples for coherent horizontal camera motion. Stored only a few candidate lines per pose, with the source time range so that a subsequent split invalidates cues crossing the boundary. Correcting the grip also clears those cues.
- Refined crossing and release directions using independent hand, contrast and motion evidence. Preserved manual aim, shot boundaries and the unarmed path. Eased tilt at a fixed projected direction and gave feasible floor-clearance paths priority within the 16 rad/s budget. Added a rear reach using the elbow triangle for a sustained wrist collapse. The direction through hidden frames is still an estimate.
- Replayed all 30 action takes, including stock and edited rigs, unarmed, attached and tracked. Separate reviews checked direction signs, camera pan, angular bounds, elbow bend, hand clearance, pixel positions and unlabelled frames. The extra visual review caught false changes in takes 2, 8, 21, 24, 26, 28 and 30. The final human check gave 2/320 wrong ends and 10.50° mean error. A separate difficult set gave 2/45. See AUDIT.md for the controls, remaining uncertainty and contact tests. All 192 video unit tests passed.

## 135. Use ankle flexion to settle a planted paw

- During a quadruped turn, solved the two links below the knee or elbow on the circle where their reach spheres intersect. Accepted only reachable horizontal changes that reduce the local objective, stay within the guide angles and preserve sole pitch, toe heading and contact height. Reused one scratch chain across legs. Preserved arm-driven forelegs and biped contacts.
- The native contact solver exhausted its substeps in four of 176 synthetic pivots. Retried those shots with the standard fit from the original poses, rebuilding the contact plan and resetting native state. Regression tests compare the complete retry to a clean standard solve. Unrelated errors and failed retries propagate.
- Physics, maths and visual reviews checked the geometry and limits. All 720 action cases and 24 side walks in the independent comparison completed with no retries. The 50,925 matched quadruped stance intervals retained their ground contacts. Summed pad travel fell from 194.48 m to 162.05 m. On 5,316 confirmed tight-turn forepaw holds mean speed fell from 0.562 to 0.454 m/s. Sliding remains visible on extreme turns. The strongest limit is how far a short leg can reach as the shoulder turns.

## 136. Recover short projected handles and inspect depth

- Retained the best compact contrast near the hand in the same bounded motion window. Required consistent exposures on both sides of a reversal, agreement with an independent line and a clear gap from manual edits. Restricted extended-arm corrections to repeated lines near the hand. Restored projected length where a sustained moving line and both neighbouring angular limits permit it. No recording-specific times, angles or rig names are used by these estimators.
- Compared all 30 takes on six stock and six edited rigs with and without props. Recorded 10.37° mean automatic error and 2 over 90° on the 320 original samples. On 45 additional difficult samples the mean was 17.29° and none exceeded 90°. Kept both ambiguous original labels. The reviewed export uses 67 optional marks separately. See AUDIT.md for measurements, including the limits of this comparison.
- Verified 1,680 GLB and Studio recording pairs, all 12 local review pages, time synchronization, file navigation, the wrist and depth shortcuts and the Godot import. Rechecked the isolated native consumers and updated Studio help, the README and Godot and Blender instructions. The private review opens in automatic mode.

## 137. Keep the foot stable through a short elbow sweep

- After fitting the ankle, rotate both links together about the vertical through the elbow. Bound the added yaw and its speed and require a decrease in the local error. Reject any rotation that increases travel on an adjacent held pad or protected toe before the native solve. Keep the measured toe heading and support heights. Tests check foreleg angles, link lengths, pad and toe travel on all four quadrupeds, including loaded and edited rigs.
- Independent geometry and physics checks covered 5,200 randomized cases and 480 quadruped replays. The 720 matched action runs and 24 side walks kept their contact and flight counts. All 176 stress tests completed, three through the existing fallback. Crocodile 95th-percentile forepaw speed on matched turns fell from 4.010 to 3.923 m/s. Source review still found skating during rapid turns. Rejected an earlier lift that removed support during the pivot. See AUDIT.md for the measured tradeoff.
- The local review compares the new pose to the previous build, draws recent foot positions and links to the peak slide and largest reduction on matched turns. The 30 takes, MP4 and recordings remain local.

## 138. Recover short passes through overlaps and the top of the image

- Fitted short single-hand passes between independent sightings using motion rays, the forearm and hand orientation. Require a consistent grip before inferring an overhead crop and shorten its projection through depth. Respect cuts, marks, pose edits, reversed grips, missing observations and conflicting strong sightings. Added regressions for the angular limit where a correction rejoins the original motion.
- Separate math, physics and visual checks covered 30 action takes, forward and reversed grips, projected length and clearance. The stock human mean on 320 original marks moved from 10.37° to 9.87°, with one discrepancy over 90°. At that sample the second weapon is visible and the primary blade is hidden. Its path remains an estimate. On targeted visible samples the mean went from 33.9° to 3.2° in take 27 (85 samples) and 12.6° to 5.4° in take 28 (37 samples). Those diagnostics were used during development.
- Added separate local internet checks using six public golf and tennis clips. All 144 stock and custom runs with and without props reopened. This change alone made no difference on those clips. The first independent 35 labels showed a large error on an outdoor serve. See the subsequent audit for results kept separate from the action footage.

## 139. Fit an inferred forepaw across a rapid pivot

- Search short sections of a turn for a lower-slip path. Reconstruct the two links by sphere intersection, test the other paw against the accepted path, and retain an unmodified solution. Limit changes in elbow rotation, ankle bending, sole rotation and acceleration, including the departure. Keep the original sole and toe heights and the toe heading. Skip measured arms, bipeds and whole-body flight. Restore the unmodified shot and use the prior solver if the new guide or native correction rejects the fit.
- Separate math and physics reviewers checked 480 full quadruped runs, 176 artificial turns, the second guide, rejected native solves, flight, rotations and link lengths. All 176 stress cases succeeded, one with the standard fit. All 212 video tests passed. Across takes 6, 19 and 27 the matched forepad travel in 1,080 turn intervals went from 25.63 to 20.58 m. The 95th percentile fell from 3.33 to 2.61 m/s. A few local changes went the other way. Limits apply to the contact guide before friction. High residual slide remains near extension.

## 140. Handle cropped feet, brief false detections and dominant background lines

- Added eight independent online sports clips to the local test collection. The first six exposed a false grip on court lines. The two extra moving-camera clips failed in the native guide in all eight human runs. Traced both failures to body poses, kept the native constraints and fixed placement before solving. Brief inverted detections inside a long gap no longer steer interpolation. A bottom crop with collapsed legs can blend in a heading-aligned stance, disclosed in the preview. A high-confidence ankle, including a visible tuck, protects the measured motion.
- A persistent undirected line can be background. Where hand motion and multiple independent rays agree, estimate a moving grip and handle a wrist folding across a repeated shaft. Keep both boundary directions reachable and protect supported holds. Verified reverse symmetry and the angular limit, including when smoothing is disabled. Separate reviewers checked synthetic inputs, visual overlays and the native guide. The original 1,680 action exports remained byte-identical to the phase 139 results.
- 637 tests passed. The eight online clips yielded 192 playable recordings and 66,912 poses across six stock and six edited rigs with and without props. All round-tripped and validated. Excluded end titles with no performer. This does not establish tracking accuracy. Five additional blind sets after the initial two exposed 55 misses above 90° out of 158 labelled equipment directions. Collected more test footage and kept two new controls separate.

## 141. Test hand-held props beyond the original action footage

- Added checks for sustained two-hand proximity and motion along a shaft. When background lines dominate a shot, a compact colored patch can support the moving grip. Require multiple independent motion sightings, reject the opposite hand, protect strong anchors, avoid isolated pulses and re-establish evidence after a dropout. Share one bounded path calculation for reverse grips and both kinds of evidence. Retain compact numeric cues only. Hold the last pose through a brief untrustworthy detection after the actor leaves the picture.
- The separate geometry and physics checks included 4,000 randomized grip paths, rotation and mirror checks, dropout tests and scale tests. The quality reviewer found that a better projected shaft can still leave the hands separated in depth. A trial two-link fit could not close the golf grip within the tested limits while preserving the projected wrists. Left that trial out. Automatic tracking still needs visual review.
- Added `npm run test:video:corpus` for offline local footage. Checked all 30 action takes and ten further online clips. All 240 online runs and 1,680 action cases loaded and validated with identical rebakes. Independent reviewers selected and labelled two new held-out clips. Of 74 marks, 73 were covered and 28 missed by over 90°. See AUDIT.md for results and scope. Changed the Studio guide and help to describe the estimates and how to inspect and correct them.

## 142. Keep the performer and original timing when a video starts or ends empty

- Waiting for the Studio recording revealed a gap in the offline footage checks. The local solver could use a trimmed range, while Play video motion still tried to solve title cards and empty shots. Three golf clips and the baseball clip rejected full playback.
- Added Trim to performer for non-looping body and upper-body motion. It defaults on for sustained empty ends and shows the source times before playback. The original take, source player, interior gaps, weapon and pose edits and manual jump supports stay available. The switch is saved per take. Shot fragments shorter than 0.2 s can be omitted at the boundary so that a cut never becomes an interpolated swing.
- Separate math, physics and visual checks found a half-sample jump tie, a near-edge apex losing takeoff support and two short shots that would have blended after trimming. Added focused tests for those cases, absolute offsets, the minimum duration and protected edits. Both amended clips played with all six stock and six custom rigs, armed and unarmed. The 30 action takes retained all 3,776 source samples.

## 143. Check the real Studio recording and score independent footage

- Added the ten public source fingerprints and 267 visual bearings. Only the test uses the labels. Missing samples remain visible, wrapped angles use the shortest directed difference, and weak projections count in the score. Added unit tests for the seam, thresholds, corrupt axes, trim offsets, coverage and regression warnings.
- The offline corpus test now waits for the actual Studio worker and a saved browser recording. Checked the source at both endpoints, shot duration, every sample time, physics ticks, prop presence, original and corrected pose banks, GLB validation and identical local rebakes. Replayed all ten clips on six stock and six edited rigs with and without props. All 240 cases passed the mechanical checks. The fresh scans gave 66 angular discrepancies above 90° across 266 scored marks. Tennis A and B each raised review warnings. See AUDIT.md for the source links, uncertainty and comparison with earlier observations.

## 144. Check the distributed audit

- The package verifier caught a missing local link from the audit to the public benchmark. Include the reference measurements in the Windows archive alongside the two example animations. Keep source videos and user recordings out of the distribution. All 655 tests passed, including the timing and direction checks.

## 145. Refine support and flight inside video physics

- Compared the existing solve with Cascadeur's published support, centre-of-mass and angular momentum tools. The principles overlap. Integrated bounded contact, ballistic and rotational fits into the existing correction pass. New captures use them automatically when evidence allows. Kept release comparisons in the offline test tools. Updated playback hints, Help and the video guide.
- The WASM bridge supplies owned snapshots of the compiled body masses. Flight uses the actual frame interval and includes the prop at its midpoint. Tests cover asymmetric mass, rotation, long tails, authored poses, hidden or tucked limbs, two consecutive flights, floor clearance, invalid input and locked prop directions. The physics review caught 179 mm of sideways movement on a fixed elephant marker. Constrained marker adjustments to height and verified 216 planar variations.
- Independent mathematics, physics and visual reviews rejected changes that worsened quiet supports or added launch friction violations. The final 960-pair check includes all 30 action takes and ten unrelated clips, on each stock and edited skeleton with and without props. Mean ballistic arc error fell from 149.4 to 87.1 mm over the 48 jumping variants. The difficult turn gains were small. The full results, remaining outliers and the comparison command are in AUDIT.md.
- Passed 705 automated tests and two additional default-path tests for a turning leap. Fresh browser checks passed 384 rig and prop cases on the side walk and 15 other clips. Of 267 independent equipment marks, 266 were scored and 66 still differed by more than 90°. Regenerated the private action comparison against a1b3ecc. Godot checked 1,680 GLBs including midpoints with maximum link error 1.14 µm. Blender read all 1,680 and imported 328. Checked 10,828 measurement links and 3,360 file links. No footage, pose archives or private labels are included in the release.

## 146. Reduce depth drift across a continuous foot hold

- The independent tennis serve exposes a sudden depth discontinuity between two foot anchors. Bridging the break outright worsened neighbouring steps. A further leg adjustment changed the visible knee motion. Kept the measured pose and added a bounded whole-rig depth adjustment to the existing physics pass. The same foot must stay supported throughout, and both its ankle and toe must stay near their initial image positions. This excluded a slow-motion airborne serve and a moving paddleboard after visual review.
- Preserve timing, screen coordinates, joint angles, tracked directions and the original bank. Both root and mass centre must have lower squared depth acceleration after rounding to the stored samples. A mathematics stress test at 900 m found a small rounding regression. The final check passed 2,000 seeded trials. The advisory now measures residual steps after all adjustments. A focused two-slide test checks that a resolved peak cannot mask another issue. Help and the guide explain how to use the take time.
- Independent physics, mathematics and visual reviews compared 960 runs on six stock rigs and six edited variants, with and without tracked props. Changes were confined to 19 runs in one independent serve. Grounded travel fell by 6.93 m with no new contact or flight faults. The human toe still moves 504 mm in one frame and the automatic detector misses a separate slow-motion jump. See AUDIT.md for the denominators and remaining limits.

## 147. Recover slow-motion flight and fit sudden depth changes

- The physics pass checks bilateral foot clearance, body rise and supported endpoints before fitting a slow replay. It respects manual marks. Review depth warnings after flight fitting so released feet no longer look planted.
- The maths review added a bounded two-link adjustment for abrupt depth changes. The solution checks every grounded edge, knee deflection, segment lengths, and root and mass-centre acceleration before committing a window. The visual review flagged launch timing, knee motion and residual sliding. See AUDIT.md for measurements.
- Replayed 960 pairs including all 30 action takes and ten independent clips on every stock and edited rig with and without props. The action exports passed all 1,680 replay checks. The 731-test run and subsequent focused checks passed. The slow-motion and depth refinements run automatically.

## 148. Recover complete inversions from the original frames

- Compared the filmed performer and suggested rig in the public Cascadeur AutoPhysics clip. Our first render reported a cut inside one continuous flip, lost two detections and dragged the hips along the ground. A second local pass now reads only sustained inversions as independent images. An inconsistent retry leaves the temporal track intact.
- Estimate a single continuous rotation from shoulders, hips and both legs. Retarget in a rotating frame and restore the motion around the loaded mass centre on a fixed-gravity arc. Test every point, grip, tip and boundary impulse. Reject unsafe arcs atomically. A large target can request extra airborne time, which playback now flags.
- Independent maths, physics and visual reviews confirmed all 24 variants of the public flip. All four Human variants kept contacts 17 and 34 relative to the crop. The armed edited Elephant required 42 intervals. The 334 video tests passed, including mirrored and hidden limbs, additional turns and malformed inputs. Recorded 2D hip-relative mean error dropped from 0.104 to 0.046 projected body lengths against 0.086 for the visible suggestion. The absolute hip trajectory still fell short because the performer landed on a mat. Angular motion follows the filmed turn and does not prove torque-free angular momentum conservation.

## 149. Compare public performances and preserve observed support levels

- Published a reproducible, opt-in browser comparison using original coordinates for 31 dance and 58 flip frames. Studio met all eleven primary 2D measures in these examples. The airborne portion still has greater absolute error, and dance hip travel is sensitive to normalisation. See AUDIT.md for the protocol, score table and limits.
- Kept range steady when a full leg tuck occurs over a stationary foot. For short, uninterrupted flips, estimate a higher landing only with bilateral evidence, stable scale, matching contacts and a clear step edge. Reject inconsistent camera drift, conflicting marks, intersecting limbs, loads or excessive contact impulses. The public mat fit is 173 mm. The new preview surface follows the camera and is disposed with the viewport.
- Preserved height in saved motion, validated landing fields and separate GLB metadata. Godot and Blender read the same 59 keys, including the raised root. The platform itself belongs to the destination scene.
- Independent maths, physics and visual reviewers checked mirrored motion, flat and delayed landings, camera movement, custom branches, grip tips, support impulses, gravity and contact timing. The 766-test run passed. Both official examples passed 48 variant checks. All 960 before-and-after pairs and 1,680 action exports passed replay. Fresh rescans of the side walk and 15 independent recordings passed 384 rig checks. Bearing results matched the previous release, including 66 errors above 90° across 266 scored marks. The private review and original clips stay local.

## 150. Follow the planted pivot through a weight transfer

- Checked full-size, reduced and mirrored re-encodes through Studio. A sudden stop with a confirmed rebound now counts as first touch. The three Human flips reach the mat at the same sample. A heel and ankle can corroborate a folded toe in a small image. A narrowed shoulder requires a verified return to two-foot support.
- Added a bounded leg fit for stationary balances. Integrate shared ground motion and test candidate anchors against every leg reach. Preserve the foot roll, fixed heights, original comparison bank, props and timing. Reject new friction failures, extra peak effort, larger planted steps and a sudden knee or ankle movement on release.
- Independent mathematics, physics and visual reviews covered 72 dance variants. Mean travel across 16,648 grounded steps fell 11.7%. The edited Elephant still has a 371 mm step. See AUDIT.md for limits and mirrored hip bias. All 772 tests, 144 public example variants, 960 paired replays and 1,680 action export checks passed. The public flip still needs better support immediately beside takeoff and landing.

## 151. Check hip elevation, airborne spin and neighbouring impacts

- Verified balances now use corroborating shoulder and ear movement to reduce vertical hip bias. The same algorithm runs after retargeting. It keeps the loaded contacts in place and declines to move a flat pelvis. Mirrored dance hip travel error fell to 2.92%. Using only torso scale on the original dance now favours Studio as well.
- During a complete inversion, bound orientation changes to 0.035 rad and check loaded angular momentum, changes of momentum, point accelerations, source displacement and clearance. Accepted 68 of 72 rotations. The solver retains the original when a checked bound fails. After estimating a raised landing, test a flexed support and a toe roll when the heel is observed above the ground. Recheck both ends and the actual prop tip after rounding. Preserve gravity, measured timing and prop direction.
- Independent mathematics, physics and visual reviews confirmed the original flip clears the impulse checks immediately beside launch and arrival. Across raised variants 23 nearby impulse failures remain, down from 40. See AUDIT.md for the separate airborne and mirrored results. Passed 362 video tests plus an additional below-floor regression, the 960 paired motion comparisons and 1,680 private export checks. A new held-out clip of a fast change of support exposed a flight the ordinary jump detector misses.

## 152. Recover brief flights during a change of support

- Added a third measurement from the public AutoPhysics video. This rendered input had no detected jump and a pronounced downward hip dip. Studio now measures opposite single-foot holds and checks for uninterrupted clearance of both ankles, heels and toes. It fits a gravity arc to the loaded centre of mass while leaving all limb vectors and tracked directions intact. It respects existing flight, edits, manual marks, loops, camera travel and the original comparison bank.
- In the public example Studio clears the floor on frames 75–80. The input clears it on 74–80 and the published suggestion on 73–82. All 24 target variants recovered the transfer. The two longest animals need an adjacent support. A mathematics check found a 43 mm reversal difference on one Giraffe. Selecting the smallest feasible change in world position made all 24 transfers time reversible in a paired check.
- Independent reviewers checked mathematics, loaded contacts and visual playback. All three public movements passed 72 browser, file and export trials. The 960 paired tests and 1,680 action export replays passed. The complete 796-test run passed, followed by 13 targeted checks including the two new ordering cases. The documented results include individual landing acceleration increases and the one-sample timing difference.

## 153. Reduce sliding at the peak of a four-foot turn

- Limit the largest shared pad and toe displacement first. In moving footage use only confirmed planted intervals. On a stable shot, refit reachable legs and offset the torso to preserve the loaded mass centre. Reject new support failures, extra floor contacts, broken branches and changed timing. Edited poses and manual grips keep their original solutions.
- Compared 960 body-mode runs on the 30 action takes and ten other clips, including every stock rig, edited proportions and both prop states. 80 changed. The pass reduced 141 supported edges, 28 in tight turns. Two previously invalid impulses moved into the friction cone and none left it. The worst of the public dance encodings fell from 371 to 241 mm in one sample. A 219 mm displacement in take 27 remains.
- The independent physics review measured a maximum link error of 0.37 µm. Corrections can redistribute knee acceleration locally, up to 4.22 m/s² on these captures. The focused tests cover branch protection, custom chains, fixed contacts and loaded compensation.

## 154. Keep the directed grip during overlaps

- Added independent second-palm evidence for a weak or hidden primary wrist. It requires corroborating primary directions, visible motion away from the crop, and a real primary dropout. Manual marks, the selected grip and reversal remain authoritative. Editing, swapping or unwinding invalidates stale palm evidence.
- Check a common background bearing against hand direction, moving shaft edges and the hand crossing. Validate the two outer transitions in the stored trial before accepting the recovered path. No changes to the body joints were detected in the isolated orientation checks.
- Separate paired tests reduced the count over 90° on baseball from 17 to 10, tennis C from 11 to 6 and tennis E from 9 to 5. On the paddle replay all 30 scored headings were within 20°, previously 11 exceeded 90°. One earlier mark was outside the crop. Restoring movement raised the summed squared direction differences in tennis E despite lowering the heading error. The focused suite passed 84 checks including stance and reversed-grip controls.

## 155. Fit a tucked knee and catch up to the filmed landing

- The tracked turn now keeps the original observations beside the co-rotating poses. Use the filmed hip-to-ankle gap to adjust the lower leg in a tuck. Preserve each thigh and the projected torso direction. Re-centre the loaded pose and require lower angular momentum variance, bounded torque, valid 3D bends and the same ballistic path. A more aggressive hip correction moved the near knee away from the film and was rejected.
- On a verified raised landing, estimate heel roll across the contact exposure. The projected pelvis must agree with the direction of a sliding support. Limit the endpoint correction by every planted pad and toe. Recheck the stored positions, both ends of the arc, surrounding friction and held tip before accepting. The original support solve remains the fallback.
- Added three browser checks against the published flip covering the 16 airborne exposures, seven tuck exposures and projected knee flexion. Native errors changed from 11.51% to 8.25%, 12.55% to 9.01% and 7.21° to 4.31°. The smaller and mirrored encodes gave 8.27% and 7.71% in flight. These are projected measurements. The torso still trails the repeated image at frame 412.
- 48 focused tests passed. The 72 loaded and unarmed replays across three encodes had seven fewer nearby contact violations (154 to 147) and no new ones. The maximum gravity residual was 0.00044 m/s². The local knee second difference rose by up to 35 mm in one sample. The overall peak stayed unchanged. Independent reviewers checked both the signs of the disk constraints and 3D knee orientation.

## 156. Fit a rolling foretoe at a reach limit

- A paw at full extension can still swivel about its pad. Solve for two compensating parent positions from the three fixed lengths and the loaded mass constraint. Leave near-tied mirror solutions and unreachable contacts alone. Verify the stored world coordinates, neighboring toes, branch ownership, speed and acceleration before accepting the whole interval.
- The independent mathematics review exercised 16,000 small geometries including mirrors, ties and large coordinates. On the 960-case differential, 22 runs improved across 109 grounded intervals, 24 of them in measured turns. No extra contact loss or grip motion was found. A local acceleration rose by up to 5.85 m/s² while overall peak acceleration did not rise.
- On the edited Elephant in take 27, the largest loaded foretoe step with a prop fell from 218.8 to 209.8 mm. Take 24 on the edited Crocodile is now the largest measured residual at 217.5 mm. On this class of motion the planted toe and pad are both near their reach limits. Treat the visible motion as unresolved.

### Verification for phases 153–156

The full action recording produced 3,776 samples and the same 29 boundaries. The paired matrix passed 960 runs and 177,384 samples. Reopening and rebaking 1,320 automatic and 360 manually guided action recordings passed for every take, stock and custom rig, including both prop states in the automatic runs. The separate walk and fifteen other clips passed 384 browser runs. The equipment comparison retained 266 of 267 marks and reduced the count above 90° from 66 to 39. The three public movements passed 72 browser checks. The audit records the fixed exposure windows, annotation sensitivity and residual slides. The isolated native build passed all 53 CTest cases.

## Recorded motion in the Studio timeline

- **Edit in Studio** opens the preview at the displayed sample. The full clip stays separate from the 120-step walk. Switching back restores the draft, its playhead and undo history. A suspended local video retains the split list and settings for the next take.
- Store sparse rotations over the incoming positions. Preserve props, landing level, comparison poses and timing. AFVM v2 adds correction keys and optional exact simulation times. Unedited uniform takes keep v1. GLB export bakes the corrections.
- Tested all six rigs, stock and custom, with and without props. Verified a live split jump, raw targets, an in-place simulation, key dragging, undo and redo, edited save/reopen and GLB playback. The untouched jump GLB was byte-identical before and after handoff. The handoff test now runs in the Pages workflow.

## Muscle response on recorded motion

- Measure cable tension, activation, moment arm and work on the actual recording clock. Use changes in cable length to avoid false damping when a rigid limb rotates.
- Project bounded, mass-weighted muscle displacements onto the captured skeleton. Keep the recorded root, foot contacts, prop axis, explicit keys, endpoints, flight and adjacent takeoff and landing samples intact. This is a constrained pose adjustment, not a new dynamic trial.
- Nine muscle checks passed, including 240 walking preset cases across all six stock and scaled custom rigs with and without props. Separate maths and physics reviews covered activation, rigid rotations, force limits and flight boundaries.

## Contact correction on edited performances

- Settle foot jitter and ease the acceleration introduced by pose edits using the recorded clock. Run the native mocap solver in bounded intervals. Keep motion outside the edit as the reference, with per-sample guards on slip, contact, pose, lengths and mass centre. Protect authored samples, prop direction, endpoints and unsupported flight.
- The physics review caught six arm edits with increased acceleration. Rechecking 60 armed and unarmed takes after the time-weighted fix found no increases. A second test caught short-legged rigs missing 3 mm jitter at 60 Hz. The guarded return test now reduces peak slip below 0.19 mm/s on those fixtures while leaving travel and pivots alone.
- Replayed 1,680 stored clips spanning 30 takes, 24 stock/custom and prop combinations, 211,456 samples. The test added a torso key and a timed pull, checked the source, clock, protected poses and slip, reopened the corrected file and baked a GLB. 21,251 samples received contact-pass changes, with zero skipped intervals. A separate all-preset stress test on 816 action, side and moving-camera clips kept four infeasible intervals at their input poses. These are replay checks on archived motion, not fresh video tracking or a visual quality score.

## Clip tools and playback in Studio

- Route Pose, Auto pose, muscle editing, profile import, contact correction, comparison and playback to the current recording. Keep the draft selection, trial, playhead and history separate. Start and Release can be set at exact recorded samples. Check the per-pull difference, motion curve and contact report before export.
- Start each solve from the source plus the current keys. Cancel superseded workers and defer results during drags. Store only immutable inputs in undo history. AFVM v3 retains the original banks, muscle routes, editable keys, settings and solved playback. The landing, clock and protected poses survive a save and reopen.
- In the integrated editor, all 916 automated tests passed. Offline Chrome verified all 24 rig and prop combinations, adjustment of an already corrected foot with Auto pose, the muscle trace and mute comparison, profile round trips, cancellation, mobile layout and byte-identical exports after undo. A real jump fixture ran through video tracking and playback. A separate maximum-length test saved and reopened 108,001 samples at 30 Hz with a pose key, muscle and sword.
