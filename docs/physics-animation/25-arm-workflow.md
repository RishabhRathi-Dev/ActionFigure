# 25 · Directing the loaded arm, from first key to approved take

[Master design](README.md) · [Arm derivation](14-arm.md) · [Controls](19-controls.md) · [Timing graphs](20-graphs.md) · [Physical conditions](16-condition.md) · [Review tests](22-review.md) · [Blender workflow](28-blender-host.md) · [Standalone workflow](30-standalone.md)

**The shot.** A character already holds a 1 kg object. Raise the grip 30 cm and bring it 20 cm forward in one second. Keep the hand level. Come to rest without bouncing, then hold for half a second so that we can inspect the load.

The 30-frame hold is an editorial choice for this walkthrough. The initial pose, dimensions, masses and timing of the reach come from [chapter 14](14-arm.md). These are proposed interactions for ActionFigure. All numeric traces below are calculations for the ideal reference motion. A live performance would require a separate physics rollout and measurements.

## 25.1 Set up the actor once

[The seven-muscle schedule](49-planned-reach.md) compares excitation, activation and tension across this movement with a revised timing curve. [The planner](48-muscle-planner.md) explains how an artist can lock the path, deadline or exact clock.

For the physical calculation behind the controls, see [the timestep equations](46-coupled-step.md) and [the moving arm and supported hold](47-arm-step.md). The latter adds a shelf and distinguishes an active force scale from a cap on total cable tension.

Choose the grip marker on the hand. It is 10 cm in front of the wrist along the hand. Bind the example load there with its centre at the grip and include its mass once. For this example the attachment is assumed strong enough. A real prop needs its centre of mass, inertia and grip limits. Show the wrist and grip as separate markers so it is obvious which one the animator is dragging.

Use the side view, with X forward and Z up. Locate the shoulder centre at (0, 1.40) m. The upper arm and forearm measure 30 cm and 25 cm. The hand, upper arm and forearm masses are 0.4, 2 and 1 kg respectively. The physical model already contains these values and its allowed joint ranges. The animator should see the load, permitted motion and condition without having to enter the inertia of every segment.

For the first take, fix the **position** of the shoulder centre and let the upper arm rotate. Allow elbow bend and wrist rotation. Keep the existing bend direction. The fixed support is a test assumption. It carries the reaction. Use the full character and its actual contacts when evaluating a shift, brace or step.

Select **Physical** and require the grip to arrive level and at rest. Do not attach the grip to an invisible world anchor. That anchor could carry the load, hiding whether the shoulder can hold it. [Joint tracking and constraints](14-arm.md) · [Authority and assistance](19-controls.md)

### Movement editor settings for this take

| Field | Original reach | Farther reach in §25.9 |
|---|---|---|
| Movement type and subject | Reach with the right-hand grip in world space | Same marker and reference space |
| Path and timing | Straight, smooth, 60 frames from A to B | Same duration as a first request. Check feasibility again |
| Arrival and orientation | Stop and hold, keep the hand level throughout | Preserve these requirements |
| Effort and condition | 100% permitted effort, healthy start | Same available capacity |
| Physical mode and assistance | Physical, no additional external assistance, fixed shoulder test fixture declared | Physical, use the character's real supports to move the shoulder |
| Fingers | Maintain grip | Maintain grip |
| Wrist, elbow and shoulder rotation | Automatic | Automatic |
| Shoulder translation and torso | Locked | Automatic within the rig's limits |
| Legs | Locked for this arm-only test | Allow if necessary. Prefer one right-foot step with the left foot planted if feasible |

These permissions determine what the planner may change. For a different take, prefer upper-body movement, forbid foot motion, allow the other hand to brace or lower the priority of the silhouette. Use [the participation settings in §19.1](19-controls.md) to distinguish voluntary choices from physical changes to the rig.

## 25.2 Put two keys on the timeline

At 60 fps, frames 0 and 60 are separated by 60 intervals. The timing applies to physical motion. Leave the viewing speed at normal while assessing effort.

| Time | What you do | What the system should store or infer |
|---|---|---|
| Before frame 0 | Choose **Start in equilibrium** for a fresh stationary shot or **Continue from previous take** for an existing motion | Resolve initial tensions or motor effort needed to hold the load. Carry over real state if the shot continues an earlier take |
| Frame 0 | Capture A at (0.35, 1.10) m | Starting grip pose, velocities and existing attachment. If already supplied by the previous shot, use its state directly |
| Frames 0–60 | Select a straight path and smooth rest-to-rest timing. Require the hand to stay level | One progress curve controls both position coordinates. Zero endpoint speed and acceleration apply to the reach |
| Frame 60 | Drag the **grip** to B at (0.55, 1.40) m and select **Arrive and hold** | The implied wrist target is (0.45, 1.40) m. Preserve the incoming elbow branch |
| Frames 60–90 | Extend the hold through frame 90 | Maintain position, orientation and grip under load. Frame 90 is the end of the hold span. A new joint pose key is unnecessary |

The hand's angle is fixed relative to the **world** for the whole interval. A free wrist joint can still rotate relative to the forearm. Keep these two settings separate. An elbow angle key would remove freedom which this particular three-joint planar task has already used.

![Two hand keys and the three automatically calculated intermediate reference poses](figures/arm-poses.svg)

**Review the shape before opening any technical graphs.** The elbow bends a little more as the hand rises, then extends. The wrist turns back so the grip stays horizontal. The endpoint lies above and ahead of A. If the elbow flips or the load tilts, first check the marker, branch, local axes and reference space.

### Keyframe checklist

| Track | Keys you author for the original shot | What the system supplies |
|---|---|---|
| Grip position and arrival | A at 0, B at 60. An inherited start can supply A | All intermediate target positions and the actual or predicted arrival error |
| Timing | The two endpoint times already on the grip keys, a smooth preset and the hold end at 90 | Progress, speed, acceleration and jerk over the interval |
| Orientation and grip | One maintained level-hand requirement and the existing grasp | Wrist compensation and the reactions needed to keep holding the object |
| Shoulder, elbow and wrist rotations | No individual rotation keys | Joint positions, rates and accelerations on the chosen branch |
| Muscles, springs and forces | No manual tension, spring correction or external force keys | Required torques, effort allocation where modelled and corrective forces during tracking |
| Balance, stress and damage | No additional keys in the baseline | Support reactions for the fixed fixture. Full balance needs a whole body. Stress and load-driven damage need corresponding structural data and failure laws |

The inspector should let the animator overlay **Requested movement**, **Calculated reference** and **Simulated movement**. Select a feature such as the grip and compare its world position in all three. Use separate panes for the calculated joint angles and required effort. Until the take is simulated, leave the simulated trace empty.

## 25.3 Scrub what was calculated

| Frame | Travel completed | Grip (forward, height) in cm | Shoulder | Elbow | Wrist |
|---:|---:|---|---:|---:|---:|
| 0 | 0% | (35, 110) | −90.00° | 90.00° | 0.00° |
| 15 | 10.35% | (37.07, 113.11) | −85.69° | 92.63° | −6.94° |
| 30 | 50% | (45, 125) | −64.17° | 92.87° | −28.69° |
| 45 | 89.65% | (52.93, 136.89) | −38.67° | 77.38° | −38.72° |
| 60–90 | 100% | (55, 140) | −31.59° | 70.53° | −38.94° |

These are relative joint angles in the chapter's convention. They sum to zero before rounding because the hand stays level. The intermediate rows are inspection samples. There are no extra pose keys at frames 15, 30 or 45.

The system first chooses the point on the path at each time. It subtracts the hand offset, solves the two-link triangle, and recovers wrist rotation from hand orientation. The elbow reaches 94.7065° when progress is $4/13$. Solving $10u^3-15u^4+6u^5=4/13$ gives frame **23.66**. Maximum grip speed occurs later, at frame **30**. The calculation follows from [§§14.3–14.6](14-arm.md) and the [path and time distinction in Modern Robotics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-1-of-2/).

**Try a deliberate conflict.** At frame 30 the wrist must be 35 cm forward and 15 cm below the shoulder. Its squared radius is $0.35^2+0.15^2=0.145$ m². Forcing a 90° elbow gives $0.30^2+0.25^2=0.1525$ m². Those cannot both be exact. If you want a different silhouette, relax the path, change the tilt or permit shoulder motion. A three-dimensional rig may also have an elbow swivel that moves the elbow around the shoulder-to-wrist line while keeping the bend angle unchanged. [Elbow circle](14-arm.md)

## 25.4 Which graphs should you touch?

The proposed graph editor has four roles. **Input** changes the model or reference. **Target** requests an outcome. **Limit** constrains what may happen. **Result** records a computed quantity. The same physical quantity can appear more than once, with different roles. Overlay requested and measured normal force as separate traces in newtons, with a shared sign convention and reference frame. A pressure trace uses pascals and requires a defined contact area. See [the 19 graph groups in §20.6](20-graphs.md).

| Graph or track | What the animator changes | What is automatically recalculated |
|---|---|---|
| Progress over time | Ease, accent, hesitation, pause and finish time | Reference grip position, speed, acceleration, jerk and all downstream demands |
| Path and path offsets | Arc, clearance waypoint, endpoint or moving reference | Path length, curvature, intermediate poses, potential collision and revised timing |
| Hand orientation | Pitch, roll or permitted tilt, with the chosen reference frame | Wrist centre, required wrist rotation, other joint adjustments and prop leverage |
| Elbow and shoulder preferences | Bend side, swivel or pole target where valid, permitted shoulder travel, torso participation | Feasible pose nearest the preference, conflicts and load redistribution |
| Speed or acceleration | A physical bound, a target at a beat or an alternate way to specify timing | Compatible timing or an explicit disagreement with the keyed distance and duration |
| Joint drive | Tracking stiffness, damping, effort ceiling, preload or voluntary bracing | Combined feedforward and corrective torque, saturation, lag, recoil and settling |
| Muscle | Optional excitation, recruitment preference, retained force capacity, activation delay | Activation and routed forces under the chosen muscle model. A simple joint motor has no individual muscle trace |
| Condition | Weakening, loss of active drive, rupture, joint restriction, fracture or a threshold | Remaining connections, support choices, reaction loads and new motion |
| Contact | Contact window, stick or slide, normal force, grip strength, release or break rule | Gap, actual contact time, force, slip, impulse and whether the load can still be carried |
| Computed results | Select a result and turn it into a new **target** if an edit is desired | Solve again and keep the previous take for comparison. Never overwrite an observed force by drawing over it |

### Pick one clock for a path

With the straight path and level hand, grip position in centimetres is $(35+20s,110+30s)$. Change $s$ to re-time the whole movement. For a straight-line move, progress and speed are two views of the same motion. The area under physical speed must equal 36.0555 cm. If you draw a new speed curve, normalize it only when it was intended as a shape. For exact speed values, check the area and resolve incompatible distance or time keys.

Editing X and Z individually is useful when you want to lift first and reach forward later. It changes the **path**. Moving a progress handle while retaining the linked path changes the **pace**. Retiming a baked take for slow-motion playback changes the **presentation**. Label these operations separately. [Chapter 20](20-graphs.md) gives their derivatives and the meaning of tangent handles. [Disney Research](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/) examines animation curve editing under positional constraints.

### Two alternate graph edits

**Lift first, then extend.** Keep the two endpoint keys and add a world-space grip waypoint at frame 30. Set forward position to 37 cm and height to 135 cm. The original straight reach put the grip at (45, 125) cm at frame 30. The requested waypoint is 8 cm farther back and 10 cm higher. Allow the path to curve, set the incoming and outgoing tangents for a pass-through or request a pause, and recalculate every affected joint and effort. The straight-line constraint would conflict with this waypoint.

**Draw speed in physical units.** Return to the original straight path. In a separate take enter these desired scalar speeds and choose linear interpolation between samples.

| Frame | 0 | 10 | 20 | 40 | 60 |
|---|---:|---:|---:|---:|---:|
| Speed (m/s) | 0 | 0.3 | 0.7 | 0.4 | 0 |

At 60 fps, averaging the two endpoint speeds of each linear segment and multiplying by its duration gives

$$
D=0.15(10/60)+0.50(10/60)+0.55(20/60)+0.20(20/60)
=0.358333\ldots\ {\rm m}.
$$

The requested travel is $\sqrt{0.20^2+0.30^2}=0.360555\ldots$ m. The keys fall **2.22 mm short**. Show that discrepancy. The animator can change the speed keys, extend time, move B, accept a tolerance, or treat the curve as a relative shape and authorize rescaling. Changing tangent smoothing can also change the area. Recheck the distance after smoothing and the acceleration at the joins before accepting the new take. [Timing and derivatives](20-graphs.md)

## 25.5 Make it fast, then slow

[Chapter 61](61-creative-planner.md) uses this arm, load and deadline to compare four acting choices. [Watch them in sync](figures/arm-performances.gif) or [compare progress and speed](figures/arm-acting-curves.svg).

[Chapter 60](60-directing-motion.md) adds a late version and a local alternative for the 40-frame deadline below. The artist can protect the middle pose and the entire finish while allowing an adjustment near the beginning.

Duplicate the take. Keep A, B, the 1 kg load, arrival at 60, the straight path, level orientation and half-second hold. In the second take choose an earlier speed peak. For reproducibility use the [early curve in §20.2](20-graphs.md), with $u$ the share of elapsed reach time.

$$
s_{\rm smooth}=10u^3-15u^4+6u^5,\qquad
s_{\rm early}=20u^3-45u^4+36u^5-10u^6.
$$

| What you see | Evenly eased | Fast then slow |
|---|---:|---:|
| Peak hand speed | 0.6760 m/s at frame 30 | 0.7476 m/s at frame 24 |
| Frame of greatest elbow bend | 23.66 | 19.64 |
| Progress at frame 30 | 50% | 65.625% |
| Grip at frame 30 in cm | (45, 125) | (48.125, 129.6875) |
| Elbow at frame 30 | 92.87° | 88.67° |
| Peak required elbow moment | 6.750 N m | 7.142 N m |
| Shoulder moment during final hold | 13.325 N m | 13.325 N m |

The hand reaches the same place at the same time in both. At frame 30 it is already 3.125 cm farther forward and 4.6875 cm higher in the second version. The elbow opens sooner. The greater early effort is a consequence of your timing edit. You have not changed how strong the character is.

### A deadline that distinguishes the two performances

Move arrival from 60 to 40 and let the end of the half-second hold follow to 70. Recalculate the motion in physical time. The evenly eased version now asks for 7.903 N m at the elbow. The early version asks for 8.780 N m against a limit of 8. The first loss of elbow authority in the early version occurs around frame 2.67, well before the hand looks close to its goal.

![Two progress graphs and the calculated elbow moment. Only the earlier accent exceeds the 8 N m limit at 40 intervals.](figures/arm-edit.svg)

| Arrival frame from 0 | Timing | Peak shoulder N m | Peak elbow N m | Peak wrist N m | Result against 14.5, 8 and 2 N m |
|---:|---|---:|---:|---:|---|
| 60 | Even | 13.325 | 6.750 | 1.385 | Within the sampled limits |
| 60 | Early | 13.325 | 7.142 | 1.470 | Within the sampled limits |
| 40 | Even | 13.325 | 7.903 | 1.645 | Narrow elbow reserve |
| 40 | Early | 13.325 | 8.780 | 1.836 | Elbow exceeds limit |
| 46 | Early | 13.325 | 8.061 | 1.675 | Elbow still exceeds limit |
| 47 | Early | 13.325 | 7.967 | 1.654 | First whole-frame duration passing this sampled early profile |
| 48 | Early | 13.325 | 7.879 | 1.635 | More elbow reserve than at 47 |
| 30 | Even | 15.288 | 9.517 | 2.009 | All three exceed a limit at some point |

**An animator's decision.** If the sound cue at 40 is fixed, keep the even profile or try an earlier start. Starting eight frames earlier gives the early profile 48 intervals and preserves the cue if the preceding shot allows that change. If the start is fixed and the style matters more than the cue, extend the duration. If both are fixed, permit another path or some body participation and recalculate. The fact that one timing exceeds a limit cannot rule out every other movement.

**How these values were checked.** Evaluate 10,001 equally spaced phases per take under the ideal inverse dynamics of [§§14.5–14.9](14-arm.md). An independent geometry check locates the elbow as the meeting of the shoulder and wrist circles. For wrist vector $w$, let $k=(\|w\|^2+a^2-b^2)/(2\|w\|^2)$ and $Pw=(-w_z,w_x)$. Then $E-S=kw-\sqrt{a^2/\|w\|^2-k^2}\,Pw$ on this branch. This follows by projecting each radius onto the wrist line. Centre accelerations and absolute angular accelerations from that construction give the same baseline moments to the shown precision. The peak search is numerical. A speed, power, activation, contact or tracking limit can require more time. These are inverse-dynamics predictions, with no actual measured force overlay. See [Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/).

## 25.6 What happens after you choose Preview?

1. **Build the reference.** Resolve marker and orientation keys, contact windows and time. Find the instantaneous wrist, elbow and shoulder poses. Retain angle continuity.
2. **Check what the movement asks of the arm.** Calculate joint rates, accelerations, load moments and support reactions. Compare them with the selected rig. Report the first disagreement, peak excess and alternatives.
3. **Allocate effort.** For bounded motors compute torque requests. For the illustrative pair of shoulder cables, choose the minimum squared tensions with the required 10 N opposing preload. A more complete model uses actual routing, capacity, activation and passive elements. Multiple internal forces can realize one net torque.
4. **Track under load.** Use predicted torque plus spring and damping corrections for pose and rate differences. Enforce the combined limit. In a physical rollout evaluate contacts, activation and damage along the way. The realized motion may depart from the reference. Large reference loads do not cause damage unless a physical connection actually experiences the triggering measure.
5. **Check the hold.** In the original take at frame 60 all joint speeds are zero in the reference. The arm still needs about 13.325, 4.801 and 1.177 N m at the shoulder, elbow and wrist. The grip has to keep carrying the load.
6. **Compare.** Display the desired marker, the calculated reference and the realized marker together with orientation, residual speed, drift, effort and any simulated impacts or condition changes. When a simulation has not been run, label the traces as predictions and leave the measured result empty.

A spring that pulls only when the angle is wrong needs an error to carry weight. [§14.10](14-arm.md) shows a separate locked-elbow test where an uncompensated shoulder spring lets the grip drop about 7 cm. Supporting the predicted gravity moment at the target can remove this static offset. Changing damping alone cannot supply a missing static torque.

## 25.7 Alternative take A · Show weakness during the hold

Return to the original 60-frame version. Keep B through frame 90. On frame 72, key only the positive shoulder actuator's retained capacity from 100% to 90%, as a stepped story event. Keep the 10 N opposing preload fixed. No pose key belongs at 72.

At B the needed positive cable tension is $10+13.32525/0.05=276.505$ N, or about 92.17% of the assumed 300 N maximum. At 90%, available tension is 270 N. The arm can now supply $0.05(270-10)=13.0$ N m. The shortfall is 0.32525 N m. A longer approach cannot fix this static condition.

The first visual change is a consequence of the new acceleration or other reactions. An instantaneous strength key alone does not jump the pose or velocity. Choose which response the story allows. The figure might lose height, move the shoulder forward, take support, bring in the other hand or let go. If the grip must remain level and stationary and all other assistance is forbidden, the take is infeasible. No unique sag distance follows from the deficit.

A **weak drive**, **loss of activation**, **severed tendon**, **failed joint stop** and **fractured bone** are different controls. A weak drive can still pull. Inhibition can leave passive resistance. A severed tendon loses that connection. A failed stop can permit extra angle while leaving the hinge intact. A fractured segment cannot be used as an intact load-bearing link. Choose the structure and event, then inspect the consequences in [chapter 16](16-condition.md).

## 25.8 Alternative take B · Press a surface at the same B

Restore the healthy arm. Keep the original load and introduce a fixed vertical surface just touching the grip marker at B. Assume frictionless normal contact and no other new supports. Keep height and orientation controlled. Allow the surface to constrain horizontal motion. Once contact is established, request 0 to 30 N in the forward direction over frames 60–72, hold through 84 and taper to zero by 90. Release the normal contact and give the hand a withdrawal target only if the shot needs visible withdrawal. Zero force alone does not imply separation.

| Frame | Forward force target | What is keyed |
|---:|---:|---|
| 0–60 | 0 N | No pressing force during approach. Start the contact track at verified touch |
| 66 | 15 N | Intermediate value from a linear ramp. Add a key only to change or pin the ramp |
| 72 | 30 N | End the rise |
| 84 | 30 N | End the sustained press |
| 90 | 0 N | End the release ramp |

If the surface is missed or reached late, flag the mismatch. The editor should never apply free-space thrust to satisfy a missing contact-force target.

The setup differs from [the separate door shot](20-graphs.md). At this B, the forward horizontal force line passes through the shoulder and wrist heights. The marker is 0.157135 m above the elbow. For requested forward force $F$ the surface reaction on the hand is $(-F,0)$ in the X–Z plane. It creates a positive elbow moment of $0.157135F$ N m and no extra moment about the shoulder or wrist. Under static conditions,

$$
\tau_e=4.80145-0.157135F.
$$

At a 30 N press the required net elbow drive is about **+0.0874 N m**. The surface helps counter the gravitational moment about this joint. The mount must still react to the horizontal load. A character with feet must pass its own balance and traction tests. Small actuator torque can coexist with substantial joint force. The separate door example uses a 0.20 m lever and neglects uncompensated gravity, so it has different effort requirements. [Force transmission](15-demand.md) · [Hybrid motion and force control](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-6-hybrid-motion-force-control/)

## 25.9 Alternative take C · Move B farther away

Keep A. Change only the forward coordinate of B to 70 cm. The fixed arm has 65 cm total length. The system should flag the 5 cm miss before playback and show the reachable boundary. With the original timing and fixed base it would encounter the straight-arm singularity near frame 42.70. If the shot requires 20° of spare bend, the limit occurs near 41.52. The planner should anticipate these limits.

Permit shoulder movement, then torso lean, then a step as the shot allows. Maintaining 20° of bend at unchanged shoulder height takes 5.83 cm of advance. Holding the load at the stated 14.5 N m net shoulder limit needs about 10.32 cm of advance at that height. A completed 12 cm shoulder shift has about 0.423 N m static shoulder margin. The 12 cm measures shoulder travel. Foot placement requires a separate decision.

For an isolation test only, move the shoulder forward by $0.12s$ m and keep the height fixed. Following [§14.16](14-arm.md), the quarter-phase reference moments become approximately (9.631, 6.634, 1.380) N m over one second. In half a second they become (18.550, 9.128, 1.987) N m. A successful final pose cannot guarantee that the arm can execute a fast transition into it. A planted character must produce the moving base through feasible leg and torso motion. [Support planning](17-locomotion.md) · [Real-time checks](18-realtime.md)

## 25.10 Approve and deliver

Watch the silhouette at speed, then stop on the change of elbow direction, peak load, arrival and end of hold. Check the grip and its visible prop in world space. Compare requested and achieved paths, residual velocity, joint limits and saturation, unintended sliding, failure events and any outside assistance. If a mandatory key was missed, preserve the last approved take and make the conflict explicit.

For a cinematic, retain the editable intent, bake a separate evaluated skeleton and prop take, then recheck the same markers in the receiver. For interactive continuation, also preserve velocities, contact ownership, current condition, internal spring state and a compatible controller. A pose at frame 72 cannot reveal whether this arm still has enough strength to hold the next frame. [Handoff tests](23-interchange.md) · [Acceptance checklist](22-review.md)

[Back to the master](README.md)
