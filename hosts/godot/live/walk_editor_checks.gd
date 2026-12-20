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
    s.apply_walk(bad, 40)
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
        pane.finish()
        if pane.visible or not s.pose_preview.is_empty():
            return false
    s.change_motion(s.Movement.JUMP)
    s.toggle_walk_editor()
    if pane.visible or not s.walk_button.disabled:
        return false
    s.change_motion(s.Movement.WALK)
    if not s.select_rig(1):
        return false
    print("AF_WALK_EDITOR_OK variants=12")
    return true
