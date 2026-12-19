# 47 · A loaded hand on a shelf, solved one timestep at a time

[Master design](README.md) · [Original arm](14-arm.md) · [Arm controls](25-arm-workflow.md) · [Coupled derivation](46-coupled-step.md) · [Material model](41-springs.md) · [Solver trials](36-solver-trials.md)

**The revealing result is the wrist reversal.** During the first 4.167 ms of the example, the arm would start moving down if nothing supported it. The unconstrained numerical prediction gives a wrist speed of −0.28044 rad/s. The shelf prevents penetration. With enough friction the new wrist speed is +0.04530 rad/s. The marker stays stationary to first order even though the shoulder, wrist, muscle fibre and tendon all move.

These are calculated results for a specified linearized model, with an independent time refinement check in §§47.9–47.10. They are not an engine benchmark, clinical data or a prediction for an uncalibrated character. The single-step numbers deliberately expose a numerical error that a pose-only check would miss.

## 47.1 Freeze the shot exactly at the event

Use [the loaded reach](14-arm.md). The hand moved from $(0.35,1.10)$ m to $(0.55,1.40)$ m in one second and is holding at B. The authoring rate is 60 fps and the hold continues through frame 90. At frame 72, or 1.200 s after frame zero, start an illustrative physics interval $h=1/240$ s. Its endpoint is at 1.2041667 s, frame coordinate 72.25. There are four such nominal intervals per 60 fps display interval. Smaller intervals can be used internally.

**New supported variant.** Introduce a fixed, horizontal shelf touching the marked point at B, with zero initial reaction. It is available for the hold only. At the event, apply a persistent 10 N downward disturbance directly at that point and reduce the positive shoulder actuator's available active force scale from 300 to 270 N. Command full excitation. The original 1 kg payload is still attached. The extra 10 N is an externally applied force. It adds no inertia. The shelf can push upward and resist sliding. Its point contact cannot supply a free couple. There is no impact because the initial velocity is zero and the applied force is finite.

**What differs from the baseline.** [Chapter 25](25-arm-workflow.md) used an ideal bound on available cable tension and no shelf for the weakness example. The present calculation explicitly models the active source, fibre elasticity and viscosity, and a compliant series tendon on the positive shoulder path. Here 270 N limits the active source at full activation. Passive tension is separate. For an asset with a mechanical cap on transmitted force, add that cap as its own branch. The simple bound in the original shot is still a separate valid test.

| Item | Chosen value |
|---|---|
| Upper arm, forearm, hand | Uniform rods of lengths 0.30, 0.25, 0.10 m and masses 2.0, 1.0, 0.4 kg |
| Payload | 1 kg point mass rigidly attached at the marker |
| Initial joint velocity | $(0,0,0)$ rad/s |
| Gravity | 9.81 m/s² downward |
| Independent joint stiffnesses $K_j$ | Diagonal $(100,40,10)$ N m/rad, all resting at B |
| Independent joint damping $D_j$ | Diagonal $(2,0.8,0.2)$ N m s/rad |
| Shoulder routing | Positive and negative moment arms of magnitude $r=0.05$ m. The negative path holds 10 N |
| Positive shoulder fibre | Force $F_a+k_f\delta+c_f\dot\delta$ in the local operating range, $k_f=5{,}000$ N/m, $c_f=100$ N s/m |
| Positive shoulder tendon | Taut linear $k_t=20{,}000$ N/m, no tendon damping, no plastic update in this test |
| Other drives | Elbow and wrist apply their initial gravity-balancing moments for the interval. Caps 8 and 2 N m respectively |
| Activation | Constant time coefficient 0.040 s, excitation $u=1$ from the event |
| Shelf | Flat, fixed, normal upward, tangent forward. Baseline friction coefficient 0.30, no restitution |

Here $\delta$ is fibre displacement from its preloaded reference at B. The force law is a deliberately linear active source with a passive fibre spring and damper in parallel, connected in series with a tendon. It is only exercised near this operating point. Explicitly modelling one path keeps the calculation small enough to reproduce. For additional muscles, each actual series path contributes its own force balance and tangent as in [§46.5](46-coupled-step.md). Do not add ideal motors to joints already fully driven by those paths.

## 47.2 Geometry, Jacobian and mass matrix at B

Measure angle in radians internally. World forward is positive $x$, up positive $z$, and increasing angles rotate forward toward up. Use the positive elbow branch. The shoulder, elbow, wrist and hand marker positions **relative to the shoulder** are

$$
S=(0,0),\quad E=(23/90,-\sqrt2/9),\quad
W=(0.45,0),\quad H=(0.55,0)\ {\rm m}.
$$

These follow from the intersection of radii 0.30 and 0.25 m with wrist distance 0.45 m. The shoulder angle is the direction of $E$, the relative elbow angle is $\arccos(1/3)$ and the wrist cancels the other two to keep the hand level. Thus

$$
q_B=(-0.5512855984,\ 1.2309594173,\ -0.6796738189)^\mathsf T
$$

or approximately $(-31.58634^\circ,70.52878^\circ,-38.94244^\circ)$. The point Jacobian in **forward, up** order follows by rotating each pivot-to-marker vector through 90°.

$$
J_H=
\begin{bmatrix}0&-\sqrt2/9&0\\
11/20&53/180&1/10\end{bmatrix}.
$$

For the contact calculation below we deliberately use **normal, tangent** order. Put $J_n=(0.55,0.2944444444,0.10)$ and $J_t=(0,-0.1571348403,0)$. The first row measures upward speed, the second forward speed. At this pose only elbow velocity enters horizontal marker speed to first order. This is a geometric property of this pose. Never hard-code it as a general elbow rule.

### Assemble the matrix from lever arms

For any two affected pivots $O_j,O_k$, the dot product of the two rotated lever arms to a mass centre $P_i$ equals the dot product before rotation. Consequently

$$
M_{jk}=\sum_{i\ {\rm downstream\ of\ both}}
\left[m_i(P_i-O_j)\cdot(P_i-O_k)+I_i\right].
$$

Use midpoints for rod centres and $I_i=m_i l_i^2/12$. The payload has zero inertia about itself. The [rod inertia derivation](https://openstax.org/books/university-physics-volume-1/pages/10-5-calculating-moments-of-inertia) and [chapter 46](46-coupled-step.md) give the underlying kinetic energy. For instance, $M_{ww}=0.4(0.05)^2+0.4(0.10)^2/12+1(0.10)^2=0.0113333$ kg m². The cross term $M_{sw}$ is $0.4(0.50)(0.05)+0.4(0.10)^2/12+1(0.55)(0.10)=0.0653333$ kg m². Summing all contributions gives

$$
M=\frac1{6000}
\begin{bmatrix}
3592&1467&392\\1467&998&208\\392&208&68
\end{bmatrix}\ {\rm kg\,m^2}.
$$

The gravity-balancing moment about each hinge is $g\sum_i m_i(P_{i,x}-O_{j,x})$ for its downstream masses. For example the wrist balances $9.81[0.4(0.05)+1(0.10)]$. Together,

$$
G=(13.32525,\ 4.80145,\ 1.17720)^\mathsf T\ {\rm N\,m}.
$$

At rest the velocity bias is zero. The disturbance is $\tau_{\rm ext}=-10J_n^\mathsf T=(-5.5,-2.94444444,-1)^\mathsf T$ N m. The shelf reaction is unknown and is excluded from this disturbance. This work-consistent mapping follows [open-chain statics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/).

## 47.3 Prepare the internal state and change the command

Before the event the positive tension $T_0$ must satisfy $0.05(T_0-10)=13.32525$, giving $T_0=276.505$ N. Preload the series tendon by $T_0/k_t=13.82525$ mm. Set the fibre at $\delta=0$ with zero velocity, $a_0=T_0/300=0.92168333$ and original excitation equal to $a_0$. Set tendon slack length and fibre reference so that their lengths including this stretch sum to the route at B. The elbow and wrist motors exactly balance $G_e,G_w$. The independent joint springs are at rest. Initially the shelf is touching, unloaded.

At the event activation retains its value. The active source immediately changes to $270a_0=248.8545$ N in the chosen capacity model. An already stretched elastic tendon cannot freely jump to another length. The massless viscous fibre can change lengthening speed to balance it. Immediately after the event in this model, $\dot\delta=(276.505-248.8545)/100=0.276505$ m/s while the links are still at rest. This is an internal speed, not the wrist speed. The endpoint activation from the [held-input law](46-coupled-step.md) is

$$
a^+=1+(a_0-1)e^{-h/0.040}=0.9294308013,
\qquad F_a^+=270a^+=250.94631635\ {\rm N}.
$$

The expression for activation is exact for our constant-time law. Using the endpoint source throughout the force balance is backward-Euler quadrature. [OpenSim's activation discussion](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090590/First-Order%20Activation%20Dynamics) motivates the delay. [Millard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) describe more complete force and equilibrium models.

## 47.4 Solve the series force balance with motion still unknown

Positive shoulder rotation shortens the path, so $\Delta L=-rh v_s^+$. Fibre length change is $\delta$ during this first interval. Tendon length change is $\Delta L-\delta$. At the endpoint the two forces must be equal,

$$
\underbrace{F_a^++(k_f+c_f/h)\delta}_{\text{fibre side}}
=\underbrace{T_0+k_t(-rh v_s^+-\delta)}_{\text{tendon side}}
=T^+ .
$$

Solving the scalar equation gives

$$
\delta=\frac{T_0-F_a^+-k_t rh v_s^+}{k_f+c_f/h+k_t}.
$$

Introduce $A_f=5{,}000+100(240)=29{,}000$ N/m and $B_t=20{,}000$ N/m. Their one-step series tangent and the activation contribution are

$$
\kappa_h=\frac{A_fB_t}{A_f+B_t}=11{,}836.734694\ {\rm N/m},\qquad
\beta=\frac{B_t}{A_f+B_t}=\frac{20}{49}.
$$

Substitute the fibre displacement into the tendon force,

$$
T^+=\bar T-\kappa_h rhv_s^+,\qquad
\bar T=T_0+\beta(F_a^+-T_0)=266.07288423\ {\rm N}.
$$

**The unknown velocity is still present.** This is the key to coupling the muscle with contact. Freezing the tension at $\bar T$ would assume the route remained fixed. The positive shoulder torque contribution changes with velocity, introducing $r^2\kappa_h=29.59183673$ N m/rad into the effective stiffness. The fibre's 100 N s/m viscosity is already included. The separate joint damping models other structures.

As a consistency check the low-frequency series stiffness with this elastic tendon is $k_fk_t/(k_f+k_t)=4{,}000$ N/m. The higher one-step value reflects the fibre's resistance to rapid length change. It is not a new permanent property of the material.

## 47.5 Assemble the three joint equations

Let $e_s=(1,0,0)^\mathsf T$. Joint springs contribute $-hK_j v^+$ at this step because $q_k=q_B$. Joint damping gives $-D_jv^+$. After subtracting gravity the initially balanced elbow and wrist torques cancel their respective gravity entries. The remaining active shoulder term at fixed route is $r(\bar T-T_0)=-0.52160579$ N m. The equation becomes

$$
\begin{aligned}
\mathcal A&=M+hD_j+h^2(K_j+r^2\kappa_h e_s e_s^\mathsf T),\\
b&=h\left[e_s r(\bar T-T_0)-10J_n^\mathsf T\right],\\
\mathcal A v^+&=b+J_n^\mathsf T p_n+J_t^\mathsf T p_t .
\end{aligned}
$$

Substitution gives the following matrix in kg m² and angular impulse column in N m s.

$$
\mathcal A=
\begin{bmatrix}
0.6092498583&0.2445000000&0.0653333333\\
0.2445000000&0.1703611111&0.0346666667\\
0.0653333333&0.0346666667&0.0123402778
\end{bmatrix},
\qquad
b=\begin{bmatrix}
-0.0250900241\\-0.0122685185\\-0.0041666667
\end{bmatrix}.
$$

For example $\mathcal A_{ss}=3592/6000+2/240+(100+29.59183673)/240^2$. The off-diagonal inertial entries remain. A solver that independently divides each torque by its diagonal inertia would already be wrong in free space. [Castro et al.](https://arxiv.org/pdf/2110.10107#page=4) discuss the related implicit inertia terms. The specific matrix here follows from our chosen arm and series law.

### First prediction without a shelf

Solving $\mathcal A v^*=b$ gives

$$
v^*=(-0.012049934,\ 0.002346176,\ -0.280442507)^\mathsf T\ {\rm rad/s}.
$$

Thus $J_n v^*=-0.033980896$ m/s and $J_t v^*=-0.000368666$ m/s. The first-order vertical gap at the end would be $hJ_n v^*=-0.141587$ mm. The linearly predicted hand would go through the shelf. This is a trial result. Do not advance the production pose, record a contact failure or accumulate damage from it.


## 47.6 Determine the support and friction impulses together

Write $J=[J_n^\mathsf T,J_t^\mathsf T]^\mathsf T$ and $p=(p_n,p_t)^\mathsf T$. The two columns of $Y$ are the velocity changes per unit impulse. Solve $\mathcal A Y=J^\mathsf T$ and form $W=JY$. Numerically,

$$
Y=\begin{bmatrix}
0.04364994&0.61797014\\
0.14882565&-2.66954315\\
7.45436334&4.22762876
\end{bmatrix},\qquad
W=\begin{bmatrix}
0.81326469&-0.02338570\\
-0.02338570&0.41947824
\end{bmatrix}\ {\rm kg}^{-1}.
$$

So the two relative speeds satisfy

$$
\begin{bmatrix}u_n^+\\u_t^+\end{bmatrix}
=\begin{bmatrix}-0.033980896\\-0.000368666\end{bmatrix}+Wp,
\qquad v^+=v^*+Yp .
$$

At the touching shelf use $p_n\ge0,\ u_n^+\ge0,\ p_n u_n^+=0$. If there is no friction, $p_t=0$ and closing requires $p_n=-u_n^*/W_{nn}=0.041783316$ N s. That is 10.027996 N averaged over the interval. Normal motion stops, but the marker now slips backward at 0.001345798 m/s. **Even the vertical impulse has changed the horizontal speed** through $W_{tn}$. See [MIT's treatment of velocity constraints](https://underactuated.mit.edu/multibody.html) and [Le Lidec et al. on frictional contact laws](https://arxiv.org/pdf/2304.06372).

### Does the shelf have enough friction to stick?

Impose both velocities zero as a candidate. For $\Delta=W_{nn}W_{tt}-W_{nt}W_{tn}$, the two-equation solution is

$$
p_n=\frac{-W_{tt}u_n^*+W_{nt}u_t^*}{\Delta},\qquad
p_t=\frac{W_{tn}u_n^*-W_{nn}u_t^*}{\Delta}.
$$

This gives $p_n=0.041875719$ N s and $p_t=0.003213418$ N s. Both tests pass at $\mu=0.30$. The normal is compressive and the required ratio $|p_t|/p_n=0.076737$ is below 0.30. Equivalent step-average forces are **10.050173 N up and 0.771220 N forward**. No other upward support was added at the hand. The slightly larger reaction than the extra 10 N accounts for interacting link inertia and the changed shoulder drive.

| What the shelf can do | Shoulder speed, rad/s | Elbow speed, rad/s | Wrist speed, rad/s | Tendon tension at step end, N |
|---|---:|---:|---:|---:|
| Absent | −0.01204993 | +0.00234618 | −0.28044251 | 266.10260 |
| Resist penetration only | −0.01022609 | +0.00856461 | +0.03102551 | 266.09810 |
| Resist penetration and stick | −0.00823626 | 0 | +0.04529946 | 266.09319 |

For example the final wrist speed follows from $-0.28044251+7.45436334p_n+4.22762876p_t$. The upward reaction alone reverses the wrist. Adding static friction changes the shoulder and wrist again and removes the elbow's motion at this particular pose. The small change in transmitted tension between branches is a result of our chosen route and short interval. It was recomputed in each branch.

## 47.7 Recover the pose and internal forces, then check the answer

**Pose.** For the accepted sticking trial, $\Delta q=hv^+=(-0.00003431777,0,0.00018874773)^\mathsf T$ rad. The new relative angles in degrees are

$$
q^+=(-31.58830436^\circ,\ 70.52877937^\circ,\ -38.93162682^\circ)^\mathsf T .
$$

The hand's *absolute* rotation is the sum, a change of $+0.00015442996$ rad or $+0.00884819^\circ$. A sticking point constrains two translations in this plane. The hand can still rotate. To enforce orientation would require another physical interaction or an actuator capable of supplying the missing moment. Re-evaluating nonlinear forward kinematics gives marker drift of about $-1.46\times10^{-9}$ m forward and $-5.8\times10^{-14}$ m upward. First-order velocity closure does not guarantee exact finite-displacement closure.

**Length and force.** The total shoulder route lengthens by $-0.05\Delta q_s=0.00171589$ mm. From §47.4 the fibre lengthens by 0.52230615 mm. The tendon therefore **shortens** by 0.52059026 mm, leaving 13.30465974 mm of extension. The tiny route motion hides a much larger internal redistribution. Checking both sides separately,

$$
\begin{aligned}
F_f^+&=250.94631635+2.61153076+12.53534763=266.09319474\ {\rm N},\\
F_t^+&=20{,}000(0.013304659737)=266.09319474\ {\rm N}.
\end{aligned}
$$

The three fibre terms are active pull, parallel elastic force and viscous force. The transmitted shoulder moment after the antagonist is $0.05(266.09319474-10)=12.80465974$ N m. The separate joint springs and dampers supply $(0.01990431,0,-0.01094737)^\mathsf T$ N m. The elbow and wrist drives remain below their illustrative caps.

### Angular impulse check in the original physical equations

Construct $\tau_{\rm drive}^+=(12.80465974,4.80145,1.17720)^\mathsf T$ N m. The projected shelf impulse is $J^\mathsf T p=(0.0230316455,0.0118251329,0.0041875719)^\mathsf T$ N m s. Reinsert the actual drive, passive and external moments into

$$
M v^+=h(\tau_{\rm drive}^++\tau_{\rm joint}^+-G-10J_n^\mathsf T)+J^\mathsf T p.
$$

Both sides independently give $(-0.00197121266,-0.00044338558,-0.00002470879)^\mathsf T$ N m s to the displayed precision. This check uses the physical $M$. Using $\mathcal A$ here while retaining all the implicit force corrections on the right would count some of them twice.

### Energy check, with a separate account for numerical loss

For this fixed-geometry step let stored energy $E$ include kinetic energy, tendon energy, fibre spring energy and joint spring energy. Count gravity through its work. Write $e_t$ for tendon extension. All initial rates and joint and fibre spring deviations are zero. The shelf and disturbance do zero discrete work at a sticking marker. Elbow and wrist drive work cancel their respective gravity work. The remaining active-fibre, antagonist and gravity work is

$$
W_{\rm in}=-F_a^+\delta-(0.05\cdot10+G_s)\Delta q_s .
$$

The active element is being lengthened under tension, so it absorbs work in this step. With the same endpoint convention the physical viscous loss is

$$
D_{\rm visc}=c_f\delta^2/h+\Delta q^\mathsf T D_j\Delta q/h.
$$

To identify integration loss, multiply the momentum equation by $v^{+\mathsf T}$, substitute the common series force and use $a(a-b)=[a^2-b^2+(a-b)^2]/2$ on each linear storage term. For this interval the result is

$$
\begin{aligned}
D_{\rm step}&=\tfrac12 v^{+\mathsf T} Mv^+
+\tfrac12 k_t(\Delta e_t)^2+\tfrac12 k_f\delta^2
+\tfrac12\Delta q^\mathsf T K_j\Delta q,\\
\Delta E&=W_{\rm in}-D_{\rm visc}-D_{\rm step}.
\end{aligned}
$$

| Energy account | J |
|---|---:|
| Kinetic gain | +0.00000755807 |
| Tendon storage change, $k_t[(e_t^+)^2-e_{t,0}^2]/2$ | −0.14123566843 |
| Fibre and joint spring storage gain | +0.00068224630 |
| Total change in stored energy | −0.14054586406 |
| Active and external work remaining after cancellations | −0.13059635296 |
| Physical viscous loss | 0.00654956451 |
| Backward-Euler numerical loss | 0.00339994659 |

The two accounts agree within rounding. The last row measures a consequence of the integration rule in this linear test. It must not be interpreted as fatigue, damage or heat produced by the character. Moving supports, moving rest lengths, sliding, impacts, rupture, varying inertia or nonlinear material laws require their own work terms.

## 47.8 Change one physical condition at a time

### A slippery shelf

At $\mu=0.03$ the sticking solution requests more friction than is available. Try negative tangential slip. The tangential impulse points forward, $p_t=+\mu p_n$. Reapply the normal equation,

$$
p_n=\frac{-u_n^*}{W_{nn}+\mu W_{nt}}=0.0418193921\ {\rm N\,s},\qquad
p_t=0.0012545818\ {\rm N\,s}.
$$

The two speeds are now $u_n^+=0$, $u_t^+=-0.000820372$ m/s. The assumed direction is consistent. The joint speeds are $(-0.00944923,+0.00522081,+0.03659834)^\mathsf T$ rad/s. The end-of-step response slides back by about 0.00342 mm in the linear model. Reducing the previously calculated sticking friction without recomputing the normal would leave the normal speed nonzero.

### The hand lifts

Replace the extra downward force with 10 N **upward**. Leave the 1 kg payload in place. The free upward speed is now +0.03379116 m/s. Enforcing the normal equality alone would require $p_n=-0.04155002$ N s. The shelf cannot pull the hand downward. Set both shelf impulses to zero, accept separation and recheck for other constraints. A latched handle would require a different interaction model.

### A wrist stop that appears irrelevant until the shelf acts

Return to downward loading. Give the shelf zero friction and install an upper wrist stop at the held wrist angle for this test. The stop row is $J_L=(0,0,-1)$. The free prediction moves away from the stop at +0.28044251 rad/s in that row. The shelf-only solution instead moves into it. Include both reactions,

$$
\begin{bmatrix}
0.81326469&-7.45436334\\
-7.45436334&230.07643014
\end{bmatrix}
\begin{bmatrix}p_n\\p_L\end{bmatrix}
=-\begin{bmatrix}-0.03398090\\0.28044251\end{bmatrix}.
$$

The rows now mix translational and rotational quantities. $p_n=0.0435414564$ N s, $p_L=0.0001918116$ N m s. Both are positive. The implied average stop **torque** on the wrist is negative because its row points toward decreasing angle, $-p_L/h=-0.0460348$ N m. The average shelf force is 10.44995 N. Joint speeds are $(-0.00748791,+0.01398685,0)^\mathsf T$ rad/s. Locking only the wrist after solving the shelf would have violated the shelf constraint.

### An actuator fails

Dropping active capacity leaves a taut tendon and passive structures that can still carry load. A severed tendon removes a load path. A failed bone can remove rigidity itself. These require different state transitions. For a rupture inside the interval, find the crossing, account for energy and impulse, change connectivity and solve the remainder as in [§46.8](46-coupled-step.md). A load threshold cannot be inferred from a skin weight. The calculated shoulder moment alone also cannot give a material stress distribution without attachment geometry, section properties and a failure model. See [condition and failure](16-condition.md).

## 47.9 Two independent checks using the motion the shelf still allows

### Reduce the discrete step to a scalar

In the sticking trial $J_t v=0$ implies $v_e=0$. Then $J_n v=0$ implies $0.55v_s+0.10v_w=0$. So the only allowed instantaneous joint motion is a multiple of

$$
n=(1,0,-5.5)^\mathsf T .
$$

Write $v^+=n w$. Since $Jn=0$, multiplying the joint equation by $n^\mathsf T$ eliminates both unknown support impulses. The result is

$$
w=\frac{n^\mathsf T b}{n^\mathsf T\mathcal A n}
=\frac{-0.00217335745}{0.2638765944}
=-0.0082362646\ {\rm rad/s}.
$$

Thus $v_w^+=-5.5w=+0.0452994553$ rad/s. This verifies the three velocities without using the contact impulse calculation. It does **not** establish that sticking is feasible. The reactions still have to satisfy the friction and compression tests. See [Lynch and Park on eliminating constraint forces](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-7-constrained-dynamics/).

### Solve the same frozen model in continuous time

A different question is whether that exact discrete answer closely represents the motion during the 4.167 ms interval. Keep $M,G,J$, the constant routing and the linear laws fixed at the same geometry. Let $t$ now be seconds since the disturbance. Enforce sticking, $q-q_B=ny(t)$, with $w=\dot y$. Here $\delta(t)$ is the cumulative fibre displacement since the event. From the same matrices,

$$
m=n^\mathsf T M n=0.2228333333,\quad
d=n^\mathsf T D_j n=8.05,\quad
k=n^\mathsf T K_j n=402.5.
$$

The tension is $T=T_0-k_t(ry+\delta)$. The active force is $F_a=270-21.1455 e^{-25t}$ N. Project the physical joint equation and enforce the series balance,

$$
\begin{aligned}
m\ddot y+d\dot y+ky&=r(T-T_0),\\
c_f\dot\delta+k_f\delta&=T-F_a .
\end{aligned}
$$

The downward force acts at the sticking point, so it disappears from the projected motion equation. It will reappear in the support calculation. Collecting terms in SI units gives

$$
\begin{aligned}
m\ddot y+8.05\dot y+452.5 y+1000\delta&=0,\\
100\dot\delta+25{,}000\delta+1000y&=6.505+21.1455 e^{-25t}.
\end{aligned}
$$

Here $452.5=402.5+k_t r^2$ and $1000=k_t r$. The initial $y,\dot y,\delta$ are zero. The coupled equations predict zero instantaneous joint acceleration just after the change, because the preloaded tendon still supplies its initial tension and the shelf takes the downward disturbance. The fibre is already lengthening. As the tendon unloads, the joints begin accelerating.

To reproduce the continuous-time check, include $\eta=e^{-25t}$, a constant 1 and $I_y=\int_0^t y(s)\,ds$ in a column $X=(y,w,\delta,\eta,1,I_y)^\mathsf T$. Then $\dot X=LX$ with

$$
L=\begin{bmatrix}
0&1&0&0&0&0\\
-452.5/m&-8.05/m&-1000/m&0&0&0\\
-10&0&-250&0.211455&0.06505&0\\
0&0&0&-25&0&0\\
0&0&0&0&0&0\\
1&0&0&0&0&0
\end{bmatrix},\qquad X(0)=(0,0,0,1,1,0)^\mathsf T .
$$

Use $X(t)=e^{Lt}X(0)$, where $e^{Lt}=\sum_{j=0}^{\infty}(Lt)^j/j!$. Keeping powers through 22 or through 45 gave the same displayed results on this short interval. This calculation uses a different solution method from the discrete step. See [Strang, Linear Differential Equations, §6.4](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/4d876a9159e32543eb0d73b4d4382f4c_MIT18_06S10ZoomNotes.pdf#page=46).

**Recover instantaneous and average reactions separately.** Form the three-vector

$$
P=M n\ddot y+D_j n\dot y+K_j n y-e_s r(T-T_0)+10J_n^\mathsf T
=J_n^\mathsf T F_n+J_t^\mathsf T F_t .
$$

The shoulder row gives $F_n=P_s/0.55$. The elbow row gives $F_t=(P_e-(53/180)F_n)/(-\sqrt2/9)$. Check the wrist row, $P_w=0.10F_n$. To recover impulses use the same rows on the integral of $P$. The integrated terms are $Mn w$, $D_jn y$, $K_j n I_y$, $-e_s(mw+dy+kI_y)$ by the projected equation, and $10tJ_n^\mathsf T$. Divide each impulse by elapsed time to obtain its average force.

At $t=1/240$ s the reference gives $y=-0.00001105081$ rad, $w=-0.00719062$ rad/s, $\delta=0.68369090$ mm, $T=262.84223$ N and absolute hand rotation $-4.5y=0.00284924^\circ$. The shelf forces at that final instant are 10.001596 N up and 0.957443 N forward. Their **averages** over the interval are 9.979015 N up and 0.551907 N forward. Using the average as the maximum friction demand would miss a possible release.

## 47.10 How small must a timestep be?

Divide the **same** 4.167 ms interval into $N$ equal substeps of duration $s=h/N$. Preserve the fixed geometry and the original B rest angles. Advance the cumulative displacement and rate. Re-evaluate the exact activation at each substep endpoint. For a reproducible sticking trial the reduced backward-Euler equations are

$$
\begin{aligned}
y_{i+1}&=y_i+s w_{i+1},\\
m(w_{i+1}-w_i)/s+8.05 w_{i+1}+452.5 y_{i+1}+1000\delta_{i+1}&=0,\\
100(\delta_{i+1}-\delta_i)/s+25{,}000\delta_{i+1}+1000y_{i+1}
&=6.505+21.1455e^{-25(i+1)s}.
\end{aligned}
$$

Recover each reaction from the full balance using the substep's velocity difference and endpoint forces. Sum impulses before dividing by the total time. The last column for discrete rows is the largest absolute tangential-to-normal impulse ratio among the substeps. For the continuous reference it is the largest sampled instantaneous force ratio. The table assumes a sticking candidate throughout, feasible at $\mu=0.30$.

| Substeps | End shoulder speed, rad/s | End tendon, N | Hand turn, degrees | Mean upward force, N | Mean forward force, N | Largest ratio |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | −0.00823626 | 266.09319 | 0.00884819 | 10.05017 | 0.77122 | 0.076737 |
| 2 | −0.00795881 | 264.73042 | 0.00596203 | 10.01190 | 0.67669 | 0.084758 |
| 4 | −0.00765798 | 263.87256 | 0.00441643 | 9.99438 | 0.61913 | 0.089755 |
| 8 | −0.00744902 | 263.38265 | 0.00363208 | 9.98636 | 0.58691 | 0.092598 |
| 16 | −0.00732660 | 263.11932 | 0.00323992 | 9.98259 | 0.56979 | 0.094125 |
| 64 | −0.00722596 | 262.91286 | 0.00294670 | 9.97989 | 0.55645 | 0.095320 |
| 256 | −0.00719954 | 262.85998 | 0.00287359 | 9.97923 | 0.55305 | 0.095626 |
| 1024 | −0.00719285 | 262.84667 | 0.00285533 | 9.97907 | 0.55219 | 0.095703 |
| Continuous reference | −0.00719062 | 262.84223 | 0.00284924 | 9.97901 | 0.55191 | 0.095729 |

One large step overstates final tendon tension by 3.251 N and the mean forward reaction by about 39.7%. Hand rotation differs by only about 0.006°. The ratio and the mean forward force have different error directions because they represent different statistics. At fixed route the internal time constant $c_f/(k_f+k_t)=0.004$ s is close to the original step duration. Implicit integration can remain bounded while losing the shape of that transient. These figures measure time resolution in this specified model. [NASA's verification guide](https://www.grc.nasa.gov/www/wind/valid/tutorial/tempconv.html) recommends examining timestep sensitivity. The table is our calculation, with no proposed universal substep count.

### A deliberately marginal surface, $\mu=0.08$

![Instantaneous demand crosses the available friction at 3.153 ms. One coarse step misses it, two half-steps reveal it.](figures/slip-threshold.svg)

- **One step** accepts sticking because 0.076737 is below 0.08.
- **Two half-steps** accept the first sticking trial at a ratio of about 0.05035. The second would require 0.084758. Solve the second again with $p_t=0.08p_n$. Its impulses are $(0.020897216,0.001671777)$ N s. The final normal speed is zero and the tangential speed is $-0.00004475$ m/s, consistent with backward slip.
- **Continuous sticking candidate** starts at zero tangential demand. Sampling 1001 uniformly spaced instants over the interval gave positive normal forces throughout, at least 9.9679 N at the sampled instants. The first detected crossing of $F_t-0.08F_n=0$ was bracketed and refined by bisection to about **3.153 ms** after the event. There $F_n\approx9.97933$ N and $F_t\approx0.79835$ N. Beyond this crossing the sticking continuation demands excessive friction. To follow the actual slippery case, restart with the sliding equations at the crossing. The table's later sticking state no longer applies to that surface.

The time of transition depends on the assumed material, disturbance and frozen geometry. A nonlinear model would recompute those quantities as the pose changes. The coarse calculation passed the algebra, contact inequalities and energy check of its own discrete step. It still missed the change of contact state. For a production solver, refine when a change of branch is plausible, compare observable errors after subdividing and check event time as well as the final pose. A real-time budget calls for measured limits on this refinement and a visible fallback when those limits are exceeded.

### Finish the interval after the slip begins

At the threshold $t_s=0.003153033$ s, carry over $Q=q-q_B=ny(t_s)$, $v=nw(t_s)$, $\delta(t_s)$ and activation continuously. Numerically $y(t_s)=-0.00000514126$ rad, $w(t_s)=-0.00452728$ rad/s and $\delta(t_s)=0.58323719$ mm. In this smooth transition, releasing one tangential constraint adds no impulse. The normal constraint still acts.

With the tangent free to slide, $v$ is no longer restricted to the single direction $n$. For negative tangential slip write $F_t=+\mu F_n$ and $j=J_n^\mathsf T+\mu J_t^\mathsf T$. In the same frozen linear geometry,

$$
\begin{aligned}
T&=T_0-k_t(rQ_s+\delta),\\
f&=-K_jQ-D_jv+e_s r(T-T_0)-10J_n^\mathsf T,\\
M\dot v&=f+jF_n,\qquad J_n\dot v=0,\\
F_n&=-\frac{J_n M^{-1}f}{J_n M^{-1}j}.
\end{aligned}
$$

The last equality comes from eliminating $\dot v$. The denominator is about 0.887735 kg$^{-1}$ in this test. This continuous-time acceleration calculation uses $M$. In the implicit discrete calculation of §47.6, velocity-dependent and elastic terms had already moved into $\mathcal A$.

Substitute the force into $\dot v=M^{-1}(f+jF_n)$, with $\dot Q=v$, $100\dot\delta=T-F_a-5000\delta$ and the same exponential activation. These equations are again linear after including the exponential and constant states of §47.9. Evaluate the matrix exponential for the remaining 1.01363 ms. Powers through 15 and through 40 agree at the displayed precision. At the end,

$$
v=(-0.00724173,\ 0.00025002,\ 0.03909335)^\mathsf T\ {\rm rad/s},
\qquad (F_n,F_t)=(10.00388,\ 0.80031)\ {\rm N}.
$$

The computed normal speed is zero to rounding and the tangential speed is $-0.000039287$ m/s. At 100 evenly spaced samples after the crossing, the normal force stayed positive and the slip speed negative, consistent with this branch. The net linearized slide is only about $1.36\times10^{-8}$ m during the remaining fraction of the interval. Treat this as a test of the **state transition**. That displacement is much too small to claim a perceptible slide or predict what a real hand would do. Future steps must begin with the updated rates and contact state.

## 47.11 During the reach, drive all three joints with muscles

For a complete movement prepared in advance, see [the planning derivation](48-muscle-planner.md) and [the seven-muscle reach](49-planned-reach.md). That experiment identifies which local stiffness and timing assumptions require revision over the full range.

The shelf test isolates contact. A second test returns to the actual motion at $t=0.25$ s, frame 15. There is no shelf and no extra disturbance. This time **all three joints receive muscle tension**, including one shared path. This is a separate initial-value problem with a specified internal state. It is not a claim that the preceding 250 ms would have produced that state automatically.

### Start from a moving pose

From the original [kinematics and inverse dynamics](14-arm.md), the marker is at $(0.370703125,1.131054688)$ m. The initial angles, rates and *reference* accelerations in radians and seconds are

$$
\begin{aligned}
q_k&=(-1.49560959,\ 1.61673406,\ -0.12112448)^\mathsf T,\\
v_k&=(0.82628150,\ 0.37365469,\ -1.19993618)^\mathsf T,\\
\dot v_d&=(5.57658851,\ 0.06910645,\ -5.64569496)^\mathsf T.
\end{aligned}
$$

Recompute the lever arms, mass matrix, velocity bias and gravity at this pose using [§46.3](46-coupled-step.md). One way to find $\dot J_i v$ for a mass centre is to add the inward terms $-\dot\theta_j^2d_j$ along the path to it, using half the final rod vector for a midpoint. The resulting SI values are

$$
M=\begin{bmatrix}
0.44754777&0.17538742&0.04381771\\
0.17538742&0.17922707&0.04111354\\
0.04381771&0.04111354&0.01133333
\end{bmatrix},
$$

$$
c=\begin{bmatrix}-0.08848375\\0.11647798\\0.01929000\end{bmatrix},\quad
G=\begin{bmatrix}6.55443478\\5.80280985\\1.17720000\end{bmatrix},\quad
M\dot v_d+c+G=\begin{bmatrix}8.72647975\\6.67762256\\1.37970000\end{bmatrix}\ {\rm N\,m}.
$$

The final column is the required net actuation including passive joint moments **at the initial instant**. It is not a guarantee about the next instant.

### Choose one feasible initial distribution

Take the same $K_j,D_j$ as §47.1, but choose fixed rest angles equal to this trial's initial $q_k$. This is a local test setting. Repeatedly resetting spring rest angles to the current pose every step would erase restoring history. Choose four taut positive paths with the same local $k_f,c_f,k_t$ as before and constant moment arms in metres per radian,

$$
R=\begin{bmatrix}
0.05&0&0&0.02\\
0&0.04&0&0.02\\
0&0&0.02&0
\end{bmatrix}.
$$

The first three paths cross one joint each. The fourth crosses both shoulder and elbow. Three separate opposed tensions of 10 N each create the fixed resisting moment $-\tau_- = -(0.5,0.4,0.2)^\mathsf T$ N m. No ideal drive is added. These are illustrative routes and capacities. [Sherman et al. on moment arms](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) explain the underlying length derivative and its assumptions.

Assign 40 N to path four. It contributes 0.8 N m to each of shoulder and elbow. Use the first three paths to balance the remaining demand including joint damping,

$$
RT_k=M\dot v_d+c+G+D_jv_k+\tau_-,
\qquad T_k=(201.580855,\ 164.413658,\ 66.985638,\ 40)^\mathsf T\ {\rm N}.
$$

For example the first tension is $(8.72647975+2(0.82628150)+0.50-0.80)/0.05$. Choose active scales $(300,200,100,100)$ N. Set each initial active force equal to its tension, $\delta_i=0$, $\dot\delta_i=0$, $a_{i,k}=T_{i,k}/F_{\max,i}$ and $u_i=a_{i,k}$. Preload each tendon by $T_{i,k}/k_t$. This makes the initial net joint moments exactly right. The initial motion of the route is taken up by the elastic tendon at that instant. Future force balance will redistribute the stretch.

### Hold the commands for one step and let the dynamics decide

All four active pulls remain constant, so $\bar T=T_k$ for fixed route lengths. The matrix $K_m=R\operatorname{diag}(\kappa_h)R^\mathsf T$ in N m/rad is

$$
K_m=\begin{bmatrix}
34.326531&4.734694&0\\
4.734694&23.673469&0\\
0&0&4.734694
\end{bmatrix}.
$$

The shared path contributes $0.02(11{,}836.734694)0.02=4.734694$ to both off-diagonal shoulder–elbow entries. An elbow rotation changes the force delivered to the shoulder even before considering inertia. Directly adding an independent spring at each hinge would miss this effect.

There is no contact impulse. Solve the same reduced equation with $h=1/240$ s,

$$
\begin{aligned}
\mathcal A&=M+hD_j+h^2(K_j+K_m),\\
b&=Mv_k+h(RT_k-\tau_- -c-G)\\
&=(0.399060865,\ 0.166960039,\ 0.037732178)^\mathsf T\ {\rm N\,m\,s},\\
v^+&=(0.84119614,\ 0.34596806,\ -1.07475172)^\mathsf T\ {\rm rad/s},\\
q^+&=(-1.49210460,\ 1.61817560,\ -0.12560261)^\mathsf T\ {\rm rad}.
\end{aligned}
$$

Reconstruct each path from $\Delta\ell=-hR^\mathsf T v^+$, $\Delta x=\beta\Delta\ell$, and $T^+=T_k+\kappa_h\Delta\ell$. For example the shared route shortens by $0.02h(v_s^++v_e^+)$, about 0.09893 mm.

| Path | Route change, mm | Fibre change, mm | End tension, N |
|---|---:|---:|---:|
| Shoulder | −0.17525 | −0.07153 | 199.50648 |
| Elbow | −0.05766 | −0.02354 | 163.73114 |
| Wrist | +0.08956 | +0.03656 | 68.04577 |
| Shoulder and elbow | −0.09893 | −0.04038 | 38.82899 |

The net applied moments $RT^+-\tau_- -D_jv^+-hK_jv^+$ are $(8.21901,6.59139,1.42065)^\mathsf T$ N m. Substitution gives the same vector as $M(v^+-v_k)/h+c+G$. The wrist rate stays negative, but its magnitude falls. The interval's change of wrist rate divided by duration is about +30.04 rad/s², even though the initial reference acceleration was negative. The wrist has small inertia, interacts with two other moving bodies and receives changing passive and active moments. These are results of the specified discrete approximation. The initial and interval-average accelerations need not agree.

| At 0.2541667 s | From the animator's reference | From this forward step |
|---|---:|---:|
| Shoulder speed, rad/s | +0.84961117 | +0.84119614 |
| Elbow speed, rad/s | +0.37364989 | +0.34596806 |
| Wrist speed, rad/s | −1.22326105 | −1.07475172 |
| Hand position, m | (0.37159178, 1.13238767) | (0.37159904, 1.13240954) |
| Hand orientation, rad | 0 | +0.00046839 |

The hand positions differ by about 0.023 mm. The discrepancy in angular rates is already substantial. At the next interval use the actual pose, rates and fibre state. Returning unconditionally to the reference state would inject an unreported correction. Part of a pose difference can also come from first-order time integration. The next test separates a precise question about reachable endpoint velocity.

### Could another excitation have hit the requested endpoint speed?

Fix this starting state, duration, branch, linearization, opposing loads and chosen backward-Euler model. Require just the three reference **endpoint rates** $v_d^+$ in the table. Position under this scheme then follows $q_k+hv_d^+$. It cannot independently be forced to the exact continuous reference endpoint. The required positive-path torques are

$$
\tau_{\rm req}=M(v_d^+-v_k)/h+c+G+(D_j+hK_j)v_d^++\tau_-
=(11.279560,\ 7.432139,\ 1.282718)^\mathsf T\ {\rm N\,m}.
$$

With a candidate endpoint rate fixed, each tension attainable by a held excitation is affine in that excitation. From the activation and series formulas, for column $R_i$,

$$
T_i^+(u_i)=T_{i,k}-h\kappa_h R_i^\mathsf T v_d^+
+\beta(1-e^{-h/0.040})(F_{\max,i}u_i-T_{i,k}).
$$

Evaluate at $u_i=0$ and $1$ to obtain these force intervals in N.

| Path | Minimum | Maximum |
|---|---:|---:|
| Shoulder | 191.34639 | 203.45965 |
| Elbow | 157.03791 | 165.11341 |
| Wrist | 65.48754 | 69.52529 |
| Shoulder and elbow | 37.17828 | 41.21603 |

Even maximizing both paths that pull on the shoulder yields at most $0.05(203.45965)+0.02(41.21603)=10.99730$ N m, **0.28226 N m short**. The wrist needs only 1.28272 N m but its lowest available positive moment is $0.02(65.48754)=1.30975$ N m. It cannot relax quickly enough either. One violated bound suffices to reject exact tracking. Passing each individual bound would still require one shared path tension to work for both joints simultaneously.

This conclusion is conditional on the chosen starting muscle state and fixed antagonist commands. It does not show that the whole one-second reach is impossible. Planning earlier activation, changing preload, allowing the opposing actuators to respond or retiming the shot can change what is reachable. The trial explains why perfect instantaneous inverse dynamics, plus a strong enough peak actuator, can still miss the animation.

## 47.12 What the animator should see after a step

| Display or graph | Authored or prepared | Solved or reported |
|---|---|---|
| Reach | Hand keys, level preference, timing, allowed elbow branch | Actual marker, orientation, joint rates, deviation and arrival |
| Effort | Capacity, excitation policy, anticipation and bracing | Activation, individual tensions, total joint moment and unmet demand |
| Internal stretch | Rest geometry, stiffness, damping and condition | Fibre and tendon changes separately, stored energy, permanent set and break events |
| Support | Available surfaces, permitted grasp, friction and release rules | Normal and tangential reactions, lift, slip, active stops and event time |
| Accuracy | Desired use and error limits | Refinement differences, numerical loss, unresolved events and qualifications |

Keep the requested curves editable in standalone and [Blender](28-blender-host.md). Retain the solved substep history for inspection. Export a compatible [skeletal take](32-baked-animation.md) after checking the sampled poses and contact timing in [Godot and Unreal](29-game-hosts.md). Editing the baked wrist rotation alone cannot reconstruct the corresponding tendon force. A live continuation needs the saved physical and controller state, including the actual time of any slip or rupture.

**Recommended independent-solver tests.** Recover initial equilibrium with the original load, reproduce the shared-muscle velocity bound, reverse the wrist under support, release an upward-moving hand, enforce the initially unobvious stop, distinguish average from instantaneous force and resolve the marginal slip under refinement. Then repeat with changing geometry and compare against an independent dynamics reference. These calculations establish reproducible mathematical checks. They do not establish execution speed, anatomical fidelity or verified host integration.
