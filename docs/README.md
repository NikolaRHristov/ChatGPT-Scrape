# docs

Every asset the top-level [README](../README.md) renders.

Nothing here is a capture. Captures live in [`../example/`](../example/) - this
folder is documentation: screenshots, the demo, the diagram, and the assets
pulled out of a real thread.

## Contents

<p align="center">
  <img src="demo.gif?v=3d5040b8" alt="live capture: rail filling while the walk descends" width="880">
</p>

<p align="center"><em>The scraper walking a thread - the rail fills as the walk descends, the marker tracks scroll.</em></p>

**The HD take:** [`demo-hd.webp`](demo-hd.webp) - 1920×988, ~29.7 fps, 761
frames, 45 MB (Git LFS). GitHub cannot animate WebP, so it is linked rather than
embedded: download it, or open the raw URL, and it plays at full rate and full
resolution.

<p align="center">
  <img src="rail.png?v=d2a10555" alt="rail and panel over the thread" width="820">
</p>

<p align="center"><em>Full viewport: rail on the left, status panel bottom-right.</em></p>

<p align="center">
  <img src="panel.png?v=8e08239a" alt="panel close-up" width="520">
  &nbsp;&nbsp;
  <img src="rail-strip.png?v=93297909" alt="strip close-up" width="150">
</p>

<p align="center"><em>Left: the panel at 2× - counters, sync state, turn rows. Right: the strip at 3× - bands and the lens marker.</em></p>

| File               |   Size | Shows                                                                               |
| ------------------ | -----: | ----------------------------------------------------------------------------------- |
| `demo.gif`         | 3.1 MB | live capture - rail filling, marker tracking scroll (640 px, 6 fps)                 |
| `demo.webp`        | 1.9 MB | the same take as animated WebP; GitHub shows only its first frame                   |
| `demo-hd.webp`     |  45 MB | 1920 px at the source's ~29.7 fps, 761 frames - the sharp copy, stored with Git LFS |
| `rail.png`         | 268 KB | full viewport: rail and panel over the thread                                       |
| `panel.png`        |  54 KB | panel close-up at 2× - counters, sync state, turn rows                              |
| `rail-strip.png`   |  31 KB | strip close-up at 3× - bands and the lens marker                                    |
| `architecture.svg` |   7 KB | the page-driven graph: walker, binding, credit                                      |

## Captured diagrams

The thread's own charts, extracted by `lib/asset-store.mjs` and written beside
the markdown instead of inlined as `data:` URIs.

<p align="center">
  <img src="svg/chart-01.svg?v=75438a1b" alt="chart-01.svg" width="170">
  <img src="svg/chart-02.svg?v=caa85d0b" alt="chart-02.svg" width="170">
  <img src="svg/chart-03.svg?v=a29908dd" alt="chart-03.svg" width="170">
  <img src="svg/chart-04.svg?v=cfea5145" alt="chart-04.svg" width="170">
  <img src="svg/chart-05.svg?v=f63c8e88" alt="chart-05.svg" width="170">
  <img src="svg/chart-06.svg?v=d3355e26" alt="chart-06.svg" width="170">
  <img src="svg/chart-07.svg?v=82a85d5c" alt="chart-07.svg" width="170">
  <img src="svg/chart-08.svg?v=e3fc2652" alt="chart-08.svg" width="170">
  <img src="svg/chart-09.svg?v=d5ee79c6" alt="chart-09.svg" width="170">
  <img src="svg/chart-10.svg?v=342832f4" alt="chart-10.svg" width="170">
</p>

<p align="center"><em>Ten of the fifteen. Names are local; the `assets/` name is in the table.</em></p>

| File           | Source                  |  Bytes |
| -------------- | ----------------------- | -----: |
| `chart-01.svg` | `svg-75438a1be030.svg`  | 3541 B |
| `chart-02.svg` | `svg-caa85d0b4e37.svg`  | 3017 B |
| `chart-03.svg` | `svg-a29908ddb714.svg`  | 2823 B |
| `chart-04.svg` | `svg-cfea5145d880.svg`  | 2450 B |
| `chart-05.svg` | `svg-f63c8e8846b9.svg`  | 1985 B |
| `chart-06.svg` | `svg-d3355e265554.svg`  | 1676 B |
| `chart-07.svg` | `svg-82a85d5cae80.svg`  | 1355 B |
| `chart-08.svg` | `svg-e3fc26524cf1.svg`  | 1230 B |
| `chart-09.svg` | `svg-d5ee79c62e6a.svg`  | 1224 B |
| `chart-10.svg` | `svg-342832f416c4.svg`  | 1188 B |
| `chart-11.svg` | `svg-8adf4b61c0a4.svg`  |  751 B |
| `chart-12.svg` | `svg-7b9b0b14c700.svg`  |  751 B |
| `chart-13.svg` | `svg-c5b30e777bd6.svg`  |  751 B |
| `chart-14.svg` | `icon-b844b52749e9.svg` |  456 B |
| `chart-15.svg` | `icon-6416fb9db310.svg` |  456 B |

## Captured icons

UI icons from the same capture. A node inside an `<a>` or `<button>` is chrome:
the store records it and lists it, but never inlines it. A standalone glyph is
content, whatever its size, and is numbered into the transcript as
`![](assets/...)` like any other asset.

<p align="center">
  <img src="svg/svg-01.svg?v=6dfbeb86" alt="svg-01.svg" width="30">
  <img src="svg/svg-02.svg?v=490c0a02" alt="svg-02.svg" width="30">
  <img src="svg/svg-03.svg?v=7929acf4" alt="svg-03.svg" width="30">
  <img src="svg/svg-04.svg?v=4bfb0be4" alt="svg-04.svg" width="30">
  <img src="svg/svg-05.svg?v=bad7183b" alt="svg-05.svg" width="30">
  <img src="svg/svg-06.svg?v=b96423bc" alt="svg-06.svg" width="30">
  <img src="svg/svg-07.svg?v=16d988f3" alt="svg-07.svg" width="30">
  <img src="svg/svg-08.svg?v=a0fcb625" alt="svg-08.svg" width="30">
  <img src="svg/svg-09.svg?v=c1d02173" alt="svg-09.svg" width="30">
  <img src="svg/svg-10.svg?v=15894875" alt="svg-10.svg" width="30">
  <img src="svg/svg-11.svg?v=16b0b1f5" alt="svg-11.svg" width="30">
  <img src="svg/svg-12.svg?v=99b4f95c" alt="svg-12.svg" width="30">
</p>

| File         | Source                  |  Bytes |
| ------------ | ----------------------- | -----: |
| `svg-01.svg` | `svg-e10da3ba7187.svg`  | 7421 B |
| `svg-02.svg` | `svg-da1c9d0515fa.svg`  | 4826 B |
| `svg-03.svg` | `svg-49dca580c75c.svg`  | 4113 B |
| `svg-04.svg` | `svg-a443f5e06d8a.svg`  | 3742 B |
| `svg-05.svg` | `svg-782d8dcd0ed6.svg`  | 3539 B |
| `svg-06.svg` | `svg-718779e060d5.svg`  | 3282 B |
| `svg-07.svg` | `svg-2ddb22d718d5.svg`  | 2730 B |
| `svg-08.svg` | `svg-3fc0abf131a0.svg`  | 2710 B |
| `svg-09.svg` | `svg-e08242a740f4.svg`  | 2540 B |
| `svg-10.svg` | `svg-f5b37c9d4695.svg`  | 2400 B |
| `svg-11.svg` | `icon-9cd99f12ae3a.svg` | 2335 B |
| `svg-12.svg` | `svg-2393ad38f358.svg`  | 2301 B |

Full machine-readable list: [`svg/manifest.json`](svg/manifest.json) - `icons`
and `charts` arrays, each entry carrying `file`, `source` and `bytes`.

## Regenerating

```bash
# screenshots - needs a RENDERED tab; a backgrounded tab reports 0×0 and yields a blank frame
node hud-shot.mjs --conv <id>
node rail-check.mjs --conv <id>          # 5 gates: proves the rail is actually mounted

# the demo, from a .mov take
#   640 px / 6 fps / 56 colours is the size knee: 880 px / 10 fps / 96 colours measured 8.6 MB
ffmpeg -y -i take.mov \
  -vf "fps=6,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=56:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" \
  -loop 0 demo.gif
# the WebP copy: ffmpeg's webp encoder is unreliable here, so convert the finished GIF
gif2webp -lossy -q 75 -m 4 demo.gif -o demo.webp

# the diagrams and icons
node scrape.mjs assemble --url "<thread url>"
cp conversations/<slug>/assets/*.svg docs/svg/
```

## Rules

- A screenshot must come from a rendered tab. Activate it with
  `Emulation.setFocusEmulationEnabled` + `Page.setWebLifecycleState("active")` -
  never `Page.bringToFront`.
- `demo.gif` stays near ~3 MB; `demo.webp` / `demo-hd.webp` carry the sharper
  copies and are stored with Git LFS. Overshoot is fixed by re-encoding from the
  finished GIF, not re-recording.
- Diagrams and icons belong here, never in `example/`.
- Editing `page/engines/*.js` requires a **daemon restart**, not just `hud on` -
  `lib/engines/rail.mjs` reads the file at import time, so a running daemon
  re-injects the old source.
