extends "res://kit.gd"

const Stage = preload("res://stage.gd")
const DrivePanel = preload("res://drive_panel.gd")
const Profiles = preload("res://profiles.gd")
const Projects = preload("res://projects.gd")
const Takes = preload("res://takes.gd")
const Trace = preload("res://trace.gd")
const Walks = preload("res://walks.gd")
const HelpPanel = preload("res://help_panel.gd")
const RIGS := ["Human", "Dinosaur", "Crocodile", "Cheetah", "Giraffe", "Elephant"]
const PROPS := ["Sword slash", "Stone lift", "Fish shake", "Fish snatch", "Grass pluck", "Tree lift"]
const INTRO := "Drag to orbit   ·   Wheel to zoom   ·   F to fit"
const STRIDE := Profiles.STRIDE
enum Movement { WALK, JUMP, LEAP }
enum Drive { MUSCLES, MOTORS, GUIDED }
enum Document { PROFILE, LIVE, PROJECT, BAKED }
const ASSISTED_GROUPS := Projects.ASSISTED_GROUPS
const UNASSISTED_GROUPS := Projects.UNASSISTED_GROUPS

var baseline: AFBody
var test: AFBody
var reference_view := Stage.new()
var trial_view := Stage.new()
var comparison := true
var routed := true
var drive := Drive.MUSCLES
var capacity := 1.0
var dragging_capacity := false
var movement := Movement.WALK
var motion_menu: OptionButton
var seconds_per_tick := 0.004
var remaining := 0.0
var initial_height := 0.0
var variant := 1
var current := 0
var selected := 0
var playing := true
var pending_seek := -1
var hit_tick := -1
var impulses := {}
var drop_button: Button
var cycle_menu: OptionButton
var cycles := 1
var drop_at_apex := false
var released := PackedFloat64Array()
var profiles := {}
var names := PackedStringArray()
var presets := PackedStringArray()
var add_button: Button
var remove_button: Button
var parameters: Button
var revert: Button
var editor := ConfirmationDialog.new()
var estimate_button: Button
var estimator := preload("res://anatomy.gd").new()
var anatomy_prompt := ConfirmationDialog.new()
var designer := preload("res://rig_designer.gd").new()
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
var drive_menu: OptionButton
var capacity_slider: HSlider
var capacity_reading: Label
var drive_stats: Label
var custom_tab: Button
var monitor_tab: Button
var custom_widgets: Array[Control] = []
var monitor := DrivePanel.new()
var compare_button: Button
var muscle_button: Button
var trace_button: Button
var trace_dialog := FileDialog.new()
var play: Button
var slider_time: HSlider
var excitation_windows: Array[ColorRect] = []
var hold_window := ColorRect.new()
var clock: Label
var feedback: Label
var mode_text: Label
var info: Label
var ref_tag: Label
var test_tag: Label
var displacement: Label
var stat_labels: Array[Label] = []
var peak_when: Label
var routes: OptionButton
var anchors: Array[OptionButton] = []
var controls := {}
var readings := {}
var live_values: Array[Label] = []
var dialog := FileDialog.new()
var document := Document.PROFILE
# Studio's root-motion export preference does not change the live camera.
# Reserve a private range for the open design and its two flight settings.
# A template can have the same species but completely different joint IDs.
const CUSTOM_SLOT := -18
var design_text := ""
var project_travel := {}
var walk_recipes := {}
var walk_kicks := {}
var air_settings := {}
var walk_editor := preload("res://walk_editor.gd").new()
var walk_button: Button
var pose_preview := PackedVector3Array()
var project_menu := MenuButton.new()
enum ProjectItem { OPEN, SAVE, TRAVEL, BAKED, EXPORT, CREATE, EDIT }
const BakedView = preload("res://baked_view.gd")
var baked_view: BakedView
var guide := HelpPanel.new()
var help_button: Button


func _ready() -> void:
    exercise = "--exercise-ui" in OS.get_cmdline_user_args()
    set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    draw_shell()
    guide.hide()
    place(guide, 0, 0, 1440, 900)
    guide.closed.connect(close_help)
    add_child(dialog)
    dialog.access = FileDialog.ACCESS_FILESYSTEM
    dialog.filters = PackedStringArray(["*.json ; ActionFigure JSON"])
    dialog.file_selected.connect(file_chosen)
    add_child(trace_dialog)
    trace_dialog.access = FileDialog.ACCESS_FILESYSTEM
    trace_dialog.file_mode = FileDialog.FILE_MODE_SAVE_FILE
    trace_dialog.filters = PackedStringArray(["*.csv ; Drive trace"])
    trace_dialog.title = "Export joint drive trace"
    trace_dialog.file_selected.connect(save_trace)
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
    project_menu.text = "Project   ▾"
    project_menu.flat = false
    project_menu.tooltip_text = "Share the motion, rig and muscle settings with Studio, Lab or Blender."
    style_button(project_menu)
    place(project_menu, 248, 16, 110, 38)
    var popup := project_menu.get_popup()
    var skin := surface(TILE, LINE)
    skin.set_content_margin_all(8)
    popup.add_theme_stylebox_override("panel", skin)
    popup.add_theme_stylebox_override("hover", surface(ACTIVE))
    popup.add_theme_color_override("font_hover_color", LILAC)
    popup.add_theme_constant_override("v_separation", 12)
    popup.add_item("Open project…", ProjectItem.OPEN, KEY_MASK_CTRL | KEY_MASK_SHIFT | KEY_O)
    popup.add_item("Save project…", ProjectItem.SAVE, KEY_MASK_CTRL | KEY_MASK_SHIFT | KEY_S)
    popup.add_check_item("Export root motion", ProjectItem.TRAVEL)
    popup.add_item("Open baked GLB…", ProjectItem.BAKED)
    popup.add_item("Export baked GLB…", ProjectItem.EXPORT)
    popup.add_item("Create rig…", ProjectItem.CREATE)
    popup.add_item("Edit rig…", ProjectItem.EDIT)
    popup.set_item_disabled(ProjectItem.EDIT, true)
    popup.set_item_tooltip(ProjectItem.EXPORT, "Solve the portable project at 120 sample intervals per stride. Live impulses and releases require Save take.")
    popup.set_item_tooltip(ProjectItem.TRAVEL, "Use forward travel in project and GLB exports. The live camera follows the rig.")
    popup.id_pressed.connect(project_action)
    mode_text = label("", 372, 21, 326, 14, TEAL)
    button("Open take", 704, 16, 100, 38, open_file.bind(false, Document.LIVE))
    button("Save take", 812, 16, 100, 38, open_file.bind(true, Document.LIVE))
    button("Open profile", 920, 16, 116, 38, open_file.bind(false))
    button("Save profile", 1044, 16, 116, 38, open_file.bind(true))
    button("Reset rig", 1168, 16, 106, 38, reset_profile)
    help_button = button("Help   ·   F1", 1282, 16, 135, 38, open_help)
    help_button.tooltip_text = "Explore workflows, tutorials and keyboard shortcuts."
    draw_library()
    place(reference_view, 238, 136, 428, 543)
    place(trial_view, 668, 136, 428, 543)
    reference_view.gui_input.connect(operate_camera)
    trial_view.gui_input.connect(operate_camera)
    rig_title = label("", 258, 88, 280, 18)
    rig_title.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
    motion_menu = choice(546, 85, 200, change_motion)
    for title in ["Walk", "Jump", "Turning leap"]:
        motion_menu.add_item(title)
    compare_button = button("Compare", 756, 85, 106, 36, compare)
    muscle_button = button("Show route", 871, 85, 120, 36, show_route)
    trace_button = button("Export CSV", 871, 85, 120, 36, open_trace)
    trace_button.tooltip_text = "Export the edited joint’s activation and tension for the entire take."
    button("Fit", 1000, 85, 75, 36, fit_camera)
    ref_tag = label("Reference", 253, 146, 188, 15, TEAL)
    test_tag = label("Edited", 683, 146, 138, 15, LILAC)
    feedback = label(INTRO, 254, 642, 828, 14, MUTED)
    displacement = label("", 258, 697, 440, 17)
    info = label("", 704, 697, 370, 15, MUTED, HORIZONTAL_ALIGNMENT_RIGHT)
    for i in range(4):
        var x := 258 + i * 154
        panel(x, 732, 146, 62, TILE, 8)
        label(["Loaded pads", "Floor reaction", "Guide force", "Foot slip"][i], x + 10, 736, 126, 14, MUTED)
        stat_labels.append(label("", x + 10, 760, 126, 17))
    panel(874, 732, 201, 62, TILE, 8)
    label("Peak floor force so far", 884, 728, 181, 13, MUTED)
    stat_labels.append(label("", 884, 746, 181, 17, TEAL))
    peak_when = label("", 884, 767, 181, 13, MUTED)
    drive_stats = label("", 258, 798, 817, 14, TEAL)
    button("|‹", 258, 834, 42, 40, request_seek.bind(0.0))
    button("‹", 306, 834, 42, 40, step.bind(-1))
    play = button("Pause", 354, 834, 88, 40, toggle_play)
    button("›", 448, 834, 42, 40, step.bind(1))
    slider_time = slider(509, 840, 384, 0, 270, 1, request_seek)
    for i in range(Takes.MAX_CYCLES):
        var window := ColorRect.new()
        place(window, 516, 875, 370, 5)
        window.tooltip_text = "Excitation window of the selected muscle"
        excitation_windows.append(window)
    place(hold_window, 516, 875, 0, 5)
    hold_window.color = LILAC
    hold_window.tooltip_text = "Landing hold · The solver keeps running with the final pose as its target"
    clock = label("", 897, 840, 173, 15, MUTED, HORIZONTAL_ALIGNMENT_RIGHT)
    custom_tab = button("Custom muscles", 1121, 88, 154, 36, show_monitor.bind(false))
    monitor_tab = button("Drive monitor", 1285, 88, 132, 36, show_monitor.bind(true))
    var first := get_child_count()
    draw_inspector()
    for i in range(first, get_child_count()):
        custom_widgets.append(get_child(i))
    place(monitor, 1098, 132, 342, 768)
    monitor.edited.connect(apply_condition)
    monitor.inspect_tick.connect(request_seek)
    show_monitor(false)
    parameter_dialog()
    add_child(estimator)
    estimator.applied.connect(apply_estimate)
    anatomy_prompt.title = "Load anatomy"
    anatomy_prompt.get_ok_button().text = "Replace routes"
    anatomy_prompt.confirmed.connect(load_anatomy)
    add_child(anatomy_prompt)
    add_child(designer)
    walk_editor.hide()
    place(walk_editor, 1098, 72, 342, 828)
    walk_editor.submitted.connect(apply_walk)
    walk_editor.seek_requested.connect(seek_stride)
    walk_editor.previewed.connect(preview_walk)
    walk_editor.closed.connect(toggle_walk_editor)


func draw_library() -> void:
    label("Rig library", 22, 94, 190, 20)
    for i in range(6):
        var b := button("%d    %s" % [i + 1, RIGS[i]], 19, 135 + 49 * i, 198, 41, pick.bind(i))
        b.alignment = HORIZONTAL_ALIGNMENT_LEFT
        b.text = "   " + b.text
        rig_cards.append(b)
    prop_button = button("", 19, 437, 198, 42, toggle_prop)
    drop_button = button("Drop at apex", 19, 487, 198, 36, toggle_drop)
    drop_button.tooltip_text = "Release halfway through an unassisted jump at the planned apex. Gold marks the released mass."
    cycle_menu = choice(19, 485, 198, change_cycles)
    for i in range(1, Takes.MAX_CYCLES + 1):
        cycle_menu.add_item("1 walk cycle" if i == 1 else "%d walk cycles" % i)
    cycle_menu.tooltip_text = "Keep momentum and muscle history between strides. A shorter walk keeps all recorded kicks."
    label("Drive", 22, 537, 190, 17)
    drive_menu = choice(19, 571, 198, change_drive)
    for title in ["Muscles only", "Motors", "Motors + guide"]:
        drive_menu.add_item(title)
    drive_menu.tooltip_text = "Muscles only uses opposing tension routes. Motors can run with or without a ground guide."
    label("Tension scale", 22, 614, 128, 14, MUTED)
    capacity_reading = label("", 147, 614, 70, 14, LILAC, HORIZONTAL_ALIGNMENT_RIGHT)
    capacity_slider = slider(19, 643, 198, 0, 2, 0.01, change_capacity)
    capacity_slider.drag_started.connect(func(): dragging_capacity = true)
    capacity_slider.drag_ended.connect(finish_capacity_drag)
    capacity_slider.tooltip_text = "Scale locomotion muscle capacity on the edited rig. The reference stays at 100%. The muscle editor controls additional routes."
    label("Chest impulse", 22, 686, 192, 17)
    button("Kick left", 19, 728, 95, 42, push.bind(-1))
    button("Kick right", 122, 728, 95, 42, push.bind(1))
    button("Clear impulse", 19, 779, 198, 38, clear_push)
    walk_button = button("Edit walk   ·   K", 19, 835, 198, 42, toggle_walk_editor)
    walk_button.tooltip_text = "K  ·  Edit motion settings and walk keys"


func show_monitor(enabled: bool) -> void:
    enabled = enabled and drive == Drive.MUSCLES
    for widget in custom_widgets:
        widget.visible = not enabled
    monitor.visible = enabled
    accent(custom_tab, not enabled)
    accent(monitor_tab, enabled)
    monitor_tab.disabled = drive != Drive.MUSCLES
    monitor_tab.tooltip_text = "Inspect and weaken installed routes" if drive == Drive.MUSCLES else "Select Muscles only to inspect the drive"
    muscle_button.visible = not enabled
    trace_button.visible = enabled
    dirty = true


func bind_monitor(keep_joint: bool) -> void:
    if drive == Drive.MUSCLES:
        var prop: String = PROPS[variant >> 1].get_slice(" ", 0) if variant % 2 else ""
        monitor.bind(test, prop, keep_joint)
    show_monitor(monitor.visible)


func apply_condition(point: int, channel: int, strength: float, tau_ms: float) -> void:
    if drive != Drive.MUSCLES:
        return
    var candidate := test.fork_start(capacity)
    if not candidate or not candidate.set_condition(point, channel, strength, tau_ms) or not stage_edited(candidate, impulses, drop_at_apex):
        bind_monitor(true)
        notice("Drive change rejected. The previous trial is unchanged.", true)
        return
    bind_monitor(true)
    notice("Drive settings applied to the edited rig.")


func draw_inspector() -> void:
    routes = choice(1121, 138, 204, choose_muscle)
    add_button = button("+", 1333, 138, 38, 36, add_route)
    add_button.tooltip_text = "Duplicate this muscle or add a new one"
    remove_button = button("−", 1379, 138, 38, 36, remove_route)
    remove_button.tooltip_text = "Remove this muscle"
    add_control(7, "Excitation", 190, 0, 1, 0.01)
    add_control(6, "Capacity", 252, 0, 1000, 0.1)
    var install := button("Load anatomy", 1121, 321, 154, 36, confirm_anatomy)
    install.tooltip_text = "Fit illustrative muscle groups to this skeleton’s unloaded reference pose."
    estimate_button = button("Estimate", 1285, 321, 132, 36, open_estimate)
    estimate_button.tooltip_text = "Estimate the selected route’s force from muscle mass and fibre geometry."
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


func rig_slot() -> int:
    return (variant >> 1) if design_text.is_empty() else CUSTOM_SLOT


func rig_name() -> String:
    return RIGS[variant >> 1] if design_text.is_empty() else test.get_design_name()


func pick(id: int) -> void:
    select_rig(2 * id + variant % 2, {}, drive, false, true)


func toggle_prop() -> void:
    select_rig(variant ^ 1)


func change_motion(index: int) -> void:
    var previous := movement
    movement = index as Movement
    if select_rig(variant):
        playing = true
        play.text = "Pause"
    else:
        movement = previous
    motion_menu.select(movement)


func change_cycles(index: int) -> void:
    if not cycle_menu.visible or index + 1 == cycles:
        return
    # Preserve the current frame and timed events. Refuse to discard a
    # later kick when shortening an existing recording.
    var last := (index + 1) * test.get_action_steps()
    for tick in impulses:
        if tick > last:
            cycle_menu.select(cycles - 1)
            notice("Clear later impulses before shortening this walk.", true)
            return
    var record := {
        "id": test.get_motion_id(), "tick": mini(last, current), "cycles": index + 1,
        "recipe": test.get_walk_recipe(), "refinement": test.get_refinement(), "kick": test.get_walk_kick(),
        "muscle_only": true, "capacity": capacity, "condition": test.get_condition(),
        "names": names, "values": values, "impulses": impulses, "drop_at_apex": false,
    }
    if not select_rig(variant, record, drive, true):
        cycle_menu.select(cycles - 1)
        notice("Could not replay this walk. The previous duration is unchanged.", true)


func change_drive(index: int) -> void:
    if not select_rig(variant, {}, index as Drive):
        drive_menu.select(drive)


func sync_drive_controls() -> void:
    drive_menu.select(drive)
    capacity_slider.editable = drive == Drive.MUSCLES
    capacity_slider.set_value_no_signal(capacity)
    capacity_reading.text = "%.0f%%" % (100 * capacity) if capacity_slider.editable else "—"


func finish_capacity_drag(modified: bool) -> void:
    dragging_capacity = false
    if modified:
        change_capacity(capacity_slider.value)


func change_capacity(value: float) -> void:
    if drive != Drive.MUSCLES:
        return
    # Replay can require over 500 solver steps. While the user drags,
    # preview the scale and apply it once on release.
    if dragging_capacity:
        capacity_reading.text = "%.0f%%" % (100 * value)
        return
    if capacity == value:
        return
    var candidate := test.fork_start(value)
    if not candidate or not stage_edited(candidate, impulses, drop_at_apex):
        sync_drive_controls()
        notice("Tension change rejected. The previous trial is unchanged.", true)
        return
    capacity = value
    sync_drive_controls()


func set_timeline(span: int) -> void:
    cycles = span
    cycle_menu.visible = drive == Drive.MUSCLES and movement == Movement.WALK
    cycle_menu.select(cycles - 1)
    drop_button.visible = not cycle_menu.visible
    slider_time.set_block_signals(true)
    slider_time.max_value = test.get_steps()
    slider_time.set_block_signals(false)


func select_rig(id: int, record: Dictionary = {}, mode: Drive = drive,
                resize_walk := false, use_template := false) -> bool:
    var index := id >> 1
    var next_design: String = record.get("design_text", "")
    if not use_template and (record.is_empty() or resize_walk) and (variant >> 1) == index:
        next_design = design_text
    var slot := index if next_design.is_empty() else CUSTOM_SLOT
    # A project also stores motion settings, keys and presentation flags.
    # Only a change in rig identity invalidates other actions in its slot.
    var changing_design := next_design != design_text
    if changing_design and not next_design.is_empty() and not design_text.is_empty() and (variant >> 1) == index:
        changing_design = Projects.design_from(next_design) != Projects.design_from(design_text)
    var group: int = ASSISTED_GROUPS[movement] if mode == Drive.GUIDED else UNASSISTED_GROUPS[movement]
    if not record.is_empty():
        if record.id % 12 != id:
            return false
        group = int(record.id / 12)
        mode = Drive.GUIDED if group in ASSISTED_GROUPS else (Drive.MUSCLES if record.muscle_only else Drive.MOTORS)
    var jumping := group >= 2
    var guided := mode == Drive.GUIDED
    var muscles := mode == Drive.MUSCLES
    var scale_factor: float = record.get("capacity", 1.0 if changing_design else capacity) if muscles else 1.0
    var clip := id + RIGS.size() * 2 * group
    var span: int = record.get("cycles", cycles if muscles and not jumping and not changing_design else 1)
    var same_rig := test != null and not changing_design and (variant >> 1) == index and drive == Drive.MUSCLES and muscles
    var inherit := same_rig and record.is_empty()
    var condition: PackedFloat64Array = record.get("condition", PackedFloat64Array(Takes.DEFAULT_CONDITION))
    if inherit:
        condition = test.get_condition()
    var recipe: PackedFloat64Array = record.get("recipe", PackedFloat64Array())
    var kick: float = record.get("kick", 0.0)
    if record.is_empty():
        if jumping:
            var air: Dictionary = air_settings.get(slot + movement * RIGS.size(), {})
            recipe = air.get("recipe", PackedFloat64Array())
            kick = air.get("kick", 0.0)
        else:
            recipe = walk_recipes.get(slot, PackedFloat64Array())
            kick = walk_kicks.get(slot, 0.0)
    if not next_design.is_empty() and recipe.is_empty():
        recipe = PackedFloat64Array(Projects.DEFAULT_WALK)
    var previous: Dictionary = profiles.get(slot, {})
    var profile: Variant = record.get("values", previous.get("values"))
    # A scheduled kick has no absolute tick to preserve. If no manual
    # impulses are recorded, allow the new run to select a stable grid.
    var resample: bool = resize_walk and kick != 0 and record.impulses.is_empty()
    var level: int = -1 if resample else record.get("refinement", -1)
    var pair := Walks.prepare(clip, recipe, level, muscles,
                             scale_factor, span, condition, profile, inherit, kick, next_design)
    if pair.is_empty():
        notice("Motion unavailable. Previous take retained.", true)
        return false
    var a: AFBody = pair.reference
    var b: AFBody = pair.edited
    var new_defaults: PackedFloat64Array = pair.defaults
    var start_height := b.get_height()
    var packet := PackedFloat64Array()
    # Recreate a take on independent bodies. Do not discard the open trial
    # until every recorded step through the playhead has been accepted.
    if not record.is_empty():
        var cursor: int = record.tick
        if resample:
            cursor = roundi(float(cursor) * b.get_action_steps() / test.get_action_steps())
        if cursor < 0 or cursor > b.get_steps():
            return false
        for tick in range(1, cursor + 1):
            if not step_pair(a, b, tick, record.impulses, record.drop_at_apex, packet).is_empty():
                return false
        if resize_walk:
            # Resizing moves a project kick even when the stride grid is
            # unchanged. Check the future as well as the current tick.
            if not resample and not recipe.is_empty() and not Walks.trial(b, record.impulses):
                return false
            # Changing duration leaves the inspector, camera and selected
            # route intact. Publish both sides only after a full replay.
            baseline = a
            test = b
            current = cursor
            seconds_per_tick = b.get_dt()
            initial_height = start_height
            pending_seek = -1
            remaining = 0
            dirty = true
            set_timeline(span)
            sync_walk_editor(true)
            layout_stage()
            if current == test.get_steps():
                playing = false
            play.text = "Pause" if playing else ("Replay" if current == test.get_steps() else "Play")
            return true
        movement = (Movement.WALK if not jumping else (Movement.JUMP if group % 2 == 0 else Movement.LEAP))
        motion_menu.select(movement)
        # Reopening a recording of the current design replaces just that
        # action. A different design cannot inherit any cached joint IDs.
        if slot == CUSTOM_SLOT and changing_design:
            walk_recipes.erase(slot)
            walk_kicks.erase(slot)
            for flight in [Movement.JUMP, Movement.LEAP]:
                air_settings.erase(slot + flight * RIGS.size())
        profiles[slot] = {"values": record["values"].duplicate(), "names": record.names.duplicate()}
        project_travel[slot] = record.get("travel", true)
    design_text = next_design
    project_menu.get_popup().set_item_disabled(ProjectItem.EDIT, design_text.is_empty())
    remember_settings(slot, recipe, kick)
    if not record.is_empty():
        playing = false
        play.text = "Replay" if record.tick == b.get_steps() else "Play"
    elif test and current == test.get_steps():
        playing = true
        play.text = "Pause"
    baseline = a
    test = b
    drive = mode
    capacity = scale_factor
    sync_drive_controls()
    seconds_per_tick = b.get_dt()
    remaining = 0.0
    initial_height = start_height
    variant = id
    project_menu.get_popup().set_item_checked(ProjectItem.TRAVEL, project_travel.get(slot, true))
    bind_monitor(same_rig and record.is_empty())
    if muscles and not record.is_empty() and test.get_condition() != PackedFloat64Array(Takes.DEFAULT_CONDITION):
        show_monitor(true)
    notice_until = 1
    defaults = new_defaults
    values = test.get_profile()
    pending_edit = false
    pending_seek = -1
    current = record.get("tick", 0)
    impulses = record.get("impulses", {}).duplicate()
    hit_tick = -1
    for tick in impulses:
        hit_tick = maxi(hit_tick, tick)
    set_timeline(span)
    var acting := bool(id % 2)
    drop_at_apex = record.get("drop_at_apex", false)
    released = packet
    drop_button.disabled = not acting or guided or not jumping
    update_drop()
    var labels := test.get_labels()
    presets = pair.presets
    names = profiles[slot].names if profiles.has(slot) else presets.duplicate()
    update_names()
    for i in range(3):
        anchors[i].clear()
        if i == 2:
            anchors[i].add_item("None")
        for j in range(1, labels.size()):
            anchors[i].add_item(labels[j])
    if not record.is_empty():
        selected = 0
        for i in range(names.size()):
            if values[i * STRIDE + 7] > 0:
                selected = i
                break
    choose_muscle(selected)
    for i in range(rig_cards.size()):
        accent(rig_cards[i], i == index and design_text.is_empty())
    var prop: String = PROPS[index].get_slice(" ", 0) if jumping else PROPS[index]
    prop_button.text = ("✓   " if acting else "+   ") + prop
    accent(prop_button, acting)
    rig_title.text = rig_name() + ("   /   " + prop if acting else "")
    rig_title.tooltip_text = rig_title.text if design_text.is_empty() else "Custom rig · " + rig_title.text
    var binding := baseline if baseline else (test if released.is_empty() else test.fork_start(capacity))
    trial_view.bind_rig(binding, index, acting)
    reference_view.bind_rig(binding, index, acting)
    fit_camera()
    layout_stage()
    sync_walk_editor()
    return true


func remember_settings(index: int, recipe: PackedFloat64Array, kick: float) -> void:
    if movement != Movement.WALK:
        var slot := index + movement * RIGS.size()
        if recipe.is_empty():
            air_settings.erase(slot)
        else:
            air_settings[slot] = {"recipe": recipe.duplicate(), "kick": kick}
        return
    if recipe.is_empty():
        walk_recipes.erase(index)
    else:
        walk_recipes[index] = recipe.duplicate()
    if kick == 0:
        walk_kicks.erase(index)
    else:
        walk_kicks[index] = kick


func sync_walk_editor(keep_joint := false) -> void:
    pose_preview.clear()
    accent(walk_button, walk_editor.visible)
    var keys := maxi(0, (test.get_walk_recipe().size() - Takes.RECIPE_HEADER) / Takes.KEY_WIDTH)
    walk_button.text = ["Edit walk   ·   K", "Edit jump   ·   K", "Edit leap   ·   K"][movement]
    if keys:
        walk_button.text = "Edit walk   ·   %d keys" % keys
    if walk_editor.visible:
        walk_editor.bind(test, current, keep_joint, design_text)
    dirty = true


func toggle_walk_editor() -> void:
    walk_editor.visible = not walk_editor.visible
    if walk_editor.visible:
        playing = false
        play.text = "Play"
    sync_walk_editor()


func preview_walk(points: PackedVector3Array) -> void:
    if walk_editor.changed:
        playing = false
        play.text = "Play"
    pose_preview = points
    dirty = true


func seek_stride(step_index: int) -> void:
    var n := test.get_action_steps()
    request_seek(mini(current / n, cycles - 1) * n + roundi(step_index * n / 120.0))


# Airborne actions have a separate landing hold. Keep flight phase
# through touchdown, then preserve the elapsed time on the ground.
func map_tick(tick: int, candidate: AFBody) -> int:
    var n := test.get_action_steps()
    var next := candidate.get_action_steps()
    if tick == test.get_steps():
        return candidate.get_steps()
    if movement == Movement.WALK or tick <= n:
        return roundi(float(tick) * next / n)
    var elapsed := (tick - n) * seconds_per_tick
    return mini(candidate.get_steps(), next + maxi(1, roundi(elapsed / candidate.get_dt())))


func trial_events(body: AFBody, events: Dictionary) -> bool:
    var probe := body.fork_start(capacity)
    if not probe:
        return false
    var packet := PackedFloat64Array()
    for tick in range(1, probe.get_steps() + 1):
        if not advance_edited(probe, tick, events, drop_at_apex, packet).is_empty():
            return false
    return true


func apply_walk(input: PackedFloat64Array, key: int, kick: float) -> void:
    if not walk_editor.visible or key < -1 or key >= 120 or input.is_empty():
        return walk_editor.rejected()
    if key >= 0 and movement != Movement.WALK:
        return walk_editor.rejected()
    var plain := design_text.is_empty() and kick == 0 and input == PackedFloat64Array(Projects.DEFAULT_WALK)
    var recipe := PackedFloat64Array() if plain else input
    var muscles := drive == Drive.MUSCLES
    var condition := test.get_condition() if muscles else PackedFloat64Array(Takes.DEFAULT_CONDITION)
    var pair := Walks.prepare(test.get_motion_id(), recipe, -1, muscles,
                              capacity, cycles, condition, values, false, kick, design_text)
    if pair.is_empty():
        return walk_editor.rejected()
    var a: AFBody = pair.reference
    var b: AFBody = pair.edited
    var n := test.get_action_steps()
    var next := b.get_action_steps()
    var cursor := current if pending_seek < 0 else pending_seek
    var target := map_tick(cursor, b)
    if key == 0:
        # A stride has a single seam key, addressable from either end.
        target = roundi(float(cursor) / n) * next
    elif key > 0:
        target = mini(cursor / n, cycles - 1) * next + roundi(key * next / 120.0)
    # Preserve impulse magnitudes and their fractional stride times. Never
    # merge two events which resolve to the same tick on a coarser clock.
    var events := {}
    var last := -1
    for tick in impulses:
        var mapped := maxi(1, map_tick(tick, b))
        if mapped > b.get_steps() or events.has(mapped):
            walk_editor.rejected()
            notice("Two impulses share a tick. Clear impulses or adjust timing.", true)
            return
        events[mapped] = impulses[tick]
        last = maxi(last, mapped)
    if (not events.is_empty() or drop_at_apex or plain) and not trial_events(b, events):
        return walk_editor.rejected()
    if plain and not Walks.trial(a):
        return walk_editor.rejected()
    var start := b.get_height()
    var packet := PackedFloat64Array()
    for tick in range(1, target + 1):
        if not step_pair(a, b, tick, events, drop_at_apex, packet).is_empty():
            return walk_editor.rejected()
    baseline = a
    test = b
    released = packet
    remember_settings(rig_slot(), recipe, kick)
    defaults = pair.defaults
    values = b.get_profile()
    impulses = events
    hit_tick = last
    pending_seek = -1
    current = target
    remaining = 0
    seconds_per_tick = b.get_dt()
    initial_height = start
    playing = false
    play.text = "Replay" if current == b.get_steps() else "Play"
    set_timeline(cycles)
    bind_monitor(true)
    sync_walk_editor(true)
    layout_stage()
    notice("Motion applied   ·   %.3f s" % (next * seconds_per_tick))


func update_names() -> void:
    routes.clear()
    for title in names:
        routes.add_item(title)
    add_button.disabled = names.size() >= 32
    remove_button.disabled = names.is_empty()
    parameters.disabled = names.is_empty()
    estimate_button.disabled = names.is_empty()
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
    controls[6].max_value = minf(100000, maxf(10, maxf(1.5 * values[offset + 6], 3 * base)))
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
    var candidate := test.fork_start(capacity)
    if profile.size() != titles.size() * STRIDE or not candidate or not candidate.set_profile(profile) or not stage_edited(candidate, impulses, drop_at_apex):
        choose_muscle(selected)
        notice("Profile rejected. Check the route and force. The last trial is unchanged.", true)
        return false
    publish_profile(titles)
    return true


func publish_profile(titles: PackedStringArray) -> void:
    values = test.get_profile()
    names = titles.duplicate()
    profiles[rig_slot()] = {"values": values.duplicate(), "names": names.duplicate()}
    if routes.item_count != names.size() or names.is_empty() or routes.disabled:
        update_names()
    else:
        for i in range(names.size()):
            routes.set_item_text(i, names[i])
    choose_muscle(selected)


# A change may fail many ticks after the editor accepted its parameters.
# Keep the two previews, event log and handoff packet on the same timeline.
func stage_edited(candidate: AFBody, events: Dictionary, drop: bool) -> bool:
    if not candidate or candidate.get_tick() != 0 or candidate.get_steps() != test.get_steps():
        return false
    var packet := PackedFloat64Array()
    for tick in range(1, current + 1):
        if not advance_edited(candidate, tick, events, drop, packet).is_empty():
            return false
    test = candidate
    released = packet
    remaining = 0
    dirty = true
    return true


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
    var candidate := test.fork_start(1.0)
    if not candidate or (drive == Drive.MUSCLES and not candidate.set_condition(0, -1, 1, 2)) or not candidate.set_profile(defaults) or not stage_edited(candidate, {}, false):
        notice("Could not reset this rig. The previous trial is unchanged.", true)
        return
    pending_edit = false
    capacity = 1.0
    sync_drive_controls()
    drop_at_apex = false
    update_drop()
    hit_tick = -1
    impulses.clear()
    bind_monitor(true)
    publish_profile(presets)
    profiles.erase(rig_slot())


func add_route() -> void:
    if names.size() >= 32:
        return
    var row := STRIDE * selected
    var extra := defaults.slice(0, STRIDE) if names.is_empty() else values.slice(row, row + STRIDE)
    if extra.size() != STRIDE:
        notice("Load a matching muscle profile to start this rig.", true)
        return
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


func confirm_anatomy() -> void:
    playing = false
    play.text = "Play"
    var profile := test.get_anatomy()
    if profile.is_empty():
        return notice("The rig has no reference anatomy.", true)
    anatomy_prompt.dialog_text = ("Replace the current routes with %d estimated groups for %s?\n" +
        "The left knee starts with a 1%% pull at 18–55%% of the motion.\n" +
        "These example capacities apply to custom muscles. The balance drive stays unchanged.") % [
        profile.names.size(), rig_name()]
    anatomy_prompt.popup_centered()


func load_anatomy() -> void:
    var profile := test.get_anatomy()
    if profile.is_empty() or not commit_profile(profile["values"], profile.names):
        return notice("Unable to apply this anatomy.", true)
    choose_muscle(0)
    notice("Estimated muscle groups loaded. Choose Estimate to adjust a capacity.")


func open_estimate() -> void:
    if names.is_empty() or not estimator.prepare(test, names[selected]):
        return notice("No estimate available for this route.", true)
    playing = false
    play.text = "Play"
    estimator.popup_centered(Vector2i(560, 408))


func apply_estimate(force: float) -> void:
    var edited := values.duplicate()
    edited[selected * STRIDE + 6] = force
    if commit_profile(edited):
        notice("Capacity updated to %.3f N." % force)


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
                  [11, "Activation time (s)", 0.001, 2], [12, "Onset (0–1)", 0, 1],
                  [13, "Release (0–1)", 0, 1]]:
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
    editor.popup_centered(Vector2i(530, 530))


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
        if box.get_line_edit().has_focus():
            box.apply()
        var index: int = selected * STRIDE + field
        if absf(box.value - edited[index]) > 0.00000051:
            edited[index] = box.value
    if edited[selected * STRIDE + 12] >= edited[selected * STRIDE + 13]:
        notice("Onset must be before release.", true)
        return
    commit_profile(edited, titles)


func open_trace() -> void:
    if not monitor.visible or drive != Drive.MUSCLES:
        return
    var point := monitor.joint.selected + 1
    var joint_name := monitor.joints[point].to_lower().replace(" ", "-")
    trace_dialog.current_file = "%s-%s-drive.csv" % [RIGS[variant >> 1].to_lower(), joint_name]
    trace_dialog.popup_centered_ratio(0.7)


func save_trace(path: String) -> void:
    if not monitor.visible or drive != Drive.MUSCLES:
        return
    var joint := monitor.joint.selected + 1
    var csv := Trace.generate(test, joint, impulses, drop_at_apex)
    if csv.is_empty():
        notice("Trace unavailable. Check that the edited take finishes with foot support.", true)
    elif not Trace.write(path, csv):
        notice("Could not save the trace. Choose a writable .csv file.", true)
    else:
        notice("Exported %d intervals for %s." % [test.get_steps(), monitor.joints[joint]])


func project_action(item: int) -> void:
    match item:
        ProjectItem.CREATE, ProjectItem.EDIT:
            if baked_view or designer.visible:
                return
            var draft := ""
            if item == ProjectItem.EDIT:
                if design_text.is_empty() or not portable_ready():
                    return
                draft = Projects.encode(test, names, impulses, drop_at_apex, project_travel.get(rig_slot(), true), design_text)
                if draft.is_empty():
                    notice("Finish editing the take before changing this rig.", true)
                    return
            playing = false
            play.text = "Play"
            designer.present(variant >> 1, draft)
        ProjectItem.BAKED:
            open_file(false, Document.BAKED)
        ProjectItem.EXPORT:
            open_file(true, Document.BAKED)
        ProjectItem.OPEN, ProjectItem.SAVE:
            open_file(item == ProjectItem.SAVE, Document.PROJECT)
        ProjectItem.TRAVEL:
            var index := rig_slot()
            project_travel[index] = not project_travel.get(index, true)
            project_menu.get_popup().set_item_checked(item, project_travel[index])
            notice("Project and GLB exports will use " + ("forward travel." if project_travel[index] else "in-place motion."))


func open_file(save: bool, kind := Document.PROFILE) -> void:
    if save and kind in [Document.PROJECT, Document.BAKED] and not portable_ready():
        return
    dialog.filters = PackedStringArray(["*.glb ; ActionFigure GLB" if kind == Document.BAKED else "*.json ; ActionFigure JSON"])
    document = kind
    playing = false
    play.text = "Play"
    dialog.file_mode = FileDialog.FILE_MODE_SAVE_FILE if save else FileDialog.FILE_MODE_OPEN_FILE
    dialog.title = "Save muscles" if save else "Open muscles or Studio take"
    dialog.current_file = RIGS[variant >> 1].to_lower() + "-muscles.af.json" if save else ""
    if kind == Document.LIVE:
        dialog.title = "Save live take" if save else "Open live take"
        dialog.current_file = RIGS[variant >> 1].to_lower() + ".aftake.json" if save else ""
    elif kind == Document.BAKED:
        dialog.title = "Bake project to GLB   ·   Offline solver" if save else "Play a baked ActionFigure GLB"
        if save:
            var motion := ["walk", "jump", "leap"][movement] as String
            var suffix := "-prop" if variant % 2 else ""
            dialog.current_file = "%s-%s%s.glb" % [RIGS[variant >> 1].to_lower(), motion, suffix]
    elif kind == Document.PROJECT:
        dialog.title = "Save Studio project" if save else "Open Studio project"
        dialog.current_file = RIGS[variant >> 1].to_lower() + "-project.af.json" if save else ""
    dialog.popup_centered_ratio(0.7)


func import_project(data: Dictionary) -> bool:
    if data.has("error"):
        notice(data.error, true)
        return false
    if baked_view:
        return false
    if not data.has("id") or not select_rig(data.id % 12, data):
        if data.has("design_text"):
            return preview_design(data.design_text)
        notice("Project rejected. Check muscle attachments and the drive condition.", true)
        return false
    var recipe := test.get_motion_recipe()
    if recipe.is_empty():
        notice("Project opened at tick zero. Press Space to play.")
    elif movement != Movement.WALK:
        notice("Flight settings loaded. Press Space to play.")
    else:
        notice("Live walk   ·   %d keys   ·   %.3f× speed   ·   Space to play" % [int((recipe.size() - 8) / 5), recipe[0]])
    return true


func preview_design(text: String) -> bool:
    var clip := BakedView.Clip.new()
    if baked_view or not clip.decode(AFWalkCompiler.new().preview_design(text)) or not clip.custom:
        notice("Custom rig rejected. Check its bones, muscles and motion in Studio.", true)
        return false
    clip.title = "Live unavailable · Baked preview · " + clip.title
    return show_bake(clip)


func portable_ready() -> bool:
    if not impulses.is_empty() or drop_at_apex:
        notice(Projects.LIVE_ONLY, true)
        return false
    if walk_editor.visible and walk_editor.changed:
        notice("Apply or revert the motion draft before exporting.", true)
        return false
    if pending_edit:
        notice("Finish the muscle edit before exporting.", true)
        return false
    return true


func export_bake(path: String) -> bool:
    if not portable_ready():
        return false
    if not path.is_absolute_path() or not path.to_lower().ends_with(".glb"):
        notice("Choose a file with the .glb extension.", true)
        return false
    var text := Projects.encode(test, names, impulses, drop_at_apex, project_travel.get(rig_slot(), true), design_text)
    var ok := not text.is_empty() and AFWalkCompiler.new().bake_project(text, ProjectSettings.globalize_path(path))
    if ok:
        notice("Project baked to GLB. Choose Open baked GLB to view it.")
    else:
        notice("GLB export failed. Check the motion and destination.", true)
    return ok


func save_project(path: String) -> bool:
    if not portable_ready():
        return false
    if not path.to_lower().ends_with(".af.json"):
        notice("Save the project with the .af.json extension.", true)
        return false
    var text := Projects.encode(test, names, impulses, drop_at_apex, project_travel.get(rig_slot(), true), design_text)
    var ok := Profiles.write_text(path, text)
    notice("Saved Studio project." if ok else "Could not save this project. Try Save take.", not ok)
    return ok


func open_bake(path: String) -> bool:
    var clip := BakedView.Clip.new()
    if baked_view or not clip.read(path):
        return false
    return show_bake(clip)


func show_bake(clip: BakedView.Clip) -> bool:
    playing = false
    play.text = "Play"
    project_menu.set_disable_shortcuts(true)
    var focus := get_viewport().gui_get_focus_owner()
    if focus:
        focus.release_focus()
    baked_view = BakedView.new()
    baked_view.clip = clip
    baked_view.closed.connect(close_bake)
    baked_view.help_requested.connect(open_help)
    place(baked_view, 0, 0, 1440, 900)
    return true


func close_bake() -> void:
    baked_view = null
    project_menu.set_disable_shortcuts(false)


func encode_take() -> String:
    return Takes.encode(test.get_motion_id(), current, test, names, impulses, drop_at_apex,
                        design_text, project_travel.get(rig_slot(), true))


func file_chosen(path: String) -> void:
    var kind := document
    document = Document.PROFILE
    if kind == Document.BAKED:
        if dialog.file_mode == FileDialog.FILE_MODE_SAVE_FILE:
            export_bake(path)
        elif not open_bake(path):
            notice("Choose a valid ActionFigure GLB. The live take is unchanged.", true)
        return
    if kind == Document.PROJECT:
        if dialog.file_mode == FileDialog.FILE_MODE_SAVE_FILE:
            save_project(path)
        else:
            import_project(Projects.read(path))
        return
    if kind == Document.LIVE:
        if dialog.file_mode == FileDialog.FILE_MODE_SAVE_FILE:
            var saved := Takes.write(path, encode_take())
            notice("Saved live take." if saved else "Could not save the live take.", not saved)
        else:
            var data := Takes.read(path)
            var ok := not data.is_empty() and select_rig(data.id % 12, data)
            notice("Restored live take." if ok else "Incompatible or invalid take. No changes applied.", not ok)
        return
    if dialog.file_mode == FileDialog.FILE_MODE_SAVE_FILE:
        var ok := Profiles.write(path, variant >> 1, names, values, bool(variant % 2), Projects.design_from(design_text))
        notice("Saved muscle profile." if ok else "Could not save the profile.", not ok)
        return
    var imported := Profiles.read(path, variant >> 1, Projects.design_from(design_text))
    if imported.is_empty():
        notice("Choose a matching rig and a JSON file containing its muscles.", true)
    elif commit_profile(imported["values"], imported.names):
        for i in range(names.size()):
            if values[i * STRIDE + 7] > 0:
                choose_muscle(i)
                break
        notice("Loaded muscles. Motion and timing are unchanged.")


func compare() -> void:
    comparison = not comparison
    layout_stage()


func layout_stage() -> void:
    var both := comparison and baseline != null
    compare_button.disabled = baseline == null
    ref_tag.text = "Reference"
    compare_button.tooltip_text = "" if baseline else "No reference completed the motion."
    if baseline and baseline.get_steps() != test.get_steps():
        ref_tag.text = "Reference   ·   %.1f Hz" % (1.0 / baseline.get_dt())
        compare_button.tooltip_text = "Reference sampled at the edited time using a separate physics clock."
    var stacked := both and (variant >> 1) in [1, 2, 3, 5]
    var area := Vector2(858, 543)
    var origin := Vector2(238, 136)
    if both:
        if stacked:
            area.y = 270
            trial_view.position = origin + Vector2(0, 273)
        else:
            area.x = 428
            trial_view.position = origin + Vector2(430, 0)
    else:
        trial_view.position = origin
    reference_view.visible = both
    ref_tag.visible = both
    test_tag.position = trial_view.position + Vector2(15, 10)
    trial_view.size = area
    reference_view.size = area
    accent(compare_button, both)
    accent(muscle_button, routed)
    dirty = true


func show_route() -> void:
    routed = not routed
    accent(muscle_button, routed)
    dirty = true


func fit_camera() -> void:
    dirty = true
    for view in [trial_view, reference_view]:
        view.yaw = -0.5 if variant < 4 else 0.4
        view.pitch = 0.2
        view.zoom = 1.0
        view.update_camera()


func operate_camera(event: InputEvent) -> void:
    dirty = true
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


func open_help() -> void:
    if guide.visible or dialog.visible or trace_dialog.visible or editor.visible or estimator.visible or anatomy_prompt.visible:
        return
    var topic := HelpPanel.Topic.START
    if baked_view:
        topic = HelpPanel.Topic.BAKED
        baked_view.set_process(false)
    elif walk_editor.visible:
        topic = HelpPanel.Topic.FLIGHT if walk_editor.flight else HelpPanel.Topic.WALK
    elif monitor.visible:
        topic = HelpPanel.Topic.DRIVE
    elif movement != Movement.WALK:
        topic = HelpPanel.Topic.FLIGHT
    project_menu.set_disable_shortcuts(true)
    move_child(guide, -1)
    guide.choose(topic)
    guide.show()


func close_help() -> void:
    guide.hide()
    project_menu.set_disable_shortcuts(baked_view != null)
    if baked_view:
        baked_view.set_process(true)


func _input(event: InputEvent) -> void:
    if designer.visible or not event is InputEventKey:
        return
    # Intercept shortcuts before menus, focused spin boxes and playback.
    if guide.visible:
        get_viewport().set_input_as_handled()
        guide.key(event)
    elif event.keycode == KEY_F1 and event.pressed and not event.echo:
        if not Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT):
            open_help()
            get_viewport().set_input_as_handled()


func _unhandled_key_input(event: InputEvent) -> void:
    if designer.visible or guide.visible or dialog.visible or trace_dialog.visible or editor.visible or estimator.visible or anatomy_prompt.visible:
        return
    if not event is InputEventKey or not event.pressed or event.echo:
        return
    if baked_view:
        baked_view.key(event.keycode)
        return
    match event.keycode:
        KEY_SPACE: toggle_play()
        KEY_K: toggle_walk_editor()
        KEY_ESCAPE:
            if walk_editor.visible:
                if walk_editor.changed:
                    walk_editor.restore()
                else:
                    toggle_walk_editor()
        KEY_ENTER, KEY_KP_ENTER:
            if walk_editor.visible:
                walk_editor.submit()
        KEY_DELETE:
            if walk_editor.visible and not walk_editor.timing:
                walk_editor.delete_key()
        KEY_O, KEY_S:
            if event.ctrl_pressed:
                open_file(event.keycode == KEY_S, Document.PROJECT if event.shift_pressed else Document.LIVE)
        KEY_P: toggle_prop()
        KEY_F: fit_camera()
        KEY_LEFT: step(-1)
        KEY_RIGHT: step(1)
        KEY_HOME: request_seek(0)
        KEY_1, KEY_2, KEY_3, KEY_4, KEY_5, KEY_6: pick(event.keycode - KEY_1)


func update_drop() -> void:
    drop_button.text = "✓  Drop at apex" if drop_at_apex else "Drop at apex"
    accent(drop_button, drop_at_apex)


func toggle_drop() -> void:
    if drop_button.disabled:
        return
    if current >= test.get_action_steps() >> 1 and not stage_edited(test.fork_start(capacity), impulses, not drop_at_apex):
        notice("Release change rejected. Check flight at the apex.", true)
        return
    drop_at_apex = not drop_at_apex
    update_drop()
    notice("Gold sphere tracks the released mass" if drop_at_apex else "Prop stays attached")


func push(direction: int) -> void:
    if walk_editor.visible and walk_editor.changed:
        walk_editor.restore()
    var restart := current == test.get_steps()
    var a := baseline.fork_start(1.0) if restart and baseline else baseline
    var b := test.fork_start(capacity) if restart else test
    if (baseline and not a) or not b:
        notice("Could not prepare the next impulse.", true)
        return
    var tick := 1 if restart else current + 1
    var kick := Vector3(0, 0, direction * b.get_mass() * 0.05)
    var events := impulses.duplicate()
    events[tick] = kick
    # A kick can coincide with a failed release. Validate both previews
    # before publishing it, including while the playback clock is running.
    var packet := PackedFloat64Array() if restart else released.duplicate()
    var problem := step_pair(a, b, tick, events, drop_at_apex, packet)
    if not problem.is_empty():
        notice(problem, true)
        return
    if playing:
        # Let the normal fixed-rate clock consume the kick exactly once.
        if (a and not a.restore_checkpoint()) or not b.restore_checkpoint():
            return fatal("Cannot restore the preview before the impulse.")
    else:
        released = packet
    if restart:
        baseline = a
        test = b
        remaining = 0
        if playing:
            released.clear()
    current = b.get_tick()
    dirty = true
    impulses = events
    hit_tick = tick
    notice("Lateral impulse   %+.2f N·s   /   Tick %d" % [kick.z, hit_tick])


func clear_push() -> void:
    if not stage_edited(test.fork_start(capacity), {}, drop_at_apex):
        notice("Could not replay without impulses. The previous trial is unchanged.", true)
        return
    hit_tick = -1
    impulses.clear()
    notice_until = 1


func step(direction: int) -> void:
    request_seek(clampi(current + direction, 0, test.get_steps()))


func request_seek(time: float) -> void:
    if walk_editor.visible and walk_editor.changed:
        walk_editor.restore()
    playing = false
    play.text = "Play"
    pending_seek = roundi(time)


func toggle_play() -> void:
    if walk_editor.visible and walk_editor.changed:
        walk_editor.restore()
    playing = not playing
    play.text = "Pause" if playing else "Play"


static func advance_edited(body: AFBody, tick: int, events: Dictionary, drop: bool,
                           packet: PackedFloat64Array) -> String:
    if not body.advance(tick, events.get(tick, Vector3.ZERO)):
        return "Step %d rejected. Reduce the load or reset this rig." % tick
    if drop and tick == body.get_action_steps() >> 1:
        var handoff := body.drop_prop()
        if handoff.size() != 8:
            return "No clear flight at the apex. Turn off Drop at apex or reset the rig."
        packet.append_array(handoff)
    return ""


static func step_pair(a: AFBody, b: AFBody, tick: int, events: Dictionary,
                      drop: bool, packet: PackedFloat64Array) -> String:
    # Both previews publish the same time or roll back to the previous pair.
    if (a and not a.save_checkpoint()) or not b.save_checkpoint():
        return "Cannot checkpoint this rig."
    var problem := "Reference step %d rejected." % tick
    if Walks.advance_reference(a, tick, b.get_steps()):
        problem = advance_edited(b, tick, events, drop, packet)
    if not problem.is_empty():
        if a:
            a.restore_checkpoint()
        b.restore_checkpoint()
    return problem


func advance() -> bool:
    var t := current + 1
    var problem := step_pair(baseline, test, t, impulses, drop_at_apex, released)
    if not problem.is_empty():
        playing = false
        play.text = "Play"
        notice(problem, true)
        dirty = true
        return false
    current = t
    dirty = true
    return true


func replay(target: int) -> bool:
    if target < 0 or target > test.get_steps():
        return false
    var a := baseline.fork_start(1.0) if baseline else null
    var b := test.fork_start(capacity)
    if (baseline and not a) or not b:
        notice("Cannot restore the initial state.", true)
        return false
    var packet := PackedFloat64Array()
    for tick in range(1, target + 1):
        var problem := step_pair(a, b, tick, impulses, drop_at_apex, packet)
        if not problem.is_empty():
            playing = false
            play.text = "Play"
            dirty = true
            notice(problem, true)
            return false
    baseline = a
    test = b
    current = target
    remaining = 0
    released = packet
    dirty = true
    return true


func _physics_process(delta: float) -> void:
    if playing and not exercise and not trace_dialog.visible and not guide.visible and test:
        simulate_time(delta)


func simulate_time(delta: float) -> void:
    # A custom stride seldom ends on a 250 Hz host boundary. A loop
    # resets the physical state but must carry the unused host time.
    if not is_finite(delta) or delta <= 0:
        return
    remaining += delta
    while remaining + 1e-10 >= seconds_per_tick:
        if current == test.get_steps():
            var carry := remaining
            if not replay(0):
                return
            remaining = carry
        remaining -= seconds_per_tick
        if not advance():
            return
        if current == test.get_steps() and movement != Movement.WALK:
            remaining = 0.0
            playing = false
            play.text = "Replay"
            return


func _process(_delta: float) -> void:
    if baked_view or guide.visible:
        return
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
    if walk_editor.visible:
        walk_editor.follow(current, test.get_action_steps())
    var reference := PackedVector3Array()
    if baseline:
        if baseline.get_steps() == test.get_steps():
            reference = baseline.get_positions()
        else:
            reference = baseline.sample_walk(current, test.get_steps())
            if reference.is_empty():
                return fatal("The comparison clock is out of sync.")
    var actual := test.get_positions()
    var route := PackedFloat64Array()
    var offset := selected * STRIDE
    var action_width := 370.0 * test.get_action_steps() / test.get_steps()
    hold_window.visible = movement != Movement.WALK and test.get_steps() > test.get_action_steps()
    hold_window.position.x = 516 + action_width
    hold_window.size.x = 370 - action_width
    for i in range(excitation_windows.size()):
        excitation_windows[i].visible = i < cycles and not names.is_empty() and not monitor.visible and not walk_editor.visible
    if not names.is_empty():
        var onset := values[offset + 12]
        var release := values[offset + 13]
        for cycle in range(cycles):
            var window := excitation_windows[cycle]
            window.position.x = 516 + action_width * (cycle + onset)
            window.size.x = maxf(1, action_width * (release - onset))
            window.color = TEAL if values[offset + 7] > 0 else LINE
        if routed and not monitor.visible and not walk_editor.visible:
            route = values.slice(offset, offset + 6)
    var motion_steps := test.get_action_steps() * cycles
    var distance := test.get_travel() * mini(current, motion_steps) / motion_steps
    var elapsed := (current - (test.get_action_steps() >> 1)) * seconds_per_tick
    var preview := not pose_preview.is_empty()
    if preview:
        trial_view.pose(pose_preview, 0, route)
    else:
        trial_view.pose(actual, distance, route, released, elapsed)
    var release_info := "" if released.is_empty() else " (−%.2f)" % released[0]
    mode_text.text = "%s  ·  %.1f Hz  ·  %.2f%s kg" % [
        drive_menu.text, 1 / seconds_per_tick, test.get_mass(), release_info]
    var refinement := test.get_refinement()
    if refinement > 0:
        mode_text.text = "Refined %d   ·   %.1f Hz   ·   %.2f kg" % [refinement, 1 / seconds_per_tick, test.get_mass()]
        mode_text.tooltip_text = "The solver reduced the time step for this simulation. Save a live take for exact replay."
        mode_text.mouse_filter = Control.MOUSE_FILTER_PASS
    else:
        mode_text.tooltip_text = ""
        mode_text.mouse_filter = Control.MOUSE_FILTER_IGNORE
    mode_text.add_theme_color_override("font_color", AMBER if refinement > 0 else TEAL)
    if not design_text.is_empty():
        trial_view.frame_points(pose_preview if preview else actual,
                                reference if comparison else PackedVector3Array())
    if comparison and baseline:
        reference_view.pose(reference, distance, PackedFloat64Array())
        if not released.is_empty() or not design_text.is_empty():
            reference_view.camera.size = trial_view.camera.size
            reference_view.camera.far = trial_view.camera.far
            reference_view.camera.transform = trial_view.camera.transform
    var max_error := 0.0
    # A dropped prop no longer has a matching point in the edited body.
    # A failed optional reference has no points to compare.
    for i in range(mini(reference.size(), actual.size())):
        max_error = maxf(max_error, actual[i].distance_to(reference[i]))
    displacement.text = "Peak point difference   %.2f mm" % (max_error * 1000)
    if not baseline:
        displacement.text = "Reference unavailable for this motion"
    if preview:
        displacement.text = "Pose preview   ·   Apply to simulate"
    var data := test.get_measurements()
    if movement == Movement.WALK:
        info.text = "Live kick  ·  %d" % hit_tick if hit_tick >= 0 else "No external impulse"
        if test.get_walk_kick() != 0:
            var scheduled := "Project kick  ·  %d" % (test.get_steps() / 4)
            info.text = scheduled + ("   /   " + info.text if hit_tick >= 0 else "")
        if cycles > 1:
            # A seam is step zero of the next stride. The last sample
            # remains on the final stride, as in Studio and Physics Lab.
            var cycle := mini(cycles, 1 + current / test.get_action_steps())
            info.text = "Cycle %d / %d   ·   %s" % [cycle, cycles, info.text]
    elif current > test.get_action_steps():
        var support := "Hold" if test.is_standing() else "Off feet"
        info.text = "%s %.2f s  ·  COM drift %.1f mm  ·  %.3f m/s" % [
            support, (current - test.get_action_steps()) * seconds_per_tick,
            test.get_hold_drift() * 1000, test.get_com_speed()]
    else:
        var phase := "Airborne" if current > 0 and data[0] == 0 and data[1] == 0 else "Grounded"
        info.text = "%s   ·   COM height   %+.0f mm" % [phase, (test.get_height() - initial_height) * 1000]
    if movement != Movement.WALK and test.get_project_kick() != 0:
        info.text += "   ·   Kick at %d" % (test.get_action_steps() / 4)
    stat_labels[0].text = "%d" % data[0]
    stat_labels[1].text = "%.1f N" % data[1]
    stat_labels[2].text = "%.1f N" % data[2]
    stat_labels[3].text = "%.3f m/s" % data[5]
    var floor_peak := test.get_floor_peak()
    stat_labels[4].text = "%.1f N" % floor_peak[0]
    peak_when.text = "Tick %d  ·  %.4f s" % [floor_peak[1], floor_peak[2]] if floor_peak[1] > 0 else "—"
    var sample := test.get_drive()
    if monitor.visible:
        monitor.sample(test)
    if drive == Drive.MUSCLES:
        drive_stats.text = "Peak tension  %.1f N    ·    Peak activation  %.1f%%    ·    At limit  %d / %d    ·    Drive  %.3f J    ·    Motors  %.3f J" % [
            sample[2], 100 * sample[3], sample[4], sample[5], sample[6], sample[7]]
    else:
        drive_stats.text = "Step work     Motors  %.3f J    ·    Guide  %.3f J    ·    Edited muscles  %.3f J" % [
            sample[7], data[11], data[16]]
    drive_stats.add_theme_color_override("font_color", AMBER if sample[4] > 0 else TEAL)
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
    clock.text = "%.3f / %.3f s" % [current * seconds_per_tick, test.get_steps() * seconds_per_tick]


# Rapid binding must stay bounded even without an intervening draw frame.
func check_stage() -> bool:
    var view := trial_view
    var peak := view.rig.get_child_count()
    var source := AFBody.new()
    for i in range(36):
        var id := i % 12
        if not source.load_motion(id + 12, FileAccess.get_file_as_bytes("res://%d.afmotion" % (id + 12)), false, true):
            return false
        view.bind_rig(source, id >> 1, id % 2 == 1)
        view.pose(source.get_positions(), 0, PackedFloat64Array())
        var active := view.nodes.size() + view.links.size() + view.pads.size() + view.prop.size()
        active += view.anchors.size() + view.cables.size() + (id % 2)
        peak = maxi(peak, active)
        if view.shape_count != active or view.rig.get_child_count() != peak:
            return false
        for j in range(peak):
            var item := view.rig.get_child(j) as MeshInstance3D
            if not item or item.is_queued_for_deletion() or (j >= active and item.visible):
                return false
            if item.mesh != view.sphere and item.mesh != view.cylinder:
                return false
    view.bind_rig(test, variant >> 1, variant % 2 == 1)
    refresh()
    print("AF_STAGE_OK binds=36 meshes=2 peak_nodes=%d" % peak)
    return true


func run_ui_checks() -> void:
    # Exercise the same rig picker, authoring commands and rendering callbacks
    # as the windowed project in a headless process.
    playing = false
    if not check_stage():
        return fatal("Rapid rig changes")
    var bakes := ""
    var references := ""
    for arg in OS.get_cmdline_user_args():
        if arg.begins_with("--baked-dir="):
            bakes = arg.trim_prefix("--baked-dir=")
        if arg.begins_with("--samples-dir="):
            references = arg.trim_prefix("--samples-dir=")
    if not preload("res://help_checks.gd").verify(self, bakes):
        return fatal("Help navigation or modal input")
    if not designer.verify():
        return fatal("Create and edit rig")
    if not preload("res://baked_checks.gd").custom_projects(self):
        return fatal("Custom rig playback")
    await get_tree().process_frame
    if not bakes.is_empty() and not preload("res://baked_checks.gd").verify(self, bakes, references):
        return fatal("Baked playback")
    await get_tree().process_frame
    if not bakes.is_empty() and not preload("res://baked_checks.gd").exports(self, bakes):
        return fatal("Project GLB export")
    await get_tree().process_frame
    if not bakes.is_empty() and not preload("res://walk_checks.gd").verify(self, bakes):
        return fatal("Live keyed walks")
    await get_tree().process_frame
    if not preload("res://walk_editor_checks.gd").verify(self):
        return fatal("Live walk editor")
    await get_tree().process_frame
    if not preload("res://air_checks.gd").verify(self):
        return fatal("Flight editor")
    await get_tree().process_frame
    if not preload("res://project_checks.gd").verify(self):
        return fatal("Studio project exchange")
    await get_tree().process_frame
    if not check_anatomy():
        return fatal("Anatomical calibration on variant %d, motion %d, tick %d" % [variant, movement, current])
    await get_tree().process_frame
    if not check_transactions():
        return fatal("A rejected edit changed the live take on variant %d at tick %d" % [variant, current])
    await get_tree().process_frame
    if not check_drive_controls():
        return fatal("Muscle drive controls")
    await get_tree().process_frame
    if not check_conditions():
        return fatal("Drive monitor and condition replay")
    await get_tree().process_frame
    if not check_continuous():
        return fatal("Continuous walk replay")
    await get_tree().process_frame
    for id in range(72):
        var mode := Drive.GUIDED if id / 12 in ASSISTED_GROUPS else Drive.MOTORS
        if drive != mode:
            change_drive(mode)
        if id in [24, 48]:
            change_motion(Movement.JUMP)
        if id in [36, 60]:
            change_motion(Movement.LEAP)
        if not select_rig(id % 12) or drive_menu.disabled or drive != mode or capacity_slider.editable:
            return fatal("Rig or motion selection")
        playing = false
        choose_muscle(routes.item_count - 1)
        var count := names.size()
        add_route()
        if names.size() != count + 1:
            return fatal("Add muscle")
        open_parameters()
        name_input.text = "New muscle"
        parameter_inputs[12].value = 0.2
        parameter_inputs[13].value = 0.55
        editor.hide()
        apply_parameters()
        if names[selected] != "New muscle" or absf(values[selected * STRIDE + 13] - 0.55) > 1e-6:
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
        if id >= 24:
            if not replay(0):
                return fatal("Jump reset")
            playing = true
            for i in range(ceili(test.get_steps() * seconds_per_tick * 250)):
                simulate_time(1.0 / 250)
            if playing or current != test.get_steps() or test.get_measurements()[0] < 1:
                return fatal("Jump playback or landing")
            refresh()
            if hold_window.visible != (id >= 48) or (id >= 48 and not info.text.contains("COM drift")):
                return fatal("Landing hold display")
            if id >= 48:
                var settled := test.get_history()
                var drift := test.get_hold_drift()
                if not replay(test.get_steps()) or settled != test.get_history() or drift != test.get_hold_drift():
                    return fatal("Landing hold replay")
                if id % 2:
                    toggle_drop()
                    refresh()
                    var dropped := test.get_history()
                    if released.size() != 8 or not trial_view.released.visible or not test.is_standing():
                        return fatal("Apex release")
                    if not replay(0) or not released.is_empty() or not replay(test.get_steps()):
                        return fatal("Scrub through release")
                    if dropped != test.get_history() or not test.set_profile(values):
                        return fatal("Release replay or profile edit")
                    toggle_drop()
                    if not released.is_empty() or test.get_history() != settled:
                        return fatal("Restore attachment")
        compare()
        refresh()
        await get_tree().process_frame
    for muscles in [false, true]:
        if not check_takes(muscles):
            return fatal("Live take round trip")
        await get_tree().process_frame
    for argument in OS.get_cmdline_user_args():
        if argument.begins_with("--profiles-dir="):
            if not check_examples(argument.trim_prefix("--profiles-dir=")):
                return fatal("Studio example profile")
        if argument.begins_with("--takes-dir="):
            if not check_saved_takes(argument.trim_prefix("--takes-dir=")):
                return fatal("Saved example take")
    print("AF_STUDIO_OK variants=72")
    get_tree().quit()


func check_transactions() -> bool:
    if Profiles.valid_name("bad\nname") or Profiles.valid_name("bad" + String.chr(127)) or not Profiles.valid_name("左腕"):
        return false
    # Try to replay a real release with no drive. No lift means that the
    # handoff at the apex fails, well after the candidate began advancing.
    var cases := 0
    for move in [Movement.JUMP, Movement.LEAP]:
        movement = move
        for id in range(1, 12, 2):
            if not select_rig(id, {}, Drive.MUSCLES):
                return false
            playing = false
            var apex := test.get_action_steps() >> 1
            if not replay(apex - 1):
                return false
            push(1)
            toggle_drop()
            if current != apex or released.size() != 8 or not replay(test.get_steps()):
                return false
            var original := test
            var reference := baseline
            var tick := current
            var packet := released.duplicate()
            var state := test.get_history()
            var before := Takes.encode(test.get_motion_id(), current, test, names, impulses, true)
            if before.is_empty() or not test.save_checkpoint():
                return false
            capacity_slider.value = 0
            if test != original or capacity != 1 or capacity_slider.value != 1:
                return false
            # Inject an unplayable last impulse to force rejection *after*
            # handoff for all remaining edit paths, including scrubbing.
            impulses[tick] = Vector3(INF, 0, 0)
            apply_condition(5, -1, 0.99, 2)
            toggle_drop()
            if commit_profile(values) or replay(tick):
                return false
            impulses.erase(tick)
            if current != tick or baseline != reference or test != original or not drop_at_apex:
                return false
            if hit_tick != apex or released != packet or test.get_history() != state or not test.restore_checkpoint():
                return false
            if before != Takes.encode(test.get_motion_id(), current, test, names, impulses, drop_at_apex):
                return false
            clear_push()
            if not impulses.is_empty() or released.size() != 8 or current != tick:
                return false
            reset_profile()
            if drop_at_apex or not released.is_empty() or test.get_history() != baseline.get_history():
                return false
            cases += 1
    profiles.clear()
    movement = Movement.JUMP
    if not select_rig(1, {}, Drive.MUSCLES):
        return false
    # No lift at zero drive. Reject a queued kick on the same tick as the
    # failed handoff, without leaving a new or overwritten impulse behind.
    change_capacity(0)
    var until_apex := (test.get_action_steps() >> 1) - 1
    if not replay(until_apex):
        return false
    toggle_drop()
    var before_kick := test.get_history()
    for active in [false, true]:
        playing = active
        push(-1)
        if not impulses.is_empty() or hit_tick != -1 or current != until_apex or test.get_history() != before_kick:
            return false
    playing = false
    reset_profile()
    playing = true
    push(1)
    if current != until_apex or hit_tick != current + 1 or impulses.size() != 1:
        return false
    simulate_time(seconds_per_tick)
    var kicked := test.get_history()
    if current != hit_tick or not replay(current) or test.get_history() != kicked:
        return false
    playing = false
    profiles.clear()
    movement = Movement.WALK
    print("AF_EDIT_ROLLBACK_OK variants=%d" % cases)
    return cases == 12 and select_rig(1, {}, Drive.MUSCLES)


func check_drive_controls() -> bool:
    if drive != Drive.MUSCLES or not capacity_slider.editable:
        return false
    if not test.set_walk_cycles(Takes.MAX_CYCLES + 1) or not Takes.encode(test.get_motion_id(), 0, test, names, {}, false).is_empty():
        return false
    if not test.set_walk_cycles(1) or not replay(10):
        return false
    refresh()
    var enabled := test.get_drive()
    if enabled[0] != 1 or enabled[2] <= 0 or enabled[5] <= 0 or enabled[7] != 0:
        return false
    if not drive_stats.text.contains("Peak tension") or test.get_measurements()[2] != 0:
        return false
    var reference := baseline.get_history()
    capacity_slider.drag_started.emit()
    capacity_slider.value = 0
    if capacity_reading.text != "0%" or capacity != 1:
        return false
    capacity_slider.drag_ended.emit(true)
    var passive := test.get_drive()
    if current != 10 or passive[1] != 0 or passive[2] != 0 or passive[6] != 0 or passive[7] != 0:
        return false
    if reference != baseline.get_history() or reference == test.get_history():
        return false
    reset_profile()
    return capacity == 1 and enabled == test.get_drive() and reference == test.get_history()


# Replay each CSV row against the actual editor pair. The export itself
# runs on a third body and must leave the open playhead untouched.
func check_trace(point: int) -> bool:
    var id := test.get_motion_id()
    var apex := test.get_action_steps() >> 1
    var before := test.get_history()
    var reference := baseline.get_history()
    var channels := test.get_routes()
    var csv := Trace.generate(test, point, impulses, drop_at_apex)
    if csv.is_empty() or test.get_history() != before or baseline.get_history() != reference or test.get_routes() != channels:
        return false
    if id == 12:
        if not Trace.generate(test, 0, impulses, false).is_empty() or not Trace.generate(test, point, {}, true).is_empty():
            return false
        if not Trace.generate(test, point, {1: Vector3(999999, 0, 0)}, false).is_empty():
            return false
        var path := ProjectSettings.globalize_path("user://trace-%d.csv" % Time.get_ticks_usec())
        if FileAccess.file_exists(path) or Trace.write(path + ".json", csv):
            return false
        save_trace(path)
        var matched := FileAccess.get_file_as_string(path) == csv
        if DirAccess.remove_absolute(path) != OK or not matched:
            return false
    var lines := csv.split("\n", false)
    if lines.size() != test.get_steps() + 1 or lines[0].split(",").size() != 25 or not replay(0):
        return false
    for tick in range(1, test.get_steps() + 1):
        if not advance():
            return false
        var fields := lines[tick].split(",")
        var sample := test.get_routes()
        var data := test.get_measurements()
        if fields.size() != 25 or fields[0].to_int() != id or fields[1].to_int() != point or fields[2].to_int() != tick:
            return false
        if absf(fields[3].to_float() - tick * seconds_per_tick) > 1e-12 or fields[4].to_int() != int(data[0]):
            return false
        if absf(fields[5].to_float() - data[1]) > 1e-8 or fields[11].to_int() != int(test.get_drive()[4]):
            return false
        if fields[6].to_float() != 0 or fields[7].to_float() != 0 or fields[8].to_float() != 0:
            return false
        if fields[12].to_int() != int(drop_at_apex and tick == apex):
            return false
        if absf(fields[9].to_float() - test.get_drive()[6]) > 1e-8 or absf(fields[10].to_float() - data[13]) > 1e-8:
            return false
        for k in range(12):
            var field := fields[13 + k]
            if drop_at_apex and tick > apex:
                if not field.is_empty():
                    return false
            elif not field.is_valid_float() or absf(field.to_float() - sample[12 * (point - 1) + k]) > 1e-8:
                return false
    return true


func check_anatomy() -> bool:
    var ticks := 0
    var total := 0
    var smallest := INF
    var canonical := {}
    var neutral_defaults := {}
    for move in [Movement.WALK, Movement.JUMP, Movement.LEAP]:
        movement = move
        for id in range(12):
            if not select_rig(id, {}, Drive.MUSCLES):
                return false
            var subject := id >> 1
            if not neutral_defaults.has(subject):
                neutral_defaults[subject] = defaults.duplicate()
            if defaults != neutral_defaults[subject]:
                return false
            var preset := test.get_anatomy()
            if preset.is_empty() or preset.names.size() < 13:
                return false
            load_anatomy()
            if names != preset.names or values != preset["values"] or selected != 0:
                return false
            # Anchor edits request new neutral rest lengths, even when the
            # visible posture holds a prop. User-supplied slack survives edits.
            var refit := values.duplicate()
            for i in range(names.size()):
                refit[STRIDE * i + 8] = 0
            if not commit_profile(refit) or values != preset["values"]:
                return false
            refit[8] = values[8] * 0.93
            if not commit_profile(refit) or values[8] != refit[8]:
                return false
            load_anatomy()
            if not canonical.has(subject):
                canonical[subject] = values.duplicate()
                total += names.size()
                for i in range(names.size()):
                    if not estimator.prepare(test, names[i]):
                        return false
                    var expected := values[STRIDE * i + 6]
                    if absf(estimator.estimate[1] - expected) > 0.000001 * expected:
                        return false
                if not estimator.prepare(test, "Custom"):
                    return false
                estimator.inputs[2].value = 60
                estimator.apply_force()
                if absf(values[6] - 150) > 0.000001:
                    return false
                estimator.inputs[1].value = 0
                if not estimator.estimate.is_empty() or not estimator.get_ok_button().disabled:
                    return false
                load_anatomy()
            if values != canonical[subject] or not test.estimate_muscle(NAN, .1, 0, 300000).is_empty():
                return false
            var peak := 0.0
            var change := 0.0
            var air := 0
            for t in range(1, test.get_steps() + 1):
                if not advance():
                    return false
                ticks += 1
                var m := test.get_measurements()
                var d := test.get_drive()
                var pull := test.muscle_sample(0)
                var error := test.get_positions()[5].distance_to(baseline.get_positions()[5])
                change = maxf(change, error)
                peak = maxf(peak, pull[2])
                if m[2] != 0 or m[4] > 0.000001 or absf(m[7]) > 1e-8 or m[10] != 0 or m[11] != 0:
                    return false
                if d[4] != 0 or d[7] != 0 or pull[5] != 1 or pull[2] > .010001 * values[6]:
                    return false
                if m[0] == 0:
                    air += 1
            if change <= 0 or peak < .009 * values[6] or not test.is_standing():
                return false
            if (move == Movement.WALK and air > 0) or (move != Movement.WALK and air * test.get_dt() < .08):
                return false
            smallest = minf(smallest, change)
            var state := test.get_history()
            var record := Takes.decode(Takes.encode(test.get_motion_id(), current, test, names, {}, false))
            if record.is_empty() or not select_rig(id, record, Drive.MUSCLES) or state != test.get_history():
                return false
    profiles.clear()
    movement = Movement.WALK
    if not select_rig(1, {}, Drive.MUSCLES):
        return false
    print("AF_ANATOMY_OK variants=36 regions=%d steps=%d min_change_mm=%.6f" % [total, ticks, 1000 * smallest])
    return true


func check_continuous() -> bool:
    var ticks := 0
    profiles.clear()
    for id in range(12):
        if not select_rig(id):
            return false
        var stride := test.get_action_steps()
        if id == 0:
            if not replay(stride >> 1):
                return false
            var state := test.get_history()
            for index in [1, 2, 3]:
                change_cycles(index)
                if cycles != index + 1 or test.get_history() != state:
                    return false
            if not replay(0):
                return false
        change_cycles(4)
        if cycles != 5 or not cycle_menu.visible or test.get_steps() != 5 * stride or baseline.get_steps() != test.get_steps():
            return false
        change_capacity(1.1)
        var edited := values.duplicate()
        edited[7] = 0.01
        edited[12] = 0.2
        edited[13] = 0.4
        if not commit_profile(edited) or test.get_steps() != 5 * stride:
            return false
        impulses[4 * stride + 1] = Vector3(0, 0, test.get_mass() * 0.005)
        if id == 0:
            if not replay(stride - 1):
                return false
            refresh()
            if not info.text.begins_with("Cycle 1 / 5") or not advance():
                return false
            refresh()
            if not info.text.begins_with("Cycle 2 / 5"):
                return false
        if not replay(test.get_steps()):
            return false
        refresh()
        if hold_window.visible or not info.text.begins_with("Cycle 5") or not test.is_standing():
            return false
        var result := test.get_history()
        var channels := test.get_routes()
        var reference := baseline.get_history()
        var text := Takes.encode(test.get_motion_id(), current, test, names, impulses, false)
        var saved := Takes.decode(text)
        if saved.is_empty() or saved.cycles != 5 or not select_rig(id, saved):
            return false
        if result != test.get_history() or channels != test.get_routes() or reference != baseline.get_history():
            return false
        var csv := Trace.generate(test, 5, impulses, false)
        if csv.count("\n") != current + 1:
            return false
        ticks += current
        change_cycles(0)
        if cycles != 5 or test.get_history() != result:
            return false
        if id == 0:
            var broken: Dictionary = JSON.parse_string(text)
            for bad in [0, 1, 1.5, 4, 6, "5"]:
                broken.walk_cycles = bad
                if not Takes.decode(JSON.stringify(broken)).is_empty():
                    return false
        if not replay(0):
            return false
        reset_profile()
        change_cycles(0)
        if cycles != 1 or test.get_steps() != stride:
            return false
    profiles.clear()
    print("AF_CONTINUOUS_OK variants=12 cycles=5 ticks=%d" % ticks)
    return select_rig(1)


func check_conditions() -> bool:
    show_monitor(true)
    if not monitor.visible or routes.visible or muscle_button.visible or not trace_button.visible:
        return false
    var cases := 0
    for id in range(12, 72):
        if id / 12 in ASSISTED_GROUPS:
            continue
        movement = Movement.WALK if id < 24 else (Movement.JUMP if id < 60 else Movement.LEAP)
        if not select_rig(id % 12) or not replay(10):
            return false
        var reference := baseline.get_history()
        var point := test.get_positions().size() - 1 if id % 2 else 5
        var axis := id % 7 - 1
        monitor.joint.select(point - 1)
        monitor.choose_joint(point - 1)
        monitor.channel.select(axis + 1)
        monitor.choose_channel(axis + 1)
        monitor.capacity.value = 0.81
        monitor.response.value = 2.8
        monitor.apply_edit()
        var condition: PackedFloat64Array = test.get_condition()
        if condition[0] != point or condition[1] != axis or not is_equal_approx(condition[2], 0.81) or not is_equal_approx(condition[3], 2.8):
            return false
        if current != 10 or baseline.get_history() != reference:
            return false
        if id >= 48 and id % 2:
            toggle_drop()
        change_capacity(1.05)
        var edited := values.duplicate()
        edited[7] = 0.01
        if not commit_profile(edited):
            return false
        impulses[test.get_action_steps() >> 1] = Vector3(0, 0, test.get_mass() * 0.01)
        if not check_trace(point):
            push_error("Drive trace mismatch on variant %d" % id)
            return false
        refresh()
        if (id >= 48 and id % 2) != monitor.status.text.contains("released"):
            return false
        var history := test.get_history()
        var channels := test.get_routes()
        var limit: PackedFloat64Array = test.get_limit()
        var text := Takes.encode(id, current, test, names, impulses, drop_at_apex)
        var data := Takes.decode(text)
        if data.is_empty() or not select_rig(id % 12, data):
            return false
        if condition != test.get_condition() or test.get_routes() != channels or test.get_limit() != limit:
            return false
        if history != test.get_history() or monitor.joint.selected != point - 1:
            return false
        if id == 13:
            var broken: Dictionary = JSON.parse_string(text)
            for bad in [[80, 0, 0.1, 2], [1, 0.5, 0.1, 2], [1, 0, -0.1, 2], [1, 0, 0.1, NAN]]:
                broken.condition_f64le = PackedFloat64Array(bad).to_byte_array().hex_encode()
                if not Takes.decode(JSON.stringify(broken)).is_empty():
                    return false
        if not replay(0):
            return false
        monitor.clear_edit()
        cases += 1
    profiles.clear()
    movement = Movement.WALK
    if not select_rig(1) or not replay(10):
        return false
    # Turn off all directions on one loaded limb and inspect the first
    # reported violation, including its tick after save and replay.
    monitor.joint.select(4)
    monitor.choose_joint(4)
    monitor.capacity.value = 0
    monitor.apply_edit()
    refresh()
    var limited: PackedFloat64Array = test.get_limit()
    if limited.size() != 7 or limited[1] != 5 or limited[3] != 1 or monitor.seek.disabled:
        return false
    var restored := Takes.decode(Takes.encode(13, current, test, names, impulses, false))
    if restored.is_empty() or not select_rig(1, restored) or test.get_limit() != limited:
        return false
    monitor.seek_limit()
    if pending_seek != limited[0]:
        return false
    _process(0)
    if current != limited[0] or test.get_limit() != limited:
        return false
    change_capacity(1.1)
    if test.get_condition()[2] != 0:
        return false
    reset_profile()
    show_monitor(false)
    print("AF_TRACE_OK variants=%d" % cases)
    print("AF_CONDITION_OK variants=%d" % cases)
    return cases == 36 and test.get_limit().is_empty() and routes.visible


# Replay serialized inputs through fresh solver pairs, including a branch
# with a release. No state snapshot is read from the saved document.
func check_takes(muscles: bool) -> bool:
    profiles.clear()
    var count := 0
    var cases := 0
    for id in range(72):
        var guided := id / 12 in ASSISTED_GROUPS
        if muscles and guided:
            continue
        var mode := Drive.GUIDED if guided else (Drive.MUSCLES if muscles else Drive.MOTORS)
        movement = Movement.WALK if id < 24 else (Movement.JUMP if (id / 12) % 2 == 0 else Movement.LEAP)
        if not select_rig(id % 12, {}, mode):
            return false
        if muscles:
            change_capacity(1.13)
        if id >= 48:
            impulses[test.get_action_steps() >> 1] = Vector3(0, 0, test.get_mass() * 0.01)
            if id % 2:
                toggle_drop()
        if not replay(test.get_steps()):
            return false
        var end := test.get_history()
        var base := baseline.get_history()
        var sample := released.duplicate()
        var stats := test.get_drive()
        var channels := test.get_routes()
        var text := Takes.encode(id, current, test, names, impulses, drop_at_apex)
        var data := Takes.decode(text)
        if muscles and id == 61:
            change_drive(Drive.GUIDED)
        if data.is_empty() or not select_rig(id % 12, data):
            push_error("Replay failed for variant %d" % id)
            return false
        if end != test.get_history() or base != baseline.get_history() or sample != released:
            push_error("Take diverged on variant %d" % id)
            return false
        if mode != drive_menu.selected or capacity_slider.editable != muscles:
            return false
        if stats != test.get_drive() or channels != test.get_routes():
            return false
        if muscles and (capacity != 1.13 or stats[1] != capacity or baseline.get_drive()[1] != 1):
            return false
        count += current
        cases += 1
        if id == 61:
            var source: Dictionary = JSON.parse_string(text)
            var broken := source.duplicate(true)
            if muscles:
                for invalid in ["", "000000000000f87f", "0000000000000840", "000000000000f0bf"]:
                    broken.capacity_f64le = invalid  # Truncation, NaN, 3 and −1.
                    if not Takes.decode(JSON.stringify(broken)).is_empty():
                        return false
                broken = source.duplicate(true)
                broken.version = 1
                if not Takes.decode(JSON.stringify(broken)).is_empty():
                    return false
                broken = source.duplicate(true)
            broken.motion_sha256 = "0".repeat(64)
            if not Takes.decode(JSON.stringify(broken)).is_empty():
                return false
            broken = source.duplicate(true)
            broken.impulses.append(broken.impulses[0])
            if not Takes.decode(JSON.stringify(broken)).is_empty():
                return false
            # A numerically impossible first step must leave the old pair live.
            data.impulses[1] = Vector3(100000, 0, 0)
            if select_rig(id % 12, data) or end != test.get_history() or base != baseline.get_history():
                return false
            var file := "user://take-%d-%d.json" % [OS.get_process_id(), Time.get_ticks_usec()]
            if FileAccess.file_exists(file) or not Takes.write(file, text):
                return false
            data = Takes.read(file)
            var removed := DirAccess.remove_absolute(ProjectSettings.globalize_path(file))
            if removed != OK or data.is_empty() or not select_rig(0):
                return false
            if not select_rig(data.id % 12, data) or end != test.get_history():
                return false
    var marker := "AF_MUSCLE_TAKES_OK" if muscles else "AF_TAKES_OK"
    print("%s variants=%d steps=%d" % [marker, cases, count])
    return cases == (36 if muscles else 72)


func check_saved_takes(folder: String) -> bool:
    for rig in range(RIGS.size()):
        var path := folder.path_join(RIGS[rig].to_lower() + ".aftake.json")
        document = Document.LIVE
        dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
        file_chosen(path)
        if test.get_motion_id() != 61 + 2 * rig or not drop_at_apex or current != 0 or playing:
            return false
        if values[selected * STRIDE + 7] <= 0 or not replay(test.get_steps()) or not test.is_standing() or released.size() != 8:
            return false
        if test.get_hold_drift() > 0.02 or impulses.size() != 1:
            return false
        refresh()
    var path := folder.path_join("human-ankle.aftake.json")
    document = Document.LIVE
    file_chosen(path)
    if test.get_motion_id() != 13 or current != 141 or not monitor.visible or playing:
        return false
    var first := test.get_limit()
    if first.size() != 7 or first[0] != 28 or first[1] != 5 or first[2] != 0 or first[3] != 1 or first[4] != 1 or monitor.joint.selected != 4:
        return false
    var csv := FileAccess.get_file_as_string(folder.path_join("human-ankle.csv"))
    if csv.is_empty() or Trace.generate(test, 5, impulses, false) != csv:
        return false
    print("AF_EXAMPLE_TAKES_OK variants=7 trace_rows=270")
    return true


func check_examples(folder: String) -> bool:
    profiles.clear()
    change_drive(Drive.MOTORS)
    change_motion(Movement.WALK)
    dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
    var steps := 0
    for id in range(RIGS.size()):
        if not select_rig(2 * id + 1):
            return false
        file_chosen(folder.path_join(RIGS[id].to_lower() + ".af.json"))
        if not profiles.has(id) or values[selected * STRIDE + 7] <= 0:
            return false
        var peak := 0.0
        for i in range(test.get_steps()):
            if not advance() or test.get_measurements()[2] != 0:
                return false
            peak = maxf(peak, test.muscle_sample(selected)[2])
            steps += 1
        if peak <= 0:
            return false
        print("Profile %s / %s reached %.2f N" % [RIGS[id], names[selected], peak])
    print("AF_PROFILES_OK variants=6 steps=%d" % steps)
    return check_recovery()


# Keep the imported muscle profiles active during a midair chest impulse.
# Restart from the first hold tick to check that the COM anchor and the
# activation state both survive restoration of a live solver checkpoint.
func check_recovery() -> bool:
    var peak_drift := 0.0
    var ticks := 0
    var cases := 0
    for id in range(48, 72):
        var body := AFBody.new()
        var bytes := FileAccess.get_file_as_bytes("res://%d.afmotion" % id)
        var rig := (id % 12) >> 1
        if not body.load_motion(id, bytes, false) or not body.set_profile(profiles[rig]["values"]):
            return false
        var action := body.get_action_steps()
        var apex := action >> 1
        var parents := body.get_parents()
        for sign_value in [-1.0, 1.0]:
            if not body.restart():
                return false
            var kick := Vector3(0, 0, sign_value * 0.05 * body.get_mass())
            var prev := body.get_history()[2]
            var velocity := 0.0
            for tick in range(1, body.get_steps() + 1):
                if not body.advance(tick, kick if tick == apex else Vector3.ZERO):
                    return false
                ticks += 1
                var m := body.get_measurements()
                if m[2] != 0 or m[11] != 0 or absf(m[6]) > 1e-7 or absf(m[7]) > 1e-8:
                    return false
                if tick <= apex:
                    var lateral := body.get_history()[2]
                    var next := (lateral - prev) / body.get_dt()
                    # Native +Y is Godot -Z. The floor must supply no impulse here.
                    if tick == apex and (m[1] != 0 or absf(next - velocity + kick.z/body.get_mass()) > 1e-7):
                        return false
                    prev = lateral
                    velocity = next
                if id % 2:
                    var points := body.get_positions()
                    if 2 * points[-1].y - points[parents[-1]].y < 0:
                        return false
                if tick > action:
                    peak_drift = maxf(peak_drift, body.get_hold_drift())
                    if not body.is_standing() or peak_drift > 0.015 or body.get_com_speed() > 0.05:
                        return false
                    if tick == action + 1 and not body.save_checkpoint():
                        return false
            var end := body.get_history()
            var drift := body.get_hold_drift()
            if not body.restore_checkpoint() or body.get_tick() != action + 1:
                return false
            for tick in range(action + 2, body.get_steps() + 1):
                if not body.advance(tick, Vector3.ZERO):
                    return false
            if end != body.get_history() or drift != body.get_hold_drift():
                return false
            cases += 1
    print("AF_RECOVERY_OK variants=%d steps=%d max_drift_mm=%.3f" % [cases, ticks, peak_drift * 1000])
    return true
