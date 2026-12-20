# Catch a falling bar

The native `actionfigure-catch` command runs the two-palm experiment from
chapter 43.3 of `docs/physics-animation/43-own-solver.md` in the source checkout. Run these
examples from the directory containing the executable.

```powershell
.\actionfigure-catch.exe > level.csv
.\actionfigure-catch.exe --left-gap 0.003 > staggered.csv
.\actionfigure-catch.exe --left-gap 0.003 --left-mass 3 --right-mass 4 --base-mass 40 > yielding.csv
.\actionfigure-catch.exe --help
```

## Read the event trace

The default 3 kg, 1.20 m bar starts level, descending at 2 m/s. Both palms
start under the bar at signed horizontal offsets of −0.30 m and +0.45 m.
The tick lasts 1/240 s. Upward and counterclockwise are positive.

| Trial | First impact | Rest of the tick |
| --- | --- | --- |
| Level | Left 3.6 N s, right 2.4 N s | Bar stops level. Continuous support is 17.658 N left and 11.772 N right. |
| Left palm 3 mm lower | Right 2.232558 N s. Bar speed −1.255814 m/s, spin +2.790698 rad/s | Second impact at 1.428330 ms. Both hands share this impulse. Bar stops at +0.004 rad. |
| Same offset, 3 and 4 kg hands on a 40 kg base | Right 1.708185 N s | Second impact at 1.473622 ms. The hands and bar continue moving together at each contact. |

`initial` and `end` record the boundary states. Each `impact` or `interval`
row gives the state immediately after any impulse and the duration until the
next event or tick end. An impact at the endpoint has zero remaining duration.
The two `impact_Ns` columns contain instantaneous impulses. The `support_N`
columns contain continuous reactions over the following interval. Their
integrals appear in `support_Ns`. Sum the two impulse columns for a palm
over all rows to find its total upward impulse on the bar. The hand receives
the opposite impulse. A peak impact force would require a contact-duration
or compliance model.

## Edit the trial

| Options | Units and bounds |
| --- | --- |
| `--duration`, `--gravity` | Seconds from 1e−7 to 0.1 and downward acceleration from 0 to 30 m/s² |
| `--mass`, `--length` | Bar mass from 0.01 to 10,000 kg and length from 0.01 to 20 m |
| `--speed`, `--spin` | Signed vertical speed in m/s and angular speed in rad/s |
| `--left-x`, `--right-x` | Signed metres from centre within the bar. Keep at least 0.01% of its length between contacts. |
| `--left-gap`, `--right-gap` | Initial clearance in metres. Positive values lower the palm. |
| `--left-speed`, `--right-speed` | Initial world vertical speed of each palm in m/s |
| `--left-mass`, `--right-mass`, `--base-mass` | Effective mass of each vertical slider and their shared translating base in kg, at least 0.01. Omit a mass for zero mobility of that coordinate. |

## Model limits

The solver uses a frictionless, inelastic small-angle model. It freezes each
horizontal moment arm at the receiving pose. The vertical gap at arm `r` is
`height + r * angle - palmHeight`. Gravity acts on the bar between impacts.
The receiving mechanism is gravity compensated. Each palm responds to its
own impulse divided by its effective mass and the combined impulse divided
by the common base mass. This represents shared vertical motion with no
articulated shoulder or elbow dynamics.

Within each interval the gap is quadratic in time. The solver advances to
the earliest closing root and checks all four combinations of active palms
for compressive impulses and continuous support. A separating palm releases.
The solver rejects the entire trial on overlap, numerical failure, more
than 64 intervals or an excursion outside ±0.05 rad. Heights are bounded
to ±10,000 m and speeds to ±1,000 m/s or rad/s. Invalid options exit with
code 2. A rejected physical trial exits with code 1 before writing any CSV.
