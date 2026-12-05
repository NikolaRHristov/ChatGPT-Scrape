# docs

Every asset the top-level [README](../README.md) renders.

Nothing here is a capture. Captures live in [`../example/`](../example/) — this folder is
documentation: screenshots, the demo, the diagram, and the assets pulled out of a real thread.

## Contents

| <img src="rail.png" width="240"> | <img src="panel.png" width="240"> | <img src="rail-strip.png" width="90"> |
|---|---|---|
| rail + panel over the thread | panel at 2× — counters, sync, rows | strip at 3× — bands, marker |

<p align="center">
  <img src="demo.gif" alt="live capture: rail filling while the walk descends" width="720">
</p>

| File | Size | Shows |
|---|---:|---|
| `demo.gif` | 1.9 MB | live capture — rail filling as the walk descends, marker tracking scroll |
| `rail.png` | 269 KB | full viewport: rail and panel over the thread |
| `panel.png` | 54 KB | panel close-up at 2× — counters, sync state, turn rows |
| `rail-strip.png` | 31 KB | strip close-up at 3× — bands and the lens marker |
| `architecture.svg` | 7 KB | the four-engine graph, hand-authored |

`demo.gif` is the hero of the top-level README. It is a **live** recording —
`Page.startScreencast` over CDP while the scraper walked the thread — sampled to 8 fps and
palette-quantised. No screen capture, no window focus taken.

## Captured diagrams

The thread's own charts, extracted by `lib/asset-store.mjs` and written beside the markdown
instead of inlined as `data:` URIs. `chart-NN.svg` is the local name; the `assets/` name it came
from is in the manifest.

| | File | Source | Bytes |
|---|---|---|---:|
| <img src="svg/chart-01.svg" width="80"> | `chart-01.svg` | `svg-75438a1be030.svg` | 3541 B |
| <img src="svg/chart-02.svg" width="80"> | `chart-02.svg` | `svg-caa85d0b4e37.svg` | 3017 B |
| <img src="svg/chart-03.svg" width="80"> | `chart-03.svg` | `svg-a29908ddb714.svg` | 2823 B |
| <img src="svg/chart-04.svg" width="80"> | `chart-04.svg` | `svg-cfea5145d880.svg` | 2450 B |
| <img src="svg/chart-05.svg" width="80"> | `chart-05.svg` | `svg-f63c8e8846b9.svg` | 1985 B |
| <img src="svg/chart-06.svg" width="80"> | `chart-06.svg` | `svg-d3355e265554.svg` | 1676 B |
| <img src="svg/chart-07.svg" width="80"> | `chart-07.svg` | `svg-82a85d5cae80.svg` | 1355 B |
| <img src="svg/chart-08.svg" width="80"> | `chart-08.svg` | `svg-e3fc26524cf1.svg` | 1230 B |
| <img src="svg/chart-09.svg" width="80"> | `chart-09.svg` | `svg-d5ee79c62e6a.svg` | 1224 B |
| <img src="svg/chart-10.svg" width="80"> | `chart-10.svg` | `svg-342832f416c4.svg` | 1188 B |
| <img src="svg/chart-11.svg" width="80"> | `chart-11.svg` | `svg-8adf4b61c0a4.svg` | 751 B |
| <img src="svg/chart-12.svg" width="80"> | `chart-12.svg` | `svg-7b9b0b14c700.svg` | 751 B |
| <img src="svg/chart-13.svg" width="80"> | `chart-13.svg` | `svg-c5b30e777bd6.svg` | 751 B |
| <img src="svg/chart-14.svg" width="80"> | `chart-14.svg` | `icon-b844b52749e9.svg` | 456 B |
| <img src="svg/chart-15.svg" width="80"> | `chart-15.svg` | `icon-6416fb9db310.svg` | 456 B |

## Captured icons

UI icons from the same capture. They are chrome, not content — the store records them and lists
them, but never inlines them into a message body.

| | File | Bytes |
|---|---|---:|
| <img src="svg/svg-01.svg" width="18"> | `svg-01.svg` | 7421 B |
| <img src="svg/svg-02.svg" width="18"> | `svg-02.svg` | 4826 B |
| <img src="svg/svg-03.svg" width="18"> | `svg-03.svg` | 4113 B |
| <img src="svg/svg-04.svg" width="18"> | `svg-04.svg` | 3742 B |
| <img src="svg/svg-05.svg" width="18"> | `svg-05.svg` | 3539 B |
| <img src="svg/svg-06.svg" width="18"> | `svg-06.svg` | 3282 B |
| <img src="svg/svg-07.svg" width="18"> | `svg-07.svg` | 2730 B |
| <img src="svg/svg-08.svg" width="18"> | `svg-08.svg` | 2710 B |
| <img src="svg/svg-09.svg" width="18"> | `svg-09.svg` | 2540 B |
| <img src="svg/svg-10.svg" width="18"> | `svg-10.svg` | 2400 B |
| <img src="svg/svg-11.svg" width="18"> | `svg-11.svg` | 2335 B |
| <img src="svg/svg-12.svg" width="18"> | `svg-12.svg` | 2301 B |

Full machine-readable list: [`svg/manifest.json`](svg/manifest.json) — `icons` and `charts`
arrays, each entry carrying `file`, `source` and `bytes`.

## Regenerating

```bash
# screenshots — needs a RENDERED tab; a backgrounded tab reports 0×0 and yields a blank frame
node hud-shot.mjs --conv <id>
node rail-check.mjs --conv <id>          # 5 gates: proves the rail is actually mounted

# the demo GIF
#   1. record ~11 s of Page.screencastFrame into docs/demo-frames/
#   2. keep every 5th frame  -> ~8 fps
#   3. ffmpeg -framerate 8 -i t%04d.jpg \
#        -vf "scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse" \
#        -loop 0 demo.gif

# the diagrams and icons
node scrape.mjs assemble --url "<thread url>"
cp conversations/<slug>/assets/*.svg docs/svg/
```

## Rules

- A screenshot must come from a rendered tab. Activate it with
  `Emulation.setFocusEmulationEnabled` + `Page.setWebLifecycleState("active")` — never
  `Page.bringToFront`.
- `demo.gif` stays under ~2 MB. Overshoot is fixed by re-sampling frames, not re-recording.
- Diagrams and icons belong here, never in `example/`.
- Editing `page/engines/*.js` requires a **daemon restart**, not just `hud on` — `lib/engines/rail.mjs`
  reads the file at import time, so a running daemon re-injects the old source.
