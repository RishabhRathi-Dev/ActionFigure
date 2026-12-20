extends RefCounted

const Clip = preload("res://baked_clip.gd")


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


static func _guards(path: String) -> bool:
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
    view._process(200)
    if view.playing or view.position_s != view.clip.times[-1]:
        return false
    view.key(KEY_LEFT)
    if view.position_s != view.clip.times[-2]:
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
