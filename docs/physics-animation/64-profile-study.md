# 64 · Worked movement profile · From lifting a package to turning a crank

[Master design](README.md) · [Movement profiles](63-movement-profiles.md) · [Original arm curves](61-creative-planner.md) · [Original whole-body performance](62-whole-body-performance.md)

**Can the hesitation survive when we remove the package, change a straight path to a circle and replace a person with a two-link machine?** This case separates three questions. Can we recover the original beat from the skeleton? Can we preserve it on the new task? Can the target rig execute the result under declared constraints?

![Four aligned studies, from a hesitant lift through an ordinary and a hesitant turn to a mechanical linkage turning the same crank.](figures/profile-transfer.gif)

[Slow study](figures/profile-slow.gif) · [Extraction graph](figures/profile-fit.svg) · [Target timing comparison](figures/profile-clock.svg)

| Panel | What changes | What to watch |
|---|---|---|
| 1 · Source | Reconstruct a one-second lift from rounded local tracks | The grip stops briefly. The head and pelvis keep moving |
| 2 · Existing target | A person makes an even, continuous 60° turn in 1.50 s with a stationary torso | The pin moves through the highlighted interval |
| 3 · Styled human | Retain the new circular route. Apply the recovered clock and selected body channels | The pin stops at 7.2° while the head and arm change pose |
| 4 · Custom mechanism | A two-link linkage drives the pin. Adapt its mount and the shape of the restart | The same stop survives without any face, pelvis or human joint angles |

The display aligns **elapsed action phase**. It slows the one-second source to match the 1.50-second turns in the normal comparison. The orange band marks 30–40% of action duration. The charts show progression, with the first plotted from the rounded fitted profile. Only the first fifth of an action duration after arrival is shown before the loop cuts back. Extra viewing pauses are outside the motion. Use the numerical times for retiming decisions.

## 64.1 Define the input honestly

There was no imported animation file in this study. Start with the established hesitant character in [§62.6](62-whole-body-performance.md), convert the pose into root translation and local angles at 60 Hz and round those tracks. Supply only those samples, the rig, the grip landmark and the active range to the timing fit. Do not feed it the old pause times, the 12% progress, the package centre track or the original curve parameters.

This is a controlled reconstruction test. We know the family of curves used to generate the source, which makes this a favourable case. It tests the measurements and transfer arithmetic. It does not demonstrate a production motion-capture parser, universal style inference, full-body strength or audience recognition.

| Known input | Value |
|---|---|
| Sampling | Frames 0–90 inclusive at 60 fps, 91 poses |
| Selected interval | 0–60 is the action. 60–90 is the final hold. Frame 60 is the common boundary |
| Active sample count | 61 poses spanning 60 time intervals |
| Geometry | Pelvis-to-shoulder length 0.50 m. Upper arm, forearm and wrist-to-grip offset 0.30, 0.25 and 0.10 m |
| Precision | Root translation rounded to 0.0001 m. Relative angles rounded to 0.01° |
| Measured inputs | Two root coordinates and six angle channels. The first four angles reconstruct the working chain. The last two are optional head and free-arm cues |
| Unknown to the fit | First attempt size, stop boundaries, whether an even or two-stroke clock better describes this take |

The original leg motion is unnecessary for this specific task measurement. The source table in §64.10 contains the relevant skeletal subset. If checking support or transferring a gait, retain both legs, planted markers and root motion. The controlled test cannot establish that a different actor could physically execute the crank turn.

## 64.2 Recover a world-space grip from the source skeleton

Use the X–Z side view from [chapter 14](14-arm.md). A positive angle rotates forward towards up. Define $e(a)=(\cos a,\sin a)$ in radians. Convert the degree entries in §64.10 before using trigonometry.

The initial trunk is vertical. $t$ is its signed angular change relative to that reference, so forward lean gives negative $t$. The shoulder channel $a$ is measured relative to a forward axis moving with the trunk. $b,c$ are elbow and wrist rotations. For pelvis $P$, shoulder $S$, elbow $E$, wrist $W$ and grip $H$,

$$
\begin{aligned}
S &= P+0.50\,e(\pi/2+t),\\
E &= S+0.30\,e(t+a),\\
W &= E+0.25\,e(t+a+b),\\
H &= W+0.10\,e(t+a+b+c).
\end{aligned}
$$

At frame 21 the rounded channels give $P=(-0.0269,0.8821)$ m, $t=-3.94^\circ$, $a=-81.76^\circ$, $b=98.23^\circ$ and $c=-12.54^\circ$. The absolute hand angle sums to −0.01°, showing a small quantization discrepancy. The reconstructed points are

| Marker | Forward, m | Up, m |
|---|---:|---:|
| Shoulder | 0.007456 | 1.380918 |
| Elbow | 0.029950 | 1.081763 |
| Wrist | 0.273995 | 1.136000 |
| Grip | 0.373995 | 1.135983 |

The head channel $n$ is its change relative to the trunk, with positive world rotation raising the face. The downward world pitch is $-(t+n)$. For the free upper-arm channel $g$, its forward angle from downward vertical is $t+g$. At frame 21 these are 6.84° down and −4.42° from vertical respectively. This separation prevents a second copy of the chest lean from being applied to the head.

## 64.3 Fit the gesture from the tracks

![Hand progress reconstructed from rounded joint samples, plotted beside the recovered timing curve and a magnification of the pause.](figures/profile-fit.svg)

### Step 1 · Measure progress

Define $A=H_0$, $B=H_{60}$ from the reconstructed samples. Their values in metres are approximately $(0.350000,1.100000)$ and $(0.550014,1.400019)$. These are the measured endpoints. The small difference from the original B comes from rounding.

With $D=B-A$ and $L=\|D\|$, project each measured grip onto the line,

$$
s_f=\frac{(H_f-A)\cdot D}{L^2},\qquad
r_f=H_f-A-s_fD.
$$

The maximum perpendicular distance $\|r_f\|$ in the active interval is approximately 0.108 mm. The straight route is a good model for this particular input. At 21 the projected completion is about 11.9945%.

| Frame | Reconstructed progress |
|---:|---:|
| 18 | 11.9992% |
| 19 | 12.0250% |
| 20 | 11.9873% |
| 21 | 11.9945% |
| 22 | 12.0082% |
| 23 | 12.0113% |
| 24 | 12.0228% |

A test requiring exactly equal positions would miss the hold. These samples are consistent with a very small motion or with a hold plus rounding. The model comparison below asks which account explains the larger movement.

### Step 2 · Compare simple timing hypotheses

Let $Q(v)=10v^3-15v^4+6v^5$ with its argument clamped to $[0,1]$. Define $E_{a,b}(f)=Q((f-a)/(b-a))$. The polynomial starts and ends at rest with zero acceleration. It is a proposed candidate shape motivated by [the earlier timing derivation](61-creative-planner.md) and [Lynch and Park on time scaling](https://modernrobotics.northwestern.edu/nu-gm-book-resource/9-1-and-9-2-point-to-point-trajectories-part-2-of-2/).

Compare three families.

1. A single rise $E_{0,60}$.
2. Two rises meeting at one instant, with no dwell.
3. Two rises separated by a hold of unknown duration.

For integer boundary frames $1\le a\le b\le59$, the second and third families have the common form

$$
\widehat s_f=p E_{0,a}(f)+(1-p) E_{b,60}(f).
$$

Here $a$ is the end of the small effort, $b$ the beginning of the large one and $p$ the completed fraction at the check. For $a=b$ the velocity reaches zero at a single instant. For $a<b$ the progress stays constant throughout the interval.

### Step 3 · Solve the amount analytically for each candidate

Set $x_f=E_{0,a}(f)-E_{b,60}(f)$ and $y_f=s_f-E_{b,60}(f)$. The squared error in progress is

$$
J(p)=\sum_{f=0}^{60}(y_f-px_f)^2.
$$

Setting its derivative to zero yields

$$
p^*=\frac{\sum_f x_fy_f}{\sum_f x_f^2}.
$$

For this monotone two-stroke test constrain $p$ to $[0,1]$ by clamping the scalar solution. For a deliberate draw-back use a family that allows negative values. An effectively zero denominator would leave the coefficient unidentified. The selected intervals here give a nonzero denominator.

Compare all $59\cdot60/2=1{,}770$ ordered pairs, including the 59 no-dwell cases. Report the root-mean-square error as distance along the line,

$$
e_{\mathrm{RMS}}=L\sqrt{\frac{1}{61}\sum_{f=0}^{60}(s_f-\widehat s_f)^2}.
$$

Perpendicular deviations are tracked separately. The two components are orthogonal. A complete 3D position RMS would include both.

| Hypothesis | End first effort | Restart | First effort | Along-path RMS |
|---|---:|---:|---:|---:|
| Single even rise | — | — | — | 71.556 mm |
| Best no-dwell pair | 24 | 24 | 12.7666% | 4.100 mm |
| Earlier neighbouring proposal | 17 | 24 | 11.8631% | 0.767 mm |
| Later neighbouring proposal | 19 | 24 | 12.1322% | 0.732 mm |
| **Best pair in this search** | **18** | **24** | **11.9994%** | **0.0413 mm** |

The best fraction is approximately 0.11999414. Rounding it to the convenient handle **12%** changes the RMS from about 0.04129 to 0.04131 mm. The maximum absolute along-path discrepancy of the fitted pair is about 0.108 mm.

The favourable fit is conditional on the interpolation family and timing range. Real data may call for a gradual check, a small reversal, different tangents or more than one attempt. Offer competing interpretations and keep the simpler option when a change is below extraction uncertainty. An arbitrary number of extra knots can always fit noise more closely.

### Step 4 · Try to disprove the detection

**Control take.** Keep the expressive body channels from [the common-hand study](62-whole-body-performance.md), reconstruct its working arm using the single even lift, and round the local tracks in the same way. The single rise gives an along-path RMS of approximately 0.0412 mm. The best two-stroke candidate, including zero-dwell pairs, has about 2.327 mm RMS. The method favours a continuous hand movement even though the torso still expresses hesitation.

**Precision test.** Re-sample the original unrounded poses at the same frame times with three different precisions. Repeat the identical search.

| Root spacing and angular spacing | Detected stop | Detected amount | Along-path RMS |
|---|---|---:|---:|
| 0.1 mm and 0.01° | 18–24 | 11.999% | 0.041 mm |
| 1 mm and 0.1° | 18–24 | 12.029% | 0.433 mm |
| 10 mm and 1° | 16–24 | 11.314% | 3.679 mm |

At the coarsest precision the best candidate begins two frames early. Consequently the editor should show source quality and allow correction. These numbers describe this synthetic case, not expected accuracy on imported capture data. The additional precision tests use the full expressions in chapter 62, not repeated rounding of the table below.

## 64.4 Decide which properties to save

Normalize the one-second action to $u=f/60$ and keep the arrival hold separate. The proposed task clock is

$$
s(u)=0.12 Q(u/0.30)+0.88 Q((u-0.40)/0.60).
$$

The animator has chosen the stop as the defining cue. Keep its start, duration and task fraction explicit rather than hiding them in a dense sample curve.

| Property | Source value | Transfer policy for this test |
|---|---|---|
| First attempt | 12% over the first 30% of time | Required |
| Check | From 30% to 40% of time | Required, scale duration with the destination |
| Restart | Remaining 88% over the last 60% | Preserve the total excursion and finish time. Shape may adapt |
| Peak phases | 0.15 and 0.70 | Prefer these accents. A speed plateau is permitted on the machine |
| Hip response | 3 cm retreat and 2 cm lowering around frame 28 | Carry on the same human only, with original phase. It is an observed cue, not a baseline-subtracted estimate |
| Head | Dips, lifts through the check, then returns | Carry the human channel. No machine analogue |
| Grip height and load | Source straight lift and 1 kg payload | Discard when binding the crank |
| Hold after arrival | 0.50 s | Keep separate. The destination decides its own hold |

On the human comparison the pelvis, trunk, head and free-arm channels are sampled at $f=60u$ with linear interpolation of the rounded tracks. The unstyled human turn uses a stationary initial body. To isolate the difference between timing and body movement, the operator can keep the body fixed while applying only the recovered progress curve. At $u=0.35$ that version and the full transfer have exactly the same grip centre, but their elbow centres differ by about 26.8 mm.

## 64.5 Turn a crank with a human hand

### Keep the target's route and replace its clock

Use a vertical side view with a pivot $O=(0.29,1.02)$ m, 30 cm crank radius and clockwise angle $\theta$ measured from upright. The target's active duration is $T=1.50$ s, with a 50 fps timeline. The target swing is 60°, or $\pi/3$ radians.

$$
u=t/T,\qquad \theta(u)=\frac{\pi}{3}s(u),\qquad
H_t=O+0.30(\sin\theta,\cos\theta).
$$

The even target replaces $s(u)$ with $Q(u)$. A freely swivelling crank handle permits the human wrist-to-grip segment to remain horizontal. An orientation-locked lever would add another joint constraint. Only pin and endpoint geometry are evaluated here. The illustrations project the lever and arm into one plane without a surface-clearance test.

| Event | Target time | Frame at 50 fps | Styled turn | Even turn |
|---|---:|---:|---:|---:|
| Start | 0.000 s | 0 | 0° | 0° |
| First peak | 0.225 s | 11.25 | 3.60° | 1.60° |
| Check begins | 0.450 s | 22.5 | 7.20° | 9.78° |
| During the check | 0.525 s | 26.25 | 7.20° | 14.11° |
| Restart | 0.600 s | 30 | 7.20° | 19.05° |
| Half the available time | 0.750 s | 37.5 | 9.07° | 30.00° |
| Main accent | 1.050 s | 52.5 | 33.60° | 50.22° |
| Finish | 1.500 s | 75 | 60.00° | 60.00° |

The source first attempt covers about $0.12\sqrt{0.13}=0.04327$ m. The corresponding handle travels $0.30(7.2\pi/180)=0.03770$ m along the arc. The transferable quantity was **12% of the action**. Copying the exact source distance would make the handle turn about 8.26° instead of 7.2°. Copying the old 100 ms duration would make the check five target intervals instead of 7.5. Expose both decisions.

### Reconstruct the working arm

Set the wrist to $W_t=H_t-(0.10,0)$ m. Let $S$ come from the retained body controls and compute the elbow with the installed 0.30 and 0.25 m lengths. For endpoint vector $(x,z)=W_t-S$, lengths $l_1,l_2$ and positive elbow bend,

$$
\begin{aligned}
q_2&=\arccos\left(\frac{x^2+z^2-l_1^2-l_2^2}{2l_1l_2}\right),\\
q_1&=\operatorname{atan2}(z,x)-
\operatorname{atan2}(l_2\sin q_2,l_1+l_2\cos q_2).
\end{aligned}
$$

Here $q_1$ is the upper arm's world angle. Subtract the trunk's signed angle for the local shoulder. The wrist relative angle is $-q_1-q_2$. This is the same geometry as [chapter 14](14-arm.md) and the geometric approach in [Modern Robotics on inverse kinematics](https://modernrobotics.northwestern.edu/nu-gm-book-resource/inverse-kinematics-of-open-chains/).

At $u=0.35$ the pin is at (0.32760, 1.31763) m. The human arm has to satisfy a different pose from the source at the same moment of doubt.

| Local angle | Source lift at 21 | Styled crank at 26.25 |
|---|---:|---:|
| Shoulder | −81.76° | −66.52° |
| Elbow | +98.23° | +131.83° |
| Wrist | −12.54° | −61.37° |

If the whole original pose were copied unchanged in this common coordinate system, the grip would miss the target pin by approximately **187.5 mm** at this instant. The source and target can share the pause and use different joint rotations.

Through the check the new shoulder angle changes from about −67.70° to −65.86°, and the elbow from 131.91° to 131.51°. The pin stays at 7.2°. Freezing all the bones during the hold would erase the head and trunk reaction.

The sampled shoulder-to-wrist distance in the styled version ranges from about 0.206 to 0.489 m over the displayed window. This lies inside the two-link annulus of 0.05 to 0.55 m. Anatomical joint range, body contact, hand clearance, foot forces and sustained grip torque have not been verified for this new task.

## 64.6 Replace the human with a two-link machine

The target's role is to position the end of a linkage on a freely rotating pin. There is no wrist offset and no required hand orientation. The two joints control two planar coordinates. The human head, gaze, pelvis response and free arm have nowhere to go. Mark them as omitted rather than forcing unrelated machine parts to move.

### Find the geometric failure before adjusting style

Set the machine pivot at $O=(0.40,0)$ m. The crank radius is 0.30 m as before. The linkage has lengths 0.35 and 0.25 m and is initially mounted at the origin. With crank angle $\theta$,

$$
X=0.40+0.30\sin\theta,\qquad Z=0.30\cos\theta,
\qquad R^2=X^2+Z^2=0.25+0.24\sin\theta.
$$

The reachable radius lies between 0.10 and 0.60 m. Setting $R=0.60$ gives

$$
\theta_{\mathrm{edge}}=\arcsin\left(\frac{0.36-0.25}{0.24}\right)
\approx27.2796^\circ.
$$

The linkage reaches full extension there. On the direct two-stroke timing this occurs near target frame 49.595, obtained by solving $60^\circ s(u)=\theta_{\mathrm{edge}}$ and multiplying $u$ by 75. The remaining arc is unreachable. At 60° the pin is 0.67664 m from the base. Slowing the motion cannot make the link longer. A controller must not conceal this by clamping the inverse cosine and reporting contact success.

### Offer an explicit setup change

Suppose the animator or rig designer permits a forward relocation of the base by $b$ before the shot. The far end requires

$$
b\ge0.40+0.30\sin60^\circ-\sqrt{0.60^2-(0.30\cos60^\circ)^2}
\approx0.07886\ \mathrm m.
$$

This minimum would end exactly straight. For the demonstrated binding choose a 0.09 m relocation. The new radius is

$$
R^2=0.1861+0.186\sin\theta.
$$

It increases over the full sweep, from 0.43139 to 0.58922 m. This leaves 10.78 mm of geometric radial range before full extension. It is a reach margin, not proof of collision clearance or a motor safety margin.

If the mount is required to remain unchanged, reject this relocation. The alternatives are to move the permitted workpiece, change the linkage, reduce the target sweep with approval or report that the requested motion cannot maintain the pin contact.

### Solve the machine's own angles

Use §64.5's two-link formula with $x=0.31+0.30\sin\theta$, $z=0.30\cos\theta$ and the new link lengths. Choose the positive elbow branch and keep it consistent.

| Crank position | First machine joint | Relative elbow |
|---|---:|---:|
| Start at 0° | 8.64° | 89.64° |
| Check at 7.2° | 7.82° | 81.98° |
| Second stroke midpoint at 33.6° | 5.74° | 53.53° |
| Finish at 60° | 5.58° | 22.07° |

The machine expresses the hesitation entirely through when and how far its tool moves. If it also had to keep a rigid gripper level, that would add a third planar task coordinate. A two-axis arm generally cannot set all three independently. A passive swivel, an added joint or a released orientation requirement would need to be part of the target design.

## 64.7 Preserve the acting through a speed conflict

![Two crank angle curves with nearly identical shape. The speed view reveals the 110 degree per second peak and the revised 97.78 degree per second plateau.](figures/profile-clock.svg)

[Open the graph sheet](figures/profile-clock.svg). The hypothetical limit is **100°/s on the crank**, not on the two linkage motors. We chose the limit to make an editing decision visible. The human comparison has no such declared crank limit.

### What the direct clock requires

A quintic rise $Q(v)$ has $Q'(v)=30v^2(1-v)^2$. Its peak is 1.875 at $v=0.5$. For excursion $\Delta\theta$ over duration $D$, the maximum speed is $1.875\Delta\theta/D$. Both strokes travel forwards.

| Stroke | Excursion | Duration | Peak |
|---|---:|---:|---:|
| First attempt | 7.2° | 0.45 s | 30°/s |
| Check | 0° | 0.15 s | 0°/s |
| Restart | 52.8° | 0.90 s | **110°/s** |

The limit is exceeded by 10°/s. There are at least three distinct editorial choices.

1. **Keep the entire normalized performance and give it more time.** Since speed scales inversely with duration on the same curve, $1.50(110/100)=1.65$ s. The hold also grows, to 0.165 s.
2. **Protect the first attempt and check in seconds.** Keep the restart at 0.60 s and allocate the final stroke at least $1.875(52.8)/100=0.99$ s. The earliest finish within this shape family is 1.59 s.
3. **Keep the stop, amount, restart and deadline.** Reshape only the velocity of the last effort. The required mean speed is $52.8/0.90=58.67^\circ$/s. There is room below the peak limit to redistribute the motion. Acceleration or actuator constraints may still prevent it.

The first two bounds assume the chosen quintic shape. They are not universal minimum durations. The machine panel demonstrates the third choice.

### Derive the new curve

Allocate 40% of the second stroke to speeding up, 20% to steady speed and 40% to slowing down. The ramp duration is $d=0.36$ s and the constant-speed duration $c=0.18$ s. The stroke still lasts $D=2d+c=0.90$ s. Let $w=t-0.60$ s be time since the restart.

Use the cubic ramp $B(v)=3v^2-2v^3$ on $0\le v\le1$. It has endpoint values zero and one and zero slope at both ends. Define the crank speed on the second stroke as

$$
\dot\theta(w)=V
\begin{cases}
B(w/d) & 0\le w\le d,\\
1 & d\le w\le d+c,\\
B((D-w)/d) & d+c\le w\le D.
\end{cases}
$$

The integral of $B$ from zero to one is $1/2$. Thus each ramp contributes $Vd/2$ degrees and the middle contributes $Vc$. Requiring the total to be 52.8° yields

$$
V=\frac{52.8^\circ}{d+c}
=\frac{52.8^\circ}{0.54\ \mathrm s}
=97.7778^\circ/\mathrm s.
$$

To recover position, the ramp integral from zero to $v$ is $J(v)=v^3-v^4/2$. For the first ramp add $VdJ(w/d)$ to 7.2°. For the plateau add $V(w-d/2)$ to 7.2°. For the last ramp subtract $VdJ((D-w)/d)$ from 60°. The pieces meet in position, velocity and acceleration. Jerk can change abruptly at their joins.

The first effort, stop, restart time and finish are unchanged. Both versions reach 33.6° at 1.05 s by symmetry. The original instant of maximum speed becomes a plateau from 0.96 to 1.14 s. If a unique speed accent is protected, the revised version needs a different solution or explicit approval.

### Check the trade-off the speed plot can hide

Twice differentiating the quintic scale gives $Q''(v)=60v(1-v)(1-2v)$. Its maximum magnitude is $10/\sqrt{3}$ at $v=(3\pm\sqrt{3})/6$. For the revised ramp the largest slope of $B$ is 1.5. The peak second-stroke accelerations are therefore

$$
\alpha_{\mathrm{direct}}=\frac{10}{\sqrt3}\frac{52.8}{0.90^2}
\approx376.35^\circ/\mathrm s^2,\qquad
\alpha_{\mathrm{adapted}}=\frac{1.5V}{0.36}
\approx407.41^\circ/\mathrm s^2.
$$

Peak acceleration **increases by about 8.25%** while peak speed falls. If a further crank acceleration limit of 390°/s² were imposed, the adapted timing would fail it. The 0.99 s quintic restart from choice 2 would have about 311.03°/s² peak acceleration and remain an alternative if the cue can move.

The handle's tangential speed falls from about 0.576 to 0.512 m/s. Its tangential acceleration is $r\ddot\theta$ with angles converted to radians. Its inward acceleration is $r\dot\theta^2$. Peak values at different times should not be combined as though simultaneous.

Even with the crank rate below 100°/s, the elbow can rotate faster. Differentiating the cosine law for this shifted linkage yields

$$
\dot q_2=-\frac{0.186\cos\theta}{0.175\sin q_2}\dot\theta.
$$

The ratio grows sensitive near full extension. Evaluating the trajectories gives peak elbow rates of about 121.38°/s before and 111.37°/s after the revision. If the motor itself has a 100°/s limit, the adapted result fails. No such motor limit was assumed in the figure. A complete drive assessment would need motor curves, linkage inertia, handle resistance, friction, allowable contact load and additional geometry.

These checks use direct geometry and the prescribed motion, with sampled checks at increments of 0.0001 in normalized action time over the displayed interval. A separate angular-rate check uses symmetric differences with a normalized half-step of 0.00001. The analytic crank bounds are independent of the sampling grid. The rate and reach samples do not constitute a full dynamics simulation.

## 64.8 Check the baked result between keys

This is an arithmetic playback experiment. It does not use an FBX or glTF exporter. Sample the adjusted machine's two relative joint angles and the crank angle at equal time intervals through arrival. Optionally round all three angles to the stated precision. Reconstruct each scalar angle linearly between keys. This is a planar, continuous-branch interpolation experiment. Other channel conventions, quaternion interpolation, resampling and compression require their own tests.

Let $P_b(t)$ be the machine pin calculated from the interpolated crank angle, $H_b(t)$ the tool endpoint from the interpolated machine angles and $P^*(t)$ the continuous directed pin. Two independent tests are

$$
e_{\mathrm{contact}}(t)=\|H_b(t)-P_b(t)\|,\qquad
e_{\mathrm{performance}}(t)=\|H_b(t)-P^*(t)\|.
$$

The first measures whether the mechanism stays assembled visually. The second measures how closely the tool follows the intended motion. Two tracks can drift together and preserve an apparently perfect grasp.

| Sampling, scalar angle precision | Maximum sampled tool-to-pin gap | Maximum sampled tool error against continuous target |
|---|---:|---:|
| 50 Hz, unrounded | 0.00657 mm | 0.10598 mm |
| 100 Hz, unrounded | 0.00164 mm | 0.02656 mm |
| 50 Hz, 0.01° | 0.06758 mm | 0.13993 mm |
| 100 Hz, 0.01° | 0.06758 mm | 0.06536 mm |
| 50 Hz, 0.1° | 0.73630 mm | 0.67760 mm |

Each sample interval was inspected at 40 equal subdivisions including its endpoints. The results are approximate maxima for this case. They are not error guarantees for a file format or host. Increasing sample rate cannot restore accuracy already discarded at a shared key.

One source of subtle error is that frame 22.5 begins the target hold. With unrounded 50 Hz linear keys only at integer frames, the interpolated crank at 0.45 s differs by about 0.000382° from 7.2°. Include a separate key at that boundary where supported. Doing so removes that particular hold error to numerical precision in this test. It does not remove the largest interpolation errors elsewhere. Preserving exact plateaus and tangents can matter more than adding uniform keys.

For delivery in [Blender](28-blender-host.md), [Godot or Unreal](29-game-hosts.md), inspect the evaluated action with the same prop binding, root policy, bone bases and playback rate. Compare the pre-bake result against a re-import at both key times and between them. The native project should retain the event profile. [The standard baked animation](32-baked-animation.md) retains the movement but does not inherently preserve the direction to hesitate.

## 64.9 The review card an animator should see

| Cue | Source or request | Machine result |
|---|---|---|
| Small first attempt | 12% | 7.2° of a 60° turn |
| Complete stop | 30–40% of the action | 0.45–0.60 s |
| Strong second decision | One peak centred at 70% of the source duration | A broader maximum centred at 70%. Artist review required if a sharp peak matters |
| Body changes during the stop | Head, hips and elbow | Unmapped on this linkage. Handled by timing alone |
| Target path and end | Stay on the pin and finish at 60° | Geometry satisfied on the illustrated branch after a 9 cm setup change |
| Peak crank speed | At most 100°/s | 97.78°/s |
| Acceleration and motor capacity | No approved limits in the example | Acceleration rises. Peak elbow rate is 111.37°/s. Physical approval remains open |
| Does the machine look hesitant? | A direction to test | Requires viewing and approval |

An animator should be able to keep the stop, reject the broader restart and select the longer timing instead. A profile becomes useful when it can explain and preserve such decisions after the original skeleton is gone.

## 64.10 Source samples for independent review

This is the rounded input for panel 1 and the timing fit. Positions are in metres and all angle columns are in degrees. The first column is the frame at 60 fps. $t$ is signed trunk rotation, $a,b,c$ are local working shoulder, elbow and wrist angles, $n$ is the relative head angle and $g$ the free upper-arm offset defined in §64.2. The target figures use the original free elbow convention in [§62.6](62-whole-body-performance.md). No measured forces are present.

| Frame | Pelvis X | Pelvis Z | Trunk t | Shoulder a | Elbow b | Wrist c | Head n | Free arm g |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 0.0000 | 0.9000 | 0.00 | -90.00 | 90.00 | 0.00 | 0.00 | -12.00 |
| 1 | 0.0000 | 0.9000 | 0.00 | -89.99 | 90.01 | -0.01 | -0.02 | -11.99 |
| 2 | -0.0001 | 0.8999 | -0.02 | -89.94 | 90.07 | -0.11 | -0.12 | -11.95 |
| 3 | -0.0003 | 0.8998 | -0.06 | -89.82 | 90.22 | -0.34 | -0.37 | -11.83 |
| 4 | -0.0007 | 0.8995 | -0.14 | -89.61 | 90.49 | -0.74 | -0.79 | -11.63 |
| 5 | -0.0013 | 0.8991 | -0.26 | -89.30 | 90.86 | -1.31 | -1.36 | -11.32 |
| 6 | -0.0021 | 0.8986 | -0.41 | -88.89 | 91.35 | -2.05 | -2.06 | -10.91 |
| 7 | -0.0031 | 0.8979 | -0.61 | -88.38 | 91.93 | -2.93 | -2.85 | -10.39 |
| 8 | -0.0043 | 0.8971 | -0.84 | -87.80 | 92.57 | -3.93 | -3.66 | -9.77 |
| 9 | -0.0058 | 0.8961 | -1.10 | -87.16 | 93.26 | -5.00 | -4.44 | -9.07 |
| 10 | -0.0074 | 0.8951 | -1.39 | -86.48 | 93.97 | -6.10 | -5.14 | -8.28 |
| 11 | -0.0092 | 0.8939 | -1.69 | -85.79 | 94.66 | -7.19 | -5.69 | -7.45 |
| 12 | -0.0110 | 0.8926 | -2.00 | -85.11 | 95.33 | -8.22 | -6.07 | -6.57 |
| 13 | -0.0130 | 0.8913 | -2.31 | -84.48 | 95.94 | -9.15 | -6.25 | -5.69 |
| 14 | -0.0150 | 0.8900 | -2.61 | -83.92 | 96.49 | -9.96 | -6.24 | -4.81 |
| 15 | -0.0170 | 0.8887 | -2.90 | -83.44 | 96.96 | -10.62 | -6.08 | -3.97 |
| 16 | -0.0190 | 0.8874 | -3.16 | -83.05 | 97.36 | -11.15 | -5.84 | -3.17 |
| 17 | -0.0208 | 0.8861 | -3.39 | -82.73 | 97.67 | -11.54 | -5.58 | -2.44 |
| 18 | -0.0226 | 0.8849 | -3.59 | -82.46 | 97.90 | -11.85 | -5.22 | -1.80 |
| 19 | -0.0242 | 0.8839 | -3.74 | -82.21 | 98.07 | -12.11 | -4.67 | -1.26 |
| 20 | -0.0257 | 0.8829 | -3.86 | -81.98 | 98.18 | -12.34 | -3.90 | -0.82 |
| 21 | -0.0269 | 0.8821 | -3.94 | -81.76 | 98.23 | -12.54 | -2.90 | -0.48 |
| 22 | -0.0279 | 0.8814 | -3.98 | -81.56 | 98.23 | -12.69 | -1.72 | -0.25 |
| 23 | -0.0287 | 0.8809 | -4.00 | -81.40 | 98.20 | -12.80 | -0.39 | -0.11 |
| 24 | -0.0293 | 0.8805 | -4.00 | -81.27 | 98.16 | -12.88 | 1.00 | -0.03 |
| 25 | -0.0297 | 0.8802 | -3.99 | -81.18 | 98.11 | -12.94 | 2.39 | -0.01 |
| 26 | -0.0299 | 0.8801 | -3.95 | -81.04 | 98.03 | -13.04 | 3.65 | -0.05 |
| 27 | -0.0300 | 0.8800 | -3.85 | -80.81 | 97.88 | -13.22 | 4.69 | -0.15 |
| 28 | -0.0300 | 0.8800 | -3.69 | -80.42 | 97.64 | -13.53 | 5.45 | -0.33 |
| 29 | -0.0300 | 0.8800 | -3.46 | -79.83 | 97.30 | -14.01 | 5.87 | -0.59 |
| 30 | -0.0300 | 0.8800 | -3.17 | -79.03 | 96.88 | -14.68 | 5.98 | -0.94 |
| 31 | -0.0299 | 0.8801 | -2.85 | -78.02 | 96.39 | -15.53 | 5.82 | -1.36 |
| 32 | -0.0297 | 0.8802 | -2.50 | -76.80 | 95.85 | -16.55 | 5.50 | -1.85 |
| 33 | -0.0294 | 0.8804 | -2.15 | -75.38 | 95.28 | -17.75 | 5.15 | -2.37 |
| 34 | -0.0291 | 0.8806 | -1.83 | -73.76 | 94.69 | -19.11 | 4.79 | -2.93 |
| 35 | -0.0286 | 0.8809 | -1.54 | -71.97 | 94.10 | -20.59 | 4.43 | -3.49 |
| 36 | -0.0280 | 0.8813 | -1.31 | -70.02 | 93.52 | -22.19 | 4.06 | -4.04 |
| 37 | -0.0273 | 0.8818 | -1.15 | -67.92 | 92.95 | -23.88 | 3.69 | -4.56 |
| 38 | -0.0265 | 0.8824 | -1.05 | -65.70 | 92.38 | -25.63 | 3.32 | -5.07 |
| 39 | -0.0255 | 0.8830 | -1.01 | -63.36 | 91.77 | -27.40 | 2.94 | -5.56 |
| 40 | -0.0245 | 0.8837 | -1.00 | -60.92 | 91.07 | -29.15 | 2.53 | -6.06 |
| 41 | -0.0233 | 0.8845 | -1.00 | -58.39 | 90.22 | -30.82 | 2.07 | -6.58 |
| 42 | -0.0221 | 0.8853 | -1.00 | -55.82 | 89.20 | -32.38 | 1.58 | -7.12 |
| 43 | -0.0207 | 0.8862 | -1.01 | -53.23 | 88.05 | -33.80 | 1.06 | -7.68 |
| 44 | -0.0194 | 0.8871 | -1.03 | -50.66 | 86.77 | -35.08 | 0.53 | -8.26 |
| 45 | -0.0179 | 0.8880 | -1.06 | -48.15 | 85.42 | -36.21 | 0.02 | -8.83 |
| 46 | -0.0165 | 0.8890 | -1.10 | -45.74 | 84.03 | -37.19 | -0.48 | -9.40 |
| 47 | -0.0150 | 0.8900 | -1.15 | -43.45 | 82.63 | -38.03 | -0.93 | -9.96 |
| 48 | -0.0135 | 0.8910 | -1.21 | -41.32 | 81.28 | -38.75 | -1.32 | -10.50 |
| 49 | -0.0121 | 0.8920 | -1.28 | -39.37 | 80.01 | -39.37 | -1.66 | -11.02 |
| 50 | -0.0106 | 0.8929 | -1.36 | -37.62 | 78.87 | -39.89 | -1.92 | -11.51 |
| 51 | -0.0093 | 0.8938 | -1.45 | -36.10 | 77.90 | -40.35 | -2.10 | -11.97 |
| 52 | -0.0079 | 0.8947 | -1.55 | -34.82 | 77.12 | -40.75 | -2.20 | -12.39 |
| 53 | -0.0067 | 0.8955 | -1.66 | -33.78 | 76.55 | -41.12 | -2.23 | -12.77 |
| 54 | -0.0055 | 0.8963 | -1.77 | -32.98 | 76.20 | -41.46 | -2.20 | -13.11 |
| 55 | -0.0045 | 0.8970 | -1.88 | -32.41 | 76.08 | -41.79 | -2.11 | -13.41 |
| 56 | -0.0035 | 0.8976 | -2.00 | -32.05 | 76.15 | -42.10 | -2.00 | -13.65 |
| 57 | -0.0027 | 0.8982 | -2.12 | -31.88 | 76.40 | -42.39 | -1.88 | -13.86 |
| 58 | -0.0020 | 0.8987 | -2.23 | -31.86 | 76.77 | -42.67 | -1.77 | -14.02 |
| 59 | -0.0014 | 0.8991 | -2.34 | -31.94 | 77.22 | -42.93 | -1.66 | -14.13 |
| 60 | -0.0009 | 0.8994 | -2.45 | -32.06 | 77.68 | -43.17 | -1.55 | -14.20 |
| 61 | -0.0006 | 0.8996 | -2.55 | -32.16 | 78.09 | -43.38 | -1.45 | -14.24 |
| 62 | -0.0003 | 0.8998 | -2.64 | -32.24 | 78.44 | -43.56 | -1.36 | -14.25 |
| 63 | -0.0001 | 0.8999 | -2.72 | -32.29 | 78.73 | -43.72 | -1.28 | -14.23 |
| 64 | 0.0000 | 0.9000 | -2.79 | -32.32 | 78.97 | -43.85 | -1.21 | -14.19 |
| 65 | 0.0000 | 0.9000 | -2.85 | -32.34 | 79.15 | -43.96 | -1.15 | -14.14 |
| 66 | 0.0000 | 0.9000 | -2.90 | -32.35 | 79.30 | -44.04 | -1.10 | -14.10 |
| 67 | 0.0000 | 0.9000 | -2.94 | -32.36 | 79.41 | -44.11 | -1.06 | -14.06 |
| 68 | 0.0000 | 0.9000 | -2.97 | -32.36 | 79.49 | -44.16 | -1.03 | -14.03 |
| 69 | 0.0000 | 0.9000 | -2.99 | -32.36 | 79.54 | -44.19 | -1.01 | -14.01 |
| 70 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.57 | -44.20 | -1.00 | -14.00 |
| 71 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 72 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 73 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 74 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 75 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 76 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 77 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 78 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 79 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 80 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 81 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 82 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 83 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 84 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 85 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 86 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 87 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 88 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 89 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
| 90 | 0.0000 | 0.9000 | -3.00 | -32.37 | 79.58 | -44.21 | -1.00 | -14.00 |
