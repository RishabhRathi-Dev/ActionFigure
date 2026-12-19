# 2 · Solving for A → B

[Guide](README.md) · [Mechanics](01-mechanics.md) · [Numerical methods](03-simulation.md) · [Case study](10-case-study.md) · [Timing graphs](20-graphs.md)

**Forward simulation** predicts where an initial state and a sequence of forces take the body. **Inverse design** chooses those inputs so the resulting motion satisfies a goal. This distinction is central to animation. Witkin and Kass treated motion across time as a constrained problem in [Spacetime Constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf). Popović and colleagues later explored [interactive editing of rigid body simulations](https://graphics.cs.cmu.edu/?p=662). Our small examples below derive special cases where the answer can be checked by hand.

## 2.1 Define success before solving

| Artist instruction | Mathematical test | Degrees of freedom to offer |
|---|---|---|
| Pass B on a frame | $\|\mathbf x(T)-\mathbf B\|\le\epsilon_x$ | Release velocity, possibly time |
| Strike a moving mark with the tip | $\|\mathbf x(T)+R(T)\mathbf s_B-\mathbf b(T)\|\le\epsilon_x$ and the right approach direction | Spin, orientation, release pose, velocity, time |
| Settle in a tray | Contact in a region followed by small relative linear and angular speeds for a dwell interval | Impact velocity, approach angle, material, damping, tray geometry |
| Dock with a moving hand | Meet relative pose and point velocity bounds, attach on a valid contact | Both hand and prop motion, release time, compliance |
| Reach B and stop under power | Small position **and** velocity errors at T, respect force and speed limits throughout | Force history, time, path, available supports |
| Look right at B | Pose or silhouette comparison plus an explicit tolerance for deviations from dynamics | Keyed guide, blending or a disclosed corrective force |

A target region, tolerance, clock and event type remove ambiguity. An artist-supplied "arrive at frame 25" at 24 fps from frame 1 spans 24 intervals. Choose relative velocity for moving targets and an allowable early or late window if timing is flexible. Evaluate a crossing inside a step, including whether it was the **first** hit. A dot on a path does not certify that the body fits through a gap.

## 2.2 One throw, known duration

For constant $\mathbf g$ and no other forces, set $\mathbf x(0)=\mathbf A$, $\mathbf x(T)=\mathbf B$, $\mathbf d=\mathbf B-\mathbf A$. Rearrange the [constant-acceleration law](https://openstax.org/books/university-physics-volume-1/pages/4-3-projectile-motion) for $T>0$,

$$
\boxed{\mathbf v_0=\frac{\mathbf d}{T}-\frac{\mathbf g T}{2}},\qquad
\mathbf v_T=\frac{\mathbf d}{T}+\frac{\mathbf g T}{2},\qquad
\mathbf J=m(\mathbf v_0-\mathbf v_{\rm before}).
$$

The first term covers displacement. The second compensates for gravitational fall. For a rigidly attached prop, the COM starts with $\mathbf v_{\rm before}=\mathbf v_{\rm grip}+\boldsymbol\omega_{\rm launcher}\times(\mathbf x_{\rm COM}-\mathbf x_{\rm grip})$. If velocity is set directly for an initial condition, record that fact. A physical throw must explain the impulse budget. See [force and prop handling](05-forces-props.md).

**Benchmark.** Let $\mathbf A=(0,0,1)$ m, $\mathbf B=(4,0,1)$ m, $T=1$ s, $m=2$ kg. Required launch is $(4,0,4.905)$ m/s. From rest $\mathbf J=(8,0,9.81)$ N s with magnitude $12.65844$ N s. Vertical velocity becomes zero at $t=0.5$ s. The maximum height is $1+4.905(0.5)-4.905(0.5)^2=2.22625$ m. At B velocity is $(4,0,-4.905)$ m/s. An ideal instant stop would need **another** impulse $(-8,0,9.81)$ N s. A frictionless horizontal floor can supply the vertical component only.

![Equal-height throws with different durations and their corresponding launch speeds](figures/flight.svg)

For any specified end velocity $\mathbf v_B$, the constant-acceleration model requires $\mathbf d=T(\mathbf v_0+\mathbf v_B)/2$ and $\mathbf v_B-\mathbf v_0=\mathbf gT$. Substituting $\mathbf v_B=0$ gives $\mathbf d=-\mathbf g T^2/2$. A ballistic horizontal relocation ending at rest is therefore impossible under these assumptions. The solver should invite a catch, a powered move or a change to "pass through".

**Moving target.** If the target's future position is known, substitute $\mathbf b(T)$ for B. With constant target velocity $\mathbf u$, this adds $\mathbf u$ to the launch for its starting position. If the target moves in response to this very throw, simulate it as part of the system. For a local tip, substitute $\mathbf b(T)-R(T)\mathbf s_B$ for the desired COM position when orientation at T is known. Check the remaining geometry for a premature collision.

## 2.3 Change which input the artist controls

These are derived from section 2.2 and require positive $g=\|\mathbf g\|$. Define vertical displacement $z=d_z$, horizontal length $R_h=\sqrt{d_x^2+d_y^2}$, and $L=\|\mathbf d\|$.

**Specify apex world height H.** If an apex occurs between release and arrival, vertical rise and fall independently determine time,

$$
v_{0z}=\sqrt{2g(H-A_z)},\quad
t_{\rm up}=v_{0z}/g,\quad
t_{\rm down}=\sqrt{2(H-B_z)/g},\quad
T=t_{\rm up}+t_{\rm down}.
$$

Require $H\ge\max(A_z,B_z)$ and $T>0$. Use horizontal velocity $\mathbf d_{xy}/T$. For a shot that only descends, the unconstrained peak may precede release. For fixed T, check height at $\operatorname{clamp}(v_{0z}/g,0,T)$ before accepting another height constraint.

**Specify launch speed S.** Square the length of the previous launch expression,

$$
S^2=L^2/T^2+gz+g^2T^2/4.
$$

Set $u=T^2$ to get $g^2u^2/4-(S^2-gz)u+L^2=0$. Writing $b=S^2-gz$, the candidate times satisfy

$$
u_\pm=\frac{2}{g^2}\left(b\pm\sqrt{b^2-g^2L^2}\right).
$$

Reject a negative discriminant beyond roundoff and nonpositive times. For the smaller root when $L>0$, use $2L^2/(b+\sqrt{b^2-g^2L^2})$ to avoid cancellation. A double root gives one candidate. For each valid time use the vector formula, then test launch cone, obstacles, impact angle and speed. The time equation also covers vertical shots where an angle formula would divide by $R_h=0$.

**Minimum launch speed.** For $L>0$, differentiating $S^2$ in T yields $-2L^2/T^3+g^2T/2=0$. Both ends of the positive time range diverge, so

$$
T_*=\sqrt{2L/g},\qquad S_{\min}=\sqrt{g(L+z)}.
$$

For our 4 m shot, $S_{\min}=6.26418$ m/s at $T_*=0.90305$ s. A 6 m/s cap makes every flight time infeasible. A 6.30 m/s cap permits some times but excludes 1 s. For $g=0$ use straight flight. For coincident A and B a positive-time return can still be a vertical lob. These checks depend on free flight. A moving target changes $\mathbf d$ with T so the same quadratic need not apply.

**Known time-dependent acceleration independent of state.** Integrate $\dot{\mathbf v}=\mathbf a(t)$ twice, interchanging the integrals,

$$
\mathbf x(T)=\mathbf A+T\mathbf v_0+\int_0^T (T-t)\mathbf a(t)\,dt.
$$

An early push has more leverage on final displacement. Subtract the integral from $\mathbf d$ and divide by T to solve. This shortcut fails when the force depends on unknown velocity, pose or impacts. In particular a wind **velocity** cannot be inserted as an acceleration. See [the wind model](05-forces-props.md).

## 2.4 One deliberate bounce

This deliberately small derivation makes a change of contact mode concrete. Use a sphere against a static horizontal plane. Measure vertical clearance from the contact height of its centre, so zero already accounts for radius. Release with downward speed zero at clearance $H_0=0.7848$ m. Use $g=9.81$ m/s², normal restitution $e=0.75$, no friction, drag, spin coupling or later contact during the requested interval. The model for restitution is discussed in [MIT's multibody dynamics notes](https://underactuated.mit.edu/multibody.html).

1. First hit is at $t_b=\sqrt{2H_0/g}=0.4$ s. Incoming vertical speed is $-3.924$ m/s.
2. Outgoing vertical speed is $3.924e=2.943$ m/s. A 2 kg body receives an upward normal impulse $2(2.943+3.924)=13.734$ N s.
3. After another $\Delta=0.3$ s the centre is $2.943\Delta-g\Delta^2/2=0.44145$ m above contact, exactly at the rebound peak. With $v_x=4$ m/s the horizontal hit point is $1.6$ m and the peak is at $2.8$ m.
4. To go the other way, prescribe a first-hit time $t_b>0$. Solve $v_{0z}=(g t_b^2/2-H_0)/t_b$. The terminal clearance must then satisfy $H_T=-e(v_{0z}-gt_b)(T-t_b)-g(T-t_b)^2/2$. Search valid $0<t_b<T$ and reject a prior or second hit. Horizontal motion stays linear in this special case.

An arbitrary chosen bounce point, terminal height, restitution, launch pose and duration can conflict. Ask which quantities are allowed to change. Treat the first-contact surface and number of bounces as discrete choices. Switching either one can cause a discontinuous change in the endpoint. [MIT, planning through contact](https://underactuated.mit.edu/contact.html)

## 2.5 Powered motion and force limits

Now put the same 2 kg mass on a **horizontal frictionless guide**. The guide supports gravity. A bidirectional actuator supplies at most 36 N along X. The object must travel $D=4$ m from rest to rest. These conditions deliberately differ from free flight. Put $a_{\max}=F_{\max}/m=18$ m/s².

### The fastest ideal move

The [bounded double integrator](https://underactuated.mit.edu/dp.html) has $\ddot x=u$, $|u|\le a_{\max}$. From rest, speed along the desired direction cannot exceed $a_{\max}t$. To be able to stop it also cannot exceed $a_{\max}(T-t)$. Integrating the smaller bound gives a triangle of area $a_{\max} T^2/4$. Full acceleration then full braking attains this bound,

$$
D\le a_{\max} T^2/4,\quad T_{\min}=2\sqrt{D/a_{\max}},\quad
v_{\rm peak}=\sqrt{D a_{\max}}\ \text{at minimum time}.
$$

Here $T_{\min}=0.94281$ s. Exactly one second is possible using $\pm 16$ m/s², or $\pm32$ N, switching at 0.5 s. Instant changes of force are allowed in this idealization. A speed ceiling V clips the triangle into a trapezoid when $D>V^2/a_{\max}$. Accelerating and braking each take $V/a_{\max}$ and together use $V^2/a_{\max}$ distance. Adding cruise gives $T_{\min}=D/V+V/a_{\max}$. With V = 4 m/s it becomes 1.22222 s. A jerk limit, ramp time, friction or a restricted thrust direction changes the reachable set. [Modern Robotics, point-to-point time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/)

### A smoother reference

A path says where to go. A time scaling says when to visit each point. Let $s=t/T$ on $[0,1]$. A quintic with zero endpoint velocity and acceleration is

$$
p(s)=10s^3-15s^4+6s^5,\qquad x_d=Dp(s).
$$

To derive it, start with a general degree-five polynomial. The first three coefficients vanish at the start. At the end the remaining coefficients satisfy $c_3+c_4+c_5=1$, $3c_3+4c_4+5c_5=0$, $6c_3+12c_4+20c_5=0$. Solving gives the coefficients above. Applying the chain rule,

$$
v_d=\frac{30D}{T}s^2(1-s)^2,\qquad
a_d=\frac{60D}{T^2}s(1-s)(1-2s).
$$

Velocity peaks at $s=1/2$. Extrema of acceleration occur at $1-6s+6s^2=0$, so $s=(3\pm\sqrt3)/6$. Substitute them to obtain

$$
v_{\max,\rm ref}=\frac{15D}{8T},\qquad
|a|_{\max,\rm ref}=\frac{10D}{\sqrt3\,T^2}.
$$

For 1 s, this requires 46.188 N. The actuator cannot track **this curve** although another feasible curve exists. The shortest allowed duration for this family under the force limit alone is $\sqrt{10mD/(\sqrt3 F_{\max})}=1.13270$ s. At 1.25 s it requires only 29.560 N, leaving some margin for feedback. Doubling duration halves speeds and quarters acceleration for the same normalized path. Zero acceleration at the endpoints does not imply zero jerk there. For jerk-limited drives, use an appropriate S-curve. [Modern Robotics, paths](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-1-of-2/) and [time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/)

![Required quintic actuator force and the two force limits](figures/force.svg)

A curved path $\mathbf c(p)$ also consumes acceleration in turning. By the chain rule $\mathbf a=\mathbf c'(p)\ddot p+\mathbf c''(p)\dot p^2$. Constant path speed still needs a normal force through a bend. For a free-flying thruster with no support the required vector is $m(\mathbf a_d-\mathbf g)-\mathbf F_{\rm other}$. Apply the **vector** thrust limit and allowed directions. A horizontal guide's force test cannot certify a drone.

## 2.6 Feedback gives the reference physical consequences

Let a controllable point obey $m\ddot{\mathbf x}=\mathbf F_{\rm cmd}+\mathbf F_{\rm env}$. Choose position error $\mathbf e=\mathbf x_d-\mathbf x$ and measured velocity error $\dot{\mathbf e}=\mathbf v_d-\mathbf v$. For a fully actuated mass use

$$
\mathbf F_{\rm raw}=m(\mathbf a_d+2\zeta\omega_n\dot{\mathbf e}+\omega_n^2\mathbf e)
-\widehat{\mathbf F}_{\rm env}.
$$

Apply the physical limits to obtain $\mathbf F_{\rm cmd}$. For an isotropic limit and a nonzero raw force multiply by $\min(1,F_{\max}/\|\mathbf F_{\rm raw}\|)$. A component-wise clamp instead describes a box of available forces. If the environment estimate is correct and the command is unsaturated, substitution yields

$$
\ddot{\mathbf e}+2\zeta\omega_n\dot{\mathbf e}+\omega_n^2\mathbf e=0.
$$

This is a point-mass adaptation of [PD control with torque inputs](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-1-of-3/) and [model-based feedforward](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-3-of-3/). The reference acceleration anticipates required force. Position feedback pulls towards the path. Velocity feedback damps relative motion. For a vertical hold with gravity the compensation term supplies $+mg$. Avoid cancelling an external push that the artist actually wants the viewer to see.

- $\omega_n$ sets response speed in rad/s. The position and velocity gains are $k=m\omega_n^2$ N/m and $c=2m\zeta\omega_n$ N s/m.
- $\zeta=1$ is critical damping for this linear continuous system. With zero initial error velocity and a fixed target the error ratio is $(1+\omega_n t)e^{-\omega_n t}$. It tends to zero asymptotically. With nonzero initial speed even critical damping can cross the target.
- Unknown constant bias $\mathbf F_b=\mathbf F_{\rm env}-\widehat{\mathbf F}_{\rm env}$ leaves steady error $-\mathbf F_b/(m\omega_n^2)$ in this model. Correct the estimate or consider integral action with a saturation policy.
- In the [rail comparison](10-case-study.md) $\omega_n=10$ and $\zeta=1$, giving $k=200$ and $c=40$. An opposing 2 N s kick changes velocity by −1 m/s. At a 1.25 s deadline the controller brings the error below 3 mm. Check hold and velocity too. Sampling and clipping change the continuous solution.

A passive projectile cannot use this control after release unless another physical interaction is introduced. Label any invisible correction as an animation aid and chart its peak force and work.

## 2.7 When the launch equation stops working

With wind or pose-dependent drag use **shooting**. Guess launch parameters, simulate, measure miss, then update the guess. [MIT, direct shooting and direct transcription](https://underactuated.mit.edu/trajopt.html) explains the general method. The [wind case study](10-case-study.md) solves a three-variable root by Newton's method, following the [vector linearization used in numerical inverse kinematics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/6-2-numerical-inverse-kinematics-part-1-of-2/) and [finite-difference Jacobian construction](https://fncbook.com/python/quasinewton/).

Let $\mathbf r(\mathbf u)=\mathbf x_N(\mathbf u)-\mathbf B$ where $\mathbf u=\mathbf v_0$ and the fixed-duration simulation returns $\mathbf x_N$. Define

$$
J_{:j}\simeq\frac{\mathbf r(\mathbf u+\delta\mathbf e_j)-\mathbf r(\mathbf u-\delta\mathbf e_j)}{2\delta},
\quad J\Delta\mathbf u=-\mathbf r,\quad
\mathbf u_{\rm next}=\mathbf u+\alpha\Delta\mathbf u.
$$

Here $J$ is a Jacobian measured in seconds, distinct from the impulse vector in section 2.2. Each column says how the endpoint changes if we increase one release component. With gravity only $J=T E$, where $E$ is identity. In the wind case $\delta=10^{-4}$ m/s, $\alpha$ starts at one and is halved until the norm decreases. Recreate **identical** initial state, wind seed and collision settings on each trial. Check different perturbations. Too-small changes amplify roundoff, while too-large ones sample different contact modes. Stop on tolerance, lack of progress, poor conditioning or evaluation budget. Record the reason.

When the requested end state has more components than controls, stack residuals **scaled by their respective tolerances**. A 1 cm miss and 1 rad rotation error cannot be directly added as interchangeable measurements. A possible design objective is

$$
\min_{x_k,u_k}\ \frac{\|\mathbf x_N-\mathbf B\|^2}{\epsilon_x^2}+
\frac{\|\mathbf v_N-\mathbf v_B\|^2}{\epsilon_v^2}+
\lambda\sum_{k=0}^{N-1}\frac{h}{T}\frac{\|u_k\|^2}{U^2},
\quad x_{k+1}=f_h(x_k,u_k),
$$

where $x_k$ in the constraint denotes the **full state**, $U$ a control scale, and $\lambda$ an editorial choice. Fix $x_0=x_{\rm start}$, or explicitly bound the release components the artist allows the solver to change while holding the initial pose fixed. Use positive scales. Effort squared is a regularizer, distinct from mechanical work. Enforce hard limits separately, including obstacles and timing. For bounded smooth least squares, a [trust region](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.least_squares.html) limits the update to a neighbourhood where the local approximation is informative. General path inequalities need a corresponding constrained method.

| Method | What the solver chooses | Best first use | Main caveat |
|---|---|---|---|
| Analytic inversion | Release, duration or peak | Known acceleration | Needs a valid simplified model |
| Shooting | Initial controls or a short control sequence | Smooth wind, drag or a known contact sequence | Sensitivity can collapse or jump at a grazing hit |
| Multiple shooting | Intermediate states and controls, with segment matching constraints | Longer unstable motions | More unknowns and continuity constraints |
| Direct transcription or collocation | Sampled states and controls constrained by discrete dynamics or polynomial defects | Limited actuators, waypoints, obstacle corridors | Replay against the actual integrator and check between samples |
| Receding horizon control | Updated finite plan from the latest state, execute the first part | Live moving targets and changing forecasts | Needs a per-update budget and safe fallback |
| Contact schedule search | Discrete event order followed by a continuous solve | One bounce, grip, release, catch | Many possible modes and local solutions |

For these families see [Tedrake on trajectory optimization](https://underactuated.mit.edu/trajopt.html) and [hybrid planning](https://underactuated.mit.edu/contact.html). A failed local search is **unresolved**. Only a bound or a proof under the specified model justifies **infeasible**. An invalid mesh, interrupted run or failed export is a different status again. The [feasibility analysis](09-design.md) explains what each kind of evidence can establish.

For a deeper comparison of what different optimality criteria select, see [minimum effort, minimum jerk and force-limited motion](12-motion-selection.md).

[Next, how to simulate between samples](03-simulation.md)
