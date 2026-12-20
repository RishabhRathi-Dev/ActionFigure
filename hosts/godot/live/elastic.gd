extends RefCounted

# One unladen and one loaded rig on parallel tracks 4 m apart. Link their
# chests halfway through each action with a bilateral spring pre-stretched
# 20 mm. The spring exchanges momentum with both rigs. No inter-rig contacts.
const TRACK_M := 4.0
const PRELOAD_M := 0.02
const OMEGA := 4.0 # nominal free relative mode, rad/s
const CHEST := 2


class Endpoint:
    var body := AFBody.new()
    var control := AFBody.new()
    var position: int
    var velocity: int
    var state: PackedFloat64Array
    var work := 0.0
    var response := 0.0
    var max_drift := 0.0

    var muscle_only := false

    func start(id: int, muscles: bool) -> bool:
        muscle_only = muscles
        var bytes := FileAccess.get_file_as_bytes("res://%d.afmotion" % id)
        if not body.load_motion(id, bytes, false, muscles) or not control.load_motion(id, bytes, false, muscles):
            return false
        var labels := body.get_labels()
        if labels.size() <= CHEST or labels[CHEST] != "Chest":
            return false
        # Seven summary values, activation history, then native XYZ triples.
        state = body.get_history()
        var count := body.get_parents().size()
        var header := 7 + body.get_muscle_names().size()
        position = header + 3 * CHEST
        velocity = position + 3 * count
        return state.size() == header + 18 * count

    func impulse_work(j: Vector3) -> float:
        return j.x * state[velocity] - j.z * state[velocity+1] + j.y * state[velocity+2]

    func step(tick: int, j: Vector3, side: float) -> bool:
        var before := impulse_work(j)
        if not body.advance(tick, j) or not control.advance(tick, Vector3.ZERO):
            return false
        state = body.get_history()
        var m := body.get_measurements()
        if muscle_only and (m[10] != 0 or body.get_drive()[2] <= 0 or control.get_drive()[7] != 0):
            return false
        if m[2] != 0 or m[11] != 0 or m[6] > 1e-7 or absf(m[7]) > 1e-8 or m[4] > 1e-6:
            return false
        if tick >= body.get_action_steps():
            if not body.is_standing():
                return false
            max_drift = maxf(max_drift, body.get_hold_drift())
        # Reconstruct each chest's work independently of the native ledger.
        work = m[13]
        if not is_finite(work) or absf(work - 0.5 * (before + impulse_work(j))) > 1e-10:
            return false
        var free := control.get_history()
        response = maxf(response, side * (free[position+1] - state[position+1]))
        return true


var peak_bw := 0.0
var peak_centered := 0.0
var peak_endpoint := 0.0
var min_response := INF
var worst_drift := 0.0


# Separation of the actual chest particles. Use double precision through
# the length calculation and convert to Godot axes before applying impulse.
func span(a: Endpoint, b: Endpoint) -> PackedFloat64Array:
    var x := b.state[b.position] - a.state[a.position]
    var y := b.state[b.position+2] - a.state[a.position+2]
    var z := TRACK_M + a.state[a.position+1] - b.state[b.position+1]
    return PackedFloat64Array([x, y, z, sqrt(x*x + y*y + z*z)])


# The core drifts using v_new and accounts for work using (v_old + v_new)/2.
# Hence x - dt*v/2 moves by exactly that mean velocity times dt. Track
# spring energy there as well as at the unshifted particle positions.
func centered_energy(a: Endpoint, b: Endpoint, r: PackedFloat64Array,
                     dt: float, k: float, rest: float) -> float:
    var x := r[0] - 0.5 * dt * (b.state[b.velocity] - a.state[a.velocity])
    var y := r[1] - 0.5 * dt * (b.state[b.velocity+2] - a.state[a.velocity+2])
    var z := r[2] - 0.5 * dt * (a.state[a.velocity+1] - b.state[b.velocity+1])
    var stretch := sqrt(x*x + y*y + z*z) - rest
    return 0.5 * k * stretch * stretch


func trial(id: int, muscles: bool) -> int:
    var a := Endpoint.new()
    var b := Endpoint.new()
    if not a.start(id, muscles) or not b.start(id + 1, muscles):
        return 0
    var dt := a.body.get_dt()
    var steps := a.body.get_steps()
    var engage := 1 + (a.body.get_action_steps() >> 1)
    if b.body.get_dt() != dt or b.body.get_steps() != steps or b.body.get_mass() <= a.body.get_mass():
        return 0
    var mass := a.body.get_mass()
    if not is_finite(mass) or mass <= 0 or not is_finite(b.body.get_mass()):
        return 0
    var reduced := mass * b.body.get_mass() / (mass + b.body.get_mass())
    var k := reduced * OMEGA * OMEGA
    var rest := 0.0
    var preloaded := 0.5 * k * PRELOAD_M * PRELOAD_M
    var centered_start := 0.0
    var work := 0.0
    var r := span(a, b)
    for tick in range(1, steps + 1):
        if not is_finite(r[3]) or r[3] < 1e-6:
            return 0
        if tick == engage:
            if a.state != a.control.get_history() or b.state != b.control.get_history():
                return 0
            rest = r[3] - PRELOAD_M
            centered_start = centered_energy(a, b, r, dt, k, rest)
        var j := Vector3.ZERO
        if tick >= engage:
            var force := k * (r[3] - rest)
            peak_bw = maxf(peak_bw, absf(force) / (mass * 9.81))
            var scale := dt * force / r[3]
            j = Vector3(scale * r[0], scale * r[1], scale * r[2])
        if not a.step(tick, j, 1.0) or not b.step(tick, -j, -1.0):
            return 0
        r = span(a, b)
        if tick >= engage:
            work += a.work + b.work
            var stretch := r[3] - rest
            var endpoint := work + 0.5 * k * stretch * stretch - preloaded
            var centered := work + centered_energy(a, b, r, dt, k, rest) - centered_start
            if not is_finite(endpoint) or not is_finite(centered):
                return 0
            peak_endpoint = maxf(peak_endpoint, absf(endpoint) / preloaded)
            peak_centered = maxf(peak_centered, absf(centered) / preloaded)
    min_response = minf(min_response, minf(a.response, b.response))
    worst_drift = maxf(worst_drift, maxf(a.max_drift, b.max_drift))
    # Limit the explicit coupling step's energy defect at every prefix,
    # and require real inward motion on both sides relative to free controls.
    if peak_endpoint > 0.08 or peak_centered > 0.001 or peak_bw > 0.04:
        return 0
    if min_response < 0.003 or worst_drift > 0.005:
        return 0
    return steps


func verify(muscles: bool) -> bool:
    var pairs := 0
    var ticks := 0
    for first in [12, 48, 60]:
        for id in range(first, first + 12, 2):
            var completed := trial(id, muscles)
            if not completed:
                push_error("Elastic pair failed on %d" % id)
                return false
            ticks += completed
            pairs += 1
    var tag := "AF_MUSCLE_ELASTIC_OK" if muscles else "AF_ELASTIC_OK"
    print(tag + " pairs=%d ticks=%d peak_bw=%.5f centered_ratio=%.7f endpoint_ratio=%.6f min_response_mm=%.4f max_drift_mm=%.4f" %
          [pairs, ticks, peak_bw, peak_centered, peak_endpoint, 1000 * min_response, 1000 * worst_drift])
    return true
