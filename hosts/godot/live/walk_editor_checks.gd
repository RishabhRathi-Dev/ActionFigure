extends RefCounted

const Projects = preload("res://projects.gd")
const Takes = preload("res://takes.gd")


static func _keys(s, pane) -> bool:
    var body: AFBody = s.test
    var n := body.get_action_steps()
    var joint: int = pane.labels.find("Spine")
    if joint < 0:
        return false
    pane.choose_joint(joint)
    pane.stride.value = 40
    s._process(0)
    if s.current != roundi(n / 3.0) or pane.step != 40:
        return false
    var before := body.get_history()
    pane.boxes[1].value = 0.6
    s.refresh()
    if s.pose_preview.size() != body.get_positions().size() or body.get_history() != before:
        return false
    pane.revert.pressed.emit()
    if not s.pose_preview.is_empty() or pane.changed or pane.angles[1] != 0:
        return false
    pane.boxes[1].value = 0.5
    pane.apply.pressed.emit()
    if pane.pending or s.test == body or pane.selected_key.item_count != 2:
        return false
    pane.boxes[1].value = 0.6
    pane.apply.pressed.emit()
    if not is_equal_approx(pane.recipe[-2], 0.6) or pane.selected_key.item_count != 2:
        return false
    pane.choose_step(100)
    s._process(0)
    pane.boxes[1].value = -0.6
    pane.submit()
    if pane.selected_key.item_count != 3 or pane.remove.disabled:
        return false
    for mid in [10, 70]:
        pane.choose_step(mid)
        s._process(0)
        if not is_zero_approx(pane.angles[1]) or not pane.remove.disabled:
            return false
    pane.choose_key(2)
    s._process(0)
    pane.remove.pressed.emit()
    if pane.selected_key.item_count != 2 or pane.step != 100:
        return false
    if not pane.compiler.pose_walk(pane.id, pane.recipe, 120).is_empty():
        return false
    if not pane.compiler.angles(pane.id, pane.recipe, pane.labels.size(), 0).is_empty():
        return false
    var bad: PackedFloat64Array = pane.recipe.duplicate()
    bad[-1] = NAN
    body = s.test
    s.apply_walk(bad, 40, pane.kick)
    if s.test != body or pane.pending:
        return false
    pane.restore()
    return true


static func _retime(s, pane) -> bool:
    pane.timing_tab.pressed.emit()
    s.change_cycles(1)
    var n: int = s.test.get_action_steps()
    var target := n + n / 2
    var impulse := Vector3(0, 0, s.test.get_mass() * 0.002)
    s.impulses = {n / 4: impulse, n + 3 * n / 4: -impulse}
    if s.cycles != 2 or not s.replay(target):
        return false
    pane.boxes[3].get_line_edit().text = "0.465"
    pane.boxes[3].apply()
    if pane.draft[0] != 0.465:
        return false
    var fields := [0.95, 0.98, 1.02, 0.9, 9.8, 0.81, 1.01, 0.99]
    var exact := 0.9375412345123456
    for i in range(fields.size()):
        pane.boxes[3 + i].value = fields[i]
    pane.change_setting(exact, 0)
    pane.submit()
    if pane.pending or pane.changed or pane.recipe[0] != exact:
        return false
    for i in range(1, fields.size()):
        if not is_equal_approx(pane.recipe[i], fields[i]):
            return false
    var width: int = s.test.get_action_steps()
    if s.current != roundi(float(target) * width / n) or s.seconds_per_tick != s.test.get_dt():
        return false
    if s.impulses != {width / 4: impulse, width * 7 / 4: -impulse}:
        return false
    if not s.replay(width * 2):
        return false
    var body: AFBody = s.test
    var history := body.get_history()
    pane.boxes[4].value = 1
    pane.submit()
    if pane.recipe[0] != exact or s.current != s.test.get_steps() or s.test == body:
        return false
    pane.boxes[4].value = 0.98
    pane.submit()
    if s.test.get_history() != history:
        return false
    # Several old ticks can fall in a single new interval. The open
    # state and the draft both survive a rejected event collision.
    s.clear_push()
    if not s.replay(0):
        return false
    pane.boxes[3].value = 0.35
    pane.submit()
    if pane.changed:
        return false
    s.impulses = {1: impulse, 2: -impulse, 3: impulse}
    if not s.replay(0):
        return false
    body = s.test
    pane.boxes[3].value = 2
    pane.submit()
    if s.test != body or not pane.changed or pane.pending or s.impulses.size() != 3:
        return false
    pane.restore()
    s.clear_push()
    s.change_cycles(0)
    s.toggle_play()
    pane.reset_settings()
    if s.playing:
        return false
    pane.submit()
    if pane.recipe.slice(0, Takes.RECIPE_HEADER) != PackedFloat64Array(Projects.DEFAULT_WALK):
        return false
    pane.pose_tab.pressed.emit()
    var last: int = s.test.get_steps()
    if not s.replay(last - 1):
        return false
    s.refresh()
    if pane.step != 0:
        return false
    pane.boxes[0].value = 0.1
    pane.submit()
    if s.current != last:
        return false
    pane.delete_key()
    pane.choose_key(1)
    s._process(0)
    pane.delete_key()
    return s.test.get_walk_recipe().is_empty() and pane.selected_key.item_count == 1


# Check the schedule against a manual chest push at the same tick.
# The manual Vector3 is float precision. Integrated quantities and
# the portable velocity increment are kept at double precision.
static func _kick(s, pane, id: int) -> bool:
    var dv := -0.015 if id % 2 else 0.015
    pane.show_timing(true)
    pane.change_setting(0.9375412345123456, 0)
    pane.change_kick(0.1)
    pane.clear_kick()
    if pane.draft_kick != 0 or pane.draft[0] != 0.9375412345123456:
        return false
    pane.restore()
    pane.kick_control.value = dv
    pane.submit()
    if pane.changed or s.test.get_walk_kick() != dv or s.baseline.get_walk_kick() != 0:
        return false
    if s.test.get_walk_recipe() != PackedFloat64Array(Projects.DEFAULT_WALK):
        return false
    var data := Projects.decode(Projects.encode(s.test, s.names, {}, false))
    if data.get("kick") != dv or not s.import_project(data):
        return false
    s.toggle_prop()
    s.toggle_prop()
    if s.variant != id or s.test.get_walk_kick() != dv:
        return false
    # A portable kick moves to a quarter of the whole run. Once only.
    s.change_cycles(1)
    var body: AFBody = s.test
    var end := body.get_steps()
    var tick := end / 4
    var manual := body.fork_start(s.capacity)
    if s.cycles != 2 or body.get_walk_kick() != dv or not manual or not manual.set_walk_kick(0):
        return false
    if manual.set_walk_kick(0.3001) or manual.set_walk_kick(NAN):
        return false
    var push := Vector3(0, 0, -dv * body.get_mass())
    for t in range(1, end + 1):
        if not s.advance() or not manual.advance(t, push if t == tick else Vector3.ZERO):
            return false
        var m := body.get_measurements()
        if absf(m[6]) > 1e-8 or absf(m[7]) > 1e-10 or m[2] != 0 or m[10] != 0:
            return false
        if t == tick:
            if m[13] == 0 or body.set_walk_kick(0):
                return false
            if absf(m[13] - manual.get_measurements()[13]) > 0.000001 * body.get_mass():
                return false
            if body.get_positions()[2].distance_to(manual.get_positions()[2]) > 0.00001:
                return false
        elif m[13] != 0:
            return false
    var history := body.get_history()
    s.impulses[tick] = -0.25 * push
    if not s.replay(tick):
        return false
    var combined: float = s.test.get_measurements()[13]
    if not s.replay(end) or s.test.get_history() == history:
        return false
    var kicked: PackedFloat64Array = s.test.get_history()
    var take := Takes.decode(Takes.encode(body.get_motion_id(), end, s.test, s.names, s.impulses, false))
    if take.get("kick") != dv or not s.select_rig(id, take) or s.test.get_history() != kicked:
        return false
    var trace := preload("res://trace.gd").generate(s.test, 2, s.impulses, false)
    if trace.count("\n") != end + 1 or not is_equal_approx(float(trace.get_slice("\n", tick).get_slice(",", 10)), combined):
        return false
    s.clear_push()
    if s.test.get_history() != history or s.test.get_walk_kick() != dv:
        return false
    s.change_cycles(0)
    pane.reset_settings()
    pane.submit()
    if id in [2, 3]:
        # Exercise a recorded fine grid even when the new controller
        # completes all five strides on the first grid.
        pane.kick_control.value = 0.3
        pane.submit()
        if pane.changed or not s.replay(0):
            return false
        var fine := Projects.decode(Projects.encode(s.test, s.names, {}, false))
        fine.refinement = 1
        if not s.import_project(fine) or s.test.get_refinement() != 1:
            return false
        s.refresh()
        if not s.mode_text.text.begins_with("Refined"):
            return false
        var previous: AFBody = s.test
        # Reject a future invalid manual event without changing the open
        # grid. A disappearing solver failure must not disable this check.
        s.impulses[previous.get_action_steps() - 1] = Vector3(0, 0, INF)
        s.change_cycles(4)
        if s.cycles != 1 or s.test != previous or s.current != 0:
            return false
        s.clear_push()
        if not s.replay(previous.get_action_steps() / 2):
            return false
        s.change_cycles(4)
        s.refresh()
        if s.cycles != 5 or s.current != s.test.get_action_steps() / 2 or s.seconds_per_tick != s.test.get_dt():
            return false
        if s.mode_text.text.begins_with("Refined") != (s.test.get_refinement() > 0):
            return false
        if not s.replay(s.test.get_steps()):
            return false
        s.change_cycles(0)
        pane.reset_settings()
        pane.submit()
    pane.show_timing(false)
    return s.test.get_walk_kick() == 0 and s.test.get_walk_recipe().is_empty()


static func verify(s) -> bool:
    var pane = s.walk_editor
    for id in range(12):
        if not s.select_rig(id, {}, s.Drive.MUSCLES):
            return false
        s.walk_button.pressed.emit()
        if not pane.visible or s.playing or pane.id != id + 12:
            return false
        for check in [_keys, _retime]:
            if not check.call(s, pane):
                push_error("Walk editor %s failed on variant %d at tick %d, %s" %
                           [check.get_method(), id, s.current, pane.status.text])
                return false
        if not _kick(s, pane, id):
            push_error("Walk kick failed on variant %d at tick %d" % [id, s.current])
            return false
        pane.finish()
        if pane.visible or not s.pose_preview.is_empty():
            return false
    if not s.select_rig(1):
        return false
    print("AF_WALK_EDITOR_OK variants=12")
    print("AF_WALK_KICK_OK variants=12")
    return true
