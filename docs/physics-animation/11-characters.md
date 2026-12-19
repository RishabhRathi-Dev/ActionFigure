# 11 · When the object is an articulated character

[Guide](README.md) · [Targeting](02-targeting.md) · [Mesh and rig preparation](04-meshes.md) · [Grips and forces](05-forces-props.md) · [Worked arm](14-arm.md) · [Walking](17-locomotion.md)

A character throwing a tool has at least three targets. The hand must deliver a compatible release state. The tool must reach its mark. The character must stay balanced or take a compensating step. Solving the airborne trajectory only addresses the middle one. This chapter develops the extra mechanics without assuming that every imported skeleton can already act.

## 11.1 Choose what to simulate

| Approach | Source of motion | Suitable result | Failure to watch for |
|---|---|---|---|
| Keyed body with dynamic prop | Artist animates the skeleton. The prop becomes dynamic at release | Directed camera shot with predictable posing | The hand can impart unexplained momentum |
| Inverse kinematics (IK) over a reference | Joint angles adjusted to reach hand and foot targets | Pose correction and preserving contacts on a bake | Reachable poses may require impossible torques or slip |
| Passive ragdoll | Joint limits, collisions, initial momentum and gravity | Collapse, hanging, impact and secondary reactions | No strategy for reaching a target or balancing |
| Driven ragdoll | Motors track a reference pose with torque limits | Adjustable response to loads and impacts | Strong motors hide the impact, weak ones miss the reference |
| Planned whole-body motion | Optimize states and loads over time, then track | Repeated throws, jumps or lifts with explicit constraints | Local solutions and expensive contact search |
| Learned control | Policy trained on examples, tasks and perturbations | A family of interactive behaviours | Task, rig, environment and training coverage limit generalization |

For background see [Modern Robotics on numerical IK](https://modernrobotics.northwestern.edu/nu-gm-book-resource/6-2-numerical-inverse-kinematics-part-1-of-2/), [Tan, Liu and Turk on tracking motions](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf), [MIT on contact planning](https://underactuated.mit.edu/contact.html) and [Peng et al., DeepMimic](https://www.cs.ubc.ca/~van/papers/2018-TOG-deepMimic/index.html). The table is a design comparison. Select the least complex model that can respond to the requested events.

## 11.2 The hand path constrains the joints

First take a planar arm with two revolute joints, segment lengths $l_1,l_2$ and angles $\theta_1,\theta_2$. Measure the elbow angle relative to the upper arm. Write $c_1=\cos\theta_1$, $s_1=\sin\theta_1$ and $c_{12},s_{12}$ for the cosine and sine of their sum. Adding the two rotated segment vectors and differentiating gives

$$
\mathbf p=
\begin{bmatrix}l_1c_1+l_2c_{12}\\ l_1s_1+l_2s_{12}\end{bmatrix},\qquad
\dot{\mathbf p}=J\dot{\boldsymbol\theta},\qquad
J=\begin{bmatrix}
-l_1s_1-l_2s_{12}&-l_2s_{12}\\
l_1c_1+l_2c_{12}&l_2c_{12}
\end{bmatrix}.
$$

The Jacobian tells how fast the hand moves for a given set of joint rates. By the triangle inequality, an unrestricted arm can reach a radius from $|l_1-l_2|$ through $l_1+l_2$. Joint limits and self-collision can reduce that region. The determinant is $l_1l_2\sin\theta_2$. A straight elbow loses an instantaneous direction, even when its position is valid. This is a direct two-link example of the [Jacobian and singularity discussion in Modern Robotics](https://modernrobotics.northwestern.edu/chapters/chapter5/).

At $l_1=0.3$ m, $l_2=0.25$ m and both angles zero, the hand is at $(0.55,0)$ and $J$ has first row zero and second row $(0.55,0.25)$. A request for instantaneous outward speed 4 m/s along the first axis is impossible with a fixed shoulder. Here the two links terminate at the marker. In the [loaded reach](14-arm.md) a further 0.10 m hand offset places the wrist at 0.45 m when the grip is at 0.55 m, so the elbow is still bent. For the fully extended two-link case, change the pose, rotate the torso or move the shoulder. A target position alone would not reveal this failure.

For external hand force $\mathbf f$, power consistency gives $\mathbf f^\mathsf T J\dot{\boldsymbol\theta}=\boldsymbol\tau_{\rm ext}^\mathsf T\dot{\boldsymbol\theta}$, hence $\boldsymbol\tau_{\rm ext}=J^\mathsf T\mathbf f$. A downward 20 N load in the example exerts torques $(-11,-5)$ N m. Static holding would require equal opposing torques even before adding the arm's weight. For a spatial grip, pair linear and angular velocity with force and torque in matching order, at the same point and in the same frame. [Modern Robotics, statics of open chains](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/)

### Can this arm actually create the worked release?

Use the [rotating tool from chapter 10](10-case-study.md). For this comparison the two coordinates above are world X and Z. Positive planar angle is rotation about negative Y. Fix the shoulder, choose $\theta_1=0$, $\theta_2=\pi/2$ and place the shoulder so the end of the second link is exactly at the release grip. Assume a rigid, constant angular offset between the forearm and tool so their poses match at release. The hand position is reachable and the Jacobian is nonsingular,

$$
J=\begin{bmatrix}-0.25&-0.25\\0.30&0\end{bmatrix}.
$$

The tool demands grip velocity $(4,5.84748)$ m/s at release. Inverting these two rows gives $\dot\theta_1=5.84748/0.30\approx19.49$ rad/s and $\dot\theta_1+\dot\theta_2=-4/0.25=-16$ rad/s. Hence $\dot\theta_2\approx-35.49$ rad/s. These are computed demands on the simplified mechanism. No real joint-speed capability has been assumed.

The grip position and velocity are now matched. But the rigid forearm orientation must rotate at $-16$ rad/s in this plane, while the intended one-turn flight needs **positive** $2\pi$ rad/s. The orientation requirement is incompatible even if the two motors have unlimited speed and torque. Two independent rates have already been used to match two linear velocity components.

A third rotational joint placed exactly at the grip, with zero additional link length, could supply $2\pi-(-16)\approx22.28$ rad/s relative to the forearm at that instant without affecting the point velocity. A wrist offset from the grip would affect translation too and require another Jacobian. A different elbow posture, a moving shoulder, a slipping attachment or a deliberate release impulse changes the calculation. None of those alternatives is proved feasible until its own limits and reactions are checked. This derives directly from [Jacobian kinematics](https://modernrobotics.northwestern.edu/chapters/chapter5/) and the [velocity of a rigidly attached point](01-mechanics.md).

### A geometric path can hide unbounded speed

As the elbow straightens, the determinant above tends to zero. The velocities needed to maintain a fixed outward hand speed can grow without bound. Slow the motion genuinely and the demand may drop. If the release velocity must remain fixed for a particular throw, merely giving the approach more time need not fix the singular pose at release. This is a concrete reason to assess the final posture and release direction together.

## 11.3 From an IK pose to physically driven motion

Let $q$ denote **all configuration coordinates** here, including the base and joint angles. Generalized velocities $\nu$ can have a different dimension because a floating orientation uses four quaternion components and three angular rates. A convenient rigid multibody convention is

$$
\dot q=N(q)\nu,\qquad
M(q)\dot\nu+b(q,\nu)=S^\mathsf T\boldsymbol\tau+J_c^\mathsf T\boldsymbol\lambda+\mathbf f_{\rm other}.
$$

- $N$ converts velocities to configuration derivatives. $M$ is generalized inertia. $b$ includes gravity on the left and velocity-dependent bias under this sign convention.
- $S$ selects actuated rates. $S^\mathsf T\boldsymbol\tau$ places motor torques in those rows. A free root generally has no direct actuator. Adding a force to its pelvis is an external intervention.
- $J_c$ maps generalized velocities to contact velocities. $\boldsymbol\lambda$ denotes **forces** here, while the discrete contact solver in [chapter 3](03-simulation.md) uses impulses. $\mathbf f_{\rm other}$ collects any other generalized loads.
- For a stationary sticking contact, $J_c\nu=0$. Across a smooth interval, differentiating gives $J_c\dot\nu+\dot J_c\nu=0$. A moving platform changes the right side. At impact use a momentum jump instead of a smooth acceleration.

This is a change of notation for the equations in [MIT, multibody dynamics](https://underactuated.mit.edu/multibody.html) and [MuJoCo, generalized coordinates, forces and constraints](https://mujoco.readthedocs.io/en/3.3.6/computation/). A solver working in maximal coordinates may store separate rigid bodies and enforce joints as constraints. A reduced-coordinate model instead uses independent joint variables for a tree. Closed loops and contacts still need attention.

**Inverse dynamics check.** Given a proposed clip, estimate joint rates and accelerations using the physical time spacing. Use rotation differences in a consistent tangent frame, with explicit breaks at impacts. Ask whether torques and contact forces exist that satisfy the equation, joint and torque limits, nonnegative normal loads and feasible friction. A weighted least-squares fit can rank near misses, but log violations in original units. For a floating-base character, inspect the unactuated base rows before accepting any joint torque solution.

## 11.4 Drive a joint without teleporting it

For a scalar hinge use $\tau=k_p(\theta_d-\theta)+k_d(\dot\theta_d-\dot\theta)+\tau_{\rm ff}$. Respect joint stops, unwrapping, motor torque and power. For a joint with constant scalar inertia $I$ the local analogues of [chapter 2's gains](02-targeting.md) are $k_p=I\omega_n^2$ and $k_d=2\zeta I\omega_n$. A multibody effective inertia varies with posture and contacts. These are starting values for an isolated joint.

For a ball joint compute orientations relative to the parent. With active rotations expressed in that parent frame set $q_e=q_d\otimes q^{-1}$. Pick the sign giving nonnegative scalar part for a shortest rotation. For $q_e=(w,\mathbf u)$ and $\|\mathbf u\|>0$, its rotation vector is

$$
\mathbf e_R=2\operatorname{atan2}(\|\mathbf u\|,w)\frac{\mathbf u}{\|\mathbf u\|}.
$$

For small angles use $2\mathbf u$. At exactly 180° the axis sign is ambiguous, so choose continuity from the previous sample or a specified twist direction. A practical local servo uses $\boldsymbol\tau=K_p\mathbf e_R+K_d(\boldsymbol\omega_d-\boldsymbol\omega)$ with **relative** angular rates also expressed in the parent frame. Transform torques into the backend's frame and apply through the joint, conserving the internal action and reaction. This is a local design rule based on [rotation coordinates](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-2-3-exponential-coordinates-of-rotation-part-1-of-2/) and [PD control](https://modernrobotics.northwestern.edu/nu-gm-book-resource/11-4-motion-control-with-torque-or-force-inputs-part-1-of-3/). For a multi-turn hinge, short-arc orientation alone loses the turn count.

**Why implicit feedback matters.** As a scalar illustration, choose backward Euler and a fixed target $\theta_d$ with zero target rate. Substitute $v^+=v+h a$ and $\theta^+=\theta+h v^+$ into $I a=k_p(\theta_d-\theta^+)-k_d v^++\tau_{\rm ext}$ to obtain

$$
(I+h k_d+h^2 k_p)a=k_p(\theta_d-\theta-hv)-k_d v+\tau_{\rm ext}.
$$

This derivation is for one unconstrained hinge under a held external torque. It illustrates why evaluating feedback at the next state changes the solve. [Tan, Liu and Turk's Stable PD paper](https://faculty.cc.gatech.edu/~turk/my_papers/stable_pd.pdf) develops its own predicted-state approximation for animation. Do not substitute this scalar backward-Euler formula for their multibody algorithm or apply a second drive on top of a backend motor. Verify stability and fidelity again with limits, contacts and a smaller step.

## 11.5 Balance, flight and reactions

For a collection of bodies of fixed total mass $M_T$, define the whole-system COM $\mathbf c=\sum_i m_i\mathbf x_i/M_T$. Internal joint impulses cancel in the linear momentum balance. With external contacts at $\mathbf p_i$ and free torques $\boldsymbol\tau_i$, the momentum equations about COM are

$$
M_T\ddot{\mathbf c}=M_T\mathbf g+\sum_i\mathbf f_i,\qquad
\dot{\mathbf L}_{\mathbf c}=\sum_i \left[(\mathbf p_i-\mathbf c)\times\mathbf f_i+\boldsymbol\tau_i\right].
$$

Here all non-gravitational external loads are included in the sum. Under uniform gravity its resultant has zero torque about COM. See [Tedrake, highly articulated legged robots, centroidal dynamics](https://underactuated.mit.edu/humanoids.html).

1. **Standing.** Under gravity alone on flat nonadhesive supports and in static equilibrium, the vertical COM projection must fall inside the support region. A 20 kg torso assembly centred at X = 0 holding 2 kg at X = 0.55 m shifts the combined X to $1.1/22=0.05$ m. A small foot margin can disappear. This simplified static test does not establish dynamic balance, torque feasibility or grip strength.
2. **Jumping.** Once airborne, the whole-system COM follows the ballistic law if gravity is its only external force. Changing limb pose can move the pelvis relative to COM and change spin distribution. Changing the horizontal velocity of the whole COM requires a net external horizontal force or impulse. Existing horizontal velocity persists in free flight. Diagnose an implausible jump by plotting mass-weighted COM alongside the root bone.
3. **Throwing.** A 2 kg prop gaining 4 m/s horizontally gains 8 N s momentum. If a 40 kg character and the prop start at rest in the air with no horizontal external impulse, the remaining character COM moves at −0.2 m/s after release. A planted throw may instead use ground impulse. Record which bodies are included when checking conservation. Changing the definition of the group at release changes the reported COM.
4. **Catching.** The [catch impulse](05-forces-props.md) acts back on the receiver. A rigid socket attached to an animated hand effectively delegates that reaction to the animation system. A dynamic receiver must transmit it through its arm and balance with its feet or motion.

## 11.6 A realistic route to an active figure

**First shot.** Start with a keyed torso and arm, a dynamic prop and an explicit release event. Solve the prop endpoint. Work backward to the grip state. Add IK to align pose and adjust pre-release keys to match velocity. Show a warning if the prop needs extra impulse. Compare actual and planned release from consecutive physics ticks.

**Second shot.** Make one arm physical. Fit joint frames and limits in the bind pose, assign masses and collision filters, and drive a slow reference. Compare an empty hand with the loaded arm. Test sudden release, unexpected contact and a displaced target. Log joint errors, saturation duration, grip drift and the reaction absorbed by the fixed shoulder.

**Third shot.** Add a free base and legs. Choose a stance and contact schedule first. Plan COM and hand motion, find full-body poses, then solve or verify required torques and contact loads. For stepping, a finite-state gait controller with feedback is a reasonable research baseline. [Yin, Loken and van de Panne's SIMBICON](https://www.cs.ubc.ca/~van/papers/simbicon.htm) is a classic example. For nominal trajectories with small deviations, [time-varying LQR](https://underactuated.mit.edu/lqr.html) uses a local linearization and quadratic error cost. Revisit the contact schedule when perturbations change which foot lands first.

**A learned controller is a separate experiment.** [DeepMimic](https://arxiv.org/abs/1804.02717) combines motion imitation and task rewards, including directed throwing in the [authors' project description](https://www.cs.ubc.ca/~van/papers/2018-TOG-deepMimic/index.html). To evaluate such a system select a fixed rig, reference clips and permitted uses, specify observations and target information, define action limits, randomize test conditions separately from training, and evaluate unseen directions, prop masses and disturbances. Measure task success, foot sliding, joint limit violations, effort and fall recovery. A good demonstration on one skeleton provides no guarantee for another topology.

## 11.7 Review an entire action

| Phase | Required evidence before calling it a physical success |
|---|---|
| Reach | Joint limits, collision clearance, actual hand reach and velocity |
| Grip | Both frames coincide within tolerance, relative velocity and force are acceptable |
| Load and takeoff | Feet stay planted when expected, no unexplained root impulse, motor effort within bounds |
| Release | No duplicate impulse, continuous pose, recorded pre/post velocity, coherent arm reaction |
| Flight | COM, grip or tip reaches the requested target, contact order is correct |
| Catch and recovery | Relative velocity removed by plausible loads, no persistent penetration or unwanted sliding |
| Export | Reconstructed world-space hand, feet and tip agree at events and between frames |

See [the feasibility analysis](09-design.md) for how timing, pose and measurement errors affect these claims. Preserve an artist-approved pose layer when baking an active figure. If retargeting or IK subsequently modifies the motion, evaluate the resulting contacts again.

[Return to the guide](README.md)
