# 68 · Memory ownership, stepping and host lifetimes in C++20

[Master design](README.md) · [Project structure](66-cpp-project.md) · [Math libraries](67-math-libraries.md) · [Physical step](46-coupled-step.md) · [Runtime tests](31-validation.md)

**Share the immutable rig and plan. Give each coupled physical system one writer. Let every consumer own or explicitly retain its published result.** These rules let an animator preview a revision while a previous take remains visible. They also keep a game from simulating the same character twice because two animation passes requested its pose.

![One tick from input capture to publication. The worker evaluates a private trial, commits once and protects the published pose until readers finish.](figures/tick-ownership.svg)

[Open the lifetime diagram](figures/tick-ownership.svg). Tick numbers are illustrative. This path assumes ActionFigure owns the physical response. A host-owned step requires the additional acknowledgement described in §68.5.

## 68.1 The ownership ledger

| Resource | Owner and lifetime | Readers and release rule |
|---|---|---|
| Host scene, selection, mesh and native animation | Blender, Godot, Unreal or Studio for as long as the host permits | Only the adapter accesses host objects on authorized threads. The core receives copied, normalized data |
| Editable project, take and undo history | Authoring session or host document | Editor transactions create revisions. Never mutate a revision that a job is reading |
| Validated rig, compiled plan and static environment | Immutable asset store with a retained lifetime for each active job or session | Many readers. A revision remains alive until jobs, sessions and retained checkpoints are done with it |
| Captured input packet | Adapter while filling, worker while consuming | Explicit handoff through a bounded queue. Recycle only after consumption finishes |
| Instance identity and state ranges | Runtime world | Instance generation and revision identify valid ranges. Destroying an instance invalidates old handles |
| Dynamic pose, velocities, activation, plasticity, fatigue and damage | Runtime world, with one writer per independently advancing coupled group | A character owns a logical slice. Other threads inspect published values, never a live mutable slice |
| Trial state and candidate impulses | Exclusive step context | Transfer to accepted state only after validation. Rejecting a trial discards all its provisional changes |
| Solver workspace and temporary geometry | Running job or worker with an exclusive lease | Borrow for one operation. Reset only after all temporary objects and views are finished |
| Persistent contacts, controller history and warm starts | Committed world state or a named rebuildable cache | Include anything affecting subsequent accepted results in a checkpoint or specify how it is reconstructed |
| Pose, events and diagnostics | Publication queue or retained result owner | Poses can be superseded under policy. A delivered physical event requires ordered handling |
| Offline samples, cached ranges and exported clips | Authoring result or destination adapter | Release after the last cache reader or after copying into host-owned data. Never retain scratch as a bake |

The world can host multiple independent characters. It can also temporarily combine their states for a coupled operation. A shared floor with a prescribed transform does not by itself couple every actor. A movable object held by two characters does. See [chapter 26](26-architecture.md) for the response boundary.

## 68.2 How to express the rules in C++20

The following are ownership choices for the design. The linked C++ references describe language and library behaviour.

| C++ mechanism | Use in ActionFigure | Avoid |
|---|---|---|
| Value semantics and RAII | Identifiers, small transforms, configuration, scope-bound resources and owned collections. Destruction releases the associated resource | Unmanaged ownership implied by a pointer or a call convention |
| Unique ownership, including std::unique_ptr when indirection is useful | A simulation session, an adapter object, an owned workspace or an implementation hidden behind a public interface | A separate heap allocation for every bone, transform or constraint |
| Shared immutable ownership with std::shared_ptr where lifetime really is shared | A compiled rig or plan revision retained by an authoring job and a running preview | Reference counting every joint, copying shared ownership in inner loops or assuming it makes the object thread-safe |
| Weak references or stable handles | An optional editor observer, selection or lookup that may become invalid | Ownership cycles and callbacks that keep closed documents alive |
| References, pointers and std::span as borrows | Read input arrays or fill caller-provided output during a documented valid interval | Retaining raw views after the owner moves, reallocates, resets or recycles storage |
| Owning contiguous containers | Dense arrays of joint state, poses and solver rows | Resizing a container while views into it are active |

See [C++ Core Guidelines on resource management](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rr-owner), [the definition of span](https://eel.is/c++draft/span.overview) and [vector capacity and reallocation](https://eel.is/c++draft/vector.capacity). A span can check or describe an extent. It does not extend the lifetime of the elements.

**Use stable handles across time.** A persistent project ID identifies a particular rig or task. An instance handle identifies a world, slot and generation. A dense index identifies a location only within one compiled revision. A saved bone number alone is insufficient across a rebuild. If slot 12 is destroyed and reused, an old packet bearing slot 12 and the old generation must be rejected before it touches memory. Specify generation rollover handling before reusing a wrapped generation.

**Keep destruction off time-critical paths.** Shared immutable ownership can pin an asset during session preparation. Retain the owner for the complete operation and use local borrows within it. A last reference release can destroy large allocations on the releasing thread. Even atomic shared ownership has no universal lock-free guarantee. Retire heavyweight assets on a control thread after confirming no readers remain. See [atomic shared ownership](https://eel.is/c++draft/util.smartptr.atomic).

## 68.3 Compile the storage layout once per rig revision

An editable rig may have names, optional channels, lists of attachments, references to artistic controls and missing data. Compile a validated runtime representation before simulation.

1. Establish parent-before-child traversal for the kinematic forest. Keep closure constraints in separate records. A closed mechanical loop is not an extra parent in the visual skeleton.
2. Convert stable authoring identities into compact indices and retain a reverse map for diagnostics. Store coordinate and velocity offsets independently. A body may have many render bones, and a visual helper may have no mechanical state.
3. Store immutable joint definitions, rest transforms, masses, inertia, actuator paths, material parameters, collision shapes and permitted tasks separately from the evolving state.
4. Size accepted and trial state. Give each internal variable a declared lifetime. A tendon rest-length change belongs in history. An intermediate Jacobian normally belongs in scratch. Warm-start data may be rebuildable or part of reproducible history depending on the solve.
5. Reserve capacities for active contacts, constraint rows, external inputs, result leases, ordered events and temporary factorization work. Fail preparation clearly if the chosen live workload cannot fit the available memory.
6. Precompute stable traversal, adjacency and permitted mappings. Reinitialize or migrate through an explicit operation if topology changes. Do not reuse old rows merely because array lengths match.

Use dense arrays for quantities processed together. Start with a compact transform per bone for ordinary pose evaluation and separate fields for hot solver data when a pass touches only velocities or impulses. Compare layouts with measured cache and iteration behaviour. Do not impose one layout on the renderer, solver, file format and game ABI.

**Changing a bone during a shot.** An animated injury may disable an actuator or constraint in the live state while the render hierarchy remains intact. If a mechanical break creates two independently moving bodies, the plan needs an explicit transition with capacity and state mapping. Either prepare that topology change ahead of time or stop at the event and request an authorized rebuild. Never invalidate live views in the middle of a solve. [Changing objects](45-changing-objects.md) · [Failure and condition](16-condition.md)

## 68.4 Workspaces, capacity and memory budgets

Use separate allocation lifetimes.

- **Persistent assets** survive many takes or sessions. Load, validate and allocate on a preparation path.
- **Per-session state** survives many ticks. Keep accepted and trial values separate. Start with two complete buffers for correctness, then measure whether selective copying or another representation is worth the complexity.
- **Per-job or per-worker scratch** holds temporary matrices, collision candidates and intermediate vectors. Capacity is prepared once for the selected workload. A scratch lease cannot be reused until the job has actually finished, including nested work.
- **Published output** has its own storage. Publishing a pointer to a temporary matrix or the next step's writable pose would expose future mutations to a reader.

For offline jobs a monotonic memory resource may suit allocations released together. Its initial buffer can overflow into the upstream resource. An upstream null resource throws on allocation. Neither arrangement is an automatic no-allocation guarantee for live code. Destroy dependent containers and objects before releasing the arena. Align suballocations for the actual stored type. See the [monotonic buffer resource](https://eel.is/c++draft/mem.res.monotonic.buffer) and [upstream resource behaviour](https://eel.is/c++draft/mem.res.global).

### Illustrative memory calculation

Suppose a diagnostic experiment tracks 100 free bodies. For the estimate, store a translation, quaternion, linear velocity and angular velocity as 13 double-precision scalars per body. A separate published pose-and-velocity packet uses four padded 16-byte fields per body. Reserve three publication slots. These are example layouts, not measured C++ object sizes.

| Allocation | Calculation | Bytes |
|---|---|---:|
| Accepted motion state | 100 × 13 × 8 | 10,400 |
| Trial motion state | 100 × 13 × 8 | 10,400 |
| Three output slots | 3 × 100 × 4 × 16 | 19,200 |
| **Subtotal** | Sum of the three rows | **40,000** |

This subtotal excludes model assets, metadata, history, constraints, contacts, actuator state, workspace, queue storage and allocator overhead. An articulated rig uses its compiled coordinate counts. The 5,200-byte packet example in [§26.7](26-architecture.md) uses 13 tightly packed four-byte scalars. It describes transport. Padding and retained copies change the in-memory cost.

The workspace can dominate. A dense 300 by 300 double matrix alone occupies 720,000 bytes before factors or temporaries. Allocate expensive workspaces per concurrent solve where practical, with explicit job ordering and a capacity limit. Do not reserve one maximum-size matrix for every idle actor without evidence.

### What happens when a limit is reached?

| Exhausted resource | Required response |
|---|---|
| Trial contact or constraint rows | Reject the incomplete trial before commit. Report required and available capacity. Retry with prepared resources or request a rebuild |
| Numerical scratch | Fail that solve explicitly. Offline work may grow the workspace and retry from the same checkpoint |
| Visual pose slots | If the host permits skipped presentation, keep the last complete display and count the skipped update. Never overwrite a leased slot |
| Required pose or control output | Reserve before committing the interval. If none is available, apply the declared backpressure or time-debt policy |
| Reliable event queue | Reserve enough capacity before accepting the step. Do not commit an irreversible break and then lose its event |
| Incoming commands | Reject or defer with the command identity intact. Never merge impulses as though they were replaceable poses |

“No heap allocation during a warmed live tick” is a proposed acceptance target. It must be measured on the whole operation. Project import, rig changes and offline optimization have different requirements. A real-time path with exceptions disabled must never rely on catching an allocator's failure as ordinary flow control.

## 68.5 One coupled step and one commit

Assume two characters hold a moving crate. Each can have an independent plan. Their hands, crate and supporting contacts can exchange unknown impulses. Treat the connected bodies as one coupled group for response. Initially advance one world serially. Later parallelize groups only after proving they share no mutable response, interactions or unsynchronized global resources.

1. **Capture.** The host adapter supplies time-stamped commands and world data, plus session generation, rig and plan revision, expected accepted tick and world revision. Reject duplicate or stale work before writing.
2. **Reserve.** Acquire exclusive scratch, trial state and required publication capacity. A worker may own several sequential groups, but only one worker may mutate a given group.
3. **Evaluate.** Read accepted state 41 and write candidate state 42. Repeated contact guesses and nonlinear iterations reconstruct irreversible history from the same accepted baseline. A numerical retry cannot age muscles, stretch a plastic element permanently or issue a second impact.
4. **Check.** Test finite values, constraint error, contact signs, friction, effort, time coverage and all required output capacities. A failure retains 41. No candidate event reaches gameplay.
5. **Commit.** The session owner installs 42 and the corresponding event records once. A single accepted identity binds the state, observations and event batch. Finish this before allowing a reader to treat the tick as complete.
6. **Publish.** Expose a sealed pose or copied result. The display may interpolate two accepted poses. Display sampling and repeated animation-graph evaluation cannot advance the world.
7. **Retire.** Return unused input and work storage. Reclaim pose slots only when all authorized consumers have released them.

This is a logical transaction, not a claim that moving several buffers is a single machine instruction. Start with a single writer and explicit synchronization. See [step acceptance](46-coupled-step.md) and [the numerical arm example](47-arm-step.md).

**If the host owns the response**, store the pending command identity and expected interval before dispatch. Reconcile against the host's actual observation and acknowledgement. A lost acknowledgement does not prove the host failed to apply the impulse. Rolling back local buffers cannot undo an external change. Keep the exchange pending and reconcile it before resending. [Engine authority transfer](29-game-hosts.md)

**If a trial is a preview**, give it a separate session or isolated checkpoint branch. A preview that is accepted numerically still needs editorial approval. Scrubbing to a frame reads a sample or reconstructs a private branch. It never advances the main character's fatigue history merely because the user moved the playhead.

## 68.6 Publication, cancellation and unload

### Readers must own their time with a result

Start with bounded, synchronized ownership transfer. A slot moves from free to exclusively writable, then to a published immutable state, then back to free after the last reader is finished. Readers must acquire a valid lease before a writer can reclaim the slot. Use one protected handoff for locating and retaining it. A separate unprotected pointer lookup followed by a later reference increment leaves a reuse race.

Visibility and lifetime are separate. Release and acquire synchronization can make completed writes visible to a reader. It does not tell the writer when the reader has finished using the storage. Even three buffers can be exhausted by a stalled consumer. For the first implementation, prefer an owned copy or a simple protected handoff. If a live thread cannot wait, use a bounded nonblocking attempt and its declared fallback. Avoid a custom lock-free queue until measurement justifies the additional proof. [C++ memory ordering](https://eel.is/c++draft/atomics.order)

Separate the latest display pose from ordered events. If display 42 is skipped, a break at 42 still matters. Include session generation, committed tick and event sequence for deduplication. A checkpoint restore or branch change creates an explicit new timeline identity. Do not replay an already delivered one-shot effect on the original timeline.

### Revision changes

An editor job holds immutable inputs and its own result destination. If the animator changes revision 42 to 43, ask the old job to stop. Keep its inputs alive until the worker exits. Before applying any returning result, compare project, take, rig, world, plan and job generation with the current request. A stale job may finish normally. It cannot overwrite the new take. A runtime plan swap occurs only at a compatible boundary with defined activation, contact and controller state.

### Host boundaries

| Host | Memory and threading rule |
|---|---|
| Standalone | The document owns the editable source. Workers receive snapshots. A completed job must be accepted by the current document before it replaces a visible result |
| Blender | Capture and apply host data through the authorized Blender execution path. The external worker owns its local copy. Exchange serialized, versioned records and identifiers. No Blender object or pointer travels to the worker. [Blender threading guidance](https://docs.blender.org/api/main/info_gotchas_threading.html) |
| Godot | Keep active scene-tree access in an allowed host context. Pass a snapshot to the solve and apply the returned pose in the appropriate phase. [Godot thread-safe APIs](https://docs.godotengine.org/en/4.6/tutorials/performance/thread_safe_apis.html) |
| Unreal | Respect game-thread and animation-worker phases. Copy the fields the worker requires and avoid arbitrary object access from evaluation. Multiple evaluations read an accepted result. [Unreal animation optimization](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-optimization-in-unreal-engine?application_version=5.6) |

When independently built binaries share an interface, exchange versioned fixed-layout records, opaque handles and caller-supplied buffers or use a matching release operation in the allocating module. State lengths, scalar formats, strides and valid lifetime explicitly. Keep C++ exceptions, standard-library ownership, allocator objects, engine types and Eigen expressions inside their own binary boundary. A local process uses a serialized protocol instead of pointers. See [Microsoft on CRT objects across DLL boundaries](https://learn.microsoft.com/en-us/cpp/c-runtime-library/potential-errors-passing-crt-objects-across-dll-boundaries?view=msvc-170).

### Teardown order

1. Stop admitting work. Mark the session as closing and invalidate its public generation.
2. Detach new host callbacks while preserving the ability to drain authorized completion work. Request cancellation and wake blocked workers.
3. Drain or cancel queued tasks. Join owned workers or wait on host-provided completion fences. Do not hold a lock or block a callback that the worker needs to finish.
4. Reconcile pending host-owned commands, release outstanding readers and retire workspaces, sessions and assets in dependency order.
5. Destroy adapter resources and only then unload the module containing their callbacks and destructors.

C++20 provides cooperative stop mechanisms. An owned joining thread can request stop and then wait during destruction. A stop request alone neither frees memory nor makes a callback safe to unload. Use an explicit shutdown phase away from the time-critical evaluation. [Joining-thread lifetime](https://en.cppreference.com/cpp/thread/jthread/~jthread) · [Stop tokens](https://en.cppreference.com/cpp/thread/stop_token)

## 68.7 Tests that should block an unsafe integration

| Exercise | Expected result |
|---|---|
| Two instances share one compiled rig. Damage a tendon on only one | The other instance and immutable revision remain unchanged |
| Two hands and a crate form a coupled group | Exactly one response owner. The shared crate receives no duplicate step or impulse |
| Force three internal solver retries | One accepted time advance, one set of fatigue changes and one event batch |
| Hold all presentation slots open for several ticks | No overwritten pose. Observed fallback matches the configured presentation policy |
| Exceed contact or reliable event capacity | No partial state or missing irreversible event becomes visible |
| Undo a revision, close a document and reuse the instance slot | Late results are discarded. Old handles do not resolve to the new object |
| Pause, seek and sample the same time repeatedly | No unexpected simulation advance or duplicate gameplay effect |
| Hot-reload or unload with work outstanding | No executing callback, active reader or destructor refers to unloaded code |
| Warm up and run the maximum supported tick | Measure allocation, deallocation, high-water memory, synchronization waits and frame-time tails |

Run memory diagnostics separately from performance tests. [MSVC AddressSanitizer](https://learn.microsoft.com/en-us/cpp/sanitizers/asan?view=msvc-170) is a useful Windows check. A separate supported Linux headless build can use [Clang ThreadSanitizer](https://clang.llvm.org/docs/ThreadSanitizer.html) for races. Neither replaces generation checks, numerical tests or deliberate overload and teardown scenarios. These are proposed tests, not executed implementation results.
