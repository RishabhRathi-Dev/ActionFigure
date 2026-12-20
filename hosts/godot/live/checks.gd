extends RefCounted

const Profiles = preload("res://profiles.gd")

# Direction of the same anatomical span used by the native heading test.
func heading(points: PackedVector3Array) -> Vector2:
    var span := points[3] - points[0]
    return Vector2(span.x, -span.z)


func verify() -> bool:
    var body := AFBody.new()
    var walks := 0
    var jumps := 0
    var min_air := INF
    var max_air := 0.0
    var peak_error := 0.0
    var holds := 0
    var max_drift := 0.0
    var max_speed := 0.0
    for variant in range(72):
        var jumping := variant >= 24
        var assisted := variant < 12 or (variant >= 24 and variant < 48)
        var bytes := FileAccess.get_file_as_bytes("res://%d.afmotion" % variant)
        if not body.load_motion(variant, bytes, assisted):
            return false
        var before := body.get_history()
        if body.load_motion(variant, bytes, not assisted):
            return false
        if body.load_motion(variant ^ 1, bytes, assisted) or body.load_motion(variant, bytes.slice(1), assisted):
            return false
        bytes.encode_double(16, NAN)
        if body.load_motion(variant, bytes, assisted) or body.get_history() != before:
            return false
        var count := body.get_labels().size() + variant % 2
        if body.get_parents().size() != count or body.get_radii().size() != body.get_labels().size():
            return false
        var start := heading(body.get_positions())
        var previous := body.get_height()
        var earlier := previous
        var rise := 0.0
        var airborne := 0
        var longest := 0
        var support := false
        var dt := body.get_dt()
        var action := body.get_action_steps()
        var extension := body.get_steps() - action
        if (jumping and not assisted and extension != ceili(0.5 / dt)) or ((assisted or not jumping) and extension != 0):
            return false
        var landing := PackedFloat64Array()
        for i in range(1, body.get_steps() + 1):
            if not body.advance(i, Vector3.ZERO):
                push_error("Variant %d rejected step %d" % [variant, i])
                return false
            var m := body.get_measurements()
            if not assisted and (m[2] != 0 or m[11] != 0):
                return false
            if absf(m[6]) > 1e-7 or absf(m[7]) > 1e-8:
                return false
            var positions := body.get_positions()
            if positions.size() != count:
                return false
            for point in positions:
                if not point.is_finite() or point.y < -1e-6:
                    return false
            if i == action and extension > 0:
                landing = body.get_history()
                if not body.is_standing():
                    push_error("No clean landing on variant %d" % variant)
                    return false
            if i > action:
                holds += 1
                var drift := body.get_hold_drift()
                var speed := body.get_com_speed()
                max_drift = maxf(max_drift, drift)
                max_speed = maxf(max_speed, speed)
                if not body.is_standing() or drift > 0.02 or speed > 0.1 or m[5] > 0.1:
                    push_error("Hold %d step %d. Pads %d, drift %.4f m, speed %.4f m/s, slip %.4f m/s" %
                               [variant, i, m[0], drift, speed, m[5]])
                    return false
            elif jumping:
                jumps += 1
                var height := body.get_height()
                rise = maxf(rise, height - before[3])
                # A non-pad impact can carry a floor impulse at landing.
                if m[1] > 0:
                    support = support or m[0] > 0
                    airborne = 0
                else:
                    if not support or m[0] != 0 or m[2] != 0:
                        return false
                    airborne += 1
                    longest = maxi(longest, airborne)
                    if airborne >= 3 and absf((height - 2 * previous + earlier) / (dt * dt) + 9.81) > 1e-5:
                        return false
                earlier = previous
                previous = height
            else:
                walks += 1
        if jumping:
            var final := body.get_history()
            if extension > 0:
                var offset := Vector3(final[1] - landing[1], final[2] - landing[2], final[3] - landing[3])
                if absf(offset.length() - body.get_hold_drift()) > 1e-7:
                    return false
            var travel := final[1] - before[1]
            var target := deg_to_rad(20.0) if (variant >= 36 and variant < 48) or variant >= 60 else 0.0
            var error := absf(start.angle_to(heading(body.get_positions())) - target)
            peak_error = maxf(peak_error, error)
            if body.get_measurements()[0] <= 0 or longest * dt < 0.08 or rise < 0.03 or absf(travel - body.get_travel()) > 0.1 or error > 0.15:
                push_error("Failed flight on %d. Air %.3f s, rise %.3f m, turn error %.2f rad" %
                           [variant, longest * dt, rise, error])
                return false
            min_air = minf(min_air, longest * dt)
            max_air = maxf(max_air, longest * dt)
        var completed := body.get_history()
        if body.advance(body.get_steps() + 1, Vector3.ZERO) or completed != body.get_history():
            return false
        if not body.restart() or before != body.get_history() or body.get_hold_drift() != 0:
            return false
        if variant in [14, 15] and not verify_dinosaur(body):
            push_error("Disturbed dinosaur failed on variant %d" % variant)
            return false
        if not verify_muscles(body, (variant % 12) >> 1):
            push_error("Muscle round trip failed on variant %d" % variant)
            return false
    print("AF_WALKS_OK variants=24 steps=%d" % walks)
    print("AF_FLIGHT_OK variants=48 steps=%d airborne_s=%.3f..%.3f max_turn_error_deg=%.3f" %
          [jumps, min_air, max_air, rad_to_deg(peak_error)])
    print("AF_LANDING_OK variants=24 steps=%d max_drift_mm=%.3f max_speed_mps=%.4f" %
          [holds, max_drift * 1000, max_speed])
    return true


# Test both directions, with and without a knee contraction, on the two
# unassisted dinosaur walks. This guards a previous mid-stride rejection.
func verify_dinosaur(body: AFBody) -> bool:
    var initial := body.get_profile()
    for excitation in [0.0, 0.3]:
        var edited := initial.duplicate()
        edited[7] = excitation
        for impulse in [-0.05, 0.0, 0.05]:
            if not body.set_profile(edited):
                return false
            var push := Vector3(0, 0, body.get_mass() * impulse)
            for step in range(1, body.get_steps() + 1):
                var kick := push if step == body.get_steps() >> 2 else Vector3.ZERO
                if not body.advance(step, kick):
                    return false
                var m := body.get_measurements()
                if m[2] != 0 or m[3] > 0.15:
                    return false
    return body.set_profile(initial)


func verify_muscles(body: AFBody, species: int) -> bool:
    var names := body.get_muscle_names()
    var initial := body.get_profile()
    if names.size() < 9 or initial.size() != names.size() * Profiles.STRIDE:
        return false
    var updated := initial.duplicate()
    updated[1] = 0.43
    updated[6] *= 0.9
    updated[7] = 0.35
    updated[8] = 0.0
    if not body.set_profile(updated):
        return false
    var saved := body.get_profile()
    # A balanced first pose can differ from the neutral reference used for
    # slack. Editing slack must preserve the measured length at tick zero.
    var length_at_start := body.muscle_sample(0)[0]
    var points := body.get_positions()
    var parents := body.get_parents()
    var origin := int(saved[0])
    var insertion := int(saved[2])
    var a := points[parents[origin]].lerp(points[origin], saved[1])
    var b := points[parents[insertion]].lerp(points[insertion], saved[3])
    if absf(length_at_start - a.distance_to(b)) > 0.000002:
        return false
    var shortened := saved.duplicate()
    shortened[8] *= 0.93
    if not body.set_profile(shortened) or body.muscle_sample(0)[0] != length_at_start or body.get_profile()[8] != shortened[8]:
        return false
    if not body.set_profile(saved):
        return false
    var text := Profiles.encode(species, names, saved)
    var imported := Profiles.decode(text, species)
    if imported.is_empty() or imported.names != names:
        return false
    var decoded: PackedFloat64Array = imported["values"]
    if decoded.to_byte_array() != saved.to_byte_array():
        return false
    var invalid_joint := saved.duplicate()
    invalid_joint[2] += 0.5
    if not Profiles.encode(species, names, invalid_joint).is_empty():
        return false
    if not Profiles.encode(species, names, saved.slice(1)).is_empty():
        return false
    if not Profiles.decode(text.trim_suffix("}") + ",}", species).is_empty():
        return false
    if not Profiles.decode('{"species":0,' + text.substr(1), species).is_empty():
        return false
    if not Profiles.decode(text.replace(names[0], "a\\u0000b"), species).is_empty():
        return false
    var literal := Profiles.decode(text.replace(names[0], "a\\\\u0000b"), species)
    if literal.is_empty() or literal.names[0] != "a\\u0000b":
        return false
    var legacy: Dictionary = JSON.parse_string(text)
    legacy.muscles[0].erase("onset")
    legacy.muscles[0].erase("release")
    var prior := Profiles.decode(JSON.stringify(legacy), species)
    if prior.is_empty() or prior["values"][12] != 0 or prior["values"][13] != 1:
        return false
    if not Profiles.decode(text, species + 1).is_empty():
        return false
    if not Profiles.decode(text.substr(0, 100), species).is_empty():
        return false
    if not body.advance(1, Vector3.ZERO) or not body.save_checkpoint():
        return false
    if not body.advance(2, Vector3.ZERO):
        return false
    var state := body.get_history()
    var reading := body.muscle_sample(0)
    if reading.size() != 6 or reading[2] <= 0.0 or reading[3] <= 0.0:
        return false
    for field in range(Profiles.STRIDE):
        var bad := saved.duplicate()
        bad[field] = NAN
        if body.set_profile(bad) or state != body.get_history() or body.get_profile() != saved:
            return false
    if not body.restore_checkpoint() or not body.advance(2, Vector3.ZERO):
        return false
    if body.get_history() != state or body.muscle_sample(0) != reading:
        return false
    var pulse := saved.duplicate()
    pulse[12] = 0.2
    pulse[13] = 0.4
    if not body.set_profile(pulse):
        return false
    for step in range(1, body.get_steps() + 1):
        if not body.advance(step, Vector3.ZERO):
            return false
        var active := body.muscle_sample(0)[3]
        var phase := float(step) / body.get_action_steps()
        if phase > 1.0 and active > 1e-4:
            return false
        if (phase < 0.19 and active > 1e-9) or (phase > 0.32 and phase < 0.4 and active < 0.2):
            return false
    if body.muscle_sample(0)[3] > 1e-4:
        return false
    if not body.set_profile(PackedFloat64Array()) or not body.get_profile().is_empty():
        return false
    var expanded := PackedFloat64Array()
    for slot in range(32):
        expanded.append_array(initial.slice(0, Profiles.STRIDE))
    if not body.set_profile(expanded) or body.get_profile() != expanded:
        return false
    expanded.append_array(initial.slice(0, Profiles.STRIDE))
    return not body.set_profile(expanded) and body.get_profile().size() == 32 * Profiles.STRIDE
