# 54 · Rig Designer — import a rig or create one

[Master design](README.md) · [Custom skeletons](13-rig.md) · [Standalone application](30-standalone.md) · [Placement controls](53-placement-controls.md) · [Quadruped movements](55-quadruped-movements.md) · [Quadruped layout](56-quadruped-design.md)

**The proposed Designer starts with two equal choices, Import rig and Create rig.** Either can lead to a fully editable, skeleton-only project. A mesh can arrive first as a reference, arrive later for binding, or never arrive. The designer's job is to establish what can move, what can push or pull, and what must remain compatible with the receiving skeleton. The animator's job is to direct performances using that design. One person can do both.

This chapter specifies a product design. The file formats and other applications cited below are references for existing concepts. The workflows, limits and acceptance tests proposed here have yet to be implemented and tested in ActionFigure.

## 54.1 What the artist sees first

The two choices below are for artists working on the rig. A prepared character can open straight into [directing a performance](60-directing-motion.md). A missing mass or muscle path limits what can be checked physically. It should not prevent setting keys, exploring spacing or exporting an authored take on a valid skeleton.

| Starting point | First operation | First meaningful preview |
|---|---|---|
| Existing skinned character | **Import rig** and select the skeleton, rest or bind reference, optional geometry and clips | Original appearance, with one joint rotated and then restored to expose a mapping error |
| Bare armature | **Import rig** and confirm axes, units, parentage and output skeleton | Joint centres, frames, stick lines, limits and reachable points |
| Mesh or concept drawing | **Create rig** with the surface or drawing as a reference | Place a trunk and draw the first leg in two views. Show which depth measurements remain assumptions |
| Blank project | **Create rig** and choose free assembly or a template | A root frame, a scale ruler and a first moving segment |
| Physical model or previous project | Inspect the source bodies, joint freedoms, routes and units before accepting any conversion | Reproduce one known pose and static load. Flag unsupported laws or paths |

The first screen should offer a **mechanism preview** without a skin. A quadruped designer can check foot motion, tendon excursion and load transfer long before painting a single vertex.

Suggested persistent work areas are **Structure**, **Physics**, **Muscles**, **Movements** and **Review**. The viewport displays the selected representation with optional overlays. A tree selects named parts and their counterparts. An inspector edits values in physical units. The timeline switches between takes. A results pane links every failure to a body, path, movement and instant. A hand-edited joint must be as editable as an imported one.

## 54.2 The records that must stay separate

| Record | Stored facts | What breaks if it is conflated with another record |
|---|---|---|
| Source and delivery skeleton | Stable identities, parent order, local rest transforms, bind information when present, root convention, reference clip and export target | Rebuilding a physical joint silently changes the recipient's bind pose |
| Physical mechanism | Bodies, centres of mass, inertia tensors, shapes, joints, frames, coordinate signs, stops, loop constraints, material and contact sites | A twist helper acquires independent mass or ground support |
| Surface mapping | Skin weights, mesh and body bindings, deform helpers, corrective shapes and visual muscle bulges | A heavily weighted bone becomes stronger because it influences more vertices |
| Transmission and tissue | Physical route, attachment frames, guides, length law, slack, activation, strength, passive behaviour and damage | Changing a bulge changes the force applied to a joint |
| Required actions | Motion ranges, timing, loads, surfaces, allowed failure cases, tolerances, priorities and initial state | A layout optimised for an unloaded walk is implicitly approved for a loaded landing |
| Take and evaluation | Keys, overrides, selected scenario, initial physical state, actual motion, diagnostics and solver settings | A target curve is mistaken for achieved motion |
| Publication | Version of skeleton, physical design, take, remapping, coordinate conversion and validation report | A compatible-looking skeleton receives animation in a different rest frame |

In a typical quadruped a thigh, two twist helpers and a control shape might correspond to one physical segment. A shoulder blade might instead need an extra moving physical frame. A rigid paw may have several named sole sites. Make these mappings visible. Count independent pulls, independent commands, visual muscle objects, rigid bodies, degrees of freedom and deform bones separately. See [how to count a muscle](51-muscle-placement.md).

## 54.3 Import rig, step by step

1. **Inventory the file without altering it.** List candidate characters, roots, skins, joint nodes, control nodes, animation takes, local conventions, bind references, extra transforms and unavailable dependencies. Preserve the source version. Let the artist select a subset.
2. **Confirm space and time.** Show up, forward, left, handedness, scale, scene frame rate and units. Measure a known length. A 30 cm upper segment must appear as 0.30 m internally. Convert angular units and inertia units separately. A scale applied to mesh vertices alone leaves every muscle moment arm wrong.
3. **Reconstruct a reference pose.** Keep source rest, skin bind, first animation sample and intended physical neutral as distinct choices. Rebuild world transforms in parent order. Show discrepancies at selected landmarks. Identify negative scales, shear, nonuniform scales and missing or ambiguous parents. A general affine transform cannot be used directly as a rigid-body rotation.
4. **Classify nodes.** Proposed roles include carrier, physical joint or segment, deform helper, attachment marker, control, collision proxy, external prop and ignored reference. Ask the artist to resolve ambiguity through a side-by-side motion preview. A static name match cannot determine a constraint or a joint axis.
5. **Bind the mechanism.** Fit joint frames to landmarks, author degrees of freedom and stops, add mass properties, collision geometry, paw surfaces, passive elements and routes. Retain explicit evidence labels such as imported, measured, inferred, template and manually set. The artist can lock any accepted property.
6. **Exercise one coordinate at a time.** Preview a small positive rotation, its negative and return. Highlight the affected output bones, paw displacement, route shortening, stop margin and any unintended collision. Repeat on the mirrored side. Then play a reference clip and inspect mapping residuals.
7. **Create a baseline revision.** Preserve the original skin and output hierarchy. Missing physical properties can stay unresolved during visual inspection. A numerical capability report must list or resolve every property on which it depends.

In [glTF 2.0, Skins](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skins) a skin identifies an ordered set of joints and may supply inverse bind matrices. Vertex joint indices refer to that order. Omitted inverse bind matrices have the specification's identity default. Preserve non-joint ancestors that affect transforms. Animation channels are described separately in [glTF, Animations](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#animations). Neither a vertex weight nor an animated transform identifies the actuator responsible for it.

For native Blender rigs, distinguish editable armature data from a dependency-graph-evaluated pose, as discussed in [chapter 28](28-blender-host.md). Receive a reference bake when constraints or custom drivers cannot be transferred faithfully. For physical sources, preserve original semantics and explicitly report conversion losses. A named spring or motor in two formats need not share a rest law, activation law or frame convention. See the [physical exchange scope](30-standalone.md) and [MuJoCo model semantics](https://mujoco.readthedocs.io/en/stable/XMLreference.html#tendon-spatial).

**Proposed file choices.** For the initial profiles, use glTF or GLB to bring in compatible nodes, skins and motion, FBX for a qualified source hierarchy and selected take, or BVH for skeletal motion needing scale and rest alignment. Use the Blender adapter for an armature still dependent on the scene. Use a native project to preserve the complete editable design. See the [format-by-format input and output matrix](30-standalone.md) for the limits of each proposal. An import report should show which items arrived directly, which were evaluated to samples, which were approximated, and which could not be represented.

## 54.4 Create rig, step by step

1. **Set the scene.** Choose metres or an authoring unit, ground plane, gravity, forward direction, mirror plane and a root motion policy. A world reference node need not be a physical body. Give the trunk a free base when it must jump.
2. **Place landmarks.** Draw a point, draw a segment, extrude the next link, fork a branch, copy a limb, mirror or rotate a group. Support precise coordinates, length locks, endpoint snapping, orthographic views, surface snapping and free offsets from a parent. A drawn line locates endpoints but leaves twist about the line undetermined. Use a second direction or explicit roll handle.
3. **Choose joint mechanics.** Select fixed, hinge, slider, ball or a coupled set. Define the parent and child frames, positive direction, neutral position, hard stops, soft approach to a stop and allowed twist. Close a mechanism with an explicit constraint and check compatible motion. Avoid encoding a closed loop as a cyclic scene hierarchy.
4. **Add physical properties.** Set mass and local centre, estimate an inertia tensor from a documented proxy when necessary, select collision layers and self-contact exclusions, mark ground-contact sites and choose materials. Check total mass, positive principal inertias and physical triangle inequalities for a finite rigid body. A deliberately massless analytical link must be identified and handled by a compatible reduction.
5. **Design the actuators.** Draw a path from a body-local origin through guide sites or wraps to an insertion. Alternatively draw permitted regions and let the action tests propose paths. Show signed leverage and limits while the artist drags. Include passive ligaments, driven pull-only elements, bidirectional actuators and passive springs as distinct choices.
6. **Establish an export hierarchy.** Generate one from approved frames or map onto a recipient's existing skeleton. Optionally attach a reference mesh, bind it and inspect deformation. Saving a new skeleton with its rest pose is a separate deliverable when the recipient does not yet own it.
7. **Build tests before committing.** Restore neutral, sweep each coordinate, support the weight, lift one paw, preview a full cycle, evaluate required actions, review the first failure and save the approved revision.

The interaction model borrows familiar operations from [Blender bone structure](https://docs.blender.org/manual/en/4.5/animation/armatures/bones/structure.html) and [bone parenting](https://docs.blender.org/manual/en/latest/animation/armatures/bones/editing/parenting.html). The distinction between dragging path points and editing force properties is also visible in the [OpenSim Muscle Editor](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090145).

## 54.5 How a drawn or imported rig becomes a physical frame

Let $G_j$ map coordinates from bone $j$ into world space, $L_j$ be its parent-local transform and $B_i$ the world pose of a corresponding rigid body. Superscript $0$ identifies the common calibrated pose. For a rigid mapping with a fixed offset,

$$
G_j=G_{\mathrm{parent}(j)}L_j,\qquad
C_{ij}=(B_i^0)^{-1}G_j^0,\qquad
\widehat G_j(t)=B_i(t)C_{ij},\qquad
\widehat L_j(t)=\widehat G_{\mathrm{parent}(j)}(t)^{-1}\widehat G_j(t).
$$

At rest this returns the authored reference exactly, up to numerical and conversion error. A helper that distributes twist needs its own reconstruction rule. A locked recipient with different segment lengths may require retargeting with foot constraints. Verify in the destination after sampling and compression. See [rigid transformations](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/) and [delivery checks](32-baked-animation.md).

For two points $a,b$ on a new segment, take $e_1=(b-a)/\|b-a\|$. Select a nonparallel reference $d$ and set

$$
e_2=\frac{d-(d^Te_1)e_1}{\|d-(d^Te_1)e_1\|},\qquad e_3=e_1\times e_2.
$$

Reject zero length or a nearly parallel reference before normalising. The three columns supply one proper orthonormal frame. Convert its bone axis to the receiver's convention. Mirroring with a reflection $S$ has determinant $-1$. Reflect locations and rebuild a right-handed frame. An axial rotation vector transforms as $\det(S)S\omega$ under an orthogonal reflection. Recheck limits, positive torque and directional labels rather than copying signs by eye.

For an attachment with body-local coordinates $p_i$, world position is $x_i=R_i p_i+t_i$. A fixed guide on a moving bone is fixed only in that bone's frame. Moving it in the viewport changes $p_i$. Hold its local coordinates when playing animation unless the design explicitly supplies a sliding mechanism. This prevents a world-space guide from acting as a hidden external support in flight.

## 54.6 Build the same quadruped both ways

For a second, articulated template see [the 20-body quadruped](57-quadruped-3d.md). Its raised ankles change the reference knee positions. Select the intended model before fitting any routes.

Use the fictional 40 kg test body from [chapter 55](55-quadruped-movements.md). Axes are $X$ forward, $Y$ left and $Z$ up. Place the body centre at $(0,0,0.45)$ m. Define $\sigma=+1$ for fore and $-1$ for hind, $\eta=+1$ for left and $-1$ for right. For each leg the following points in metres create the specified neutral posture.

$$
\begin{aligned}
H&=(0.40\sigma,\,0.18\eta,\,0.45),\\
K&=(0.40\sigma-\sigma\sqrt{0.30^2-0.225^2},\,0.18\eta,\,0.225),\\
P&=(0.40\sigma,\,0.18\eta,\,0).
\end{aligned}
$$

The offset under the square root is approximately 0.19843 m. Each segment has length 0.30 m. $H$ denotes the upper pivot, $K$ the middle pivot and $P$ the paw contact. These names cover a shoulder and elbow in front and a hip and knee behind. This example omits a separately articulated wrist, ankle and toes.

**From scratch.** Draw $H,K,P$ on the front left. Use a sagittal hinge at each pivot. Duplicate the assembly across the midline, then create the hind pair with the fold reversed. Display the initial joint angles and all four paw contacts. Use the declared reduced inertias and rest springs only for the analytical trial. For a production three-dimensional trial give the bodies physical volumes and mass properties and rerun the design.

**From import.** Mark the same twelve landmarks on the evaluated reference. Compare their distances, fold directions and joint freedoms against the above template. If the incoming rig has an ankle or a sliding shoulder, choose to retain it, lock it for this test or map it through a specified reconstruction rule. Preserve the imported output bones. An extra free coordinate changes the required muscle analysis.

**Parity check.** If both workflows yield the same physical parameters and reference frames, test equal world paw positions, the same small positive rotation response, equal route length changes, equal static support and identical load histories within declared tolerances. If only the skin differs, the physical test should remain unchanged unless mass or collision estimation explicitly depends on the skin. This is a proposed acceptance test, not a completed file round trip.

## 54.7 How the artist chooses and adjusts muscle placement

| Viewport action | What is fixed | What the design review recalculates |
|---|---|---|
| Paint an origin patch on the carrier and insertion patch on the lower link | Permitted regions in body coordinates | Candidate lines, length extrema, moment arms and exposure |
| Draw a guide on the upper segment | Guide owner and location or allowed surface | Forces on that segment, direction changes and possible intersections |
| Set wrap radius and side | Guide axis, material and allowed branch | Signed leverage, wrap angles, transitions and available room |
| Mirror a route | Symmetry relation and naming convention | Resulting action in each limb's own coordinate frame |
| Link two visible strands | Shared excitation, shared tension or independent drives as chosen | Actual count, coupling, transmitted work and loss after rupture |
| Pin a path or freeze an actuator | Only the selected geometry or parameter | Best alternative layout respecting the lock |
| Paint forbidden space around a joint, organ or prop | Minimum clearance including path radius | Swept clearance over poses and active contact states |
| Add a tear or weakness test | Which component fails, when and how | Surviving directions, load redistribution and attainable tasks |

For a massless frictionless taut route with consecutive sites $x_j$ and no wraps, $\ell=\sum_j\|x_{j+1}-x_j\|$. Include surface arc lengths and solve for admissible tangencies on a wrapped path. At an ideal intermediate guide the two outgoing cable directions $\hat t_1,\hat t_2$ pull the guide with $T(\hat t_1+\hat t_2)$. The mount can be heavily loaded even when joint torque is small. Resolve the guide reactions for structural checks. Avoid adding them a second time to a generalized torque already computed by virtual work.

Show a colour for shortening, lengthening or zero leverage, an arrow for positive generalized torque and a plot of $-\partial\ell/\partial q_j$ across the intended range. Flag discontinuous branch changes, slack, self-intersection and near-zero leverage at a critical pose. Independently perturb the coordinate and compare the predicted length change against the geometric one. The assumptions behind this derivative matter for moving points and coupled coordinates, as described by [Sherman, Seth and Delp](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/).

## 54.8 Editing, revision and delivery

**What can be animated?** The base design owns the rest frames, available paths and capacity model. A take owns motion, contacts, permitted excitation overrides, load changes, environmental conditions and damage history. A moving anchor, morphing limb or changing rest length can be keyframed only when its mechanism and energy source are explicitly represented. A change to installed anatomy creates a new design revision with a visible comparison against the old take.

**What happens on reimport?** Match stable source identities first. Retain a renamed joint when the identity and frame agree. Highlight moved parents, altered rest transforms, split bones, removed guide owners and changed scales. Offer to keep body-local offsets or reproject from a saved reference pose. Preview both before transferring keys. Preserve unresolved events instead of silently attaching a rupture to another muscle. Invalidate the affected clearance, torque, recruitment and export tests.

**What is shared?** The host-independent core owns model evaluation, design scoring, state evolution and diagnostics. The application coordinates project revisions, authoring, comparisons and bake requests. Host adapters translate frames, events, geometry and samples. This follows [the existing architecture](26-architecture.md).

| Workflow | Authoring boundary | Delivery boundary |
|---|---|---|
| Standalone | Full import and creation, including skeleton-only projects, physical fitting, route search and shot editing | Save the editable design. Publish the skeleton separately if new, then the [baked skeletal animation](32-baked-animation.md) |
| Blender | Work from a chosen armature or build a new one. Preserve source controls and return a separate take. Choose one writer per transform | Validate a new Action on the agreed output bones. Live preview remains optional |
| Godot and Unreal | Prepare or import a validated physical asset in an editor. Keep expensive topology search outside gameplay | Use an ordinary clip for playback, or an approved runtime asset with state, contact policy, limits and measured update cost for live response |

A baked clip carries realized motion. It cannot by itself reproduce a force controller, a damaged attachment or a decision about whether to step. A newly created skeleton requires a matching receiving hierarchy or explicit retargeting. The proposed handoff details are in [Blender](28-blender-host.md), [game hosts](29-game-hosts.md) and [standalone](30-standalone.md).

## 54.9 Acceptance criteria for the first usable Designer

- Assemble the quadruped from blank space and from a corresponding rig. Preserve the input when saving a revision. Recover the calibrated pose after a joint excursion and verify export local frames.
- Import an armature with a helper chain and demonstrate that it adds no unintended physical mass. Change a mesh weight and verify that the mechanism remains unchanged.
- Reverse an axis, remove a guide owner and introduce a tenfold scale error in separate trials. The review must localise each problem before claiming a valid layout.
- Evaluate one saved physical design against the walk, aerial trot and jump. Compare the best layout with a 60 mm travel restriction. Show the limiting pose, pull, commanded force, excursion and alternative.
- Pin the original routes and weaken one actuator. Make the first failed requirement visible. Require separate approval before moving an anchor or revising a locked contact.
- Reopen the project, reproduce the recorded result and compare a baked take in each intended recipient. Report tolerances, source versions, conversion losses and unavailable checks.

Continue to [the three physical tests](55-quadruped-movements.md) to calculate demand, then [the layout search and animator controls](56-quadruped-design.md) to turn it into a design decision.
