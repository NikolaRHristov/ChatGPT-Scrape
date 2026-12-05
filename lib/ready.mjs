import fs from "node:fs";

import { ContributionRegistry } from "./engines/registry.mjs";

// Page-side readiness engine: an event bus fed by MutationObserver,
// IntersectionObserver, ResizeObserver and scroll - no timers, no polling, no
// pixel offsets. Identity is the message id (answers) or a content hash
// (prompts); ordering comes from the payload, never from geometry.

export function abortError(reason) {
	const e = new Error("aborted: " + reason);
	e.name = "AbortError";
	e.aborted = true;
	return e;
}

// The page agent lives in its own file so it is real JavaScript - template
// literals, backticks and all - and is read in at runtime instead of being
// embedded in an escaped string.
const AGENT_URL = new URL("../page/agent.js", import.meta.url);
export const AGENT = fs.readFileSync(AGENT_URL, "utf8");

export class PageBus {
	constructor(cdp) {
		this.cdp = cdp;
		this.seq = 0;
		this.events = [];
		this.agent = null;
		this.totals = {
			mutate: 0,
			scroll: 0,
			mounted: 0,
			unmounted: 0,
			harvest: 0,
			loading: 0,
		};
		// What a bus installs is a walk, not a body: each capability is an entry
		// with an order, an install and (where it exists) a detach.
		this.registry = new ContributionRegistry();
		this.registry.register({
			name: "focus-emulation",
			order: 10,
			install: async ({ cdp }) => {
				// Keep the renderer at full rate without stealing focus: a hidden or
				// occluded tab throttles rAF and timers, which would stretch every wait.
				await cdp
					.send("Emulation.setFocusEmulationEnabled", {
						enabled: true,
					})
					.catch(() => {});
			},
		});
		this.registry.register({
			name: "lifecycle-active",
			order: 20,
			install: async ({ cdp }) => {
				await cdp
					.send("Page.setWebLifecycleState", { state: "active" })
					.catch(() => {});
			},
		});
		this.registry.register({
			name: "page-agent",
			order: 30,
			install: async ({ cdp, bus }) => {
				const r = await cdp.eval(AGENT, {
					awaitPromise: true,
					timeoutMs: 60000,
				});
				if (!r || r.ok === false)
					throw new Error(
						"blocker: page agent install failed: " +
							JSON.stringify(r),
					);
				bus.agent = r;
			},
		});
	}

	async install() {
		await this.registry.install({ cdp: this.cdp, bus: this });
		this.seq = 0;
		this.events = [];
		return this.agent;
	}

	throwIfAborted(signal) {
		if (signal && signal.aborted)
			throw abortError(signal.reason || "aborted");
	}

	async snapshot({ signal } = {}) {
		this.throwIfAborted(signal);
		return this.cdp.eval("window.__sc.snapshot()");
	}

	// Waits for `frames` consecutive animation frames with no bus events and no
	// pending history load. Aborting the signal aborts the page-side wait too.
	async idle(frames = 3, { signal, guardFrames, guardMs } = {}) {
		this.throwIfAborted(signal);
		const guard =
			Number(guardFrames) > 0
				? ", guardFrames:" + Number(guardFrames)
				: "";
		const ceiling =
			Number(guardMs) > 0 ? ", guardMs:" + Number(guardMs) : "";
		const call = this.cdp.eval(
			"window.__sc.idle({frames:" + frames + guard + ceiling + "})",
			{ awaitPromise: true, timeoutMs: 240000 },
		);
		const onAbort = () => {
			this.abort(signal.reason || "node-abort").catch(() => {});
		};
		if (signal) signal.addEventListener("abort", onAbort, { once: true });
		try {
			const r = await call;
			if (r && r.aborted) throw abortError(r.reason);
			if (signal && signal.aborted)
				throw abortError(signal.reason || "aborted");
			return r;
		} catch (e) {
			if (signal && signal.aborted)
				throw abortError(signal.reason || "aborted");
			throw e;
		} finally {
			if (signal) signal.removeEventListener("abort", onAbort);
		}
	}

	async point({ signal } = {}) {
		this.throwIfAborted(signal);
		return this.cdp.eval("window.__sc.point()");
	}

	async sync(on, { signal } = {}) {
		this.throwIfAborted(signal);
		return this.cdp.eval(
			"window.__sc.sync(" + (on ? "true" : "false") + ")",
		);
	}

	async coverage({ signal } = {}) {
		this.throwIfAborted(signal);
		return this.cdp.eval("window.__sc.coverage()");
	}

	async hudConfig(patch, { signal } = {}) {
		this.throwIfAborted(signal);
		return this.cdp.eval(
			"window.__sc.hudConfig(" + JSON.stringify(patch || {}) + ")",
		);
	}

	async seed(o, { signal } = {}) {
		this.throwIfAborted(signal);
		return this.cdp.eval(
			"window.__sc.seed(" + JSON.stringify(o || {}) + ")",
		);
	}

	async expect(n, { signal } = {}) {
		this.throwIfAborted(signal);
		return this.cdp.eval("window.__sc.expect(" + Number(n || 0) + ")");
	}

	// Resolves on the next bus event after the last drained sequence number.
	async waitEvent({ signal } = {}) {
		this.throwIfAborted(signal);
		const call = this.cdp.eval("window.__sc.waitEvent(" + this.seq + ")", {
			awaitPromise: true,
			timeoutMs: 3600000,
		});
		const onAbort = () => {
			this.abort(signal.reason || "node-abort").catch(() => {});
		};
		if (signal) signal.addEventListener("abort", onAbort, { once: true });
		try {
			const r = await call;
			if (r && r.aborted) throw abortError(r.reason);
			return r;
		} catch (e) {
			if (signal && signal.aborted)
				throw abortError(signal.reason || "aborted");
			throw e;
		} finally {
			if (signal) signal.removeEventListener("abort", onAbort);
		}
	}

	async harvest(seen, withHtml, force, { signal } = {}) {
		this.throwIfAborted(signal);
		const expr =
			"window.__sc.harvest(" +
			JSON.stringify(seen) +
			", " +
			(withHtml ? "true" : "false") +
			", " +
			(force ? "true" : "false") +
			")";
		return this.cdp.eval(expr, { awaitPromise: true, timeoutMs: 240000 });
	}

	// Drain new bus events; remember the highest sequence number seen.
	async drain({ signal } = {}) {
		this.throwIfAborted(signal);
		const ev =
			(await this.cdp.eval("window.__sc.drain(" + this.seq + ")")) || [];
		this.acceptEvents(ev);
		return ev;
	}

	acceptEvents(ev) {
		if (ev.length) {
			this.seq = Math.max(this.seq, ev[ev.length - 1].seq);
			this.events.push(...ev);
			if (this.events.length > 2000)
				this.events.splice(0, this.events.length - 2000);
			for (const e of ev) {
				if (e.type === "mutate") this.totals.mutate++;
				else if (e.type === "scroll") this.totals.scroll++;
				else if (e.type === "turn:mounted") this.totals.mounted++;
				else if (e.type === "turn:unmounted") this.totals.unmounted++;
				else if (e.type === "harvest") this.totals.harvest++;
				else if (e.type === "loading:start") this.totals.loading++;
			}
		}
	}

	async abort(reason) {
		return this.cdp.eval(
			"window.__sc.abort(" +
				JSON.stringify(String(reason || "aborted")) +
				")",
		);
	}
}
