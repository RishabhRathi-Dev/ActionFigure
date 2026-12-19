# 15 · How a hand target recruits the whole body

[Master design](README.md) · [Arm geometry and dynamics](14-arm.md) · [Conditions](16-condition.md) · [Walking and crawling](17-locomotion.md) · [Real-time solve](18-realtime.md)

Place the hand 7 mm farther forward and 6 mm higher, still level. Should the wrist, elbow, shoulder, torso or legs do the work? To answer, separate three measurements.

1. **Motion contribution** asks how much each joint changes the marker's position and angle.
2. **Load transmission** asks what force and moment pass through each attachment to sustain a hand wrench. A wrench pairs force with a moment about a specified point.
3. **Actuator allocation** asks which muscles or motors can provide the net moments, at this posture and speed, while all the contacts remain valid.

An elbow can make zero instantaneous contribution to forward motion and still carry a large compressive force. A wrist can rotate farther than every other joint while contributing a displacement *opposite* the desired vertical movement. Both effects occur in the example below.

## 15.1 Build a column for each permitted motion

For a marker at $p$ and a rotational axis of unit direction $a_i$ through $o_i$, a small angle produces

$$
\delta p_i=a_i\times(p-o_i)\,\delta q_i,\qquad
\delta\theta_i=a_i\,\delta q_i.
$$

For a slider the corresponding column is translation along $a_i$ with zero angular part. Only ancestors of the marker contribute through the direct forward kinematics of an open tree. Additional branches enter through a shared base, constraints, loads and momentum. Take derivatives in the same frame. For large orientation changes use a rotation error in a local tangent space and relinearize. See [Modern Robotics on velocity kinematics](https://modernrobotics.northwestern.edu/chapters/chapter5/) and [MIT on differential IK, rank and secondary objectives](https://manipulation.mit.edu/pick.html).

Use a toy leg with a fixed ankle pivot and one hip pivot, then the arm from [chapter 14](14-arm.md). The ankle is actuated against a planted foot or test fixture. A frictionless point support alone cannot supply an external couple. A real foot must have a suitable pressure distribution and friction. The ankle-to-hip link here represents an upright leg without an explicit knee. The hip-to-shoulder link is a torso. Add a knee, pelvis or shoulder translation by adding columns. A real stance has to be retested for admissible reactions.

| Axis | Pivot $(x,z)$ in m | Vector to hand in m | Unit-angle forward derivative | Unit-angle upward derivative |
|---|---|---|---:|---:|
| Ankle | (0, 0) | (0.35, 1.10) | −1.10 | 0.35 |
| Hip | (0, 0.90) | (0.35, 0.20) | −0.20 | 0.35 |
| Shoulder | (0, 1.40) | (0.35, −0.30) | +0.30 | 0.35 |
| Elbow | (0, 1.10) | (0.35, 0) | 0 | 0.35 |
| Wrist | (0.25, 1.10) | (0.10, 0) | 0 | 0.10 |

Here a positive relative angle rotates X toward Z. The planar derivative of $(x,z)$ about $(x_i,z_i)$ is $(-(z-z_i),x-x_i)$. At the given pose the three task rows are

$$
J=\begin{bmatrix}
-1.10&-0.20&0.30&0&0\\
0.35&0.35&0.35&0.35&0.10\\
1&1&1&1&1
\end{bmatrix},\qquad
d=\begin{bmatrix}0.007\\0.006\\0\end{bmatrix},\qquad J\Delta q=d.
$$

The task is in metres, metres and radians. Five variables minus three independent equations leave two local degrees of freedom. The target alone cannot assign percentages.

## 15.2 Derive a sharing rule

Choose positive diagonal costs $K=\operatorname{diag}(1000,300,100,60,20)$ in consistent units. Penalize a unit of motion at the ankle more than at the wrist. The following is one explicitly chosen optimization. It is also the small-deflection energy problem for unloaded, independent torsional springs if these values really are stiffnesses in N m/rad and all assumptions hold. For the animation example they are preference coefficients.

$$
\min_{\Delta q}\tfrac12\Delta q^\mathsf T K\Delta q
\quad\text{subject to}\quad J\Delta q=d.
$$

Introduce a multiplier $\lambda$ by subtracting $\lambda^\mathsf T(J\Delta q-d)$ from the cost. Stationarity gives $K\Delta q=J^\mathsf T\lambda$. Substitute into the constraint. Write $J_i$ for column $i$.

$$
C=JK^{-1}J^\mathsf T=\sum_i J_iJ_i^\mathsf T/k_i,\qquad
C\lambda=d,\qquad
\Delta q_i=\frac{J_i^\mathsf T\lambda}{k_i}.
$$

This is a derivation by constrained least squares, extending the [pseudoinverse and optimization treatment in MIT's manipulation notes](https://manipulation.mit.edu/pick.html). For full row rank and positive $K$, $z^\mathsf TCz=(J^\mathsf Tz)^\mathsf TK^{-1}(J^\mathsf Tz)>0$ for every nonzero $z$. The multiplier is unique. Without that rank condition the displayed inverse shortcut is unsafe. Solve the supported directions or soften an explicitly permitted error.

For the example,

$$
C\approx\begin{bmatrix}
0.00224333&0.00043167&0.00123333\\
0.00043167&0.00429750&0.01585000\\
0.00123333&0.01585000&0.08100000
\end{bmatrix},\qquad
\lambda\approx(2.754982,\ 4.578347,\ -0.937835)^\mathsf T.
$$

The rows of $C$ have different physical scales. Here $\lambda$ is a mathematical price for satisfying each row. Treating it as a measured hand load would require a calibrated elastic model. For instance the shoulder's answer follows from $(0.30\times2.754982+0.35\times4.578347-0.937835)/100=0.0149108$ rad.

| Joint | Rotation in radians | Degrees | Forward share in mm | Vertical share in mm |
|---|---:|---:|---:|---:|
| Ankle | −0.00236589 | −0.13556 | +2.60248 | −0.82806 |
| Hip | +0.00037863 | +0.02169 | −0.07573 | +0.13252 |
| Shoulder | +0.01491081 | +0.85433 | +4.47324 | +5.21878 |
| Elbow | +0.01107645 | +0.63463 | 0 | +3.87676 |
| Wrist | −0.02400000 | −1.37510 | 0 | −2.40000 |
| Sum before rounding | 0 | 0 | 7 | 6 |

![Signed contributions to a 7 mm forward and 6 mm upward hand movement](figures/sharing.svg)

**Why the wrist answer is so large.** Let $s$ be the sum of the four upstream rotations. The level hand requires $\Delta q_w=-s$. Thus $0.35s-0.10s=0.006$, giving $s=0.024$ rad independently of the costs. Raising the wrist penalty alone cannot reduce the wrist angle under these three equalities at this pose. Allow hand tilt or change posture to regain that freedom. This is a useful explanation to show when a slider seems ineffective.

**Nonlinear check.** Rotate the starting link vectors $(0,0.90),(0,0.50),(0,-0.30),(0.25,0),(0.10,0)$ by the corresponding cumulative increments and add them. The hand arrives near $(0.3569279,1.1060210)$ m. Relative to the requested $(0.357,1.106)$ m the error is about $(-0.0721,+0.0210)$ mm. Recompute the Jacobian and solve the residual as needed. A 7 cm request cannot be trusted by multiplying the angles by ten because neglected second-order terms grow approximately with squared displacement near this pose.

### Change who participates

| Same task, same pose | Ankle ° | Hip ° | Shoulder ° | Elbow ° | Wrist ° |
|---|---:|---:|---:|---:|---:|
| Original preference | −0.13556 | 0.02169 | 0.85433 | 0.63463 | −1.37510 |
| Ankle fixed | 0 | −0.16691 | 1.22563 | 0.31637 | −1.37510 |
| Ankle and hip fixed | 0 | 0 | 1.33690 | 0.03820 | −1.37510 |
| Shoulder penalty raised from 100 to 1,000 | −0.31874 | 0.04437 | 0.19778 | 1.45168 | −1.37510 |

Each row follows by deleting locked columns or changing $K$. With both lower axes locked the shoulder is the only remaining forward contributor. Its angle must be $0.007/0.30$ rad. A shoulder limit of 1° would then provide at most 5.236 mm **to first order**. A solver should identify the shortfall and seek permitted freedoms. A locked shoulder, a weak shoulder and a disconnected shoulder have different effects. Weakness limits torque. Disconnection changes the mechanical graph. [Chapter 16](16-condition.md) develops this distinction.

## 15.3 Constraints, hierarchy and several simultaneous tasks

[Chapter 62](62-whole-body-performance.md) adds a preferred acting pose to this calculation. Compare world-space marker velocities with joint contributions and see why a backward contribution can coincide with positive joint power.

A single one-dimensional row $j$ gives the particularly intuitive result

$$
\frac{j_i\Delta q_i}{d}=\frac{j_i^2/k_i}{\sum_r j_r^2/k_r}.
$$

For forward motion alone the three nonzero terms are $0.00121,0.00013333,0.0009$. They account for approximately 53.94%, 5.94% and 40.12%. Compare the **negative** hip contribution with three rows in force. The one-dimensional fractions cannot be reused independently for each axis. A stiffness, leverage, contact or requested orientation change alters the coupled answer.

For a preferred increment $q_p$, solve in $z=\Delta q-q_p$ with right side $d-Jq_p$. In the unconstrained full-rank case write $J_K^\#=K^{-1}J^\mathsf TC^{-1}$. Then

$$
\Delta q=J_K^\#d+(\mathbf 1-J_K^\#J)q_p .
$$

The second term has zero first-order effect on the primary task because $JJ_K^\#=\mathbf 1$. It can favour a relaxed elbow, a silhouette, clearance or an anticipatory torso turn. A second step still needs a collision and balance check. Simply adding a preferred pose after a constrained solve can drag the planted feet.

**With real limits**, include joint bounds $q_{\min}-q\le\Delta q\le q_{\max}-q$, speed bounds over the chosen interval, planted rows $J_c\Delta q=d_c$ and local clearance inequalities $g(q)+\nabla g^\mathsf T\Delta q\ge g_{\min}$. If some task axes may miss, use slack $e$ with $J\Delta q+e=d$ and penalize $\sum_r w_r(e_r/\epsilon_r)^2$. Use positive tolerances $\epsilon_r$ in each row's native units. A mandatory zero-error row remains an equality. A finite large penalty is still a trade. For strictly ordered goals, first solve the highest level, preserve its attained optimum within declared tolerance, then optimize the next. See [MIT, constrained differential IK](https://manipulation.mit.edu/pick.html) and [motion planning](https://manipulation.mit.edu/trajectories.html).

Near a singularity a normalized unconstrained alternative minimizes $\|W^{1/2}(J\Delta q-d)\|^2+\rho^2\|K^{1/2}\Delta q\|^2$. Setting its derivative to zero gives $(J^\mathsf TWJ+\rho^2 K)\Delta q=J^\mathsf TWd$. Positive $\rho$ can reduce extreme increments at the price of task error. Report this error. Damping here is numerical regularization, distinct from a physical dashpot.

## 15.4 How a force passes back through the chain

For any virtual motion, hand power equals generalized power. In the planar convention let $w=(F_x,F_z,M)$, with $M$ a free moment applied to the body at the hand. Then $w^\mathsf T J\dot q=(J^\mathsf T w)^\mathsf T\dot q$. Therefore

$$
\tau_{\rm ext}=J^\mathsf T w,\qquad
\tau_i=(x-x_i)F_z-(z-z_i)F_x+M
$$

for the revolute ancestors here. A positive planar moment about negative Y rotates X toward Z and can balance a clockwise external moment. A desired force **on the environment** has the opposite reaction on the hand. Include the appropriate sign. This is the [Jacobian transpose statics result](https://modernrobotics.northwestern.edu/nu-gm-book-resource/5-2-statics-of-open-chains/).

| External load at hand | Ankle N m | Hip N m | Shoulder N m | Elbow N m | Wrist N m |
|---|---:|---:|---:|---:|---:|
| 10 N backward | +11 | +2 | −3 | 0 | 0 |
| 20 N downward | −7 | −7 | −7 | −7 | −2 |
| Pure applied positive 1 N m couple | +1 | +1 | +1 | +1 | +1 |
| All three combined | +5 | −4 | −9 | −6 | −1 |

These are contributions of the specified **external** load. To hold statically, balance all of them together with gravity, other contacts and passive torques. The backward force passes along the horizontal forearm at this pose. It loads the wrist and elbow axially, with zero lever there. A torque-only damage check would miss it. Also, adding the columns of torques together has no physical meaning as a “total force budget.” They are moments about different axes.

**A virtual hand spring.** For marker error $e=x_d-x$ and relative speed $\dot e$, propose $F_*=K_xe+D_x\dot e$. A 7 mm forward error with $K_x=1000$ N/m at zero relative speed gives 7 N forward. The requested generalized moments from this axis are $(-7.7,-1.4,+2.1,0,0)$ N m. This defines a feedback demand. It cannot supply an external ground reaction. A free body's unactuated base rows still have to be satisfied. For a physical elastic tether, apply the equal-and-opposite force at the second endpoint. See [MIT's force and impedance control notes](https://manipulation.mit.edu/force.html).

### Net moments and internal reactions

For a cut through joint $i$, group all the distal segments into a set $D$. At one instant in an inertial frame, their COM accelerations are $a_j$. Let the sum over $e$ include all known external loads on the group, including gravity at each COM, and exclude the cut. Balance of force and moment gives the resultant exerted by the proximal side on the group,

$$
F_i=\sum_{j\in D}m_j a_j-\sum_e F_e,
$$

$$
M_i=\sum_{j\in D}\left[(c_j-o_i)\times m_j a_j+I_j\alpha_j+\omega_j\times(I_j\omega_j)\right]
-\sum_e\left[(p_e-o_i)\times F_e+M_e\right].
$$

All inertias here are world-expressed about their segment COM. This formula sums instantaneous Newton–Euler equations about the current cut point. It avoids differentiating angular momentum about a moving origin. In a tree, accumulate from the leaves toward the root after forward kinematics and accelerations. If a tendon crosses the cut, identify its contribution separately before attributing the remainder to a bearing. A closed loop can have several unknown cut loads. Additional contact or compliance information may be necessary. [Modern Robotics, Newton–Euler inverse dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-3-newton-euler-inverse-dynamics/)

## 15.5 From net torque to each muscle

See [chapter 50](50-custom-muscles.md) for an S-shaped tail that fails a routing test despite ample tension.

Let a routed tensile element have length $\ell_m(q)$ and tension $F_m\ge0$. Its work in a small displacement is $-F_m\delta\ell_m$. Therefore $R_{im}=-\partial\ell_m/\partial q_i$ and $\tau=RF$. A muscle crossing two joints has two entries in one column and **one** tension. A static allocation may minimize $\sum_m(F_m/F_{m,\max})^2$ subject to $RF=\tau_{\rm req}-\tau_{\rm passive}$ and $0\le F_m\le F_{m,\max}$ when tension is the active unknown. Remove zero-capacity columns. If passive force already lives in $F$, subtracting it again is wrong. [Muscle models and damage](16-condition.md) explain how speed, length, activation and history alter the bounds.

For a single joint with two same-direction moment arms 0.04 m and 0.02 m, capacities 200 N and 100 N and a 6 N m demand, set fractions $x=F_1/200$, $y=F_2/100$. Then $8x+2y=6$. The shortest vector satisfying that line is $(x,y)=6(8,2)/68$. This gives 141.18 N and 17.65 N. Their moments add to 6 N m. Halve the first capacity. The greatest possible moment becomes $4+2=6$ N m. Both must operate at capacity and no reserve remains. At 40% of the original first capacity the upper bound is $3.2+2=5.2$ N m. No preference can recover the missing 0.8 N m. This two-muscle illustration is a different actuator set from the single-extensor press in [chapter 20](20-graphs.md).

## 15.6 Why a paw, torso or tail can participate

A paw on the opposite branch has zero direct column for a hand marker when the base is held fixed. Allow the base to float and enforce planted contacts. Sticking velocities require $J_b v_b+J_\ell\dot q_\ell=0$ for each stationary supporting limb, where $v_b$ is the base twist. The hand depends on the same $v_b$. Leg motion can make a compatible torso velocity possible. Contact forces also enter the unactuated momentum equations. A leg can help by shifting load with very little visible motion.

For a linearized contact equality $A\Delta q=b$, find one solution $\Delta q_0$ and a basis $Z$ with $AZ=0$. All admissible increments have form $\Delta q_0+Zy$. The task now sees $JZy=d-J\Delta q_0$. Solving with these columns explains exactly how contact changes participation. In the presence of unilateral loads check that the presumed contacts actually remain seated. See [constrained dynamics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/8-7-constrained-dynamics/) and [centroidal planning with full kinematics](https://groups.csail.mit.edu/robotics-center/public_papers/Dai14.pdf).

**Quadruped example.** Place hind and fore contact pairs at $x=-0.40,+0.40$ m. Let the 40 kg total COM start at $x=0.10$ m. Static normal loads satisfy $N_F+N_H=392.4$ N and $0.4(N_F-N_H)=39.24$ N m. This gives 245.25 N front and 147.15 N hind. Shift COM 0.05 m forward by neck extension and trunk motion at fixed total mass. Front load rises by $392.4(0.05)/0.8=24.525$ N, matched by the hind decrease. The front legs are participating before a paw moves. A horizontal pull at head height adds a further moment. Individual left/right loads require lateral balance and a choice among remaining redundancies. [Chapter 17](17-locomotion.md) calculates the three-support phases explicitly.

**What changes for other rigs.** Replace the marker and its columns, identify connections and active axes, then recalculate support and physical limits. A tentacle with extension needs extra coordinates. A snake needs external friction or fluid interaction to translate. A wing needs an air load. A hanging chain has a tensile support instead of feet. A broken joint removes some previous constraints and may add new contacts. The same virtual-work identity survives all these cases. The set of achievable tasks changes.

[Real-time decisions](18-realtime.md) · [Animator controls](19-controls.md) · [Master design](README.md)
