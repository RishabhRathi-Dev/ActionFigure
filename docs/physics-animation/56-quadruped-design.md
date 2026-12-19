# 56 · Quadruped muscle design — count, placement, strength and animator decisions

[Master design](README.md) · [Rig Designer](54-rig-designer.md) · [Three movement calculations](55-quadruped-movements.md) · [General placement problem](51-muscle-placement.md) · [Placement controls](53-placement-controls.md)

**For the specified trials, start with three independently controlled pulls per leg, twelve for the figure.** Two span both pivots. They straighten the middle joint together and oppose one another at the upper pivot. The third bends the middle joint. The analysis below explains why this works, what it costs, and why the answer changes to sixteen if the available stroke drops from 90 to 60 mm.

This is a minimum for a particular **sampled, reduced, symmetric design search** with specified performance, drive limits and routing choices. A quadruped capable of arbitrary three-dimensional manoeuvres has a different design problem. The computation establishes a reference candidate before detailed muscle geometry, physical packaging and forward stability tests.

![Foreleg schematic, signed leverage and the set of command moments available from three pulls.](figures/quadruped-routes.svg)

Each plotted point represents simultaneously required moments at the two joints of one leg. Points are thinned for display. The shaded hexagon is the attainable command region at full rating. Its boundaries are coupled limits. Independent sliders showing only the maximum of each axis can miss a failure near a sloping edge.

## 56.1 Define the design space and what counts

For this trial, a muscle is **one independently excited tensile actuator on one mechanical route**. A strand with several guides or a route crossing two joints counts once. Two independently commanded strands sharing the same visible sheath count twice. An artistic muscle group, a deform bone, a passive ligament and a controller grouping several excitations each have different meanings.

Use the following design rules for comparison. They are chosen engineering budgets for the example, not measured tissue limits.

| Choice | Value for this experiment |
|---|---|
| Leg architecture | Identical local design on all four legs, reflected in world space. No inter-leg cables, separately driven spine, lateral axes or actuated toes |
| Permitted path directions $(H,K)$ | $(1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,-1),(1,-1),(-1,1)$, at most one of each per leg |
| Effective radii | Choose $r_H$ and $r_K$ independently from 20, 30 or 40 mm. Each joint uses its selected radius on every route crossing it |
| Transmissions | Ideal constant leverage, no slip, massless, independently tensioned and lossless. No passive pretension requirement |
| Drive model | Common response time $\tau=0.040$ s, applied and command-equivalent force between 0 and the rating |
| Available rating | 2,250 N per installed actuator. Require rated force at least 1.20 times the peak command-equivalent requirement |
| Travel and speed | At most 90 mm total excursion over all actions and 1.10 m/s absolute path speed. Compare a second design with 60 mm |
| Directional capability | Require local moment authority in all directions around zero, and enough bounded capacity for every sample |
| Priority | Minimise count first. For equal count minimise the largest necessary common rating. Inspect travel, clearance and power separately |

The 1.20 factor gives a demand ceiling of $2250/1.20=1875$ N. It is a 20% markup on the required force, leaving 16.67% of the resulting rating unused when exactly tight. No such reserve is built into the speed or stroke criteria. This distinction matters for the small nominal margins below.

A common design means shared placement and capability. Each foot gets a separate command history. The same actuator handles all three movements at different times. Adding a walk set, run set and jump set would usually overcount.

## 56.2 Derive leverage from placement

Use $H$ for the upper hinge and $K$ for the middle hinge. Let $q=(q_1,q_2)$ be the local angles in [section 55.4](55-quadruped-movements.md). An ideal taut route of length $\ell_i(q)$ with tension $T_i\ge0$ does work $-T_i\,d\ell_i$. Therefore

$$
R_{ji}=-\frac{\partial\ell_i}{\partial q_j},\qquad
Q=RT,\qquad Q^T\dot q=-\sum_i T_i\dot\ell_i.
$$

A line shortening under a positive rotation contributes positive torque when it pulls. This is the tendon-excursion relation under the stated constraints. See [Sherman et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) for coordinate and moving-path qualifications.

For a straight segment taking force $T\hat d$ at point $p$, joint axis $\hat e$ through $o$, its axial leverage is $\hat e\cdot[(p-o)\times\hat d]$. A point 50 mm from the axis can still produce zero moment if the line points through the axis. To get 40 mm in a plane with a 50 mm attachment radius, the angle between the radius and the force must satisfy $|\sin\gamma|=0.8$, about $53.13^\circ$ or its supplement, at that pose. The distance to the joint centre by itself is insufficient.

For a constant-radius ideal transmission, an angle change $\Delta q$ takes up or pays out $r\Delta q$ of line, with sign chosen by the winding direction. For a direction column $s_i$ of the table above define $R_i=\operatorname{diag}(r_H,r_K)s_i$. The change in length is then

$$
\Delta\ell_i=-R_i^T(q-q^0),\qquad
\dot\ell_i=-R_i^T\dot q.
$$

This defines the geometry used in the calculation. An arbitrary pair of anatomical attachments does not maintain those radii through a stride. Refit and remeasure the actual path, including its wrap branch, before transferring this result to a real mesh. [Megaro et al.](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=5) investigate cable layout on articulated trees, and [Stavness et al.](https://www.cs.usask.ca/faculty/stavness/papers/stavness2012-a-general-approach-to-muscle-wrapping.pdf) discuss muscle wrapping.

## 56.3 Account for the time it takes to produce tension

For each ideal drive of rating $F_i$, let $a_i$ be activation and $u_i$ excitation. Define applied tension $T_i=F_i a_i$ and force-equivalent command $w_i=F_i u_i$. Choose

$$
0\le a_i,u_i\le1,\qquad \tau\dot a_i=u_i-a_i,\qquad
\tau\dot T_i=w_i-T_i.
$$

$w_i$ is a command expressed in newtons. It is **not** the instantaneous force a bone experiences. Strength, response speed and passive elasticity are distinct parameters. This linear model is a deliberate reduction. [OpenSim's activation dynamics](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090590/First-Order%20Activation%20Dynamics) and [Millard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) motivate more detailed alternatives.

Because $R$ is constant and $\tau$ is the same for every path,

$$
Q=RT\quad\Longrightarrow\quad b=Q+\tau\dot Q=Rw .
$$

The reverse implication is equally important. Define $e=RT-Q$. If $Rw=b$ then $\tau\dot e=-e$, so $e(t)=e(0)\exp(-t/\tau)$. Exact tracking follows from compatible initial tension and continuous-time command feasibility. Each tension stays within its rating when its initial value and command do. The argument is valid on either side of a command switch with continuous $Q$ and $T$.

For periodic gait choose an initial tension that repeats after one full cycle. For a jump starting from rest choose a tension supporting the initial pose. A take starting with every actuator relaxed while supporting the body would have an initial error. Give it a loading interval or change the starting state.

If geometry varies, $b=Rw+\tau\dot R T$. If time constants differ there is no common scalar factor. Compliant tendons, velocity-dependent force, activation-dependent damping, saturation and fatigue introduce additional state equations. Then solve recruitment along the trajectory, as in [chapter 48](48-muscle-planner.md) and [De Groote et al.](https://rcnl.rice.edu/PDFs/abe2016.pdf). The shortcut below is exact only for the stated reduced law at the instants tested.

## 56.4 Determine the minimum count mathematically

**First exclude too few pulls.** One column has at most one dimension. Two independent tension-only columns in a plane span a wedge of directions. Two opposing columns span at most a line. Neither covers a full neighbourhood of zero in two dimensions. Thus three is a lower bound per independent leg for the required directional authority. A passive bias, shared inter-leg mechanism, signed motor or narrower task requirement can change that argument. See [Abdallah, Platt and Wampler](https://academicweb.nd.edu/~cwample1/Preprints/AbdallahPlattWampler_IJRR_32-2_2013.pdf#page=1).

**Then test force magnitude and coupling.** Normalise the required moment to force units,

$$
d=(b_1/r_H,b_2/r_K)^T.
$$

For installed columns $\mathcal A$ and a common rating $F$, attainable demand is a sum of line segments

$$
\mathcal Z(F)=\left\{\sum_{i\in\mathcal A}s_i w_i\ \middle|\ 0\le w_i\le F\right\}.
$$

For any vector $v$, the largest attainable $v^Td$ is $F\sum_i\max(0,v^Ts_i)$, obtained by using full command on every positive projection. In two dimensions the edges of this polygon are parallel to generating segments. For this particular library the complete set of possible outward edge normals lies in

$$
\mathcal V=\{\pm(1,0),\ \pm(0,1),\ \pm(1,1),\ \pm(1,-1)\}.
$$

Test all eight, including both signs. A positive denominator for all eight also excludes a line or a wedge with the origin on its boundary in this library. For each normal define

$$
M_v=\max\left(0,\max_{\mathrm{action,leg,time}} v^Td\right),\quad
D_v=\sum_{i\in\mathcal A}\max(0,v^Ts_i),\qquad
F_*=\max_{v\in\mathcal V} M_v/D_v .
$$

Reject a design with $D_v=0$ under the directional rule. Otherwise $F_*$ is the smallest common unreserved rating for the sampled demand and that layout. With unequal ratings the conditions become $\sum_i F_i\max(0,v^Ts_i)\ge M_v$. An appropriate weighted sum of $F_i$ can be minimised if total installed strength or volume matters. See [Bouchard et al. on available wrench sets](https://www3.risc.jku.at/publications/download/risc_3469/cable-driven-robot-wrench.pdf#page=3) and [Gouttefarde and colleagues on tension limits](https://www-sop.inria.fr/hephaistos/PDF/gouttefarde_merlet_icra2007.pdf#page=2).

**Finally test length and speed.** For each selected path take maximum length minus minimum length over the union of all three actions and both fold orientations. Use one common length reference across clips. Also take $\max|\dot\ell_i|$. Reject any candidate exceeding travel or speed. Require $1.20F_*\le2250$ N. No capacity is gained by changing a neutral length between clips.

There are $2^8=256$ subsets and $3^2=9$ radius pairs, giving 2,304 combinations including the empty choice. The eight triples passing the directional test at each radius pair give 72 three-path possibilities before strength and motion filtering. For each radius pair, the lowest common rating among triples is as follows.

| Upper radius | Middle 20 mm | Middle 30 mm | Middle 40 mm |
|---|---:|---:|---:|
| 20 mm | 3,734.5 N | 3,657.7 N | 3,619.3 N |
| 30 mm | 3,679.5 N | 2,489.7 N | 2,451.3 N |
| 40 mm | 3,669.1 N | 2,456.5 N | **1,867.3 N** |

Only one triple with its radius pair passes the full 90 mm, 1.10 m/s and 1,875 N demand limits in the sampled search. Four independent copies give twelve pulls. This proves minimality for the finite comparison. Further sampling or a certified continuous bound is needed to assert continuous-time feasibility, and arbitrary routing is outside this enumeration.

## 56.5 Place and route the winning triple

Call the paths A, B and C. Use metres in the matrix. The columns are in that order.

$$
R=0.040
\begin{bmatrix}
0&-1&1\\
1&-1&-1
\end{bmatrix}.
$$

| Path | Proposed origin and insertion | Route through the two hinges | Intended action |
|---|---|---|---|
| A | Upper link to lower link | Stay entirely distal to H. Cross K on its positive side | Increase $q_2$, folding the leg |
| B | Carrier to lower link | Cross H on its negative side. Use an upper-link guide to cross K on its negative side | Decrease $q_1$ and straighten K |
| C | Carrier to lower link | Cross H on its positive side. Use a separate guide to approach K on the same negative side as B | Increase $q_1$ and straighten K |

“Side” means the sign of the measured moment in the local coordinate system. On the hind leg reflect the frame, verify the sign and check that pulling A still folds it. B and C can use separate ideal tracks to avoid crossing physically. The geometry must permit those tracks. At 40 mm effective radius a drum would need 80 mm pitch diameter before space for collars, strand thickness or guards.

A concrete construction target is a drum or equivalent take-up at each crossed joint, concentric with its axis, with a guide fixed to the intermediate link to preserve the outgoing side. In a cross-section normal to the hinge, a tangent contact sits 40 mm from the axis. For axis $\hat e$, unit tangential pull $\hat d$ perpendicular to it and desired sign $\epsilon$, the contact offset $\rho=\epsilon r(\hat d\times\hat e)$ gives $\hat e\cdot(\rho\times\hat d)=\epsilon r$. The point of tangency can migrate. A rigid point bolted 40 mm from the hinge is generally insufficient. Measure the entire route after each guide edit.

The selected length increments relative to neutral are

$$
\Delta\ell_A=-0.04\Delta q_2,\qquad
\Delta\ell_B=0.04(\Delta q_1+\Delta q_2),\qquad
\Delta\ell_C=0.04(\Delta q_2-\Delta q_1).
$$

During vertical motion $q_1=-q_2/2$, so the magnitude of C's excursion is three times B's for the same change in posture. Equal moment-arm magnitudes therefore do not imply equal travel.

**What is actually determined?** The calculation specifies which bodies to attach to, which hinges to cross, the side, effective radius and motion envelope. It does not identify unique three-dimensional surface coordinates. To obtain those, let $p$ contain local anchor locations, guide positions, wrap axes, radii and branch choices. Constrain $p$ to the artist's patches and collision-free space. For selected paths a useful first fit is

$$
\min_p\ \sum_{k,i}\lambda_k\|-\nabla_q\ell_i(q_k,p)-R_i^{\mathrm{target}}\|^2
+\lambda_p\|W_p(p-p_{\mathrm{drawn}})\|^2 .
$$

Normalise the residuals by their engineering tolerances and keep the artist's locks as constraints. Check clearance along the entire finite-radius line, geometry continuity, wrap transitions, length and guide reactions. Then refit strength and recruitment with the actual measured $R(q,p)$, including $\dot R$. A small geometric fit error is not a certificate of force feasibility. If the model has no room for the mechanism, return to the candidate search. [Chapter 51](51-muscle-placement.md) covers arbitrary attachment patches and routes.

## 56.6 Allocate the pulls and size each one

Let $h=b_1/0.04$ and $k=b_2/0.04$ in newtons. The simultaneous equations for this leg are

$$
h=w_C-w_B,\qquad k=w_A-w_B-w_C.
$$

Define $s=w_B+w_C$. Then

$$
w_A=s+k,\qquad w_B=(s-h)/2,\qquad w_C=(s+h)/2.
$$

Nonnegative commands require $s\ge\max(|h|,-k)$. For command caps $F_A,F_B,F_C$ the remaining bound is

$$
\max(|h|,-k)\le s\le
\min(F_A-k,\;2F_B+h,\;2F_C-h).
$$

Use the lower end for the componentwise smallest commands. All three increase with $s$, so no other allocation can reduce a saturated component at that instant. Moving upwards adds co-contraction in the ratio $2:1:1$ while leaving net commanded torque unchanged. In this ideal force model that alone creates no additional joint stiffness. A stiffness effect requires an explicit activation-dependent force law or feedback control.

**Worked running instant.** With the hind-leg sample from chapter 55, $b=(2.49149,-145.51844)$ N m. This gives $h=62.2873$ N, $k=-3637.9611$ N and $s=3637.9611$ N. Thus

$$
(w_A,w_B,w_C)=(0,\;1787.84,\;1850.12)\ \mathrm{N},
\qquad (u_A,u_B,u_C)\approx(0,0.7946,0.8223).
$$

Both long paths command extension. Their difference supplies just 2.49 N m at H. At rest each leg instead needs $Q=(0,-19.4661)$ N m, supported by approximately $(0,243.33,243.33)$ N of actual tension.

**Worked walking instant.** At 63.8% of the transfer after FL swings, the front right leg has $b=(70.07957,4.61134)$ N m. Here $h=1751.99$ N and $k=115.28$ N. C supplies the large positive upper moment while introducing unwanted extension. A must cancel that extension and still supply the desired flexion. The allocation is approximately $(1867.27,0,1751.99)$ N. This slow transfer sets the largest individual rating in the design.

| Peak command-equivalent force | A, N | B, N | C, N |
|---|---:|---:|---:|
| Walk | **1,867.27** | 1,011.35 | 1,752.12 |
| Aerial trot | 1,079.86 | **1,826.97** | **1,850.12** |
| Jump including landing | 860.67 | 1,666.89 | 1,656.26 |
| Minimum with 1.20 factor, rounded upward to a whole N | 2,241 | 2,193 | 2,221 |
| Chosen common rating | 2,250 | 2,250 | 2,250 |
| Maximum requested excitation at that rating | 83.0% | 81.2% | 82.2% |

The jump peaks for B and C occur during absorption, near 37.4% and 37.5% of that phase. The largest vertical impulse and the most demanding individual command need not belong to the same movement.

A second audit uses the support test. With radii of 40 mm the following values come directly from the paired demand history.

| Normal $v$ | Largest projection $M_v$, N | $D_v$ for A, B, C | Required common rating, N |
|---|---:|---:|---:|
| $(1,0)$ | 1,752.12 | 1 | 1,752.12 |
| $(-1,0)$ | 761.35 | 1 | 761.35 |
| $(0,1)$ | 1,000.29 | 1 | 1,000.29 |
| $(0,-1)$ | 3,638.02 | 2 | 1,819.01 |
| $(1,1)$ | 1,867.27 | 1 | **1,867.27** |
| $(-1,-1)$ | 3,653.93 | 2 | 1,826.97 |
| $(1,-1)$ | 3,700.25 | 2 | 1,850.12 |
| $(-1,1)$ | 1,028.73 | 1 | 1,028.73 |

## 56.7 Check stroke, speed, transmitted power and realized load

| Property over all three actions | A | B | C |
|---|---:|---:|---:|
| Minimum length increment relative to neutral, mm | −24.41 | −25.22 | −48.94 |
| Maximum length increment, mm | 32.63 | 17.56 | 36.61 |
| Total stroke, mm | 57.04 | 42.78 | **85.55** |
| Peak absolute line speed, m/s | 0.528 | 0.650 | **1.059** |
| Largest applied tension from the activation replay, N | 1,482.9 | 1,273.4 | 1,504.6 |
| Peak positive transmitted power $-T_i\dot\ell_i$, W | 177.7 | 242.9 | **418.4** |
| Most negative transmitted power, W | −182.0 | −235.7 | **−391.4** |

For C, the jump determines stroke and the run determines speed. The 90 mm budget leaves about 4.45 mm of travel. The speed budget leaves about 0.041 m/s. A different guide, larger physical paw or motion interpolation could consume either. Power is calculated from simultaneous tension and line speed, with negative sign denoting mechanical absorption. It is not metabolic power. No independent power, cooling or fatigue ceiling has been imposed.

**How actual tension was checked.** For an interval of duration $\Delta t$ with command linearly interpolated from $w_0$ to $w_1$, exact integration of the assumed first-order equation gives

$$
E=e^{-\Delta t/\tau},\qquad
T_1=ET_0+(1-E)w_0+
\left(1-\frac{\tau(1-E)}{\Delta t}\right)(w_1-w_0).
$$

For a periodic cycle of length $P$, let $T_P^{(0)}$ be the end tension when starting at zero. The repeating initial value is $T_P^{(0)}/(1-e^{-P/\tau})$. For the jump use the static load above. After the jump any residual internal co-contraction relaxes under the standing command. This test advances the muscle states and checks $RT$ against $Q$. It does not simulate the limbs forward or discover new contacts.

| Intervals per phase | Walk peak command, N | Run peak command, N | Jump peak command, N |
|---:|---:|---:|---:|
| 250 | 1,867.118 | 1,850.118 | 1,666.811 |
| 500 | 1,867.273 | 1,850.118 | 1,666.891 |
| 1,000 | 1,867.273 | 1,850.118 | 1,666.891 |
| 2,000 | 1,867.273 | 1,850.124 | 1,666.891 |

For the separate tension replay, split every walk transfer at its midpoint and interpolate each smooth side separately. Peak absolute component errors at sample times in N m were as follows.

| Intervals per smooth segment | Walk | Run | Jump |
|---:|---:|---:|---:|
| 500 | 0.000361 | 0.000775 | 0.000652 |
| 1,000 | 0.000090 | 0.000194 | 0.000163 |
| 2,000 | 0.000023 | 0.000048 | 0.000041 |

The error reduction is evidence of convergence for this interpolation. The estimate of the continuous peak remains numerical. For a hard certificate, bound projected demand derivatives between samples or isolate all interior extrema in every smooth phase, including one-sided limits. [Chapter 52](52-tail-layouts.md) gives an example of the distinction.

### If the artist adds a tendon spring

The original stroke is **end-to-end route travel**. With a compliant tendon, contractile travel is different. For a taut, massless, linear series spring of stiffness $k_t$ and slack length $\ell_s$, neglect pennation and take

$$
\ell=\ell_f+\ell_s+T/k_t,\qquad
\dot\ell_f=\dot\ell-\dot T/k_t,\qquad
E_s=T^2/(2k_t).
$$

Here $\ell_f$ is actuator or fibre length and $E_s$ is stored elastic energy. A slack route needs a separate unilateral rule. At $T=1,500$ N and a fictional $k_t=100,000$ N/m, extension is 15 mm and energy is 11.25 J. A rupture model needs an explicit decision about where that energy goes.

As a compatibility check, impose the replayed tensions on ideal force sources with this spring in series. At zero tension use the just-taut length convention. Subtract the simultaneous $T/k_t$ from each route's length history and differentiate using $\dot T=(w-T)/\tau$. The inferred actuator travel across the trials becomes about 57.28, 43.73 and 83.43 mm for A, B and C respectively. Peak absolute actuator speeds are about 0.544, 0.659 and 1.068 m/s. C now travels less at its contractile element but requires a slightly higher peak speed. Adding the largest possible stretch to the largest geometric excursion would miss the timing.

This is a conditional reconstruction with prescribed tensions. A muscle with a force–length curve, force–velocity curve or activation-dependent stiffness must actually generate those tensions at those fibre states. Re-solve its coupled equilibrium, activation and tendon history before accepting the design. See [the coupled muscle model](46-coupled-step.md) and [Millard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/).

## 56.8 What changes the count?

| Alternative evaluated | Pulls per leg | Unreserved peak required per drive | Decision under the stated limits |
|---|---:|---:|---|
| Selected triple with both radii 40 mm | 3 | 1,867.3 N | Passes 90 mm, 1.10 m/s and strength |
| Two independent opposing pairs, one pair per joint, 40 mm | 4 | 3,638.0 N | Fails strength. Only one path supplies negative K |
| Best triple with at most 60 mm stroke | 3 | 3,657.7 N | Fails strength. Best radii are 20 mm at H and 30 mm at K |
| One passing four-path design with at most 60 mm stroke | 4 | 1,850.1 N | Passes with both radii 40 mm, stroke 57.04 mm and speed 0.650 m/s |
| Best four-path capacity with 90 mm stroke | 4 | 1,827.0 N | Slightly smaller common rating than three. Higher count |
| Best five-path capacity with 90 mm stroke | 5 | 1,218.0 N | Useful if actuators must be individually weaker |

The passing **short-stroke four-path layout** uses $(1,0),(0,1),(0,-1),(-1,-1)$. The last path can help extend K. Its negative H action can be offset by the separate positive H path. Removing the long differential path C avoids its large stroke. Four per leg means **sixteen total**. This comparison illustrates why counting joints and doubling is unreliable.

**Single loss from the start of a trial.** If A is broken, both remaining routes only extend K. If B is broken, negative H disappears. If C is broken, positive H disappears. A passive return spring may help some poses, but it has already been included in the computed $Q$. It cannot be credited a second time.

To require every trial after any one lost path, repeat the same support test with each installed column removed in turn. The new denominator in each loss case is $D_v-\max(0,v^Ts_{\mathrm{lost}})$. Require the directional test and the same reserve for every survivor set. With this library and the original 90 mm limit, five or fewer fail the directional requirement after at least one loss. The best six still require about 3,653.9 N. Seven suffice at about 1,850.1 N with 40 mm radii. One choice installs all columns except $(-1,1)$.

That very expensive option means **28 installed pulls** for four identical protected legs. This requirement is stronger than “recover safely after injury”. It assumes the failure is known at the start, the surviving tensions can be initialised for the task, and all the original trials remain mandatory. An unexpected midair rupture needs a state-continuous recovery, an energy-loss rule and potentially different landing contacts. Testing only a weakened gait or a controlled fall could yield a much smaller design.

## 56.9 Let the animator change one thing and see what fails

The following are recalculations with the selected 12-pull design and all other inputs held fixed unless stated. They are sensitivity tests, not new nominal requirements.

| Animator edit | Calculated consequence | Useful response |
|---|---|---|
| Shorten each walking transfer from 0.35 to 0.30 s | Peak A command rises from 1,867 to about 2,711 N. Required friction rises to 0.545 | Friction still passes on this floor. Lengthen the transfer or let the body move during swing |
| Reduce running stance from 160 to 140 ms at the same pair interval and speed | Peak paw load becomes 560.6 N and C reaches about 2,254 N | Beyond the 2,250 N rating even before reserve. Restore contact time or redesign |
| Slow activation from 40 to 60 ms for the trot | Peak C command reaches about 2,304 N for the same prescribed motion | Change response properties or timing. Static torque capacity alone misses this |
| Shorten jump propulsion from 160 to 140 ms at 18 cm rise | Peak B command rises to about 1,942 N | Below full rating, above the 1,875 N reserve threshold. Show this distinction |
| Increase apex rise to 20 cm and paw lift to 20 cm | Maximum extension 0.5881 m is within reach. C needs about 99.4 mm travel | Modify the tuck or the mechanism |
| Increase apex rise and paw lift to 22 cm | Maximum extension becomes 0.6053 m for the prescribed foot curve | Geometry fails before a useful tension calculation. Change the paw path, posture or link lengths |
| Reduce useful strength of C to 80% | Available rating 1,800 N, below the run's 1,850.1 N minimum | With this tracking demand, increasing co-contraction cannot help. Replan or reconfigure |

### A repair that keeps the higher jump

![Same 20 cm rise with two different paw tucks. The second keeps route C within the 90 mm travel limit.](figures/quadruped-tuck.svg)

Keep $h=0.20$ m for the body but let paw lift be $h_p L(r)$. The body height at launch is $Z_j=0.31+0.08\sqrt{2gh}+0.1g(0.16)^2$. Define $y=4r(1-r)$. Then

$$
z=Z_j+h y-h_p y^4,\qquad
y_*=\min\left(1,\left(\frac{h}{4h_p}\right)^{1/3}\right).
$$

For the vertical posture $q_2=2\arccos(z/0.60)$ and $q_1=-q_2/2$. Therefore the stroke of C between the deepest crouch at 0.31 m and maximum flight extension is

$$
S_C=0.12\left[\arccos(0.31/0.60)-\arccos(z_{\max}/0.60)\right]\ \mathrm m.
$$

In this family 90 mm allows $z_{\max}\approx0.57699$ m. With $h_p=0.20$ m the maximum is 0.58808 m. Set the peak paw height to **0.32 m** instead. Then $z_{\max}=0.57438$ m and $S_C=88.15$ mm. In this variant C reaches about 0.821 m/s and the largest jump command is about 1,723 N. The original walk and run still pass. The modification preserves body rise, flight time and the prescribed ground forces in this massless-limb example. Real moving leg masses would change the whole-body solution.

The animator can lock the apex and landing, allow the paw-height curve to change, and compare the silhouettes. If the deeper tuck intersects the trunk, the geometry review rejects it despite the favourable stroke. This is an example of a useful design alternative, not a universal cure.

## 56.10 What the animator controls

Give every curve one explicit role from the [graph editor](20-graphs.md). **Input** drives the model, **Target** requests a result with a tolerance, **Limit** bounds a choice, and **Result** displays what occurred. Promote a result to a new target through a recorded edit. Never treat it as a second simultaneous hard input by default.

| Work area | Animator can key, lock or permit | System solves or displays |
|---|---|---|
| Rig Designer | Body proportions, hinge axes, neutral frames, motion limits, mass distribution, contact patches and symmetry | Reach, singularities, reference alignment, free and constrained directions |
| Muscle design | Add or remove a pull, pin origins and insertions, edit guide side, permitted radius, attachment patch, stroke, speed, strength and activation law | Signed leverage over pose, available moment region, shortest failing route, alternative layouts |
| Performance | World destination, path corridor, facing, target speed, acceleration, timing, ease, body-height envelope and pose accents | Feasible body motion and residuals. Recompute derivatives after retiming |
| Walk | Lead paw, footfall order, step length, transfer windows, clearance, foot orientation and permitted sway | Load redistribution, pressure centre, slip and unloading feasibility |
| Run | Diagonal pair, gait change, cadence, contact duration, flight time or range, stride length, suspension and stretch | Consistency of speed, impulse, foot speed, stance load and landing state |
| Jump | Crouch depth, anticipation, launch direction, apex or takeoff speed, paw tuck, landing position, lead paws and recovery duration | Required launch impulse, ballistic path, reachable landing, absorption demand and remaining stroke |
| Effort and acting | Preferred muscle groups, excitation bias, reserve, co-contraction, relaxed or braced phases and release timing | Muscle recruitment, applied force, antagonist demand, current power and cost of overrides |
| Condition | Weakness, fatigue model, strain limits, tendon slack, a broken bone, a disabled drive or a timed rupture | Remaining authority, reaction loads, feasible compensation and status of required tasks |
| Environment | Surface friction, slope, compliance, wind force, prop mass, traction changes, pushes and event time | Additional external wrench, ground-force changes, replan need and failure time |
| Delivery | Bake range, sample spacing, root convention, output skeleton and allowable compression error | Bone-local animation samples, contact timing differences and destination checks |

Recommended linked graphs for a single selected leg are contact state and normal load, body and paw height, upper and middle angle, $Q$ versus $b$, excitation versus activation, actual tension versus capacity, length versus stroke limit, signed speed, mechanical power and damage. Put the command polygon beside the time plots. A shared cursor should highlight a failing point in both views, the responsible route and its physical location.

**Hard and soft controls.** Distinguish a protected key that may not move from a preferred timing or pose. A hard lock on full trajectory, contacts and muscle excitation can overconstrain the shot. Keep hard keys, report the first incompatible quantity with its units, and offer specific relaxations. Avoid silently changing strength to satisfy a key.

**Direct force control.** In the selected model an artist specifying $T_i(t)$ also implies $w_i=T_i+\tau\dot T_i$. Check bounds, starting tension and joint balance. A perpendicular vertical force at a paw exists only in contact with a surface or another declared source. An apex edit during a ballistic phase needs a revised takeoff or an explicit external force.

### A first take from the animator's perspective

1. **Design.** Import the existing skeleton or draw it in [chapter 54](54-rig-designer.md). Select the three action tests. Pin the proportions, rating, symmetry and allowable guide regions. Compare the compact and short-stroke layouts. Save one common physical revision.
2. **Walk.** Set swing starts at 0, 0.60, 1.20 and 1.80 s, order HL, FL, HR, FR. Set the 0.25 s swing duration, 0.20 m advance and 45 mm clearance. Enter or accept the carrier hold positions in chapter 55. Preview through 2.40 s. Examine the front right leg around 1.073 s, where A peaks.
3. **Trot.** In a separate cyclic take put diagonal touchdowns at 0 and 0.20 s and releases at 0.16 and 0.36 s. Set 2 m/s and 70 mm clearance. Inspect the hind leg approximately 56 ms after contact. Verify the first pair repeats at 0.40 s with the correct displacement and muscle state.
4. **Jump.** Begin at standing height 0.45 m. Mark deepest crouch at 0.450 s, takeoff at 0.610 s, apex near 0.802 s, contact near 0.993 s, compression near 1.153 s and recovery near 1.603 s. Key desired height and tuck, allow the physics to infer the dependent time or velocity, and inspect landing force. The listed times follow from the chosen rise.
5. **Direct the revision.** Raise the jump to 20 cm, allow flight duration to update, protect the landing location and edit just the paw-height curve. Compare 20 and 32 cm of paw lift. Review clearance before accepting.
6. **Test an injury.** Reduce C to 80%, compare target and actual force, and decide whether the run can slow or switch gait. Save this as a condition variant. An actor that must survive sudden failure needs a separate recovery test.
7. **Publish.** Keep design, command histories and take state in the project. Export an ordinary [baked skeletal animation](32-baked-animation.md) for a matching recipient. Use the same design for preview in Blender, and a separately validated live controller for Godot or Unreal.

## 56.11 What a production quadruped still needs

Continue to [the distributed 3D design](57-quadruped-3d.md), [dynamic balance and turning](58-quadruped-balance.md) and [flight and recovery](59-quadruped-control.md). These chapters replace the single-carrier approximation for the next design study.

**Add actual anatomy in stages.** Permit shoulder translation, lateral and axial motion, a wrist or hock, paw rollover, spine flexion, head and tail as needed. Rebuild $M,h,J$ and the routing matrix. For $d$ independent directions requiring all signs with purely tensile zero-biased lines at a fixed posture, $d+1$ is a lower bound. It says nothing about clearance, available force, dynamic response or local routing restrictions. Re-evaluate front and rear demands separately before enforcing symmetry.

**Calibrate what strength means.** An active contractile element might use $F_{\mathrm{active}}=aF_0 f_\ell f_v\cos\alpha$ along the tendon, with passive forces, pennation, fibre velocity and series equilibrium treated consistently. A starting estimate for peak fibre force can be $F_0=\sigma_0 A_{\mathrm{phys}}$ when the chosen physiological cross-sectional area convention excludes the projection factor. Do not apply pennation twice. Use measured or explicitly fictional architecture and a justified stress parameter. The 2,250 N rating above is an ideal drive budget, not a prediction of anatomical cross-section. See [Millard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) and [canine model development](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2020.00150/full).

**Check structure separately.** Use actual tensions and joint and guide reactions for load checks. For a simple axial member mean stress is $T/A$ with consistent area. Bending, torsion, contact pressure, fatigue and joint-specific limits require appropriate section properties and load histories. Bone failure changes topology. A torn drive changes force transmission. A yielded spring changes its reference state. Give each a separate recovery policy as in [physical conditions](16-condition.md). No biological failure thresholds can be inferred from a mesh.

**Validate a family of performances.** Test transitions, both leads, turns, a payload, asymmetric launch and landing, varied grip and ground height, a push in flight, repeated impacts and interruption from an arbitrary state. For each, report success criteria for task error, contact slip, reserve, clearance, damage and recovery. Optimise allowed footfalls and forces jointly with design when needed, then replay in a forward model with the intended integration step and controller. Keep reserved trials out of fitting. [MIT on trajectory optimisation](https://underactuated.mit.edu/trajopt.html) and [Hicks et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4321112/) provide relevant methods and validation principles.

**Decision for review.** Carry the twelve-pull example as a compact teaching and comparison rig. Keep the sixteen-pull short-stroke design as an alternative. Commit production geometry only after the actual mesh, chosen degrees of freedom, physical transmissions and required performance envelope pass their own tests.
