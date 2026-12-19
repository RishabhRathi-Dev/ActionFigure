# 5 · Wind, external forces and prop interactions

[Master guide](README.md) · [Prepare a mesh](04-meshes.md) · [Targeting](02-targeting.md) · [Blender](06-blender.md) · [Point-to-point case study](10-case-study.md) · [Damage and breakage](16-condition.md)

Consider three shots with the same 2 kg prop. A gust pushes it across a table. A hand lifts and throws it. Another hand catches it. The first needs a model of relative air movement and friction. The second needs a grip, its motion and a release state. The third needs contact, time to slow the object and a rule for when the receiver can support it. **An endpoint alone leaves all of these choices open.**

The guide uses metres, kilograms, seconds, a right-handed world with +Z up, and a baseline of 120 physics ticks per second with 24 displayed frames per second. Numbers below are worked examples with explicitly chosen inputs. Drag coefficients, friction coefficients and break thresholds must be measured or chosen for a particular shot.

## 5.1 Decide what the artist's control means

| Artistic choice | Mechanical quantity | Effect on motion |
|---|---|---|
| Gravity or a uniform acceleration zone | Vector in m/s² | Every free mass experiences the same acceleration and a force proportional to mass |
| Thruster, push or cable tension | Force in N, application point and duration | The same force changes the speed of a lighter object more rapidly. An offset adds torque |
| Kick or blast | Impulse in N s and point of action | Momentum changes across a brief event |
| Spin motor | Torque in N m or angular impulse in N m s | Spin response depends on the inertia about the relevant axis |
| Wind, gust or moving water | Medium velocity in m/s, material and area model | Relative velocity and orientation determine loading |
| Spring or target handle | Anchor geometry, stiffness, damping and force limits | Motion lags under load and may fail to reach the target |
| Prescribed path | Position and orientation over time | The required force becomes an output of the analysis. It may exceed what the actor can provide |

These distinctions follow [Newton's second law](https://openstax.org/books/university-physics-volume-1/pages/5-3-newtons-second-law), [impulse and momentum](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions) and [Baraff's rigid-body equations](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf).

### A force applied away from the centre

For centre of mass position $\mathbf x$, linear velocity $\mathbf v$, body-to-world orientation $R$ and world angular velocity $\boldsymbol\omega$, define a local load point $\mathbf s$ measured from the centre. At each evaluation,

$$
\mathbf r=R\mathbf s,\qquad
\mathbf p=\mathbf x+\mathbf r,\qquad
\mathbf v_p=\mathbf v+\boldsymbol\omega\times\mathbf r.
$$

A world-space force $\mathbf F$ there adds $\mathbf F$ to the net force and $\mathbf r\times\mathbf F$ to torque about the centre. For an instantaneous impulse $\mathbf J$ on one unconstrained body,

$$
\Delta\mathbf v=\frac{\mathbf J}{m},\qquad
\Delta\boldsymbol\omega=I_W^{-1}(\mathbf r\times\mathbf J).
$$

The second equation integrates angular momentum across a zero-duration event at fixed orientation, using $I_W=R I_B R^{\mathsf T}$. Other constraints can redistribute that impulse. See [Baraff on point velocity, torque and angular momentum](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf) and [the mechanics chapter](01-mechanics.md).

**Equal impulse, different endpoint.** A steady 12 N acting from rest for 0.25 s supplies 3 N s. On 2 kg this gives 1.5 m/s at the end, after covering $12(0.25)^2/(2\cdot2)=0.1875$ m. Delivering the entire impulse at the start covers 0.375 m in the same interval. Delivering it at the end covers zero. All three have the same final velocity. In free motion the additional displacement due to a prescribed force history follows by integrating Newton's law twice,

$$
\Delta\mathbf x_F(T)=\frac1m\int_0^T (T-t)\mathbf F(t)\,dt.
$$

An early push changes velocity for longer. A model that reproduces the total impulse but loses its timing can miss the target even with exact arithmetic. If a moving prop carries a thruster, its world direction also changes with orientation. The force of a room fan depends on surface motion through the air. Both mechanisms make timing consequential.

## 5.2 Turn wind into a load

### One reference area for a compact body

Write the air velocity at the sample as $\mathbf u(\mathbf p,t)$ and let $\mathbf w=\mathbf u-\mathbf v_p$ point in the direction the air moves relative to the surface. For a simple isotropic drag model,

$$
k=\tfrac12\rho C_D A,\qquad
\mathbf F_D=k\|\mathbf w\|\mathbf w,\qquad
\boldsymbol\tau_D=\mathbf r\times\mathbf F_D.
$$

This vector form takes the magnitude from [NASA Glenn's drag equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/) and points it opposite the body's motion through the medium. [MuJoCo's fluid-force models](https://mujoco.readthedocs.io/en/3.3.4/computation/fluid.html) explain relative wind, viscous versus quadratic resistance and rotational effects.

- $\rho$ is fluid density in kg/m³. $C_D$ is dimensionless. $A$ is the reference area in m². Consequently $k$ has units kg/m and the result has units kg m/s².
- Pair a coefficient with the area convention and flow conditions used to obtain it. A coefficient calibrated against frontal area cannot simply be multiplied by total surface area. Shape, angle, Reynolds number and compressibility can all matter. [NASA Glenn discusses shape effects and comparison conditions](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/effects-of-shape-on-drag/).
- A constant $C_D A$ is a modelling decision. For a spinning board, consider an orientation-dependent coefficient-area table or distributed surface loads. A single force at the centre produces zero torque even if the model spins.
- At $\mathbf w=0$ the result is zero without a normalisation or division. The sign can be checked from $\mathbf F_D\cdot(\mathbf v_p-\mathbf u)=-k\|\mathbf w\|^3\leq0$. This is dissipative relative to the medium. A moving fan can still supply energy in world coordinates.

**Worked load.** Assume $\rho=1.2$ kg/m³, $C_D=1$, $A=0.08$ m² and a stationary object in $(0,5,0)$ m/s wind. These are illustrative assumptions for the [point-to-point case study](10-case-study.md). Then $k=0.048$ kg/m and $\mathbf F_D=(0,1.2,0)$ N. A free 2 kg body accelerates laterally at $0.6$ m/s² at that instant. A load point $0.20$ m along +X from the centre gives $+0.24$ N m about Z. With [the example box](04-meshes.md) aligned to world axes and initially at rest, this means $0.24/0.0283333\approx8.47$ rad/s² initially. The offset is an assumed application point such as an asymmetric sail. An evenly exposed symmetric face would require its own centre-of-pressure estimate.

**Now put it on the table.** With no vertical air load and a level surface in static equilibrium, the normal reaction is $mg=19.62$ N. Choose a static friction coefficient of $0.30$. Available static friction is at most $5.886$ N. If the force acts through the centre, the support can supply the required moments, and the box does not tip, the 1.2 N load can be balanced without sliding. The estimated wind speed for incipient translation under these assumptions is

$$
kU^2=\mu_s mg
\quad\Rightarrow\quad
U=\sqrt{\mu_s mg/k}\approx11.07\ \mathrm{m/s}.
$$

This calculation combines the cited drag law with [OpenStax's static friction inequality](https://openstax.org/books/university-physics-volume-1/pages/6-2-friction). Real contact distributions, tipping and the engine's friction model can change the threshold. A box that stays still in a light breeze can be physically correct.

### When better friction data still gives the wrong motion

The [2 kg box](04-meshes.md) has a width $b=0.10$ m along the wind, a height of 0.20 m and a centred mass. Suppose a steadily increasing horizontal force acts at height $H$ above the level table, with no vertical component or added couple. Let $y_N$ be the horizontal displacement of the resultant normal support force from the centreline. Static moment balance gives $mg\,y_N=FH$. As the load rises, the reaction moves toward the downwind edge. It can move only as far as $b/2$ on a rigid support with no adhesion. The two independent limits are

$$
F_{\mathrm{slide}}=\mu_s mg,\qquad
F_{\mathrm{tip}}=\frac{mgb}{2H}.
$$

The lower threshold determines the first loss of static equilibrium. This is the [slipping versus tipping analysis in *Engineering Statics*, section 9.2](https://engineeringstatics.org/Chapter_09-slipping-vs--tipping.html). The following values hold $k=0.048$ kg/m and $\mu_s=0.30$ fixed, changing only where the resultant acts. This isolates the effect of the pressure distribution.

| Load height | Force to reach the edge | Wind speed at first movement | First predicted motion |
|---|---:|---:|---|
| 0.10 m | 9.810 N | 11.07 m/s | Sliding |
| 0.16 m | 6.131 N | 11.07 m/s | Sliding |
| 0.17 m | 5.771 N | 10.96 m/s | Tipping |
| 0.20 m | 4.905 N | 10.11 m/s | Tipping |

The crossover is $H=b/(2\mu_s)=0.1667$ m. A 1 cm change near this boundary changes the kind of animation. Consider a 10.8 m/s wind. The force is $0.048(10.8)^2=5.599$ N. At mid-height the box can stay put. Applied at the top the same force exceeds the tipping threshold. The contact shape's effective support width matters as much as the visual width. Once the box tilts, the exposed area, support and aerodynamic moment can change. These thresholds predict the onset of motion under slowly varying loading. A short gust requires angular impulse and energy analysis to decide whether the box rocks back or overturns.

### The three-dimensional trajectory

For the guide's flying point mass, apply drag at the centre and use uniform $\mathbf u=(0,5,0)$ m/s.

$$
\dot{\mathbf x}=\mathbf v,\qquad
\dot{\mathbf v}=\mathbf g+\frac{k}{m}\|\mathbf u-\mathbf v\|(\mathbf u-\mathbf v).
$$

At the vacuum launch $(4,0,4.905)$ m/s the relative air velocity is $(-4,5,-4.905)$ m/s. The common speed factor couples **all three** components. The crosswind affects downrange and vertical motion as well as sideways drift. Solving three independent scalar drag equations would change the physics. [The point-to-point case study](10-case-study.md) examines the initial velocity needed to hit $(4,0,1)$ m at one second. [Chapter 2](02-targeting.md) explains the boundary conditions and how to handle a miss.

## 5.3 How accurately must we know the wind?

This independent check is derived below from [NASA's drag model](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/) and Newton's law. **Change the test setup.** Put the 2 kg body on an ideal frictionless horizontal rail supporting its weight. Align a constant 5 m/s tailwind with +X. Keep the same coefficient-area product. Use no motor and no contact along the rail. This isolates one velocity component and makes an exact answer possible.

Let $U$ be wind speed, $\beta=k/m>0$ in m⁻¹, $q=v-U$ the signed body velocity relative to air, and $q_0=v_0-U$. Since the wind is constant,

$$
\dot q=-\beta |q|q.
$$

For $q_0\ne0$, set $s=|q|$. Then $\dot s=-\beta s^2$, hence $d(1/s)/dt=\beta$. The sign of $q$ stays fixed, giving

$$
q(t)=\frac{q_0}{1+\beta |q_0|t},
\qquad
x(T)-x(0)=UT+
\frac{\operatorname{sgn}(q_0)}{\beta}\ln(1+\beta|q_0|T).
$$

The displacement follows by integrating $v=U+q$. If $q_0=0$, the body moves with the wind. For desired displacement $D$ in $T>0$, subtract $UT$ and exponentiate to obtain

$$
E=D-UT,\qquad
v_0=U+\operatorname{sgn}(E)\frac{\exp(\beta |E|)-1}{\beta T}.
$$

For $E=0$ take $v_0=U$. At zero drag use the limit $v_0=D/T$. Both exponential and logarithm arguments are dimensionless.

With $D=4$ m, $T=1$ s and $\beta=0.024$ m⁻¹, the required launch is **3.987903421 m/s** and arrival velocity is **4.011904573 m/s**. Launching at exactly 4 m/s would place the centre at 4.011811391 m. This is a pass-through. Stopping requires another action.

### Which parameter deserves a better measurement?

Let $X$ denote the one-second displacement predicted above, $q_0=v_0-U$ and $z=\beta |q_0|T$. Differentiate the exact displacement with respect to launch speed and wind separately, holding the other inputs constant. For $q_0\ne0$,

$$
\frac{\partial X}{\partial v_0}=\frac{T}{1+z},\qquad
\frac{\partial X}{\partial U}=\frac{Tz}{1+z},\qquad
\frac{\partial X}{\partial\beta}=
\frac{\operatorname{sgn}(q_0)}{\beta^2}
\left[\frac{z}{1+z}-\ln(1+z)\right].
$$

The first two sensitivities sum to $T$. Adding the same speed to the air and the prop preserves relative motion and shifts the whole trajectory. Here $z\approx0.02429$. The corresponding derivatives are 0.97629 s for launch and 0.02371 s for wind. The weak wind sensitivity in this particular shot follows from the small **relative** speed over a short time. If $z$ is large the wind increasingly determines travel and launch adjustments have less leverage. The symbols make the model's dimensional assumptions explicit. For instance $\beta$ is in m⁻¹, so its displacement derivative has units m².

For a proposed 10 mm tolerance, keep the nominal launch and vary one input at a time. These are exact substitutions in the one-dimensional solution, rounded to 0.01 mm. A negative value means a shortfall.

| Input changed | Lower trial | Miss | Upper trial | Miss |
|---|---:|---:|---:|---:|
| Release speed | Nominal −0.01 m/s | −9.76 mm | Nominal +0.01 m/s | +9.76 mm |
| Wind speed | 4.5 m/s | −8.98 mm | 5.5 m/s | +14.69 mm |
| Wind speed | 4 m/s | −12.09 mm | 6 m/s | +34.98 mm |
| Drag per unit mass $\beta$ | −20% | −2.39 mm | +20% | +2.37 mm |

The ±0.5 m/s trials straddle the tolerance despite equal absolute changes. The local derivative predicts approximately ±11.86 mm, missing the asymmetry. Relative speed here is only about 1.01 m/s, so a 0.5 m/s change is substantial. For this rail example, measuring the air speed and launch more closely may improve the prediction more than refining the area estimate. The comparison changes with shot duration, broadside area, rotation or a crosswind. The rail sensitivities cannot be transferred unchanged to a flying body.

### Why one successful trajectory does not identify the wind model

The acceleration magnitude in the compact drag model is $a_D=\rho C_D A w^2/(2m)$, where $w$ is nonzero relative speed. At a fixed orientation the trajectory constrains the product $\rho C_D A/m$. Doubling $C_D$ and halving $A$ gives **exactly** the same motion, including every intermediate sample. Matching one endpoint with unknown launch and unknown wind is even less informative. The inverse formula above gives a different launch for every assumed constant wind.

The local fractional sensitivity follows by logarithmic differentiation,

$$
\frac{\delta a_D}{a_D}\approx
\frac{\delta\rho}{\rho}+\frac{\delta C_D}{C_D}
+\frac{\delta A}{A}-\frac{\delta m}{m}
+2\frac{\delta w}{w}.
$$

This is a signed first-order perturbation for positive quantities. It does not assume independent errors. For **independent standard uncertainties**, the [NIST law of uncertainty propagation](https://www.nist.gov/pml/nist-technical-note-1297/nist-tn-1297-appendix-law-propagation-uncertainty) instead combines the squared contributions. If $C_D$, $A$ and $w$ have illustrative relative standard uncertainties of 10%, 5% and 5%, with negligible mass and density uncertainty, the approximate relative standard uncertainty in instantaneous acceleration is $\sqrt{0.10^2+0.05^2+(2\cdot0.05)^2}=0.15$, or 15%. This is neither a guaranteed bound nor the uncertainty of the final position. A coefficient estimated using the same reference area may be correlated with that area, requiring the covariance terms. Near zero relative speed the fractional analysis becomes ill-conditioned, while the absolute drag still vanishes.

**A more discriminating experiment.** Observe the body on a supported rail with measured mass, at several independently known flow and body speeds and a fixed orientation. For trials with a common, unknown constant wind and positive acceleration solely due to drag, $\sqrt{a_D}=\sqrt{\beta}(U-v)$ while $v<U$. A plot of square-root acceleration against measured body speed should follow a straight line. Its slope is $-\sqrt{\beta}$ and its zero crossing estimates $U$. Two distinct noiseless speeds determine a line. Additional trials reveal curvature or velocity-dependent coefficients. Repeat at other orientations, then predict a withheld flight without refitting the launch. Control rail friction and estimate velocity from calibrated positions over time, since differentiation makes noisy observations less reliable. [NASA's coefficient discussion](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-coefficient/) explains why a coefficient fitted in one flow regime may fail in another.

### How much of a miss could come from numerical integration?

For comparison, applying the semi-implicit Euler relation in [chapter 3](03-simulation.md) to the same nominal rail trajectory gives the following deterministic approximation errors.

| Equal intervals in 1 s | End position (m) | Absolute miss (mm) |
|---|---:|---:|
| 60 | 4.000204845 | 0.205 |
| 120 | 4.000102409 | 0.102 |
| 240 | 4.000051201 | 0.051 |

At 120 Hz the numerical miss is about one hundredth of the error from a 0.01 m/s launch uncertainty. Halving the step here recovers roughly 0.05 mm, while the physical inputs can move the target by centimetres. This hierarchy can reverse for light sails, stiff contacts or large relative velocities. For the isolated drag term sampled at old velocity, $q_{n+1}=q_n(1-h\beta|q_n|)$. A negative factor reverses relative velocity in one step, impossible for the exact solution. This diagnostic applies only to this scalar update. See [MuJoCo on handling velocity-dependent forces](https://mujoco.readthedocs.io/en/3.3.4/computation/fluid.html).


## 5.4 Give cloth, sails and fans a spatial model

### A two-sided cloth triangle

Use the [physical cloth surface](04-meshes.md) so changing visible mesh detail preserves the air-loading model. Let the current vertices be $\mathbf p_0,\mathbf p_1,\mathbf p_2$. Construct

$$
\mathbf a=\tfrac12(\mathbf p_1-\mathbf p_0)\times(\mathbf p_2-\mathbf p_0),\qquad
A_f=\|\mathbf a\|,\qquad \mathbf n=\mathbf a/A_f.
$$

Skip degenerate triangles before normalising. Sample the field at the centroid $\mathbf p_f=(\mathbf p_0+\mathbf p_1+\mathbf p_2)/3$ and use the mean vertex velocity $\mathbf v_f$ for a linearly moving triangle. For a simple normal-only load, set

$$
w_n=(\mathbf u(\mathbf p_f,t)-\mathbf v_f)\cdot\mathbf n,
\qquad
\mathbf F_f=\tfrac12\rho C_N A_f\, w_n |w_n|\,\mathbf n.
$$

This is a **specific approximation**. It reduces the normal/tangential model in [Bhat et al., *Estimating Cloth Simulation Parameters from Video*, p. 3](https://homes.cs.washington.edu/~seitz/papers/bhat-sca03.pdf) by removing their tangential and saturation terms, using velocity relative to the air, and parameterising the normal coefficient as $\rho C_N/2$. It does not predict a particular fabric's coefficient. The area vector follows the [cross-product area identity](https://openstax.org/books/university-physics-volume-1/pages/2-4-products-of-vectors).

Three checks make this model easy to debug.

1. Reverse the winding. Both $\mathbf n$ and $w_n$ change sign, so the physical force stays the same. Simulate a single sheet once even if both sides are drawn.
2. Send air exactly along the face. The normal load becomes zero. Add a calibrated tangential term if skin friction matters. A lift-producing wing needs an appropriate aerodynamic model.
3. Distribute $\mathbf F_f/3$ to each particle. The total is $\mathbf F_f$, and the sum of torques about any origin equals $\mathbf p_f\times\mathbf F_f$ when positions use that origin. This follows from linearity of the cross product. For a rigid sail apply the resultant at the centroid. For a pinned triangle, account for constraint reactions instead of redistributing the pin's share only to free vertices.

For a flat stationary $0.2$ m by $0.2$ m two-triangle square broadside to a 5 m/s wind, $\rho=1.2$ and $C_N=1$ give $0.6$ N in total. Subdividing the same flat square under uniform flow should yield the same total and moment. The isolated triangle model exposes every surface to the local field. Deep folds and sheltered rear faces can therefore receive too much load. A windward visibility test can approximate shielding. It misses wake formation, recirculation and pressure feedback.

### Artist controls and what they approximate

| Field | Approximation | What its motion should reveal |
|---|---|---|
| Fan or gust | Animate an air-velocity vector with a time curve. Multiply by a dimensionless spatial mask defined in fan-local coordinates | Draw arrows in m/s at fixed world probes. Double speed on a stationary surface and check for four times the quadratic load |
| Turbulence | Add a seeded, spatially and temporally correlated velocity field before computing drag | Replay with the same seed, time origin and spatial scale. Test that neighbouring cloth points see related velocities |
| Vortex | Define a local rotating velocity $\mathbf u=\boldsymbol\Omega\times(\mathbf p-\mathbf o)$ and taper by radius and height | Centre velocity is zero. Reverse $\boldsymbol\Omega$ to reverse circulation. This is a prescribed rotating flow, with no pressure solve |
| Thruster | Transform local nozzle force into world space each substep and apply at the nozzle | Verify direction follows the prop and torque responds to nozzle offset |
| Blast | A radial impulse estimated from an authored distance curve and occlusion assumption | Compare the changes in linear and angular momentum for exposed and shielded objects. This effect does not predict real shock pressures |
| Buoyancy | For a uniform, still fluid, apply $-\rho_{\mathrm{fluid}} V_{\mathrm{displaced}}\mathbf g$ at the centroid of displaced fluid. Recompute immersion and add separate relative-flow drag if required | A floating object at equilibrium displaces fluid of its own mass. Tilt it to inspect restoring or overturning torque |

The buoyancy row follows [Archimedes' principle](https://openstax.org/books/college-physics-2e/pages/11-7-archimedes-principle) and [Tatum on the centre of buoyancy](https://phys.libretexts.org/Bookshelves/Classical_Mechanics/Classical_Mechanics_%28Tatum%29/16%3A_Hydrostatics/16.09%3A_Floating_Bodies). The other rows are authoring choices using the point-velocity and impulse equations above. For a research direction beyond prescribed fields, [Bridson and Müller-Fischer's fluid simulation notes](https://www.cs.ubc.ca/~rbridson/fluidsimulation/) explain the pressure and boundary problems involved. [Schechter and Bridson](https://www.cs.ubc.ca/~rbridson/docs/schechter-sca08-turbulence.pdf) discuss adding small-scale turbulent detail to a simulated flow.

**Combining fields.** Where multiple effects describe one air medium, define one composition rule for the velocity field, then compute drag once. Two identical aligned increments producing a total 10 m/s wind yield four times the stationary 5 m/s load. Summing two separately computed 5 m/s loads yields only twice the load. A motor force and an air force, on the other hand, can be summed directly. For a stationary plate facing a gust, averaging the velocity before computing drag also changes the answer. If the air alternates equally between 0 and 10 m/s in one direction, mean speed is 5 m/s, yet mean squared speed is 50 m²/s². The average force is twice that of steady 5 m/s flow. Surface motion or changes of direction require the original vector relation.

**Exchange warning.** A host's slider named “wind strength” may implement a different law or have different units. [Blender's field settings](https://docs.blender.org/manual/en/5.0/physics/forces/force_fields/introduction.html) describe interactions between strength, flow and falloff. Run a calibrated test body through the adapter. Compare measured acceleration versus relative speed at several positions. If the force law cannot travel, bake the resulting transforms or deforming surface with the source recipe retained.

## 5.5 Give a prop an owner and a grip frame

A prop should have one authority for its pose at each instant. Animation, a rigid solver and a socket hierarchy all writing independent transforms to the same object can cause visible snapping and inconsistent contact velocities.

| Method | Suitable shot | Physical meaning and failure case |
|---|---|---|
| Parent to animated socket | A held object with no required reaction | Exactly follows the socket. It can pass through scenery or transfer unbounded work if a kinematic collider follows it |
| Fixed joint | A rigid tool gripped without slip | Locks relative pose. A dynamic hand can receive reaction. A kinematic hand follows its authored motion regardless of load |
| Limited six-axis drive | A tool with lag, wobble, directional limits or breakaway | Bounded tracking leaves a measurable error under load. Excess stiffness and incompatible goals can destabilise the assembly |
| Frictional grasp | Finger slip, rolling and regrasp are central to the shot | Requires contact geometry, normal pressure, friction and sufficient control. Grasp can fail |
| Hinge, slider or maximum distance | Door, drawer, tether or pendulum | Match allowed motion to the mechanism. A fixed-length rod resists compression, while a slack rope should pull only when taut |

For available joint types and drive semantics see [PhysX 5.4 Joints](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/Joints.html). For true grasps, [Modern Robotics 12.2.3](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-3-force-closure/) explains the contact forces and torques needed to resist disturbances.

### Placement and pickup

Use $T_{AB}$ to map points from B into A. Let H be the hand, P the prop's centre frame, and G the grip frame shared at attachment. Define $T_{HG}$ on the hand and $T_{PG}$ on the prop with matching orientation conventions. Exact alignment requires

$$
T_{WH}T_{HG}=T_{WP}T_{PG},\qquad
T_{WP}^{*}=T_{WH}T_{HG}(T_{PG})^{-1}.
$$

This follows directly from [homogeneous frame composition](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/). To retain the current prop pose at pickup, compute $T_{PG}=(T_{WP})^{-1}T_{WH}T_{HG}$ instead. That choice captures the current offset, which might differ from the intended handle.

1. Mark the grip frame on the **physical** handle and a socket on the hand. Draw both frames in the scene.
2. Reach using animation or inverse kinematics. Compare the two grip positions, their relative orientation and point velocities, including $\boldsymbol\omega\times\mathbf r$.
3. Gate pickup by authored tolerances and clear contact geometry. Slow the relative motion before locking. Snapping a distant object into a joint in one tick can create a large correction.
4. Transition to the selected owner at a recorded tick. Suppress only overlapping gripper–handle collision pairs that fight the attachment. Keep the rest of the tool colliding with the world.
5. For a two-handed tool, use a primary grip and a secondary compliant guide or inverse-kinematic target. Two exact animated constraints become inconsistent when the prescribed hand separation differs from the fixed handle spacing.

### Two ways to calculate whether the hand can hold it

**A compliant handle.** For one translational axis, the force-drive model in [PhysX's D6 drive documentation](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/Joints.html) is

$$
F=k_p(p_{\mathrm{target}}-p)+k_d(v_{\mathrm{target}}-v).
$$

Use point velocities, $k_p$ in N/m and $k_d$ in N s/m. For a 2 kg weight suspended motionless by a vertical spring of $1000$ N/m, without gravity compensation, the required deflection is $mg/k_p=0.01962$ m. If maximum upward force is 15 N, the spring cannot support the 19.62 N weight at any deflection. Increasing stiffness alone cannot fix the force limit. In a two-body physical coupling, apply the reactions consistently through the joint. Verify whether the host exposes a force drive, an acceleration drive or an impulse cap.

**A pinch.** For symmetric contacts on opposite vertical faces, each with horizontal normal load $N$ and static friction coefficient $\mu_s$, vertical equilibrium requires $2\mu_s N\ge mg$. With $\mu_s=0.5$ and $m=2$ kg this needs **at least 19.62 N per side**. This follows from [the static friction bound](https://openstax.org/books/university-physics-volume-1/pages/6-2-friction). The calculation assumes aligned contacts, balanced moments and no acceleration. An eccentric load also needs torque balance. Two ideal point contacts cannot resist arbitrary twisting about the line joining them. See [force closure](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-3-force-closure/).

### A grip that can hold the object may still fail during a throw

Extend the pinch to two point contacts at lateral coordinates $y=\pm b/2$, both at the same height, with equal horizontal normal loads $N$. The body is held level. Let its centre be displaced by $e$ towards the positive contact and let it accelerate vertically upward at $a_z$ without angular acceleration. Under the assumptions of symmetric horizontal forces and no other load, the vertical friction forces $f_+$ and $f_-$ obey

$$
f_++f_-=m(g+a_z),\qquad
\frac b2(f_+-f_-)=e\,m(g+a_z).
$$

The second equation balances moments about the mass centre after substituting the first. Hence $f_\pm=m(g+a_z)(1/2\pm e/b)$. With the same friction coefficient on each side and $|e|\le b/2$, the higher-loaded contact controls the required common normal load,

$$
N_{\min}=\frac{m(g+a_z)}{\mu_s}
\left(\frac12+\frac{|e|}{b}\right).
$$

These results are derived from [rigid-body moment balance](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf) and [static friction](https://openstax.org/books/university-physics-volume-1/pages/6-2-friction). Assume $b=0.10$ m, $m=2$ kg and $\mu_s=0.50$, with $g=9.81$ m/s².

| Motion and mass placement | Minimum squeeze per side | Outcome if the maximum is 30 N per side |
|---|---:|---|
| Centred, held still | 19.62 N | Static hold feasible |
| Centre shifted 20 mm, held still | 27.47 N | Static hold feasible with little reserve |
| Centred, accelerating upward at 4 m/s² | 27.62 N | Lift feasible with little reserve |
| Centre shifted 20 mm, accelerating upward at 4 m/s² | 38.67 N | Level grip cannot be maintained |

In the last row the **total** available vertical friction is $2\mu_s N=30$ N, which exceeds the required 27.62 N. A force-only calculation would predict a secure lift. The loaded side alone must provide 19.334 N against a 15 N limit. The grip therefore cannot satisfy both force and moment balance. Whether it slips, rotates, or finds another supporting contact depends on the remaining contacts and their compliance. A prescribed socket hides this failure. A dynamic gripping model can expose it.

### One-way and two-way coupling

A prescribed hand fixes a motion and delegates the required effort to an implicit external actuator. In a two-way physical model the prop pushes back. The same coupling changes the motion of the wrist, elbow and body unless their actuators and ground support can supply the required reactions. [PhysX on kinematic actors](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/RigidBodyDynamics.html) describes the one-way effect. [Modern Robotics 8.1.3](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-1-3-understanding-the-mass-matrix/) explains why the effective mass at a hand depends on posture and direction.

Isolate the horizontal component of a catch. Replace the receiver by a freely translating mass $M$ initially at rest. The 2 kg prop arrives at $v=4$ m/s. Assume a central, perfectly inelastic catch that locks the two together, with negligible external horizontal impulse during that brief interval. Momentum conservation gives their shared velocity. Subtract the final translational kinetic energy from the initial energy to find the energy transferred out of this mode,

$$
v_f=\frac{mv}{m+M},\qquad
J_{\mathrm{receiver}}=Mv_f,\qquad
K_{\mathrm{lost}}=\frac12\frac{mM}{m+M}v^2 .
$$

These are the [completely inelastic collision relations](https://openstax.org/books/university-physics-volume-1/pages/9-4-types-of-collisions). The example masses illustrate the mechanics and do not represent measured human anatomy.

| Receiver model | Shared horizontal velocity | Horizontal impulse absorbed by receiver | Translational energy lost |
|---|---:|---:|---:|
| Freely moving 2 kg mass | 2.0 m/s | 4.0 N s | 8.0 J |
| Freely moving 6 kg mass | 1.0 m/s | 6.0 N s | 12.0 J |
| Freely moving 18 kg mass | 0.4 m/s | 7.2 N s | 14.4 J |
| Limit of an immovable receiver | 0 m/s | 8.0 N s | 16.0 J |

The locked pair in the 6 kg case still carries 8 N s of horizontal momentum. To bring it to rest requires an external horizontal impulse of −8 N s, for example from the floor through the feet. Internal hand–prop forces alone cannot remove it. A perfectly stationary hand can stand in for a supported receiver if the shot never tests the support. It cannot explain recoil in an airborne catch. A real articulated arm generally couples translation, rotation and changes in posture, so this scalar example illustrates the limiting cases. [Chapter 11](11-characters.md) extends the question to the character's balance.

## 5.6 Release, throw and catch without a discontinuity

### Release from an animated socket

At the release instant, use the prop's current world pose. For a rigid grip with no sliding, let $\mathbf p_G$ and $\mathbf v_G$ be the world position and velocity of the grip and let $\boldsymbol\omega$ be the shared world angular velocity. Inverting the [rigid point-velocity relation](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf) gives

$$
\mathbf v_{\mathrm{COM}}=\mathbf v_G+
\boldsymbol\omega\times(\mathbf x_{\mathrm{COM}}-\mathbf p_G),
\qquad
\boldsymbol\omega_{\mathrm{prop}}=\boldsymbol\omega_{\mathrm{hand}}.
$$

If the prop is already dynamic under a compliant or slipping grip, preserve its **actual solved velocities** and remove the constraint. Substituting the animation velocity in that case erases load-dependent lag or slip. Keep world pose continuous when removing a parent. Re-enable suppressed contacts when the hand and prop have separated enough to avoid spawning an overlap.

**Reconstruct the guide's vacuum throw.** Take the example box at $\mathbf x_{\mathrm{COM}}=(0,0,1)$ m with its left end held at $(-0.2,0,1)$ m. Suppose $\boldsymbol\omega=(0,-5,0)$ rad/s and $\mathbf v_G=(4,0,3.905)$ m/s. The lever from grip to centre is $(0.2,0,0)$ m. The cross product adds $(0,0,1)$ m/s, giving the required $(4,0,4.905)$ m/s. Under gravity alone the centre reaches $(4,0,1)$ at one second. Copying the grip velocity directly produces a 1 m downward error at one second in free flight. An actual solid may hit the ground earlier.

The box spins about its principal Y axis, so the orientation changes by $-5$ radians in this torque-free second. A target on the tip therefore follows a different path from the centre. If the target includes orientation, add that requirement in [the targeting stage](02-targeting.md). If wind is enabled, use the wind-corrected launch and re-evaluate the grip velocity or timing. A single centre-of-mass impulse can change translation, while an off-centre impulse also changes spin. Any extra impulse is an explicit push supplied by something in the shot or an authoring intervention.

**Sensitivity to release time.** During a rigid grip let the hand impose a smooth centre path $\mathbf x_h(t)$ and velocity $\mathbf v_h(t)$ with acceleration $\mathbf a_h(t)$. Suppose the target is evaluated at an absolute time $t_B$ and the grip releases at time $t_r$. Under uniform gravity alone, differentiating the ballistic endpoint with respect to release time gives

$$
\begin{aligned}
T&=t_B-t_r,\\
\mathbf x_B&=\mathbf x_h(t_r)+T\mathbf v_h(t_r)+\tfrac12 T^2\mathbf g,\\
\frac{d\mathbf x_B}{dt_r}
&=\mathbf v_h-\mathbf v_h+T\mathbf a_h-T\mathbf g
=T(\mathbf a_h-\mathbf g).
\end{aligned}
$$

The first two terms cancel because a later release both moves the starting point and shortens the flight. With one second left and an imposed centre acceleration of $(6,0,0)$ m/s² at release, a delay of $1/120$ s produces first-order endpoint changes of approximately +50 mm along X and +81.75 mm along Z. The formula comes directly from the [constant-acceleration trajectory](https://openstax.org/books/university-physics-volume-1/pages/4-3-projectile-motion). It assumes no impulsive change of velocity at separation, no drag and a smooth imposed centre path. If the requested duration instead starts at release and remains fixed, $dT/dt_r=0$ and the derivative becomes $\mathbf v_h+T\mathbf a_h$. The distinction between an absolute target frame and a duration after release materially changes the result.

### Catching the ballistic prop

The same vacuum trajectory arrives with $\mathbf v^-=(4,0,-4.905)$ m/s. A receiver that brings the centre to rest over $\Delta t=0.10$ s must supply, in addition to gravity, the following **average** force if no other loads act.

$$
\overline{\mathbf F}_{\mathrm{hand}}
=\frac{m(\mathbf v^+-\mathbf v^-)}{\Delta t}-m\mathbf g
=(-80,0,117.72)\ \mathrm N.
$$

This is the [impulse–momentum theorem](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions) integrated over 12 ticks. Its magnitude is about 142.3 N. Peak force can be higher. Stopping spin requires an angular impulse as well. A purely central load cannot stop it.

If net acceleration is constant during that catch, the centre travels $\tfrac12(\mathbf v^-+\mathbf v^+)\Delta t=(0.2,0,-0.24525)$ m before stopping. This follows from [constant-acceleration kinematics](01-mechanics.md). To **stop at B**, begin the catch earlier and solve for the beginning of contact. First contact at B and rest at B are different tasks. For a believable catch, move the receiving hand with the incoming grip point, decelerate over the available distance, then transition to a supporting constraint. If the available force, reach or time is inadequate, allow a drop, bounce or longer follow-through.


## 5.7 Contacts, breakage and the order of events

### Fast impacts

The first diagnostic for tunnelling is the distance a feature can move during a tick. For a point within radius $r$ of the centre, the point-velocity formula and triangle inequality give the instantaneous bound $\|\mathbf v_p\|\leq\|\mathbf v\|+\|\boldsymbol\omega\|r$. Using speeds representative of a short interval gives a **screening estimate** $h(\|\mathbf v\|+\|\boldsymbol\omega\|r)$. For two moving bodies account for both. A certified interval bound would need maxima over the interval.

At 120 Hz, a centre at 12 m/s can travel 0.10 m per tick. A 0.50 m rotating tip at 24 rad/s can sweep another 0.10 m of arc length in a tick. Test a 0.02 m obstacle with both translation and rotation. A discrete solver that samples only endpoints can miss the encounter. Relevant mitigations include a shorter step, continuous collision detection (CCD), better collision shapes and a dedicated sweep of the leading feature.

[Unity's sweep-based CCD](https://docs.unity3d.com/6000.0/Documentation/Manual/sweep-based-ccd.html) illustrates the rotational limitation of a linear sweep. [Speculative CCD](https://docs.unity3d.com/6000.0/Documentation/Manual/speculative-ccd.html) includes angular motion but can predict false contacts. [PhysX's advanced collision documentation](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/AdvancedCollisionDetection.html) describes scene, pair and body settings as well as multiple impacts per simulation step. Check the **actual shape pair** in the deployed backend.

For a prop that bounces, measure the incoming and outgoing **contact point** velocities along the surface normal relative to the other body. Restitution governs normal rebound. Friction affects tangential motion and spin. Multiple simultaneous contacts and solver bounce thresholds can complicate a naive ratio of centre speeds. Use the [single-contact derivation](03-simulation.md) as a controlled regression case.

### Breaking a connection versus fracturing material

**Breakable joint.** A latch or weak grip can fail when constraint reaction exceeds an authored threshold. Store force in N and torque in N m, along with the evaluation frame, point, sampling interval and whether the threshold is instantaneous or sustained. If a solver reports a net impulse $\mathbf J_c$ for one interval $h$, the average reaction is $\mathbf J_c/h$ for that interval. A one-tick average is sensitive to the timestep when a short impact is involved. Compare integrated impulse over a chosen physical duration when that better represents the art direction. These thresholds are model parameters, with no implied prediction of material strength.

[PhysX 5.4 documents important exceptions](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/Joints.html). Reported joint force is refreshed while actors are awake. Drive actuation is excluded from solver-reported force and from the breakage test. Mass scaling can distort reported forces. A motor that appears to pull hard may therefore need its own overload condition. Test each backend with a known hanging mass and a controlled motor load.

**Pre-fractured pieces.** For an authored break, prepare disjoint pieces and internal faces. If one parent body becomes separate pieces, initialize each centre velocity as $\mathbf v_i=\mathbf v+\boldsymbol\omega\times(\mathbf x_i-\mathbf x)$ and assign each piece the original angular velocity. If masses, centres and inertias reproduce the original [compound mass model](04-meshes.md), total linear and angular momentum are preserved at the instant of an impulse-free split. The proof uses $\sum m_i(\mathbf x_i-\mathbf x)=0$ and the parallel-axis theorem. Applying the parent velocity to every centre would discard the orbital part of spin. Record any additional burst impulse separately.

A stress-driven crack needs an evolving material and geometry model. [O'Brien and Hodgins, *Graphical Modeling and Animation of Brittle Fracture*](https://graphics.stanford.edu/courses/cs448-01-spring/papers/obrien.pdf) develops such a method. A pre-authored break pattern is a lower-complexity choice for an animator who needs repeatable timing and recognisable fragments.

### Why the order of contact and release changes the answer

A tool that strikes a wall while firmly held transmits a reaction to the holder. A tool that leaves the grip just before impact responds with its own free inertia. To quantify this, idealise one frictionless impact normal to a stationary wall, through the centre, without rotation. Take approach speed 4 m/s and normal restitution 0.5, giving rebound speed 2 m/s. The required impulse magnitude is mass times the 6 m/s velocity change.

| State at impact | Participating mass in this simple direction | Wall impulse magnitude |
|---|---:|---:|
| Released 2 kg tool | 2 kg | 12 N s |
| Tool rigidly locked to a 6 kg freely translating holder | 8 kg | 48 N s |

If the holder is prescribed and keeps moving through the wall, rigid nonpenetration and the prescribed pose may be mutually incompatible. A compliant grip, a slipping contact, a yielding actuator or a changed hand path restores a physically interpretable possibility. The table is a direct one-dimensional application of [normal restitution and impulse](03-simulation.md). It excludes grip breakage during impact, angular compliance, and changes to the holder's support.

A small timing error near this transition can change the governing constraints outright. A smooth sensitivity derivative, such as the release calculation in section 5.6, applies only as long as the same contact sequence persists. Evaluate release just before and just after first contact. If one interpretation predicts plausible motion and the other produces a large recoil, the intended grip state at impact must be specified before fitting restitution or damping.

## 5.8 Review checklist for a shot

| Fixture | Expected evidence | Typical cause if it fails |
|---|---|---|
| Surface travelling exactly with wind | Zero drag | World speed substituted for relative speed |
| Flat square, wind doubled, then mesh subdivided | Fourfold load after doubling, unchanged resultant after subdivision | Force assigned per vertex or no area weighting |
| Tailwind rail | Convergence to the analytic endpoint above | Wrong sign, double timestep factor or coefficient-area mismatch |
| Static table and fan | No slide below the friction threshold under the stated assumptions | Hidden motor, poor support, wrong force units or unexpected contact material |
| Off-centre release | No discontinuity in world pose or velocity at release without an impulse | Missing angular term, stale socket transform or two pose owners |
| Rigid catch | Integrated force matches momentum change after accounting for gravity | Ignoring other contacts, one-way animation or incorrect force sampling |
| High-speed tip and wall | Recorded impact, no unexplained ghost deflection | Inadequate angular coverage, timestep or collider proxy |
| Weak latch and spinning split | Single break event, consistent piece momenta | Drive-reporting assumptions, duplicated impulses or inconsistent mass model |
| Same recorded input at 24 and 60 display fps | Matching physics samples within declared tolerances | Render-frame force application, inconsistent field seed or event ordering |

For review, overlay the path of the centre, actual grip point and desired target. Show each force arrow at its application point with a fixed scale, contact normals, grip error, active owner and units. Display a force-versus-time plot separately from impulse events. A visible explanation of a miss gives the artist a choice between changing the launch, changing the environment, relaxing the time or adding an explicit controller. See [the feasibility analysis](09-design.md) for the effect of uncertainty on those choices.
