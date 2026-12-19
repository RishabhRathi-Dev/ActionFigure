# 28 · Blender as the authoring host for an independent solver

[Master design](README.md) · [Architecture](26-architecture.md) · [Solver](27-solver.md) · [Game hosts](29-game-hosts.md) · [Standalone](30-standalone.md) · [Validation](31-validation.md) · [Authoring backend](33-solver-decision.md)

**Product requirement.** Deliver an animation plug-in for Blender with in-editor direction, review and baking. Add live physics preview as an option when the scene and hardware support it. Section 28.14 defines the artist's experience and how to test it.

An animator loads a rigged figure in Blender, selects its right-hand grip, places a destination at frame 60 and asks the hand to stay level. After reviewing the result, the animator moves the deadline to frame 40. The elbow now exceeds its torque limit. **Which part of this work requires Blender?**

Blender knows the scene, the marker the animator selected, the relationship between the armature and the skin, the current animation layers, the camera and the display time. The solver needs the physical arm, the marker offset, the incoming state, the task, the permitted supports, the effort limits and a clock measured in seconds. The same numerical case should work with Blender closed. Blender becomes essential again when checking that a particular production rig and its visible prop reproduce the approved motion.

**Recommendation.** Begin with a Blender extension that captures a shot, submits a finite solve to a local process and previews a separate result. Give it a file-based route for repeatable offline tests. Approve a take explicitly before baking it into new animation data. Evaluate an embedded solver only after measuring how much time is spent transferring results, evaluating the rig and drawing the scene.

**Evidence and limits.** Blender 4.5 LTS is the documentation baseline. Version changes are called out where they affect the design. References to Blender features below point to documented behaviour. The division of responsibilities, controls, data contract, numerical budgets and tests are proposals for ActionFigure. This chapter contains no measured Blender runtime, successful installation, render, exporter round trip or verified add-on compatibility. [Chapter 6](06-blender.md) explains sampling and transfer errors. [Chapter 23](23-interchange.md) covers the information needed for continued interaction. This chapter examines how to make the host produce and consume that information.

## 28.1 Choose the boundary before choosing where the solver runs

The [Rig Designer](54-rig-designer.md) can start from a selected armature or a new skeleton. Keep source armature edits, physical design revisions and returned Actions separately identifiable.

A **port** is a capability the application needs, expressed in the vocabulary of the problem. An **adapter** translates between that capability and a particular host. For example, the solver needs the world pose of a target at a physical time. A Blender adapter can obtain it from a constrained object with animation on a retimed strip. A game adapter can obtain it from a moving platform. Both need to state whether the target is prescribed or can react to the character. See [the architecture decision](26-architecture.md).

| Capability at the boundary | Blender adapter responsibility | Solver responsibility | Evidence on return |
|---|---|---|---|
| Identify the moving feature | Resolve the selected object, bone, group, surface feature or grip into a stable identity and frame | Resolve its physical body, offset and permitted task axes | Target and actual marker pose in a stated space |
| Supply a mechanical model | Collect calibrated bodies, rest frames, proxies, axes, limits, actuators, attachment points and units | Validate geometry and inertia, assemble the dynamic system and reject incompatible assumptions | Accepted model revision and exclusions |
| Define a shot | Translate keys, spans, tangents, references, assistance and priority into a task in seconds | Plan the motion, estimate effort and report incompatible requirements | Candidate poses, task residuals and first limiting event |
| Supply the environment | Describe static shapes, prescribed paths, fields and any dynamic counterparts | Resolve mutually coupled bodies, contact forces and impulses under one ownership choice | Contact pairs, reactions, slip, separation and event times |
| Initialize or resume | Choose equilibrium, continuation or an explicit reset. Resolve the selected take and start time | Restore compatible history or solve the initial loads and check equilibrium | Initial-state provenance and any missing support |
| Run a take | Request a range, expose cancellation and keep the last approved result visible | Advance physical time, resolve events and preserve state for replay | State samples, event history, diagnostics and completion status |
| Inspect and publish | Rebuild bone and object transforms, display graphs, compare the visible result, create an approved Action or export | Supply observations with units, sample times, coordinate frames and meaning | Evidence that the evaluated rig and exported result agree |

This division has a practical consequence. A request to read “the active object at the current frame” has no stable meaning in a background solver. A request for the world transform of a specified marker at 0.50 s in a specified take does. Capture everything a solve needs before sending it. A change in the currently highlighted object must never redirect an already running job.

### A minimal exchange for the loaded arm

The [arm walkthrough](25-arm-workflow.md) provides an unusually useful first case because the same scene can be checked analytically, without a controller, with a controller and after a bake.

* **Model.** A fixed shoulder centre at $(0,0,1.40)$ m, three rigid links of lengths 0.30, 0.25 and 0.10 m, masses 2, 1 and 0.4 kg, and a 1 kg load at the grip. Use the inertias and axis conventions in [chapter 14](14-arm.md). Positive planar rotation is about world negative Y. Store the inertial and joint frames explicitly.
* **Incoming state.** The grip at $(0.35,0,1.10)$ m, horizontal, with the loaded arm at rest. Request equilibrium. The incoming joint torques required in the ideal model are $(5.83695,5.83695,1.17720)$ N m. The fixed base supplies a reaction. Record that support in the shot.
* **Intent.** Carry the grip in a straight line to $(0.55,0,1.40)$ m. Keep the hand horizontal and the selected elbow branch. Reach rest in 1 s and hold for 0.5 s. The effort ceilings are 14.5, 8 and 2 N m for the ideal symmetric joint test.
* **Returned reference.** The hand is at $(0.45,0,1.25)$ m at 0.5 s under the symmetric timing. At 1 s the elbow is bent about 70.529° and the shoulder requires 13.32525 N m to hold the load.
* **Returned rollout.** When forward dynamics has actually been run, report the achieved grip pose, load, angles, rates, contact state and tracking error. If only inverse dynamics was requested, preserve its predictions as such. The measured-response fields stay empty.

The fixture makes this a controlled comparison. Moving to a planted character changes the mechanical model and removes the free external shoulder reaction. A viewport switch that merely reveals legs cannot establish whole-body balance.

## 28.2 Decide what lives in the Blender scene

Keep four distinguishable records. Each has a different lifetime and a different reason to survive a revision.

| Record | Proposed home | Typical contents | Preservation rule |
|---|---|---|---|
| Reusable character binding | Rig asset plus a versioned binding record | Identities, rest frames, offsets, proxy definitions, mass, joint ranges, actuator model and render mapping | Revalidate after a rig revision or re-import |
| Authored direction | Blender controls, marker objects, selected custom properties, Actions and a take description | A and B, permitted axes, duration, pace, contact windows, condition events and assistance | Preserve through preview, cancellation and rebake |
| Simulation evidence | Take-specific data beside the project or in a managed project store | World states, velocities, internal state, event intervals, reactions, model revision, assumptions and validation results | Replace only as a new revision. Keep provenance for any approved take |
| Presentation | Temporary preview rig and separately approved animation data | Evaluated local poses, root motion, prop transforms, corrective deformation and optional geometry caches | Rebuild from the corresponding result. A visible bake alone establishes only presentation |

Blender supports [custom properties on data-blocks](https://docs.blender.org/manual/en/4.5/files/custom_properties.html) and [Actions with slots for different animated data-blocks](https://docs.blender.org/manual/en/4.5/animation/actions.html). Use those facilities for a tractable number of editable values. A million per-contact samples belong in a separate history with an explicit link to the take. Opening the file without that history should still play an approved bake and clearly report that physical inspection or resumption is unavailable.

Use a stable asset identity together with an instance identity. The same character can be linked into two shots or duplicated in the same shot. A name such as “Hand.R” identifies neither the character nor the physical marker uniquely. A duplicate can inherit copied custom properties. Detect identity collisions, assign new instance identities when appropriate, and require a binding review if references are ambiguous. Keep names as human-readable hints. For linked assets, put shot-specific overrides in a local record or a permitted library override. Blender documents hierarchy and resynchronization behaviour for [library overrides](https://docs.blender.org/manual/en/4.5/files/linked_libraries/library_overrides.html).

**What to save with the take.** Record the Blender build, extension and solver versions, source and binding revisions, unit and basis conversion, frame origin, actual frame rate, time mapping, target and environment revisions, collision policy, sample spacing, tolerances, starting state and ownership choices. A change of camera can be presentation-only for a world-space grip. It changes the solve when the artist has specified a screen-space target.

## 28.3 Import a character without confusing the control rig and the skeleton

Blender distinguishes a bone's rest data from the pose of an armature object. The [Bone reference](https://docs.blender.org/api/4.5/bpy.types.Bone.html) describes the rest transform in armature space and conversion using parent transforms. The [PoseBone reference](https://docs.blender.org/api/4.5/bpy.types.PoseBone.html) distinguishes the basis transform from the final pose after drivers and constraints. The [Armature modifier](https://docs.blender.org/manual/en/4.5/modeling/modifiers/deform/armature.html) uses bone influences to deform geometry. These are three distinct jobs.

### Inspect the imported structure

| What arrives | What the adapter can use | Decision still needed |
|---|---|---|
| Skinned mesh and ordinary armature | Rest hierarchy, deforming bones, vertex groups and existing animation | Which segments are physically distinct, where their joint centres are and what effort they can deliver |
| Complex animator rig | Control handles, IK targets, shape controls, twist helpers, constraints, drivers and a deform chain | Which channels are intent and which evaluated bones should display the physical outcome |
| Mesh with several disconnected parts | Candidate rigid islands and visual attachment regions | Which pieces are welded, hinged, loose or decorative |
| Unrigged mesh | Surface geometry and artist-selected markers | Rigid-body interpretation, added hierarchy or a deformable model. The surface alone supplies no unique articulation |
| Curved or stretching bones | A rendering and posing mechanism | Whether to approximate by rigid links, supply an extension coordinate or keep deformation visual |
| Existing baked clip | An evaluated reference to match or edit | Initial velocities, contact identity, effort, damage and support history if a physical continuation is required |

For a rig with six forearm twist bones, begin by asking whether those bones represent independent moving masses. A common proposal is one physical forearm and six visual transforms driven by a calibrated distribution of twist. Adding six copies of the forearm's mass would multiply its weight. A flexible tentacle may genuinely require several independent segments. Blender's [Bendy Bones](https://docs.blender.org/manual/en/4.5/animation/armatures/bones/properties/bendy_bones.html) can vary deformation along a bone, so one rigid transform cannot reproduce every curved shape. [Chapter 13](13-rig.md) gives the mechanical selection criteria.

### Calibrate the example before fitting skin

1. Identify shoulder, elbow, wrist and grip. At the start their world X–Z pairs are $(0,1.40)$, $(0,1.10)$, $(0.25,1.10)$ and $(0.35,1.10)$ m. Confirm each distance numerically. Show all four points in the viewport.
2. Record the rest axes, bind pose, elbow bend side and positive hinge direction. The rig's bind pose may be a T-pose and the first frame a loaded bent elbow. Give both their own transforms.
3. Identify the grip relative to the hand and the payload centre relative to its visible origin. A prop parented to the wrist, a prop constrained to a hand control and a prop whose origin is at its mesh centre can require different offsets.
4. Fit collision proxies separately from skin weights. Declare which adjacent shapes may overlap, which surfaces may touch and whether the hand is already gripping. Test the visible fingertips and prop after the proxies pass.
5. Resolve mass and inertia once per physical piece. A rigidly combined payload can contribute through a composite inertia or through an attached body whose loads feed back. Using both representations would double the load.
6. Verify a reference pose and at least one independently rotated pose. A correct rest silhouette can hide a reversed axis, a wrong pivot or duplicated root motion.

The [scene unit scale](https://docs.blender.org/manual/en/4.5/scene_layout/scene/properties.html) affects display without automatically rescaling Blender's internal physics. Choose an explicit metres-per-scene-unit conversion and test it against the 30 cm upper arm. A rig represented by 30 coordinate units requires 0.01 m per unit to reproduce this example. If that conversion has already been applied in a parent transform or importer, applying it again turns 30 cm into 3 mm. Check the **evaluated world distance**. For a given mass the inertia scale follows the square of the length scale.

## 28.4 Turn bone transforms into physical frames and back

Use $T_{XY}$ to map coordinates from frame $Y$ into frame $X$. Let $W$ denote world, $A$ the armature object's coordinate system, $B_i$ a Blender bone, $C_i$ a physical body frame at its centre of mass and $G$ the grip. Use column vectors. First convert all rigid transforms to a common handedness, length unit and axis convention. [Chapter 7](07-game-engines.md) derives cross-host basis changes. The formulas below assume the validated rigid part of each transform.

### Read an evaluated pose

Let $P_i=T_{AB_i}$ be the final pose-bone transform in armature object space and $T_{WA}$ the evaluated world transform of the armature object. Blender documents [the pose-bone frame](https://docs.blender.org/api/4.5/bpy.types.PoseBone.html) and [object transformation matrices](https://docs.blender.org/api/current/bpy.types.Object.html). Composition gives

$$
T_{WB_i}=T_{WA}P_i.
$$

In a common calibration pose, denoted by $0$, capture the constant body offset and grip offset,

$$
T_{B_iC_i}=(T_{WB_i}^{0})^{-1}T_{WC_i}^{0},\qquad
T_{B_hG}=(T_{WB_h}^{0})^{-1}T_{WG}^{0}.
$$

Then $T_{WC_i}=T_{WB_i}T_{B_iC_i}$ and $T_{WG}=T_{WB_h}T_{B_hG}$ for a rigidly attached grip on hand bone $B_h$. These identities are the [pivot and socket derivation in chapter 6](06-blender.md) applied to a bone. If the prop slides or the grip changes, introduce a relative state and give the old offset an end time.

Blender's [bone structure convention](https://docs.blender.org/manual/en/4.5/animation/armatures/bones/structure.html) points local Y from head to tail. Suppose the physical hand extends along its own local X, while the imported hand bone extends along Blender local Y. A grip 10 cm from the head lies at $(0,0.10,0)$ in that bone's normalized frame. If a conversion writes $(0.10,0,0)$ in the same frame, the two grip positions are $\sqrt{0.10^2+0.10^2}=0.14142$ m apart. Their bone origins still agree exactly. A bone's roll also affects the transverse axes, including the hinge axis.

For a prop parented to a bone, calculate the relative offset from the two evaluated world transforms. The [Object API's local-matrix warning](https://docs.blender.org/api/current/bpy.types.Object.html) is relevant here. Under bone parenting the object-relative local matrix can refer to the armature object. Recover the actual parent bone's frame explicitly. A direct world-space comparison avoids guessing which parenting correction has already been applied.

### Reconstruct the solved pose

For the simple one-body-to-one-bone mapping, the solver returns $T_{WC_i}^*$. The desired armature-space pose is

$$
P_i^*=T_{WA}^{-1}T_{WC_i}^*(T_{B_iC_i})^{-1}.
$$

The armature object's world transform used here must be the one actually present on the output rig at that time. If the solver moves the root, choose where that root motion lives. Moving both the armature object and its root bone by the same solved translation can move the hand twice as far.

Let $R_i$ be bone $i$'s rest matrix in armature space, $p$ its parent and $D_i$ a locally keyed transform relative to rest. For an ordinary unconstrained rigid hierarchy with standard inherited rotation and local transforms, one can factor the desired pose as

$$
P_i^*=P_p^* R_p^{-1}R_i D_i,\qquad
D_i=R_i^{-1}R_p(P_p^*)^{-1}P_i^* .
$$

For a root $D_i=R_i^{-1}P_i^*$. This follows by expressing the child rest frame relative to the parent, then composing it with the posed parent. Substituting $P_i^*=R_i$ and $P_p^*=R_p$ returns the identity, a useful bind test. Even a completely motionless child can have a large rotation in world space when its parent moves.

The derivation is a diagnostic for the simple hierarchy. Blender's [local-to-pose conversion](https://docs.blender.org/api/4.5/bpy.types.Bone.html) explicitly accounts for options including inherited scale and local location. Its [bone relations](https://docs.blender.org/manual/en/4.5/animation/armatures/bones/properties/relations.html) can restrict what local edits mean. Use the host's actual conversion semantics and re-evaluate the result. A constraint-driven control rig may have many control settings producing a given pose, or none. Fitting controls is a separate inverse problem. An unconstrained output skeleton is a practical fallback when control inversion fails.

### Three tests that reveal frame errors

* **Move the entire test.** Apply a 90° turn about world Z and then a translation of $(2,-1,0)$ m to the whole fixture **and its targets**. The new start grip is $(2,-0.65,1.10)$ and the destination is $(2,-0.45,1.40)$ m. Gravity is unchanged and the ideal joint torque magnitudes should agree. If only the armature is moved and B stays a world target, the physical task changes.
* **Hold the world hand level.** At B the forearm points 38.94244° above horizontal. The relative wrist angle must be approximately −38.94244°. Writing zero to that joint puts the end of the 10 cm hand about 6.29 cm too high, even if the wrist centre is perfect.
* **Check rigidity.** For the rotational part $R$ of a physical frame, inspect $R^\mathsf TR$ against the identity and $\det R$ against $+1$. Nonuniform scaling, shear and reflection need an explicit geometry and axis policy. Treat a changing physical length as a modeled degree of freedom, a visual effect or an unsupported binding. Silently discarding scale can move sockets and change leverage.

## 28.5 Give the animator one set of intentions and several ways to inspect them

The four levels of [chapter 19](19-controls.md) are levels of detail. The graph roles of [chapter 20](20-graphs.md) say which quantities can change the model. The control authority of a physical, assisted or authored shot is a third choice. Keeping them separate lets a technical director examine contact impulses without giving the hand an extra source of momentum.

| Proposed Blender surface | What the animator does on the arm | What is committed |
|---|---|---|
| Viewport and movement panel | Select right grip, capture A, place B, require a level hand and choose Arrive and hold | A world-space target, a direction requirement, two times and a hold span |
| Timeline and Dope Sheet | Move arrival from frame 60 to 40, leaving the hold duration at 30 intervals | A revised physical deadline, with the hold end following to 70 |
| Performance controls | Select the early speed peak or the symmetric ease. Allow torso motion or lock the fixture | A time law, path and participation policy |
| Condition controls | Key the positive shoulder actuator's retained capacity on the original take | An input on one actuator with a specified onset and interpolation |
| Graph Editor and result overlay | Inspect grip position, elbow angle, required torque and capacity versus frame | Authored curves remain editable. Derived traces carry their source revision and status |
| Physics inspector | Jump to first overload, compare alternatives, inspect the support that supplied a reaction | A review decision, changed permission or separate candidate take |

Blender's [F-Curve properties](https://docs.blender.org/manual/en/4.5/editors/graph_editor/fcurves/properties.html) control interpolation and handles. Its [drivers](https://docs.blender.org/manual/en/4.5/animation/drivers/introduction.html) can compute a property from other values. The following role system is an application convention carried alongside the host curves.

| Role | Example | Editing rule |
|---|---|---|
| Input | Retained capacity of one shoulder cable, active at frame 72 | Specify step or ramp, reference actuator and whether the planner can anticipate it |
| Target | Grip at frame 60, or normal force after confirmed contact | Store space, quantity, tolerance, priority and permitted adaptation |
| Limit | 8 N m maximum elbow magnitude, or the shoulder limit derived from its cable tensions | Edit an authorized source parameter. Display a derived limit as a calculation |
| Result | Required torque from inverse dynamics, delivered torque from a rollout or measured grip after export | Distinguish all three. To edit a result create a new target on a separate revision |

**A Blender driver and a physical Input are different classifications.** A driver may evaluate a control the solver reads. A capacity Input might instead be an ordinary keyed scalar. Keep results in a separate preview or inspection layer that cannot feed back into the current solve. If a technical artist wants yesterday's measured path to become today's reference, copy it into a new task, retaining its original sample times and provenance.

### Why two ordinary location keys are insufficient

The loaded hand follows $H=(0.35+0.20s,0,1.10+0.30s)$ m. At half time the symmetric and early profiles give $s=0.5$ and $s=0.65625$. Both have identical position, velocity and acceleration boundary values. Two endpoint locations leave the choice unresolved. A single cubic polynomial in **physical time** cannot represent the nontrivial quintic or sixth-degree progress functions exactly. Blender Bézier curves can also warp the time coordinate through their handles, so assuming a default smooth preset reproduces either law would be unreliable.

For a preset, keep the exact progress rule and time interval in the action description. Offer graph samples as a view of that rule. For a user-edited time–value Bézier segment, preserve both coordinates of each handle, interpolation, extrapolation and the selected clock, or capture the evaluated curve to a stated tolerance. If a driver, curve modifier or strip blend changes the result, preserve the dependency or explicitly restrict the edit to a sampled representation. [Chapter 20, §20.3](20-graphs.md) derives the derivative with respect to the graph's horizontal time coordinate.

At 40 intervals the evenly eased arm requires a sampled peak elbow torque of about **7.903 N m**. The earlier accent needs **8.780 N m**. The first crossing of the 8 N m limit occurs at roughly frame 2.67, well before the hand reaches its destination. A useful warning identifies the affected elbow, the early timing profile, the first violation, the peak demand, the remaining margin and an admissible revision. The [calculated alternatives](25-arm-workflow.md) include 47 intervals for the early profile or the symmetric choice at 40. These are checks on reference effort. Neither option guarantees a particular tracking error.

## 28.6 Separate scene time, action time, physics time and display time

Let $f$ be a scene frame including its fractional part, $f_0$ the chosen scene origin, $F$ the nominal frame rate and $b$ its base divisor. In an unremapped shot the physical time in seconds is

$$
t=(f-f_0)\frac{b}{F}.
$$

The effective rate is $F/b$. Record both values and the origin. Blender documents [frame rate and time settings](https://docs.blender.org/manual/en/4.5/render/output/properties/format.html) and the [render settings fields](https://docs.blender.org/api/4.5/bpy.types.RenderSettings.html). At 60 divided by 1.001, 60 intervals last 1.001 s. Over 6,000 intervals the difference from exactly 60 fps is 0.1 s. It matters when aligning a hand to a prop, camera cue or another take.

For the arm, use origin 0 and exactly 60 fps. An illustrative 120 Hz physical sampling grid gives the following correspondence.

| Observation | Scene frame | Time (s) | Physical sample index or interpretation |
|---|---:|---:|---|
| Loaded start | 0 | 0 | 0 |
| Maximum elbow bend, symmetric reach | About 23.66 | About 0.3943 | Between 47 and 48. The analytic reference can be evaluated there |
| Peak hand speed, symmetric reach | 30 | 0.5 | 60 |
| Arrive and begin hold | 60 | 1.0 | 120 |
| Optional shoulder capacity event | 72 | 1.2 | 144 with distinct before and after states |
| End of original hold | 90 | 1.5 | 180 |

The full range contains 91 integer scene samples and 181 physical grid samples when both endpoints are included. A two-sided event record can add states at one physical time. A 120 Hz grid is a design example. [The solver chapter](27-solver.md) addresses numerical stepping and event detection. The 10,001 phases used in [the torque study](14-arm.md) evaluate an analytic candidate and do not imply a 10 kHz Blender simulation.

### Handle the Nonlinear Animation editor explicitly

Blender's [NLA strip properties](https://docs.blender.org/manual/en/4.5/editors/nla/sidebar.html) can alter the mapping between scene time and Action time through scale, repetition or animated strip time. In a general strip let $a(t)$ be its source time measured in seconds. A source pose component $x(a)$ then has scene-time derivatives

$$
\frac{dx}{dt}=x_a\dot a,\qquad
\frac{d^2x}{dt^2}=x_{aa}\dot a^2+x_a\ddot a.
$$

The adapter needs a declared interpretation. A strip mapping used to **retime the physical goal** changes effort and calls for a new solve. A strip mapping applied **after approval for slow-motion presentation** changes only the viewer's clock. Preserve the original force history in physical seconds. Playing a clip twice presents two performances. Continuing fatigue through a second exertion requires state propagation and a second physical interval.

Capture actual scene-time input when a complex NLA arrangement cannot be represented losslessly in the independent project. Store that capture as prescribed motion over a bounded interval. A host-independent rerun can use it. Changing a driving strip in Blender requires another capture. Applying the original strip mapping once more to already evaluated world samples would double the retiming.

### Negative pre-roll is a concrete compatibility test

In [§25.5](25-arm-workflow.md), beginning the earlier accent at frame −8 preserves a sound cue at frame 40 and gives 48 intervals. The [Blender 4.5 Bake Action operator](https://docs.blender.org/api/4.5/bpy.ops.nla.html) documents a nonnegative integer start and an integer frame step. For this route, shift the **working copy** by eight frames. The original −8, 40 and 70 become 0, 48 and 78. Shift all participating references, events and time-dependent world inputs consistently, or first evaluate them on their original clock and map the captured times. Preserve the inverse offset in delivery. Restoring the original cue while leaving the capacity or contact eight frames late changes the shot.

## 28.7 Capture the evaluated scene without creating an evaluation loop

Blender's dependency graph resolves relationships among animation, drivers, parenting, constraints and modifiers. [Scene frame evaluation](https://docs.blender.org/api/4.5/bpy.types.Scene.html) accepts a subframe. [Context evaluation](https://docs.blender.org/api/4.5/bpy.types.Context.html) and [the dependency graph](https://docs.blender.org/api/4.5/bpy.types.Depsgraph.html) describe obtaining evaluated data and the invalidation of references on update. The [evaluated data-block lookup](https://docs.blender.org/api/4.5/bpy.types.ID.html) alone can return the last evaluated result. A fresh handle to stale state is still stale.

The proposed ordering below describes the host transaction. It makes no assumption that every rig has the same internal constraint evaluation order.

| Stage | Action in Blender | Boundary condition |
|---|---|---|
| Freeze the source revision | Resolve the active scene, view layer, rig instance, selected inputs, NLA state and preview exclusions | Reject a target that depends on the result currently being generated |
| Evaluate a source time | Evaluate the requested frame and subframe with the intended source settings. Obtain the corresponding evaluated scene | Results must describe this time and this view layer. Record whether viewport or render data were used |
| Capture values | Copy numeric transforms, topology or proxy revisions, relevant curve values and target history | The solver receives ordinary values. No Blender reference is retained across graph updates |
| Submit the shot | Restore the user's working scene time and selection when safe. Attach the revision to the solve | The job can continue independently. A subsequent edit creates a different revision |
| Receive a complete range or provisional preview | Verify subject, revision, sample coverage, solver status and clock | Late results cannot replace newer direction. Provisional motion cannot acquire approved status |
| Display in isolation | Apply output to a preview copy, evaluate that copy, then read the visible marker and prop back | Measure residuals after the actual output stack. Leave input controls unchanged |
| Publish explicitly | Create new animation data and retain the prior approved take | Restore the user's context and make acceptance a reversible edit |

**Why two rigs can be simpler than one.** Imagine a Blender IK target at the grip. The physical controller predicts 2 cm of lag under load. If the receiving bones remain constrained by the same IK target, the viewport may erase the lag. If the next input snapshot reads that corrected hand, the solver keeps seeing an artificially successful state. Blender documents that [IK modifies multiple bones and runs after other constraints on affected bones](https://docs.blender.org/manual/en/4.5/animation/constraints/tracking/ik_solver.html). Moving the physics result lower in an ordinary constraint list is an unreliable remedy.

Use a source rig for goals and an independent output chain for physical poses. Let cosmetic drivers or twist distribution read the output. Inputs that depend on such visual results need an explicit dependency policy. A feedback controller belongs in the coupled simulation if it changes physical effort during the same step. An intentional new reference derived from a previous take belongs in a new revision. A render-only effect can stay downstream.

**Animated colliders.** Sample a prescribed platform or moving wall in world space, including rotation, velocity, shape identity and time coverage. A displacement between two displayed frames gives an interval average. If the hand needs the wall velocity at contact, capture the analytic source, a suitable derivative or denser time-resolved motion. Near discontinuities preserve event sides. [Chapter 6](06-blender.md) quantifies how accurately sampled positions can still imply poor release velocities.

## 28.8 Decide who owns contact, effort and constraints

In the proposed first Blender route, the ActionFigure reference world advances the arm and any object whose response changes the arm's movement. Blender supplies geometry, controls, prescribed boundaries and the displayed result. A native Blender simulation can still be useful for an independent comparison or a downstream effect. [Blender's rigid-body introduction](https://docs.blender.org/manual/en/4.5/physics/rigid_body/introduction.html) and [Rigid Body World settings](https://docs.blender.org/manual/en/4.5/physics/rigid_body/world.html) describe the host's own dynamics and cache.

| Interaction | Proposed ownership | Failure to detect |
|---|---|---|
| Grasped rigid load | Include its mass once in the solver. Drive the displayed prop from the resulting grip or prop transform | Blender parenting applies the hand transform a second time, or a second active prop falls independently |
| Contact with a fixed wall | Supply wall geometry and contact law. The same solver resolves the arm, wall reaction and effort | A world-space hand pin supplies extra force while the graph reports only actuator effort |
| Push on a free hinged door | Include the door, hinge, latch and arm in one responding group | A prerecorded opening hides the changed force. Two independent collision responses inject duplicate impulses |
| A moving platform with prescribed path | Blender can supply the evaluated path. Declare the actuator maintaining the platform's motion as external | Treating the platform as freely responding would give false recoil or work accounting |
| A sleeve or cape reacting to the arm | A downstream cloth pass can consume the approved body motion if one-way interaction is acceptable | A heavy snag cannot slow the arm in that pass. Include it in the coupled calculation when that effect matters |
| Released or fractured object | Transfer pose, centre velocity, spin, active links, retained energy and event ownership at a named time | A parent link remains after release, the old owner keeps applying force, or an impulse is counted twice |

Blender's [Child Of constraint](https://docs.blender.org/manual/en/4.5/animation/constraints/relationship/child_of.html) can help preserve a visible offset during a parenting change. It supplies no evidence that the hand can deliver the corresponding wrench. Blender also distinguishes [cloth collision settings](https://docs.blender.org/manual/en/4.5/physics/cloth/settings/collisions.html) and [rigid-body collision shapes](https://docs.blender.org/manual/en/4.5/physics/rigid_body/properties/collisions.html). A matching visible mesh alone cannot guarantee the same contact surface.

### Two presses that should produce different graphs

For the loaded arm at B in [§25.8](25-arm-workflow.md), the hand is 0.157135 m above the elbow. A 30 N horizontal reaction toward the shoulder supplies a positive elbow moment. The required net drive is approximately $4.80145-30(0.157135)=+0.0874$ N m. The arm still transmits a horizontal force, and the fixture still has to support the weight.

For the [independent door shot](20-graphs.md), the effective elbow lever is 0.20 m and uncompensated gravity is neglected. The magnitude required for the same 30 N is 6 N m. The extensor loses half its capacity at frame 84 and its isolated static hand-force bound falls to 20 N. The normal force target stays at 30 N. Each graph needs the acting body, application point, force direction, effort sign and load assumptions. A shared button labelled “Press 30 N” can generate these two different torque histories correctly.

For a host-owned comparison, require the host to report what it actually advanced and which forces or impulses it can expose. A contact notification establishes occurrence, subject to the host's detection policy. It does not establish a peak force. A missing load channel is **unavailable**. If overload detection depends on that channel, keep the test unresolved. [Chapter 26](26-architecture.md) discusses ownership and [chapter 27](27-solver.md) examines coupled response.

## 28.9 Scrub a result without advancing the simulation

Blender's [Timeline playback options](https://docs.blender.org/manual/en/4.5/editors/timeline.html) can drop frames to keep up. A user can also jump from 90 back to 15, scrub a subframe, view frame 72 repeatedly or ask for a render out of chronological order. Advancing physics once per displayed frame would make strength loss, damage and even gravity depend on the sequence of viewport requests.

Use three distinct data products.

| Product | Contents | What a seek can do |
|---|---|---|
| Presentation samples | Time-stamped rigid transforms, visual corrections and a known interpolation rule | Display or interpolate an approved result over covered smooth intervals |
| Inspection history | Reference, applied effort, capacity, before/after event states, impulses, units and contact participants | Show the calculated or measured value at its actual time or over its measurement interval |
| Restart checkpoint | Accepted state, model revision, controller and actuator history, contact state, numerical history required by the solver and event cursor | Resume or reconstruct a compatible physical branch |

Blender's [Rigid Body World cache](https://docs.blender.org/manual/en/4.5/physics/rigid_body/world.html) belongs to Blender's simulation. It is useful when that simulation owns the motion. The independent solver needs its own checkpoint description. A sampled Action can display the arm after a rupture even if no checkpoint exists. Recalculating what happens during a different pull requires the intact pre-rupture state and its load history.

### Make frame 72 a replay test

In the optional weakness take the positive shoulder cable changes from 300 to 270 N of available tension. Its opponent keeps 10 N of preload. With a 0.05 m lever the net ceiling drops from 14.5 to 13.0 N m, below the 13.32525 N m hold. Store the capacity input, the resulting limit and any controller response separately. Just before and after the event the position and velocity can be identical. The admissible effort has changed. A force step by itself supplies no finite instantaneous impulse.

Compare playback from 0 through 90, a direct seek to 72, repeated reads at 72, a jump from 90 back to 60 and a resume from a checkpoint just before 72. For a seek exactly on an event, show the selected side. A useful default is the post-event state with the previous state available beside it. Apply the transition once per physical history. A later return to an earlier frame for viewing leaves the approved history intact.

At a genuinely impulsive collision, preserve both velocities and the impulse. Interpolating a smooth motion across an impact can hide the contact even if adjacent keys are exact. [Chapter 6, §6.4](06-blender.md) derives a 44.7 mm apparent clearance in one 24 Hz example. For a rapid movement, compare the time interval sampled by [Cycles motion blur](https://docs.blender.org/manual/en/4.5/render/cycles/render_settings/motion_blur.html) as well as the frame centres.

### Invalidate according to the decision that changed

| Edit | Earliest potentially affected state | What can still be used |
|---|---|---|
| Recolour the prop or change an unrelated light | No change to a world-space mechanical task | Motion and physical history, subject to a separate visual review |
| Change an unexpected drive outage at 72 | The event, if the controller had no earlier knowledge of it | The prior causal trajectory and a compatible checkpoint before the event |
| Let the planner anticipate that outage | The earliest planning decision allowed to use it, possibly frame 0 | Source keys and unaffected model data |
| Move B, change the clock or edit contact permissions | The first dependent planning interval | Previous result as a labelled comparison only |
| Change bind pose, collider, payload mass or starting preload | The first affected initialization or model state | Unchanged source assets after remapping and checks |
| Change only presentation retiming | The displayed clock and any presentation-dependent export | Original physical samples and event times |

A saved result must identify covered intervals and explicitly mark missing ranges. When a worker is interrupted halfway through the hold, playback can show the covered region as provisional. Holding the last available pose to fill the remainder would grant a possibly overloaded arm a fictitious success.

## 28.10 Choose a deployment route and protect the Blender session

The application boundary in §28.1 stays useful across several placements. The cost of changing placement should mostly fall on scheduling, installation, transport and recovery. The same model and take should still give the same physical question.

| Route | Execution model | Strength | Principal risk | Decision for this design |
|---|---|---|---|---|
| Offline file exchange | Capture a versioned shot. Run the standalone solver. Reopen a corresponding result | Best isolation for reproducing a discrepancy and running a batch without an open editor | Manual or delayed iteration, missing dependencies, stale file selection | Establish as the reference route and recovery path |
| External local process | The extension submits a complete shot or revision and receives timed preview ranges plus a final report | Keeps expensive planning outside the host. Shares a solver installation with standalone work | Startup cost, copying, protocol mismatch, cancellation and late results | First interactive integration to evaluate |
| Embedded numerical library | A compatible native component runs in Blender's process on copied numerical data | Can reduce boundary latency for short repeated operations | Binary compatibility, UI stalls, lifetime errors and failure inside the host process | Consider after profiling. Keep calls bounded and all Blender access in the host adapter |
| Background Blender process | A separate Blender session evaluates a saved scene for capture, verification or batch baking | Can evaluate Blender-specific dependencies without occupying the artist's current scene | Startup overhead, missing linked assets, different extension settings, unsaved editor changes | Useful for host-dependent capture and verification. The independent solver must still run without it |
| Blender-owned dynamics | The host advances a declared group and the integration observes or drives supported channels | Useful when a production scene must retain Blender's native effects | Different constraints, dynamics, observability and restart semantics | Qualify as a separate response model with its own tests |

Blender documents [background operation and ordered command-line arguments](https://docs.blender.org/manual/en/4.5/advanced/command_line/arguments.html). For a batch capture, record the exact scene revision, linked libraries, frame mapping and extension configuration. A saved file may not include an unsaved change visible in the artist's current session. Compare a few evaluated marker samples between foreground and background before accepting the capture.

### Threading and evaluation safety

Blender's [4.5 API cautions](https://docs.blender.org/api/4.5/info_gotcha.html) identify unsupported Python threading, and the [dedicated threading guidance](https://docs.blender.org/api/5.0/info_gotchas_threading.html) discusses crashes associated with persistent background Python threads. The [4.5 handler documentation](https://docs.blender.org/api/4.5/bpy.app.handlers.html) explains that the pre-change callback runs before evaluation of the new frame and the post-change callback after it. It warns that altering shared data during render can race with viewport access. [Application timers](https://docs.blender.org/api/4.5/bpy.app.timers.html) offer scheduled callbacks.

The following are proposed safety rules for the adapter.

* Keep Blender data access and mutations on a permitted host execution path. A worker receives copies of values. It cannot hold or dereference scene, mesh, pose or evaluated graph objects.
* Use a brief scheduled check or an explicit user refresh to receive completed work. A timer is a chance to do bounded host work. Its firing interval gives no guarantee about physical step spacing or latency.
* Never run an expensive solve inside a driver, draw callback or frame-change handler. Repeated evaluations may occur for a single frame. A post-evaluation mutation can trigger another evaluation.
* During rendering, prefer a completed Action or approved cache with all critical data already present. A render should not depend on a live worker racing to deliver the next pose.
* On undo, file change, extension disable, job cancellation or scene deletion, invalidate the pending request, release its host references and stop any associated polling. A late answer for an obsolete scene can remain available for diagnostics without changing the open scene.
* For embedded native computation, require an explicit threading and lifetime review for each platform. Calling a native library does not grant its worker threads permission to manipulate Blender data. Verify cancellation, unload and error handling under a busy viewport and a render.

### Estimate transfer cost before optimizing it

Use the [chapter 26](26-architecture.md) illustration of 100 bodies and 13 four-byte scalars per body per sample. Over this arm shot's 181 samples, a full 100-body history would be $181(100)(13)(4)=941{,}200$ bytes before metadata, contacts, alignment and compression. A geometry snapshot can be much larger. Send unchanged geometry once per revision and keep collision proxies distinct from the display mesh. A 32-bit preview representation need not be adequate for a restart checkpoint.

Measure separately the time to evaluate source frames, copy data, prepare the world, plan, simulate, transfer results, convert bone frames, evaluate the output rig and redraw. The sum along the critical path determines the wait for the first useful preview. A smooth replay at 60 fps measures cache presentation. It establishes no bound on time to recalculate after moving B. A native embedded solver offers little benefit if repeated evaluation of the production rig dominates the delay.

## 28.11 Package the integration for a specific Blender release

Blender's [extension manifest documentation](https://docs.blender.org/manual/en/4.5/advanced/extensions/getting_started.html) describes identity, version bounds and declared permissions. Its [wheel packaging guide](https://docs.blender.org/manual/en/4.5/advanced/extensions/python_wheels.html) and [extension build and validation tools](https://docs.blender.org/manual/en/4.5/advanced/command_line/extension_arguments.html) describe platform-specific dependencies and bundles. A development install on one workstation establishes little about another operating system or CPU.

| Packaging decision | Proposed first behaviour | Evidence required for release |
|---|---|---|
| Blender and adapter version | Qualify one exact Blender 4.5 LTS build and one adapter revision first | Clean install, enable, load, preview, cancel, save, reopen, disable and reinstall |
| Independent solver version | Report supported model, action, checkpoint and result revisions before a solve | Reject an incompatible job without damaging an approved take. Offer playback when its representation remains readable |
| Local files | Use an explicitly selected project location for portable history and a separate writable user area for disposable caches | Test a read-only application installation, relocated project and missing cache |
| External worker | For a studio pilot use a separately managed local solver installation or explicit offline exchange | A documented installation and repair path. Verify behaviour on machines where launch is unavailable |
| Embedded option | Bundle only compatible dependencies for each supported platform under an approved distribution plan | Confirm integration with Blender's own Python version, architecture, native dependencies and clean removal |
| Network | No remote service needed for the reference workflow | Solve with online access disabled. Show any future transfer as a separate operation |

For Blender's official extension repository, the [add-on guidelines](https://developer.blender.org/docs/handbook/extensions/addon_guidelines/) cover bundled dependencies, read-only installations and respecting online-access settings. [Blender's add-on guidance](https://docs.blender.org/manual/en/4.5/advanced/extensions/addons.html) explains local storage and access considerations. Avoid runtime installation of dependencies into Blender's environment. A separate local worker, its packaging and its launch mechanism need a distribution review for the actual deployment channel. This analysis establishes no marketplace approval.

**Version boundary.** Blender [4.4 introduced slotted Actions](https://developer.blender.org/docs/release_notes/4.4/animation_rigging/) and [changed the animation API](https://developer.blender.org/docs/release_notes/4.4/python_api/). The [5.0 API release notes](https://developer.blender.org/docs/release_notes/5.0/python_api/) describe removal of the legacy Action API. A 4.5 integration that only sees curves in the first slot can pass a one-object test and lose the payload on a multi-object take. Address the intended Action, slot, strip and channel group explicitly. Blender's [4.5 Action channel-bag reference](https://docs.blender.org/api/4.5/bpy.types.ActionChannelbag.html) associates a collection of curves with a slot. Test 5.x as a separately qualified host, including file migration, Action assignment and exporter behaviour.

## 28.12 Bake an approved take without deleting its explanation

The word *bake* is overloaded. Blender can store [native rigid-body simulation results](https://docs.blender.org/manual/en/4.5/physics/rigid_body/world.html), [convert rigid motion to keys](https://docs.blender.org/manual/en/4.5/physics/rigid_body/tips.html) and [bake evaluated Actions](https://docs.blender.org/manual/en/4.5/editors/nla/editing/strip.html). ActionFigure can separately save the state and evidence of its own solve. Choose the product the recipient needs.

### Two practical ways to create an Action

**Direct reconstruction from a cached take.** Use §28.4 to convert accepted world poses to local channels on a clean output skeleton. Use parent poses from the same time. Keep rotation representations continuous, retain winding information where required, and include the root, prop and auxiliary transforms needed by the destination. This route can select nonuniform sample times around a catch or failure. Verify whether each subsequent host and export path retains those times.

**Visual bake from an evaluated output rig.** When the preview includes approved downstream Blender constraints or visual corrections, sample the final evaluated motion on a disposable copy. Blender's [Bake Action settings](https://docs.blender.org/api/4.5/bpy.ops.nla.html) distinguish visual keying, pose and object channels, selected bones, removal of constraints, overwriting a current Action and curve cleanup. A selected-bones-only pass can omit a needed parent. A pose-only pass can omit a moving armature object or prop. Clearing constraints can damage an artist's rig. Choose targets and cleanup on a copy and retain the source intact.

### Publication checks

1. Record which take, scene time range, rate, result revision and physical owner are being baked. Refuse to publish a provisional range as an accepted full motion.
2. Create a new output Action with explicit target assignments. A useful test contains an armature, an independently moving prop and a shape correction. Verify the affected data-blocks and slots individually.
3. Remove duplicate motion influences from the output copy. A parent, constraint, NLA strip or live controller that still applies the old transformation can corrupt an otherwise correct bake.
4. Sample endpoints and sensitive intervals. Inspect the elbow reversal near frame 23.66, the maximum hand speed at 30, entry to the hold at 60 and the chosen event side at 72. Preserve precise physical events separately if the animation representation has only one value at that time.
5. Reopen or re-evaluate with the preview mechanism disabled. Read back the world grip, elbow, hand orientation, load centre and selected skin points. Compare before and after key reduction. A smooth-looking wrist curve can still move the grip through a wall.
6. Preserve the authored source, the approved evaluated motion and its physical evidence together. A later manual edit of the baked elbow is a new authored version. Revalidate support and effort before reusing the prior physical claims.

### Export for the actual recipient

For an animation-only handoff, the [baked skeleton profile](32-baked-animation.md) governs. Export the selected take on the destination hierarchy without the character mesh. The additional routes below cover other production needs.

| Destination | Blender route and documented issue | Test that matters |
|---|---|---|
| Another Blender artist | Retain the source controls and an approved Action with valid [slot assignments](https://docs.blender.org/manual/en/4.5/animation/actions.html) | Play without a solver. Then restore the project history, alter the deadline and obtain a new result with the original take untouched |
| Skeletal clip through glTF or GLB | Blender's [glTF exporter](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html) has distinct animation modes, grouping and sampling. Slotted Actions affect merging | Import into an empty scene and the intended engine. Check clip count, target assignments, prop alignment, sample times, root placement and corrective shapes |
| FBX production route | The [FBX guide](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_fbx.html) describes baking animation and the absence of the original constraints in the output | Inspect axis conversions, skeleton hierarchy, selected takes and the resulting world grip. A receiving rig may add its own retargeting |
| High-detail cloth or deformation | An [Alembic cache](https://docs.blender.org/manual/en/4.5/files/import_export/alembic.html) can carry evaluated geometry | Inspect sampling, surface correspondence, penetration and attachment motion. Keep solver state separately for revisions |
| Interactive runtime | Use a tested visible asset route plus a physical companion and a separately qualified receiving model | Switch authority at a named time and perturb the load. See [continued interaction](23-interchange.md), [game hosts](29-game-hosts.md) and [standalone delivery](30-standalone.md) |

Check the clip on its recipient's actual clock with the intended import, compression and root-motion settings. A Blender-only re-import checks one round trip. Engine playback adds another evaluation stack and another set of possible losses.

## 28.13 Acceptance tests for a Blender adapter

Treat these as proposed experiments. The numbers below are analytic targets for the controlled examples. Specify tolerances for pose, force, event time, convergence and performance before measuring a particular build. Keep physical-model error, host reconstruction error and export error separate.

| Trial | Intervention | Expected evidence | Failure usually implicates |
|---|---|---|---|
| Independent replay | Close Blender and solve the captured arm with the same numerical profile | Same task, elbow branch, limits and reference values within numerical tolerance | A hidden dependency on host selection, a driver, clock or missing collider |
| Frame and scale | Repeat the rotated-and-translated fixture of §28.4 with an equivalent unit representation | Grip ends at $(2,-0.45,1.40)$ m. Ideal joint moments agree | Missing object transform, bone roll, unit conversion or double root motion |
| Two 40-frame versions | Use the same keys with symmetric and early timing | Predicted elbow peaks near 7.903 and 8.780 N m. The early profile fails first around frame 2.67 | Lost graph role, wrong curve, retime applied twice or display-only sampling |
| Authority | Introduce an IK grip pin on the output and repeat the overload | Detect or explicitly account for the extra support. The measured pose alone cannot certify capacity | Two owners of the same hand axis |
| Strength step | At frame 72 reduce only the positive shoulder capacity to 90% | Net limit 13.0 N m against the 13.32525 N m hold. No pose or velocity jump caused by the key alone | Scaling the entire net torque instead of the positive cable, wrong interpolation or hidden support |
| Separate door fixture | At frame 84 reduce the door extensor to 50% | Requested 30 N and static limit 20 N remain distinct. Record actual response only if measured | Force and capacity confused, wrong lever, lost event or a stale graph |
| History | Seek across a yielded strap's loading loop and reload at 10 mm | [Chapter 16](16-condition.md) predicts 50 N after the 30 mm excursion and 200 N for a fresh strap | A pose-only seek discarded permanent set |
| Evaluation lifetime | Switch scenes, undo the edit, delete the preview or cancel while a solve is pending | No previous result writes into another take. Last approved clip remains available | Stale host references or missing revision checks |
| Playback and render | Render a subset in a different order and compare identical physical times | Same accepted samples and event sides. No dependence on the number of viewport callbacks | Advancing physics during display, incomplete cache or callback races |
| Multi-object bake | Bake the armature, load and one corrective channel, save, reopen and re-import | Every intended channel stays paired with the correct target and time | Wrong Action slot, omitted object channel, duplicate constraint or export grouping |
| Missing service | Open with the worker absent and its history unavailable | Approved clip plays. Physical diagnostics and restart explain precisely what is missing | Presentation unnecessarily depends on the solver installation |

For the world grip, one useful reconstruction measure at a set of test times $\mathcal T$ is

$$
e_{\rm host}=\max_{t\in\mathcal T}\|H_{\rm evaluated}(t)-H_{\rm returned}(t)\|.
$$

Compare this with the physical tracking residual $\|H_{\rm returned}-H_{\rm target}\|$ when the returned sample is a rollout, and with the export residual $\|H_{\rm recipient}-H_{\rm evaluated}\|$ at aligned times and in common units. If a weakened arm genuinely sags 20 mm and the Blender adapter reproduces that sag to 0.2 mm, the adapter may be accurate while the physical task fails. If an IK constraint erases the sag, a perfect match to the target can reveal a bad adapter.

**Decision for the first trial.** Demonstrate the loaded arm, the retimed elbow overload and one condition change from one captured project in both Blender and standalone. Verify a clean Action after reopening with the worker absent. Then test responding contact with the door and a production rig. Those experiments separately expose the cost of data conversion, physical prediction, constraint ownership and final delivery. [Chapter 31](31-validation.md) places them in the wider validation plan.

[Back to architecture](26-architecture.md) · [Continue to game hosts](29-game-hosts.md) · [Master design](README.md)

## 28.14 How optional real-time preview fits the animation plug-in

The animator should be able to stay inside Blender for the ordinary job. Select a rig, place a goal, key intent and capacity curves, inspect predicted effort, run a take and commit an approved result as a new Action. A separate solver process may perform the calculation. The artist should not have to operate a second editor or manually exchange files between adjustments.

| Mode exposed in the plug-in | What changes while the artist works | What must remain trustworthy |
|---|---|---|
| Pose and trajectory preview | A dragged grip or timing key immediately updates the reference path and reach warnings where possible | Mark geometrical or inverse-dynamics estimates as provisional. An achievable pose still needs a physical rollout |
| Solve and scrub | Evaluate a range, cache the result, play it forward or inspect any frame | A redraw or scrub reuses accepted motion. The same time and event side give the same result |
| Optional live preview | Advance a running physical state while the artist moves a target or disturbs a prop | Display the last accepted physical time, responsiveness and differences from final settings. Distinguish a live response from cache playback |
| Approve and bake | Capture the approved result into a new Action and verify it on the intended armature | The Action plays with the solver disabled. Preserve the original rig and controls for revisions |

**Live direction and timeline editing have different clocks.** If the artist moves the grip while playing, offer an explicit recording of the changing target against physical time. When the artist stops, preserve the observed take and the recorded input as distinct alternatives. Replaying an input with a different solver profile can change the result. If the artist edits an earlier key, stop or branch the live preview, restore compatible state and recompute the affected interval. A backward seek is an editing operation.

**If the solver falls behind**, show the age of the preview and allow the animator to inspect a completed cache or wait for a full solve. A display at 60 fps can still show an old hand pose. Qualify live preview by measuring the time from a target change to a corresponding physical pose, missed inputs, and the drift from a full-quality solve at identical recorded inputs. Do not require real-time performance for a valid animation bake. Do not advertise cached playback as live physical interaction.

**Acceptance.** The plug-in meets its basic purpose when the loaded arm can be directed, revised, inspected and baked in Blender, then reopened and played without the solver. A separate optional test moves the target unpredictably while playback is running and checks that a new feasible response is calculated. For export outside Blender, apply the [animation-only delivery rules](32-baked-animation.md).

[Master design](README.md) · [Standalone workflow](30-standalone.md)
