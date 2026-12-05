// Browser Chat Engine: production extraction from agent v97, without its HUD.
// This entry point is evaluated by lib/ready.mjs. The packet API lives in engines/chat.js.
(() => {
	"use strict";
	if (window.__sc?.version === 98) return window.__sc.install();
	// v97 has uncancellable frame keepers and listeners. Do not layer a second engine over it.
	if (window.__sc)
		return {
			ok: false,
			reason: "legacy agent is active; reload the conversation tab once before installing v98",
		};
	const SEL = {
		scroller: ".thread-scroll-container",
		turn: "[data-virtualized-turn]",
		prompt: "[data-user-message-bubble]",
		answer: "[data-response-body],[data-dil-response],[data-final-response]",
	};
	// The answer body must be resolved INNERMOST-first: a comma selector returns
	// the earliest match in document order, which is the [data-final-response]
	// WRAPPER (no message id, and its text starts with the sr-only "ChatGPT said:").
	const answerOf = (el) =>
		el.querySelector("[data-response-body]") ||
		el.querySelector("[data-dil-response]") ||
		el.querySelector("[data-final-response]");
	const allTurns = () =>
		Array.prototype.slice.call(document.querySelectorAll(SEL.turn));
	const scroller = () =>
		document.querySelector(SEL.scroller) || document.scrollingElement;

	let seq = 0,
		tidSeq = 0,
		ordSeq = 0,
		scRef = null,
		aborted = null,
		harvested = 0,
		drains = 0;
	let loadingNow = false,
		syncOn = false,
		expectTotal = 0,
		seedKeys = 0,
		seedTurns = 0,
		disposed = false;
	const log = [],
		MAXLOG = 4000,
		subscribers = new Set(),
		eventWaiters = new Set(),
		dirtyWaiters = new Set(),
		idleWaiters = new Set();
	const tids = new WeakMap(),
		mounted = new Map(),
		visible = new Set(),
		dirty = new Map(),
		dirtyRoles = new Map(),
		archive = new Map();
	const seenLen = new Map(),
		lastHarvest = new Map(),
		doneKeys = new Set(),
		loadingNodes = new Set();
	const lifecycle = new AbortController();
	const metricsCount = {
		mutationBatches: 0,
		turnScans: 0,
		extractedTurns: 0,
		extractedMessages: 0,
		waitEvents: 0,
		idleFrames: 0,
	};
	const tidOf = (el) => {
		let id = tids.get(el);
		if (id === undefined) {
			id = ++tidSeq;
			tids.set(el, id);
		}
		return id;
	};
	const messageIdOf = (el) => {
		if (!el) return "";
		return (
			el.getAttribute("data-dil-message-id") ||
			el.getAttribute("data-response-body") ||
			el.getAttribute("data-message-id") ||
			el.closest("[data-message-id]")?.getAttribute("data-message-id") ||
			""
		);
	};
	const identitiesOf = (el, mask = 3) =>
		[
			mask & 1 ? messageIdOf(el.querySelector(SEL.prompt)) : "",
			mask & 2 ? messageIdOf(answerOf(el)) : "",
		].filter(Boolean);
	function emit(type, data = null) {
		const event = {
			seq: ++seq,
			t: Math.round(performance.now()),
			type,
			data,
		};
		log.push(event);
		if (log.length > MAXLOG) log.splice(0, log.length - MAXLOG);
		for (const fn of subscribers) {
			try {
				fn(event);
			} catch (e) {
				console.error("chat subscriber", e);
			}
		}
		// Real event notification. No recurring callback when the chat is idle.
		for (const w of [...eventWaiters])
			if (seq > w.since) {
				eventWaiters.delete(w);
				w.resolve({ seq, pending: queue(), loading: loadingNow });
			}
		return seq;
	}
	function subscribe(fn) {
		subscribers.add(fn);
		return () => subscribers.delete(fn);
	}
	function queue() {
		return [...dirty.keys()];
	}
	function pendingIdentities() {
		const out = new Set();
		for (const [tid, el] of dirty)
			for (const id of identitiesOf(el, dirtyRoles.get(tid) || 3))
				out.add(id);
		return [...out];
	}
	function markDirty(el, mask = 3) {
		if (!el) return;
		const tid = tidOf(el);
		dirtyRoles.set(tid, (dirtyRoles.get(tid) || 0) | mask);
		if (!dirty.has(tid)) {
			dirty.set(tid, el);
			emit("turn:dirty", { tid, messageIds: identitiesOf(el, mask) });
			for (const w of [...dirtyWaiters]) {
				dirtyWaiters.delete(w);
				w.resolve({ seq, pending: queue() });
			}
		} else dirty.set(tid, el);
	}
	const textLen = (el) => {
		const p = el.querySelector(SEL.prompt);
		const a = answerOf(el);
		return (p ? p.textContent.length : 0) + (a ? a.textContent.length : 0);
	};

	// A wheel must land on the thread container, not on a nested scroller (a code
	// block or table with overscroll-behavior: contain swallows it and the walk
	// stops dead). Try the centre first, then the gutters and the top/bottom bands.
	const point = () => {
		const sc = scroller();
		const r = sc.getBoundingClientRect();
		const cands = [
			[r.left + r.width / 2, r.top + r.height / 2],
			[r.left + r.width / 2, r.top + 24],
			[r.left + r.width / 2, r.top + r.height - 24],
			[r.left + 24, r.top + r.height / 2],
			[r.left + r.width - 24, r.top + r.height / 2],
		];
		for (const c of cands) {
			const x = Math.round(c[0]),
				y = Math.round(c[1]);
			const el = document.elementFromPoint(x, y);
			if (!el) continue;
			let n = el,
				blocked = false;
			while (n && n !== sc && n !== document.body) {
				const cs = getComputedStyle(n);
				if (
					(cs.overflowY === "auto" || cs.overflowY === "scroll") &&
					n.scrollHeight > n.clientHeight + 4
				) {
					blocked = true;
					break;
				}
				n = n.parentElement;
			}
			if (!blocked) return { x: x, y: y };
		}
		return {
			x: Math.round(r.left + r.width / 2),
			y: Math.round(r.top + r.height / 2),
		};
	};

	// Only inspect affected subtrees. The document observer below only detects a replaced scroller.
	function turnOf(node) {
		const el = node?.nodeType === 1 ? node : node?.parentElement;
		return el?.closest(SEL.turn) || null;
	}
	function affectedRole(turn, target) {
		if (!target) return 3;
		const p = turn.querySelector(SEL.prompt),
			a = answerOf(turn);
		if (p && (p === target || p.contains(target))) return 1;
		if (a && (a === target || a.contains(target))) return 2;
		return 3;
	}
	function register(el) {
		const tid = tidOf(el);
		if (mounted.has(tid)) return;
		mounted.set(tid, el);
		ro.observe(el);
		io.observe(el);
		const a = archive.get(tid) || {
			ord: ordSeq++,
			top: null,
			height: 0,
			keys: [],
		};
		archive.set(tid, a);
		markDirty(el);
		emit("turn:mounted", { tid, messageIds: identitiesOf(el) });
	}
	function unregister(el) {
		const tid = tids.get(el);
		if (tid === undefined || !mounted.has(tid)) return;
		ro.unobserve(el);
		io.unobserve(el);
		mounted.delete(tid);
		visible.delete(tid);
		// Keep an already-dirty detached turn until harvest. Do not silently drop it on virtualization.
		// A node recycled in place before the observer runs cannot be reconstructed from the old DOM.
		if (!dirty.has(tid)) seenLen.delete(tid);
		emit("turn:unmounted", { tid });
	}
	function visitTurns(node, fn) {
		if (node?.nodeType !== 1) return;
		if (node.matches(SEL.turn)) fn(node);
		for (const el of node.querySelectorAll(SEL.turn)) fn(el);
	}
	function isLoading(el) {
		return (
			el?.nodeType === 1 &&
			el.matches("div,span,p") &&
			!el.children.length &&
			(el.textContent || "").length < 64 &&
			(el.textContent || "").includes("Loading older messages")
		);
	}
	function scanLoading(node) {
		const el = node?.nodeType === 1 ? node : node?.parentElement;
		if (!el) return;
		if (isLoading(el)) loadingNodes.add(el);
		else loadingNodes.delete(el);
	}
	function scanLoadingTree(node) {
		if (node?.nodeType !== 1) return;
		scanLoading(node);
		for (const n of node.querySelectorAll("div,span,p")) scanLoading(n);
	}
	function publishLoading() {
		for (const n of loadingNodes)
			if (!scRef?.contains(n) || !isLoading(n)) loadingNodes.delete(n);
		const found = loadingNodes.size > 0;
		if (found !== loadingNow) {
			loadingNow = found;
			emit(found ? "loading:start" : "loading:end");
		}
		return found;
	}
	function checkLoading() {
		loadingNodes.clear();
		if (scRef) scanLoadingTree(scRef);
		return publishLoading();
	}
	function onScroll() {
		const sc = scRef;
		if (sc)
			emit("scroll", {
				top: Math.round(sc.scrollTop),
				h: sc.scrollHeight,
			});
	}
	function processMutations(records) {
		if (!records.length) return;
		metricsCount.mutationBatches++;
		let changed = false;
		for (const rec of records) {
			const target =
				rec.target?.nodeType === 1
					? rec.target
					: rec.target?.parentElement;
			if (target?.closest?.("#__sc_rail_v2,#__sc_hud_host,#__sc_host"))
				continue;
			const turn = turnOf(rec.target);
			if (turn) {
				markDirty(turn, affectedRole(turn, target));
				changed = true;
			}
			if (rec.type === "childList") {
				for (const n of rec.removedNodes)
					visitTurns(n, (el) => {
						if (!scRef?.contains(el)) {
							unregister(el);
							changed = true;
						}
					});
				for (const n of rec.addedNodes) {
					visitTurns(n, (el) => {
						if (scRef?.contains(el)) {
							register(el);
							changed = true;
						}
					});
					scanLoadingTree(n);
				}
				scanLoading(target);
			} else if (rec.type === "characterData") {
				scanLoading(target);
			}
		}
		publishLoading();
		// Outside-turn structural changes can affect scroll geometry and history loading.
		if (changed || records.some((r) => r.type === "childList"))
			emit("mutate", { n: records.length });
	}
	const mo = new MutationObserver(processMutations);
	const ro = new ResizeObserver((entries) => {
		for (const e of entries) {
			const tid = tids.get(e.target),
				height = Math.round(e.contentRect.height);
			if (e.target === scRef) emit("scroller:resize", { h: height });
			else if (tid !== undefined && mounted.has(tid)) {
				const a = archive.get(tid);
				if (a) a.height = height;
				emit("turn:resize", { tid, h: height });
			}
		}
	});
	const io = new IntersectionObserver(
		(entries) => {
			for (const e of entries) {
				const tid = tids.get(e.target);
				if (!mounted.has(tid)) continue;
				if (e.isIntersecting) {
					if (!visible.has(tid)) {
						visible.add(tid);
						emit("turn:visible", { tid });
					}
				} else if (visible.delete(tid)) emit("turn:hidden", { tid });
			}
		},
		{ threshold: [0] },
	);
	function resourceChanged(e) {
		const turn = turnOf(e.target);
		if (turn) {
			markDirty(turn, affectedRole(turn, e.target));
			emit("resource", { tid: tidOf(turn) });
		}
	}
	function attach(sc) {
		if (!sc || disposed) return false;
		if (scRef === sc) return true;
		if (scRef) {
			processMutations(mo.takeRecords());
			mo.disconnect();
			scRef.removeEventListener("scroll", onScroll);
			scRef.removeEventListener("load", resourceChanged, true);
			scRef.removeEventListener("error", resourceChanged, true);
			for (const el of [...mounted.values()]) unregister(el);
		}
		ro.disconnect();
		io.disconnect();
		scRef = sc;
		loadingNodes.clear();
		mo.observe(sc, {
			childList: true,
			subtree: true,
			characterData: true,
			attributes: true,
			attributeFilter: [
				"src",
				"srcset",
				"href",
				"alt",
				"title",
				"open",
				"aria-expanded",
				"aria-hidden",
				"class",
				"style",
				"width",
				"height",
				"viewBox",
				"fill",
				"stroke",
				"d",
				"points",
				"transform",
				"data-turn-key",
				"data-dil-message-id",
				"data-response-body",
				"data-message-id",
			],
		});
		ro.observe(sc);
		sc.addEventListener("scroll", onScroll, { passive: true });
		sc.addEventListener("load", resourceChanged, true);
		sc.addEventListener("error", resourceChanged, true);
		metricsCount.turnScans++;
		visitTurns(sc, register);
		checkLoading();
		emit("scroller:attached", { turns: mounted.size });
		return true;
	}
	function ensureScroller() {
		const s = scroller();
		if (s && s !== scRef) attach(s);
		return s;
	}
	const docObserver = new MutationObserver((records) => {
		if (
			!scRef?.isConnected ||
			scRef === document.scrollingElement ||
			records.some(
				(r) =>
					!scRef?.contains(r.target) &&
					[...r.addedNodes].some(
						(n) =>
							n.nodeType === 1 &&
							(n.matches(SEL.scroller) ||
								n.querySelector(SEL.scroller)),
					),
			)
		)
			ensureScroller();
	});
	docObserver.observe(document.documentElement, {
		childList: true,
		subtree: true,
	});
	function flushMutations() {
		ensureScroller();
		processMutations(mo.takeRecords());
	}
	function geometry() {
		const sc = ensureScroller();
		return sc
			? {
					scrollTop: Math.round(sc.scrollTop),
					scrollHeight: sc.scrollHeight,
					clientHeight: sc.clientHeight,
				}
			: { scrollTop: 0, scrollHeight: 0, clientHeight: 0 };
	}
	function snapshot() {
		flushMutations();
		const g = geometry(),
			p = scRef ? point() : { x: 0, y: 0 };
		return {
			seq,
			mounted: [...mounted.keys()],
			visible: [...visible],
			pending: queue(),
			harvested,
			keys: Math.max(doneKeys.size, seedKeys),
			drains,
			loading: loadingNow,
			aborted,
			...g,
			x: p.x,
			y: p.y,
			vw: innerWidth,
			vh: innerHeight,
			turns: mounted.size,
		};
	}
	function waitEvent(since = 0) {
		flushMutations();
		metricsCount.waitEvents++;
		if (aborted) return Promise.resolve({ aborted: true, reason: aborted });
		if (seq > since)
			return Promise.resolve({
				seq,
				pending: queue(),
				loading: loadingNow,
			});
		return new Promise((resolve) => eventWaiters.add({ since, resolve }));
	}
	function waitDirty() {
		flushMutations();
		if (aborted) return Promise.resolve({ aborted: true, reason: aborted });
		if (dirty.size) return Promise.resolve({ seq, pending: queue() });
		return new Promise((resolve) => dirtyWaiters.add({ resolve }));
	}
	// Frame guards are ceilings, not mandatory waits. Only active idle() requests use frames.
	function idle({
		frames = 3,
		guardFrames = 600,
		requireNoLoading = false,
		guardMs = 0,
	} = {}) {
		flushMutations();
		if (aborted) return Promise.resolve({ aborted: true, reason: aborted });
		frames = Math.max(1, Number(frames) || 3);
		guardFrames = Math.max(frames, Number(guardFrames) || 600);
		guardMs = Math.max(0, Number(guardMs) || 0);
		const started = Date.now();
		return new Promise((resolve) => {
			let mark = seq,
				quiet = 0,
				n = 0,
				handle = null,
				kind = null;
			const w = {
				finish(value) {
					if (kind === "raf") cancelAnimationFrame(handle);
					else if (kind === "timer") clearTimeout(handle);
					idleWaiters.delete(w);
					resolve(value);
				},
			};
			idleWaiters.add(w);
			const schedule = () => {
				if (document.visibilityState === "visible") {
					kind = "raf";
					handle = requestAnimationFrame(loop);
				} else {
					kind = "timer";
					handle = setTimeout(loop, 16);
				}
			};
			function loop() {
				if (aborted)
					return w.finish({ aborted: true, reason: aborted });
				flushMutations();
				metricsCount.idleFrames++;
				n++;
				quiet =
					seq === mark && (!requireNoLoading || !loadingNow)
						? quiet + 1
						: 0;
				mark = seq;
				if (quiet >= frames) return w.finish(snapshot());
				// A virtualiser that re-lays out a 40k px turn never goes quiet
				// for three frames in a row; a wall-clock ceiling turns a 400 ms
				// wait into a bounded one without skipping the harvest, because
				// the walk re-harvests every few steps and forces one per pass.
				if (guardMs && Date.now() - started >= guardMs)
					return w.finish({ ...snapshot(), timed: true });
				if (n >= guardFrames)
					return w.finish({ ...snapshot(), guard: true });
				schedule();
			}
			schedule();
		});
	}
	function abort(reason) {
		aborted = String(reason || "aborted");
		for (const w of [...eventWaiters]) {
			eventWaiters.delete(w);
			w.resolve({ aborted: true, reason: aborted });
		}
		for (const w of [...dirtyWaiters]) {
			dirtyWaiters.delete(w);
			w.resolve({ aborted: true, reason: aborted });
		}
		for (const w of [...idleWaiters])
			w.finish({ aborted: true, reason: aborted });
		emit("abort", { reason: aborted });
		return true;
	}
	function drain(since = 0) {
		drains++;
		if (!log.length) return [];
		return log.slice(Math.max(0, Number(since) - log[0].seq + 1));
	}
	const h = (s) => {
		let x = 5381;
		for (let i = 0; i < s.length && i < 4000; i++)
			x = ((x << 5) + x + s.charCodeAt(i)) >>> 0;
		return x.toString(36);
	};

	// Assets: clone the message into an off-screen host, swap every <img>/<svg>
	// for a text marker, then read innerText - the markers land exactly where the
	// pictures sat, so the markdown can carry them inline.
	// A standalone SVG must carry its paint: over half the inline icons in a
	// ChatGPT answer have neither fill nor stroke and paint only via CSS, so the
	// computed values are copied onto a clone, plus an intrinsic size.
	const PAINT = [
		"fill",
		"stroke",
		"stroke-width",
		"stroke-linecap",
		"stroke-linejoin",
		"fill-opacity",
		"stroke-opacity",
		"opacity",
		"color",
	];
	const serializeSvg = (svg) => {
		const c = svg.cloneNode(true);
		const needsPaint =
			!svg.getAttribute("fill") && !svg.getAttribute("stroke");
		if (needsPaint) {
			const oNodes = [svg].concat(
				Array.prototype.slice.call(svg.querySelectorAll("*")),
			);
			const cNodes = [c].concat(
				Array.prototype.slice.call(c.querySelectorAll("*")),
			);
			for (let i = 0; i < oNodes.length; i++) {
				const t = cNodes[i];
				if (!t || t.nodeType !== 1) continue;
				const cs = getComputedStyle(oNodes[i]);
				for (const p of PAINT) {
					const v = cs.getPropertyValue(p);
					if (v) t.setAttribute(p, v);
				}
			}
		}
		const r = svg.getBoundingClientRect();
		if (r.width) c.setAttribute("width", String(Math.round(r.width)));
		if (r.height) c.setAttribute("height", String(Math.round(r.height)));
		if (!c.getAttribute("xmlns"))
			c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
		const out = c.outerHTML;
		return out;
	};

	// DOM -> Markdown. ChatGPT renders markdown into React components plus a
	// data-d-component DSL; innerText loses headings, tables (as tabs) and fences,
	// so the structure is serialised instead. Asset markers are text nodes by the
	// time this runs, so images stay exactly where they sat.

	// Zero-width and BOM characters are invisible in the DOM but not in a hash, so
	// every string the archive stores is stripped of them. The set is spelled out
	// because the page engine carries no pattern machinery of its own.
	const isZeroWidth = (c) =>
		c === "\u200b" ||
		c === "\u200c" ||
		c === "\u200d" ||
		c === "\u200e" ||
		c === "\u200f" ||
		c === "\u2060" ||
		c === "\ufeff";
	const stripZeroWidth = (s) => {
		let out = "";
		for (const c of s) if (!isZeroWidth(c)) out += c;
		return out;
	};
	// The whitespace the old pattern folded was JavaScript's, not ASCII: NBSP and the
	// Unicode spaces were part of it, and a text node that keeps one hashes
	// differently from the same text that folded it.
	const isWs = (c) =>
		c === " " ||
		c === "	" ||
		c === "\n" ||
		c === "\r" ||
		c === "\f" ||
		c === "\v" ||
		c === "\u00a0" ||
		c === "\u1680" ||
		(c >= "\u2000" && c <= "\u200a") ||
		c === "\u2028" ||
		c === "\u2029" ||
		c === "\u202f" ||
		c === "\u205f" ||
		c === "\u3000" ||
		c === "\ufeff";
	// Collapse every whitespace run to one space, keeping one at each end: callers
	// trim, so a leading or trailing space has to survive here to be trimmed there.
	const squeezeSpace = (s) => {
		let out = "";
		let space = false;
		for (const c of s) {
			if (isWs(c)) {
				space = true;
				continue;
			}
			if (space) out += " ";
			space = false;
			out += c;
		}
		return space ? out + " " : out;
	};
	// Trailing spaces and tabs never survive into a fenced block or a table cell.
	const stripLineEnds = (s) =>
		s
			.split("\n")
			.map((line) => {
				let end = line.length;
				while (
					end > 0 &&
					(line[end - 1] === " " || line[end - 1] === "	")
				)
					end--;
				return line.slice(0, end);
			})
			.join("\n");
	// A code block is fenced without the blank lines the source box wraps it in.
	const trimNewlines = (s) => {
		let a = 0;
		let b = s.length;
		while (a < b && s[a] === "\n") a++;
		while (b > a && s[b - 1] === "\n") b--;
		return s.slice(a, b);
	};
	const fold = (s) => String(s == null ? "" : s).toLowerCase();
	// A testid that mentions copy, feedback, action or button marks chrome, not
	// content. Four substring probes beat a pattern here, and the page can carry them.
	const CHROME_WORDS = ["copy", "feedback", "action", "button"];
	const isChromeTestId = (id) => {
		const t = fold(id);
		for (const w of CHROME_WORDS) if (t.indexOf(w) >= 0) return true;
		return false;
	};
	const clean = (t) => stripZeroWidth(String(t || ""));
	const BT = String.fromCharCode(96);
	const FENCE = BT + BT + BT;
	const BLOCK = {
		div: 1,
		p: 1,
		section: 1,
		article: 1,
		ul: 1,
		ol: 1,
		li: 1,
		table: 1,
		thead: 1,
		tbody: 1,
		tr: 1,
		td: 1,
		th: 1,
		pre: 1,
		blockquote: 1,
		hr: 1,
		h1: 1,
		h2: 1,
		h3: 1,
		h4: 1,
		h5: 1,
		h6: 1,
		header: 1,
		footer: 1,
		main: 1,
		figure: 1,
		figcaption: 1,
		details: 1,
		summary: 1,
	};
	const skipChrome = (el) => {
		if (!el.getAttribute) return false;
		if (el.getAttribute("aria-hidden") === "true") return true;
		const cls = String(el.className || "");
		if (cls.indexOf("sr-only") >= 0) return true;
		const tid = el.getAttribute("data-testid") || "";
		if (tid && isChromeTestId(tid)) return true;
		return false;
	};
	const inlineMd = (node, pre) => {
		if (node.nodeType === 3) {
			const t = clean(node.nodeValue);
			return pre ? t : squeezeSpace(t);
		}
		if (node.nodeType !== 1) return "";
		const el = node;
		if (skipChrome(el)) return "";
		const tag = el.tagName.toLowerCase();
		if (tag === "br") return "\n";
		if (tag === "img") return "";
		const inner = Array.prototype.map
			.call(el.childNodes, (c) => inlineMd(c, pre || tag === "code"))
			.join("");
		if (!inner.trim()) return inner;
		if (tag === "strong" || tag === "b") return "**" + inner.trim() + "**";
		if (tag === "em" || tag === "i") return "*" + inner.trim() + "*";
		if (tag === "del" || tag === "s") return "~~" + inner.trim() + "~~";
		if (tag === "code") return BT + inner.split(BT).join("").trim() + BT;
		if (tag === "a") {
			const href = el.getAttribute("href") || "";
			const linkable =
				href.startsWith("http:") ||
				href.startsWith("https:") ||
				href.startsWith("/");
			return href && linkable
				? "[" + inner.trim() + "](" + href + ")"
				: inner;
		}
		return inner;
	};
	// Language labels ChatGPT prints on a code block's toolbar. A set, not a pattern:
	// the label has to be a whole one of these, and this is the whole list the
	// archive knows how to name.
	const LANGS = new Set([
		"rust",
		"typescript",
		"javascript",
		"python",
		"bash",
		"shell",
		"sh",
		"zsh",
		"json",
		"toml",
		"markdown",
		"plain text",
		"text",
		"sql",
		"html",
		"css",
		"scss",
		"yaml",
		"yml",
		"go",
		"c",
		"c++",
		"c#",
		"java",
		"diff",
		"xml",
		"tsx",
		"jsx",
	]);
	const preish = (n) => {
		try {
			return (
				String(getComputedStyle(n).whiteSpace || "").indexOf("pre") ===
				0
			);
		} catch (e) {
			return false;
		}
	};
	// This build's code block is div[data-code-block] > toolbar + div[data-code-block-source],
	// and often has no <pre> anywhere. An inline <code> whose computed white-space is
	// pre is a block too.
	const codeBlockOf = (el) => {
		const tag = el.tagName.toLowerCase();
		if (
			tag === "pre" ||
			el.hasAttribute("data-code-block") ||
			el.hasAttribute("data-code-block-source")
		)
			return el;
		const code = el.querySelector("code");
		if (code && preish(code)) return el;
		return null;
	};
	// `language-<label>` sits on the block or on its inner <code>. The first label
	// with at least one character wins, which is what the old global search did.
	const isLangChar = (c) =>
		(c >= "a" && c <= "z") ||
		(c >= "A" && c <= "Z") ||
		(c >= "0" && c <= "9") ||
		c === "+" ||
		c === "#" ||
		c === "-";
	const matchesAt = (s, at, word) => {
		for (let k = 0; k < word.length; k++)
			if (fold(s[at + k]) !== word[k]) return false;
		return true;
	};
	const languageIn = (s) => {
		const key = "language-";
		for (let at = 0; at + key.length <= s.length; at++) {
			if (!matchesAt(s, at, key)) continue;
			const from = at + key.length;
			let end = from;
			while (end < s.length && isLangChar(s[end])) end++;
			if (end > from) return s.slice(from, end);
		}
		return "";
	};
	const codeBlockMd = (el) => {
		const box = el.closest("[data-code-block]") || el;
		const src =
			box.querySelector("[data-code-block-source]") ||
			box.querySelector("pre") ||
			box.querySelector("code") ||
			el;
		const body = trimNewlines(clean(src.textContent));
		let lang = "";
		for (const n of box.querySelectorAll("div,span,button")) {
			if (src.contains(n) || n.children.length) continue;
			const t = (n.textContent || "").trim();
			if (t && t.length < 24 && LANGS.has(fold(t))) {
				lang = t.toLowerCase().replace("plain text", "text");
				break;
			}
		}
		if (!lang) {
			const found = languageIn(
				String(src.className || "") +
					" " +
					String((src.querySelector("code") || {}).className || ""),
			);
			if (found) lang = found.toLowerCase();
		}
		return FENCE + lang + "\n" + body + "\n" + FENCE;
	};
	const hasBlockChild = (el) => {
		for (const c of el.children)
			if (BLOCK[c.tagName.toLowerCase()]) return true;
		return false;
	};
	const blocksMd = (root) => {
		const out = [];
		const push = (s) => {
			const t = stripLineEnds(String(s == null ? "" : s)).trim();
			if (t) out.push(t);
		};
		const walk = (el) => {
			for (const child of Array.prototype.slice.call(el.childNodes)) {
				if (child.nodeType === 3) {
					push(clean(child.nodeValue));
					continue;
				}
				if (child.nodeType !== 1) continue;
				if (skipChrome(child)) continue;
				const tag = child.tagName.toLowerCase();
				const dc = child.getAttribute("data-d-component") || "";
				const cb = codeBlockOf(child);
				if (cb) {
					push(codeBlockMd(cb));
					continue;
				}
				const heading =
					tag.length === 2 &&
					tag[0] === "h" &&
					tag[1] >= "1" &&
					tag[1] <= "6";
				if (heading) {
					push(
						"#".repeat(Number(tag[1])) +
							" " +
							inlineMd(child).trim(),
					);
					continue;
				}
				if (tag === "table" || dc === "table") {
					const rows = [];
					for (const tr of child.querySelectorAll(
						"tr, [data-d-component='table-row']",
					)) {
						const cells = Array.prototype.map.call(
							tr.querySelectorAll(
								"td, th, [data-d-component='table-cell']",
							),
							(c) => inlineMd(c).trim().split("|").join("\\|"),
						);
						if (cells.length) rows.push(cells);
					}
					if (rows.length) {
						const head = rows[0];
						push(
							"| " +
								head.join(" | ") +
								" |\n| " +
								head.map(() => "---").join(" | ") +
								" |" +
								(rows.length > 1
									? "\n" +
										rows
											.slice(1)
											.map(
												(r) =>
													"| " + r.join(" | ") + " |",
											)
											.join("\n")
									: ""),
						);
						continue;
					}
				}
				if (tag === "ul" || tag === "ol" || dc === "list") {
					const ordered = tag === "ol";
					let i = 0;
					for (const li of child.querySelectorAll(
						":scope > li, :scope > [data-d-component='list-item']",
					)) {
						i++;
						const body = inlineMd(li).trim();
						if (body) push((ordered ? i + ". " : "- ") + body);
					}
					continue;
				}
				if (tag === "blockquote") {
					push("> " + inlineMd(child).trim());
					continue;
				}
				if (tag === "hr" || dc === "divider") {
					push("---");
					continue;
				}
				if (dc === "title") {
					push("### " + inlineMd(child).trim());
					continue;
				}
				if (dc === "caption") {
					push("*" + inlineMd(child).trim() + "*");
					continue;
				}
				if (tag === "p") {
					push(inlineMd(child).trim());
					continue;
				}
				if (hasBlockChild(child)) {
					walk(child);
					continue;
				}
				push(inlineMd(child).trim());
			}
		};
		walk(root);
		return out.join("\n\n");
	};

	const assetText = (el) => {
		// pair originals with clones by document order: computed style and
		// naturalWidth only exist on the live nodes, the markers are written on the copy
		const origImgs = Array.prototype.slice.call(el.querySelectorAll("img"));
		const origSvgs = Array.prototype.slice.call(el.querySelectorAll("svg"));
		const clone = el.cloneNode(true);
		const assets = [];
		const record = (kind, src, extra) => {
			const i = assets.length;
			const payload = (extra && extra.svg) || src || "";
			// stable id: the same icon in two messages carries the same id, so the
			// collection stage can key on it instead of re-deriving from bytes
			const id = "a" + h(kind + "|" + payload).slice(0, 16);
			assets.push({
				i: i,
				id: id,
				kind: kind,
				src: src,
				alt: (extra && extra.alt) || "",
				w: (extra && extra.w) || 0,
				h: (extra && extra.h) || 0,
				svg: (extra && extra.svg) || "",
			});
			return i;
		};
		// An icon is chrome, not content: it is still written to assets/ and listed
		// in the manifest, but never inlined into the markdown. Nothing that sits
		// inside a link or a button is inlined either - that is where citation
		// favicons and copy/chevron buttons live.
		const isIcon = (w, h) => w > 0 && h > 0 && w <= 32 && h <= 32;
		const chromeCtx = (n) =>
			Boolean(n && n.closest && n.closest("a,button,[role='button']"));
		const cloneImgs = Array.prototype.slice.call(
			clone.querySelectorAll("img"),
		);
		for (let k = 0; k < cloneImgs.length; k++) {
			const cimg = cloneImgs[k];
			const oimg = origImgs[k] || null;
			const src =
				(oimg && (oimg.currentSrc || oimg.src)) ||
				cimg.getAttribute("src") ||
				"";
			const extra = {
				alt:
					(oimg && oimg.getAttribute("alt")) ||
					cimg.getAttribute("alt") ||
					"",
				w:
					(oimg && oimg.naturalWidth) ||
					Number(cimg.getAttribute("width")) ||
					0,
				h:
					(oimg && oimg.naturalHeight) ||
					Number(cimg.getAttribute("height")) ||
					0,
			};
			const icon = chromeCtx(oimg || cimg) || isIcon(extra.w, extra.h);
			const idx = record(icon ? "icon" : "img", src, extra);
			if (icon) cimg.remove();
			else
				cimg.replaceWith(
					document.createTextNode("\u27e6A:" + idx + "\u27e7"),
				);
		}
		const cloneSvgs = Array.prototype.slice.call(
			clone.querySelectorAll("svg"),
		);
		for (let k = 0; k < cloneSvgs.length; k++) {
			const csvg = cloneSvgs[k];
			if (csvg.closest("img")) continue;
			const osvg = origSvgs[k] || csvg;
			const vb = csvg.getAttribute("viewBox") || "";
			const r = osvg.getBoundingClientRect
				? osvg.getBoundingClientRect()
				: { width: 0, height: 0 };
			const icon =
				// size alone is not evidence of chrome: a 16 px glyph in a diagram
				// is content, and treating it as an icon deleted it from the text.
				// Only a node inside a link or a button is chrome.
				chromeCtx(osvg);
			const idx = record(icon ? "icon" : "svg", "", {
				svg: serializeSvg(osvg),
				alt: vb,
				w: Math.round(r.width),
				h: Math.round(r.height),
			});
			if (icon) csvg.remove();
			else
				csvg.replaceWith(
					document.createTextNode("\u27e6A:" + idx + "\u27e7"),
				);
		}
		const text = blocksMd(clone);
		return { text: text, assets: assets };
	};

	// Activity disclosures ("Worked for 2m 23s") sit in the TURN, above the answer
	// body, so they are outside [data-response-body]. Read them from the turn and
	// expand collapsed ones first - a collapsed panel is often not mounted at all.
	const activityOf = (turn) => {
		const out = [];
		for (const btn of turn.querySelectorAll(
			"[data-turn-disclosure-button]",
		)) {
			const label = (btn.innerText || "").trim();
			const panel = btn.parentElement
				? btn.parentElement.nextElementSibling
				: null;
			const text = panel ? (panel.innerText || "").trim() : "";
			out.push({
				label: label,
				expanded: btn.getAttribute("aria-expanded") === "true",
				chars: text.length,
				text: text,
			});
		}
		return out;
	};

	const expandDisclosures = () => {
		let clicked = 0;
		for (const btn of document.querySelectorAll(
			"[data-turn-disclosure-button][aria-expanded='false']",
		)) {
			try {
				btn.click();
				clicked++;
			} catch (e) {}
		}
		return clicked;
	};

	function extractRecords(el, tid, mask, withHtml, seen) {
		const records = [];
		const add = (body, role) => {
			const x = assetText(body),
				text = x.text,
				id = messageIdOf(body);
			// Preserve v97 fallback keys for compatibility with existing journals.
			const key =
				role === "user"
					? "u" + h(text) + ":" + text.length
					: id || "a" + h(text) + ":" + text.length;
			const r = {
				key,
				tid,
				msgId: id,
				role,
				text,
				assets: x.assets,
				isNew: !seen.has(key),
				html: withHtml ? body.outerHTML : "",
			};
			if (role === "assistant") r.activity = activityOf(el);
			records.push(r);
		};
		if (mask & 1) {
			const p = el.querySelector(SEL.prompt);
			if (p) add(p, "user");
		}
		if (mask & 2) {
			const a = answerOf(el);
			if (a) add(a, "assistant");
		}
		return records;
	}
	// Read-only diagnostic extraction; does not consume dirty state or acknowledge records.
	function peekMounted(withHtml = true) {
		flushMutations();
		const records = [];
		for (const [tid, el] of mounted)
			records.push(...extractRecords(el, tid, 3, withHtml, doneKeys));
		return records;
	}
	// Dirty turns only, including retained detached turns. Extraction still uses the original
	// Markdown/asset/activity serializers, so archive assembly receives the same schema.
	function harvest(seenArr = [], withHtml = true, force = false) {
		flushMutations();
		const seen = new Set(seenArr || []),
			out = [];
		const work = new Map(dirty),
			masks = new Map(dirtyRoles);
		if (force)
			for (const [tid, el] of mounted) {
				work.set(tid, el);
				masks.set(tid, 3);
			}
		try {
			for (const [tid, el] of work) {
				const len = textLen(el),
					prev = seenLen.get(tid);
				const arch = archive.get(tid);
				if (arch && el.isConnected && scRef) {
					const r = el.getBoundingClientRect(),
						sr = scRef.getBoundingClientRect();
					arch.top = Math.round(r.top - sr.top + scRef.scrollTop);
					arch.height = Math.round(r.height);
				}
				const mask = masks.get(tid) || 3,
					records = extractRecords(el, tid, mask, withHtml, seen);
				seenLen.set(tid, len);
				lastHarvest.set(tid, {
					delta: prev === undefined ? len : len - prev,
					chars: len,
				});
				if (arch) {
					const keys = arch.keysByRole || {};
					for (const role of ["user", "assistant"])
						if (mask & (role === "user" ? 1 : 2)) delete keys[role];
					for (const r of records) keys[r.role] = r.key;
					arch.keysByRole = keys;
					arch.keys = Object.values(keys);
				}
				for (const r of records) {
					out.push(r);
					doneKeys.add(r.key);
					harvested++;
					emit("harvest", {
						tid,
						role: r.role,
						key: r.key,
						msgId: r.msgId,
						chars: r.text.length,
					});
				}
				dirty.delete(tid);
				dirtyRoles.delete(tid);
				if (!mounted.has(tid)) {
					seenLen.delete(tid);
					lastHarvest.delete(tid);
				}
				metricsCount.extractedTurns++;
				metricsCount.extractedMessages += records.length;
				emit("turn:clean", { tid });
			}
		} catch (e) {
			for (const [tid, el] of work) {
				dirty.set(tid, el);
				dirtyRoles.set(
					tid,
					(dirtyRoles.get(tid) || 0) | (masks.get(tid) || 3),
				);
			}
			throw e;
		}
		return out;
	}
	function diagnostics() {
		const g = geometry(),
			rows = [];
		for (const [tid, el] of mounted) {
			if (rows.length >= 8) break;
			const a = answerOf(el),
				p = el.querySelector(SEL.prompt),
				lh = lastHarvest.get(tid),
				arch = archive.get(tid);
			rows.push({
				tid,
				uid: messageIdOf(a) || messageIdOf(p),
				key: arch?.keys[0] || "",
				height: arch?.height || 0,
				chars: lh?.chars ?? null,
				delta: lh?.delta || 0,
				state: dirty.has(tid) ? "queued" : lh ? "done" : "mounted",
			});
		}
		return {
			seq,
			...g,
			mounted: mounted.size,
			visible: visible.size,
			pending: dirty.size,
			keys: Math.max(doneKeys.size, seedKeys),
			expect: expectTotal,
			loading: loadingNow,
			aborted,
			syncOn,
			rows,
		};
	}
	function inspectAt(target) {
		const el = turnOf(target);
		if (!el) return null;
		const tid = tids.get(el),
			p = el.querySelector(SEL.prompt),
			a = answerOf(el);
		return {
			tid,
			state: dirty.has(tid)
				? "queued"
				: lastHarvest.has(tid)
					? "done"
					: "mounted",
			promptChars: p?.textContent.length || 0,
			answerChars: a?.textContent.length || 0,
			uid: messageIdOf(a),
			key: archive.get(tid)?.keys[0] || "",
		};
	}
	function navigate({ messageId, exchange, exchangeCount } = {}) {
		flushMutations();
		if (messageId)
			for (const el of mounted.values())
				for (const body of [el.querySelector(SEL.prompt), answerOf(el)])
					if (body && messageIdOf(body) === messageId) {
						body.scrollIntoView({
							block: "center",
							behavior: "instant",
						});
						return { exact: true, moved: true };
					}
		const sc = ensureScroller();
		if (!sc || !exchangeCount) return { exact: false, moved: false };
		const frac =
			exchangeCount > 1
				? Math.max(0, Math.min(1, exchange / (exchangeCount - 1)))
				: 0;
		sc.scrollTop = frac * Math.max(0, sc.scrollHeight - sc.clientHeight);
		return { exact: false, moved: true };
	}
	function coverage() {
		return {
			keys: Math.max(seedKeys, doneKeys.size),
			expected: expectTotal,
			pct: expectTotal
				? Math.min(
						100,
						Math.round(
							(100 * Math.max(seedKeys, doneKeys.size)) /
								expectTotal,
						),
					)
				: 0,
			turns: Math.max(seedTurns, archive.size),
		};
	}
	function seed(o = {}) {
		if (Number.isFinite(o.keys)) seedKeys = o.keys;
		if (Number.isFinite(o.turns)) seedTurns = o.turns;
		emit("seed");
		return { keys: seedKeys, turns: seedTurns };
	}
	function expect(n) {
		expectTotal = Number(n) || 0;
		emit("expect");
		return expectTotal;
	}
	function sync(on) {
		syncOn = !!on;
		emit("sync", { on: syncOn });
		if (!syncOn)
			for (const w of [...dirtyWaiters]) {
				dirtyWaiters.delete(w);
				w.resolve({ paused: true, seq });
			}
		return syncOn;
	}
	function install() {
		if (disposed) return { ok: false, reason: "disposed" };
		const sc = ensureScroller();
		if (!sc) return { ok: false, reason: "no scroller" };
		aborted = null;
		for (const el of mounted.values()) markDirty(el);
		emit("install", { turns: mounted.size });
		return { ok: true, snapshot: snapshot() };
	}
	function dispose() {
		abort("disposed");
		disposed = true;
		mo.disconnect();
		ro.disconnect();
		io.disconnect();
		docObserver.disconnect();
		lifecycle.abort();
		scRef?.removeEventListener("scroll", onScroll);
		scRef?.removeEventListener("load", resourceChanged, true);
		scRef?.removeEventListener("error", resourceChanged, true);
		subscribers.clear();
		mounted.clear();
		dirty.clear();
		dirtyRoles.clear();
		visible.clear();
	}
	// Legacy tooling facade. Presentation lives exclusively in BrowserRailEngine.
	const rail = () => window.__scRailV2;
	window.__sc = {
		version: 98,
		install,
		dispose,
		snapshot,
		queue,
		point,
		drain,
		idle,
		harvest,
		peekMounted,
		abort,
		emit,
		checkLoading,
		expect,
		seed,
		subscribe,
		pendingIdentities,
		diagnostics,
		inspectAt,
		navigate,
		geometry,
		activityOf,
		expandDisclosures,
		waitEvent,
		waitDirty,
		sync,
		coverage,
		metrics: () => ({
			...geometry(),
			...diagnostics(),
			...metricsCount,
			st: geometry().scrollTop,
			sh: geometry().scrollHeight,
			ch: geometry().clientHeight,
		}),
		turnTops: () =>
			[...archive.entries()].map(([tid, a]) => ({
				tid,
				ord: a.ord,
				top: a.top,
				h: a.height,
			})),
		hudConfig: (patch) => rail()?.config(patch) || { mounted: false },
		hudInfo: () => rail()?.info() || { mounted: false },
		hudOff: () => rail()?.showHud(false) ?? true,
		railTry: () => rail()?.info() || { mounted: false },
		hud: {
			render: () => rail()?.invalidate(),
			mount: () => rail()?.showHud(true),
		},
		// Old Node positional setters are intentionally not supported: no competing renderer.
		applyBands: () => ({
			ok: false,
			reason: "use BrowserRailEngine.reset/patch",
		}),
		applyPos: () => ({
			ok: false,
			reason: "rail geometry is browser-local",
		}),
	};
	return install();
})();
