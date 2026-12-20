extends RefCounted

# Godot 4.4's imported 3D rotation playback can lose small rotations near
# a singular Euler orientation. Use the Node3D quaternion property directly.
# Keep the imported clip intact, with the same keys and times in the copy.
# This adapter targets plain Node3D hierarchies, not Skeleton3D bone paths.
static func for_nodes(source: Animation) -> Animation:
    if not source:
        return null
    var result := source.duplicate() as Animation
    if not result:
        return null
    var converted := 0
    for track in range(source.get_track_count() - 1, -1, -1):
        if source.track_get_type(track) != Animation.TYPE_ROTATION_3D:
            continue
        var original := source.track_get_path(track)
        if original.get_subname_count() or source.track_get_key_count(track) == 0:
            return null
        var path := NodePath(str(original) + ":quaternion")
        if result.find_track(path, Animation.TYPE_VALUE) != -1:
            return null
        var dst := result.add_track(Animation.TYPE_VALUE)
        result.track_set_path(dst, path)
        result.track_set_enabled(dst, source.track_is_enabled(track))
        result.track_set_interpolation_type(dst, source.track_get_interpolation_type(track))
        result.track_set_interpolation_loop_wrap(dst, source.track_get_interpolation_loop_wrap(track))
        for key in range(source.track_get_key_count(track)):
            var rotation: Quaternion = source.track_get_key_value(track, key)
            if not rotation.is_finite() or not rotation.is_normalized():
                return null
            var time := source.track_get_key_time(track, key)
            result.track_insert_key(dst, time, rotation, source.track_get_key_transition(track, key))
        if result.track_get_key_count(dst) != source.track_get_key_count(track):
            return null
        result.remove_track(track)
        converted += 1
    return result if converted > 0 else null
