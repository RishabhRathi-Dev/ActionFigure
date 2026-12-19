# ActionFigure · How to direct physics-based animation from A to B

**Master design and research review · 19 December 2026 · C++20 project, mathematics and memory ownership**

[C++20 project](66-cpp-project.md) · [Math libraries](67-math-libraries.md) · [Memory ownership](68-memory-ownership.md) · [Hexagonal architecture](26-architecture.md) · [Animator controls](19-controls.md) · [Sources](SOURCES.md)

**C++20 is the selected implementation language.** Start with [chapter 66 · Repository and dependencies](66-cpp-project.md). The proposal separates authoring from runtime execution, keeps Eigen private and assigns one writer to each coupled physical group. The [lift-to-crank example](64-profile-study.md) supplies the first reference data.

**The animator decides what happens, when it happens and how it should feel.** ActionFigure uses physics to help create the movement, explain its consequences and offer edits. The artist chooses what stays fixed, where the system can help and when a deliberate exaggeration should win.

**Start with [the same hand motion on four different bodies](figures/body-blind.gif).** The package moves identically. Watch the head, chest and hips before reading the intended directions. [Chapter 62 · Who leads, follows or resists?](62-whole-body-performance.md) explains the timing, the exact joint contributions and what the feet have to support.

**Start with the arm alone.** Give the character a 1 kg package. Lift it 20 cm forward and 30 cm up in one second. The actor might be eager to show it or reluctant to let it go. The same two hand keys can support either reading.

![Three drawings of the loaded arm at the same frame show how timing changes the performance.](figures/direct-the-lift.svg)

**Watch [four performances without labels](figures/arm-comparison.gif)** and decide what the character seems to be doing. [Chapter 61 · The creative movement planner](61-creative-planner.md) uses the same two keys to direct confidence, hesitation, anger and exhaustion. Compare the [labelled takes](figures/arm-performances.gif) with their [progress and speed graphs](figures/arm-acting-curves.svg).

[Chapter 60 · Direct the performance between two keys](60-directing-motion.md) covers the wider editing workflow. Compare takes, protect the part you like, revise just the opening and inspect the physical consequences if useful.

### What this means for the product

- **Start with keys, a sketch or existing motion.** A prepared figure should be directable without editing a muscle or choosing a numerical solver. An uncalibrated rig can still be posed and animated.
- **Protect the artist's work.** Keep locked keys, events and approved intervals. Offer revisions as separate takes. Show the affected frames and let the artist accept, adjust or reject the change.
- **Choose where physics participates.** Use Physical, Assisted or Authored control for the chosen scope. An authored hand can follow an exact arc while a loose strap responds to gravity. Keep the response at the boundary explicit.
- **Preserve creative freedom through export.** A physical warning can inform an intentional choice. Deliberately authored motion remains a valid animation to save and bake. Keep any claims of physical validation separate.

**Next design test.** Can an artist shorten a lift, retain a favourite pose and the entire finish, compare a small correction, then take the approved animation into the receiving application? Measure unwanted changes and time to approval. Full anatomical rigging and live recovery remain separate capabilities to validate.

The design in this guide preserves the **requested performance**, the **physical capability of the figure** and the **realized movement** as separate records. The animator can revise one and see what has to change in the others. The analysis is organized around worked examples, with direct citations, derivations and explicitly chosen fictional parameters. It contains no implementation or recorded product benchmarks.

**Full three-workflow goal** · [Live engine integration](29-game-hosts.md) · [Blender animation plug-in](28-blender-host.md) · [Standalone editor](30-standalone.md) · [Baked skeletal animation](32-baked-animation.md)

| Workflow | What the user does | Required output |
|---|---|---|
| 1 · Engine integration | A game in Godot or Unreal supplies player actions, targets, contacts and changing conditions while it runs | Real-time movement, reactions, updated physical state and gameplay events |
| 2 · Blender integration | An animator directs a shot through a plug-in, reviews the solved movement and approves a take | Animation in Blender as a reusable baked Action. Live physics preview is optional |
| 3 · Standalone application | An animator imports a model or skeleton, or creates a rig, then defines its physical behaviour and animates it | A baked skeletal animation file for an existing compatible rig, usable without the solver or plug-in |

**Shared foundation** · [Core and ports](26-architecture.md) · [Solver mathematics](27-solver.md) · [Validation](31-validation.md)

**Solver decision** · [Build or adopt](33-solver-decision.md) · [Compare libraries](34-backends.md) · [Live game physics](35-runtime-choice.md) · [Selection trials](36-solver-trials.md) · [MuJoCo in depth](37-mujoco.md)

**Material and solver independence** · [Springs and permanent deformation](41-springs.md) · [If MuJoCo changes or disappears](42-continuity.md)

**Design a full 3D quadruped** · [Muscles and physical rig](57-quadruped-3d.md) · [Balance and turns](58-quadruped-balance.md) · [Flight, landing and controls](59-quadruped-control.md)

**Import or create a rig** · [Rig Designer](54-rig-designer.md) · [Walk, run and jump](55-quadruped-movements.md) · [Muscle layout, strength and controls](56-quadruped-design.md)

**Design a rig from movements** · [Count and place muscles](51-muscle-placement.md) · [Worked tail layouts](52-tail-layouts.md) · [Placement controls](53-placement-controls.md)

**Movement planner** · [Custom actuators and body plans](50-custom-muscles.md) · [How to time each muscle](48-muscle-planner.md) · [Seven-muscle schedule and forward checks](49-planned-reach.md)

**Inside our solver** · [Coupled equations](46-coupled-step.md) · [Two numerical arm tests](47-arm-step.md)

**Can one skeleton represent anything?** · [Mechanical examples and counterexamples](44-representation.md) · [Fluids, fracture and export](45-changing-objects.md)

**Current proposal for review** · [Building an independent animation solver](43-own-solver.md) · [One MuJoCo backend](39-mujoco-everywhere.md) · [Physical consistency](38-consistency.md) · [Baked animation first](40-baked-scope.md)

Compare a specialized in-house solver against the shared MuJoCo reference on the same authoring tasks. Keep baked skeletal animation as the proposed first deliverable. The table above describes the full product. Live game reactions need a later qualification or an early trial if player intervention is essential from day one.

## Choose a starting point

**For a first review**, [direct one lift three ways](60-directing-motion.md), then [inspect the keys and graphs](25-arm-workflow.md). The chapters on physical mechanisms, simulation and full-body motion are available when the shot needs them.

**For the full 3D quadruped**, begin with [the mass and joint model](57-quadruped-3d.md). Follow the [diagonal support problem and the turning stride](58-quadruped-balance.md), then [the tail, takeoff, landing and animator walkthrough](59-quadruped-control.md).

**For the two-hinge quadruped**, start with [the two ways to build the same rig](54-rig-designer.md). Read [the three physical tests](55-quadruped-movements.md) for the mechanics or go directly to [the twelve-pull design, alternatives and animator walkthrough](56-quadruped-design.md).

**For automatic muscle placement**, begin with [the animator’s decisions](53-placement-controls.md). Then follow the [jaw attachment calculation](51-muscle-placement.md) and [the deadlines that change the tail rig](52-tail-layouts.md).

**For a custom rig**, begin with [chapter 50](50-custom-muscles.md). Test a three-joint tail and a quadruped unloading one paw. The core should work from authored geometry, forces, contacts and tasks. The human arm is a reference example.

**For the muscle command schedule**, start with section 19. [Chapter 48](48-muscle-planner.md) shows how to work backward from a deadline. [Chapter 49](49-planned-reach.md) gives the numerical curves, a faster variant and the resulting tracking errors.

**For the mathematics of one physical timestep**, begin with section 18. Work through [the joint and muscle equations](46-coupled-step.md), then [the moving arm and shelf tests](47-arm-step.md).

**For the limits of a universal skeleton**, begin with section 17. Try to distinguish two opposite folds in [chapter 44](44-representation.md), then follow the changing load on a hand through a pour in [chapter 45](45-changing-objects.md).

**For the spring model and long-term dependency decision**, start with section 15. [Chapter 41](41-springs.md) compares forces and movement after overload. [Chapter 42](42-continuity.md) describes how to preserve old takes and test a replacement.

**For the scope and consistency decision**, begin with section 14, then follow the hand hitting the door in [chapter 38](38-consistency.md), the workshop in [chapter 39](39-mujoco-everywhere.md) and the animator's delivery decision in [chapter 40](40-baked-scope.md).

**For the build-versus-adopt decision**, compare the reference proposal in section 13 with the independent route in section 16 and [chapter 43](43-own-solver.md). The live game and offline calculations have distinct requirements.

**For the host-independent design**, read section 12 below, then [chapter 26](26-architecture.md). To assess the standalone product, follow [the editor workflow](30-standalone.md) and [the skeleton-only bake](32-baked-animation.md).

**For a hands-on reading path**, begin with [chapter 25, Directing the loaded arm](25-arm-workflow.md). Block the grip, compare two timing edits, then try a weakened shoulder, a contact-force target or a longer reach. The chapter separates the two authored hand keys from calculated poses, required efforts and the results a physical simulation would have to measure.

| I want to understand… | Suggested reading order |
|---|---|
| The experience of directing a shot | [Controls and keyframes](19-controls.md) → [Force, timing and the door](20-graphs.md) → [Other kinds of movement](21-movement.md) |
| The mathematics from the beginning | [Mechanics](01-mechanics.md) → [Targeting](02-targeting.md) → [Simulation](03-simulation.md) → [Choice among valid motions](12-motion-selection.md) |
| How a mesh becomes an active figure | [Mesh properties](04-meshes.md) → [Physical skeleton](13-rig.md) → [Worked arm](14-arm.md) → [Joint contributions](15-demand.md) |
| Muscle, spring, joint and bone failure | [Strength, fatigue and breakage](16-condition.md) → [Door force and compensation](20-graphs.md) → [Replay and transfer](23-interchange.md) |
| Moving the entire body in real time | [Articulated mechanics](11-characters.md) → [Support changes](17-locomotion.md) → [Local and coordinated solves](18-realtime.md) |
| A physical prop, its environment and its owner | [Wind and props](05-forces-props.md) → [Complete spinning throw and catch](10-case-study.md) → [Delivery](07-game-engines.md) |
| How one solver serves multiple applications | [Architecture](26-architecture.md) → [Numerical model](27-solver.md) → [Acceptance tests](31-validation.md) |
| How a take reaches an animator or player | [Standalone and file exchange](30-standalone.md) → [Blender authoring](28-blender-host.md) → [Godot and Unreal](29-game-hosts.md) |
| Whether the design merits further work | [Feasibility](09-design.md) → [Existing market](08-market.md) → [Character workflow comparisons](24-workflows.md) → [Review tests](22-review.md) |

## 1. What the animator decides and what the system may change

Imagine the animator sets the hand's key at frame 60. The target is a door handle. Merely interpolating between the start and end poses leaves the most important questions open. Does the character touch gently, brace against the door, force it open or lose the grip? A useful editor exposes those decisions first and lets the animator leave the remaining details to the model.

| Decision | Artist can specify | Calculation or check |
|---|---|---|
| What moves? | Hand, bone, prop handle, garment edge, whole figure, gaze or surface | Resolve the marker in the appropriate rigid, deforming or aggregate frame |
| What must happen? | Pose, region, direction, force, impulse, spin, contact or release | Convert the goal to measurable quantities and permitted errors |
| When? | Time, window, beat, phase, dwell or event order | Determine required velocities, loads, preparatory motion and room to stop |
| By what means? | Available muscles, motors, springs, grips, support, wind, external aid | Enforce dynamics and identify where reactions and work come from |
| With what freedom? | Required and preferred axes, body participation, style, sequencing and alternatives | Allocate the motion and effort among feasible joints and contacts |
| In what condition? | Weakness, lost activation, fatigue, overload, previous damage, yield or rupture | Update capacity, rest lengths, failure limits and surviving connections |
| What follows? | Hold, pass, settle, recover, detach, fall or hand off to gameplay | Preserve the ending velocities, support, stored energy and structural history |

### Animator control reference

The five editing areas are the viewport, movement editor, timeline, graph editor and physical condition editor. The physics inspector explains why the result differs from the request. Open only the controls relevant to the shot.

| Level | What the animator directs | Where to find it |
|---|---|---|
| 1 · Intent | Subject, marker, A and B, start state, timing and arrival | [Selection, equilibrium and participation](19-controls.md) |
| 2 · Performance | Path, progress, posture, anticipation, follow-through and permitted adaptation | [Loaded arm settings, keys and alternate takes](25-arm-workflow.md) |
| 3 · Physical behaviour | Strength, muscles, springs, damping, forces, contacts, fatigue and damage | [Physical condition and failure](16-condition.md) |
| 4 · Technical direction | Actuator settings, limits, priorities, solver diagnostics and comparison of takes | [Control dictionary and warnings](19-controls.md) · [Review criteria](22-review.md) |

[Chapter 20, §20.6](20-graphs.md) lists **all 19 graph groups** with units, editable quantities and automatic calculations. Each curve has one of four roles. An **Input** changes a model or reference, a **Target** requests an outcome, a **Limit** bounds the solution and a **Result** reports a prediction or measurement. To revise a result, promote it to a new target and compare takes.

### The physical contract

Let $q$ describe pose including the base, $\nu$ the corresponding velocities and $z$ internal history such as activation, stretch and damage. On a smooth interval one standard form of the equations is

$$
\dot q=N(q)\nu,\qquad
M(q)\dot\nu+b(q,\nu)=S^\mathsf T\tau+J_c^\mathsf T\lambda+f_{\rm passive}+f_{\rm external}.
$$

Read the second equation as an accounting of all causes of acceleration. $M$ describes inertia. The bias $b$ includes gravity under this convention. $S$ selects the driven axes. The torque $\tau$ is what the actuators deliver, subject to $z$. The contact Jacobian $J_c$ maps velocity to contact motion and its transpose maps contact forces $\lambda$ back to the body. Other passive and external loads enter separately. A free root has no hidden motor. At impacts use momentum jumps. At structural changes update the surviving bodies, loads and state.

This is the [multibody formulation explained by MIT](https://underactuated.mit.edu/multibody.html) and [MuJoCo](https://mujoco.readthedocs.io/en/3.3.6/computation/) in the notation of [chapter 11](11-characters.md). The artist's target is a further requirement on the motion. If a selected hand point has world position $H(q)$, then $H(q(T))=B$ constrains the final pose. The equation says nothing about how the hand stops. A hold also needs appropriate velocity and sustainable reactions. A punch needs a chosen incoming state and an impact model.

The proposal uses a **physical** mode with declared mechanisms, an **assisted** mode with identified additional actions and an **authored** mode for a prescribed performance. A world pin supporting a hand can do work or carry a reaction. It should remain visible in the explanation even when its effect is artistically desirable.

## 2. What gives a skeleton the ability to act?

A skeleton is a useful reduction for an articulated figure. Render weights describe how the surface follows it. Physical segments need mass, inertia and contact geometry. Joints define permitted relative motion. Passive structures resist deformation. Active elements supply effort. A task tells those elements what to try to accomplish. Conflating any of these can create a character that looks correct at rest and fails as soon as it touches something.

- **Mesh and rig.** A visual bone may be an unweighted helper, a twist distributor or a representation of several physical bodies. A dense cape can follow a coarse simulated sheet. The [120 g cape example](13-rig.md) increases the grid from 63 to 221 nodes while conserving mass. A sheet needs lateral coupling, shear, bend and contact in addition to vertical chains.
- **Muscle and tendon.** A spring captures part of the elastic response. Active force also depends on activation, available capacity, contraction speed, length and leverage. Opposing muscles can stiffen a slack system while using some of its torque reserve. More strength alone cannot guarantee stable movement. [Chapter 16](16-condition.md) derives the distinctions.
- **Equilibrium.** Gravity and a fixed spring with damping can produce settling. A free object can coast, an undamped oscillator can keep moving, a balanced upright pose can be unstable and walking can return to a moving cycle. Decide whether the action should settle, continue, recover or intentionally fall. [Energy derivation](13-rig.md) · [Cyclic motion](17-locomotion.md)
- **Custom body plans.** The same kinematic and momentum equations can apply to a human, quadruped, mechanical arm or unusual skeleton. Each still needs usable joints, actuator paths, contact surfaces and environmental reactions. A walking strategy cannot establish how a wing, wheel or fin produces propulsion. [Movement comparisons](21-movement.md)

## 3. From the wrist to a step

Use metres, kilograms, seconds and radians for the calculations. In the character examples X is forward, Y points left and Z is up. The side view uses $(x,z)$. The original prop shot uses 24 frames per second starting at frame 1. The character timing examples generally use 60 fps starting at frame 0. Always subtract the two frame numbers before dividing by the frame rate.

### Reach, leverage and demand

Place a shoulder at $(0,1.40)$ m. The upper arm, forearm and hand marker offset measure 0.30, 0.25 and 0.10 m. The loaded hand moves from $(0.35,1.10)$ to $(0.55,1.40)$ m. The level-hand condition fixes the wrist once the marker is known. Geometry determines the elbow bend and shoulder rotation on the selected branch. Dynamics determines the load. [Chapter 14](14-arm.md) works through every step including the moving forearm's inertia, gravity, muscle tensions, actuator limits and a three-dimensional extension.

![Side view of the three arm poses and the change in static torque as the shoulder advances](figures/leverage.svg)

| Change | Calculated result | Meaning for the animator |
|---|---|---|
| Complete the original one-second move | Shoulder, elbow and wrist end near −31.59°, 70.53° and −38.94° | The wrist compensates to keep the hand level |
| Cut duration to 0.5 s | Elbow needs about 9.30 N m at quarter phase against 8 N m available | Keep the beat by changing the movement, leverage, load or physical assistance |
| Move B forward to $(0.70,1.40)$ | A fixed shoulder leaves 50 mm of geometric shortfall | The problem now needs another degree of freedom or a changed goal |
| Preserve 20° of elbow bend | At least 58.29 mm horizontal advance at the original height | Protraction or a lean can restore geometry while exhausting effort reserve |
| Account for 10 N opposing muscle tension | The same-height final hold needs approximately 103.18 mm of advance under the model | A 9 cm combined advance fails the assumed limit. A 12 cm advance leaves about 0.423 N m static reserve |
| Permit the opposing cable to relax fully | Required same-height advance drops to 83.35 mm | A change in bracing can change the choice to step, with other stability implications |

### How much should each joint contribute?

A small hand displacement obeys $J\Delta q=d$. A hand wrench $w$ generates generalized load $J^\mathsf T w$. These two uses of the same geometry answer different questions. For five movable axes and three target components a chosen cost can favour some contributions over others. [Chapter 15](15-demand.md) calculates the complete matrix, solves for the increments, checks the nonlinear error and then changes the participation rules.

![The wrist moves downward while the shoulder and elbow lift the hand](figures/sharing.svg)

The wrist's −2.4 mm contribution keeps the hand level during a net upward movement of 6 mm. A negative contribution can be essential. A torque-free hinge axis can still carry substantial force. Diagnosing weakness or breakage requires knowing which measurement matters.

### When the base has to move

The 12 cm shoulder shift is an endpoint result. To turn it into a step requires enough time to shift load, free a foot, clear the floor, place the foot and accept weight while still controlling the hand. [Chapter 17](17-locomotion.md) studies a separate 1.2 m journey from rest to rest. A seven-swing, 4.4 s walk can be retimed to 3.5 s by changing the pressure history. Under the example timing bounds it cannot be shortened to 3.0 s with the same swings. Five revised swings can satisfy the reduced model in 3.0 s at higher force and friction demands.

![Four successive quadruped support triangles, projected centres of mass and unloaded paws](figures/crawl.svg)

For the 40 kg quadruped, the example unloads the left hind paw, then left fore, right hind and right fore. The order is conditional on posture and force limits. The calculation checks each remaining triangle, individual loads and a joint moment cap. A different initial mass distribution, disabled limb or desired gait may select another order.

[Real-time coordination](18-realtime.md) keeps local spring, activation and damping laws separate from the coupled response of the articulated body. A near-term whole-body solve tests a chosen set of contacts. Predictive planning considers alternatives when a support may have to move. The example update rates are evaluation proposals. No universal real-time rate follows from the number of bones.

## 4. What changes when an animator edits a curve?

A key can request a state, constrain an interval or cause an event. A graph can command a model input, describe a target, display a limit or reveal what happened. Keeping these roles visible is essential in the following shot.

![A weakened first hand can supply only 20 N toward a 30 N press until a second hand contributes](figures/door.svg)

From frames 10 to 60 the hand moves quickly and then slows before contact. By frame 72 it asks for 30 N. At frame 84 the available extensor force falls by half. At the original posture the first hand can now sustain only 20 N. A second hand is allowed to contribute starting at frame 96. With the specified ramp the idealized combined shortfall is 2.5 N s. [Chapter 20](20-graphs.md) derives the timing curves, peak accelerations, pressure ramp, missing impulse and possible compensation. [Chapter 23](23-interchange.md) asks how to detect a receiver that silently smooths the event.

Physical condition can depend on the history. A tendon stretched and unloaded in the [bilinear example](16-condition.md) retains 7.5 mm of permanent extension. At 10 mm extension from the original rest length it carries 50 N where a fresh one carries 200 N. Elasticity, permanent stretch and rupture require distinct responses. A broken bone stops serving as a continuous support. Its fragments retain mass, velocity and any surviving attachments. A disabled muscle drive can leave a passive connection intact.

The distinction also matters for editing time. Physical retiming recomputes velocity, force, fatigue and contact. Cinematic retiming changes which instant of an approved take is shown. It can preserve a performance that would have required different forces if executed at the displayed speed.

## 5. A prop tests the same principles

An animator wants a tool to leave one hand, cross a four-metre opening, turn once and arrive in a second hand one second later. The animator knows the start and end poses. **What additional information determines the motion between them, and how can we tell whether that motion is physically possible?**

The answer depends on who or what can exert force during each part of the action. While the tool is held, the hand supplies force and torque. In flight, gravity changes the velocity and the body's inertia influences how it turns. At contact, the receiver has to carry away momentum. A trajectory that puts the handle exactly in the palm can still require an impossible catch.

The prop also gives us a known numerical case for comparing choices of path, environmental loads, obstacle clearance and the information that survives export.

### Findings from the prop, rail and mesh comparisons

| Finding | Evidence from the worked problems | Design consequence |
|---|---|---|
| Two points may leave infinitely many solutions, exactly one or none | Under constant gravity a fixed-time throw has a unique initial velocity. A driven rail admits many force histories. Adding an impossible stopping requirement removes every solution. | Identify what may supply force, and when, before choosing an interpolation or optimization method. |
| A centre hit can hide a collision | A rotating tool appears to clear a panel by 26.25 mm at its apex. A corner is already inside the panel one frame earlier. | Track the material feature that matters and the volume occupied between poses. |
| A stationary grip can conceal a violent swing | An ideal pin stops the grip in the worked shot, yet the tool retains about 18 J of kinetic energy. | Specify which directions of motion the grip can restrain and whether it can transmit a couple. |
| A smooth curve may demand more force | Four metres in one second from rest to rest can require 32 N or 46.19 N for the same mass, depending on the selected profile. | Separate physical limits from preferences for ease-in, ease-out and smoothness. |
| A precise prediction can be fragile | A flight fitted to one wind speed misses by more than 11 cm after a 1 m/s change in either direction tested. | Compare sensitivity to the actual capture tolerance before trusting an accurate nominal result. |
| A mesh does not specify a unique physical body | A sliding block stops at 4 m while a sphere with the same initial speed and ground friction reaches about 6.04 m in one second. | Geometry, permitted rotation, mass distribution and the changes between sliding and rolling all matter. |

The [full shot analysis](10-case-study.md) derives the geometry, incoming momentum, grip reactions and wind results. [Feasibility](09-design.md) derives the sliding and rolling cases. [Motion selection](12-motion-selection.md) proves why the alternative force profiles disagree.

## 6. What determines a physically meaningful motion?

A key pose tells us where the object is. A physical state also describes how it is moving. The very same pose at B could be the first instant of impact, the midpoint of a swing, or a body resting on a support. The next instant is different in each case.

For one unconstrained rigid body, a useful description is the centre-of-mass position $\mathbf x$, orientation $R$, linear velocity $\mathbf v$ and angular velocity $\boldsymbol\omega$. To predict their evolution we need mass, inertia, forces, torques and any contacts. The centre of mass is abbreviated COM. With constant mass, in an inertial frame,

$$
m\ddot{\mathbf x}=\sum_i\mathbf F_i,
\qquad
\frac{d\mathbf L_C}{dt}=
\sum_i(\mathbf p_i-\mathbf x)\times\mathbf F_i+
\boldsymbol\tau_{\rm applied}.
$$

A push through the centre changes linear momentum. Moving the same push to the handle can add spin. Moving mass farther from the rotation axis can reduce that spin even when the exterior looks identical. These are the linear and angular momentum balances developed in [OpenStax on Newton's second law](https://openstax.org/books/university-physics-volume-1/pages/5-3-newtons-second-law) and [Baraff's rigid-body notes](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf).

There are three related questions that are easy to confuse.

- **Forward dynamics.** Given a release and the loads, where will the object go? This predicts a motion.
- **Inverse dynamics.** Given a desired motion, which forces and moments would explain it? This can expose a missing physical cause. Some force distributions are nonunique.
- **Trajectory synthesis.** Given an outcome and a set of permitted interactions, which motion can achieve it? This may require choosing contact times, forces, poses, or a criterion for comparing several valid motions.

The third question is at the heart of directed physics-based animation. [Witkin and Kass's spacetime formulation](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf) and [Popović et al. on editing rigid simulations](https://graphics.stanford.edu/courses/cs448-01-spring/papers/popovic.pdf) address how an artist's desired outcome can constrain the physical explanation.

## 7. The simplest shot reveals the structure of the problem

Work in metres, kilograms and seconds with Z upward. Consider a 2 kg object released at $\mathbf A=(0,0,1)$ m. It must pass through $\mathbf B=(4,0,1)$ m at $T=1$ s. The only acceleration is $\mathbf g=(0,0,-9.81)$ m/s². Integrating this acceleration twice and rearranging gives

$$
\mathbf x(T)=\mathbf A+\mathbf v_0T+\tfrac12\mathbf gT^2,
\qquad
\mathbf v_0=\frac{\mathbf B-\mathbf A}{T}-\tfrac12\mathbf gT.
$$

The horizontal distance requires 4 m/s forward. Gravity would lower the object by 4.905 m in one second, so an initial 4.905 m/s upward component exactly compensates. At 24 frames per second, release on frame 1 and arrival on frame 25 are one second apart.

| Instant | COM position in metres | Velocity in metres per second |
|---|---|---|
| Release, frame 1 | (0, 0, 1) | (4, 0, 4.905) |
| Apex, frame 13 | (2, 0, 2.22625) | (4, 0, 0) |
| Arrival, frame 25 | (4, 0, 1) | (4, 0, −4.905) |

The laws come from [OpenStax, projectile motion](https://openstax.org/books/university-physics-volume-1/pages/4-3-projectile-motion). [Chapter 2](02-targeting.md) derives the variants for fixed speed, chosen apex, moving targets and a deliberate bounce.

![Three gravity-only trajectories between the same two positions, each with a different allowed time](figures/flight.svg)

**What the endpoints leave out.** At arrival the body is travelling at 6.329 m/s. If it is simply frozen, the unexplained linear impulse is $(-8,0,9.81)$ N s. A frictionless horizontal landing surface could remove the vertical component, while the object would keep moving forward. A passive body cannot stop at this particular B under gravity alone. The missing action belongs to the receiver or another interaction. [Impulse–momentum theorem](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions)

Even the seemingly intuitive request for a slower throw deserves care. Lengthening the flight lowers the necessary horizontal speed but increases the necessary vertical launch speed. The total launch speed is smallest at about 0.903 s for the 4 m equal-height gap. Beyond that duration the longer throw needs more launch energy. This trade-off follows from minimizing $D^2/T^2+g^2T^2/4$, the squared launch speed.

## 8. The handle and the centre follow different paths

For a marked point fixed at body offset $\mathbf r_B$,

$$
\mathbf x_G=\mathbf x_C+R\mathbf r_B,\qquad
\mathbf v_G=\mathbf v_C+\boldsymbol\omega\times R\mathbf r_B.
$$

In the [worked throw](10-case-study.md), the grip is 15 cm from COM. Give the tool a full turn about a principal axis during the second of flight. At the instant the centre stops rising, the grip is already moving downward at 0.942 m/s. At the final frame the orientation has returned to its starting value, which is also the final orientation of a tool that never spun at all.

That single change introduces three different problems.

**Clearance.** A rotating corner can reach a barrier before the centre passes above it. The case study finds an actual penetrating corner and then derives a conservative timing change that guarantees clearance for the specified box and panel.

**Release.** Starting from rest, a single impulse at the grip chosen to deliver the desired translation creates far too much angular momentum. The resulting spin would exceed seven turns per second. The intended one turn needs a different line of action, additional torque or motion already built up while the prop is held.

**Catch.** The impulse necessary to stop COM produces angular impulse in the wrong direction at the marked grip. The receiver must also supply an angular impulse of about 1.681 N m s. A pin can stop the grip while allowing the tool to swing. A torque-transmitting grasp can stop more degrees of freedom, but the load has to go somewhere. A proposed 0.10 s moving stop requires a peak hand force of at least 142.33 N under the simplified load assumptions. These are consequences of [force and moment balance](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-4-wrenches/) and [conservation of angular momentum](https://openstax.org/books/university-physics-volume-1/pages/11-3-conservation-of-angular-momentum), with the full numbers in [chapter 10](10-case-study.md).

For an animated character this reasoning runs back through the wrist, elbow, shoulder, torso and feet. A keyed hand can be prescribed to move through any trajectory. A physical arm needs enough joint speed, torque and balance to deliver it. [Chapter 11](11-characters.md) shows why a reachable hand position can still have an unreachable instantaneous velocity.

## 9. The difference between possible motion and preferred motion

A motor-driven carriage can add and remove energy throughout its travel. Put the same 2 kg on a horizontal guide. It must travel 4 m in 1 s and finish at rest. Let peak horizontal force be 36 N. Which curve should it follow?

| Question asked of the motion | Peak force required | Outcome |
|---|---:|---|
| What is the smallest possible peak force? | 32 N | Feasible with a sudden switch from acceleration to braking |
| What minimizes integrated squared force without a cap? | 48 N | The optimal cubic for this criterion violates the cap |
| What minimizes that same cost while respecting 36 N? | 36 N | Feasible with a different acceleration history |
| What minimizes integrated squared jerk with stationary, zero-acceleration endpoints? | 46.19 N | The selected quintic violates the cap |

The [derivations in chapter 12](12-motion-selection.md) explain each result. They also show why simply clipping the cubic at 36 N stops the object **343.75 mm short**. Once the allowable rate of force change is limited as well, even the existence of a one-second solution can change.

![The same quintic rest-to-rest motion demands a lower peak force when its duration increases from one second to one and a quarter](figures/force.svg)

The physical law is the same in every row. The objective and the permitted interactions change. Ease-in and ease-out are useful ways to describe appearance, but their second derivatives imply actual force demands. An expressive action can deliberately include sharp impacts, abrupt unloading or a free swing. A universal smoothness preference can suppress those events. [Flash and Hogan](https://graphics.cs.cmu.edu/nsp/course/15-464/Fall05/papers/flashHogan.pdf) provide a specific scientific context for minimum-jerk reaching motions. Its relevance must be judged against the action being animated.

## 10. Uncertainty can dominate the mathematics

Allow air to move sideways at 5 m/s. In the isolated translation example, choose a fixed effective reference area and quadratic drag opposing the motion relative to air. Those aerodynamic assumptions are explicit in [chapter 5](05-forces-props.md) and [the wind comparison](10-case-study.md).

![In a top view, the vacuum release falls short and drifts downwind. The adjusted release initially points into the wind.](figures/wind.svg)

The original launch now misses by 0.503 m in three dimensions. The revised launch reaches the target in the chosen model. Holding that launch fixed and changing the wind to 6 m/s produces a 132 mm miss. Increasing the numerical resolution of this smooth example makes much less difference than changing that one environmental input.

This result matters for an arbitrary imported mesh. An artist may know the exterior shape but have no reliable mass, centre of pressure or drag coefficient. Inferring all of them from one trajectory can be mathematically impossible. The [mesh analysis](04-meshes.md) compares equal-looking mass distributions, and the [feasibility analysis](09-design.md) shows which observations distinguish parameters and how errors propagate. [NASA Glenn](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/) explains why the reference area and drag coefficient must be defined together.

## 11. What a design can reasonably promise

| Artist's intention | Defensible physical treatment | The critical limitation |
|---|---|---|
| Give an ordinary rigid prop a timed flight | Derive its launch or search permitted release conditions | A particular launcher, obstacle or arrival condition may exclude it |
| Make a prop feel heavy | Change inertia and required effort, include preparation, recoil and braking | Mass alone leaves gravity-only flight unchanged for a given release state |
| Bring an arbitrary mesh | Decide what can move, infer only supported geometry, specify missing physical properties | Identical outer surfaces can represent solids, shells, articulated parts or deformable material |
| Add wind and secondary motion | Define relative air motion, area, loading points and coupling | Artistic field controls, acceleration and physical airspeed have different meanings |
| Produce walking, lifting or throwing by a character | Combine reachable poses, joint dynamics, support and feedback | A plausible still pose can hide impossible transitions |
| Preserve an approved shot across tools | Compare sampled world-space motion of relevant features, including event times | A baked take can lose the causes of its motion |
| Let a player change the outcome | Transfer a valid physical state and define how the body reacts | Live contact response can differ across engines even if the initial pose agrees |

The feasibility question should be settled per action. For a fixed cinematic, preserving the visible result may be sufficient. For an editable physical scene, the forces, contacts and initial state matter. An interactive game needs a rule for disturbances and events that never appeared in the original shot. [Blender](06-blender.md) and [game-engine interoperability](07-game-engines.md) analyse those differences.

There is also a market distinction. [Houdini Ballistic Path](https://www.sidefx.com/docs/houdini/nodes/sop/ballisticpath.html) and the [INERTIA vendor description](https://superhivemarket.com/products/inertia/docs) already address aspects of directed flight. The more demanding question is whether an animator can revise a handoff while preserving spin, clearance, grasp compatibility and the delivered result. The [market study](08-market.md) compares documented evidence for those requirements. Public descriptions cannot establish a universal product gap, sales opportunity or the time a particular artist would save.

## 12. Where the solver runs and what travels with the animation

**Full design for review.** Build one host-independent application core behind three workflows. Godot and Unreal need a live runtime. Blender needs an animation plug-in. The standalone editor needs model and skeleton import, rig creation, animation tools and baked skeletal export. Each workflow has its own definition of success. The product remains at the design stage.

This is a [hexagonal architecture in the sense described by Alistair Cockburn](https://alistair.cockburn.us/hexagonal-architecture). A port defines an exchange such as requesting a timed reach, supplying a moving floor or publishing a take. An adapter converts a host's data to and from that meaning. The host supplies the artist's interface or game world. The core owns the definitions of movement, physical condition, permissible effort, time, events and evidence of success.

![Host adapters and the standalone application share core operations, with independent world, solver, storage and file services.](figures/architecture.svg)

The [architecture chapter](26-architecture.md) specifies what crosses each boundary, what the core can require, which errors must reach the artist and how undo, recovery and handoffs work. The [numerical chapter](27-solver.md) derives a candidate forward step, including how the stiffness of a muscle or cable changes the response seen at a contact. It compares numerical backends and identifies where replacing one changes the physical model.

### 1 · Real-time game-engine integration

The game requests a reach, then the player changes the target, hits the prop or unlatches the door. The runtime must respond to the actual event and publish a pose, physical state and gameplay outcome. A clip can supply a reference. The defining capability is handling a change that was unknown when the clip was created.

| Target | Proposed live integration | What to verify |
|---|---|---|
| [Godot 4.6](29-game-hosts.md) | A game extension connects physics-time inputs, physical response and final skeleton evaluation. Declare the physics backend and root owner | The visible hand, collision body and moment of contact agree in the exported game |
| [Unreal Engine 5.6](29-game-hosts.md) | A runtime plug-in coordinates character movement, physics, skeletal pose and gameplay events. Keep authoring tools separate from runtime dependencies | The capsule, mesh, socket and interacting bodies respond once, including during physics substeps and changes in visual detail |

### 2 · Blender animation plug-in

The artist should stay in Blender to map the rig, place the grip target, key the timing or weakness, inspect loads, compare takes and bake an approved result to a new Action. A local process can perform the heavy calculation behind the plug-in. The [Blender study](28-blender-host.md) explains evaluation, undo, scene time, bone transforms, caching and publication. Live physics preview is an additional mode for dragging a target or introducing a disturbance while the action runs. Cached playback and live response have separate tests.

### 3 · Standalone authoring and baked export

Open a skinned model or a skeleton without a mesh. A bare skeleton can use adjustable proxy shapes and declared body properties. A previously unrigged character needs a skeleton before joint animation can be exported. Direct the animation, approve the realized movement and export the bone tracks. The recipient should be able to apply the single clip to an existing compatible character using ordinary animation playback. [Standalone workflow](30-standalone.md) · [Baked file design](32-baked-animation.md)

### One source of physical response

Suppose a 2 kg palm proxy moving at 1 m/s captures a stationary 6 kg prop. A central, perfectly inelastic collision without external impulse gives a common velocity of 0.25 m/s. If each solver independently treats the other as prescribed at its incoming velocity, the combined answer can contain **three times the original momentum**. Even one equal-and-opposite impulse accidentally applied twice would pass a total momentum test and fail the capture test. [Chapter 27, §§27.7–27.9](27-solver.md) shows the calculations and examines delayed coupling.

![A harmonic grip test shows when a delayed spring adds net work despite current local damping.](figures/delay.svg)

For the illustrated 10 Hz test, applying a spring response 8.33 ms late while damping uses current velocity changes the cycle average from about 5.92 W removed to 3.50 W added. This is a derivation for one chosen motion. It gives a reason to measure delay and work at an interface. It does not measure the latency of any host.

### Save the editable work and export the animation

The standalone **Save** operation preserves the editable ActionFigure project. **Export** produces one baked skeletal animation file. Retain the necessary hierarchy or joint references, local bone motion, time samples, duration and root treatment. Omit the character mesh, materials and physical history. A physical companion may be useful for a separate live transfer. Ordinary playback must work without one.

| Destination | First animation-only route to qualify |
|---|---|
| Unreal | An animated skeleton without a mesh in an FBX file, imported against the existing Skeleton. [Epic's FBX animation workflow](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) |
| Blender | A baked Action directly in the plug-in, or an armature-only FBX from standalone with the Action assigned to the compatible rig. [Blender Action Editor](https://docs.blender.org/manual/en/4.5/editors/dope_sheet/modes/action.html) |
| Godot | A mesh-free GLB containing joint nodes and motion, imported as an [Animation Library](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/import_configuration.html). Check [bone recognition](https://docs.godotengine.org/en/4.6/classes/class_resourceimporterscene.html) and the paths on the receiving skeleton |

[Chapter 32](32-baked-animation.md) derives the local transforms, root motion and animation samples for the arm. [Chapter 30](30-standalone.md) covers broader exchange options, including OpenUSD, BVH and Alembic. A file for one rig may need retargeting and another bake before it can drive a differently proportioned character.

For the one-second arm shot, saving only two exact local joint poses can place the grip **42.94 mm** off its path halfway through the reach. With 24 equal intervals the largest checked midpoint error falls below 0.5 mm, yet the hand approaches the stationary hold at 5.875 mm/s. On the door, the visible pose can match exactly while the capacity event is missing. Test the movement between keys and the response to a changed world.

**Decision and evidence.** Evaluate the same physical action through all three workflows. Require a response to unpredictable input in each game, a revised baked Action in Blender and verified animation-only playback from standalone. [Chapter 31](31-validation.md) lists the scenes, tolerances, deliberate errors, performance measurements and packaged-build tests required to support each claim. The host capabilities are documented. ActionFigure's live performance, reliability and compatibility remain unmeasured.

## 13. Should ActionFigure build its own physics solver?

**The adopted-engine baseline.** Build the part that decides what the character tries and what its body can do. Compare established numerical machinery against the [independent animation solver](43-own-solver.md) for the physical response. A new general-purpose engine would require credible collision geometry, contact, joint dynamics, friction, event handling and numerical stability before it could address the animator's distinctive decisions. It would still have to exchange momentum correctly with the game world.

This section describes the established-engine side of the comparison. No backend has been selected for production or benchmarked on ActionFigure. The [full decision analysis](33-solver-decision.md) compares a new engine, a single embedded library, native host physics, an adopted library with focused extensions and a maintained fork.

### What stays in the core

The engine can calculate how much torque a chosen motion requires. It cannot infer the animator's permission to relax a muscle, step forward, release a grip or fail the task. With two opposing shoulder cables of 0.05 m leverage, the arm needs a tension difference of 266.505 N to hold the load. At 90% strength its positive cable is limited to 270 N. Keeping the 10 N opposing pull leaves a 6.505 N shortage. Allowing the pull to fall to 3.495 N or less makes the static hold possible. The torque requirement never changed. [Chapter 33](33-solver-decision.md) derives the result and the remaining dynamic questions.

Keep those choices, actuator meanings, material histories, accepted events, control priorities and bake checks in the shared application. Use tested dynamics and numerical optimization components whenever their equations and observable outputs fit the specified action. If an existing element already supplies the required response, let it own that update once.

### Which calculation should each workflow use?

| Workflow | First choice to test | Decisive question |
|---|---|---|
| Godot and Unreal in live gameplay | Shared MuJoCo for a contained encounter. Test host physics for the entire reacting group when a game must retain control of it | Can the game deliver bounded effort, account for actual contacts and respond to a player within its budget? |
| Blender animation plug-in | The same independent CPU reference as standalone, called from the plug-in. Evaluate live preview separately | Can the artist change an earlier key, recover the right history and bake the accepted take to an Action? |
| Standalone authoring and export | [MuJoCo 4.2.0](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) as the first articulated candidate | Can the model explain motion and effort, then produce a baked bone clip that plays without the solver? |

[Chapter 34](34-backends.md) compares MuJoCo, direct Jolt, PhysX, Bullet, Drake, Pinocchio and Newton Physics. Jolt is a strong challenger for highly interactive rigid-body scenes. PhysX merits a trial where joint-coordinate articulations and a wider rigid-body world are needed together. The comparison separates a complete simulation backend from a numerical library that could supply one component.

[Chapter 35](35-runtime-choice.md) examines the game boundary. Godot's [4.6 Jolt integration](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/modules/jolt_physics/spaces/jolt_contact_listener_3d.cpp) uses estimates in its contact reporting path. In Unreal 5.6, [Physics Control](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsControlData?application_version=5.6) treats zero maximum force or torque as unlimited. A disabled muscle needs an explicit command to remove its active contribution. Both examples show why a shared physical control needs verification in the actual receiving host.

### Where a custom physical law earns its place

![Pulling two initially equivalent springs to 30 mm and unloading reveals permanently different tensions at 10 mm.](figures/plasticity-comparison.svg)

The [MuJoCo 4.2.0 tendon reference](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html#tendon-spatial) includes ideal plasticity. With the same initial stiffness and yield point, a simple ideal plastic cable and our hardening strap can agree until 15 mm and then give different answers about whether the grip still holds. After pulling to 30 mm and returning to 10 mm, the ideal plastic model gives 0 N, the hardening strap 50 N and a fresh elastic strap 200 N. These are analytical predictions for the stated laws. Retain the required hardening history, test a compatible extension and check stability before replacing a wider numerical subsystem.

### What could change the decision?

[Chapter 36](36-solver-trials.md) tests motor units, controller stability, directional friction, release timing, force uncertainty, throughput and full-workflow latency. [Chapter 37](37-mujoco.md) tests the reference candidate more closely, including continuous and discrete dynamics, the muscle convention, cable damping and the limits of contact observations. The 3.3.6 references elsewhere explain the historical model. Changed release behaviour must be qualified separately.

A new numerical component is justified when the same required behaviour fails reproducibly after correcting inputs, timing and settings, existing extension points are insufficient and an independent alternative demonstrably resolves the failure. A full engine becomes a serious option only if the gaps span much of the underlying physics and the team can maintain and validate the replacement over its lifetime.

## 14. Could one MuJoCo simulation serve all three workflows?

**Yes, if the same calculation can determine the motion of all bodies that must push back on each other.** There is no requirement to use a different solver just because the renderer changes. The original recommendation for host physics assumed a game that already owns the character's surroundings. For an animator-first product or a game that can give ActionFigure control of the encounter, start with one MuJoCo implementation. This narrows the reasons to add another backend.

| What the production needs | Proposed route | What must be confirmed |
|---|---|---|
| Replay an approved shot | Solve once, bake the bones, play them through the destination's animation system | The evaluated grip, feet, timing and root survive import |
| Change a shot in Blender or standalone | Evaluate the same physical scene with the same MuJoCo worker, control rules and time base | The physical states agree before checking the visible rigs |
| React to a player in a known workshop | Give embedded MuJoCo the people, props, supports and contacts that respond to one another | The game accepts the resulting motion and adds no second response |
| Exchange forces with any vehicle, crate or player already simulated by the game | Test host ownership of the coupled interaction if it cannot move into MuJoCo | The response, capacity, reaction time and measurements meet the action's requirements |

[Chapter 39](39-mujoco-everywhere.md) examines the integration evidence. The [Godot example](https://github.com/gstohl/godot-mujoco) and [Unreal Robotics Lab](https://github.com/URLab-Sim/UnrealRoboticsLab) establish technical precedent. The latter lists Unreal 5.7 as tested. They leave the proposed platforms, engine versions and frame budgets to qualify.

### A direct test of the difference

A 2 kg effective hand moving at 1 m/s hits an unlatched door at 0.80 m from its hinge. In the ideal inelastic example of [chapter 38](38-consistency.md), the coupled impulse is 1.648 N s. Freezing the door during the hand calculation gives 2 N s. Passing that impulse on to the live door leaves the two surfaces separating. Using the same solver for both calculations cannot fix the incorrect assumption that the door was immovable.

Even when the model is correct, preserve the complete starting state, controller, drive limits, numerical settings and ordered external inputs. [MuJoCo's reproducibility guidance](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html#reproducibility) limits exact replay guarantees. For different solvers, calibrate observable responses such as joint sag, recoil, slip and impulse. Then test previously unseen loads and disturbances, including either side of a failure threshold. Report unsupported measurements. Two identical shoulder poses can conceal a very different preload.

### Should the first release deliver baked animation only?

**Proposed scope for review.** Deliver an editable physics project and a reusable baked Action in Blender or a skeletal animation file from standalone. Test one GLB profile in Godot and animation-only FBX in Unreal against compatible rigs. This makes both engines playback destinations in the proposed first release. The [live integration goal](29-game-hosts.md) remains separate and unfulfilled by playback.

Keep the physics calculations editable because moving a key, changing the payload or retiming a reach can cross a strength limit. Keep future runtime decisions open because an unexpected player grabbing the load changes the forces after the take was authored. If that response is essential to the first customer, make a live trial with one character, door and latch a condition for proceeding. [Chapter 40](40-baked-scope.md) compares the alternatives, gives an animator walkthrough, derives the effects of time scaling and blending and defines the proposed release checks.

## 15. Do our springs depend on MuJoCo's plasticity model?

**No. Keep ActionFigure's material definitions independent.** Ordinary reversible springs, permanent deformation, fatigue and rupture are different choices. MuJoCo can represent ordinary springs and supports [optional ideal plasticity](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html#tendon-spatial). Our particular strap becomes harder to stretch permanently after it first yields. A native ideal plastic element alone cannot reproduce that history.

[Chapter 41](41-springs.md) derives the difference from the spring equation. In the test below, all three elements start at 20,000 N/m. The yielding elements begin to acquire permanent extension at 300 N. Pull slowly to 30 mm and return to 10 mm. The same visible arm can then have three different supporting moments.

| Cable | Permanent extension | Tension after return | Moment at 4 cm leverage |
|---|---:|---:|---:|
| Reversible spring | 0 mm | 200 N | 8 N m |
| Ideal plastic spring | 15 mm | 0 N | 0 N m |
| Hardening spring | 7.5 mm | 50 N | 2 N m |

A 10 N load at 20 cm requires 2 N m. In this simplified elbow fixture only the hardening cable supplies exactly that moment. The result can change again if the artist keys a force instead of a position. On the separate block test, a gradual 400 N pull can be held at 25 mm while suddenly applying 400 N breaks the same strap at 45 mm. The difference comes from the kinetic energy gained before the forces balance.

**If MuJoCo goes away.** The [4.2.0 licence](https://github.com/google-deepmind/mujoco/blob/4.2.0/LICENSE) grants enduring rights to the covered version under its conditions. Continuing to use it also requires a functioning build, dependencies and maintenance. Preserve the editable ActionFigure scene, the exact material histories and controller inputs, a qualified solver environment, independent physical tests and the approved baked animation separately. [Chapter 42](42-continuity.md) specifies an offline recovery exercise and what an alternative solver must prove. These are proposed requirements. The project has no verified recovery build yet.

## 16. When does building our own solver make sense?

**Test a specialized animation solver that can regenerate a supported take independently.** This proposal is narrower than writing a general game physics engine. It would give ActionFigure control over the physical step as well as the animator's controls. Baked delivery means the first test can use declared rigs, proxies and contact types without accepting every possible collision in a live game world. It does not remove the obligation to get the reactions right.

[Chapter 43](43-own-solver.md) examines four examples.

| Animator's edit | What we can calculate or optimize ourselves | What it tests |
|---|---|---|
| Move the landing mark of a spring-driven prop | Solve backwards for launch speed, preload and latch time. Explain an impossible energy budget | The movement planner |
| Lower one hand by 3 mm in a two-handed catch | Separate impacts roughly 1.43 ms apart in the simplified bar test | Coupled dynamics and event timing |
| Lift a quadruped's foot | Compare the required loads of alternative support sets. The first foot to lose contact naturally may be a poor deliberate choice | Support planning, physical limits and unloading |
| Edit wind affecting a chain of sleeve bones | Reuse a linear calculation while the mass, stiffness, damping, interval and connections stay fixed | Where a specialized numerical solve can save work |

The [production examples](43-own-solver.md) include Disney's directed hair simulation, Naughty Dog's rope technology and SideFX's use of Bullet. They illustrate different choices about which calculations to own.

**The proposed comparison.** First measure the reference with a general search. Then give it the same specialized motion planning we would build for the independent solver. Finally keep that planning fixed and change the dynamics calculation. Compare the force histories, contact timing, useful diagnostics and time to an accepted bake. Separately require a clean solve with the external physics engine absent if runtime independence is a priority. A faster decision about which foot to lift may come entirely from better planning.

There is no performance result or final backend selection yet. The first serious test should be a change to the timing of a two-handed catch, including the fate of each hand's load, followed by a visible bake on the target rig.

## 17. Can one skeleton represent every physical object?

**A common framework can describe the interactions. The right physical representation depends on the question.** A bone tells the animation system how a frame moves. A body carries mass and inertia. They may correspond one to one, but a rigid hammer can drive several bones, and a single cloth bone can summarize many moving points. Keep the physical scene, the animation rig and the delivered skin distinct.

[Chapter 44](44-representation.md) offers a test for missing information. Find two cases that give the proposed model identical inputs. If the required outcomes differ by more than twice the acceptable error, at least one prediction must fail. In the [previously stretched strap](41-springs.md), the same length and speed can give 50 or 200 N. Any common answer misses at least one case by 75 N or more. The extra information required is permanent extension.

| Example | What the original description misses | Smallest useful addition |
|---|---|---|
| A straight cable twisted about its axis | The centreline and every sampled distance can remain the same | Roll or a material frame along the cable |
| A pre-creased sheet | Every pair of corner distances agrees for opposite folds | A signed angle with a preferred fold direction |
| A vibrating string | A mode can disappear between samples | Resolution matched to the motion and independent verification of playback sampling |
| A compressed solid | Equal volume allows different amounts of shear | Local shape and volume response |
| A vessel after a sudden stop | The hand can be still while the liquid pulls either way | Calibrated internal motion for the wall load |
| A stream of liquid or a new tear | Neighbours change or a new surface appears | A suitable flow or fracture model and a compatible delivery route |

[Chapter 45](45-changing-objects.md) follows a container through lifting, sloshing, pouring and fracture, then compares beads, sand, ice, air and smoke. A container can feel heavy in a character's hand without any need to render its contents. Predicting where a stream goes and delivering its changing surface are additional requirements.

**Proposed product boundary.** Keep bodies, joints, springs, forces, constraints and activation at the heart of the independent solver. Add explicit material history and changes of contact or connectivity. Use bones as a control and delivery mechanism. Start with supported articulated actions, rigid props, secondary chains, declared load approximations and prepared breaks. Preserve the [skeletal animation output](32-baked-animation.md). A fixed rig can approximate many movements, but it cannot introduce arbitrary new cut edges into the receiving mesh. Report the distinction before solving.

## 18. How one timestep connects muscles, joints, springs and contact

[Chapter 46](46-coupled-step.md) derives the proposed independent solver. [Chapter 47](47-arm-step.md) substitutes actual numbers at two instants in the loaded arm shot. Look at the moving reach in §47.11 first for muscle control, then at the supported hold in §§47.1–47.10 for constraints. Both are specified initial-value tests. They are not successive snapshots from a completed simulation.

**During the reach**, four positive muscle paths pull on three joints. One crosses the shoulder and elbow together. Matching the requested torque at 0.25 s still leaves the shoulder at least 0.282 N m short of what the next reference velocity would require 4.167 ms later in this discrete model. The wrist cannot reduce tension quickly enough either. Track activation and preload through time, and allow the planner to prepare earlier.

**During a supported hold**, a downward disturbance and a weaker shoulder produce very different outcomes depending on what the hand touches. The free prediction gives a wrist speed of −0.28044 rad/s. With sticking support it is +0.04530 rad/s. The shoulder turns while the hand marker is stationary to first order. Internally the muscle fibre lengthens by 0.5223 mm and the tendon shortens by 0.5206 mm in the same trial.

| Stage | What is solved | What to verify |
|---|---|---|
| Command | Choose excitation and achievable drive from the keys and current state | A torque request is never an extra applied moment |
| Internal force | Match fibre and tendon tension, retain its dependence on future joint motion | The route length is shared, a single transmitted tension acts through all crossed joints |
| Coupled motion | Combine limb inertia, gravity, bias, external loads and implicit spring response | A reaction must change the same velocities seen by the spring and damper |
| Constraints | Find support, sliding, grip and stop impulses | Normal reactions can push, friction is limited, every stop is checked after contact |
| Acceptance | Recover the pose, internal lengths, moments, losses and events | Check force balance, constraint feasibility and sensitivity to timestep before committing history |

**Why the timestep matters.** In the illustrative low-friction case a single step accepts sticking. Two half-steps reveal a slip. A separate continuous-time solution of the same fixed-geometry model places the threshold about 3.153 ms after the disturbance. This example supplies a test for the [in-house solver trial](43-own-solver.md) in which identical-looking poses conceal different physical decisions. It establishes no universal target simulation frequency.

## 19. Planning the entire reach before the first step

The animator asks for a one-second reach and a steady hold with a 1 kg load. The planner has to prepare for the last frame while the hand is still at A. [Chapter 48](48-muscle-planner.md) derives the inverse equations, deadline bounds and replanning choices. [Chapter 49](49-planned-reach.md) computes and replays all seven muscle command histories.

**First check that the intended start and end are possible.** In the ideal arm example the quintic path starts with zero velocity and acceleration. At departure it requires the shoulder moment to change at 21 N m/s. In the chosen viscous fibre and elastic tendon model a truly stationary preloaded arm initially changes tendon tension at zero rate. The new calculation keeps the path and deadline and uses a ninth-degree timing curve. It also replaces the short local test's passive stiffness settings with disclosed full-range settings. If those settings or the timing graph are locked, report the conflict.

**Choose commands over time.** Find the shoulder, elbow and wrist moments required by the moving arm and payload. Distribute the demand across seven paths, one of which crosses the shoulder and elbow. From the tension history infer fibre motion, activation and finally excitation. The optimizer adjusts shared tension by up to 9.74 N in the worked example. It preserves all three net moments.

![The elbow command rises before activation and tendon tension reach their maxima.](figures/elbow-timing.svg)

| Test | What the calculation reveals |
|---|---|
| Inspect the elbow at 0.50 s | Its command is 47.66%, activation is 54.83% and tension is 129.23 N. It is relaxing while carrying substantial load |
| Send the desired activation directly as excitation | The extra lag produces 34.59 mm of peak path error in the model |
| Hold the planned command for each 60 Hz frame | Peak path error is 7.40 mm, though the last frame misses B by only 0.034 mm |
| Recalculate for the implicit timestep | The discrete inverse can reproduce sampled poses, but the final velocity and internal state require their own checks |
| Shorten the reach to 0.8 s | A fixed resisting tension would require negative activation. A transient equal increase of up to 5 N in both shoulder paths restores the sampled limits for this trial |

The worked schedule is one solution for a fictional rig. The timing of a real character depends on its parameters, internal state, support and the animator's priorities. Preserve all three signals, excitation, activation and tension, in the editable project. Bake the accepted movement for skeletal playback.

## 20. Custom muscles and body plans

[Chapter 50](50-custom-muscles.md) generalizes the planner to arbitrary supported actuator routes. An animator attaches a muscle, chooses its guides and force law, and specifies a marker, shape, contact or force objective. The planner determines which motions are feasible. Each actuator needs a defined physical effect, whether it is a biological muscle, a winch, a joint drive or a spring with adjustable rest length. Passive elements need no excitation.

| Case | What the planner learns | What to change |
|---|---|---|
| Three-joint tail | Opposing cables that turn all joints in the same proportion cannot hold a requested S-bend | Route a cable around the other side of the middle joint. In this example 60 N then supplies the required holding moments |
| Quadruped | With the same foot positions, a 150 ms cubic load transfer requests negative muscle excitation | An alternative admissible command unloads the paw in 150 ms if only the deadline is locked |
| Tentacle | A fixed-length hinge model cannot extend and narrow a segment | Add the relevant strain and volume response before optimizing commands |

Keep skeleton topology, actuator routing, activation law and movement objectives separately editable. Species-specific presets can supply defaults. [The physical rig](13-rig.md), [load transmission](15-demand.md) and [limits of representation](44-representation.md) identify what a new asset must supply. These are design requirements and calculated examples.

## 21. Designing muscles from a movement list

The animator can supply a physical skeleton and actions, then ask for a small shared set of muscles. [Chapter 51](51-muscle-placement.md) derives the count and placement problem, [chapter 52](52-tail-layouts.md) tests all 256 subsets of a custom tail's eight permitted paths, and [chapter 53](53-placement-controls.md) describes which decisions the animator can lock or delegate.

**How many?** Count independently driven pull-only paths under stated limits. With arbitrary bidirectional demand about zero in three independent directions at a fixed pose, at least four correctly arranged tensile paths are necessary in the ideal model. A smaller task set may need fewer. Force, speed, routing, physical clearance and redundancy can require more.

**Where?** Place the origin and insertion in allowed body-local regions. Differentiate the routed length to obtain signed leverage. A jaw hinge requiring 2 N m from at most 100 N with 30 mm travel permits a direct equal-radius attachment only between 40.000 and 40.981 mm in the worked family. A 22 mm exclusion radius then rules it out. An allowed 25 mm drum is a separate candidate.

**How fast?** A three-hinge tail with fixed geometry and eight prescribed bends and returns needs different route sets as the deadline changes. The ideal transmissions and actuator response are stated in chapter 52.

![Minimum route sets at different durations for the tail.](figures/tail-layouts.svg)

**How much control?** An artist can draw and protect routes, paint attachment regions and exclusions, restrict motion changes, set budgets, require injury scenarios and compare alternative layouts. Keeping two existing paths can raise the minimum from four to five in the 500 ms case. Surviving the loss of any one path when restarting the same actions requires all eight. Mid-motion rupture is a separate dynamic test.

A passing design is an upper bound on the minimum. Label a count as minimal only when all smaller permitted choices have been excluded. Keep the physical layout and per-shot command histories separately editable.

## 22. Can I import a rig or design my own quadruped?

The proposed **Rig Designer** has two starting points. Import a skinned character or a bare skeleton and preserve its output hierarchy. Alternatively, create a skeleton from a blank scene, a template or a reference mesh. Both paths lead to the same physical frames, mass properties, joint limits, contacts, routing and movement tests. A new skeleton needs a corresponding recipient rig before a standalone animation clip can play correctly.

[Build the rig](54-rig-designer.md), [calculate the walking, running and jumping loads](55-quadruped-movements.md), then [compare layouts and direct the takes](56-quadruped-design.md).

**Worked design.** A fictional 40 kg quadruped has two powered hinges per leg and a level carrier. Test a slow four-beat walk, a 2 m/s aerial trot and a standing jump rising 18 cm above takeoff through landing and recovery. The three jobs share one anatomy. The walk sets the largest individual command, the trot sets peak line speed and the jump sets maximum travel.

![Three pull directions and simultaneous joint commands in the reduced quadruped.](figures/quadruped-routes.svg)

| Design requirement | Sampled solution under the specified restrictions |
|---|---|
| 90 mm stroke, 1.10 m/s speed, 2,250 N per pull and a 1.20 strength factor | Three pulls per leg, twelve total. Two extend the middle joint while opposing one another at the upper pivot. The third folds the leg |
| Same limits with 60 mm stroke | Four per leg, sixteen total. The long differential route is replaced |
| Repeat all tests from prepared starts after loss of any single path, original 90 mm limit | Seven per leg, twenty-eight total in this library. Mid-motion injury recovery requires another test |

**What the artist can change.** Lock a higher jump at 20 cm, then inspect a travel failure. Increasing the paw tuck from 20 to 32 cm reduces required travel on the limiting path from 99.4 to 88.1 mm while preserving the body's flight. The correction needs no stronger pull in this example. The artist decides if the revised silhouette and clearance are acceptable.

The calculation enumerates 2,304 ideal route and radius combinations and checks the resulting activation history. It establishes a minimum for sampled demands in that finite family. Anatomical surface placement, forward three-dimensional stability, transitions, fatigue and real-time host performance still require validation.

## 23. How does the quadruped move and balance in 3D?

Begin with [the articulated 3D rig and anchor calculation](57-quadruped-3d.md). Continue to [the walk, aerial trot and turning stride](58-quadruped-balance.md) and [jumping, recruitment, recovery and animator controls](59-quadruped-control.md).

![Three-dimensional quadruped with distributed mass, spinal articulation, neck, head, ankles and tail.](figures/quad3-body.svg)

The same 40 kg figure now has 20 bodies, 19 joints and 41 internal degrees of freedom plus the free base. Redistributing its mass moves the standing centre 34.2 mm forward. The forepaws carry 106.49 N each and the hind paws 89.71 N each under the reference assumptions. Keeping the old equal ground loads would introduce an unwanted pitch moment.

| Design decision | Finding in the specified example |
|---|---|
| How many muscles? | An opposing pair per internal coordinate gives 82 reference paths. A local independent directional lower bound is 60. The minimum for all four 3D movements remains open. The previous twelve cover a smaller model |
| Where do the spinal muscles go? | Four actual attachment pairs are constructed about a ball joint. Of five designs tested at 729 poses each, the 70 mm neutral moment arm meets the simultaneous static load and travel requirements. A 60 mm design fails 36 combined tests despite passing every separate-axis test. A separate moving-joint example shows why a faster bend can exceed the available muscle response |
| Which paw moves first? | Either hind paw can unload from the reference stand. A front-first lift needs preparation under the same centred point-contact assumptions |
| What changes in a running turn? | A turn at 2 m/s reference arc speed and 2 m radius needs inward impulse during contact. In the worked turning trot, the supporting diagonal midpoint is 83.55 mm outward at midstance. The outer paw advances 0.913 m between contacts and the inner paw 0.773 m |
| Can the tail steer a jump? | A 60° relative tail sweep gives about 2.43° of opposite body yaw in the zero-momentum example. A separate 30° airborne yaw example plans angular impulse at takeoff and braking at landing |

The calculations distinguish an individual joint's capacity, the ground forces that can balance the whole figure, and the state history needed to realise the motion. The new chapters include the animator's control panels, a connected take and the remaining tests. Dynamic muscle feasibility across the complete performance, disturbance recovery and host speed have yet to be established.

## 24. How does the artist keep the performance when the shot changes?

[Directing motion](60-directing-motion.md) connects the [choice among possible movements](12-motion-selection.md) with the [arm walkthrough](25-arm-workflow.md). Use the approved take as the starting point for a revision. Preserve required beats and contacts, compare the requested acting choices, and prefer smaller edits in the remaining freedom. The artist can choose another take or key the result directly.

In the worked 40-frame retime, switching to even easing moves the grip about 5.63 cm at the chosen midpoint. A local spacing edit instead keeps the speed peak at frame 16 and the grip pose at frame 20, then retains the original finish. The largest change in the opening is about 4.31 mm. It passes a sampled joint-load check with little reserve. The animator decides whether that correction improves the shot.

## 25. How can two identical poses tell four different stories?

[The creative movement planner](61-creative-planner.md) separates the pose, the time at which it appears and how the character moves through it. The animator sets the endpoints and decides which parts of the performance the planner may change.

| Direction | Visible acting choice in the one-second lift | What to protect |
|---|---|---|
| Confident | One sweep, fastest at frame 24, then a controlled placement | No interruption before the finish |
| Hesitant | A small attempt, a hold at 12% from 18 to 24, then a decisive restart | The duration and location of the check |
| Angry | Draw back 1.80 cm with permission, drive forward and brake late | The reversal, the accent at 45 and the stop on cue |
| Exhausted | A large first push, a near-stall around 35 and a smaller recovery | Keep a little forward motion and a weak second effort |

At the pose where the hesitant hand stops, the angry hand moves at about 0.68 m/s. The same joint angles can demand very different shoulder moments. The study also doubles the pause and shows which edits can preserve its location and the final cue. The example timings are proposed acting choices. Their mechanical consequences are calculated, and the audience's interpretation still needs testing.

[Watch at normal speed](figures/arm-performances.gif) · [Inspect at one-third speed](figures/arm-study.gif) · [Read the curves](figures/arm-acting-curves.svg) · [Review the worked revision](61-creative-planner.md)

## 26. Which body part leads, follows or resists?

[Whole-body direction](62-whole-body-performance.md) extends the same package lift to a character with two planted feet. Choose the reference event, direction and amount for each beat. The head can lead attention while the legs prepare support. During a hold the arm can compensate a moving torso so the prop stays still.

![The four full-body performances with the same load, endpoints and arrival cue.](figures/whole-body.gif)

| Review question | What the study shows |
|---|---|
| Who leads the gesture? | In one confident take the head pitches fastest at frame 9, the trunk at 18 and the hand peaks at 24. A different performance can reverse that order |
| What does resistance look like? | During the hesitation the hips retreat while the chest advances. At frame 21 the two movements and the arm's correction sum to zero grip velocity |
| How much can the artist exaggerate? | For the angry take, reaching 11° of lean at 46 would require pressure outside the stance. Two tested edits keep the hand cue and a chosen reserve. Reach 9° at 46 or 11° at 56 |
| How do we know it reads? | Compare the same hand motion across bodies before combining the hand and body edits. A mechanical check cannot establish the audience's interpretation |

[Compare only the bodies](figures/body-only.gif) · [Watch in slow motion](figures/body-slow.gif) · [Inspect the timing](figures/body-timing.svg) · [Compare support demands](figures/body-pressure.svg)

## 27. How can one performance guide another action?

[Extract a movement profile](63-movement-profiles.md) from task events, timing, posture and coordination. Keep measured cues separate from the animator's interpretation. In the [worked transfer](64-profile-study.md) a person and a two-link machine turn a crank with the hesitation from a lift. [Compare the four takes](figures/profile-transfer.gif) and inspect the [recovered stop](figures/profile-fit.svg) and [speed adjustment](figures/profile-clock.svg).

## 28. What should we implement first?

[The C++20 decision](65-implementation-architecture.md) leads to [seven CMake targets](66-cpp-project.md). Start with the three shared libraries and a headless pose test. Add planning and authoring for the first editable bake. Add simulation and runtime for the first physical step. Test native engine linking early.

![C++20 authoring and runtime libraries share kinematics, model and math.](figures/cpp-boundaries.svg)

| Design decision | Implication |
|---|---|
| [Ports and adapters](26-architecture.md) | The authoring application requests a trial through a port. The host connects it to a separate runtime session. Games load plans without the editor |
| [Math libraries](67-math-libraries.md) | Start with Eigen 5.0.1 inside af_math and double precision on the CPU. ActionFigure defines the physical laws, frame conventions and acceptance tests |
| [Memory ownership](68-memory-ownership.md) | Share immutable revisions, use one state writer per coupled group and [publish only accepted results](figures/tick-ownership.svg) |

The language choice is settled. The target layout, math dependency and ownership rules are proposals for implementation. No native builds or runtime tests have been performed.

## 29. Complete reading map

**For one complete review session**, start with the arm in chapter 14, direct the door shot in chapter 20 and compare the acceptance tests in chapter 22. For a rigid prop, pair the throw and catch in chapter 10 with the motion objectives in chapter 12.

**For a first-principles route**, begin with chapters 1–3. The later chapters apply the same balances to physical geometry, interactions, human motion and interchange.

| Chapter | Central question |
|---|---|
| [1 · Mechanics](01-mechanics.md) | How do force, impulse, momentum, rotation, inertia and energy determine the motion of the whole body and its parts? |
| [2 · Targeting](02-targeting.md) | How can time, speed, apex, bounce, moving targets, force limits and feedback determine release or control? |
| [3 · Simulation](03-simulation.md) | How do time discretization, impact detection and contact constraints alter the result? |
| [4 · Meshes](04-meshes.md) | What can a surface tell us about mass, collisions, rigging, cloth and deformable volume? |
| [5 · Forces and props](05-forces-props.md) | What does a wind value mean, when does a prop tip or slide, and which reactions can a grip supply? |
| [6 · Blender](06-blender.md) | What does a Blender scene preserve that a sampled trajectory cannot? |
| [7 · Game engines](07-game-engines.md) | How do Unity, Unreal Engine and Godot differ in axes, timing, mass, materials and ownership of motion? |
| [8 · Market research](08-market.md) | Which capabilities have public evidence, where are the limits, and what further evidence would change the assessment? |
| [9 · Feasibility](09-design.md) | What is possible under different mechanisms, which physical parameters can be inferred, and how accurate must the inputs be? |
| [10 · A complete throw and catch](10-case-study.md) | Can one prop clear a panel, turn once, reach a hand and transfer all its momentum? |
| [11 · Articulated characters](11-characters.md) | Can a figure produce the required motion without hidden support or unexplained impulses? |
| [12 · Motion selection](12-motion-selection.md) | How do minimum force, effort, jerk, contact-aware optimization and perceptual goals change the motion? |
| [13 · Physical rig](13-rig.md) | Which bones, weights, attachments and deformation belong in physics and which belong in skinning? |
| [14 · Worked arm](14-arm.md) | How do hand keys become angles, motion, torque, effort, protraction, a lean or a step? |
| [15 · Demand through the body](15-demand.md) | How does each joint contribute and what changes in a closed loop or a custom rig? |
| [16 · Condition and damage](16-condition.md) | How do active muscles, tendons, fatigue, spring yield, joint overload and fracture change a movement? |
| [17 · Human and quadruped locomotion](17-locomotion.md) | Which limb may lift, when and where can it land, and can a faster schedule still balance? |
| [18 · Real-time coordination](18-realtime.md) | Which equations are local and which require simultaneous contact, effort or predictive planning? |
| [19 · Animator controls](19-controls.md) | How should the viewport, timeline, keyframes, priorities, physical authority and condition editor work? |
| [20 · Graphs and door shot](20-graphs.md) | Which of the 19 graph groups do I edit, what does the system calculate and what happens when I key sudden weakness? |
| [21 · Other movement](21-movement.md) | How does the same design apply to strikes, jumps, flips, climbing, swimming, flight, wheels and collapse? |
| [22 · Review tests](22-review.md) | Which results are bounds, which are predictions and how would we measure the delivered performance? |
| [23 · Active rig interchange](23-interchange.md) | Which conditions, contacts and control meanings need to survive Blender and game-engine transfer? |
| [24 · Character workflow research](24-workflows.md) | How should existing animation and simulation tools be compared using the same loaded action? |
| [25 · Directing the loaded arm](25-arm-workflow.md) | What do you keyframe, what can you change in the graph editor and what does the system calculate for this shot? |
| [26 · Core, adapters and hosts](26-architecture.md) | What must the application own, which conversations cross its boundary and how can it run without a host? |
| [27 · Host-independent solver](27-solver.md) | How are commands, muscles, stiff springs, contacts and failure solved, and why can two correct local responses produce an impossible answer? |
| [28 · Blender integration](28-blender-host.md) | How does the animator direct, preview, revise, scrub and bake an independent solve in Blender? |
| [29 · Godot and Unreal integration](29-game-hosts.md) | How can a game play, modify or continue the action without duplicating root motion, collisions or events? |
| [30 · Standalone application and file formats](30-standalone.md) | Which assets can the proposed standalone editor and batch processor receive or publish, and what survives each route? |
| [31 · Validation and release decisions](31-validation.md) | Which controlled tests could establish the accuracy, editability, performance and limits of an integration? |
| [32 · Baked skeletal animation](32-baked-animation.md) | How can a model or bare skeleton become an animation-only file that plays on the destination character without ActionFigure? |
| [33 · Build or adopt](33-solver-decision.md) | Which decisions belong to ActionFigure, what can a library supply and when would ownership justify its cost? |
| [34 · Numerical backend comparison](34-backends.md) | Which of seven candidate libraries fit articulated characters, rigid interactions, pressure, optimization or parallel workloads? |
| [35 · Game runtime choice](35-runtime-choice.md) | When should the game simulation own a contact, and what can Godot and Unreal actually control and report? |
| [36 · Solver selection trials](36-solver-trials.md) | How can we tell whether a failure comes from the physical model, controller, numerical solver, host clock or export? |
| [37 · MuJoCo in depth](37-mujoco.md) | Can the first reference candidate reproduce our arm, spring and grip, and which limitations must the trial expose? |
| [38 · Physical consistency](38-consistency.md) | Which states, motions, forces and decisions should agree, and how do we locate a discrepancy? |
| [39 · MuJoCo in all four environments](39-mujoco-everywhere.md) | Can one solver own a live workshop, and what if another object enters unexpectedly? |
| [40 · Baked delivery first](40-baked-scope.md) | What would an animator keep, what would a game lose, and when is live interaction worth adding? |
| [41 · Spring behaviour and plasticity](41-springs.md) | When do springs return, yield or break, and why can the same load lead to a different result? |
| [42 · Continuity and replacement](42-continuity.md) | Could we still play, revise and regenerate a shot if MuJoCo disappeared? |
| [43 · Building our own animation solver](43-own-solver.md) | What would we optimize in a spring launch, two-handed catch, quadruped step or swinging sleeve? How would we measure the gain? |
| [44 · Limits of mechanical reduction](44-representation.md) | Which motions, orientations, histories and deformation modes survive a reduction to bodies and springs? |
| [45 · One container, many physical models](45-changing-objects.md) | When do we need fluid, granular, thermal or fracture models, and what can a bone-only take deliver? |
| [46 · Coupled timestep](46-coupled-step.md) | How do commands, series tension, joint motion, unknown reactions and material history constrain one another? |
| [47 · Two numerical arm tests](47-arm-step.md) | Why does a shelf reverse the wrist, how can a timestep hide sliding, and can four muscles reproduce the next moving pose? |
| [48 · Muscle timing and movement planning](48-muscle-planner.md) | When must each muscle start recruiting or relaxing, and what happens if the deadline becomes impossible? |
| [49 · A complete seven-muscle plan](49-planned-reach.md) | Which commands move the hand to B in one second, how do we verify them, and can we shorten the reach to 0.8 s? |
| [50 · Custom muscles and body plans](50-custom-muscles.md) | How can an invented muscle act on several joints, and how do we tell whether routing, timing or missing physics prevents a movement? |
| [51 · Count, placement and routing](51-muscle-placement.md) | What can be determined from a skeleton and movement list, and when can we prove a minimum? |
| [52 · Designing a tail from movements](52-tail-layouts.md) | Why do exactly the same bends need four, six or eight routes depending on speed? |
| [53 · Placement controls](53-placement-controls.md) | How can the artist draw, lock, refit, simplify, test and compare the anatomy? |
| [54 · Rig Designer](54-rig-designer.md) | How do we import a rig or create one from scratch and retain the intended output skeleton? |
| [55 · Walk, run and jump](55-quadruped-movements.md) | How do contacts, timing, geometry and passive mechanics determine quadruped joint demand? |
| [56 · Quadruped muscle design](56-quadruped-design.md) | Which routes and strengths serve all three movements, and how can the artist change the answer? |
| [57 · Full 3D quadruped](57-quadruped-3d.md) | How do we distribute the 40 kg, evaluate the standing joint moments and choose actual spinal anchor coordinates? |
| [58 · Walking, running and turning](58-quadruped-balance.md) | How do finite pads, ankle moments, pressure distribution, flight and foot placement constrain dynamic balance? |
| [59 · Jumping and whole-body control](59-quadruped-control.md) | What can the tail do in flight, how do we land and how can artists control the coupled system? |
| [60 · Direct the performance between two keys](60-directing-motion.md) | How can the artist compare styles, protect an acting choice, revise a local interval or keep a deliberate break from physics? |
| [61 · Directing a confident, hesitant, angry or exhausted reach](61-creative-planner.md) | How can an animator change the acting, compare the same pose in motion and double a hesitation while keeping the cue? |
| [62 · Directing the whole body](62-whole-body-performance.md) | How do we time the head, trunk, hips and limbs, measure opposition and choose between changing the size and timing of a gesture? |
| [63 · Movement profiles](63-movement-profiles.md) | Which cues can be extracted from one performance and carried to a different action or custom skeleton? |
| [64 · From a lift to a crank](64-profile-study.md) | Can we recover a stop from sampled bones, keep it on a different route and handle a reach and speed conflict? |
| [65 · Implementation architecture and language](65-implementation-architecture.md) | Where should C++ or Rust fit, how should the applications link to the core and what should we build first? |
| [66 · C++20 project structure](66-cpp-project.md) | Which folders, libraries, ports and build dependencies belong in each product? |
| [67 · Math libraries](67-math-libraries.md) | Which numerical operations should Eigen supply, and how are precision, allocation and solver accuracy checked? |
| [68 · Memory ownership](68-memory-ownership.md) | Which component owns each asset, trial state and published pose, and how are async jobs retired safely? |
| [Source index](SOURCES.md) | Which publications, manuals, standards and commercial claims support each topic? |

## 30. Interpretation and limits

Equations are either linked to their source or derived from stated laws and assumptions. Scene dimensions, tolerances, air coefficients and example actuator limits are illustrative inputs. The worked cases separate exact results from numerical approximations, sufficient bounds and engineering judgements. The simple wind model does not predict the full aerodynamics of a rotating tool. The catch calculations do not establish human strength limits. The software comparison is based on published evidence, with no claim of hands-on benchmarking or proof of demand.

**The product succeeds when the animator can keep what matters in a performance.** For a physical action, explain what moves it, what supports it and where its limits lie. For a stylised action, preserve the artist's chosen departures and show where the physical model resumes. Judge both by the approved motion that reaches the audience.
