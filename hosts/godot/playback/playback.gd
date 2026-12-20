extends Node

# The GLB and a fresh native reference stay as raw bytes in the PCK. Each
# case owns a single imported scene, released before importing the next one.
const INTERVALS := 120
const MAX_JOINT_ERROR_M := 0.001
const MAX_GRIP_ERROR_M := 0.0001
const MAX_QUATERNION_ERROR_M := 0.00001
const QuaternionTracks := preload("res://quaternion_tracks.gd")
const ROOT := 0
# Joint count excluding load, glTF load name, native grip, support pads.
const RIGS := {
    "human": [24, "Prop Sword", "Right hand", 2],
    "dinosaur": [34, "Prop Stone", "Right hand", 2],
    "crocodile": [36, "Prop Fish", "Jaw", 4],
    "cheetah": [37, "Prop Fish", "Jaw", 4],
    "giraffe": [40, "Prop Grass", "Jaw", 4],
    "elephant": [47, "Prop Tree", "Trunk tip", 4],
}


# The native CSV has no positions between samples. Test the mixer against
# local linear translation and quaternion interpolation of checked poses,
# and separately measure how far its world points bow away from CSV chords.
class Midpoints:
    # Regression ceilings for these fixtures. Chords can shorten rotating
    # links and already include any genuine slip at the native samples.
    const MAX_CHORD_M := 0.012
    const MAX_LINK_M := 0.008
    const MAX_GRIP_CHORD_M := 0.0005
    const MAX_PROP_CHORD_M := 0.0008
    const MAX_PAD_HEIGHT_M := 0.0012
    const MAX_PAD_OFFSET_M := 0.001
    const MAX_PENETRATION_M := 0.0001

    var samples := 0
    var points := 0
    var contacts := 0
    var transitions := 0
    var props := 0
    var clock := 0.0
    var mixer := 0.0
    var chord := 0.0
    var link := 0.0
    var pelvis := 0.0
    var grip := 0.0
    var socket := 0.0
    var prop := 0.0
    var floor_error := 0.0
    var horizontal := 0.0
    var movement := 0.0
    var penetration := 0.0

    func advance(clip: Trial, frame: int) -> String:
        var half := 0.5 * clip.duration / clip.intervals
        var expected: Array[Transform3D] = []
        var actual: Array[Transform3D] = []
        for node in clip.nodes:
            expected.append(node.transform)
        clip.player.advance(half)
        var time_error := absf(clip.player.current_animation_position - (2 * frame - 1) * half)
        if not is_finite(time_error) or time_error > 1e-6:
            return "midpoint clock at %d" % frame
        clock = maxf(clock, time_error)
        for node in clip.nodes:
            actual.append(node.global_transform)
        clip.player.advance(half)
        samples += 1
        points += clip.point_count
        var base := (frame - 1) * clip.point_count
        for i in range(clip.point_count):
            var a := base + i
            var b := a + clip.point_count
            var parent := clip.parents[i]
            expected[i] = expected[i].interpolate_with(clip.nodes[i].transform, 0.5)
            if parent >= 0:
                expected[i] = expected[parent] * expected[i]
            var local := Vector3.ZERO
            if i == clip.prop:
                local = Vector3(0, clip.load_length * 0.5, 0)
                socket = maxf(socket, actual[i].origin.distance_to(actual[clip.grip].origin))
                props += 1
            var point := actual[i] * local
            var loss := point.distance_to(expected[i] * local)
            var diff := point - clip.reference[a].lerp(clip.reference[b], 0.5)
            if not actual[i].is_finite() or not diff.is_finite() or not is_finite(loss):
                return "non-finite midpoint at %d" % frame
            if loss > MAX_QUATERNION_ERROR_M:
                return "midpoint %d, %s, mixer loss %.9f m" % [frame, clip.labels[i], loss]
            mixer = maxf(mixer, loss)
            chord = maxf(chord, diff.length())
            if i == ROOT:
                pelvis = maxf(pelvis, diff.length())
            elif i == clip.grip:
                grip = maxf(grip, diff.length())
            elif i == clip.prop:
                prop = maxf(prop, diff.length())
            if parent >= 0:
                var rest := clip.reference[i].distance_to(clip.reference[parent])
                link = maxf(link, absf(point.distance_to(actual[parent].origin) - rest))
            if clip.loaded_pads[a] != clip.loaded_pads[b]:
                transitions += 1
            elif clip.loaded_pads[a]:
                contacts += 1
                floor_error = maxf(floor_error, absf(point.y))
                horizontal = maxf(horizontal, Vector2(diff.x, diff.z).length())
                # Also include source motion. A sliding foot can carry load.
                movement = maxf(movement, point.distance_to(clip.reference[a]))
            penetration = maxf(penetration, -point.y)
        if (pelvis > MAX_QUATERNION_ERROR_M or socket > MAX_QUATERNION_ERROR_M
                or chord > MAX_CHORD_M or link > MAX_LINK_M or grip > MAX_GRIP_CHORD_M
                or prop > MAX_PROP_CHORD_M or floor_error > MAX_PAD_HEIGHT_M
                or horizontal > MAX_PAD_OFFSET_M or penetration > MAX_PENETRATION_M):
            return "midpoint %d outside regression bounds, %s" % [frame, report()]
        return ""

    func report() -> String:
        var counts := "samples=%d points=%d props=%d contacts=%d transitions=%d" % [
            samples, points, props, contacts, transitions]
        var errors := " clock_s=%.12f mixer_m=%.9f chord_m=%.9f link_m=%.9f pelvis_m=%.9f" % [
            clock, mixer, chord, link, pelvis]
        var hand := " grip_m=%.9f socket_m=%.9f prop_m=%.9f" % [grip, socket, prop]
        var pads := " floor_m=%.9f horizontal_m=%.9f movement_m=%.9f depth_m=%.9f" % [
            floor_error, horizontal, movement, penetration]
        return counts + errors + hand + pads


class Trial:
    var intervals := INTERVALS
    var id: String
    var mode: String
    var assisted: bool
    var point_count: int
    var foot_count: int
    var load_name: String
    var grip_name: String
    var prop := -1
    var grip := -1
    var load_length := 0.0
    var duration := 0.0
    var labels := PackedStringArray()
    var parents := PackedInt32Array()
    var feet := PackedInt32Array()
    var loaded_pads := PackedByteArray()
    var normal_force := PackedFloat64Array()
    var guide_force := PackedFloat64Array()
    var reference := PackedVector3Array()
    var nodes: Array[Node3D] = []
    var motion: Node
    var player: AnimationPlayer
    var peak := 0.0
    var sum_squared := 0.0

    func _init(rig: String, movement: String, loaded: bool, drive: String) -> void:
        intervals = INTERVALS * (5 if drive == "strides" else 1)
        mode = movement
        assisted = drive == "guided"
        var name := movement if assisted else (drive if movement == "walk" else drive + "-" + movement)
        id = rig + "-" + name + ("-prop" if loaded else "")
        var spec: Array = RIGS[rig]
        point_count = spec[0]
        load_name = spec[1]
        grip_name = spec[2]
        foot_count = spec[3]
        if loaded:
            prop = point_count
            point_count += 1

    func bind_point(i: int, label: String, parent: int) -> bool:
        if label.is_empty() or label in labels or label != label.validate_node_name():
            return false
        if i == ROOT:
            if parent != -1 or label != "Pelvis":
                return false
        elif parent < 0 or parent >= i:
            return false
        if (label == "Prop centre") != (i == prop):
            return false
        if i == prop:
            if labels[parent] != grip_name:
                return false
            grip = parent
        if label in ["Left foot", "Right foot", "Left paw", "Right paw"]:
            feet.append(i)
        labels.append(label)
        parents.append(parent)
        return true

    func read_reference() -> bool:
        var file := FileAccess.open("res://" + id + ".afsample", FileAccess.READ)
        if not file:
            return false
        var header := file.get_csv_line()
        if header.size() <= 16 or header[15] != "floor_z_N" or header[16] != "guide_N":
            return false
        if ",".join(header.slice(0, 7)) != "frame,time_s,point,parent,x_m,y_m,z_m":
            return false
        var times := PackedFloat64Array()
        if header[7] != "loaded_pad":
            return false
        var guided := false
        var landed := false
        for frame in range(intervals + 1):
            for i in range(point_count):
                var row := file.get_csv_line()
                if row.size() != header.size() or row[0] != str(frame):
                    return false
                if frame == 0:
                    if not row[3].is_valid_int() or not bind_point(i, row[2], row[3].to_int()):
                        return false
                if row[2] != labels[i] or row[3] != str(parents[i]):
                    return false
                for column in [1, 4, 5, 6, 15, 16]:
                    if not row[column].is_valid_float() or not is_finite(row[column].to_float()):
                        return false
                if row[7] not in ["0", "1"]:
                    return false
                loaded_pads.append(int(row[7]))
                if row[7] == "1":
                    if i not in feet or absf(row[6].to_float()) > 1e-6:
                        return false
                    landed = landed or frame == intervals
                var normal := row[15].to_float()
                var guide := row[16].to_float()
                if normal < 0 or guide < 0 or (normal == 0 and guide != 0):
                    return false
                if mode != "walk" and frame == intervals and normal == 0:
                    return false
                if i == ROOT:
                    times.append(row[1].to_float())
                    normal_force.append(normal)
                    guide_force.append(guide)
                elif row[1].to_float() != times[frame] or normal != normal_force[frame] or guide != guide_force[frame]:
                    return false
                guided = guided or guide > 0
                # Native coordinates are Z up. GLB and Godot are Y up.
                var position := Vector3(row[4].to_float(), row[6].to_float(), -row[5].to_float())
                if not position.is_finite():
                    return false
                reference.append(position)
        if file.get_position() != file.get_length() or guided != assisted or not landed:
            return false
        if feet.size() != foot_count or "Left hip" not in labels or "Right hip" not in labels:
            return false
        duration = times[-1]
        if duration < 0.1 or duration > 30.0:
            return false
        for i in range(intervals + 1):
            if absf(times[i] - duration * i / intervals) > 1e-7:
                return false
        return true

    func load_motion(host: Node, use_quaternions: bool) -> bool:
        var bytes := FileAccess.get_file_as_bytes("res://" + id + ".afclip")
        var gltf := GLTFDocument.new()
        var state := GLTFState.new()
        if bytes.is_empty() or gltf.append_from_buffer(bytes, "", state) != OK:
            return false
        var source: Array = state.json.get("nodes", [])
        if source.size() != point_count:
            return false
        if prop >= 0:
            load_length = float(source[prop].get("extras", {}).get("length", 0.0))
            if not is_finite(load_length) or load_length <= 0:
                return false
        # Match the source sample grid. Default 30 Hz baking can smooth a landing.
        motion = gltf.generate_scene(state, intervals / duration, false, false)
        if not motion:
            return false
        host.add_child(motion)
        for i in range(point_count):
            var parent: Node = motion if i == ROOT else nodes[parents[i]]
            var label := load_name if i == prop else labels[i]
            var joint := parent.get_node_or_null(NodePath(label)) as Node3D
            if not joint or joint.get_parent() != parent:
                return false
            nodes.append(joint)
        player = motion.get_node_or_null("AnimationPlayer") as AnimationPlayer
        if not player or player.get_animation_list().size() != 1:
            return false
        var clip_name := player.get_animation_list()[0]
        var clip := player.get_animation(clip_name)
        if absf(clip.length - duration) > 1e-6 or clip.loop_mode != Animation.LOOP_NONE:
            return false
        if use_quaternions:
            var adapted := QuaternionTracks.for_nodes(clip)
            var library := player.get_animation_library("")
            if not adapted or not library or library.add_animation("QuaternionPlayback", adapted) != OK:
                return false
            clip_name = "QuaternionPlayback"
        player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
        player.play(clip_name)
        return true

    func run(host: Node, mids: Midpoints = null) -> String:
        if not read_reference():
            return "native CSV, topology, control mode or sampling grid"
        var error := "GLB import, joint paths or animation timing"
        if load_motion(host, mids != null):
            error = measure(mids)
        player = null
        nodes.clear()
        if motion:
            motion.free()
            motion = null
        return error

    func hip_axis() -> Vector3:
        var left := nodes[labels.find("Left hip")].global_position
        var right := nodes[labels.find("Right hip")].global_position
        return Vector3(left.x - right.x, 0, left.z - right.z)

    func measure(mids: Midpoints) -> String:
        var use_quaternions := mids != null
        var root_error := 0.0
        var grip_error := 0.0
        var load_error := 0.0
        var start_x := 0.0
        var start_axis := Vector3.ZERO
        var clearance := 0.0
        var airborne := 0
        var longest := 0
        for frame in range(intervals + 1):
            if frame > 0 and mids:
                var problem := mids.advance(self, frame)
                if not problem.is_empty():
                    return problem
            else:
                player.advance(0.0 if frame == 0 else duration / intervals)
            if frame == 0:
                start_x = nodes[ROOT].global_position.x
                start_axis = hip_axis()
            var lowest := INF
            for foot in feet:
                lowest = minf(lowest, nodes[foot].global_position.y)
            if frame > 0 and normal_force[frame] == 0:
                airborne += 1
                longest = maxi(longest, airborne)
                clearance = maxf(clearance, lowest)
            else:
                airborne = 0
            for i in range(point_count):
                var transform_world := nodes[i].global_transform
                var actual := transform_world.origin
                var limit := MAX_GRIP_ERROR_M if i in [ROOT, grip, prop] else MAX_JOINT_ERROR_M
                if use_quaternions:
                    limit = MAX_QUATERNION_ERROR_M
                if i == prop:
                    if actual.distance_to(nodes[grip].global_position) > limit:
                        return "detached load at sample %d" % frame
                    actual = transform_world * Vector3(0, load_length * 0.5, 0)
                var loss := actual.distance_to(reference[frame * point_count + i])
                if not transform_world.is_finite() or not is_finite(loss) or loss > limit:
                    return "sample %d, %s, loss %.9f m" % [frame, labels[i], loss]
                peak = maxf(peak, loss)
                sum_squared += loss * loss
                if i == ROOT:
                    root_error = maxf(root_error, loss)
                elif i == grip:
                    grip_error = maxf(grip_error, loss)
                elif i == prop:
                    load_error = maxf(load_error, loss)

        var travel := nodes[ROOT].global_position.x - start_x
        if intervals > INTERVALS and longest > 0:
            return "lost support during a continuous walk"
        if mode == "jump":
            if absf(travel) > 0.05:
                return "expected a standing jump"
        elif travel <= 0.1:
            return "missing forward travel"
        var flight := maxi(0, longest - 1) * duration / intervals
        if mode in ["jump", "leap"] and (clearance <= 0.03 or flight < 0.08):
            return "expected all feet airborne without ground force"
        var turn := rad_to_deg(start_axis.signed_angle_to(hip_axis(), Vector3.UP))
        if mode == "leap" and (not is_finite(turn) or absf(turn - 20.0) > 1.0):
            return "expected a 20 degree turning leap"
        var report := "AF_PLAYBACK_OK" if use_quaternions else "AF_PLAYBACK_RAW_OK"
        report += " samples=%d points=%d clip=%s" % [intervals + 1, point_count, id]
        report += " pelvis_travel_m=%.6f clearance_m=%.6f turn_deg=%.5f" % [travel, clearance, turn]
        report += " flight_s=%.6f" % flight
        report += " root_m=%.9f grip_m=%.9f prop_m=%.9f" % [root_error, grip_error, load_error]
        report += " max_m=%.9f rms_m=%.9f" % [peak, sqrt(sum_squared / reference.size())]
        print(report)
        return ""


func fail(reason: String) -> void:
    push_error("ActionFigure playback failed at " + reason)
    get_tree().quit(1)


func _ready() -> void:
    if "--expect-release" in OS.get_cmdline_user_args():
        if OS.has_feature("editor") or not OS.has_feature("release"):
            return fail("standalone release feature check")
    # Keep the original sword fixture as a separate, unmodified import test.
    var raw := Trial.new("human", "leap", true, "guided")
    var raw_error := raw.run(self)
    if not raw_error.is_empty():
        return fail("unmodified sword leap, " + raw_error)
    var mids := Midpoints.new()
    var clips := 0
    var points := 0
    var peak := 0.0
    var squared := 0.0
    var calibrated := 0
    var samples := 0
    var smallest_change := INF
    for rig in RIGS:
        for mode in ["walk", "jump", "leap"]:
            for loaded in [false, true]:
                var plain := PackedVector3Array()
                var drives := ["guided", "free", "muscle", "anatomy"]
                if mode == "walk":
                    drives.append("strides")
                for drive in drives:
                    var trial := Trial.new(rig, mode, loaded, drive)
                    var error := trial.run(self, mids)
                    if not error.is_empty():
                        return fail(trial.id + ", " + error)
                    if drive == "muscle":
                        plain = trial.reference
                    elif drive == "anatomy":
                        # A no-op profile could also match its own CSV. Require
                        # one skeletal change larger than both playback errors
                        # combined for this exact rig, action and load.
                        if plain.size() != trial.reference.size():
                            return fail(trial.id + ", mismatched reference size")
                        var change := 0.0
                        for i in range(plain.size()):
                            if i % trial.point_count != trial.prop:
                                change = maxf(change, plain[i].distance_to(trial.reference[i]))
                        if change <= 2 * MAX_QUATERNION_ERROR_M:
                            return fail(trial.id + ", no measurable calibration effect")
                        calibrated += 1
                        smallest_change = minf(smallest_change, change)
                    clips += 1
                    samples += trial.intervals + 1
                    points += trial.reference.size()
                    peak = maxf(peak, trial.peak)
                    squared += trial.sum_squared
    print("AF_PLAYBACK_MIDPOINTS_OK clips=%d " % clips + mids.report())
    print("AF_PLAYBACK_ANATOMY_OK clips=%d min_peak_delta_m=%.9f" % [calibrated, smallest_change])
    var summary := "AF_PLAYBACK_MATRIX_OK clips=%d samples=%d point_samples=%d" % [
        clips, samples, points]
    print(summary + " max_m=%.9f rms_m=%.9f" % [peak, sqrt(squared / points)])
    get_tree().quit()
