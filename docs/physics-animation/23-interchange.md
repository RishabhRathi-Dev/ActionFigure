# 23 · Can Blender and a game engine agree on why the hand slipped?

[Master design](README.md) · [Blender](06-blender.md) · [Game engines](07-game-engines.md) · [Animator controls](19-controls.md) · [Graphs and door shot](20-graphs.md) · [Review](22-review.md) · [Architecture](26-architecture.md) · [Standalone exchange](30-standalone.md)

At frame 84 the hand still touches the door. In the [60 fps door shot](20-graphs.md), the extensor has just lost half its capacity. The position before and after that event can be identical. The force it can sustain has changed. An engine that perfectly reproduces the visible pose could miss the most important event in the scene.

**The delivery decision is what the recipient must be able to change.** A viewer needs an approved performance. An animator changing the force ramp needs the original controls and their interpretation. A player pulling the door open needs a valid dynamic state from which the scene can respond. Each use calls for different evidence of a successful transfer.

## 23.1 What must survive besides the skeleton?

[Chapter 6](06-blender.md) covers curve sampling and [chapter 7](07-game-engines.md) derives basis, unit and timing conversions. The following additional information matters when handing over an active character. The distinctions are a proposed design for reviewing the transfer.

| Item | Meaning that must survive | Failure invisible in a pose comparison |
|---|---|---|
| Rig and actuation | Physical body behind each bone, joint axis and sign, moment arms, shared tendon routes, passive structures and effort limits | The elbow rotates correctly but the receiving extensor assists flexion, or one muscle crossing two joints is counted twice |
| Graph purpose | Whether a curve is a target, limit, prescribed action, predicted value or observed result | A 30 N request and a measured 20 N response both become applied forces |
| Reference and clock | World or local axes, marker offset, time origin, physical seconds, motion phase and event-relative timing | A second hand arrives on the original frame even though contact happened later in the revised take |
| Contact | Participants, surface point and normal, allowed slip, readiness to release and which directions are prescribed | A position lock on the palm supplies whatever reaction the weakened arm lacks |
| Condition and history | Activation, fatigue reserve, permanent extension, damage, broken connections and energy already dissipated | Reloading begins with fresh actuators and taut tendons |
| Authority | Who supplies each motion, reaction or correction during the interval | Both the recorded motion and a live controller attempt to drive the same joint |

A single named channel such as “strength” cannot distinguish maximum active capacity from chosen effort or restoring stiffness. The receiving model needs to preserve the **physical operation** behind the control. This applies equally to a closing gripper, a wing joint losing authority or a cable taking up slack.

## 23.2 What the exchange routes actually establish

The distinction between storing a value and reproducing its physical meaning is especially important for condition curves. The following are documented capabilities, with separate questions about the specific exporter, importer and solver combination. No live round trip is claimed.

| Route | Documented capability | Independent question for the recipient |
|---|---|---|
| Blender 4.5 LTS to a baked clip | Blender can convert [rigid dynamics to keys](https://docs.blender.org/manual/en/4.5/physics/rigid_body/tips.html) and [bake FBX animation](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_fbx.html) | Are the original editable goals and condition history available separately when the clip changes? |
| Blender to Godot 4.6 through glTF | Blender can export [custom properties as extras](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html). Godot documents [access to those properties on import](https://docs.godotengine.org/en/4.6/tutorials/assets_pipeline/importing_3d_scenes/import_configuration.html). [Core glTF animation](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) targets node transforms and morph weights | Has an entire time-varying actuator graph survived, or only a descriptive value? Godot's [Jolt notes](https://docs.godotengine.org/en/4.6/tutorials/physics/using_jolt_physics.html) also identify differences in joint soft-limit support |
| FBX to Unity 6.0 | [Unity's animation importer](https://docs.unity3d.com/6000.0/Documentation/Manual/class-AnimationClip.html) supports animated custom properties and curve reduction. [Configurable joints](https://docs.unity3d.com/6000.0/Documentation/Manual/class-ConfigurableJoint.html) have separate drive properties | Was the custom curve actually present in the exported file, did its discontinuity survive and does it affect the intended drive limit? |
| FBX to Unreal Engine 5.x | Epic describes importing [keyed custom attributes as animation curves](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-curves-in-unreal-engine). [Physics Asset profiles](https://dev.epicgames.com/documentation/unreal-engine/physics-asset-editor-in-unreal-engine-tools-and-profiles) describe physical animation and constraints | Which bodies respond to the curve? Does the active physical profile still enforce the intended joint limits and force caps? |

A receiving application may support a channel that a particular authoring route omits. The clearest evidence is a deliberate change of one condition while the source pose stays fixed, followed by observation of the expected physical difference at the destination.

### A torque curve can survive numerically and still be wrong

[OpenUSD's drive definition](https://openusd.org/release/api/class_usd_physics_drive_a_p_i.html) distinguishes force and acceleration drives. It describes angular targets in degrees and angular force-drive stiffness and damping per degree. Consider a torque-producing drive in a metre–kilogram–second scene, with angle and speed errors expressed initially in radians and radians per second,

$$
\tau=K e_\theta+D e_\omega,\qquad
K=100\ {\rm N\,m/rad},\quad D=4\ {\rm N\,m\,s/rad}.
$$

For $e_\theta=0.02$ rad and $e_\omega=0.10$ rad/s the requested torque is 2.4 N m. A degree-based description requires $K'=K\pi/180\approx1.74533$ and $D'=D\pi/180\approx0.069813$ in the respective per-degree units, since each numerical error grows by $180/\pi$. Copying the original gains unchanged after converting the errors would request about 137.5 N m before limiting. With a 4 N m limit the observed torque would be 4 N m. Saturation hides most of the conversion mistake.

This calculation concerns the instantaneous drive law. A measured trajectory also depends on inertia, integration and contact. Testing both small unsaturated errors and large saturated errors distinguishes gain errors from cap errors. The schema defines a representation. Whether a specific authoring route preserves that drive needs separate verification.

## 23.3 The transfer at frame 84

The door shot starts at frame **0**. At 60 fps, frames 60, 72, 84 and 96 occur at 1.0, 1.2, 1.4 and 1.6 s. The first hand reaches the fixed door at frame 60, increases its normal force request to 30 N by frame 72 and keeps that request at frame 84. At 1.4 s the retained capacity fraction $c$ steps from 1 to 0.5. Using [the isolated press model](16-condition.md),

$$
F_{\rm hand,max}=\frac{200c(0.04)}{0.20}=40c\ {\rm N},\qquad
F_{\rm predicted}=\min(30,40c)\ {\rm N}.
$$

The second expression is a **quasi-static comparison** limited to the 30 N hold with one hand. It excludes acceleration, changes of leverage and additional support. The graph of the request remains at 30 N. The bound drops from 40 to 20 N. The idealised prediction drops from 30 to 20 N. A measured response is a fourth quantity, obtained only from the actual receiving solve.

Different time conversions leave different errors in the force history.

* **Smoothing the capacity key.** Linear interpolation from 100% at frame 83 to 50% at frame 84 crosses the 75% feasibility boundary at 83.5. The force shortage starts half a frame early even though samples at 83 and 84 both agree. Its extra area is a triangle of height 10 N and duration $0.5/60$ s, giving $0.04167$ N s of premature deficit.
* **Rounding the event to a display sample.** At 24 fps the event is at frame 33.6 relative to zero. Rounding to frame 34 delays it by $1/60$ s. With the same instantaneous approximation, the first hand supplies $10/60=0.16667$ N s too much impulse. Preserving physical time leaves the event between presentation frames.

The original one-hand deficit from frames 84 to 96 is 2 N s. The planned second-hand ramp over frames 96–102 contributes another 0.5 N s of deficit. Over frames 60–120 the total requested hand impulse is 24 N s and the idealised allocation supplies 21.5 N s. These values from [chapter 20](20-graphs.md) distinguish the area under the request from the area under a possible response. The latch can absorb the difference in reaction while the door stays motionless. Door angle alone is an ineffective test.

## 23.4 A continuation test that exposes missing state

Suppose interactive control begins exactly at the capacity change. A useful comparison includes the last state before the event and the first state after it. The latter includes the reduced cap and the continuing 30 N command. The pose and velocity are continuous unless a separate impulse occurs. Starting from the earlier state and replaying the event once should agree with starting from the later state with the event already consumed.

Three controlled changes reveal distinct failure modes.

**Change the latch.** At a perpendicular handle radius of 0.8 m, the idealised 20 N creates 16 N m. With the [door example's](20-graphs.md) opposing moment of 6 N m and inertia of 6 kg m², initial angular acceleration is $10/6=1.667$ rad/s². An unintended 30 N drive would produce 3 rad/s². A fixed pose that persists after release suggests a remaining constraint or a second source of motion. These predictions require the stated geometry and loads at that instant.

**Change the earlier stretch.** In [chapter 16](16-condition.md), a strap extended to 30 mm and unloaded retains 7.5 mm of permanent extension. At a current extension of 10 mm the previously loaded strap transmits 50 N and the fresh one 200 N. Their attachment positions can be identical. Agreement on this pair of histories is stronger evidence of correct condition transfer than one matching tension value.

**Change the receiving posture.** At 50% capacity, shortening the external perpendicular lever from 0.20 to 0.125 m raises the isolated bound from 20 to 32 N if the muscle arm remains 0.04 m. A controller still limiting hand force to 20 N has carried over a posture-specific result. The actuator limit is 100 N of tension. The [whole-body demand analysis](15-demand.md) still has to confirm the revised pose and support.

## 23.5 What the return trip should establish

For a take returned to Blender, retain the approved visual motion alongside the original goals and the observed reactions from the receiving environment. Compare the physical event time, relative palm speed, normal force, cumulative impulse, effort saturation and condition immediately before and after the transition. A contact impulse averaged over a simulation step and a point sample of force have different meanings. Their integrals over the same physical interval are often the more useful comparison.

A **cinematic** can be accepted on visible agreement with recorded event timing. An **editable simulation** also needs a predictable response to changed conditions. An **interactive continuation** must survive a change in the environment at the handover itself. Acceptance of one claim does not establish the other two. The [review criteria](22-review.md) should state which claim the shot needs.
