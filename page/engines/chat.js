(() => {
	"use strict";
	const old = globalThis.__scChatV2;
	if (old) old.dispose();
	const agent = globalThis.__sc;
	if (!agent) throw Error("page/agent.js chat core must be installed first");
	const epoch = Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) =>
		x.toString(16).padStart(8, "0"),
	).join("");
	let next = 0,
		pending = null,
		disposed = false,
		running = null,
		cursor = 0;
	const accepted = new Map(),
		localSubscribers = new Set();
	let inFlightIds = [];
	// set by push(): releases a page-side credit wait. One writer, one slot.
	let pushCredit = null;
	const notify = () => {
		for (const fn of localSubscribers) {
			try {
				fn({ type: "packet" });
			} catch (e) {
				console.error(e);
			}
		}
	};
	// Compare complete observations, not just text length. Geometry is not identity.
	const sig = async (r) => {
		const value = JSON.stringify([
			r.role,
			r.msgId,
			r.text,
			r.html,
			r.assets,
			r.links,
			r.activity,
		]);
		if (!crypto.subtle) return value;
		try {
			const digest = await crypto.subtle.digest(
				"SHA-256",
				new TextEncoder().encode(value),
			);
			return Array.from(new Uint8Array(digest), (x) =>
				x.toString(16).padStart(2, "0"),
			).join("");
		} catch {
			return value;
		}
	};
	function ack(id) {
		if (pending && pending.id === id) {
			for (const [k, v] of pending.signatures) accepted.set(k, v);
			cursor = pending.cursor;
			pending = null;
			notify();
		}
	}
	async function pull({
		ackId = null,
		after = 0,
		force = false,
		withHtml = true,
		expand = false,
	} = {}) {
		if (disposed) throw Error("chat engine disposed");
		ack(ackId);
		if (pending) return pending.wire;
		if (running) return running;
		running = (async () => {
			if (expand && agent.expandDisclosures?.()) {
				const settled = await agent.idle({
					frames: 3,
					guardFrames: 120,
				});
				if (settled?.aborted)
					throw Error("chat capture aborted: " + settled.reason);
			}
			// The core extracts dirty turns; the packet layer suppresses identical revisions.
			const raw = await agent.harvest([], withHtml, force);
			inFlightIds = (raw || []).map((r) => r?.msgId).filter(Boolean);
			notify();
			const records = [],
				signatures = [];
			for (const r of raw || []) {
				if (!r || typeof r.key !== "string") continue;
				const v = await sig(r);
				if (force || accepted.get(r.key) !== v) {
					records.push(r);
					signatures.push([r.key, v]);
				}
			}
			const events = (await agent.drain(Math.max(cursor, after))) || [];
			const end = events.reduce(
				(n, e) => Math.max(n, Number(e.seq) || 0),
				Math.max(cursor, after),
			);
			const wire = { epoch, id: ++next, records, events, cursor: end };
			pending = { id: wire.id, signatures, cursor: end, wire };
			inFlightIds = [];
			notify();
			return wire;
		})();
		try {
			return await running;
		} finally {
			running = null;
		}
	}
	function scroller() {
		return (
			document.querySelector(".thread-scroll-container") ||
			document.scrollingElement
		);
	}
	function navigate({ messageId, exchange, exchangeCount }) {
		if (agent.navigate)
			return agent.navigate({ messageId, exchange, exchangeCount });
		if (messageId) {
			const el = document.querySelector(
				`[data-message-id="${CSS.escape(messageId)}"]`,
			);
			if (el) {
				el.scrollIntoView({ block: "center", behavior: "instant" });
				return { exact: true };
			}
		}
		const s = scroller();
		if (!s || !exchangeCount) return { exact: false, moved: false };
		const frac =
			exchangeCount > 1
				? Math.max(0, Math.min(1, exchange / (exchangeCount - 1)))
				: 0;
		s.scrollTop = frac * Math.max(0, s.scrollHeight - s.clientHeight);
		return { exact: false, moved: true };
	}
	globalThis.__scChatV2 = {
		version: 2,
		epoch,
		pull,
		ack,
		navigate,
		wait: (seq) => agent.waitEvent(seq),
		waitCapture({ ackId = null, after = 0 } = {}) {
			ack(ackId);
			if (pending) return { seq: cursor, replay: true };
			return agent.waitDirty ? agent.waitDirty() : agent.waitEvent(after);
		},
		idle: (opts) => agent.idle(opts),
		async idleDrain(opts, after) {
			const snapshot = await agent.idle(opts);
			if (snapshot?.aborted) return { snapshot, events: [] };
			return { snapshot, events: (await agent.drain(after)) || [] };
		},
		snapshot: () => agent.snapshot(),
		/**
		 * Page-driven walk. The page scrolls itself, waits its own quiet frames,
		 * extracts, and pushes each packet through the Runtime binding, so a step
		 * costs no round-trip. Node credits every `budget` packets, which is the
		 * only backpressure: the page cannot run ahead of the journal.
		 */
		async push({
			step = 0.4,
			frames = 1,
			guardMs = 150,
			budget = 6,
			maxSteps = 9000,
		} = {}) {
			const emit = (obj) => {
				try {
					globalThis.__scEmit?.(JSON.stringify(obj));
				} catch (e) {
					/* a closed binding must not kill the walk */
				}
			};
			if (!globalThis.__scEmit) return { error: "no binding" };
			const s = scroller();
			if (!s) return { error: "no scroller" };
			const hop = Math.max(
				120,
				Math.round(s.clientHeight * (Number(step) || 0.4)),
			);
			let gate = null;
			pushCredit = () => {
				const g = gate;
				gate = null;
				if (g) g();
			};
			s.scrollTop = 0;
			await agent.idle({ frames, guardFrames: 120, guardMs });
			let ackId = null;
			let outstanding = 0;
			let steps = 0;
			let keys = 0;
			let lastKeys = -1;
			let stalls = 0;
			for (;;) {
				const wire = await pull({
					ackId,
					expand: true,
					withHtml: true,
					force: false,
				});
				ackId = wire.id;
				keys += wire.records.length;
				// an empty packet is pure overhead: the page would otherwise emit
				// one per frame while it scrolls through a turn it already sent
				if (wire.records.length) emit({ kind: "packet", wire });
				if (++outstanding >= budget) {
					emit({ kind: "credit" });
					await new Promise((r) => {
						gate = r;
					});
					outstanding = 0;
				}
				const before = s.scrollTop;
				s.scrollBy(0, hop);
				await agent.idle({ frames, guardFrames: 120, guardMs });
				steps++;
				const atBottom =
					s.scrollTop + s.clientHeight >= s.scrollHeight - 4;
				stalls = s.scrollTop === before ? stalls + 1 : 0;
				if ((stalls >= 1 && atBottom) || stalls >= 3) break;
				if (steps >= maxSteps) break;
			}
			const last = await pull({
				ackId,
				expand: false,
				withHtml: true,
				force: false,
			});
			keys += last.records.length;
			emit({ kind: "packet", wire: last });
			emit({ kind: "done", steps, keys });
			return { steps, keys };
		},
		credit() {
			if (typeof pushCredit === "function") pushCredit();
			return true;
		},
		subscribe: (fn) => {
			const off = agent.subscribe?.(fn) || (() => {});
			localSubscribers.add(fn);
			return () => {
				off();
				localSubscribers.delete(fn);
			};
		},
		pendingIdentities: () => [
			...new Set([
				...(agent.pendingIdentities?.() || []),
				...inFlightIds,
				...(pending?.wire.records || [])
					.map((r) => r.msgId)
					.filter(Boolean),
			]),
		],
		diagnostics: () => agent.diagnostics?.() || null,
		inspectAt: (target) => agent.inspectAt?.(target) || null,
		dispose() {
			disposed = true;
			accepted.clear();
			pending = null;
			inFlightIds = [];
			localSubscribers.clear();
		},
	};
	return { ok: true, epoch };
})();
