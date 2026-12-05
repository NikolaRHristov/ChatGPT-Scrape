// Minimal test double of the public legacy-agent contract. NOT production agent.js.
(() => {
	let seq = 0,
		records = [],
		events = [],
		aborted = false;
	const waiters = new Set();
	function emit(type = "mutate") {
		const e = { seq: ++seq, type };
		events.push(e);
		for (const w of [...waiters]) {
			waiters.delete(w);
			w.resolve({ seq, pending: [] });
		}
		return e;
	}
	const s = () =>
		document.querySelector(".thread-scroll-container") ||
		document.scrollingElement;
	function snapshot() {
		return {
			scrollTop: s().scrollTop,
			scrollHeight: s().scrollHeight,
			clientHeight: s().clientHeight,
			mounted: [1],
			pending: [],
			x: 200,
			y: 200,
			seq,
		};
	}
	window.__fixture = {
		setRecords(value) {
			records = value;
			emit();
		},
		emit,
	};
	window.__sc = {
		version: "fixture",
		async harvest(seen, html, force) {
			return records.filter((r) => force || !seen.includes(r.key));
		},
		drain(after) {
			return events.filter((e) => e.seq > after);
		},
		snapshot,
		// the rail reads its geometry from diagnostics(), not snapshot(); the
		// production agent provides it, so the double must too or the marker
		// can never move in a test
		diagnostics() {
			const s0 = snapshot();
			return {
				scrollTop: s0.scrollTop,
				scrollHeight: s0.scrollHeight,
				clientHeight: s0.clientHeight,
				mounted: s0.mounted.length,
				visible: s0.mounted.length,
				pending: 0,
				seq: s0.seq,
			};
		},
		idle: async () => snapshot(),
		waitEvent(after) {
			if (aborted) return { aborted: true };
			if (seq > after) return { seq, pending: [] };
			return new Promise((resolve) => waiters.add({ resolve }));
		},
		abort() {
			aborted = true;
			for (const w of waiters) w.resolve({ aborted: true });
			waiters.clear();
			return true;
		},
		sync: () => true,
		expect: () => true,
		hudConfig: () => ({}),
		hudOff: () => true,
		point: () => ({ x: 200, y: 200 }),
		expandDisclosures: () => 0,
	};
	return { ok: true };
})();
