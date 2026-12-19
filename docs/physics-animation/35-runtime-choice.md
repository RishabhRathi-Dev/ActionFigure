# 35 · Which physics solver should run inside a game?

[Master design](README.md) · [Build or adopt](33-solver-decision.md) · [Backend comparison](34-backends.md) · [Solver trials](36-solver-trials.md) · [Game integrations](29-game-hosts.md)

**This chapter assumes the game must retain physical control of the interacting objects.** In that case, use its existing physics world to resolve the interaction. In a Godot project using Jolt, start with Godot's public physics facilities. In Unreal, start with Chaos. Keep ActionFigure responsible for the action, effort allocation, condition and failure policy. Let one dynamics solver determine the response of the bodies that push back on each other.

If we can instead give the [shared MuJoCo runtime](39-mujoco-everywhere.md) ownership of the complete interaction, test that design first. A contained mechanical performance may require a particular actuator or contact law, repeatable state restoration or measurements unavailable through the host. The [comparison tests](38-consistency.md) establish which mechanisms survive any switch of solver. A separate Jolt integration is a third choice for a measured rigid-body requirement. Building another general-purpose dynamics engine would still leave every player, timing and delivery problem in this chapter to solve.

This recommendation is provisional. The sources document capabilities for **Godot 4.6**, the **4.6-stable** source tag, **Unreal Engine 5.6**, **Jolt 5.6.0** and the proposed **MuJoCo 4.2.0** trial. The comparisons and tests below are engineering decisions. No relative frame rate, platform approval or successful packaged integration is assumed.

## 35.1 The same action has three different delivery obligations

| Workflow | Which dynamics calculation matters? | What must remain available after delivery? |
|---|---|---|
| Standalone animator brings a model or skeleton and exports a clip | The offline reference computes the take. Repeated planning attempts and step refinement are affordable within an agreed job budget. | The [baked skeletal animation](32-baked-animation.md) plays on a compatible rig without a solver. Keep the editable project separately. |
| Animator works inside Blender | Use the same calibrated model and reference profile as standalone for the same world. A preview using cheaper dynamics needs a distinct label. | The [Blender integration](28-blender-host.md) must reconstruct the evaluated scene and write a reviewable take. A later edit needs source intent and state. |
| A player changes a movement while the game is running | The responding bodies, changing supports and intervening player must be represented at the instant of interaction. The previous offline solution is a reference. | A [live integration](29-game-hosts.md) needs admissible commands, a physical state, the game's current world, timely observations and recovery when a goal becomes impossible. |

For example, the [loaded arm](25-arm-workflow.md) reaches the same marker in one second in all three workflows. The first two can agree on the entire simulated movement if their physical inputs agree. Now let the player grab the load 0.6 s into the game action. Agreement up to the intervention is useful. Afterwards a better test is whether the additional contact changes the hand reaction, object motion and support as expected. A solver selected solely for reproducing the clip could pass while ignoring the player.

The [ports and adapters](26-architecture.md) should therefore make **two different requests** possible. One asks a numerical backend to advance a specified world. The other asks a game to apply approved commands in its own world and report what actually occurred. In the second case ActionFigure can still calculate inverse dynamics, plan a recovery or predict contact. Its prediction never becomes a second authoritative impact.

## 35.2 How much of the world must move into an embedded solver?

Start at the targeted feature. Follow every path carrying a reaction that can change the result during the interval of interest. A finger presses a trigger, the trigger pushes a spring, the housing moves in a hand, the hand loads an arm, and both feet stand on a rocking platform. Prescribing the platform removes its recoil. Adding the platform to the embedded model brings along whatever else can load it, potentially another player. The cost of the embedded choice depends on the **extent of this coupling** as much as the cost per joint.

| Boundary | When it is credible | Disqualifying requirement |
|---|---|---|
| Host owns bodies, joints and contacts | Players can push, steal, throw or stack objects anywhere. Host controls can represent the required effort. | Required loads or controls cannot be obtained at the needed resolution and no validated alternative exists. |
| Reference solver owns a contained scene | A physical puppet operates a self-contained machine. The scenery entering the calculation is static or has a known prescribed motion. | A freely moving player or prop outside that scene must receive a simultaneous, state-dependent reaction. |
| Embedded solver predicts, host decides | Candidate motions are useful for planning. The host can reject or locally correct a prediction after observing the actual state. | The predictor must certify an exact future contact under different host dynamics. |
| Local secondary animation | A loose pouch or antenna follows the character and can be omitted from gameplay collision and balance. | The part must hook onto scenery, transfer load, affect a hit or support another actor. |
| Two independent worlds exchange forces | Only after validating the specific coupling, delay, conservation and recovery scheme in [chapter 27](27-solver.md). | Strong contact coupling with no shared response calculation and no ability to retry a failed interval. |

### A quantitative check on treating the player as immovable

Take one central, frictionless impact. A prop of mass $m$ approaches a stationary receiver of mass $M$ at speed $u>0$. Use restitution $e$, no spin and no other impulse. With contact impulse magnitude $j$, outgoing speeds along the approach axis are $u-j/m$ and $j/M$. Their separation speed must equal $eu$. From the [single-contact law](03-simulation.md),

$$
j=\frac{(1+e)u}{1/m+1/M},\qquad
j_{\infty}=m(1+e)u,\qquad
\frac{j_{\infty}-j}{j}=\frac{m}{M}.
$$

The last identity quantifies the bias when the receiver is treated as immovable. Choose a 0.5 kg prop, 6 m/s approach and $e=0.2$. The immovable approximation gives 3.6 N s.

| Free receiver mass | Coupled impulse | Overestimate from the prescribed surface | Omitted receiver velocity change |
|---:|---:|---:|---:|
| 60 kg | 3.57025 N s | 0.83% | 0.05950 m/s |
| 2 kg | 2.88000 N s | 25% | 1.44000 m/s |

Even the small percentage in the first case is insufficient if visible recoil is the point of the action. Conversely, a heavy fixed environment may justify a prescribed boundary. For a character, a model's total body mass is generally the wrong quantity. The relevant directional inverse mass depends on posture, contacts and rotational response. In a single independent contact direction with the other constraints fixed, use the constrained response in [chapter 18](18-realtime.md). Simultaneous changing contacts require the coupled calculation.

## 35.3 Godot's Jolt and direct Jolt are different products to integrate

Godot [uses Jolt by default for new projects](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html). Confirm the active backend on an existing project. The [4.6-stable third-party manifest, Jolt entry](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/thirdparty/README.md) identifies **Jolt 5.4.0** and the upstream commit. The direct candidate evaluated here is **5.6.0**. Even matching the release numbers would leave the host's representation, exposed settings, callbacks and scheduling to qualify.

### What the Godot adapter can control

[PhysicalBone3D](https://docs.godotengine.org/en/4.6/classes/class_physicalbone3d.html) offers a physical representation for a bone and a force-integration opportunity. [PhysicalBoneSimulator3D](https://docs.godotengine.org/en/4.6/classes/class_physicalbonesimulator3d.html) can apply simulation results to the skeleton. [Direct body state](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectbodystate3d.html) exposes quantities including inverse inertia, velocities, forces, torque and impulses. This is a plausible route to driving physical limbs while retaining host collision. A body callback alone does not establish that every other limb is observed at a coherent instant or that every command can affect the same step.

For a powered elbow between two dynamic segments, command equal and opposite joint moments in a common physical frame or use a calibrated host drive. A torque placed on the forearm alone introduces an external moment. The diagnostic is an unsupported two-segment assembly initially at rest. With gravity and external contact absent, internal actuation should change relative angle while preserving [whole-system angular momentum](11-characters.md) about its centre. Repeat with the shoulder fixed and account for the new support reaction.

**A control with an ambiguous unit is a release risk.** Godot's [HingeJoint3D reference](https://docs.godotengine.org/en/4.6/classes/class_hingejoint3d.html) names a maximum motor impulse and describes it as a maximum acceleration. Those are dimensionally different. The [Jolt integration notes](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html) also list unsupported soft-limit settings on several joints. Neither label establishes an 8 N m elbow limit for the receiving system. Use the calibration in §35.6 and prefer an independently bounded torque path if the native motor's behaviour is unsuitable.

### What a reported contact impulse means in this release

The [body-state reference](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectbodystate3d.html#class-physicsdirectbodystate3d-method-get-contact-impulse) describes an impulse produced by a contact. The pinned implementation supplies additional evidence about its origin.

1. Godot's [4.6-stable Jolt contact listener, lines 187–216 and 390–393](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/modules/jolt_physics/spaces/jolt_contact_listener_3d.cpp) estimates the response of a colliding pair, combines normal and tangential impulses and forwards values for the two participants.
2. The [body contact storage, lines 810–845](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/modules/jolt_physics/objects/jolt_body_3d.cpp) observes a reporting limit. At capacity a deeper contact can replace a shallower one. Depth is a different criterion from largest transmitted impulse.
3. Consequently label this channel **estimated pair impulse**, with reporting coverage recorded. A complete set of such estimates still does not establish the converged load distribution in a hand, prop and table interaction. The newer [upstream Jolt 5.6.0 estimator documentation](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/Collision/EstimateCollisionResponse.h) explicitly cautions about other simultaneous collisions. The pinned Godot implementation is the evidence for the Godot path.

For an impact sound this may be enough. For damage driven by a measured threshold, require independently verified reaction data or change the claim to a calibrated approximation. Increasing the number of reported contacts can reduce omissions. It cannot turn a pair estimate into a reading of the final coupled solution.

**A test with an exact answer.** Line up three 1 kg sliders, A, B and C, with both gaps zero at the instant of impact. A is moving to the right at 3 m/s. B and C are at rest. Ignore friction, rotation and external impulse. Choose a simultaneous perfectly inelastic contact model with both contacts closed after the impact. [Momentum balance](03-simulation.md) gives a common final speed of $3/3=1$ m/s. A loses 2 N s to B. C gains 1 N s from B. Both impulses are compressive, so the assumed contact mode is admissible.

An isolated A–B calculation from the incoming velocities instead predicts 1.5 N s. An isolated B–C calculation predicts zero. The latter pair had no initial closing speed yet had to transmit a load in the coupled solution. Record all three velocities and reported impulses, refining the step and constraint solve independently. These are contrasting **model predictions**. The actual host may split events, apply stabilization or resolve only part of the coupling. Agreement of its final velocities with the coupled answer would still leave its impulse reporting to be tested.

### What direct integration buys

| Capability | Direct Jolt 5.6.0 evidence | Value for ActionFigure and remaining limit |
|---|---|---|
| Own a world and advance it | [PhysicsSystem reference](https://jrouwe.github.io/JoltPhysicsDocs/5.6.0/class_physics_system.html) documents updates, collision steps and state recording. | Choose and test a fixed schedule for the isolated world. Host bodies and gameplay state still have to be represented or excluded explicitly. |
| Control and inspect a hinge | [Motor settings](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/Constraints/MotorSettings.h) support asymmetric force and torque limits. The [hinge reference](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/Constraints/HingeConstraint.h) distinguishes latest position, rotation, limit and motor impulses. | Separate motor work from a mechanical stop. Determine the exact interval represented when an update contains multiple collision steps before interpreting a multiplier as mean torque. |
| Inspect collisions | The [contact listener contract](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/Collision/ContactListener.h) states that a newly added contact precedes the solve. Callbacks can be concurrent while bodies are locked. | Switching to direct Jolt for this callback alone would leave the final-impulse problem unresolved. Additional observation facilities or instrumentation require separate proof. |
| Manage runtime capacity | The [world initialization and update contract](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/PhysicsSystem.h) specifies a maximum number of contact constraints and warns about unprocessed contacts beyond capacity. | Stress the busiest scene. Missing physical constraints are more serious than omitted diagnostic reports. A fast run with dropped collisions fails. |

Direct Jolt is attractive for a self-contained mechanism if joint control and observation make a material difference. Embedding a second copy in Godot would introduce a separate simulation world under the proposed design. A shared library name confers no shared bodies or solver state. A third approach, replacing the project's entire physics server, has a much wider testing obligation. Godot's [PhysicsServer3DManager](https://docs.godotengine.org/en/4.6/classes/class_physicsserver3dmanager.html) registers implementations at startup and rules out switching servers at runtime. A per-character handover should never depend on replacing the game's server.

## 35.4 Unreal's Chaos, physical controls and local animation

Use the [Chaos world](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-in-unreal-engine?application_version=5.6) and a calibrated [Physics Asset](https://dev.epicgames.com/documentation/unreal-engine/physics-asset-editor-in-unreal-engine?application_version=5.6) when the same character, vehicle, door or held object must interact with the rest of the game. The central qualification question is which drives, movement systems and corrections can add forces outside the actuator budget.

**Constraint motors.** The [5.6 constraint reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-constraint-reference-in-unreal-engine?application_version=5.6) describes force limits and swing, twist and spherical drives. Its spherical interpolation drive is incompatible with locked angular axes. An elbow represented by a single permitted hinge needs a compatible drive. The same reference describes projection as a post-solve correction and warns that shock propagation can introduce energy. Test with these facilities isolated before attributing stiffness, grip accuracy or added work to the character.

**Physical controls.** Epic describes [Physics Control](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsControlComponent?application_version=5.6) as spring and damper drives acting relative to another body or the world. Its [control data reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsControlData?application_version=5.6) documents two consequential choices.

* A zero maximum force or torque means **unlimited** for these controls. Directly mapping a character's zero remaining strength to that value could remove the cap. Disable the active drive contribution and preserve any separately modelled passive resistance. Prove this with a displaced target and a disconnected actuator.
* A control can affect only the child. This can be useful for intentional assistance. A physical internal muscle must also account for the parent's reaction. Repeat the free two-segment test before claiming momentum conservation.

These component references document properties through Epic's experimental scripting reference. They establish semantics to investigate in the corresponding native runtime. They do not establish availability or performance in a shipping target. The zero-limit interpretation belongs specifically to those Physics Control properties.

**Hit versus effort.** Epic's [Primitive Component reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PrimitiveComponent?application_version=5.6) describes a normal impulse for simulated hits and a zero value for swept blocking hits. The [Physics Constraint Component reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsConstraintComponent?application_version=5.6) describes the latest force maintaining a constraint and a zero return if broken or uninitialized. Distinguish a swept hit, an unavailable constraint, a genuine unloaded contact and a zero measured force. A constraint reaction can include support and limit effects. It cannot generally identify an individual muscle's tension. Record break events before losing the previous loading history.

**Local dynamics.** Epic's [AnimDynamics](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-blueprint-animdynamics-in-unreal-engine?application_version=5.6) uses its own simplified bodies for secondary animation and excludes collision calculations. A strap swaying after the player stops can use this route. The same strap arresting a falling object needs load-bearing interaction in the physical world. A bounded engine-native drive is a better first experiment than creating a second world solely to animate a reactive limb.

## 35.5 When embedding the authoring backend is justified

Suppose the action depends on a tendon routed across several joints, with a controller adjusting recruitment as one actuator weakens. The reference model may be worth preserving because a collection of independent game motors cannot represent that dependency by simple parameter copying. First ask whether ActionFigure can evaluate the routed law from host poses and apply the resulting joint moments back to the host at adequate frequency. [Chapter 27](27-solver.md) derives the transmission. This keeps one collision world. Reject this approach if the observed motion is too old, the force and constraint solve must be implicit together, or the host cannot realize the command without an additional unbounded drive.

For a contained alternative, the proposed MuJoCo 4.2.0 trial has useful diagnostics. Its [simulation manual](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) describes actuator and tendon moment arms, constraint Jacobians and intermediate state. Its [contact force reference](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html#mj-contactforce) describes a six-component force and torque in contact coordinates. Transform to the reporting frame, shift moments to a common origin and integrate over the appropriate physical interval before comparing with an engine impulse. These remain model-dependent reactions under [MuJoCo's contact formulation](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html).

Three real-time questions can reverse this choice.

1. **When was the observation valid?** The [simulation manual's control discussion](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) explains that some quantities available before a step describe the preceding evaluation. It also explains why Runge–Kutta feedback may be evaluated several times in one step. A repeated evaluation cannot age a muscle, consume a player command or emit a hit sound several times. Commit those changes on the accepted time interval.
2. **Can the interacting scene fit?** The same [manual's memory discussion](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) describes preallocated memory and peak arena usage. Measure transient contact growth during falls, two-handed grabs and simultaneous debris interactions. Measure the cost of admitting a new prop to the represented world. An isolated actor benchmark omits those costs.
3. **Can the host accept the answer?** If gameplay movement moves the character back out of an obstacle after the embedded solve, the displayed root has changed without a corresponding change to the solved foot or hand. Measure the final movement correction and rejection frequency. Persistent conflict is a reason to move that action to host authority.

A useful intermediate choice is an embedded **prediction** of a short action against a copied environment. It may rank possible footholds or reject a poor approach. Compare its first predicted contact and joint demand with the host's next accepted interval. Retire the prediction immediately when the player changes the supporting object. This option needs only as much agreement as the planning decision requires, with the host retaining the final response.

## 35.6 Tests that distinguish a working controller from a convincing animation

### Identify the drive by changing inertia and clock

Use an isolated rotor initially at rest with principal inertia $I=0.20$ kg m², no friction or gravity moment, distant stops and a target far enough away to saturate the motor. Request a constant 4 N m limit for 0.10 s. From [angular impulse](01-mechanics.md),

$$
\Delta L=\tau T=0.40\ {\rm N\,m\,s},\qquad
\Delta\omega=\frac{\tau T}{I}=2\ {\rm rad/s}.
$$

At 60 Hz a true constant cap corresponds to 0.06667 N m s per full interval. At 120 Hz it corresponds to 0.03333 N m s. Treating the first number as the allowable impulse on every 120 Hz interval doubles the effective torque to 8 N m. The following are predicted signatures, with all controls saturated throughout and one drive update per indicated interval.

| Drive interpretation | 60 Hz, $I=0.20$ | 120 Hz, $I=0.20$ | 120 Hz, $I=0.40$ |
|---|---:|---:|---:|
| Constant 4 N m torque | 2 rad/s | 2 rad/s | 1 rad/s |
| Constant $4/60$ N m s impulse each update | 2 rad/s | 4 rad/s | 2 rad/s |
| Constant 20 rad/s² acceleration | 2 rad/s | 2 rad/s | 2 rad/s |

All three pass the first test. The other two separate the hypotheses. Repeat in reverse and at zero available effort. Reintroduce passive resistance and mechanical stops one at a time. The rotor's momentum includes every applied moment, so it identifies drive torque only while the other moments are isolated or independently accounted for.

### Determine whether a load is observable

Place a 2 kg rigid horizontal bar at rest on three upward point supports at $x=-0.20,0,+0.20$ m relative to its centre. Under gravity 9.81 m/s², [force and moment balance](11-characters.md) require

$$
F_L+F_C+F_R=19.62\ {\rm N},\qquad 0.20(F_R-F_L)=0.
$$

Both $(9.81,0,9.81)$ N and $(3.27,13.08,3.27)$ N satisfy equilibrium. A fictional centre-support overload threshold of 10 N is crossed in only one distribution. Perfect body poses and even a perfect net force measurement cannot distinguish them. A credible local load needs the support compliance, preload or another load-sharing assumption and a suitable observation. Compare the predicted redistribution when one support softens. If a backend reports only a net wrench, restrict the acceptance claim to that wrench.

### Measure the delay that changes a game outcome

In a separate test place a release trigger 30 mm before an obstacle, with a hand moving at 3 m/s and constant speed up to impact. There are only $0.030/3=10$ ms between events. An event sampled once per 60 Hz interval can wait nearly 16.67 ms. At 120 Hz it can wait nearly 8.33 ms, leaving about 1.67 ms for **all** further delay in the worst phase. A fast internal solver cannot fix a late request. If release must precede impact, the accepted state needs an accurately ordered event within that window, an earlier trigger, or a rule for a late release.

Sweep the trigger through the host update phase and measure the physical release and visible release separately. Godot documents a [limit on steps per rendered frame](https://docs.godotengine.org/en/4.6/classes/class_engine.html). Unreal documents [force maintenance and deferred collision callbacks during sub-stepping](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-sub-stepping-in-unreal-engine?application_version=5.6). Record actual elapsed physical intervals, command age, collision order, peak memory, deadline misses and consecutive overruns. Report median, upper percentiles and worst observed results for one character, the intended population and simultaneous contacts. A percentile alone cannot guarantee the ordering of a required release.

## 35.7 Player control, networking and distribution can veto the backend

**Player movement.** Godot's [CharacterBody3D](https://docs.godotengine.org/en/4.6/classes/class_characterbody3d.html) can influence other bodies while its movement is prescribed. An arm attached to it may rely on unlimited root support. Unreal's [Character Movement Component](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/CharacterMovementComponent?application_version=5.6) has configurable pushing behaviour, including mass scaling. In either host test a walking character touching the same crate with its capsule and hand. Identify what caused each impulse. A prescribed player may be a valid game design. A claim of whole-body balance additionally needs the root reaction, support and actual response to a perturbation.

**Network ownership.** The machine deciding a result and the solver advancing it are separate choices. Begin with a server-owned interaction and presentation on peers. Godot's [MultiplayerSynchronizer](https://docs.godotengine.org/en/4.6/classes/class_multiplayersynchronizer.html) synchronizes configured properties and excludes resources and peer-local object identifiers. Use stable game identities. Unreal's [network physics overview](https://dev.epicgames.com/documentation/en-us/unreal-engine/networked-physics-overview?application_version=5.6) describes history, prediction, resimulation and custom states with explicit integration work. A rewind crossing a rupture must restore the previous load path, actuator state, pending input and event consumption. A second world adds its own synchronized history and restoration obligations. Jolt's [build documentation](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Build/README.md) describes an option to attempt cross-platform determinism. It cannot establish agreement of host input order, collision assets, callbacks or gameplay effects.

**Shipping.** A built-in physics backend still needs a packaged ActionFigure runtime for live control. A second native backend also brings platform binaries, memory, thread scheduling, version compatibility and dependency loading into the test matrix. Godot documents [extension feature selection and exported dependencies](https://docs.godotengine.org/en/4.6/tutorials/scripting/gdextension/gdextension_file.html). Epic documents [third-party library staging](https://dev.epicgames.com/documentation/en-us/unreal-engine/integrating-third-party-libraries-into-unreal-engine?application_version=5.6) and [cooking game content](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project?application_version=5.6). Test a clean player build and a server without the editor. For two Jolt versions in one process, verify binary isolation, initialization, unloading and memory ownership on each target. These are risks to investigate, with no claim that an incompatibility has been observed.

## 35.8 The decision after the trials

| Evidence from [the trials](36-solver-trials.md) | Recommended decision |
|---|---|
| Both hosts enforce the calibrated effort envelope and preserve required gameplay responses | Keep host physics for those actions. Share ActionFigure controls, condition and diagnostics. |
| A host gives useful motion but unreliable per-contact impulse | Retain that route for the demonstrated movement. Require another validated measurement or remove the load-dependent claim. |
| A contained scene needs the reference law and meets release, memory, replay and packaging tests | Embed the shared reference backend for that scene. Keep external influence deliberately bounded. |
| A self-contained rigid mechanism needs direct motor limits or joint impulse access and direct Jolt passes where the reference fails | Approve direct Jolt for that measured scope and carry the additional backend tests. |
| A host cannot represent a required actuator but can accept sufficiently frequent bounded torques | Build the missing actuator calculation in ActionFigure and retain the host's contact solve. |
| No available route meets an essential physical requirement | Isolate the smallest missing numerical capability and test a prototype against an independent analytical case. Revisit a custom general solver only if the blocking deficiency is genuinely in the coupled dynamics. |

The strongest reason to write specialized physics is a demonstrated inability to represent or observe the required mechanism. A missing gameplay timestamp, hidden character push, incomplete asset or incompatible deployment target requires a different remedy. Keeping those failures separate gives the team a way to decide what to build after the first unsuccessful trial.

[Compare the backends](34-backends.md) · [Run the decision trials](36-solver-trials.md) · [Return to the master analysis](README.md)
