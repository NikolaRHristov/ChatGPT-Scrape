// Minimal dependency-free CDP client (Node >= 22 global WebSocket).
// Connect straight to a page target's webSocketDebuggerUrl: no attach, no sessionId.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Cdp {
	constructor(ws, target) {
		this.ws = ws;
		this.target = target;
		this.nextId = 1;
		this.pending = new Map();
		this.events = [];
		this.handlers = new Map();
		ws.addEventListener("message", (ev) => {
			let msg;
			try {
				msg = JSON.parse(ev.data);
			} catch {
				return;
			}
			// events have no id: route them BEFORE the pending lookup
			if (msg.id === undefined) {
				this.events.push(msg);
				if (this.events.length > 500) this.events.shift();
				for (const fn of this.handlers.get(msg.method) || []) {
					try {
						fn(msg.params, msg);
					} catch (e) {
						console.error("CDP event handler:", e);
					}
				}
				return;
			}
			const p = this.pending.get(msg.id);
			if (!p) return;
			this.pending.delete(msg.id);
			if (msg.error)
				p.reject(new Error(`${msg.error.message} (${p.method})`));
			else p.resolve(msg.result);
		});
		ws.addEventListener("close", () => {
			for (const [, p] of this.pending)
				p.reject(new Error(`socket closed during ${p.method}`));
			this.pending.clear();
		});
	}

	static async attach(target, { timeoutMs = 15000 } = {}) {
		const ws = new WebSocket(target.webSocketDebuggerUrl);
		await new Promise((resolve, reject) => {
			const t = setTimeout(
				() => reject(new Error("blocker: websocket open timed out")),
				timeoutMs,
			);
			ws.addEventListener("open", () => {
				clearTimeout(t);
				resolve();
			});
			ws.addEventListener("error", () => {
				clearTimeout(t);
				reject(
					new Error(
						"blocker: websocket error (nothing listening / bad ws url)",
					),
				);
			});
		});
		return new Cdp(ws, target);
	}

	send(method, params = {}, { timeoutMs = 60000 } = {}) {
		const id = this.nextId++;
		return new Promise((resolve, reject) => {
			const t = setTimeout(() => {
				this.pending.delete(id);
				reject(
					new Error(
						`blocker: ${method} timed out after ${timeoutMs}ms`,
					),
				);
			}, timeoutMs);
			this.pending.set(id, {
				method,
				resolve: (v) => {
					clearTimeout(t);
					resolve(v);
				},
				reject: (e) => {
					clearTimeout(t);
					reject(e);
				},
			});
			try {
				this.ws.send(JSON.stringify({ id, method, params }));
			} catch (e) {
				clearTimeout(t);
				this.pending.delete(id);
				reject(e);
			}
		});
	}

	on(method, fn) {
		const set = this.handlers.get(method) || new Set();
		set.add(fn);
		this.handlers.set(method, set);
		return () => {
			set.delete(fn);
			if (!set.size) this.handlers.delete(method);
		};
	}

	async eval(expression, { awaitPromise = true, timeoutMs = 180000 } = {}) {
		const r = await this.send(
			"Runtime.evaluate",
			{
				expression,
				awaitPromise,
				returnByValue: true,
				userGesture: false,
			},
			{ timeoutMs },
		);
		if (r.exceptionDetails) {
			const d = r.exceptionDetails;
			const ex = d.exception || {};
			const detail =
				ex.description ||
				ex.value ||
				(ex.preview && JSON.stringify(ex.preview)) ||
				d.text;
			throw new Error(
				`eval threw: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`,
			);
		}
		return r.result.value;
	}

	async wheel({ x, y, deltaY, deltaX = 0 }) {
		await this.send("Input.dispatchMouseEvent", {
			type: "mouseWheel",
			x,
			y,
			deltaX,
			deltaY,
			modifiers: 0,
			pointerType: "mouse",
		});
	}

	close() {
		try {
			this.ws.close();
		} catch {}
	}
}

export async function listTabs(endpoint = "http://127.0.0.1:9222") {
	const res = await fetch(endpoint + "/json/list");
	if (!res.ok) throw new Error(`blocker: /json/list ${res.status}`);
	return res.json();
}

export async function version(endpoint = "http://127.0.0.1:9222") {
	const res = await fetch(endpoint + "/json/version");
	if (!res.ok) throw new Error(`blocker: /json/version ${res.status}`);
	return res.json();
}
