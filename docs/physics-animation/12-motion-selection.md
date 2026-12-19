# 12 · Which motion should the physics select?

[Master analysis](README.md) · [Targeting](02-targeting.md) · [Feasibility](09-design.md) · [Worked shot](10-case-study.md) · [Animator controls](19-controls.md) · [Graph editing](20-graphs.md)

A director asks for a machine to move a 2 kg object four metres in one second, starting and ending at rest. There is no collision on the way. What is the physically correct animation?

There are many. Physics specifies how applied forces and constraints cause changes of motion. It does not decide whether a motor should minimize peak load, avoid abrupt changes, conserve a particular resource or mimic a performance. Those preferences select different trajectories. Of the four profiles compared below, two meet the same motor limit and two exceed it. This chapter derives the differences and then connects them to research in animation.

## 12.1 How much is actually determined by A and B?

For the artist's decision, see [three takes of the same lift](60-directing-motion.md). The proposed editor treats the artist's protected performance as the starting point for each revision. Any cost used to rank the alternatives works only within the permissions for that edit.

[Chapter 48](48-muscle-planner.md) applies these choices to muscle commands. [Chapter 49](49-planned-reach.md) computes a complete time-dependent allocation and compares its predictions with a forward replay.

Use a horizontal, frictionless rail whose support carries gravity. Let $x(0)=0$, $x(T)=D>0$, with $v(0)=v(T)=0$. An actuator applies horizontal force $F(t)$, so $a(t)=F(t)/m$. Integrating acceleration once and twice produces two constraints,

$$
\int_0^T a(t)\,dt=0,\qquad
\int_0^T (T-t)a(t)\,dt=D.
$$

The first fixes the final speed. The second weights earlier accelerations more heavily because they have longer to alter position. Subtracting half the duration times the first relation from the second gives

$$
D=\int_0^T (T/2-t)a(t)\,dt.
$$

Only two moments of the acceleration history are fixed. For example, if $x_*(t)$ solves the problem, then so does

$$
x_\epsilon(t)=x_*(t)+\epsilon s^3(1-s)^3,\qquad s=t/T,
$$

as far as endpoint position, velocity and even acceleration are concerned. The perturbation and its first two derivatives vanish at both ends. It changes the path between them and can violate motor limits. There are infinitely many such choices. This is a direct consequence of [Newton's second law](https://openstax.org/books/university-physics-volume-1/pages/5-3-newtons-second-law) and integration. See [Tedrake on the double integrator](https://underactuated.mit.edu/dp.html) for the underlying control problem.

This mechanism differs fundamentally from a passive object with gravity and a fixed flight time. For that object three unknown launch components are determined by three position conditions. Its entire path is fixed. The motor introduces a function of time that can be selected. The word “physics” covers both situations, yet the inverse problems have very different numbers of solutions.

## 12.2 Minimum peak force gives an abrupt move

Let $P$ be the largest absolute acceleration. From the weighted moment above,

$$
D\le P\int_0^T|T/2-t|\,dt=\frac{PT^2}{4}.
$$

Equality requires acceleration with the sign of $T/2-t$ and magnitude P almost everywhere. Hence the smallest possible peak force is

$$
F_{\rm peak,min}=\frac{4mD}{T^2}.
$$

The corresponding solution accelerates uniformly over the first half and brakes uniformly over the second. Its peak velocity is $2D/T$. For the reference shot, the actuator needs 32 N and the speed reaches 8 m/s. A 36 N motor suffices. Under the idealization, force can change instantly at launch, reversal and stop.

The [bounded minimum-time result](02-targeting.md) is the same inequality read in the other direction. At fixed peak load the shortest duration is $2\sqrt{mD/F_{\max}}$. At fixed duration it gives the least peak load. It also supplies a useful impossibility proof. With only 30 N the greatest possible rest-to-rest displacement in this time is 3.75 m regardless of how carefully the force is distributed.

## 12.3 Minimum integrated squared force gives a cubic

Suppose the objective instead penalizes sustained high loads by minimizing $\int_0^T F(t)^2\,dt$. This has units N² s. It is a **choice of control cost**, separate from work in joules. With constant m, minimizing it is equivalent to minimizing $\int a^2\,dt$.

Set $w(t)=T/2-t$. Its squared integral is $T^3/12$. The candidate $a_*(t)=12Dw(t)/T^3$ satisfies both moment constraints. For any other admissible acceleration write $a=a_*+\eta$. The two constraints give $\int\eta\,dt=0$ and $\int w\eta\,dt=0$. Expanding the cost proves the optimum,

$$
\int a^2\,dt
=\int a_*^2\,dt+2\frac{12D}{T^3}\int w\eta\,dt+\int\eta^2\,dt
=\frac{12D^2}{T^3}+\int\eta^2\,dt.
$$

Integrating the candidate twice gives

$$
x_*(t)=D(3s^2-2s^3),\qquad
v_*(t)=\frac{6D}{T}s(1-s),\qquad
a_*(t)=\frac{6D}{T^2}(1-2s).
$$

It reaches a lower peak speed of 6 m/s, but initial acceleration is 24 m/s². It requires 48 N and violates the 36 N cap. The optimum for total squared force is worse than the two-phase move for peak demand. It has nonzero acceleration at the start and end of the motion interval, so appending a stationary hold creates force steps.

The calculation is a derivation for the specified boundary conditions. See [Modern Robotics on cubic and quintic time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/) and [MIT on trajectory objectives](https://underactuated.mit.edu/trajopt.html).

### Why simply clipping the cubic misses

Clipping the unconstrained $a_*$ to $\pm18$ m/s² preserves antisymmetry and thus zero terminal speed. It removes acceleration where the displacement weighting $|w|$ is largest. The final position is too short. Solving again with the bound built in leads to a different result.

Write $H=T/2$, $A=F_{\max}/m$. Consider $a_k(t)=\operatorname{clamp}(kw(t),-A,A)$ with $k>0$. This is antisymmetric and obeys the end-speed constraint. At each t it minimizes $(a-kw)^2$ among allowed accelerations. Integration gives $\int a^2-2kD+k^2\int w^2$ for any feasible a. The last two terms are fixed. Therefore, once k makes $a_k$ reach the required D, it minimizes the original squared cost **among bounded controls**.

In the saturated case put $\delta=A/k<H$. The central transition lasts $2\delta$. Integrate the displacement on either side of the midpoint by changing variable to $u=|w|$,

$$
D=2\left[\int_0^\delta ku^2\,du+\int_\delta^H Au\,du\right]
=A\left(H^2-\frac{\delta^2}{3}\right).
$$

For the clipped unconstrained solution $k=12D/T^3=48$ m/s³, $\delta=0.375$ s. Its displacement is only **3.65625 m**, a 343.75 mm shortfall despite zero arrival velocity. For the true bounded optimum,

$$
\delta=\sqrt{3(H^2-D/A)}=0.288675\ \mathrm s.
$$

It holds +36 N for 0.211325 s, transitions linearly to −36 N over 0.577350 s, then holds −36 N for 0.211325 s. Peak velocity is $A(H-\delta/2)=6.40192$ m/s. The peak force and endpoint now pass together.

The formula applies when $2AH^2/3<D\le AH^2$. Below that interval the unconstrained cubic is feasible. Above it the displacement bound rules out the request. At the upper endpoint $\delta=0$ denotes the limiting instantaneous reversal. This derivation assumes no bound on jerk, speed or motor power and no friction.

## 12.4 Minimum squared jerk gives a quintic under additional conditions

Jerk is the time derivative of acceleration. Require zero initial and final acceleration as well as the previous position and velocity conditions. Choose to minimize

$$
\mathcal J=\int_0^T \left(x^{(3)}(t)\right)^2\,dt.
$$

The [quintic in chapter 2](02-targeting.md) satisfies all six boundary conditions. To verify that it minimizes this cost, call the quintic p and write any other sufficiently smooth admissible path as $p+\eta$. The cross term contains $\int p^{(3)}\eta^{(3)}dt$. Integrate by parts three times. The boundary terms vanish because $\eta,\dot\eta,\ddot\eta$ vanish at each endpoint. The remaining integral is $-\int p^{(6)}\eta\,dt=0$, since a degree-five polynomial has zero sixth derivative. The cost increases by $\int(\eta^{(3)})^2dt$. This also proves uniqueness under the boundary conditions.

Thus $p=D(10s^3-15s^4+6s^5)$, and

$$
p^{(3)}=\frac{60D}{T^3}(1-6s+6s^2).
$$

The peak absolute jerk is $60D/T^3=240$ m/s³. Zero endpoint acceleration smooths the transition to a stationary hold, but jerk is largest right at the ends. Minimum *integrated squared jerk* does not imply a prescribed upper bound on instantaneous jerk.

[Flash and Hogan's study of voluntary arm movement](https://graphics.cs.cmu.edu/nsp/course/15-464/Fall05/papers/flashHogan.pdf) gives a scientific motivation for a task-space smoothness objective. Their subject is coordinated arm motion. Applying the quadratic jerk objective to machinery, a tool or a whole person's COM is a modelling decision. A ballistic flight has zero jerk under constant gravity, while its launch and collision involve abrupt changes. Penalizing jerk across such events can erase the very interaction the shot needs.

## 12.5 A rate limit can invalidate a previously feasible motion

A force-limited motor may also take time to build force. Assume $|a|\le A$, $|\dot a|\le J$ and zero endpoint acceleration. Take acceleration to be absolutely continuous, with the jerk bound holding almost everywhere so that jerk may change abruptly at isolated switching instants. J is an acceleration-rate bound here, distinct from the impulse vector elsewhere. For constant m the force slew limit is $mJ$. The [jerk-limited trajectory literature](https://www.roboticsproceedings.org/rss17/p015.html) treats more general endpoint states. Here a symmetric rest-to-rest case has a short derivation.

For any feasible a consider $\tilde a(t)=[a(t)-a(T-t)]/2$. It respects the same bounds and endpoints, and the weighted displacement is unchanged because $w(T-t)=-w(t)$. Its terminal speed remains zero. Consequently a maximum-distance solution can be taken antisymmetric, with $\tilde a(H)=0$.

In the first half the acceleration can be no higher than $\min(Jt,A,J(H-t))$. The first term limits how fast the actuator can rise from zero. The third ensures it can return to zero by the midpoint. Since w is nonnegative on this half, taking this envelope and reflecting it with reversed sign attains the greatest possible displacement. The first-half envelope is symmetric around $H/2$. Its area is peak speed and its first moment gives distance over both halves equal to H times that area. Therefore

$$
D_{\max}(T)=
\begin{cases}
JT^3/32, & H\le 2A/J,\\
AH(H-A/J), & H\ge 2A/J.
\end{cases}
$$

The first regime has a triangular acceleration pulse. In the second, acceleration stays at its ceiling for part of each half. Both formulas agree at the transition. With $A=18$ m/s² and an illustrative $J=72$ m/s³, $T=1$ s is precisely the boundary and the maximum displacement is **2.25 m**. The earlier conclusion of feasibility with 36 N changes once the force rate is specified.

For 4 m the second branch applies. Solving gives

$$
T_{\min}=A/J+\sqrt{(A/J)^2+4D/A}=1.22539\ \mathrm s.
$$

At this duration the acceleration envelope can meet the endpoints under both limits. Constraining the choice further to the zero-end-acceleration quintic needs at least $\max(\sqrt{10D/(\sqrt3 A)},(60D/J)^{1/3})=1.49380$ s. The family of allowed curves adds about 0.268 s to the required time.

## 12.6 Four different meanings of an efficient move

The following values use the same one-second rail problem. The integral column is computed by integrating the square of each acceleration profile and multiplying by $m^2$. For the bounded optimum it is $2m^2A^2(H-2\delta/3)$. For the quintic it is $(120/7)m^2 D^2/T^3$ by polynomial integration.

| Selection principle | Peak speed | Peak force | Integrated squared force (N² s) | Meets 36 N and travels 4 m? |
|---|---:|---:|---:|---|
| Minimum peak force | 8.000 m/s | 32.00 N | 1024.00 | Yes |
| Minimum integrated squared force, without a cap | 6.000 m/s | 48.00 N | 768.00 | No |
| Same objective with the cap included | 6.402 m/s | 36.00 N | 797.17 | Yes |
| Minimum integrated squared jerk with zero endpoint accelerations | 7.500 m/s | 46.19 N | 1097.14 | No |

All four ideal paths have zero **net mechanical work** on the frictionless mass because their endpoint speeds are zero. Their peak kinetic energies differ. Under the one-dimensional, monotonically accelerating then braking assumption, positive work up to peak speed is $mv_{\rm peak}^2/2$. It is 64 J for the minimum-peak-force path and 36 J for the unconstrained cubic. The braking system must remove that energy. A motor's electrical consumption would additionally depend on efficiency, power limits and regenerative behaviour. The squared-force cost alone cannot settle that question. [OpenStax, work and kinetic energy](https://openstax.org/books/university-physics-volume-1/pages/7-summary)

For animation the profiles also communicate different behaviour. The first makes direction changes in acceleration visible. The bounded optimum sustains a fixed load, then gradually reverses it. The quintic leaves a stationary hold with no acceleration step. A choice between them needs a statement about the **mechanism** and the **intended appearance**. Ranking every motion solely by smoothness systematically favours some mechanisms over others.

## 12.7 From one analytical example to animation research

The deeper choice is which parts of the motion the artist specifies, which parts physics supplies, and which variables the method is allowed to alter.

| Research approach | What is specified and what changes | Where it helps | What to examine critically |
|---|---|---|---|
| [Witkin and Kass, Spacetime Constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf) | Constraints at particular times and a performance criterion select a motion over the interval | A leap requiring preparation before a future event | The physical model and objective determine character and effort. A low cost is conditional on those choices. |
| [Popović and Witkin, physically based motion transformation](https://homes.cs.washington.edu/~zoran/sigg99/preprint.pdf) | Change physical requirements of a source performance using a simplified dynamic representation | Retain style while changing a jump or its environment | Projection between the detailed and reduced representations can affect fine contacts |
| [Popović et al., interactive rigid-body editing](https://graphics.stanford.edu/courses/cs448-01-spring/papers/popovic.pdf) | Adjust simulation parameters in response to desired changes in an outcome | Move the landing or bounce of a passive prop | A small edit can switch which face hits first. A local approximation may cease to describe the new action. |
| [Fang and Pollard, physically valid human motion](https://graphics.cs.cmu.edu/nsp/papers/acfSig03.pdf) | Express physical constraints through whole-body momentum and exploit articulated structure | Assess whether a proposed character motion can exchange the required momentum | Whole-body balance still needs to be reconciled with joint, actuator and contact limits |
| [Twigg and James, Many-Worlds Browsing](https://graphics.cs.cmu.edu/projects/mwb/) | Explore different passive simulation outcomes and select appealing ones | Complex collisions where acceptable outcomes are easier to recognize than to describe | Which outcomes can be found depends on what can vary and how densely it is explored |
| [Barbič, da Silva and Popović, reduced optimal control](https://viterbi-web.usc.edu/~jbarbic/reducedControl/BarbicDaSilvaPopovic2009.pdf) | Balance keyframe fit with the forces needed to modify deformable dynamics | A soft object must hit a pose while retaining secondary movement | A reduced shape basis can exclude some deformations. Unseen control forces need interpretation. |
| [Barbič, Sin and Grinspun, interactive editing of deformable simulations](https://www.cs.columbia.edu/cg/pdfs/1344873352-BarbicSinGrinspun-SIGGRAPH2012.pdf) | Change selected points at chosen frames and propagate an edit around an existing simulation | Retain the fine detail of a successful simulation when revising one feature | Large changes of contact or material state make a local approximation less trustworthy |
| [Zhong et al., gradients with contacts](https://proceedings.mlr.press/v211/zhong23a.html) | Differentiate motion through collision, accounting for aspects of contact timing and changing normals | Aim or identify parameters through known impacts | Gradient accuracy itself must be examined, especially when the contacting surfaces move |
| [PartwiseMPC, contact-guided motions](https://www.cs.ubc.ca/~van/papers/2024-partwiseMPC/2024-partwiseMPC.pdf) | Guide character interactions through contacts with predictive control | Coordinated action around scene geometry | Environment, contact choices, control horizon and body model shape which tasks remain achievable |

The rail example has a convex set of permitted acceleration histories, linear boundary conditions and explicit objectives. Contact-rich scenes lose much of this simplicity. A tool can go over a rail, hit the front face, strike the top, or catch a hook. A weighted average of two successful paths could go through the rail. It is often clearer to compare distinct contact sequences before optimizing a trajectory within one sequence.

### Why a tiny change can produce a large impact error

Let a scalar design variable p affect the signed gap $\phi(t,p)$ between surfaces on the trajectory approaching first contact. A crossing time $t_*(p)$ satisfies $\phi(t_*,p)=0$. If the same smooth feature pair stays active and $\partial_t\phi\ne0$, implicit differentiation gives

$$
\frac{dt_*}{dp}=-\frac{\partial_p\phi}{\partial_t\phi}.
$$

The denominator is the normal closing rate with sign. Locally a 1 mm gap change at 2 m/s approach speed shifts a simple crossing by about 0.5 ms. At 0.02 m/s it predicts 50 ms **if** the linear approximation remains valid over that interval. At tangency the denominator vanishes and an arbitrarily small change may create or remove an event. No finite sensitivity estimate from this formula is justified there. This derivation explains a limitation behind [hybrid trajectory optimization](https://underactuated.mit.edu/contact.html) and [work on differentiating contact simulations](https://proceedings.mlr.press/v211/zhong23a.html).

## 12.8 When a simulated animation still looks wrong

**Physical admissibility** asks whether allowed forces and contacts can cause the take. **Perceptual plausibility** asks what a viewer notices. **Artistic success** asks whether the action communicates the intended action, weight and timing. These questions call for different evidence.

In a [study of ballistic human motion by Reitsma and Pollard](https://graphics.cs.cmu.edu/nsp/papers/psarSig03.pdf), participants detected some perturbations more readily than others, including differences related to horizontal versus vertical velocity and acceleration versus deceleration. The stimuli were human jumps. The study provides no general error threshold for a flying wrench, a game camera or every viewer.

A useful review examines both the signal and its meaning. A hand pinned to a fast prop may show little positional drift while absorbing an implausible impulse. Conversely, the visible end of a flexible prop may lag the hand despite a valid grip. Check the local feature error, the force or torque required to suppress it, how long the error persists, and its projection in the intended camera. When a creative edit is wanted, the most informative quantity is often the extra force it implies.

For a known desired COM trajectory $\mathbf x_d(t)$ under a known set of forces, define

$$
\mathbf F_{\rm residual}=m\ddot{\mathbf x}_d-\sum\mathbf F_{\rm known}.
$$

This follows directly from momentum balance. A smooth nonzero residual indicates an omitted load or deliberate guidance. At an impact use the jump $\Delta\mathbf p-\sum\mathbf J_{\rm known}$ instead. For rotation use the analogous world angular-momentum balance. Unknown air loads, uncertain mass and noisy derivatives can also produce residuals. A residual quantifies what is missing from the chosen explanation. It cannot identify the cause uniquely.

**The design implication.** A point-to-point animation request should be evaluated against the available mechanism, the allowed edit, and the rule used to choose among successful outcomes. The equations can establish feasibility and expose hidden forces. A preference for a particular style must be supplied by the animator or learned from relevant examples.

[Return to the master analysis](README.md) · [Feasibility across different actions](09-design.md)
