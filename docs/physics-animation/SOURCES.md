# Research index and reading sequence

[Master guide](README.md) · [Complete case study](10-case-study.md) · [Feasibility](09-design.md)

The chapters link directly to the supporting material where it is used. This index gives an order for deeper study and a consolidated list of the cited pages. It is a reading aid for the 19 December 2026 edition. Product listings, prices, licences and documentation can change. Some references were available through indexed text. Verify the intended software version and current terms when planning a deployment.

## Start with these questions

| Question | Source and reading task |
|---|---|
| Why does the object need a launch and a stop? | Work through [OpenStax, projectile motion](https://openstax.org/books/university-physics-volume-1/pages/4-3-projectile-motion) and [impulse](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions). Derive each velocity before using the examples. |
| Why does the tip behave differently from the centre? | Read David Baraff, [Rigid Body Simulation I](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf), sections on particle velocity, inertia, angular momentum and quaternions. Move an applied impulse off centre. |
| What changes when the timing changes? | Compare Lynch and Park's [point-to-point timing laws](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/) with Tedrake's [bounded double integrator](https://underactuated.mit.edu/dp.html). Separate feasibility of a deadline from feasibility of a selected curve. |
| Can the animator specify the outcome first? | Read Witkin and Kass, [Spacetime Constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf), and Popović et al., [Interactive Manipulation of Rigid Body Simulations](https://graphics.cs.cmu.edu/?p=662). List what the animator controls, then compare [shooting and transcription](https://underactuated.mit.edu/trajopt.html). |
| Why do two simulations disagree? | Compare [the RK4 construction](https://fncbook.com/rk/), [MuJoCo's equations and integrators](https://mujoco.readthedocs.io/en/3.3.6/computation/) and [Catto's sequential impulse experiments](https://box2d.org/posts/2024/02/solver2d/). Identify the time update and the constraint update independently. |
| When is a mesh physically meaningful? | Check [Mirtich on mass properties](https://people.eecs.berkeley.edu/~jfc/mirtich/massProps.html) and [Eberly's implementation](https://www.geometrictools.com/Documentation/PolyhedralMassProperties.pdf). Compare the required inputs with [XPBD](https://mmacklin.com/xpbd.pdf) for a deforming surface. |
| What makes a wind setting portable? | Start with [NASA Glenn on reference area and drag](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/). Check whether the target tool's control is air speed, a force, an acceleration or an artistic influence. |
| How can a character create the throw? | Study [centroidal dynamics](https://underactuated.mit.edu/humanoids.html), [Stable PD](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf), [SIMBICON](https://www.cs.ubc.ca/~van/papers/simbicon.htm) and [DeepMimic](https://arxiv.org/abs/1804.02717). Compare required rig, observations, actions and reference data. |
| What should transfer to another application? | Compare [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) with [OpenUSD Physics](https://openusd.org/release/api/usd_physics_page_front.html), then follow the [Blender](06-blender.md) and [engine](07-game-engines.md) links for actual importer behaviour. |
| Is there demand for a product? | Review [the competitor and user research plan](08-market.md). A vendor page documents an offer. A paper demonstrates a method under its conditions. Neither measures a prospective customer's willingness to pay. |

## A second reading path for the more difficult questions

| Question | Where to look |
|---|---|
| Can one point on a body supply the required torque? | Compare [wrenches](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-4-wrenches/), [force closure](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-3-force-closure/) and [angular momentum conservation](https://openstax.org/books/university-physics-volume-1/pages/11-3-conservation-of-angular-momentum). Check the origin about which each moment is taken. |
| What physical act does a smooth trajectory imply? | Read [Flash and Hogan on hand motion](https://graphics.cs.cmu.edu/nsp/course/15-464/Fall05/papers/flashHogan.pdf) alongside [jerk-limited trajectory generation](https://www.roboticsproceedings.org/rss17/p015.html). Distinguish an integral cost from an instantaneous bound. |
| What happens when a contact changes? | Study [hybrid planning](https://underactuated.mit.edu/contact.html) and [contact gradients](https://proceedings.mlr.press/v211/zhong23a.html). Identify whether contact location, timing and normal all vary. |
| What does the recording fail to identify? | Read [system identification](https://underactuated.mit.edu/sysid.html) and [NIST on uncertainty propagation](https://www.nist.gov/pml/nist-technical-note-1297/nist-tn-1297-appendix-law-propagation-uncertainty). Look for changes of physical parameters that leave the observation invariant. |
| Does a viewer see the discrepancy? | Examine the experimental conditions of [Reitsma and Pollard's study](https://graphics.cs.cmu.edu/nsp/papers/psarSig03.pdf) before extrapolating its results to a different character, object or camera. |

## The active figure and its controls

**Animator controls.** The four levels in [§19.1](19-controls.md), the graph roles and 19 groups in [§§20.1 and 20.6](20-graphs.md), and the keyframe choices in [chapter 25](25-arm-workflow.md) are proposed ActionFigure design decisions. The timing, mechanical and material references below support their physical interpretation. The 2.22 mm discrepancy in the velocity example follows by integrating the stated piecewise linear speed keys at 60 fps.

| Research question | Reading sequence and worked application |
|---|---|
| Why do the wrist and torso move together? | Start with the [Jacobian transpose and wrenches](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/), then [constrained differential IK](https://manipulation.mit.edu/pick.html) and [recursive inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/). Reproduce the signed contributions in [chapter 15](15-demand.md). |
| Why can a strong muscle still fail a task? | Compare [the muscle and tendon model literature](16-condition.md) with the explicit load, antagonist tension and moment arms in [chapter 14](14-arm.md). Repeat the lever calculation with a changed line of action. |
| What information does a break need? | Read [combined axial and bending stress](https://mechref.engr.illinois.edu/sol/bending.html) and [cohesive separation](https://docs.software.vt.edu/abaqusv2026/English/SIMACAEELMRefMap/simaelm-c-cohesivebehavior.htm). Follow loading, unloading, permanent set and rupture separately in [chapter 16](16-condition.md). |
| How can an animator change the pace? | Compare [F-Curves](https://docs.blender.org/manual/en/5.0/editors/graph_editor/fcurves/properties.html), [animated strip time](https://docs.blender.org/manual/en/5.0/editors/nla/sidebar.html) and [Disney's interpolation research](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/). Then reproduce the early and late peaks in [chapter 20](20-graphs.md). |
| How do walking and arbitrary contacts differ? | Begin with [centroidal motion](https://underactuated.mit.edu/humanoids.html), then [whole-body planning](https://groups.csail.mit.edu/robotics-center/public_papers/Dai14.pdf) and [quadruped feedback](https://www.nature.com/articles/s41598-017-00348-9). Check the pressure histories and support triangles in [chapter 17](17-locomotion.md). |
| What does real time mean? | Compare the [arm simulation](https://pmc.ncbi.nlm.nih.gov/articles/PMC4068297/) and the [whole-body control study](https://groups.csail.mit.edu/robotics-center/public_papers/Kuindersma13.pdf). Identify what each measured before using [chapter 18](18-realtime.md) to construct a workload budget. |
| Can the same concepts serve other movements? | Compare [directional friction in slithering](https://pmc.ncbi.nlm.nih.gov/articles/PMC2700932/), [steady wing lift](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/) and [rolling constraints](https://openstax.org/books/university-physics-volume-1/pages/11-1-rolling-motion). Apply the different reaction mechanisms in [chapter 21](21-movement.md). |
| How should competing products be checked? | Read the first-party material linked in [chapters 23](23-interchange.md) and [24](24-workflows.md). Use the same frame-84 revision, measuring visual and physical differences independently. |

## Host independence and standalone delivery

The architecture and qualification plans are proposals for ActionFigure. The cited manuals and studies provide the basis for individual mechanisms. Each host, format and solver version still needs its own measured trial.

| Question | Reading sequence and review task |
|---|---|
| Is this a hexagonal design? | Read [Cockburn on ports and adapters](https://alistair.cockburn.us/hexagonal-architecture), then remove every host-specific object from the conversations in [chapter 26](26-architecture.md). Check whether an independent arm solve is still defined. |
| Can two solvers share a grip? | Compare [Stewart and Trinkle on time stepping](https://www.cse.lehigh.edu/~trink/Papers/STicra00.pdf), [Sadjina et al. on interface energy](https://arxiv.org/abs/1602.06434) and [FMI 3.0.2](https://fmi-standard.org/docs/3.0.2/). Recalculate both failure cases in [chapter 27](27-solver.md). |
| How do the hosts differ? | Follow evaluated transforms and animation in [Blender](28-blender-host.md), then examine physics ownership, timing and packaging in [Godot and Unreal](29-game-hosts.md). Check the version that will actually be shipped. |
| What can a recipient edit or continue? | Compare the [glTF specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) with the input and output profiles in [chapter 30](30-standalone.md). Trace the grip through the file and through the host separately. Then check [the animation-only handoff](32-baked-animation.md) against [Epic’s mesh-free FBX workflow](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) and [Godot’s skeleton import settings](https://docs.godotengine.org/en/4.6/classes/class_resourceimporterscene.html). |
| How strong is the evidence? | Compare [verification](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/verassess.html) with [validation](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/valassess.html), then separate the physics, delivery and workflow tests in [chapter 31](31-validation.md). |

## Choosing a dynamics engine

The recommendation is an engineering judgment based on the stated workflows. Read the primary sources for the named version beside each claim. Published comparisons inform the experiments. They cannot certify performance in ActionFigure.

| Decision | Sources and question to verify |
|---|---|
| What should we build? | Combine [MIT's trajectory optimization treatment](https://underactuated.mit.edu/trajopt.html) with the [contact model comparison by Le Lidec et al.](https://arxiv.org/abs/2304.06372). Separate the controller, material and dynamics responsibilities in [chapter 33](33-solver-decision.md). |
| Which library has the right semantics? | Read [the seven-candidate comparison](34-backends.md). Check a loaded guide against [PhysX spatial tendons](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/classPxArticulationSpatialTendon.html) and a twisting grip against [Jolt 5.6 friction](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0). |
| How much can the host observe? | Inspect [Godot 4.6's Jolt reporting path](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/modules/jolt_physics/spaces/jolt_contact_listener_3d.cpp) and [Unreal 5.6 Physics Control](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsControlData?application_version=5.6), then follow the three-body test and active-drive shutdown in [chapter 35](35-runtime-choice.md). |
| What would overturn the recommendation? | Use [SimBenchmark](https://leggedrobotics.github.io/SimBenchmark/) for comparison methodology and [discrete stability](https://hankyang.seas.harvard.edu/OptimalControlEstimation/app-lti-system-theory.html) for the hinge derivation. Review the independent checks in [chapter 36](36-solver-trials.md). |
| Can the reference candidate model the actual character? | Compare [MuJoCo 4.2.0 computation](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html), [muscle conventions](https://mujoco.readthedocs.io/en/4.2.0/modeling.html) and [version changes](https://mujoco.readthedocs.io/en/4.2.0/changelog.html) with the controlled trials in [chapter 37](37-mujoco.md). |

The added spring comparison diagram plots the two analytical loading and unloading laws derived in [§33.4](33-solver-decision.md). It contains no measured solver output.

## One backend, physical consistency and the first deliverable

| Question | Where to look |
|---|---|
| When will identical inputs reproduce a trajectory? | Compare [MuJoCo reproducibility](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html#reproducibility) and its [simulation state](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) with the external controller and host records in [chapter 38](38-consistency.md). |
| How do we identify a contact or calibration error? | Work the door impact from [MIT's impulse equations](https://underactuated.mit.edu/multibody.html). Compare [contact models](https://arxiv.org/abs/2304.06372), [two-way coupling errors](https://arxiv.org/abs/1602.06434) and [system identification](https://underactuated.mit.edu/sysid.html). |
| Can the same MuJoCo calculation operate in a game? | Separate the [official Unity precedent](https://mujoco.readthedocs.io/en/3.3.6/unity.html) from the independent [Godot bridge](https://github.com/gstohl/godot-mujoco) and [Unreal Robotics Lab](https://github.com/URLab-Sim/UnrealRoboticsLab). [Chapter 39](39-mujoco-everywhere.md) identifies the untested parts of the proposed deployment. |
| What survives delivery without the solver? | Inspect [Blender Bake Action](https://docs.blender.org/manual/en/4.5/editors/nla/editing/strip.html), [Godot animation import](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/import_configuration.html) and [Epic's FBX pipeline](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6). [Chapter 40](40-baked-scope.md) tests the proposal against timing, blending and an unexpected change of load. |

## Spring behaviour and long-term independence

| Question | Evidence and proposed checks |
|---|---|
| How does hardening change a spring? | Compare [uniaxial plasticity](https://engcourses-uofa.ca/books/introduction-to-solid-mechanics/constitutive-laws/plasticity/mathematical-modelling-of-plasticity/plasticity-in-uniaxial-stress-state/), [Yaw's derivation](https://people.wallawalla.edu/~louie.yaw/plasticitypublications/1DplasticityIsoKin.pdf) and [MuJoCo's cable law](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html#cables). Use [work and kinetic energy](https://openstax.org/books/university-physics-volume-1/pages/7-3-work-energy-theorem) for the force-driven experiment in [chapter 41](41-springs.md). |
| What can be kept if an upstream project closes? | Start with the [licence for the chosen release](https://github.com/google-deepmind/mujoco/blob/4.2.0/LICENSE), [offline build guidance](https://mujoco.readthedocs.io/en/stable/programming/) and [model storage](https://mujoco.readthedocs.io/en/latest/programming/modeledit.html). Compare a keyframe to the [integration state](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) and work through the [recovery plan](42-continuity.md). |

## Building our own animation solver

[Chapter 43](43-own-solver.md) compares a different choice in each of [Disney's mass–spring simulation](https://media.disneyanimation.com/uploads/production/publication_asset/56/asset/rapzHairSim.pdf), [Naughty Dog's rope technology](https://www.gdcvault.com/play/1027351) and [SideFX's Bullet workflow](https://www.sidefx.com/docs/houdini/nodes/sop/rbdbulletsolver.html). For the mathematics, pair [spacetime constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf) with [multibody contact](https://underactuated.mit.edu/multibody.html) and [Liu et al. on spring systems](https://tiantianliu.cn/papers/liu13fast/liu13fast.html). The example loads and timings are derived test cases. Comparative performance remains unknown.

## Where a skeleton stops being sufficient

| Question | Evidence and reading path |
|---|---|
| Could we repair a bad model by adding more bones? | Compare [MIT on string modes](https://ocw.mit.edu/courses/8-03sc-physics-iii-vibrations-and-waves-fall-2016/e4278fad9bdd90bc05f163fd7f670f65_MIT8_03SCF16_Lec9.pdf), [Discrete Elastic Rods](https://www.cs.columbia.edu/cg/rods/) and [Discrete Shells](https://www.multires.caltech.edu/pubs/ds.pdf). [Chapter 44](44-representation.md) distinguishes insufficient resolution from a missing material orientation, signed angle or history. |
| When is a spring sufficient for a liquid? | Compare [equivalent sloshing models](https://www.cambridge.org/core/books/abs/liquid-sloshing-dynamics/equivalent-mechanical-models/43390C979F95717DB7B275768C20D467) with [Position Based Fluids](https://mmacklin.com/pbf_sig_preprint.pdf). [Chapter 45](45-changing-objects.md) asks whether the goal is a reaction on a hand, a liquid surface or a predicted spill. |
| Can a moving surface be baked onto bones? | Compare [Le and Deng's rigid bone fitting](https://graphics.cs.uh.edu/ble/papers/2012sa-ssdr/index.html) with [adaptive tearing](https://escholarship.org/uc/item/1mc8b47z) and the [OpenUSD mesh schema](https://openusd.org/release/api/class_usd_geom_mesh.html). Look for a fixed correspondence between vertices across all samples. |

## Inside the coupled timestep

| Question | Evidence and calculation |
|---|---|
| Can the tendon and fibre produce different forces? | Read [Millard et al., §§2.2–2.3](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) alongside [Sherman et al. on force transmission](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/). [Chapter 46](46-coupled-step.md) derives the simplified series model and the moment it applies to each crossed joint. |
| Why does contact change the muscle force? | Compare [Castro et al., equations 15–18](https://arxiv.org/pdf/2110.10107#page=4) and [Le Lidec et al., frictional contact](https://arxiv.org/pdf/2304.06372). [Chapter 47](47-arm-step.md) solves one contact with and without friction and a wrist stop. |
| How can a step pass force balance but miss sliding? | Use [Strang on linear differential equations](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/4d876a9159e32543eb0d73b4d4382f4c_MIT18_06S10ZoomNotes.pdf#page=46) and [NASA on temporal convergence](https://www.grc.nasa.gov/www/wind/valid/tutorial/tempconv.html) to reproduce the independent time check in [§§47.9–47.10](47-arm-step.md). The muscle parameters, timing and results belong to the worked example. |

## Timing every muscle for the whole movement

| Question | Evidence and reading path |
|---|---|
| How do we find commands for a known motion? | Pair [De Groote et al., equations 1–17](https://rcnl.rice.edu/PDFs/abe2016.pdf) with [MocoInverse on force and activation limits](https://opensim-org.github.io/opensim-moco-site/docs/1.1.0/html_user/mocoinverse.html). [Chapter 48](48-muscle-planner.md) derives the timing bounds and series inversion for our simpler law. |
| What if the trajectory can change? | Compare [Dembia et al. on prescribed motion, tracking and prediction](https://journals.plos.org/ploscompbiol/article?id=10.1371%2Fjournal.pcbi.1008493) with [MIT on trajectory optimization](https://underactuated.mit.edu/trajopt.html) and [Mehrabi et al. on predictive reaching](https://www.frontiersin.org/journals/computational-neuroscience/articles/10.3389/fncom.2016.00143/full). |
| How do we check an entire schedule? | [Chapter 49](49-planned-reach.md) uses [numerical differentiation](https://dlmf.nist.gov/3.4), [quadrature](https://dlmf.nist.gov/3.5) and [Runge–Kutta integration](https://web.mit.edu/10.001/Web/Course_Notes/Differential_Equations_Notes/node5.html) and separately inverts the proposed discrete update. The seven paths, numerical parameters, curves and error estimates are original worked calculations. |

## Custom actuators and body plans

[Chapter 50](50-custom-muscles.md) connects [moment arms and muscle geometry](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) to [invented articulated creatures](https://www.cs.ubc.ca/~van/papers/2013-TOG-MuscleBasedBipeds/2013-TOG-MuscleBasedBipeds.pdf#page=8) and [mouse hindlimb dynamics](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2018.00061/full). Compare [actuator limits in legged support](https://arxiv.org/abs/1903.07999) with [an octopus-inspired continuous body](https://arxiv.org/abs/2304.08413). The routing and unloading examples are independent calculations for hypothetical actuators.

## Determining muscle count, placement and routing

| Question | Reading and test |
|---|---|
| How many independent pulls are required? | Compare [Abdallah et al. on tendon count](https://academicweb.nd.edu/~cwample1/Preprints/AbdallahPlattWampler_IJRR_32-2_2013.pdf#page=1) with [bounded wrench sets](https://www3.risc.jku.at/publications/download/risc_3469/cable-driven-robot-wrench.pdf#page=3). [Chapter 51](51-muscle-placement.md) proves a four-muscle minimum for a two-axis bounded example. |
| Can a computer suggest routes? | Read [Megaro et al. on cable layout and actuation](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=5) alongside [Maloisel et al. on routing in soft material](https://la.disneyresearch.com/wp-content/uploads/Automated-Routing-of-Muscle-Fibers-for-Soft-Robots.pdf). Their models and permitted changes differ. |
| Can a deadline change the minimum? | [Chapter 52](52-tail-layouts.md) extends a [bounded-force test](https://www-sop.inria.fr/hephaistos/PDF/gouttefarde_merlet_icra2007.pdf#page=2) to an ideal constant-routing first-order example, enumerates layouts, bounds between-sample variation and checks forward motion. The values are independent calculations. |
| What remains under artist control? | [Chapter 53](53-placement-controls.md) proposes locks, editable geometry, force and timing graphs, and layout comparisons. [Park et al.](https://www.contrib.andrew.cmu.edu/~hyojaep/publications/5.pdf#page=2) illustrate a related tendon-count comparison for a hand. |

## Rig Designer and a quadruped with three required actions

| Topic | Evidence and calculation |
|---|---|
| Existing and new rigs | [Chapter 54](54-rig-designer.md) relates [glTF skins](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skins), [Blender parenting](https://docs.blender.org/manual/en/latest/animation/armatures/bones/editing/parenting.html) and the [OpenSim Muscle Editor](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090145) to proposed editing and validation operations. |
| Ground loads and free flight | [Chapter 55](55-quadruped-movements.md) derives a fictional test figure's motion from [legged mechanics](https://underactuated.mit.edu/humanoids.html), [joint statics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/) and prescribed contact schedules. Compare the scope with [a three-dimensional dog model](https://www.nature.com/articles/s41598-021-90058-0). |
| Selecting one design | [Chapter 56](56-quadruped-design.md) applies [bounded cable feasibility](https://www3.risc.jku.at/publications/download/risc_3469/cable-driven-robot-wrench.pdf#page=3) and [moment-arm geometry](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/). The 12, 16 and 28 counts, ratings and movement edits are worked results for the declared example. |

## Full 3D quadruped, placement and balance

| Topic | What to compare |
|---|---|
| Anatomy and geometry | [Chapter 57](57-quadruped-3d.md) compares a fictional rig with [measured segment properties](https://journals.plos.org/plosone/article/file?id=10.1371%2Fjournal.pone.0206037&type=printable#page=7), [canine spinal recruitment](https://pubmed.ncbi.nlm.nih.gov/20400634/) and [routed muscle mechanics](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/). The 70 mm geometry and sampled capacities are calculations for the example. |
| Ground support | [Chapter 58](58-quadruped-balance.md) combines [centroidal momentum](https://www.mit.edu/~pwensing/Papers/WensingOrin16-IJHR.pdf#page=5), [finite contact patches](https://arxiv.org/abs/1501.04719) and [actuation constraints](https://arxiv.org/abs/1903.07999). The turning stride is derived for the specified timing and height. |
| Aerial control and landing | [Chapter 59](59-quadruped-control.md) distinguishes [appendage inertia](https://pubmed.ncbi.nlm.nih.gov/21098954/), [angular impulse and jump planning](https://arxiv.org/pdf/2207.12002#page=5), [measured turning landings](https://www.sciencedirect.com/science/article/pii/S0034528821002551) and [repeated gait stability](https://underactuated.mit.edu/simple_legs.html). Numerical tail and jump results use the chapter 57 body model. |

## Creative direction and local revisions

[Chapter 60](60-directing-motion.md) brings together [spacetime constraints](https://publications.ri.cmu.edu/spacetime-constraints), [motion warping](https://publications.ri.cmu.edu/motion-warping), [space-time sketching](https://graphics.cs.wisc.edu/Papers/2015/GRGC15/) and [motion retiming](https://publications.ri.cmu.edu/physics-based-motion-retiming). The timing variations, local spacing correction, priorities and proposed controls are ActionFigure design examples. The sources provide related methods, with no claim of product performance.

## What can an arm communicate without a face?

Start with [the unlabelled comparison](figures/arm-comparison.gif), then [the four performances in chapter 61](61-creative-planner.md). Compare [Pollick et al. on arm motion](https://pubmed.ncbi.nlm.nih.gov/11716834/) with [Patel et al. on judging confidence](https://pubmed.ncbi.nlm.nih.gov/23034708/) and [Dupuis et al. on reaching after fatigue](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0249403). Separate what a viewer infers from what a movement measurement shows. The exact pauses, peaks, recovery pattern and arm illustrations are original examples for this design.

## When does the body lead the hand?

Compare [Ma and Feldman](https://pubmed.ncbi.nlm.nih.gov/7623104/) with [Rossi et al.](https://pubmed.ncbi.nlm.nih.gov/11790827/) on onset and compensation. Then read [Staggered Poses](https://graphics.cs.wisc.edu/Papers/2008/CBSG08/splayedSca08Final.pdf#page=1) on editable event timing and [Poyo Solanas et al.](https://www.nature.com/articles/s41598-020-63125-1) on posture and perception. [Chapter 62](62-whole-body-performance.md) proposes four whole-body performances. The numerical timings and loads are worked examples, with no claim that the studies measured or validated these particular takes.

## How should the C++20 implementation be structured?

Follow [the build boundaries](66-cpp-project.md) from [Cockburn's original pattern](https://alistair.cockburn.us/hexagonal-architecture/) to the [CMake build system](https://cmake.org/cmake/help/v4.3/manual/cmake-buildsystem.7.html). Check [the math choices](67-math-libraries.md) against [Eigen's solver assumptions](https://libeigen.gitlab.io/eigen/docs-5.0/group__TopicSparseSystems.html). Review [the ownership rules](68-memory-ownership.md) alongside [the C++ Core Guidelines](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rr-owner). The seven targets and the proposed build order are product decisions.

## How to audit the analysis

- The [mechanics](01-mechanics.md) and [targeting](02-targeting.md) chapters state the simplified model before rearranging its equations. The threshold examples, scene dimensions and gains are illustrative choices.
- [The complete shot](10-case-study.md) traces one candidate through flight, interference, capture and stopping. It includes a separate point-mass wind calculation. The diagrams illustrate the stated equations and numerical example.
- [Motion selection](12-motion-selection.md) derives the alternatives for one idealized motor using integration, boundary constraints and a variational argument. The cited research motivates the questions. The worked rail numbers follow from the stated inputs.
- [The feasibility assessment](09-design.md) distinguishes mathematical impossibility, sensitivity, missing input information and limits of the evidence. The tolerance and error scenarios illustrate the effects. They do not establish universal thresholds.
- Official engine and format documentation establishes a capability in the cited version. Importers can support subsets. The guide identifies where a receiving application must be measured.
- The added graphs are plots of the equations, poses, contact regions and test assumptions in [chapters 14](14-arm.md), [15](15-demand.md), [16](16-condition.md), [17](17-locomotion.md), [20](20-graphs.md) and [25](25-arm-workflow.md). They do not represent measured tissue response or traces captured from a working application.
- The architecture figure is the proposed mapping in [chapter 26](26-architecture.md). The delay graph plots the mean power derived from the chosen harmonic motion in [§27.8](27-solver.md). No host timing measurements are implied.
- Controls, event handling, priorities and numerical thresholds explicitly described as proposed, fictional or illustrative are design choices. Where a result is derived algebraically, the cited law and stated inputs are its source. [Chapter 22](22-review.md) identifies how each type of claim can be tested.
- In the index below each exact external URL is listed once under the first numbered chapter using it. Different releases, API sections and PDF page links may refer to the same publication. The linked chapter numbers show where to read the claim in context.

## 1 · From a moving point to a spinning prop

| Publication or topic | Source site | Cited in |
|---|---|---|
| [OpenStax on Newton's second law](https://openstax.org/books/university-physics-volume-1/pages/5-3-newtons-second-law) | openstax.org | [1](01-mechanics.md) · [5](05-forces-props.md) · [12](12-motion-selection.md) |
| [OpenStax, impulse–momentum theorem](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions) | openstax.org | [1](01-mechanics.md) · [5](05-forces-props.md) · [10](10-case-study.md) · [20](20-graphs.md) · [27](27-solver.md) · [36](36-solver-trials.md) |
| [Baraff, sections 2.3–2.5 on angular velocity and point velocity](https://www.cs.cmu.edu/~baraff/pbm/rigid1.pdf) | cs.cmu.edu | [1](01-mechanics.md) · [4](04-meshes.md) · [5](05-forces-props.md) · [10](10-case-study.md) · [13](13-rig.md) |
| [OpenStax on vector products](https://openstax.org/books/university-physics-volume-1/pages/2-4-products-of-vectors) | openstax.org | [1](01-mechanics.md) · [5](05-forces-props.md) |
| [OpenStax, projectile motion, equations 4.19–4.23](https://openstax.org/books/university-physics-volume-1/pages/4-3-projectile-motion) | openstax.org | [1](01-mechanics.md) · [2](02-targeting.md) · [5](05-forces-props.md) · [10](10-case-study.md) · [43](43-own-solver.md) |
| [Lynch and Park, exponential coordinates of rotation](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-2-3-exponential-coordinates-of-rotation-part-1-of-2/) | modernrobotics.northwestern.edu | [1](01-mechanics.md) · [11](11-characters.md) · [22](22-review.md) · [27](27-solver.md) |
| [OpenStax on work and kinetic energy](https://openstax.org/books/university-physics-volume-1/pages/7-summary) | openstax.org | [1](01-mechanics.md) · [12](12-motion-selection.md) |
| [OpenStax on rotational kinetic energy](https://openstax.org/books/university-physics-volume-1/pages/10-4-moment-of-inertia-and-rotational-kinetic-energy) | openstax.org | [1](01-mechanics.md) · [4](04-meshes.md) |
| [potential energy](https://openstax.org/books/university-physics-volume-1/pages/8-1-potential-energy-of-a-system) | openstax.org | [1](01-mechanics.md) |

## 2 · Solving for A → B

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Witkin and Kass on spacetime constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf) | cs.cmu.edu | [2](02-targeting.md) · [12](12-motion-selection.md) · [19](19-controls.md) · [21](21-movement.md) · [43](43-own-solver.md) · [61](61-creative-planner.md) · [62](62-whole-body-performance.md) · [63](63-movement-profiles.md) |
| [Popović et al., *Interactive Manipulation of Rigid Body Simulations*, SIGGRAPH 2000](https://graphics.cs.cmu.edu/?p=662) | graphics.cs.cmu.edu | [2](02-targeting.md) · [8](08-market.md) |
| [Tedrake, compliant and complementarity models](https://underactuated.mit.edu/multibody.html) | underactuated.mit.edu | [2](02-targeting.md) · [3](03-simulation.md) · [10](10-case-study.md) · [11](11-characters.md) · [13](13-rig.md) · [14](14-arm.md) · [33](33-solver-decision.md) · [34](34-backends.md) · [36](36-solver-trials.md) · [38](38-consistency.md) · [40](40-baked-scope.md) · [43](43-own-solver.md) · [44](44-representation.md) · [46](46-coupled-step.md) · [47](47-arm-step.md) · [48](48-muscle-planner.md) · [51](51-muscle-placement.md) · [57](57-quadruped-3d.md) · [62](62-whole-body-performance.md) · [63](63-movement-profiles.md) |
| [MIT's contact and hybrid systems notes](https://underactuated.mit.edu/contact.html) | underactuated.mit.edu | [2](02-targeting.md) · [11](11-characters.md) · [12](12-motion-selection.md) · [18](18-realtime.md) · [19](19-controls.md) · [21](21-movement.md) · [27](27-solver.md) · [33](33-solver-decision.md) · [34](34-backends.md) · [38](38-consistency.md) · [46](46-coupled-step.md) · [62](62-whole-body-performance.md) |
| [Tedrake on the double integrator](https://underactuated.mit.edu/dp.html) | underactuated.mit.edu | [2](02-targeting.md) · [12](12-motion-selection.md) |
| [Modern Robotics on cubic and quintic time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/) | modernrobotics.northwestern.edu | [2](02-targeting.md) · [12](12-motion-selection.md) · [14](14-arm.md) · [40](40-baked-scope.md) · [46](46-coupled-step.md) · [61](61-creative-planner.md) · [62](62-whole-body-performance.md) · [64](64-profile-study.md) |
| [path and time-scaling distinction in Modern Robotics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-1-of-2/) | modernrobotics.northwestern.edu | [2](02-targeting.md) · [19](19-controls.md) · [20](20-graphs.md) · [25](25-arm-workflow.md) · [61](61-creative-planner.md) |
| [Modern Robotics on second-order error dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-1-of-3/) | modernrobotics.northwestern.edu | [2](02-targeting.md) · [9](09-design.md) · [11](11-characters.md) · [14](14-arm.md) |
| [Modern Robotics on computed torque](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-3-of-3/) | modernrobotics.northwestern.edu | [2](02-targeting.md) · [14](14-arm.md) · [46](46-coupled-step.md) |
| [MIT, direct shooting and direct transcription](https://underactuated.mit.edu/trajopt.html) | underactuated.mit.edu | [2](02-targeting.md) · [9](09-design.md) · [12](12-motion-selection.md) · [18](18-realtime.md) · [21](21-movement.md) · [22](22-review.md) · [33](33-solver-decision.md) · [43](43-own-solver.md) · [48](48-muscle-planner.md) · [50](50-custom-muscles.md) · [51](51-muscle-placement.md) · [56](56-quadruped-design.md) · [59](59-quadruped-control.md) |
| [vector linearization used in numerical inverse kinematics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/6-2-numerical-inverse-kinematics-part-1-of-2/) | modernrobotics.northwestern.edu | [2](02-targeting.md) · [11](11-characters.md) |
| [finite-difference Jacobian construction](https://fncbook.com/python/quasinewton/) | fncbook.com | [2](02-targeting.md) |
| [trust region](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.least_squares.html) | docs.scipy.org | [2](02-targeting.md) |

## 3 · Simulation, impacts and numerical error

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Fiedler on time accumulation and interpolation](https://gafferongames.com/post/fix_your_timestep/) | gafferongames.com | [3](03-simulation.md) |
| [Box2D on continuous collision and bullet handling](https://box2d.org/documentation/md_simulation.html) | box2d.org | [3](03-simulation.md) |
| [Catto, accumulation and warm starts](https://box2d.org/posts/2024/02/solver2d/) | box2d.org | [3](03-simulation.md) |
| [MuJoCo 3.3.6 on integrators](https://mujoco.readthedocs.io/en/3.3.6/computation/#numerical-integration) | mujoco.readthedocs.io | [3](03-simulation.md) |
| [Fiedler on integration](https://www.gafferongames.com/post/integration_basics/) | gafferongames.com | [3](03-simulation.md) |
| [Driscoll and Braun, Runge–Kutta methods](https://fncbook.com/rk/) | fncbook.com | [3](03-simulation.md) |
| [Baraff and Witkin on implicit integration of cloth](https://www.cs.cornell.edu/courses/cs667/2005sp/readings/baraff98.pdf) | cs.cornell.edu | [3](03-simulation.md) |
| [documented architecture](https://github.com/jrouwe/JoltPhysics/blob/master/Docs/Architecture.md) | github.com | [3](03-simulation.md) · [27](27-solver.md) |
| [MuJoCo, generalized coordinates, forces and constraints](https://mujoco.readthedocs.io/en/3.3.6/computation/) | mujoco.readthedocs.io | [3](03-simulation.md) · [11](11-characters.md) · [13](13-rig.md) · [18](18-realtime.md) · [26](26-architecture.md) · [27](27-solver.md) · [31](31-validation.md) · [34](34-backends.md) · [37](37-mujoco.md) |
| [Dynamic trees](https://box2d.org/documentation/group__tree.html) | box2d.org | [3](03-simulation.md) |
| [Catto's Continuous Collision presentation](https://box2d.org/files/ErinCatto_ContinuousCollision_GDC2013.pdf) | box2d.org | [3](03-simulation.md) · [10](10-case-study.md) · [33](33-solver-decision.md) |
| [Stanford CME 306, section 10.2 on collisions](https://web.stanford.edu/class/cme306/Lecture/2008/All-Lectures.pdf#page=27) | web.stanford.edu | [3](03-simulation.md) |
| [Understanding Constraints](https://box2d.org/files/ErinCatto_UnderstandingConstraints_GDC2014.pdf) | box2d.org | [3](03-simulation.md) |
| [Rigid-body, character and ragdoll functionality](https://github.com/jrouwe/JoltPhysics) | github.com | [3](03-simulation.md) · [8](08-market.md) · [27](27-solver.md) · [43](43-own-solver.md) |

## 4 · Turning a mesh into a physical object

| Publication or topic | Source site | Cited in |
|---|---|---|
| [PhysX distinguishes actor and mass frames](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/RigidBodyDynamics.html) | nvidia-omniverse.github.io | [4](04-meshes.md) · [5](05-forces-props.md) |
| [Epic's Physics Asset Editor](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-asset-editor-in-unreal-engine) | dev.epicgames.com | [4](04-meshes.md) |
| [Baraff and Witkin on cloth stretch, shear and bending](https://graphics.stanford.edu/courses/cs448-01-spring/papers/baraff2.pdf) | graphics.stanford.edu | [4](04-meshes.md) · [13](13-rig.md) · [44](44-representation.md) |
| [PhysX tetrahedral soft bodies](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/_api_build/class_px_soft_body_mesh.html) | nvidia-omniverse.github.io | [4](04-meshes.md) |
| [O'Brien and Hodgins, *Graphical Modeling and Animation of Brittle Fracture*](https://graphics.stanford.edu/courses/cs448-01-spring/papers/obrien.pdf) | graphics.stanford.edu | [4](04-meshes.md) · [5](05-forces-props.md) · [16](16-condition.md) · [44](44-representation.md) · [45](45-changing-objects.md) |
| [Fazeli et al., *Identifiability Analysis of Planar Rigid-Body Frictional Contact*](https://groups.csail.mit.edu/robotics-center/public_papers/Fazeli15.pdf) | groups.csail.mit.edu | [4](04-meshes.md) |
| [inertial identification from measured torque and motion](https://dspace.mit.edu/entities/publication/afb91e92-87d8-4203-8733-861f012df85f) | dspace.mit.edu | [4](04-meshes.md) |
| [Illinois Dynamics Reference](https://dynref.engr.illinois.edu/rem.html) | dynref.engr.illinois.edu | [4](04-meshes.md) |
| [Khronos glTF 2.0 specification, sections 3.4–3.7 and Animation](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.pdf) | registry.khronos.org | [4](04-meshes.md) |
| [Khronos's validation tool](https://github.com/KhronosGroup/glTF-Validator) | github.com | [4](04-meshes.md) · [31](31-validation.md) |
| [mass properties](https://openusd.org/24.08/api/class_usd_physics_mass_a_p_i.html) | openusd.org | [4](04-meshes.md) |
| [collision approximations](https://openusd.org/24.08/api/class_usd_physics_mesh_collision_a_p_i.html) | openusd.org | [4](04-meshes.md) |
| [glTF sections 3.4–3.5](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.pdf#page=25) | registry.khronos.org | [4](04-meshes.md) |
| [homogeneous-transform convention of Lynch and Park](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/) | modernrobotics.northwestern.edu | [4](04-meshes.md) · [5](05-forces-props.md) · [6](06-blender.md) · [7](07-game-engines.md) · [13](13-rig.md) · [29](29-game-hosts.md) · [30](30-standalone.md) · [32](32-baked-animation.md) · [54](54-rig-designer.md) · [63](63-movement-profiles.md) |
| [PBRT section 2.8](https://www.pbr-book.org/3ed-2018/Geometry_and_Transformations/Applying_Transformations) | pbr-book.org | [4](04-meshes.md) |
| [glTF section 3.7](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#meshes) | registry.khronos.org | [4](04-meshes.md) |
| [CGAL's mesh repair guide](https://doc.cgal.org/latest/PMP_Mesh_repair/) | doc.cgal.org | [4](04-meshes.md) |
| [PhysX 5.4's rigid body collision guide](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/RigidBodyCollision.html) | nvidia-omniverse.github.io | [4](04-meshes.md) |
| [CoACD](https://github.com/SarahWeiii/CoACD) | github.com | [4](04-meshes.md) |
| [contact generation and rest-distance conventions](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/AdvancedCollisionDetection.html) | nvidia-omniverse.github.io | [4](04-meshes.md) · [5](05-forces-props.md) |
| [Modern Robotics 8.2 on rotational inertia](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-2-dynamics-of-a-single-rigid-body-part-1-of-2/) | modernrobotics.northwestern.edu | [4](04-meshes.md) · [6](06-blender.md) |
| [Mirtich's paper and corrected implementation notes](https://people.eecs.berkeley.edu/~jfc/mirtich/massProps.html) | people.eecs.berkeley.edu | [4](04-meshes.md) |
| [Eberly's triangle integration algorithm, sections 2–5](https://www.geometrictools.com/Documentation/PolyhedralMassProperties.pdf) | geometrictools.com | [4](04-meshes.md) |
| [Telea's signed volume explanation](https://webspace.science.uu.nl/~telea001/MR/TechnicalTips) | webspace.science.uu.nl | [4](04-meshes.md) |
| [Tatum, parallel-axis theorems for a solid](https://phys.libretexts.org/Bookshelves/Classical_Mechanics/Classical_Mechanics_%28Tatum%29/02%3A_Moments_of_Inertia/2.15%3A_Solid_Body) | phys.libretexts.org | [4](04-meshes.md) |
| [physical pendulum period](https://openstax.org/books/university-physics-volume-1/pages/15-4-pendulums) | openstax.org | [4](04-meshes.md) · [21](21-movement.md) |
| [The skin definition and inverse-bind rules](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skin-inversebindmatrices) | registry.khronos.org | [4](04-meshes.md) · [30](30-standalone.md) |
| [the Khronos skin schema](https://github.com/KhronosGroup/glTF/blob/main/specification/2.0/schema/skin.schema.json) | github.com | [4](04-meshes.md) |
| [glTF 2.0, sections 3.7.2–3.7.3](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skins) | registry.khronos.org | [4](04-meshes.md) · [30](30-standalone.md) · [54](54-rig-designer.md) |
| [Khronos's worked skinning example](https://github.com/KhronosGroup/glTF-Tutorials/blob/main/gltfTutorial/gltfTutorial_020_Skins.md) | github.com | [4](04-meshes.md) |
| [Epic's body and constraint profiles](https://dev.epicgames.com/documentation/unreal-engine/using-profiles-for-bodies-and-constraints-in-unreal-engine?lang=en-US) | dev.epicgames.com | [4](04-meshes.md) |
| [libigl's discussion of mass matrices](https://libigl.github.io/tutorial/) | libigl.github.io | [4](04-meshes.md) |
| [Macklin, Müller and Chentanez, XPBD, equations 5, 7 and 16–18](https://mmacklin.com/xpbd.pdf) | mmacklin.com | [4](04-meshes.md) · [13](13-rig.md) · [27](27-solver.md) · [44](44-representation.md) |
| [OpenStax, stress, strain and elastic modulus](https://openstax.org/books/university-physics-volume-1/pages/12-3-stress-strain-and-elastic-modulus) | openstax.org | [4](04-meshes.md) |
| [Small Steps in Physics Simulation](https://mmacklin.com/smallsteps.pdf) | mmacklin.com | [4](04-meshes.md) · [18](18-realtime.md) · [33](33-solver-decision.md) |
| [Bridson et al. on robust cloth contact](https://graphics.stanford.edu/papers/cloth-sig02/cloth.pdf) | graphics.stanford.edu | [4](04-meshes.md) · [13](13-rig.md) · [44](44-representation.md) |
| [Baraff et al., *Untangling Cloth*](https://doi.org/10.1145/882262.882357) | doi.org | [4](04-meshes.md) |
| [Bargteil et al., equation 1](https://graphics.cs.cmu.edu/projects/Bargteil-2007-AFE/Bargteil-2007-AFE.pdf#page=3) | graphics.cs.cmu.edu | [4](04-meshes.md) |
| [publication record](https://research-explorer.ista.ac.at/record/3765) | research-explorer.ista.ac.at | [4](04-meshes.md) |

## 5 · Wind, external forces and prop interactions

| Publication or topic | Source site | Cited in |
|---|---|---|
| [NASA Glenn's drag equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/) | www1.grc.nasa.gov | [5](05-forces-props.md) · [6](06-blender.md) · [8](08-market.md) · [10](10-case-study.md) · [13](13-rig.md) |
| [MuJoCo on handling velocity-dependent forces](https://mujoco.readthedocs.io/en/3.3.4/computation/fluid.html) | mujoco.readthedocs.io | [5](05-forces-props.md) |
| [NASA Glenn discusses shape effects and comparison conditions](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/effects-of-shape-on-drag/) | www1.grc.nasa.gov | [5](05-forces-props.md) |
| [OpenStax's static friction inequality](https://openstax.org/books/university-physics-volume-1/pages/6-2-friction) | openstax.org | [5](05-forces-props.md) · [9](09-design.md) · [36](36-solver-trials.md) |
| [slipping versus tipping analysis in *Engineering Statics*, section 9.2](https://engineeringstatics.org/Chapter_09-slipping-vs--tipping.html) | engineeringstatics.org | [5](05-forces-props.md) |
| [NIST law of uncertainty propagation](https://www.nist.gov/pml/nist-technical-note-1297/nist-tn-1297-appendix-law-propagation-uncertainty) | nist.gov | [5](05-forces-props.md) · [9](09-design.md) |
| [NASA Glenn on drag coefficient and flow conditions](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-coefficient/) | www1.grc.nasa.gov | [5](05-forces-props.md) · [9](09-design.md) |
| [Bhat et al., *Estimating Cloth Simulation Parameters from Video*, p. 3](https://homes.cs.washington.edu/~seitz/papers/bhat-sca03.pdf) | homes.cs.washington.edu | [5](05-forces-props.md) |
| [Archimedes' principle](https://openstax.org/books/college-physics-2e/pages/11-7-archimedes-principle) | openstax.org | [5](05-forces-props.md) |
| [Tatum on the centre of buoyancy](https://phys.libretexts.org/Bookshelves/Classical_Mechanics/Classical_Mechanics_%28Tatum%29/16%3A_Hydrostatics/16.09%3A_Floating_Bodies) | phys.libretexts.org | [5](05-forces-props.md) |
| [Bridson and Müller-Fischer's fluid simulation notes](https://www.cs.ubc.ca/~rbridson/fluidsimulation/) | cs.ubc.ca | [5](05-forces-props.md) |
| [Schechter and Bridson](https://www.cs.ubc.ca/~rbridson/docs/schechter-sca08-turbulence.pdf) | cs.ubc.ca | [5](05-forces-props.md) |
| [Blender's field settings](https://docs.blender.org/manual/en/5.0/physics/forces/force_fields/introduction.html) | docs.blender.org | [5](05-forces-props.md) · [8](08-market.md) |
| [PhysX 5.4 documents important exceptions](https://nvidia-omniverse.github.io/PhysX/physx/5.4.0/docs/Joints.html) | nvidia-omniverse.github.io | [5](05-forces-props.md) · [16](16-condition.md) |
| [Modern Robotics 12.2.3](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-3-force-closure/) | modernrobotics.northwestern.edu | [5](05-forces-props.md) · [10](10-case-study.md) |
| [Modern Robotics 8.1.3](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-1-3-understanding-the-mass-matrix/) | modernrobotics.northwestern.edu | [5](05-forces-props.md) |
| [completely inelastic collision relations](https://openstax.org/books/university-physics-volume-1/pages/9-4-types-of-collisions) | openstax.org | [5](05-forces-props.md) · [16](16-condition.md) |
| [Unity on limitations of linear sweeps for rotation](https://docs.unity3d.com/6000.0/Documentation/Manual/sweep-based-ccd.html) | docs.unity3d.com | [5](05-forces-props.md) · [10](10-case-study.md) |
| [Speculative CCD](https://docs.unity3d.com/6000.0/Documentation/Manual/speculative-ccd.html) | docs.unity3d.com | [5](05-forces-props.md) |

## 6 · Blender and the information a baked shot preserves

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Blender's rigid-body introduction](https://docs.blender.org/manual/en/4.5/physics/rigid_body/introduction.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) |
| [dependency graph documentation](https://docs.blender.org/api/4.5/bpy.types.Depsgraph.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) · [31](31-validation.md) |
| [native rigid-body simulation results](https://docs.blender.org/manual/en/4.5/physics/rigid_body/world.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) |
| [converting dynamics to animation keys](https://docs.blender.org/manual/en/4.5/physics/rigid_body/tips.html) | docs.blender.org | [6](06-blender.md) · [23](23-interchange.md) · [28](28-blender-host.md) |
| [Blender's collision shapes and margins](https://docs.blender.org/manual/en/4.5/physics/rigid_body/properties/collisions.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) |
| [Blender's scene units](https://docs.blender.org/manual/en/4.5/scene_layout/scene/properties.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) |
| [Keyframe interpolation](https://docs.blender.org/manual/en/4.5/animation/keyframes/introduction.html) | docs.blender.org | [6](06-blender.md) |
| [custom properties as extras](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html) | docs.blender.org | [6](06-blender.md) · [23](23-interchange.md) · [28](28-blender-host.md) |
| [MIT's piecewise-linear interpolation error bound, Appendix A](https://ocw.mit.edu/courses/2-086-numerical-computation-for-mechanical-engineers-fall-2014/fbffccb918511874abd8fd8b3f256688_MIT2_086F14_Interpolation.pdf#page=14) | ocw.mit.edu | [6](06-blender.md) · [7](07-game-engines.md) |
| [Driscoll and Braun on finite differences](https://fncbook.com/python/finitediffs/) | fncbook.com | [6](06-blender.md) |
| [Khronos specifies strictly increasing sample times and separate cubic tangents](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) | registry.khronos.org | [6](06-blender.md) · [7](07-game-engines.md) · [23](23-interchange.md) · [30](30-standalone.md) · [32](32-baked-animation.md) · [40](40-baked-scope.md) · [45](45-changing-objects.md) · [63](63-movement-profiles.md) |
| [Blender's F-Curve description](https://docs.blender.org/manual/en/4.5/editors/graph_editor/fcurves/properties.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) |
| [Cycles motion blur](https://docs.blender.org/manual/en/4.5/render/cycles/render_settings/motion_blur.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) |
| [Quaternion representation and double cover](https://docs.scipy.org/doc/scipy/reference/generated/scipy.spatial.transform.Rotation.from_quat.html) | docs.scipy.org | [6](06-blender.md) · [7](07-game-engines.md) · [31](31-validation.md) |
| [Wind field](https://docs.blender.org/manual/en/4.5/physics/forces/force_fields/types/wind.html) | docs.blender.org | [6](06-blender.md) |
| [cloth collision settings](https://docs.blender.org/manual/en/4.5/physics/cloth/settings/collisions.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) |
| [Collision modifier](https://docs.blender.org/manual/en/4.5/modeling/modifiers/physics/collision.html) | docs.blender.org | [6](06-blender.md) |
| [bake FBX animation](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_fbx.html) | docs.blender.org | [6](06-blender.md) · [23](23-interchange.md) · [28](28-blender-host.md) |
| [Alembic cache](https://docs.blender.org/manual/en/4.5/files/import_export/alembic.html) | docs.blender.org | [6](06-blender.md) · [28](28-blender-host.md) |
| [OpenUSD](https://docs.blender.org/manual/en/4.5/files/import_export/usd.html) | docs.blender.org | [6](06-blender.md) |
| [UsdPhysics](https://openusd.org/release/api/usd_physics_page_front.html) | openusd.org | [6](06-blender.md) · [30](30-standalone.md) |
| [angular velocity in degrees per second](https://openusd.org/release/api/class_usd_physics_rigid_body_a_p_i.html) | openusd.org | [6](06-blender.md) |

## 7 · Can a game engine inherit the physics of a shot?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Orientation](https://docs.unity3d.com/6000.0/Documentation/Manual/QuaternionAndEulerRotationsInUnity.html) | docs.unity3d.com | [7](07-game-engines.md) |
| [Unity's model import documentation](https://docs.unity3d.com/6000.0/Documentation/Manual/FBXImporter-Model.html) | docs.unity3d.com | [7](07-game-engines.md) |
| [Epic coordinates](https://dev.epicgames.com/documentation/unreal-engine/coordinate-system-and-spaces-in-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [Epic's units reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/units-of-measurement-in-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [right-handed basis with −Z camera forward](https://docs.godotengine.org/en/4.6/classes/class_basis.html) | docs.godotengine.org | [7](07-game-engines.md) · [29](29-game-hosts.md) |
| [metric world](https://docs.godotengine.org/en/4.6/tutorials/3d/introduction_to_3d.html) | docs.godotengine.org | [7](07-game-engines.md) · [29](29-game-hosts.md) |
| [Goldstein, Poole and Safko on axial vectors](https://www.math.toronto.edu/khesin/biblio/GoldsteinPooleSafkoClassicalMechanics.pdf#page=187) | math.toronto.edu | [7](07-game-engines.md) |
| [several meanings of an applied push](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rigidbody.AddForce.html) | docs.unity3d.com | [7](07-game-engines.md) · [8](08-market.md) |
| [mass-sensitive impulse from velocity change](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Physics/AddImpulse) | dev.epicgames.com | [7](07-game-engines.md) |
| [Unity](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rigidbody.AddForceAtPosition.html) | docs.unity3d.com | [7](07-game-engines.md) |
| [Unreal](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Physics/AddForceatLocation) | dev.epicgames.com | [7](07-game-engines.md) |
| [Godot](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectbodystate3d.html#class-physicsdirectbodystate3d-method-apply-force) | docs.godotengine.org | [7](07-game-engines.md) |
| [Unity's animation import settings](https://docs.unity3d.com/6000.0/Documentation/Manual/class-AnimationClip.html) | docs.unity3d.com | [7](07-game-engines.md) · [23](23-interchange.md) · [30](30-standalone.md) |
| [Rigidbody interpolation](https://docs.unity3d.com/6000.0/Documentation/Manual/rigidbody-interpolation.html) | docs.unity3d.com | [7](07-game-engines.md) |
| [FBX sampling](https://dev.epicgames.com/documentation/unreal-engine/fbx-import-options-reference-in-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [Substepping](https://dev.epicgames.com/documentation/unreal-engine/physics-sub-stepping-in-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [access to those properties on import](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/import_configuration.html) | docs.godotengine.org | [7](07-game-engines.md) · [23](23-interchange.md) · [29](29-game-hosts.md) · [32](32-baked-animation.md) · [40](40-baked-scope.md) |
| [Physics interpolation](https://docs.godotengine.org/en/4.6/tutorials/physics/interpolation/physics_interpolation_introduction.html) | docs.godotengine.org | [7](07-game-engines.md) |
| [Unity material combinations](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/PhysicsMaterialCombine.html) | docs.unity3d.com | [7](07-game-engines.md) |
| [Unreal physical materials](https://dev.epicgames.com/documentation/unreal-engine/physical-materials-reference-for-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [Godot physical materials](https://docs.godotengine.org/en/4.6/classes/class_physicsmaterial.html) | docs.godotengine.org | [7](07-game-engines.md) |
| [Mesh colliders](https://docs.unity3d.com/6000.0/Documentation/Manual/mesh-colliders-introduction.html) | docs.unity3d.com | [7](07-game-engines.md) |
| [Static-mesh collision](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [Shape types](https://docs.godotengine.org/en/4.6/tutorials/physics/collision_shapes_3d.html) | docs.godotengine.org | [7](07-game-engines.md) |
| [Imported collision nodes](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/node_type_customization.html) | docs.godotengine.org | [7](07-game-engines.md) |
| [Kinematic motion](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rigidbody.MovePosition.html) | docs.unity3d.com | [7](07-game-engines.md) |
| [Configurable joints](https://docs.unity3d.com/6000.0/Documentation/Manual/class-ConfigurableJoint.html) | docs.unity3d.com | [7](07-game-engines.md) · [23](23-interchange.md) |
| [Simulation and attachment](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Physics/SetSimulatePhysics) | dev.epicgames.com | [7](07-game-engines.md) |
| [AnimatableBody3D](https://docs.godotengine.org/en/4.6/classes/class_animatablebody3d.html) | docs.godotengine.org | [7](07-game-engines.md) · [29](29-game-hosts.md) · [39](39-mujoco-everywhere.md) |
| [Dynamic bodies](https://docs.godotengine.org/en/4.6/classes/class_rigidbody3d.html) | docs.godotengine.org | [7](07-game-engines.md) · [29](29-game-hosts.md) |
| [Physics components](https://dev.epicgames.com/documentation/unreal-engine/physics-components-in-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [Area wind](https://docs.godotengine.org/en/4.6/classes/class_area3d.html#class-area3d-property-wind-force-magnitude) | docs.godotengine.org | [7](07-game-engines.md) |
| [uses Jolt by default for new projects](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html) | docs.godotengine.org | [7](07-game-engines.md) · [23](23-interchange.md) · [29](29-game-hosts.md) · [31](31-validation.md) · [33](33-solver-decision.md) · [35](35-runtime-choice.md) · [38](38-consistency.md) |
| [Take Recorder](https://dev.epicgames.com/documentation/unreal-engine/recording-animation-using-take-recorder-in-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [Sequencer FBX exchange](https://dev.epicgames.com/documentation/unreal-engine/import-and-export-cinematic-fbx-animations-in-unreal-engine) | dev.epicgames.com | [7](07-game-engines.md) |
| [glTF scene export](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/exporting_3d_scenes.html) | docs.godotengine.org | [7](07-game-engines.md) |
| [Godot 4.6 documents both glTF forms](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/available_formats.html) | docs.godotengine.org | [7](07-game-engines.md) · [30](30-standalone.md) · [31](31-validation.md) |

## 8 · Existing tools, buyers and the case for building

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Houdini Ballistic Path, manual](https://www.sidefx.com/docs/houdini/nodes/sop/ballisticpath.html) | sidefx.com | [8](08-market.md) |
| [Unreal's moving-target calculation](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/UGameplayStatics/SuggestProjectileVelocity_Moving-?lang=en-US) | dev.epicgames.com | [8](08-market.md) |
| [INERTIA specifies Blender 5.1 or newer](https://superhivemarket.com/products/inertia/docs) | superhivemarket.com | [8](08-market.md) |
| [Dead Simple Motion, listing](https://superhivemarket.com/products/dead-simple-motion) | superhivemarket.com | [8](08-market.md) |
| [Unreal, fixed-speed calculation](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/Game/SuggestProjectileVelocity) | dev.epicgames.com | [8](08-market.md) |
| [Unity Projectile Toolkit Pro, listing](https://assetstore.unity.com/packages/tools/physics/projectile-toolkit-pro-418120) | assetstore.unity.com | [8](08-market.md) |
| [ballistic editor](https://cascadeur.com/help/tools/physics_tools/ballistic_trajectory) | cascadeur.com | [8](08-market.md) |
| [marker constraints](https://learn.ragdolldynamics.com/documentation/constraints/) | learn.ragdolldynamics.com | [8](08-market.md) |
| [Houdini RBD Bullet Solver](https://www.sidefx.com/docs/houdini/nodes/sop/rbdbulletsolver.html) | sidefx.com | [8](08-market.md) · [43](43-own-solver.md) |
| [RBDLab](https://befxstudios.com/documentation/RBDLab/) | befxstudios.com | [8](08-market.md) |
| [Projectile for Blender, maintainer's documentation](https://github.com/develeon/projectile) | github.com | [8](08-market.md) |
| [Child Of](https://docs.blender.org/manual/en/latest/animation/constraints/relationship/child_of.html) | docs.blender.org | [8](08-market.md) |
| [rigid-body animation](https://docs.blender.org/manual/en/5.0/physics/rigid_body/tips.html) | docs.blender.org | [8](08-market.md) |
| [collision proxies](https://docs.blender.org/manual/en/5.0/physics/rigid_body/properties/collisions.html) | docs.blender.org | [8](08-market.md) |
| [attachments](https://cascadeur.com/help/animation_pipeline/tips_and_how_tos/attaching_objects) | cascadeur.com | [8](08-market.md) |
| [Cascadeur's AutoPhysics manual](https://cascadeur.com/help/tools/autophysics) | cascadeur.com | [8](08-market.md) · [24](24-workflows.md) · [40](40-baked-scope.md) |
| [Cascadeur plans](https://cascadeur.com/plans) | cascadeur.com | [8](08-market.md) |
| [Ragdoll's Blender tutorial](https://learn.ragdolldynamics.com/blender/tutorials/manikin/) | learn.ragdolldynamics.com | [8](08-market.md) |
| [keyframe editor](https://learn.ragdolldynamics.com/releases/2026.12.17/) | learn.ragdolldynamics.com | [8](08-market.md) |
| [guided simulation](https://www.sidefx.com/docs/houdini/destruction/guidedsims.html) | sidefx.com | [8](08-market.md) |
| [Labs RBD to FBX](https://www.sidefx.com/docs/houdini/nodes/out/labs--rbd_to_fbx-3.0.html) | sidefx.com | [8](08-market.md) |
| [Sequencer compensating keys](https://dev.epicgames.com/documentation/unreal-engine/animation-constraint-tools-in-unreal-engine) | dev.epicgames.com | [8](08-market.md) |
| [Mesh2Rig, extension listing](https://extensions.blender.org/add-ons/mesh2rig/) | extensions.blender.org | [8](08-market.md) |
| [rigid-body motion](https://docs.blender.org/manual/en/5.0/physics/rigid_body/introduction.html) | docs.blender.org | [8](08-market.md) |
| [Houdini's KineFX Ragdoll Solver](https://www.sidefx.com/docs/houdini/nodes/sop/kinefx--ragdollsolver.html) | sidefx.com | [8](08-market.md) |
| [predict a gravity path with collision checks](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/Game/PredictProjectilePathByObjectTyp-?lang=en-US) | dev.epicgames.com | [8](08-market.md) |
| [controlled advancement of a physics scene](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/PhysicsScene.Simulate.html) | docs.unity3d.com | [8](08-market.md) |
| [rigid bodies](https://docs.godotengine.org/en/stable/classes/class_rigidbody3d.html) | docs.godotengine.org | [8](08-market.md) |
| [area wind](https://docs.godotengine.org/en/stable/classes/class_area3d.html#class-area3d-property-wind-force-magnitude) | docs.godotengine.org | [8](08-market.md) |
| [Goel and James, *Unified Many-Worlds Browsing*, SIGGRAPH 2022](https://graphics.stanford.edu/papers/umwb/) | graphics.stanford.edu | [8](08-market.md) |
| [Langlois and James, *Inverse-Foley Animation*, SIGGRAPH 2014](https://www.cs.cornell.edu/projects/Sound/ifa/) | cs.cornell.edu | [8](08-market.md) |
| [Twigg and James, *Backward Steps in Rigid Body Simulation*, 2008](https://www.cs.cornell.edu/~djames/papers/TwiggJames08.pdf#page=1) | cs.cornell.edu | [8](08-market.md) |
| [Hahn et al., *Rig-Space Physics*, SIGGRAPH 2012](https://studios.disneyresearch.com/2012/08/05/rig-space-physics/) | studios.disneyresearch.com | [8](08-market.md) |
| [Geilinger et al., *ADD*, 2020, §6.2 and figures 10–11](https://la.disneyresearch.com/wp-content/uploads/ADD-Analytically-Differentiable-Dynamics.pdf#page=11) | la.disneyresearch.com | [8](08-market.md) |
| [paper's comparison and alternative contact sequences](https://disneyresearch.s3.amazonaws.com/wp-content/uploads/20201202140947/ADD-Analytically-Differentiable-Dynamics.pdf#page=11) | disneyresearch.s3.amazonaws.com | [8](08-market.md) |
| [Blender Foundation 2024 annual report, p. 81](https://download.blender.org/foundation/Blender-Foundation-Annual-Report-2024.pdf#page=81) | download.blender.org | [8](08-market.md) |
| [GDC's November 2026 survey summary](https://gdconf.com/state-of-the-game-industry-november-2026/) | gdconf.com | [8](08-market.md) |
| [vendor-hosted interview with Wētā FX practitioners](https://learn.ragdolldynamics.com/blog/20251212_wetafx_lou_casestudy/) | learn.ragdolldynamics.com | [8](08-market.md) |
| [Gumroad listing](https://nodemonkey.gumroad.com/l/inertia) | nodemonkey.gumroad.com | [8](08-market.md) |
| [Ragdoll licence selector](https://my.ragdolldynamics.com/buy) | my.ragdolldynamics.com | [8](08-market.md) |
| [Houdini Indie](https://www.sidefx.com/products/houdini-indie/) | sidefx.com | [8](08-market.md) |
| [SideFX distinguishes Engine editions from artist seats](https://www.sidefx.com/buy/) | sidefx.com | [8](08-market.md) |
| [official Extensions directory terms, §§1, 3.5–3.10 and 5.2](https://extensions.blender.org/terms-of-service/) | extensions.blender.org | [8](08-market.md) · [33](33-solver-decision.md) · [34](34-backends.md) · [39](39-mujoco-everywhere.md) · [42](42-continuity.md) |
| [MIT licence](https://github.com/jrouwe/JoltPhysics/blob/master/LICENSE) | github.com | [8](08-market.md) |
| [Project platform notes](https://github.com/bulletphysics/bullet3) | github.com | [8](08-market.md) · [34](34-backends.md) |
| [zlib terms and listed exceptions](https://github.com/bulletphysics/bullet3/blob/master/LICENSE.txt) | github.com | [8](08-market.md) |
| [MuJoCo's actuation and applied force model](https://mujoco.readthedocs.io/en/stable/computation/) | mujoco.readthedocs.io | [8](08-market.md) |
| [Apache-2.0 repository](https://github.com/google-deepmind/mujoco) | github.com | [8](08-market.md) · [34](34-backends.md) |

## 9 · Feasibility of directed physical animation

| Publication or topic | Source site | Cited in |
|---|---|---|
| [OpenStax on rolling and sliding](https://openstax.org/books/university-physics-volume-1/pages/11-1-rolling-motion) | openstax.org | [9](09-design.md) · [21](21-movement.md) |
| [solid-sphere inertia](https://openstax.org/books/university-physics-volume-1/pages/chapter-11) | openstax.org | [9](09-design.md) |
| [OpenStax on damped oscillations](https://openstax.org/books/university-physics-volume-1/pages/15-5-damped-oscillations) | openstax.org | [9](09-design.md) · [13](13-rig.md) · [38](38-consistency.md) · [45](45-changing-objects.md) |
| [MIT's system identification formulation](https://underactuated.mit.edu/sysid.html) | underactuated.mit.edu | [9](09-design.md) · [38](38-consistency.md) |
| [Tedrake on robust and stochastic control](https://underactuated.mit.edu/robust.html) | underactuated.mit.edu | [9](09-design.md) |

## 10 · A throw that hits the mark and still fails

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Modern Robotics on forces and moments](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-4-wrenches/) | modernrobotics.northwestern.edu | [10](10-case-study.md) · [21](21-movement.md) |
| [OpenStax on conservation of angular momentum](https://openstax.org/books/university-physics-volume-1/pages/11-3-conservation-of-angular-momentum) | openstax.org | [10](10-case-study.md) · [21](21-movement.md) |
| [friction cone and composite wrench construction](https://modernrobotics.northwestern.edu/nu-gm-book-resource/12-2-1-friction/) | modernrobotics.northwestern.edu | [10](10-case-study.md) · [17](17-locomotion.md) · [34](34-backends.md) |

## 11 · When the object is an articulated character

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Tan, Liu and Turk on stable PD for character animation](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf) | faculty.cc.gatech.edu | [11](11-characters.md) · [14](14-arm.md) · [18](18-realtime.md) · [27](27-solver.md) · [36](36-solver-trials.md) · [46](46-coupled-step.md) |
| [authors' project description](https://www.cs.ubc.ca/~van/papers/2018-TOG-deepMimic/index.html) | cs.ubc.ca | [11](11-characters.md) |
| [Jacobian and singularity discussion in Modern Robotics](https://modernrobotics.northwestern.edu/chapters/chapter5/) | modernrobotics.northwestern.edu | [11](11-characters.md) · [14](14-arm.md) · [15](15-demand.md) |
| [Modern Robotics, statics of open chains](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/) | modernrobotics.northwestern.edu | [11](11-characters.md) · [14](14-arm.md) · [15](15-demand.md) · [46](46-coupled-step.md) · [47](47-arm-step.md) · [55](55-quadruped-movements.md) |
| [Tedrake, highly articulated legged robots, centroidal dynamics](https://underactuated.mit.edu/humanoids.html) | underactuated.mit.edu | [11](11-characters.md) · [14](14-arm.md) · [17](17-locomotion.md) · [18](18-realtime.md) · [50](50-custom-muscles.md) · [51](51-muscle-placement.md) · [55](55-quadruped-movements.md) · [58](58-quadruped-balance.md) · [62](62-whole-body-performance.md) |
| [Yin, Loken and van de Panne's SIMBICON](https://www.cs.ubc.ca/~van/papers/simbicon.htm) | cs.ubc.ca | [11](11-characters.md) · [18](18-realtime.md) |
| [time-varying LQR](https://underactuated.mit.edu/lqr.html) | underactuated.mit.edu | [11](11-characters.md) · [18](18-realtime.md) |
| [DeepMimic](https://arxiv.org/abs/1804.02717) | arxiv.org | [11](11-characters.md) |

## 12 · Which motion should the physics select?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Flash and Hogan's study of voluntary arm movement](https://graphics.cs.cmu.edu/nsp/course/15-464/Fall05/papers/flashHogan.pdf) | graphics.cs.cmu.edu | [12](12-motion-selection.md) |
| [jerk-limited trajectory literature](https://www.roboticsproceedings.org/rss17/p015.html) | roboticsproceedings.org | [12](12-motion-selection.md) |
| [Popović and Witkin, physically based motion transformation](https://homes.cs.washington.edu/~zoran/sigg99/preprint.pdf) | homes.cs.washington.edu | [12](12-motion-selection.md) |
| [Popović et al., interactive rigid-body editing](https://graphics.stanford.edu/courses/cs448-01-spring/papers/popovic.pdf) | graphics.stanford.edu | [12](12-motion-selection.md) |
| [Fang and Pollard, physically valid human motion](https://graphics.cs.cmu.edu/nsp/papers/acfSig03.pdf) | graphics.cs.cmu.edu | [12](12-motion-selection.md) |
| [Twigg and James, Many-Worlds Browsing](https://graphics.cs.cmu.edu/projects/mwb/) | graphics.cs.cmu.edu | [12](12-motion-selection.md) |
| [Barbič, da Silva and Popović, reduced optimal control](https://viterbi-web.usc.edu/~jbarbic/reducedControl/BarbicDaSilvaPopovic2009.pdf) | viterbi-web.usc.edu | [12](12-motion-selection.md) |
| [Barbič, Sin and Grinspun, interactive editing of deformable simulations](https://www.cs.columbia.edu/cg/pdfs/1344873352-BarbicSinGrinspun-SIGGRAPH2012.pdf) | cs.columbia.edu | [12](12-motion-selection.md) |
| [work on differentiating contact simulations](https://proceedings.mlr.press/v211/zhong23a.html) | proceedings.mlr.press | [12](12-motion-selection.md) |
| [PartwiseMPC, contact-guided motions](https://www.cs.ubc.ca/~van/papers/2024-partwiseMPC/2024-partwiseMPC.pdf) | cs.ubc.ca | [12](12-motion-selection.md) |
| [study of ballistic human motion by Reitsma and Pollard](https://graphics.cs.cmu.edu/nsp/papers/psarSig03.pdf) | graphics.cs.cmu.edu | [12](12-motion-selection.md) |

## 13 · From a mesh to a body that can act

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Khronos's explanation of skins](https://github.khronos.org/glTF-Tutorials/gltfTutorial/gltfTutorial_020_Skins.html) | github.khronos.org | [13](13-rig.md) |
| [Baraff and Witkin's cloth work](https://graphics.cs.cmu.edu/?p=712) | graphics.cs.cmu.edu | [13](13-rig.md) |
| [MIT on stability and invariant sets](https://underactuated.mit.edu/lyapunov.html) | underactuated.mit.edu | [13](13-rig.md) |

## 14 · How a human arm carries a load from A to B

| Publication or topic | Source site | Cited in |
|---|---|---|
| [OpenStax on moments of inertia and parallel axes](https://openstax.org/books/university-physics-volume-1/pages/10-5-calculating-moments-of-inertia) | openstax.org | [14](14-arm.md) · [37](37-mujoco.md) · [43](43-own-solver.md) · [46](46-coupled-step.md) · [47](47-arm-step.md) · [62](62-whole-body-performance.md) |
| [Illinois on inverse kinematics and redundancy](https://motion.cs.illinois.edu/RoboticSystems/InverseKinematics.html) | motion.cs.illinois.edu | [14](14-arm.md) |
| [Flash and Hogan](https://pubmed.ncbi.nlm.nih.gov/4020415/) | pubmed.ncbi.nlm.nih.gov | [14](14-arm.md) · [48](48-muscle-planner.md) |
| [Carnegie Mellon's geometric derivation](https://www.cs.cmu.edu/~16311/ppp/Kinematics_final.pdf#page=42) | cs.cmu.edu | [14](14-arm.md) |
| [Modern Robotics, Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/) | modernrobotics.northwestern.edu | [14](14-arm.md) · [15](15-demand.md) · [18](18-realtime.md) · [25](25-arm-workflow.md) · [27](27-solver.md) · [48](48-muscle-planner.md) · [49](49-planned-reach.md) · [52](52-tail-layouts.md) · [57](57-quadruped-3d.md) · [61](61-creative-planner.md) |
| [Hicks et al. on musculoskeletal model verification](https://pmc.ncbi.nlm.nih.gov/articles/PMC4321112/) | pmc.ncbi.nlm.nih.gov | [14](14-arm.md) · [16](16-condition.md) · [51](51-muscle-placement.md) · [55](55-quadruped-movements.md) · [56](56-quadruped-design.md) · [59](59-quadruped-control.md) |
| [measurements of shoulder moment arms](https://pmc.ncbi.nlm.nih.gov/articles/PMC2644775/) | pmc.ncbi.nlm.nih.gov | [14](14-arm.md) |
| [Millard et al. on equilibrium and damped muscle models](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) | pmc.ncbi.nlm.nih.gov | [14](14-arm.md) · [46](46-coupled-step.md) · [47](47-arm-step.md) · [48](48-muscle-planner.md) · [49](49-planned-reach.md) · [56](56-quadruped-design.md) · [59](59-quadruped-control.md) |
| [OpenSim's static optimization overview](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53088203) | opensimconfluence.atlassian.net | [14](14-arm.md) |
| [Roby-Brami et al.](https://pubmed.ncbi.nlm.nih.gov/27111914/) | pubmed.ncbi.nlm.nih.gov | [14](14-arm.md) |
| [Biryukova et al.](https://pubmed.ncbi.nlm.nih.gov/10828329/) | pubmed.ncbi.nlm.nih.gov | [14](14-arm.md) |
| [the elbow-circle discussion in Carnegie Mellon's animation research](https://publications.ri.cmu.edu/storage/publications/pub_files/2004/8/451.pdf#page=5) | publications.ri.cmu.edu | [14](14-arm.md) |

## 15 · How a hand target recruits the whole body

| Publication or topic | Source site | Cited in |
|---|---|---|
| [pseudoinverse and optimization treatment in MIT's manipulation notes](https://manipulation.mit.edu/pick.html) | manipulation.mit.edu | [15](15-demand.md) · [62](62-whole-body-performance.md) · [63](63-movement-profiles.md) |
| [motion planning](https://manipulation.mit.edu/trajectories.html) | manipulation.mit.edu | [15](15-demand.md) |
| [force and motion control treatment at MIT](https://manipulation.mit.edu/force.html) | manipulation.mit.edu | [15](15-demand.md) · [18](18-realtime.md) · [27](27-solver.md) |
| [Lynch and Park on eliminating constraint forces](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-7-constrained-dynamics/) | modernrobotics.northwestern.edu | [15](15-demand.md) · [18](18-realtime.md) · [27](27-solver.md) · [44](44-representation.md) · [46](46-coupled-step.md) · [47](47-arm-step.md) |
| [Whole-body planning with centroidal dynamics](https://groups.csail.mit.edu/robotics-center/public_papers/Dai14.pdf) | groups.csail.mit.edu | [15](15-demand.md) · [17](17-locomotion.md) · [18](18-realtime.md) |

## 16 · What changes when a figure tires, a tendon stretches or a link breaks?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [OpenStax on muscle and tendon leverage](https://openstax.org/books/anatomy-and-physiology/pages/11-1-interactions-of-skeletal-muscles-their-fascicle-arrangement-and-their-lever-systems) | openstax.org | [16](16-condition.md) |
| [synovial joint structure](https://openstax.org/books/anatomy-and-physiology-2e/pages/9-4-synovial-joints) | openstax.org | [16](16-condition.md) |
| [Sherman, Seth and Delp on moment arms and the assumptions behind tendon excursion](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) | pmc.ncbi.nlm.nih.gov | [16](16-condition.md) · [27](27-solver.md) · [37](37-mujoco.md) · [46](46-coupled-step.md) · [47](47-arm-step.md) · [48](48-muscle-planner.md) · [49](49-planned-reach.md) · [50](50-custom-muscles.md) · [51](51-muscle-placement.md) · [54](54-rig-designer.md) · [56](56-quadruped-design.md) · [57](57-quadruped-3d.md) |
| [Sueda, Kaufman and Pai's hand animation work](https://www.cs.ubc.ca/paper/musculotendon-simulation-hand-animation) | cs.ubc.ca | [16](16-condition.md) |
| [Geijtenbeek, van de Panne and van der Stappen](https://www.cs.ubc.ca/~van/papers/2013-TOG-MuscleBasedBipeds/2013-TOG-MuscleBasedBipeds.pdf) | cs.ubc.ca | [16](16-condition.md) |
| [OpenSim, first-order activation dynamics](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090590/First-Order%20Activation%20Dynamics) | opensimconfluence.atlassian.net | [16](16-condition.md) · [27](27-solver.md) · [46](46-coupled-step.md) · [47](47-arm-step.md) · [48](48-muscle-planner.md) · [56](56-quadruped-design.md) |
| [Millard et al., *Flexing Computational Muscle*](https://nmbl.stanford.edu/publications/pdf/Millard2013.pdf) | nmbl.stanford.edu | [16](16-condition.md) · [27](27-solver.md) · [37](37-mujoco.md) · [41](41-springs.md) |
| [OpenSim's muscle model description](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090555/Millard%2B2012%2BMuscle%2BModels) | opensimconfluence.atlassian.net | [16](16-condition.md) |
| [Review of tendon and ligament mechanics](https://pmc.ncbi.nlm.nih.gov/articles/PMC8719050/) | pmc.ncbi.nlm.nih.gov | [16](16-condition.md) |
| [OpenSim's joint reaction analysis](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53089600) | opensimconfluence.atlassian.net | [16](16-condition.md) |
| [Optimization-based muscle coordination models](https://pmc.ncbi.nlm.nih.gov/articles/PMC2821033/) | pmc.ncbi.nlm.nih.gov | [16](16-condition.md) |
| [Study of co-contraction, damping and stability in a three-link limb](https://pmc.ncbi.nlm.nih.gov/articles/PMC3257849/) | pmc.ncbi.nlm.nih.gov | [16](16-condition.md) |
| [Xia and Frey Law's original model](https://pubmed.ncbi.nlm.nih.gov/18789445/) | pubmed.ncbi.nlm.nih.gov | [16](16-condition.md) |
| [later work on recovery and the transition equations](https://www.sciencedirect.com/science/article/pii/S002192902030004X) | sciencedirect.com | [16](16-condition.md) |
| [Joint-specific endurance research](https://pmc.ncbi.nlm.nih.gov/articles/PMC3397684/) | pmc.ncbi.nlm.nih.gov | [16](16-condition.md) |
| [spring energy and viscous damping laws](https://openstax.org/books/university-physics-volume-1/pages/15-key-equations) | openstax.org | [16](16-condition.md) |
| [University of Alberta on uniaxial plasticity](https://engcourses-uofa.ca/books/introduction-to-solid-mechanics/constitutive-laws/plasticity/mathematical-modelling-of-plasticity/plasticity-in-uniaxial-stress-state/) | engcourses-uofa.ca | [16](16-condition.md) · [41](41-springs.md) |
| [Yaw's one-dimensional hardening analysis](https://people.wallawalla.edu/~louie.yaw/plasticitypublications/1DplasticityIsoKin.pdf) | people.wallawalla.edu | [16](16-condition.md) · [41](41-springs.md) · [46](46-coupled-step.md) |
| [Abaqus cohesive behaviour and energy evolution](https://docs.software.vt.edu/abaqusv2026/English/SIMACAEELMRefMap/simaelm-c-cohesivebehavior.htm) | docs.software.vt.edu | [16](16-condition.md) |
| [MIT's fatigue notes](https://ocw.mit.edu/courses/3-91-mechanical-behavior-of-plastics-spring-2007/ee889472ac45a2049ccce27f914ca57c_24_fatigue.pdf#page=6) | ocw.mit.edu | [16](16-condition.md) |
| [Illinois Mechanics Reference on combined axial loading and bending](https://mechref.engr.illinois.edu/sol/bending.html) | mechref.engr.illinois.edu | [16](16-condition.md) |
| [Roylance, *Stresses in Beams*](https://eng.libretexts.org/Bookshelves/Mechanical_Engineering/Mechanics_of_Materials_%28Roylance%29/04%3A_Bending/4.02%3A_Stresses_in_Beams) | eng.libretexts.org | [16](16-condition.md) |
| [*Bone Mechanical Properties in Healthy and Diseased States*](https://pmc.ncbi.nlm.nih.gov/articles/PMC6053074/) | pmc.ncbi.nlm.nih.gov | [16](16-condition.md) |
| [O'Brien, Bargteil and Hodgins on ductile fracture](https://graphics.berkeley.edu/papers/Obrien-GMA-2002-08/Obrien-GMA-2002-08.pdf) | graphics.berkeley.edu | [16](16-condition.md) |
| [Blender's rigid-body constraints documentation](https://docs.blender.org/manual/en/5.0/physics/rigid_body/constraints/introduction.html) | docs.blender.org | [16](16-condition.md) |

## 17 · How a character starts, steps, balances and stops

| Publication or topic | Source site | Cited in |
|---|---|---|
| [*Benchmarking of DCM based architectures*, equations 6–8](https://arxiv.org/pdf/1911.13233#page=5) | arxiv.org | [17](17-locomotion.md) |
| [a human experiment on weight distribution and gait initiation](https://www.frontiersin.org/journals/human-neuroscience/articles/10.3389/fnhum.2017.00127/full) | frontiersin.org | [17](17-locomotion.md) |
| [A separate study of accurate forward stepping](https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2021.691307/full) | frontiersin.org | [17](17-locomotion.md) |
| [Khadiv et al., equations 2–5 and the DCM offset discussion](https://arxiv.org/pdf/1704.01271#page=3) | arxiv.org | [17](17-locomotion.md) |
| [Modern Robotics on time scaling under actuator limits](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-4-time-optimal-time-scaling-part-2-of-3/) | modernrobotics.northwestern.edu | [17](17-locomotion.md) |
| [Khadiv et al.](https://arxiv.org/abs/1704.01271) | arxiv.org | [17](17-locomotion.md) |
| [automatic gait discovery through contact optimisation](https://arxiv.org/abs/1607.04537) | arxiv.org | [17](17-locomotion.md) |
| [McGhee and Frank](https://www.sciencedirect.com/science/article/pii/0025556468900904) | sciencedirect.com | [17](17-locomotion.md) |
| [Orsolino et al. on actuation-aware support](https://arxiv.org/abs/1903.07999) | arxiv.org | [17](17-locomotion.md) · [50](50-custom-muscles.md) · [58](58-quadruped-balance.md) |
| [An experimental quadruped locomotion study](https://www.frontiersin.org/journals/neurorobotics/articles/10.3389/fnbot.2020.607455/full) | frontiersin.org | [17](17-locomotion.md) |
| [The Charlie robot study, figure 11](https://www.dfki.de/fileadmin/user_upload/import/8329_iStruct_JFR2.pdf#page=21) | dfki.de | [17](17-locomotion.md) |
| [*Combining Evolutionary and Adaptive Control Strategies for Quadruped Robotic Locomotion*](https://www.frontiersin.org/journals/neurorobotics/articles/10.3389/fnbot.2019.00071/full) | frontiersin.org | [17](17-locomotion.md) |
| [Owaki and Ishiguro's quadruped experiment](https://www.nature.com/articles/s41598-017-00348-9) | nature.com | [17](17-locomotion.md) · [21](21-movement.md) |

## 18 · What to solve locally, what to coordinate and when to plan ahead

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Kuindersma, Permenter and Tedrake's whole-body controller](https://groups.csail.mit.edu/robotics-center/public_papers/Kuindersma13.pdf) | groups.csail.mit.edu | [18](18-realtime.md) |
| [OpenStax on constant acceleration](https://openstax.org/books/university-physics-volume-1/pages/3-4-motion-with-constant-acceleration) | openstax.org | [18](18-realtime.md) |
| [Real-Time Simulation of Three-Dimensional Shoulder Girdle and Arm Dynamics](https://pmc.ncbi.nlm.nih.gov/articles/PMC4068297/) | pmc.ncbi.nlm.nih.gov | [18](18-realtime.md) |
| [limit-cycle analysis](https://underactuated.mit.edu/limit_cycles.html) | underactuated.mit.edu | [18](18-realtime.md) |

## 19 · What an animator controls

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Disney Research on editing character interpolation subject to positional constraints](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/) | studios.disneyresearch.com | [19](19-controls.md) · [20](20-graphs.md) · [25](25-arm-workflow.md) · [60](60-directing-motion.md) · [61](61-creative-planner.md) · [62](62-whole-body-performance.md) · [63](63-movement-profiles.md) |
| [Modern Robotics, hybrid motion–force control](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-6-hybrid-motion-force-control/) | modernrobotics.northwestern.edu | [19](19-controls.md) · [25](25-arm-workflow.md) |

## 20 · Graphs, force direction and a complete door shot

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Blender F-Curve properties](https://docs.blender.org/manual/en/5.0/editors/graph_editor/fcurves/properties.html) | docs.blender.org | [20](20-graphs.md) |
| [OpenStax on circular motion](https://openstax.org/books/university-physics-volume-1/pages/4-4-uniform-circular-motion) | openstax.org | [20](20-graphs.md) · [21](21-movement.md) |
| [power](https://openstax.org/books/university-physics-volume-1/pages/7-4-power) | openstax.org | [20](20-graphs.md) |
| [OpenStax on rotational work and power](https://openstax.org/books/university-physics-volume-1/pages/10-8-work-and-power-for-rotational-motion) | openstax.org | [20](20-graphs.md) · [62](62-whole-body-performance.md) |
| [Blender's animated strip time](https://docs.blender.org/manual/en/5.0/editors/nla/sidebar.html) | docs.blender.org | [20](20-graphs.md) |

## 21 · Directing movement beyond walking

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Hu et al. on slithering and friction](https://pmc.ncbi.nlm.nih.gov/articles/PMC2700932/) | pmc.ncbi.nlm.nih.gov | [21](21-movement.md) |
| [OpenStax, buoyancy](https://openstax.org/books/university-physics-volume-1/pages/14-4-archimedes-principle-and-buoyancy) | openstax.org | [21](21-movement.md) |
| [NASA lift equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/) | www1.grc.nasa.gov | [21](21-movement.md) |

## 23 · Can Blender and a game engine agree on why the hand slipped?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [keyed custom attributes as animation curves](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-curves-in-unreal-engine) | dev.epicgames.com | [23](23-interchange.md) |
| [Physics Asset profiles](https://dev.epicgames.com/documentation/unreal-engine/physics-asset-editor-in-unreal-engine-tools-and-profiles) | dev.epicgames.com | [23](23-interchange.md) |
| [OpenUSD's drive definition](https://openusd.org/release/api/class_usd_physics_drive_a_p_i.html) | openusd.org | [23](23-interchange.md) |

## 24 · How existing tools handle a character under load

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Graph Editor documentation](https://cascadeur.com/help/tools/animation_tools/graph_editor) | cascadeur.com | [24](24-workflows.md) |
| [introductory Plotter exercise](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53088700) | opensimconfluence.atlassian.net | [24](24-workflows.md) |
| [Ragdoll's Blender manikin tutorial](https://learn.ragdolldynamics.com/tutorials/manikin_ragdoll_blender/) | learn.ragdolldynamics.com | [24](24-workflows.md) · [40](40-baked-scope.md) |
| [SideFX's Houdini crowd documentation](https://www.sidefx.com/docs/houdini/crowds/ragdoll.html) | sidefx.com | [24](24-workflows.md) · [40](40-baked-scope.md) |
| [Full-Body IK in Control Rig](https://dev.epicgames.com/documentation/unreal-engine/control-rig-fullbody-ik-in-unreal-engine) | dev.epicgames.com | [24](24-workflows.md) |
| [Physics Control's limb setup](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/PhysicsControl/CreateControlsfromLimbBonesandCo-) | dev.epicgames.com | [24](24-workflows.md) |
| [experimental 5.6 component reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsControlComponent?application_version=5.6) | dev.epicgames.com | [24](24-workflows.md) · [35](35-runtime-choice.md) |
| [MuJoCo's muscle model](https://mujoco.readthedocs.io/en/3.2.6/modeling.html#muscles) | mujoco.readthedocs.io | [24](24-workflows.md) |
| [Dembia and colleagues' OpenSim Moco study, figures 8–9](https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1008493) | journals.plos.org | [24](24-workflows.md) |
| [Unreal's constraint reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-constraint-reference-in-unreal-engine) | dev.epicgames.com | [24](24-workflows.md) |
| [Houdini's bending and breaking guide](https://www.sidefx.com/docs/houdini/destruction/plasticity.html) | sidefx.com | [24](24-workflows.md) |

## 26 · Three workflows built on one physics core

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Alistair Cockburn's original Ports and Adapters pattern](https://alistair.cockburn.us/hexagonal-architecture) | alistair.cockburn.us | [26](26-architecture.md) |
| [Drake's compliant contact treatment](https://drake.mit.edu/doxygen_cxx/group__compliant__contact.html) | drake.mit.edu | [26](26-architecture.md) · [33](33-solver-decision.md) · [34](34-backends.md) |
| [FMI 3.0.2 co-simulation specification](https://fmi-standard.org/docs/3.0.2/) | fmi-standard.org | [26](26-architecture.md) · [27](27-solver.md) |

## 27 · How the host-independent solver would calculate one physical step

| Publication or topic | Source site | Cited in |
|---|---|---|
| [OSQP's documented problem class](https://osqp.org/docs/) | osqp.org | [27](27-solver.md) |
| [Stewart and Trinkle on implicit time stepping](https://www.cse.lehigh.edu/~trink/Papers/STicra00.pdf) | cse.lehigh.edu | [27](27-solver.md) · [33](33-solver-decision.md) · [46](46-coupled-step.md) |
| [Baraff and Witkin](https://publications.ri.cmu.edu/large-steps-in-cloth-simulation) | publications.ri.cmu.edu | [27](27-solver.md) |
| [Sadjina et al. in coupled simulation](https://arxiv.org/abs/1602.06434) | arxiv.org | [27](27-solver.md) · [38](38-consistency.md) |
| [MuJoCo documents loading MJCF and URDF descriptions](https://mujoco.readthedocs.io/en/3.3.6/modeling.html) | mujoco.readthedocs.io | [27](27-solver.md) · [30](30-standalone.md) · [37](37-mujoco.md) |
| [spatial tendons](https://mujoco.readthedocs.io/en/3.3.6/XMLreference.html) | mujoco.readthedocs.io | [27](27-solver.md) |
| [distinct termination statuses](https://osqp.org/docs/interfaces/status_values.html) | osqp.org | [27](27-solver.md) |

## 28 · Blender as the authoring host for an independent solver

| Publication or topic | Source site | Cited in |
|---|---|---|
| [custom properties on data-blocks](https://docs.blender.org/manual/en/4.5/files/custom_properties.html) | docs.blender.org | [28](28-blender-host.md) |
| [Actions with slots for different animated data-blocks](https://docs.blender.org/manual/en/4.5/animation/actions.html) | docs.blender.org | [28](28-blender-host.md) |
| [library overrides](https://docs.blender.org/manual/en/4.5/files/linked_libraries/library_overrides.html) | docs.blender.org | [28](28-blender-host.md) |
| [local-to-pose conversion](https://docs.blender.org/api/4.5/bpy.types.Bone.html) | docs.blender.org | [28](28-blender-host.md) |
| [the pose-bone frame](https://docs.blender.org/api/4.5/bpy.types.PoseBone.html) | docs.blender.org | [28](28-blender-host.md) |
| [Armature modifier](https://docs.blender.org/manual/en/4.5/modeling/modifiers/deform/armature.html) | docs.blender.org | [28](28-blender-host.md) |
| [Bendy Bones](https://docs.blender.org/manual/en/4.5/animation/armatures/bones/properties/bendy_bones.html) | docs.blender.org | [28](28-blender-host.md) |
| [Object API's local-matrix warning](https://docs.blender.org/api/current/bpy.types.Object.html) | docs.blender.org | [28](28-blender-host.md) |
| [bone structure convention](https://docs.blender.org/manual/en/4.5/animation/armatures/bones/structure.html) | docs.blender.org | [28](28-blender-host.md) · [54](54-rig-designer.md) |
| [bone relations](https://docs.blender.org/manual/en/4.5/animation/armatures/bones/properties/relations.html) | docs.blender.org | [28](28-blender-host.md) |
| [drivers](https://docs.blender.org/manual/en/4.5/animation/drivers/introduction.html) | docs.blender.org | [28](28-blender-host.md) |
| [frame rate and time settings](https://docs.blender.org/manual/en/4.5/render/output/properties/format.html) | docs.blender.org | [28](28-blender-host.md) |
| [render settings fields](https://docs.blender.org/api/4.5/bpy.types.RenderSettings.html) | docs.blender.org | [28](28-blender-host.md) |
| [NLA strip properties](https://docs.blender.org/manual/en/4.5/editors/nla/sidebar.html) | docs.blender.org | [28](28-blender-host.md) |
| [Blender 4.5 Bake Action operator](https://docs.blender.org/api/4.5/bpy.ops.nla.html) | docs.blender.org | [28](28-blender-host.md) |
| [Scene frame evaluation](https://docs.blender.org/api/4.5/bpy.types.Scene.html) | docs.blender.org | [28](28-blender-host.md) |
| [Context evaluation](https://docs.blender.org/api/4.5/bpy.types.Context.html) | docs.blender.org | [28](28-blender-host.md) |
| [evaluated data-block lookup](https://docs.blender.org/api/4.5/bpy.types.ID.html) | docs.blender.org | [28](28-blender-host.md) |
| [IK modifies multiple bones and runs after other constraints on affected bones](https://docs.blender.org/manual/en/4.5/animation/constraints/tracking/ik_solver.html) | docs.blender.org | [28](28-blender-host.md) |
| [Child Of constraint](https://docs.blender.org/manual/en/4.5/animation/constraints/relationship/child_of.html) | docs.blender.org | [28](28-blender-host.md) |
| [Timeline playback options](https://docs.blender.org/manual/en/4.5/editors/timeline.html) | docs.blender.org | [28](28-blender-host.md) |
| [background operation and ordered command-line arguments](https://docs.blender.org/manual/en/4.5/advanced/command_line/arguments.html) | docs.blender.org | [28](28-blender-host.md) |
| [4.5 API cautions](https://docs.blender.org/api/4.5/info_gotcha.html) | docs.blender.org | [28](28-blender-host.md) · [39](39-mujoco-everywhere.md) |
| [dedicated threading guidance](https://docs.blender.org/api/5.0/info_gotchas_threading.html) | docs.blender.org | [28](28-blender-host.md) |
| [4.5 handler documentation](https://docs.blender.org/api/4.5/bpy.app.handlers.html) | docs.blender.org | [28](28-blender-host.md) |
| [Application timers](https://docs.blender.org/api/4.5/bpy.app.timers.html) | docs.blender.org | [28](28-blender-host.md) |
| [extension manifest documentation](https://docs.blender.org/manual/en/4.5/advanced/extensions/getting_started.html) | docs.blender.org | [28](28-blender-host.md) |
| [4.5 wheel packaging guide](https://docs.blender.org/manual/en/4.5/advanced/extensions/python_wheels.html) | docs.blender.org | [28](28-blender-host.md) · [39](39-mujoco-everywhere.md) |
| [extension build and validation tools](https://docs.blender.org/manual/en/4.5/advanced/command_line/extension_arguments.html) | docs.blender.org | [28](28-blender-host.md) |
| [add-on guidelines](https://developer.blender.org/docs/handbook/extensions/addon_guidelines/) | developer.blender.org | [28](28-blender-host.md) |
| [Blender's add-on guidance](https://docs.blender.org/manual/en/4.5/advanced/extensions/addons.html) | docs.blender.org | [28](28-blender-host.md) |
| [4.4 introduced slotted Actions](https://developer.blender.org/docs/release_notes/4.4/animation_rigging/) | developer.blender.org | [28](28-blender-host.md) |
| [changed the animation API](https://developer.blender.org/docs/release_notes/4.4/python_api/) | developer.blender.org | [28](28-blender-host.md) |
| [5.0 API release notes](https://developer.blender.org/docs/release_notes/5.0/python_api/) | developer.blender.org | [28](28-blender-host.md) |
| [4.5 Action channel-bag reference](https://docs.blender.org/api/4.5/bpy.types.ActionChannelbag.html) | docs.blender.org | [28](28-blender-host.md) |
| [bake evaluated Actions](https://docs.blender.org/manual/en/4.5/editors/nla/editing/strip.html) | docs.blender.org | [28](28-blender-host.md) · [40](40-baked-scope.md) |

## 29 · Running the same physical action in Godot and Unreal

| Publication or topic | Source site | Cited in |
|---|---|---|
| [left-handed, Z-up world](https://dev.epicgames.com/documentation/en-us/unreal-engine/coordinate-system-and-spaces-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) |
| [Epic's unit reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/units-of-measurement-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) |
| [limit on steps per rendered frame](https://docs.godotengine.org/en/4.6/classes/class_engine.html) | docs.godotengine.org | [29](29-game-hosts.md) · [35](35-runtime-choice.md) |
| [Root motion extraction](https://docs.godotengine.org/en/4.6/classes/class_animationmixer.html) | docs.godotengine.org | [29](29-game-hosts.md) · [40](40-baked-scope.md) |
| [Skeleton3D](https://docs.godotengine.org/en/4.6/classes/class_skeleton3d.html) | docs.godotengine.org | [29](29-game-hosts.md) |
| [includes bone rest in the bone pose](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/retargeting_3d_skeletons.html) | docs.godotengine.org | [29](29-game-hosts.md) · [32](32-baked-animation.md) |
| [SkeletonModifier3D](https://docs.godotengine.org/en/4.6/classes/class_skeletonmodifier3d.html) | docs.godotengine.org | [29](29-game-hosts.md) |
| [render interpolation](https://docs.godotengine.org/en/4.6/tutorials/physics/interpolation/using_physics_interpolation.html) | docs.godotengine.org | [29](29-game-hosts.md) |
| [Direct body state](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectbodystate3d.html) | docs.godotengine.org | [29](29-game-hosts.md) · [35](35-runtime-choice.md) |
| [shape motion query](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectspacestate3d.html) | docs.godotengine.org | [29](29-game-hosts.md) |
| [active scene tree is unsafe to access from other threads](https://docs.godotengine.org/en/4.6/tutorials/performance/thread_safe_apis.html) | docs.godotengine.org | [29](29-game-hosts.md) · [68](68-memory-ownership.md) |
| [physics processing window for space queries](https://docs.godotengine.org/en/4.6/tutorials/physics/ray-casting.html) | docs.godotengine.org | [29](29-game-hosts.md) |
| [actor tick groups](https://dev.epicgames.com/documentation/en-us/unreal-engine/actor-ticking-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) |
| [force maintenance and deferred collision callbacks during sub-stepping](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-sub-stepping-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [33](33-solver-decision.md) · [35](35-runtime-choice.md) · [38](38-consistency.md) |
| [Chaos rigid-body dynamics and the Chaos Visual Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [35](35-runtime-choice.md) |
| [Physics Asset](https://dev.epicgames.com/documentation/unreal-engine/physics-asset-editor-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [35](35-runtime-choice.md) |
| [Query Only collision](https://dev.epicgames.com/documentation/en-us/unreal-engine/collision-response-reference-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [39](39-mujoco-everywhere.md) |
| [Skeletal Control nodes](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-blueprint-skeletal-controls-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) |
| [animation Event Graph runs on the game thread](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-optimization-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [68](68-memory-ownership.md) |
| [Unreal root motion](https://dev.epicgames.com/documentation/en-us/unreal-engine/root-motion-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [39](39-mujoco-everywhere.md) · [40](40-baked-scope.md) |
| [Epic's skeleton-only FBX guidance](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [31](31-validation.md) · [32](32-baked-animation.md) · [33](33-solver-decision.md) · [40](40-baked-scope.md) |
| [Animation Sequence](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-sequences-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) |
| [GDExtension](https://docs.godotengine.org/en/4.6/tutorials/scripting/gdextension/what_is_gdextension.html) | docs.godotengine.org | [29](29-game-hosts.md) · [39](39-mujoco-everywhere.md) |
| [extension feature selection and exported dependencies](https://docs.godotengine.org/en/4.6/tutorials/scripting/gdextension/gdextension_file.html) | docs.godotengine.org | [29](29-game-hosts.md) · [35](35-runtime-choice.md) · [39](39-mujoco-everywhere.md) |
| [runtime plug-in module](https://dev.epicgames.com/documentation/en-us/unreal-engine/plugins-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [39](39-mujoco-everywhere.md) |
| [modules](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-modules?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) |
| [dedicated-server export](https://docs.godotengine.org/en/4.6/tutorials/export/exporting_projects.html) | docs.godotengine.org | [29](29-game-hosts.md) · [39](39-mujoco-everywhere.md) |
| [staging third-party libraries](https://dev.epicgames.com/documentation/en-us/unreal-engine/integrating-third-party-libraries-into-unreal-engine?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [35](35-runtime-choice.md) · [39](39-mujoco-everywhere.md) |
| [packaging game content](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [35](35-runtime-choice.md) · [39](39-mujoco-everywhere.md) |
| [network physics overview](https://dev.epicgames.com/documentation/en-us/unreal-engine/networked-physics-overview?application_version=5.6) | dev.epicgames.com | [29](29-game-hosts.md) · [35](35-runtime-choice.md) |

## 30 · A standalone ActionFigure application, from rig creation or import to a returned take

| Publication or topic | Source site | Cited in |
|---|---|---|
| [sparse accessors](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#sparse-accessors) | registry.khronos.org | [30](30-standalone.md) |
| [Core glTF node transformations](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#transformations) | registry.khronos.org | [30](30-standalone.md) |
| [glTF animation and Appendix C](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#animations) | registry.khronos.org | [30](30-standalone.md) · [54](54-rig-designer.md) |
| [KHR_animation_pointer extension](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_animation_pointer/README.md) | github.com | [30](30-standalone.md) |
| [Khronos extension registry](https://github.com/KhronosGroup/glTF/blob/main/extensions/README.md) | github.com | [30](30-standalone.md) |
| [FBX evaluator documentation](https://help.autodesk.com/cloudhelp/2019/ENU/FBX-Developer-Help/cpp_ref/class_fbx_anim_evaluator.html) | help.autodesk.com | [30](30-standalone.md) |
| [transformation guide](https://help.autodesk.com/cloudhelp/2018/ENU/FBX-Developer-Help/nodes_and_scene_graph/fbx_nodes/transformation_data.html) | help.autodesk.com | [30](30-standalone.md) |
| [Scene axis and unit conversion](https://help.autodesk.com/cloudhelp/2020/ENU/FBX-Developer-Help/files/nodes_and_scene_graph/fbx_scenes/FBX_Developer_Help_nodes_and_scene_graph_fbx_scenes_scene_axis_and_unit_conversion_html.html) | help.autodesk.com | [30](30-standalone.md) |
| [FBX animation pipeline](https://dev.epicgames.com/documentation/unreal-engine/fbx-animation-pipeline-in-unreal-engine) | dev.epicgames.com | [30](30-standalone.md) |
| [OpenUSD composition](https://openusd.org/release/intro.html) | openusd.org | [30](30-standalone.md) |
| [stage reference on flattening](https://openusd.org/release/api/class_usd_stage.html) | openusd.org | [30](30-standalone.md) |
| [UsdSkel distinguishes skeleton order from animation order](https://openusd.org/release/api/_usd_skel__schemas.html) | openusd.org | [30](30-standalone.md) · [32](32-baked-animation.md) · [45](45-changing-objects.md) |
| [skeleton reference](https://openusd.org/release/api/class_usd_skel_skeleton.html) | openusd.org | [30](30-standalone.md) |
| [OpenUSD linear units](https://openusd.org/release/api/group___usd_geom_linear_units__group.html) | openusd.org | [30](30-standalone.md) |
| [USDZ specification](https://openusd.org/release/spec_usdz.html) | openusd.org | [30](30-standalone.md) |
| [University of Wisconsin's description of Biovision BVH](https://research.cs.wisc.edu/graphics/Courses/cs-838-1999/Jeff/BVH.html) | research.cs.wisc.edu | [30](30-standalone.md) |
| [Alembic project](https://docs.alembic.io/) | docs.alembic.io | [30](30-standalone.md) · [45](45-changing-objects.md) |
| [Blender's Alembic documentation on subframes](https://docs.blender.org/manual/en/4.0/files/import_export/alembic.html) | docs.blender.org | [30](30-standalone.md) |
| [Epic's geometry cache importer](https://dev.epicgames.com/documentation/unreal-engine/alembic-file-importer-in-unreal-engine) | dev.epicgames.com | [30](30-standalone.md) |
| [Library of Congress description of OBJ](https://www.loc.gov/preservation/digital/formats/fdd/fdd000507.shtml) | loc.gov | [30](30-standalone.md) |
| [glTF's animation sampler inputs](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#animation-sampler-input) | registry.khronos.org | [30](30-standalone.md) |
| [floating-point accessor rules](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#accessors) | registry.khronos.org | [30](30-standalone.md) |
| [23 stored fraction bits for normal binary32 numbers](https://docs.oracle.com/cd/E19957-01/806-3568/ncg_math.html) | docs.oracle.com | [30](30-standalone.md) |
| [Autodesk's SDK page](https://aps.autodesk.com/developer/overview/fbx-sdk) | aps.autodesk.com | [30](30-standalone.md) |
| [OpenUSD repository licence file](https://github.com/PixarAnimationStudios/OpenUSD/blob/dev/LICENSE.txt) | github.com | [30](30-standalone.md) |
| [Alembic licence](https://github.com/alembic/alembic/blob/master/LICENSE.txt) | github.com | [30](30-standalone.md) |
| [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | creativecommons.org | [30](30-standalone.md) |
| [Khronos glTF Validator](https://github.com/KhronosGroup/glTF-Validator/blob/main/README.md) | github.com | [30](30-standalone.md) |
| [OpenUSD toolset](https://openusd.org/release/toolset.html) | openusd.org | [30](30-standalone.md) |

## 31 · How to prove a host or delivery route works

| Publication or topic | Source site | Cited in |
|---|---|---|
| [verification methodology discussed by NASA](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/verassess.html) | grc.nasa.gov | [31](31-validation.md) · [36](36-solver-trials.md) · [38](38-consistency.md) |
| [validation](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/valassess.html) | grc.nasa.gov | [31](31-validation.md) |
| [NASA's convergence discussion](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/spatconv.html) | grc.nasa.gov | [31](31-validation.md) |
| [Godot's profiler](https://docs.godotengine.org/en/4.6/tutorials/scripting/debug/the_profiler.html) | docs.godotengine.org | [31](31-validation.md) |
| [native profiling guidance](https://docs.godotengine.org/en/4.6/engine_details/development/profiling/index.html) | docs.godotengine.org | [31](31-validation.md) |
| [Epic's Timing Insights](https://dev.epicgames.com/documentation/en-us/unreal-engine/timing-insights-in-unreal-engine) | dev.epicgames.com | [31](31-validation.md) |

## 32 · From a model or bare skeleton to a baked animation file

| Publication or topic | Source site | Cited in |
|---|---|---|
| [FBX import options](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-import-options-reference-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [32](32-baked-animation.md) |
| [Actions and slots](https://docs.blender.org/manual/en/4.5/editors/dope_sheet/modes/action.html) | docs.blender.org | [32](32-baked-animation.md) · [33](33-solver-decision.md) |
| [FBX animation-only export and action-linking limitations](https://docs.blender.org/manual/en/5.0/addons/import_export/scene_fbx.html) | docs.blender.org | [32](32-baked-animation.md) |
| [Import As Skeleton Bones](https://docs.godotengine.org/en/4.6/classes/class_resourceimporterscene.html) | docs.godotengine.org | [32](32-baked-animation.md) · [40](40-baked-scope.md) |

## 33 · Which parts of the physics solver should ActionFigure build?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [OSQP](https://osqp.org/docs/solver/index.html) | osqp.org | [33](33-solver-decision.md) |
| [Pinocchio algorithms](https://stack-of-tasks.github.io/pinocchio/) | stack-of-tasks.github.io | [33](33-solver-decision.md) |
| [MuJoCo 4.2 tendon reference](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html#tendon-spatial) | mujoco.readthedocs.io | [33](33-solver-decision.md) · [41](41-springs.md) |
| [Jolt architecture](https://jrouwe.github.io/JoltPhysics/) | jrouwe.github.io | [33](33-solver-decision.md) |
| [Le Lidec et al.](https://arxiv.org/abs/2304.06372) | arxiv.org | [33](33-solver-decision.md) · [36](36-solver-trials.md) · [38](38-consistency.md) |
| [tree-aware sparse inertia and factorization](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) | mujoco.readthedocs.io | [33](33-solver-decision.md) · [34](34-backends.md) · [35](35-runtime-choice.md) · [37](37-mujoco.md) · [38](38-consistency.md) · [41](41-springs.md) · [43](43-own-solver.md) · [44](44-representation.md) |
| [independent simulations sharing a model](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) | mujoco.readthedocs.io | [33](33-solver-decision.md) · [35](35-runtime-choice.md) · [37](37-mujoco.md) · [38](38-consistency.md) · [39](39-mujoco-everywhere.md) · [41](41-springs.md) · [42](42-continuity.md) · [43](43-own-solver.md) |
| [Jolt describes using a joint's accumulated constraint impulse to disable it](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Docs/Architecture.md) | github.com | [33](33-solver-decision.md) · [34](34-backends.md) |
| [SimBenchmark methodology](https://leggedrobotics.github.io/SimBenchmark/) | leggedrobotics.github.io | [33](33-solver-decision.md) · [36](36-solver-trials.md) |
| [4.2 force-limit documentation](https://mujoco.readthedocs.io/en/4.2.0/modeling.html) | mujoco.readthedocs.io | [33](33-solver-decision.md) · [37](37-mujoco.md) · [41](41-springs.md) |
| [4.2.0 capstan and friction changes](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) | github.com | [33](33-solver-decision.md) · [34](34-backends.md) · [37](37-mujoco.md) · [39](39-mujoco-everywhere.md) · [42](42-continuity.md) |
| [Jolt 5.6 release notes](https://github.com/jrouwe/JoltPhysics/releases/tag/v5.6.0) | github.com | [33](33-solver-decision.md) · [34](34-backends.md) |
| [4.6-stable third-party manifest, Jolt entry](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/thirdparty/README.md) | raw.githubusercontent.com | [33](33-solver-decision.md) · [35](35-runtime-choice.md) |
| [4.6-stable Jolt contact listener, lines 187–216 and 390–393](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/modules/jolt_physics/spaces/jolt_contact_listener_3d.cpp) | raw.githubusercontent.com | [33](33-solver-decision.md) · [35](35-runtime-choice.md) |
| [MuJoCo repository licence](https://github.com/google-deepmind/mujoco/blob/main/LICENSE) | github.com | [33](33-solver-decision.md) |
| [Jolt 5.6.0 licence](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/LICENSE) | raw.githubusercontent.com | [33](33-solver-decision.md) |
| [Blender's licence page](https://www.blender.org/about/license/) | blender.org | [33](33-solver-decision.md) |
| [Godot's licensing guidance](https://docs.godotengine.org/en/4.6/about/complying_with_licenses.html) | docs.godotengine.org | [33](33-solver-decision.md) |
| [Epic's Unreal Engine agreement](https://www.unrealengine.com/eula/unreal) | unrealengine.com | [33](33-solver-decision.md) |
| [versioned change history](https://mujoco.readthedocs.io/en/4.2.0/changelog.html) | mujoco.readthedocs.io | [33](33-solver-decision.md) · [34](34-backends.md) · [37](37-mujoco.md) · [42](42-continuity.md) |

## 34 · Which physics libraries deserve an ActionFigure trial?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [5.6.1 SDK documentation](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/index.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [Repository tag 3.25](https://github.com/bulletphysics/bullet3/releases/tag/3.25) | github.com | [34](34-backends.md) |
| [1.60.0 release notes](https://drake.mit.edu/release_notes/v1.60.0.html) | drake.mit.edu | [34](34-backends.md) |
| [4.1.0 release](https://github.com/stack-of-tasks/pinocchio/releases/tag/v4.1.0) | github.com | [34](34-backends.md) |
| [comparison's reproducibility notes](https://newton-physics.github.io/newton/1.9.0/solvers/index.html) | newton-physics.github.io | [34](34-backends.md) |
| [PhysX describes its implicit articulation drives](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Articulations.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [Bullet's description of both coordinate options](https://github.com/bulletphysics/bullet3/blob/3.25/docs/pybullet_quickstart_guide/PyBulletQuickstartGuide.md.html) | github.com | [34](34-backends.md) |
| [Catto's sequential-impulse work](https://box2d.org/publications/) | box2d.org | [34](34-backends.md) |
| [discrete simulation documentation](https://drake.mit.edu/doxygen_cxx/group__mbp__discrete.html) | drake.mit.edu | [34](34-backends.md) |
| [Drake discusses coupling feedback to discrete dynamics](https://drake.mit.edu/doxygen_cxx/classdrake_1_1multibody_1_1_multibody_plant.html) | drake.mit.edu | [34](34-backends.md) · [46](46-coupled-step.md) |
| [massless frictionless pulley argument](https://openstax.org/books/university-physics-volume-1/pages/6-1-solving-problems-with-newtons-laws) | openstax.org | [34](34-backends.md) |
| [PhysX 5.6.1 explicitly specifies that behaviour for spatial tendon intermediate attachments](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/classPxArticulationSpatialTendon.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [4.2 joint and tendon reference](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html) | mujoco.readthedocs.io | [34](34-backends.md) · [37](37-mujoco.md) |
| [position differentiation operation](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html) | mujoco.readthedocs.io | [34](34-backends.md) · [37](37-mujoco.md) · [39](39-mujoco-everywhere.md) |
| [constraint inventory](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/README.md) | github.com | [34](34-backends.md) |
| [tagged contact listener documentation](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/Jolt/Physics/Collision/ContactListener.h) | github.com | [34](34-backends.md) |
| [physics system reference](https://jrouwe.github.io/JoltPhysicsDocs/5.6.0/class_physics_system.html) | jrouwe.github.io | [34](34-backends.md) · [35](35-runtime-choice.md) |
| [The ordinary revolute drive](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/Joints.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [solver type reference](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/structPxSolverType.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [The friction model](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/RigidBodyDynamics.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [Reported contact point impulse](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/structPxContactPairPoint.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [The scene flags](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/_api_build/structPxSceneFlag.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [sequential impulse solver](https://raw.githubusercontent.com/bulletphysics/bullet3/3.25/src/BulletDynamics/ConstraintSolver/btSequentialImpulseConstraintSolver.h) | raw.githubusercontent.com | [34](34-backends.md) |
| [multibody solver](https://github.com/bulletphysics/bullet3/blob/3.25/src/BulletDynamics/Featherstone/btMultiBodyConstraintSolver.cpp) | github.com | [34](34-backends.md) |
| [tagged multibody motor formulation](https://raw.githubusercontent.com/bulletphysics/bullet3/3.25/src/BulletDynamics/Featherstone/btMultiBodyJointMotor.cpp) | raw.githubusercontent.com | [34](34-backends.md) |
| [ordinary constraint interface](https://github.com/bulletphysics/bullet3/blob/3.25/src/BulletDynamics/ConstraintSolver/btTypedConstraint.h) | github.com | [34](34-backends.md) |
| [project's build structure](https://github.com/bulletphysics/bullet3/blob/master/src/CMakeLists.txt) | github.com | [34](34-backends.md) |
| [pressure-field paper by Elandt and colleagues](https://arxiv.org/abs/1904.11433) | arxiv.org | [34](34-backends.md) |
| [Drake's hydroelastic guide](https://drake.mit.edu/doxygen_cxx/group__hydroelastic__user__guide.html) | drake.mit.edu | [34](34-backends.md) |
| [Castro, Permenter and Han](https://arxiv.org/abs/2110.10107) | arxiv.org | [34](34-backends.md) |
| [Pinocchio's project description](https://github.com/stack-of-tasks/pinocchio) | github.com | [34](34-backends.md) |
| [4.x release history](https://github.com/stack-of-tasks/pinocchio/releases) | github.com | [34](34-backends.md) |
| [Project terms](https://github.com/newton-physics/newton) | github.com | [34](34-backends.md) |
| [The MuJoCo provider guide](https://newton-physics.github.io/newton/1.9.0/solvers/mujoco.html) | newton-physics.github.io | [34](34-backends.md) |
| [The sensor guide](https://newton-physics.github.io/newton/1.9.0/concepts/sensors.html) | newton-physics.github.io | [34](34-backends.md) |
| [Tagged licence](https://github.com/jrouwe/JoltPhysics/blob/v5.6.0/LICENSE) | github.com | [34](34-backends.md) |
| [The 5.6.1 source tag](https://github.com/NVIDIA-Omniverse/PhysX/blob/107.3-physx-5.6.1/LICENSE.md) | github.com | [34](34-backends.md) |
| [The build manual](https://nvidia-omniverse.github.io/PhysX/physx/5.6.1/docs/BuildingWithPhysX.html) | nvidia-omniverse.github.io | [34](34-backends.md) |
| [evolving repository](https://github.com/NVIDIA-Omniverse/PhysX) | github.com | [34](34-backends.md) |
| [3.25 licence](https://raw.githubusercontent.com/bulletphysics/bullet3/3.25/LICENSE.txt) | raw.githubusercontent.com | [34](34-backends.md) |
| [BSD three-clause licence with noted exceptions](https://github.com/RobotLocomotion/drake/blob/master/LICENSE.TXT) | github.com | [34](34-backends.md) |
| [support matrix](https://drake.mit.edu/installation.html) | drake.mit.edu | [34](34-backends.md) |
| [1.9.0 installation](https://newton-physics.github.io/newton/1.9.0/guide/installation.html) | newton-physics.github.io | [34](34-backends.md) |

## 35 · Which physics solver should run inside a game?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [PhysicalBone3D](https://docs.godotengine.org/en/4.6/classes/class_physicalbone3d.html) | docs.godotengine.org | [35](35-runtime-choice.md) |
| [PhysicalBoneSimulator3D](https://docs.godotengine.org/en/4.6/classes/class_physicalbonesimulator3d.html) | docs.godotengine.org | [35](35-runtime-choice.md) |
| [HingeJoint3D reference](https://docs.godotengine.org/en/4.6/classes/class_hingejoint3d.html) | docs.godotengine.org | [35](35-runtime-choice.md) |
| [body-state reference](https://docs.godotengine.org/en/4.6/classes/class_physicsdirectbodystate3d.html#class-physicsdirectbodystate3d-method-get-contact-impulse) | docs.godotengine.org | [35](35-runtime-choice.md) |
| [body contact storage, lines 810–845](https://raw.githubusercontent.com/godotengine/godot/4.6-stable/modules/jolt_physics/objects/jolt_body_3d.cpp) | raw.githubusercontent.com | [35](35-runtime-choice.md) |
| [upstream Jolt 5.6.0 estimator documentation](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/Collision/EstimateCollisionResponse.h) | raw.githubusercontent.com | [35](35-runtime-choice.md) |
| [Motor settings](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/Constraints/MotorSettings.h) | raw.githubusercontent.com | [35](35-runtime-choice.md) |
| [hinge reference](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/Constraints/HingeConstraint.h) | raw.githubusercontent.com | [35](35-runtime-choice.md) |
| [contact listener contract](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/Collision/ContactListener.h) | raw.githubusercontent.com | [35](35-runtime-choice.md) |
| [world initialization and update contract](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Jolt/Physics/PhysicsSystem.h) | raw.githubusercontent.com | [35](35-runtime-choice.md) |
| [PhysicsServer3DManager](https://docs.godotengine.org/en/4.6/classes/class_physicsserver3dmanager.html) | docs.godotengine.org | [35](35-runtime-choice.md) · [39](39-mujoco-everywhere.md) |
| [5.6 constraint reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-constraint-reference-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [35](35-runtime-choice.md) |
| [control data reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsControlData?application_version=5.6) | dev.epicgames.com | [35](35-runtime-choice.md) |
| [Primitive Component reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PrimitiveComponent?application_version=5.6) | dev.epicgames.com | [35](35-runtime-choice.md) |
| [Physics Constraint Component reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/PhysicsConstraintComponent?application_version=5.6) | dev.epicgames.com | [35](35-runtime-choice.md) |
| [AnimDynamics](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-blueprint-animdynamics-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [35](35-runtime-choice.md) |
| [contact force reference](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html#mj-contactforce) | mujoco.readthedocs.io | [35](35-runtime-choice.md) |
| [CharacterBody3D](https://docs.godotengine.org/en/4.6/classes/class_characterbody3d.html) | docs.godotengine.org | [35](35-runtime-choice.md) |
| [Character Movement Component](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/CharacterMovementComponent?application_version=5.6) | dev.epicgames.com | [35](35-runtime-choice.md) |
| [MultiplayerSynchronizer](https://docs.godotengine.org/en/4.6/classes/class_multiplayersynchronizer.html) | docs.godotengine.org | [35](35-runtime-choice.md) |
| [build documentation](https://raw.githubusercontent.com/jrouwe/JoltPhysics/v5.6.0/Build/README.md) | raw.githubusercontent.com | [35](35-runtime-choice.md) |

## 36 · What evidence would change the solver decision?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Harvard's discrete-time stability discussion](https://hankyang.seas.harvard.edu/OptimalControlEstimation/app-lti-system-theory.html) | hankyang.seas.harvard.edu | [36](36-solver-trials.md) |
| [Chung and Pollard's study of predictable contact behaviour](https://www.cs.cmu.edu/~sejoonc/papers/PredictablePhysics.html) | cs.cmu.edu | [36](36-solver-trials.md) · [38](38-consistency.md) |

## 37 · Can MuJoCo carry the first reference simulation?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [3.13.0 introduced the discrete integrator](https://github.com/google-deepmind/mujoco/releases/tag/3.13.0) | github.com | [37](37-mujoco.md) |
| [4.0 routing change](https://github.com/google-deepmind/mujoco/releases/tag/4.0.0) | github.com | [37](37-mujoco.md) |
| [4.1.0 cable changes](https://github.com/google-deepmind/mujoco/releases/tag/4.1.0) | github.com | [37](37-mujoco.md) |
| [in-place recompilation](https://mujoco.readthedocs.io/en/stable/programming/modeledit.html) | mujoco.readthedocs.io | [37](37-mujoco.md) |
| [upstream repository](https://github.com/google-deepmind/mujoco/) | github.com | [37](37-mujoco.md) |

## 38 · What would it mean for the same action to behave consistently?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [4.2.0 reproducibility guidance](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html#reproducibility) | mujoco.readthedocs.io | [38](38-consistency.md) · [42](42-continuity.md) |

## 39 · Can MuJoCo be the only physics backend across all three workflows?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [native programming guide](https://mujoco.readthedocs.io/en/stable/programming/index.html) | mujoco.readthedocs.io | [39](39-mujoco-everywhere.md) |
| [4.2.0 visualization manual](https://mujoco.readthedocs.io/en/4.2.0/programming/visualization.html) | mujoco.readthedocs.io | [39](39-mujoco-everywhere.md) |
| [MuJoCo 3.3.6 Unity plug-in manual](https://mujoco.readthedocs.io/en/3.3.6/unity.html) | mujoco.readthedocs.io | [39](39-mujoco-everywhere.md) |
| [Blender2Mujoco](https://github.com/boshenzh/blender2mujoco) | github.com | [39](39-mujoco-everywhere.md) |
| [Blender-MJCF](https://github.com/Balint-H/blender-mjcf) | github.com | [39](39-mujoco-everywhere.md) |
| [godot-mujoco project](https://github.com/gstohl/godot-mujoco) | github.com | [39](39-mujoco-everywhere.md) |
| [Unreal Robotics Lab paper](https://arxiv.org/abs/2504.14135) | arxiv.org | [39](39-mujoco-everywhere.md) |
| [project repository](https://github.com/URLab-Sim/UnrealRoboticsLab) | github.com | [39](39-mujoco-everywhere.md) |
| [5.4 proof of concept](https://github.com/oneclicklabs/MuJoCo-Unreal-Engine-Plugin) | github.com | [39](39-mujoco-everywhere.md) |
| [4.2.0 model compilation reference](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html#mj-recompile) | mujoco.readthedocs.io | [39](39-mujoco-everywhere.md) |
| [upstream binary installation guide](https://github.com/google-deepmind/mujoco#prebuilt-binaries) | github.com | [39](39-mujoco-everywhere.md) |
| [release-specific licence](https://github.com/google-deepmind/mujoco/blob/4.2.0/LICENSE) | github.com | [39](39-mujoco-everywhere.md) · [42](42-continuity.md) |
| [Apache 2.0 text](https://www.apache.org/licenses/LICENSE-2.0) | apache.org | [39](39-mujoco-everywhere.md) · [42](42-continuity.md) |
| [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie) | github.com | [39](39-mujoco-everywhere.md) · [42](42-continuity.md) |

## 40 · Should the first release deliver baked animation only?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Godot blending](https://docs.godotengine.org/en/4.6/tutorials/animation/animation_tree.html) | docs.godotengine.org | [40](40-baked-scope.md) |
| [Unreal Motion Warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-warping-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [40](40-baked-scope.md) |

## 41 · Springs, plasticity and the arm that has to let go

| Publication or topic | Source site | Cited in |
|---|---|---|
| [4.2.0 reference update](https://raw.githubusercontent.com/google-deepmind/mujoco/4.2.0/src/engine/engine_forward.c) | raw.githubusercontent.com | [41](41-springs.md) |
| [documented cable law](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html#cables) | mujoco.readthedocs.io | [41](41-springs.md) |
| [work–energy](https://openstax.org/books/university-physics-volume-1/pages/7-3-work-energy-theorem) | openstax.org | [41](41-springs.md) |
| [extension facilities](https://mujoco.readthedocs.io/en/stable/programming/extension.html) | mujoco.readthedocs.io | [41](41-springs.md) |

## 42 · If MuJoCo changes, becomes commercial or disappears

| Publication or topic | Source site | Cited in |
|---|---|---|
| [model editing guide](https://mujoco.readthedocs.io/en/latest/programming/modeledit.html) | mujoco.readthedocs.io | [42](42-continuity.md) |
| [4.2.0 loader](https://raw.githubusercontent.com/google-deepmind/mujoco/4.2.0/src/engine/engine_io.c) | raw.githubusercontent.com | [42](42-continuity.md) |
| [4.2.0 saving reference](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html#mj-savemodel) | mujoco.readthedocs.io | [42](42-continuity.md) |
| [keyframe fields](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html#keyframe-key) | mujoco.readthedocs.io | [42](42-continuity.md) |
| [restoration operation](https://github.com/google-deepmind/mujoco/blob/4.2.0/src/engine/engine_io.c#L1634-L1652) | github.com | [42](42-continuity.md) |
| [integration state definition](https://github.com/google-deepmind/mujoco/blob/4.2.0/include/mujoco/mjtype.h#L487-L509) | github.com | [42](42-continuity.md) |
| [build guide](https://mujoco.readthedocs.io/en/stable/programming/) | mujoco.readthedocs.io | [42](42-continuity.md) |

## 43 · What would we gain by building our own animation solver?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [simple harmonic motion](https://openstax.org/books/university-physics-volume-1/pages/15-1-simple-harmonic-motion) | openstax.org | [43](43-own-solver.md) |
| [static equilibrium](https://openstax.org/books/university-physics-volume-1/pages/12-1-conditions-for-static-equilibrium) | openstax.org | [43](43-own-solver.md) |
| [Liu et al.'s local and global spring method](https://tiantianliu.cn/papers/liu13fast/liu13fast.html) | tiantianliu.cn | [43](43-own-solver.md) |
| [hair simulation on *Tangled*](https://media.disneyanimation.com/uploads/production/publication_asset/56/asset/rapzHairSim.pdf) | media.disneyanimation.com | [43](43-own-solver.md) |
| [directing hair motion](https://media.disneyanimation.com/uploads/production/publication_asset/8/asset/artDirectHair11.pdf) | media.disneyanimation.com | [43](43-own-solver.md) |
| [Jaroslav Sinecky on rope simulation](https://www.gdcvault.com/play/1027351) | gdcvault.com | [43](43-own-solver.md) |
| [Recursive Newton–Euler and articulated-body algorithms](https://gepettoweb.laas.fr/doc/stack-of-tasks/pinocchio/master/doxygen-html/md_doc_a-features_g-dynamic.html) | gepettoweb.laas.fr | [43](43-own-solver.md) |

## 44 · Can every object be reduced to bodies, bones, joints, springs, constraints and forces?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Grinspun et al., Discrete Shells](https://www.multires.caltech.edu/pubs/ds.pdf) | multires.caltech.edu | [44](44-representation.md) |
| [OpenStax on conservation of linear momentum](https://openstax.org/books/university-physics-volume-1/pages/9-3-conservation-of-linear-momentum) | openstax.org | [44](44-representation.md) |
| [Bergou et al., Discrete Elastic Rods](https://www.cs.columbia.edu/cg/rods/) | cs.columbia.edu | [44](44-representation.md) |
| [OpenStax on wave speed](https://openstax.org/books/university-physics-volume-1/pages/16-3-wave-speed-on-a-stretched-string) | openstax.org | [44](44-representation.md) |
| [standing waves](https://openstax.org/books/university-physics-volume-1/pages/16-6-standing-waves-and-resonance) | openstax.org | [44](44-representation.md) |
| [MIT on the wave equation](https://ocw.mit.edu/courses/8-03sc-physics-iii-vibrations-and-waves-fall-2016/e4278fad9bdd90bc05f163fd7f670f65_MIT8_03SCF16_Lec9.pdf) | ocw.mit.edu | [44](44-representation.md) |

## 45 · One container, many physical models

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Ibrahim's chapter on equivalent mechanical models](https://www.cambridge.org/core/books/abs/liquid-sloshing-dynamics/equivalent-mechanical-models/43390C979F95717DB7B275768C20D467) | cambridge.org | [45](45-changing-objects.md) |
| [flow rate and continuity](https://openstax.org/books/university-physics-volume-1/pages/14-5-fluid-dynamics) | openstax.org | [45](45-changing-objects.md) |
| [momentum-flux and pressure balance](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/thrust-force/) | www1.grc.nasa.gov | [45](45-changing-objects.md) |
| [Macklin and Müller's Position Based Fluids](https://mmacklin.com/pbf_sig_preprint.pdf) | mmacklin.com | [45](45-changing-objects.md) |
| [*Moana: Performing Water*](https://media.disneyanimation.com/uploads/production/publication_asset/163/asset/Moana-_Performing_Water.pdf) | media.disneyanimation.com | [45](45-changing-objects.md) |
| [Cundall and Strack's discrete numerical model](https://experts.umn.edu/en/publications/discrete-numerical-model-for-granular-assemblies/) | experts.umn.edu | [45](45-changing-objects.md) |
| [Klár et al.](https://www.math.ucdavis.edu/~jteran/papers/KGPSJT16.pdf) | math.ucdavis.edu | [45](45-changing-objects.md) |
| [OpenStax, phase change and latent heat](https://openstax.org/books/physics/pages/11-3-phase-change-and-latent-heat) | openstax.org | [45](45-changing-objects.md) |
| [ideal gas law](https://openstax.org/books/university-physics-volume-2/pages/2-1-molecular-model-of-an-ideal-gas) | openstax.org | [45](45-changing-objects.md) |
| [pressure difference over the piston area](https://openstax.org/books/university-physics-volume-1/pages/14-1-fluids-density-and-pressure) | openstax.org | [45](45-changing-objects.md) |
| [Pfaff et al. on adaptive tearing](https://escholarship.org/uc/item/1mc8b47z) | escholarship.org | [45](45-changing-objects.md) |
| [MuJoCo's fluid-force documentation](https://mujoco.readthedocs.io/en/stable/computation/fluid.html) | mujoco.readthedocs.io | [45](45-changing-objects.md) |
| [Fedkiw, Stam and Jensen](https://graphics.stanford.edu/courses/cs448-01-spring/papers/fedkiw.pdf) | graphics.stanford.edu | [45](45-changing-objects.md) |
| [Le and Deng's Smooth Skinning Decomposition with Rigid Bones](https://graphics.cs.uh.edu/ble/papers/2012sa-ssdr/index.html) | graphics.cs.uh.edu | [45](45-changing-objects.md) |
| [UsdGeomMesh](https://openusd.org/release/api/class_usd_geom_mesh.html) | openusd.org | [45](45-changing-objects.md) |
| [Unreal 5.6's Alembic importer](https://dev.epicgames.com/documentation/en-us/unreal-engine/alembic-file-importer-in-unreal-engine?application_version=5.6) | dev.epicgames.com | [45](45-changing-objects.md) |

## 46 · How to solve the whole arm in one physical timestep

| Publication or topic | Source site | Cited in |
|---|---|---|
| [van den Bogert, Blana and Heinrich on implicit musculoskeletal dynamics](https://pmc.ncbi.nlm.nih.gov/articles/PMC3217276/) | pmc.ncbi.nlm.nih.gov | [46](46-coupled-step.md) · [48](48-muscle-planner.md) |
| [Castro, Permenter and Han, equations 15–18](https://arxiv.org/pdf/2110.10107#page=4) | arxiv.org | [46](46-coupled-step.md) · [47](47-arm-step.md) |
| [Le Lidec et al., sections on contact models and relaxations](https://arxiv.org/pdf/2304.06372) | arxiv.org | [46](46-coupled-step.md) · [47](47-arm-step.md) |

## 47 · A loaded hand on a shelf, solved one timestep at a time

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Strang, Linear Differential Equations, §6.4](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/4d876a9159e32543eb0d73b4d4382f4c_MIT18_06S10ZoomNotes.pdf#page=46) | ocw.mit.edu | [47](47-arm-step.md) |
| [NASA's verification guide](https://www.grc.nasa.gov/www/wind/valid/tutorial/tempconv.html) | grc.nasa.gov | [47](47-arm-step.md) |

## 48 · Planning when to activate and relax a muscle

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Dembia et al., OpenSim Moco, especially Figure 5](https://journals.plos.org/ploscompbiol/article?id=10.1371%2Fjournal.pcbi.1008493) | journals.plos.org | [48](48-muscle-planner.md) · [59](59-quadruped-control.md) |
| [De Groote et al. on muscle redundancy](https://rcnl.rice.edu/PDFs/abe2016.pdf) | rcnl.rice.edu | [48](48-muscle-planner.md) · [49](49-planned-reach.md) · [50](50-custom-muscles.md) · [51](51-muscle-placement.md) · [56](56-quadruped-design.md) · [59](59-quadruped-control.md) |
| [The MocoInverse guide](https://opensim-org.github.io/opensim-moco-site/docs/1.1.0/html_user/mocoinverse.html) | opensim-org.github.io | [48](48-muscle-planner.md) |
| [Mehrabi et al., Methods and Figure 2](https://www.frontiersin.org/journals/computational-neuroscience/articles/10.3389/fncom.2016.00143/full) | frontiersin.org | [48](48-muscle-planner.md) |

## 49 · A complete seven-muscle plan for the one-second reach

| Publication or topic | Source site | Cited in |
|---|---|---|
| [fourth-order Runge–Kutta integration](https://web.mit.edu/10.001/Web/Course_Notes/Differential_Equations_Notes/node5.html) | web.mit.edu | [49](49-planned-reach.md) · [52](52-tail-layouts.md) · [55](55-quadruped-movements.md) · [58](58-quadruped-balance.md) |
| [NIST's differentiation references](https://dlmf.nist.gov/3.4) | dlmf.nist.gov | [49](49-planned-reach.md) |
| [NIST, §3.5(ii)](https://dlmf.nist.gov/3.5) | dlmf.nist.gov | [49](49-planned-reach.md) |

## 50 · Custom muscles, creatures and mechanisms

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Geijtenbeek, van de Panne and van der Stappen, §§6.1–6.2](https://www.cs.ubc.ca/~van/papers/2013-TOG-MuscleBasedBipeds/2013-TOG-MuscleBasedBipeds.pdf#page=8) | cs.ubc.ca | [50](50-custom-muscles.md) |
| [Charles et al.](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2018.00061/full) | frontiersin.org | [50](50-custom-muscles.md) |
| [MuJoCo's transmission discussion](https://mujoco.readthedocs.io/en/stable/computation/index.html#transmission) | mujoco.readthedocs.io | [50](50-custom-muscles.md) |
| [the spatial tendon specification](https://mujoco.readthedocs.io/en/stable/XMLreference.html#spatial-pulley) | mujoco.readthedocs.io | [50](50-custom-muscles.md) |
| [Rao et al., tendon-driven continuum robots](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2020.630245/full) | frontiersin.org | [50](50-custom-muscles.md) |
| [Kier and Smith on muscular hydrostats](https://onlinelibrary.wiley.com/doi/10.1111/j.1096-3642.1985.tb01178.x) | onlinelibrary.wiley.com | [50](50-custom-muscles.md) |
| [the octopus-inspired control study](https://arxiv.org/abs/2304.08413) | arxiv.org | [50](50-custom-muscles.md) |

## 51 · How many muscles, where to attach them and how to route them

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Murray, Li and Sastry, chapter 6, tendon routing discussion](https://www.cse.lehigh.edu/~trink/Courses/RoboticsII/reading/murray-li-sastry-94-complete.pdf#page=317) | cse.lehigh.edu | [51](51-muscle-placement.md) |
| [Abdallah, Platt and Wampler, §1](https://academicweb.nd.edu/~cwample1/Preprints/AbdallahPlattWampler_IJRR_32-2_2013.pdf#page=1) | academicweb.nd.edu | [51](51-muscle-placement.md) · [56](56-quadruped-design.md) · [57](57-quadruped-3d.md) |
| [Bouchard et al. on available wrench sets](https://www3.risc.jku.at/publications/download/risc_3469/cable-driven-robot-wrench.pdf#page=3) | www3.risc.jku.at | [51](51-muscle-placement.md) · [56](56-quadruped-design.md) · [57](57-quadruped-3d.md) |
| [Gouttefarde, Daney and Merlet, bounded wrench feasibility](https://www-sop.inria.fr/members/Jean-Pierre.Merlet/Papers/trans_ieee2011.pdf#page=6) | www-sop.inria.fr | [51](51-muscle-placement.md) |
| [Stavness, Sherman and Delp](https://www.cs.usask.ca/faculty/stavness/papers/stavness2012-a-general-approach-to-muscle-wrapping.pdf) | cs.usask.ca | [51](51-muscle-placement.md) · [56](56-quadruped-design.md) |
| [Megaro et al., Designing Cable-Driven Actuation Networks for Kinematic Chains and Trees, §§5.1–5.2](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=5) | cfg.mit.edu | [51](51-muscle-placement.md) · [52](52-tail-layouts.md) · [53](53-placement-controls.md) · [56](56-quadruped-design.md) · [57](57-quadruped-3d.md) |
| [Their limitations](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=9) | cfg.mit.edu | [51](51-muscle-placement.md) |
| [Geijtenbeek et al., Flexible Muscle-Based Locomotion, routing comparison](https://www.cs.ubc.ca/~van/papers/2013-TOG-MuscleBasedBipeds/2013-TOG-MuscleBasedBipeds.pdf#page=9) | cs.ubc.ca | [51](51-muscle-placement.md) |
| [Chen et al., Underactuation Design for Tendon-driven Hands](https://arxiv.org/abs/1905.11293) | arxiv.org | [51](51-muscle-placement.md) |
| [Maloisel et al., Automated Routing of Muscle Fibers for Soft Robots](https://la.disneyresearch.com/wp-content/uploads/Automated-Routing-of-Muscle-Fibers-for-Soft-Robots.pdf#page=12) | la.disneyresearch.com | [51](51-muscle-placement.md) |
| [task-based design and control for tendon-driven chains](https://arxiv.org/abs/2405.14566) | arxiv.org | [51](51-muscle-placement.md) |

## 52 · Designing a tail from its movements

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Gouttefarde and colleagues on tension limits](https://www-sop.inria.fr/hephaistos/PDF/gouttefarde_merlet_icra2007.pdf#page=2) | www-sop.inria.fr | [52](52-tail-layouts.md) · [56](56-quadruped-design.md) |

## 53 · Directing muscle placement as an animator

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Maloisel et al.](https://la.disneyresearch.com/wp-content/uploads/Automated-Routing-of-Muscle-Fibers-for-Soft-Robots.pdf) | la.disneyresearch.com | [53](53-placement-controls.md) |
| [Park et al.](https://www.contrib.andrew.cmu.edu/~hyojaep/publications/5.pdf#page=2) | contrib.andrew.cmu.edu | [53](53-placement-controls.md) |

## 54 · Rig Designer — import a rig or create one

| Publication or topic | Source site | Cited in |
|---|---|---|
| [MuJoCo model semantics](https://mujoco.readthedocs.io/en/stable/XMLreference.html#tendon-spatial) | mujoco.readthedocs.io | [54](54-rig-designer.md) |
| [bone parenting](https://docs.blender.org/manual/en/latest/animation/armatures/bones/editing/parenting.html) | docs.blender.org | [54](54-rig-designer.md) |
| [OpenSim Muscle Editor](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090145) | opensimconfluence.atlassian.net | [54](54-rig-designer.md) |

## 55 · One quadruped, three movements — calculate what each leg must do

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Stark et al.'s three-dimensional dog model](https://www.nature.com/articles/s41598-021-90058-0) | nature.com | [55](55-quadruped-movements.md) · [57](57-quadruped-3d.md) |
| [A separate canine gait study](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2020.00150/full) | frontiersin.org | [55](55-quadruped-movements.md) · [56](56-quadruped-design.md) · [57](57-quadruped-3d.md) |
| [gait dynamics](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2018.00111/full) | frontiersin.org | [55](55-quadruped-movements.md) |
| [whole-body quadruped locomotion](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2020.528473/full) | frontiersin.org | [55](55-quadruped-movements.md) |
| [Quadruped jumping optimisation](https://arxiv.org/pdf/2207.12002#page=5) | arxiv.org | [55](55-quadruped-movements.md) · [59](59-quadruped-control.md) |
| [Real-time quadruped landing control](https://arxiv.org/pdf/2110.02799#page=3) | arxiv.org | [55](55-quadruped-movements.md) · [59](59-quadruped-control.md) |

## 57 · Build the same quadruped in 3D and place its muscles

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Jones et al., Table 1](https://journals.plos.org/plosone/article/file?id=10.1371%2Fjournal.pone.0206037&type=printable#page=7) | journals.plos.org | [57](57-quadruped-3d.md) |
| [gait-dependent spinal muscle recordings](https://pubmed.ncbi.nlm.nih.gov/20400634/) | pubmed.ncbi.nlm.nih.gov | [57](57-quadruped-3d.md) |
| [lumbar motion measurements](https://www.frontiersin.org/journals/veterinary-science/articles/10.3389/fvets.2021.709966/full) | frontiersin.org | [57](57-quadruped-3d.md) |
| [Head and neck kinematics](https://www.frontiersin.org/journals/veterinary-science/articles/10.3389/fvets.2021.709967/full) | frontiersin.org | [57](57-quadruped-3d.md) |
| [Greyhound acceleration mechanics](https://pmc.ncbi.nlm.nih.gov/articles/PMC2726852/) | pmc.ncbi.nlm.nih.gov | [57](57-quadruped-3d.md) |
| [canine gastrocnemius study](https://pmc.ncbi.nlm.nih.gov/articles/PMC6131973/) | pmc.ncbi.nlm.nih.gov | [57](57-quadruped-3d.md) |
| [greyhound hindlimb modelling](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2018.00162/full) | frontiersin.org | [57](57-quadruped-3d.md) |

## 58 · How a 3D quadruped balances, walks, runs and turns

| Publication or topic | Source site | Cited in |
|---|---|---|
| [centroidal momentum formulation](https://www.mit.edu/~pwensing/Papers/WensingOrin16-IJHR.pdf#page=5) | mit.edu | [58](58-quadruped-balance.md) · [59](59-quadruped-control.md) |
| [Caron, Pham and Nakamura](https://arxiv.org/abs/1501.04719) | arxiv.org | [58](58-quadruped-balance.md) |
| [Winkler et al.](https://www.research-collection.ethz.ch/entities/publication/01755822-93de-4370-a834-9d998dea362a) | research-collection.ethz.ch | [58](58-quadruped-balance.md) |
| [quadruped disturbance recovery](https://link.springer.com/article/10.1007/s42235-023-00347-9) | link.springer.com | [58](58-quadruped-balance.md) |

## 59 · Jumping, steering the body in flight and controlling the 3D figure

| Publication or topic | Source site | Cited in |
|---|---|---|
| [internal shape changes and the falling cat](https://peopleweb.prd.web.aws.ucsc.edu/~rmont/papers/Montgomery1993.pdf#page=1) | peopleweb.prd.web.aws.ucsc.edu | [59](59-quadruped-control.md) |
| [Jusufi et al. on appendage inertia](https://pubmed.ncbi.nlm.nih.gov/21098954/) | pubmed.ncbi.nlm.nih.gov | [59](59-quadruped-control.md) |
| [Canine treadmill recordings](https://pubmed.ncbi.nlm.nih.gov/8411184/) | pubmed.ncbi.nlm.nih.gov | [59](59-quadruped-control.md) |
| [Measurements of turning jumps in agility dogs](https://www.sciencedirect.com/science/article/pii/S0034528821002551) | sciencedirect.com | [59](59-quadruped-control.md) |
| [MIT on walking and return maps](https://underactuated.mit.edu/simple_legs.html) | underactuated.mit.edu | [59](59-quadruped-control.md) |

## 60 · Direct the performance between two keys

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Witkin and Kass, Spacetime Constraints](https://publications.ri.cmu.edu/spacetime-constraints) | publications.ri.cmu.edu | [60](60-directing-motion.md) |
| [Witkin and Popović, Motion Warping](https://publications.ri.cmu.edu/motion-warping) | publications.ri.cmu.edu | [60](60-directing-motion.md) |
| [Guay et al., Space-Time Sketching of Character Animation](https://graphics.cs.wisc.edu/Papers/2015/GRGC15/) | graphics.cs.wisc.edu | [60](60-directing-motion.md) |
| [McCann, Pollard and Srinivasa, Physics-Based Motion Retiming](https://publications.ri.cmu.edu/physics-based-motion-retiming) | publications.ri.cmu.edu | [60](60-directing-motion.md) |

## 61 · Directing a confident, hesitant, angry or exhausted reach

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Patel, Fleming and Kilner, *Inferring subjective states through the observation of actions*](https://pubmed.ncbi.nlm.nih.gov/23034708/) | pubmed.ncbi.nlm.nih.gov | [61](61-creative-planner.md) |
| [Moon et al., *Did you see it hesitate?*](https://research.monash.edu/en/publications/did-you-see-it-hesitate-empirically-grounded-design-of-hesitation/) | research.monash.edu | [61](61-creative-planner.md) |
| [Paterson, Pollick and Sanford, *The Role of Velocity in Affect Discrimination*](https://escholarship.org/uc/item/3191m9bh) | escholarship.org | [61](61-creative-planner.md) |
| [Dupuis et al. on shoulder fatigue during reaching](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0249403) | journals.plos.org | [61](61-creative-planner.md) · [62](62-whole-body-performance.md) |
| [Chi, Costa, Zhao and Badler's EMOTE model](https://graphics.cs.cmu.edu/nsp/course/15-464/Fall05/papers/chi00emote.pdf#page=1) | graphics.cs.cmu.edu | [61](61-creative-planner.md) |
| [Pollick et al. on perceiving affect from arm movement](https://pubmed.ncbi.nlm.nih.gov/11716834/) | pubmed.ncbi.nlm.nih.gov | [61](61-creative-planner.md) |

## 62 · Directing the whole body · Who leads, follows or resists?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Ma and Feldman](https://pubmed.ncbi.nlm.nih.gov/7623104/) | pubmed.ncbi.nlm.nih.gov | [62](62-whole-body-performance.md) |
| [Rossi, Mitnitski and Feldman](https://pubmed.ncbi.nlm.nih.gov/11790827/) | pubmed.ncbi.nlm.nih.gov | [62](62-whole-body-performance.md) |
| [Tyler and Karst](https://pubmed.ncbi.nlm.nih.gov/15336281/) | pubmed.ncbi.nlm.nih.gov | [62](62-whole-body-performance.md) |
| [Johansson et al.](https://pubmed.ncbi.nlm.nih.gov/11517279/) | pubmed.ncbi.nlm.nih.gov | [62](62-whole-body-performance.md) |
| [Poyo Solanas, Vaessen and de Gelder](https://www.nature.com/articles/s41598-020-63125-1) | nature.com | [62](62-whole-body-performance.md) |
| [Barliya et al.](https://pubmed.ncbi.nlm.nih.gov/23250443/) | pubmed.ncbi.nlm.nih.gov | [62](62-whole-body-performance.md) |
| [EMOKINE](https://link.springer.com/article/10.3758/s13428-024-02433-0) | link.springer.com | [62](62-whole-body-performance.md) · [63](63-movement-profiles.md) |
| [Neff and Fiume's succession, amplitude and extent edits](https://www.dgp.toronto.edu/~neff/papers/AestheticEdits.pdf#page=1) | dgp.toronto.edu | [62](62-whole-body-performance.md) |
| [Coleman et al.'s Staggered Poses](https://graphics.cs.wisc.edu/Papers/2008/CBSG08/splayedSca08Final.pdf#page=1) | graphics.cs.wisc.edu | [62](62-whole-body-performance.md) |
| [Modern Robotics on velocity kinematics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/velocity-kinematics-and-statics/) | modernrobotics.northwestern.edu | [62](62-whole-body-performance.md) |
| [Herzog et al. on hierarchical inverse dynamics](https://www.cs.cmu.edu/~cga/z/Herzog_AURO_2016.pdf#page=3) | cs.cmu.edu | [62](62-whole-body-performance.md) |
| [Osu and Gomi](https://pubmed.ncbi.nlm.nih.gov/10200182/) | pubmed.ncbi.nlm.nih.gov | [62](62-whole-body-performance.md) |

## 63 · Extracting a movement profile and directing a different action

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Gleicher's motion retargeting work](https://graphics.cs.wisc.edu/Papers/1998/Gle98/) | graphics.cs.wisc.edu | [63](63-movement-profiles.md) |
| [Abdul-Massih, Yoo and Benes](https://diglib.eg.org/items/bcc3e041-4518-4e3a-bfa8-d8b663d7036b) | diglib.eg.org | [63](63-movement-profiles.md) |
| [Chakraborty and Panaretos on functional registration and identifiability](https://arxiv.org/abs/1702.03556) | arxiv.org | [63](63-movement-profiles.md) |
| [Lynch and Park on exponential coordinates of rotation](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-2-3-exponential-coordinates-of-rotation-part-2-of-2/) | modernrobotics.northwestern.edu | [63](63-movement-profiles.md) |
| [Kovar, Schreiner and Gleicher on footskate cleanup](https://graphics.cs.wisc.edu/Papers/2002/KSG02/) | graphics.cs.wisc.edu | [63](63-movement-profiles.md) |
| [Villegas et al. on contact-aware retargeting](https://arxiv.org/abs/2109.07431) | arxiv.org | [63](63-movement-profiles.md) |
| [Daniel Holden's discussion of foot locking](https://theorangeduck.com/page/inverse-kinematics-foot-locking) | theorangeduck.com | [63](63-movement-profiles.md) |
| [Sakoe and Chiba's dynamic programming approach](https://doi.org/10.1109/TASSP.1978.1163055) | doi.org | [63](63-movement-profiles.md) |
| [Kovar and Gleicher's registration curves](https://graphics.cs.wisc.edu/Papers/2003/KG03/) | graphics.cs.wisc.edu | [63](63-movement-profiles.md) |
| [The skeleton-aware networks of Aberman et al.](https://arxiv.org/abs/2005.05732) | arxiv.org | [63](63-movement-profiles.md) |
| [Yamane, Ariki and Hodgins](https://la.disneyresearch.com/wp-content/uploads/Animating-Non-Humanoid-Characters-with-Human-Motion-Data-Paper.pdf#page=1) | la.disneyresearch.com | [63](63-movement-profiles.md) |
| [Motion2Motion](https://lhchen.top/Motion2Motion/) | lhchen.top | [63](63-movement-profiles.md) |
| [Hsu, Pulli and Popović, Style Translation for Human Motion](https://people.csail.mit.edu/ehsu/work/sig05stf/) | people.csail.mit.edu | [63](63-movement-profiles.md) |
| [Yumer and Mitra, Spectral Style Transfer](https://geometry.cs.ucl.ac.uk/projects/2016/spectral-style-transfer/paper_docs/SpectralStyleTransfer.pdf#page=1) | geometry.cs.ucl.ac.uk | [63](63-movement-profiles.md) |
| [Abdul-Massih, Yoo and Benes, cross-morphology style retargeting](https://www.cs.purdue.edu/homes/bbenes/papers/Abdul17CGF.pdf#page=6) | cs.purdue.edu | [63](63-movement-profiles.md) |
| [Aberman et al., Unpaired Motion Style Transfer](https://arxiv.org/abs/2005.05751) | arxiv.org | [63](63-movement-profiles.md) |
| [Li et al., GANimator](https://peizhuoli.github.io/ganimator/paper/ganimator-camera-ready.pdf#page=8) | peizhuoli.github.io | [63](63-movement-profiles.md) |
| [Jang et al., Motion Puzzle](https://arxiv.org/abs/2202.05274) | arxiv.org | [63](63-movement-profiles.md) |
| [Kim et al., MoST](https://arxiv.org/html/2403.06225v1) | arxiv.org | [63](63-movement-profiles.md) |

## 64 · Worked movement profile · From lifting a package to turning a crank

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Modern Robotics on inverse kinematics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/inverse-kinematics-of-open-chains/) | modernrobotics.northwestern.edu | [64](64-profile-study.md) |

## 65 · Implementation decision · C++ or Rust for ActionFigure?

| Publication or topic | Source site | Cited in |
|---|---|---|
| [C++20](https://dev.epicgames.com/documentation/en-us/unreal-engine/epic-cplusplus-coding-standard-for-unreal-engine) | dev.epicgames.com | [65](65-implementation-architecture.md) |
| [UnrealBuildTool's external module support](https://dev.epicgames.com/documentation/en-us/unreal-engine/integrating-third-party-libraries-into-unreal-engine) | dev.epicgames.com | [65](65-implementation-architecture.md) · [66](66-cpp-project.md) |
| [official GDExtension bindings](https://docs.godotengine.org/en/stable/tutorials/scripting/cpp/about_godot_cpp.html) | docs.godotengine.org | [65](65-implementation-architecture.md) · [66](66-cpp-project.md) |
| [godot-rust](https://godot-rust.github.io/book/) | godot-rust.github.io | [65](65-implementation-architecture.md) |
| [thread safety](https://doc.rust-lang.org/stable/book/ch16-04-extensible-concurrency-sync-and-send.html) | doc.rust-lang.org | [65](65-implementation-architecture.md) |
| [static library output](https://doc.rust-lang.org/reference/linkage.html) | doc.rust-lang.org | [65](65-implementation-architecture.md) |
| [foreign-function boundaries](https://doc.rust-lang.org/nomicon/ffi.html) | doc.rust-lang.org | [65](65-implementation-architecture.md) |
| [CMake static library](https://cmake.org/cmake/help/latest/command/add_library.html) | cmake.org | [65](65-implementation-architecture.md) |
| [Blender's threading guidance](https://docs.blender.org/api/main/info_gotchas_threading.html) | docs.blender.org | [65](65-implementation-architecture.md) · [68](68-memory-ownership.md) |
| [MSVC AddressSanitizer](https://learn.microsoft.com/en-us/cpp/sanitizers/asan?view=msvc-170) | learn.microsoft.com | [65](65-implementation-architecture.md) · [68](68-memory-ownership.md) |

## 66 · C++20 project structure and module boundaries

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Cockburn's Ports and Adapters architecture](https://alistair.cockburn.us/hexagonal-architecture/) | alistair.cockburn.us | [66](66-cpp-project.md) |
| [CMake compile features](https://cmake.org/cmake/help/latest/command/target_compile_features.html) | cmake.org | [66](66-cpp-project.md) |
| [Presets](https://cmake.org/cmake/help/latest/manual/cmake-presets.7.html) | cmake.org | [66](66-cpp-project.md) |
| [CMake build system](https://cmake.org/cmake/help/v4.3/manual/cmake-buildsystem.7.html) | cmake.org | [66](66-cpp-project.md) |
| [Target link dependencies](https://cmake.org/cmake/help/latest/command/target_link_libraries.html) | cmake.org | [66](66-cpp-project.md) |
| [CMake File API](https://cmake.org/cmake/help/latest/manual/cmake-file-api.7.html) | cmake.org | [66](66-cpp-project.md) |

## 67 · Math libraries, numerical contracts and validation

| Publication or topic | Source site | Cited in |
|---|---|---|
| [Eigen 5.0.1](https://libeigen.gitlab.io/) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Eigen](https://libeigen.gitlab.io/eigen/docs-5.0/group__TutorialLinearAlgebra.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [GLM](https://github.com/g-truc/glm) | github.com | [67](67-math-libraries.md) |
| [BLAS](https://netlib.org/blas/) | netlib.org | [67](67-math-libraries.md) |
| [LAPACK](https://www.netlib.org/lapack/) | netlib.org | [67](67-math-libraries.md) |
| [SuiteSparse](https://github.com/DrTimothyAldenDavis/SuiteSparse) | github.com | [67](67-math-libraries.md) |
| [CMake package target](https://libeigen.gitlab.io/eigen/docs-5.0/TopicCMakeGuide.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Eigen's quaternion reference](https://libeigen.gitlab.io/eigen/docs-5.0/classEigen_1_1Quaternion.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Eigen's least-squares documentation](https://libeigen.gitlab.io/eigen/docs-5.0/group__LeastSquares.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Eigen's sparse solver table](https://libeigen.gitlab.io/eigen/docs-5.0/group__TopicSparseSystems.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Eigen matrix storage](https://libeigen.gitlab.io/eigen/docs-5.0/group__TutorialMatrixClass.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Eigen Map](https://libeigen.gitlab.io/eigen/docs-5.0/group__TutorialMapClass.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Eigen pitfalls](https://libeigen.gitlab.io/eigen/docs-5.0/TopicPitfalls.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Eigen container guidance](https://libeigen.gitlab.io/eigen/docs-5.0/group__TopicStlContainers.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |
| [Preprocessor directives](https://libeigen.gitlab.io/eigen/docs-5.0/TopicPreprocessorDirectives.html) | libeigen.gitlab.io | [67](67-math-libraries.md) |

## 68 · Memory ownership, stepping and host lifetimes in C++20

| Publication or topic | Source site | Cited in |
|---|---|---|
| [C++ Core Guidelines on resource management](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rr-owner) | isocpp.github.io | [68](68-memory-ownership.md) |
| [the definition of span](https://eel.is/c++draft/span.overview) | eel.is | [68](68-memory-ownership.md) |
| [vector capacity and reallocation](https://eel.is/c++draft/vector.capacity) | eel.is | [68](68-memory-ownership.md) |
| [atomic shared ownership](https://eel.is/c++draft/util.smartptr.atomic) | eel.is | [68](68-memory-ownership.md) |
| [monotonic buffer resource](https://eel.is/c++draft/mem.res.monotonic.buffer) | eel.is | [68](68-memory-ownership.md) |
| [upstream resource behaviour](https://eel.is/c++draft/mem.res.global) | eel.is | [68](68-memory-ownership.md) |
| [C++ memory ordering](https://eel.is/c++draft/atomics.order) | eel.is | [68](68-memory-ownership.md) |
| [Microsoft on CRT objects across DLL boundaries](https://learn.microsoft.com/en-us/cpp/c-runtime-library/potential-errors-passing-crt-objects-across-dll-boundaries?view=msvc-170) | learn.microsoft.com | [68](68-memory-ownership.md) |
| [Joining-thread lifetime](https://en.cppreference.com/cpp/thread/jthread/~jthread) | en.cppreference.com | [68](68-memory-ownership.md) |
| [Stop tokens](https://en.cppreference.com/cpp/thread/stop_token) | en.cppreference.com | [68](68-memory-ownership.md) |
| [Clang ThreadSanitizer](https://clang.llvm.org/docs/ThreadSanitizer.html) | clang.llvm.org | [68](68-memory-ownership.md) |
