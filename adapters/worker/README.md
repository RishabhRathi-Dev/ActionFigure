# Native pose sampling

The CLI and local worker call the same authored motion planner as Studio. Both write one CSV row per joint per sample to standard output. They do not read Studio project edits or run a dynamics simulation.

## Single batch

```powershell
.\actionfigure.exe human act --frames 60 --travel > sword.csv
.\actionfigure.exe elephant act --phase 0.45 --action 0.7 > lift.csv
.\actionfigure.exe giraffe walk --stride 1.2 --lift 0.8 > walk.csv
```

Choose `human`, `dinosaur`, `crocodile`, `cheetah`, `giraffe` or `elephant`, followed by `walk` for an unladen figure or `act` for its prop performance. Each optional flag can appear once.

| Flag | Meaning |
| --- | --- |
| `--frames N` | Sample 1–600 equal intervals over a cycle. The default 60 intervals yield 61 poses including both endpoints. |
| `--phase f` | Sample a single phase from 0 through 1. Mutually exclusive with `--frames`. |
| `--stride n` | Multiply forward travel by 0.5–1.2. Defaults to 1. |
| `--lift n` | Multiply swing clearance by 0.5–1.5. Defaults to 1. |
| `--action n` | In `act` mode, blend from a plain carry at 0 to the full gesture at 1. Defaults to 1. |
| `--travel` | Include forward root translation. The default keeps the character walking in place. |

The CLI exits with 0 on success, 2 for invalid arguments and 1 on bake or output failure. Discard incomplete results.

## CSV fields

Time is in seconds from the start of the cycle. The right-handed coordinate frame uses +X forward, +Y left and +Z up. Joint and parent indices are zero-based within a pose. The root uses parent −1. Positions are absolute in the selected frame. Distances and proxy radii are in metres. A planted foot has both `foot` and `planted` set to 1. With `--travel`, stance positions are fixed on the ground. The final pose repeats the initial pose plus the cycle's forward travel if enabled.

Only the grip joint carries a prop name other than `none`. To obtain the prop tip, add its unit direction `axis_x,axis_y,axis_z` multiplied by `length_m` to the joint position.

## Local worker protocol AF1

Use standard input and output pipes. Send one ASCII request per line, no more than 512 bytes before the line feed. Prefix the same CLI arguments with `AF1` and a strictly increasing positive 64-bit unsigned decimal revision. Avoid shell redirection and filenames inside the request.

```text
AF1 42 cheetah act --phase 0.3
AF1 43 crocodile walk --frames 48 --travel
```

The worker replies in input order. A successful result starts with `AF1 42 BEGIN 1`, followed by the CSV header, rows, and `AF1 42 END`. The integer after `BEGIN` counts poses. A rejected or failed request returns `AF1 <revision> ERROR <reason>`. Reasons are `size`, `header`, `stale`, `request` and `bake`. The revision is 0 for oversized requests and malformed headers. A stale revision is less than or equal to the latest accepted revision.

Keep the response private until its matching end marker arrives and its revision still equals the requested take. Discard obsolete, failed and truncated results. For immediate cancellation, terminate the child process and discard the partial response. To reuse it, drain an obsolete response before sending the next job. Close standard input for orderly shutdown. A new process starts a new revision sequence.
