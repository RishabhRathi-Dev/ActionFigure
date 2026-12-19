# 44 · Can every object be reduced to bodies, bones, joints, springs, constraints and forces?

[Master design](README.md) · [Mesh reduction](04-meshes.md) · [Physical skeleton](13-rig.md) · [Materials](41-springs.md) · [Independent solver](43-own-solver.md) · [Fluids, fracture and delivery](45-changing-objects.md)

**No single finite skeleton predicts every physical object. A common mechanical framework is nevertheless a sound foundation for ActionFigure.** The distinction matters when deciding what to build. A bone can carry a transform. A joint permits some relative motion. A spring supplies a particular restoring force. None of those choices tells us whether the contents of a cup are moving, which side of a crease is preferred, or whether a cable is twisted. Some omissions require one extra angle. Others require a changing set of contacts, a continuum field or new surfaces.

Start with the smallest model that can answer the animator's question. Test it using an intervention that would reveal what the reduction has discarded. This chapter develops that test mechanically. [Chapter 45](45-changing-objects.md) follows one container from rigid transport to sloshing, pouring and fracture, then translates the analysis into a solver and export decision.

## 44.1 What would count as representing an object?

An animator says “simulate this metal ruler.” A ruler sliding down a desk, bending over the edge, vibrating after release, yielding under overload and breaking at an unknown location are five different specifications for the very same mesh.

| Required result | Model that might suffice | First revealing change |
|---|---|---|
| Display the approved shape at one frame | One mesh | Ask for a second pose |
| Reproduce the recorded bending motion | Fitted bone transforms or vertex samples | Apply a new load |
| Predict the path of the ruler's centre | Rigid body if deformation does not materially affect forces | Strike it off centre or flex it against an obstacle |
| Predict bending and vibration | Calibrated beam, rod or reduced vibration modes | Change the grip position or excite a higher frequency |
| Predict permanent set | Material history and a yield rule | Unload and reload |
| Predict crack path, new fragments and exposed surfaces | A fracture model, evolving connectivity and new geometry | Start the crack somewhere outside a prepared seam |

There are three independent tests.

1. **Representation.** Does the state admit all the configurations and histories that change the answer? A rigid bar always preserves the separation of two marks attached to it.
2. **Prediction.** Are the equations, parameters, boundary conditions and starting state sufficient to choose the correct next response? A freely bending chain admits many poses. Its shape under a load depends on bending stiffness, mass, supports and other effects.
3. **Delivery.** Can the destination reconstruct the approved result? A solver can predict a genuine tear that the original rig cannot express. A beautiful bone bake can also come from an incorrect physical calculation.

State what must agree, over which loads, poses, contacts, time interval and viewing conditions. Set separate tolerances for marker motion, contact timing, forces, failure decisions and export. An animation proxy can pass a silhouette test while failing a grip-load test. [Chapters 31](31-validation.md) and [38](38-consistency.md) describe how to separate these measurements.

## 44.2 Define exactly what our six ingredients mean

| Ingredient | Mechanical meaning | Easy mistake |
|---|---|---|
| Body | A physical mass element. A rigid one has a pose, momentum and inertia. A point mass can carry translation alone | Taking the visible mesh origin for the centre of mass |
| Bone | A named frame in a transform hierarchy used for authoring or deformation | Giving every helper, twist or control bone a new physical mass |
| Joint | A relationship restricting the relative motion of frames, possibly with actuation and stops | Treating a parent–child link in a file as evidence of a physical hinge |
| Spring | A law that stores energy under displacement. It may act on a length, angle or other generalized strain | Treating stiffness as strength, damping, actuator capacity or fracture resistance |
| Constraint | A relation among positions, velocities or other variables, with reactions determined along with motion | Adding a pin without identifying the support supplying the reaction |
| Force or torque | The mechanical action of an interaction, with units, direction, point and duration | Supplying an arbitrary force that generates the desired motion without a physical source or equal reaction where required |

A rigid body can drive several bones. A cloth surface might be solved with thousands of points and displayed through a few dozen bones. Two finger bones can act on the same prop. An inflatable object needs a relation involving its entire enclosed volume. None of these requires the physical system and the skeletal hierarchy to have identical connectivity.

### A common equation and its limits

For a fixed mechanical structure between events, use generalized configuration $q$, velocity $v$, internal state $z$, input $u$ and time $t$. A useful form is

$$
\dot q=N(q)v,\qquad
M(q)\dot v+b(q,v)=
\tau_{\rm act}(q,v,z,u)+\tau_{\rm mat}(q,v,z)+\tau_{\rm ext}
+J(q)^{\mathsf T}\lambda .
$$

$N$ maps velocities to configuration rates, which can differ in dimension for orientation coordinates. $M$ represents inertia. Here $b$ includes gravity and velocity-dependent terms on the left. The right side contains active drives, internal material response, applied loads and constraint reactions. Physical efforts can include forces and torques in their respective coordinates. Smooth internal variables also need an evolution rule $\dot z=g(q,v,z,u,t)$. At an impact or break, update velocity, history or connectivity by the relevant event law. See [MIT's multibody mechanics](https://underactuated.mit.edu/multibody.html), [MuJoCo's convention](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) and [the proposed step](27-solver.md).

An ideal unilateral support with nonnegative gap $d$ and compressive reaction $\lambda_n$ satisfies $d\ge0$, $\lambda_n\ge0$, $d\lambda_n=0$. These three relations alone leave friction, impact restitution, time stepping and load sharing unresolved. A compliant support makes a different choice about compression and force. Agreement on the symbol “constraint” is insufficient.

A particularly useful extension of a spring is to specify an energy in a deformation measure $C(q)$. For independent scalar coordinates where $v=\dot q$,

$$
U(q)=\tfrac12 k\big(C(q)-C_0\big)^2,
\qquad
Q=-\nabla_q U=-k(C-C_0)\nabla_q C .
$$

The last equality follows by differentiation. Equivalently require mechanical power $Q^{\mathsf T}v=-\dot U$ for a fixed conservative law and use the appropriate velocity mapping for rotations. This explains why distance, bending and volume penalties can share infrastructure. The coefficient has units of energy divided by the square of the chosen measure. A length stiffness in N/m cannot be copied unchanged to an angle or volume. [XPBD](https://mmacklin.com/xpbd.pdf) gives one family of compliant constraints. [Discrete Shells](https://www.multires.caltech.edu/pubs/ds.pdf) provides a concrete example of material energies tied to geometry.

The limitation is that a force symbol leaves the hardest work unspecified. A fluid solver could determine a pressure field and integrate its traction on a hand. The arm solver sees the resulting wrench. It still took a fluid model to predict that wrench. Similarly, a damped, actively driven or plastically deforming element generally requires more than a fixed potential of its visible configuration.

### Why arbitrary force functions make “anything is possible” an empty claim

Given a smooth desired trajectory, substitute its acceleration into the equations and call the unbalanced residual a new external drive. Wherever arbitrary generalized inputs are allowed, this construction can force that trajectory. It has assumed a source for every missing effort. A free character in flight cannot change the ballistic trajectory of its total centre of mass merely by commanding its internal joints. Internal forces cancel in the whole-system momentum balance. The character can reposition its hands relative to that centre. For a new centre-of-mass trajectory it needs a suitable external interaction or mass exchange. See [OpenStax on conservation of linear momentum](https://openstax.org/books/university-physics-volume-1/pages/9-3-conservation-of-linear-momentum) and [whole-body movement](11-characters.md).

## 44.3 A test that can disprove a proposed reduction

Let $X$ be the complete state of the chosen reference model, $R(X)$ its reduced description, $u$ the same future input history and $Y(X,u)$ an outcome we care about. Suppose two reference states satisfy

$$
R(X_1)=R(X_2),\qquad Y(X_1,u)\ne Y(X_2,u).
$$

A deterministic solver using only $R(X)$ and $u$ must give the same prediction $\hat Y$ for both. By the triangle inequality,

$$
\max\big(\lVert\hat Y-Y_1\rVert,\lVert\hat Y-Y_2\rVert\big)
\ge \tfrac12\lVert Y_1-Y_2\rVert.
$$

If the required tolerance is smaller, at least one case must fail. This is a direct deduction. It assumes the same model parameters and observations reach the solver in both cases. If additional measurements reveal the difference, they belong in the input. For a binary decision such as rupture, two different correct outcomes at the same reduced input also rule out a guaranteed deterministic classification. A distribution can express uncertainty but cannot identify which history occurred without evidence.

**An existing counterexample.** In [the hardening strap](41-springs.md), use the same material and set total extension to 10 mm with zero velocity. A fresh strap carries 200 N. The same strap after reaching 30 mm carries 50 N. A solver seeing only current length and speed has a worst-case error of at least 75 N on these two trials. Saving permanent set repairs this omission for that material law. More solver iterations cannot recover an unrecorded history.

This gives a repeatable review procedure. Hold every proposed input fixed. Change one omitted physical fact. Ask whether the next required observation changes beyond tolerance. If so, add the fact, accept a narrower operating range, or withdraw that prediction.

## 44.4 A hammer, a character and a machine

**Hammer.** A rigid model maps every body marker $r_i$ to $p_i=x+Rr_i$, where $R$ is a rotation. Therefore $\lVert p_i-p_j\rVert=\lVert r_i-r_j\rVert$. One physical body is exact for this idealization. It may drive any number of visual markers, and its mesh needs no deforming skeleton. For a freely thrown hammer, external wrench, initial state, mass, centre of mass and inertia determine its rigid motion. A collision adds geometry and a contact law. [Chapter 10](10-case-study.md) works through a spinning prop.

Suppose two marks 0.40 m apart must become 0.39 m apart in a close-up as the handle flexes or compresses. If a rigid approximation places both within $\epsilon$ of their desired positions, their distance can differ by at most $2\epsilon$. At least one marker must miss by 5 mm or more. A 2 mm close-up requirement therefore rejects one rigid body even when its centre follows the right path. The remedy might be a two-piece flexible joint, an articulated beam, or a surface correction if the deformation has negligible reaction.

**Human arm and quadruped.** Rigid segments are a useful reduction for lever arms, supports and load transfer. Include a floating base when whole-body reaction matters. An active system also needs effort limits, activation, routing and state. Bone weights indicate how the skin follows a pose. They say nothing about the maximum elbow moment. In [the four-foot support example](43-own-solver.md), total weight and moment balance leave one load-sharing freedom. Leg compliance supplies missing information. A passive support test can predict which foot unloads first, while a voluntary step needs a controller to choose which foot should lift.

**Scissors, a bicycle and a two-handed prop.** Scissors can use two rigid bodies and a hinge to reproduce opening. Cutting the paper requires a separate material and separation law. A bicycle linkage or two arms gripping a bar can close a loop. A skeletal tree alone has only one parent per child. Model one shared bar and two grip constraints, solve the coupled reactions, then map the resulting poses to the display hierarchy. A second copy of the bar attached to the other wrist loses the mutual load. This is a limitation of the tree, not of general joint constraints. See [constrained dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-7-constrained-dynamics/) and [the two-handed catch](43-own-solver.md).

## 44.5 Rope, hair and a vibrating string

A chain of small bodies is useful for a tail, ponytail or hanging rope. Which variables must its links retain?

### A straight cable can be twisted

Paint a stripe on a straight cylindrical cable, fix one end and rotate the other about the centreline. The centreline samples and every distance between those samples can stay unchanged. A model containing only those points assigns the same state to an untwisted and twisted cable. The stripe orientation and transmitted torque can differ.

A rod can attach an orientation frame to each cross-section, or carry a material twist angle relative to a transported reference frame. For an illustrative straight torsion test, a stiffness of 0.30 N m/rad under an end rotation of $\pi/2$ rad gives a moment magnitude $0.30\pi/2\approx0.471$ N m and stored energy $\tfrac12(0.30)(\pi/2)^2\approx0.370$ J. These follow from a chosen linear angular spring. A full rod must separate bending of the centreline from twist of material around it. [Bergou et al., Discrete Elastic Rods](https://www.cs.columbia.edu/cg/rods/) treat this coupling, including inextensibility and interaction with rigid bodies.

Appropriate joint orientations can carry this information. A bone that points along its segment still needs a roll convention. If a knot matters, add thickness, self-contact, friction and a means of preventing segment crossings. Preserving each segment length alone provides none of these.

### Can we simply add enough smaller bones?

Consider an ideal taut string of length $L$ fixed at both ends, linear mass density $\mu$, constant tension $T$ and one small transverse displacement. Ignore damping and bending resistance. The continuum wave speed is $c=\sqrt{T/\mu}$ and frequencies are $f_n=nc/(2L)$ for positive integer mode index $n$. See [OpenStax on wave speed](https://openstax.org/books/university-physics-volume-1/pages/16-3-wave-speed-on-a-stretched-string), [standing waves](https://openstax.org/books/university-physics-volume-1/pages/16-6-standing-waves-and-resonance) and [MIT on the wave equation](https://ocw.mit.edu/courses/8-03sc-physics-iii-vibrations-and-waves-fall-2016/e4278fad9bdd90bc05f163fd7f670f65_MIT8_03SCF16_Lec9.pdf).

Divide the string into $N$ equal intervals of length $a=L/N$ with $N-1$ free interior nodes. Give each interior node the mass $\mu a$. At small angles the transverse tension difference is tension times the difference of the two slopes, so

$$
\mu a\ddot y_i=\frac{T}{a}(y_{i+1}-2y_i+y_{i-1}).
$$

Substitute a standing wave $y_i=A\sin(n\pi i/N)\cos(\omega_n t)$. The sine addition formula changes the second difference into $-4\sin^2(n\pi/(2N))y_i$. Therefore

$$
\omega_n^{\rm chain}=\frac{2c}{a}\sin\left(\frac{n\pi}{2N}\right),\qquad
\frac{f_n^{\rm chain}}{f_n^{\rm continuum}}
=\frac{\sin(n\pi/(2N))}{n\pi/(2N)},\quad 1\le n<N.
$$

Choose $L=1$ m, $T=16$ N and $\mu=0.010$ kg/m, hence $c=40$ m/s. This predicts the following frequencies **before** time integration, rendering or baking introduces additional error.

| Intervals | First mode, target 20 Hz | Fourth mode, target 80 Hz | Fourth-mode error |
|---:|---:|---:|---:|
| 8 | 19.872 Hz | 72.025 Hz | 9.97% low |
| 16 | 19.968 Hz | 77.960 Hz | 2.55% low |
| 32 | 19.992 Hz | 79.487 Hz | 0.64% low |

An eight-interval chain passes a 1% first-mode test and fails the fourth-mode test. A mode with $n=N$ has zero displacement at every sampled node even while the continuous string moves between them. Increasing the time-step frequency cannot reveal that missing spatial mode. A finite, smooth, linearized mechanical rig with finitely many state variables has only finitely many independent vibration modes. This ideal continuum has infinitely many. A finite rig can still be excellent over a declared frequency range.

There is an independent delivery limit. At 60 samples per second the signals $\cos(2\pi\,80 t)$ and $\cos(2\pi\,20 t)$ coincide at every $t=j/60$ for integer $j$. No interpolator supplied with those samples alone can tell which was intended. Decide whether to increase the delivered sampling rate, filter the vibration, supply another effect or accept the appearance. A more accurate simulation alone does not fix playback.

The same refinement principle applies to a straight axial spring split into $N$ identical segments in series. Each carries the same force $F$. Their total extension is $NF/k_{\rm segment}$. To preserve original stiffness $k$, choose $k_{\rm segment}=Nk$ and distribute the original mass. Duplicating the old stiffness on every smaller spring makes the object $N$ times more compliant. This scaling concerns equal axial elements. Bending, damping, strength and contact radius require their own physical interpretation.

## 44.6 Clothing and a sheet folded the wrong way

**First failure, in-plane shear.** Take four 0.10 m perimeter springs in a square with freely rotating corners and no preload. Shift the top edge horizontally by 0.010 m while reducing the height to $\sqrt{0.10^2-0.010^2}=0.099499$ m. Every perimeter spring remains exactly at its original length. Even arbitrarily stiff edges store zero stretch energy during this change. A diagonal or shear energy can resist the change of angle. The desired resistance depends on the actual fabric. [Baraff and Witkin](https://graphics.stanford.edu/courses/cs448-01-spring/papers/baraff2.pdf) separate stretch, shear and bending.

**Second failure, out-of-plane bending.** Two triangles sharing an edge can hinge around that edge with all five triangle edge lengths unchanged. A triangle mesh can therefore preserve edge lengths while folding much more freely than the intended material. A crease or shell needs a bending model.

### Would a spring between every pair of corners solve it?

Let triangles $ABC$ and $ABD$ meet along the horizontal edge $AB$. In metres, take

$$
A=(-0.05,0,0),\quad B=(0.05,0,0),\quad
C=(0,L,0),\quad D=(0,-L\cos\theta,L\sin\theta),\qquad L=0.10.
$$

At $\theta=0$ the sheet is flat. The five original distances are fixed. The sixth obeys

$$
\lVert C-D\rVert^2=L^2(1+\cos\theta)^2+L^2\sin^2\theta
=2L^2(1+\cos\theta).
$$

At either $+30^\circ$ or $-30^\circ$ this last distance is about 0.19319 m. **Every pairwise distance agrees.** Any energy depending solely on those six distances, with identical internal history, assigns the same value to both poses. Even a nonlinear distance law cannot embed a preference for one of these mirror folds. At flat, the derivative of the sixth distance with respect to fold angle is zero. A finite tension in that diagonal has no initial generalized moment to choose a side. An asymmetric external load could choose a side, but that would still leave out the material's preferred crease.

For an ideal pre-creased hinge, define a consistently signed angle using the ordered faces and common edge. Choose $\theta_0=+30^\circ$ and $\kappa=0.20$ N m/rad. On the specified angle branch, in radians,

$$
U_b=\tfrac12\kappa(\theta-\theta_0)^2,\qquad
\tau_b=-\kappa(\theta-\theta_0).
$$

| Fold | Energy | Restoring moment |
|---|---:|---:|
| +30° | 0 J | 0 N m |
| Flat | 0.02742 J | +0.10472 N m |
| −30° | 0.10966 J | +0.20944 N m |

A signed angular spring repairs the ambiguity. This is a success for the broader joint-and-spring proposal and a counterexample to universal distance springs. [Grinspun et al., Discrete Shells](https://www.multires.caltech.edu/pubs/ds.pdf) discuss the sign issue and rest curvature. The chosen hinge is one physical crease. Applying an identical angular stiffness to every edge at every mesh resolution does not generally preserve a sheet's bending behaviour.

**What this means for clothes made of small bones.** A row of bones can approximate a hem. A jacket needs neighbouring regions to interact across the sheet. Add directional stretch, shear, bending, seams, thickness and collision where the shot requires them. A sleeve trapped between an arm and torso needs contact on both sides. Smaller skin weights cannot stop it crossing the torso. [Bridson et al. on cloth contact](https://graphics.stanford.edu/papers/cloth-sig02/cloth.pdf) and [the earlier rig proposal](13-rig.md) explain the respective collision and display roles.

## 44.7 A rubber block, a sponge and a jelly prop

A surface may move convincingly under a few bones while its interior would have to disappear. Let $\ell$ be the original side length of a cube. Compress its height uniformly to $0.8\ell$ without changing its width or depth. The volume ratio is 0.8. A porous compressible foam may permit substantial compression under some loads. An ideal incompressible solid would reject this deformation.

If lateral expansion is homogeneous and equal in both directions with free sides, volume conservation requires $0.8s^2=1$. Therefore $s=1/\sqrt{0.8}\approx1.11803$. A 100 mm cube becomes about 111.80 mm wide and deep when reduced to 80 mm tall under these assumptions. A different boundary condition changes the shape. This calculation alone says nothing about the force needed.

### Why adding a volume constraint is insufficient

For an affine material element, let $F$ map its rest edges to current edges and $J=\det F$ be the local volume ratio, as derived in [chapter 4](04-meshes.md). Consider simple shear

$$
F=\begin{bmatrix}1&\gamma&0\\0&1&0\\0&0&1\end{bmatrix}.
$$

For every $\gamma$, $J=1$. With $\gamma=0.3$, the top of a 100 mm cube moves sideways by 30 mm. An energy depending only on the change of volume remains unchanged. A shear-resistant rubber needs a response to shape change as well. A rigid rotation also preserves volume but should leave the energy of an unstressed isotropic solid unchanged. A deformation measure such as $F^\mathsf{T}F$ distinguishes the two here. For a rigid rotation it is the identity. For the shear its off-diagonal entries include $\gamma$.

A single global volume check is weaker still. Two initially equal cells with volume ratios 0.5 and 1.5 give the original total volume while each violates local incompressibility. Check element volumes and prohibit invalid inversion independently. [O'Brien and Hodgins](https://graphics.stanford.edu/courses/cs448-01-spring/papers/obrien.pdf) provide a volumetric deformation and fracture treatment. [XPBD](https://mmacklin.com/xpbd.pdf) illustrates solving different deformation measures with separate compliances.

**Choice for ActionFigure.** A stylized squash under direction can use scale, helper bones or corrective shapes. Predicting local compression, reaction on a finger or stress near a cavity needs a calibrated volume or reduced deformable model. A sufficiently rich particle network with suitable multi-point laws can implement one. The word “spring” alone does not select the material, establish its convergence or ensure physical stress.

## 44.8 What the first collection of examples establishes

| Failure | Does adding more of the same bones or springs fix it? | Minimum change worth testing |
|---|---|---|
| Missing high-frequency string mode | Often, over a finite target band, with proper rescaling | Refine the spatial model and independently verify sampling |
| Twisted straight cable | More centreline samples still miss pure twist | Add cross-section orientation or twist state |
| Wrong preferred fold direction | Even all six pairwise distances are ambiguous | Add signed bending with a rest angle |
| Loaded spring returns with wrong force | Extra spatial samples cannot recover history | Retain plastic or other required internal state |
| Correct volume but incorrect shear | More volume-only cells still admit homogeneous shear | Add a shape-sensitive material response |
| Closed two-hand grip | More independent tree branches do not impose a shared bar | Add closure constraints and mutual reactions |

**A shot to test in all three destinations.** Bake both 30° folds as separate poses. In the source crease frame, point D must be 50 mm above the original plane in one pose and 50 mm below it in the other. In a second take, rotate the straight cable and check a marker displaced from its axis. Evaluate the [Blender Action](28-blender-host.md) and the [Godot and Unreal imports](32-baked-animation.md) after converting all markers back into the same oriented comparison frame. A distance-only report would accept the mirrored crease. A centreline-only report would accept the lost twist. These are proposed checks on evaluated output.

The six ingredients remain useful across every row. The decisive questions are what they connect, which quantities their laws depend on and what history they remember. [Chapter 45](45-changing-objects.md) tests the harder cases where even the set of neighbours, amount of material, visible surface or physical phase changes.
