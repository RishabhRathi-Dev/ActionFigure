# 29 · Running the same physical action in Godot and Unreal

[Master design](README.md) · [Ports and adapters](26-architecture.md) · [Solver](27-solver.md) · [Blender host](28-blender-host.md) · [Standalone](30-standalone.md) · [Validation](31-validation.md) · [Native and independent physics](35-runtime-choice.md)

**Scope of this chapter.** The [proposed initial delivery](40-baked-scope.md) treats both games as clip destinations. This chapter covers the additional work required for live interaction. Compare the [single MuJoCo deployment](39-mujoco-everywhere.md) with the [host-owned alternatives](35-runtime-choice.md) using the [physical comparison protocol](38-consistency.md).

**Full product requirement.** Godot and Unreal each need a live gameplay integration. Section 29.9 walks through an unannounced event during play. The [baked animation file](32-baked-animation.md) is a separate standalone output and a useful baseline for testing the receiving skeleton. Clip playback alone cannot satisfy the live requirement.

A player knocks a tool out of the character's hand halfway through a lift. Before contact, both engines can display exactly the same hand path. At contact, someone has to decide whether the grip holds, how much momentum the arm receives and where the tool goes. **Which system owns that decision?** This question determines which parts of ActionFigure can run unchanged in a game.

The evaluation below uses **Godot 4.6** and **Unreal Engine 5.6** as documentation baselines. Links identify documented host behaviour. The adapter boundaries, delivery choices and tests are proposed designs. The numerical examples are predictions for stated models. No plugin, packaged game, measured latency or cross-engine replay is claimed.

## 29.1 What the game actually needs to load

Keep the [ActionFigure project](26-architecture.md) as the editable source. A game may only need an approved clip, a smaller playable version of the physical model, or both. A **physical companion** supplies meaning that the visual asset cannot reliably convey, such as the calibrated grip, the actuator affected by a limit, the time of a release, or the condition at a continuation point. It must identify the exact model and take to which it applies. A mismatched companion could attach the right-looking hand to the wrong centre of mass.

| Delivery | What is active in the game | What the artist can expect when the player intervenes |
|---|---|---|
| Baked | The host evaluates the approved animation and prop tracks. Ordinary visual playback can omit the solver entirely. | The performance stays on its path. Any ability to push other bodies comes from a separately declared collision representation. |
| Live, core-authoritative | ActionFigure advances the designated bodies, actuators, constraints and contacts. The host supplies input and environment observations and displays the state. | Changes to the represented world can change the outcome. An unrepresented game object cannot exert a physical reaction. |
| Live, host-authoritative | ActionFigure plans, evaluates condition and proposes controls. The host integrates bodies and resolves contact. | The action participates in host physics. Its measured result must be assessed under that host's dynamics. |
| Hybrid | Ownership changes at a defined physical event, or separate parts of a scene interact through an explicit boundary. | A baked approach can lead into a live catch. The first live pose, velocity, load and condition must be compatible. |

**Recorded-world replay** answers another question. Supply the chosen solver with recorded environment geometry, motion and inputs at their original times. This can isolate adapter sampling errors from solver differences. A moving obstacle whose trajectory is prescribed by that recording cannot recoil differently in response to an edited throw. To study that counterfactual, put the obstacle and its dynamics back into the active solve. A recording of hand poses alone cannot do it.

### Ports in terms an engine team can test

In the proposed [hexagonal design](26-architecture.md), the game calls inward to start a take, request a goal, change a condition, advance to an agreed time or restore a checkpoint. The application defines what information it needs from the outside. Adapters translate host objects into those meanings.

| Boundary | Information crossing it | Responsibility that remains in the adapter |
|---|---|---|
| Action and clock | Which figure, goal, changed limit, effective physical time and prior take revision | Resolve scene instances and player input, distinguish pause, seek, retry and real elapsed time |
| World observation | Shapes, material assumptions, pose, velocity at a point, time interval and validity of observations | Inspect the host world at a legal time. State whether a sweep accounts for initial overlap, rotation and moving obstacles |
| Dynamics, when the host owns it | Permitted motor action or external load going out, observed state, reactions and elapsed time coming back | Apply each command once in the correct units and phase. Report missing observations explicitly |
| Presentation and review | Final body poses, attachment frames, condition, contact events, requests and measured results | Map bones, choose interpolation, update visuals and route gameplay events without rerunning the solve |

A host that can answer a line trace can support a sight check. It has yet to establish clearance of a spinning box. A host that supplies only an overlap notification can mark contact as observed. It cannot infer the contact impulse from that notification alone. Capability limits should reach the animator before a take is labelled interactive.

## 29.2 One physical interaction needs one consistent response

Consider the [horizontal catch in chapter 5](05-forces-props.md). A 2 kg prop travels at 4 m/s toward a free 6 kg receiver at rest. Assume a central perfectly inelastic capture, no rotation and negligible external horizontal impulse. The coupled solution follows from [momentum balance](01-mechanics.md),

$$
v^+=\frac{2(4)+6(0)}{2+6}=1\ {\rm m/s},\qquad
J_{\rm prop}=2(1-4)=-6\ {\rm N\,s},\qquad
J_{\rm receiver}=+6\ {\rm N\,s}.
$$

Now let two independent solvers each see the other body as a prescribed moving surface. Each removes relative speed against the **old** surface velocity. The prop sees a stationary wall and stops. The receiver sees a surface moving at 4 m/s and accelerates to 4 m/s. Combining those two answers gives

| Check | Before capture | Coupled solution | Two independent prescribed surfaces |
|---|---:|---:|---:|
| Total horizontal momentum | 8 kg m/s | 8 kg m/s | 24 kg m/s |
| Kinetic energy | 16 J | 4 J | 48 J |
| Relative speed after capture | — | 0 m/s | 4 m/s |

The two prescriptions secretly supply a net 16 N s and increase kinetic energy by 32 J. Both local calculations obey their own boundary conditions. Together they describe a different system. This is a constructed failure case, independent of the engine brand.

**Recommended boundary.** Keep the arm, gripped object and any freely responding target in one coupled solve while their reaction matters. A fully prescribed platform is a valid one-way boundary if the omitted reaction belongs to an external mechanism. Two-way coupling across solvers needs agreement on contact time, effective mass, directions, constraints and the **same** exchanged impulse. Correcting the momentum total after the fact can leave penetration, rotation and energy wrong. [Chapter 3](03-simulation.md) derives the contact calculation with angular response. [Chapter 27](27-solver.md) examines partitioned solves.

## 29.3 Calibrate the skeleton before judging the physics

The [coordinate derivation](07-game-engines.md) gives a specific alignment from guide metres, +X travel, +Y left and +Z up. Godot uses a [right-handed basis with −Z camera forward](https://docs.godotengine.org/en/4.6/classes/class_basis.html) in a [metric scene](https://docs.godotengine.org/en/4.6/tutorials/3d/introduction_to_3d.html). Unreal documents a [left-handed, Z-up world](https://dev.epicgames.com/documentation/en-us/unreal-engine/coordinate-system-and-spaces-in-unreal-engine?application_version=5.6) and [centimetre distances](https://dev.epicgames.com/documentation/en-us/unreal-engine/units-of-measurement-in-unreal-engine?application_version=5.6). Use the following as **world marker tests** with coincident origins. An imported asset may already have a facing correction.

| Physical landmark | Guide, m | Godot gameplay alignment, m | Unreal alignment, cm |
|---|---|---|---|
| Mapping | $(x,y,z)$ | $(-y,z,-x)$ | $100(x,-y,z)$ |
| [Loaded grip](25-arm-workflow.md), frame 0 | (0.35, 0, 1.10) | (0, 1.10, −0.35) | (35, 0, 110) |
| Grip, frame 60 | (0.55, 0, 1.40) | (0, 1.40, −0.55) | (55, 0, 140) |
| Wrist, frame 60 | (0.45, 0, 1.40) | (0, 1.40, −0.45) | (45, 0, 140) |
| Extra marker 5 cm to the left of the final grip | (0.55, 0.05, 1.40) | (−0.05, 1.40, −0.55) | (55, −5, 140) |

The first three landmarks alone cannot reveal whether the lateral axis was reversed. Using the grip target as the wrist target would move the wrist 100 mm too far and change [the inverse kinematics and joint moments](14-arm.md).

### One body to one bone, then the exceptions

After conversion to **one common host frame**, let $T^A_B$ map points in frame B into A. Let $W$ be world, $S$ the skeleton or mesh component, $B$ a physical body at COM, $j$ a displayed bone and $p$ its parent. For a rigid association with a fixed calibrated offset, the bind pose gives

$$
T^B_j=(T^W_{B,0})^{-1}T^W_{j,0},\qquad
T^S_j=(T^W_S)^{-1}T^W_B T^B_j,\qquad
T^p_j=(T^S_p)^{-1}T^S_j .
$$

These follow from [rigid transform composition](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/). They express the same pose in different frames. A root with no parent uses the skeleton frame for this calculation. Reconstruct the visible grip through the entire hierarchy and compare it with the physical marker. Rotating the character and translating the parent by several metres exposes an accidental second application of the parent transform.

For a forearm with two cosmetic twist bones and one simulated body, distribute visible twist subject to the final palm orientation. Do not give each twist bone the full forearm mass. A missing fingertip can be harmless for a silhouette and disqualifying for a fingertip grasp. Animated nonuniform scale or a changing joint centre invalidates the fixed rigid offset assumption. These require explicit remapping or a revised physical model as in [chapter 4](04-meshes.md).

The same check applies to spin. In the [one-turn throw](10-case-study.md), the grip begins 0.15 m ahead of COM and moves upward relative to it at $2\pi(0.15)=0.94248$ m/s. At release the relative velocity must point along Godot +Y or Unreal +Z. This checks the axial-vector sign under reflection without depending on an editor's angle labels. For load conversion, verify that a constant net 4 N applied to an initially stationary free 2 kg mass for 0.5 s produces a speed of 1 m/s. [Epic's unit reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/units-of-measurement-in-unreal-engine?application_version=5.6) lists force in newtons and torque in newton metres alongside centimetre distances. A length conversion alone cannot establish the unit convention of every physics operation.

## 29.4 Godot 4.6 as a host

### Animation and physical time

Godot's [Engine reference](https://docs.godotengine.org/en/4.6/classes/class_engine.html) gives defaults of 60 physics ticks per second and eight maximum physics steps per rendered frame. [AnimationMixer](https://docs.godotengine.org/en/4.6/classes/class_animationmixer.html) and [Skeleton3D](https://docs.godotengine.org/en/4.6/classes/class_skeleton3d.html) each offer physics, idle and manual timing. Aligning the mixer with physical time still leaves a separate decision about the skeleton modifier.

For a core-authoritative 120 Hz action in a 60 Hz host, two internal intervals fit each host interval. If a fresh world observation arrives only once, the second solve uses an older observation or a prediction. A surface travelling at 3 m/s moves **25 mm** in one 120 Hz interval. Holding its position fixed until the next host tick creates that much error at the intermediate sample. Constant-velocity extrapolation removes this particular error until the surface accelerates, stops or collides. Two core steps do not create a second observation. In a host-authoritative trial a 60 Hz physical body still has the host's response schedule.

Increasing the entire host to 120 Hz has a cost. With the documented eight-step ceiling the host can cover $8/120=66.67$ ms of physical time per rendered frame. Sustained rendering below 15 fps can fall behind real time. Drive the core from admitted simulation time and record slowdown. Advancing the core from wall time while the host slows would separate the hand and prop.

### Which pose is visible?

Godot 4 [includes bone rest in the bone pose](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/retargeting_3d_skeletons.html). [Skeleton3D](https://docs.godotengine.org/en/4.6/classes/class_skeleton3d.html) uses “global pose” for a transform relative to the skeleton and signals completion of all modifiers. A [SkeletonModifier3D](https://docs.godotengine.org/en/4.6/classes/class_skeletonmodifier3d.html) runs after mixer playback, with influence applied by the skeleton. It can also run at initialization with zero elapsed time.

The proposed adapter treats the upstream animation as a reference, applies the physical pose once and inspects the completed skeleton. A later aim or IK modifier can displace the palm again. An initialization or redraw must consume no actuator energy. Suppose the desired visual correction is 40 mm and the modifier's influence is 0.5. If the adapter first halves the correction to 20 mm, the skeleton's own linear blend applies only 10 mm. Assign blend ownership explicitly.

[Root motion extraction](https://docs.godotengine.org/en/4.6/classes/class_animationmixer.html) visually cancels a selected transform track and exposes motion deltas. Choose either a moving skeleton parent driven by the solved root with matching local bone transforms, or host locomotion using extracted deltas with the resulting parent motion fed back to the controller. A 1 m translation applied independently to both parent and retained local root becomes 2 m for aligned axes. Keep [render interpolation](https://docs.godotengine.org/en/4.6/tutorials/physics/interpolation/using_physics_interpolation.html) out of the physical feedback measurement.

### Body ownership and the thread boundary

* **Host-authoritative.** [RigidBody3D](https://docs.godotengine.org/en/4.6/classes/class_rigidbody3d.html) provides direct state access during force integration. A custom integrator disables standard gravity and damping integration while **collision response remains active**. A second core collision solve would duplicate that response. Body contact signals require monitoring and sufficient reported contacts. [Direct body state](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectbodystate3d.html) exposes contact impulses. Verify reporting and signs against a known impact before using these as force evidence.
* **Core-authoritative.** Use a visual representation for the solved body and exclude duplicate physical response. An [AnimatableBody3D](https://docs.godotengine.org/en/4.6/classes/class_animatablebody3d.html) estimates motion and can affect other bodies. That choice makes a prescribed moving door a one-way influence. Godot's [shape motion query](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectspacestate3d.html) ignores shapes already intersecting the query shape. Check initial overlap separately when a grip is released.
* **Scheduling.** Godot warns that the [active scene tree is unsafe to access from other threads](https://docs.godotengine.org/en/4.6/tutorials/performance/thread_safe_apis.html) and describes the [physics processing window for space queries](https://docs.godotengine.org/en/4.6/tutorials/physics/ray-casting.html). A worker can solve against a copied, time-stamped view. The host collects legal observations and publishes completed poses. A worker holding a scene object for a later collision query violates this proposed boundary.

Godot's [Jolt comparison](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html) identifies Jolt as the default for new projects and lists unsupported joint properties, including several soft-limit settings. It also describes rounded collision edges and differences from Godot Physics. Record the backend. For the same closing grip, compare contact normal, slip, limit onset and transmitted moment. A matching joint name is weak evidence of equivalent behaviour.

## 29.5 Unreal Engine 5.6 as a host

### What can be known before each impulse?

Epic's [actor tick groups](https://dev.epicgames.com/documentation/en-us/unreal-engine/actor-ticking-in-unreal-engine?application_version=5.6) distinguish pre-physics updates, work concurrent with physics where data may be from either frame, and post-physics access to completed results. Tick dependencies order related actors. The proposed host-authoritative path prepares controls from the last completed observation before physics and measures the new result afterwards. A force calculated from a post-physics hit report cannot change that same completed impact without rollback.

Epic documents [physics sub-stepping](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-sub-stepping-in-unreal-engine?application_version=5.6) as subdivision of variable frame time subject to limits. A frame force can be maintained across internal steps and a target interpolated. Collision callbacks are delayed until the final substep and multiple callbacks for one interaction can arrive together. A maximum substep duration of $1/120$ s therefore establishes neither an exact 120 Hz phase nor a 120 Hz feedback opportunity.

Consider an isolated mass of 2 kg moving at 1 m/s under $F=-cv$, with $c=48$ N s/m. For a 60 Hz frame divided into two equal intervals, holding the starting force gives $1-48/(60\cdot2)=0.60$ m/s. Recomputing from the new speed using two explicit velocity updates gives $(1-48/(120\cdot2))^2=0.64$ m/s. These are [analytical alternatives](07-game-engines.md), independent of Chaos's internal damping law. To claim closed-loop control at each substep, demonstrate a new observation and control decision inside every such interval. Repeated application of the old force passes an impulse test for constant force and fails this damping test.

### Where the character and world meet

Epic describes [Chaos rigid-body dynamics and the Chaos Visual Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-in-unreal-engine?application_version=5.6). A [Physics Asset](https://dev.epicgames.com/documentation/unreal-engine/physics-asset-editor-in-unreal-engine?application_version=5.6) defines bodies and constraints for a skeletal mesh. With host authority these are the bodies whose mass, constraints and reactions need checking. With core authority, [Query Only collision](https://dev.epicgames.com/documentation/en-us/unreal-engine/collision-response-reference-in-unreal-engine?application_version=5.6) can expose a representation for traces, sweeps and overlaps without participating in rigid-body simulation. A query can still influence gameplay logic. Test that such logic never applies a second hit to the core body.

Most [Skeletal Control nodes](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-blueprint-skeletal-controls-in-unreal-engine?application_version=5.6) work in skeletal mesh component space. Their level-of-detail threshold can disable them at lower visual quality. For a held object, keep a physical grip independent of visual detail. Verify the rendered socket while changing camera distance. If a reduced skeleton cannot reproduce the grip, retain the required bones for that shot or disclose the visual approximation.

The [animation Event Graph runs on the game thread](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-optimization-in-unreal-engine?application_version=5.6), while eligible animation work may run on workers. Publish a complete pose and its physical timestamp together. The proposed animation consumer may evaluate it several times without advancing simulation. A collision callback, animation evaluation and rendered frame are three different events.

[Unreal root motion](https://dev.epicgames.com/documentation/en-us/unreal-engine/root-motion-in-unreal-engine?application_version=5.6) can drive the Movement Component. In the documented Walking and Falling cases, vertical root motion is ignored and gravity applies. Flying uses full root motion and ignores gravity. The documented extraction modes for everything or montages also move animation graph update onto the game thread. A solved vault with a 0.5 m root rise can therefore lose its vertical prescription under a walking policy. Choose whether host movement determines the actual root and the core adapts its limb targets, or a core-controlled actor presents the solved trajectory. Test capsule, pelvis, world COM and feet separately. They are distinct physical markers.

## 29.6 A handover that can be disproved on one frame

Use the [door shot](20-graphs.md), with its own clock starting at frame 0. At 60 fps frame 84 is 1.4 s, exactly tick 168 on a 120 Hz clock with the same origin. The hand is already pressed against a latched door. The request stays at 30 N. The 200 N extensor's available tension drops to 100 N. With perpendicular levers of 0.04 m and 0.20 m, the [isolated quasi-static bound](16-condition.md) becomes 20 N. This is a separate experiment from [the loaded arm's shoulder change](25-arm-workflow.md).

**Baked through the event.** A fixed door and unchanged palm can pass a visual test even when no capacity event survived. Preserve the event and request in the companion if later continuation matters.

**Hybrid at the event.** A checkpoint just before tick 168 must still have the change pending. One immediately after must already contain the reduction. Restore the prior grip, actuator state, preload, velocities, latch and contact ownership. Preserve the distinction between a continuing 30 N target and a 20 N bound. If the receiving engine cannot import prior contact history, compare a short, overlapping live lead-in against the reference and measure the transient. An instantaneous pose copy cannot certify a settled contact.

**Live branch.** Release the latch immediately after the change and before the second hand arrives. With the [chapter 23 assumptions](23-interchange.md), a perpendicular radius of 0.8 m, opposing moment 6 N m and inertia 6 kg m² give initial acceleration

$$
\alpha_{\rm limited}=\frac{0.8(20)-6}{6}=1.667\ {\rm rad/s^2},\qquad
\alpha_{\rm stale}=\frac{0.8(30)-6}{6}=3\ {\rm rad/s^2}.
$$

For one 60 Hz interval with those forces and geometry held constant, a late condition change adds $10/60=0.1667$ N s of hand impulse and $0.8(10)/(6\cdot60)=0.02222$ rad/s of door speed. Compare the first interval's angular momentum and impulse before looking at screenshots. A dynamic arm can produce less than its bound. The calculation assumes the stated forces are actually delivered and isolates event scheduling from muscle dynamics.

Repeated impacts reported together should retain their order. A repeated notification of one impact should have one gameplay consequence. Use a physical event identity tied to the take and time, keeping separate impacts of the same two bodies distinct. If the host cannot report substep times, mark that resolution unavailable. Never invent a precise hit time from callback arrival.

## 29.7 From an editor experiment to a distributable game

| Decision | Godot 4.6 | Unreal Engine 5.6 |
|---|---|---|
| Baked delivery | The [importer](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/import_configuration.html) can import glTF as an AnimationLibrary. Validate bone rests, track targets, root extraction and event times on the receiving rig. | Epic's [FBX animation pipeline](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) uses FBX 2020.2. Inspect the resulting [Animation Sequence](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-sequences-in-unreal-engine?application_version=5.6) and independently synchronized prop. |
| Live adapter | [GDExtension](https://docs.godotengine.org/en/4.6/tutorials/scripting/gdextension/what_is_gdextension.html) loads native shared libraries. The [extension descriptor](https://docs.godotengine.org/en/4.6/tutorials/scripting/gdextension/gdextension_file.html) supports compatibility bounds, target feature selection, precision variants and export dependencies. | [Plugins](https://dev.epicgames.com/documentation/en-us/unreal-engine/plugins-in-unreal-engine?application_version=5.6) and [modules](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-modules?application_version=5.6) allow runtime and editor responsibilities to be separated. Keep import, calibration and authoring tools out of the runtime dependency chain. |
| Distribution failure to test | [Project export](https://docs.godotengine.org/en/4.6/tutorials/export/exporting_projects.html) distinguishes referenced resources from other files. A companion that is available in the editor may be absent from the export. Check templates, libraries and companion inclusion on the destination machine. | Epic documents [third-party library staging](https://dev.epicgames.com/documentation/en-us/unreal-engine/integrating-third-party-libraries-into-unreal-engine?application_version=5.6) and [cooking and packaging](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project?application_version=5.6). Unreferenced assets can be stripped. Verify both native dependencies and playable data in the cooked game. |

The recommended runtime loads the calibrated model once per compatible asset revision and gives each live actor its own mutable state. A clone should inherit the model without inheriting another actor's fatigue or breaking its grip. On scene replacement, invalidate outstanding work for the old world before publishing poses. Test removal during a catch, a pause at frame 84 and a save immediately after release. A missing required companion should disable interactive continuation with a clear reason. An approved visual clip may still play if the scene allows that fallback.

**Network play is a separate qualification.** Epic's [resimulation mode](https://dev.epicgames.com/documentation/en-us/unreal-engine/networked-physics-overview?application_version=5.6) compares against cached history and can rewind and simulate forward. A separate core would need corresponding history for control, fatigue, plastic extension, consumed events and world observations. Replaying only host transforms after a correction could restore a broken grip or issue a second release. No network equivalence is assumed for either adapter.

## 29.8 What to prove first

1. **Baked arm in both hosts.** Compare the wrist, lateral marker and grip at frames 0, 30, 60 and 90, then repeat under a rotated parent and at lower visual detail. Inspect the hold after every modifier.
2. **Core-authoritative prop in a recorded world.** Repeat the [one-turn throw](10-case-study.md) with identical time-stamped obstacles. Confirm grip velocity, the obstructing corner and the first contact interval against the standalone result. Vary render rate while preserving physical inputs.
3. **Host-authoritative impact.** Verify a single central hit and the free 2 kg and 6 kg capture. Compare impulse, post-impact relative speed and energy. Inspect body reports in Godot and substep evidence in Unreal. A missing measurement stays unknown.
4. **Hybrid door in a packaged build.** Branch at tick 168, reopen a save and repeat the latch release. Check the actual force integral, condition history and event count. Repeat with a delayed host frame and a missing companion.

The practical first live target is a core-controlled action against a known environment with clearly declared one-way influences. Choose host authority first when the decisive feature is mutual interaction with arbitrary gameplay bodies. Expanding to a tightly coupled hand, prop and moving opponent across two independent solvers requires new evidence about exchange timing, stability and momentum. The [validation plan](31-validation.md) should preserve that distinction even if the original shot looks identical in both engines.

## 29.9 The real-time game integration as a product

**The integration must be able to run while the game is being played.** The important test is an action whose future was unknown when the asset was prepared. The game can issue a new stand, reach, brace, recover or release request. A character can react to the player, a collision or a change of physical condition. No standalone editor, Blender session or pre-exported clip should be required to generate that response.

Separate an optional editor experience for mapping and tuning from a runtime that can ship with the game. Register a physical model against a character instance, bind its visual bones and collision participants, choose an authority mode and initialize the actual starting state. Expose the following concepts to game designers through each engine's normal authoring facilities. These are proposed capabilities.

| Game decision | Information supplied to the running system | Observable response |
|---|---|---|
| Reach a moving target | Hand, moving target frame, arrival window, grip type, balance and stepping permission | Accepted or revised plan, actual reach error, contact acquired, slipped or missed |
| React to a hit | Authoritative impulse or external action, location, timestamp, current support and permitted recovery | Recoil, saturation, support change, recovery or collapse, with one physical application |
| Change condition | Affected joint, muscle or connection, retained capacity, onset and permitted alternatives | New effort availability, compensation, loss of grip or failure event |
| Transition from locomotion | Current movement owner, root state, desired heading and speed, allowed plant changes | Body motion, updated foot contacts and one accepted root movement |
| Blend back to an ordinary game animation | Destination pose and timing, valid contact releases and root policy | Pose and velocity mismatch, transition duration, accepted handback or an explicit reason to wait |

### A live door encounter, without a prearranged key at frame 84

The artist-authored [door test](20-graphs.md) provides an exact comparison. In the live version keep the same initial grip and 30 N request, but let the game supply the 50% capacity event at an unpredictable time. The figure has no advance knowledge of that event. The earlier scripted plan to bring a second hand to the door cannot be assumed available.

1. **Observe.** At an allowed host phase, capture the current pose, velocities, latch, supporting feet, environmental changes and newly admitted inputs. Preserve the physical instant at which the host accepted each one.
2. **Limit immediately.** Recalculate the effective tension and effort envelope at the actual posture. The isolated example drops to 20 N. If the arm has already changed its leverage, recompute the bound from the current state.
3. **Reconsider the action.** Check whether the other hand is free, has time to arrive and can share the load without destabilizing the body. If the player already opened the door, switch to the permitted following or release action. If balance fails, use the game's authorized recovery.
4. **Advance one physical owner.** With core authority the represented door, arm and reacting support advance together. With host authority the runtime supplies admissible drives and obtains observed body state after the host advances. Preserve the difference between an attempted and a realized grip.
5. **Present and notify.** Publish a time-stamped pose for the visual skeleton and the player-facing outcomes such as “handle released”. Gameplay should react once to the accepted transition. A render redraw cannot trigger the same release a second time.

A 10 N shortage lasting an additional 100 ms while the other hand is busy increases the ideal missing impulse by 1 N s. That physical consequence is absent from a clip that always brings the second hand in at frame 96. Test three different intervention times and two distinct player actions, then compare the first physical divergence from the original reference. Require no changes before an unannounced input arrives.

### Real-time acceptance

Define a target hardware and gameplay workload. Report elapsed time from input to accepted physical response and separately to the visible pose. Include delayed observations, controller scheduling, substeps, queues and interpolation. In a hypothetical 60 Hz input sampler an event arriving just after sampling waits almost 16.67 ms for the next sample. A further complete 60 Hz interval of presentation buffering can bring the elapsed wait near 33.33 ms before other costs. A faster internal spring update cannot release an input the game has yet to deliver.

When the deadline cannot be met, preserve authoritative time, events, effort limits and necessary support. Reduce discretionary planning and visual detail first. Disclose any move to a cheaper physical approximation. Repeating a pose while simulating old world inputs can hide a missed release. Test a large time spike, pause and resume, scene removal and a character changing detail level during contact. Inspect performance and branch behaviour in an exported or packaged build of **each engine**. [Chapter 31](31-validation.md) defines the measurements.

[Product architecture](26-architecture.md) · [Baked files for ordinary playback](32-baked-animation.md) · [Master design](README.md)
