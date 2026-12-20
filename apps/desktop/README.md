# ActionFigure Physics Lab

Physics Lab is an offline Windows viewer for the six built-in rigs. It runs the C++ trial locally and draws an orbitable skeleton with Win32 and GDI+. Studio remains the editor for projects and custom keyframes.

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
| Space / Home | Play or pause / return to sample zero |
| Left / Right | Pause and step one sample |
| Drag on the timeline | Scrub through all 121 samples |
| Drag in the viewport / scroll | Orbit / zoom |
| F / G | Reset the camera / toggle the reference overlay |

**Target** shows the authored motion. **Assisted** uses a stance guide whose force is reported in the timeline. **Motors** removes the guide. **Muscles** uses only tension actuators and shows the maximum interval tension in newtons. Adjust **Tension scale** to explore loss of control. The motor and tension sliders keep separate values. A rig may slip, fall, or fail the solver's safety checks. A rejected simulation has no CSV export.

Walk speed and gravity are adjustable. Jump and leap use fixed timing at Earth gravity. Lift changes the height, and stride controls forward distance in walks and leaps. The landing of a turning leap differs from its starting pose. Looping replays the same trial from the start. Animal jumps are synthetic stress tests.

## Read the measurements

- The gold marker shows the center of mass. The green arrow shows ground reaction, scaled to 70 display units per Earth body weight and capped at twice that length.
- The force plots scale independently. **Floor** reads the vertical reaction in newtons. **Assist** sums the magnitudes of the guide forces. Pad strips show loaded feet in mint for left and orange for right.
- **Max drift** measures the greatest point error against the target at the current sample. **Stretch** measures the greatest absolute link length error. **Foot slip** reports the fastest loaded pad.
- A lateral kick applies one impulse at the quarter mark. Multiply the slider value in m/s by the total mass including the prop to obtain the impulse in N·s.
- **Export trial CSV** writes the simulated points and measurements in world coordinates. The viewport compensates for forward travel to keep the rig in view. The CSV retains that travel.

## Offscreen checks

```powershell
ctest --preset native -R '^desktop$'
```

The test renders all 36 rig, motion and prop combinations in `build/native/native-views`. It also checks rapid resubmission, invalid edits, stale results and CSV preparation. To run without saving images, invoke the executable with `--smoke` and omit the output folder.
