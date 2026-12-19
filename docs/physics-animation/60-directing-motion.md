# 60 · Direct the performance between two keys

[Master design](README.md) · [Animator controls](19-controls.md) · [Graph editor](20-graphs.md) · [Loaded arm](25-arm-workflow.md) · [Motion selection](12-motion-selection.md)

> **Direction for ActionFigure.** The animator owns the performance. Physics can fill in movement, reveal consequences and suggest alternatives. The animator decides which parts it may change and which take to keep.

Imagine a character lifting a small package to show someone what's inside. In one take the character is eager to show it. In another, the character is reluctant to hand it over. The hand can start and finish in exactly the same places, at exactly the same times. The choice that matters is what happens in between.

This is the proposed authoring experience. The diagrams are calculated examples, not screenshots of a working application. Only the short technical section at the end requires mechanics.

## 60.1 See the performance first

On a prepared arm, the animator selects the grip, sets A at frame 0 and B at frame 60, keeps the hand level and chooses **Arrive and hold**. The 1 kg package stays attached. The animator can scrub a proposed in-between immediately in the design, with its physical check shown separately when available.

![Three versions of the same arm and package at frame 30, with spacing marks along their shared path.](figures/direct-the-lift.svg)

The midpoint tells a story. In **Lift early**, the character spends the second half settling into the presentation. In **Lift late**, most of the distance is still ahead at the same beat. The two grips are about 11.27 cm apart at frame 30. The difference comes entirely from timing.

The editor can offer one starting take with a comparison on demand. It should never force an artist who already knows the desired motion to audition generated alternatives. Drag a timing handle, draw an arc, pose a breakdown or begin from an existing animation. A breakdown is an intermediate pose the artist uses to define how the figure moves between key poses.

## 60.2 What the animator sees

The first view contains a viewport, timeline and the decisions relevant to the selected movement. A prepared character carries its physical settings. An uncalibrated skeleton still permits posing, drawing paths and authoring motion. Mark missing data before making strength or support claims.

| Artist's decision | Example on the lift | What ActionFigure may do |
|---|---|---|
| **What must stay?** | Grip at B on the sound cue. Keep the package level | Preserve those keys and intervals within the artist's stated tolerance |
| **What should it feel like?** | Get the package up early, then settle gently | Show editable timing and spacing. Let the artist move the accent |
| **What can change?** | Use the shoulder, elbow and wrist. Keep the shoulder centre fixed for this test | Coordinate the permitted rotations. Leave the torso alone |
| **Where should physics help?** | Check the lift. Let a hanging tag swing after the hand stops | Check arm effort and solve only the tag's permitted response |
| **What happens next?** | Hold through frame 90 | Preserve the hold. Carry velocity, tension and secondary motion into the next interval where applicable |

A timed B already specifies the duration given A. Editing duration moves the linked arrival field, subject to a cue lock. Do not maintain two contradictory clocks. On a continuing shot inherit the incoming state, including motion. A stop at the first key would be a visible edit.

The existing [four control levels](19-controls.md) still apply. Start with **Intent** and **Performance**. Reveal **Physical behaviour** and **Technical direction** when needed. Importing a rig or using a preset should not require the animator to design its muscles first. The [Rig Designer](54-rig-designer.md) remains available for deeper work.

## 60.3 How a style becomes an editable decision

Watch [one lift performed four ways](61-creative-planner.md) to compare confidence, hesitation, anger and exhaustion. The worked revision doubles the hesitation while preserving the hand's deadline.

A style word is a starting suggestion. Show its proposed changes before applying them. Keep a preset editable and allow the artist to save a personal version.

| Direction | First visible edit to offer | Keep independent unless requested |
|---|---|---|
| “Get there early, take your time settling” | Move the speed peak earlier, retain the arrival and ease out | Strength, payload and destination |
| “Make it hesitant” | Add a brief pause or a small draw-back before committing. Show which frames it consumes | Whether the pause is a full stop, a change of gaze or just slower travel |
| “Give it more weight” | Delay the lift after preparation, show more body participation or let the motion settle longer | Changing actual mass, gravity or muscle capacity |
| “Snap it into place” | Concentrate movement into a short span, sharpen the stop and offer follow-through on free parts | A collision, a bounce or an increase in applied force |
| “Keep my silhouette” | Preserve the pose or its selected projected landmarks in the shot camera | World-space placement of hidden joints unless protected |
| “Make it cartoony” | Offer anticipation, overshoot, a held pose or a deliberately exaggerated arc as separate edits | Changing link length, contact or the physical mode |

A drawn arc constrains the visible movement. A screen-space sketch leaves depth unresolved. Keep the current depth preference or expose a second view. **Arrive at B**, **first touch B**, **pass B** and **settle at B** are different events. An overshoot can be incompatible with a first-touch-and-stop requirement. Let the artist decide which event stays on the cue.

For an existing animation, preserve the acting between the keys. If the animator requests a higher wrist arc, keep the original head turn, finger opening and pause unless they are included in the edit. A deliberate hitch should survive a smoothing command applied to the wrist's path alone.

## 60.4 How the system chooses among possible movements

[The whole-body study](62-whole-body-performance.md) tests how to preserve the hand accent while changing the depth and timing of a lean, including a comparison of six different free-arm swings.

1. **Read the shot.** Use the selected marker or pose, time range, reference frame, incoming movement, arrival behaviour, protected events and current take. Make inherited assumptions inspectable. Two hand keys do not automatically constrain every bone.
2. **Start with what the artist supplied.** For a new move, use the chosen path and timing or show a simple proposed default. For a revision, begin from the approved motion. Retain hand-drawn breakdowns, arcs and contact events.
3. **Generate only permitted variations.** Try spacing when pace is open, a new arc when path is open, or a lean when the torso is available. A locked foot cannot become a step. A shoulder cannot gain strength because the deadline is difficult.
4. **Check each option under its declared mode.** In Physical mode reject violations of required mechanics and protected keys. In Assisted mode allow only the named assistance. In Authored mode preserve the artist's motion and report any requested physical comparison separately.
5. **Rank the remaining takes by the artist's priorities.** Compare the selected acting cues first, such as the timing of a glance or how long a pose reads. Next prefer the least disturbance to approved motion within the editable span. Use physical economy or smoothness as a tie-breaker only when appropriate. Do not blend two incompatible performances into a compromise by default.
6. **Show differences and keep the original.** Compare in sync through the shot camera. Highlight changed frames, body parts and events. Accept the whole take, accept a selected interval after checking its joins, edit it directly or discard it. No proposal overwrites a protected take.

For ties, prefer the current take. Repeated previews of an unchanged brief should not flip the elbow, switch the leading foot or regenerate the character's style. An explicit **Try another** can explore alternatives. A different strategy should be recognisable on screen, such as a lift that leads with the elbow instead of the hand.

**When the requested edit fails**, explain exactly which version failed and what remains possible. “This timing exceeds the elbow limit near the start” is actionable. “Your character cannot lift this” would require ruling out all permitted alternatives.

## 60.5 One revision that tests the product

The animator chooses **Lift early**. A cut changes the available reach from 60 to 40 frames at 60 fps. In the retimed version the animator likes the grip pose at frame 20, wants the speed accent at frame 16, and has approved the movement from frame 20 through the end of the hold at frame 70.

**The direction is to keep the finish and change only the opening.** A generic smoother could weaken the chosen accent or move the pose on the beat. The proposed editor instead marks the second half as protected and limits the search to the opening.

The [original retiming test](25-arm-workflow.md) predicts an elbow moment of 8.780 N m against an 8 N m cap. Returning to even easing passes that particular test but moves the package at frame 20 by about 5.63 cm. The pose the director liked would disappear.

A local timing edit can do better. In the calculated alternative below the grip begins moving slightly sooner, then gives back that small lead. It preserves the chosen peak-speed frame and rejoins the original motion at frame 20.

| What the animator reviews | Proposed local edit |
|---|---|
| Start, finish and straight path | Unchanged |
| Around frame 6 | Grip about 4.31 mm farther along the same path |
| Around frame 14 | Grip about 1.44 mm behind the old timing |
| Frame 16 | Speed still peaks here. Its magnitude rises about 2.2% |
| Frame 20 | Same grip pose, speed and acceleration |
| Frames 20–70 | Original reference curves retained, including the hold |
| Calculated elbow demand | Peak falls from 8.780 to 7.978 N m. Little reserve remains |

The first review card could read as follows.

> **Keep the finish.** Change the spacing before frame 20 by up to 4.32 mm. Keep the accent at 16 and the arrival at 40. The elbow now fits the estimated limit with very little room to spare.
>
> **Compare opening** · **Use this edit** · **Keep my timing**

If the artist protects the exact speed curve as well, this proposal is ineligible. Preserve the original. Offer a different path or more body participation only if invited. The artist can also keep the exact performance as **Authored**. No additional actuator, time or support is silently granted.

The numerical result checks a simplified fixed-shoulder arm with joint torque limits. It does not establish muscle feasibility, a stable controller, a robust safety margin or identical hidden state at the join. A physical replay must recheck that the approved continuation is still sustainable.

## 60.6 Choose where physics participates

Use the [existing authority settings](19-controls.md) independently of the level of technical detail on screen. The artist may protect a single axis, contact, shape or span of time. The default for a key the artist deliberately pins is **Required**. A generated in-between stays editable until the artist protects or approves it.

| Mode | What happens if the artist wants a released package to hang still for six frames? |
|---|---|
| **Physical** | Under gravity alone, a package released from rest falls about 4.91 cm in 0.10 s. Offer to delay the release if that event is open. Keep an incompatible locked request visible for revision |
| **Assisted** | With permission, add a named temporary support. In the simple 1 kg example a 9.81 N upward force balances gravity during the hold. Record when it ends |
| **Authored** | Hold the package exactly as keyed and resume motion from the chosen outgoing state. Allow the artist to deliver that take even if the model cannot cause it unaided |

The displacement follows $gt^2/2$ for gravity alone with $g=9.81$ m/s². It is a deliberate visual difference the artist may want. Physical disagreement is information. It should not prevent authoring or baking a deliberately stylised performance.

**Mixing modes.** The animator can key the package and hand precisely, allow a loose strap to swing, and keep the head turn from an earlier pass. Declare whether the strap can react back on its support. With one-way coupling the authored support absorbs whatever reaction is needed. If the strap must be able to pull the hand off course, release that restriction and recalculate. A single transform must have one final owner at any instant.

**Returning control.** At the boundary of an authored span, preview position, velocity, contacts and stored energy. Offer a blend within unlocked frames, an explicit cut or a physical restart from an agreed state. If recovery would disturb protected frames, flag it. Changing early muscle effort can affect a later hold even when the hand pose matches. Keep the approved visual curves and show any hidden-state mismatch separately.

## 60.7 What we should prove next

The first product review should follow one animator revising one performance on a fixed rig. Freeze the physical setup and preserve the original keys before the review. Have the artist make a revision that was not used to tune the rig. Compare with the artist's current workflow on the same shot.

| Review question | Evidence |
|---|---|
| Can the artist communicate different intentions? | Play the early, even and late versions without labels. Ask which fits the director's brief and what the artist wants to change |
| Can the artist protect the part they like? | Compare the chosen key, cue, hand orientation, later curves and unrelated tracks before and after the edit |
| Does physics earn its place? | Record whether a proposed correction preserved the acting, how many manual fixes remain and how long the approved revision took |
| Can the artist disagree? | Keep a six-frame authored suspension, undo it, restore it and export it without compulsory physical correction |
| Does the take survive delivery? | Reopen the approved skeletal bake. Compare the selected marker and event timing in the receiver against the approved motion |

In **Blender**, preserve the source Action and return the approved version separately. In **standalone**, save the project with intent, locks, editable controls, proposals and approved take, then export the [skeletal animation](32-baked-animation.md). In **Godot and Unreal**, distinguish playback of that approved timing from a [live controller](29-game-hosts.md) responding to unplanned events. Live adaptations require their own authorisations and tests.

The first design review can use storyboards and curve comparisons. A claim about productivity, physical tracking or round-trip quality needs a real editing session and measurements. The full solver, Rig Designer and 3D quadruped remain part of the wider design. Their controls should appear when the artist needs them.

## 60.8 How to reproduce the timing example

The three previews use the original planar geometry and the joint moment model of [chapter 14](14-arm.md). Let $u$ be elapsed reach time as a fraction of duration. The three timing functions are

$$
s_{\rm even}=10u^3-15u^4+6u^5,\quad
s_{\rm early}=s_{\rm even}+10u^3(1-u)^3,\quad
s_{\rm late}=1-s_{\rm early}(1-u).
$$

The grip position in centimetres is $(35+20s,110+30s)$, with a level hand. At $u=0.5$ the three progress values in early, even and late order are $0.65625,0.5,0.34375$. Their speed maxima occur at $u=0.4,0.5,0.6$. The late curve mirrors the early curve in time. These are illustrative timings, with no claim that a specific emotion follows from a polynomial. [Chapter 20](20-graphs.md) distinguishes pace, path and playback.

For the 40-frame revision let $u=f/40$ with $f$ measured in timeline frames. The protected original at frame 20 has $(s,s',s'')=(0.65625,1.875,-3.75)$, where primes differentiate with respect to $u$. To demonstrate a possible correction, linearly interpolate the following values of $s''$ up to frame 20. These are internal control points for the example, not required artist keys.

| Frame | 0 | 0.5 | 5 | 12 | 16 | 18 | 20 |
|---|---:|---:|---:|---:|---:|---:|---:|
| $s''$ | 0 | 5.733966746 | 5.733966746 | 6.808140790 | 0 | −3 | −3.75 |

Start from $s=s'=0$. Over an interval of normalised width $h$ with acceleration values $a,b$ at its ends, integration of a straight line gives

$$
s_{\rm next}=s+hs'+h^2(2a+b)/6,\qquad
s'_{\rm next}=s'+h(a+b)/2.
$$

The repeated plateau and the value at frame 12 are the two unknowns chosen to match position and speed at frame 20. The endpoint acceleration is fixed. The sign change of $s''$ fixes peak speed at 16. From 20 onward use the original curve exactly. The local solution is one constructed alternative with continuous acceleration. Jerk can jump at the knots. It is not a minimum-change guarantee.

With duration $T=40/60$ s use $\dot s=s'/T$ and $\ddot s=s''/T^2$. The [inverse-dynamics calculation](14-arm.md) gives sampled peak magnitudes of 14.137, 7.978 and 1.729 N m at the shoulder, elbow and wrist against 14.5, 8 and 2 N m. Sampling at 4,000 and 40,000 equal intervals, including every knot, agrees to those digits. The greatest sampled change is about $0.0119601$ of the 360.555 mm path, or 4.312 mm. The elbow margin is roughly 0.022 N m. This check uses the torque-limited model from [chapter 25](25-arm-workflow.md). The [seven-muscle reach](49-planned-reach.md) has different dynamics and needs its own replay.

## 60.9 Research behind the interaction

- [Witkin and Kass, Spacetime Constraints](https://publications.ri.cmu.edu/spacetime-constraints) connect task requirements, desired performance and physical resources over time. The priority order in this chapter is our proposed product decision.
- [Witkin and Popović, Motion Warping](https://publications.ri.cmu.edu/motion-warping) show how sparse edits can preserve detail in an existing motion. A warped result still needs contact and strength checks if the artist requests physical validation.
- [Guay et al., Space-Time Sketching of Character Animation](https://graphics.cs.wisc.edu/Papers/2015/GRGC15/) demonstrate sketching and refining a coordinated action. A sketch supplies performance guidance without proving 3D feasibility.
- [McCann, Pollard and Srinivasa, Physics-Based Motion Retiming](https://publications.ri.cmu.edu/physics-based-motion-retiming) study timing edits on a given path under physical requirements. Our local arm correction is a separate worked construction.
- [Disney Research, Tangent Space Optimization of Controls for Character Animation](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/) explores control edits under positional constraints. It is relevant to preserving selected poses while changing interpolation.
