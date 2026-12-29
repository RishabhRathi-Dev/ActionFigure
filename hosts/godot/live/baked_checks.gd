extends RefCounted

const Clip = preload("res://baked_clip.gd")
const Projects = preload("res://projects.gd")
const Profiles = preload("res://profiles.gd")
const Takes = preload("res://takes.gd")


# Use only the required body and support chains, rename their drivers and
# attach an extra keyed branch carrying the prop. Neither its name nor its
# insertion index exists on the stock rig.
static func custom_projects(s) -> bool:
    for id in range(12):
        var live: AFBody = s.test
        var history := live.get_history()
        var body := AFBody.new()
        if not body.load_motion(id, FileAccess.get_file_as_bytes("res://%d.afmotion" % id), true):
            return false
        var species := id >> 1
        var loaded := bool(id % 2)
        var data := Profiles.document(species, PackedStringArray(), PackedFloat64Array(), loaded)
        var bones := []
        var parents := body.get_parents()
        var radii := body.get_radii()
        var mapped := {-1: -1}
        var template := Projects.design_from(AFWalkCompiler.new().design_template(species))
        if template.is_empty():
            return false
        for source in range(17 if species < 2 else 23):
            if species < 2 and source >= 8 and source < 12:
                continue
            mapped[source] = bones.size()
            bones.append({"source": source, "parent": mapped[parents[source]], "name": "Bone %d" % source,
                          "mass": template.bones[source].mass, "radius": radii[source],
                          "scale": 1, "offset": [0, 0, 0]})
        var tip := bones.size()
        bones.append({"source": -1, "parent": 2, "name": "Mât", "mass": 0.5, "radius": 0.018,
                      "scale": 1, "offset": [0.15, 0, 0.18]})
        data.design = {"name": "Custom %d" % id, "grip": tip, "size": 1.05, "bones": bones}
        data.keys = [{"joint": tip, "step": 0, "degrees": [0, 0, 0]},
                     {"joint": tip, "step": 50, "degrees": [0, 8, 0]}]
        var text := JSON.stringify(data, "", false, true)
        if not Profiles.decode(text, species).is_empty() or not s.preview_design(text):
            return false
        var view = s.baked_view
        if not view or not view.clip.custom or view.clip.loaded != loaded or view.clip.species != species:
            return false
        view.seek(view.clip.times[60])
        if view.clip.labels[-1] != "Mât" or view.stage.labels != view.clip.labels or view.clip.times.size() != 121:
            return false
        if view.stage.pads.size() != (2 if species < 2 else 4) or view.points.size() != tip + 1 + int(loaded):
            return false
        if absf(view.stage.radii[tip] - 0.018 * 1.05) > 1e-7 or view.clip.parents[tip] != 2:
            return false
        if loaded and view.clip.parents[-1] != tip:
            return false
        if not _video_roles(view.clip):
            return false
        view.close()
        bones[tip].parent = tip
        if s.import_project(Projects.decode(JSON.stringify(data))) or s.baked_view or s.test != live:
            return false
        if s.test.get_history() != history:
            return false
        if not _live_design(s, text, id, tip):
            push_error("Custom live rig failed for variant %d" % id)
            return false
    print("AF_CUSTOM_BAKES_OK variants=12 frames=1452")
    print("AF_CUSTOM_LIVE_OK variants=12 flights=24")
    s.movement = s.Movement.WALK
    return s.select_rig(1, {}, s.Drive.MUSCLES, false, true)


static func _live_design(s, text: String, id: int, tip: int) -> bool:
    var species := id >> 1
    var design := Projects.design_from(text)
    if not s.import_project(Projects.decode(text)) or s.baked_view or not s.baseline or s.variant != id:
        return false
    var edited: AFBody = s.test
    var ref: AFBody = s.baseline
    if ref == edited or edited.get_design_name() != design.name or ref.get_design_name() != design.name:
        return false
    if edited.get_labels()[-1] != "Mât" or edited.get_roles()[-1] != "" or edited.get_parents()[tip] != 2:
        return false
    if id % 2 and edited.get_parents()[-1] != tip:
        return false
    if s.trial_view.pads.size() != (2 if species < 2 else 4) or s.trial_view.labels != edited.get_labels():
        return false
    if s.reference_view.labels != ref.get_labels() or not s.replay(edited.get_steps()):
        return false
    s.refresh()
    s.compare()
    s.compare()
    if not s.reference_view.visible or s.current != s.baseline.get_steps():
        return false
    # A long branch can extend far outside the movement template. Preview
    # such a pose and ensure both views retain a common projection.
    s.pose_preview = edited.get_positions()
    s.pose_preview[tip] += Vector3(0, 4.5, 0)
    s.fit_camera()
    s.refresh()
    var camera: Camera3D = s.trial_view.camera
    var bounds := Rect2(Vector2.ZERO, Vector2(s.trial_view.viewport.size))
    if camera.transform != s.reference_view.camera.transform or camera.size != s.reference_view.camera.size:
        return false
    for points in [s.pose_preview, ref.get_positions()]:
        for point in points:
            if not bounds.has_point(camera.unproject_position(point)):
                return false
    s.pose_preview.clear()
    s.toggle_walk_editor()
    var pane = s.walk_editor
    pane.choose_joint(tip)
    pane.boxes[1].value = 0.25
    if s.pose_preview.size() != tip + 1 + id % 2:
        return false
    pane.apply.pressed.emit()
    s.toggle_walk_editor()
    if s.test.get_walk_recipe()[11] != 0.25:
        return false
    s.toggle_prop()
    if s.variant != (id ^ 1) or s.test.get_design_name() != design.name:
        return false
    s.toggle_prop()
    if s.variant != id or not s.replay(0):
        return false
    s.load_anatomy()
    if s.names.is_empty() or s.test.get_labels() != edited.get_labels():
        return false
    var profile := Profiles.encode(species, s.names, s.values, bool(id % 2), design)
    var other := design.duplicate(true)
    other.bones[tip].parent = 1
    if Profiles.decode(profile, species, design).is_empty() or not Profiles.decode(profile, species, other).is_empty():
        return false
    var saved := Projects.encode(s.test, s.names, {}, false, false, s.design_text)
    if Projects.design_from(saved) != design or not s.import_project(Projects.decode(saved)) or s.baked_view:
        return false
    if s.project_travel[s.rig_slot()] or s.names.is_empty() or s.test.get_walk_recipe()[11] != 0.25:
        return false
    s.change_drive(s.Drive.MUSCLES)
    if s.drive != s.Drive.MUSCLES or s.monitor.joints[tip] != "Mât" or not s.replay(3):
        return false
    s.apply_condition(tip, 0, 0.9, 2)
    if s.test.get_condition()[0] != tip or s.baseline.get_condition()[0] != 0:
        return false
    var events := {1: Vector3(0.0, 0.0, 0.01)}
    s.impulses = events
    if not s.replay(10) or not _take_round_trip(s, id):
        return false
    for movement in [s.Movement.JUMP, s.Movement.LEAP]:
        s.change_motion(movement)
        if s.movement != movement or s.test.get_design_name() != design.name or not s.baseline:
            return false
        if not s.replay(s.test.get_steps()) or not _take_round_trip(s, id):
            return false
        s.refresh()
    # A second portable project can describe the same skeleton but a
    # different action. Its document bytes are not a rig identifier.
    var flight := Projects.encode(s.test, s.names, {}, false, false, s.design_text)
    if flight.is_empty() or flight == saved or not s.import_project(Projects.decode(flight)) or s.baked_view:
        return false
    s.change_motion(s.Movement.WALK)
    var walk: PackedFloat64Array = s.test.get_walk_recipe()
    if s.movement != s.Movement.WALK or walk.size() < 12 or walk[11] != 0.25:
        return false
    s.pick(species)
    return (s.design_text.is_empty() and s.test.get_design_name().is_empty()
        and s.test.get_walk_recipe().is_empty() and s.test.get_condition()[0] == 0
        and s.test.get_labels()[-1] != "Mât" and s.names == s.presets)


static func _take_round_trip(s, id: int) -> bool:
    var body: AFBody = s.test
    var text: String = s.encode_take()
    var record := Takes.decode(text)
    if record.is_empty() or record.id != body.get_motion_id() or record.tick != s.current or record.travel:
        return false
    # Restoring a flight on this same rig must preserve its keyed walk.
    if not s.select_rig(id, record) or s.test.get_history() != body.get_history():
        return false
    if s.project_travel[s.rig_slot()] or s.project_menu.get_popup().is_item_checked(s.ProjectItem.TRAVEL):
        return false
    # A menu change after opening a design overrides the original project's preference.
    s.project_action(s.ProjectItem.TRAVEL)
    var switched := Takes.decode(s.encode_take())
    s.project_action(s.ProjectItem.TRAVEL)
    if switched.is_empty() or not switched.travel:
        return false
    var invalid: Dictionary = JSON.parse_string(text)
    invalid.travel = 0
    if not Takes.decode(JSON.stringify(invalid, "", false, true)).is_empty():
        return false
    invalid.travel = false
    invalid.design_text = invalid.design_text.replace("Mât", "Tip")
    return Takes.decode(JSON.stringify(invalid, "", false, true)).is_empty()


# Export into a unique local test file. Both root motion choices must
# leave the playhead and live simulation untouched, even on failure.
static func _exports(s, root: String, path: String) -> bool:
    var projects := preload("res://projects.gd")
    var peak := 0.0
    var count := 0
    var frames := 0
    for id in range(12):
        var name: String = Clip.RIGS[id >> 1].to_lower()
        var suffix := "-prop" if id % 2 else ""
        var key_path := "KeyedWalks/" + name + suffix
        var base := Clip.new()
        if not base.read(root.path_join(key_path + ".glb")):
            return false
        for item in [key_path, "Walks/" + name + suffix, "Projects/" + name + "-jump" + suffix,
                     "Projects/" + name + "-leap" + suffix]:
            if not s.import_project(projects.read(root.path_join(item + ".af.json"))) or not s.replay(7):
                return false
            var body: AFBody = s.test
            var history := body.get_history()
            var travelling := Clip.new()
            if not s.project_travel[id >> 1]:
                s.project_action(s.ProjectItem.TRAVEL)
            s.document = s.Document.BAKED
            s.dialog.file_mode = FileDialog.FILE_MODE_SAVE_FILE
            s.file_chosen(path)
            if not travelling.read(path) or travelling.species != id >> 1 or travelling.loaded != bool(id % 2):
                return false
            if travelling.times.size() != 1 + 120 * s.cycles:
                return false
            count += 1
            frames += travelling.times.size()
            if item == key_path:
                s.project_action(s.ProjectItem.TRAVEL)
                var fixed := Clip.new()
                if not s.export_bake(path) or not fixed.read(path):
                    return false
                if fixed.times != base.times or travelling.times != base.times:
                    return false
                for i in range(base.times.size()):
                    var time := base.times[i]
                    var source := base.sample(time)
                    var a := travelling.sample(time)
                    var b := fixed.sample(time)
                    var offset := Vector3(body.get_travel() * i / 120.0, 0, 0)
                    if a.size() != source.size() or b.size() != source.size():
                        return false
                    for j in range(a.size()):
                        peak = maxf(peak, a[j].distance_to(source[j]))
                        peak = maxf(peak, a[j].distance_to(b[j] + offset))
                count += 1
                frames += fixed.times.size()
                s.project_action(s.ProjectItem.TRAVEL)
            if s.current != 7 or s.test != body or history != body.get_history():
                return false
            var digest := FileAccess.get_sha256(path)
            if digest.is_empty() or AFWalkCompiler.new().bake_project("{}", ProjectSettings.globalize_path(path)):
                return false
            s.impulses[8] = Vector3(0, 0, 0.1)
            if s.export_bake(path):
                return false
            s.impulses.clear()
            if s.export_bake(path + ".json") or FileAccess.get_sha256(path) != digest:
                return false
            if DirAccess.remove_absolute(ProjectSettings.globalize_path(path)) != OK:
                return false
    if peak > 0.00001 or count != 60:
        push_error("Exported GLB drift %.9f" % peak)
        return false
    print("AF_GLB_EXPORT_OK variants=12 clips=%d frames=%d max_error_m=%.9f" % [count, frames, peak])
    return true


static func exports(s, root: String) -> bool:
    var path := "user://bake-%d-%d-Δ.glb" % [OS.get_process_id(), Time.get_ticks_usec()]
    if FileAccess.file_exists(path):
        return false
    var ok := _exports(s, root, path)
    if FileAccess.file_exists(path):
        DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
    s.profiles.clear()
    s.project_travel.clear()
    s.walk_recipes.clear()
    s.dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
    s.movement = s.Movement.WALK
    return ok and s.select_rig(1, {}, s.Drive.MUSCLES)


static func _late_capture() -> bool:
    var clip := Clip.new()
    clip.capture = true
    clip.parents = PackedInt32Array([-1, 0])
    clip.times = PackedFloat32Array([0, 86399.984375, 86400])
    clip.offsets.append(PackedFloat32Array([0,0,0, 0,0,0, 1,0,0]))
    clip.offsets.append(PackedFloat32Array([0,1,0, 0,1,0, -1,0,0]))
    clip.rotations.append(PackedFloat32Array([0,0,0,1, 0,0,0,1, 0,0,0,1]))
    clip.rotations.append(PackedFloat32Array([0,0,0,1, 0,0,0,1, 0,0,sqrt(0.5),sqrt(0.5)]))
    for fraction in [0.125, 0.5, 0.875, 1.0]:
        var t := lerpf(clip.times[1], clip.times[2], fraction)
        var pose := clip.sample(t)
        var axis := Vector3.UP.rotated(Vector3.BACK, PI * 0.5 * fraction)
        if pose.size() != 2 or pose[0].distance_to(Vector3.RIGHT * fraction) > 0.000001:
            return false
        if (pose[1] - pose[0]).distance_to(axis) > 0.000001 or clip.key_index(t) != 2:
            return false
    return clip.key_index(86400, false) == 3 and clip.sample(86401) == clip.sample(86400)


# Reuse the decoded custom and stock hierarchies. The reduced bipeds omit
# the first arm and all source joints have artist-selected names.
static func _video_roles(source: Clip) -> bool:
    var probe := Clip.new()
    probe.species = source.species
    probe.custom = source.custom
    probe.loaded = source.loaded
    probe.roles = source.roles
    probe.labels = source.labels.duplicate()
    probe.parents = source.parents
    if probe.custom:
        # A misleading label on a free grip must not add a support.
        probe.labels[-1] = "Extra paw"
    probe.title = "Test · Video motion"
    if not probe._bind_video() or not probe._video_pads.is_empty():
        return false
    probe.capture = true
    probe.title = "Test · Tracked poses"
    if not probe._bind_video() or not probe._video_pads.is_empty():
        return false
    probe.title = "Test · Video motion"
    if not probe._bind_video():
        return false
    if source.species < 2:
        return probe._video_pads == PackedInt32Array([6, 11 if probe.custom else 15])
    return probe._video_pads == PackedInt32Array([6, 11, 16, 21])


static func _video_clearance() -> bool:
    # The pad is clear, but the toe dipped below the floor during a turn.
    var p := PackedVector3Array([Vector3(0, 0.9, 0), Vector3(0.15, 0.49, 0),
        Vector3(0, 0.09, 0), Vector3(0, 0.01, 0), Vector3(0, -0.02, 0.18)])
    var old := p.duplicate()
    Clip._lift_sole(p, 3)
    if p[0] != old[0] or p[1].x < 0 or absf(p[4].y) > 0.000001:
        return false
    for j in range(1, p.size()):
        if absf(p[j].distance_to(p[j - 1]) - old[j].distance_to(old[j - 1])) > 0.000001:
            return false
        if j >= 2 and (p[j].x != old[j].x or p[j].z != old[j].z):
            return false
    var clear := p.duplicate()
    Clip._lift_sole(p, 3)
    if p != clear:
        return false
    # A prop is stored at the midpoint. Both end keys clear the
    # floor, but the interpolated tip cuts through it.
    var clip := Clip.new()
    clip.loaded = true
    clip.prop_length = 1
    clip.parents = PackedInt32Array([-1, 0, 1])
    clip.offsets.append(PackedFloat32Array([0,0.7,0, 0,0.7,0]))
    clip.offsets.append(PackedFloat32Array([0,0.25,0, 0,0.25,0]))
    clip.offsets.append(PackedFloat32Array([0,0,0, 0,0,0]))
    clip.rotations.append(PackedFloat32Array([0,0,0,1, 0,0,0,1]))
    clip.rotations.append(PackedFloat32Array([0,0,0,1, 0,0,0,1]))
    var a := Quaternion(Vector3.BACK, PI - 0.4)
    clip.rotations.append(PackedFloat32Array())
    for angle in [0.6, 0.4]:
        # The symmetric pair points vertically down at the midpoint.
        var b := Quaternion(Vector3.BACK, PI + angle)
        clip.rotations[-1] = PackedFloat32Array([a.x,a.y,a.z,a.w, b.x,b.y,b.z,b.w])
        var middle := clip._compose(0, 1, 0.5)
        if middle[-1].y * 2 >= middle[1].y:
            return false
        clip._clear_prop(middle, 0, 1)
        if absf(middle[1].distance_to(middle[-1]) - 0.5) > 0.000001 or absf(2 * middle[-1].y - middle[1].y) > 0.000001:
            return false
    clip.offsets[0][1] = 0.35
    var pose := clip._compose(0, 1, 0.5)
    var low := pose.duplicate()
    clip._clear_prop(pose, 0, 1)
    return pose == low


static func _guards(path: String) -> bool:
    if not _late_capture() or not _video_clearance():
        return false
    var source := FileAccess.get_file_as_bytes(path)
    if source.size() < 28 or Clip.new().decode(source.slice(0, -1)):
        return false
    var start := 28 + source.decode_u32(12)
    var doc: Dictionary = JSON.parse_string(source.slice(20, start - 8).get_string_from_utf8())
    for index in [0, 4, 8, 12, 16, start - 8, start - 4, start, start + 4, start + int(doc.bufferViews[1].byteOffset)]:
        var corrupt := source.duplicate()
        corrupt.encode_u32(index, 0x7fc00000)
        if Clip.new().decode(corrupt):
            return false
    var duplicate_time := source.duplicate()
    duplicate_time.encode_float(start + 4, 0)
    if Clip.new().decode(duplicate_time):
        return false
    var disconnected := source.duplicate()
    var link := start + int(doc.bufferViews[3].byteOffset)
    disconnected.encode_float(link, 2.0)
    if Clip.new().decode(disconnected):
        return false
    var backwards := source.duplicate()
    for j in range(3):
        backwards.encode_float(link + 4 * j, -source.decode_float(link + 4 * j))
    if Clip.new().decode(backwards):
        return false
    var degenerate := source.duplicate()
    for j in range(4):
        degenerate.encode_float(start + int(doc.bufferViews[2].byteOffset) + 4 * j, 0.0)
    return not Clip.new().decode(degenerate)


static func _controls(studio, path: String) -> bool:
    var tick: int = studio.current
    var history: PackedFloat64Array = studio.test.get_history()
    if studio.open_bake(path + ".missing") or not studio.open_bake(path):
        return false
    var view = studio.baked_view
    if not view.playing or studio.playing:
        return false
    view.key(KEY_RIGHT)
    if view.playing or view.position_s != view.clip.times[1]:
        return false
    view.key(KEY_END)
    view.key(KEY_SPACE)
    if not view.playing or view.position_s != 0:
        return false
    view._process(view.clip.times[-1] + 1)
    if view.playing or view.position_s != view.clip.times[-1]:
        return false
    # A capture can end on a different pose from its first frame. Hold
    # the final sample through further ticks and restart only on replay.
    view._process(1)
    view.key(KEY_RIGHT)
    if view.playing or view.points != view.clip.sample(view.clip.times[-1]) or view.play.text != "Replay":
        return false
    view.play.pressed.emit()
    if not view.playing or view.position_s != 0 or view.points != view.clip.sample(0):
        return false
    view.key(KEY_END)
    view.key(KEY_LEFT)
    if view.position_s != view.clip.times[-2]:
        return false
    # The last two samples may be much closer than the average interval.
    # Check actual playback as well as stepping on that irregular clock.
    var middle: float = (view.clip.times[-1] + view.clip.times[-2]) * 0.5
    view.key(KEY_SPACE)
    view._process(middle - view.position_s)
    if not view.playing or view.position_s != middle or view.points != view.clip.sample(middle):
        return false
    view._process(view.clip.times[-1] - middle)
    if view.playing or view.points != view.clip.sample(view.clip.times[-1]):
        return false
    view.scrub.value = 0
    if view.position_s != 0:
        return false
    # Drift beyond the default crop, as in a long zero-g kicked walk.
    for i in range(view.points.size()):
        view.points[i] += Vector3(0, 3, 6)
    view.fit_camera()
    var bounds := Rect2(Vector2.ZERO, Vector2(view.stage.viewport.size))
    for i in range(view.points.size()):
        var p: Vector3 = view.points[i]
        if view.clip.loaded and i == view.points.size() - 1:
            p = p * 2 - view.points[view.clip.parents[i]]
        if not bounds.has_point(view.stage.camera.unproject_position(p)):
            return false
    view.key(KEY_ESCAPE)
    return not studio.baked_view and studio.current == tick and studio.test.get_history() == history


static func _keyed_walks(root: String) -> bool:
    var count := 0
    for rig in range(6):
        for loaded in [false, true]:
            var name: String = Clip.RIGS[rig].to_lower() + ("-prop" if loaded else "")
            var clip := Clip.new()
            if not clip.read(root.path_join("KeyedWalks/" + name + ".glb")):
                return false
            if clip.species != rig or clip.loaded != loaded or clip.times.size() != 121:
                return false
            if not _video_roles(clip):
                return false
            var start := clip.sample(0)
            var pose := clip.sample(clip.times[88])
            var direction := (pose[7] - pose[6]).normalized()
            var pitch := rad_to_deg(asin(clampf(direction.y, -1, 1)))
            if absf(start[7].y - start[6].y) > 0.00001 or absf(pitch - 10) > 2:
                push_error("%s baked toe pitch %.4f" % [name, pitch])
                return false
            count += 1
    print("AF_BAKED_KEYS_OK variants=%d" % count)
    return true


static func verify(studio, root: String, references: String) -> bool:
    if not _keyed_walks(root):
        return false
    var frames := 0
    var points := 0
    var clips := 0
    var counts := {}
    var peak := 0.0
    for folder in ["PhysicsExamples", "Walks"]:
        var dir := root.path_join(folder)
        for file in DirAccess.get_files_at(dir):
            if file.get_extension() != "glb":
                continue
            var path := dir.path_join(file)
            var clip := Clip.new()
            if not clip.read(path) or clip.times.size() != (601 if folder == "Walks" else 121):
                push_error("Failed to open " + path)
                return false
            var variant := clip.species * 2 + int(clip.loaded)
            if not counts.has(variant) and not _controls(studio, path):
                return false
            if clips == 0 and not _guards(path):
                return false
            counts[variant] = counts.get(variant, 0) + 1
            var oracle: FileAccess
            if not references.is_empty():
                var stem := file.get_basename()
                if folder == "Walks":
                    stem = stem.get_slice("-", 0) + "-strides" + ("-prop" if clip.loaded else "")
                oracle = FileAccess.open(references.path_join(stem + ".afsample"), FileAccess.READ)
                if not oracle:
                    return false
                oracle.get_csv_line()
            for frame in range(clip.times.size()):
                var sample := clip.sample(clip.times[frame])
                if sample.size() != clip.parents.size():
                    return false
                for i in range(sample.size()):
                    if not sample[i].is_finite():
                        return false
                    if oracle:
                        var row := oracle.get_csv_line()
                        if row.size() < 7 or row[0] != str(frame) or absf(row[1].to_float() - clip.times[frame]) > 0.000001:
                            return false
                        var position := Vector3(row[4].to_float(), row[6].to_float(), -row[5].to_float())
                        peak = maxf(peak, position.distance_to(sample[i]))
                        if peak > 0.00001:
                            push_error("%s frame %d point %d error %.9f" % [file, frame, i, peak])
                            return false
                points += sample.size()
                frames += 1
            clips += 1
    if counts.size() != 12 or clips != 156 or frames != 24636 or points != 907426:
        return false
    for count in counts.values():
        if count != 13:
            return false
    print("AF_BAKED_OK clips=%d frames=%d points=%d reference=%s max_error_m=%.9f" % [
        clips, frames, points, str(not references.is_empty()), peak])
    return true
