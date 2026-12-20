# ActionFigure Physics Lab

Physics Lab is an offline Windows simulation and muscle editor for the six built-in rigs. It runs the C++ trial locally and draws an orbitable skeleton with Win32 and GDI+. Studio handles full projects and custom pose keys.

## Run a trial

Build from the repository root with the Visual Studio generator and both native libraries enabled.

```powershell
cmake --preset native
cmake --build --preset native --target actionfigure-lab
./build/native/Release/actionfigure-lab.exe
```

The human opens mid-stride. Press **Space** to play and **P** to add the sword. Try a small lateral kick, then switch between **Assisted**, **Motors** and **Muscles** to see how the rig responds. A new simulation runs whenever you change a trial setting. While it runs, the viewport shows the planned pose. **Reset trial** restores the selected rig's default walk.

| Control | Action |
| --- | --- |
| 1–6 | Select human, dinosaur, crocodile, cheetah, giraffe or elephant |
| P | Toggle the rig's prop |
| M | Open the muscle editor or return to trial settings |
| Space / Home | Play or pause / return to sample zero |
| Left / Right | Pause and step one sample |
| Drag on the timeline | Scrub through the whole trial, up to 601 samples |
| Drag in the viewport / scroll | Orbit / zoom |
| F / G | Reset the camera / toggle the reference overlay |

**Target** shows the authored motion. **Assisted** uses a stance guide whose force is reported in the timeline. **Motors** removes the guide. **Muscles** uses only tension actuators and shows the maximum interval tension in newtons. Adjust **Tension scale** to explore loss of control. The motor and tension sliders keep separate values. A rig may slip, fall, or fail the solver's safety checks. A rejected simulation has no CSV export.

Walk speed and gravity are adjustable. Jump and leap use fixed timing at Earth gravity. Lift changes the height, and stride controls forward distance in walks and leaps. The landing of a turning leap differs from its starting pose. Looping replays the same trial from the start. Animal jumps are synthetic stress tests.

## Run a continuous walk

Select **Walk** and **Muscles**, then choose 1–5 **Cycles** in the header. Each cycle adds 120 intervals. The solver carries body motion and activation between cycles. The target pose and any authored excitation window repeat each cycle. The timeline marks cycle boundaries in lilac. **Loop** restarts playback only after the entire simulated run.

The optional lateral kick occurs once at 25% of the complete run. For five cycles this is sample 150. CSV export includes the whole run and its accumulated forward travel. Other drives, jumps and leaps use a single cycle. Returning to a muscle-driven walk starts with one cycle.

## Author a pull

Click **Muscle editor** or press **M**. Each rig starts with relaxed presets. Try **Pull** on the human's left knee. Set excitation to 10%, start to 12% and release to 72%. Play or scrub the take. The shaded interval on the activation graph marks the command window. The tension trace and six readings show the selected route's response. Drag sliders for quick edits or click a displayed value to type a precise number in the indicated units.

- **Route** selects, renames, adds and removes routes, up to 32 per rig. A new route starts relaxed. Place its mint origin and orange insertion along two bones and optionally choose a gold guide. Positions run from 0% at the parent to 100% at the named joint. Changing attachments refits the slack length to the default reference pose. **Refit** restores this length after a manual override.
- **Pull** sets the excitation window, active capacity, response time, slack length, stiffness and damping. Start must precede release. Existing valid settings survive a rejected edit. The activation and tension plots show samples from the simulated trial, including when viewing the target. The moment arm is a magnitude. Work refers to one solver interval.
- **Drive** controls the generated locomotion cables in **Muscles** mode. Inspect six channels at a joint or attached prop, scale one channel or the whole group, and adjust global capacity and response. The first force limit through the selected sample shows the solver tick, route, loaded pad count, limiting factor and force shortfall. Removing a prop clears any local change to its grip. Authored pulls remain active across drive modes.

Switching rigs keeps each rig's changes in memory. **Reset trial** preserves the authored routes. **Presets** restores relaxed routes. **Save profile** writes the current rig’s muscle layer as a standalone `.af.json` file. Use a separate file from your Studio project. **Load profile** reads the muscle layer from a profile or project for the selected rig. Motion, drive settings, pose keys and playback state stay local to the trial.

## Estimate muscle capacity

Choose **Route → Load anatomy** to load the rig's illustrative anatomical routes. The left knee starts with a 1% pulse from 18% to 55% of each cycle. The preset uses the unloaded reference pose even when a prop is attached. These are animation assumptions. The generated balance controller keeps its own capacities.

Select a route and open **Estimate**. Edit muscle mass in kg, fibre length in mm, pennation in degrees and stress in kPa. **Reset** restores the starting assumptions for the route name. An unrecognized name starts with 0.106 kg, 100 mm, 0° and 300 kPa, giving 10 cm² of fibre area and 300 N of axial force. Setting pennation to 60° halves that force. Values above 100,000 N cannot be applied.

**Apply force** copies the axial force into **Pull → Capacity** and runs a new trial. Only the applied force goes into the profile. Switching routes or rigs resets the estimator inputs.

## Read the measurements

- The gold marker shows the center of mass. The green arrow shows ground reaction, scaled to 70 display units per Earth body weight and capped at twice that length.
- The force and activation plots scale independently to their peaks over the whole run. **Floor** reads the vertical reaction in newtons. **Assist** sums the magnitudes of the guide forces. Pad strips show loaded feet in mint for left and orange for right.
- **Max drift** measures the greatest point error against the target at the current sample. **Stretch** measures the greatest absolute link length error. **Foot slip** reports the fastest loaded pad.
- A lateral kick applies one impulse at the quarter mark. Multiply the slider value in m/s by the total mass including the prop to obtain the impulse in N·s.
- **Export trial CSV** writes the simulated points and measurements in world coordinates. The viewport compensates for forward travel to keep the rig in view. The CSV retains that travel.

## Offscreen checks

```powershell
ctest --preset native -R '^desktop$'
```

The test renders all 36 rig, motion and prop combinations in `build/native/native-views` and the four editor panels in its `editor` subdirectory. It runs the full matrix with assisted motion, generated muscle drive, an excited route with local channel scaling and an anatomical profile with a changed knee capacity. It checks timing, grip removal, route limits, refitting, rejected edits, per-rig state, rapid resubmission, stale results and CSV preparation. Five-cycle trials cover all six rigs with and without props, including scrubbing and playback across seams. The `editor/cycles.png` view shows a five-cycle muscle trace. To run without saving images, invoke the executable with `--smoke` and omit the output folder.
