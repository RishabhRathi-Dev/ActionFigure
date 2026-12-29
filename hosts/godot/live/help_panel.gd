extends "res://kit.gd"

# Both the live workspace and the baked viewer use this local guide.
# Content is trusted, built-in text. No project data goes through BBCode.
signal closed

enum Topic { START, HOSTS, WALK, FLIGHT, MUSCLES, DRIVE, KICKS, FILES, BAKED, KEYS }
const PAGES := [
    ["First steps", "Compare your first walk", [
        ["Choose a character", "Start with the human and sword. Press [b]1–6[/b] or choose a rig on the left. The button below the rigs names its prop. Press [b]P[/b] to try the same motion with or without it."],
        ["Look around", "Drag the scene to orbit. Scroll to zoom and press [b]F[/b] to fit. Use [b]Space[/b] to pause, drag the timeline to scrub and tap [b]←[/b] or [b]→[/b] to inspect a single step."],
        ["Make one change", "Select [b]Walk[/b] and [b]Muscles only[/b]. Enable [b]Compare[/b], then lower [b]Tension scale[/b] slightly. The edited rig has less force available. The reference keeps its original strength."],
        ["Watch the result", "Press [b]Space[/b] to resume. Compare the feet and the prop. Return the scale to 100% to restore strength. For a longer run, choose up to five walk cycles."],
    ]],
    ["Choose an editor", "Where to work", [
        ["Live physics in Godot", "Play a rig here, push it during playback or drop a prop. Use [b]Save take[/b] for a replay with those events. Open a baked GLB instead to review finished animation."],
        ["Turn video into a live walk", "Open [b]ActionFigure.html[/b] in Chrome or Edge. Choose [b]Video to rig → Walk cycle[/b]. Trim one stride, then choose [b]Editable walk keys → Track movement → Test physics → Apply & play[/b]. Save the [b].af.json[/b] and use [b]Project → Open project[/b] here."],
        ["Record jumps and landings", "In Studio choose [b]Video to rig → Full video · play once[/b]. Track movement, check each jump and use [b]Mark apex here[/b] at a missed high point. For any rig or tracking method choose [b]Play video motion → Export motion GLB[/b] on any rig. For stationary targets use [b]In-place physics test[/b] and [b]Export GLB[/b]. See [b]Baked playback[/b] to watch it here."],
        ["Run the recording again", "Use [b]Save video motion[/b] for travelling motion in Studio. Use [b]Save in-place test[/b] for fixed supports. Open the [b].afmotion.json[/b] in Studio or press [b]Ctrl+O[/b] in Windows Lab. Seek to a jump mark and step through the landing to compare the target with the physical result."],
        ["Bake an Action in Blender", "In the ActionFigure add-on, select [b]actionfigure-physics.exe[/b] from Tools, then choose [b]Open Project[/b]. Bake a separate Action to continue editing in Blender."],
    ]],
    ["Walk keys & timing", "Change a walk", [
        ["Pick a moment", "Choose [b]Walk[/b], press [b]K[/b] and open [b]Pose keys[/b]. Choose a joint and a stride step from 0 to 119. Keys repeat on every stride."],
        ["Try a small rotation", "Adjust one axis by a few degrees. The pose is a preview. Choose [b]Add key[/b] or [b]Update key[/b] to run the solver. Select a saved key to use [b]Delete key[/b]."],
        ["Retime the action", "Open [b]Timing & physics[/b] and try [b]Speed[/b] at 0.8×. Adjust stride, foot lift or prop action, then choose [b]Apply settings[/b]. Choose [b]Done[/b] to return."],
        ["Keep your work", "Apply each draft before switching controls, seeking or playing. If the solver rejects a change, try a smaller angle or [b]Revert[/b] to the last accepted values."],
    ]],
    ["Jumps & releases", "Jump, turn or release a prop", [
        ["Set up the flight", "Choose [b]Jump[/b] for a standing jump or [b]Turning leap[/b] to travel forward. Press [b]K[/b] to adjust [b]Apex height[/b] and request a leap [b]Distance[/b]. Low turns can shorten the distance and take longer to launch and settle. Raise the apex to reach farther."],
        ["Check the landing", "Choose [b]Apply settings[/b], then [b]Done[/b]. Play the motion. In unassisted modes the solver keeps running after touchdown so you can inspect how the body settles."],
        ["Release the load", "Use [b]Muscles only[/b] or [b]Motors[/b]. With a prop equipped, enable [b]Drop at apex[/b] and [b]Compare[/b]. The reference keeps the prop. A gold sphere follows the released mass."],
        ["Replay it later", "Choose [b]Save take[/b] to keep the release. To export a portable project or bake a GLB, turn off [b]Drop at apex[/b] and clear manual impulses first."],
    ]],
    ["Custom muscles", "Make a timed muscle pull", [
        ["Start with a route", "Choose [b]Custom muscles[/b]. Select a muscle or use [b]+[/b] to copy one. [b]Load anatomy[/b] replaces the route list with fitted examples. Save your profile first."],
        ["Place the attachments", "Enable [b]Show route[/b]. Choose [b]Origin[/b] and [b]Insertion[/b] on the skeleton. Move each slider along its segment. A [b]Guide[/b] adds a bend to the path."],
        ["Choose when it pulls", "Raise [b]Excitation[/b] a little. In [b]Parameters[/b], set [b]Onset[/b] to 0.18 and [b]Release[/b] to 0.55 to excite the muscle from 18% to 55% of each stride or jump. The timeline marks this window."],
        ["Tune the result", "Watch tension under [b]Live response[/b]. [b]Capacity[/b] sets force in newtons. [b]Estimate[/b] uses muscle dimensions as a starting point. Choose [b]Save profile[/b] to reuse these routes."],
    ]],
    ["Drive monitor", "Find a weak joint", [
        ["Choose the drive", "[b]Muscles only[/b] uses opposing pulls. [b]Motors[/b] drives the joints directly. [b]Motors + guide[/b] also assists balance during support."],
        ["Inspect a joint", "Choose [b]Muscles only[/b] and [b]Drive monitor[/b]. Select a joint and play. The six rows show activation and tension in each pulling direction. [b]Export CSV[/b] saves its full trace."],
        ["Try a local weakness", "Choose [b]All six[/b] or one channel, lower [b]Local capacity[/b] and click [b]Apply[/b]. This replaces the previous local condition. [b]Global response time[/b] affects every joint."],
        ["Read the first limit", "Click the tick under [b]First limit[/b] to inspect the earliest shortage. Try [b]Open take[/b] with Takes/human-ankle.aftake.json from the package. Use [b]Reset[/b] in the monitor to clear the condition."],
    ]],
    ["Kick recovery", "Watch a rig regain balance", [
        ["Try the slow crocodile", "Choose [b]Project → Open project[/b]. In the extracted package, open [b]Recovery/slow-crocodile-fish.af.json[/b]. Enable [b]Compare[/b] and press [b]Space[/b]. Watch all three strides at 0.465×."],
        ["Schedule one kick", "On a walk press [b]K[/b], choose [b]Timing & physics[/b] and set [b]Lateral kick[/b] to 0.10 m/s. Choose [b]Apply settings[/b]. Positive pushes left, once at 25% of the whole run."],
        ["Push at a chosen time", "[b]Kick left[/b] or [b]Kick right[/b] adds a manual chest impulse at the next tick. [b]Clear impulse[/b] removes manual pushes. For the scheduled kick, use [b]Clear kick[/b] and apply."],
        ["Check recovery", "Compare foot contact, height and forward speed through the last stride. A rig can regain its gait off the original path. If it falls, try a smaller kick or a lighter prop."],
    ]],
    ["Projects & takes", "Choose what to save", [
        ["Edit in another host", "Use [b]Project → Save project[/b] for a portable [b].af.json[/b] with motion, custom muscles and physics settings."],
        ["Build a custom rig", "[b]Project → Create rig[/b] starts a new walk. Choose a base, select the chest and use [b]Add child[/b]. Set its offsets and prop grip. Use [b]Edit rig[/b] to adjust a saved design."],
        ["Test a design", "[b]Open project[/b] loads a custom [b].af.json[/b]. Try [b]Compare[/b], press [b]P[/b] for the prop or edit a muscle. Save before using [b]1–6[/b] to switch back to a template."],
        ["Keep a live replay", "[b]Save take[/b] stores a Godot [b].aftake.json[/b] including the playhead, recorded impulses and release. Use [b]Open take[/b] with the matching player version."],
        ["Reuse muscle routes", "[b]Save profile[/b] keeps the muscle routes and any custom skeleton. Use [b]Open profile[/b] on the same rig. It can also read the muscles in a project."],
        ["If export is blocked", "Apply or revert any motion draft. Save a live take before clearing manual impulses and turning off the release. Scheduled kicks can stay in the project."],
    ]],
    ["Baked playback", "Review a finished GLB", [
        ["Bake from the live editor", "Choose [b]Project → Export baked GLB[/b]. This solves the portable project offline. Save the [b].af.json[/b] as well if you want to edit settings later."],
        ["Pick a travel mode", "Before export, check [b]Project → Export root motion[/b] for forward travel. Uncheck it to subtract planned forward travel. Physical drift remains."],
        ["Open the clip", "Choose [b]Project → Open baked GLB[/b] for an ActionFigure export. Custom rigs keep their added bones, grip and proportions. Open their [b].af.json[/b] project for live physics. A [b]Live unavailable[/b] preview plays a bake while keeping your previous take intact."],
        ["Review a video jump", "Try [b]fixtures/video/Jump.glb[/b]. [b]VIDEO · PLAY ONCE[/b] holds the final pose. Choose [b]Replay[/b] to start again. Studio supports up to 24 hours. Samples can be closer together near jumps, so follow the clock as you step."],
        ["Inspect and return", "Press [b]Space[/b] to play or pause. Step with [b]←[/b] and [b]→[/b], or use [b]Home[/b] and [b]End[/b]. Press [b]F[/b] to fit. Choose [b]Back to live[/b] or press [b]Esc[/b] in the viewer to return."],
        ["Change a landing", "Baked playback follows the exported poses. To correct a jump, return to the video in Studio, adjust its marks and run [b]Play video motion[/b] again. Use a smaller kick if the rig loses its footing."],
    ]],
    ["Shortcuts & fixes", "Controls and common fixes", [
        ["Move around", "[b]1–6[/b] select a rig. [b]P[/b] switches the prop. Drag to orbit, scroll to zoom and press [b]F[/b] to fit. [b]Space[/b] toggles playback, [b]←[/b] and [b]→[/b] step, and [b]Home[/b] returns to the start."],
        ["Edit motion", "[b]K[/b] opens or closes the motion editor. [b]Enter[/b] applies a draft. [b]Esc[/b] restores a draft or closes the editor. [b]Delete[/b] removes a selected walk key."],
        ["Open and save", "[b]Ctrl+Shift+O[/b] and [b]Ctrl+Shift+S[/b] open and save portable projects. [b]Ctrl+O[/b] and [b]Ctrl+S[/b] open and save live takes. [b]F1[/b] toggles this guide."],
        ["When a take looks different", "[b]Refined[/b] means a smaller physics step. A different reference rate still shows both rigs at the same time. If Compare is unavailable, reduce the load or try a gentler motion."],
    ]],
]

var topic := Topic.START
var topics: Array[Button] = []
var title: Label
var article := RichTextLabel.new()
var previous: Button
var next: Button
var dismiss: Button
var counter: Label


func _ready() -> void:
    mouse_filter = Control.MOUSE_FILTER_STOP
    panel(0, 0, 1440, 900, Color("080911c7"))
    panel(172, 100, 1096, 700, PANEL, 14)
    panel(184, 100, 1072, 4, LILAC, 2)
    label("ActionFigure help", 204, 137, 238, 23)
    title = label("", 490, 137, 585, 23, TEAL)
    dismiss = button("Close   ·   Esc", 1094, 131, 143, 40, closed.emit)
    panel(204, 195, 1033, 1, LINE)
    panel(458, 216, 1, 490, LINE)
    for i in range(PAGES.size()):
        var item := button("    " + PAGES[i][0], 196, 219 + 49 * i, 240, 41, choose.bind(i))
        item.alignment = HORIZONTAL_ALIGNMENT_LEFT
        item.add_theme_font_size_override("font_size", 16)
        topics.append(item)
    article.bbcode_enabled = true
    article.add_theme_font_size_override("normal_font_size", 17)
    article.add_theme_font_size_override("bold_font_size", 17)
    article.add_theme_color_override("default_color", Color("cbcee0"))
    article.add_theme_constant_override("line_separation", 4)
    place(article, 490, 224, 745, 482)
    panel(204, 725, 1033, 1, LINE)
    label("Arrow keys change topic", 204, 749, 236, 15, MUTED)
    counter = label("", 490, 749, 260, 15, MUTED)
    previous = button("‹   Previous", 974, 741, 126, 42, move_topic.bind(-1))
    next = button("Next   ›", 1111, 741, 126, 42, move_topic.bind(1))
    accent(next, true)


func choose(index: int) -> void:
    topic = clampi(index, 0, PAGES.size() - 1)
    for i in range(topics.size()):
        accent(topics[i], i == topic)
    title.text = PAGES[topic][1]
    var paragraphs := PackedStringArray()
    for section in PAGES[topic][2]:
        paragraphs.append("[b][color=#f0f2ff]%s[/color][/b]\n%s" % [section[0], section[1]])
    article.text = "\n\n".join(paragraphs)
    article.scroll_to_line(0)
    counter.text = "Topic %d of %d" % [topic + 1, PAGES.size()]
    previous.disabled = topic == 0
    next.disabled = topic == PAGES.size() - 1


func move_topic(direction: int) -> void:
    choose(topic + direction)


func key(event: InputEventKey) -> void:
    if not event.pressed or event.echo:
        return
    match event.keycode:
        KEY_ESCAPE, KEY_F1: closed.emit()
        KEY_LEFT, KEY_UP: move_topic(-1)
        KEY_RIGHT, KEY_DOWN: move_topic(1)
        KEY_TAB: move_topic(-1 if event.shift_pressed else 1)
        KEY_HOME: choose(0)
        KEY_END: choose(PAGES.size() - 1)
        KEY_PAGEUP, KEY_PAGEDOWN:
            var bar := article.get_v_scroll_bar()
            bar.value += bar.page * (-1 if event.keycode == KEY_PAGEUP else 1)
