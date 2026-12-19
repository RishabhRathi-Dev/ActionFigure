# 67 · Math libraries, numerical contracts and validation

[Master design](README.md) · [C++20 modules](66-cpp-project.md) · [Ownership](68-memory-ownership.md) · [Solver step](46-coupled-step.md) · [Numerical arm fixture](47-arm-step.md)

**Recommended starting point.** Pin [Eigen 5.0.1](https://libeigen.gitlab.io/) as the only external linear algebra dependency for the reference implementation. Keep its headers and configuration private to **af_math**. Use double precision on the CPU first. ActionFigure owns its physics laws, coordinate conventions, planning policy and tests. Eigen supplies operations such as matrix products and factorizations.

This is a dependency recommendation for the selected C++20 design. It is not a performance result. Verify the source archive, platform configuration, redistribution terms and notices when adding it to the build.

## 67.1 Buy small numerical building blocks, own the decisions

| Candidate | Decision | Why |
|---|---|---|
| [Eigen](https://libeigen.gitlab.io/eigen/docs-5.0/group__TutorialLinearAlgebra.html) | Use for the first implementation | Supports the small rigid transforms, dense Jacobians, decompositions and sparse experiments we need |
| [GLM](https://github.com/g-truc/glm) | Optional within a future renderer | A graphics adapter may benefit from shader-like conventions. The solver gains little from a second vector and matrix vocabulary |
| [BLAS](https://netlib.org/blas/) and [LAPACK](https://www.netlib.org/lapack/) | Revisit if a measured large dense workload dominates | Establish a representative matrix size, solve frequency, threading policy and deployment cost before introducing another backend |
| [SuiteSparse](https://github.com/DrTimothyAldenDavis/SuiteSparse) | Evaluate when the actual sparse workload exists | Compare a specific component using the rig's matrix patterns, fill-in, update frequency, platform support and redistribution requirements |
| A custom math library | Limit to product-specific value semantics and proven hot operations | Reimplementing general factorizations would expand verification work without resolving animation constraints |

Keep the initial dependency set small. A renderer used by Studio, a glTF parser and the Godot or Unreal SDK belong to their own adapters. They must not become dependencies of the headless math tests. Use Eigen's [CMake package target](https://libeigen.gitlab.io/eigen/docs-5.0/TopicCMakeGuide.html) only within the configured implementation target.

**What af_math should expose.** Points and directions, rotations, rigid transforms, small spatial quantities, dense block operations and solve requests with explicit size, tolerances, workspace requirements and status. Avoid duplicating Eigen's entire expression system. Return the solution together with relevant evidence, such as rank, residual and numerical failure. A numerical routine cannot decide whether an animator permits a constraint to move.

## 67.2 Choose one representation for physical quantities

| Quantity | Internal convention | Boundary check |
|---|---|---|
| World | Right-handed, +X forward, +Y left, +Z up | Confirm basis, unit scale and determinant on import |
| Mechanical units | Metres, kilograms, seconds, radians. Torque in N·m, impulse in N·s | Preserve quantity, units, frame, point of application and interval |
| Coordinates | Column-vector convention. A local transform maps a child into its parent | Parent world transform composed with the local transform gives child world transform |
| Orientation | Unit quaternion for stored rigid orientation. Three-dimensional tangent increments for small changes | Name x, y, z and w explicitly. Preserve an unwrapped angle for intentional multi-turn motion |
| Time | Rational source frame rate and origin, integer physical tick and declared interval | Support subframes and distinguish display interpolation from integration |
| Precision | Double for reference poses, derivatives, state and solves | Convert at the host boundary when required. Measure resulting pose and contact error |
| Matrices | Explicit row and column counts, layout and strides for every exchanged block | Coordinate convention and memory order are independent choices |

Use one checked import path per host. A reflection reverses the relation between polar vectors and axial vectors. For an orthogonal basis change $B$, transform a direction as $Bv$ and an angular velocity as $\det(B)B\omega$. Transform a rotation by $BRB^\mathsf T$. Apply scale factors separately, including the effect on moment arms and inertia. See [chapter 7](07-game-engines.md) for the derivation and [Rig Designer](54-rig-designer.md) for handling nonuniform scale and shear.

A rotation constructor's argument order can differ from coefficient storage. [Eigen's quaternion reference](https://libeigen.gitlab.io/eigen/docs-5.0/classEigen_1_1Quaternion.html) documents a scalar-first constructor and vector-first internal coefficients. Convert components by meaning. Test a positive quarter turn about each axis, a mirrored coordinate system and a nonzero socket offset. An identity-only test will miss several convention errors.

**Configuration size and velocity size are separate.** A free rigid body represented by translation and a unit quaternion stores seven configuration scalars and has six independent velocity components. A ball joint with a quaternion has four and three. A hinge has one and one. Compile separate offsets and dimensions for configuration, velocity, internal material state and output bones. A constraint Jacobian acting on velocity has one column per velocity coordinate, including any free base. See [chapter 27](27-solver.md).

## 67.3 Select solvers by the actual matrix

| Workload | First approach | Conditions and failure handling |
|---|---|---|
| Small transforms, frame composition, 3D geometry | Fixed-size operations | Validate finite values, frame meaning and normalization. Treat degenerate axes explicitly |
| Two-link arm or crank | Geometric inverse kinematics in af_kinematics, branch preference in af_planning | Check the reachable interval before taking an inverse cosine. A clamped impossible target must remain a reported failure |
| Overdetermined local fit | Column-pivoted QR on the scaled least-squares problem | Check rank and residual. Scale mixed angular and linear errors using meaningful tolerances |
| Rank-deficient or nearly singular fit | Rank-revealing decomposition or SVD for diagnosis and minimum-norm solutions | Expose unresolved directions. Damping can move a protected marker, so remeasure the hard constraint |
| Independent positive-mass system | Cholesky when symmetry and positive definiteness are established | Distinguish a free system with valid inertia from one containing redundant or massless coordinates |
| Equality-constrained system | For small reference cases use a suitable pivoted general solve or null-space reduction | A saddle-point matrix may be indefinite or singular. Report dependence, inconsistent rows and the actual constraint residual |
| Contact and friction | af_simulation owns the active contact logic, admissibility and iteration. af_math solves the selected subproblem | A linear solve alone cannot enforce unilateral support, friction limits or a correct impact transition |
| Large sparse problems | Inspect the actual sparsity pattern and choose a compatible method | Reuse symbolic analysis only when pattern and solver assumptions permit. Recompute numerical factors after coefficient changes |

[Eigen's least-squares documentation](https://libeigen.gitlab.io/eigen/docs-5.0/group__LeastSquares.html) explains the accuracy and speed trade-offs. Forming normal equations squares the spectral condition number for a full-column-rank problem. Avoid an explicit matrix inverse when a factorization and solve suffice. [Eigen's sparse solver table](https://libeigen.gitlab.io/eigen/docs-5.0/group__TopicSparseSystems.html) lists the matrix assumptions of each method.

**Why the distinction matters.** A constrained arm step can produce the block system

$$
\begin{bmatrix}
M & J^\mathsf T \\
J & 0
\end{bmatrix}
\begin{bmatrix}
x \\
\lambda
\end{bmatrix}
=
\begin{bmatrix}
b \\
d
\end{bmatrix}.
$$

Here $M$ is a positive-definite mass or effective matrix in the example, $J$ the active constraint Jacobian, $x$ the motion increment and $\lambda$ the multiplier under this sign convention. Even if $M$ is positive definite, the entire system with a nonzero constraint block is not positive definite. A vector with a zero motion component and a nonzero multiplier component has zero quadratic form. Independent constraint rows and positive-definite $M$ allow a reduced solve involving $JM^{-1}J^\mathsf T$ where application of $M^{-1}$ means solving with the factorization. Redundant rows can still make that reduced matrix singular.

At the shelf in [chapter 47](47-arm-step.md), the solver must check whether the hand separates, sticks or slides. The math library can solve the selected equations. The simulation module tests normal impulse, friction, slip, actuator capacity and the resulting pose. The application decides how to show a rejected take. These responsibilities remain separate if the linear algebra provider changes.

## 67.4 Allocation and interoperability rules

1. **Small fixed blocks stay local.** A fixed-size Eigen matrix stores its coefficients inline. Whether the containing object itself lives on the stack, in a vector or in a heap allocation depends on the owner. Use explicit initialization. Reserve dynamic blocks and factorization work areas during preparation. [Eigen matrix storage](https://libeigen.gitlab.io/eigen/docs-5.0/group__TutorialMatrixClass.html)
2. **Bound the actual solve.** Reserving the input matrix alone cannot guarantee that a factorization is allocation-free. Warm and instrument every enabled matrix shape, including the largest supported contact set. Use bounded workspace or fail preparation if a needed live path cannot meet the contract.
3. **Treat a mapped buffer as a borrow.** Verify scalar type, alignment, lifetime, stride and row order before mapping. An unaligned mapping can handle suitable unaligned data. It does not fix a float-versus-double mismatch or a stale pointer. Prefer a checked copy at host boundaries. [Eigen Map](https://libeigen.gitlab.io/eigen/docs-5.0/group__TutorialMapClass.html)
4. **Keep expressions local.** A deferred matrix expression can retain references to its operands. Materialize persistent results into owned storage before queueing work, releasing scratch or publishing a pose. Check overlapping input and output ranges. [Eigen pitfalls](https://libeigen.gitlab.io/eigen/docs-5.0/TopicPitfalls.html)
5. **Use one configuration per build.** Keep alignment, vectorization and related Eigen definitions consistent. Respect over-alignment in custom arenas. Prevent unexpected nested parallelism in the single-thread reference path. [Eigen container guidance](https://libeigen.gitlab.io/eigen/docs-5.0/group__TopicStlContainers.html) · [Preprocessor directives](https://libeigen.gitlab.io/eigen/docs-5.0/TopicPreprocessorDirectives.html)
6. **Measure allocations twice.** In an assertion-enabled test use Eigen's runtime allocation guard around the warmed step. Also count process or allocator activity for the complete tick, including host glue, diagnostics and destruction. The Eigen guard does not cover every allocation or certify release behaviour.

The reference computation starts single-threaded, with stable constraint ordering and conservative floating-point settings. Record compiler, architecture, numerical policy and solver tolerances. Compare physical residuals and animation events across builds. Bit-for-bit equality between different processors and compiler modes remains unproven.

## 67.5 Numerical acceptance tests

| Fixture | What must be established |
|---|---|
| [Frame 21 in the sampled lift](64-profile-study.md) | Reconstruct the grip near (0.373995, 1.135983) m in the X–Z plane using the rounded track. Compare against the stated reference precision |
| [Crank linkage](64-profile-study.md) | Detect loss of reach beyond 27.28° on the original mount. Recover contact on the explicitly shifted mount. Preserve the plateau boundaries |
| [Joint contributions](15-demand.md) | Check analytic Jacobian columns against symmetric finite differences away from singularities. Test the same point and basis |
| Duplicate hard constraints | Distinguish a redundant row from two incompatible target values. Never label an arbitrary regularized answer exact |
| [Loaded arm and shelf](47-arm-step.md) | Reproduce the reference step, compare impulse and marker error and test step refinement separately |
| [Ground response](62-whole-body-performance.md) | Detect the early support failure and the later feasible pressure span under the stated simplified model |
| [Export](32-baked-animation.md) | Compare root and local poses, contact drift and event times after conversion in Blender, Godot and Unreal |

Measure factorization time, allocation count, workspace high-water mark and worst residual together. Only adopt a faster or lower-precision path when it preserves the approved limits. Document distinct host-owned physics results separately from the reference implementation.
