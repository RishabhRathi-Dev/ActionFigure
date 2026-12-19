# 39 · Can MuJoCo be the only physics backend across all three workflows?

[Master design](README.md) · [MuJoCo evaluation](37-mujoco.md) · [Consistency](38-consistency.md) · [Baked scope](40-baked-scope.md) · [Game backend comparison](35-runtime-choice.md)

**Yes. One native MuJoCo backend is a credible starting point for standalone authoring, Blender and live integrations in both Godot and Unreal.** An unusually strong case is a game built around a physical character and its immediate environment. Give MuJoCo the character, the objects it handles and the supports that can move in response. Let the game own input, rules, sound, presentation and the rest of the level. The player can interrupt the movement. Nothing about this design requires a prerecorded answer.

The condition is that **the game can give MuJoCo sufficient authority over the interaction**. A plug-in for an existing game may encounter a truck already simulated by the game, carrying two players and a pile of loose cargo. A character grabbing the truck must pull on it. Giving MuJoCo a copy of the truck's pose tells the character where to reach. It gives the truck no reason to slow down. The difficulty is deciding who calculates that mutual reaction and how the game accepts it.

This chapter considers the native CPU build of [MuJoCo 4.2.0](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0), Blender 4.5 LTS, Godot 4.6 and Unreal Engine 5.6. The evidence below includes earlier and later integrations, with versions identified when documented. It supports an architectural choice to investigate. **No ActionFigure build in any host, platform certification or measured game performance is claimed.**

## 39.1 Three meanings of “use MuJoCo everywhere”

| Promise | What it requires | Assessment |
|---|---|---|
| Every approved animation originates in MuJoCo | Standalone and Blender share the solver. Each game can play the exported motion. | The simplest distribution path. Playback alone cannot respond physically to an unexpected intervention. |
| Every live ActionFigure interaction is solved by MuJoCo | The game embeds or connects to the runtime. Every body whose reaction matters belongs to the same calculation, or enters as a declared boundary with known motion. | The preferred **single-backend** live experiment. The game may still simulate unrelated objects independently. |
| MuJoCo replaces the entire game's physics service | Existing movement, queries, collisions, triggers, vehicles, streaming, editor tools, replication and third-party gameplay systems need compatible behaviour or replacement. | A separate engine-integration project. Most character interactions do not require this commitment. |

This sharpens the recommendation in [chapter 35](35-runtime-choice.md). That chapter assumes an **existing open game** where the developer wants its physical world to keep responding normally. Here the developer may choose the world boundary. Under that assumption it is worth testing MuJoCo in both game hosts before investing in two additional dynamics implementations. If a particular game refuses that boundary, the choice is to narrow the supported interactions or qualify another response owner for that game.

## 39.2 Evidence that an external physics engine can live inside these tools

MuJoCo's [native programming guide](https://mujoco.readthedocs.io/en/stable/programming/index.html) describes the shared library interface, parser, compiler and runtime. The [4.2.0 visualization manual](https://mujoco.readthedocs.io/en/4.2.0/programming/visualization.html) separates simulation visualization from rendering and describes third-party rendering. This separation lets a host keep its own skeleton, mesh, materials, camera and viewport. It also lets an unattended solver operate on a mechanical model without a visible character or viewer.

| Precedent | What the primary source shows | What remains unproved |
|---|---|---|
| Official game integration in a different engine | The [MuJoCo 3.3.6 Unity plug-in manual](https://mujoco.readthedocs.io/en/3.3.6/unity.html) describes an editor and runtime in which Unity supplies assets, game logic and simulation timing while MuJoCo determines motion. | This is a precedent for the division of work. It provides no compatibility claim for the proposed hosts or release. |
| Blender authoring | [Blender2Mujoco](https://github.com/boshenzh/blender2mujoco) describes transferring animated joint data from Blender to a MuJoCo simulation, names the SO-101 arm and specifies MuJoCo 3.3.5 or later. [Blender-MJCF](https://github.com/Balint-H/blender-mjcf) demonstrates scene export. | Exporting one robot or a scene leaves evaluated animation rigs, helper bones, physical feedback, cancellation and a reversible bake to qualify. |
| Godot | The independent [godot-mujoco project](https://github.com/gstohl/godot-mujoco) describes a native bridge used from Godot 4 .NET, actuator commands, stepping and root synchronization. Its benchmark identifies a headless Godot 4.6 .NET runner. | Mapping roots of independent creatures is a narrower problem than sharing a load between them. The benchmark does not measure our rig, contacts, planning, frame deadlines or export targets. |
| Unreal | The [Unreal Robotics Lab paper](https://arxiv.org/abs/2504.14135) and [project repository](https://github.com/URLab-Sim/UnrealRoboticsLab) describe MuJoCo physics with Unreal rendering. The repository describes editor and runtime embedding on a physics thread, with **5.7** as its tested engine version for Windows and Linux. A separate [5.4 proof of concept](https://github.com/oneclicklabs/MuJoCo-Unreal-Engine-Plugin) loads and displays MuJoCo scenes. | Neither establishes compatibility with our **5.6** target, packaged multiplayer games, performance on other platforms or arbitrary interaction with Chaos. |

The latter three rows are third-party evidence. Treat them as concrete integration examples. Do not inherit their supported-version, performance or distribution claims for ActionFigure. A useful first decision for Unreal is whether a production team must remain on 5.6, or whether it can also run a separately labelled 5.7 comparison against the published example.

## 39.3 One simulation implementation, several ways to run it

The proposed reusable component contains the mechanical model builder, motion planner, controller, condition history, MuJoCo integration and evidence collection. The host supplies a coherent description of the world and requested action. It receives accepted poses, events and measurements in return. The [architecture](26-architecture.md) allows the same operations to run in a different process without changing who decides the physics.

| Host | First integration to test | Reason to change that placement |
|---|---|---|
| Standalone editor and unattended file processing | Run the native component locally, with a headless mode that accepts the same project and writes the same results as the editor. | Isolate expensive or failure-prone imports and parallel trial jobs in workers when measurements justify it. |
| Blender | A thin add-on submits a complete evaluated take to a local worker, then commits the accepted result as a separate Action. Keep the worker alive across revisions where beneficial. | Consider native in-process preview if repeated scene transfer or startup misses the interaction budget and embedding can meet the stability and packaging tests. |
| Godot | A native [GDExtension](https://docs.godotengine.org/en/4.6/tutorials/scripting/gdextension/what_is_gdextension.html) hosts the component. One invocation advances a coherent interval for the represented world. | A separately running server may own a networked world. A local process per bone or per contact would make scheduling and synchronization part of each mechanical operation. |
| Unreal | A [runtime plug-in module](https://dev.epicgames.com/documentation/en-us/unreal-engine/plugins-in-unreal-engine?application_version=5.6) hosts the component. A separate editor module handles calibration and import. | A server can perform authoritative stepping if latency, prediction and correction are explicitly designed. Verify that the runtime loads without any editor module. |

**Headless has two distinct meanings.** An offline worker must load the model, evaluate the take and deliver curves without creating a graphics context for presentation. A dedicated game server additionally needs gameplay input, collision geometry, triggers, clocks, authority and state history. It can omit visible meshes only when the required physical data and marker bindings exist independently. Godot's [dedicated-server export](https://docs.godotengine.org/en/4.6/tutorials/export/exporting_projects.html) can strip visual resources, making it a good test for accidental dependence on a render asset. An action that uses a camera image as a controller input has a separate sensing requirement.

**Blender requires a deliberate threading choice.** Its [4.5 API cautions](https://docs.blender.org/api/4.5/info_gotcha.html) flag Python threading. Keep scene evaluation and edits in supported host callbacks. A worker receives copied input and has no authority to touch a live scene. If an artist changes the grip while the job is running, the answer belongs to the old revision. The [Blender chapter](28-blender-host.md) covers that transaction. The artist can still initiate the entire operation in Blender.

**Embedded games need an explicit lifetime.** Start one runtime for each active world that needs an independent clock. Bind the correct character instance, handle pause and scene replacement, and retire jobs before unloading their dependencies. Publish a complete result to the host at an agreed phase. A background solve launched earlier can be obsolete by the time an animation consumer reads it. Test two simultaneous play worlds, an editor preview alongside a game, and a level restart during a grip.

## 39.4 When two characters must share a MuJoCo world

MuJoCo distinguishes a compiled model from mutable simulation data. Its [4.2.0 simulation manual](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) describes sharing a read-only model across independent simulations with separate data. That is valuable for trying five alternate reaches in parallel. It has a different meaning for five characters on screen.

* Five independent takes of the same actor can share a compatible read-only model. Each needs its own changing state, controller memory, fatigue and inputs.
* Two characters lifting one crate need one physical crate. Their two grips, the crate and any moving support belong in a common interacting model for the recommended design. Running two separate simulations against copies of the crate loses the load redistribution when one hand releases.
* Five actors merely standing on the same prescribed static floor may remain independent if they never touch or otherwise affect each other. Give the floor a freely tilting hinge and one actor's step can change every other actor's support.

The same [manual's control discussion](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html) describes a global control callback and direct controls. A naive integration in which each new actor replaces a library-wide callback risks routing effort to the wrong instance. Prefer a single coordinated dispatcher where callbacks are needed, or supply compatible controls directly at the correct phase. Never let a preview change a parameter in a model shared with a running take. A character-specific physical revision may require a separate model.

**One compiled world does not imply one visible object.** A single physical calculation can publish poses to two host skeletons, a prop and a platform. Conversely, requiring a game component on every visible actor need not imply a physics world per component. This distinction should be part of the authoring interface. Selecting “both characters can pull this prop” changes the group that must be simulated.

## 39.5 A game that stays entirely on MuJoCo

Consider a workshop game in which a player directs a figure, carries tools and operates a heavy door. Another character can grab a tool unexpectedly. The environment is open to player choices, even though the kinds of objects that can participate physically are known.

| Participant | Proposed owner | Consequence |
|---|---|---|
| Both figures, door, latch, tools, handles and moving workbench | MuJoCo advances the interacting bodies. ActionFigure supplies permissible effort and state transitions. | A second grip changes the same tool's acceleration. A door can rotate and pull back on the first figure. |
| Floor and walls | Host authors the surfaces. MuJoCo receives validated static collision geometry. | The geometry must be available before contact and match the approved collision interpretation. |
| Player | Game supplies a request, such as a reach, a direction or a limited force. The represented body responds in MuJoCo. | A strong player input can fail against a locked door. A prescribed player root would instead introduce external support. |
| Gameplay selection, audio and camera | Host consumes accepted results and optional query representations. | A host trace can identify a tool. It must never generate an additional collision impulse on the same physical pair. |
| Decorative debris with no effect on the figures | The host may animate it separately. | If debris can jam the door or trip a character, it has become a physical participant and needs a revised boundary. |

In **Godot**, retain ordinary scenes and input. Exclude overlapping host collision responses on the represented pairs. [AnimatableBody3D](https://docs.godotengine.org/en/4.6/classes/class_animatablebody3d.html) can move other physics objects, so using it as a visual proxy may introduce one-way pushes. [PhysicsServer3DManager](https://docs.godotengine.org/en/4.6/classes/class_physicsserver3dmanager.html) concerns startup registration of a physics server. A contained MuJoCo world can coexist with the host without switching the project's server.

In **Unreal**, use the solved transform for each represented freedom. Epic's [Query Only collision](https://dev.epicgames.com/documentation/en-us/unreal-engine/collision-response-reference-in-unreal-engine?application_version=5.6) provides a way to retain spatial queries while excluding a body from rigid simulation. A gameplay movement system may still change the actor in response to a query. Inspect the final capsule, mesh, grip and prop after [root movement](https://dev.epicgames.com/documentation/en-us/unreal-engine/root-motion-in-unreal-engine?application_version=5.6). If a second system moves the actor away from the solved state, either make that motion an explicit prescribed input or return authority to the physical root.

This design permits a player to intervene at any time. It does require designers to decide which gameplay objects are allowed to affect physical motion. The difficult case is an unanticipated **new participant**, beyond an unanticipated **new input**.

## 39.6 Streaming a new participant into a live interaction

A forklift enters the workshop. There are four choices, with materially different results.

1. **The forklift is already represented.** Activate the prepared participant under a tested policy. Verify that its previous inactive state supplied no hidden contact, mass or constraint and that it enters with the required pose, velocity and payload.
2. **Prepare a new coupled model in advance.** Build the candidate from the incoming forklift and existing world. At an agreed instant transfer the latest compatible state, validate binding and continuity, then switch once. Keep the previous world available if admission fails.
3. **Treat its movement as prescribed.** The figure can react to a known forklift motion. The forklift cannot slow down in response. This is acceptable for a scripted hazard whose unmodelled drive supplies the reaction.
4. **Keep the forklift dynamically owned by the host.** Either move the whole relevant interaction to a qualified host-owned path or validate a true two-way coupling. Both alternatives expand beyond the strict one-backend promise. With neither supported, restrict this encounter explicitly.

MuJoCo's [4.2.0 model compilation reference](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html#mj-recompile) documents in-place recompilation with integration-state preservation when degrees of freedom change. It also states that **failure deletes the supplied model and simulation data**. This is a specific reason to trial structural changes on an expendable copy. Integration-state preservation also leaves ActionFigure responsible for ownership, controller plans, contact identity, event history and any mechanical discontinuity caused by changed mass or geometry.

### How soon would the forklift need to be known?

Let $L$ be the maximum time between noticing a new participant and publishing a valid coupled state. Let $v_c$ bound initial closing speed and $a_c$ bound the possible increase in closing speed per second. Over that interval, closing speed is at most $v_c+a_c t$. Integrating this upper bound using the [motion equations](01-mechanics.md) gives a sufficient look-ahead distance for this one-dimensional admission test,

$$
d_{\rm lead}\ge v_cL+\tfrac12 a_cL^2+\epsilon .
$$

Here $\epsilon$ covers an explicit clearance and observation allowance. The speeds must apply to the nearest relevant **surfaces**, including rotating extremities, or a conservative enclosure. Assume $v_c=8$ m/s, $a_c=20$ m/s² and $\epsilon=0.05$ m. These are fictional test inputs. The delays are scenarios, with no measured compilation time.

| Maximum admission delay | Closing distance plus allowance |
|---:|---:|
| 25 ms | 0.25625 m |
| 50 ms | 0.47500 m |
| 100 ms | 0.95000 m |
| 200 ms | 2.05000 m |

At 100 ms, waiting until the surface is 0.5 m away is too late for a guarantee under those bounds. A teleport into contact breaks the finite-speed premise entirely. A game can predeclare such a spawn, prepare it while the level loads, postpone it under an agreed rule or exclude it from the supported interaction. Merely accelerating the steady-state dynamics calculation will not resolve an unbounded model-admission delay.

## 39.7 What has to ship on each machine

**Native targets.** The [upstream binary installation guide](https://github.com/google-deepmind/mujoco#prebuilt-binaries) lists Linux x86-64 and AArch64, Windows x86-64 and macOS arm64. The [4.2.0 release notes](https://github.com/google-deepmind/mujoco/releases/tag/4.2.0) specifically drop prebuilt Intel and universal macOS releases. Start with a single desktop target shared by the proposed hosts, such as Windows x86-64. Verify the exact CPU, build and dependency requirements before expanding. The same backend means equivalent qualified builds on different targets. It does not mean copying a single binary across operating systems.

**Game data.** MuJoCo's [virtual file facilities](https://mujoco.readthedocs.io/en/4.2.0/APIreference/APIfunctions.html) allow referenced model assets to be supplied from memory. This can bridge an engine's packaged assets and MuJoCo's loader. Test with the original project directory unavailable. Count missing meshes, altered relative paths, unavailable plug-ins and differences between a runtime-compiled model and the approved source. Keep an editable model and explicit build identity for regeneration. A successful load on an artist's workstation can conceal an accidental dependency on local files.

**Distribution channels.** Three different decisions need review.

* MuJoCo's [4.2.0 licence](https://github.com/google-deepmind/mujoco/blob/4.2.0/LICENSE) is Apache 2.0. [Section 4](https://www.apache.org/licenses/LICENSE-2.0) addresses redistribution, including licence copies, notices of file modifications, relevant source notices and applicable attribution notices. Review linked dependencies and assets separately. For example, [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie) documents licences per model.
* Blender's [4.5 wheel packaging guide](https://docs.blender.org/manual/en/4.5/advanced/extensions/python_wheels.html) describes platform-specific dependencies. The [official Extensions directory terms, §§1, 3.6 and 5.2](https://extensions.blender.org/terms-of-service/) impose separate conditions on uploaded add-ons, including GPL compliance and restrictions on external compiled dependencies and additional downloads. Plan a directly distributed, reviewed integration for the worker trial. Do not assume an official directory listing.
* Godot documents [extension dependency and platform selection](https://docs.godotengine.org/en/4.6/tutorials/scripting/gdextension/gdextension_file.html). Epic describes [staging third-party libraries](https://dev.epicgames.com/documentation/en-us/unreal-engine/integrating-third-party-libraries-into-unreal-engine?application_version=5.6) and [packaging game content](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project?application_version=5.6). Qualify a clean executable and server independently. Treat web, mobile, consoles and unsupported desktop combinations as separate investigations.

For a networked game one alternative is a MuJoCo-authoritative server with clients that consume motion and send intentions. This can remove the native simulation dependency on presentation-only clients. It introduces transport delay and requires a policy for prediction errors. Local clients that predict an interaction must reconcile actuator history, grip transitions and corrections with server results. A physically driven client and a display-only client are different product promises.

## 39.8 A trial that would settle the question

Use the same model and controller revision in the following order. Each stage answers a separate objection.

| Trial | Required observation | What a failure would change |
|---|---|---|
| Standalone editor and headless worker | The same arm take reproduces physical results, then the skeletal clip plays with MuJoCo absent. | Repair the reference or the delivery route before judging an engine. |
| Blender sends the same evaluated scene | Compare the worker result before baking and the displayed hand afterwards. Cancel an in-flight revision. | A matching solve with a displaced hand points to mapping, evaluation or delivery. |
| Godot and Unreal each host the workshop | Intervene unexpectedly, share the crate, release one grip, move the platform and compare the accepted reactions. No hidden host support. | Identify a missing body, stale command, duplicate force or unsupported host deployment before considering a second solver. |
| Admit the forklift | Measure admission delay, force a failed model change, inspect continuity and verify that the previous take survives. | Predeclare participants or narrow the live boundary if safe admission cannot be demonstrated. |
| Exported game and dedicated server | Meet the intended population and timing budget, reload mid-contact, restore condition and accept each release once. | Retain the qualified delivery routes. Defer unsupported platforms or interactions. |

**Decision.** Start with one MuJoCo implementation. Preserve the option to deliver a clip without it. Add a live host-owned dynamics backend only when a specific game requires interactions that cannot move into the MuJoCo world and a measured test justifies the extra integration. The [consistency analysis](38-consistency.md) defines what agreement means. The [scope decision](40-baked-scope.md) separates the first deliverable from the eventual range of supported interactions.
