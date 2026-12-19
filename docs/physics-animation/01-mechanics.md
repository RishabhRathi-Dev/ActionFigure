# 1 · From a moving point to a spinning prop

[Guide](README.md) · [Next, solving for a target](02-targeting.md) · [A complete throw and catch](10-case-study.md) · [Active bodies](13-rig.md)

Our shot starts with the centre of a 2 kg object at $(0,0,1)$ metres. It must pass through $(4,0,1)$ one second later. The first question for an animator is **which point on the object matters?** A spinning hammer can put its centre in exactly the right place while the head misses the nail. This chapter builds the state needed to answer both questions.

## 1.1 What the symbols measure

A number describes mass or time. A vector is a list of components in a specified frame. A matrix maps vectors to vectors. Use column vectors. A dot above a quantity denotes differentiation with respect to time. At a discontinuous impact we use separate values immediately before and after.

| Symbol | Meaning in this guide | Units |
|---|---|---|
| $t,h,T$ | Time, fixed step duration, requested arrival time relative to release | s |
| $\mathbf x,\mathbf r$ | Centre of mass (COM) position, displacement from COM to some point | m |
| $\mathbf v=\dot{\mathbf x},\ \mathbf a=\dot{\mathbf v}$ | Linear velocity, acceleration | m/s, m/s² |
| $m,\mathbf p=m\mathbf v$ | Constant mass, linear momentum | kg, kg m/s |
| $\mathbf F,\mathbf J$ | Force, impulse integrated over an interval | N, N s |
| $R,q$ | Proper rotation matrix, equivalent unit quaternion | dimensionless |
| $\boldsymbol\omega,\boldsymbol\alpha$ | Angular velocity, angular acceleration | rad/s, rad/s² |
| $I_B,I_W$ | Inertia tensor about COM in body and world coordinates | kg m² |
| $\mathbf L,\boldsymbol\tau$ | Angular momentum about COM, torque about COM | kg m²/s, N m |

The guide uses SI units and a right-handed frame. Positive X is the main travel direction, Y points left looking along X with Z up, and $\hat{\mathbf x}\times\hat{\mathbf y}=\hat{\mathbf z}$. Gravity is a **chosen** uniform $\mathbf g=(0,0,-9.81)$ m/s². Values are world-space unless marked $B$ for body coordinates. These are exchange conventions. [Chapter 7](07-game-engines.md) handles other frames. The physics definitions follow [OpenStax on Newton's second law](https://openstax.org/books/university-physics-volume-1/pages/5-3-newtons-second-law), [impulse](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions) and [Baraff, rigid body dynamics I, sections 2–4](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf).

Three vector operations do most of the work.

- $\mathbf d=\mathbf b-\mathbf a$ points from A to B. Its length is $\|\mathbf d\|=\sqrt{\mathbf d\cdot\mathbf d}$. Divide by length to get a unit direction only when length is nonzero.
- $\mathbf v\cdot\mathbf n$ is signed speed along a **unit** normal $\mathbf n$. Subtract $(\mathbf v\cdot\mathbf n)\mathbf n$ from velocity to isolate tangential motion.
- $\mathbf r\times\mathbf F$ is perpendicular to both operands with magnitude $\|\mathbf r\|\,\|\mathbf F\|\sin\theta$. Reverse the order and its sign flips. A force parallel to the lever arm supplies no torque about that origin. See [OpenStax on vector products](https://openstax.org/books/university-physics-volume-1/pages/2-4-products-of-vectors).

## 1.2 How a force becomes a path

For constant mass in an inertial frame,

$$
\frac{d\mathbf p}{dt}=\sum_i\mathbf F_i,\qquad
\dot{\mathbf v}=\frac{1}{m}\sum_i\mathbf F_i,\qquad
\dot{\mathbf x}=\mathbf v.
$$

A force changes velocity. The accumulated velocity changes position. Integrating twice when acceleration is constant gives

$$
\mathbf v(t)=\mathbf v_0+\mathbf a t,\qquad
\mathbf x(t)=\mathbf x_0+\mathbf v_0t+\tfrac12\mathbf a t^2.
$$

For example, $6$ N acting alone along X on $2$ kg gives $3$ m/s². After $0.5$ s from rest, speed is $1.5$ m/s and travel is $0.375$ m. Multiplying **final** speed by time would give twice the distance. These are the constant-acceleration relations in [OpenStax, projectile motion, equations 4.19–4.23](https://openstax.org/books/university-physics-volume-1/pages/4-3-projectile-motion) in vector form. With wind the force may change at every instant. Use [numerical integration](03-simulation.md) unless a special analytic solution applies.

A finite impulse obeys

$$
\mathbf J=\int_{t_0}^{t_1}\sum_i\mathbf F_i(t)\,dt=\mathbf p_1-\mathbf p_0.
$$

An ideal instantaneous event uses $\mathbf v^+=\mathbf v^-+\mathbf J/m$ and keeps $\mathbf x$ continuous. An impulse of 6 N s on 2 kg changes speed by 3 m/s along its direction if starting at rest. Applying 6 N for one 120 Hz tick produces 0.05 N s and 0.025 m/s. A force API may already multiply by the solver step. A one-shot impulse must be consumed exactly once even when the render frame contains several physics steps. [OpenStax, impulse–momentum theorem](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions)

| Artist request | Quantity to supply | What changing mass does |
|---|---|---|
| Same downward acceleration for all objects | $\mathbf F=m\mathbf g$ or the engine gravity setting once | Acceleration stays fixed |
| Same push for half a second | A fixed force over time | Twice the mass gives half the acceleration from that push |
| Same kick at release | One specified impulse | Twice the mass gives half the velocity change |
| Same initial path regardless of mass in vacuum | Initial velocity or mass-scaled impulse | Momentum and launch energy increase with mass |
| Same keyed path through a crowd | Prescribed pose with consistent kinematic velocity | Can transfer momentum without experiencing a matching response in a one-way setup |

## 1.3 Add orientation, size and a pivot

A free body has three independent translations and three independent rotations. Pick a body frame at COM. Its rigid transform maps a point $\mathbf s_B$ fixed to the body to

$$
\mathbf r=R\mathbf s_B,\qquad \mathbf y=\mathbf x+\mathbf r,\qquad
\dot{\mathbf y}=\mathbf v+\boldsymbol\omega\times\mathbf r.
$$

The velocity follows by differentiating, since $\dot R=[\boldsymbol\omega]_\times R$ for world angular velocity, where $[\mathbf a]_\times\mathbf b=\mathbf a\times\mathbf b$. One more derivative gives

$$
\ddot{\mathbf y}=\mathbf a+\boldsymbol\alpha\times\mathbf r+
\boldsymbol\omega\times(\boldsymbol\omega\times\mathbf r).
$$

The final term points inward for a perpendicular offset. These formulas assume a **rigid** local offset. A sliding attachment adds its own relative motion. [Baraff, sections 2.3–2.5 on angular velocity and point velocity](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf)

**A common export error.** If the mesh origin is 0.25 m along body X from COM, when $R$ turns +90° about Z the origin is at COM plus $(0,0.25,0)$. If angular velocity is then $(0,0,4)$ rad/s, that origin moves at $(-1,0,0)$ m/s **relative to COM**. Writing COM translation directly onto the mesh origin produces an apparent slip. Record the full constant transform from mesh coordinates into the COM frame. For column vectors, world-from-mesh equals world-from-body times body-from-mesh. See [mesh preparation](04-meshes.md).

## 1.4 Torque and inertia

Applying $\mathbf F_i$ at world point $\mathbf y_i$ gives

$$
\boldsymbol\tau=\sum_i(\mathbf y_i-\mathbf x)\times\mathbf F_i+
\boldsymbol\tau_{\rm direct},\qquad
\dot{\mathbf L}=\boldsymbol\tau.
$$

For a rigid mass distribution centred on the body origin, with $E$ the $3\times3$ identity,

$$
I_B=\int \left[(\mathbf s_B\cdot\mathbf s_B)E-\mathbf s_B\mathbf s_B^\mathsf{T}\right]\,dm,\qquad
I_W=R I_B R^\mathsf{T},\qquad \boldsymbol\omega=I_W^{-1}\mathbf L.
$$

Mass farther from an axis contributes more to resistance about that axis. For point samples the integral becomes a mass-weighted sum. Using one equal mass per render vertex makes tessellation density a physical property. Prefer a declared solid, shell or measured inertia. For a nondegenerate free body use a positive definite symmetric inertia and validate its physical construction. Locked axes need explicit constraints. [Baraff, derivation of inertia and angular momentum](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf)

Differentiating $\mathbf L=I_W\boldsymbol\omega$ using the rotation derivative above gives

$$
I_W\boldsymbol\alpha+\boldsymbol\omega\times(I_W\boldsymbol\omega)=\boldsymbol\tau.
$$

This cross term matters in 3D. With zero external torque, **world angular momentum** stays constant even when angular velocity changes. A scalar $I\alpha=\tau$ works for a fixed principal axis with compatible torques. If using a library, let it handle angular integration once. If writing a study solver, updating world momentum first and recovering angular velocity from current orientation avoids forgetting the cross term.

**Numerical check.** At a fixed instant apply $\mathbf J=(0,2,0)$ N s at $\mathbf r=(0.3,0,0)$ m to a stationary 2 kg body with world principal Z inertia $0.12$ kg m². The impulse changes momentum by $\mathbf J$, so $\Delta v_y=1$ m/s. Angular impulse is $\mathbf r\times\mathbf J=(0,0,0.6)$ kg m²/s and $\Delta\omega_z=5$ rad/s. At that point the extra velocity from spin is $1.5$ m/s along Y. Its total velocity is $2.5$ m/s. At COM the same push would produce no spin. The inertia here is an example input, independent of the flight benchmark.

## 1.5 Representing and advancing rotation

Our quaternion is a scalar followed by a vector, $q=(w,\mathbf u)$ with Hamilton multiplication. It actively rotates body vectors into the world. Set $q=(1,0,0,0)$ for identity and use $q(0,\mathbf s_B)q^*$ for the rotated pure vector when $q$ has unit length. For two rotations,

$$
(w,\mathbf u)\otimes(s,\mathbf v)=
(ws-\mathbf u\cdot\mathbf v,\ w\mathbf v+s\mathbf u+\mathbf u\times\mathbf v).
$$

With constant world angular velocity over one step and $\theta=h\|\boldsymbol\omega\|$,

$$
\delta q=\left(\cos\tfrac{\theta}{2},
\frac{\boldsymbol\omega}{\|\boldsymbol\omega\|}\sin\tfrac{\theta}{2}\right),\qquad
q_{k+1}=\operatorname{normalize}(\delta q\otimes q_k).
$$

For zero speed use identity. Near zero the vector part approaches $h\boldsymbol\omega/2$. Multiplication moves to the right for a body-frame increment. With time-varying spin this is a frozen-rate approximation. Use the engine's rotation step if it owns dynamics. [Baraff, quaternion appendix](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf) and [Lynch and Park, exponential coordinates of rotation](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-2-3-exponential-coordinates-of-rotation-part-1-of-2/)

Since $q$ and $-q$ act identically, negate a sample if its dot product with the previous sample is negative before shortest-path interpolation. The shortest angular error for normalized samples follows from the scalar part of the relative quaternion,

$$
\theta_{\rm err}=2\arccos\left(\operatorname{clamp}(|q_a\cdot q_b|,0,1)\right).
$$

This measures endpoint agreement only. A keyed 360° spin can disappear between identical endpoint orientations. Keep intermediate samples, check angular speeds, and preserve a turn count or unwrapped phase for intentional multi-turn motion. At 24 fps one turn per frame is completely invisible to orientation-only sampling at frame boundaries.

## 1.6 Energy as a debugging signal

With only uniform gravity and ideal rigid motion, the energy to monitor (with $g=\|\mathbf g\|$) is

$$
E_{\rm mech}=\tfrac12 m\|\mathbf v\|^2+\tfrac12\boldsymbol\omega^\mathsf T I_W\boldsymbol\omega+mgz.
$$

A point force contributes instantaneous power $\mathbf F\cdot\dot{\mathbf y}$. Substituting the point velocity gives $\mathbf F\cdot\mathbf v+(\mathbf r\times\mathbf F)\cdot\boldsymbol\omega$. Count either expression once. Include changes from actuators, moving supports, impacts, damping and wind before diagnosing numerical drift. A prescribed moving platform may add energy. A still fluid with pure drag always removes kinetic energy relative to that fluid. [OpenStax on work and kinetic energy](https://openstax.org/books/university-physics-volume-1/pages/7-summary), [rotational kinetic energy](https://openstax.org/books/university-physics-volume-1/pages/10-4-moment-of-inertia-and-rotational-kinetic-energy) and [potential energy](https://openstax.org/books/university-physics-volume-1/pages/8-1-potential-energy-of-a-system)

**Check the flight.** In vacuum at release, the translational energy is $4^2+4.905^2=40.059025$ J. At the apex it is $16$ J. The difference of $24.059025$ J equals $2(9.81)(1.22625)$ J of gained potential. If a simulator disagrees, first check units, duplicate gravity, hidden damping and step size.

**Try it.** Move the impulse in section 1.4 to $(-0.3,0,0)$. Predict which components reverse, then compute the velocity at the original +X point. Its Y velocity is now $1-1.5=-0.5$ m/s, even though the COM still travels along +Y. This is why a catch solver needs the velocities of both contact points.

[Continue to the inverse problem](02-targeting.md)
