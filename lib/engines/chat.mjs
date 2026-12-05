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
	async idleDrain(frames = 3, { signal, guardFrames, guardMs } = {}) {
		this.throwIfAborted(signal);
		const abort = () =>
			this.abort(signal.reason || "node-abort").catch(() => {});
		signal?.addEventListener("abort", abort, { once: true });
		try {
			const r = await this.cdp.eval(
				`window.__scChatV2.idleDrain(${JSON.stringify({ frames, guardFrames, guardMs })},${this.seq})`,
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
	/**
	 * Page-driven walk over the Runtime binding.
	 *
	 * The page scrolls, waits its own quiet frames and extracts; each packet
	 * arrives as a `Runtime.bindingCalled` event, so a step costs no round-trip.
	 * Node writes the packet, then credits the page every `budget` packets: that
	 * is the only backpressure, and it is what stops the page outrunning the
	 * journal.
	 */
	async pushWalk({
		step = 0.4,
		frames = 1,
		guardMs = 150,
		budget = 6,
		maxSteps = 9000,
		signal,
		log = () => {},
	} = {}) {
		this.throwIfAborted(signal);
		await this.cdp.send("Runtime.enable");
		await this.cdp
			.send("Runtime.addBinding", { name: "__scEmit" })
			.catch(() => {});
		let settle = null;
		const done = new Promise((resolve) => {
			settle = resolve;
		});
		let packets = 0;
		let records = 0;
		const off = this.cdp.on("Runtime.bindingCalled", (p) => {
			if (p.name !== "__scEmit") return;
			let msg = null;
			try {
				msg = JSON.parse(p.payload);
			} catch {
				return;
			}
			if (msg.kind === "packet" && msg.wire) {
				const batch = msg.wire.records || [];
				const d = this.store.absorbDetailed(batch);
				packets++;
				records += d.inserted + d.updated;
				if (packets % 25 === 0)
					log(
						`push: packets=${packets} keys=${this.store.size} +${d.inserted}/~${d.updated}`,
					);
			} else if (msg.kind === "credit") {
				void this.cdp
					.eval("window.__scChatV2.credit()")
					.catch(() => {});
			} else if (msg.kind === "done") {
				settle(msg);
			}
		});
		const onAbort = () =>
			this.abort(signal.reason || "node-abort").catch(() => {});
		signal?.addEventListener("abort", onAbort, { once: true });
		const started = performance.now();
		await this.cdp
			.eval(
				`window.__scChatV2.push(${JSON.stringify({ step, frames, guardMs, budget, maxSteps })})`,
			)
			.catch((e) => settle({ error: e.message }));
		const result = await done;
		signal?.removeEventListener("abort", onAbort);
		off();
		await this.cdp
			.send("Runtime.removeBinding", { name: "__scEmit" })
			.catch(() => {});
		return {
			...result,
			packets,
			records,
			ms: Math.round(performance.now() - started),
		};
	}

	async flushAck() {
		if (this.ackId !== null)
			await this.cdp.eval(
				`window.__scChatV2.ack(${this.ackId}); void 0`,
				{ awaitPromise: false },
			);
	}
}
