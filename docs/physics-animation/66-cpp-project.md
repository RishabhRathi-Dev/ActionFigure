# 66 · C++20 project structure and module boundaries

[Master design](README.md) · [Language decision](65-implementation-architecture.md) · [Hexagonal architecture](26-architecture.md) · [Math libraries](67-math-libraries.md) · [Memory ownership](68-memory-ownership.md)

**C++20 is selected.** Use one repository with seven internal library targets and two application entry points. An editor can direct a take without initializing the physical solver. A game can run a compiled movement without linking the tools that created it. A physical preview connects those two capabilities at the outer edge.

The proposed modules are ordinary CMake library targets with public headers and private implementation files. C++20 named modules, a separate service for each feature and independent binary releases for the internal libraries would add work without resolving the current integration problem. This is a design specification. No project scaffold, dependency installation or implementation is included.

![Two application entry points share kinematics, model and math. The authoring branch contains planning, and the runtime branch contains simulation.](figures/cpp-boundaries.svg)

[Open the dependency diagram](figures/cpp-boundaries.svg). The arrows denote build dependencies. A compiled plan travels from planning to execution as data. There is no link from the simulator back to the planner.

## 66.1 Repository map

The paths are proposed locations for implementation. The existing documentation stays in place.

| Location | Responsibility |
|---|---|
| **core/math/** | Basic value types, frame operations and a small set of numerical operations. Owns the Eigen dependency |
| **core/model/** | Shared vocabulary, validated rig data, compiled plan, clocks, input and result records |
| **core/kinematics/** | Pose evaluation, task markers, Jacobians and geometric error measurements |
| **core/planning/** | Movement profiles, action construction, constrained posing, timing and plan compilation |
| **core/simulation/** | Feedback, actuation, constraints, contacts, integration and step acceptance |
| **application/authoring/** | Prepare a subject, revise a take, evaluate a range, compare, approve and bake |
| **application/runtime/** | Open an execution session, advance a tick, inspect a committed result, save and restore state |
| **adapters/files/** | glTF reader and writer first. Project storage and runtime asset loading get separate adapters and schemas |
| **adapters/preview/** | Runs an author's physical trial in an isolated runtime session |
| **adapters/worker/** | Versioned requests and replies for local editor jobs. Owns serialization and cancellation transport |
| **hosts/blender/** | Python extension, Blender evaluation, timeline, undo and Action creation |
| **hosts/godot/** | GDExtension, scene mapping and runtime integration. Separate optional editor tools |
| **hosts/unreal/** | Unreal plugin with distinct Runtime and Editor modules and UnrealBuildTool packaging |
| **apps/cli/** | Headless reference application, replay and regression runner |
| **apps/worker/** | Local executable for Blender jobs using the same application operations as the CLI |
| **apps/studio/** | Standalone viewport, asset selection, timeline, graph controls and undo |
| **tests/** | Unit, application contract, numerical reference, host round-trip and packaging tests |
| **fixtures/** | Small versioned inputs, expected quantities, tolerances and provenance. No host installation required for core cases |
| **benchmarks/** | Workloads and reports for frame time, allocation, memory, jitter and character count |
| **cmake/** and **dependencies/** | Build policy, presets, pinned dependency metadata, notices and host-specific build manifests |
| **docs/physics-animation/** | Design decisions and measured acceptance criteria. The source of the current fixtures |

Within each library keep published headers under its own include directory, namespaced by product and library. Implementation, solver-specific types and internal headers stay under its source directory. Put focused unit tests beside the target or in its matching test folder. Keep generated assets and build output outside the source tree.

Create a new target when it removes a real dependency, isolates a host SDK, changes what gets shipped or needs an independent test boundary. Springs, muscles, wind, collisions and the individual emotion profiles begin as features inside their owning modules. They do not each need a plugin interface.

## 66.2 Direct dependency contract

The table is the proposed allowlist. Public dependencies supply types needed by a consumer compiling against the published interface. Implementation dependencies are used behind that interface. Static linking still requires their compiled objects where referenced. Standard-library and build-policy targets are omitted.

| Target | Public dependencies | Implementation dependencies | Primary output |
|---|---|---|---|
| **af_math** | None | Eigen 5.0.1 | Frame operations and numerical results with status |
| **af_model** | af_math | None | Validated definitions, immutable rig and plan data, typed measurements |
| **af_kinematics** | af_model, af_math | None | World poses, transforms, marker motion and Jacobian blocks |
| **af_planning** | af_model | af_kinematics, af_math | Editable proposals, profile fits and a compiled plan |
| **af_simulation** | af_model | af_kinematics, af_math | Trial state, constraint loads, acceptance evidence and proposed events |
| **af_authoring** | af_model | af_planning, af_kinematics | Revisions, job requests, inspections and approved bake samples |
| **af_runtime** | af_model | af_simulation, af_kinematics | A committed execution interval, posed output, events or an explicit failure |

Keep application-specific port declarations with their consumers. For example, the authoring application defines what a physical trial must report. A preview adapter depends on authoring and runtime and implements that request. The authoring target never imports the runtime target to find its implementation. The outer executable chooses which adapters are available.

Expose only model and math values through application request and response records, plus application-owned identities and operations. A runtime session can encapsulate simulator state without exposing its storage. The public header for a plan must not require an optimizer, host SDK or Eigen type.

**Two dependency paths to reject in review**

- A simulator calling the planning library to repair an invalid target would create a control loop inside one tick. Return the failed condition and the last accepted state. A permitted replanning job can produce a new plan for a later boundary.
- A model class loading a glTF file or querying an engine node would pull the outer environment into every build. Let an adapter translate the input and pass plain records through validation.

This is [Cockburn's Ports and Adapters architecture](https://alistair.cockburn.us/hexagonal-architecture/) applied to a native library. The core defines what an exchange means. A plugin, a file and an in-memory test can satisfy the same port.

## 66.3 Responsibilities inside the seven libraries

### af_math and af_model

Math owns the numerical conventions in [chapter 67](67-math-libraries.md). The model owns the identities and meaning attached to quantities. A distance in a joint frame, a world point, a unit axis and a force applied at an offset require different interpretation even when each uses three numbers.

Keep three related graphs from [Rig Designer](54-rig-designer.md).

- The **visual skeleton** contains bone hierarchy, local rest transforms and output mappings.
- The **mechanical model** contains bodies, degrees of freedom, inertia, joints, permitted contacts, actuator paths, collision proxies and physical parameters.
- The **task model** identifies meaningful markers and relationships such as left grip, crank pin, supporting foot or permitted look direction.

A render-only helper need not become an inertial body. Multiple bones can follow one body. A prop can connect two separate skeletons. The compiled rig validates mappings and establishes dense indices and buffer sizes for each revision. Preserve stable identities for editing, history and diagnostics.

The compiled plan contains the rig revision it requires, sampled or analytic reference curves, event order, accepted tolerances, contact permissions, control authority and validity interval. Store units and the numerical profile. Profile extraction history, rejected alternatives, editable source graphs and UI selection stay in authoring or planning. A game can read the plan without the original source take.

### af_kinematics

One implementation evaluates parent-to-child transforms, relative frames, world markers, orientation errors and the derivative of task motion with respect to permitted coordinates. It serves both the planner and simulator. It can also reconstruct a pose without a simulated world. For example, a 10 cm wrist-to-grip offset must produce the same grip in a preview, a Jacobian calculation and a bake.

Keep geometry independent of artistic policy. The kinematics library can supply the available elbow branches and residual distance. Planning decides which branch to prefer, whether to move a shoulder or when to ask for a step. Simulation uses the same geometry to determine actual contact and actuator leverage.

### af_planning

Group the features by their role in the editing loop.

| Internal area | Decision it owns |
|---|---|
| Source analysis | Which events, timing and pose relationships are observed, estimated or missing? |
| Profile and binding | Which cues transfer to this target and which have no analogue? |
| Timing and trajectory | How do locked cues, editable intervals, anticipation and recovery compose? |
| Pose and support choices | Which joints may participate, which contact schedule is proposed and what geometric limits fail? |
| Compilation | Which evaluated references, permissions and tolerances are needed at runtime? |

The planner can ask for evidence through the surrounding application. It never silently changes a protected grip or labels an inverse-dynamics estimate as an executed action. The [profile study](64-profile-study.md) exercises the distinction between recovering a timing cue and satisfying a different mechanism's geometry.

### af_simulation

Use internal areas for controller and muscle recruitment, passive elements and damage, external forces, geometry and contact generation, system assembly, numerical iteration and acceptance. Keep the [coupled-step equations](46-coupled-step.md) together when several effects depend on the same unknown velocity or contact impulse. Separating their source files does not authorize advancing each subsystem independently.

The simulation target computes a candidate transition. The runtime owns the accepted state and decides when a successful transition becomes visible. A prescribed animation, an assisted region and a freely responding body must carry explicit ownership. Keep a moving platform prescribed only when its reaction is deliberately excluded. If its response matters, put its dynamics in the same response system or use an explicit host-owned exchange.

### af_authoring and af_runtime

The authoring entry point owns use cases, revisions and result acceptance for an editor. The runtime entry point owns live instances, tick order, variable display timing versus fixed physical timing, checkpoint compatibility and handover to host physics. Neither owns windows, input devices or native scene objects.

A pure clip viewer can sample model curves and kinematics without a simulation session. A game needing feedback and physical interaction links runtime. If gameplay eventually needs a limited planner, package that feature explicitly after measuring it. Do not make every game load the profile editor.

## 66.4 Ports and adapters

| Port owned by the application | Direction | Contract | First adapter or test double |
|---|---|---|---|
| Prepare and direct | Inbound to authoring | Normalized subject and take edits produce a new revision and validation report | CLI or Studio, later Blender worker |
| Compare and bake | Inbound to authoring | Approved take, range and delivery policy produce samples and loss reports | CLI, Studio or Blender |
| Advance and inspect | Inbound to runtime | Session identity, tick and ordered inputs produce one committed result or a reason for failure | Headless replay, Godot, Unreal |
| Project and clip storage | Requested by authoring | Read or write versioned data, report unsupported transforms, channels and recipient losses | In-memory fixture and glTF file adapter |
| Physical trial | Requested by authoring | Candidate plan, starting checkpoint, world snapshot and interval produce an isolated prediction | Preview adapter using runtime, or a fixed report for an application test |
| World input and host response | Consumed by runtime | Immutable geometry and observations, response owner, command identity and acknowledgement | Recorded world or native game bridge |
| Progress and cancellation | Requested by authoring | Job identity and revision accompany bounded progress messages and cancellation state | CLI, editor queue or local worker transport |

A port can be a request and response pair. An interface object is useful when the application actually needs an external service. A matrix operation, a joint or an internal data table needs no additional adapter merely to satisfy an architectural pattern.

For a real-time update prefer a complete input snapshot and bounded output buffers. The core must not call across an engine boundary per bone or per optimizer iteration. If a geometry query cannot be answered from the snapshot, define an explicit query phase or choose a compatible world owner.

## 66.5 Which binaries contain what?

| Delivery | Entry points and adapters | Excluded by default |
|---|---|---|
| Offline profile and bake CLI | Authoring plus fixture and file adapters | Engine SDKs, UI and simulation when built for kinematics alone |
| Physical CLI or local worker | Authoring, preview adapter and runtime, plus transport or file adapters | Blender API and game SDKs |
| Standalone Studio | Authoring and file adapters. Add the same preview adapter and runtime for simulation | Engine or Blender installation |
| Blender extension | Python-side controls and evaluated scene access. Exchange a complete revision with the separate local worker | Solver internals in Blender's Python process |
| Godot game extension | godot-cpp host glue, runtime and a compiled-asset reader | Planning, authoring, project editing and raw scene import |
| Unreal game plugin | Runtime module, compiled-asset reader and compatible native libraries | Unreal Editor module and authoring tools in a packaged game |

The two CLI configurations can be separate build presets of one application. Merely disabling a runtime checkbox does not remove a static link. Verify the minimal build independently.

The build uses CMake targets for the native core. Pin C++20 as a target requirement, keep compiler-specific flags and warnings local, and use project presets for reproducible options. Keep developer paths and SDK installations outside the shared settings. [CMake compile features](https://cmake.org/cmake/help/latest/command/target_compile_features.html) · [Presets](https://cmake.org/cmake/help/latest/manual/cmake-presets.7.html)

A static archive contains its own object files. CMake can propagate the required link dependencies to a consuming target. An external host build tool that receives only the top-level archive may miss those dependencies. Package the complete required library set and system dependencies, or construct and test a deliberate combined artifact. Distinguish a private header dependency from a final link requirement. [CMake build system](https://cmake.org/cmake/help/v4.3/manual/cmake-buildsystem.7.html) · [Target link dependencies](https://cmake.org/cmake/help/latest/command/target_link_libraries.html)

For Unreal, the plugin consumes the appropriate artifacts through [UnrealBuildTool's external module support](https://dev.epicgames.com/documentation/en-us/unreal-engine/integrating-third-party-libraries-into-unreal-engine). For Godot, package them with the [official GDExtension bindings](https://docs.godotengine.org/en/stable/tutorials/scripting/cpp/about_godot_cpp.html). Record platform, architecture, compiler, C++ runtime, debug or release configuration, exception policy, floating-point settings and host SDK version. Select compatible builds separately. Keep the C++ interface inside a controlled toolchain. An independently distributed binary boundary would need the narrower rules in [chapter 68](68-memory-ownership.md).

## 66.6 One edit from beginning to end

1. In [Blender](28-blender-host.md), the animator extends a hesitant pause. The extension captures the evaluated rig and changed take with revision 42.
2. The worker validates units and references. Authoring requests a revised plan. Planning keeps the arrival cue and uses kinematics to check the hand and elbow.
3. For an authored-only preview the worker can return the pose samples immediately. If the animator requests a physical trial, the preview adapter opens an independent runtime branch from a compatible checkpoint.
4. Runtime asks simulation to evaluate each required interval. A rejected step returns diagnostics. No live game, source take or previously approved result is mutated by a trial.
5. Authoring receives the trial evidence and can offer a revised timing. The editor accepts results only if the project, rig, world and take identities still match. Revision 43 makes the pending revision 42 preview stale.
6. On approval, Blender writes a new Action. A standalone GLB export uses the same approved samples with a different writer. A live game requires the compiled physical asset and its state in addition to any baked clip.

## 66.7 Build order and enforcement

Start with the smallest working subset of this layout. Empty projects and unused extension interfaces provide no evidence.

| Increment | Add | Demonstrate before expanding |
|---|---|---|
| A · Read a pose | Math, model, kinematics, headless runner and the rounded source fixture | Reconstruct the [frame 21 grip](64-profile-study.md) and verify rotated, mirrored and scaled adapter cases |
| B · Direct it | Planning, authoring, in-memory ports and one clip adapter | Recover the 18–24 check near 12%, reject it on the even control and preserve the crank pin after a bake |
| C · Advance it | Simulation, runtime and preview adapter | Solve the [loaded arm](47-arm-step.md), reject a bad step without advancing history and reproduce the accepted branch |
| D · Deliver it | Local worker and Blender extension, then Studio and live engine integrations | Cancel a revision, re-import an approved clip and run an independent packaged game |

During A, use a small native link probe in each intended engine toolchain. During C, repeat packaging with the complete runtime dependency set. A successful editor build alone is insufficient.

For continuous integration, inspect the generated target graph using the [CMake File API](https://cmake.org/cmake/help/latest/manual/cmake-file-api.7.html), check source include rules separately and compile each published header from a clean consumer. Build a runtime-only executable with the authoring targets unavailable, and an authoring-only executable with simulation disabled. Inspect resulting link maps. These tests catch transitive leakage that a diagram cannot.

**Decision to preserve.** The same physical law and joint convention must mean the same thing in every workflow. The editor and the game can use different schedules and packaging without sharing a global scene, mutable character or implicit engine clock.
