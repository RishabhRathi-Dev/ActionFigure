# 58 · How a 3D quadruped balances, walks, runs and turns

[Master design](README.md) · [Footfall planning](17-locomotion.md) · [Original gait trials](55-quadruped-movements.md) · [3D rig and placement](57-quadruped-3d.md) · [Jump and control](59-quadruped-control.md)

**Balancing is the ability to produce the required forces and moments now and reach a state from which the next support is still possible.** A paw may be in contact while the ankle cannot sustain the required moment. An airborne body has no support polygon yet can be perfectly on course for a safe landing.

This chapter uses the 40 kg assembly of chapter 57. Its standing mass centre is $(0.0342,0,0.4065)$ m relative to the geometric footprint origin. The numerical examples distinguish a static standing pose, a constant-height turning instant, and a dynamically changing centre-of-mass trajectory. They are tests of increasing scope. A passing contact calculation still needs a joint, muscle and collision solution.

## 58.1 The six equations that every movement must respect

For segment $j$ let $c_j$ be its centre of mass, $I_j^W$ its rotational inertia about that centre expressed in world axes, and $\omega_j$ its angular velocity. Let $C$ be the whole-body centre of mass, $P$ linear momentum and $H_C$ angular momentum about $C$. Then

$$
C=\frac{\sum_j m_j c_j}{m},\qquad
P=m\dot C,\qquad
H_C=\sum_j\left[I_j^W\omega_j+(c_j-C)\times m_j(\dot c_j-\dot C)\right].
$$

Every moving limb, the head and the tail contribute. In inertial axes,

$$
\begin{aligned}
m\ddot C&=m g_{\rm vec}+\sum_i F_i+F_{\rm ext},\\
\dot H_C&=\sum_i[(p_i-C)\times F_i+\tau_i]+M_{\rm ext,C}.
\end{aligned}
$$

Here $p_i$ is a ground reaction point, $F_i$ acts on the animal, and $\tau_i$ is any additional contact couple around that point. Include the lever of an external force in its moment about $C$. Equivalently the six momentum components can be written using a centroidal momentum matrix $A_G(q)$ acting on generalized velocity $v$. Differentiation yields $A_G\dot v+\dot A_Gv$. See [Wensing and Orin](https://www.mit.edu/~pwensing/Papers/WensingOrin16-IJHR.pdf#page=5) and [MIT on legged dynamics](https://underactuated.mit.edu/humanoids.html).

A spine or tail can redistribute angular momentum within the animal and influence what ground forces the limbs can deliver. Its internal forces cancel from the whole-body momentum equations. A tail tip making ground contact introduces a new external contact. A tail swishing in air has no external effect unless the model explicitly includes aerodynamic forces.

When using axes rotating with the character, include the frame term $\omega_{\rm frame}\times H_C$ in the physical derivative. The turning example below uses an inertial frame reset once per stance. Setting $\dot H_C=0$ is a specific momentum target. It can be compatible with nonzero yaw rate. Entering a turn generally needs a change in angular momentum.

## 58.2 What forces is a paw physically allowed to apply?

In a local terrain frame with unit normal $n$ and coefficient $\mu$, a point contact has

$$
F_n=n^TF\ge0,\qquad
F_t=F-F_n n,\qquad
\|F_t\|\le\mu F_n .
$$

For rigid unilateral contact the normal gap is nonnegative, and a positive normal force requires zero gap. In a sticking interval the material point has zero velocity relative to the terrain. Sliding needs an appropriate friction law. At impact the impulse changes momentum. A rigid collision cannot be replaced indiscriminately by an ordinary sampled force.

For a pad, let $p_{ij}$ be potential corner or measured contact sites. Select only sites touching the terrain and solve a force $f_{ij}$ at each. At a paw reference $p_i$ the equivalent wrench is

$$
F_i=\sum_j f_{ij},\qquad
\tau_i=\sum_j (p_{ij}-p_i)\times f_{ij}.
$$

This couples pressure location, friction and yaw capacity. Do not allocate independent maxima for all three. A raised heel or a tilted pad on a stone can lose most of its supporting area. [Caron, Pham and Nakamura](https://arxiv.org/abs/1501.04719) derive the contact-wrench conditions for a rectangular surface under their friction model. Corner forces here are an explicit modelling choice. Real soft pads can have different pressure limits.

For coplanar contacts at $z=0$ let $N=\sum_i F_{zi}>0$, and define the pressure centre from normal loads. With zero separate roll or pitch couples, no other external loads, $h=C_z$ and $F=(F_x,F_y,N)$, momentum balance gives

$$
p_x=C_x-\frac{hF_x+\dot H_{C,y}}{N},\qquad
p_y=C_y+\frac{\dot H_{C,x}-hF_y}{N}.
$$

A constant-height, zero-momentum-rate approximation gives $p_{xy}=C_{xy}-h\ddot C_{xy}/g$. Use the general equations on slopes, mixed contact heights or in the presence of props. In flight $N=0$ and the pressure centre is undefined. Do not divide by a very small normal load near release.

### Where ankles enter the calculation

If the paw contact is at $(u,v,-a)$ relative to its ankle, then

$$
M_{\rm contact}=(vF_z+aF_y,\ -aF_x-uF_z,\ uF_y-vF_x)+\tau_{\rm pad}.
$$

The required net internal torque opposes this in a stationary massless paw. Add actual gravity, paw inertia and passive moments for the complete joint calculation. The roll and pitch terms depend both on where the pressure lies and on horizontal force. A roll limit may force an earlier step even while grip and geometry look acceptable. [Orsolino et al.](https://arxiv.org/abs/1903.07999) show why pure support geometry can overestimate actuation-feasible balance.

## 58.3 Walking — choose a foot by testing what remains

Retain the requested four-beat walk with 0.20 m advance per cycle, 0.25 s swing and a nominal 0.35 s between swings for transfer. The previous HL, FL, HR, FR sequence is a preferred template. Test it again with the current mass distribution, raised ankles and any carried load. Use FL for front left, FR front right, HL hind left and HR hind right.

**A worked first-step choice.** At rest assume centred point loads and level feet. From chapter 57 the fraction carried in front is $f=0.54275$. The left fraction is $l=(0.18+C_y)/0.36$. Initially $l=0.5$. A static lift sets the corresponding share to zero and the remaining three must preserve $f$, $l$ and unit sum.

| Candidate at the same instant | FL | FR | HL | HR | Static result |
|---|---:|---:|---:|---:|---|
| Lift HL | 0.50000 | 0.04275 | 0 | 0.45725 | Feasible. FR bears only 16.78 N |
| Lift HR | 0.04275 | 0.50000 | 0.45725 | 0 | Feasible. FL bears only 16.78 N |
| Lift FL | 0 | 0.54275 | 0.50000 | −0.04275 | Infeasible. HR would have to pull down |
| Lift FR | 0.54275 | 0 | −0.04275 | 0.50000 | Infeasible. HL would have to pull down |

In this simplified comparison either hind leg can lift first. The two choices tie by symmetry. Use a lead preference, clearance, future foothold, fatigue or a subsequent turn to break the tie. The 14.0 mm distance of the mass projection from the critical diagonal in the first case is small. If a larger margin is required, shift weight before lifting.

**Can the artist insist on FL first?** Yes, with preparation. A static mass-centre shift to $C_y=-0.035$ m gives $l=0.40278$. FL can be unloaded with shares $(0,0.54275,0.40278,0.05447)$. HR now carries about 21.37 N. This is an alternative initial pose. For a moving transfer calculate the required pressure centre from acceleration throughout the interval. Moving the trunk 35 mm and moving the whole mass centre 35 mm are different constraints.

A pose-dependent centre must be recomputed as the lifted leg swings. For example, translating 2.4 kg of leg mass forward by 0.10 m relative to otherwise fixed segments moves the overall centre 6 mm. That is substantial compared with the 14 mm margin. The actual shift comes from all three segment centres.

### Decide when and where to step

1. **List future contact choices.** Keep stance, unload one paw, change to a diagonal or delay an event within its allowed window. Disallow contact states incompatible with the selected gait or injuries.
2. **Choose candidate landing patches.** Predict the mount position at touchdown, rotate its nominal offset with the desired heading, then intersect its reachable region with usable terrain. Check pad orientation, swept clearance, self-collision, joint and muscle travel.
3. **Evaluate the remaining support.** Solve force, moment and actuator feasibility through unloading, swing, touchdown and the next transfer. Include contact-force ramp limits and any swing-leg momentum.
4. **Keep future options.** A low-effort step that forces an unreachable next step is a bad choice. Require a subsequent support or a terminal state with a feasible continuation.
5. **Commit and update.** Retain a planted foot's world anchor until release. Allow the swing landing point to change within the animator's tolerance. Replan when friction, force or timing deviates.

[Winkler et al.](https://www.research-collection.ethz.ch/entities/publication/01755822-93de-4370-a834-9d998dea362a) provide a primary reference for jointly selecting gait timing, contacts and motion with a reduced model. The selection rules above are a proposed animation workflow.

## 58.4 Running — why a diagonal pair loses a degree of control

Use the aerial trot from chapter 55. FL and HR support for 160 ms, all paws are airborne for 40 ms, FR and HL support for 160 ms, and the next flight closes the 400 ms stride. Each leg has 40% duty factor. At 2 m/s average, a given paw advances 0.80 m per straight stride.

For two point contacts $p_1,p_2$ with no separate contact couples let $d=p_2-p_1$ and $F=F_1+F_2$. Their total moment about the mass centre is

$$
M_C=(p_1-C)\times F+d\times F_2.
$$

Take the dot product with $d$,

$$
d^T[M_C-(p_1-C)\times F]=0.
$$

This necessary condition removes one independent wrench direction. A force redistribution between two fixed point paws cannot change the moment component along their connecting line at a fixed net force. Friction and muscle strength impose further restrictions. Finite pads add options within the actual pressure and shear limits.

In particular, the nominal straight diagonal goes through the footprint origin while the new standing mass centre lies 34.2 mm ahead. In a zero-horizontal-acceleration midstance with zero roll and pitch momentum rate, the required pressure centre is at $(0.0342,0)$. A point diagonal has $y=\pm0.45x$ and misses that point. Possible repairs include shifting planned landings forward relative to the mounts, changing body posture, allowing pressure movement inside the pads or planning a controlled momentum change. Never slide a planted paw to repair the diagram.

A reference vertical force profile for a supported diagonal is

$$
F_{z,\mathrm{paw}}(t)=\frac{mg}{2}\frac{H}{D_s}
\left(1+\cos\frac{2\pi t}{D_s}\right),\quad
-\frac{D_s}{2}\le t\le\frac{D_s}{2},\quad D_s=0.16,\ H=0.20\ \mathrm s.
$$

Each loaded paw peaks at 490.5 N. The total normal impulse over support equals $mgH=78.48$ N s, including the ensuing flight's weight impulse. At the same body speed shorter stance generally requires higher forces. A stance pattern alone cannot determine muscle activation. The shape and timing of the force pulse also matter.

## 58.5 Turning — first test a single instant

Take a left turn of radius $R=2$ m at speed $v=2$ m/s. At the selected instant $x$ is tangent and $y$ points inward. Use a level mass centre, no tangential acceleration, no external loads and $\dot H_C=0$. The tangent heading changes at $v/R=1$ rad/s. The required inward acceleration and resultant force are

$$
a_y=v^2/R=2\ \mathrm{m/s^2},\qquad F=(0,80,392.4)\ \mathrm N.
$$

The required friction ratio is $2/9.81=0.20387$. The resultant is inclined $11.52^\circ$ from vertical. This is a force angle. The animator can distribute the corresponding shape change among body lean, spinal bend and footprint placement.

With the standing mass distribution the pressure centre must be

$$
(p_x,p_y)=(0.03420,-0.4065\cdot2/9.81)
=(0.03420,-0.082875)\ \mathrm m.
$$

The pressure moves towards the outer, right paws to produce an inward force without accelerating the body's roll momentum.

### A feasible four-paw distribution

Keep the front fraction $f=0.54275$ and set $l=(0.18+p_y)/0.36=0.269793$. Choose shares $fl,f(1-l),(1-f)l,(1-f)(1-l)$ and give each paw that share of both normal and lateral demand.

| Paw | Upward force, N | Leftward force, N |
|---|---:|---:|
| Front left, inner | 57.46 | 11.71 |
| Front right, outer | 155.52 | 31.71 |
| Hind left, inner | 48.41 | 9.87 |
| Hind right, outer | 131.02 | 26.71 |
| **Total before rounding** | **392.40** | **80.00** |

Horizontal and vertical load share the same pressure centre, so the yaw moment is zero as requested. The outside carries 286.54 N and the inside 105.86 N. This is one force distribution among many. It is a centroidal instant, not an observed dog gait or four paws driving continuously around a circular path.

### Why the same manoeuvre fails on the reference diagonals

For FL–HR the required departure from the contact line is $|p_y-0.45p_x|=98.26$ mm measured in the $y$ coordinate. For FR–HL it is $|p_y+0.45p_x|=67.48$ mm. Aligned rectangular pads with half-length 60 mm and half-width 40 mm can extend either diagonal's pressure region by at most

$$
0.040+0.45(0.060)=0.067\ \mathrm m
$$

in this test. Both fail, even before contact yaw and ankle limits. The second fails by only **0.48 mm** under ideal dimensions. Treat that as a near-boundary case in a real measurement. Pad orientation, compliance and the actual centre estimate can reverse it.

![Four-paw support, a diagonal that fails, and a possible planned change of landing positions.](figures/quad3-support.svg)

One repair for the selected instant is to plan a future diagonal midpoint at the required pressure centre with equal forces. That moves it forward by 34.2 mm and outward by 82.9 mm relative to the original footprint. Another option is to lean the mass inward relative to the paw line. For a zero-momentum-rate point model, keeping the pressure inside the original four-paw width limits speed to $\sqrt{gR(0.18)/0.4065}\approx2.95$ m/s. The friction-only bound is $\sqrt{\mu gR}\approx3.43$ m/s. Neither number is a general speed limit for the character. Foot placement, height, tilt, flight and momentum can all change.

If pressure is held at $p_y=C_y$ instead during the turn, then $\dot H_{C,x}=hF_y=32.52$ N m. Sustained for 0.1 s that adds 3.252 N m s of roll momentum. The planner must show how to remove it. A brief counterrotation of the spine can protect head orientation while the body accumulates momentum, but cannot remove that external impulse.

## 58.6 Work a turning trot that actually has flight

The last calculation assumed continuous circular acceleration. A running trot cannot maintain that acceleration while airborne. We can instead demand a particular radius and heading change **at consecutive midstances**. The following trajectory is constructed for this design. It is one example satisfying the aggregate force and moment equations through a turn.

### Set the orbit and height

At a midstance instant place the horizontal projection of the mass centre at $(0,0)$, the circle centre at $O=(0,R)$ with $R=2$ m, and the fixed diagonal midpoint at $p=(0,-d)$. Here $d$ is an unknown outward offset in metres. This local origin is the mass centre's projection at midstance, not the old footprint origin. Place the two paw centres at $p\pm(0.40,\pm0.18)$, choosing the diagonal sign. At the next midstance rotate the local construction 0.20 rad about $O$ and exchange diagonals. The reference arc advances $2(0.20)=0.40$ m in 0.20 s. The instantaneous speed may vary.

Keep $D_s=0.16$ s, $D_f=0.04$ s, $H=D_s+D_f$, $a=H/D_s$ and $\omega=2\pi/D_s$. Choose the whole-body minimum height $h_0=0.4065$ m as a trial parameter. During stance let

$$
Z(t)=h_0+g\left[(a-1)t^2/2+a(1-\cos\omega t)/\omega^2\right],
\qquad K(t)=\frac{g+\ddot Z(t)}{Z(t)}.
$$

For $-0.08\le t\le0.08$ s, $g+\ddot Z=ga(1+\cos\omega t)$. Let $c(t)$ be horizontal mass-centre position. Equal paw reactions with zero net moment about $C$ are obtained by requiring

$$
\ddot c=K(t)(c-p),\qquad
F_i=\frac m2(\ddot c_x,\ddot c_y,g+\ddot Z).
$$

Indeed the resultant direction is parallel to $(c-p,Z)$. The supporting paws have opposite offsets around $p$, so their other moments cancel. There is no imposed yaw torque here. A full-body controller still has to realise the corresponding constant world angular momentum and desired body orientations.

### Solve two scalar equations and close the stride

Let $\chi,\psi$ solve $\ddot f=K(t)f$ with

$$
\chi(0)=0,\quad\dot\chi(0)=1,\quad
\psi(0)=1,\quad\dot\psi(0)=0.
$$

Then $c=(v_0\chi,d(\psi-1))$. Because $K$ is even, $\chi$ is odd and $\psi$ even. Write subscript $e$ for release at 0.08 s. The release position is $(X,Y)$, velocity $(V_x,V_y)$. The next touchdown in the next local frame must have $(-X,Y)$ and $(V_x,-V_y)$. During flight horizontal velocity is constant and position adds $D_f(V_x,V_y)$.

Let $u=0.10$ rad be half the rotation between midstances. Rotating the next touchdown data back into the present world frame gives

$$
d\dot\psi_e=v_0\dot\chi_e\tan u,\qquad
2R\sin u=2v_0\chi_e\cos u+2d(\psi_e-1)\sin u+
\frac{D_f v_0\dot\chi_e}{\cos u}.
$$

The first equation aligns the two velocities across flight. The second matches positions along the halfway tangent. Solve by replacing $d$ from the first into the second. [Classical fourth-order Runge–Kutta](https://web.mit.edu/10.001/Web/Course_Notes/Differential_Equations_Notes/node5.html) with 800 intervals from midstance to release gives

| Calculated value | Result |
|---|---:|
| $\chi_e,\dot\chi_e$ | 0.08255597 s, 1.05687877 |
| $\psi_e,\dot\psi_e$ | 1.13655575, 2.43715446 per s |
| Midstance speed $v_0$ | 1.92024 m/s |
| Outward midpoint offset $d$ | **83.55 mm** |
| Release horizontal position $(X,Y)$ | (0.158527, 0.011409) m |
| Release velocity $(V_x,V_y)$ | (2.029456, 0.203625) m/s |
| Next touchdown in the current frame | (0.239705, 0.019554) m |
| Release height and vertical speed | 0.430251 m and +0.1962 m/s |
| Midstance inward acceleration | 5.04076 m/s² |
| Midstance force per supporting paw | (0, 100.82, 490.50) N |

The height at the next touch matches release since $0.1962D_f-gD_f^2/2=0$. The new vertical velocity is $-0.1962$ m/s. Substitution of the unrounded values in both position and velocity matching equations gives residuals below $10^{-12}$ in SI units. Doubling integration resolution to 1,600 intervals changes $v_0$ and $d$ by less than $10^{-12}$ in their respective units.

![The turning trot changes direction only on the ground and requires different inner and outer strides.](figures/quad3-turn.svg)

### Check friction, reach and ankle implications

During stance the ratio $\|F_t\|/F_n=\|c-p\|/Z$ approaches 0.4295 near release. At release both forces vanish. A conservative check uses $\|c-p\|\le\sqrt{X^2+(Y+d)^2}$ by monotonicity on the positive half, and $Z\ge h_0$. It gives a ratio below 0.455 throughout, less than the assumed 0.60. At midstance each loaded paw receives approximately 500.75 N resultant force. Concentrating the change of direction into support explains why this trial needs much more instantaneous lateral force than the continuous turn example.

At midstance a 60 mm vertical arm beneath the ankle gives a roll moment of $0.060(100.82)=6.05$ N m with centred pressure. For a 20 mm tendon arm, resisting just that external component would require about 302 N differential tension. A lateral shift of pressure by $-0.060(100.82)/490.50\approx-12.33$ mm would cancel that term at the ankle, but also move the resultant pressure centre. Coordinate that edit with other paws or the desired momentum rate. A local ankle correction can break whole-body balance.

A given paw returns two pair intervals later, after a 0.40 rad rotation. Its next touchdown is the old paw location rotated around $O$. The ground chord between the old and next touchdown is

$$
s_\eta=2\sin(0.20)\sqrt{0.40^2+(R+d-0.18\eta)^2},
$$

which gives **0.773 m on the inside and 0.913 m on the outside**. These are paw displacements between contacts while the body travels. They are not required leg lengths. Give the swing planner these world destinations and its 0.24 s swing window. Sweep the ankle relative to the moving mount at every instant, including terrain, yaw, body bend, limb limits and inter-leg clearance.

This trajectory meets aggregate Newton–Euler and grip requirements in the stated idealisation. It is a reference for the articulated solve. Constant $H_C$ does not establish that the specified spine, moving legs and head can maintain tangent-facing yaw with that momentum. If the limb and orientation solve disagrees, revise the footprint, target angular momentum, contact times or speed. The approach generalises the [straight running construction](55-quadruped-movements.md).

## 58.7 Turn entry, exit and recovery

From a straight run the body needs to acquire a yaw rate. A heading curve $\psi(t)$ with curvature $\kappa(s)$ has tangent rate $\dot\psi=v\kappa$ and acceleration $\ddot\psi=\dot v\kappa+v^2\,d\kappa/ds$. Instantaneously switching from zero to finite curvature at speed demands a jump in tangent rate. Give the transition a finite distance or time. Schedule opposite fore and aft lateral forces or suitable tangential pad forces to create a yaw moment while respecting grip and roll. At exit plan the opposite angular impulse.

A practical sequence is to turn the gaze within neck limits, orient the next swing paws, distribute bend through the spine, steer the centre during support, and bring the pelvis and tail into the intended outgoing state. The order is an editable preference. If the animator fixes a different gaze direction or tail phase, free only the remaining variables. Avoid twisting a planted paw to match a rotating root unless the contact is allowed to pivot.

**Disturbance example.** A 12 N s lateral impulse changes the velocity of this 40 kg figure by 0.30 m/s. Under a constant-height inverted-pendulum approximation with negligible momentum change, $\omega_0=\sqrt{g/h}=4.913$ per s and the capture coordinate $C_y+\dot C_y/\omega_0$ shifts about 61.1 mm. This suggests the scale of a corrective step. The approximation omits flight, angular momentum and force limits. Use the full equations for acceptance. [MIT on balance and foot placement](https://underactuated.mit.edu/humanoids.html) and [quadruped disturbance recovery](https://link.springer.com/article/10.1007/s42235-023-00347-9) give supporting context.

First redistribute feasible pressure and force. Then change the next swing target or touchdown time if needed. Consider an extra contact, a slower turn or a controlled fall when the task is impossible. During flight only internal shape and landing preparation remain available under gravity alone. [Chapter 59](59-quadruped-control.md) follows that case.

For consistent Blender and standalone review, show requested and realised footfalls, mass centre, pressure centre, allowable pressure region, individual paw forces, slip and angular momentum. In Godot and Unreal, update the plan from measured contacts and retain a record of actual impulses for replay.
