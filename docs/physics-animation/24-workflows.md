# 24 · How existing tools handle a character under load

[Master design](README.md) · [Market study](08-market.md) · [Animator controls](19-controls.md) · [Graphs and door shot](20-graphs.md)

**The most revealing comparison is a revision to an existing shot.** A character presses on a latched door. The director likes the timing and silhouette, then asks for the right arm to weaken at frame 84, 0.4 seconds after touch. The left hand may help only after a particular frame. Which parts of the original direction survive, which loads must change and how does the animator find out?

[Chapter 8](08-market.md) covers the market for targeting, interaction and delivery. This supplement looks at character work. It compares public documentation and a published experiment. No product was timed or scored here. A capability demonstrated in one host or release applies to that documented context. An unanswered question belongs in a trial. Neither a documentation gap nor the presence of several competing products establishes customer demand.

## 24.1 Three different jobs in the same shot

| Job | What the operator needs to deliver | Relevant comparison | Evidence to collect |
|---|---|---|---|
| Digital content creation (DCC) | An editable take with readable action, convincing weight and clean contacts | Cascadeur, Ragdoll in Blender, Houdini | Time to revise, manual fixes, retained keys and the appearance of the exported take |
| Directed physics | An action that pursues an authored target, reacts to the scene and respects specified limits | Houdini motors, Unreal Physics Control, a proposed workflow using the [controls in Chapter 19](19-controls.md) | Actual response to a changed load, tracking error, assistance and reasons for missed targets |
| Simulation benchmark | A reproducible answer to a defined mechanics question | MuJoCo actuator models, OpenSim Moco, the [static lever calculation](16-condition.md) | Equations, calibration, boundary conditions, model sensitivity and results under a controlled change |

These jobs overlap. A studio can use a simulator to check a single load case and an animation package for the final performance. A game team may have to reproduce the response to a live disturbance on every playthrough. Compare the cost of completing the relevant job, including transfers between tools.

## 24.2 What does editing a graph actually change?

**Cascadeur** offers two useful precedents for the proposed interface. Its [Graph Editor documentation](https://cascadeur.com/help/tools/animation_tools/graph_editor) explains that a point controller stores a world position and three points determine a bone's rotation. Moving one point can therefore change orientation as well as the visible path of that point. [AutoPhysics](https://cascadeur.com/help/tools/autophysics) presents a suggested physical correction as a ghost and lets the animator apply the suggestion, including through interval editing. An animator can inspect how the correction changes the performance before committing it.

**OpenSim** addresses another reason to draw a graph. Its [introductory Plotter exercise](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53088700) examines muscle properties against joint angle, including the dependence of muscle length and moment arm on limb configuration. The Plotter can also display force and joint moment. A value indexed by joint angle answers a different question from a value indexed by shot time. During a reach and withdrawal the same angle can occur twice with different velocities, activation and external loads.

For the [door graph](20-graphs.md), preserve three separately identifiable traces in newtons. The **request** says 30 N. The **bound** says what the hand could sustain under the stated assumptions. The **result** reports the contact reaction from a particular take. Dragging the request should leave the old result visible as a previous take until the revision has been solved. Dragging a result to propose a correction should create an explicit new goal. This proposed interaction makes it possible to tell whether a revision changed the direction, the actor's ability or the measured outcome.

## 24.3 How an actively driven skeleton responds

[Ragdoll's Blender manikin tutorial](https://learn.ragdolldynamics.com/tutorials/manikin_ragdoll_blender/) demonstrates joint limits, soft and damped limits, grouping markers to tune the influence of incoming animation on different limbs, and pinning a marker. A useful trial is to retain a firm upper arm, loosen the wrist and compare the resulting contact with a pinned-hand take. Record whether a pin supplies external support, where its reaction goes and whether the take still works when the pin is removed.

[SideFX's Houdini crowd documentation](https://www.sidefx.com/docs/houdini/crowds/ragdoll.html) distinguishes holding a pose through stiffness, driving joints towards a changing clip with motors, and letting one region simulate while another follows animation. The manual also describes an animated agent that can affect simulated objects without receiving their response. In the door trial, reproduce the same push with an animated base and then with a responsive base. Report the difference in foot motion, torso recoil and hand force. A locked base may carry a moment that the feet would otherwise have to resist.

**Unreal Engine** supplies a particularly useful comparison for multiple limbs. [Full-Body IK in Control Rig](https://dev.epicgames.com/documentation/unreal-engine/control-rig-fullbody-ik-in-unreal-engine) accepts several effectors and exposes per-bone stiffness and preferred angles. That is a way to distribute pose changes across a chain. [Physics Control's limb setup](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/PhysicsControl/CreateControlsfromLimbBonesandCo-) groups controls in parent space and can initialise them from a constraint profile. Epic cautions that conversion can be inexact for unequal linear axis settings or twist and swing drives. The [experimental 5.6 component reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsControlComponent?application_version=5.6) separately specifies drive strength, damping, maximum linear force and maximum angular torque.

One detail merits a specific import test. In that component reference, **zero maximum torque means unlimited torque**. An animator's “0% retained capacity” means the active contribution has vanished in the proposed model. Copying the displayed zero straight into that limit could invert the intended effect. Disable the relevant active drive or use an equivalent verified mapping, then check what gravity, passive resistance and neighbouring drives still do. Repeat in the actual target version.

## 24.4 Weakness, compensation and a broken connection

The instruction “halve the strength” is ambiguous. A smaller tracking gain changes how vigorously a pose error is corrected. A smaller torque ceiling limits the maximum available effort. Reduced muscle capacity changes the force available from a particular actuator. A broken mechanical connection changes which loads can pass between bodies. Use four independent takes to determine which interpretation a workflow supports.

**A benchmark for capacity.** [MuJoCo's muscle model](https://mujoco.readthedocs.io/en/3.2.6/modeling.html#muscles) combines activation with length and velocity effects and includes a passive force term. Its excitation passes through activation dynamics. A change to the excitation curve, a change to peak force and a change to the attachment geometry can therefore give distinct responses. Check them at several joint angles and speeds. Report whether the chosen parameter also scales passive tension.

**A benchmark for compensation.** In [Dembia and colleagues' OpenSim Moco study, figures 8–9](https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1008493), the authors tracked walking with compliant foot contact and repeated the optimisation after reducing maximum isometric force in selected muscle groups. They kept the tracking and effort weights fixed. One experiment reduced ankle dorsiflexor strength by 95%. A separate experiment restored it and reduced hip abductor strength by 90%. The first change increased ankle plantarflexion during swing. The second increased trunk sway. The model also overestimated the first vertical ground-reaction peak in the baseline trial. These are model experiments with acknowledged discrepancies. Their value here is the comparison method. Change capacity while holding the stated preference for matching the performance fixed. The percentages supply no calibration for a fictional character.

**A benchmark for breakage.** [Unreal's constraint reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-constraint-reference-in-unreal-engine) documents force and torque break thresholds and settings for plastic changes to the constraint target. [Houdini's bending and breaking guide](https://www.sidefx.com/docs/houdini/destruction/plasticity.html) describes permanent bending and how constraint connectivity can guide the deformation and separation of detailed geometry. For a fictional articulated figure, compare a weakened drive with an intact hinge, a bent bracket with residual deformation and a detached bracket. Inspect the remaining mechanical connections, collision response and skin at the split. A visible tear, an interrupted load path and a disabled motor each need independent verification.

## 24.5 A matched revision trial

Use the [60 fps door shot](20-graphs.md) with identical lever arms, initial pose, contact surface and event times. Keep the latch fixed for the first four passes. The numbers below are predictions from the simplified static model. They give an operator something specific to challenge.

| Pass | Revision | Evidence to request |
|---|---|---|
| 1. Baseline | Push with the right hand alone. Reach 30 N at frame 72. | With a 0.20 m perpendicular lever, the hand load demands 6 N m. Locate the equivalent reaction and identify any external aid. |
| 2. Weakness | At frame 84 reduce available active moment from 8 to 4 N m. Keep geometry fixed. | The isolated static bound falls to 20 N. Under the idealised cap, the missing 10 N through frame 96 accumulates a 2 N s shortfall over 12 frame intervals. |
| 3. Two hands | Let an already touching left hand add 0 to 10 N linearly over frames 96–102. | Plot both contributions. The additional triangular shortfall is 0.5 N s. Check whether the second contact is reachable and whether the feet can support the combined reaction. |
| 4. Multiple limbs | Move the left hand away from the door initially. Allow a step, then repeat with both feet pinned. | Record when support changes, when the hand actually arrives, any hidden support reaction and whether the prescribed timing survives. |
| 5. Breakable rig | Repeat with a breakable fixture. Compare a keyed release with a threshold-triggered release. | Record the crossing time, constraint load, new contact state and subsequent motion. Change the pressure ramp and check which event moves. |

For the fifth pass choose a test fixture that releases at 25 N total normal load. A linear ramp from 0 to 30 N over frames 60–72 reaches 25 N at frame 70. Stretch the same ramp to end at 78. The predicted release shifts to frame 75. A separately authored release at frame 70 stays there. For this comparison keep the force ramp defined as a request even after the latch opens. Changing approach speed alone might leave both events unchanged if the hand still comes to rest before pressure builds.

If hands push at different distances from the hinge, compare their summed **moments** as well as their summed forces. Two tangential pushes in the opening direction, 20 N at 0.8 m and 10 N at 0.4 m, produce 20 N m together. One tangential 30 N push at 0.8 m produces 24 N m. This follows from [moment about an axis](01-mechanics.md). A combined force graph can look perfect while the released door accelerates differently.

## 24.6 What would justify further investment?

Separate the animator's judgement of the performance from the technical review of the forces. Keep an entry for every unsupported measurement, every extra tool and every manual correction. Follow [Chapter 8's trial protocol](08-market.md) for operator practice, matched revisions, delivery checks and cost accounting.

* **Choose an existing authoring workflow** if the team can revise and deliver the performance within its acceptance criteria.
* **Investigate an integration** if the physics and the approved motion already exist and most revision time goes into recovering contacts, translating controls or reconciling graphs.
* **Investigate a new controller** if repeated trials isolate an inability to redistribute effort under specified limits while preserving feasible contacts. First rule out a bad rig, an impossible deadline or an unmodelled support.

The proposed differentiator is a question to test with production shots. Can the animator identify the first failed requirement, approve a permitted compensation and preserve the rest of the performance through export? Ask operators to demonstrate that sequence and record what they had to redo.

[Animator controls](19-controls.md) · [Graph interpretation](20-graphs.md) · [Master design](README.md)
