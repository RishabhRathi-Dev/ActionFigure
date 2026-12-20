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
    KINETIC, POTENTIAL, MOTORS, GUIDE, FLOOR, PUSH, RODS, INTEGRATION, MUSCLE, COUNT
}

var rng := RandomNumberGenerator.new()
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


func fail(reason: String) -> void:
    push_error("AFBody failure at tick %d / %s" % [tick, reason])
    set_physics_process(false)
    get_tree().quit(1)


func _ready() -> void:
    if "--expect-release" in OS.get_cmdline_user_args():
        if OS.has_feature("editor") or not OS.has_feature("release"):
            return fail("expected Windows release")
    if "--exercise-extensions" in OS.get_cmdline_user_args():
        set_physics_process(false)
        for probe in ["ensemble", "correction", "elastic"]:
            var script := load("res://%s.gd" % probe)
            for muscles in [false, true]:
                if not script or not script.new().verify(muscles):
                    return fail(probe + (" muscles" if muscles else " motors"))
        if not load("res://locomotion.gd").new().verify():
            return fail("locomotion")
        get_tree().quit()
        return
    if "--exercise-release" in OS.get_cmdline_user_args():
        set_physics_process(false)
        add_child(load("res://release_check.gd").new())
        return
    if DisplayServer.get_name() != "headless" or "--exercise-ui" in OS.get_cmdline_user_args():
        set_physics_process(false)
        add_child(load("res://studio.gd").new())
        return
    if not load("res://checks.gd").new().verify():
        return fail("motion matrix")
    var goals := FileAccess.get_file_as_bytes("res://1.afmotion")
    if not control.load_motion(1, goals, true) or not test.load_motion(1, goals, true):
        return fail("reference load")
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

    var current := snapshot()
    if current.size() != 7 + 18 * POINTS + Reading.COUNT + 9:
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
