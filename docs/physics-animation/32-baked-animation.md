# 32 · From a model or bare skeleton to a baked animation file

[Master design](README.md) · [Standalone editor](30-standalone.md) · [Blender plug-in](28-blender-host.md) · [Live engine integration](29-game-hosts.md) · [Acceptance tests](31-validation.md)

[Chapter 40](40-baked-scope.md) considers making this the first public game delivery route. [Chapter 38](38-consistency.md) distinguishes playback fidelity from the ability to react to an unexpected event.

**The requested standalone output is a baked skeletal animation clip.** The animator brings in a character or a skeleton, creates a movement and exports the resulting bone motion. A recipient with a compatible rig should be able to play the clip using ordinary animation facilities, with ActionFigure closed and no ActionFigure plug-in, project, physics data or character mesh supplied alongside the clip.

“Animation only” permits the joint hierarchy, rest information and identifiers needed to interpret the tracks. A file that supplies those bones can omit the rendered character. Its skin, materials and textures stay with the recipient. Some formats reference the destination's joints, while others carry a copy of the animated hierarchy. There is no promise that every importer recognizes every such representation. The following is the design to qualify.

## 32.1 What the animator brings in

| Starting asset | What the editor should show immediately | What must be established before a physical bake |
|---|---|---|
| Rigged, skinned model | Mesh following its imported hierarchy, existing clips, markers and rest pose | Which joints drive physics, their masses, axes, constraints, contact shapes and attachments |
| Bare skeleton with a reference pose | Bones and axes, joint names, adjustable proxy volumes, floor and manipulators, all without requiring a mesh | Scale, joint semantics, motion limits, body properties, grips, feet and available effort. Bone lengths alone cannot determine these |
| Existing clip and matching skeleton | Reference movement with trajectory, pose and timing inspection | Whether its keys are a reference, prescribed movement or initial condition. Verify that the correct skeleton and rest frames have been identified |
| Unrigged character mesh | Geometry and scale inspection with a rigging or mapping step | Create or supply a skeleton and calibrate the mechanical interpretation. Any deforming preview needs suitable bindings. A skeleton-only solve can proceed once the rig exists |
| Rigid model with no bones | One prop with a pivot, centre of mass and optional attachment | For a skeletal clip, associate it with an existing target bone or agree on a one-root skeleton understood by the recipient |

A missing mesh affects visual review of deformation, clothing and silhouette. It need not prevent a correctly calibrated skeleton from moving. A missing mass changes a physical prediction. Use an explicit example mass or an approved rig preset and expose the assumption. A humanoid preset can accelerate setup. A quadruped needs different contact groups and actuation. Unusual skeletons can use generic body, joint, constraint and task definitions. [Mesh interpretation](04-meshes.md) · [Mechanical skeleton](13-rig.md) · [Custom locomotion](17-locomotion.md)

## 32.2 What the animator does

1. **Choose the destination rig.** Start with the imported skeleton as the output skeleton. If another character will receive the action, load its rest pose now. Review root, parent order, units, joint directions and meaningful features. Preview errors on the actual recipient where available.
2. **Direct the performance.** For the [loaded arm](25-arm-workflow.md), choose the grip 10 cm ahead of the wrist. Set A at frame 0 and B at 60. Choose the level hand, even timing, 1 kg load and a hold through frame 90. Check the selected start condition. A bare skeleton displays the same targets using proxy shapes.
3. **Review the physical take.** Compare requested and achieved paths, inspect effort limits and play the hold. A separate version can lose capacity at frame 72. If the hand sags, approve that result or revise the action. An approved physical failure is a legitimate animation.
4. **Choose Bake skeletal animation.** Select one take and range, the destination skeleton and format, clip name, sample rate, root treatment, included bones, and tolerances for reduction. Start with the full output hierarchy and no optional key reduction. Default to ordinary absolute pose playback rather than an additive layer. Preserve the reference convention required by the receiver.
5. **Preview the bake with physics disabled.** Play only the reconstructed bone tracks. Overlay the pre-bake and reconstructed grip. Inspect entry to the hold, feet, release and any object attachment. If the exporter has only checked its own data, distinguish that from actual host verification.
6. **Export the clip.** A proposed filename is **LoadedArm_Hold.fbx** for a tested FBX receiver or **LoadedArm_Hold.glb** for the Godot profile below. The file is the delivered animation. Retaining a project for later edits is a separate Save operation.

The same bake operation is useful behind the Blender plug-in. In a game, using this file for playback is independent of installing the real-time integration. A game can choose to use a baked clip as the starting reference for a live controller.

## 32.3 Which data belongs in that file?

[Chapter 45](45-changing-objects.md) explains which deformations can be fitted to a fixed skeleton and which require a prepared asset, changing surface geometry or additional effects.

| Include by default | Exclude from the animation-only delivery |
|---|---|
| Required skeleton hierarchy or equivalent joint references, root and preserved necessary ancestors | Character mesh, skin weights, textures and materials |
| Evaluated local bone translations and rotations, and scale where required and supported | Solver bodies, contact proxies, collision manifolds, muscles, spring histories and optimization settings |
| Time samples, interpolation semantics, duration, clip identity and root motion policy in a representation understood by the recipient | Original IK constraints, editor handles, internal controller bones and unneeded helper objects |
| Motion of required twist, accessory or secondary bones already supported by the destination skeleton | A mandatory sidecar, a new runtime dependency, a full scene or the author's project |

A helper required in the export hierarchy cannot simply be deleted. Either preserve it when the destination expects it, or recalculate the remaining local transforms against their actual destination parents. The intended playback skeleton is authoritative. Changing a bone hierarchy just to make a smaller file can invalidate every existing attachment.

For a rigid sword attached to an existing hand socket, the game can attach its own sword to the baked hand. Once released, an independently moving sword cannot be recovered from the hand clip alone. Options include a destination-approved prop bone or a separately synchronized prop track by explicit choice. The same limitation applies to a freely moving door. Cloth represented by compatible bones can be baked. Arbitrary changing surface geometry, topology changes and facial morph targets need an alternative representation or an agreed approximation. Warn before export if these omissions change the intended shot.

## 32.4 How the physical result becomes ordinary joint tracks

Let $G_i(t)$ be the desired world transform of destination bone $i$, after all planned mapping, constraints, deformation-bone adjustments and ownership choices. Let $p$ be its destination parent. With column vectors, the local transform $L_i$ satisfies $G_i=G_p L_i$. Therefore,

$$
L_i(t)=G_p(t)^{-1}G_i(t).
$$

For rigid transforms this gives $R_i^{\rm loc}=R_p^\mathsf T R_i$ and $x_i^{\rm loc}=R_p^\mathsf T(x_i-x_p)$. For the root use the chosen character or scene frame as parent. These identities follow from [rigid transform composition and inversion](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/). A physical body's centre-of-mass transform first needs its calibrated bone offset, as in [chapter 28](28-blender-host.md).

**Rest frames.** Some conventions require the full local pose. In a convention explicitly defined by $L_i=L_{i,0}D_i$, the rest-relative transform is $D_i=L_{i,0}^{-1}L_i$. Assuming that convention for a receiver expecting $L_i$ loses the rest orientation. Blender's bone inheritance settings and FBX pivots require the evaluated mapping described in [chapter 28](28-blender-host.md) and [chapter 30](30-standalone.md). Skin inverse-bind matrices serve a different purpose and must not be used as animation tracks.

**Sampling.** Evaluate the accepted movement on its physical time line, include range endpoints and important events, then reconstruct the motion under the receiver's interpolator. Sample before reducing keys. Preserve the outgoing and incoming motion around a sharp transition as accurately as the receiver permits. A continuous pose curve can approximate a velocity jump. It cannot carry the underlying contact impulse or material event as an ordinary bone orientation.

**Rotation.** For quaternion tracks choose consistent signs for adjacent samples on the intended path and convert to the destination convention. Avoid assuming a full spin can be inferred from identical endpoints. Insert sufficient intermediate orientations to resolve winding, with angular increments strictly below half a turn for shortest-path interpolation of a known single-axis spin. For Euler conversion preserve continuity on the chosen branch and check the resulting orientations at intermediate times. See [glTF animation interpolation rules](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) and [rotation transfer](07-game-engines.md).

**Root motion.** Offer travel on the designated root or an in-place take for host locomotion. If a chosen rigid travel transform is $T(t)$, express every world bone as $\widetilde G_i=T^{-1}G_i$ for the in-place version. For a child and parent, $\widetilde G_p^{-1}\widetilde G_i=G_p^{-1}G_i$. This cancellation explains why ordinary child local tracks survive removal of a common root motion. Decide explicitly whether travel includes horizontal translation, yaw, vertical rise or all six freedoms. A planted foot in an in-place walk appears to move backward until the host reapplies matching travel. Reapplying the motion twice doubles a simple translation.

## 32.5 What would actually be baked for the loaded arm?

The animator set two grip locations, a timing law and a hold. The approved baseline can contain many bone samples. Use the [analytic arm reference](14-arm.md) to test the conversion in isolation before a physical rollout exists. A real bake uses the approved evaluated result, including any measured departure from this reference.

The table gives selected **local joint angles** for the planar model, in degrees about the agreed signed axes. These are not transferable editor channel values until the destination's rest frames have been accounted for.

| Frame at 60 fps | Time (s) | Shoulder | Elbow | Wrist | Grip in world X, Z (m) |
|---:|---:|---:|---:|---:|---|
| 0 | 0 | −90.000° | 90.000° | 0.000° | 0.3500, 1.1000 |
| 15 | 0.25 | −85.692° | 92.632° | −6.940° | 0.3707, 1.1311 |
| 30 | 0.50 | −64.172° | 92.866° | −28.694° | 0.4500, 1.2500 |
| 45 | 0.75 | −38.665° | 77.385° | −38.719° | 0.5293, 1.3689 |
| 60 | 1.00 | −31.586° | 70.529° | −38.942° | 0.5500, 1.4000 |
| 90 | 1.50 | −31.586° | 70.529° | −38.942° | 0.5500, 1.4000 |

If this particular rig used frame 0 as its zero pose with planar, aligned axes, its relative changes at frame 60 would be approximately $+58.414^\circ,-19.471^\circ,-38.942^\circ$. They sum to zero before rounding. This simple subtraction works for aligned single-axis rotations. General rotations require relative rotation composition.

At 60 samples per second from 0 through 1.50 s inclusive there are **91 sample instants** and 90 intervals. Three joint rotations give 273 rotation samples before reduction. Constant tracks can be compacted when their defaults, start and end time remain correct. Omitting all terminal keys at frame 90 can shorten a clip whose last movement ends at frame 60. Test duration and hold explicitly.

The [resampling study in §30.9](30-standalone.md) shows that keeping just the two reach poses creates about **42.94 mm** of midpoint grip error under the stated interpolation. Even if the animation is called “baked”, the importer can change it by filtering, reorienting bones, extracting root motion or resampling. Compare the actual destination pose.

## 32.6 Which format should the animator choose?

| Destination | Recommended first route to qualify | How the animation reaches an existing character |
|---|---|---|
| Unreal Engine 5.6 | One animation-only FBX per take | [Epic's FBX animation workflow](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) expressly permits an animated skeleton without a mesh. Select the existing Skeleton, use animation-only import, leave mesh import disabled and inspect the resulting Animation Sequence. [FBX import options](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-import-options-reference-in-unreal-engine?application_version=5.6) |
| Blender | Within the plug-in, create a new baked Action on the chosen armature. For exchange from standalone, qualify an armature-only FBX | Verify which imported Action and slot drive the receiving armature. A temporary imported armature may be needed. Check rest orientation and hierarchy before assigning the Action. Blender documents [Actions and slots](https://docs.blender.org/manual/en/4.5/editors/dope_sheet/modes/action.html) and [FBX animation-only export and action-linking limitations](https://docs.blender.org/manual/en/5.0/addons/import_export/scene_fbx.html). Test the precise Blender build |
| Godot 4.6 | A GLB with only the intended joint-node hierarchy and animation tracks | Import as an [Animation Library](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/import_configuration.html), check [Import As Skeleton Bones](https://docs.godotengine.org/en/4.6/classes/class_resourceimporterscene.html) where plain nodes must become bones, bind the library to the target player and verify track paths and [bone rests](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/retargeting_3d_skeletons.html) |
| Studio pipeline using OpenUSD | A separate skeletal animation layer for an agreed skeleton | Match joint identities, local translations, rotations and scales, and bind the animation source in the destination composition. See [UsdSkel schema rules](https://openusd.org/release/api/_usd_skel__schemas.html) |

**Godot caveat.** A glTF transform channel targets a node in the same asset. Simply deleting all nodes while retaining channels would remove their targets. A bare animated hierarchy can arrive as ordinary nodes if the reader has no skin to identify it as a skeleton. Godot's documented all-nodes-as-bones option is a candidate for this case. A light, extra scene root or prop grouped into the hierarchy can then become an unintended bone. Use a clean export and verify the final node path, joint set and rest pose. The [glTF specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) defines the data. Cross-file binding to a pre-existing game skeleton is a receiver workflow.

**Portability means a choice of tested file profiles.** A single file cannot guarantee correct playback on every unrelated skeleton. If the proportions differ, retarget against the new rig, solve necessary contact corrections and bake again. A 10% longer 0.25 m forearm moves the wrist by 25 mm along that segment at otherwise identical joint angles. A visually plausible pose can miss the original prop.

## 32.7 When is the export complete?

Open a clean recipient with the existing character and the single exported clip. Disable ActionFigure and remove access to its project. No replacement mesh or physical companion should be necessary. Verify the intended take name, range, hierarchy, root policy, intermediate grip positions, orientation, end velocity, duration of the hold, planted contacts, spin and required auxiliary bones. Repeat after production compression. Check that importing a second take leaves the first one usable.

For the weakened version, the visible result of capacity loss should play back without any calculation of strength. If a player must be able to change that outcome during playback, evaluate the [real-time engine integration](29-game-hosts.md) as its own product requirement.

[Standalone application](30-standalone.md) · [Master design](README.md)
