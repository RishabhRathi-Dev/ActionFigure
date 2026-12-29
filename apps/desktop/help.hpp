#pragma once

#include <array>
#include <string_view>

namespace lab {
// Keep the directions with the application so the standalone executable
// can be used without a browser, a network connection or supporting files.
struct HelpTopic {
    struct Step {
        std::wstring_view title, text;
    };
    std::wstring_view name, title, intro;
    std::array<Step, 4> steps;
};

inline constexpr HelpTopic helpTopics[] = {
    {L"First walk", L"Play a walk with a prop",
     L"Try a template or choose Create rig for a custom skeleton.",
     {{{L"Choose a rig and movement",
        L"Select Human on the left, then Walk. Press Space to play or pause. Drag the timeline to scrub through the trial."},
       {L"Add the sword",
        L"Click Sword slash or press P. Adjust Intensity to change the gesture and Prop mass to change the load. Wait for Trial ready."},
       {L"Watch the feet",
        L"Drag the view to orbit, scroll to zoom and press F to reset the view. Use the arrow keys to pause and step one sample at a time."},
       {L"Build a new body",
        L"Choose Create rig, then copy the rig or start with torso and legs. Name it, select Chest and use Add child. Set its mass and position. Save project."}}}},

    {L"Choose an editor", L"Choose where to work",
     L"Use a physical .af.json project to move an editable trial between editors.",
     {{{L"Physics Lab    ·    native Windows",
        L"Adjust a trial, inspect contacts and export a simulated animation or measurements here. All calculations run on this computer."},
       {L"Studio    ·    browser",
        L"Use Video to rig for a full recording or editable walk cycle. Open saved motions here with Ctrl+O. See Video recordings for a jump example."},
       {L"Godot    ·    live or baked",
        L"Open a project for live trials in Godot Muscle Studio. Save timed events in a Godot take. For a video, export GLB in Studio and open the bake."},
       {L"Blender    ·    animation",
        L"Use the ActionFigure add-on to open the project and bake an Action. To use the motion without editing the trial, import its exported GLB."}}}},

    {L"Timing & motion", L"Change the motion",
     L"Each trial setting starts a new simulation. The target appears while Lab computes.",
     {{{L"Adjust a walk",
        L"Choose Walk to adjust Speed and Gravity. Stride changes distance and Lift changes height. Click a slider value to type an exact number."},
       {L"Link several strides",
        L"Choose Walk and Muscles, then set Cycles to 2–5 in the header. Motion carries across each seam. The loop button replays the whole run."},
       {L"Jump or turn in the air",
        L"Jump rises in place. Leap travels and turns. Both use Speed 1× and Earth gravity. Low turns can extend ground time and shorten the requested stride."},
       {L"See the full path",
        L"Press R for Root motion. Turn it off to subtract planned forward travel from the view and GLB. You can still see jumps and physical drift."}}}},

    {L"Pose keys", L"Animate a head nod",
     L"Pose keys apply to walks. Each stride repeats steps 0–119.",
     {{{L"Choose a joint",
        L"Select Human and Walk. Press K for Pose keys. Under Joint, choose Head. The gold ring shows the selected joint."},
       {L"Add two keys",
        L"Set Step to 0. Click the Y · Left value and enter 1 degree. Click Add key. At step 60 enter −1 degree and add another key. Press Space."},
       {L"Refine the nod",
        L"Use Select key to revisit a step. Drag an angle to preview it. Press Enter to apply or Esc to revert before changing steps. Delete removes a saved key."},
       {L"Read the timeline",
        L"Gold diamonds mark this joint’s keys. Lilac diamonds mark the others. A single key affects the full stride. Add a second to blend around the loop."}}}},

    {L"Drives & forces", L"Compare the trial and target",
     L"Use the buttons above the skeleton to change the view or drive.",
     {{{L"See the difference",
        L"Target shows the authored pose. Choose a drive, then press G for Overlay. The pale skeleton marks the target. The readings always describe the trial."},
       {L"Choose how to balance",
        L"Assisted uses motors and a stance guide. Motors removes that guide. Muscles uses tension alone. Drive strength adjusts correction in all three."},
       {L"Inspect the ground reaction",
        L"Turn on Forces. Gold marks the centre of mass and the green arrow shows the ground reaction. Loaded pads mark the feet bearing weight."},
       {L"Compare two simulations",
        L"Click Capture A before editing. Ghost A shows the saved run in teal. Max gives the largest joint shift at this step. COM compares centres of mass."}}}},

    {L"Muscle pulls", L"Time a muscle pull",
     L"Press M to open the Muscle editor. Changes to routes follow the rig across movements.",
     {{{L"Select a route",
        L"On the human, open Route and choose the left knee. Load anatomy replaces the routes with illustrative presets. Save your profile first."},
       {L"Set the attachments",
        L"Choose Origin and Insertion joints. From parent runs from 0% at the parent to 100% at the joint. A Guide bends the path. Refit restores slack length."},
       {L"Add a pulse",
        L"In Pull, set Excitation to 10%, Start to 12% and Release to 72%. The shaded graph region marks the command window on each stride."},
       {L"Inspect the result",
        L"Step forward. White arrows show the pull directions. Shortening delivers power in watts. Lengthening absorbs it. N·m shows torque at the insertion."}}}},

    {L"Capacity & limits", L"Find a force limit",
     L"Authored muscle routes and the generated balance drive have separate capacities.",
     {{{L"Estimate a route’s pull",
        L"In Muscle editor, select a route and open Estimate. Adjust muscle mass, fibre length, pennation or stress. Apply force copies axial force to Pull."},
       {L"Test the balance drive",
        L"Choose Human, Walk and Muscles. Add the sword. In Muscle editor → Drive, try All capacities at 0.45×. Wait for Trial ready."},
       {L"Locate a shortfall",
        L"Click First limit when available to jump to the missed force. Monitor shows six channels at a joint. Edit chooses which point to weaken."},
       {L"Compare the response",
        L"Change Local capacity or All responses and repeat. Export joint CSV saves the monitored channels. Reset drive clears the reductions."}}}},

    {L"Kick recovery", L"Watch a recovery step",
     L"Open a packaged example or apply your own lateral kick.",
     {{{L"Try the slow crocodile",
        L"Press Ctrl+O and open Recovery/slow-crocodile-fish.af.json in the package. Press Space to watch three strides at 0.465× speed."},
       {L"Compare against the target",
        L"Use Muscles and turn on Overlay. The pale rig shows the planned motion. Scrub near the vertical gold mark, then step through the push."},
       {L"Make the push clearer",
        L"For your own walk, choose Muscles and 5 Cycles. Set Lateral kick to 0.10 m/s. A single chest impulse lands at 25% of the run, sample 150."},
       {L"Check the recovery",
        L"Follow the loaded feet and compare the last stride with the first. A rig can recover its gait off the original path. Hard pushes can cause a fall."}}}},

    {L"Save & export", L"Keep an edit or bake a clip",
     L"Wait for Trial ready. A dot beside Save marks changes.",
     {{{L"Keep an editable trial    ·    Ctrl+S",
        L"Save project writes a physical .af.json with applied keys, muscles and settings. Ctrl+O opens one. Keep Studio review history in its original file."},
       {L"Reuse just the muscles",
        L"In Muscle editor, use Save profile with a separate filename. Load profile takes the muscle layer from a profile or project for the selected rig."},
       {L"Export motion    ·    Ctrl+E",
        L"Export GLB bakes the simulation, even while viewing Target. It includes joints and prop motion without a character mesh. R toggles forward travel."},
       {L"Export measurements",
        L"Export trial CSV writes world positions and contact readings for the full rig. For a single joint’s drive channels, use Drive → Export joint CSV."}}}},

    {L"Video recordings", L"Inspect a jump and landing",
     L"Close Help, press Ctrl+O and open fixtures/video/Jump.afmotion.json from the package.",
     {{{L"Capture your own motion in Studio",
        L"Choose Video to rig → Full video. Load a video, then Track movement. Check the jump marks. For full-body footage choose In-place physics test → Test in place → Play in-place test. Save in-place test for Lab. Use Save video motion for travelling playback in Studio."},
       {L"Open the .afmotion.json file here",
        L"Lab simulates up to 24 hours. Long clips use fewer samples per second. Esc cancels the solve or returns to your trial. Playback holds the last pose."},
       {L"Find the jump",
        L"Page Up and Page Down seek to gold jump marks. J and L skip ten seconds. Left and Right step one sample. Space pauses, resumes or replays."},
       {L"Check support",
        L"Look for loaded feet before and after Airborne. G toggles the blue target. If landings are missing, check jump spacing and influence in Studio."}}}},

    {L"Troubleshooting", L"Get a trial running",
     L"Use small edits and save a working project before testing extremes.",
     {{{L"A control is unavailable",
        L"Choose Walk for pose keys, Speed and Gravity. Select Muscles as well for multiple cycles. Turn on the prop to change its mass and Intensity."},
       {L"Only the target appears",
        L"Check the status at the top. While computing, Lab shows the planned pose. When ready, click Muscles, Motors or Assisted to see the simulation."},
       {L"An edit was rejected",
        L"Lab keeps the last accepted trial. Try smaller rotations or kicks. Watch for feet going through the floor. Reset trial asks before clearing walk keys."},
       {L"An edit is missing from the export",
        L"Press Enter to apply a pose preview and wait for Trial ready. Save a project for editing. A GLB is fixed motion, and a profile contains only muscles."}}}},

    {L"Shortcuts", L"Keyboard and mouse",
     L"While Help is open, use the arrow keys to browse topics and Esc or F1 to return.",
     {{{L"Select and inspect",
        L"1–6 select the six rigs in library order. P toggles the prop. G toggles Overlay. R changes Root motion. F resets the camera."},
       {L"Play and scrub",
        L"Space plays or pauses. Home goes to sample zero. Left and Right step one sample. Drag on the timeline to scrub. Drag the view to orbit and scroll to zoom."},
       {L"Edit motion and muscles",
        L"K opens Pose keys on a walk. Enter applies a key, Esc reverts the preview and Delete removes a key. M opens the Muscle editor. Press K or M again to return."},
       {L"Open and save",
        L"Ctrl+O opens a project or recording. In a trial, Ctrl+S saves the project, Ctrl+E exports a baked GLB and F1 opens Help."}}}},
};
} // namespace lab
