"""Build a standalone .blend with a scene per exported example in factory Blender."""

from pathlib import Path
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "out" / "ActionFigure-Blender.zip"))
import actionfigure_glb as addon

RIGS = (
    ("Human", "Sword slash"),
    ("Dinosaur", "Stone lift"),
    ("Crocodile", "Fish shake"),
    ("Cheetah", "Fish snatch"),
    ("Giraffe", "Grass pluck"),
    ("Elephant", "Tree lift"),
)


def frame_rig(scene, rig, human):
    # Each scene keeps its own framing without changing the metre-scale rig.
    direction = Vector((0.80 if human else 0.42, -1.0, 0.14)).normalized()
    rotation = (-direction).to_track_quat("-Z", "Y")
    inverse = rotation.inverted()
    bounds = []
    for frame in range(scene.frame_start, scene.frame_end + 1):
        scene.frame_set(frame)
        for bone in rig.pose.bones:
            bounds.extend((inverse @ bone.head, inverse @ bone.tail))
    scene.frame_set(scene.frame_start)
    low = Vector(tuple(min(axis) for axis in zip(*bounds)))
    high = Vector(tuple(max(axis) for axis in zip(*bounds)))
    center = rotation @ ((low + high) * 0.5)
    size = high - low
    data = bpy.data.cameras.new(scene.name)
    data.type = "ORTHO"
    data.ortho_scale = 1.22 * max(size.x, size.y * 1.6)
    data.show_passepartout = False
    camera = bpy.data.objects.new("View " + scene.name, data)
    scene.collection.objects.link(camera)
    camera.hide_select = True
    camera.location = center + 10 * direction
    camera.rotation_euler = rotation.to_euler()
    scene.camera = camera
    return center, rotation, data.ortho_scale


def make_scene(path, title, human):
    scene = bpy.data.scenes.new(title)
    bpy.context.window.scene = scene
    duration = addon.read_clip(path).times[-1]
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1000
    # Keep the final matching key just outside playback for seamless looping.
    scene.frame_end = round(30 * duration)
    scene.render.fps = 30
    scene.render.fps_base = 30 * duration / scene.frame_end
    scene.unit_settings.system = "METRIC"
    scene.frame_set(1)
    rig = addon.import_take(bpy.context, path)
    rig.name = rig.data.name = rig.animation_data.action.name = title
    for bone in rig.data.bones:
        bone.color.palette = "CUSTOM"
        palette = bone.color.custom
        palette.normal = {
            "Left": (0.18, 0.77, 0.91),
            "Right": (1.0, 0.66, 0.31),
            "Prop": (0.71, 0.96, 0.42),
        }.get(bone.name.split()[0], (0.85, 0.89, 0.95))
        palette.select = (0.98, 0.98, 0.98)
        palette.active = (1.0, 0.33, 0.53)
    view = frame_rig(scene, rig, human)
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="DESELECT")
    return scene, view


def main():
    if not bpy.app.background or bpy.data.filepath or "--factory-startup" not in sys.argv:
        raise RuntimeError("Run in a background factory session")
    folder = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    startup = bpy.context.scene
    takes = []
    for animal, action in RIGS:
        for suffix, take in (("-walk", "Walk"), ("", action)):
            path = folder / (animal.lower() + suffix + ".glb")
            title = f"{len(takes) + 1:02}  {animal} · {take}"
            takes.append(make_scene(path, title, animal == "Human"))
    first, (center, rotation, width) = takes[0]
    bpy.context.window.scene = first
    bpy.data.scenes.remove(startup)
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            view = area.spaces.active
            view.camera = first.camera
            view.region_3d.view_rotation = rotation
            view.region_3d.view_location = center
            view.region_3d.view_distance = width * 0.8
            view.region_3d.view_perspective = "CAMERA"
            view.region_3d.view_camera_zoom = 20
            view.overlay.show_cursor = False
            view.overlay.show_relationship_lines = False
            view.overlay.show_object_origins = False
    output = ROOT / "out" / "ActionFigure.blend"
    if "FINISHED" not in bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True):
        raise RuntimeError(f"Could not save {output}")


if __name__ == "__main__":
    main()
