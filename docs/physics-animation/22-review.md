# 22 · How to review a directed physical action

[Master design](README.md) · [Feasibility](09-design.md) · [Control dictionary](19-controls.md) · [Handoff tests](23-interchange.md) · [Market comparisons](24-workflows.md) · [Host qualification](31-validation.md)

A reviewer needs to distinguish a plausible picture, a feasible reference and a simulated result. This chapter gives a proposed review procedure and numerical reference cases. The calculations are reproducible from the linked derivations. The procedure describes future measurement and acceptance. No product integration, biological validation, performance benchmark or user trial was undertaken.

## 22.1 What level of evidence is available?

| Level | Evidence | Suitable wording |
|---|---|---|
| Stated intention | Keys, chosen quantities, authority, allowable changes | The shot requests a level arrival at frame 60 |
| Geometric calculation | FK, IK, joint bounds and clearance at specified poses | This pose reaches the marker with 20° of elbow bend |
| Mechanical calculation | Momentum, reaction, capacity or stress under stated assumptions | The holding moment exceeds the assumed limit |
| Reduced trajectory | A time history satisfying one model and selected bounds | This pressure path realizes a rest-to-rest walk in the constant-height model |
| Tracked simulation | A forward rollout with actual controls, contact, load and miss history | The tested model completed the action under the stated conditions |
| Delivery test | Re-measured features and events in a named receiver and version | The imported clip preserved contact timing within the agreed tolerance |
| Validation against observed behaviour | Independent measurements with known uncertainty and the intended population, material or asset | The model reproduced the tested behaviour in the measured range |

A counterexample can be decisive. One time instant beyond a hard limit invalidates a proposed trajectory. Finding no such instant at a handful of samples cannot certify the continuous trajectory. A local optimizer that stops without finding a solution has not proved impossibility. [Feasibility, sensitivity and numerical checks](09-design.md) · [MIT on trajectory optimization](https://underactuated.mit.edu/trajopt.html)

## 22.2 The review sheet for a new shot

| Record | Information to retain |
|---|---|
| Subject | Asset and rig version, selected marker and offset, relevant group of bodies, world axes and units |
| Initial state | Pose, linear and angular velocity, contacts, load, muscle state, spring rest length and history, existing damage |
| Intention | Target frame and region, orientation axes, desired winding, arrival behaviour, recovery, time pins, comparison pose |
| Permission | Which joints can act, contact alternatives, allowable step or grip change, authority over each axis, failure policy |
| Body assumptions | Segment lengths, mass, COM, inertia, joint bounds, moment arms, torque, speed, power, fatigue and structural limits |
| Environment | Gravity, wind or water, surface motion, collision proxies, friction, compliance, counterpart mass and support |
| Events | Authored cues, predicted and observed times, entry conditions, pre/post velocities, impulses and connection changes |
| Evaluation | Required tolerances in each unit, numerical method, time resolution, sampling policy and convergence evidence |
| Results | First failed requirement, error history, actual loads, support, energy, peak utilization, alternate action and resulting trade |
| Delivery | Intended receiver, active simulation or bake, who owns each phase, lost quantities and measured differences |

Every value should be traceable to an artist's decision, asset data, measured calibration, stated inference or illustrative assumption. If density is unknown, document the chosen mass or test a range. Avoid giving an estimated value the status of a measurement.

## 22.3 Diagnostics that mean something physically

Choose a grouping of bodies with fixed membership while performing a conservation check. Separating the prop and actor at release is a useful second check, provided their mutual impulses are accounted for. Use the actual time of the event. The following measures follow from [mechanics](01-mechanics.md), [contact](03-simulation.md), [character momentum](11-characters.md) and [review of uncertainty](09-design.md).

**Task and orientation.** Compare desired and realized positions using $e_p(t)=\|p(t)-p_d(t)\|$. For two rotation matrices compare the principal angle $e_R=\arccos((\operatorname{tr}(R_d^\mathsf TR)-1)/2)$, bounding the numerical argument to the valid range after checking both are valid rotations. Also compare unwrapped signed turns when winding matters. A full missed revolution leaves principal orientation error zero at the end. An aim-only key should evaluate the two directions instead of penalizing free twist. [Modern Robotics on exponential coordinates](https://modernrobotics.northwestern.edu/nu-gm-book-resource/3-2-3-exponential-coordinates-of-rotation-part-1-of-2/)

**Contact.** Declare positive gap when separated. Report maximum penetration $\max_t\max(0,-g(t))$ and unintended relative slide $\int\|v_{\rm rel,tan}\|\,dt$ over expected sticking intervals. A foot sliding 3 cm away and 3 cm back ends on its mark but accumulates 6 cm of unwanted slip. For rolling contacts compare the instantaneous touching material velocities. The geometric contact point is meant to move.

**Momentum.** For a fixed inertial origin $O$ compare

$$
r_p=p_{\rm total}(t_1)-p_{\rm total}(t_0)-\int_{t_0}^{t_1}\sum F_{\rm ext}\,dt-\sum J_{\rm ext},
$$

$$
r_H=H_O(t_1)-H_O(t_0)-\int_{t_0}^{t_1}\sum M_{{\rm ext},O}\,dt-\sum J_{H,O}.
$$

Here $p_{\rm total}$ denotes linear momentum, $H_O$ angular momentum and the discrete terms external impulses and angular impulses. Count each contact either in the integrated force or its discrete impulse representation. Include physical support reactions and any authored assistance. A residual can indicate omitted measurements, numerical error or an unaccounted intervention. It does not by itself identify the culprit.

**Energy.** Compare change in kinetic, gravitational and elastic energy with active work, boundary work, external work and irreversible losses. If gravity is included as potential energy, remove it from the external work tally. If damping is included in signed applied work, avoid also counting it as a loss. At a spring break compare recoil and loss with recoverable energy immediately before the event. For locked kinematic supports inspect impulse and power separately. A stationary support can transmit force without work.

**Capability and condition.** Report requested and applied torque, maximum usable torque in the requested direction, time at saturation and integrated deficit $\int\max(0,|\tau_{\rm req}|-\tau_{\rm available})\,dt$ for a symmetric limit. That integral has units of angular impulse. It does not directly predict final angle. For zero available capacity show “unavailable” with the unmet load. For a joint or structure report the actual measure and failure mode alongside any normalized load ratio.

**Balance.** Use the support polygon for the stated quasi-static conditions. Track pressure and future support in a reduced dynamic model. Check full force, moment and friction compatibility when there are multiple nonparallel surfaces or significant angular momentum changes. During free flight check the COM trajectory and expected next contact. For a cycle compare the state after phase alignment, expected translation and mirror exchange. Match persistent condition only if the action truly repeats. Progressive fatigue can make successive cycles different even when pose keys repeat.

**Timing.** Use signed error $t_{\rm observed}-t_{\rm required}$ and name the clock. A one-frame miss at 60 fps is 16.67 ms. At a relative speed of 4 m/s that is about 66.7 mm of displacement in the constant-speed direction. A 5 mm tolerance at this speed gives only 1.25 ms if timing is the sole source of error. Subframe evidence can be necessary even for a 60 fps delivery. [Blender timing analysis](06-blender.md)

## 22.4 Reference calculations and deliberate failures

These numbers are test targets for the corresponding simplified problems. They cannot be combined into a single physical character without re-deriving the shared parameters.

| Reference | Perturbation or check | Expected finding |
|---|---|---|
| [2 kg throw](10-case-study.md) | Start at (0,0,1) m, end at (4,0,1) m after 1 s in gravity | Launch (4,0,4.905) m/s. Catching and stopping require another interaction |
| [Offset grip](10-case-study.md) | Add one full turn | Grip moves downward near 0.942 m/s at COM apex. End rotation alone hides the spin |
| [Wind](10-case-study.md) | Reuse the fitted release in 6 m/s crosswind | About 132 mm miss in the specified drag model |
| [Rail](12-motion-selection.md) | Compare 36 N cap with minimum-jerk timing | About 46.19 N peak request. A different physical trajectory fits the cap |
| [Skin and garment](13-rig.md) | Halve grid spacing on the same cape | 63 to 221 nodes, total mass 0.12 kg in both cases |
| [Loaded arm](14-arm.md) | Quarter phase at 1 s and 0.5 s duration | Elbow requirement rises from 6.67762 to 9.30206 N m. The latter breaches 8 N m |
| [Extra reach](14-arm.md) | Compare 6, 9 and 12 cm shoulder advances with the specified postures | Geometry alone accepts all three. Only the last passes the 14.5 N m final shoulder limit with 10 N of opposing tension. Allowing the opposing cable to go slack also admits the 9 cm pose under the resulting 15 N m limit |
| [Five joints](15-demand.md) | Require 7 mm forward and 6 mm up, level palm | First-order shares sum to the target. Exact geometry leaves about 0.075 mm position error |
| [Muscle](16-condition.md) | Hold 30 N at 0.20 m with 0.04 m moment arm | 150 N required. A 200 N actuator reaches its ideal limit at 75% retained capacity |
| [Tendon](16-condition.md) | Load to 30 mm, unload, reload to 45 mm | 7.5 mm set after first excursion, 600 N immediately before rupture on the stated law |
| [Strut](16-condition.md) | Halve section depth under unchanged test loads | Extreme stresses go from +17/−19 MPa to +70/−74 MPa for the hypothetical intact section |
| [Walk](17-locomotion.md) | 4.4 s, then 3.5 s and 3 s | Shorter schedules need new pressure histories. Seven prescribed swings need at least 191 intervals under the stated limits. Five revised swings can fit 180 |
| [Crawl](17-locomotion.md) | Increase the largest loaded lever from 0.12 to 0.13 m | 196.2 N needs 25.506 N m, exceeding the assumed 25 N m |
| [Real time](18-realtime.md) | 0.05 kg mode at 20,000 N/m, 240 Hz | The undamped semi-implicit Euler test fails even without contact |
| [Door](20-graphs.md) | Halve capacity at frame 84 | First hand falls 10 N short. The illustrative compensation schedule leaves 2.5 N s total shortfall |
| [Jump](21-movement.md) | 71 kg, 1.2 m equal-height flight over 0.6 s | COM apex 0.44145 m above takeoff. Required landing and launch loads are separate |
| [Handoff](23-interchange.md) | Compare identical poses with different prior extension | A strap at 10 mm can carry 50 or 200 N depending on retained plastic extension |

## 22.5 How to investigate a disagreement

1. **Start at the first divergence.** A hand misses at frame 100 because an event opened the grip at frame 82. A final-pose correction cannot repair that history.
2. **Check the definition.** Compare marker, frame, time origin, spin branch, unit conversion and skin offset. A correct COM trajectory may still be a wrong handle trajectory.
3. **Isolate the limiting equation.** An unreachable target, negative normal reaction, friction excess, actuator saturation, failed attachment or incompatible contact key each suggests a different remedy.
4. **Estimate the smallest useful edit.** Show centimetres of reach, extra time, required second-hand force, missing torque or permitted error. Distinguish a proven bound from one candidate solution.
5. **Replay from an unmodified earlier state.** Change one assumption at a time. Reduce the physical step and improve contact timing independently. Check whether the decision, event order and margins survive.
6. **Compare the export.** Re-sample reconstructed world-space features in the receiving application. Change the load or break time if the goal is live interaction. A baked replay can be excellent evidence for visual agreement while saying little about physical response.

## 22.6 Decisions for the design review

**First review.** Use [the creative revision trial](60-directing-motion.md) before broadening the test library. Verify that the animator can preserve the approved part of a shot, reject a physical suggestion, retain an intentional exaggeration and deliver the chosen take. Judge physical accuracy only for the portions claimed to be physical. Then extend the review to the loaded handoff and support changes below.

| Proposal | Reason to adopt | What would justify more complexity |
|---|---|---|
| Put timing, intent, contact and condition on the main editing path | These decisions change which motion is possible | User testing shows a different minimum set for a recurring workflow |
| Keep force curves and diagnostic graphs available on demand | They explain timing, load and failure without requiring every user to tune every actuator | Production case requires more direct control of muscle recruitment or event ordering |
| Start with articulated proxies and bounded drives | Makes marker, support and load calculations inspectable | Clearance or dynamics visibly depends on skin compression, flexible deformation or tendon routing |
| Use local feedback with coordinated support and predictive changes | Handles small disturbances while reserving planning for changes that need it | Examples show a planned contact sequence regularly breaks under ordinary edits |
| Distinguish physical, assisted and authored output | Allows stylization with accountable interventions | A receiver cannot represent an intervention, requiring an explicit bake or a different delivery claim |
| Evaluate the workflow on paired revisions | Reaching B once is a weak test of editability | [Market comparisons](24-workflows.md) show where a purchased workflow already meets the same needs |

The strongest first evaluation is one continuous shot with a loaded reach, a slightly farther target, a forced timing revision, a change in capacity and a handoff. Preserve the original requested keys across versions. Evaluate the effects of each edit with the corresponding tests above before claiming support for unrestricted characters.

[Master design](README.md) · [Source index](SOURCES.md)
