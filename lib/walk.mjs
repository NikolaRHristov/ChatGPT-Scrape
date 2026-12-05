// The walk: prime to the top, then step down one viewport at a time, harvesting
// whatever the bus says changed. Shared by the one-shot capture phase and the
// long-lived daemon, so both drive the page identically.

import { makeObservationStore } from "./engines/store.mjs";

export const makeStore = makeObservationStore;
async function harvestInto(bus, store, force, signal, expand = false) {
	if (typeof bus.harvestInto === "function")
		return bus.harvestInto(store, true, force, { signal, expand });
	return store.absorbDetailed(
		await bus.harvest(store.keys(), true, force, { signal }),
	);
}

async function settle(bus, signal) {
	if (typeof bus.idleDrain === "function")
		return bus.idleDrain(3, { signal, guardFrames: 120 });
	const snap = await bus.idle(3, { signal, guardFrames: 120 });
	return { snap, ev: await bus.drain({ signal }) };
}

// Priming may jump the container directly (the walk itself never does): each
// jump fires a scroll event, the history loader answers it, and idle() waits
// for the resulting bus traffic to quiesce.
export async function primeTop(
	bus,
	{ signal, log = () => {}, maxRounds = 500 } = {},
) {
	const JUMP =
		"(() => { const s = document.querySelector('.thread-scroll-container') || document.scrollingElement; s.scrollTop = 0; return Math.round(s.scrollTop); })()";
	let snap = await bus.idle(4, { signal });
	let lastH = snap.scrollHeight;
	let stable = 0;
	for (let i = 0; i < maxRounds; i++) {
		await bus.cdp.eval(JUMP);
		snap = await bus.idle(4, { signal });
		const grew = snap.scrollHeight !== lastH;
		lastH = snap.scrollHeight;
		// The "Loading older messages" indicator can linger after the last chunk has
		// landed; height stability plus scrollTop 0 is the real signal, so the flag
		// is reported but does not gate the stop.
		if (!grew && snap.scrollTop <= 1) stable++;
		else stable = 0;
		if (i % 10 === 0)
			log(
				`prime up: ${i} top=${snap.scrollTop} h=${snap.scrollHeight} mounted=${snap.mounted.length} loading=${snap.loading}`,
			);
		if (stable >= 3) {
			log(
				`top reached at round ${i} top=${snap.scrollTop} h=${snap.scrollHeight}`,
			);
			return snap;
		}
	}
	log("prime up cap reached; top=" + snap.scrollTop);
	return snap;
}

export async function walkDown(
	bus,
	{
		signal,
		log = () => {},
		onStep = () => {},
		onCheckpoint = () => {},
		store = makeStore(),
		maxSteps = 2500,
		expected = 0,
		maxPasses = 3,
	} = {},
) {
	let pass = 0;
	let lastSize = -1;
	let snap = null,
		totalSteps = 0;
	for (;;) {
		pass++;
		if (pass > 1) {
			log(
				`pass ${pass}: ${store.size}/${expected || "?"} keys — re-priming and walking again`,
			);
			await primeTop(bus, { signal, log });
		}
		const r = await walkPass(bus, {
			signal,
			log,
			onStep,
			onCheckpoint,
			store,
			maxSteps,
		});
		snap = r.snap;
		totalSteps += r.step;
		const done = expected ? store.size >= expected : true;
		if (done || store.size === lastSize || pass >= maxPasses) break;
		lastSize = store.size;
	}
	await harvestInto(bus, store, true, signal);
	await onCheckpoint(store);
	return { snap, step: totalSteps, store, passes: pass };
}

async function walkPass(
	bus,
	{
		signal,
		log = () => {},
		onStep = () => {},
		onCheckpoint = () => {},
		store = makeStore(),
		maxSteps = 2500,
	} = {},
) {
	let snap = await bus.idle(4, { signal });
	if (snap.scrollTop > 4) snap = await primeTop(bus, { signal, log });

	let step = 0;
	let stalls = 0;

	for (;;) {
		// a collapsed "Worked for …" panel is often not mounted at all: open it, let
		// the bus settle, then harvest so its contents are included
		if (!bus.harvestInto) {
			const opened = await bus.cdp
				.eval(
					"window.__sc.expandDisclosures ? window.__sc.expandDisclosures() : 0",
				)
				.catch(() => 0);
			if (opened) await bus.idle(3, { signal, guardFrames: 120 });
		}
		const delta = await harvestInto(bus, store, false, signal, true);
		const fresh = delta.inserted;
		const before = snap.scrollTop;
		await bus.cdp.wheel({
			x: snap.x,
			y: snap.y,
			deltaY: Math.round(snap.clientHeight),
		});
		let settled = await settle(bus, signal);
		snap = settled.snap;
		let ev = settled.ev;
		step++;
		let moved = snap.scrollTop !== before;
		let ladder = "";
		if (!moved) {
			// a nested scroller can swallow the wheel: retry at a point the picker
			// proves is not inside one, then nudge programmatically (still a scroll
			// event, so the virtualiser answers it).
			const pt = await bus.point({ signal });
			await bus.cdp.wheel({
				x: pt.x,
				y: pt.y,
				deltaY: Math.round(snap.clientHeight),
			});
			settled = await settle(bus, signal);
			snap = settled.snap;
			ev = ev.concat(settled.ev);
			moved = snap.scrollTop !== before;
			ladder = "repoint";
			if (!moved) {
				await bus.cdp.eval(
					"(() => { const s = document.querySelector('.thread-scroll-container') || document.scrollingElement; s.scrollBy(0, s.clientHeight); return Math.round(s.scrollTop); })()",
				);
				settled = await settle(bus, signal);
				snap = settled.snap;
				ev = ev.concat(settled.ev);
				moved = snap.scrollTop !== before;
				ladder = "scrollBy";
			}
		}
		const atBottom =
			snap.scrollTop + snap.clientHeight >= snap.scrollHeight - 4;
		stalls = moved ? 0 : stalls + 1;
		await onStep({ step, snap, ev, fresh, delta, ladder, store });
		if (step % 25 === 0) await onCheckpoint(store);
		if (!moved && atBottom && snap.pending.length === 0) {
			log(
				`bottom reached at step ${step} scrollTop=${snap.scrollTop} of ${snap.scrollHeight}`,
			);
			break;
		}
		if (!moved && !atBottom && stalls >= 3) {
			log(
				`STALLED at ${snap.scrollTop} of ${snap.scrollHeight} mounted=${JSON.stringify(snap.mounted)}`,
			);
			break;
		}
		if (step > maxSteps) {
			log("step cap reached");
			break;
		}
	}

	return { snap, step };
}
