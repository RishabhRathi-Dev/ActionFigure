# 13 · From a mesh to a body that can act

[Master design](README.md) · [Mass, skinning and cloth equations](04-meshes.md) · [Worked arm](14-arm.md) · [Physical conditions](16-condition.md)

**Design decision.** Accept the skeleton as the animator's working representation for articulated motion. Let the animation engine deform the skin from the resulting bone poses. Give the physics model its own bodies, joints, loads and state. An animator can work on a hand, a paw, a tail or the tip of a crane using the same idea of a moving marker. The mechanics depend on the connections under that marker.

## 13.1 What survives reduction?

Imagine two visually identical figures. One is a hollow display mannequin with loose hinges. The other has motors and a heavy battery in its chest. The same bind pose and vertex weights can describe both. Release them from the same stance. Their centres of mass, ability to resist gravity and available work differ. No calculation on the skin weights alone can distinguish them. This is an example of the [identification problem in chapter 9](09-design.md).

Retain a degree of freedom when eliminating it would change a decision the shot must make. Examples include elbow flexion for reach, forearm twist for tool orientation, a heel pivot for takeoff and a shoulder strap for a hanging load. A painted crease or corrective elbow bulge usually belongs in the renderer. A heavy swinging backpack belongs in dynamics. The first test is whether removing its inertia, contact or deformation changes the endpoint, support or timing within the shot's tolerance.

| Representation | Information it owns | What it supplies to another layer |
|---|---|---|
| Visible asset | Surface, bind transforms, vertex influence, corrective shapes, material | Recognizable pose, silhouette, labelled features and visual clearance tests |
| Rig | Parent frames, reference poses, translation/rotation axes, controls, guide bones | Mapping between animation controls and physically meaningful segment frames |
| Mechanical body | Segment mass, COM, inertia, collision surfaces, joint frames, ranges, friction, passive structures | Position, velocity, allowable motion, effective resistance and reactions |
| Actuation | Motor or muscle paths, rest lengths, activation, torque, speed and power limits | Bounded internal forces, torques and stored state |
| Interaction | Footprint, palm, tooth, wing, wheel, grip, tether and environment | Temporary constraints and external force paths with start/end conditions |
| Direction | Goals, tolerances, timing, style, contact permissions, damage events | A way to rank several permissible movements or report a conflict |

This separation is a proposal. The underlying distinctions can be seen in [Khronos's explanation of skins](https://github.khronos.org/glTF-Tutorials/gltfTutorial/gltfTutorial_020_Skins.html), [MuJoCo's equations of motion and actuation](https://mujoco.readthedocs.io/en/3.3.6/computation/) and [Baraff and Witkin's cloth work](https://graphics.cs.cmu.edu/?p=712).

## 13.2 Six different quantities often called weights

| Quantity | Unit | Effect of increasing it | At zero |
|---|---|---|---|
| Vertex influence $w_{vj}$ | Dimensionless | Bone $j$ moves more of vertex $v$ when other weights are renormalized | That bone contributes no transform at that vertex |
| Mass $m_i$ | kg | More momentum at the same speed and more weight under gravity | A massless helper should be eliminated or treated as a frame. An ordinary dynamic rigid body needs positive mass |
| Inverse mass $1/m_i$ | kg⁻¹ | Greater displacement response to the same free impulse over a subsequent fixed interval | An ideal prescribed pin in a position solver |
| Elastic stiffness $k$ | N/m or N m/rad | Greater restoring force or torque for a given extension or angle error | No elastic resistance in that direction |
| Actuator capacity | N or N m | A larger possible active effort when speed and power permit | No active output. Passive tension and contact can remain |
| Optimization penalty | Weight multiplying a normalized error or effort | Solver has more incentive to avoid this error or movement | No cost from this term. Bounds and other costs still apply |

**Concrete skinning example.** Use homogeneous coordinates in one common world frame. Let $B_j$ map bind-joint coordinates into the bind world, $G_j$ map current joint coordinates into the current world, and $\bar v$ be a bind-world vertex. Linear blend skinning gives

$$
\bar v'=\sum_j w_{vj}G_jB_j^{-1}\bar v,\qquad w_{vj}\ge0,\quad\sum_j w_{vj}=1.
$$

If one transform moves the point 20 mm forward and the other moves it 4 mm backward, weights 0.75 and 0.25 give $0.75(20)+0.25(-4)=14$ mm forward. Changing to equal weights gives 8 mm. Neither edit has changed a mass or torque. At bind, each product is identity and the vertex must return exactly. For a mesh evaluated in mesh-local space, apply the appropriate mesh transforms at input and output. Applying a parent transform twice causes visible drift. See the [glTF joint matrix derivation](https://github.khronos.org/glTF-Tutorials/gltfTutorial/gltfTutorial_020_Skins.html) and [chapter 4](04-meshes.md).

A marker used for real contact should have a calibrated position on the physical body. A painted point on two deforming bones can change position relative to either bone. If a palm pad visibly compresses, choose a pad contact model, specify how the apparent skin offset is displayed and check both the collision feature and the visible palm.

## 13.3 How to assemble a custom skeleton

[Rig Designer](54-rig-designer.md) follows an imported skeleton and a new assembly through the same frame checks, including a quadruped drawn from twelve landmarks.

If a movement list is already available, [chapter 51](51-muscle-placement.md) works backward to possible muscle counts and attachment regions.

For arbitrary attachments, guide reactions and leverage checks, see [custom muscles and mechanisms](50-custom-muscles.md).

1. **Choose units, handedness and rest frames.** The worked character uses metres, kilograms, seconds, positive X forward, Y to the character's left and Z upward. Positive planar angle from X toward Z is about negative Y. Keep the joint's own positive axis visible. Recover scale before computing inertia.
2. **Group bones into moving bodies.** A forearm with three deformation twists can use one physical forearm and distribute visual twist on output. A flexible tail may require several bodies per visible control. Mark helper, IK target and pole bones as controls. Assigning mass to every imported transform double counts rigid pieces.
3. **Define relative motion.** Identify a hinge axis in both body frames, a ball joint with swing and twist limits, a slider, a fixed connection or coupled coordinates. Choose a free base for a character that may fall. Fixing a shoulder is a stated test fixture providing reactions. It changes the problem.
4. **Fit collision geometry separately.** Cover load-bearing soles, grasp surfaces and relevant swept regions. Filter intended adjacent overlaps, retain nonadjacent self-contact and verify extreme poses with the rendered surface. A skin that visibly crosses a panel can invalidate a shot even when the proxy clears.
5. **Assign inertia.** Estimate shape and density where justified, calibrate major segments, include props exactly once and audit total mass, COM and principal moments. Preserve asymmetric ballast. [Chapter 4](04-meshes.md) derives the volume and inertia tests for closed surfaces.
6. **Give each active axis a mechanism.** Set motor axes, rest references and torque limits, or muscle origin, insertion, routing, maximum force and excitation. Add passive ligaments, damping and hard limits independently. A bend direction alone does not supply the work to bend.
7. **Label usable contacts and tasks.** A hand can press a surface or close a grip. A hoof can bear load but may have little torsional support. A tail may support the body only if collision, stiffness, friction and effort permit. Store geometric contact regions and justified allowable forces.
8. **Prove the mapping.** Reconstruct bind pose, apply one positive rotation at a time, compare a known marker to its expected motion, check gravitational sag, hanging and drop tests, then repeat the intended action with its prop. Failure in the isolated tests is cheaper to diagnose than a whole-body miss.

For a rigid output bone $j$ fixed to body $i$, calibrate its constant offset $D_{ij}=X_i(0)^{-1}G_j(0)$ using consistent reference transforms. Then $G_j(t)=X_i(t)D_{ij}$ and the local pose is $G_{\rm parent}^{-1}G_j$. These identities follow by composing frames as in [Modern Robotics, homogeneous transformations](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/). Apply any rest-pose deltas required by the receiver. A visual twist split needs its own rule in addition to this rigid offset. [Chapters 6](06-blender.md) and [7](07-game-engines.md) explain the interchange risks.

### When multiple render bones share a body

For masses $m_j$ with original centres $c_j$ and local central inertia tensors $I_j$, define $m=\sum m_j$, $c=\sum m_jc_j/m$ and $d_j=c_j-c$. In a common aggregation frame the combined central inertia is

$$
I=\sum_j\left[R_j I_j R_j^\mathsf T+m_j\left((d_j^\mathsf T d_j)\mathbf 1_3-d_jd_j^\mathsf T\right)\right].
$$

Here $\mathbf 1_3$ denotes the identity matrix. The second term is the parallel-axis contribution. Two 1 kg point masses 0.2 m apart give $2(0.1)^2=0.02$ kg m² about a perpendicular line through their midpoint. Replacing them by a single point of equal mass at the centre loses that entire moment. A merged body preserves this tensor for rigid motion. It loses internal articulation and the ability to predict where a joint would fail. Derivation and caveats in [chapter 4](04-meshes.md) and [Baraff's rigid-body notes](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf).

### A tree is a storage choice

The skeleton may be a tree. Physical connectivity can change during a shot. Two hands on the same bar form a loop through the bar and chest. A tendon spans several joints. Each planted foot creates another path to the world. Represent these by extra geometric or force relations. If the loop demands two different distances between fixed points, the rigid problem has no solution. Compliance, slipping, releasing one grip or revising a key has to be authorized. [Chapter 15](15-demand.md) derives the coupled problem. See also [MIT on constrained multibody dynamics](https://underactuated.mit.edu/multibody.html).

## 13.4 What a spring really contributes

Take positive extension $x$ from a fixed relaxed length on a bilateral linear spring. A mass $m$ obeys $m\ddot x+c\dot x+kx=F$. For $m=2$ kg, $k=200$ N/m and constant load $F=10$ N, static extension is $F/k=0.05$ m. The undamped natural frequency is $\sqrt{k/m}=10$ rad/s, or about 1.59 Hz. Critical damping for this single mode is $2\sqrt{mk}=40$ N s/m. Doubling stiffness halves static deflection and changes critical damping. Setting damping higher limits velocity but cannot remove static deflection.

With fixed load define $y=x-F/k$. Multiplying $m\ddot y+c\dot y+ky=0$ by $\dot y$ gives

$$
E=\tfrac12m\dot y^2+\tfrac12ky^2,\qquad \dot E=-c\dot y^2.
$$

Positive stiffness and damping in this isolated mode lead to settling. Zero damping allows indefinitely repeated oscillation. A body in free flight can keep moving without an equilibrium position. An inverted pendulum may be at an unstable equilibrium. An arm needs sustained active tension to hold a load when gravity produces a moment that passive structures and external support cannot balance. A walking character aims to recover a **cycle** after disturbances, possibly translated and mirrored each step. Physics supplies balance laws. A controller decides whether to settle, keep moving, hit, recover or fall. See [OpenStax on damped oscillations](https://openstax.org/books/university-physics-volume-1/pages/15-5-damped-oscillations) and [MIT on stability and invariant sets](https://underactuated.mit.edu/lyapunov.html).

**How to initiate direction.** Attach a spring to a target ahead of the hand. The initial error creates a directed pull. If both endpoints belong to the body, they receive opposite forces. A moving world anchor supplies external power. For $U=\frac12 k(t)(x-r(t))^2$, its time change is

$$
\dot U=k(x-r)\dot x-k(x-r)\dot r+\tfrac12\dot k(x-r)^2.
$$

The first term trades energy with the mass. The other two terms explain why keying a rest point or tensioning an already stretched spring may add or remove energy. A virtual target used to compute *internal* joint commands has to respect actuator and support limits. An actual world tether must be listed as an external interaction. Distinguish these in the editor. [Chapter 16](16-condition.md) handles tension-only structures, active shortening, yield and breakage.

## 13.5 Clothes as small bones with fixed points

For a scarf, a chain pinned at a collar can capture lag, swing, bending and trailing motion. Let a link of rest length $l$ start at $p_i$ with direction $d_i$ of unit length. Then $p_{i+1}=p_i+ld_i$. A hinge resisting relative bend $\theta-\theta_0$ can have energy $\frac12 k_b(\theta-\theta_0)^2$. A chain with no twist degree of freedom cannot specify the facing direction of a ribbon. Choose a transported frame or an extra twist coordinate when facing matters.

A cape needs neighbours across its width. Take a 0.60 m by 0.80 m rectangle of rest areal density 0.25 kg/m². Total mass is $0.60(0.80)(0.25)=0.12$ kg. A square grid spacing of 0.10 m gives 7 × 9 nodes and 48 cells. Split the 2.5 g resting mass of each cell equally among its four corners for this example. A corner carries 0.625 g, an ordinary boundary node 1.25 g and an interior node 2.5 g. The four corners, 24 other boundary nodes and 35 interior nodes sum to 120 g. Refining to 0.05 m gives 13 × 17 nodes and 192 cells. The total remains 120 g.

| Missing relation | Observable failure | Candidate model |
|---|---|---|
| Along warp or weft | Fabric length or width drifts | Distances or strain energy in each material direction |
| Shear | Every rectangle can become a diamond without changing its edges | Diagonal distances or angle/shear energy |
| Bending | Cost-free sharp creases | Dihedral response across triangles or linked rotations |
| Pinning | Neckline drifts or visibly detaches | Selected moving anchors, with pin compliance if desired |
| Collision and thickness | Hem passes through legs or through itself | Vertex–face and edge–edge tests, contact with friction and thickness |
| Two-way loading | A heavy train pulls on nothing | Apply equal opposite attachment loads to the wearer and include them in balance |

For a cell with edges $a,b$ and included angle $\gamma$, its diagonal obeys $d^2=a^2+b^2+2ab\cos\gamma$. Keeping both edge lengths fixed leaves $\gamma$ free. A diagonal constrains that shear. A full sheet also needs out-of-plane bending. The simple distance update including mass, pin and timestep effects is derived in [chapter 4](04-meshes.md) from [XPBD](https://mmacklin.com/xpbd.pdf). Compare with [Baraff and Witkin on cloth](https://graphics.stanford.edu/courses/cs448-01-spring/papers/baraff2.pdf) and [Bridson et al. on contact](https://graphics.stanford.edu/papers/cloth-sig02/cloth.pdf).

**What the animator can decide.** Set the region, attachment line, desired smallest fold scale, stretching, bending, damping, air exposure and collision requirements. The designer can choose a coarse chain, a connected sheet driving render bones, or freely simulated vertices. With a bone output, fit orientations from two nonparallel neighbouring directions and maintain previous orientation at degeneracies. Compare deformed skin against simulated points. A twist or fold that falls between bones can disappear on export. Smaller bones increase the number of equations. Re-evaluate mass, stiffness, contact thickness and stable step with every refinement.

**Worked environmental check.** For the cape held flat perpendicular to a 4 m/s relative wind, choose illustrative density 1.2 kg/m³ and effective drag coefficient 1. With full 0.48 m² presented, $F=\tfrac12(1.2)(1)(0.48)4^2=4.608$ N. Its weight is 1.1772 N. A one-way decorative simulation can ignore the reaction on the wearer for a chosen shot, but it loses a potentially significant horizontal force. The value will change as the cloth billows, turns or enters a wind shadow. Do not sum a full projected area for each node. [NASA drag equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/) · [Wind and distributed loading](05-forces-props.md)

## 13.6 What “any mesh” can defensibly mean

[Chapter 44](44-representation.md) tests the limits of a skeleton with a twisted cable, a pre-creased sheet, a compressed block and a vibrating string. [Chapter 45](45-changing-objects.md) separates the ability to direct a shape from predicting and exporting its motion.

| Asset | Reasonable first representation | Information still required |
|---|---|---|
| Unrigged hammer | Rigid body with offset handle marker | Scale, mass distribution, collision and grip |
| Human or quadruped | Free trunk, branch chains, end contacts | Axes, ranges, actuation, limb roles and support |
| Snake, tentacle or tail | Chain or rod, possibly variable length | Bending, twisting, distributed friction or fluid forces, propulsion |
| Robot with mechanical couplings | Tree plus closure and gear relations | Ratio, stops, power, load ratings and backlash where visible |
| Shirt, membrane or sail | Pinned network or shell | Rest sheet, directional stiffness, self-contact, seam and pressure model |
| Jelly, crushing volume or torn flesh substitute | Volumetric or explicitly authored deformation | Interior, constitutive assumptions, volume response and topology changes |
| Fracturing beam or bone | Predefined segments with breakable links | Failure measure, split location, fragment inertia and visible seam |

The proposed promise is to let a user **bring a mesh, inspect what is known and choose a justified reduction**. A successful import alone cannot prove that a creature can walk or a cloth proxy can reproduce every fold. The next chapter tests this boundary on one hand, three active joints and a small load.

[Continue to the arm](14-arm.md) · [Master design](README.md)
