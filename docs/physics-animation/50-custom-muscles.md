# 50 · Custom muscles, creatures and mechanisms

[Master guide](README.md) · [Physical rig](13-rig.md) · [Force distribution](15-demand.md) · [Quadruped crawl](17-locomotion.md) · [Representation limits](44-representation.md) · [Movement planner](48-muscle-planner.md)

**The independent planner should accept a user-defined mechanism.** A muscle can connect arbitrary physical segments, cross several joints, follow guides or oppose another muscle. A creature may have no limbs at all. What matters is the movement each actuator can physically produce, the constraints on that movement, and how its force responds to commands over time.

The [seven-muscle reach](49-planned-reach.md) is a test case. The number seven, the joint names, a horizontal hand, a one-second clock, constant moment arms and the particular activation filter are properties of that test. Keep all of them out of the definition of a rig.

There is research precedent for varied bodies and routes. [Geijtenbeek, van de Panne and van der Stappen, §§6.1–6.2](https://www.cs.ubc.ca/~van/papers/2013-TOG-MuscleBasedBipeds/2013-TOG-MuscleBasedBipeds.pdf#page=8) use muscle-based controllers on creatures including a long-necked biped and an ostrich. [Charles et al.](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2018.00061/full) study mouse hindlimb muscles during trotting. These works use specific physical models and control assumptions. Neither establishes automatic movement for an arbitrary imported mesh.

## 50.1 What is reusable?

| Layer | Common across assets | Supplied or calibrated per asset |
|---|---|---|
| Geometry | Compute positions, velocities, route lengths and derivatives | Body frames, joint axes, attachments, guides, moving obstacles |
| Mechanics | Balance inertia, loads, internal forces and external reactions | Mass distribution, passive response, actuator laws, gravity, water or air loads |
| Recruitment | Find admissible efforts that supply the required generalized forces | Available pull directions, maximum forces, rate limits, damage and controllable groups |
| Planning | Choose commands and permitted motion over time | Task markers, contacts, deadlines, tolerances and what the character is allowed to change |
| Verification | Replay the result and check bounds, event times and delivered motion | Accuracy targets, accepted approximations and destination rig |

An animator could specify the position of a paw at touchdown, tail curvature, the distance between two claw tips, a wing's orientation or the pressure on a lever. A point A and a point B are one kind of task. A snake moving through a narrow gap, for example, needs clearance along the entire body as well as a head target.

## 50.2 How an invented muscle acquires mechanical meaning

Let $q$ describe a pose, $v$ the independent velocity coordinates, and $\dot q=N(q)v$. There may be more pose entries than velocities when rotations use quaternions. An actuator with a smooth work-consistent tensile path has a scalar length $L_i(q)$ and tension $T_i\ge0$. With fixed guides in their body frames,

$$
\dot L_i=\frac{\partial L_i}{\partial q}N(q)v,\qquad
R_i=-N(q)^\mathsf T\nabla_q L_i,\qquad
Q_i=R_iT_i .
$$

The sign convention is positive pull against lengthening. The power identity is $v^\mathsf TQ_i=-T_i\dot L_i$. Rotational rows of $Q_i$ are moments in N m, translational rows are forces in N. For independent hinge angles $N=I$ and the familiar $R_{ji}=-\partial L_i/\partial q_j$ returns. [Sherman et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) derive the relevant tendon-excursion relationship, and [MuJoCo's transmission discussion](https://mujoco.readthedocs.io/en/stable/computation/index.html#transmission) illustrates the separation of transmission, activation and force generation. ActionFigure can implement those concepts independently.

### Calculate the effect of an arbitrary routed path

Place an origin, zero or more guides and an insertion on any physical bodies. For straight spans with world positions $p_0,\ldots,p_m$ and point velocities $\dot p_j=J_jv$, define $e_j=(p_{j+1}-p_j)/\lVert p_{j+1}-p_j\rVert$. Then

$$
L=\sum_{j=0}^{m-1}\lVert p_{j+1}-p_j\rVert,\qquad
\dot L=\sum_{j=0}^{m-1}e_j^\mathsf T(J_{j+1}-J_j)v,\qquad
R=\sum_{j=0}^{m-1}(J_j-J_{j+1})^\mathsf T e_j .
$$

This follows by differentiating each span length. For equal tension $T$ the start receives $Te_0$, the end receives $-Te_{m-1}$ and an intermediate guide receives $T(e_j-e_{j-1})$. These forces telescope to zero for the complete assembly. Ignoring the guide loads would lose the reaction on a vertebra or shell that redirects the muscle. Applying both the generalized force and all these individual forces would count the load twice.

- Attaching both ends to the same rigid plate with no outside guides leaves $L$ constant. Tension can load the plate internally but cannot articulate the rig.
- Crossing a pivot does not guarantee useful leverage. A line through the pivot can have zero moment arm there. A route can reverse its action across a pose.
- A wrap around a rounded surface needs tangent points and arc length. Test changes of wrap side, discontinuities and zero-length spans. A moving externally prescribed anchor contributes an additional $\partial L/\partial t$ and associated work.
- A frictionless continuous cable has a common tension under the ideal massless model. A branching tendon needs junction force balance, length compatibility and branch constitutive laws. Equal branch tension is generally unjustified. A frictional guide may sustain different tensions on each side.
- A common activation signal driving three separate fibres gives three physical tensions whose commands are linked. A single continuous tendon crossing three joints has one transmitted tension. These designs have different control freedom.

For ideal pulley and route conventions see [the spatial tendon specification](https://mujoco.readthedocs.io/en/stable/XMLreference.html#spatial-pulley). For distributed structures and the limits of straight segments see [Rao et al., tendon-driven continuum robots](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2020.630245/full).

## 50.3 Which custom elements can use the same inverse equation?

The common mechanical problem can be written

$$
M(q)\dot v+b(q,v)=
R(q)T+Q_{\rm passive}+Q_{\rm other}+Q_{\rm external}+J_c^\mathsf T\lambda .
$$

Here $b$ includes gravity and motion-dependent bias on the left. $Q_{\rm other}$ includes independently specified actuator types, for example a hinge motor. A passive element already contributing through a total tendon tension must not be counted twice. In a floating character the full equations include the root. A freely falling creature can change shape and orientation, but its internal muscles alone cannot change the trajectory of the whole body's centre of mass. Ground, wind, water, gravity and external attachments supply external loads.

| Custom element | What the planner can command | Law to solve |
|---|---|---|
| Muscle with the [chapter 48](48-muscle-planner.md) filter | Excitation | $u=a+\tau_a\dot a$ for the constant-time law, after solving the actual force relationship |
| Muscle with different rise and decay times | Excitation | Use the appropriate time constant on each branch and check switching conditions |
| Motorized cable or winch | Pull, current, speed or rest length depending on hardware | Cable route plus drum geometry, speed, power and slack constraints |
| Active spring | Rest length or stiffness if physically actuated | For a tension-only spring $T=k\max(0,L-L_0)$, a taut target implies $L_0=L-T/k$. Limit the rate and account for the actuator work |
| Passive ligament, fur, leaf or chain | No independent command | Solve passive response to moving attachments, gravity, collisions and fluid loads |
| Direct joint drive | Bounded torque or motor command | Use its torque-speed or servo model and joint axis |
| Damaged path | Whatever active or passive function survives | Loss of excitation, a torn tendon, a yielded strap and a severed attachment require different updates |

The exact activation inverse holds only for the specified differential law. A custom muscle can instead supply its state evolution $\dot z_i=f_i(z_i,u_i,L_i,\dot L_i)$ and output relation $T_i=g_i(z_i,u_i,L_i,\dot L_i)$, or implicit equations for these quantities. If the law is difficult to invert, solve its state and command histories jointly with the movement. See [De Groote et al.](https://rcnl.rice.edu/PDFs/abe2016.pdf) and [trajectory optimization](https://underactuated.mit.edu/trajopt.html).

## 50.4 Invent a three-joint tail and ask it to hold an S-bend

[Chapter 52](52-tail-layouts.md) extends this pose into eight timed bends and their returns, choosing a single layout that can perform them all.

Imagine a tail sweeping horizontally, fixed to a rigid base. The three yaw hinges have passive stiffnesses $(4,2,1)$ N m/rad about zero. Gravity supplies no moment about these vertical axes. Ignore other loads. A desired static curvature pattern is $q=(0.30,-0.30,0.30)^\mathsf T$ rad. At rest the required actuator moment is

$$
d=Kq=(1.20,-0.60,0.30)^\mathsf T\ {\rm N\,m}.
$$

Use ideal routed tendons with constant signed pulley radii at the hinges. Two opposing tendons each follow all three joints. Their columns are $r=(0.020,0.010,0.005)^\mathsf T$ m and $-r$. They produce

$$
RT=r(T_1-T_2).
$$

The first joint requires $T_1-T_2=60$ N. The second requires $-60$ N. The third requires $60$ N. There is no solution. Even arbitrarily strong muscles cannot hold the requested shape with these two routes alone. This is a failure of leverage, independent of activation timing.

**Edit the route.** Keep the opposing pair balanced. Add a path that passes on the opposite side of the middle pulley, with $r_3=(0.020,-0.010,0.005)^\mathsf T$ m. A tension of 60 N supplies exactly the required moment. For an illustrative ideal actuator $T_3=100a_3$ N, the steady activation is 60%. A series elastic muscle needs the length, preload and passive-force calculation in [§48.6](48-muscle-planner.md).

**What still cannot be controlled?** The three columns span only two independent moment directions. In both independent columns the third entry is one quarter of the first. A requested isolated tip moment $(0,0,0.30)$ N m still fails. An additional tip actuator, independent leverage or a permitted external support could fix that request. A single pull-only path may help in only one direction. Test both signs before promising full control.

For fixed pose and specified reactions, the actual instantaneous test is whether the required demand lies in

$$
\mathcal F(q,z)=\{R(q)T:\ T\text{ satisfies the current actuator bounds and coupling}\}.
$$

Full row rank alone ignores pull-only directions, load limits and activation history. Rank deficiency alone does not forbid a particular motion. Gravity, inertia, contacts and passive elasticity may produce the missing components. This static example proves the stated hold and its limits. A complete tail flick must additionally solve acceleration, stopping, self-contact, body reactions and timing.

## 50.5 A quadruped can change muscle activation without changing pose

Return to the 40 kg quadruped in [§17.9](17-locomotion.md). At the prepared centre-of-mass projection $(0.075,-0.045)$ m, the feet form a rectangle with front and rear coordinates $x=\pm0.40$ m and left and right coordinates $y=\pm0.18$ m. Order the limbs front left, front right, hind left, hind right. One load unit is $40(9.81)/32=12.2625$ N.

With all four paws touching, static balance allows the load distribution

$$
n=(w,19-w,12-w,1+w).
$$

Every member sums to 32, with 19 front units and 12 left units. Removing the hind-left foot requires $w=12$. Choose a different initial distribution $w=6$. Both are compatible with the same centre of mass. The task is to transfer support from $(6,13,6,7)$ to $(12,7,0,13)$ before lifting the paw.

| Paw | Starting ground force | Final ground force |
|---|---:|---:|
| Front left | 73.575 N | 147.150 N |
| Front right | 159.4125 N | 85.8375 N |
| Hind left | 73.575 N | 0 N |
| Hind right | 85.8375 N | 159.4125 N |

These are ground loads, not tendon forces. We deliberately idealize fixed geometry, point contacts, vertical reactions only and rigid legs with one independently controlled limiting joint per leg. Other joint reactions are assumed supportable. This isolates one phase of a crawl. For the whole-body conditions see [MIT on legged mechanics](https://underactuated.mit.edu/humanoids.html) and [Orsolino et al. on actuation-aware support](https://arxiv.org/abs/1903.07999).

### Convert support loads to commands

Keep the 0.12 m ground-force lever and 25 N m net positive moment limit of chapter 17. Choose a custom direct tension law $T_i=650a_i$ N with an effectively rigid transmission, a 0.04 m muscle moment arm and a fixed opposing preload of 25 N through the same leverage. Thus the maximum net positive moment is $0.04(650-25)=25$ N m. This model deliberately differs from the compliant arm. For the chosen held posture,

$$
0.04(650a_i-25)=0.12(12.2625)n_i,\qquad
a_i=\frac{25+36.7875 n_i}{650}.
$$

The hind-left actuator starts at 37.804% activation. When the foot is unloaded the actuator still needs 3.846% activation to balance its antagonist. Unloading a contact and relaxing a muscle completely are different actions.

Use the same first-order activation law with $\tau=0.040$ s. For duration $D$, choose $r=t/D$, progress $s=3r^2-2r^3$, $n=n_0+\Delta n\,s$ and $\Delta n=(6,-6,-6,6)$. This gives the exact excitation on all four paths,

$$
u_i=\frac{25+36.7875[n_{0,i}+\Delta n_i H(r)]}{650},\qquad
H(r)=3r^2-2r^3+\frac{6\tau}{D}r(1-r).
$$

The body can stay still as these internal loads redistribute under the idealized rigid contact model. Foot pressure and muscle state carry information that a pose graph cannot show.

### Which deadlines pass?

Put $c=\tau/D$. Differentiating $H$ gives $6[r(1-r)+c(1-2r)]$. The interior maximum occurs at

$$
r_*=\frac{1-2c+\sqrt{1+4c^2}}{2}.
$$

For the decreasing hind-left channel this is its minimum command. The other three must be checked as well.

| Transfer time | Smallest hind-left command | Largest command among four | Result for this cubic curve |
|---|---:|---:|---|
| 200 ms | 0.70% | 80.57% | Fits the command limits |
| 150 ms | −1.32% | 82.58% | Cannot relax fast enough for the requested curve |
| 100 ms | −6.14% | 87.41% | Cannot follow the curve |

For 150 ms, $r_*=0.8$ and the violation occurs at 120 ms. The lower command bound becomes active at approximately 178.23 ms for this family of cubic transfers. If just the initial and final loads and the duration are locked, there is still another option.

![Two load transfers for the hind-left paw. The cubic profile requires negative excitation. A constant admissible command reaches the same final activation.](figures/paw-unload.svg)

### Meet the same 150 ms deadline with another timing law

Let $a_0,a_f$ be the four required initial and final activations and $\alpha=e^{-D/\tau}$. Hold the following vector throughout the transfer,

$$
u=\frac{a_f-\alpha a_0}{1-\alpha}
=(0.725794,\ 0.426456,\ 0.030283,\ 0.782390)^\mathsf T.
$$

The exact filter solution then gives $a(t)=a_0+(a_f-a_0)(1-e^{-t/\tau})/(1-e^{-D/\tau})$. All four loads share that same progress function, so their sum and both balance moments are preserved throughout. At 150 ms switch to the four holding commands $u=a_f$. The hind-left normal force is now zero. Only then begin the swing calculation. The alternative uses bounded command jumps. A rate-limited asset would need another plan.

For this specific filter, initial state and fixed preload, the fastest possible hind-left relaxation takes

$$
D_{\min}=0.040\ln\left(\frac{25+6(36.7875)}{25}\right)
=0.09141\ {\rm s}.
$$

The other three constant commands at this limit are also admissible. Thus 91.41 ms is the limiting duration for this simplified transfer when command jumps are allowed. It is not a gait-speed limit or the swing time. Different response times per limb would also remove the guarantee of a common load progression under constant commands.

The distinction is useful for an artist. If the desired 150 ms pressure curve is mandatory, report the conflict. If only the lift time matters, offer the alternative pressure history. With deformable feet, a moving centre of mass, changing ground slope, friction limits or series elasticity, solve the coupled body, support and actuator equations again.

## 50.6 Other mechanisms and the limits of a skeleton

| Asset | What the planner is asked to do | What the rig needs beyond a line of bones |
|---|---|---|
| Winged creature | Open a folded wing, then generate lift | Tendon routing and stops for deployment. Flight also requires aerodynamic force, power and body momentum |
| Six-legged carrier | Cross a step while protecting a damaged leg | Candidate footholds, foot clearance, support forces and permitted joint loads. The number of feet in stance is insufficient |
| Jaw with two moving halves | Close on a prop without crushing it | Two moving surfaces, force limits, contact and a grip target. After contact the permitted closing distance changes |
| Robotic gripper with one cable | Close several fingers using one winch | Shared length, routing, possible differential mechanism, motor constraints and fingertip contacts. Independent angle commands may be impossible |
| Snake or swimming creature | Travel while a wave moves down its body | Segment bending plus external frictional or fluid interaction. Internal bending alone does not specify propulsion |
| Flexible tentacle | Bend, extend, narrow and twist | Axial strain, material frames, shear or volume coupling and possibly a continuum model |
| Cape or loose tail fur | Follow moving anchors and wind | Passive dynamics, collision and aerodynamic loads. There may be zero active controls on the secondary structure |

For a simple volume-preserving cylindrical segment, $V=\pi r^2 L$. Lengthening to $1.44L$ at fixed volume requires radius $r/1.2$. A fixed-length hinge chain with unchanged cross-section cannot reproduce this deformation simply by adjusting muscle commands. A richer reduced model can include extension and radial deformation. See [Kier and Smith on muscular hydrostats](https://onlinelibrary.wiley.com/doi/10.1111/j.1096-3642.1985.tb01178.x) and [the octopus-inspired control study](https://arxiv.org/abs/2304.08413). [Chapters 44](44-representation.md) and [45](45-changing-objects.md) examine other representation failures.

## 50.7 What an animator should be able to author and test

1. **Pick the physical bodies.** Identify rigid segments, joints, local axes, inertia and permitted root motion. Rendering helpers, twist bones and skin weights are separate. A physically active route can span bodies in different branches.
2. **Draw an actuator.** Pick attachments in local body frames, optional guides, wrap shapes, side preferences and any attachment to the world. Inspect signed moment arms throughout the usable range. Preview the reaction on every moving guide.
3. **Choose its response.** Select active pull, adjustable rest length, motor, passive spring or another supported law. Set capacity, response time, stroke, damping, preload, slack, force-speed limits and what survives failure. Define whether multiple paths share an excitation signal, a tension or a length constraint.
4. **Specify the performance.** Choose a marker, orientation, force, contact, shape or clearance objective, and which times or curves are locked. Make coincident support changes explicit.
5. **Test the rig before optimizing.** Perturb each available joint and verify route length derivatives and signs. Check virtual work, inactive paths, leverage near zero, feasible positive and negative moments, joint limits, steady holds and self-collision. For a route wholly internal to the creature, confirm that isolated actuation creates no net external force or moment.
6. **Plan and replay.** Check the earliest violated bound and the exact affected path, time and support. Distinguish a missing force direction, a capacity failure, a timing failure and an unresolved numerical search. Use the [planner](48-muscle-planner.md) to revisit only authorized choices.
7. **Verify delivery.** Standalone and [Blender](28-blender-host.md) should preserve physical paths and command history in the editable source. [Godot and Unreal](29-game-hosts.md) can receive a compatible baked skeleton. Live actuation additionally needs the physical rig, controller and current internal state. A bone-only clip cannot reconstruct unique internal tensions.

**Proposed design decision.** Keep the core independent of species and bone names. Build presets for common animals, machinery and secondary motion. Expose the routing, physical laws, task choices and validation results underneath every preset. A user can invent a new layout without changing the planner if its state, forces and constraints are expressible by the supported models. A genuinely new material or actuation law needs an additional physical model and verification.
