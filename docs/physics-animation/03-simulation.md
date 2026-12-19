# 3 · Simulation, impacts and numerical error

[Guide](README.md) · [Targeting](02-targeting.md) · [Mesh preparation](04-meshes.md) · [Case study](10-case-study.md) · [Real-time coordination](18-realtime.md)

A physically correct differential equation still leaves implementation choices. A clock, an update rule, a collision representation and a contact solver together define the motion the audience sees. This chapter separates those choices so a missed target is diagnosable.

## 3.1 Three clocks

Use **simulation ticks** for advancing physics, **presentation times** for sampling poses and **wall time** for computation. For these examples $h=1/120$ s. At 24 fps there are five physics intervals per frame. At 60 fps there are two. At 30,000/1,001 fps the ratio is not integral. Preserve rational rates and evaluate each requested time directly.

At frame number $f$, relative to start $f_0$, define $t=(f-f_0)/{\rm fps}$. Then $k=\lfloor t/h\rfloor$ and $\alpha=t/h-k$. Offline, read the samples bracketing the time. For smooth translation, linear interpolation is $(1-\alpha)\mathbf x_k+\alpha\mathbf x_{k+1}$. Return an exact final sample directly. For orientation use shortest-arc spherical interpolation between sufficiently close rotations. Keep impact breakpoints and pre/post velocities even if the displayed pose is continuous. High-order interpolation across a contact can pass below the floor. For runtime timing, see [Fiedler's fixed-step accumulator](https://gafferongames.com/post/fix_your_timestep/).

**The delay hidden by interpolation.** If elapsed wall time is $t=kh+\alpha h$ with $0\le\alpha<1$, the latest finished physics state is at $kh$. Blending the previous and latest states by $\alpha$ depicts time $(k-1+\alpha)h=t-h$. The delay is exactly one tick after startup under this timing convention. At 4 m/s and 120 Hz that alone creates 33.3 mm separation from an analytically sampled marker. A hand using presentation time and a grip using physics time can appear detached even with a perfect constraint. Predicting the next step reduces apparent delay but can display motion through an impact that has yet to be resolved. Offline sampling can wait for both neighbouring states and avoid that trade.

**What if simulation cannot keep up?** Sustained work exceeding the time represented by a step accumulates unprocessed time. Catching up requires spare capacity. Dropping elapsed physics time moves events relative to the presentation clock. Enlarging the step changes the equations being approximated. Slowing presentation preserves the physical sequence while changing the wall-clock experience. These choices have distinct consequences for a rendered shot, an interactive game and two machines exchanging events. [Fiedler on time accumulation and interpolation](https://gafferongames.com/post/fix_your_timestep/)

**Step size, substeps and iterations differ.** Splitting an interval into substeps advances time several times. Repeating constraint iterations revisits equations within one substep. A continuous force acts through the appropriate physical duration. An impulse occurs once. A larger number of iterations may improve a joint solve while doing nothing for a missed impact. See [Box2D's simulation overview](https://box2d.org/documentation/md_simulation.html) and [Catto's solver experiments](https://box2d.org/posts/2024/02/solver2d/). Box2D is a 2D reference for the techniques. Its defaults are specific to that system.

## 3.2 What can go wrong before the first contact

Write $a_k=F(x_k,v_k,t_k)/m$ in one dimension. Apply componentwise to point translation.

| Update | Rule | Scope |
|---|---|---|
| Constant acceleration held over one step | $v_{k+1}=v_k+h a_k$, $x_{k+1}=x_k+h v_k+h^2 a_k/2$ | Exact for a truly constant acceleration on that interval, including the held rail actuator in the [case study](10-case-study.md) |
| Explicit Euler | $x_{k+1}=x_k+h v_k$, $v_{k+1}=v_k+h a_k$ | Simple baseline, can add energy to oscillations |
| Velocity-first semi-implicit Euler | $v_{k+1}=v_k+h a_k$, $x_{k+1}=x_k+h v_{k+1}$ | Common first-order step, easy to combine with impulses |
| Backward Euler | $v_{k+1}=v_k+h a(x_{k+1},v_{k+1},t_{k+1})$, $x_{k+1}=x_k+h v_{k+1}$ | Coupled solve, useful for stiff systems, can damp oscillations |
| Classical RK4 | Four weighted derivative estimates of the full state | Smooth free flight and drag. Requires event handling at discontinuities |

Sources for the distinctions are [MuJoCo 3.3.6 on integrators](https://mujoco.readthedocs.io/en/3.3.6/computation/#numerical-integration), [Fiedler on integration](https://www.gafferongames.com/post/integration_basics/), [Driscoll and Braun, Runge–Kutta methods](https://fncbook.com/rk/) and [Baraff and Witkin on implicit integration of cloth](https://www.cs.cornell.edu/courses/cs667/2005sp/readings/baraff98.pdf). The table gives textbook methods. Backend names may denote restricted implicit solves, in particular implicit-in-velocity variants.

### The 40.875 mm miss

With constant acceleration, after $N=T/h$ integer steps both Euler methods give the same exact velocity in real arithmetic. Position differs. Velocity-first Euler sums $v_i=v_0+iha$ over $i=1,\ldots,N$,

$$
x_N=x_0+hNv_0+h^2 a\frac{N(N+1)}{2}
=x_{\rm exact}(T)+\tfrac12 aTh.
$$

Explicit Euler sums $i=0,\ldots,N-1$, changing the sign of the last term. For the same one-second launch at 120 Hz and $a_z=-9.81$, velocity-first integration yields $z=0.959125$ m. At 240 Hz the miss halves. No drag, randomness or collision is involved.

For a discrete velocity-first solve with exactly those assumptions, using $\mathbf v_0=\mathbf d/T-\mathbf g(T+h)/2$ cancels the endpoint bias at tick N. This increases vertical launch by $0.040875$ m/s at 120 Hz. It changes impact velocity and is specific to this update. Do not copy that correction into another solver. Solve against the production integrator or bake the selected trajectory. The [case study](10-case-study.md) separates numerical error from wind uncertainty.

### RK4 and a practical stability check

For $y=(\mathbf x,\mathbf v)$ and $\dot y=f(t,y)$, define

$$
\begin{aligned}
k_1&=f(t,y), & k_2&=f(t+h/2,y+h k_1/2),\\
k_3&=f(t+h/2,y+h k_2/2), & k_4&=f(t+h,y+h k_3),\\
y_{k+1}&=y_k+\tfrac h6(k_1+2k_2+2k_3+k_4).
\end{aligned}
$$

Here $t=t_k$, $y=y_k$. For sufficiently smooth problems the global error is fourth order over a fixed time interval. The [wind analysis](10-case-study.md) recomputes drag at every stage. A held input is constant by definition. A collision or release inside the interval requires splitting the interval and applying its discrete change. See [RK4 definition 6.4.2](https://fncbook.com/rk/).

For intuition about stiff springs, take $\ddot x=-\omega^2x$. The velocity-first step on $(x,v)$ has matrix

$$
A=\begin{bmatrix}1-h^2\omega^2&h\\-h\omega^2&1\end{bmatrix}.
$$

Its determinant is 1 and trace is $2-h^2\omega^2$. Solving the quadratic characteristic equation gives distinct eigenvalues on the unit circle for $0<h\omega<2$. Beyond 2 one eigenvalue has magnitude greater than 1. At 2 the repeated eigenvalue can produce growing errors. Explicit Euler gives eigenvalues $1\pm i h\omega$ of magnitude greater than 1 at any positive frequency and step. This derivation is for one **undamped**, unconstrained linear oscillator. It provides no universal stability limit for damped, sampled controllers or coupled contacts. Even a stable update can have unacceptable phase error. Halve the step and inspect both timing and amplitudes.

## 3.3 What happens within a rigid-body step

A velocity-based model illustrates why two engines with the same gravity and geometry can disagree. Changing the order can change which operations see the pre-impact state. Actual solver ordering, contact caching, sleeping and continuous collision handling differ. Compare [Jolt's architecture](https://github.com/jrouwe/JoltPhysics/blob/master/Docs/Architecture.md), [MuJoCo's computation pipeline](https://mujoco.readthedocs.io/en/3.3.6/computation/) and [Box2D's documented simulation stages](https://box2d.org/documentation/md_simulation.html).

1. **Start from a complete state.** Apply ordered tick events such as release or drive changes once. Sample moving supports and their velocities. Wake connected bodies whose constraints changed.
2. **Accumulate external loads.** Include gravity once, sample fields, compute point forces and torques, then bounded control. Accumulate momenta from these loads. For a velocity-based contact solve, predict free velocities using this step.
3. **Find candidate contacts.** Update bounds that cover the intended motion. Filter layers and excluded pairs. Refine pairs to contact points, normals and gaps. Include speculative contacts or a planned sweep for fast movers as appropriate.
4. **Construct constraint rows.** Include contact normals, friction, joints, limits and motor bounds. Match persistent contacts. Apply compatible cached impulses as an initial guess if supported.
5. **Solve the coupled velocity problem.** Iterate over connected bodies. Project one-sided impulses and enforce motor limits. If using continuous detection, split and repeat the appropriate stages at times of impact without double-applying forces.
6. **Advance poses.** Use corrected linear and angular velocities, update orientation and world inertia. If needed use a separate position correction with measured tolerances. Avoid adding arbitrary correction velocities into physical release speeds.
7. **Commit state and events.** Keep pose, velocities, contacts, impulses, timing and diagnostics. Clear transient loads and invalidate stale contacts as needed. Sleep only under a declared criterion. Replay with identical settings when comparing shots.

## 3.4 How to decide whether two shapes touch

**Broad phase** cheaply rules out far pairs. A bounding hierarchy or spatial grid avoids testing every triangle pair. Axis-aligned boxes can overlap while the bodies remain separate. In a crowded scene, many candidate pairs can survive. **Narrow phase** tests actual proxies. A contact manifold retains representative points with a common contact geometry so the solver can resist both sliding and tipping. [Dynamic trees](https://box2d.org/documentation/group__tree.html) and [Jolt architecture](https://github.com/jrouwe/JoltPhysics/blob/master/Docs/Architecture.md) give implementation examples.

In these analytic checks the geometric centre coincides with COM, margins are zero and free flight has only gravity. A sphere offset from COM has centre $\mathbf x+R\mathbf r_{\rm local}$, which may describe a rotating path. For two spheres of radii $r_A,r_B$, derive a signed gap $\phi=\|\mathbf x_B-\mathbf x_A\|-r_A-r_B$ from centre distance. The normal is the normalized centre displacement when distinct. If coincident, no unique normal exists. Prefer the previous valid normal or a defined fallback and flag the initial overlap. For a sphere over the plane $z=0$, $\phi=x_z-r$. A target on a floor at $z=0$ therefore corresponds to COM height $r$ on first contact.

**Continuous collision detection (CCD).** A centre moving 30 m/s travels 0.25 m in one 120 Hz step. It can pass a thin panel with no overlapping sampled poses. A swept shape query finds an intervening hit. A ray from COM ignores radius and spin. Rotating blades also require angular coverage. Shape casts, speculative contacts and time-of-impact splitting have different failure modes. See [Catto's Continuous Collision presentation](https://box2d.org/files/ErinCatto_ContinuousCollision_GDC2013.pdf) and [Box2D on continuous collision and bullet handling](https://box2d.org/documentation/md_simulation.html).

An analytic oracle for a falling sphere is the smallest valid approaching root of $z_0-r+v_{z0}t-gt^2/2=0$. Starting above the plane,

$$
t_{\rm hit}=\frac{v_{z0}+\sqrt{v_{z0}^2+2g(z_0-r)}}{g}.
$$

With very large downward speed rationalize this as $2(z_0-r)/(\sqrt{v_{z0}^2+2g(z_0-r)}-v_{z0})$. Require $0\le t_{\rm hit}\le h$ for the current interval. Starting overlapped is a separate repair case. Advance to the impact, solve it, then integrate the remainder. Cap repeated near-zero-time events and transition to persistent contact when appropriate.

## 3.5 Deriving the normal impulse

Use a normal $\mathbf n$ **from A to B**, contact offsets $\mathbf r_i$ from each COM, and world inverse inertia. For a static plane choose A as the plane and B as the falling object. At a contact,

$$
\mathbf u=(\mathbf v_B+\boldsymbol\omega_B\times\mathbf r_B)
-(\mathbf v_A+\boldsymbol\omega_A\times\mathbf r_A),\qquad u_n=\mathbf n\cdot\mathbf u.
$$

Closing means $u_n<0$. Apply $+j\mathbf n$ to B and its opposite to A. From [linear and angular impulse](01-mechanics.md), B gets $\Delta\mathbf v_B=j\mathbf n/m_B$ and $\Delta\boldsymbol\omega_B=j I_B^{-1}(\mathbf r_B\times\mathbf n)$. In **this section** subscripts A and B identify the two bodies, and both inertia tensors are world-space. Substitute both bodies' changes into the contact velocity and use the cyclic scalar triple product. The result is $\Delta u_n=K_n j$ with inverse effective mass

$$
K_n=m_A^{-1}+m_B^{-1}+
\sum_{i\in\{A,B\}}
(\mathbf r_i\times\mathbf n)^\mathsf T I_i^{-1}(\mathbf r_i\times\mathbf n).
$$

A static or prescribed body contributes zero inverse mass and inverse inertia while its prescribed point velocity still matters. For a single closing, frictionless impact, choose $u_n^+=-e u_n^-$, giving

$$
j=-\frac{(1+e)u_n^-}{K_n}.
$$

Skip an already separating isolated pair. If $K_n=0$ there is no movable degree of freedom. This derivation uses the same mechanics as [Stanford CME 306, section 10.2 on collisions](https://web.stanford.edu/class/cme306/Lecture/2008/All-Lectures.pdf#page=27), with our normal convention. It applies at a single instantaneous contact before other coupled impulses. For passive normal restitution choose $0\le e\le1$.

**Example.** A 2 kg sphere hits a fixed horizontal surface at −3 m/s normal speed with $e=0.5$. The contact offset is parallel to the normal, so $K_n=1/2$ kg⁻¹. The impulse is 9 N s, outgoing speed +1.5 m/s, and normal kinetic energy changes from 9 J to 2.25 J. A glancing impact on a box can spin it because the offset terms no longer vanish. Reapplying the simple bounce formula independently at every corner can inject energy. Low-speed restitution thresholds can suppress endless micro-bounces. [Box2D, material and restitution behaviour](https://box2d.org/documentation/md_simulation.html)

## 3.6 Resting contact, friction and joints

For an ideal unilateral contact, a positive gap carries zero compressive load. A zero gap can carry load but cannot pull. In a force-level description $\phi\ge0$, $\lambda_n\ge0$, $\phi\lambda_n=0$. This complementarity condition alone is insufficient to resolve impacts. A discrete velocity solve uses a related nonpenetration condition on the outgoing normal motion, with a bias or gap term as appropriate. Compliant solvers instead allow some deformation or overlap. [Tedrake, compliant and complementarity models](https://underactuated.mit.edu/multibody.html)

For one velocity row, let $V$ stack body velocities, $M$ be the block mass/inertia matrix, $J$ map velocities to relative speed, $b$ the desired speed, and $\lambda$ the **accumulated impulse**. Because $V'=V+M^{-1}J^\mathsf T\Delta\lambda$, solving $JV'=b$ and projecting gives

$$
K=JM^{-1}J^\mathsf T,\quad
\lambda_{\rm next}=\operatorname{clamp}\!\left(\lambda+\frac{b-JV}{K},l,u\right),\quad
V\leftarrow V+M^{-1}J^\mathsf T(\lambda_{\rm next}-\lambda).
$$

Store the new total. Skip or regularize degenerate rows deliberately. Use $[0,\infty)$ for a normal constraint, unrestricted sign for a bilateral equality, or $\pm F_{\max}h$ for a force-limited scalar linear motor impulse. For a new impact derive the rebound target from the **pre-solve** approach speed and keep it fixed during iterations. For a resting contact use a suitable non-bounce target. A positional bias might request $\beta\max(0,-\phi-\mathrm{slop})/h$ separation speed, a numerical correction that can add energy. Measure it. See [Catto, accumulation and warm starts](https://box2d.org/posts/2024/02/solver2d/) and [Understanding Constraints](https://box2d.org/files/ErinCatto_UnderstandingConstraints_GDC2014.pdf).

Coulomb friction in 3D bounds the tangential force norm by $\mu_s f_n$ during sticking. During sliding the ideal kinetic force opposes the tangential slip vector with magnitude $\mu_d f_n$. A common impulse approximation projects the two tangential impulses onto a disk of radius $\mu j_n$, opposing slip without driving through zero for a sticking solution. Independently clamping two components to $\pm\mu j_n$ instead gives a square whose corners permit $\sqrt2$ times the intended magnitude. Some solvers approximate a cone with a pyramid. See [MIT on friction](https://underactuated.mit.edu/multibody.html) and [MuJoCo's friction cone options](https://mujoco.readthedocs.io/en/3.3.6/computation/).

A joint supplies rows for the directions it restrains. For example a ball joint matches two anchor positions in three scalar directions while permitting rotations. A hinge also aligns axes and permits one rotation. A weld locks all six relative degrees. Motor limits and compliance determine how hard the solver can push. Redundant welds can make rows dependent. Large mass ratios, long chains, rapidly changing contacts and inadequate step resolution require targeted tests. See [prop attachment](05-forces-props.md) and [articulated figures](11-characters.md).

## 3.7 Diagnose one discrepancy at a time

| Symptom | First controlled test | Next measurement |
|---|---|---|
| Identical launch lands consistently low | Remove all loads except gravity, halve h | Does the miss follow $gTh/2$? |
| Position correct at ticks, wrong between them | Re-evaluate the baked track at half frames | Compare linear, rotation and pivot errors separately |
| Prop passes through a shelf | Replace with a static simple slab, sweep the actual shape | Earliest hit time, speed, thickness, filtering and CCD coverage |
| Resting body chatters | Set restitution to zero, simplify contact proxies | Penetration, normal impulse sum over time, sleep transitions |
| Constraint explodes | Eliminate overlap and competing transform writers | Anchor distance, row bounds, inertia, substeps and iteration response |
| Replay drifts on a second backend | Compare the first divergent tick from identical initial state | Unit changes, force timing, axis conversion, integrator, materials and solver caches |

For every test preserve inputs, backend build, precision, order and seeds. A fixed h makes repeatable testing easier. It cannot guarantee bitwise equality across implementations. [Jolt's own documentation](https://github.com/jrouwe/JoltPhysics) explicitly points to limits on deterministic simulation. For an approved cinematic, validate the imported sample track directly.

[Continue to mesh preparation](04-meshes.md)
