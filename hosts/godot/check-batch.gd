extends SceneTree

# Run outside the game package. Exercise a genuine solver rejection on
# every leg of the batch while other bodies finish their work normally.
const Batch := preload("res://body_batch.gd")
const VARIANTS := 12
var owners: Array[WeakRef] = []
var retained: Array[PackedVector3Array] = []
var expected: Array[PackedVector3Array] = []
var rejections := 0
var comparisons := 0


func _initialize() -> void:
    run.call_deferred()


func source(id: int, discontinuity: bool) -> AFBody:
    var body := AFBody.new()
    var bytes := FileAccess.get_file_as_bytes("res://%d.afmotion" % id)
    if discontinuity:
        # AFM1 stores one four-double record per joint plus a prop axis.
        # Translate every target at tick 14 without changing bone lengths.
        # The geometry remains valid but following it violates the speed cap.
        if bytes.size() < 16 or bytes.decode_u32(0) != 0x314d4641:
            return null
        var count := bytes.decode_u32(12)
        if count < 2 or bytes.size() < 16 + 15 * (count + 1) * 32:
            return null
        for i in range(count):
            var offset := 16 + (14 * (count + 1) + i) * 32
            bytes.encode_double(offset, bytes.decode_double(offset) + 2.0)
    if not body.load_motion(id, bytes, false, true, 1.023):
        return null
    if not body.set_walk_cycles(2) or not body.set_project_kick(0.0001 if id % 2 else -0.0001):
        return null
    if not body.set_condition(3, 2, 0.9989, 2.0001):
        return null
    return body


func snapshot(body: AFBody) -> Array:
    return [body.get_history(), body.get_routes(), body.get_limit(), body.get_condition(),
            body.get_drive(), body.get_measurements(), body.get_positions(), body.get_steps(),
            body.get_project_kick(), body.get_travel(), body.get_hold_drift()]


func rejection(fault: int, tasks: int) -> bool:
    var inputs: Array[AFBody] = []
    for i in range(VARIANTS):
        var body := source(i + 12, i == fault)
        if not body:
            return false
        inputs.append(body)
    var batch := Batch.new()
    if not batch.configure(inputs, 50, tasks) or not batch.dispatch(1) or not batch.dispatch(2):
        return false
    # Advancing the source after configure must leave the fork untouched.
    var bad := inputs[fault]
    for tick in range(1, 14):
        if not bad.advance(tick, Vector3.ZERO):
            return false
    if bad.advance(14, Vector3.ZERO) or bad.get_tick() != 13:
        return false
    var saved := []
    for job in batch._jobs:
        if job.ticks != 10 or job.body.get_tick() != 10:
            return false
        saved.append(snapshot(job.body))
        owners.append(weakref(job.body))
    for attempt in range(3):
        if batch.dispatch(3) or batch._frame != 2:
            return false
        rejections += 1
        for i in range(VARIANTS):
            var job := batch._jobs[i]
            if job.ticks != 10 or job.staged or job.complete or snapshot(job.body) != saved[i]:
                return false
            comparisons += 1
    return true


func readers(tasks: int) -> bool:
    var inputs: Array[AFBody] = []
    for i in range(VARIANTS):
        var body := source(12 + i, false)
        if not body:
            return false
        inputs.append(body)
    var batch := Batch.new()
    if not batch.configure(inputs, 250, tasks):
        return false
    for job in batch._jobs:
        owners.append(weakref(job.body))
    # Hold three complete frames through later advances and replacement.
    for frame in range(1, 41):
        if not batch.dispatch(frame) or batch.dispatch(frame):
            return false
        for i in range(VARIANTS):
            var pose := batch.positions(i)
            if pose.is_empty() or not inputs[i].advance(frame, Vector3.ZERO):
                return false
            var reference := inputs[i].get_positions()
            if pose != reference:
                return false
            if frame <= 3:
                retained.append(pose)
                expected.append(reference)
            # A second client gets a separate array. Assignment alone
            # would alias the first client's PackedVector3Array.
            var other := batch.positions(i)
            other[0] = Vector3.INF
            if batch.positions(i) != reference:
                return false
    var invalid: Array[AFBody] = [inputs[0], AFBody.new()]
    if batch.configure(invalid) or not batch.dispatch(41):
        return false
    for i in range(VARIANTS):
        if not inputs[i].advance(41, Vector3.ZERO) or snapshot(batch._jobs[i].body) != snapshot(inputs[i]):
            return false
    if not batch.configure(inputs, 250, tasks) or batch.dispatch(42) or not batch.dispatch(1):
        return false
    for i in range(VARIANTS):
        var job := batch._jobs[i]
        owners.append(weakref(job.body))
        if not inputs[i].restart() or not inputs[i].advance(1, Vector3.ZERO):
            return false
        if job.ticks != 1 or snapshot(job.body) != snapshot(inputs[i]):
            return false
    return true


func run() -> void:
    for tasks in [1, 8]:
        for id in range(VARIANTS):
            if not rejection(id, tasks):
                printerr("Rollback failed for variant ", id, " with task count ", tasks)
                quit(1)
                return
        if not readers(tasks):
            printerr("Retained poses or replacement failed with task count ", tasks)
            quit(1)
            return
    await process_frame
    await process_frame
    for ref in owners:
        if ref.get_ref() != null:
            printerr("A worker retained a retired AFBody")
            quit(1)
            return
    if retained != expected:
        printerr("Retired snapshots changed")
        quit(1)
        return
    print("AF_BATCH_LIFETIME_OK rejected=%d restored=%d poses=%d retired=%d" % [
        rejections, comparisons, retained.size(), owners.size()])
    quit()
