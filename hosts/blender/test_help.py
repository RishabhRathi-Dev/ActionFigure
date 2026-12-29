"""Exercise the packaged help panel and its session-only navigation in Blender."""

from pathlib import Path
import sys
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import bpy

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
archive = Path(args[0]).resolve() if args else Path(__file__).resolve().parents[2] / "out/ActionFigure-Blender.zip"
sys.path.insert(0, str(archive))
import actionfigure_glb as addon
from actionfigure_glb.help import AF_PT_help, TOPICS


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def draw(manager, width, scale):
    # Headless Blender provides real RNA controls but no sidebar layout.
    layout = MagicMock()
    panel = SimpleNamespace(layout=layout)
    context = SimpleNamespace(window_manager=manager, region=SimpleNamespace(width=width),
                              preferences=SimpleNamespace(system=SimpleNamespace(ui_scale=scale)))
    AF_PT_help.draw(panel, context)
    row = layout.row.return_value
    row.prop.assert_called_once_with(manager, "af_help_topic", text="")
    previous, following = row.prop_enum.call_args_list
    for button in (previous, following):
        require(button.args[:2] == (manager, "af_help_topic"), "Wrong navigation target")
    lines = [call.kwargs["text"] for call in layout.box.return_value.column.return_value.label.call_args_list]
    require(lines and all(lines), "Empty help page")
    return lines, previous.args[2], following.args[2]


def navigate(manager):
    seen = set()
    content = []
    while manager.af_help_topic not in seen:
        current = manager.af_help_topic
        seen.add(current)
        wide, previous, following = draw(manager, 540, 1)
        narrow = draw(manager, 540, 2)[0]
        require(len(narrow) > len(wide), f"{current} did not wrap with UI scaling")
        require("".join(narrow).replace(" ", "") == "".join(wide).replace(" ", ""), "Missing text")
        content.extend(wide)
        manager.af_help_topic = previous
        require(draw(manager, 280, 1)[2] == current, "Broken previous button")
        manager.af_help_topic = following
    require(manager.af_help_topic == "START" and seen == set(TOPICS), "Unreachable help topic")
    for label in ("Load Rig Presets", "Open Project", "Bake Muscle Trial", "Export Physical GLB",
                  "Save Project As", "Refresh Drive", "Side impulse", "slow-crocodile-fish.af.json",
                  "actionfigure-physics.exe", "actionfigure-worker.exe", "ActionFigure Studio (.glb)",
                  "Godot", "Web Studio", "Windows Lab", "Create Rig", "Edit Segment", "Add Child",
                  "Resume Selected Rig", "Walk cycle", "Full video", "Mark apex here", "Play video motion", "Editable walk keys",
                  "Export GLB", ".afmotion.json", "fixtures/video/Jump.glb", "24 hours", "12 fps"):
        require(label in " ".join(content), f"Missing help for {label}")


def main():
    manager = bpy.context.window_manager
    addon.register()
    try:
        require(bpy.types.AF_PT_help is AF_PT_help and AF_PT_help.bl_category == "ActionFigure",
                "Missing sidebar panel")
        require(manager.af_help_topic == "START" and manager.bl_rna.properties["af_help_topic"].is_skip_save,
                "Help must be session-local")
        state = bpy.context.scene.actionfigure
        state.species, state.acting, state.monitor_step = "dinosaur", True, 30
        manager.af_engine = str(archive)
        scene = bpy.context.scene
        before = (scene.frame_current, len(scene.objects), len(bpy.data.actions))
        with patch.object(addon.worker, "_run", side_effect=AssertionError("Help started a worker")):
            navigate(manager)
        require((state.species, state.acting, state.monitor_step) == ("dinosaur", True, 30)
                and manager.af_engine == str(archive), "Navigation changed editor settings")
        require(before == (scene.frame_current, len(scene.objects), len(bpy.data.actions)), "Scene changed")
        manager.af_help_topic = "KICK"
    finally:
        addon.unregister()
    require(not hasattr(bpy.types, "AF_PT_help") and not hasattr(manager, "af_help_topic"),
            "Unregister retained the help panel or its property")
    addon.register()
    try:
        require(manager.af_help_topic == "START", "Stale help selection after re-registration")
    finally:
        addon.unregister()
    print(f"Passed {len(TOPICS)} Blender Help topics, navigation, scaling, state and cleanup")


if __name__ == "__main__":
    main()
