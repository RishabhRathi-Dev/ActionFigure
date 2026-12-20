extends "res://kit.gd"

const Stage = preload("res://stage.gd")
const Profiles = preload("res://profiles.gd")
const RIGS := ["Human", "Dinosaur", "Crocodile", "Cheetah", "Giraffe", "Elephant"]
const PROPS := ["Sword slash", "Stone lift", "Fish shake", "Fish snatch", "Grass pluck", "Tree lift"]
const INTRO := "Drag to orbit   ·   Wheel to zoom   ·   F to fit"
const STRIDE := Profiles.STRIDE
const RATE := 250.0

var baseline: AFBody
var test: AFBody
var reference_view := Stage.new()
var trial_view := Stage.new()
var comparison := true
var routed := true
var assisted := false
var variant := 1
var current := 0
var selected := 0
var playing := true
var pending_seek := -1
var hit_tick := -1
var impulses := {}
var profiles := {}
var names := PackedStringArray()
var presets := PackedStringArray()
var add_button: Button
var remove_button: Button
var parameters: Button
var revert: Button
var editor := ConfirmationDialog.new()
var name_input := LineEdit.new()
var parameter_inputs := {}
var values := PackedFloat64Array()
var defaults := PackedFloat64Array()
var draft := PackedFloat64Array()
var pending_edit := false
var dirty := false
var notice_until := 0
var exercise := false

var rig_cards: Array[Button] = []
var rig_title: Label
var prop_button: Button
var assistance: Button
var compare_button: Button
var muscle_button: Button
var play: Button
var slider_time: HSlider
var clock: Label
var feedback: Label
var mode_text: Label
var info: Label
var ref_tag: Label
var test_tag: Label
var displacement: Label
var stat_labels: Array[Label] = []
var routes: OptionButton
var anchors: Array[OptionButton] = []
var controls := {}
var readings := {}
var live_values: Array[Label] = []
var dialog := FileDialog.new()


func _ready() -> void:
    exercise = "--exercise-ui" in OS.get_cmdline_user_args()
    set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    draw_shell()
    add_child(dialog)
    dialog.access = FileDialog.ACCESS_FILESYSTEM
    dialog.filters = PackedStringArray(["*.json ; ActionFigure JSON"])
    dialog.file_selected.connect(file_chosen)
    if not select_rig(1):
        fatal("Cannot load the initial walk")
        return
    if exercise:
        run_ui_checks.call_deferred()


func draw_shell() -> void:
    panel(0, 0, 1440, 900, Color("10121b"))
    panel(0, 0, 1440, 70)
    panel(0, 72, 236, 828)
    panel(1098, 72, 342, 828)
    panel(238, 72, 858, 62)
    panel(238, 681, 858, 219)
    var mark := Polygon2D.new()
    mark.polygon = PackedVector2Array([Vector2(21, 48), Vector2(35, 20), Vector2(49, 48),
        Vector2(39, 48), Vector2(35, 38), Vector2(31, 48)])
    mark.color = LILAC
    add_child(mark)
    label("ActionFigure", 60, 20, 180, 23)
    label("Muscle Studio", 258, 21, 175, 18, MUTED)
    mode_text = label("", 464, 21, 508, 15, TEAL)
    button("Open profile", 1003, 16, 130, 38, open_file.bind(false))
    button("Save profile", 1144, 16, 130, 38, open_file.bind(true))
    button("Reset rig", 1285, 16, 132, 38, reset_profile)
    draw_library()
    place(reference_view, 238, 136, 428, 543)
    place(trial_view, 668, 136, 428, 543)
    reference_view.gui_input.connect(operate_camera)
    trial_view.gui_input.connect(operate_camera)
    rig_title = label("", 258, 88, 380, 18)
    compare_button = button("Compare", 756, 85, 106, 36, compare)
    muscle_button = button("Show route", 871, 85, 120, 36, show_route)
    button("Fit", 1000, 85, 75, 36, fit_camera)
    ref_tag = label("Reference", 253, 146, 188, 15, TEAL)
    test_tag = label("Edited", 683, 146, 138, 15, LILAC)
    feedback = label(INTRO, 254, 642, 828, 14, MUTED)
    displacement = label("", 258, 697, 440, 17)
    info = label("", 704, 697, 370, 15, MUTED, HORIZONTAL_ALIGNMENT_RIGHT)
    for i in range(4):
        var x := 258 + i * 207
        panel(x, 738, 196, 68, TILE, 8)
        label(["Loaded pads", "Floor reaction", "Guide force", "Foot slip"][i], x + 15, 744, 165, 14, MUTED)
        stat_labels.append(label("", x + 15, 770, 170, 18))
    button("|‹", 258, 834, 42, 40, request_seek.bind(0.0))
    button("‹", 306, 834, 42, 40, step.bind(-1))
    play = button("Pause", 354, 834, 88, 40, toggle_play)
    button("›", 448, 834, 42, 40, step.bind(1))
    slider_time = slider(509, 840, 384, 0, 270, 1, request_seek)
    clock = label("", 897, 840, 173, 15, MUTED, HORIZONTAL_ALIGNMENT_RIGHT)
    draw_inspector()
    parameter_dialog()


func draw_library() -> void:
    label("Rig library", 22, 94, 190, 20)
    for i in range(6):
        var b := button("%d    %s" % [i + 1, RIGS[i]], 19, 142 + 57 * i, 198, 48, pick.bind(i))
        b.alignment = HORIZONTAL_ALIGNMENT_LEFT
        b.text = "   " + b.text
        rig_cards.append(b)
    prop_button = button("", 19, 504, 198, 44, toggle_prop)
    label("Balance", 22, 576, 190, 17)
    assistance = button("", 19, 614, 198, 42, toggle_assisted)
    label("Chest impulse", 22, 686, 192, 17)
    button("Kick left", 19, 728, 95, 42, push.bind(-1))
    button("Kick right", 122, 728, 95, 42, push.bind(1))
    button("Clear impulse", 19, 779, 198, 38, clear_push)
    label("Space  ·  Play or pause", 22, 837, 212, 14, MUTED)
    label("P  ·  Toggle prop", 22, 861, 212, 14, MUTED)


func draw_inspector() -> void:
    label("Muscle editor", 1121, 94, 285, 20)
    routes = choice(1121, 138, 204, choose_muscle)
    add_button = button("+", 1333, 138, 38, 36, add_route)
    add_button.tooltip_text = "Duplicate this muscle or add a new one"
    remove_button = button("−", 1379, 138, 38, 36, remove_route)
    remove_button.tooltip_text = "Remove this muscle"
    add_control(7, "Excitation", 190, 0, 1, 0.01)
    add_control(6, "Capacity", 252, 0, 1000, 0.1)
    label("Attachment points", 1121, 329, 296, 17)
    for i in range(3):
        var y := 369 + i * 86
        label(["Origin", "Insertion", "Guide"][i], 1121, y + 4, 88, 14, MUTED)
        anchors.append(choice(1210, y, 207, anchor_changed.bind(i)))
        controls[2 * i + 1] = slider(1121, y + 43, 224, 0, 1, 0.01, changed.bind(i * 2 + 1))
        readings[2 * i + 1] = label("", 1349, y + 43, 68, 14, LILAC, HORIZONTAL_ALIGNMENT_RIGHT)
    label("Live response", 1121, 637, 292, 17)
    for i in range(5):
        label(["Length", "Activation", "Tension", "Step work", "Drive scale"][i], 1121, 676 + i * 29, 141, 15, MUTED)
        live_values.append(label("", 1250, 676 + i * 29, 167, 15, INK, HORIZONTAL_ALIGNMENT_RIGHT))
    parameters = button("Parameters", 1121, 837, 154, 40, open_parameters)
    revert = button("Reset", 1285, 837, 132, 40, reset_muscle)


func add_control(field: int, title: String, y: int, lo: float, hi: float, step_size: float) -> void:
    label(title, 1121, y, 146, 15, MUTED)
    readings[field] = label("", 1267, y, 150, 15, LILAC, HORIZONTAL_ALIGNMENT_RIGHT)
    controls[field] = slider(1121, y + 28, 296, lo, hi, step_size, changed.bind(field))


func notice(message: String, error := false) -> void:
    feedback.text = message
    feedback.add_theme_color_override("font_color", AMBER if error else TEAL)
    notice_until = Time.get_ticks_msec() + 3600


func fatal(reason: String) -> void:
    set_physics_process(false)
    push_error(reason)
    notice(reason, true)
    if exercise:
        get_tree().quit(1)


func pick(id: int) -> void:
    select_rig(2 * id + variant % 2)


func toggle_prop() -> void:
    select_rig(variant ^ 1)


func toggle_assisted() -> void:
    assisted = not assisted
    if not select_rig(variant):
        assisted = not assisted


func select_rig(id: int) -> bool:
    var index := id >> 1
    var clip := id if assisted else id + 12
    var bytes := FileAccess.get_file_as_bytes("res://%d.afwalk" % clip)
    var a := AFBody.new()
    var b := AFBody.new()
    if not a.load_walk(clip, bytes, assisted) or not b.load_walk(clip, bytes, assisted):
        notice("Walk unavailable. Previous rig retained.", true)
        return false
    var new_defaults := b.get_profile()
    if profiles.has(index) and not b.set_profile(profiles[index]["values"]):
        notice("This profile is incompatible with the selected rig.", true)
        return false
    baseline = a
    test = b
    variant = id
    notice_until = 1
    defaults = new_defaults
    values = test.get_profile()
    pending_edit = false
    pending_seek = -1
    current = 0
    hit_tick = -1
    impulses.clear()
    slider_time.set_block_signals(true)
    slider_time.max_value = test.get_steps()
    slider_time.set_block_signals(false)
    var acting := bool(id % 2)
    var labels := test.get_labels()
    presets = baseline.get_muscle_names()
    names = profiles[index].names if profiles.has(index) else presets.duplicate()
    update_names()
    for i in range(3):
        anchors[i].clear()
        if i == 2:
            anchors[i].add_item("None")
        for j in range(1, labels.size()):
            anchors[i].add_item(labels[j])
    choose_muscle(selected)
    for i in range(rig_cards.size()):
        accent(rig_cards[i], i == index)
    prop_button.text = ("✓   " if acting else "+   ") + PROPS[index]
    accent(prop_button, acting)
    rig_title.text = RIGS[index] + ("   /   " + PROPS[index] if acting else "   /   Walk")
    assistance.text = "Assisted" if assisted else "Unassisted"
    assistance.tooltip_text = "Toggle external stance assistance"
    accent(assistance, assisted)
    mode_text.text = "%s    ·    250 Hz    ·    %.2f kg" % [assistance.text, test.get_mass()]
    trial_view.bind_rig(test, index, acting)
    reference_view.bind_rig(baseline, index, acting)
    fit_camera()
    layout_stage()
    return true


func update_names() -> void:
    routes.clear()
    for title in names:
        routes.add_item(title)
    add_button.disabled = names.size() >= 32
    remove_button.disabled = names.is_empty()
    parameters.disabled = names.is_empty()
    revert.disabled = names.is_empty()
    routes.disabled = names.is_empty()
    if names.is_empty():
        routes.add_item("No muscles")
    for b in anchors:
        b.disabled = names.is_empty()
    for s in controls.values():
        s.editable = not names.is_empty()


func choose_muscle(index: int) -> void:
    selected = clampi(index, 0, maxi(0, names.size() - 1))
    routes.select(selected)
    draft = values.duplicate()
    if names.is_empty():
        for b in anchors:
            b.select(-1)
        for s in controls.values():
            s.set_value_no_signal(0)
        for item in readings.values():
            item.text = "—"
        dirty = true
        return
    var custom := presets.find(names[selected]) < 0
    revert.text = "Refit" if custom else "Reset"
    revert.tooltip_text = "Refit rest length and clear excitation" if custom else "Restore the named preset"
    var offset := selected * STRIDE
    var base := defaults[offset + 6] if offset + 6 < defaults.size() else values[offset + 6]
    controls[6].set_block_signals(true)
    controls[6].max_value = minf(100000, maxf(10, maxf(values[offset + 6], 3 * base)))
    controls[6].set_block_signals(false)
    for i in range(3):
        var joint := int(values[offset + 2 * i])
        anchors[i].select(maxi(0, joint) if i == 2 else joint - 1)
    for field in controls:
        controls[field].set_value_no_signal(values[offset + field])
        display_value(field)
    dirty = true


func display_value(field: int) -> void:
    var number := draft[selected * STRIDE + field]
    if field == 5:
        controls[5].editable = draft[selected * STRIDE + 4] > 0
        if not controls[5].editable:
            readings[5].text = "—"
            return
    readings[field].text = "%.1f N" % number if field == 6 else "%.0f%%" % (100 * number)


func changed(value: float, field: int) -> void:
    draft[selected * STRIDE + field] = value
    if field < 6:
        draft[selected * STRIDE + 8] = 0
    display_value(field)
    pending_edit = true


func anchor_changed(option: int, anchor: int) -> void:
    var joint := (option if option else -1) if anchor == 2 else option + 1
    draft[selected * STRIDE + 2 * anchor] = joint
    draft[selected * STRIDE + 8] = 0
    pending_edit = true


func commit_profile(profile: PackedFloat64Array, titles: PackedStringArray = names) -> bool:
    pending_edit = false
    if profile.size() != titles.size() * STRIDE or not test.set_profile(profile):
        choose_muscle(selected)
        notice("Invalid muscle route. Check the two attachments and guide.", true)
        return false
    values = test.get_profile()
    names = titles.duplicate()
    profiles[variant >> 1] = {"values": values.duplicate(), "names": names.duplicate()}
    if routes.item_count != names.size() or names.is_empty() or routes.disabled:
        update_names()
    else:
        for i in range(names.size()):
            routes.set_item_text(i, names[i])
    choose_muscle(selected)
    return replay(current)


func reset_muscle() -> void:
    var row := selected * STRIDE
    var edited := values.duplicate()
    var source := presets.find(names[selected])
    if source < 0:
        edited[row + 7] = 0
        edited[row + 8] = 0
    else:
        for i in range(STRIDE):
            edited[row + i] = defaults[source * STRIDE + i]
    commit_profile(edited)


func reset_profile() -> void:
    hit_tick = -1
    impulses.clear()
    if commit_profile(defaults, presets):
        profiles.erase(variant >> 1)


func add_route() -> void:
    if names.size() >= 32:
        return
    var row := STRIDE * selected
    var extra := defaults.slice(0, STRIDE) if names.is_empty() else values.slice(row, row + STRIDE)
    extra[7] = 0
    var titles := names.duplicate()
    titles.append("Custom %d" % (names.size() + 1))
    if commit_profile(values + extra, titles):
        choose_muscle(names.size() - 1)


func remove_route() -> void:
    if names.is_empty():
        return
    var row := STRIDE * selected
    var titles := names.duplicate()
    titles.remove_at(selected)
    commit_profile(values.slice(0, row) + values.slice(row + STRIDE), titles)


func parameter_dialog() -> void:
    editor.title = "Muscle parameters"
    add_child(editor)
    var form := GridContainer.new()
    form.columns = 2
    form.add_theme_constant_override("h_separation", 24)
    form.add_theme_constant_override("v_separation", 14)
    editor.add_child(form)
    var caption := Label.new()
    caption.text = "Muscle name"
    form.add_child(caption)
    name_input.max_length = 64
    name_input.custom_minimum_size = Vector2(230, 40)
    form.add_child(name_input)
    for field in [[6, "Capacity (N)", 0, 100000], [8, "Rest length (m)", 0.00001, 100],
                  [9, "Stiffness (N/m)", 0, 200000], [10, "Damping (N·s/m)", 0, 5000],
                  [11, "Activation time (s)", 0.001, 2]]:
        var text := Label.new()
        text.text = field[1]
        var entry := SpinBox.new()
        entry.min_value = field[2]
        entry.max_value = field[3]
        entry.step = 0.000001
        entry.custom_minimum_size = Vector2(230, 40)
        form.add_child(text)
        form.add_child(entry)
        parameter_inputs[field[0]] = entry
    editor.confirmed.connect(apply_parameters)


func open_parameters() -> void:
    if names.is_empty():
        return
    playing = false
    play.text = "Play"
    name_input.text = names[selected]
    for field in parameter_inputs:
        parameter_inputs[field].value = values[selected * STRIDE + field]
    editor.popup_centered(Vector2i(530, 410))


func apply_parameters() -> void:
    var title := name_input.text.strip_edges()
    if not Profiles.valid_name(title):
        notice("Enter a name of 1–64 characters.", true)
        return
    var titles := names.duplicate()
    titles[selected] = title
    var edited := values.duplicate()
    for field in parameter_inputs:
        var box: SpinBox = parameter_inputs[field]
        box.apply()
        var index: int = selected * STRIDE + field
        if absf(box.value - edited[index]) > 0.00000051:
            edited[index] = box.value
    commit_profile(edited, titles)


func open_file(save: bool) -> void:
    playing = false
    play.text = "Play"
    dialog.file_mode = FileDialog.FILE_MODE_SAVE_FILE if save else FileDialog.FILE_MODE_OPEN_FILE
    dialog.title = "Save muscles" if save else "Open muscles or Studio take"
    dialog.current_file = RIGS[variant >> 1].to_lower() + "-muscles.json" if save else ""
    dialog.popup_centered_ratio(0.7)


func file_chosen(path: String) -> void:
    if dialog.file_mode == FileDialog.FILE_MODE_SAVE_FILE:
        var ok := Profiles.write(path, variant >> 1, names, values, bool(variant % 2))
        notice("Saved muscle profile." if ok else "Could not save the profile.", not ok)
        return
    var imported := Profiles.read(path, variant >> 1)
    if imported.is_empty():
        notice("Choose a matching rig and a JSON file containing its muscles.", true)
    elif commit_profile(imported["values"], imported.names):
        notice("Loaded muscles. The walk and timing are unchanged.")


func compare() -> void:
    comparison = not comparison
    layout_stage()


func layout_stage() -> void:
    var stacked := comparison and (variant >> 1) in [1, 2, 3, 5]
    var area := Vector2(858, 543)
    var origin := Vector2(238, 136)
    if comparison:
        if stacked:
            area.y = 270
            trial_view.position = origin + Vector2(0, 273)
        else:
            area.x = 428
            trial_view.position = origin + Vector2(430, 0)
    else:
        trial_view.position = origin
    reference_view.visible = comparison
    ref_tag.visible = comparison
    test_tag.position = trial_view.position + Vector2(15, 10)
    trial_view.size = area
    reference_view.size = area
    accent(compare_button, comparison)
    accent(muscle_button, routed)
    dirty = true


func show_route() -> void:
    routed = not routed
    accent(muscle_button, routed)
    dirty = true


func fit_camera() -> void:
    for view in [trial_view, reference_view]:
        view.yaw = -0.5 if variant < 4 else 0.4
        view.pitch = 0.2
        view.zoom = 1.0
        view.update_camera()


func operate_camera(event: InputEvent) -> void:
    for view in [trial_view, reference_view]:
        if event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
            view.yaw -= event.relative.x * 0.01
            view.pitch = clampf(view.pitch + event.relative.y * 0.008, 0.03, 1.45)
        elif event is InputEventMouseButton and event.pressed:
            if event.button_index == MOUSE_BUTTON_WHEEL_UP:
                view.zoom = minf(5, view.zoom * 1.12)
            elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
                view.zoom = maxf(0.4, view.zoom / 1.12)
        view.update_camera()


func _unhandled_key_input(event: InputEvent) -> void:
    if dialog.visible or editor.visible or not event is InputEventKey or not event.pressed or event.echo:
        return
    match event.keycode:
        KEY_SPACE: toggle_play()
        KEY_P: toggle_prop()
        KEY_F: fit_camera()
        KEY_LEFT: step(-1)
        KEY_RIGHT: step(1)
        KEY_HOME: request_seek(0)
        KEY_1, KEY_2, KEY_3, KEY_4, KEY_5, KEY_6: pick(event.keycode - KEY_1)


func push(direction: int) -> void:
    if current == test.get_steps():
        if not replay(0):
            return
    hit_tick = current + 1
    var kick := Vector3(0, 0, direction * test.get_mass() * 0.05)
    impulses[hit_tick] = kick
    if not playing and not advance():
        return
    notice("Lateral impulse   %+.2f N·s   /   Tick %d" % [kick.z, hit_tick])


func clear_push() -> void:
    hit_tick = -1
    impulses.clear()
    notice_until = 1
    replay(current)


func step(direction: int) -> void:
    request_seek(clampi(current + direction, 0, test.get_steps()))


func request_seek(time: float) -> void:
    playing = false
    play.text = "Play"
    pending_seek = roundi(time)


func toggle_play() -> void:
    playing = not playing
    play.text = "Pause" if playing else "Play"


func advance() -> bool:
    var t := current + 1
    var impulse: Vector3 = impulses.get(t, Vector3.ZERO)
    # No partial frame is displayed if either member of the pair fails.
    baseline.save_checkpoint()
    test.save_checkpoint()
    if not baseline.advance(t, Vector3.ZERO) or not test.advance(t, impulse):
        baseline.restore_checkpoint()
        test.restore_checkpoint()
        playing = false
        play.text = "Play"
        notice("Step %d rejected. Reduce the load or reset this rig." % t, true)
        dirty = true
        return false
    current = t
    dirty = true
    return true


func replay(target: int) -> bool:
    if not baseline.restart() or not test.restart():
        fatal("Cannot restore the initial state")
        return false
    current = 0
    dirty = true
    for i in range(target):
        if not advance():
            return false
    return true


func _physics_process(_delta: float) -> void:
    if not playing or exercise or not test:
        return
    if current == test.get_steps() and not replay(0):
        return
    advance()


func _process(_delta: float) -> void:
    if not test:
        return
    if pending_edit:
        commit_profile(draft)
    if pending_seek >= 0:
        replay(pending_seek)
        pending_seek = -1
    if notice_until and Time.get_ticks_msec() >= notice_until:
        feedback.text = INTRO
        feedback.add_theme_color_override("font_color", MUTED)
        notice_until = 0
    if dirty:
        refresh()


func refresh() -> void:
    dirty = false
    var reference := baseline.get_positions()
    var actual := test.get_positions()
    var route := PackedFloat64Array()
    var offset := selected * STRIDE
    if routed and not names.is_empty():
        route = values.slice(offset, offset + 6)
    var distance := test.get_travel() * current / test.get_steps()
    trial_view.pose(actual, distance, route)
    if comparison:
        reference_view.pose(reference, distance, PackedFloat64Array())
    var max_error := 0.0
    for i in range(reference.size()):
        max_error = maxf(max_error, actual[i].distance_to(reference[i]))
    displacement.text = "Peak point difference   %.2f mm" % (max_error * 1000)
    var data := test.get_measurements()
    info.text = "Kick at tick %d" % hit_tick if hit_tick >= 0 else "No external impulse"
    stat_labels[0].text = "%d" % data[0]
    stat_labels[1].text = "%.1f N" % data[1]
    stat_labels[2].text = "%.1f N" % data[2]
    stat_labels[3].text = "%.3f m/s" % data[5]
    var m := test.muscle_sample(selected)
    if m.size() == 6:
        live_values[0].text = "%.1f mm" % (m[0] * 1000)
        live_values[1].text = "%.1f%%" % (m[3] * 100)
        live_values[2].text = "%.2f N" % m[2]
        live_values[3].text = "%.5f J" % m[4]
        live_values[4].text = "%.1f%%" % (m[5] * 100)
    else:
        for item in live_values:
            item.text = "—"
    slider_time.set_value_no_signal(current)
    clock.text = "%.3f / %.2f s" % [current / RATE, test.get_steps() / RATE]


func run_ui_checks() -> void:
    # Exercise the same rig picker, authoring commands and rendering callbacks
    # as the windowed project in a headless process.
    playing = false
    for id in range(24):
        assisted = id >= 12
        if not select_rig(id % 12):
            return fatal("Rig selection")
        choose_muscle(routes.item_count - 1)
        var count := names.size()
        add_route()
        if names.size() != count + 1:
            return fatal("Add muscle")
        open_parameters()
        name_input.text = "New muscle"
        editor.hide()
        apply_parameters()
        if names[selected] != "New muscle":
            return fatal("Edit muscle name")
        anchor_changed(1, 2)
        if not commit_profile(draft):
            return fatal("Custom guide")
        remove_route()
        if names.size() != count:
            return fatal("Remove muscle")
        choose_muscle(0)
        changed(0.3, 7)
        if not commit_profile(draft) or not replay(50):
            return fatal("Profile edit")
        refresh()
        if test.muscle_sample(0)[2] <= 0:
            return fatal("Inactive edited muscle")
        push(1)
        if current != 51:
            return fatal("Interactive kick")
        var disturbed := test.get_history()
        if not replay(51) or disturbed != test.get_history():
            return fatal("Impulse replay")
        reset_muscle()
        clear_push()
        if id == 0:
            if not commit_profile(PackedFloat64Array(), PackedStringArray()):
                return fatal("Empty profile")
            refresh()
            add_route()
            if names.size() != 1:
                return fatal("Restoring an empty profile")
            reset_profile()
        compare()
        refresh()
        await get_tree().process_frame
    print("AF_STUDIO_OK variants=24")
    get_tree().quit()
