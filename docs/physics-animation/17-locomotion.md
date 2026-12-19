# 17 · How a character starts, steps, balances and stops

[Master analysis](README.md) · [Joint and contact dynamics](11-characters.md) · [Physical demand](15-demand.md) · [Real-time response](18-realtime.md) · [Artist controls](19-controls.md)

A character stands still. A mark lies 1.20 m ahead. Both feet must finish at the mark and the character must be at rest. The first moving foot will be the right one. **What moves first?**

In the human example below, the centre of pressure under the feet moves backwards and to the right while the centre of mass starts forwards and to the left. The right foot initially carries **more** load, then unloads and leaves the floor. At the other end, touching down on the mark still leaves half a second of braking and weight transfer. A path drawn between the two positions describes very little of the action.

This chapter works through that motion, compresses it from 4.4 to 3.5 seconds, and tests a 3-second deadline. It then asks which of four legs a quadruped can lift. The examples use **fictional parameters** and analytically derived values. No numbers below are physiological limits, measured human performance or a claim of full-body simulation.

| Question | Result under the stated assumptions |
|---|---|
| Can a 71 kg figure move 1.20 m in seven swings over 4.4 s? | Yes for the horizontal foot trajectories and the simplified balance model. The largest horizontal ground force is 94.67 N. |
| Can the same steps fit 3.5 s? | Yes after moving the pressure points within the soles. Holding them at the foot references throughout single support fails the specified preparation shape. |
| Can those seven swings fit 3 s? | No under the specified swing shape, limits and minimum support times. They require at least 191 intervals at 60 fps. |
| Can a change of foot placements rescue 3 s? | A five-swing alternative passes the same reduced checks. It needs a longer reach and more horizontal force. |
| Can the 40 kg quadruped lift any leg that leaves a supporting triangle? | One candidate passes the simplified torque check in the chosen starting posture. Another keeps the projected mass inside the triangle but overloads a joint. |

## 17.1 What must a walk specify?

The world is right-handed. Positive X is forward, positive Y is the character's left, and positive Z is up. Write $c=(c_x,c_y)$ for the horizontal projection of the **whole character's centre of mass** (COM), $v=\dot c$, and $p=(p_x,p_y)$ for the **centre of pressure** (CoP) on the level ground. A frame number $f$ in this chapter means time $f/60$ s. Frames 0 and 264 bound 264 time intervals. The shot has 265 samples if both endpoints are stored. These display times do not determine the solver's internal step.

A physically meaningful walk needs answers to five questions.

1. **What reaches B?** Here the COM projection goes from $(0,0)$ to $(1.20,0)$ m. Both feet also finish with their longitudinal reference at 1.20 m. A pelvis marker and the whole-body COM generally follow different paths.
2. **What counts as stopping?** Here initial and terminal COM velocities vanish, the pressure returns under the COM, and both feet end planted. A full-body stop would additionally require zero joint rates and a feasible static load distribution.
3. **Which parts can touch the world, and when?** During single support one foot carries the load. During double support the load can transfer between feet. A foot in swing cannot supply a ground reaction.
4. **What shape and grip does the ground offer?** Footprints, local slopes, friction, clearance and moving platforms restrict the available force and moment. This chapter begins with stationary, flat, nonadhesive contacts.
5. **What can the mechanism produce?** A landing may be geometrically reachable yet require excessive swing speed, knee torque, ankle moment or instantaneous power. [Demand and capacity](15-demand.md) and [the articulated-body equations](11-characters.md) supply the next checks.

The split between foot placement, motion of the mass and full-body tracking is common in locomotion planning. [Tedrake's *Highly-articulated Legged Robots*](https://underactuated.mit.edu/humanoids.html) explains both the benefit of this decomposition and the limits of simplified dynamics. [Dai, Valenzuela and Tedrake](https://groups.csail.mit.edu/robotics-center/public_papers/Dai14.pdf) demonstrate how full kinematics, contact forces and overall momentum can instead be considered together.

## 17.2 How pressure creates motion

### What a pair of feet can push against

Let $N_i\ge0$ be the normal force at a grounded point $p_i$. At a finite foot, $p_i$ may be the individual pressure centre within its sole. With positive total normal load,

$$
p=\frac{\sum_i N_i p_i}{\sum_i N_i}.
$$

The fractions $N_i/\sum_j N_j$ are nonnegative and sum to one. Consequently the combined pressure point lies in the convex hull of the loaded regions. It can lie **between** the feet over empty space. Two equal vertical loads at $y=\pm0.10$ m have a resultant at $y=0$ even if no skin, sole or floor sensor touches there.

On a common horizontal plane, the resultant ground wrench at this point has zero moment about the two horizontal axes. This is the zero-moment point (ZMP) in the flat-ground convention. A twisting moment about the vertical axis can remain. These equivalences and qualifications are derived in [MIT's discussion of pressure and ZMP](https://underactuated.mit.edu/humanoids.html). On stairs or with a hand on a rail, analyse the separate contact forces and moments. The two-dimensional hull on the floor no longer captures every possible load.

### From moment balance to the linear inverted pendulum

Use three assumptions for the walking calculation.

- The COM moves at constant height $h$ above the common floor.
- The rate of change of angular momentum about the COM has zero horizontal components.
- The only external loads are uniform gravity and ground reactions.

Then $F_z=mg$ and $F_x=m\ddot c_x$. The Y component of the ground moment about the COM is $-h F_x-(p_x-c_x)F_z$. Setting it to zero yields $h\ddot c_x=g(c_x-p_x)$. Taking the X component gives the same relation along Y. Thus the **linear inverted pendulum model** (LIPM) is

$$
\omega=\sqrt{g/h},\qquad
\ddot c=\omega^2(c-p),\qquad
p=c-\frac{h}{g}\ddot c.
$$

These equations follow from [the centroidal momentum equations](11-characters.md) and agree with [*Benchmarking of DCM based architectures*, equations 6–8](https://arxiv.org/pdf/1911.13233#page=5). Gravity sets a natural timescale $\omega^{-1}$ in seconds. The mass cancels from the acceleration relation and returns when converting the motion into forces.

**Read the sign.** Moving pressure behind the COM produces forward acceleration. Moving it ahead produces braking. A pressure point to the right accelerates the mass to the left. During a dynamic step the COM projection may leave the planted footprint while the pressure remains inside it. Requiring the COM projection to stay over the foot throughout would remove valid dynamic possibilities.

With variable height $h(t)$ and changing angular momentum $L_C$, the same two moment components instead give

$$
p_x=c_x-\frac{mh\ddot c_x+\dot L_{C,y}}{m(g+\ddot h)},\qquad
p_y=c_y-\frac{mh\ddot c_y-\dot L_{C,x}}{m(g+\ddot h)}.
$$

These expressions assume the same external loads, common horizontal contact plane and $g+\ddot h>0$. They show why torso rotations, arm swings, crouching or an external prop can change the required pressure. For a carried object, define the system to include its mass and inertia, or keep its interaction forces and moments explicitly. During flight the denominator vanishes and a pressure trajectory no longer exists.

### Why the first movement can be opposite the step

In [a human experiment on weight distribution and gait initiation](https://www.frontiersin.org/journals/human-neuroscience/articles/10.3389/fnhum.2017.00127/full), investigators examined 15 adults under three loading conditions. The paper describes the initial backward pressure shift and the shift towards the future swing leg. The COM accelerates forward and toward the future stance leg. The size of the lateral adjustment changed with initial loading. [A separate study of accurate forward stepping](https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2021.691307/full) examined how target size and distance relate to the state at lift-off.

The examples below reproduce this qualitative mechanism. Their particular distances, timings and pressures are consequences of selected geometric and dynamic constraints. These experiments do not establish a universal preparatory pose or a fixed duration for every humanoid.

## 17.3 Why landing position and landing time belong together

A moving character can stand over the correct point and still be falling away from it. It helps to separate the two components of the pendulum motion,

$$
\xi=c+\frac v\omega,\qquad
\eta=c-\frac v\omega,\qquad
c=\frac{\xi+\eta}{2},\qquad
v=\frac{\omega}{2}(\xi-\eta).
$$

The divergent component of motion (DCM) is $\xi$. Differentiating and substituting the LIPM equation gives

$$
\dot\xi=\omega(\xi-p),\qquad \dot\eta=-\omega(\eta-p).
$$

With fixed pressure over an interval $\Delta$,

$$
\xi_1=p+e^{\omega\Delta}(\xi_0-p),\qquad
\eta_1=p+e^{-\omega\Delta}(\eta_0-p).
$$

A deviation in $\xi$ grows under an unchanged pressure programme. A deviation in $\eta$ decays. If pressure could be placed instantly at $\xi$ and held there, $\xi$ would stay fixed and the COM would approach that point with exponentially decaying speed. This **asymptotic capture** differs from arriving exactly at rest at a specified finite time. It also requires pressure to be reachable. A point well outside the present sole can demand a step, an angular-momentum response or help from another contact.

Let $b$ denote the desired DCM offset from the next foot reference at its touchdown. Then the candidate foot location, before reach and terrain checks, is

$$
u_{\mathrm{next}}=p+e^{\omega\Delta}(\xi_0-p)-b.
$$

Setting $b=0$ selects the instantaneous capture location at touchdown for the ideal fixed-pressure case. Continuing a walk usually leaves a nonzero offset. A subsequent double-support transfer still has to be planned. [Khadiv et al., equations 2–5 and the DCM offset discussion](https://arxiv.org/pdf/1704.01271#page=3), use this coupling of step time and placement for a biped. Their viability claims depend on their walking model and their humanoid demonstrations use simulation.

### How to calculate a finite walk with pressure transfers

Use constant pressure in each single-support period and linear interpolation in each transfer, including the two halves of preparation and settling. Within one interval let $p(t)=p_0+ut$ with duration $\Delta$ and $u=(p_1-p_0)/\Delta$. Substituting this affine pressure into the two differential equations gives the exact endpoint relations

$$
\begin{aligned}
\xi_0&=p_0+\frac u\omega+
e^{-\omega\Delta}\left(\xi_1-p_1-\frac u\omega\right),\\
\eta_1&=p_1-\frac u\omega+
e^{-\omega\Delta}\left(\eta_0-p_0+\frac u\omega\right).
\end{aligned}
$$

For the first equation, $\xi-p-u/\omega$ grows at rate $\omega$ in forward time, so the expression shown relates its earlier value to the later one. For the second, $\eta-p+u/\omega$ decays at the same rate. Both displayed relations therefore use a decaying exponential. Setting $u=0$ recovers the constant-pressure case. Splitting a segment at any interior time gives its continuous trajectory. This derivation extends the constant-pressure solution just cited.

**An independent way to check the numbers.** Subtract the pressure line from the mass trajectory and write $d=c-p$. Within the interval $\ddot d=\omega^2 d$, so $d(t)$ is a linear combination of $\cosh(\omega t)$ and $\sinh(\omega t)$. Matching position and velocity at the start gives the forward step

$$
\begin{aligned}
c_1&=p_1+(c_0-p_0)\cosh(\omega\Delta)
+\frac{v_0-u}{\omega}\sinh(\omega\Delta),\\
v_1&=u+\omega(c_0-p_0)\sinh(\omega\Delta)
+(v_0-u)\cosh(\omega\Delta).
\end{aligned}
$$

At a change of pressure slope, carry $c$ and $v$ continuously and use the new $u$ on the next interval. This second calculation was used to check all four admissible timing examples in this chapter. Starting from rest and using unrounded pressure knots, the largest component discrepancy at any knot across all four plans was below $10^{-9}$ m for position and $10^{-9}$ m/s for velocity in the arithmetic check. This confirms agreement of two evaluations of the same ideal model. The uncertainty in real contacts is far greater.

Choose $A=(0,0)$ and $B=(1.20,0)$ m. A rest-to-rest solution must have

$$
\xi(0)=\eta(0)=A,\qquad \xi(T)=\eta(T)=B.
$$

The examples have a useful symmetry. Time reversal reflects the forward coordinate about the midpoint and preserves the lateral coordinate,

$$
p_x(T-t)=1.20-p_x(t),\qquad p_y(T-t)=p_y(t).
$$

Let $q=(q_x,q_y)$ be the unknown midpoint of preparation. Use $(1.20-q_x,q_y)$ at the midpoint of settling. All other pressure knots are specified. Given the desired $\xi(T)=B$, the backward equation makes $\xi(0)$ an affine function of $q$. The horizontal axes separate. If either component has the form $b_0+b_1q_j$, then the required $q_j=-b_0/b_1$ whenever $b_1\ne0$.

**Why two unknowns suffice.** For this symmetry, $(1.20-\xi_x(T-t),\xi_y(T-t))$ satisfies the $\eta$ equation with initial value $A$. Thus a solution with $\xi(0)=A$ also has $\eta(T)=B$. With asymmetric feet, unequal end phases or a turn, one generally needs more freedom in the pressure trajectory to satisfy both end conditions.

## 17.4 The 4.4-second walk, from footprint to force

### Geometry and contact schedule

Use a mass of 71 kg, $h=1$ m, $g=9.81$ m/s², $\omega=3.13209195$ s⁻¹ and weight 696.51 N. The left and right foot references stay on tracks $y=+0.10$ and $-0.10$ m. A flat sole at $x_f,y_f$ covers $x_f-0.10$ through $x_f+0.15$ and $y_f-0.05$ through $y_f+0.05$ m. The reference is intentionally offset from the geometric centre of this footprint.

Both feet start at $x=0$. Preparation occupies 0–30. Each moving foot spends 24 intervals in swing. Six transfers take 6 intervals each. Settling occupies 234–264. The numbers are **clock boundaries**. Landing ends the swing and begins the next phase at the same instant. The 4.4 s total is $(30+7\cdot24+6\cdot6+30)/60$.

| Swing | Moving foot | Lift → landing frames | Time (s) | Moving foot X (m) | Single-support pressure (X, Y) in m | Next two-foot phase |
|---:|---|---|---|---|---|---|
| 1 | Right | 30 → 54 | 0.50 → 0.90 | 0 → 0.20 | 0, +0.10 | 54–60 |
| 2 | Left | 60 → 84 | 1.00 → 1.40 | 0 → 0.40 | 0.20, −0.10 | 84–90 |
| 3 | Right | 90 → 114 | 1.50 → 1.90 | 0.20 → 0.60 | 0.40, +0.10 | 114–120 |
| 4 | Left | 120 → 144 | 2.00 → 2.40 | 0.40 → 0.80 | 0.60, −0.10 | 144–150 |
| 5 | Right | 150 → 174 | 2.50 → 2.90 | 0.60 → 1.00 | 0.80, +0.10 | 174–180 |
| 6 | Left | 180 → 204 | 3.00 → 3.40 | 0.80 → 1.20 | 1.00, −0.10 | 204–210 |
| 7 | Right | 210 → 234 | 3.50 → 3.90 | 1.00 → 1.20 | 1.20, +0.10 | 234–264 |

The sequence of forward landing increments is 0.20 m until closing. The distance a single foot travels between its own placements is 0.40 m for the five middle swings. Confusing the two underestimates swing demands by a factor of two. The final step brings the trailing foot level. Both feet finish at X = 1.20 m.

![Human centre of mass, pressure and divergent component over the 4.4 s walk](figures/walk.svg)

### Solve the preparation movement

Set $p(0)=A$, $p(15/60)=q$ and $p(30/60)=(0,0.10)$ m, with the corresponding reflection at the end. At each double support, pressure moves along the line joining successive support points in the table. Substitution in the backward relation of section 17.3 gives the following rounded affine equations, in metres,

$$
\begin{aligned}
\xi_x(0)&=0.012950357446+0.376519303319 q_x,\\
\xi_y(0)&=0.023216097325+0.376523034475 q_y.
\end{aligned}
$$

Setting both to zero gives

$$
q\approx(-0.034394936280,-0.061659168760)\ \mathrm m.
$$

At frame 15 the pressure is 34.4 mm behind and 61.7 mm right of the initial midpoint. If the two pressure centres share the same X coordinate and stay on their respective lateral reference lines, the left fraction of normal force is $(q_y+0.10)/0.20=0.19170$. This places **133.52 N on the left and 562.99 N on the right**. The COM at this instant is already about 3.62 mm forward and 6.50 mm left. At frame 30 the right foot is unloaded and the left supplies 696.51 N. At frame 57, halfway through the first two-foot transfer, the feet each carry 348.255 N under the chosen linear load split.

### Complete boundary values

Each pair is in world X, Y order. The force column is the magnitude $m\|\ddot c\|$ for both horizontal directions combined. The table rounds the results of the continuous solution. Its pressure entries are unsuitable as exact inputs for long open-loop playback.

| Frame | Pressure $p$ (m) | COM $c$ (m) | Velocity $v$ (m/s) | DCM $\xi$ (m) | Horizontal force (N) |
|---:|---|---|---|---|---:|
| 0 | 0, 0 | 0, 0 | 0, 0 | 0, 0 | 0 |
| 15 | -0.03439, -0.06166 | 0.00362, 0.00650 | 0.04438, 0.07955 | 0.01779, 0.03190 | 54.36 |
| 30 | 0, 0.10000 | 0.02453, 0.03343 | 0.11738, 0.08140 | 0.06200, 0.05942 | 49.41 |
| 54 | 0, 0.10000 | 0.10666, 0.01576 | 0.34566, -0.18102 | 0.21702, -0.04204 | 94.67 |
| 60 | 0.20000, -0.10000 | 0.14379, -0.00352 | 0.37021, -0.17507 | 0.26198, -0.05941 | 77.77 |
| 84 | 0.20000, -0.10000 | 0.28357, -0.00720 | 0.41780, 0.15430 | 0.41696, 0.04206 | 86.98 |
| 90 | 0.40000, 0.10000 | 0.32688, 0.00978 | 0.42289, 0.15555 | 0.46190, 0.05945 | 80.88 |
| 114 | 0.40000, 0.10000 | 0.47859, 0.00905 | 0.43241, -0.15971 | 0.61665, -0.04195 | 83.73 |
| 120 | 0.60000, -0.10000 | 0.52315, -0.00840 | 0.43326, -0.15940 | 0.66148, -0.05929 | 83.28 |
| 144 | 0.60000, -0.10000 | 0.67685, -0.00840 | 0.43326, 0.15940 | 0.81518, 0.04249 | 83.28 |
| 150 | 0.80000, 0.10000 | 0.72141, 0.00905 | 0.43241, 0.15971 | 0.85946, 0.06004 | 83.73 |
| 174 | 0.80000, 0.10000 | 0.87312, 0.00978 | 0.42289, -0.15555 | 1.00814, -0.03988 | 80.88 |
| 180 | 1.00000, -0.10000 | 0.91643, -0.00720 | 0.41780, -0.15430 | 1.04983, -0.05647 | 86.98 |
| 204 | 1.00000, -0.10000 | 1.05621, -0.00352 | 0.37021, 0.17507 | 1.17441, 0.05238 | 77.77 |
| 210 | 1.20000, 0.10000 | 1.09334, 0.01576 | 0.34566, 0.18102 | 1.20370, 0.07356 | 94.67 |
| 234 | 1.20000, 0.10000 | 1.17547, 0.03343 | 0.11738, -0.08140 | 1.21295, 0.00744 | 49.41 |
| 249 | 1.23439, -0.06166 | 1.19638, 0.00650 | 0.04438, -0.07955 | 1.21054, -0.01890 | 54.36 |
| 264 | 1.20000, 0 | 1.20000, 0 | 0, 0 | 1.20000, 0 | 0 |

At the middle of the shot, frame 132, $c=(0.60000,-0.02384)$ m and $v=(0.36024,0)$ m/s. At frame 234 both feet are in their final places but the COM is still 24.53 mm short longitudinally and moving forward at 0.11738 m/s. Pressure moves beyond X = 1.20 m to brake it. Cutting on the last footfall and forcing the character to stop there would introduce a discontinuity.

### Are the pressures and forces possible throughout the interval?

The pressure points for single support lie on the correct sole. In double support any linear interpolation between two permitted points is attainable by shifting their fractions of total normal load. For preparation and settling, an interpolation of the load distributions at successive knots gives the same result. All weights remain nonnegative. This is one valid load distribution. The COM trajectory alone does not uniquely identify how every patch of a foot is loaded.

Assume an isotropic Coulomb friction limit, no additional free moments and a common friction coefficient. The minimum coefficient consistent with the **aggregate** demand at any time is

$$
\mu_{\mathrm{req}}(t)=\frac{\|F_{xy}\|}{F_z}=\frac{\|c-p\|}{h}.
$$

In this ideal model a matching force distribution exists. Give each supporting point its normal fraction of the total horizontal force. All contact forces then have the same horizontal-to-vertical ratio and their resultant passes through the COM. This checks the [friction cones](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-1-friction/) and the chosen net moment. Actual joint limits or additional contact moments can still rule it out.

**Why the table is sufficient for this peak.** Within a segment of affine pressure let $d=c-p$. Then $\ddot d=\omega^2 d$ and

$$
\frac{d^2}{dt^2}\|d\|^2=2\|\dot d\|^2+2\omega^2\|d\|^2\ge0.
$$

A convex function on a closed interval attains a maximum at an endpoint. Checking all segment boundaries therefore captures this peak even between displayed frames. The largest $\mu_{\mathrm{req}}$ is 0.135916 at frames 54 and 210, requiring 94.67 N horizontally. The argument applies to this particular pressure choice. It gives no corresponding guarantee for peak joint torque, swing acceleration or body clearance.

### Why rounding a pressure table can spoil an otherwise exact walk

A constant-pressure DCM error doubles every $\ln(2)/\omega=0.2213$ s if future pressure is unchanged. Across 4.4 s the open-loop error multiplier is $e^{\omega T}\approx966{,}276$. One can check the sensitivity by rounding only the two midpoint coordinates to $(-0.034395,-0.061659)$ m, reflecting them at the end, and starting from exact rest. The backward affine equations give a small mismatch in the **required** initial DCM. The actual terminal DCM error is its negative multiplied by $e^{\omega T}$. Including the decaying component, the final COM misses by about +11.6 mm in X and −30.7 mm in Y. This is a sensitivity of the ideal open-loop system. A character tracking a measured state should adjust its pressure and steps continually. A static illustration may round numbers freely as long as the trajectory is derived before rounding.

## 17.5 From a landing target to a foot trajectory

The pressure analysis says which foot must support weight and how much. It leaves the moving foot underdetermined. Let one swing start at $t_0$, last $T_s$ seconds and cover horizontal distance $d>0$ on its track. Define

$$
s=\frac{t-t_0}{T_s},\qquad Q(s)=10s^3-15s^4+6s^5,\qquad
x_f=x_0+dQ(s),\qquad 0\le s\le1.
$$

The foot is stationary in world space during adjacent planted periods. The function gives zero speed and acceleration at both endpoints. [Chapter 12](12-motion-selection.md) derives the minimum integrated squared jerk property under these boundary conditions. This polynomial models a deliberate smooth swing. A rolling heel-to-toe contact requires its own pivot and contact timing.

For a flat floor a simple **proposed** vertical arch is $z_f=z_{\mathrm{floor}}+64H_fs^3(1-s)^3$. It has height $H_f$ at mid-swing and zero first and second derivatives at each end. With $H_f=0.05$ m and $d=0.20$ m, the first foot reference at frame 42 is $(0.10,-0.10,0.05)$ m. This treats the reference as a sole point. A foot with pitch and thickness needs a test of its entire swept surface. Near a step edge, the toe and heel can require different clearance times. A single symmetric arch can fail even if its peak exceeds the obstacle height.

### Derive a lower bound on each swing

Differentiating with respect to $s$ yields $Q'=30s^2(1-s)^2$ and $Q''=60s(1-s)(1-2s)$. Speed peaks at $s=1/2$. The two extrema of acceleration occur at $s=(3\pm\sqrt3)/6$ from $Q'''=0$. The chain rule gives

$$
v_{\mathrm{peak}}=\frac{15d}{8T_s},\qquad
a_{\mathrm{peak}}=\frac{10d}{\sqrt3\,T_s^2},\qquad
T_{s,\min}=\max\left(\frac{15d}{8V},
\sqrt{\frac{10d}{\sqrt3 A_f}}\right).
$$

Choose **horizontal foot** speed limit $V=2$ m/s and acceleration limit $A_f=16$ m/s². These are hypothetical demands on the foot reference. Vertical clearance, joint limits and total three-dimensional speed have separate tests. With boundaries restricted to display frames the minimum interval count is $\lceil60T_{s,\min}\rceil$.

| Swing distance | Speed lower bound (s) | Acceleration lower bound (s) | Minimum intervals at 60 fps | Example intervals | Actual peak speed (m/s) | Actual peak acceleration (m/s²) |
|---:|---:|---:|---:|---:|---:|---:|
| 0.20 m | 0.18750 | 0.26864 | 17 | 24 | 0.9375 | 7.2169 |
| 0.40 m | 0.37500 | 0.37992 | 23 | 24 | 1.8750 | 14.4338 |
| 0.20 m | 0.18750 | 0.26864 | 17 | 17 | 1.3235 | 14.3838 |
| 0.40 m | 0.37500 | 0.37992 | 23 | 23 | 1.9565 | 15.7162 |
| 0.30 m | 0.28125 | 0.32902 | 20 | 21 | 1.6071 | 14.1392 |
| 0.60 m | 0.56250 | 0.46530 | 34 | 34 | 1.9853 | 10.7879 |

The larger placement in the last row is limited mainly by speed. The short closing swing is limited by acceleration. This change in the binding constraint explains why the number of footsteps and the motion shape matter as much as the total distance.

## 17.6 Retiming the same walk to 3.5 seconds

### First attempt — speed up every pose

Keeping the same geometric trajectory but executing it in a shorter time multiplies velocity by $r=T_{\mathrm{old}}/T_{\mathrm{new}}$, acceleration by $r^2$ and jerk by $r^3$. These factors follow by differentiating $x_{\mathrm{new}}(t)=x_{\mathrm{old}}(rt)$. Inertial loads change, while gravitational load remains the same. For a prescribed path, the relevant general framework is [Modern Robotics on time scaling under actuator limits](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-4-time-optimal-time-scaling-part-2-of-3/).

Here $r=4.4/3.5=1.25714$. The 0.40 m swing now needs 2.3571 m/s and 22.8112 m/s². Both exceed the assumed bounds. There is a second failure. If the COM follows the same path on the new clock, the required pressure at the matching phase becomes

$$
p_{\mathrm{new}}=c-r^2(c-p_{\mathrm{old}}).
$$

Just before the landing that originally occurred at frame 84, the right sole covers $y=-0.15$ through $-0.05$ m. The original COM has $c_y=-0.00720367$ m and the original $p_y=-0.10$ m. The rescaled pressure would have $p_y=-0.15386$ m, about 3.86 mm outside that sole. The other foot is still in the air immediately before landing. Replaying the poses more quickly violates the simplified contact model even if joint motors were unlimited.

### Second attempt — protect swing duration

Keep every swing at 24 intervals, reduce every intervening transfer to 3 intervals, and give preparation and settling 12 each. The total becomes $12+7(24)+6(3)+12=210$ intervals, exactly 3.5 s. The horizontal swing limits now pass. Repeating the boundary-value calculation **at the original single-support pressure locations** gives

$$
q=(-0.16200226,-0.17347376)\ \mathrm m.
$$

At this point both feet are still at X = 0. The combined footprint permits a minimum X of −0.10 m and a minimum Y of −0.15 m. The required pressure exceeds both ranges. This rules out the chosen one-midpoint preparation profile with these fixed support locations. It leaves freedom to move pressure within each stance foot.

### Third attempt — change pressure within the soles

Choose single-support lateral pressure at $+0.075$ m on the left and $-0.075$ m on the right, 25 mm inward from each reference. Move the first longitudinal pressure point 40 mm backwards and the last 40 mm forwards. Keep the five middle longitudinal coordinates. These offsets are design choices. The following values use the same exact affine-transfer equations as before.

| Swing | Moving foot | Lift → landing frames | Foot X at landing (m) | Stance pressure X, Y (m) | Next two-foot phase |
|---:|---|---|---:|---|---|
| 1 | Right | 12 → 36 | 0.20 | −0.04, +0.075 | 36–39 |
| 2 | Left | 39 → 63 | 0.40 | 0.20, −0.075 | 63–66 |
| 3 | Right | 66 → 90 | 0.60 | 0.40, +0.075 | 90–93 |
| 4 | Left | 93 → 117 | 0.80 | 0.60, −0.075 | 117–120 |
| 5 | Right | 120 → 144 | 1.00 | 0.80, +0.075 | 144–147 |
| 6 | Left | 147 → 171 | 1.20 | 1.00, −0.075 | 171–174 |
| 7 | Right | 174 → 198 | 1.20 | 1.24, +0.075 | 198–210 |

The new preparation midpoint at frame 6 is $q=(-0.077753590406,-0.130105319563)$ m. Its reflected settling value at frame 204 is $(1.277753590406,-0.130105319563)$ m. Both lie inside the combined support regions.

**One explicit pressure split.** At the preparation midpoint select individual sole pressures at the same $q_x$, with $y=\pm0.14$ m. Each lies within its corresponding sole. The left fraction is $(0.14+q_y)/0.28=0.035338$, giving about 24.61 N left and 671.90 N right. At frame 12 the left foot alone carries the load. Interpolating the entire set of point loads between successive knots preserves nonnegative contact weights. This choice idealises the speed at which load can shift. During a 3-interval transfer of the full weight, each foot's normal load changes at a magnitude of $696.51/0.05=13{,}930.2$ N/s, twice the 4.4 s case. Whether the body can generate that change requires more data.

| Frame | Pressure $p$ (m) | COM $c$ (m) | Velocity $v$ (m/s) | DCM $\xi$ (m) | Horizontal force (N) |
|---:|---|---|---|---|---:|
| 0 | 0, 0 | 0, 0 | 0, 0 | 0, 0 | 0 |
| 6 | -0.07775, -0.13011 | 0.00128, 0.00214 | 0.03845, 0.06434 | 0.01355, 0.02268 | 107.30 |
| 12 | -0.04000, 0.07500 | 0.00847, 0.01185 | 0.10049, 0.09795 | 0.04056, 0.04312 | 55.45 |
| 36 | -0.04000, 0.07500 | 0.10333, 0.00572 | 0.43424, -0.13250 | 0.24197, -0.03658 | 110.88 |
| 39 | 0.20000, -0.07500 | 0.12591, -0.00117 | 0.45119, -0.13138 | 0.26996, -0.04312 | 72.85 |
| 63 | 0.20000, -0.07500 | 0.29127, -0.00266 | 0.48108, 0.12297 | 0.44487, 0.03660 | 81.12 |
| 66 | 0.40000, 0.07500 | 0.31573, 0.00379 | 0.48279, 0.12325 | 0.46987, 0.04314 | 76.85 |
| 90 | 0.40000, 0.07500 | 0.48823, 0.00344 | 0.48969, -0.12519 | 0.64458, -0.03653 | 79.12 |
| 93 | 0.60000, -0.07500 | 0.51308, -0.00311 | 0.49001, -0.12510 | 0.66953, -0.04305 | 78.57 |
| 117 | 0.60000, -0.07500 | 0.68692, -0.00311 | 0.49001, 0.12510 | 0.84337, 0.03684 | 78.57 |
| 120 | 0.80000, 0.07500 | 0.71177, 0.00344 | 0.48969, 0.12519 | 0.86811, 0.04341 | 79.12 |
| 144 | 0.80000, 0.07500 | 0.88427, 0.00379 | 0.48279, -0.12325 | 1.03841, -0.03556 | 76.85 |
| 147 | 1.00000, -0.07500 | 0.90873, -0.00266 | 0.48108, -0.12297 | 1.06232, -0.04192 | 81.12 |
| 171 | 1.00000, -0.07500 | 1.07409, -0.00117 | 0.45119, 0.13138 | 1.21815, 0.04078 | 72.85 |
| 174 | 1.24000, 0.07500 | 1.09667, 0.00572 | 0.43424, 0.13250 | 1.23532, 0.04802 | 110.88 |
| 198 | 1.24000, 0.07500 | 1.19153, 0.01185 | 0.10049, -0.09795 | 1.22361, -0.01943 | 55.45 |
| 204 | 1.27775, -0.13011 | 1.19872, 0.00214 | 0.03845, -0.06434 | 1.21100, -0.01840 | 107.30 |
| 210 | 1.20000, 0 | 1.20000, 0 | 0, 0 | 1.20000, 0 | 0 |

The pressure and total friction tests now pass for a common available coefficient of 0.16. The peak horizontal force rises to 110.88 N. A ground coefficient of 0.15 would pass the original force test and fail this one. This comparison holds the floor model fixed. Each plan still needs whole-body verification.

## 17.7 The 3-second deadline

### What can be ruled out?

Retain the original seven placements, quintic swings and horizontal limits. Also require at least 12 intervals each for preparation and settling, at least 3 per intervening double support, and a walking gait without simultaneous swings. Then the minimum number of intervals implied by those quantities alone is

$$
2(12)+6(3)+2(17)+5(23)=191,\qquad
191/60=3.18333\ \mathrm s.
$$

The deadline supplies 180. Even without frame quantisation, $0.4+0.3+2(0.26864248)+5(0.37991784)\approx3.13687$ s. The shortfall has a mechanical and scheduling cause under these assumptions. Increasing the numerical solver's iteration count cannot remove it.

The 191-interval lower bound is attainable **for the horizontal and reduced balance tests** with a further change of pressure. One example uses swings 12–29, 32–55, 58–81, 84–107, 110–133, 136–159 and 162–179, followed by settling to 191. Keep lateral pressure magnitudes at 0.075 m, use longitudinal offsets of −0.08 m on the first and +0.08 m on the last stance, and keep the middle five at the references. The midpoint is $(-0.090693633383,-0.098650688676)$ m. The peak horizontal force is 129.86 N and the minimum friction coefficient about 0.18644. The smallest heel-side margin at the preparation midpoint is about 9.31 mm. These figures leave little room for unmodelled constraints.

### Which change makes a 3-second candidate possible?

Allow a different step count. Try **five** swings landing at $0.30,0.60,0.90,1.20,1.20$ m. The intermediate distance travelled by an individual foot grows to 0.60 m. The new intervals use the last two rows of the swing table. This is one candidate for investigation, with the original horizontal limits, new footholds, and the same minimum transfer durations.

| Swing | Moving foot | Lift → landing frames | Foot X movement (m) | Stance pressure X, Y (m) | Next two-foot phase |
|---:|---|---|---|---|---|
| 1 | Right | 12 → 33 | 0 → 0.30 | −0.08, +0.075 | 33–36 |
| 2 | Left | 36 → 70 | 0 → 0.60 | 0.30, −0.075 | 70–73 |
| 3 | Right | 73 → 107 | 0.30 → 0.90 | 0.60, +0.075 | 107–110 |
| 4 | Left | 110 → 144 | 0.60 → 1.20 | 0.90, −0.075 | 144–147 |
| 5 | Right | 147 → 168 | 0.90 → 1.20 | 1.28, +0.075 | 168–180 |

The schedule uses $2(12)+4(3)+2(21)+3(34)=180$ intervals. With the shown pressures the required preparation midpoint is $(-0.091037213644,-0.110081162057)$ m. The setting at frame 174 is the reflected point $(1.291037213644,-0.110081162057)$ m. The same convex pressure construction works. The peak horizontal load is about 153.76 N and the friction requirement rises to about 0.22075.

| Frame | Pressure $p$ (m) | COM $c$ (m) | Velocity $v$ (m/s) | DCM $\xi$ (m) | Horizontal force (N) |
|---:|---|---|---|---|---:|
| 0 | 0, 0 | 0, 0 | 0, 0 | 0, 0 | 0 |
| 6 | -0.09104, -0.11008 | 0.00150, 0.00181 | 0.04502, 0.05444 | 0.01587, 0.01919 | 101.13 |
| 12 | -0.08000, 0.07500 | 0.01047, 0.00983 | 0.13405, 0.07717 | 0.05327, 0.03447 | 77.66 |
| 33 | -0.08000, 0.07500 | 0.12739, -0.00065 | 0.59968, -0.14296 | 0.31885, -0.04629 | 153.76 |
| 36 | 0.30000, -0.07500 | 0.15849, -0.00814 | 0.61580, -0.14511 | 0.35510, -0.05447 | 109.01 |
| 70 | 0.30000, -0.07500 | 0.43386, -0.00486 | 0.59878, 0.15960 | 0.62504, 0.04610 | 105.26 |
| 73 | 0.60000, 0.07500 | 0.46434, 0.00340 | 0.59834, 0.15924 | 0.65538, 0.05425 | 106.84 |
| 107 | 0.60000, 0.07500 | 0.73566, 0.00340 | 0.59834, -0.15924 | 0.92670, -0.04744 | 106.84 |
| 110 | 0.90000, -0.07500 | 0.76614, -0.00486 | 0.59878, -0.15960 | 0.95731, -0.05581 | 105.26 |
| 144 | 0.90000, -0.07500 | 1.04151, -0.00814 | 0.61580, 0.14511 | 1.23812, 0.03819 | 109.01 |
| 147 | 1.28000, 0.07500 | 1.07261, -0.00065 | 0.59968, 0.14296 | 1.26407, 0.04499 | 153.76 |
| 168 | 1.28000, 0.07500 | 1.18953, 0.00983 | 0.13405, -0.07717 | 1.23233, -0.01480 | 77.66 |
| 174 | 1.29104, -0.11008 | 1.19850, 0.00181 | 0.04502, -0.05444 | 1.21288, -0.01557 | 101.13 |
| 180 | 1.20000, 0 | 1.20000, 0 | 0, 0 | 1.20000, 0 | 0 |

| Candidate | Swing count | Mean forward speed (m/s) | Required peak horizontal force | Minimum common friction coefficient in this model |
|---|---:|---:|---:|---:|
| 4.400 s | 7 | 0.2727 | 94.67 N | 0.13592 |
| 3.500 s | 7 | 0.3429 | 110.88 N | 0.15919 |
| 3.1833 s | 7 | 0.3770 | 129.86 N | 0.18644 |
| 3.000 s | 5 | 0.4000 | 153.76 N | 0.22075 |

This is the trade an animator would review. The five-swing candidate reaches the same place sooner in a reduced model. It asks for more reach, more grip and a larger peak horizontal force. The longest swing reaches 1.9853 m/s against a 2 m/s limit. A minor change in terrain or timing may consume that reserve. If footprint placement is fixed by stepping stones or the performance must show seven swings, this alternative violates the brief.

## 17.8 A disturbance during a step

At frame 42 of the original walk the left foot is planted and the right is halfway to its first landing. There are 0.20 s remaining. Consider a horizontal impulse through the COM of $7.1$ N s along +X, adding $0.10$ m/s without angular impulse. Assume it acts after observing the nominal state. The [impulse law](01-mechanics.md) and the DCM relation give

$$
\Delta \xi_x(42)=\frac{0.10}{\omega}=0.0319275\ \mathrm m,\qquad
\Delta \xi_x(54)=e^{0.2\omega}\frac{0.10}{\omega}=0.0597332\ \mathrm m
$$

if no response occurs before touchdown. The nominal DCM at that time is $(0.217025,-0.042036)$ m. The disturbed forward component becomes about 0.276758 m. This is a **DCM** error. The COM has not instantly translated by 59.7 mm.

**Option 1. Use the existing support.** A constant forward pressure correction $\Delta p_x$ over the remaining $\Delta$ changes the final DCM error to

$$
e^{\omega\Delta}\Delta\xi_x(42)+(1-e^{\omega\Delta})\Delta p_x.
$$

Setting it to zero requires about 68.59 mm of forward pressure shift. The current sole extends 150 mm forward of its reference, so this horizontal test passes. Waiting 0.10 s before reacting leaves only 0.10 s for the correction. The unchanged terminal disturbance divided by $e^{0.10\omega}-1$ is then 162.40 mm, outside the sole. This comparison idealises an instantaneous change in pressure. Finite pressure rates, friction and ankle torque can reduce the usable range further. Matching $\xi$ alone leaves a decaying-component error that must be included in the remaining plan.

**Option 2. Move the landing.** Preserving the planned DCM offset $b$ at touchdown would move the right landing from X = 0.20 m to approximately 0.259733 m. Add a quintic displacement correction of 59.733 mm across the remaining 0.20 s. This starts with zero added velocity and acceleration, preserves the measured foot state, and ends with zero added velocity and acceleration at the new mark. Its extra peak horizontal speed and acceleration are 0.5600 m/s and 8.6217 m/s². By the triangle inequality the corrected path has peaks no greater than $0.9375+0.5600=1.4975$ m/s and $7.2169+8.6217=15.8386$ m/s², both within the chosen limits. This checks only the swing. Landing geometry, later pressure transfers and the final marked positions now require a fresh solve.

**Option 3. Change time and support together.** Earlier contact reduces the duration of unstable growth and reduces available swing time. Delayed contact does the reverse. If a desired landing is blocked, there may be no reachable step for the chosen time. Compare several reachable footholds and touchdown times, reconcile them with the current state and preserve the already executed segment. [Khadiv et al.](https://arxiv.org/abs/1704.01271) demonstrate step timing and location adaptation under disturbances. [Real-time response](18-realtime.md) addresses how much of a plan can be revised before the next event.

### What the reduced model leaves for the legs and torso

A chain with thigh and shank lengths $l_1,l_2$ can reach a hip-to-ankle distance $r$ only within $|l_1-l_2|\le r\le l_1+l_2$ before joint limits. For a planar pair with knee flexion zero when straight, $\cos\theta_k=(r^2-l_1^2-l_2^2)/(2l_1l_2)$. This is the same geometry as [the two-link analysis](11-characters.md). The hip is a point on the pelvis. Substituting the whole-body COM for that point can produce a false rejection or a false success.

A whole-body candidate must simultaneously maintain the mass-weighted COM, foot poses, contact velocities, allowed joint ranges, self-clearance, and the required changes in momentum. From [chapter 11](11-characters.md), for a floating base with joint torques $\tau$, generalised velocities $\nu$, contact forces $\lambda$ and external loads,

$$
M(q)\dot\nu+b(q,\nu)=S^{\mathsf T}\tau+J_c^{\mathsf T}\lambda+f_{\mathrm{other}}.
$$

With base velocities ordered first, the six unactuated equations expose any hidden force or torque needed at the base. Checking the remaining rows tests actuator demand. For example, a 40 mm longitudinal pressure offset under full weight creates a vertical-load contribution of $696.51(0.04)=27.86$ N m about the foot reference. An 80 mm offset doubles that to 55.72 N m. An ankle above the ground also sees a moment from horizontal force. The true ankle demand needs the complete foot free-body equation, including foot weight and acceleration. Those values are moment contributions at the stated reference.

[Dai et al.](https://groups.csail.mit.edu/robotics-center/public_papers/Dai14.pdf) reconcile joint-derived mass motion and angular momentum with the force plan and explicitly qualify actuator sufficiency. [Neunert et al.](https://arxiv.org/abs/1607.04537) explore a more difficult formulation where contact timings and locations can emerge from trajectory optimisation. A reduced pass is a useful filter before either computation. Preserve the distinction in the [artist-facing controls](19-controls.md).

## 17.9 Four legs — which one should move first?

[The extended quadruped trial](55-quadruped-movements.md) specifies a full four-beat walk, an aerial trot and a jump through landing. [The design comparison](56-quadruped-design.md) sizes one set of muscles for the three actions.

[Section 50.5](50-custom-muscles.md) works out the muscle commands that unload the hind-left paw at the prepared stance below.

A quadruped can have several geometrically possible support triangles. The useful question is whether the **remaining** legs can support the mass at a particular instant, within their load limits, while the free limb reaches a useful new contact.

Consider a quasi-static crawl on level ground. Slow the motion enough to neglect inertial forces and changes of angular momentum in each pose. Model each foot as a point that can supply an upward force. Gravity is the only other load in this static calculation. Each row tests one held pose. To start, change or stop the horizontal motion of the body between rows requires horizontal reactions. Check friction and the forces during transfer as in §17.10. Each swing advances one foot by 0.20 m along X with its Y coordinate unchanged.

| Symbol | Leg | Initial foot X, Y (m) | Final foot X, Y (m) |
|---|---|---|---|
| FL | Front left | +0.40, +0.18 | +0.60, +0.18 |
| FR | Front right | +0.40, −0.18 | +0.60, −0.18 |
| HL | Hind left | −0.40, +0.18 | −0.20, +0.18 |
| HR | Hind right | −0.40, −0.18 | −0.20, −0.18 |

The mass is 40 kg, giving a weight of 392.4 N. The initial COM projection is $(0.10,0)$ m. Each supporting leg has one **hypothetical** limiting joint with a 0.12 m perpendicular moment arm to its vertical ground reaction and 25 N m available for that reaction. This deliberately ignores limb weight, changes in leverage, actuator speed and other joints. Under these assumptions the vertical force ceiling is $25/0.12=208.33$ N per supporting leg. [The joint-load derivation](15-demand.md) explains why actual leverage changes with pose.

### Compute the support loads

Static balance of vertical force, pitch and roll requires

$$
\sum_i N_i=mg,\qquad \sum_i x_iN_i=mg\,c_x,\qquad \sum_i y_iN_i=mg\,c_y,\qquad N_i\ge0.
$$

With exactly three non-collinear feet in contact the three equations determine the three normal forces. Their fractions of total weight are the barycentric coordinates of the projected COM in that triangle. A negative fraction requires the ground to pull on the foot. A zero fraction places the point on the boundary, with no reserve in one direction. Four feet can leave freedom to redistribute the load. [McGhee and Frank](https://www.sciencedirect.com/science/article/pii/0025556468900904) analysed the static stability of quadruped creeping sequences. [Orsolino et al.](https://arxiv.org/abs/1903.07999) show why a geometric support region can include poses that fail actuator limits.

For the arithmetic, define $n_i=32N_i/(mg)$. One unit means 12.2625 N of force and 1.4715 N m of moment at the assumed lever arm. In the initial stance, the total front fraction is $(0.10+0.40)/0.80=0.625$. Equal left and right sharing gives a possible starting distribution $(10,10,6,6)$ in the order **FL, FR, HL, HR**. Several other distributions satisfy the same equilibrium.

**Before moving the left-side legs**, choose a small shift backwards and to the right, to $(0.075,-0.045)$ m. This is a chosen intermediate pose. The front legs must now carry $32(0.075+0.40)/0.80=19$ units, and the two left legs $32(-0.045+0.18)/0.36=12$ units. Writing $u=n_{\rm FL}$ gives the whole family

$$
(n_{\rm FL},n_{\rm FR},n_{\rm HL},n_{\rm HR})=(u,19-u,12-u,1+u).
$$

Unload one candidate by setting its load to zero while holding that COM fixed.

| Proposed first swing | Required loads in units of 1/32 weight, FL, FR, HL, HR | Verdict |
|---|---|---|
| HL | 12, 7, 0, 13 | Feasible for the assumed limit. Highest moment is 19.1295 N m |
| FL | 0, 19, 12, 1 | All three reactions positive, but FR needs 27.9585 N m |
| HR | −1, 20, 13, 0 | FL would need a downward ground reaction |
| FR | 19, 0, −7, 20 | HL would need a downward ground reaction |

Of these choices, only **hind left** passes both filters at this pose. The preference arises from the mass location and assumed capacity. At the original centred lateral position a symmetric alternative can start on the other side. A left-to-right reflection changes the foot order while preserving the physics of this symmetric example.

### The complete slow crawl

Now choose the cyclic order **HL → FL → HR → FR**. This is a lateral sequence, where the hind foot is followed by the forefoot on the same side. [An experimental quadruped locomotion study](https://www.frontiersin.org/journals/neurorobotics/articles/10.3389/fnbot.2020.607455/full) describes the same cyclic touchdown order beginning with the opposite side. [The Charlie robot study, figure 11](https://www.dfki.de/fileadmin/user_upload/import/8329_iStruct_JFR2.pdf#page=21) describes a crawl with one leg lifting in succession. The following geometry and loads are calculated for the fictional figure.

![Support triangles and projected COM through the four stages of the crawl](figures/crawl.svg)

Each row describes the period while the named leg is airborne. Its previous and future contacts are both excluded from the support triangle. Once it lands, use its **new** X in the next row. The four numbers always follow FL, FR, HL, HR.

| Swing | Foot X before → after (m) | COM projection X, Y (m) | Load units | Support loads in N | Largest joint moment (N m) | Nearest triangle edge (mm) |
|---|---|---|---|---|---:|---:|
| HL | −0.40 → −0.20 | 0.075, −0.045 | 12, 7, 0, 13 | 147.15, 85.84, 0, 159.41 | 19.1295 | 71.81 |
| FL | +0.40 → +0.60 | 0.075, −0.045 | 0, 16, 12, 4 | 0, 196.20, 147.15, 49.05 | 23.5440 | 51.45 |
| HR | −0.40 → −0.20 | 0.200, +0.045 | 7, 12, 13, 0 | 85.84, 147.15, 159.41, 0 | 19.1295 | 90.04 |
| FR | +0.40 → +0.60 | 0.200, +0.045 | 16, 0, 4, 12 | 196.20, 0, 49.05, 147.15 | 23.5440 | 41.04 |

**Why FL can now lift.** Immediately after the HL landing its X is −0.20 m. The same COM still requires 12 load units on the left when FL is lifted, all carried by HL. Put $n_{\rm FR}=v$ and $n_{\rm HR}=20-v$. Pitch balance gives

$$
0.40v-0.20(12)-0.40(20-v)=32(0.075)
\quad\Longrightarrow\quad v=16.
$$

Moving the hind contact forwards reduces the front-right demand from 19 to 16 units. That brings the moment from 27.9585 to 23.544 N m. The earlier step changes what the next step can do.

For each triangle edge between horizontal contact points $a$ and $b$, the perpendicular distance from $c$ to its supporting line is

$$
d_{ab}=\frac{|(b_x-a_x)(c_y-a_y)-(b_y-a_y)(c_x-a_x)|}{\|b-a\|}.
$$

The numerator is twice the triangle area, and dividing by base length gives its altitude. After checking containment using the reaction signs, the smallest of the three distances is the margin listed above. This is a geometric margin measured in millimetres. It does not measure the remaining torque or the impulse the character could absorb. In the most loaded rows only $25-23.544=1.456$ N m remains under the assumed cap. Increasing the moment arm from 0.12 to 0.13 m at 196.2 N would require 25.506 N m and invalidate those rows.

### How the character transfers weight between triangles

Use all four contacts to connect successive three-contact equilibria. The force on a newly planted foot begins at zero. The force on a departing foot ends at zero. Between two admissible distributions $N^{(a)},N^{(b)}$ over the **same fixed contact positions**, a convex interpolation with $0\le s\le1$ gives

$$
N(s)=(1-s)N^{(a)}+sN^{(b)},\qquad
c(s)=(1-s)c^{(a)}+sc^{(b)}.
$$

The three static equations are linear in $N$ and $c$. Therefore this interpolation satisfies them at every intermediate pose and preserves the simplified load caps. A smooth monotone time law such as $Q$ in section 17.5 can replace the interpolation fraction. This is a family of static equilibria, approached as the motion becomes slow.

| Four-foot interval | Change in projected COM (m) | What becomes possible |
|---|---|---|
| Initial hold → first lift | $(0.10,0)$ to $(0.075,-0.045)$ | HL reaches zero load |
| After HL landing | Hold $(0.075,-0.045)$ | Load moves onto the advanced hind foot so FL can leave |
| After FL landing | $(0.075,-0.045)$ to $(0.20,0.045)$ | Load moves across the body so HR can leave |
| After HR landing | Hold $(0.20,0.045)$ | FR is gradually unloaded |
| After FR landing → final hold | $(0.20,0.045)$ to $(0.30,0)$ | Initial load split $(10,10,6,6)$ works again on the translated footprint |

The feet and COM now finish 0.20 m forward of their respective starting positions. During each swing the limb has mass in a real articulated model. Maintaining the proposed aggregate COM may require opposite torso, spine or tail motion. The static calculation determines the support requirement and still leaves these joint trajectories unresolved.

## 17.10 When rhythm is enough, and when feedback must change it

### Phase, duty factor and the wave gait

A phase tells where a leg is in its cycle. The **duty factor** $\beta$ is the fraction of one cycle the leg spends in stance. For a periodic crawl, set the cycle duration to $P$ and assign each leg an offset $a_i$ measured in cycles from the start of HL swing. The leg's local cycle fraction is the fractional part of $t/P-a_i$. It swings for its first $1-\beta$ fraction and is in stance thereafter.

| Leg | Start offset in cycles | Swing window for $\beta=0.80$ | Following four-foot window |
|---|---:|---|---|
| HL | 0.00 | 0.00–0.20 | 0.20–0.25 |
| FL | 0.25 | 0.25–0.45 | 0.45–0.50 |
| HR | 0.50 | 0.50–0.70 | 0.70–0.75 |
| FR | 0.75 | 0.75–0.95 | 0.95–1.00 |

For four equal, evenly staggered swings, avoiding overlap requires $4(1-\beta)\le1$, so $\beta\ge0.75$. At equality there is no finite four-foot transfer interval. A duty factor of 0.80 provides $0.05P$ between consecutive swings. These are deductions from this particular schedule. Unequal durations, body movement and different foot orders change which contacts are feasible.

**A counterexample to relying on the phase diagram.** Try $P=2$ s while insisting on the static sequence above. Each four-foot window lasts 0.10 s. The middle transfer requires COM travel of

$$
L=\sqrt{(0.20-0.075)^2+(0.045+0.045)^2}=0.154029\ \mathrm m.
$$

A straight quintic move from rest to rest in 0.10 s requires about **88.93 m/s²** peak acceleration. With constant height and gravity as the only other load, the required friction coefficient from horizontal force alone would be $88.93/9.81\approx9.07$. Such a motion violates the slow-motion premise. A schedule can keep three feet grounded throughout and still be dynamically untenable.

For an illustrative available friction coefficient of 0.30, the same path and quintic profile require at least

$$
T_{\mathrm{transfer}}\ge
\sqrt{\frac{10L}{\sqrt3(0.30)g}}\approx0.5497\ \mathrm s.
$$

If this entire shift is confined to $0.05P$, then $P\ge10.99$ s from friction alone. That bound applies to the stipulated rest-to-rest transfer. A more capable gait begins moving the body sooner, carries velocity through the change of support, changes the duty factor, places the feet differently or accepts different three-foot poses. It must then solve the dynamic reactions. A slow static demonstration establishes the foot order and load feasibility at chosen poses. It provides no direct prediction of a fastest walking speed.

### Coupling oscillators without confusing rhythm with force

A central pattern generator (CPG) can represent a family of repeated motions. One phase-only form, adapted from the coupled hip oscillators in [*Combining Evolutionary and Adaptive Control Strategies for Quadruped Robotic Locomotion*](https://www.frontiersin.org/journals/neurorobotics/articles/10.3389/fnbot.2019.00071/full), is

$$
\dot\phi_i=2\pi f_i+
\sum_j K_{ij}\sin(\phi_j-\phi_i-\psi_{ij})+u_i.
$$

Here $\phi_i$ is a phase in radians, $f_i$ a natural frequency in cycles per second, $K_{ij}$ the rate of phase correction, and $\psi_{ij}$ the desired phase of leg $j$ relative to leg $i$. The term $u_i$ denotes a proposed sensory correction to phase rate. It has units of radians per second. For the offsets in the table, $\phi_i=2\pi(t/P-a_i)$, hence $\psi_{ij}=2\pi(a_i-a_j)$ modulo $2\pi$. The minus sign comes from defining offsets by **later swing starts**. Substituting these phases with $f_i=1/P$ and $u_i=0$ makes each coupling term vanish, so the proposed timing is a solution.

For two symmetrically coupled oscillators with equal frequency, equal positive gain $K$, opposite desired phase biases and zero sensory input, define $e=\phi_j-\phi_i-\psi_{ij}$. Subtracting the equations gives $\dot e=-2K\sin e$. For small errors $\dot e\approx-2Ke$, so the local phase-error time constant is $1/(2K)$. This establishes local recovery of **relative phase** in that pair. It says nothing about whether the floor can supply a particular force. An oscillator can keep perfect time while the character slips.

A trot can be represented by bringing diagonal legs into phase, for example HL and FR together, then HR and FL half a cycle later. With only two point supports the geometric support region collapses to a line segment. The earlier three-leg margin calculation cannot establish dynamic stability in that phase. [Owaki and Ishiguro's quadruped experiment](https://www.nature.com/articles/s41598-017-00348-9) shows transitions from walking to trotting and galloping in a particular robot with sensory feedback and oscillators. Its observations do not set a universal switching speed. A transition changes the supporting set and should be tested through the actual transfer, including the contacts that disappear.

### Event-based corrections for an animator

The table proposes responses for a simulated character. Every correction should be checked against current contacts, available torque and the remaining time.

| Observation | Immediate physical implication | Candidate revision to test |
|---|---|---|
| Toe touches before its planned landing | A ground reaction or impulse can begin early | Evaluate the actual contact normal and velocity. Shorten the swing or redirect pending motion around the obstacle |
| Foot reaches the planned landing time above a hole | The expected supporting force is absent | Retain available supporting contacts, check reach to a lower surface and extend or redirect the swing only while balance remains viable |
| Loaded foot starts sliding | The sticking assumption used in the plan has failed | Update the support location, use a sliding contact model and recompute a reachable placement |
| A leg loses available torque | The geometric triangle may still look safe | Recalculate force allocation with the lower cap. Shift the body or choose another leg before lifting |
| An attached object is picked up | Total mass, COM and required reactions change | Include the object's current motion and mass distribution, then reconsider preparation and stopping |
| The end mark is moved during swing | The remaining time for a smooth correction is shorter | Preserve current position and velocity, test the extra swing demand, and revise later footfalls if needed |

In a nonperiodic action such as starting, stopping, reaching sideways or stepping over a gap, the phase pattern supplies candidate timing. A contact decision compares those candidates against current momentum and the requested task. For a repeating cycle, [automatic gait discovery through contact optimisation](https://arxiv.org/abs/1607.04537) offers another way to explore timings. The evidentiary standard remains the same for a keyed, oscillator-driven, optimised or learned motion.

## 17.11 What to inspect in the finished motion

Watch a single foot from first contact to lift-off. A stationary, sticking patch should remain in one world location. During heel or toe roll the active patch can change. Then review the COM and pressure curves together. The most useful failure report identifies **the first instant at which the planned action loses a supporting force, an attainable pose or an available actuator**.

| Finding | What the mathematics establishes | What still needs the actual character |
|---|---|---|
| A swing fits the horizontal bound | The chosen polynomial can cover the stated distance in the requested time | Foot and toe clearance, three-dimensional speed, joint limits and ground impact |
| A pressure curve lies in the support hull | Normal forces can reproduce that pressure in the planar model | Friction, changes in load, achievable moments and full-body response |
| A DCM correction brings the unstable component back | One predicted future balance variable matches its target | Remaining position and velocity error, new contacts and the stopping plan |
| A static crawl passes the torque screen | Each proposed supporting load fits one assumed moment arm and cap | Other joints, posture-dependent leverage, dynamic transfer and terrain |
| The feet reach B | Their final markers are placed | Whether the mass, limbs and carried objects have actually come to rest |

The fastest plan in a reduced model is useful as a candidate and a statement of what it costs. The final animation needs the [physical rig](13-rig.md), [actuator and contact analysis](15-demand.md), any [changed capacities](16-condition.md), [real-time response](18-realtime.md) and [author controls](19-controls.md) to agree about the same contacts and clock.

[Return to the master analysis](README.md)
