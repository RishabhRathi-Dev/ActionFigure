# ActionFigure software and physics audit

The highest remaining motion-quality risk is a guided turning leap with a heavy prop on a very light custom branch. Check foot contact and tracking after changing body proportions. A solver can satisfy its constraints while missing the intended pose.

## What to try

Open `Custom/human-prop.af.json` from the Windows archive. In Studio, choose **Muscles → Compare without this pull → Go to peak shift** to see the crest pull's effect. To compare drives, turn off the single-pull comparison, run a trial and open **Review → Capture simulation A**. Change the drive, run B and inspect the peak. The graph uses playback samples. Its peak can be lower than the peak at the solver's internal step rate.

Use **Muscles only** first for a jump or turn. The guided controller can produce significant slip. The slip value is the horizontal speed of the fastest loaded pad in that step. It excludes toes and does not measure cumulative sliding distance.

## Open findings

| Priority | Reproduction | Observation |
| --- | --- | --- |
| High | Human support frame, size 0.95, add a 50 g fin to the chest with offset (0.05, 0, 0.08) m and radius 0.01 m. Make it the grip, attach the sword, load anatomical pulls and run a guided turning leap. | The rod projection can reject the motion. A 100 g fin completed the same trial but reached 966 mm tracking error. The 50 g fin with muscles only completed with 48 mm peak error. Changing grip mass alone does not ensure a good result. |
| High | Standard human, guided turning leap, no sword. | Peak loaded pad speed reached 3.17 m/s and peak tracking error reached 165 mm. The impulse and friction checks still passed. Guided flights need separate tracking and landing quality criteria. |
| Medium | Distribute mass equally over a bare rig including the feet. | Straight jump planning now converges for all twelve test cases. Some walks become unstable and some full turns exceed leg reach or available balance authority. |
| Medium | Compare the visible floor force graph against the full solver output for the standard guided human walk. | The preview peaked at 1.40 body weights and the full-rate replay at 2.31. Use full-rate data when sizing forces. |

These are synthetic tests of a point-mass and constrained-link model. The anatomical parameters are examples. They have not been validated against measured animal or human biomechanics. The built-in support frames and prop types remain part of each custom design.

## Corrections verified

- For bare human walking, the knee bend planes now follow pelvis yaw when the arm counter-swing is missing. On the 0.95-scale fin case without a prop, peak tracking error fell from 425.64 to 7.51 mm, peak slip from 2.183 m/s to 0.236 mm/s, and toe-only support from 130 ticks to zero. The loaded case reached 2.61 mm and 9.24 mm/s.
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
python scripts/verify-architecture.py
```

After building the Godot player, run `npm.cmd run test:walk-parity`. See the host READMEs for the Godot project and exported player tests and the Blender background checks. The archive verifier runs against a fresh extraction and requires the live, baked and custom comparison results.

### How to read the native report

The 216 required cases cover six species, empty or loaded, three movements, three drives and two skeletons. The additional 50 g guided sword probe reports its outcome separately on standard error. The corresponding required case uses 100 g. Other compact cases use 50 g. All compact cases use anatomical pulls. Standard cases use the built-in drive without added pulls.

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
