# ActionFigure for Blender

Import a Studio GLB as a new, editable armature and Action. Tested with Blender 4.5.3 LTS.

## Try the examples

Open `out/ActionFigure.blend` with **Load UI** enabled. No add-on is needed for playback. The file starts in Pose Mode on **01 Human · Walk**. Press **Space** to play. Use the scene selector at the top right to switch between 12 walk and acting clips. Press **Numpad 0** to leave or restore the framed view.

Each scene has a separate armature, an editable Action and a camera fitted to the whole motion. Left bones are cyan, right bones are amber and the prop bone is green. Each loop excludes the duplicate closing frame and uses a scene-specific FPS base to preserve the motion duration. These are viewport skeletons. Rendering a character requires a mesh.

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

## What transfers

The add-on reads Studio's animation-only GLB format. Each named segment becomes a bone from the parent joint to its endpoint. The pelvis is a short root control. A held prop becomes a bone at the grip with the exported direction and length. The first pose defines the rest pose.

The file contains baked motion. Meshes, skinning, control rigs, physical state, prop geometry and editor controls stay outside this format. The add-on does not retarget onto an existing character. Blender's linear quaternion component curves may differ from glTF interpolation between authored samples.

The reader accepts one rooted skeleton with up to 81 nodes and one shared timeline of 2–600 samples, up to 120 seconds. Files are limited to 8 MiB including at most 1 MiB of JSON. It rejects external buffers, malformed hierarchies, varying bone lengths, nonfinite samples and unsupported channels.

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
