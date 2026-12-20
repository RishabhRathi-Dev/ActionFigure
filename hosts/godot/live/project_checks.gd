extends RefCounted

const Projects = preload("res://projects.gd")
const Profiles = preload("res://profiles.gd")


static func verify(studio) -> bool:
    var cases := 0
    for id in range(72):
        var assisted := id < 12 or (id >= 24 and id < 48)
        for muscle_only in [false, true]:
            if assisted and muscle_only:
                continue
            if not _trial(studio, id, assisted, muscle_only):
                push_error("Project round trip failed on motion %d, muscles=%s" % [id, muscle_only])
                return false
            cases += 1
    if not _files(studio) or not _rejections(studio):
        return false
    studio.profiles.clear()
    studio.project_travel.clear()
    studio.movement = studio.Movement.WALK
    studio.show_monitor(false)
    studio.capacity = 1.0
    if not studio.select_rig(1, {}, studio.Drive.MUSCLES):
        return false
    print("AF_PROJECTS_OK variants=%d cycles=5" % cases)
    return cases == 108


static func _trial(s, id: int, assisted: bool, muscles: bool) -> bool:
    var variant := id % 12
    var loaded := variant % 2 == 1
    var drive: int = s.Drive.GUIDED if assisted else (s.Drive.MUSCLES if muscles else s.Drive.MOTORS)
    var movement: int = s.Movement.WALK if id < 24 else (s.Movement.JUMP if id % 24 < 12 else s.Movement.LEAP)
    s.profiles.clear()
    s.movement = movement
    if not s.select_rig(variant, {}, drive) or s.test.get_motion_id() != id:
        return false
    s.load_anatomy()
    var titles: PackedStringArray = s.names
    if titles.size() < 13:
        return false
    var count := 5 if muscles and id < 24 else 1
    var point: int = s.test.get_positions().size() - 1 if loaded else 5
    if muscles:
        if count == 5:
            s.change_cycles(4)
        s.change_capacity(1.125)
        s.apply_condition(point, 3, 0.9375, 1.875)
    var input: PackedFloat64Array = s.values
    var text := Projects.encode(s.test, s.names, s.impulses, s.drop_at_apex, loaded)
    if text.is_empty() or not s.replay(s.test.get_steps()):
        return false
    var positions: PackedVector3Array = s.test.get_positions()
    var target: PackedFloat64Array = s.baseline.get_history()
    # Open over an unrelated body to exercise automatic rig and prop changes.
    if not s.select_rig((variant + 3) % 12) or not s.import_project(Projects.decode(text)):
        return false
    if s.test.get_motion_id() != id or s.current != 0 or s.playing or s.drive != drive:
        return false
    if s.movement != movement or s.variant != variant or s.cycles != count or s.names != titles:
        return false
    if s.motion_menu.selected != movement or s.drive_menu.selected != drive or s.project_travel[variant >> 1] != loaded:
        return false
    if not Projects._matches(input, s.values) or not s.impulses.is_empty() or s.drop_at_apex:
        return false
    if muscles and (s.capacity != 1.125 or s.test.get_condition() != PackedFloat64Array([point, 3, 0.9375, 1.875])):
        return false
    if not s.replay(s.test.get_steps()) or s.baseline.get_history() != target:
        return false
    var after: PackedVector3Array = s.test.get_positions()
    if after.size() != positions.size():
        return false
    for i in range(after.size()):
        if after[i].distance_to(positions[i]) > 0.000002:
            return false
    return true


static func _files(s) -> bool:
    var path := "user://cross-editor-%d-%d.af.json" % [OS.get_process_id(), Time.get_ticks_usec()]
    if FileAccess.file_exists(path):
        return false
    if not s.project_menu.get_popup().is_item_checked(s.ProjectItem.TRAVEL):
        return false
    s.project_action(s.ProjectItem.TRAVEL)
    s.document = s.Document.PROJECT
    s.dialog.file_mode = FileDialog.FILE_MODE_SAVE_FILE
    s.file_chosen(path)
    var saved := Profiles.read_text(path, Projects.MAX_BYTES)
    s.toggle_drop()
    var retained: bool = s.drop_at_apex and not s.save_project(path) and Profiles.read_text(path, Projects.MAX_BYTES) == saved
    s.document = s.Document.PROJECT
    s.dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
    s.file_chosen(path)
    var removed := DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
    if removed != OK or saved.is_empty() or not retained or s.drop_at_apex or s.current != 0:
        return false
    return not s.project_travel[s.variant >> 1] and not s.project_menu.get_popup().is_item_checked(s.ProjectItem.TRAVEL)


static func _rejections(s) -> bool:
    var project: Dictionary = JSON.parse_string(Projects.encode(s.test, s.names, {}, false))
    var original: AFBody = s.test
    s.push(1)
    if s.impulses.size() != 1 or not Projects.encode(s.test, s.names, s.impulses, false).is_empty():
        return false
    var history: PackedFloat64Array = s.test.get_history()
    var invalid := []
    for update in [{"review": {}}, {"keys": [{"joint": 2}]}, {"speed": 1.5}, {"acting": 0},
                   {"stride": 0.75}, {"lift": 1.2}, {"action": 0}, {"release": true}, {"muscles": null}]:
        var bad := project.duplicate(true)
        bad.merge(update, true)
        invalid.append(JSON.stringify(bad))
    for update in [{"kick": 0.1}, {"strength": 0.9}, {"friction": 1}, {"load": 2}, {"gravity": 0},
                   {"cycles": 2}, {"assisted": true}, {"capacity": 3}, {"movement": 1.5}, {"condition": null},
                   {"condition": {"point": 79, "channel": 0, "responseMs": 2, "scale": 1}}]:
        var bad := project.duplicate(true)
        bad.physics.merge(update, true)
        invalid.append(JSON.stringify(bad))
    project.muscles[0].origin.joint = 79
    invalid.append(JSON.stringify(project))
    var empty := Profiles.document(0, PackedStringArray(), PackedFloat64Array())
    var text := JSON.stringify(empty)
    invalid.append('{"speed":2,' + text.substr(1))
    invalid.append('{"s\\u0070eed":2,' + text.substr(1))
    invalid.append(text.substr(0, text.length() - 1) + ",}")
    invalid.append(" ".repeat(Projects.MAX_BYTES) + text)
    for data in invalid:
        if s.import_project(Projects.decode(data)) or s.test != original or s.test.get_history() != history:
            return false
        if s.impulses.size() != 1 or s.current != 1 or s.project_travel[s.variant >> 1]:
            return false
    # Both missing and explicitly empty muscle arrays mean no authored pulls.
    for i in range(2):
        if not s.import_project(Projects.decode(JSON.stringify(empty))) or not s.names.is_empty():
            return false
        if s.drive != s.Drive.GUIDED or s.test.get_motion_id() != 0:
            return false
        empty.erase("muscles")
    return true
