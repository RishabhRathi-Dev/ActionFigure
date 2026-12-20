extends RefCounted

const ExactJson = preload("res://exact_json.gd")
const Projects = preload("res://projects.gd")
const Profiles = preload("res://profiles.gd")
const Takes = preload("res://takes.gd")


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
    if not _profile_precision():
        push_error("Muscle profile precision")
        return false
    if not _recipe_precision() or not _custom_codecs() or not _kick_codecs():
        push_error("Custom walk codecs")
        return false
    if not _air_codecs():
        push_error("Custom jump and leap codecs")
        return false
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


static func _profile_precision() -> bool:
    var text := Profiles.read_text("res://crocodile-fish.af.json", Projects.MAX_BYTES)
    var project := Projects.decode(text)
    if project.has("error"):
        return false
    var saved := Profiles.encode(2, project.names, project["values"], true)
    for document in [text, saved, '{"take":' + text + ',"note":"0.1"}']:
        var profile := Profiles.decode(document, 2)
        if profile.is_empty() or profile.names != project.names:
            return false
        if profile["values"].to_byte_array() != project["values"].to_byte_array():
            return false
    return true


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
    var preset := Profiles.decode(text, variant >> 1)
    if preset.is_empty() or preset.names != titles or preset["values"].to_byte_array() != input.to_byte_array():
        return false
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


# Reference decimals and little-endian binary64 bytes from JavaScript.
# Rounding the elephant's first speed down by one ULP changes 360 ticks
# to 480 and moves every time-based impulse to a different instant.
static func _recipe_precision() -> bool:
    var source := ('{"version":1,"species":5,"acting":true,"travel":true,"speed":%s,'
            + '"stride":1,"action":1,"lift":1,"keys":[{"joint":24,"step":119,'
            + '"degrees":[0.03,-0.06,1.23456789012345e-12]}]}')
    var cases := [["1.4133333333333333", "9d36d069039df63f", 360],
                  ["0.9375412345123456", "45399c795600ee3f", 600]]
    for sample in cases:
        var data := Projects.decode(source % sample[0])
        if data.has("error"):
            return false
        var recipe: PackedFloat64Array = data.recipe
        if recipe.slice(0, 1).to_byte_array().hex_encode() != sample[1]:
            return false
        if recipe.slice(10).to_byte_array().hex_encode() != "b81e85eb51b89e3fb81e85eb51b8aebf535692deffb7753d":
            return false
        var body := AFBody.new()
        var bytes := AFWalkCompiler.new().compile_walk(data.id, recipe, 0)
        if not body.load_motion(data.id, bytes, true) or body.get_action_steps() != sample[2]:
            return false
        if not body.set_profile(data["values"]):
            return false
        var saved := Projects.decode(Projects.encode(body, data.names, {}, false))
        if saved.has("error") or saved.recipe.to_byte_array() != recipe.to_byte_array():
            return false
    for invalid in ["01", "1.", ".5", "+1", "1e", "1e999", "NaN", '"1.2"']:
        if not Projects.decode(source % invalid).has("error"):
            return false
    return true


static func _custom_codecs() -> bool:
    var project := Profiles.document(0, PackedStringArray(), PackedFloat64Array(), true)
    project.speed = 0.95
    project.keys = [{"joint": 22, "step": 119, "degrees": [0, 0.5, 0]}]
    var controls := {"movement": 0, "friction": 0.9, "load": 1.05, "strength": 1,
                     "gravity": 9.75, "assisted": false, "kick": 0}
    project.physics = controls
    var key: Dictionary = project.keys[0]
    for bad in [{"joint": 80}, {"joint": -1}, {"joint": 0.5}, {"step": 120}, {"step": -1},
                {"step": true}, {"degrees": [0, 0]}, {"degrees": [false, 0, 0]},
                {"degrees": [0, 180.01, 0]}, {"extra": 1}]:
        var changed := project.duplicate(true)
        changed.keys[0].merge(bad, true)
        if not Projects.decode(JSON.stringify(changed)).has("error"):
            return false
    for bad in [{"keys": [key, key]}, {"speed": 0.24}, {"speed": 2.01}, {"stride": 1.21},
                {"lift": 1.51}, {"action": -0.01}, {"speed": true}]:
        var changed := project.duplicate(true)
        changed.merge(bad, true)
        if not Projects.decode(JSON.stringify(changed)).has("error"):
            return false
    for bad in [{"movement": 1}, {"movement": 2}, {"load": 5.01}, {"gravity": 31},
                {"friction": true}, {"strength": -0.01}]:
        var changed := project.duplicate(true)
        changed.physics.merge(bad, true)
        if not Projects.decode(JSON.stringify(changed)).has("error"):
            return false
    var expected := PackedFloat64Array([0.95, 1, 1, 1, 9.75, 0.9, 1.05, 1, 22, 119, 0, 0.5, 0])
    var compiler := AFWalkCompiler.new()
    for mode in range(3):
        var muscles := mode == 2
        var id := 1 if mode == 0 else 13
        controls.assisted = mode == 0
        controls.muscleOnly = muscles
        var parsed := Projects.decode(JSON.stringify(project, "", true, true))
        if parsed.has("error") or parsed.id != id or parsed.get("recipe") != expected:
            return false
        var body := AFBody.new()
        var refinement := 1 if muscles else 0
        var bytes := compiler.compile_walk(id, expected, refinement)
        var capacity := 1.125 if muscles else 1.0
        if not body.load_motion(id, bytes, controls.assisted, muscles, capacity) or not body.set_profile(parsed["values"]):
            return false
        if muscles and (not body.set_walk_cycles(2) or not body.set_condition(5, 3, 0.875, 1.75)):
            return false
        var names := PackedStringArray()
        var round_trip := Projects.decode(Projects.encode(body, names, {}, false, false))
        if round_trip.has("error") or round_trip.travel or round_trip.recipe != expected:
            return false
        var events := {1: Vector3(0, 0, 0.125)}
        var text := Takes.encode(id, 1, body, names, events, false)
        var saved := Takes.decode(text)
        if saved.is_empty() or saved.recipe != expected or saved.refinement != refinement:
            return false
        if saved.id != id or saved.tick != 1 or saved.impulses != events or saved.muscle_only != muscles:
            return false
        if saved.cycles != round_trip.cycles or saved.capacity != capacity or saved.condition != round_trip.condition:
            return false
        var original: Dictionary = JSON.parse_string(text)
        if original.version != Takes.RECIPE_VERSION:
            return false
        for patch in [{"refinement": 0.5}, {"refinement": 5}, {"refinement": 1 - refinement},
                      {"recipe_f64le": original.recipe_f64le + "00"}, {"recipe_f64le": "a".repeat(1289 * 16)},
                      {"recipe_f64le": "000000000000f87f" + original.recipe_f64le.substr(16)},
                      {"recipe_f64le": "000000000000f03f" + original.recipe_f64le.substr(16)},
                      {"motion_sha256": "0".repeat(64)}, {"version": 4}, {"walk_cycles": 6}]:
            var bad := original.duplicate(true)
            bad.merge(patch, true)
            if not Takes.decode(JSON.stringify(bad, "", true, true)).is_empty():
                return false
        if not Takes.decode('{"recipe_f64le":"",' + text.substr(1)).is_empty():
            return false
    return true


# A kick alone selects the portable clock. Store it separately from a
# simultaneous live impulse so resizing a walk can reschedule the kick.
static func _kick_codecs() -> bool:
    var source := ('{"version":1,"species":0,"acting":true,"travel":true,"speed":1,'
            + '"stride":1,"action":1,"lift":1,"keys":[],"physics":{"movement":%d,'
            + '"friction":0.8,"strength":1,"load":1,"assisted":true,"kick":%s}}')
    var plain := Projects.decode(source % [0, "0"])
    if plain.has("error") or plain.has("recipe") or plain.get("kick", 0.0) != 0:
        return false
    for invalid in ["0.30000000000000004", "-0.30000000000000004", "true", "null", '"0.1"']:
        if not Projects.decode(source % [0, invalid]).has("error"):
            return false
    var expected := PackedFloat64Array(Projects.DEFAULT_WALK)
    for movement in [1, 2]:
        var air := Projects.decode(source % [movement, "0.01"])
        if air.get("recipe") != expected or air.get("kick") != 0.01:
            return false
    var bytes := AFWalkCompiler.new().compile_walk(plain.id, expected, 0)
    var body := AFBody.new()
    if not body.load_motion(plain.id, bytes, true) or not body.set_profile(plain["values"]):
        return false
    var tick := body.get_steps() >> 2
    var events := {tick: Vector3(0, 0, -0.25)}
    var take := {}
    for sample in [["0.3", "333333333333d33f"], ["-0.3", "333333333333d3bf"],
                   ["0.0123456789012345", "bf9105f9b048893f"]]:
        var parsed := Projects.decode(source % [0, sample[0]])
        if parsed.get("recipe") != expected or not body.set_walk_kick(parsed.kick):
            return false
        var result := Projects.decode(Projects.encode(body, plain.names, {}, false))
        if result.get("recipe") != expected or result.get("kick") != parsed.kick:
            return false
        var text := Takes.encode(plain.id, tick, body, plain.names, events, false)
        var saved := Takes.decode(text)
        if saved.get("kick") != parsed.kick or saved.impulses != events or saved.recipe != expected:
            return false
        take = JSON.parse_string(text)
        if take.version != Takes.KICK_VERSION or take.kick_f64le != sample[1]:
            return false
    for version in [Takes.RECIPE_VERSION, Takes.AIR_VERSION]:
        take.version = version
        if not Takes.decode(JSON.stringify(take, "", true, true)).is_empty():
            return false
    take.version = Takes.KICK_VERSION
    for bad in [null, 0.05, "", "0".repeat(15), "z".repeat(16), "0".repeat(16),
                "343333333333d33f", "343333333333d3bf", "000000000000f87f", "000000000000f07f"]:
        take.kick_f64le = bad
        if not Takes.decode(JSON.stringify(take, "", true, true)).is_empty():
            return false
    take.erase("kick_f64le")
    return Takes.decode(JSON.stringify(take, "", true, true)).is_empty()


# A V7 flight uses the action clock for the kick and may include a
# recorded release. The landing hold is not a second action or cycle.
static func _air_codecs() -> bool:
    var compiler := AFWalkCompiler.new()
    var names := PackedStringArray()
    var project := Profiles.document(0, names, PackedFloat64Array(), true)
    project.stride = 0.975
    project.lift = 1.0123456789012345
    project.action = 0.9375
    var expected := PackedFloat64Array([1, project.stride, project.lift, project.action, 9.81, 0.9, 1.25, 1.125])
    for movement in [1, 2]:
        for mode in range(3):
            var muscles := mode == 2
            var guide := mode == 0
            var id: int = 1 + 12 * (Projects.ASSISTED_GROUPS if guide else Projects.UNASSISTED_GROUPS)[movement]
            var refinement := 1 if muscles else 0
            var kick := -0.0123456789012345 if muscles else 0.0
            project.physics = {"movement": movement, "assisted": guide, "muscleOnly": muscles,
                               "friction": 0.9, "load": 1.25, "strength": 1.125, "kick": kick}
            var data := Projects.decode(ExactJson.format_document(project, compiler))
            if data.get("id") != id or data.get("recipe") != expected or data.get("kick", 0.0) != kick:
                return false
            var body := AFBody.new()
            if not body.load_motion(id, compiler.compile_air(id, expected, refinement), guide, muscles):
                return false
            if not body.set_profile(data["values"]) or not body.set_project_kick(kick):
                return false
            var exported := Projects.decode(Projects.encode(body, names, {}, false))
            if exported != data or not body.get_walk_recipe().is_empty():
                return false
            var tick := body.get_action_steps() / 4
            var events := {tick: Vector3(0, 0, 0.25)}
            var text := Takes.encode(id, tick, body, names, events, not guide)
            var restored := Takes.decode(text)
            if restored.get("id") != id or restored.get("recipe") != expected or restored.get("kick", 0.0) != kick:
                return false
            if restored.refinement != refinement or restored.tick != tick or restored.impulses != events:
                return false
            if restored.cycles != 1 or restored.muscle_only != muscles or restored.drop_at_apex == guide:
                return false
            var take: Dictionary = JSON.parse_string(text)
            if take.version != Takes.AIR_VERSION:
                return false
            for patch in [{"version": Takes.KICK_VERSION}, {"walk_cycles": 2}, {"refinement": 1 - refinement},
                          {"recipe_f64le": take.recipe_f64le + "0".repeat(80)}, {"kick_f64le": "000000000000f87f"}]:
                var broken := take.duplicate(true)
                broken.merge(patch, true)
                if not Takes.decode(JSON.stringify(broken, "", true, true)).is_empty():
                    return false
            take.erase("kick_f64le")
            if not Takes.decode(JSON.stringify(take, "", true, true)).is_empty():
                return false
            take.version = Takes.RECIPE_VERSION
            if not Takes.decode(JSON.stringify(take, "", true, true)).is_empty():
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
    for update in [{"review": {}}, {"keys": [{"joint": 2, "step": 40, "degrees": [0, 0, 1]}]},
                   {"speed": 1.5}, {"acting": 0}, {"stride": 0.49}, {"lift": 1.51},
                   {"action": -0.01}, {"release": true}, {"muscles": null}]:
        var bad := project.duplicate(true)
        bad.merge(update, true)
        invalid.append(JSON.stringify(bad))
    for update in [{"kick": 0.31}, {"strength": -0.1}, {"friction": 2.01}, {"load": 5.01}, {"gravity": 0},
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
