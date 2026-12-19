# 37 · Can MuJoCo carry the first reference simulation?

[Master design](README.md) · [Build or adopt](33-solver-decision.md) · [Backend comparison](34-backends.md) · [Solver trials](36-solver-trials.md) · [Equations for a physical step](27-solver.md)

**Recommendation for the first experiment.** Put the native CPU build of **MuJoCo 4.2.0** first in the offline trial. Use it to evaluate an articulated model, compute required joint loads, apply bounded efforts, resolve contact and advance physical time. Keep the decision about *what the character tries*, the meaning of each condition key, the acceptance of a take and the mapping back to a skeleton in our product. Test those boundaries on a three-joint arm before introducing a free character.

The attraction is unusually specific. On the same model we can ask how much torque a chosen reach requires, constrain what its drives can deliver and observe where the hand actually ends up. We can then replace ideal drives with routed pulling elements. This exposes a bad inertia, an impossible timing choice, an actuator limit and a poor contact approximation in separate experiments. [MuJoCo's dynamics formulation](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) and [simulation manual](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) describe the underlying capabilities.

The hardest case is a character whose hand, feet, breakable tool and moving door all respond to each other during a live game. A successful offline arm solve would leave that decision open. **This chapter contains predictions and proposed tests. No engine run, benchmark, packaged build or production selection is implied.** Numerical examples below are derived from the guide's fictional mechanical models. They are independent checks, with no claim to measured human performance.

## 37.1 Which MuJoCo would we actually evaluate?

The earlier chapters cite [3.3.6 computation](https://mujoco.readthedocs.io/en/3.3.6/computation/) and [3.3.6 modeling](https://mujoco.readthedocs.io/en/3.3.6/modeling.html) for established concepts. Retain that version as a historical comparison. Use the [4.2.0 release](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) and [versioned change history](https://mujoco.readthedocs.io/en/4.2.0/changelog.html) to define the trial. Several changes can reverse an artistic or engineering decision even when the authored numbers are unchanged.

| Evidence | Why it affects this design |
|---|---|
| [3.13.0 introduced the discrete integrator](https://github.com/google-deepmind/mujoco/releases/tag/3.13.0) | Supported position stiffness and velocity damping can enter the same solve as contact. The acceleration signal changes meaning. A large servo gain that appeared unstable in a legacy profile deserves a new test. |
| [4.0.0 changes](https://github.com/google-deepmind/mujoco/releases/tag/4.0.0) | Stateful plasticity became available. Tendon routing around a chosen side of an obstacle changed. A prior arm rig can follow a different wrap, and ball or free joint orientation integration under RK4 also changed. |
| [4.1.0 cable changes](https://github.com/google-deepmind/mujoco/releases/tag/4.1.0) | A qualifying slack spatial cable loses its damping force. A taut one follows a bounded combined tension law. An old shot that depended on the drag of a loose cord can play differently. |
| [4.2.0 capstan and friction changes](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) | Bends can sustain unequal tensions. A new option addresses slip inside the primal solver. Test both independently from the frictionless route. |

**Two profiles on one build.** Start with the continuous-time force formulation, fast implicit-in-velocity integration, Newton constraint solver, elliptic cone, sleeping off, no extra slip correction, double precision and one serial CPU simulation. Use this for the smooth arm and continuous inverse-dynamics checks. Run a second profile using the discrete integrator and Newton on the same hardware for stiff drives, cables and contact. Keep actuator laws, gravity, geometry and contact parameters visible. For comparable scenes start at 240 physical intervals per second and repeat at 120, 480 and finer rates when needed. These are experimental settings. The fastest acceptable configuration is an outcome of [the trials](36-solver-trials.md).

Record the exact library and platform, model compiler settings, solver type, cone, numerical tolerances, iteration caps, warm starts, enabled features and accepted interval lengths. Compare a changed algorithm and a changed release in **separate** runs where both algorithms exist. A different outcome after changing the compiler, the cable law and the time integrator together has no single identifiable cause.

## 37.2 What enters the engine when an artist supplies a skeleton?

A joint in an animation file gives a moving frame. A dynamic body also needs mass, centre of mass, inertia, a connection to its parent and collision geometry. A skinned mesh can have several twist bones for one physical link. One visible bone can also conceal several separable mechanical parts. Define the mapping explicitly in the [physical rig](13-rig.md). Preserve the original bind transforms and deform the mesh in the recipient. Skinning weights tell us how to display the motion. Inferring mechanical mass or tendon leverage from those weights would require additional assumptions.

MuJoCo uses a tree of bodies with joint freedoms relative to parents. A hinge or slide adds one position and one velocity coordinate. A ball adds a unit quaternion and three angular velocity components. A free body adds translation and a quaternion, with six velocity components. A fixed base, a free root, a driven external support and an extra equality between two branches impose different mechanical conditions. The [4.2.0 model reference](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html) defines the body, joint, inertial, site and equality elements. The [computation chapter](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) gives their velocity and constraint representation.

| Authoring object | Proposed representation | First check |
|---|---|---|
| Elbow hinge | One angular freedom with a declared axis and rest reference | A positive rotation moves the hand in the intended world direction. The angle limit is tested under load. |
| Shoulder in a full character | Ball joint or a designed sequence of anatomical coordinates, plus any separate girdle motion | Test directional limits and twist over the entire reach. A single cone angle cannot express an arbitrary asymmetric range. |
| Palm marker | Rigidly offset measurement frame on the physical hand | Changing its visual size leaves inertia and leverage unchanged. Moving the physical attachment changes leverage. |
| Free prop | Finite-mass body with a free joint, colliders and a declared grip | The prop can slip, separate or fall after release. The prop mass is present exactly once. |
| Floor and moving platform | Static world geometry or a prescribed moving support with known motion, unless the support is also dynamic | Check relative velocity and the work supplied by a moving support. |
| Helper, twist or cloth bone | Reconstructed follower, independent dynamic link or output sampled from a separate material model | A follower adds no inertia. A dynamic child has a mass and a reaction path. |

Explicitly check handedness, units, offsets and the frame in which each angular rate is expressed. Recover velocity from rotations through a relative rotation or the documented [position differentiation operation](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html). Changing a quaternion's sign leaves its physical orientation unchanged. Elementwise differences can turn that sign choice into a fictitious high-speed event.

**Visual geometry and contact geometry.** Ordinary mesh collisions in MuJoCo use convex hulls. A mug handle can close up and a finger can hit empty space. Represent the opening with tested compound convex shapes or qualify a more specialized collision model separately. Establish the contact patch and mass properties independently. Changing collider detail should not silently move the centre of mass. The manual's general-purpose rigid collision pipelines use **CCD to mean convex collision detection**. The name supplies no guarantee about finding a swept impact between two samples. See the [collision section](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) and [mesh preparation](04-meshes.md).

## 37.3 Build one arm whose answer we already know

Use [chapter 14](14-arm.md). The shoulder is fixed at $(0,1.40)$ m in the forward–up plane. Three hinges about negative world Y turn positive from forward toward up. Lengths are 0.30, 0.25 and 0.10 m. The uniform links have masses of 2, 1 and 0.4 kg. A 1 kg point load acts at the hand marker. Gravity is 9.81 m/s² down. Disable all unmodeled springs, damping, friction, gravity compensation, extra rotor inertia and contacts in the first comparison. Keep joint limits inactive throughout the test path.

There is an implementation trap even in this elementary model. A mathematical line rod has zero inertia about its own length. A point mass has zero central inertia. We can preserve the three planar equations without introducing either as a singular free 3D body. For this fixture alone, combine the point payload and the hand rigidly. Their combined mass is 1.4 kg and their centre lies along the hand at

$$
r=\frac{0.4(0.05)+1(0.10)}{1.4}=0.08571429\ {\rm m}
$$

from the wrist. By the [parallel-axis theorem](https://openstax.org/books/university-physics-volume-1/pages/10-5-calculating-moments-of-inertia), the central inertia perpendicular to the motion is

$$
I_C=\frac{0.4(0.10)^2}{12}+0.4(0.05-r)^2+1(0.10-r)^2
=0.001047619\ {\rm kg\,m^2}.
$$

The wrist sees $I_C+1.4r^2=0.01133333$ kg m². Set the upper-arm and forearm transverse inertias to $mL^2/12$, respectively 0.015 and 0.00520833 kg m². For each link choose the other transverse moment equal to the specified one and a small positive axial moment below twice the transverse value. These principal moments satisfy the inertia triangle inequalities. Axial spin is absent in this planar fixture. The arbitrary axial moment must be replaced by a defensible 3D estimate before out-of-plane tests. A later release test requires a **separate** prop and a physical grip.

| Independent check from [the worked arm](14-arm.md) | Predicted result | Likely explanation if it fails |
|---|---|---|
| Angles $(-90^\circ,90^\circ,0)$ | Elbow at $(0,1.10)$, wrist at $(0.25,1.10)$ and hand at $(0.35,1.10)$ m | Local versus world angles, axis sign, unit conversion or marker offset |
| Static horizontal hand at B, $(0.55,1.40)$ m, positive elbow branch | Shoulder, elbow and wrist moments $(13.32525,4.80145,1.17720)$ N m and upward base support 43.164 N | Gravity, centre of mass, payload or unintended constraints |
| Remove the payload while preserving B | Required shoulder torque falls by $9.81(0.55)=5.3955$ N m | The weight was counted elsewhere, or inertia and mass were inferred from a collider |
| One-second quintic reach at 0.25 s with analytic velocities and accelerations | $(8.72648,6.67762,1.37970)$ N m | Rotating-frame derivatives, inertia axes, timing units or a comparison to the wrong acceleration |
| Same progress at 0.125 s in a half-second reach | $(15.24261,9.30206,1.98720)$ N m | Gravity was incorrectly scaled along with acceleration, or velocity-dependent terms were lost |

Run the static case in both directions. First recover torque by inverse dynamics. Then supply that torque through three ideal unity-transmission drives at rest. The residual acceleration should be near zero within the agreed tolerance. Remove the shoulder feedforward, keep the elbow and wrist fixed relative to their parents and let a 100 N m/rad shoulder spring with damping settle. The separate equilibrium calculation in §14.10 predicts about 7.40° of sag and a 70.84 mm drop. A hand that stays exactly at B deserves investigation for hidden kinematic support.

## 37.4 Where inverse dynamics ends and control begins

Use the continuous profile first. Write $\nu$ for generalized velocity, $a=\dot\nu$, $M$ for the inertia matrix, $b$ for velocity bias and gravity, $\tau_p$ for other passive forces and $J_c^\mathsf T f_c$ for the generalized constraint reaction. Let $w$ be a known external wrench, applied through $J_w$, and $\tau_e$ any other known generalized applied effort. The [MuJoCo equations and force decomposition](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) give

$$
M a+b=\tau_p+\tau_{\rm drive}+\tau_e+J_w^\mathsf T w+J_c^\mathsf T f_c .
$$

MuJoCo's inverse result for the specified state and acceleration corresponds to

$$
\tau_{\rm inv}=Ma+b-\tau_p-J_c^\mathsf T f_c
=\tau_{\rm drive}+\tau_e+J_w^\mathsf T w .
$$

The final equality assumes matching models and a converged forward calculation. Recover the requested drive effort by subtracting the known applied loads on the right. A dynamic payload incorporated in $M,b$ is already accounted for. A separately modeled contact is already in the reaction term. Adding either weight again gives a plausible-looking wrong torque. The [inverse dynamics section](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) specifies the output and the forward–inverse consistency diagnostic.

Consider B with one extra downward 10 N force, independent of the 1 kg payload. Its shoulder component is $-0.55(10)=-5.5$ N m. The required drive rises to $13.32525-(-5.5)=18.82525$ N m. Omitting the subtraction makes the answer look feasible under the nominal 14.5 N m shoulder ceiling. An actuator route that simply injects the inverse result as an unrestricted additional force could also hide an infeasible take.

**What makes an inverse contact answer possible?** The soft constraint law supplies a particular relation between state, acceleration and reaction. In an ideal rigid system two contacts may share the same load in many ways. The backend's chosen compliance, contact patch and regularization can pick one distribution. Even excellent forward–inverse agreement tests consistency within that model. To trust an individual finger force for breakage, change the patch resolution, stiffness and redundant contacts, then check whether that force and the failure decision remain stable. The [soft-contact discussion](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) explains the mathematical premise.

**What remains to solve?** A requested shoulder moment admits many combinations of agonist and antagonist tension. A free base may have no actuator capable of supplying a requested root wrench. A controller must find permissible commands, or demonstrate the shortage under the assumed contact mode, then run the resulting commands forward. Preserve the difference between required, commanded, limited and realized effort. In [the timing experiment](25-arm-workflow.md), two 40-frame reaches at 60 fps have peak elbow demands of 7.903 and 8.780 N m against an 8 N m limit. The timings and endpoint poses alone do not specify feasibility.

## 37.5 What a force limit means in a routed arm

The [actuation model](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) separates a command, optional internal activation, scalar force generation and a transmission. For a smooth frictionless path with length $\ell(q)$ and ordinary hinge coordinates define $g=\partial\ell/\partial q$. A positive tensile magnitude $T$ pulls toward shorter length. With unity gearing the corresponding signed scalar force is $-T$, hence

$$
\tau=-g^\mathsf T T,\qquad \tau^\mathsf T\dot q=-T\dot\ell .
$$

If the derivative at the shoulder is $-0.05$ m/rad, a 100 N tension gives $+5$ N m. At $+2$ rad/s the path shortens at 0.10 m/s and delivers 10 W. Test the sign with both torque and power. Compare the measured derivative to the change of length under small positive and negative angle offsets, away from path switches. For a prescribed moving anchor include its own work. See [moment-arm assumptions](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/).

Use a fixed linear transmission for the first constant moment arms. A fixed tendon can have a signed coordinate. A spatial tendon instead follows a physical route through attachments and wrapping surfaces. Move through the full reach and inspect length, derivative, branch changes and torque in both directions. A wrap discontinuity can resemble an impact. The [4.0 routing change](https://github.com/google-deepmind/mujoco/releases/tag/4.0.0) identifies a remaining winding transition that merits an explicit regression case. In [4.2's capstan model](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0), friction at a bend can give different tensions on its two sides. A single motor-end reading then cannot stand for every section's load. Track the chosen reference side, local tension, bend reaction and dissipated work before assigning a rupture threshold.

### Three ways to limit a drive

| Limit | What it controls | Failure exposed by the test |
|---|---|---|
| Command range | What the controller may request, such as a servo target or excitation | Limiting the range of a position target does not bound the force of a stiff servo at a large error |
| Individual actuator output | Signed scalar effort before its transmission | Two individually admissible actuators can exceed a shared joint or tendon limit |
| Combined actuator effort on a supported joint or tendon | Sum after the relevant transmission or aggregation | The pre-clamp readings of individual actuators can disagree with delivered net effort |

The [4.2 force-limit documentation](https://mujoco.readthedocs.io/en/4.2.0/modeling.html) explicitly distinguishes these observations. For a joint clamp read the delivered **joint actuator** signal as well as individual actuator forces. Internal passive torques, joint limit reactions, contact and applied assistance need their own channels. An actuator cap does not protect a joint from an external impact. If a shared clamp leaves the individual delivered contributions ambiguous, do not infer a unique muscle fatigue history from their pre-clamp readings.

For the shoulder in [chapter 25](25-arm-workflow.md), the net moment is $0.05(T_+-T_-)$, with both pulls initially between 10 and 300 N. The smallest positive-side tension that holds B is $10+13.32525/0.05=276.505$ N. At frame 72 reduce **only** the positive cable's available maximum to 270 N. Net authority is now $0.05(270-10)=13.0$ N m. Multiplying the old joint limit by 90% would give 13.05 N m, a different physical change. The remaining 0.32525 N m shortage cannot be eliminated by slowing the approach. Look for support, motion, or explicit assistance in the recorded result.

## 37.6 How close is the built-in muscle to our intended muscle?

The [4.2 muscle description](https://mujoco.readthedocs.io/en/4.2.0/modeling.html) uses a path representing the combined muscle and tendon length. The biological tendon portion in that actuator model has fixed length. The remaining length and velocity are normalized to evaluate active and passive force curves. In the manual's sign convention, with dimensionless length $L$, speed $V$ and activation $a_m$,

$$
f_{\rm muscle}=-F_0\left[a_m F_L(L)F_V(V)+F_P(L)\right].
$$

$F_0$ sets peak active isometric force. Supply it explicitly for the 200 N comparison. Automatic scaling can depend on the acceleration produced by a unit transmission force, and therefore on the model's inertia and geometry. Recompiling with a heavier prop could otherwise change a strength estimate while we are trying to measure the effect of the prop. Also fix the operating length range and test active and passive force independently at multiple postures.

There are three material differences from [our condition model](16-condition.md).

1. **Activation time.** The documented muscle uses an activation-dependent first-order response with different rising and falling time scales. Chapter 27's 40 ms constant-time example from rest gives 0.188 activation after 1/120 s and approximately 0.0973 mean activation over that interval. A native muscle is a separate model. Compare the full rise, release and short-pulse response under its own equation.
2. **Loss of active authority.** If passive tension must survive an active outage, a proposed law is $T=F_0[c\,a_m F_LF_V+F_P]$. At $F_0=200$ N, $a_m F_L F_V=0.8$, $F_P=0.1$ and $c=0.5$, the result is 100 N. Halving the whole force scale gives 90 N. Halving excitation also leaves the previous activation to decay. Each operation needs its own name in the editor.
3. **Series compliance.** An elastic tendon in series with a fibre needs a compatible length split and transmitted tension. Giving the same path a passive spring alongside the native muscle adds parallel force. To require the [series-equilibrium model](https://nmbl.stanford.edu/publications/pdf/Millard2013.pdf), qualify a separate actuator law and its state, convergence, load accounting and integration. A custom force path also needs independent evidence that its stiffness is included in any claimed implicit solve.

Use the native muscle as a comparison model when its assumptions fit. For a shot whose central event is a keyed active outage with preserved passive tension, own the exact law, the capacity envelope, fatigue and recovery. Record the realized loading history even if the motion barely changes.

## 37.7 A cable can change the result before anything breaks

[Chapter 41](41-springs.md) relates this damping law to elastic yield and the risk of rupture. [Chapter 42](42-continuity.md) distinguishes native keyframes from complete solver checkpoints and portable animated takes.

The [4.1 release](https://github.com/google-deepmind/mujoco/releases/tag/4.1.0) and [4.2 cable equations](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) describe a particular pull-only **spatial** tendon whose spring rest interval extends from zero to a positive length. Fixed tendons do not acquire this behavior. For positive stretch above the interval and positive elastic force $S$, let $D$ be the signed damping term, positive during lengthening. With the tension defined as a positive magnitude, the native law is

$$
T_{\rm native}=
\begin{cases}
S\left(1+\dfrac{D}{\sqrt{S^2+D^2}}\right),&D\le0,\\[5pt]
S\left(1+\dfrac{2D}{\sqrt{4S^2+D^2}}\right),&D>0 .
\end{cases}
$$

It is zero when slack or when the spring contribution is nonpositive. For this cable the damping cannot act alone. The total is bounded above by $3S$. Compare [§16.6](16-condition.md), which uses $\max(0,S+D)$ while taut. For a fresh 10 mm stretch, $k=20{,}000$ N/m and $c_d=100$ N s/m, $S=200$ N and $D=c_d\dot\ell$. The differences below follow by substitution, independent of any time integration.

| Speed (m/s) | Damping term (N) | Chapter 16 tension (N) | Native cable tension (N) |
|---:|---:|---:|---:|
| +1.2 | 120 | 320 | 314.94 |
| 0 | 0 | 200 | 200 |
| −1.2 | −120 | 80 | 97.10 |
| −2.5 | −250 | 0 | 43.83 |

Give a fictional latch an instantaneous threshold of 318 N on **total** tension. It opens in one model and stays shut in the other at the first sample. A 300 N threshold on the elastic branch stays untriggered in both. Refining the timestep cannot make two different constitutive laws identical at a given state. Choose the model explicitly and retain the observation point in the asset.

### Yield, hardening and loss of connectivity

The [4.2 joint and tendon reference](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html) documents ideal elastoplasticity. For a linear pull-only tendon an elastic displacement threshold can permanently move the upper rest length while the lower endpoint remains zero. This is useful for a particular material. The [worked comparison in chapter 33](33-solver-decision.md) shows why chapter 16's hardening strap needs a different law. Following a slow 30 mm maximum and return to 10 mm, the ideal plastic example has zero tension, the hardening model has 50 N, and the fresh elastic element would have 200 N. Save the shifted rest length or hardening state when rewinding.

For the [chapter 16 rupture](16-condition.md), a prescribed extension from 42 to 48 mm over 1/120 s crosses the original 45 mm rupture point halfway through. Tension rises from 570 to 600 N before the break. The integrated tension is $(570+600)/(2\cdot240)=2.4375$ N s for constant direction. Assigning the post-break zero to the entire interval loses this impulse. For freely moving endpoints estimate the crossing in physical time, resolve to that time, remove the path once and advance the remainder under the new dynamics. Treat damage exposure during trial evaluations as provisional. State the fate of the 9 J recoverable elastic energy in this example.

| Intended event | Proposed treatment | Evidence needed |
|---|---|---|
| Motor outage with intact strap | Remove the chosen active authority and leave the passive route present | A stretch still resists after the outage. Existing activation follows the chosen release law. |
| Ruptured strap | Remove active and passive transmission across the broken section, including any length limit that would still bind it | The broken route supplies no residual force. No state is shared with an intact copy in another take. |
| Release of a grip or predesigned seam | Use independently movable pieces and a predeclared switchable connection when its compliance is acceptable | Check joint drift before release, collision permissions after release and any stored energy at the switch. |
| Split through a rigid tree link | Replace the physical graph at a committed event, or use a prepared fragmented variant | Verify mass, inertia, collision shapes, constraints, velocities, identifiers and display geometry on both sides of the event. |

An equality can be activated or deactivated per simulation. A tree joint is part of the coordinates themselves. Removing a constraint on that joint cannot give a previously attached fragment six independent freedoms. MuJoCo documents [in-place recompilation](https://mujoco.readthedocs.io/en/stable/programming/modeledit.html) with state preservation. That capability still leaves a physical transfer problem. If a rigid piece separates without additional impulse, fragment $i$ should inherit centre velocity $v_i=v_C+\omega\times(r_i-r_C)$ and angular velocity $\omega$. Check that fragment masses, first moments and inertias reproduce the parent, then check total linear and angular momentum about a common point. A prescribed recoil needs an identified energy source. An emerging crack or newly cut render surface also needs the geometry and material work discussed in [chapter 16](16-condition.md).

For offline editing, stage the replacement separately and retain a restorable pre-event state. For live use, prefer prepared alternatives until rebuild latency, contact continuity and memory have passed worst-case tests. Treat an unexpected pause at the instant of breakage as a failed live test even if the next static pose is correct.

## 37.8 What the contact solve will actually tell the animator

### Detection, activation and force are distinct observations

Let $\delta$ be signed surface distance, positive in separation. For effective **pair** parameters $m$ and $g$ representing margin and gap, the [3.3.6 contact convention](https://mujoco.readthedocs.io/en/3.3.6/computation/) detects within $m$ and permits force within $m-g$. The [4.2 convention](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) detects within $m+g$ and permits force within $m$. The [changelog](https://mujoco.readthedocs.io/en/4.2.0/changelog.html) records the redesign. Ignore exact boundary ties for this example.

Suppose an old shot uses effective $m=3$ mm and $g=2$ mm. At 2 mm separation the original contact can be recorded without force. Carrying the same values into the new profile makes it eligible for force. To preserve the old 3 mm and 1 mm thresholds, use new effective $m=1$ mm and $g=2$ mm. Check how individual collider properties and explicit pair overrides produce those values. Record geometric touch, first active row and first materially significant force separately.

### Soft constraints leave a measurable displacement

For intuition take a single active scalar row in the continuous model. Let $r$ be its residual, $v$ the row speed, $a_0$ its acceleration without this constraint, $d$ an approximately constant impedance and $k,b$ the effective reference acceleration coefficients. The [solver parameter formulation](https://mujoco.readthedocs.io/en/4.2.0/modeling.html) gives the approximation

$$
a_c\approx(1-d)a_0-d(bv+kr).
$$

At a supported steady state with $a_c=v=0$, this gives $r\approx(1-d)a_0/(dk)$. For a downward free acceleration of $-9.81$ m/s², $d=0.9$ and effective $k=1{,}000$ s$^{-2}$, the residual is about $-1.09$ mm relative to the active reference. This is an illustrative acceleration coefficient, distinct from a physical spring stiffness in N/m. Multiple interacting contacts, variable impedance and discrete integration change the estimate. A high iteration count can converge accurately to a visibly compliant solution.

For a latched door compare the effect of a compliant weld, unilateral palm contact and a genuinely force-limited grip. A weld can carry tension, tangential load and moment beyond a hand's ability. A unilateral frictionless touch can only push. An authored grip limited to 30 N over 1/240 s can contribute at most $30/240=0.125$ N s along that direction through the bounded drive. A larger captured impulse requires a separate physical explanation. Checking the limit **after** allowing an unlimited weld to move the door cannot repair the accepted trajectory. Use a bounded mechanism or reject and resolve under the allowed release or slip mode.

### Reconstruct the load at the chosen feature

MuJoCo's contact dimensions can cover a frictionless normal alone, two additional tangential directions, torsional friction and finally two rolling directions. The normal is the **first** contact axis. Torsional and rolling coefficients have length units in this model. A pyramidal cone can have more solver rows than physical directions. Use the documented [contact wrench extraction](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html) and [contact frame conventions](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html). Confirm the force side with an isolated supported mass.

Let $R_i$ map contact-frame components into world coordinates, let $\sigma_i$ select the sign for force on the measured body, and let $x_i$ be the contact location. A patch's force and moment about a palm marker at $O$ are

$$
F=\sum_i\sigma_iR_i f_i,\qquad
M_O=\sum_i\left[\sigma_iR_i m_i+(x_i-O)\times(\sigma_iR_i f_i)\right].
$$

Transform each force **before** summing it. Sum a named body pair's physical contributions once. Integrate on the accepted physical intervals, retaining each duration and the force sampling convention. A row index can change as a patch splits. Associate the history with bodies, features and time. If only an aggregate impulse is reliable, plot that impulse and its interval. Its quotient by duration is an average force. It cannot certify a peak stress.

**An independent test.** In [§27.7](27-solver.md), a 2 kg palm traveling at 1 m/s strikes a stationary 6 kg prop. Ideal inelastic capture transfers 1.5 N s, leaves both at 0.25 m/s and dissipates 0.75 J. A soft contact can take finite time, store energy and rebound. Compare the full contact episode, separating speed, penetration, momentum and energy. If the production interaction requires exact instantaneous capture, an observed finite compression cycle may disqualify that profile even with excellent momentum balance.

## 37.9 Why the new discrete option matters

The [4.2 integrator discussion](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) distinguishes several calculations. Euler includes a special implicit treatment for joint damping. The implicit methods use velocity derivatives with a sparsity restriction that can omit couplings across branches. The fast variant also omits certain velocity-bias derivatives. None of those choices alone guarantees implicit treatment of a position spring. This matters for a stiff servo or a cable crossing two limbs.

The [discrete method introduced in 3.13](https://github.com/google-deepmind/mujoco/releases/tag/3.13.0) combines supported implicit terms and the constraint calculation. Using positive damping and stiffness contributions, its effective inertia has the form

$$
\widehat M=M+hD+h^2K.
$$

The matrices here already act in generalized coordinates. A linear route with rate map $B$ and scalar stiffness $k$ contributes $B^\mathsf T k B$ to $K$ under the frozen-route assumptions of [§27.6](27-solver.md). The change affects the mechanical response seen by a contact on the other side of the spring. The backend restricts implicit terms to suitable derivatives, including stabilizing actuator gains. A manually applied world force that happens to be computed from an artist's spring formula may arrive as a force value alone. Establish whether its derivatives participate before using the native stability argument.

**A visible cost of stability.** Take the isolated 0.05 kg, 20,000 N/m undamped oscillator from chapter 27. At 240 Hz, $h\sqrt{k/m}=2.635$, beyond the simple semi-implicit stability range. For the scalar backward-Euler model, the surviving one-step energy fraction is $1/(1+h^2 k/m)\approx0.126$. This is an analytic prediction for that model. A stable simulation that eliminates most of the oscillation can erase the intended bounce or prevent a threshold crossing. Measure phase, peak tension, dissipated work and event order at common physical times, including the custom force version.

### Restrictions to test on 4.2.0

The [versioned computation manual](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) describes the discrete method as developing. The following are material to the trial.

| Setting or observation | Consequence |
|---|---|
| Newton or conjugate gradient, abbreviated CG | Candidate solvers for the coupled tendon and actuator terms. Compare convergence on the same stiff two-branch route. |
| Projected Gauss–Seidel, abbreviated PGS | Tendon and actuator contributions to the implicit metric are excluded. Those forces integrate explicitly. A switch made for speed can change stability. |
| Conventional NoSlip post-processing | The subsequent friction solve approximates the response without the full tendon and actuator coupling. Test sliding, creep and force under a sustained grip. |
| Flex elasticity with PGS or conventional NoSlip post-processing | Documented unsupported combinations under the discrete option. Flex edge stiffness or damping also needs a different representation. |
| Sleeping with island grouping disabled | Unsupported under this integrator. Start with sleeping disabled, then test waking all coupled branches. |
| Fast spinning mechanisms | Coriolis and centripetal derivatives are excluded from the positive-definite metric. Standalone free bodies receive special treatment. Compare an articulated spinner separately. |
| Reference safety enabled | A contact or limit row whose time constant times damping ratio is below $h$ can be replaced by a resolvable zero-restitution row. Equality rows follow a different rule. Record effective behavior when retiming or splitting a step. |
| Reported acceleration | It is $(\nu^+-\nu)/h$, dependent on $h$. Inverse dynamics inverts that map. With constrained Newton or CG some intermediate unconstrained quantities can be skipped and zeroed. A zero in an unused field is not a physical measurement. |

The [4.2.0 primal NoSlip option](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) runs inside Newton or CG and can use the full metric including coupled tendon, actuator and flex terms. It is off by default. The release notes identify trade-offs for small torsional and rolling coefficients and soft friction loss. Test the default, the ordinary post-pass where supported, and the primal option on a loaded grasp, a planted foot and a wound cable. Inspect creep, moments and cost separately.

**Comparison rule.** Use the continuous profile and analytic $q,\nu,\dot\nu$ for the arm table. For a discrete one-step comparison use the exact initial state and the intended next velocity, express both consistently, and compare the required step with the observed step. Verify the pose update independently. A continuous trajectory sampled twice need not satisfy the integrator's position update even if its two velocities are exact. During a split event the interval length enters both the acceleration and the effective inertia. Preserve each actual duration.

## 37.10 Timing, measurement and replay

The [simulation manual](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) describes a crucial distinction for an animation graph. A completed step advances the state. Derived fields can still describe the evaluation **before** the last advance. If the graph draws the new hand pose against the previous contact geometry, the hand may seem to touch late. Preserve both the interval measurement and a refreshed endpoint observation. Re-evaluating forces at the new pose does not recover the force that advanced the preceding interval.

Use a physical clock independent of host redraw. Define which inputs are held over the interval, which depend on the instantaneous simulated state and which trigger exactly once. Runge–Kutta can evaluate feedback several times per step. The documented split-step route falls back to Euler for RK4. Verify the selected whole-step and control evaluation path for each build. A feedback evaluation, an offline trial and an editor refresh must never each consume the same injury, increment a fatigue clock or emit a game event.

**A deliberately awkward key.** In [the separate door fixture](27-solver.md), frame 84 at 60 fps is 1.4 s, exactly 336 intervals at 240 Hz from zero. A 200 N drive with a 0.04 m arm against a 0.20 m lever can ideally sustain 40 N. Halving its capacity leaves a 20 N bound. The 30 N request was admissible before the event. Move this event to 1.402 s. For an ideal instantaneous change from 30 to 20 N, the interval beginning at 1.400 s should contain

$$
30(0.002)+20(1/240-0.002)=0.103333\ {\rm N\,s}.
$$

Rounding to either edge gives 0.083333 or 0.125 N s. Repeat with the actual drive and contact model. Compare the ideal input history, the admitted commands and the measured force integral individually. A soft contact or delayed muscle can legitimately change the last one. A late key changes the first two. At an approach speed of 4 m/s even a 0.5 ms timing error uses 2 mm of positional allowance. [Chapter 31](31-validation.md) explains this budget.

### What must survive a rewind?

| Layer | Preserve or reconstruct under a tested contract |
|---|---|
| Model identity | Library version and build, compiler options, units, geometry, inertias, routing, controller and material versions, edited parameters and topology revision |
| Engine integration state | Time, positions, velocities, activation, plastic and other enabled history, external loads, controls, prescribed poses, equality activity, user and plugin state, warm-start data |
| Additional engine bookkeeping | Qualify sleeping, collision history and special material modes separately. The [4.2 batching documentation](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) requires persistent per-simulation data for sleeping and incremental potential contact because state vectors alone omit bookkeeping. |
| Product state | Planned contact sequence, control integrals, actuator reserves, fatigue, hardening, failure history, decision branches, seeded choices, input cursor and pending events |
| Timeline and outputs | Accepted interval boundaries, event order and side, host input revision, observation stage and the last committed output identifier |

Use a frozen model and independent mutable simulation data for independent trials. Avoid changing a shared model's actuator parameters or timestep while another take is using it. The [runtime editing guidance](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) identifies changes that require additional recomputation or recompilation. A new mass can invalidate a damping ratio or inertia-derived parameter. Compare the rebuilt and edited versions under the same loads.

Rewind from a state just before slip, from the 30 mm plastically stretched strap and from a state immediately after rupture. First compare uninterrupted and restored runs on the same build, then test multiple workers and other machines separately. Compare the first differing contact, command, force and event, including outputs that must fire exactly once. Sharing workers across trials can expose stale derived fields or plugin memory. The [4.2 simulation notes](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) discuss both issues. A distributable clip can reproduce approved poses without providing this continuation state.

## 37.11 Deployment decisions for the three workflows

The [upstream repository](https://github.com/google-deepmind/mujoco/) documents the native library, prebuilt desktop targets and Apache 2.0 project license. Check the exact [4.2.0 release artifacts](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0), third-party dependencies, notices, host distribution terms and supported CPU architectures for each package. A native library on the development workstation gives no evidence about console, mobile, browser or exported game compatibility. Keep target coverage explicit.

### Standalone authoring

Use the native CPU solver in a controlled authoring process first. Load the same arm twice, once as a bare skeleton with physical metadata and once with a skinned model. Require the same hand markers, mass properties, actuator curves and event times. Add an intentional collider revision and verify that only the declared contact behavior changes. Export the approved root, joint and prop motion through [the clip contract](32-baked-animation.md). Open it in a clean recipient with the solver absent. Compare world-space grip position, orientation, release time and root motion after resampling and compression. Keep the editable physics project, restart data and diagnostic curves separately. See [standalone workflow](30-standalone.md).

### Blender authoring and bake

Use the same offline calculation through the [Blender 4.5 LTS adapter](28-blender-host.md). For the first trial an external worker isolates the native solver version and keeps long calculations away from the interactive host. Measure transfer, startup and cancellation cost before considering an embedded build. Snapshot authored inputs and the evaluated rig mapping, identify one owner per driven transform, then apply the result to a separate Action. Reject a result returned after its inputs changed. Scrub backward across the frame-72 outage, edit it, rebake and compare the **evaluated** hand against standalone. Repeat after closing and reopening the file. An elbow that changes only in Blender suggests rest-space conversion, an active constraint, interpolation or a second animation layer. Optional live preview needs its own latency and invalidation trial.

### Live Godot and Unreal

For [Godot 4.6 and Unreal 5.6](29-game-hosts.md), first decide whether the [shared MuJoCo simulation](39-mujoco-everywhere.md) can own the encounter. If gameplay objects must stay under native control, test the native game simulation for the complete open interaction. Use MuJoCo offline to compare load, motion and failure signatures under matched input histories. The game must react to an **unannounced** mass change, door release or disturbance. A planned clip alone cannot pass. Contact laws can differ between backends, so compare common physical observations with agreed tolerances and clearly identify unavailable measurements.

Prefer testing embedded MuJoCo for a **contained** interaction if it can own all strongly reacting bodies and contacts for that interval. For instance, include the figure, grip, tool, door and coupled support in one world. A host proxy may be needed for queries or display. Disable a duplicate impulse response on those same pairs. If a native dynamic vehicle hits the figure, the boundary has changed. Move ownership under a tested handoff, solve the coupling consistently or declare the interaction unsupported. [Chapter 35](35-runtime-choice.md) develops the alternatives.

For each exported game measure the full latency from host input to accepted command, physical reaction and displayed pose. Include pose conversion, world queries, planning, collision, state exchange, failure processing and render scheduling. Under [chapter 31's example budget](31-validation.md) the residual dynamics allowance is about 0.767 ms per substep **for the whole scene**. This is a hypothetical allocation. Neither an average offline throughput number nor a single-character demonstration answers whether the packaged game can sustain the workload.

## 37.12 What would change the decision?

| Observation under controlled comparison | Decision |
|---|---|
| The arm misses the no-contact inverse values even under the continuous model | Resolve coordinate, inertia, passive-force and observation errors before judging the backend. Retain the independent calculation as the reference. |
| Smooth articulated motion passes but a product cable changes latch timing or plastic unloading | Retain the multibody engine if an isolated material implementation can meet the declared law, stability and timing tests. Otherwise reconsider the affected solver component. |
| Contact creep, penetration, rebound or grip impulse remain outside tolerance after convergence and refinement | Reject the contact profile for that action. Compare another response model on the same geometry and loads before committing to custom contact mechanics. |
| A necessary damage signal changes sign or threshold with contact tessellation or cannot be observed | Restrict the strength of the claim. Require a better measurement or material model before predictive failure is offered. |
| Offline authoring passes, while a live host loses event timing or cannot maintain one response owner | Keep the offline backend. Qualify the host-native or alternative runtime independently. |
| Most required actions need unsupported topology changes, inaccessible implicit couplings or a permanent invasive engine fork | Reopen [the backend comparison](34-backends.md) with the measured failure cases and cost of maintaining those changes. |

**Proposed decision boundary.** An adopted engine earns its place by reproducing the observables that decide this performance. The first useful result is an arm that can explain its own failure under a real effort limit. The next is a loaded contact whose event time, impulse and recovery survive a rewind. Only then is a larger experiment on whole-body contact, breakage or live deployment informative.

[Consistency across hosts](38-consistency.md) · [Single-backend integration](39-mujoco-everywhere.md) · [Baked delivery proposal](40-baked-scope.md)

[Return to the decision](33-solver-decision.md) · [Compare alternatives](34-backends.md) · [Run the proposed trials](36-solver-trials.md) · [Master design](README.md)
