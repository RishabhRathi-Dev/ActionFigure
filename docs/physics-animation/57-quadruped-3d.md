# 57 · Build the same quadruped in 3D and place its muscles

[Master design](README.md) · [Rig Designer](54-rig-designer.md) · [Reduced leg](56-quadruped-design.md) · [3D contact and turning](58-quadruped-balance.md) · [Jump, control and validation](59-quadruped-control.md)

**Start by deciding which parts may move independently, where their mass is, and what touches the ground.** A spine changes the relationship between front and rear feet. A neck changes the moment needed to support the head. An ankle gives a line of action to the ground reaction. A tail can move the mass centre slightly or exchange angular momentum with the trunk. These effects belong in one mechanical system.

This chapter works out a complete standing load case and a three-dimensional spinal attachment example. [Chapter 58](58-quadruped-balance.md) calculates walking support, aerial trot and a turning stride. [Chapter 59](59-quadruped-control.md) covers takeoff, reorientation, landing, muscle recruitment and recovery. **No complete 3D animal has been simulated here.** The numbers below are analytical examples and finite numerical checks under specified assumptions.

## 57.1 What carries over from the two-hinge animal?

Retain 40 kg total mass, 0.30 m upper and lower segments, 0.80 m front-to-back mount spacing, 0.36 m track width, nominal 0.45 m mount height, gravitational acceleration 9.81 m/s² and the original movement briefs. Keep the walk, 2 m/s running trot and 18 cm rise above takeoff. Add a 2 m radius turn in both directions, starts and exits, and distinguish a jump with a turn from a straight vertical jump.

Replace the massless-leg and single-carrier approximation. Redistribute the original 40 kg among the new bodies. Replace the old artificial swing inertia with actual body inertias in a forward model. Keep a reflected motor inertia only if an additional physical rotor is really present. Keep the previous twelve pulls as a candidate for part of the sagittal function. They have no demonstrated authority over the extra coordinates.

Use world axes $x$ forward, $y$ left and $z$ up at the reference instant. Positive right-handed rotation about $x$ is roll, about $y$ pitches the nose down, about $z$ turns left. Store joint axes in their own frames. During a turn the world and body axes separate.

## 57.2 A specific 20-body template for the Designer

The following **fictional** model gives the designer a reproducible starting point. The free base is a central trunk body. Six base velocity components describe its translation and rotation. Muscles act between bodies. No hidden actuator connects the base to the world.

| Assembly | Bodies | Joint arrangement | Internal degrees of freedom |
|---|---:|---|---:|
| Pelvis, central trunk, thorax | 3 | Two spinal joints, each with roll, pitch and yaw | 6 |
| Neck and head | 2 | Two-axis neck base and three-axis head joint | 5 |
| Tail | 3 | Three pitch and yaw joints, no independent twist | 6 |
| Four upper limbs | 4 | Three-axis shoulder or hip on each | 12 |
| Four lower limbs | 4 | Elbow or knee flexion on each | 4 |
| Four paws | 4 | Two axes at the fore carpus or hind hock, with a rigid contact pad | 8 |
| **Total** | **20** | **19 internal joints** | **41** |

That gives 47 independent velocity components including the floating base. A quaternion description can use more stored coordinates than velocities. Enforce anatomical swing and twist restrictions independently of how orientation is stored. A 3D joint does not grant unlimited rotation. The six coordinates of a leg permit a potential six-dimensional paw task only at nonsingular poses compatible with its axes and stops.

The upper mounts are fixed to thorax and pelvis in this first template. A scapular glide, digit articulation, compliant arch, coupled carpal motion or more vertebrae can be added as another model revision. In a published [three-dimensional dog model](https://www.nature.com/articles/s41598-021-90058-0), scapula treatment affected predicted activation. The study used 84 degrees of freedom and 134 muscles. Its physiological scope differs substantially from this animation proxy.

![The 20-body quadruped in neutral side and top views. Side view shows how the feet, neck and tail change mass distribution.](figures/quad3-body.svg)

## 57.3 Put mass and geometry on every segment

Use metres. Let $\sigma=+1$ for front and $-1$ for rear, and $\eta=+1$ for left and $-1$ for right. Mount, hinge, ankle and pad centre are $H,K,A,P$.

$$
\begin{aligned}
H&=(0.40\sigma,0.18\eta,0.45),\\
A&=(0.40\sigma,0.18\eta,0.06),\qquad P=(0.40\sigma,0.18\eta,0),\\
d&=\sqrt{0.30^2-[(0.45-0.06)/2]^2}=0.2279803,\\
K&=(\sigma(0.40-d),0.18\eta,0.255).
\end{aligned}
$$

The lower segment now ends 60 mm above the floor. Using the old elbow location would silently change link length. The front and rear chains fold in opposite directions. In the reference pose each paw has an aligned rectangular footprint with half-length 60 mm and half-width 40 mm. Later contact examples explicitly distinguish a point from a finite pad.

| Segment | Mass per body, kg | Reference centre of mass or rule |
|---|---:|---|
| Pelvis, centre, thorax | 9.0, 7.6, 9.0 | $(x,0,0.45)$ with $x=-0.27,0,0.27$. Spine pivots at $x=\pm0.135$ |
| Each upper link | 1.2 | Midpoint of $H,K$ |
| Each lower link | 0.8 | Midpoint of $K,A$ |
| Each paw | 0.4 | Midpoint of $A,P$ |
| Neck | 1.2 | $(0.48,0,0.49)$, between $(0.40,0,0.45)$ and $(0.56,0,0.53)$ |
| Head | 2.4 | $(0.64,0,0.57)$, pivot at the end of the neck |
| Each tail segment | 0.4 | Midpoint of each third of the straight 0.44 m span from $(-0.40,0,0.45)$ backwards |

The neutral mass centre follows directly from the table,

$$
m=25.6+4(1.2+0.8+0.4)+1.2+2.4+3(0.4)=40\ \mathrm{kg},
$$

$$
C=\frac{\sum_j m_j c_j}{m}=(0.03420,\ 0,\ 0.40650)\ \mathrm m.
$$

The head and neck move the resultant forward. The low limb masses pull it below the mount height. The trunk origin, geometric centre of the four paws and whole-body mass centre are different points.

**Calibrate a real character separately.** [Jones et al., Table 1](https://journals.plos.org/plosone/article/file?id=10.1371%2Fjournal.pone.0206037&type=printable#page=7) report segment properties from six German Shepherds. Their mean tail mass fraction of about 0.008 would give roughly 0.32 kg when scaled to 40 kg. Our 1.2 kg tail intentionally gives a fictional character more inertial authority. Keep the evidence, species, measurement frame and fitted assumptions visible.

For moving trials assign a centre-of-mass inertia tensor to each rigid body. If measurements are unavailable, a uniform box of side lengths $a,b,c$ has principal inertia $m\,\operatorname{diag}(b^2+c^2,a^2+c^2,a^2+b^2)/12$. Rotate that tensor into the required frame and use the parallel-axis theorem when shifting its reference point. Check positive principal moments and physical triangle inequalities. A mesh with unknown density cannot uniquely supply these data. [MIT multibody mechanics](https://underactuated.mit.edu/multibody.html) supplies the dynamics background. No unreported body dimensions or inertias are used for the static calculations.

## 57.4 Work the entire standing animal from the ground up

Assume a symmetric level stand with no horizontal force, pressure at each paw centre, no contact moment, no external props and left-right equal load. Let $N_F,N_H$ denote total front and hind support. Zero force and pitch residual give

$$
N_F+N_H=mg,\quad 0.40(N_F-N_H)=mg C_x,\quad
N_F=212.9751\ \mathrm N,\quad N_H=179.4249\ \mathrm N.
$$

Each forepaw bears **106.49 N**, each hind paw **89.71 N**. Four equal supports of 98.1 N would leave a pitch error of $392.4(0.0342)=13.42$ N m. The discrepancy is present before the animal takes a step.

Cut at a joint $o$ and consider the material on the selected distal side $\mathcal D$. In statics, its active plus passive joint moment on that side is

$$
M_o=-\sum_{j\in\mathcal D}(c_j-o)\times m_j g_{\rm vec}
-\sum_{i\in\mathcal D}\left[(p_i-o)\times F_i+\tau_i\right],
\qquad g_{\rm vec}=(0,0,-g).
$$

For the pitch component this simplifies to ground terms $(p_{ix}-o_x)N_i$ minus gravitational terms $(c_{jx}-o_x)m_jg$. Equal and opposite moment acts on the other side of a cut. This is the static form of [recursive Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/).

| Cut and selected distal side | Required pitch moment on that side, N m | What it means |
|---|---:|---|
| Head joint, head | −1.884 | Hold the head ahead of its pivot |
| Neck root, neck and head | −6.592 | Support both masses at their respective offsets |
| Tail root, all tail segments | +2.590 | Hold the straight tail horizontally |
| Front spinal joint, entire front assembly | +20.563 | Includes forelimbs, thorax, neck and head, and both forepaw contacts |
| Rear spinal joint, entire rear assembly | −21.914 | Includes pelvis, hind limbs, tail and both hind contacts |
| Upper fore joint, one complete leg | +2.236 | Bent links have gravity moments even with the paw beneath the mount |
| Fore elbow, lower link and paw | +22.488 | Contact and segment weights act at different distances |
| Upper hind joint, one complete leg | −2.236 | Opposite reference fold |
| Hind knee, lower link and paw | −18.663 | Different ground load and opposite fold |
| Each ankle, paw at centred pressure | 0 | The initial gravity and normal force pass through the ankle axis |

For example the fore elbow needs $d[N_F/2-g(0.8/2+0.4)]=22.488$ N m. The neck needs $-9.81[1.2(0.08)+2.4(0.24)]=-6.5923$ N m. A 30 mm neck moment arm needs about 220 N of net tension at that instant if there is no passive help. A 20 mm arm needs roughly 330 N. Dynamic capacity can be much higher.

These are physical moments about the stated world axis. The historical two-hinge chapter used mirrored internal coordinates, so its signs must be mapped before comparison. Subtract the actual passive torque before allocating active force. With a spring at its rest angle there is no initial assistance. Pretension can carry some load if the opposing reactions and stored energy are included.

## 57.5 Place muscles according to the required motion in each region

The following is a suggested mechanical route library. Anatomical names identify a function or analogy. Use measured anatomy for biological claims.

| Region | Proposed attachment areas and routing | Test that should decide whether to keep the path |
|---|---|---|
| Shoulder and hip | Thorax or pelvis to upper segment. Separate forward and rearward leverage, medial and lateral leverage, and oblique paths producing axial rotation | Swing clearance, lateral paw placement, outward push and planted-foot yaw with the body turned |
| Elbow and knee | Opposing paths on either side of the flexion axis, plus candidates arriving from above the upper pivot | Avoid collapse during support and fold during swing. Test if the shared route forces an unwanted hip or shoulder moment |
| Fore carpus | Forearm to forepaw, across dorsal and palmar sides. Side guides for the permitted roll coordinate | Accept a braking load at touchdown, limit excessive extension and keep the intended parts of the pad in contact |
| Hind hock | Lower leg to rear paw on opposite sides. Add a thigh-to-heel path crossing the knee and hock as an option | Push off, store elastic energy and absorb landing while retaining independent knee control |
| Spine | Dorsal and ventral lines, left and right lines and oblique crossing routes between body sections. Test short segmental and longer multi-joint paths | Stabilise against torsion in diagonal support, bend laterally in a turn and extend or flex during launch and absorption |
| Neck and head | Thorax to neck, and neck to skull. Dorsal support, ventral opposition and bilateral oblique steering | Keep gaze steady through stance oscillations without demanding impossible counterrotation or ground reaction |
| Tail | Dorsal, ventral and lateral lines at the base. Compare segmented routes with long tendons and passive distal return | Exchange angular momentum, control silhouette and avoid collision or a rebound at the swing stop |

Canine [gait-dependent spinal muscle recordings](https://pubmed.ncbi.nlm.nih.gov/20400634/) and [lumbar motion measurements](https://www.frontiersin.org/journals/veterinary-science/articles/10.3389/fvets.2021.709966/full) support testing different regional behaviours. [Head and neck kinematics](https://www.frontiersin.org/journals/veterinary-science/articles/10.3389/fvets.2021.709967/full) motivate separate gaze and neck objectives. [Greyhound acceleration mechanics](https://pmc.ncbi.nlm.nih.gov/articles/PMC2726852/) motivate checking hip and hock power. The [canine gastrocnemius study](https://pmc.ncbi.nlm.nih.gov/articles/PMC6131973/) illustrates a multi-joint route with a common tendon. These sources motivate candidates, not the numerical capacities below.

## 57.6 How to turn a painted attachment region into a torque measurement

Let an attachment fixed in body $i$ be $x=R_i p_i+t_i$ in world coordinates. Store $p_i$ in its owner's frame. For a joint at $o$, a child attachment $b$ and the next guide toward the parent at $a$, define

$$
\hat d=\frac{a-b}{\|a-b\|},\qquad
m=(b-o)\times\hat d,\qquad M=mT.
$$

The three components of $m$ are **signed moment arms** in metres for physical rotation about the three chosen frame axes. For a hinge project onto its instantaneous unit axis $e$, giving $e^Tm$. For a ball joint, $m$ maps tension to spatial moment in the chosen frame. If angular velocity is $\omega=E(q)\dot q$, the corresponding coordinate torques are $E(q)^TmT$. Euler-angle derivatives cannot generally be used as Cartesian angular velocities.

For a routed, frictionless, taut muscle, sum straight lengths and wrapped arcs. For generalized speeds $v$ compute $\dot\ell_i=-R_i(q)^Tv$. Virtual work gives $\tau_{\rm act}=R(q)T$ and $\tau_{\rm act}^Tv=-T^T\dot\ell$. Intermediate guides receive forces too. Compare the work from route length change to the work of all forces on the bodies. Moving via points, sliding, friction or a changing wrap branch require their own kinematics. See [Sherman et al. on moment arms](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) and [the general route design chapter](51-muscle-placement.md).

On an imported animal, fit permitted origins, insertions and guide tracks to landmarks. Sample poses and reject unsafe intersections. For a custom animal, use the same test with fictional attachment patches. [Canine gait modelling](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2020.00150/full) and [greyhound hindlimb modelling](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2018.00162/full) give examples of reconstructing and checking musculotendon paths. [Megaro et al.](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=5) address automated cable layout on articulated chains and trees.

## 57.7 A numerical 3D placement search for one spinal joint

Consider a single spinal ball joint. Use a frame attached to the rear block with origin at the pivot and the front block as child. Test four independent, tension-only straight lines. Use a **local static load specification** of any simultaneous moment in

$$
|M_x|\le8,\qquad |M_y|\le25,\qquad |M_z|\le12\quad(\mathrm{N\,m}).
$$

The pitch test exceeds the calculated standing magnitude at either spinal cut. Roll and yaw limits are invented test loads for studying placement. They must eventually be replaced with the paired time histories from the full movement solve. Use the previous 2,250 N drive rating, 1.20 demand multiplier and 90 mm maximum travel. Assume no passive contribution to these test moments.

**Construct neutral torque directions.** Choose the four vectors

$$
v_i\in\frac1{\sqrt3}\{(1,1,1),(1,-1,-1),(-1,1,-1),(-1,-1,1)\}.
$$

They sum to zero and span three dimensions. Their tips form a regular tetrahedron. Adding the same positive tension to all four leaves the neutral moment unchanged. Three ordinary independent pulls cannot cover all signs in 3D. Four are enough for directional authority in this posture.

**Construct actual anchor coordinates.** Let $e=(-1,0,0)$, let $L=0.160$ m be the neutral straight path length and choose neutral moment-arm magnitude $r$. For each line define

$$
d_i=\frac{e-(e^Tv_i)v_i}{\|e-(e^Tv_i)v_i\|},\qquad
\rho_i=r(d_i\times v_i),\qquad
a_i=\rho_i+\frac L2d_i,\qquad b_i=\rho_i-\frac L2d_i.
$$

$a_i$ is on the parent and $b_i$ on the child, measured from the pivot in neutral aligned frames. Since $d_i\perp v_i$, $b_i\times d_i=r v_i$. The neutral leverage is guaranteed by construction. At $r=70$ mm the attachment coordinates are as follows, in millimetres.

| Path | Parent $a_i$ | Child $b_i$ |
|---|---|---|
| 1 | (−65.32, +82.16, −16.84) | (+65.32, +16.84, −82.16) |
| 2 | (−65.32, −82.16, +16.84) | (+65.32, −16.84, +82.16) |
| 3 | (−65.32, −82.16, −16.84) | (+65.32, −16.84, −82.16) |
| 4 | (−65.32, +82.16, +16.84) | (+65.32, +16.84, +82.16) |

These are concrete reference points for the proposed designer. A narrow animal might have no space for them. A second spinal module may interfere with this one. Attachments must fit structural tissue or guides and the complete swept geometry.

**Rotate the child and recompute leverage.** At roll $\phi$, pitch $\theta$ and yaw $\psi$, use $U=R_z(\psi)R_y(\theta)R_x(\phi)$, $b_i'=Ub_i$ and

$$
\ell_i=\|a_i-b_i'\|,\qquad
m_i=b_i'\times\frac{a_i-b_i'}{\ell_i}.
$$

Use nine equally spaced values of each angle, including endpoints, over $\pm12^\circ,\pm20^\circ,\pm30^\circ$ respectively. There are $9^3=729$ poses for each design. Moments are expressed in the parent frame. Travel is measured for each path across all poses.

**Find the common rating needed for the whole box.** For a test direction $n$, the largest attainable projected moment at a common cap $F$ is $F\sum_i\max(0,n^Tm_i)$. The largest projection required by the box is $8|n_x|+25|n_y|+12|n_z|$. The achievable set is a sum of segments. For full rank its facet normals lie among cross products of independent column pairs. Hence the required common cap at a pose is

$$
F_*=\max_{n=\pm\,\widehat{m_i\times m_j}}
\frac{8|n_x|+25|n_y|+12|n_z|}
{\sum_k\max(0,n^Tm_k)}.
$$

Skip parallel pairs. Reject loss of rank or a zero denominator. For the separate-axis test replace the numerator by $\max(8|n_x|,25|n_y|,12|n_z|)$. This is the 3D version of the [bounded tension test](56-quadruped-design.md) based on [available wrench geometry](https://www3.risc.jku.at/publications/download/risc_3469/cable-driven-robot-wrench.pdf#page=3). A passing pose has $F_*\le2250/1.20=1875$ N before the multiplier.

![The best strength and travel compromise among the five spinal attachments in the example.](figures/quad3-placement.svg)

| Neutral arm | Poses passing separate axes | Poses passing simultaneous box | Worst box rating before reserve | Largest path excursion | Closest centreline to pivot |
|---|---:|---:|---:|---:|---:|
| 40 mm | 461 | 245 | 15,715 N | 44.65 mm | 14.58 mm |
| 50 mm | 677 | 513 | 4,925 N | 56.33 mm | 23.13 mm |
| 60 mm | 729 | 693 | 2,664 N | 67.94 mm | 32.19 mm |
| **70 mm** | **729** | **729** | **1,756 N** | **79.44 mm** | **41.43 mm** |
| 80 mm | 729 | 729 | 1,284 N | 90.85 mm | 50.75 mm |

At 60 mm, every individual axis passes its own test, yet 36 poses fail the combined requirement. At 80 mm the force margin improves but the path exceeds allowed travel. Of these five candidates, only the 70 mm case meets both tested specifications at every sample. At that radius the minimum distance between two straight path centrelines over the grid is 33.68 mm. The corresponding distance to a hypothetical spherical joint guard of radius 35 mm leaves 6.43 mm for cable radius and clearance. These distances use closest points of finite segments, not infinite lines. They do not establish clearance from surrounding bones, skin or other spinal modules.

**An independently reproducible limiting pose.** At $(-12^\circ,-20^\circ,-30^\circ)$ with $r=70$ mm the moment-arm matrix, with the displayed millimetres converted to metres, is approximately

$$
R=10^{-3}
\begin{bmatrix}
27.612&56.407&-22.237&-49.223\\
25.519&-49.712&32.951&-45.296\\
17.400&-23.737&-74.513&30.064
\end{bmatrix}\ \mathrm m .
$$

For $M=(-8,25,12)$ N m one minimum-peak allocation is $T=(1756.02,0,602.25,875.48)$ N. Its peak after the reserve multiplier is about 2,107.22 N. As an independent check, solve all eight box corners by setting each of the four tensions to zero in turn and solving the other three equations. In this full-rank four-line design the null direction is strictly positive, so decreasing along it reaches a zero component with no increase in any other tension. The largest discrepancy from the projection calculation over the 729 poses was below $10^{-8}$ N. Repeating the 70 mm search with 17 angles per axis, or 4,913 poses, returned the same worst rating and excursion to the displayed precision.

This is a static placement result for **one** selected joint. It grants no response-time, speed, fatigue or dynamic stability certificate. Intervening poses can still require an adaptive sweep. Use the 70 mm configuration as a candidate when testing motion and measure the actual lever changes at every phase.

### What changes when the animator speeds up this bend?

Run a separate moving-joint test on the 70 mm geometry. Prescribe both the pose and the external test demand on a virtual joint fixture. The test isolates how quickly the four lines must respond. It is not a prediction of the spinal load of the turning gait.

Let $s=t/D$ for a bend lasting $D$ seconds. Use $f=35s^4-84s^5+70s^6-20s^7$ and hold both endpoints at rest. Define the orientation samples and required active spatial moment in the parent frame by

$$
(\phi,\theta,\psi)=f(-12^\circ,-20^\circ,-30^\circ),\qquad
M=(1-f)(0,20.562844,0)+f(-8,25,12)\quad\mathrm{N\,m}.
$$

The start uses the standing front spinal moment. The end is one of the difficult corners of the box. At each pose rebuild $R=[m_1,m_2,m_3,m_4]$ from the rotating attachments. Fix the second line at tension $B$ and solve

$$
\begin{bmatrix}T_1\\T_3\\T_4\end{bmatrix}
=[m_1,m_3,m_4]^{-1}(M-m_2 B),\qquad T_2=B.
$$

These three columns are invertible on the tested samples. For $B=20$ N the tensions progress from approximately $(274.40,20,274.40,20)$ N to $(1847.11,20,640.11,932.39)$ N. Applied tension stays positive throughout the samples. Now impose the [40 ms first-order response](56-quadruped-design.md). The exact force-equivalent command required for this prescribed history is

$$
w_i(s)=T_i(s)+\frac{0.040}{D}\frac{dT_i}{ds},\qquad
\dot\ell_i=\frac{1}{D}\frac{d\ell_i}{ds}.
$$

Differentiating the solved tensions includes the changing moment arms automatically. Use 4,000 intervals in $s$ and central differences with offset $10^{-5}$ in that variable, with zero rate at the two held endpoints. The table compares a 20 N hold on line 2 with permission to release it completely.

| Bend duration | Peak command with $B=20$ N | Peak command with $B=0$ | Peak line speed | Decision with 1,875 N reserve ceiling and 2,250 N full cap |
|---|---:|---:|---:|---|
| 800 ms | 1,860 N | 1,768 N | 0.102 m/s | Both schedules retain reserve |
| 400 ms | 1,939 N | 1,843 N | 0.204 m/s | Releasing the second line recovers reserve |
| 200 ms | 2,230 N | 2,122 N | 0.409 m/s | Both consume reserve, but fit the full rating |
| 120 ms | 2,713 N | 2,584 N | 0.681 m/s | Neither proposed command history fits the full rating |

The 20 N case had sampled moment reconstruction error below $10^{-9}$ N m before imposing command limits. This means the algebraic force allocation closes, even where the commands needed to realise it are excessive. The zero-tension trial assumes a route that can remain just taut with no force. A real cable with a minimum preload may disallow this alternative.

This is an animator-facing decision. At 400 ms the designer can show which protected tension consumes the reserve, and the artist can decide whether to release that line or slow the bend. At 120 ms a different time-varying co-contraction history, path or performance may still exist. Two rejected schedules do not prove impossibility. In a moving animal retiming changes inertial demand too, so recompute the full inverse dynamics rather than reusing the fixture's moment graph.

## 57.8 How many muscles should the designer propose?

With local independent pull-only modules and a requirement for all signs in every coordinate near zero, a $d$-axis joint needs at least $d+1$ lines. Fewer than $d$ columns cannot have full row rank. Exactly $d$ independent columns map the nonnegative orthant to a pointed cone, which excludes some directions. One additional line can make a positive dependence. A fixed passive bias, coupled motion, motors that push and pull or multi-joint paths change this argument. [Tendon transmission theory](https://academicweb.nd.edu/~cwample1/Preprints/AbdallahPlattWampler_IJRR_32-2_2013.pdf#page=1) provides context.

| Region | Separate opposing paths per coordinate | Local directional lower bound |
|---|---:|---:|
| Four upper ball joints | 24 | 16 |
| Four middle hinges | 8 | 8 |
| Four two-axis wrists or hocks | 16 | 12 |
| Two spinal balls | 12 | 8 |
| Neck base and head | 10 | 7 |
| Three tail joints | 12 | 9 |
| **Total** | **82** | **60** |

Start with the easily inspected 82-path design if independent opposite directions can be routed. Compare with smaller or more coupled proposals. **60 is a lower bound only with the stated local architecture. Neither count has been verified for all four movements.** If any path may cross several joints, the corresponding unrestricted directional bound is 42 for 41 internal axes at a fixed posture with all signs required. Routing, task scope, strength and dynamics decide the practical count. A lower-dimensional movement set with passive stabilisation may not require unrestricted authority.

In the Designer, report installed paths, independent neural or control channels, degrees of freedom and visual muscles separately. Show alternatives including locks, peak force, travel, failure cases and the first incompatible posture. [Chapter 59](59-quadruped-control.md) explains how to select among them using the entire movement library. The same authored physical description can serve Blender and standalone authoring as well as separately qualified Godot and Unreal runtime assets.
