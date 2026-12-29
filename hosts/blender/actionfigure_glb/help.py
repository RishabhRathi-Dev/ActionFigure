"""Offline task guides for the 3D Viewport sidebar."""

from textwrap import wrap

import bpy
from bpy.props import EnumProperty


# Stable enum IDs keep navigation independent of the displayed titles.
TOPICS = {
    "START": ("First walk", (
        ("Load a rig", "In Object Mode, open Muscle Editor. Choose the trusted actionfigure-physics.exe "
         "from the package’s Tools folder. Select Human and click Load Rig Presets."),
        ("Bake a walk", "Set the playhead to the first frame. In Physics Trial choose Walk, turn on "
         "Hold and act with prop and click Bake Muscle Trial."),
        ("See the result", "Press Numpad . to frame the selected rig. Scrub the timeline to see the sword "
         "gesture. Each bake creates a new armature and Action."),
    )),
    "WORKFLOW": ("Choose a workflow", (
        ("Edit settings", "Open an .af.json project in the sidebar. Change the motion, muscle routes "
         "or prop, then bake an Action."),
        ("Edit bones", "Import a baked ActionFigure .glb and work in Pose Mode. This route needs no "
         "external program."),
        ("Transfer a looping walk", "In Web Studio choose Video to rig → Walk cycle. Trim one stride, "
         "then choose Editable walk keys → Track movement → Test physics → Apply & play. Save the .af.json project. "
         "Open it here to bake an Action or in Godot for live kicks and comparison."),
        ("Transfer jumps and landings", "Choose Video to rig → Full video · play once in Studio. "
         "Track movement and check each jump. Use Mark apex here for missed jumps. "
         "For any rig and tracking method choose Play video motion → Export motion GLB. For a stationary test use Export GLB. Follow Import a GLB here."),
        ("Run the recording again", "Save video motion keeps a Studio .afvideo. Save in-place test keeps an .afmotion.json file for Studio or Windows Lab. "
         "Keep the original video to adjust tracking or jump marks."),
    )),
    "TOOLS": ("Find the tools", (
        ("Locate the files", "Extract the Windows package and open Tools. In a source build, look in "
         "build/native/Release. Use only trusted local programs."),
        ("Connect physics", "In Muscle Editor select actionfigure-physics.exe with the file picker. "
         "The add-on remembers the path for this session."),
        ("Choose the worker", "For a quick authored walk, select actionfigure-worker.exe through "
         "File → Import → ActionFigure Worker Take. It has its own controls."),
    )),
    "GLB": ("Import a GLB", (
        ("Pick a clip", "In Object Mode set the first frame. Choose File → Import → ActionFigure Studio "
         "(.glb). Try fixtures/video/Jump.glb or PhysicsExamples/elephant-free-leap-prop.glb."),
        ("Fit a long recording", "For 24 hours, set the scene to 12 fps and start at frame 1 before "
         "import. If a clip exceeds the frame range, move the start earlier or lower the frame rate."),
        ("Play it", "The import report gives the key range. Adjust the scene’s end frame if playback "
         "stops early. Video keys can fall between frames. The Action holds its final pose beyond "
         "the last key. Blender can still loop at the scene end."),
        ("Edit the Action", "Enter Pose Mode to adjust bones. The clip supplies a skeleton and motion. "
         "Add your own mesh for rendering."),
    )),
    "PROJECT": ("Open a project", (
        ("Keep your work", "Save Project As before replacing settings. Choose the physics executable "
         "in Muscle Editor."),
        ("Load the take", "Click Open Project and try Walks/human-prop.af.json. Blender selects the rig "
         "and loads the keys, muscles and trial controls."),
        ("Change the walk", "In Physics Trial choose Walk and Muscles only. Set Walk cycles from 1 to 5. "
         "Turn off Root motion to subtract planned travel. Drift remains. Choose Bake Muscle Trial in Object Mode."),
    )),
    "RIG": ("Create a rig", (
        ("Choose a base", "In Muscle Editor select a Rig or Motion base. Click Create Rig, name the "
         "project and set Body scale. The base supplies the gait and the prop."),
        ("Shape a branch", "Choose a Segment. Use Edit Segment to rename it or change mass. Use "
         "Add Child for a branch. Set Offset in metres before body scaling. Enable Hold prop at "
         "this segment to move the grip."),
        ("Test and return", "Use Fit Slack to Rig after geometry edits, then Bake Muscle Trial. "
         "Choose Return to Built-in Rig or Resume Selected Rig to switch projects in this scene. "
         "Save Project As writes just the active rig."),
    )),
    "KEYS": ("Walk pose keys", (
        ("Add a pose", "With a rig loaded, choose Walk in Physics Trial. Expand Walk Pose Keys and "
         "click Add. Choose a Joint and a Step from 0 to 119."),
        ("Shape the loop", "Set X, Y or Z in degrees. Add a second key for the same joint at a "
         "different step. One key alone affects the whole loop."),
        ("Retime", "In Physics Trial set Speed from 0.25× to 2×. Bake again to compare. Loading presets "
         "for another rig clears the walk keys."),
    )),
    "MOTION": ("Props and jumps", (
        ("Prepare", "In Physics Trial choose Jump or Leap. Both need 1× speed, gravity 9.81 m/s² and "
         "no walk keys. Save the walk first if you use Clear Keys and Reset Speed + Gravity."),
        ("Shape the jump", "Lift changes apex height. Leap adds a turn and uses Stride or distance for "
         "forward travel."),
        ("Add a prop", "Enable Hold and act with prop. Set Gesture strength to 0 for a carry or 1 for "
         "the full action. Change Prop mass scale and bake to check the landing."),
    )),
    "ROUTES": ("Muscle routes", (
        ("Start a route", "Save your project first. Load Anatomy replaces the current routes. Select "
         "one and use Add to copy its geometry."),
        ("Fit it", "Pick Origin and Insertion. Enable Via guide for a bend. Position runs from 0 at "
         "the parent to 1 at the child. Click Fit Slack to Rig after changing the attachments."),
        ("Time a pull", "Try Excitation 0.05, Onset 0.2 and Release 0.7. These timings are fractions "
         "of a cycle. Bake Muscle Trial to see the result."),
    )),
    "DRIVE": ("Drives and traces", (
        ("Choose Drive", "Guided motors add stabilizing torque. Free motors let the rig balance "
         "unaided. Muscles only uses tension actuators and your routes."),
        ("Weaken a joint", "With Muscles only, adjust Tension scale globally or choose a nonzero "
         "Weaken segment, Channel and Remaining force."),
        ("Inspect", "In Drive Monitor choose Left ankle and click Refresh Drive. Move Step to see "
         "activation and mean tension in newtons. Refresh after edits, then Export Drive CSV."),
    )),
    "KICK": ("Kick recovery", (
        ("Try the fish", "Click Open Project. In the Recovery folder, select slow-crocodile-fish.af.json "
         "for three strides at 0.465× speed."),
        ("Compare", "In Physics Trial set Side impulse (N s/kg) to 0 and bake. Set it to 0.005 and "
         "bake again at the same frame. Toggle the two armatures in the Outliner."),
        ("Watch the step", "The kick acts once, a quarter of the way through the run. Check foot "
         "contact and sideways drift. Try the other Recovery projects for stronger kicks."),
    )),
    "IMPORT": ("File menu trials", (
        ("Start", "In Object Mode set the first frame. The File → Import commands below use their "
         "own options in the file browser."),
        ("Authored walk", "Choose ActionFigure Worker Take. Select actionfigure-worker.exe, choose a "
         "rig and stride, then Run ActionFigure Worker."),
        ("Physical trial", "Choose ActionFigure Physics Trial. Select actionfigure-physics.exe. Set "
         "Motion, Hold prop and Push, then Run ActionFigure Physics. Push is an XYZ impulse in N s."),
    )),
    "SAVE": ("Save and export", (
        ("Keep the setup", "Muscle Editor → Save Project As writes editable .af.json settings for "
         "the four editors."),
        ("Use in Godot", "In Physics Trial choose Root motion for forward travel. Export Physical GLB "
         "bakes the sidebar settings directly. In Godot use Open baked GLB."),
        ("Keep curve edits", "Save your .blend to keep changes to Blender Actions. Project saves and "
         "physical GLB exports use the sidebar settings."),
    )),
    "FIX": ("Troubleshooting", (
        ("Missing controls", "Select the physics executable, then Open Project or Load Rig Presets. "
         "Use Object Mode for baking. Drive Monitor requires Muscles only."),
        ("Rejected file", "Open Godot .aftake.json recordings in Godot. Keep protected reviews in "
         "Web Studio. For Blender, use an unprotected .af.json or an ActionFigure .glb."),
        ("Unstable trial", "Set Side impulse to 0, restore Tension scale to 1 and Weaken segment "
         "to 0. Bake again. Reintroduce one change at a time."),
    )),
}


class AF_PT_help(bpy.types.Panel):
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "ActionFigure"
    bl_label = "Help"
    bl_options = {"DEFAULT_CLOSED"}

    def draw_header(self, _context):
        self.layout.label(text="", icon="QUESTION")

    def draw(self, context):
        manager = context.window_manager
        topic = manager.af_help_topic
        keys = tuple(TOPICS)
        index = keys.index(topic)
        row = self.layout.row(align=True)
        row.prop_enum(manager, "af_help_topic", keys[index - 1], text="", icon="TRIA_LEFT")
        row.prop(manager, "af_help_topic", text="")
        row.prop_enum(manager, "af_help_topic", keys[(index + 1) % len(keys)], text="", icon="TRIA_RIGHT")

        # A Blender label is a single line. Allow for sidebar padding, the
        # category strip, the box edges and UI scaling before wrapping it.
        width = context.region.width / (context.preferences.system.ui_scale or 1.0)
        columns = max(12, int((width - 64) / 8))
        for number, (heading, body) in enumerate(TOPICS[topic][1], 1):
            box = self.layout.box()
            box.label(text=f"{number}. {heading}", translate=False)
            lines = box.column(align=True)
            lines.scale_y = 0.87
            for line in wrap(body, width=columns, break_on_hyphens=False):
                lines.label(text=line, translate=False)


def register():
    bpy.types.WindowManager.af_help_topic = EnumProperty(
        name="Help topic", options={"SKIP_SAVE"}, default="START",
        items=[(key, title, sections[0][1]) for key, (title, sections) in TOPICS.items()])
    bpy.utils.register_class(AF_PT_help)


def unregister():
    bpy.utils.unregister_class(AF_PT_help)
    for manager in bpy.data.window_managers:
        manager.property_unset("af_help_topic")
    del bpy.types.WindowManager.af_help_topic
