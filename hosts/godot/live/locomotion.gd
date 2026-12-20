extends RefCounted

# A continuous five-stride walk must not rewind velocities or activations.
# For flight the final goal remains stationary during the standing hold.
const HEIGHT := [1.8, 2.3, 0.5, 1.0, 4.5, 2.9]
var ticks := 0
var holds := 0
var peak_activation := 0.0
var peak_error := 0.0
var max_drift := 0.0


func verify() -> bool:
    for id in range(12, 72):
        if id >= 24 and id < 48:
            continue
        if not trial(id):
            push_error("Muscle-only locomotion failed on variant %d at total tick %d" % [id, ticks])
            return false
    print("AF_LOCOMOTION_OK variants=36 cycles=5 ticks=%d holds=%d peak_activation=%.5f walk_error_pct=%.3f drift_mm=%.5f" %
          [ticks, holds, peak_activation, 100 * peak_error, 1000 * max_drift])
    return true


func trial(id: int) -> bool:
    var data := FileAccess.get_file_as_bytes("res://%d.afmotion" % id)
    var body := AFBody.new()
    var walking := id < 24
    if not body.load_motion(id, data, false, true):
        return false
    if not body.get_routes().is_empty() or body.get_drive()[5] != 0:
        return false
    if id == 12:
        # This hip direction has only projection roundoff on tick one.
        if not body.set_condition(3, 3, 0, 2) or not body.advance(1, Vector3.ZERO):
            return false
        if not body.get_limit().is_empty() or not body.set_condition(0, -1, 1, 2):
            return false
    var points := body.get_positions().size()
    var start := body.get_history()
    if body.load_motion(id, data, true, true) or body.load_motion(id, data, false, true, NAN):
        return false
    if body.set_walk_cycles(65) or body.set_walk_cycles(0) or body.set_walk_cycles(5) != walking:
        return false
    var duration := body.get_action_steps()
    if start != body.get_history() or (walking and body.get_steps() != 5 * duration):
        return false
    var airborne := 0
    var longest := 0
    var supported := 0
    var energy := 0.0
    var height: float = HEIGHT[(id % 12) >> 1]
    for t in range(1, body.get_steps() + 1):
        var checkpoint := t == (duration + 1 if walking else duration >> 1)
        if checkpoint and not body.save_checkpoint():
            return false
        if not body.advance(t, Vector3.ZERO):
            return false
        ticks += 1
        var m := body.get_measurements()
        var d := body.get_drive()
        if m[2] != 0 or m[10] != 0 or m[11] != 0 or m[13] != 0 or m[4] > 1e-6 or m[6] > 1e-7 or absf(m[7]) > 1e-8:
            return false
        if d[0] != 1 or d[1] != 1 or d[2] <= 0 or d[3] <= 0 or d[3] > 1 or d[4] != 0 or d[5] != 6 * (points - 1) or d[7] != 0:
            return false
        peak_activation = maxf(peak_activation, d[3])
        energy += absf(d[6])
        if checkpoint:
            var routes := body.get_routes()
            var history := body.get_history()
            if routes.size() != 2 * int(d[5]) or body.set_walk_cycles(1):
                return false
            var retry := body.branch_checkpoint()
            if not retry or retry.get_steps() != body.get_steps() or not retry.advance(t, Vector3.ZERO):
                return false
            if retry.get_history() != history or retry.get_routes() != routes or retry.get_drive() != d:
                return false
            if not walking and id % 2 == 1:
                if retry.drop_prop().size() != 8 or retry.get_routes() != routes or retry.get_drive() != d:
                    return false
                if not retry.save_checkpoint() or not retry.advance(t + 1, Vector3.ZERO):
                    return false
                if retry.get_routes().size() != routes.size() - 12 or retry.get_drive()[5] != d[5] - 6:
                    return false
                if not retry.restore_checkpoint() or retry.get_routes() != routes:
                    return false
        if walking:
            if body.is_standing():
                supported += 1
            peak_error = maxf(peak_error, m[3] / height)
            if m[3] > .05 * height:
                return false
        elif t > duration:
            holds += 1
            max_drift = maxf(max_drift, body.get_hold_drift())
            if not body.is_standing() or body.get_hold_drift() > .001 or body.get_com_speed() > .01:
                return false
        elif m[1] == 0:
            airborne += 1
            longest = maxi(longest, airborne)
        else:
            airborne = 0
    var travel := body.get_history()[1] - start[1]
    if energy <= 0 or absf(travel - body.get_travel()) > maxf(.001, body.get_travel() * .05):
        return false
    if walking and supported < .98 * body.get_steps():
        return false
    if not walking and longest * body.get_dt() < .08:
        return false
    # A zero-capacity branch with no overlay must deliver no tension.
    if not body.load_motion(id, data, false, true, 0) or not body.set_profile(PackedFloat64Array()):
        return false
    if not body.advance(1, Vector3.ZERO):
        return false
    var passive := body.get_drive()
    return passive[2] == 0 and passive[3] == 0 and passive[4] > 0 and passive[6] == 0 and passive[7] == 0
