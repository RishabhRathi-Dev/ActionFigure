# 61 · Directing a confident, hesitant, angry or exhausted reach

[Master design](README.md) · [Creative control](60-directing-motion.md) · [Original arm setup](25-arm-workflow.md) · [Graph editor](20-graphs.md) · [Arm mechanics](14-arm.md)

**Watch [the four takes without labels](figures/arm-comparison.gif) first.** Look for the moment the character seems to decide, to think twice, to lash out or to run out of effort. Write down what you saw in each arm before reading the suggested interpretations. The reveal is in §61.10.

Imagine someone lifting a package into view across a counter. In the first take they know exactly what they want to do. In the second they nearly change their mind. In the third they're furious but determined to keep the package level. In the fourth, they have already done this a hundred times.

The performance lives in three choices. **When do they commit? Where does the movement change character? How do they finish?** Articulate those before opening a force graph.

## 61.1 The same two keys in all four takes

![Four synchronized, original arm timing studies. A package is lifted along the same line with four different patterns of spacing.](figures/arm-performances.gif)

[Normal speed](figures/arm-performances.gif) · [One-third speed for inspection](figures/arm-study.gif) · [Unlabelled comparison](figures/arm-comparison.gif) · [Progress and signed speed graphs](figures/arm-acting-curves.svg)

The diagrams draw an ideal side-view linkage at calculated poses. The orange package marks a point load at the grip. They show reference movements, without skin, facial acting, sound or simulated muscle response. The normal-speed GIF samples at 50 images per second and the slow study shows every authored timeline frame for 50 ms. Both include a short viewing pause before the movement and after the hold. The return to A is a cut between repetitions.

| Keep fixed | Decision for this study |
|---|---|
| Actor and load | Same prepared arm, 1 kg payload at the grip, gravity 9.81 m/s² |
| Key A at frame 0 | Grip 35 cm forward of the shoulder and 110 cm above the floor, at rest |
| Key B at frame 60 | Grip 55 cm forward and 140 cm high, at rest |
| Duration | 60 frame intervals at 60 fps, exactly one second |
| Orientation and grip | Package level in world space throughout, no release |
| Finish | Hold B through frame 90, another half second |
| Skeleton | Shoulder centre fixed at 140 cm high. Same elbow bend direction, same segment lengths |
| Camera | Fixed side view with identical framing, scale and playback speed |

The animator keys A and B. **The intermediate beats below are editable suggestions generated from the direction.** A pause needs two boundaries in the resulting curve, but the artist need not key every joint at either one. The hold length is an arrival setting.

All four use the same straight line. The angry take has explicit permission to move 1.80 cm behind A along that line. If the start is a wall or the artist restricts travel to the segment from A to B, disable that draw-back. The other three stay between A and B.

A fixed shoulder, level hand, chosen elbow branch and specified grip position determine all three planar joint angles at each instant. Changing elbow silhouette independently would require releasing a constraint. The comparison deliberately isolates what timing alone can achieve along the line.

## 61.2 Confident · “I've made my choice”

**Acting note.** The character knows the destination before the hand moves. The hand gets there in one continuous action and the last few centimetres look intentional.

| Frame | What to look for |
|---|---|
| 0–15 | Leave smoothly without drawing back or looking for the target. At 15 the grip is around 17% along the path |
| 24 | The hand is moving fastest, slightly before the midpoint of the shot |
| 30 | The grip is already 65.625% of the way. There is ample time to place the object |
| 45 | About 96% complete. Let the remaining distance disappear smoothly |
| 60–90 | Stop precisely and retain the level presentation |

**What to edit.** Start with the **Lift early** curve from [chapter 60](60-directing-motion.md). Protect one uninterrupted sweep. Move the peak earlier for a brisk offer or nearer the middle for quiet confidence. Keep the last part free of corrections unless the character has a reason to adjust the package.

**What to watch.** In the speed graph, look for one broad peak and a continuous decrease towards zero. The highest speed is around 0.75 m/s. Confidence here comes from the lack of reconsideration and the controlled arrival. The faster second half of the hesitant take illustrates why a simple “more speed” control is ambiguous.

**If it reads as casual or floaty.** Shorten the last few centimetres of easing while keeping the cue. If it reads as aggressive, spread the acceleration across more frames. Change one feature at a time. With a larger rig, a gaze that arrives before the hand can reinforce the sense that the target was already chosen.

[Patel, Fleming and Kilner, *Inferring subjective states through the observation of actions*](https://pubmed.ncbi.nlm.nih.gov/23034708/) studied how observers infer decision confidence from action kinematics. Their task provides motivation for timing cues. It does not establish a frame-24 peak as a general signature of confidence.

## 61.3 Hesitant · “Should I really do this?”

**Acting note.** Give the character time to start acting on one decision, reconsider, then make a second decision. Merely waiting at A can look like a late start. The audience needs to see the beginning of the first attempt.

| Frame | What to look for |
|---|---|
| 0–9 | Begin a small exploratory lift. Its initial speed peaks at about 0.27 m/s |
| 9–18 | Brake to a complete stop after travelling 12% of the line, about 4.33 cm |
| 18–24 | Hold the grip at (37.4, 113.6) cm for 0.10 s. Keep the load supported |
| 24–42 | Resume the reach with a much stronger commitment. Peak speed is about 0.99 m/s at 42 |
| 42–60 | Use the remaining time to brake and meet the same B |
| 60–90 | Keep the approved hold |

**What to edit.** Expose three handles on the progress curve. One sets how far the first attempt travels. Two mark when the check begins and when the character resumes. The animator can protect either boundary, the grip location during the check or the pause duration. Show the remaining time to B as each handle moves.

**What to watch.** The progress curve has a small shelf above A. Its speed graph has two peaks separated by a genuine stop. The first is small and the second is much larger. Protect the flat part from automatic smoothing. A zero hand velocity does not mean a relaxed arm. The body must continue supporting the load against gravity.

**If it reads as a mechanical freeze.** Let the hand creep a little during the check, or make the fingers or gaze continue while the grip stays fixed. A slight withdrawal can read as a change of mind. It changes the direction of travel and needs the artist's permission. If it reads as exhaustion, put the check earlier and make the second attempt more decisive.

[Moon et al., *Did you see it hesitate?*](https://research.monash.edu/en/publications/did-you-see-it-hesitate-empirically-grounded-design-of-hesitation/) studied recognisable hesitation using recorded human arm movements and robotic reproductions. Their reach-and-retract setting differs from this held lift. The six-frame pause and 12% advance are authored examples.

## 61.4 Angry · “Take it”

**Acting note.** Let the character draw the package slightly towards themselves, then send it forward in a compressed burst and brake hard. Aim for the contrast between withholding and committing.

| Frame | What to look for |
|---|---|
| 0–15 | Pull 1 cm back and 1.5 cm down to (34, 108.5) cm. This is −5% along the line |
| 15 | Reverse direction at zero speed. No extra hold is inserted |
| 15–30 | The hand gathers speed slowly. At 30 it is almost back to A |
| 30–45 | Drive through the centre. At 45 the grip is about 55% along the line and moving at 1.16 m/s |
| 45–60 | Brake much more sharply than the confident take. Finish on the cue |
| 60–90 | Hold the presentation still. The abrupt contrast can carry the intent |

**What to edit.** Use draw-back distance, reversal frame, drive timing and brake duration. The graph should distinguish negative travel from a pause. A reversal with zero speed at one instant can still look different from holding still for six frames.

The strongest deceleration in this reference is about 7.40 m/s² along the path, compared with 2.15 m/s² for the confident version. Both end at zero speed. No collision occurs. If the director wants a slam, define the surface, contact time, incoming motion and rebound or stop. An impact is a separate event from reaching a point.

**If it reads as startled.** Reduce the withdrawal and keep the forceful forward drive. **If it reads as rushed.** Give the audience a clearer preparation or let the hand close firmly around the object before the drive. **For restrained anger**, remove the withdrawal, keep the forearm close to the chosen line and concentrate the accent in a final, contained placement. These are alternatives to audition.

[Paterson, Pollick and Sanford, *The Role of Velocity in Affect Discrimination*](https://escholarship.org/uc/item/3191m9bh) studied retimed knocking and lifting. Speed changed perceived affect, and some angry movements remained recognisable across changes of speed. Their results support comparing the pattern and the speed together. They do not assign an emotion to a particular acceleration threshold.

## 61.5 Exhausted · “I can get it there if I give it one more push”

**Acting note.** The character has already committed. The difficulty appears while trying to maintain the effort. Let the first push get most of the way, let the motion fade almost to nothing, then finish with a much smaller effort.

| Frame | What to look for |
|---|---|
| 0–18 | Make a substantial first effort. At 18 the grip has covered 40% and reaches about 0.90 m/s |
| 18–30 | The arm loses speed rapidly, reaching 77% of the distance by 30 |
| 32–36 | A second effort begins before the first has finished. Speed bottoms out at about 0.053 m/s near frame 35 |
| 36–46 | Resume with a smaller effort. At 46 the grip has covered 90%, and speed peaks again at about 0.29 m/s |
| 46–60 | Finish the last tenth and stop at B |
| 60–90 | The package stays level. Make the effort of holding it visible elsewhere only if those channels are open |

**What to edit.** Give the animator a handle for the distance carried by the first effort, its end frame and the start of the recovery. Here the first contributes 80% of total displacement across frames 0–36. The second contributes the remaining 20% across 32–60. Four frames of overlap let the grip keep moving through the weak point.

**What to watch.** The second speed peak is only about 32% of the first. In the hesitant take the second peak is roughly 3.7 times the first. The order of effort is the cleanest distinction in this particular pair. If the last push reads as a confident flourish, soften it. If it looks like two unrelated actions, increase overlap. If fatigue disappears at normal speed, let the first effort fade earlier or make the loss of progress more visible with a permitted sag.

**Acting tired and losing capacity are separate controls.** All four takes retain the same physical limits. On a fuller rig, allow optional compensation through the shoulder girdle, trunk or a supporting hand. [Dupuis et al. on shoulder fatigue during reaching](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0249403) observed changes in speed and shoulder and trunk contributions after a fatigue protocol. Their results caution against treating droop, trembling or one precise speed curve as a universal response. The diagram fixes the shoulder and cannot display those compensations.

For a genuinely weakened arm, change the declared capacity, then recheck both movement and hold. In [§25.7](25-arm-workflow.md) the specified shoulder drive with fixed opposing preload can supply only 13.0 N m after weakening. The final hold needs 13.325 N m. Slowing the approach cannot supply the missing static moment. Offer help from another contact, a shorter lever, different recruitment if available, or an explicit authored hold.



## 61.6 Read the performance in two graphs

[Extend the lift to the whole body](62-whole-body-performance.md). First watch [the four bodies with identical hand motion](figures/body-blind.gif), then compare [the combined performances](figures/whole-body.gif). The grip can remain still while the rest of the body keeps acting.

![Progress and signed speed for each take at the same scale. The early hold in hesitation, reverse travel in anger and late speed dip in exhaustion are visible.](figures/arm-acting-curves.svg)

[Open the graph sheet at full size](figures/arm-acting-curves.svg)

Start on the left. Read **how far** the package has travelled along the line from A towards B. A horizontal interval is stillness. A steeper line covers more distance per frame. A downward slope moves backwards. The curve can therefore go below zero when the animator permits a draw-back.

On the right, read **how fast and which way** the package is travelling along that line. A broad hill spreads the action over time. A narrow hill concentrates it. Below zero the hand travels back towards the character. The signed area under this graph equals the net displacement along the line. Each take has to recover every centimetre it gives up.

| Take | Frame 15 | Frame 24 | Frame 30 | Frame 36 | Frame 45 | Frame 60 |
|---|---:|---:|---:|---:|---:|---:|
| Confident | 16.94% | 45.57% | 65.63% | 82.08% | 96.24% | 100% |
| Hesitant | 11.57% | 12.00% | 15.12% | 30.47% | 69.50% | 100% |
| Angry | −5.00% | −4.51% | −0.25% | 13.44% | 54.92% | 100% |
| Exhausted | 27.73% | 63.21% | 77.16% | 80.47% | 88.67% | 100% |

These are samples for comparing takes. Adding a key at every sample would make a later change unnecessarily difficult. A single still can also be misleading. **At frame 30 the exhausted hand is ahead of the confident one.** It is the collapse in speed over the next few frames and the small recovery that tell the story.

At 60 fps the grip moves about 15 mm in one frame near the first exhausted peak, less than 1 mm near the weak point and about 4.8 mm per frame near the second peak. These are local speed divided by frame rate, useful approximations to inspect spacing. Whether that small motion can be seen depends on the camera, screen size and playback. A mathematically continuous recovery may still look like a dead stop in the shot.

### The four roles of a graph

| Role in the [graph editor](20-graphs.md) | Example of something the artist can do |
|---|---|
| **Input** | Change the frame of release from the hesitation, set its duration or draw an allowed path. The edit changes the request |
| **Target** | Ask for the strongest forward accent near frame 45, with two frames of freedom. Promote to Required if it must hit a sound cue |
| **Limit** | Lock the grip to the line, disallow movement behind A, restrict the shoulder or set a verified torque bound for this rig |
| **Result** | Inspect the hand's evaluated velocity, actual elbow angle, required joint moment or measured tracking error from a replay. Label each by its origin |

When the artist drags a speed result, offer to turn the selected feature into a target and regenerate the progress curve. There should be one consistent source of timing. Drawing a second speed peak requires the planner to redistribute path distance elsewhere. If both curves are required and disagree, show the conflict. Never make a requested curve look like a measured result.

### When timing is already locked

In a production, the director may have approved the grip on every frame. The next question is which other parts of the performance are free. The following are **additional acting directions to test**, separate from the isolated timing studies.

| Direction | If the grip is locked and a 3D rig is available | What to protect |
|---|---|---|
| Confident | Choose the elbow plane early and let the head settle towards the recipient before the lift. Keep one clear line of action | Presentation angle, grip and selected silhouette |
| Hesitant | Let the eyes change focus, the free fingers tense, or the elbow begin to open and then check while the grip continues | Any finger contacts bearing the load. Keep the eye change out of a protected dialogue beat |
| Angry | Let the chest or free hand prepare before the arm drives. For controlled anger keep the torso exceptionally still and concentrate tension in the fingers or jaw | Contact, balance and the clearance between prop and body |
| Exhausted | Explore shoulder elevation, a small trunk adjustment or a second hand rising to help. Delay head recovery until after the package settles | Level package, support, reachability and explicit approval before a new contact takes load |

For a spatial shoulder and a free elbow plane, the elbow can move around a circle while maintaining upper-arm and forearm lengths and the same wrist position. The wrist orientation still has to be achievable. Joint limits, collisions and a straight arm can reduce or remove this freedom. See [§14.17](14-arm.md) and [movement demand](15-demand.md). If all relevant parts are locked, explain that the shot has no remaining visible freedom. Offer a named channel to unlock.

A stronger shoulder spring can change the response to a disturbance. If the hand and every joint reproduce exactly the same motion in both takes, the change in internal effort alone is invisible. A swinging tag, a loose sleeve, a free wrist axis or a second character reacting to the hand can create visible follow-through where allowed.

## 61.7 What the creative movement planner actually chooses

**A direction should open an editable take.** The animator can start just as easily from “small attempt, stop, finish decisively” as from “hesitant”. A saved style should reveal which visible features it changes. Keep the name, the resulting movement and the character's physical condition separately editable.

This approach draws on [Chi, Costa, Zhao and Badler's EMOTE model](https://graphics.cs.cmu.edu/nsp/course/15-464/Fall05/papers/chi00emote.pdf#page=1), which applies movement qualities to underlying actions, and [Pollick et al. on perceiving affect from arm movement](https://pubmed.ncbi.nlm.nih.gov/11716834/), who studied information in kinematics and the relative timing of limb segments. Neither study validates these presets. The suggested controls and the editorial decisions below are design proposals for ActionFigure.

### The controls in the first panel

| Animator's control | What changes on the timeline | What stays independent |
|---|---|---|
| **Commitment** | Move the onset of the decisive movement. Show a ghost of the hand at that instant | The deadline and grip placement |
| **First attempt** | Drag the grip's initial progress, including a negative value only if permitted | The timing of the stop or reversal |
| **Pause** | Drag the start and end of a real hold, or pin one edge and edit the duration | The strength needed to sustain it |
| **Drive** | Move the main speed accent. Widen or narrow the frames carrying most of the motion | A physical impulse, impact or applied force |
| **Recovery** | Change the amount left for a second effort and its overlap with the first | Actual fatigue state, damage and strength |
| **Arrival** | Shape the brake. Choose touch, stop, pass or settle on the cue. Here all four are stops | Any new contact surface or release |
| **Participation** | Permit an elbow swivel, a shoulder shift, a torso adjustment or another limb in selected spans | Every unselected channel, existing contact or protected pose |
| **Follow-through** | Allow delayed settling on named free parts, such as a tag, fingers or head | The held grip and any part already approved |

These controls are linked by the movement's geometry and available time. “Independent” describes what an edit may change automatically. If meeting the requested timing would require another permission, show that dependency to the artist.

### Why a single emotion slider can destroy the performance

Let $s_0$ be an even continuous lift, $s_H$ the hesitant lift, and $0\leq\lambda\leq1$ a blend amount. Both curves begin at zero and end at one. A simple blend preserves their endpoints,

$$
s_\lambda=(1-\lambda)s_0+\lambda s_H.
$$

During the hesitation, $\dot s_H=0$. At frame 21 the even lift is moving, so $\dot s_\lambda=(1-\lambda)\dot s_0$ remains positive for every blend below 100%. At a 50% blend the hand would still move at about 0.28 m/s at the centre of the supposed pause. The director's most important beat disappears.

Instead, when the direction is **“less hesitant, keep the stop”**, offer a shorter pause or a shallower first attempt. Preserve the stop as an explicit interval while it exists. When the brief is **“almost stop, keep thinking”**, unlock the stop and offer a small continuing velocity. Those are two different edits. A change of strength or intensity should show the artist which one is being made.

### How the planner should handle a revision

1. **Read the approved performance.** Keep a copy. Read the selected parts, the shot camera, the incoming and outgoing poses and velocities, held contacts and cue locks. Starting at rest is an assumption specific to this example.
2. **Translate the direction into visible changes.** For “more exhausted, still determined”, protect the direct start. Let the last fifth become harder. Offer a stronger loss of speed, a later recovery or a small permitted shoulder adjustment as separate comparisons.
3. **Find the remaining freedom.** Treat a pinned grip, beat or joint as required. A preferred pose can move within its stated tolerance. A proposed change outside the mask is ineligible. Preserve the approved motion at the joins, including tangent continuity where the shot continues.
4. **Construct the in-betweens.** Resolve path spacing, orientation and permitted joint coordination. After a local change, compare the calculated pose and motion at both boundaries. A full replay also needs compatible internal state, including spring tension and muscle activation.
5. **Apply the selected physical mode.** In Physical mode require the selected mechanical checks before accepting the result as physical. In Assisted mode declare which extra support is allowed and where. In Authored mode respect the exact timing and keep any physical warnings visible on request. A missing check stays marked as unknown.
6. **Show a short list of differences.** For candidates respecting the locks, first compare the requested visible beats, then the disruption of approved work. Keep the existing take on a tie. Show changes in frames, centimetres or image-space displacement. Never rank a take by an invented probability of anger.
7. **Accept locally or undo.** Preserve pinned events when a curve is smoothed. A direct graph edit takes precedence over the generated suggestion on that span. Changing the style later should preview the effect on those edits before committing.

A useful precedent for editing in-betweens under positional constraints is [Disney Research on tangent-space optimization of animation controls](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/). The broader idea of solving for a motion under conditions distributed over time has a precedent in [Witkin and Kass, Spacetime Constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf). Section 61.9 uses explicit curves so every illustrated choice can be inspected without requiring an optimizer.

### Mixing directions without averaging away the acting

**Confident but exhausted.** Start immediately, choose a clean path and retain the late loss of speed. Let the gaze stay fixed on B. The intent is certain while the body struggles.

**Hesitant, then angry.** Protect the small start and the first check. Replace only the second effort with a sharper drive. Do not insert a second anticipation behind A unless that additional reversal is intended. Recheck available braking time and joint loads.

**Angry but hiding it.** Remove the backward motion and keep the loaded grip precise. Permit the free hand to close or a head turn to stop abruptly. If the camera sees only the loaded arm, this performance may be indistinguishable from a confident reach. Change the framing or reopen a visible channel if needed.


## 61.8 A director's revision · “Hold the doubt twice as long”

Keep A and B, the one-second sound cue and the 1 kg package. The approved version checks for six frame intervals, from 18 to 24. The request is for twelve. The important follow-up in the editor is whether the director has also protected the **location** or **onset** of the check.

### First show the consequence of dragging the right edge

Keep the first 12% of the lift unchanged. Extend the hold to frame 30. The second effort now has 30 intervals instead of 36 to travel about 31.73 cm. Keeping the shape of this part of the curve increases its peak speed by $36/30=1.2$ and the magnitude of its peak acceleration by $(36/30)^2=1.44$. The new peak speed is about 1.19 m/s. The load also depends on pose and gravity, so multiplying the original torque by 1.44 would be incorrect.

| Version | Held progress | Check frames | Finish | Peak shoulder N·m | Peak elbow N·m | Peak wrist N·m |
|---|---:|---|---:|---:|---:|---:|
| Approved | 12% | 18–24 | 60 | 13.325 | 7.816 | 1.685 |
| Extend only the right edge | 12% | 18–30 | 60 | **15.127** | **8.724** | 1.909 |
| Keep the resume frame, shorten the first attempt | 9% | 12–24 | 60 | 13.325 | 7.986 | 1.703 |
| Keep the check location, start earlier and reshape the restart | 12% | 14–26 | 60 | 13.325 | 7.939 | 1.715 |
| Extend the shot if the cue is released | 12% | 18–30 | 66 | 13.325 | 7.816 | 1.685 |

The illustrative absolute moment limits are 14.5, 8 and 2 N·m respectively. The simple extension first exceeds the elbow limit near frame 32.82. The shoulder peaks near 37.84. The doubled pause itself stays within the moment limits in the fixed-arm calculation. It is the compressed restart that fails.

### Show what each alternative would cost the performance

- **Keep frame 24 as the release.** Move the first stop six frames earlier and check after 3.25 cm instead of 4.33 cm. This changes the acting pose by about 1.08 cm. The estimate leaves just 0.014 N·m of elbow reserve. The exact second half changes too, because it now starts lower.
- **Keep the pose where doubt appeared.** Let the check start four frames earlier and end two frames later. Redistribute the restart so it gathers speed a little later. With even easing the rescheduled version would still require about 8.066 N·m at the elbow. The revised curve reduces the peak across the take to 7.939 N·m. The animator sees exactly what changed, including the first attempt moving faster.
- **Keep the first attempt and original restart shape.** Let B fall on frame 66 and hold through 96. This preserves the demand of the two moving parts in this model. It requires explicit permission to move the cue. A fatigue or energy model could still charge for the extra hold.
- **Keep all the requested frames and the exact curves.** Save the timing as Authored. If physical execution is required, report the violation. Other paths, timing shapes, body assistance or supports may be explored where allowed. One failed interpolation does not establish that every movement with these locks fails.

**Recommendation for this particular shot.** If the pose is important, audition the 14–26 check first. If the exact onset at 18 is timed to a line of dialogue, discard both earlier starts. Record which part of “hesitate” the director actually approved.

## 61.9 Reconstruct the study from first principles

The frame choices above are original design examples. The calculations below explain the resulting motion and joint demand. They do not derive an emotional state from mechanics.

### Separate the route from the clock

Let $f$ be the possibly fractional timeline frame and $t=f/60$ seconds. Write $s$ for dimensionless progress. Measured from the same forward origin and floor as [chapter 14](14-arm.md), in metres,

$$
H(f)=A+s(f)(B-A)
=\begin{bmatrix}0.35\\1.10\end{bmatrix}
+s(f)\begin{bmatrix}0.20\\0.30\end{bmatrix}.
$$

The A–B distance is $D=\sqrt{0.20^2+0.30^2}=\sqrt{0.13}\approx0.360555$ m. On this line the signed speed is $D\dot s$ and the signed acceleration is $D\ddot s$, where dots use seconds. All four takes have the same average **velocity** over the first second. The angry hand travels $0.05D+1.05D=1.10D$, around 39.66 cm. Its average **speed** is greater because of the reversal.

For a curved path $H=r(s)$, the chain rule gives $\dot H=r'(s)\dot s$ and $\ddot H=r''(s)\dot s^2+r'(s)\ddot s$. A constant progress rate on a curve can require acceleration. With a general path parameter, 50% progress need not mean half the distance. Offer an arc-length scale when the artist wants equal distance per unit of progress. See [Lynch and Park on paths and time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-1-of-2/) and [their polynomial timing laws](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/).

### Make an editable rise from one progress value to another

Consider frames $a<b$. Set $T=(b-a)/60$ seconds and clamp the local fraction $u=(f-a)/(b-a)$ to the interval $[0,1]$. For integer shape choices $p,q\geq2$, choose the slope of the rise to be proportional to $u^p(1-u)^q$. It rises from zero, falls back to zero and has zero slope at each endpoint. Integrate and divide by its total area so the resulting position ends at one,

$$
P_{p,q}(u)=
\frac{\int_0^u x^p(1-x)^q\,dx}{\int_0^1 x^p(1-x)^q\,dx},
\qquad S^{p,q}_{a,b}(f)=P_{p,q}(u).
$$

Write $K$ for the reciprocal of the denominator. The integral needs only polynomial expansion here. For $p=q=2$, integrating $x^2-2x^3+x^4$ from zero to one gives $1/30$. Thus the even rise $E_{a,b}=S^{2,2}_{a,b}$ has position $10u^3-15u^4+6u^5$. It is the familiar rest-to-rest quintic with zero endpoint acceleration.

Inside the interval the time derivatives of one rise are

$$
\dot S=\frac{K}{T}u^p(1-u)^q,\qquad
\ddot S=\frac{K}{T^2}u^{p-1}(1-u)^{q-1}
\big[p(1-u)-qu\big].
$$

They are zero outside and at the ends. The factor in brackets changes sign at $u=p/(p+q)$, so this is where that rise has its greatest speed. Its total contribution is the rise times its assigned progress amount. Adding the derivatives of overlapping rises accounts for both efforts. Their separate peaks are not in general the peaks of the sum. All these joins are continuous in position, velocity and acceleration. The derivative of acceleration can jump.

### The four complete timing curves

$$
\begin{aligned}
s_{\mathrm{confident}}(f)&=S^{2,3}_{0,60}(f),\\
s_{\mathrm{hesitant}}(f)&=0.12E_{0,18}(f)+0.88E_{24,60}(f),\\
s_{\mathrm{angry}}(f)&=-0.05E_{0,15}(f)+1.05S^{4,2}_{15,60}(f),\\
s_{\mathrm{exhausted}}(f)&=0.80E_{0,36}(f)+0.20E_{32,60}(f).
\end{aligned}
$$

The sums of the coefficients are all one. After frame 60 each rise has reached one and remains there. At frame 24 the confident rise is at $u=2/5$, its peak speed. For the angry drive the peak is at $15+45(4/6)=45$. If no movement behind A is allowed, one possible alternative is holding at A until 15 and using $S^{4,2}_{15,60}$ alone. This removes the visible preparation and lowers peak speed to about 1.108 m/s. Re-audition the change.

For the hesitant restart, $T=0.6$ s and the even rise's maximum normalized slope is $30(1/2)^4=1.875$. Hence $D(0.88)(1.875)/0.6\approx0.9915$ m/s. On the exhausted take, the first rise contributes 0.80 by frame 36 while the second has already begun. Solving for the local speed minimum in the overlap gives approximately frame 34.81 and 0.0525 m/s. The hand never fully stops there.

For the 14–26 revision in §61.8 the complete alternative is

$$
s_{\mathrm{revised}}=0.12 E_{0,14}
+0.88\left(0.75 E_{26,60}+0.25 S^{3,2}_{26,60}\right).
$$

Both restart shapes respect the same pause. The blend only reshapes the moving interval. Their mixture shifts the speed peak from frame 43 to about 44.04. At 43, progress falls from 56% to 52.5625%, a visible spacing change of about 1.24 cm. The other revisions in the table substitute the listed progress and interval boundaries into the two even rises of the original hesitant lift.

### Translate the grip into a skeleton

The shoulder is at $S=(0,1.40)$ m. The horizontal hand places the wrist at $W=H-(0.10,0)$ m. Let $(x,z)=W-S$ and let upper-arm and forearm lengths be $L_1=0.30$ m and $L_2=0.25$ m. On the chosen bend branch the cosine rule and the direction of the wrist give

$$
\begin{aligned}
\theta_e&=\arccos\!\left(\frac{x^2+z^2-L_1^2-L_2^2}{2L_1L_2}\right),\\
\theta_s&=\operatorname{atan2}(z,x)-
\operatorname{atan2}(L_2\sin\theta_e,L_1+L_2\cos\theta_e),\\
\theta_w&=-\theta_s-\theta_e .
\end{aligned}
$$

The final line keeps the hand level. The wrist distance must be between $|L_1-L_2|$ and $L_1+L_2$. Real joint limits and obstacles may narrow the range. [Chapter 14](14-arm.md) derives the geometry, rates, accelerations and payload moments. Here the planner changes a single progress curve and recalculates all three rotations together. There is no need to invent three independent delays between joints.

### The identical-pose test

Stop each take at the instant the package has covered 12% of A–B. Every grip is at (37.4, 113.6) cm. Every bone angle is identical. Compare what the arm is doing as it passes through, or stays at, that pose.

| Take | Timeline frame at 12% | Forward speed along the path m/s | Acceleration along it m/s² | Required shoulder moment N·m |
|---|---:|---:|---:|---:|
| Confident | 12.98 | 0.487 | 2.639 | 9.554 |
| Hesitant | 18–24, sampled at 21 | 0 | 0 | 6.673 |
| Angry | 35.55 | 0.681 | 4.607 | 11.745 |
| Exhausted | 10.44 | 0.611 | 4.158 | 11.211 |

The crossing times solve $s(f)=0.12$ on the forward movement. The table uses unrounded crossing times for the derivatives. **Protecting a pose, protecting when it appears and protecting how it is crossed are three separate permissions.** A breakdown key should not force a stop merely because the character must pass through it.

### Check effort without turning the direction into a strength setting

Use the [fixed-shoulder model and sign convention of §§14.2–14.9](14-arm.md). The upper arm, forearm and hand are uniform rods of masses 2, 1 and 0.4 kg, with centre inertias $I_i=m_iL_i^2/12$. The package is a 1 kg point mass at the grip. For each joint $j$, sum contributions from the pieces on its hand side, including the piece starting at the joint. With centre positions $c_i$, joint position $r_j$, gravitational acceleration $g=(0,-9.81)$ m/s² and absolute segment angles $\phi_i$,

$$
\tau_j=\sum_{i\ \mathrm{distal\ to}\ j}
\left[(c_i-r_j)\times m_i(\ddot c_i-g)+I_i\ddot\phi_i\right].
$$

Here the planar cross product is $a_x b_z-a_z b_x$. The hand stays horizontal, and the payload has zero inertia about its own centre. Their translational effects still count. This is an inverse-dynamics calculation with gravity and no other applied external forces on the distal pieces. See [Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/).

| Take | Peak absolute shoulder N·m | Peak absolute elbow N·m | Peak absolute wrist N·m | Smallest remaining elbow margin N·m |
|---|---:|---:|---:|---:|
| Confident | 13.325 | 7.142 | 1.470 | 0.858 |
| Hesitant | 13.325 | 7.816 | 1.685 | 0.184 |
| Angry | 13.325 | 7.805 | 1.637 | 0.195 |
| Exhausted | 14.2295 | 7.895 | 1.639 | 0.105 |

Each column has its own peak time. For example the exhausted take asks most of the elbow near frame 7.15 and most of the shoulder near 38.47. Its slow finish coexists with the largest shoulder demand in this comparison. All four end with the same static shoulder demand of 13.325 N·m.

**How the numbers were checked.** Evaluate the analytic time derivatives and the arm equations at 500 subdivisions per frame interval. Compare the four peak estimates with 100 subdivisions per interval. The peak estimates differ by less than 0.0001 in their respective units. The exhausted shoulder value is shown with an extra decimal because it sits on a rounding boundary. These are sampled estimates, without a continuous bound between samples.

**Independent calculation check.** For the four original takes and four revisions, locate the elbow again by intersecting two circles as in [§25.5](25-arm-workflow.md). Reconstruct the mass centres and absolute angles, then estimate their second derivatives independently. For any one coordinate or angle $y$, a symmetric five-point estimate is

$$
\ddot y(t)\approx\frac{-y(t+2h)+16y(t+h)-30y(t)+16y(t-h)-y(t-2h)}{12h^2}.
$$

The coefficients follow by Taylor expansion about $t$. The constant and fourth-order terms cancel, odd terms cancel by symmetry, and the second-order term gives $12h^2\ddot y$. Use $h=0.0105/60$ seconds. Check the half frames from 0.5 through 59.5 and the sampled interior peak times of each take within the first second. The largest absolute joint-moment difference over those checks was below 0.000001 N·m. This tests the geometry and derivatives using the same model assumptions. It cannot establish anatomical realism.

No human strength values were inferred. The illustrative limits come from [chapter 25](25-arm-workflow.md).

This check asks what net joint moment the reference needs. A forward replay would still need the rig's actuators to produce it while tracking the grip and maintaining other constraints. Spring response, opposing muscle activity, changing moment arms, rate and power limits, fatigue, collisions, contact, balance and disturbance recovery can all change the conclusion. The GIFs show none of those tests. A loose garment or prop also needs its own response check.

## 61.10 How to judge, approve and deliver the take

### Run the camera test

1. Play [the comparison without style labels](figures/arm-comparison.gif) once at normal speed. Ask a viewer to describe the character's decision in their own words. Accept “I can't tell” and explanations such as “the package got heavier”.
2. Ask when they saw the decision change and what they noticed. Only then compare against the four intentions. A clip that looks angry only when labelled needs more work.
3. Replay in the intended camera, at delivery size, with the surrounding action and sound. Compare with the isolated test. If the audience reads urgency instead of anger, audition sharper preparation or a visible reaction on a free channel. If a pause looks like a playback glitch, use the face, breathing or a continuing free hand to keep the moment alive.
4. Inspect [the slow study](figures/arm-study.gif) and [the curves](figures/arm-acting-curves.svg) to locate an unwanted hitch. Return to normal speed for approval. Slow playback changes the impression itself.
5. Preserve the chosen take, its editable beats, which changes are approved and the results of any physical checks separately. For structured audience testing, vary presentation order across people, record spontaneous descriptions before offering choices and include a neutral example and “unclear”. This four-way loop is a review aid, with no audience validation or recognition scores.

**Reveal for the unlabelled sheet.** A was directed as exhausted, B as confident, C as angry and D as hesitant. Different readings are useful notes. A viewer who saw “a heavy package” in A may be responding accurately to the laboured finish.

### Keep the performance when changing tools

| Destination | Proposed handoff | Check the animator should see |
|---|---|---|
| [Standalone](30-standalone.md) | Keep the two authored keys, editable events, candidate curves, permissions and accepted take in the project. Export the chosen skeletal motion separately | Re-import the clip and compare the grip, elbow silhouette, level hold and event frames |
| [Blender](28-blender-host.md) | Keep the source Action. Preview against the artist's keys and bake the approved result into a separate Action | Scrub the check, reversal, late near-stop and hold. Confirm constraints are not evaluating twice |
| [Godot and Unreal](29-game-hosts.md) | Use the approved baked clip for fixed playback or preserve the same protected beats as targets in a live integration | Compare in the actual shot after rate conversion, compression, retargeting, layering and any live response |

At 60 fps the example through frame 90 has 91 inclusive sample instants. A 0.10-second hesitation spans 2.4 frame intervals at 24 fps. Rounding to two gives about 83 ms and rounding to three gives 125 ms. Preserve fractional event time where supported, then judge the delivered frames. If the shot requires integer exposure counts, let the animator choose the compromise. See [baked skeletal delivery](32-baked-animation.md). A baked transform track alone generally loses the reason for a pause and the permissions behind it.

**The design succeeds when the artist can ask for one precise change, see what moved and keep the rest.** “The character is certain, but the arm is exhausted. Keep the first decision. Make the last five centimetres cost more.” That is a more useful authoring test than whether a menu contains four emotion names.
