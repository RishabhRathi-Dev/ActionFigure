# 16 · What changes when a figure tires, a tendon stretches or a link breaks?

[Guide](README.md) · [Physical rig](13-rig.md) · [Arm mechanics](14-arm.md) · [Demand](15-demand.md) · [Animator controls](19-controls.md) · [Graphs](20-graphs.md) · [Comparing plasticity laws](33-solver-decision.md) · [What the same load does to three springs](41-springs.md)

A figure presses a door with 30 N. For this comparison keep it latched while measuring force. If the latch releases, [the hinge calculation](20-graphs.md) predicts that both 30 N and 20 N can move this particular door, with different accelerations. In the next take the elbow drive has lost half its capacity, but the animator wants the same contact point and timing. What should change?

In the simplified posture studied below the elbow can now sustain only **20 N at the hand**. The figure might lean closer, use the other arm, shorten the external lever, or fall short of the requested pressure. A weaker drive, a permanently stretched connector and a broken support can all produce a sagging pose. They predict very different outcomes on the next attempt.

**Scope.** This chapter analyses a fictional articulated figure and manufactured test pieces. All numerical strengths, dimensions, rates and failure thresholds are illustrative design choices. They have no interpretation as human or animal injury limits. Research on muscles and tissues supplies modelling principles. Character controls, simplified constitutive laws and the examples below are proposals for animation. In particular, the spring that yields at 300 N is a separate mechanical example. It has no implied anatomical association with the 200 N actuator.

## 16.1 The same pose can hide several different conditions

A pose describes geometry at one instant. Predicting the next instant may also require velocities, stored energy, actuator state, previous loads and a record of which parts remain connected. In mechanics, a **constitutive law** describes how an element responds to loading given its material state. A **control law** describes how an actuator responds to intent and observations. Both influence the visible result.

| Change | Quantity that changes | Observable consequence in a second attempt |
|---|---|---|
| Reduced command | Excitation of an available actuator | Greater effort is still possible after activation develops |
| Loss of active capacity | Upper envelope of active force | Full effort may be insufficient at the same posture |
| Fatigue | Fraction of capacity temporarily unavailable through use | A pause may improve performance according to the recovery model |
| Elastic extension | Energy stored in reversible stretch | The element recoils when released |
| Plastic extension | Unloaded length or reference angle | Tension or restoring torque begins at a new pose |
| Stiffness degradation | Slope of the force–displacement response | A familiar load produces more movement, even on reloading |
| Joint restraint failure | A formerly restrained relative motion becomes possible | The two parts move differently while other restraints may still connect them |
| Fracture or rupture | A load path or a piece of material separates | Loads move to remaining connections. A detached fragment acquires independent motion |

These distinctions explain why a single “condition percentage” cannot specify how the figure behaves. A 50% active force cap can leave passive stiffness intact. Halving stiffness leaves the possibility of a large force after sufficient extension. Halving a failure threshold may change nothing visible until the threshold is crossed.

There are three useful kinds of evidence. **Authored state** records an intentional story change, such as a commanded reduction in available motor torque. **Evolved state** follows from previous loading, for example permanent extension. **Measured demand** is the force or moment the action actually requires. Comparing them reveals whether the figure can still perform the task. [Chapter 15](15-demand.md) examines how demand is estimated.

## 16.2 From anatomy to a mechanical abstraction

In the biological analogy, muscle fibres generate tension, a tendon transmits that tension to a skeletal segment, and the route of the tendon determines the moment about a joint. Opposing muscles can act on the same coordinate. Ligaments and the joint capsule contribute passive restraint, and contacting articular surfaces transmit loads. This motivates separate model elements for active force, passive elasticity, joint geometry and contact. See [OpenStax on muscle and tendon leverage](https://openstax.org/books/anatomy-and-physiology/pages/11-1-interactions-of-skeletal-muscles-their-fascicle-arrangement-and-their-lever-systems) and [synovial joint structure](https://openstax.org/books/anatomy-and-physiology-2e/pages/9-4-synovial-joints).

A computational bone can be a perfectly rigid segment with mass and inertia. A visible rig bone can instead be an animation transform with no mass of its own. Physical connections describe which motions are possible and how load travels. Skinning describes how vertices follow those motions. A visible crease at an elbow is weak evidence about any of the internal forces. [Chapter 4](04-meshes.md) covers this separation.

### What geometry contributes to torque

Let $q_j$ be joint angle $j$ in radians. A tension element $i$ follows a path of length $\ell_i(\mathbf q)$ in metres and carries nonnegative tension $F_i$ in newtons. If the guides are ideal and their constraints do no additional work, a virtual change in length gives the work identity

$$
\sum_j \tau_j\,\delta q_j=-\sum_i F_i\,\delta\ell_i.
$$

Since $\delta\ell_i=\sum_j(\partial\ell_i/\partial q_j)\delta q_j$, the **signed moment arm** and resulting torque are

$$
r_{ji}=-\frac{\partial\ell_i}{\partial q_j},\qquad
\tau_j=\sum_i r_{ji} F_i.
$$

The negative sign means tension does positive work when shortening along its path. The same muscle can affect several joints and can have different moment arms in different poses. An element passing nearly through the rotation axis can carry high tension with little torque. A moving attachment driven independently of the joint may itself do work, invalidating this simple derivative rule. See [Sherman, Seth and Delp on moment arms and the assumptions behind tendon excursion](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/).

The corresponding power is $\sum_j\tau_j\dot q_j=-\sum_i F_i\dot\ell_i$ for these paths. Positive output power can accelerate a limb. Negative output power can brake it. A static hold has zero mechanical power at the joint even while the actuators sustain large opposing tensions. Mechanical work at the joint is therefore an incomplete measure of effort.

### Which level of detail changes the shot?

| Model | Physical question it can address | Information still missing |
|---|---|---|
| Bounded joint torque | Can the figure maintain the requested load at this pose? | Individual muscle forces, elastic storage and opposing recruitment |
| Routed tension elements | How do leverage, antagonists and multi-joint coupling change across poses? | Activation timing and fibre–tendon interaction unless explicitly represented |
| Active fibres in series with elastic tendons | How much tension develops during rapid stretch, release or a short effort? | Detailed local tissue stress, distributed deformation and failure without further models |
| Deforming material with attachments | Where does strain concentrate and how does damage redistribute it? | Reliable numerical predictions still require geometry, material data, boundary conditions and validation |

[Sueda, Kaufman and Pai's hand animation work](https://www.cs.ubc.ca/paper/musculotendon-simulation-hand-animation) illustrates the relevance of tendon routing to fine manipulation. [Geijtenbeek, van de Panne and van der Stappen](https://www.cs.ubc.ca/~van/papers/2013-TOG-MuscleBasedBipeds/2013-TOG-MuscleBasedBipeds.pdf) investigated muscle-driven movement across different biped morphologies. Neither example establishes that an arbitrary mesh identifies its own internal anatomy.

## 16.3 Why excitation, tension and motion peak at different times

**Activation.** A simple first-order approximation uses excitation $u$ and activation $a$, both dimensionless and between zero and one,

$$
\dot a=\frac{u-a}{\tau_a}.
$$

For a constant command and a positive constant time scale $\tau_a$ in seconds, separation of variables gives $a(t)=u+[a(0)-u]\exp(-t/\tau_a)$. A full command from rest reaches 63.2% activation after one time constant and 95.0% after three. A command held for only half a time constant reaches about 39.3%. These fractions are properties of the assumed equation. More detailed models use different time scales during recruitment and relaxation, sometimes varying with activation. [OpenSim, first-order activation dynamics](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090590/First-Order%20Activation%20Dynamics)

**Force generation.** A simplified Hill-type equilibrium model has an active contractile part and a passive elastic part acting in parallel along the fibres. Their resultant is projected onto the tendon direction. In a simple pennate geometry,

$$
\ell_{MT}=\ell_T+\ell_M\cos\alpha,\qquad
F_T=F_0\left[a f_\ell(\tilde\ell_M)f_v(\tilde v_M)
             + f_{\rm PE}(\tilde\ell_M)\right]\cos\alpha .
$$

Here $\ell_{MT}$ is path length, $\ell_M$ fibre length, $\ell_T$ tendon length, $\alpha$ the angle between fibres and tendon, and $F_0$ maximum active isometric fibre force at optimal length under the reference conditions. Normalised length $\tilde\ell_M$ is relative to optimal fibre length. Normalised speed $\tilde v_M$ uses a reference shortening speed magnitude, with positive velocity here indicating lengthening. The dimensionless functions describe active force versus length, active force versus velocity and passive force versus length. At optimal length and zero speed the active factors equal one by convention. The passive term can contribute at zero activation.

The equation assumes massless force balance along the transmission and omits fibre damping. For an elastic tendon, its tension must also agree with its own extension law. Fibre length and tendon length are thus coupled unknowns. [Millard et al., *Flexing Computational Muscle*](https://nmbl.stanford.edu/publications/pdf/Millard2013.pdf) compare equilibrium, damped-equilibrium and rigid-tendon formulations. [OpenSim's muscle model description](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090555/Millard%2B2012%2BMuscle%2BModels) explains the force curves and numerical difficulties at extreme states.

**Consequences for timing.** Holding the joint fixed holds the total path length in this simplified geometry. Fibres may still shorten as tendon stretch increases. For example, if the tendon behaves locally as a 20,000 N/m spring, increasing its tension from zero to 150 N extends it 7.5 mm and stores $150^2/(2\cdot20{,}000)=0.5625$ J. With zero pennation and fixed path length, the fibres shorten by the same 7.5 mm. A rigid tendon would miss this internal displacement. A prop may visibly lag when an actuator first takes up slack and accelerate sharply when stored strain energy returns.

In a moving action, the lever arm, fibre length, activation and fibre velocity can all change simultaneously. The full static rating need not be available during a rapid shortening phase. A lengthening actuator can absorb work even while highly active. Biological tendons also display nonlinear initial compliance, anisotropy and rate-dependent effects. The linear spring calculations below are deliberately local or fictional approximations. [Review of tendon and ligament mechanics](https://pmc.ncbi.nlm.nih.gov/articles/PMC8719050/) · [Musculoskeletal model validation guidance](https://pmc.ncbi.nlm.nih.gov/articles/PMC4321112/)

## 16.4 The door press and the cost of co-contraction

Consider a separate press with the [arm model](14-arm.md) at one fixed posture. For comparison, individual pulling paths rated at 300, 200 and 100 N with 0.05, 0.04 and 0.02 m moment arms supply up to 15, 8 and 2 N m at the shoulder, elbow and wrist respectively. These are individual contributions. With the shoulder's 10 N opposing pretension in §14.12, its maximum net positive contribution falls to 14.5 N m.

The values here are **magnitudes** for a separate posture. For example, let the contact point be 0.20 m higher than the elbow and let the door reaction be $(-30,0)$ N in the X–Z plane. In [chapter 14's convention](14-arm.md) this produces a positive 6 N m flexion moment. The extensor must oppose it with a negative 6 N m moment under the following simplifications. The loaded endpoint in that chapter has different geometry and gravity loads.

The hand now pushes against a door with a requested 30 N. The contact force has a perpendicular lever of 0.20 m about the elbow. The extensor's moment arm is 0.04 m. Assume a stationary posture, negligible uncompensated gravity and inertia, no passive assistance and initially no opposing elbow actuator. The other joints and ground contacts are assumed able to sustain their demands for this calculation.

$$
\tau_{\rm required}=30(0.20)=6\ {\rm N\,m},\qquad
F_{\rm required}=\frac{6}{0.04}=150\ {\rm N}.
$$

Let the extensor's available force at this particular pose and speed be $200c$ N, with $c$ the fraction of its reference capacity still available. The corresponding elbow moment limit is $8c$ N m and the largest ideal hand force is $40c$ N.

| Available fraction $c$ | Extensor limit | Elbow moment limit | Hand force limit | Margin against 30 N |
|---:|---:|---:|---:|---:|
| 1.00 | 200 N | 8 N m | 40 N | +10 N |
| 0.90 | 180 N | 7.2 N m | 36 N | +6 N |
| 0.75 | 150 N | 6 N m | 30 N | 0 N |
| 0.50 | 100 N | 4 N m | 20 N | −10 N |
| 0 | 0 N | 0 N m | 0 N | −30 N |

The zero row refers only to the isolated active contribution. Passive structures, other actuators and external support can still carry force. The exact feasibility boundary is $c=0.75$ here. At 50% capacity a 2 N m shortfall remains. If the contact persists with the full opposing load, this is an unbalanced moment to be resolved by acceleration, other reactions or a changed posture. A static equation alone cannot predict the resulting angle or speed.

**What would rescue the press?** With just 4 N m available, the perpendicular external lever must be at most $4/30=0.1333$ m to sustain 30 N, assuming the muscle lever and every other demand remain unchanged. A second hand contributing 10 N in the same effective direction at the same handle could also close the force gap. Neither option is automatic. A posture change alters moment arms at the shoulder and wrist and may disturb balance. A different point or direction on the door can change its opening moment about the hinge. A feasible arm posture still requires a feasible whole-body reaction.

### One observed torque, many internal loads

For equal and opposite 0.04 m moment arms, the extension moment is $0.04(F_E-F_F)$, where $F_E$ and $F_F$ are nonnegative extensor and flexor tensions. The following pairs all generate the required 6 N m.

| Extensor | Flexor | Sum of tensions | Fraction of a 200 N extensor required |
|---:|---:|---:|---:|
| 150 N | 0 N | 150 N | 75% |
| 180 N | 30 N | 210 N | 90% |
| 200 N | 50 N | 250 N | 100% |

The sum of tensions is a bookkeeping quantity. The actual joint reaction requires each force's direction and line of action, external loads and segment dynamics. The inward components may add while the moments cancel. [OpenSim's joint reaction analysis](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53089600) describes the model-dependent load transmitted at a joint. [Optimization-based muscle coordination models](https://pmc.ncbi.nlm.nih.gov/articles/PMC2821033/) explain why a net torque seldom identifies the individual forces uniquely.

Co-contraction can change resistance to disturbances. For an idealised pair of taut elements with constant signed moment arms $r_i$ and local tangent stiffnesses $k_i=dF_i/d\ell_i$, a small rotation gives $\delta\ell_i=-r_i\delta q$. Holding activation fixed,

$$
\delta\tau=-\sum_i k_i r_i^2\delta q,\qquad K_q=\sum_i k_i r_i^2.
$$

At $k_i=20{,}000$ N/m and $r_i=0.04$ m, each taut path contributes 32 N m/rad. Two taut paths give 64 N m/rad. This comparison assumes one path was slack initially. Increasing preload on two already taut *linear* springs of constant stiffness and leverage leaves that derivative unchanged. Realistic changes in stiffness can arise from recruitment, nonlinear force curves, changing geometry or feedback. In general a term $\sum_i F_i\,dr_i/dq$ also enters the torque derivative. [Study of co-contraction, damping and stability in a three-link limb](https://pmc.ncbi.nlm.nih.gov/articles/PMC3257849/).

## 16.5 Temporary fatigue changes the next attempt

A figure holding an isometric press can become unable to maintain it despite doing zero external mechanical work. A useful model therefore needs some representation of sustained recruitment. Time alone cannot distinguish carrying a tray from resting a hand on it.

One established family of models divides the available pool into resting, active and fatigued fractions $R,A,B$ with $R+A+B=1$. In a simplified notation for the three-compartment balance equations,

$$
\dot R=-C+\rho B,\qquad
\dot A=C-\phi A,\qquad
\dot B=\phi A-\rho B .
$$

The quantity $C$ is net recruitment per second from resting to active, with negative values representing deactivation. The coefficients $\phi$ and $\rho$ in s⁻¹ denote fatigue and recovery rates. The equations sum to zero, preserving the pool. Recruitment must respect nonnegative fractions. They need a separate law for trying to meet demand when available units run low. [Xia and Frey Law's original model](https://pubmed.ncbi.nlm.nih.gov/18789445/) and [later work on recovery and the transition equations](https://www.sciencedirect.com/science/article/pii/S002192902030004X) discuss these assumptions. [Joint-specific endurance research](https://pmc.ncbi.nlm.nih.gov/articles/PMC3397684/) illustrates why one rate pair cannot be presumed universal.

### A deliberately fictional fatigue calculation

For a transparent comparison, suppose an ideal controller recruits just enough to sustain the requested static force. Let active force be $200A$ N, with no passive contribution and no separate capacity reduction. Here $A$ already represents the recruited fraction of the full pool. Multiplying by another activation fraction for the same recruited units would count activation twice. The first-order model in §16.3 and this ideal recruitment assumption describe different levels of approximation.

Choose $\phi=0.04$ s⁻¹ and $\rho=0.02$ s⁻¹ solely for an animation timing example. Start with $B=0$ immediately after ideal recruitment. While the desired $A$ is held constant, $C=\phi A$ and integration gives

$$
B(t)=B_\infty+(B_0-B_\infty)e^{-\rho t},\qquad
B_\infty=\phi A/\rho .
$$

The hold first becomes capacity-limited when $B=1-A$. If $B_\infty>1-A>B_0$, the crossing time is

$$
t_*=\frac{1}{\rho}\ln\left(\frac{B_\infty-B_0}{B_\infty-(1-A)}\right).
$$

The formal asymptote may exceed one because the equation was integrated under a constant-recruitment assumption. That assumption ends when the resting reserve reaches zero. Continuing the same solution beyond that event would create a negative resting pool. If $B_\infty\le 1-A$ and there is initially spare capacity, this particular model has no finite exhaustion crossing under that constant demand.

| Static press | Extensor demand | $A$ | First depleted reserve $B=1-A$ | Predicted time to the boundary |
|---|---:|---:|---:|---:|
| No opposing recruitment | 150 N | 0.75 | 0.25 | 9.12 s |
| 30 N opposing flexor tension | 180 N | 0.90 | 0.10 | 2.86 s |

The external press is identical. The extra opposing tension consumes the reserve faster in this simplified model. These times describe a chosen synthetic response, with instantaneous recruitment and no change of posture. They carry no implication about real endurance.

**Recovery has memory.** If the figure fully relaxes at $B=0.25$, then $A=0$ and $B(t)=0.25e^{-0.02t}$. Ten seconds later $B\approx0.20468$ and at most $200(1-B)\approx159.06$ N can be recruited. Another 150 N static demand can be met initially, but the same formula now predicts only about **1.78 s** before reserve is exhausted. The return to an identical pose does not erase the previous effort.

At the boundary, an animation may show force decline, a changed grip, a second hand, load transfer or release. The equations identify the lost ability to sustain the old state. They leave the compensating action to the [control policy](19-controls.md). An authored 50% limitation in §16.4 can describe an independent actuator outage. If both effects are intended, one coherent choice defines $200c$ N as the capacity of the remaining pool and measures $R,A,B$ within it. A scalar that already includes fatigue should not be reduced by that same loss again.

## 16.6 Slack, elastic stretch and velocity-dependent tension

Consider two attachments on different bodies. Let $L$ be their current path length, $L_0$ the original slack length, $x=L-L_0$ the total extension, and $p\ge0$ a permanent increase of slack length. The current elastic extension is

$$
e=\max(0,x-p),\qquad F_e=k e,\qquad U_e=\tfrac12 k e^2 .
$$

The elastic stiffness $k$ is in N/m, force $F_e$ in N and recoverable energy $U_e$ in joules. This tension-only version extends the standard [spring energy and viscous damping laws](https://openstax.org/books/university-physics-volume-1/pages/15-key-equations). A compression-capable spring has a signed extension and can push. A slack cable cannot push its attachments apart. For a simple straight path with direction $\mathbf n$ from the first attachment to the second, a tension $F$ pulls the first with $+F\mathbf n$ and the second with $-F\mathbf n$. The offsets from their centres produce moments. Wrapped paths additionally transmit reactions at their guides.

For endpoints moving at velocities $\mathbf v_1,\mathbf v_2$, the straight-path length rate is $\dot L=\mathbf n\cdot(\mathbf v_2-\mathbf v_1)$. A changing route or driven winch contributes additional terms. This follows by differentiating the norm of their displacement. Each attachment velocity includes the body's translation and rotation as in [chapter 5](05-forces-props.md).

### Damping can change a threshold test

For an intact path while taut, consider this explicit modelling choice for a viscous damper in parallel with the elastic branch,

$$
F=\begin{cases}
0,& x\le p,\\
\max(0,F_e+c_d\dot x),& x>p .
\end{cases}
$$

Here $c_d\ge0$ is in N s/m. The damper acts on the rate of total extension with fixed $L_0$. The outer maximum prevents a rapidly shortening cable from pushing. At fixed $p$ and away from clipping, the rate of dissipation is $(F-F_e)\dot x=c_d\dot x^2\ge0$. In the clipped unloading region it becomes $-F_e\dot x\ge0$. A sharp change at the slack boundary can matter for rapidly tightening cords. A smooth onset or explicit treatment of the transition is a separate modelling decision.

For $k=20{,}000$ N/m, $p=0$, $x=10$ mm and $c_d=100$ N s/m, elastic tension is 200 N. At a lengthening speed of 1.2 m/s total tension is 320 N. At a shortening speed of 1.2 m/s it is 80 N. The stored energy is 1 J in both states. At a shortening speed of 2.5 m/s the unclipped formula gives −50 N, so the tension-only rule gives zero.

Would a 300 N yield event have occurred at 320 N? It depends on **which element carries the threshold**. The plastic spring in §16.7 responds to the elastic branch force. A latch carrying the sum of spring and damping forces can instead see the full 320 N. A threshold without a stated location and load measure is ambiguous. The distinction affects a fast catch more than a slow stretch.

## 16.7 Permanent extension, reloading and rupture

The following bilinear law is a fictional mechanical analogue of a tendon or strap. It combines a tension-only spring, linear hardening and a chosen rupture extension. The underlying elastic–plastic split and fixed plastic strain during elastic unloading are standard in [uniaxial plasticity](https://engcourses-uofa.ca/books/introduction-to-solid-mechanics/constitutive-laws/plasticity/mathematical-modelling-of-plasticity/plasticity-in-uniaxial-stress-state/). [Yaw's one-dimensional hardening analysis](https://people.wallawalla.edu/~louie.yaw/plasticitypublications/1DplasticityIsoKin.pdf) develops the corresponding tangent relation. Here the model uses forces and displacements for an entire element. Its parameters would change if the element's length or cross-section changed.

| Quantity | Illustrative value | Meaning |
|---|---:|---|
| Elastic stiffness $k$ | 20,000 N/m | Initial loading, unloading and reloading slope while taut and elastic |
| Post-yield tangent $k_t$ | 10,000 N/m | Slope along the new maximum loading envelope after yield |
| First yield force $F_y$ | 300 N | First onset of permanent extension under increasing load |
| Rupture extension $x_r$ | 45 mm | Total extension from the **original** slack length at separation |
| Limiting elastic force $F_r$ | 600 N | Force approached on first monotone loading just before separation |

Set damping to zero for the worked loop. First yield occurs at $x_y=F_y/k=0.015$ m. For an undamaged element on its first monotone loading, the envelope is

$$
F_{\rm env}(x)=
\begin{cases}
0,& x\le0,\\
kx,&0<x\le x_y,\\
F_y+k_t(x-x_y),&x_y<x<x_r .
\end{cases}
$$

The limiting tension is $300+10{,}000(0.045-0.015)=600$ N. Equivalently, specifying a 600 N envelope limit determines the rupture extension as $x_y+(600-F_y)/k_t=45$ mm. These two thresholds describe a single event under the stated loading assumptions. The force immediately after the idealised rupture is zero in this path.

![Bilinear tendon loading, unloading and rupture](figures/yield.svg)

### The internal state that makes a permanent set possible

Following the loading envelope backwards would erase the permanent set. To see what must be retained, let $p$ measure the irreversible extension and define a current yield force $Y(p)=F_y+Hp$ with hardening stiffness $H$ in N/m. During further plastic growth both $F_e=k(x-p)$ and $F_e=Y(p)$ hold, so

$$
p=\frac{kx-F_y}{k+H},\qquad
\frac{dF_e}{dx}=\frac{kH}{k+H}=k_t,\qquad
H=\frac{kk_t}{k-k_t}=20{,}000\ {\rm N/m}.
$$

The hardening stiffness $H$ and observed post-yield slope $k_t$ are different quantities. The elastic part continues stretching while the unloaded length increases. Under this one-directional, rate-independent model, let $x_{\max}$ be the largest extension ever attained before rupture. Then

$$
p=\max\left(0,\frac{k x_{\max}-F_y}{k+H}\right),\qquad
F_e=k\max(0,x-p).
$$

The unilateral tension condition limits the **sign of force**. The yield condition determines **when the unloaded length grows**. Damage and rupture require their own definitions. Pulling repeatedly to an unchanged previous maximum does not accumulate additional plastic extension under this particular law.

### One full unloading and reloading history

| Event | Total extension $x$ | Permanent set $p$ | Elastic tension | What changes |
|---|---:|---:|---:|---|
| First loading | 10 mm | 0 | 200 N | Only elastic energy rises |
| First yield | 15 mm | 0 | 300 N | Further increase starts plastic flow |
| New maximum | 30 mm | 7.5 mm | 450 N | Both elastic and permanent lengths increase |
| Partial unload | 20 mm | 7.5 mm | 250 N | The permanent set is retained |
| Zero tension | 7.5 mm | 7.5 mm | 0 N | Further shortening introduces slack |
| Reload to the earlier length | 10 mm | 7.5 mm | 50 N | The original 200 N response has disappeared |
| Previous maximum reached | 30 mm | 7.5 mm | 450 N | Additional extension resumes plastic flow |
| Immediately before rupture | 45 mm, limiting value | 15 mm, limiting value | 600 N | Separation removes this load path |

For the 30 mm maximum, $p=x-F_e/k=0.030-450/20{,}000=0.0075$ m. The same posture with 10 mm extension can now transmit 50 N where it once transmitted 200 N. If an animation shows the hand returning to its previous pose with the old grip force, some other state or support must have changed.

### Where the puller's work goes

The input work on first loading to 30 mm is the area under the force–extension curve,

$$
W=\tfrac12(300)(0.015)+
\tfrac12(300+450)(0.030-0.015)=7.875\ {\rm J}.
$$

Elastic unloading recovers $F_e^2/(2k)=5.0625$ J. The difference, 2.8125 J, is work that cannot be recovered by elastic unloading of the intact element. At the 45 mm limit the corresponding numbers are 15.75 J input, 9 J elastically recoverable and 6.75 J unrecovered by that unloading path.

A more detailed accounting follows from $dx=d(x-p)+dp$ during taut plastic loading,

$$
F_e\,dx=d\!\left(\tfrac12k(x-p)^2\right)+
(F_y+Hp)\,dp .
$$

If the model treats $Hp^2/2$ as stored hardening energy, the remaining irrecoverable part is $F_y p$. At 45 mm those contributions are 2.25 J and 4.50 J, respectively. This partition is an explicit constitutive choice. The force curve alone determines the work and the area recovered along the specified unloading path. It cannot tell how much of the remaining energy becomes heat, microscopic structural change or new surfaces.

The 9 J available in the elastic branch immediately before rupture is an **upper budget** for recoil from that branch. Assigning all 15.75 J to flying parts would return work that the intact spring had already lost or stored in other forms. Treating the rupture as instant removal without recoil can be appropriate for a heavily dissipative break if the energy loss is identified. The rupture threshold alone supplies no evidence for a specific recoil speed.

## 16.8 Damage can accumulate without another yield event

Three histories often look similar from a distance.

* **Plastic set.** After a large excursion the old resting length is lost. The element in §16.7 retains its initial elastic slope on reloading.
* **Damage.** Cracks, broken fibres or a weakening interface can reduce the load carried at the same elastic extension.
* **Cyclic deterioration.** A series of repeated loads can eventually cause failure, even when no individual peak crosses a chosen instantaneous break threshold.

These effects can coexist, but one response curve does not determine all three. In a simplified damage model, let $d$ vary from zero for the original stiffness to one for complete loss of the tensile path. At fixed $p$, define

$$
F_e=(1-d)ke,\qquad U_e=\tfrac12(1-d)ke^2,\qquad e=\max(0,x-p).
$$

This is an illustrative scalar degradation law. It follows the idea of stiffness loss used in [cohesive traction–separation models](https://docs.software.vt.edu/abaqusv2026/English/SIMACAEELMRefMap/simaelm-c-cohesivebehavior.htm). That source distinguishes damage initiation, subsequent evolution and eventual separation. History can enter through a maximum previously reached opening. A law depending only on maximum opening will not degrade during identical repeated cycles. A cycle-sensitive mechanism needs more history.

**Same force, different future.** At $x=10$ mm and $k=20{,}000$ N/m, a permanently extended path with $p=7.5$ mm and $d=0$ carries 50 N. An originally sized path with $p=0$ and $d=0.75$ also carries 50 N. The first becomes slack after shortening by 2.5 mm. The second remains taut until the full 10 mm is removed. Increasing extension to 12 mm gives 90 N in the first and 60 N in the second. A second observation distinguishes explanations that a single measured value could never separate.

A combined model must state whether yield is assessed from the remaining material's effective load $ke$ or the transmitted load $(1-d)ke$. For example, applying the original maximum-extension rule at $d=0.5$ would still initiate yielding at 15 mm, now with only 150 N of transmitted elastic force. Applying an unchanged 300 N limit to the transmitted force would instead delay that transition to 30 mm in a fresh, initially elastic element. This example assumes constant $d$ throughout the comparison. The choices encode different physical hypotheses.

### A separate illustration of accumulation under cycles

For a manufactured part, a first approximation to variable-amplitude fatigue is the Palmgren–Miner sum

$$
D_{\rm cyc}=\sum_i \frac{n_i}{N_i}.
$$

Here $n_i$ is the number of completed cycles in a specified loading class and $N_i$ the reference life under repeated cycles in that class. Each class needs a defined stress range and mean, material and testing conditions. For an invented prop, suppose 100 cycles in one class correspond to a reference life of 500 and 20 cycles in a second class correspond to a life of 100. The index is $100/500+20/100=0.40$. The conventional nominal crossing is one. A value of 0.40 has no direct interpretation as a 40% reduction in stiffness or a 40% probability of failure.

The linear sum gives exactly the same result in either loading order. It loses sequence effects and cannot capture all physical damage mechanisms. [MIT's fatigue notes](https://ocw.mit.edu/courses/3-91-mechanical-behavior-of-plastics-spring-2007/ee889472ac45a2049ccce27f914ca57c_24_fatigue.pdf#page=6) explain this limitation. A stationary 30 N hold does not generate a new loading cycle on every film frame. Temporary actuator fatigue, exposure to sustained loads and repeated mechanical cycles each require their own time variable and evidence.

## 16.9 Joint restraints, bone loads and local stress

### A drive, an end stop and a joint connection carry different loads

An ideal hinge permits rotation about one axis and supplies reactions along the five restrained relative directions. A motor may apply a separate torque about the free axis. A passive end stop can resist travel beyond the nominal range. Their capacities and failure modes are independent. See [joint constraints in chapter 3](03-simulation.md) and [PhysX joint types and limits](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/Joints.html).

For a simple upper stop at $q_{\max}$, a proposed one-sided restoring torque is

$$
\tau_{\rm stop}=
\begin{cases}
0,&q\le q_{\max},\\
-\max(0,k_q(q-q_{\max})+c_q\dot q),&q>q_{\max}.
\end{cases}
$$

Here $k_q$ is rotational stiffness in N m/rad and $c_q$ is damping in N m s/rad. This permits a finite overtravel as a model of compliance. With $k_q=30$, $c_q=1$, overtravel 0.05 rad and incoming angular speed 2 rad/s, the resisting moment is 3.5 N m. At the same angle after motion stops it falls to 1.5 N m. The stored energy is $\tfrac12(30)(0.05)^2=0.0375$ J. A failed stop could allow extra rotation while leaving the hinge aligned. A failed motor leaves the stop's reaction intact. A fractured pin can remove several restrictions at once.

A rigid mathematical joint can support large constraint reactions even when its active drive is weak. Conversely, a strong motor cannot transfer load through a disconnected mount. The internal force and moment reported for a joint also depend on which muscles, external forces and constraints the model includes. A scalar net joint torque is insufficient to determine load at an individual attachment. [OpenSim joint reaction analysis](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53089600)

### What an internal bending moment means

A **section cut** conceptually divides one segment into two pieces. Balance of the forces and moments on either piece determines the internal axial force, shear, bending and torsion the section transmits. Under dynamic loading, each piece's linear and angular momentum changes belong in those balances. When all attachment positions and loads are known, a beam approximation can translate section loads into nominal stresses. This adds information absent from a perfectly rigid skeletal transform.

For a homogeneous slender structural link under small elastic deflection, with axial tension $N$ positive and bending about a principal centroidal axis, superposition gives

$$
\sigma(y)=\frac{N}{A}-\frac{M y}{I_A},\qquad
I_A=\int_A y^2\,dA .
$$

Here $M$ is the bending moment, $A$ the cross-sectional area and $y$ the signed distance from the centroidal axis. The second moment of **area** $I_A$ is measured in m⁴. It differs from the mass moment of inertia in kg m² that controls angular acceleration. For a rectangle of width $b$ and depth $h$, integrating $b y^2$ between $-h/2$ and $h/2$ gives $I_A=bh^3/12$. [Illinois Mechanics Reference on combined axial loading and bending](https://mechref.engr.illinois.edu/sol/bending.html) · [Roylance, *Stresses in Beams*](https://eng.libretexts.org/Bookshelves/Mechanical_Engineering/Mechanics_of_Materials_%28Roylance%29/04%3A_Bending/4.02%3A_Stresses_in_Beams)

Take a fictional uniform rectangular strut in a mechanical figure, 20 mm wide and 10 mm deep. Suppose a section cut gives 200 N axial compression and 6 N m bending. These are assumed section loads, independently specified from the door example.

* Area is $2\times10^{-4}$ m². The uniform axial stress is −1 MPa.
* $I_A=1.6667\times10^{-9}$ m⁴. Bending contributes $\pm6(0.005)/I_A=\pm18$ MPa at the two extreme faces.
* The combined extreme normal stresses are +17 MPa and −19 MPa. A positive sign indicates tension.
* Halving the depth halves area and reduces $I_A$ by a factor of eight. The extreme distance also halves, so the bending contribution grows by a factor of four to 72 MPa. The new extreme values are +70 MPa and −74 MPa under the same section loads.

The calculation demonstrates geometry sensitivity. It includes no failure criterion and gives no biological prediction. Holes, attachments, local bearing, shear, torsion, buckling and impact may demand a different model. Real bone has heterogeneous structure, direction-dependent properties and complex fracture processes, as reviewed in [*Bone Mechanical Properties in Healthy and Diseased States*](https://pmc.ncbi.nlm.nih.gov/articles/PMC6053074/). An art rig that represents a bone as one homogeneous rigid shape cannot localise a fracture from joint torque alone.

### A concrete threshold policy for the fictional rig

The following choices turn the calculated loads into animation events. They are **invented properties of a mechanical figure for a test shot**, with no reference to human tissue strength. A different prop or character needs its own settings. Keep the decision trace visible from the affected part.

- **Joint stop.** Suppose the replaceable stop fails at a resisting moment magnitude of 3 N m. If total elastic plus viscous load is the chosen trigger, the 3.5 N m arrival above crosses the limit, although the later static 1.5 N m would be below it. If the chosen trigger measures only the elastic component it has yet to cross. Breaking the stop removes that restraint. It need not disable the pin, bearing or active motor.
- **Bone-like strut.** Assign the test section a tensile limit of 25 MPa and a compressive magnitude limit of 35 MPa. One simple maximum-stress rule uses $U=\max(0,\sigma_{\max}/25,-\sigma_{\min}/35)$ with both stresses entered in MPa. The original section gives $U=\max(17/25,19/35)=0.68$. The thin one gives $U=\max(70/25,74/35)=2.80$. At the first crossing of 1, trigger the selected seam. With a proportional load ramp from zero, the thin member reaches its threshold at $1/2.80=35.7\%$ of those final loads. Its calculated intact endpoint is hypothetical because the member has already broken.
- **Spring.** The §16.7 strap reaches the onset of irreversible stretch at 300 N and the rupture event at 600 N on the stated monotone envelope. A reading of 450 N means 75% of the rupture load but 150% of the initial yield load. A single “stress percent” would obscure the fact that permanent deformation has begun.
- **Muscle.** For a paralysis or drive-inhibition control set active excitation or force authority to zero, specifying whether existing activation decays or is instantly overridden. Leave the passive element attached. For complete rupture remove tensile transmission across the severed path. For a partial tear a scalar reduction of active capacity is one artistic approximation. If passive material also loses continuity or stiffness, key that separately and account for released energy. The same pose can now react differently to a pull.

For a generic indicator divide a **specific** measured load by its corresponding positive limit. Display units, signed direction, mode and averaging interval. Do not compare a force in newtons directly with a torque limit in N m, or infer stress in pascals without a section or contact area. An already failed part should display its disconnected state even after the measured load falls back to zero. If a broken member is unusable, exclude it from support and effort allocation, update dependent actuator attachments and let the remaining pieces obey the post-event model of §16.10.

### What counts as a fracture in an animation?

| Physical abstraction | How separation is selected | What the result can establish |
|---|---|---|
| Authored seam or breakable joint | A chosen event, reaction threshold or impulse limit removes the connection | Repeatable timing and redistribution among known pieces |
| Cohesive interface | Traction changes with opening and damage along candidate surfaces | A calibrated relationship among peak load, separation and area-specific fracture energy |
| Deforming material with evolving cracks | A stress or fracture model selects where material separates and how geometry splits | A model-dependent crack path and evolving topology, sensitive to mesh, material and loading |

A cohesive fracture energy for ideal monotone normal opening is $G_c=\int_0^{\delta_f}t_n(\delta)\,d\delta$, the area under the normal traction–separation curve. Traction has units N/m² and opening $\delta$ is in metres, giving J/m². For a uniform interface of area $A_s$, complete opening absorbs $A_sG_c$ under that law. A force threshold in newtons omits both the separation distance and participating area. The 600 N strap limit therefore cannot determine fracture energy by itself. [Abaqus cohesive behaviour and energy evolution](https://docs.software.vt.edu/abaqusv2026/English/SIMACAEELMRefMap/simaelm-c-cohesivebehavior.htm)

[O'Brien and Hodgins on brittle fracture](https://graphics.stanford.edu/courses/cs448-01-spring/papers/obrien.pdf) illustrate how stress-derived separation and geometry changes can produce cracks. [O'Brien, Bargteil and Hodgins on ductile fracture](https://graphics.berkeley.edu/papers/Obrien-GMA-2002-08/Obrien-GMA-2002-08.pdf) include plastic deformation before failure. A chosen seam is often the best fit when the artist cares about a particular silhouette or repeatable break. An emerging crack requires a spatial model, extra material assumptions and tests of sensitivity to resolution.

## 16.10 Keyframing condition and preserving physical accounting

An animator may want a condition change to occur on a particular story beat even if the simulated load would not cause it. That is a valid external input. The consequences depend on what the key changes.

| Artist's intention | Physical interpretation | Consequence worth checking |
|---|---|---|
| “The arm fades to half strength” | Change the active-force envelope over time | The command may saturate. Passive elasticity and the existing pose remain unless separately changed |
| “The strap stretches and stays long” | Increase the unloaded length or permit the plastic law to evolve | Tension drops at a fixed length. Elastic energy changes and later slack is visible |
| “The hinge wears loose” | Increase clearance or reduce passive stiffness | The arm can move through a larger free interval before meeting the stop |
| “The link fails on this beat” | Time an explicit separation, or change a threshold and allow the next crossing to decide the event | An authored separation can occur under zero load. A lowered threshold may still never be reached |
| “The character braces” | Raise opposing recruitment or alter feedback and stance | Net torque may be unchanged while available reserve decreases and support loads change |
| “The mechanism resets” | Replace, repair or reconnect elements and specify their initial strain and alignment | Reconnection across a gap or velocity mismatch may require work or an impulse |

### A key can inject or remove energy

For a taut elastic path with effective stiffness $\kappa=(1-d)k$ and elastic extension $e=L-L_0-p$, differentiation of $U=\kappa e^2/2$ gives

$$
\dot U=F_e\dot L-F_e(\dot L_0+\dot p)+\tfrac12 e^2\dot\kappa .
$$

The first term is the elastic power entering through the moving endpoints. The second accounts for active rest-length changes and permanent growth. The last is the change caused by stiffness variation, including damage. The formula assumes smooth evolution on a taut interval. At an instantaneous authored change, the difference between stored energies before and after the key is the relevant quantity. Damping and active fibre supply require separate accounting.

Consider the fresh 20,000 N/m element held at 10 mm extension. It carries 200 N and stores 1 J. With endpoints fixed, a stiffness reduction to 50% lowers tension to 100 N and energy to 0.5 J. The missing 0.5 J needs a place in the model, such as internal loss. Restoring stiffness at that same length supplies 0.5 J from an external or internal source. A different key that increases unloaded length by 5 mm also reduces tension to 100 N but leaves only 0.25 J. The same final force accompanies two distinct energy changes and different future force slopes. This is why a keyed condition must retain its mechanism and history.

### Crossing a threshold is a timed event

Consider the spring in §16.7 stretching uniformly from 42 mm to 48 mm in one 120 Hz interval. The 45 mm rupture occurs halfway through, 4.167 ms after the interval starts. The original tension grows from 570 N to 600 N and then drops to zero. Under this stipulated displacement history and fixed force direction, its tension impulse in the interval is

$$
J=\tfrac12(570+600)\left(\frac{1}{240}\right)
=2.4375\ {\rm N\,s}.
$$

An approximation holding 570 N for the full interval would deliver 4.75 N s. Suppressing the entire interval's force because the final state is broken would deliver zero. These differ even though all three interpretations agree that the path is broken at the end. For freely moving endpoints, acceleration changes after rupture and the remainder of the trajectory must reflect that new state. [Chapter 3](03-simulation.md) develops the need to separate smooth integration from discrete events.

The distinction is also important in transfer. [Blender's rigid-body constraints documentation](https://docs.blender.org/manual/en/5.0/physics/rigid_body/constraints/introduction.html) describes a breaking **impulse** threshold. [PhysX 5.4](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/Joints.html) describes thresholds for joint force and torque and detects breakage after the constraint solve. A constant 600 N for one full 120 Hz interval integrates to 5 N s. Over a 240 Hz interval it gives 2.5 N s. Those are examples of interval integration, with no universal equivalence to a host's breaking rule. The solver's accumulation window, peak handling and order of events matter.

### What happens to the pieces?

A finite change in force can change acceleration immediately. Velocity changes discontinuously only if an impulse or equivalent discontinuous model intervention is present. A sudden loss of constraint does not by itself justify a jump in position or an arbitrary kick.

For a rigid part separating into pieces with unchanged geometry at the event, let $\mathbf x_C,\mathbf v_C,\boldsymbol\omega$ denote the parent COM, velocity and angular velocity. If there is no additional separation impulse, the initial rigid motion inherited by fragment $i$ at centre $\mathbf x_i$ is

$$
\mathbf v_i=\mathbf v_C+\boldsymbol\omega\times(\mathbf x_i-\mathbf x_C),
\qquad \boldsymbol\omega_i=\boldsymbol\omega .
$$

With consistent masses and inertia, $\sum_i m_i(\mathbf x_i-\mathbf x_C)=0$ cancels the relative terms in total linear momentum. The [parallel-axis theorem](04-meshes.md) likewise combines each piece's spin and orbital contribution into the original angular momentum. A deforming body instead needs the local velocity field and consistent mass transfer. See [rigid point velocities](01-mechanics.md) and [OpenStax on momentum in fragmentation](https://openstax.org/books/university-physics-volume-1/pages/9-4-types-of-collisions).

For example, take two 1 kg pieces with centres 0.10 m to either side of a stationary COM along X, spinning together at 4 rad/s about Z. Their inherited centre velocities are $\pm0.40$ m/s along Y. Their combined translational kinetic energy is 0.16 J in addition to their individual rotational energies. Assigning both the parent's zero COM speed would erase that orbital motion. If stored elastic energy also drives separation, any added impulses must respect the remaining energy and momentum budget. Active external contacts can supply their own impulses and must be included in the chosen system boundary.

## 16.11 What should change in the animation?

A credible response follows the failed physical relation. In a weakened press, the elbow still has geometry and passive restraint. In a stretched tendon, shortening through the new slack interval may produce delayed tension. In a failed stop the joint can rotate farther. In a broken connection the two bodies may become independent, yet a second tendon, cable, fabric sleeve or the other hand can still link them. The skin and collision geometry must reflect whichever connections survive.

A useful review follows **the first instant of disagreement** between demand and capacity. At that time the condition history, pose, contact state, requested effort, actual delivered load, stored energy and available alternative actions should explain what happens next. Examples include a tool slipping after a grip runs out of force, a jumper losing launch speed before takeoff, a wing losing control authority on one side, or a bowed mechanical spring retaining a set after unloading. The same framework can produce qualitatively different movement because supports, available actuators and permitted responses differ.

The strongest checks are comparisons at the same pose after different histories. A fresh and rested actuator, a freshly strained and previously yielded spring, and an intact and separated joint can look identical in a still. A small disturbance, reload or second attempt exposes which state the animation actually retained. [Animator controls](19-controls.md) and [diagnostic graphs](20-graphs.md) extend this analysis to the decisions visible to an artist.
