# 53 · Directing muscle placement as an animator

[Master guide](README.md) · [Control levels](19-controls.md) · [Curve roles](20-graphs.md) · [Placement mathematics](51-muscle-placement.md) · [Worked layout comparison](52-tail-layouts.md)

**The animator owns the anatomy and the performance.** The application can suggest a layout, explain it and test alternatives. The animator can draw a fictional body first, define movements first or work between the two. These are proposed controls for ActionFigure. The results attributed to the tail and jaw are worked calculations, not screenshots or features of an existing plug-in.

## 53.1 Choose how much to delegate

Begin with [Import rig or Create rig](54-rig-designer.md). The [quadruped walkthrough](56-quadruped-design.md) shows how to lock a jump height while correcting a stroke failure with a paw-height graph.

| Mode | Artist supplies | Solver may change | What must stay fixed |
|---|---|---|---|
| Evaluate my rig | Existing paths and movements | Recruitment and permitted motion choices | Installed routes, anchors and authored physical properties |
| Complete my rig | Named muscles to preserve, missing actions and allowed regions | Add paths, place new guides and fit commands | Every locked component and locked performance key |
| Refit attachments | Existing muscles, editable patches and tolerances | Move selected attachments and wrap guides within their regions | Muscle count, identity and protected attachment locations |
| Generate alternatives | Physical skeleton, action set, anatomy rules, priorities | Search counts, routes, attachments and muscle settings inside declared ranges | Hard timing, contact, load and anatomy constraints |
| Simplify for a target | Approved reference and permitted loss | Merge control signals, simplify routes or remove unneeded drives where allowed | Accepted task errors, contact events and required failure behaviour |

Make the difference between **keep installed**, **freeze geometry**, **freeze physical settings** and **require participation** visible. A route may be important to the character's appearance while contributing zero force in a particular clip. An instruction to keep an attachment on a plate need not lock its exact coordinates. A named path should survive a refit with the same identity so existing animation curves and damage events retain their meaning.

## 53.2 Build the movement list

The artist creates an action row by selecting a clip, posing a target or specifying a contact event. A short name such as “sprint” is a label. It needs measurable conditions before the planner can evaluate it.

| Action | Locked requirement | Permitted variation | Check after solving |
|---|---|---|---|
| Tail warning | Reach every signed bend and return in 250 ms each way | New tendons and guides allowed | Tip, all joint curves, commands, turns and clearance |
| Jaw grip | Close on a prop without exceeding its contact-force limit | Closing speed may change inside the window | Force curve, first contact and sustained grip |
| Quadruped unload | Hind-left contact force falls to zero by 150 ms | Transfer profile free, support feet fixed | Normal reactions, activation and balance |
| Wing fold | Preserve the final silhouette and avoid the flank | Intermediate folding order flexible | Swept geometry, guide loads and end hold |
| Injured return | Specified actuator loses active capacity during the movement | Remaining paths may redistribute effort | Failure time, immediate transient, recovery and final pose |

Give each row one of three roles. A **required** action must pass. A **preferred** action can be traded within explicit permissions, with any shortfall reported. A **validation** action stays outside fitting and is used to find over-specialization. A failed validation action can be promoted to required and the layout searched again. Preserve both the previous result and the new one for comparison.

The timeline should distinguish **first arrival at**, **arrival by**, **pass through**, **touch and release** and **hold until**. Allow independent locks on path geometry and timing. The [quadruped transfer](50-custom-muscles.md) can meet the 150 ms event if the pressure curve is free. It cannot follow the specified cubic with the same limits.

## 53.3 Paint where a muscle may exist

| Viewport action | Recorded meaning | Immediate feedback |
|---|---|---|
| Paint an origin or insertion patch | Permitted physical body, surface region, local offset, optional preferred centre | Candidate local coordinates and region boundary |
| Pin a point | Exact body-local attachment, preserved during refits | Crosshair, lock state and changed leverage when the joint is rotated |
| Draw a route | Ordered guide bodies, wrap sides, crossings and permitted sliding | Current length, pull direction, affected joints and support reaction at each guide |
| Paint keep-out regions | Forbidden moving volumes including authored clearance and path thickness | First collision time, offending span and minimum clearance |
| Reserve a channel | Permitted corridor, guide count or number of parallel paths | Occupancy and conflicting routes |
| Select symmetry | Geometry only, capacity only, both, or independent sides | Mirrored geometry and separate leverage signs in each joint frame |
| Protect the silhouette | Surface displacement or visibility constraint where the art model supports it | Compare the moving skin and the physical proxy |

A skin weight tells the renderer how to deform vertices. It is not an attachment strength or a signed moment arm. For a skinned surface patch specify the underlying load-bearing body and local frame. For a sliding or deformable attachment specify its motion and reaction model. With a bare skeleton, label clearance and collision tests as proxy-based until the actual surface is supplied.

A useful inspection gesture is **pull this muscle alone**. With the rest of the state frozen, show the immediate generalized moment per unit tension as signed arrows. Separately offer a short forward response with the actual mass, constraints and activation delay. An arrow shows moment direction. Dynamic motion can differ because inertia and supports couple the joints.

## 53.4 Control count, capacity and style independently

| Control | Mathematical effect | Artist-visible consequence |
|---|---|---|
| Smallest passing layout | Minimize installed drives subject to hard requirements | Returns a count bound and smallest verified option |
| Maximum drive count | Limit the number of installed force generators | Show the first action that fails the budget and any allowed alternatives |
| Maximum guide count or length | Limit routing complexity | May exclude powerful multi-joint paths |
| Prefer local or shared muscles | Restrict crossings or impose a preference cost | Alters independence, leverage and ease of editing |
| Strength and size | Fix or bound capacity, packaging and permissible attachment loads | Prevent an optimizer from replacing several muscles with one unlimited drive |
| Force reserve | Require capacity above the specified demand or constrain peak utilization | Exposes marginal postures and slow recovery |
| Contraction and relaxation | Choose the law, response time, travel, speed and preload | Can require earlier recruitment, more actuators or a change in timing |
| Effort, bracing and expressiveness | Choose the cost of excitation, desired opposition and permitted deviations | Different force histories can give the same pose |
| Injury tolerance | Specify required scenarios and whether recovery starts at rest or mid-action | May need additional independent routes, a support or an allowed miss |
| Preserve approved actions | Retest named clips after every layout change | Report regressions before accepting a proposed rig |

Keep maximum physical path count separate from the number of sliders the animator sees. A single “curl” slider can drive a coordinated group of six independent paths. If the six commands are permanently tied to one common input, the planner loses control freedom. Retest under the actual command mapping.

## 53.5 Which graphs can be edited?

Keep the four [graph roles](20-graphs.md) explicit. An **input** is applied, a **target** is requested, a **limit** is enforced and a **result** is calculated. Offer a deliberate operation to turn a measured result into a target for the next solve.

| Graph | Typical role | Meaning of an edit |
|---|---|---|
| Marker, joint, curvature or speed over time | Target | Recompute the movement and required moments |
| Progress, contact phase, hold or deadline | Target or limit | Retime within permission or enforce an event |
| Excitation per muscle | Input or calculated result | Pin a chosen interval and solve remaining commands around it |
| Activation and tension | Result, optional target | Imposing a target adds a physical constraint. Plot mismatch and remaining command range |
| Capacity loss and rupture | Authored event, limit or resulting failure | Identify whether active pull, passive load or the attachment itself is lost |
| Signed moment arm versus joint angle | Result or design target | Refit geometry and verify the realizable route across every coupled pose |
| Route length, fibre travel and guide load | Result with limit overlays | Identify limiting joint angles, maximum span and dangerous turns |
| Clearance during motion | Result with minimum threshold | Jump to closest approach or the first crossing |
| Number of drives versus error or reserve | Comparison of candidate rigs | Select a different verified design with its own physical assumptions |

For a multi-joint route, a moment-arm graph against one angle must state which other joints are held, or show the trajectory being followed. Attachment placement should normally remain a rig property across time. Animating a moving guide adds a mechanism, velocity and work that the physical calculation must include.

## 53.6 A concrete review session

**Select the tail, load the eight bends and returns, and request 500 ms strokes.** Under the ideal library in [chapter 52](52-tail-layouts.md), two four-drive designs work. Display both, with path signs and a preview. The artist can choose a preferred side.

**Preserve an existing A and C′.** Requiring both installed cuts across the two four-route families. The minimum becomes five. For example A, B, C, D and C′ pass. If C′ must actively participate in the warning motion, add a minimum tension window and recheck. Its mere presence does not guarantee recruitment.

**Remove the locks and change the stroke to 250 ms.** The original layout can form every held pose. At 46.74 ms during the all-positive bend, the four-route layout cannot change its tension distribution quickly enough. The six-route candidate adds A′ and D′. If the animator has locked a four-drive budget, show a passing 300 ms alternative and the deadline conflict. Do not call 300 ms the fastest possible four-drive time. Only the listed durations were tested.

**Require one lost route.** At 500 ms, restarting after any one loss requires all eight to be installed. At 250 ms this particular library cannot offer the same guarantee. The useful message names which necessary route is lost and offers a new route family, changed strength, added redundancy or a permitted fallback motion. No automatic retiming should overwrite a locked shot.

**Review the jaw hinge.** A forbidden radius of 22 mm conflicts with the permitted 30 mm travel for the direct equal-radius family. Show the shortest violating distance and the allowed radius interval. If a pulley is permitted, the 25 mm option has adequate ideal leverage and stroke. It still needs physical clearance. [Chapter 51](51-muscle-placement.md) gives the dimensions and derivation.

## 53.7 What should be saved and delivered?

Save the approved layout version, local attachments, physical properties, path membership, movement list, protected constraints, command grouping, failed cases and test results. Keep alternatives as separate versions. Recalculate affected clips if an anchor, guide, strength, rest length or command law changes. A previously approved baked take remains playable with its original compatible skeleton.

The [standalone editor](30-standalone.md) and [Blender plug-in](28-blender-host.md) should share this design and review workflow. For [Godot and Unreal](29-game-hosts.md), distinguish playback of the accepted skeleton from live physical recomputation. An animation-only file cannot uniquely reconstruct which muscle supplied a joint moment. A live runtime should consume a selected, validated physical rig and replan effort, with topology changes only for modeled events such as breakage.

**Evidence behind the proposed interface.** [Megaro et al.](https://cfg.mit.edu/assets/files/cable_driven_robots.pdf#page=5) demonstrate routing optimization with user-specified ranges and target poses. [Maloisel et al.](https://la.disneyresearch.com/wp-content/uploads/Automated-Routing-of-Muscle-Fibers-for-Soft-Robots.pdf) let artists initialize fibre paths and specify target deformations. [Park et al.](https://www.contrib.andrew.cmu.edu/~hyojaep/publications/5.pdf#page=2) compare tendon counts with movement approximation in a hand design. The controls, locking policies, comparison workflow and reports above are proposals for this product. The research does not establish that every interface choice is optimal for animators.
