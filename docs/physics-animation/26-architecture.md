# 26 · Three workflows built on one physics core

[Master design](README.md) · [Numerical solver](27-solver.md) · [Blender](28-blender-host.md) · [Godot and Unreal](29-game-hosts.md) · [Standalone and formats](30-standalone.md) · [Validation](31-validation.md) · [Build or adopt](33-solver-decision.md)

## Product boundary

[Chapter 65](65-implementation-architecture.md) records the C++20 decision. [Chapter 66](66-cpp-project.md) specifies the two application entry points and seven library targets. [Chapter 67](67-math-libraries.md) covers numerical dependencies and [chapter 68](68-memory-ownership.md) covers ownership and safe publication.

The table describes the full product. The [proposed first release](40-baked-scope.md) would qualify authoring and baked delivery first. The proposed first physical experiment uses [our own bounded solver](43-own-solver.md). A [shared MuJoCo implementation](39-mujoco-everywhere.md) remains a previously evaluated alternative. Exposing a boundary does not require shipping multiple backends.

| Workflow | Primary user and responsibility | Required result | Optional or independent feature |
|---|---|---|---|
| [Engine integration](29-game-hosts.md) | A game designer or player changes the world while the game runs in Godot or Unreal | Real-time physical reaction, updated body pose, contact, condition and gameplay events | A baked animation can supply a reference. The live solver must also respond to unforeseen changes |
| [Blender plug-in](28-blender-host.md) | An animator directs and revises a shot using Blender's rig, keys and timeline | In-editor animation preview, physical evaluation and an approved, editable baked Action | Live physics preview for suitable shots. Accurate range solving and cached playback remain available |
| [Standalone editor](30-standalone.md) | An animator imports a model or bare skeleton, prepares the movement and exports it for use elsewhere | A [baked skeletal animation file](32-baked-animation.md) for a compatible target rig, usable with ordinary playback | Project saving, batch conversion and additional handoff data for users who choose those functions |

The standalone editor should work without Blender or a game engine installed. The Blender plug-in should work without asking the animator to switch applications. The engine runtime should run in a shipped game without either editor. One common core is a design choice to preserve meaning across these three workflows. They have different acceptance tests and release requirements.

An animator asks for 30 N at a door handle. Halfway through the shot the arm loses strength. The same action might begin in a standalone editor, be revised in Blender, play as a cinematic in Godot, then become interactive in Unreal. **Which part of that journey requires the physics solver?** Someone viewing the approved performance needs only a recording. Someone changing the latch needs a physical world, a valid state and an active controller.

**Recommendation.** Make ActionFigure an application that can prepare, direct, solve, inspect and deliver a take without any particular host installed. Offer those same operations through a standalone editor, an unattended file processor and native host integrations. Use one documented reference model for offline solves and for controlled live scenes. Permit an engine to own dynamic response where gameplay requires it. Label those results by the actual model and solver used.

This chapter makes architectural decisions for review. The design has no demonstrated runtime, importer, plug-in or production benchmark. Linked sources establish the underlying patterns and capabilities. Product boundaries, priorities, failure policies and proposed records are design choices.

## 26.1 What hexagonal architecture means here

In [Alistair Cockburn's original Ports and Adapters pattern](https://alistair.cockburn.us/hexagonal-architecture), a **port** describes a conversation in the application's vocabulary. An **adapter** translates a particular external technology into that conversation. An external actor can initiate an action through a driving port. The application can also request a service through a driven port. The hexagon is a drawing convention. There is no required count of sides, modules or processes.

![The standalone application and three host integrations drive the same core. It can ask adapters for world data, numerical services, storage and file delivery.](figures/architecture.svg)

The proposed separation into **core, application integration and host application** fits this pattern if the core defines what the exchanges mean. A core that needs a Blender scene object to find a mass, a Godot node to locate a contact or an Unreal clock to integrate a spring would still require that host. A clean test is to remove all three and reproduce the arm and door using a documented scene, timeline and world description.

| Responsibility | Core and its application operations | Application integration | Host application |
|---|---|---|---|
| Author a reach | Define the hand feature, target frame, tolerance, effort limits and continuation | Map selection, markers, keys, handles, undo and revisions | Provide viewport, graph tools, timeline, asset browser and user input |
| Describe the figure | Know body inertia, joint freedoms, actuator paths, mapped landmarks and allowed changes | Extract evaluated rest geometry, resolve bones and map axes and units | Own the source character, skin, control rig and materials |
| Execute movement | Interpret goals, choose support, distribute effort, evaluate condition and identify the authoritative physical step | Supply time-stamped world data, call a qualified solver, transfer approved commands and observations | Schedule evaluation, run any host-owned physics and draw the result |
| Explain failure | Distinguish strength loss, contact loss, deadline miss, unreliable measurement and numerical failure | Map evidence to curves, warnings and selected bodies | Present overlays, scrubbing and comparison tools |
| Preserve work | Specify the project, subject identity, editable action, state, result and provenance | Translate to project storage, scene attachments, game assets, clips or caches | Store native content, manage scene lifetime, reimport, version or package it |

In standalone use, ActionFigure supplies the host facilities as well. A file-processing session can omit the viewport altogether. Blender and a game can each be on **both sides** of the boundary. An engine can request a movement update and supply the moving platform against which it is calculated.

## 26.2 Separate three decisions that are easy to confuse

| Independent question | Available choices | Door example |
|---|---|---|
| Who decides the performance? | Physical, assisted or authored, by phase and axis as in [chapter 19](19-controls.md) | The artist asks for 30 N, permits a second hand and forbids an invisible brace |
| Who integrates motion and solves contact? | ActionFigure reference world, host physics or prescribed recorded surroundings with a chosen dynamic solver | An unlocked door needs a responding body in the same coupled calculation as the press, or a justified boundary approximation |
| What is delivered? | Recorded clip, editable project, physical companion, restart checkpoint, live runtime or a combination | A film takes the clip. A game changing the latch needs the model and live state |

One can produce **a physical motion delivered as a bake** or **an interactive performance with a deliberately prescribed root**. An authored joint can supply reaction forces to a dynamic child. A blend between two attractive poses can violate a planted foot constraint. The inspector should identify the exact freedoms under each authority and the time at which ownership changes. Calling a take “hybrid” leaves all three decisions unresolved.

## 26.3 What belongs inside the core

[Chapter 45](45-changing-objects.md) distinguishes the rig, the evolving physical scene and the output geometry when an object's contents or connections change.

The model should be inspectable without stepping time. The mutable simulation of one take should be separable from its source model so that alternate takes can start from the same condition.

| Part | Responsibilities | Output and limit |
|---|---|---|
| Physical model | Rigid bodies, frames, collision proxies, anchors, allowed joint motion, mass properties, muscles, tendons, passive structures, damage laws and body-to-render mapping | A validated mechanical model. Ambiguous mass, unsupported affine transforms and unknown lever arms remain explicit |
| Motion description | Resolve the four graph roles, authored time and phase, required axes, tolerances, priorities, contact permissions and end conditions | Time-dependent requests. A required task can be infeasible |
| Planning | Choose a contact sequence, support or step, reference, time allocation and fallback within granted freedoms | A candidate trajectory with assumptions and a validity interval |
| Feedback and allocation | Measure error, evaluate constraints and capacities, map task demand to permissible effort | Commands and predicted reactions. Only the response owner establishes realized reactions |
| Dynamics and material state | Define the discrete mechanical problem, force laws, integration policy, failure transitions and acceptance checks | A committed state or an explicit failure. An external numerical library may perform parts of this calculation |
| Measurement and explanation | Transform observations to consistent frames, audit impulse and work, report confidence and classify discrepancies | Results with origin, time interval and uncertainty. Unobserved values remain unavailable |
| Application operations | Sequence import validation, take revisions, stepping, seeking, comparison, export selection and cancellation | A consistent transaction over the model and take, independent of a particular window or file format |

The **mathematics belongs to the core's specification** even when a library solves the equations. Replacing a sparse linear algebra routine can preserve that specification. Replacing rigid impact with an engine's compliant contact model changes it. Keep a named numerical profile with each take and rerun the relevant tests after such a change. [MuJoCo's constraint model](https://mujoco.readthedocs.io/en/3.3.6/computation/) and [Drake's compliant contact models](https://drake.mit.edu/doxygen_cxx/group__compliant__contact.html) illustrate why a shared term such as “contact” cannot guarantee numerical interchangeability.

## 26.4 What each port promises

The tables describe the exchanges independently of their representation. C++20 is selected for the core. Binary layout, serialized schema and transport still need a separate versioned contract.

### Actions initiated from outside

| Conversation | Minimum request | Return and failure meaning |
|---|---|---|
| Prepare a subject | Source identity and revision, geometry, bind frames, declared units, candidate physical properties, influences and unresolved assumptions | Mapping report, valid operations, excluded operations and problems tied to identifiable bodies |
| Direct or revise a take | Subject revision, starting state, time base, targets, timed conditions, allowed alternatives, edited interval | New revision, affected planning horizon, stale results and incompatible controls |
| Evaluate a range | Revision, physical interval, world description, execution mode, accuracy or deadline policy | Time-stamped results, events, diagnostics, coverage and termination reason. No silent substitution of another mode |
| Advance an interactive world | Last accepted state identity, elapsed authorized physical time, ordered inputs, observed world revision | New committed time, state identity, motion or commands, consumed inputs and pending work |
| Inspect or seek | Take, query time, before/after event side, desired quantities | Stored observation, interpolation for viewing or replay from a known checkpoint, clearly identified |
| Transfer authority | Current owner, destination capabilities, agreed transition instant, participating bodies, pending impulses and contact policy | Accepted handover, specified discontinuity or refusal with the missing data |
| Publish or compare | Named take and revision, destination profile, tolerance budget and requested preservation level | Output inventory, conversion losses, recipient checks completed and outstanding claims |

A request to show frame 84 twice should give the same displayed result. It cannot age a fatigued arm twice. The only operation that changes physical time on a given branch is an authorized advance. A seek can reconstruct another branch or retrieve a sample. Identify a result by take and revision, branch or starting-state identity, world revision, numerical profile, time and event side. Include input history where a branch can change during play.

For a host-owned step, a dispatched load stays pending until the host confirms the interval actually advanced, the command consumed and the resulting observation. If confirmation is lost, recover the accepted state and reconcile the command identity before sending another load. An inability to establish whether an impulse occurred is an unresolved handover. Repeating the push on the assumption that it failed could double it.

### Services requested by the core

| Service | Required information | What the adapter must disclose |
|---|---|---|
| World observation | Stable collider identities, shape and motion over the requested interval, transforms, velocities, materials, filters, fields and external events | Static, prescribed, recorded or dynamic classification, age, coverage, approximation and available response |
| Geometry queries | Distance, overlap or sweep for a stated shape, motion, margin, time and layer set | Normal convention, surface features, witness points, accuracy, rotational coverage, initial overlap and unavailable queries |
| Numerical calculation | A specified problem, units, tolerances, time allowance, precision and warm starting rules | Actual method, convergence measures, saturation, termination, unsupported features and whether a trial mutated state |
| Host-owned dynamic response | Approved drives or loads with frames and durations, affected bodies and start time | Actual interval advanced, resulting poses and velocities, available reactions or impulse aggregates, delay, exclusions and state restoration capability |
| Project and checkpoint storage | Revision, model and world identity, state version, event position, take branch and requested persistence | Confirmation of complete save, load compatibility and any missing prerequisites |
| Delivery and evidence | Required semantics, time samples, curves, event times, error thresholds, permitted loss | Representable content, conversions, omissions and recipient observations if available |

A static geometry query can establish that a palm is near a door. It cannot determine the door's acceleration or the force a player applied. Where the host exposes only collision events, an adapter must report the absence of reliable contact impulse measurements. Reporting zero would make an unobserved overload look safe.

## 26.5 The information shared across all adapters

**A subject has multiple representations.** A visual skeleton names render bones, a mechanical graph describes bodies and joints, and a task graph describes things such as grips, feet and supports. Map by stable subject, instance, feature and revision identifiers. A renamed bone can retain identity. Reordering a file's nodes cannot prove it. Keep human-readable paths for repair and compare hierarchy, rest transforms, side, scale and landmark positions before reusing a binding. See [physical rig construction](13-rig.md) and [interchange](23-interchange.md).

| Record | Lifetime | Example |
|---|---|---|
| Source and mapping | Version of a subject | A wrist joint, a helper twist bone and the grip marker 0.10 m ahead of it |
| Model | Shared until a physical property or topology is revised | A 0.25 m forearm with a mass distribution, permitted rotations and actuator attachment points |
| Action | Editable take | Grip at A and B, level hand, 60 intervals, allowed shoulder motion and a sustained hold |
| World | Versioned static description plus time-stamped changes | Door axis, obstacle shape, latch state, floor velocity, wind relative to the world |
| Runtime state | One instance on one branch at one physical time | Pose, velocity, active contacts, current stretch, accumulated damage and an agreed support plan |
| Observation | Instant, interval or discrete event | Required elbow torque at quarter phase, measured impulse over a step, exact release time |
| Delivery | One export of a named take and profile | A GLB containing sampled visible motion and a report listing dropped physical controls |

Every vector or wrench crossing the boundary needs units, reference frame, point of application where relevant, sign, participant, time and whether it is a sample or an integral. The canonical frame is right-handed, +X forward, +Y left and +Z up. Use metres, kilograms, seconds and radians internally. Keep the original frame rate as a ratio and the frame origin separately. [Chapter 7](07-game-engines.md) derives the basis and axial-vector changes. [Chapter 30](30-standalone.md) applies the rules to files.

**A graph is a physical instruction only when its role says so.** For the door, the hand-force Target is 30 N, the retained capacity Input falls to 50%, the resulting isolated Limit is 20 N and the actual force Result awaits observation. A physical companion can include a predicted result for comparison. Feeding it back as an additional force would change the shot. Preserve the role, quantity, owner, axis, units, interpolation, clock, discontinuities, dependencies and provenance for each of the [19 graph groups](20-graphs.md).

## 26.6 Where to draw the physical boundary

Call a set of bodies that must exchange unknown reactions during a step a **coupled group**. The group can change as a grip closes or a foot lands. A shared prescribed static floor alone need not join all characters because it has no unknown response. A shared rocking platform can.

| Mode | Who advances the bodies? | What may cross the boundary? | Suitable use |
|---|---|---|---|
| Recorded playback | Clip evaluation supplies the visible pose | Sampled transforms and approved cues. Any physical proxy is explicitly prescribed | A reviewed performance with no need to respond |
| Core-authoritative | One reference dynamics world advances the entire coupled group | Host supplies inputs, prescribed boundaries and cues. Host receives motion and measured events | Standalone solve, Blender bake, isolated live interaction or imported set piece |
| Host-authoritative | Host advances the interacting bodies and realizes contact | ActionFigure receives state, predicts and issues permitted effort or drive targets | Characters reacting to the engine's dynamic world |
| Recorded-world replay | A chosen solver advances selected bodies against a recorded environment | Timed boundary motion and fields with known provenance | Diagnose a take or revise a reach against unchanged scenery |
| Partitioned two-way simulation | Separate solvers advance different bodies with mutual influence | Coordinated boundary velocities, forces or impulses, common time, iteration and error control | Research option requiring evidence beyond the simpler modes |

In recorded-world replay, a door whose angle is prescribed from yesterday's recording cannot open differently when today's arm weakens. If the revised take is expected to change the door, restore it as a dynamic participant. Treat replay as an assumption about the world, independent of which solver integrates the character.

**One final response for each interaction.** Both sides can estimate. Only one accepted calculation changes a given pair's momenta for that interaction. A collision notification may trigger audio and diagnostics. Applying its impulse again is a second physical event. Two solvers each treating the other as immovable can also disagree even when neither duplicates a command. [Chapter 27](27-solver.md) derives the error for two movable bodies and for a delayed spring.

### A physical boundary can move

A player takes the spinning tool from a recorded hand. Until release, the hand trajectory can be prescribed. On release the tool becomes a dynamic body. At the boundary, the following steps preserve the physical meaning of the handoff.

1. Identify the last accepted physical instant, the pre-event state, the transition, and which side will account for the release impulse.
2. Convert the body's centre-of-mass pose and velocity, orientation, angular velocity, inertia, shape, attachment, environmental state and relevant history. A moving grip point is a different feature from the centre.
3. Reconcile any host collision at the same time. Resolve initial penetration explicitly. Preserve or rebuild compatible contact state. List discontinuities and any work caused by correction.
4. Confirm the receiving owner has accepted the correct participants and time. Stop the old transform or force source for the transferred freedoms. Commit the event once and publish the new owner.
5. Compare momentum before and after, external impulses and first-step slip. If the recipient lacks the necessary state, stay with the original owner, branch to a declared approximation or use a recorded continuation.

For the [spinning tool](10-case-study.md) a full turn per second and a perpendicular grip radius of 0.15 m give a speed difference of $2\pi(0.15)=0.9425$ m/s between grip and centre. Copying grip velocity into a 2 kg centre introduces a momentum error of magnitude 1.885 N s even if every pose agrees. This follows from [rigid point velocity](01-mechanics.md). Handover quality is a mechanical question.

## 26.7 Deployment is a separate architectural choice

| Placement | Benefit | Cost or risk | Recommendation |
|---|---|---|---|
| Standalone editor and unattended local evaluation | Independent reference run, controlled clock, direct project inspection and repeatable file conversion | Needs its own viewer, selection, timeline, asset preparation, persistence and import diagnostics | Establish as the reference path. Start with the smallest editor that can direct and explain one action |
| In-process host integration | Timely access to engine simulation phases, no compulsory process exchange per step | Host threading, platform packaging, version and failure isolation constraints | Prefer for live games where measured budgets justify it |
| Local external solver used by an editor | A single installed solver can process snapshots from different authoring tools. A failed job can be isolated | Process start, data conversion, cancellation, stale results and version negotiation | Evaluate first for Blender range solves and preview caches |
| File-only interchange | Recipient can play a take with no solver installation | Editing physical intent requires additional material. Changes cannot feed back automatically | Provide for every qualified delivery route |
| Remote service | Can place expensive independent takes on other machines | Asset transfer, confidentiality, availability, delay and operational cost | Defer. No network service required for the proposed workflows |

The process boundary should surround a **whole job or coherent simulation step**, never individual bones, contact rows or optimizer iterations. In an editor, send unchanged geometry once per revision, then changed controls and affected time ranges. Return preview samples progressively, marked provisional until validation. In a game, consume an immutable snapshot for the current interval and return a coherent result with its timestamp. The host owns when that snapshot may be taken and when the result can be applied.

**Illustrative transfer arithmetic.** For 100 bodies, 3 position, 4 orientation, 3 linear-velocity and 3 angular-velocity scalars per body, each occupying 4 bytes, one full sample is $100(13)(4)=5{,}200$ bytes. At 120 samples/s this is 624,000 bytes/s per character in one direction before identifiers, alignments, contacts and copying. Twenty characters produce 12.48 MB/s in decimal units. A synchronous round trip taking a hypothetical 2 ms at every 240 Hz substep would use 8 ms over four substeps per 60 Hz display interval if serialized. Bandwidth and delay require separate measurements. These figures describe a chosen representation and a hypothetical delay.

## 26.8 Revisions, time, cancellation and recovery

**Creative ownership.** The application retains source keys, artist-protected channels and time spans, the approved take, proposed changes and physical check results separately. A solver response can offer changed controls within the declared scope. It cannot commit a new take, relax a lock or switch modes. Validate any join with the approved continuation. When a result arrives for an older revision, leave the active take unchanged. [Chapter 60](60-directing-motion.md) gives the acceptance example.

A reliable editor needs an answer to “what did this result depend on?” beside every preview. A take should reference its subject, mechanical settings, goals, environment, starting checkpoint, planner information horizon, time policy, numerical profile and adapter versions. The checkpoint's numerical contents may depend on the solver. [MuJoCo documents the influence of warm starts](https://mujoco.readthedocs.io/en/3.3.6/computation/) and the [FMI 3.0.2 specification](https://fmi-standard.org/docs/3.0.2/) distinguishes state restoration and early return in co-simulation. They provide precedents. ActionFigure has no assumed FMI compatibility.

| Change or failure | Proposed behaviour |
|---|---|
| Scrub backward through a rupture | Restore an earlier compatible checkpoint and replay the event history. A viewing seek cannot heal the active branch |
| Change a future strength key | Invalidate from the first decision allowed to anticipate that change. A full-shot optimization can require the entire take |
| Rebind a skeleton, change mass or replace a collider | Preserve the previous approved take. Revalidate mapping, initialization, dependent poses and physical results before accepting a new one |
| Cancel a job, close a scene or undo while solving | Abandon the pending revision, release its temporary resources and reject late results. Commit edits as one host-visible undoable change |
| Lose the external worker | Keep source content and last complete take. Recover from compatible persisted state or recompute. Never label a partial range complete |
| Lose access to an essential field or reaction | Declare the missing measurement or refuse the affected operation. Keep supported playback or visual comparison available |
| A game receives a late plan | Check the plan's starting state, expected contacts and validity interval. Retain a still-feasible control or invoke the authorized recovery policy |

Multiple instances can share immutable model data. Current fatigue, clocks, event consumption and damage belong to an individual instance. A copied character with a fresh starting condition should not inherit another character's fracture merely because the visual skeleton is shared.

## 26.9 What should be built together, what can vary?

[Chapter 41](41-springs.md) uses the hardening spring to test this boundary. [Chapter 42](42-continuity.md) describes which data and independent tests must survive a change of solver.

| Design choice | Reason to choose it | Evidence that would change the choice |
|---|---|---|
| One core for all three workflows | Makes a zero-host reference possible and preserves the same task, unit and condition semantics | A port that constantly requires host objects or cannot express essential physical feedback needs redesign |
| One reference numerical profile before multiple alternatives | Makes errors attributable to a specific model and adapter | A measured accuracy, platform or cost failure on a target workload |
| Keep an editable ActionFigure project plus destination-specific exports | Separates revision and history from clip delivery | A tested interchange route preserving every required edit and continuation state on the intended receivers |
| Adopt existing numerical components where their assumptions fit | Limits the number of mechanical methods needing independent verification | Inability to observe needed loads, enforce chosen limits or restore state with acceptable quality |
| One dynamics owner per coupled group by default | Avoids uncertain delayed two-way contact and duplicated work | A partitioned method passing impulse, energy, stability, delay and rollback tests |
| Use the same diagnostic action in standalone, the Blender plug-in and both live engines | Exposes missing host dependencies early and gives animators a reviewable reference | Additional engine-specific constraints may change scheduling without changing the shared equations |

**What remains open.** [Chapter 33](33-solver-decision.md) recommends an initial backend trial and the division of responsibilities. Production library approval, platform matrix, delivery SDKs, target hardware, content licences, accuracy budgets and supported two-way gameplay interactions require separate decisions. This architecture makes them testable. [Chapter 27](27-solver.md) defines the physical calculation. [Chapter 31](31-validation.md) proposes the evidence needed to claim a particular path works.
