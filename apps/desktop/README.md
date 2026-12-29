# ActionFigure Physics Lab

Physics Lab is an offline Windows editor for custom rigs, walk poses, muscles and physical trials. It runs the C++ simulation locally and draws an orbitable skeleton with Win32 and GDI+. Lab opens and saves Studio physical projects. Use Studio to manage review history.

## Play a recording

**Try the jump example.** From the extracted Windows package or the repository root, open `fixtures/video/Jump.afmotion.json` in Lab with **Ctrl+O**. Press **Home** and then **Page Down** to land on the jump mark. Check for **Airborne** and zero floor force, then step forward with **Right** until the feet carry weight again. **End** shows the final raised hand.

### Transfer your own footage

1. In Studio, select the rig, prop and drive. Open **Video to rig → Full video · play once** and load a local video. Keep the whole body visible in a fixed shot. To undo a trim, click **Use full video**. Choose **Track movement**.
2. Review the detected jumps. For a missed jump, scrub to its highest point and choose **Mark apex here**. Leave space on each side for takeoff and landing. For full-body footage use **Playback → In-place physics test → Test in place → Play in-place test → Save in-place test**. Other modes use **Test physics → Play recording → Save in-place test**. For travelling motion use **Play video motion** and save a Studio `.afvideo` or export a baked GLB for Godot or Blender.
3. In Lab, open the saved `.afmotion.json` with **Ctrl+O**. Lab simulates the recorded rotations, muscles, prop and drive locally in the background. The document omits the source footage. The rig jumps in place at Earth gravity. Travel across the camera frame is not reconstructed.
4. The recording viewer leaves your editable trial intact. To change a mark or adjust the video influence, return to the video in Studio and save a new motion. Use **Export GLB** in Studio’s recording player for baked playback in Godot or Blender. For editable repeating motion instead, use **Walk cycle** in Studio and save an `.af.json` project.

### Check timing and support

Recordings span 0.2 seconds to 24 hours, with up to 108,001 input samples, 4,096 jump marks and a 192 MiB document limit. Studio shows the effective tracking rate. At the default 12 Hz, 2½ hours fit before the rate drops. At 24 hours, 1.25 Hz can miss short movements. Select a shorter section for finer detail, or mark jumps manually. Allow more time to simulate long recordings.

Playback stops on the final pose. Use **Space** to pause or replay, **Home** and **End** for the first and last samples, and **Left** and **Right** for frame stepping. Drag the timeline to inspect a landing. Gold marks indicate the requested jump apices. The blue target overlay shows the planned pose. **G** toggles the overlay. Drag the view to orbit, scroll to zoom and press **F** to fit. The floor, guide force, tracking error and loaded pads refer to the physical simulation.

For longer recordings, use **J** or **L** to move ten seconds backwards or forwards. **Page Up** and **Page Down** seek to the closest display sample at the previous or next jump mark. Beyond the first or last mark these keys seek to the start or end. Times use hours, minutes, seconds and milliseconds. The solver preserves the original duration. Long recordings can use extra samples around a jump and fewer in between. The timeline follows each sample’s actual time, so one step with the arrow keys can cover a different interval depending on the movement.

For each marked jump, Lab checks at full solver rate for loaded feet before and after a force-free apex. Contact through the prop or torso alone cannot count as a supported landing. Gold readings flag a peak tracking error above 50 mm, peak slip above 100 mm/s, missed landings or a final pose without loaded feet. Check jump spacing and reduce video influence or the lateral kick in Studio if a solve fails.

**Esc** or **Back to trial** returns to the unchanged trial. A progress bar appears during simulation. **Cancel** or **Esc** requests a stop and discards the partial recording. You can keep editing the trial as the worker releases its resources.

## Build a custom rig

1. Choose the closest of the six movement templates. Click **Create rig** and either copy the current motion and muscles or choose **Start with torso and legs**. Give it a name. The torso and support legs keep the selected template's gait. A bare scaffold starts with a chest grip and no authored pulls or pose keys.
2. Choose **Chest** in the joint list or click it in the view. Click **Add child** and name it **Crest**. Edit its parent and rest offset using X forward, Y left and Z up. Use **Pose keys** to animate the new joint in a walk. Repeat to build chains. Free branches attach to the body or an earlier branch outside the leg segments that the gait solver refits.
3. Change a point's mass in kg independently of its display radius. **Size** scales the skeleton and stride. Free offsets and radii are entered before scaling. Optional driven segments have individual length controls. Choose the **Prop grip**, press **P** and compare the loaded trial. The prop and underlying gesture come from the movement template.
4. Press **M** to attach a muscle to the new segment. After changing dimensions, use **Refit** to reset the selected route's slack length if needed. To remove a free branch, work backwards from the last bone and first clear its grip, key, drive and route references.
5. Use **Save project** to preserve the entire rig. Lab retains one custom rig alongside all six templates. From a template, choose **Custom → Return to my custom rig**. Save a separate file before starting another custom rig. A saved custom muscle profile requires matching bone names, parents and driver order.

## See the effect of a change

Wait for **Trial ready** and click **Capture A**. Change one setting and scrub the timeline. **Ghost A** toggles a teal skeleton from the captured simulation. **Overlay** toggles the planned pose. **Max** shows the greatest joint displacement and **COM** shows the centre-of-mass displacement, including the prop, in millimetres at the current sample. Both use world coordinates and the same normalized motion phase. A change of speed can change elapsed time at that phase. The comparison is held in memory until you replace or clear it. A rejected trial leaves A intact. Use matching bones, motion and cycle count.

For example, capture the relaxed trial, then raise a single route's excitation in **Pull**. The gold cable and inward arrows show the direction of a loaded span. A guide receives a pull from each neighbouring span. The arrows show direction only. Read tension in newtons below. Positive power means shortening under load, negative means lengthening. The displayed torque magnitude uses tension times the moment arm about the parent of the insertion segment. Compare a second run with only the selected route changed to observe the net response, including the balance controller.

## Get help in Lab

From a trial, click **Help** in the top bar or press **F1**. If you are in the recording viewer, press **Esc** first. The guide works offline. Choose a topic in the left column, use the arrow keys or scroll. **Home** opens the first walkthrough and **End** opens the shortcut list. **Esc**, **F1** or **Close** returns to the same trial and pose preview. Playback pauses while you read and resumes if it was running.

Start with **First walk** to try a sword slash or **Choose an editor** to decide when to switch to Studio, Godot or Blender. Choose **Video recordings** for the jump walkthrough. For a worked recovery example, choose **Kick recovery** and open `Recovery/slow-crocodile-fish.af.json` from the Windows package after closing Help. **Overlay** shows the planned motion alongside the simulation. The vertical gold mark on the timeline shows when the kick occurs.

## Run a trial

Build from the repository root with the Visual Studio generator and both native libraries enabled.

```powershell
cmake --preset native
cmake --build --preset native --target actionfigure-lab
./build/native/Release/actionfigure-lab.exe
```

The human opens mid-stride. Press **Space** to play and **P** to add the sword. Try a small lateral kick, then switch between **Assisted**, **Motors** and **Muscles** to see how the rig responds. A new simulation runs whenever you change a trial setting. While it runs, the viewport shows the planned pose. **Reset trial** restores defaults for the current rig and movement. Resetting a keyed walk asks before clearing its keys.

| Control | Action |
| --- | --- |
| F1 | Open or close the offline Help guide |
| 1–6 | Select human, dinosaur, crocodile, cheetah, giraffe or elephant |
| P | Toggle the rig's prop |
| K | Open the walk pose editor or return to trial settings |
| Enter / Esc | Apply or revert the previewed pose key |
| Delete | Delete the current pose key when no preview is pending |
| M | Open the muscle editor or return to trial settings |
| Ctrl+O / Ctrl+S | Open a Studio project or recording / save the active physical take |
| Ctrl+E | Export the simulated take as GLB |
| R | Toggle root motion |
| Space / Home | Play or pause / return to sample zero |
| Left / Right | Pause and step one sample |
| Drag on the timeline | Scrub through the whole trial, up to 601 samples |
| Drag in the viewport / scroll | Orbit / zoom |
| F / G | Reset the camera / toggle the reference overlay |

**Target** shows the authored motion. **Assisted** uses a stance guide whose force is reported in the timeline. **Motors** removes the guide. **Muscles** uses only tension actuators and shows the maximum interval tension in newtons. Adjust **Tension scale** to explore loss of control. **Drive strength** changes the requested motion correction in all drive modes. **Tension scale** changes the installed muscle force independently. A rig may slip, fall, or fail the solver's safety checks. A rejected change restores the most recent successful trial and its export data.

Walk speed and gravity are adjustable. Jump and leap use fixed timing at Earth gravity. Lift changes the height, and stride controls forward distance in walks and leaps. The landing of a turning leap differs from its starting pose. Looping replays the same trial from the start. Animal jumps are synthetic stress tests.

## Edit a walk pose

Choose **Walk** and press **K** or click **Pose keys** beside the rig library. A gold ring marks the selected joint. Try a nod with the human carrying a sword.

1. Choose **Head** and scrub to step 0. Click the **Y · Left** value, enter `1` degree and press **Add key**.
2. Set **Step** to 60 and change Y to `-1`. Press **Add key**, then play the walk. A single key rotates the full cycle. Two keys blend in both directions around the loop.
3. Choose either key from **Select key**. Drag the angle sliders to preview a change. Press **Update key** or **Enter** to simulate. **Revert** or **Esc** clears the preview. **Delete key** removes the selected joint's key at that step.

The joint list includes the root. X, Y and Z apply additive rotations in degrees from −180 to 180. The sliders have finer control near zero. The preview shows the authored target before foot placement and simulation. Apply the preview before changing steps, joints or panels. Only applied keys go into saved projects and baked animations. A failed trial restores the last successful walk and its keys.

Each walk supports 256 keys, one per joint and step. Steps 0–119 repeat each stride, with the closing sample returning to step 0. Gold diamonds mark the selected joint's keys and lilac diamonds mark other keyed steps. Leg edits can interrupt ground contact and cause a trial rejection. Start with small head or spine rotations. Jump and leap use their built-in poses.

### Keep a toe edit in the swing

Open `KeyedWalks/human-prop.af.json` from the Windows package and press **K**. Use **Select key** to choose the left toe at step 88. The Y rotation is −10°. The neighbouring keys at 74 and 99 bring it back to level for stance. Try −5°, apply and export with **Ctrl+E**.

In a balanced walk the default toe is level. Toe or claw keys can change its pitch and heading. The controller counts ground support only for sites touching the floor across the interval. It rejects a plan that needs a single support point or goes through the floor. Holding a claw raised during stance can still cause drift or a fall, especially under load. Watch **Max drift** across the whole take.

## Exchange a physical project

Use **Open project** or **Ctrl+O** and choose a Studio `.af.json` file. In compact windows the buttons read **Open** and **Save**. Lab selects the incoming rig and simulates a new take in its background worker. The current preview stays visible until the simulation succeeds. If the file contains Studio review history, Lab warns before loading the current physical take. Use a new filename to keep the original review data.

**Save project** or **Ctrl+S** writes the current physical take for Studio, including the rig, movement, prop, pose keys, root motion, speed, stride, lift, gesture, muscle routes, gravity, load, friction, strength, capacity, drive condition, kick and cycle count. A dot marks unsaved changes. Saving requires a successful simulation. Studio's review history and Godot's live events have separate formats. Use **Save profile** in the muscle editor for just the current muscle layer.

Lab remembers trial controls and pose keys for each rig and movement while the window is open. Muscle routes are shared across movements of the same rig. Walk keys appear as diamonds on each stride. Use **Root motion** to show the whole world-space path, or turn it off to keep the camera centered on the walk. This also controls the saved Studio travel option. CSV exports always use world coordinates.

## Export a baked animation

Use **Export GLB** or **Ctrl+E** after the trial finishes. The animation contains the simulated joint hierarchy, motion and attached prop, including all walk cycles. It uses the successful simulation even while viewing **Target**. If an edit fails, Lab restores the previous valid take for export.

With **Root motion** enabled, the suggested filename ends in `-world.glb`. Turn it off for `-in-place.glb`, which removes planned forward travel and keeps physical drift, jumping and landings. Use the ActionFigure baked animation tools in Godot or Blender to view the skeleton. The GLB contains animated nodes without a character mesh. Save a separate `.af.json` project to keep editing muscles and physics settings.

## Run a continuous walk

Select **Walk** and **Muscles**, then choose 1–5 **Cycles** in the header. Each cycle adds 120 intervals. The solver carries body motion and activation between cycles. The target pose and any authored excitation window repeat each cycle. The timeline marks cycle boundaries in lilac. **Loop** restarts playback only after the entire simulated run.

The optional lateral kick occurs once at 25% of the complete run. For five cycles this is sample 150. CSV export includes the whole run and its accumulated forward travel. Other drives, jumps and leaps use a single cycle. Returning to a muscle-driven walk starts with one cycle.

## Author a pull

Click **Muscle editor** or press **M**. Each rig starts with relaxed presets. Try **Pull** on the human's left knee. Set excitation to 10%, start to 12% and release to 72%. Play or scrub the take. The shaded interval on the activation graph marks the command window. The tension trace and six readings show the selected route's response. Drag sliders for quick edits or click a displayed value to type a precise number in the indicated units.

- **Route** selects, renames, adds and removes routes, up to 32 per rig. A new route starts relaxed. Place its mint origin and orange insertion along two bones and optionally choose a gold guide. Positions run from 0% at the parent to 100% at the named joint. Changing attachments refits the slack length to the default reference pose. **Refit** restores this length after a manual override.
- **Pull** sets the excitation window, active capacity, response time, slack length, stiffness and damping. Start must precede release. Existing valid settings survive a rejected edit. The activation and tension plots show samples from the simulated trial, including when viewing the target. The moment arm is a magnitude. Work refers to one solver interval.
- **Drive** controls the generated locomotion cables in **Muscles** mode. Inspect six channels at a joint or attached prop, scale one channel or the whole group, and adjust global capacity and response. The first force limit through the selected sample shows the solver tick, route, loaded pad count, limiting factor and force shortfall. Removing a prop clears any local change to its grip. Authored pulls remain active across drive modes.

Switching rigs keeps each rig's changes in memory. **Reset trial** preserves the authored routes. **Presets** restores relaxed routes. **Save profile** writes the current rig’s muscle layer as a standalone `.af.json` file. Use a separate file from your Studio project. **Load profile** reads the muscle layer from a profile or project for the selected rig. Motion, drive settings, pose keys and playback state stay local to the trial.

## Estimate muscle capacity

Choose **Route → Load anatomy** to load the rig's illustrative anatomical routes. The left knee starts with a 1% pulse from 18% to 55% of each cycle. The preset uses the unloaded reference pose even when a prop is attached. These are animation assumptions. The generated balance controller keeps its own capacities.

Select a route and open **Estimate**. Edit muscle mass in kg, fibre length in mm, pennation in degrees and stress in kPa. **Reset** restores the starting assumptions for the route name. An unrecognized name starts with 0.106 kg, 100 mm, 0° and 300 kPa, giving 10 cm² of fibre area and 300 N of axial force. Setting pennation to 60° halves that force. Values above 100,000 N cannot be applied.

**Apply force** copies the axial force into **Pull → Capacity** and runs a new trial. Only the applied force goes into the profile. Switching routes or rigs resets the estimator inputs.

## Inspect a drive limit

Select **Muscles** and open **Muscle editor → Drive**. **Edit** sets the joint or grip that receives a local capacity change. **Monitor** independently selects which joint or grip to inspect. Changing **Monitor** reads the existing trial without moving a reduction or starting a new simulation. Orange rows mark reduced channels when monitoring the affected point.

To see a limit, try the human walk with a sword and set **All capacities** to 0.45×. **First limit** pauses at the first sample at or after the earliest missed force anywhere on the rig. It switches **Monitor** to the limited joint and keeps **Edit** and all drive settings unchanged. The readout identifies the affected joint and exact solver tick. The button stays disabled when the trial has no limit.

**Export joint CSV** writes the monitored point's six drive channels over the whole run. Each row reports activation at the sample and mean tension in newtons over the last solver interval. Sample zero has no preceding interval and is omitted. A five-cycle walk gives 600 data rows. The default filename ends in `-joint-<point>.csv` or `-grip.csv`. Use **Export trial CSV** for the full rig's positions and contact measurements.

## Read the measurements

- The gold marker shows the center of mass. The green arrow shows ground reaction, scaled to 70 display units per Earth body weight and capped at twice that length.
- The force and activation plots scale independently to their peaks over the whole run. **Floor** reads the vertical reaction in newtons. **Assist** sums the magnitudes of the guide forces. Pad strips show loaded feet in mint for left and orange for right.
- **Max drift** measures the greatest point error against the target at the current sample. **Stretch** measures the greatest absolute link length error. **Foot slip** reports the fastest loaded pad.
- A lateral kick applies one impulse at the quarter mark. Multiply the slider value in m/s by the total mass including the prop to obtain the impulse in N·s.
- **Export trial CSV** writes the simulated points and measurements in world coordinates. With **Root motion** off, the viewport compensates for forward travel to keep the rig in view. The CSV retains that travel.

## Troubleshoot a trial

- **A control is unavailable.** Choose **Walk** for pose keys, speed and gravity. Select **Muscles** as well for multiple cycles. Turn on the prop to change its mass and intensity.
- **Only the target appears.** Wait for **Trial ready**, then select **Muscles**, **Motors** or **Assisted**.
- **An edit was rejected.** Lab keeps the last successful trial. Try smaller rotations or kicks. Check the feet for ground penetration. Resetting a keyed walk asks before clearing its keys.
- **A change is missing from an export.** Press **Enter** to apply the pose preview, then wait for **Trial ready**. Save a project to keep trial settings and keys. A profile contains only the muscles. A baked GLB contains fixed motion.

## Offscreen checks

```powershell
ctest --preset native -R '^desktop$'
```

The smoke test renders all 12 Help topics at four window widths and checks text fit, keyboard and scroll navigation, blocked editor input and preservation of the trial and pose preview. Review the pages in `build/native/native-views/editor/help-01.png` through `help-12.png`.

Recording checks exercise all six rigs with and without props, a 132-second solve and cancellation, malformed input, replay, scrubbing and jump navigation. The clock test covers every sample on a synthetic 24-hour timeline. See `editor/recording.png` for a human carrying the sword at the jump apex.

The test renders all 36 rig, motion and prop combinations in `build/native/native-views` and the muscle and pose editor panels in its `editor` subdirectory. It runs the full matrix with assisted motion, generated muscle drive, an excited route with local channel scaling and an anatomical profile with a changed knee capacity. It checks timing, grip removal, route limits, refitting, rejected edits, per-rig state, rapid resubmission and stale results. Export checks cover joint and grip rows, first-limit navigation and preservation of the previous file when replacement fails. Five-cycle trials cover all six rigs with and without props, including scrubbing and playback across seams. A separate matrix opens and saves 36 physical projects and checks the exported GLB for each trial. A keyed three-cycle trial checks rig and motion switches, stale results, malformed files and rollback after a rejected simulation. The test compares both root motion settings, checks the previous animation survives a failed edit and verifies the saved bytes of `editor/project.glb`. The matching `editor/project.png` shows world travel and pose keys. The `editor/cycles.png` view shows a five-cycle muscle trace. The `editor/pose.png` view shows a head rotation preview. The pose tests add, update, save, reopen and delete head keys on each rig with and without props. They also exercise rejected knee edits, invalid angles, step 119, the closing sample and the 256-key limit. To run without saving images, invoke the executable with `--smoke` and omit the output folder.
