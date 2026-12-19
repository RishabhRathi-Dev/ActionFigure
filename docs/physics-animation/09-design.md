# 9 · Feasibility of directed physical animation

[Master analysis](README.md) · [Survey of existing methods](08-market.md) · [Worked shot](10-case-study.md) · [Motion selection](12-motion-selection.md) · [Review tests](22-review.md) · [Standalone design](30-standalone.md) · [Integration validation](31-validation.md)

**Can an artist choose two points and obtain a physically convincing animation for any object?** The answer depends on the promise being made. Under known forces, a specified object and a complete initial state give a forward problem. A destination asks the inverse question. The system must be able to change something capable of affecting that destination. Even a perfectly known object cannot reach arbitrary endpoint states under arbitrary force restrictions.

The most defensible general design is a way to express **an action, its admissible interactions and its success conditions**. The mechanics can then establish a feasible motion, a contradiction, or what remains uncertain. An unrestricted promise of a physically correct outcome from a surface mesh and two points fails on information and controllability grounds before any computational cost is considered.

## 9.1 Five different feasibility questions

| Question | Example of a favourable answer | Example of failure | Evidence that resolves it |
|---|---|---|---|
| Is the problem specified? | A particular handle must touch a moving hand within a time window | B refers to an unspecified place on a rotating tool | A local marker, target frame, timing and permitted relative motion |
| Does the model admit the action? | The required launch fits the available impulse and clears the scene | A passive object must cross a horizontal gap and arrive at rest without a contact | Momentum balance, reachability bound or a valid candidate trajectory |
| Can we identify the physical parameters? | Repeated timed free flights and measured object mass constrain a drag model | A single position sample is used to infer mass, wind, drag and release speed | Independent measurements or explicit assumptions with ranges |
| Can we find and retain a solution? | A smooth flight has a well-conditioned endpoint map | A grazing contact disappears as the initial pose moves slightly | Sensitivity, alternative event sequences, numerical refinement and residuals |
| Does the delivered animation retain the action? | Baked world-space markers and contact times agree after interchange | Reimported endpoints match but a full spin vanishes | Time-resolved pose, contact and action comparisons in the receiver |

These are separate claims. A numerical solution to an idealized model is useful evidence for the second question. It is insufficient evidence for every other row.

## 9.2 Same endpoints, different mechanisms

Let a body travel horizontally from zero to 4 m in 1 s. Initially it is at rest before any launch event. Compare a free throw, a sliding block, a rolling sphere, a spring return and a powered slider. The following assumptions make the mechanisms solvable by hand. Their purpose is to show why changing a mesh's physical interpretation can change the answer entirely.

### Free flight

The [one-second gravity-only launch](02-targeting.md) has horizontal speed 4 m/s and vertical speed +4.905 m/s. It arrives at speed 6.32922 m/s. It can cross B exactly. It cannot stop at B without another interaction. If the requested contact lies on a horizontal surface, an upward normal reaction alone cannot remove horizontal momentum. A supported contact, friction, a brake or an explicitly moving receiver changes the condition.

### A block that slides to rest

Allow a launch push and assume pure translation on a level surface, constant kinetic coefficient $\mu_k$, no tipping and no other horizontal load. During positive slip the acceleration is $-\mu_k g$ because the normal load is $mg$. The [Coulomb friction model](https://openstax.org/books/university-physics-volume-1/pages/6-2-friction) and constant-acceleration equations give

$$
T_{\rm stop}=\frac{v_0}{\mu_k g},\qquad
D_{\rm stop}=\frac{v_0^2}{2\mu_k g}.
$$

Demanding both D and T eliminates the launch speed,

$$
v_0=\frac{2D}{T},\qquad \mu_k=\frac{2D}{gT^2}.
$$

The four-metre example requires $v_0=8$ m/s and $\mu_k\approx0.81549$. If the actual surface has $\mu_k=0.40$, a launch chosen to stop at 4 m has speed $\sqrt{2(0.4)(9.81)(4)}\approx5.603$ m/s and takes about 1.428 s. A launch chosen to stop after one second travels only 1.962 m. Both constraints together are inconsistent with that surface and a single adjustable launch speed.

The inferred coefficient describes what would be needed by this idealized shot. It does not identify the material of the floor. Under the same model the work of friction over the 4 m stop is $-\mu_k mgD=-64$ J for 2 kg. This exactly removes the translational energy of the 8 m/s launch.

### Replace the block with a homogeneous sphere

Keep $v_0=8$ m/s, zero spin, $\mu_k g=8$ m/s² and the same ground. The sphere initially slides. Friction both slows the centre and spins the body up. Use positive rolling speed $\omega$ so that zero relative contact speed means $v=R\omega$. With $I=2mR^2/5$, the slip phase satisfies

$$
v(t)=v_0-\mu_k gt,\qquad
R\omega(t)=\tfrac52\mu_k gt.
$$

The second equation comes from $I\dot\omega=\mu_k mgR$. Solving for the first transition to pure rolling yields

$$
t_r=\frac{2v_0}{7\mu_k g}=\frac27\ \mathrm s,\qquad
v_r=\frac57v_0=\frac{40}{7}\ \mathrm{m/s}.
$$

On an ideal rigid horizontal surface with no rolling resistance, the sphere now needs no horizontal force to keep rolling at that speed. The position after one second is

$$
x(1)=v_0t_r-\tfrac12\mu_k gt_r^2+v_r(1-t_r)
=\frac{296}{49}\ \mathrm m\approx6.041\ \mathrm m.
$$

The block stops at 4 m. The sphere is more than 2 m farther along and still moving. Applying kinetic friction continuously after rolling starts would falsely stop it. Conversely, real rolling resistance, deformation or a brake would need a new physical model. [OpenStax on rolling and sliding](https://openstax.org/books/university-physics-volume-1/pages/11-1-rolling-motion) and [solid-sphere inertia](https://openstax.org/books/university-physics-volume-1/pages/chapter-11) support this derivation.

### A spring tied to B

Let an ideal linear spring and viscous damper act along a horizontal guide. With displacement from equilibrium $y=x-D$ the equation is

$$
m\ddot y+c\dot y+ky=0,\qquad
\omega_n=\sqrt{k/m},\qquad \zeta=\frac{c}{2\sqrt{km}}.
$$

Assume release from rest at A. At critical damping the repeated root is $-\omega_n$. Enforcing the initial conditions gives

$$
x(t)=D[1-(1+\omega_n t)e^{-\omega_n t}],\qquad
v(t)=D\omega_n^2te^{-\omega_n t}.
$$

For $m=2$, $k=200$ N/m and $c=40$ N s/m, $\omega_n=10$ rad/s. At 1 s the remaining distance is 1.998 mm and speed is 0.01816 m/s. This meets illustrative tolerances of 5 mm and 0.02 m/s, and both errors are decreasing by then. Exact rest at B is approached asymptotically. Crucially, the starting spring force is **800 N** and the initial stored energy is $kD^2/2=1600$ J. An apparently gentle finish can conceal a large launch load.

At $\zeta<1$ a displacement can cross zero with nonzero velocity and then overshoot. For the unforced linear spring, a nontrivial trajectory cannot reach both $y=0$ and $\dot y=0$ in finite time. The linear autonomous system has a unique solution through that exact state, namely equilibrium. A latch or dry friction changes the model. See [OpenStax on damped oscillation](https://openstax.org/books/university-physics-volume-1/pages/15-5-damped-oscillations) and [Modern Robotics on second-order error dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-1-of-3/).

### A powered slider

Allow an external bidirectional actuator along the guide. Starting and stopping at rest under a pure 36 N force limit is feasible by accelerating and braking at 32 N. A specified quintic easing curve instead requires 46.19 N and fails. Limiting acceleration rate to 72 m/s³ as well makes the one-second move impossible for **every** admissible curve with zero endpoint acceleration under those assumptions. The [full derivation](12-motion-selection.md) gives 1.22539 s as the new minimum time.

The different answers above arise from the source and destination of energy, the availability of torque, and when motion changes type. A generic “strength” control obscures these distinctions. An artist reasoning about a block, a rolling object, a spring and a powered carriage needs different physical information.

## 9.3 What the trajectory can reveal about the object

Physical parameters are **identifiable** when the available observations distinguish them under the model being assumed. The distinction between estimating a state and identifying a model is discussed in [MIT's system identification notes](https://underactuated.mit.edu/sysid.html).

| Observation | What it can reveal under the stated model | Remaining ambiguity |
|---|---|---|
| Free-flight positions with known units, gravity and time | Initial translation and velocity | Mass cancels from the gravitational acceleration. Endpoints alone do not reveal spin history. |
| Translation under a known external force in isolation | A mass estimate through $m=F/a$ along the force direction | Unknown support forces, drag or hidden actuators change net force |
| Stop distance and speed of a nonrotating block | Effective coefficient in the dry-sliding model | A brake or speed-dependent resistance could produce the same total work |
| Rotation under a known pure torque from rest | Inertia about the excited principal axis | One test cannot identify all entries of a 3D tensor |
| Drag-induced deceleration in known air | The combined parameter $\rho C_D A/(2m)$ if direction and loads are known | A single fixed-geometry flight cannot separate independent changes in mass, coefficient and area that leave that ratio unchanged |
| Recorded bone or prop poses | Kinematic history up to sampling and reconstruction error | Different distributions of muscle forces, contact loads and constraints can reproduce it |

The strongest impossibility arguments here involve **invariance**. In a gravity-only shot, multiplying m by any positive constant leaves all free-flight positions unchanged. In the quadratic drag model, scaling both mass and effective area by the same factor does the same if all other quantities remain unchanged. No higher frame rate can identify those two parameters separately from the invariant observations. An independent scale, a measured mass or a known impulse removes a different ambiguity.

A second kind of uncertainty arises when an inverse problem is unique in theory but sensitive to noise. For example, an acceleration estimate from independent position samples separated by h is

$$
\hat a_k=(x_{k+1}-2x_k+x_{k-1})/h^2.
$$

If each position has independent zero-mean noise with common standard deviation $\sigma_x$, variance addition gives $\operatorname{sd}(\hat a_k)=\sqrt6\,\sigma_x/h^2$. At $\sigma_x=1$ mm this is about **1.41 m/s² at 24 Hz** and **35.27 m/s² at 120 Hz**. A higher sample rate reduces smooth interpolation error while amplifying fixed independent noise in this particular raw second derivative. Correlated errors or a fitted trajectory change the calculation. A smoothing window trades noise against the temporal detail of a real impact. [NIST, propagation of uncertainty](https://www.nist.gov/pml/nist-technical-note-1297/nist-tn-1297-appendix-law-propagation-uncertainty)

Consequently a large reconstructed force spike might be a collision, measurement noise or a discontinuity introduced during animation resampling. Comparing pre-event and post-event momentum over a known interval is often more interpretable than assigning a peak contact force from sparse positions. Peak force requires a credible contact duration and load profile.

## 9.4 How tight can the arrival requirement be?

Define the error of the actual feature relative to the moving target as $\mathbf e=\mathbf x_C+R\mathbf r_B-\mathbf b$. Suppose for a local analysis that COM flight is ballistic, and that uncertainty in orientation is described by a small **world-frame** rotation vector $\delta\boldsymbol\theta$ at fixed T. Linearizing gives

$$
\delta\mathbf e\approx
\delta\mathbf A+T\delta\mathbf v_0+\tfrac12 T^2\delta\mathbf g+
R\,\delta\mathbf r_B+
\delta\boldsymbol\theta\times(R\mathbf r_B)-
\delta\mathbf b+
(\mathbf v_G-\mathbf v_{\rm target})\delta T.
$$

The point velocity $\mathbf v_G$ includes rotation, so an orientation error caused by timing is already present in the last term. Do not add it a second time. The formula assumes small errors, smooth motion and a fixed event sequence. It follows by differentiating the [rigid feature trajectory](01-mechanics.md) and [flight equation](02-targeting.md).

Take the [spinning shot](10-case-study.md) at 1 s with a stationary target and a 150 mm grip offset. Suppose **one** error source acts at a time.

| Perturbation | Resulting displacement to first order | Interpretation for a hypothetical 5 mm budget |
|---|---:|---|
| 5 mm COM release position | 5 mm | Consumes the full budget |
| 0.01 m/s initial speed error along one axis | 10 mm | The release velocity must be closer than 0.005 m/s if this is the only source |
| 1° angular error about an axis perpendicular to the grip offset | 2.62 mm | About half the budget |
| 1 ms timing error at 5.63042 m/s relative grip speed | 5.63 mm | Timing alone requires about 0.89 ms or less in this local model |
| 0.02 m/s² acceleration bias along one axis over 1 s | 10 mm | Verify gravity and hidden loads before blaming interpolation |

The exact fixed-axis chord for a perpendicular offset of length r and rotation difference $\theta$ is $2r\sin(|\theta|/2)$ for the shortest rotation. This gives a convenient independent check on the small-angle result. The timing limit is a statement about **relative** motion. A co-moving receiver can reduce position sensitivity even when both world velocities are large.

When errors align, a conservative first-order bound sums individual bounds. For small random errors with specified covariance $\Sigma$ and sensitivity matrix S, the local output covariance is $S\Sigma S^\mathsf T$. The off-diagonal terms matter. A grip and a target inheriting the same world offset can exhibit large absolute error and tiny relative error. Conversely, two individually consistent clips can have different time origins. Without evidence for a distribution, report bounded scenarios and sensitivity. A numerical success probability would require further assumptions. See [NIST on correlations](https://www.nist.gov/pml/nist-technical-note-1297/nist-tn-1297-appendix-law-propagation-uncertainty) and [Tedrake on robust and stochastic control](https://underactuated.mit.edu/robust.html).

## 9.5 Why retiming and resizing change the physics

Let $\tilde{\mathbf x}(t)=s\mathbf x(t/\lambda)$ where s is a **physical** change in length and $\lambda$ is the new duration divided by the old. The chain rule gives

$$
\tilde{\mathbf v}=\frac{s}{\lambda}\mathbf v,\qquad
\tilde{\mathbf a}=\frac{s}{\lambda^2}\mathbf a,\qquad
\tilde{\mathbf j}=\frac{s}{\lambda^3}\mathbf j.
$$

For a gravity-only geometrically similar flight on the same planet, $s/\lambda^2=1$. A quarter-size scene requires half the duration for dynamically similar ballistic motion. This is different from converting metres to centimetres, which changes numerical representation while leaving physical dimensions and elapsed time unchanged. See [mesh scaling](04-meshes.md) and [engine coordinate conversions](07-game-engines.md).

**A three-frame revision.** From a one-second throw at 24 fps, cutting three frame intervals leaves 0.875 s. If the old positions are simply played faster, the implied acceleration is $9.81/(0.875)^2\approx12.813$ m/s² downward. Preserving actual gravity instead requires launch $(4.57143,0,4.291875)$ m/s and a new apex at about 1.939 m, down from 2.22625 m. A full turn now requires 7.18078 rad/s. These changes affect the rail clearance and the release effort even if the endpoints look unchanged.

**Why similarity can fail in wind.** Under solid geometric scaling at fixed density, mass grows as $s^3$, area as $s^2$. Under gravitational time similarity velocity scales as $\sqrt s$. If even the airspeed scales the same way and the drag coefficient is kept fixed, quadratic drag acceleration scales as $s^2 s/s^3=1$. But leaving a world wind unchanged breaks the relative-velocity scaling. The coefficient itself may depend on flow regime. A blanket retime cannot guarantee similarity across contacts, aerodynamic effects and material response. [NASA Glenn on drag coefficient and flow conditions](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-coefficient/)

## 9.6 Feasibility by scope

| Proposed scope | Defensible conclusion | Consequential unknown or limitation |
|---|---|---|
| Timed passive flight through an unobstructed stationary mark | Analytically solvable for a point under constant acceleration with free launch | The actual launcher may be unable to produce that state |
| Arbitrary rigid prop hitting with a named feature | Solvable in important special cases and testable for a specified inertial model | Rotation, fit, timing and event order are coupled. A centre hit alone provides little evidence. |
| A predictable bounce into a region | Tractable for known geometry and a stable contact sequence | Material-pair response, spin, clipping an edge and multiple contacts may change the outcome discontinuously |
| General wind, cloth and arbitrary surfaces | Meaningful once behaviour, force approximation, collision thickness and material are specified | Surface geometry underdetermines density, drag, internal structure and deformation |
| Pickup and throw by a keyed character | Hand pose, velocity compatibility and flight can be analysed | A kinematic hand can hide reaction loads that an active figure cannot sustain |
| Whole-body response with no hidden root forces | A well-defined dynamics and control problem for a particular rig and skill | Unknown actuators, changing support and contact planning dominate feasibility |
| Exact approved take in Blender and several engines | Baked world-feature agreement is a measurable goal | Engine resampling, hierarchy and contact timing must be evaluated in the receiving representation |
| Arbitrary live interactions with identical trajectories in all engines | A universal guarantee is unsupported | Integration, shape generation, friction combination, drive and contact semantics differ |
| A commercially differentiated product | There are documented adjacent and direct alternatives | The size and frequency of unsolved user problems require independent evidence |

The relevant evidence is developed in [contact mechanics](03-simulation.md), [meshes](04-meshes.md), [external loads](05-forces-props.md), [Blender](06-blender.md), [game engines](07-game-engines.md), [the market survey](08-market.md) and [articulated dynamics](11-characters.md). The assessment above is an engineering judgement, with no claimed end-to-end product benchmark.

### What computational cost can be inferred?

An analytic flight through a point needs a fixed amount of arithmetic for the release. Certifying the same flight against moving geometry adds a separate continuous collision problem. In the wind case three free launch components require six perturbed trajectories per central-difference Jacobian. With 120 ticks and four derivative evaluations per RK4 step, one such Jacobian costs $6(120)(4)=2880$ derivative evaluations, excluding the original and trial trajectories. If one instead varies every force component every tick, the same naive differencing scheme would have 360 variables and need 720 perturbed trajectories for one Jacobian. This is a reason to exploit trajectory structure, sparse sensitivities or lower-dimensional controls. It does not predict a frame rate. [MIT on direct shooting and transcription](https://underactuated.mit.edu/trajopt.html)

For delivery, uncompressed rigid poses and velocities have 13 scalars per body per sample. At 4 bytes each, 100 bodies over 10 s at 120 Hz including endpoints require 6,245,200 bytes before metadata and contacts. A 50,000-vertex deforming mesh storing only XYZ at 241 frames requires 144,600,000 bytes. Skinning, reduced coordinates or compression can change the comparison, as can storing a surface merely as rendered geometry. The figures quantify the consequence of different physical representations. They are not measurements of a particular file format.

## 9.7 How to judge a result before choosing a tool

A review should answer four questions in order.

1. **What is proven?** An exact solution, a reachable-set bound or a geometric counterexample can settle a narrowly specified question. A failed local search leaves an unresolved question. Report the assumptions beside the verdict.
2. **What is robust?** Vary the uncertain quantities independently and jointly. Identify the first surface that changes contact order and how close the nominal result lies to that boundary. The [wind trial](10-case-study.md) shows why close agreement at one parameter value is weak evidence for nearby cases.
3. **What survives delivery?** A motion track can preserve appearances but omit causes. Initial velocity, torque history, constraint state and contact law answer different questions. The receiving artist needs the information required for the anticipated revision.
4. **What is valuable?** Distinguish a missing physical capability from inconvenient authoring, a conversion defect, or a shortage of reliable input measurements. Each suggests a different remedy. The [market evidence](08-market.md) can identify plausible alternatives, while only comparisons on representative work establish their relative value.

The most consequential design choice is whether the desired outcome is an approved recording, an editable physical explanation or a behaviour that reacts to new circumstances. A recording can be judged by its world-space and screen-space error. An explanation also needs an account of every load and reaction. A live behaviour needs a policy for conditions that differ from the original shot. Selecting a specific application or engine before making that distinction would answer the wrong question.

[Study the complete throw](10-case-study.md) · [Return to the master analysis](README.md)
