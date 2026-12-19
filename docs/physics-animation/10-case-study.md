# 10 · A throw that hits the mark and still fails

[Master analysis](README.md) · [Mechanics](01-mechanics.md) · [Targeting](02-targeting.md) · [Grips and wind](05-forces-props.md) · [Character dynamics](11-characters.md) · [Other movements](21-movement.md)

**Question.** A character throws a 2 kg tool across a four-metre opening. It has to turn once, clear the scenery, put a marked grip in a second hand one second later, and come to rest. Which of those requirements follow from solving a parabola?

**Finding.** The centre and grip can both hit their marks with the right orientation and timing, while a corner hits the scenery first. Remove the scenery and a second problem remains. A single contact at the marked grip cannot remove the incoming linear and angular momenta together. Both failures follow from the geometry and mechanics. Tuning a simulation cannot change them while the assumptions are fixed.

The analyses below deliberately separate candidate flight, obstruction, ideal capture, finite braking and wind. Once the first collision occurs, the unobstructed continuation is a counterfactual. The analysis uses SI units throughout and assumes an idealized tool and receiver. The dimensions and loads define a study problem. The derivations apply the sources cited at each step.

## 10.1 State the physical problem precisely

Use the [homogeneous box from chapter 4](04-meshes.md) as a surrogate for a compact tool. The ideal grip is a small socket rigidly fixed to it. Treat it as an accessible attachment frame with negligible added mass. A real recess, protruding handle or finger would require its own collision shapes. This abstraction is deliberately favourable to the catch.

| Property | Assumption | Why it matters |
|---|---|---|
| Full dimensions along local X, Y, Z | 0.40, 0.10, 0.20 m | The outer corners can strike before a centreline reaches an obstacle |
| Mass and selected principal inertia | $m=2$ kg, $I_y=m(0.40^2+0.20^2)/12=1/30$ kg m² | Momentum and spin respond differently to a grip impulse |
| COM at release and desired arrival | $\mathbf A=(0,0,1)$ m and $\mathbf B=(4,0,1)$ m | These refer to the centre of mass, abbreviated COM |
| Grip in body coordinates | $\mathbf r_B=(0.15,0,0)$ m | Required hand locations at release and arrival are (0.15, 0, 1) and (4.15, 0, 1) m |
| Duration and orientation | 1 s, initially aligned axes, one full turn about negative world Y | The endpoints have the same orientation. The intended rotation history is an extra condition. |
| Flight | Uniform gravity $(0,0,-9.81)$ m/s², no other loads for the first analysis | Constant angular momentum about COM, ballistic COM motion |
| Capture | Stationary receiver in the impact model, then a separate moving receiver in the finite-duration model | Distinguishes meeting the grip, stopping the grip and stopping the whole tool |

The free-flight assumptions permit exact constant spin because the chosen axis is principal and external torque about COM is zero. In general torque-free motion of an asymmetric body does not maintain constant world angular velocity. See [Baraff, rigid body rotation and inertia](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf).

## 10.2 Translation and rotation have to agree at the hand

From the [constant-acceleration equations](https://openstax.org/books/university-physics-volume-1/pages/4-3-projectile-motion), at time t measured in seconds for this one-second trial,

$$
\mathbf x_C(t)=(4t,0,1+4.905t(1-t)),\qquad
\mathbf v_C(t)=(4,0,4.905-9.81t).
$$

Write $\theta=2\pi t$ for the **magnitude** of the angle about negative Y. Rotation of the local grip into world space gives

$$
\mathbf r(t)=(0.15\cos\theta,0,0.15\sin\theta),\qquad
\mathbf x_G(t)=\mathbf x_C(t)+\mathbf r(t).
$$

Differentiating gives

$$
\mathbf v_G(t)=
(4-0.30\pi\sin\theta,\ 0,\ 4.905-9.81t+0.30\pi\cos\theta).
$$

This is also the rigid point relation $\mathbf v_G=\mathbf v_C+\boldsymbol\omega\times\mathbf r$ with $\boldsymbol\omega=(0,-2\pi,0)$ rad/s. The sign can be checked at release. Negative Y rotation carries the positive X grip upward. [Baraff, section 2.5](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf)

| Time | COM position (X, Z) in m | Grip position (X, Z) in m | Grip velocity (X, Z) in m/s |
|---:|---:|---:|---:|
| 0 | (0, 1) | (0.15, 1) | (4, 5.84748) |
| 0.25 | (1, 1.91969) | (1, 2.06969) | (3.05752, 2.45250) |
| 0.50 | (2, 2.22625) | (1.85, 2.22625) | (4, −0.94248) |
| 0.75 | (3, 1.91969) | (3, 1.76969) | (4.94248, −2.45250) |
| 1 | (4, 1) | (4.15, 1) | (4, −3.96252) |

Three consequences are visible without a simulation.

1. At the COM apex the grip is already descending. A director's request to put the handle at its highest point on frame 13 differs from a COM apex on that frame.
2. To release without an additional impulse, the throwing hand needs the grip velocity **and** the body's angular rate at separation if held rigidly. Matching the COM velocity to the hand instead introduces a 0.94248 m/s vertical error here.
3. At arrival the grip has speed 5.63042 m/s, even though its location and orientation are correct. A stationary hand therefore meets a moving point. A receiver matching only its linear velocity still has to contend with relative spin.

### Which quantities may be independently prescribed?

Suppose the artist specifies a final grip position $\mathbf b$ and final body orientation $R_T$. Then $\mathbf B=\mathbf b-R_T\mathbf r_B$ fixes the required COM endpoint. Once A, B, T and gravity are fixed, release and arrival translation are fixed. For velocity-continuous rigid attachment without a capture impulse the hand velocity must therefore satisfy

$$
\mathbf v_{\rm hand}(T)=
\frac{\mathbf b-R_T\mathbf r_B-\mathbf A}{T}
+\frac{\mathbf gT}{2}+\boldsymbol\omega_T\times R_T\mathbf r_B.
$$

This is a **compatibility equation**, derived by substitution. A prescribed moving hand cannot independently demand another velocity unless an input changes. The contact normal, angular velocity and collision-free approach impose additional conditions. Giving the optimizer a larger penalty for hand slip cannot create the missing physical freedom.

## 10.3 Why the centreline clears and the tool collides

Put a thin solid panel across all relevant Y positions. Its X extent is [1.99, 2.01] m and it rises from the ground to 2.10 m. At $t=0.5$ the COM is above it at 2.22625 m. The box is upside down but aligned with the axes. Its lowest surface is 2.12625 m. Even a full-shape check at that instant reports **26.25 mm clearance**.

Now examine the preceding display frame at 24 fps. Frame 1 is release. Frame 12 is $t=11/24$ s, with $\theta=165^\circ$. Select one material corner with local $(r_x,r_z)=(-0.20,+0.10)$ m. Body rotation about negative Y gives

$$
x_{\rm corner}=4t+r_x\cos\theta-r_z\sin\theta,\qquad
z_{\rm corner}=1+4.905t(1-t)+r_x\sin\theta+r_z\cos\theta.
$$

Substitution gives $x_{\rm corner}=2.000637$ m and $z_{\rm corner}=2.069378$ m. Both lie inside the panel. Along Z this corner is **30.62 mm below the top**, which is not the minimum penetration depth along an arbitrary separation direction. By continuity the first contact happened no later than this time. We have proved collision without assuming what happens after impact.

| Approximation | Verdict for this shot | Reason |
|---|---|---|
| Ballistic COM path | Clears | Ignores extent |
| Box at the centre crossing only | Clears | Ignores earlier orientations |
| Swept COM with enclosing sphere of radius $\sqrt{0.20^2+0.05^2+0.10^2}\approx0.2291$ m | Flags potential collision | Encloses the box but can overpredict other encounters |
| Actual corner at frame 12 | Definite intersection on the proposed free path | One occupied material point suffices to disprove nonintersection |

An enclosing bound works asymmetrically. Clearance of the entire bound certifies clearance of the enclosed shape under the same continuous motion. Overlap of the bound usually does not certify collision. A finite set of sampled corners can prove an intersection and still miss an edge-face contact elsewhere. See [Catto on time of impact](https://box2d.org/files/ErinCatto_ContinuousCollision_GDC2013.pdf) and [Unity on limitations of linear sweeps for rotation](https://docs.unity3d.com/6000.0/Documentation/Manual/sweep-based-ccd.html).

**A conservative feasible revision.** Keep exactly one principal-axis turn but allow a different T. The box's X and Z offsets are bounded by $r=\sqrt{0.2^2+0.1^2}=0.223607$ m because Y is fixed by this rotation. In normalized time $s=t/T$ only

$$
s\in [s_0,1-s_0],\qquad s_0=(1.99-r)/4
$$

can overlap the panel in X. Over that interval $s(1-s)$ is smallest at either endpoint. A sufficient, conservative clearance test is therefore

$$
1+\tfrac12 g T^2 s_0(1-s_0)-r>2.10.
$$

For $T=1.05$ s the left side is about 2.11 m. The full rotating box must clear this particular panel under the stated assumptions. The bound gives no claim of shortest feasible duration. A change to 1.05 s also changes the required launch and angular speed to $(4/1.05,0,9.81(1.05)/2)$ m/s and $-2\pi/1.05$ rad/s about Y. With whole-frame delivery at 24 fps, 1.05 s is 25.2 frame intervals. A 26-interval alternative gives $T=26/24$ s and satisfies the bound. The two hands must now be checked at the new times.

## 10.4 Can an impulse at the grip create this throw?

For the rest of the one-second analysis remove the panel. Consider first an instantaneous launch **from rest**. The [impulse–momentum theorem](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions) gives $\mathbf J=(8,0,9.81)$ N s. The intended angular momentum about COM is $I_y\omega_y=-0.209440$ kg m²/s.

A single force impulse at the stated grip also imports angular impulse $\mathbf r\times\mathbf J$. Its Y component is $-0.15(9.81)=-1.4715$ N m s. This would give $\omega_y=-44.145$ rad/s, over seven turns in a second. This single impulse has already been fixed by translation, so there is no way to reduce the spin by adjusting its magnitude without changing the COM path. [Modern Robotics on forces and moments](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-4-wrenches/)

The missing launch couple is $-0.209440-(-1.4715)=+1.26206$ N m s about Y. A second contact, a torque-transmitting grip or an earlier preparation motion could supply it. Alternatively, the same net impulse applied at $r_z=0$ and $r_x=0.209440/9.81=0.02135$ m would give the intended spin, if an attachment actually existed there.

This does not invalidate throwing with a hand. A hand typically accelerates a held prop over a finite interval, and simple release can preserve its existing state. The contradiction concerns a particular claim that a kick at one point creates the entire state from rest. The distinction matters whenever a hand is shown stationary until the release frame.

## 10.5 Why stopping the grip leaves the body moving

Immediately before contact the body carries

$$
\mathbf p^-=(8,0,-9.81)\ \mathrm{kg\,m/s},\qquad
L^-_{C,y}=-0.209440\ \mathrm{kg\,m^2/s}.
$$

To stop instantly requires $\mathbf J=(-8,0,9.81)$ N s and angular impulse $+0.209440$ N m s. At the positive-X grip this linear impulse produces **negative** angular impulse $-1.4715$ N m s. A full stop needs an additional **positive 1.68094 N m s** about Y. Even unlimited force at that one fixed point cannot generate an independent couple. A weld that simply freezes the body at contact has implicitly supplied this missing angular impulse.

A second derivation exposes what happens if only the grip stops. Assume an ideal stationary pin instantaneously captures G, keeps it fixed, and transmits no impulsive couple. Gravity has negligible impulse over the instantaneous event. Angular momentum **about the fixed pin** is conserved through capture. See [OpenStax on conservation of angular momentum](https://openstax.org/books/university-physics-volume-1/pages/11-3-conservation-of-angular-momentum), the [parallel-axis analysis](04-meshes.md) and [MIT on impulsive contact](https://underactuated.mit.edu/multibody.html).

$$
L^-_{G,y}=I_y\omega_y^-+
[(\mathbf x_C-\mathbf x_G)\times\mathbf p^-]_y
=-0.209440-1.4715=-1.680940.
$$

After capture the body rotates about the pin with $I_G=1/30+2(0.15)^2=0.0783333$ kg m². Hence

$$
\omega_y^+=L^-_{G,y}/I_G=-21.4588\ \mathrm{rad/s},\qquad
v^+_{C,z}=0.15\omega_y^+=-3.21882\ \mathrm{m/s}.
$$

The pin is stationary and the tool continues to swing. Spin has **increased** because incoming translation has been partly converted into rotation about the pin. There is no energy paradox. Kinetic energy before impact is about 40.717 J. Afterward it is $\tfrac12 I_G(\omega_y^+)^2=18.035$ J. Roughly 22.68 J has been dissipated.

A pin can exert a bilateral constraint reaction. If instead an idealized single point of support with upward normal were to make the same velocity change through a simple Coulomb impulse law, the required impulse would be $(-8,0,3.37236)$ N s. The necessary friction ratio would be $8/3.37236\approx2.37$. Below that coefficient this sticking candidate lies outside the impulse cone. Even achieving the ratio would not lock the orientation. This test is specific to the chosen impact model. Human grip friction would require independent measurements. [Friction cones](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-1-friction/) and [force closure](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-3-force-closure/)

## 10.6 A finite, moving catch changes the feasible set

Now allow the hand to move with the incoming grip, apply a general force and couple, then come to rest over $\tau$ seconds. Assume the prop experiences only gravity and the receiver. Integrating the COM balance to rest gives

$$
\mathbf J_{\rm hand}=(-8,0,9.81+19.62\tau),\qquad
\|\overline{\mathbf F}_{\rm hand}\|=
\frac{\sqrt{8^2+(9.81+19.62\tau)^2}}{\tau}.
$$

The $19.62\tau$ term is the additional support impulse during braking. The magnitude of the average force is a lower bound on peak magnitude by the triangle inequality. A 0.10 s stop needs at least 142.33 N of peak force. With a **hypothetical** cap of 120 N, squaring the inequality gives

$$
(120^2-19.62^2)\tau^2-2(9.81)(19.62)\tau-(8^2+9.81^2)\ge0.
$$

Its positive root is 0.12154 s. A faster complete stop is ruled out under this force cap even before checking torque, reach or comfort. The cap is an illustrative model parameter with no biomechanical interpretation.

For a specific 0.10 s capture, choose constant COM acceleration and constant angular deceleration about Y. Then the force is $(-80,0,117.72)$ N and the total required Y torque about COM is $I_y(2\pi/0.10)=+2.0944$ N m. At the start, the off-centre hand force alone creates $-17.658$ N m. The receiver must **also** supply a $+19.7524$ N m couple at that instant. This changes as the lever arm rotates. An unbounded six-axis attachment can conceal a severe torque requirement.

The COM continues $(0.20,0,-0.24525)$ m during the stop. Rotation continues another 18° about negative Y. The grip displacement is

$$
\Delta\mathbf x_G=(0.20,0,-0.24525)+
0.15(\cos18^\circ-1,0,\sin18^\circ)
\approx(0.19266,0,-0.19890)\ \mathrm m.
$$

A believable follow-through here occupies about 19 cm forward and 20 cm downward. A director who wants the object **at rest** precisely at B must begin the capture earlier, adjust the release, or permit another path. A director who wants **first touch** at B can allow this follow-through. The distinction changes the required hand poses before and after the named frame.

## 10.7 Wind changes both aim and confidence

Isolate translation so the wind result can be interpreted. Use the same endpoints, duration and mass. Suppress rotation and take a fixed reference area of 0.08 m², illustrative air density 1.2 kg/m³ and drag coefficient 1. These are deliberately simplified inputs. The rotating box's projected area is generally variable. This numerical example does **not** certify that box in wind.

From [NASA Glenn's drag relation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/) and [the vector model in chapter 5](05-forces-props.md), let $\mathbf u=(0,5,0)$ m/s and $\beta=k/m=\rho C_D A/(2m)=0.024$ m⁻¹. Then

$$
\ddot{\mathbf x}=\mathbf g+\beta\|\mathbf u-\dot{\mathbf x}\|(\mathbf u-\dot{\mathbf x}).
$$

The values below use the [classical fourth-order integration rule](03-simulation.md) at 120 Hz and the [shooting method](02-targeting.md) with central perturbations of $10^{-4}$ m/s in each component. Air velocity is constant. The three components of the launch are the only adjustable quantities. No collision or post-launch drive is present.

| Quantity | Vacuum release used unchanged in air | Release adjusted for the same air |
|---|---:|---:|
| Initial velocity (m/s) | (4, 0, 4.905) | (4.353336, −0.441670, 5.061176) |
| Position after 1 s (m) | (3.696883, 0.378896, 0.866345) | (4, 0, 1) to reported precision |
| Arrival velocity (m/s) | (3.418944, 0.726320, −4.897282) | (3.681493, 0.398134, −4.768570) |
| Miss at 1 s | 503.30 mm | Less than $10^{-9}$ m in the fitted numerical model, using unrounded inputs |
| Required initial impulse from rest | 12.6584 N s | 13.3809 N s |

![Viewed from above, the adjusted launch first travels upwind and then returns to the requested point](figures/wind.svg)

The 503 mm miss includes a 303 mm forward deficit and a 134 mm vertical deficit. Merely aiming sideways assumes the three drag components are independent. They share the relative-speed norm. The revised launch fixes the endpoint yet changes the velocity the hand must absorb.

**Numerical uncertainty versus model uncertainty.** At the fitted launch, refining the time step from 120 to 480 Hz changes this simple smooth endpoint by less than a nanometre. Holding the launch fixed and changing wind to 4 or 6 m/s gives misses of **115.21 and 131.59 mm** respectively. These two sensitivity trials do not establish a probability distribution. The finite-interval ratio is of order 0.12 m of miss per m/s of wind change. A 5 mm capture goal would require much tighter control of wind near this regime or help from receiver motion. No amount of numerical precision estimates unknown aerodynamic coefficients.

**Separate analytic check.** In still air, drop from rest with positive downward speed $v_d$. The scalar law is $\dot v_d=g-\beta v_d^2$. Separation of variables gives

$$
v_d=\sqrt{g/\beta}\tanh(\sqrt{g\beta}\,t),\qquad
d=\frac{\ln\cosh(\sqrt{g\beta}\,t)}{\beta}.
$$

Differentiation verifies $d'=v_d$ and $v_d'=g-\beta v_d^2$. As $\beta$ tends to zero, the expansion of $\ln\cosh x$ begins with $x^2/2$, yielding the vacuum limit $gt^2/2$. This check isolates signs and coefficients in a special case. It cannot establish real drag on a moving, spinning tool.

## 10.8 A powered alternative and its consequences

Consider a **different mechanism** that supports weight and actively brakes along a rail. Use the same 4 m displacement and 2 kg mass, 36 N horizontal limit, [quintic reference and proportional-derivative tracking](02-targeting.md), with natural frequency 10 rad/s and damping ratio one. Forces are sampled every 1/120 s and held over each interval, so constant-acceleration propagation on each interval is exact for the held input. Track the final position for a further 0.5 s. The disturbance, when present, is −2 N s at mid-move before the next force evaluation.

| Time allowed | Disturbance | Feedback | Saturated intervals before deadline | X at deadline | Signed velocity at deadline | Worst absolute position error in next 0.5 s, including deadline |
|---|---:|:---:|---:|---:|---:|---:|
| 1.00 s | None | Yes | 86 of 120 | 4.22935 m | +0.37767 m/s | 233.16 mm |
| 1.25 s | None | Yes | 0 of 150 | 3.99863 m | −0.01702 m/s | 1.738 mm |
| 1.25 s | −2 N s | No, reference acceleration only | 0 of 150 | 3.37411 m | −1.00000 m/s | 1125.89 mm |
| 1.25 s | −2 N s | Yes | 1 of 150 | 3.99754 m | −0.00816 m/s | 2.542 mm |

These are discrete model results, with peak errors taken over tick samples. With no feedback the missed displacement caused by the kick alone is exactly $1(1.25/2)=0.625$ m by the deadline. The kick changes velocity by −1 m/s and the prescribed acceleration does not react. With feedback the system is able to dissipate this error. The one-second case has a different failure. Its nominal curve asks for more force than available. The [variational comparison](12-motion-selection.md) shows which other curves still satisfy the same deadline.

## 10.9 What the shot actually proves

| Claim | Verdict under the stated assumptions | What could change it |
|---|---|---|
| COM and grip can reach their targets in one second with one turn | Yes, in unobstructed vacuum | A real grip or launcher may restrict initial motion |
| The one-second throw clears the example panel | No, an actual corner enters the panel | More time, another orientation history, a different release or moving the obstacle |
| One impulse at the specified grip launches the stationary prop as desired | No, it creates too much angular momentum | Preparation before release or an independent torque |
| A stationary pin at that grip arrests all motion | No, about 18 J of kinetic energy remains | A reaction couple, multiple contacts or a finite braking interval |
| A receiver limited to 120 N can stop the incoming tool within 0.10 s | No, the required mean-force magnitude already exceeds 142 N | More time, co-motion that changes the incoming state, or added external support |
| Solving for one wind speed guarantees a robust catch | No, the neighbouring wind trials miss by more than 11 cm | Better observations, active response or a larger capture window |

The first condition can succeed while every later one fails. That is the main reason to analyse a shot by **phases, contact points and available reactions**, then assess what the artist is actually willing to change.

[Read the feasibility assessment](09-design.md) · [Compare motion-selection principles](12-motion-selection.md)
