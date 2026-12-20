extends ConfirmationDialog

# All edits target a detached project. Only a successful compile can replace the live pair.
const Projects = preload("res://projects.gd")
const Json = preload("res://exact_json.gd")
const LIMIT := 80
var compiler := AFWalkCompiler.new()
var draft := {}
var base := OptionButton.new()
var bare := CheckBox.new()
var title_edit := LineEdit.new()
var overall := SpinBox.new()
var grip := OptionButton.new()
var joints := ItemList.new()
var label_edit := LineEdit.new()
var fields: Array[SpinBox] = []
var hint := Label.new()
var error := Label.new()
var append := Button.new()
var remove := Button.new()
var selected := -1
var editing := false
var shown_size := 1.0
var shown_values: Array[float] = []


func row(grid: GridContainer, text: String, control: Control) -> void:
    var label := Label.new()
    label.text = text
    grid.add_child(label)
    control.custom_minimum_size = Vector2(212, 33)
    control.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    grid.add_child(control)


func number(field: SpinBox, lo: float, hi: float) -> void:
    field.min_value = lo
    field.max_value = hi
    field.step = 0.000001
    field.update_on_text_changed = false


func _ready() -> void:
    dialog_hide_on_ok = false
    var column := VBoxContainer.new()
    column.add_theme_constant_override("separation", 10)
    add_child(column)
    var top := HBoxContainer.new()
    column.add_child(top)
    for item in get_parent().RIGS:
        base.add_item(item)
    base.custom_minimum_size.x = 155
    top.add_child(base)
    bare.text = "Start with support frame only"
    top.add_child(bare)
    var body := HBoxContainer.new()
    body.add_theme_constant_override("separation", 20)
    column.add_child(body)
    var left := VBoxContainer.new()
    body.add_child(left)
    joints.custom_minimum_size = Vector2(302, 352)
    joints.size_flags_vertical = Control.SIZE_EXPAND_FILL
    left.add_child(joints)
    var buttons := HBoxContainer.new()
    left.add_child(buttons)
    append.text = "Add child"
    remove.text = "Remove last child"
    buttons.add_child(append)
    buttons.add_child(remove)
    var grid := GridContainer.new()
    grid.columns = 2
    grid.add_theme_constant_override("v_separation", 6)
    grid.add_theme_constant_override("h_separation", 18)
    body.add_child(grid)
    row(grid, "Rig name", title_edit)
    number(overall, 0.5, 2)
    row(grid, "Overall size ×", overall)
    grip.fit_to_longest_item = false
    grip.clip_text = true
    row(grid, "Prop grip", grip)
    row(grid, "Bone name", label_edit)
    for spec in [["Mass (kg)", 0.001, 10000], ["Radius (m)", 0.001, 2],
                 ["Length ×", 0.25, 4], ["Forward (m)", -5, 5], ["Left (m)", -5, 5], ["Up (m)", -5, 5]]:
        var field := SpinBox.new()
        number(field, spec[1], spec[2])
        fields.append(field)
        row(grid, spec[0], field)
    for line in [hint, error]:
        line.custom_minimum_size = Vector2(670, 38)
        line.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
        column.add_child(line)
    hint.add_theme_color_override("font_color", Color("5ce7ce"))
    error.add_theme_color_override("font_color", Color("ffbf7f"))
    base.item_selected.connect(start)
    bare.toggled.connect(func(_on): start(base.selected))
    joints.item_selected.connect(pick)
    append.pressed.connect(add_child_bone)
    remove.pressed.connect(remove_last)
    confirmed.connect(submit)


func present(species: int, project := "") -> void:
    editing = not project.is_empty()
    title = "Edit rig" if editing else "Create rig   ·   Changing the base resets this draft"
    get_ok_button().text = "Apply rig" if editing else "Create rig"
    base.select(species)
    base.disabled = editing
    bare.visible = not editing
    bare.set_pressed_no_signal(false)
    if editing:
        load_draft(project)
    else:
        start(species)
    if not draft.is_empty():
        popup_centered()


func start(species: int) -> void:
    base.select(species)
    load_draft(compiler.design_template(species))


func load_draft(text: String) -> void:
    draft = Json.parse_document(text, Projects.MAX_BYTES, Projects.MAX_NUMBERS)
    if not draft.has("design"):
        draft.clear()
        get_parent().notice("Could not load the rig definition.", true)
        return
    var rig: Dictionary = draft.design
    if not editing:
        rig.name = "New " + base.get_item_text(base.selected)
        if bare.button_pressed:
            var keep := []
            var map := {-1: -1}
            for i in range(rig.bones.size()):
                var bone: Dictionary = rig.bones[i]
                if compiler.source_role(base.selected, bone.source) == 0:
                    continue
                map[i] = keep.size()
                bone.parent = map[int(bone.parent)]
                keep.append(bone)
            rig.grip = map.get(int(rig.grip), 2)
            rig.bones = keep
    title_edit.text = rig.name
    overall.value = rig.size
    shown_size = overall.value
    error.text = "Existing muscle lengths stay fixed. Refit after changing proportions." if editing else "Save your current take first if you want to keep it. Creating a rig starts a new walk."
    selected = -1
    rebuild(2)


func rebuild(index: int) -> void:
    joints.clear()
    grip.clear()
    for bone in draft.design.bones:
        joints.add_item(bone.name)
        grip.add_item(bone.name)
        if compiler.source_role(base.selected, bone.source) == 2:
            grip.set_item_disabled(grip.item_count - 1, true)
    grip.select(draft.design.grip)
    selected = -1
    pick(index)


func store_fields() -> void:
    if selected < 0:
        return
    var bone: Dictionary = draft.design.bones[selected]
    bone.name = label_edit.text.strip_edges()
    joints.set_item_text(selected, bone.name)
    grip.set_item_text(selected, bone.name)
    if draft.design.grip != grip.selected:
        draft.design.grip = grip.selected
    draft.design.name = title_edit.text.strip_edges()
    if overall.value != shown_size:
        draft.design.size = overall.value
        shown_size = overall.value
    # Avoid rounding imported values to the display precision when browsing.
    for i in range(fields.size()):
        var field := fields[i]
        if not field.editable or field.value == shown_values[i]:
            continue
        shown_values[i] = field.value
        if i < 3:
            var key: String = ["mass", "radius", "scale"][i]
            bone[key] = field.value
        else:
            bone.offset[i - 3] = field.value


func pick(index: int) -> void:
    store_fields()
    selected = index
    joints.select(index)
    joints.ensure_current_is_visible()
    var bones: Array = draft.design.bones
    var bone: Dictionary = bones[index]
    var role := compiler.source_role(base.selected, bone.source)
    label_edit.text = bone.name
    shown_values.clear()
    var values: Array = [bone.mass, bone.radius, bone.scale] + bone.offset
    for i in range(fields.size()):
        fields[i].editable = i < 2 or (i == 2 and role == 0 and bone.source >= 0) or (i > 2 and bone.source < 0)
        fields[i].value = values[i]
        shown_values.append(fields[i].value)
    append.disabled = role == 2 or bones.size() >= LIMIT
    remove.disabled = editing or bone.source != -1 or index != bones.size() - 1
    hint.text = "Support frame · The base keeps this chain connected for balance."
    if role == 2:
        hint.text = "Foot placement chain · Select the hip, shoulder or spine to extend the rig."
    elif bone.source < 0:
        hint.text = "Child of %s · Offsets set its rest direction. Add pose keys to animate it." % bones[int(bone.parent)].name
    elif role == 0:
        hint.text = "Animated branch · Length moves all its children. The base drives its swing."


func add_child_bone() -> void:
    if append.disabled:
        return
    store_fields()
    var bones: Array = draft.design.bones
    var condition: Dictionary = draft.get("physics", {}).get("condition", {})
    if condition.get("point", -1) == bones.size():
        condition.point = bones.size() + 1
    bones.append({"name": "Branch %d" % (bones.size() + 1), "parent": selected, "source": -1,
                  "offset": [0, 0, 0.2], "radius": 0.02, "mass": 0.1, "scale": 1})
    rebuild(bones.size() - 1)


func remove_last() -> void:
    if remove.disabled:
        return
    store_fields()
    var parent := int(draft.design.bones.pop_back().parent)
    if draft.design.grip == selected:
        draft.design.grip = parent
    rebuild(parent)


func submit() -> void:
    store_fields()
    var names := {}
    for bone in draft.design.bones:
        if bone.name.is_empty() or names.has(bone.name):
            error.text = "Give every bone a unique name."
            return
        names[bone.name] = true
        var xyz: Array = bone.offset
        var length := sqrt(xyz[0] ** 2 + xyz[1] ** 2 + xyz[2] ** 2)
        if bone.source < 0 and (length < 0.005 or length > 5.0):
            error.text = "Set the offset length of %s between 0.005 m and 5 m." % bone.name
            return
    var record := Projects.decode(Json.format_document(draft, compiler))
    var host = get_parent()
    if record.has("error") or not host.select_rig(record.id % 12, record):
        error.text = record.get("error", "Unable to solve this design. Check names, geometry, grip and muscle routes.")
        return
    hide()
    host.notice("Rig ready   ·   Space to play   ·   K to pose   ·   P to toggle the prop")


func verify() -> bool:
    var host = get_parent()
    for species in range(6):
        var old: AFBody = host.test
        host.project_action(host.ProjectItem.CREATE)
        if not visible:
            return false
        start(species)
        bare.button_pressed = true
        if joints.item_count != (13 if species < 2 else 23):
            return false
        pick(4)
        if not append.disabled or not grip.is_item_disabled(4):
            return false
        pick(2)
        add_child_bone()
        remove_last()
        add_child_bone()
        title_edit.text = "Aurora"
        label_edit.text = "New fin"
        grip.select(selected)
        fields[5].value = 0
        submit()
        if not visible or host.test != old:
            return false
        fields[5].value = 0.15
        submit()
        if visible or host.test.get_labels()[-1] != "New fin" or host.rig_name() != "Aurora":
            return false
        host.project_action(host.ProjectItem.EDIT)
        if not visible or not editing:
            return false
        var original: Dictionary = draft.design.duplicate(true)
        for i in range(joints.item_count):
            pick(i)
        store_fields()
        if draft.design != original:
            return false
        label_edit.text = "Dorsal fin"
        submit()
        if visible or host.test.get_labels()[-1] != "Dorsal fin":
            return false
        if host.variant % 2 == 0:
            host.toggle_prop()
        if host.test.get_parents()[-1] != selected or not host.replay(host.test.get_steps()):
            return false
    print("AF_DESIGNER_OK bases=6")
    return host.select_rig(1, {}, host.Drive.MUSCLES, false, true)
