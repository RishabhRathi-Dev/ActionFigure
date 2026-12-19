# 14 · How a human arm carries a load from A to B

[Master analysis](README.md) · [The physical rig](13-rig.md) · [Movement demand](15-demand.md) · [Character condition](16-condition.md)

Put a 1 kg object in the hand. Ask the character to raise it 30 cm and move it 20 cm forward over one second, keeping the hand level. **Which joint starts the reach?** In the example below the shoulder turns forward, the elbow first bends a little more, and the wrist rotates back. Then the elbow reverses while the hand continues along exactly the same straight line. The reversal follows from the lengths of the bones and the chosen hand path.

Now move the destination another 15 cm forward. Even a perfectly straight arm falls 5 cm short. Moving the shoulder 6 cm solves the geometry, yet our example actuator still lacks the torque to hold the object. A 12 cm forward shift of the shoulder passes the final arm torque test with 10 N of opposing tension and less than 1 N of extra downward load to spare. A step is one possible cause of that shift. Its foot placement and balance still need checking. This chapter derives those results and identifies what remains to be checked in the rest of the body.

| Question | Where to look |
|---|---|
| What information does an animator have to supply or let the system choose? | §§14.1–14.3 |
| What should the shoulder, elbow and wrist do at each instant? | §§14.4–14.6 |
| What torque and work does the reach require? | §§14.7–14.9 |
| Where do springs, constraints and muscles enter? | §§14.10–14.12 |
| When should the character move the shoulder, lean or take a step? | §§14.13–14.16 |
| How does the result carry over to a 3D character? | §§14.17–14.18 |

All dimensions, masses, gains, limits, timings and movement preferences here are **illustrative design inputs**. The numbers in the result tables are calculations for those inputs. They are unsuitable as human strength norms or subject-specific anatomical measurements. The linked sources establish the mechanics and describe the human movement research behind the modeling choices.

For the shot from the animator’s perspective, see [two keys, a hold and three timing edits](25-arm-workflow.md).

## 14.1 Define the hand target precisely

Pick one marked point $H$ on the hand. It could be the middle of a grip socket. The wrist joint centre $W$ is 10 cm behind that point along the hand. The elbow $E$ and the shoulder joint centre $S$ complete the chain. A mesh vertex can be used to locate the marker in the bind pose. During the solve its rigid offset belongs to the hand frame. A vertex influenced by several bones can slide relative to that frame as the skin deforms. See [the physical rig](13-rig.md) and [mesh deformation](04-meshes.md).

Work in a vertical side view with $x$ forward and $z$ up. Positions below are pairs $(x,z)$ in metres. Positive angles rotate from forward toward up, counterclockwise on the page, about the negative world Y axis in the guide's right-handed convention. Gravity is $\mathbf g=(0,-9.81)$ m/s². Use radians for differentiation, spring errors and work. Degrees appear in the pose tables for readability.

| Quantity | Value for the first reach | Physical meaning |
|---|---|---|
| Shoulder $S$ | $(0,1.40)$ | Fixed joint centre, free to rotate in the plane |
| Start $A$ | $(0.35,1.10)$ | Loaded hand marker, initially at rest |
| Destination $B$ | $(0.55,1.40)$ | Loaded hand marker, at rest and held after arrival |
| Further destination $B_+$ | $(0.70,1.40)$ | Separate reach test beginning in §14.13 |
| Hand orientation $\phi$ | $0$ throughout | Wrist-to-marker line horizontal, pointing forward |
| Path and duration | Straight segment, $T=1$ s | Zero hand velocity and acceleration at each end |
| Permitted elbow branch | Positive relative bend | The elbow lies below the shoulder-to-wrist line for this shot |
| Environment | Gravity only, no obstacles or other supports on the arm | The shoulder mount carries the reaction |

Subtracting $S$ converts the first reach to shoulder coordinates. The two hand positions become $(0.35,-0.30)$ and $(0.55,0)$. Both descriptions represent the same movement. The upward world coordinate 1.40 m becomes important when the character leans.

For this first model the object is a point mass attached rigidly at $H$. The fingers supply whatever grip is needed. A real prop can have a centre of mass away from the socket, rotational inertia and contact limits. The extension is worked out in §14.9 and [the grip chapter](05-forces-props.md).

## 14.2 Separate the three rotations from the three rigid pieces

Denote upper arm, forearm and hand lengths by $a,b,c$. Model the pieces as uniform slender rods. Their centres are at their midpoints. The last column gives the moment of inertia through each centre about the axis perpendicular to the plane.

| Piece | Length (m) | Mass (kg) | Centre | Inertia (kg m²) |
|---|---:|---:|---|---:|
| Upper arm | $a=0.30$ | 2.0 | $(S+E)/2$ | 0.015000 |
| Forearm | $b=0.25$ | 1.0 | $(E+W)/2$ | 0.00520833 |
| Hand | $c=0.10$ | 0.4 | $(W+H)/2$ | 0.00033333 |
| Payload | Point | 1.0 | $H$ | 0 about itself |

For a uniform rod of mass $m$ and length $L$, integrating $r^2\,dm$ gives $I=(m/L)\int_{-L/2}^{L/2}r^2\,dr=mL^2/12$. The payload still contributes $m r^2$ about an axis at distance $r$ from it. This distinction matters most at the shoulder. See [OpenStax on moments of inertia and parallel axes](https://openstax.org/books/university-physics-volume-1/pages/10-5-calculating-moments-of-inertia).

Let $q=(q_s,q_e,q_w)^\mathsf T$ be the joint coordinates. With the shoulder base fixed and aligned to the world, the absolute segment angles are

$$
\theta_1=q_s,\qquad \theta_2=q_s+q_e,\qquad \theta_3=q_s+q_e+q_w=\phi.
$$

A straight elbow has $q_e=0$. A wrist aligned with the forearm has $q_w=0$. An upper arm hanging down has $q_s=-90^\circ$. A rig with a different bind pose needs the corresponding joint-frame offsets. When the torso turns the **world** upper-arm angle also includes the torso angle.

Let $\mathbf u(\theta)=(\cos\theta,\sin\theta)^\mathsf T$. The endpoints follow by adding one bone vector at a time,

$$
E=S+a\mathbf u(\theta_1),\qquad
W=E+b\mathbf u(\theta_2),\qquad
H=W+c\mathbf u(\phi).
$$

This is **forward kinematics**. Known joint coordinates give the marker location and orientation. The segment lengths and coincidence of parent and child joint centres are exact by construction. For example $\|E-S\|=a$ for every $q_s$. Angular drives can be compliant without making the upper arm stretch.

At A, set $q=(-90^\circ,90^\circ,0^\circ)$. Adding the three vectors gives $E=(0,1.10)$, $W=(0.25,1.10)$ and $H=(0.35,1.10)$. This single pose is a useful test for sign, scale, hierarchy and marker offset.

### What if the animator supplies only A and B?

There are three unknown planar joint angles. A point gives two scalar constraints. Away from a singular pose this leaves one continuous freedom per pose, plus any discrete choice of bend direction. Specifying $\phi$ uses that remaining continuous freedom. A level hand might be appropriate for a tray. A hanging bag could allow a range of angles.

If the hand direction is free, one possible selection rule at a single pose is to minimize

$$
\frac12(q-q_{\rm pref})^\mathsf T K(q-q_{\rm pref})
$$

subject to $H(q)=H_d$, joint bounds and collision clearance. Here $q_{\rm pref}$ could come from a rest pose or a previous animation frame. Positive stiffnesses in $K$ give this expression the units of spring energy. Dimensionless preference weights make it a ranking criterion. Different choices can select different wrists and elbows. A temporal preference for continuity can be added, and the resulting pose still needs a load check. See [Illinois on inverse kinematics and redundancy](https://motion.cs.illinois.edu/RoboticSystems/InverseKinematics.html).

## 14.3 Choose the path, then give it a clock

The quintic below is the original geometric reference. For a departure from full muscle equilibrium see [§48.4](48-muscle-planner.md) and the [alternative clock and complete muscle schedule](49-planned-reach.md).

The straight path is $H(s)=A+(B-A)s$ with $0\le s\le1$. Its length is $\sqrt{0.20^2+0.30^2}=0.360555$ m. We choose a smooth rest-to-rest timing law. Write $u=t/T$. A polynomial of degree five has six coefficients. Setting $s$, its slope and curvature to zero at the start removes the constant, linear and quadratic coefficients. At $u=1$ the remaining three satisfy

$$
d_3+d_4+d_5=1,\quad 3d_3+4d_4+5d_5=0,\quad 6d_3+12d_4+20d_5=0.
$$

Solving and differentiating with respect to **seconds** gives

$$
\begin{aligned}
s&=10u^3-15u^4+6u^5,\\
\dot s&=\frac{30u^2(1-u)^2}{T},\\
\ddot s&=\frac{60u(1-u)(1-2u)}{T^2},\\
\dot H&=(B-A)\dot s,\qquad \ddot H=(B-A)\ddot s.
\end{aligned}
$$

The hand speed peaks at 0.67604 m/s at $u=1/2$. The maximum acceleration magnitude is $10\|B-A\|/(\sqrt3 T^2)=2.08167$ m/s² at $u=(3\pm\sqrt3)/6$. The jerk is finite inside the interval and generally jumps when adjoining a stationary hold. This is a choice about hand motion. [Flash and Hogan](https://pubmed.ncbi.nlm.nih.gov/4020415/) investigated integrated squared hand jerk in planar reaching. [Chapter 12](12-motion-selection.md) derives the quintic under the stated endpoint conditions. [Modern Robotics on time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/) compares other timing laws. Different tasks, loads, contact conditions or performance goals can call for other paths and clocks.

| Time (s) | Progress $s$ | Hand $(x,z)$ m | Hand velocity (m/s) | Hand acceleration (m/s²) |
|---:|---:|---|---|---|
| 0 | 0 | (0.350000, 1.100000) | (0, 0) | (0, 0) |
| 0.25 | 0.103516 | (0.370703, 1.131055) | (0.210938, 0.316406) | (1.125, 1.6875) |
| 0.50 | 0.500000 | (0.450000, 1.250000) | (0.375, 0.5625) | (0, 0) |
| 0.75 | 0.896484 | (0.529297, 1.368945) | (0.210938, 0.316406) | (−1.125, −1.6875) |
| 1 | 1 | (0.550000, 1.400000) | (0, 0) | (0, 0) |

At 60 frames per second these samples are 15 frames apart. A one-second closed interval has 60 intervals and 61 endpoint-inclusive samples. The physical equations apply between those samples too.

## 14.4 Work backward from the hand to the elbow

**First remove the hand offset.** With the marked point and hand direction known, $W=H-c\mathbf u(\phi)$. Let $(x,z)=W-S$ and $r=\sqrt{x^2+z^2}$. For the first reach,

$$
x=0.25+0.20s,\qquad z=-0.30+0.30s.
$$

**Check the triangle before computing angles.** The upper arm and forearm can close this triangle only when $|a-b|\le r\le a+b$, here 0.05 to 0.55 m. The interval assumes unrestricted hinges and no collisions. A specified bend range narrows it. An impossible request deserves a distance residual. Rounding an arccosine argument a few machine units back inside its domain is a numerical correction. Clamping a physically unreachable target changes what the animator requested.

**Compute the elbow bend.** Squaring the sum of the two bone vectors gives $r^2=a^2+b^2+2ab\cos q_e$. The cross term is their dot product. Let

$$
D=\frac{r^2-a^2-b^2}{2ab},\qquad
q_e=\operatorname{atan2}\!\left(\sigma\sqrt{1-D^2},D\right),
\qquad \sigma\in\{-1,+1\}.
$$

The sign chooses which side of the shoulder-to-wrist line receives the elbow. Choose $+1$ to match A. A human-like elbow limit usually removes the opposite solution on this rig. Preserve this choice through the motion unless a permitted continuous transition exists.

**Recover the shoulder.** In coordinates aligned to the upper arm, the wrist vector has components $(a+b\cos q_e,b\sin q_e)$. Its angle in world coordinates is $\operatorname{atan2}(z,x)$. Subtracting its angle in the upper-arm frame gives

$$
q_s=\operatorname{atan2}(z,x)-
\operatorname{atan2}(b\sin q_e,a+b\cos q_e).
$$

**Close the wrist.** The three joint rotations must add to the chosen world hand direction, so

$$
q_w=\phi-q_s-q_e.
$$

These steps are the planar geometric inverse kinematics solution with a rigid tool offset. Compare [Carnegie Mellon's geometric derivation](https://www.cs.cmu.edu/~16311/ppp/Kinematics_final.pdf#page=42) and [Illinois on planar two-link solutions](https://motion.cs.illinois.edu/RoboticSystems/InverseKinematics.html). Use continuous angle representatives when crossing a coordinate wrap. A real joint limit must be checked in its actual local frame.

### Check B by hand

At B the wrist is $(0.45,1.40)$, so $D=(0.45^2-0.30^2-0.25^2)/(2\cdot0.30\cdot0.25)=1/3$. The positive bend is $70.52878^\circ$. The shoulder is $-31.58634^\circ$, and the forearm points $38.94244^\circ$ above horizontal. The wrist cancels the latter angle. The elbow sits at $(0.255556,1.242865)$ in world coordinates. Adding the forearm vector $(0.194444,0.157135)$, then the hand vector $(0.10,0)$, restores B.

| Time (s) | Wrist distance $r$ (m) | $q_s$ (°) | $q_e$ (°) | $q_w$ (°) | Elbow relative to shoulder (m) |
|---:|---:|---:|---:|---:|---|
| 0 | 0.390512 | −90.000 | 90.000 | 0.000 | (0, −0.300000) |
| 0.25 | 0.381591 | −85.692 | 92.632 | −6.940 | (0.022535, −0.299152) |
| 0.50 | 0.380789 | −64.172 | 92.866 | −28.694 | (0.130700, −0.270032) |
| 0.75 | 0.430419 | −38.665 | 77.385 | −38.719 | (0.234242, −0.187431) |
| 1 | 0.450000 | −31.586 | 70.529 | −38.942 | (0.255556, −0.157135) |

### Why the elbow bends before it opens

Expand the squared radius along the entire line,

$$
r^2=0.1525-0.08s+0.13s^2,\qquad
\cos q_e=\frac{-0.08s+0.13s^2}{0.15}.
$$

Initially the hand rises toward shoulder height faster than its forward movement increases the radius. The nearest approach occurs when $-0.08+0.26s=0$, or $s=4/13$. The elbow then reaches $94.7065^\circ$ of bend. This peak falls **between** the quarter-second samples. By the end it has opened to $70.5288^\circ$. Interpolating the start and end elbow angles monotonically would lose this part of the movement and bend the hand path.

## 14.5 Find angular velocities and accelerations

The pose solves a geometric question. Inertia depends on how fast that pose changes. Define a planar quarter-turn operator $P(v_x,v_z)=(-v_z,v_x)$. For a vector $\mathbf r=L\mathbf u(\theta)$ rotating at a fixed length,

$$
\dot{\mathbf r}=P\mathbf r\,\dot\theta,\qquad
\ddot{\mathbf r}=P\mathbf r\,\ddot\theta-\mathbf r\,\dot\theta^2.
$$

The first acceleration term is tangential. The second points toward the centre, and persists at constant angular speed. Add the origin's velocity and acceleration whenever it moves. For a moving shoulder or turning hand the wrist vector in the shoulder frame, resolved along world axes, has derivatives

$$
\begin{aligned}
\mathbf r&=H-S-c\mathbf u(\phi),\\
\dot{\mathbf r}&=\dot H-\dot S-cP\mathbf u(\phi)\dot\phi,\\
\ddot{\mathbf r}&=\ddot H-\ddot S-cP\mathbf u(\phi)\ddot\phi
+c\mathbf u(\phi)\dot\phi^2.
\end{aligned}
$$

Here $P$ acts on the following vector. In our first reach $\dot{\mathbf r}=\dot H$ and $\ddot{\mathbf r}=\ddot H$. Put $\mathbf e=E-S$, $\mathbf f=W-E$, and use absolute segment angles $\theta_1,\theta_2$. Stacking the two column vectors gives a two-by-two matrix

$$
L=[P\mathbf e\;\;P\mathbf f]=
\begin{bmatrix}-e_z&-f_z\\e_x&f_x\end{bmatrix},
\qquad \det L=e_xf_z-e_zf_x=ab\sin q_e.
$$

Differentiate $\mathbf r=\mathbf e+\mathbf f$ once and then twice. Both solves use the same matrix,

$$
L\begin{bmatrix}\dot\theta_1\\\dot\theta_2\end{bmatrix}
=\dot{\mathbf r},\qquad
L\begin{bmatrix}\ddot\theta_1\\\ddot\theta_2\end{bmatrix}
=\ddot{\mathbf r}+\mathbf e\dot\theta_1^2+\mathbf f\dot\theta_2^2.
$$

When $\det L\ne0$ each right side $\mathbf y$ gives the pair

$$
L^{-1}\mathbf y
=\frac{1}{\det L}
\begin{bmatrix}
f_x y_x+f_z y_z\\
-e_x y_x-e_z y_z
\end{bmatrix}.
$$

Convert absolute rates to relative ones by subtraction. For instance $\dot q_e=\dot\theta_2-\dot\theta_1$, $\dot q_w=\dot\phi-\dot\theta_2$. The same subtractions hold for angular accelerations. These equations give analytic derivatives without differencing rounded poses.

| Time (s) | Joint rates $(s,e,w)$ in rad/s | Joint accelerations $(s,e,w)$ in rad/s² | Elbow acceleration (m/s²) |
|---:|---|---|---|
| 0 | (0, 0, 0) | (0, 0, 0) | (0, 0) |
| 0.25 | (0.82628, 0.37365, −1.19994) | (5.57659, 0.06911, −5.64569) | (1.65286, 0.32991) |
| 0.50 | (1.99924, −0.62578, −1.37346) | (1.37386, −6.08178, 4.70792) | (−0.15142, 1.25887) |
| 0.75 | (1.23820, −1.10301, −0.13518) | (−6.24499, 3.63465, 2.61034) | (−1.52963, −1.17548) |
| 1 | (0, 0, 0) | (0, 0, 0) | (0, 0) |

At half a second $\det L=0.0749062$ m². The absolute upper-arm and forearm rates are 1.99924 and 1.37346 rad/s. The hand has zero acceleration at that instant. The two rotating segments still need angular acceleration to cancel their inward acceleration terms at the wrist. The elbow itself has a substantial upward acceleration. Dropping the squared-speed terms would predict the wrong torque.

## 14.6 The full hand Jacobian also tells us where forces go

Switch back to the **relative** joint coordinates. A small positive rotation about any joint $j$ moves the hand perpendicular to the line from that joint to $H$. Let $\mathbf h_j=H-O_j$ with $O_s=S$, $O_e=E$, $O_w=W$. With a fixed base the pose Jacobian is

$$
\begin{bmatrix}\dot H_x\\\dot H_z\\\dot\phi\end{bmatrix}
=J\dot q,\qquad
J=
\begin{bmatrix}
-h_{s,z}&-h_{e,z}&-h_{w,z}\\
h_{s,x}&h_{e,x}&h_{w,x}\\
1&1&1
\end{bmatrix}.
$$

The bottom row comes from the sum of rotations. The first two rows have length units per radian. Differentiate again for $\ddot{\mathbf y}=J\ddot q+\dot J\dot q$ with $\mathbf y=(H_x,H_z,\phi)^\mathsf T$. The $\dot J\dot q$ term contains the geometry changes just computed. At A,

$$
J_A=
\begin{bmatrix}0.30&0&0\\0.35&0.35&0.10\\1&1&1\end{bmatrix}.
$$

For a tiny forward motion the shoulder is initially the only joint with first-order forward leverage. To see the local direction of the reach, divide the path change by $ds$ and solve $J_A\,dq/ds=(0.20,0.30,0)^\mathsf T$. The result is $(2/3,8/15,-6/5)$ radians per unit progress. All three time rates still start at zero because $\dot s(0)=0$.

For a hand force and couple $w=(F_x,F_z,M_H)^\mathsf T$ applied **to the arm**, the external joint torques are $J^\mathsf T w$. This follows by equating powers, $w^\mathsf T J\dot q=\tau_{\rm ext}^\mathsf T\dot q$, for any joint rates. A downward 10 N force at A produces $(-3.50,-3.50,-1.00)$ N m. The additional torques to hold still are the opposites. An upward 5 N virtual pull produces $(1.75,1.75,0.50)$ N m. A pure hand couple appears at all three hinges. [Modern Robotics on open-chain statics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/) gives the general power argument.

Subtracting adjacent columns shows $\det J=ab\sin q_e$. At full extension the three constraints on the hand can lose an independent direction. In particular a straight horizontal arm cannot create an instantaneous forward velocity from an infinitesimal rotation. Near this posture large rates may be required. A high spring stiffness cannot restore missing geometric leverage. See [Modern Robotics on Jacobians and singularity](https://modernrobotics.northwestern.edu/chapters/chapter5/).

## 14.7 Compute the torque to hold a pose

Cut the chain at one joint and consider everything on the hand side of the cut. Internal forces and couples between the retained pieces cancel in pairs. A vertical weight $m_i g$ acting at a horizontal distance $\Delta x_i$ produces a clockwise moment $-m_i g\Delta x_i$. The positive torque required to balance it is its opposite. This is the simplest case of [Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/).

Recall $e_x=E_x-S_x$, $x=W_x-S_x$ and $f_x=x-e_x$. With the hand level and the masses in §14.2, summing the first moments about each joint gives the gravity compensation vector $G$,

$$
\begin{aligned}
G_s/g&=2(e_x/2)+(e_x+x)/2+0.4(x+0.05)+(x+0.10)\\
&=1.5e_x+1.9x+0.12,\\
G_e/g&=f_x/2+0.4(f_x+0.05)+(f_x+0.10)=1.9f_x+0.12,\\
G_w/g&=0.4(0.05)+1(0.10)=0.12 .
\end{aligned}
$$

Each right-hand side is in kg m when lengths are in metres and the numerical mass factors are in kilograms. The wrist always supports the same static moment because the hand stays horizontal. The elbow supports the forearm, hand and payload. The shoulder supports all four.

| Static hold | Upper arm contribution | Forearm contribution | Hand contribution | Payload contribution | Total (N m) |
|---|---:|---:|---:|---:|---:|
| A, shoulder | 0 | 1.22625 | 1.17720 | 3.43350 | 5.83695 |
| A, elbow | — | 1.22625 | 1.17720 | 3.43350 | 5.83695 |
| A, wrist | — | — | 0.19620 | 0.98100 | 1.17720 |
| B, shoulder | 2.50700 | 3.46075 | 1.96200 | 5.39550 | 13.32525 |
| B, elbow | — | 0.95375 | 0.95920 | 2.88850 | 4.80145 |
| B, wrist | — | — | 0.19620 | 0.98100 | 1.17720 |

At A the elbow is vertically below the shoulder. The vertical loads therefore have identical horizontal leverage about both joints. At B the elbow has advanced considerably, so its own static torque has **decreased** while the shoulder's has more than doubled. The shoulder mount also supplies a vertical reaction of $4.4g=43.164$ N in either static pose. For a character the opposite reaction acts on the torso.

Remove the payload while holding B fixed. The new torques are $(7.92975,1.91295,0.19620)$ N m. If a controller keeps commanding the loaded torques after release, the arm accelerates. This is one physical source of a visible recoil. A planned release should change both the load model and the grip constraint at the correct instant.

## 14.8 Compute the torque while the arm moves

Let $C_i$ be a piece's centre of mass and $\mathbf a_i=\ddot C_i$ its acceleration in the inertial world frame. Let $\alpha_i$ be the **absolute** angular acceleration. For the three rods these are $\ddot q_s$, $\ddot q_s+\ddot q_e$ and $\ddot\phi$. Use the midpoint accelerations

$$
\mathbf a_1=\frac{\ddot S+\ddot E}{2},\quad
\mathbf a_2=\frac{\ddot E+\ddot W}{2},\quad
\mathbf a_3=\frac{\ddot W+\ddot H}{2},\quad
\mathbf a_4=\ddot H.
$$

These averages follow from the uniform rod assumption. For a measured segment centre at fraction $\eta$ along a rigid line, the corresponding weights are $1-\eta$ and $\eta$. An offset away from the line also rotates and needs its own point acceleration.

Define $\mathbf r\times_2\mathbf F=r_xF_z-r_zF_x$, positive counterclockwise. The net force each piece requires from all non-gravity interactions is $\mathbf F_i^*=m_i(\mathbf a_i-\mathbf g)$. Its net moment about its own centre is $I_i\alpha_i$. Transfer each required wrench to the joint and sum over the pieces $D_j$ beyond that joint,

$$
\boxed{\displaystyle
\tau_j=\sum_{i\in D_j}
\left[(C_i-O_j)\times_2 m_i(\mathbf a_i-\mathbf g)+I_i\alpha_i\right].
}
$$

The joint reaction force at $O_j$ has zero lever arm about that point. The internal interaction pairs cancel. If extra external forces or couples act on this set of pieces, subtract their moments about $O_j$ from the required actuator torque. The payload is already inside the set. Counting its force again would double its effect. This summation uses centre-of-mass equations and absolute accelerations even for moving joints. Simply multiplying an inertia about a moving elbow by the relative elbow acceleration would omit several terms. See [Modern Robotics, Newton–Euler recursion](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/) and [MIT on multibody dynamics](https://underactuated.mit.edu/multibody.html).

### A numerical audit at 0.25 seconds

At this time the hand accelerates forward and up. The elbow accelerates differently. All positions in the following table use the shoulder as origin with world axes. The moment column includes each rod's rotational inertia term.

| Piece | Centre $(x,z)$ m | Acceleration $(a_x,a_z)$ m/s² | Required force $(F_x^*,F_z^*)$ N | $\alpha$ rad/s² | Moment about shoulder (N m) |
|---|---|---|---|---:|---:|
| Upper arm | (0.011267, −0.149576) | (0.826432, 0.164955) | (1.652865, 19.949911) | 5.57659 | 0.555661 |
| Forearm | (0.146619, −0.284049) | (1.388932, 1.008705) | (1.388932, 10.818705) | 5.64569 | 2.010157 |
| Hand | (0.320703, −0.268945) | (1.125, 1.6875) | (0.45, 4.599) | 0 | 1.595939 |
| Payload | (0.370703, −0.268945) | (1.125, 1.6875) | (1.125, 11.4975) | — | 4.564723 |

For the payload alone the shoulder moment is

$$
0.370703125(11.4975)-(-0.2689453125)(1.125)
=4.56472265625\ {\rm N\,m}.
$$

The vertical distance matters because a horizontal force now acts. Adding the last column gives 8.72648 N m at the shoulder. Moving the moment origin to the elbow and retaining only the last three pieces gives $1.350857+1.357683+3.969083=6.677623$ N m. At the wrist the hand and load lie horizontally from the joint, so

$$
\tau_w=(0.4\cdot0.05+1\cdot0.10)(9.81+\ddot H_z)
=1.3797\ {\rm N\,m}.
$$

This last expression works at every time in this level-hand example. It supplies an independent check on the full inverse dynamics. The horizontal reaction force at the shoulder is the sum of the four horizontal entries, about 4.6168 N. The vertical reaction is about 46.8651 N. A torso solver must receive the opposites of these forces and the shoulder couple.

### The complete one-second trajectory sampled at five times

All entries are triples in shoulder, elbow, wrist order and in N m. The middle column after gravity collects acceleration and velocity-dependent terms. Numbers are rounded after computation.

| Time (s) | Static gravity compensation $G$ | Motion contribution $\tau-G$ | Required joint torque $\tau$ |
|---:|---|---|---|
| 0 | (5.83695, 5.83695, 1.17720) | (0, 0, 0) | (5.83695, 5.83695, 1.17720) |
| 0.25 | (6.55443, 5.80281, 1.17720) | (2.17204, 0.87481, 0.20250) | (8.72648, 6.67762, 1.37970) |
| 0.50 | (9.62411, 5.26472, 1.17720) | (0.19330, 0.04904, 0) | (9.81740, 5.31376, 1.17720) |
| 0.75 | (12.62574, 4.81282, 1.17720) | (−2.27385, −0.46645, −0.20250) | (10.35189, 4.34638, 0.97470) |
| 1 | (13.32525, 4.80145, 1.17720) | (0, 0, 0) | (13.32525, 4.80145, 1.17720) |

At the midpoint the marker has zero acceleration. Both arm segments still require extra torque, as §14.5 predicted. At three quarters the character allows gravity to contribute to the deceleration. The actuator can do this by supporting less than the static weight moment. A reversed motion contribution need not reverse the total torque.

## 14.9 Change the speed, load or grip

### Same poses in half the time

At the same normalized time $u$ the geometry is unchanged. Rates scale as $1/T$. Accelerations and squared rates scale as $1/T^2$. With the same masses and no velocity-dependent damping, drag, time-dependent contact or other new load, the inverse dynamics scales exactly as

$$
\tau(u,T)=G(u)+\left(\frac{T_0}{T}\right)^2
\big[\tau(u,T_0)-G(u)\big].
$$

At $u=0.25$ the one-second clip requires $(8.72648,6.67762,1.37970)$ N m. At $t=0.125$ s in a half-second clip it needs $(15.24261,9.30206,1.98720)$ N m. Use illustrative symmetric net torque limits of 14.5, 8 and 2 N m at shoulder, elbow and wrist. Section 14.12 derives the shoulder limit from two cables. The elbow and wrist limits here represent ideal drives, equivalent in one direction to 200 N at 4 cm and 100 N at 2 cm respectively with no opposing tension. Both shoulder and elbow already exceed their limits at this sample.

![The three joint angles across the fixed-shoulder reach and resulting elbow torque at two durations](figures/reach.svg)

### How short can this particular animation be?

At any one phase write $h_j^*=\tau_j(u,T_0)-G_j(u)$ for the motion contribution at the reference duration $T_0=1$ s. Let the symmetric torque cap be $C_j$. When $|G_j|<C_j$, the two inequalities $-C_j\le G_j+(T_0/T)^2 h_j^*\le C_j$ give

$$
T\ \ge\ T_0
\sqrt{\max\left(0,\frac{h_j^*}{C_j-G_j},\frac{-h_j^*}{C_j+G_j}\right)}.
$$

Take the largest bound across joints and phases. The following estimates evaluate the equations at 10,001 uniformly spaced values of $u$ from 0 to 1. They screen this particular path with uniform changes in duration, no losses and speed-independent torque bounds. The minimum and maximum entries are signed torques in N m.

| Joint | 1 s minimum to maximum | 0.5 s minimum to maximum | Phase of 0.5 s peak | Sampled lower bound on duration |
|---|---:|---:|---:|---:|
| Shoulder | 5.837 to 13.325 | 3.409 to 15.288 | 0.2709 | 0.5248 s |
| Elbow | 4.313 to 6.750 | 2.849 to 9.517 | 0.1966 | 0.6515 s |
| Wrist | 0.969 to 1.385 | 0.346 to 2.009 | 0.2113 | 0.5026 s |

The elbow sets the largest sampled bound, about 0.652 s. A 60 fps schedule needs at least 40 frame intervals on this evidence. Resolving the motion closer to the limit requires checking extrema between samples, tracking error, actuator speed and power, contacts and the chosen reserve. This estimate leaves open the possibility of changing the timing law or path.

The wrist illustrates the risk of coarse sampling. The quarter-time demand of 1.9872 N m passes its 2 N m test. Yet §14.3 gives the exact peak upward hand acceleration $0.30(10/\sqrt3)/T^2$. At $T=0.5$ s, §14.8 therefore gives a peak wrist moment of $0.12[9.81+0.30(10/\sqrt3)/0.5^2]=2.00858$ N m at $u\approx0.211325$. One failed instant suffices to reject this timing.

The endpoint holding torques are independent of duration because the chosen endpoint velocities and accelerations vanish. Extra time can ease an acceleration problem. It cannot remove a static weight moment. This distinction guides the animator toward retiming, a new grip, a nearer stance or a lighter load.

### Torque, power and work answer different questions

Mechanical power supplied by the joint actuators is $\mathcal P=\tau^\mathsf T\dot q$ using **relative** joint rates. At the midpoint the shoulder supplies 19.627 W, the elbow absorbs 3.325 W and the wrist absorbs 1.617 W. The net is 14.685 W. The wrist actuator can absorb power even with the hand level because the forearm is rotating relative to it.

An independent energy check follows from the fixed shoulder, zero initial and final speed and absence of losses. Net actuator work equals the rise in gravitational potential,

$$
\begin{aligned}
\int_0^T \tau^\mathsf T\dot q\,dt
&=g\sum_i m_i\big[C_{i,z}(T)-C_{i,z}(0)\big]\\
&=9.81\big[2(0.07143258)+1(0.22143258)+0.4(0.30)+1(0.30)\big]\\
&\approx7.69396\ {\rm J}.
\end{aligned}
$$

The payload accounts for 2.943 J. At B the arm requires nonzero holding torque with zero joint mechanical power. A real motor can consume electrical power there, and muscles can incur a physiological cost. Mechanical work alone does not quantify either cost. The kinetic and potential energy framework is developed in [MIT's multibody notes](https://underactuated.mit.edu/multibody.html).

### Replace the point mass with a real tool

Let a rigidly attached object's centre lie at a known world offset $\mathbf d$ from $H$ after rotating its local offset by the hand angle. Then

$$
C_p=H+\mathbf d,\qquad
\ddot C_p=\ddot H+P\mathbf d\,\ddot\phi-\mathbf d\,\dot\phi^2.
$$

Use $C_p$, $m_p$ and $I_p\ddot\phi$ in the same wrench sum. With the original 1 kg payload held level, moving its centre a further 5 cm forward increases **each** static holding torque by $9.81(0.05)=0.4905$ N m. This exceeds the entire shoulder margin in the step case below. A visually similar tool can therefore demand a different stance.

If the prop rotates in the grip, model that relative motion separately. If another hand or a tabletop supports it, solve for the actual contact reactions and check friction and separation. A rigid attachment to the character and an independent full weight force at the hand would count the same load twice. See [forces, attachments and props](05-forces-props.md).

## 14.10 Turn the desired pose into a spring-driven movement

[Chapter 47, §47.11](47-arm-step.md) starts at the 0.25 s row of this reach, matches the initial torques with four muscle paths and checks whether they can still match the next velocity.

So far the pose, rate and torque tables describe a **reference motion**. To predict where a driven arm actually goes, give it its current state and solve forward dynamics. One common fixed-base convention is

$$
M(q)\ddot q+h(q,\dot q)+G(q)=\tau_{\rm applied}+J^\mathsf T w_{\rm ext}.
$$

$M$ is the joint-space inertia matrix. $h$ groups the velocity-dependent inertial terms. $G$ uses the positive holding sign of §14.7. The payload belongs to the model on the left here. $w_{\rm ext}$ represents an additional hand interaction. Loads on other links use their own Jacobians. Joint limits and contacts may add further constraint reactions. [MIT on multibody equations](https://underactuated.mit.edu/multibody.html) and [the articulated character chapter](11-characters.md) explain the general case.

### Why moving one spring affects all three joints

For each piece let $J_i$ map joint rates to its centre velocity and $b_i^\mathsf T$ map them to its absolute angular speed. For the forearm $b_2^\mathsf T=(1,1,0)$. Expanding kinetic energy gives

$$
\frac12\dot q^\mathsf T M\dot q
=\frac12\sum_i\left[m_i\|J_i\dot q\|^2+I_i(b_i^\mathsf T\dot q)^2\right],
\qquad
M=\sum_i(m_iJ_i^\mathsf T J_i+I_i b_i b_i^\mathsf T).
$$

Each column of $J_i$ is the perpendicular lever vector from an ancestor joint to $C_i$, or zero for a joint beyond that piece. For the first pose this yields

$$
M(A)\approx
\begin{bmatrix}
0.455667&0.179667&0.041333\\
0.179667&0.179667&0.041333\\
0.041333&0.041333&0.011333
\end{bmatrix}
\ {\rm kg\,m^2}.
$$

For example $M_{ww}=0.4(0.05)^2+0.0003333+1(0.10)^2=0.0113333$. The off-diagonal terms mean a single actuator torque can change several joint accelerations. With elbow and wrist locked, the effective inertia seen by the shoulder is $M_{ss}$, which rises from 0.455667 at A to 0.598667 kg m² at B. Releasing the other joints changes that response again.

### Use a moving equilibrium angle and a damper

Let $q_d(t)$, $\dot q_d(t)$ and $\tau_d(t)$ come from the reference. A possible control law is

$$
\tau_{\rm cmd}=\tau_d+K_p(q_d-q)+K_d(\dot q_d-\dot q).
$$

At a hinge the spring constant has units N m/rad and damping has units N m s/rad. The spring pulls toward the desired angle. The damper opposes relative speed error. The feedforward term $\tau_d$ carries the predicted gravity and motion loads. At exactly the reference state the two error terms vanish. The predicted torque remains, which is essential at a loaded hold.

With an accurate model, matched initial conditions, feasible torques and no disturbance, the reference solves the forward equation. With errors, feedback adjusts torque. Bound the **combined** command by what the actuator can deliver. A controller that adds fresh unlimited feedback after limiting its feedforward would violate that bound. Motion of the spring rest angle can supply energy. A passive spring attached permanently to one rest pose has no knowledge of destination B.

This is reference inverse dynamics plus proportional-derivative feedback. A related computed-torque formulation evaluates the dynamics at the current state and applies gains to acceleration errors inside the inertia multiplication. Keep the units and gains of each formulation consistent. See [Modern Robotics on joint feedback](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-1-of-3/) and [computed torque](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-3-of-3/).

### How far does a loaded spring sag?

Isolate the shoulder by locking the other two joints **relative to their parents** at B. Let a shoulder spring of $k=100$ N m/rad rest at the exact desired angle with no feedforward. Suppose damping lets the system settle. For a small downward rotation $\delta>0$, a first estimate using the original moment is $\delta\approx13.32525/100=0.13325$ rad, about $7.63^\circ$.

The moment changes as the rigid assembly rotates. At B the mass-weighted horizontal and vertical coordinates relative to $S$, multiplied by $g$, are 13.32525 and −2.312239 N m. A clockwise rotation sends each $x_i$ to $x_i\cos\delta+z_i\sin\delta$. The exact near-target equilibrium therefore solves

$$
100\delta=13.32525\cos\delta-2.312239\sin\delta.
$$

Its root is $\delta\approx0.12916$ rad or $7.40^\circ$. The marker drops $0.55\sin\delta\approx70.84$ mm and moves back 4.58 mm. The hand tilts too. Free elbow or wrist motion, an enforced horizontal hand, support from the environment or a different gain changes this result.

Gravity feedforward of 13.32525 N m at B restores an exact equilibrium at zero error in this idealized case. Equivalently, for this one static pose, preloading the spring by $G_s/k$ supplies that torque. A damper alone supplies zero steady holding torque. With the other joints locked and ignoring the local gravity slope, the isolated linear estimate for critical damping is $2\sqrt{kM_{ss}}\approx15.47$ N m s/rad at B. Actual coupled modes, contact, saturation and simulation time step have to be checked again. See [Tan, Liu and Turk on stable PD for character animation](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf).

## 14.11 Hand springs, joint springs and exact constraints

A second approach is to attach a virtual spring to the hand target. For Cartesian position gains $K_H$ in N/m and damping $D_H$ in N s/m, write

$$
\mathbf F_{\rm cmd}=K_H(H_d-H)+D_H(\dot H_d-\dot H),\qquad
\tau_{\rm hand}=J_H^\mathsf T\mathbf F_{\rm cmd},
$$

where $J_H$ contains the first two rows of $J$. An angular spring on the hand adds a couple through the last row. At A an upward error of 1 cm with 500 N/m vertical stiffness and zero rate error gives the 5 N pull and $(1.75,1.75,0.50)$ N m correction of §14.6. This is a desired actuator correction. If an actual external tether pulls the hand, put its force on the external side of the dynamics and model its anchor reaction.

A hand spring alone leaves posture choices in redundant limbs. A joint preference can resolve those choices. In the linearized approximation a posture increment satisfying $J_H\Delta q=0$ has no first-order effect on hand position. For finite movements recompute the Jacobian and residual. If a joint or contact constraint is active, include it in the solve. The [movement demand chapter](15-demand.md) develops how the motion can be distributed across the rest of the body.

| Control choice | What it can achieve | What the solver must still check |
|---|---|---|
| Joint spring tracking a moving pose | Direct control over elbow style and wrist angle | End-effector drift under disturbance and actuator limits |
| Cartesian hand spring | A compliant pull toward the moving goal | Posture choice, gravity, orientation and singular directions |
| Exact kinematic hand constraint | Exact pose whenever the geometric equations admit it | Required reaction or actuation, joint limits and incompatibility with other constraints |
| Physical grip or contact | A path for real force and moment exchange | Separation, slip, grip strength and a matching reaction on the other body |

For a hard tracking equation $H(q)=H_d(t)$ the acceleration requirement is $J_H\ddot q=\ddot H_d-\dot J_H\dot q$. A constraint solver can supply a multiplier to enforce it. Inspect **where that force comes from**. An unconstrained world anchor can secretly hold the entire payload. A self-powered character must meet the equation with its actuators and allowed contacts. Combining an exact hand pin and an independent drive at the same target can hide force sharing or produce conflicting commands.

## 14.12 Convert a joint torque into pulling forces

An angular motor is sufficient for a first driven character. To examine antagonistic muscle-like actuation, give a tendon path length $\ell_i(q)$ a nonnegative tension $F_i$. For an ideal tension that resists lengthening, virtual work gives

$$
\delta W=-\sum_iF_i\,\delta\ell_i
=\sum_j\tau_j\,\delta q_j,\qquad
R_{ji}=-\frac{\partial\ell_i}{\partial q_j},\qquad
\tau=RF.
$$

The signed moment arm $R_{ji}$ is in metres for a hinge angle in radians. A path crossing two joints contributes to two rows. This derivative assumes an ideal work-consistent routing and independent coordinates. For complex wrapping or kinematic coupling verify the effective torque generated by unit tension. See [Hicks et al. on musculoskeletal model verification](https://pmc.ncbi.nlm.nih.gov/articles/PMC4321112/) and [measurements of shoulder moment arms](https://pmc.ncbi.nlm.nih.gov/articles/PMC2644775/).

### A small shoulder allocation problem with a closed-form answer

Use two opposing ideal cables, moment arms $+0.05$ and $-0.05$ m. Require each tension to remain between 10 N of pretension and a 300 N working limit. The numbers define a fictional actuator. A material yield threshold, if specified separately, would require its own failure model.

$$
\tau_s=0.05(F_+-F_-),\qquad
10\le F_+,F_-\le300,\qquad
-14.5\le\tau_s\le14.5\ {\rm N\,m}.
$$

For positive torque the difference $F_+-F_-=20\tau_s$ is prescribed when using SI values. Adding equal tension to both cables leaves the torque unchanged. To select one solution minimize $F_+^2+F_-^2$. Substitution gives $(F_-+20\tau_s)^2+F_-^2$, increasing for $F_-\ge10$ and $\tau_s\ge0$. The minimum is therefore

$$
F_-=10,\qquad F_+=10+20\tau_s
$$

whenever the result stays within the upper bound. Reverse the roles for negative torque. This is an exact solution for the stated **single joint, instant and cost**. It does not establish the best movement over time.

| Demand | Shoulder (N m) | Required positive pull with 10 N antagonist | Shoulder test |
|---|---:|---:|---|
| Hold A | 5.83695 | 126.74 N | Within limit |
| One-second reach at quarter time | 8.72648 | 184.53 N | Within limit at this instant |
| Hold B | 13.32525 | 276.51 N | Within limit |
| Half-second reach at quarter time | 15.24261 | 314.85 N | Exceeds limit |

At B, $F_-=20$ N and $F_+=286.505$ N produce the same net torque as the minimum-cost pair. Additional co-contraction can change internal loading. Its effect on stiffness depends on the actuator law. Constant-tension cables with fixed moment arms have no inherent angle-dependent restoring stiffness. A separate spring or a length-dependent force law is needed to create it.

For a biological model, [Millard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) describe muscle activation, active force–length and force–velocity effects, passive force, pennation and tendon elasticity. For example, in their simplified fibre force form

$$
F_M=F_0\left[a_M f_L(\tilde\ell_M)f_V(\tilde v_M)+f_{\rm passive}(\tilde\ell_M)\right].
$$

Here $a_M$ is activation, $F_0$ a force scale, and the functions use normalized fibre length and speed. Project the fibre force along the tendon and enforce the chosen tendon dynamics. A muscle cannot generally produce an arbitrary fraction of peak force instantly at every length and shortening speed. [OpenSim's static optimization overview](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53088203) explains resolving joint moments into muscle contributions by a chosen activation objective. The two-cable cost above uses squared tensions and makes no claim to recover human activations. See [character condition](16-condition.md) for how available capacity can change.

## 14.13 Move the destination just beyond arm's reach

Keep A and replace B by $B_+=(0.70,1.40)$ m. The marker now has to move 35 cm forward and 30 cm up. The wrist must end at $(0.60,1.40)$. With the shoulder at $(0,1.40)$ the required two-link radius is 0.60 m. The largest available radius is 0.55 m. Equivalently, $D=(0.60^2-0.1525)/0.15=1.38333$, which no real elbow angle can satisfy.

Allowing the wrist to turn freely would still leave this particular point unreachable. The sum of **all three** lengths is only 0.65 m. The closest fully extended horizontal marker is $(0.65,1.40)$, leaving a 50 mm residual.

### Detect the problem before the arm locks

For the straight hand path from A to $B_+$ with the original shoulder,

$$
r^2(s)=(0.25+0.35s)^2+(-0.30+0.30s)^2
=0.1525-0.005s+0.2125s^2.
$$

Solving $r^2=0.55^2$ on the path gives $s=0.852015$. Under the same quintic timing this occurs at $t/T\approx0.711672$. The hand is still moving outward there. A fixed-shoulder inverse solve would drive the required elbow speed toward infinity as it approached that point. The body needs a plan **before** the last 29% of the time interval. Proximity to the singularity, rate limits and load may require an even earlier change.

### Keep some elbow bend available

Suppose the animator requests at least $20^\circ$ of elbow bend at all times. This is a selected margin for the shot. The outer permitted radius becomes

$$
r_{20}=\sqrt{a^2+b^2+2ab\cos20^\circ}=0.541713848\ {\rm m}.
$$

With the original shoulder the extended path reaches this radius at $s=0.826290$, or $t/T\approx0.692083$. With a shoulder translation $\Delta$ directly forward at constant height, the final wrist distance is $0.60-\Delta$ over the range of interest. The smallest shift meeting this geometric margin is

$$
\Delta_{\min}=0.60-r_{20}=0.058286152\ {\rm m}.
$$

Five centimetres gives a straight arm. About 5.83 cm preserves the selected bend. Six centimetres leaves only 1.71 mm of additional radial travel before that bend margin is spent. This is why a small error in shoulder calibration or prop offset can become visible near full reach.

## 14.14 Choose where the extra reach comes from

Consider a point hip at $(d,0.90)$, a 0.50 m hip-to-shoulder segment, forward torso lean $\beta$ measured from vertical, and a separate horizontal shift $p$ of the shoulder relative to that torso. Let $d$ describe a completed forward translation of the body. The toy shoulder position is

$$
S_x=d+p+0.50\sin\beta,\qquad
S_z=0.90+0.50\cos\beta.
$$

The lean is positive forward, so the torso frame rotates by $-\beta$ in our counterclockwise convention. A world upper-arm angle $\theta_1$ becomes $\theta_1+\beta$ relative to the torso's forward axis. If zero on the rig denotes hanging along the torso, add another $90^\circ$. A positive local change can coexist with a negative world angle.

The horizontal shift is a **proxy** for shoulder-girdle motion. An anatomical shoulder girdle coordinates the clavicle, scapula and humerus. [Roby-Brami et al.](https://pubmed.ncbi.nlm.nih.gov/27111914/) examined how these movements contribute to pointing. The study motivates including that motion. Our horizontal travel allowances are design decisions for this example.

### How much torso lean alone would suffice?

With $p=d=0$ the final wrist radius is

$$
r^2=(0.60-0.50\sin\beta)^2+(0.50-0.50\cos\beta)^2
=0.86-0.60\sin\beta-0.50\cos\beta.
$$

For a required limiting radius $r_*$, use $0.60\sin\beta+0.50\cos\beta=\sqrt{0.61}\sin(\beta+\operatorname{atan2}(0.50,0.60))$. On the small forward-lean branch,

$$
\beta_{\min}=
\arcsin\left(\frac{0.86-r_*^2}{\sqrt{0.61}}\right)-
\operatorname{atan2}(0.50,0.60).
$$

All lengths in this numerical expression use metres. Full extension requires about $5.73983^\circ$ of lean. The 20° elbow margin requires $6.69556^\circ$. At 8° the shoulder is 69.59 mm forward **and 4.87 mm lower**, so the wrist is now slightly above the shoulder. Ignoring that height change alters the elbow and the load.

### An explicit preference for sharing the motion

With feet fixed, let $v=0.50\sin\beta$ be the horizontal reach gained by leaning. Suppose the animator asks for $p+v=D_s$ and wants to penalize shoulder protraction and lean with characteristic displacement scales 3 cm and 4 cm. An illustrative dimensionless cost is

$$
\mathcal C=\frac12\left[\left(\frac{p}{0.03}\right)^2+
\left(\frac{v}{0.04}\right)^2\right].
$$

Substitute $v=D_s-p$. Setting the derivative to zero gives $p/0.03^2=(D_s-p)/0.04^2$. The second derivative is positive. The unique unconstrained minimum is

$$
p=\frac{0.03^2}{0.03^2+0.04^2}D_s=0.36 D_s,\qquad
v=0.64 D_s.
$$

For $D_s=0.06$ m, the split is 2.16 cm of protraction and 3.84 cm from a $4.40465^\circ$ lean. For a second experiment impose independent travel limits $0\le p\le0.03$ m and $0\le v\le0.06$ m. At $D_s=0.09$ m the only possible pair is $(0.03,0.06)$, giving a $6.89210^\circ$ lean. These costs and bounds serve different purposes. Preferences choose among allowed configurations. Bounds can prohibit a more comfortable or mechanically advantageous configuration.

### Five candidate final poses

The first and third rows isolate the effect of moving one part. They are independent comparison cases, outside the tighter travel limits of the two combined cases. The step is a completed 12 cm advance with the torso upright. It does not specify where either foot goes during the transition.

| Candidate | $S$ in world metres | Wrist radius (m) | Spare radius before straightening (mm) | Spare radius before 20° bend (mm) |
|---|---|---:|---:|---:|
| Pure 6 cm horizontal shift | (0.060000, 1.400000) | 0.540000 | 10.000 | 1.714 |
| Preferred 6 cm split | (0.060000, 1.398523) | 0.540002 | 9.998 | 1.712 |
| Pure 8° lean | (0.069587, 1.395134) | 0.530436 | 19.564 | 11.278 |
| Combined 9 cm at limits | (0.090000, 1.396387) | 0.510013 | 39.987 | 31.701 |
| Completed 12 cm step | (0.120000, 1.400000) | 0.480000 | 70.000 | 61.714 |

Reusing §14.4 with each new $S$ gives the following angles. The first angle is relative to world forward. Elbow and wrist are relative to their parents. In every row the three angles sum to zero within rounding.

| Candidate | Upper arm world (°) | Elbow (°) | Wrist (°) | Elbow relative to shoulder (m) |
|---|---:|---:|---:|---|
| Pure horizontal shift | −9.977 | 21.977 | −12.000 | (0.295463, −0.051977) |
| Preferred split | −9.820 | 21.975 | −12.155 | (0.295605, −0.051164) |
| Pure lean | −13.434 | 30.786 | −17.353 | (0.291792, −0.069697) |
| Combined at limits | −19.561 | 44.158 | −24.597 | (0.282685, −0.100444) |
| Step | −26.429 | 58.712 | −32.283 | (0.268646, −0.133527) |

For instance the 8° lean puts the upper arm at $-13.434^\circ$ in world axes but $-5.434^\circ$ relative to the torso's forward axis. A hanging-reference shoulder coordinate would be $84.566^\circ$. Feeding the world angle directly into a local joint would double-count part of the lean.

## 14.15 Check strength after the geometry succeeds

Hold each candidate still and reuse the moments from §14.7. The load remains at the same world target in all five rows. Positive entries oppose the clockwise gravity moment. The wrist demand stays at 1.1772 N m. The last column tests **only** the illustrative opposing shoulder actuators.

| Candidate | Shoulder (N m) | Elbow (N m) | Shoulder portion due to payload (N m) | Required positive pull (N) | Shoulder margin (N m) |
|---|---:|---:|---:|---:|---:|
| Pure horizontal shift | 15.5900 | 5.7351 | 6.2784 | 321.80 | −1.0900 |
| Preferred split | 15.5921 | 5.7325 | 6.2784 | 321.84 | −1.0921 |
| Pure lean | 15.3573 | 5.6249 | 6.1844 | 317.15 | −0.8573 |
| Combined at limits | 14.8428 | 5.4141 | 5.9841 | 306.86 | −0.3428 |
| Step | 14.0770 | 5.1166 | 5.6898 | 291.54 | +0.4230 |

The preferred geometric solution is expensive at the shoulder. At 9 cm of combined travel the model requires a 306.86 N agonist with a 10 N antagonist. Saturating the agonist at 300 N leaves a 0.3428 N m deficit. If the same 9 cm were a purely horizontal translation without the torso lowering, the demand would be 14.8321 N m. The small difference comes from the changed elbow position.

### Can an unexamined feet-fixed pose succeed within these bounds?

The table alone could miss a feasible solution between sampled poses. Here there is a simple bound for the particular planar model. If the shoulder can advance at most 0.09 m, the wrist satisfies $x\ge0.51$ m relative to it. A forearm of length 0.25 m has $f_x\le0.25$, hence $e_x=x-f_x\ge0.26$. Substitution into the shoulder moment gives

$$
G_s\ge9.81[1.5(0.26)+1.9(0.51)+0.12]
=14.50899\ {\rm N\,m}>14.5\ {\rm N\,m}.
$$

This is a conservative lower bound. Under the exact toy assumptions it rules out **every** static level-hand hold with that travel cap, independent of the preference weights or elbow branch. The numerical gap of the bound is tiny. Treat it as a mathematical statement for the specified numbers. It would be a weak empirical conclusion with uncertain masses, torque capacity or leverage. Additional support, moving the load, changing orientation or allowing more travel changes the problem.

### What if the whole upright body can advance freely?

For a constant shoulder height the wrist vector is $(x,0)$ with $x=0.60-d$. Subtracting the two squared length constraints gives $e_x=(x^2+a^2-b^2)/(2x)$. Substituting into the moment gives, in SI values,

$$
G_s=9.81\left(2.65x+\frac{0.020625}{x}+0.12\right).
$$

This expression increases with $x$ over the range 0.45 to 0.55 m. Solving $G_s=14.5$ gives the larger root of

$$
2.65x^2-(14.5/9.81-0.12)x+0.020625=0.
$$

It is $x\approx0.496819$ m, corresponding to a forward advance of about **10.32 cm**. This just meets the static shoulder limit, compared with 5.83 cm for the elbow margin alone. A 12 cm shift gives some additional leverage. A step is one way to achieve that advance. The equation itself has no model of feet.

**What changes if the opposite actuator can go slack?** In a separate version allow zero antagonist tension. At 300 N agonist tension the maximum moment becomes $0.05(300)=15$ N m. Replacing 14.5 by 15 in the quadratic gives $x=0.516653$ m or **8.33 cm of advance**. This version can sustain the 9 cm pose's 14.8428 N m with about 296.86 N agonist tension. With a 10 N opposing tension it would need 306.86 N. Changing that one control can change the step decision. The comparison assumes constant moment arms, the same 300 N ceiling and the same gravity loads. Reducing opposing drive can also change small-disturbance behaviour as [chapter 16](16-condition.md) explains.

![Arm poses and static shoulder torque versus available horizontal shift](figures/leverage.svg)

### If we use the breakable spring in this same shoulder

Fit the positive cable with the fresh [chapter 16, §16.7](16-condition.md) tension-only element in series. Take a slow pull with negligible damping and a 0.05 m constant moment arm. Distinguish the force **required** at the target from force the drive can actually **deliver**. With no opposite tension $F_+=G_s/0.05$. With 10 N of opposing tension add 10 N. A fresh element loaded to $F\le300$ N extends $F/20{,}000$ m. On first monotone loading above yield, $x=0.015+(F-300)/10{,}000$ m until rupture. After unloading, the permanent set is $p=x-F/20{,}000$ m for a point on that envelope.

| Final posture | Opposing tension | Required positive tension | Extension if that tension is reached | Residual set on unloading |
|---|---:|---:|---:|---:|
| Preferred 6 cm split | 0 N | 311.84 N | 16.184 mm | 0.592 mm |
| Preferred 6 cm split | 10 N | 321.84 N | 17.184 mm | 1.092 mm |
| Combined 9 cm | 0 N | 296.86 N | 14.843 mm | 0 |
| Combined 9 cm | 10 N | 306.86 N | 15.686 mm | 0.343 mm |
| Upright 12 cm shift | 0 N | 281.54 N | 14.077 mm | 0 |
| Upright 12 cm shift | 10 N | 291.54 N | 14.577 mm | 0 |

The 281.54 N and 291.54 N results describe the same net moment under two distinct bracing choices. Under the 300 N working limit, the drive alone cannot produce the entries above 300 N. In that control model the character misses, sags or needs help. The listed post-yield extensions become relevant only if the connection actually experiences the larger loads, for instance through forced extension against a restrained mechanism or a deliberately stronger drive. A missed key can imply a large *requested* torque without any physical damage. Conversely a sudden external load can damage an unpowered component if its passive load path is still intact. A previously yielded element also starts the next attempt with a different unloaded length. Check that the actuator has enough shortening travel to take up the additional slack.

### How fragile is the 12 cm step result?

The shoulder-to-load horizontal distance is $0.70-0.12=0.58$ m. The remaining torque is about $14.5-14.077043=0.422957$ N m. An additional downward force at the marker must obey

$$
F_{\rm extra}\le\frac{0.422957}{0.58}=0.72924\ {\rm N}.
$$

That corresponds to only 74.3 g of additional mass under the chosen gravity. A further 10 N downward would require 19.8770 N m at the shoulder in the step pose and 20.9428 N m in the combined 9 cm pose. Both fail. The 5 cm prop centre shift in §14.9 would also exceed this margin. By comparison, moving the original payload's centre *toward* the shoulder by 4 cm in the 9 cm pose would reduce demand by 0.3924 N m, enough for this isolated static test if the prop and grip permit it.

### What does a torque deficit look like in animation?

The deficit establishes that the specified hold cannot persist unaided. It does not determine a unique downward displacement. For one explicit outcome, lock the elbow and wrist in their 9 cm relative pose, keep the shoulder base fixed, apply a constant saturated 14.5 N m and allow damping to settle the arm. The mass-weighted horizontal and vertical coordinates multiplied by $g$ are now 14.84280 and −1.41070 N m. The first nearby equilibrium solves

$$
14.84280\cos\delta-1.41070\sin\delta=14.5.
$$

It occurs near $\delta=8.03^\circ$ downward. The hand begins 0.61 m forward and 0.003613 m above the shoulder. The drop is $0.61\sin\delta+0.003613(1-\cos\delta)\approx85.3$ mm. This pose violates the hand-level requirement. If keeping a liquid level matters, the planner should search for another support or report a failed task. Silently accepting the sag could spoil the shot.

## 14.16 A feasible hold still needs a feasible transition

The preceding comparison is quasi-static. The step result describes a final pose. An actual animation must put the character there without breaking attachment, balance, speed or torque constraints.

1. **Plan body motion before reaching the old boundary.** One geometric experiment is $S(s)=(0.12s,1.40)$ for the extended straight reach. Now $W-S=(0.25+0.23s,-0.30+0.30s)$. This is a line segment between wrist vectors of lengths 0.3905 and 0.48 m. By the triangle inequality its length never exceeds 0.48 m. Its forward component alone stays above 0.05 m. Thus the elbow can keep the chosen margin along this path in the unrestricted planar geometry.
2. **Give that translation a physical cause.** A sliding prescribed shoulder is an external support model. For a character, choose foot contacts, a torso path, joint limits and a balance strategy. If both feet stay fixed, the allowed hip translation must follow from the leg geometry. A step needs an admissible load transfer, swing path and landing. The [locomotion chapter](17-locomotion.md) develops a separate worked walking model.
3. **Recompute the moving-base derivatives.** Use $\dot H-\dot S$ and $\ddot H-\ddot S$ for wrist geometry when the hand stays level. Add $\ddot S$ back into the elbow and centre accelerations for world force balance. Include torso angular rates when converting upper-arm world motion to a local joint. The original fixed-shoulder torque table no longer applies.
4. **Pass the reactions down the body.** For the static examples the added arm-plus-payload moment about the hip has magnitude $G_s+4.4g(S_x-d)$. It is 18.3609 N m in the 8° lean, 18.7276 N m in the 9 cm combination and 14.0770 N m in the upright step. Torso, head, other arm and other loads must be added before calculating total hip torque and ground reactions. A smaller shoulder moment can coincide with a larger hip moment.
5. **Test physical support throughout.** Under gravity alone at rest on flat nonadhesive contacts, the combined centre-of-mass projection needs to lie in the support region. During motion use force and angular momentum balance, contact friction, nonnegative normal forces and impact conditions. [MIT's treatment of highly articulated systems](https://underactuated.mit.edu/humanoids.html) explains why a static projection test cannot certify a moving step.
6. **Track and measure.** Compare requested and simulated hand position, hand tilt, payload slip, peak and sustained effort, clearance and contact state. Evaluate between display frames and repeat with a smaller physical time step. A controller may be unable to correct disturbances when nominal force uses nearly all its available capacity.

The geometric experiment in item 1 is a useful isolation test. If it fails, investigate the shoulder frame, local offsets, elbow branch and limits. If it succeeds and full-body simulation fails, examine the ground reactions, available actuation and timing before changing the arm geometry. [Chapter 15](15-demand.md) connects the hand request to a planted chain, and [chapter 16](16-condition.md) examines what changes when capacity deteriorates.

## 14.17 Extend the elbow solution into three dimensions

One research model represents the human upper limb with seven degrees of freedom across the shoulder, elbow region and wrist. [Biryukova et al.](https://pubmed.ncbi.nlm.nih.gov/10828329/) describe such a reconstruction from spatial tracking. Real joint axes and shoulder-girdle motion require calibration. Seven independent rotations with a full six-component hand pose generically leave one local freedom when the pose Jacobian has full row rank. With only a three-component point target there may be four. Joint stops and contacts can reduce those freedoms.

The geometry of one common freedom is especially helpful to an animator. With hand orientation $R_H$ specified and a wrist-to-marker vector $\mathbf c$ in the hand frame, set $W=H-R_H\mathbf c$. For $r=\|W-S\|>0$ let $\mathbf n=(W-S)/r$. The elbow must lie on two spheres,

$$
\|E-S\|^2=a^2,\qquad \|E-W\|^2=b^2.
$$

Subtract the squared equations. The component of $E-S$ along $\mathbf n$ is fixed at $\lambda=(a^2-b^2+r^2)/(2r)$. The perpendicular component has length $\rho=\sqrt{a^2-\lambda^2}$. Choose perpendicular unit vectors $\mathbf u_1,\mathbf u_2$ in the plane normal to $\mathbf n$. All geometric elbow candidates on that circle are

$$
E(\psi)=S+\lambda\mathbf n+
\rho\big(\cos\psi\,\mathbf u_1+\sin\psi\,\mathbf u_2\big).
$$

At the first B, $\lambda=0.255556$ m and $\rho=0.157135$ m. Choosing a downward perpendicular recovers the planar elbow. Turning the swivel angle $\psi$ moves the elbow around the wrist axis while preserving both lengths and the hand pose in the ideal spherical geometry. See [the elbow-circle discussion in Carnegie Mellon's animation research](https://publications.ri.cmu.edu/storage/publications/pub_files/2004/8/451.pdf#page=5).

A pole target chooses a preferred side by projecting its direction into the perpendicular plane. Near alignment with the shoulder-to-wrist axis that projection becomes unreliable. Carry forward a previous valid direction, or use a secondary anatomical guide. As $\rho$ tends to zero the circle collapses and the elbow side becomes poorly determined. Keep twist continuity through the singular region. If the wrist or shoulder cannot realize a candidate rotation, reject it even if the elbow point satisfies both distance equations.

A 3D controller can rank feasible swivels by shoulder load, joint proximity to limits, previous pose and clearance from the torso or a prop. Forearm twist can rotate the palm without appreciably changing the elbow point. An anatomical rig needs a documented distribution of this twist. Use local orientation errors and angular velocities in compatible frames for multi-axis drives as in [chapter 11](11-characters.md). Then pass the solved bone transforms to the animation engine for skinning.

## 14.18 Acceptance checks for the arm shot

| Test | Expected result with these inputs | If it fails, inspect |
|---|---|---|
| Reconstruct the marker from the solved pose | A, B and intermediate hand positions reproduced with $\phi=0$ | Bind offsets, local versus world angles, units, wrist marker |
| Plot the bend through the reach | Elbow initially bends, peaks at 94.7065° and then opens | Interpolated joint keys, inverse branch, path definition |
| Reconstruct rates and accelerations | Joint rates sum to zero for the level hand. Midpoint elbow acceleration is (−0.15142, 1.25887) m/s² | Squared-speed terms, relative and absolute rates, time units |
| Hold the loaded arm at B | Torques (13.32525, 4.80145, 1.17720) N m and upward support 43.164 N | Gravity sign, payload counted twice, incorrect lever arms |
| Run inverse dynamics at 0.25 s | (8.72648, 6.67762, 1.37970) N m | Rod inertias, centres, angular acceleration and inertial reference frame |
| Compare net mechanical work with change in potential | About 7.694 J in the ideal one-second reach | Hidden support work, damping, tracking errors or an inconsistent load |
| Halve duration | At 0.125 s shoulder torque is 15.24261 N m and elbow torque is 9.30206 N m | Incorrect retiming, gravity scaled together with inertia |
| Move the hand target to $B_+$ with the original shoulder | 50 mm geometric shortfall even at full extension | Bone stretching, moving base, silent target projection |
| Allow the combined 9 cm motion | Geometry passes. Shoulder hold exceeds capacity by 0.3428 N m | Frame of the lean, load, force bounds and antagonist tension |
| Advance the body 12 cm | Static shoulder margin about 0.4230 N m. Whole-body transition remains to be verified | Confusion between a pose, a feasible path and a tracked movement |

The principal design decision is to retain both the **requested hand task** and the **realized movement**. A successful frame should explain the joint motion, the loads, the available support and any remaining error. An animator can then choose whether to preserve timing, relax the hand orientation, move the feet, change the prop or accept a visible struggle.

[Return to the guide](README.md) · [Continue to how movement and loads spread through the body](15-demand.md)
