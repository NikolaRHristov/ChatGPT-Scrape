# ChatGPT thread capture — four engines

A dependency-free CDP scraper. It turns a live ChatGPT thread into a three-layer
archive:

- **source** — what the model wrote, including component DSL
- **render** — the DOM the page produced from it
- **transcript** — a single document a human can read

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

| Shot                                       | Shows                                | File                  |
| ------------------------------------------ | ------------------------------------ | --------------------- |
| <img src="docs/rail.png" width="330">      | rail + panel over the live thread    | `docs/rail.png`       |
| <img src="docs/panel.png" width="330">     | panel close-up: counters, sync, rows | `docs/panel.png`      |
| <img src="docs/rail-strip.png" width="80"> | strip close-up: bands, lens marker   | `docs/rail-strip.png` |

The empty-conversation case (`expected: 0`, no error) is covered in
[Limits](#limits).

Captured against a **rendered** tab. A backgrounded tab reports `0×0` rects and
yields blank frames.

---

## Example capture

[`example/`](example/) is a complete, anonymised capture — two exchanges, both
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

Screenshots, the demo GIF and the captured diagrams live in
`docs/`.

---

## Captured diagrams

These are not icons — they are the thread's own charts, extracted by the asset
store and written beside the markdown instead of inlined as `data:` URIs.

|                                               | File           |  Bytes |
| --------------------------------------------- | -------------- | -----: |
| <img src="docs/svg/chart-01.svg" width="110"> | `chart-01.svg` | 3541 B |
| <img src="docs/svg/chart-02.svg" width="110"> | `chart-02.svg` | 3017 B |
| <img src="docs/svg/chart-03.svg" width="110"> | `chart-03.svg` | 2823 B |
| <img src="docs/svg/chart-04.svg" width="110"> | `chart-04.svg` | 2450 B |
| <img src="docs/svg/chart-05.svg" width="110"> | `chart-05.svg` | 1985 B |
| <img src="docs/svg/chart-06.svg" width="110"> | `chart-06.svg` | 1676 B |
| <img src="docs/svg/chart-07.svg" width="110"> | `chart-07.svg` | 1355 B |
| <img src="docs/svg/chart-08.svg" width="110"> | `chart-08.svg` | 1230 B |

All 15 are in [`docs/svg/`](docs/svg/), listed in
[`docs/svg/manifest.json`](docs/svg/manifest.json) with their original `assets/`
names. The store dedupes by id and content sha and normalises each SVG to carry
an intrinsic height, so they render at the right size.

Screenshots, the demo and the captured diagrams live in [`docs/`](docs/README.md).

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

### Chat — pull, then acknowledge

```js
{ epoch: "browser-installation-id", id: 17,
  records: [{ key, msgId, role, text, html, assets, activity }],
  events:  [{ seq: 42, type: "mutate" }],
  cursor: 42 }
```

The browser diffs locally. It never receives a full key array. It holds one
pending packet and replays until acknowledged. A dropped ack costs a retry, not
data.

### Rail — reset once, then deltas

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
