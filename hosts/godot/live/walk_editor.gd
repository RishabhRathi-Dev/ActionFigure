extends "res://kit.gd"

# The panel owns a draft. Only the Studio can replace a running take.
signal submitted(recipe: PackedFloat64Array, step: int, kick: float)
signal seek_requested(step: int)
signal previewed(points: PackedVector3Array)
signal closed

const Projects = preload("res://projects.gd")
const Takes = preload("res://takes.gd")
const HEADER := Takes.RECIPE_HEADER
const WIDTH := Takes.KEY_WIDTH
const FIELDS := ["Speed", "Stride", "Foot lift", "Prop action", "Gravity", "Floor friction", "Prop mass", "Drive strength"]
const UNITS := ["×", "×", "×", "×", "m/s²", "", "×", "×"]

var compiler := AFWalkCompiler.new()
var project_text := ""
var id := 0
var recipe := PackedFloat64Array()
var draft := PackedFloat64Array()
var kick := 0.0
var draft_kick := 0.0
var kick_control: SpinBox
var kick_detail: Label
var angles := PackedFloat64Array()
var labels := PackedStringArray()
var pose_controls: Array[Control] = []
var timing_controls: Array[Control] = []
var boxes: Array[SpinBox] = []
var tracks: Array[HSlider] = []
var pose_tab: Button
var timing_tab: Button
var selected_key: OptionButton
var joint: OptionButton
var key_step: SpinBox
var stride: HSlider
var count: Label
var apply: Button
var remove: Button
var revert: Button
var status: Label
var description: Label
var timing := false
var flight := false
var heading: Label
var settings_reset: Button
var help: Label
var setting_labels: Array[Label] = []
var changed := false
var pending := false
var step := 0
var channel := 0


func number(x: float, y: float, w: float, low: float, high: float, increment: float, unit: String, callback: Callable) -> SpinBox:
    var box := SpinBox.new()
    box.min_value = low
    box.max_value = high
    box.step = increment
    box.suffix = unit
    box.get_line_edit().add_theme_font_size_override("font_size", 14)
    box.get_line_edit().select_all_on_focus = true
    box.value_changed.connect(callback)
    place(box, x, y, w, 34)
    return box


func _ready() -> void:
    panel(0, 0, 342, 828)
    heading = label("Walk editor", 22, 17, 206, 20)
    help = label("Speed and gravity are fixed in flight.", 22, 73, 297, 14, LILAC)
    help.hide()
    button("Done", 241, 14, 78, 36, finish)
    pose_tab = button("Pose keys", 22, 68, 142, 38, show_timing.bind(false))
    timing_tab = button("Timing & physics", 172, 68, 147, 38, show_timing.bind(true))
    var first := get_child_count()
    count = label("", 22, 120, 298, 14, LILAC)
    selected_key = choice(22, 155, 297, choose_key)
    label("Joint", 22, 210, 70, 15, MUTED)
    joint = choice(93, 205, 226, choose_joint)
    label("Stride step   /   119", 22, 258, 187, 15, MUTED)
    key_step = number(222, 254, 97, 0, 119, 1, "", choose_step)
    stride = slider(22, 294, 297, 0, 119, 1, choose_step)
    label("Additive rotation", 22, 345, 296, 17)
    for i in range(3):
        var y := 389 + i * 82
        label(["X   ·   Forward", "Y   ·   Left", "Z   ·   Up"][i], 22, y, 154, 15, MUTED)
        boxes.append(number(184, y - 3, 135, -180, 180, 0.001, "°", input_angle.bind(i)))
        tracks.append(slider(22, y + 37, 297, -1, 1, 0.001, slide_angle.bind(i)))
    remove = button("Delete key", 22, 643, 297, 36, delete_key)
    for i in range(first, get_child_count()):
        pose_controls.append(get_child(i))
    first = get_child_count()
    for i in range(HEADER):
        var y := 124 + i * 52
        setting_labels.append(label(FIELDS[i], 22, y, 142, 15, MUTED))
        boxes.append(number(165, y - 3, 154, Projects.MIN_WALK[i], Projects.MAX_WALK[i],
                            0.001, UNITS[i], input_setting.bind(i)))
    label("Lateral kick", 22, 540, 142, 15, MUTED)
    kick_control = number(165, 537, 154, -Takes.MAX_KICK_MPS, Takes.MAX_KICK_MPS, 0.001, "m/s", change_kick)
    kick_control.tooltip_text = "Positive is left. Applied once to the edited chest at 25% of the whole walk."
    kick_detail = label("", 22, 576, 190, 13, MUTED)
    button("Clear kick", 215, 574, 104, 31, clear_kick)
    settings_reset = button("Restore walk settings", 22, 643, 297, 36, reset_settings)
    label("Reset the draft, then apply to simulate.", 22, 608, 297, 13, MUTED)
    for i in range(first, get_child_count()):
        timing_controls.append(get_child(i))
    status = label("", 22, 693, 297, 14, TEAL)
    description = label("", 22, 722, 297, 13, MUTED)
    apply = button("Add key", 22, 766, 181, 40, submit)
    accent(apply, true)
    revert = button("Revert", 213, 766, 106, 40, restore)
    status.tooltip_text = "The editor checks the full action before applying your edit."
    show_timing(false)


func finish() -> void:
    closed.emit()


func bind(body: AFBody, tick: int, keep_joint := false, design_text := "") -> void:
    project_text = design_text
    var was_flight := flight
    id = body.get_motion_id()
    flight = id >= 24
    var leap := flight and (id / 12) % 2 == 1
    heading.text = ("Leap settings" if leap else "Jump settings") if flight else "Walk editor"
    pose_tab.visible = not flight
    timing_tab.visible = not flight
    help.visible = flight
    settings_reset.text = "Restore flight settings" if flight else "Restore walk settings"
    setting_labels[1].text = ("Distance" if leap else "Stride") if flight else "Stride"
    setting_labels[2].text = "Apex height" if flight else "Foot lift"
    boxes[3].editable = not flight
    boxes[4].editable = not flight or leap
    boxes[7].editable = not flight
    kick = body.get_project_kick()
    recipe = body.get_motion_recipe()
    if recipe.is_empty():
        recipe = PackedFloat64Array(Projects.DEFAULT_WALK)
    labels = body.get_labels()
    joint.clear()
    for title in labels:
        joint.add_item(title)
    if not keep_joint or channel >= labels.size():
        channel = maxi(0, body.get_roles().find("Head"))
        if recipe.size() > HEADER:
            channel = int(recipe[HEADER])
    step = local_step(tick, body.get_action_steps())
    selected_key.clear()
    selected_key.add_item("Select a saved key")
    for offset in range(HEADER, recipe.size(), WIDTH):
        selected_key.add_item("%03d   ·   %s" % [int(recipe[offset + 1]), labels[int(recipe[offset])]])
    selected_key.disabled = selected_key.item_count <= 1
    count.text = "Saved keys   ·   %d / %d" % [selected_key.item_count - 1, Takes.MAX_KEYS]
    show_timing(flight or (timing and not was_flight))


static func local_step(tick: int, intervals: int) -> int:
    return roundi(120.0 * (tick % intervals) / intervals) % 120


func follow(tick: int, intervals: int) -> void:
    if timing:
        step = local_step(tick, intervals)
        return
    if changed or pending:
        return
    var next := local_step(tick, intervals)
    if step != next:
        step = next
        restore()


func show_timing(active: bool) -> void:
    timing = active or flight
    accent(pose_tab, not timing)
    accent(timing_tab, timing)
    for node in pose_controls:
        node.visible = not timing
    for node in timing_controls:
        node.visible = timing
    if not recipe.is_empty():
        restore()


func key_offset() -> int:
    for i in range(HEADER, recipe.size(), WIDTH):
        if int(recipe[i]) == channel and int(recipe[i + 1]) == step:
            return i
    return -1


func restore() -> void:
    changed = false
    pending = false
    draft_kick = kick
    kick_control.set_value_no_signal(kick)
    draft = recipe.duplicate()
    joint.select(channel)
    key_step.set_value_no_signal(step)
    stride.set_value_no_signal(step)
    var index := key_offset()
    selected_key.select(0 if index < 0 else 1 + (index - HEADER) / WIDTH)
    if not flight:
        angles = compiler.angles(id, recipe, channel, step, project_text)
        if angles.size() != 3:
            rejected()
            return
        for i in range(3):
            display_angle(i)
    for i in range(HEADER):
        boxes[i + 3].set_value_no_signal(recipe[i])
    previewed.emit(PackedVector3Array())
    update_buttons()


func choose_key(slot: int) -> void:
    if slot <= 0 or slot >= selected_key.item_count:
        restore()
        return
    var offset := HEADER + (slot - 1) * WIDTH
    channel = int(recipe[offset])
    choose_step(recipe[offset + 1])


func choose_joint(index: int) -> void:
    if index >= 0 and index < labels.size():
        channel = index
        restore()


func choose_step(frame: float) -> void:
    step = clampi(roundi(frame), 0, 119)
    restore()
    seek_requested.emit(step)


func display_angle(axis: int) -> void:
    boxes[axis].set_value_no_signal(angles[axis])
    tracks[axis].set_value_no_signal(signf(angles[axis]) * sqrt(absf(angles[axis]) / 180.0))


# SpinBox snaps relative to its minimum. The accumulated rounding can
# move a solver clock across a ceil boundary (giraffe speed 0.465).
# Normalize only user edits. Imported values keep their full precision.
func input_angle(value: float, axis: int) -> void:
    change_angle(roundf(value * 1000.0) / 1000.0, axis)


func input_setting(value: float, index: int) -> void:
    change_setting(roundf(value * 1000.0) / 1000.0, index)


func slide_angle(value: float, axis: int) -> void:
    input_angle(180.0 * value * absf(value), axis)


func change_angle(value: float, axis: int) -> void:
    angles[axis] = value
    display_angle(axis)
    var offset := key_offset()
    draft = recipe.duplicate()
    if offset < 0:
        if selected_key.item_count > Takes.MAX_KEYS:
            return
        offset = recipe.size()
        draft.append_array(PackedFloat64Array([channel, step, 0, 0, 0]))
    for i in range(3):
        draft[offset + i + 2] = angles[i]
    changed = draft != recipe
    update_buttons()
    previewed.emit(compiler.pose_walk(id, draft, step, project_text) if changed else PackedVector3Array())


func change_setting(value: float, index: int) -> void:
    draft[index] = value
    update_settings()


func change_kick(value: float) -> void:
    draft_kick = roundf(value * 1000.0) / 1000.0
    update_settings()


func update_settings() -> void:
    changed = draft != recipe or draft_kick != kick
    if changed:
        previewed.emit(PackedVector3Array())
    update_buttons()


func clear_kick() -> void:
    kick_control.set_value_no_signal(0.0)
    change_kick(0.0)


func reset_settings() -> void:
    for i in range(HEADER):
        draft[i] = Projects.DEFAULT_WALK[i]
        boxes[i + 3].set_value_no_signal(draft[i])
    clear_kick()


func update_buttons() -> void:
    kick_detail.text = "At 25%   ·   Positive is left" if draft_kick == 0 else "At 25%%   ·   %s m/s" % compiler.format_number(draft_kick)
    kick_control.tooltip_text = "Kick at 25%%  ·  %s m/s  ·  Positive moves left" % compiler.format_number(draft_kick)
    var saved := key_offset() >= 0
    var full := not saved and selected_key.item_count > Takes.MAX_KEYS
    remove.disabled = changed or not saved
    apply.text = "Apply settings" if timing else ("Update key" if saved else "Add key")
    apply.disabled = not changed if timing or saved else full
    revert.disabled = not changed
    status.text = "Preview only" if changed else "Live walk   ·   %.3f× speed" % recipe[0]
    status.add_theme_color_override("font_color", AMBER if changed else TEAL)
    description.text = "Apply before switching controls." if changed else "Keys repeat on each stride."
    if flight:
        status.text = "Draft   ·   Apply to simulate" if changed else "Live flight   ·   %.3f× height" % recipe[2]
        description.text = "Release follows the new apex."
    elif timing:
        description.text = "Timing changes keep impulses at their phase."
    elif full:
        status.text = "All 256 key slots are in use."
        for i in range(3):
            boxes[i].editable = false
            tracks[i].editable = false
    if not full:
        for i in range(3):
            boxes[i].editable = true
            tracks[i].editable = true


func submit() -> void:
    if timing and kick_control.get_line_edit().has_focus():
        kick_control.apply()
    for box in boxes:
        if box.visible and box.get_line_edit().has_focus():
            box.apply()
    if pending or apply.disabled:
        return
    if not timing and not changed and key_offset() < 0:
        change_angle(angles[0], 0)
    pending = true
    submitted.emit(draft.duplicate(), -1 if timing else step, draft_kick)


func delete_key() -> void:
    var index := key_offset()
    if pending or index < 0 or changed:
        return
    var reduced := recipe.slice(0, index)
    reduced.append_array(recipe.slice(index + WIDTH))
    pending = true
    submitted.emit(reduced, step, kick)


func rejected() -> void:
    pending = false
    status.text = "Rejected   ·   Motion unchanged"
    status.add_theme_color_override("font_color", AMBER)
    description.text = "Adjust the edit or press Revert."
    revert.disabled = false
