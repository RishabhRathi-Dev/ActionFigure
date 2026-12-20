extends Control

const PANEL := Color("181a24")
const TILE := Color("262a38")
const LINE := Color("343848")
const INK := Color("f0f2ff")
const MUTED := Color("abb0c6")
const TEAL := Color("5ce7ce")
const LILAC := Color("c6b4ff")
const AMBER := Color("ffbf7f")
const ACTIVE := Color("3d335a")


func surface(fill: Color, border := Color.TRANSPARENT, radius := 7) -> StyleBoxFlat:
    var style := StyleBoxFlat.new()
    style.bg_color = fill
    style.set_corner_radius_all(radius)
    style.set_border_width_all(1)
    style.border_color = border
    return style


func place(node: Control, x: float, y: float, w: float, h: float) -> void:
    node.position = Vector2(x, y)
    node.size = Vector2(w, h)
    add_child(node)


func panel(x: float, y: float, w: float, h: float, fill := PANEL, radius := 0) -> void:
    var box := Panel.new()
    box.add_theme_stylebox_override("panel", surface(fill, Color.TRANSPARENT, radius))
    box.mouse_filter = Control.MOUSE_FILTER_IGNORE
    place(box, x, y, w, h)


func label(text: String, x: float, y: float, w: float, px := 15, tint := INK, align := HORIZONTAL_ALIGNMENT_LEFT) -> Label:
    var title := Label.new()
    title.text = text
    title.mouse_filter = Control.MOUSE_FILTER_IGNORE
    title.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
    title.horizontal_alignment = align
    title.add_theme_color_override("font_color", tint)
    title.add_theme_font_size_override("font_size", px)
    title.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
    place(title, x, y, w, 28)
    return title


func style_button(b: Button) -> void:
    b.add_theme_stylebox_override("normal", surface(TILE, LINE))
    b.add_theme_stylebox_override("hover", surface(Color("33384a"), LILAC))
    b.add_theme_stylebox_override("pressed", surface(ACTIVE, LILAC))
    b.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
    b.add_theme_font_size_override("font_size", 15)
    b.add_theme_color_override("font_color", INK)
    b.add_theme_color_override("font_pressed_color", LILAC)
    b.focus_mode = Control.FOCUS_NONE


func button(text: String, x: float, y: float, w: float, h: float, callback: Callable) -> Button:
    var b := Button.new()
    b.text = text
    style_button(b)
    b.pressed.connect(callback)
    place(b, x, y, w, h)
    return b


func accent(b: Button, active: bool) -> void:
    b.add_theme_stylebox_override("normal", surface(ACTIVE, LILAC) if active else surface(TILE, LINE))
    b.add_theme_color_override("font_color", LILAC if active else INK)


func choice(x: float, y: float, w: float, callback: Callable) -> OptionButton:
    var b := OptionButton.new()
    style_button(b)
    var skin := surface(TILE, LINE)
    skin.content_margin_left = 12
    b.add_theme_stylebox_override("normal", skin)
    b.fit_to_longest_item = false
    b.clip_text = true
    b.item_selected.connect(callback)
    place(b, x, y, w, 36)
    return b


func slider(x: float, y: float, w: float, lo: float, high: float, delta: float, callback: Callable) -> HSlider:
    var s := HSlider.new()
    s.min_value = lo
    s.max_value = high
    s.step = delta
    s.focus_mode = Control.FOCUS_NONE
    var groove := surface(LINE, Color.TRANSPARENT, 3)
    groove.content_margin_top = 3
    groove.content_margin_bottom = 3
    s.add_theme_stylebox_override("slider", groove)
    s.add_theme_stylebox_override("grabber_area", surface(LILAC))
    s.add_theme_stylebox_override("grabber_area_highlight", surface(TEAL))
    s.value_changed.connect(callback)
    place(s, x, y, w, 28)
    return s
