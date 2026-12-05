import { randomUUID } from "node:crypto";
import fs from "node:fs";

const SOURCE = fs.readFileSync(
	new URL("../../page/engines/rail.js", import.meta.url),
	"utf8",
);

/** JS `\s`, the set the old collapse matched - wider than ASCII. */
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

/** `replace(/\s+/g, " ").trim()`: one space between words, nothing at the edges. */
const norm = (s) => {
	const src = String(s || "");
	let out = "";
	let space = false;
	for (let i = 0; i < src.length; i++) {
		if (isWs(src[i])) {
			space = out.length > 0;
			continue;
		}
		if (space) out += " ";
		space = false;
		out += src[i];
	}
	return out;
};
const identity = (m) => m.messageId || m.nodeId || "";
export const BandState = Object.freeze({
	hidden: 0,
	unseen: 1,
	queued: 2,
	captured: 3,
});

// Owns the payload model and durable capture status. The browser owns geometry.
export class NodeRailEngine {
	constructor(cdp, spine) {
		this.cdp = cdp;
		this.epoch = randomUUID();
		this.revision = 0;
		this.messages = [];
		this.bands = [];
		this.byId = new Map();
		this.users = [];
		this.dirty = new Map();
		this.captured = new Set();
		this.keyOrd = new Map();
		this.pendingKeys = new Set();
		this.chain = Promise.resolve();
		this.visible = true;
		this.installed = false;
		this.sentLength = 0;
		this.exchange = -1;
		this.expectedOverride = null;
		this.renderable = 0;
		this.stats = {
			expected: 0,
			captured: 0,
			observations: 0,
			exchangeCount: 0,
			unmatched: 0,
		};
		this.statsDirty = true;
		this.lastStats = {};
		this.needsReset = false;
		this.extendSpine(spine);
	}
	extendSpine(spine) {
		const next = spine.messages || [];
		if (next.length < this.messages.length)
			throw Error("spine was shortened; restart with the new spine");
		for (let i = 0; i < this.messages.length; i++) {
			const a = this.messages[i],
				b = next[i];
			if (
				identity(a) !== identity(b) ||
				a.role !== b.role ||
				Boolean(a.rendered) !== Boolean(b.rendered) ||
				a.text !== b.text
			)
				throw Error(
					`spine prefix changed at ordinal ${i}; restart with the new spine`,
				);
		}
		const before = this.messages.length;
		for (let i = before; i < next.length; i++) {
			const m = next[i];
			this.messages.push({ ...m });
			if (m.role === "user") {
				this.exchange++;
				this.users.push({ i, t: norm(m.text) });
			}
			if (m.messageId) this.byId.set(m.messageId, i);
			if (m.rendered) this.renderable++;
			this.bands.push({
				role: m.role,
				exchange: Math.max(0, this.exchange),
				messageId: m.messageId || "",
				state: m.rendered ? BandState.unseen : BandState.hidden,
			});
		}
		this.stats.expected = this.expectedOverride ?? this.renderable;
		this.stats.exchangeCount = Math.max(0, this.exchange + 1);
		this.statsDirty = true;
		return { appended: next.length - before, total: next.length };
	}
	match(r) {
		if (r.msgId && this.byId.has(r.msgId)) return this.byId.get(r.msgId);
		if (r.role !== "user") return null;
		const t = norm(r.text);
		if (!t) return null;
		const exact = this.users.filter((u) => u.t === t);
		if (exact.length === 1) return exact[0].i;
		if (t.length < 16 || exact.length > 1) return null;
		const candidates = this.users.filter((u) => u.t.startsWith(t));
		return candidates.length === 1 ? candidates[0].i : null;
	}
	setBand(i, state) {
		if (!this.bands[i] || this.bands[i].state === state) return;
		this.bands[i].state = state;
		this.dirty.set(i, state);
	}
	markQueued(ordinals) {
		for (const i of ordinals)
			if (this.bands[i]?.state === BandState.unseen)
				this.setBand(i, BandState.queued);
	}
	ingest(records, observationCount) {
		for (const r of records) {
			const i = this.match(r);
			if (i === null) {
				if (!this.keyOrd.has(r.key)) this.pendingKeys.add(r.key);
				continue;
			}
			this.pendingKeys.delete(r.key);
			this.keyOrd.set(r.key, i);
			if (this.messages[i]?.rendered) this.captured.add(i);
			this.setBand(i, BandState.captured);
		}
		const stats = {
			captured: this.captured.size,
			observations: observationCount,
			unmatched: this.pendingKeys.size,
		};
		for (const [k, v] of Object.entries(stats))
			if (this.stats[k] !== v) {
				this.stats[k] = v;
				this.statsDirty = true;
			}
	}
	setExpected(n) {
		this.expectedOverride = n;
		this.stats.expected = n;
		this.statsDirty = true;
	}
	enqueue(fn) {
		const run = this.chain.then(fn);
		this.chain = run.catch(() => {});
		return run;
	}
	async reset() {
		const bands = this.bands.map((b) => ({ ...b })),
			stats = { ...this.stats };
		this.dirty.clear();
		this.statsDirty = false;
		try {
			const r = await this.cdp.eval(
				`window.__scRailV2.reset(${JSON.stringify({ epoch: this.epoch, revision: this.revision, bands, stats })})`,
				{ awaitPromise: false },
			);
			if (
				!r?.ok ||
				r.epoch !== this.epoch ||
				r.revision !== this.revision
			)
				throw Error("rail reset failed");
			this.sentLength = bands.length;
			this.lastStats = stats;
			this.needsReset = false;
		} catch (e) {
			this.needsReset = true;
			throw e;
		}
	}
	install() {
		return this.enqueue(async () => {
			this.installed = false;
			await this.cdp.eval(SOURCE, { awaitPromise: false });
			await this.reset();
			this.installed = true;
			if (!this.visible)
				await this.cdp.eval("window.__scRailV2.show(false)", {
					awaitPromise: false,
				});
		});
	}
	flush() {
		return this.enqueue(async () => {
			if (!this.installed) return;
			if (this.needsReset) {
				await this.reset();
				return;
			}
			if (
				!this.dirty.size &&
				!this.statsDirty &&
				this.sentLength === this.bands.length
			)
				return;
			const append = this.bands
				.slice(this.sentLength)
				.map((b) => ({ ...b }));
			const changes = [...this.dirty].filter(
				([i]) => i < this.sentLength,
			);
			const stats = Object.fromEntries(
					Object.entries(this.stats).filter(
						([k, v]) => this.lastStats[k] !== v,
					),
				),
				base = this.revision;
			this.dirty.clear();
			this.statsDirty = false;
			if (!changes.length && !append.length && !Object.keys(stats).length)
				return;
			try {
				const r = await this.cdp.eval(
					`window.__scRailV2.patch(${JSON.stringify({ epoch: this.epoch, base, revision: base + 1, changes, append, stats })})`,
					{ awaitPromise: false },
				);
				if (
					!r?.ok ||
					r.epoch !== this.epoch ||
					r.revision !== base + 1
				) {
					await this.reset();
					return;
				}
				this.revision = base + 1;
				this.sentLength += append.length;
				Object.assign(this.lastStats, stats);
			} catch (e) {
				for (const [i] of changes)
					this.dirty.set(i, this.bands[i].state);
				this.statsDirty = true;
				throw e;
			}
		});
	}
	show(on) {
		this.visible = !!on;
		return this.enqueue(() =>
			this.cdp.eval(`window.__scRailV2.show(${this.visible})`, {
				awaitPromise: false,
			}),
		);
	}
	info() {
		return this.cdp.eval("window.__scRailV2.info()", {
			awaitPromise: false,
		});
	}
}
