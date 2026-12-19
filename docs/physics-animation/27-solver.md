# 27 · How the host-independent solver would calculate one physical step

[Master design](README.md) · [Architecture](26-architecture.md) · [Simulation](03-simulation.md) · [Condition](16-condition.md) · [Whole-body coordination](18-realtime.md) · [Validation](31-validation.md) · [Backend comparison](34-backends.md) · [MuJoCo trial](37-mujoco.md)

A hand reaches a door, attempts to sustain 30 N, loses capacity and may need help. There are three different calculations. **Planning** chooses what to try and when. **Control** estimates which efforts could realize it. **Forward dynamics** determines what actually happens under the chosen model and available effort. An animator can revise the first two. Measured force, slip and joint motion come from the last.

The proposed reference is a host-independent, fixed-timeline multibody simulation with explicit contact and failure events, bounded actuation and a separate planning layer. Begin with one CPU reference profile for repeatable offline analysis. Test any faster profile against it. [The earlier comparison](33-solver-decision.md) proposed a MuJoCo authoring trial. The current [C++20 design](66-cpp-project.md) starts with a bounded [independent physical step](43-own-solver.md), using [numerical building blocks](67-math-libraries.md) and [one writer per coupled group](68-memory-ownership.md). No production solver has been qualified. The mathematics below defines a candidate and its limits, with small calculations that can be checked independently of any host.

## 27.1 What the solver receives

A mechanical model supplies a set of bodies with positive masses and physically consistent inertia tensors, a kinematic tree or forest, joint limits and any additional loop constraints, collision shapes and filters, routed elements, actuator limits and material laws. Static supports and prescribed motion are identified separately from finite-mass bodies. Refer to [mesh and mass properties](04-meshes.md) and [physical rig preparation](13-rig.md).

At physical time $t$, the proposed state contains the following information.

| State | What would be lost by saving only joint angles? |
|---|---|
| Configuration $q$ and generalized velocity $\nu$ | Free-base motion, approach speed, spin, and the direction the elbow will move next |
| Internal state $z$ | Excitation history, fibre and spring state, fatigue, permanent stretch, damage and surviving attachments |
| Discrete mode | Active grips and supports, latch, joint availability, controller phase, pending releases and failure side |
| World and inputs | Moving supports, scheduled disturbances, events already consumed, contact permissions and other bodies that can react |
| Numerical and planning state when required | Persistent contact features, warm starts, step remainder, chosen plan, controller integrals, random choices and the solver build |

Configuration and velocity can have different dimensions. A unit quaternion has four components for three rotational freedoms. With $\dot q=N(q)\nu$, a relative contact velocity is a Jacobian times $\nu$ plus any prescribed surface contribution. Use increments on the rotation group when advancing pose. [MuJoCo's computation chapter](https://mujoco.readthedocs.io/en/3.3.6/computation/) describes generalized coordinates, velocity, system state and constraint forces. [Modern Robotics on rotations](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-2-3-exponential-coordinates-of-rotation-part-1-of-2/) explains rotation increments.

**Start in equilibrium** means find an initial pose, feasible effort and contact forces at zero velocity and acceleration under the declared supports and world. Internal states must be compatible too. A clamped shoulder is an external support. A free character must obtain support from real contacts. A stationary pose with a fatigable actuator may be mechanically balanced for an instant while its capacity continues to decline. Where equilibrium fails, report a transient, allow a settling interval or require a different start. [Chapter 25](25-arm-workflow.md) distinguishes these choices.

## 27.2 Which mathematical representation should travel between hosts?

| Candidate | What it represents well | Difficulty that matters here |
|---|---|---|
| Reduced coordinates | A free root plus joint freedoms. Tree joint geometry remains built into the coordinates | Grips forming loops, contact changes and fracture need extra constraints or a changed topology |
| Independent rigid bodies with joint constraints | Adding a detachable body or breaking a connection is conceptually direct | Joint drift, conditioning, dependent rows and finite iteration error must be measured |
| Deformable or position-based model | Distributed cloth, soft connections and secondary shapes | Force and stress interpretation depends on the chosen law, constraints, time discretization and coupling |
| Prescribed animation with dynamic overlays | Reuse of a recorded performance, local compliance and downstream decoration | A prescribed parent can supply arbitrary reaction. It can invalidate a claim that the entire character generated the movement |

**Proposed reference.** Use reduced coordinates for intact articulated trees, explicit constraints for cross-links, limits, grips and contacts, and free bodies for props and detached parts. Model an intact breakable link as predeclared pieces with an appropriate connection if separation is required. Rebuild a tree only at an accepted event. Preserve world poses and compatible velocities. A backend may instead represent the same physical model with independent bodies if it passes the agreed joint, force and energy tests.

For an $n$-joint tree, recursive inverse dynamics can compute required effort without assembling every entry of the mass matrix. Contact requires the response to a set of constraint forces. Factorizations or articulated-body operations can evaluate $M^{-1}y$ without explicitly constructing an inverse. Cost then depends on active contact rows and coupling as well as the number of bones. See [Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/), [MuJoCo's inertia factorization](https://mujoco.readthedocs.io/en/3.3.6/computation/) and [XPBD](https://mmacklin.com/xpbd.pdf).

## 27.3 From animator intent to permissible commands

For a hand feature $x(q)$ in a fixed frame, the instantaneous velocity and acceleration are $J\nu$ and $J\dot\nu+\dot J\nu$. The world-frame tracking objective can request the desired acceleration plus proportional position and velocity correction. For a moving frame include its derivatives. For rotations use a consistent orientation error and angular rates. [Chapter 18](18-realtime.md) gives the constrained optimization and its limitations.

Suppose the door normal $\mathbf n$ is a unit vector and $P_t=I-\mathbf n\mathbf n^\mathsf T$ projects onto the tangent plane. During approach, control the gap and relative velocity. After contact, ask for tangential tracking through $P_t$ and a compressive force along the normal. The target force can enter the controller objective as a penalty on predicted reaction error. The free normal position follows the contact model. Imposing a rigid world-space palm target through a moving door can introduce an unlimited extra actuator. This division follows the [force and motion control treatment at MIT](https://manipulation.mit.edu/force.html).

For illustration, a proposed fixed-mode controller can minimize the dimensionless objective

$$
\sum_i w_i\left\|\frac{J_i a+\dot J_i\nu-a_i^*}{s_i}\right\|^2+
w_f\left(\frac{\widehat F_n-F_d}{s_f}\right)^2+
w_u\|D_u u\|^2.
$$

Here $a$ is candidate generalized acceleration, $a_i^*$ a requested task acceleration, $s_i,s_f$ positive task and force scales, $u$ a chosen actuator command vector and $D_u$ its scaling. $F_d$ is the animator's force target. A hat denotes a prediction. Choose nonnegative weights, separate incompatible units and enforce genuinely required limits as constraints. Include the equations of motion, support and slip laws, allowed control ranges, joint and power limits and the posture-dependent actuator mapping. For a convex quadratic problem, freeze pose and velocity, choose contact and stick or slip modes including sliding directions, use affine actuation and reaction predictions, approximate friction cones with polygons, retain linear constraints and use a positive semidefinite objective. An instantaneous power bound is linear in torque at a given speed. Optimizing both speed and torque introduces their product. Variable contact sequences and a nonlinear muscle model generally require other treatment. [Chapter 12](12-motion-selection.md) considers the wider search. [OSQP's documented problem class](https://osqp.org/docs/) is one example of where the narrower problem fits.

**Decision hierarchy.** First protect physical laws and explicitly retained limits. Then enforce required shot conditions within their tolerances. Among surviving choices, minimize secondary costs such as effort and deviation from preferred poses. If there is no accepted solution, identify what can be relaxed under the animator's policy. A weighted sum with a very large weight is still a trade-off. Exhausting a search budget does not prove that the task is impossible.

**Which signals enter forward dynamics?** The bounded motor command, activation or named assistance enters once. The controller's estimate of the floor or palm reaction is an expectation. The dynamics owner resolves the actual contact. A world-space force supplied by a real additional mechanism is a distinct input, carrying its own reaction and point of application.

## 27.4 A branch of the solver for muscles, springs and damage

For a muscle path of length $\ell_i(q)$, fixed to the moving bodies, define $R_{ji}=-\partial\ell_i/\partial q_j$ for ordinary joint coordinates. More generally use the negative path-rate map with respect to generalized velocities. Active tensions $F$ generate generalized loads $RF$ with power $\nu^\mathsf T RF=-F^\mathsf T\dot\ell$ for these paths. A single tension can load several joints. An attachment prescribed in the world may contribute additional external work. [Sherman, Seth and Delp](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) discuss the required moment-arm assumptions.

For the simple first-order activation law in [chapter 16](16-condition.md), holding excitation $u$ and time constant $\tau_a>0$ fixed over a subinterval $h$ gives

$$
a_m^+=u+(a_m-u)e^{-h/\tau_a}.
$$

The subscript distinguishes muscle activation from generalized acceleration. With an illustrative $\tau_a=0.04$ s, $u=1$, $a_m=0$ and $h=1/120$ s, the endpoint activation is about 0.188. A 200 N actuator under an assumed linear isometric relationship could then supply about 37.6 N active tension at the end. The interval average is smaller. Integrating the exponential gives mean activation $1-(\tau_a/h)(1-e^{-h/\tau_a})\approx0.0973$ and mean tension about 19.5 N. A controller assuming the full 200 N immediately can predict support that never arrives. This example is an invented test condition using a stated law, independent of the quasi-static door comparison. See [OpenSim on activation dynamics](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090590/First-Order%20Activation%20Dynamics).

Choose a model per actuator. An active fibre in series with a massless elastic tendon must satisfy force equilibrium at a compatible length. Adding the fibre tension and the transmitted tendon tension as two joint loads would count the same transmission twice. Include passive parallel effects once. If a nonlinear fibre equilibrium cannot be resolved within tolerance, reduce the step or report an unresolved actuator state. [Millard et al.](https://nmbl.stanford.edu/publications/pdf/Millard2013.pdf) compare alternative muscle models and their numerical behaviour.

| Material event | What changes immediately? | What must be recalculated? |
|---|---|---|
| Keyed loss of active capacity | Available effort envelope for the specified element | Recruitment, feasible contact force, braking and recovery. Velocity stays continuous absent impulse |
| Slack cable becomes taut | Active path law and possible catch impulse under the chosen model | Coupled tension, anchor reactions and remaining motion |
| Plastic stretch | Unloaded length, unloading branch and energy loss | Future tension and work, including on a replay from the same pose |
| Rupture or fracture | Load path or joint connection, collision exclusions and possibly the body graph | Remaining support, velocities and momentum of fragments, released or dissipated energy and task feasibility |
| Loss of observed load data | Confidence in load-dependent damage | Disable the unsupported prediction or use an explicitly named substitute. A missing measurement cannot certify safety |

A force threshold in newtons, a stress limit in pascals and an impact impulse in N s are distinct. An idealized rigid impact does not identify peak material stress. To estimate stress, specify load distribution, section geometry, material model and resolved time scale as in [chapter 16](16-condition.md). Keep irreversible changes **tentative** during iterative solves. Commit them only for accepted physical time. Ten iterations of one interval cannot cause ten intervals of fatigue.

## 27.5 A candidate forward step for an intact configuration

[Chapter 46](46-coupled-step.md) expands this into joint, fibre, tendon and reaction equations. [Chapter 47](47-arm-step.md) compares a discrete solution against a continuous-time reference for a loaded arm.

Use the convention $M\dot\nu+b=f+J^\mathsf T\lambda$ with gravity included in $b$. Here $f$ includes actual actuator, external and other passive generalized forces. If a constitutive law handles a load implicitly, remove that same term from the explicitly applied forces. Freeze geometry for a short interval without an internal impact and approximate smooth forces by a consistent representative value. The simplest semi-implicit velocity step is

$$
\nu^*=\nu_k+hM_k^{-1}(f_k-b_k),\qquad
\nu^+=\nu^*+M_k^{-1}J^\mathsf T p.
$$

Here $p$ is the integrated constraint impulse vector. A translational row carries N s and an angular row carries N m s. For contact with a moving boundary let $u=J\nu+u_0$ be the relative velocity, with $u_0$ representing known motion in the same sign convention. Then

$$
u^+=u^*+Wp,\qquad W=JM_k^{-1}J^\mathsf T.
$$

This follows by substitution. $W$ maps a vector of constraint impulses to the change of all associated relative velocities. Its off-diagonal entries explain why pushing the door can change foot slip within the same calculation. [Constrained dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-7-constrained-dynamics/) and [Stewart and Trinkle on impulse time stepping](https://www.cse.lehigh.edu/~trink/Papers/STicra00.pdf) motivate the formulation. The following discrete choices specify a candidate model, not a reproduction of that paper.

**Bilateral rows.** While a grip is locked, demand $u^+=u_{\rm target}$ in its constrained directions. For independent equalities this gives $Wp=u_{\rm target}-u^*$. For a scalar tangential grip row with a constant force limit $F_{\max}$, the equality solution must satisfy $|p|\le h F_{\max}$ if this impulse is to come from that bounded force alone. The bound follows by integrating the force. Passing it cannot certify the peak inside the interval. A failed test requires a new solve under the permitted slide, release or bounded-drive law. As $h$ tends to zero the impulse of any bounded force tends to zero too. Instantaneous capture needs an explicit impact law or a resolved finite-duration catch. A singular $W$ can indicate redundant constraints. Identical motion may then admit different individual reactions. Report that ambiguity before using one reaction to drive damage.

**Normal contact.** Let gap $\phi$ be positive in separation and relative normal velocity $u_n$ positive when opening. For an initially nonpenetrating, locally planar contact with approximately frozen geometry and zero restitution, the first-order end-gap condition can be written

$$
0\le p_n\ \perp\ u_n^++\frac{\phi_k}{h}\ge0.
$$

The symbol means both terms are nonnegative and their product is zero. This is an end-of-step approximation to $\phi_{k+1}\approx\phi_k+h u_n^+$. It can anticipate impact and alter the time at which motion slows. Use a time-of-impact split for a required sharp event. If already penetrating, select a declared stabilization or repair and measure its added motion. Do not use this end-gap rule and a separate full rebound on the same collision.

**Tangential contact.** A tentative stick needs zero relative tangential speed and $\|p_t\|\le\mu_s p_n$. In a simple sliding approximation with nonzero post-step slip, $p_t=-\mu_d p_n u_t^+/\|u_t^+\|$. Solve normal and tangential responses consistently. Independent scalar clamps can allow excess diagonal friction. A prescribed conveyor contributes its surface velocity. A grip can have adhesive or moment capacity only if explicitly modeled. [MIT on contact modes](https://underactuated.mit.edu/contact.html) · [Friction cones and solver choices](https://mujoco.readthedocs.io/en/3.3.6/computation/)

**Position and orientation.** Advance translation with the chosen velocity rule and joints in their coordinate charts. For body-to-world rotation $R$ and world angular velocity $\omega^+$ frozen over $h$, $R^+=\exp(h[\omega^+]_\times)R$. Body-frame angular velocity requires the increment on the right. Track any position projection separately from physical velocity. Record its effect on grip position, reconstructed velocity and energy. [Chapter 3](03-simulation.md) discusses the position error even without contact.

## 27.6 When stiffness requires a different step

Consider the bilateral test oscillator in [chapter 18](18-realtime.md) with $m=0.05$ kg and $k=20{,}000$ N/m. These are test inputs. For semi-implicit Euler without damping, the dimensionless product $h\sqrt{k/m}$ is 2.635 at 240 Hz, outside the bounded oscillatory range. Trying more iterations on a separate contact constraint cannot repair the underlying explicit spring update.

For a scalar spring with relative displacement $x$, velocity $v$, viscous coefficient $d$, constant other force $f$ and restoring force $-kx-dv$, backward Euler uses

$$
m(v^+-v)=h(f-kx^+-dv^+),\qquad x^+=x+h v^+.
$$

Substitution gives

$$
(m+hd+h^2k)v^+=mv+h(f-kx).
$$

This denominator has units of mass. The corresponding linear multi-coordinate expression, for a frozen linear spring map $x^+\approx x+hB\nu^+$, diagonal nonnegative stiffness $K$ and damping $D$, is

$$
H=M+hB^\mathsf T D B+h^2B^\mathsf T K B,\qquad
H\nu^+=M\nu+h(f_{\rm other}-b-B^\mathsf T Kx)+J^\mathsf T p .
$$

Here $B$ maps generalized speeds to extension rates and the anchors have no independently prescribed velocity. The formula follows by inserting $-B^\mathsf T(Kx^++DB\nu^+)$ into momentum balance. Use the response $JH^{-1}J^\mathsf T$ in the simultaneous contact calculation for this **finite interval**. A separate instantaneous impact at fixed pose uses inertial response $JM^{-1}J^\mathsf T$ for ordinary finite springs. Nonlinear routing, moving anchors, slackness and yielding need revised terms or iterations. [Baraff and Witkin](https://publications.ri.cmu.edu/large-steps-in-cloth-simulation) motivate implicit treatment of stiff systems. [Tan, Liu and Turk](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf) address stable tracking controllers with a distinct formulation.

**Stability has a price.** Set $f=d=0$. Substitute the update into $E=(mv^2+kx^2)/2$. The mixed terms cancel and

$$
\frac{E^+}{E}=\frac{1}{1+h^2 k/m}
$$

for nonzero initial energy. Backward Euler removes about 87.4% of the energy in one 240 Hz step for this oscillator. At 480 Hz it still removes about 63.5% per step. The physical undamped oscillator would conserve energy. A numerical method that prevents an explosion can erase the intended bounce or prevent a rupture. Compare phase, amplitude, peak tension and dissipated work over **the same physical duration** under step refinement. Consider a finer local solve with verified coupling or a different integrator before tuning material constants to compensate.

## 27.7 Why the hand and the prop should share a response owner

For a clean one-dimensional test use the masses from [chapter 18](18-realtime.md), a 2 kg palm proxy and a 6 kg prop. Give the palm 1 m/s toward the stationary prop. Ignore all other forces and assume one perfectly inelastic, frictionless normal collision. The bodies are free along that direction.

Let $j$ be the impulse on the prop. Then $v_A^+=1-j/2$, $v_B^+=j/6$. For equal outgoing speeds,

$$
j=\frac{1}{1/2+1/6}=1.5\ {\rm N\,s},\qquad v_A^+=v_B^+=0.25\ {\rm m/s}.
$$

Initial momentum is 2 kg m/s and final momentum is $8(0.25)=2$ kg m/s. Kinetic energy falls from 1 to 0.25 J. These follow from [impulse and restitution](03-simulation.md) and [the impulse–momentum theorem](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions).

| Boundary treatment | Outgoing velocities in m/s | Total momentum in kg m/s | Physical interpretation |
|---|---|---:|---|
| One coupled response | 0.25 and 0.25 | 2 | Correct for the declared isolated model |
| Only palm responds to an immovable prop | 0 and 0 | 0 | A fixed support must account for the missing impulse |
| Both sides treat the other's incoming motion as prescribed | 0 and 1 | 6 | Each solves a different collision. Combined momentum has increased by 4 kg m/s |
| Both sides receive the correct pair impulse twice | −0.50 and 0.50 | 2 | Momentum still balances. The final separation speed and 1 J of kinetic energy violate the declared inelastic law |

The last row is a useful negative test. A momentum check alone can miss a duplicated **internal** impulse. Verify relative motion, contact law, dissipated energy and the count of accepted events as well. If the palm is actually attached to a moving arm, its effective mass must come from the constrained body, as derived in [chapter 18](18-realtime.md). Assigning the hand segment's mass to the isolated test is a deliberate simplification.

## 27.8 A delayed spring can create mechanical work

A second failure appears without collision. Suppose the integration receives an old extension but current local velocity. Use a bilateral spring around its operating point. Prescribe a relative motion $x(t)=A\sin(\omega t)$ and a delayed response

$$
F(t)=-kx(t-\delta)-d\dot x(t).
$$

Here positive $F$ acts to increase $x$. With zero delay the spring returns the energy it stores over a complete cycle. For nonzero delay expand $\sin(\omega t-\omega\delta)$. The cycle average of $\sin(\omega t)\cos(\omega t)$ is zero and that of $\cos^2(\omega t)$ is one half. Thus the mean mechanical power supplied to the moving coordinate is

$$
\overline P=\left\langle F\dot x\right\rangle=
\frac{A^2\omega}{2}\left[k\sin(\omega\delta)-d\omega\right].
$$

Spring power is in watts because N/m times m² times s⁻¹ is N m/s. The delayed term can act like negative damping. At small delay $\sin(\omega\delta)\approx\omega\delta$ and the effective damping is approximately $d-k\delta$. This derivation is specific to the stated continuous pure-delay model. It illustrates the energy-accounting issue studied by [Sadjina et al. in coupled simulation](https://arxiv.org/abs/1602.06434).

Choose $A=0.010$ m, $\omega=2\pi(10)$ rad/s, $k=6000$ N/m and $d=30$ N s/m. The first zero of the mean power occurs at $\delta=\arcsin(d\omega/k)/\omega\approx5.09$ ms. The spring has no intentional energy supply. At 8.33 ms delay the two terms together deliver approximately 3.50 W into this imposed motion, about 0.350 J per cycle.

![Average mechanical power rises from minus 5.92 watts at zero delay to plus 3.50 watts at 8.33 milliseconds, crossing zero near 5.09 milliseconds for the stated harmonic test.](figures/delay.svg)

The labelled delays correspond to one interval at 240, 120 and 60 Hz. Actual transport, sample-and-hold, prediction, interpolation and synchronization can produce a different phase lag. This is a **forced-motion energy test**. Actual host delays and stability limits require measurement. It shows why correct units and equal-and-opposite forces alone do not establish correct work.

## 27.9 When two-way coupling is unavoidable

Prefer to move the entire coupled group to one solver. If this is impossible, define a shared physical time interval, common interface frame and contact policy before choosing how information crosses it.

| Arrangement | Physical consequence | Design decision |
|---|---|---|
| Prescribed boundary | One side can supply or remove momentum without moving in response | Appropriate for a stationary set, a recorded floor or an expressly authored platform. Account for its work |
| Explicit exchange once per interval | One or both sides act on predicted or old state | Limit to verified weak coupling. Measure sensitivity to delay, update order and step size |
| Iterated exchange | Restore both sides to the same interval start, improve interface estimates and repeat until compatible | Requires trial solves, synchronized rollback, common stopping tests and deferred side effects |
| Shared contact response | Evaluate how both systems respond to candidate impulses and solve interface constraints together | Requires consistent effective inverse masses, active internal constraints, contact modes and a way to apply the accepted impulse exactly once |
| One system advances the entire interacting group | Contact and support are evaluated by one dynamics owner | Preferred for strongly coupled hand–object–foot chains and multiplayer-critical interactions |

For an ideal sticking, massless interface at a common point, compare the delivered impulses $p_A+p_B$, relative point velocity $v_A-v_B$ and net interface work $\int(F_A\cdot v_A+F_B\cdot v_B)\,dt$. The first two should vanish in the ideal solution and the work contributions cancel. Include rotational moments and angular velocities for a torque-transmitting grip. During sliding, account for dissipated work. With an elastic connector include its stored energy change. During impact use the pre/post kinetic balance. Comparing endpoint force times endpoint speed can miss the impulse or its work.

The [FMI 3.0.2 co-simulation specification](https://fmi-standard.org/docs/3.0.2/) is a useful model for optional state restoration, early return and coordinated event handling. It gives no evidence that Blender, Godot or Unreal can roll back a particular live scene including gameplay side effects. If the adapter cannot trial and restore **all** affected state, an iterative two-way scheme is unavailable for that route. Use one owner or declare the boundary prescribed.

## 27.10 The event clock and a worked door transition

A nominal tick can contain smaller physical intervals. Use physical seconds, a rational source frame rate, explicit frame origin and a consistent event side. A recommended convention stores the continuous solution up to an event as the left state. Apply the event once and start the next interval from the right state. A result at that instant must say which side it represents.

At 60 fps, frame 84 from zero is exactly 1.4 s. It is also the boundary after 336 intervals at 240 Hz. The continuous state can agree just before and after the capacity step, while the allowed tension changes instantly.

| Time | What the planner or controller sees | What must be observed |
|---|---|---|
| Just before 1.4 s | One-hand Target 30 N. Tension capacity 200 N through 0.04 m against 0.20 m gives a 40 N bound | Palm contact, actual tension, door support and current force |
| At 1.4 s after the event | Tension capacity becomes 100 N. The same lever geometry gives a 20 N bound | One event, no unexplained velocity jump, updated feasible effort |
| Following physical intervals | Reallocate or accept shortage until the second hand is available. Recheck support | Actual force history, any slip and realized impulse compared with the requested impulse |
| Alternative branch with latch released at the event | Apply the new capacity and release the latch before the next finite interval | Under the isolated constant-force assumptions, initial acceleration $(0.8\cdot20-6)/6=1.667$ rad/s² |
| Original latched branch through 2 s | Second-hand force ramps up on frames 96–102. The total request ramps down on frames 108–120 | Compare against the [24 N s request and 21.5 N s ideal allocation](20-graphs.md) only under the corresponding assumptions |

Consider a separate capacity key at 1.402 s. It lies 2 ms into the 240 Hz interval starting at 1.400 s. With an ideal transition from 30 to 20 N, the correct scalar impulse over this interval is $30(0.002)+20(1/240-0.002)=0.10333$ N s. Applying the change at the beginning yields 0.08333 N s. Applying it at the end yields 0.125 N s. Split at the event or admit and measure the quantization. The receiving host may not support such a split.

**Coincident events need a decision.** In the example the strength key and latch change govern the subsequent interval. A collision occurring at the same time as a release can depend on whether the grip still transmits impulse. Prefer an explicitly authored causal order for independent story events. Solve mutually dependent simultaneous contacts together. Detect threshold events from the accepted loading path, locate them within the tested accuracy, and document whether the triggering impulse occurred before disconnection. Reject an ambiguous required ordering. Sorting contacts by identifier can improve repeatability without establishing physical causality.

## 27.11 Solver choices and the evidence each would need

These are starting references for the numerical distinctions. For the version-specific decision, compare [seven libraries](34-backends.md), [real-time host physics](35-runtime-choice.md) and [the proposed MuJoCo build](37-mujoco.md). In particular the later discrete integrator has capabilities and restrictions that differ from the 3.3.6 reference.

These are candidates for investigation. The reference equations above describe the expected behaviour of a particular profile. No library is presumed to implement that entire profile.

| Candidate | Documented capability | Appropriate investigation | What would disqualify this use? |
|---|---|---|---|
| MuJoCo as an articulated numerical backend or comparison model | [Generalized dynamics and soft constraints](https://mujoco.readthedocs.io/en/3.3.6/computation/), [muscle actuators](https://mujoco.readthedocs.io/en/3.3.6/modeling.html) and [spatial tendons](https://mujoco.readthedocs.io/en/3.3.6/XMLreference.html) | Compare muscle transmission, joint effort, contact sensitivity and reproducible offline stepping | Required topology edits, observability, time or contact behaviour cannot be achieved within the declared profile |
| Jolt as a rigid-body and collision backend | [Rigid-body, character and ragdoll functionality](https://github.com/jrouwe/JoltPhysics) and [documented architecture](https://github.com/jrouwe/JoltPhysics/blob/master/Docs/Architecture.md) | Assess free props, jointed bodies, dynamic interaction and the cost of providing custom actuation | Missing constraint information, incompatible response or insufficient accuracy under the target loads |
| A constrained dynamics formulation developed around the stated equations | The mathematical starting points are the [constrained equations](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-7-constrained-dynamics/) and [contact time-stepping literature](https://www.cse.lehigh.edu/~trink/Papers/STicra00.pdf) | A small, transparent reference for analytic cases and mechanics absent from available backends | Maintenance cost of collision, robustness, diagnostics and platform support exceeds measured benefit |
| A convex optimization component such as OSQP | [Convex quadratic programs](https://osqp.org/docs/) with [distinct termination statuses](https://osqp.org/docs/interfaces/status_values.html) | Bounded effort allocation for a specified contact mode with linear constraints | Nonconvex search, exact circular cones or material nonlinearities require a different problem class |
| Native host response | [Godot and Unreal integration paths](29-game-hosts.md) | Let gameplay own interacting bodies and receive permissible controls | Absent timing or reaction information precludes the requested physical explanation |

**Recommended comparison.** Establish the analytical checks independently. Evaluate an existing articulated backend first against the loaded reach, hold, two-hand loop and contact-sensitive door. Compare a rigid-body candidate on prop impact, fracture handoff and frame cost. Retain a simpler direct calculation for every case with a closed-form answer. Choose on measured error, observability, controllability, reproducibility, licensing review, platform fit and total cost. Distinguish a change of numerical method from a change of physical law. Matching positions in one shot is weak evidence of equivalent controllers.

## 27.12 What constitutes an accepted step?

Check the momentum balance of the actual discretization. For the frozen step above, define the generalized residual

$$
r_m=M_k(\nu^+-\nu_k)-h(f_k-b_k)-J^\mathsf T p .
$$

If forces were integrated implicitly, replace the explicit force impulse by the impulse actually used. Check translational and angular components in their respective units. Scale each row by a documented reference and absolute floor. Report normal gap, forbidden tensile pressure, slip law error, actuator cap excess, loop closure, unaccounted work and condition consistency separately. A small algebraic residual alone says little about the adequacy of the time step.

1. **Numerical convergence.** Did the chosen method meet its residual and iteration criteria? Separate infeasibility of the fixed optimization problem from a time or iteration limit.
2. **Model consistency.** Were loads counted once, state updates compatible, impulses and work explained, and events committed on the intended side?
3. **Temporal accuracy.** Does halving the physical step preserve the event sequence and reduce errors in the quantities the shot needs? Independently refine collision geometry and planner frequency.
4. **Goal achievement.** What did the hand, foot, prop and environment actually do relative to the request? A correct simulation can show the arm failing.
5. **Delivery fidelity.** Did the recipient reproduce that accepted physical result, or is it a different execution profile with a separate claim?

A live budget overrun may require fewer planning alternatives, a declared fallback or a recorded continuation. It cannot justify silently resetting history or exceeding a strength limit. [Validation and performance tests](31-validation.md) turn these distinctions into review decisions.
