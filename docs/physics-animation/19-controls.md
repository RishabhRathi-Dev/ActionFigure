# 19 · What an animator controls

[Master design](README.md) · [Physical conditions](16-condition.md) · [Graphs and door shot](20-graphs.md) · [Movement examples](21-movement.md) · [Review](22-review.md)

**The design should let an animator direct an outcome before touching a joint curve.** Select the actor and the part that matters, mark a destination, choose the time, describe what should happen at arrival and decide how much freedom the system has. A figure resting its palm against a door, punching through it and using it to arrest a fall can share exactly the same hand position and frame. Their contact, permitted effort and continuation differ.

The controls, defaults and interface below are **a design proposal**. Mathematical precedents include [Witkin and Kass on spacetime constraints](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf), [Disney Research on editing character interpolation subject to positional constraints](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/), [Modern Robotics on time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-1-of-2/) and [MIT on optimization through contact](https://underactuated.mit.edu/contact.html). These sources do not establish that this exact interface exists or that users prefer it.

For a worked example with exact frames, control choices and reference values, see [the animator’s arm walkthrough](25-arm-workflow.md).

## 19.1 The minimum useful interaction

[Chapter 53](53-placement-controls.md) extends this control scheme to generating and protecting a muscle layout, including the difference between preserving a path and requiring it to carry load.

### Four levels of animator control

An animator can finish the [loaded reach](25-arm-workflow.md) at level 1 using a prepared character. Each later level exposes additional choices for the same take. Opening a level preserves existing keys, the physical model and the last approved result.

| Level | What you direct | When to use it on the arm |
|---|---|---|
| **1 · Intent** | Subject, marker, start state, destination, duration, arrival and hold | Place the grip at A and B. Ask for a level arrival at frame 60 |
| **2 · Performance** | Path, timing, speed, effort, anticipation, follow-through, posture and permitted body participation | Lead with the lift, move the speed peak earlier or allow a lean |
| **3 · Physical behaviour** | Muscle capacity, springs, damping, contact, applied force, fatigue and damage | Weaken one shoulder drive at frame 72 or ask for a 30 N press after touch |
| **4 · Technical direction** | Individual actuators and joint constraints, physical limits, optimization priorities, error tolerances and solver diagnostics | Pinpoint the first elbow limit crossing, compare preload choices or check whether support comes from a hidden pin |

The levels organize detail. The separate **Physical**, **Assisted** and **Authored** choices in §19.6 determine which mechanisms can move the character. Opening technical controls never grants an outside force.

### Start a new movement

| Action by the animator | Information retained | Question the physical model can then answer |
|---|---|---|
| Select actor, group or object and a marker | Which body, socket, surface point or aggregate is the subject | What should match the target? |
| Set A or start from the incoming state | Physical time, pose, rates, load, attachments and condition | Can this action follow the previous one continuously? |
| Place B on a frame, object or region | Position, orientation axes, reference frame, acceptable region | Does the target move and what counts as a hit? |
| Set duration or arrival window | Exact frame, permitted range or a request for the earliest feasible time | How long is available for preparation, travel and braking? |
| Choose arrival behaviour | Stop, hold, pass, strike, bounce, grip, land, release, follow or settle | Which velocities, forces or transitions matter at B? |
| Choose style and allowed adaptations | Pace, firmness, effort, allowed participants, contact policy and what can change first | Which feasible solution is preferred? |
| Select a part's physical condition when needed | Existing weakness, loss of drive, fatigue, damage, yield or break event | What can the character still do before and after the event? |

The incoming take, calibrated rig and environment can fill most fields. If the animator only supplies A and B, preserve known incoming velocities and contacts. Offer a **visible provisional interpretation** such as “resting hand, arrive and hold, automatic duration, steps allowed.” For a free prop, propose a release and pass-through with an explicit flight assumption. For a passive object lying still, ask what supplies the launch through the editable action description. A silent applied force would change the scene's explanation.

**A useful A-to-B command can have no displacement.** Keep a foot at the same point while transferring load. Rotate a tool twice. Brace for a collision. Sustain 30 N. Breathe. Let a cape settle. A time interval, changing internal state or specified winding distinguishes these actions from doing nothing.

### Set up the actor once, then choose the shot

| Where the choice lives | Settings | What carries forward |
|---|---|---|
| Character and rig | Bone hierarchy and skin influences, segment mass and inertia, collision shapes, joint axes, ranges and stops, muscle paths and tension limits, spring rest lengths, stiffness and failure laws, available contact regions | Reusable physical capabilities and deformation mapping. See [physical rig](13-rig.md) |
| Current take | Pose and rates, held prop and its mass distribution, support, activation, stored extension, fatigue, damage and broken connections | The starting state for a continuation. Changing the start time can change that state |
| Movement editor | Movement type, selected target and reference space, path, timing, arrival, maintained orientation, effort ceiling, physical condition, participation, physical mode and external assistance | Shot choices and explicit overrides. Change one take without altering the reusable rig |

**Selection.** In the viewport select the whole character, torso, right arm, upper arm, forearm, wrist, palm, an individual finger, a held object or an exact point on it. For a group, choose the feature to track. For example, select the arm to set participation and its grip marker to set the destination. Show the marker's offset from the wrist and the prop's centre of mass. Choosing a glass rim instead of a grip changes which point must follow the path.

**Start in equilibrium.** For an intended stationary start, request zero rates and find holding efforts, support reactions and compatible preloads subject to the current limits and attachments. Keep the existing damage and permanent stretch. If no static hold exists, identify the missing support or effort. **Continue from previous take** preserves the incoming state, including motion. A transition to rest then needs time and a braking mechanism. [Chapter 14, §§14.7–14.12](14-arm.md) gives the gravity and drive calculations.

### Tell the system which parts may participate

| Setting | Meaning | Example |
|---|---|---|
| Automatic | The solver chooses movement within available ranges, capacities and contacts | Bend the elbow and rotate the wrist as needed |
| Limited | Restrict movement, speed or effort to a chosen interval within the rig's physical capability | Allow up to 3 cm of forward shoulder travel |
| Passive | Disable active drive on the chosen axes. The part can move under gravity, inertia, passive tension and contact | Let the wrist yield when the hand is pushed |
| Unavailable | Exclude the specified action or load path, retaining any surviving physical connections | A severed tendon cannot pull. A disabled paw cannot be selected as a new support if support is prohibited |
| Locked | Hold specified degrees of freedom in a named frame. Show the reaction or effort needed to sustain a physical lock | Fix the shoulder centre in the test fixture and leave shoulder rotation free |
| Maintain grip or plant | Preserve the selected attachment or contact while it can support the required load | Keep the fingers on the handle or the left foot on its support |
| Prefer or avoid | Rank a body region, posture or support choice among feasible alternatives | Prefer upper-body movement, preserve the silhouette, avoid moving the feet |
| Allow if necessary | Try a wider set of movements only when the preferred option fails the declared tests | Permit one recovery step, favour the right foot or allow a brace with the other hand |

The animator can key these permissions over an interval. Give a physical controller time to unload a foot or engage a grip. A sudden lock on a moving joint may need an impulse. State whether reaching the object outranks maintaining the posture. A required left-foot plant remains mandatory even if the right foot cannot take the step. Report the conflict if no permitted alternative works. [Demand sharing](15-demand.md) · [Support planning](17-locomotion.md)

## 19.2 What belongs on screen

[The four arm performances](61-creative-planner.md) work through commitment, preparation, pause, drive, recovery and arrival controls. Protect a pose, its timing and the speed through it separately. A pose key need not create a stop.

**Default view.** Put the performance in the viewport and the protected beats on the timeline. Show what is selected, what will stay fixed and what the artist has allowed ActionFigure to change. Open the movement editor, graphs, physical inspector and condition controls on demand. [Chapter 60](60-directing-motion.md) shows how an animator can compare spacing and preserve an approved finish without opening the muscle controls.

Five editing areas let you change the shot. The physics inspector explains the result. For the full list of 19 graph groups, editable quantities, units and automatic results, see [chapter 20, §20.6](20-graphs.md).

| Surface | Everyday use | More detail on demand |
|---|---|---|
| Viewport | Pick a bone, marker, body or prop. Drag B, an aim axis or waypoint. Scrub predicted poses | Reach envelope, centre of mass, contact patch, grip axes, force arrows, obstacle clearance, stress locations, planned versus actual path |
| Movement editor | Choose arrival, timing, pace, effort, firmness, participating regions, balance and permission to adapt | Per-axis priorities, reference pose, preparation and recovery windows, allowed contacts and actuator policies |
| Timeline | Key a pose, goal, hold, grip, release, condition change or phase duration | Contact intervals, event dependencies, tolerances, retiming pins, observed events and mismatch markers |
| Physical condition editor | Select a muscle group, bone, joint, spring or connection and choose its state | Activation, maximum tension, fatigue, residual stretch, slack, separate load limits, fracture behaviour, history |
| Graph editor | Optional advanced editing of pace, target or effort, with result overlays | Force, reaction, excitation, activation, momentum, limits, damage, phase, derivatives and integrals |
| Physics inspector | Explain the first missed target in plain language and physical units | Wrench balance, violation history, feasibility assumptions, convergence, energy changes and export comparisons |

Weakening a muscle, disabling a joint drive or breaking a bone should be accessible from the selected body region without opening the graph editor. Graphs are useful when the *shape over time* matters. A timeline marker says when capacity changes. A curve can describe a slow recovery. The inspector explains why the object slipped.

## 19.3 Define a keyframe precisely

A key can express an instantaneous condition, an event with a before and after, or a requirement maintained over a span. Each uses the following information as relevant.

| Property | Editable choices | Example |
|---|---|---|
| Subject and feature | Body COM, root, effector, surface, tool tip, gaze, muscle, connection, paired markers | Hammer head relative to nail |
| Reference space | World, parent, body, target, surface tangent frame, moving platform or camera | Palm fixed in handle coordinates while the door turns |
| Time domain | Seconds, frame and frame rate, normalized movement phase, cycle phase, or time relative to an event | Release 3 frames after the actual catch |
| Temporal extent | Instant, earliest/latest window, interval, minimum dwell, transition duration | Land between frames 70 and 74, stay planted through 95 |
| Value | Scalar, position, orientation, direction, velocity, force, load bound, condition or discrete event | Approach along surface normal with 0.1 m/s closing speed |
| Axis or component mask | Free or specified translation axes, aim cone, permitted twist, contact normal or tangent | Align palm normal while allowing wrist roll |
| Tolerance | Distance, angular cone, time, force band or a geometric region | 5 mm hand error and 3° aim tolerance |
| Authority | Free, preferred, required, limited or authored override | Required foot contact, preferred head aim |
| Priority and influence | Strict order for competing goals, relative weight within a level, blend interval | Maintain grip before matching elbow silhouette |
| Interpolation and continuity | Hold, linear, smooth, custom tangents, periodic, one-sided impact rates | Continuous position across release, recorded velocity jump only if impulsive |
| Response to failure | Permitted relaxation, alternative limb, step, delayed event, release, miss or deliberate assistance | Allow a later arrival before allowing either foot to move |
| Provenance | User key, inferred default, planned result, measured playback or baked sample | A simulated contact frame remains distinguishable from a keyed deadline |

**A moving target changes the velocity condition.** If the target has origin $x_T$, rotation $R_T$ and constant local offset $r$, its point is $x_T+R_Tr$ and its velocity is $v_T+\omega_T\times R_Tr$. A zero relative grip velocity can require rapid motion in the world. If $r$ itself is animated add $R_T\dot r$. For a rotating door at 1 rad/s, a handle 0.8 m from the hinge moves at 0.8 m/s. Setting world velocity to zero at contact loses that match. See [rigid point motion](01-mechanics.md).

A **camera-space** goal can specify a screen region or silhouette while leaving depth free. Check depth, occlusion, physical collision and support in world space. Changing the camera can change the optimum without changing gravity. Do not treat pixels as metres in a common cost. [Chapter 12](12-motion-selection.md) discusses perceptual criteria.

## 19.4 Control dictionary

Ranges below describe useful control semantics. No single biological range is assumed. Values such as a normalized effort fraction are meaningful only with a reference capability stated.

### Path, time and arrival

| Control | Representation | Consequence and check |
|---|---|---|
| A, B and waypoints | Positions in m, absolute or relative transforms, regions, permitted corridors | Establishes geometry. Collision and reach must hold *between* keys |
| Path shape | Straight line, arc, user spline, surface path, free with guide points | Curvature creates normal acceleration even at constant speed |
| Heading and facing | Aim vector, up reference, rotation, tolerance, roll freedom | Travel direction can differ from gaze, chest, wheel or wing orientation |
| Winding | Signed turns plus start and end orientation | Same endpoints allow zero, one or many turns. Check angular velocity and torque |
| Time and timing pins | Physical duration, arrival window, beats, hold length, synchronization groups | Determines rates, impulse opportunities, cycle phase and whether a solution exists |
| Pace | Uniform, ease in, ease out, fast then slow, early or late accent, custom progress | Changes acceleration and load. Compare [timing plots](20-graphs.md) |
| Arrival speed and spin | Relative or world linear velocity in m/s, angular velocity in rad/s, approach direction | Stop, fly-by and impact have different endpoint equations |
| Acceleration and jerk | Per-axis or magnitude limits in m/s² and m/s³, angular equivalents | Limits changes in effort during smooth phases. Use impulse quantities for instantaneous impacts |
| Preparation | Start window, allowed backswing, crouch depth, pre-tension, leading body region | Builds momentum or stores energy before the main movement |
| Follow-through | Distance, angle, carry-through time, optional overshoot, stopping zone | Provides room to dissipate momentum and avoid a frozen endpoint |
| Recovery | Return pose, duration, allowed extra support, acceptable residual oscillation and dwell | Determines the initial state for the next action |

### Effort, compliance and style

| Control | Suggested meaning | What it cannot guarantee |
|---|---|---|
| Effort ceiling | Fraction of currently available active torque or force | An exact endpoint under every condition |
| Strength profile | Reference active force or torque envelope by pose, speed and direction | More stiffness, better balance or immunity to breakage |
| Firmness | Desired resistance to deflection in chosen directions | More available actuator force once saturated |
| Damping | Resistance to relative rate, or damping ratio with a stated inertia model | A unique settling time for every contact mode |
| Precision | Task tolerances and permitted tracking errors | Genuine feasibility if the target lies outside reach |
| Preferred posture | Reference clip, pole direction, joint neutral angles, asymmetry and twist | Freedom to violate a hard grip or joint stop |
| Participation | Per-region permission, allowable range and preference cost | An exact percentage share for each joint under all poses |
| Coordination | Lead/lag time, sequencing, symmetry, phase offsets, counter-rotation | Independent control of coupled degrees of freedom |
| Impulse and intensity | Directed N s, angular N m s, duration and admissible contact patch | A unique peak force or contact duration |
| Energy and power | Work allowance in J, instantaneous mechanical power in W, available elastic energy | Physiological or battery consumption without an efficiency model |
| Rhythm | Frequency, cycle count, phase, amplitude, duty, variation and synchronization events | Translation without ground, air, water or another reaction |
| Expressive reference | Desired action line, silhouette, pose emphasis, relaxed or guarded posture | A unique conversion from an emotion into a physical coefficient |

A “heavy” performance can combine earlier preparation, lower acceleration, a wider support base and slower recovery with a higher physical mass. Show the mass change separately. A “snappy” performance can move peak speed earlier, shorten the braking interval and tighten endpoint tolerances. A “loose” performance can reduce tracking stiffness or allow more follow-through. These are editable artistic presets. A stiffness increase alone may worsen a numerical oscillation or increase transmitted load. See [joint tracking](11-characters.md), [energy accounting](13-rig.md) and [condition limits](16-condition.md).

### Contact, environment and interaction

| Control | Choices and units | Required observables |
|---|---|---|
| Contact intent | Avoid, allow, require, stick, slide, roll, plant, brace, grasp, release, bounce | Gap, time, material point, relative velocity, mode and impulse |
| Contact area and direction | Point, line, footprint, normal, tangent, permitted torsion | Centre of pressure, normal load, slip and moment reserve |
| Grasp | Paired frames, grip span, preload, translation/rotation locks, maximum forces, release rule | Relative drift, contact wrench, reaction on holder and any abrupt load change |
| Surface | Friction, restitution, compliance, moving support, adhesion if explicitly available | Slip speed, separation speed, pressure and energy loss |
| Balance | Desired COM region or velocity, permitted trunk motion, support margin, recovery objective | Projected COM when applicable, pressure, momentum and future recovery options |
| Support strategy | Allowed limbs, first contact preferences, sequence, placement zones, minimum stance and swing time | Foot or hand reach, load transfer, clearance and landing velocity |
| Environment | Gravity vector, air or fluid velocity field, gust envelope, density, exposure, surface motion | Resultant force and moment at actual relative velocity |
| External aid | Cable, rail, thruster, harness, guide force or hidden animation aid | Application point, counterpart where relevant, work, duration and visible disclosure |
| Obstacles and collision | Protected contacts, cushioning, clearance tolerance, self-contact pairs | Swept volume and first offending feature |
| Secondary motion | Attachments, allowed relative swing and twist, simulated resolution, drag, one-way or two-way response | Attachment force, penetration, overlap, residual motion and skin error |

[Chapter 5](05-forces-props.md) derives contact and environmental forces. [Chapter 17](17-locomotion.md) shows why an instruction to “keep balance” has to distinguish a static hold from a walking transfer, takeoff and recovery.

### Physical condition and damage

| Selectable region | Simple editor action | Independent advanced values | Physical interpretation |
|---|---|---|---|
| Muscle or motor group | Healthy, weakened, inhibited, fatigued, disabled, partially torn or ruptured | Capacity fraction, excitation, activation and delay, opposing drive, fatigue/recovery, passive tissue path | A disabled drive can leave a passive connection. A rupture can interrupt force transmission |
| Tendon or spring | Intact, slack, preloaded, stretched, permanently lengthened, damaged or broken | Rest/slack length, stiffness curve, damping, yield measure, hardening, residual extension, damage law, rupture event | Yield changes the unloading path. A complete break stops that connection transmitting force |
| Joint | Free within limits, restricted, locked, loose, dislocated or separated | Per-axis range, stop stiffness, damping, allowed reaction, retained restraints | A rigid lock can carry load. A separated connection cannot carry its previous joint reaction |
| Bone or structural member | Intact, weakened, damaged or fractured | Section shape, force/moment measures, failure envelope, split location, retained attachments and fragment collision | After fracture the original member is unusable as a continuous rigid support. Fragments retain mass and motion |
| Grip, strap or prop socket | Attached, slipping, fatigued, detached or snapped | Load and impulse limits, wear, ease of release, residual tether | Triggers a contact or topology change with consequences for both participants |
| Region-wide condition | Guard, avoid loading, prefer another limb, allow collapse, repair/reset | Participation costs, voluntary effort cap, permission to anticipate, reversible versus permanent state | A protective preference and a mechanical incapacity are separate instructions |

A simple control called **broken muscle** should show which force path is interrupted, whether passive restraint remains, and which joints lose torque as a consequence. Rewinding the playhead can restore an earlier state. A later healthy key on a permanently severed structure needs an explicit repair, reset or new take. [Chapter 16](16-condition.md) supplies the complete laws and examples. All damage quantities are for animation, with no claim of medical prediction.

### Muscle and spring controls in the physical condition editor

Select a single actuator or a named group. Show the affected joints and the connections that remain after a change. Keep the present condition visible in the viewport. The same property may be set once on the rig, overridden for a take or keyed over time when the model supports it.

| Control | Display units | Editing rule |
|---|---|---|
| Excitation and activation | 0–100% each | Key excitation to request recruitment. Calculate activation from its history and delay. A prescribed activation is a separate override that bypasses the excitation dynamics |
| Maximum strength | N for pulling elements, N m for a joint drive | Set a reference capacity for the relevant direction. Evaluate the chosen pose and speed dependence |
| Available capacity | 0–100% retained | Key a loss of capability or inspect a computed reduction. State whether fatigue is already included |
| Effort ceiling | 0–100% permitted | Cap the voluntary fraction of what remains. Raising this value cannot restore missing tissue or a disconnected drive |
| Stiffness | N/m or N m/rad | Shape the restoring force or moment against extension or angle. A nonlinear law can have a different slope at different extensions |
| Damping | N s/m or N m s/rad | Set opposition to relative speed. Check oscillation, lag and peak transmitted force |
| Rest length and slack | m, optionally displayed in mm | Define when resistance begins. Show residual set separately from the original unloaded length |
| Pre-tension | N | Specify initial tension or an equivalent starting extension. Check compatibility with rest length, attachment spacing and equilibrium |
| Fatigue and recovery rate | 0–100% fatigued and s⁻¹ for a first-order rate | Set initial fatigue and the model's recovery parameters. Recompute the evolving reserve when timing or load changes |
| Damage and yield | Model-specific measure, threshold and retained state | Identify whether force, torque, stress, strain, impulse or accumulated history governs a transition. Keep the measurement and its limit in matching units |
| Rupture, fracture or separation | Event frame or physical time | Select the affected path, failed restraint or fracture seam, then specify which connections survive |

**Authored damage** places a story event on the timeline. **Simulated damage** keys the material or failure law and lets actual loading determine the event. An observed crossing is a result. A predicted demand above capacity does not prove the material experienced that force. A failed joint stop may permit extra travel while the hinge remains attached. Complete structural separation removes the broken connection and leaves the pieces under the remaining loads. Compare the [unloading and rupture examples in chapter 16](16-condition.md) and the [timed release trial in chapter 24](24-workflows.md).

## 19.5 Translate controls into mathematics

For lead, follow, resistance and recovery controls, see [the whole-body planner](62-whole-body-performance.md). Pin a reference event, choose the visible direction and edit the other parts relative to that event.

**Effort versus condition.** For one independently limited drive, let $c(t)$ be the retained capacity, $e(t)$ the allowed voluntary fraction and $\tau_{\rm ref}(q,\dot q)$ the nonnegative available magnitude under reference conditions. A simple symmetric bound is

$$
|\tau_{\rm active}|\le e(t)c(t)\tau_{\rm ref}(q,\dot q),\qquad 0\le e,c\le1 .
$$

With 8 N m reference, 50% retained capacity and 75% permitted effort, the bound is 3 N m. Against a 0.20 m lever the maximum force in the isolated illustration is 15 N. Raising effort to 100% recovers 20 N. Restoring the damaged path is a separate change. Use directional limits for asymmetric drives, and avoid applying a capacity loss twice if the muscle model already includes it.

**Firmness versus precision.** For an isolated ideal linear spring, holding 30 N with at most 5 mm deflection requires $k\ge30/0.005=6000$ N/m if the spring alone supplies the load. Feedforward force can support the load at smaller error. Damping supplies zero force at zero relative velocity. A drive limited to 20 N cannot sustain the 30 N merely by increasing $k$. A tighter tolerance can turn a previous success into a reported miss without changing the simulated motion.

**Influence versus hard requirement.** Suppose two equally scaled soft references request 0.40 and 0.50 m. Minimizing $3(x-0.40)^2+(x-0.50)^2$ gives $x=0.425$ m. A hard lower limit of 0.46 m changes the best admissible value to 0.46 m. If both positions are mandatory at the same instant and in the same frame, the conflict is explicit. This scalar derivation generalizes to the [coupled task costs](15-demand.md).

**Which type of control belongs on an axis?** Before contact, a hand can target its approach. Once pressing, use a normal force target with a compliant or constrained normal position and an independently permitted tangent path. A stationary rigid surface supplies the reaction. With no such surface, a sustained contact-force command is unsatisfied. A free-space applied force accelerates the hand instead. [Modern Robotics, hybrid motion–force control](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-6-hybrid-motion-force-control/)

## 19.6 Authority, alternatives and failure

| Setting | Meaning for the solver | What the artist should see |
|---|---|---|
| Free | No target on this component | Actual motion and any physical limits |
| Preferred | A cost with chosen scale and influence | Requested and achieved values and the reason for deviation |
| Required | Satisfy within declared tolerance | Explicit conflict if unsatisfied |
| Limited | Remain in an allowed interval, cone, energy or load bound | Remaining margin and binding times |
| Authored override | Prescribe a value outside ordinary dynamics or a discrete story event | Clearly marked ownership and any implied reaction, impulse or energy change |

At shot level use **Physical** for bounded forces and only declared interactions, **Assisted** for explicitly allowed extra mechanisms or interventions, and **Authored** where a keyed pose controls the result. Keep overrides scoped to the selected axes and times. An actively driven door, a freely moving door and a door prescribed to open on a cue exert different reactions. A prescribed body still needs a policy for how it affects dynamic neighbours.

**A proposed priority policy.** Preserve physical accounting and structural state in physical mode. Enforce required contact and legal joint ranges. Honour protected time, aim or position keys within their tolerances. Optimize preferred posture and style in the remaining freedom. The animator can order the artistic requirements. If two required conditions conflict, keep the last valid take and show the earliest conflict. Never silently disable gravity, move the root or increase muscle strength.

For the beyond-reach arm give a ranked explanation with dimensions. Geometry needs at least 5 cm more shoulder reach at the stated height. A comfortable elbow angle needs more. The chosen holding load needs about 10.32 cm of shoulder shift with the stated opposing activation. More time can help transient effort. It cannot change that static lever. A 12 cm shift, a lighter load, a support or a revised goal addresses the actual constraint. [Worked comparison](14-arm.md)

### What a useful warning looks like

For the [40-frame fast-then-slow reach](25-arm-workflow.md) the inspector could show the following.

> **Right elbow · Required torque exceeds limit**
>
> First predicted crossing near frame **2.67**. Peak demand **8.780 N m** near frame **5.84**, against **8.000 N m** available. The required movement cannot track exactly under these limits.
>
> Keep frame 40 and try the evenly eased curve, or preserve the early accent and allow at least **47 frame intervals** in this sampled test. Recheck speed, power, contacts and actual tracking.

The animator can also begin earlier, allow shoulder or torso participation, try another path, change the prop mass, accept a visible miss or explicitly enable assistance. If a miss is allowed, preserve the original target and display the deviation. If a physical limit is fixed, keep it visible after every revision.

## 19.7 How to review or hand off a take

Keep original keys, chosen interpretation, physical input values, derived reference, realized motion, event history and any overrides distinguishable. Report changes in user units, including which phase first failed, what bound was reached and what remained possible. When baking to Blender or a game engine preserve world-space markers, contacts, turn count and event timing first. A baked pose does not carry an implicit record of why a muscle stopped producing force. For a live scene the receiving model needs its own equivalent strength, rest state, support and condition data. [Blender](06-blender.md) · [Game engines](07-game-engines.md) · [Acceptance tests](22-review.md)

[Continue to graph editing and the door shot](20-graphs.md) · [Master design](README.md)
