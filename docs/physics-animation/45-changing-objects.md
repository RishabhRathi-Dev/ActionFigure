# 45 · One container, many physical models

[Master design](README.md) · [The representation test](44-representation.md) · [Forces and props](05-forces-props.md) · [Building the solver](43-own-solver.md) · [Baked animation](32-baked-animation.md)

A character carries a container from A to B, stops, pours a drink, drops the container and watches it break. The artist supplied one prop mesh. Should we build one physical skeleton for the whole performance?

**Keep one object identity throughout the shot. Change the physical description when the required behaviour changes.** A rigid shell might be sufficient in every phase up to impact. Its contents may require a changing load, a sloshing mode or a liquid solver. The moment the vessel breaks, new shapes can touch the floor. The character's bones can still be baked through the entire scene.

All numerical mechanisms and test dimensions below are illustrative, except stated physical constants or cited material data. Equations are derived for the specified cases. No shot, liquid solver or importer has been run.

## 45.1 Lift and hold

Take a 0.30 kg container holding 0.50 kg of water. Hold the combined centre of mass 0.55 m horizontally from the shoulder in uniform gravity of 9.81 m/s². Disregard the arm's own weight to isolate the prop contribution. During a stationary hold,

$$
F_z=(0.30+0.50)9.81=7.848\ {\rm N},\qquad
\tau_{\rm prop}=0.55(7.848)=4.3164\ {\rm N\,m}.
$$

The hand must support the load and the shoulder must balance the additional gravitational moment. The rigid proxy gives the correct contribution if the assumed centre and total weight are correct. For acceleration and rotation also match the relevant inertia and grip geometry. [Chapters 4](04-meshes.md) and [14](14-arm.md) derive these quantities.

The same outside shape could hold foam, water, ice or steel beads. Even an exact mesh scan of the exterior leaves the interior ambiguous. For a distant carry with a prescribed hand path, the animator may accept a fixed calibrated load. For a close-up where the liquid slams into the wall, it is the wrong experiment.

## 45.2 Stop abruptly and feel the contents keep moving

A very useful middle ground exists between a single rigid mass and full liquid simulation. For small planar sloshing in a particular rigid vessel, an equivalent system of moving masses, springs and dampers or pendulums can be calibrated to approximate wall forces and moments. [Ibrahim's chapter on equivalent mechanical models](https://www.cambridge.org/core/books/abs/liquid-sloshing-dynamics/equivalent-mechanical-models/43390C979F95717DB7B275768C20D467) explains the target of this approximation. Matching the hand load does not require matching every visible wave.

Let $X(t)$ be the horizontal container coordinate. Assign an illustrative effective moving mass $m_s=0.20$ kg to a sloshing mode. Include the other 0.30 kg of water with the vessel for this horizontal approximation. If $s$ measures the displacement of the moving part relative to the container, its absolute position is $X+s$. A spring and damper relative to the vessel exert $-ks-c\dot s$ on that moving mass. Therefore

$$
m_s\ddot s+c\dot s+ks=-m_s\ddot X,\qquad
F_{\rm on\ vessel}=ks+c\dot s.
$$

The second equation gives only the horizontal force of that mode on the vessel. Its point of application matters for torque. For a freely responding hand, include the force once in the coupled calculation and solve for $X$ as well. For prescribed $X$ the animator or its drive supplies the missing reaction. Counting the full water mass in the vessel and adding the moving mass again would create 0.20 kg.

Choose $k=20$ N/m and $c=0.8$ N s/m. The undamped natural angular frequency is $\sqrt{k/m_s}=10$ rad/s. The damped motion is governed by the same [oscillator mechanics](https://openstax.org/books/university-physics-volume-1/pages/15-5-damped-oscillations) used for joints. These coefficients are hypothetical. Actual equivalent masses, damping, heights and frequencies depend on the vessel geometry, fill level and motion regime.

| Two histories at the same stationary hand pose | Slosh displacement | Relative velocity | Horizontal reaction |
|---|---:|---:|---:|
| Arrived moving right, contents displaced right | +30 mm | 0 | +0.60 N |
| Arrived moving left, contents displaced left | −30 mm | 0 | −0.60 N |

A pose-and-speed-only model of the vessel cannot predict both signs. The best common scalar prediction still has a worst-case error of at least 0.60 N from [the indistinguishable-state test](44-representation.md). One additional oscillator is enough to remember these two histories in the stated model. To qualify it, repeat with different stop durations and fill levels and compare the wall wrench. Add more modes only if they improve the required result. Splashing over the rim and mixing are different objectives.

## 45.3 Pour from one vessel into another

Suppose the first vessel loses 0.20 kg and all of it eventually settles in the second. Keep both before and after poses stationary and, for this isolated arithmetic, hold the remaining combined centre at the same 0.55 m lever. The source's final contribution is

$$
\tau_{\rm after}=0.55(0.60)(9.81)=3.2373\ {\rm N\,m}.
$$

The shoulder now needs 1.0791 N m less moment from that source. The receiving support ultimately gains 1.962 N of weight. If the centre moves during the pour, recalculate the lever. These are endpoint comparisons. They do not determine the force trace between them.

For a liquid mass flow rate $\dot m_{\rm out}\ge0$ leaving the source and $\dot m_{\rm in}\ge0$ entering the receiver, conservation of mass over the scene gives, in the absence of losses,

$$
m_{\rm source}+m_{\rm stream}+m_{\rm receiver}=0.50\ {\rm kg},
\qquad \dot m_{\rm stream}=\dot m_{\rm out}-\dot m_{\rm in}.
$$

Here the masses count only transferred liquid. Include spilled or absorbed mass in further reservoirs when needed. A prescribed steady flow of 0.20 kg/s with a 0.25 s travel time leaves 0.05 kg in flight once the stream is established. Immediately transferring every departing gram to the destination applies its weight too early. Airborne liquid also has momentum. For a steady stream arriving at 2 m/s downward relative to a stationary catcher and losing that vertical velocity, the momentum flux contributes approximately 0.40 N downward on the catcher. This assumes atmospheric pressure at the free stream, negligible weight in the small impact region and no vertical outflow. Treat accumulating weight separately. See [flow rate and continuity](https://openstax.org/books/university-physics-volume-1/pages/14-5-fluid-dynamics) and the [momentum-flux and pressure balance](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/thrust-force/).

### Three levels of pour

| Intended question | Representation | What it cannot promise |
|---|---|---|
| How does the arm lighten in an authored shot? | A keyed or measured transfer rate, time-varying centre, inertia and a declared approximation for momentum exchange | Predicting the rate from vessel tilt or whether the liquid misses |
| Where does a narrow stream land? | Time-stamped parcels with initial positions and velocities, gravity and impact transfer. An emitted parcel inherits the moving outlet velocity plus its relative exit velocity | Accurate free-surface shape, splashing, entrainment or internal pressure |
| Does a splash clear the rim, flow around the fingers and gather in a puddle? | A suitable fluid discretization, moving boundaries and an evolving liquid surface | Exact molecular behaviour or automatic skeletal delivery |

Particle methods show why the original proposal is worth preserving. In [Macklin and Müller's Position Based Fluids](https://mmacklin.com/pbf_sig_preprint.pdf), fluid density can be controlled through local constraints. Schematically, for particle masses $m_j$, smoothing kernel $W$ and target density $\rho_0$,

$$
\rho_i=\sum_j m_j W(x_i-x_j,h),\qquad C_i=\frac{\rho_i}{\rho_0}-1.
$$

Here $h$ is a neighbourhood scale. Nearby particles contribute to density, and neighbours can change as the liquid moves. Solving density constraints aims to limit compression. The same material neighbourhood need not stay connected like the edges of a shirt. Viscosity, free-surface treatment, boundary conditions, pressure accuracy and momentum exchange still require attention. The paper demonstrates one approach, without guaranteeing accurate wall loads for our grip test.

A permanently cross-linked spring lattice that resists static shear normally behaves like an elastic solid. It cannot freely rearrange like a liquid simply because its springs are softer. A particle formulation can use bodies, constraints and forces at a broad level, yet the neighbour search, density computation, boundary treatment and evolution rules are doing essential physical work.

**A production precedent.** Disney's [*Moana: Performing Water*](https://media.disneyanimation.com/uploads/production/publication_asset/163/asset/Moana-_Performing_Water.pdf) describes directing a water performance with a rig and flow curves and combining that with fluid effects, including breakup at hand contact. The rig gives the artist a handle on the action. The fine response requires additional simulation and effects.

## 45.4 Replace the water with beads, sand or ice

**Marbles.** Ten visible marbles can each be a rigid sphere with mass and inertia. Detect changing contacts between spheres and with the container. Model friction, rolling effects if relevant, impacts and resting support. No permanent joint hierarchy is needed. A fixed list of ten bodies is compatible with a changing contact graph.

**Sand.** At a coarse enough scale a grain-by-grain model is conceptually similar to the marbles. The challenge is the number and persistence of interactions, friction and the resolution of contact forces. [Cundall and Strack's discrete numerical model](https://experts.umn.edu/en/publications/discrete-numerical-model-for-granular-assemblies/) is an example of discrete granular mechanics. An alternative treats bulk sand as a material with friction-dependent yielding. [Klár et al.](https://www.math.ucdavis.edu/~jteran/papers/KGPSJT16.pdf) use an elastoplastic material point approach and demonstrate an hourglass. A bulk model can estimate the shape of a pile without identifying the exact trajectory of each real grain. Choose the individual-grain method when the story follows a marked marble. Choose a verified bulk model when the target is a flowing pile or footprint at larger scale.

**Ice.** Fixed cubes can start as rigid bodies. If a shot asks how much ice melts after receiving a known amount of heat, a mechanical pose cannot determine the answer. Take pure ice already at its ordinary melting point, at approximately atmospheric pressure, with all net supplied energy used for melting. Using latent heat $L_f\approx334{,}000$ J/kg, the melted mass is $\Delta m=Q/L_f$. With 3,340 J the result is 0.010 kg or 10 g, provided at least that much ice remains. Two mixtures at the melting temperature can have different proportions of ice and water. Keeping temperature alone also loses information. Track enthalpy or phase fraction, heat exchange, mass transfer and the mechanical laws of each phase. [OpenStax, phase change and latent heat](https://openstax.org/books/physics/pages/11-3-phase-change-and-latent-heat).

For a short shot where the director chooses when the ice vanishes, a keyed transition and prepared surface animation may be appropriate. Record that the melt was directed. A prediction of where the ice melts first additionally needs spatial temperature or energy information and heat transfer at the boundaries.

## 45.5 Fill it with air instead

Consider a small piston prop with a sealed gas chamber. Treat the moving plunger as one rigid body with a sliding joint. Can a spring replace the air?

Let $A$ be piston area, $V_0$ initial gas volume, $P_0$ initial absolute gas pressure equal to ambient, $x$ positive compression and $V=V_0-Ax>0$. If the gas quantity and temperature stay fixed, the [ideal gas law](https://openstax.org/books/university-physics-volume-2/pages/2-1-molecular-model-of-an-ideal-gas) gives $P=P_0V_0/V$. Neglect seal friction. From the [pressure difference over the piston area](https://openstax.org/books/university-physics-volume-1/pages/14-1-fluids-density-and-pressure), the resisting force magnitude and initial tangent are

$$
F(x)=A(P-P_0)=\frac{P_0 A^2x}{V_0-Ax},
\qquad k_0=\left.\frac{dF}{dx}\right|_{x=0}=\frac{P_0A^2}{V_0}.
$$

Take $P_0=100{,}000$ Pa, $A=0.001$ m² and $V_0=0.0001$ m³. The initial stiffness is 1,000 N/m. At 10 mm compression the linear spring predicts 10 N and the gas model 11.11 N. At 50 mm it predicts 50 N against 100 N. A fitted small-motion test could therefore hide a factor-of-two error during a large compression.

A nonlinear spring reproduces the specified isothermal law exactly within its ideal range. If the gas heats under rapid compression, leaks through a valve or flows between chambers, the same plunger position can give a different pressure. Track the needed gas quantity and energy, with heat and flow laws. For a deformable balloon also account for membrane elasticity, enclosed volume and contact. Pressure on one region can affect distant regions through a shared volume. A collection of independent local surface springs does not enforce that relationship automatically.

This example illustrates when **one additional scalar quantity** can be better than adding a thousand bones. A nearly uniform chamber pressure may be sufficient for plunger motion. A spatial pressure field may be necessary for waves, a directed leak or strongly nonuniform flow.

## 45.6 Drop the container and let it crack

There are three distinct forms of breakage.

| Requirement | Physical update | Visible update |
|---|---|---|
| The handle joint fails at a known connection | Disable a load path, preserve compatible world velocity, solve resulting free motion | Existing separately bound pieces can move independently |
| A prepared shell breaks into chosen shards | Release selected bonds between pre-existing fragment bodies | Shard meshes and newly exposed faces must already exist or be supplied at the event |
| A crack follows a path selected by the evolving stress | Evaluate a fracture law, advance the crack, change material connectivity and transfer mass, motion and internal state | The evolving surface may need new vertices, new faces and new material boundaries |

Consider a single connected triangle crossing a prospective tear. Each of its vertices has one position at a given time. While connectivity is fixed the rendered triangle fills the region spanned by those three positions. Moving the corners can stretch, fold, collapse or invert it. A single intact triangle cannot become two separated pieces with independently moving cut edges through its three vertex positions alone. A fixed connected triangle complex mapped continuously to space remains connected, apart from representational tricks such as hidden faces or pre-existing cuts. This is a connectivity limitation even at infinite pose sampling rate.

A prepared seam can contain duplicated vertices at coincident positions from the outset. The renderer then has independently movable sides available when the bond is released. The distinction between **deactivating a known constraint** and **creating an unanticipated cut** is fundamental. A newly computed fracture can also be baked afterwards onto a specially generated split asset. That asset differs from the original intact target skeleton and mesh.

[Pfaff et al. on adaptive tearing](https://escholarship.org/uc/item/1mc8b47z) describe restructuring triangle meshes near propagating cracks in sheets. [O'Brien and Hodgins](https://graphics.stanford.edu/courses/cs448-01-spring/papers/obrien.pdf) treat brittle fracture in volumes. These are examples of methods for specific material classes. The overload of an artist's elbow spring does not supply a crack path in a three-dimensional bone.

**Physical continuity check.** If the intact rigid object has centre velocity $v$, angular velocity $\omega$ and centre $r$, a fragment with centre $r_i$ inherits $v_i=v+\omega\times(r_i-r)$ and angular velocity $\omega$ at an ideal split with no extra impulse or internal relative motion. With matching masses, centres and inertias this partitions the original rigid velocity field and momentum. Any additional recoil needs specified available energy and an impulse distribution consistent with momentum. A separating spring can carry stored energy. A disabled hinge may have none. [Chapter 16](16-condition.md) derives the rupture energy and timing checks.

## 45.7 Wind, smoke and an environment that remembers

Prescribed wind can apply forces to a cloak or prop using local relative velocity and exposed area, as in [chapter 5](05-forces-props.md). A simple drag model can be sufficient to move the cloak. It cannot answer which gust the cloak sends back toward a candle unless some representation of the surrounding flow evolves.

Compare two shots of a paddle at the same position and speed. In one, the water is still. In the other, a previous stroke left a wake. An identical prescribed still-water force law returns the same answer for both. Adding a measured local fluid velocity can fix the immediate drag input. To predict the next wake independently, evolve the surrounding flow or a calibrated reduced wake model. [MuJoCo's fluid-force documentation](https://mujoco.readthedocs.io/en/stable/computation/fluid.html) explicitly describes stateless approximations to the environment.

For visible smoke, the question may be where suspended material is carried, how it spreads and how buoyancy changes the flow. [Fedkiw, Stam and Jensen](https://graphics.stanford.edu/courses/cs448-01-spring/papers/fedkiw.pdf) describe a grid-based smoke simulation involving a velocity field, smoke density and temperature. A rig or curve can art-direct an overall plume. A set of rigid bones alone has no specified law for transporting smoke density through space. Similar reasoning applies to any specialized field that affects the motion. A prerecorded external force can reproduce a known effect without predicting a new environment.

## 45.8 Could unlimited bones reproduce anything visually?

There is a precise, narrow sense in which a very large rig is more expressive than it seems. Let a mesh have fixed connectivity and $V$ persistent vertices. Let $p_i^0$ be a rest vertex and $p_i(t)$ its desired position. In a mathematical skinning system with unrestricted independent translations, assign a separate transform of weight one to each vertex. Set its bind-relative translation to $p_i(t)-p_i^0$. Each vertex reaches the desired location exactly at each supplied sample.

This construction assumes stable point identities, an appropriate bind mapping, a compatible destination and freely translatable drivers. It uses roughly the position data of a vertex cache, plus rig overhead. A fixed-length anatomical chain, a receiver that drops translations or a pre-existing small skeleton may forbid it. It does not recover changing connectivity, a new crack surface, a pressure field, material history or a force response to the next edit.

### The practical alternative is to measure how much motion a smaller rig can retain

For linear blend skinning, write $\tilde p_i^0$ for a homogeneous rest vertex and $B_j(t)$ for the bind-corrected transform from rest into the destination mesh frame. The predicted point is

$$
\hat p_i(t)=\sum_{j=1}^{B}w_{ij}\,[B_j(t)\tilde p_i^0]_{xyz},\qquad
w_{ij}\ge0,\qquad \sum_jw_{ij}=1.
$$

If the target character has an existing skin, keep its weights, rest frames and allowed channels fixed. Fit only permitted transforms. If the project is allowed to author a new rig, a technique such as [Le and Deng's Smooth Skinning Decomposition with Rigid Bones](https://graphics.cs.uh.edu/ble/papers/2012sa-ssdr/index.html) can estimate transforms and weights from example deformations. A new fitted rig requires a corresponding bound asset. It cannot be assumed to drive an unrelated character merely by transferring the new clip.

Over $S$ verification instants, report

$$
e_{\rm rms}=\sqrt{\frac{1}{SV}\sum_{s=1}^{S}\sum_{i=1}^{V}
\lVert p_i(t_s)-\hat p_i(t_s)\rVert^2},
\qquad e_{\max}=\max_{i,s}\lVert p_i(t_s)-\hat p_i(t_s)\rVert .
$$

These are proposed pointwise comparisons on corresponding geometry. Include area weights if vertex density would bias the interpretation. Report contact-region error, penetration, silhouette and marker timing separately. If 99 of 100 vertices have zero error and one fingertip misses the handle by 20 mm, the RMS is 2 mm. The grip still misses by 20 mm. Validate frames between keys and clips excluded from fitting. For a changed mesh with no point correspondence, use separate surface and feature tests. A small vertex error is evidence about reconstruction, not about physical work or stress.

### What each file route can express

| Route | Documented capability | Boundary for ActionFigure |
|---|---|---|
| Ordinary bone clip on the requested rig | The existing hierarchy, permitted transforms and root policy in [chapter 32](32-baked-animation.md) | No independent new geometry, fluid field, hidden material state or unexpected new bones |
| [Core glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) | Node translation, rotation, scale and morph-weight animation. Morph target accessors match the base attributes in count. Skinning operates on the prepared geometry | Morph targets require prepared assets. Core animation channels do not rewrite triangle indices. A glTF morph is an additional delivery feature beyond a bone-only take |
| [OpenUSD UsdSkel](https://openusd.org/release/api/_usd_skel__schemas.html) and [UsdGeomMesh](https://openusd.org/release/api/class_usd_geom_mesh.html) | Joint and blend-shape animation in the former. The latter can describe time-sampled face counts and indices and thus varying mesh topology | A general USD mesh sequence and a reusable skeleton clip are different outputs. Verify support in the intended reader |
| [Alembic](https://docs.alembic.io/) and [Unreal 5.6's Alembic importer](https://dev.epicgames.com/documentation/en-us/unreal-engine/alembic-file-importer-in-unreal-engine?application_version=5.6) | Alembic carries evaluated geometry and transforms. Epic documents Geometry Cache for changing geometry and a skeletal import using compressed morph bases for suitable constant-vertex-count animation | A resulting asset called a Skeletal Mesh may be driven by morph targets. It need not be a bone-only animation or contain a recoverable physics model |

**Check the hand and prop separately.** In [Blender](28-blender-host.md) evaluate the accepted grip relative to the vessel, then replay the new Action with the authoring solver disabled. In [Godot and Unreal](32-baked-animation.md) first compare the same hand markers on the compatible character rig without any corrective layers. If the prop is an external actor, supply its approved movement as a separate test reference and compare the relative grip after root motion. Checking only the wrist's local rotation can hide a misplaced vessel or an incorrect root. Test the liquid or fragment geometry only on a route that actually carries it.

The original requested output remains a skeleton-only animation file. The other formats explain the limit. Offer a separate effect or geometry workflow only as an explicit alternative. Keep ordinary character playback independent of any additional files wherever promised. A prop or fluid omitted from a character bake must be disclosed.

## 45.9 What should be universal in our solver?

The proposed shared abstraction is **a physical scene with evolving state and interactions, connected to an animation rig**. Keep three descriptions linked by stable identities. Each has a different reason to change.

| Description | Contains | Example of a change |
|---|---|---|
| Animator's rig and intent | Transform hierarchy, named controls, goals, keys, graph curves and the permitted corrections | Move the hand key or delay release |
| Physical scene | Bodies, material points, orientation frames, active and passive elements, constraints, contacts, internal variables, boundaries and optional spatial fields | A grip releases, a foot unloads or mass leaves the vessel |
| Display and delivery | Skin weights, visible surfaces, marker bindings, compatible output channels, selected sample times and reconstruction tests | Change the render mesh, fit helper bones or flag a missing effect |

There need not be one physical node per bone or one bone per physical node. Keep the mechanical relations explicit even when they connect distant parts of the hierarchy. A cavity pressure constraint can involve an entire closed surface. A grip couples two trees. Neighbours in a liquid can change every step. A single hierarchy is a useful display arrangement for all of these and an inadequate description of who influences whom.

**Minimum mathematical obligations of an active component.**

- Define its state, units, frame, recovery information, material and numerical resolution. Identify what is prescribed by the artist and what can react.
- Define how it receives motion, loads, fluxes or constraints and returns reactions. An interaction must be accounted for once. A signal that only drives visible follow-through can be one-way if its missing reaction is declared.
- State its evolution, admissible states and event conditions. Distinguish a contact change between existing bodies from a change in the amount of material or the connectivity of the object.
- Reconcile force, impulse, momentum, mass and energy at the interface as appropriate. Record supplied work, dissipation and removals. A prescribed support may exchange momentum with the world.
- Retain the quantities needed for the next decision. Mark unavailable observations explicitly. A local fracture prediction needs local evidence even if a global equilibrium result looks right.

A common scene does not require a single numerical algorithm for all components. Fast internal oscillators can be solved differently from a slow arm or a changing free surface. If two parts strongly react to each other, decide how the coupled response is calculated before splitting their clocks. [Chapter 27](27-solver.md) shows how delayed forces can add work. [Chapter 38](38-consistency.md) demonstrates a wrong impulse even when both sides run the same solver.

### Can the representation change halfway through the shot?

Yes, provided the required state can be transferred or reconstructed. Promoting a container from fixed mass to a sloshing model at the exact instant of a stop can miss the oscillation already created during the approach. Use a sufficient lead-in from a known rest, estimate the state from observations, or mark the initialized response as an approximation. Matching pose and total momentum alone leaves many possible free surfaces.

In reverse, replacing a moving liquid with a rigid payload can discard kinetic energy and wall reaction. Switch only after settling within the shot tolerances or record the decision as an artistic simplification. A change from an intact body to prepared fragments is less ambiguous when the rigid velocity field is known. Never create mass or apply an impulse twice during a handoff.

## 45.10 How the proposed first product should answer “can I bring this object?”

| Object and desired effect | Proposed first representation | Condition for extending the model |
|---|---|---|
| Human, quadruped or unusual articulated character | Physical links, active drives, joint constraints, contact and separate skin | The required deformation or locomotion is absent from the chosen rig |
| Hammer, tool, door or mechanism | Rigid bodies with correct inertias, constraints and loading | Flex, repeated impacts, local stress or material loss controls the result |
| Tendon, belt, spring or short hanging chain | Signed or pull-only element with state, optional bending and twist | Wrapping, self-contact, distributed vibration or rupture beyond prepared segments |
| Sleeve, ear, antenna or tail | Qualified secondary bones, orientation frames and coupling appropriate to the action | A narrow chain cannot reproduce broad folds, pressure or collision |
| Rigid container with hidden contents | Fixed load, calibrated moving mode or explicitly authored changing load | The production needs a predicted pour, evolving surface or local pressure |
| Prepared breakable prop | Pre-separated fragments with known bonds and tested release | A new crack must appear at a location absent from the asset |
| Full garments, crushable solids, flowing liquids, bulk sand, smoke and phase change | Accept as visible assets or declared proxies where possible. Qualify character reactions separately | A dedicated sheet, volume, particle, field or fracture model is required for the corresponding detailed prediction |

**Example of an honest result for the container shot.** The animator could receive a compatible bone-only take of the character lifting, arresting, tipping and releasing the prop. The arm responds to the stated payload, a calibrated slosh approximation and an authored mass transfer. The character file omits the liquid geometry and independently moving shards. If the shot requires the stream to hit a moving cup or rebound from the hand, those outcomes are unsupported until a suitable model is qualified. This limitation should be visible before the artist spends time directing the effect.

### First verification set

1. Fit the same hammer motion on a skinned model and on its bare skeleton. Require equal physical mass properties and marker results. Test the rigid distance bound with a separate flexible target.
2. Twist a cable without moving its centreline. Fold a sheet both ways through the same set of distances. Force the candidate to demonstrate the required orientation information.
3. Compare the first and fourth string modes and refine space, physical time and delivery sampling separately. Reject any conclusion drawn solely from the first mode.
4. Repeat a hold with different permanent sets and opposite sloshing histories. Require distinct reactions before any visible movement.
5. Test a known break seam, then request a cut across an intact face. The tool must identify the missing representation before approving the export.
6. Reopen the skeleton-only file without the solver and compare contacts, marker timing, visible shape and declared omissions. Follow [the bake checks](32-baked-animation.md).

These tests accompany the [independent solver trial](43-own-solver.md). They establish priorities and falsifiable acceptance cases. They make no claim of an implemented importer, real-time capability or a successful runtime comparison.
