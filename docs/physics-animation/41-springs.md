# 41 · Springs, plasticity and the arm that has to let go

[Master design](README.md) · [Physical condition](16-condition.md) · [Spring comparison](33-solver-decision.md) · [MuJoCo mechanics](37-mujoco.md) · [Replacing the solver](42-continuity.md) · [Building an independent solver](43-own-solver.md)

**Keep the spring model. Make permanent deformation an option on the elements that need it.** MuJoCo is a dynamics engine with several ways to represent springs, muscles and constraints. Plasticity changes a spring's reference state after overload. It is one optional behaviour of the material. The difference that matters for our proposed strap is how much permanent extension remains after a pull and how the resistance evolves during that pull.

The recommendation is to let ActionFigure specify each element's physical behaviour and retain its history. Use a native MuJoCo element where that behaviour agrees. Supply a separate, qualified force law where it differs. This chapter tests the distinction on a cable, a load and a joint. The 4.2.0 observations come from upstream documentation and source inspection. The numerical examples are analytical predictions for fictional mechanisms, with no measurement of human tissue or an ActionFigure simulation.

## 41.1 What do we mean by a spring-based character?

Take a forearm moving toward a target. There are several different jobs to perform even before the hand contacts anything.

| Physical job | Quantity that must be defined | What can happen at the same visible elbow angle |
|---|---|---|
| Joint constraint | Allowed rotations, translations, stops and reaction model | A stop can supply a reaction while a free hinge cannot |
| Passive joint spring | Reference angle, torsional stiffness and damping | The elbow may return toward a rest angle |
| Active muscle or motor | Activation, length and speed dependence, command, strength limit and force direction | The same joint can actively lift, resist lowering, or relax |
| Series tendon | Slack length, force versus stretch, routing and any permanent extension | A lengthened tendon can leave insufficient tension for the grip |
| Plastic deformation | Yield measure and how the unloaded configuration evolves | After overload the rest pose or unloaded length may be different |
| Damage, fatigue and fracture | Remaining capability, recovery, failure trigger and change of connectivity | The character can lose active force while a passive path still transmits load, or lose the path altogether |

For a simple passive hinge with fixed reference angle $\theta_0$, torque is $-K(\theta-\theta_0)-D\dot\theta$, with $K$ in N m/rad and $D$ in N m s/rad. A joint servo may use a similar expression around a moving target and impose an effort limit. Moving that target can supply energy. A purely passive spring initially at rest at its unloaded length has no stored energy with which to initiate a lift. An active drive, gravity, initial momentum, prestretch or a moving support must do the work. See [joint mechanics](11-characters.md), [energy and active targets](16-condition.md) and [MuJoCo's actuation and passive forces](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html).

**A muscle is more than a stiff spring.** Strength sets the maximum active pull under specified conditions. Stiffness sets how much the restoring force changes for a small displacement in a specified state. Yield determines when the unloaded configuration changes. Fatigue changes capacity with use. None of these numbers determines the others. Increasing stiffness at fixed damping can also produce a less damped response or a harder integration problem. [Chapter 36](36-solver-trials.md) derives the time-step sensitivity.

MuJoCo's [muscle model](https://mujoco.readthedocs.io/en/4.2.0/modeling.html) uses the routed path for the total muscle–tendon length and assumes a constant biological tendon length in the built-in muscle approximation. If the intended mechanism has a compliant tendon **in series**, the fibre and tendon share tension in a massless, straight, no-pennation approximation, with $\ell_{\rm path}=\ell_f+\ell_t$ and $T_f=T_t$. A passive spring added to the same complete route instead contributes a parallel force. In that case the forces add. The two choices imply different fibre lengths and forces even if the total path length is identical. The [Millard et al. muscle models](https://nmbl.stanford.edu/publications/pdf/Millard2013.pdf) and [chapter 37](37-mujoco.md) explain the distinction. Use a simple bounded servo when the animation only requires that abstraction. Identify it as such.

## 41.2 One equation separates three different material choices

Let $L_0$ be a cable's original unloaded length, $L$ its current path length, $x=L-L_0$ its total extension, and $p$ the permanent increase of unloaded length. A slack cable can only pull. In the following test ignore damping and active drive. Write $[u]_+=\max(0,u)$. The intact elastic force magnitude is

$$
S=k[x-p]_+.
$$

The elastic slope $k$ remains the same in all three models. Their differences come from the rule for $p$.

1. **Reversible elasticity.** Keep $p=0$. Releasing the load restores the original unloaded length.
2. **Ideal plasticity in tension.** After first yield at $F_y$, further slow extension shifts the unloaded length just enough to hold $S=F_y$. Unloading follows the initial elastic slope until slack.
3. **Linear hardening in tension.** Allow the yield force to rise with the accumulated permanent extension, $Y(p)=F_y+Hp$, where $H>0$ is in N/m. It takes additional force to create further permanent extension. Elastic unloading still has slope $k$.

### Deriving the history update

Suppose the last accepted permanent extension was $p_n$. At a trial extension $x$, test the elastic prediction against $Y(p_n)$. If the trial exceeds yield, find a new $p$ satisfying $k(x-p)=F_y+Hp$. Solving for $p$ and excluding recovery on unloading gives

$$
p_{n+1}=\max\left(p_n,\frac{kx-F_y}{k+H}\right),
\qquad S_{n+1}=k[x-p_{n+1}]_+.
$$

This return to the yield boundary applies to a one-way rate-independent element with initially nonnegative $p$, monotonically resolved loading segments and a fixed material definition. If an interval hides a higher intermediate peak, the peak must be resolved before evaluating the return. A reversed signed bending spring needs a different plastic flow rule. For the material basis see [University of Alberta on uniaxial plasticity](https://engcourses-uofa.ca/books/introduction-to-solid-mechanics/constitutive-laws/plasticity/mathematical-modelling-of-plasticity/plasticity-in-uniaxial-stress-state/) and [Yaw's hardening analysis](https://people.wallawalla.edu/~louie.yaw/plasticitypublications/1DplasticityIsoKin.pdf). Our version uses force and extension of a lumped element.

While yielding, $dp/dx=k/(k+H)$, so the observed loading slope is

$$
k_t=\frac{dS}{dx}=\frac{kH}{k+H},
\qquad H=\frac{k k_t}{k-k_t}\quad(0\le k_t<k).
$$

With $H=0$ this becomes the ideal tensile law. To disable plasticity entirely keep $p$ fixed. Setting $H=0$ does **not** disable yield. With $k=20{,}000$ N/m and $k_t=10{,}000$ N/m, the required hardening coefficient is $H=20{,}000$ N/m. A UI exposing the observed slope should perform this conversion, and prevent unsupported combinations. At $k_t=k$ there is no finite $H$ in this model.

## 41.3 What does MuJoCo actually do?

The [4.2.0 tendon reference](https://mujoco.readthedocs.io/en/4.2.0/XMLreference.html#tendon-spatial) allows linear or polynomial elasticity, a rest interval, damping and an optional yield displacement. A spatial cable with rest interval from zero to $L_0>0$ pulls when stretched. With plasticity enabled, tensile yield moves the upper endpoint while keeping the lower endpoint at zero. In a linear, slow, well-resolved tensile test with no damping this corresponds to the ideal law above. The input yield displacement for 300 N at 20,000 N/m is $300/20{,}000=0.015$ m. **Entering 300 as a displacement would be a unit error.** A hinge has angular displacement, and a signed fixed tendon can have different coordinate units.

| Design decision | What to verify in MuJoCo 4.2.0 |
|---|---|
| Spring without permanent set | An initially elastic element with yield disabled stays elastic. A positive threshold enables mutable plastic state |
| Change a material while playing | Setting a previously allocated plastic tendon's yield threshold to zero at runtime means full slip under further extension. Zero at initial compilation disables plasticity. Provide separate explicit choices for preserving the present set, resetting the rest length and allowing slip |
| Cable or general tendon | Only the specified spatial cable gets the special pull-only damping rule. A fixed tendon is a different case. A nonzero lower endpoint can change both damping and which bounds move |
| Stronger after yield | A polynomial in current elastic displacement can change the elastic curve. On an ideal tensile yield plateau the elastic displacement remains at the threshold. The polynomial then keeps evaluating at that same displacement. It cannot by itself reproduce a rising history-dependent yield force |
| Breakage | Shifting the reference length leaves the element connected. An explicit rupture condition must remove the intended tensile path, including any parallel drive that depends on it |

**Finite-step detail.** The [4.2.0 reference update](https://raw.githubusercontent.com/google-deepmind/mujoco/4.2.0/src/engine/engine_forward.c) uses the advanced joint coordinates for a fixed tendon. For a spatial path it estimates next length from the stored length plus the step duration times the stored length Jacobian applied to the velocity used in the update. A sharply changing wrap can therefore differ from an exact geometric reevaluation at the endpoint. Plastic state is updated during advancement. A sample of trial force is not an instantaneous guaranteed clamp to $F_y$. Check the actual path, evaluation time and convergence around first yield. The model retains the shifted lengths in [MuJoCo's plastic state](https://mujoco.readthedocs.io/en/4.2.0/programming/simulation.html).

**Damping changes what an observer sees.** In the [documented cable law](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html#cables), at positive elastic tension $S$ and positive damping term $D$, total passive tension is $S(1+2D/\sqrt{4S^2+D^2})$. At the yield displacement with $S=300$ N and $D=120$ N this gives about 417.67 N. The separate [chapter 16](16-condition.md) rule gives $300+120=420$ N while taut. A hypothetical latch set to release above 419 N of total tension could respond differently at this specified sample. The spring yielding criterion is a different measurement. [Chapter 37](37-mujoco.md) compares lengthening and shortening in more detail.

## 41.4 How does an animator see the difference?

Use the [existing strap](16-condition.md) under slow imposed extension. Assume $F_y=300$ N, $k=20{,}000$ N/m, the hardening slope above and no damping. The initial yield is at 15 mm.

![Two springs agree to 15 mm and then unload to different permanent lengths.](figures/plasticity-comparison.svg)

| Observation | Reversible elastic | Ideal plastic | Hardening |
|---|---:|---:|---:|
| Tension at 10 mm on the way out | 200 N | 200 N | 200 N |
| Tension at 15 mm | 300 N | 300 N | 300 N |
| Tension at 30 mm | 600 N | 300 N | 450 N |
| Permanent extension after that excursion | 0 mm | 15 mm | 7.5 mm |
| Tension back at 10 mm | 200 N | 0 N | 50 N |
| Available moment at that instant with 0.04 m perpendicular leverage | 8 N m | 0 N m | 2 N m |

Now route this **fictional** cable so its pull supports an elbow. A downward load of 10 N at 0.20 m horizontal reach requires a 2 N m moment. Ignore forearm weight and all other torques for this isolated comparison. The hardening cable balances that load at the return pose. The ideal plastic one is slack. The reversible one overpulls unless something else resists. These signs follow from $I\ddot\theta=0.04S-2$ at that instant with positive supporting rotation and a fixed positive inertia $I$. The two end poses alone tell the animator none of this.

Keep this experiment separate from the [complete, gravity-loaded human arm](14-arm.md). Its actuator limits, other torques and geometry are different. A cable pressing against an external fixture can also carry force without changing the visible pose. A reliable comparison requires both the path and the load.

## 41.5 The decisive test is to apply force and let the system choose the movement

The last experiment imposed a displacement. Now release that control. Use a 2 kg block on a frictionless horizontal guide attached to a fixed support by the same initially unstretched cable. Start at rest. Let $P$ pull the block away from the support, with no other forces along the guide. Compare a slow ramp to 400 N with an immediate 400 N pull. Assume no damping, no other energy losses except the specified material law, and a separate break event at 45 mm of **total** extension for this test. This is a one-dimensional test device, independent of the arm.

### Gradual loading

For a quasistatic path, balance requires $P=S$. A reversible spring can hold 400 N at $400/20{,}000=20$ mm. A first-loading hardening cable can hold it at

$$
x=0.015+\frac{400-300}{10{,}000}=0.025\ {\rm m}.
$$

The elastic part is 20 mm and the permanent part 5 mm. The ideal plastic model can supply only 300 N in this slow tensile test. There is no static equilibrium at 400 N without another reaction. On its yielding plateau under a sustained 400 N pull, the 2 kg block accelerates away at $(400-300)/2=50$ m/s² until the assumptions change. The slow calculation for the other two cases is a limiting equilibrium path. Undamped motion need not settle to that path on its own.

### Sudden loading

The same constant 400 N applied from the start does work $Px$ as the block moves. Until first reversal or rupture, [work–energy](https://openstax.org/books/university-physics-volume-1/pages/7-3-work-energy-theorem) gives

$$
\tfrac12 m v^2=Px-\int_0^x S(u)\,du .
$$

The integral is the work taken up by the cable on first loading, including any irreversible part. At 45 mm the external work would be $400(0.045)=18$ J. The initial triangular loading area up to 15 mm is 2.25 J.

| Material | Work required to reach 45 mm | Result on first outward motion |
|---|---:|---|
| Reversible | $\tfrac12(20{,}000)(0.045)^2=20.25$ J | The block never reaches 45 mm. From $Px=kx^2/2$ its first nonzero turning point is 40 mm |
| Ideal plastic | $2.25+300(0.030)=11.25$ J | Reaches rupture with 6.75 J of kinetic energy, about 2.60 m/s |
| Hardening | $2.25+(300+600)(0.030)/2=15.75$ J | Reaches rupture with 2.25 J of kinetic energy, 1.50 m/s |

The step force starts the block moving without a velocity jump. On these nondecreasing loading curves the average resisting force through $x$ is nondecreasing, so a positive energy balance at rupture implies no earlier turning point. At 25 mm the hardening cable first balances 400 N, yet the block already has $10-(2.25+3.50)=4.25$ J of kinetic energy. Zero instantaneous acceleration does not stop it. That is why it crosses the nominal equilibrium and breaks.

For this particular hardening law the smallest constant pull from rest that can reach 45 mm in this ideal test is $15.75/0.045=350$ N. At exactly 350 N it reaches the boundary with zero speed. Whether reaching the boundary counts as breaking must be specified. A condition requiring extension strictly greater than the threshold treats that grazing case differently. A prescribed ramp, damping, another support or a changing force direction requires a new calculation.

**Which break rule was chosen?** Applying the same 45 mm extension rule to all three materials isolates their movement differences. Changing the rule to 600 N **elastic tension** changes the experiment. The ideal plastic limit never reaches 600 N on this loading curve. The hardening element reaches it at 45 mm. The reversible element reaches it at 30 mm. A 45 mm threshold and a 600 N threshold coincide only for the chosen monotonic hardening envelope. None of these forces is a stress until a section and stress model are supplied. For a uniformly axially loaded member of reference area $A_0$, nominal stress is $S/A_0$. A bending bone or joint contact requires further geometry and load distribution. See [chapter 16](16-condition.md).

## 41.6 Where the model belongs in the product

1. **Define the intended law in ActionFigure.** Save whether the element is signed or pull-only, its rest configuration, route, units, elastic and damping curves, yield measure, hardening law, permanent state, damage and rupture criterion. Save the meaning of disabled, relaxed, yielded and broken separately. Give the material definition a revision.
2. **Use native dynamics where the behaviour agrees.** Prefer native simple joint springs and matching ideal plastic elements after checking force, damping, reference update and reload. Read back and retain the accepted physical state. Do not update permanent length independently a second time.
3. **Supply the missing material behaviour where necessary.** A candidate for our hardening strap is an ActionFigure material calculation coupled through MuJoCo's [passive force and actuator mechanisms](https://mujoco.readthedocs.io/en/4.2.0/computation/index.html) and [extension facilities](https://mujoco.readthedocs.io/en/stable/programming/extension.html). Keep the route geometry and its length Jacobian. For fixed routing geometry within the evaluation, $\dot L=J_L v$ and the corresponding generalized tensile force is $-J_L^\mathsf{T}T$. The power check $v^\mathsf{T}(-J_L^\mathsf{T}T)=-T\dot L$ detects a reversed sign or a duplicated force. Disable any native spring, damper or plastic update already represented by that calculation. Include guide reactions for a wrapped route.
4. **Commit history only on an accepted advance.** A trial pose in an optimizer, a rejected substep or a repeated force evaluation must not permanently stretch or fracture the production character. Preserve independent candidate histories. Locate irreversible events in physical time and advance the remainder under the changed model. A solver that evaluates force several times needs a consistent trial state at each evaluation.
5. **Verify integration under load.** A user-supplied force may be sampled explicitly even when the native solver handles supported springs implicitly. In smooth regions the local tangent is zero when slack, $k$ on elastic loading or unloading and $k_t$ during new plastic loading. The tangent changes at transitions. Test step refinement, high stiffness, contact, work, return paths and timing before promising equivalence. See [the coupled step](27-solver.md) and [the discrete solver](37-mujoco.md). A smaller time step, coupled material update or another backend may be necessary.

### Controls and evidence for approval

| Animator controls | Display with the result |
|---|---|
| Rest length, spring stiffness, damping and slack | Current length, elastic stretch, length rate, spring force and damping contribution |
| Yield mode, onset and post-yield slope | Original and current unloaded length, current yield limit, permanent set and loading branch |
| Active pull and retained strength | Requested and achieved effort, remaining capacity, resulting joint moment |
| Force ramp and timing | Applied force, resisted force, speed, work and overshoot |
| Break rule, measurement point, threshold and response | First crossing time, actual observed quantity, released load path and energy accounting |

Overlay first loading, unloading and reloading on a force–extension graph. Keep a synchronized time graph so the artist can see the 400 N overshoot. A story key forcing rupture and a physical crossing remain distinct events. Support the same authoring semantics in Blender and standalone. Godot and Unreal can replay the approved bone motion. A future live version needs the actual material state to respond to a new load.

**Qualification decision.** Require the numbers above in simplified isolated tests, then verify the loaded character. If an alternative solver reproduces the first loading curve but gives 100 N instead of 50 N on return, it fails this material test even if its picture looks acceptable. [Chapter 33](33-solver-decision.md) demonstrates that exact failure for two parallel elements. [Chapter 42](42-continuity.md) makes these experiments part of the plan for replacing MuJoCo.
