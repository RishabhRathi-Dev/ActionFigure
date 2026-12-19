# 49 · A complete seven-muscle plan for the one-second reach

[Master design](README.md) · [Original arm](14-arm.md) · [Artist's shot](25-arm-workflow.md) · [Forward physics](46-coupled-step.md) · [Local tests](47-arm-step.md) · [Planning theory](48-muscle-planner.md)

**For this model, the positive elbow command peaks near 249 ms. Activation peaks near 284 ms, and tendon tension peaks near 285 ms.** The shoulder has two substantial recruitment periods. The wrist starts easing off while the arm is still gaining speed. At the end, the hand is stationary and the muscles are still working to hold the load.

![Elbow excitation peaks first, followed by activation and tendon tension.](figures/elbow-timing.svg)

This chapter starts with a specified physical arm, constructs a feasible tension distribution, optimizes one way of sharing effort, derives all seven continuous excitation curves and replays them forward. Then it derives commands for the particular implicit solver in [chapter 46](46-coupled-step.md). The results are calculations for a fictional rig, with no claim that they reproduce human electromyography, muscle attachment anatomy, measured strength or real-time performance.

## 49.1 What remains the same and what has to change

Keep the original 0.30, 0.25 and 0.10 m rods with masses 2.0, 1.0 and 0.4 kg. Gravity is 9.81 m/s². The 1 kg point payload remains fixed at the end of the hand. The shoulder is fixed at $(0,1.40)$ m. The hand moves on a straight line from $(0.35,1.10)$ to $(0.55,1.40)$ m over one second, horizontal throughout. Hold before and after. There is no assistance, shelf or additional motor. Use the positive elbow branch. The arm and load fully determine the inverse mechanical demand at each instant. Actuator properties require separate design inputs.

### Why the short experiment cannot simply run for a second

The [local moving-arm test](47-arm-step.md) set the shoulder's joint spring to 100 N m/rad at one operating point and specified a local signed linear fibre law. Hold its rest angle fixed. From A to B the shoulder rotates $1.01951073$ rad. The required increase in passive spring compensation is then 101.95107 N m, plus a 7.48830 N m increase in gravity compensation. No choice of a single constant rest angle changes this difference.

There is a second obstruction even if the joint spring is removed. For the old taut, signed linear law at two static endpoints, subtract $T=Fa+k_f\delta$ at the endpoints, using $\Delta\delta=\Delta L-\Delta T/k_t$. Then

$$
\Delta T=\frac{k_t}{k_t+k_f}(F\Delta a+k_f\Delta L).
$$

With $k_f=5000$ N/m, $k_t=20{,}000$ N/m and $0\le a\le1$, the shoulder-only route shortens 0.05097554 m and the shared route shortens 0.01359348 m. The largest possible increase from the two positive muscle paths with fixed opposing tension is bounded by

$$
0.05(0.8)(300-254.8777)+0.02(0.8)(100-67.9674)
\approx2.3174\ {\rm N\,m}.
$$

This already falls short of 7.48830 N m. Slowing the movement cannot remove a static endpoint discrepancy. This bound concerns the literal extrapolation of the old local model with fixed opposing tensions. Different recruitment freedoms, nonlinear force curves, moving rest angles or added supports change that model. Resetting the rest posture every step without an actuator or work account would conceal the problem.

### A declared full-range test rig

The following choices provide one reproducible movement. They are hypothetical settings chosen for this analysis, separate from the old local tests.

| Property | Setting |
|---|---|
| Clock | Ninth-degree progress from [§48.4](48-muscle-planner.md). Same endpoints, line and deadline, changed in-between timing |
| Joint rest angles | Fixed at $q_A=(-\pi/2,\pi/2,0)^\mathsf T$ |
| Passive joint stiffness | Diagonal $(0.50,0.20,0.05)$ N m/rad |
| Passive joint damping | Diagonal $(0.20,0.08,0.02)$ N m s/rad |
| Seven active scales $F_i$ | $(300,200,100,100,300,200,100)$ N |
| Activation | $\tau_a=0.040$ s, same for rise and fall, no extra transport delay |
| Each tendon | $k_t=20{,}000$ N/m, tension only, no damping or yield in this shot |
| Each fibre damper | $c_f=100$ N s/m |
| Each passive fibre spring | $P_i=250\max(0,e_i+\delta_i)$ N, with lengths in metres |
| Initial passive extensions $e_i$ | +0.060 m for paths 1–4 and −0.060 m for paths 5–7. A negative value denotes slack in the parallel spring |
| Initial fibre displacement | $\delta_i=0$ relative to each fibre's initial length |
| Opposing tendon tensions | 15 N per path in the baseline, maintained by varying their excitations |
| Initial and final state | Static equilibrium with the payload, no state reset |

Here slack in a **parallel passive spring** means it contributes zero elastic force. The series tendon can remain taut. For explicit absolute lengths, one possible realization sets each initial fibre length to 0.20 m and each tendon slack length to 0.20 m. Initial route length is then $0.40+T_i(0)/k_t$ m. The passive spring's unloaded length is $0.20-e_i$ m. The calculation below uses length differences, so these absolute offsets do not alter the motion. A real rig needs measured or authored lengths, geometry and allowed stroke.

The moment arm matrix, in metres per radian, is

$$
R=\begin{bmatrix}
 .05&0&0&.02&-.05&0&0\\
 0&.04&0&.02&0&-.04&0\\
 0&0&.02&0&0&0&-.02
\end{bmatrix}.
$$

Paths 1–3 pull in the positive shoulder, elbow and wrist directions. Path 4 assists shoulder and elbow. Paths 5–7 oppose 1–3. These are generalized actuators. Their labels indicate action on coordinates. They are not seven named anatomical muscles. The route convention follows [Sherman et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/). The equilibrium model is a simplification informed by [Millard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/).

## 49.2 Calculate the joint demand through the entire motion

The planner knows the time of every intermediate reference state. Use $r=t/D$ and

$$
s=126r^5-420r^6+540r^7-315r^8+70r^9,\qquad H=A+s(B-A).
$$

Calculate $q$ with [§48.3](48-muscle-planner.md), then obtain $v$ and $\dot v$ by differentiation. For each mass centre $P_i$ and pivot $O_j$ the planar Jacobian column is the pivot-to-centre vector rotated by 90° if affected and zero otherwise. For rods, $I_i=m_i l_i^2/12$ and the angular velocity row $s_i$ sums ancestor joint velocities. The payload has zero inertia about its own point. In the notation of [§46.3](46-coupled-step.md),

$$
M=\sum_i(m_iJ_i^\mathsf T J_i+I_i s_i^\mathsf T s_i),\quad
c=\sum_i m_i J_i^\mathsf T\dot J_i v,\quad
G=\nabla_q\sum_i m_i gP_{i,z}.
$$

Calculate $\tau_{\rm rigid}=M\dot v+c+G$ and $d=\tau_{\rm rigid}+K(q-q_A)+D_jv$. The latter is what all seven tendon moments together must supply. [Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/) gives another way to calculate the rigid demand.

| Time, s | Marker $(x,z)$ m | Rigid demand $(s,e,w)$ N m | Required tendon moments $d$ in N m |
|---:|---|---|---|
| 0 | (0.35000, 1.10000) | (5.83695, 5.83695, 1.17720) | (5.83695, 5.83695, 1.17720) |
| 0.25 | (0.35979, 1.11468) | (9.20461, 7.16622, 1.47620) | (9.33433, 7.19897, 1.45504) |
| 0.50 | (0.45000, 1.25000) | (9.95709, 5.34920, 1.17720) | (10.70728, 5.29350, 1.11611) |
| 0.75 | (0.54021, 1.38532) | (9.56986, 4.09113, 0.87820) | (10.23606, 3.96277, 0.84367) |
| 1 | (0.55000, 1.40000) | (13.32525, 4.80145, 1.17720) | (13.83501, 4.73348, 1.14322) |

At 0.25 s the posture is $(-1.536768,1.594819,-0.058051)$ rad. The velocities are $(0.563568,0.349348,-0.912917)$ rad/s. The accelerations are $(6.698479,2.678081,-9.376560)$ rad/s². These differ from the quarter-second row of the original quintic. Comparing the two as if they used the same in-between pose would give a false solver discrepancy.

## 49.3 Start with a tension distribution that balances every joint

For now require $T_5=T_6=T_7=15$ N. Define $B_s=15+d_s/0.05$, $B_e=15+d_e/0.04$, $B_w=15+d_w/0.02$. Here $B_j$ denotes an equivalent single-path tension, distinct from the destination point B. If $z=T_4$, all exact moment solutions under this restriction have

$$
T_1=B_s-0.4z,\quad T_2=B_e-0.5z,\quad T_3=B_w,\quad T_4=z.
$$

Choose a first distribution by minimizing $(T_1/300)^2+(T_2/200)^2+(z/100)^2$ at each instant. Terms independent of $z$ may be omitted. Setting its derivative to zero gives

$$
z_0(t)=
\frac{0.4B_s/300^2+0.5B_e/200^2}
{0.4^2/300^2+0.5^2/200^2+1/100^2}.
$$

The second derivative is positive. This algebraic allocation minimizes a normalized tension proxy, with force scales used for normalization. It does not enforce excitation dynamics by itself. At 0.25 s the three equivalent tensions are $(201.68667,194.97424,87.75215)$ N and $z_0=30.85839$ N. The final planner will change this sharing slightly.

### Prepare the initial muscle state

At A the four positive tensions are $(122.122756,148.903446,73.860000,24.040609)$ N. Preload each tendon by $T_i(0)/20{,}000$. For example, the shoulder tendon initially extends about 6.10614 mm. Each positive fibre spring already contributes 15 N. The negative-side parallel springs are slack. For each path initialize

$$
a_i(0)=\frac{T_i(0)-P_i(0)}{F_i},\qquad u_i(0)=a_i(0).
$$

For the shoulder the activation is $(122.122756-15)/300=0.357076$. The opposing shoulder activation is $15/300=0.05$. Both are active before the animator's first movement key. Starting every activation and tendon extension at zero would create a different physical shot.

## 49.4 Translate tension into excitation

For the constant routing of this example, the route length change and fibre displacement satisfy

$$
\Delta L_i=-R_i^\mathsf T(q-q_A),\qquad
\delta_i=\Delta L_i-\frac{T_i-T_i(0)}{k_t}.
$$

On the verified branch, write $k_i=250$ N/m on paths 1–4 and 0 on 5–7. The exact inverse of the chosen smooth equations is

$$
\begin{aligned}
\dot\delta_i&=-R_i^\mathsf T v-\dot T_i/k_t,\\
\ddot\delta_i&=-R_i^\mathsf T\dot v-\ddot T_i/k_t,\\
a_i&=(T_i-P_i-c_f\dot\delta_i)/F_i,\\
u_i&=a_i+\frac{\tau_a}{F_i}
(\dot T_i-k_i\dot\delta_i-c_f\ddot\delta_i).
\end{aligned}
$$

The $k_i$ values are the slopes of the passive force law on the current branch. A slack or taut transition requires returning to that law. The equations apply to every path, including the antagonists with constant tendon tension. As the shoulder advances, its opposing fibre lengthens. The damper supplies part of the constant 15 N. The active element must ease off to compensate.

## 49.5 Optimize the shared shoulder and elbow path over time

To make an actual time-coupled optimization reproducible without a large software stack, restrict the freedom to one smooth redistribution,

$$
\psi(r)=64r^3(1-r)^3,\qquad
T(t)=T^{(0)}(t)+N\eta\psi(r),\qquad
N=(-0.4,-0.5,0,1,0,0,0)^\mathsf T.
$$

$T^{(0)}$ is the allocation from §49.3. $RN=0$, so this change preserves every requested joint moment. $\psi$ peaks at one halfway through the reach. It and its first two derivatives vanish at both ends, preserving the endpoint states and commands. The decision $\eta$ has units N.

Write $\dot\psi=192r^2(1-r)^2(1-2r)/D$ and $\ddot\psi=384r(1-r)(1-5r+5r^2)/D^2$. In §49.4 a change in tension by $N_i\eta\psi$ changes fibre length by $-N_i\eta\psi/k_t$. Substitution gives

$$
\begin{aligned}
u_i(t,\eta)&=u_i^{(0)}(t)+\eta g_i(t),\\
g_i&=\frac{N_i}{F_i}\left[
(1+k_i/k_t)\psi+
\big(c_f/k_t+\tau_a(1+k_i/k_t)\big)\dot\psi+
\tau_a c_f\ddot\psi/k_t\right].
\end{aligned}
$$

This formula retains the activation dynamics. A change that looks attractive in the middle of the reach has costs during its buildup and release. A simple objective used here is the time integral of squared normalized excitation, consistent with the class of criteria studied by [De Groote et al.](https://rcnl.rice.edu/PDFs/abe2016.pdf).

$$
\begin{aligned}
J(\eta)&=\int_0^D\sum_{i=1}^7 u_i(t,\eta)^2\,dt
=C+2B_\eta\eta+A_\eta\eta^2,\\
A_\eta&=\int_0^D g^\mathsf T g\,dt,\qquad
B_\eta=\int_0^D (u^{(0)})^\mathsf T g\,dt,\qquad
C=\int_0^D (u^{(0)})^\mathsf T u^{(0)}\,dt.
\end{aligned}
$$

Every command, activation, tension and branch bound is affine in $\eta$ on this fixed branch. For example an excitation $u^{(0)}+\eta g$ with $g>0$ requires $-u^{(0)}/g\le\eta\le(1-u^{(0)})/g$. Reverse the bounds for $g<0$. A violation at $g=0$ cannot be repaired with this variable. Intersect all intervals. With $A_\eta>0$ the minimum is $-B_\eta/A_\eta$ if inside, or the nearest feasible endpoint.

| Quantity | Calculated value |
|---|---:|
| $A_\eta$ | 0.00003872126675 s/N² |
| $B_\eta$ | −0.0003772822727 s/N |
| $C$ | 1.257186323 s |
| Unconstrained optimum inside the checked limits | **9.74354158 N** |
| Excitation objective after redistribution | 1.253510257 s |
| Reduction versus the initial allocation | 0.2924% |

The optimum is specific to this one-parameter family and objective. The improvement is small. There is no claim of a globally optimal human recruitment strategy. More independent curves, variable opposing tension, path changes and injury weights lead to different results. These numbers establish that one concrete time-dependent decision can be solved, checked and interpreted.

### A complete calculation at frame 15

At $t=0.25$ s, $\psi=0.421875$ and $T_4=30.858389+9.743542(0.421875)=34.968945$ N. Thus $T_1=187.699090$ N and $T_2=177.489765$ N. Check the shoulder,

$$
0.05(187.699090-15)+0.02(34.968945)=9.3343334\ {\rm N\,m}.
$$

On path 1 the fibre displacement is −0.00498024 m, its rate is −0.04811117 m/s and its acceleration is −0.28991805 m/s². Tension is increasing at 398.65511 N/s. The passive fibre contributes 13.75494 N, while the signed viscous contribution is −4.81112 N. Therefore

$$
\begin{aligned}
a_1&=(187.69909-13.75494+4.81112)/300=0.595851,\\
\dot a_1&=[398.65511-250(-0.04811117)-100(-0.28991805)]/300\\
&=1.46558\ {\rm s^{-1}},\\
u_1&=0.595851+0.040(1.46558)=0.654474.
\end{aligned}
$$

The difference between 59.59% activation and 65.45% excitation is the amount required to make activation rise at the correct rate now. The active force is 178.75527 N and transmitted tension is 187.69909 N. None of these numbers can be interchanged.

## 49.6 The actual muscle schedule

![The calculated commands on seven paths during the one-second loaded reach.](figures/planned-commands.svg)

### Excitation commands $u_i$ in percent

Positive and negative signs in the headers denote the direction of joint action. All commands are nonnegative. These tables show samples of continuous functions. They are rounded for reading. Use the defining equations for reconstruction.

| Time, s | Shoulder + | Elbow + | Wrist + | Shared | Shoulder − | Elbow − | Wrist − |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.00 | 35.71 | 66.95 | 58.86 | 9.04 | 5.00 | 7.50 | 15.00 |
| 0.10 | 43.05 | 72.84 | 64.19 | 12.84 | 4.89 | 7.39 | 15.24 |
| 0.20 | 58.07 | 82.50 | 71.36 | 21.62 | 4.23 | 6.86 | 16.56 |
| 0.25 | 65.45 | 84.27 | 71.90 | 26.01 | 3.61 | 6.59 | 17.58 |
| 0.30 | 71.49 | 82.10 | 69.47 | 29.29 | 2.82 | 6.55 | 18.57 |
| 0.40 | 76.12 | 66.67 | 57.56 | 30.40 | 1.09 | 7.77 | 19.42 |
| 0.50 | 70.46 | 47.66 | 43.68 | 24.97 | 0.47 | 9.98 | 17.96 |
| 0.60 | 65.21 | 37.51 | 35.76 | 18.24 | 1.52 | 10.80 | 15.88 |
| 0.70 | 69.33 | 38.46 | 37.48 | 14.60 | 3.30 | 9.54 | 15.00 |
| 0.75 | 75.42 | 41.84 | 41.56 | 14.30 | 4.10 | 8.64 | 14.94 |
| 0.80 | 82.83 | 45.70 | 46.58 | 14.71 | 4.66 | 7.94 | 14.97 |
| 0.90 | 93.59 | 50.55 | 53.82 | 15.85 | 5.04 | 7.46 | 15.00 |
| 1.00 | 93.48 | 50.43 | 53.74 | 15.87 | 5.00 | 7.50 | 15.00 |

### Resulting activation $a_i$ in percent

| Time, s | Shoulder + | Elbow + | Wrist + | Shared | Shoulder − | Elbow − | Wrist − |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.00 | 35.71 | 66.95 | 58.86 | 9.04 | 5.00 | 7.50 | 15.00 |
| 0.10 | 39.50 | 70.02 | 61.69 | 10.96 | 4.95 | 7.46 | 15.10 |
| 0.20 | 52.12 | 79.00 | 68.89 | 18.10 | 4.53 | 7.09 | 15.98 |
| 0.25 | 59.59 | 82.46 | 71.05 | 22.54 | 4.06 | 6.80 | 16.83 |
| 0.30 | 66.46 | 83.07 | 70.78 | 26.51 | 3.41 | 6.61 | 17.80 |
| 0.40 | 74.84 | 73.19 | 62.49 | 30.31 | 1.75 | 7.20 | 19.20 |
| 0.50 | 72.83 | 54.83 | 48.97 | 27.24 | 0.63 | 9.14 | 18.61 |
| 0.60 | 66.87 | 41.02 | 38.49 | 20.78 | 1.06 | 10.59 | 16.64 |
| 0.70 | 67.16 | 37.73 | 36.39 | 15.85 | 2.60 | 10.09 | 15.29 |
| 0.75 | 71.20 | 39.64 | 38.83 | 14.78 | 3.45 | 9.31 | 15.05 |
| 0.80 | 77.37 | 42.87 | 42.92 | 14.58 | 4.17 | 8.51 | 14.98 |
| 0.90 | 89.96 | 48.95 | 51.39 | 15.47 | 4.92 | 7.61 | 15.00 |
| 1.00 | 93.48 | 50.43 | 53.74 | 15.87 | 5.00 | 7.50 | 15.00 |

### Transmitted tension in N

| Time, s | Shoulder + | Elbow + | Wrist + | Shared |
|---:|---:|---:|---:|---:|
| 0.00 | 122.123 | 148.903 | 73.860 | 24.041 |
| 0.25 | 187.699 | 177.490 | 87.752 | 34.969 |
| 0.50 | 214.658 | 129.228 | 70.805 | 36.220 |
| 0.75 | 209.181 | 100.895 | 57.183 | 26.349 |
| 1.00 | 280.728 | 119.622 | 72.161 | 27.430 |

Each opposing path carries 15 N in this test. Its command still changes substantially. For instance the opposing shoulder produces only about 1.88 N of active force at the midpoint. Its viscous term contributes about 13.12 N. The parallel elastic element on that path remains slack.

### When does each muscle activate or relax?

Use $u-a$ to read the direction of activation change. The following times are sampled extrema in this example. Tiny final corrections are included in the equations but rounded in the explanation. A peak of activation is a change of direction of $a$, which may occur well after the corresponding command peak.

| Path | Timing during the reach | Purpose in this chosen allocation |
|---|---|---|
| Shoulder + | Command peaks near 388 ms, activation near 428 ms. Activation eases to about 65.8% near 649 ms, then rises toward 93.5% | Early lift followed by a demanding final hold with greater horizontal leverage |
| Elbow + | Command peaks near 249 ms, activation near 284 ms. Activation falls to 37.5% near 681 ms, then rises to 50.4% | Initial bend, changing inertial demand and final support |
| Wrist + | Command peaks near 235 ms, activation near 270 ms. Activation drops to 36.0% near 672 ms and rises toward 53.7% | Preserve the hand direction while the forearm rotates |
| Shoulder and elbow | Command peaks near 364 ms, activation near 403 ms, then eases until about 788 ms | Share the demand between the two joint rows |
| Shoulder − | Activation falls from 5% to 0.58% around 523 ms, then returns | Fibre lengthening supplies most of the requested resistance during the fastest part |
| Elbow − | Activation dips near 313 ms and climbs to 10.66% near 624 ms | Counter changing fibre speed as the elbow reverses |
| Wrist − | Activation rises to 19.27% near 424 ms, then falls toward 15% | Maintain opposing tension through changing wrist speed |

**Midpoint relaxation example.** At 500 ms elbow activation is 54.83% and its command is 47.66%. The derivative is $(0.476630-0.548257)/0.040\approx-1.791$ per second. The elbow muscle is relaxing while still carrying 129.23 N. The shoulder is also temporarily easing off. The hand continues toward B. The sign of a muscle's activation derivative cannot be read off the direction of hand travel.

### Check the hold separately

At B, $q_s-q_{s,A}=1.01951073$ rad. The shoulder must supply $13.32525+0.5(1.01951073)=13.835005$ N m. The endpoint tensions give $0.05(280.728269-15)+0.02(27.429595)=13.835005$ N m. Its positive fibre spring has only 0.00109419 m of extension left, giving about 0.27355 N. With zero fibre speed, active pull is about 280.45472 N. The required activation and maintained command are 93.4849%.

The remaining 6.5151 percentage points on path 1 are not an instantaneous torque reserve. Activation takes time, and changing the shared path would also affect the elbow. If active capacity suddenly falls, preserve tendon stretch and activation, then solve the transient as in [chapter 47](47-arm-step.md).

## 49.7 Replay the commands without feeding the pose back in

The inverse calculation used the desired trajectory. To check it, begin at the equilibrium at A and supply only the calculated excitations to a forward initial-value problem. No desired joint angle, acceleration, tendon force or artificial position correction is applied during this replay. Recalculate geometry, inertia, velocity bias and gravity from the evolving pose at each evaluation.

$$
\begin{aligned}
\dot q &=v,\qquad \dot a=(u-a)/\tau_a,\\
T_i&=\max(0,T_i(0)+k_t[-R_i^\mathsf T(q-q_A)-\delta_i]),\\
\dot\delta_i&=(T_i-F_i a_i-P_i)/c_f,\\
M\dot v&=RT-c-G-K(q-q_A)-D_jv.
\end{aligned}
$$

The massless viscous junction and the assumed routing allow these explicit differential equations on the smooth branch. A tendon going slack, an impact or a new joint constraint would require additional branch logic. Use the classical fourth-order Runge–Kutta method as a separate numerical check of the smooth reference. [MIT's Runge–Kutta notes](https://web.mit.edu/10.001/Web/Course_Notes/Differential_Equations_Notes/node5.html) describe this class of integration methods. Section 49.9 separately tests our proposed implicit step.

### Numerical method and repeatability

- The rigid motion uses differentiated inverse kinematics, rotating lever arms and a centre-of-mass sum as in [chapter 46](46-coupled-step.md). To differentiate the first distribution $T^{(0)}$, use five-point central differences with spacing $\epsilon=10^{-4}$ s on the smooth formula. Close to the endpoints continue the polynomial locally for the derivative stencil only. Impose the exact static endpoint values. For scalar samples $f_j=f(t+j\epsilon)$ the first and second derivative estimates are $(f_{-2}-8f_{-1}+8f_1-f_2)/(12\epsilon)$ and $(-f_{-2}+16f_{-1}-30f_0+16f_1-f_2)/(12\epsilon^2)$. These follow by Taylor expansion. See [NIST's differentiation references](https://dlmf.nist.gov/3.4).
- The analytic correction $\eta\psi$ and its two derivatives are evaluated directly. Composite Simpson quadrature on 2,000 intervals gives the objective coefficients in §49.5. Refining from 400 to 2,000 intervals changes the optimum by less than $10^{-7}$ N. See [NIST, §3.5(ii)](https://dlmf.nist.gov/3.5).
- An independent calculation differentiating the smooth geometry by Taylor expansion reproduced the quarter-point activations and commands and the optimization result to the quoted precision. This check avoids numerical differentiation of raw keyframes.
- Sampled checks at 4,001 equally spaced instants give $0.004454\le u_i\le0.943417$, $0.005818\le a_i\le0.934880$ and positive tendon tensions of at least 15 N. The smallest extension of a positive passive fibre spring is about 1.094 mm. The opposing passive springs remain slack by at least 9.024 mm. These are numerical checks of the assumed branches. A strict bound between samples would require extrema isolation or interval bounds.
- For the forward test, recompute excitation at each integration stage. Record errors at physical integration nodes. Continue beyond one second for another 0.2 s with constant terminal excitation. Check position, speed, hand tilt, fibre state and tendon tension. The receiver's bone interpolation is a separate test.

| Uniform RK4 steps during the reach | Maximum sampled marker error, m | Maximum absolute hand tilt, rad |
|---:|---:|---:|
| 240 | $1.63\times10^{-9}$ | $5.70\times10^{-9}$ |
| 480 | $1.02\times10^{-10}$ | $3.60\times10^{-10}$ |
| 960 | $6.32\times10^{-12}$ | $2.16\times10^{-11}$ |

At 960 steps the endpoint marker error is below $10^{-10}$ m, the speed below $10^{-8}$ m/s and the position error remains below $10^{-10}$ m at 1.2 s. The near-zero errors are expected for a smooth solution constructed by inverting the same continuous model. They verify internal consistency. They do not measure the accuracy of the physical assumptions. Numerical differentiation and rounding eventually dominate this check.

## 49.8 What goes wrong with the wrong command or sampling rate?

Compare against the same continuous trajectory using 1,920 equal RK4 steps during the reach. For left-held commands use the command at the start of its sampling interval at every stage belonging to that interval, including its closing stage. With linear interpolation use the two surrounding full-precision command samples. The simulation rate is held constant to isolate the change in command representation.

| What the controller receives | Worst sampled marker error, mm | Error at B, mm |
|---|---:|---:|
| Required activation $a(t)$ used incorrectly as excitation | 34.5855 | 1.53503 |
| Correct command held at 60 Hz | 7.39932 | 0.03386 |
| Correct command held at 240 Hz | 1.84896 | 0.00212 |
| Correct command linearly interpolated from 10 Hz | 4.16082 | 1.71718 |
| Correct command linearly interpolated from 30 Hz | 0.47032 | 0.19073 |
| Correct command linearly interpolated from 60 Hz | 0.11780 | 0.04769 |
| Correct command linearly interpolated from 120 Hz | 0.02947 | 0.01192 |
| Correct command linearly interpolated from 240 Hz | 0.00737 | 0.00298 |

Feeding activation back through the excitation filter delays the response again. Using the right commands but holding each for an entire display frame produces a substantial in-motion error. Checking the last frame alone would favor the 60 Hz held command over the interpolated one in this example, even though the held version has a much larger worst path error. The result is specific to this smooth reach.

Linear interpolation requires the next sample to be known in advance. A preplanned shot supplies it. A live controller should interpolate a forecast plan or use its actual hold law in the optimization. A new unforeseen player input cannot be interpolated backward in time. Do not smooth across a declared discontinuity such as a latch release.

## 49.9 Plan for our own implicit timestep

The continuous calculation is a useful reference. For the actual proposed solver, the planner can work backward through the exact discrete rules used in [chapter 46](46-coupled-step.md). This section uses start-of-step inertia, bias and gravity, endpoint joint stiffness and damping, exact activation for a held input and backward differences for the viscous fibres. It assumes no contact, no failure, fixed routing and the same taut branches.

### Choose consistent nodal poses and rates

Given desired nodal poses $q_0,\ldots,q_N$ at spacing $h$, set $v_0=0$ and

$$
v_{k+1}=(q_{k+1}-q_k)/h.
$$

A different independently keyed velocity need not satisfy this integrator. If exact endpoint velocity matters, the final two poses must agree for a stationary arrival. More conditions are needed for static internal equilibrium.

### Determine moments and route states

Compute the exact tendon moment required by this discrete step,

$$
d_{k+1}=M_k\frac{v_{k+1}-v_k}{h}+c_k+G_k+
K(q_{k+1}-q_A)+D_jv_{k+1}.
$$

At the endpoint take shared tension $T_{4,k+1}$ from the smooth plan, use 15 N on the opposing paths and solve all three remaining tensions with §49.3. This is one feasible distribution for the check. It does not optimize a new discrete objective. The nodal force and length equations then give

$$
\begin{aligned}
\delta_{i,k+1}&=-R_i^\mathsf T(q_{k+1}-q_A)
-(T_{i,k+1}-T_i(0))/k_t,\\
a_{i,k+1}&=\frac{T_{i,k+1}-P_i(\delta_{i,k+1})
-c_f(\delta_{i,k+1}-\delta_{i,k})/h}{F_i},\\
u_{i,k}&=\frac{a_{i,k+1}-\alpha a_{i,k}}{1-\alpha},
\qquad\alpha=e^{-h/\tau_a}.
\end{aligned}
$$

Check every bound before accepting the sequence. A clipped excitation no longer delivers the requested tension. At 240 steps per second the constant command for the interval from 245.833 ms to 250 ms, in path order, is approximately

$$
u_{59}=(0.646584,0.841677,0.718518,0.258111,0.036720,0.066040,0.174896).
$$

The endpoint activations become $(0.590140,0.821943,0.708480,0.225053,0.040838,0.068126,0.167869)$. The corresponding first four tensions are $(186.04278,176.93181,87.49118,34.96895)$ N. Compare with the continuous instantaneous values in §49.6. The finite-step planner is solving a slightly different set of equations.

### Forward discrete verification

Start at A and apply only those held inputs. Let $A_i=k_i+c_f/h$, $\beta_i=k_t/(A_i+k_t)$ and $\kappa_i=A_i\beta_i$. For fixed total route length the new force-balanced tension would be

$$
\bar T_i=T_{i,k}+\beta_i[F_i a_{i,k+1}+P_i(\delta_{i,k})-T_{i,k}].
$$

With the unknown motion included, $T_{k+1}=\bar T-h\,\operatorname{diag}(\kappa_i)R^\mathsf T v_{k+1}$. Substitution gives

$$
\begin{aligned}
\mathcal A_k&=M_k+hD_j+h^2[K+R\operatorname{diag}(\kappa_i)R^\mathsf T],\\
\mathcal A_k v_{k+1}&=M_k v_k+h[R\bar T-c_k-G_k-K(q_k-q_A)],\\
q_{k+1}&=q_k+h v_{k+1}.
\end{aligned}
$$

Evaluate this forward from actual states, recovering the fibre displacements and tensions after each step. At 240 Hz, following every prescribed pose sample recovers the sampled hand path to numerical roundoff, but leaves a terminal joint speed of up to $4.77\times10^{-8}$ rad/s, a maximum activation difference from the steady hold of $3.61\times10^{-5}$ and a maximum terminal tension difference of 0.00224 N. Tiny differences are enough to demonstrate that prescribing a static final frame alone does not impose the internal state.

### Give the backward differences enough history to settle

For a separate exact static-state test, set $q_{N-3}$ through $q_N$ equal to $q_B$, and use the endpoint shared tension on those four samples. The pose reaches B three intervals early. At 240 Hz this is 12.5 ms. The speed is then zero by $N-2$, the calculated joint acceleration is zero by $N-1$, and the fibre difference vanishes by $N$. The new command from $N$ onward equals the steady activation. This is a permitted candidate only if arrival **by** the deadline and a small path tolerance are acceptable. For an exact first-arrival requirement, constrain the approach explicitly or change the discretization. The reference continuous movement reaches B at exactly one second.

| Physics rate | Maximum marker error using continuous commands sampled at step start | Maximum marker error after discrete inversion and the four identical end poses |
|---:|---:|---:|
| 60 Hz | 7.66081 mm | 0.011978 mm |
| 120 Hz | 3.95039 mm | 0.0004079 mm |
| 240 Hz | 2.00585 mm | 0.00001330 mm |
| 480 Hz | 1.01065 mm | 0.000000424 mm |

Errors are relative to the original ninth-degree path at the solver nodes. In the last column, the small remaining path discrepancy is the explicitly introduced early plateau. At 240 Hz the discrete command range with that plateau is about 0.00446 to 0.94353. The final speed and tension differences are below $10^{-10}$ rad/s and $10^{-10}$ N in the ideal arithmetic check. Between-node motion, early arrival and the response to any disturbances must be evaluated separately. The results do not establish that a numerically exact inverse of a coarse integrator is a physically accurate substitute for a converged simulation.

**Design implication.** Preserve the continuous reference, numerical solver version, physics rate and command hold convention separately. Changing the rate or the integrator can require a new command plan. A baked skeleton carries the realized pose history, so playback does not need the original excitation pulses.

## 49.10 What if the animator shortens the reach to 0.8 seconds?

Keep the initial and terminal states unchanged. Re-evaluate the ninth-degree trajectory, derivatives, rigid moments and base sharing at $D=0.8$ s, retaining $\eta=9.74354158$ N for comparison. Simply playing the original excitations 25% faster would change the response of the filters. Recalculate the forces first.

### Find exactly which constraint fails

With $T_5=15$ N, the opposing shoulder route lengthens at $0.05v_s$. The passive spring on this path is slack. Consequently

$$
a_5=\frac{15-100(0.05)v_s}{300},\qquad
u_5=\frac{15-5v_s-0.20\dot v_s}{300}.
$$

At $t=0.3806$ s the shoulder travels at about 3.17094 rad/s and accelerates at 7.49677 rad/s². Thus $u_5\approx-0.007847$. At about 0.4182 s the requested activation itself falls to −0.00523. Both are impossible. The viscous force during lengthening already exceeds the 15 N selected for the resisting path. Changing the shared positive muscle alone cannot change this row.

### Use the opposing pair to repair the plan

Add the same transient tension $\rho\psi$ to both $T_1$ and $T_5$. The two shoulder moment arms are equal and opposite, so the net moment changes by exactly zero. The bump preserves both endpoint states. It does change internal loads, fibre lengths and commands. Recalculate them. The command correction has the form of §49.5 with coefficients +1 on paths 1 and 5 and zero elsewhere. Specifically,

$$
g_5=\frac{\psi+0.045\dot\psi+0.0002\ddot\psi}{300},\qquad
u_{5,\rm new}=u_{5,\rm old}+\rho g_5 .
$$

For each sample with $g_5>0$, requiring $u_{5,\rm new}\ge0$ gives $\rho\ge -u_{5,\rm old}/g_5$. The largest such lower bound over 4,001 sampled instants is about **2.3145 N**. Requiring at least 0.005 excitation raises that particular bound to about 3.7919 N. Other bounds and both paths must still be checked. Choose **5 N** for the demonstration. At midreach the opposing tension becomes 20 N and its positive counterpart gains the same 5 N. This is a transient co-contraction choice, with no claim of minimum effort.

| Result for the 0.8 s shot | Constant opposing tension | Both shoulder paths gain $5\psi$ N |
|---|---:|---:|
| Minimum opposing shoulder excitation | −0.007847 | +0.009082 |
| Minimum opposing shoulder activation | −0.005228 | +0.011241 |
| Maximum excitation across the rig | 0.957075 | 0.956776 |
| Net shoulder moment change from the correction | — | 0 N m |
| Status for this model | Violates two lower bounds | Passes the sampled checks |

Replaying the repaired continuous plan with 1,536 RK4 steps over 0.8 s and a 0.2 s hold gives a worst sampled marker error below $10^{-9}$ m. This is a conditional result for an authorized change in internal load. With an injured tendon, a hard 15 N opposing cap, fatigue or a different nonlinear passive force, the same repair might be prohibited. Increasing co-contraction can consume capacity and increase internal loading. It does not guarantee greater stiffness in this linear rig.

## 49.11 What belongs in the animator's review

| Artist-facing decision | Save as an input | Calculate and expose |
|---|---|---|
| Hand movement | Start, goal, deadline, hold, orientation and tolerances | Actual path, speed, peak and endpoint errors, first arrival and retained support |
| Timing | Locked graph or permitted change in progress | Departure compatibility, peak rates and proposed alternatives |
| Muscle intent | Prepared state, bracing, inhibition, activation limits and allowed load redistribution | Excitation, activation, active pull, passive contribution, tension and torque per path |
| Injury and assistance | Which paths may carry active or passive load, support permissions | First violated bound, affected joint, time, available alternatives and any assistance used |
| Verification | Error limits, command interpolation, physical rate and intended output | State drift, convergence, constraint margins and failure or contact events |

For example, at 0.3806 s in the faster shot the review should identify the **opposing shoulder path**, the requested negative excitation, the viscous load and the available co-contraction change. A generic message that the arm is too weak would suggest the wrong edit. At the frame-15 sample of the one-second shot, the artist should be able to inspect $u_1$, $a_1$, $T_1$ and the shared shoulder contribution separately.

In standalone and [Blender](28-blender-host.md) let the animator compare the authored curves, the continuous plan and the accepted simulated action. Keep full-precision commands and state checkpoints in the project. Bake only the approved local joint transforms, root motion and any intended prop animation into the receiving file. Check the delivered hand marker in [Godot and Unreal](29-game-hosts.md). A live interruption requires new observations and a fresh remaining-horizon plan as in [§48.8](48-muscle-planner.md).

**What this experiment establishes.** Under the disclosed model there is a continuous command history for the one-second loaded motion, and a faster version can be recovered by adjusting internal load. The timing and muscle tuning changes are explicit. Full anatomical validation, unmodeled delays, robustness to disturbances, general multi-contact planning, optimality beyond the chosen family and live performance are separate questions.
