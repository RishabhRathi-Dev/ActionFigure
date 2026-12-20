extends RefCounted

const Profiles = preload("res://profiles.gd")

# Direct the same native stepper used by the live comparison and editor.
func verify() -> bool:
    var body := AFBody.new()
    var total := 0
    for variant in range(24):
        var assisted := variant < 12
        var bytes := FileAccess.get_file_as_bytes("res://%d.afwalk" % variant)
        if not body.load_walk(variant, bytes, assisted):
            return false
        var before := body.get_history()
        if body.load_walk(variant ^ 1, bytes, assisted) or body.load_walk(variant, bytes.slice(1), assisted):
            return false
        bytes.encode_double(16, NAN)
        if body.load_walk(variant, bytes, assisted) or body.get_history() != before:
            return false
        var count := body.get_labels().size() + variant % 2
        if body.get_parents().size() != count or body.get_radii().size() != body.get_labels().size():
            return false
        for i in range(1, body.get_steps() + 1):
            if not body.advance(i, Vector3.ZERO):
                push_error("Variant %d rejected step %d" % [variant, i])
                return false
            var metrics := body.get_measurements()
            if not assisted and metrics[2] != 0:
                return false
            if absf(metrics[6]) > 1e-7 or absf(metrics[7]) > 1e-8:
                return false
            var positions := body.get_positions()
            if positions.size() != count:
                return false
            for point in positions:
                if not point.is_finite() or point.y < -1e-6:
                    return false
            total += 1
        if not body.restart() or before != body.get_history():
            return false
        if not verify_muscles(body, (variant % 12) >> 1):
            push_error("Muscle round trip failed on variant %d" % variant)
            return false
    print("AF_WALKS_OK variants=24 steps=%d" % total)
    return true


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
    var shortened := saved.duplicate()
    shortened[8] *= 0.93
    if not body.set_profile(shortened) or body.muscle_sample(0)[0] != saved[8]:
        return false
    if not body.set_profile(saved):
        return false
    var text := Profiles.encode(species, names, saved)
    var imported := Profiles.decode(text, species)
    if imported.is_empty() or imported.names != names:
        return false
    var decoded: PackedFloat64Array = imported["values"]
    if decoded.size() != saved.size():
        return false
    for i in range(saved.size()):
        if absf(decoded[i] - saved[i]) > 1e-12 * maxf(1.0, absf(saved[i])):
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
    if not body.set_profile(PackedFloat64Array()) or not body.get_profile().is_empty():
        return false
    var expanded := PackedFloat64Array()
    for slot in range(32):
        expanded.append_array(initial.slice(0, Profiles.STRIDE))
    if not body.set_profile(expanded) or body.get_profile() != expanded:
        return false
    expanded.append_array(initial.slice(0, Profiles.STRIDE))
    return not body.set_profile(expanded) and body.get_profile().size() == 32 * Profiles.STRIDE
