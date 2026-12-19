# 7 · Can a game engine inherit the physics of a shot?

[Guide](README.md) · [Blender](06-blender.md) · [Mechanics](01-mechanics.md) · [Simulation](03-simulation.md) · [Feasibility](09-design.md) · [Case study](10-case-study.md) · [Active character transfer](23-interchange.md) · [Live Godot and Unreal integration](29-game-hosts.md)

A director approves a rotating prop leaving a hand, clearing a rail and meeting a catcher one second later. During gameplay, a player may block the throw. The demand for an identical landing and the demand for a genuine response to interference are compatible only under restricted conditions. An obstacle can remove the momentum required to reach the catcher. Something then has to supply replacement momentum, the target must change, or the throw must miss.

This chapter considers three receiving environments, **Unity 6.0 built-in 3D physics, Unreal Engine 5.x and Godot 4.6**. The comparison draws on their primary documentation. The worked examples isolate physical and numerical mechanisms. They are analytical predictions, with no claim of measured engine performance or identical behaviour across versions.

## 7.1 Four meanings of “the same animation”

| Claim | Evidence that would support it | Counterexample that a weaker test misses |
|---|---|---|
| Same image | Matched projected shapes and motion through the camera exposure | A depth error hidden from one camera becomes visible from another |
| Same motion | Agreement of world poses, attachment points and event times over the relevant interval | Matching endpoints hide a reversed spin or wrong obstacle clearance |
| Same release | Matching pose, COM and angular velocities, mass properties, constraints and state at handover | Two bodies in the same pose accelerate differently under the same impulse |
| Same physical response | Agreement across changed wind, obstacle, load, release velocity and contact geometry | A keyed trajectory passes the original shot and ignores all perturbations |

**Visual playback** resolves the first two questions if the receiving interpolation is faithful. **Kinematic motion** additionally lets an authored body push other objects without yielding to their reactions. The motion is prescribed, so a hidden actuator effectively supplies whatever momentum is required. **Free dynamics** allows both participants to respond and can invalidate the approved ending. **Driven dynamics** adds an explicit actuator with finite effort and a measurable failure condition. These distinctions follow [the mechanics of prescribed and dynamic motion](01-mechanics.md) and [the limits of target control](02-targeting.md).

A hybrid shot can switch between these regimes. For example, the hand prescribes the prop's pose before release, the flying prop responds dynamically to interference, and a compliant grip absorbs the relative motion at capture. Most transfer errors in this scenario occur where the governing equations change. A beautifully smooth curve through the handover can still imply an impossible force or an unrecorded impulse.

## 7.2 The same world seen through different axes

The guide uses a right-handed world with +X travel, +Y left and +Z up. Let $C$ change axes and $s$ count destination length units per metre. The following maps align one specific guide reference object with each chosen destination forward axis. Other alignments are possible. These are maps of the physical data before any automatic importer correction.

| Destination | $C(x,y,z)$ | $\det C$ | $s$ | Documented convention |
|---|---|---:|---:|---|
| Blender scene in this guide | $(x,y,z)$ | +1 | 1 | Guide orientation, one metre per unit |
| Unity | $(-y,z,x)$ | −1 | 1 | +X right, +Y up, +Z forward. [Orientation](https://docs.unity3d.com/6000.0/Documentation/Manual/QuaternionAndEulerRotationsInUnity.html) and [model scale](https://docs.unity3d.com/6000.0/Documentation/Manual/FBXImporter-Model.html) |
| Unreal | $(x,-y,z)$ | −1 | 100 | +X forward, +Y right, +Z up, centimetres. [Epic coordinates](https://dev.epicgames.com/documentation/unreal-engine/coordinate-system-and-spaces-in-unreal-engine) and [units](https://dev.epicgames.com/documentation/en-us/unreal-engine/units-of-measurement-in-unreal-engine) |
| Godot gameplay frame | $(-y,z,-x)$ | +1 | 1 | −Z camera forward, +X right, +Y up. [Godot basis](https://docs.godotengine.org/en/4.6/classes/class_basis.html) and [metric world](https://docs.godotengine.org/en/4.6/tutorials/3d/introduction_to_3d.html) |
| glTF asset-facing frame | $(y,z,x)$ | +1 | 1 | +Z asset front, −X asset right, +Y up. [Khronos glTF 2.0 §3.4](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) |

An asset's front and a camera's forward direction are distinct. The last two rows differ by a half-turn about destination Y. A character facing a Godot camera can be correctly aligned as an asset while facing opposite to the camera's line of sight. An additional conversion applied to a model already corrected by its importer can reverse it again. [Unity's model import documentation](https://docs.unity3d.com/6000.0/Documentation/Manual/FBXImporter-Model.html) illustrates how axis conversion can reside in the data or in a root transform. Two identical rendered objects can therefore have different local joint and socket axes.

### Positions, rotations and changing handedness

For an orthogonal $C$, $C^{-1}=C^T$. With constant origin offset $\mathbf o$ and the same basis change for body and world,

$$
\mathbf x'=\mathbf o+sC\mathbf x,\quad
\mathbf v'=sC\mathbf v,\quad
\mathbf a'=sC\mathbf a,\qquad
R'=CRC^T.
$$

Velocities and accelerations follow by differentiation for fixed frames. The rotation follows from $\mathbf r'_{world}=CR\mathbf r_{body}$ and $\mathbf r_{body}=C^T\mathbf r'_{body}$. A different fixed mesh basis gives the more general expression $C_W R C_B^{-1}$. A quaternion can encode a proper rotation with determinant +1. A remaining reflection belongs in the geometry or an explicit basis correction. See [homogeneous frame changes](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/).

For an orthogonal transformation the cross product obeys

$$
(C\mathbf a)\times(C\mathbf b)=\det(C)\,C(\mathbf a\times\mathbf b).
$$

This follows from the scalar triple product, which changes sign under a reflection. With the ordinary component cross product in the destination, angular velocity is therefore $\boldsymbol\omega'=\det(C)C\boldsymbol\omega$. Torque has the same axial sign convention, before converting its units. See [Goldstein, Poole and Safko on axial vectors](https://www.math.toronto.edu/khesin/biblio/GoldsteinPooleSafkoClassicalMechanics.pdf#page=187). A particular engine's angle parameterisation may follow its own sign convention. The unambiguous physical test is which way a body-fixed point moves.

For example a guide arrow initially along +X rotates +90° around guide +Z. It ends along guide +Y. In Unity that is a +Z arrow ending along −X. Transforming the spin as an ordinary direction instead of an axial vector would produce +X with the usual component cross product. The centre of a spinning ball would still move correctly while its surface rolled backwards.

The guide expresses active rotations with the scalar quaternion component first. glTF stores the scalar last. Reordering the four components only changes storage. It does not perform the basis transformation above. [Quaternion representation and double cover](https://docs.scipy.org/doc/scipy/reference/generated/scipy.spatial.transform.Rotation.from_quat.html) · [glTF node transformation rules](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)

### Numerical transfer of the vacuum flight

With coincident world origins, [the case study](10-case-study.md) gives these equivalent descriptions. The unit in each row applies to position, position per second and position per second squared as appropriate.

| Frame | Release | Initial velocity | Gravity | Target at 1 s | Guide +Y wind |
|---|---|---|---|---|---|
| Guide, m | (0,0,1) | (4,0,4.905) | (0,0,−9.81) | (4,0,1) | +Y |
| Unity, m | (0,1,0) | (0,4.905,4) | (0,−9.81,0) | (0,1,4) | −X |
| Unreal, cm | (0,0,100) | (400,0,490.5) | (0,0,−981) | (400,0,100) | −Y |
| Godot gameplay, m | (0,1,0) | (0,4.905,−4) | (0,−9.81,0) | (0,1,−4) | −X |

Every component along guide Y vanishes in this example. An arbitrary sign error in that coordinate is invisible. The corrected wind case is more discriminating. Its half-second position is approximately $(2.080328,-0.100410,2.226738)$ m in guide axes. In Unity this is $(0.100410,2.226738,2.080328)$ m. The lateral sign error alone gives a 200.82 mm discrepancy at the midpoint, even when both endpoints match.

## 7.3 Units, mass properties and the first unexpected spin

A change of units preserves physical mass. When a consistent numerical system uses kilograms, seconds and $s$ length units per metre, dimensional analysis gives

| Physical quantity | Dimensions | Numerical change after the axis conversion |
|---|---|---|
| Mass | $M$ | Unchanged |
| Linear momentum and impulse | $ML/T$ | Factor $s$ |
| Force | $ML/T^2$ | Factor $s$ |
| Torque and angular impulse | $ML^2/T^2$, $ML^2/T$ | Factor $s^2$ |
| Inertia tensor about COM | $ML^2$ | $I'=s^2 C I C^T$ |
| Angular velocity in rad/s | $1/T$ | Axial sign rule, no length factor |

The tensor result follows by substituting $\mathbf r'=sC\mathbf r$ in the [inertia integral](04-meshes.md). This is fundamentally different from physically scaling the asset while keeping its material density fixed. With centimetre length units, the reference impulse $(8,0,9.81)$ N s corresponds to $(800,0,981)$ kg cm/s in the selected Unreal axes. The physical impulse is unchanged. [Epic's units reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/units-of-measurement-in-unreal-engine) lists distance in centimetres and force in newtons. Raw dimensional factors alone do not establish what a named engine operation expects.

There is a simple physical way to distinguish conventions. A 2 kg body gaining 1 m/s in free space has received 2 N s. If the same change was produced by a sustained load for 0.50 s, the average net force was 4 N. A response independent of mass would instead indicate a prescribed acceleration or velocity change, assuming all other influences were excluded. Unity explicitly distinguishes these interpretations in its [force and impulse documentation](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rigidbody.AddForce.html). Unreal also distinguishes [mass-sensitive impulse from velocity change](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Physics/AddImpulse).

### Worked transfer — correct trajectory, wrong torque

Consider the 2 kg rectangular prop from [chapter 4](04-meshes.md), with $I_{zz}=0.0283333$ kg m². It starts at rest, level in guide axes. An impulse $\mathbf J=(0,1,0)$ N s acts at a point 0.15 m along +X from its COM. The instantaneous changes are

$$
\Delta\mathbf v_C=\mathbf J/m=(0,0.5,0)\ {\rm m/s},\quad
\Delta L_z=0.15\ {\rm N\,m\,s},\quad
\Delta\omega_z=0.15/I_{zz}\approx5.294\ {\rm rad/s}.
$$

If the same world point is interpreted as only 0.10 m from the COM because the mass centre was displaced by 50 mm toward the contact, the spin increment becomes 3.529 rad/s for the same inertia. Assuming subsequent free rotation about the principal axis, the disagreement after 0.25 s is about 0.441 rad, or 25.3°. The COM velocity change is identical. A mass-only comparison would pass.

A further ambiguity concerns the point itself. [Unity](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rigidbody.AddForceAtPosition.html) and [Unreal](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Physics/AddForceatLocation) describe an absolute world position for a force at a point. [Godot](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectbodystate3d.html#class-physicsdirectbodystate3d-method-apply-force) describes an offset from the body origin in world axes. The physical lever arm instead begins at the COM. For world point $\mathbf P$, body origin $\mathbf O$ and COM $\mathbf x_C$, the three numerical vectors are $\mathbf P$, $\mathbf P-\mathbf O$ and $\mathbf P-\mathbf x_C$. Their agreement when everything starts at the origin can conceal a severe error elsewhere in a scene.

A physically equivalent translation of the entire experiment cannot change the torque about the translated COM. If moving the experiment 10 m sideways suddenly adds 10 N m under a perpendicular 1 N push, an absolute point was probably confused with an offset. This translation-invariance check is independent of solver choice.

## 7.4 Four different clocks can change the result

The rate of a source animation, the rate at which an importer samples it, the physics rate and the render rate are independent. The important question is **which continuous function is sampled each time**. A 120 Hz solver cannot recover a collision already omitted from a 24 Hz animation it is following.

| Environment | Documented behaviour | Analytical consequence |
|---|---|---|
| Unity 6.0 | Animation import can resample rotations as quaternion keys and reduce keys within error criteria. Rigidbody interpolation can lag one physical update. [Animation import](https://docs.unity3d.com/6000.0/Documentation/Manual/class-AnimationClip.html) · [Rigidbody interpolation](https://docs.unity3d.com/6000.0/Documentation/Manual/rigidbody-interpolation.html) | The error of an imported curve, the physical state and the displayed state are separate. Measuring a rendered hand against a current dynamic prop can mix two times |
| Unreal 5.x | The documented FBX animation path can use 30 fps, another selected rate or a rate inferred from the file. Physics substeps divide longer frame intervals subject to limits. Collision callbacks can be delivered after several substeps. [FBX sampling](https://dev.epicgames.com/documentation/unreal-engine/fbx-import-options-reference-in-unreal-engine) · [Substepping](https://dev.epicgames.com/documentation/unreal-engine/physics-sub-stepping-in-unreal-engine) | A 30 Hz animation does not imply a 30 Hz physical integration. Callback arrival time need not be the physical instant of contact |
| Godot 4.6 | Imported animation curves can be baked into linear samples. Physical ticks and rendered frames are separate, with a documented default of 60 physical ticks per second. [Animation sampling](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/import_configuration.html) · [Physics interpolation](https://docs.godotengine.org/en/4.6/tutorials/physics/interpolation/physics_interpolation_introduction.html) | Matching the original display rate does not prove that the original tangents, contact times or velocities have survived |

### Worked transfer — why 24 → 30 can be less accurate than either rate alone

Consider the vacuum height $z(t)=1+4.905t-4.905t^2$. An exporter retains exact heights at 24 Hz and joins them linearly. A receiver samples that approximation at 30 Hz and again uses linear interpolation. Both time grids start at release. No compression or additional numerical integration is assumed.

At $t=0.25$ s the exact height is 1.9196875 m, and the 24 Hz source has an exact key there. The nearest 30 Hz samples are at $7/30$ and $8/30$ s. They lie respectively 60% and 40% through adjacent source intervals. From [the interpolation derivation in chapter 6](06-blender.md), each imported sample is low by

$$
\frac{9.81}{2}\frac{0.6(0.4)}{24^2}
=0.00204375\ {\rm m}.
$$

The receiver then interpolates halfway between those two values. A chord through the *exact* 30 Hz endpoints would already be low by $9.81/(8\cdot30^2)=0.0013625$ m. The two errors have the same sign, so the received height becomes 1.91628125 m, **3.40625 mm low at a formerly exact key**. The largest possible single-stage linear errors at 24 Hz and 30 Hz were only 2.129 mm and 1.363 mm.

For a scalar coordinate with second derivative bounded by $M$, two linear resampling stages of spacing $h_1,h_2$ have the conservative bound $M(h_1^2+h_2^2)/8$ under these assumptions. The second interpolator takes a convex combination of two errors from the first, so it cannot amplify their maximum. Its own error against the true curve adds separately. This argument requires no derivative of the first piecewise-linear curve. A discontinuous velocity, an overshooting cubic or lossy key reduction requires a different analysis. See [MIT's interpolation error analysis](https://ocw.mit.edu/courses/2-086-numerical-computation-for-mechanical-engineers-fall-2014/fbffccb918511874abd8fd8b3f256688_MIT2_086F14_Interpolation.pdf#page=14).

### A timing error can exceed a curve error by an order of magnitude

One 120 Hz step before arrival, the reference prop is 33.333 mm short horizontally and 40.534 mm above the target. Its distance from the final pose is approximately 52.48 mm. This follows from $4h$ and $4.905h-4.905h^2$ at $h=1/120$ s. A one-step presentation delay can therefore look like a five-centimetre simulation miss. If the hand and prop share the same delay, their relative alignment may remain accurate. If only the prop is delayed, the grip can visibly detach.

A steady force on a free body is relatively insensitive to subdivision because $\sum_i Fh_i=FT$ for constant $F$. A force recomputed from changing velocity is different. For a simple illustrative damper $F=-cv$, a velocity-first update held over duration $H$ gives $v_1=(1-cH/m)v_0$. Re-evaluating over two equal substeps gives $v_2=(1-cH/(2m))^2v_0$. For $cH/m=0.4$ these factors are 0.60 and 0.64. The continuous solution is $e^{-0.4}\approx0.6703$ by separation of variables. Subdividing physics while retaining one old load throughout the frame gives the first result. Subdividing **and** reevaluating the load gives the second. This model explains a source of divergence for wind or controllers. It does not identify any engine's internal damping formula.

## 7.5 Materials belong to interacting pairs

A rigid contact depends on both participants. Unity documents four modes for combining material values and a precedence order when modes differ. Unreal exposes separate friction and restitution combination rules. Godot describes how roughness changes which friction value prevails and how an absorbent material changes the bounce contribution. Thus two identical lists of per-object numbers can define different interaction laws. [Unity material combinations](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/PhysicsMaterialCombine.html) · [Unreal physical materials](https://dev.epicgames.com/documentation/unreal-engine/physical-materials-reference-for-unreal-engine) · [Godot physical materials](https://docs.godotengine.org/en/4.6/classes/class_physicsmaterial.html)

Suppose two restitution values are 0.2 and 0.8. Consider a 2 kg sphere hitting an immovable horizontal floor at 3 m/s normal speed with no spin. The [single-impact law](03-simulation.md) gives rebound speed $3e$, normal impulse $6(1+e)$ N s and rise above the contact height $(3e)^2/(2g)$ when gravity acts alone afterwards.

| Pair rule | Effective $e$ | Impulse | Rebound speed | Rise above contact |
|---|---:|---:|---:|---:|
| Product | 0.16 | 6.96 N s | 0.48 m/s | 11.74 mm |
| Minimum | 0.20 | 7.20 N s | 0.60 m/s | 18.35 mm |
| Arithmetic mean | 0.50 | 9.00 N s | 1.50 m/s | 114.68 mm |
| Maximum | 0.80 | 10.80 N s | 2.40 m/s | 293.58 mm |

These rows isolate the mathematical effect of a chosen combination rule. They are not predictions of any vendor's default. The maximum rule produces 25 times the rebound height of the product rule. Restitution thresholds, finite penetration correction, damping, contact multiplicity and rotational coupling can further change the measured result. A change of collision proxy can move the contact normal or the moment arm even if the material law is preserved.

Friction can alter the **type** of motion. For a block on a 20° incline, ignoring any tendency to tip, the static condition $mg\sin\theta\le\mu_s mg\cos\theta$ requires $\mu_s\ge\tan20^\circ\approx0.364$. A minimum rule applied to friction values 0.2 and 0.8 allows sliding. Their mean, 0.5, permits sticking. This follows from [Coulomb friction and normal support](03-simulation.md). The two trajectories can diverge by metres without any error in the imported initial pose.

## 7.6 Where the three environments differ in practice

| Physical question | Unity 6.0 | Unreal Engine 5.x | Godot 4.6 |
|---|---|---|---|
| Can a hooked mug keep its opening? | A moving mug usually needs several convex or primitive pieces. Concave mesh collision has restrictions. [Mesh colliders](https://docs.unity3d.com/6000.0/Documentation/Manual/mesh-colliders-introduction.html) | The FBX static-mesh route recognises separate convex proxy geometry. Visual and simple collision surfaces can therefore differ. [Static-mesh collision](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine) | Convex parts can represent recesses. Imported node conventions may also create collision geometry. [Shape types](https://docs.godotengine.org/en/4.6/tutorials/physics/collision_shapes_3d.html) · [Imported collision nodes](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/node_type_customization.html) |
| What does a held prop mean? | A prescribed moving rigid body and a force-limited joint have different responses to obstruction. [Kinematic motion](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rigidbody.MovePosition.html) · [Joint drives](https://docs.unity3d.com/6000.0/Documentation/Manual/class-ConfigurableJoint.html) | A simple body can detach from its parent when simulation starts. A skeletal component can instead contain several independently simulated bodies. [Simulation and attachment](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Physics/SetSimulatePhysics) | A prescribed moving collider can impart motion to other bodies. The dynamic body model is distinct. [Animated bodies](https://docs.godotengine.org/en/4.6/classes/class_animatablebody3d.html) · [Dynamic bodies](https://docs.godotengine.org/en/4.6/classes/class_rigidbody3d.html) |
| Can rig or wind behaviour be inferred from an imported clip? | A clip's pose history does not define the force limits and damping of a joint drive | Skeletal physical animation has its own body and constraint representation. [Physics components](https://dev.epicgames.com/documentation/unreal-engine/physics-components-in-unreal-engine) | Documented area wind affects soft bodies. Rigid-body air response needs a distinct force model. Joint support also differs by physics backend. [Area wind](https://docs.godotengine.org/en/4.6/classes/class_area3d.html#class-area3d-property-wind-force-magnitude) · [Jolt differences](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html) |

The most consequential loss for a prop is sometimes binary. A single convex hull across a mug handle blocks a hook entirely. For an opening of effective width 24 mm and a hook diameter of 20 mm, a centred straight approach has only 2 mm clearance on each side. A 3 mm inward surface error on either side defeats that approach even if the visual mesh matches perfectly. A global average mesh error is almost irrelevant to this interaction. See [chapter 4's contact-oriented mesh analysis](04-meshes.md).

**The reverse trip to Blender also loses information.** Unreal's [Take Recorder](https://dev.epicgames.com/documentation/unreal-engine/recording-animation-using-take-recorder-in-unreal-engine) and [Sequencer FBX exchange](https://dev.epicgames.com/documentation/unreal-engine/import-and-export-cinematic-fbx-animations-in-unreal-engine) can preserve an editorial performance. Godot documents [glTF scene export](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/exporting_3d_scenes.html) and [Blender ingestion via glTF](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/available_formats.html). A Unity recording of visible transforms may represent interpolated presentation poses. In all three cases, a returned motion can establish what the artist saw while leaving the timing of the original impulse or the distribution of contact forces unknown. An exported scene, a recorded performance and the dynamic state at one instant answer separate questions.

## 7.7 How accurate must a handover be?

Let $\epsilon_C$ bound the COM position error at matching times, $\epsilon_R$ the angular error in radians, $r$ the grip distance from COM, $\epsilon_B$ the grip-offset error and $\Delta t$ the time mismatch. Suppose the relative speed of prop grip and catcher is bounded by $V$ on that interval. Then a conservative bound on the error in their relative position is

$$
\epsilon_{\rm grip}\le
\epsilon_C+2r\sin(\epsilon_R/2)+\epsilon_B+V|\Delta t|.
$$

This assumes the catcher pose is otherwise exact, the orientation difference is the shortest one in $[0,\pi]$, and the time shift affects the relative motion as a whole. The rotational term is the chord derived in [chapter 6](06-blender.md). The timing term bounds the integral of relative velocity. The triangle inequality combines them. If the two objects have independent time errors, the timing term becomes a sum of their separate speed bounds times their respective time errors. Independent catcher pose uncertainty adds another term.

For an illustrative 20 mm capture radius, suppose the COM error is at most 3 mm, the grip-offset error is negligible, $r=0.30$ m, and the angular error is at most 1°. The first two contributions consume 8.236 mm, leaving 11.764 mm. At a relative speed bounded by 6 m/s, that permits only **1.96 ms** of timing uncertainty for a worst-case guarantee. A single tick at 120 Hz lasts 8.333 ms. A tick-level report of a catch can therefore be too coarse even when the simulation itself is visually smooth. An actual catch may still succeed if the errors oppose one another. This bound describes sufficient accuracy for a guarantee.

Position is only one condition. A 2 kg prop arriving at $(4,0,-4.905)$ m/s requires a net impulse of magnitude 12.658 N s to stop in the world frame. A moving receiver, off-centre grip, finite force capacity and allowable stopping distance change the problem. [Chapter 5](05-forces-props.md) examines those conditions. An exact visual overlap followed by rigid attachment can hide an unphysical momentum jump.

**Feasibility judgment.** The strongest route for a fixed cinematic is a validated take with explicit treatment of short events. The strongest route for gameplay is a physical model assessed on changed conditions and tolerances. A hybrid is attractive when the narrative requires a specific release but the subsequent result can vary. Its riskiest point is a transfer during loaded contact, when a pose and velocity snapshot may omit constraint reactions, contact history and ongoing drive effort. A handover in smooth free flight has fewer hidden dependencies. The [feasibility assessment](09-design.md) weighs those differences against the value of supporting each kind of shot.
