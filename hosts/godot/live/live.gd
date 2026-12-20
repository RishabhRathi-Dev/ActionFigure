extends Node2D

const RATE := 250
const STEPS := 270

var control := AFBody.new()
var test := AFBody.new()
const CHECKPOINT := 24
const CHEST := 2
const GRIP := 20
const SWORD := 24
const POINTS := 25
const IMPULSE_LIMIT := 1e-7
const FRAME_US := 4000
enum Reading {
    PADS, FLOOR_N, GUIDE_N, TRACK_M, STRETCH_M, SLIP, IMPULSE_ERROR, WORK_ERROR,
    KINETIC, POTENTIAL, MOTORS, GUIDE, FLOOR, PUSH, RODS, INTEGRATION, COUNT
}

var rng := RandomNumberGenerator.new()
var headless := false
var replaying := false
var tick := 0
var hit_tick := 0
var kick := Vector3.ZERO
var recorded: Array[PackedFloat64Array] = []
var timings := PackedInt64Array()
var pair_timings := PackedInt64Array()
var left := PackedVector3Array()
var right := PackedVector3Array()
var metrics := PackedFloat64Array()
var peak_error := 0.0
var peak_work := 0.0
var push_work := 0.0
var peak_hand := 0.0
var peak_chest := 0.0
var peak_load := 0.0
var peak_guide := 0.0
var peak_slip := 0.0
var peak_stretch := 0.0
var supported := 0
var rejected := 0
var response := PackedFloat32Array()


func fail(reason: String) -> void:
    push_error("AFBody failure at tick %d / %s" % [tick, reason])
    set_physics_process(false)
    get_tree().quit(1)


func _ready() -> void:
    headless = DisplayServer.get_name() == "headless"
    if "--expect-release" in OS.get_cmdline_user_args():
        if OS.has_feature("editor") or not OS.has_feature("release"):
            return fail("expected Windows release")
    rng.randomize()
    if control.get_tick() != 0 or test.get_tick() != 0 or test.restore_checkpoint():
        return fail("invalid initial state")
    left = control.get_positions()
    right = test.get_positions()
    metrics = test.get_measurements()
    if left.size() != POINTS or left != right or metrics.size() != Reading.COUNT:
        return fail("initial display data")


func snapshot() -> PackedFloat64Array:
    var values := test.get_history()
    values.append_array(test.get_measurements())
    return values


func test_rejections(saved: PackedFloat64Array) -> bool:
    if test.advance(tick, Vector3.RIGHT) or test.advance(tick - 1, Vector3.LEFT):
        return false
    if test.advance(tick + 2, Vector3.UP) or test.advance(tick + 1, Vector3(NAN, 0, 0)):
        return false
    rejected += 4
    return test.get_tick() == tick and snapshot() == saved


func _physics_process(delta: float) -> void:
    if absf(delta - 1.0 / RATE) > 1e-7:
        return fail("unexpected fixed interval")
    tick += 1
    if not replaying and tick == hit_tick:
        # The host chooses the impulse during this callback. Neither the
        # native solver nor its baked targets receive it in advance.
        var sign_z := -1.0 if rng.randi_range(0, 1) else 1.0
        kick = Vector3(0, 0, sign_z * rng.randf_range(3.0, 6.0))
    var event := kick if tick == hit_tick else Vector3.ZERO

    var pair_start := Time.get_ticks_usec()
    if not control.advance(tick, Vector3.ZERO):
        return fail("control advance")
    var start := Time.get_ticks_usec()
    if not test.advance(tick, event):
        return fail("disturbed advance")
    var elapsed := Time.get_ticks_usec() - start
    left = control.get_positions()
    right = test.get_positions()
    metrics = test.get_measurements()
    var pair_elapsed := Time.get_ticks_usec() - pair_start
    if left.size() != POINTS or right.size() != POINTS or metrics.size() != Reading.COUNT:
        return fail("incomplete host read")
    if not headless:
        update_display()
        return

    var current := snapshot()
    if current.size() != 7 + 18 * POINTS + Reading.COUNT:
        return fail("incomplete state read")
    if replaying:
        if current != recorded[tick - CHECKPOINT]:
            return fail("rollback divergence")
        if tick == STEPS:
            finish()
        return

    timings.append(elapsed)
    pair_timings.append(pair_elapsed)
    if not test_rejections(current):
        return fail("rejected input changed state")
    if tick == CHECKPOINT:
        if not control.save_checkpoint() or not test.save_checkpoint():
            return fail("checkpoint")
        hit_tick = rng.randi_range(70, 165)
    if tick >= CHECKPOINT:
        recorded.append(current)
    if (not hit_tick or tick < hit_tick) and test.get_history() != control.get_history():
        return fail("different states before event")
    if tick == hit_tick and left[CHEST].distance_to(right[CHEST]) < 1e-5:
        return fail("missing same-tick response")

    for number in metrics:
        if not is_finite(number):
            return fail("non-finite measurement")
    if metrics[Reading.IMPULSE_ERROR] > IMPULSE_LIMIT or metrics[Reading.STRETCH_M] > 1e-6:
        return fail("impulse or link residual")
    if absf(metrics[Reading.WORK_ERROR]) > 1e-8:
        return fail("energy balance")
    if tick != hit_tick and metrics[Reading.PUSH] != 0.0:
        return fail("unexpected kick work")
    peak_work = maxf(peak_work, absf(metrics[Reading.WORK_ERROR]))
    push_work += metrics[Reading.PUSH]
    if metrics[Reading.PADS] > 0:
        if metrics[Reading.FLOOR_N] <= 0:
            return fail("unsupported contact reading")
        supported += 1
    for i in range(POINTS):
        if not right[i].is_finite() or right[i].y < -1e-6:
            return fail("invalid position")
    if absf(right[GRIP].distance_to(right[SWORD]) - 0.401) > 1e-5:
        return fail("sword detached")
    peak_error = maxf(peak_error, metrics[Reading.IMPULSE_ERROR])
    peak_load = maxf(peak_load, metrics[Reading.FLOOR_N])
    peak_guide = maxf(peak_guide, metrics[Reading.GUIDE_N])
    peak_slip = maxf(peak_slip, metrics[Reading.SLIP])
    peak_stretch = maxf(peak_stretch, metrics[Reading.STRETCH_M])
    peak_hand = maxf(peak_hand, left[GRIP].distance_to(right[GRIP]))
    peak_chest = maxf(peak_chest, left[CHEST].distance_to(right[CHEST]))
    if tick == STEPS:
        # The controller may hold the grip almost still despite a chest kick.
        if peak_chest < 0.0005 or supported == 0 or test.advance(STEPS + 1, Vector3.ZERO):
            return fail("incomplete trial or overrun")
        if not test.restore_checkpoint() or not control.restore_checkpoint():
            return fail("checkpoint restore")
        tick = CHECKPOINT
        if snapshot() != recorded[0] or test.get_history() != control.get_history():
            return fail("restored the wrong state")
        replaying = true


func summary(samples: PackedInt64Array, prefix: String) -> String:
    samples.sort()
    var missed := 0
    for cost in samples:
        if cost > FRAME_US:
            missed += 1
    var result := ""
    for p in [50, 95, 99, 100]:
        result += " %s_p%d_us=%d" % [prefix, p, samples[ceili(samples.size() * p / 100.0) - 1]]
    return result + " %s_misses=%d" % [prefix, missed]


func finish() -> void:
    var report := "AF_LIVE_OK ticks=%d replayed=%d rejected=%d" % [STEPS, STEPS - CHECKPOINT, rejected]
    report += " kick_tick=%d kick_z_ns=%.6f" % [hit_tick, kick.z]
    report += " chest_mm=%.4f hand_mm=%.4f" % [peak_chest * 1000, peak_hand * 1000]
    report += " supported=%d floor_n=%.4f guide_n=%.4f" % [supported, peak_load, peak_guide]
    report += " slip_m_s=%.6f link_m=%.10f impulse_error_ns=%.12f" % [peak_slip, peak_stretch, peak_error]
    report += " kick_j=%.6f work_error_j_kg=%.15f" % [push_work, peak_work]
    print(report + summary(timings, "step") + summary(pair_timings, "pair"))
    set_physics_process(false)
    get_tree().quit()

# Windowed mode displays both native sessions and the displacement history.
# The headless verification above excludes all drawing and interaction time.
const PARENTS := [-1, 0, 1, 0, 3, 4, 5, 6, 2, 8, 9, 10, 0, 12, 13, 14, 15, 2, 17, 18, 19, 2, 21, 22]
const INK := Color("eff1ff")
const MUTED := Color("a5a9c5")
const MINT := Color("63e1cb")
const LILAC := Color("b79cff")
const AMBER := Color("ffbc7c")


func reset_display() -> void:
    tick = 0
    hit_tick = 0
    kick = Vector3.ZERO
    response.clear()
    control = AFBody.new()
    test = AFBody.new()
    left = control.get_positions()
    right = test.get_positions()
    metrics = test.get_measurements()
    queue_redraw()


func _unhandled_key_input(event: InputEvent) -> void:
    if headless or not event is InputEventKey or not event.pressed or event.echo:
        return
    if event.keycode == KEY_R:
        reset_display()
    elif event.keycode == KEY_SPACE:
        hit_tick = tick + 1


func update_display() -> void:
    if tick == STEPS:
        reset_display()
        return
    if tick == CHECKPOINT and hit_tick == 0:
        hit_tick = rng.randi_range(70, 165)
    response.append(1000 * right[CHEST].distance_to(left[CHEST]))
    queue_redraw()


func label(x: float, y: float, value: String, size: int, color: Color) -> void:
    draw_string(ThemeDB.fallback_font, Vector2(x, y), value, HORIZONTAL_ALIGNMENT_LEFT, -1, size, color)


func draw_body(origin: float, points: PackedVector3Array, tint: Color) -> void:
    var display := PackedVector2Array()
    var travel := 1.06 * tick / STEPS
    for p in points:
        var horizontal := p.x - travel + 0.5 * p.z
        display.append(Vector2(origin + 168 * horizontal, 530 - 168 * p.y + 18 * p.z))
    draw_line(Vector2(origin - 198, 541), Vector2(origin + 290, 541), Color("41455b"), 2, true)
    for i in range(1, PARENTS.size()):
        var parent: Vector2 = display[PARENTS[i]]
        draw_line(parent, display[i], Color("8086a1"), 9, true)
        draw_line(parent, display[i], INK, 4, true)
    var blade := display[SWORD] - display[GRIP]
    var guard := blade.normalized().orthogonal() * 13
    var hilt := display[GRIP] + 0.24 * blade
    draw_line(display[GRIP], display[GRIP] + blade * 2, Color("bbe3ff"), 6, true)
    draw_line(hilt - guard, hilt + guard, AMBER, 5, true)
    for i in range(PARENTS.size()):
        draw_circle(display[i], 7, Color("30344a"), true, -1, true)
        draw_circle(display[i], 4, tint, true, -1, true)
    draw_circle(display[22], 17, INK, true, -1, true)
    draw_circle(display[22] + Vector2(7, 0), 5, Color("27293a"), true, -1, true)


func _draw() -> void:
    if headless or left.size() != POINTS or right.size() != POINTS or metrics.size() != Reading.COUNT:
        return
    label(28, 43, "ActionFigure   /   Live body comparison", 23, INK)
    label(824, 40, "250 Hz     ·     Space to kick     ·     R to reset", 15, MUTED)
    draw_rect(Rect2(24, 72, 544, 498), Color("1c1e2b"))
    draw_rect(Rect2(584, 72, 544, 498), Color("1c1e2b"))
    label(48, 109, "Control", 22, MINT)
    label(608, 109, "Disturbed", 22, LILAC)
    label(48, 134, "Human   /   Assisted walk with sword", 14, MUTED)
    var status := "Awaiting lateral impulse" if kick.is_zero_approx() else "Last kick   %+.2f N·s" % kick.z
    label(608, 134, status, 14, AMBER)
    draw_body(240, left, MINT)
    draw_body(800, right, LILAC)
    label(30, 610, "Chest displacement from control   /   mm", 17, INK)
    label(840, 610, "Pads   %d       Floor   %.0f N" % [metrics[Reading.PADS], metrics[Reading.FLOOR_N]], 16, MUTED)
    draw_line(Vector2(32, 684), Vector2(1120, 684), MUTED, 1)
    for i in range(1, response.size()):
        var x := 32.0 + 1088.0 * i / STEPS
        var prev := Vector2(x - 1088.0 / STEPS, 684 - minf(54, response[i - 1] * 10))
        draw_line(prev, Vector2(x, 684 - minf(54, response[i] * 10)), LILAC, 2, true)
    if not response.is_empty():
        label(410, 610, "%.3f mm" % response[-1], 16, LILAC)
