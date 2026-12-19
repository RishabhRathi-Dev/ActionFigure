# 6 · Blender and the information a baked shot preserves

[Guide](README.md) · [Mesh preparation](04-meshes.md) · [Forces and props](05-forces-props.md) · [Game engines](07-game-engines.md) · [Feasibility](09-design.md) · [Case study](10-case-study.md) · [Active character transfer](23-interchange.md) · [Blender integration and bake](28-blender-host.md)

Imagine that a prop leaves a hand, turns in flight and strikes a table halfway between two film frames. The animation looks right in Blender. An exported version misses the table, and the prop flies in the wrong direction when an engine takes over. Both failures can occur even if **every exported key exactly matches the original pose at that time**.

Three questions decide whether the transfer has succeeded.

* Does the **visible motion** agree, including during the camera exposure?
* Does the **physical state** agree at the instant another solver takes control?
* Does the **model** agree well enough to predict what happens after a change, such as opening a window or moving the table?

These are distinct scientific claims. The first requires a comparison of observable geometry through time. The second also requires velocities, reference frames and release conditions. The third requires agreement about mass distribution, forces, geometry and contact laws. This chapter uses Blender 4.5 LTS as a documented reference. Worked numbers are analytical consequences of the stated assumptions or results from the [case study](10-case-study.md). They are not measurements of Blender's solver.

## 6.1 Why the original scene contains more than a trajectory

Blender's rigid-body system changes the evaluated pose of a dynamic object while the ordinary location and rotation properties can retain their authored values. Hierarchy, constraints and animation can also affect that evaluated result. Consequently, the visible trajectory, the artist's original curves and the simulated state are three different observations of a scene. [Blender's rigid-body introduction](https://docs.blender.org/manual/en/4.5/physics/rigid_body/introduction.html) and [dependency graph documentation](https://docs.blender.org/api/4.5/bpy.types.Depsgraph.html) describe this distinction.

| Representation | Evidence it can preserve | A question it cannot answer by itself |
|---|---|---|
| Artist's keys, rig, constraints and parent relationships | Intended placement, timing and adjustable controls | Where did the prop go after a collision overrode its authored pose? |
| Saved rigid-body simulation cache | Results computed for that scene and cache range | Would another solver react identically to a changed environment? |
| Baked world-space poses of a rigid prop | Visible position and orientation at the retained times | Was the force applied through the centre or balanced by another torque? |
| Local animation curves on a hierarchy | Relative transforms and their interpolation | What is the global tip velocity without the parent transforms and timing? |
| Surface samples of deforming geometry | The deformed shape at sampled times | Which stiffness, pins, contact history and air loads created it? |
| Physical scene description | The documented conditions for a new simulation | Will two implementations make the same collision and integration decisions? |

Blender describes [world caching](https://docs.blender.org/manual/en/4.5/physics/rigid_body/world.html) and [converting dynamics to animation keys](https://docs.blender.org/manual/en/4.5/physics/rigid_body/tips.html) as separate operations. Editing a baked take changes the observed motion. Changing a source mass or collider changes the physical question and usually calls for another solve.

### A proof that pose alone cannot identify the physics

In vacuum, $m\ddot{\mathbf x}=m\mathbf g$ reduces to $\ddot{\mathbf x}=\mathbf g$ for every positive mass. A 2 kg prop and a 4 kg prop can follow exactly the same one-second trajectory at every instant. The [reference launch](02-targeting.md) from rest requires impulses of about 12.658 and 25.317 N s respectively. Even an infinitely dense position recording cannot identify which impulse was used without additional information about mass.

The ambiguity survives in wind. The [case study](10-case-study.md) uses a constant quadratic drag coefficient $K=\rho C_D A/2$ in the equation

$$
\ddot{\mathbf x}=\mathbf g+
\frac{K}{m}\|\mathbf w-\mathbf v\|(\mathbf w-\mathbf v).
$$

The trajectory depends on the ratio $K/m$. Doubling both gives the same path and twice the aerodynamic force. Even with known wind and mass, many pairs of drag coefficient and reference area give the same product. A take that fits one throw is weak evidence for the response of a different prop. The definitions of area and coefficient are coupled, as discussed in [NASA Glenn's drag equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/).

A similar ambiguity affects contacts. A body at rest on a shelf could be supported by a normal reaction, a hidden constraint or a prescribed pose. The difference becomes visible when the shelf disappears. This is why the decision to retain an editable physical scene depends on the expected revisions, even for a visually simple shot.

## 6.2 The physical meaning of a Blender pivot

An object's origin, the geometric centre of its collider, the centre of mass (COM) and the point the audience watches can all be different. Blender describes primitive collision shapes as centred geometrically, while Convex Hull and Mesh use the object's origin for their centre of gravity. This is a solver convention. The density of material inside an imported surface is generally unknown. See [Blender's collision shapes and margins](https://docs.blender.org/manual/en/4.5/physics/rigid_body/properties/collisions.html) and [mass inference in chapter 4](04-meshes.md).

Let $B$ be a body frame at the COM, $V$ a visual pivot, $G$ the grip and $W$ the world. A transform $T_{AB}$ maps coordinates from B into A. In a rigid prop,

$$
T_{WV}(t)=T_{WB}(t)T_{BV},\qquad
T_{WG}(t)=T_{WB}(t)T_{BG},\qquad
T_{BV}=(T_{WB}^{0})^{-1}T_{WV}^{0}.
$$

The superscript zero denotes one shared reference pose. The last equation follows from the first by multiplying by the inverse. This is the [homogeneous-transform convention of Lynch and Park](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/). The fixed offsets are valid while the object is rigid. A sliding grip, changing scale or animated deformation invalidates the corresponding constant-offset assumption.

### Worked transfer — a rotating handle

Assume a prop whose grip lies 0.30 m behind the COM along local X. Its COM is at $(1,0,1)$ m. At identity the grip is at $(0.70,0,1)$. A positive quarter-turn about world Z moves the grip to $(1,-0.30,1)$ m. If an exchange preserves the initial grip position but rotates the object about that point, the final grip error is

$$
\sqrt{0.30^2+0.30^2}=0.4243\ {\rm m}.
$$

The orientation is identical in both takes. The source of the error is the point about which that orientation acts.

Velocity has the same dependency. For a body-fixed displacement $\mathbf r$ expressed in world axes,

$$
\mathbf v_G=\mathbf v_C+\boldsymbol\omega\times\mathbf r,\qquad
\mathbf a_G=\mathbf a_C+\dot{\boldsymbol\omega}\times\mathbf r+
  \boldsymbol\omega\times(\boldsymbol\omega\times\mathbf r).
$$

Differentiate $\mathbf x_G=\mathbf x_C+\mathbf r$ using $\dot{\mathbf r}=\boldsymbol\omega\times\mathbf r$ to obtain both expressions. See [rigid-body kinematics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-2-dynamics-of-a-single-rigid-body-part-1-of-2/). At one revolution per second about Z and with a perpendicular grip offset, the grip and COM velocities differ by $2\pi(0.30)=1.885$ m/s. The grip also has a centripetal acceleration of $(2\pi)^2(0.30)=11.84$ m/s² relative to the COM. That exceeds the chosen gravitational acceleration. Inferring gravity from the animated handle would therefore be misleading even in perfect vacuum.

A constant scale conversion has a different consequence. Blender's displayed length units can change without changing the sizes used for dynamics. [Blender's scene units](https://docs.blender.org/manual/en/4.5/scene_layout/scene/properties.html) distinguish the display conversion from the physical calculation. A prop accidentally 100 times too large at the same mass has 10,000 times the moment of inertia about corresponding axes for a geometrically similar mass distribution. The same torque produces 1/10,000 of the angular acceleration about a principal axis from rest. The COM can still fall correctly under gravity. A free-fall test alone cannot reveal that mistake.

## 6.3 Time is part of the geometry of a shot

The [case study](10-case-study.md) uses a 120 Hz physical timeline and a 24 fps display timeline. With frame 1 at release, $t=k/120$ seconds corresponds to Blender frame $f=1+24t=1+k/5$. The interval from frames 1 to 25 lasts exactly one second. It contains 121 physical states, 120 integration intervals, 25 display poses and 24 display intervals. Frame 25 is the first instant of the next second. Counting it twice when joining clips inserts a hold.

| Physical tick | Film frame | Vacuum COM in metres | What can be inferred |
|---:|---:|---|---|
| 0 | 1 | (0, 0, 1) | Release position. An initial velocity needs additional information |
| 1 | 1.2 | (0.033333, 0, 1.040534) | A physical state invisible in a whole-frame-only take |
| 5 | 2 | (0.166667, 0, 1.195859) | First whole-frame displacement |
| 60 | 13 | (2, 0, 2.226250) | Apex, with zero vertical velocity |
| 120 | 25 | (4, 0, 1) | Arrival with vertical speed −4.905 m/s |

The values follow $x=4t$ and $z=1+4.905t-4.905t^2$ from [constant-acceleration motion](02-targeting.md). Blender distinguishes the number of physical substeps per frame from the number of constraint iterations within a step. Neither number specifies which samples an exported curve retains. Its animation system supports different interpolation laws, and an exporter may evaluate the scene on another time grid. [Rigid Body World](https://docs.blender.org/manual/en/4.5/physics/rigid_body/world.html) · [Keyframe interpolation](https://docs.blender.org/manual/en/4.5/animation/keyframes/introduction.html) · [glTF export sampling](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html)

### A bound on the damage from linear resampling

Let $h$ be the time between **retained** samples. A linear interpolant $L$ joins the exact heights at the ends of an interval. Substituting the ballistic polynomial above, for local time $0\le u\le h$,

$$
z(t+u)-L(t+u)=\frac{g}{2}u(h-u).
$$

The maximum occurs at $u=h/2$ and equals $gh^2/8$. For a general scalar coordinate with bounded second derivative $|x''|\le M$, the corresponding absolute error is at most $Mh^2/8$. See [MIT's piecewise-linear interpolation error bound, Appendix A](https://ocw.mit.edu/courses/2-086-numerical-computation-for-mechanical-engineers-fall-2014/fbffccb918511874abd8fd8b3f256688_MIT2_086F14_Interpolation.pdf#page=14).

| Samples per second | Maximum height error in smooth flight | Error in initial vertical velocity estimated from the first two positions |
|---:|---:|---:|
| 24 | 2.129 mm | 0.204375 m/s |
| 30 | 1.363 mm | 0.163500 m/s |
| 60 | 0.341 mm | 0.081750 m/s |
| 120 | 0.085 mm | 0.040875 m/s |

The last column follows from $[z(h)-z(0)]/h=v_{z0}-gh/2$. Position interpolation improves quadratically with sampling frequency. This estimate of release velocity improves only linearly. Releasing a new ballistic object with that estimated velocity creates **204.375 mm of arrival error after one second** for the 24 Hz row, even though the original curve's maximum height interpolation error was only 2.129 mm. If the acceleration is known, the missing $gh/2$ is recoverable. A hand-driven interval with unknown acceleration need not obey that correction. See [Driscoll and Braun on finite differences](https://fncbook.com/python/finitediffs/).

For this vacuum shot, a 1 mm height budget alone requires $h\le\sqrt{8(0.001)/9.81}=0.02856$ s, about 35 samples/s or more, assuming exact samples. A 1 mm *arrival* budget after a one-second extrapolation from two poses would instead require $gh/2\le0.001$ m/s, about 4,905 samples/s. This extreme requirement is a consequence of throwing away an available derivative. Retaining a reliable velocity is far more informative than simply increasing the key density.

### Why many keys may convey less than two well-described endpoints

For smooth scalar motion, a cubic Hermite curve carries two endpoint values and two endpoint velocities. With $s=u/h$, the expression in [glTF 2.0 Appendix C.5](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) can be written

$$
\begin{aligned}
H(s)={}&(2s^3-3s^2+1)x_0+(s^3-2s^2+s)h v_0\\
 &+(-2s^3+3s^2)x_1+(s^3-s^2)h v_1 .
\end{aligned}
$$

For $x_0=x_1=1$ m, $v_0=4.905$ m/s, $v_1=-4.905$ m/s and $h=1$ s, the cubic terms cancel. The original parabola is recovered exactly in real arithmetic. A linear curve through those same two heights would be flat and miss the apex by 1.22625 m.

This result assumes true derivatives in the **same coordinate frame and time units** as the animated channel. A slope of 4.905 m/s equals 0.204375 m per frame at 24 fps. Substituting the per-frame slope as a per-second tangent reduces the reconstructed apex rise by a factor of 24. Blender Bézier handles describe a curve in a time–value graph. Their raw coordinates are not automatically the physical derivative. A moving parent further separates a local channel derivative from a world velocity. [Blender's F-Curve description](https://docs.blender.org/manual/en/4.5/editors/graph_editor/fcurves/properties.html) explains how interpolation and handles shape the result.

## 6.4 Contact breaks the smooth-curve argument

Take the [impact in chapter 3](03-simulation.md). A 2 kg sphere arrives vertically at 3 m/s and leaves upwards at 1.5 m/s. An ideal instantaneous collision changes velocity by 4.5 m/s, with a normal impulse of 9 N s. Define $y$ as clearance of the lowest point above the plane, with impact at time zero. Away from contact,

$$
y(t)=
\begin{cases}
-3t-gt^2/2,& t<0,\\
1.5t-gt^2/2,& t\ge0 .
\end{cases}
$$

Suppose the impact lies halfway between two retained samples. A linear curve between those samples estimates the height at contact as

$$
L(0)=\tfrac12[y(-h/2)+y(h/2)]=\frac{4.5h}{4}-\frac{gh^2}{8}.
$$

| Retained rate | Clearance before impact | Clearance after impact | Apparent clearance at actual impact |
|---:|---:|---:|---:|
| 24 Hz | 60.371 mm | 29.121 mm | **44.746 mm** |
| 60 Hz | 24.659 mm | 12.159 mm | **18.409 mm** |
| 120 Hz | 12.415 mm | 6.165 mm | **9.290 mm** |

All retained positions are correct. The interpolated segment never touches the table. Here the leading term is proportional to $h$ because the velocity jumps. The smooth-flight $h^2$ bound does not cross the impact. The slope across these samples is −0.75 m/s at every rate in the table. It is neither of the physical one-sided velocities.

An explicit contact time and the incoming and outgoing velocities let two separate smooth pieces describe this ideal impact exactly. A continuous position channel can keep one value at the event and distinct incoming and outgoing tangents where supported. A single smooth tangent would erase the velocity jump. A contact record would additionally establish which surface was struck and the impulse exchanged. A curve alone does not identify those facts. [Khronos specifies strictly increasing sample times and separate cubic tangents](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html).

This distinction also affects rendering. Blender's [Cycles motion blur](https://docs.blender.org/manual/en/4.5/render/cycles/render_settings/motion_blur.html) integrates a shutter interval. A quick contact between frame centres can influence the image even when the whole-frame differences vanish. A take approved as still frames and one approved in motion can therefore have different error budgets.

## 6.5 Rotation, aliasing and the importance of hierarchy

Suppose the COM is stationary and a visible tip is 0.30 m away, spinning at one revolution per second. Two neighbouring 24 fps poses differ by 15°. If the tip's **world positions** are joined by a line, the midpoint lies inside the circular arc by

$$
r[1-\cos(\Delta\theta/2)]
=0.30[1-\cos(7.5^\circ)]\approx2.57\ {\rm mm}.
$$

This follows by projecting either radius onto the bisector. If the same tip remains a child at fixed local offset and the parent rotates at constant speed around a fixed axis, spherical interpolation of the parent orientation recovers that circular arc exactly for this short interval. A flattened world-space point track and a rigid hierarchy preserve different geometric information.

Even perfect orientation keys lose the number of complete turns. A shaft making 18 revolutions per second advances +270° per 24 fps interval. The same sampled orientations arise from −90° per interval, or −6 revolutions per second. A shortest-arc interpolator chooses the latter. A bounded speed below half a turn per sample rules out this particular ambiguity for steady single-axis spin. It does not guarantee accurate reconstruction of an arbitrary accelerating, precessing object. [Khronos Appendix C.4](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) describes spherical interpolation. [SciPy's quaternion reference](https://docs.scipy.org/doc/scipy/reference/generated/scipy.spatial.transform.Rotation.from_quat.html) explains why opposite unit quaternions can represent one orientation.

A useful consequence is that the acceptable angular error depends on the object. A relative angular error $\delta$ displaces a point at perpendicular distance $r_\perp$ by a chord $2r_\perp\sin(\delta/2)$. At a 1° error, a grip 0.30 m away can shift 5.24 mm. At a sword tip 1.20 m away the same error becomes 20.94 mm. A centre of mass that matches to a millimetre can coexist with a visibly missed grip.

## 6.6 Wind, secondary props and the direction of physical influence

Blender's [Wind field](https://docs.blender.org/manual/en/4.5/physics/forces/force_fields/types/wind.html) acts along the effector's local Z axis. [Rigid-body field weights](https://docs.blender.org/manual/en/4.5/physics/rigid_body/world.html) affect participation. These artistic controls do not by themselves establish a mapping from field strength to a measured airspeed, projected area and drag coefficient.

For the [case study](10-case-study.md), a still prop in a +5 m/s wind with $K=0.048$ kg/m experiences $K(5)^2=1.20$ N along the wind. Travelling with the air at 5 m/s reduces that force to zero. Travelling at 7 m/s in the same direction produces a **backwards** force of $0.048(2)^2=0.192$ N. This three-state comparison distinguishes relative-air drag from a fixed directional force, even if both agree at rest. A COM acceleration match still leaves the centre of pressure unverified. At a perpendicular offset of 0.20 m, the first force supplies 0.24 N m of torque. See [the force and torque derivation](05-forces-props.md).

For a flag carried on a pole, a baked rigid motion can drive a later cloth pass. Blender distinguishes [cloth collision](https://docs.blender.org/manual/en/4.5/physics/cloth/settings/collisions.html) from ordinary rigid collision geometry and describes a separate [Collision modifier](https://docs.blender.org/manual/en/4.5/modeling/modifiers/physics/collision.html). A one-way pass preserves the impact of pole motion on cloth while omitting the reaction of cloth on the pole. The importance of this omission is quantifiable. Suppose a freely translating 2 kg pole experiences an omitted constant lateral reaction of 0.40 N for 0.50 s with no other lateral loads. From zero initial lateral velocity, the resulting difference is $Ft/m=0.10$ m/s and $Ft^2/(2m)=25$ mm. For a prescribed pole, the path remains fixed but the hand must provide the missing reaction. The acceptable approximation depends on whether the shot is evaluating trajectory, effort or only silhouette.

## 6.7 What survives each route out of Blender

There is no single hierarchy of format quality. A detailed cloth cache can be the best evidence of the approved silhouette and poor evidence of the underlying material. Conversely, an explicit material description may allow a new solve while failing to reproduce the old folds.

| Exchange route | Strongest surviving information | Principal loss or ambiguity |
|---|---|---|
| [Native Blender scene and cache](https://docs.blender.org/manual/en/4.5/physics/rigid_body/world.html) | Artist controls, scene relationships, native model and an evaluated take when dependencies are retained | Another solver has no general obligation to reproduce native contact or caching behaviour |
| [glTF 2.0 or GLB](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) with [Blender's exporter](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html) | Local node animation, skinning, morph weights and defined interpolation rules | Core animation channels express property histories. A physical grasp, collision impulse or solver state requires separate semantics. Action grouping and sampling can alter timing |
| [FBX](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_fbx.html) | Baked transforms, skeletal movement and established content exchange | A bone's visible motion can survive while the rig controls or physics constraints responsible for it disappear. Export and import can each resample |
| [Alembic](https://docs.blender.org/manual/en/4.5/files/import_export/alembic.html) | Time-varying transforms and mesh geometry, including subframe samples where retained | Surface positions do not identify internal stress, friction or pins. Topology changes can break point correspondence between samples |
| [OpenUSD](https://docs.blender.org/manual/en/4.5/files/import_export/usd.html) and [UsdPhysics](https://openusd.org/release/api/usd_physics_page_front.html) | A vocabulary for rigid bodies, collisions, joints and mass properties alongside scene data | A schema's expressive power exceeds any unverified pair of importers. Scene scale, axis, time metadata and supported properties determine the actual transfer |

USD illustrates how apparently complete metadata can still change a shot. In UsdPhysics an explicit mass takes precedence over mass inferred from density. A body with a 2 kg mass and a collider volume of 0.008 m³ at a density of 500 kg/m³ therefore has an explicit 2 kg mass despite a 4 kg volume estimate. A transfer that keeps only shape and density would halve its acceleration under the same force. UsdPhysics also expresses [angular velocity in degrees per second](https://openusd.org/release/api/class_usd_physics_rigid_body_a_p_i.html). A guide spin of $2\pi$ rad/s is 360°/s. An unconverted numerical value would produce only 6.283° in one second. These are conditional transfer errors, separate from the question of which USD features a particular Blender release can exchange.

**Decision for the shot.** Film review depends on the rendered geometry, correct time mapping and event-aware interpolation. Interactive continuation additionally depends on the state at the handover, especially COM velocity, angular velocity, grip alignment and active contacts. A revised simulation requires the model and its assumptions. Retaining evidence for all three is justified when a director may edit the catch after approving the flight. [Chapter 7](07-game-engines.md) examines what changes when an engine inherits the motion.
