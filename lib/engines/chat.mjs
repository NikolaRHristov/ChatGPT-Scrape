import fs from "node:fs";

import { abortError, PageBus } from "../ready.mjs";
import { makeObservationStore } from "./store.mjs";

const SOURCE = fs.readFileSync(
	new URL("../../page/engines/chat.js", import.meta.url),
	"utf8",
);
export class NodeChatEngine extends PageBus {
	constructor(cdp, { file, store = makeObservationStore({ file }) } = {}) {
		super(cdp);
		this.store = store;
		this.epoch = null;
		this.ackId = null;
		this.buffer = [];
	}
	async install() {
		await super.install();
		const r = await this.cdp.eval(SOURCE, { awaitPromise: false });
		this.epoch = r.epoch;
		this.ackId = null;
		this.buffer = [];
		return r;
	}
	// Dedicated chat data API. Existing PageBus methods retain control API compatibility.
	async harvestInto(
		store = this.store,
		withHtml = true,
		force = false,
		{ signal, expand = false } = {},
	) {
		this.throwIfAborted(signal);
		const packet = await this.cdp.eval(
			`window.__scChatV2.pull(${JSON.stringify({ ackId: this.ackId, after: this.seq, force, withHtml, expand })})`,
			{ timeoutMs: 240000 },
		);
		if (packet.epoch !== this.epoch)
			throw Error("chat epoch changed; reinstall required");
		this.throwIfAborted(signal);
		const delta = store.absorbDetailed(packet.records);
		this.ackId = packet.id; // next request acknowledges only after durable commit
		const events = packet.events.filter((e) => e.seq > this.seq);
		this.acceptEvents(events);
		this.seq = Math.max(this.seq, packet.cursor);
		this.buffer.push(...events);
		return delta;
	}
	async waitCapture({ signal } = {}) {
		this.throwIfAborted(signal);
		const abort = () =>
			this.abort(signal.reason || "node-abort").catch(() => {});
		signal?.addEventListener("abort", abort, { once: true });
		try {
			const r = await this.cdp.eval(
				`window.__scChatV2.waitCapture(${JSON.stringify({ ackId: this.ackId, after: this.seq })})`,
				{ timeoutMs: 3600000 },
			);
			this.throwIfAborted(signal);
			if (r?.aborted) throw abortError(r.reason);
			return r;
		} finally {
			signal?.removeEventListener("abort", abort);
		}
	}
	async idleDrain(frames = 3, { signal, guardFrames } = {}) {
		this.throwIfAborted(signal);
		const abort = () =>
			this.abort(signal.reason || "node-abort").catch(() => {});
		signal?.addEventListener("abort", abort, { once: true });
		try {
			const r = await this.cdp.eval(
				`window.__scChatV2.idleDrain(${JSON.stringify({ frames, guardFrames })},${this.seq})`,
				{ timeoutMs: 240000 },
			);
			this.throwIfAborted(signal);
			if (r.snapshot?.aborted) throw abortError(r.snapshot.reason);
			const events = r.events.filter((e) => e.seq > this.seq);
			this.acceptEvents(events);
			const cached = this.buffer;
			this.buffer = [];
			return { snap: r.snapshot, ev: [...cached, ...events] };
		} finally {
			signal?.removeEventListener("abort", abort);
		}
	}
	async drain(opts = {}) {
		const events = await super.drain(opts);
		const cached = this.buffer;
		this.buffer = [];
		return [...cached, ...events];
	}
	async harvestOnce(opts = {}) {
		const delta = await this.harvestInto(this.store, true, false, opts);
		const events = this.buffer;
		this.buffer = [];
		return { ...delta, events };
	}
	async flushAck() {
		if (this.ackId !== null)
			await this.cdp.eval(
				`window.__scChatV2.ack(${this.ackId}); void 0`,
				{ awaitPromise: false },
			);
	}
}
