# 55 · One quadruped, three movements — calculate what each leg must do

[Master design](README.md) · [Locomotion](17-locomotion.md) · [Rig Designer](54-rig-designer.md) · [Layout and controls](56-quadruped-design.md) · [Planning](48-muscle-planner.md)

**A movement name supplies too little information to size a muscle.** A standing vertical jump and a running leap over a ditch differ in their required impulses, posture, leg sequence and landing. This chapter specifies three reproducible tests, solves one admissible load history for each, then converts them into the joint demands used in [chapter 56](56-quadruped-design.md).

The animal is a **fictional 40 kg figure**. Its mass, geometry, contact schedule, gains, response time and numerical targets are design inputs. Every numerical result below is calculated from those inputs. No number here is offered as measured canine anatomy. For perspective, [Stark et al.'s three-dimensional dog model](https://www.nature.com/articles/s41598-021-90058-0) describes 84 degrees of freedom and 134 muscles. [A separate canine gait study](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2020.00150/full) illustrates the anatomical data and validation needed for that different question.

## 55.1 Establish the three contracts before drawing the muscles

| Test | Animator's hard requirements | Prescribed trial solution | Conditions still outside this trial |
|---|---|---|---|
| Walk | Level ground, deliberate four-beat advance, no flight, repeatable | Advance 0.20 m in 2.40 s with 45 mm swing clearance | Corners, lateral pushes, sloping ground |
| Run | Aerial trot at 2.00 m/s average | Diagonal support for 0.16 s, flight for 0.04 s, then exchange diagonals. 70 mm clearance | Gallop, acceleration into the run, sudden stops |
| Jump | From rest to an apex 0.18 m above takeoff, land in place, recover to standing | Lower to 0.31 m, propel for 0.16 s, fly, absorb the landing, rise | Forward or twisting leap, asymmetric landing, unknown ground height |

Walk and trot are periodic trials. The jump includes both ends. There is no implicit transition from walk to trot or from trot to jump. Require those as additional tests if the figure must perform them consecutively. The 40 kg example in [chapter 17](17-locomotion.md) introduces contact choice. Here the revised locations and timing below define a new, fully specified design trial.

The animator can instead supply intervals for events, stride duration, allowed body pitch, paw positions and loading. The general planner can then search that space. To make these numbers reproducible, all three histories here are fixed. Relevant methods include [gait dynamics](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2018.00111/full), [whole-body quadruped locomotion](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2020.528473/full), [jump trajectory planning](https://arxiv.org/pdf/2207.12002#page=5) and [landing control](https://arxiv.org/pdf/2110.02799#page=3). The trial curves below are constructed here, independent of any particular robot's measured data.

## 55.2 Specify a solvable physical model

| Parameter | Assumption for this calculation |
|---|---|
| World frame | $X$ forward, $Y$ left, $Z$ up. Gravity $g=9.81$ m/s² |
| Carrier | Centre $(c,0,Z)$, mass $m=40$ kg, level attitude. Finite positive rotational inertia, zero prescribed angular acceleration. No world fixture |
| Mount offsets | $(0.40\sigma,0.18\eta,0)$ m, where $\sigma=+1$ fore and $-1$ hind, $\eta=+1$ left and $-1$ right |
| Each leg | Two 0.30 m massless links in a sagittal plane, one upper and one middle hinge, one point paw, no active sideways or toe degree of freedom |
| Effective joint inertia | $I=\operatorname{diag}(0.012,0.008)$ kg m² in relative joint coordinates |
| Passive joint behaviour | $K=\operatorname{diag}(3,4)$ N m/rad, $D=\operatorname{diag}(0.30,0.30)$ N m s/rad |
| Reference posture | Paw directly under mount at $Z=0.45$ m. Let $\alpha=\arccos(0.45/0.60)$. Then $q^0=(-\alpha,2\alpha)^T$ |
| Ground | Fixed flat surface. Point forces, no contact moment, no slip in stance, friction coefficient $\mu=0.60$ |
| Active model | Independent tension-only drives, no tension floor, constant transmission, common 40 ms first-order response. Details in chapter 56 |

The carrier contains all translational mass. The shape inertia contributes kinetic energy $\dot q^TI\dot q/2$ per leg. One idealisation is balanced counter-rotating internal flywheels, with centre mass included in the carrier and equal opposite relative angular momentum. This preserves a cost for accelerating a swinging leg without inventing a moving mass distribution. It omits gravitational and momentum effects of real limb masses. The level trunk must satisfy force and moment balance. A world lock would hide errors in those equations.

For a production figure the generalized dynamics take the form

$$
M(q)\dot v+h(q,v)=S^T R(q)T+\tau_{\mathrm{pass}}+
\sum_{i\in\mathcal C}J_i(q)^T F_i+\tau_{\mathrm{other}}.
$$

Here $v$ includes base velocity, $S$ selects powered coordinates, $R$ maps line tensions $T$ to those joint moments, and $\mathcal C$ is the current contact set. Match velocity representations to each Jacobian. Include floating-base rows, unilateral constraints, friction, impact rules and any loops. [Underactuated Robotics on legged systems](https://underactuated.mit.edu/humanoids.html) and [the coupled step](46-coupled-step.md) give context. Equations below reduce this system for the chosen carrier.

## 55.3 Test the body and contacts before computing muscles

Write $p_i=(X_i,Y_i,0)$ for a planted paw, $C=(c,0,Z)$ for the carrier centre and $F_i=(F_{xi},0,F_{zi})$ for the ground force **on** the paw. Airborne paws have zero force. For the chosen motion,

$$
\sum_i F_{xi}=m\ddot c,\quad
\sum_i F_{zi}=m(g+\ddot Z),\quad
\sum_i (p_i-C)\times F_i=0,\quad
F_{zi}\ge0,\quad |F_{xi}|\le\mu F_{zi}.
$$

The pitch equation is $\sum_i(X_i-c)F_{zi}+Z\sum_iF_{xi}=0$. When the total normal force is positive, the required fore-aft centre of pressure is

$$
X_{\mathrm{CoP}}=\frac{\sum_i X_i F_{zi}}{\sum_i F_{zi}}
=c-\frac{Z\ddot c}{g+\ddot Z}.
$$

Thus the pressure centre must move behind the mass centre to accelerate forward at fixed height. Roll and yaw vanish here when $\sum_iY_iF_{zi}=\sum_iY_iF_{xi}=0$. In flight the pressure centre is undefined. The trunk follows a ballistic arc. Internal pulls can change relative pose, but cannot give the total mass another upward impulse.

With more contacts than balance equations, many assignments may work. For a general character choose a distribution jointly with muscle demands, for example by minimising peak normalised effort and changes in force subject to the equations above. One plausible distribution is sufficient for a conditional design example. Failure for one chosen distribution need not preclude another.

## 55.4 Turn paw motion into angles, moments and rates

Let $z=Z-Z_{\mathrm{paw}}$ be positive downward separation and $x=\sigma(X_{\mathrm{paw}}-c-0.40\sigma)$ the signed distance in the leg's local horizontal direction. The mirrored sign lets the fore and hind pairs share a layout. With $l=0.30$ m and $\theta=q_1+q_2$,

$$
x=l(\sin q_1+\sin\theta),\qquad
z=l(\cos q_1+\cos\theta).
$$

Squaring and adding gives $x^2+z^2=2l^2(1+\cos q_2)$. Choose the branch that folds as in the [Designer pose](54-rig-designer.md).

$$
q_2=\arccos\left(\frac{x^2+z^2}{2l^2}-1\right),\qquad
q_1=\operatorname{atan2}(x,z)-\frac{q_2}{2}.
$$

Check reach and stops before using this inverse. Near a straight leg $\sin q_2$ approaches zero and small paw edits can demand extreme joint rates. For world forward and **upward** paw displacement at fixed carrier, the Jacobian is

$$
J=
\begin{bmatrix}
\sigma z&\sigma l\cos\theta\\
x&l\sin\theta
\end{bmatrix}.
$$

The lower row is positive because upward position is $Z-z$. From virtual work the contact moment is $J^TF$. In the reduced model the **active moment required from the muscles** is

$$
Q=I\ddot q+K(q-q^0)+D\dot q-J^T F,\qquad F=(F_x,F_z)^T.
$$

A positive support moment on a stationary neutral leg therefore calls for a negative active moment. The sign follows [Modern Robotics on Jacobian statics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/). For a standing paw, $F_z=98.1$ N and $l\sin\theta=0.198431$ m. Thus $Q_1=0$ and $Q_2=-19.4661$ N m. This check catches an inverted axis, reversed ground reaction or forgotten leg share.

**Why differentiate torque?** With a common response time $\tau=0.040$ s the force commands must supply the moment-equivalent signal $b=Q+\tau\dot Q$. Chapter 56 derives it. At a smooth instant,

$$
\dot Q=I q^{(3)}+K\dot q+D\ddot q-\dot J^TF-J^T\dot F.
$$

The derivatives used for the numerical results can be recovered without differencing a sampled animation. Set $P=x^2+z^2$, $d=2l^2$, $\beta=\operatorname{atan2}(x,z)$, $U=z\dot x-x\dot z$. Then

$$
\begin{aligned}
\dot\beta&=U/P,&
\ddot\beta&=(\dot U-\dot P\dot\beta)/P,&
\beta^{(3)}&=(\ddot U-2\dot P\ddot\beta-\ddot P\dot\beta)/P,\\
\dot q_2&=-\dot P/(d\sin q_2),\\
\ddot q_2&=(-\ddot P/d-\cos q_2\,\dot q_2^2)/\sin q_2,\\
q_2^{(3)}&=(-P^{(3)}/d+\sin q_2\,\dot q_2^3-3\cos q_2\,\dot q_2\ddot q_2)/\sin q_2 .
\end{aligned}
$$

Differentiate $q_1=\beta-q_2/2$ accordingly. Keep one-sided values at changes of phase. A jump in $Q$ itself would require an instantaneous change of tension for these constant routes, which finite activation cannot provide. A jump in $\dot Q$ can be represented by a command step in this particular model.

## 55.5 Two reusable curves with explicit timing

For a phase of duration $D_p$ let $r=(t-t_{\mathrm{start}})/D_p$ range from zero to one. Use the following authored polynomials.

$$
f(r)=35r^4-84r^5+70r^6-20r^7,\qquad
L(r)=256r^4(1-r)^4.
$$

$f$ moves monotonically from zero to one, with $f'=140r^3(1-r)^3$. $L$ rises from zero to one at the middle and returns to zero. The first three derivatives vanish at each end for both curves. A displacement $\Delta f(r)$ contributes velocity $\Delta f'/D_p$, acceleration $\Delta f''/D_p^2$ and jerk $\Delta f'''/D_p^3$. These choices enable smooth contacts in this model. They are neither measured animal trajectories nor an assertion of optimality.

## 55.6 Walk — distribute load while the support set changes

Order the paws front left (FL), front right (FR), hind left (HL), hind right (HR). Initially their world $X$ coordinates are $(0.4,0.4,-0.4,-0.4)$ m. The body stays 0.45 m high. Each row occupies a 0.25 s single-paw swing followed by a 0.35 s four-paw weight transfer to the next row. The last row shows periodic closure.

| Swing starts at | Lift | Body $c$ during swing, m | FL share | FR share | HL share | HR share |
|---|---|---:|---:|---:|---:|---:|
| 0.00 s | HL | 0.032 | 0.50 | 0.04 | 0 | 0.46 |
| 0.60 s | FL | 0.068 | 0 | 0.46 | 0.50 | 0.04 |
| 1.20 s | HR | 0.132 | 0.04 | 0.50 | 0.46 | 0 |
| 1.80 s | FR | 0.168 | 0.46 | 0 | 0.04 | 0.50 |
| 2.40 s | HL again | 0.232 | 0.50 | 0.04 | 0 | 0.46 |

**During swing.** Hold $c$ fixed. Advance the lifted paw by $0.20 f(r)$ m at height $0.045 L(r)$ m. The shares $n_i$ sum to one, supply half the weight on each side and give $c=\sum_i n_i X_i$. In the first row $0.54(0.40)+0.46(-0.40)=0.032$ m. Thus the first paw can unload without an unbalanced pitch moment. Each remaining paw receives $F_{zi}=mg n_i$. Maximum support is $196.2$ N.

**During transfer.** All four feet are planted at their updated positions. Let $c_a,c_b$ and $n_a,n_b$ be successive table values. Start from $c=c_a+(c_b-c_a)f(r)$ and $\bar n=(1-f)n_a+f n_b$. Then $\sum_i\bar n_iX_i=c$. This only balances the static part. The required correction is $\delta=-0.45\ddot c/g$.

Choose $n^*=(0.5,0.5,0,0)$ if $\delta\ge0$, or $(0,0,0.5,0.5)$ otherwise. Define

$$
\lambda=\frac{\delta}{\sum_i n_i^* X_i-c},\qquad
n=(1-\lambda)\bar n+\lambda n^*,\qquad
(F_{xi},F_{zi})=m n_i(\ddot c,g).
$$

The correction moves the pressure centre by exactly $\delta$ and preserves the left-right balance. Check $0\le\lambda\le1$ and nonnegative shares. At the midpoint $\lambda=0$ and the selected pair switches. This produces a continuous force with generally different left and right derivatives. Both command limits are included in sizing. If a controller limits the command rate, smooth the load transfer and solve again.

The longest transfer is 0.064 m. Since $f''=420r^2(1-r)^2(1-2r)$, its maximum magnitude is $16.8/\sqrt5$. The required friction coefficient is

$$
\mu_{\min}=\frac{0.064(16.8/\sqrt5)}{0.35^2\,g}\approx0.40013.
$$

A floor rated at exactly 0.40 would fail that particular transfer even with unlimited muscle strength. The walking test is deliberately slow at 0.0833 m/s. Its upper-joint demand arises primarily from accelerating and braking during the short shifts between held poses.

## 55.7 Run — use an aerial trot and balance the moving trunk

The pairs are FL with HR, then FR with HL. Each pair supports for $D_s=0.16$ s, followed by $D_f=0.04$ s of flight. Pair spacing in time is $H=D_s+D_f=0.20$ s. Each leg repeats every 0.40 s and is in stance for 40% of that period. At 2 m/s the next pair centre is 0.40 m ahead and a given paw advances 0.80 m per stride.

Let $t$ be time measured from midstance, $-0.08\le t\le0.08$ s. Use $a=H/D_s=1.25$ and $\omega=2\pi/D_s$. Prescribe

$$
Z(t)=0.44+g\left[\frac{(a-1)t^2}{2}+\frac{a(1-\cos\omega t)}{\omega^2}\right].
$$

Consequently $g+\ddot Z=ga(1+\cos\omega t)$. The two active paws split this equally,

$$
F_z=\frac{mga}{2}(1+\cos\omega t).
$$

The maximum is 490.5 N per active paw. The total vertical impulse over a stance is $mgaD_s=mgH=78.48$ N s, exactly the weight impulse over stance plus flight. The normal load and its first derivative vanish at both boundaries. At departure $Z_e=0.463751$ m and $\dot Z_e=0.1962$ m/s. Gravity reverses that vertical speed during the 0.04 s flight.

**Horizontal consistency.** Let $p$ be the fixed horizontal centre of the supporting diagonal, with paws at $p\pm0.40$ m and opposite lateral offsets. Define $\xi=c-p$. For equal force sharing the pitch equation requires

$$
\ddot\xi=\frac{g+\ddot Z}{Z}\xi,\qquad F_x=\frac m2\ddot\xi.
$$

Constant horizontal speed in stance with the same vertical loads would generally leave an unbalanced moment. Solve for the odd function $\chi$ satisfying the same linear equation with $\chi(0)=0,\ \dot\chi(0)=1$. Write $\xi=v_0\chi$. For desired average speed $\bar v$,

$$
2v_0\chi_e+D_f v_0\dot\chi_e=H\bar v,\qquad
v_0=\frac{H\bar v}{2\chi_e+D_f\dot\chi_e}.
$$

A [fourth-order Runge–Kutta integration](https://web.mit.edu/10.001/Web/Course_Notes/Differential_Equations_Notes/node5.html) with 800 equal steps on the positive half of stance gives $\chi_e=0.08236262$ s and $\dot\chi_e=1.05258465$. Thus $v_0=1.93397$ m/s, $\xi_e=0.159287$ m and $\dot\xi_e=2.03567$ m/s. In flight, with $u$ seconds from release, use

$$
c=p+\xi_e+\dot\xi_e u,\qquad Z=Z_e+\dot Z_e u-gu^2/2.
$$

At touchdown the new pair is centred at $p+0.40$ m, making the new local position $-\xi_e$. The ratio of tangential to normal load during support is $|\xi|/Z$, with limiting value approximately 0.3435 approaching the end. At zero force evaluate the inequality directly.

**Swing.** For each paw lift from its last ground position by $0.070 L(r)$ m and move forward by $0.80 f(r)$ m over the entire 0.24 s between its release and next touch. This spans flight, the other diagonal's stance and flight again. Joint rates can be large during the unloaded swing. The 0.80 m sweep at this duration is one reason to inspect routing speed.

**What balances here?** Equal diagonals cancel roll and yaw moments on the authored trajectory. Two point contacts have a support line with zero static width. No lateral disturbance rejection has been demonstrated. A turn or sideways shove needs different footholds, lateral forces and sufficient three-dimensional actuation.

## 55.8 Jump — choose a centre-of-mass path that also permits landing

All four paws start under their mounts and share load equally. Keep $c$ constant. Four phases of contact surround one flight.

**Crouch, 0.45 s.** Use $Z=0.45-0.14 f(r)$ m. For each planted paw $F_z=m(g+\ddot Z)/4$. The maximum downward acceleration magnitude is roughly 5.19 m/s², below $g$, so contact can be maintained while lowering.

**Propulsion, 0.16 s.** Let $D_j=0.16$ s and $h=0.18$ m denote apex rise above takeoff. The desired launch velocity and the dimensionless amplitude are

$$
v_j=\sqrt{2gh}=1.87926\ \mathrm{m/s},\qquad
A=1+\frac{2v_j}{gD_j}=3.39457.
$$

Choose the per-paw normal force

$$
F_z(r)=\frac{mg}{4}\left[1-3r^2+2r^3+A\sin^2(\pi r)\right].
$$

It starts at standing support and finishes at zero, with zero rate at both ends. Its nonnegative polynomial term is $(1-r)^2(1+2r)$. Integrating the **net** force gives

$$
\int_0^{D_j}(4F_z-mg)\,dt=mgD_j\left(\frac{A-1}{2}\right)=mv_j\approx75.17\ \mathrm{N\,s}.
$$

The total ground impulse is larger, about 137.95 N s including weight support. Integrating twice from rest at 0.31 m gives

$$
Z(r)=0.31+gD_j^2\left[
-\frac{r^4}{4}+\frac{r^5}{10}
+A\left(\frac{r^2}{4}+\frac{\cos(2\pi r)-1}{8\pi^2}\right)\right].
$$

At release $Z_j=0.31+v_jD_j/2+0.1gD_j^2=0.485454$ m. The apex is 0.665454 m, about 0.21545 m above standing. The peak force on one paw is approximately 383.70 N. Body kinetic energy at release is $mv_j^2/2=mgh=70.632$ J. The carrier also gained $mg(Z_j-0.31)\approx68.85$ J before release. These quantities exclude work on springs, rotary inertia and damper losses.

**Flight, 0.38313 s.** For $0\le t\le D_a=2v_j/g$, the body follows $Z=Z_j+v_jt-gt^2/2$ with $F=0$. Set paw world height to $hL(t/D_a)$. The paw lifts and returns with zero vertical speed at each transition. With $y=4r(1-r)$ this gives

$$
z=Z-Z_{\mathrm{paw}}=Z_j+h(y-y^4),\qquad
z_{\max}=Z_j+\frac{3h}{4}\,4^{-1/3}\approx0.57050\ \mathrm{m}.
$$

The greatest extension occurs on either side of the apex because the paws tuck. A test at apex alone misses the limiting pose.

**Absorption, 0.16 s.** Reverse the propulsion displacement in time, using $Z(1-r)$ from the propulsion formula. This reverses velocity, preserves the corresponding acceleration and reverses jerk. The same normal-force curve runs backward. The paw arrives with zero world velocity, so this ideal example has no impulsive foot collision. The trunk is still descending at 1.87926 m/s and the legs must brake it. Recompute velocities, damping and command histories. Simply reversing the muscle animation would be wrong.

**Rise, 0.45 s.** Use $Z=0.31+0.14f(r)$ m. Return to the static support moment. An uneven landing, stiff paw impact or unexpected drop would require event dynamics, energy dissipation, changed contact sequencing and a different force history. See the [landing control study](https://arxiv.org/pdf/2110.02799#page=3).

## 55.9 Compare the required loads

![Paw force, active joint torque and command moment for one walking transfer, one running stance and jump absorption.](figures/quadruped-loads.svg)

Each column shows one named phase, with a different time scale for walk. The dashed signal is the command moment that must precede and shape the blue active moment. It may have the opposite sign when braking or releasing tension. The abrupt change in walking command at mid-transfer is the pair switch in section 55.6.

| Computed quantity across all legs and phases | Walk | Run | Jump including recovery |
|---|---:|---:|---:|
| Minimum to maximum mount–paw distance, m | 0.406–0.480 | 0.370–0.511 | 0.310–0.5705 |
| Upper angle $q_1$, rad | −1.048 to −0.388 | −1.162 to −0.092 | −1.028 to −0.315 |
| Middle angle $q_2$, rad | 1.285 to 1.655 | 1.104 to 1.813 | 0.630 to 2.056 |
| Peak normal force per paw, N | 196.20 | 490.50 | 383.70 |
| Required friction ratio, approximate upper value | 0.40013 | 0.3435 | 0 |
| Active upper moment $Q_1$, N m | −19.54 to 59.29 | −6.03 to 7.63 | −1.52 to 2.27 |
| Active middle moment $Q_2$, N m | −38.52 to 1.72 | −100.76 to 4.74 | −95.83 to 2.28 |
| Upper command moment $b_1$, N m | −30.45 to 70.08 | −8.24 to 14.84 | −4.10 to 2.98 |
| Middle command moment $b_2$, N m | −51.12 to 14.21 | −145.52 to 40.01 | −132.93 to 32.42 |
| Net active joint power per leg $Q^T\dot q$, W | −20.21 to 20.45 | −206.96 to 230.18 | −519.39 to 553.99 |

These extrema are **not simultaneous**. Retain every paired $(b_1,b_2)$ in its phase. Combining the largest walk upper command with the largest run middle command produces a fictitious pose and can change the selected anatomy.

**Check a single instant.** Consider a hind leg 34.75% into its running stance, 55.6 ms after touchdown. The force is about $(-41.255,386.270)$ N, $q=(-0.83757,1.46234)$ rad, $Q=(1.20432,-77.71492)$ N m and $\dot Q=(32.1793,-1695.0882)$ N m/s. Thus

$$
b=Q+0.040\dot Q=(2.49149,-145.51844)\ \mathrm{N\,m}.
$$

The active middle moment is still growing in magnitude. The controller must already request much more than the present value. At midstance the force is higher, but the moment is changing more slowly. This is why the largest ground force alone cannot size the actuators.

## 55.10 What was verified and what to test next

[Chapter 58](58-quadruped-balance.md) extends the straight stride to a turning one with flight. [Chapter 59](59-quadruped-control.md) revisits takeoff and landing with asymmetric loads and angular momentum.

The numbers use 2,000 equal intervals per phase including endpoints. The walk includes four swing and four transfer phases for all paws, with both limits at the transfer switch. The running calculation follows each fold direction through support, flight, opposite support and flight. All four jumping legs are identical in local coordinates. The analytical limiting load ratio at running release avoids division by zero. The [next chapter](56-quadruped-design.md) reports refinement and tension reconstruction.

**Balance checks.** Over the walking samples all shares remained nonnegative. Their sum differed from one by less than $3\times10^{-16}$. The maximum absolute error in the forward force balance was below $3\times10^{-14}$ N, with each moment residual below $6\times10^{-14}$ N m. These values check algebra with ideal arithmetic inputs to floating-point precision. They say nothing about real ground uncertainty. Doubling the running half-stance integration from 800 to 1,600 intervals changed the departure horizontal speed by less than $10^{-12}$ m/s.

As an independent derivative check, centred differences at fractions 0.18, 0.35, 0.64 and 0.80 of selected swing, transfer, running stance, opposite stance, propulsion, flight and absorption phases used an offset of $10^{-5}$ of each phase. Largest observed absolute discrepancies were below $10^{-8}$ rad/s for joint rate, $2.1\times10^{-6}$ rad/s² for acceleration and $1.3\times10^{-6}$ N m/s for moment rate. These are spot checks away from switches.

The balances and trajectories are prescribed. This calculation has not integrated a free three-dimensional animal forward under closed-loop feedback. Test additional body inertia, lateral motion, paw roll, nonzero foot mass, impact, finite geometry, tendon compliance and fatigue before claiming those behaviours. Use independent held-out trials, measured motion or force data when making anatomical claims and a declared error criterion, following the concerns in [Hicks et al. on model verification and validation](https://pmc.ncbi.nlm.nih.gov/articles/PMC4321112/).

In Blender and standalone, display the same test data and optional overlays on the authored figure. In Godot and Unreal, use the trials as repeatable reference inputs for runtime comparison. Record active contacts and external impulses with the sample times. Different contact histories are different experiments, even with identical muscle settings. The [host tests](31-validation.md) describe the comparison.
