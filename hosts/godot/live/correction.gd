extends RefCounted

# Local input-loss fixture. One chest impulse is missing at the predicted
# peer. Keep its external release pending until that interval is confirmed.
const DELAY := 12
const LEAD := 5
const CHEST := 2


class Peer:
    var body := AFBody.new()
    var event_tick := 0
    var release_tick := 0
    var pending := PackedFloat64Array()
    var deliveries: Array[PackedFloat64Array] = []
    var confirmed := false
    var kicks := 0
    var muscle_only := false

    func load_variant(id: int, bytes: PackedByteArray, muscles: bool) -> bool:
        muscle_only = muscles
        if not body.load_motion(id, bytes, false, muscles):
            return false
        if muscles and not body.set_condition(5, 0, 0.9, 2.25):
            return false
        var apex := body.get_action_steps() >> 1
        event_tick = body.get_action_steps() >> 2 if id < 24 else apex - LEAD
        if id >= 48 and id % 2 == 1:
            release_tick = apex
        # The correction must also restore a nonzero activation history.
        var profile := body.get_profile()
        profile[7] = 0.01
        profile[12] = 0.1
        profile[13] = 0.55
        return body.set_profile(profile)

    func advance(kick: Vector3) -> bool:
        var tick := body.get_tick() + 1
        var impulse := kick if tick == event_tick else Vector3.ZERO
        if not body.advance(tick, impulse):
            return false
        if impulse != Vector3.ZERO:
            kicks += 1
        var m := body.get_measurements()
        if muscle_only and (m[10] != 0 or body.get_drive()[2] <= 0):
            return false
        if m[2] != 0 or m[11] != 0 or m[6] > 1e-7 or absf(m[7]) > 1e-8:
            return false
        if tick == release_tick:
            pending = body.drop_prop()
            if pending.size() != 8:
                return false
        return true

    func confirm() -> void:
        if not pending.is_empty():
            deliveries.append(pending)
            pending = PackedFloat64Array()
        confirmed = true

    func correct(tick: int, impulse: Vector3) -> bool:
        # Only the outstanding input may rewind this peer. The checkpoint
        # precedes both the missing impulse and any speculative release.
        if confirmed or tick != event_tick or not impulse.is_finite():
            return false
        var head := body.get_tick()
        if head < tick or impulse.length_squared() > 1e10:
            return false
        # Replay on an independent owner. Even an in-range impulse might
        # cause a later constraint rejection. Keep the old prediction and
        # any pending handoff intact until the whole correction succeeds.
        var candidate := Peer.new()
        candidate.body = body.branch_checkpoint()
        if not candidate.body or candidate.body.get_tick() != tick - LEAD:
            return false
        candidate.muscle_only = muscle_only
        candidate.event_tick = event_tick
        candidate.release_tick = release_tick
        while candidate.body.get_tick() < head:
            if not candidate.advance(impulse):
                return false
        body = candidate.body
        kicks = candidate.kicks
        pending = candidate.pending
        confirm()
        return true

    func matches(peer: Peer, tick: int) -> bool:
        return body.get_tick() == tick and peer.body.get_tick() == tick \
            and body.get_history() == peer.body.get_history() \
            and body.get_drive() == peer.body.get_drive() \
            and body.get_routes() == peer.body.get_routes() \
            and body.get_condition() == peer.body.get_condition() \
            and body.get_limit() == peer.body.get_limit() \
            and body.get_measurements() == peer.body.get_measurements() \
            and body.get_hold_drift() == peer.body.get_hold_drift() \
            and body.get_mass() == peer.body.get_mass() and deliveries == peer.deliveries


func verify(muscles: bool) -> bool:
    var releases := 0
    var smallest := INF
    var largest := 0.0
    var compared := 0
    var cases := 0
    for id in range(12, 24) + range(48, 72):
        var reference := Peer.new()
        var predicted := Peer.new()
        var bytes := FileAccess.get_file_as_bytes("res://%d.afmotion" % id)
        if not reference.load_variant(id, bytes, muscles) or not predicted.load_variant(id, bytes, muscles):
            return false
        var event := reference.event_tick
        var arrival := event + DELAY
        var impulse := Vector3(0, 0, 0.025 * reference.body.get_mass())
        for t in range(1, reference.body.get_steps() + 1):
            if not reference.advance(impulse) or not predicted.advance(Vector3.ZERO):
                push_error("Correction trial %d rejected step %d" % [id, t])
                return false
            if t == event - LEAD:
                if not predicted.body.save_checkpoint() or predicted.body.muscle_sample(0)[3] <= 0:
                    return false
            if t == arrival:
                var error := reference.body.get_positions()[CHEST].distance_to(predicted.body.get_positions()[CHEST])
                largest = maxf(largest, error)
                smallest = minf(smallest, error)
                if error < 1e-5 or not predicted.deliveries.is_empty():
                    return false
                if reference.release_tick:
                    if predicted.pending.is_empty() or predicted.pending == reference.pending:
                        return false
                    releases += 1
                var old := predicted.body.get_history()
                var channels := predicted.body.get_routes()
                var packet := predicted.pending.duplicate()
                if predicted.correct(event, Vector3(1000000, 0, 0)):
                    return false
                if id == 61 and predicted.correct(event, Vector3(99999, 0, 0)):
                    return false
                if channels != predicted.body.get_routes():
                    return false
                if old != predicted.body.get_history() or packet != predicted.pending or predicted.confirmed:
                    return false
                reference.confirm()
                if predicted.correct(event - 1, impulse) or not predicted.correct(event, impulse):
                    return false
                if predicted.correct(event, impulse) or predicted.kicks != 1:
                    return false
                if predicted.deliveries.size() != int(reference.release_tick != 0):
                    return false
            if t < event or t >= arrival:
                if not predicted.matches(reference, t):
                    push_error("Correction trial %d diverged at %d" % [id, t])
                    return false
                compared += 1
            if t > reference.body.get_action_steps() and not predicted.body.is_standing():
                return false
        cases += 1
    var tag := "AF_MUSCLE_CORRECTION_OK" if muscles else "AF_CORRECTION_OK"
    print(tag + " variants=%d delay=%d replayed=%d compared=%d duplicates=%d releases=%d chest_mm=%.3f..%.3f" %
          [cases, DELAY, cases * (LEAD + DELAY), compared, cases, releases, smallest * 1000, largest * 1000])
    return true
