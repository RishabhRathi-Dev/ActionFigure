extends RefCounted

const Projects = preload("res://projects.gd")
const Takes = preload("res://takes.gd")


static func _air_edit(s, pane, id: int) -> bool:
    var start: AFBody = s.test
    var duration := start.get_action_steps() * start.get_dt()
    var travel := start.get_travel()
    var kick := -0.002 if id % 2 else 0.002
    var recipe := PackedFloat64Array([1, 0.995, 1.02, 0.95, 9.81, 0.81, 1.02, 0.999])
    if not pane.visible or not pane.timing or s.playing or s.cycles != 1:
        return false
    for i in [1, 2, 3, 5, 6, 7]:
        pane.boxes[3 + i].value = recipe[i]
    pane.kick_control.value = kick
    if not pane.changed or s.test != start:
        return false
    pane.submit()
    if pane.pending or pane.changed or s.test == start or s.test.get_motion_recipe() != recipe:
        return false
    if not s.test.get_walk_recipe().is_empty() or s.test.get_project_kick() != kick:
        return false
    # Vertical flight time scales with the square root of apex height.
    # A leap changes its horizontal range independently of this clock.
    var n: int = s.test.get_action_steps()
    if n % 120 or absf(n * s.test.get_dt() - duration * sqrt(recipe[2])) > 1e-10:
        return false
    if absf(s.test.get_travel() - travel * recipe[1]) > 1e-10:
        return false
    var project := Projects.decode(Projects.encode(s.test, s.names, {}, false))
    if project.get("recipe") != recipe or project.get("kick") != kick or not s.import_project(project):
        return false
    # No walk keys on an airborne action. A bad edit must be transactional
    # even after the scheduled push has affected the airborne take.
    if not s.replay(n / 4) or s.test.get_measurements()[13] == 0:
        return false
    var live: AFBody = s.test
    var history := live.get_history()
    var bad := recipe.duplicate()
    bad.append_array(PackedFloat64Array([1, 40, 0, 0.5, 0]))
    pane.submitted.emit(bad, -1, kick)
    if s.test != live or s.current != n / 4 or live.get_history() != history:
        return false
    pane.restore()
    return true


static func _air_replay(s, pane, id: int) -> bool:
    var loaded := bool(id % 2)
    var body: AFBody = s.test
    var n := body.get_action_steps()
    if loaded:
        s.toggle_drop()
    if s.drop_at_apex != loaded or not s.replay(n / 2):
        return false
    var sample: PackedFloat64Array = s.test.get_measurements()
    if sample[1] != 0 or sample[2] != 0 or sample[10] != 0 or sample[13] != 0:
        return false
    var packet: PackedFloat64Array = s.released.duplicate()
    if packet.size() != (8 if loaded else 0) or not s.replay(body.get_steps()):
        return false
    if s.current <= n or s.test.get_measurements()[1] <= 0:
        return false
    var state: PackedFloat64Array = s.test.get_history()
    var text := Takes.encode(body.get_motion_id(), s.current, s.test, s.names, s.impulses, loaded)
    var saved := Takes.decode(text)
    if saved.is_empty() or not s.select_rig(id, saved):
        return false
    if s.test.get_history() != state or s.released != packet or s.drop_at_apex != loaded:
        return false
    # Flight impulses follow normalized phase. Hold impulses stay at
    # their time since touchdown. Recreate the release on the new grid.
    var push := Vector3(0, 0, body.get_mass() * 0.0001)
    s.impulses = {n / 4: push, n + 10: -push}
    if not s.replay(n + 20):
        return false
    pane.boxes[5].value = 1.01
    pane.submit()
    var m: int = s.test.get_action_steps()
    var ratio: float = body.get_dt() / s.test.get_dt()
    if pane.changed or s.current != m + roundi(20 * ratio):
        return false
    if s.impulses != {m / 4: push, m + roundi(10 * ratio): -push}:
        return false
    if s.released.size() != packet.size() or not s.replay(s.test.get_steps()):
        return false
    s.clear_push()
    if not s.replay(0):
        return false
    if loaded:
        s.toggle_drop()
    pane.reset_settings()
    pane.submit()
    return not pane.pending and not pane.changed and s.test.get_motion_recipe().is_empty() and s.test.get_project_kick() == 0


static func _low_turn(s, pane) -> bool:
    var original: AFBody = s.test
    var duration := original.get_action_steps() * original.get_dt()
    pane.boxes[4].value = 1.2
    pane.boxes[5].value = 0.5
    pane.submit()
    var body: AFBody = s.test
    if pane.pending or pane.changed or body == original:
        return false
    var n := body.get_action_steps()
    # Actual distance is traction-limited. The requested stride and
    # lift must still survive a round trip through the live reader.
    var recipe := body.get_motion_recipe()
    if recipe.size() < 3 or recipe[1] != 1.2 or recipe[2] != 0.5:
        return false
    if absf(body.get_travel() - 0.5 * original.get_travel()) > 1e-10 or n * body.get_dt() <= duration:
        return false
    var origin := body.get_history()[1]
    if not s.replay(n / 2) or s.test.get_measurements()[0] != 0:
        return false
    if not s.replay(n) or s.test.get_measurements()[0] <= 0:
        return false
    if absf(s.test.get_history()[1] - origin - body.get_travel()) > 0.03 or not s.replay(0):
        return false
    pane.reset_settings()
    pane.submit()
    return not pane.pending and not pane.changed and s.test.get_motion_recipe().is_empty()


static func verify(s) -> bool:
    var pane = s.walk_editor
    var ticks := 0
    s.profiles.clear()
    s.air_settings.clear()
    s.capacity = 1.0
    for motion in [s.Movement.JUMP, s.Movement.LEAP]:
        s.change_motion(motion)
        for id in range(12):
            if s.movement != motion or not s.select_rig(id, {}, s.Drive.MUSCLES):
                return false
            s.walk_button.pressed.emit()
            if not _air_edit(s, pane, id):
                push_error("Air edit failed on motion %d, rig %d, tick %d, %s" %
                           [motion, id, s.current, pane.status.text])
                return false
            ticks += s.test.get_steps()
            if not _air_replay(s, pane, id):
                push_error("Air replay failed on motion %d, rig %d, tick %d, %s" %
                           [motion, id, s.current, pane.status.text])
                return false
            if motion == s.Movement.LEAP and not _low_turn(s, pane):
                push_error("Low turn failed on rig %d, tick %d, %s" % [id, s.current, pane.status.text])
                return false
            pane.finish()
    s.air_settings.clear()
    s.profiles.clear()
    s.project_travel.clear()
    s.change_motion(s.Movement.WALK)
    s.playing = false
    if not s.select_rig(1, {}, s.Drive.MUSCLES):
        return false
    print("AF_AIR_EDITOR_OK variants=24 releases=12 ticks=%d" % ticks)
    return true
