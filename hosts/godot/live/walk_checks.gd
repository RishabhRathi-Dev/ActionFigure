extends RefCounted

const Walks = preload("res://walks.gd")
const Projects = preload("res://projects.gd")
const Takes = preload("res://takes.gd")
const Trace = preload("res://trace.gd")
const Clip = preload("res://baked_clip.gd")


static func _guards(s) -> bool:
    var bytes: PackedByteArray = s.test.get_motion_bytes()
    var id: int = s.test.get_motion_id()
    var before: PackedFloat64Array = s.test.get_history()
    var copy := s.test as AFBody
    var recipe: PackedFloat64Array = copy.get_walk_recipe()
    # Deliberately damage an exported copy, never the accepted target store.
    for byte in [0, 4, 8, 12, 16, 24, 32, 40, 48, 112, bytes.size() - 32]:
        var corrupt := bytes.duplicate()
        corrupt.encode_u64(byte, -1)
        if copy.load_motion(id, corrupt, false, true):
            return false
    var invalid := recipe.duplicate()
    invalid[0] = NAN
    if not AFWalkCompiler.new().compile_walk(id, invalid).is_empty():
        return false
    if copy.load_motion(id, bytes.slice(0, -1), false, true):
        return false
    bytes[0] = 0
    recipe[0] = 0
    if copy.get_motion_bytes()[0] == 0 or copy.get_walk_recipe()[0] == 0:
        return false
    var text := Projects.encode(copy, s.names, {}, false)
    var source: Dictionary = JSON.parse_string(text)
    source.keys = [{"joint": 4, "step": 0, "degrees": [0, 1, 0]}]
    if s.import_project(Projects.decode(JSON.stringify(source))):
        return false
    return s.test == copy and s.test.get_history() == before


static func _record(s) -> bool:
    var id: int = s.test.get_motion_id()
    var first: PackedFloat64Array = s.test.get_history()
    var recipe: PackedFloat64Array = s.test.get_walk_recipe()
    var step: int = s.test.get_action_steps() >> 2
    var end: int = s.test.get_steps()
    s.impulses[step] = Vector3(0, 0, s.test.get_mass() * 0.005)
    if not s.replay(end) or s.test.get_history() == first:
        return false
    var kicked: PackedFloat64Array = s.test.get_history()
    var peak: PackedFloat64Array = s.test.get_floor_peak()
    var text := Takes.encode(id, end, s.test, s.names, s.impulses, false)
    var record := Takes.decode(text)
    if record.is_empty() or not s.select_rig(id % 12, record):
        return false
    if s.current != end or s.test.get_history() != kicked or s.test.get_walk_recipe() != recipe:
        return false
    var bad: Dictionary = JSON.parse_string(text)
    bad.motion_sha256 = "0".repeat(64)
    if not Takes.decode(JSON.stringify(bad, "", true, true)).is_empty():
        return false
    if s.test.get_floor_peak() != peak or not s.replay(0):
        return false
    if s.test.get_floor_peak() != PackedFloat64Array([0, 0, 0]):
        return false
    if not s.replay(step - 1) or not s.replay(end) or s.test.get_history() != kicked:
        return false
    var trace := Trace.generate(s.test, 7, s.impulses, false)
    return trace.count("\n") == end + 1 and s.test.get_history() == kicked and s.test.get_floor_peak() == peak


static func _switches(s) -> bool:
    var id: int = s.variant
    var recipe: PackedFloat64Array = s.test.get_walk_recipe()
    s.change_cycles(1)
    if s.cycles != 2 or not s.replay(s.test.get_steps()) or s.test.get_walk_recipe() != recipe:
        return false
    if id == 1:
        if not s.replay(0):
            return false
        var interval: float = s.test.get_dt()
        var total: int = s.test.get_steps()
        for update in range(1, 2001):
            s.simulate_time(0.004)
            var ticks := floori((update * 0.004 + 1e-10) / interval)
            var wanted := 0 if ticks == 0 else (ticks - 1) % total + 1
            if s.current != wanted or absf(update * 0.004 - ticks * interval - s.remaining) > 1e-9:
                return false
    s.change_cycles(0)
    for mode in [s.Drive.MOTORS, s.Drive.GUIDED, s.Drive.MUSCLES]:
        s.change_drive(mode)
        if s.drive != mode or s.test.get_walk_recipe() != recipe or not s.replay(s.test.get_steps()):
            return false
    s.toggle_prop()
    if s.variant != (id ^ 1) or s.test.get_walk_recipe() != recipe:
        return false
    s.toggle_prop()
    s.change_motion(s.Movement.JUMP)
    if s.movement != s.Movement.JUMP or not s.test.get_walk_recipe().is_empty():
        return false
    s.change_motion(s.Movement.WALK)
    s.playing = false
    return s.variant == id and s.test.get_walk_recipe() == recipe


# The default body can fail on the edited clock. Verify both directions
# of resampling without changing the recorded take or the live integrator.
static func _slow_compare(s, loaded: bool) -> bool:
    # Keep the original binary64 profile. Recalibrating the anatomy changes
    # the old contact sequence even with the same visible parameters.
    var slow := Projects.read("res://crocodile-fish.af.json")
    if slow.has("error") or slow.id != 17:
        return false
    if not loaded:
        slow.id -= 1
        slow.kick = -slow.kick
    if not s.import_project(slow) or not s.baseline:
        return false
    # Both edited walks should now finish on the first grid. Exercise
    # the older recorded fish grid and both clock ratios independently
    # of whether the current solver needs a retry.
    if s.test.get_steps() != 2880 or s.baseline.get_steps() != 2880:
        return false
    if loaded:
        slow.refinement = 4
        if not s.import_project(slow) or not s.baseline:
            return false
    var n: int = s.test.get_steps()
    var original: AFBody = s.baseline
    s.baseline = Walks.alternate_reference(s.test, slow.recipe, true, 3)
    if not s.baseline:
        return false
    s.layout_stage()
    var m: int = s.baseline.get_steps()
    if n != (14400 if loaded else 2880) or m != (2880 if loaded else 4320) or s.baseline.get_project_kick() != 0:
        return false
    if not s.comparison:
        s.compare()
    s.refresh()
    if not s.reference_view.visible or s.compare_button.disabled or not s.ref_tag.text.contains("Hz"):
        return false
    var edited: AFBody = s.test.fork_start(1.0)
    if not edited or not s.baseline.sample_walk(-1, n).is_empty() or not s.baseline.sample_walk(1, n).is_empty():
        return false
    for t in range(1, n + 1):
        if t <= 5:
            # A frame can span zero, one, or multiple reference steps.
            var before: PackedFloat64Array = s.baseline.get_history()
            var invalid := {}
            invalid[t] = Vector3(INF, 0, 0)
            if s.step_pair(s.baseline, s.test, t, invalid, false, s.released).is_empty():
                return false
            if s.baseline.get_history() != before or s.test.get_tick() != t - 1:
                return false
        if not s.advance() or not edited.advance(t, Vector3.ZERO) or not original.advance(t, Vector3.ZERO):
            return false
        if not s.test.is_standing() or not original.is_standing() or not s.baseline.is_standing():
            return false
        if s.baseline.get_tick() != ceili(float(t * m) / n):
            return false
        if t <= 5 or t % (n / 12) == 0:
            if s.test.get_history() != edited.get_history():
                return false
            var points: PackedVector3Array = s.baseline.sample_walk(t, n)
            if points.is_empty() or (t * m % n == 0 and points != s.baseline.get_positions()):
                return false
            s.refresh()
            if s.reference_view.nodes[0].position != points[0]:
                return false
    var state: PackedFloat64Array = s.test.get_history()
    var reference: PackedFloat64Array = s.baseline.get_history()
    var saved := Takes.decode(Takes.encode(slow.id, n, s.test, s.names, {}, false))
    if saved.is_empty() or not s.replay(1) or not s.replay(n):
        return false
    if s.test.get_history() != state or s.baseline.get_history() != reference:
        return false
    if not s.select_rig(slow.id % 12, saved) or not s.baseline:
        return false
    if s.test.get_history() != state or s.baseline.get_history() != original.get_history():
        return false
    s.change_cycles(0)
    return s.cycles == 1


static func _compare_walks(s, root: String, custom: bool) -> bool:
    var peak := 0.0
    var frames := 0
    var ticks := 0
    var samples := 0
    for variant in range(12):
        var name: String = Clip.RIGS[variant >> 1].to_lower() + ("-prop" if variant % 2 else "")
        var stem := root.path_join(name)
        var clip := Clip.new()
        var data := Projects.read(stem + ".af.json")
        if not clip.read(stem + ".glb") or not s.import_project(data) or s.baked_view or s.variant != variant:
            push_error("Live project load failed for " + name)
            return false
        var body: AFBody = s.test
        var n := body.get_action_steps()
        if clip.custom != custom or clip.labels != body.get_labels() or clip.times.size() != 121:
            return false
        if n % 120 or body.get_walk_recipe() != data.recipe or body.get_tick() != 0:
            return false
        if absf(n * body.get_dt() - clip.times[-1]) > 0.000001:
            return false
        var encoded := Projects.encode(body, s.names, {}, false, data.travel, s.design_text)
        if encoded.is_empty() or Projects.decode(encoded).get("recipe") != data.recipe:
            return false
        if custom and Projects.design_from(encoded) != Projects.design_from(s.design_text):
            return false
        var expected_peak := PackedFloat64Array([0, 0, 0])
        for t in range(n + 1):
            if t and not s.advance():
                return false
            var force := body.get_measurements()[1]
            if force > expected_peak[0]:
                expected_peak = PackedFloat64Array([force, t, t * body.get_dt()])
            if body.get_floor_peak() != expected_peak:
                push_error("%s tick %d lost the floor peak" % [name, t])
                return false
            if t % (n / 120):
                continue
            var expected := clip.sample(clip.times[t * 120 / n])
            var points := body.get_positions()
            if points.size() != expected.size():
                return false
            # In-place GLBs omit planned travel. Keep simulated drift and
            # restore just the prescribed root displacement for comparison.
            var offset := Vector3.ZERO if data.travel else Vector3(body.get_travel() * t / n, 0, 0)
            for j in range(points.size()):
                peak = maxf(peak, points[j].distance_to(expected[j] + offset))
            samples += points.size()
            if peak > 0.00001 or body.get_measurements()[2] != 0 or body.get_drive()[7] != 0:
                push_error("%s tick %d live drift %.9f" % [name, t, peak])
                return false
            frames += 1
        ticks += n
        if custom:
            continue
        for check in [_guards, _record, _switches]:
            if not check.call(s):
                push_error("%s failed %s" % [name, check.get_method()])
                return false
    if custom:
        print("AF_CUSTOM_COMPARE_OK variants=12 frames=%d ticks=%d points=%d max_error_m=%.9f" % [
            frames, ticks, samples, peak])
    else:
        print("AF_LIVE_KEYS_OK variants=12 frames=%d ticks=%d max_error_m=%.9f" % [frames, ticks, peak])
    return frames == 1452


static func verify(s, root: String) -> bool:
    var custom := root.path_join("Custom")
    if DirAccess.dir_exists_absolute(custom) and not _compare_walks(s, custom, true):
        return false
    if not _compare_walks(s, root.path_join("KeyedWalks"), false):
        return false
    for loaded in [false, true]:
        if not _slow_compare(s, loaded):
            push_error("Slow crocodile comparison failed, loaded=%s" % loaded)
            return false
    print("AF_SLOW_COMPARE_OK variants=2")
    s.profiles.clear()
    s.walk_recipes.clear()
    s.walk_kicks.clear()
    s.project_travel.clear()
    return s.select_rig(1, {}, s.Drive.MUSCLES)
