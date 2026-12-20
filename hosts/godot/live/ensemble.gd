extends "res://body_batch.gd"

# Time the two copies of each unassisted motion with all per-tick safety
# checks enabled. Reference replay and fault injection are outside timing.
const RATE := 250
const FRAMES := 600
const BUDGET_US := 4000
const SUBJECTS := 36


class MeasuredJob extends Job:
    var muscle_only := false
    var peak_error := 0.0
    var reject_restart := false

    func accept_tick() -> bool:
        if reject_restart and body.get_tick() == 1:
            return false
        var m := body.get_measurements()
        if m.size() != 17 or m[2] != 0 or m[11] != 0 or not is_finite(m[4]):
            return false
        if not (m[6] <= 1e-7 and absf(m[7]) <= 1e-8):
            return false
        if muscle_only:
            var drive := body.get_drive()
            if m[10] != 0 or drive.size() != 8 or not (drive[2] > 0):
                return false
        if body.get_tick() == body.get_steps() and not body.is_standing():
            return false
        peak_error = maxf(peak_error, m[4])
        return true


var _muscles := false


func _new_job() -> Job:
    var job := MeasuredJob.new()
    job.muscle_only = _muscles
    return job


static func _matches(a: AFBody, b: AFBody) -> bool:
    return a.get_history() == b.get_history() and a.get_routes() == b.get_routes() and \
           a.get_drive() == b.get_drive() and a.get_measurements() == b.get_measurements()


# Independent serial replay after timing. Derive the total from elapsed
# seconds and drive a fresh session by integer ticks without the job clock.
static func _replay(a: Job, b: Job) -> bool:
    var n := a.body.get_steps()
    var total := floori((float(FRAMES) / RATE) / a.body.get_dt() + 1e-9)
    if total < n or a.ticks != total or b.ticks != total or not _matches(a.body, b.body):
        return false
    var serial := a.body.fork_start(1.0)
    if not serial:
        return false
    for i in range(total):
        if i > 0 and i % n == 0 and not serial.restart():
            return false
        if not serial.advance(1 + i % n, Vector3.ZERO):
            return false
    return a.body.get_tick() == 1 + (total - 1) % n and _matches(a.body, serial)


# Reject the first tick after a loop in one job. Even the job that
# finished successfully must restore its previous frame before a retry.
func _rollback_test(source: AFBody, tasks: int) -> bool:
    var pair: Array[AFBody] = [source, source]
    if not configure(pair, 1, tasks) or dispatch(2) or not dispatch(1) or dispatch(1):
        return false
    var first := _jobs[0] as MeasuredJob
    var second := _jobs[1] as MeasuredJob
    var before := first.body.get_history()
    var ticks := first.ticks
    if ticks >= first.body.get_steps() or 2 * ticks <= first.body.get_steps():
        return false
    first.reject_restart = true
    if dispatch(2) or first.ticks != ticks or second.ticks != ticks:
        return false
    if first.body.get_history() != before or not _matches(first.body, second.body):
        return false
    first.reject_restart = false
    if not dispatch(2) or not _matches(first.body, second.body) or source.get_tick() != 0:
        return false
    return first.ticks == 2 * ticks and positions(0) == positions(1)


func verify(muscle_only: bool, tasks := 0) -> bool:
    # At this exact boundary a fixed 1e-9 epsilon used to miss one tick.
    if Job.due_at(9663696, 144, 0.004) != 16777250 or Job.due_at(9663695, 144, 0.004) != 16777248:
        return false
    _muscles = muscle_only
    var sources: Array[AFBody] = []
    var costs := PackedInt64Array()
    costs.resize(FRAMES)
    var waits := PackedInt64Array()
    waits.resize(FRAMES)
    var steps := 0
    var points := 0
    var muscles := 0
    var misses := 0
    var peak_error := 0.0
    var started := Time.get_ticks_usec()
    for k in range(SUBJECTS):
        var id := (12 if k < 12 else 36) + k
        var body := AFBody.new()
        if not body.load_motion(id, FileAccess.get_file_as_bytes("res://%d.afmotion" % id), false, muscle_only):
            return false
        sources.append(body)
        points += body.get_positions().size()
        muscles += body.get_muscle_names().size()
        if muscle_only:
            muscles += 6 * (body.get_positions().size() - 1)
    var pair := sources.duplicate()
    pair.append_array(sources)
    if not configure(pair, RATE, tasks):
        return false
    points *= 2
    muscles *= 2
    var load_us := Time.get_ticks_usec() - started
    for frame in range(1, FRAMES + 1):
        var before := Time.get_ticks_usec()
        if not dispatch(frame):
            return false
        var elapsed := Time.get_ticks_usec() - before
        costs[frame - 1] = elapsed
        waits[frame - 1] = _wait_us
        if elapsed > BUDGET_US:
            misses += 1
    for job in _jobs:
        steps += job.ticks
        peak_error = maxf(peak_error, (job as MeasuredJob).peak_error)
    for i in range(SUBJECTS):
        if not _replay(_jobs[i], _jobs[i + SUBJECTS]):
            return false
    if peak_error > 1e-6 or steps != 46176:
        return false
    var used := _tasks
    var bodies := _jobs.size()
    if not _rollback_test(sources[0], tasks):
        return false
    var first := costs[0]
    costs.sort()
    var tag := "AF_MUSCLE_ENSEMBLE_OK" if muscle_only else "AF_ENSEMBLE_OK"
    var report := tag + " bodies=%d frames=%d steps=%d points=%d muscles=%d" % [
        bodies, FRAMES, steps, points, muscles]
    report += " load_us=%d first_us=%d" % [load_us, first]
    for p in [50, 95, 99, 100]:
        report += " p%d_us=%d" % [p, costs[ceili(costs.size() * p / 100.0) - 1]]
    waits.sort()
    report += " wait_p99_us=%d wait_max_us=%d" % [waits[ceili(FRAMES * 0.99) - 1], waits[-1]]
    report += " over_4ms=%d max_stretch_m=%.10f tasks=%d serial_checks=%d rollback=1 cpu=%s" % [
        misses, peak_error, used, SUBJECTS, OS.get_processor_name()]
    print(report)
    return true
