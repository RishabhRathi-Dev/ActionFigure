extends RefCounted

# Serial workload in one Godot process. Each character owns a body session.
# The same 36 unassisted motions appear twice so shared-state bugs can be
# detected by comparing complete histories at the end of the timed section.
const RATE := 250
const FRAMES := 600
const BUDGET_US := 4000
const SUBJECTS := 36


func verify(muscle_only: bool) -> bool:
    var bodies: Array[AFBody] = []
    var ticks := PackedInt64Array()
    var costs := PackedInt64Array()
    var steps := 0
    var points := 0
    var muscles := 0
    var misses := 0
    var peak_error := 0.0
    var started := Time.get_ticks_usec()
    for i in range(SUBJECTS * 2):
        var k := i % SUBJECTS
        var id := (12 if k < 12 else 36) + k
        var body := AFBody.new()
        if not body.load_motion(id, FileAccess.get_file_as_bytes("res://%d.afmotion" % id), false, muscle_only):
            return false
        bodies.append(body)
        ticks.append(0)
        points += body.get_positions().size()
        muscles += body.get_muscle_names().size()
        if muscle_only:
            muscles += 6 * (body.get_positions().size() - 1)
    var load_us := Time.get_ticks_usec() - started
    for frame in range(1, FRAMES + 1):
        var before := Time.get_ticks_usec()
        for i in range(bodies.size()):
            var body := bodies[i]
            # An absolute clock avoids losing a fractional interval at a
            # boundary. Restart only when the next independent take is due.
            var due := floori(frame / (RATE * body.get_dt()) + 1e-9)
            while ticks[i] < due:
                if body.get_tick() == body.get_steps() and not body.restart():
                    return false
                if not body.advance(body.get_tick() + 1, Vector3.ZERO):
                    return false
                var m := body.get_measurements()
                if muscle_only and (m[10] != 0 or body.get_drive()[2] <= 0):
                    return false
                if m[2] != 0 or m[11] != 0 or m[6] > 1e-7 or absf(m[7]) > 1e-8:
                    return false
                if body.get_tick() == body.get_steps() and not body.is_standing():
                    return false
                peak_error = maxf(peak_error, m[4])
                ticks[i] += 1
                steps += 1
        var elapsed := Time.get_ticks_usec() - before
        costs.append(elapsed)
        if elapsed > BUDGET_US:
            misses += 1
    for i in range(SUBJECTS):
        var a := bodies[i]
        var b := bodies[i + SUBJECTS]
        if ticks[i] < a.get_steps() or a.get_history() != b.get_history():
            return false
        if a.get_routes() != b.get_routes() or a.get_drive() != b.get_drive():
            return false
        if a.get_tick() != 1 + ((ticks[i] - 1) % a.get_steps()):
            return false
    if peak_error > 1e-6:
        return false
    var first := costs[0]
    costs.sort()
    var tag := "AF_MUSCLE_ENSEMBLE_OK" if muscle_only else "AF_ENSEMBLE_OK"
    var report := tag + " bodies=%d frames=%d steps=%d points=%d muscles=%d" % [
        bodies.size(), FRAMES, steps, points, muscles]
    report += " load_us=%d first_us=%d" % [load_us, first]
    for p in [50, 95, 99, 100]:
        report += " p%d_us=%d" % [p, costs[ceili(costs.size() * p / 100.0) - 1]]
    report += " over_4ms=%d max_stretch_m=%.10f cpu=%s" % [misses, peak_error, OS.get_processor_name()]
    print(report)
    return true
