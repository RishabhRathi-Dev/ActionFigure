# 31 · How to prove a host or delivery route works

[Master design](README.md) · [Review tests](22-review.md) · [Architecture](26-architecture.md) · [Solver](27-solver.md) · [Blender](28-blender-host.md) · [Godot and Unreal](29-game-hosts.md) · [Standalone](30-standalone.md) · [Solver selection trials](36-solver-trials.md)

For a comparison across solvers or hosts, follow [chapter 38](38-consistency.md) from the unmodified reference to the evaluated rig. The [first release proposal](40-baked-scope.md) requires the receiving tests even where the game never runs the simulation.

**Current assessment.** Published documentation supports several plausible integration routes. Analytical examples tell us what should happen under specified assumptions. No ActionFigure runtime or output file has been tested inside a receiving application. The following is a proposed qualification plan. Every numerical threshold explicitly proposed here is a review choice for an example, open to revision by production.

The important distinction is between **verification** of the intended equations, **validation** of a model for its intended use, **fidelity** of an exchanged result and **usability** of the workflow. [NASA's verification](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/verassess.html) and [validation](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/valassess.html) materials discuss the first two in computational fluid dynamics. The same distinction helps here. A correct solution to an invented arm model cannot establish human injury thresholds. A correct file can still look wrong in a particular game.

## 31.1 State the narrowest claim first

The three product requirements need separate demonstrations. **Engine integration** passes only with real-time responses to unannounced gameplay changes in each targeted engine. **Blender integration** passes when an animator can direct and bake an Action through the plug-in. Live Blender preview is an optional additional test. **Standalone** passes when a model or bare skeleton can be animated and the resulting [skeletal clip](32-baked-animation.md) plays on a compatible rig without the solver.

| Claim under examination | Minimum evidence | What a pass would leave open |
|---|---|---|
| Independent application | On a machine with none of the three hosts installed, open a declared input, direct or revise the action, solve, save, reopen and export | Whether a recipient reconstructs the intended movement |
| Recorded performance | Compare reconstructed output at keys, intermediate times and events in a named receiver with the approved evaluation | Re-editing, muscle capacity, state restoration and response to a player |
| Editable physical action | Change one target, timing law, actuator capacity and grip in separate takes. Verify what changed, what was retained and what became infeasible | Real-time cost and host interaction |
| Continuation | Transfer both sides of an event, change the world immediately, then audit momentum, work, condition and event ordering | Arbitrary interaction in another backend or multiplayer |
| Live host response | Apply known disturbances in a packaged game, observe contact and timing and meet a declared resource budget | Other hardware, character counts and network modes |
| Credible acting | Animator review of weight, intention, follow-through, timing and edit cost, compared against the existing workflow | Biomechanical validity, market size and demand |

Publish a claim with the exact source, destination, asset class, version, execution mode, tested tolerances and known omissions. “The tested arm clip preserves its grip and release within the stated limits on this importer” is a useful possible outcome. “Supports any rig in every engine” cannot follow from that evidence.

## 31.2 Freeze a common test scene

Use small diagnostic scenes before evaluating the combined performance. Save each as an independent, versioned input with no dependency on the original artist's workstation. The following is a proposed test selection drawn from the earlier derivations.

| Scene | Reference or invariant | Deliberate change that must be detected |
|---|---|---|
| [Frame calibration](29-game-hosts.md) | Known 30 cm upper arm, 10 cm grip offset, marker 5 cm left, rotating and translated parent | Swap left and right, confuse the bone head and centre, or move both armature and root |
| [Loaded hold](14-arm.md) | Final joint demands about 13.325, 4.801 and 1.177 N m with fixed shoulder and 1 kg load | Remove the payload mass while leaving its mesh visible. Shoulder demand should fall by $9.81(0.55)=5.3955$ N m at B |
| [Timing](25-arm-workflow.md) | At 40 intervals the two chosen progress curves require peak elbow torque near 7.903 and 8.780 N m | Replace one curve with the other while leaving endpoints untouched |
| [Capacity](25-arm-workflow.md) | Frame 72 at 60 fps leaves a 13.0 N m net shoulder limit and 0.32525 N m shortage | Scale the entire 14.5 N m net torque by 90% instead. This incorrect treatment gives 13.05 N m |
| [Latched door](20-graphs.md) | 30 N request, 20 N single-hand ideal bound after frame 84, 24 N s requested and 21.5 N s ideal total with compensation | Drop the capacity key or round it to a 24 fps frame. Observe force and impulse even when geometry stays fixed |
| [Open door](23-interchange.md) | At the specified instant, 20 N produces 1.667 rad/s² under the isolated assumptions | Preserve an old 30 N force after the change. The acceleration becomes 3 rad/s² |
| [Oscillator](27-solver.md) | Measure energy and phase against the undamped analytical solution | Use a stable but excessively dissipative step and detect lost bounce |
| [Two-body capture](27-solver.md) | At 1 m/s the isolated pair leaves at 0.25 m/s each, losing 0.75 J | Duplicate the internal impulse. Total momentum still passes while relative motion fails |
| [Spinning tool](10-case-study.md) | One full turn, correct grip trajectory, corner clearance and release speed | Store only endpoint rotations. Visual agreement at release and catch conceals missing spin |
| [Yield and fracture](16-condition.md) | Two identical 10 mm extensions produce 50 or 200 N after different histories | Restore pose without permanent stretch. Break once, seek and resume. Check fragment momentum and event count |
| [Walking and crawling](17-locomotion.md) | Feet or paws obey planned contacts, support and load limits in the stated reduced models | Let a receiver move the root twice or drop a supporting limb at reduced detail |
| [Wind and secondary motion](05-forces-props.md) | Aerodynamic load follows the chosen area and relative wind. Compare [cape mass](13-rig.md) across two resolutions | Confuse an air velocity with an acceleration, or duplicate a force already applied by the host |

The expected numbers apply only to the matching model and initial state. Use the reduced arm to verify reference torque, then the forward simulation to measure how closely it tracks. An engine with compliant contacts should have a profile specifying its own accepted penetration and reaction history. Do not silently adjust mass, leverage or friction to make unlike models produce the same number.

## 31.3 Measure the full path from direction to delivery

At each aligned physical time store the desired feature $H_d$, the calculated reference $H_r$, the realized feature $H_s$, the reconstructed exported feature $H_f$ and the final received feature $H_h$. Use a common world frame and the actual deformed or attached marker appropriate to the task. All quantities must belong to the same take or to explicitly compared alternatives.

$$
H_h-H_d=(H_r-H_d)+(H_s-H_r)+(H_f-H_s)+(H_h-H_f).
$$

The identity follows by adding and subtracting adjacent records. These differences isolate a planning compromise, physical tracking error, file conversion error and recipient evaluation error respectively. The triangle inequality gives a conservative sum of stage error magnitudes. Errors can cancel. The final displacement alone cannot identify the failed stage.

**Example.** In the weakened take the hand physically sags 20 mm. Suppose the exported file preserves that motion exactly and a host IK constraint pulls it back to the original target. The final task error is zero while the recipient has displaced the recorded performance by 20 mm. The result should fail the physical playback comparison. The original simulation may have succeeded at its job of exposing the shortage.

For a live game that changes the environment there is no expectation of matching the old $H_s$ after the intervention. Reconstruct the changed inputs in a reference comparison where possible. Otherwise compare a physical invariant, event timing, allowed reactions, recovery and the resulting task error under the **new** conditions.

### What to compute

| Quantity | Measurement | Typical trap |
|---|---|---|
| Position | Maximum world error and time-weighted RMS error on a common grid, plus event-side and contact samples | Averaging hides momentary grip separation. Extra samples in one region can bias an unweighted mean |
| Orientation | For normalized rotations represented by quaternions $q_1,q_2$, principal error $2\arccos(\min(1,\lvert q_1^\mathsf T q_2\rvert))$ in radians | Antipodal representations denote one orientation. This metric alone misses whole turns |
| Spin history | Continuous rotation increments along the intended axis, direction, angular speed and a noncentral marker | A full turn between samples can be invisible. Require adequate samples or explicit winding |
| Contact | Signed separation, accumulated slip relative to the contacted material point, penetration, start and end times | A moving support can have zero relative slip at high world speed |
| Reaction | Signed impulse on a named participant over the same interval, angular impulse about a common fixed point and force averaged over declared windows | A reported impulse divided by a display interval can misstate both active-time mean and peak force |
| Effort and condition | Maximum demand, delivered effort, time at limit, capacity, irreversible state and event order | Correct motion can be supplied by an unintended constraint |
| Physical consistency | Momentum change minus external impulse, kinetic and potential changes, work, modeled losses and unresolved residual | An internal impulse duplicated on both sides can conserve momentum |
| Performance | Actual time per layer, age of inputs and output, missed deadlines, memory and quality at degradation | A responsive viewport can be drawing an old result |

The orientation expression follows by taking the scalar part of the relative unit quaternion, equal up to sign to the cosine of half the principal angle. See [SciPy on the quaternion double cover](https://docs.scipy.org/doc/scipy/reference/generated/scipy.spatial.transform.Rotation.from_quat.html). For rotational and translational momentum use [chapter 1](01-mechanics.md). Compare energies for the same set of bodies and account for work by any prescribed boundaries.

## 31.4 Derive an error budget from the shot

Pick tolerances from the action that must remain visible or physically viable. Keep editorial timing, display interpolation and physical event location separate.

**Grip precision.** Suppose the production permits 2 mm total marker displacement from the delivered reference. Allocate 0.5 mm to solver output sampling, 0.5 mm to document-to-file reconstruction, 0.5 mm to the receiver and 0.5 mm to registration or retargeting. These are illustrative allowances for aligned samples. The additive argument is conservative and does not cover between-sample error without a bound or further measurements. Define the reference first. For a recorded failure, the reference is the accepted sagging hand.

**Touch timing.** With a locally constant approach speed of 4 m/s and a separate 2 mm position allowance entirely available for timing error, the largest timing miss is $0.002/4=0.0005$ s, or 0.5 ms. A 240 Hz interval is 4.17 ms. Ticking faster than display alone does not meet the requirement. Locate the event within the interval, estimate the remaining error and preserve its time.

**Door impulse.** If the isolated 10 N drop has a 0.02 N s impulse allowance, then a timing shift of at most $0.02/10=0.002$ s uses the entire allowance. The [frame-34 rounding case](23-interchange.md) adds about 0.1667 N s and fails. This comparison assumes the same instantaneous force transition and no other error. A compliant arm needs its own measured response window.

**Incoming speed.** The [arm interpolation analysis](30-standalone.md) gives 0.4672 mm maximum *tested midpoint* error for 24 intervals over the one-second reach. Yet the instantaneous incoming speed at the end is 5.875 mm/s. A chosen 0.5 mm position and 1 mm/s speed test would reject this clip on speed. At 60 intervals the computed incoming speed is about 0.977 mm/s, before host compression or simplification. Keep some reserve for the actual delivery steps.

## 31.5 Separate solver convergence from adapter error

Start from identical physical data. Vary one factor at a time, then selected combinations. For a smooth observable $y$ at the same physical time, three runs at $h,h/2,h/4$ can estimate observed order if $y_h=y_*+Ch^p$ plus smaller terms. Subtract adjacent runs to obtain

$$
p_{\rm obs}\approx\log_2\frac{\|y_h-y_{h/2}\|}{\|y_{h/2}-y_{h/4}\|}.
$$

This requires nonzero resolvable differences and a dominant error term. It can be meaningless across a change of contact mode, an altered foot choice, a failed optimization or a discontinuity. The derivation is the usual refinement argument, related to [NASA's convergence discussion](https://www.grc.nasa.gov/WWW/wind/valid/tutorial/spatconv.html).

For the semi-implicit gravity-only throw in [chapter 3](03-simulation.md), vertical error magnitude after 1 s is $g h/2$ when the endpoint is a step boundary. At 120, 240 and 480 Hz the errors are 40.875, 20.4375 and 10.21875 mm. Adjacent differences have ratio two, giving observed order one. This says nothing about how well a 24 fps file reconstructs the subsequent motion.

| Hold constant | Change | Diagnosis |
|---|---|---|
| Identical model, controller and smooth external forces | Dynamics step | Integration error and high-frequency response |
| Step and reference | Iteration limits, solver tolerance and precision | Algebraic convergence, sensitivity to redundant contacts and saturation |
| Integrator and timing | Proxy tessellation, witness points, margins and contact law | Whether geometry or constitutive assumptions dominate |
| Accepted physical history | Export density, curve simplification and receiver settings | Motion lost in delivery |
| Authoritative inputs and ticks | Display rate, editor seeking and number of evaluations per frame | Hidden display-clock dependence |
| Same disturbance and starting state | Boundary delay, exchange order and rollback availability | Artificial work and feedback lag |
| Same project and settings | Backend, device, compiler settings or thread count | What reproducibility claim survives the change |

At discontinuities compare first-event time, mode order, incoming and outgoing states, impulse and integrated work on a common window. Report extra or missing events even if the post-event pose is close.

## 31.6 Test the four ways to run the same action

### Standalone without any host

Run twice, once with a skinned character and once with its bare skeleton. Use a prop with a known scale and mass in the authoring scene. Direct the reach, save the new project, close it, relocate its approved dependencies, reopen and produce the same selected take through the editor and unattended route. Export the single baked skeletal file, omit the mesh and companion, and play it on an existing compatible character with ActionFigure unavailable. Reopen the file with an independent reader and inspect the hierarchy and marker samples. The [Khronos validator](https://github.com/KhronosGroup/glTF-Validator) is useful for structural checks. Repeat with a missing texture, an unresolved load-bearing marker, an unknown required feature and an incompatible physical companion. The result should state exactly whether the take can still be edited, played or continued.

### Blender 4.5 LTS

Capture the evaluated arm under a rotated parent with a nontrivial wrist offset. Compare the result before and after constraints, with multiple Action slots, at subframes, during an NLA time change and on a fresh reopen. Check that the bake creates distinct data, the old take survives, undo restores its inputs, and a revised target rejects an outstanding older result. Compare viewport, background evaluation and rendered motion. [Chapter 28](28-blender-host.md) identifies host-specific hazards. Blender's [dependency graph documentation](https://docs.blender.org/api/4.5/bpy.types.Depsgraph.html) is the basis for testing evaluated state.

### Godot 4.6

Test [glTF or GLB import](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/available_formats.html) in a clean project before adding live modifiers. Measure the final grip after root extraction, animation blending, skeleton modification and display interpolation. Then change the prop mass and the time of a door event under a named physics backend. Confirm that an unsupported soft limit is reported, a missing runtime component cannot create an apparently successful live take, and the same checks work in the exported game. See [backend differences](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html).

### Unreal Engine 5.6

Test a skeletal clip through the [documented FBX path](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) with a separately synchronized prop. Inspect the Actor, movement component, skeletal mesh, hand socket and physical body independently. Repeat while changing root-motion policy, animation detail level, physics substeps and render load. Branch to live control at the door. Verify native libraries, playable data and measured results in the packaged game. [Chapter 29](29-game-hosts.md) defines the proposed phase boundaries.

**Test substitution.** Use one recorded-world scene as a common input in all four environments with the same reference profile. Remove host physics from that comparison where it would duplicate the chosen response. Then run separate host-owned trials. Divergence in the first group points toward conversion, clocks, scheduling or configuration. Divergence in the second may also come from legitimately different contact laws.

## 31.7 What “real time” would have to mean

Specify device, operating system, build, numerical precision, host, backend, threading settings, active bodies, joint degrees of freedom, actuator count, contact rows, active characters, collision complexity, planner horizon, output latency and competing rendering work. An average frame rate without this context cannot establish suitability.

For a **hypothetical** 60 Hz display, each nominal interval is 16.667 ms. Suppose the studio reserves 11 ms for the remainder of the critical path and 1 ms of contingency. That leaves about 4.667 ms for the additional serial work. At four dynamics substeps, 0.6 ms total integration overhead outside the solver and 1.0 ms total planning and control, the residual allowance is $(4.667-0.6-1.0)/4\approx0.767$ ms per dynamics substep for the whole scene. These allocations have yet to be measured. They differ from the broader illustrative budget in [chapter 18](18-realtime.md).

| Workload | What it isolates | Evidence to record |
|---|---|---|
| Single rigid prop, empty world | Basic stepping, clock and conversion overhead | Cold start, steady state, release and readback |
| Loaded arm, then two-hand closed loop | Actuation, constraints, loss of rank and repeated target edits | Iterations, maximum error, plan age, failed solves and quality after changes |
| One human, then one quadruped | Support choices and full-body coupling | Foot slip, contact error, plan deadline, recovery and frame time |
| Several independent characters, then a shared platform | Parallel work versus coupling | Wall time, queue delays, worst interaction frame and time per coupled group |
| Cloth, dense collision and sudden fracture | Contact growth, secondary motion and topology changes | Peak memory, maximum step time, missed events and degradation decisions |
| Large project, rapid editor revisions | Data transfer, cancellation, rebuild and preview | Time to first trustworthy preview, total solve, export, memory and stale results rejected |

Measure cold and warm runs, distributions including median and 95th and 99th percentiles, actual worst observed time, missed-deadline fraction and event-specific spikes. State sample count and duration. Measure end-to-end latency as well as throughput. Overlapped CPU and GPU work requires a dependency timeline. Adding their separate durations or separate 99th percentiles does not produce the frame's 99th percentile. [Godot's profiler](https://docs.godotengine.org/en/4.6/tutorials/scripting/debug/the_profiler.html), [native profiling guidance](https://docs.godotengine.org/en/4.6/engine_details/development/profiling/index.html) and [Epic's Timing Insights](https://dev.epicgames.com/documentation/en-us/unreal-engine/timing-insights-in-unreal-engine) are starting points. Record the profiling configuration and overhead.

**Scaling policy to evaluate.** First parallelize independent worlds, alternate takes and disconnected physical groups. Test acceleration on the GPU where batches are large enough, including upload, readback and synchronization. A single latency-sensitive hand interaction may have little parallel work. Reduce discretionary plans and decorative simulation before sacrificing contact evidence or silently changing body mass. Re-evaluate the same quality tests at every lower detail setting.

## 31.8 Recovery and reproducibility

A repeatable editorial take, a saved game and synchronized play impose different obligations. Explicitly choose between reproducible playback samples, matching physical quantities within tolerance and bitwise replay on a specified configuration. The last requires backend-specific evidence. [MuJoCo's reproducibility discussion](https://mujoco.readthedocs.io/en/3.3.6/computation/) illustrates why solver history matters.

- **Restart before and after frame 84.** Both should consume the event exactly once and give the same subsequent state within the declared scope. A duplicate event must not halve an already halved capacity a second time.
- **Interrupt during a release.** Test loss of confirmation between the response owner and the display. Determine which command took effect before retrying. Compare first-step velocities and the number of gameplay events.
- **Invalidate a late result.** Edit the force curve while a range solve is running, undo the edit, then revise the rig. Confirm that neither the old rig nor an obsolete take becomes current by arriving last.
- **Vary step scheduling.** Repeat at different display rates with the same physical inputs. A view-only pause, redraw or reverse scrub must leave physical history unchanged.
- **Remove a runtime dependency.** Start without the companion, with an unsupported version and with a deliberately altered binding. Permit only those operations still supported. Report the specific mismatch.
- **Defer networking claims.** If later required, repeat with delayed corrections, lost inputs, synchronized checkpoints, replayed state changes, ownership migration and suppressed duplicate side effects. A local repeatability result cannot certify that route.

## 31.9 Sequence the product decisions

These are evidence milestones. Real-time game integration is a primary requirement. Begin the host timing and intervention trials early alongside the Blender and standalone evaluations. A successful file exchange cannot substitute for a working live runtime.

| Milestone | Evidence needed to proceed | If the evidence fails |
|---|---|---|
| 1. Reference and independent delivery | Analytic scenes, editable arm, repeatable standalone evaluation, reopen and validated clip with quantified losses | Resolve the physical model, input or sampling gap before adding host complexity |
| 2. Blender authoring and both game playback routes | A complete authoring revision, a nondestructive bake, the same evaluated take in both recipients and a loss report | Narrow the advertised format or rig profile to the combinations that pass |
| 3. Core-owned interaction in a known scene | A player disturbance changes the result, measured work and impulse close, and the packaged target meets its budget | Keep the route offline or constrain which bodies interact |
| 4. Host-owned and hybrid continuation | Accepted handoff, observed reaction, history preserved under changed contact, tested recovery and packaging | Use one owner for longer, move the handover or declare a recorded boundary |
| 5. Extensions | Separate evidence for deformable feedback, coupled solvers, network replay, large crowds and arbitrary asset classes | Keep these as individually scoped research questions |

For each engine, require a packaged game with an unpredictable intervention, an observed response, bounded processing time on named hardware and a declared failure policy. Separately test [the optional Blender live mode](28-blender-host.md) and [the standalone animation-only profiles](32-baked-animation.md).

**Record the result for review.** Each acceptance record should name the claim, exact environment, assets, initial state and revisions, action and condition keys, contact ownership, tolerances agreed in advance, measurement method, observed values and first discrepancy, disposition, known exclusions and reproducible source material. Mark a required observation that could not be collected as **unverified**. Preserve approved failures alongside successful takes so a later change can be tested against both.

[Return to the master design](README.md) · [Research index](SOURCES.md)
