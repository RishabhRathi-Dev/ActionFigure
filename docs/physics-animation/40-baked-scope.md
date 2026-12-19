# 40 · Should the first release deliver baked animation only?

[Master design](README.md) · [Animator walkthrough](25-arm-workflow.md) · [Blender](28-blender-host.md) · [Standalone](30-standalone.md) · [Animation file](32-baked-animation.md) · [Consistency](38-consistency.md) · [Live MuJoCo](39-mujoco-everywhere.md)

**Recommendation for review. Yes for the first public deliverable if our first customer is an animator. Keep live game integration as a separate product decision.** An animator can direct a performance using muscles, springs, supports, props, damage and timing, see why a proposed motion fails, revise it and deliver ordinary bone animation. That is a complete job with its own value. A team buying a character that can recover from an unexpected shove during play has a different job. Baked clips alone cannot fulfill that requirement.

The three-workflow goal still stands. This is a proposed sequence for testing and releasing it. No release, platform, budget, benchmark or customer demand has been established.

## 40.1 Decide at which point new information stops arriving

A useful test is to ask **when the last piece of information that must change the action becomes available**.

| Last decisive fact | Earliest appropriate solution | Consequence |
|---|---|---|
| The animator chooses the load and exact time of a shoulder injury | Solve at authoring time, preview, revise and bake | One approved shot is sufficient |
| The game knows before playback whether the box is light or heavy | Choose among solved variations, each with declared starting state and limits | The selection can be live while the trajectories stay prerecorded |
| At playback the crate is a little farther away, visual contact matters and effort can be approximate | Adapt a compatible clip using a qualified host correction | Recheck grip, feet and root after the correction. The original force trace no longer certifies the changed action |
| A second player grabs the crate midway and both must share its weight | Recalculate the interacting system from the current state | This needs a live physical response or a deliberate scripted substitute |
| The second player also pulls against an arbitrary vehicle already controlled by the game | Establish one owner for that larger interaction or qualify two-way coupling | The original character-only model has too little information and authority |

**Why a single clip cannot decide.** Consider two histories identical up to time $t_c$. Just then an external player either releases a door latch or keeps it locked. Assume the same sustained effort opens the unlocked door. The desired handle positions at some later time are $p_F$ and $p_L$. For any one recorded position $p$, the triangle inequality gives

$$
\max(\lVert p-p_F\rVert,\lVert p-p_L\rVert)\ge \tfrac12\lVert p_F-p_L\rVert .
$$

Otherwise the path from $p_F$ to $p_L$ through $p$ would be shorter than their direct distance. If the handle paths differ by 10 cm at that instant, one outcome misses by at least 5 cm. Increasing sample density cannot change that bound. Selecting a different take based on a latch signal removes the single-trajectory assumption. It still needs a transition that starts from the actual hand state, with a compatible door velocity, grip and support. The [coupled impact example](38-consistency.md) shows why momentum matters during such a transition.

## 40.2 Separate the editable project, the approved take and the delivery file

[Chapter 42](42-continuity.md) tests whether each record would remain useful without the original physics dependency.

| Record | Required information | How to revise it |
|---|---|---|
| Editable project | Source hierarchy and binding, physical skeleton, reference pose, actuators, props, collision and environment, authored keys, curves, allowed compensations and events | Edit intent or capabilities. Recalculate affected history from a valid earlier state |
| Accepted take | Physical model and solver revision, time base, solved motion, support and contact events, efforts, histories, diagnostics, approvals and any artistic overrides | Preserve for comparison with later work. A changed input creates a new candidate |
| Playback output | Target bone hierarchy or binding information as the format needs, local transforms, clip timing, selected root travel and any required scale channels | Evaluate the received animation. A manual change creates a derived animation whose physical evidence requires re-evaluation |

Only the last item is required by the receiving game. The artist retains the first two. No mesh, diagnostic database, physics plug-in, sidecar or licence to a separate playback runtime should be necessary for an approved skeleton-only clip on a compatible rig. The hierarchy can still be required by the exchange format. See [the glTF specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html), [Epic's skeleton-only FBX guidance](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) and [chapter 32](32-baked-animation.md).

**What happens to the door?** The clip contains the character's bone transforms. It cannot move a separate door actor on its own. During approval, retain the door's solved motion as a reference. For a synchronized shot, the animator can separately transfer an approved matching prop track if the destination supports it, or the level must supply that same door motion. A prop intentionally present as a bone can be baked into a compatible skeleton. A required second prop file would violate a promise that a single character file recreates the entire scene. Promise the character take, and state the external staging it assumes.

**What about breakage and clothing?** A weakened shoulder, yielding strap or loose cloth bone can leave a visible trace on a fixed skeleton. Its failure law and remaining capacity stay in the project. A fracture producing two independent fragments needs existing animatable segment transforms or a different delivery plan. Skin weights still connect vertices to bones. Transform keys cannot create new surface topology, tear a mesh or invent missing joints. For fixed-topology delivery, prepare compliant segments, check which translations the importer preserves, or flag the shot as outside the supported profile. [Physical rig](13-rig.md) · [Condition and failure](16-condition.md) · [File constraints](32-baked-animation.md).

## 40.3 A complete first experience from the animator's chair

1. **Bring the rig into the standalone editor or select it in Blender.** A model supplies a visual skin if available. A bare skeleton is sufficient for motion work after defining segment properties, pivots, limits and collision proxies. Inspect the real lengths and neutral orientations before accepting a preset. Skin weights do not supply inertia.
2. **Direct the hand.** Use the [loaded-arm baseline](25-arm-workflow.md). At 60 fps set the level grip at $(0.35,1.10)$ m at frame 0 and $(0.55,1.40)$ m at frame 60 in the forward–up plane. Keep the grip at B through frame 90. Assign the 1 kg payload and fix the shoulder for the first comparison. Choose an elbow branch and the slow-start, slow-finish curve.
3. **Examine the proposal.** Compare desired hand position with the calculated pose and required elbow and shoulder torques. Inspect the actual forward response under limits. Keep the physical miss visible. An artist may approve a miss, add support or explicitly choose an assisted performance.
4. **Revise one cause.** At frame 72 take the positive shoulder cable to 90% retained strength. Keep the opposing 10 N preload first, then compare a version that may relax it. Inspect both takes at the same time. The available shoulder moment and required moment explain why one begins to sag. The movement after onset requires an actual forward solve. [Chapter 38](38-consistency.md) gives the static threshold.
5. **Scrub and approve.** Scrubbing a cached take is ordinary playback. Editing the earlier load invalidates affected later contact and condition history. Recompute from before the first affected point, or replan earlier still if a future goal affected the approach. Mark stale results. Keep the previous approved take available.
6. **Bake and inspect.** For a 60 Hz output over 1.5 s, there are 90 intervals and 91 inclusive sample instants before reduction. Use the solved bone poses, including any accepted sag. Preserve root policy and grip timing. Compare the received motion between keys as well as on keys. [Chapter 31](31-validation.md) separates the effects of the physical solve, file reconstruction and host evaluation.

This scope permits a responsive preview and offline refinement using the same MuJoCo model. A preview that uses cheaper settings must show when the approved solve changes. Fast cached playback, interactive re-solving and live gameplay under a hard frame budget are three distinct claims. Only the first is inherent to replaying an existing take.

## 40.4 Which edits preserve the original physical explanation?

**Changing the playback speed.** Write the same smooth joint path as $q(s)$ with $s=t/T$. Then $\dot q=q'(s)/T$ and $\ddot q=q''(s)/T^2$. In the [ideal gravity-loaded arm](14-arm.md) with no friction, damping or changing contacts, inertial and quadratic velocity terms scale with $1/T^2$. Gravity depends on the pose. At fixed progress, using $T_0$ as the original duration,

$$
\tau(T)=\tau_g+\left(\frac{T_0}{T}\right)^2\bigl(\tau(T_0)-\tau_g\bigr).
$$

This follows by the chain rule applied to [time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/) and [multibody dynamics](https://underactuated.mit.edu/multibody.html). At one quarter of the reach, the elbow needs approximately $5.80281$ N m against gravity and $0.87481$ N m of dynamic effort for a one-second duration. Halving the duration raises the total from $6.67762$ to roughly $9.302$ N m, above the illustrative 8 N m limit. A clip at double speed can display the same path perfectly while violating the original actuator limit. Damping, activation delays, wind and impacts require their own recalculation.

**Moving the whole scene.** A common constant translation of the entire isolated scene in uniform gravity preserves relative geometry and accelerations. A common constant rotation about the gravity direction also preserves this comparison if all directional inputs, supports and environment rotate consistently. Moving only the character, scaling lengths without updating mass or tilting the terrain changes physical conditions. Recheck the task.

**Blending and warping.** A static average of two poses need not satisfy either grip constraint. Even for a scalar position blend $p=(1-w)p_1+wp_2$, differentiation twice gives

$$
\ddot p=(1-w)\ddot p_1+w\ddot p_2+2\dot w(\dot p_2-\dot p_1)+\ddot w(p_2-p_1).
$$

The two extra terms can require large accelerations in a quick transition. In an illustrative one-dimensional blend between two stationary targets 0.10 m apart over 0.10 s, choose $w=3s^2-2s^3$, $s=t/0.10$. Just inside the start, $\ddot w=6/(0.10)^2$ and the extra acceleration approaches 60 m/s². A 1 kg point mass alone would need 60 N along that axis absent other forces. Both stationary source poses require zero net force along it. This example concerns Cartesian positions. Joint rotations and skinning have additional geometry. Review the actual evaluated movement after [Godot blending](https://docs.godotengine.org/en/4.6/tutorials/animation/animation_tree.html) or [Unreal Motion Warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-warping-in-unreal-engine?application_version=5.6).

## 40.5 What the first release would support

These are proposed acceptance targets. The fact that a host documents an import facility does not establish successful transfer of an ActionFigure take.

| Destination | First delivery to qualify | Required receiving test |
|---|---|---|
| Standalone | Open one specified model or bare-skeleton profile, solve and revise, save the editable project and export an animation-only file | Reopen the project, change the load, solve again. Import both takes into a clean destination without the editor installed |
| Blender 4.5 LTS | Plug-in using the shared authoring worker. A new reusable Action on the compatible rig | Preserve the source Action. Evaluate final bones with the intended layers once, disable the plug-in, reopen and compare. [Blender Bake Action](https://docs.blender.org/manual/en/4.5/editors/nla/editing/strip.html) illustrates how final constrained motion can become keys |
| Godot 4.6 | A GLB containing the intended hierarchy and tracks, imported as an Animation Library | Check whether nodes bind as bones, paths and rests match, and resampling, trimming or track removal changes the result. Test motion extraction separately. [Import options](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/import_configuration.html) · [Skeleton import](https://docs.godotengine.org/en/4.6/classes/class_resourceimporterscene.html) · [AnimationMixer](https://docs.godotengine.org/en/4.6/classes/class_animationmixer.html) |
| Unreal Engine 5.6 | Animation-only FBX targeting an existing compatible Skeleton, yielding an Animation Sequence | Disable mesh import. Inspect sampled and compressed animation plus actual character movement. Walking and falling can ignore vertical root motion, so test a jump under the intended movement mode. [FBX pipeline](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.6) · [Root motion](https://dev.epicgames.com/documentation/en-us/unreal-engine/root-motion-in-unreal-engine?application_version=5.6) |

**Where to draw the first rig boundary.** Start with compatible rest frames, a stable hierarchy and no unrepresentable shear or newly created bones. Test a fixed-base arm for analytical checks, then a full-body human carrying a prop and a quadruped with authored footfalls on known terrain. Use an artist-directed support schedule before promising arbitrary autonomous locomotion. These cases exercise different risks. The first checks effort and timing, the second checks root and prop alignment, the third catches humanoid assumptions. Each can pass or fail independently.

**What to defer.** Two public game-runtime plug-ins, host-native drive calibration, arbitrary dynamic world transfer, network prediction, broad device support and autonomous responses to unknown actors are separate deliverables. Preserve the original [live requirements](29-game-hosts.md) and [test cases](35-runtime-choice.md). The games in the first release would be playback destinations. A game running a clip at 60 fps has yet to demonstrate a single live physical decision.

## 40.6 What is saved and what is still difficult?

| Choice | Strongest benefit | Cost or limitation | Choose it when |
|---|---|---|---|
| Permanent baked-only product | Concentrate on authoring, iteration quality and reliable delivery | Gives up the earlier live engine objective. Dynamic reactions must come from another system | Buyers consistently need finished shots and clips and would obtain little value from physical reactions during play |
| **Baked first, retain a path to live** | One physical reference and one approved performance for all consumers. Test the creative workflow early | Live latency, streaming and packaging risks remain unresolved | The first user is the animator and future game-runtime value is plausible |
| Baked delivery plus a contained live research trial | Early evidence on the most uncertain physical boundary without committing to general game support | Requires a representative level, controller, platform measurements and debugging inside a game | A prospective buyer's decision depends on interruptible motion |
| Live game integrations from the first release | Tests actual player intervention, ownership and feedback immediately | Game scheduling, world changes, packaging, recovery and platform support become release conditions | Unexpected interaction is the product's first indispensable capability |

**The remaining engineering work is substantial.** Baking eliminates a runtime dependency for the recipient. It does not solve automatic rig interpretation, physical parameter selection, contact planning, grip stability, plausible muscle limits, inverse and forward consistency, meaningful failure explanations, checkpoint invalidation, high-quality curve reduction or robust import. A take that needs hours of manual repair has failed the authoring objective even if it plays without a plug-in.

**A concrete limit on variants.** Suppose direction uses four approach angles, three payload classes, two lead limbs, three levels of fatigue and two grip types. The full Cartesian product has $4\times3\times2\times3\times2=144$ combinations before different poses or interruption times. This is a count for invented categories, not an estimate of actual clip demand. Some combinations are impossible, others can share motion. A small library is attractive if the production can select a representative take before the action. If the important variable is a continuously changing shared load, enumerating approximately matching clips may consume more effort than a bounded live controller.

**What differentiates the authoring tool?** [Cascadeur's AutoPhysics](https://cascadeur.com/help/tools/autophysics) and [Ragdoll's Blender manikin workflow](https://learn.ragdolldynamics.com/tutorials/manikin_ragdoll_blender/) are relevant alternatives for physical corrections and directed skeletal simulation. [Houdini's ragdoll workflow](https://www.sidefx.com/docs/houdini/crowds/ragdoll.html) also illustrates combinations of animated and simulated motion. File export alone is a weak reason to switch. The proposition worth testing is whether an artist can diagnose *why* a shot fails under a specified load, compare permissible changes and keep the selected performance through import. These sources establish comparable workflows. Only a study with intended users can establish preference or willingness to pay.

### A decision experiment with animators and gameplay teams

Give the same calibrated rig and reference shot to artists using their existing tools and the proposed workflow. Counterbalance trial order and give comparable training. Request a late change in weight, a timing revision, a weakening event and a destination import. Include a fresh rig to expose setup cost. Record preparation time, time to an accepted revision, rejected takes, manual contact repairs, ability to explain the failure and visible errors in a blind review. Ask a gameplay team which changes had to be known only after playback started. Compare these results with [market research](08-market.md) and [production workflow alternatives](24-workflows.md).

Set acceptance criteria with the intended production before the trial. If the largest cost is rig setup, improve import and templates. If a convincing shot regularly fails after compression, improve the delivery route. If the team must repeatedly invent clips for unexpected player actions, the missing capability is likely live interaction. No revenue, cost saving or schedule follows from a feature comparison alone.

## 40.7 Keep the live option without paying for every integration now

Keep the [hexagonal design](26-architecture.md) with a small number of real boundaries. The physical core receives time-stamped direction, a physical scene and state. It can advance causally, return an accepted state and expose the observations the controller used. Offline authoring may additionally examine future keys, optimize a whole interval and retry. Host adapters translate inputs and consume results. A clip writer is one way of consuming the accepted states.

These separations matter even for a pure authoring tool. They allow a headless comparison against Blender, revision of an earlier key, replay of a failure and file testing without running a game. Preserve them now. Do not require multiple dynamics backends, rollback networking or every host's collision interface to prove the first take.

**A useful early live experiment** would put a person, a door, its latch and the relevant supports in one MuJoCo calculation inside one game host. At an undisclosed time change the latch, then repeat with an external push or loss of strength. Withhold future events from the controller. Compare to a second take with exactly the same initial state and input history until the intervention. Check for matching pre-event motion, timely divergence afterwards, momentum and effort consistent with the disturbance, a valid recovery or a reported failure and no double application of root motion. Repeat in the second host before claiming cross-engine live support. [Chapter 39](39-mujoco-everywhere.md) covers placement, and [chapter 38](38-consistency.md) covers what to measure.

| Review point | Evidence required to advance | If the evidence fails |
|---|---|---|
| Physical authoring | [Analytical arm](14-arm.md), held and released prop, loss of strength and replay agree with their stated tests | Repair the model and observations before expanding delivery |
| Artist value | A user directs and revises the take with acceptable effort and can distinguish requested from achieved motion | Improve the workflow before widening platform scope |
| Baked delivery | Blender Action, Godot and Unreal imports pass the declared joint, marker, timing, root, contact and clean-machine tests independently | Qualify only passing routes. Keep failures visible |
| Live demand | An identified action needs decisions during play that clip selection or accepted corrections cannot provide | Retain the authoring focus |
| Shared live MuJoCo | A contained interaction meets time, interruption, recovery, packaging and ownership tests in the intended hosts | Identify whether the failure concerns the model, speed, host boundary or destination platform |
| Additional dynamics backend | A necessary action must share an existing host world, and the alternative passes physical and behavioural tests for that scope | Limit that action or revisit the architecture. Avoid claiming equivalent behaviour |

**Bottom line.** For the animator-first product, evaluate one MuJoCo authoring implementation, keep Blender and standalone editable, and deliver baked skeletal motion to the games. If the first customer instead needs the live hand to react when a player jams the door, make that demonstration a condition of the product decision. No amount of polish on a prerecorded door opening answers that question.
