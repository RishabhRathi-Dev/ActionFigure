# ActionFigure for Blender

Import a Studio GLB as a new, editable armature and Action. Tested with Blender 4.5.3 LTS.

## Try the examples

Open `out/ActionFigure.blend` with **Load UI** enabled. No add-on is needed for playback. The file starts in Pose Mode on **01 Human · Walk**. Press **Space** to play. Use the scene selector at the top right to switch between 12 walk and acting clips. Press **Numpad 0** to leave or restore the framed view.

Each scene has a separate armature, an editable Action and a camera fitted to the whole motion. Left bones are cyan, right bones are amber and the prop bone is green. Each loop excludes the duplicate closing frame and uses a scene-specific FPS base to preserve the motion duration. These are viewport skeletons. Rendering a character requires a mesh.

For the physical trials, install the add-on and import any clip in `out/PhysicsExamples`. Each of the six rigs can walk, jump vertically or leap forward with a 20° turn. Each motion comes with and without a prop and with **Stance guide** on or off. The **Muscles only** examples use `-muscle`, `-muscle-jump` and `-muscle-leap`. The unguided motor variants use `-free` for walks, `-free-jump` for jumps and `-free-leap` for leaps. For example, `elephant-free-leap-prop.glb` carries a tree. These clips include world travel. A jump or leap plays once from preparation to landing. The animal jumps are solver stress tests.

## Install and import

1. In Blender, open **Edit → Preferences → Add-ons**. Choose **Install from Disk** in the menu at the top right and select `out/ActionFigure-Blender.zip`. Keep the ZIP intact. Enable **ActionFigure Studio**.
2. Export a GLB from Studio. Keep the editable Studio project if you plan to change the walk or grip later.
3. In Blender, switch to **Object Mode** and move the playhead to the desired first frame. Choose **File → Import → ActionFigure Studio (.glb)**.
4. Select the exported clip. The imported armature is selected. Press **Numpad .** to frame it, then scrub the timeline. The import report gives the frame range. Adjust the scene playback range as needed.
5. Enter **Pose Mode** to edit individual bones. Importing another version creates a separate armature and Action. Hide earlier rigs to avoid overlap.

Each sample is keyed at the scene's frame rate, including subframes. The scene frame range, frame rate and existing Actions are preserved. The root follows the exported travel setting. One Studio metre becomes one Blender unit.

## Create a take directly in Blender

The optional **File → Import → ActionFigure Worker Take** command runs a local executable. Select only the trusted `actionfigure-worker.exe` from your own build or distribution. The Windows Release build places it in `build/native/Release`. The GLB importer works independently and never runs a worker.

1. In **Object Mode**, place the playhead at the first frame and open **ActionFigure Worker Take**.
2. Select the worker using its absolute file path. In the file browser options, select a rig, stride, foot lift and forward travel.
3. Enable **Hold and act with prop** for the rig's gesture. Set strength to zero for a carry or one for the full action.
4. Choose **Run ActionFigure Worker**. A successful job creates a fresh armature and Action with 121 keys per track.

Each command starts one process without a shell. Blender waits for the response with an eight-second worker timeout and a 4 MiB reply limit. The importer checks the job revision, frame order, skeleton, numeric ranges and attachment before baking. AF1 supplies joint positions and prop directions. The adapter chooses bone roll consistently over one cycle, so roll can differ from the GLB route.

## Run a physical trial directly in Blender

1. In **Object Mode**, place the playhead at the desired first frame and choose **File → Import → ActionFigure Physics Trial**.
2. Select only a trusted local `actionfigure-physics.exe` from your own build or distribution. The Windows Release build places it in `build/native/Release`. This is a separate program from the authoring worker.
3. Choose the rig and motion. For example, select **Human**, **Leap** and **Hold prop** for a turning jump with a sword. Change **Lift** for the apex or **Stride or distance** for forward travel. With a prop, **Prop mass scale** changes the physical load and **Gesture strength** changes the carry posture.
4. Enable **Muscles only** and set **Tension scale** for tension-driven motion. With motors, turn **Stance guide** off to try an unguided landing. The armature name includes `muscles` or `free` respectively. Use **Drive strength** and **Floor friction** to explore contact response. **Push** applies a world-space XYZ impulse in N s to the chest at 25% of the clip. Strong pushes and extreme settings can cause a fall or a rejected solve.
5. Choose **Run ActionFigure Physics**. A successful trial produces a new armature and Action with 121 samples in world space, preserving the current scene timing. Scrub to the reported frame range to inspect the result.

The add-on checks the local executable name, runs one bounded process without a shell and validates the complete CSV before creating the armature. It verifies timing, hierarchy, masses, finite measurements, contacts and grip. The CSV stores the prop midpoint. The importer reconstructs the full bone from the grip through that point. For a force or slip report, keep the CSV from the command-line tool. The Action contains the baked motion. Importing a GLB never launches either executable.

## Author and bake muscles

1. In the 3D Viewport press **N** and open **ActionFigure → Muscle Editor**. Choose your trusted `actionfigure-physics.exe` in the path field, select a rig and click **Load Rig Presets**. This replaces the scene's routes with the native presets and samples the unloaded reference pose. The executable path lasts for this add-on session.
2. Select a route. **Add** copies its geometry with excitation and passive forces reset. **Remove** deletes the selected route and **Clear** removes all authored routes. Profiles support up to 32 routes. Choose the origin and insertion segments by name. Enable **Via guide** to bend the route around an intermediate point. Each position runs from 0 at the parent to 1 at the child.
3. Click **Fit Slack to Rig** after geometry edits to set the rest length from the unloaded reference pose. Adjust force, excitation and its onset and release as cycle fractions. For example, set excitation to 0.05, onset to 0.2 and release to 0.7. Response is in seconds. Stiffness and damping act on the stretched route.
4. In **Physics Trial**, choose a motion, prop and drive. **Muscles only** uses generated locomotor actuators alongside your authored routes. **Tension scale** affects the generated actuators. **Drive response** sets their response in milliseconds. Choose a nonzero **Weaken segment** number to see the segment name, then select a channel and remaining force fraction. Zero leaves all segments at full local strength. Aggressive changes can cause a fall.
5. In Object Mode click **Bake Muscle Trial** to run the editor settings through native physics. Each bake creates a separate armature and Action at the playhead. **File → Import → ActionFigure Physics Trial** remains an independent shortcut using its own controls.

For a continuous walk, select **Muscles only**, choose **Walk** and set **Walk cycles** to 1–5. Each additional stride adds 120 keys without resetting activation or velocity. The kick applies once at 25% of the whole run. You can also load a matching project from `Walks/`. The worker allows up to 4 MiB per requested cycle, bounded again by the rig's point count and the maximum CSV row size.

Use **Save As** to write a separate `.af.json` profile and **Open** to read a profile or Studio take for the loaded rig. Profiles include muscle routes, motion and physics controls. Pose keys and playback speed stay in Studio, so keep your original take and save the profile under a new name. Blender uses single precision for editable numbers. The editor rejects invalid profiles before replacing the current selection. Saving a Blender scene preserves its editor settings.

### Estimate muscle force

**Load Anatomy** replaces the current routes with 13–16 regional routes for the selected rig. These use illustrative estimates for animation. The left knee starts with a 1% excitation pulse from 18% to 55% of the cycle. Choose **Bake Muscle Trial** to try it with or without the rig's prop.

Select a route and click **Estimate Route Force** beneath **Force (N)**. The dialog starts with the rig's values for that route name. Custom labels start at 0.106 kg, 100 mm fibre length, 0° pennation and 300 kPa specific tension. For example, changing that angle to 60° gives a 10 cm² cross section and 150 N along the route. **Apply Force** sends the inputs to the native estimator, reports the area and updates only the selected force capacity. The profile stores the resulting force. Reopening the dialog starts again from the rig or custom defaults.

### Inspect a muscle drive

1. Choose **Muscles only** in **Physics Trial**, then open **Drive Monitor**. Search for a joint such as **Left ankle**. The pelvis has no incoming drive. With a prop loaded, enable **Monitor … grip** to inspect the grip instead. Monitoring a point leaves your local weakening settings unchanged.
2. Click **Refresh Drive** to run one native simulation using the same settings as **Bake Muscle Trial**. The monitor creates no armature or Action. Drag **Step** to inspect 120 samples per cycle, starting at step 1. The six rows show endpoint activation and mean tension in newtons for the sampled solver tick along the moving body axes. Short spikes between sampled ticks can be missed.
3. Choose **Export Drive CSV** to write all samples for this point. The 19 columns match Studio's numeric trace format. They identify the rig, movement, load state, point, step, solver tick and time in seconds, followed by activation and tension pairs in +X, −X, +Y, −Y, +Z, −Z order.

Blender keeps one sampled trace in memory. Scrubbing and exporting reuse the checked samples. Changing the point, rig, trial, routes or executable hides unmatched results and prevents stale exports. Refresh after edits. The monitor accepts at most 600 samples and 308,914 bytes of CSV.

## What transfers

The add-on reads Studio's animation-only GLB format. Each named segment becomes a bone from the parent joint to its endpoint. The pelvis is a short root control. A held prop becomes a bone at the grip with the exported direction and length. The first pose defines the rest pose.

The file contains baked motion. Meshes, skinning, control rigs, physical state, prop geometry and editor controls stay outside this format. The add-on does not retarget onto an existing character. Blender's linear quaternion component curves may differ from glTF interpolation between authored samples.

The reader accepts one rooted skeleton with up to 81 nodes and one shared timeline of 2–601 samples, up to 120 seconds. Files are limited to 8 MiB including at most 1 MiB of JSON. It rejects external buffers, malformed hierarchies, varying bone lengths, nonfinite samples and unsupported channels.

## Package and verify from source

Run these commands at the repository root after building Studio. Use Python 3.10+ for packaging. Replace `blender` with the executable path if needed.

```powershell
python scripts/pack-blender.py
node scripts/examples.mjs build/blender-examples
$clips = (Get-ChildItem -Path build/blender-examples -Filter *.glb).FullName
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python hosts/blender/test_import.py -- $clips
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python hosts/blender/test_import.py -- $clips --worker build/native/Release/actionfigure-worker.exe
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/build-blender.py -- build/blender-examples
```

The test loads the ZIP in a factory session. It checks every evaluated bone head, tail and roll against the GLB hierarchy at every exported key, with a position tolerance of 0.1 mm. It also checks repeated import, preservation of an existing Action, malformed input and cleanup after a failed bake.

The optional `--worker` run requires the native build. It also compares direct worker endpoints with the GLB samples, exercises travel and rejects stale or oversized responses. A deliberately stale reply produces an expected error report during this test. The last command regenerates `out/ActionFigure.blend`. Save your edits under another name first.

To compare all 156 physical GLBs with native simulation, build the native targets and Studio, package the add-on and run the following commands. Generating the examples replaces the matching files under `out/PhysicsExamples`, `out/Walks` and `out/Anatomy`. The 36 anatomy tests import these profiles through the Blender sidebar operators before baking an independent Action.

```powershell
npm run physics:examples
$physical = (Get-ChildItem -Path out/PhysicsExamples -Filter *.glb).FullName
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python hosts/blender/test_import.py -- $physical --physics build/native/Release/actionfigure-physics.exe
$walks = (Get-ChildItem -Path out/Walks -Filter *.glb).FullName
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python hosts/blender/test_import.py -- $walks --physics build/native/Release/actionfigure-physics.exe
```

The test checks evaluated head and tail positions at every exported key across both import routes, including the prop tip. GLB imports also check bone roll. The physics importer rejects a guided response for an unassisted request. A deliberate malformed physics response produces an expected error report and leaves the scene unchanged.

Run the editor tests against the packaged add-on and the native physics executable.

```powershell
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python hosts/blender/test_muscles.py -- build/native/Release/actionfigure-physics.exe
```

These tests compare fitted lengths with the native presets, round-trip a timed three-point route, exercise local weakening and check the force estimator. They bake and sample 36 edited, 36 anatomical and 12 five-cycle trials on all six rigs with and without props. They also check both motor modes, drive CSV export, stale and malformed sample rejection, temporary profile cleanup and deliberate invalid inputs that produce expected error reports.
