# 62 · Directing the whole body · Who leads, follows or resists?

[Master design](README.md) · [Four hand performances](61-creative-planner.md) · [Joint contributions](15-demand.md) · [Animator controls](19-controls.md) · [Balance](17-locomotion.md)

**Watch [the four bodies without labels](figures/body-blind.gif) first.** All four packages occupy the same position at every instant. Cover the arms for one viewing, then watch the head and knees. Which character looks ready before the lift? Which appears to be carrying on after the decision has become physically difficult? A different reading is useful. The intended directions are in §62.12.

The animator can ask for an angry delivery while the character holds back, or a tired delivery with absolute conviction. An emotion word alone cannot specify a unique joint order. The useful mathematical problem is to translate a performance into **events, directions and amounts**, then solve for a body that respects the artist's locks.

Three different parts can lead the same movement. The head can tell the audience where attention has gone. The legs can create the first change in support. The hand can deliver the most important accent. All three observations can be true.

| What to review | Sections |
|---|---|
| Watch, direct and compare the four performances | 62.1–62.3 |
| Decide which cues should lead and estimate their timing from reference takes | 62.4–62.5 |
| Reconstruct the skeletal movement and measure each joint's contribution | 62.6–62.7 |
| Separate counter-motion, braking and bracing, then test balance | 62.8–62.9 |
| Adapt to a custom rig, edit the graphs and review the result | 62.10–62.12 |

## 62.1 Extend the same lift one permission at a time

![Four synchronized full-body performances with a level orange package. A dot under each character shows calculated centre of pressure within the planted stance.](figures/whole-body.gif)

[Full performances](figures/whole-body.gif) · [One-third speed](figures/body-slow.gif) · [Identical hand motion](figures/body-only.gif) · [Without labels](figures/body-blind.gif) · [Timing chart](figures/body-timing.svg)

In [chapter 61](61-creative-planner.md) the shoulder centre was fixed. Release that lock. The animator can now move the pelvis, trunk, head and free arm. The knees and working arm solve around the planted feet and world-space grip.

| Keep | Change |
|---|---|
| 1 kg package, held level from A at frame 0 to B at 60, hold through 90, 60 fps | The pelvis may translate and lower. The trunk may lean. The shoulder centre follows it |
| Grip at A = (35, 110) cm and B = (55, 140) cm, same vertical side view | Give the head and free upper arm their own timing. The facing line on the head indicates pitch only |
| Same 30, 25 and 10 cm upper-arm, forearm and hand lengths, same elbow branch | Recompute shoulder, elbow and wrist in relation to the moving body |
| Both feet planted in a staggered stance | Knees bend, load can transfer and the centre of pressure can move |
| Identical initial pose | Each character is allowed a different ending posture. Only the package must be still from 60 to 90 |

The first study combines the four hand curves from chapter 61 with four new body performances. The second keeps all body controls and replaces the hand curves with one common, smoothly eased lift. The working arm changes automatically to match. This comparison helps isolate the contribution of posture and timing outside the hand.

![One common hand path and clock, with four different sets of whole-body controls.](figures/body-only.gif)

The drawings are original side-view linkage studies. The teal dot on the bar is the resultant centre of pressure on the ground. It can lie between the feet. It is not the yellow pelvis marker or the projection of the mass centre. Body shapes help show orientation. They are not collision volumes. The loop cuts from the end back to the beginning.

**What was calculated.** The body controls are authored proposals. The diagrams evaluate their joint geometry, the working arm's required net moments and an aggregate ground-reaction check. The timing adjustment in §62.9 comes from a finite search. No learned recognizer, complete muscle controller or audience test produced the emotions.

## 62.2 Four ways to direct the character

In the following notes, an accent on a body part means the local maximum of the **magnitude of its rate** during a named action. “Head at 9” means fastest change of head pitch at frame 9. The head reaches its most raised position at 18. A peak in movement and a held pose are different events.

### Confident · “I have decided. Here it is.”

Let the face lift before the package gets moving quickly. Let the body commit a little, then let the hand finish the offer. Give the free arm a restrained counter-swing.

| Part | Direction to the artist | Calculated accent |
|---|---|---:|
| Head | Raise the face 8° over 0–18 | 9 |
| Pelvis | Advance 2.5 cm over 0–32, maintain height | 16 |
| Trunk | Lean forward 3° over 0–36 | 18 |
| Hand | One uninterrupted sweep with the original early accent | 24 |
| Free upper arm | Swing 15° farther back over 8–50 | 29 |

Relative to the hand, the head leads by 15 frames, the advancing hips by eight and the trunk by six. The free upper arm follows by five. The lift gives a clear sense of direction while leaving the strongest visible action to the hand.

**If it reads as proud or dismissive**, reduce chin lift first. **For quiet confidence**, keep the direct hand curve but reduce pelvis travel and the free-arm swing. Preserve the absence of a check. These edits let the artist distinguish assurance from an expansive gesture.

### Hesitant · “My hand has started. The rest of me is still deciding.”

Allow the first attempt to leave the body behind. The grip advances, the torso inclines a little and the pelvis retreats. This disagreement is a visible acting choice.

| Event | Direction |
|---|---|
| First attempt | Hand speed peaks at 9. The trunk leans forward fastest at 12. The pelvis travels backwards fastest at 14 |
| Hold | Grip stays at 12% from 18 to 24. The head changes direction and the knees continue bending. The arm compensates for a moving shoulder |
| Reconsideration | The trunk moves back towards upright fastest at 32, even though the hand has restarted |
| Decision | The second grip accent is 42. The free upper arm moves back fastest at 46. The pelvis comes forward fastest at 47 |
| Finish | The hand stops at 60. The hip returns to its original position at 66. The trunk finishes inclining at 72 |

The pelvis goes from **opposing** the first attempt to **following** the second. Assigning it a single delay for the entire shot would miss that change.

**If the stop reads as a playback glitch**, keep the grip perfectly still and let the head or hips carry the action. If the director wants doubt without stopping the hand, compare [the identical-hand study](figures/body-only.gif). Here the retreat and return have to communicate it alone.

### Angry · “I am holding it in until I deliver the package.”

Let the body gather backwards and then move decisively through the planted stance. Bring the free arm back as the loaded arm drives forward. The main accent belongs to the delivery, even though the rest of the body has already begun to move.

| Part | Preparation | Main action |
|---|---|---|
| Head | Face raises 7° by 16 | Pitches down to 9° by 48, fastest at 32 |
| Pelvis | Retreats 2 cm and lowers 2 cm by 19 | Advances to 3 cm forward by 53, fastest at 36 |
| Trunk | Leans back 4° by 18 | Reaches 11° forward by 56, fastest at 37 |
| Hand | Draws back 1.80 cm along the original line by 15 | Peaks in forward speed at 45 and brakes into 60 |
| Free upper arm | Swings to 2° behind vertical by 22 | Swings back to 49° behind vertical by 68, fastest at 45 |

At frame 45 the two arms have coincident rate accents in opposite directions. This is neither a lead nor a lag. It is **synchronized opposition**. The free arm continues after the hand stops and recovers by 90. Its movement can change the required ground reaction. Whether that change helps must be calculated.

**For concealed anger**, keep the sharp delivery, reduce the preparatory sway, hold the head nearly still and close the fingers of the free hand. This needs a rig with those channels and a camera that can see them. If A lies against an obstacle, disable the draw-back and recheck the new timing.

### Exhausted · “The decision is made. The body has trouble keeping up.”

Let the hand win the first part of the race. Allow the hips to sink and the trunk to keep folding while the hand nearly stalls. The final recovery is smaller.

| Event | Direction |
|---|---|
| First effort | The hand reaches peak speed at 18. The hips retreat fastest at 22 and descend fastest at 23 |
| Delayed response | The trunk pitches forward fastest at 29. The head dips fastest at 33 |
| Loss of progress | Grip speed falls to about 0.053 m/s near 35. The shoulder is still moving appreciably |
| Recovery | The second grip peak is at 46, when the pelvis reaches its lowest point, 6 cm below the start |
| After the effort | The trunk reaches 15° at 52 and the head dips to 27° at 58. The head is still 15° down at 90 |

**If the character looks uncertain**, move the initial loss of momentum later and keep the first reach uninterrupted. **For a determined but exhausted character**, preserve the early head lift from the confident take and try only the late sink and recovery from this one. A complete head swap would also import the confident ending, which may be the wrong acting choice.

Exhaustion is a direction here. Strength limits have not been reduced. A genuine decrease in force capacity is a separate condition requiring a new physical check. [Dupuis et al.](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0249403) measured changes in shoulder and trunk coordination after a fatigue protocol. Their results support making compensation available. They do not prescribe these angles.

## 62.3 Measure lead, follow and opposition independently

![Five signed movement-rate curves for each character. Selected speed peaks show changing timing relationships.](figures/body-timing.svg)

[Open the timing chart](figures/body-timing.svg). Each row is scaled to its own maximum absolute rate across the shot. Compare **when** events occur and which way the part moves. Use the numerical controls in §62.6 for amounts. The vertical scales mix linear and angular rates and cannot be read as comparable force or effort.

### Define a movement event before measuring the delay

Choose a scalar feature $y_i(t)$ for part $i$ and a local beat window $B_k$. For example, use forward hip travel during the drive, world head pitch during the reaction or the free hand's distance from the chest during a recoil. For a one-way stroke a useful event is

$$
t_{i,k}^{\mathrm{peak}}=\underset{t\in B_k}{\arg\max}\ |\dot y_i(t)|.
$$

Pick a reference event $r$ in the same beat. At frame rate $F$,

$$
\Delta f_{i,k}=F(t_{i,k}^{\mathrm{peak}}-t_{r,k}^{\mathrm{peak}}),\qquad
\Delta t_{\mathrm{ms}}=1000\,\Delta f_{i,k}/F.
$$

Negative means earlier, positive later. Decide what counts as simultaneous from the time resolution and artist tolerance. A peak 0.2 frames earlier than another may have little editorial significance. For a flat peak report an interval or use its midpoint consistently. Mark a stationary channel as inactive. A constant signal has no meaningful peak time.

| Performance and selected hand beat | Body event | Offset | At 60 fps |
|---|---|---:|---:|
| Confident, hand 24 | Trunk forward rate at 18 | −6 frames | −100 ms |
| Hesitant, restart peak 42 | Pelvis forward rate at 47 | +5 | +83.3 ms |
| Angry, drive 45 | Trunk forward rate at 37 | −8 | −133.3 ms |
| Angry, drive 45 | Free upper arm backwards at 45 | 0 | 0 ms |
| Exhausted, first push 18 | Head dipping at 33 | +15 | +250 ms |

A channel can start at the same frame as the hand, peak earlier and settle later. The confident trunk starts at 0, peaks at 18 and completes its recovery at 76. All three times are worth preserving. The hesitant hand has two peaks. Pairing the first trunk motion with the strongest hand peak over the entire shot would manufacture a misleading lead.

### Offer the animator several definitions of “lead”

| Event | A measurement the planner can use | Failure to avoid |
|---|---|---|
| Onset | First sustained departure from rest above a declared noise threshold | A noisy capture can have tiny movements long before the visible action |
| Accent | Largest selected signed rate or speed magnitude in a beat | A fast return may dominate the intended outgoing movement |
| Pose | First crossing of a chosen position or the local pose extremum | A turned head can stay still for many frames before a hand moves |
| Contact | First touch, supported load, lift-off or release, with the contact pair named | A fingertip brushing a prop does not establish a load-bearing grasp |
| Settle | First entry into an error and speed band that lasts a specified interval | A single zero velocity at reversal is not a settled pose |
| Support | Change of pressure, impulse or measured muscle activity | None by itself dates the onset of a visible torso movement |

For example, identify an onset from a recorded take only after the speed exceeds both a measured noise floor and a chosen fraction of that stroke's peak for a minimum duration. Display the thresholds. Give an authored marker priority over automatic detection. A lead before the start of the shot requires pre-roll, an inherited movement or permission to change the opening.

### Direction is a second coordinate

For a scalar movement along a shared axis, let $u_i$ be its signed contribution and let $d_k\in\{-1,+1\}$ denote the desired direction of this beat. Then $d_k u_i>0$ assists that direction and $d_k u_i<0$ opposes it. During an intentional backward preparation, the desired direction may itself be negative. At a hold, report cancellation around zero.

A head pitch and a translating hand are not commensurate. Compare their event times and label their directions separately. The head may lead the viewer's attention while contributing zero direct motion to the hand. A backward free arm can counter the image of the loaded arm without directly subtracting from the grip's velocity.

### What the evidence actually supports

- [Ma and Feldman](https://pubmed.ncbi.nlm.nih.gov/7623104/) reported voluntary trunk movement preceding endpoint movement by about 175 ms in their task and continuing about 200 ms after it. [Rossi, Mitnitski and Feldman](https://pubmed.ncbi.nlm.nih.gov/11790827/) found that most participants in a different reaching experiment began hand and trunk movement together, with early compensation for trunk movement. The onset of visible trunk motion and the onset of effective hand transport can differ.
- [Tyler and Karst](https://pubmed.ncbi.nlm.nih.gov/15336281/) observed anticipatory timing in trunk and leg muscle activity during standing reaches, with differences by target distance and muscle. [Johansson et al.](https://pubmed.ncbi.nlm.nih.gov/11517279/) found gaze leading the hand or held bar at task-relevant landmarks. Measuring head pitch in our diagram provides neither an eye fixation measurement nor a muscle onset.
- [Poyo Solanas, Vaessen and de Gelder](https://www.nature.com/articles/s41598-020-63125-1) found limb angles and symmetry especially informative for the emotional body displays they tested. [Barliya et al.](https://pubmed.ncbi.nlm.nih.gov/23250443/) examined changes in leg coordination as well as speed during emotionally portrayed walking. These are reasons to inspect pose and coordination alongside timing. The studies do not establish that a specific frame difference uniquely means anger or fatigue.

## 62.4 Where the suggested numbers come from

[Movement profiles](63-movement-profiles.md) covers source measurements and transfer. [The numerical experiment](64-profile-study.md) reconstructs the hesitation from this chapter's sampled bone tracks.

Two hand keys constrain an outcome. They contain no observation of how an actor would perform it. ActionFigure can start with an artist's breakdown, use a saved performance, measure approved examples or offer a transparent first proposal. The four tables above are examples of the last approach.

### Measure a performance from reference takes

1. **Match actions before comparing expression.** Use the same actor or retargeted rig, load, start, destination, contact task and framing where possible. Label whether the example is acted, measured under fatigue or manually animated. A heavier package alone can change timing.
2. **Mark corresponding events.** Separate preparation, main effort, impact or arrival and recovery. Use fractional times when available. Keep duration as a feature even when normalizing phase.
3. **Choose meaningful coordinates.** Use head pitch relative to the world for looking up, relative to the chest for a neck movement, pelvis motion in a ground frame and grip relative to the prop for slip. Store units. Normalize translational reach by a relevant body length when comparing different-size characters.
4. **Extract a small set of differences.** For each stroke measure the chosen event time, signed excursion, peak rate, duration of any hold and amount of return. Compare with a matched neutral take. The actor's usual forward lean should not automatically become an emotion cue.
5. **Keep alternative strategies.** If some takes show anger through stillness and others through a lunge, keep two examples. Averaging them may produce an unconvincing small sway. Let the director select the family and adjust individual features.
6. **Validate the result in the shot.** A good numerical match to a side-view reference may be invisible from the front. Review the silhouette, screen motion and visible timing after retargeting.

The matched-sequence approach has a research precedent in [EMOKINE](https://link.springer.com/article/10.3758/s13428-024-02433-0), which recorded choreography under different expressive intentions. Its dataset is not a calibration set for this particular loaded lift.

### Estimate timing and amount without inventing a universal personality

For take $n$, divide an event offset by the length of the matched beat, keeping the sign. Compare amplitude against the neutral take in the same coordinate,

$$
\delta_{i,k,n}=\frac{t_{i,k,n}-t_{r,k,n}}{T_{k,n}},
\qquad
a_{i,k,n}=\Delta y_{i,k,n}-\Delta y^{\mathrm{neutral}}_{i,k,n}.
$$

Use the median within a coherent set of approved examples as a proposed centre and show a range or median absolute deviation. Estimate offsets only for events that actually exist. A missing pause needs a separate presence decision. For a proposed beat of duration $T_k$, the suggested event is $t_r+T_k\,\operatorname{median}(\delta_{i,k,n})$. Absolute sound cues and artist pins override relative scaling. A biological or physical response time need not scale with animation duration.

**Illustration with fictional reference measurements.** Three approved examples have trunk peaks 6, 8 and 10 frames before the hand in equal 60-frame spans. Their median offset is −8 frames and their median absolute deviation is 2. A 45-frame span with the same relative phasing would suggest a six-frame lead. If the director instead protects a lead of 133.3 ms at 60 fps, keep eight frames. The artist should be able to choose which relation survives retiming.

For a timing preference shared by two parts, decide whether both can move. Suppose the hand accent is pinned at 45, the saved coordination suggests a trunk peak at 37, and an existing take puts the trunk peak at 41. With an illustrative three-to-one preference for the saved coordination, minimize

$$
3(f-37)^2+(f-41)^2.
$$

Setting the derivative to zero gives $f=(3\cdot37+41)/4=38$. With an allowed interval of 39–42, the nearest admissible solution of this one-variable convex problem is 39. If 41 is required, the actor keeps 41. This calculation resolves conflicting **preferences**. It does not ensure the resulting motion can be supported by the feet.

### Multiple parts and multiple beats

Display editable links such as “chest peak eight frames before grip peak” and “free arm reverses two frames after release”. For event times $t_i$, preferred differences $d_{ij}$ and tolerances $\sigma_{ij}>0$, a proposed fit is

$$
\min_t\sum_{(i,j)} w_{ij}
\left(\frac{t_j-t_i-d_{ij}}{\sigma_{ij}}\right)^2
+\sum_{i\ \mathrm{edited}} b_i
\left(\frac{t_i-t_i^{\mathrm{old}}}{\rho_i}\right)^2.
$$

All timing quantities use the same units. Weights are nonnegative, and $\rho_i>0$ is an edit tolerance. Use equalities for locks, interval bounds for editable windows and inequalities for ordering or minimum hold time. Anchor every independent timing group to a cue or existing take. Relative offsets alone permit shifting a whole group in time.

If three required links say the chest is six frames before the hand, the hand four before the head and the head two before the chest, the loop demands twelve frames of separation from itself. Highlight the three links. A feasible loop of exact differences must sum to zero. No amount of stiffness can resolve this timing contradiction.

The controls build on animation research on [Neff and Fiume's succession, amplitude and extent edits](https://www.dgp.toronto.edu/~neff/papers/AestheticEdits.pdf#page=1) and [Coleman et al.'s Staggered Poses](https://graphics.cs.wisc.edu/Papers/2008/CBSG08/splayedSca08Final.pdf#page=1). The timing fit, editorial policy and examples here are proposed for ActionFigure.

## 62.5 How the planner decides how far each part moves

### Solve in the artist's coordinates first

There are two complementary questions.

1. **How much do we want the character to visibly move?** For example, have the chest rotate 15° during the angry drive, and place its fastest motion eight frames before the hand.
2. **How much do the other joints have to move to honour that choice?** The hands, contacts, balance, range and duration restrict what can be done.

Take the local joint-sharing problem from [§15.2](15-demand.md). A kinematic task has linearized rows $J\Delta q=d$. Suppose the artist's proposed motion is $b$ and $W$ is a positive-definite cost of disturbing each coordinate. Fit the proposal under the required task,

$$
\min_{\Delta q}\ \tfrac12(\Delta q-b)^\mathsf T W(\Delta q-b)
\quad\text{subject to}\quad J\Delta q=d.
$$

Stationarity gives $W(\Delta q-b)=J^\mathsf T\lambda$. Substituting into the constraint gives, for independent task rows,

$$
\Delta q=b+W^{-1}J^\mathsf T
(JW^{-1}J^\mathsf T)^{-1}(d-Jb).
$$

The first term proposes the performance. The second corrects the discrepancy left by that proposal. If the artist's pose already satisfies the task, the correction is zero. If the marker is held, $d=0$, other joints can compensate an expressive torso motion. A required torso angle belongs in the constraints. A large weight alone can still allow a drift.

Use weights based on allowable changes in metres or radians. For example, a diagonal entry proportional to the inverse square of a channel's tolerance makes a one-tolerance edit comparably expensive across units. These are preferences. A mechanical spring requires a separate physical stiffness, damping and force model.

This is a local linearization. Re-evaluate geometry and Jacobians after a finite step. When task rows are dependent, solve the consistent independent system or a suitable constrained least-squares problem. If limits, contacts or collisions are active, retain the corresponding inequalities. A damped inverse alone can introduce error at a protected grip. See [MIT on differential inverse kinematics and secondary objectives](https://manipulation.mit.edu/pick.html) and [Modern Robotics on velocity kinematics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/velocity-kinematics-and-statics/).

### A small calculation an animator can inspect

Suppose the hand must move forward 10 mm in a particular interval. Work only in horizontal displacement for this illustration. Combine the whole body's contribution at the shoulder into $x$ and the remaining hand travel relative to that point into $y$. The artist's current motion proposes $x=6$ mm and $y=1$ mm. The missing 3 mm must be distributed.

Allow disturbances of 1 mm at the shoulder and 2 mm in the arm. Minimize $(x-6)^2/1^2+(y-1)^2/2^2$ with $x+y=10$, measuring all lengths in mm. The correction splits in the ratio of the squared tolerances, $1:4$. The result is

$$
x=6+3/5=6.6\ \mathrm{mm},\qquad
y=1+12/5=3.4\ \mathrm{mm}.
$$

Now keep the grip stationary and protect $x=6$ mm. The required arm-relative correction is $y=-6$ mm. Whether this is possible depends on the geometry, load and available time. A 6 mm cue in the chest can be an expressive change with zero net hand displacement.

### Solve the whole phrase when one frame is insufficient

A per-frame fit cannot decide whether to prepare earlier, brake later or allow a free arm to settle after a cue. Let $z$ include the allowed beat times, excursions, the joint trajectory and, when physical checks are active, the required actuator and contact quantities. A proposed windowed fit uses separate costs,

$$
E_{\mathrm{acting}}=
\sum_k w_k\left(\frac{g_k(z)-g_k^\star}{\sigma_k}\right)^2,\qquad
E_{\mathrm{edit}}=
\sum_{i,f} b_{if}\left\|
\frac{y_{if}(z)-y_{if}^{\mathrm{approved}}}{\rho_{if}}\right\|^2.
$$

Here $g_k$ is a chosen observable such as a hip displacement, an inter-part delay or a projected elbow position. The target is $g_k^\star$. Tolerances normalize quantities. An angular difference in 3D needs a rotation-aware error. A preferred head orientation may instead use the difference in facing direction. Fit named temporal features on their own beat windows. An unconstrained change in which peak is largest can make a peak label jump. For hard accents it can be easier to optimize a marked event time and check the surrounding derivative signs and competing peaks.

Use the following order for this product.

1. Keep required keys, protected channels, event order and any hard conditions of the selected mode. Reject a proposed candidate that violates them.
2. Among those candidates, fit the visible acting requests. Give the artist explicit control over conflicts such as keeping the timing versus keeping the size of a gesture.
3. Preserve approved movement in the remaining freedom. Allow physical economy, smoothness or reduced control changes as later tie-breakers. Exclude a deliberate accent or reversal from any smoothing that would erase it.
4. Show the achieved timing and displacement after the solve. Compare in the camera and let the animator choose.

A strict priority requires either a hierarchy or an explicit tolerance on the higher-priority result before optimizing the next. Simply making one coefficient large does not guarantee a protected key. The formulation is a proposed design, drawing on [Witkin and Kass on spacetime constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf), [Disney Research on editing animation controls over time](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/) and [Herzog et al. on hierarchical inverse dynamics](https://www.cs.cmu.edu/~cga/z/Herzog_AURO_2016.pdf#page=3).

## 62.6 Reconstruct the four full-body studies

The following details make the proposals reproducible. They are scene settings chosen for this example, with no claim to population-average anatomy, emotion intensities or physiological strength. The study uses direct curves, analytic inverse kinematics and a finite comparison of timing alternatives. It does not rely on an unspecified optimizer to supply the acting.

### Drive each body feature between explicit values

Let $f$ denote the timeline frame. For consecutive feature values $y_a,y_b$ at $a<b$, set $u$ to $(f-a)/(b-a)$ clamped to $[0,1]$ and define

$$
E_{a,b}(f)=10u^3-15u^4+6u^5,\qquad
y(f)=y_a+(y_b-y_a)E_{a,b}(f).
$$

Use the first value before the first event and the last value after the last event. Each interval has zero endpoint rate and acceleration. This is convenient for the isolated strokes here. An existing continuous performance may need nonzero slopes at a breakdown. Keep those slopes when they carry the acting.

For the moving part of each segment,

$$
\dot y=(y_b-y_a)\frac{60}{b-a}\,30u^2(1-u)^2.
$$

The greatest magnitude occurs halfway between the frames and equals $1.875\,|y_b-y_a|\,60/(b-a)$. This yields both timing and amount. For the angry trunk the drive is from −4° at 18 to +11° at 56. Its fastest lean is at 37, with rate $1.875(15)(60)/38=44.41$ degrees/s. Its final lean of 11° and its 15° travel are distinct controls.

The inverse operation is useful in a graph editor. With a fixed start $a$ and a requested peak $f_p$ for this symmetric stroke, set $b=2f_p-a$. With a fixed duration and desired peak rate $v_p$, set the excursion magnitude to $v_p(b-a)/(1.875\cdot60)$. An asymmetric curve requires a different relation. See [Lynch and Park on polynomial time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/) and [chapter 61's asymmetric rises](61-creative-planner.md).

### All the proposed body controls

Each pair below is **(frame, value)**. Pelvis travel is positive towards the recipient. Drop is positive downwards. Trunk lean is measured forward from upright. Head pitch is measured down from a level facing direction in the world. The free upper arm is measured forward from vertical down in the world. Its initial angle is −12° for all characters.

| Take | Pelvis forward, cm | Pelvis drop, cm |
|---|---|---|
| Confident | (0, 0) (32, 2.5) (72, 1) | Constant 0 |
| Hesitant | (0, 0) (28, −3) (66, 0) | (0, 0) (28, 2) (66, 0) |
| Angry | (0, 0) (19, −2) (53, 3) (82, 1) | (0, 0) (19, 2) (53, 0.5) |
| Exhausted | (0, 0) (44, −4) (80, −2) | (0, 0) (46, 6) (76, 2) |

| Take | Trunk lean, degrees | Head pitch, degrees | Free upper arm, degrees |
|---|---|---|---|
| Confident | (0, 0) (36, 3) (76, 1) | (0, 0) (18, −8) (54, −3) | (8, −12) (50, −27) (80, −18) |
| Hesitant | (0, 0) (24, 4) (40, 1) (72, 3) | (0, 0) (16, 9) (32, −3) (56, 4) | (0, −12) (26, −4) (66, −17) |
| Angry | (0, 0) (18, −4) (56, 11) (86, 4) | (0, 0) (16, −7) (48, 9) (76, 5) | (0, −12) (22, −2) (68, −49) (90, −24) |
| Exhausted | (0, 0) (6, 0) (52, 15) (90, 9) | (0, 0) (8, 0) (58, 27) (90, 15) | (0, −12) (35, −7) (69, −21) (90, −16) |

The artist could key all these values. For a proposed preset, they are generated, inspectable handles. Directly editing one should not require accepting the others. Peak markers are calculated from the curves, so moving both the peak and its endpoints requires a single consistent timing law.

### The two hand experiments

With $s$ the progress parameter and coordinates in metres,

$$
H=(0.35+0.20s,\ 1.10+0.30s),\qquad W=H-(0.10,0).
$$

For the identical-hand comparison $s=E_{0,60}$ throughout all four takes. For the full performances use [the original four curves](61-creative-planner.md). In compact form, $S^{p,q}_{a,b}$ has normalized slope proportional to $u^p(1-u)^q$ over its own interval and rises from zero to one. Thus $E=S^{2,2}$.

$$
\begin{aligned}
s_C&=S^{2,3}_{0,60},\\
s_H&=0.12 E_{0,18}+0.88 E_{24,60},\\
s_A&=-0.05 E_{0,15}+1.05 S^{4,2}_{15,60},\\
s_E&=0.80 E_{0,36}+0.20 E_{32,60}.
\end{aligned}
$$

The hand follows a straight line in both studies. Its movement along that line is the independent task. The shoulder path and local arm angles are free to change.

### Recover the rest of the skeleton

Use $x$ forward, $z$ up and angles in radians inside trigonometric functions. Let $p,d$ denote pelvis travel and drop converted to metres, $\alpha$ forward trunk lean, $\beta$ downward head pitch and $\gamma$ the free upper-arm angle from vertical down. The hip point is $P$, the common side-view shoulder point is $S$ and the head centre is $C$.

$$
\begin{aligned}
P&=(p,\ 0.90-d),\\
S&=P+0.50(\sin\alpha,\cos\alpha),\\
C&=S+0.10(\sin\alpha,\cos\alpha)+0.105(\sin\beta,\cos\beta).
\end{aligned}
$$

There is no sliding shoulder girdle in this model. The head centre follows a short massless neck with the stated offsets. For the free arm the upper link points at $\gamma-90^\circ$ from the forward axis, the forearm and hand at $\gamma-68^\circ$. This fixes a 22° elbow bend. The hands share the same lengths and masses. The package belongs only to the working hand.

The working elbow is the intersection of two circles about $S$ and $W$. The same construction locates each knee between its hip and its planted ankle. For proximal point $A_0$, distal point $B_0$, lengths $l_1,l_2$, define $r=B_0-A_0$, $R=\|r\|$, $r_\perp=(-r_z,r_x)$. Then

$$
k=\frac{R^2+l_1^2-l_2^2}{2R^2},\qquad
J_{\mathrm{middle}}=A_0+kr\ \pm\
\sqrt{\frac{l_1^2}{R^2}-k^2}\,r_\perp.
$$

The projection onto $r$ follows by subtracting the two squared circle equations. The remaining distance follows from Pythagoras. Choose the minus sign for this elbow and plus for both forward-bending knees. Both thighs and shanks are 0.445 m long. Ankle centres are at (−0.17, 0.07) and (0.13, 0.07) m.

Require $|l_1-l_2|\le R\le l_1+l_2$. At coincident endpoints the division is undefined. At full extension the branches meet and the inverse can become poorly conditioned. Preserve bend direction through time. The largest sampled shoulder-to-wrist distance across both studies is 0.442 m rounded, against 0.55 m of arm length. The largest hip-to-ankle distance is about 0.853 m against 0.89 m. These are geometric checks. They omit individual range limits and collision clearance.

Orient each link along its endpoints, convert absolute angles to local ones and keep the working hand horizontal. If $\theta_u,\theta_l$ are world angles of working upper arm and forearm, shoulder rotation measured against a forward axis attached to the trunk is $\theta_u+\alpha$, relative elbow rotation is $\theta_l-\theta_u$ and relative wrist rotation is $-\theta_l$. The sum, including trunk rotation $-\alpha$, is zero. Bind-pose offsets may differ on imported rigs. See [the arm derivation](14-arm.md) and [Rig Designer](54-rig-designer.md).

## 62.7 Who actually transports the package?

### First use a decomposition the animator can see

The grip position is the sum of pelvis position, shoulder displacement relative to the pelvis and grip displacement relative to the shoulder. Differentiate in a common world frame,

$$
\dot H=\dot P+(\dot S-\dot P)+(\dot H-\dot S).
$$

Read the first term as pelvis travel, the second as movement of the shoulder around the pelvis and the third as motion of the grip relative to the moving shoulder point. All are expressed along the same axes. This identity is exact. It compares moving points without assigning motor effort or causes.

| Full performance, frame | Pelvis | Shoulder relative to pelvis | Grip relative to shoulder | Net grip |
|---|---:|---:|---:|---:|
| Confident, 24 | +4.94 | +6.46 | +30.07 | +41.47 |
| Hesitant, 21 | −6.78 | +3.12 | +3.66 | 0.00 |
| Hesitant, 42 | +7.69 | +0.34 | +46.97 | +55.00 |
| Angry, 36 | +16.54 | +38.49 | −15.38 | +39.66 |
| Angry, 45 | +8.57 | +25.93 | +30.03 | +64.53 |
| Exhausted, 18 | −9.56 | +19.03 | +40.53 | +50.00 |
| Exhausted, 35 | −4.33 | +27.29 | −20.02 | +2.94 |
| Exhausted, 46 | +0.28 | +6.37 | +9.42 | +16.07 |

All columns are **horizontal velocity in cm/s**. They are not the signed speeds along the diagonal in chapter 61. The rows use unrounded values before display.

**The held hesitation.** At 21 the pelvis retreats at 6.78 cm/s. The forward lean adds 3.12 cm/s at the shoulder. The grip moves forward relative to that shoulder at 3.66 cm/s. The package remains still. The body can keep acting through a hold.

**A change of role in nine frames.** At 36 the angry shoulder travels forward faster than the package. The relative arm movement takes 15.38 cm/s back out. At 45 it adds 30.03 cm/s. A single “arm contributes 40%” setting would obscure the reversal.

**The exhausted near-stop.** Around 35 the shoulder advances at 22.96 cm/s while the grip advances at just 2.94 cm/s horizontally. Almost all the shoulder travel is cancelled by relative motion. The pose can change visibly with very little prop motion. This provides a useful place to exaggerate fatigue while keeping the prop close to a required screen location.

### Then resolve individual joint contributions

For a grip marker $H$ on an open tree, joint $i$ with rotation axis $a_i$ through $o_i$ contributes the velocity $a_i\times(H-o_i)\dot q_i$ when it is an ancestor of the marker. A slider contributes its axis times its rate. Include base motion once. In this side view a positive local rotation takes forward towards up, so the horizontal component is

$$
v_{x,i}=-(H_z-o_{i,z})\dot q_i.
$$

For a general unit task direction $e$, report $c_i=e^\mathsf T J_i\dot q_i$. The sum across a full set of coordinates is the task velocity along $e$. Contact constraints couple which rates are possible. A free arm has no direct column for the other hand in these open-tree coordinates. Its momentum can still change the required stance or permitted root motion.

At frame 36 of the angry take, the pelvis translates and the remaining columns use **relative joint rotations**, including $-\dot\alpha$ for the trunk. Displaying degrees per second is convenient. The calculation uses radians per second.

| Coordinate | Rate | Horizontal grip contribution, cm/s |
|---|---:|---:|
| Pelvis translation | +16.54 cm/s | +16.54 |
| Trunk about pelvis | −44.16°/s | +19.49 |
| Working shoulder, local | +38.34°/s | +16.50 |
| Elbow, local | +138.18°/s | −12.87 |
| Wrist, local | −132.36°/s | 0.00 |
| **Sum** | | **+39.66** |

The elbow is about 0.05337 m below the grip. Multiplying $-0.05337$ m by $138.18\pi/180$ rad/s gives about −0.1287 m/s. The wrist has no direct horizontal lever here because the hand is level. It still contributes vertical velocity and orientation.

The shoulder-relative table gives the trunk a different value from the joint table. The first measures how fast the **shoulder point** moves around the hip. The second rotates the **entire downstream chain** about the hip while other local angles are held fixed. Both sums are correct. Label the basis and never add columns from the two tables together. This distinction also prevents double counting an added spine or helper bone.

When the net rate is far from zero, $c_i/\sum_j c_j$ is a signed share. Negative values and values greater than one are possible. At a hold it is undefined. Prefer the signed bars in cm/s and positive and opposing sums. Over a beat one may integrate $\max(c_i,0)$ and $\max(-c_i,0)$ separately to report millimetres assisted and opposed along a fixed axis. Integrating their difference recovers the net projected movement. Avoid presenting these as fractions of effort, muscle use or emotional intensity.

## 62.8 What does “resist” mean physically?

A single slider named Resistance would be ambiguous. Offer a choice of the effect the animator wants.

| Requested effect | Quantity to edit or measure | What would establish it |
|---|---|---|
| “Let the hips hang back” | Signed direction and timing of pelvis travel | Motion opposite the intended forward drive |
| “Keep the hand there while the chest moves” | World grip position and orientation through a span | Opposing kinematic contributions with small net grip error |
| “Brake the swing” | Joint or actuator power and change in segment motion | Negative power at the named mechanical port, with the rest of the system accounted for |
| “Brace against a shove” | Response to a disturbance, allowable deflection and recovery | A perturbation test with the actual controller, available strength and contacts |
| “Tense the muscles” | Agonist and antagonist activation, tension, stiffness and capacity | An actuator model with feasible recruitment, or an authored visible cue clearly marked as such |
| “Make it look like the character is fighting the decision” | Timing, drawn pose, reaction and counter-motion | A camera review of the actual performance |

### A moving elbow can oppose forward travel while adding mechanical energy

For a hinge with net moment $\tau_i$ and relative angular rate $\dot q_i$, joint power is $P_i=\tau_i\dot q_i$. This follows from rotational work $dW_i=\tau_i\,dq_i$. See [OpenStax on rotational work and power](https://openstax.org/books/university-physics-volume-1/pages/10-8-work-and-power-for-rotational-motion).

At frame 36 of the angry drive the elbow subtracts 12.87 cm/s from horizontal grip transport in the joint decomposition. Yet the required net moment is about $+7.519$ N·m and the relative rate is $+2.412$ rad/s. The modeled elbow delivers about **+18.13 W**. The wrist has zero instantaneous horizontal contribution and absorbs about **3.78 W**. Calling the elbow a brake solely because its horizontal bar is negative would give the wrong answer.

Negative net joint power indicates absorption at that joint port. The energy could be stored in elastic structures, dissipated, transferred through coupled actuators or handled by an active drive. The sign does not identify a particular muscle or the character's intention. A held pose can have substantial force and zero mechanical power.

### How a brace differs from a hold

Around a reference pose, one possible local restoring law is

$$
\tau_{\mathrm{response}}=-K(q-q^\star)-D(\dot q-\dot q^\star).
$$

A tracking drive may also supply the predicted load moment. $K$ and $D$ should be calibrated in the chosen coordinates and the total drive is bounded. Increasing $K$ changes the response to a given deflection. Increasing $D$ changes the response to relative speed. Neither alone determines how much force can be sustained. At zero tracking error and equal velocity the displayed response vanishes. A static load still needs support.

For an ideal antagonistic pair with equal 4 cm moment arms, the torque is $0.04(F_+-F_-)$ N·m for tensions in newtons. The pairs (200, 50) and (250, 100) both produce 6 N·m. Co-activation can alter stiffness in a suitable muscle model, but identical net torque does not determine either the tensions or the stiffness. If the positive cable has a 220 N limit, the second allocation is unavailable. [Osu and Gomi](https://pubmed.ncbi.nlm.nih.gov/10200182/) measured multijoint arm stiffness and muscle activity in static tasks. [Chapters 41](41-springs.md) and [48](48-muscle-planner.md) separate the spring, actuator and recruitment problems.

For an injured character reduce the actual force or permitted range where appropriate and rerun the check. An animation mask holding a joint still does not create mechanical support. Conversely a deliberate still pose can remain authored even if the altered physical model cannot sustain it.

## 62.9 Choosing how much movement the feet can support

Consider the director's note **“Get the chest into the angry pose earlier. Keep the hand cue, both feet and the size of the lean.”** How far can the editor take that request before something else has to change?

![Computed centre of pressure for an 11 degree lean reached at frame 46 and frame 56. The earlier request crosses both physical support edges.](figures/body-pressure.svg)

[Open the pressure comparison](figures/body-pressure.svg). The plotted quantity is a position in centimetres. The negative side is behind the origin. The coloured curves trace pressure location over time, not the path of the body mass.

### Derive the support test from the moving pieces

The following masses are illustrative design inputs for a 70 kg character with a 1 kg load. Use the same model for every comparison.

| Piece | Model and mass |
|---|---|
| Each arm | Upper arm 2 kg, forearm 1 kg, hand 0.4 kg. Uniform rods of the lengths in §62.1 |
| Package | 1 kg point at $H$ |
| Torso including pelvis | Uniform 35 kg rod from $P$ to $S$ |
| Head | Uniform 5.2 kg disk, radius 0.095 m, centre $C$, world angular change $-\beta$ |
| Each leg | 7 kg thigh, 3.5 kg shank, uniform rods |
| Each foot | Stationary 1 kg mass, 4.5 cm forward of the ankle and 3.5 cm above ground |

Let $c_i=(x_i,z_i)$ be a piece's mass centre, $I_i$ its inertia about that centre, and $\phi_i$ its absolute angle positive from forward towards up. Use $g=9.81$ m/s² as a positive magnitude. A rod has $I=mL^2/12$ and a disk rotating in its plane has $I=mr^2/2$. These follow from the mass-weighted squared distance to the axis. See [OpenStax on moments of inertia](https://openstax.org/books/university-physics-volume-1/pages/10-5-calculating-moments-of-inertia).

Take the character and package together. With only gravity and the ground acting externally, the resultant ground forces must be

$$
F_x=\sum_i m_i\ddot x_i,\qquad
F_z=\sum_i m_i(\ddot z_i+g).
$$

About a fixed origin on the ground, the moment required from the ground in this side view is

$$
M_O=\sum_i\left[x_i m_i(\ddot z_i+g)-z_i m_i\ddot x_i+I_i\ddot\phi_i\right].
$$

All moments here use the same X–Z planar sign as [chapter 14](14-arm.md). The positive axis is opposite world +Y in [chapter 17](17-locomotion.md). A ground force at $(p,0)$ has moment $pF_z$. Thus, when $F_z>0$,

$$
p=M_O/F_z.
$$

These are the force and angular momentum balances applied to the complete set of pieces. Internal joint and grip forces cancel. A separate external push, cable, hand support or contact with a fixed table must be included exactly once. See [MIT's notes on whole-body momentum and centre of pressure](https://underactuated.mit.edu/humanoids.html).

The back sole spans $[-0.24,-0.01]$ m and the front sole $[0.06,0.29]$ m. With unilateral support only, the resultant pressure position must lie between −0.24 and +0.29 m. For this design test use aggregate friction coefficient $\mu=0.50$ and check $|F_x|\le\mu F_z$. A separate **editorial reserve of 15 mm** at each end narrows the preferred interval to $[-0.225,0.275]$ m. The reserve and coefficient are declared test settings. They are not universal safety thresholds.

At frame 48.3 of the selected angry take the projected mass centre is only about 9.03 cm forward. The required ground force is approximately (−102.07, 692.58) N and the required moment 187.37 N·m. This puts the pressure point at $187.37/692.58\approx0.27054$ m. There is about 19.46 mm left before the front edge. A rule looking only at the mass centre would miss how close the drive comes to the toe.

For one possible normal-force distribution, put the back pressure at −0.10 m and the front at +0.28 m. Then $N_f/F_z=(p+0.10)/0.38$, about 97.5% at this instant. The other foot carries the remainder. Changing the two pressure locations changes the split. The aggregate point alone does not measure either individual foot force. A complete solve must also check local friction, ankle moments, actual foot geometry and the ability of each leg to provide those reactions.

### Option A · Keep the full lean and vary its timing

Keep the trunk at −4° at frame 18, then move to +11° at a candidate frame $b$. Return to +4° at 86. Keep all other **input controls** as in the full angry performance, especially the grip peak at 45. Recalculate the derived arm and reactions. The maximum forward lean rate moves to $(18+b)/2$.

| Reach 11° at | Trunk rate peak | Most rearward pressure, cm | Most forward pressure, cm | Result |
|---:|---:|---:|---:|---|
| 46 | 32 | −24.53 | +29.54 | Both edges exceeded |
| 50 | 34 | −20.59 | +29.28 | Front edge exceeded |
| 52 | 35 | −19.09 | +28.94 | Inside the foot span, short of the chosen reserve |
| 54 | 36 | −18.92 | +28.17 | Short of the reserve |
| 55 | 36.5 | −18.92 | +27.64 | Short of the reserve |
| **56** | **37** | **−18.92** | **+27.05** | **Meets this screen** |

The first candidate has a geometric support failure in the prescribed model, independent of the 15 mm reserve. From the integer candidates 46 through 56, the earliest to meet the chosen reserve is 56. The chest still moves fastest **eight frames before** the hand. The character can look like they initiate the action with the body even though the deepest lean comes after the hand's strongest accent.

### Option B · Keep the earlier chest pose time and reduce its size

Keep $b=46$ and vary the peak lean from 6° to 11° in half-degree steps. The initial −4° preparation and final +4° remain. Compare the full angry performance.

| Peak forward lean | Rear extreme, cm | Front extreme, cm | Interpretation |
|---:|---:|---:|---|
| 8.5° | −21.64 | +26.44 | Within the reserve |
| **9°** | **−22.22** | **+27.07** | Largest tested angle meeting the reserve |
| 9.5° | −22.80 | +27.69 | Within the soles, short of the reserve |
| 11° | −24.53 | +29.54 | Beyond both edges |

A practical comparison for the animator is **“9° by 46 or 11° by 56?”** If both controls are protected, neither edit is admissible. Try another curve shape, different permitted participation or a new support strategy only with the corresponding permission. These searches establish choices within the stated curve families, not a global optimum.

### Option C · How much free-arm swing helps?

A free arm has no direct open-tree column for the loaded grip. It still enters every mass and angular momentum sum. To test this, keep the 56-frame trunk version and scale the free upper arm's excursions around its −12° initial direction,

$$
\gamma_w=-12^\circ+w(\gamma_{\mathrm{proposed}}+12^\circ).
$$

The following calculation changes the entire free-arm curve, including recovery. It holds the other inputs fixed.

| Fraction of proposed swing | Free arm at frame 68 | Most forward pressure, cm |
|---:|---:|---:|
| 0% | −12.0° | 28.17 |
| 20% | −19.4° | 28.00 |
| 40% | −26.8° | 27.80 |
| 60% | −34.2° | 27.59 |
| **80%** | **−41.6°** | **27.34** |
| 100% | −49.0° | 27.05 |

An animator who wants the smallest visible swing on this coarse menu can try 80%. The full swing shifts the front extreme back by about 11.2 mm relative to the still-arm case. This difference comes from comparing two model predictions. At 0% the result still lies inside the physical support span. A change of timing can also change whether an arm helps or hurts. The software should test that effect instead of assigning an automatic counterweight percentage.

### Check all the selected takes

| Full performance | Pressure span, cm | Smallest vertical ground force, N | Peak friction ratio | Peak shoulder, elbow, wrist net moments, N·m |
|---|---|---:|---:|---|
| Confident | −4.15 to +12.41 | 691.1 | 0.063 | 12.86, 7.14, 1.47 |
| Hesitant | −13.79 to +9.65 | 667.7 | 0.124 | 13.52, 7.63, 1.69 |
| Angry | −18.92 to +27.05 | 626.1 | 0.180 | 12.25, 7.66, 1.64 |
| Exhausted | −3.08 to +13.90 | 643.8 | 0.060 | 12.77, 7.86, 1.64 |

The three moments are peak magnitudes at their own times, obtained by summing the distal pieces about each joint as in [§61.9](61-creative-planner.md), using the actual moving shoulder and world accelerations. All four fit the illustrative working-arm moment limits of 14.5, 8 and 2 N·m. A shoulder fixed to the world would give different results. Moving the shoulder changes both acceleration and leverage. No lower-body torque limits or muscle capacity tests have been assumed to pass.

Replacing all hand curves with even easing gives pressure spans of −3.88 to +11.59, −12.31 to +11.34, −19.07 to +27.28 and −3.48 to +14.68 cm respectively. The pressure test must be repeated when editing the hand alone. For example, the 9° at 46 alternative from option B belongs to the original angry grip. Combining it with the even hand curve would move the front extreme to about 30.75 cm, beyond the support edge.

**Numerical checks.** Sample frames 0–90 at 40 subdivisions per frame. For each scalar position or continuous angle $y$, use symmetric five-point derivatives with $h=0.00375/60$ seconds. For the first derivative, use

$$
\dot y(t)\approx
\frac{y(t-2h)-8y(t-h)+8y(t+h)-y(t+2h)}{12h}.
$$

Use [the second-derivative formula in §61.9](61-creative-planner.md) for accelerations. These follow by matching Taylor coefficients. Extend the first and last poses as stationary outside the clip. The polynomial joins have continuous acceleration but can have jumps in jerk. Smooth-region error orders need not hold at those joins. Repeat the eight selected takes at 20 subdivisions per frame and twice the differentiation interval. The reported pressure extremes change by less than 0.02 mm and the arm moment peaks by less than 0.001 N·m. These are sampled estimates, with no proof that all continuous extrema were captured.

These tests do not guarantee 3D stability, feasible muscle recruitment, individual pressure distributions, collision clearance, disturbance recovery or comfortable anatomy. A failed necessary condition is informative. Passing it leaves the other checks open.

## 62.10 When the shot needs a whole-body solve

The side-view example has enough specified geometry to place both knees and the working elbow directly. A full 3D character has extra freedoms, including spine twist, lateral sway, shoulder translation, forearm roll, different foot-pressure patterns and many possible muscle forces. A useful planner should spend computation where the requested change reaches.

| Requested change | What can be done locally | What must be checked beyond the edited part |
|---|---|---|
| Shift the head's acting accent | Edit the head orientation curve and solve permitted neck joints | Head mass changes support. Protect gaze targets and avoid neck limits |
| Keep the held grip while the torso moves | Resolve the arm along the same elbow branch given the new shoulder | Check reach, joint rates, the prop's contacts and support |
| Delay the free arm | Shift or reshape its local stroke and solve its own chain | Recalculate angular momentum, clearance and pressure. The example in §62.9 shows why |
| Introduce a strong lean or crouch | Preview a pelvis and torso trajectory | Both legs, stance contacts, working arm, load and balance are coupled |
| Add a step or supporting hand | Offer a new contact and timing as a separate candidate | Plan load transfer, swing clearance, contact forces and post-contact recovery across time |
| Change the physical strength of a region | Update its capacity or actuator constraints | Reallocate forces and rerun the relevant history. Timing and achievable holds may change |

For a floating-base articulated body, let $q$ describe configuration, $v$ generalized velocities, $B$ the actuation map, $\tau$ joint drives, $J_c$ contact Jacobians and $\lambda$ contact forces or wrenches in matching frames. A compact physical check is

$$
M(q)\dot v+h(q,v)=B\tau+J_c^\mathsf T\lambda+Q_{\mathrm{external}}.
$$

Here $h$ collects bias terms including gravity under this convention. Include passive forces once, either separately on the right or accounted for in the drive model. A pinned, stationary contact requires a consistent position, $J_c v=0$ and $J_c\dot v+\dot J_c v=0$ through sticking contact. A moving platform has a moving target. Ground normals must push, and feasible tangential forces must remain in the friction limits. A contact change needs its own impact or compliant transition. See [multibody dynamics](https://underactuated.mit.edu/multibody.html), [planning through contact](https://underactuated.mit.edu/contact.html) and [our coupled timestep](46-coupled-step.md).

The unactuated base cannot produce arbitrary extra thrust. Internal torques can redistribute angular momentum between body parts. Changing the whole body's linear momentum requires an external resultant. Once airborne under uniform gravity alone, a tail sweep or arm swing can reorient the body but cannot redirect the combined centre-of-mass flight path. In flight the centre of pressure is undefined.

**When the animator asks for a step**, enumerate permitted strategies such as remaining planted, unloading the rear foot or stepping with the front foot. For each, check the support left during the swing, reachability of the new contact, momentum on landing and preservation of the dramatic cue. A locked stance removes the step option. A planner unable to complete the requested move in that stance should identify the failing constraint and offer alternatives. See [walking and crawling](17-locomotion.md) and [quadruped balance](58-quadruped-balance.md).

### Generalize the same controls beyond a human

**Map functions to landmarks.** A robot camera, a creature's snout and a human face can all direct attention. A tool socket, paw or jaw may carry the task. Describe support points, permitted counter-motion and protected channels explicitly. A tail connected to the pelvis can have a momentum effect without being an ancestor of a reaching paw.

**Bind timing to the gesture.** A custom spine with twelve bones should not acquire four times the delay of a three-bone spine merely because there are more bones. For a chain with normalized rest-distance coordinate $\xi\in[0,1]$, a proposed timing progression is

$$
t(\xi)=t_{\mathrm{base}}+\xi\Delta t.
$$

For an eight-frame progression, a marker at 25% of the length lags the base by two frames. A marker at 75% lags by six. Reverse the sign to reverse the lead. Zero-length helper bones need a logical parent or a specified landmark. Keep the same overall bend by allocating a planar bend angle across joints using nonnegative shares that sum to one, subject to individual limits. In 3D, rotations about different axes generally do not commute. Reconstruct the orientation along the chain and recheck the result.

**Use phase for repeating movements.** For stride period $T$, express an event relative to a named foot strike as a fraction of the cycle. Wrap differences to the shortest signed interval when the purpose is nearest-event comparison,

$$
\delta=\frac{t_i-t_r}{T},\qquad
\delta_{\mathrm{wrapped}}=\delta-\lfloor\delta+1/2\rfloor.
$$

A tail accent at cycle fraction 0.95 leads the next contact at 0 by 0.05 cycles. In a 0.8 s stride this is 40 ms. Keep explicit cycle indices when a follow-through intentionally extends into the next stride. A jump or a throw is better aligned to takeoff, release and landing events than to a repeating clock.

**Quadruped example.** For a cautious reach, keep three paws in contact, let the nose approach, draw the trunk back slightly and let the free forepaw probe. For a forceful version, let a permitted hind-leg push precede a larger chest advance. Fit the paw timing and adjust the tail only within the available momentum, range and contact constraints. These are staging suggestions. A three-paw stance alone proves neither static nor dynamic support. Do not transplant the human timing values. [Custom skeletons](50-custom-muscles.md) · [3D animal rig](57-quadruped-3d.md) · [Artist controls for quadrupeds](59-quadruped-control.md)

## 62.11 The animator's workflow and controls

### What the first screen should show

Select the action and choose a visible reference event such as **Hand · Main drive · Frame 45**. The marker sits on the timeline. The viewport shows the hand path and a few ghosted poses. Let the artist choose whether to see the support bar. Keep torque, force and muscle plots in the inspection view.

| Control | What the animator edits | What the planner calculates |
|---|---|---|
| **Reference beat** | Name the stroke, contact, reversal or pose that everything else refers to | Corresponding event times and offsets in each selected part |
| **Lead or follow** | Drag a selected event earlier or later in frames, milliseconds or beat fraction | New interval boundaries or curve shape, and the time still available to settle |
| **Direction** | Forward, away, towards a target, opposing a named axis or along a drawn path | A signed movement in the chosen world, parent, prop or camera frame |
| **Amount** | Centimetres, degrees, screen displacement or fraction of an approved excursion | Joint coordination, limits and achieved displacement |
| **Hold or continue** | Pin a grip, contact, silhouette or orientation over a span | Compensations in the channels that remain free |
| **Brace** | Choose visual stillness, disturbance response or actual co-activation | The corresponding kinematic or mechanical test, with any missing physical data identified |
| **Recovery** | Settle time, return fraction and final pose | Continuity with the next shot and remaining momentum |
| **Participation** | Select allowed joints, feet, contacts, secondary parts and start and end of the edit | Re-solve only within the stated permissions and show any consequences outside them |
| **Approval** | Keep an entire take, the timing only, one part or one interval | Recheck the joins and preserve a reversible copy of the source |

Make the result inspectable through five graph views.

1. **Beat timing.** Show onset, peak, pose, contact and settle as distinct markers. Keep the line to each chosen reference event visible while dragging.
2. **Pose and spacing.** Show world and parent-relative curves separately. Offer camera landmarks for edits that depend on the silhouette.
3. **Signed contributions.** Choose forward, up, a path tangent or another named direction. Display positive and opposing bars with a net total. At a hold display cancellation and position error.
4. **Support and effort.** Show centre of pressure, contact load, friction demand, net moments and actual power as separate quantities. Distinguish calculated reference demand from a simulated response.
5. **Before and after.** Show every shifted event, changed contact, modified region, pose displacement and unresolved physical warning. Include a view through the intended camera.

Use the existing [Input, Target, Limit and Result roles](20-graphs.md). If the artist drags an achieved peak, create a target for that event and show the new achieved result separately. A style label cannot overwrite a manually pinned channel.

### A revision to try in the editor

The director likes the angry hand delivery and the 11° lean but dislikes the wide free-arm swing. Protect the hand curve, planted stance, trunk and final cue. Leave the free arm open.

1. Reduce the proposed swing to 60%. Show the smaller silhouette and front pressure reaching 27.59 cm. The physical foot edge is still at 29 cm. The warning concerns the artist's chosen reserve.
2. Audition 80%. It reaches 27.34 cm in this model. Compare the arm outline at frame 68 and the quieter return at 90.
3. If the 60% silhouette matters more, let the artist keep that version with the reserve warning, adjust the reserve, or open another body control for a new comparison. Do not silently change the hand timing.
4. Save the selected amount and the event locks. A later edit to the trunk or package invalidates the old support check.

**Mode matters.** In Physical mode require the selected hard mechanical checks and label incomplete checks. In Assisted mode identify the actual additional force, support or control authority and when it acts. In Authored mode preserve a deliberate exaggeration and retain optional diagnostics. In all modes the artist should know what has changed.

### Carry the performance into production

Use the [standalone project](30-standalone.md) to retain beat relationships, source poses and separate accepted takes. In [Blender](28-blender-host.md) keep the source Action and compare the solved motion in a separate Action. For [Godot and Unreal](29-game-hosts.md) distinguish an approved clip from a live character that may adapt to the environment. These are design requirements, not claims about shipped functionality.

Bake evaluated root and local bone transforms, including enough time for the hold and secondary recovery. A hand stopping at 60 is not a reason to truncate the clip there. Re-import and compare actual world grip, feet and event times, especially after retargeting or reducing keys. Preserve editable timing relationships in the authoring project. A standard skeletal clip can reproduce a performance without carrying the reasons behind it. See [baked delivery](32-baked-animation.md).

## 62.12 What to review before accepting the design

**Reveal for the [unlabelled comparison](figures/body-blind.gif).** A was directed as angry, B confident, C exhausted and D hesitant. The hand follows the identical even lift in all four. If B and D look nearly the same, record which movement you noticed and whether the difference survives a smaller screen. A plausible alternative reading is evidence about the staging.

For the diagrams, the normal loops sample every 20 ms during movement, displaying the nearest timeline frame number. The slow loop shows every timeline frame for 50 ms during playback. Initial and final frames are extended for inspection. Short GIF viewing pauses are outside the authored timing. The exact event times in the tables and curves have priority over counting GIF images.

| Review | Test | Reason to revise |
|---|---|---|
| Audience | Ask for a description before offering labels. Show the common-hand study and combined study in varied order | Viewers need the title to see the intended decision, or mistake an unintended hitch for hesitation |
| Timing | Independently pin onset, rate peak, pose and settle. Change one at a time | A pose pin creates an unwanted stop or the wrong hand peak becomes the reference |
| Geometry | Reconstruct the grip from the solved joints throughout the hold and check both planted feet | The package drifts, an elbow flips, a knee jumps or a foot slides |
| Contributions | Check the two decompositions against the actual marker derivative on the same axis | The bars do not sum, a free branch is counted twice or a hold reports infinite percentages |
| Physics | Repeat the 46 and 56 frame lean requests, vary the swing and distinguish reserve from edge failure | The planner labels every failed preference impossible, or ignores an external support violation |
| Continuity | Include the incoming state and next motion, then replay the changed interval and its boundaries | A smooth pose hides an activation jump, contact discontinuity or sudden velocity reset |
| Transfer | Repeat on different proportions, camera angles, custom bone counts and after skeletal export | Timing accumulates with helper bones or a protected gesture disappears after compression |

A useful research test would compare the same character performing the same task with the hand alone varied, the body alone varied, both varied and an unaccented baseline. Collect open descriptions before forced choices. Include “unclear”, randomize order and distinguish viewers' confidence from correctness. Test different performers and cameras before turning an individual style into a default. No recognition rate is claimed here.

**The design decision.** Let the animator specify the relationship they care about. “Keep the hand on the cue. Have the chest commit first. Let the hips resist until the second attempt. Leave the free arm as quiet as the stance allows.” Mathematics can measure and satisfy those relationships, expose incompatible requests and present alternatives. The final choice of performance belongs to the animator.
