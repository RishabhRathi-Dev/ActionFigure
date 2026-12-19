# 8 · Existing tools, buyers and the case for building

[Guide](README.md) · [Blender](06-blender.md) · [Game engines](07-game-engines.md) · [Feasibility](09-design.md) · [Worked case study](10-case-study.md) · [Character workflow comparisons](24-workflows.md)

**Central finding.** Choosing the destination and flight time is already possible in [Houdini Ballistic Path](https://www.sidefx.com/docs/houdini/nodes/sop/ballisticpath.html) and [Unreal's moving-target calculation](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/UGameplayStatics/SuggestProjectileVelocity_Moving-?lang=en-US), and advertised in [INERTIA for Blender](https://superhivemarket.com/products/inertia/docs). The difficult purchasing decision concerns **which physical conditions survive a revision**. A tool can solve the correct centre trajectory, another can create a convincing attachment, and a third can deliver a clip. There is still a question about the speed at the grip when the catch takes place.

Consider an animator who has just approved a throw. The director moves the receiving hand, asks for a gust of wind and wants the handle to meet the palm three frames earlier. The prop must clear a rail, look attached until release and play back in an engine. Can the animator say **what changed, which condition failed and whether the exported shot still works**? That is the product question to test.

**Research scope, 19 December 2026.** This is a desk study of first-party manuals, research papers, vendor listings, a production interview and published ecosystem data. Product descriptions below are documented or advertised capabilities. No commercial package was purchased, timed or independently certified. Some storefront details come from indexed copies and may lag checkout. The study does not establish demand, sales, accuracy rankings or unique ownership of a feature. Recommendations, test scenes and decision criteria are proposals.

## 8.1 Who would use this, and what could they use today?

| Potential user | Job to observe on a real project | Alternative worth testing first | What would justify switching? |
|---|---|---|---|
| Blender animator or motion designer | Hand off a spinning object on a specified frame and preserve the composition through revisions | [Dead Simple Motion](https://superhivemarket.com/products/dead-simple-motion) for pickup and throw, [INERTIA](https://superhivemarket.com/products/inertia/docs) for target solving | Fewer manual corrections after changing the hand, time or collider. Editable keys remain usable |
| Game technical artist | Deliver an approved cinematic and optionally release its prop into gameplay | [Unreal projectile tools](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/Game/SuggestProjectileVelocity) or a [Unity toolkit](https://assetstore.unity.com/packages/tools/physics/projectile-toolkit-pro-418120) | Matching playback at release and explicit warnings when a runtime simulation diverges |
| Character animator | Make a leap credible while retaining the pose and the rhythm of the performance | [Cascadeur](https://cascadeur.com/help/tools/physics_tools/ballistic_trajectory) or [Ragdoll Dynamics](https://learn.ragdolldynamics.com/documentation/constraints/) | Existing rig controls survive, hands stay attached and no new foot sliding appears |
| Effects artist or pipeline lead | Reuse a shot setup across many props, variants or artists | [Houdini RBD Bullet Solver](https://www.sidefx.com/docs/houdini/nodes/sop/rbdbulletsolver.html) or [RBDLab](https://befxstudios.com/documentation/RBDLab/) | Lower setup and support burden per approved variant, with scripted checks and repeatable delivery |

These are interview hypotheses. Ask who signs off on the shot, who owns the rig, who fixes the export and who can buy software. They may be four different people. For the first study, recruit Blender artists who routinely change **prop timing** and a technical artist who consumes their work. A whole-body locomotion study would need different assets, experts and acceptance tests.

## 8.2 Which requirements are supported by evidence?

### Compare the same shot

Suppose the brief requires a **passive** throw from a moving hand to another moving hand. The artist chooses a grip fixed to the prop, the release and arrival frames, a forbidden region and a wind field. After release there is no assistance beyond the declared environmental forces and contacts. A valid catch requires the grip to enter the right region in the right orientation at a permissible relative velocity. The approved take must survive import into a game engine. These are proposed requirements for this comparison. Dropping any one of them can change the best tool.

The matrices distinguish **manual** evidence, where the publisher describes a specific operation, from a **listing**, where the seller describes a feature. An entry labelled **open** means the cited material does not establish that property. It would be wrong to read an open question as an absence from the entire product. A tool's ability to host custom work also cannot establish that an artist can perform it unaided.

### Direct alternatives for the airborne phase

| Named workflow and evidence | Target and arrival control | What can change the path? | Reachability or obstruction evidence | Remaining question for this brief |
|---|---|---|---|---|
| [Houdini Ballistic Path, manual](https://www.sidefx.com/docs/houdini/nodes/sop/ballisticpath.html) | A target point with travel time, peak or angular criteria | Directed curve with optional approximate drag | Some invalid combinations generate no path | **Open** whether a rotating body's volume clears the obstacles once transferred to simulation |
| [INERTIA Projectile, listing](https://superhivemarket.com/products/inertia/docs) | Target object and chosen flight time, with an iterative calculation | Air friction, glide and bounce or stick behaviour advertised | Scenery impacts advertised. Numerical tolerance and failure criteria open | **Open** whether the inverse calculation includes all these effects together and can aim the offset grip |
| [Dead Simple Motion, listing](https://superhivemarket.com/products/dead-simple-motion) | Editable landing point and arc, attachment and release | Procedural animation under artist control | **Open** whether a blocked path is diagnosed | Does retaining the landing pose also retain the correct incoming velocity? |
| [Projectile for Blender, maintainer's documentation](https://github.com/develeon/projectile) | Initial linear and angular velocities, with drawn trajectories | Launch parameters and the resulting physics | Preview is described. Target feasibility status open | How much trial and error is needed after a target change? |
| [Unreal, fixed-speed calculation](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/Game/SuggestProjectileVelocity) | Endpoint, speed and high or low arc preference | Gravity and launch choice | Optional radius trace, blocked or invalid result, closest alternative when requested | Can a single spherical radius represent the prop accurately enough? Arrival time follows the arc |
| [Unreal, moving-target calculation](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/UGameplayStatics/SuggestProjectileVelocity_Moving-?lang=en-US) | Target actor, offset and time to reach it | Gravity only, constant target velocity | Prediction assumes the target continues its current motion | An accelerating palm on a turning character requires another forecast. Collision validation is a separate question |
| [Unity Projectile Toolkit Pro, listing](https://assetstore.unity.com/packages/tools/physics/projectile-toolkit-pro-418120) | Trajectory preview, launcher and movement controls | Toolkit movement modes, wind acceleration and bounce | Publisher qualifies the prediction for rigid bodies, moving targets and external controls | **Open** whether an inverse duration solve is available with the case study's relative-airflow law |

**Interpretation.** The two Unreal entries solve different questions. A checked high arc at a chosen speed and a predicted intercept at a chosen time are useful in different situations. Combining the descriptions into a single claim of arbitrary timed, collision-free interception would overstate the documentation. The same issue arises when reading a list of target controls next to a list of aerodynamic effects. The relevant test is whether the target calculation uses those effects internally and whether the subsequent playback uses that same model.

### Adjacent alternatives for holding, contact and delivery

| Named workflow and evidence | What the artist controls | Where physics enters | What the artist can retain | Remaining question at the boundary |
|---|---|---|---|---|
| Blender [Child Of](https://docs.blender.org/manual/en/latest/animation/constraints/relationship/child_of.html) and [rigid-body animation](https://docs.blender.org/manual/en/5.0/physics/rigid_body/tips.html) | Which parent influences a prop over time, and when animation drives a body | Dynamic phases and [collision proxies](https://docs.blender.org/manual/en/5.0/physics/rigid_body/properties/collisions.html) | Baked object keys | Does the first free step inherit the physically intended velocity of the off-centre grip? |
| Cascadeur [attachments](https://cascadeur.com/help/animation_pipeline/tips_and_how_tos/attaching_objects) and [AutoPhysics](https://cascadeur.com/help/tools/autophysics) | Follow intervals, selected centre of mass and acceptance of suggested edits | Physics-based adjustment of authored animation | The accepted edit and, on eligible [plans](https://cascadeur.com/plans), interchange files | Which centre of mass is active while carrying, at separation and during flight? |
| Ragdoll Dynamics [marker constraints](https://learn.ragdolldynamics.com/documentation/constraints/), [Blender manikin](https://learn.ragdolldynamics.com/blender/tutorials/manikin/) and [keyframe editor](https://learn.ragdolldynamics.com/releases/2026.12.17/) | Relative marker relationships, authored pose, simulation influence | Simulated body response, joint and world-space constraints | Editable animation after the illustrated bake | Does the intended host support each control on the production rig? Was any force still driving the prop in free flight? |
| Houdini [guided simulation](https://www.sidefx.com/docs/houdini/destruction/guidedsims.html), [Bullet](https://www.sidefx.com/docs/houdini/nodes/sop/rbdbulletsolver.html) and [Labs RBD to FBX](https://www.sidefx.com/docs/houdini/nodes/out/labs--rbd_to_fbx-3.0.html) | Animated or simulated guides, influence and release thresholds | Guided pieces and independent contacts in a rigid-body solve | Packed rigid-body motion converted to a bone hierarchy | At which instant did the guide stop supplying motion? Does the exported hierarchy preserve the marked grip? |
| Unreal [Sequencer constraints](https://dev.epicgames.com/documentation/unreal-engine/animation-constraint-tools-in-unreal-engine) | Constraint activation, compensation keys and attachment relationships | This operation controls transforms. Dynamic response must be assessed separately | Ordinary baked keys after constraint editing | Does a visually continuous switch also match velocities? |
| [Mesh2Rig, extension listing](https://extensions.blender.org/add-ons/mesh2rig/) | Conversion of already animated rigid pieces or deforming surfaces | Motion is supplied from upstream | Bone animation, including a one-bone-per-rigid-object option | How accurately does the destination reproduce the relevant surface points? |

The practical gap is a **chain of checks**. At release the input is a hand pose with a velocity. In flight the output is a body pose and velocity. At a catch the contact occurs at a material point. At delivery the engine may evaluate an interpolated transform. Each transition changes the quantity being inspected. None of the sources in the two matrices documents a single evaluation of all four transitions under this brief. A studio may already cover them through a combination of its existing tools and review process.

## 8.3 Established workflows and where they diverge

The [Blender chapter](06-blender.md) targets 4.5 LTS. This survey also cites Blender 5.0 documentation and tools for later versions. [INERTIA specifies Blender 5.1 or newer](https://superhivemarket.com/products/inertia/docs), while the [Projectile maintainer](https://github.com/develeon/projectile) names 4.5.4 LTS. A fair comparison would use supported host versions and count any asset conversion work.

### When the final image decides

**Observed operations.** A Blender animator can change parent influence over time with [Child Of](https://docs.blender.org/manual/en/latest/animation/constraints/relationship/child_of.html). [Dead Simple Motion](https://superhivemarket.com/products/dead-simple-motion) explicitly markets pickup, release and editable throws between points. In Unreal, [Sequencer compensating keys](https://dev.epicgames.com/documentation/unreal-engine/animation-constraint-tools-in-unreal-engine) can preserve visual position when a constraint activates and move with the constraint key as the timing changes.

**Inference.** A shot that will only be seen through one camera may be approved on silhouette, timing and absence of visible popping. The artist can compose the arc, constrain the prop through the held intervals and bake the final take. This is a serious alternative whenever the audience never sees a physical reaction. More accurate free flight adds little value if it destroys the approved silhouette and the brief permits assisted motion. If a player can intervene, ask for a separate demonstration of the dynamic transition.

### When the environment must respond

**Observed operations.** Blender combines [rigid-body motion](https://docs.blender.org/manual/en/5.0/physics/rigid_body/introduction.html), [field influence](https://docs.blender.org/manual/en/5.0/physics/forces/force_fields/introduction.html) and [baking](https://docs.blender.org/manual/en/5.0/physics/rigid_body/tips.html). Houdini distinguishes a [fast, approximate timing curve](https://www.sidefx.com/docs/houdini/nodes/sop/ballisticpath.html) from its [rigid-body solve](https://www.sidefx.com/docs/houdini/nodes/sop/rbdbulletsolver.html). Its [guided workflow](https://www.sidefx.com/docs/houdini/destruction/guidedsims.html) can also carry the broad motion of coarse pieces into a more detailed simulation and release pieces according to thresholds.

**Inference.** There are three substantially different approvals here. An artist may approve the curve, the collision response, or a guided result that retains a desired composition. For a passive throw, the decisive question is whether the target survives a forward simulation from the approved release with all artistic guidance disabled. For a destruction shot where the intended silhouette matters more than the exact hitting velocity, keeping guidance active may be a perfectly good choice. Record the last moment a guide can influence the piece.

### When a character supplies the throw

**Observed operations.** [Cascadeur's AutoPhysics manual](https://cascadeur.com/help/tools/autophysics) gives separate centre-of-mass choices for a character carrying an object, the character alone and the released object. Its [ballistic editor](https://cascadeur.com/help/tools/physics_tools/ballistic_trajectory) can align the selected centre to an arc over a selected interval. [Houdini's KineFX Ragdoll Solver](https://www.sidefx.com/docs/houdini/nodes/sop/kinefx--ragdollsolver.html) takes a skeleton and separately prepared collision shapes. [Ragdoll's Blender tutorial](https://learn.ragdolldynamics.com/blender/tutorials/manikin/) illustrates the distinction between animated and simulated markers.

**Inference.** A throw with a hero character has two inverse problems. The prop needs a launch that reaches its destination. The character needs a reachable hand pose and motion capable of generating that launch, while the feet and torso react plausibly. For the same object trajectory, a heavier object asks more of the performer. If animation already contains an approved performance, first compare the effort of a local grip adjustment with the cost of re-solving the whole body. Use [chapter 11](11-characters.md) when the source of the impulse must be defended physically.

### When gameplay decides the outcome

**Observed operations.** Unreal can [predict a gravity path with collision checks](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/Game/PredictProjectilePathByObjectTyp-?lang=en-US). Unity exposes [controlled advancement of a physics scene](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/PhysicsScene.Simulate.html) and [several meanings of an applied push](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rigidbody.AddForce.html). Godot's [rigid bodies](https://docs.godotengine.org/en/stable/classes/class_rigidbody3d.html) accept impulses and forces, while [area wind](https://docs.godotengine.org/en/stable/classes/class_area3d.html#class-area3d-property-wind-force-magnitude) is restricted to soft bodies in the cited documentation.

**Inference.** For an interceptable throw, the first useful promise is that the preview agrees with the live flight **until an input changes**. A correct miss after the player moves is part of the design. A cinematic has a different promise, preserving the approved motion at each sampled time. Selling one guarantee as the other would create an acceptance dispute even if the underlying mathematics were correct.

## 8.4 Two numerical comparisons that expose misleading feature matches

These are predictions from the stated models, independent of any vendor test. They deliberately control one variable at a time so that a rejected result has a useful interpretation.

### Both tools can offer wind and still disagree by a factor of two

Use the [case study](10-case-study.md) at the instant the 2 kg prop is given its vacuum launch velocity of $(4,0,4.905)$ m/s, before correcting the launch for air moving at $(0,5,0)$ m/s. Keep the shape, projected area, coefficient and air velocity unchanged. For this comparison the drag force acts at the centre. The [quadratic drag model](05-forces-props.md) and [NASA's drag equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/) give the following values for the illustrative air density, coefficient and area in this guide.

$$
k=\tfrac12(1.2)(1)(0.08)=0.048\ \mathrm{kg/m},\qquad
\mathbf u=\mathbf v_{\rm air}-\mathbf v=(-4,5,-4.905)\ \mathrm{m/s}.
$$

The air-relative speed is $\sqrt{4^2+5^2+4.905^2}=8.06592$ m/s. The lateral force is $F_y=k\|\mathbf u\|u_y=1.93582$ N. Applying [Newton's second law](01-mechanics.md) gives the following immediate accelerations.

| Controlled change | Quadratic drag at release | Fixed lateral acceleration tuned to the first case |
|---|---|---|
| 2 kg at the original velocity | $1.93582/2=0.96791$ m/s² | $0.96791$ m/s² |
| 4 kg at the identical velocity | $1.93582/4=0.48396$ m/s² | $0.96791$ m/s² |
| 2 kg already moving with the air along Y, same X and Z speeds | $u_y=0$, so $a_y=0$ | $0.96791$ m/s² |

The [Unity package](https://assetstore.unity.com/packages/tools/physics/projectile-toolkit-pro-418120) describes its wind control as acceleration. [Houdini RBD](https://www.sidefx.com/docs/houdini/nodes/sop/rbdbulletsolver.html) exposes a wind velocity and a strength governing the approach to that velocity. Neither description alone specifies this exact force law. An artist can match the first acceleration by tuning one slider. The mass and co-moving tests expose whether that calibration transfers. Passing these tests still leaves the velocity exponent and rotational loads to verify. The comparison concerns the stated controls and leaves custom models open.

### Two tools can deliver the same final pose and different catches

Take the [0.40 m box](04-meshes.md), with a marked grip at its +X end, 0.20 m from the centre. Give it the one-second vacuum launch. Start with the body axes aligned to the world. Compare no spin with one complete positive turn around the principal Z axis at constant angular speed $2\pi$ rad/s. Ignore other torques and contacts until arrival. In both cases the centre ends at $(4,0,1)$ m, the grip at $(4.2,0,1)$ m, and the orientation appears identical.

The [rigid-point velocity law](01-mechanics.md) supplies the difference at arrival,

$$
\Delta\mathbf v_{\rm grip}=(0,0,2\pi)\times(0.20,0,0)
=(0,0.4\pi,0)\ \mathrm{m/s}.
$$

If the palm is moving at the centre's arrival velocity, it matches the non-spinning grip. The spinning grip moves laterally past the palm at about **1.257 m/s** at that instant. Both cases can pass a comparison of final transforms. An instantaneous attachment in the second case must remove relative motion or conceal it. A credible catch needs a timed deceleration, a reaction impulse, a compliant grip or a clearly identified artistic transition. This is why a test based entirely on a landing screenshot cannot answer the purchase question.

## 8.5 Research precedents for specifying an outcome first

These publications are evidence for specific techniques under specific assumptions. They give more insight into feasibility than a checklist of product names. Publication does not establish that an approach is packaged for Blender, available in an engine, commercially licensed for a particular project or sufficiently fast for a given shot.

| What the artist asks | Published approach | Design value and remaining limit |
|---|---|---|
| “Move the object here at this time.” | [Popović et al., *Interactive Manipulation of Rigid Body Simulations*, SIGGRAPH 2000](https://graphics.cs.cmu.edu/?p=662) let the animator drag a body at a chosen instant and recomputed physical parameters. The available edits could include surface normals and elasticity. | Ask which parameters were free. A solution obtained by changing the environment can be valid for art direction and invalid for a locked set. |
| “Show me alternatives that miss this railing.” | [Goel and James, *Unified Many-Worlds Browsing*, SIGGRAPH 2022](https://graphics.stanford.edu/papers/umwb/) compressed simulated outcomes into volumetric representations supporting approximate queries about where material appears over time. | A strong alternative when there are many visibly different contact sequences. Recheck the chosen take against full geometry. A coarse occupancy query can overlook a thin obstruction. |
| “Make the bounces land on these beats.” | [Langlois and James, *Inverse-Foley Animation*, SIGGRAPH 2014](https://www.cs.cornell.edu/projects/Sound/ifa/) searched a database of contact events and allowed contact impulse modification and small changes of ballistic timing. | A timing-first workflow can trade strict replay for synchronisation. The approved edit needs a record of those changes if the same event will later drive gameplay. |
| “Start from the final pile and work backwards.” | [Twigg and James, *Backward Steps in Rigid Body Simulation*, 2008](https://www.cs.cornell.edu/~djames/papers/TwiggJames08.pdf#page=1) discuss the non-uniqueness of reversing frictional contact and sample possible histories. | A resting configuration loses information about the path taken. An inverse tool should offer candidate histories and check each in forward time. |
| “Keep the rig controls editable.” | [Hahn et al., *Rig-Space Physics*, SIGGRAPH 2012](https://studios.disneyresearch.com/2012/08/05/rig-space-physics/) formulated motion within the deformation space of an animation rig and returned animation curves. | Preserving artists' controls can be a design objective. The space of motions that a particular rig can express still limits the output. |

### What a published target-and-bounce experiment establishes

[Geilinger et al., *ADD*, 2020, §6.2 and figures 10–11](https://la.disneyresearch.com/wp-content/uploads/ADD-Analytically-Differentiable-Dynamics.pdf#page=11) optimised initial translation and spin for a deformable ball. One objective specified the centre position at the end. Another required the later portion of the path to approach a line. The former admitted solutions with zero, one or two bounces. The latter required a trade between forward motion and backspin because friction at the ground could slow the horizontal motion. This is a concrete instance in which changing the **definition of success** changes the useful release parameters.

For the particular two-bounce example, the authors report 28 simulation runs with a gradient-based method using linear penalty contact and 1,042 with a sampling-based evolutionary search. The two results reached **different final objective errors**. The experiment illustrates a possible computational advantage when derivatives are useful. It gives no general speed ratio, production frame rate or guarantee of finding every valid path. The [paper's comparison and alternative contact sequences](https://disneyresearch.s3.amazonaws.com/wp-content/uploads/20201202140947/ADD-Analytically-Differentiable-Dynamics.pdf#page=11) are especially worth reading alongside [chapter 2](02-targeting.md).

For an artist, the choice between local optimisation and browsing alternatives depends on what must survive the edit. When a client likes a specific bounce and asks for a small timing change, try preserving that contact sequence. When the brief allows the prop to travel over the rail, under it or off a wall, compare those families separately. An average of two attractive trajectories can pass straight through the obstacle. The final selection still needs a continuous clearance check and a review of the impact sequence.

## 8.6 Evidence of use and its limits

| Observation | What it supports | What remains unknown |
|---|---|---|
| The [Blender Foundation 2024 annual report, p. 81](https://download.blender.org/foundation/Blender-Foundation-Annual-Report-2024.pdf#page=81) reports nearly 21 million downloads from blender.org and about 2 million through other channels in 2024. | Historical evidence of a widely distributed host. Blender is a reasonable place to seek pilot participants. | Unique active artists, hardware mix, frequency of throw shots and paying seats cannot be derived from downloads. |
| [GDC's November 2026 survey summary](https://gdconf.com/state-of-the-game-industry-november-2026/) reports 35% Unreal, 28% Unity and 23% proprietary engines in the engine-use discussion. | Include both Unreal and Unity users in discovery. A documented intermediate format may matter to teams with in-house engines. | These are survey responses. The sampling frame differs from Blender users and from potential buyers of animation tools. |
| In a [vendor-hosted interview with Wētā FX practitioners](https://learn.ragdolldynamics.com/blog/20251212_wetafx_lou_casestudy/), artists describe reusable rig setups, motion capture plus secondary reactions and individual tuning of settings for complex shots. | One production example where simulation complemented authored performance and specialists participated. Ask pilots how much setup carries over to the next shot. | This selected account cannot establish typical productivity or demand among small teams. |

Do not multiply the first two rows to estimate customers. One counts downloads in a particular year. The other describes a different population answering a survey. Neither records how many people had the problem last month. An honest first estimate would start with **identified teams**, their actual eligible artists, paid commitments and evidence of continued use.

## 8.7 Price and distribution constraints

These are observed offers. Check currency, sales, territory, tax, licence terms, host version and actual checkout before procurement. An entire content creation suite, a single extension and a studio seat buy different capabilities.

| Offer | Terms shown at review | Decision affected |
|---|---|---|
| [INERTIA on Superhive](https://superhivemarket.com/products/inertia/docs) | 19 dollars for the suite and 10 dollars for the projectile option. The [Gumroad listing](https://nodemonkey.gumroad.com/l/inertia) describes an option without auto-aim and predictive paths. | Confirm the exact edition before using its price as a comparison. Budget for the full feature set in a trial. |
| [Unity Projectile Toolkit Pro](https://assetstore.unity.com/packages/tools/physics/projectile-toolkit-pro-418120) | Version 1.1.0 was listed as an Extension Asset at 18.99 dollars with a promotional price of 9.49 dollars. | Verify current price and seat coverage. The package's own prediction caveats belong in the test plan. |
| [Ragdoll licence selector](https://my.ragdolldynamics.com/buy) | Personal at USD 99 is non-commercial with recording and export limits. Freelancer at USD 199 is a one-time solo commercial offer with one year of updates. Further updates are listed at USD 99/year. | Check scene compatibility before creating pilot assets. The vendor warns against moving saved non-commercial scenes into the commercial edition. |
| [Cascadeur plans](https://cascadeur.com/plans) | Free is non-commercial and restricts export to CASC. Indie adds interchange formats and lists annual revenue below USD 100,000. Pro adds environment interaction and retargeting. Prices localise. | Free can demonstrate editing. Use an eligible edition when evaluating exported clips or the specific environment tools. |
| [Houdini Indie](https://www.sidefx.com/products/houdini-indie/) | Listed at 299 dollars for one year or 449 dollars for two. Check the USD 100,000 gross-revenue ceiling, funding threshold, contracting-entity rules, seat limits and restrictions on mixing pipelines. | Verify eligibility of the organisation and clients before counting this as an available production route. [SideFX distinguishes Engine editions from artist seats](https://www.sidefx.com/buy/). |

**Distribution decision.** Blender's [official Extensions directory terms, §§1, 3.5–3.10 and 5.2](https://extensions.blender.org/terms-of-service/) require GPL v3-or-later compliance for uploaded add-ons and specific treatment of included assets. They restrict external precompiled dependencies, separately downloaded functional components and paid or registration gates. A feature being technically possible in Blender does not establish eligibility for that directory.

For a directory pilot, keep the extension self-contained and check each bundled dependency and asset against the live terms. If a native solver or studio service is essential, investigate a separately distributed integration and obtain a licence review before promising deployment. Directory rules alone do not decide the terms for every distribution channel. Paid onboarding, pipeline integration or support are commercial hypotheses worth testing independently.

## 8.8 When to buy, combine existing tools or investigate a new method

| Decision | Candidate | Work still owned by the project |
|---|---|---|
| Solve a few shots now | Try the targeted Blender or Houdini workflow above, or a native engine solution for a game-only throw. | Set collision geometry, check timing, review the result in the receiving tool and retain editable source. |
| Understand the method | Derive the [closed-form launch](02-targeting.md) and compare it with the [crosswind case study](10-case-study.md). | Identify which assumptions changed and which observed errors can be explained by each change. |
| Add independent rigid-body simulation | Benchmark [Jolt Physics](https://github.com/jrouwe/JoltPhysics) with its [MIT licence](https://github.com/jrouwe/JoltPhysics/blob/master/LICENSE) or [Bullet](https://github.com/bulletphysics/bullet3) with its [zlib terms and listed exceptions](https://github.com/bulletphysics/bullet3/blob/master/LICENSE.txt). | Supply mesh preparation, target search, artist controls, rig bindings, caching, builds, dependency notices and tests. Measure solver restart costs during repeated searches. |
| Research articulated control | Evaluate [MuJoCo's actuation and applied force model](https://mujoco.readthedocs.io/en/stable/computation/) and [Apache-2.0 repository](https://github.com/google-deepmind/mujoco). | Map the skeleton to joints and actuators, define contacts and control objectives, then map output back to the rig and evaluate pose quality. |

A cost comparison should distinguish three types of loss. **Setup loss** recurs when every imported mesh needs a new proxy and grip. **Revision loss** recurs when moving the destination forces the operator to repeat a search. **Delivery loss** recurs when the receiving engine alters an approved take. A more sophisticated trajectory solver primarily addresses the second. If the first or third dominates measured work, improvements in asset preparation or transfer checks can have greater value. Ask for the last failed shot and trace where the first discrepancy appeared before recommending a purchase.

## 8.9 A comparison that could change the recommendation

The following is an **unrun protocol**. Its scene values are design choices shared with this guide. No entries below are measured product results.

| Trial | Brief for the operator | Measurements and failure conditions |
|---|---|---|
| 1. Unobstructed flight | Move the centre of the 2 kg prop from (0, 0, 1) m to (4, 0, 1) m in one second under gravity alone. Use 24 fps, frame 1 to frame 25, and 120 Hz physics where available. | Record position at the specified time and closest pass separately. Report any time warp, altered gravity, intervening force or manual keys. Compare to the analytic reference. |
| 2. Crosswind revision | Apply the [case study's](10-case-study.md) +Y wind and drag. First keep the release unchanged, then request the original arrival again. | Measure lateral drift, revised launch velocity and remaining miss. Record whether the force law could be represented. Track changes after halving the integration step. |
| 3. Blocked path | Put a solid obstacle across the only gravity-only arc with the fixed endpoints and time. Forbid additional forces and bounces. | A clear failure explanation is a successful response. Log missed collisions, hidden corrections or a closest result presented as a hit. Then allow a different flight time. |
| 4. Prop handoff | Use a spinning hammer with an offset grip, an animated hand and a rail. Specify grip position and orientation at catch. Move the catch three frames earlier. | Record grip error, orientation error, first contact, visible discontinuity on release, hidden snapping, penetrations and revision time. Distinguish an assisted catch from a passive one. |
| 5. Delivery | Bake the approved take, import it into one target engine and compare the grip and centre across the shot. In a separate take switch to live simulation on release. | For the bake, measure maximum drift and contact-frame changes. For the live take, inspect the release pose and velocities, then report divergence over time. Keep the two results separate. |

**How to run it fairly**

1. Supply the same assets, units, requirement sheet, accepted tolerances and revision request. Record host, solver, package versions, hardware, collision proxies and any locked settings. Document incompatible versions explicitly.
2. Let operators use their usual tools and give them a practice shot. Alternate which tool they use first. Separate first-time setup, active editing, solver wait, export, cleanup and second-shot reuse. Keep failed and abandoned trials in the report.
3. Have a reviewer who cannot see the tool name judge timing, weight, grip and unwanted sliding. Report the physics checks separately. A convincing piece of animation and a physically interpretable launch can have different acceptance criteria.
4. Report paired time differences per operator, individual failures, the number completing each task and representative anonymised captures with permission. A tool with no matching force model can participate in the artistic comparison. Mark the physical equivalence test unsupported.

**Commercial decision.** Ask each pilot to bring the most recent shot that required this work, show the last revision and identify how many similar shots shipped in the previous month. Ask the person who controls the budget what they currently spend and whether they would fund a pilot on the next production. Track paid commitments separately from favourable interview responses.

For an internal decision, value only observed repeat work. Multiply eligible shots per month by the measured reduction in **active minutes per shot**, divide by 60 and multiply by the team's own loaded hourly cost. Deduct monthly licence, maintenance and support costs. Account for initial integration and training separately. Report unattended compute time on its own to avoid counting it twice. This is a proposed bookkeeping method, with no assumed rates, adoption or savings.

* **Use an existing tool** if it meets the acceptance criteria and the remaining work is infrequent.
* **Build a focused integration** if artists already like the throw but repeatedly lose time on grip changes, bake verification or engine import.
* **Invest in a new solver or controller** only if matched trials isolate a recurring physical limitation and the value of addressing it justifies ongoing maintenance. Keep character control a separate decision from rigid-prop targeting.
