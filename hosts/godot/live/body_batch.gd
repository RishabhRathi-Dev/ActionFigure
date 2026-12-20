extends RefCounted

# Main-thread coordinator for independent, looping AFBody sessions.
# Each job has exclusive access to its own fork while a frame is in flight.
# Never schedule interacting bodies here. They need a coupled step.
const MAX_TASKS := 8


class Job:
    var body: AFBody
    var ticks := 0
    var due := 0
    var staged := false
    var complete := false

    # Optional per-tick instrumentation. Runs on the worker and must not
    # touch scene nodes, other jobs or state visible outside this frame.
    func accept_tick() -> bool:
        return true

    static func due_at(frame: int, rate: int, dt: float) -> int:
        # Leave two scaled binary64 epsilons for the product and quotient
        # when the absolute tick count outgrows the initial 1e-9 tolerance.
        var target := frame / (rate * dt)
        return floori(target + maxf(1e-9, target * 4.440892098500626e-16))

    func advance_to(frame: int, rate: int) -> void:
        # Carry fractional time over loop boundaries, restarting only
        # when the next step falls due.
        due = due_at(frame, rate, body.get_dt())
        if due > ticks:
            if not body.save_checkpoint():
                return
            staged = true
            for i in range(ticks, due):
                if body.get_tick() == body.get_steps() and not body.restart_loop():
                    return
                if not body.advance(body.get_tick() + 1, Vector3.ZERO) or not accept_tick():
                    return
        complete = true


var _jobs: Array[Job] = []
var _frame := 0
var _rate := 0
var _tasks := 0
var _busy := false
var _wait_us := 0


func _available() -> bool:
    return OS.get_thread_caller_id() == OS.get_main_thread_id() and not _busy


func _new_job() -> Job:
    return Job.new()


# Start at the beginning of each supplied take, preserving its settings,
# including capacity, project kick and number of continuous walk cycles.
func configure(sources: Array[AFBody], rate := 250, tasks := 0) -> bool:
    if not _available() or sources.is_empty() or rate < 1 or rate > 1000:
        return false
    if tasks < 0 or tasks > MAX_TASKS:
        return false
    var prepared: Array[Job] = []
    for source in sources:
        if not source:
            return false
        var drive := source.get_drive()
        if drive.size() != 8:
            return false
        var job := _new_job()
        job.body = source.fork_start(drive[1])
        if not job.body or not (job.body.get_dt() > 0) or job.body.get_steps() <= 0:
            return false
        prepared.append(job)
    if tasks == 0:
        tasks = clampi(OS.get_processor_count() - 1, 1, MAX_TASKS)
    _jobs = prepared
    _tasks = mini(tasks, _jobs.size())
    _rate = rate
    _frame = 0
    return true


func _run(index: int, frame: int) -> void:
    _jobs[index].advance_to(frame, _rate)


func dispatch(frame: int) -> bool:
    if not _available() or _jobs.is_empty() or frame != _frame + 1:
        return false
    _busy = true
    var ok := _advance(frame)
    _busy = false
    return ok


func _advance(frame: int) -> bool:
    _wait_us = 0
    if _tasks == 1:
        for job in _jobs:
            job.advance_to(frame, _rate)
    else:
        # Always join before inspecting results or releasing the native bodies.
        var group := WorkerThreadPool.add_group_task(_run.bind(frame), _jobs.size(), _tasks, true)
        if group < 0:
            return false
        var started := Time.get_ticks_usec()
        WorkerThreadPool.wait_for_group_task_completion(group)
        _wait_us = Time.get_ticks_usec() - started
    var ok := true
    for job in _jobs:
        if not job.complete:
            ok = false
    var restored := true
    for job in _jobs:
        if ok:
            job.ticks = job.due
        elif job.staged and not job.body.restore_checkpoint():
            restored = false
        job.staged = false
        job.complete = false
    if not restored:
        _jobs.clear()
        return false
    if ok:
        _frame = frame
    return ok


func positions(index: int) -> PackedVector3Array:
    if not _available() or index < 0 or index >= _jobs.size():
        return PackedVector3Array()
    return _jobs[index].body.get_positions()
