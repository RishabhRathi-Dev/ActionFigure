# 51 · How many muscles, where to attach them and how to route them

[Master guide](README.md) · [Custom actuators](50-custom-muscles.md) · [Timing and control](48-muscle-planner.md) · [Counted tail layouts](52-tail-layouts.md) · [Animator controls](53-placement-controls.md)

**Yes, we can search for a small set of muscles whose placement and routing let a skeleton perform a specified set of movements.** The answer is conditional on the permitted anatomy, forces, tasks, timing and tolerances. From a bare hierarchy and a few poses alone we cannot recover a unique anatomy or certify an unrestricted minimum.

This is the inverse of a rigging question. In [chapter 50](50-custom-muscles.md) the artist supplies a layout and asks what it can do. Here the artist supplies movements and asks what layout would make them possible. A single layout must serve every required action. Its command history may be different for each performance.

## 51.1 Decide what counts as one muscle

Count an independent, pull-only force generator with its own command and specified capacity as one actuator for the examples here. Keep a separate count of physical paths, guides, control signals and output bones.

| Design | Independent drives | Physical consequence |
|---|---:|---|
| One unbranched cable crossing five hinges | 1 | One tension contributes to five moments in linked proportions |
| One motor driving two tendons through a differential | 1 | Tendon lengths and forces obey the differential, including any branch compliance |
| Two separately driven parallel muscles | 2 | Can share load or survive some failures. They may add no new direction of pull |
| Ten paths permanently driven by one signal | 1 command | Ten paths remain to model, fit, collide and maintain. Their force histories need not be equal |
| One reversible torque motor | 1 | Can supply either sign within its limits. A tensile cable cannot do this by itself |
| Passive torsion spring | 0 active drives | Can supply return torque only as specified by its state and law |

Changing the counting convention changes the objective. With unlimited strength, arbitrarily many pulleys and an external motor doing the work, a small count can be misleading. Specify the admissible actuator families, packaging, capacity, rate, stroke, power, break rules and allowed assistance first. If the design uses branched tendons, solve junction balance and compatibility. Avoid assigning each branch an independent force solely to make a motion pass.

## 51.2 Turn a movement list into testable demands

**Skeleton inputs.** Identify actual physical bodies, free and locked coordinates, local frames and axes, admissible ranges, collision surfaces, mass centres, inertia, passive moments and allowable anchor regions. Distinguish simulated segments from rendering helpers. If only a bare skeleton is supplied, use explicit proxy envelopes and record their uncertainty. A bone line alone cannot establish an attachment surface or guarantee clearance inside a future mesh.

**Movement inputs.** For each action specify the initial state, trajectory or tasks, clock, load, supports, contacts, environment, final state and tolerated errors. Include the motion into and out of a pose. A list of poses supplies static tests. An ordered sequence also constrains the state at the start of the next action. Independent clips can start in different feasible equilibrium states only if that is authorized.

| Artist supplies | What is fixed | What remains a design variable |
|---|---|---|
| Full joint animation with load and duration | Nominal poses, speeds and accelerations after consistent interpolation | Muscle layout, loads at unknown supports, individual commands |
| Marker trajectory | Position or orientation of selected features | Unspecified joints, body posture, possible contact strategy and muscles |
| Actions such as coil, turn and grab | Required outcomes and permitted environments once specified | Paths, timing, phase order and actuation |
| Movement plus failure case | The action and the required loss of a drive or attachment | Remaining routes, reallocation, permitted recovery, timing and compensation |

For a prescribed motion $k$, configuration $q$, velocity $v$ and a set of specified reaction forces $\lambda$, the required generalized muscle effort is

$$
d_k(t)=M(q)\dot v+b(q,v)-Q_{\rm passive}-Q_{\rm ext}
-Q_{\rm other}-J_c^\mathsf T\lambda .
$$

Here $b$ includes gravity and the motion-dependent bias. The remaining demand must equal $R(q)T(t)$. For unknown contact reactions solve them with the tendons, including friction, unilateral support and grip capacity. At impact use an impulse balance. A finite muscle force cannot instantaneously create an arbitrary velocity jump. A floating creature must satisfy the root equations, including momentum supplied by the environment. See [MIT on multibody dynamics](https://underactuated.mit.edu/multibody.html) and [legged support](https://underactuated.mit.edu/humanoids.html).

If ideal bilateral constraints permit only velocities of the form $v=Z\nu$ for a fixed instantaneous configuration, projecting the effort equations by $Z^\mathsf T$ eliminates reactions whose virtual work vanishes. Count the independent controlled directions in that permitted space. Retain physical limits on reactions when checking a solution. Never grant a virtual root support just to make the layout smaller.

**First screen.** Check geometry, collision, contact timing and available external momentum before adding muscles. A free creature cannot push its own centre of mass through empty space by internal actuation alone. A shorter cable cannot make a rigid link longer.

## 51.3 Derive lower bounds on the count

Let $d$ now denote the number of independent torque directions to be covered at one pose. For clarity in this section, call the required torque vector $y$. Assume independent tensile efforts $T_i\ge0$ with fixed columns $R_i$ and no other varying effort.

### When does the familiar $d+1$ rule apply?

For arbitrary signed torque directions about zero at that pose, the nonnegative combinations of the columns must cover the entire $d$-dimensional space. This is called positive spanning. In the unlimited ideal case the necessary and sufficient conditions are

$$
\operatorname{rank}(R)=d,\qquad
Rz=0\quad\text{for some } z_i>0\text{ for every }i.
$$

**Necessity.** All directions require full row rank. If each $-R_i$ is producible, write $-R_i=Rx_i$ with $x_i\ge0$. Then $R(x_i+e_i)=0$, with $e_i$ the $i$th coordinate vector. Sum over $i$ to obtain a strictly positive null vector. A rank-$d$ matrix needs at least $d+1$ columns to have a nonzero null vector.

**Sufficiency.** Full rank gives a signed solution $RT_0=y$. Adding a large enough multiple of $z$ makes every component nonnegative without changing $y$. For example the $d$ positive coordinate axes and one column equal to minus their sum positively span the space. The required geometry and tension must actually be realizable. With one-axis-only tensile paths and no passive bias, arbitrary signs require an opposing pair on each axis, or $2d$.

See [Murray, Li and Sastry, chapter 6, tendon routing discussion](https://www.cse.lehigh.edu/~trink/Courses/RoboticsII/reading/murray-li-sastry-94-complete.pdf#page=317) and [Abdallah, Platt and Wampler, §1](https://academicweb.nd.edu/~cwample1/Preprints/AbdallahPlattWampler_IJRR_32-2_2013.pdf#page=1).

This proof concerns local force directions. It does not count the muscles required for every action of an arbitrary skeleton. A hinge pulled in one direction with a spring return may need just one drive. Shared routes can be sufficient for a restricted motion family. A state-dependent route changes its column as the pose changes. Do not stack torques from unrelated configurations and take their matrix rank as a universal lower bound. A singular-value decomposition can suggest coordination patterns but cannot enforce a realizable path, nonnegative pull, rate limits or collision clearance.

### Finite strength can raise the mathematical minimum

At a fixed configuration with independent bounds $\ell_i\le T_i\le h_i$, the achievable efforts form a sum of line segments,

$$
\mathcal W(q)=\left\{\sum_i R_i T_i:\ell_i\le T_i\le h_i\right\}.
$$

This convex set is a zonotope. In any direction $w$, its maximum projection and width are

$$
h_{\mathcal W}(w)=\sum_i\max\{\ell_i w^\mathsf TR_i,h_i w^\mathsf TR_i\},
\qquad
\operatorname{width}_{\mathcal W}(w)=\sum_i(h_i-\ell_i)\lvert w^\mathsf TR_i\rvert .
$$

A single requested projection above the maximum rules out the layout. If every corner of a convex load box is achievable at a fixed configuration, convex combinations cover its interior under these assumptions. Checking only corners of a **pose** box is generally insufficient since the columns change. [Bouchard et al., p. 3](https://www3.risc.jku.at/publications/download/risc_3469/cable-driven-robot-wrench.pdf#page=3) and [Gouttefarde, Daney and Merlet, bounded wrench feasibility](https://www-sop.inria.fr/members/Jean-Pierre.Merlet/Papers/trans_ieee2011.pdf#page=6) give the underlying geometry.

**Worked count independent of the detailed route library.** Consider two axes at one pose. Limit every path to 0–100 N and each signed moment arm to at most 20 mm in magnitude. Require all four combinations $(\pm1.6,\pm1.6)$ N m. A full-strength path can contribute a vector $(x,y)$ with each component bounded by 2 N m. Project onto $(1,1)$ and $(1,-1)$. The required widths are 6.4 and 6.4 N m. One path can supply at most

$$
|x+y|+|x-y|=2\max(|x|,|y|)\le4\ {\rm N\,m}
$$

of combined width. Three paths can supply at most 12, below the required 12.8. Four single-axis opposing paths with 20 mm leverage achieve every corner at 80 N on the loaded paths. **Four is the exact minimum for this static problem**, although the ideal direction-only count for two axes is three. These numbers are derived here. No catalogue of candidate anchor locations was needed for the lower bound.

## 51.4 Place a muscle by differentiating its route

Attach each endpoint or guide in a body-local frame. If a body has world rotation $A_j(q)$ and translation $b_j(q)$, a local anchor $a_j$ has world position $p_j=A_j a_j+b_j$. With route parameters $\theta$ including the body choices, locations, wrap sides and guide geometry, the signed moment arms follow from the routed length $L_i(q,\theta)$,

$$
R_i=-N(q)^\mathsf T\nabla_q L_i,\qquad \dot q=N(q)v,\qquad
v^\mathsf T R_iT_i=-T_i\dot L_i .
$$

The last equality assumes fixed design parameters and no independently moving anchor. The planner can optimize $\theta$ over permitted surfaces and evaluate its effect at every pose. For straight spans the length is the sum of segment lengths. [Chapter 50](50-custom-muscles.md) derives the corresponding guide reactions. For a smooth fixed branch the sensitivity of $R_i$ to a design coordinate comes from differentiating this expression with respect to that coordinate. A wrap-side change can invalidate that derivative.

A useful reverse check is that a work-consistent, conservative geometric path on a regular coordinate patch satisfies $\partial R_j/\partial q_k=\partial R_k/\partial q_j$ for ordinary independent angles. The entries are mixed derivatives of the same scalar length. Specifying unrelated favourite leverage curves for each joint can violate this identity. Even an integrable curve needs an actual route and space for it. See [Sherman et al. on muscle effectiveness](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/).

### A concrete origin and insertion calculation

Take a jaw hinge moving from $-30^\circ$ to $+30^\circ$. Require a positive 2 N m pull throughout that range. One candidate may generate at most 100 N and has 30 mm of usable geometric travel. The parent anchor is $A=(a,0)$ relative to the pivot. The child anchor is $B_{\rm local}=(0,-a)$ in the rotating child frame. Choose a common radius $a$ and no guide. At angle $q$ the difference of radial directions is $\delta=q-\pi/2$.

$$
L(q)=\sqrt{2a^2-2a^2\cos\delta},\qquad
r(q)=-\frac{dL}{dq}=-\frac{a^2\sin\delta}{L(q)}.
$$

On this interval $r=a\cos(|\delta|/2)>0$. The worst leverage is $a/2$. The longest and shortest lengths are $\sqrt3 a$ and $a$. Strength and stroke impose opposite requirements,

$$
100(a/2)\ge2,\qquad (\sqrt3-1)a\le0.030.
$$

The feasible common radius is therefore **40.000 to 40.981 mm**. At the lower end, place the origin 40 mm along the parent's local positive X axis and the insertion 40 mm along the child's local negative Y axis. The figure shows the exact geometry.

![Three jaw angles with the same two attachment locations and a changing line of pull.](figures/anchor-placement.svg)

| Candidate | Minimum leverage | Required peak tension | Geometric travel | Verdict before activation dynamics |
|---|---:|---:|---:|---|
| Direct, 35 mm anchor radius | 17.5 mm | 114.29 N | 25.62 mm | Insufficient force |
| Direct, 40 mm radius | 20 mm | 100 N | 29.28 mm | Fits with no worst-pose force margin |
| Direct, 45 mm radius | 22.5 mm | 88.89 N | 32.94 mm | Excess travel |
| Ideal concentric 25 mm drum | 25 mm | 80 N | 26.18 mm | Fits if the drum and guides can be installed |

The drum uses $L=L_0-rq$ with sufficient wrap and a fixed tangent direction on the parent. Its radius must lie between $2/100=0.020$ m and $0.030/(\pi/3)=0.028648$ m. The 25 mm choice has 20 N unused force and about 3.82 mm unused travel. This is one-direction quasi-static sizing. To open and close against signed loads, include a return spring, antagonist or another mechanism. For a compliant tendon the fibre travel must be calculated separately.

**An animator's keep-out region can decide the route.** Suppose a circular exclusion zone around the hinge requires the muscle centreline to stay at least 22 mm from the pivot, after including path thickness and clearance. The perpendicular foot lies on each equal-radius chord, so the minimum distance equals the minimum leverage. Direct routing now needs $a\ge44$ mm. The 40.981 mm stroke limit makes the entire direct family impossible. A permitted 25 mm drum may still pass. If the artist forbids guides too, report the conflicting restrictions. Changing the attachment angle or allowing unequal radii would be a new search family.

## 51.5 How to discover routes on a custom skeleton

**Build the allowed geometry.** Select physical links that can accept load. Describe anchor patches in local coordinates, prohibited volumes, attachment strength, path thickness, allowed bend radius, support for guides and whether a route may leave the visible surface. Preserve a safety envelope for moving bones, props and skin. For a bare skeleton use proxy capsules and disclose that clearance against the actual mesh remains unverified.

**Generate distinct route families.** Start with direct spans. Add candidates around alternative sides of each intervening joint, through allowed guide corridors, over wrap surfaces and around pulleys. Connect nonadjacent body segments when shared leverage is useful. Treat different sides around an obstacle as distinct families. Do not let an instantaneous shortest-path calculation switch sides through a solid bone. A shortest collision-free path can also have poor leverage. [Stavness, Sherman and Delp](https://www.cs.usask.ca/faculty/stavness/papers/stavness2012-a-general-approach-to-muscle-wrapping.pdf) discuss path geometry and wrapping over multiple structures.

**Evaluate the entire sweep.** For each route measure $L$, $\dot L$, $R$, direction reversals, moment capacity, span clearance, guide forces, material stretch and interference with other selected paths. At a massless ideal guide turning the cable direction through angle $\gamma$, the resultant load magnitude is $2T\sin(\gamma/2)$ by subtracting the two unit tangent vectors. A 100 N cable making a right-angle turn can load its guide by 141.42 N. The guide must transmit that reaction to its supporting body.

**Search in two coupled spaces.** The discrete decisions choose which routes exist, their sequence of guides and the wrap side. Continuous decisions place them precisely, tune physical parameters and determine commands. Optimize the same attachments across the entire library. The state and force histories depend on each clip. A movement can invalidate a route that was excellent in the neutral pose.

### What research supports this approach?

| Work | Useful design idea | Boundary |
|---|---|---|
| [Megaro et al., Designing Cable-Driven Actuation Networks for Kinematic Chains and Trees, §§5.1–5.2](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=5) | Seed multiple cables, encourage a small shared set across target poses, then refine guides and actuation | [Their limitations](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=9) include quasi-static hinged mechanisms and limited treatment of external contact loads |
| [Geijtenbeek et al., Flexible Muscle-Based Locomotion, routing comparison](https://www.cs.ubc.ca/~van/papers/2013-TOG-MuscleBasedBipeds/2013-TOG-MuscleBasedBipeds.pdf#page=9) | Optimize routing and movement control together on simulated creatures | Results depend on the chosen morphology and controller |
| [Chen et al., Underactuation Design for Tendon-driven Hands](https://arxiv.org/abs/1905.11293) | Match mechanically achievable postures and torque patterns to a task set | A small task family can exploit coupling that a general-purpose hand cannot |
| [Maloisel et al., Automated Routing of Muscle Fibers for Soft Robots](https://la.disneyresearch.com/wp-content/uploads/Automated-Routing-of-Muscle-Fibers-for-Soft-Robots.pdf#page=12) | Allow artists to constrain entry, exit and routing while optimizing deformation | Soft-body fibre models have different mechanics. The study does not establish a general count optimum |

## 51.6 Solve for a small common layout

For a finite library of $m$ candidate routes, assign an installation variable $y_i\in\{0,1\}$. With fixed poses and route geometry, independent bounded tensions and known non-muscle loads, a first static optimization is

$$
\begin{aligned}
\min\ &\sum_i y_i,\\
\text{subject to }&
\sum_i R_i(q_{ks})T_{i,ks}=d_{ks}
\qquad \text{for every action }k\text{ and sample }s,\\
&\ell_{i,ks}y_i\le T_{i,ks}\le h_{i,ks}y_i.
\end{aligned}
$$

Here $\ell$ and $h$ are permitted minimum and maximum tensions for the installed path. For a disabled path the effort is zero. Locks set $y_i=1$, bans set $y_i=0$, incompatible pairs impose $y_i+y_j\le1$ and mandatory mirror pairs have equal selection variables. When a cable has passive load even with its active element disabled, model that physically. Removing the cable and disabling its motor are different events.

The displayed problem is mixed-integer linear under the stated restrictions. It includes one shared installation vector and separate tensions for each load case. For a small library enumerate every subset or use exact branch-and-bound. For a very large library an optional screening objective is a group penalty such as $\sum_i w_i\sqrt{\sum_{ks}(T_{i,ks}/F_i)^2}$, grouping each route across movements. Prune, refit and check every required action. This is a heuristic. The penalty alone cannot certify minimum count. [Megaro et al.](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=5) provide a related, distinct sparsity approach.

### The full dynamic design problem

Let $\theta$ contain shared continuous layout parameters. For each clip let $X_k$ include the actual joint state, activation, fibre lengths, fatigue, damage and active contacts. The commands are $u_k$. An appropriate default is to prioritize hard feasibility, then count, then quality among layouts with the chosen count. An animator can instead set a count budget and maximize reserve. A possible formulation for the first policy is

$$
\operatorname{lexmin}_{y,\theta,\{X_k,u_k\}}
\left(\sum_i y_i,\quad
w_g N_{\rm guides}+w_\ell L_{\rm installed}
+\sum_k w_k\int\lVert u_k(t)\rVert^2\,dt\right)
$$

subject to the physical equations, initial and final conditions, movement tolerances, geometry, collision, activation, support, strength, stroke and loss scenarios. The second expression is one illustrative preference with scaled weights. Do not trade away a declared hard safety or movement condition for a cheaper layout.

Changing attachments makes $R$ and $L$ nonlinear functions of design and pose. Changing the path changes inertia, gravity, contacts and task demand. A general search can alternate between a layout and command solution, or co-optimize both using trajectory optimization. See [MIT on trajectory optimization](https://underactuated.mit.edu/trajopt.html), [De Groote et al. on muscle redundancy](https://rcnl.rice.edu/PDFs/abe2016.pdf) and [task-based design and control for tendon-driven chains](https://arxiv.org/abs/2405.14566). Chapters [48](48-muscle-planner.md) and [49](49-planned-reach.md) derive the timing and replay tests.

### What the result may legitimately claim

| Evidence | Result to show |
|---|---|
| All permitted smaller layouts excluded and one passing design supplied | Minimum for the stated model, search family and tested requirements |
| A proof gives at least four, a working solution uses six, smaller cases unresolved | Between four and six. Six is the smallest verified candidate so far |
| A penalty-based search returns five | Five verified after replay, with optimality unknown |
| No candidate survives the allowed library | Infeasible within that library if exhaustively established. A new guide, region or actuator law may change the result |
| A local nonlinear search fails | Unresolved. Report the first observed violation and search limitations |

After choosing a candidate, test intermediate poses, untrained movements, load changes, uncertain attachments, mirrored actions, failed actuators and state continuity. Successful training clips establish only the checked scope. [Hicks et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4321112/) discuss verification and validation of musculoskeletal simulation.

Run placement as an authoring operation for standalone and [Blender](28-blender-host.md). Preserve the approved physical layout across all clips. [Godot and Unreal](29-game-hosts.md) playing baked clips need only compatible skeletal motion. Live control additionally needs the approved routes and actuator states. [Chapter 52](52-tail-layouts.md) shows an exhaustive count with dynamics. [Chapter 53](53-placement-controls.md) describes how the artist controls and reviews the search.
