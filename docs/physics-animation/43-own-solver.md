# 43 · What would we gain by building our own animation solver?

[Master design](README.md) · [Numerical step](27-solver.md) · [Build or adopt](33-solver-decision.md) · [Validation](36-solver-trials.md) · [Baked scope](40-baked-scope.md) · [Material laws](41-springs.md) · [Independence](42-continuity.md)

**My recommendation is to trial a small, independent solver for directed animation alongside the existing MuJoCo proposal.** Give it a fair opportunity to become the only dynamics engine shipped with the first baked product. The strongest case for building comes from knowing the rig, the allowed actions, the important contacts and often the end of the shot in advance. Independence can be a product requirement in its own right. Faster simulation remains a hypothesis.

The previous recommendation assumed we might need broad, unpredictable game interaction early. [Baking first](40-baked-scope.md) makes a narrower choice credible. Keep the future Godot and Unreal requirement separate. Building a good solver for an animator's constrained shot would establish something worthwhile even if a later live game needs more.

## 43.1 Three things we could own

The proposed mechanical step is derived in [chapter 46](46-coupled-step.md). Try [the two numerical examples](47-arm-step.md) before comparing solver speed. Check whether the prediction catches the slip and respects the remaining activation range.

| Scope | What the team actually builds | What independence it buys |
|---|---|---|
| The movement planner | Decide how a body reaches a goal over time, choose supports, distribute effort, explain failures and revise earlier motion | Own the creative decisions. An adopted engine can still determine the next physical state |
| **A specialized animation dynamics solver** | In addition, calculate articulated motion, internal forces, selected contacts, events and their timing on a defined range of rigs and props | A qualifying shot can be regenerated with no external physics engine installed |
| A general physics engine | Also support broad collision geometry, arbitrary dynamic worlds, interacting islands, streaming, general constraint combinations, platform deployment and tools for uses beyond the animation product | Broad control, with substantially more numerical behaviour to validate and maintain |

The second option deserves a direct test. It need not require writing every linear algebra routine, mesh importer or file exporter. Decide separately whether a numerical library, geometry library or host SDK is an acceptable dependency. Record its version and terms. A meaningful independence test is whether an animator can open, change, solve and export a supported shot with MuJoCo unavailable.

### What knowledge of the future buys

Let $s_i$ be the physical state, including actuator and material history, $u_i$ an admissible command, $c_i$ a proposed contact mode, and $h_i$ a time interval. An offline tool can choose an entire sequence subject to a discrete physical evolution

$$
s_{i+1}=\Phi(s_i,u_i,c_i,h_i).
$$

At a key time $t_j$ the hand may have to be at $B_j$ within $\epsilon_j$, so $\lVert H(s(t_j))-B_j\rVert\le\epsilon_j$. An approved contact also needs admissible forces, gap and relative velocity. Between keys, one proposed objective is a weighted sum of normalized pose error, effort and changes of command. Use duration weights for running costs. Explicit hard limits remain constraints. If several support sequences are permitted, compare feasible candidates. A proposed touch time specifies when contact is desired. It does not authorize a tensile ground force or a hidden hand support.

The animator can decide which keys are inviolable and whether to move the start time or accept a miss. A later key can cause **earlier** anticipation. A causal game controller only knows inputs available by that time. This is the distinction between planning an action across a timeline and responding to an evolving world. See [Witkin and Kass, Spacetime Constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf) and [MIT on trajectory optimization](https://underactuated.mit.edu/trajopt.html).

This advantage by itself justifies a custom planner. It does not yet justify replacing $\Phi$. The experiments below isolate where owning that physical step changes what we can do. All sizes, timings and limits are illustrative. None of the numbers comes from a benchmark.

## 43.2 A spring-loaded stage prop that must land on a mark

**Direction.** A 0.50 kg foam prop must leave a horizontal guide, drop 0.7848 m and land 1.60 m from the end of the guide exactly one second into the shot. The guide is fixed. A massless, initially compressed spring pushes the prop until the spring reaches its unloaded length at the lip. There is no friction, drag, spin or continued attachment. Gravity is 9.81 m/s². Use a known linear spring with $k=800$ N/m.

The animator keys the landing position and time. The solver can determine the required release speed, spring preload and latch time directly. From [horizontal projectile motion](https://openstax.org/books/university-physics-volume-1/pages/4-3-projectile-motion),

$$
t_{\rm flight}=\sqrt{\frac{2(0.7848)}{9.81}}=0.40\ {\rm s},\qquad
v_{\rm exit}=\frac{1.60}{0.40}=4.00\ {\rm m/s}.
$$

Let $x$ be remaining spring compression. With initial compression $x_0$ and zero velocity, [simple harmonic motion](https://openstax.org/books/university-physics-volume-1/pages/15-1-simple-harmonic-motion) gives $x=x_0\cos(\omega t)$ while the spring pushes, with $\omega=\sqrt{k/m}=40$ rad/s. The prop leaves on the first zero of $x$. Thus

$$
t_{\rm push}=\frac{\pi}{2\omega}=0.03927\ {\rm s},\quad
x_0=\frac{v_{\rm exit}}{\omega}=0.100\ {\rm m},\quad
F_{\rm peak}=kx_0=80\ {\rm N}.
$$

Release the latch at $1-0.40-0.03927=0.56073$ s. The prop exits at 0.600 s. The elastic energy $\tfrac12 kx_0^2=4$ J equals the exit kinetic energy. At 60 fps, the latch time lies at frame coordinate 33.644 from frame zero. Keeping that event in seconds lets the solver preserve the requested timing.

### The director moves the target to 2.40 m

The required exit speed becomes 6 m/s. Suppose the mechanism permits at most 0.15 m compression and 100 N peak force. Could choosing another linear spring make it work? For any spring satisfying the limits,

$$
E_{\max}=\tfrac12 F_{\max}x_{\max}=7.5\ {\rm J},
\qquad E_{\rm required}=\tfrac12(0.50)(6)^2=9\ {\rm J}.
$$

The new direction is infeasible for this unassisted mechanism. In fact, the largest attainable range under the two limits with freely selectable stiffness and the same drop is $0.40\sqrt{2(7.5)/0.50}=2.191$ m. The original fixed spring is more restrictive. Its 100 N limit allows only $100/800=0.125$ m compression, yielding 5 m/s and 2.00 m range. Changing only the start time cannot help.

An artist could move the lip closer, choose a lighter prop, authorize a stronger mechanism, supply another energy source or accept the shortfall. A nonlinear or actively driven launcher requires a different energy integral.

**What to build.** This case supports an exact phase solver and a feasibility explanation. Avoid a search over launch forces when the answer follows directly. Either an in-house or adopted engine can forward-check the result. A moving character holding the launcher receives recoil. The fixed support and exact scalar solution then stop being a sufficient model.

## 43.3 Catching a bar with two hands

**Direction.** A horizontal uniform 3 kg bar, length 1.20 m, descends vertically at 2 m/s without rotation. Two palms touch underneath it, 0.30 m left and 0.45 m right of the centre. The animator wants the bar to stop level. For this first impact test the palms are stationary external supports with unlimited effective mass. Assume no friction, no bounce, no other impulsive forces and negligible gravity impulse during the instantaneous collision. Upward and counterclockwise are positive.

If both contacts are simultaneous and maintained, the only vertical speed and angular speed giving zero normal speed at both points are zero. Write $J_L,J_R$ for the upward impulses. Linear and angular impulse–momentum require

$$
J_L+J_R=3(2)=6\ {\rm N\,s},\qquad -0.30J_L+0.45J_R=0.
$$

The left hand receives a downward impulse of 3.6 N s and the right 2.4 N s. A naive equal split would supply the required total vertical impulse but also a net angular impulse of $0.45$ N m s. With $I=mL^2/12=0.36$ kg m² it would predict 1.25 rad/s of unwanted rotation. That result violates the intended simultaneous contact conditions. [Rod inertia](https://openstax.org/books/university-physics-volume-1/pages/10-5-calculating-moments-of-inertia) · [Multibody impact equations](https://underactuated.mit.edu/multibody.html).

### Move the left hand only 3 mm lower

The right palm contacts first. For its moment arm $r_R=0.45$ m, the centre speed after the first impulse is $v^+=-2+J_R/m$, and $\omega^+=r_RJ_R/I$. Requiring the right contact's immediate normal speed $v^++r_R\omega^+$ to be zero gives

$$
J_R=\frac{2}{1/m+r_R^2/I}=2.23256\ {\rm N\,s},\qquad
v^+=-1.25581\ {\rm m/s},\qquad \omega^+=2.79070\ {\rm rad/s}.
$$

The bar near the left palm is now descending at $v^+-0.30\omega^+=-2.09302$ m/s. A local constant-velocity estimate places the next contact about $0.003/2.09302=1.43$ ms later. This estimates the timescale only. Gravity, rotation, continued contact and any palm compliance determine the actual next event. A 240 Hz interval spans 4.17 ms. A solver examining only the final overlap could miss which hand took the first impulse.

A robust solver must distinguish simultaneous from sequential contact, evaluate whether each contact remains compressive, and update the remaining part of the interval. With real moving arms the contact response also includes the effective masses of both arms and their shared torso. The stationary-palms result is an independent test, not a wrist injury prediction. Peak force cannot be inferred from an instantaneous impulse without specifying the stopping dynamics.

**What to build.** Let the artist key a contact window and a preferred receiving pose. Own the event timing, branch selection and diagnostics. A custom dynamics solver must also pass the two-contact test, the offset test and swapped left/right cases with the same physical answers independent of arbitrary contact enumeration in these fixtures. [Chapter 38](38-consistency.md) explains the coupled response and how to check it. This is a much stronger test of an independent solver than a freely swinging elbow.

## 43.4 A quadruped on uneven terrain that must choose which leg to unload

**Direction.** The figure holds a load while a pad rises under its front-left foot. The animator wants a warning at 250 N on that foot and wants to know which other foot loses support first. This is a standing test before voluntary stepping.

Approximate the torso as a rigid plate with small pitch and roll, four equal vertical spring legs and immobile horizontal moment arms. The feet are at $(\pm0.40,\pm0.20)$ m, positive forward and left. A downward load of 600 N acts at $(0.08,0.05)$ m. Each leg stiffness is 20,000 N/m. Each foot can push on the ground and cannot pull it upward. Raise only the front-left pad by $h$ metres slowly enough to disregard inertia. The warning is informational and does not change the material.

Let the vertical reactions in newtons be $a,b,c,d$ in front-left, front-right, rear-left, rear-right order. From [static equilibrium](https://openstax.org/books/university-physics-volume-1/pages/12-1-conditions-for-static-equilibrium),

$$
a+b+c+d=600,\quad
0.40(a+b-c-d)=600(0.08),\quad
0.20(a+c-b-d)=600(0.05).
$$

Thus $a+b=360$ and $a+c=375$. Four loads and three independent balances leave one unknown. The centre of pressure alone cannot tell us which leg is overloaded.

With equal unloaded lengths and flat initial pad heights, the vertical offsets of the four attachment points on a plane have equal sums along opposite diagonals. Common translation and first-order pitch and roll cancel from the difference. The extra pad height adds $h$ to the front-left compression. While all four legs carry load, [Hooke's law](https://openstax.org/books/university-physics-volume-1/pages/15-1-simple-harmonic-motion) gives the fourth equation,

$$
a-b-c+d=kh.
$$

Substituting $b=360-a$, $c=375-a$ and $d=a-135$ yields $4a-870=kh$. Hence $a=217.5+5000h$ N with $h$ measured in metres.

| Pad rise | Front left | Front right | Rear left | Rear right | What changed |
|---:|---:|---:|---:|---:|---|
| 0 mm | 217.5 N | 142.5 N | 157.5 N | 82.5 N | Four supports |
| 6.5 mm | 250 N | 110 N | 125 N | 115 N | Left foreleg reaches warning |
| 8 mm | 257.5 N | 102.5 N | 117.5 N | 122.5 N | Same external total and moments, changed internal loads |
| 28.5 mm | 360 N | 0 N | 15 N | 225 N | Right forefoot is about to lift |
| 32 mm | 360 N | 0 N | 15 N | 225 N | Three supports and a gap at front right |

**Why the last row changes rule.** Extending the four-contact solution to 32 mm would predict $(377.5,-17.5,-2.5,242.5)$ N. Two negative values are impossible for unanchored feet. Simply clipping them to zero leaves 620 N and the wrong moments. At the first transition remove the unloaded front-right support, set $b=0$ and solve the three balance equations again. The rear-left foot still supports 15 N. The front-right clearance is

$$
g_{\rm FR}=h-\frac{a+d-c}{k}
=0.032-\frac{360+225-15}{20{,}000}
=0.0035\ {\rm m}.
$$

This is a small example of solving for the active contacts. The supported legs must have nonnegative load, and a free foot must have nonnegative clearance. A positive gap excludes contact reaction. The quantities above are for the idealized point where the compliant leg meets the pad. Elastic compression takes place in the leg, separate from geometrical penetration of the pad. See [MIT's contact formulation](https://underactuated.mit.edu/multibody.html).

### Which foot should the character actually lift?

The right forefoot is the first to unload **if the character does nothing**. That is useful information for selecting a swing limb. It does not dictate the gait. On the original level ground, consider deliberately lifting the right forefoot. Static balance of the three remaining supports requires the same $(360,0,15,225)$ N. If 250 N is a hard front-left limit, this candidate fails. Try lifting the **rear-right** foot instead. With $d=0$, balance gives $(135,225,240,0)$ N. All remaining loads are positive and the front-left load is below the limit.

This alternative presumes the character can actively change leg rest lengths or posture and achieve the necessary forces and clearances. A passive, unchanged four-spring posture cannot simply command those three forces. If 250 N applies to all legs, the second support set passes that isolated capacity check with only 10 N reserve on the rear-left. The planner must still validate unloading, joint limits, foot travel, dynamic stability and the transition to the next placement. [Chapter 17](17-locomotion.md) treats those additional requirements.

**What to build.** A low-cost support test can reject an impossible step before a full rollout. Exposing its reason is a strong product benefit. A full dynamics solver still has to reproduce redistribution when friction, body acceleration and moving supports enter. Matching the final torso pose will not validate a load-dependent warning.

## 43.5 A chain of small bones on a sleeve or tail

**Direction.** The animator edits a wrist key, changes the wind and expects the sleeve to settle differently. The sleeve has a fixed attachment and a short chain of secondary bones. Only the approved bone tracks leave the editor. This is a good place to examine the optimization argument directly.

Consider one transverse displacement per secondary node near its rest configuration. For an isolated linear example with a fixed attachment, constant masses, stiffnesses, damping and step duration $\Delta t$, write

$$
M\ddot x+C\dot x+Kx=f(t).
$$

Here $x$ is a vector of displacements, $M$ is a constant mass matrix, $C$ damping, and $K$ stiffness. Known motion of the attachment can be incorporated into the load after eliminating prescribed coordinates. Applying backward Euler to velocity $v$ and displacement gives

$$
(M+\Delta t C+\Delta t^2 K)v_{i+1}
=Mv_i+\Delta t(f_{i+1}-Kx_i),\qquad
x_{i+1}=x_i+\Delta t\,v_{i+1}.
$$

This extends the [single-spring derivation](27-solver.md). For positive nodal masses and symmetric nonnegative damping and stiffness matrices, the left matrix is positive definite. With only nearest-neighbour scalar connections it is tridiagonal. Factor it once for that configuration and reuse the factor each time the right side changes. With $N$ nodes, tridiagonal elimination has a bounded amount of arithmetic per row, giving linear work and storage for the solve. Multiple candidate wind curves can reuse the same factor when wind is a prescribed load.

This is an actual reason to specialize. It depends on the representation. Large-angle articulated dynamics have a configuration-dependent mass matrix. Velocity-dependent aerodynamic drag, contact, breakage, changing step size, animated stiffness or a two-way coupling to the torso can change the matrix or introduce nonlinear equations. A different technique such as [Liu et al.'s local and global spring method](https://tiantianliu.cn/papers/liu13fast/liu13fast.html) can reuse a factor for a particular nonlinear Hookean spring formulation. That result does not automatically carry over to routed, plastic muscles with changing contact.

A chain can animate a narrow trim, tassel or tail. A full garment also needs transverse connections, shear and bending behaviour, surface collision and usually self-contact. Reducing skin weights reduces visual influence. It does not specify the mass or bending stiffness of the physical chain. If the sleeve can pull the character off balance, apply its reactions to the body. If the production approves one-way visual follow-through, record that approximation explicitly.

**What to build.** Trial a specialized chain solve and cache against repeated edits. Measure setup cost and the first edit after a topology change. Compare the same shot and error tolerance with a tuned reference. A fast cached chain does not predict the cost of a whole-body solver.

## 43.6 What other teams chose to own

| Primary evidence | Specific choice | Lesson for ActionFigure |
|---|---|---|
| Disney, [hair simulation on *Tangled*](https://media.disneyanimation.com/uploads/production/publication_asset/56/asset/rapzHairSim.pdf) and [directing hair motion](https://media.disneyanimation.com/uploads/production/publication_asset/8/asset/artDirectHair11.pdf) | The team used a proprietary mass–spring curve system, spring contacts, direction-dependent sliding and selective freezing. Artists could combine posed motion with simulation | Own the behaviour of a difficult class of shots. A shot-specific artistic override should be visible to the animator and excluded from a strict physical claim |
| Naughty Dog, [Jaroslav Sinecky on rope simulation](https://www.gdcvault.com/play/1027351) | Grappling and winching required ropes that wrapped around obstacles. Later interactions included throwing a long rope and grabbing different points | A particular constraint or contact problem may warrant its own solver. A rope wrapping around a corner needs a representation of that corner even when its ends are ordinary bones |
| [Jolt Physics design considerations](https://github.com/jrouwe/JoltPhysics) | This broader rigid-body library explicitly addresses concurrent collision queries and background addition and removal of bodies | Building a general engine is easier to justify when the required change concerns the architecture of the entire simulation. Our equivalent claim would need evidence that the whole numerical pipeline prevents the required authoring workflow |
| SideFX, [Houdini RBD Bullet Solver](https://www.sidefx.com/docs/houdini/nodes/sop/rbdbulletsolver.html) | An artist-facing node runs Bullet with dedicated constraint geometry, simplified collision proxies, inspection and break-threshold tools | A product can own substantial simulation preparation, review and controls while adopting dynamics. Compare revision time and trust in diagnostics alongside solver speed |

These sources describe specific engineering or production choices. They do not establish which path would be faster, cheaper or more accurate in our project. In particular the hair and rope examples do not demonstrate replacement of the studios' entire rigid-body systems.

## 43.7 A genuinely independent first solver

If we choose the middle scope, the first experiment should be able to regenerate a meaningful shot with no MuJoCo calculation in its execution path. This is a proposal for review. The original [adopted-engine route](33-solver-decision.md) remains the comparison.

### First useful boundary

- **Representation.** Import a known skeleton with explicit physical bindings. Work with a planar hinged chain first, then three-dimensional articulated trees, a moving root and separate rigid props. Keep skinning on the destination rig. Begin with simple shape pairs and known contacts. An arbitrary imported mesh can still be the visual asset.
- **Task planning.** Convert keys into time windows, permitted contacts, support changes, effort bounds and a small set of candidate actions. Apply exact phase calculations where available. Offer the artist a list of violated limits and permitted changes.
- **Dynamics.** Derive the mass, gravity, velocity-dependent and actuator terms. Check required efforts by inverse dynamics. Use forward dynamics under bounded effort for the actual motion. [Recursive Newton–Euler and articulated-body algorithms](https://gepettoweb.laas.fr/doc/stack-of-tasks/pinocchio/master/doxygen-html/md_doc_a-features_g-dynamic.html) are established mathematical starting points. An unconstrained tree calculation still needs contact and loop constraints.
- **Contact and stiffness.** Start with a frictionless plane, a known grip and the bar. Resolve simultaneous normal impulses together. Add sticking, sliding and bounded friction before qualifying walking. Couple spring response and constraints where stiffness demands it. Use the derivation in [chapter 27](27-solver.md). Label unsupported collisions and stop the affected qualification case rather than letting objects pass through silently.
- **History and changes.** Keep the [hardening and rupture law](41-springs.md), consistent activation state, accepted events and physical-time checkpoints. Restore from before a changed input. If the planner used a future landing to choose an earlier push, invalidate that earlier plan too.
- **Delivery.** Reconstruct world markers from the complete skeletal bake. Compare them to the accepted physical shot before and after import. Use the same standalone and Blender interfaces regardless of the solver. A compatible Godot or Unreal clip requires no live dynamics dependency.

### What can we actually optimize?

| Proposed advantage | Test that would confirm it | What could erase it |
|---|---|---|
| Direct spring and flight solutions | Solve the new landing mark and certify an unreachable one in less end-to-end time | Recoil, friction and moving obstacles invalidate the exact phases |
| Support checks before full simulation | Reject impossible foot choices without rejecting a valid dynamic recovery that was allowed | Applying a static criterion as a hard rule to a jump or running gait |
| Reuse fixed chain calculations | Compare a sequence of wind-only edits with full recomputation, including cache setup and invalidation | Stiffness or topology edits require different calculations |
| Re-evaluate only an affected branch | Measure a sleeve-only edit where the sleeve cannot push back on the body | A shared prop or active grip couples both arms and legs |
| Own the exact material response | Correct recoil, failure time, maximum stretch and returned tension under refinement | An explicit material correction may become unstable or unnecessarily slow under a stiff contact |
| Remove the engine dependency | A clean machine can open the project, revise the shot, solve and export using the qualified independent build | Hidden runtime use of an external model importer, collision library or reference service must be identified |

Avoid comparing an optimized custom case to an unconfigured reference. MuJoCo already uses [tree-aware sparse inertia and factorization](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) and supports [independent simulations sharing a model](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html). Give the reference path the same prior knowledge, collision geometry, allowed caching and quality targets. Evaluate a lightweight independent design against the best credible alternative.

### A test of the performance argument

Let one revision take time $T=T_o+T_d$, with $T_d$ spent advancing dynamics and $T_o$ on everything else, including motion search outside the step, import, baking and presentation. If only dynamics becomes $s$ times faster and $f=T_d/T$, the end-to-end speedup follows by dividing the old time by the new,

$$
\frac{T}{T_o+T_d/s}=\frac{1}{1-f+f/s}.
$$

If dynamics accounts for 20% of a revision, a fourfold faster dynamics routine produces about $1.18$ times the throughput. If it accounts for 80%, the same change produces $2.5$ times the throughput. Those percentages are hypothetical. An optimization that also reduces how many candidate movements must be simulated changes the workload itself. Measure that separately. Neither estimate establishes that an independent implementation will beat an existing library.

### An experiment that distinguishes the benefit of the planner from the benefit of the solver

Use the same user edits in each comparison. Keep the physical laws, inputs, quality criteria and declared exceptions explicit.

| Comparison | What changes | Decision it supports |
|---|---|---|
| A. Shared reference with a general search | Adopted dynamics with a straightforward movement planner | Baseline for correctness, edit time and failure diagnosis |
| B. Same reference, specialized planning | Add the launch solution, support filtering and valid history reuse while retaining the same physical advance | A gain over A belongs to the planner or workload reduction. It does not require a new dynamics engine |
| C. Same specialized planning, independent dynamics | Replace only the physical advance on common supported shots. Remove the reference engine from the executable path | A gain or loss versus B isolates the effect of owning the dynamics more closely. A successful independent build also demonstrates autonomy |

Use analytical answers as primary checks when available. The reference solver is a comparator and can itself be wrong for a particular model. Separately measure cold project load, repeated edits, time to approved bake, worst contact timing error, unsupported scenes, peak memory and the work needed to maintain each path. Include interrupted motion, off-grid events, reversed body ordering, checkpoints, different time steps and held-out rigs. Require a fair representation of a given law before comparing speed. A wrong 100 N strap force cannot beat a correct 50 N result by arriving sooner.

## 43.8 Decision at the next review

Before increasing solver scope, use [chapter 44](44-representation.md) to test what the representation can express and [chapter 45](45-changing-objects.md) to decide which effects a compatible bone-only delivery can preserve.

1. **Prove a fully independent physical step.** Use the loaded three-joint arm with the known gravity moments, the sudden spring load and the phased launcher. Require both feasible motion and a correct refusal of impossible effort. A set of exact formulas alone is insufficient. Include a forward simulation of an edited, previously unseen trajectory.
2. **Challenge the difficult part quickly.** Test simultaneous and staggered two-hand contact, then replace the fixed hands with finite-mass arms. Check where the reaction goes. Run the four-pad support test before attempting a full walking demonstration.
3. **Test an actual editing session.** Revise a load, wind key and contact time. Regenerate the bake independently, inspect it in Blender and verify compatible game playback. Compare A, B and C at matched quality.
4. **Choose against declared priorities.** If freedom from an external physics runtime is mandatory, only C can meet that requirement among these three configurations. It must still meet minimum correctness and usability. If independence is a preference, decide whether the measured benefit or distinctive capability justifies the ownership cost. If B provides the desired result and C adds little, keep B. If C wins for a specific difficult class, retain that specialized solve and reassess broader replacement after more cases.

The first milestone should answer a concrete question. Can an animator change the relative timing of two hands, see a different load distribution and get a reliable explanation and bake without an external physics engine? That exercise tests motion, independent forward physics, contact, history, event timing and delivery in one shot. It is a more informative milestone than a large scene of freely bouncing bodies.
