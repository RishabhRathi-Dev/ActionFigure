extends Node

var arm := AFArm.new()
var control := AFArm.new()
var tick := 0
var timings := PackedInt64Array()


func sample(session: AFArm) -> Array:
    return [session.get_tick(), session.get_wrist_rate(), session.get_normal_force(),
            session.get_shortfall(), session.get_tension()]


func fail(reason: String) -> void:
    push_error("AF replay at tick %d failed: %s" % [tick, reason])
    set_physics_process(false)
    get_tree().quit(1)


func _ready() -> void:
    if "--expect-release" in OS.get_cmdline_user_args():
        if OS.has_feature("editor") or not OS.has_feature("release"):
            fail("expected the standalone release template")


func _physics_process(delta: float) -> void:
    tick += 1
    if absf(delta - 1.0 / 240) > 1e-7:
        return fail("unexpected physics clock")
    var force := 10.0 if tick <= 24 else (15.0 if tick <= 48 else -10.0)
    var start := Time.get_ticks_usec()
    var accepted := arm.advance(tick, force)
    timings.append(Time.get_ticks_usec() - start)
    if not accepted or arm.get_tick() != tick or not control.advance(tick, force):
        return fail("valid input rejected")
    if tick == 1 and absf(arm.get_wrist_rate() - 0.0452994553) > 1e-9:
        return fail("chapter 47 wrist velocity mismatch")
    if tick == 25 and absf(arm.get_shortfall() - 8.57525) > 1e-8:
        return fail("live load change not applied")
    if tick == 49 and arm.get_normal_force() != 0.0:
        return fail("shelf pulled on released hand")

    # Repeated animation reads are safe. Wrong ticks and non-finite input
    # must leave this instance identical to the once-per-tick control.
    var saved := sample(arm)
    if arm.advance(tick, 99.0) or arm.advance(tick - 1, force) or arm.advance(tick + 2, force):
        return fail("duplicate, stale or skipped tick accepted")
    if arm.advance(tick + 1, NAN) or saved != sample(arm) or saved != sample(control):
        return fail("rejected callback changed the committed sample")
    if tick == 72:
        timings.sort()
        print("AF_REPLAY_OK ticks=72 rejected=288 p50_us=%d p95_us=%d" % [timings[35], timings[68]])
        set_physics_process(false)
        get_tree().quit(0)
