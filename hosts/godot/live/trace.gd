extends RefCounted

# One interval per row, including the hold. All columns are numeric and all
# headers are constants. Joint and motion IDs come from the bundled topology.
const Takes = preload("res://takes.gd")
const HEADER := "motion_id,joint_id,tick,time_s,loaded_pads,floor_N,guide_N,motor_J,guide_J,drive_J,push_J,saturated,release_at_end"
const CHANNELS := ["pos_x", "neg_x", "pos_y", "neg_y", "pos_z", "neg_z"]
const MAX_STEPS := 6000 * Takes.MAX_CYCLES
const MAX_BYTES := 16 * 1024 * 1024


static func generate(source: AFBody, joint: int, events: Dictionary, drop: bool) -> String:
    if not is_instance_valid(source):
        return ""
    var id := source.get_motion_id()
    var steps := source.get_steps()
    var condition := source.get_condition()
    if id < 0 or condition.size() != 4 or steps < 1 or steps > MAX_STEPS or events.size() > steps:
        return ""
    if drop and (id < 48 or id % 2 == 0):
        return ""
    for t in events:
        if not t is int or t < 1 or t > steps or not events[t] is Vector3 or not events[t].is_finite():
            return ""
    # Never seek the playhead or consume a checkpoint to compute the trace.
    var body := AFBody.new()
    var bytes := source.get_motion_bytes()
    if not source.matches_motion(bytes) or not body.load_motion(id, bytes, false, true, source.get_drive()[1]):
        return ""
    if id < 24 and steps != body.get_steps():
        var cycles := roundi(float(steps) / body.get_action_steps())
        if cycles > Takes.MAX_CYCLES or not body.set_walk_cycles(cycles):
            return ""
    if steps != body.get_steps() or joint < 1 or joint >= body.get_positions().size():
        return ""
    if not body.set_condition(int(condition[0]), int(condition[1]), condition[2], condition[3]):
        return ""
    if not body.set_profile(source.get_profile()):
        return ""

    var header := HEADER
    for axis in CHANNELS:
        header += ",%s_activation,%s_mean_N" % [axis, axis]
    var rows := PackedStringArray([header])
    var index := 12 * (joint - 1)
    var release_tick := (body.get_action_steps() >> 1) if drop else -1
    for tick in range(1, steps + 1):
        if not body.advance(tick, events.get(tick, Vector3.ZERO)):
            return ""
        var m := body.get_measurements()
        var d := body.get_drive()
        var routes := body.get_routes()
        if m.size() != 17 or d.size() != 8 or routes.size() != 2 * int(d[5]):
            return ""
        if m[2] != 0 or m[10] != 0 or m[11] != 0 or d[0] != 1 or d[7] != 0:
            return ""
        var row := PackedStringArray([str(id), str(joint), str(tick)])
        for value: float in [tick * body.get_dt(), m[0], m[1], m[2], m[10], m[11], d[6], m[13], d[4]]:
            if not is_finite(value):
                return ""
            row.append(String.num(value, 15))
        row.append("1" if tick == release_tick else "0")
        # The grip pulled during its last attached interval. From the next
        # interval onward leave the fields empty so missing differs from zero.
        for k in range(12):
            if index + k >= routes.size():
                if not drop or tick <= release_tick or index != routes.size():
                    return ""
                row.append("")
            else:
                var reading := routes[index + k]
                if not is_finite(reading):
                    return ""
                row.append(String.num(reading, 15))
        rows.append(",".join(row))
        if tick == release_tick and body.drop_prop().size() != 8:
            return ""
    if id >= 24 and not body.is_standing():
        return ""
    return "\n".join(rows) + "\n"


static func write(path: String, csv: String) -> bool:
    if not path.is_absolute_path() or path.get_extension().to_lower() != "csv" or csv.is_empty():
        return false
    var size := csv.to_utf8_buffer().size()
    if size > MAX_BYTES:
        return false
    var temp := path + "." + str(Time.get_ticks_usec()) + ".part"
    if FileAccess.file_exists(temp):
        return false
    var file := FileAccess.open(temp, FileAccess.WRITE)
    if not file:
        return false
    var ok := file.store_string(csv)
    file.flush()
    ok = ok and file.get_error() == OK and file.get_length() == size
    file.close()
    if ok and DirAccess.rename_absolute(temp, path) == OK:
        return true
    DirAccess.remove_absolute(temp)
    return false
