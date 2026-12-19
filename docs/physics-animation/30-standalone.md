# 30 · A standalone ActionFigure application, from rig creation or import to a returned take

[Master design](README.md) · [Architecture](26-architecture.md) · [Solver](27-solver.md) · [Blender host](28-blender-host.md) · [Game hosts](29-game-hosts.md) · [Validation](31-validation.md) · [Reference backend](37-mujoco.md)

**Primary workflow.** Use [Rig Designer](54-rig-designer.md) to create a new rig, import a model or bring in a **skeleton with no mesh**, animate it in ActionFigure and export a [baked skeletal animation file](32-baked-animation.md). The character stays in the destination application. Ordinary playback requires only the clip and a compatible rig. The broader file and physical exchange capabilities below are optional.

An animator receives a skinned character, a prop and a reference performance. The direction is to lift the prop, hold it level, then show what changes when the arm weakens. The animator needs to see the difference between a motion that looks right, one that the character can sustain and one that another application can continue. A production artist needs to reopen the take after the model changes without losing all the work on grip, timing and effort.

**Save and Export are separate.** Save preserves the editable **ActionFigure project**. Export produces an ordinary animation-only clip on the chosen skeleton. When another application needs the rig's physical meaning or an interactive handover, supply a versioned **physical companion** matched to that performance and receiver. Keep the approved project available for revisions.

This is a design and interoperability analysis. **All ActionFigure input, editing and delivery capabilities below are proposals.** A documented format feature means the named standard or tool describes it. Whether a particular exporter, reader, controller and asset can reproduce it is a separate result to measure. There are no measured import rates, compatibility certifications or completed round trips in this chapter.

## 30.1 When should the standalone application own a shot?

| Production situation | Proposed owner of the editable work | What the standalone application should offer |
|---|---|---|
| A new physical performance built from a model and a brief | ActionFigure project | Place actors and supports, establish the physical rig, direct tasks, compare takes, publish an evaluated performance |
| An existing Blender shot with essential custom rig controls, drivers, constraints and scene context | Blender scene for those controls, ActionFigure project for physical direction | Receive evaluated reference motion and agreed controls, send back a distinct take, identify which edits need the [Blender host](28-blender-host.md) |
| A game encounter with runtime collisions and changing player input | Game host during play, ActionFigure project for authoring and representative trials | Author limits, poses, response policies and test cases. Export only the behaviour the [game host](29-game-hosts.md) can implement |
| A studio shot assembled from referenced sets and characters | Studio scene for assembly, ActionFigure project for the performance | Open the relevant composition, select versions, publish a separate animation or cache layer and report dependencies |
| A delivered cloth or fracture simulation with no rig | Supplied cache for the reference surface | Inspect the result, use a declared moving boundary where justified or create and validate a new physical approximation |

The advantage to test is whether artists can make **the second revision** independently. A limb that already has calibrated masses, attachment frames and capacity curves should keep that work when the director moves the target. If every revision first needs a source application to evaluate a proprietary controller, keep that application in the authoring loop. The [workflow comparison](24-workflows.md) describes how to measure this cost.

## 30.2 The animator's route through the application

**Create rig** opens a blank assembly, a reference surface or a template. **Import rig** opens the inventory and mapping review. Both converge on the same physical calibration, movement tests and export checks. A newly drawn rig can be published as a separate skeleton for the recipient before delivering animation-only files. [Chapter 54](54-rig-designer.md) specifies the operations, and [chapter 56](56-quadruped-design.md) follows three takes on one rig.

The following workflow uses the [loaded arm](25-arm-workflow.md). Its fixed shoulder is an explicit test fixture. A whole-character version would replace the fixture with a body, feet and admissible supports.

### Receive and inspect

Open the supplied assets into a new project, leaving the source files intact. Present an inventory of scenes, characters, skeletons, clips, meshes, props, missing resources and unfamiliar features. Allow inspection of a selected take before deciding whether it is a visual reference, an initial state, a target for the drives or a prescribed moving support.

Show the original asset beside the converted one, with matching views of rest pose, bind pose where available, first animated pose and a high-bend frame. Mark the world axes, measured upper-arm length and a known prop dimension. If a supposed 30 cm arm measures 30 m, ask for scale evidence before estimating inertia. If only the colour texture is missing, an agreed neutral preview may suffice. A missing collider, timed obstacle or load-bearing joint changes the physical problem. Show those consequences separately.

### Bring a skeleton without a model

Display an articulated proxy immediately, with selectable bones, joint axes, named endpoints, floor, supports and optional proxy shapes. Keep the imported hierarchy as the default export target. Let the animator establish scale with a known dimension, mark the root, wrists, feet or paws, assign allowed motion, and choose explicit example or calibrated masses, actuators and contact geometry. Bone display thickness need not equal body radius. Without a surface, display the grip, inertia, reachable region and bone motion. Defer skin and garment checks until a compatible character is available.

For an unrigged model, classify it as an articulated subject, a rigid prop or a visual reference. An articulated export needs a skeleton. Offer a mapping or rig-preparation step and flag missing bindings. An already skinned character can use the existing hierarchy. These paths converge at the same physical and task model. The [animation-only chapter](32-baked-animation.md) follows them through export.

### Set up the physical role of each part

In the viewport the artist selects the **grip**, sees the wrist and grip as distinct markers and attaches the prop. The inspector shows that the grip is 0.10 m forward of the wrist, the 1 kg test load has its centre there and the fixture supports the shoulder. The same body may have a visible mesh, a simpler contact shape and a separately measured mass distribution. Preserve that distinction through import, editing and export. [Mesh interpretation](04-meshes.md) and [physical rigging](13-rig.md) explain what an artist can infer from the source.

For a skinned character, offer a mapping from render bones to physical bodies. Show unmapped, ambiguous and shared assignments. A twist helper can distribute the rendered forearm rotation while one physical body carries the inertia. An independently moving gauntlet could need a different physical body. Test each mapped hinge through a small positive rotation. Draw the marker displacement and show the torque direction produced by positive drive. An incorrect hinge sign can survive a rest-pose comparison.

### Direct, preview and revise

At 60 fps, set the world grip from $(0.35,0,1.10)$ m at frame 0 to $(0.55,0,1.40)$ m at frame 60 and keep it level through frame 90. Use separate displays for **request**, **calculated reference**, **simulated result** and **imported result**. Leave the last two empty until the corresponding measurements exist. An immediate geometric preview can show reach and orientation. Full physical preview must include the declared load and the constraints that actually provide reaction.

Duplicate the approved baseline before changing the positive shoulder actuator to 90% capacity at frame 72. The [arm calculation](14-arm.md) gives 13.32525 N m required at B. With 300 N nominal pull, 10 N opposing preload and 0.05 m moment arms, the reduced capacity is $0.05(270-10)=13.0$ N m. The display should flag a **0.32525 N m holding deficit** alongside the unchanged target. Direction can then change to allowing sag, bracing, a different posture or release. An observed hand displacement needs a dynamic response calculation.

Scrubbing after that edit should return to a consistent earlier state and evaluate the changed history. A future deadline can alter earlier anticipation. A changed colour usually leaves contact dynamics intact. A changed collision proxy may move an earlier impact. Mark the extent of invalidated motion and preserve the last approved take for comparison. See [timing and event history](20-graphs.md) and [planning and checkpoints](18-realtime.md).

### Publish with a stated purpose

For the standard Export action, choose the take, destination skeleton, root motion and sample settings. Deliver the baked bone tracks in one compatible animation file. For additional optional outputs, identify what the recipient needs to change. A cinematic needs the approved visible movement. A rigging artist needs skeleton identity, bind spaces and an editable take. A simulation artist needs the load model, conditions and a tested state transfer. A reviewer may only need two overlays showing where a claimed grip diverged. Select outputs from those requirements before choosing the filename.

## 30.3 An explicit input and output policy

The **primary output** is the bone clip described in [chapter 32](32-baked-animation.md). This table also surveys optional exchange paths and their proposed scope. The detailed sections below give the documented basis and the questions that remain open.

| Route | Input to investigate | Output to investigate | Boundary of the claim |
|---|---|---|---|
| ActionFigure project | Source references, authored rig, intent, alternatives, approved take, physical histories | Editable project revision, optional collected dependencies | Requires compatible project and model versions |
| glTF 2.0 and GLB | Static triangle meshes, node hierarchy, skins, selected morphs, transform animation, basic appearance | Animated joint nodes and one clip. Optional scene exchange can include props or morphs | First general exchange candidate. Declare supported extensions, skinning and materials |
| FBX | Selected skeletal take, mesh, skin, bind information and evaluated prop motion | Baked skeleton-only animation for the named receiver. Separate prop export by choice | Qualify each exporter and importer combination before relying on it |
| OpenUSD with UsdSkel | Composed scene, selected variants, skeletal animation, rest and bind data | Separate animation layer or evaluated scene with an explicit composition policy | Preserve dependencies and distinguish an editable composition from a flattened snapshot |
| OpenUSD with UsdPhysics | Identified rigid bodies, collision geometry, mass properties, joints and drives from a tested subset | Matching supported physical descriptions plus a physical companion where needed | Match units, frames, drive law, filtering and actual response |
| BVH motion capture | Joint hierarchy and sampled movement for retargeting | Optional sampled motion on an agreed skeleton | A motion reference needs scale, rest alignment and physical calibration |
| Alembic | Evaluated geometry and transforms for reference or a declared boundary | Cloth, secondary motion or fractured surfaces after evaluation | A surface cache supplies observations. A receiving simulation needs its own model |
| Wavefront OBJ | Static polygonal prop, scenery or proxy | Optional geometry-only handoff | Agree on axes, scale, triangulation and material dependencies |
| Physical companion | Matching identities, units, capability declarations, control semantics and transfer state | The subset needed for inspection, reconstruction or continuation | Only a receiver that understands the agreed meanings can use those capabilities |

Qualify animation-only FBX for Unreal and Blender and a mesh-free GLB profile for Godot. Treat each as a distinct receiving test. [Godot 4.6 documents both glTF forms](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/available_formats.html) and recommends glTF 2.0. That makes it a candidate for an independent receiving test alongside the Blender workflow. Prioritise OpenUSD earlier if the production already manages references and change layers there. Add BVH for capture-driven work and Alembic when a skeleton cannot reproduce the approved surface. These priorities are recommendations subject to production trials.

## 30.4 What the project and physical companion must preserve

The **ActionFigure project** owns the editable work within the standalone application. A **physical companion** is a selected description that accompanies an exchanged asset or take. The same project might generate a lightweight inspection companion and a more demanding continuation companion. Neither requires exposing unrelated source assets, private notes or abandoned takes.

| Record | What belongs in the project | What a receiving tool may need |
|---|---|---|
| Identity and dependencies | Stable identities for assets, instances, revisions, skeletons, bodies, markers, curves and takes. Source locations and approved substitutions | Exact delivered asset and clip revision, instance mapping, reference pose, receiver profile and an integrity check against accidental mismatches |
| Coordinate conventions | Native metres, kilograms, seconds, radians, +Z up, +X forward, +Y left, right-handed axes, active body-to-world rotations, scalar-first quaternions | Agreed axes, units, quaternion order and direction, fixed transforms, origin, scale already applied and ownership of any remaining conversion |
| Temporal conventions | Physical seconds, exact editorial rate and frame origin, original capture times, preroll, retiming maps, requested and actual event times | Clip start offset, duration, interpolation, endpoint inclusion, loop policy, physical-to-display time mapping and event ordering |
| Physical rig | Body-to-bone bindings, centres, inertias and their frames, collision proxies, shape margins, joints, stops, tendons, drives, limits and initial preload | Corresponding receiver bodies, frames, collision pairs, capability limits, defaults and known approximations |
| Scene and interaction | Gravity, wind, moving supports, prop attachment, grip limits, friction, release conditions and participating objects | Which counterpart supplies each reaction, what is prescribed, and when authority changes |
| Direction | Editable path, timing, effort and condition graphs, tolerances, permission to compensate, hard requirements and preferences | Relevant targets, bounds, event semantics, reference spaces and permitted reactions. Distinguish a commanded curve from a recorded force |
| Dynamic state | Checkpoints with poses, rates, activation, fatigue, permanent extension, damage, broken connections, contact history and controller memory | State at the handoff, event side, active constraints, pending events and any history needed by the agreed model |
| Evidence | Source of each value, solver and adapter versions, numerical settings, approvals, observations and discrepancies | Which claims were measured, tolerances, known losses and reproducing conditions |

### Who is allowed to move the body?

Use one explicit source of prescribed motion per constrained direction and interval. A reference clip can coexist with a drive pursuing it. If the same degree of freedom is also locked directly to the clip, its apparent tracking quality can conceal the drive's inability to follow. The [door shot](20-graphs.md) changes the hand's normal direction from approach motion to pressure control on contact while keeping other directions guided.

For the prop, identify the exact instant at which attachment ends and free simulation begins. At that instant export the COM pose, linear and angular velocities, mass properties, remaining interactions and any release impulse with its event ordering. A velocity at an offset grip differs from the COM velocity by $\boldsymbol\omega\times\mathbf r$ for a rigid prop, where $\mathbf r$ points from COM to grip. [Chapter 1](01-mechanics.md) derives this relation. Applying a recorded post-release velocity and the same launch impulse again adds momentum twice.

### How should a receiver handle unsupported information?

Propose three declarations of increasing responsibility.

1. **Inspect.** Show the visible movement, markers, event times and recorded loads in physical units. A recorded reaction can be displayed without the ability to produce it. Preserve the [graph roles](26-architecture.md) so the receiver can identify what the artist supplied, what the model limited and what the controller achieved.
2. **Rebuild.** Construct the agreed bodies, drives and contacts. Verify a known static pose and a small perturbation before claiming physical equivalence. Preserve unsupported features in the original project and name any approximation used.
3. **Continue.** Initialise the actual state and active control policy at a stated instant. Compare an uninterrupted interval with a restarted interval and repeat after a disturbance. A history-dependent model may require more than the listed public body coordinates.

A missing annotation may cost only a label. A missing torque limit or severed connection changes the admissible motion. If required behaviour cannot be represented, downgrade the declared handoff to the highest tested level or request an explicitly approved approximation. Keep engine-specific solver caches separate from portable physical state. If regeneration changes the result, report the measured divergence. [Chapter 23](23-interchange.md) gives tests that expose this distinction.

### What happens after a source asset is replaced?

Keep a record of the imported revision, project changes and incoming revision. Compare all three. A matching display name is insufficient for rebinding. Two instances of one character can have identically named wrists and different condition histories. A reordered joint list, changed local frame or altered attachment offset can invalidate old bindings even when the skeleton still looks similar.

For example, moving the centre of the 1 kg prop 50 mm forward relative to the grip adds $1(9.81)(0.05)=0.4905$ N m to each static arm moment if the hand stays level. That consumes the entire 0.4230 N m shoulder margin of the [12 cm advance](14-arm.md) with its original antagonist preload. A geometry update can therefore reverse the approval decision without moving a single key. Invalidate the affected load and control results, preserve the old take, and show the artist both grip and COM changes.

## 30.5 glTF 2.0 and GLB for skeletal animation and optional scene exchange

For a mesh-free clip preserve the animated joint nodes and their required parents, then verify that the receiver recognizes them as bones. The skinning and material rules below apply to input models and optional scene exchange.

**Documented behaviour.** [Khronos defines glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) as an asset delivery format with scenes, nodes, geometry, materials, skins, morph targets and animation. Its binary container, GLB, **can still reference external resources**. The packaging decision and the ability to find all required dependencies are separate. Test a claimed self-contained delivery from a clean location with the source directory unavailable.

### Map the skeleton and the attached object separately

A glTF skin has an ordered list of joint nodes. Skin indices refer to positions in that list. [The skin definition and inverse-bind rules](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skin-inversebindmatrices) associate matrices in the same order and specify identity matrices when they are absent. Preserve the declared meaning and flag implausible results for inspection. Inventing inverse binds from the first animation frame could change a deliberately posed asset.

Under the [glTF skinning rules](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skins), joint transforms govern the skinned mesh. A separate transform on the skinned mesh node must not be applied again to the resulting skin. A rigid prop parented to a joint, by contrast, follows its own local offset from that joint. Compare a surface point with known weights, the wrist frame, the grip socket and the prop COM at rest, at a bent pose and while turning. Testing only the outer silhouette can miss a duplicated transform or a misplaced socket.

The first proposed profile accepts triangle primitives, joint weights within the receiver's tested limits and a stated set of texture and material features. Where a source uses multiple influence sets, report any discarded weight and measure the resulting deformation before accepting a reduced set. Expanding [sparse accessors](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#sparse-accessors) must reproduce the base values plus the supplied replacements. Treat unsupported compression as a dependency issue. Check the required extension list before offering a partial preview as a complete import.

### Keep local spaces meaningful

Use [Chapter 7's coordinate conversion](07-game-engines.md). For the chosen glTF asset alignment, $(x,y,z)$ maps to $(y,z,x)$ in metres. The grip at $(0.55,0,1.40)$ becomes $(0,1.40,0.55)$. The reader must also transform the rotation basis and account for glTF's scalar-last quaternion storage. A second correction by the importing host could rotate the actor twice.

[Core glTF node transformations](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#transformations) must be decomposable into translation, rotation and scale. An animated node uses those components. To see why flattening can fail, take a planar parent scaled by $(2,1)$ and a child rotated by 45°. The combined linear map has columns

$$
\mathbf a=(\sqrt{2},1/\sqrt{2})^\mathsf T,\qquad
\mathbf b=(-\sqrt{2},1/\sqrt{2})^\mathsf T.
$$

Their dot product is $-2+1/2=-1.5$. The product of a rotation matrix and a diagonal local scale matrix has orthogonal columns because each scaled column lies on a different rotated basis axis. These columns are not orthogonal, so flattening the pair into a single such transform loses information. This is a direct matrix calculation. Keep the hierarchy where supported, bake a suitable static residual into geometry and revalidate its binding, or deliver a surface cache if the residual varies over time. Resolve reflections and degenerate scales before extracting rigid joint frames.

### Publish animation with known interpolation

[glTF animation and Appendix C](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#animations) describe node translation, rotation, scale and morph weights. Channels can have distinct time samples. The same property on the same node cannot be independently targeted twice in one core animation. Combine approved control layers into one evaluated property history. Preserve the original layers and priorities in the project.

A held value can use step interpolation. Linear quaternion channels use the specified short-path spherical interpolation convention when the receiver follows the recommendation. Cubic interpolation carries distinct incoming and outgoing tangents, scaled by the interval in seconds in the interpolation formula. An interpolated cubic quaternion must be normalised. Quaternions $q$ and $-q$ describe the same rotation, yet changing the sign at an isolated cubic key can change its incident curves. Preserve the representation consistently and retest the curve between keys. [Chapter 6](06-blender.md) discusses velocity jumps and unobserved full turns.

The ratified [KHR_animation_pointer extension](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_animation_pointer/README.md) broadens animation to eligible properties. It does not define how an ActionFigure capacity curve should affect a particular actuator. The [Khronos extension registry](https://github.com/KhronosGroup/glTF/blob/main/extensions/README.md) listed the rigid-body physics and collision-shape proposals as **Review Draft** at review. Recheck their status and reader coverage when choosing a release profile. Keep the initial visual exchange independent of draft physics support.

## 30.6 FBX for a named receiving pipeline

**Documented behaviour.** Autodesk's [FBX evaluator documentation](https://help.autodesk.com/cloudhelp/2019/ENU/FBX-Developer-Help/cpp_ref/class_fbx_anim_evaluator.html) distinguishes evaluated local transforms from the individual transform properties. Pre-rotation, post-rotation, pivots and offsets can contribute. Its [transformation guide](https://help.autodesk.com/cloudhelp/2018/ENU/FBX-Developer-Help/nodes_and_scene_graph/fbx_nodes/transformation_data.html) also distinguishes geometric offsets applied to the attached object from transforms inherited by children. [Scene axis and unit conversion](https://help.autodesk.com/cloudhelp/2020/ENU/FBX-Developer-Help/files/nodes_and_scene_graph/fbx_scenes/FBX_Developer_Help_nodes_and_scene_graph_fbx_scenes_scene_axis_and_unit_conversion_html.html) can affect transforms and animation.

**Proposed import.** Identify the intended animation stack, effective layers, time span, source scale, axis conventions, bind data and pivot interpretation. Compare evaluated world transforms with the source application's result. If a source-specific controller cannot be evaluated, ask the publishing workflow for an evaluated clip. Preserve original data where available for a future revision.

**Proposed export.** Deliver a clean animation-only hierarchy matching the receiver with the selected baked take. Leave mesh and independent prop motion out of the primary clip. For invertible parent world transform $G_p(t)$ and child world transform $G_i(t)$, using column vectors, the required local transform is $L_i(t)=G_p(t)^{-1}G_i(t)$ because $G_i=G_pL_i$. This relationship follows from [rigid transform composition](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/). A receiving hierarchy with additional pivot conventions must reproduce those evaluated frames. Test decomposition, retained helper bones and inherited scale on the actual hierarchy.

**A practical failure.** A prop offset of 80 mm belongs to the visible geometry alone. If the receiver also applies it to a child grip marker, the marker is now 80 mm away from its intended position even though the mesh still looks right. Compare a witness point on the mesh and an independent child marker before and after a 90° test rotation.

Epic's [FBX animation pipeline](https://dev.epicgames.com/documentation/unreal-engine/fbx-animation-pipeline-in-unreal-engine) identifies FBX 2020.2 and describes individual animation export as well as multi-animation import from capable tools. Prefer one published take per file until the target workflow proves multi-take selection. [Unity's animation import settings](https://docs.unity3d.com/6000.0/Documentation/Manual/class-AnimationClip.html) include resampling and key reduction. Compare an unreduced reference with the production import. A clean FBX read in the authoring application leaves the final engine conversion untested.

## 30.7 OpenUSD for studio assembly, skeletal motion and selected physics

### Decide what the stage contains

In [OpenUSD composition](https://openusd.org/release/intro.html), layers can contribute values at different strengths, references assemble assets, payloads can be loaded selectively and variants change what is composed. Record the root scene, selected variants, active overrides, loaded dependencies and resolution context. An unloaded collision proxy can make a hand appear to have an unobstructed path. Determine which assets participate in the solve independently of which ones are visible.

Publish evaluated animation into a separate layer with an agreed strength and binding. Reopen the actual composed stage to see which values win. A stronger studio override might keep an older action active. A flattened delivery is appropriate for an agreed snapshot. The [stage reference on flattening](https://openusd.org/release/api/class_usd_stage.html) explains that most composition metadata disappears and only the selected variants remain. A recipient needing to switch costume variants should retain the composition and its dependencies.

### Bind the skeleton by identity and space

[UsdSkel distinguishes skeleton order from animation order](https://openusd.org/release/api/_usd_skel__schemas.html). A skeleton lists parents before descendants. Animation can reorder joints or contain only some of them, with missing values drawn from the rest pose where available. The [skeleton reference](https://openusd.org/release/api/class_usd_skel_skeleton.html) gives bind transforms in world space and rest transforms in joint-local space. The skinned geometry also has a [bind transform into the common bind space](https://openusd.org/release/api/_usd_skel__schemas.html).

If a source animates just the wrist and shoulder in that order, a receiver expecting shoulder, elbow, wrist cannot simply consume the two entries in sequence. Resolve joint identities, recover the omitted elbow from the appropriate rest transform and evaluate the grip in world space. If the required fallback is missing, report an incomplete pose. Distinguish a joint in the skeletal data from a separately addressable scene object. Keep an explicit association from each physical body and joint frame to the skeleton it drives.

### Preserve dimensions, clocks and physical meaning

[OpenUSD linear units](https://openusd.org/release/api/group___usd_geom_linear_units__group.html) apply stage-wide, with 0.01 metres per unit as the unauthored fallback. A referenced metre asset may need an explicit corrective scale in a centimetre stage. Check the resolved world geometry. [Stage time codes](https://openusd.org/release/api/class_usd_stage.html) use the effective time codes per second, which can fall back to frames per second. With 48 time codes per second, an event at 1.4 s occurs 67.2 time codes after the shot origin even if playback displays 24 frames per second.

[UsdPhysics](https://openusd.org/release/api/usd_physics_page_front.html) provides rigid bodies, collisions, mass properties, joints, limits, drives and articulation descriptions. The schema uses seconds, degrees and stage mass and distance units. With one kilogram per mass unit and centimetres for length, a 2 kg prop still has a numerical mass of 2. Its $0.0283333$ kg m² inertia about the chosen axis becomes about $283.333$ kg cm². Angular velocity of $2\pi$ rad/s becomes 360°/s. Transform tensor axes as well when the basis changes. [Chapter 7](07-game-engines.md) derives the unit factors.

Test which jointed bodies may collide, which loads are inferred from density, and whether a motor is an acceleration or force drive. Compare an unsaturated small error and a saturated large one. The [2.4 N m drive test](23-interchange.md) makes a per-degree gain error visible. Check whether loops created by a two-hand grip survive the receiver's articulation construction. An unsupported closed connection materially changes the motion. Keep fatigue, directed task priorities, history-dependent rupture and continuation policies in the physical companion wherever the receiving profile lacks equivalent meanings.

**USDZ packaging.** The [USDZ specification](https://openusd.org/release/spec_usdz.html) restricts file types and has rules for layout and alignment. A package can still contain paths that require a particular asset resolver. Qualify it independently of ordinary USD layers. Keep a separate physical companion outside the package unless its representation is explicitly supported. Verify that the delivered scene resolves in the receiving environment.

## 30.8 Motion references, surface caches and static props

**BVH.** The [University of Wisconsin's description of Biovision BVH](https://research.cs.wisc.edu/graphics/Courses/cs-838-1999/Jeff/BVH.html) documents a hierarchy, child offsets, ordered channels, sample count and frame duration, and the limits of its rotational rest-pose description. Treat this as an account of common practice. Test actual producer dialects. Read the declared rotation order, root motion and per-joint channels. Recover scale from a known dimension or the capture pipeline. Align bone roll and rest frames on a calibration pose before retargeting. Compare foot and palm trajectories after adjusting for new segment lengths. A pose at the end of a limb does not determine the force it exerted.

For 121 samples spaced by exactly $1/120$ s, the last sample is one second after the first. Treating the sample count as the elapsed interval count adds 8.333 ms. At 2 m/s that is 16.67 mm of timing displacement under constant speed. If a receiver instead treats those same samples as 60 fps with no resampling, the clip spans two seconds. Confirm the intended clock before interpreting the change as sluggish motion.

**Alembic.** The [Alembic project](https://docs.alembic.io/) defines its purpose around storing evaluated geometry and transforms. Use it to preserve a folding sleeve or separating fragments when skeletal playback cannot reproduce the surface. Track geometry space, parent transform, timestamps, vertex identity and whether topology changes. Preserve shutter samples where motion blur needs them. [Blender's Alembic documentation on subframes](https://docs.blender.org/manual/en/4.0/files/import_export/alembic.html) describes this sampling choice. [Epic's geometry cache importer](https://dev.epicgames.com/documentation/unreal-engine/alembic-file-importer-in-unreal-engine) describes exporting vertex velocities for changing topology when importing motion vectors.

A constant vertex count alone does not guarantee correspondence. If two indices exchange roles, interpolating those indices can invent motion across a surface. For a tear, compare separate pieces or spatial surface distances, and retain the event time. A cache used as prescribed collision geometry can do work on a live body. A cache of the sleeve alone does not determine the pin forces, contact law or response to a different wind field.

**Storage example.** At 100,000 points, three 32-bit coordinates and 91 samples, raw positions alone occupy $100{,}000(3)(4)(91)=109{,}200{,}000$ bytes, or 109.2 decimal MB. Equal-size velocity samples would double that payload. This is an uncompressed array calculation, excluding indices, normals, transforms and overhead. Actual storage and playback rates need measurements on representative caches.

**OBJ and specialist model inputs.** The [Library of Congress description of OBJ](https://www.loc.gov/preservation/digital/formats/fdd/fdd000507.shtml) covers surface geometry, including polygons and free-form surfaces. Limit an initial route to polygonal meshes and declared material dependencies. Rebuild collision and mass properties using the [asset tests](04-meshes.md). Separately, [MuJoCo documents loading MJCF and URDF descriptions](https://mujoco.readthedocs.io/en/3.3.6/modeling.html). For a mechanical research asset, investigate a restricted mapping of links, inertias and joints with independent motion checks. This would be a separate engineering profile with no assumed support for a complete animation project.

## 30.9 A numerical test of the published arm

The source arm in [Chapter 14](14-arm.md) follows an exactly straight path with smooth endpoints. The receiving animation may interpolate **local joint angles**. How large can the difference be even with perfect keys?

### Two perfect endpoints can miss by 43 mm

Use the same planar, fixed-axis joints and the continuous positive elbow branch. All joint increments across this example are below half a turn. Assume shortest-arc spherical interpolation of local rotations about those fixed axes, equivalent here to linear interpolation of the unwrapped joint angles. This is the single-axis special case of [glTF Appendix C.4](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html). The analysis assumes exact arithmetic apart from reported rounding, no scale changes, no compression and no receiver retargeting.

The original start and end joint angles in shoulder, elbow, wrist order are approximately $(-90,90,0)^\circ$ and $(-31.58634,70.52878,-38.94244)^\circ$. Keep only those two keys over the one-second reach. At $t=0.5$ s the receiver uses their means,

$$
q_{\rm received}=(-60.79317,\ 80.26439,\ -19.47122)^\circ.
$$

Their sum is zero. The hand still appears level. With $u(\theta)=(\cos\theta,\sin\theta)$, forward kinematics in the X–Z plane gives

$$
H=(0,1.40)+0.30u(q_s)+0.25u(q_s+q_e)+0.10u(0).
$$

The received marker is $(0.482091,1.221474)$ m. The requested marker is $(0.45,1.25)$ m. The grip is **32.09 mm too far forward and 28.53 mm too low**, about 42.94 mm in total. An independently animated prop following the original path could visibly leave the hand. A prop parented to the received hand could remain perfectly attached while both miss the intended mark.

### Test intermediate times and the velocity entering the hold

Divide the one-second reach into $N$ equal intervals. Evaluate the original quintic $s(t)=10t^3-15t^4+6t^5$ with $t$ expressed as a fraction of this one second. At every boundary $k/N$, obtain the exact angles from [§14.4](14-arm.md) for the wrist vector $(0.25+0.20s,-0.30+0.30s)$. At each interval midpoint, average the adjacent joint angles, reconstruct the grip with the equation above and compare with the original path at that midpoint. Use the same level-hand constraint throughout.

The last received segment has constant angular rates. With $\theta_1=q_s$, $\theta_2=q_s+q_e$, a one-second duration $T$ and $P(x,z)=(-z,x)$, its incoming grip velocity is

$$
\dot H(T^-)=
\sum_{j=1}^{2} L_j P u(\theta_j(T))
\frac{\theta_j(T)-\theta_j(T-T/N)}{T/N},
\qquad (L_1,L_2)=(0.30,0.25)\ {\rm m}.
$$

Angles in this derivative are in radians. The expression follows by differentiating the reconstructed grip with the constant rates on the last interval. The hand's absolute angle stays zero. The analytic source has zero endpoint speed and the following hold is stationary. The received clip can jump from a small nonzero velocity to zero exactly at the start of the hold.

| Intervals over the reach | Largest tested midpoint error (mm) | Time of that midpoint (s) | Incoming speed at hold (mm/s) |
|---:|---:|---:|---:|
| 1 | 42.9369 | 0.500000 | 396.315 |
| 6 | 7.2669 | 0.250000 | 76.765 |
| 12 | 1.8521 | 0.208333 | 22.011 |
| 24 | 0.4672 | 0.229167 | 5.875 |
| 30 | 0.2988 | 0.216667 | 3.808 |
| 60 | 0.0748 | 0.225000 | 0.977 |
| 120 | 0.0187 | 0.229167 | 0.247 |

These are calculations for the particular interpolation rule. **A largest midpoint error is a lower bound on the worst continuous error.** For a proposed screening tolerance of 0.5 mm and incoming speed below 1 mm/s, 24 intervals pass the sampled position check and fail the speed check. Sixty pass both sampled checks with little speed reserve. A different motion, longer tool, receiver filter or binding can change this conclusion. A visual velocity kink is an interpolation artefact here. Counting it as evidence of an actual physical impulse would be an error.

### Derive a tolerance from a real contact point

A rotation error $\epsilon$ about one axis moves a marker at perpendicular radius $r$ by the chord length $2r\sin(\epsilon/2)$. Squaring the displacement between the two radius vectors gives $2r^2(1-\cos\epsilon)$, which proves the result for principal errors between zero and $\pi$. At $r=0.65$ m, a 0.5° error moves the marker **5.67 mm**. If this axis alone is allowed a 1 mm error, then $\epsilon\le2\arcsin[0.001/(2\cdot0.65)]\approx0.08815^\circ$. With several joints or translational errors, apportion the allowed displacement and verify the composed movement. A uniform angular tolerance on every bone can be inadequate for a long tool.

## 30.10 Retiming, event sampling and numerical precision

**Separate the clocks.** Store the source sample interval, editorial rate, simulation times and export samples independently. Keep fractional rates as exact ratios where known. For frame origin $f_0$ and a rate of $r$ frames per second, an event at frame $f$ is $(f-f_0)/r$ seconds from that origin. At $60000/1001$ fps, 600 intervals last 10.01 s. At 60 fps they last 10 s. A 10 ms offset at 4 m/s corresponds to 40 mm along a constant-speed path. Preserve intentional playback retiming separately from a change to the time available for the physical action.

**Preserve event identity.** In the [arm weakness take](25-arm-workflow.md) the condition step is at frame 72, or 1.2 s. In the [door take](23-interchange.md) it is at frame 84, or 1.4 s. At 24 fps these events fall at 28.8 and 33.6 display intervals. Keep their physical times and the states on each side. Contact, release and failure can require separate incoming and outgoing velocities. A discontinuity in condition alone does not create an impulse.

**Test the stored times.** [glTF's animation sampler inputs](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#animation-sampler-input) require nonnegative, strictly increasing times in seconds. Its [floating-point accessor rules](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#accessors) use single precision. With [23 stored fraction bits for normal binary32 numbers](https://docs.oracle.com/cd/E19957-01/806-3568/ncg_math.html), values in the interval $[2^{11},2^{12})$ seconds have spacing $2^{11-23}=0.000244140625$ s. Near one hour, times 3600 s and 3600.0001 s both round to 3600 s under rounding to nearest. The keys collide despite being distinct in the project.

Prefer clip-relative seconds with a separately recorded origin, including the shift of any negative preroll. Verify strict ordering **after** conversion. Keep an ordered event record for same-time changes and one-sided state. A single animation channel with duplicate timestamps cannot encode that distinction under the stated rules. If the receiving tool cannot represent a required sharp event, qualify its visual output separately from its ability to continue the motion.

**Guard against reduction losses.** Retain the original curve or sufficiently dense evaluation for comparison. Protect contact boundaries, direction reversals, changes of authority, attachment events and winding. Compare reconstructed world markers inside every affected interval after simplification and again after receiver resampling. Where an analytic bound is available, use it. Otherwise report the actual evaluation times and refine around rapid motion, near misses and discontinuities. [Chapter 6](06-blender.md) provides smooth-segment error bounds and their limits at contact.

## 30.11 Who owns the assets and dependencies?

The following is a proposed delivery review. Exact permissions depend on the selected software builds, distribution route, assets and agreements.

| Item to record | Documented evidence | Decision before distribution |
|---|---|---|
| FBX reader and writer | [Autodesk's SDK page](https://aps.autodesk.com/developer/overview/fbx-sdk) describes a free SDK subject to its accompanying agreement | Review the specific release, target platforms, redistribution terms and notices for the proposed bundle |
| OpenUSD build and optional dependencies | The [OpenUSD repository licence file](https://github.com/PixarAnimationStudios/OpenUSD/blob/dev/LICENSE.txt) includes third-party terms | Retain the licence and dependency inventory of the shipped build and identify required resolver or renderer plug-ins |
| Alembic library | The [Alembic licence](https://github.com/alembic/alembic/blob/master/LICENSE.txt) sets conditions for source and binary redistribution | Include applicable copyright, terms and disclaimer material with the distribution and check additional libraries separately |
| Character, textures, motion capture, voices and props | Each supplied asset can have its own terms. For example [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) calls for credit, licence information and indication of changes and flags other possible rights | Record creator, provenance, grant, permitted recipients, modification and redistribution scope, and any applicable consent limits |

An agreement to render a performance may leave redistribution of the original character, capture data or texture maps unresolved. Ask the production owner to establish the rights applicable to the contemplated delivery. Offer a reference-only project with an explicit missing-dependency report when collecting those assets is inappropriate. Verify the recipient can resolve the authorised versions. Treat source asset rights, software redistribution and permission to transfer studio data as separate decisions.

## 30.12 What would qualify a route for production?

### Run the same delivery without the editor

An unattended file processor should be able to open an approved project revision, evaluate a named take or reuse a matching approved result, and publish for a named receiver without any host application running. It should use the same [application operations and numerical profile](26-architecture.md) as the editor. A job with an unresolved actor, unsupported required feature or missing physical input should stop that delivery with an actionable report. Preserve successful independent deliveries and the last approved version.

For a batch of clips, record active dependencies and settings per take. A different actor skin may need a new visual bake while a new grip location can change the dynamics. A failed clip should identify the first affected subject and time, the requirement it could not preserve and what output remains usable. Cancellation should leave the previous approved files intact. A destination that requires its own importer or runtime for verification remains **awaiting receiver verification** even if the standalone export succeeds.

### Compare first at the file boundary and then inside the receiver

The [Khronos glTF Validator](https://github.com/KhronosGroup/glTF-Validator/blob/main/README.md) checks structure and animation data and lists extension coverage. The [OpenUSD toolset](https://openusd.org/release/toolset.html) describes its compliance checker and a limitation to the first sample of relevant time-sampled attributes in that documented tool. These checks answer format questions. A separate evaluation in the actual recipient must test motion, constraints and response.

| Trial | What to compare | What a failure would reveal |
|---|---|---|
| Reopen elsewhere | New project location, no source workstation paths, declared resource inventory and intended variants | Hidden file dependencies, accidental substitutions or resolver assumptions |
| Static rig | Known dimension, parent and child axes, bend direction, bind deformation, grip offset and COM | Unit, ordering, scale, pivot and binding errors |
| Animated arm | World grip at keys, midpoints and approach to the hold, wrist angle, prop contact and hand speed | Resampling, reduction, parent-space or timing errors invisible at the final pose |
| Retargeted walk | Planted patch motion, footfall times, root travel and end state from [Chapter 17](17-locomotion.md) | Root motion applied twice, scale mismatch, sliding or a missing stop |
| Changed condition | Same pose before and after the capacity key, different admissible effort, first failed requirement | Curve treated as annotation, lost step interpolation, stale controller or hidden assistance |
| Interactive restart | Continue from either side of release, disturb the prop, compare contact and momentum over a declared window | Missing history, duplicated impulse, wrong ownership or incompatible response model |
| Return and revise | Import the measured result into a new take, move one target and keep prior approvals accessible | Loss of identity, accidental overwrite or an untracked change to the source |

For every trial, compare the original evaluation, the exported file as independently read, the actual receiving application, and the returned result. Identify the first place the discrepancy appears. A pair of inverse conversion mistakes can cancel on the return journey while the intermediate receiver is wrong. Keep the host, reader, writer, options, version, asset revision and measured losses with the result.

The standalone application earns a production claim one route at a time. A useful first claim would identify exactly which arm, clip, receiver and error budget passed. Claims about a live character add changed loads, support and history. [The validation plan](31-validation.md) defines the broader evidence needed.

[Project architecture](26-architecture.md) · [Physical transfer cases](23-interchange.md) · [Master design](README.md)
