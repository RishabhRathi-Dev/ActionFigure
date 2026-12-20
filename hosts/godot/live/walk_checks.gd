extends RefCounted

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
    if not s.replay(step - 1) or not s.replay(end) or s.test.get_history() != kicked:
        return false
    var trace := Trace.generate(s.test, 7, s.impulses, false)
    return trace.count("\n") == end + 1 and s.test.get_history() == kicked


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


static func verify(s, root: String) -> bool:
    var peak := 0.0
    var frames := 0
    var ticks := 0
    for variant in range(12):
        var name: String = Clip.RIGS[variant >> 1].to_lower() + ("-prop" if variant % 2 else "")
        var stem := root.path_join("KeyedWalks/" + name)
        var clip := Clip.new()
        var data := Projects.read(stem + ".af.json")
        if not clip.read(stem + ".glb") or not s.import_project(data) or s.variant != variant:
            push_error("Live project load failed for " + name)
            return false
        var body: AFBody = s.test
        var n := body.get_action_steps()
        if n % 120 or body.get_walk_recipe() != data.recipe or body.get_tick() != 0:
            return false
        if absf(n * body.get_dt() - clip.times[-1]) > 0.000001:
            return false
        var encoded := Projects.encode(body, s.names, {}, false)
        if encoded.is_empty() or Projects.decode(encoded).get("recipe") != data.recipe:
            return false
        for t in range(n + 1):
            if t and not s.advance():
                return false
            if t % (n / 120):
                continue
            var expected := clip.sample(clip.times[t * 120 / n])
            var points := body.get_positions()
            if points.size() != expected.size():
                return false
            for j in range(points.size()):
                peak = maxf(peak, points[j].distance_to(expected[j]))
            if peak > 0.00001 or body.get_measurements()[2] != 0 or body.get_drive()[7] != 0:
                push_error("%s tick %d live drift %.9f" % [name, t, peak])
                return false
            frames += 1
        ticks += n
        for check in [_guards, _record, _switches]:
            if not check.call(s):
                push_error("%s failed %s" % [name, check.get_method()])
                return false
    # On the slow crocodile's third stride the default comparison rig
    # fails before the edited one. Keep the accepted 2,880-tick clock.
    var slow := Projects.read(root.path_join("KeyedWalks/crocodile.af.json"))
    if slow.has("error"):
        return false
    slow.recipe[0] = 0.465
    slow.recipe[6] = 2
    slow.cycles = 3
    slow.kick = -0.005000000000000003
    if not s.import_project(slow) or s.test.get_steps() != 2880 or not s.replay(2880):
        return false
    s.refresh()
    if not s.baseline and (s.reference_view.visible or not s.compare_button.disabled):
        return false
    var state: PackedFloat64Array = s.test.get_history()
    var saved := Takes.decode(Takes.encode(slow.id, 2880, s.test, s.names, {}, false))
    if saved.is_empty() or not s.select_rig(4, saved) or s.test.get_history() != state:
        return false
    s.change_cycles(0)
    s.profiles.clear()
    s.walk_recipes.clear()
    s.walk_kicks.clear()
    s.project_travel.clear()
    if not s.select_rig(1, {}, s.Drive.MUSCLES):
        return false
    print("AF_LIVE_KEYS_OK variants=12 frames=%d ticks=%d max_error_m=%.9f" % [frames, ticks, peak])
    return frames == 1452
