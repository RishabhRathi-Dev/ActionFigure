# 52 · Designing a tail from its movements

[Master guide](README.md) · [Original S-bend](50-custom-muscles.md) · [Placement theory](51-muscle-placement.md) · [Artist's controls](53-placement-controls.md)

**For this three-joint tail, the smallest layout uses four routes at 500 ms per stroke, six at 250 ms and eight at 220 ms. At 200 ms even all eight fail.** Each layout must perform the same eight bends and their returns. Only the timing changes. A different guide library, more powerful muscles, a different timing curve, a moving base or permission to deviate from the path can change every count.

![Minimum layouts of the same three-joint tail at five movement durations.](figures/tail-layouts.svg)

These are original mechanical calculations for a hypothetical rig. The count comes from testing all 256 subsets and bounding the continuous command demand between time samples. Independent forward dynamics checks are included below. These are ideal transmission results. They do not establish that a particular surface has enough room for every guide or that biological tissue can deliver the assumed forces.

## 52.1 Specify the body, movement list and allowed hardware

Extend the static example in [§50.4](50-custom-muscles.md). Three uniform slender rods rotate in a horizontal plane about vertical hinges. The base is fixed. Joint angles are relative to the preceding link. Gravity and the supporting bearings exert no yaw moment. There are no obstacles or contact changes. Arms, feet and bone names play no role.

| Property | Root | Middle | Tip |
|---|---:|---:|---:|
| Link length, m | 0.20 | 0.15 | 0.10 |
| Rod mass, kg | 0.30 | 0.20 | 0.10 |
| Joint stiffness about zero, N m/rad | 4 | 2 | 1 |
| Joint damping, N m s/rad | 0.08 | 0.04 | 0.02 |
| Effective pulley radius, mm | 20 | 10 | 5 |

Use eight target postures $q=0.30\sigma$ rad, where $\sigma$ runs through the eight triples of signs. From the straight neutral pose, move to each target and return along the same joint-space line. Each one-way stroke lasts $D$ seconds. A stationary hold may separate strokes. For $r=t/D\in[0,1]$,

$$
f(r)=35r^4-84r^5+70r^6-20r^7,\qquad
q_{\rm out}=0.30\sigma f(r),\quad
q_{\rm back}=0.30\sigma[1-f(r)] .
$$

This choice has zero speed, acceleration and jerk at the ends. Use the same geometry and one installed set of paths across all 16 strokes. Exact tracking is required. The animator may try a different curve in a separate search.

### What the route labels mean

Each drive pulls a distinct cable from the base, through ideal guides and concentric pulley grooves at the root, middle and tip, to a distal attachment. A positive sign means increasing the corresponding joint angle shortens this route. A negative sign reverses that leverage. The ideal path length is $L=L_0-\sum_j h_j s_j q_j$, with $h=(0.020,0.010,0.005)$ m/rad and route sign vector $s$. A signed pulley radius represents the effective path derivative. A freely spinning idler by itself does not guarantee that derivative. The guide and drum assembly must enforce it.

| Route | Root | Middle | Tip | Opposite route |
|---|---:|---:|---:|---|
| A | +20 mm | +10 mm | +5 mm | A′ reverses all signs |
| B | +20 mm | −10 mm | −5 mm | B′ reverses all signs |
| C | −20 mm | +10 mm | −5 mm | C′ reverses all signs |
| D | −20 mm | −10 mm | +5 mm | D′ reverses all signs |

For instance the S-bend $(+,-,+)$ is the sign pattern of C′. It can also be produced by three cooperating paths. Allow at most one copy of each of the eight routes, independent, no guide interference, no extra travel or power limits in the baseline. Each route has a 100 N active force scale, direct tension $T_i=100a_i$ N, excitation $0\le u_i\le1$ and a common activation time constant $\tau=0.040$ s. Tension zero is allowed with ideal cable take-up. There is no compliant series element, fatigue, command slew bound or additional delay in this count. [Chapter 49](49-planned-reach.md) solves a different compliant model.

## 52.2 Prove the static minimum before simulating

Divide each required joint moment by the corresponding effective radius. This yields an equivalent load vector $d$ in newtons, not three separate physical forces. For each static target,

$$
d_j=K_j q_j/h_j=60\sigma_j.
$$

The unprimed columns form the sign matrix

$$
U=\begin{bmatrix}
1&1&-1&-1\\
1&-1&1&-1\\
1&-1&-1&1
\end{bmatrix},\qquad U\mathbf1=0,\qquad UU^\mathsf T=4I_3.
$$

The eight-route matrix is $S=[U,-U]$. All target loads are corners of a cube containing a neighbourhood of zero. Because the sign matrix is constant across poses, their nonnegative span requires all three directions and both signs. [The positive-spanning proof](51-muscle-placement.md) gives a lower bound of four. It would be wrong to use this argument across different poses with arbitrary changing moment arms.

Four suffice. Install A, B, C and D. For a target equal to one of their columns times 60, pull that path at 60 N. For its opposite, pull each of the three other routes at 60 N because the columns sum to zero. Adding 20 N to every route for either solution keeps the same net joint moments while avoiding zero tension. At $(+,-,+)$, the tensions $(80,80,20,80)$ N produce $(1.20,-0.60,0.30)$ N m. These are possible static allocations. The moving calculation below chooses its own time-compatible allocation.

Two patterns survive at count four, all unprimed or all primed. Both are mathematically equivalent under sign reversal. An artist may prefer one because of existing attachments or visible anatomy.

## 52.3 Derive a dynamic feasibility test for this special rig

At each time compute the required **net actuator moment** $\mu=M\ddot q+c+Kq+B\dot q$, where $B$ here denotes the diagonal joint damping matrix. Let $d_j=\mu_j/h_j$ as above. Define $w_i=100u_i$ N. Then

$$
ST=d,\qquad \tau\dot T+T=w,\qquad 0\le w_i\le100
$$

on installed paths. Absent paths have zero tension and command. Because every time constant is identical and the routing is constant,

$$
\boxed{Sw=b,\qquad b=d+\tau\dot d.}
$$

This is an equation on **commands**. Instantaneous tension feasibility alone tests $d$. The added rate term is what distinguishes a slow curl from a fast one.

**Why the test is sufficient under these assumptions.** Let $e=ST-d$. A command history satisfying the boxed equation gives $\tau\dot e+e=0$. Start with $e(0)=0$, for example with a balanced neutral preload. Then $e(t)=0$. Each first-order actuator starting in its permitted range stays in range under admissible excitation. Actual tensions need not equal commands. After a stroke, internal tensions can redistribute during a hold while their net moments stay correct. If each individual tension must be at a prescribed value at a checkpoint, add that requirement separately.

This reduction fails with a varying sign matrix, unequal activation time constants, nonlinear force generation, an additional speed constraint or compliant series dynamics. For example, differentiating $S(q)T$ then contributes $\dot S T$. Keep those coupled equations in the general planner. The constrained force-set idea is related to [bounded wrench feasibility](https://www-sop.inria.fr/hephaistos/PDF/gouttefarde_merlet_icra2007.pdf#page=2). The specific dynamic test above is derived here.

### Test one installed subset using four intervals

Define four signed paired commands $x_i=w_i-w_{i'}$. If an unprimed path exists it can supply at most +100 N. Its primed partner supplies down to −100 N. Let $\ell_i$ be −100 or 0 according to whether the primed path exists, and $h_i^w$ be 100 or 0 according to whether the unprimed one exists. Thus $\ell_i\le x_i\le h_i^w$. We now need $Ux=b$.

Since $UU^\mathsf T=4I$ and the only null direction of $U$ is the all-ones vector, all solutions are

$$
p=\tfrac14 U^\mathsf T b,\qquad x=p+c_0\mathbf1.
$$

Each coordinate imposes an interval on $c_0$. The solution exists exactly when

$$
\boxed{\max_i(\ell_i-p_i)\le\min_i(h_i^w-p_i).}
$$

Choose the midpoint of that intersection. Set $w_i=\max(0,x_i)$ and $w_{i'}=\max(0,-x_i)$, then divide by 100 to recover excitation. This constructs a control schedule for every passing layout. It minimizes neither energy nor fatigue. For volume limits or a common command signal the independent intervals may no longer be appropriate.

### Check all poses and both directions with six numbers

The condition is equivalent to $p_i-p_j\le h_i^w-\ell_j$ for every ordered pair. The movement list is symmetric under $q\mapsto-q$, so it includes the negative demand as well. Define $E_{ij}=\max_{\rm strokes,\,time}|p_i-p_j|$. Each unordered pair must satisfy

$$
E_{ij}\le\min(h_i^w-\ell_j,\ h_j^w-\ell_i).
$$

For distinct indices the right side can be 0, 100 or 200 N. A demand above 100 N forces both directions of both involved pairs to exist. Above 200 N, even all routes fail.

| Duration per stroke | AB | AC | AD | BC | BD | CD | Minimum routes |
|---|---:|---:|---:|---:|---:|---:|---:|
| 500 ms | 63.71 | 62.86 | 64.01 | 60.39 | 61.55 | 63.09 | 4 |
| 300 ms | 75.58 | 77.04 | 86.61 | 62.36 | 69.26 | 73.04 | 4 |
| 250 ms | 85.74 | 98.12 | **130.22** | 64.41 | 77.24 | 81.16 | 6 |
| 220 ms | **110.42** | **131.66** | **176.37** | 66.82 | 86.51 | 89.50 | 8 |
| 200 ms | 138.14 | 165.47 | **222.82** | 69.41 | 97.27 | 97.71 | Infeasible |

Entries are sampled maxima in equivalent command newtons. The between-sample bound in §52.6 verifies the comparisons that determine the counts. These entries are not individual cable tensions.

## 52.4 Why a faster action changes the design

At 250 ms, the AD value exceeds 100 N. Install A, A′, D and D′. The BC demand is positive in both directions. A single remaining path in the B or C pair can provide only one sign of that difference. At least two further routes are necessary. A, B, C, D, A′ and D′ satisfy all six tests. This proves the minimum six. At 220 ms, AB, AC and AD all exceed 100, requiring all four pairs. At 200 ms AD exceeds the 200 N limit. Adding another copy of a route would change the library.

**A specific instant that defeats a four-muscle rig.** During the $(+,+,+)$ outward stroke with $D=0.25$ s, at phase $r=0.18695$ or 46.7375 ms,

$$
\begin{aligned}
d&=(77.2069,\ 60.0810,\ 24.3592)^\mathsf T\ {\rm N},\\
\dot d&=(1711.6850,\ 1367.2126,\ 646.7987)^\mathsf T\ {\rm N/s},\\
b&=(145.6743,\ 114.7695,\ 50.2311)^\mathsf T\ {\rm N},\\
p&=(77.6687,-4.8316,-20.2840,-52.5532)^\mathsf T\ {\rm N}.
\end{aligned}
$$

Using tension alone, the range of $U^\mathsf T d/4$ is 68.644 N, which fits four unprimed routes. For the commands the range of $p$ is 130.222 N. No common offset fits all four in $[0,100]$. Tension at that instant could be produced, but its required rate of change rules out the timing.

For the six-route choice the offset interval is approximately $[20.2840,22.3313]$ N. Its midpoint gives the following simultaneous command.

| A | B | C | D | A′ | D′ |
|---:|---:|---:|---:|---:|---:|
| 98.976% | 16.476% | 1.024% | 0% | 0% | 31.246% |

The additional D′ path supplies the otherwise unavailable sign at this instant. Other instants and the reflected stroke also need A′. A whole movement list can justify a route that appears idle in one pose.

### Exhaustive subset check

There are $2^8=256$ subsets, including the empty set. The numbers below count passing layouts with the given installed size. None with fewer than four pass.

| Requirement | 4 installed | 5 | 6 | 7 | 8 |
|---|---:|---:|---:|---:|---:|
| Eight static holds, or the 500 ms or 300 ms set | 2 | 8 | 16 | 8 | 1 |
| 250 ms set | 0 | 0 | 4 | 4 | 1 |
| 220 ms set | 0 | 0 | 0 | 0 | 1 |
| 200 ms set | 0 | 0 | 0 | 0 | 0 |
| 500 ms, keep A and C′ installed | 0 | 2 | 8 | 6 | 1 |
| 500 ms, repeat after any one route is removed | 0 | 0 | 0 | 0 | 1 |

A required path can be installed and idle. Requiring an actual minimum contribution on a particular shot is a separate constraint. Single-loss testing here means running the action again from a compatible prepared state with one route absent. It does not claim safe recovery during a rupture. At 250 ms, losing one of A, A′, D or D′ removes a necessary path, so even eight cannot provide that single-loss guarantee.

## 52.5 Reproduce the dynamic demand without differentiating noisy pose keys

Use an overdot for physical time and a prime for normalized phase. For outward motion,

$$
\begin{aligned}
f'&=140r^3(1-r)^3,\\
f''&=420r^2(1-r)^2(1-2r),\\
f'''&=840r(1-r)(1-5r+5r^2).
\end{aligned}
$$

Multiply by $0.30\sigma$ and divide by $D,D^2,D^3$ respectively to get joint rates, accelerations and jerk. Reverse these derivative signs on return. Let $\theta_i=\sum_{j\le i}q_j$, $\omega_i=\dot\theta_i$, $\alpha_i=\ddot\theta_i$ and $\gamma_i=\dddot\theta_i$. The vector along rod $i$ is $e_i=l_i(\cos\theta_i,\sin\theta_i)^\mathsf T$. Let $P$ rotate a vector through positive 90°. Differentiation gives

$$
\begin{aligned}
\dot e_i&=\omega_iPe_i,\\
\ddot e_i&=\alpha_iPe_i-\omega_i^2e_i,\\
e_i^{(3)}&=(\gamma_i-\omega_i^3)Pe_i-3\omega_i\alpha_i e_i .
\end{aligned}
$$

Let $O_j$ be the sum of preceding rod vectors and $C_i=O_i+e_i/2$ its mass centre. Form their derivatives by the same sums. With $I_i=m_i l_i^2/12$, $a_{ij}=C_i-O_j$ and the planar cross product $x\times y=x_1y_2-x_2y_1$, compute

$$
\begin{aligned}
\mu_j&=K_jq_j+B_j\dot q_j+
\sum_{i\ge j}\left[m_i a_{ij}\times\ddot C_i+I_i\alpha_i\right],\\
\dot\mu_j&=K_j\dot q_j+B_j\ddot q_j+
\sum_{i\ge j}\left[m_i(\dot a_{ij}\times\ddot C_i+
a_{ij}\times C_i^{(3)})+I_i\gamma_i\right].
\end{aligned}
$$

Use $\mu_j/h_j$ and $\dot\mu_j/h_j$ in §52.3. This is the planar inverse dynamics of the specified rods including the direction change of each lever. [Lynch and Park on inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/) and [the coupled-step derivation](46-coupled-step.md) give the underlying mechanics.

## 52.6 Check the gaps between samples

Sampling alone might miss a violation. The following explicit derivative bound is deliberately conservative. It applies to the prescribed polynomial, fixed cable radii and horizontal rods in this experiment.

From the polynomials, bounds on the absolute first four phase derivatives of $f$ are $F=(2.1875,26.25,210,1260)$. In particular $f''''=840(1-2r)(1-10r+10r^2)$, giving the last bound. Each absolute link angle derivative is bounded by $A_k=0.9F_k$ because at most three joint angles contribute. By differentiating the rotating unit direction and using the triangle inequality, its four derivative norms are bounded by

$$
\begin{aligned}
L_1&=A_1,\qquad L_2=A_2+A_1^2,\\
L_3&=A_3+3A_1A_2+A_1^3,\\
L_4&=A_4+4A_1A_3+3A_2^2+6A_1^2 A_2+A_1^4 .
\end{aligned}
$$

Here $L_k$ are dimensionless derivative bounds. Let $s_i$ be the distance along the chain from base to mass centre $i$, and $s_{ji}$ from hinge $j$ to that centre. For example $s=(0.10,0.275,0.40)$ m. Define $C_j^*=\sum_{i\ge j}m_i s_{ji}s_i$ and $I_j^*=\sum_{i\ge j}I_i$. They equal $(0.034125,0.012125,0.002)$ and $(0.0014583333,0.0004583333,0.0000833333)$ kg m² respectively.

For a product $a_{ij}\times C_i''$, the first phase derivative has two terms. The second has three with coefficients 1, 2 and 1. Bound the lever by its chain distance and each derivative by that distance times $L_k$. Together with joint stiffness and damping this yields bounds on $|d'_j|$ and $|d''_j|$,

$$
\begin{aligned}
P_j &=\frac{1}{h_j}\left[
\frac{C_j^*(L_1L_2+L_3)+I_j^* A_3}{D^2}
+0.30 K_jF_1+\frac{0.30 B_j F_2}{D}\right],\\
Q_j &=\frac{1}{h_j}\left[
\frac{C_j^*(L_2^2+2L_1L_3+L_4)+I_j^* A_4}{D^2}
+0.30 K_jF_2+\frac{0.30 B_j F_3}{D}\right].
\end{aligned}
$$

Thus $|b'_j|\le P_j+(\tau/D)Q_j$. Any two distinct columns of $U$ differ in precisely two signs. The derivative of their projected difference $p_i-p_j$ is bounded by half the sum of the corresponding two $b$ bounds. For $N$ equal phase intervals the nearest sample is at most $1/(2N)$ away. An upper bound on the unobserved excess of each maximum is therefore the sum of the two largest $b$ bounds divided by $4N$.

Use $N=20{,}000$ per stroke, including both endpoints. Mirror symmetry gives identical absolute pair differences under sign reversal. The calculation evaluated four representative sign triples in both directions and used reflection for their negatives.

| Stroke | Conservative upper allowance above a sampled maximum |
|---|---:|
| 500 ms | 0.149 N |
| 300 ms | 0.553 N |
| 250 ms | 0.902 N |
| 220 ms | 1.277 N |
| 200 ms | 1.660 N |

For the close 250 ms AC comparison the measured 98.1199 N plus 0.902 N remains below 100 N. AD already exceeds 100 N at a known instant. The analogous comparisons establish the counts in §52.4. A directly measured violation needs no upper allowance. These are analytic bounds on sampling error with ordinary floating-point evaluation and ample rounding margins, not a formal machine-checked interval arithmetic proof.

## 52.7 Forward check using the chosen routes

As an independent numerical cross-check, calculate commands with the midpoint rule of §52.3, initialize each installed actuator at its balanced neutral command, and integrate the actual states. For each of the eight bend directions follow the outward stroke immediately with its return. Start each two-stroke trial at the same balanced neutral state. No prescribed angle resets or joint tracking motors enter the forward mechanics.

Recalculate the moving inertia and velocity bias from the actual mass-centre Jacobians at each evaluation, separately from the inverse cross-product calculation. Integrate

$$
\dot T=(w-T)/\tau,\qquad
M(q)\dot v=\operatorname{diag}(h)ST-c(q,v)-Kq-Bv,\qquad \dot q=v .
$$

Use [classical fourth-order Runge–Kutta](https://web.mit.edu/10.001/Web/Course_Notes/Differential_Equations_Notes/node5.html) with commands evaluated at each stage and no rounding of the control tables. The table gives the worst sampled tip-position error in metres over the eight out-and-back trials for each layout.

| Duration and installed paths | 240 intervals per stroke | 480 intervals | 960 intervals |
|---|---:|---:|---:|
| 500 ms, A B C D | $4.60\times10^{-10}$ | $2.87\times10^{-11}$ | $1.79\times10^{-12}$ |
| 250 ms, A B C D A′ D′ | $3.43\times10^{-10}$ | $2.13\times10^{-11}$ | $1.33\times10^{-12}$ |
| 220 ms, all eight | $3.10\times10^{-10}$ | $1.93\times10^{-11}$ | $1.20\times10^{-12}$ |

As expected when inverting a smooth ideal model, the tracking errors decrease under time refinement. They check consistency of this mathematical construction. A different command hold, solver clock, contact model or actuator requires re-evaluation. [Chapter 49](49-planned-reach.md) measures these delivery effects in a different example.

## 52.8 What would invalidate the layout in a real asset?

**Travel.** At the $(+,+,+)$ and $(-,-,-)$ holds, route A needs an end-to-end path length change of $0.60(0.020+0.010+0.005)=0.021$ m. A minimum four-route solution contains either A or A′. With a taut series tendon of stiffness 20,000 N/m and the 20 N common static offset in §52.2, tension on the shortening path rises from 20 to 80 N. The tendon extends 3 mm. The fibre must shorten by **24 mm**, although the path moves only 21 mm. With any permissible static offsets from 0 to 40 N, the tension increase is at least 20 N, so 22 mm of fibre excursion is necessary. A 21 mm fibre allowance invalidates every four-route solution for that amended model. A new search is required.

**Physical realization.** Eight ideal sign patterns may require multiple grooves, crossovers, deflectors and space the tail cannot supply. A maximum path length, speed cap, guide reaction or restricted attachment surface can eliminate candidates. Inspired routing drawings should be converted into actual local guide coordinates and checked on the full motion. See [Megaro et al.](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=5) for a different, quasi-static guide-placement problem.

**Damage.** A lost tendon can release stored energy and change the feasible controls faster than the remaining actuators can respond. Test the event at specified times. A statically recoverable layout is weaker evidence than safe dynamic continuation.

**Delivery.** Use the same approved geometry in standalone and [Blender](28-blender-host.md). For [Godot and Unreal](29-game-hosts.md), verify the delivered tail curvature and tip trajectory after the host's interpolation and compression. The counts here are physical route counts. They do not determine the count of exported bones, artist controls or animation keys.
