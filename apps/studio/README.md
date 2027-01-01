# Studio visual controls

Use the figure and the timeline as the primary controls. Keep the same tool order, colours and gesture meanings wherever a motion appears. The 3D editor and the recording player both build their toolbar and guides through [createMotionGuides](motion-guides.js). A scoped ID function lets the two views coexist. [The tracking preview](capture-guides.js) shares the guide choices and icons. Numerical readouts open through **Data**. Keep errors, the playhead and the current action visible.

| Control | Behaviour |
| --- | --- |
| Bone selection | Shift-click toggles a member. Ctrl-click follows the connected path and Ctrl+Shift-click adds it. Ctrl + wheel extends or shortens the chain. After a pick, the plus and linked dots buttons provide the same modes on touch. |
| Auto pose | Shift-click several mint rings and drag any of them to move the group. The gold point tracks the loaded centre of mass. Mint shows the support area. Dashed lines show unreachable goals. |
| Jump | Lift the gold pelvis ring or all feet together. Click the jump poses below the figure to check the crouch, takeoff, tuck, landing and recovery. Pull the pelvis down on the ground to crouch. |
| Timeline | Click the current frame to seek or the total to resize. **+** adds 600 frames. Zoom with the wheel over the ruler, or use the zoom and fit buttons. |
| Copy and mirror | Ctrl+C copies selected keys. Ctrl+Shift+C copies all keys here. Ctrl+V pastes and Ctrl+Shift+V pastes mirrored. Shift+M mirrors this frame’s keys in place. |
| Auto physics | Apply momentum, weight transfer, foot planting and flight correction between poses. Choose Weight to compare the gold path with the dashed path before correction. The toggle belongs to the clip. |
| Secondary | Pick a projected appendage joint. Hard keeps the authored bend. Soft adds follow-through. Chain applies the choice to its branch. Amount and Damping apply across the rig. |
| From above | A selected ring gets an overhead grid in the Pose inspector. Drag in the ground plane or use the arrow keys. The camera stays put. |
| Paths | Select a bone to trace it. Use the pencil to pose or the clock to retime. With both tools off, drag the path to scrub. |
| Timing and spacing | Drag a dot along the trail to change when the whole body reaches a pose. Wider gaps show faster motion. Scroll while dragging to change the affected range. |
| Weight | Project the centre of mass onto the ground. Use contact bars to inspect a plant. Coral rings mark remaining body overlaps in a motion clip. |
| Onion skin | Amber shows the earlier pose and mint the later pose. Clip endpoints stop the ghosts. |
| Reach | Drag a wrist or ankle to bend a pair of bones. Selecting Reach turns off Auto pose and vice versa. |

## Adding another motion source

Use [createBoneSelection](bone-selection.js) for ordered joint indices. The last member is active. Pass indices through [the guides](motion-guides.js) and into Studio when a preview becomes editable. Keep the selection out of saved clips and undo history. [Group key edits](bone-keys.js) skip planted joints and preserve root translations. Run `npm run build` and `npm run test:selection` to exercise these controls in offline Chrome.

- Reuse [beginBodyDrag](auto-pose.js) for the body response. The authored walk uses cyclic keys. [Sampled clips](custom-motion.js) use the source clock and immutable world positions. A blank clip starts from a neutral stance.
- Pass the ordered selection to Auto pose. The solve shares one translation, reach limit and traction budget across the selected end controllers. The pelvis acts as a body handle only when dragged directly. [Body lifts](body-lift.js) key the pelvis and feet together at takeoff, peak and landing. Extra pelvis keys load the planted legs and absorb impact. The optional arm swing is limited to unposed, unloaded human walks and self-animated clips.
- The native Take and [clip evaluators](jump-phases.js) recognize adjacent vertical keys shared by the pelvis and every pad. Matching rises keep the original parabola. When every pad rises more than 1 mm above the pelvis displacement, the extra lift follows a quintic curve. The pelvis carries its flight velocity into adjoining crouches, capped to prevent overshoot. Shortcuts come from the same keys, including on wrapped walks.
- Run [solveEditedClip](clip-solve.js) on the original sample bank with `settings.autoPhysics` enabled. Pass existing authored keys and review locks as sorted `pinSteps`. The worker combines passing-key tangents, muscles, contact IK, a time-weighted centre-of-mass fit and bounded ballistic flight. AFVM v4 introduced protected sample indices and the Auto physics setting.
- [Self contacts](self-contact.js) use interior bone capsules with neutral clearance and exclude shared sockets. [Separation](self-collision.js) rotates free branches and swivels knees about the hip-to-ankle axis. It rejects rotations that deepen a contact or violate floor and balance limits. These are sampled animation corrections. Body-to-prop impacts and continuous collision detection are outside this pass.
- [Secondary motion](secondary-motion.js) uses damped angular springs after the primary solve. [Support checks](secondary-support.js) limit the result for body contact, floor, stage edge, load and protected poses. `secondaryOnly` skips the primary correction. AFVM v5 introduced the [profile](secondary-settings.js) beside the baked result.
- [Path timing](path-retime.js) keeps every pose sample and adjusts its playback timestamp. Use `times` for playback, physics and GLB export. Evaluate [authored corrections](clip-keys.js) on `poseTimes ?? times` so timing edits preserve foot placement and jump paths. AFVM v6 saves both clocks as little-endian float64 arrays in playback then pose order. Clips without a timing edit retain their earlier format.
- Resolve controller roles from the rig template. Custom rig display names can change. Keep viewport offsets in metres, ordered forward, up, right.
- Keep a recording or a solved trial intact. The first drag opens an editable copy at the selected sample. Group all corrections from one drag into one undo entry. Keep solved force data on the original trial.
- In 2D capture, dragging a source marker is a tracking correction. Show the shared guides on the rig preview and use 3D playback for pose adjustments.
- Use [clip-editor.js](clip-editor.js) for the main timeline and [recording-tools.js](recording-tools.js) for playback. Save raw samples with separate editable keys. Bake evaluated samples for GLB.

## Animation library and state graph

[Animation graph](animation-graph.js) keeps a separate history of library references, per-state trims and directed edges. Each project embeds one AFVM record per library entry. [Graph files](graph-file.js) store the active branch first for each state. The route stops on the first repeated entry, even for self-loops.

[Path composition](state-graph.js) uses the displayed pose bank for each clip. The start state supplies the rig unless the user picks a [target](graph-targets.js). Graph files with an explicit target use version 2 and store its take configuration. Opening a file recompiles the rig, including custom roles and prop sockets. Version 1 graphs still follow the start state.

[Pose transfer](retarget-pose.js) applies rest-relative rotations to corresponding body roles. [Contact fitting](retarget-support.js) adjusts the target body and footprints with the destination masses. Only then does the worker align the states in world space, insert a [time-based transition](state-blend.js) with [support fitting](state-support.js) and apply optional Auto physics. The main editor and the graph preview use the same cached output. Changing an asset, state, branch, rig or setting invalidates the result and cancels any previous job. Keep the original animation and its editable keys in the library.

The transition uses measured angular and linear velocity on both sides of a cut. [Early loading](transition-load.js) spreads a grounded compression across an unlocked flat-stage join. Graph version 3 saves a secondary profile for the output rig. Rebuild the primary poses from stored keys before applying the graph profile to avoid double spring motion. [Playback](playback-pose.js) samples link directions on the display clock and keeps the authored sample clock for editing and exports.

After `npm run build`, run `npm run test:motion`, `npm run test:autopose`, `npm run test:auto-physics`, `npm run test:state-graph`, `npm run test:secondary`, `npm run test:custom-motion`, `npm run test:video` and `node tests/clip-editor.mjs`. These cover the trial handoff, a renamed custom rig, contact and weight changes, grouped undo, preview settings, small screens and saved motion playback.
