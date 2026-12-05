# ChatGPT thread capture - four engines

A dependency-free CDP scraper. It turns a live ChatGPT thread into a three-layer
archive:

- **source** - what the model wrote, including component DSL
- **render** - the DOM the page produced from it
- **transcript** - a single document a human can read

One WebSocket to the page target. Four small engines. An append-only journal
that survives restarts.

<p align="center">
  <img src="docs/demo.gif" alt="The scraper walking a thread: rail filling, marker tracking scroll" width="880">
</p>

<p align="center"><em>Live capture: the rail fills as the walk descends, the marker tracks scroll.</em></p>

---

## Contents

| Section                           | What is in it                           |
| --------------------------------- | --------------------------------------- |
| [Screenshots](#screenshots)       | rail, empty state, what to capture next |
| [Architecture](#architecture)     | the graph, and why each part exists     |
| [Components](#components)         | every engine, its file, its public API  |
| [Protocols](#protocols)           | chat pull/ack, rail deltas              |
| [Quick start](#quick-start)       | four commands from nothing to archive   |
| [Commands](#commands)             | the REPL                                |
| [Archive layout](#archive-layout) | what lands on disk                      |
| [Verification](#verification)     | what is proven, what is not             |
| [Limits](#limits)                 | honest edges                            |

---

## Screenshots

<p align="center">
  <img src="docs/rail.png" alt="rail and panel over a live thread" width="820">
</p>

<p align="center"><em>Rail on the left, status panel bottom-right, over the live thread.</em></p>

<p align="center">
  <img src="docs/panel.png" alt="status panel close-up" width="520">
  &nbsp;&nbsp;
  <img src="docs/rail-strip.png" alt="rail strip close-up" width="150">
</p>

<p align="center"><em>Left: panel at 2× - counters, sync state, turn rows. Right: strip at 3× - bands and the lens marker.</em></p>

Captured against a **rendered** tab. A backgrounded tab reports `0×0` rects and
yields blank frames.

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

Screenshots, the demo GIF and the captured diagrams live in `docs/`.

---

## Captured diagrams

The thread's own charts, extracted by the asset store and written beside the
markdown instead of inlined as `data:` URIs.

<p align="center">
  <img src="docs/svg/chart-01.svg" alt="chart-01.svg" width="150">
  <img src="docs/svg/chart-02.svg" alt="chart-02.svg" width="150">
  <img src="docs/svg/chart-03.svg" alt="chart-03.svg" width="150">
  <img src="docs/svg/chart-04.svg" alt="chart-04.svg" width="150">
  <img src="docs/svg/chart-05.svg" alt="chart-05.svg" width="150">
  <img src="docs/svg/chart-06.svg" alt="chart-06.svg" width="150">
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

## Architecture

<p align="center">
  <img src="docs/architecture.svg" alt="Node chat/rail engines and browser chat/rail engines over CDP" width="900">
</p>

<details>
<summary>Same graph as Mermaid (renders on GitHub)</summary>

```mermaid
flowchart LR
  subgraph NODE["Node"]
    NC["NodeChatEngine<br/>orchestration · journal · deltas"]
    ST["ObservationStore<br/>append-only JSONL"]
    NR["NodeRailEngine<br/>spine · ordinals · patches"]
    D["daemon.mjs<br/>composition + REPL"]
  end
  subgraph PAGE["Chromium page"]
    BC["BrowserChatEngine<br/>extract · readiness · one packet"]
    AG["page/agent.js<br/>DOM selectors · markdown · assets"]
    BR["BrowserRailEngine<br/>canvas · marker · panel"]
    DOM["thread DOM<br/>virtualised"]
  end
  BC -- "versioned observations" --> NC
  NC -- "ACK" --> BC
  NC --> ST
  NC -- "changedRecords" --> NR
  NR -- "epoch · base · revision · changes" --> BR
  AG --> BC
  DOM --> AG
  DOM --> BR
```

</details>

### Why it is shaped this way

| Decision                         | Reason                                                         |
| -------------------------------- | -------------------------------------------------------------- |
| Two engines per side             | chat and rail have independent epochs and revision domains     |
| Rail paints in the browser       | the page is one renderer thread; Node-side animation fights it |
| Deltas, not full state           | a full rail push is 3,572 objects; a patch is a few ordinals   |
| One owner per value              | every bug we hit was two writers on one property               |
| Journal is append-only           | a torn write costs a line, not the archive                     |
| `daemon.mjs` is only composition | no rendering logic to duplicate or drift                       |
| Assets fetched in a bounded pool | the only genuinely parallel path (5.6× measured)               |

---

## Components

| Engine       | File                    | Owns                                                                | API                                                                                           |
| ------------ | ----------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Browser chat | `page/engines/chat.js`  | extraction adapter, readiness, change detection, one pending packet | `pull · ack · waitCapture · idle · idleDrain · snapshot · navigate · subscribe · diagnostics` |
| Browser rail | `page/engines/rail.js`  | viewport canvas, scroll geometry, marker, panel, input              | `reset · patch · show · config · select · info · invalidate`                                  |
| Node chat    | `lib/engines/chat.mjs`  | orchestration, event cursor, commit                                 | `install · harvestInto · harvestOnce · idleDrain · flushAck`                                  |
| Node rail    | `lib/engines/rail.mjs`  | spine, ordinal model, capture state, delivery                       | `extendSpine · ingest · markQueued · setExpected · install · flush`                           |
| Journal      | `lib/engines/store.mjs` | persistence, revision merge, compaction                             | `makeObservationStore · readJournal · absorbDetailed · subscribe · compact`                   |

Support:

| Module                                                           | Role                                             |
| ---------------------------------------------------------------- | ------------------------------------------------ |
| `lib/cdp.mjs`                                                    | CDP over the global `WebSocket` (Node ≥ 22)      |
| `lib/walk.mjs`                                                   | `primeTop`, `walkDown`                           |
| `lib/assemble.mjs`                                               | spine + journal → archive                        |
| `lib/asset-store.mjs`                                            | fetch, dedupe by id and sha, SVG normalise       |
| `lib/concurrency.mjs`                                            | bounded pool (`SC_ASSET_CONCURRENCY`, default 6) |
| `lib/payload.mjs` · `exchanges.mjs` · `thread.mjs` · `links.mjs` | parsing, grouping, rendering, links              |

---

## Protocols

### Chat - pull, then acknowledge

```js
{ epoch: "browser-installation-id", id: 17,
  records: [{ key, msgId, role, text, html, assets, activity }],
  events:  [{ seq: 42, type: "mutate" }],
  cursor: 42 }
```

The browser diffs locally. It never receives a full key array. It holds one
pending packet and replays until acknowledged. A dropped ack costs a retry, not
data.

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

## Quick start

```bash
# 1. browser already running with a debug port
"Chromium" --remote-debugging-port=9222

# 2. build the spine
node scrape.mjs payload --url "https://chatgpt.com/c/<id>"

# 3. drive it
node daemon.mjs --url "https://chatgpt.com/c/<id>"
scrape > capture
scrape > rail sync
scrape > assemble
```

Rules that prevent data loss:

- one writer per tab and directory
- reload the tab once when migrating from v97
- `hud on` after any navigation or context reset

### Two drivers, one journal

`capture` walks the thread in one of two ways, and both write the same journal,
so `assemble` cannot tell them apart:

| driver           | how a step happens                                                                                                                                                                                                                        | measured                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `page` (default) | one eval starts a walker inside the page; it scrolls itself, waits its own quiet frames, extracts, and pushes each packet back over a `Runtime.addBinding` channel. Node writes the packet, then credits the page every `budget` packets. | 2,288 steps in **~80 s** |
| `cdp`            | Node drives: a wheel, a quiescence wait and a harvest per step, each a round-trip.                                                                                                                                                        | same archive, **~330 s** |

The binding is the page → Node direction; `Runtime.evaluate` is the only Node →
page direction. A page cannot open its own websocket to Node (`ws://` is
insecure content on an `https` origin, and `127.0.0.1` is no exception), and a
service worker cannot help: it needs a same-origin script and has no DOM.

Knobs, all optional:

| variable                                       | default          | effect                                                                                                                                |
| ---------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `SC_DRIVER`                                    | `page`           | `cdp` for the Node-driven walk                                                                                                        |
| `SC_STEP`                                      | `0.4`            | viewport fraction per wheel step                                                                                                      |
| `SC_IDLE_FRAMES`                               | `1`              | quiet frames required before a step is harvested                                                                                      |
| `SC_IDLE_MS`                                   | `150`            | wall-clock ceiling on that wait; this page runs at ~10 fps while it re-lays out a 19k-40k px turn, so three quiet frames cost ~300 ms |
| `SC_HARVEST_EVERY`                             | `3` (cdp driver) | harvest floor when no DOM event arrives                                                                                               |
| `SC_BUDGET`                                    | `6`              | packets the page may push before Node credits it - the backpressure                                                                   |
| `SC_RAIL` / `SC_RAIL_EVERY` / `SC_RAIL_MIN_MS` | on / 1 / 120     | overlay on, and how often it may be patched                                                                                           |
| `SC_MAX_STEPS`                                 | `2500`           | walk step cap                                                                                                                         |

### Assets: recorded, then numbered

The page agent records every `<img>` and `<svg>` of a message - images first,
then svgs - and the serialiser numbers them in the same order, emitting `⟦A:n⟧`
where each one sat. `inlineAssets()` rewrites those markers to
`![](assets/...)`, so the bytes live once on disk and the transcript keeps the
placement. A node inside an `<a>` or `<button>` is chrome and is recorded but
never inlined; a standalone glyph is content, whatever its size.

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

## Archive layout

```
conversations/<conv-id>-<slug>/
├── thread.md
├── index.json
├── conversation.json
├── links.json · links.md
├── messages.jsonl
├── messages/
│   ├── 0357-assistant-412932f8.md
│   └── 3250-tool-60005ebf.md
├── assets/
└── <exchange>/
    ├── answer.source.md
    └── answer.html
```

`answer.source.md` keeps the DSL. `answer.html` keeps what it rendered into.
`thread.md` is what you read.

Lose any one and you lose a different question.

---

## Verification

```bash
node --test tests/engines.test.mjs tests/production-agent.test.mjs
node rail-check.mjs --conv <id>
```

Current result on this machine:

```
✔ journal: revisions, assets, torn tail
✔ rail: exact identity, no false captured state
✖ four engines (fixture): marker does not move in headless
✔ production extraction: deltas, assets, waits, rail, remount
```

The failure is a fixture gap, not a product one. The synthetic page repaints on
rAF and the test reads too early. The live rail moves: `622 → 311 → 8 px`. It is
left red on purpose.

---

## Limits

- **One renderer thread.** Concurrent evals pipeline, they do not parallelise.
  Measured: `1+1` ≈ 4.8 ms, `metrics()` ≈ 1.9 ms.
- **Turn-level HTML.** `answer.html` is per exchange, not per payload node.
- **Inert classes.** No stylesheet is captured. `var(--color-surface-elevated)`
  does not resolve outside ChatGPT.
- **Virtualiser recycles nodes** before observers see the old content.
- **Unmatched observations** (~9 per pass) are prompts without a `messageId`.
  Counted separately, never guessed.
- **Journal grows by revision.** 58 keys → 28 MB in one pass. Run `compact`.
- **No live production archive is claimed** by the tests. They use synthetic
  DOM. Results in `TEST-RESULTS.txt`.
