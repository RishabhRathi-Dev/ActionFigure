# 38 · What would it mean for the same action to behave consistently?

[Master design](README.md) · [Testing the hosts](31-validation.md) · [Numerical trials](36-solver-trials.md) · [MuJoCo](37-mujoco.md) · [One engine in four environments](39-mujoco-everywhere.md) · [Baked delivery](40-baked-scope.md)

**The strongest way to preserve an approved performance is to solve it once, retain its physical history and send the evaluated motion to each destination.** The strongest way to preserve its ability to respond to new events is to run the same physical model, controller and solver with the same observations and authority over the interacting bodies. The second route still needs measurements. If two hosts must use different dynamics, qualify specific behaviours across an agreed range of scenes. Treat the rest as unsupported until examined.

Consider a shot in which a person opens a heavy door. The director asks whether the fingers stay on the handle. The technical artist asks whether the weakened arm actually supplied the required effort. The game designer asks whether someone on the other side can stop the door. All three can be looking at identical frames and have different answers.

## 38.1 Decide which agreement the production is buying

| Claim | Controlled comparison | Evidence that could establish it | What remains unknown |
|---|---|---|---|
| Same instructions | Same time, rig, goal, load, limits and permissions | Compare the interpreted physical inputs at the boundary of each application | Whether the dynamics agree |
| Repeatable simulation | Same implementation and numerical environment, complete starting state, ordered inputs | Restore at several times. Compare the next physical state, then the uninterrupted continuation | Portability to another configuration |
| Same physical response within limits | Same experiments on each supported configuration | Compare speeds, forces or impulses, work, slip, recovery and the decisions they cause | Behaviour outside the tested range |
| Same action outcome | Same definition of success and permissible alternatives | Both release before obstruction, both retain grip, or both fail under overload with the specified response | Whether they followed the same path or used the same work |
| Same approved screen movement | Same take, compatible rig, specified playback settings | Compare the evaluated world transforms, velocities and timed markers in the destination | Forces and ability to respond to a new event |

For a background walk a successful step within the allowed footprint may suffice. For a close-up of a key entering a lock it may be necessary to reproduce the entire relative trajectory. For damage triggered by a wrist tendon, a faithful hand trajectory alone is inadequate. Two opposing muscles may each increase force by the same amount with zero change in net moment when their lever arms are equal. [The shoulder example](33-solver-decision.md) shows the missing information. Agreement between engines is also weaker than agreement with a measured physical system. Use independent analytical fixtures and, where physical fidelity is claimed, observations from the intended reference. This distinction follows the [verification methodology discussed by NASA](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/verassess.html).

## 38.2 Write down what advances from one instant to the next

Use $x_k$ for the complete physical state at time $t_k$, $z_k$ for the controller's memory and $w_k$ for everything the environment supplies during the step, including the ordered event times. Let $d_k$ be the animator or player's direction, $H$ the observation model, $\pi$ the policy and $F$ the numerical advance for model parameters $\theta$ over $h_k$ seconds. For one explicit controller update per physical step, write

$$
y_k=H(x_k,w_k),\qquad (u_k,z_{k+1})=\pi(y_k,z_k,d_k,h_k),
\qquad x_{k+1}=F_{\theta,h_k}(x_k,u_k,w_k).
$$

This is a bookkeeping model of the proposed pipeline. For a higher-frequency controller, multiple integrator stages or an event that splits an interval, expand the corresponding updates in their actual order. At display time $t$, a separate mapping $P$ samples the history, retargets and evaluates the destination rig. The visible bones are $P(x_{0:k},t)$, with any additional host layers documented. See the [MuJoCo stepping and control sequence](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) and [MIT on hybrid contact dynamics](https://underactuated.mit.edu/contact.html).

If each update is deterministic and every argument and rule matches, equality after one step follows by substitution. Repeat the argument at each step to obtain the same history. Matching just the name of $F$ establishes only one part of this argument. A Blender frame handler that updates the goal once per image and a game controller that updates it every physical step can produce distinct $u_k$ even from the same drawn curve. A game capsule that holds the pelvis up changes the model. A host that applies foot IK afterwards changes $P$.

**How far does MuJoCo's guarantee go?** Its [4.2.0 reproducibility guidance](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html#reproducibility) confines exact numerical reproducibility to a matching version and architecture, warns of differences between operating systems, and describes sensitivity to incomplete restarts. The [state documentation](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) distinguishes inputs to integration from derived quantities. An ActionFigure replay also needs everything external to MuJoCo that can affect future inputs. A project that saves only bone transforms is missing even the momentum.

### What to freeze for a reproducible take

| Record | What to compare before interpreting a difference |
|---|---|
| Physical model | Stable body and joint identities, parent frames, anchors, axes, limits, lengths, masses, centres, full inertia tensors in stated frames, gravity, collision proxies, contact pairs and filters |
| Laws and drives | Actuator line of action and sign, active versus passive force, activation rates, saturation and rate limits, tendon slack and hardening, failure rule, contact compliance, friction and restitution conventions |
| Numerical configuration | Exact engine build and dependencies, platform, precision, integration and contact options, step schedule, iteration limit, stopping test, sleep policy, threading and ordering where relevant |
| Initial or restored state | Model revision, time, configuration, generalized velocity, activations, previous solve information including warm starts, stored delays, plugin state, persistent inputs and any state required by enabled features |
| State outside the engine | Task phase, controller integrals, planned supports, grip ownership, permanent set, damage, broken topology, pending transitions, procedural randomness and the next input to consume |
| World observations | Actual collision surfaces in core coordinates, proxy trajectories with velocities, applied forces and points, external impulses, wind field, exact event times, clock origin and ordering of simultaneous events |
| Presentation | Rest transforms, basis and units, root motion policy, clip time, interpolation, compression, blending, retargeting, IK, display delay and evaluation phase |

**Test restoration at a difficult time.** In the strap example, a new strap at 10 mm extension carries 200 N. A previously yielded one under the proposed hardening law carries 50 N at the same length. Restoring identical joint poses and velocities with a fresh strap gives four times the correct force. The first new step is already wrong. Record the material history and future control state. See [condition mechanics](16-condition.md) and [the three unloading laws](33-solver-decision.md). Across different engines use a common physical start or repeat a prescribed settling phase. Internal contact caches and multipliers generally have no established one-to-one translation.

## 38.3 The hand, the door and a 21% error with the same solver

Use a separate **impact** test before the sustained door press in [chapter 20](20-graphs.md). At the instant of first touch, the hand travels at $v=1$ m/s perpendicular to the door, at radius $r=0.80$ m. Represent the hand and upstream arm by an assumed normal effective mass $m=2$ kg for this instant. Give the door a fixed frictionless hinge, inertia $I=6$ kg m² about that hinge and zero initial speed. Ignore tangential impulse, other contacts and any finite motor or closer torque over an ideal instantaneous impact. Choose zero coefficient of restitution along the normal. These are test assumptions. A real arm's effective mass depends on its pose and constraints.

Let $j$ denote the positive normal impulse delivered to the door. Impulse–momentum on the hand and angular impulse about the hinge give

$$
v_h^+=v-\frac{j}{m},\qquad I\omega^+=rj,\qquad v_d^+=r\omega^+.
$$

Zero restitution requires zero separating speed immediately after this impact. Consequently

$$
v-\frac{j}{m}=\frac{r^2j}{I},\qquad
j=\frac{v}{1/m+r^2/I}=1.64835\ \mathrm{N\,s}.
$$

The door presents a contact mass $I/r^2=9.375$ kg. Both surfaces now move at $0.17582$ m/s and the door turns at $0.21978$ rad/s. The denominator is the sum of the inverse masses felt at contact. It is the scalar instance of the constrained impact calculation in [Tedrake's multibody dynamics](https://underactuated.mit.edu/multibody.html) and [chapter 27](27-solver.md).

| What actually ran | Hand after impact | Handle after impact | Interpretation |
|---|---|---|---|
| One coupled solve with the door free | 0.17582 m/s | 0.17582 m/s | The intended inelastic collision |
| Door intentionally latched | 0 | 0 | The hand delivers 2 N s. The lock supplies the opposing 1.6 N m s of angular impulse about the hinge |
| Arm sees a frozen copy of a free door. The game later gives the real door the measured 2 N s | 0 | 0.21333 m/s | The surfaces separate despite the specified zero restitution |
| Approved free-door take played against a newly latched game door | Recorded hand continues | 0 | The hand passes into the obstruction unless another system intervenes |

The frozen copy makes $r^2/I$ disappear from the hand's calculation. The result $j'=mv=2$ N s exceeds the coupled result by $j'/j-1=mr^2/I=0.21333$, or **21.33%**. Passing equal and opposite impulses between applications still leaves the wrong relative velocity. This error survives even if both applications use precisely the same library. A shared live calculation needs the door's response *during* the interaction.

As an independent check, the initial kinetic energy of the reduced hand mode and door is 1 J. This excludes any other modes of a full character. In the free-door case the final energy is $\tfrac12 m(v_h^+)^2+\tfrac12 I(\omega^+)^2=0.17582$ J. The missing energy is allowed by the inelastic law. The delayed copy case leaves $0.21333$ J. Both cases lose energy. Merely observing that neither creates energy would miss the defect. For exchanged forces over finite time, also check work at both sides of the interface, accounting for intended storage and loss. [Sadjina and colleagues](https://arxiv.org/abs/1602.06434) develop this principle for coupled simulators.

**What this calculation predicts.** It is an ideal rigid impact limit. MuJoCo's [compliant constraint formulation](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) can spread load over time. Match the chosen physical law before using the impact numbers as a pass criterion. For a compliant target, compare compression, rebound speed, accumulated impulse and work over a declared common window. A backward impulse report cannot repair an incorrect forward model.

## 38.4 When two solvers are unavoidable, calibrate physical responses

Suppose the game must use its existing world while the artist works in MuJoCo. Both backends receive a physically described rig, an identical control objective, explicit force bounds and identical permissions. Each backend has its own translation into the available drives and constraints. [Le Lidec et al.](https://arxiv.org/abs/2304.06372) explain how contact assumptions and numerical approximations affect simulated responses. The translation is an experimental system identification problem. Simply transferring slider values is unjustified.

**Begin with one joint.** Lock the upstream joints and isolate a hinge with known moment of inertia $I$ about its axis. Compensate or remove gravity for this test. Use a small unsaturated displacement $e$ from the target. The linearized test model is

$$
I\ddot e+D\dot e+Ke=\tau_{\rm ext}.
$$

A steady applied torque produces $K=\tau_{\rm ext}/e_{\rm steady}$. With the test torque removed, substitution of $e=\exp(st)$ gives the characteristic equation $Is^2+Ds+K=0$. For underdamping the real part of the roots is $-D/(2I)$. If the envelope of same-sign peaks drops from $A_1$ to $A_2$ over $\Delta t$, then

$$
D=\frac{2I}{\Delta t}\ln\!\left(\frac{A_1}{A_2}\right),
\qquad
\omega_d=\sqrt{\frac{K}{I}-\left(\frac{D}{2I}\right)^2}.
$$

This is the torsional version of [OpenStax's damped oscillator](https://openstax.org/books/university-physics-volume-1/pages/15-5-damped-oscillations). Peak spacing should independently approach $2\pi/\omega_d$. If the response is overdamped there are no such peaks. Fit the step response instead. Large dry friction, a dead zone, a stop or a saturated drive invalidates this identification experiment.

For example, under 1 N m a deflection of 0.01 rad implies $K=100$ N m/rad. With $I=0.04$ kg m² and a chosen $D=0.8$ N m s/rad, the target envelope is $\exp(-10t)$ and $\omega_d\approx48.99$ rad/s. A same-sign peak about 0.1283 s later should be about 27.7% as large. These are derived targets for an artificial joint. If the imported drive matches static sag but damps twice as quickly, a pose inspection would miss a visible difference in recoil. Change the carried mass next. A drive that silently scales its authority with inertia may reproduce a light arm while lifting an implausibly heavy prop.

**Expand the experiments one mechanism at a time.**

| Test | Vary | Compare before accepting the mapping |
|---|---|---|
| Free body, no contacts | Known impulse at centre, then offset | Linear and angular velocity changes, correct frame and units, centre of mass |
| Loaded hinge | Direction, speed, pose, saturation, damage | Static sag, response time, overshoot, torque actually delivered, passive resistance after active drive loss |
| Tendon and grip | Slack, routing, preload, partial unloading | Tension against length and velocity, permanent extension, path-dependent work and release threshold |
| Normal contact | Approach speed, effective mass, shape and time step | Contact onset, maximum compression, rebound, integrated impulse and final motion |
| Friction | Ramp angle, motion direction, load, contact patch | Breakaway, sliding deceleration, twist, persistent creep and residual foot drift |
| Character and prop | Hand and door together, weak arm, door jam | Relative handle error, angular momentum about hinge, contact duration, assistance and failure decisions |
| Balance | Change support polygon, push time and magnitude | Which feet actually support load, unintended slips, recovery time, extra step or fall |
| Secondary motion | Change wind and direction with the same reference area | Sway, settling and work, plus any reaction on the parent declared by the model |

Obtain physical target values from a specified model, independent fixture or measured scene. A pinned MuJoCo trajectory can also serve as the artistic reference. That choice establishes a consistency target, not proof of realism. A reasonable fitting objective for backend parameters $\beta$ is

$$
\min_{\beta\in\mathcal B}
\sum_{a\in\mathcal C}\sum_i w_{ai}
\left(\frac{m_{ai}(\beta)-m^{*}_{ai}}{s_{ai}}\right)^2 .
$$

Here $\mathcal C$ contains calibration scenes, $m_{ai}$ is an observed scalar quantity in scene $a$, $m^*_{ai}$ its target, $s_{ai}>0$ the agreed physical scale for error and $w_{ai}$ a nonnegative priority. $\mathcal B$ contains admissible mappings. The normalization prevents metres and newtons being added directly. This adapts [MIT's system identification formulation](https://underactuated.mit.edu/sysid.html). Freeze the fit and repeat on held-out loads, directions, times and combinations. Do not fit a fresh friction value to each shot. Never trade away forbidden penetration, a missing fracture or an unbounded drive for a better mean score. Reject those cases separately.

## 38.5 Test the decisions, especially close to failure

Return to the [loaded arm at frame 72](25-arm-workflow.md). At B, the shoulder needs $13.32525$ N m. Each cable has a fixed 0.05 m moment arm. The positive one can now pull at most 270 N. Assume the remaining joints and grip are adequate.

| Direction allowed by the animator | Maximum net shoulder moment | Reserve relative to the required hold |
|---|---|---|
| Keep the 10 N opposing preload | $0.05(270-10)=13.0$ N m | $-0.32525$ N m. Static hold impossible under these assumptions |
| Permit complete release of that preload | $0.05(270)=13.5$ N m | $+0.17475$ N m. A static solution exists for this joint |

At this pose the point payload is 0.55 m horizontally from the shoulder. An extra mass $\Delta m$ adds $9.81(0.55)\Delta m$ N m. In the second case, the additional mass that exhausts the reserve is

$$
\Delta m_{\rm critical}=\frac{0.17475}{9.81(0.55)}\ \mathrm{kg}\approx 0.03239\ \mathrm{kg}.
$$

Adding 20 g costs 0.10791 N m and still leaves positive reserve. Adding 40 g costs 0.21582 N m and defeats this hold. These are useful paired tests because the poses are identical. A game that attaches the object as a purely visual child has lost the very quantity the test measures. A controller may still step, change the lever or accept sag if authorized. Compare at the same pose *before* evaluating that recovery.

**How certain is the sign?** Let $R=C-D$ be the computed margin of capacity over demand and suppose independent engineering analysis bounds the absolute errors by $b_C$ and $b_D$. By the triangle inequality the true margin lies in $[R-b_C-b_D,R+b_C+b_D]$. Positive lower bound establishes reserve. Negative upper bound establishes a deficit. A range touching zero calls for an uncertainty label, a better observation or an explicit tie rule. For example, an illustrative total error bound of 0.20 N m leaves the original 10 N preload case negative and the original relaxed case unresolved. The additional 20 g and 40 g tests also both become unresolved at this precision. Their nominal margins are only +0.06684 and −0.04107 N m. Agreement well away from failure does not qualify a backend near the threshold.

For a quadruped, compare the set of feet permitted to lift and the stability consequence of lifting each. Two diagonally symmetric choices may both be valid. If the story requires the left forefoot to step first, pin that choice as direction and test its feasibility. Otherwise compare progress, contact sequence constraints, slip, support loads and recovery, allowing either valid limb. [Chapters 15](15-demand.md) and [17](17-locomotion.md) specify the joint and support mechanics. Extending the state model to an unusual skeleton does not validate its gait.

## 38.6 Time and measurement can create discrepancies on their own

In the [door press](20-graphs.md), frame 84 at 60 fps occurs at $1.4$ s from frame zero, or 336 completed 240 Hz intervals. On a 24 fps timeline it is at sample coordinate 33.6. Rounding up to sample 34 defers the change by $1/60$ s. If the intended force drops instantly from 30 to 20 N at that event, leaving the old value active until sample 34 adds $10/60=0.1667$ N s. Over a 0.80 m lever that adds 0.1333 N m s of angular impulse to a free door if all other torques and the lever are unchanged. This is the special ideal step case. A ramp or finite activation requires integration of the actual force difference.

Compare the same physical interval, using a fixed world basis and agreed sign. For example, the impulse **on the door** is $\mathbf J=\int_{t_a}^{t_b}\mathbf F_{\rm hand\to door}\,dt$. Sum already integrated impulses directly. Integrate force samples with their effective durations only once. Also report the equal and opposite action on the hand. For a patch compare total moment about the same fixed origin and include any contact couples. Work requires velocity at the application point and the corresponding angular speed for a free couple. For an ideal instantaneous collision use pre- and post-impact energy and impulse. A force peak inferred by dividing impulse by an arbitrary video frame duration is unsuitable for fracture.

- **MuJoCo.** Label whether a value describes the evaluation, the integrated interval or the new configuration. Recompute derived observations at the required time without advancing the controller or consuming an event twice. Follow the [simulation pipeline](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html).
- **Godot 4.6 with Jolt.** The [integration guide](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html) describes estimated contact impulses with a restriction on concurrent contacts. During a multi-contact grip, a reported estimate cannot independently establish a local break load. Use an instrumented reaction with demonstrated accuracy, restrict the feature to a measurable net effect or decline the physical claim.
- **Unreal 5.6.** [Epic's sub-stepping guidance](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-sub-stepping-in-unreal-engine?application_version=5.6) describes delayed and possibly multiple callbacks. Keep physical event time separate from notification time. Preserve an actual separation and re-contact even when both become visible in one render frame.

In the graph editor show requested force, available ceiling, accepted actuator effort and observed contact response on the same seconds axis with units and observation quality. Add read-only traces for the comparison take, their difference, first divergence and any agreed tolerance. Mark unavailable evidence as unavailable. A synthesized zero would falsely indicate that the contact carried no load. Use [the existing Input, Target, Limit and Result roles](20-graphs.md).

## 38.7 Locate the first difference before changing a gain

Run this sequence separately for Blender, standalone, Godot and Unreal as applicable. A playback destination can enter at the final row. The intermediate rows are required only for claims that the destination actually solves the action.

| Pass | What to hold fixed | How to interpret the first mismatch |
|---|---|---|
| 1 · Independent fixture | Simplified mass, gravity, inertia and contact law | Check signs, units and whether the intended physical model is present |
| 2 · Simulation replay | Identical reference build, captured model and ordered control samples, no live host | A replay or checkpoint defect, missing input, nondeterminism or configuration change |
| 3 · Host round trip | Same reference inputs through each adapter, comparing before display | Conversion, callback phase, initialization, numerical environment or actuator mapping |
| 4 · Actual world sampling | Same reference solver while the host supplies the scene | Collision geometry, clock, moving supports, stale input or duplicate response |
| 5 · Different backend with prescribed drive | Common physical force or torque history, prescribed boundary motion, free dynamic response | Effective mass, friction, contact and integration differences. If the drive cannot be prescribed or measured, identify that limitation |
| 6 · Feedback enabled | Same goals and decision policy, each controller sees its own resulting state | Delayed or missing observations, saturated drives or a genuinely different contact mode |
| 7 · Surprise and restart | Same unannounced disturbance delivered at a specified physical instant, replay from before and after it | Reaction latency, branch selection, condition history, event duplication or recovery |
| 8 · Evaluated animation | One accepted take delivered to the identical target rig, first isolated and then in the production graph | Resampling, track binding, interpolation, compression, root application, blending or corrective layers |

One-step comparisons can isolate a local error without allowing it to grow. To compare different backends first initialize matching physical variables and permit only declared settling. Then also run uninterrupted trajectories. A controller that corrects a small initial mismatch may still fail after three steps. An initially similar fall may catch a ledge in just one simulation. [Chung and Pollard](https://www.cs.cmu.edu/~sejoonc/papers/PredictablePhysics.html) document changes of contact order under small perturbations in studied engines. Their experiments motivate these tests. They do not rank the current releases.

### What to report

Use world positions $p$, orientations $R$ as proper rotation matrices in one common basis and hand and handle transforms $G_h,G_d$. For two runs at the same physical time, the following directly measure translation, angular separation and the grip relative to its moving target.

$$
e_p=\lVert p_1-p_2\rVert_2,\qquad
e_R=\arccos\!\left(\operatorname{clamp}_{[-1,1]}
\frac{\operatorname{tr}(R_1^\mathsf{T}R_2)-1}{2}\right),\qquad
G_{\rm grip}=G_d^{-1}G_h.
$$

The rotation expression follows from the trace $1+2\cos\theta$ of the relative rotation. Clamp only for roundoff after checking orthogonality and handedness. Compare the two relative grip transforms by the same position and angle measures. Include both absolute and relative errors. A hand and handle drifting together have perfect relative alignment and potentially wrong world motion. [Chapter 31](31-validation.md) develops the receiving-rig checks.

Report worst error and its time, typical error, sign of each margin, timing and order of events, accumulated impulse, work, foot drift during each stance, minimum clearance, recovery time and whether the objective succeeded. Match events by cause and participants. Count missing, extra and reordered events. Report raw time errors before any optional phase alignment. A time warp can make two missed deadlines look identical. Compare physical states and final presentation separately.

Repeat tests across an agreed range of payloads, approach directions, collider resolutions, host frame schedules, operating systems, controller periods and disturbance phases. Include threshold sweeps and undisclosed evaluation scenes. For repeated perturbed tests publish counts by outcome and the input distribution. Keep version, model, settings, hardware and sampling method with each result. A change in engine, import profile, body proportions or physical law triggers review of the affected cases.

### A worked acceptance budget for visible contact

Suppose the animator allows **5 mm** of deviation at a fingertip relative to the intended handle throughout a close-up. This figure is a shot decision. The physical accuracy of a real grip would require separate evidence. Choose a marker fixed on the hand at distance $r=0.10$ m from a comparison frame at the wrist. For a rotation difference $\theta$, its error due to rotation is at most $2r\sin(\theta/2)$, the chord of a circle of radius $r$. The actual radius about the error axis can only be smaller. Use the full chain instead for independently articulated fingers.

The following are hypothetical upper bounds to request from the teams, all expressed in the same handle-relative frame. Track the time error separately from the spatial errors evaluated at matching times. Add only disjoint contributions.

| Contribution | Example allowance |
|---|---:|
| Wrist origin tracking relative to the reference handle at the same physical time | 1.0 mm |
| Relative wrist orientation within 1° including reconstruction | 1.7454 mm at the marker, rounded up |
| Additional translation from file sampling and reconstruction | 0.8 mm |
| Additional translation from destination binding and layers | 0.6 mm |
| A timing difference of at most 2 ms where reference marker speed relative to the handle is bounded by 0.30 m/s | 0.6 mm |

The last row follows by integrating the speed bound. The triangle inequality gives a total of at most 4.7454 mm under these assumptions. At a 2° orientation allowance the rotation contribution rises to about 3.49 mm and the sum to about 6.49 mm. The bound would no longer certify the shot. It does not predict an actual miss, since errors can cancel. Measure the complete destination trajectory, including times between stored keys. If the same-time error already includes orientation or timing, use that direct marker measurement instead of counting the effect again.

For an approved bake compared to itself, the physical tracking term belongs in the comparison with the animator's original target. It vanishes from the narrower test of whether the delivery reproduced the approved motion. For a cross-solver trial, retain that term and separately require correct grip state, preload and release order. A hand locked to the handle by an unlimited motor could otherwise receive a perfect score.

## 38.8 The product decision when the tests disagree

1. **If the instruction differs**, fix the physical description or conversion before tuning the backend.
2. **If only presentation differs**, repair binding, clock or animation evaluation. Preserve the accepted physical history.
3. **If model differences are measurable and bounded**, publish the supported actions, ranges, tolerances and known exceptions for that backend. An artist should see when a change leaves the qualified range.
4. **If the backend cannot observe the decisive quantity**, remove the corresponding physical guarantee. A keyed break may still be available as authored direction.
5. **If exact outcomes matter more than live intervention**, choose one accepted take or one authoritative running simulation. For networked play, exchange the authoritative outcomes and reconcile clients. Do not independently vote on fracture in two divergent simulations.
6. **If a live exchange genuinely needs both sides**, put the reacting group under one calculation where possible. Otherwise budget for a coupled method with explicit time synchronization and error tests, or decline that interaction.

For ActionFigure the lowest-risk starting point is one authoring simulation, independent physical checks and a destination playback comparison. The [one-backend deployment chapter](39-mujoco-everywhere.md) describes how far the same calculation could extend into live play. The [release proposal](40-baked-scope.md) explains which tests remain valuable if the first public output is baked animation alone.
