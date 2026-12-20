# ActionFigure software and physics audit

The four original reproductions now pass. The full-rate report covers 217 trials and 82,440 accepted solver steps. It checks the six species with and without their props on both stock skeletons and compact support frames. These are bounded tests. Check contact, tracking and actual travel after changing proportions, grip load, stride or lift.

## What to try

Open `Custom/human-prop.af.json` from the Windows archive. In Studio, choose **Muscles → Compare without this pull → Go to peak shift** to see the crest pull's effect. For two drives, turn off the single-pull comparison, run a trial and choose **Review → Capture simulation A**. Change the drive and run B. The graph uses playback samples. The separate **Peak floor force** reading includes every accepted solver interval. Godot reports the peak so far, including any landing hold.

Slip measures horizontal speed of the fastest loaded pad at that step. It excludes toes. It does not measure accumulated sliding distance. In **Video to rig**, the pose correction is the largest distance between the raw and simulated joint positions across playback samples. The solver error compares against the internally planned target after balance and contact adjustments.

## Original reproductions and verified changes

| Case | Previous result | Verified result |
| --- | --- | --- |
| Human support frame at size 0.95 with a 50 g chest fin, offset (0.05, 0, 0.08) m and radius 0.01 m, anatomical pulls, 1.2 kg sword on the fin, guided turning leap | The solver rejected 50 g. At 100 g tracking error reached 966 mm. | The 50 g fin completed 360 ticks with 0.90428 mm tracking error and 0.000416 mm/s slip. The 100 g control reached 0.90430 mm and 0.000418 mm/s. |
| Stock human, guided turn, no sword | 165 mm tracking error and 3.17 m/s pad speed | Less than 0.001 mm tracking error and 0.281 mm/s speed. Tests now require loaded landing, actual heading and travel as well as momentum and work balance. |
| Equal-mass bare support frames, both payload states | Unstable walks or unreachable turns | All 12 five-cycle walks and the straight and turning jumps pass. A separate 264-case sweep of jumps and long turns at lifts from 0.5 to 1.5 reached at most 26.92 mm sampled error and 37.22 mm/s sampled slip. Effective travel can shorten. |
| Guided human walk | The sampled graph peaked at 1.40 body weights, missing the 2.31 peak. | Full-rate peak of 1,701.5 N at tick 175, 0.525 s. All 217 reported peaks matched independent replays. Use `actionfigure-physics human walk --floor-peak` to read the measurement. |

## Remaining boundaries from stress testing

- A 0.12 kg sword on the 50 g fin previously reached 111.55 mm guided tracking error. The compact turning planner now keeps the blade direction relative to the moving grip during balance. At nominal lift the measured errors were 0.91 mm guided and 1.26 mm or less on both unassisted drives.
- Low turns can shorten the distance and extend the preparation and settling time. At half lift and 1.2× stride, the 144 stock and fully populated cases passed at full solver rate. The worst tracking error was 1.884 mm and the worst loaded pad speed was 22.65 mm/s. Across 264 muscle-driven trials with lifts from 0.5 to 1.5 the largest values were 3.554 mm and 13.67 mm/s. The time reserve estimates turning demand from branch mass. Recheck any new mass distribution.
- A sideways push in flight can exceed the available traction. In the 24-jump, maximum-height human test, both prop states recovered from kicks up to ±0.10 m/s. The largest instantaneous pad slip was 0.4203 m/s. At ±0.30 m/s both simulations stopped. Reduce the kick or use the guided drive for that take. These bounds apply to this test sequence only.
- A video can ask for a pose beyond the available reach, friction or muscle capacity. A slower solve can improve tracking but cannot guarantee support. Check the warning, correct misplaced landmarks and reduce influence when necessary. One camera cannot uniquely determine depth or limb twist.

These are synthetic tests of a point-mass and constrained-link model. The anatomical parameters are examples. They have not been validated against measured animal or human biomechanics. The built-in support frames and prop types remain part of each custom design.

## Corrections verified

- For bare human walking, the knee bend planes now follow pelvis yaw when the arm counter-swing is missing. On the 0.95-scale fin case without a prop, peak tracking error fell from 425.64 to 7.51 mm, peak slip from 2.183 m/s to 0.236 mm/s, and toe-only support from 130 ticks to zero. The loaded case reached 2.61 mm and 9.24 mm/s.
- Consecutive vertical jumps could amplify tiny heading errors until an unloaded human lost balance. The stance controller now damps yaw about the centre of mass. All 12 rig and prop combinations completed 33 adjacent jumps without assistance. Humans also completed 132 adjacent jumps at both nominal and maximum lift, with and without the sword.
- The jump planner accounts for mass kept at the ankles, pads and toes when correcting the centre of mass. Twelve heavy-footed straight jumps now pass the target and landing checks.
- Studio retains the intended drive when pruning a limb or moving the payload index. Renamed feet retain the correct left or right contact colour. The A/B tests reconstruct time alignment, peak displacement and joint identity independently.
- Godot retains keyed walks across projects describing the same rig, remembers the in-place export preference in custom takes, fits long branches in both viewports and agrees with Studio and Lab at cycle boundaries. The rig editor rejects unavailable grip points and preserves full precision when browsing joints.
- Blender custom rigs have separate named slots. An 80-joint rig with a prop, an overflow attempt, a grip trace and a saved project round trip exercise the upper bound.

## Reproduce the checks

With the dependencies described in README.md installed, build the native and Studio targets in a Windows x64 developer shell. Run each suite separately on a memory-constrained machine. The optional `AF_LOW_MEMORY=1` environment variable runs the browser checks at three quarters of the usual device pixel density while keeping viewport sizes and assertions unchanged.

```powershell
cmake --preset native
cmake --build --preset native
ctest --preset native --output-on-failure
./build/native/Release/af_rig_physics_tests.exe > build/rig-physics.csv
npm.cmd run build
npm.cmd run check
node --test --test-concurrency=1 tests/*.test.mjs
npm.cmd run test:ui
node scripts/design-examples.mjs
npm.cmd run test:video
node tests/capture-ui.mjs --long
npm.cmd run test:recording-parity
npm.cmd run test:video-parity
python scripts/verify-architecture.py
```

The optional `--long` browser run uses `fixtures/video/LongJump.webm`, the original jump example with two minutes of still footage at the start. It checks tracking beyond the old cutoff, jump selection, physics, GLB export, reopening, ten-second navigation and final hold.

After building the Godot player, run `npm.cmd run test:walk-parity`. See the host READMEs for the Godot project and exported player tests and the Blender background checks. The archive verifier runs against a fresh extraction and requires the live, baked and custom comparison results.

### How to read the native report

The 216 grid cases cover six species, empty or loaded, three movements, three drives and two skeletons. Every compact case uses a 50 g fin and anatomical pulls. The additional required row repeats the guided sword leap with 100 g. Standard cases use the built-in drive without added pulls.

| CSV field | Meaning |
| --- | --- |
| compact | 0 for standard, 1 for a support frame with a fin |
| drive | 0 for guided motors, 1 for unassisted motors, 2 for muscles only |
| species | 0 human, 1 dinosaur, 2 crocodile, 3 cheetah, 4 giraffe, 5 elephant |
| prop | 1 for loaded |
| motion | 0 walk, 1 jump, 2 turning leap |
| grip_kg | Mass of the added branch in kilograms |
| ticks | Number of accepted solver steps |
| tracking_m, slip_m_s, vertical_N | Peak point error, loaded pad speed and vertical ground reaction over the internal steps |

The test reconstructs impulse, angular impulse, kinetic and gravitational energy changes, contact and muscle work. It uses reported motor, rod and integrator work terms to close the discrete balance. It checks the direction of sliding friction, floor forces, rod lengths, actuator selection and agreement with the preview's centre of mass. A small residual checks numerical consistency of those terms. It cannot establish universal stability or biological accuracy.
