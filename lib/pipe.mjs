// A small in-process pipe: one bus per run, a queue in Node, and every unit of
// work emitting events as it lands. The assembler feeds turns through this
// instead of looping them one at a time, so rendering is parallel and each line
// is built up additively (source -> transform -> sink) rather than in one pass.

import { EventEmitter } from "node:events";

/** Bus with a bounded history, so a late subscriber can still replay what it missed. */
export function createBus({ history = 500 } = {}) {
	const bus = new EventEmitter();
	bus.setMaxListeners(0);
	const log = [];
	const emit = bus.emit.bind(bus);
	bus.emit = (event, payload) => {
		log.push({ event, payload, at: Date.now() });
		if (log.length > history) log.shift();
		return emit(event, payload);
	};
	bus.history = (event) =>
		event ? log.filter((e) => e.event === event) : log.slice();
	return bus;
}

/**
 * Parallel queue: tasks run up to `concurrency` at a time, results keep input
 * order, and the first failure rejects the whole batch.
 */
export function createQueue({ concurrency = 4 } = {}) {
	let active = 0;
	const waiting = [];
	const results = [];

	const next = () => {
		if (active >= concurrency || !waiting.length) return;
		const job = waiting.shift();
		active++;
		Promise.resolve()
			.then(job.fn)
			.then(
				(value) => {
					results[job.index] = value;
					job.resolve(value);
				},
				(err) => job.reject(err),
			)
			.finally(() => {
				active--;
				next();
			});
	};

	return {
		/** Run `fn` for every item, in parallel up to the limit, preserving order. */
		run(items, fn) {
			return Promise.all(
				items.map(
					(item, index) =>
						new Promise((resolve, reject) => {
							waiting.push({
								fn: () => fn(item, index),
								index,
								resolve,
								reject,
							});
							next();
						}),
				),
			).then(() => results);
		},
		get size() {
			return waiting.length + active;
		},
	};
}

/** Compose stages: each receives the previous value and may return a promise. */
export function pipe(...stages) {
	return (input) =>
		stages.reduce((acc, stage) => acc.then(stage), Promise.resolve(input));
}
