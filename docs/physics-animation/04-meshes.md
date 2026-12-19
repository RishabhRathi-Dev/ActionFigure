# 4 · Turning a mesh into a physical object

[Master guide](README.md) · [Numerical simulation](03-simulation.md) · [Forces and props](05-forces-props.md) · [Characters](11-characters.md) · [Custom skeletons and garments](13-rig.md)

**What does the artist want to move?** A ceramic mug might tumble as one body, hang from a hook through its handle or shatter against a wall. The same exterior triangles can appear in all three shots. Each shot needs a different description of which parts can move, where contact matters and how the mass is distributed.

The central question is **identifiability**. Could two physically different objects explain the same surface, or even the same recorded motion? If so, what extra observation would distinguish them? Sections 4.1–4.4 trace that question from a supplied mesh to a calculated 24 cm difference in a catch. Sections 4.5–4.7 take it into articulated and deformable bodies. The numerical examples use stated assumptions, independent of any particular software.

## 4.1 Classify the motion before selecting a solver

For a direct test of what a reduction discards, compare [the mechanical counterexamples](44-representation.md) and [one container with different contents](45-changing-objects.md).

| Artist's intent | Degrees of freedom to solve | Geometry and metadata needed | First test |
|---|---|---|---|
| A book flies from A to B | One rigid pose, three translations and three rotations | Box, mass, centre of mass, inertia, contact material | Land on a face, then an edge |
| A mug catches a hook | One rigid pose | Several shapes preserving the handle opening, grip point and interior if needed | A probe with the hook's radius passes through the opening |
| A suitcase opens | Two rigid poses coupled by a joint | Separate lid and shell, fitted shapes, hinge axis, travel limits, latch | Lid rotates without the shell sliding away |
| A figure falls, rises or reaches | Root pose and joint motion | Skeleton, skin weights, bodies, joint frames, limits, actuators for purposeful motion | Passive fall followed by a separately tested recovery controller |
| A coat flaps on that figure | A deforming surface with attachments | Simulation triangles, seam pairs, rest shape, areal density, stretch, shear, bend, collision thickness | Pinned swatch sags and responds to a gust |
| A foam block squashes | Deforming volume | Valid volumetric elements, rest shape, material law, density, damping and surface binding | Compression and rebound with recorded volume change |
| A statue breaks | Connected pieces whose links can fail, or evolving geometry | Interior fracture surfaces, piece masses, break rules and contact filtering | Check momentum at separation and absence of overlapping pieces |

These distinctions are reflected in [PhysX rigid bodies](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/RigidBodyDynamics.html), [Epic's Physics Asset Editor](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-asset-editor-in-unreal-engine), [Baraff and Witkin's cloth model](https://graphics.stanford.edu/courses/cs448-01-spring/papers/baraff2.pdf), [PhysX tetrahedral soft bodies](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/_api_build/class_px_soft_body_mesh.html) and [O'Brien and Hodgins on brittle fracture](https://graphics.stanford.edu/courses/cs448-01-spring/papers/obrien.pdf).

### How much can a surface tell us?

A scan of a suitcase can describe the outer boundary in detail while concealing an empty cavity, a lead weight or a rolling bottle. All three could have the same closed silhouette. In the third case even a perfectly measured **constant** rigid-body inertia would miss the moving contents. The first decision is whether one rigid pose can explain the observed motion.

| Available evidence | What follows from it | What remains ambiguous | Most informative additional evidence |
|---|---|---|---|
| Vertices and triangle connectivity, no scale | Relative shape, topology, ratios of lengths | Absolute dimensions, mass and fall time over a modelled distance | A known length and a measured time interval |
| A closed, oriented boundary at physical scale | Enclosed volume, surface area, geometric moments | Which volume contains matter, its density and the location of the mass centre | Interior sections, construction details, measured mass and balance points |
| An open or double-sided sheet | Area and surface shape if duplicates are resolved | Thickness, areal mass, bending resistance, grain and whether the visible shape is stressed | Unloaded shape, mass per area and directional stretch and bend tests |
| Skeleton and skin weights | A relationship between joint poses and visible positions | Segment mass, anatomical limits, actuator strength, contact forces | Authoritative joint frames, range tests, torque or force data |
| A time series of poses | Velocities and accelerations to the accuracy of the samples | Which combination of force, inertia, friction and active control produced it | Multiple trials under known, independently varied loads |
| A measured mass, centre and complete inertia tensor | Rigid response to a known wrench, meaning a force and moment | Detailed internal density, surface friction, damage or elastic deformation | Contact tests, construction evidence or material tests specific to the shot |

The distinction follows from the mass integrals in section 4.4 and the [Newton–Euler equations](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf). For a real analysis of which combinations of mass, inertia and contact force can be inferred under **planar frictional contact**, see [Fazeli et al., *Identifiability Analysis of Planar Rigid-Body Frictional Contact*](https://groups.csail.mit.edu/robotics-center/public_papers/Fazeli15.pdf). Their assumptions limit the scope of the result. The table is a reasoning aid for the different shot types above.

**Why a convincing fall can be weak evidence.** Under uniform gravity alone, $m\ddot{\mathbf x}=m\mathbf g$ has the same centre trajectory for every positive mass at the same initial state. Even an ideal recording of that trajectory gives no estimate of mass. With unknown thrust, doubling both thrust and mass also preserves the thrust acceleration. With a known net lateral impulse $\mathbf J$ on an otherwise free body, $\Delta\mathbf v=\mathbf J/m$ breaks that ambiguity. A central impulse still offers no information about rotational inertia. An off-centre impulse and a measured change in spin can constrain it. This is the basis of [inertial identification from measured torque and motion](https://dspace.mit.edu/entities/publication/afb91e92-87d8-4203-8733-861f012df85f).

A further ambiguity survives even after measuring every rigid parameter. The integrals depend only on total mass, three first moments and six independent second moments. Many density fields can share those ten numbers. For example, a uniform sphere of radius $R$ has the same mass and inertia as a thin spherical shell of equal mass at radius $\sqrt{3/5}\,R$ inside a negligible-mass outer covering of radius $R$. Substitute into $I_{\mathrm{solid}}=2mR^2/5$ and $I_{\mathrm{shell}}=2mr^2/3$ from the [Illinois Dynamics Reference](https://dynref.engr.illinois.edu/rem.html). Symmetry makes all directions equivalent. No rigid-body experiment with identical external geometry and identical applied loads distinguishes those idealised interiors. Crushing either one could reveal the difference.

## 4.2 Separate the jobs of the geometry

An animation can be accurate for the task while using different approximations for appearance, contact, mass distribution and exposure to air. Each approximation is judged by the quantity that affects the shot.

The visible mesh answers “what do I draw?” A collider answers “where can this body touch?” A mass model answers “how much does an impulse change its motion?” An aerodynamic surface answers “where does air push?” A simple box may serve all four jobs. A mug's convex hull may suffice for a distant toss. It closes the handle opening in the hook test and fills the cup's interior if used as a solid mass model.

**How far can “any mesh” go?** A high-resolution scan can travel rigidly as soon as it is tied to one pose. Reliable contact requires a shape representing the surfaces that matter. A point cloud gives samples, leaving the surface between them and the interior unspecified. Inferring a closed solid requires assumptions about missing regions. A time-varying mesh whose connectivity changes cannot in general establish which material particle moved from one vertex to the next. A pair of identical spheres crossing paths illustrates the ambiguity of assigning identity from shape alone.

The [Khronos glTF 2.0 specification, sections 3.4–3.7 and Animation](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.pdf) distinguishes geometry, transforms, skins, morph targets and animations. [Khronos's validation tool](https://github.com/KhronosGroup/glTF-Validator) checks file conformance. A file can conform while lacking material density, joint limits or a collision surface suitable for this shot. In a USD workflow, [mass properties](https://openusd.org/24.08/api/class_usd_physics_mass_a_p_i.html) and [collision approximations](https://openusd.org/24.08/api/class_usd_physics_mesh_collision_a_p_i.html) can supply explicit additional evidence. Whether [Blender](06-blender.md) or [a game engine](07-game-engines.md) preserves the intended physical meaning remains a separate question.

### Normalise frames once

Use metres, kilograms and seconds. In this guide the world is right-handed with +Z up, +X the travel direction and +Y lateral. A column vector multiplied by $T_{AB}$ goes from frame B to frame A. World rotations are active, from the local body frame to the world. Store unit quaternions in $(w,x,y,z)$ order internally. These are project conventions.

1. Resolve the hierarchy, units and authored local transforms. Keep instance transforms independent even if instances share vertex buffers. A node's display name need not be unique.
2. Convert the basis and scale. For a point $p$ and source rotation $R$, a basis matrix $B$ and unit factor $s$ give $p'=sBp$ and $R'=BRB^{-1}$. The latter follows by writing $Bp_{\mathrm{rotated}}=BRB^{-1}(Bp)$. Apply the change consistently to root and child transforms, vertices, joint axes, inverse bind matrices and animation. Use a single change-of-basis root or convert all local data coherently. Applying both rotates the asset twice.
3. glTF uses metres, +Y up, +Z forward and quaternion components $(x,y,z,w)$. **One possible** proper rotation maps $(x,y,z)$ to $(z,x,y)$, aligning glTF front with +X travel and up with +Z. It has determinant $+1$. Reordering quaternion components changes the storage order. Convert the orientation to the chosen basis as well. Preserve any intentional facing relative to the path. [glTF sections 3.4–3.5](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.pdf#page=25) and [Modern Robotics section 3.3.1](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/) give the underlying conventions and composition rule.
4. For a static, invertible affine deformation with linear part $A$, transform normals by $A^{-T}$ and renormalise. A baked reflection reverses triangle orientation, so fix winding and tangent handedness consistently. Bake nonuniform scale or shear into a derived **rigid** shape, refit colliders and recompute mass properties. A zero scale collapses a dimension and blocks automatic solid inference. Animated scale, scaled parent chains and rig deformation require evaluating the actual geometry or making a documented approximation. [PBRT section 2.8](https://www.pbr-book.org/3ed-2018/Geometry_and_Transformations/Applying_Transformations) derives the normal transformation. [glTF section 3.7](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#meshes) discusses determinant and winding.

**Frame check.** Import an asymmetric arrow with a marked top and a 1 m shaft. Confirm its top, direction and length, then rotate the source by a known quarter turn and compare a tip point in world space. A sphere cannot expose a swapped axis.

### Preserve an off-centre pivot

Let V be the visible object's frame, C its body frame with origin at the centre of mass, and W the world. Compute the constant visual offset at setup and use the simulated pose for playback.

$$
T_{CV}=(T_{WC}^{0})^{-1}T_{WV}^{0},
\qquad T_{WV}(t)=T_{WC}(t)T_{CV}.
$$

This follows by multiplying the frame transforms in [Modern Robotics section 3.3.1](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/). Store collider, socket and force offsets analogously. If the engine exposes an actor frame distinct from its centre of mass, apply the engine's local mass-frame offset before using these equations. [PhysX distinguishes actor and mass frames](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/RigidBodyDynamics.html).

For example, a box whose pivot is at its left end has $p_{CV}=(-0.2,0,0)$ m. If its centre is at $(4,0,1)$ m after a $+90^\circ$ turn about Z, the visible pivot ends at $(4,-0.2,1)$ m. An artist targeting the **pivot** at $(4,0,1)$ with that orientation needs the centre at $(4,0.2,1)$ m. If the orientation is free, the required centre depends on the solved rotation. This changes the [endpoint problem](02-targeting.md).

## 4.3 Inspect, repair and choose a contact model

[CGAL's mesh repair guide](https://doc.cgal.org/latest/PMP_Mesh_repair/) describes common geometric and topological defects and repair tools. Below are proposed import policies, with severity assigned separately for each requested behaviour.

| Observation | Risk | Proposed response |
|---|---|---|
| Non-finite positions, invalid indices, unsupported required encoding | Invalid arithmetic or incomplete geometry | Block affected primitives and identify node, primitive and source element |
| Zero-area triangles, duplicated faces, very thin slivers | Undefined normals, unstable contact or excess air load | Remove confirmed degeneracies on a derived copy and report changed area |
| Duplicate positions at UV or normal seams | Topological gaps if treated as separate physical particles | Build a physical adjacency map with a documented scale-aware tolerance. Preserve intentional seams, layered cloth and visible attributes |
| An edge has one incident face | Open boundary | Allow sheets with authored area density. Block automatic solid integration pending closure or proxy |
| Non-manifold edges or vertices, self-intersections, inconsistent winding | Ambiguous inside and outside | Diagnose components, orient consistent shells, repair or replace the mass model. Check cavity orientation |
| Nested or intersecting components | Double-counted material | Identify solids, cavities and overlapping decorative parts. Compute the intended union, disjoint parts or separate authored masses |
| Detail smaller than contact margins or grid cells | Filled slots, floating feet, disappearing handles | Highlight narrow clearances, refine locally and test the intended motion |

For a closed orientable manifold each undirected edge has two incident faces with opposite edge directions. This necessary check still misses self-intersections and some bad vertices. An open cup can have an entirely closed **material boundary** if the inner and outer walls join at the rim and base. Closing the mouth with a disk would change the modelled solid. Never silently fill every hole.

### Choose the simplest shape that passes the interaction tests

| Representation | Good first use | Failure to look for |
|---|---|---|
| Sphere, capsule, box | Balls, limbs, crates | Missing flat areas, corners or gaps. A capsule can roll where the visible foot should plant |
| Single convex hull | Rounded or nearly convex dynamic prop | A convex set contains every segment between its points, so holes disappear |
| Compound primitives or approximate convex decomposition | Dynamic concave objects | Excess pieces raise collision work. Seams can snag and overlapping components can distort inferred mass |
| Static triangle surface with acceleration structure | Terrain, architecture, fixed concave scenery | One-sided faces, internal edges and thin surfaces can cause unexpected contact |
| Sampled signed distance field, where supported | Selected high-detail concave contacts | Grid spacing, sign classification, memory and backend support limit fidelity |

Dynamic triangle geometry support depends on the backend and shape representation. For instance, [PhysX 5.4's rigid body collision guide](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/RigidBodyCollision.html) permits triangle meshes for kinematic actors and describes an SDF and GPU collision pipeline requirement for non-kinematic dynamic triangle meshes. Use compound convex shapes as the portable first choice and check [engine-specific restrictions](07-game-engines.md). [CoACD](https://github.com/SarahWeiii/CoACD) is a candidate for automatic convex decomposition. Its threshold controls an approximation. The downstream criterion is whether the relevant contact still occurs.

**A contact test is more informative than a triangle count.** For the hooked mug, sweep a probe along the intended insertion path, require clear passage through the handle, then pull upward and require contact with the inner rim. Compare the predicted contact pose with an artist-marked pose. Record false collisions, missed collisions, deepest penetration and processing time. Repeat after reimport. A globally small surface error can still seal the only opening that matters.

**How small a geometric error can change the shot?** Approximate the handle's narrowest passage as two parallel walls 24 mm apart. A circular hook section 20 mm in diameter has 2 mm of clearance on each side when centred. If a simplified collision surface intrudes 1.5 mm from each wall, only 0.5 mm of lateral placement error remains. With 2.5 mm intrusion the passage becomes 19 mm wide and the hook cannot fit even on centre. This is ordinary cross-section geometry, assuming a straight approach and rigid surfaces. An excellent average fit elsewhere cannot compensate. A contact tolerance that acts like additional thickness can consume more of the gap. Its meaning must be checked against the solver's actual [contact generation and rest-distance conventions](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/AdvancedCollisionDetection.html).

There is a second effect after contact. A change $\delta\mathbf r$ in contact location changes the angular impulse by $\delta\mathbf r\times\mathbf J$ **if the same impulse is held fixed**. A perpendicular shift of 5 mm under a 3 N s impulse changes angular momentum by 0.015 kg m²/s. For the solid box in section 4.4 with that change about Y, this means 0.45 rad/s of spin difference, or nearly 26° after one torque-free second along the principal axis. A real collision can change the contact normal and impulse magnitude as well, so this is a sensitivity calculation. It does not bound the total error. It follows from [the rigid-body torque law](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf) integrated over impact and [the contact analysis](03-simulation.md).


## 4.4 Derive mass, centre and resistance to rotation

A mass of 2 kg fixes the response of the centre to a net force. Angular response depends on **where those 2 kg are**. Choose one authoritative mass model for each body.

- **Measured or art-directed mass and inertia.** Prefer recorded properties for a real object with unknown interior. Record provenance, axes and the point about which inertia was measured.
- **Uniform solid.** Integrate a valid, closed boundary or a simple analytic shape. A specified total mass fixes the effective density once the volume is known.
- **Parts.** Distribute masses among material regions. A hammer head and handle can have unequal densities. Overlapping colliders are permissible for contact geometry but counting the overlap twice adds fictitious mass.
- **Thin shell.** Integrate areal mass over the material surface. A shell with the same total mass as a solid generally has different inertia.

### Continuous definition and triangle computation

For density $\rho(\mathbf p)$ and a body-space position $\mathbf p$, let $dm=\rho(\mathbf p)dV$ for a solid, or $dm=\sigma(\mathbf p)dA$ for a thin shell with areal density $\sigma$ in kg/m². With $\mathbf 1$ the identity matrix,

$$
m=\int dm,\qquad
\mathbf c=\frac{1}{m}\int \mathbf p\,dm,\qquad
\mathbf r=\mathbf p-\mathbf c,
$$

$$
I_C=\int\left[(\mathbf r\cdot\mathbf r)\mathbf 1-\mathbf r\mathbf r^{\mathsf T}\right]dm.
$$

For example $I_{xx}=\int(y^2+z^2)\,dm$ and $I_{xy}=-\int xy\,dm$ in centred coordinates. The sign in the off-diagonal entry matters. See [Modern Robotics 8.2 on rotational inertia](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-2-dynamics-of-a-single-rigid-body-part-1-of-2/), [Mirtich's paper and corrected implementation notes](https://people.eecs.berkeley.edu/~jfc/mirtich/massProps.html) and [Eberly's triangle integration algorithm, sections 2–5](https://www.geometrictools.com/Documentation/PolyhedralMassProperties.pdf).

For **uniform density and a valid oriented boundary**, a useful independent volume and centroid check forms a signed tetrahedron per triangle. Choose a reference near the object, write triangle positions $\mathbf a,\mathbf b,\mathbf d$ relative to that reference, then accumulate

$$
V_f=\frac{\mathbf a\cdot(\mathbf b\times\mathbf d)}{6},
\qquad V=\sum_f V_f,\qquad
\mathbf c_{\mathrm{relative}}=\frac{\sum_f V_f(\mathbf a+\mathbf b+\mathbf d)}{4V}.
$$

The scalar triple product gives six times the signed tetrahedron volume. Each tetrahedron's centroid is the average of its four vertices, the fourth here being zero. Weighting those centroids by signed volume cancels exterior contributions and correctly oriented cavity interiors. Add the reference back to recover the centre. Keep negative contributions until the end. A reversed shell, near-zero total volume or a result sensitive to the chosen reference requires investigation. The signed sum alone cannot certify validity. See [O'Brien and Hodgins, equation 25](https://graphics.stanford.edu/courses/cs448-01-spring/papers/obrien.pdf), [Telea's signed volume explanation](https://webspace.science.uu.nl/~telea001/MR/TechnicalTips) and the [divergence-theorem method](https://www.geometrictools.com/Documentation/PolyhedralMassProperties.pdf) for an implementation including second moments.

**Combining components.** Calculate $\mathbf c=\sum m_i\mathbf c_i/\sum m_i$. If $R_i$ rotates part-local axes into common body axes, $I_i$ is about the part's own centre, and $\mathbf d_i=\mathbf c_i-\mathbf c$, use

$$
I_C=\sum_i\left[R_i I_i R_i^{\mathsf T}+
m_i\left((\mathbf d_i\cdot\mathbf d_i)\mathbf 1-\mathbf d_i\mathbf d_i^{\mathsf T}\right)\right].
$$

This is the parallel-axis theorem in matrix form. Substitute $\mathbf r=R_i\mathbf r_i+\mathbf d_i$ into the integral. The cross terms vanish because $\int\mathbf r_i\,dm_i=0$ about each part's centre. [Tatum, parallel-axis theorems for a solid](https://phys.libretexts.org/Bookshelves/Classical_Mechanics/Classical_Mechanics_%28Tatum%29/02%3A_Moments_of_Inertia/2.15%3A_Solid_Body) gives the component relations.

### A 2 kg prop with a known mass distribution

Take a homogeneous box of full lengths $a=0.40$, $b=0.10$, $d=0.20$ m along X, Y and Z. Its volume is $0.008$ m³. An assumed effective density of $250$ kg/m³ gives $2$ kg. For a uniform centred interval, the average of $x^2$ is $\int_{-a/2}^{a/2}x^2\,dx/a=a^2/12$. Applying this to each term of the inertia integral above gives

$$
I_C=\frac{m}{12}\operatorname{diag}(b^2+d^2,\ a^2+d^2,\ a^2+b^2)
=\operatorname{diag}(0.0083333,\ 0.0333333,\ 0.0283333)\ \mathrm{kg\,m^2}.
$$

The off-diagonals vanish by symmetry. From rest with no other torques, a $0.20$ N m moment about body X gives $24$ rad/s² initially. About Y, it gives $6$ rad/s². The same centre trajectory can therefore accompany very different visible spins. See [rotational dynamics](01-mechanics.md).

### How the same throw can put a handle 24 cm away from its target

Compare that solid to a hollow rectangular package with the **same** external dimensions, total mass, centre, visible mesh and collider. Model the second as six infinitesimally thin planar faces of uniform areal density, with no edge reinforcements. Its total area is $S=2(ab+ad+bd)=0.28$ m² and its areal density is $m/S=7.142857$ kg/m². This isolates mass distribution as the only difference.

About the common Y axis the required integral is $\int(x^2+z^2)\,dm$. For the pair of faces perpendicular to X, $x^2$ is always $a^2/4$ while the average $z^2$ is $d^2/12$. For the pair perpendicular to Y, both squared coordinates average over their intervals. For the pair perpendicular to Z, $z^2$ is always $d^2/4$. Weighting those three averages by their face areas gives

$$
\begin{aligned}
I_{yy,\mathrm{shell}}=\frac{m}{S}\Bigg[&
2bd\left(\frac{a^2}{4}+\frac{d^2}{12}\right)
+2ad\left(\frac{a^2+d^2}{12}\right)\\
&+2ab\left(\frac{a^2}{12}+\frac{d^2}{4}\right)\Bigg]
=0.04476190\ \mathrm{kg\,m^2}.
\end{aligned}
$$

The shell has about 34.3% more inertia about Y. To see what that means for the animation, give both props the guide's centre velocity $(4,0,4.905)$ m/s from $(0,0,1)$ m and the same initial orientation. Superimpose the same angular impulse of $-1/6$ N m s about Y starting from zero spin. This can be idealised as an opposing pair of impulses that add a moment with zero net linear impulse. During flight only uniform gravity acts. Both centres arrive at $(4,0,1)$ m after one second.

| Prediction from the same inputs | Solid box | Hollow package |
|---|---:|---:|
| Initial spin from angular impulse divided by principal inertia | −5.0000 rad/s | −3.7234 rad/s |
| Rotation about Y in one torque-free second | −5.0000 rad | −3.7234 rad |
| Angular impulse magnitude needed to attain 5 rad/s instead | 0.16667 N m s | 0.22381 N m s |
| Rotational kinetic energy if driven to 5 rad/s | 0.41667 J | 0.55952 J |

The angular-impulse and kinetic-energy relations are $\Delta L_y=\int \tau_y\,dt$ and $K_{\mathrm{rot}}=I_{yy}\omega_y^2/2$ for a principal-axis spin. See [Baraff on angular momentum](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf) and [OpenStax on rotational kinetic energy](https://openstax.org/books/university-physics-volume-1/pages/10-4-moment-of-inertia-and-rotational-kinetic-energy). The values above follow by substitution.

Mark the middle of the +X end face. Its radius from the spin axis is $r=0.20$ m. Because the two centres coincide, the distance between marks is the chord between two points on a circle with phase difference $\Delta\theta=1.276596$ rad. The cosine rule yields

$$
e_{\mathrm{mark}}=\sqrt{2r^2(1-\cos\Delta\theta)}
=2r|\sin(\Delta\theta/2)|=0.23833\ \mathrm m.
$$

**What the artist controls determines whether the difference appears.** If the release specifies angular **impulse**, the heavier distribution near the outside visibly lags and the handle misses. If the grip enforces the same angular **velocity** up to release, the free trajectories and orientations agree exactly in this ideal case. The difference then appears in the torque and work needed from the wrist before release and in the angular impulse needed at the catch. A clip showing only the flight could hide a large error in effort. [The grip analysis](05-forces-props.md) examines the resulting feedback on the hand.

### An observation that can distinguish the boxes

For a physical reference, consider the model of a small, free pendulum swing about a fixed horizontal axis parallel to Y. Let the pivot be $l=0.20$ m from the centre. With the centre initially just off the downward vertical and negligible damping, $I_P\ddot\theta=-mgl\sin\theta$ and $I_P=I_{yy}+ml^2$. Approximating $\sin\theta$ by $\theta$ gives the [physical pendulum period](https://openstax.org/books/university-physics-volume-1/pages/15-4-pendulums) and its inverse,

$$
P=2\pi\sqrt{\frac{I_{yy}+ml^2}{mgl}},
\qquad
I_{yy}=mgl\left(\frac{P}{2\pi}\right)^2-ml^2.
$$

For the two boxes the predicted periods are 1.06781 s and 1.12036 s. The 52.55 ms difference spans about 1.26 frames at 24 fps per cycle and about 12.6 frames over ten cycles. Multiple cycles improve timing resolution if the period remains constant. Pivot friction, a moving payload, a large swing angle, unknown pivot distance or a flexible mount would confound the estimate. This measurement constrains one directional moment. In the general case the scalar moment around a unit axis $\mathbf n$ through the centre is $\mathbf n^{\mathsf T} I_C\mathbf n$. A symmetric tensor has six independent entries, so recovering it from directional moments alone needs at least six independent scalar equations. Three measurements along known principal axes suffice only if those axes are already established. See [Modern Robotics on principal axes](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-2-dynamics-of-a-single-rigid-body-part-1-of-2/).

### How scale changes motion

**Resizing a physical object.** Uniformly multiply all lengths by $s>0$. In the inertia integral, the squared lever arm scales by $s^2$. Multiply that by the change in mass to get the inertia factor.

| Resizing assumption | Mass factor | Inertia factor |
|---|---:|---:|
| Solid with fixed volumetric density, $dV'=s^3dV$ | $s^3$ | $s^5$ |
| Ideal thin shell with fixed areal density, $dA'=s^2dA$ | $s^2$ | $s^4$ |
| Geometrically similar distribution with fixed total mass | $1$ | $s^2$ |

Accidentally treating centimetres as metres when generating a uniform solid at fixed volumetric density multiplies mass by $10^6$ and inertia by $10^{10}$. A nonuniform resize requires recomputation.

**Changing units for the same physical object.** When length values convert by a factor $s$ and mass stays in kilograms, physical mass and inertia stay unchanged. Numerical tensor entries scale by $s^2$ in the new length units for unchanged axes. For example, $1$ kg m² equals $10{,}000$ kg cm². A change of axes also requires the tensor basis transformation in [section 7.2](07-game-engines.md).

**Validation before solving.** Check finite positive mass, a symmetric positive-definite inertia for an ordinary three-dimensional body, and principal moments satisfying every triangle inequality. For instance $I_{xx}+I_{yy}-I_{zz}=2\int z^2\,dm\geq0$. If the engine needs principal axes, diagonalise the symmetric tensor, choose an orthonormal right-handed basis and store its orientation along with the eigenvalues. Equal eigenvalues leave some axes arbitrary. Compare the reconstructed tensor on reimport, since different eigenvectors can describe the same inertia. Verify engine-specific conventions for locked axes and zero values in [PhysX mass properties](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/RigidBodyDynamics.html).

## 4.5 Bind a skeleton to the bodies

A skin says how visible vertices follow joints. A physical rig separately defines which rigid segments carry mass, how they connect and what can drive them. For a glTF vertex $\tilde{\mathbf p}$ in homogeneous bind coordinates, a world-space linear blend is

$$
\tilde{\mathbf p}_W(t)=\sum_j w_j G_j(t)B_j^{-1}\tilde{\mathbf p},
\qquad w_j\geq0,\quad\sum_j w_j=1.
$$

Here $B_j^{-1}$ denotes the supplied inverse bind matrix for joint $j$ and $G_j$ its current world transform. If the optional list of inverse bind matrices is absent, use one identity matrix per joint as specified by [glTF's inverse bind matrix rule](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skin-inversebindmatrices) and [the Khronos skin schema](https://github.com/KhronosGroup/glTF/blob/main/specification/2.0/schema/skin.schema.json). Apply any specified morph displacement before skinning. Joint indices refer to the skin's ordered list. Omitting influences changes the blend. If the shader expects mesh-local results, apply the inverse mesh world transform to the world result before the renderer's normal model transform. Applying the mesh transform again to a world result double-transforms it. See [glTF 2.0, sections 3.7.2–3.7.3](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skins) and [Khronos's worked skinning example](https://github.com/KhronosGroup/glTF-Tutorials/blob/main/gltfTutorial/gltfTutorial_020_Skins.md).

**Why a convincing skin can conceal a bad collision.** Suppose a vertex is equally weighted between two joints rotating by $+60^\circ$ and $-60^\circ$ about the same origin and axis. In the perpendicular plane the sine terms of their matrices cancel. The average is $\cos(60^\circ)$ times the identity, shrinking that vertex's radius to half. Each underlying rotation individually preserves distance. At opposite quarter turns the blended radius becomes zero. This follows directly from the linear blend above. A rigid capsule on either joint would keep its radius, so visible skin and contact geometry may disagree most in extreme poses.

The physical representation should follow the intended interaction. Forearm and hand may require distinct segments for a throw, while helper bones and facial controls may carry no independent physical mass. In a reference pose, the transform from joint frame to body frame is $T_{Cj}=(T_{WC}^0)^{-1}G_j^0$. During motion the joint world transform is $G_j=T_{WC}T_{Cj}$ and the parent-local transform is $G_{\mathrm{parent}}^{-1}G_j$. This applies the same frame relation as the off-centre pivot. Incorrect offsets can look like a loose wrist even when the physical joint remains perfectly aligned.

A passive fall isolates joint limits, initial overlap, mass distribution and contact geometry. Motor-driven motion adds another source of error, since insufficient torque and an incorrect lever arm can both produce a lagging hand. Distinguish them by comparing achieved joint angles with the requested angles, available torque with required torque, and the grip position against the real tool surface.

[Epic's body and constraint profiles](https://dev.epicgames.com/documentation/unreal-engine/using-profiles-for-bodies-and-constraints-in-unreal-engine?lang=en-US) illustrate the separation of physical and animation settings. [Chapter 11](11-characters.md) covers the control problem behind purposeful motion.

## 4.6 A first deformable model you can calculate by hand

For a hanging cloth swatch, start with a separate, lower-resolution manifold triangle surface. In the rest shape, assign one third of each triangle's mass to each of its vertices. Thus $m_i=\sum_{f\ni i}\sigma_f A_f^0/3$. For constant density per triangle, this preserves total mass and centroid because a triangle's centroid is its vertex average. It is a **lumped approximation** to the mass distribution. Using current stretched area would create mass as the fabric elongates. See [libigl's discussion of mass matrices](https://libigl.github.io/tutorial/) and [Baraff and Witkin on cloth stretch, shear and bending](https://graphics.stanford.edu/courses/cs448-01-spring/papers/baraff2.pdf).

### XPBD distance constraint

Extended Position Based Dynamics (XPBD) corrects predicted positions to meet compliant constraints. For particles at $\mathbf x_i,\mathbf x_j$, rest length $\ell_0$ and separation $\mathbf d=\mathbf x_i-\mathbf x_j$, define

$$
C=\|\mathbf d\|-\ell_0,\qquad
\nabla_i C=\frac{\mathbf d}{\|\mathbf d\|},\qquad
\nabla_j C=-\nabla_i C .
$$

These gradients follow by differentiating the norm away from zero separation. At coincidence, use a recorded rest direction if appropriate or flag the collapsed constraint. Let $w_i=1/m_i$ for a free particle and $w_i=0$ for a pin. Here $w_i$ is inverse mass, independent of the skin weights above. For the scalar elastic energy $U=C^2/(2\alpha)$ with positive compliance $\alpha=1/k$ in m/N for this distance constraint, define $\tilde\alpha=\alpha/h^2$ for a substep of duration $h$. The undamped scalar update is

$$
\Delta\lambda=
\frac{-C-\tilde\alpha\lambda}
{\sum_{a\in\{i,j\}} w_a\|\nabla_a C\|^2+\tilde\alpha},
\qquad
\Delta\mathbf x_a=w_a\nabla_a C\,\Delta\lambda,\qquad
\lambda_{\mathrm{new}}=\lambda+\Delta\lambda .
$$

This is [Macklin, Müller and Chentanez, XPBD, equations 5, 7 and 16–18](https://mmacklin.com/xpbd.pdf) specialised to one constraint. The hard limit uses $\alpha=0$ in the **update**. Skip a zero denominator and report incompatible pins. The numerator has units of metres, the denominator inverse kilograms and the position correction metres.

**One update.** Hold one end fixed. Put a 1 kg particle at $x=1.01$ m relative to its pin, with $\ell_0=1$ m. Choose $\alpha=10^{-4}$ m/N, $h=1/120$ s, and initial $\lambda=0$. Then $\tilde\alpha=1.44$ kg⁻¹ and $w_{\mathrm{free}}=1$ kg⁻¹. The free particle moves by $-0.01/2.44=-0.00409836$ m. The new length is $1.00590164$ m. Compliance permits residual stretch. This single numerical projection illustrates the update and does not predict steady sag.

**Why smaller substeps can give a smaller correction without implying a softer material.** Halving $h$ multiplies $\tilde\alpha$ by four. In the same isolated projection at 240 Hz the correction would be $-0.01/(1+5.76)\approx-0.0014793$ m. This comparison starts from the same predicted displacement. A physical interval of fixed duration now contains twice as many substeps and the displacement entering each projection generally changes. Comparing just one correction across step sizes is therefore misleading. The multiplier in the cited XPBD formulation starts at zero per substep and carries information across iterations in that substep. Damping, friction and contact change the outcome further.

### Why doubling the mesh resolution can change the apparent material

Consider just one strip of length $L$ carrying a steady tension $F$. A linear spring of stiffness $k$ extends by $F/k$. Replacing it by two half-length springs **each with stiffness $k$** makes the total extension $2F/k$, since the same force passes through both. Preserving compliance requires each half to have stiffness $2k$. The continuous small-strain bar law gives the same result. For Young's modulus $E$ and cross-sectional area $A$, $F/A=E\,\Delta L/L$ implies $k=EA/L$. Halving $L$ at fixed area doubles the axial stiffness. This follows from [OpenStax, stress, strain and elastic modulus](https://openstax.org/books/university-physics-volume-1/pages/12-3-stress-strain-and-elastic-modulus).

A cloth refinement also changes the number of load paths **across** the strip. If the width halves per path, the area per path halves as well. In this ideal bar model, halving both length and area preserves the individual element stiffness. This contrast explains why a universal multiplier per mesh subdivision is unsafe. It is a one-dimensional argument about elastic stretch. Actual cloth adds direction-dependent warp and weft response, shear and bending across edges. Two panels can have the same extension under tension but fold very differently around a forearm. Compare force–extension slopes along both weave directions, diagonal shear, hanging shape and fold recovery separately. [Baraff and Witkin's cloth formulation](https://graphics.stanford.edu/courses/cs448-01-spring/papers/baraff2.pdf) separates these deformation modes.

[Small Steps in Physics Simulation](https://mmacklin.com/smallsteps.pdf) compares allocating work to extra substeps versus more iterations. Test both with the same workload on the target mesh. Closer agreement across timesteps does not imply exact independence of the step size. For folded cloth, point-against-face and edge-against-edge collisions, exclusions for neighbouring topology, friction and initial intersections deserve a separate validation pass. [Bridson et al. on robust cloth contact](https://graphics.stanford.edu/papers/cloth-sig02/cloth.pdf) and [Baraff et al., *Untangling Cloth*](https://doi.org/10.1145/882262.882357) explain the difficulty.

## 4.7 A squashing solid needs volume information

For a tetrahedral element, let $D_m$ contain the three rest edges from vertex 0 as columns and $D_s$ the same current edges. The affine map sends rest edges to current ones, so

$$
F D_m=D_s,\qquad F=D_sD_m^{-1},\qquad
J=\det F=\frac{\det D_s}{\det D_m}.
$$

Here $F$ is the **deformation gradient**, distinct from force. Each determinant is six times the corresponding signed volume. Thus $J=1$ preserves volume, $0<J<1$ compresses, $J=0$ collapses and $J<0$ inverts an initially valid element. A shear can preserve volume yet change shape, so a volume constraint by itself cannot model a shear-resistant solid. See [Bargteil et al., equation 1](https://graphics.cs.cmu.edu/projects/Bargteil-2007-AFE/Bargteil-2007-AFE.pdf#page=3) ([publication record](https://research-explorer.ista.ac.at/record/3765)) and [O'Brien and Hodgins, equation 25](https://graphics.stanford.edu/courses/cs448-01-spring/papers/obrien.pdf).

A finite-element implementation also needs a material energy or stress law, forces assembled from elements, a time integrator, contact handling and an explicit policy for collapsed or inverted elements. Reject singular rest matrices and inspect poorly conditioned slivers. [PhysX 5.4's soft body mesh](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/_api_build/class_px_soft_body_mesh.html) illustrates separate tetrahedral meshes for simulation and collision.

**Attach the visible detail.** For a rest point $\mathbf p$ within a tetrahedron with rest origin $\mathbf X_0$, solve $\mathbf b=D_m^{-1}(\mathbf p-\mathbf X_0)$. Save the element ID and weights $(1-b_1-b_2-b_3,b_1,b_2,b_3)$. During playback use $\mathbf p'=\mathbf x_0+D_s\mathbf b$. This is the affine mapping above evaluated at a point. The four weights sum to one and are nonnegative for interior or boundary points. Flag exterior points for a surface binding or corrected rest volume. If remeshing changes element IDs, rebuild the binding while preserving the current surface.

## 4.8 Evidence to review before trusting a mesh

A simulation can match a single shot through compensating errors. The strongest check is a second motion that isolates a different property.

| Evidence | Acceptance question |
|---|---|
| Source revision, importer, unit scale, up/front axes, rest pose, missing features | Can a second import reproduce the marked points and dimensions? |
| Render, collision, mass and air overlays with centres, axes and sockets | Can the artist see why a contact or torque occurs there? |
| Mass, inertia tensor, density assumptions and axis directions | Do a centred impulse and an off-centre impulse produce the expected velocities? |
| Fit tests, narrow clearances, contact filters, invalid features and fallback path | Can the mug catch the hook, the lid open and the foot plant? |
| Skin reference pose, pin errors, strain, inverted element count and topology revision | Do bindings survive animation and playback without detached vertices? |
| Setup cost, live step time, peak memory and bake size measured on named hardware | Which assets support interactive work and which require a bake? |

**Feasibility judgement.** Rigid motion is accessible for almost any visible asset that can be positioned coherently. The difficult step is deciding what it represents physically. Reliable articulation, cloth and solid deformation require progressively more information about internal structure, rest geometry, material behaviour and interactions. Use the least complex representation that passes the contact and motion tests that matter to the artist. [Forces and prop interactions](05-forces-props.md) applies these distinctions to release, wind and contact.
