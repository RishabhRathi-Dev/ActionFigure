# 48 · Planning when to activate and relax a muscle

[Master guide](README.md) · [Arm geometry and loads](14-arm.md) · [Choosing a motion](12-motion-selection.md) · [Forward solver](46-coupled-step.md) · [One-step failures](47-arm-step.md) · [Seven-muscle calculation](49-planned-reach.md)

**The planner chooses a history of muscle commands that the physical solver can execute.** To lift a weight on time, it must see the braking demand while the hand is still accelerating. To hold the weight after arrival, it must leave the muscles, tendons and joints in a state that can support it. Two trajectories that pass through the same final position can have completely different futures.

In [chapter 47](47-arm-step.md), the moving arm could deliver exactly the desired torques at one instant. Only 4.167 ms later, the prepared shoulder state could no longer deliver the requested endpoint speed and the wrist could not relax fast enough. This chapter asks what earlier commands could avoid that problem. [Chapter 49](49-planned-reach.md) constructs and checks an entire one-second movement with seven actuated paths. Its initial muscle states and passive properties are specified separately from the short local experiment in chapter 47.

## 48.1 Define a successful arrival

For a planner without arm-specific assumptions, see [chapter 50](50-custom-muscles.md) on arbitrary paths, custom response laws, tail shaping and ground-force timing.

Keep the shoulder fixed at $(0,1.40)$ m and the 1 kg payload fixed at the hand marker $H$. Forward is $x$, up is $z$. The animator supplies $A=(0.35,1.10)$ m, $B=(0.55,1.40)$ m, duration $D=1$ s and a level hand. Retain the positive elbow bend. No shelf, disturbance or failure is included in the baseline. The unrestricted object in the artist's scene would require a grip model if it could slip.

Let $q=(q_s,q_e,q_w)^\mathsf T$, $v=\dot q$ and $\phi=q_s+q_e+q_w$. Arriving at a point, arriving at rest and remaining there are three distinct requirements.

| Intended ending | Conditions at $t=D$ | Conditions beyond $D$ |
|---|---|---|
| Pass through | $H=B$ with permitted orientation and velocity | Continue the motion |
| Stop | $H=B$, target orientation, zero endpoint velocity and angular rate | May immediately reverse or depart |
| Hold the load | Stop plus compatible tendon extensions, activations and joint moments | Verify equilibrium or simulate through the requested hold |
| Hand off the load | Position and velocity relative to the receiver, timed load transfer | Account for transfer of support and the release of stored energy |

For the particular hold, require $q(D)=q_B$, $v(D)=0$, $\dot v(D)=0$, $\dot a(D)=0$, zero fibre and tendon speeds, and static balance with the load. Apply the same equilibrium test at A. With fixed passive properties, constant loads and no evolving damage or fatigue, a static solution can continue with $u(D)=a(D)$. A fatiguing muscle can pass this instantaneous test and still fail a long hold. Verify the duration that matters.

There are three useful levels of animator authority.

1. **Prescribe the whole path and its timing.** Find muscle commands for exactly that motion, or identify the incompatible requirement.
2. **Prescribe the path and arrival time.** Choose progress along that path. Earlier braking or a slower central region may make the motion achievable.
3. **Prescribe events and tolerances.** Optimize timing, path, hand angle, posture or support within the authorized freedom. Preserve each hard contact, deadline and collision condition.

[Dembia et al., OpenSim Moco, especially Figure 5](https://journals.plos.org/ploscompbiol/article?id=10.1371%2Fjournal.pcbi.1008493) distinguish prescribed motion, tracking and prediction. [MIT on trajectory optimization](https://underactuated.mit.edu/trajopt.html) gives the general constrained optimal control framework. Our proposed control hierarchy is a product choice.

## 48.2 Separate excitation, activation, tension and torque

For path $i$, let $u_i$ be excitation, $a_i$ activation, $F_i$ the active-force scale, $T_i$ the tension transmitted by the tendon, and $R_i$ its vector of moment arms. We use a positive fibre speed for lengthening. For the first design, locally approximate active pull by $F_i a_i$. The passive fibre spring and damper supply additional forces. The resulting tendon tension contributes $R_iT_i$ to the joints.

Our constant-time activation approximation is

$$
\dot a_i=\frac{u_i-a_i}{\tau_i},\qquad 0\le a_i,u_i\le1.
$$

Rearranging gives the first direct planning equation,

$$
\boxed{u_i=a_i+\tau_i\dot a_i}.
$$

| Relationship | What is happening |
|---|---|
| $u_i>a_i$ | Activation rises |
| $u_i=a_i$ | Activation is instantaneously constant |
| $u_i<a_i$ | Activation falls even if excitation is still substantial |
| $u_i=0$ | Fastest exponential relaxation for this law |
| $u_i=1$ | Fastest exponential recruitment for this law |

A decreasing command can still be above current activation. The muscle can still be activating. A lengthening muscle can still carry positive tension and absorb mechanical work. Falling activation can coexist with rising tension if the tendon is being stretched. These distinctions matter for the graph editor and for failure detection.

[OpenSim's activation model](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53090590/First-Order%20Activation%20Dynamics) and [De Groote et al., equations 1–2](https://rcnl.rice.edu/PDFs/abe2016.pdf) describe more physiological choices, including state dependence. [Millard et al., §§2.2–2.3](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) discuss equilibrium musculotendon models. Our constant $\tau_i$ and linear force approximation permit explicit calculations. They are fictional rig parameters.

### The earliest and latest time to act

From the command limits,

$$
-\frac{a_i}{\tau_i}\le\dot a_i\le\frac{1-a_i}{\tau_i}.
$$

Over a future interval $\Delta$ the exact reachable activation interval for this isolated filter is

$$
a_0e^{-\Delta/\tau_i}\le a(\Delta)\le
1-(1-a_0)e^{-\Delta/\tau_i}.
$$

The minimum time to go from $a_0$ to $a_1$ is found by taking the fastest admissible control,

$$
\Delta_{\min}=
\begin{cases}
\tau_i\ln[(1-a_0)/(1-a_1)]& a_1>a_0,\\
\tau_i\ln(a_0/a_1)&a_1<a_0,\\
0&a_1=a_0 .
\end{cases}
$$

For $\tau_i=40$ ms, raising activation from 0.30 to 0.80 requires at least 50.11 ms. If 0.80 is needed at 250 ms, full excitation must begin by 199.89 ms if the muscle is still at 0.30 when the ramp begins. Dropping from 0.80 to 0.30 requires at least 39.23 ms. For a 500 ms target, the latest start for full relaxation is 460.77 ms. These are filter bounds. The tendon, other joints and the need to preserve the earlier motion can demand more lead time. With this law, exact activation 1 or 0 cannot be reached from an interior value in finite time. Use tolerances or interior targets.

The inverse bound is useful for planning backward from a deadline. If activation must lie in $[a_L,a_U]$ at the next sample, write $\alpha=e^{-h/\tau_i}$. The previous activation must lie inside

$$
[0,1]\cap
\left[\frac{a_L-(1-\alpha)}{\alpha},\frac{a_U}{\alpha}\right].
$$

Intersect this interval with the forward reachable interval and the permissible activation for each load. Empty intersection rules out the selected schedule. Nonempty individual intervals still have to agree on the tension of a muscle that crosses two joints.

For a constant command over one step, the exact inverse is

$$
u_k=\frac{a_{k+1}-\alpha a_k}{1-\alpha}.
$$

If a separate transport delay $d$ is authored, the command issued at $t$ reaches the activation filter at $t+d$. Include queued commands in the state and shift the planned input earlier by $d$ where history allows. An activation time constant is not a pure delay. The phase difference between peaks depends on the curve itself.

## 48.3 Work backward from a timed hand path

Write progress $s(t)$ from zero to one. For the straight reach, $H=A+(B-A)s$. A level hand places the wrist 0.10 m behind the marker. Relative to the shoulder the wrist is $(x,z)=(0.25+0.20s,-0.30+0.30s)$. With upper arm $l_1=0.30$ m and forearm $l_2=0.25$ m,

$$
\begin{aligned}
q_e &= \arccos\left(\frac{x^2+z^2-l_1^2-l_2^2}{2l_1l_2}\right),\\
q_s &= \operatorname{atan2}(z,x)-
\operatorname{atan2}(l_2\sin q_e,l_1+l_2\cos q_e),\\
q_w &=-q_s-q_e .
\end{aligned}
$$

Reject impossible triangles, collisions and disallowed branches. For a known path in joint space,

$$
v=q'(s)\dot s,\qquad \dot v=q'(s)\ddot s+q''(s)\dot s^2,
$$

where here $q'(s)=dq/ds$ and $q''(s)=d^2q/ds^2$ denote **whole-vector path derivatives**. [Chapter 14](14-arm.md) also solves for these velocities and accelerations by differentiating the hand Jacobian. Near a singularity, a small marker change may demand a very large joint rate. Test joint ranges and velocity limits throughout the reach.

With the sign convention of [chapter 46](46-coupled-step.md), the required net muscle moment is

$$
d=M(q)\dot v+c(q,v)+G(q)
-\tau_{\rm joint}-\tau_{\rm ext}
-\tau_{\rm motor}-J_c^\mathsf T\lambda .
$$

For an unsupported, muscle-driven arm with joint stiffness $K$ and damping $D_j$, this simplifies to

$$
d=M\dot v+c+G+K(q-q_0)+D_jv,\qquad RT=d.
$$

The payload is included once in $M,c,G$. A known carried load with offset or rotary inertia changes all relevant terms. An unknown hand reaction at a surface must be solved with the other unknown loads. See [Lynch and Park, Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/) and [MIT's multibody equations](https://underactuated.mit.edu/multibody.html).

A retime of a fixed geometric path changes accelerations and quadratic velocity terms with $1/D^2$, velocity-proportional damping with $1/D$, and gravity and fixed spring loads at a given pose with $D^0$. This is why multiplying every force by the playback-speed ratio fails.

## 48.4 Why the original smooth timing needs another check

The [original arm example](14-arm.md) uses the quintic $s=10r^3-15r^4+6r^5$, $r=t/D$. It has zero endpoint velocity and acceleration. Its third time derivative just inside either endpoint is $60/D^3$. A static hold has zero jerk. This is a legitimate geometric timing choice, and it exposes a limitation of the specified actuator dynamics.

**A necessary compatibility test at departure.** Suppose the arm starts in full static equilibrium, the series tendons are elastic and taut, fibre viscosity is positive, excitation is bounded, activation is continuous, and no support, capacity, rest length or external load suddenly changes. Initially $\dot L=0$. The viscous fibre law fixes its speed from current tension, activation and length. All are initially unchanged, so $\dot x=0$ even if the command jumps. Then $\dot T=k_t(\dot L-\dot x)=0$. With zero joint speed and acceleration the time derivative of the passive joint moment is zero as well.

Differentiate the dynamic equation at rest. The derivative of inertia multiplying acceleration, the quadratic velocity bias, the gravity derivative and the moment-arm derivative vanish under these conditions. It follows that $M(q_A)q^{(3)}(0^+)=0$. The free forward dynamics require zero joint jerk at departure.

The one-second quintic instead requests hand jerk $(12,18)$ m/s³. Differentiating the pose equation at rest gives

$$
\begin{bmatrix}0.30&0&0\\0.35&0.35&0.10\\1&1&1\end{bmatrix}
q^{(3)}(0^+)=
\begin{bmatrix}12\\18\\0\end{bmatrix}.
$$

Thus $q^{(3)}=(40,32,-72)^\mathsf T$ rad/s³. Using the rod and payload matrix at A,

$$
\begin{bmatrix}
0.45566667&0.17966667&0.04133333\\
0.17966667&0.17966667&0.04133333\\
0.04133333&0.04133333&0.01133333
\end{bmatrix}q^{(3)}
=\begin{bmatrix}21.00\\9.96\\2.16\end{bmatrix}
\ {\rm N\,m/s}.
$$

**The exact original clock is incompatible with this initial state.** The same issue occurs when joining a true steady hold at B. This proof is specific to the constitutive and initial conditions above. An ideal torque motor, a change in external support, a prepared moving internal state or permitted tracking error alters the question.

### Preserve the path and deadline, change the endpoint smoothness

A seventh-degree progress function $35r^4-84r^5+70r^6-20r^7$ also sets jerk to zero. The fourth derivative can still jump, which can require a command jump. To connect the command continuously to both holds, choose a progress rate proportional to $r^4(1-r)^4$. Its integral from zero to one is $1/630$. Normalizing and integrating gives

$$
\begin{aligned}
s(r)&=126r^5-420r^6+540r^7-315r^8+70r^9,\\
\dot s&=630r^4(1-r)^4/D,\\
\ddot s&=2520r^3(1-r)^3(1-2r)/D^2 .
\end{aligned}
$$

The first four derivatives of $s$ vanish at both boundaries. This removes the identified endpoint mismatch for smooth routing and allocation. It increases peak progress rate from 1.875 to 2.4609375 per second in the one-second shot, so peak capacity and relaxation must be checked again. This polynomial is derived here for the actuator test. [Flash and Hogan](https://pubmed.ncbi.nlm.nih.gov/4020415/) studied minimum-jerk hand movement. Their study does not prescribe our ninth-degree curve or our muscle schedule.

If the animator locks the original timing curve exactly, report the incompatibility before proposing an authorized change. If they lock just A, B, the straight path and one second, the new clock can be evaluated as a candidate.

## 48.5 Determine how much each muscle should pull

Consider one shoulder pair with opposing moment arms of 0.05 m. An external demand of 13.32525 N m fixes $T_+-T_-=266.505$ N. Both $(276.505,10)$ N and $(286.505,20)$ N produce it. The second distribution has larger internal forces. In a model whose stiffness depends on activation, that may change the response to a disturbance. In a locally linear model with fixed stiffness and fixed moment arms it need not increase stiffness at all.

More generally, if $R$ has a nontrivial null space and $T_p$ is one solution,

$$
T=T_p+Nz,\qquad RN=0.
$$

The columns of $N$ redistribute internal load without changing the instantaneous joint moments. Only distributions meeting the pull-only limits, passive forces, muscle dynamics, shared routing, damage and other bounds are admissible. For seven paths with three independent joint equations the unconstrained null space has dimension four. Fixing the three antagonist tensions can leave one scalar freedom. A path crossing two joints has one tension shared by its two rows.

An initial allocation can minimize $\tfrac12T^\mathsf T W T$ subject to $RT=d$, with $W$ positive definite. With independent rows and no active bounds, stationarity gives $WT=R^\mathsf T\lambda$ and

$$
T=W^{-1}R^\mathsf T(RW^{-1}R^\mathsf T)^{-1}d .
$$

A negative cable tension invalidates this unconstrained solution. Re-solve with the actual bounds. Selecting the smallest force at every instant can also demand an impossible transition between two feasible allocations. The full problem needs a cost and dynamics over time. [De Groote et al., equations 8–17](https://rcnl.rice.edu/PDFs/abe2016.pdf) treat the muscle redundancy problem using direct collocation. [The MocoInverse guide](https://opensim-org.github.io/opensim-moco-site/docs/1.1.0/html_user/mocoinverse.html) discusses how prescribed motion may exceed force or activation-rate capacity.

### What does “best” mean?

| Animator direction | Candidate variable or cost | Failure to avoid |
|---|---|---|
| Move economically | Integral of squared normalized excitation | Calling this proxy calibrated metabolic energy |
| Brace for a known impact | Minimum opposing tension or measured disturbance cost | Equating high tension with guaranteed stability |
| Protect an injured muscle | Lower active capacity, specify permissible tension or penalize exposure | Hiding damage with an unlimited tracking motor |
| Look hesitant | Constrain progress and dwell windows, allow interruption in the path | Smoothing through a mandatory pause |
| Arrive decisively | Hard endpoint window and authored speed or impulse objective | Requiring a stop and a nonzero through-speed at the same moment |
| Reduce command chatter | Penalize command rate, constrain bandwidth | Suppressing required timing with excessive filtering |

The weights select among already admissible performances. Quantities with different units need specified scales. Force, activation, peak stress, energy and visibility are different objectives. A physiological claim would require a validated model and subject-specific evidence.

## 48.6 Invert the tendon and fibre dynamics

Assume a taut, elastic tendon, an unpennated massless junction, a constant active scale $F_i>0$, a fibre spring $P_i(x_i)$ and damper $c_i>0$. With tendon slack length $L_{t0,i}$,

$$
T_i=k_{t,i}(L_i(q)-x_i-L_{t0,i}),\qquad
T_i=F_i a_i+P_i(x_i)+c_i\dot x_i.
$$

Given a proposed tension history, the fibre length and activation are determined. Suppress the path index for readability.

$$
\begin{aligned}
x &=L(q)-L_{t0}-T/k_t,\\
\dot x&=\dot L-\dot T/k_t,\qquad
\ddot x=\ddot L-\ddot T/k_t,\\
a&=(T-P(x)-c_f\dot x)/F,\\
u&=\frac{T-P(x)-c_f\dot x+
\tau_a[\dot T-P'(x)\dot x-c_f\ddot x]}{F}.
\end{aligned}
$$

Here $\dot L=-R_i^\mathsf T v$ and $\ddot L=-R_i^\mathsf T\dot v-\dot R_i^\mathsf T v$ for work-consistent smooth routing. [Sherman et al. on moment arms](https://pmc.ncbi.nlm.nih.gov/articles/PMC4404026/) explain the conditions for the length derivative. The formulas above are our algebraic inversion of the stated model. They show exactly where a command can become infeasible, even when $T$ itself looks reasonable.

**Why derivatives up to fourth order appear.** The required torque contains $\ddot q$. In a smooth direct allocation $T$ can depend on $\ddot q$, $\dot T$ on joint jerk, and $\ddot T$ on the fourth derivative of $q$. A small noisy positional key can produce a large excitation spike. For noisy input, fit a trajectory within an approved tolerance, or optimize states and controls together. Avoid blindly differentiating raw samples four times.

If $F$ varies, write $a=F_a/F$ and differentiate the quotient, $\dot a=(\dot F_a-a\dot F)/F$ where $F>0$. At a rupture or $F=0$ the division is invalid. Enforce zero active pull, keep passive structures only if the impairment model preserves them, and solve the remaining paths again. If a force-length-velocity factor multiplies $F$, its state dependence and derivatives also matter. Pennation, slack, changing routing branches or a nonlinear tendon require the appropriate constitutive equations. See [Millard et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3705831/) and [van den Bogert et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3217276/).

### Why a fixed advance in frames cannot replace the calculation

For the activation filter alone, a sinusoidal target $a(t)=a_b+A\sin(\omega t)$ needs

$$
u(t)=a_b+A\sin(\omega t)+\tau_a\omega A\cos(\omega t).
$$

The commanded oscillation has amplitude $A\sqrt{1+(\tau_a\omega)^2}$ and leads by $\arctan(\tau_a\omega)/\omega$ seconds. Different frequencies need different gains and timing. For $a_b=0.5$, $A=0.3$ and $\tau_a=0.04$ s, the necessary command amplitude reaches the allowed 0.5 at about 5.31 Hz. Faster exact oscillations of the same amplitude exceed the filter bounds alone. Tendon dynamics and activation-dependent parameters can further change the result.

## 48.7 Solve the full planning problem when the trajectory is free

For a general shot define state $X=(q,v,a,x,z)$, where $z$ contains relevant history, and controls $u(t)$. Include tendon tensions and contact reactions as algebraic unknowns. Choose an initial state, time interval and permitted changes to the path. An example objective is

$$
\begin{aligned}
\mathcal J ={}& \Phi(X(D))+\int_0^D
\left(
\lVert W_h(H-H_d)\rVert^2+
\lVert W_\phi(\phi-\phi_d)\rVert^2\right.\\
& \left.\qquad+\lVert W_u u\rVert^2+
\lVert W_r\dot u\rVert^2+
\lVert W_b(T_{\rm opp}-T_{\rm brace})\rVert^2
\right)\,dt .
\end{aligned}
$$

Use exact equalities or tolerances for hard keys. An endpoint cost alone permits a late or inaccurate arrival if the tradeoff is cheaper. Use an explicit $H(q(D))=B$, an approved distance tolerance or a required window. Enforce dynamics, admissible excitation, available tension, lengths and stops, grip rules, contact feasibility, collision clearance and the chosen hold. When optimizing a variable endpoint time, include its cost and permitted interval. Do not report an early arrival as a minimum-time proof.

**Practical choices for a solver we own**

1. **Prescribed motion.** With a fixed branch and fixed geometry trajectory, the mapping from a tension distribution to activation and excitation can be affine. Squared costs and linear bounds then admit a convex quadratic subproblem. [Chapter 49](49-planned-reach.md) solves a single-degree-of-freedom example analytically.
2. **Direct shooting.** Optimize a small set of command curves and run the forward solver for each trial. Dynamics hold along each successful rollout. Early perturbations may cause large late differences. Constraints far in the future can be difficult to satisfy.
3. **Multiple shooting.** Split the motion at chosen times, introduce intermediate states and require each integrated segment to reach the next state. This permits useful initial guesses for long shots but adds matching constraints.
4. **Direct transcription or collocation.** Represent states and commands at time nodes. Impose discrete transition equations or integration residuals between nodes. Solve sparse coupled constraints for the trajectory. The results require verification between nodes and a forward replay.
5. **Hybrid movement.** For a reach that makes contact, separate free approach, impact if any, support and release. Enforce appropriate transition conditions. Vary contact times or test plausible phase choices. A sticking hand needs a compressive reaction and admissible friction. A release cannot retain the old supporting impulse.

For example, on a smooth explicit branch $\dot X=f(X,u)$ a trapezoidal collocation condition is

$$
X_{k+1}-X_k-\frac{h_k}{2}
[f(X_k,u_k)+f(X_{k+1},u_{k+1})]=0.
$$

Algebraic force balance still has to hold. Alternatively constrain the trajectory with the actual transition law of [chapter 46](46-coupled-step.md). These are different discrete problems. Verify at a finer time resolution after optimizing. The error measured against the design solver and the error measured against a more accurate continuous reference answer different questions.

[MIT on trajectory optimization](https://underactuated.mit.edu/trajopt.html), [De Groote et al.](https://rcnl.rice.edu/PDFs/abe2016.pdf) and [Dembia et al.](https://journals.plos.org/ploscompbiol/article?id=10.1371%2Fjournal.pcbi.1008493) cover the numerical foundations. The proposed selection and acceptance tests are specific to ActionFigure.

## 48.8 Keep the deadline when a new observation arrives

In the offline editor the solver can see future keys. In an interactive setting it knows only the communicated objectives, current observations and predictions. Use the last accepted state, including activation and stored tendon stretch. At time $t_k$, the time still available is $D-t_k$. Do not silently give the character another full second after each correction.

- **Known future event.** A visible weight change can justify earlier activation. Check whether anticipation disturbs the current hold. Earlier activation requires an opposing moment, admissible internal redistribution, a support or an allowed preparatory movement.
- **Unexpected event.** Advance to the observed event, update the true state and replan from there. Past history is fixed. A purely reactive controller cannot anticipate an unannounced failure.
- **Prediction horizon ends before the key.** Keep a terminal feasibility estimate, a reference for the later phase or a longer plan. A locally cheap choice may leave too little time to brake or too little tension to hold.
- **Prediction horizon includes the key.** Enforce the remaining deadline, solve the coupled action and execute only the first control segment. Measure again and repeat. Delay and unexecuted queued inputs remain part of the next initial state.

[Mehrabi et al., Methods and Figure 2](https://www.frontiersin.org/journals/computational-neuroscience/articles/10.3389/fncom.2016.00143/full) demonstrate nonlinear model predictive control on a planar musculoskeletal reaching task. Their problem, horizon, cost and arm differ from our design. A fixed deadline and a sustained hold are additional requirements here.

### What should be reported when the planner cannot satisfy a request?

| Finding | What it establishes | Useful response |
|---|---|---|
| Target outside the allowed reach set | Geometry prevents the fixed-base task | Allow shoulder movement, torso motion, a step or a changed target |
| Required moment outside all available tension combinations | Local force failure at that pose and acceleration | Change posture, support, load or timing where acceleration matters |
| Activation interval empty | The assumed initial state cannot reach the requested activation on time | Prepare earlier, redistribute load, change timing or report a miss |
| One chosen allocation fails | Only that allocation or restricted family has failed | Try another load distribution or a broader trajectory problem |
| A contact would have to pull or exceed friction | This support assumption fails | Test lift, slip or a different permitted grip |
| Numerical search stops without convergence | No verified answer has been found | Refine, initialize differently, check conditioning or report unresolved |
| The hand arrives but drops in the hold | Endpoint pose was insufficient | Enforce terminal internal state, static capacity and hold duration |

For [Blender](28-blender-host.md) and standalone, use the complete shot to propose an editable schedule and inspect the realized action before baking. [Godot and Unreal](29-game-hosts.md) can play that approved skeleton without solving the muscle problem. Live response needs the physical state and a tested online budget. The planner and solver must agree on the command interpolation, timestep, load ownership and event order. [The next chapter](49-planned-reach.md) quantifies how much these choices matter.
