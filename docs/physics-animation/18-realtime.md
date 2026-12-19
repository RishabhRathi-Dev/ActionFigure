# 18 · What to solve locally, what to coordinate and when to plan ahead

[Master design](README.md) · [Simulation](03-simulation.md) · [Arm](14-arm.md) · [Demand sharing](15-demand.md) · [Locomotion](17-locomotion.md) · [Solver and delayed coupling](27-solver.md) · [Live backend choice](35-runtime-choice.md)

The hand is already approaching the target when a heavier object is attached. A spring can respond to an extension at the next physics step. The elbow can run out of authority before the hand arrives. The character may need to start shifting weight **before** there is a visible hand error. This difference in anticipation determines which calculations belong together.

## 18.1 The dividing line

| Question | Smallest useful decision | When to widen it |
|---|---|---|
| What is the tension in this element? | Its current length, rate, activation and history, possibly an implicit local equilibrium | Several joints set its length, and its tension acts on all of them |
| How much moment can a hinge supply? | Current error, speed, passive response, actuator and stop limits | A shared tendon, power supply or reaction constrains another axis |
| Where can one hand go? | Limb FK/IK under a specified shoulder pose and motion | Shoulder needs reaction, hand is near singularity, another hand holds the same prop or limb limits bind |
| How should one limb distribute effort? | Small bounded optimization for its active muscles or motors | Biarticular muscles, torso connections and external contacts change the feasible effort |
| What happens in a collision? | Generate a pairwise contact point and normal | The response must account for all linked inertia, active contacts, friction and joint constraints |
| How should the planted body accelerate? | One current-state body solve for the assumed set of contacts | A foot needs to move, the target needs earlier preparation or the environment will change |
| Which foot, hand or support should change next? | A short horizon of contact alternatives with timing and landing conditions | Several future contacts, long flight, obstacles or a tight final pose need a longer plan |
| Does the motion look intentional? | Compare to approved key poses, rhythm and a reference, then review the whole shot | Global timing, anticipation and follow-through can change earlier phases |
| How does a decorative tassel settle? | Secondary local or chain simulation driven by the attachment | A heavy or snagged item needs two-way interaction |

“Local” means the response law has few inputs. Even a local muscle can be inside a coupled implicit solve. Rigid links transmit loads through simultaneous equations. Passing the wrist error to the elbow one display frame later and onward would introduce a delay whose size depends on the number of bones. An actual flexible material has finite wave speeds determined by its mechanical model. A chain of display-frame delays has no such justification. [MuJoCo equations of motion and constraint system](https://mujoco.readthedocs.io/en/3.3.6/computation/) · [Modern Robotics, recursive inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/)

## 18.2 Why a local force has a global effect

At a known configuration take the equations $M a=f+A^\mathsf T\lambda$ and $Aa=b$. Here $a=\dot\nu$, $M$ is positive definite on independent velocities, $f$ includes known active and passive loads minus bias, $A$ contains independent active constraint rows, and $b$ includes the velocity-dependent curvature term. For stationary sticking, $b=-\dot A\nu$. Eliminate accelerations,

$$
(AM^{-1}A^\mathsf T)\lambda=b-AM^{-1}f,\qquad
a=M^{-1}(f+A^\mathsf T\lambda).
$$

The off-diagonal entries quantify how one reaction affects another constraint. A locked grip changes the inertia seen at a foot. Redundant contact rows can make the left matrix singular. Unilateral contact also needs sign and slip tests. An equality solve yielding a negative floor pressure signals an invalid sticking assumption. See [constrained dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-7-constrained-dynamics/) and [MIT on contact](https://underactuated.mit.edu/contact.html).

For one independent motion direction with row $j$ and no active constraints, an extra scalar force $F$ causes incremental task acceleration $jM^{-1}j^\mathsf TF$. Hence $m_{\rm eff}=1/(jM^{-1}j^\mathsf T)$ in a linear direction. With fixed constraints replace $M^{-1}$ by

$$
P=M^{-1}-M^{-1}A^\mathsf T(AM^{-1}A^\mathsf T)^{-1}AM^{-1}
$$

where the inverse exists. If $jPj^\mathsf T=0$, the extra force cannot change acceleration in this direction while those constraints persist. A moving support can still prescribe the motion. A large gain is no substitute. The same algebra for an impulse gives the velocity jump at fixed pose. [Chapter 3](03-simulation.md) derives the analogous rigid-body contact denominator.

**A small calculation.** A 2 kg palm proxy and 6 kg prop proxy can translate along the same axis. With no grip the palm accelerates at 4 m/s² under 8 N. Lock their relative motion, so $M=\operatorname{diag}(2,6)$, $A=(1,-1)$, $f=(8,0)^\mathsf T$ and $b=0$. Then $AM^{-1}A^\mathsf T=2/3$, $AM^{-1}f=4$ and $\lambda=-6$ N. The accelerations become $(8-6)/2=1$ and $6/6=1$ m/s². A grip limited to 5 N cannot realize this equality. Under a simple sliding law transmitting 5 N, accelerations become 1.5 and 0.833 m/s². This contact transition requires a new response even though the local palm command is unchanged.

## 18.3 A current-state whole-body optimization

Suppose the feet and palm contacts for the next small interval are specified. Let $a,\tau,\lambda$ be candidate generalized accelerations, active torques and contact forces. Express each task $i$ in its relevant frame. For smooth Euclidean task coordinates one possible target acceleration is

$$
a_i^*=\ddot x_{i,d}+K_{d,i}(\dot x_{i,d}-J_i\nu)+K_{p,i}(x_{i,d}-x_i).
$$

The displayed equation assumes the measured point is a function of configuration alone. For a moving target, express the goal and its derivatives in the world frame. If using a time-dependent task frame directly, include the explicit time derivative in the measured rate and its total derivative in acceleration as well. Use a rotation-vector error for angular rows with frame-consistent rates. A proposed instantaneous quadratic problem minimizes

$$
\sum_i w_i\left\|D_i(J_i a+\dot J_i\nu-a_i^*)\right\|^2+
w_\tau\left\|D_\tau\tau\right\|^2+
w_\lambda\left\|D_\lambda(\lambda-\lambda_{\rm prev})\right\|^2.
$$

$D$ matrices scale errors by inverse reference magnitudes, making unlike units comparable. Retain previous forces only for persistent contacts in compatible coordinates. Penalizing a disappearing foot force as if the foot were still planted creates a false preference. Cost terms are design choices inspired by [Kuindersma, Permenter and Tedrake's whole-body controller](https://groups.csail.mit.edu/robotics-center/public_papers/Kuindersma13.pdf) and [MIT on force and motion control](https://manipulation.mit.edu/force.html).

**Impose physical restrictions separately.**

- Whole-body dynamics $Ma+b_{\rm dyn}=S^\mathsf T\tau+J_c^\mathsf T\lambda+f_{\rm passive}+f_{\rm ext}$, including the free base. Never add a second copy of gravity inside $f_{\rm ext}$ if it already lives in $b_{\rm dyn}$.
- Sticking or moving support $J_ca+\dot J_c\nu=a_{\rm surface}$ for matching material points. Rolling contact requires its own velocity relation. Replace sticking tangential equalities by a sliding friction law. For ideal Coulomb sliding, friction opposes slip at the kinetic limit. A cone bound by itself would also admit forces assisting the slip.
- Unilateral normal force $\lambda_n\ge0$, Coulomb cone $\|\lambda_t\|_2\le\mu\lambda_n$, finite pressure patch and permitted contact moment. A tensile cable or welded grip uses different restrictions. Exact circular cones give a conic problem. A conservative polygon inscribed in each cone gives linear inequalities for a quadratic program.
- Joint, speed and effort bounds. In a scalar hinge over a short interval $h$, predict $\dot q^+=\dot q+ha$ and $q^+\approx q+h\dot q+\tfrac12h^2a$ for constant acceleration. Bound both and check future stopping distance. Respect a known power limit $|\tau_i\dot q_i|\le P_i$ at the measured speed. At zero speed the torque bound is still essential.
- For muscle actuation, a frozen-posture allocation can replace $\tau$ by $RF$ with current force limits. Use a consistent activation prediction if a newly requested force cannot appear instantly. Fully coupled tendon equilibrium or nonlinear future activation can require a different solver.
- Track required tasks with hard rows or explicit admissible tolerances. If no solution survives, expose which demand needs authorized relaxation. A controller that reports only its soft objective can hide centimetres of slip.

The problem is a convex quadratic program only with fixed contact modes, linear constraints, known coefficients and a positive semidefinite quadratic objective. Discovering whether the hand touches at all is a different problem. Torque commands must still be realized by the forward simulation. Predicted $\lambda$ is useful for checking and planning, but applying it again alongside an engine contact response duplicates a force.

## 18.4 How far ahead is far enough?

For a scalar coordinate approaching a stop with speed $v>0$ and maximum available braking acceleration $b>0$, $v_f^2=v^2-2bd$ gives a minimum distance $v^2/(2b)$ under immediate constant deceleration. A response delay $\Delta$ at constant pre-brake speed adds $v\Delta$. At 1.2 m/s with 4 m/s² braking and 50 ms delay, at least $0.18+0.06=0.24$ m is needed. If only 0.15 m remains, a late spring cannot provide the requested smooth stop under these bounds. The assumptions exclude changing gravity components, contact impacts and jerk limits. See [OpenStax on constant acceleration](https://openstax.org/books/university-physics-volume-1/pages/3-4-motion-with-constant-acceleration).

**Balance preview.** With $h_{\rm COM}=1$ m the walking model has $\omega=3.132$ s⁻¹. During a constant-pressure interval the divergent component satisfies $\xi(t+\Delta)-p=e^{\omega\Delta}(\xi(t)-p)$. Waiting 0.20 s multiplies an initial separation by about 1.87. If an unexpected push adds 0.20 m/s of forward COM velocity, its extra divergent displacement is $0.20/\omega=6.39$ cm immediately, roughly 11.95 cm after that delay if pressure stays unchanged. Moving pressure, changing support, angular momentum or height changes the prediction. This is why the planner should consider the time to unload, swing and place the foot. [Human and quadruped examples](17-locomotion.md) · [MIT on centre-of-mass models](https://underactuated.mit.edu/humanoids.html)

**Planning options.** With an editable contact schedule search over a few legal modes first, such as planted reach, movable shoulder plus lean, single step or brace with the free hand. For each, predict a feasible sequence of support, joint motion and load. Include terminal state and a recovery interval. Compare costs only among feasible candidates. Over a moving horizon, execute the first portion, measure the resulting state and repeat. Use a penalty or margin before switching equally good left/right plans to prevent oscillation. A new collision or fracture can override the previous commitment. For tightly timed offline shots optimize the complete sequence with contact events and forward validation. [Trajectory optimization](https://underactuated.mit.edu/trajopt.html) · [Whole-body planning with centroidal dynamics](https://groups.csail.mit.edu/robotics-center/public_papers/Dai14.pdf)

## 18.5 Run the same arm through the layers

| Situation | Immediate physical response | Coupled decision | Evidence that changes the plan |
|---|---|---|---|
| Slow level reach to $(0.55,1.40)$ m | Track reference and compensate gravity | Limb allocation with known shoulder support | Holding shoulder demand is about 13.33 N m. Check the path too |
| Same path in 0.5 s | Activation and torque limits cap actual response | Re-evaluate timing, shoulder motion and contact loads | At quarter phase the elbow alone requests about 9.30 N m against 8 N m available |
| Move target to $(0.70,1.40)$ m | Arm approaches reach limit | Choose allowable protraction and trunk rotation | A 6 cm shoulder shift restores geometry but still requires excessive holding effort in this example |
| Same target, step allowed | Shift weight before lifting and keep a valid stance | Plan timing, foot placement and landing speed before reaching | With 10 N of opposing pretension a 12 cm shoulder shift passes the final shoulder test. Foot placement and transient load checks remain |
| Grip feels an unexpected push | Contact transmits impulse or slips | Reassess the entire body using updated velocities | Check available support, actuator reserve and next possible foothold |
| Extensor drops to 50% | Available torque falls at the event | Reallocate, regrip, recruit the other hand or release if allowed | In the isolated press, maximum force falls from 40 to 20 N for a 30 N request |

The first four rows use [chapter 14](14-arm.md). For the elbow, 200 N at a 0.04 m moment arm gives the ideal 8 N m limit, as in [§16.4](16-condition.md). The last uses the independent [door shot](20-graphs.md). In an offline shot a keyed future loss of strength can permit advance preparation. In a live reaction the actor should only anticipate a loss if that information was available. Expose that distinction as an editorial choice.

## 18.6 A proposed real-time budget

These frequencies are **test configurations**. No ActionFigure renderer, solver or engine integration was benchmarked.

| Layer | Candidate frequency | Time separating updates | What happens between updates |
|---|---:|---:|---|
| Rigid contact, muscle state and stiff constraints | 240 Hz | 4.17 ms | Fixed substeps, additional event localization when needed |
| Tracking and effort allocation | 120 Hz | 8.33 ms | Hold or interpolate admissible commands and monitor limits each physics step |
| Whole-body correction and displayed pose | 60 Hz | 16.67 ms | Keep last feasible contact plan, update state under physics |
| Contact and short-horizon planning | 15–30 Hz and on major events | 66.67–33.33 ms | Predict from current measured state, discard a result made stale by a changed contact set |
| Full shot refinement | Offline | Shot-dependent | Optimize, replay from a verified initial state and compare the bake |

These periods are **not independent processor budgets**. At 60 display updates per second, a serial critical path with four dynamics steps, two allocation solves, a body solve, scheduled planning and display must fit roughly 16.67 ms in total. For hypothetical costs of 1.5, 0.8, 2.0, 3.0 and 3.5 ms respectively, the planning frame consumes $4(1.5)+2(0.8)+2+3+3.5=16.1$ ms. Only about 0.57 ms remains. A contact spike adding 2 ms causes a missed deadline even if the average is acceptable. Measure high percentiles, worst event time and parallel synchronization costs.

**An integration warning.** Take an undamped mass-spring mode with mass 0.05 kg and stiffness 20,000 N/m. Then $\omega_n=\sqrt{k/m}=632.46$ rad/s. The semi-implicit Euler oscillator in [chapter 3](03-simulation.md) has bounded oscillations away from its endpoints for $0<h\omega_n<2$. At 240 Hz the product is 2.635. Even this candidate physics rate fails the isolated test. At 480 Hz the product is 1.318, inside the bound but still in need of accuracy checks. Damping, coupled modes, joint limits and a different solver change the criterion. Compare [Stable PD](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf) and [Small Steps in Physics Simulation](https://mmacklin.com/smallsteps.pdf). This example uses a bilateral test oscillator, separate from a damage-enabled tendon.

**What evidence exists?** [Real-Time Simulation of Three-Dimensional Shoulder Girdle and Arm Dynamics](https://pmc.ncbi.nlm.nih.gov/articles/PMC4068297/) reports seven segments, eleven degrees of freedom and 138 muscle elements. Its reported arm flexion took 92% of movement time to simulate using a particular implicit method and approximations. [Kuindersma et al.](https://groups.csail.mit.edu/robotics-center/public_papers/Kuindersma13.pdf) report 1 kHz control for a specific 34-degree-of-freedom humanoid controller in simulated tasks. These demonstrate different subsystems with different workloads. Neither establishes the performance of a complete character with cloth, damage, graphics and changing contacts.

## 18.7 State, recovery and evaluation

- **A checkpoint** preserves poses, velocities, active controls, muscle activation, spring internal state, accumulated damage, attachment identity, support phase, contact history required by the solver, planner commitments and environmental time. A skeleton pose alone cannot reproduce a loaded tendon.
- **At an event** retain the pre-event state, locate the transition, update contacts or structure, enforce impulse and energy accounting, then integrate the remaining interval. Invalidate cached loads of lost contacts. [Chapter 16](16-condition.md) covers fracture and irreversible history.
- **When a deadline is missed**, keep monitoring physical limits, discard stale plans, restrict discretionary planning candidates and simplify nonessential visual secondary motion first. A previously planned hold is acceptable only while still feasible. If support fails, permit a controlled fallback, stumble or fall according to the shot. Report any unauthorized miss.
- **When an edit changes the past**, replay from a consistent earlier checkpoint. If a future deadline influences anticipation, invalidate back to the earliest affected planning interval. Pure viewing-speed changes can reuse an existing take.
- **For validation**, measure task error by axis, unplanned sliding, minimum clearance, contact timing, momentum residual, unexplained work, torque saturation duration, peak and integrated loads, damage transitions, recovery and time spent per layer. Repeat with smaller steps and unchanged physical inputs. Keep measured misses distinct from numerical nonconvergence.

For repetitive motion a phase-based controller may be sufficient. [SIMBICON](https://www.cs.ubc.ca/~van/papers/simbicon.htm) is a useful example of feedback around a gait. [LQR](https://underactuated.mit.edu/lqr.html) addresses local stabilization around a model or trajectory, and [limit-cycle analysis](https://underactuated.mit.edu/limit_cycles.html) distinguishes phase return from static equilibrium. None eliminates the need to select an action when the environment changes.

[Control design](19-controls.md) · [Review tests](22-review.md) · [Master design](README.md)
