# 46 · How to solve the whole arm in one physical timestep

[Master guide](README.md) · [Loaded arm geometry](14-arm.md) · [Physical condition](16-condition.md) · [Animator's shot](25-arm-workflow.md) · [General dynamics](27-solver.md) · [Numerical example](47-arm-step.md)

**In one physical step the unknowns include the new joint velocities, how far the muscle fibres and tendons stretch, and the impulses at active contacts and stops.** They must agree. A muscle turns the elbow, which changes the hand's load on the environment. The resulting reaction changes elbow speed, which changes tendon stretch and hence the muscle's transmitted force. The equations close that loop. Updating one bone at a time without revisiting the others generally leaves the loop open.

The design below is a proposed independent CPU reference for [the in-house solver trial](43-own-solver.md). It combines established mechanics with explicit numerical and artistic choices. It is a specification for testing. Neither the chosen gains nor the simplified active muscle represent a measured human. [Chapter 47](47-arm-step.md) substitutes numbers into these equations, checks an independent solution and identifies a timestep large enough to give the wrong friction decision.

## 46.1 Start at the animator's two keys

Use the same shoulder fixed at $S=(0,1.40)$ m, hand marker moving from $A=(0.35,1.10)$ m to $B=(0.55,1.40)$ m in one second, and a level hand carrying a rigidly attached 1 kg point payload. Forward is $x$ and up is $z$. Measure relative shoulder, elbow and wrist angles $q=(q_s,q_e,q_w)^\mathsf T$ in radians. Positive rotation turns forward toward up. Let $v=\dot q$. The shoulder mount can transmit forces to the world. A floating torso needs extra coordinates and support contacts.

During the approach, a possible reference uses $s=t/T$ and $f(s)=10s^3-15s^4+6s^5$ for $0\le s\le1$, so $H_d=A+(B-A)f(s)$. The level hand gives $\phi_d=0$. Differentiate using seconds, then use the chosen elbow branch to obtain $q_d,v_d,\dot v_d$ as in [chapter 14](14-arm.md). The hold phase keeps the target at B. This is a smooth choice of timing from [Modern Robotics on time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/).

| Time or event | Information available to the planner | What the physical step must decide |
|---|---|---|
| At A | Initial pose, intended rest, known payload | Is the initial preload consistent with equilibrium? Will an unprepared arm drop before moving? |
| A quarter of the way through the one-second clock | Reference elbow moment about 6.678 N m in the gravity-loaded ideal reach | Can the current activation and tendon state deliver it now? |
| Same progress in a half-second version | Reference elbow moment about 9.302 N m against an illustrative 8 N m limit | How far does the movement fall short under actual effort? Is a retime or another support permitted? |
| Approaching B | Final target, orientation preference, any expected supporting surface | Does the gap actually close, at what speed and with which reaction? |
| After arrival | A capacity or load change can occur while all pose keys remain constant | Does the hand slip, sag, rotate, rest against a stop or require a larger movement? |

The [animator workflow](25-arm-workflow.md) supplies the original shot. For the new numerical test we add an explicitly identified shelf and a downward disturbance during the hold. During the approach, omit that support or use a finite surface that cannot obstruct the incoming path. An infinite floor already at the height of B would intersect the original position A.

### What survives from the last accepted step?

- **Kinematics and mass.** Current $q,v$, physical time, model revision, inertial properties, joint frames, active limits and payload ownership.
- **Actuation.** Excitation schedule, activation, fibre lengths, tendon state, available force scale, motor bounds and any delays.
- **Condition.** Permanent set, damage, fatigue, break flags, altered connectivity and any released parts.
- **Interaction.** Contact geometry and identities, prescribed surface motion, grip state, friction data and previously accepted impulses for an optional initial guess.
- **Decisions.** Controller memory, authorized supports, planned phase, time-stamped external input and which events have already occurred.

A checkpoint must reconstruct all facts that influence the future. A key at B does not imply equilibrium. If starting from a held pose, solve static joint balance, activation and series lengths first, or deliberately simulate the transient into it. See [replay and migration](42-continuity.md).

## 46.2 Derive the geometry once and reuse it for movement and force

For rod lengths $l=(0.30,0.25,0.10)$ m and absolute angles $\theta_i=\sum_{j\le i}q_j$, define $d_i=l_i(\cos\theta_i,\sin\theta_i)^\mathsf T$. Then $E=S+d_1$, $W=E+d_2$, $H=W+d_3$. A joint rotation changes every downstream point $P$ about its pivot $O_j$. Differentiating the rotation gives the column

$$
J_{P,j}=\frac{\partial P}{\partial q_j}
=\begin{bmatrix}-(P_z-O_{j,z})\\P_x-O_{j,x}\end{bmatrix}
$$

for an upstream joint and zero otherwise. Pivot order is $S,E,W$. Hence $\dot P=J_P v$ and $\ddot P=J_P\dot v+\dot J_P v$. The absolute angular velocity of the hand is $[1,1,1]v$. A stationary wrist joint angle does not imply a stationary hand orientation.

The power delivered by a point force $F$ is $F^\mathsf T J_Pv$. Writing this as $\tau^\mathsf Tv$ gives $\tau=J_P^\mathsf TF$. A free couple $m$ applied to the hand adds $[1,1,1]^\mathsf T m$. Use the actual point of application. Moving a force to another point requires its corresponding moment. See [Modern Robotics on open-chain statics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/).

**One force is transmitted once.** A downward hand force contributes to three generalized rows through the same Jacobian. The three torque entries describe its effect under three independent joint variations. They are not three separate physical forces. A physical grip between a free prop and a hand has opposite entries for both participants. A rigidly attached payload already included in the arm's mass matrix must not appear a second time as a separate downward weight.

## 46.3 Build inertia, gravity and velocity-dependent loads

Let $P_i$ be a mass centre, $J_i$ its translation Jacobian and $s_i$ the row selecting the segment's angular velocity. The three rod rows are $[1,0,0]$, $[1,1,0]$ and $[1,1,1]$. For the point payload use $P_i=H$ and zero intrinsic inertia. With $I_i=m_i l_i^2/12$ for each slender uniform rod, the kinetic energy is

$$
\mathcal T=\frac12\sum_i\left(m_i\lVert J_i v\rVert^2+I_i(s_i v)^2\right)
=\frac12 v^\mathsf T Mv,\quad
M=\sum_i\left(m_iJ_i^\mathsf TJ_i+I_i s_i^\mathsf Ts_i\right).
$$

Potential energy is $U_g=\sum_i m_i gP_{i,z}$ with $g=9.81$ m/s². Use $G=\nabla_q U_g$ on the left of the equation. Actual gravity torque is $-G$. For these planar links with constant angular rows and constant inertias, the velocity-dependent term is $c=\sum_i m_iJ_i^\mathsf T\dot J_i v$. To see this, project each centre's inertial force $m_i(J_i\dot v+\dot J_i v)$ into joint coordinates and add the rotational term $s_i^\mathsf T I_i s_i\dot v$. Equivalently compute the bias by inverse dynamics with zero joint acceleration. Use full spatial dynamics in 3D, including gyroscopic terms. [OpenStax on rod inertia](https://openstax.org/books/university-physics-volume-1/pages/10-5-calculating-moments-of-inertia) · [MIT multibody dynamics](https://underactuated.mit.edu/multibody.html).

For the planar arm with ideal hinges,

$$
M(q)\dot v+c(q,v)+G(q)
=R(q)T+\tau_{\rm motor}+\tau_{\rm joint}+\tau_{\rm ext}+J_c^\mathsf T\lambda .
$$

Here $T$ contains tensile forces in N. $R$ maps them to joint moments. $\tau_{\rm motor}$ includes only separately modelled drives. $\tau_{\rm joint}$ describes independent passive structures. $\tau_{\rm ext}$ contains known external loads. $J_c$ and $\lambda$ represent unknown support, limit and grip reactions. All terms in this equation are joint moments in N m. Off-diagonal entries in $M$ mean that changing the wrist force generally changes shoulder and elbow accelerations.

**Why there are no extra hinge forces in this equation.** The three relative rotations already enforce common endpoints and fixed link lengths exactly. Ideal hinge reactions do no work in the allowed variations and have been eliminated. They can still be large. Recover them afterwards by balancing forces and moments on each segment, working inward from the hand, including tendon attachment forces. A zero hinge motor command never establishes zero joint load. See [constrained dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-7-constrained-dynamics/) and [joint demand](15-demand.md).

## 46.4 Choose the command before calling it a force

[Chapter 48](48-muscle-planner.md) derives commands over an entire horizon. [Section 49.9](49-planned-reach.md) inverts the discrete transition used here for a specified arm trajectory.

A possible tracking request in free motion is

$$
\tau_d=M(q)\dot v_d+c(q,v)+G(q)
+K_p(q_d-q)+K_d(v_d-v)-\hat\tau_{\rm ext}-\hat\tau_{\rm joint}.
$$

This is a local inverse-dynamics feedforward and joint feedback choice. The hats are estimates used to select drive, not forces to subtract from the physical environment. In forward dynamics the actual external and passive terms still act. The controller may compensate an observed load or leave a surprise uncompensated until the next observation. [Modern Robotics on computed torque](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-3-of-3/) describes related designs. The equation above is our particular request.

Do not also inject $\tau_d$ directly after the muscles or bounded motors have tried to deliver it. Count each physical actuator once. If one servo combines feedforward and feedback, enforce its cap on the combined output. [Drake's PD actuator documentation](https://drake.mit.edu/doxygen_cxx/classdrake_1_1multibody_1_1_multibody_plant.html) describes a coupled bounded formulation. When a hand pushes against a known surface, use the chosen target in the controlled tangential directions and a force or compliance objective in the normal direction. Demanding exact penetration and exact force simultaneously can be inconsistent.

### How much should each muscle contribute?

For frictionless, work-consistent routing, length $\ell_i(q)$ and positive tension $T_i$ give

$$
R_{ji}=-\frac{\partial\ell_i}{\partial q_j},\qquad
\dot\ell=-R^\mathsf Tv,\qquad
\tau_{\rm muscle}=RT,\qquad
v^\mathsf{T} R\,T=-\dot\ell^\mathsf{T} T .
$$

A positive moment arm means positive joint rotation shortens that path. The sign follows from the cable pulling against lengthening. A path crossing several joints contributes one tension through a whole column of $R$. Sliding guides, independently moving anchors and dissipative routing need additional power terms. [Sherman, Seth and Delp](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) give the assumptions behind the tendon-excursion relationship.

A shoulder pair with opposite 0.05 m leverage gives $\tau_s=0.05(T_+-T_-)$. The demand 13.32525 N m fixes only $T_+-T_-=266.505$ N. With 10 N opposing preload, $T_+=276.505$ N. With 20 N opposition, $T_+=286.505$ N. If both pairs are feasible, net joint torque cannot determine which one the artist intended. A separate bracing preference, antagonist minimum or effort criterion selects the distribution.

For an underdetermined character one possible outer decision is

$$
\min_{u,\eta}\ \lVert W_\tau\eta\rVert^2+
\lVert W_u(u-u_{\rm previous})\rVert^2,\qquad
R\widehat T^+(u)+\widehat\tau_{\rm motor}^+(u)+\eta=\tau_d .
$$

$u$ collects admissible commands. $\eta$ is an explicit unfulfilled torque request. The weights set scales and priorities. Enforce excitation, rate, preload and actuator limits. The predictions must account for activation history and current muscle lengths. For fixed linear maps this can reduce to a quadratic program. A nonlinear tendon or a changing support can require re-evaluation or a trajectory-level search. This is a **proposal for selecting commands**. The forward step uses the transmitted forces, and the residual is diagnostic. The residual is never a hidden motor.

## 46.5 Activation, fibre length and tendon extension

For a simple bounded command $0\le u\le1$ and held time constant $\tau_a>0$, the activation state obeys

$$
\dot a=(u-a)/\tau_a,\qquad
a^+=u+(a_k-u)e^{-h/\tau_a}.
$$

The second expression is exact over duration $h$ under the stated assumptions. It does not mean the endpoint force acted for the entire interval. If an integrator needs the average activation, integrating the same exponential gives $\bar a=u+(a_k-u)(\tau_a/h)(1-e^{-h/\tau_a})$. Nonlinear force laws generally require more than substituting $\bar a$. [OpenSim activation dynamics](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090590/First-Order%20Activation%20Dynamics) include additional physiological choices. Here we intentionally use a constant-time illustrative model.

Distinguish the command $u$, activation $a$, available active-force scale $F_{\max}$, active pull $F_a$, total fibre-side force and transmitted tendon tension. A simple actuator may define $F_a=aF_{\max}$. A force-length-velocity model also scales that quantity by functions of fibre length and speed. Tension in passive elastic or viscous elements can persist after active drive is lost. If the production requires a cap on **total transmitted tension**, define its physical limiter or failure law separately.

### Why the force of a fibre and a series tendon cannot be added

Consider the unpennated massless junction approximation in the taut regime. Write the route length $\ell=x+y$ as a fibre length $x$ and tendon length $y$. With positive speed for lengthening, a fibre-side law $F_f$ and tendon law $F_t$ must satisfy

$$
F_f(x^+,(x^+-x_k)/h,a^+,z_f)=
F_t(y^+,(y^+-y_k)/h,z_t)=T^+,\qquad
y^+=\ell(q^+)-x^+ .
$$

Both sides pull on the same massless junction with opposite directions. Solve their equality. A parallel spring across the entire joint instead adds a separate moment. The distinction changes both strength and dynamic stiffness. Pennation requires projecting length and force with consistent geometry. A massive internal junction would have its own momentum. See [Millard et al. on equilibrium and damped muscle models](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) and [van den Bogert, Blana and Heinrich on implicit musculoskeletal dynamics](https://pmc.ncbi.nlm.nih.gov/articles/PMC3217276/).

### Eliminate a local unknown without disconnecting the muscle

On a smooth branch, hold history and the command fixed. Differentiate the two endpoint force laws, including the velocity dependence of the backward difference. Let

$$
A_f=\frac{\partial F_f}{\partial x}+\frac1h\frac{\partial F_f}{\partial\dot x},\qquad
B_t=\frac{\partial F_t}{\partial y}+\frac1h\frac{\partial F_t}{\partial\dot y}.
$$

Both have units N/m. With force balance already satisfied, $A_f\,dx=B_t(d\ell-dx)$ for a small length perturbation at fixed activation. Therefore

$$
dx=\frac{B_t}{A_f+B_t}\,d\ell,\qquad
dT=\underbrace{\frac{A_fB_t}{A_f+B_t}}_{\kappa_h}\,d\ell.
$$

If the active term independently changes by $dF_a$, then $(A_f+B_t)dx=B_t d\ell-dF_a$, and $dT=\kappa_h d\ell+\beta dF_a$ with $\beta=B_t/(A_f+B_t)$. If a trial has force residual $e=F_f-F_t$, the Newton correction at fixed activation is $(A_f+B_t)\Delta x=B_t\Delta\ell-e$. These are local eliminations of the equations above, derived here. When the sum is close to zero or the branch changes, the reduction is unreliable. Use a coupled nonlinear solution, a physical regularization justified by the model or a smaller interval.

$\kappa_h$ is a **one-step tangent**. It already includes the effect of the specified fibre and tendon damping. Adding the same damping again as a joint damper counts it twice. For constant moment arms the corresponding positive restoring tangent is $R\,\operatorname{diag}(\kappa_h)R^\mathsf T$. A two-joint muscle contributes cross terms even if the joint springs are diagonal. When routing varies, the full local restoring derivative for an individual length law also contains $T\nabla_q^2\ell$ since $\tau=-T\nabla_q\ell$. Its sign need not be positive. This expression assumes ordinary independent coordinates and length differences. Different speed discretizations need their own consistent derivative.

## 46.6 Put the coupled equations in one place

At fixed command and step length $h>0$, use a superscript $+$ for the accepted end of the interval. The following is the proposed first-order model for smooth loading and persistent contact. Freeze the inertia, bias and contact directions at the start for the first trial. Integrate the linear joint springs and the fibre–tendon response implicitly. For the three hinges, the unknowns must satisfy

$$
\begin{aligned}
0&=q^+-q_k-hv^+,\\
0&=M_k(v^+-v_k)+h(c_k+G_k)
-h(R_k T^++\tau_{\rm motor}^++\tau_{\rm joint}^++\tau_{\rm ext})-J_c^\mathsf T p,\\
0&=F_{f,i}^+-T_i^+,\qquad 0=F_{t,i}^+-T_i^+,\qquad
0=x_i^++y_i^+-\ell_i^+,\\
0&=\mathcal R_z(z^+,z_k,q^+,v^+,T^+,h).
\end{aligned}
$$

Use the contact, limit and friction conditions in §46.7 to finish the system. For fixed local routing $\ell^+=\ell_k-hR_k^\mathsf T v^+$. The final line denotes the chosen constitutive updates, such as a permanent set or damage rule. Activation can be evaluated in advance only when its inputs are independent of the unknown endpoint. If a controller or material law uses the unknown reaction in this same step, include its dependence in the equations or iterate to consistency.

$p$ is a constraint **impulse**, with units N s for a translational row or N m s for an angular row. All terms of the second line are angular impulses in the three hinge coordinates. The equivalent average reaction $p/h$ is useful for sustained loading. On an impact it depends on the averaging interval and does not identify the peak tissue force. See [Stewart and Trinkle on implicit time stepping](https://www.cse.lehigh.edu/~trink/Papers/STicra00.pdf) and [MIT on impacts and contact](https://underactuated.mit.edu/multibody.html).

### Reduce the smooth linear case to one velocity equation

Take separate joint elastic and damping matrices $K_j,D_j$ with fixed rest angles $q_0$,

$$
\tau_{\rm joint}^+=-K_j(q_k-q_0)-hK_jv^+-D_jv^+ .
$$

Let $\bar T$ be the force-balanced endpoint tendon tensions **if the total path lengths stay fixed** over this step, allowing activation and fibre redistribution. With constant routing and force tangents $\Lambda=\operatorname{diag}(\kappa_{h,i})$, the transmitted tensions are

$$
T^+=\bar T-h\Lambda R^\mathsf T v^+ .
$$

Substitution and collection of the unknown velocity gives

$$
\begin{aligned}
\mathcal A&=M_k+hD_j+h^2(K_j+R\Lambda R^\mathsf T),\\
b&=M_kv_k+h\left[R\bar T+\tau_{\rm motor}+\tau_{\rm ext}
-c_k-G_k-K_j(q_k-q_0)\right],\\
\mathcal A v^+&=b+J_c^\mathsf T p .
\end{aligned}
$$

Only drives independent of $v^+$ stay on the right as known values. If a drive is implicit, add its correct tangent and constant part. A saturated drive needs the relevant branch. Angle and speed feedback in a moving active servo require its commanded target position and speed as well as a cap. This particular discretization evaluates spring position at the new pose. [Tan, Liu and Turk's stable PD](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf) uses a different prediction for position, so its scalar denominator should not be substituted here.

For positive inertia, nonnegative damping and stiffness and the fixed-route positive-tangent case, $\mathcal A$ is symmetric positive definite. Its terms all have units of rotational inertia for these coordinates. This permits factoring it once for several force and contact directions on the same trial. [Castro, Permenter and Han, equations 15–18](https://arxiv.org/pdf/2110.10107#page=4) derive a related linearized momentum operator. We adopt this mechanical idea while specifying our own contact branches. Their complete contact model is a separate choice.

**Why the free prediction and contact correction must share this matrix.** Rearranging gives $v^+=v^*+\mathcal A^{-1}J_c^\mathsf T p$, where $\mathcal A v^*=b$. The correction changes the velocity seen by every damper and the displacement of every implicit spring. Substituting the bare $M^{-1}$ here would respond as if those elements were absent during the correction. The final velocity would generally fail the very momentum equation used to generate it. In practice solve linear systems with $\mathcal A$ rather than forming an explicit inverse.

## 46.7 Decide which constraints actually carry loads

The arm may be close to a shelf, a joint stop and a handle at the same time. First express each possible restriction as a row acting on velocity. A contact normal points toward permitted separation.

| Restriction | Gap or error | Row and motion target |
|---|---|---|
| Fixed horizontal shelf | $g=H_z-z_{\rm shelf}$ | $J_n=J_{H,z}$, positive upward |
| Vertical wall ahead | $g=x_{\rm wall}-H_x$ | $J_n=-J_{H,x}$, positive away from the wall |
| Joint lower stop | $g=q_j-q_{\min}$ | $+e_j^\mathsf T$, positive when opening |
| Joint upper stop | $g=q_{\max}-q_j$ | $-e_j^\mathsf T$, positive when opening |
| Fixed hand angle | $e=q_s+q_e+q_w-\phi_d$ | $[1,1,1]$, bilateral only for a declared physical lock. An ordinary preferred angle uses a bounded drive |
| Hand against a moving prop | Difference of contact-point velocities | Opposite Jacobian blocks on the hand and prop. Include prop inertia in the coupled system |

$e_j$ is a coordinate unit vector. Write $u=J_c v+u_0$ for relative row velocity, with $u_0$ the known contribution of prescribed boundaries. Define $Y$ by $\mathcal A Y=J_c^\mathsf T$. Then

$$
W=J_cY,\qquad u^*=J_c v^*+u_0,\qquad u^+=u^*+Wp .
$$

$W$ is the constraint-space mobility. Its off-diagonal entries quantify how an impulse in one direction changes other relative velocities. This makes the interactions simultaneous even when the solution is written in stages.

**Bilateral constraint.** For a physically locked grip with target row velocity $u_{\rm goal}$, solve $Wp=u_{\rm goal}-u^*$ on those rows including other active impulses. A numerical correction of an existing position error might choose a relative target $-\alpha e/h$ when desired boundary velocity is already included in $u_0$. Specify and test $\alpha$, its bounds and the work introduced. If the grip is force-limited, a solution requiring too much reaction must trigger slip, release or a declared assist. Redundant rows may leave individual impulses undetermined even when the velocity is unique.

**Unilateral constraint.** For a frictionless, non-bouncing support with a first-order predicted gap, require

$$
0\le p_n\ \perp\ g_k/h+u_n^+\ge0 .
$$

The perpendicular symbol means the two quantities multiply to zero. At touching distance, an open contact has zero impulse and nonnegative separating speed. A loaded contact enforces zero normal speed. With a positive starting gap the object may approach. The bound allows it to use that gap. If a positive gap closes in the middle of a step and event timing matters, split the step as in §46.8. Do not interpret an initial penetration as the physical energy of a collision.

**Friction.** In the planar test with one tangent, use a common static and sliding coefficient $\mu$. First try $u_n^+=u_t^+=0$ at a touching contact. Accept only when $p_n\ge0$ and $-\mu p_n\le p_t\le\mu p_n$. On a sliding branch use

$$
p_t=-\mu p_n\operatorname{sign}(u_t^+).
$$

Solve for $p_n$ again with this relationship and verify the resulting slip direction. Clamping one previously computed tangential impulse without revisiting the normal can violate normal balance. For 3D with isotropic friction use a two-component tangent and the Euclidean disk. Sliding traction opposes relative slip. An anisotropic material needs its own law.

**How to solve a small group.** For a few possible contacts, test a candidate set of active equalities, normal contacts and sticking or sliding states. Solve their common linear equations, reject a tensile normal, an open row with closing violation, a friction violation or a stop with the wrong sign, then revise the set. Include previously inactive limits in every final check. The [wrist example](47-arm-step.md) has a stop that appears unnecessary in free motion and becomes necessary after support is applied. Larger groups require a suitable complementarity or nonlinear method. Do not equate an arbitrary minimization over a friction cone with the exact simultaneous Signorini and Coulomb laws. [Le Lidec et al., sections on contact models and relaxations](https://arxiv.org/pdf/2304.06372) explain the distinction. Nonuniqueness or poor conditioning can require measured compliance or a declared load-sharing choice.

### One block system for a proposed set of locks and sticking contacts

In a small trial with independent active rows $J_a$ and required generalized row speeds $r_a$, the same velocity and impulse problem can be written directly as

$$
\begin{bmatrix}
\mathcal A&-J_a^\mathsf T\\
-J_a&0
\end{bmatrix}
\begin{bmatrix}v^+\\p_a\end{bmatrix}
=\begin{bmatrix}b\\-r_a\end{bmatrix}.
$$

Here $r_a$ includes known boundary motion and any chosen gap correction. The first row is momentum balance. The second imposes $J_a v^+=r_a$. Eliminating $v^+$ gives exactly the smaller system $J_a\mathcal A^{-1}J_a^\mathsf T p_a=r_a-J_a v^*$. Both routes give the same physical trial. This symmetric block form is generally indefinite. Positive definiteness of $\mathcal A$ alone does not make the full matrix positive definite. Redundant constraints can make it singular. A sliding contact has a different relationship between normal and tangential force, so its tangential row must not remain a zero-speed lock.

For the three-joint arm, a sticking point on a shelf has two independent translational rows, leaving one instantaneous motion. A physical orientation lock can remove the last one if its row is independent. In that case the links may be stationary while fibre lengths, tendon extension, activation and reactions evolve. A requested level hand with limited motors cannot be silently promoted to that lock.

## 46.8 What changes at a discontinuity?

| Event | What changes immediately | What must still be resolved |
|---|---|---|
| Keyed reduction of active strength | Available active force scale | Existing elastic strain, velocities and updated muscle equilibrium. A finite force change alone is not a momentum impulse |
| Cable becomes slack | A tension-only path cannot push | Release tension, update internal fibre state under the specified slack law, locate retensioning |
| Yield begins | Unloaded length or another history variable changes | Recompute restoring force and tangent on the loading branch, retain the set on unloading |
| Grip slips or releases | Tangential sticking condition or closure removed | Recalculate all coupled contact impulses and the remaining support |
| Rupture | Selected load path becomes unavailable | Account for stored energy, fragment velocities, altered constraints and the next interval |
| Impact | A sufficiently short collision may be represented by a velocity jump | Solve coupled impulse and friction conditions with the chosen restitution and mass model |

For the [one-way hardening strap](41-springs.md) with extension $\xi$, permanent set $p_{\rm set}$, elastic stiffness $k$, initial yield $F_y$ and hardening coefficient $H_p$, the trial update on a resolved loading segment is

$$
p_{\rm set}^{\rm trial}=\max\!\left(p_{\rm set,k},\frac{k\xi-F_y}{k+H_p}\right),\qquad
S=k\max(0,\xi-p_{\rm set}^{\rm trial}).
$$

The tangent is zero when slack, $k$ while elastic and $kH_p/(k+H_p)$ during further plastic flow. Substitute that branch into the tendon response before accepting the muscle and contact solution. If the strap in question is in series, use the tendon extension for this test. Total route extension includes the fibre. Damping and parallel paths need an explicit choice about the load measured for rupture. [Yaw's uniaxial derivation](https://people.wallawalla.edu/~louie.yaw/plasticitypublications/1DplasticityIsoKin.pdf) motivates the constitutive split. The threshold and failure rule belong to our fictional asset.

**Split when necessary.** If a predicted event lies within the interval, return to the last accepted state. Locate the earliest crossing using consistent intermediate evaluations. Advance to that time, apply the event once and solve the remainder. Simultaneous impacts on a shared body need a joint resolution. Under an ideal instantaneous impact finite smooth forces integrate to vanishing impulse over zero duration, so use physical inertia and the impact law for the jump. A compliant contact integrated over finite time requires its own force history. Do not also impose a second restitution impulse for energy already returned by that same compliant interaction. See [MIT on hybrid contact](https://underactuated.mit.edu/contact.html).

## 46.9 What must be recomputed before moving to the next step?

The reduced linear calculation is exact for the selected discrete linear branch. In a curved motion, pose-dependent Jacobians, routing, tendon equilibrium, contact normals, geometry and velocity biases can change. Two levels of correction are useful.

1. **Within one smooth branch**, assemble the nonlinear residual of the chosen discrete equations at the trial endpoint. A Newton correction solves $\mathcal R'(w)\Delta w=-\mathcal R(w)$ for the coupled unknown vector $w$. Re-evaluate forces and geometry at the corrected trial. Update activation, damage and set from the last accepted history on each trial. A single linearization is an approximation that must be identified. Do not update permanent damage on every solver iteration.
2. **Across branches**, check the inequalities and event order, change the candidate contact or material state where necessary and solve again. Reject trials that cross another event prematurely. If the solver fails to converge, reduce the interval or flag failure. A visually pleasing projected pose is insufficient evidence.

### Acceptance record

| Check | Measurement | Reason to reject or qualify the result |
|---|---|---|
| Mechanical balance | Vector difference between the two sides of the angular impulse equation, in N m s | Missing or duplicated loads, inconsistent implicit correction |
| Muscle consistency | Series length error in metres, fibre versus tendon force in N, activation and effort bounds | Cable push, lost preload, saturation bypass or infeasible activation |
| Constraints | Recomputed gaps, stop angles, closure errors, reaction signs, friction bound and slip direction | Penetration, tensile ground reaction, stick outside the friction range or wrong contact order |
| Energy | Kinetic and recoverable energy changes, prescribed work, active work, dissipation and numerical loss | Unaccounted energy gain or excessive attenuation |
| Time resolution | Compare equivalent states at the same physical time after dividing the interval | Correct algebra but a different slip, release, fracture or recoil result |
| Delivery | Reconstruct hand, prop, root and orientation from accepted poses in the receiving rig | A good physical result damaged by interpolation, blending or rest-frame conversion |

Use application-specific absolute and relative tolerances with the appropriate units. A row in radians and a row in metres do not share a meaningful raw error threshold. After acceptance commit the new physical state, irreversible events and updated controller memory. Record the actual output and reaction histories. The next step begins there. The target curve remains a request.

In standalone and [Blender](28-blender-host.md), a failed physical check can trigger a revised approach or a smaller offline step. [Godot and Unreal](29-game-hosts.md) playing the baked result receive the accepted bone motion. Live reaction requires the full state and timely observations. [Chapter 47](47-arm-step.md) follows a single physical interval and demonstrates why a small momentum residual alone cannot certify it.
