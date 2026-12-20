extends RefCounted

const HelpPanel = preload("res://help_panel.gd")


static func send_key(s, code: Key, ctrl := false, shift := false) -> void:
    for down in [true, false]:
        var event := InputEventKey.new()
        event.pressed = down
        event.keycode = code
        event.ctrl_pressed = ctrl
        event.shift_pressed = shift
        s.get_viewport().push_input(event, true)


static func click(button: Button) -> void:
    for down in [true, false]:
        var event := InputEventMouseButton.new()
        event.position = button.get_global_rect().get_center()
        event.button_index = MOUSE_BUTTON_LEFT
        event.pressed = down
        button.get_viewport().push_input(event, true)


static func verify(s, folder: String) -> bool:
    var guide: HelpPanel = s.guide
    var before: PackedFloat64Array = s.test.get_history()
    var tick: int = s.current
    s.playing = true
    send_key(s, KEY_F1)
    if not guide.visible or guide.topic != HelpPanel.Topic.START or not guide.previous.disabled:
        return false
    # Exercise real playback while the guide is open, even under --exercise-ui.
    var exercise: bool = s.exercise
    s.exercise = false
    s._physics_process(2 * s.seconds_per_tick)
    s.exercise = exercise
    for code in [KEY_SPACE, KEY_P, KEY_K, KEY_6]:
        send_key(s, code)
    send_key(s, KEY_O, true, true)
    send_key(s, KEY_S, true)
    click(s.rig_cards[1]) # The overlay must intercept clicks outside the card.
    if not guide.visible or s.dialog.visible or s.walk_editor.visible or s.variant != 1:
        return false
    for i in range(guide.topics.size()):
        if guide.topic != i or guide.title.text.is_empty() or guide.article.get_parsed_text().is_empty():
            return false
        send_key(s, KEY_DOWN)
    if not guide.next.disabled:
        return false
    click(guide.topics[HelpPanel.Topic.HOSTS])
    for label in ["Walk cycle", "Full video", "Mark apex here", "Export GLB", ".afmotion.json"]:
        if not guide.article.get_parsed_text().contains(label):
            return false
    click(guide.topics[HelpPanel.Topic.KICKS])
    if guide.topic != HelpPanel.Topic.KICKS or not guide.article.get_parsed_text().contains("slow-crocodile-fish.af.json"):
        return false
    send_key(s, KEY_ESCAPE)
    if guide.visible or not s.playing or s.current != tick or s.test.get_history() != before:
        return false

    s.playing = false
    s.toggle_walk_editor()
    s.walk_editor.show_timing(true)
    s.walk_editor.change_kick(0.1)
    click(s.help_button)
    if not guide.visible or guide.topic != HelpPanel.Topic.WALK:
        return false
    send_key(s, KEY_ENTER)
    send_key(s, KEY_DELETE)
    send_key(s, KEY_ESCAPE)
    if guide.visible or s.playing or not s.walk_editor.changed or s.walk_editor.draft_kick != 0.1:
        return false
    s.walk_editor.show_timing(false)
    s.toggle_walk_editor()
    s.show_monitor(true)
    send_key(s, KEY_F1)
    if not guide.visible or guide.topic != HelpPanel.Topic.DRIVE:
        return false
    click(guide.dismiss)
    s.show_monitor(false)
    if guide.visible or s.test.get_history() != before:
        return false

    if not folder.is_empty():
        if not s.open_bake(folder.path_join("Walks/human.glb")):
            return false
        var view = s.baked_view
        click(view.help_button)
        if not guide.visible or guide.topic != HelpPanel.Topic.BAKED or view.is_processing():
            return false
        for label in ["Open baked GLB", "fixtures/video/Jump.glb", "24 hours", "Replay"]:
            if not guide.article.get_parsed_text().contains(label):
                return false
        send_key(s, KEY_SPACE)
        send_key(s, KEY_END)
        send_key(s, KEY_ESCAPE)
        if guide.visible or not view.is_processing() or not view.playing or view.position_s != 0.0:
            return false
        view.seek(0.1)
        send_key(s, KEY_F1)
        if not guide.visible:
            return false
        send_key(s, KEY_F1)
        if guide.visible or view.playing or view.position_s != 0.1:
            return false
        view.close()
    print("AF_HELP_OK topics=%d" % guide.topics.size())
    return true
