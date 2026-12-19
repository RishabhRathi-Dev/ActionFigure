# 34 · Which physics libraries deserve an ActionFigure trial?

[Master design](README.md) · [Build or adopt](33-solver-decision.md) · [Live engine choices](35-runtime-choice.md) · [Comparative trials](36-solver-trials.md) · [MuJoCo study](37-mujoco.md)

**Start by testing MuJoCo 4.2.0 on the loaded arm and a directed contact. If a rigid-body alternative is needed, give standalone Jolt 5.6.0 the same contact and a breakable prop. Keep PhysX 5.6.1 as the strongest additional candidate when reduced-coordinate articulations and a general rigid-body scene need to coexist.** These choices aim to test the hardest uncertainties with distinct approaches. They do not assume that three physics libraries will ship.

The deeper question is which calculations ActionFigure should be willing to entrust to a dependency. It needs a way to move a hand on a deadline, report which actuator ran out of effort, calculate the reaction in a prop, respond to a broken connection, and export or continue the resulting motion. A library can solve the equations of motion exactly as designed and still answer the wrong question about the character.

This is a **documentary comparison with analytical tests**. No solver binaries, Blender plug-ins or packaged games have been benchmarked here. The tables describe proposed trials, documented capabilities and explicit uncertainties. Numerical results are calculations for the stated idealisations. The [trial design](36-solver-trials.md) addresses what would change the recommendation.

## 34.1 Three workflows change what would disqualify a library

| Workflow | What ActionFigure must demonstrate | Where a library can help | A reason to reject that route |
|---|---|---|---|
| Standalone editor and unattended evaluation | Start from a model or a bare skeleton, direct and revise the movement, reopen it, export a [baked skeletal clip](32-baked-animation.md) playable on a compatible rig | Articulated dynamics, contacts, repeated evaluations, reactions, independent numerical checks | Cannot process a calibrated skeleton independently of a host, explain required loads or recover a take reliably |
| Blender plug-in | Select rig controls and physical goals, resolve evaluated scene motion, produce an editable Blender Action and preserve the original rig | Reuse the standalone calculation in a controlled evaluation, possibly outside Blender's process | The plug-in loses parent or target spaces, inserts hidden anchors, cannot deliver the Action or depends on an unavailable package |
| Godot and Unreal gameplay | Respond to unannounced disturbances in each packaged game while respecting the world's contact and timing rules | Native engine dynamics for interacting bodies, or an isolated ActionFigure world where ownership is clear | Same body advanced twice, missing reciprocal contact, unacceptable latency or no deployable solution on a required target |

The [host architecture](26-architecture.md), [Blender analysis](28-blender-host.md) and [game integration study](29-game-hosts.md) define these workflows. Live Blender preview is a separate benefit. Offline solve time can be longer than playback if the animator can still revise productively. A baked clip in a game can establish compatibility of the delivered motion. The player disturbing the hand while it grips the door is a separate live requirement.

A single reference backend can serve the first two workflows. The game route must decide who owns an interacting group of bodies. A hand, object, moving platform and player can all transmit forces to one another during one step. Running the hand in one library and the object in another with a one-frame exchange changes the dynamics. The [delayed-spring calculation](27-solver.md) explains why an apparently reasonable split can generate energy. Host-specific decisions belong in [Chapter 35](35-runtime-choice.md).

### Evidence and version boundaries

| Candidate | Study baseline | What was inspected |
|---|---|---|
| MuJoCo | [4.2.0 release](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) | Versioned equations, model reference, state, release changes. [3.3.6](https://mujoco.readthedocs.io/en/3.3.6/computation/) remains the earlier guide's comparison point |
| Standalone Jolt Physics | [5.6.0 release](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0) | Tagged architecture, contact notifications, motor and friction changes, state facilities. Godot's embedded build has an independent version and exposed interface |
| NVIDIA PhysX | [5.6.1 SDK documentation](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/index.html) | Reduced-coordinate articulations, ordinary joints, tendons, contact impulses, solver flags and the corresponding source licence |
| Bullet | [Repository tag 3.25](https://github.com/bulletphysics/bullet3/releases/tag/3.25), labelled PyBullet 3.2.5 | CPU rigid-body and multibody paths, selected tagged source, import behaviour in the documented binding |
| Drake | [1.60.0 release notes](https://drake.mit.edu/release_notes/v1.60.0.html) | Release anchor plus the project's evolving multibody, hydroelastic and installation references |
| Pinocchio | [4.1.0 release](https://github.com/stack-of-tasks/pinocchio/releases/tag/v4.1.0) | Release history and project descriptions of algorithms, constraints, derivatives and dependencies |
| Newton Physics | [1.9.0 solver guide](https://newton-physics.github.io/newton/1.9.0/solvers/index.html) | Versioned feature tables, tendon mapping, sensors, hardware and solver-specific limitations |

Versions identify a reproducible starting point for investigation. Where a linked manual or repository follows a moving branch, its claims need checking against the exact selected release. Record the precise source revision, optional features, numerical precision, compiler, platform, solver settings and redistribution notices before making an integration commitment. A version number alone leaves many of these choices open.

## 34.2 Compare the mathematical problem before comparing its speed

The [equations in Chapter 27](27-solver.md) give a common vocabulary. For generalized velocity $v$, a mass matrix $M$, bias $b$, input torques $\tau$, actuation map $S$, contact or joint Jacobian $J$ and other known generalized forces $f$, one continuous-time representation is

$$
M\dot v+b=S^\mathsf T\tau+J^\mathsf T\lambda+f.
$$

Here $\lambda$ contains force-like quantities. Over a short step of length $h$, with geometry and the smooth terms frozen at a chosen state, a corresponding momentum balance is

$$
M(v^+-v^-)=h(S^\mathsf T\tau+f-b)+J^\mathsf T p.
$$

In this second expression $p$ contains impulses. The step is an approximation to the continuous problem except for special cases such as an instantaneous impact at a fixed pose. These equations locate the quantities to compare. Each library can discretise terms, regularise constraints and evaluate geometry differently. See [MIT on multibody dynamics](https://underactuated.mit.edu/multibody.html) and [contact](https://underactuated.mit.edu/contact.html).

### Which coordinates move?

A **reduced-coordinate** model uses a root state and independent joint motions for a tree. Ideal revolute motion is built into the available coordinates. Motion allowed by the hinge still needs limits, drive torque and collision response. A closed loop, such as a second hand grasping a tool, usually introduces another constraint. [PhysX's articulation guide](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html) illustrates a tree closed by an ordinary joint.

A **maximal-coordinate** construction assigns free rigid motion to each moving body and imposes restrictions between them. This makes the distinction between an attached body and a released one explicit. The constraints must be enforced accurately enough to prevent visible drift under load. [Jolt's architecture](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Docs/Architecture.md) and [Bullet's description of both coordinate options](https://github.com/bulletphysics/bullet3/blob/3.25/docs/pybullet_quickstart_guide/PyBulletQuickstartGuide.md.html) give practical examples.

**Count one arm.** In three dimensions the three moving rigid links of the fixed-base [arm example](14-arm.md) have $3(6)=18$ independent velocity components before constraints. Three ideal hinges remove five independent relative motions each, leaving $18-3(5)=3$. The reduced tree represents those three hinge rates directly. This count assumes a fixed shoulder fixture, independent constraints and a payload incorporated into the hand. A separate free prop adds six velocities. A perfect fixed grip can remove six again. Adding a second perfect grip to an already closed chain can introduce redundant rows. Count the **rank** after considering every active constraint.

The count does not predict a runtime ratio. A smaller system can couple distant joints through its inertia. A larger rigid-body system can have many independent groups that can be processed separately. A useful comparison records the free velocities, active rows, contact patches, connected groups, iterations, residuals and time to reach the same accepted accuracy.

### What does an iteration improve?

Ignoring bounds momentarily, a unit impulse along constraint row $j$ changes the measured relative speed by $jM^{-1}j^\mathsf T$. Suppose the current row velocity is $u$ and the target is $u_*$. For one independent row and fixed geometry,

$$
\Delta p=\frac{u_*-u}{jM^{-1}j^\mathsf T}.
$$

This follows by inserting a row impulse into the momentum equation. For unilateral normal contact, the accumulated normal impulse must stay nonnegative. An iterative sequential solver can update a row, project the accumulated impulse onto its allowed range, apply the change and revisit it after other rows alter the velocities. Coupled friction directions, compliance, stabilisation and joint limits complicate this scalar picture. [Catto's sequential-impulse work](https://box2d.org/publications/) and the [constraint derivation](03-simulation.md) give the underlying method.

For multiple rows the operator is $W=JM^{-1}J^\mathsf T$. Its off-diagonal values explain why adjusting the foot reaction can disturb the hand. An optimisation-based solver can instead search for the velocity, acceleration or constraint force that minimises a stated objective with a particular contact model. Even a converged solution can contain slip or penetration prescribed by that model. [MuJoCo's contact formulation](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) and [Drake's discrete model](https://drake.mit.edu/doxygen_cxx/group__mbp__discrete.html) illustrate different choices.

Accordingly, measure three independent effects. More iterations test convergence of the chosen discrete problem. Smaller physical steps test temporal error and event resolution. Changes to compliance, geometry or friction test the physical assumptions. A comparison at “ten solver iterations” alone cannot establish equivalent work or quality.

## 34.3 Three calculations that can eliminate a superficially suitable option

These proposed diagnostics isolate the actuator, the transmission and the contact. Each can be run before importing a production character. The values are chosen examples.

### A motor that acts at the beginning or end of a step

Consider a single unloaded hinge of inertia $I=0.02$ kg m². It starts at rest with angular error $e=0.10$ rad, proportional gain $K=100$ N m/rad, damping $D=2$ N m s/rad and a fixed target. A controller evaluated at the beginning requests $Ke=10$ N m. An 8 N m actuator would saturate.

Now define an implicit comparison in which the torque uses the end-of-step angle and velocity. Taking a constant applied torque over the step, with position advanced using the final velocity, gives

$$
\omega^+=h\tau/I,\qquad
\theta^+=\theta+h\omega^+,\qquad
\tau=K(e-h\omega^+)-D\omega^+ .
$$

Hence the unsaturated end-state request is

$$
\tau=\frac{Ke}{1+hD/I+h^2K/I}.
$$

The formula is derived here for the scalar assumptions. [PhysX describes its implicit articulation drives](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html), and [Drake discusses coupling feedback to discrete dynamics](https://drake.mit.edu/doxygen_cxx/classdrake_1_1multibody_1_1_multibody_plant.html). The table predicts this comparison model, independent of any particular implementation's internal substeps.

| Updates per second | Beginning-state request (N m) | End-state request (N m) | End-state drive with 8 N m bound (N m) |
|---:|---:|---:|---:|
| 60 | 10 | 2.466 | 2.466 |
| 120 | 10 | 4.586 | 4.586 |
| 240 | 10 | 6.651 | 6.651 |
| 480 | 10 | 8.130 | 8.000 |

The animator's “maximum effort” graph could show different saturation events even with numerically identical gains. First check whether gains produce forces, accelerations or velocity targets. Then establish which part of the command the cap constrains. Test a stationary hold separately, where a drive may be sustaining an external load with very small error.

If a solver expects an **angular impulse** bound, a constant 8 N m for $1/120$ s corresponds to $8/120=0.066667$ N m s. A $1/240$ s impulse interval requires $0.033333$ N m s for the same sustained authority. Copying the first bound into each shorter interval doubles average available torque. Confirm which interval and accumulation convention the interface uses. Iterations solving one interval are not additional time over which the motor can work.

### A cable that must load its guide

A massless, frictionless cable passes through a small guide on a movable middle link. The two segments extend from the guide along $+\mathbf e_x$ and $+\mathbf e_z$ at the instant of interest. Each carries 100 N tension. The [massless frictionless pulley argument](https://openstax.org/books/university-physics-volume-1/pages/6-1-solving-problems-with-newtons-laws) gives equal tension. Vector addition gives a force **on the guide** of

$$
F_G=100\mathbf e_x+100\mathbf e_z,\qquad
\|F_G\|=100\sqrt{2}\approx141.42\ {\rm N}.
$$

An independent check uses the local path length $\ell=\|A-G\|+\|B-G\|$ between fixed endpoints $A,B$ through guide position $G$. Moving $G$ a small distance toward $A$ shortens the first segment. The virtual-work rule $F_G=-T\,\partial\ell/\partial G$ gives the same vector, since each norm contributes the negative unit direction toward its endpoint. A freely sliding guide constrained to the X axis sees 100 N driving that axis. The fixture reacts to the remaining component. See [tendon moment arms](15-demand.md).

A library can calculate the correct total length while applying no direct load to this intermediate guide. In fact, [PhysX 5.6.1 explicitly specifies that behaviour for spatial tendon intermediate attachments](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/classPxArticulationSpatialTendon.html). Its native element alone cannot represent this particular loading requirement. A separate, work-consistent route or a different model is needed. A freely routed cable around a decorative point and a cable that bends the character's middle link have different mechanical requirements.

For a candidate implementation, compare the forces at all three locations, the net force and moment on the closed system, and the work under a small guide displacement. Repeat with the middle link locked. A correct visible length and a stationary guide are inadequate evidence of the load delivered to that link.

### A grip that must resist force and twist at the same time

Consider a rigid object resting on two small pads at $x=\pm a$, $a=0.04$ m, on a horizontal plane. Give each an imposed normal load of 40 N, friction coefficient 0.5 and zero intrinsic twisting capacity. Each tangential force vector lies in a disc of radius 20 N. Hold the normal split fixed in this diagnostic. Apply the tested loads in the contact plane so they do not shift that split. The following results are derived from the [friction cone and composite wrench construction](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-1-friction/).

For net force $F_y$ and moment $M_z$ about the midpoint, the tangential Y components satisfy

$$
f_++f_-=F_y,\qquad a(f_+-f_-)=M_z,\qquad
f_\pm=\tfrac12(F_y\pm M_z/a).
$$

With zero X force required, $|f_\pm|\le20$ gives the exact combined bound

$$
|F_y|+\frac{|M_z|}{a}\le40\ {\rm N}.
$$

This follows because the larger of $|u+v|$ and $|u-v|$ is $|u|+|v|$. Pure translation permits 40 N. Pure twist permits 1.6 N m. At 24 N sideways the available twist falls to $0.04(40-24)=0.64$ N m. Asking for 1.2 N m simultaneously would require tangential Y components of 27 N and −3 N. The positive pad exceeds its limit.

Now turn the 24 N translation along X while keeping the 1.2 N m twist. Distribute the X force equally, 12 N per pad. The Y components for pure twist are $+15$ and $-15$ N. Both resultants have magnitude $\sqrt{12^2+15^2}=19.21$ N, within the limit. **The same net force magnitude and twisting moment pass in one direction and fail in the other.**

| Desired reaction | Two ideal pads | What to investigate if a library differs |
|---|---|---|
| 24 N along Y, no twist | Feasible | Normal load, friction combination, contact count |
| Pure 1.2 N m twist | Feasible | Contact spacing, torsional resistance and merged points |
| 24 N along Y and 1.2 N m twist | Infeasible | Whether independent linear and angular bounds permit a wrench outside the pad model |
| 24 N along X and 1.2 N m twist | Feasible | Shape of the tangential friction set, direction bias and iterative convergence |

Run separate pads first, then a single geometry that generates a contact patch. Log the actual patch grouping, number of anchors, normal split and any intrinsic twist friction. If those change, the mechanical problem has changed. A finite-compliance model also needs a specified allowable slip over a finite hold. The ideal inequalities are a reference for matching assumptions, never a universal verdict on every contact model.

## 34.4 MuJoCo 4.2.0 for the first articulated reference

**Why it deserves the first arm trial.** [MuJoCo's computation chapter](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) describes generalized-coordinate dynamics, a joint-space inertia matrix calculated with the composite rigid-body algorithm, a sparse factorisation, forward and inverse dynamics and a convex compliant constraint model. Its treatment of contact departs from strict rigid complementarity. This gives a specified way to calculate contact forces under its assumptions. It also means that a perfectly rigid zero-penetration result from a different model is an inappropriate universal expectation.

The practical attraction is being able to ask **two different questions of the same mechanical description**. Given a path, what generalized forces would it require? Given actual bounded commands, which motion occurs? Their difference helps identify whether the path, feedback, contacts or actuation limits caused the failure. A desired acceleration can require generalized force outside the available actuator directions. A physically executable solution still has to satisfy underactuation, unilateral contact, timing and state history.

**Control and transmission.** The [actuation model](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) separates transmission, activation dynamics and force generation. [The model reference](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html) covers muscles and fixed and spatial tendons, including routing through points and around specified geometry. The [4.2.0 change history](https://mujoco.readthedocs.io/en/4.2.0/changelog.html) adds capstan friction at tendon bends and a different option for addressing constraint slip. Keep these choices explicit when comparing older results.

Use frictionless guidance for the 100 N test. If a frictional bend is enabled, the two tensions can differ and the earlier 141.42 N value need no longer apply. Verify the sign of positive pull, the lever arm from geometry and actual generalized effort, including any passive component. A rigid moment motor and two preloaded opposing cables can generate the same elbow trajectory with very different internal loads.

**Observability and state.** The [function reference](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html) describes extracting the contact force and torque in the contact frame and recompiling an edited model while preserving integration state with changes in degrees of freedom. Transform each contact wrench to a common reporting frame and shift its moment to the designated point before summing. Check actuator, passive and constraint contributions separately. Recompilation's state mapping is useful for editing. It does not decide the velocities of new fragments, which cable takes the load after separation or whether the operation fits a live frame.

The [reproducibility discussion](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) limits exact replay to a matching version and architecture and calls out warm-start accelerations when bitwise agreement matters. Checkpoint the application controller, condition and pending events alongside the required integration state. Repeating a solve after changing a dependency is a new qualification case.

**Decision.** Start with the intact arm, a two-hand grasp, a routed cable and the frame-72 capacity loss. Use the same reference calculation from standalone and Blender. Reject this as the universal runtime choice if a required host cannot expose the necessary world interactions, target hardware cannot run the selected build, or the changing contact graph cannot be updated safely within budget. [Chapter 37](37-mujoco.md) examines those details. No automatic ability to turn an arbitrary skeleton into a calibrated muscle model is assumed.

## 34.5 Standalone Jolt 5.6.0 for a responsive rigid scene

**Why evaluate it separately from Godot?** The [standalone project](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/README.md) provides rigid bodies, collision queries, constraint motors, animated ragdolls, mapping between detailed and simplified skeletons, and a soft-body capability including cloth. An integration with this library controls the version, world, stepping, available telemetry and build choices directly. A game using a native Jolt backend exposes the engine's chosen interface. Even the underlying library revision may differ. [Chapter 35](35-runtime-choice.md) treats that distinction as a deployment question.

**Body and constraint model.** [Jolt's tagged architecture](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Docs/Architecture.md) describes sequential impulses with warm starting, which uses information from the previous solve to initialise the next. The [constraint inventory](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/README.md) includes hinges, sliders, swing-twist, six-degree-of-freedom joints, distance springs, gears and pulleys. That makes it a credible way to build a mechanical puppet, tool or breakable assembly. Check how far joint centres separate under the full payload and how contact correction alters the motion when the active hand also presses on a door.

**Actuation.** The [5.6.0 release](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0) adds a ragdoll drive using both position and velocity and a mass-normalised spring option. The [architecture's discussion of motors](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Docs/Architecture.md) explains asymmetric force and torque limits. Apply the same cap while varying payload inertia. Test whether increased load causes the expected change in tracking. For the loaded-arm comparison, a directly bounded hinge torque is a useful first configuration. A shared tensile route, activation delay and fatigue still need a specified model. A pulley constraint alone gives no evidence that a chosen muscle force law or guide reaction is present.

**Friction changed at this version.** According to the [5.6.0 release notes](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0), the friction model uses an average contact point with two linear friction constraints and an angular constraint. The angular limit uses the normal impulses weighted by distance to that point. This is exactly where the combined-load test in §34.3 matters. If the two ideal pads form a single manifold under equal loads, the separate pure translation and pure twist scales can agree with the analytical values while the simultaneous wrench still needs testing. Splitting the shapes can change which contacts are grouped. Record that grouping before interpreting the result.

**Reactions and breakage.** [Jolt describes using a joint's accumulated constraint impulse to disable it](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Docs/Architecture.md). That is useful for an authored break rule. Distinguish impulses enforcing alignment, a limit and a motor. Determine which components actually represent the proposed failure mode. The [tagged contact listener documentation](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Jolt/Physics/Collision/ContactListener.h) warns that the contact-added notification occurs before the collision impulse is known and that sleeping can cause contact removal notifications. A sound-effect estimate cannot establish the solved normal impulse. A disappearing callback alone cannot establish physical separation.

For ActionFigure, a critical unknown is how the chosen integration obtains **post-solve per-contact impulses** including tangential response, with consistent identifiers across steps. Check the exact build. If obtaining them needs maintained source modifications, compare that cost with instrumenting selected contacts or selecting a different backend. A net momentum check is useful even with no contact breakdown, but cannot identify the individual pad loads.

**Reproducibility and topology.** The [physics system reference](https://jrouwe.github.io/JoltPhysicsDocs/5.6.0/class_physics_system.html) documents saving and restoring simulation state. [Deterministic simulation requirements](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Docs/Architecture.md) include consistent mutation order and build conditions, with a separate cross-platform option. Test a rewind across destruction by restoring the correct bodies and constraints as well as their state. The [release history](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0) records a correction affecting cross-platform determinism. Repeat the actual test on every approved build.

**Decision.** Trial Jolt early for contact-heavy props, a driven physical puppet and planned breakable links. Promote it to principal reference only if the team can also explain inverse demand, limit the real drives, observe the required reactions and represent the chosen cable mechanics without recreating most of the articulated solver. Its suitability for an isolated live set piece depends on measured coupling and deployment costs.

## 34.6 PhysX 5.6.1 as an alternative with two joint models

PhysX deserves more attention than a list of rigid-body engines usually gives it. The same SDK documents both ordinary constraints between bodies and a reduced-coordinate articulation path with inverse dynamics. They expose different semantics for sensing, drive limits and breakage.

### Which joint connects the parts?

[PhysX articulations](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html) have a parent-child tree, with ordinary joints available to close loops. The articulation guide describes mass matrices, gravity and Coriolis compensation, joint force calculations, Jacobians and centroidal momentum quantities. A rigidly connected arm aimed at a moving prop could use reduced coordinates while the grasp forms an external constraint. A prop with several detachable pieces might use ordinary bodies and joints.

The distinction at failure matters. [Standard joints](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Joints.html) support force and torque break thresholds, detected after the constraint response. [Articulation topology changes](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html) such as adding or removing links and tendon attachments require taking the articulation out of the scene and adding it back. Breaking a separate grip constraint and severing an internal skeletal link therefore call for different tests.

### How are contacts and drives solved?

The [solver type reference](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/structPxSolverType.html) describes projected Gauss–Seidel (PGS), an iterative sequential impulse method, and temporal Gauss–Seidel (TGS), a nonlinear iterative alternative that can improve difficult chains and high mass ratios. It also notes a risk of injecting energy during error correction. Run the same loaded grasp at equal accepted tolerances, and examine the mechanical work in a quiet hold. A stiffer-looking chain may be exerting extra correction impulses.

[The friction model](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/RigidBodyDynamics.html) groups contacts into patches with up to two friction anchors and distributes normal impulse for the friction calculation. It describes differences between handling the tangent axes separately in PGS and together in TGS. Rotate the two-pad test relative to the world axes while preserving its physical geometry. A change when the entire apparatus is rotated about the vertical axis calls for examination of tangent bases, shape discretisation, patch generation and convergence.

[Articulation drives](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html) can operate as force or acceleration drives and use implicit position and velocity constraints. In the studied release a deprecated option affects whether the cap is interpreted as force or impulse. [The ordinary revolute drive](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Joints.html) also documents the force-versus-impulse distinction. Record the setting and repeat the motor test after halving the step. Check again on version changes.

### What would the force graph show?

| Reported quantity | Documented interpretation | Potential mistaken conclusion |
|---|---|---|
| [Ordinary joint solver force](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Joints.html) | Actuation is excluded from the reported force and does not count toward that joint's break threshold | The motor is unloaded because the reported constraint force is small |
| [Articulation incoming joint force](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html) | Step-averaged spatial force expressed in the incoming joint frame. Includes joint drives and limits. Tendon effects are treated as external contributions to the balance | The measured wrench is identical to a muscle tension or an instantaneous peak material stress |
| [Reported contact point impulse](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/structPxContactPairPoint.html) | World-space impulse over the simulation interval | The numerical value can be compared directly with a force limit in newtons |

PhysX explicitly deprecates an older articulation solver-force report as inaccurate in its [articulation documentation](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html). Select the measured quantity before selecting the graph label. A proposed “break when muscle force exceeds a limit” rule needs actual muscle force, including the agreed treatment of passive tension. A drive pushing against a physical stop may exert a large torque while motion remains zero.

### How far do the built-in tendons take us?

The [articulation guide](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html) describes fixed tendons coupling selected joint coordinates and spatial tendons coupling distances. [Spatial tendon documentation](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/classPxArticulationSpatialTendon.html) specifies root and leaf force application with intermediate attachments shaping the distance. That can suit a mechanism whose intended endpoints are the only sites bearing the direct forces. It fails the moving-guide requirement in §34.3 without further modelling. Also check whether the actuator can push, pull or go slack in the required states.

**Decision.** PhysX is the strongest additional trial if a single scene must combine articulated trees, loop closures and breakable ordinary joints. It could become the lead option if those cases dominate and the intended platforms, feedback semantics, state reconstruction and cable behaviour pass. Where intermediate tendon loads are central, measure the cost of modelling and maintaining that difference. [The scene flags](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/structPxSceneFlag.html) qualify deterministic behaviour by scene construction order and stepping. The enhanced mode for unrelated added actors has a performance cost and is documented as unsupported on the GPU in this version.

## 34.7 Bullet 3.25 when there is a reason to reuse it

The CPU path deserves a separate reading from the name used by a host application. [Bullet's tagged guide](https://github.com/bulletphysics/bullet3/blob/3.25/docs/pybullet_quickstart_guide/PyBulletQuickstartGuide.md.html) describes a reduced-coordinate articulated-body path as its default for importing a robot description through PyBullet. The guide also describes an experimental maximal-coordinate alternative, with a separate rigid body per link connected by constraints. Even within the same library, a trial has to identify which representation it exercises.

**One practical trap is particularly relevant to animation.** In that documented importer, many revolute, continuous and sliding joints start with motors resisting free movement. A hanging arm may appear surprisingly stable before any authored effort exists. First let the imported arm drop freely from a non-equilibrium pose, with all drives deliberately disabled, joint damping and friction accounted for and no extra supports. Then introduce the prescribed actuators. This warning applies to the [PyBullet import route](https://github.com/bulletphysics/bullet3/blob/3.25/docs/pybullet_quickstart_guide/PyBulletQuickstartGuide.md.html). Check the defaults of every separate integration independently.

The [sequential impulse solver](https://raw.githubusercontent.com/bulletphysics/bullet3/3.25/src/BulletDynamics/ConstraintSolver/btSequentialImpulseConstraintSolver.h) identifies its projected Gauss–Seidel approach. The [multibody solver](https://github.com/bulletphysics/bullet3/blob/3.25/src/BulletDynamics/Featherstone/btMultiBodyConstraintSolver.cpp) also bounds accumulated impulses. The [tagged multibody motor formulation](https://raw.githubusercontent.com/bulletphysics/bullet3/3.25/src/BulletDynamics/Featherstone/btMultiBodyJointMotor.cpp) combines a position correction scaled by inverse step length with velocity control and a maximum impulse. Halving the step changes both the correction for a given error and the number of opportunities to impart impulse. Repeat the torque conversion test in §34.3 before comparing tracking curves.

The [ordinary constraint interface](https://github.com/bulletphysics/bullet3/blob/3.25/src/BulletDynamics/ConstraintSolver/btTypedConstraint.h) has feedback and a breaking impulse threshold. Verify equivalent observations on the selected articulated path. For example, a scalar motor impulse cannot by itself answer how much transverse shear passed through an elbow. The [project's build structure](https://github.com/bulletphysics/bullet3/blob/master/src/CMakeLists.txt) separates collision, dynamics, inverse dynamics and other components. A collision library can be worth evaluating on its own if the team already maintains the relevant shape and query integrations. Replacing collision generation inside another solver would additionally require a consistent contact manifold, normals, distance convention and persistent identities.

**Decision.** Reopen Bullet for an existing production integration, a need for a separable component or a measured problem with the primary choices. Require a demonstration of the selected motor and feedback path, tension-only routing, recovery across breakage and repeatability after restoring the entire scene. Blender's [existing rigid-body workflow](06-blender.md) alone provides insufficient evidence of any of those results for a separate Bullet embedding.

## 34.8 Drake for an independent study of contact

A hand pressing a broad pad against a door is a good reason to consider Drake. A point-contact approximation can concentrate a force at the wrong location or assign an effective frictional moment that the real patch cannot support. [Drake's compliant contact treatment](https://drake.mit.edu/doxygen_cxx/group__compliant__contact.html) and the [pressure-field paper by Elandt and colleagues](https://arxiv.org/abs/1904.11433) describe an alternative approximation for nominally rigid objects with small deformations. A distributed pressure field can yield a net force and a moment across a contact surface.

For a contact surface $A$, traction $t(x)$ in N/m² and reference point $o$, the relevant continuum resultants are

$$
F=\int_A t(x)\,dA,\qquad
M_o=\int_A (x-o)\times t(x)\,dA.
$$

These follow by integrating elemental forces and their moments. Traction includes any tangential contribution being modelled. In a flat patch under purely normal pressure, moving the centre of pressure changes the bending moment. Pure normal pressure alone cannot make a torque about the common normal. A twist result therefore depends on the friction model even when the normal pressure is very detailed.

**An informative trial.** Press the same pad first centrally and then against the edge of the door. Keep the normal resultant at 40 N. Moving its line of action laterally by 15 mm changes the bending moment by $40(0.015)=0.60$ N m for a perpendicular offset. Compare this change in the reported wrench at the same wrist origin. Refine the contact discretisation and repeat. [Drake's hydroelastic guide](https://drake.mit.edu/doxygen_cxx/group__hydroelastic__user__guide.html) describes the surface representation, resolution and fallback behaviour. Two rigid hydroelastic geometries do not provide the desired compliant patch. In fallback mode an unsupported pairing can silently change the physical question to point contact. Record the type of every active result and make this trial fail if the patch disappeared.

Drake's [discrete simulation documentation](https://drake.mit.edu/doxygen_cxx/group__mbp__discrete.html) describes the convex SAP formulation in primal coordinates and its contact approximations. [Castro, Permenter and Han](https://arxiv.org/abs/2110.10107) give the underlying compliant contact treatment. The discrete models use the dynamic coefficient of friction and ignore a separately specified static coefficient. This matters for a prop that should resist initial slip much more strongly than sustained sliding. Compare like assumptions first. Distinct coefficients in the material record do not establish that the selected solve used both.

Two details in the [multibody plant reference](https://drake.mit.edu/doxygen_cxx/classdrake_1_1multibody_1_1_multibody_plant.html) matter to a product team.

- The integrated position and velocity controller can limit combined feedforward and feedback effort. Locked joints have special behaviour. The plant's structure is finalised before simulation, so adding an unexpected physical link requires a different plan from changing a control input.
- By default, discrete dynamics output ports are sampled. The dynamic result associated with the previous update can be read alongside the newly advanced position. Live outputs are an alternative. An animator reviewing a capacity loss at frame 72 needs the interval of the contributing effort displayed correctly. A sample associated with an adjacent update can be mistaken for a delayed controller.

**Decision.** Use Drake for targeted, independent study if the grip result turns on contact area, force location or compliance. Its model is another hypothesis to test. A more detailed pressure approximation still needs measured properties and convergence evidence. It becomes a candidate for a wider offline role if these questions dominate, desktop distribution is viable and the team can afford that integration.

## 34.9 Pinocchio for checking demand and planning

[Pinocchio's project description](https://github.com/stack-of-tasks/pinocchio) documents the recursive Newton–Euler algorithm for inverse dynamics, articulated-body forward dynamics and analytical derivatives. The [4.x release history](https://github.com/stack-of-tasks/pinocchio/releases) also describes constraint models, closed loops, the Delassus operator and iterative constraint solvers including projected Gauss–Seidel and the alternating direction method of multipliers. It can support a substantial mechanics investigation. The first ActionFigure reason to evaluate it is a narrow and valuable one.

Consider the shoulder in the [loaded-arm study](25-arm-workflow.md). For the prescribed, motionless fixed-base pose at B with the payload and no additional support, the required torque is 13.32525 N m. One independent test supplies the same link frames, masses, centres, gravitational field and payload to an inverse-dynamics calculation with zero velocity and acceleration. Match the direction convention first. Include the payload once, either in the model or as the equivalent external wrench. Agreement establishes a useful check on the imported mechanics.

The two opposing 0.05 m moment arms then require a further allocation choice. Holding the antagonist at 10 N gives

$$
F_+=10+\frac{13.32525}{0.05}=276.505\ {\rm N}.
$$

Reducing the positive limit from 300 N to 270 N gives at most $0.05(270-10)=13.0$ N m. The demand exceeds capacity by 0.32525 N m. If the antagonist could relax to zero, this same geometry would permit 13.5 N m. **The verdict changes while the inverse-dynamics answer stays fixed.** This follows directly from the prescribed preload assumption. Relaxing it may change stiffness and control behaviour, so it is a separate authoring decision.

This separation has consequences for library selection. A reliable inverse calculation can expose a wrong lever arm or duplicated payload. The product still has to allocate active tension, account for passive forces, decide what a condition change means and advance the consequence. With a free base and several supports, an additional force distribution problem appears. [Chapter 15](15-demand.md) treats that ambiguity. Analytical derivatives can assist a trajectory search over fixed contact phases. A changing active set, cable wrap change or fracture warrants its own sensitivity test before gradients are trusted across it.

**Decision.** Introduce a separate dynamics library only if an independent check or optimisation requirement pays for maintaining a second mapping of the model. Compare frames, velocity conventions, gravity, inertial tensors, joint ordering and external wrenches using one common physical description. Start with the scalar arm check. Establish floating-base and multi-contact agreement separately. A second evaluator here does not need authority over the moving scene.

## 34.10 Newton Physics when many candidate motions must be evaluated

Suppose a director allows the planner to try several release times, support choices and preload settings before choosing a motion. Many independent evaluations may then be useful. [Newton](https://github.com/newton-physics/newton) is a Warp-based framework with several solver options. Its [1.9.0 solver comparison](https://newton-physics.github.io/newton/1.9.0/solvers/index.html) makes an important point for ActionFigure's own architecture. Even with a shared scene representation, a property can have quite different effects across solvers.

| Requirement | Documented distinction in Newton 1.9.0 | Consequence for a take |
|---|---|---|
| Release a joint | The comparison lists a joint enable control for XPBD but no equivalent common control for the MuJoCo provider | Prove release using the actual constraint representation. A free prop held by an auxiliary closure can be a different case from deleting a structural joint |
| Cap effort | The same comparison lists a common effort limit for the MuJoCo provider and no such support for XPBD | A solver-specific external actuator might still work. Verify the delivered torque through saturation |
| Limit **all** drive effort | Steel's default augmented mode limits the explicit drive but its implicit stiffness and damping reaction can exceed that limit. The alternative drive-row mode bounds the full response | A strength graph drawn from the explicit command could hide additional effort |
| Preserve cable routes | [The MuJoCo provider guide](https://newton-physics.github.io/newton/1.9.0/solvers/mujoco.html) distinguishes its tendons from the experimental routed tendons used by XPBD and VBD. No automatic conversion is supplied between the two representations | Test the guide force and moment arm again after conversion |
| Report pad forces | [The sensor guide](https://newton-physics.github.io/newton/1.9.0/concepts/sensors.html) specifies which providers support contact force reporting, including separation by partner and force component | Check the contact pairs, timing and available moments required for each diagnostic |

The [comparison's reproducibility notes](https://newton-physics.github.io/newton/1.9.0/solvers/index.html) qualify run-to-run determinism by provider and options. In particular, selecting deterministic kernels for MuJoCo Warp leaves models for which bitwise repeatability is not guaranteed. A very small numerical change that chooses a different contact or frame of failure matters more to this product than a small difference in a long, uneventful swing.

**Decision.** Consider this route for repeated offline evaluations if the measured cost of trying candidate motions becomes material. Compare completed, mechanically acceptable motions per unit of time, including first-use preparation, transfers, rejected trials and checking the chosen solution on the production backend. For live play, measure the delay to the first usable response in one scene, including worst frame spikes. High aggregate throughput across independent worlds does not bound that latency. A shared framework also cannot relieve ActionFigure of defining which fields are mandatory and how to report an unsupported feature.

## 34.11 Can the selected build be delivered?

The following is a source and distribution inventory. It describes what to investigate for a particular package. A project's platform list, the availability of a prebuilt binary and certification inside a shipping game are different claims.

| Candidate | Documented distribution starting point | Consequence for ActionFigure |
|---|---|---|
| MuJoCo | [Project and licence](https://github.com/google-deepmind/mujoco) describe Apache 2.0, a C interface and prebuilt releases for x86-64 and AArch64 Linux, x86-64 Windows and ARM64 macOS | Check the [selected release assets](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) against supported editor machines. A local solver process is an option for sharing the calculation with Blender |
| Jolt | [Tagged licence](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/LICENSE) uses MIT terms. [Supported targets](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/README.md) include Windows, Linux, macOS, iOS and Android. [5.6.0](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0) covers static and shared builds | Broad targets justify investigation for isolated live scenes. Test a packaged game using the exact precision, processor options, threading and binary boundaries intended for release |
| PhysX | [The 5.6.1 source tag](https://github.com/NVIDIA-Omniverse/PhysX/blob/107.3-physx-5.6.1/LICENSE.md) has BSD three-clause terms at the repository root. [The build manual](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/BuildingWithPhysX.html) covers Windows and Linux, including runtime files | Check every component against the actual revision. The [evolving repository](https://github.com/NVIDIA-Omniverse/PhysX) separately identifies Apache 2.0 sources, bundled exceptions and terms for certain binary distributions |
| Bullet | [3.25 licence](https://raw.githubusercontent.com/bulletphysics/bullet3/3.25/LICENSE.txt) specifies zlib with exceptions for certain extras and third-party examples. [Project platform notes](https://github.com/bulletphysics/bullet3) list Windows, Linux, macOS, iOS and Android for CPU use | Identify precisely which modules and importers are included. Verify the host build independently of the development binding |
| Drake | [BSD three-clause licence with noted exceptions](https://github.com/RobotLocomotion/drake/blob/master/LICENSE.TXT). The [support matrix](https://drake.mit.edu/installation.html) identifies Ubuntu, Amazon Linux and macOS targets. [1.60.0 notes](https://drake.mit.edu/release_notes/v1.60.0.html) describe SNOPT in binary releases | Native Windows delivery is unestablished by that matrix. Inspect bundled optimiser terms before redistribution. An internal contact study can have a narrower target than the editor |
| Pinocchio | [Project documentation](https://github.com/stack-of-tasks/pinocchio) describes BSD two-clause terms, testing on Windows, macOS, Unix and Linux, Eigen for linear algebra and Coal for collision | Package only the functions and dependencies needed by the independent evaluator. Check precision and model compatibility across that boundary |
| Newton | [Project terms](https://github.com/newton-physics/newton) distinguish Apache 2.0 software and CC BY 4.0 documentation. [1.9.0 installation](https://newton-physics.github.io/newton/1.9.0/guide/installation.html) lists Linux, Windows and CPU-only macOS, with NVIDIA compute capability 7.5 or newer and R580 or newer drivers for its CUDA 13 route | Check each provider and target device. An artist on a CPU-only machine must have a qualified route if local evaluation is promised |

Before committing, identify what actually ships in each product. Inventory licences, notices, modifications, binary dependencies, linked third-party facilities, processor requirements and update rights. Review the chosen Blender distribution route under its own [extension terms](https://extensions.blender.org/terms-of-service/) and [host requirements](28-blender-host.md). A separate process offers version and failure isolation. The process boundary by itself settles no licence question. The [bone-only delivery test](32-baked-animation.md) should run in a clean target with the originating solver absent. Passing that test removes a playback dependency for that clip. The authoring and live products still have their own dependency reviews.

## 34.12 What would actually narrow the shortlist?

**Compare the evidence a person can inspect after a failed motion.** The proposed minimum record below applies before choosing how to present it to an animator. A backend may report a value directly, support reconstruction from well-defined quantities or leave it unknown. Preserve that distinction. An unavailable measurement must never be displayed as zero.

| Question about the same take | Evidence needed to answer it |
|---|---|
| Why did the arm miss? | Requested motion and evaluated state, required joint effort, passive contribution, requested and delivered active effort, bounds, active supports and time of every change |
| Did the grip actually hold? | Contact identities and geometry, normal and tangential loads or impulses, observation interval, reference point and frame, slip and relative rotation, any artificial closure force |
| Why did the link break? | Type of load the rule uses, lever arm and measurement origin, filtering or accumulation interval, exact threshold crossing, applied change and resulting body velocities |
| Can the take be revised? | Model and backend revision, integration state, contact and solver history needed for restart, actuator and condition state, controller memory, timed external inputs and event history |
| Can gameplay use it? | One authority for each reacting group, command and observation timing, equal and opposite reaction where appropriate, measured end-to-end delay on target hardware |

For replay, distinguish three outcomes. An exact restart on an identical build may be feasible with all relevant hidden state restored. Numerical agreement within stated tolerances can be useful across qualified machines. A compatible baked motion can play correctly even when re-simulation on the target would choose different contacts. Test each promised outcome explicitly, especially near a grip release. A visually close pose one step before separation can conceal a difference that changes the rest of the shot.

**The smallest defensible adoption decision** is a common reference calculation for standalone and Blender. Start the [MuJoCo trial](37-mujoco.md) and validate [baked delivery](40-baked-scope.md). For a live game, test [shared MuJoCo](39-mujoco-everywhere.md) where the interacting scene can be represented completely. Run [native host trials](35-runtime-choice.md) where the existing game must own the interaction. Give direct Jolt the focused rigid-scene challenge when testing an independently owned group. Use PhysX if a coupled articulation and breakable-scene requirement warrants the additional implementation. Keep Bullet, Drake, Pinocchio and Newton conditional on the concrete needs above.

If an otherwise suitable solver fails a trial, isolate what failed. An omitted muscle law can be implemented as an actuator if it can deliver the correct force, work and timing. An unsupported release might be representable with a removable closure. A missing observation can sometimes be reconstructed from a complete momentum balance, although several unknown reactions sharing the same resultant cannot be separated uniquely that way. If the required force law must participate in the contact solve and every available interface evaluates it too late, a narrower solver extension or a different backend becomes justified. The [build decision](33-solver-decision.md) and [comparative trials](36-solver-trials.md) define the evidence needed before taking responsibility for a larger numerical subsystem.
