extends SceneTree

# Keep the notices in the Windows package in sync with the exporting engine.
func _initialize() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 2:
        printerr("Expected the godot-cpp license path and output file.")
        quit(1)
        return
    var cpp := FileAccess.get_file_as_string(args[0])
    var file := FileAccess.open(args[1], FileAccess.WRITE)
    if cpp.is_empty() or not file:
        quit(1)
        return
    file.store_line("Godot Engine " + str(Engine.get_version_info().string))
    file.store_line(Engine.get_license_text())
    file.store_line("\ngodot-cpp\n" + cpp)
    file.store_line("\nThird-party components\n")
    for entry in Engine.get_copyright_info():
        file.store_line(entry.name)
        for part in entry.parts:
            file.store_line("  " + str(part.license))
            for owner in part.copyright:
                file.store_line("  " + owner)
    var licenses := Engine.get_license_info()
    for key in licenses:
        file.store_line("\n" + key + "\n" + licenses[key])
    file.flush()
    var ok := file.get_error() == OK
    file.close()
    quit(0 if ok else 1)
