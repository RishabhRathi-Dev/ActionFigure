extends "res://kit.gd"

signal closed
signal help_requested

const Clip = preload("res://baked_clip.gd")

var clip: Clip
var stage := preload("res://stage.gd").new()
var clock: Label
var play: Button
var help_button: Button
var scrub: HSlider
var position_s := 0.0
var playing := false
var points := PackedVector3Array()


func _ready() -> void:
    mouse_filter = Control.MOUSE_FILTER_STOP
    panel(0, 0, 1440, 900)
    label("BAKED PLAYBACK", 28, 23, 175, 15, TEAL)
    label(clip.title, 214, 23, 782, 21)
    button("Fit camera", 1008, 17, 116, 40, fit_camera)
    button("Back to live", 1132, 17, 142, 40, close)
    help_button = button("Help   ·   F1", 1282, 17, 135, 40, help_requested.emit)
    place(stage, 20, 74, 1400, 695)
    stage.gui_input.connect(orbit)
    stage.bind_rig(clip.rig, clip.species, clip.loaded)
    fit_camera()
    button("Start", 28, 798, 74, 40, seek.bind(0.0))
    button("‹", 112, 798, 46, 40, step.bind(-1))
    play = button("Play", 168, 798, 104, 40, toggle_play)
    accent(play, true)
    button("›", 282, 798, 46, 40, step.bind(1))
    scrub = slider(350, 800, 790, 0, clip.times[-1], 0, seek)
    clock = label("", 1148, 803, 262, 16, LILAC, HORIZONTAL_ALIGNMENT_RIGHT)
    label("Space to play   ·   Arrows to step   ·   Drag to orbit   ·   Wheel to zoom   ·   Esc to return", 28, 855, 1200, 15, MUTED)
    seek(0)
    toggle_play()


func close() -> void:
    playing = false
    hide()
    closed.emit()
    queue_free()


func fit_camera() -> void:
    stage.yaw = -0.5 if clip.species < 2 else 0.4
    stage.pitch = 0.2
    stage.zoom = 1.0
    reframe()


func orbit(event: InputEvent) -> void:
    if event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
        stage.yaw -= event.relative.x * 0.01
        stage.pitch = clampf(stage.pitch + event.relative.y * 0.008, 0.03, 1.45)
    elif event is InputEventMouseButton and event.pressed:
        if event.button_index == MOUSE_BUTTON_WHEEL_UP:
            stage.zoom = minf(5, stage.zoom * 1.12)
        elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
            stage.zoom = maxf(0.4, stage.zoom / 1.12)
    reframe()


# Follow lateral drift as well as forward travel. Keep the usual ground
# framing until the projected rig or far end of a prop would be cropped.
func reframe() -> void:
    if points.is_empty():
        return
    var x: float = points[0].x - clip.offsets[0][0].x + stage.MID_X[clip.species]
    var z := points[0].z - clip.offsets[0][0].z
    stage.focus = Vector3(x, stage.height_m * 0.46, z)
    stage.update_camera()
    var basis := stage.camera.basis
    var low := Vector2(INF, INF)
    var high := -low
    for i in range(points.size()):
        var p := points[i]
        if clip.loaded and i == points.size() - 1:
            p = 2 * p - points[clip.parents[i]]
        var projected := Vector2(basis.x.dot(p - stage.focus), basis.y.dot(p - stage.focus))
        low = low.min(projected)
        high = high.max(projected)
    var aspect := stage.size.x / maxf(1, stage.size.y)
    var span := high - low
    var height := maxf(stage.camera.size * stage.zoom, 1.14 * maxf(span.x / aspect, span.y))
    var margin := Vector2(aspect, 1) * (height * 0.45)
    var shift := (low + margin).min(Vector2.ZERO) + (high - margin).max(Vector2.ZERO)
    stage.focus += basis.x * shift.x + basis.y * shift.y
    stage.update_camera()
    stage.camera.size = height / stage.zoom


func seek(seconds: float) -> void:
    if not is_finite(seconds):
        return
    playing = false
    render_at(clampf(seconds, 0, clip.times[-1]))


func render_at(seconds: float) -> void:
    position_s = seconds
    points = clip.sample(seconds)
    stage.pose(points, points[0].x - clip.offsets[0][0].x, PackedFloat64Array())
    reframe()
    scrub.set_value_no_signal(seconds)
    var frame := maxi(1, clip.times.bsearch(seconds, false))
    clock.text = "%d / %d    ·    %.3f / %.3f s" % [frame, clip.times.size(), seconds, clip.times[-1]]
    play.text = "Pause" if playing else ("Replay" if seconds == clip.times[-1] else "Play")


func step(direction: int) -> void:
    var index := clip.times.bsearch(position_s, direction < 0)
    if direction < 0:
        index -= 1
    seek(clip.times[clampi(index, 0, clip.times.size() - 1)])


func toggle_play() -> void:
    playing = not playing
    render_at(0.0 if position_s == clip.times[-1] else position_s)


func key(code: Key) -> void:
    match code:
        KEY_ESCAPE: close()
        KEY_SPACE: toggle_play()
        KEY_HOME: seek(0)
        KEY_END: seek(clip.times[-1])
        KEY_F: fit_camera()
        KEY_LEFT: step(-1)
        KEY_RIGHT: step(1)


func _process(delta: float) -> void:
    if playing:
        var t := minf(position_s + delta, clip.times[-1])
        playing = t < clip.times[-1]
        render_at(t)
