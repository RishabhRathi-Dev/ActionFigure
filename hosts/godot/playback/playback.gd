extends Node

# Keep the GLB and native reference as raw bytes in the PCK. Godot imports
# the same file at runtime in both runs, with no editor-generated scene.
const CLIP := "res://human.afclip"
const REFERENCE := "res://human.afsample"
const INTERVALS := 120
# This fixture uses a tighter tolerance along the sword's grip and root path.
const MAX_JOINT_ERROR_M := 0.001
const MAX_GRIP_ERROR_M := 0.0001
const POINTS := [
    "Pelvis", "Spine", "Chest",
    "Left hip", "Left knee", "Left ankle", "Left foot", "Left toe",
    "Left shoulder", "Left elbow", "Left wrist", "Left hand",
    "Right hip", "Right knee", "Right ankle", "Right foot", "Right toe",
    "Right shoulder", "Right elbow", "Right wrist", "Right hand",
    "Neck", "Head", "Face", "Prop centre"
]
const PARENTS := [-1, 0, 1, 0, 3, 4, 5, 6, 2, 8, 9, 10, 0, 12, 13, 14, 15, 2, 17, 18, 19, 2, 21, 22, 20]
const ROOT := 0
const GRIP := 20
const PROP := 24

var reference := PackedVector3Array()
var duration := 0.0
var nodes: Array[Node3D] = []
var sword_length := 0.0
var player: AnimationPlayer


func fail(reason: String) -> void:
    push_error("ActionFigure playback failed at " + reason)
    get_tree().quit(1)


func read_reference() -> bool:
    var file := FileAccess.open(REFERENCE, FileAccess.READ)
    if not file:
        return false
    var header := file.get_csv_line()
    if ",".join(header.slice(0, 7)) != "frame,time_s,point,parent,x_m,y_m,z_m":
        return false
    var times := PackedFloat64Array()
    for frame in range(INTERVALS + 1):
        for i in range(POINTS.size()):
            var row := file.get_csv_line()
            if row.size() != header.size() or row[0] != str(frame) or row[2] != POINTS[i]:
                return false
            if row[3] != str(PARENTS[i]):
                return false
            for column in [1, 4, 5, 6]:
                if not row[column].is_valid_float() or not is_finite(row[column].to_float()):
                    return false
            if i == ROOT:
                times.append(row[1].to_float())
            elif row[1].to_float() != times[frame]:
                return false
            # Native coordinates are Z up. GLB and Godot are Y up.
            var position := Vector3(row[4].to_float(), row[6].to_float(), -row[5].to_float())
            if not position.is_finite():
                return false
            reference.append(position)
    if file.get_position() < file.get_length():
        return false
    duration = times[-1]
    if duration < 0.1 or duration > 30.0:
        return false
    for i in range(INTERVALS + 1):
        if absf(times[i] - duration * i / INTERVALS) > 1e-7:
            return false
    return true


func load_motion() -> bool:
    var bytes := FileAccess.get_file_as_bytes(CLIP)
    var gltf := GLTFDocument.new()
    var state := GLTFState.new()
    if bytes.is_empty() or gltf.append_from_buffer(bytes, "", state) != OK:
        return false
    var source: Array = state.json.get("nodes", [])
    if source.size() != POINTS.size():
        return false
    sword_length = float(source[PROP].get("extras", {}).get("length", 0.0))
    if not is_finite(sword_length) or sword_length <= 0:
        return false
    # Match the source sample grid. Default 30 Hz baking can smooth a landing.
    var motion := gltf.generate_scene(state, INTERVALS / duration, false, false)
    if not motion:
        return false
    add_child(motion)
    for i in range(POINTS.size()):
        var parent: Node = motion if i == ROOT else nodes[PARENTS[i]]
        var label: String = "Prop Sword" if i == PROP else POINTS[i]
        var joint := parent.get_node_or_null(NodePath(label)) as Node3D
        if not joint:
            return false
        nodes.append(joint)
    player = motion.get_node_or_null("AnimationPlayer") as AnimationPlayer
    if not player or player.get_animation_list().size() != 1:
        return false
    var clip_name := player.get_animation_list()[0]
    var clip := player.get_animation(clip_name)
    if absf(clip.length - duration) > 1e-6 or clip.loop_mode != Animation.LOOP_NONE:
        return false
    player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    player.play(clip_name)
    return true


func _ready() -> void:
    if "--expect-release" in OS.get_cmdline_user_args():
        if OS.has_feature("editor") or not OS.has_feature("release"):
            return fail("standalone release feature check")
    if not read_reference():
        return fail("native CSV and sampling grid")
    if not load_motion():
        return fail("GLB import, joint paths or animation timing")

    var peak := 0.0
    var hand_error := 0.0
    var root_error := 0.0
    var sword_error := 0.0
    var sum_squared := 0.0
    var start_x := 0.0
    var clearance := 0.0
    for frame in range(INTERVALS + 1):
        # Drive the real animation mixer. Read the composed scene transforms,
        # never the glTF channels or an independent interpolation of the keys.
        player.advance(0.0 if frame == 0 else duration / INTERVALS)
        if frame == 0:
            start_x = nodes[ROOT].global_position.x
        clearance = maxf(clearance, minf(nodes[6].global_position.y, nodes[15].global_position.y))
        for i in range(POINTS.size()):
            var transform_world := nodes[i].global_transform
            var actual := transform_world.origin
            if i == PROP:
                if actual.distance_to(nodes[GRIP].global_position) > MAX_GRIP_ERROR_M:
                    return fail("sword detached at sample %d" % frame)
                actual = transform_world * Vector3(0, sword_length * 0.5, 0)
            var loss := actual.distance_to(reference[frame * POINTS.size() + i])
            var limit := MAX_GRIP_ERROR_M if i in [ROOT, GRIP, PROP] else MAX_JOINT_ERROR_M
            if not transform_world.is_finite() or not is_finite(loss) or loss > limit:
                return fail("sample %d, %s, loss %.9f m" % [frame, POINTS[i], loss])
            peak = maxf(peak, loss)
            sum_squared += loss * loss
            if i == ROOT:
                root_error = maxf(root_error, loss)
            elif i == GRIP:
                hand_error = maxf(hand_error, loss)
            elif i == PROP:
                sword_error = maxf(sword_error, loss)

    var travel := nodes[ROOT].global_position.x - start_x
    if travel <= 0.1 or clearance <= 0.03:
        return fail("expected a travelling leap with both feet airborne")
    var report := "AF_PLAYBACK_OK samples=%d points=%d" % [INTERVALS + 1, POINTS.size()]
    report += " travel_m=%.6f clearance_m=%.6f" % [travel, clearance]
    report += " root_m=%.9f hand_m=%.9f sword_m=%.9f" % [root_error, hand_error, sword_error]
    report += " max_m=%.9f rms_m=%.9f" % [peak, sqrt(sum_squared / reference.size())]
    print(report)
    get_tree().quit()
