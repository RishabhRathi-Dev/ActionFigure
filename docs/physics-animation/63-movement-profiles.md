# 63 · Extracting a movement profile and directing a different action

[Master design](README.md) · [Worked transfer and source measurements](64-profile-study.md) · [Whole-body coordination](62-whole-body-performance.md) · [Rig Designer](54-rig-designer.md) · [Baked motion](32-baked-animation.md)

**The portable part of the hesitant lift is the sequence of decisions.** Try a little of the task, stop before committing, let the body continue to react, then finish decisively. The new action supplies its own path, grip, destination and permitted body mechanics.

![A skeletal lift, a plain crank turn, a human turn using the source timing and a two-link machine with adjusted timing.](figures/profile-transfer.gif)

[Watch slowly](figures/profile-slow.gif) · [Inspect the fit](figures/profile-fit.svg) · [Compare the speed limit](figures/profile-clock.svg)

The four panels align the start and arrival of each action. The source lift lasts one second. The three turns each last 1.5 seconds. The machine has no head or spine. Look at the moment when the person stops and the crank stays at 7.2°. The machine can retain that beat through the tool path alone.

This chapter specifies a proposed authoring workflow. [Chapter 64](64-profile-study.md) provides a numerical experiment with all 91 input samples, a second control take, the recovered profile, different target rigs, a failed direct transfer, revisions and a bake check. The source is a sampled reconstruction of the previously designed character. No external performance recording, trained model or working importer was used.

| Read this part | To answer |
|---|---|
| §§63.1–63.3 | What can one baked animation tell us, and how do we read it correctly? |
| §§63.4–63.6 | How do we extract timing, pose, path and coordination while preserving the original action? |
| §§63.7–63.9 | How do we apply the result to a new movement, character or body plan? |
| §§63.10–63.12 | Which tools and research approaches are appropriate, what should the animator control and how do we evaluate the result? |

## 63.1 What the artist does

Imagine an animator has already approved a nervous courier lifting a package. Later the courier reaches a machine, starts turning a handle, thinks better of it and then commits. The director wants the audience to recognize the same hesitation. A second version features a mechanical arm with no human anatomy.

1. **Select the source performance.** Choose the lift, mark the start and arrival, and keep the final presentation as a separate hold. Select the grip socket as the primary feature. Confirm whether the package or the hand defines the task.
2. **Inspect the proposed events.** The planner finds two strokes separated by a stop. It shows when the grip checked, the small amount completed and the continued movement of the head and hips. The artist names the gesture and approves the cues they care about.
3. **Choose what to keep.** Protect the first attempt at 12% of the task and the stop from 30% to 40% of the action time. Let the acceleration shape adapt. Save the pelvis, head and free-arm movement as optional tracks. Leave package mass, absolute height, shoulder position and the final half-second hold with the source shot.
4. **Choose the target.** Supply either an existing animation or a new movement brief. In this study the handle follows a 60° circular sweep with a known pivot. The grip has to stay on its pin. Choose which hand or tool controls the pin.
5. **Compare alternatives.** First show the target as supplied. Then transfer timing alone. Then add the permitted body response. On a machine, skip the unmapped human cues. Compare the reference and target at the same phase and at actual playback speed.
6. **Review the consequences.** The example machine cannot reach the final point from its initial mount. After a permitted setup change, the direct timing transfer exceeds the example crank speed limit. The editor must explain those failures separately.
7. **Approve and retain the decisions.** Save profile, target binding and shot edits independently. Bake only the selected take. A later revision to the source should never silently alter an approved delivery.

The profile is the reusable set of measured or directed relationships. The binding says how those relationships apply to a particular rig. The shot supplies the actual action and locks. A character can have several profiles, and a profile can have several bindings.

## 63.2 What one performance can and cannot establish

### Three different operations

| Operation | What should survive | What may change |
|---|---|---|
| Retarget the same lift to a taller actor | Prop trajectory, events and chosen pose features | Joint rotations, reach strategy and root placement |
| Give a crank turn the hesitation from a lift | The two efforts, relative check and selected body reaction | Path, direction, contact geometry, duration and working-arm angles |
| Give a two-link machine the same intention | The task-level beats that the tool can express | The entire body representation, available controls and speed profile |

Retargeting and style transfer can be combined. Solving one does not solve the other. [Gleicher's motion retargeting work](https://graphics.cs.wisc.edu/Papers/1998/Gle98/) addresses adaptation to different proportions under constraints. [Abdul-Massih, Yoo and Benes](https://diglib.eg.org/items/bcc3e041-4518-4e3a-bfa8-d8b663d7036b) directly study applying stylistic features across body morphologies using artist-defined groups and constrained adjustment.

### Why the problem is underdetermined

A working hypothesis for an aligned scalar feature is

$$
y(u)=b_{\mathrm{task,rig,context}}(u)+r_{\mathrm{performance}}(u)+\epsilon(u).
$$

Here $u$ is action phase, $b$ a baseline, $r$ a deviation and $\epsilon$ measurement or modelling error. For any admissible function $c$ the same observation also equals $(b+c)+(r-c)+\epsilon$. Nothing in one trace tells us which split the director intended. An actor might stop out of doubt, wait for a safety latch, follow a dialogue cue or be trying to keep a fragile load level.

There is a second ambiguity even with noiseless samples. If a trajectory is written as path $A$ evaluated on a clock $\phi$, any increasing endpoint-preserving bijection $h$ gives

$$
A(\phi(t))=(A\circ h^{-1})(h(\phi(t))).
$$

The same position sequence can be described using a different path parameter and a different clock. Choose a physically meaningful coordinate such as distance along a rail or the unwrapped angle of a crank. Mark events that establish correspondence. The distinction between timing variation and amplitude variation is also a central issue in [Chakraborty and Panaretos on functional registration and identifiability](https://arxiv.org/abs/1702.03556).

A third ambiguity concerns effort. A baked skeleton contains positions and orientations. Even if the mass model and external forces are known well enough to estimate net moments, several sets of muscle tensions can produce those moments. A set of held keys does not reveal whether the character braced, relaxed against a stop or received external help. See [§62.8](62-whole-body-performance.md) and [muscle recruitment](48-muscle-planner.md).

### Give each profile field a source

| Available material | Defensible output | Remaining uncertainty |
|---|---|---|
| One evaluated clip | Event times, positions, angular excursions, relative motions, candidate holds, observed cadence | Which aspects are personal, deliberate, caused by load or required by the action |
| One clip and a generated reference | Difference from that explicit reference | How the same actor would actually perform the action neutrally |
| Matched takes of the same actor and task | A contrast under the conditions that were matched | Whether it survives a different task, actor, load or camera |
| Several tasks and performers under comparable conditions | Typical features, variation and task-specific exceptions, with held-out evaluation | Coverage outside those examples |
| Artist approval | A creative decision that the cue should transfer | Audience interpretation and physical feasibility on the destination |

Use labels such as **Observed**, **Compared**, **Proposed**, **Approved** and **Unavailable**. A statistical association and a creative decision can coexist. Keep the observations available after approval. A 100 ms pause is measurable. Calling it hesitant is an interpretation. Making it 150 ms in the new shot is a choice.

## 63.3 Recover what the skeleton actually did

### Evaluate first, then measure

Read the hierarchy, rest frames, local axes, transform order, scale, animation channels, timestamps, interpolation rules, root trajectory and any available prop or contact tracks. Resolve the evaluated result of constraints, layers and procedural controls if that is what the artist approved. A sparse set of key times can miss an overshoot between keys. A deforming mesh vertex may move differently from a grip socket.

For an exported skeleton, obey the file's interpolation and transform semantics. The [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) describes node transforms, skinning, animation channels and interpolation. An inverse bind matrix belongs to skin deformation. It is not the animated joint's local pose. See [Rig Designer](54-rig-designer.md) and [skeletal export](32-baked-animation.md) for host conventions. A skeleton without a mesh suffices for many motion measurements. It cannot reveal every skin collision.

For rigid transforms with column vectors let $L_i(t)$ map joint $i$ into its parent's frame, and let $G_i(t)$ map it into the common world frame. Then

$$
G_i(t)=G_{\mathrm{parent}(i)}(t)L_i(t),\qquad
p_m(t)=G_i(t)\begin{bmatrix}r_m\\1\end{bmatrix}.
$$

Use the first three components of $p_m$ for a marker fixed at local offset $r_m$. The root includes the actor's world transform exactly once. If root motion was extracted into a separate track, recombine it for world contact tests. An in-place clip with no trajectory cannot establish the original world speed without additional information. See [Modern Robotics on homogeneous transformations](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-3-1-homogeneous-transformation-matrices/).

Convert to consistent metres, seconds and handedness. Preserve frame times as given, including subframes. If there is nonuniform animated scale or shear, evaluate the full affine hierarchy for positions and obtain a declared rigid-frame convention before interpreting angular velocities. A reflection is not a proper rotation. Avoid turning a mirrored left arm into a right-arm command by accident.

### Keep several frames of reference

| Frame | What it reveals | What is lost if it is the only frame |
|---|---|---|
| World or support | Travel, level holds, balance, planted landmarks | A large body translation can conceal a small local gesture |
| Root with heading removed | Local sway and limb shape while turning | World travel and contact slip |
| Parent or anatomical frame | Joint rotation, bend and relative motion | Motion inherited from the parent |
| Prop or task frame | Handle angle, grasp error and sliding along a rail | The visible path of the entire prop |
| Shot camera | Projected silhouette, apparent spacing and occlusion | Depth and reliable 3D distances |

For a root origin $p_0$ and a rotation $R_h$ containing only the selected heading, the heading-relative point is $R_h^\mathsf T(p_m-p_0)$. Keep the removed heading and translation as separate tracks. Removing all root rotation would also remove a deliberate bow or lean. A moving prop often needs two observations, its own world movement and the hand's motion relative to its socket.

### Recover angular motion without introducing artificial spins

Choose a convention for a local joint rotation $R(t)$ and use a relative rotation over each sample interval. A body-frame estimate of angular velocity is

$$
\omega_k\approx
\frac{\operatorname{Log}\!\left(R_k^\mathsf T R_{k+1}\right)^\vee}
{t_{k+1}-t_k}.
$$

The logarithm maps a relative rotation to a skew matrix and the vee operator converts that matrix to its three-vector. Compare vectors in compatible frames. Adjacent quaternion signs can be chosen consistently on a sampled continuous track since $q$ and $-q$ represent the same orientation. Respect the original sampler and any authored cubic tangents. Blindly changing individual key signs in a cubic curve can change the motion. Large turns, rotations near 180° and undersampled spins need extra samples or an unwrapped task coordinate. Two identical end orientations cannot establish how many turns occurred in between. See [Lynch and Park on exponential coordinates of rotation](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-2-3-exponential-coordinates-of-rotation-part-2-of-2/).

### Avoid extracting compression noise as a style

At uniform timestep $h$, a central velocity estimate is $(p_{k+1}-p_{k-1})/(2h)$. If each scalar position error is bounded by $\varepsilon$, the induced error in that estimate is at most $\varepsilon/h$. A central second difference can amplify the same error to $4\varepsilon/h^2$ by the triangle inequality. At 60 Hz with 0.1 mm per-coordinate uncertainty these bounds are 0.006 m/s and 1.44 m/s² respectively, before truncation error. Tiny errors in pose can dominate a reported acceleration.

Keep a raw track and a separate fitted track. Fit locally in actual timestamps for uneven samples, preserve marked contacts and compare after smoothing. Reject an invented reversal, a lost impact or a displaced pause boundary. For short events report an interval of uncertainty when the data cannot locate a precise frame. A regular pulse introduced by key reduction is poor evidence of a character's tremor. The worked study fits positions directly.

## 63.4 Extract the clock, path and event structure

### Three quantities that look similar on a simple lift

1. **Elapsed phase** $u=(t-t_A)/(t_B-t_A)$ runs from zero to one even while the hand is still.
2. **Task completion** $s$ describes the distance, angle or other measure achieved. It can stop, decrease or overshoot.
3. **Accumulated travel** adds the magnitudes of successive displacements. It stays nondecreasing even during a deliberate withdrawal.

For the original straight lift define $D=B-A$. The least-squares projection onto its line is

$$
s(t)=\frac{(H(t)-A)^\mathsf T D}{D^\mathsf TD},\qquad
r_\perp(t)=H(t)-A-s(t)D.
$$

This follows by minimizing $\|H-A-sD\|^2$ over $s$. Preserve negative progress and progress above one if the action includes anticipation or overshoot. A large perpendicular residual calls for a curved task path or an explicit transverse gesture. If $A=B$, as in a full circular turn or a wave returning to its starting point, this coordinate is undefined.

For a crank use $s=(\theta-\theta_0)/(\theta_1-\theta_0)$ with a continuous unwrapped angle. For a nonintersecting guided rail, project onto its reference centreline and use the distance along that reference divided by its length. If the line crosses itself, a nearest point can jump branches. Use ordered events and continuity with earlier samples. A free gesture with no goal may be better described by a sequence of turning points and signed directions.

### Detect a hold and a contact separately

For two markers, such as a gripper and socket, compute relative position in the moving socket's frame. With socket pose $(p_s,R_s)$ and desired local grip offset $r$, the residual is

$$
e_p(t)=R_s(t)^\mathsf T(p_g(t)-p_s(t))-r.
$$

A constant small residual and relative speed for a sustained interval suggest a maintained grasp. They do not establish force. For foot contact use distance from the actual support surface and relative motion at candidate sole markers. A rolling foot can leave its toe fixed while the heel moves. A stationary hand in the air is a hold with no support. A hand turning a crank can be moving at high world speed while maintaining contact.

Honor explicit contact annotations. Otherwise expose inferred candidates, tolerances, persistence and ambiguity. Separate entry and exit thresholds can prevent rapid flickering of a contact label. Recheck the original unfiltered samples. [Kovar, Schreiner and Gleicher on footskate cleanup](https://graphics.cs.wisc.edu/Papers/2002/KSG02/) and [Villegas et al. on contact-aware retargeting](https://arxiv.org/abs/2109.07431) motivate protecting contacts through editing. [Daniel Holden's discussion of foot locking](https://theorangeduck.com/page/inverse-kinematics-foot-locking) illustrates why velocity and height thresholds depend on the rig.

### Build an ordered description

For each action keep the active window, supporting contacts, moving parts, start, intermediate events, arrival and recovery. For each stroke record signed excursion, duration, local peak, pose at the peak, start and end speeds and whether it joins continuously or stops. A useful descriptor for the lift is

| Event | Measured or approved attribute | Possible new expression |
|---|---|---|
| Probe | First 12% of task completed in 30% of available time | A small partial turn, a paw moving towards a ledge or a short initial extension |
| Check | No further progress for 10% of action time | Hold handle angle or stop a probe in midair |
| Response during check | Other regions continue moving | Head turns, hips retreat or an allowed secondary mechanism moves |
| Commit | Complete the remaining 88% during 60% of the time | A larger second turn or a decisive extension |
| Hold after arrival | A separate half-second in the source | Use only if the new shot asks for a hold |

Preserve relations as well as numbers. “The foot must be planted before force is applied” is an event-order requirement. “The chest reaches maximum forward rate eight frames before the hand” is an offset preference. They require different treatment.

## 63.5 Compare performances without erasing the style

### Register corresponding events

If two recordings show the same action, match semantic anchors first. Let the canonical event phases be $u_k$, with corresponding source sample times $t_k$. A simple time map on a matched interval is

$$
t(u)=t_k+(t_{k+1}-t_k)\frac{u-u_k}{u_{k+1}-u_k}.
$$

The anchors must be ordered and distinct for a strictly increasing time map. Keep the time differences before resampling. Otherwise alignment can erase the very hesitation one wants to transfer. Use a monotone smooth interpolation where changes of slope would introduce an artificial velocity jump. A genuine pause has two time boundaries even though the task coordinate has one value.

If the correspondence inside two matched windows is unclear, a proposed discrete alignment uses feature distance $d(i,j)$ and the recurrence

$$
C(i,j)=d(i,j)+\min\left\{
C(i-1,j-1),\ C(i-1,j)+\lambda,\ C(i,j-1)+\lambda
\right\}.
$$

Start with zero cost at the paired origin and infinite cost at unreachable cells. The three predecessors advance both sequences or one at a time. Use a bounded search band, allowed slope and contact-order constraints. A nonnegative penalty $\lambda$ discourages excessive one-sided repetition. Set impossible event pairs to infinite cost. Backtrack from the paired end. If no valid path exists, expose the missing event. This is a dynamic time warping formulation, related to [Sakoe and Chiba's dynamic programming approach](https://doi.org/10.1109/TASSP.1978.1163055). [Kovar and Gleicher's registration curves](https://graphics.cs.wisc.edu/Papers/2003/KG03/) address timing, local frame and constraint correspondence specifically for animation.

Do not match raw elbow angles from a lift to a machine linkage. Use meaningful shared events, contact roles and task features. If there is no counterpart, leave that field unmapped. A time-warp fit can find a numerically cheap match even between unrelated events. It cannot determine that two actions mean the same thing.

### Separate timing differences from posture differences

Let $y_s(u)$ and $y_n(u)$ be expressive and comparison features after alignment in one common frame. Let $T_s,T_n$ denote the active durations. A candidate profile contains

$$
r(u)=y_s(u)-y_n(u),\qquad
\delta_k=\frac{t_{s,k}-t_{s,0}}{T_s}-
\frac{t_{n,k}-t_{n,0}}{T_n}.
$$

The first captures an aligned shape difference, the second event timing differences. For a new target with a comparable feature and body length $L_t$, one possible proposal for a length-scaled residual is

$$
y_{\mathrm{new}}(u)=y_{\mathrm{target}}(u)+
\eta\,m(u)\frac{L_t}{L_s}\,r(u).
$$

Here $\eta$ controls strength and $m$ is an artist mask. Use this scaling only for a deviation intended to follow body scale. A fixed 3 cm clearance on a machine, a foot planted on the floor, an angular offset and a 100 ms sound cue require other units. Let $m$ and its derivative vanish at protected joins if both position and velocity must be preserved. A new time map must also respect the required endpoint velocities.

**Worked contrast.** Suppose an actor's matched ordinary reach already includes 2 cm of retreat and the expressive take includes 3 cm. The additional retreat is 1 cm. If the target body scale is 1.2 and it already retreats 0.5 cm, full transfer of this residual suggests 1.7 cm total retreat. Copying the entire expressive retreat as an addition would yield 4.1 cm. The two operations implement different artistic decisions. These numbers are illustrative.

When only one clip exists, retain observed excursions as direct proposals, or compare against a named generated baseline. The identical-hand study from [chapter 62](62-whole-body-performance.md) keeps the expressive body controls. Subtracting two such body tracks would yield zero even though both visibly retreat. A timing control take is not a neutral acting reference.

### Preserve an existing target's own acting

A target might already have a pause, a limp or an off-balance recovery that the director likes. Match events first. Offer **replace**, **add a measured deviation**, **keep target**, or **adapt the duration** per feature. Do not insert a second pause or apply the same acceleration accent twice. When an additional beat is incompatible with the target, preserve the original and show the missing correspondence.

For example, let $r_t(v)$ denote the approved spatial path of a tool indexed by task completion $v$. To transfer the extracted spacing use $r_t(s_{\mathrm{profile}}(u))$. If the existing target is only available as a time-indexed trajectory $x_t(v)$ with strictly increasing progress $s_t(v)$, the equivalent evaluation is

$$
x_{\mathrm{new}}(u)=x_t\!\left(s_t^{-1}(s_{\mathrm{profile}}(u))\right).
$$

Directly evaluating $x_t(s_{\mathrm{profile}}(u))$ would apply the old target easing again. For a target containing stops or reversals there is no single global inverse. Match forward and backward strokes separately and preserve dwell intervals explicitly. A hold can contain secondary acting even though its primary progress is constant.

## 63.6 What belongs inside a reusable profile?

Store meaningful fields with the original measurement, interpretation, frame, units, interval, source quality, intended adjustment, applicable body roles, tolerance and approval. Keep the source clip and a reference to the selected take. A profile need not contain a copy of every sampled bone transform.

| Family | Measure from the performance | How to apply it |
|---|---|---|
| Timing | Ordered beats, stroke duration ratios, pauses, onset and settle times | Scale with the action, preserve real seconds or attach to an absolute cue |
| Spacing | Normalized progress samples, peak rate phase, ratio between efforts | Replace the target's clock, preserving the task path |
| Spatial gesture | Deviation from a reference curve in a declared frame, anticipation and overshoot | Map a direction and scale. Restrict deviations near protected contact |
| Shape | Lean, reach extension, limb spread, head orientation and silhouette | Retarget a landmark or angular residual where possible |
| Coordination | Relative times of head, trunk, pelvis, hand and support events | Keep selected relationships, adapt secondary events and remeasure |
| Resistance | Signed contributions on a selected task direction, counter-motion and cancellation | Recreate the visible relationship. Do not infer muscle activity |
| Rhythm | Cycle duration, stance fractions, offsets to named contacts and variation across cycles | Fit to the target's contact sequence, with mirrored or reversed events explicitly identified |
| Recovery | Return excursion, damping-like appearance, residual pose and time after arrival | Give recovery a separate interval. Measured settling alone does not identify spring parameters |
| Confidence and exceptions | Sample quality, reference count, range across takes, missing events and explicit artist choices | Flag uncertain cues, retain separate strategies and provide a per-channel bypass |

### Preserve coordination across actions

For a reference event at $t_r$ and a selected feature event at $t_i$, store both the real-time difference and the difference normalized by their matched beat duration $T$. If the target has duration $T'$ and reference event $t'_r$,

$$
t'_i=t'_r+T'\frac{t_i-t_r}{T}
$$

preserves relative timing. Replacing the added term with $t_i-t_r$ preserves seconds. A third choice pins $t_i'$ to a target sound cue. Two incompatible choices cannot both be exact. The artist selects priority.

A part can reverse roles during a single action. For the hesitant lift the pelvis initially moves away, then follows the second hand effort. Fit separate beat windows. During a grip hold use signed velocity contributions rather than percentages of zero net hand motion. [Chapter 62](62-whole-body-performance.md) derives the distinction between activity, physical support and actual transport.

### Capture a family of movements, including exceptions

For repeated examples, collect the aligned feature differences for each action, performer and context. Retain the median, an interval of observed variation and how many independent takes support the estimate. A variation observed over many adjacent frames of one take does not constitute evidence from many performers.

If observations cover several actions and directions, a useful proposed additive model for a scalar descriptor is

$$
y_{a,s,r,n}=\mu+\alpha_a+\beta_s+\gamma_r+
\delta_{a,s}+\epsilon_{a,s,r,n}.
$$

Here $a$ is action, $s$ a directed performance label, $r$ the actor or rig and $n$ the take. The interaction $\delta_{a,s}$ allows a direction to change character with the action. Set reference levels or equivalent identifiability constraints and check whether the data actually separate the terms. If the only angry takes are throws by one character and the only calm takes are walks by another, the effects are confounded. Do not attribute the difference to anger.

A stronger test asks whether a measured cue helps on an action excluded from fitting. If the observation survives lifts and offers but fails on jumps, mark its tested scope. Keep a calm, contained interpretation and an expansive interpretation separate if averaging them destroys both. [EMOKINE](https://link.springer.com/article/10.3758/s13428-024-02433-0) provides a precedent for matched performance collection. The statistical model here is a proposed analysis tool.

## 63.7 Transfer to a new skeleton

### Match functions before individual bones

| Target relationship | Suggested binding | Checks |
|---|---|---|
| Same hierarchy and proportions, different bind axes | Match landmarks and rest frames, then express local rotation deviations in the corresponding frame | Axis direction, handedness, twist and parent order |
| Same structure, different proportions | Preserve selected end-effector tasks with inverse kinematics. Use source pose as a preference | Reach, knee and elbow branch, contact slip and allowable root correction |
| Extra twist or spine joints | Match the chain's endpoints and relevant intermediate landmarks. Distribute bend and twist | Total turn, orientation continuity, skin deformation and no extra time delay per helper |
| Missing or additional limbs | Map only supported functions. Give extra parts target-specific behaviour or preserve their existing tracks | Avoid duplicating a human arm onto every leg or inventing a support contact |
| Different body plan | Match task, environmental contacts, attention and expressive cues. Use target-native poses or motion examples | Some gestures have no counterpart. New balance and load calculations are required |
| Tool with very few controls | Apply timing and task progression to an allowed mechanism | Position may consume all available freedoms. Skip unavailable head, posture and grip axes |

[The skeleton-aware networks of Aberman et al.](https://arxiv.org/abs/2005.05732) exploit homeomorphic skeleton graphs, which can differ in intermediate joints yet share a reduced branching structure. A new tail or extra pair of legs may change the branching structure. [Yamane, Ariki and Hodgins](https://la.disneyresearch.com/wp-content/uploads/Animating-Non-Humanoid-Characters-with-Human-Motion-Data-Paper.pdf#page=1) use corresponding poses to map human movement to non-humanoid figures. [Motion2Motion](https://lhchen.top/Motion2Motion/) uses sparse correspondences and one or a few **target** motion examples. The availability of a target rig alone is a different assumption.

### Transfer rotational deviations in compatible frames

Suppose rotations are proper rotation matrices and the source and target local axes are known. Let $R_{s,0}$ be a chosen reference pose and $R_s$ the source pose, both mapping local into parent coordinates. The right-sided relative rotation is

$$
D_s=R_{s,0}^\mathsf T R_s.
$$

Let $C$ map vectors expressed in source reference-local coordinates into the homologous target reference-local coordinates. With a proper orthogonal mapping,

$$
D_t=C D_s C^\mathsf T,\qquad
R_t^{\mathrm{proposed}}=R_{t,0} D_t.
$$

This is a change of basis. It does not guarantee a shared anatomical function, correct hand placement or valid joint limits. Calibrate $C$ from meaningful hinge and forward directions. A bone's long axis alone leaves twist around that axis undetermined. Check a known positive flexion on both rigs. Explicitly test mirrored roles.

For transfer of an expressive offset, use an aligned ordinary source pose for $R_{s,0}$, and the existing target action for $R_{t,0}$ at each phase. Rest-relative copying would otherwise carry the entire source action into the target. A partial rotational effect can be expressed locally as $\operatorname{Exp}(\eta\,\operatorname{Log}(D_t))$ on a consistent rotation branch. Avoid the ambiguity of the principal logarithm near a half turn. For a multi-turn tool use an unwrapped axis angle.

### Map a chain with a different number of bones

For a planar spine or a single common twist axis with desired extra bend $\Theta$, choose a distribution by rest length or artist preference $w_i\ge0$. For a nonzero sum,

$$
\Delta\theta_i=\frac{w_i}{\sum_j w_j}\Theta.
$$

A 12° bend distributed in ratio 1:2:1 gives 3°, 6°, 3°. If the middle segment is limited to 4° and the two outside segments are equally available, 4°, 4°, 4° preserves the total. If their combined ranges are insufficient, the request is infeasible on that chain. For a general 3D spine, relative rotations compose in order. Distribute an initial guess and solve for the actual landmark and orientation constraints. Do not sum unrelated Euler angles.

For timing, interpolate between semantic landmarks by normalized rest distance. An eight-frame wave from pelvis to head still takes eight frames after inserting helper joints. A zero-length twist helper gets an explicit phase relationship. Its presence need not extend the action.

### A quadruped example

Suppose the target action is a cautious forepaw probe on a ledge. Choose a start with that paw already unloaded or authorize a preparatory weight transfer. Preserve the remaining stance contacts and an independently specified safe landing. Map the first 12% to the **free approach** along the target paw path. Map the check to a short midair hold before contact. Let the muzzle turn or the shoulders advance if the binding supports those gestures.

If the source held an object and the destination paw is weight-bearing throughout the chosen interval, the same mapping fails. A loaded paw cannot stop in midair and also support the body. Try a different phase, express doubt through the head or retain the target motion unchanged. A tail can be an optional response channel. Mapping the original free arm's angles directly onto it would have no established relationship to balance. Compare [the 3D quadruped](57-quadruped-3d.md) and [paw contact mechanics](58-quadruped-balance.md).

## 63.8 Generate an acceptable target performance

### Start from the destination

A profile requires a destination movement. A clip supplies an existing pose sequence. A brief such as “turn this crank” must at least establish the pivot, radius, start angle, end angle, grasp, time and available character. A lone skeleton plus the instruction “hesitant” has no primary task to execute. An editor can still offer a preview on a demonstration action.

| Source feature | Destination rule in the worked study |
|---|---|
| Straight rising grip | Replace with a pin on a circular path |
| Package held level | The human hand is level by a target choice. A free swivel removes that orientation requirement for the machine |
| Effort, check and restart | Reuse the directed fractions of time and progress |
| Head and pelvis motion | Audition the observed channels on the same human. Skip them on the machine |
| Gravity and 1 kg payload | Leave with the lift. The crank needs its own inertia, resistance and drive model for a force calculation |
| Original elbow angle | Use the destination's bend branch, range and trajectory |
| Final presentation | Target owns its finish. Secondary recovery may continue after the primary cue |

### Fit the cues under constraints

Let $q_k$ represent target poses, $e$ adjustable event times and $s$ the task progress. For candidate motion $z=(q_0,\ldots,q_N,e,s)$, a proposed editing objective is

$$
E_{\mathrm{profile}}=
\sum_j w_j\left\|
\frac{F_j(z)-\widehat F_j}{\sigma_j}\right\|^2,\qquad
E_{\mathrm{change}}=
\sum_{k,i} v_{ki}\left\|
\frac{d_i(q_k,q^{\mathrm{target}}_k)}{\rho_i}\right\|^2.
$$

$F_j$ measures a transferable cue such as a relative peak time, head angle or normalized check distance. $\widehat F_j$ is the approved target value, not automatically the raw source value. The residual $d_i$ uses the correct distance for the coordinate, including rotation distance when needed. Positive scales $\sigma_j,\rho_i$ give tolerances in appropriate units. Weights are editorial preferences. Omit unsupported features.

1. Enforce required target events, contacts, compatible fixed poses, ranges and selected physical constraints. For the crank, the tool centre must equal its pin position on every sample. No smoothing term is allowed to detach it.
2. Among admissible candidates minimize the deviation from the required acting relationships that remain soft. Preserve a marked stop using a constant-progress interval, with zero entry and exit speed if requested.
3. Among candidates within the approved acting tolerance, preserve the rest of the target action and minimize undesirable changes or discontinuities. Respect incoming state, intended impacts and nonzero velocities at pass-through events.
4. Measure the result again. If the solver shortened a pause, changed the peak order or suppressed a gesture, show the achieved value alongside the original request.
5. If required rows conflict, identify them and show alternatives. A large weight is not a hard constraint. A failed local solve alone cannot establish global impossibility.

This is a proposed hierarchy. There are precedents in [Witkin and Kass on spacetime constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf), [MIT's inverse kinematics notes](https://manipulation.mit.edu/pick.html) and [Disney Research on adjusting animation controls under positional constraints](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/). The worked study uses direct geometric equations and a declared change of timing law, so the examples can be reproduced without solving a large optimization.

### Recheck physics on the destination

On a target route $p=r(s)$,

$$
\dot p=r'(s)\dot s,\qquad
\ddot p=r'(s)\ddot s+r''(s)\dot s^2.
$$

A circular route requires radial acceleration even at constant angular speed. Under a uniform stretch of time by factor $k$ on the same trajectory, velocity scales as $1/k$ and acceleration as $1/k^2$. Gravity does not scale. A new body changes joint leverage, inertia, force limits and the reactions required at the ground. Do not copy torque curves from one character or object to another.

The physical branch of the product should recompute demand using the target rig, contacts, external loads and actual schedule. A pinned foot can make a desired body sway infeasible. A locked grip can move an impact earlier than allowed. A controller capable of reproducing a pose slowly may fail a fast change under a motor limit. During flight an animator can alter the silhouette using internal motion, but changing the centre-of-mass trajectory requires a corresponding external effect. See [the coupled solve](46-coupled-step.md), [whole-body load checks](62-whole-body-performance.md) and [MIT's multibody dynamics notes](https://underactuated.mit.edu/multibody.html).

## 63.9 How much style should transfer?

Avoid treating one percentage as the definition of style. It can be a convenience control over a clearly declared set of operations.

| Edit | What a useful 50% setting could mean | What to preserve |
|---|---|---|
| Head or torso residual | Half the proposed angle relative to the target action | Existing target pose and required world gaze |
| Extra counter-sway | Half the added displacement after body-scale adjustment | Contact and reachability |
| Event shift | Halfway in time between the approved target and proposed event | Ordering, minimum duration and cue pins |
| Hesitation | Half the additional hold duration, or half the advance before stopping, chosen explicitly | Whether the pause must exist |
| Recovery | Half the additional amplitude or half the additional duration | Incoming and outgoing state |
| Contact | Choose which contact is active and when | A required grasp cannot be half-attached by averaging two poses |

Suppose the existing crank rotates continuously and the profile adds a stop. A weighted average of their progress curves at 50% still has half the original continuous velocity during the proposed hold. It therefore loses the stop. A better edit preserves the event and changes its duration. Moving the stop boundary requires rechecking the remaining speed and load. See [chapter 61's example of blending away an acting beat](61-creative-planner.md).

Allow region and time masks. An animator can take the early body lead from one reference, the small first attempt from a second and the recovery from the target. Check for double ownership. A head motion authored relative to the chest and a second copy of the same world-space head pitch can duplicate the lean. Prefer one representation per intended effect.

## 63.10 What existing research can contribute

| Approach | What it gives the designer | What it assumes or leaves open |
|---|---|---|
| [Hsu, Pulli and Popović, Style Translation for Human Motion](https://people.csail.mit.edu/ehsu/work/sig05stf/) | Learn a translation from matched performances after temporal correspondence | Requires examples relating the two styles. A single arbitrary clip supplies no such pair |
| [Yumer and Mitra, Spectral Style Transfer](https://geometry.cs.ucl.ac.uk/projects/2016/spectral-style-transfer/paper_docs/SpectralStyleTransfer.pdf#page=1) | Compare motion-frequency characteristics across actions | Spectral differences alone cannot define an exact grip, a protected pause or a contact event. Signal power is distinct from mechanical power |
| [Abdul-Massih, Yoo and Benes, cross-morphology style retargeting](https://www.cs.purdue.edu/homes/bbenes/papers/Abdul17CGF.pdf#page=6) | Artist-defined groups, corresponding features and constrained adaptation | Their angular comparison uses stylized and neutral source motions plus the target. Group selection and alignment matter |
| [Aberman et al., Unpaired Motion Style Transfer](https://arxiv.org/abs/2005.05751) | A trained representation can use a style example and a separate content clip | Unpaired training still uses style-labelled examples. A single inference example is different from learning without prior data |
| [Li et al., GANimator](https://peizhuoli.github.io/ganimator/paper/ganimator-camera-ready.pdf#page=8) | A generative prior can be learned from one short sequence | The authors identify similar action content as important for good style-transfer results. This is weak justification for arbitrary lift-to-machine transfer |
| [Jang et al., Motion Puzzle](https://arxiv.org/abs/2202.05274) | Regional control of style with different reference motions | A human body-part representation does not automatically supply a mapping for a new mechanism |
| [Kim et al., MoST](https://arxiv.org/html/2403.06225v1) | Learn relationships between body parts across dissimilar actions | Check for leakage of the source action into the target. A learned relationship must still satisfy locks and contacts |
| [Motion2Motion](https://lhchen.top/Motion2Motion/) | Explore large topology differences through sparse correspondence and target examples | Requires suitable destination examples and a binding. Transferring an action is different from preserving selected style cues |

**Recommendation.** Begin with explicit events, curves, paired contrasts when available, editable role bindings and destination checks. For a sufficiently large collection, a learned method can propose correspondences, families of timing or residual movements. Evaluate its suggestions through the same visible measurements and contact tests. A useful benchmark is whether it saves editing time on unseen actions without increasing unapproved changes. No cross-paper quality ranking or real-time performance is established here.

## 63.11 What the animator should be able to edit

| Editor view | Inputs and decisions | Results to show |
|---|---|---|
| Source | Evaluation range, root track, primary marker, comparison take, scene units, supported contacts | Raw and fitted motion, uncertain intervals and source-quality warnings |
| Events | Start, first attempt, hold boundaries, release, main effort and settlement | Task percentage, duration, offset, peak speed and available time |
| Shape | Body or task frame, length normalization, direction, amplitude and time mask | Projected pose, unscaled measurement, proposed value and achieved value |
| Binding | Choose a functional chain, endpoint, support, mirror policy, bend direction and optional analogues | Matched, adapted, omitted, unresolved or conflicting features |
| Transfer | Existing target or new action, timing mode, profile strength by field, protected channels and tolerance | Original, timing only, selected body response and final constrained result |
| Physical review | Limits, optional assistance, collision geometry, physical or authored authority | Target demand, capacity, contact error and any check without enough input |
| Delivery | Bake interval, sample times, root policy, interpolation and acceptable reduction | Re-imported timing, socket deviation, changed peaks and dropped tracks |

A convenient editing sequence is **Extract → choose cues → bind target → compare → approve → bake**. At every step the artist can keep the existing target. A revision to one feature should show dependent changes before they are accepted. Preserve which fields were inferred, imported, manually changed or intentionally omitted.

For a reusable library, version the profile independently from its binding. Store the source revision and range, declared comparison, coordinate systems, extracted samples or fitted parameters, applicability, and tests. Store per-rig landmarks, scale and limit assumptions with the binding. Store timing edits, priorities, masks, exceptions and the approved result with the shot. A change to bone rest frames, topology, source evaluation or contact geometry invalidates the affected measurements and needs an explicit recheck.

## 63.12 Acceptance, failure modes and delivery

Test the transfer in four separate comparisons.

1. **Source reconstruction.** Fit the observations and replay them. Compare against a control take lacking the supposed event. Check errors at individual holds and contacts as well as overall error. A high-quality reconstruction alone says little about transfer to another task.
2. **Target preservation.** Compare with the destination before transfer. Does the character still turn the correct handle to the specified angle with the correct limb? Does an unedited region still perform its original action? Has a head gesture caused the supporting foot to move?
3. **Style survival.** Compare timing fractions, relative onset, effort order, amplitude and recovery after adaptation. Report losses such as a sharp peak becoming a plateau. Conduct blind viewing at delivery speed with alternative descriptions and an “unclear” answer. Confirm both task recognition and expression. A viewer who sees a lift instead of a crank turn has identified action leakage.
4. **Delivery.** Re-evaluate the baked clip at key times, between keys and at contact boundaries. Measure the actual grip and prop together. A small contact gap and a large timing error can coexist. [Chapter 64](64-profile-study.md) shows a numerical example of the difference.

For any event record $e_t=t_{\mathrm{achieved}}-t_{\mathrm{requested}}$ in milliseconds. For a required relative contact report maximum and RMS position error, maximum angular deviation where orientation is constrained, and any sliding distance through the contact window. For a speed or torque limit report worst excess and the first failing interval. Avoid one opaque “style fidelity” score that can hide a missed contact or a removed decision.

In the [standalone application](30-standalone.md) retain the editable source, profiles and bindings. In [Blender](28-blender-host.md) evaluate the intended Action and constraints, keep the original and create a separate comparison or bake. For [Godot and Unreal](29-game-hosts.md) distinguish a baked skeletal clip from a runtime profile that may respond to terrain or play rate. Foot locking, prop motion, root transforms and procedural layers must each have one authority. A reduction pass or a different interpolation convention can remove a short stop. Recheck in the destination. These are integration requirements for the design.

**The governing test.** Take away the original package and give the character a completely different task. Can a viewer still see a small first attempt, a moment of doubt and a stronger second decision? Can the animator shorten just that moment while preserving the new hand contact? A profile is useful when both are possible.
