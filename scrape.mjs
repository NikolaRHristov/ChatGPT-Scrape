#!/usr/bin/env node
// Sequential CDP archive of one ChatGPT conversation.
// Phases: probe | payload | top | capture | assemble
//
// Control model: the page carries an event bus (MutationObserver +
// IntersectionObserver + ResizeObserver + scroll) and a queue of turns whose
// text changed. Node never times anything, never reads pixel offsets for
// identity, and aborts through AbortController - a phase abort also aborts the
// page-side wait. Ordering of the transcript comes from the payload, matching
// is by message id (answers) or content fingerprint (prompts).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { assembleConversation } from "./lib/assemble.mjs";
import { Cdp, listTabs, version } from "./lib/cdp.mjs";
import { NodeChatEngine } from "./lib/engines/chat.mjs";
import { NodeRailEngine } from "./lib/engines/rail.mjs";
import { readJournal } from "./lib/engines/store.mjs";
import { abortError, PageBus } from "./lib/ready.mjs";
import { collapseSpace } from "./lib/scan.mjs";
import { archivedConversationIds, resolveFromArgv } from "./lib/target.mjs";
import { makeStore, walkDown } from "./lib/walk.mjs";

const ENDPOINT = process.env.CDP || "http://127.0.0.1:9222";

const argOf = (name) => {
	const i = process.argv.indexOf("--" + name);
	return i >= 0 ? process.argv[i + 1] || "" : "";
};

// A thread URL carries its id as the 36-character hex segment after `/c/`. The
// same id is read by lib/target.mjs, so this is scanned, not matched: one rule
// for the URL shape, written once per side that needs it.
const isHexOrDash = (c) =>
	(c >= "0" && c <= "9") ||
	(c >= "a" && c <= "f") ||
	(c >= "A" && c <= "F") ||
	c === "-";
function conversationIdIn(url) {
	const s = String(url || "");
	for (let at = s.indexOf("/"); at >= 0; at = s.indexOf("/", at + 1)) {
		if ((s[at + 1] !== "c" && s[at + 1] !== "C") || s[at + 2] !== "/")
			continue;
		const from = at + 3;
		let end = from;
		while (end < s.length && isHexOrDash(s[end])) end++;
		if (end - from >= 36) return s.slice(from, from + 36);
	}
	return "";
}

// No conversation is baked in: pass --url <thread url> or --conv <id>, or let the
// resolver take the conversation tab the browser already has open.
let URL_PREFIX = "";
let CONV_ID = "";
const OUT = path.resolve(new URL("./", import.meta.url).pathname);
const DIR = {
	raw: path.join(OUT, "raw"),
	messages: path.join(OUT, "messages"),
	html: path.join(OUT, "messages", "html"),
};
for (const d of [OUT, DIR.raw, DIR.messages, DIR.html])
	fs.mkdirSync(d, { recursive: true });

const argv = process.argv.slice(2);
const phase = argv[0] || "probe";

const log = (...a) => {
	const line = `[${new Date().toISOString()}] ${a.join(" ")}`;
	console.log(line);
	fs.appendFileSync(path.join(OUT, "run.log"), line + "\n");
};

// ---- run-level control ----
const runCtrl = new AbortController();
let killed = false;
for (const sig of ["SIGINT", "SIGTERM"]) {
	process.on(sig, () => {
		log("signal", sig, "-> abort");
		killed = true;
		runCtrl.abort(sig);
	});
}

function writeJson(name, obj) {
	const p = path.join(OUT, name);
	fs.writeFileSync(p, JSON.stringify(obj, null, 2));
	return p;
}
function readJson(name) {
	return JSON.parse(fs.readFileSync(path.join(OUT, name), "utf8"));
}
function readJsonl(name) {
	const p = path.join(OUT, name);
	if (!fs.existsSync(p)) return [];
	return fs
		.readFileSync(p, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l));
}
function sha256(buf) {
	return crypto.createHash("sha256").update(buf).digest("hex");
}

// ---- page-side expressions that are not part of the bus ----

const PROBE = `(() => {
  const q = (s) => document.querySelectorAll(s).length;
  return {
    sel: {
      article: q("article"), authorRole: q("[data-message-author-role]"),
      conversationTurn: q('[data-testid^="conversation-turn"]'), markdown: q(".markdown"),
      dComponent: q("[data-d-component]"), virtualTurn: q("[data-virtualized-turn]"),
      turnKey: q("[data-turn-key]"), userBubble: q("[data-user-message-bubble]"),
      responseBody: q("[data-response-body]"), dilResponse: q("[data-dil-response]"),
      finalResponse: q("[data-final-response]"), conversationRole: q("[data-conversation-role]"),
      codeBlockSource: q("[data-code-block-source]")
    },
    title: document.title, href: location.href, ready: document.readyState
  };
})()`;

const WAIT_TURNS = `new Promise((resolve) => {
  const done = () => document.querySelector("[data-virtualized-turn]") ? true : false;
  if (done()) return resolve({ ok: true });
  let n = 0;
  const mo = new MutationObserver(() => {
    if (done()) { mo.disconnect(); resolve({ ok: true }); }
    if (++n > 5000) { mo.disconnect(); resolve({ ok: false, reason: "no turns" }); }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
})`;

// ---- connection ----

async function connect() {
	const v = await version(ENDPOINT);
	log("cdp:", v.Browser);
	const tabs = await listTabs(ENDPOINT);
	const r = resolveFromArgv(
		tabs,
		process.argv,
		archivedConversationIds(path.join(OUT, "conversations")),
	);
	if (!r.target)
		throw new Error(
			"blocker: no chatgpt tab on " +
				ENDPOINT +
				" (pass --url <thread url>)",
		);
	CONV_ID = CONV_ID || r.convId;
	URL_PREFIX = URL_PREFIX || r.prefix || r.target.url;
	if (!CONV_ID)
		throw new Error(
			"blocker: no conversation id in " + r.target.url.slice(0, 100),
		);
	log("target:", r.target.url.slice(0, 120));
	return Cdp.attach(r.target);
}

async function ensureOnConversation(cdp, { signal }) {
	const href = await cdp.eval("location.href");
	// the tab may carry a different project slug for the same conversation: never
	// navigate away from the right thread just because the prefix differs
	if (CONV_ID && href.includes("/c/" + CONV_ID))
		return { href, navigated: false };
	if (URL_PREFIX && href.startsWith(URL_PREFIX))
		return { href, navigated: false };
	log("navigating:", href.slice(0, 90), "->", URL_PREFIX.slice(0, 90));
	await cdp.send("Page.enable");
	await cdp.send("Page.navigate", { url: URL_PREFIX });
	const r = await cdp.eval(WAIT_TURNS, {
		awaitPromise: true,
		timeoutMs: 120000,
	});
	if (!r || !r.ok)
		throw new Error(
			"blocker: conversation did not render after navigation",
		);
	return { href: URL_PREFIX, navigated: true };
}

// ---- monitor: the event bus is the record ----

function monitor(step, snap, store, dupes, ev, fresh, ladder) {
	const counts = {};
	for (const e of ev) counts[e.type] = (counts[e.type] || 0) + 1;
	const line = {
		step,
		scroll: [snap.scrollTop, snap.scrollHeight],
		mounted: snap.mounted,
		visible: snap.visible,
		pending: snap.pending,
		loading: snap.loading,
		keys: store.size,
		dupes,
		fresh,
		ladder: ladder || "",
		ev: counts,
	};
	fs.appendFileSync(
		path.join(OUT, "monitor.jsonl"),
		JSON.stringify(line) + "\n",
	);
	if (ev.length)
		fs.appendFileSync(
			path.join(OUT, "events.jsonl"),
			ev.map((e) => JSON.stringify(e)).join("\n") + "\n",
		);
	log(
		`step ${step} | scroll ${snap.scrollTop}/${snap.scrollHeight} | mounted=${JSON.stringify(snap.mounted)} visible=${JSON.stringify(snap.visible)} pending=${JSON.stringify(snap.pending)}` +
			` | keys=${store.size} fresh=${fresh} dupes=${dupes} loading=${snap.loading} | ev=${JSON.stringify(counts)}`,
	);
}

// ---- phases ----

async function phaseProbe(cdp, bus, { signal }) {
	await ensureOnConversation(cdp, { signal });
	await bus.install();
	const probe = await cdp.eval(PROBE);
	const snap = await bus.snapshot({ signal });
	writeJson("probe.json", {
		at: new Date().toISOString(),
		probe,
		snapshot: snap,
	});
	log("probe:", JSON.stringify(probe.sel));
	log(
		"bus: mounted=" + JSON.stringify(snap.mounted),
		"pending=" + JSON.stringify(snap.pending),
		"loading=" + snap.loading,
	);
	return { probe, snap };
}

async function phasePayload(cdp, { signal }) {
	const info = await cdp.eval(
		`(async () => {
      const S = await (await fetch("/api/auth/session", { credentials: "include" })).json();
      if (!S || !S.accessToken) return { ok: false, status: 0, reason: "no accessToken" };
      const R = await fetch("/backend-api/conversation/${CONV_ID}", {
        headers: { accept: "application/json", authorization: "Bearer " + S.accessToken },
        credentials: "include"
      });
      if (!R.ok) return { ok: false, status: R.status, reason: (await R.text()).slice(0, 300) };
      const data = await R.json();
      window.__CONV = JSON.stringify(data);
      return { ok: true, bytes: window.__CONV.length, nodes: Object.keys(data.mapping || {}).length };
    })()`,
		{ awaitPromise: true, timeoutMs: 180000 },
	);
	if (!info.ok) {
		writeJson("payload.status.json", info);
		throw new Error(
			"blocker: payload fetch failed: " + info.status + " " + info.reason,
		);
	}
	log("payload bytes:", info.bytes, "nodes:", info.nodes);
	const CH = 1000000;
	let buf = "";
	for (let i = 0; i < info.bytes; i += CH) {
		if (signal.aborted) throw abortError(signal.reason);
		buf += await cdp.eval(
			"window.__CONV.slice(" +
				i +
				"," +
				Math.min(i + CH, info.bytes) +
				")",
			{ timeoutMs: 180000 },
		);
	}
	const raw = path.join(DIR.raw, "Conversation.json");
	fs.writeFileSync(raw, buf);
	const h = sha256(Buffer.from(buf));
	fs.writeFileSync(raw + ".sha256", h + "  Conversation.json\n");
	const spine = linearise(JSON.parse(buf));
	writeJson("spine.json", spine);
	log(
		"spine:",
		spine.messages.length,
		"nodes,",
		JSON.stringify(spine.roles),
		"sha256:",
		h.slice(0, 16),
	);
	return { info, spine, sha: h };
}

function partsText(content) {
	const parts = (content && content.parts) || [];
	const out = [];
	for (const p of parts) {
		if (typeof p === "string") out.push(p);
		else if (p && typeof p.text === "string") out.push(p.text);
	}
	return out.join("\n\n");
}

function linearise(data) {
	const mapping = data.mapping || {};
	const chain = [];
	let id = data.current_node;
	const guard = new Set();
	while (id && mapping[id] && !guard.has(id)) {
		guard.add(id);
		chain.push(id);
		id = mapping[id].parent;
	}
	chain.reverse();
	const messages = [];
	const roles = {};
	for (const nid of chain) {
		const node = mapping[nid];
		const m = node.message;
		if (!m) continue;
		const role = (m.author && m.author.role) || "unknown";
		const ct = (m.content && m.content.content_type) || "";
		const text = partsText(m.content);
		roles[role] = (roles[role] || 0) + 1;
		messages.push({
			nodeId: nid,
			messageId: m.id || "",
			role,
			contentType: ct,
			createTime: m.create_time || null,
			model: (m.metadata && m.metadata.model_slug) || null,
			chars: text.length,
			rendered:
				(ct === "text" || ct === "multimodal_text") &&
				text.trim().length > 0,
			text,
		});
	}
	const offPath = [];
	for (const nid of Object.keys(mapping)) {
		if (guard.has(nid)) continue;
		const m = mapping[nid].message;
		if (!m) continue;
		offPath.push({
			nodeId: nid,
			messageId: m.id || "",
			role: m.author && m.author.role,
			chars: partsText(m.content).length,
		});
	}
	return {
		conversationId: CONV_ID,
		title: data.title || "",
		createTime: data.create_time || null,
		updateTime: data.update_time || null,
		defaultModelSlug: data.default_model_slug || null,
		current_node: data.current_node || null,
		roles,
		messages,
		offPath,
		safeUrls: Array.isArray(data.safe_urls) ? data.safe_urls : [],
	};
}

// Readiness is observed, not timed: the bus reports what the page has mounted,
// so this waits on its frames and uses the deadline only to fail loudly. A
// hidden tab reports scrollHeight 0, and a freshly navigated one shows a loader
// until its first turn paints; both used to produce a walk that finished in one
// step and still wrote a complete-looking archive.
async function awaitFirstTurn(bus, { signal, timeoutMs = 60000 } = {}) {
	const started = Date.now();
	let logged = 0;
	for (;;) {
		if (signal && signal.aborted) throw abortError(signal.reason);
		const snap = await bus.snapshot({ signal });
		// Zero is the failure: a hidden or freshly navigated tab lays out nothing.
		// A short thread can legitimately be under a screen tall, so the test is
		// "any height at all", not "a tall page".
		if (snap.scrollHeight > 0 && snap.mounted.length > 0) return snap;
		if (Date.now() - started > timeoutMs) {
			const vis = await bus.cdp
				.eval("document.visibilityState")
				.catch(() => "unknown");
			throw new Error(
				"blocker: thread never painted (visibility=" +
					vis +
					" scrollHeight=" +
					snap.scrollHeight +
					" mounted=" +
					snap.mounted.length +
					" loading=" +
					snap.loading +
					") - open the conversation and let its first turn appear",
			);
		}
		if (Date.now() - logged > 5000) {
			logged = Date.now();
			log(
				"waiting for first turn: scrollHeight=" +
					snap.scrollHeight +
					" mounted=" +
					snap.mounted.length +
					" loading=" +
					snap.loading,
			);
		}
		await bus.idle(2, { signal, guardFrames: 60, guardMs: 250 });
	}
}

// Prime upward until the bus reports no growth and no pending history load.
// Priming may jump the container directly (the walk itself never does): each
// jump fires a scroll event, the loader answers it, and idle() waits for the
// resulting bus traffic to quiesce. A loader that never clears is bounded: at
// the top, with nothing growing, the page holds everything it is going to hold,
// and spending the whole budget on a stuck flag only delays the walk.
async function primeTop(bus, { signal, loadingGraceMs = 20000 } = {}) {
	const JUMP =
		"(() => { const s = document.querySelector('.thread-scroll-container') || document.scrollingElement; s.scrollTop = 0; return Math.round(s.scrollTop); })()";
	let snap = await bus.idle(4, { signal });
	let lastH = snap.scrollHeight;
	let stable = 0;
	let atTopSince = 0;
	for (let i = 0; i < 500; i++) {
		await bus.cdp.eval(JUMP);
		snap = await bus.idle(4, { signal });
		const grew = snap.scrollHeight !== lastH;
		lastH = snap.scrollHeight;
		if (snap.scrollTop <= 1 && !grew) {
			if (!atTopSince) atTopSince = Date.now();
			if (!snap.loading) stable++;
		} else {
			atTopSince = 0;
			stable = 0;
		}
		if (i % 10 === 0)
			log(
				"prime up:",
				i,
				"top=" + snap.scrollTop,
				"h=" + snap.scrollHeight,
				"mounted=" + snap.mounted.length,
				"loading=" + snap.loading,
			);
		if (stable >= 3) {
			log(
				"top reached at step",
				i,
				"top=" + snap.scrollTop,
				"h=" + snap.scrollHeight,
			);
			return snap;
		}
		if (atTopSince && Date.now() - atTopSince > loadingGraceMs) {
			log(
				"loader still reported after",
				loadingGraceMs +
					"ms at the top; proceeding (h=" +
					snap.scrollHeight +
					")",
			);
			return snap;
		}
	}
	log("prime up cap reached; top=" + snap.scrollTop);
	return snap;
}

async function phaseTop(cdp, bus, { signal }) {
	await ensureOnConversation(cdp, { signal });
	await bus.install();
	await awaitFirstTurn(bus, { signal });
	const snap = await primeTop(bus, { signal });
	const batch = await bus.harvest([], true, true, { signal });
	await bus.drain({ signal });
	const spine = fs.existsSync(path.join(OUT, "spine.json"))
		? readJson("spine.json")
		: null;
	const first = spine ? firstByPayload(batch, spine) : null;
	writeJson("top.json", {
		at: new Date().toISOString(),
		snapshot: snap,
		queue: batch.map((r) => ({
			key: r.key,
			role: r.role,
			chars: r.text.length,
			msgId: r.msgId,
		})),
		first: first && {
			role: first.role,
			chars: first.text.length,
			payloadIndex: first.idx,
			head: first.text.slice(0, 400),
		},
	});
	log(
		"top: mounted=" + JSON.stringify(snap.mounted),
		"harvested=" + batch.length,
	);
	if (first)
		log(
			"FIRST MESSAGE (payload #" +
				first.idx +
				", " +
				first.role +
				") >>>\n" +
				first.text.slice(0, 400),
		);
	return { snap, batch, first };
}

// ---- payload matching helpers (no offsets) ----

function payloadIndex(spine) {
	const idxById = new Map();
	spine.messages.forEach((m, i) => {
		if (m.messageId && !idxById.has(m.messageId))
			idxById.set(m.messageId, i);
	});
	const users = [];
	spine.messages.forEach((m, i) => {
		if (m.role === "user") users.push({ i, t: collapseSpace(m.text) });
	});
	return { idxById, users };
}

function matchRecord(r, spine, idx) {
	if (r.msgId && idx.idxById.has(r.msgId)) return idx.idxById.get(r.msgId);
	if (r.role !== "user") return null;
	const head = collapseSpace(r.text).slice(0, 80);
	if (head.length < 16) return null;
	for (const u of idx.users)
		if (u.t.startsWith(head) || u.t.includes(head)) return u.i;
	return null;
}

function firstByPayload(batch, spine) {
	const idx = payloadIndex(spine);
	let best = null;
	for (const r of batch) {
		const i = matchRecord(r, spine, idx);
		if (i === null) continue;
		if (!best || i < best.idx) best = { ...r, idx: i };
	}
	return best;
}

async function phaseCapture(cdp, bus, { signal }) {
	await ensureOnConversation(cdp, { signal });
	await bus.install();
	await awaitFirstTurn(bus, { signal });
	const spine = readJson("spine.json");
	if (spine.conversationId && spine.conversationId !== CONV_ID)
		throw Error("spine.json belongs to a different conversation");
	const payloadMessages = spine.messages.filter((m) => m.rendered);
	await bus.expect(payloadMessages.length, { signal });
	// capture primes itself: a thread left scrolled mid-way would otherwise
	// archive only the part below the fold, with no error and a complete set
	const primed = await primeTop(bus, { signal });
	log(
		"primed to top: top=" + primed.scrollTop,
		"h=" + primed.scrollHeight,
		"mounted=" + primed.mounted.length,
	);

	const store = bus.store || makeStore();
	// The rail is an overlay painted by the page, on the same renderer thread the
	// walk is driving. Every store delta becomes an eval + a repaint request, so a
	// slow walk (more steps per unit of scroll) repaints it several times a second
	// and starves its own animation frames - the stutter is eval contention, not
	// data volume. SC_RAIL=0 captures without installing it.
	const withRail = process.env.SC_RAIL !== "0";
	const rail = withRail ? new NodeRailEngine(cdp, spine) : null;
	if (rail) {
		rail.ingest(store.list(), store.size);
		// The rail is a capability of this capture, not a statement in it: it is
		// registered and installed through the bus walk, and flushed on detach.
		bus.registry.register({
			name: "rail",
			order: 50,
			install: () => rail.install(),
			detach: () => rail.flush(),
		});
		await bus.registry.install({ cdp, bus, rail }, { force: false });
	}
	const unsubscribe = withRail
		? (() => {
				// A patch per delta keeps the panel exact but repaints the canvas
				// several times a second while the walk owns the renderer thread.
				// SC_RAIL_EVERY=10 keeps the panel live at a tenth of the evals.
				const every = Math.max(
					1,
					Number(process.env.SC_RAIL_EVERY) || 1,
				);
				const minMs = Math.max(
					0,
					Number(process.env.SC_RAIL_MIN_MS) || 120,
				);
				let seen = 0;
				let last = 0;
				return store.subscribe((delta) => {
					rail.ingest(delta.changedRecords, store.size);
					seen++;
					const now = Date.now();
					if (seen % every) return;
					if (now - last < minMs) return;
					last = now;
					void rail
						.flush()
						.catch((e) => log("rail patch:", e.message));
				});
			})()
		: () => {};
	let step;
	try {
		if ((process.env.SC_DRIVER || "page") === "page") {
			// the page drives: one eval starts it, packets arrive over the binding
			const r = await bus.pushWalk({
				step: Number(process.env.SC_STEP) || 0.4,
				frames: Math.max(1, Number(process.env.SC_IDLE_FRAMES) || 1),
				guardMs: Number(process.env.SC_IDLE_MS) || 150,
				budget: Number(process.env.SC_BUDGET) || 6,
				maxSteps: Number(process.env.SC_MAX_STEPS) || 9000,
				signal,
				log,
			});
			step = r.steps || 0;
			log(
				`page driver: steps=${r.steps} packets=${r.packets} records=${r.records} keys=${store.size} ${r.ms}ms`,
			);
		} else {
			({ step } = await walkDown(bus, {
				signal,
				store,
				// a slower step means more steps for the same distance: 0.4 of a
				// viewport needs ~2,300 steps on a 684k px container, and the
				// virtualiser grows it while turns mount, so the default cap would
				// stop the walk short of the bottom
				maxSteps: Number(process.env.SC_MAX_STEPS) || 2500,
				log: (m) => log(m),
				onStep: ({ step, snap, ev, fresh, ladder }) =>
					monitor(step, snap, store, store.dupes, ev, fresh, ladder),
				onCheckpoint: (s) => {
					if (!bus.store) checkpoint(s);
				},
			}));
		}
	} finally {
		unsubscribe();
		if (rail)
			await rail
				.flush()
				.catch((e) => log("rail final patch:", e.message));
	}

	// A tall thread that never scrolled is a walk that never landed: the wheel
	// went to a nested scroller or the tab was unrendered, and the archive would
	// otherwise look complete with a handful of keys.
	const end = await cdp
		.eval(
			`(() => { const s = document.querySelector(".thread-scroll-container") || document.scrollingElement; return s ? { top: Math.round(s.scrollTop), h: s.scrollHeight, c: s.clientHeight } : null; })()`,
		)
		.catch(() => null);
	if (end && end.h > end.c * 2 && end.top <= 1)
		throw new Error(
			"blocker: the walk never moved (scrollTop=" +
				end.top +
				" of " +
				end.h +
				") - the thread was not rendered or the wheel missed its scroller",
		);

	if (bus.flushAck) await bus.flushAck();
	const obs = store.list();
	writeJson("capture.summary.json", {
		at: new Date().toISOString(),
		steps: step,
		keys: obs.length,
		dupes: store.dupes,
		nonEmptyMessages: obs.filter((r) => r.text.trim().length > 0).length,
		payloadMessages: payloadMessages.length,
		withHtml: obs.filter((r) => r.html).length,
	});
	log(
		"capture done: keys=" + obs.length,
		"dupes=" + store.dupes,
		"payloadRendered=" + payloadMessages.length,
	);
	return obs;
}

function checkpoint(store) {
	const obs =
		typeof store.list === "function"
			? store.list()
			: [...store.values()].sort((a, b) => a.order - b.order);
	fs.writeFileSync(
		path.join(OUT, "observations.jsonl"),
		obs.map((o) => JSON.stringify(o)).join("\n") + "\n",
	);
}

async function phaseAssemble() {
	// this phase never opens a browser: take the id from the arguments, or from the
	// one conversation already on disk, and only then fall back to the payload
	if (!CONV_ID) {
		CONV_ID = argOf("conv") || conversationIdIn(argOf("url")) || "";
	}
	if (!CONV_ID) {
		const dir = path.join(OUT, "conversations");
		const slugs = fs.existsSync(dir)
			? fs.readdirSync(dir).filter((d) => !d.startsWith("."))
			: [];
		if (slugs.length === 1) CONV_ID = slugs[0].slice(0, 8);
		const idx =
			slugs.length === 1
				? path.join(dir, slugs[0], "conversation.json")
				: "";
		if (idx && fs.existsSync(idx)) {
			const meta = JSON.parse(fs.readFileSync(idx, "utf8"));
			if (meta.id) CONV_ID = meta.id;
		}
	}
	if (!CONV_ID)
		throw new Error(
			"blocker: assemble needs --url <thread url> or --conv <id>",
		);
	URL_PREFIX =
		URL_PREFIX || argOf("url") || "https://chatgpt.com/c/" + CONV_ID;
	const spine = readJson("spine.json");
	// A spine belongs to one conversation. Assembling it under another id writes a
	// complete-looking archive of the wrong thread under a new directory - which is
	// how six duplicates appeared in a single run.
	if (spine.conversationId && spine.conversationId !== CONV_ID)
		throw new Error(
			"blocker: spine.json belongs to " +
				spine.conversationId +
				", not " +
				CONV_ID +
				" - run the payload phase for this conversation first",
		);
	// A build that threw leaves its temp tree behind: the swap only runs on
	// success. Sweep any stale `<slug>.building` before starting a new one.
	const sweepBuildDirs = () => {
		const convDir = path.join(OUT, "conversations");
		if (!fs.existsSync(convDir)) return;
		fs.readdirSync(convDir)
			.filter((n) => n.startsWith(".") && n.endsWith(".building"))
			.forEach((n) => {
				fs.rmSync(path.join(convDir, n), {
					recursive: true,
					force: true,
				});
				log("removed build dir:", n);
			});
	};
	// Once before the build, for a tree a crashed run left behind, and once on the
	// way out, because only the successful swap removes the tree this build wrote.
	sweepBuildDirs();
	const obs = readJournal(path.join(OUT, "observations.jsonl"));
	let r;
	try {
		r = await assembleConversation({
			out: OUT,
			spine,
			observations: obs,
			url: URL_PREFIX,
			convId: CONV_ID,
		});
	} catch (e) {
		sweepBuildDirs();
		throw e;
	}
	log("assemble:", JSON.stringify(r));
	return r;
}

function recordStep(name, value) {
	const p = path.join(OUT, "Run.json");
	const run = fs.existsSync(p) ? readJson("Run.json") : { steps: {} };
	run.steps = run.steps || {};
	run.steps[name] = { at: new Date().toISOString(), ...value };
	// A phase that reached this line completed. A `blocked` marker left by an
	// earlier SIGTERM must not outlive the run that succeeded, or the state
	// machine keeps reporting a failure nobody can see.
	run.blocked = false;
	delete run.blockedAt;
	delete run.blockedPhase;
	delete run.blockedReason;
	fs.writeFileSync(p, JSON.stringify(run, null, 2));
}

async function main() {
	log("phase:", phase, "out:", OUT);
	if (phase === "assemble") {
		const r = await phaseAssemble();
		// assemble used to return before the step was recorded, so a `blocked`
		// marker from an earlier aborted run outlived every successful assemble.
		recordStep("assemble", {
			root: r && r.root,
			exchanges: r && r.exchanges,
		});
		// A partial set is Degraded, not complete: name the exchanges with no body
		// and leave a non-zero exit behind for whatever gates on this.
		if (r && r.degraded) {
			log(
				"degraded: exchanges without a captured body:",
				r.degraded.exchanges.join(", "),
			);
			process.exitCode = 1;
		}
		return r;
	}

	const cdp = await connect();
	if (phase === "capture") {
		const spine = readJson("spine.json");
		if (spine.conversationId !== CONV_ID) {
			cdp.close();
			throw new Error("spine.json belongs to a different conversation");
		}
	}
	const bus =
		phase === "capture"
			? new NodeChatEngine(cdp, {
					file: path.join(OUT, "observations.jsonl"),
				})
			: new PageBus(cdp);
	const ac = new AbortController();
	const signal = AbortSignal.any([runCtrl.signal, ac.signal]);
	try {
		if (phase === "probe") {
			const r = await phaseProbe(cdp, bus, { signal });
			recordStep("probe", {
				sel: r.probe.sel,
				snapshot: {
					mounted: r.snap.mounted,
					pending: r.snap.pending,
					loading: r.snap.loading,
				},
			});
		} else if (phase === "payload") {
			const r = await phasePayload(cdp, { signal });
			recordStep("payload", {
				bytes: r.info.bytes,
				nodes: r.info.nodes,
				messages: r.spine.messages.length,
				sha256: r.sha,
			});
		} else if (phase === "top") {
			const r = await phaseTop(cdp, bus, { signal });
			recordStep("top", {
				snapshot: {
					mounted: r.snap.mounted,
					scrollTop: r.snap.scrollTop,
					scrollHeight: r.snap.scrollHeight,
				},
				harvested: r.batch.length,
				first: r.first && { role: r.first.role, idx: r.first.idx },
			});
		} else if (phase === "capture") {
			const obs = await phaseCapture(cdp, bus, { signal });
			recordStep("capture", { keys: obs.length });
		} else {
			throw new Error("unknown phase: " + phase);
		}
	} finally {
		if (killed) await bus.abort("node-exit").catch(() => {});
		cdp.close();
	}
}

main()
	.then((r) => {
		if (r) log("done:", JSON.stringify(r));
	})
	.catch(async (e) => {
		log("ERROR:", e.message);
		const p = path.join(OUT, "Run.json");
		const run = fs.existsSync(p) ? readJson("Run.json") : { steps: {} };
		run.blocked = true;
		run.blockedAt = new Date().toISOString();
		run.blockedPhase = phase;
		run.blockedReason = e.message;
		fs.writeFileSync(p, JSON.stringify(run, null, 2));
		process.exit(e && e.name === "AbortError" ? 130 : 2);
	});
