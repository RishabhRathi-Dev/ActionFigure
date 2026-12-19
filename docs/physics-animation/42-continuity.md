# 42 · If MuJoCo changes, becomes commercial or disappears

[Master design](README.md) · [Architecture](26-architecture.md) · [Build or adopt](33-solver-decision.md) · [Physical consistency](38-consistency.md) · [Baked release](40-baked-scope.md) · [Spring behaviour](41-springs.md)

**Recommendation. Adopt one qualified MuJoCo release as a replaceable dependency. Retain the rights, files, physical definitions and test evidence required to operate without the upstream project.** A paid future release, an abandoned repository, a breaking update and an unavailable operating system would affect different parts of the product. Treating them as a single dependency risk obscures the practical choices.

This is a proposed continuity plan. ActionFigure has no tested build, offline archive, replacement adapter or completed dependency licence review. There is no assumption that MuJoCo is about to disappear.

## 42.1 What a change of terms would mean

The proposed reference is the source distributed as [MuJoCo 4.2.0](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0), whose [release-specific licence](https://github.com/google-deepmind/mujoco/blob/4.2.0/LICENSE) is Apache 2.0. For the material covered by that licence, §2 grants perpetual, irrevocable copyright permissions subject to its terms, including making copies, modifying the work and distributing it. A later commercial offering would not, by itself, withdraw that existing grant. The team could continue using the qualifying copy and maintain a fork under its terms.

The [Apache 2.0 text](https://www.apache.org/licenses/LICENSE-2.0) also matters beyond copyright. Section 3 scopes the patent grant and specifies a patent-litigation termination condition. Section 4 sets redistribution conditions, including providing the licence, marking changed files, retaining relevant source notices and passing on applicable attribution notices. Section 6 limits trademark permissions. Section 7 disclaims warranties. There is no promise of a future release, free hosting, platform support or maintenance.

That conclusion concerns the covered source. Review the precise binaries, libraries, extensions, assets and distribution channels used. For instance, [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie) documents model-specific licensing. Blender's [Extensions directory terms](https://extensions.blender.org/terms-of-service/) impose their own conditions on submissions. An internal archive, a distributed desktop worker and a packaged game can have different contents and obligations. Keep a per-release record and obtain a distribution review before shipping. This engineering analysis does not certify any bundle's licence compliance.

## 42.2 What survives each event?

| Event | Immediate effect if we have prepared | Recommended response |
|---|---|---|
| A future major version becomes paid or changes terms | Existing permitted copies and exported clips remain available | Retain the qualified version. Compare the value and terms of any upgrade independently |
| Repository, package server or build dependency disappears | Installed local applications may continue. New installations and rebuilds are exposed | Recover the validated distribution and dependency archive. Demonstrate a clean offline build |
| Development stops | Pinned behaviour remains available on the original qualified environment | Budget maintenance, monitor incompatibilities, qualify a successor before old platforms become untenable |
| An update changes cable damping, contact or replay | Old and newly generated takes may differ despite identical animator keys | Keep projects pinned to their original law and solver revision. Run the upgrade as a separate candidate |
| A required host or processor can no longer run the old binary | A new game build or Blender plug-in may be blocked on that target | For authoring, test an isolated compatible worker with a supported adapter. For live games, qualify the runtime on the actual target |
| A serious defect cannot be maintained safely | Regeneration or live use on the affected platform may have to stop | Preserve approved clips and project data. Patch, upgrade or replace the affected component before resuming unsupported processing |
| A material requirement exceeds the native model | Replacing the whole engine may leave the same missing material law | Start with the [material extension trial](41-springs.md). Change dynamics only if the necessary coupling cannot be achieved |

The durable result of the baked-first strategy is that an accepted Blender Action or a correctly imported Godot or Unreal clip can keep playing on a compatible host without the authoring engine. Future importer changes and incompatible rigs remain possible. Keep the source animation and a record of its verified appearance.

## 42.3 Preserve four different abilities

| What the studio wants years later | Minimum useful record | What this record cannot establish by itself |
|---|---|---|
| Play the approved shot | Baked skeletal motion, compatible rig identity, binding and root policy, any required staged prop motion | How the original load or injury caused the motion |
| Edit what the animator asked for | Versioned ActionFigure project, source assets, physical model, targets, curves and permissions | Which of several feasible solutions was originally selected |
| Continue an old simulation at a chosen instant | Original model and software environment, complete compatible checkpoint, controller and external inputs | Portability of internal numerical state to another engine |
| Regenerate or migrate a physical action | Interpretable material, actuator and contact definitions, initial and historical state, prescribed inputs and independent reference results | Identical floating-point trajectories or identical decisions near a threshold on a different solver |

### The project must be understandable without MuJoCo

Preserve a documented, versioned ActionFigure description of the following, with explicit units and coordinate frames. This is the authoritative editable asset. The MuJoCo model is one derived representation.

- **Rig and physical bodies.** Stable identifiers, hierarchy, rest transforms, mapping to deform bones, shapes, centres of mass, inertia frames, joint geometry and limits. Retain the collision proxies actually used as well as the original visual assets.
- **Mechanical meaning.** Force versus extension and speed, reference length, material revision, yield measure, hardening and unloading, activation dynamics, routing, capacity, fatigue, damage, failure and recovery. Preserve the difference between a signed joint spring and a tension-only path.
- **Direction and decisions.** Curves in physical time, tangents and interpolation, priorities, hard constraints, assistance permissions, support and grip choices, whether a break was authored or predicted, and the scope of any artistic correction.
- **World and history.** Physical scene, props, supports, initial velocities, material state, controller memory, recorded disturbances, seeds for deliberate variation, event ordering, units and timestamps. Preserve the command and measurement histories of the approved take.
- **Evaluation and delivery.** Model, controller and backend revisions, numerical parameters, accepted residuals and explanation of any unmet goal. Record export settings, mapping and post-import checks. Preserve a separate immutable approved take when the editable project changes.

Where a feature has no backend-independent description yet, preserve the original engine-specific setting and clearly mark the dependency. A single numeric softness, friction or muscle-strength slider cannot document the contact law or the way a drive saturates. [Chapters 26](26-architecture.md) and [38](38-consistency.md) describe the required exchanges and tests.

### What to keep from MuJoCo itself

**Source model.** Retain the original human-readable MJCF and its resources, generated physical model and compilation settings. The [model editing guide](https://mujoco.readthedocs.io/en/latest/programming/modeledit.html) describes MJZ as an archive for a model and associated assets. Verify a candidate package with the original asset paths unavailable. It cannot substitute for the application, controller or external plug-ins.

**Compiled model.** MJB can accelerate loading in the original build. The model editing guide describes version-specific binaries with no general reverse conversion to the original editable source. The [4.2.0 loader](https://raw.githubusercontent.com/google-deepmind/mujoco/4.2.0/src/engine/engine_io.c) checks the executable version. The [4.2.0 saving reference](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html#mj-savemodel) adds a qualification to general descriptions of standalone binaries. Textures stored by reference can remain external unless explicitly embedded. Keep MJB as a convenience and test asset completeness separately.

**State.** A MuJoCo 4.2.0 native keyframe can include plastic reference data, unlike ordinary baked bone tracks. The [keyframe fields](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html#keyframe-key) and [restoration operation](https://github.com/google-deepmind/mujoco/blob/4.2.0/src/engine/engine_io.c#L1634-L1652) cover only part of what is needed for exact continuation. The [integration state definition](https://github.com/google-deepmind/mujoco/blob/4.2.0/include/mujoco/mjtype.h#L487-L509) includes other quantities such as history buffers, plug-in state and warm starts. Keep the required application-level state too. Follow [MuJoCo's state documentation](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) and its [reproducibility limits](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html#reproducibility). An opaque checkpoint should only be loaded into a compatible model and runtime.

**Worked loss of information.** A 10 mm extension can imply 200 N, 50 N or zero in the [strap experiment](41-springs.md). The clip alone cannot tell us which. Supplying the current 50 N force still leaves the future yield law unspecified. Preserve the permanent extension of 7.5 mm, original length, elastic stiffness, hardening coefficient, yield onset, rupture criterion, intact state and any active or damping history. Now another backend can be tested on a meaningful continuation. If the original record lacks those quantities, retain the bake, flag the missing evidence and restart from an earlier known state where possible.

## 42.4 How to know whether we can actually keep using the pinned release

A release tag alone cannot rebuild a product. MuJoCo's [build guide](https://mujoco.readthedocs.io/en/stable/programming/) describes dependencies fetched during configuration and an offline cache. The [4.2.0 changelog](https://mujoco.readthedocs.io/en/4.2.0/changelog.html) records the offline dependency facility. This provides a useful starting point. A cache for MuJoCo alone does not provide the whole ActionFigure build environment.

For each supported release, propose the following operational test.

1. **Record what shipped.** Save the exact upstream source revision, local changes, dependency versions and sources where permitted, licence and attribution records, platform, build tools, compiler options, hardware requirements, native binaries, application and adapter versions. Include physical extensions, importers and exporter dependencies. Record the locations and terms for any tool or SDK that cannot legally be archived or redistributed.
2. **Build without public downloads.** Use a clean machine or equivalent isolated build environment with external downloads disabled and no previous build caches. Recover the dependencies from the controlled archive. Distinguish rebuilding a functional equivalent from proving a byte-identical binary. Record any unavoidable external services and make their loss an explicit risk.
3. **Restore an old project.** Use the unmodified reference binary first. Recover a held grip, a partially yielded strap and a post-rupture state. Continue and compare them with uninterrupted histories. Repeat with the recovered build. Detect missing dependencies, stale controller state, duplicated damage and differences in floating-point configuration.
4. **Test the delivery separately.** On a machine without the physics solver, open the accepted Blender Action and load the target clips into Godot and Unreal on their designated rigs. Check the grip, feet, root, step timing, compression and any separate prop synchronization.
5. **Exercise the failure path.** Deliberately make the reference backend unavailable in the test environment. The project viewer should still expose authored intent, accepted take, bake and diagnostic history. It should clearly identify what cannot be recalculated. An unavailable simulation must never silently regenerate an approved shot with a different law.

Repeat this exercise when changing the solver, platform, toolchain, importer or storage format. A maintenance owner needs the ability to build and investigate the supported version, plus an agreed point for ending support. A licence permits independent maintenance. It cannot supply the maintainers.

## 42.5 What a replacement solver would have to prove

The [hexagonal architecture](26-architecture.md) allows a different implementation behind the dynamics boundary. Replacing that component changes numerical behaviour and may change available observations. Keep the following checks independent of any one backend.

| Candidate trial | Independent target | What a failure suggests |
|---|---|---|
| Unloaded hinge followed by a known steady torque | Equilibrium and damped response in [chapter 38](38-consistency.md) | Wrong units, implicit gain normalization or different drive semantics |
| Loaded hand at B | Shoulder moment 13.32525 N m. Positive capacity 270 N against 10 N opposition at 0.05 m leverage gives only 13 N m | Hidden pose support, missing mass, incorrect leverage or unlimited effort |
| Pull hardening strap to 30 mm, return to 10 mm | Permanent extension 7.5 mm, return force 50 N | Lost history or an ideal plastic substitution |
| Resume at 10 mm and reload to 35 mm, then unload to 20 mm | At 35 mm, $S=300+10{,}000(0.035-0.015)=500$ N. New set $p=0.035-500/20{,}000=0.010$ m. At 20 mm expect 200 N | A migration that matched the first pose or first force but changed the future law |
| Slow and sudden 400 N load | A first-loading static solution at 25 mm and a sudden-load crossing at 45 mm for the stated hardening test | Wrong loading schedule, missing inertia, unintended damping or lost event |
| Hand hits hinged door | Ideal inelastic limit 1.64835 N s in the [specified impact fixture](38-consistency.md). For a compliant model use its declared impulse window and rebound targets | Door treated as fixed, different contact law or double response |
| Human and quadruped under changing support | Required contacts, acceptable alternatives, timing, slip, load redistribution, recovery and failure decisions | A hidden assumption about leg count or a missing support reaction |

These are independent predictions for the declared idealizations. Set numerical tolerances before testing. Compare physical inputs first, then prescribed drives, then feedback-controlled behaviour, then an evaluated export. Freeze any fitted parameters before additional loads and perturbations. The [full comparison protocol](38-consistency.md) covers close calls. A candidate missing a required contact or force observation remains unqualified for that use.

**What to do with existing shots.** Retain the old project and approved output. Make any recalculation with a different solver a new take. Translate the physical state only where its meaning is clear. A new backend's contact cache, solver multipliers and warm starts may have no equivalent. Reconstruct from a common start or a validated lead-in. Compare outcomes and explain differences to the animator. For historical deliveries where the exact performance matters, preserve the approved animation.

## 42.6 When is a fork or a second engine justified?

| Decision | Justification | Long-term cost |
|---|---|---|
| Keep a tested upstream release | It still meets supported platform and physical requirements | Monitor issues and repeat the recovery exercise |
| Maintain a small patch set | A precise defect or platform issue is reproducible and a small fix passes the reference suite | Own that patch, integration tests and future upgrades |
| Adopt a maintained compatible fork | Its support and observed physical behaviour are better than maintaining our own changes | Requalify builds, licences, replay and physical outcomes |
| Qualify another backend | Critical deployment, maintenance or physical requirements cannot be met economically by the existing one | Rebuild contact and drive mappings, qualify response and document unsupported features |
| Develop part of the solver | A reproducible gap remains in a coupled mechanical operation, and independent evidence supports a replacement | Own numerical correctness, stability, documentation and performance for that operation |

For a rigid-body game requirement, [chapter 34](34-backends.md) identifies Jolt and PhysX as candidates to investigate. Neither inherits the actuator, contact or material behaviour of the current design automatically. A replacement strategy is stronger when it includes one small independent test of the difficult mechanics. It does not require shipping two entire engines. If a second candidate is tried, start with the history-dependent strap and the loaded arm before a full character demonstration.

[Chapter 43](43-own-solver.md) considers an independent physical solver when the aim is to remove the upstream engine from the shipping product altogether.

**For a first release using MuJoCo.** Fund the physical definition, portable project, independent fixtures, preserved approved takes and offline recovery test alongside the first MuJoCo integration. Defer a permanent fork and a second production engine until an identified requirement justifies them. For an animator, the practical promise is that a past performance remains viewable, the reasons behind it remain inspectable, and a change of physics engine cannot silently rewrite it.
