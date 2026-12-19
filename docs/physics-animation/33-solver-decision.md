# 33 · Which parts of the physics solver should ActionFigure build?

[Master design](README.md) · [Numerical model](27-solver.md) · [Backend comparison](34-backends.md) · [Runtime choices](35-runtime-choice.md) · [Deciding trials](36-solver-trials.md) · [MuJoCo study](37-mujoco.md)

**Adopted-engine baseline.** Compare this route with the [independent animation solver](43-own-solver.md) for an animator-first release. On this path, build the animation and control system and retain control of the physical model and its tests. Start by evaluating **MuJoCo 4.2.0 on CPU** for the shared standalone and Blender calculation. Use the same MuJoCo implementation for a live encounter if it can own the responding bodies. When an existing game must retain control of them, test the **game's own physics** for that coupled group, using Godot's configured backend or Unreal's Chaos. Evaluate direct **Jolt 5.6.0** as a challenger where ActionFigure can own a complete interacting group or a real-time workload justifies a different backend.

This is a decision about **what to build and what to test first**. No candidate has passed an ActionFigure benchmark. Shipping every backend with every product would multiply the combinations to support. For [baked delivery first](40-baked-scope.md), begin with one reference candidate, an analytical test set and evaluated import tests. For live support, compare the [shared MuJoCo path](39-mujoco-everywhere.md) with any required game-owned path on [the same physical tests](38-consistency.md). Add another shipping dependency only for a demonstrated need.

## 33.1 Three workflows, three definitions of success

| Required workflow | First route to evaluate | Why it fits | What could rule it out |
|---|---|---|---|
| **1. Godot and Unreal, live** | ActionFigure plans and commands. If the world must stay host-owned, the native physics scene advances the character and reacting objects together. Otherwise test one shared MuJoCo world | Player changes, collisions and gameplay objects are already in the host. One response owner avoids duplicate interactions | The host cannot accept a bounded command on time, expose enough state for the chosen condition model or meet the scene budget |
| **2. Blender plug-in** | The plug-in captures an evaluated shot. A local calculation using the same reference profile as standalone returns a take. Bake to an Action. Qualify live preview separately | The artist can revise the shot inside Blender while the physics calculation can be reproduced without Blender | Missing scene dependencies, excessive preview delay, an unfaithful mapping, or an unworkable distribution path |
| **3. Standalone application** | Load a model or bare skeleton, map its physical rig, run the reference backend and export the approved **bone animation only** | Free to control physical time, replay prior states and take several attempts. Ordinary playback does not need a solver | A required rig, force law or attachment cannot be represented, or the reconstructed file changes the approved motion |

These are separate acceptance claims. The baseline [Godot 4.6 joint limitations](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html), [Unreal 5.6 substep timing](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-sub-stepping-in-unreal-engine?application_version=5.6), [Blender Actions](https://docs.blender.org/manual/en/4.5/editors/dope_sheet/modes/action.html) and [mesh-free FBX workflow](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) are documented. A given ActionFigure integration remains a proposal. [Chapters 28](28-blender-host.md), [29](29-game-hosts.md) and [32](32-baked-animation.md) describe the existing design requirements.

**Which kind of consistency matters?** The same 1 kg object, 10 cm grip, capacity curve, permitted step and condition history should mean the same thing in every workflow. The same approved recording should reproduce its markers within a stated tolerance. Two different contact models facing a new player action need to satisfy declared physical and gameplay requirements. Frame-identical motion under those conditions is a stronger requirement that may justify running one common dynamics backend for the entire relevant scene.

## 33.2 The word “solver” hides several decisions

Suppose the animator places the hand at B after one second. A dynamics engine can advance a body given its current state, commands and interactions. It has no basis for choosing whether this particular character is allowed to step, should carry a full cup without spilling or should drop a tool when its elbow is damaged. Those decisions change the problem given to the engine.

For a smooth interval write the [multibody equations](https://underactuated.mit.edu/multibody.html) using the convention from [chapter 27](27-solver.md),

$$
M(q)\dot\nu + b(q,\nu)
= R(q)F + f_{\rm passive}+f_{\rm external}+J_c^\mathsf T\lambda .
$$

Here $R$ maps the chosen actuator tensions $F$ to generalized loads, $b$ includes gravity, and $J_c^\mathsf T\lambda$ is the response of the current contacts. Each physical load must enter exactly once. In a forward calculation $F$ can depend on internal state, excitation and motion. Impacts require the corresponding momentum balance. The artist's target $H(q(T))\approx B$ is a separate condition on an entire trajectory.

| Mathematical problem | Unknowns | Proposed ownership |
|---|---|---|
| Kinematics and inverse kinematics | Joint poses meeting a hand, gaze or foot task | Define the task and branch policy in ActionFigure. Reuse established transform, Jacobian and linear algebra routines |
| Motion planning | Time allocation, support choices, reference paths and acceptable compromise | ActionFigure defines the search, allowed alternatives, objective and explanations. Reuse suitable optimization components |
| Inverse dynamics | Loads required for a candidate motion and assumed contacts | Reuse validated dynamics calculations. ActionFigure must check support, actuator feasibility and how nonunique reactions were selected |
| Motor and muscle allocation | Admissible recruitment, torque, preload, power and reserve | ActionFigure defines the physical mapping, limits, controller and priority policy. Reuse a numerical optimizer where its assumptions apply |
| Forward dynamics and contact | Realized acceleration, velocity, pose and interaction forces or impulses | Adopt one qualified backend per coupled group. It owns the response to accepted commands |
| Constitutive laws | How each element produces tension, loses capacity, yields, unloads or breaks | Own the required behaviour. Use native elements when equivalent. Supply a specific alternative where the behaviour differs |
| Delivery | Which destination bone tracks reproduce the approved result | ActionFigure owns the mapping, resampling, tolerances and loss report. Use validated file libraries and host facilities |

For example, [OSQP](https://osqp.org/docs/solver/index.html) can solve a convex quadratic allocation with linear constraints. It cannot decide a previously unspecified stepping sequence by solving that one fixed-mode problem. [MIT's trajectory optimization](https://underactuated.mit.edu/trajopt.html) and [contact planning](https://underactuated.mit.edu/contact.html) explain why time, dynamics and changes of contact need additional treatment. [Pinocchio](https://stack-of-tasks.github.io/pinocchio/) is an example of a library for rigid-body quantities. Reusing a library for a calculation does not transfer responsibility for the movement objective.

## 33.3 A numerical example of what an engine cannot choose for us

At B the loaded arm requires 13.32525 N m of shoulder torque to hold still. The [arm model](14-arm.md) has a positive cable and an opposing cable, both with 0.05 m moment arms at this pose. Ignore other shoulder loads beyond those already included in the demand. Let the tensions be $F_+$ and $F_-$. Balance requires

$$
0.05(F_+-F_-)=13.32525,\qquad F_+-F_-=266.505\ {\rm N}.
$$

Even an exact inverse dynamics calculation of the net torque leaves infinitely many possible opposing tensions before bounds are applied. The positive actuator has a 300 N ceiling. In the [frame-72 version](25-arm-workflow.md), the artist reduces that ceiling to 270 N. Assume the opposing cable can be set to any of the values below.

| Opposing tension | Required positive tension | Reserve at 300 N | Reserve at 270 N |
|---:|---:|---:|---:|
| 0 N | 266.505 N | 33.495 N | 3.495 N |
| 3.495 N | 270.000 N | 30.000 N | 0 N |
| 10 N | 276.505 N | 23.495 N | −6.505 N |
| 30 N | 296.505 N | 3.495 N | −26.505 N |

If preserving the 10 N opposing tension is required, the exact same pose is infeasible after the event. If the artist explicitly allows it to relax, the maximum admissible antagonist tension is 3.495 N under these assumptions. The first choice can yield a sag or a new support. The second can preserve the static pose at reduced bracing. Neither conclusion establishes that the change in tension can happen immediately. Activation time and tendon state still matter.

A motor limited to a single net torque can accurately reproduce the visible hold in one version while making the wrong decision in the other. **ActionFigure needs to understand recruitment and bracing even when another engine solves the rigid-body motion.** Where the backend represents only an equivalent net torque, keep that approximation visible. Do not infer actual biological recruitment from the solution.

## 33.4 A second example where a native feature is close but insufficient

See [chapter 41](41-springs.md) for the mathematical relation between the two materials, a loaded elbow and the effect of applying force suddenly.

The [MuJoCo 4.2 tendon reference](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html#tendon-spatial) documents a shifting spring reference with ideal plasticity. The [ActionFigure strap](16-condition.md) uses linear hardening after yield. Both can stretch permanently. Consider the same initial stiffness $k=20{,}000$ N/m, first yield extension $x_y=0.015$ m, no damping, a pull-only element, a quasi-static pull to $x_m=0.030$ m and a return. The following is an analytical comparison of constitutive laws, independent of integration error.

For one ideal elastic-perfectly plastic element with that linear stiffness, the steadily increasing load is capped at $kx_y=300$ N after yield. The permanent shift at the maximum is $p_I=x_m-x_y=0.015$ m. For the chosen hardening law with a post-yield slope $k_t=10{,}000$ N/m,

$$
F_H(x_m)=kx_y+k_t(x_m-x_y)=450\ {\rm N},\qquad
p_H=x_m-F_H(x_m)/k=0.0075\ {\rm m}.
$$

Each unloads according to $F(x)=k\max(0,x-p)$ with its own permanent shift $p$ until reloading reaches the previous maximum. That single state difference changes the next grip.

![Ideal plasticity and hardening share their initial stiffness but diverge on loading and on return to 10 mm extension.](figures/plasticity-comparison.svg)

| Quantity | Ideal plasticity | Required hardening law |
|---|---:|---:|
| Force at 15 mm on first loading | 300 N | 300 N |
| Force at 30 mm on first loading | 300 N | 450 N |
| Extension at which tension vanishes on return | 15 mm | 7.5 mm |
| Tension on return to 10 mm | 0 N | 50 N |
| Input work through 30 mm | 6.75 J | 7.875 J |
| Mechanical work returned on complete unloading | 2.25 J | 5.0625 J |

The common triangular loading area is $300(0.015)/2=2.25$ J. Add a 300 N rectangle over the next 0.015 m for the first law, or a trapezoid averaging 375 N for the second. The elastic unloading areas are $F_{\max}^2/(2k)$. Remaining work can include stored hardening energy as well as dissipation, depending on the constitutive interpretation. It should not all be labelled heat without a model. [Chapter 16](16-condition.md) gives the underlying loop and rupture rule.

**Would combining native components solve it?** Consider a 10,000 N/m pull-only elastic cable in parallel with a second 10,000 N/m ideal plastic cable yielding at 15 mm. During first loading the sum reproduces both slopes and the 450 N maximum at 30 mm. At 10 mm on return the yielded branch is slack and the purely elastic branch contributes 100 N. The combined result is twice the required 50 N. Matching the loading graph did not reproduce the material.

**Decision.** Keep the required state law and its tests in ActionFigure. Try native components or a supported custom force contribution before considering a deeper change. A native spring and a replacement force must never both carry the same load. A dissipative custom element also needs stable integration. [Chapter 27](27-solver.md) shows how stiffness changes the matrix seen by contact. A force sampled once before a step does not automatically contribute the same implicit stiffness. If step refinement cannot achieve the necessary accuracy at acceptable cost, investigate an implicit contribution or a focused coupled calculation. A mismatch in one material is weak justification for rebuilding collision detection.


## 33.5 Comparing the architectural alternatives

Apply the same questions to each option. Can it author a take without an engine, can it react when a player intervenes, can it preserve the stated forces and condition, and which engineering work still belongs to the team? Rankings or percentages would imply measurements we do not have.

| Option | Strongest case for it | Main obligation or failure mode | Decision |
|---|---|---|---|
| **Build a complete physics engine** | Control the exact material, contact, event, replay and diagnostic semantics. Optimize for a restricted character representation | Own every dynamics and collision failure, plus integration into two independently simulated game worlds | Defer. Require a demonstrated gap that narrower changes cannot solve |
| **Use the host's physics everywhere** | Good access to native authoring or gameplay content | Standalone still needs a calculation independent of Blender and game runtimes. Three native backends can produce three distinct shot interpretations | Use selectively for live games. Inadequate as the only architecture |
| **Embed one external engine everywhere** | One set of mechanics, state and diagnostics. Attractive for games with self-contained encounters | Duplicate world representation, synchronization and unresolved reactions to outside bodies if both worlds simulate | First live experiment when the interacting bodies can be kept together |
| **One shared authoring backend plus host-owned open gameplay** | Shared standalone and Blender results with native response to player-driven objects | Multiple observation and control mappings. Cross-backend force traces may differ. Requires explicit capability tests | Preferred alternative for interactions a game must own |
| **Build a focused dynamics component on reusable libraries** | Support an essential force, contact, sensitivity or event law beyond the available extension points | ActionFigure owns convergence and validation wherever it replaces the numerical solve | Escalation path after isolating a failure |
| **Keep a private fork of an established engine** | Access to the inner solve for a narrow unsupported operation while retaining existing infrastructure | Rebase, regression, distribution and specialist maintenance. A small patch can change every contact | Prefer a supported extension or upstream contribution first. Consider a fork only with a maintained test suite and owner |

The selected approach is a **shared definition of physical actions with more than one execution profile**. A profile names the dynamics owner, numerical method, supported effects, command and observation rates, contact assumptions and accepted error. For example, a host-owned game can enact a net motor limit yet lack the evidence for a force-driven cable rupture. The action must say whether that limitation is allowed. If accurate load history is essential, change the ownership boundary or reject that route. Never substitute an unmarked story event for measured overload.

## 33.6 What building our own engine actually entails

A small arm with no contact can be solved analytically. A reliable solver for the full brief must also survive a quadruped planting three feet, a dropped prop striking a moving platform, a gripped cable going slack, a sudden fracture and an animator scrubbing backward through those events. The engineering burden is concentrated in interactions between these cases.

| Work if owned in full | First simple example | Difficult production case | Evidence and reusable starting points |
|---|---|---|---|
| Articulated inertia, gravity and motion | Two-link inverse dynamics | Floating base, inertial offsets, custom joint coordinates, multiple branches, locked axes and closed loops | [Multibody dynamics](https://underactuated.mit.edu/multibody.html) and [Pinocchio algorithms](https://stack-of-tasks.github.io/pinocchio/) |
| Collision geometry and acceleration structures | Sphere on a plane | Convex decompositions, near-coincident faces, rapidly rotating tools, thin geometry, self-collision and shifting contact features | [Jolt architecture](https://jrouwe.github.io/JoltPhysics/) and [Catto on continuous collision](https://box2d.org/files/ErinCatto_ContinuousCollision_GDC2013.pdf) |
| Simultaneous constraint response | A single normal impulse | Competing grips and feet, mass ratios, redundancy, anisotropic friction, transitions between sticking and sliding | [Stewart and Trinkle](https://www.cse.lehigh.edu/~trink/Papers/STicra00.pdf) and [Le Lidec et al.](https://arxiv.org/abs/2304.06372) |
| Time integration and stability | One damped spring | Implicit routing, multiple time scales, changing contacts, actuator saturation, event localization and stiffness changes under damage | [Chapter 27](27-solver.md), [MuJoCo numerical methods](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) and [Small Steps](https://mmacklin.com/smallsteps.pdf) |
| Robustness under edits | Repeat from rest | Restore a noninitial contact, reject a stale plan, branch a loaded spring before rupture and reproduce a release after rewinding | [State and control](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) and [Jolt determinism conditions](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Docs/Architecture.md) |
| Speed, memory and operation | One arm in an empty scene | Many instances, shared props, large temporary contact sets, scene removal during a solve, reproducibility under worker scheduling | [Chapter 31's workload plan](31-validation.md) and [SimBenchmark methodology](https://leggedrobotics.github.io/SimBenchmark/) |

### How a focused custom alternative would work

If existing contact laws prove inadequate, first retain a qualified geometry and multibody implementation. Ask it for consistent masses, free motion, surface witnesses, contact Jacobians and any implicit operator needed for stiff internal elements. Construct the coupled response for only the affected world under a **single** owner. The inventory matters because a black-box simulator returning only final poses cannot necessarily supply these intermediate quantities.

For frozen geometry, let $H$ denote the inertia or the effective integration matrix from [§27.6](27-solver.md). Given a provisional velocity and a set of independent bilateral constraint rows $J$, the map from impulses to relative velocity changes is $W=JH^{-1}J^\mathsf T$. For a normal and frictional contact set the signs, cone, slip direction and active modes are additional conditions. Choosing a new $W$ calculation alone cannot select them. Retain the same witness geometry and drive commands to learn whether the disputed behaviour comes from the solver or from the inputs.

A dense $r$-by-$r$ response matrix has $r^2$ entries. As a deliberately simple size illustration, 40 contact points with three scalar directions each give $r=120$, or 14,400 entries. With 400 such points the 1,200 rows give 1,440,000 entries. At eight bytes per entry these take 115,200 and 11,520,000 bytes, before factors and workspaces. Doubling a dense matrix dimension quadruples storage. Sparse, matrix-free, block and independent-group methods have other trade-offs. These counts describe one matrix representation. Measure actual solver memory and time separately.

A specialist development effort can make sense when one measurable defect blocks multiple important actions. For example, a compliant hand patch might require a resolvable pressure distribution to determine local damage. Evaluate a pressure-based model such as [Drake's hydroelastic approach](https://drake.mit.edu/doxygen_cxx/group__compliant__contact.html) before designing one. A point contact with a correct total reaction does not identify the pressure field. No amount of optimization of a point-contact solver makes missing surface data appear.

### What still has to be built if the engine is adopted

- Calibration of arbitrary skeletons, moving markers, physical dimensions, joint semantics, plausible proxies and explicit assumptions for bare rigs.
- Translation of goals, force curves, conditions and permitted compensations to feasible commands. Replanning for a human, a quadruped or a custom body.
- Per-instance histories, permanent changes, break or release decisions, event ordering, authorization of assistance, recovery and explanations.
- Skeletal mappings, native clock and thread boundaries, undo, checkpointing across application and backend state, playback comparison and animation-only export.
- A test suite independent of the selected engine. Using one library to generate both the result and the only reference makes a shared mistake difficult to detect.

These are central product responsibilities under all the alternatives. Comparing the cost of building a full physics engine to the cost of downloading a library omits most of the actual application.

## 33.7 Why test MuJoCo first and where to challenge that choice?

The first authoring workload is a **controlled articulated figure** with routed efforts, precise contact timing and a need to explain failed tasks. The [MuJoCo 4.2.0 computation manual](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) documents generalized coordinates, transmission moments, forward and inverse quantities, contact regularization and alternative integrators. Its [modeling chapter](https://mujoco.readthedocs.io/en/4.2.0/modeling.html) distinguishes transmission geometry from active force generation. This makes it a strong candidate for obtaining many of the relevant quantities in one physical model. A free rigid prop benchmark alone would reward a different capability.

**Important limits.** Its built-in muscle convention assumes a constant biological tendon length. It cannot by itself stand in for every elastic fibre–tendon model in [chapter 16](16-condition.md). Its soft contact formulation can allow motion or penetration where an ideal rigid calculation predicts an exact constraint. The special treatment of stiff loads in a particular integrator must be verified for the actual element used. [Chapter 37](37-mujoco.md) examines these issues and the differences from the original 3.3.6 research baseline. The [4.2.0 release](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) identifies the proposed evaluation version. Pin an exact build for testing before approving scenes.

**Why direct Jolt remains a serious alternative.** If the dominant workload becomes many interacting rigid characters, falling props, detached parts and game-style collision, test [Jolt 5.6.0](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0) as a complete independent response owner. Its [architecture](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Docs/Architecture.md) is particularly relevant to collision, parallel updates and replay constraints. Measure the additional work needed to obtain routed muscle geometry, bounded recruitment, whole-body dynamics queries, reliable feedback and load histories. A simpler backend with a much larger custom control and observation layer may cost more overall. The reverse can also occur if scenes are dominated by topology changes and contact.

**Do not equate a host wrapper with the underlying library.** The [Godot 4.6 source inventory](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/thirdparty/README.md) lists Jolt 5.4.0. The [contact listener for that build](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/modules/jolt_physics/spaces/jolt_contact_listener_3d.cpp) populates certain reported contact impulses using an estimate. A report from that path cannot be assumed to be the final internal reaction of a fully coupled character. Epic's [substepping documentation](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-sub-stepping-in-unreal-engine?application_version=5.6) describes callback delivery after the last substep. Instantaneous force, solved interval impulse, estimated impulse and delayed notification must remain distinct.

**What would change the recommendation?**

| Finding under controlled comparison | Change to evaluate |
|---|---|
| The reference model works but a native game path cannot observe a load needed for failure | Move the entire interacting set to a core-owned world, or obtain a better native observation. Test gameplay interactions again |
| The independent reference passes quality but misses the budget for an optional Blender preview | Try cached playback, asynchronous previews and a labelled lower-cost preview profile. Preserve the accurate final bake |
| All products must reproduce identical contact transients under equivalent states | Restrict the supported physical world, run one qualified model and version throughout and test repeatability on target platforms |
| Repeated fracture, rigid collision or target platform requirements dominate the benchmark | Advance direct Jolt or another qualified rigid-body option in [chapter 34](34-backends.md) |
| One material or control law is wrong, but a supported extension can supply it stably | Implement and qualify that element while retaining the existing backend |
| All viable engines fail the same identified response law while a focused substitute passes | Own that bounded numerical subsystem. Prove the need separately before owning unrelated collision and integration work |

## 33.8 Keep the core independent without hiding necessary physics

Use the [ports and adapters design](26-architecture.md) for physically meaningful operations. Do not make the mandatory interface so broad that each engine must reconstruct another engine's internals. Equally, an interface that only consumes and returns bone poses cannot support a credible claim about force or fatigue.

| Ability requested by a particular action | What must cross the boundary | If the host lacks it |
|---|---|---|
| Compute reference load | Body properties, actuator mapping and consistent kinematics or dynamics queries | Use a separate predictive model. Label its demand as a prediction |
| Apply bounded effort | Command semantics, frame, direction, clock, limit location and applied interval | Change the actuator mapping or decline the promised physical mode |
| Decide load-driven failure | Trustworthy measurement or bounded estimate at the element, plus history and event side | Show uncertainty, select a supported approximation by agreement, or move the interaction to a solver with the required evidence |
| Undo and resimulate | Compatible checkpoint, warm start where necessary, consumed inputs and world snapshot | Replay from a known earlier state. Do not claim arbitrary rewind in a live world |
| Transfer an approved performance | Evaluated source bone transforms, target hierarchy, time and root policy | Bake or retarget the actual result and verify it as in [chapter 32](32-baked-animation.md) |

The core owns the source definitions, accepted time and meaning of a condition. If a native material maintains an internal plastic offset, that backend is the single updater of that state during the solve. Store or reconstruct it consistently. Do not also advance a duplicate application-side offset. A checkpoint can contain nonportable numerical state even when the project and action remain portable.

A shadow prediction of the player's possible next motion can help choose a motor command. It may never apply a second physical response to the same accepted contact. This distinction also prevents the control optimizer's predicted contact force from being added again by a host. [Chapter 35](35-runtime-choice.md) applies this policy to game integration.


## 33.9 Cost, licensing and long-term ownership

There is no reliable basis here for a dollar estimate, calendar promise or headcount. A more useful comparison separates shared work from the additional cost of each choice. Define costs in one consistent unit, such as loaded engineering days, over a specified support horizon. The following is a proposed accounting identity, with no empirical effort coefficients.

$$
C_{\rm option}=C_{\rm shared}+C_{\rm initial}+C_{\rm integration}
+C_{\rm validation}+C_{\rm operations}+C_{\rm changes}+C_{\rm exit}.
$$

- **Shared** includes the animator tools, reference tasks, calibration, host-facing workflows and bake quality checks needed under every option. Count common tasks once.
- **Initial** includes either a numerical implementation or qualifying a dependency and adapting the physical model. Separate a prototype from a maintainable release.
- **Integration and validation** include the additional host-specific work caused by the choice, the toolchain and platform combinations actually shipped, fault diagnosis and measuring a new release against saved reference cases.
- **Operations and changes** include runtime and authoring resource use converted to the same cost unit where appropriate, performance tuning, upstream changes, specialist support and regression investigation.
- **Exit** covers converting scenes, mapping native material state, preserving old bakes, requalifying results and keeping access to an old version long enough to reproduce past work.

Consider a focused custom component with extra initial cost $\Delta I$ relative to adoption. Let $s$ be recurring per-release effort saved after including the component's own maintenance. In the simplified constant-effort comparison with all other terms equal, the custom path becomes cheaper when $Ns>\Delta I$ over $N$ releases. If $s\le0$ and $\Delta I>0$, that effort argument never justifies it. A mandatory physical capability can still decide the question regardless of cost. Measure change effort on an actual version upgrade, a new rig and a modified failure rule before projecting it.

### Distribution is part of the choice

Treat the following as items for distribution review. Check the agreement and dependency inventory of the exact version shipped.

| Distribution | Source evidence | Consequence for the design review |
|---|---|---|
| Standalone solver or authoring worker | [MuJoCo repository licence](https://github.com/google-deepmind/mujoco/blob/main/LICENSE) is Apache 2.0. [Jolt 5.6.0 licence](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/LICENSE) uses MIT terms | Record the exact build, optional components, accompanying notices, modifications, target platform and any independently licensed assets or file libraries |
| Blender add-on | [Blender Extensions terms](https://extensions.blender.org/terms-of-service/) set GPL v3 or later compliance requirements for add-ons uploaded there. [Blender's licence page](https://www.blender.org/about/license/) provides wider context | Review the chosen distribution channel, the plug-in and any included dependency together. A separate process is a technical design choice, not an automatic licensing conclusion |
| Godot distribution | [Godot's licensing guidance](https://docs.godotengine.org/en/4.6/about/complying_with_licenses.html) discusses engine and third-party notices | Inventory both the host build and anything added through the integration |
| Unreal distribution | [Epic's Unreal Engine agreement](https://www.unrealengine.com/eula/unreal) includes a non-compatible licences provision | Keep Blender-specific dependencies outside the Unreal distribution. Review the shared core, libraries, packaging and precise agreement applicable to the release |

The fact that the standalone **animation file** plays without a solver materially reduces the dependency burden for an ordinary recipient. A studio delivering only a baked performance and a publisher shipping a running physical character make different distributions. Asset rights still require their own review under [chapter 30](30-standalone.md).

## 33.10 Portability, versioning and the cost of changing our mind

[Chapter 42](42-continuity.md) covers licensing changes, abandonment, offline recovery and the tests for a replacement.

Keep project quantities in the [canonical frames and units](07-game-engines.md). Store the intended physical interpretation, application state, supported features, model revision, numerical profile and reference observations alongside each approved take. Preserve a playable bake even if an older numerical model becomes unavailable. A backend-specific contact cache can be useful for exact replay of that build without becoming a permanent project interchange format.

For a backend upgrade or migration, use the following review.

1. Reproduce the historical case with its original profile where available. Keep the old take and inputs.
2. Verify mass, axes, support, actuator law, clocks, event order and default values in the candidate. A changed default is a changed model until justified.
3. Compare the first divergent physical quantity with the analytical tests, then the whole take. Classify geometry, timing, controller and integration changes separately.
4. If a prior checkpoint is incompatible, restart from portable physical state with a verified lead-in or from the beginning. State the resulting level of reproducibility.
5. Give the artist a new candidate take and a difference report. Never replace an approved physical failure with an apparently improved success without approval.

For evidence that version changes can matter, the [MuJoCo 4.2 changelog](https://mujoco.readthedocs.io/en/4.2.0/changelog.html) describes changes in tendon behaviour, numerical integration and deformable response across releases. The [Jolt 5.6 release notes](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0) document changes to friction. A portable definition plus explicit acceptance tests is a stronger migration strategy than assuming every future library interprets an old setting identically.

## 33.11 A decision rule for the next review

1. **Test the model before the choice of library.** Use [the independent cases](36-solver-trials.md). A solver cannot infer the mass of a hollow prop from its outline, choose an unstated bracing preference or predict a stress concentration from one unlocated scalar force.
2. **Choose the smallest change that passes the required behaviour.** Check units and command semantics, then settings and time resolution, then a controller or material extension, then a different backend or a focused numerical replacement.
3. **Require evidence separately for all three products.** A successful offline bake earns no live-game guarantee. A fast game response cannot establish accurate spring history in the authoring reference. Optional live Blender performance has its own acceptance test.
4. **Commission a complete engine only if the missing capability spans most of the numerical system.** Identify a reproducible failure in more than one serious candidate, demonstrate that component-level changes cannot meet the requirement, and compare lifecycle and validation cost against a bounded design that does meet it. If the issue is missing host observation, a new engine still needs to own the affected bodies or gain that observation.

**If we adopt an engine.** Build the shared character model, controls and physical explanations. Test an adopted multibody engine for authoring. Test baked playback in both games. For a live trial, start with the same backend for a self-contained scene. Add native response trials where the game must retain the interacting world. Develop only those extra mechanics whose observable behaviour demands them. The current evidence supports this direction. Final library selection, production viability and platform commitments depend on the trials.

[Compare candidates](34-backends.md) · [Game runtimes](35-runtime-choice.md) · [Qualification trials](36-solver-trials.md) · [MuJoCo in detail](37-mujoco.md)
