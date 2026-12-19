# 36 · What evidence would change the solver decision?

[Master design](README.md) · [Build or adopt](33-solver-decision.md) · [Candidates](34-backends.md) · [Live engines](35-runtime-choice.md) · [MuJoCo](37-mujoco.md) · [Product acceptance](31-validation.md)

A character reaches toward a handle. After an engine change the arm shudders and the grip slips. A new solver is only one possible remedy. A controller sampling stale motion, a new friction law, the wrong impulse units or a second animation constraint could produce a similar symptom. **A selection trial has to distinguish those causes.**

This chapter proposes controlled comparisons and derives expected outcomes for small tests. None of the timings, capacities or example gates below are measured ActionFigure performance. The human and animal examples are fictional mechanics fixtures. [Chapter 31](31-validation.md) tests finished product routes. The narrower question here is which numerical responsibilities should be adopted, extended or replaced.

## 36.1 Compare two different things deliberately

| Comparison | What stays fixed | What can vary | Decision it informs |
|---|---|---|---|
| Matching physics | Units, initial state, topology, force law, command schedule, contacts where prescribed, geometry and event times | Integrator, tolerances and implementation of equivalent equations | Whether a candidate reproduces the required mechanical model |
| Best result within a budget | Performance brief, permitted mechanisms, physical limits, test set, target hardware and quality thresholds | Candidate-specific conditioning, time step, iteration count, controller tuning and permitted approximation | Which complete solution the product could use |

A backend lacking a specific material law can still enter the second comparison with a documented substitute if the action allows it. Its result cannot establish equivalence to the first law. A benchmark with the same iteration count gives neither equivalent work nor equivalent precision across different algorithms. Compare error against elapsed time over a range of settings. [SimBenchmark](https://leggedrobotics.github.io/SimBenchmark/) illustrates speed–accuracy comparisons. [Le Lidec et al.](https://arxiv.org/abs/2304.06372) examine how the contact assumptions themselves change results.

These three paths answer different questions. The [baked delivery proposal](40-baked-scope.md) starts with the authoring reference and playback tests. For live support, test [one shared backend](39-mujoco-everywhere.md) when ownership permits, then compare any required alternative under the [same conditions](38-consistency.md).

- **Authoring reference.** Compare a pinned MuJoCo CPU build with direct analytical solutions. Give it a neutral task description and an accepted initial condition. Establish one smooth-motion configuration first. Keep any stiff, discrete or alternative contact profile separately named.
- **Live games.** Test the smallest physically interactive versions in both target engines. Use a controlled one-body drive and two-body impact before adding the entire character. Verify the command and report paths, including what happens at zero strength.
- **Independent challenger.** Where a required measurement, response law or cost fails, repeat that exact case under direct Jolt or the most relevant component from [chapter 34](34-backends.md). Add a focused custom calculation only when it can distinguish the disputed effect. No need to reproduce the entire application in every candidate.

Once a setting is selected on calibration scenes, freeze it before held-out trials. Retain both the best reproducible configuration and the configuration used by the actual host. If an effect requires a per-shot adjustment, record the adjustment and the animator's time.

## 36.2 A joint that is stable in one clock and unstable in another

Isolate a rotor of inertia $I>0$ with angular displacement $\theta$ from a fixed target and angular velocity $\omega$. Assume small motion, unlimited corrective torque, no gravity, no contact and no other damping. A proportional and derivative drive supplies $\tau=-K\theta-D\omega$ with positive gains. Continuous dynamics obey $I\ddot\theta+D\dot\theta+K\theta=0$. The mechanical energy derivative is $-D\omega^2$. The continuous drive is dissipative.

Now evaluate that torque **at the start of each step**, update angular velocity and then update position with the new velocity. The integrator is the velocity-first variant in [chapter 3](03-simulation.md). This treatment of damping is explicit. Compare [Tan, Liu and Turk's work on stable tracking](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf), which changes the controller discretization. No named host is assumed to use this exact test rule.

With $a=hD/I$ and $b=h^2K/I$,

$$
\omega_{k+1}=(1-a)\omega_k-\frac{hK}{I}\theta_k,\qquad
\theta_{k+1}=\theta_k+h\omega_{k+1}.
$$

Using the state $(\theta,h\omega)$ gives the step matrix

$$
A=\begin{bmatrix}1-b&1-a\\-b&1-a\end{bmatrix},
\qquad P(\lambda)=\lambda^2-(2-a-b)\lambda+1-a .
$$

The roots of $P$ are the step eigenvalues. Strict decay requires both magnitudes below one. See [Harvard's discrete-time stability discussion](https://hankyang.seas.harvard.edu/OptimalControlEstimation/app-lti-system-theory.html). For clarity the criterion can be derived here. For real roots, $P(1)>0$ and $P(-1)>0$ prevent the two roots from straddling either boundary. The product $1-a<1$ excludes both lying entirely above 1 or below −1. For a complex conjugate pair their squared magnitude is $1-a$, already below one for positive $a$. Both polynomial tests are then positive. Since $P(1)=b$ and $P(-1)=4-2a-b$, the strictly stable range for the positive gains is

$$
2hD/I+h^2K/I<4.
$$

This includes the damping term. Importing the undamped condition alone can be misleading. Choose $I=0.02$ kg m², $K=200$ N m/rad and $D=2.8$ N m s/rad. With $z=100h$ the condition becomes $z^2+2.8z<4$. The positive boundary is $z=\sqrt{1.4^2+4}-1.4$, so the step frequency must exceed about 96.033 Hz for this isolated model.

| Rate | Left side of the inequality | Largest eigenvalue magnitude per step | Expected behaviour |
|---:|---:|---:|---|
| 60 Hz | 7.4444 | 3.4928 | Rapid divergence |
| 96 Hz | 4.0017 | 1.0012 | Slow growth that a short preview could miss |
| 100 Hz | 3.8000 | 0.8633 | Decaying state |
| 120 Hz | 3.0278 | 0.4836 | Decaying state |
| 240 Hz | 1.3403 | 0.6455 | Decaying state |

Per-step magnitudes are evaluated at different durations. Compare motion at aligned seconds. The exact continuous solution for $\theta(0)=\theta_0$ and zero initial velocity, obtained from the roots of the differential equation, is

$$
\theta(t)=\theta_0 e^{-70t}\left[\cos(\sqrt{5100}\,t)+
\frac{70}{\sqrt{5100}}\sin(\sqrt{5100}\,t)\right].
$$

Use it to measure phase, overshoot and amplitude. A stable discrete result can still be an inaccurate imitation of the intended spring. Larger damping can destabilize this explicit update. A bounded real drive might clip and produce a limit cycle rather than diverge, invalidating the linear calculation once it clips.

**How the result changes the decision.** Compare a continuously equivalent native drive, the explicit commanded torque above and a more implicit treatment. Repeat with a controller refreshed each substep and then held over a full host frame. The table only applies to one refresh per indicated step. If a stable native drive passes the movement tests, change the command model or refresh schedule before replacing the dynamics engine. If the controller cannot update fast enough in a host, investigate native substep access or a bounded interaction wholly owned by the core.

## 36.3 A friction test that rotates without changing the problem

Give a 10 kg slider a horizontal plane with gravity 10 m/s² for this fixture only. Keep its orientation fixed using a guide that supplies only moments. The vertical reaction is 100 N. Choose isotropic static and kinetic friction coefficients both equal to 0.6 and no other horizontal resistance. The circular Coulomb limit is 60 N. Start at rest and apply a level 70 N force through the centre for 0.20 s. See [OpenStax on friction](https://openstax.org/books/university-physics-volume-1/pages/6-2-friction) and [MIT's treatment of friction cones](https://underactuated.mit.edu/multibody.html).

The ideal contact cannot hold. Along the applied direction the net force is 10 N. Acceleration is 1 m/s², final speed 0.20 m/s and displacement 20 mm. Rotation of the applied direction within the plane should rotate the trajectory without changing those magnitudes.

With a model that independently permits 60 N along each of two fixed tangent axes, a 45° push requires only $70/\sqrt2=49.50$ N on each axis. This square limit admits a static solution even though the resultant is 70 N. Its greatest diagonal capacity is $60\sqrt{2}=84.85$ N. Conversely, an inscribed diamond with vertices at the four axis limits admits only $60/\sqrt2=42.43$ N on that diagonal. A second test at 50 N, which the circle can hold, can expose the overly restrictive approximation.

| Force and orientation relative to friction basis | Circular static limit | Independent rectangular limits | Inscribed diamond |
|---|---|---|---|
| 70 N along an axis | Slip | Slip | Slip |
| 70 N at 45° | Slip | Can hold | Slip |
| 50 N at 45° | Can hold | Can hold | Slip |

A numerical solver may choose its tangent basis from the velocity or geometry. Record that basis if available. Repeat with different world orientations, small velocity perturbations and both signs, and measure slip over the contact duration. This test diagnoses an approximation. It makes no claim about which of these three laws any default backend implements.

**How the result changes the decision.** A quadruped that turns on the spot or a hand wrapping a slanted prop may depend on this directional response. If the observed slip changes with a rotation that should be immaterial, try a better friction representation, contact geometry or solver option. If the effect survives and changes support or failure decisions in required scenes, investigate a different contact backend.

## 36.4 How much uncertainty can a break decision tolerate?

A force number alone is insufficient. It needs a quantity, location, interval, sign and error model. In [chapter 35](35-runtime-choice.md), multiple static reaction distributions give the same motion. In the [spring example](33-solver-decision.md), two different unloading laws put different force on the same anchor. Neither problem is fixed by printing additional digits.

Suppose a fictional connection breaks when its specified **window-averaged tensile load reaches or exceeds** $F_b=300$ N. This is a separate test from the 300 N onset of strap yield. The interval must be defined in physical time. If an estimate $\widehat F$ has a justified absolute uncertainty bound $\epsilon$, then

$$
\begin{aligned}
\widehat F+\epsilon<F_b &\quad\Rightarrow\quad \text{below threshold},\\
\widehat F-\epsilon\ge F_b &\quad\Rightarrow\quad \text{threshold reached}.
\end{aligned}
$$

Other intervals are inconclusive. With a hypothetical validated 5 N bound, 294 N is below, 298 N is ambiguous and 306 N is above. A backend that reports an estimate without an established bound cannot use these decisions as proof. The greatest error observed so far may be exceeded on future scenes.

**A small time-step trap.** The same 1.5 N s impulse distributed uniformly over 10 ms or 2 ms yields average force of 150 or 750 N over its respective active duration. An average over a common 10 ms window containing the entire isolated impulse is 150 N in either case. An unresolved impulse alone cannot say which peak occurred. Derive damage from a resolved material law, an explicitly chosen impulse rule or a measured force window appropriate to the fictional element. Record story-directed breaks separately. [Impulse–momentum](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions) · [Damage interpretation](16-condition.md)

**How the result changes the decision.** Compare against a controlled reference with known transmitted load. Where a backend cannot supply credible local force or history, restrict its load-driven failure claim. Consider moving the connection to an accurately modeled coupled group. A custom break threshold on noisy unvalidated input is a poor reason to declare the feature complete.


## 36.5 Screen the physics with independent cases

Keep each test small enough for its first failure to have a short explanation. The required result is a stated invariant or analytical comparison. A visually similar animation is a separate deliverable.

| Trial and controlled change | What to measure | What the result would decide |
|---|---|---|
| [Loaded arm](37-mujoco.md) without contacts, then with a payload and a gravity-only hold | Reference torque at the original and shortened durations, hold acceleration, payload-induced change, axis sign and work | Rules out errors in transforms, masses, controller authority or inverse dynamics before contact is introduced |
| [Antagonist test](33-solver-decision.md) with 10 N maintained, then free to relax | Compare the 6.505 N tension deficit with the 3.495 N maximum permissible antagonist at reduced capacity | Whether a simple net motor can cover both tasks or a separate recruitment model is needed |
| [Routed cable](34-backends.md), straight and through a moving right-angle guide | Guide reaction, end forces, extension rate, mechanical work and changing lever arm | Whether native tendon routing supplies the required intermediate reactions |
| [Outage and saturation](35-runtime-choice.md) with a large target offset | Delivered torque, power, parent reaction, response to doubled inertia, active effort at zero capacity | Whether the host drive can reproduce the actuator contract |
| [Bilinear strap](33-solver-decision.md) with a 30 mm pull followed by a return to 10 mm | Entire load loop, permanent extension, peak force, recovered work and subsequent tension | Whether a native material is equivalent or needs a replacement |
| [Spinning prop](10-case-study.md) crossing a thin obstacle at different substep phases | First hit, normal, corner clearance and impact impulse | Whether the collision approximation is sufficient for the shot. A query named continuous collision need not cover the required angular motion |
| Shared prop between two hands, then release one while the other weakens | Total wrench, individual work, drift, support, release order and whether a redundant load allocation is unique | Whether the solver can support closed loops and whether a claimed local load is physically identifiable |
| [Yield, rupture and detached masses](16-condition.md) with nonzero parent spin | Pre/post velocities, angular momentum, surviving attachments, energy loss, collisions and late reaction removal | Whether predeclared break points suffice or a topology change is necessary |
| Planted biped and three-paw support, including a weak leg | Ground impulses, contact slip, actual support loss, feasible alternate stance and recovery | Whether a controller or contact model is failing under constrained support |
| Crosswind, clothing proxy and unexpected snag | Load direction, energy, attachment error and reaction on the body | Whether a decorative secondary simulation is adequate or the item must join the main physical group |

A **negative control** deliberately introduces an error. Apply an impulse twice, leave a zero-strength drive active, change rest length without restoring its history, or watch a hand reported after a second visual IK pass. A test suite that accepts these cases cannot establish the corresponding capability. [NASA's verification discussion](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/verassess.html) provides a useful distinction between model implementation and solution accuracy.

### Hold out cases after tuning

Calibrate on the one-second arm, level floor, central grip and forward travel. Reserve unseen combinations such as a translated and rotated parent, a different payload, a mirrored arm, a sloping moving support, a different foot order, a broken connection and a midair interruption. Shift event times through the physics step. Include actions that should fail and those that should recover.

For a physical threshold, place test cases on both sides and near the transition. A slight perturbation can legitimately switch a contact or break a joint. Map the transition against the known physical inequality where one exists. Large departures well away from it, unexplained dependence on body creation order or large changes after a display-only edit deserve investigation. [Chung and Pollard's study of predictable contact behaviour](https://www.cs.cmu.edu/~sejoonc/papers/PredictablePhysics.html) motivates perturbation tests. Its tested engines and versions do not rank today's candidates.

## 36.6 Compare budgets in the units that matter to each product

**Illustrative workload arithmetic.** Use the one-second reach and half-second hold, zero preroll, 240 equal physics intervals per second and a display target of 60 Hz. Count physical advances separately from the stored endpoints. One rollout takes 360 nominal intervals and has 361 boundary states before any extra collision or event splits. A 60 Hz baked clip has 91 sample instants including both ends. Export frequency does not set physical accuracy.

| Workload | Hypothetical budget | Derived allowance before other costs |
|---|---|---|
| Live game | 4.0 ms per 60 Hz display interval allocated to this effect, of which 1.0 ms is reserved for observations, control and publication | Four serial dynamics intervals share 3.0 ms, or 0.75 ms per interval for the entire active group |
| Blender live preview | One 1.5 s segment computed at playback speed with 0.30 s cumulatively reserved for other work | $1.20/360=3.33$ ms average per dynamics interval. This average can conceal an unacceptable input delay |
| Blender range preview from a changed key | Recompute the whole 1.5 s segment in 0.25 s, with 0.07 s reserved for transfer and rig evaluation | $0.18/360=0.50$ ms average per interval. Shortening the invalidated range could help more than a new solver |
| Standalone final bake | Eight candidate trajectories over six refinement rounds, with 2 s reserved for forward dynamics | $8(6)(360)=17{,}280$ intervals. The serial average allowance is about 116 microseconds each |

These intentionally different examples describe possible budget choices. Actual performance and project thresholds remain unmeasured. The last case assumes all 48 candidate rollouts are carried out serially. Independent candidates may run concurrently, but later refinement rounds can depend on earlier ones. Check the actual dependency schedule, preparation cost and final validation rollout. An offline optimizer with many trials can demand greater throughput than a single live player.

**Why a faster dynamics engine may barely improve the artist's wait.** Suppose a measured edit eventually divides into 80 ms of importing and converting the rig, 40 ms of forward stepping, 50 ms of planning and 30 ms of presentation on a serial path. These are example values. Total time is 200 ms. A fourfold step speedup changes it to $80+10+50+30=170$ ms. Eliminating the entire 40 ms could at most reduce time to 160 ms. Avoiding the 80 ms of unchanged reconstruction would improve that particular revision more. Time the whole workflow before funding a rewrite.

### How to measure it

| Workflow | Record across repeated trials | Intervene while running |
|---|---|---|
| Godot and Unreal separately | Time from input to first physical response and then first visible response, actual steps, missed deadlines, worst consecutive overruns, active groups, memory and quality | Change a target unpredictably, collide with another character, force a release, pause, resume, then repeat in a packaged build |
| Blender plug-in | Time to first useful preview, full solve, number of stale results, transfer and evaluated rig costs, undo latency and fresh-file playback | Move B while a prior solve is active, change timing and seek across a failure. Run live preview as a separate case |
| Standalone | Time and peak memory to load, calibrate, solve, refine, bake, reopen and independently verify the file | Repeat with the bare skeleton, then the skinned model. Disable the solver in the recipient and play the identical approved take |

Record machine, operating system, hardware power mode, build, precision, thread settings, solver and contact profile, exact asset revisions, warm-up policy, sample count and run duration. Compare cold starts and warmed cases. Distinguish a scene with many disconnected characters from one where everyone touches the same vehicle. Include elapsed transfer time and synchronization in any CPU/GPU comparison. GPU throughput for many independent worlds does not determine single-character response latency.

Report median, high percentiles, worst observed time, deadline misses, quality and any skipped work. Retain the joint distribution of error and elapsed time. Silent changes in detail, contact law or reaction reporting invalidate a speed comparison. [Chapter 31](31-validation.md) identifies profilers and the distinction between time per subsystem and end-to-end critical path.

## 36.7 Make the decision without a fabricated aggregate score

Decide which requirements are mandatory for the action before seeing the result. For example, an animation-only standalone bake requires a correct target skeleton and approved movement in the recipient. A live catch requires a response to an unseen collision. A character whose injury is determined by a particular joint load needs that load at a suitable time resolution with an acceptable error model. A candidate cannot compensate for missing evidence on a mandatory item by being faster on unrelated cases.

| Result for one workload | What to conclude | Next engineering decision |
|---|---|---|
| Native behaviour passes the analytical, hold-out, budget and delivery checks | Qualified only for that profile and platform | Adopt the backend for that scope and retain tests for upgrades |
| Accurate at small steps but too slow | Quality is achievable, timing remains open | Profile setup, control, geometry, step and host waits individually. Compare settings and another backend at matched quality |
| Fast but wrong even after refinement | Likely model, input, mapping or authority difference | Check contact law, units, activation and hidden correction. Replace only the identified component if possible |
| Good isolated dynamics but bad host result | The adapter, ownership or observer is implicated | Isolate host timing, duplicated loads, pose blending and measurement availability |
| Correct physical performance but failed baked delivery | The failure occurs after the physical solve | Correct parent mapping, root motion, sampling, compression or importer settings |
| Same defect in two serious candidates and a focused replacement demonstrably resolves it | Evidence for a custom component | Compare maintenance and performance at the system boundary. Keep the rest of the backend if possible |
| A required observation cannot be collected | Unverified | Improve instrumentation, change ownership or narrow the claim. An unknown is never a pass |

For surviving solutions, compare the trade-offs directly. One is preferable if it meets every mandatory condition, is no worse on all agreed measures and improves at least one. Where accuracy, latency, portability or maintenance conflict, record which production requirement controls the decision. Revisit it if that requirement changes.

**Review record.** Keep one record for each workload and execution profile containing the declared physical law, test scene and revision, exact solver build, inputs, permitted approximations, acceptance limits, measured outcomes, first divergent time, coverage gaps, proposed fix and evidence after retest. The current status is **analytical expectations and documentary research only**. Start with the reference arm and strap and a reopened skeletal clip with the solver absent. Before claiming live reactions, verify a controlled motor and interaction in each engine.

[Decision rationale](33-solver-decision.md) · [MuJoCo qualification](37-mujoco.md) · [Master design](README.md)
