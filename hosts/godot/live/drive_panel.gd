extends "res://kit.gd"

# The generated drive is independent of the authored muscle overlay.
# Only the Apply and Reset buttons request a new solver run.
signal edited(point: int, channel: int, strength: float, tau_ms: float)
signal inspect_tick(tick: int)

const CHANNELS := ["+X", "−X", "+Y", "−Y", "+Z", "−Z"]
var joints := PackedStringArray()
var condition := PackedFloat64Array()
var joint: OptionButton
var channel: OptionButton
var capacity: HSlider
var capacity_text: Label
var response: HSlider
var response_text: Label
var current: Label
var activation: Array[Label] = []
var tension: Array[Label] = []
var bars: Array[ColorRect] = []
var status: Label
var reason: Label
var event: Label
var forces: Label
var seek: Button
var first := PackedFloat64Array()
var routes := PackedFloat64Array()
var dt := 0.0
var draft_scale := 1.0
var draft_response := 2.0


func _ready() -> void:
    joint = choice(23, 8, 296, choose_joint)
    joint.tooltip_text = "Inspect a joint without changing the current take."
    label("Channel", 23, 54, 99, 14, MUTED)
    var tooltip := "The axes rotate with the hips and chest. Each row is one pulling direction."
    joint.tooltip_text += "  " + tooltip
    label("Activation", 100, 54, 100, 14, MUTED, HORIZONTAL_ALIGNMENT_RIGHT)
    label("Tension", 208, 54, 111, 14, MUTED, HORIZONTAL_ALIGNMENT_RIGHT)
    for k in range(6):
        var y := 86 + 33 * k
        label(CHANNELS[k], 23, y, 40, 15)
        panel(62, y + 11, 72, 6, LINE, 3)
        var bar := ColorRect.new()
        bar.color = TEAL
        bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
        place(bar, 62, y + 11, 0, 6)
        bars.append(bar)
        activation.append(label("—", 134, y, 66, 14, TEAL, HORIZONTAL_ALIGNMENT_RIGHT))
        tension.append(label("—", 204, y, 115, 14, INK, HORIZONTAL_ALIGNMENT_RIGHT))
    status = label("", 23, 282, 296, 14, MUTED)
    panel(23, 320, 296, 1, LINE)
    label("Condition", 23, 334, 106, 17)
    channel = choice(140, 331, 179, choose_channel)
    channel.add_item("All six")
    for axis in CHANNELS:
        channel.add_item(axis)
    channel.tooltip_text = "Change all six routes at this joint or a single pulling direction."
    label("Local capacity", 23, 374, 185, 15)
    capacity_text = label("", 210, 374, 109, 15, LILAC, HORIZONTAL_ALIGNMENT_RIGHT)
    capacity = slider(23, 401, 296, 0, 1, 0.01, update_capacity)
    capacity.tooltip_text = "Fraction of the global tension scale at the selected joint and channel."
    label("Global response time", 23, 436, 196, 15)
    response_text = label("", 222, 436, 97, 15, LILAC, HORIZONTAL_ALIGNMENT_RIGHT)
    response = slider(23, 463, 296, 1, 50, 0.1, update_response)
    response.tooltip_text = "A longer time constant slows activation and relaxation at every joint."
    var apply := button("Apply", 23, 505, 144, 38, apply_edit)
    apply.tooltip_text = "Replace any previous local weakness and replay the edited side."
    accent(apply, true)
    button("Reset", 175, 505, 144, 38, clear_edit).tooltip_text = "Restore all generated routes and the default 2 ms response."
    current = label("", 23, 551, 296, 14, LILAC)
    panel(23, 591, 296, 1, LINE)
    label("First limit", 23, 605, 135, 17)
    seek = button("Go to tick", 182, 602, 137, 34, seek_limit)
    reason = label("", 23, 649, 296, 15, AMBER)
    event = label("", 23, 679, 296, 14, MUTED)
    forces = label("", 23, 709, 296, 14, INK)


func bind(body: AFBody, prop: String, keep_joint: bool) -> void:
    var selected := joint.selected if keep_joint else -1
    joints = body.get_labels()
    if not prop.is_empty():
        joints.append(prop + " grip")
    joint.clear()
    for i in range(1, joints.size()):
        joint.add_item(joints[i])
    dt = body.get_dt()
    condition = body.get_condition()
    if condition[0] > 0:
        selected = int(condition[0]) - 1
    if selected < 0 or selected >= joint.item_count:
        selected = maxi(0, body.get_roles().find("Left ankle") - 1)
    joint.select(selected)
    var zone := "No local reduction"
    if condition[0] > 0:
        var direction: String = "all" if condition[1] < 0 else CHANNELS[int(condition[1])]
        zone = "%s %s at %.1f%%" % [joints[int(condition[0])], direction, 100 * condition[2]]
    current.text = "%s  ·  %.2f ms" % [zone, condition[3]]
    current.tooltip_text = "Applied to the edited rig only.  " + current.text
    response.set_value_no_signal(condition[3])
    update_response(condition[3])
    sample(body)
    choose_joint(selected)


func choose_joint(index: int) -> void:
    channel.select(int(condition[1]) + 1 if index + 1 == int(condition[0]) else 0)
    choose_channel(channel.selected)
    draw_channels()


func choose_channel(index: int) -> void:
    var match_active := joint.selected + 1 == int(condition[0]) and index == int(condition[1]) + 1
    var value := condition[2] if match_active else 1.0
    capacity.set_value_no_signal(value)
    update_capacity(value)


func update_capacity(value: float) -> void:
    draft_scale = value
    capacity_text.text = "%.1f%%" % (100 * value)


func update_response(value: float) -> void:
    draft_response = value
    response_text.text = "%.2f ms" % value


func apply_edit() -> void:
    # Retain exact input values if a loaded take has finer precision than
    # the sliders and only the other field was changed.
    var local := draft_scale < 1
    edited.emit(joint.selected + 1 if local else 0, channel.selected - 1 if local else -1,
                draft_scale, draft_response)


func clear_edit() -> void:
    edited.emit(0, -1, 1.0, 2.0)


func seek_limit() -> void:
    if first.is_empty():
        return
    joint.select(int(first[1]) - 1)
    choose_joint(joint.selected)
    inspect_tick.emit(int(first[0]))


func sample(body: AFBody) -> void:
    routes = body.get_routes()
    first = body.get_limit()
    draw_channels()
    seek.disabled = first.is_empty()
    if first.is_empty():
        seek.text = "Go to tick"
        reason.text = "No route at its limit so far"
        reason.add_theme_color_override("font_color", TEAL)
        event.text = "Play or scrub to test later steps."
        forces.text = ""
        return
    seek.text = "Tick %d" % first[0]
    var cause := "Capacity" if first[3] == 1 else "Response time"
    reason.text = "%s  ·  %s %s" % [cause, joints[int(first[1])], CHANNELS[int(first[2])]]
    reason.add_theme_color_override("font_color", AMBER)
    event.text = "%.4f s  ·  %d loaded pads" % [dt * first[0], first[4]]
    forces.text = "Need %s  ·  Have %s" % [force_text(first[5]), force_text(first[6])]
    forces.tooltip_text = "Equivalent full-excitation demand %.3f N and capacity %.3f N." % [first[5], first[6]]


static func force_text(value: float) -> String:
    return "%.1f kN" % (value / 1000) if value >= 10000 else "%.2f N" % value


func draw_channels() -> void:
    var start := 12 * joint.selected
    var available := start >= 0 and start + 12 <= routes.size()
    for k in range(6):
        var at := start + 2 * k
        var amount := routes[at] if available else 0.0
        var affected := condition[0] == joint.selected + 1 and (condition[1] == -1 or condition[1] == k)
        bars[k].color = AMBER if affected else TEAL
        bars[k].size.x = 72 * amount
        activation[k].add_theme_color_override("font_color", bars[k].color)
        activation[k].text = "%.2f%%" % (100 * amount) if available else "—"
        tension[k].text = force_text(routes[at + 1]) if available else "—"
    if routes.is_empty():
        status.text = "Advance to sample the first interval."
    elif not available:
        status.text = "Prop released. Grip routes are off."
    else:
        status.text = "End activation  ·  Mean pull this step"
