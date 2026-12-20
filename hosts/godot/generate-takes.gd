extends SceneTree

const Profiles = preload("res://profiles.gd")
const Takes = preload("res://takes.gd")
const RIGS := ["human", "dinosaur", "crocodile", "cheetah", "giraffe", "elephant"]


func _initialize() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 1 or not args[0].is_absolute_path():
        push_error("Supply the absolute output root after --")
        quit(1)
        return
    var folder := args[0].path_join("Takes")
    if DirAccess.make_dir_recursive_absolute(folder) != OK:
        quit(1)
        return
    for i in range(RIGS.size()):
        var rig: String = RIGS[i]
        var id := 61 + 2 * i
        var body := AFBody.new()
        var profile := Profiles.read(args[0].path_join("Profiles/%s.af.json" % rig), i)
        if profile.is_empty() or not body.load_motion(id, FileAccess.get_file_as_bytes("res://%d.afmotion" % id), false, true):
            quit(1)
            return
        if not body.set_profile(profile["values"]):
            quit(1)
            return
        var apex := body.get_action_steps() >> 1
        var events := {}
        events[apex] = Vector3(0, 0, 0.01 * body.get_mass())
        var text := Takes.encode(id, 0, body, profile.names, events, true)
        if not Takes.write(folder.path_join(rig + ".aftake.json"), text):
            push_error("Could not save %s" % rig)
            quit(1)
            return
    print("AF_EXAMPLES_OK takes=%d" % RIGS.size())
    quit(0)
