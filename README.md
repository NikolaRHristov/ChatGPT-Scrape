# ChatGPT thread capture

A dependency-free CDP scraper. It turns a live ChatGPT thread into a three-layer
archive:

- **source** - what the model wrote, including component DSL
- **render** - the DOM the page produced from it
- **transcript** - a single document a human can read

One WebSocket to the page target. A walker that runs inside the page and pushes
what it finds back over a runtime binding. An append-only journal that survives
restarts, and an assembler that turns journal + payload into the archive.

<p align="center">
  <img src="docs/demo-hd.webp?v=9f43e26f" alt="Demo rendering in real time: the rail fills as the walk descends" width="880">
</p>

<p align="center"><em>Demo rendering in real time.</em></p>

---

## Contents

| Section                                     | What is in it                                   |
| ------------------------------------------- | ----------------------------------------------- |
| [Quick start](#quick-start)                 | four commands from nothing to archive           |
| [What lands on disk](#what-lands-on-disk)   | the archive layout, and what each layer answers |
| [Example capture](#example-capture)         | a complete, anonymised capture                  |
| [How a capture works](#how-a-capture-works) | the page driver, the two channels, the knobs    |
| [Architecture](#architecture)               | the graph, and why each part exists             |
| [Components](#components)                   | every engine, its file, its public API          |
| [Protocols](#protocols)                     | packet and rail wire shapes                     |
| [Commands](#commands)                       | the daemon REPL                                 |
| [Screenshots](#screenshots)                 | rail, panel, strip                              |
| [Captured diagrams](#captured-diagrams)     | the thread's own charts, extracted              |
| [Verification](#verification)               | what is proven, what is not                     |
| [Limits](#limits)                           | honest edges                                    |

---

## Quick start

```bash
# 1. a Chromium-family browser already running with a debug port
"Chromium" --remote-debugging-port=9222

# 2. build the spine from the payload API
node scrape.mjs payload --url "https://chatgpt.com/c/<id>"

# 3. walk the thread and write the archive
node scrape.mjs capture --url "https://chatgpt.com/c/<id>"
node scrape.mjs assemble --url "https://chatgpt.com/c/<id>"
```

`capture` needs the thread open in the tab - it drives the page you are already
looking at, and refuses to guess. Before it walks it waits for the first turn to
paint, primes itself to the top (a thread left scrolled mid-way would otherwise
archive only the part below the fold), and refuses to write an archive from a
walk that never moved. `assemble` never opens a browser: it reads `spine.json`
and `observations.jsonl`, so re-rendering an archive is free.

The daemon is optional, and only for the live overlay and a REPL:

```bash
node daemon.mjs --url "https://chatgpt.com/c/<id>"
scrape > capture
scrape > rail sync
scrape > assemble
```

Rules that prevent data loss:

- one writer per tab and directory - a probe that scrolls is a second writer
- reload the tab once when migrating from v97
- `hud on` after any navigation or context reset

---

## What lands on disk

```
conversations/<conv-id>-<slug>/
├── thread.md                 the document you read
├── index.json                counts, per-exchange map, asset totals
├── conversation.json         payload metadata
├── links.json · links.md     every URL, deduped, host-grouped
├── messages.jsonl
├── messages/
│   ├── 0357-assistant-412932f8.md
│   └── 3250-tool-60005ebf.md
├── assets/                   images, diagrams, icons - one file per sha
└── <exchange>/
    ├── prompt.md
    ├── answer.md             DOM → markdown
    ├── answer.source.md      payload text, normalised
    └── answer.html           the captured DOM
```

`answer.source.md` keeps the DSL. `answer.html` keeps what it rendered into.
`thread.md` is what you read. Lose any one and you lose a different question.

---

## Example capture

[`example/`](example/) is a complete, anonymised capture - two exchanges, both
layers, zero identifiers.

|                  |        |
| ---------------- | -----: |
| Exchanges        |      2 |
| Messages         |      5 |
| Files            |     51 |
| Size             | 587 KB |
| Identifiers left |      0 |

It is the shortest honest demonstration of the output shape: `thread.md` for
reading, `answer.source.md` for the DSL, `answer.html` for what it rendered
into.

---

## How a capture works

### Two drivers, one journal

`capture` walks the thread in one of two ways, and both write the same journal,
so `assemble` cannot tell them apart:

| driver           | how a step happens                                                                                                                                                                                                                        | measured                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `page` (default) | one eval starts a walker inside the page; it scrolls itself, waits its own quiet frames, extracts, and pushes each packet back over a `Runtime.addBinding` channel. Node writes the packet, then credits the page every `budget` packets. | 2,288 steps in **~80 s** |
| `cdp`            | Node drives: a wheel, a quiescence wait and a harvest per step, each a round-trip.                                                                                                                                                        | same archive, **~330 s** |

The page driver is faster because the cost of a step was never the protocol: a
CDP round-trip measures 0.2 ms, while waiting for the page to be quiet after a
wheel costs ~285 ms, because the virtualiser re-lays out a 19k-40k px turn at
roughly 10 fps. Moving the loop into the page removes the round-trips and lets
the walk pace itself against its own frames.

### The two channels

| direction         | mechanism                                    | measured                           |
| ----------------- | -------------------------------------------- | ---------------------------------- |
| Node → page       | `Runtime.evaluate`                           | 0.2 ms round-trip                  |
| Node → page, once | `Page.addScriptToEvaluateOnNewDocument`      | installs before page scripts       |
| page → Node, push | `Runtime.addBinding` → `bindingCalled` event | 1 ms to first event, ~13.8k msgs/s |
| page → Node, bulk | one binding call carrying a large string     | 196 KB in 15 ms                    |

A page cannot open its own websocket to Node: `ws://` is insecure content on an
`https` origin and `127.0.0.1` is no exception - measured, both `127.0.0.1` and
`localhost` fail before a frame is exchanged, even with the Private Network
Access preflight answered. A service worker cannot help either: registration
needs a same-origin script (a `blob:` URL is rejected), it has no DOM to scroll
or measure, and it is not a server. The binding is the answer: the page calls a
function Node installed, and it arrives as an event on the socket we already
have.

### Knobs, all optional

| variable                                       | default          | effect                                                                        |
| ---------------------------------------------- | ---------------- | ----------------------------------------------------------------------------- |
| `SC_DRIVER`                                    | `page`           | `cdp` for the Node-driven walk                                                |
| `SC_STEP`                                      | `0.4`            | viewport fraction per wheel step                                              |
| `SC_IDLE_FRAMES`                               | `1`              | quiet frames required before a step is harvested                              |
| `SC_IDLE_MS`                                   | `150`            | wall-clock ceiling on that wait; three quiet frames cost ~300 ms on this page |
| `SC_HARVEST_EVERY`                             | `3` (cdp driver) | harvest floor when no DOM event arrives                                       |
| `SC_BUDGET`                                    | `6`              | packets the page may push before Node credits it - the backpressure           |
| `SC_RAIL` / `SC_RAIL_EVERY` / `SC_RAIL_MIN_MS` | on / 1 / 120     | overlay on, and how often it may be patched                                   |
| `SC_MAX_STEPS`                                 | `2500`           | walk step cap                                                                 |

### Assets: recorded, then numbered

The page agent records every `<img>` and `<svg>` of a message - images first,
then svgs - and the serialiser numbers them in the same order, emitting `⟦A:n⟧`
where each one sat. `inlineAssets()` rewrites those markers to
`![](assets/...)`, so the bytes live once on disk and the transcript keeps the
placement. A node inside an `<a>` or `<button>` is chrome and is recorded but
never inlined; a standalone glyph is content, whatever its size.

---

## Architecture

<p align="center">
  <img src="docs/architecture.svg?v=fec9f73f" alt="A page-side walker pushing packets to Node over a runtime binding, with the rail painted in the page" width="900">
</p>

<details>
<summary>Same graph as Mermaid (renders on GitHub)</summary>

```mermaid
flowchart LR
  subgraph NODE["Node"]
    D["scrape.mjs<br/>payload · capture · assemble"]
    NC["NodeChatEngine<br/>binding listener · journal · credit"]
    ST["ObservationStore<br/>append-only JSONL"]
    NR["NodeRailEngine<br/>spine · ordinals · deltas"]
    AS["assemble.mjs<br/>spine + journal → archive"]
  end
  subgraph PAGE["Chromium page"]
    W["page walker<br/>scroll · idle · extract"]
    AG["page/agent.js<br/>selectors · markdown · assets"]
    BR["BrowserRailEngine<br/>canvas · marker · panel"]
    DOM["thread DOM<br/>virtualised"]
  end
  D -- "Runtime.evaluate: start, credit" --> W
  W -- "Runtime.bindingCalled: packets" --> NC
  NC --> ST
  ST --> AS
  NC -- "changedRecords" --> NR
  NR -- "epoch · base · revision · changes" --> BR
  DOM --> W
  W --> AG
  DOM --> BR
```

</details>

### Why it is shaped this way

| Decision                         | Reason                                                         |
| -------------------------------- | -------------------------------------------------------------- |
| The walk lives in the page       | a step is layout-bound, not protocol-bound: 0.2 ms vs 285 ms   |
| Packets push, never poll         | a binding costs one event per batch; a poll costs a round-trip |
| Credit, not a free-running page  | the page cannot outrun the journal                             |
| Two engines per side             | chat and rail have independent epochs and revision domains     |
| Rail paints in the browser       | the page is one renderer thread; Node-side animation fights it |
| Deltas, not full state           | a full rail push is 3,572 objects; a patch is a few ordinals   |
| One owner per value              | every bug we hit was two writers on one property               |
| Journal is append-only           | a torn write costs a line, not the archive                     |
| `daemon.mjs` is only composition | no rendering logic to duplicate or drift                       |
| Assets fetched in a bounded pool | the only genuinely parallel path (5.6× measured)               |

---

## Components

| Engine       | File                    | Owns                                                                            | API                                                                                                           |
| ------------ | ----------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Browser chat | `page/engines/chat.js`  | extraction adapter, readiness, change detection, one pending packet, the walker | `pull · ack · push · credit · waitCapture · idle · idleDrain · snapshot · navigate · subscribe · diagnostics` |
| Browser rail | `page/engines/rail.js`  | viewport canvas, scroll geometry, marker, panel, input                          | `reset · patch · show · config · select · info · invalidate`                                                  |
| Node chat    | `lib/engines/chat.mjs`  | binding listener, orchestration, event cursor, commit                           | `install · pushWalk · harvestInto · harvestOnce · idleDrain · flushAck`                                       |
| Node rail    | `lib/engines/rail.mjs`  | spine, ordinal model, capture state, delivery                                   | `extendSpine · ingest · markQueued · setExpected · install · flush`                                           |
| Journal      | `lib/engines/store.mjs` | persistence, revision merge, compaction                                         | `makeObservationStore · readJournal · absorbDetailed · subscribe · compact`                                   |

Support:

| Module                                                           | Role                                             |
| ---------------------------------------------------------------- | ------------------------------------------------ |
| `lib/cdp.mjs`                                                    | CDP over the global `WebSocket` (Node ≥ 22)      |
| `lib/walk.mjs`                                                   | `primeTop`, `walkDown` - the Node-driven walk    |
| `lib/scan.mjs`                                                   | character scanning; the toolkit has no regex     |
| `lib/assemble.mjs`                                               | spine + journal → archive                        |
| `lib/asset-store.mjs`                                            | fetch, dedupe by id and sha, SVG normalise       |
| `lib/concurrency.mjs`                                            | bounded pool (`SC_ASSET_CONCURRENCY`, default 6) |
| `lib/payload.mjs` · `exchanges.mjs` · `thread.mjs` · `links.mjs` | parsing, grouping, rendering, links              |

---

## Protocols

### Chat - push, then credit

```js
{ kind: "packet",
  wire: { epoch: "browser-installation-id", id: 17,
          records: [{ key, msgId, role, text, html, assets, activity }],
          events:  [{ seq: 42, type: "mutate" }],
          cursor: 42 } }
```

The page diffs locally: it never receives a full key array, and it acks its own
previous packet by passing `ackId` into the next `pull`. Node writes each packet
to the journal and answers every `budget` packets with one `credit` eval, so a
slow disk slows the page instead of growing a queue. A dropped credit costs a
pause, not data.

### Rail - reset once, then deltas

```js
// once per install
{ epoch, revision: 0, bands: [...], stats: {...} }

// afterwards
{ epoch, base: 4, revision: 5, changes: [[12, 3], [87, 3]], stats: { captured: 2 } }
```

States: `0` hidden · `1` unseen · `2` queued · `3` captured.

Green means **observed identity**. Not "the payload says it rendered".

---

## Commands

| Command                                              | Effect                        |
| ---------------------------------------------------- | ----------------------------- |
| `status`                                             | engines, counts, journal size |
| `watch on\|off`                                      | continuous capture            |
| `harvest`                                            | one harvest and drain         |
| `top`                                                | prime to the top              |
| `capture`                                            | full walk                     |
| `assemble`                                           | build the archive             |
| `expect N`                                           | override expected turns       |
| `hud on\|off`                                        | both overlays                 |
| `rail on\|off\|sync\|refresh`                        | rail control                  |
| `hud ids · chars · keys · deltas · badges · block N` | panel and bands               |
| `events [N]`                                         | recent page events            |
| `compact`                                            | collapse the journal          |
| `abort` / `quit`                                     | clean stop                    |

---

## Screenshots

<p align="center">
  <img src="docs/rail.png?v=d2a10555" alt="rail and panel over a live thread" width="820">
</p>

<p align="center"><em>Rail on the left, status panel bottom-right, over the live thread.</em></p>

<p align="center">
  <img src="docs/panel.png?v=8e08239a" alt="status panel close-up" width="520">
  &nbsp;&nbsp;
  <img src="docs/rail-strip.png?v=93297909" alt="rail strip close-up" width="150">
</p>

<p align="center"><em>Left: panel at 2× - counters, sync state, turn rows. Right: strip at 3× - bands and the lens marker.</em></p>

Captured against a **rendered** tab. A backgrounded tab reports `0×0` rects and
yields blank frames.

---

## Captured diagrams

The thread's own charts, extracted by the asset store and written beside the
markdown instead of inlined as `data:` URIs.

<p align="center">
  <img src="docs/svg/chart-01.svg?v=75438a1b" alt="chart-01.svg" width="150">
  <img src="docs/svg/chart-02.svg?v=caa85d0b" alt="chart-02.svg" width="150">
  <img src="docs/svg/chart-03.svg?v=a29908dd" alt="chart-03.svg" width="150">
  <img src="docs/svg/chart-04.svg?v=cfea5145" alt="chart-04.svg" width="150">
  <img src="docs/svg/chart-05.svg?v=f63c8e88" alt="chart-05.svg" width="150">
  <img src="docs/svg/chart-06.svg?v=d3355e26" alt="chart-06.svg" width="150">
</p>

<p align="center"><em>Six of the fifteen - collateral sensitivity, LTV gauges, scenario bars.</em></p>

| File           | Source                  | Bytes |
| -------------- | ----------------------- | ----: |
| `chart-01.svg` | `svg-75438a1be030.svg`  |  3541 |
| `chart-02.svg` | `svg-caa85d0b4e37.svg`  |  3017 |
| `chart-03.svg` | `svg-a29908ddb714.svg`  |  2823 |
| `chart-04.svg` | `svg-cfea5145d880.svg`  |  2450 |
| `chart-05.svg` | `svg-f63c8e8846b9.svg`  |  1985 |
| `chart-06.svg` | `svg-d3355e265554.svg`  |  1676 |
| `chart-07.svg` | `svg-82a85d5cae80.svg`  |  1355 |
| `chart-08.svg` | `svg-e3fc26524cf1.svg`  |  1230 |
| `chart-09.svg` | `svg-d5ee79c62e6a.svg`  |  1224 |
| `chart-10.svg` | `svg-342832f416c4.svg`  |  1188 |
| `chart-11.svg` | `svg-8adf4b61c0a4.svg`  |   751 |
| `chart-12.svg` | `svg-7b9b0b14c700.svg`  |   751 |
| `chart-13.svg` | `svg-c5b30e777bd6.svg`  |   751 |
| `chart-14.svg` | `icon-b844b52749e9.svg` |   456 |
| `chart-15.svg` | `icon-6416fb9db310.svg` |   456 |

All fifteen live in [`docs/svg/`](docs/svg/), listed in
[`docs/svg/manifest.json`](docs/svg/manifest.json) with their original `assets/`
names.

---

## Verification

```bash
# the browser suite spawns CHROMIUM (default: `chromium` on PATH)
CHROMIUM="/Applications/Brave Browser Nightly.app/Contents/MacOS/Brave Browser Nightly" \
  node --test tests/engines.test.mjs tests/production-agent.test.mjs

# the archive checks itself against the journal
node tools/no-regex.mjs        # the toolkit must contain no regular expression
node tools/coverage.mjs        # payload prose → transcript coverage
node rail-check.mjs --conv <id>
```

Current result on this machine:

```
✔ journal: revisions, assets, torn tail
✔ rail: exact identity, no false captured state
✔ four engines: ack replay, revision deltas, recovery
✔ production extraction: deltas, assets, waits, rail, remount
4 tests, 4 pass, 0 fail
```

Two measurements back the design rather than the tests: a full walk is 2,288
steps and produces the same bytes on either driver (`thread.md` hashes equal),
and payload prose reaches the transcript at 99.6% - the residue is narration the
DOM never renders as answer text.

---

## Limits

- **One renderer thread.** Concurrent evals pipeline, they do not parallelise.
  Measured: `1+1` ≈ 4.8 ms, `metrics()` ≈ 1.9 ms.
- **The binding is one-way.** Page → Node pushes; Node → page is still an eval,
  so a credit is a round-trip - once per six packets, not once per step.
- **Turn-level HTML.** `answer.html` is per exchange, not per payload node.
- **Inert classes.** No stylesheet is captured. `var(--color-surface-elevated)`
  does not resolve outside ChatGPT.
- **Virtualiser recycles nodes** before observers see the old content.
- **Unmatched observations** are records the journal holds for a conversation it
  is not assembling: `observations.jsonl` is append-only and shared by every
  thread captured from the same directory, so a sibling thread's identities land
  here. Resolve them against the payload before reading one as a gap. Counted
  separately, never guessed.
- **Journal grows by revision.** 58 keys → 28 MB in one pass. Run `compact`.
- **No live production archive is claimed** by the tests. They use synthetic
  DOM. Results in `TEST-RESULTS.txt`.

---

## License

[CC0 1.0 Universal](LICENSE) - this work is dedicated to the public domain.
