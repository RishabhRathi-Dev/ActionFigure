# ActionFigure

**[Launch ActionFigure Studio](https://rishabhrathi-dev.github.io/ActionFigure/)** · [Offline HTML](docs/github-pages.md#download-studio) · [Hosting and routing](docs/github-pages.md)

Open the web editor in Chrome or Edge. The WASM solver and video tracking run on your device. Save your work locally before refreshing.

## Find the right workflow

Each editor includes **Help**. For a first exercise, play the human walk, add the sword and compare the motion. Then try **Kick recovery** with the crocodile and fish. To try video capture immediately, open [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) in Chrome or Edge, choose **Open** and select [Jump.afmotion.json](fixtures/video/Jump.afmotion.json). Use **F1** in the player for the landing checklist.

| I want to… | Open | Find help |
| --- | --- | --- |
| Run a live simulation, compare a change or play a baked clip | [Godot Muscle Studio](hosts/godot/README.md) | **Help** or **F1** in live and baked playback |
| Pose a skeleton, add keys or compare two edits | [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) in Chrome or Edge | **Help**, **F1** or **?**. Search and choose **Go to** to open the controls for a topic. |
| Capture a video, jump or landing | [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) → **Video to rig** | Choose **Full video** to play once or **Walk cycle** to edit a loop. |
| Inspect contact forces, test a kick or export a trace | [Windows Physics Lab](apps/desktop/README.md) | **Help** or **F1**. Use the arrow keys to change topics. |
| Bake a project into an Action or use a GLB in a scene | [Blender add-on](hosts/blender/README.md) | In the 3D Viewport press **N**, then open **ActionFigure → Help**. |

### Which file should I save?

| What to keep | Save | Open it in |
| --- | --- | --- |
| Editable rig, keys, muscles and physics settings | **Save** a physical project as `.af.json` | Studio, Lab, Godot or Blender. Keep a separate Studio copy for reviews and protected poses. |
| A travelling performance to replay or export | **Save video motion** as `.afvideo` | Studio **Open** restores the rig, full poses and timing. Corrected takes also include the original pose overlay. |
| A reusable animation library and state graph | **Animations → Save graph** as `.afgraph` | Studio **Open** restores the original clips, output rig, trims, branches, layout, timing and Auto physics choice. |
| A stationary physics test to simulate again | **Save in-place test** as `.afmotion.json` in the recording player | Studio or Windows Lab. Keep the original video to correct tracking or jump marks. |
| A finished animation | **Export GLB** from the player showing the desired result | Godot’s **Open baked GLB** or Blender’s ActionFigure add-on. |
| Live impulses, release and playhead | Godot’s **Save take** as `.aftake.json` | The matching Godot player. |

Press **Esc** to close Help in Godot, Studio or Lab. In Studio, **Help** or **F1** inside Video to rig and the recording player opens the relevant guide. Closing the guide keeps your footage and position.

**Command-line tools.** In the extracted `Tools` folder open PowerShell and run `./actionfigure-physics.exe --help` for examples. Try `./actionfigure-physics.exe human leap --prop > leap.csv` to save a sword leap. Every tool accepts `--help`, including [the streaming worker](adapters/worker/README.md).

## Capture a motion from video

### Choose a tracking method

**Video motion** and **Correct with physics** start on for all tracking methods, including walk cycles. Select any built-in or custom rig, choose **Video to rig**, load footage and use **Track movement → Play video motion**. The selected rig keeps its bone lengths, custom branches and attachment socket.

| Footage | Method | What drives the rig |
| --- | --- | --- |
| One visible person | Full body | Hips, upper body, legs, estimated depth, step contacts and jumps |
| Shoulders and arms in frame | Upper body | The visible upper body over an estimated stance. Choose **Follow arms** for a quadruped reaching with its front paws. |
| A visible segment on any subject | Track bone · side view or front view | Pick the target bone. Mark the parent and then the tip. **Rotate from first sample** preserves the starting offset. |
| A visible prop on any subject | Either marker view with **Weapon · grip to tip** | Mark grip then tip. The measured direction steers the prop already attached to the rig. |

In upper-body and marker views, mark jump peaks manually. **Estimate base travel** is optional because unseen steps cannot be measured and may slide. Change between upper and full body or between front and side views to reuse the same measurements. Walk cycle previews repeat the measured range and export one pass. Choose matching end poses or the repeat will have a visible cut.

### Match a human performance to a video

See the [video motion guide](docs/video-mocap.md) for a step-by-step check of planted feet, weapon overlaps and saved takes. Reprocess the original footage to apply a new tracker to an earlier capture.

When the camera follows a walk, **Camera motion → Auto** uses visible ground texture and planted feet to estimate sideways travel. **Show path** frames the world route. **Follow rig** moves the view with the performer. Exports keep the route. For a side-on walk, use **Full body** even when the far arm is hidden. Leave **Recover side-view walk** on to estimate the hidden swing from alternating steps. Turn it off for a deliberate one-sided carry. **Track bone · side view** follows a single marked bone.

1. In [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) or the offline `ActionFigure.html`, choose any stock rig or a custom skeleton. The arrow in **Full body → Dinosaur**, for example, names the destination. Automatic tracking follows one person in the footage. For a quadruped, **Opposite steps** pairs each front foot with the opposite hind foot. Choose **Follow arms** for reaching or swiping. Open **Video to rig → Full video · play once → Choose video**. Use **Full body** and **Track movement**. The default 30 samples per second helps with fast turns and strikes. Keep the camera still and the whole person in view when possible.
2. For an edited video, choose **Split at cuts** and check each boundary. If **Trim to performer** appears, review the suggested start and end times or switch it off for that take. Select a take and choose **Play video motion**. Pause, step one sample with **‹** and **›**, or scrub both views together. Compare the first pose, weight shifts, arm paths, jump and landing. Drag to orbit and choose **Video view** to reset the angle.
3. Leave **Correct with physics** on to guide the body along the measured motion while resolving floor contact, friction and foot reach. **Show original** overlays the reconstructed pose just before this pass. Watch the toes through a plant and release. To export that earlier pose sequence, close playback, switch correction off and play again.
4. Correct misplaced dots or jump times. The tracker uses visible wrists to guide strikes and estimates hidden limbs from nearby poses and body turns. Check the first clear frame after an overlap. **Motion smoothing** softens jitter at the cost of some detail. Disable **Estimate travel in depth** for camera zooms. Each take keeps its own settings while the video is open.
5. Use **Save marks** and **Load marks** to carry Shift-clicked tip directions between rigs on the same source timeline. **Next mark** steps through them. Weapon tracking starts off. Enable the rig’s prop before opening capture. Choose **Track weapon from video** to look for one shaft near the performer’s right wrist. For fast turns, try 30 Hz. The tracker compares moving lines against nearby exposures, checks each candidate against arm and grip motion and compensates for a consistent horizontal camera pan. Check both sides of a gap and any real changes of direction. Orbit to see whether a short-looking blade is turning into depth. A second weapon is not tracked separately. Choose short, medium or long to change the search distance. Changing the setting after capture scans just that take on playback. The rig keeps its own prop and socket. Try **Track weapon · reverse grip** for a backwards direction. For a local error, pause in the capture editor and **Shift-click the blade tip** in the video. Check nearby frames in playback. **Clear direction here** removes the mark. For a grip obscured by motion blur, try **From hand**, **Along forearm**, **Along both hands** or **Two hands with release**.
6. **Save video motion** stores the displayed performance in a local `.afvideo` file. Reopen it with **Open** in Studio for replay, comparison and export. Keep the video for tracking edits. Choose **Export motion GLB** in the player. Open the GLB in [Godot’s baked viewer](hosts/godot/README.md) or [Blender](hosts/blender/README.md). The file contains the reconstructed motion and no source footage. Save each take before closing capture.

This reconstruction fits fixed-length bones to the image and estimated 3D joint directions, follows hip travel and turns and estimates flight from jump marks. The contact solver uses the captured trajectory as an external guide. **Median wrist offset** measures the projected wrist error relative to the hips, divided by the visible torso length. The weapon percentage counts samples with a direction observation or manual mark. It cannot establish that the selected line is the blade. A remapped rig reports the source wrist offset.

**Contacts refined** and **Flight balanced** describe automatic corrections during playback. The solver checks both ends of the foot through a pivot. For a supported jump it uses the rig and prop masses to refine the path between takeoff and landing. In **Full body** it also reduces changes in airborne angular momentum when a small rotation is safe. Check the result against the source, especially when a foot or the landing is off screen.

During a tight **Full body** turn, physics correction shares small changes across consecutive planted samples. It uses visible feet on bipeds and hind feet on quadrupeds. With **Opposite steps**, inferred front paws can also lift and replant to keep the turn within reach. **Follow arms** keeps foreleg movement under arm control. The solver can flex the ankle while preserving toe heading, floor height and bone lengths. It eases off at a visible step, a fast bend or a close elbow pass. **Standard paw fit** indicates a shot where physics rejected the extra ankle adjustment and the original contact method succeeded. Use **Show original** to check the first planted sample, the pivot and the release. Cropped feet, overlapping limbs, camera movement and fast turns can still cause sliding or a reversed weapon. Review these moments against the source.

### Test a separate in-place physics recording

To see the result immediately, open [Studio](https://rishabhrathi-dev.github.io/ActionFigure/), click **Open** and choose [Jump.afmotion.json](fixtures/video/Jump.afmotion.json). In Windows Lab, use **Ctrl+O** on the same file to run the native solver. It contains the rig, local rotations, jump marks and drive settings. It omits the footage. You can also open [Jump.glb](fixtures/video/Jump.glb) in the Godot baked viewer or import it with the Blender add-on.

1. Choose the rig, prop and drive in Studio. Open **Video to rig**, leave **Full video · play once** selected, then choose [Jump.webm](fixtures/video/Jump.webm) or a local video. The example is an original 3.5-second animation with a jump and a raised hand at the end. For the example use Human, full body and select **Playback → In-place physics test**. Use motion from first frame, 12 samples per second and 65% influence.
2. The full duration is selected for videos from 0.2 seconds to 24 hours. To work on a shorter section, set the start and end. **Use full video** restores both endpoints. For longer sources, select a section of up to 24 hours. Choose **Track movement**. For one person, keep the camera still and show the whole body. A simultaneous rise of both ankles and hips suggests a jump. For manual tracking, select a bone and mark its parent and tip. Use **Mark apex here** at the highest point of each jump.
3. Click a jump time to inspect the source frame. Use **×** to remove an incorrect detection. To replace one, scrub to its apex, select the lift and mark it again. **Auto-detect** replaces the mark list. Lift scales the rig's normal jump height from 0.5× to 1.5×. Leave room before and after each jump for takeoff and landing. Landing and preparation intervals cannot overlap between jumps.
4. Scrub through the samples, drag misplaced dots and adjust influence. Choose **Test in place**. The purple preview shows the measured rotations before planning. Mint shows the simulation. If a limb cannot reach or the rig would go through the ground, reduce influence. Try 40% on animal rigs. The original walk keys remain unchanged.
5. Choose **Play in-place test**. Use **J** and **L** to move ten seconds or choose a jump to inspect. Drag to orbit, scroll to zoom and scrub to inspect the force, loaded pads and tracking error. **Show target** overlays the balanced target. Solver error measures agreement with that target. Use **Play video motion** to judge likeness to the source. **Save in-place test** stores a separate `.afmotion.json` file. Choose **Export GLB** for baked Godot and Blender playback. Live Godot project controls remain available for ordinary `.af.json` cycles.

**Long recordings** keep the source timing. Studio shows the effective sample rate before tracking. Choose 6–30 Hz. The default 30 Hz fits one hour and 12 Hz fits 2½ hours. Beyond 108,001 samples Studio reduces the rate to preserve the full duration. At 24 hours the rate is 1.25 Hz. Quick gestures may disappear and automatic jump detection needs closer samples. Trim for finer detail or mark jumps manually (up to 4,096). Physics runs continuously in small batches. Playback keeps up to 108,001 frames and reserves extra frames around jumps on sparse timelines. Allow extra processing time for long videos. Closing the tool cancels the job.

Recordings use a stationary stance at Earth gravity. The rig supplies leg reach, grip, propulsion, flight and braking. Lower-limb measurements steer the mounts within six degrees, and the solver places the feet. This mode does not reconstruct travel through the scene, infer object trajectories or identify arbitrary animal anatomy. Occluded segments can be interpolated or omitted. Check the actual pads and visual motion before using a bake. A supported landing requires a force-free apex with loaded feet on both sides of flight.

### Make several animations from one video

1. Open **Video to rig → Full video · play once** and choose the source. For a compilation, click **Track movement** once. **Split at cuts** uses abrupt scene changes and sideways resets of the tracked torso. Treat the results as candidate boundaries. Camera motion can cause false cuts, and continuous shots can contain several attacks.
2. To split manually, scrub to the break and choose **Split here**. This also works before tracking. Each side needs at least 0.2 seconds. Pick a take from the menu, name it and trim with **Set in** and **Set out**. Tracked ranges snap to the nearest sample. **+ Take** creates another editable range. Switching takes preserves settings, corrections and manual jump marks. Studio keeps only the active physics result, so test again after switching.
3. For a human performance on any target choose **Play video motion → Export motion GLB**. **Preview targets** plays the retargeted in-place poses before the solver plans foot support and jumps. Use **Export raw GLB** for these targets, including when physics cannot solve the selected range. The filename ends in `-Raw.glb`.
4. Switch **Playback** to **In-place physics test**. Choose **Test in place → Play in-place test** for a simulated animation. High tracking error or slip leaves playback available. A supported landing only checks the flight and return to support. The worst tracking error and foot slip can occur elsewhere. Times are relative to the selected take. Use **Go to peak** to inspect the larger warning relative to its threshold. Split at a discontinuity, increase smoothing, reduce influence or fix jump marks as appropriate.
5. Save each take as a motion file or export a GLB before closing the capture window or changing videos. The list is local to this session. It holds up to 256 takes and 216,002 distinct cached tracking samples. Splits share the original observations.

### Tune in-place physics for each take

**Auto-tune this take** starts on. **Test in place** keeps a supported motion within 50 mm of peak error and 100 mm/s of slip unchanged. Otherwise it tries progressively stronger smoothing before reducing video influence. The search keeps timing, jump marks, rig, drive, prop and gravity fixed. It stops at the first passing trial. If warnings remain, it prefers end support, supported landings and the smallest worst error relative to the two limits. Long takes use fewer trials. Impossible jump timing still needs a manual correction.

Choose **Tune all takes** after splitting to check tracked takes in sequence. The menu shows which takes are ready, tuned, manual or need review. Studio stores the chosen slider values and a short comparison. Select a take and choose **Test physics** to replay the chosen settings. **Restore** returns to the starting values. Editing either slider switches that take to manual, so batch tuning will skip it. Enable auto-tuning again to start from your new settings. **Preview poses** and warnings remain available throughout editing.

### Edit a repeating walk cycle

**Try the example** with [ArmRaise.webm](fixtures/video/ArmRaise.webm), an original two-second animated figure. Start with Human, choose Walk cycle, Editable walk keys and upper body, use 16 samples, 60% smoothing and 100% video influence. Leave **Motion from first frame** off. For immediate playback, open the [editable result](fixtures/video/ArmRaise.af.json) or the [baked GLB](fixtures/video/ArmRaise.glb). Both wrists should rise above the shoulders near the middle of the cycle.

1. Open [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) or the offline `ActionFigure.html` in desktop Chrome or Edge. Choose a rig, optional prop and drive, then **Video to rig → Walk cycle → Editable walk keys → Choose video**. Trim a local MP4 or WebM to a repeating section of 0.2–12 seconds. Choose 8–24 samples. The end returns to the first pose.
2. For a person, choose **Upper body** or **Full body**. Keep a single person and both shoulders visible. The [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web) runs locally. It estimates depth from one view. For a different species or a custom branch, use **Track bone** in side or front view. Select the target bone and mark two distinct, textured points on the parent and tip at the start. Track another branch by reopening the tool after applying the first one.
3. Click **Track movement**. Scrub or select a numbered sample. Drag a misplaced dot to correct it. Orange indicates low confidence. With **Motion from first frame** on, movement is relative to the first reliable measurement on each bone. With it off, the measured directions steer the rig directly. Adjust smoothing and influence. Bones with too few measurements are skipped.
4. **Keep foot contacts** redirects leg movements to a limited swing of each hip or shoulder. The gait solver places the feet. Turn this off to write direct lower-leg keys, which can break support. **Test physics** overlays the simulated pose in mint on the purple target. The largest correction compares those poses. Solver error is measured against the internally planned target. The figures use playback samples. If sampled error exceeds 50 mm or slip exceeds 100 mm/s, **Allow slower timing** tries lower speeds without changing the keys. Check the resulting duration and any warnings.
5. **Apply & play** uses the tested simulation. **Edit keys** applies the authored pose without a simulation. This replaces the keys on affected bones, keeps the other channels and creates one repeating walk cycle at 0.25–2× speed. It replaces any jump or leap setting. Undo restores the previous take. Unlock protected poses first. A project holds up to 256 keys.
6. Save a physical **.af.json** to open in **Godot → Project → Open project**, Windows Lab or Blender. Use **Export GLB** for baked playback. The video and detector outputs stay out of the project. The rig supplies root movement, contacts and prop behaviour. For flight timing and a distinct final pose, choose **Full video**.

## Build a custom rig and compare the results

1. Start in **Godot → Project → Create rig**, **Studio → Create rig**, **Physics Lab → Create rig**, or **Blender → ActionFigure → Create Rig**. Choose a movement base. In Studio you can start with its support frame, the full skeleton or a copy of your current take.
2. Select the chest and add a child. Name it, set its mass and radius, and adjust its forward, left and up offsets in metres. Set **Prop grip** to an eligible bone. Give the new joint a pose key in a walk, or attach a muscle to it. Save a project before switching templates.
3. To see a worked example, open `Custom/human-prop.af.json` from the Windows package or `out/Custom/human-prop.af.json` in a built checkout. The crest has a timed pull. The other five bases have matching examples with and without props.
4. In Studio, open **Muscles**. Select the crest pull or use **Try a knee pulse** on a fresh rig. Scrub the graph and inspect the origin, insertion, command, activation, tension, torque and power. **Compare without this pull** runs the same setup with that route removed, including passive tension. Use **Go to peak shift**. The gold arrow indicates direction. Read the distance in millimetres.
5. To compare two physics runs in Studio, turn off the single-pull comparison and run a trial. In **Review**, choose **Capture simulation A**. Change one setting and run B. Compare by progress or elapsed time and click the peak to inspect both poses. The blue ghost is A. Both use B's root-motion view. The numbers describe the nearest sampled frames. A holds its last frame when its time runs out.
6. Save the comparison in Studio. For another host, remove the reference and unlock any protected poses in a separate copy. In Godot, **Compare** runs a reference and an edited body live. In Lab, **Capture A** holds a solved trial for comparison at matching progress.

Each design keeps the movement base's support chains, gait and prop type. A design can have up to 80 joints and 32 authored muscle routes. Free branches start at a rest offset from their parent. The motion planner supplies the body and foot targets. Walk keys apply to walks. Jumps use their own launch and landing settings. Importing an arbitrary skinned armature is outside this workflow.

## Try a project

**Start with [Godot Muscle Studio](hosts/godot/README.md#muscle-studio).** In this checkout run `build/godot-player/live-release/LiveBody.exe`. For the Windows package, extract the entire archive and run `Godot/LiveBody.exe`. Keep the PCK and both DLLs beside it. The human starts walking with a sword, using **Muscles only**. Change **Tension scale** to compare the edited rig against a full-strength reference. Open **Drive monitor** to inspect individual pulls, weaken a joint or slow activation, then click the first limiting tick to inspect it. **Export CSV** saves the selected joint’s activation and tension at every physics tick. **Motors** and **Motors + guide** remain available in the Drive menu. Drag to orbit, scroll to zoom and press **F** to fit. **Space** pauses playback, **1–6** select a rig and **P** toggles the prop. Choose up to five continuous walk cycles under the prop control. Use the motion menu to jump or perform a turning leap.

**Try kick recovery.** Choose **Open project** and select `Recovery/slow-crocodile-fish.af.json` in the package or `out/Recovery/slow-crocodile-fish.af.json` in this checkout. Enable **Compare** and press **Space**. The crocodile walks three strides at 0.465×. The other 12 projects in that folder walk five strides and take a single lateral chest kick a quarter of the way through playback. Empty rigs receive +0.10 m/s and loaded rigs receive −0.10 m/s. Press **K** to change the kick under **Timing & physics**.

**Edit and export a walk.** Press **K** to add a pose key or adjust timing. Apply the edit and choose **Project → Export baked GLB…**. Use **Export root motion** to include forward travel. The bake solves the editable project on the offline clock. **Open baked GLB…** plays the saved animation. Use **Save take** to keep live-only events such as a manual push or release.

**Inspect a weak ankle.** Open `Takes/human-ankle.aftake.json` to compare a sword walk at 12% left ankle capacity with the full-strength reference. Click **Tick 28** to find the first limit. `Takes/human-ankle.csv` includes the six channels for all 270 ticks.

**Open a recorded take.** Choose **Open take**, select `Takes/human.aftake.json` from the package and press **Space**. Compare the sword carrier with a second run that receives a chest impulse and releases the load. **Save take** preserves the playhead, rig, motion, impulses, release and muscle settings.

**Try a release.** Keep the sword, select **Turning leap**, set **Drive** to **Muscles only** or **Motors** and click **Drop at apex**. The reference keeps the sword. On the edited side, a gold sphere tracks its released mass. Pause and scrub through takeoff, separation and landing.

**Try a timed pull.** With Human selected, open `Profiles/human.af.json`. Compare the original and edited sides. The right elbow muscle activates at 18% and releases at 55% of the clip. Adjust excitation, switch a segment attachment or add a guide point. Save the profile under a new name. Each character has a matching example. **Open profile** imports only the muscle array for the selected skeleton, so keep any full Studio project separately.

**Open [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) in Chrome or Edge** for the WebAssembly editor, pose keys, comparison, physics playback and GLB export. For an offline copy, choose **Help → Choose an editor → Download Studio for offline use**. The Windows package also includes `ActionFigure.html`. Studio needs WebGL 2. The browser runs the C++20 solver in a worker. Godot uses the same body sessions with bundled or edited targets. For static hosting, see the [GitHub Pages guide](docs/github-pages.md).

**Windows Physics Lab** is also available as `ActionFigure Lab.exe` or `build/native/Release/actionfigure-lab.exe` in a Release checkout. [Lab](apps/desktop/README.md) compares physical motion to the target, lets you change the load or kick and exports a contact trace.

## Move a physical project between editors

Start with `Projects/human-leap-prop.af.json` in the extracted Windows package or `out/Projects/human-leap-prop.af.json` in this checkout. There are 36 editable projects, one for each combination of rig, motion and prop. **Project** loads the whole physical take. **Profile** loads only its custom muscle layer.

| Editor | Open or save a physical project | What to expect |
| --- | --- | --- |
| Godot Muscle Studio | **Project** menu or **Ctrl+Shift+O** and **Ctrl+Shift+S** | Press **K** to edit a walk. Replay starts at tick zero using the chosen motion, drive and profile. Use **Save take** for a playhead, timed impulses or release. |
| Web Studio | **Open** and **Save** | Edit pose keys and the motion. Choose **Physics** for simulation. Comparison history and protected poses belong to Studio. |
| Windows Lab | **Ctrl+O** and **Ctrl+S** | Inspect, adjust and replay physics. Use **K** for pose keys and **R** for root motion. Lab restores per-motion drafts. |
| Blender | **ActionFigure → Open Project** and **Save Project As** | Select the local physics executable first. Edit walk keys and timing, then bake a separate Action. |

All four support the six bundled skeletons, prop selection, walks, jumps, turning leaps, the three drive modes, local drive conditions, muscle routes and one to five continuous muscle-driven strides. Godot can compile keyed and retimed walks in the editor and at import, including edited stride, lift, gesture, gravity, friction, load, drive strength and a scheduled lateral kick. Default actions use bundled targets. In **Jump** or **Turning leap**, press **K** to adjust apex height, landing friction, drive strength, the prop and the scheduled kick. Leaps also have a distance control. Unassisted jumps and leaps include a live landing hold. Use an offline bake for exact sampled playback.

Use the same release on each host for consistent playback. Godot, native and WebAssembly playback are compared by `npm run test:walk-parity` using 120 identical walk projects with lateral kicks, covering all six rigs with and without props. A hard push can still cause a fall. A saved Godot take checks its compiled motion digest, so keep the matching player for older takes. Keep an editable `.af.json` or a baked GLB when moving between releases.

For baked playback, choose **Export GLB** in Studio or Lab (**Ctrl+E** in Lab), or **Export Physical GLB** in Blender. In Godot, use **Project → Open baked GLB…**. Press **Space** to pause, use **←** and **→** for individual samples and **Esc** to return to the live take. Try `PhysicsExamples/human-anatomy-leap-prop.glb` in the Windows package. The baked player reads the skeletal tracks and prop socket. Keep the project file to edit the physics again.

For a keyed example, open `KeyedWalks/human-prop.af.json` in Godot, Lab, Studio or Blender. The left toe lifts at step 88 between two level poses at 74 and 99. There are matching projects for each rig with and without its prop. In Godot choose **Project → Open project…** for the live version, or **Project → Open baked GLB…** for the paired `.glb`. Try a chest impulse on the live walk, then **Save take** to keep the playhead and impulse. To bake an edited project from the command line, run the following from the checkout.

```powershell
./build/native/Release/actionfigure-physics.exe --project out/Projects/human-leap-prop.af.json --glb out/sword.glb
```

All four editors can edit the same keyed walk and change its speed and gravity. In Lab, press **K**, choose a joint and step, set the rotation and press **Enter**. In a physical walk, a small torso edit preserves the planned ankle and foot paths through inverse kinematics. An explicitly keyed knee or ankle can break a contact. Unreachable or unsupported targets may fail the simulation. Jump and leap require no walk keys, 1× speed and 9.81 m/s² gravity. A lateral kick in m/s is converted to impulse using total mass, including the scaled prop. Save copies of Studio reviews separately. Lab warns before flattening a reviewed physical take. Blender and Godot reject protected projects.

## Make a take

1. Press **Space** to play the default human walk. Drag empty space to orbit, right-drag to pan, and scroll to zoom. **F** reframes the rig.
2. Choose a performance. Drag the top of **Step arc** to change step height, the landing point to change stride length, or the background to edit both. Use the sliders for fine adjustments. Turn down **Intensity** for a plain carry. Enable **Root motion** to advance by one stride per cycle.
3. With **Auto pose** on, drag a mint ring at a hand, foot or paw. Orbit first to set the direction of the drag. The hips shift, the spine turns and the limbs adjust together. For a two-bone edit choose **Reach** and drag a wrist or ankle ring. Drag other bones to rotate them around their parents.
4. **Save** downloads the current rig's editable `.af.json` take. **Open** restores it. Each rig keeps its own unsaved edits in memory while the page is open. Save each take you want to keep before closing.
5. **Export GLB** bakes a named skeletal hierarchy and any prop socket into a glTF 2.0 binary clip. The file contains 121 samples over the selected motion. A continuous walk adds 120 samples per extra stride, up to 601. It carries joint motion, grip direction and prop length. The Studio mannequin and prop meshes stay in the viewport. Use the [Blender add-on](hosts/blender/README.md) to turn the clip into an editable armature and Action.

| Rig | Walk | Acting while walking | Attachment |
| --- | --- | --- | --- |
| Human | Biped | Sword slash | Right hand |
| Dinosaur | Biped | Stone lift | Right hand |
| Crocodile | Quadruped | Fish shake | Jaw |
| Cheetah | Quadruped | Fish snatch | Jaw |
| Giraffe | Quadruped | Grass pluck | Jaw |
| Elephant | Quadruped | Tree lift | Trunk tip |

Use **←** and **→** to step, **Home** for the beginning, **K** to key a selected bone, **Delete** to remove its current key, **Ctrl+Z** and **Ctrl+Y** for history, and **V** to focus the viewport. Use **?** for help.

### Build an animation from reusable states

1. Open **Animations** and choose **Try Idle → Walk → Jump** for a working graph on the current rig. To build your own, use **Add current** for a walk, trial or edited clip. **Import** adds one or more `.afvideo` clips to the library. Click a library thumbnail to use the same animation again.
2. Drag states to arrange them. Select a state to set its start and end samples with **In** and **Out**. **Set as start** chooses the entry point. Click **＋** on a state, then its destination, to add a branch or a return.
3. Click a transition time to preview the handoff and change its blend time. **Make active** chooses the next state. Press Play to follow the highlighted path. At a fork, the destination buttons in the viewport can change the next state during playback. A return ends at the repeated entry. Playback loops automatically only when the pose and world position match.
4. **Edit clip** opens a reusable animation in Studio. Return to **Animations** and choose **Update clip** to apply the current Studio version to every state using that animation. Graph undo restores the previous version. Each instance keeps its own trim.
5. **Save graph** keeps the whole library in a portable file. **Edit path in Studio** opens the active route at the first transition. Use **Weight** to compare the paths, adjust a pose, save the resulting motion or export its GLB.

The transition follows the measured travel, arm swing and turning speed on both sides of the cut. Consecutive walks keep moving through a matching stance. Watch the trailing foot lift while the leading foot supports the body. With **Auto physics** on, a grounded crouch can begin during the last step into a jump. A protected entry pose takes priority. For a tight cut between very different poses, lengthen the transition or trim toward a closer stance.

### Play a graph on another rig

Open **Animations → Try mixed rigs** in an empty library. Play the path and choose a silhouette under **Retarget** to change the whole performance at the current frame. **Start** follows whichever rig supplies the start state. **Studio** uses the rig in the main editor, including a custom design. The other silhouettes include stock rigs and designs from the library. Use the prop icon to attach or remove the target's prop.

You can connect walks, trials, hand-keyed motion and imported video clips from different rigs. The library cards identify the source rigs. Studio matches body roles, adjusts stride to leg reach and fits supports on the output rig before blending states. A biped driving a four-legged rig moves diagonally opposite paws together. Extra branches without a matching source follow their attachment. Very different proportions can put a footprint out of reach. Review those poses with the foot and **Weight** guides.

Select a state and choose **Keep retargeted clip** to add its trimmed motion to the library on the output rig. This bakes a new clip with the original timing and protected poses. **Edit original** opens the source with its editable keys. You can also save the whole graph and change the output rig again later.

A path can include one raised landing. Keep takeoff and touchdown inside the trim. Studio scales the ledge with the stride, up to a height of 0.4 m, and places the following motion on the higher floor. A path that crosses the platform edge without clearance needs a different trim or approach.

### Add follow-through

Choose **Secondary** in Studio, recording playback or the animation graph. On a walk or trial this creates an editable copy. Try an Elephant walk and select a trunk joint on the figure. The arrows beside its name reach joints hidden behind another bone.

- **Soft** adds lag and rebound as the parent accelerates or slows. **Hard** keeps the authored bend and follows its parent. Mint marks soft links, grey marks hard links and gold outlines the selection.
- Enable **Chain** before choosing Hard or Soft to change the whole branch. Try a firm base and a flexible tip on a tail. The rig also supports ears, free wrists and hands, and extra custom bones. Legs and planted paws stay under the support solver.
- **Amount** scales the effect across the rig. **Damping** controls how quickly it settles. Close the panel with **×** to keep the result visible. Click **Secondary** while its panel is open to turn off follow-through.

On a graph, follow-through runs once on the output rig and carries across joins. Save the settings in the graph or save the editable motion as `.afvideo`. GLB exports bake the motion.

### Shape the pose and timing

Click a bone to start a selection. **Shift-click** toggles individual bones. **Ctrl-click** selects the connected path to a second bone and **Ctrl+Shift-click** adds that path to the group. Use **Cmd** on Mac. Violet marks the active bone and mint marks the other members.

**Ctrl + wheel up** extends the chain one parent at a time toward the root. Scroll down with Ctrl to shorten it. The wheel normally zooms. After the first pick, the plus and linked dots buttons turn on the same selection modes for touch. With linked dots on, the wheel changes chain length without Ctrl. Press **Esc** or **×** to keep just the active bone.

With **Auto pose** on, Shift-click both hands and drag either selected ring. Both hands move by the same distance and direction. The torso and hips adjust to keep the remaining supports steady. The first limb to reach its limit stops the group. Use **From above** for depth. A connected selection works too. Only the selected end rings act as targets, so elbows and knees can still bend.

To **animate a jump**, scrub to the intended peak with room on both sides. Drag the gold pelvis ring up, or select both feet and lift either ring. On a quadruped, select all four paws. Lifting just the front paws shifts weight to the rear. The dragged ring sets the height of that part of the rig. The feet rise higher than the pelvis as the knees tuck.

Click **Crouch**, **Takeoff**, **Apex**, **Landing**, **Absorb** or **Recover** below the figure to inspect the poses. The feet follow their ground paths during the push and absorb the landing at the new position. A free human upper body leans and swings the arms. Captured arm motion, props and keyed gestures are preserved. Studio estimates airtime from pelvis rise and gravity, fits the ground poses around nearby keys and shortens or skips phases when space is tight. Rotating a leg manually keeps it under direct control. Drag the pelvis down while grounded for a separate crouch. One Undo removes the whole gesture.

Drag diagonally to jump forward, backward or sideways. The gold dashed path follows the pelvis. In the jump graph, drag the **gold** handle up or down to set the rise and the **mint** handle left or right to place the landing along the forward axis. Arrow keys move a focused handle by 1 cm, or 5 cm with Shift. Home on the mint handle clears forward travel. For a vertical jump the dashed graph shows height over time. Drag the graph by its measurements to uncover the rig. Double-click the measurements or focus them and press Home to reset the graph position.

The graph keeps the existing timing. Height follows a parabola on each side of the apex, with zero vertical speed at the top. Unequal contact heights or timings can give different accelerations on the two sides. Ground clearance takes priority on very low arcs. A repeating walk returns to its original path during recovery. In a motion clip, later position keys move with the landing. Changing the graph on a Physics jump or turning leap opens an editable copy and keeps the original simulation.

For group rotations, turn off Auto pose and Reach and drag a selected bone. The sliders also apply the active bone’s change to every unlocked member in local coordinates. **K** fills missing keys, **Delete** removes selected keys at this step and dragging a selected diamond moves the group’s keys together. Each edit takes one Undo. The rig designer uses the same selection for mass and radius. In Secondary, select several dots to apply Hard or Soft together.

Turn on **Auto physics** beside **Auto pose** to carry momentum through passing keys, shift body weight onto supporting feet and steady planted soles. On a walk, trial or recording, this opens an editable copy at the current sample. On a custom motion, keep posing with Auto physics on to update the transitions after each edit. The source, timing, keyed poses, protected samples and endpoints stay intact.

Use **Weight** to compare the gold centre-of-mass path with the dashed path before correction. Choose **Before correction** to overlay both poses. Tune strength and floor friction in **Physics**, or open **Data** for measurements. Undo or switch Auto physics off to check the original transitions. Save the editable result as `.afvideo` or export the displayed motion as GLB.

Auto physics uses the rig and prop masses, the measured contact area and the clip clock. It adjusts identifiable flights toward a gravity arc. For shaky foot contacts it checks whether the heel and toe stay around a fixed point across the hold, then eases the correction in and out on the clip clock. Sustained slides, pivots and abrupt changes can break a hold. An unreachable leg or a foot pinned below the floor can limit the correction. Move the offending key to change that pose.

**Auto physics** also eases intersecting limbs apart. Turn on **Weight** to see remaining overlaps as coral rings. After a solve, **Data** shows the deepest detected overlap before separation and lets you jump to its sample. A knee can swivel without moving its foot. A locked pose, conflicting contacts or short timing can leave some overlap. The check uses rounded bone volumes at the recorded samples. It can miss contact between samples, with the surface of a mesh or with a held prop.

Choose **New motion** with any stock or custom rig to animate from a stationary stance. It starts at 10 seconds by default. Choose a preset from 1 second to 30 minutes. At 60 frames per second, a 30-minute motion holds 108,001 frames including both endpoints. Move the playhead and drag the rings to set poses. The tip of a custom branch with at least two added links gets a ring too.

**Find a pose** in the strip above the ruler. Click a thumbnail or press **[** and **]** to step between poses without losing your bone selection. **Key** adds missing keys for those bones. The strip shows sample frames on an unkeyed performance and switches to your keyed poses as you edit. A diamond count shows how many keys move with that pose. Fold the strip with the chevron to give the figure more room.

**Shape an in-between pose** with **Blend** or **B**. Scrub between two keys to pick the frame, or start on a key to try the midpoint of a neighbouring interval. Drag toward the earlier amber pose or the later mint one. Click an endpoint thumbnail to use its rotation values. Switch from **All bones** to **Selected** to restrict the change to your bone selection. Choose **Key pose** or press Enter on the slider to store the result in one edit. Esc discards the preview and restores your playhead.

Blend affects changing rotations keyed on both neighbouring frames. It leaves placement curves, jump arcs and one-sided tracks alone. On sampled motions it blends corrections over the original performance. Drafts preserve the direction of authored turns. The two temporary ghosts disappear when you finish unless you already had Onion skin on.

**Test the timing** by selecting one pose and Shift-clicking another. On touchscreens tap the first pose, **Range**, then the last pose. **Preview** repeats that section. With no range selected, **Loop jump** appears inside a recognized jump and skips the idle frames around it. Stop or scrub to return to regular playback. The preview range stays out of your export.

Use the **¼×, ½×, 1× and 2×** playback controls to check a landing or review a long take. On phones tap the displayed rate to cycle. The preview rate carries across Studio drafts, simulated trials, clips and pose loops for the current session. It leaves saved timing, simulation and GLB exports unchanged.

**Retime poses** by dragging a thumbnail, or its frame number on a touchscreen. Watch the destination marks on the ruler. Pull either purple end grip to stretch or compress the range. Press **,** or **.** for one frame at a time. Ctrl-drag or Cmd-drag to copy. Or scrub to an empty frame and use **Stamp** to copy the selection there. Each edit moves all the keys at the selected frames together and takes one Undo. Occupied destination frames are protected against overwrites. Press Esc to clear the range.

**Edit the timeline** with the two numbers under playback. Click the left number to go to a frame. Click the right number to enter an exact length, or click **+** to add 600 frames. Press Enter to apply or Esc to cancel. On a long timeline, scroll over the ruler to zoom around the playhead. The fit button shows the entire sequence. Zooming keeps the original frame numbers.

Extending a procedural cycle or trial opens a sampled copy. The original 120-step walk and its editable keys remain under **Back to draft**. **Resume motion** returns to the longer clip. Added frames hold the last source pose at the existing sample rate. The editor keeps the current keys at their original times and rejects trims through a key, protected frame, landing or active muscle pulse. Save as **.afvideo** to keep editing. A clip supports 1,024 pose keys independently of its frame count.

In **Pose**, **Copy keys** (Ctrl+C) takes the selected bones’ keys at the playhead. **Copy pose** (Ctrl+Shift+C) takes every key there. Move to another frame and use **Paste** (Ctrl+V) or **Paste mirrored** (Ctrl+Shift+V). Paste replaces only the corresponding channels. **Mirror pose** (Shift+M) swaps the left and right keys in place and reflects the centreline rotations and position offsets. These tools act on the keyed changes over the source performance. They preserve the original recording, prop attachment and unmatched custom branches. Use Cmd on Mac.

The same **Auto pose**, **Reach**, **Paths**, **Weight** and **Onion skin** tools work on recorded motion. Pause in playback and drag a ring to open the result in Studio. Undo restores the original. Recorded edits ease back into the source around the edited sample. **Save** keeps the original performance, timing and editable keys together in an `.afvideo` file. GLB bakes the displayed poses. Contact bars for recordings estimate support from foot height and movement. Long clips show a local path and a sampled timeline overview.

Select a mint ring and drag in **From above** in the Pose inspector to move it along the floor while keeping your camera angle. Gold marks the centre of mass, mint marks contact and grey marks the feet. Focus the grid and use arrow keys for 1 cm adjustments or **Shift + arrow** for 5 cm. The ring on the figure controls height in the current camera plane.

After a **Physics** or **Muscles** trial finishes, click a joint to trace it or drag to edit a copy. The copy keeps every solved sample and the original timing. For an in-place view, Studio aligns world travel with the frame where you started dragging. **Back to draft** returns to the original trial at the same frame. The floor-load curve and force readings belong to that trial.

On a clip, drag the **Review edits** curve in **Motion** to scrub through the largest changes. **Correct motion** runs a separate contact and muscle pass between keyed poses. The **Physics** tab compares peak foot slip before and after that pass. Open **Data** for the measurements. Editing a copy leaves the original simulation intact.

Try [PlantedSlash.af.json](fixtures/studio/PlantedSlash.af.json) with **Open**. Play the human sword walk and choose **Review**. The blue reference shows the original action. Scrub through steps 46–83 to see the keyed weight shift while the feet follow the same path. Select **Pose → Pelvis** to move a key.

- **Paths** traces the feet in Motion and the selected joint in Pose. With **Auto pose** on, select a hand, foot or pelvis ring and drag anywhere along its trail. Hollow dots mark samples and diamonds mark existing keys. Click to seek without editing. Turn off the pencil beside the selection controls to scrub along the trail. The live rings still pose the current frame.
- **Shape a path.** Drag a foot dot to place it, or drag the hips to shift weight within leg reach. Other planted feet stay put. Shift-select both hands and drag either trail to move the pair. The dashed line shows the original path and the distance shows the actual movement. For overlapping samples, move the playhead near the pose you want first. The solid violet dot beside the gold ring moves the hips at the current frame, even on a still pose. A side view with travel on separates the steps of a walk.
- **Falloff** sets how far the drag reaches in time on each side of the picked pose. Start at 0.32 s, then drag the slider or scroll while holding the point. The tapered highlight shows the affected frames on the trail and timeline. Click the curve beside the slider to cycle through **Smooth**, **Focused** for a local adjustment, and **Broad** to carry more of the movement into nearby frames. Existing pose keys and foot contacts can shorten the range. A looping walk can wrap across step zero. Recorded motion stops at its ends.
- Studio adds a few supporting keys to shape the motion. You can pull the same point again or move one of those keys independently to make it a fixed pose. Adjusting falloff during a drag stays within the same Undo. Changing the slider on its own sets up the next edit.
- **Time and spacing.** Choose the clock and slide a dot along a bone path or the gold **Weight** trail. Follow the arrows to reach a later pose sooner, or pull back to slow the approach. The mint dots preview the new spacing. Wider gaps mean faster movement. Mint sections speed up and gold sections slow down. **In** and **Out** show the average speed change before and after the dot. Scroll while dragging or use **Range** to spread the change. Press **Esc** to cancel.
- **Retime the centre of mass.** Turn on **Weight** and choose the clock. Drag the gold centre or its trail, even with **Paths** off and no bone selected. If the dots overlap in a hold, seek to an interior frame. Drag right to bring later poses forward in time or left to delay them. Turn off the clock to shift weight in space again.
- **Foot contacts.** Turn on **Contacts** and pick the pin beside a foot. The mint bar shows the nearest planted interval. Drag the down arrow to move the first planted sample or the up arrow to move the last one. Left means earlier and right means later. Use the arrow keys for one sample or hold Shift for five. Press Esc to cancel.
- **Draw a walk.** In **New motion**, choose the **Top** camera, zoom out to leave space and move the playhead to the start of the walk. Turn on **Contacts**, pick the foot that moves first and choose **Draw** (the curved path beside **−**). Drag from the ring across the floor. The violet line shows the planned route, the outlines show the landings and the timeline marks each touchdown. Turn on **Weight** to see the centre of mass.
- Set **Stride** before drawing or scroll during a stroke. Shorter strides put more footsteps on a new walk. A recorded walk keeps its existing swing order and timing, so stride limits how far each swing can travel. A gold dashed line shows where the stroke exceeds the available time or reach. Try a shorter path or a longer take. Leave room after the playhead for the final stance and draw past any protected poses, recording cuts or existing foot edits.
- Release to apply the walk and frame the route. Press **Esc** to discard the stroke or **Undo** to remove it in one go. You can then drag, turn, retime or remove individual steps. On a draft or preview the gesture opens an editable copy.
- **Bend a walk.** Leave **Contacts** on and drag a violet dot on the path. The square moves the destination. The start ring and joins between strokes stay fixed. Scrub into a stroke to show its handles. Try the **Top** camera to judge direction and **Weight** to see the balance shift. The dashed line shows the original route. Footprints and the pose near the point update as you drag.
- Scroll during a drag to change **Range** from 50% to 200%. A wider range spreads the bend over more steps. Arrow keys nudge a focused point by 1 cm, or 5 cm with Shift. Release to apply one edit or press **Esc** to cancel. Bending preserves the footfall order, timing and individual placement adjustments. A gold curve marks the limit of a turn or reach.
- **Plan a step.** Click the contact bar or scrub the timeline near the desired landing. Hold **+** to preview a new step. Drag from **+** onto the floor to choose the landing position, or release to accept the suggestion. Studio allows time for the swing and looks for support from the other feet. To plan a sequence, move forward in time and pick the next foot.
- The small numbered footprints show nearby landing frames. Click one to go there or drag it directly. Hold **−** to preview removing the selected step. The red outline shows the contact being removed. Release to apply or press **Esc** to cancel. A step that provides the only support can be removed only if another reachable stance can replace it. Each change takes one Undo.
- **Foot placement.** Drag the mint footprint across the floor or drag its gold handle left or right to turn it around the centre of the sole. The dashed outline during a swing shows the nearest planted step. Drag it to edit that step. The entire hold moves together and the surrounding swing eases into the new position. Choose the **Top** camera for depth and **Weight** to watch the balance change.
- Click the move handle and use the arrow keys for 1 cm steps. Click the turn handle and use left or right for 1° steps. Hold Shift to multiply either nudge by five. The bar shows the distance or angle while dragging. Esc restores the original pose and playhead.
- Editing a contact enables **Auto physics**. The foot follows the revised swing while the body shifts its weight. The playback clock stays fixed. One Undo restores the previous contact and physics settings. On a draft, trial or preview, releasing a drag opens an editable copy.
- On **New motion**, the pelvis travels with the sequence of planned steps. Try alternating feet every 30 frames. Enable **Follow rig** to keep the figure in view on a longer route. Recorded clips retain their existing travel.
- A limit means the edit would exceed leg reach, run out of swing time or cross a protected pose. If a long hold continues off the visible range, seek closer to its start or end to edit that edge. Save as `.afvideo` to keep editable contacts in Studio. Contact edits use version 7, turned footprints use version 8 and planned travel uses version 9. Studio can estimate a path from the footsteps in a version 10 walk. New and reshaped paths use version 11 to preserve the editable line. Export GLB to play the solved motion in another application.
- **Live physics.** Turn on **Auto physics** before sliding a dot. Watch the body carry momentum through passing poses and shift weight over the planted feet. The label counts planted feet at the current sample. Turn on **Weight** to see the centre of mass and support area. On clips over 721 samples, Studio previews the surrounding 541 samples and solves the full motion on release. With Auto physics off, timing changes keep the existing poses.
- Timing moves the whole body together. Clip length, cuts, protected times and endpoints stay fixed. Studio limits an extreme drag to keep samples in order. Drafts, trials and previews open as editable copies on release. One Undo restores the previous timing and physics in the copy. **Save** preserves both clocks in an `.afvideo` file for this version of Studio. Export GLB to play the new timing elsewhere.
- **Shape a jump.** Drag the airborne hip path to change height or travel while keeping takeoff and landing times. Drag one foot in the air to change its tuck. The takeoff stays anchored and landing stays on the floor. Lift the live pelvis ring to start a new jump. Each path drag takes one Undo.
- In **Physics**, click a bone to trace it and click again to see the feet. Dragging a path in a solved trial, recording or state graph preview opens an editable copy in Studio. Follow holds the camera still during the drag and resumes on release.
- **Weight** shows the rig and prop’s combined centre of mass. Drag the gold centre or any point on its trail to shift the body over the planted feet. When a bone ring overlaps the centre, grab the gold cross beside it. Click to seek, scroll during the drag to adjust falloff, or press **Esc** to cancel. You can keep **Paths** and **Auto pose** off. If the clock is active, leave timing mode first.
- Try the side view to lean or crouch and **Top** for a sideways shift. The readout shows the distance the centre moved. A coral line from the centre marks any remaining distance to an unreachable target. On a jump, drag the airborne trail to reshape the arc between takeoff and landing. Weight edits on drafts, trials and previews open an editable copy in Studio. Use **Undo** once to restore the pose and its neighbours.
- The gold arrow follows velocity in world space even with the camera following the rig. The dotted line drops to the floor. A diamond estimates the pressure point the motion requires. A coral line connects it to the nearest supported point when it falls outside the planted area.
- **Data** shows body speed and the estimated pressure gap. The estimate uses horizontal acceleration, body height and vertical load. It omits angular momentum and can be misleading on sharp turns. It disappears during flight, at unsupported changes of level, and where the sample clock or load is unreliable.
- **Onion skin** labels the previous keyed pose in amber and the next in mint. With no key on a side it samples about 0.2 seconds away. Drafts wrap around the loop. Clips and simulations stop at their boundaries. These guides stay out of the GLB.
- **Auto pose** adds keys to ease into and out of the gesture. Try lifting the right foot on Human step 6. Gold shows where the weight shifts and mint marks the supporting contacts. A dashed coral line indicates a reach limit. Undo restores the whole gesture. Turn Auto pose off for individual rotations.
- For a weight transfer, start with both feet planted. The solver estimates the available shift from stance, body and prop masses, timing, gravity and friction. It checks reach and joint heights through the loop. Lifting a sole support or lifting near a contact change can leave a brief airborne interval. Check the contact bars and run **Physics** to assess the motion under load.
- Auto pose enables **Plant feet** to keep the remaining ankle, pad and swing paths on the walk. Explicit bend, ankle or pad rotation keys release that limb for the loop. A toe key still rotates around the pad. Position keys steer a foot even with planting off. Remove those keys to rotate that leg manually. Studio stores optional pelvis and pad offsets in metres in viewport order (forward, up, right). Use baked GLB for Godot playback of translated poses.
- Click a foot name to move between contact bars. Click a key diamond to select its bone and step. Drag to retime, **Ctrl-drag** to copy, or **Shift-drag** to move all keys at that step together. For example, a Reach edit adds a pair of keys. Dropping onto an existing key for the same bone leaves both keys unchanged.

The editor now carries angular velocity through successive keys moving in the same direction on each axis. It eases into holds and reversals, including across the loop seam. Existing takes with three or more keys on one bone can have different in-between poses. The saved angles and times stay fixed.

## Calibrate a muscle

Open **Custom muscles** in Godot or **Muscles** in Studio, then choose **Load anatomy**. Lab and Blender offer the same presets. This replaces the custom routes on the selected rig. Save existing edits first. Scrub through the middle of the cycle to see the left knee pull at 1% excitation. It starts at 18% and releases at 55%. Try **Estimate**, halve the fibre stress, apply the result and compare the live tension. The custom drive can reduce tension to keep acceleration within its limit.

**What the estimate means.** Each rig has 13–16 editable groups. The source mass is a share of an existing point mass. For each pair we average the fibre length inferred from the two unloaded paths. Each side keeps its own fitted slack. The force estimate multiplies fibre area by stress and the cosine of the pennation angle. The model uses 1,060 kg/m³ and starts at 300 kPa following the [line-of-action model in How to Build a Dinosaur](https://www.cambridge.org/core/journals/paleobiology/article/how-to-build-a-dinosaur-musculoskeletal-modeling-and-simulation-of-locomotor-biomechanics-in-extinct-animals/CE84BB804E697DF47C0A3A367CC16B22). The mass fractions, angles and fibre ratios are illustrative inputs in the source file `core/model/src/anatomy.cpp`. These estimates are independent of the chosen motion, prop and live pose.

The profile saves the applied force in newtons. Reopening the estimator starts from the region's assumptions or a generic example for an unfamiliar name. The calculated force belongs to an editable route. The separate balance controller still uses generated tension pairs. The animal rigs, including the fictional dinosaur, have no specimen-specific calibration.

## Move a muscle rig between editors

Choose the same skeleton in each editor. Open **Muscles** in the web inspector, press **M** in Windows Lab, select **Custom muscles** in Godot, or open **ActionFigure** in Blender’s 3D View sidebar. In Blender select the local `actionfigure-physics.exe` and load the rig presets first.

Each editor can exchange the named muscle routes through a version 1 `.af.json` file. Use **Open project** in Blender when restoring trial controls. Save it separately from your complete take. The files store up to 32 routes, attachment fractions, force parameters, activation and timing. To weaken the built-in drive at one joint, select **Muscles only** and edit the drive condition. That setting belongs to the physical trial.

Choose **Walk** and **Muscles only** for one to five strides. The solver keeps momentum, pressure on the floor and activation history across stride boundaries. A timed muscle repeats each stride. The preview kick occurs once at a quarter of the full run. In Godot set **Edit walk → Timing & physics → Lateral kick** for the same project impulse. You can also time additional live impulses and release a prop during flight. Offline previews and Blender bakes use 120 sample intervals per stride. The first missed drive force in a preview includes the intervening solver ticks. Studio also edits keyed poses and exports GLBs. The Blender add-on creates independent Actions.

## Review and protect a take

In **Review**, capture A before editing B in Motion or Pose. Enable the ghost to compare at the same cycle phase. The panel reports joint differences in millimetres and marks changed steps. Protect a single pose or a contiguous range of authored steps 0–119. The editor can add matching boundary keys or reject a change that shifts protected poses. Accept B to record approval, or revert to A. Save preserves both revisions and the protected span. GLB export uses the current motion only.

## Run a full-body trial

1. Choose a rig and a prop or plain walk. In **Motion**, set stride, lift and intensity. Intensity zero gives a carry. In Studio, enable **Root motion** to see forward travel and include it in the exported clip.
2. Open **Physics**. Choose **Walk**, **Jump** or **Turning leap**. The jumps are one-shot actions with a crouch, push-off, tucked flight and landing. They use the selected prop posture, require 1× speed and do not accept walk pose keys. Use **Motion** or **Pose** to return to the editable walk.
3. Drag a slider and press **Run trial**. Set the floor friction, drive strength, prop mass multiplier or a lateral impulse. The kick in m/s multiplies the total mass to give the impulse in N·s. Choose **Muscles only** for a tension-driven trial, then adjust **Tension scale**. The guided motor mode supplies a measured stabilizing torque during support.
4. Scrub **Floor load** or choose **Peak sample** to inspect the largest sampled force. For a clear jump, **Takeoff**, **Apex** and **Landing** select the last supported sample, highest airborne centre of mass and first return of floor load. Open **Data** for tracking error, guide effort, slip and the solver peak, which can occur between samples. **Save** preserves the editable take and trial settings. **Open** re-simulates a saved trial. **Export GLB** writes the displayed result. The native Lab exports world-space point data as CSV.
5. Try **Mechanics lab** in Studio for the two-palm catch, latched door, loaded arm, strap and wind experiments. Select a parameter, click a chart to compare channels at one instant, then export the trace.

Open the **Muscles** tab in the Studio inspector to load presets or add a route. Origin, optional guide and insertion are located along bone segments. Change excitation and set Start and Release in percent in Muscle settings. Response sets the time constant in milliseconds. The preview shows the selected path, interval tension, activation, length, rate, moment arm and work. A routing guide redirects a cable internally. The separate balance guide applies an external torque.

### Compare a joint across editors

Use **Muscles only** and select the same joint or attached prop grip. In Studio open the drive monitor under **Physics**. In Lab press **M**, open **Drive**, click **Run with muscles** if needed, choose **Monitor**, then click **Export joint CSV**. In Blender choose the point in **Drive Monitor**, click **Refresh Drive** and then **Export Drive CSV**. Refresh again after an edit.

These three editors and the CLI export 120 rows per cycle. The root is point 0 and has no drive. The grip follows the last joint. Each row gives the sample step, solver tick, seconds and six pairs of activation and mean tension in newtons. Activation is measured at the sample. Tension covers the last solver interval ending at that sample. The axes are local to the moving hip or chest frame. Use **First limit** in Lab to visit the sample at or just after a missed force. For the intervening ticks, use Godot’s full-rate **Export CSV**.

The authored walk uses two-link inverse kinematics. The simulator advances a point mass at every joint with fixed-length links, a payload at the prop midpoint and frictional contact against a level floor. Free walking replans stance, body shift and biped yaw before simulation. Free jumps and turning leaps plan the torso and foot loads together, then use actual floor contact for takeoff and braking. Godot continues the final stance for half a second and shows center of mass drift and speed. Each preview attempt keeps a fixed rate of at least 240 Hz. A failed numerical trial may restart at a finer rate up to 2,000 Hz. Rejected results are never exported. Sampling can miss force peaks between frames. Disable looping to inspect the end of a nonperiodic action.

These are animation fixtures. Masses and jump heights are illustrative. The model lacks measured muscle data, volumetric self-collision, terrain and arbitrary mesh import. Unassisted rigs can fall. Very weak or disabled routes can cause different fall paths or rejected trials across native and WebAssembly builds. Use the same build and assets for replay. Setting motor strength to zero can cause a rejected collapse. A guide force is visible in the readout and separate from the floor reaction. An assisted trajectory does not establish an animal's real jumping ability.

## Native tools

Use a C++20 compiler and CMake 3.23 or later. On Windows use a Visual Studio x64 developer shell with the C++ AddressSanitizer component. Start in the repository root. Native profile I/O uses the vendored nlohmann/json v3.11.3 header. Its license is in `third_party/nlohmann/LICENSE.MIT` in the checkout and `Tools/nlohmann-json-LICENSE.MIT` in the Windows package.

```powershell
cmake --preset native
cmake --build --preset native
ctest --preset native
cmake --preset asan
cmake --build --preset asan
ctest --preset asan
```

Run `python scripts/verify-architecture.py` from the repository root with Python 3.9+, CMake and Ninja on the path. On Windows use the x64 developer shell. This checks the CMake dependency graph and include rules, compiles every public header alone and together and tests separate runtime-only and authoring-only builds and link maps. CMake 4.3 or newer supplies the extra direct dependency information. The foot-support polygon in `af/support.hpp` is now `af::SupportPolygon`. The loaded arm contact state remains `af::Support`.

The native `memory` test runs direct and routed muscle paths through the 36 rig, prop and motion combinations. Run `ctest --preset native -R "^memory$" -V` to see the timing distribution, session size and observed C++ heap activity. Counters run on the stepping thread during `BodySession::advance` after warm-up. They exclude direct `malloc`, stack use, setup and rendering. Sanitizer builds omit the allocation hooks so diagnostics use the normal allocator.

With a Visual Studio generator the executables are in `build/native/Release`. With a single-configuration generator the default location is `build/native`.

```powershell
./build/native/Release/actionfigure.exe human act --frames 120 --travel > sword.csv
./build/native/Release/actionfigure-arm.exe --friction 0.08 --substeps 2
./build/native/Release/actionfigure-physics.exe --project out/Projects/human-leap-prop.af.json --bake > baked.csv
./build/native/Release/actionfigure-physics.exe --project out/Projects/human-leap-prop.af.json --trace 5 > ankle.csv
./build/native/Release/actionfigure-physics.exe human --presets --anatomy > human.af.json
./build/native/Release/actionfigure-physics.exe --estimate 0.106 0.1 60 300000
./build/native/Release/actionfigure-physics.exe human walk --muscles --profile human.af.json --condition 5 -1 0.8 2 > pull.csv
./build/native/Release/actionfigure-physics.exe human leap --prop > leap.csv
./build/native/Release/actionfigure-physics.exe elephant walk --prop --load 2 > tree.csv
./build/native/Release/actionfigure-physics.exe --matrix > matrix.csv
./build/native/Release/actionfigure-physics.exe human walk --prop --muscles --cycles 5 --profile human.af.json > strides.csv
./build/native/Release/actionfigure-physics.exe human walk --prop --muscles --cycles 5 --trace 5 > joint.csv
./build/native/Release/actionfigure-physics.exe human leap --muscles --capacity 1 --prop > muscle-leap.csv
./build/native/Release/actionfigure-physics.exe --matrix --muscles > muscle-matrix.csv
./build/native/Release/actionfigure-scenarios.exe door 50 > door.csv
./build/native/Release/actionfigure-catch.exe --left-gap 0.003 > catch.csv
./build/native/Release/actionfigure-audit.exe 2400 > timing.csv
```

- [Two-hand catch](apps/catch/README.md) reports impulse events and subsequent support separately. [Sustained audit](apps/audit/README.md) measures time per tick and energy accounting for six walking characters, alone and together.
- [CLI and AF1 worker](adapters/worker/README.md) sample the six procedural performances. The worker uses standard input and output. No background service is installed.
- [Blender 4.5](hosts/blender/README.md) supports GLB import, native physical trials, local authored takes and a 12-scene sample. Each import creates an independent armature and Action.
- [Godot 4.4.1](hosts/godot/README.md) is the primary engine target. It includes Muscle Studio, the native arm probe and a 156-clip offline playback regression. Walks, jumps and leaps each offer three drive modes.
- The C runtime interface in `adapters/runtime/include/af/host.h` exposes exclusive session handles, a fixed tick and copied results. Configure separate build trees with `-DAF_BUILD_AUTHORING=OFF` or `-DAF_BUILD_RUNTIME=OFF` to isolate the two branches.

## Rebuild Studio

GitHub Actions builds and tests Studio on every push to `main`. Commit the sources. The workflow generates `ActionFigure.html` and publishes the tested editor to Pages.

For local development, use Node 24, npm and [WASI SDK 27](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-27). Set `WASI_SDK_PATH` to the unpacked SDK directory. The Windows default is `build/tools/wasi-sdk-27.0-x86_64-windows`. A local build writes `ActionFigure.html` and both offline launchers (`index.html` and `apps/studio/index.html`). Git ignores these three files. Make source changes in `apps/studio`, `adapters/studio` and the native libraries.

```powershell
npm ci --ignore-scripts
npm run build
npm run check
npm test
npm run test:ui
npm run test:motion
npm run test:autopose
npm run test:custom-motion
node scripts/examples.mjs out/Examples
npm run physics:examples
node scripts/profile-examples.mjs
```

The UI regression uses locally installed Chrome. Set `CHROME_CHANNEL=msedge` to use Edge. Native parity checks use the built CLI when available. Browser export checks use the Khronos glTF validator and a separate GLB reader.

For changes to any animation window, see [Studio visual controls](apps/studio/README.md) for the shared components, gesture behaviour and preview tests.

For video, the first Studio build downloads [Pose Landmarker Lite, float16 revision 1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task). For an offline rebuild, supply this file at `build/pose_landmarker_lite.task`. The builder verifies SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`. The HTML embeds the detector, model, WebAssembly and dependency notices. Opening Studio and tracking footage require no server or upload.

For independent footage, build Studio and run `npm run test:video:corpus -- "first.mp4" "second.mp4"` with desktop Chrome installed. The test runs offline. It scans each local file at 30 Hz and checks all six stock rigs and six edited variants with and without tracked props. See [the motion audit](AUDIT.md#independent-video-controls) for coverage, exclusions and visual limitations.

Run `npm run test:video` to track the jump, animated arm raise and a marker recording offline, exercise Help, cancellation and invalid footage, and save the browser projects. Use `node tests/capture-ui.mjs --long` for a jump after two minutes and `npm run test:recording-parity` for native and WASM replay. With Godot and native tools built, run `npm run test:video-parity` to replay all six marker transfers and the arm raise, each with and without a prop, on all three runtimes. Optionally pass a local full-body test JPEG to `node tests/capture-ui.mjs path/to/person.jpg` to exercise human detection on a panning clip.

Run `npm run build:pages` to stage the standalone editor and its routing files in `dist/pages/`. Run `npm run test:pages` for local capture and navigation tests or `npm run test:pages:live` to verify the public release. The live test checks the deployed revision against `HEAD` and requires no local WASM build.

## Package for Windows

Build the native tools, Studio and examples above. Run the [Blender packaging commands](hosts/blender/README.md), then build [Godot Muscle Studio](hosts/godot/README.md#muscle-studio), generate its seven example takes and verify them. With the default SDK paths and the Godot build in `build/godot-player`, run these commands.

```powershell
$cppLicense = (Get-Item build/godot-tools/godot-cpp-*/LICENSE.md).FullName
$scriptFile = (Get-Item scripts/godot-notices.gd).FullName
$notices = Join-Path (Get-Item out).FullName "Godot-NOTICES.txt"
./build/godot-tools/godot/Godot_v4.4.1-stable_win64_console.exe --headless --path build/godot-player/live --script $scriptFile -- $cppLicense $notices
python scripts/package-windows.py --godot build/godot-player/live-release
./scripts/verify-package.ps1
```

Generated archives, checksums and examples go under `out/` and stay out of source control. The package includes the Godot editor, six editable profiles, seven Godot takes and a drive trace, native Physics Lab, offline Studio, seven command-line tools, Blender files, 12 authored GLBs and 180 physical GLBs, including 12 keyed walks and 12 custom examples. The `Walks/` folder includes 12 five-stride clips with matching projects, six empty and six with props. The six files under `Anatomy/` reproduce the calibrated pulls used for the 36 anatomy clips. Open a matching file in Studio, Godot, Lab or Blender. In Godot and Lab, select the desired drive, action and load separately.

See [the software and physics audit](AUDIT.md) for reproduction steps and open issues, and [PROGRESS.md](PROGRESS.md) for measured results. For the original design, open `docs/physics-animation/README.md` in the source checkout.
