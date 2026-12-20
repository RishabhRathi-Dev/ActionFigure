extends ConfirmationDialog

# Transient authoring inputs. Only the derived capacity in N enters a take.
signal applied(force: float)

var inputs: Array[SpinBox] = []
var source := Label.new()
var result := Label.new()
var target: AFBody
var estimate := PackedFloat64Array()


func _ready() -> void:
    title = "Estimate muscle capacity"
    dialog_hide_on_ok = false
    get_ok_button().text = "Apply force"
    var column := VBoxContainer.new()
    column.add_theme_constant_override("separation", 14)
    add_child(column)
    source.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    source.custom_minimum_size.x = 480
    column.add_child(source)
    var grid := GridContainer.new()
    grid.columns = 2
    grid.add_theme_constant_override("v_separation", 10)
    grid.add_theme_constant_override("h_separation", 24)
    column.add_child(grid)
    for spec in [["Muscle mass (kg)", 10000], ["Fibre length (mm)", 100000],
                 ["Pennation (degrees)", 90], ["Fibre stress (kPa)", 10000]]:
        var label := Label.new()
        label.text = spec[0]
        label.custom_minimum_size.x = 220
        grid.add_child(label)
        var field := SpinBox.new()
        field.step = 0.000000001
        field.max_value = spec[1]
        field.custom_minimum_size = Vector2(230, 39)
        field.value_changed.connect(recalculate)
        grid.add_child(field)
        inputs.append(field)
    column.add_child(result)
    var details := Label.new()
    details.text = "Area uses a density of 1,060 kg/m³. The force includes pennation.\nOnly capacity is saved. The safety limiter can reduce actual force."
    details.add_theme_font_size_override("font_size", 14)
    column.add_child(details)
    confirmed.connect(apply_force)
    visibility_changed.connect(func():
        if not visible:
            target = null
    )


func prepare(body: AFBody, route: String) -> bool:
    var profile := body.get_anatomy()
    if profile.is_empty():
        return false
    target = body
    var index: int = profile.names.find(route)
    var defaults := PackedFloat64Array([0.106, 0.1, 0, 300000])
    if index >= 0:
        defaults = profile.inputs.slice(4 * index, 4 * index + 4)
    source.text = "%s   ·   %s" % [route, "Estimated from this rig" if index >= 0 else "Generic example"]
    for i in range(4):
        inputs[i].set_value_no_signal(defaults[i] * [1.0, 1000.0, 1.0, 0.001][i])
    recalculate()
    return not estimate.is_empty()


func recalculate(_value := 0.0) -> void:
    if not target:
        return
    estimate = target.estimate_muscle(inputs[0].value, inputs[1].value * .001,
                                     inputs[2].value, inputs[3].value * 1000)
    get_ok_button().disabled = estimate.is_empty()
    if estimate.is_empty():
        result.text = "Check inputs. Capacity must be above 0 and at most 100,000 N."
    else:
        result.text = "Fibre area   %.3f cm²            Capacity   %.3f N" % [estimate[0] * 10000, estimate[1]]


func apply_force() -> void:
    for box in inputs:
        if box.get_line_edit().has_focus():
            box.apply()
    recalculate()
    if not estimate.is_empty():
        applied.emit(estimate[1])
        hide()
