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
    var kind := "CUSTOM RIG  ·  BAKED" if clip.custom else "BAKED PLAYBACK"
    if clip.capture:
        kind = "VIDEO  ·  PLAY ONCE"
    label(kind, 28, 23, 175, 15, TEAL)
    label(clip.title, 214, 23, 782, 21)
    button("Fit camera", 1008, 17, 116, 40, fit_camera)
    button("Back to live", 1132, 17, 142, 40, close)
    help_button = button("Help   ·   F1", 1282, 17, 135, 40, help_requested.emit)
    place(stage, 20, 74, 1400, 695)
    stage.gui_input.connect(orbit)
    stage.bind_bake(clip)
    fit_camera()
    button("Start", 28, 798, 74, 40, seek.bind(0.0))
    button("‹", 112, 798, 46, 40, step.bind(-1))
    play = button("Play", 168, 798, 104, 40, toggle_play)
    accent(play, true)
    button("›", 282, 798, 46, 40, step.bind(1))
    var extra := 120 if clip.times[-1] >= 600 else 0
    scrub = slider(350, 800, 790 - extra, 0, clip.times[-1], 0, seek)
    clock = label("", 1148 - extra, 803, 262 + extra, 16, LILAC, HORIZONTAL_ALIGNMENT_RIGHT)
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
    var x: float = points[0].x - clip.origin.x + stage.MID_X[clip.species] * clip.size_scale
    var z := points[0].z - clip.origin.z
    stage.focus = Vector3(x, stage.height_m * 0.46, z)
    stage.update_camera()
    stage.frame_points(points)


func seek(seconds: float) -> void:
    if not is_finite(seconds):
        return
    playing = false
    render_at(clampf(seconds, 0, clip.times[-1]))


static func _time(seconds: float) -> String:
    var t := roundi(seconds * 100)
    return "%02d:%02d:%02d.%02d" % [floori(t / 360000.0), floori(t / 6000.0) % 60, floori(t / 100.0) % 60, t % 100]


func render_at(seconds: float) -> void:
    position_s = seconds
    points = clip.sample(seconds)
    stage.pose(points, points[0].x - clip.origin.x, PackedFloat64Array())
    reframe()
    scrub.set_value_no_signal(seconds)
    var frame := maxi(1, clip.key_index(seconds, false))
    if clip.times[-1] >= 600:
        clock.text = "%d/%d  ·  %s / %s" % [frame, clip.times.size(), _time(seconds), _time(clip.times[-1])]
    else:
        var format := "%d / %d  ·  %.2f / %.2f s" if clip.capture else "%d / %d    ·    %.3f / %.3f s"
        clock.text = format % [frame, clip.times.size(), seconds, clip.times[-1]]
    play.text = "Pause" if playing else ("Replay" if seconds == clip.times[-1] else "Play")


func step(direction: int) -> void:
    var index := clip.key_index(position_s, direction < 0)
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
