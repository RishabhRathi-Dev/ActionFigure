# 20 · Graphs, force direction and a complete door shot

[Master design](README.md) · [Animator controls](19-controls.md) · [Physical condition](16-condition.md) · [Movement library](21-movement.md)

An animator asks for a fast reach that slows before contact, a firm push, then a sudden loss of strength. That sentence describes three different quantities over time. The hand follows a **progress curve**. The press asks for a **contact force**. The strength change alters an **available capacity**. The resulting hand motion can diverge from all three authored curves.

For a direct comparison on the loaded arm, see [the two 40-frame takes in chapter 25](25-arm-workflow.md). There the same early timing curve changes the elbow limit test.

## 20.1 What can be edited?

For routing, leverage, clearance and number of drives versus tracking error, see the [placement graph controls](53-placement-controls.md).

| Curve role | What the vertical value means | Example | Effect of dragging a point |
|---|---|---|---|
| Input | Independent input to a defined model | Excitation, desired rest angle, imposed wind velocity, retained strength | Changes that input and triggers evaluation of dependent states |
| Target | Desired outcome with a priority and tolerance | Palm normal force, marker position, desired arrival speed | Changes the optimization or tracking task. It may remain unattainable |
| Result | Derived or measured history | Actual torque, velocity, slip, tension, damage, accumulated work | Read-only by default. Promote a selected range to a new target to request a change |
| Limit | Allowed envelope for a quantity | 8 N m elbow ceiling or 20° minimum elbow bend | Edit an authorized bound and repeat the feasibility test. A derived capacity envelope changes through its underlying parameters |

**Events have a role too.** A keyed break is an Input. A requested contact time is a Target. A rupture threshold is a Limit. The first observed slip or predicted rupture time is a Result. To change a result, select the interval, choose **Promote to target**, set tolerance and priority, then recalculate. Keep the previous trace for comparison. A deliberate event override must be labelled as authored.

Overlay request, realization and upper/lower bounds when the quantities share units and reference frame. Use distinct line styles and text labels. Give every plot a common time cursor, jump-to-event and before/after sample access. Let the artist isolate a selected body, axis, phase or comparison take. Compare unrelated units in stacked panes. Pair a result with the inputs that can change it.

**Design precedent.** The [Blender F-Curve properties](https://docs.blender.org/manual/en/5.0/editors/graph_editor/fcurves/properties.html) document interpolation, handle and smoothing controls. [Disney Research](https://studios.disneyresearch.com/2019/07/12/tangent-space-optimization-of-controls-for-character-animation/) considers adjusting interpolation to meet positional constraints. The proposed Input, Target, Limit and Result labels add a way to explain how a simulation responds to such editing.

## 20.2 One path, many clocks

[The whole-body timing chart](figures/body-timing.svg) separates the head, pelvis, trunk, hand and free arm. [Chapter 62](62-whole-body-performance.md) explains which peaks to compare during an action with multiple attempts.

Compare [four progress and signed speed curves](figures/arm-acting-curves.svg) for the same lift in [the creative movement planner](61-creative-planner.md). A negative slope on the progress curve means backwards motion. A negative slope on the speed graph can simply mean braking.

For an example of protecting a timing accent and editing only the opening of a shot, see [the 40-frame lift](60-directing-motion.md). The editor should show the effect on the pose and spacing alongside the curve. Preserve protected ranges and offer changes on a separate take.

Let $u=(t-t_0)/T$ run from 0 to 1, and let $s(u)$ describe progress along a chosen path $P(s)$. Then

$$
x=P(s),\quad v=P_s\frac{s'}T,\quad
a=P_{ss}\frac{(s')^2}{T^2}+P_s\frac{s''}{T^2},
$$

$$
j=\frac{P_{sss}(s')^3+3P_{ss}s's''+P_s s'''}{T^3}.
$$

Primes apply to $u$. The path derivatives apply to $s$. These follow by the chain rule from the [path and time-scaling distinction in Modern Robotics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-1-of-2/). For a straight line $P=A+(B-A)s$, all higher path derivatives vanish. For a circle of radius 0.5 m at 2 m/s, the normal acceleration alone is $v^2/R=8$ m/s². A flat speed graph does not imply zero acceleration. [OpenStax on circular motion](https://openstax.org/books/university-physics-volume-1/pages/4-4-uniform-circular-motion)

A spline's native parameter need not equal distance fraction. To ask for a physical pace, measure arc length $L(r)=\int_0^r\|P'(\rho)\|\,d\rho$ and use $r=L^{-1}(sL(1))$ on regular monotone segments. At zero-length holds or reversing segments make the pause or reversal explicit. A zero-distance rotation uses an angle or phase clock.

### Derive a fast-then-slow curve

The symmetric rest-to-rest quintic $s_0=10u^3-15u^4+6u^5$ has normalized speed $30u^2(1-u)^2$, peaking at $u=0.5$. To move the peak earlier while retaining zero speed and acceleration at both ends, choose the **illustrative** speed shape $s'_E=C u^2(1-u)^3$. Its integral over the interval is $C(1/3-3/4+3/5-1/6)=C/60$. Unit progress sets $C=60$. Integrating and differentiating gives

$$
s_E=20u^3-45u^4+36u^5-10u^6,\qquad
s_E''=60u(1-u)^2(2-5u).
$$

Thus peak speed occurs at $u=0.4$ and equals $2.0736$ times average speed. The mirror $s_L(u)=1-s_E(1-u)$ peaks at $u=0.6$. All three reach exactly 1. The early shape is a derived design example, with no claim of being a biological optimum. See [chapter 12](12-motion-selection.md) for the minimum-jerk conditions on the symmetric case.

![Three timing choices shown as progress, normalized speed and normalized acceleration against elapsed time](figures/pace.svg)

| Fraction of time | Symmetric progress | Early progress | Late progress | Early speed ÷ mean | Early acceleration × $T^2/D$ |
|---:|---:|---:|---:|---:|---:|
| 0 | 0 | 0 | 0 | 0 | 0 |
| 0.20 | 0.05792 | 0.09888 | 0.01696 | 1.2288 | 7.68 |
| 0.40 | 0.31744 | 0.45568 | 0.17920 | 2.0736 | 0 |
| 0.50 | 0.50000 | 0.65625 | 0.34375 | 1.8750 | −3.75 |
| 0.60 | 0.68256 | 0.82080 | 0.54432 | 1.3824 | −5.76 |
| 0.80 | 0.94208 | 0.98304 | 0.90112 | 0.3072 | −3.84 |
| 1 | 1 | 1 | 1 | 0 | 0 |

Here $D>0$ is straight travel distance. The early profile's acceleration extrema occur where $s_E'''=60(1-u)(2-16u+20u^2)=0$, giving interior roots $(4\pm\sqrt6)/10$. Values are about $+8.13453$ and $-5.97453$ before multiplying by $D/T^2$. The symmetric peak magnitude is $10/\sqrt3=5.77350$. An earlier accent raises the larger acceleration peak by about 41% at identical distance and duration.

**Graph interpretation.** The slope of position is signed velocity. The slope of velocity is acceleration. The integral of signed velocity is displacement. A nonnegative speed integrates to path length. A request to move faster at the beginning and keep the same endpoint requires removing distance elsewhere. To convert an artist's nonnegative speed shape $w$ to unit progress, use $s(u)=\int_0^u w(r)\,dr/\int_0^1 w(r)\,dr$. A zero denominator means no journey is defined. If the artist explicitly keys speeds in m/s, check their area against distance before any normalization. Scaling prescribed speeds without agreement would change their meaning.

## 20.3 What a tangent handle means physically

For a cubic Bézier graph segment with control points $P_j=(t_j,y_j)$ and parameter $r$, use the polynomial definition

$$
(t(r),y(r))=(1-r)^3 P_0+3(1-r)^2rP_1+3(1-r)r^2P_2+r^3P_3.
$$

Direct differentiation gives $\dot y=y_r/t_r$ and $\ddot y=(y_{rr}t_r-y_rt_{rr})/t_r^3$ when $t_r>0$. At the start the slope is $(y_1-y_0)/(t_1-t_0)$ when defined. For a position in metres and time in frames, multiply the first derivative by frames per second and the second by its square to obtain SI units. A 0.01 m/frame slope at 60 fps is 0.6 m/s. A tangent nearly vertical in time can demand enormous velocities. Verify monotonic time and check overshoots between control points.

| Interpolation | Useful for | Check at a join |
|---|---|---|
| Constant or stepped | Contact permission, rupture, discrete state or a held value | A position jump needs a deliberate discontinuity. A force step alone does not cause a velocity jump |
| Linear | Straight ramps in force, capacity or velocity | A kink in position implies an impulsive change in velocity |
| Cubic with handles | Position and pace with editable endpoint slopes | Matching slopes can still leave a jump in acceleration |
| Quintic with prescribed position, speed and acceleration | Joining rest, approach and departure states smoothly | Check jerk at joins and all effort peaks |
| Periodic | Oscillation, swim stroke, gait, wings or machinery | Match phase, rates and the physical state carried into the next cycle |

For arbitrary pose keys use rotations on the correct manifold. A signed hinge can be unwrapped across turns. A shortest-arc orientation interpolation between equal endpoints loses intended winding. Preserve turn count and inspect angular velocity. See [rotation and sampling](06-blender.md).

## 20.4 Directing force, torque, power and impacts

A force key needs a source, recipient, application point, coordinate frame, sign, direction and time support. For a rotating local axis $d$ and signed magnitude $F(t)$, the world force is $R(t)d F(t)$. Torque about COM is $(p-C)\times\mathbf F+\tau_{\rm applied}$. The graph of the scalar magnitude alone cannot show a reversal in world direction caused by a moving arm.

$$
J_F=\int_{t_0}^{t_1}\mathbf F\,dt,\qquad
P=\mathbf F\cdot\mathbf v_p+\boldsymbol\tau_{\rm applied}\cdot\boldsymbol\omega,\qquad
W=\int_{t_0}^{t_1}P\,dt.
$$

Here $\mathbf v_p$ is velocity at the force application point and the free couple is separate, so the lever contribution is counted once. Net impulse changes linear momentum. The impulse of one hand is only one term in the total. A stationary palm can sustain a large force and transfer zero mechanical work to a fixed door. Muscle effort can still accumulate. See [OpenStax, impulse](https://openstax.org/books/university-physics-volume-1/pages/9-2-impulse-and-collisions), [power](https://openstax.org/books/university-physics-volume-1/pages/7-4-power) and [rotational work](https://openstax.org/books/university-physics-volume-1/pages/10-8-work-and-power-for-rotational-motion).

A 6 N s directed impulse can be a rectangle of 60 N for 0.10 s or a triangle of peak 120 N for 0.10 s. An 80 N force limit rejects the triangle but allows the rectangle under a force-only test. A finite rise-rate requirement also excludes an instantaneous rectangular onset. Shortening the triangle to 0.05 s requires 240 N peak. A rigid collision reported only as 6 N s has no uniquely defined peak. The UI should display an impulse marker or a force averaged over a stated time, with the averaging window visible.

## 20.5 The door shot, frame by frame

Use 60 fps. The door is initially held by a latch or test fixture. The first calculation asks if the hand can sustain a requested normal force. The door's opening dynamics, if enabled, are a second problem. Choose a 0.30 m straight approach in the local normal direction from frame 10 to 60. The remaining reach, support and wrist alignment must already be available. Use the early timing curve in §20.2. This is a separate illustrative task from the loaded diagonal reach in [chapter 14](14-arm.md).

| Frame | Time from frame 0 | What the animator specifies | What must be examined |
|---:|---:|---|---|
| 0–10 | 0–0.167 s | Initial stance and optional preparation | Incoming load, available support and permitted anticipation |
| 10 | 0.167 s | Begin from rest 30 cm from the handle | Hand authority in approach space |
| 30 | 0.500 s | Early peak speed | Progress 45.568%, distance 136.704 mm, speed 0.746496 m/s |
| 35 | 0.583 s | Halfway in time | Progress 65.625%, distance 196.875 mm |
| 60 | 1.000 s | Touch with zero relative speed and switch the normal axis to force control | Verify actual contact, no unexplained impact and no active second pose lock on the normal |
| 60–72 | 1.000–1.200 s | Linear ramp from 0 to 30 N | Slope 150 N/s, required impulse 3 N s over this ramp |
| 72–84 | 1.200–1.400 s | Hold 30 N | Additional requested hand impulse 6 N s, with an opposing reaction from the fixture |
| 84 | 1.400 s | Key retained extensor capacity from 100% to 50% | Preserve pose and velocity unless another physical event imparts an impulse |
| 84–96 | 1.400–1.600 s | Keep requested normal force at 30 N, allow the response to show | First hand alone lacks 10 N of static capacity. Detect unloading, loss of contact or compensatory motion |
| 96–102 | 1.600–1.700 s | Permit compensation. In one take a second hand already in contact ramps from 0 to 10 N | Check whether that hand could get there and how both reactions affect balance |
| 102–108 | 1.700–1.800 s | Maintain shared contact | 20 N plus 10 N can meet the static goal. First hand has no reserve |
| 108–120 | 1.800–2.000 s | Ramp both forces together to zero, then release | Confirm actual separation and zero remaining attachment force |
| 120–150 | 2.000–2.500 s | Withdraw and settle | Check residual motion, remaining weakness and support at the next shot |

The approach duration is $50/60=5/6$ s. Peak speed is $0.30(2.0736)/(5/6)=0.746496$ m/s. The peak positive and negative accelerations are approximately $+3.514$ and $-2.581$ m/s². The symmetric version peaks at $\pm2.494$ m/s². The animator can see exactly which demand an early accent increases.

![Requested normal force with the reduced first-hand capacity and a proposed second-hand contribution](figures/door.svg)

**Read the graph as bounds and requests.** The first hand's 40 N limit comes from a 200 N actuator at a 0.04 m muscle lever against a 0.20 m external perpendicular lever. A 30 N request takes 6 N m or 150 N muscle tension. At 50% capacity, $100(0.04)=4$ N m permits 20 N. The desired 30 N is still visible. There is no measured result curve because no dynamic take has been run. Even a first-hand output clamped to 20 N would be only an idealized quasi-static prediction. See the [muscle and co-contraction calculation](16-condition.md).

Under that prediction the shortage from frame 84 to 96 integrates to $10(12/60)=2$ N s. The second hand's linear ramp over the next 6 frames leaves a triangular additional deficit $\tfrac12(10)(6/60)=0.5$ N s. The combined requested impulse over frames 60–120 is $3+30(36/60)+3=24$ N s. The simplified allocation supplies 21.5 N s. These are handle contributions, separate from the total momentum change of a door held by its latch.

**Other takes.** Preserve one-hand contact by reducing the effective external lever to at most $4/30=0.1333$ m if posture permits. Accept only 20 N. Use a permitted body brace. Miss the goal. Add a visible 10 N aid and classify the take as assisted. A controller may move the torso in each case, but a torso movement that leaves the same 0.20 m lever and 4 N m limit in place cannot repair that isolated moment deficit.

**If the latch releases.** At 0.8 m from the hinge a perpendicular 30 N force gives 24 N m. With illustrative hinge inertia 6 kg m², constant opposing moment 6 N m and no other losses, angular acceleration at that instant is $(24-6)/6=3$ rad/s². At 20 N it is $(16-6)/6=1.667$ rad/s². Off-axis force changes the moment arm. The hand must track the moving contact while applying force, the hinge takes reactions and the character must absorb the opposite load. These are instantaneous predictions from [rotational mechanics](01-mechanics.md).

## 20.6 The 19 graph groups

Start with **Timing** and the position of the selected marker. Open the group that explains a particular question. A channel is available only if the chosen physical model supplies the quantity. A bounded motor can report net torque but has no individual muscle activation to display. Mark unavailable results explicitly. A blank measurement must never be presented as zero.

The editable column lists **Inputs**, **Targets** and **Limits**. The final column lists read-only **Results**. Label a result as a planned reference, calculated requirement, simulated response or measured import. These quantities can disagree. Use the same time cursor across panes to inspect the cause of the earliest disagreement.

| Group | What the animator can set or key | What the system calculates or reports |
|---|---|---|
| 1 · Timing | Start and arrival frames, duration in s, progress in %, pause, beat, time scaling, repetition and physical or playback clock | Actual event times, phase, time spent holding, early or late arrival in frames or s |
| 2 · Translation | X, Y and Z position in m, path offset, waypoints, target region and coordinate frame | Realized marker position, path length, deviation by axis, clearance and tracking error in m |
| 3 · Rotation | Orientation, aim, roll, twist and signed turn count in degrees, radians or revolutions | Joint rotations, achieved facing, unwrapped winding and angular error |
| 4 · Velocity | Speed profile or directional velocity in m/s, angular rate in rad/s, bounds and relative landing speed | Signed component velocities, total speed, angular velocity, peak time and integrated travel |
| 5 · Acceleration | Acceleration and braking limits in m/s², jerk in m/s³, angular acceleration and angular jerk in rad/s² and rad/s³ | Required and achieved derivatives, peak loads and any jumps at curve joins |
| 6 · Force | Applied force or contact-force target in N, source, recipient, point, direction, frame and ramp. For distributed contact, pressure in Pa over an area | Required, delivered and reaction forces by axis, plus pressure distribution when modelled |
| 7 · Torque | Direct motor torque command where supported, desired joint moment or directional ceiling in N m | Required, active, passive and net moments, balance of opposing drives and time spent saturated |
| 8 · Impulse | Impact time, application point, direction, requested linear impulse in N s or angular impulse in N m s, permitted duration | Integrated contact load, actual momentum change of the chosen group, angular momentum change and rebound |
| 9 · Muscles | Excitation, effort ceiling and retained capacity in %, maximum tension in N, recruitment preference and activation delay in s | Activation, muscle length and shortening rate, individual tensions, moment arms, opposing recruitment and utilization |
| 10 · Springs | Rest length, slack and preload, stiffness and damping for linear or angular elements, nonlinear force curve | Extension or angle error, spring and damper loads, elastic energy in J, permanent set in m or rad and remaining travel |
| 11 · Joints | Allowed axes, angle range, resistance, stop compliance, permitted participation and reaction limits | Joint angles, constraint reactions in N and N m, overtravel, remaining range and failed restraints |
| 12 · Bones | Section geometry, structural capacity, current integrity, permitted failure mode and fracture location | Section forces and moments, stress in Pa where geometry permits, load ratio and whether the original member still carries load |
| 13 · Fatigue | Initial fatigue in %, recruitment and recovery parameters, rest opportunities | Fatigued fraction, recovered reserve, available effort and predicted exhaustion under the selected fatigue law |
| 14 · Balance | Centre-of-mass goal, permitted support regions, step windows, preferred limb, load split and recovery margin | Centre of mass and pressure locations, support load, momentum, margin and predicted loss of recoverability under the chosen model |
| 15 · Contact | Grip and attachment frames, stick or slip, preload, surface properties, required interval, release and break rule | Touch and separation times, gap, relative speed, force, slip distance, impulse, attachment drift and contact mode |
| 16 · Environment | Gravity in m/s², wind or fluid velocity in m/s, field direction, gust envelope, density and moving surfaces | Relative flow, applied environmental forces and moments, resulting accelerations and trajectory changes |
| 17 · Energy | Mechanical work allowance in J, permitted power in W, prescribed energy source or preload | Signed power, accumulated work, kinetic, gravitational and elastic energy, dissipation and unexplained energy changes |
| 18 · Secondary motion | Attachment and pin regions, flexibility, damping, allowed swing and twist, drag, follow-through and settling time | Cloth, hair or equipment motion relative to the actor, oscillation, strain, pin load, collision and residual motion |
| 19 · Damage | Authored condition event, physical yield or rupture threshold, loading history model and permitted repair | Accumulated damage, yield onset, residual deformation, threshold crossing, rupture or fracture and surviving load paths |

**Validation** is a comparison across groups. Select a previous take, the new reference, a forward simulation or the re-imported bake. Compare matched frames, axes, signs and units. Preserve the original reference when a result is promoted to a target.

For pressure on a flat patch of area $A$ with uniform pressure $p$, the normal force is $F_n=pA$. For instance, a 30 N normal force spread uniformly over 0.003 m² gives 10,000 Pa. A point-contact model that reports only force has no defined area from which to infer pressure. [Loads on surfaces](05-forces-props.md) · [Stress and failure](16-condition.md)

### Timing presets and what they change

| Preset | What the editor changes | What to check |
|---|---|---|
| Constant speed | Linear distance progress over the moving interval | Joining a stationary hold may need a ramp or a specified impulse |
| Smooth | Gradual acceleration and deceleration with rest at both endpoints | The worked quintic also sets endpoint acceleration to zero |
| Slow then fast or fast then slow | Move the speed peak later or earlier | Preserve integrated distance. Inspect the revised torque peaks |
| Sudden acceleration | Compress the rise in speed into an explicit short interval | Check jerk, actuator capacity, grip and any requested impulse |
| Delayed movement | Keep progress flat before departure | Recalculate the time left before a fixed arrival cue |
| Hesitation or pause midway | Lower speed around a chosen beat or sustain zero speed over a span | The character must support any load while stopped |
| Overshoot and return | Mark the pass through B, the turning point and the final settle at B | Give the extension travel, clearance and braking time. A nondecreasing progress curve restricted to the original A–B segment cannot express this excursion |
| Repeated movement | Set cycle duration, count, phase, direction and the return or loop transition | Match endpoint position and rates where continuity is required. Carry fatigue and irreversible damage across repetitions |

The [arm walkthrough](25-arm-workflow.md) compares the effects of editing a waypoint, the progress curve and a speed graph with fixed units. [Chapter 19](19-controls.md) explains actuator settings and body participation.

Inspect weak links in context. [Joint contribution](15-demand.md) explains the wrist's counter-rotation. [The reach graph](14-arm.md) shows torque changing with duration. [The loading loop](16-condition.md) explains two different forces at the same extension. [Pressure and support traces](17-locomotion.md) show why a footfall may need to move even when current COM looks acceptable.

## 20.7 Retiming, replay and irreversible events

**Physical retiming** changes the time available to act. At the same phase a uniform duration multiplier $\gamma$ scales reference velocity by $1/\gamma$, acceleration by $1/\gamma^2$ and jerk by $1/\gamma^3$. Gravity stays fixed. A slower movement can still require the same static holding moment and can increase fatigue exposure. Re-solve contacts, impact speeds, activation, fatigue, yield and any event linked to a threshold.

**Playback retiming** displays an already approved history at simulation time $\tau(t)$. A displayed point obeys $dx/dt=x_\tau\dot\tau$ and $d^2x/dt^2=x_{\tau\tau}\dot\tau^2+x_\tau\ddot\tau$. The displayed derivatives need not obey the original gravity law. Preserve simulated force graphs in physical seconds or label their remapped horizontal axis clearly. [Blender's animated strip time](https://docs.blender.org/manual/en/5.0/editors/nla/sidebar.html) is a useful reference for separating action time and presentation time.

**Event editing.** A keyed fracture at frame 84 is a story event. A measured break at 84.37 is a physical prediction in a particular model. Show both if they disagree. A later edit to pre-tension may move a predicted rupture earlier. Rewind by restoring a consistent earlier state and replaying the history. Reverse viewing can show a broken bone appearing whole. It does not authorize spontaneous repair during forward simulation. For retimed contact-dependent markers, decide whether each follows the event or stays pinned to the editorial frame. If both cannot hold, flag the mismatch.

[Other kinds of movement](21-movement.md) · [Shot review](22-review.md) · [Master design](README.md)
