# 59 · Jumping, steering the body in flight and controlling the 3D figure

[Master design](README.md) · [3D anatomy and muscle placement](57-quadruped-3d.md) · [Contact and turning](58-quadruped-balance.md) · [Activation and timing](48-muscle-planner.md) · [Physical conditions](16-condition.md)

**Plan a jump backwards from what must be true at touchdown.** Where must the mass centre arrive? Which body orientation and limb configuration make those contacts reachable? How much downward and angular momentum can those contacts arrest? The answers constrain the takeoff before the animal leaves the floor.

The 40 kg figure, masses and reference axes come from chapter 57. Numerical examples here are separate tests of impulse, inertia and available motion. They do not imply a verified simultaneous solution of the entire 41-coordinate figure.

## 59.1 Choose a reachable landing, then calculate takeoff

Let $C_0$ and $C_1$ be the centre of mass at release and first landing, $T$ the flight duration and $g_{\rm vec}=(0,0,-g)$. Under gravity alone,

$$
C(t)=C_0+v_0t+\tfrac12g_{\rm vec}t^2,\qquad
v_0=\frac{C_1-C_0}{T}-\tfrac12g_{\rm vec}T .
$$

The touchdown position of a paw is $p_{\rm paw}=C+r_{\rm paw}(q)$, where the mass-centred relative offset changes as the joints move. Landing on a ledge 10 cm higher does not automatically mean the mass centre ends 10 cm higher. Include the desired contact posture in the condition.

For the original 0.18 m rise above takeoff and equal centre heights at release and first contact,

$$
v_{0z}=\sqrt{2gh}=1.87926\ \mathrm{m/s},\qquad
T=2v_{0z}/g=0.38313\ \mathrm s .
$$

The upward momentum needed from a stationary crouch is 75.17 N s. During a 0.16 s propulsion interval the floor must deliver about $75.17+40(9.81)(0.16)=137.95$ N s upward. The mass-centre energy increase from release to apex is 70.63 J. Muscles and tendons must also account for the work of raising the body before takeoff, internal movement, rotation and losses.

**What changes from chapter 55?** Reuse the vertical impulse and relative rise if the brief is unchanged. Do not copy its torso positions as 3D mass-centre positions. In the new skeleton the two differ, and the offset varies with posture. The 18 cm jump and 0.383 s flight are dependent targets at equal heights. If the animator fixes incompatible values, flag the inconsistency or allow a changed landing configuration, gravity or explicit external action.

### Jumping along a curved path

Suppose the animal was moving at 2 m/s around a 2 m left turn. Its reference tangent rotates at 1 rad/s. In 0.38313 s the circular reference advances horizontally by

$$
(\Delta x,\Delta y)=(2\sin T,\ 2(1-\cos T))
=(0.74765,0.14500)\ \mathrm m
$$

with time expressed in seconds and the implicit rate 1 rad/s. A purely tangential takeoff at 2 m/s lands at $(0.76626,0)$ m instead. The sideways error is 14.5 cm. To hit the desired endpoint, take off with $(1.95143,0.37847)$ m/s horizontal velocity. The mass centre follows the chord. Reorient the body independently and steer again after landing.

This is why a designer should show a separate flight path for the mass centre even when a hand-drawn root curve is displayed. A wind force, jet or contact can change this calculation only when it is present in the external force model.

![Top view of the ballistic path and a separate zero-angular-momentum tail sweep.](figures/quad3-air.svg)

## 59.2 Where the rotation comes from

The angular impulse about the mass centre is

$$
H_C(t_1)-H_C(t_0)=\int_{t_0}^{t_1}
\left[\sum_i(p_i-C)\times F_i+\sum_i\tau_i+M_{\rm ext,C}\right]dt .
$$

During flight under uniform gravity alone, $H_C$ stays constant in inertial axes. A compact body with less moment of inertia may rotate faster at the same momentum. Legs, spine, neck and tail can move oppositely to the torso. Neither an internal spring nor a stronger neck can supply net external angular momentum.

For a 3D articulated animal split angular momentum into body rotation and relative shape motion. With $s$ the shape coordinates, $U$ the base-to-world rotation and all inertia quantities below expressed in the body frame,

$$
U^TH_C^W=I_{\rm lock}(s)\,\omega_B+A_s(s)\dot s,\qquad
\omega_B=I_{\rm lock}^{-1}\left[U^TH_C^W-A_s\dot s\right].
$$

$I_{\rm lock}$ is the whole-body inertia about its mass centre with joints frozen at the current pose. $A_s$ describes the momentum carried by shape rates after eliminating overall translation. Integrate $\dot U=U[\omega_B]_\times$. Freezing the trunk orientation while independently keyframing all airborne bones can violate this equation. This decomposition follows the [centroidal momentum formulation](https://www.mit.edu/~pwensing/Papers/WensingOrin16-IJHR.pdf#page=5).

A planar one-joint example below is intentionally limited. In 3D, coordinated cycles of noncommuting shape changes can produce reorientation even at zero total angular momentum. The available effect depends on geometry, time and internal limits. See [internal shape changes and the falling cat](https://peopleweb.prd.web.aws.ucsc.edu/~rmont/papers/Montgomery1993.pdf#page=1) and [Jusufi et al. on appendage inertia](https://pubmed.ncbi.nlm.nih.gov/21098954/).

## 59.3 Quantify the tail's two different jobs

### Moving the centre of mass while supported

With all other parts fixed in the world, a given tail-centre displacement changes the total centre by

$$
\Delta C=\frac{m_t}{m}\Delta c_t.
$$

For our 1.2 kg tail moving 0.20 m sideways, the whole-body shift would be only 6 mm. A 0.32 kg tail would give 1.6 mm. The 3.6 kg head and neck together translating their combined centre sideways by 0.10 m would give 9 mm. Check reach before assuming such shifts are available. Compare those numbers with the 82.9 mm pressure offset in the turn. A character cannot generally replace a misplaced support with a modest tail swing. In free flight the rest of the animal must countertranslate so that $C$ follows its ballistic path.

### Counterrotating the trunk in flight

Lock all three tail segments into one straight appendage for a planar yaw experiment. Use the masses of chapter 57 represented by points at their listed centres. Omit the intrinsic inertia of each individual segment in this example. Retain the spread of segment centres. With neutral yaw the whole-system inertia estimate is

$$
I_z=\sum_j m_j[(x_j-C_x)^2+(y_j-C_y)^2]=4.22488\ \mathrm{kg\,m^2}.
$$

Separate the body excluding the tail and the tail itself. Let $b$ be the distance from the remaining body's centre to the tail pivot, $a$ the pivot-to-tail-centre distance, $\theta$ the body's yaw and $\phi$ the tail's yaw relative to the body. At $\phi=0$ both offsets extend rearwards in series.

| Quantity | Value derived from chapter 57 |
|---|---:|
| Remaining body mass $m_b$ and tail mass $m_t$ | 38.8 and 1.2 kg |
| Remaining body's centre $x_b$ | +0.054433 m |
| $b=x_b+0.40$ and $a$ | 0.454433 and 0.220000 m |
| Reduced mass $\mu_r=m_bm_t/(m_b+m_t)$ | 1.164 kg |
| Central yaw inertia of remaining body $I_b$ | 3.67821 kg m² |
| Central yaw inertia of the tail cluster $I_t$ | 0.017209 kg m² |

The separation vector of the two mass centres is the sum of two rotating offsets of lengths $b,a$. Their squared separation is $b^2+a^2+2ab\cos\phi$. The yaw momentum includes the two central spins and the relative orbital term $\mu_r(r\times\dot r)_z$. Expanding gives

$$
H_z=[I_b+I_t+\mu_r(b^2+a^2+2ab\cos\phi)]\dot\theta
+[I_t+\mu_r(a^2+ab\cos\phi)]\dot\phi .
$$

At zero total yaw momentum and a fully stopped start, the orientation change is

$$
\Delta\theta=-\int_0^{\phi_f}
\frac{I_t+\mu_r(a^2+ab\cos\phi)}
{I_b+I_t+\mu_r(b^2+a^2+2ab\cos\phi)}\,d\phi .
$$

| Relative tail sweep | Calculated body yaw, opposite sign |
|---|---:|
| 30° | −1.31° |
| 60° | −2.43° |
| 90° | −3.20° |

The integral used 2,000 midpoint subdivisions per sweep with radians inside the trigonometric functions. It presumes sufficient joint range, torque and flight time. A 60° sweep in this 0.383 s flight needs at least 2.73 rad/s average relative speed. The smooth endpoint curve $f$ in [chapter 55](55-quadruped-movements.md) has peak slope 2.1875, giving about 5.98 rad/s peak. Returning the tail by the reverse motion in this single-coordinate zero-momentum example cancels the yaw change. Holding the tuck until contact and resetting under ground support is a different strategy.

[Canine treadmill recordings](https://pubmed.ncbi.nlm.nih.gov/8411184/) show active tail recruitment. [Appendage righting experiments](https://pubmed.ncbi.nlm.nih.gov/21098954/) show how differently proportioned animals and robots can exchange substantial angular momentum. Neither establishes that a particular dog-like tail can achieve a requested turn. The table is derived for our stated mass proxy.

## 59.4 A 30-degree airborne turn supplied at takeoff

A larger yaw request suggests planning angular impulse at the ground. Use a separate ideal test with the neutral point-cluster $I_z=4.22488$ kg m² held constant and no internal relative momentum during flight. To rotate 30° **between release and touchdown** requires

$$
\omega_z=\frac{\pi/6}{0.38313}=1.36663\ \mathrm{rad/s},\qquad
H_z=I_z\omega_z=5.77386\ \mathrm{N\,m\,s}.
$$

This requires a mean yaw torque of about 36.09 N m over a 0.16 s push from zero angular momentum. A possible aggregate force construction keeps the pressure centre under the mass centre. Take the original contact coordinates relative to the horizontal mass centre, $\rho_i=(x_i-0.0342,y_i,0)$. Let the two front shares each be $0.54275/2$, and the rear shares $0.45725/2$. Thus $\sum_i n_i\rho_i=0$. Keep those world offsets fixed through propulsion for this external wrench test.

Use the total upward force from the original push, with $r=t/D,\ D=0.16$ s and $A=1+2v_{0z}/(gD)=3.39457$,

$$
N(r)=mg[1-3r^2+2r^3+A\sin^2(\pi r)],\qquad
F_{zi}=n_iN(r).
$$

Add a tangential force at each foot

$$
F_{ti}=k\sin^2(\pi r)\,F_{zi}\,(\hat z\times\rho_i).
$$

The tangential resultant vanishes, as do the unintended roll and pitch moments in this level idealisation. The yaw torques add. The weighted mean squared radius is $\bar\rho^2=0.40^2-0.0342^2+0.18^2=0.19123036$ m². Integrating gives

$$
\Delta H_z=k\bar\rho^2 mgD\left(\frac14+\frac{3A}{8}\right).
$$

The weighted polynomial integral is $1/4$ by symmetry and the integral of $\sin^4(\pi r)$ over a unit interval is $3/8$. Solving gives $k=0.31577$ per metre. The greatest tangential-to-normal ratio is $k\max_i\|\rho_i\|\approx0.1484$, below the assumed 0.60. At zero normal load the tangential forces vanish too. The heaviest forepaw now reaches about $0.54275/2$ of the total peak, approximately 416.5 N rather than one quarter.

**Interpret carefully.** This is an external impulse construction. Grounded rotation begins during push and continues during braking. A director requesting 30° from the first grounded pose to the final recovered pose must allocate some angle to those phases. Check whether planted paws, joint limits, actuator loads and the spine allow that shape and inertia history. In a forward jump the same friction budget must also supply translation. After touchdown plan an opposing angular impulse, accounting for the new contact locations. [Quadruped jumping optimisation](https://arxiv.org/pdf/2207.12002#page=5) provides a related planning reference.

## 59.5 Landing is a separate task

A soft four-paw landing and a front-first turning landing produce different demand sets. The animal arrives with velocity, angular momentum, joint motion, muscle activity and stored tendon energy. None can be reset to the final standing state at first contact.

For a 40 kg figure descending at 1.87926 m/s and brought to zero vertical speed over a finite duration $\Delta t$, neglecting other external forces,

$$
\overline{N}=mg+\frac{m(1.87926)}{\Delta t}.
$$

| Braking duration | Mean total normal force | Mean per paw if four always share equally | Mean per paw if two always share equally |
|---|---:|---:|---:|
| 0.16 s | 862.21 N | 215.55 N | 431.11 N |
| 0.08 s | 1,332.03 N | 333.01 N | 666.01 N |

The table shows mean forces, not peak loads or admissible moment distributions. A front pair alone can generate a large pitch impulse. At constant deceleration the required stopping travel is $|v_z|\Delta t/2$, about 150 mm or 75 mm respectively. Shortening travel reduces bending but increases force. Verify available ankle, knee, spinal and tendon motion together.

If a paw hits with nonzero normal velocity, apply the chosen compliant contact or impulse model consistently. For an impact event, $\Delta P=\sum_i J_i$ and $\Delta H_C=\sum_i(p_i-C)\times J_i$ plus any contact angular impulses, where $J_i$ here denotes impulse. Use post-impact velocity as the initial condition for subsequent absorption. Counting the same momentum change again in the smooth phase exaggerates load.

[Measurements of turning jumps in agility dogs](https://www.sciencedirect.com/science/article/pii/S0034528821002551) found marked differences in inside and outside limb loading. That motivates individual paw histories. Do not prescribe one universal load ratio. [Real-time quadruped landing control](https://arxiv.org/pdf/2110.02799#page=3) illustrates treating landing as an active recovery problem.


## 59.6 Combine the contacts, skeleton, springs and muscles

A placement search must eventually answer a time-dependent question. Can one installed layout realise a family of complete movements with physically reachable initial and final states?

### Step 1 · Establish one shared design

Store bodies, inertia, joint frames, collision geometry, passive laws, muscle paths, activation laws, attachments, slack lengths, capacity and failure rules. Let $\mathcal D$ include these design variables. Use one $\mathcal D$ across the movement library. Take-specific changes such as a backpack, a torn tendon or a slope are explicit scenarios, not opportunities to silently redesign anatomy.

### Step 2 · Solve a feasible whole-body reference

For each scenario solve a trajectory with base and joint coordinates $q$, generalized velocity $v$, contact forces $f$, excitation $u$, activation $a$ and tendon or damage state $z$. One conventional arrangement is

$$
\begin{aligned}
\dot q&=N(q)v,\\
M(q)\dot v+h(q,v)&=S^T[R(q,\mathcal D)T+\tau_p]+J_c^Tf+\tau_{\rm ext},\\
\dot a_i&=g_i(u_i,a_i),\qquad \dot z_i=d_i(q,v,a,z),\\
T_i&=\mathcal F_i(\ell_i,\dot\ell_i,a_i,z_i,\mathcal D),\qquad T_i\ge0 .
\end{aligned}
$$

$S$ selects the 41 internal coordinates. $N$ accounts for orientation representation. The six unpowered base equations constrain the external reactions. $h$ contains bias and gravitational terms under this convention. Use full contact Jacobians and separate external forces. For compliant tendons an implicit force equilibrium may replace the explicit force function. A rigid sticking interval also needs $J_cv=0$ and $J_c\dot v+\dot J_cv=0$ for fixed contact coordinates on static ground. Release or roll changes the active constraints.

The centre-of-mass calculation is a fast consistency test and planning aid. It cannot replace the full equations. Use it to propose footfalls and force histories, then check them against limb motion, actual segment momentum, tissue force and collision. Return failed constraints to the planner. [MIT on trajectory optimisation](https://underactuated.mit.edu/trajopt.html), [OpenSim Moco](https://journals.plos.org/ploscompbiol/article?id=10.1371%2Fjournal.pcbi.1008493) and [De Groote et al.](https://rcnl.rice.edu/PDFs/abe2016.pdf) provide relevant approaches.

### Step 3 · Determine the active demand left after passive support

For a simple hinge with displacement $\delta=q-q_{\rm rest}$,

$$
\tau_p=-k\delta-c\dot q,\qquad E_p=\tfrac12 k\delta^2 .
$$

A multi-axis joint needs a consistent orientation error, angular velocity and torque frame. Choose conservative elastic energy and positive dissipative damping. For example, an ankle displaced 0.10 rad with $k=30$ N m/rad opposes displacement with 3 N m and stores 0.15 J. If its direction helps oppose the 6.05 N m roll moment in the turning trial, the remaining static active magnitude is about 3.05 N m, or 153 N at 20 mm. If its direction hurts, demand rises to 9.05 N m, or 453 N. Moving to that posture can also change contact and leverage. Recalculate both.

For a taut linear series spring, $T=k_t(\ell_t-\ell_s)$ for $\ell_t>\ell_s$, with zero tension when slack in the simple law. Given force, stored energy is $T^2/(2k_t)$. The muscle and tendon share length and carry a consistent transmitted load. Avoid adding the same tendon tension again as an independent parallel actuator. If compliant fibre geometry matters, include force–length, force–velocity, pennation and passive fibre terms. [Millard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) and [chapter 46](46-coupled-step.md) describe these distinctions.

### Step 4 · Allocate tension without violating time

For a given feasible kinematic and contact reference, remove the passive and external contributions from inverse dynamics to obtain required internal active torque $Q(t)$. For $Q=R(q)T$, differentiated in consistent coordinates,

$$
\dot Q=\dot R T+R\dot T.
$$

The earlier first-order law $\tau\dot T=w-T$ gives

$$
Q+\tau\dot Q=Rw+\tau\dot R T.
$$

The additional term matters in the new spine. Four paths that pass every static pose can fail during a rapid rotation as the lever directions change. With different activation times or muscle laws solve each state history separately. Check the initial tension at foot strike, continuity during support switches, fatigue, joint speed, spring strain, contraction speed and power. Preserve periodic activation and elastic states across loop boundaries.

A fast preliminary strength test at one pose is to maximise the task scale $\lambda$ subject to $RT=Q_{\rm hold}+\lambda Q_{\rm change}$ and $0\le T_i\le F_i^{\rm available}$. Hold gravity and the declared baseline fixed. A result below one means this particular incremental task direction lacks capacity. To include contact redistribution, let $f$ vary too and enforce the base equations and contact limits. This is a local test, not a guarantee of dynamic reachability.

### Step 5 · Rank layouts and test alternatives

Require hard conditions for contact, physical laws, locked artist keys and safety limits first. For feasible alternatives compare route count, fitted size, excitation, path clearance, force reserve, mechanical work and robustness. A possible dimensionless performance cost for a take of duration $T_s$ is

$$
J_s=\frac1{T_s}\int_0^{T_s}
\left[
\sum_j w_j\left(\frac{e_j}{\epsilon_j}\right)^2+
w_a\sum_i a_i^2+
w_u\sum_i\left(\frac{\dot u_i}{r_i}\right)^2
\right]dt .
$$

$e_j$ are soft tracking errors, $\epsilon_j$ their physical tolerances and $r_i$ chosen positive reference rates. Positive weights encode artistic priorities. This is a proposed ranking cost, not a physiological law. A rate cost requires finite-rate commands. A controller accepting command jumps can instead penalise successive differences at its declared sampling interval.

For each installed path record which movement requires it. Temporarily disable it, reoptimise allowed commands, posture and footfalls, and repeat. Keep protected paths. Removing one line at a time finds useful simplifications, but does not prove a global minimum. A numerical search failure may reflect a poor starting guess. Report whether the rejection came from an analytical bound, an exhaustive finite test, a physical violation or a solver that did not converge.

## 59.7 Feedback, recovery and real-time use

Separate work by how quickly it must respond. An expensive attachment search belongs in authoring. A gameplay disturbance should update physical state and the near-term plan, using the already chosen anatomy.

| Scope | Variables to solve | Typical response |
|---|---|---|
| Local muscle, tendon or passive joint | Current length, velocity, activation, elastic state, local forces, stop and damage margins | Increase antagonist effort, relax, stretch or signal saturation |
| Limb and paw | Available contact sites, pressure, friction usage, joint moments, achievable swing trajectory | Roll onto a permitted pad region, shorten a step, change clearance |
| Whole body at the current state | Base dynamics, active contact forces, all joint accelerations, momentum rate and compatible muscle action | Redistribute load, counterrotate segments or reduce a soft tracking demand |
| Future contacts | Footfall choice, contact timing, terrain, recovery state and predicted activation | Place the next paw differently, take an extra step or change gait |
| Designer | Physical topology, route geometry, muscle law and required scenario library | Add, resize, reroute or remove anatomy with explicit approval |

An illustrative feedback target for mass-centre position is

$$
\ddot C^*=\ddot C_{\rm ref}+K_p(C_{\rm ref}-C)+K_d(\dot C_{\rm ref}-\dot C).
$$

For a momentum reference use $\dot H^*=\dot H_{\rm ref}+K_H(H_{\rm ref}-H_C)$. Gains have compatible units, respectively per second squared, per second and per second. Convert these targets into desired external wrench, then project into the achievable contact and actuator set. A feedback target outside the feasible set cannot be integrated as a free force. In flight retain the ballistic equations.

A robust controller should predict the first failure and adapt before it occurs. If an outer ankle weakens during a left turn, test another pressure location and load split. If this violates grip, reduce speed, increase radius, move the next support or insert another contact. A torn spinal path may require reduced curvature or spine motion. A broken bone can create a new body and contact hazard, invalidating the old route and support map. [Chapter 16](16-condition.md) describes state changes and energy accounting.

A credible stability test must disturb the system and observe recovery. For periodic locomotion compare states at the same contact event after removing the expected translation and heading rotation. Include joint velocity, activation and tendon states. For a differentiable local return map $x_{k+1}=\mathcal P(x_k)$, eigenvalues of its linearisation strictly inside the unit circle on the reduced section establish local asymptotic stability under the map's assumptions. A change of contact mode can invalidate that derivative. Also test finite pushes, delayed contacts and terrain changes. See [MIT on walking and return maps](https://underactuated.mit.edu/simple_legs.html).

## 59.8 The animator's actual controls

Use the four existing curve roles in [the graph editor](20-graphs.md). **Inputs** drive the mechanism, **targets** specify desired results and tolerances, **limits** constrain the solution, and **results** display realised motion and effort. The animator decides which constraints are locked and which preferences can yield.

| Control panel | Useful keys and graphs | Automatic calculation or diagnostic |
|---|---|---|
| Path and timing | Ground path, speed, arrival window, turn radius, facing and lead | Curvature, tangent rate, centripetal demand, transition time and reachable contacts |
| Footfalls | Gait, lift and land windows, lead foot, pad target, toe-off, allowable pivot and clearance | Swing arcs, remaining support, pressure and grip margins, missing load transfer |
| Spine | Bend distribution, roll, pitch, yaw, bracing, softness, segment limits | Coupled muscle torque, travel, pressure shifts and angular momentum exchange |
| Neck and head | Gaze point or direction, horizon stability, anticipation, follow-through and look limits | Neck effort, head acceleration, reaction at the thorax and any unresolved gaze error |
| Tail | Automatic, pose target or passive follow. Sweep, phase, tip path, stiffness and recovery | Available counterrotation, travel, remaining excursion, energy and potential collisions |
| Ankles and paws | Heel rise, pad roll, orientation, stiffness, load bias and toe-off | Contact patch, pressure centre, slip, ankle moment, tendon stretch and push-off work |
| Jump | Crouch, launch direction, apex, flight time, airborne rotation, tuck and landing softness | Ballistic consistency, takeoff and braking impulses, reachable paws and required angular momentum |
| Muscle and condition | Excitation overrides, groups, co-contraction, fatigue, tension caps, injury and rupture time | Actual activation, force, passive energy, capacity, remaining paths and attainable recovery |
| Environment | Surface normal, friction, compliance, wind, props and pushes | External forces, revised contact demand, recovery step or failure state |

### A walk–run–turn–jump take

1. **Prepare the rig.** Import the existing skeleton or assemble the template. Confirm the reference pose, supports, mass and lever signs. Inspect the head and tail load and the initial 106.49 N front versus 89.71 N hind support.
2. **Direct the walk.** Prefer HL first and the original four-beat timing. Protect the requested silhouette. Inspect the lightly loaded FR paw and allow lateral trunk translation if the reserve is inadequate.
3. **Move into the run.** Mark an acceleration interval and desired 2 m/s speed. Permit the planner to change duty factor and switch contacts. Let the graph show when the last four-foot transfer ends and the first diagonal flight becomes feasible.
4. **Turn left.** Mark a 2 m target radius with a finite entry and exit, and lock the outgoing heading. Compare outside and inside steps. Ask for a stable head or an expressive look into the turn. Inspect outer ankle moment and available ground yaw.
5. **Jump.** Set a landing patch and height, choose whether 30° means airborne rotation or total shot rotation, and key a tuck preference. Let launch velocity and dependent timing update. If the artist locks the landing time as well, report any inconsistent height.
6. **Absorb and recover.** Set allowable landing order, compression depth, settling time and pain or injury response. Inspect first contact, impulse, negative power, slip and the return of stance and muscle state.
7. **Review a failure.** Freeze the selected anatomy and weaken one outside ankle or disable one spinal pull. Compare the new trajectory and the first physical constraint that stops the original motion. Ask for a revised gait only within the artist's permitted changes.
8. **Publish.** Keep editable anatomy, state and intent in the project. In Blender return an evaluated take. In standalone export a [baked skeletal clip](32-baked-animation.md) for the target rig. For live Godot and Unreal use a separately validated controller with world contacts and consistent ownership of the root.

The values in this walkthrough describe connected authoring goals. The straight stride, turning stride and jumping impulse examples are separate calculations. Transitioning between them requires continuity of the state and a new trajectory solve.

## 59.9 What actually passed, and what would qualify the design?

| Question | Present evidence | Remaining test |
|---|---|---|
| Does the new mass model support its weight? | Reference mass centre, symmetric standing reactions and static joint moments derived | Fit the real body shapes, inertias, passive loads and actual foot contacts |
| Can four spine paths deliver moments in 3D? | One specified four-anchor geometry passes the simultaneous static box, reserve and travel tests on two grids | Continuous clearance, muscle speed, strength history and coupled spine–neck–limb demands |
| Can an initial paw lift or a turn be supported? | Static support comparisons, one balanced force split and a diagonal counterexample | Whole-stride limb reach, muscle feasibility, active contact transitions and disturbances |
| Can a turn include flight? | A periodic centroidal turn closes position and velocity with a bounded friction ratio | Realise the prescribed centroidal momentum with articulated body and paw orientation |
| Can a jump rotate? | A reduced yaw impulse example and a separate two-cluster tail calculation | Coupled 3D motion, terrain, saturation, pad impulses and subsequent angular braking |
| How many muscles are necessary? | Conditional local bound and initial candidate architecture | Search the actual movement library with the final geometry and explicit locks |
| Can the live controller maintain balance? | A proposed feedback and recovery design | Forward simulation, measured convergence, timestep sensitivity and host latency |

Validation scenarios should include left and right leads, progressively tighter turns, downhill braking, missed touchdown, soft ground, an elevated paw, a sideways push, a head turn while running, tail held versus free, unequal paw strength, repeated jumps and unexpected loss of a route. For each compare task error, pressure and friction margins, accumulated slip, peak and integrated loads, energy residual, damage, time to recover and whether the next task is still attainable. Use declared tolerances and hold back test movements from fitting. [Hicks et al. on verification and validation](https://pmc.ncbi.nlm.nih.gov/articles/PMC4321112/) and [the host comparison plan](31-validation.md) frame that work.
