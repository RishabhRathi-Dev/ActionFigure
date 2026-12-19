# 65 · Implementation decision · C++ or Rust for ActionFigure?

[Master design](README.md) · [Ports and adapters](26-architecture.md) · [Independent solver](43-own-solver.md) · [Runtime validation](31-validation.md)

**C++20 selected.** The [project design](66-cpp-project.md) proposes one host-independent core built as separately linkable CMake targets. Start with a small command-line application and a Blender extension that submits local jobs. Keep the same library linkable inside Godot and Unreal. The standalone editor can use it directly. The deciding factor is the combined engine integration workload. No speed advantage has been measured.

## 65.1 What changes from the conceptual design

Keep the hexagonal boundary from [chapter 26](26-architecture.md). Separate editing and planning from fixed-step execution so a game does not have to ship the entire authoring application. Start with build targets in one repository. Separate processes only where isolation is useful.

| Component | Owns | Depends on |
|---|---|---|
| **Model** | Stable rig and marker identities, joint frames, units, curves, events, profile and contact definitions | Standard library and small math types |
| **Planning** | Extract a profile, fit timing, bind a rig, solve poses, preserve locks and compile a movement plan | Model |
| **Simulation** | Per-instance state, fixed-step dynamics, joint and spring constraints, contact ownership and diagnostics | Model |
| **Authoring application** | Validate a request, plan, compare revisions and request a bake or physical trial | Model, planning, kinematics and application-owned ports |
| **Runtime application** | Own simulation sessions, advance ticks and publish results | Model, simulation and kinematics |
| **Adapters** | Host transforms, scheduling, file readers and writers, editor controls, undo and packaging | The operations they invoke. Host SDKs stay here |

The planner can produce a purely authored pose without initializing dynamics. The simulator can consume an immutable plan without loading profile extraction or a scene editor. A live host can optionally include a bounded replanner. Use one representation of rig frames, constraints and time across both paths.

**One concrete transaction.** A request identifies a rig revision, clip revision, world snapshot, time range and locked channels. The application returns timed local poses, root motion, events, per-constraint errors and the producing revision. Reject stale results before applying a bake. Preserve the source take. Distinguish an authored preview, a physical prediction and a completed simulation.

## 65.2 C++20 versus Rust

| Criterion | C++20 | Rust |
|---|---|---|
| Unreal | Native plugin and engine module workflow. Reuse the compiler and debugger | Keep a C++ module for the engine-facing layer. Link a Rust library through a deliberately narrow boundary |
| Godot | Official godot-cpp GDExtension bindings | Community-maintained gdext bindings are a viable option |
| Blender and standalone | Python extension can run a C++ worker. Standalone can link directly | Same worker design works with Rust. Little reason to choose between them here |
| Memory and concurrency | Requires disciplined ownership, lifetime review and sanitizer coverage | Safe Rust checks ownership and access across threads. Native interoperability still needs validation |
| Numerical and real-time work | Explicit layout and allocation control | Also supports explicit layout and allocation control. Neither language establishes a frame budget or deterministic replay |
| Build and delivery | CMake for the library, host tools for the plugins | Cargo for the library plus Unreal’s C++ build and interoperation work |

Epic documents [C++20](https://dev.epicgames.com/documentation/en-us/unreal-engine/epic-cplusplus-coding-standard-for-unreal-engine) and [external libraries](https://dev.epicgames.com/documentation/en-us/unreal-engine/integrating-third-party-libraries-into-unreal-engine). Compare [Godot's C++ bindings](https://docs.godotengine.org/en/stable/tutorials/scripting/cpp/about_godot_cpp.html) and [godot-rust](https://godot-rust.github.io/book/). Rust documents [thread safety](https://doc.rust-lang.org/stable/book/ch16-04-extensible-concurrency-sync-and-send.html), [static library output](https://doc.rust-lang.org/reference/linkage.html) and [foreign-function boundaries](https://doc.rust-lang.org/nomicon/ffi.html).

**Trade-off considered before selecting C++20.** If the team already ships Rust libraries and the standalone editor and Blender dominate the roadmap, its ownership guarantees could justify the extra Unreal boundary. Validate that decision by packaging one Rust-backed Unreal runtime module on an intended shipping platform. Avoid maintaining two solvers or splitting the planner and solver across languages initially.

## 65.3 How to ship one core

The [project layout](66-cpp-project.md), [math library policy](67-math-libraries.md) and [ownership contract](68-memory-ownership.md) refine this deployment outline.

- **Standalone and batch.** Build a [CMake static library](https://cmake.org/cmake/help/latest/command/add_library.html) plus a headless runner. Give the future viewport the same application operations. Keep project persistence and skeletal export in file adapters.
- **Blender.** A thin Python extension captures evaluated transforms in Blender, sends one versioned job to a local worker and applies an approved result to a new Action. Keep Blender API access on the host side. [Blender's threading guidance](https://docs.blender.org/api/main/info_gotchas_threading.html) supports isolating background work.
- **Godot.** Use godot-cpp in a GDExtension. Convert one coherent snapshot per update and return a pose and events together. Test an exported game early.
- **Unreal.** Use a C++ runtime plugin plus a separate editor module. Link a compatible build of the core through UnrealBuildTool. Pass copied pose and world data into evaluation. Test a packaged game outside the editor.

Build per target platform and compatible host toolchain. Do not assume one binary works everywhere. Use direct linking for controlled builds. If an independently versioned binary interface becomes necessary, use a small C-compatible API with versioned plain buffers, opaque handles, explicit ownership and error results. Keep host objects, standard-library containers and exceptions inside their originating module. The worker protocol is a separate serialized contract.

A game owns the clock and supplies timestamped inputs. [Each coupled group has one state writer](68-memory-ownership.md). Characters have separate state ranges, and a shared moving prop can connect them in the same solve. Never integrate the same contact in both ActionFigure and host physics. Start with recorded surroundings and one response owner. Check revision, time and instance identity before applying a result. Measure allocations and frame-time tails in release builds. Use [AddressSanitizer](https://learn.microsoft.com/en-us/cpp/sanitizers/asan?view=msvc-170) in compatible test builds.

## 65.4 First implementation milestones

| Order | Build | Acceptance test |
|---|---|---|
| 1 | Headless model, hierarchy evaluation, rotation conventions, timing and tests | Reconstruct the [91-sample lift](64-profile-study.md). Recover the 18–24 hold near 12%. Reject the same hold on the even control |
| 2 | Editable plan, two-link solve and one skeletal clip adapter | Retarget to the crank, flag the unreachable mount, preserve the check and round-trip one glTF 2.0 animation on a matching skeleton |
| 3 | Small independent physical step plus Blender worker | Reproduce the [loaded arm](47-arm-step.md), distinguish overload from tracking error, reject an obsolete solve and bake a separate Action |
| 4 | Thin Godot and Unreal runtime probes | Replay the same fixture in packaged builds. Change a live target and verify exactly one update per simulation tick, no duplicated contact and measured timing |

Run a minimal link-and-package check for each engine during milestone 1. Do not wait for the full solver or a polished standalone UI to discover a toolchain incompatibility. Keep the [two-hand contact test](43-own-solver.md) as the next solver decision before expanding to locomotion.

**Scope.** This is a proposed implementation order. The product still covers standalone authoring, a Blender animation plugin and real-time engine integration. No production library, plugin or performance benchmark is claimed here.
