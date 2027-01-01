# Turn a video into separate animations

Use [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) or open `ActionFigure.html` from the Windows package. Video processing runs locally. Keep the original footage so you can retrack a take later.

## Make a first pass

1. Pick a stock rig or open your custom skeleton. For an unarmed take, leave the prop off. To include a prop, enable it in **Motion** and check its attachment before opening capture.
2. Open **Video to rig**, choose **Full video · play once** and load the clip. For one person visible head to toe, select **Full body**. The name after the arrow identifies the target skeleton. A dinosaur or quadruped still follows the human performance.
3. Use **Video motion · follow footage**, leave **Correct with physics** on and choose **Track movement**. Prefer 30 samples per second for fast turns. Choose **Split at cuts** for edited footage. Check each boundary, especially if the camera changes during a move.
4. Select a take and choose **Play video motion**. Pause and use **‹** and **›** to move by one sample. Start with the hips, then check the feet and finally the hands. Orbit to inspect depth. **Video view** returns to the camera angle.
5. Choose **Show original** to overlay the reconstructed pose from before contact correction. Compare that overlay with the source video too. An incorrect wrist dot can affect both the overlay and the corrected pose.

### Bring the take into the main editor

Drag a mint ring in 3D playback to edit a copy of the motion in Studio. **Undo** restores the pose before the drag. To open the timeline without making an adjustment, choose **Edit in Studio**. Both options keep the current sample, including the last frame, with the original timing, travel and prop. This also works after **Open** on an existing `.afvideo` or an in-place `.afmotion.json`. To preserve motion across the scene, start from **Play video motion**. A stationary test only contains in-place poses.

- Scrub the main timeline or step with the arrow keys. Use **Follow rig** for long paths. This only changes the camera view.
- Use **Auto pose** for whole-body adjustments and **Reach** for two-bone bends. The **From above** grid moves a selected mint ring across the floor. Recorded contacts are estimates based on foot height and motion. Verify the result with **Weight**, **Paths**, **Onion skin** and the contact bars.
- To change the pace, select a hand, foot or the hips and turn on **Paths**. Choose the clock and slide a dot along the trail. The whole body follows the timing change, keeping the same poses and clip length. Wider gaps between dots mean faster movement. Scroll while dragging to adjust **Range**.
- The 2D rig preview has the same three guides. Keep editing tracking markers on the source image and use the 3D rings to pose the rig. **Data** reveals numerical details in each preview.
- Drag a bone or select it and adjust the rotation sliders. **K** adds a key and **Delete** removes the current key. Drag a diamond to move it, Ctrl-drag to copy it or Shift-drag to move all keys at that sample.
- Edits blend between keys on the same bone and return to the capture over a quarter second at the ends. Add a zero-degree key to anchor an unchanged pose. **Before edits** shows the incoming recording. **Before physics** shows the original tracking when included. Manual rotations can change contact, so check the feet before export.
- **Back to video** retains the split list and per-take settings. **Back to draft** restores the previous project and its undo history. **Resume motion** returns to the most recent clip. Opening a different motion replaces the parked one after a warning if there are unsaved edits.
- **Save** writes an editable `.afvideo` with up to 1,024 correction keys. **Open → Edit in Studio** restores those keys. Retimed clips use AFVM v6 to keep both the original pose timing and your new playback timing. Open them in the current Studio build. **Export GLB** bakes the edits and their timing for Godot and Blender. Keep the source movie separately for tracking changes.

### Edit a performance and settle the contacts

1. Choose **Edit in Studio** and scrub to the pose. Drag a mint ring with **Auto pose**, use **Reach** for a bend or rotate a bone in **Pose**. Place a key at each instant you want physics to preserve. Every joint at that sample is protected. If a keyed foot goes through the floor, move the key or lift the foot.
2. Choose **Correct motion**. Studio starts from the recorded samples with your edits, applies muscle pulls and corrects contacts between keys. It retains the edited root path, held prop direction, timestamps, flight and endpoints. Further edits recalculate from the original recording. Repeated passes do not accumulate displacement.
3. Open **Physics** to adjust **Contact correction**, **Floor friction** and **Muscle influence**. Check the slip bars and use **Go to peak correction**. **Data** shows the measured change, protected samples and skipped intervals. If the solver cannot safely improve an interval, the input pose stays in place. Some sliding may remain.
4. In **Muscles**, load a preset, import pulls for the same skeleton or choose **Pick two bones**. Scrub to the start of a pull and choose **Start here**. Set **Release here** at a later sample. The excitation window spans this entire take once. Check tension at the playhead and use **Compare without this pull** to see the difference. The changes are bounded adjustments to the recorded poses. The draft's free-running walk and jump trials stay separate.
5. Choose **Before correction** to compare against your keyed poses. **Before edits** compares against the recording. **Before physics** shows the earlier tracker output when present. **Motion** slows the preview and shows the largest changes. **Remove** drops the correction while keeping your edit keys and muscle routes. **Undo** reverses that choice.
6. **Save** keeps the editable source, keys, muscle routes, correction settings and corrected playback together. **Export GLB** writes the current result once. Reopen an edited file and use **Edit in Studio** to keep working. **Restore opening version** returns to the state when you opened the clip, including its saved correction.

### Check a turn or jump after physics correction

**Correct with physics** includes the following checks automatically on new solves. Open the source video again to update older baked motion. Opening an existing `.afvideo` plays its saved poses.

- **Contacts refined** means the solver found a measured hold and reduced sliding. In **Full body**, step through the plant, pivot and release. Watch the end of the foot touching the floor. A heel can lift while the toe holds. For a stationary balance, keep the opening stance, both hips and the planted heel in view. Leave camera travel on automatic or fixed and jump marks on automatic. The solver can follow a roll from the heel to the toe. Check a side view for residual sliding, especially on large four-legged targets. A reach limit, a sustained shuffle or an attached custom branch can rule out a safe adjustment.
- **Flight balanced** means the solver adjusted the trajectory or rotation between two estimated supports. Watch the pelvis and shoulders at takeoff, the highest point and the first grounded frame. The solver considers the weight of the entire rig and any prop. It keeps the timing and, for tracked weapons, the measured direction. The hips can move relative to the centre of mass as the limbs fold. During a clear inversion a small rotation can redistribute spin across the tuck. The solver checks that the change reduces angular momentum variation and preserves the path of the mass centre.
- Keep both supports in one shot. If the performer leaves the frame, check against the source before trusting a landing. A cut, a hand-edited pose in the air or weak evidence can prevent the adjustment. **Upper body** cannot establish flight from the legs. Use **Full body** when foot timing matters.

**Show original** overlays the pose before the entire physics pass. Use the video alongside it to judge whether the action still reads the same. Saved motion and GLB exports include the corrections you see in playback.

For a quick hop between feet, include a steady one-foot hold before and after the switch. Use a front view and a fixed camera. Keep both heels and toes in frame. With **Full body**, physics and automatic marks, Studio can recover a short flight even when the chest barely rises. This check needs a single clear exchange in a short shot of up to four seconds. Trim a longer sequence around the move. Use **Show original** and step forward to check when each foot clears the ground. A long or loaded rig can need one extra sample to take off or land.

For a side-on somersault use **Full video**, **Full body**, 30 samples per second, automatic marks and physics. Keep both feet in view and include at least half a second of setup and recovery. Studio checks an upside-down sequence again without carrying the earlier pose forward. **Aerial rotation** means the rig completed a measured turn around its centre of mass. **Extended flight for rig clearance** means the target needed more time to clear the floor. Check the timing against the source before exporting. An edited pose, an optical cut, a manual prop direction or missing evidence can prevent the automatic fit.

**Estimated landing level** shows a raised support in playback. Look for the height in millimetres. Studio compares both feet during setup and recovery, then checks the contact frames, camera motion, clearance and grip. Step through the three frames on either side of the landing. A planted toe can pivot while the heel rises and the knees absorb the impact. This estimate is limited to single short flips with a clear sideways change of position. A moving camera can still resemble a step. For the usual flat-floor treatment, use your own jump marks. A large rig that needs more airtime keeps the flat floor.

For a fast tuck, scrub through the turn one exposure at a time and compare the knee opening with the video. Studio uses the visible hip-to-ankle distance and preserves the loaded flight path. If the filmed torso jumps between two images and the next frame repeats, the simulated turn can trail by one exposure. On a raised landing, check where the toe first touches and the next three frames. The correction can reduce drift when both the hips and the support agree. It leaves a pass unchanged if the forces, joint bends or clearance would become unsafe.

The saved video motion retains the step. A GLB carries world-space animation and optional `asset.extras.actionFigureLanding` with takeoff and landing indices, height and edge in metres, and the direction along X. Place your own platform in the Godot or Blender scene. The export does not add collision geometry.

**Estimated slow-motion flight** means Studio found a longer airborne interval from the rise of the torso and both feet between two stable supports. It uses the playback speed of the clip. Review takeoff and landing on the original timeline. Placing your own jump marks or clearing the marks overrides automatic flight detection.

**Check foot depth** gives a time within the take when a foot appears nearly still in the image but moves abruptly toward or away from the camera. Scrub to that time, orbit to a side view and step through the frames. Large apparent changes in body size can come from folding, camera zoom or genuine travel. When the same foot stays planted and the depth drift reverses, Studio can reduce the drift. A sudden depth jump can also trigger a bounded knee adjustment. Review the bend from the front and the side. If the camera zooms, try the existing **Estimate travel in depth** setting off. A warning leaves preview and export available.

### When the performer enters late or leaves early

After **Track movement**, look for **Trim to performer** under **Video motion**. It starts on for full-length body and upper-body takes with at least two consecutive missing samples spanning a quarter second at an end. Check the time range shown. If a cut leaves less than 0.2 s of an adjacent shot, Studio can also leave that fragment out to avoid blending across the cut. The hint identifies these cases.

The range applies to **Play video motion**, saved motion and GLB export. The source scrubber, original take and corrections stay available. Switch it off for that take to use the full range again. A manually marked jump may need extra time before or after the apex. Studio keeps that end when trimming would remove support for the jump or discard an edit. A long gap inside the performance still needs review. Walk loops, point tracking and in-place tests keep their chosen ranges.

### Check the performer after a tracking gap

Studio follows one person. If it flags a sudden tracking jump, pause at the indicated time. Check that the shoulder and hip dots return to the same person. A bystander, a camera move or an edit can cause this warning. Use **Split at cuts** if a boundary is available, or trim to the section with a clear view. Crop the source to one performer before tracking if people overlap. Missing frames can be estimated but the original action during a switch is unknown.

## Recover a walk filmed from the side

Use **Full body** with **Video motion · follow footage**. Keep both feet, the hips and the nearer arm in view for several alternating steps. Try 30 samples per second. For **Walk cycle**, trim from one foot plant to the next plant of that same foot. **Track bone · side view** follows one marked bone. **Upper body** estimates the legs and cannot measure step timing.

**Recover side-view walk** starts on. When the steps and visible arm show a regular walking rhythm, Studio estimates the hidden swing using the visible arm half a stride earlier or later. It reduces excess depth in the legs to keep one foot from appearing to float. The playback message identifies the estimated arm. **Hand uncertain** still describes the original tracking evidence. A hidden gesture, a held object or an injury may make a symmetric swing inappropriate.

Close playback, switch recovery off for that take and play again to compare. **Show original** compares the pose before physics with the corrected pose. Both include the selected recovery setting. To change an old recording, process the source video again.

### When the camera follows the walker

Use **Full body** at 30 samples per second with the floor visible on both sides. **Camera motion** is saved per take. You can change it after tracking and replay the same samples.

- **Auto · detect pan** looks for a sustained horizontal shift in the floor texture that agrees with a low foot. Studio estimates distance from the target skeleton's measured steps. A larger rig can cover a longer distance. Auto skips loops, shots shorter than 0.6 seconds and rates below 8 Hz.
- **Keep video framing** leaves the root path as seen by the camera. Use this if the floor is moving independently, as on a treadmill.
- **Estimate from steps** trusts low feet without confirming the background. Use this only for a camera following the performer across a plain floor. It can introduce false travel on a fixed shot or a shuffle.

The solve restarts at a cut. It estimates lateral motion, with no camera calibration, zoom or 3D camera reconstruction. If the picture zooms, try disabling **Estimate travel in depth**. Trim very long continuous paths if Studio warns that travel would exceed the recording limit.

Choose **Show path** to see the whole route or **Follow rig** to check each plant against the moving grid. This changes the preview only. Reopen the exported GLB in Godot or Blender to see the same world path. On repeated side-view strides, **Recover side-view walk** also checks for legs that briefly exchange identities near toe-off. Check any deliberately irregular footwork with recovery disabled.

## Check left and right on a turn

Keep a few clear poses on either side of a turn when trimming a take. At 18 samples per second or more, **Full body** can detect repeated, abrupt exchanges of shoulder and elbow labels. If playback says **Check estimated left/right labels**, compare both wrists and the direction of the head just before and after the turn. Try a wider trim when one view is unclear. A single smooth change of facing is expected.

For a visible arm, Studio can rotate the elbow around the line from the shoulder to the wrist to match the video more closely. This happens on the destination rig before physics. It leaves a branch or prop attached directly to the elbow alone. A quadruped’s front legs use their own contact solve.

### Why the stance can change

**Estimated stance** indicates that both feet were unreliable near a bottom crop and the estimated legs collapsed toward the hips. Studio blends in a stance aligned to the hips for the affected part. Treat the lower body as an estimate there. A brief inverted detection inside a long gap can also be rejected. Timing stays on the original sample clock. For a long section with the performer out of frame, split or trim around the gap before using the result in a game.

## Check a tight turn

Pause on the last frame before a foot plant. Follow one foot against the grid until the next lift. A heel may move while the toe pivots in place. Look for the whole foot drifting during the hold.

| What you see | What to try |
| --- | --- |
| Both versions slide at the same instant | Close playback and inspect the ankle dots on either side of that instant. Correct misplaced dots and jump marks. Check the take boundary. Try disabling **Estimate travel in depth** if the camera zooms. |
| Only the corrected pose looks wrong | Compare the same samples with **Correct with physics** off. Keep the version that preserves the step. A long stride or a sharp pivot may exceed the target leg's reach. |
| A quadruped needs to walk while the performer swings a weapon | Choose **Opposite steps**. Each front paw follows the opposite hind step and may lift to recover during a tight pivot. |
| The performer reaches forward or swipes | Choose **Follow arms**. The front paws follow hand motion. Check the hind feet against the floor. |
| The feet are out of frame | Use **Upper body**. Check the inferred stance. Leave **Estimate base travel** off if it makes the feet drift. |

The full-body correction shares small horizontal adjustments across adjacent holds. It checks leg reach and how fast both joints bend. The fitter can give up some grip to preserve a measured step or avoid crowding the other elbow. Flight, missing detections and visible swings do not provide measured plants. A single camera cannot establish exact floor forces, depth or balance.

With **Opposite steps**, scrub across contact, the tightest part of the turn and release. On a fast turn the solver considers several placements of the front paw together, preserving its height and toe direction. It can reduce sliding where the leg has room to bend. A fully stretched limb can still slide. Check lift-off and touchdown separately, especially on long rigs. **Follow arms** keeps the measured arm-driven motion.

### Check fast turns on long rigs

A human can rotate quickly while keeping a hand near the body. A long snout, tail or trunk sweeps farther during that same turn. On transferred body motion, **Ease fast body turns** uses the rig's horizontal reach to distribute the fastest turns before solving the feet. This includes custom proportions. Motion smoothing below 35% reduces the effect. Short rigs, still poses and normal turns can look the same with the setting on or off.

After a tight turn, check the front paws, the planted hind foot and the timing of a reach. If the paw slips or the reach starts too soon, switch this option off on that take and replay. Changing this setting leaves the tracked weapon direction and other smoothing controls in place. Motion from a human actor can still be too fast for the target animal. For game use, check the retimed performance in Godot before attaching gameplay collisions.

## Correct one weapon swing

**Prop direction** starts at **Rig grip · tracking off**. For automatic aiming choose **Track weapon from video** and set **Weapon size** to the length you see. Size changes the search distance. The rig keeps its own prop geometry and socket.

At 15–30 Hz the tracker can follow a moving shaft through overlapping hands or use a compact moving color patch when a repeated background line interferes. When the main wrist disappears, Studio can use a moving line from the other palm if the visible grip confirms which end points forward. With two objects in view, scrub across the overlap and check the same hand on both sides. Clothing and other moving objects can still look like the tip. If the hands come together, check both wrists as well as the prop direction. The grip estimate cannot guarantee that both hands touch the shaft. After updating Studio, track the source again to collect new visual evidence. Existing saved recordings preserve their baked samples.

- **One short reversal** — In the capture editor, pause where the tip is visible and Shift-click it in the video. The direction runs from the performer's right wrist to your mark. Replay a few samples on both sides. **Clear direction here** removes that mark.
- **A long overlap** — Check the last clear view before the overlap and the first clear view after it. Mark the visible tip on either side if needed. Add another mark where a real reversal is visible. Avoid marking the other weapon or a sleeve.
- **The whole take points backwards** — Try **Track weapon · reverse grip**. Check both ends of the swing before saving. Explicit tip marks keep their direction.
- **The hand changes grip** — Try **Two hands with release**, **Along both hands**, **Along forearm** or **From hand**. For a visible prop on a different subject use a **Track bone** view with **Weapon · grip to tip** and mark the two points in that order.

**Next mark** visits the next marked frame, wrapping at the end. **Save marks** writes the current take's directions to `Weapon.afaim.json`. The file stores media times, projected angles, duration, dimensions and source byte count. It contains no video or detector data. **Save video motion** keeps a solved result for playback.

To reuse the corrections, enable a prop on another stock or custom rig. Select the same video, range and sample rate. Choose **Track movement**, then **Track weapon from video → Load marks**. For a full set of takes, load the marks on the complete recording before **Split at cuts**. An existing mark wins over an imported one. Studio skips times outside the take and rejects an incompatible time grid. File checks catch common mistakes, but different videos could share the same metadata. Check the footage before applying marks. Each file holds up to 20,000 marks.

**Watch a fast reversal from two views.** A weapon pointing towards the camera can look short and then switch sides of the hand. With motion smoothing enabled, Studio estimates depth between close, conflicting marks and warns when it changed the apparent length. Orbit the preview and check the turn from above. Reduce smoothing to zero to inspect the inferred grip without this fit. Floor clearance may still turn a downward weapon into depth, especially at ground-level sockets. A mark controls the projected angle. Drag the wrist separately if the hand itself is misplaced.

For some covered swings, the tracker uses compatible sightings up to 0.85 seconds apart to correct the direction while keeping variation in the inferred swing. It looks for relatively quiet wrists and avoids extending this estimate through a cut, a hand-marked endpoint or evidence of a fast reversal. Two weapons, a shaft aimed at the camera or long periods with no clear view can still give the wrong end. The weapon percentage counts observed or marked directions. It does not measure accuracy.

## Save each take

- **Save video motion** writes an `.afvideo` snapshot for Studio. Use **Open** to replay or export it. Corrected snapshots include the original overlay. An existing snapshot preserves the earlier result. To use a newer tracker, load the original video and track it again.
- **Export motion GLB** bakes the displayed performance, including travel, for [Godot](../hosts/godot/README.md) or [Blender](../hosts/blender/README.md). Save a separate file for each take and version. Check timing, contacts and the grip in the destination.
- **In-place physics test** uses fixed supports to inspect loads and landings. It omits travel and simplifies movement. Choose **Video motion · follow footage** when you want the captured performance.

See the [main guide](../README.md) for custom skeletons and the [audit](../AUDIT.md) for the scope and limitations of the measurements.
