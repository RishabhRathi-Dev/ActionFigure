# 21 · Directing movement beyond walking

[Master design](README.md) · [Controls](19-controls.md) · [Graph examples](20-graphs.md) · [Walking and crawling](17-locomotion.md)

A walking system chooses contacts that move the body. A throw chooses when to **lose** contact. A climb chooses when it is safe to let one grip go. A turn in the air redistributes angular momentum under a fixed flight clock. A creature swimming, a crane slewing and a cloak catching a gust need different sources of force. Give the animator a consistent way to describe these actions, while retaining the physics of each one.

Every numerical scene in this chapter uses hypothetical data to illustrate a calculation. An isolated check can rule a motion out. Passing one check seldom certifies the entire action.

## 21.1 A common description

For each phase choose a subject, reference frame, allowable external interactions, internal drives, start state, event or duration, preferred shape, acceptable endpoint state and recovery rule. With continuous evolution between events, let $X$ collect configuration, velocities and internal history. A compact description is

$$
\dot X=f_k(X,u,t),\qquad X(t_e^+)=\mathcal R_e(X(t_e^-)).
$$

Here $k$ is the current contact and structural configuration, $u$ the authorized inputs, $t_e$ an event time and $\mathcal R_e$ the transition law. Contact may require constraint equations in addition to the differential equation. A release can leave velocities continuous. A collision can produce impulses. Breaking a bone changes the coordinates and connections used from then on. [MIT's contact and hybrid systems notes](https://underactuated.mit.edu/contact.html) give the mathematical setting.

For an action with several choices, a proposed ranking is

$$
\Phi(X_T)+\sum_r w_r\left\|e_r(X(t_r))/\epsilon_r\right\|^2
+\sum_k\int_{t_k}^{t_{k+1}}\left(w_a\|a_{\rm act}\|^2+w_p\|e_{\rm pose}\|^2+w_s\|e_{\rm style}\|^2\right)\frac{dt}{T_{\rm ref}} .
$$

$\Phi$ measures the terminal state, $e_r$ the preferred key errors scaled by their tolerances, $a_{\rm act}$ normalized actuation, the other errors scaled pose and style differences, and $T_{\rm ref}$ a fixed reference time for comparing options. Only score permitted trade-offs. Keep hard physical equations, capacity, required events and locked keys as constraints. This is a proposed use of [spacetime optimization](https://www.cs.cmu.edu/~cga/dynopt-11/witkin/spacetime.pdf) and [trajectory optimization](https://underactuated.mit.edu/trajopt.html). It supplies no universal measure of elegance, energy or intent.

### Which variables change with the action?

| Movement | Keys that convey the intention | What supplies the change in momentum | First useful feasibility test |
|---|---|---|---|
| Reach, point, touch, look | Marker, aim cone, timing, palm orientation, dwell | Joint drives and support | Reach, twist, joint rate and holding torque |
| Lift, drag, push or carry | Grip pair, target load path, release region | Hand reactions, ground friction, prop contact | Grip wrench and tipping or slip |
| Punch, kick or hammer | Preparation, impact point, incoming direction, follow-through | Ground during preparation, target impulse at impact | Effective mass, strike velocity and stopping mechanism |
| Throw, juggle or catch | Release state, flight time, spin, grip window | Hand wrench before release, gravity and later catch | Marker velocity, clearance and receiving impulse |
| Jump, vault or dive | Crouch, last support, flight window, rotation, landing | Foot or hand impulse, then gravity | COM launch, angular momentum and landing travel |
| Climb, hang or swing | Grip regions, release order, allowable slip | Tensile or frictional contacts and gravity | Feasible reactions before removing a hold |
| Sit, rise, kneel, roll or stand up | Contact order, allowed bracing, rest region and balance | Seat, floor, limbs, changing leverage | Support loss during transition and available joint effort |
| Run, hop, gallop or crawl | Gait phase, frequency, stance fraction, takeoff and arrival | Ground impulses and flight | Contact duration, speed, peak load and next support |
| Dance or gesture | Beat anchors, expressive poses, follow, phase offsets | Internal coordination and floor reactions | Foot locks, momentum continuity, pose reach |
| Coil, slither or undulate | Wave amplitude, phase delay, frequency, bias | Ground, obstacles or fluid traction | Net external impulse and bending limits |
| Swim, glide or fly | Stroke, wing incidence, speed, turns and depth | Fluid pressure, drag, lift, buoyancy and thrust | Force and moment balance against gravity and drag |
| Roll, steer or brake | Axle path, wheel rotation, steering and stops | Drive torque, road forces and losses | Rolling constraint and friction reserve |
| Cable, cloth, hair or tail | Anchor path, wind, flexibility, twist and settling | Attachment, air, gravity and collisions | Tension, peak strain, visible penetrations |
| Recoil, stagger, collapse or detach | Load history, condition onset, permitted recovery | External impulse, stored energy, loss of support | Momentum and remaining load paths after the event |

## 21.2 Lift, carry, press and drag

**Two hands on a rigid box.** Put a 10 kg box on two supporting palms at $x=-0.30$ and $+0.30$ m, with its COM at $x=+0.06$ m. For a vertical acceleration of 1 m/s² and no rotation, the upward forces satisfy

$$
F_L+F_R=10(9.81+1)=108.1\ {\rm N},\qquad
0.30(F_R-F_L)=0.06(108.1).
$$

Hence $F_R=64.86$ N and $F_L=43.24$ N. If the right hand can supply 60 N, commanding “share evenly” would introduce a moment. Reducing acceleration to zero reduces the right share to 58.86 N. Alternatively change the support points, align the COM, transmit a grip couple, accept rotation or set the box down. With the geometry fixed, $0.6(10)(9.81+a)\le60$ gives $a\le0.19$ m/s². The shoulders and feet receive the opposite loads. See [chapter 5 on grasp forces](05-forces-props.md) and [Modern Robotics, wrenches](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-4-wrenches/).

**Carry through a turn.** A 10 kg box following a horizontal turn of radius 2 m at 2 m/s needs a 20 N inward resultant. Supporting its weight provides a total normal load of 98.1 N on level palms. With no grip closure and no other tangential demand, a necessary aggregate friction coefficient is $20/98.1=0.204$. Distribution and moments still matter. A turn key changes grip load even at constant speed.

**Push or drag.** For a block on level ground, pull with magnitude $F$ at an angle $\alpha$ above horizontal. While it remains grounded with zero vertical acceleration, $N=mg-F\sin\alpha$. At impending sliding $F\cos\alpha=\mu_s N$, giving $F=\mu_s mg/(\cos\alpha+\mu_s\sin\alpha)$ when the denominator is positive. A high handle also creates a tipping moment. Test which threshold occurs first. For the hand itself the reaction goes down and back. This can improve its character's ground load while challenging shoulder moment. [Forces, sliding and tipping](05-forces-props.md)

## 21.3 Punch, swing, throw and catch

**Impact.** Consider a point moving at 4 m/s into a stationary rigid wall. Suppose the effective mass in the normal direction is 2 kg and the rebound coefficient is 0.25. Incoming normal velocity is −4 m/s and outgoing is +1 m/s. The normal impulse is $2(1-(-4))=10$ N s. If a chosen compliant contact lasts 0.05 s, the average is 200 N. A triangular pulse with the same duration requires 400 N peak. The isolated effective normal energy reduction is $\tfrac12(2)(4^2-1^2)=15$ J. A live character's effective mass depends on configuration, constraints and whether the target also moves. [Impact equations](03-simulation.md) · [Constrained effective mass](18-realtime.md)

An animator should be able to keep the strike frame, move the preparation earlier, vary the line of action, permit elbow yield, specify a grip that can slip, or set a rebound target. An exact incoming velocity and exact outgoing velocity already determine the required impulse in this simplified model. A contradictory impulse key should be reported.

**Throw and catch.** The [spinning tool](10-case-study.md) requires 4 m/s forward and 4.905 m/s upward at release. A hand holding the offset grip has to match a different vertical speed. The [two-joint demonstration](11-characters.md) fits translation but fails the imposed angular velocity. Key the **tip** for hitting, the **handle** for gripping and the **COM** for testing flight. Allow the receiver to move in the incoming direction and decelerate over a finite interval. For a stationary hand, a stop, pin, slide, bounce and failed catch are separate modes.

## 21.4 Jump, flight, flip, vault and landing

Take the 71 kg system and ask its COM to travel 1.2 m in 0.60 s of flight, returning to the same height. Gravity is the only airborne external force. The [projectile law](02-targeting.md) gives

$$
v_x=2.0\ {\rm m/s},\quad v_z=9.81(0.60)/2=2.943\ {\rm m/s},\quad
\Delta z_{\rm apex}=v_z^2/(2g)=0.44145\ {\rm m}.
$$

The 0.60 s is the airborne interval, excluding takeoff and landing. Starting from rest and pushing for 0.25 s requires average horizontal ground force $71(2)/0.25=568$ N and average vertical ground force $71(9.81+2.943/0.25)=1532.322$ N. These impulse averages impose a necessary aggregate friction ratio of at least 0.371 on a level, nonadhesive floor. The peak ratio, joint torques and available extension can be more restrictive.

For a vertical stop over 0.15 s on landing, average upward force is $71(9.81+2.943/0.15)=2089.53$ N. Under constant net deceleration, COM travels down a further $2.943(0.15)/2=0.2207$ m. A pose with only 5 cm of remaining travel cannot match that constant-deceleration landing. The character also has 142 N s of forward momentum. A run-out and a planted stop differ even if the touchdown frame is identical.

**Tuck to turn faster.** For ideal single-axis motion with negligible external torque, $H=I\omega$ remains constant. To rotate once in 0.60 s at constant $I=6$ kg m² needs $H=6(2\pi/0.60)=62.83$ N m s. In a simplified two-pose schedule, spend 0.30 s at $I=6$ and 0.30 s at $I=3$. Then

$$
2\pi=H(0.30/6+0.30/3),\qquad H=41.89\ {\rm N\,m\,s}.
$$

Changing inertia requires internal work. At fixed $H$ the rotational kinetic energy is $H^2/(2I)$. Halving $I$ doubles that energy. The toy schedule neglects transition duration, shape momentum and three-dimensional coupling. A full flip needs time to tuck and reopen, orientation checks, and a way to remove angular momentum at landing. A tuck leaves this gravity-only COM flight unchanged. [OpenStax on conservation of angular momentum](https://openstax.org/books/university-physics-volume-1/pages/11-3-conservation-of-angular-momentum)

**Vault.** A planted hand can redirect momentum after the feet leave. Split the action into run-up, foot push, possible flight, palm contact, last release and landing. Start a new ballistic segment at the final release. Applying a single parabola across the hand support would hide its impulse. A partially disabled wrist may alter both release timing and feasible turn.

## 21.5 Hang, climb, swing, rise and recover

A 40 kg rig hangs from two vertical straps in a symmetric static pose. Each supplies 196.2 N. With 250 N available per strap either is adequate in the pair. Releasing one would require 392.4 N from the other for a steady hold. Add at least 142.4 N of upward foot support or an equivalent second contact before releasing, and check moments. A brief drop can also be permitted. It changes the next grip's required impulse. A strap can pull along its line but cannot push away.

For an ideal pendulum of length 1 m at the bottom of a swing at 3 m/s, radial balance gives $F_{\rm tension}=m(g+v^2/L)$. With 40 kg this is 752.4 N, almost twice the resting weight. The static grip test alone misses the peak. A slack cable mode must begin if the computed tension would be negative. See [pendulums](https://openstax.org/books/university-physics-volume-1/pages/15-4-pendulums) and [circular acceleration](https://openstax.org/books/university-physics-volume-1/pages/4-4-uniform-circular-motion).

**Sit to stand.** The seat supplies a reaction until lift-off. During a slow transition the feet must progressively accept more weight. With 71 kg and 200 N initially on the seat, the feet supply 496.51 N total. Immediately after seat removal a stationary hold under gravity requires 696.51 N through the remaining supports. Leaning forward can move the COM above the feet. A quick rise can instead use previously generated momentum. At seat release inspect COM velocity, knee and hip demand, friction and remaining hand support. A weak leg may require pushing on an armrest or changing the stance.

**Recovering from impact.** First estimate the external impulse and angular impulse. Then test the existing contacts, a step or brace, and finally a permitted fall. A 14.2 N s horizontal impulse to the 71 kg figure changes COM speed by 0.20 m/s. The [real-time preview example](18-realtime.md) converts this to about 6.39 cm of initial divergent displacement at a 1 m COM height. The same impulse at a different height changes angular momentum. A camera-facing stagger can be a soft preference among viable responses.

## 21.6 Dance, running, quadrupeds and nonhuman waves

A cyclic reference may be expressed as

$$
q_i(t)=b_i(t)+A_i(t)\sin(\phi(t)-i\Delta\phi),\qquad
\phi(t)=\phi_0+2\pi\int_0^t f(r)\,dr.
$$

Here $b_i$ is a bias, $A_i$ the amplitude, $f$ cycles/s and $\Delta\phi$ an inter-joint phase offset. Integrating frequency keeps phase continuous when speed changes. With constant parameters peak joint speed is $2\pi f A_i$ and peak acceleration $(2\pi f)^2 A_i$. Doubling frequency quadruples the acceleration demand. A one-cycle-per-second wave with 30° lag moves one link of phase every $1/12$ s, five display intervals at 60 fps. A 20° amplitude then gives peak speed about 2.19 rad/s. A travelling pose wave alone says nothing about net travel. [Hu et al. on slithering and friction](https://pmc.ncbi.nlm.nih.gov/articles/PMC2700932/) and [quadruped oscillator experiments](https://www.nature.com/articles/s41598-017-00348-9) illustrate different mechanisms.

- **Dance and gesture.** Lock beat and hand accent, leave some torso phase and joint timing free. At 120 beats/min the interval is 0.5 s or 30 frame intervals at 60 fps. A three-frame lead is 10% of a beat. A beat may mark peak speed, impact or a pose. These events generally occur at different times.
- **Running and hopping.** A leg with duty fraction $\beta$ is planted for $\beta P$ of a period $P$. For two identical legs evenly offset with $\beta<0.5$ and no other support, flight occupies fraction $1-2\beta$. Over a periodic level stride of duration $P$ with no other vertical loads the total vertical ground impulse must be $mgP$. At $\beta=0.35$ the mean total force *during contact* is $mg/0.70$. Peaks can be much higher. This follows by integrating the vertical momentum equation in [chapter 11](11-characters.md).
- **Quadrupeds.** Swing one leg at a time for the [worked crawl](17-locomotion.md). For a trot synchronize diagonal pairs. For a pace synchronize same-side pairs. A bound can group front and hind contacts separately. The schedule supplies timing hypotheses. A three-foot static support triangle cannot certify a two-foot dynamic phase or a gallop with flight.
- **Tail or tentacle.** The same phase controls can create follow or a sweep. Enforce base attachment, strain, torque, self-contact and reaction on the trunk. A tail used as a fifth support changes the contact problem. A decorative tail can use one-way response if its reaction is negligible for the shot.

## 21.7 Swimming, gliding and powered flight

For a submerged model of displaced volume $V$ in fluid density $\rho$, buoyancy magnitude is $\rho gV$ along the upward vertical in hydrostatic conditions. A 40 kg figure displacing 0.038 m³ in water of density 1,000 kg/m³ gets 372.78 N buoyancy against 392.4 N weight. It needs another 19.62 N upward to hold depth, even before motion-dependent loads. An offset centre of buoyancy adds a righting or overturning moment. Stroke curves must generate reaction against the water. [OpenStax, buoyancy](https://openstax.org/books/university-physics-volume-1/pages/14-4-archimedes-principle-and-buoyancy)

A first steady wing check uses lift $L=\tfrac12\rho V_{\rm rel}^2S C_L$. With illustrative $m=2$ kg, $\rho=1.2$ kg/m³, $S=0.50$ m² and $C_L=1$, level support requires $V_{\rm rel}=\sqrt{2mg/(\rho S C_L)}=8.09$ m/s. Banking 60° with no other vertical support halves the vertical component of a given lift. Holding height requires twice the lift and, at constant coefficients, $\sqrt2$ times the speed. Drag, available thrust and pitch moments still need checking. [NASA lift equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/) · [Relative wind and drag](05-forces-props.md)

A flapping creature needs changing local airspeed and wing orientation. A hovering rotor changes air momentum even at zero body speed. A static wing formula with zero ambient speed cannot model that mechanism. For an artistic approximation, expose a declared thrust vector, application point, power or magnitude ceiling and steering bandwidth. A full fluid solution, stall prediction or realistic swimming efficiency is outside what these examples establish.

## 21.8 Machines, secondary motion and failure

**Wheel.** For ideal straight rolling without slip, $x=R\theta$ in magnitude. A 0.25 m wheel covering 4 m turns 16 rad, about 2.55 revolutions. At 2 m/s it spins at 8 rad/s. A key demanding one turn over 4 m requires slip, a different radius or a different distance. At 100 N ground traction the corresponding axle moment magnitude from that force is 25 N m. Wheel angular acceleration and losses alter required motor torque. [OpenStax, rolling motion](https://openstax.org/books/university-physics-volume-1/pages/11-1-rolling-motion)

**Crane and suspended load.** Key trolley travel, payload position window, maximum cable angle and arrival sway. A horizontal acceleration of 1 m/s² produces a steady relative cable tilt with $\tan\theta=1/9.81$, about 5.82° under a sustained uniformly accelerating support. A sudden start adds transient swing. A 2 m ideal cable has a small-angle period $2\pi\sqrt{2/9.81}=2.84$ s. A rigidly keyed payload that stops with the trolley has suppressed this remaining state. [Pendulum model](https://openstax.org/books/university-physics-volume-1/pages/15-4-pendulums)

**Hair, fabric and loose equipment.** Key the moving attachment, allowed collision and desired settling window. Let inertia, damping, air and interaction shape the response. If a cloak snags, the force may halt or rotate its wearer. Review [the 120 g cape](13-rig.md) for resolution and [chapter 5](05-forces-props.md) for pressure loads.

**Collapse or breakage.** Decide whether a load-driven event or a keyed story event initiates failure. Remove only the broken load path, retain surviving attachments, preserve fragment motion and recalculate support. A snapped tendon can remove a joint's ability to extend while leaving passive bending resistance. A fractured prop may keep swinging from its strap. A broken leg can change a quadruped's contact sequence to a new feasible gait or lead to a fall. Use the [condition laws](16-condition.md) and verify the new contact schedule instead of replaying the old pose trajectory.

## 21.9 What carries across every example?

Ask which quantity must be preserved at the next event. A strike preserves the incoming state until impact. A hold needs sustainable force. A throw needs a compatible release. A turn must respect angular momentum balance. Changing total angular momentum about the system COM requires an external moment or angular impulse. Orientation alone does not determine that momentum for an articulated body. A repeating move needs the next phase to begin with compatible rates, contacts and physical condition. A damaged structure needs the rest of the action to use its new connections. That distinction determines which graph is editable, which measurement proves success and which fallback can actually help.

[Review and acceptance](22-review.md) · [Master design](README.md)
