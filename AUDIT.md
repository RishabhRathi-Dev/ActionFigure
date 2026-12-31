# ActionFigure software and physics audit

The four original reproductions now pass. The full-rate report covers 217 trials and 82,440 accepted solver steps. It checks the six species with and without their props on both stock skeletons and compact support frames. These are bounded tests. Check contact, tracking and actual travel after changing proportions, grip load, stride or lift.

## What to try

Open `Custom/human-prop.af.json` from the Windows archive. In Studio, choose **Muscles → Compare without this pull → Go to peak shift** to see the crest pull's effect. For two drives, turn off the single-pull comparison, run a trial and choose **Review → Capture simulation A**. Change the drive and run B. The graph uses playback samples. The separate **Peak floor force** reading includes every accepted solver interval. Godot reports the peak so far, including any landing hold.

Slip measures horizontal speed of the fastest loaded pad at that step. It excludes toes. It does not measure accumulated sliding distance. In **Video to rig**, the pose correction is the largest distance between the raw and simulated joint positions across playback samples. The solver error compares against the internally planned target after balance and contact adjustments.

## Video motion checks

The [video motion guide](docs/video-mocap.md) explains how to reproduce a turn or grip check in Studio. The measurements below compare the turn and occlusion changes with revision 85ba2c5. They use 30 takes from one private performance at 30 Hz. Results describe these takes and camera angles. They do not establish accuracy on other footage.

### Public Cascadeur comparisons

Two published demonstrations show three movements with the input and the output together. We measured the original screen coordinates by hand and tracked the performer side of each example through the offline Studio browser. The rig on the other side was never an input to the pose fit. A sliver of an adjacent limb occasionally enters the crop edge. The original clocks and duplicate exposures stay in the test. No alignment in time, per-frame rescaling or joint-specific translation is allowed.

- [Mocap Alpha](https://cascadeur.com/help/category/203) gives a [dance sequence](https://cascadeur.com/images/category/2023/05/18/35a1d0e1dd06007e98edb0217da2a956.gif) with both wrists and both ankles visible. Use zero-based frames 55–85, each 70 ms. Select the nearest 30 Hz sample to the centre of each exposure. The guide rig's pelvis is hidden on frame 64, so all methods omit that one pelvis-dependent measurement.
- [AutoPhysics](https://cascadeur.com/storage/main/videos/autophysics_side_convert.mp4) shows the actor beside the green suggestion. Use frames 384–441 at 30 Hz. Measure the near-side shoulder, wrist, knee and ankle against the hip. The final extra playback sample is excluded.
- The same AutoPhysics video at frames 50–92 shows a quick change of support on a rendered mannequin. Studio sees the grey input. A green arm briefly enters the crop. This separate movement was held out until the dance and flip corrections were implemented.

Each column is an average error relative to the visible performer. Distances are percentages of a fixed projected body length for each subject. For the dance, use the median shoulder-midpoint to pelvis length plus the longer projected pelvis-to-ankle reach, taken together per frame. For the flip, sum shoulder to hip, hip to knee and knee to ankle before taking the median. Align starting hips once for overall position and travel. Hip-relative pose removes translation every frame. Frame change compares displacement vectors over one exposure. Angles use the shortest directed-vector difference in the plane. Ankle spread is the mean of the two within-hold RMS distances from each ankle's centre, right frames 55–74 and left 73–85. Smaller spread alone can also mean lost movement.

| Measure | Dance published | Dance Studio | Flip published | Flip Studio |
| --- | ---: | ---: | ---: | ---: |
| Hip-relative pose | 9.08% | 5.43% | 8.64% | 4.59% |
| Overall position | 8.40% | 5.41% | 12.84% | 5.44% |
| Hip travel | 2.97% | 2.13% | 11.39% | 5.11% |
| Frame change | 4.23% | 2.32% | 3.73% | 2.74% |
| Limb direction for dance, torso for flip | 13.58° | 7.28° | 10.33° | 4.27° |
| Planted ankle spread | 2.34% | 1.20% | — | — |

The eleven whole-shot checks and the following three flip checks passed on the original projections. The dance values above use frozen detector observations for repeatability. A separate fresh browser scan measured 0.84% planted ankle spread and 2.06% hip travel. The same movements were used during development. They serve as regression tests.

| Flip detail | Published | Studio before this pass | Studio now |
| --- | ---: | ---: | ---: |
| Overall position in flight, frames 402–417 | 10.33% | 11.51% | 8.25% |
| Overall position in the tuck, frames 409–415 | 9.48% | 12.55% | 9.01% |
| Absolute projected knee angle error in the tuck | 18.35° | 7.21° | 4.31° |

The two position windows share the original whole-shot scale and initial hip. The directed torso still trails the first of the repeated images by about 22° at frame 412. The landing ankle is about 28 pixels behind the performer at frame 418. The actor lands on a raised mat while the published figure uses a flat floor. The smaller and reflected encodes measured 8.27% and 7.71% in flight, 9.28% and 8.63% during the tuck. First touch stayed at sample 34 in all three Human flips.

The tuck margin is sensitive to annotation error. In 1,000 seeded trials we perturbed each marked performer coordinate independently within ±10 pixels and recalculated the scales. Studio retained the lower flight error in 852 trials, the lower tuck error in 578 and the lower knee angle error in all 1,000. These are sensitivity counts. Missing matched 3D tracks, force data and armed examples limit what this comparison can establish.

The knee fit uses the existing loaded angular momentum and torque checks and leaves the thigh and torso directions alone. Ground corrections require compatible heel motion and measured late-flight pelvis travel. All 72 flip trials preserved clearance and the prop axis, with worst gravity residual below 0.00045 m/s². In the twelve raised landings, nearby samples outside the impulse cone fell from 23 to 16. Across all 72 trials they fell from 154 to 147. Most large animals use longer flat-floor flights. A local knee second difference rose by 35 mm while the overall peak stayed unchanged.

In the three dance encodes the largest step of a grounded paw fell from 371 to 241 mm on the edited Elephant. In 960 paired body-mode replays of the action takes and sports clips, the foretoe rotation pass alone reduced 109 grounded steps, including 24 in turns. It checks both the toe and pad after rounding, and compensates the loaded limb without moving the body. The edited Elephant in take 27 still moves 210 mm with its prop. The edited Crocodile in take 24 moves 217 mm. Both remain visible in playback.

#### Quick change of support

The first pass missed the hop completely. Studio now detects a change of support even when the torso barely rises. The table uses 43 exposures at 30 Hz. Each subject has its own fixed opening shoulder-to-floor scale and a baseline for each foot. In the images the lower silhouette approximates the sole. In Studio the lower of the pad and toe represents it. The threshold is 2.2% of the scale, about ten pixels on the source. Shoulder rise is measured at the source's peak simultaneous clearance. The automated test compares timing within one sample, peak clearance, torso movement, the height and time of both foot peaks, and the continuity of the flight.

| Observed movement | Grey input | Green suggestion | Studio |
| --- | ---: | ---: | ---: |
| Both feet above threshold | 74–80 | 73–82 | 75–80 |
| Peak simultaneous clearance | 8.86% | 22.08% | 12.23% |
| Shoulder rise at frame 77 | 2.33% | 14.86% | 3.30% |
| Right / left foot peak frames | 71 / 83 | 74 / 80 | 72 / 84 |
| Right / left foot peak heights | 19.81% / 25.41% | 25.48% / 30.36% | 23.24% / 22.35% |

At thresholds of 1% and 4%, grey spans 73–82 and 75–79. Studio spans 75–80 and 76–80. These projected measurements cannot establish actual floor contact. The original movement and its suggestion differ. This is a source fidelity check on an animated mannequin. After the fix it also serves as a regression case.

All 24 target variants cleared the ground. The two longest animals needed a one-sample extension to satisfy friction. The solver translates the loaded body without changing its internal pose. Peak gravity residual was under 0.0002 m/s². The summed squared foot and knee accelerations dropped about 49% and 53% respectively. Some individual arrival accelerations increased, including the sword tip.

#### Reproduce the comparison

To reproduce in a source checkout, obtain both original public files linked above, use Python 3.11+ with Pillow, OpenCV and imageio-ffmpeg, and run the following after installing Studio's build dependencies. The crop tool verifies both original SHA-256 hashes before scoring. Keep the local media under build. The scorer uses the saved unarmed Human browser result. All 24 stock, edited and prop variants per movement must also pass the geometry and file checks. No public example video is redistributed.

```powershell
python scripts/prepare-cascadeur.py build/reference.gif build/autophysics.mp4
npm run build
npm run test:video:examples
```

### Two independent serve failures

Compared with fd6f3d1 on 30 action takes and ten unrelated recordings, all six stock skeletons and six edited variants with and without props, 960 pairs and 177,384 poses. Only two tennis clips changed. All 1,680 private action exports passed replay checks.

- In the second serve, measured across 3,260 continuously grounded foot and toe edges in the 24 affected windows, summed horizontal travel fell from 105.32 to 67.68 m. At sample 291 the unarmed Human toe step fell from 504 to 77 mm, Dinosaur 765 to 134, Crocodile 198 to 105, Cheetah 400 to 153, Giraffe 1,136 to 515 and Elephant 1,059 to 372. Worst remaining step in these windows was 652 mm on an edited Giraffe. No grounded step increased by more than 0.5 µm. The knee adjustment changed screen-plane position by up to 53 mm on stock Human and 148 mm overall. Other projected joints and grip axes stayed fixed. Total squared acceleration of root and mass centre fell by 33.7% and 12.2%. Individual intervals can still accelerate more.
- In the first serve all 24 variants now leave the ground at samples 218–248 between supports 217 and 249. Visual review places departure a few samples later. Maximum sideways change was 7.6 mm. Estimated depth changed by up to 1.64 m on a large edited animal. The mass-centre fit reduced squared acceleration residual by 86.7%. Minimum interior pad and prop-tip clearance measured 13 and 27 mm respectively. This test uses automatic marks and default smoothing. With smoothing at zero the Human serve can still stay grounded. The slower effective gravity describes the recording clock.

### Foot travel through turns

Each group used all 30 takes on six stock and six edited skeletons. The edits included renamed and pruned branches, a change of scale and a new prop socket. The 720 paired comparisons cover unarmed and automatically aimed props. The measured quantity is mean horizontal speed of a low foot during a turn, in mm/s. It differs from the maximum loaded slip reported by the physics monitor.

| Stock rig | Unarmed, previous → current | Tracked prop, previous → current |
| --- | ---: | ---: |
| Human | 69 → 55 | 69 → 55 |
| Dinosaur | 97 → 72 | 97 → 73 |
| Crocodile | 489 → 417 | 489 → 417 |
| Cheetah | 177 → 132 | 178 → 133 |
| Giraffe | 281 → 227 | 285 → 229 |
| Elephant | 518 → 407 | 527 → 412 |

Use adjacent samples where hip heading changes by more than three degrees and the source ankle stays in frame with confidence at least 0.65 and apparent speed below 0.1 image heights per second. In the uncorrected pose the pad or toe must be below 2% of the leg span at both samples. Require the same low point test at 1% after correction in both versions. The front paw test uses the opposite ankle. This includes real toe pivots and excludes recovery steps. Mean speed for this selection fell about 20% across the four combinations of rig group and prop. Individual contacts still slide. Including the raised steps reduces the apparent benefit, especially on the crocodile.

The source reconstruction stayed unchanged. The largest change in root position was below 0.020 mm. Joint positions outside the fitted legs changed by less than 0.25 mm on these 720 replays. The close-elbow check limits some approaches during a pivot. It cannot guarantee collision-free limbs.

### Weapon direction

For two scans, compare the human prop axis against the same 320 sampled screen directions. An error over 90 degrees counts as the wrong end. Exclude manually guided exports. The two scans went from 24 and 23 wrong ends to 22 each. Mean errors fell from 19.81° to 19.10° and from 19.90° to 19.42°. On the first scan 18 stock crocodile projections were too short to score. Of the remaining 302, 21 exceeded 90 degrees. A screen angle cannot verify depth.

Separately hide 9, 15 or 21 consecutive samples centred at each reference. Remove either shaft evidence alone or both arms and shaft. The 3,840 masked comparisons went from 1,105 to 1,064 wrong ends with no new threshold crossings. Only three of those 41 improvements came from the 21-sample gaps. Long occlusions, a second weapon and a handle pointing into the camera remain difficult. Use the original video to review motion between measured frames.

### Export and regression coverage

- The 1,320 automatic and unarmed full-body cases include rig grip, video tracking and the quadruped Follow arms alternative. A separate 360 use direction marks. The saved Studio tracks reopened and produced identical GLB bytes. Godot checked all 1,680 clips. Blender parsed all clips and imported 192 into scenes.
- A further 3,240 cases cover Upper body and both marker views. The marker tests use projected arm points from the same takes. They check transfer and export with known observations.
- Run `npm run build` and `npm test` for the automated suite. Focused regressions live in `tests/video-transfer.test.mjs` and `tests/video-weapon.test.mjs`. They include visible steps, contact gaps, crossovers, sparse turns, reverse grip and exact half-turns. The private video, annotations and exported clips are excluded from the repository.

## Side-view walking

A private 11.88 s tracking shot produced 358 full-body samples. The far elbow and wrist never reached 0.55 visibility. With recovery off, the far wrist stayed nearly still at the start. Studio reported an estimated left arm on all 358 samples with recovery on. In the stock human export with physics enabled, the following checks gave the same result with and without the rig prop.

| Measurement | Recovery off | Recovery on |
| --- | ---: | ---: |
| Left wrist horizontal range relative to the shoulder | 324 mm | 550 mm |
| Right wrist horizontal range relative to the shoulder | 608 mm | 608 mm |
| Correlation of left and right wrist offsets | −0.695 | −0.952 |
| Samples with left foot raised | 169 | 133 |
| Samples with right foot raised | 106 | 124 |

Ranges use the 5th to 95th percentile. A raised foot has both pad and toe above 2.5% of leg length. These measurements check alternating motion and clearance. They cannot establish the actual pose of an occluded limb or real travel under a moving camera. Rebuilding 1,320 exports from the separate 30-take action recording produced identical bytes to the previous version.

## More camera views and a fresh action scan

The [Pose2Sim single-person sample](https://github.com/perfanalytics/pose2sim/tree/main/Pose2Sim/Demo_SinglePerson/videos) provides four views of the same kick. The [Sports2D demo](https://github.com/davidpagnon/Sports2D/tree/main/Sports2D/Demo) includes two people, a moving foreground walker and a partly obscured performer. Both ran in offline Studio at 30 samples per second. No side-walk assistance triggered on these clips.

| Check | Earlier fit | Revised fit |
| --- | ---: | ---: |
| Camera 2 shoulder-to-wrist 95th percentile error | 44.90° | 28.04° |
| Camera 2 hip-to-ankle 95th percentile error | 9.71° | 3.79° |
| Camera 1 hip-to-ankle 95th percentile error | 2.13° | 2.38° |
| Sports2D shoulder-to-wrist 95th percentile error | 37.69° | 26.60° |
| Sports2D hip-to-ankle 95th percentile error | 15.07° | 10.27° |

These are 2D directions from the visible raw landmark pairs to the exported pose. Each frame uses the lower combined error of the two possible side assignments, so exchanging the labels alone cannot improve this measurement. This checks projected motion, not anatomical handedness or 3D accuracy. In camera 2, 75 of 256 short trims retained matching side corrections and the remaining 181 abstained. Extremely fast spins at low sample rates can still mimic a label exchange.

A new 30 Hz scan of the private action video gave 3,776 samples and the same 29 boundaries. All 30 previews played. The optional weapon tracker observed 2,488 shaft directions. Of 320 manually checked directions, 245 were within 20° and 22 differed by over 90°. Overlapping weapons, deep crouches with a hidden foot, camera motion and long occlusions remain reasons to inspect a take before export. A trial change that helped one reference while worsening a nearby pose was excluded.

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

## Camera travel and weapon tracking review

An offline regression used the original 358-sample side walk and the 3,776-sample, 30-take action video. No private frames or shot-specific directions are included in Studio. These measurements test motion preservation and physical consistency. No paired output from a commercial animation editor was available to establish equivalence.

| Human measurement | Previous | Automatic | With reviewed direction marks |
| --- | ---: | ---: | ---: |
| Mean horizontal foot speed across 349 walking stance intervals | 1.56 m/s | 0.055 m/s | — |
| Mean absolute weapon heading error at 320 visible labels | 19.42° | 18.43° | 10.47° |
| Projected errors over 90° | 22 | 19 | 2 |
| Projected errors within 20° | 245 | 244 | 265 |

The stance intervals came from the original landmarks, independent of the new lock decisions. Contact can roll between the heel and toe, so these intervals include motion even with the sole grounded. The tracking shot covered about 18.08 target metres. This uses rig scale and estimates lateral travel only. All 120 runs of five public controls (four kick views and an outdoor clip) retained their original joint positions in the camera-motion check. The side-walk comparison covers six templates and six edited variants, with and without props.

The 67 optional marks include measurements from the scored footage and additional directions in surrounding frames. This column describes an artist-assisted correction on the same material. The two remaining disagreements at 108.967 and 113.333 seconds involve an obscured right-hand weapon and a visible second weapon. Both labels remain in the score. A matching projected angle cannot verify wrist position, depth, release timing or grip. The wrist remains low during part of the behind-the-back movement in take 18. In take 16 the rear knee is hidden and the ankle leaves the picture.

Across 720 tracked-weapon playbacks with and without the reviewed marks, 89,904 within-shot angular steps stayed within 16.0001 rad/s before floor correction. The final clearance solve trades angular speed against avoiding ground penetration. The worst post-contact step was 39.59° on the stock crocodile. Three downward marks at its ground-level socket lost their visible projection. Retargeted distance and the velocity of a long limb can be much greater than those of the human performer. The angular target does not limit socket velocity.

Focused regressions are in `tests/video-travel.test.mjs`, `tests/video-profile.test.mjs`, `tests/video-weapon-crossing.test.mjs`, `tests/video-aim.test.mjs`, `tests/video-motion.test.mjs` and `tests/capture-ui.mjs`. The last suite covers take settings, following the rig, saving, clearing and loading directions.

## Long-rig body turns

The moving-camera control check above isolates camera recovery. In a separate pass, the reach-aware turn fit changed 16 of 24 outdoor sports runs, with maximum RMS rotation change 0.95°. All 24 walk runs and 80 of 96 kick runs stayed unchanged. The other 16 runs came from the second kick camera, with a maximum RMS rotation change of 0.67° and no new airborne frames. The turn fit does not use the weapon labels.

On the 360 tracked action transfers, peak elephant grip speed fell from 56.24 to 40.43 m/s and the giraffe from 40.74 to 32.37 m/s. The stock elephant's peak chest deviation was 26.6°, with 1.06° at the 95th percentile. The largest change at a long endpoint was 2.20 m. Grounded contact decisions were preserved, but 11 measured intervals rose above 1% of leg height. The 95th percentile of front-foot slip rose from 1.343 to 1.353 m/s on the elephant and from 0.661 to 0.712 m/s on the giraffe. Root differences were below 4.5 micrometres. This limits retargeting artifacts, with no guarantee of biomechanically realistic speed. Compare the same take with **Ease fast body turns** off. Regressions cover unwrapped full turns, shot-local headings, sparse footage and crossed shoulder labels in `tests/video-turn.test.mjs`.

## Wrist, weapon and planted-foot review after phase 137

The 125.83 s action clip has 3,776 samples at 30 Hz. The same 29 boundaries yield 30 takes. Each take was solved on the human, dinosaur, crocodile, cheetah, giraffe and elephant plus an edited version of each. Both test banks below were used during development. Treat the measurements as regression results on this video. They do not predict accuracy on unseen recordings or establish parity with a commercial editor.

| Projected human weapon direction | Before phase 134 | Automatic | With 67 reviewed marks |
| --- | ---: | ---: | ---: |
| Mean absolute difference on 320 labels | 18.43° | 10.37° | 9.66° |
| At most 20° | 244 | 268 | 270 |
| Over 90° | 19 | 2 | 2 |

The two remaining disagreements are zero-based samples 3269 and 3400. In take 27 the right hand disappears behind the body and in take 28 the tip leaves the image. The visible shaft belongs to the other hand in both cases. The original labels remain in the denominator. Switching weapon identity can make the direction score better while losing the intended action. These are individual samples, so the count does not describe every reversal in the movie. A separate check against the 45 additional difficult directions in the marks file went from 16 over 90° to zero automatically, with mean error 74.48° to 17.29°. No marks were loaded in the automatic runs. The assisted run includes marks on the scored footage.

- At samples 2130–2133 in take 18, the projected wrist differed from the reviewer’s estimated centre by 105, 103, 128 and 135 px before and 13, 5, 1 and 11 px after, on a 1280 × 720 image. These reference centres have about 17–20 px uncertainty. Only the visible part of the crossing is measurable. Elbow bend stayed between 20° and 87° in the recovered interval. The right hand remained at least 16 cm from the estimated spine through the rear pass. Two earlier wrist controls still differ by 54 and 63 px.
- In take 20 the visible length of the projected shaft at samples 2357–2359 recovered from 31–42% of the full length to 74–75%. Sample 2356 remains near 29% because the projected direction reverses suddenly. A nearly end-on shaft has an unreliable screen bearing. For the stock crocodile only 302 of the 320 automatic directions are projectable. Two of those differed by over 90°.
- The motion cue stores a bounded window of up to 21 grayscale exposures and one scratch plane per scan. The saved observations contain directions, confidence information and the sampling interval. Tests cover panning backgrounds, short projections, current and late cuts, manual directions, changes to the grip, opposite grips and competing moving lines. The floor-clearance search now gives a feasible 16 rad/s path priority when one exists. Small post-contact changes remain possible.

### Tight turns under physics correction

For the matched contact comparison, each of 12 rigs was run with no prop and with video tracking. That gives 720 takes and 90,624 poses. The held-foot comparison retained 50,925 low quadruped support intervals. Summed pad travel across repeated test runs fell from 194.48 m to 161.73 m. Biped pad travel stayed at 8.93 m. A separate side-view walking check covered 24 runs. The four kick views and a sports clip were checked on the same 24 combinations for floor clearance, flight and link length.

The table uses only confirmed forepaw holds in turns above 3° per frame with a quiet, visible source ankle. Speeds are in m/s across stock and custom rigs with and without props. The human ankle guides a quadruped’s inferred step, so it cannot provide ground truth for the animal.

| Rig | Matched intervals | Mean before | Mean after | 95th percentile before | 95th percentile after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Crocodile | 948 | 1.176 | 1.086 | 3.981 | 3.923 |
| Cheetah | 1,348 | 0.221 | 0.160 | 0.849 | 0.543 |
| Giraffe | 1,596 | 0.305 | 0.212 | 1.626 | 0.988 |
| Elephant | 1,424 | 0.766 | 0.579 | 3.215 | 2.470 |
| All | 5,316 | 0.562 | 0.453 | 2.588 | 2.238 |

Of those intervals, 2,034 improved by over 0.05 m/s and 226 worsened by over 0.05 m/s. The number above 1 m/s fell from 879 to 673. The peak fell from 9.33 to 7.59 m/s. The accepted fit keeps the shoulder trajectory and original contact timing. Some holds cannot stay stationary within the available leg reach. In a separate 176-case pivot stress test, three cases needed the original fit. The action and side-walk comparisons needed no retries.

After ankle flexion, a small horizontal sweep rotates both lower links together. The extra rotation is limited to 0.1 rad and 1.8 rad/s. It preserves the ankle bend, heights and toe heading. An independent check on the 480 quadruped cases found no increase in travel from this sweep on 23,613 held pad intervals or 24,097 protected toe intervals, including toes within 0.5 mm of the floor at both samples. This check isolates the extra rotation before native contact forces. A separate 5,200-case check varied the sample rate, toe pitch and heading.

Takes 6, 19 and 27 still show rapid sliding on long bodies with short forelegs. Moving just one lift earlier can leave too little support. In a stock crocodile trial the earlier lift added 16 samples with both forepaws in the air and increased travel on the original holds from 7.69 to 8.03 m. That change was rejected. Review these poses at quarter speed from the side as well as the source view. The next contact comparison should preserve the measured performance and evaluate front and rear foot timing together, including the original hold intervals.

The private review package separates 1,320 unarmed, rig grip, tracked and alternate foreleg runs from 360 with direction marks. All 1,680 saved recordings reopened and regenerated identical GLB bytes, spanning 211,456 poses. Visual review sampled each take. It did not grade every pose on every rig. Private recordings, reference angles and local players stay out of the public build.

## Turns and equipment after phases 138–141

Compared with 8d4278d, the 30 original action takes produced 1,320 automatic runs and 360 with optional direction marks. The grid covers six templates and six renamed, resized custom rigs. It includes unarmed, default grip, tracked grip and alternate foreleg transfers where applicable. All 1,680 recordings reopened, validated and regenerated identical GLB bytes. Godot checked every export. Blender parsed all 1,680 and imported 328 cases. The same handoff was tested on the side walk and four additional kick views and outdoor footage for length, clearance and contact changes.

### Visible rotation and residual sliding

The 320 original projected human directions went from 10.37° mean absolute error and two discrepancies over 90° to 9.87° and one. At sample 3269 in take 27 the other hand's pole is visible while the primary blade is hidden. The original reference was retained. A near-vertical projection in depth, a crop and a close overlap are estimates even when the angle agrees. The crocodile can flatten the projection to clear the floor when its socket is too low.

Independent visual checks on selected visible samples showed 33.9° to 3.2° on take 27 (85 samples) and 12.6° to 5.4° on take 28 (37 samples). None of these current samples differed by more than 45°. Four blurry samples on take 28 averaged 25°. These checks overlap earlier reference angles and informed development. They cannot certify the hidden intervals or the original 3D trajectory.

The table follows the same forepad through confirmed turn intervals on the four quadrupeds, stock and custom with and without tracked props. Distances sum repeated runs. Speeds measure horizontal motion of the supported pad on the ground. Rounding can affect totals.

| Take | Intervals | Path before | Path after | 95th percentile before | 95th percentile after |
|---|---:|---:|---:|---:|---:|
| 6 | 360 | 10.63 m | 7.93 m | 3.36 m/s | 2.62 m/s |
| 19 | 556 | 9.01 m | 7.37 m | 2.04 m/s | 1.20 m/s |
| 27 | 164 | 5.99 m | 5.28 m | 5.26 m/s | 4.58 m/s |
| All 30 | 5,316 | 80.19 m | 69.53 m | 2.24 m/s | 1.89 m/s |

Across all takes 568 matched forepad speeds fell by over 0.05 m/s and 60 increased by over that amount. A separate check of low forefeet found roughly 5.4% more travel across touchdown and release. On take 27 the custom tracked crocodile still travels 599 mm at the toe over five rapid pivot intervals, down from 726 mm. At that extension holding the entire foot still conflicts with the shoulder trajectory and available reach. The source toes are cropped on part of take 19. Check the release and projected support, especially when the feet go out of view.

## Independent video controls

### Studio playback and export from fresh scans

Studio scanned ten public clips at 30 samples per second and played the tracked Human with physics. The test waited for the real recording dialog, scrubbed the paired source to both endpoints, downloaded the browser's AFVIDEO and checked it against a separate solve. It replayed those same observations with each stock and resized, renamed rig with and without props. All 240 recordings (86,760 poses) reopened and rebuilt identical, valid GLBs. Largest link error was 1.19 micrometres. Browser and Node differed by less than 3 × 10⁻¹⁶ in any pose component on this run.

With **Trim to performer** on, the playback ranges in original sample numbers were Golf A 0–203, Golf B 0–191, Golf C 0–313, baseball 0–291 and paddleboarding 143–682. The remaining five kept their entire length. Golf B and baseball exclude short fragments on the other side of a cut. Trimming left a 101-sample gap inside the outdoor tennis clip. That section is estimated.

Fresh automatic Human runs covered 266 of 267 independent marks. The mean absolute bearing error fell from 53.83° to 35.50°. The count within 20° rose from 106 to 145, and the count within the individual visual tolerances rose from 72 to 99. No scored direction projected to less than 5% of shaft length. Errors above 90° fell from 66 to 39. These are marked frames, some adjacent, rather than distinct reversal events.

| Previously difficult shot | Earlier marks over 90° | Current |
| --- | ---: | ---: |
| Baseball | 17 | 10 |
| Paddleboarding | 11 | 0 |
| Tennis C | 11 | 6 |
| Tennis E | 9 | 5 |

The other six shots had 18 remaining errors above 90°. Training or tuning against these known shots makes them regression evidence. In the private 30-take action scan, the unassisted direction marks still had one disagreement above 90° out of 320. At sample 3269 the right-hand blade is hidden while a second pole is visible. The reference was kept unchanged. The shaft continues through the gap, so this disagreement cannot establish a physical reversal.

The [public benchmark](fixtures/video/bearings.json) stores the source URLs, SHA-256 fingerprints, sample clocks and independent marks. Only the offline test reads this file. Exact matches automatically report coverage, projection and accuracy warnings in the corpus command below. Unknown files get playback and physical checks only. Warnings highlight changes relative to the fixed observations. They do not certify visual quality. Keep new evaluation footage separate from these repeatable regression cases.

### Fixed observations at revision 7982001

Used 30 Hz offline Studio observations, full body, camera motion on Auto and physics enabled. Scanned the full clips, then excluded leading or trailing samples without a detected performer. Kept internal gaps and original time indices. Each source generated 24 runs using every stock and edited rig, with either no prop or the automatic tracker. All 240 recordings (86,976 poses) reopened and regenerated valid GLBs. Worst link length error was below 1.2 micrometres. The earlier build rejected ten human cases, including moving-camera crops and a person leaving the frame. A long gap still has no observable motion inside it. Treat filled samples as inferred.

A separate reviewer marked equipment directions from the original frames before seeing predictions. The first two marked clips became diagnostic examples. On the next five, 55 of 158 directions initially missed by over 90°. After review, these also became development footage. A further golf recording was checked for playback only. These eight clips were kept separate from the original action sequence. The last two clips below were held back for a new blind comparison. No reference directions were supplied to the tracker. The table uses stock Human with automatic tracking and no hand marks. The kit on the target rig can differ from the implement on screen.

| Source | Scored / marked | Mean absolute error | Over 90° |
|---|---:|---:|---:|
| [Golf A, test3](https://github.com/realcryptopunk/golfdb) | 19 / 19 | 20.6° | 1 |
| [Golf B, test4](https://github.com/realcryptopunk/golfdb) | No marks | — | — |
| [Tennis A, khanh](https://github.com/khanhvu0/form-analyzer) | 16 / 16 | 14.9° | 0 |
| [Tennis B, quan](https://github.com/khanhvu0/form-analyzer) | 29 / 29 | 41.2° | 6 |
| [Golf, down the line](https://github.com/HeleenaRobert/golf-swing-analysis) | 23 / 23 | 15.9° | 1 |
| [Golf C, test8](https://github.com/realcryptopunk/golfdb) | 32 / 32 | 54.2° | 9 |
| [Tennis player serving](https://mixkit.co/free-stock-video/tennis-player-serving-873/) | 29 / 29 | 73.2° | 11 |
| [Tennis on an outdoor court](https://mixkit.co/free-stock-video/tennis-players-at-an-outdoor-court-869/) | 45 / 45 | 62.2° | 9 |
| [Baseball, blind](https://mixkit.co/free-stock-video/baseball-batter-871/) | 43 / 43 | 77.0° | 17 |
| [Paddleboarding, blind](https://mixkit.co/free-stock-video/paddleboarder-1166/) | 30 / 31 | 67.2° | 11 |

The two final clips had 28 discrepancies over 90° among 73 scored directions. The athlete was undetected at one early paddle mark. The bat was scored only while held. Near-axis reversals, actual release, a second hand, distant silhouettes and a moving platform are difficult. An angle discrepancy compares a sample with a visual bearing. It does not count distinct flip events. Nearby samples can show the same exposure. These clips do not provide motion-capture ground truth or a matched comparison with Cascadeur. On the side-view golf swing the median separation of the human hand centres was about 474 mm, mostly in estimated depth. Improving the shaft angle alone does not close the grip.

To repeat the playback checks, build Studio, install desktop Chrome and run `npm run test:video:corpus -- "path/to/clip.mp4" "another.webm"`. The command opens local files in offline Chrome. It checks finite values, body and prop clearance, link lengths, recording round-trips, GLB validation and identical rebakes. It reports the first and last included source samples. Visual scoring requires independent annotations. Keep new blind sources separate when comparing revisions. No videos, private landmarks or recordings are bundled with the public app.


## Contact and flight correction after phase 145

This comparison uses the previous release `a1b3ecc` as the control. Cascadeur describes [whole-body correction](https://cascadeur.com/help/category/200), [identifying support points](https://cascadeur.com/help/tools/physics_tools/autophysics/fulcrum_points) and [smoothing angular momentum while preserving endpoint poses](https://cascadeur.com/help/category/198). ActionFigure already solved floor contacts, limited foot reach and exposed an original-pose overlay. The additional fits below are independent implementations in the same video physics pass. There is no matched Cascadeur export in this test.

- Contact intervals require image evidence and solved contact geometry. Follow the quieter end of each planted sole during a pivot. Try a bounded, tapered correction on a separate leg chain. Check link motion, pad and toe travel, and the frames outside each hold before copying back a result. Keep fixed sockets, branch attachments, edits, flight boundaries and observed shuffles.
- For supported flights, measure the whole-body centre of mass using the native solver's particles, including a load at half prop length. Fit towards the gravity arc at 9.81 m/s² on the actual sample clock. Bound the change in launch and landing velocity and the estimated friction demand. A cubic distributes the two edge adjustments through the flight. Accept a translation only if it improves both the trajectory and the free-flight acceleration. Planar markers retain their chosen horizontal motion. Upper-body footage supplies no measured jump.
- For full-body flight, estimate angular momentum about the translating centre of mass. Solve small rotations using interval inertia with both endpoints fixed. Limit changes using angular speed, body size and distance to the furthest point including the prop tip. Verify a reduction in angular momentum variance on the final stored coordinates. Keep a tracked prop's direction in world space. This models the prop as a point mass, without rotational inertia around its own centre.

### Paired observations

The 30 action takes and ten independent clips used the same landmark banks, six stock and six edited bodies, with and without tracked props. The 960 pairs cover 177,384 poses. Grounded means the point is within 0.5 mm of the floor. Each pad and toe counts separately. Measured travel includes intentional motion. A low moving foot can be a shuffle or pivot.

| Check | Previous | Current |
| --- | ---: | ---: |
| Mean of 48 per-flight centre-of-mass RMS distances from the ballistic arc | 149.4 mm | 87.1 mm |
| Mean free-flight acceleration residual | 39.22 m/s² | 20.89 m/s² |
| RMS speed of the velocity change at launch | 1.556 m/s | 1.457 m/s |
| RMS speed of the velocity change at landing | 2.591 m/s | 2.197 m/s |
| Grounded pad and toe travel over 468,475 intervals | 8,145.93 m | 8,137.52 m |
| Joint RMS distance from reconstructed poses before physics | 56.19 mm | 56.51 mm |

All 48 jumps came from two filmed actions, takes 12 and 13. The variants differed by rig and load. All reduced angular momentum variation. No tracked direction or airborne sample classification changed. The greatest added grounded travel per interval was 0.394 mm. An earlier fit worsened 225 quiet intervals beyond 4 mm each. Another added eight launch friction violations. Both were rejected. The final sample-based impulse check found no new violations. It cannot establish the true force on a hidden foot.

The change to difficult turns was small. On matched quad forepaw intervals for takes 6, 19 and 27, travel changed from 7.853 to 7.832 m, 7.412 to 7.388 m and 5.272 to 5.270 m. The 95th percentile did not improve. On the independent clips, a separate six-frame ankle, heel and toe visibility and stillness check gave 73,494 eligible intervals over eight clips. Travel changed from 387.555 to 385.093 m. Tennis C and baseball had no qualifying intervals. Image stillness can be misleading on a moving surface.

The largest remaining jump RMS was 300 mm on the edited giraffe in take 13. Its landing is outside the image. The two-handed human grasp remains approximate. A large depth jump on the tennis B serve and a sliding forepaw in take 16 still need attention. Directional equipment errors in the independent controls remain relevant. A more ballistic trajectory alone cannot recover unobserved equipment or prove an animation matches the performer.

### Repeat the release comparison

Use two physics-corrected, single-shot `.afvideo` recordings with identical pre-physics poses, rig, duration and sample grid. Run `node scripts/compare-video-physics.mjs previous.afvideo current.afvideo` after building Studio. Matching directories also work. The release check compares grounded travel and flight paths against the same baseline frames. It fails on changed supported frames, more than 0.5 mm extra travel on an individual grounded edge, or an increased arc RMS above the rounding tolerance. Recordings do not contain the original images or cut list, so review against the video separately.

The expanded action export check covered 1,680 recording pairs, including fixed grips, arm-led forelegs and reviewed prop marks. All 211,456 poses reopened and rebaked identically. GLB validation had zero errors or warnings. All 112 jump variants improved, with mean RMS 149.53 → 87.64 mm. The maximum increase over 456,981 grounded edges was 0.384 mm. No support frames changed. These counts overlap the smaller experiment above.

## Estimated depth on a returning motion after phase 146

A serve in the independent tennis B video exposed a sudden change between two reconstructed foot holds. During a portion with very little visible shoe movement, the depth estimate moved the root about two metres. Joining the holds unconditionally reduced the largest single jump but moved sliding to neighbouring frames. A further knee adjustment changed the projected pose. Neither trial was adopted.

When depth estimation is active, physics now looks for an outward and return movement with the same observed support throughout. The ankle and toe must each stay within the contact planner's 2.3% image-height radius of their starting position, including the frames between holds. This excludes a slow-motion airborne serve and an athlete travelling on a paddleboard that initially passed the velocity check. Cuts, manual edits, estimated camera travel and unsupported keys reject the pair.

The adjustment is a common shift in depth. Opposite changes cancel over the interval. The limit at each step uses the root and all grounded endpoints. The fit rechecks the actual stored samples and requires a lower sum of squared depth accelerations for both the root and the centre of mass. A timestamp warning identifies a remaining large depth step between measured holds. It leaves the clip available to inspect and export.

Compared with `0435bf7`, 19 of the 960 paired runs changed, all on tennis B. Across 468,475 grounded pad and toe intervals, travel changed from 8,137.52 to 8,130.59 m. No interval worsened by more than 0.5 mm. All 19 had lower root acceleration energy. Across the ten fresh public scans, the independent stillness check measured 385.093 → 381.592 m. The raw screen coordinates and tracked prop directions stayed unchanged. The action sequences already corrected in phase 145 did not trigger this adjustment.

In tennis B, the stock Human toe travelled 2.236 → 1.890 m over frames 285–328. The single jump in depth at 9.70 seconds still measures about 504 mm, down from 526 mm. The edited giraffe still has a 1.276 m step. In tennis A the original automatic flight detector missed a slow-motion serve. Rejecting an incorrect depth adjustment does not recover that jump. These are residual errors, even when the geometry and export checks pass.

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
