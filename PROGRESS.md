# ActionFigure implementation log

The design references in `docs/physics-animation` are preserved as supplied.

## Repository baseline

- Initialized SHA-256 Git on main. The remote advertised SHA-256 and an unborn main branch.
- Reviewed the C++20 module, math, ownership, standalone editor and validation designs.
- Located the installed Visual Studio C++ compiler, CMake and AddressSanitizer runtime. Selected an offline Studio page with a WebAssembly build of the same core tested natively.
- Checked the supplied notes for local paths and credential markers before tracking them. Kept the duplicate archive and build tools outside the history.

## 1. Native foundation and reference motion

- Built the C++20 math, model, two-link IK and timing analysis targets. Reviewed validation for finite input, degenerate spans, failed IK without output mutation and bounded fit storage.
- Tested the 91-pose reference in Release and AddressSanitizer. The check spans frames 18–24 at 11.9994% with 0.04129 mm RMS error. No check was selected on the even control. Reflection, scaling and rotation preserved the timing.
- The original crank mount failed at 27.28 degrees. Moving the mount by 9 cm restored reach. A 50 Hz bake measured 0.00657 mm maximum pin gap and 0.10598 mm maximum path error across the sampled intervals.
