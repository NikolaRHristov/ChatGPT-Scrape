import fs from "node:fs";
import path from "node:path";

// Journal rows are complete merged observations. Latest row for a key wins.
export function readJournal(file, { repairTail = false } = {}) {
	if (!fs.existsSync(file)) return [];
	const data = fs.readFileSync(file, "utf8"),
		lines = data.split("\n"),
		rows = new Map();
	let offset = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (!line.trim()) {
			offset += Buffer.byteLength(line) + 1;
			continue;
		}
		let r;
		try {
			r = JSON.parse(line);
		} catch (e) {
			if (i === lines.length - 1 && !data.endsWith("\n") && repairTail) {
				fs.truncateSync(file, offset);
				break;
			}
			throw Error(
				`invalid observation journal ${file}:${i + 1}: ${e.message}`,
			);
		}
		if (typeof r.key !== "string")
			throw Error(`missing observation key ${file}:${i + 1}`);
		rows.set(r.key, r);
		offset += Buffer.byteLength(line) + 1;
	}
	if (
		repairTail &&
		fs.statSync(file).size &&
		!fs.readFileSync(file, "utf8").endsWith("\n")
	)
		fs.appendFileSync(file, "\n");
	return [...rows.values()];
}
function merge(prev, r, order) {
	if (!prev) return { ...r, order };
	const shorter =
		typeof r.text === "string" &&
		typeof prev.text === "string" &&
		r.text.length < prev.text.length &&
		!r.complete;
	const next = { ...prev, ...r, order: prev.order };
	if (shorter) {
		next.text = prev.text;
		if (prev.html) next.html = prev.html;
	} else if (!r.html && prev.html) next.html = prev.html;
	if (prev.assets || r.assets) {
		const assets = new Map();
		for (const a of prev.assets || []) assets.set(a.i ?? a.id, a);
		for (const a of r.assets || []) {
			const k = a.i ?? a.id;
			const old = assets.get(k);
			assets.set(k, old && old.id === a.id ? { ...old, ...a } : a);
		}
		next.assets = [...assets.values()];
	}
	return next;
}
export function makeObservationStore({
	file = null,
	initial = [],
	durable = true,
} = {}) {
	const store = new Map();
	let dupes = 0,
		nextOrder = 0,
		revision = 0;
	const listeners = new Set();
	for (const r of [
		...(file ? readJournal(file, { repairTail: true }) : []),
		...initial,
	]) {
		if (!r?.key) continue;
		const prev = store.get(r.key);
		const row = merge(prev, r, r.order ?? nextOrder);
		store.set(r.key, row);
		nextOrder = Math.max(nextOrder, (row.order ?? 0) + 1);
	}
	function absorbDetailed(batch) {
		const staged = new Map();
		let order = nextOrder,
			inserted = 0,
			updated = 0,
			unchanged = 0;
		for (const r of batch || []) {
			if (!r || typeof r.key !== "string") continue;
			const prev = staged.get(r.key) || store.get(r.key);
			const next = merge(prev, r, order);
			if (!prev) {
				order++;
				inserted++;
				staged.set(r.key, next);
			} else if (JSON.stringify(prev) !== JSON.stringify(next)) {
				updated++;
				staged.set(r.key, next);
			} else unchanged++;
		}
		const changedRecords = [...staged.values()];
		// Commit before publishing revisions or acknowledging the browser batch.
		if (file && changedRecords.length) {
			fs.mkdirSync(path.dirname(file), { recursive: true });
			const fd = fs.openSync(file, "a"),
				size = fs.fstatSync(fd).size;
			try {
				fs.writeFileSync(
					fd,
					changedRecords.map((r) => JSON.stringify(r)).join("\n") +
						"\n",
				);
				if (durable) fs.fsyncSync(fd);
			} catch (e) {
				try {
					fs.ftruncateSync(fd, size);
				} catch {}
				throw e;
			} finally {
				fs.closeSync(fd);
			}
		}
		for (const [k, r] of staged) store.set(k, r);
		nextOrder = order;
		dupes += updated + unchanged;
		const delta = {
			inserted,
			updated,
			unchanged,
			changedRecords,
			revision: changedRecords.length ? ++revision : revision,
		};
		if (changedRecords.length) for (const fn of listeners) fn(delta);
		return delta;
	}
	const list = () => [...store.values()].sort((a, b) => a.order - b.order);
	return {
		store,
		get size() {
			return store.size;
		},
		get dupes() {
			return dupes;
		},
		get revision() {
			return revision;
		},
		keys: () => [...store.keys()],
		list,
		absorbDetailed,
		absorb(batch) {
			return absorbDetailed(batch).inserted;
		},
		subscribe(fn) {
			listeners.add(fn);
			return () => listeners.delete(fn);
		},
		compact() {
			if (!file) return;
			const temp = `${file}.${process.pid}.tmp`;
			const fd = fs.openSync(temp, "w");
			try {
				fs.writeFileSync(
					fd,
					list()
						.map((r) => JSON.stringify(r))
						.join("\n") + (store.size ? "\n" : ""),
				);
				if (durable) fs.fsyncSync(fd);
			} finally {
				fs.closeSync(fd);
			}
			fs.renameSync(temp, file);
		},
	};
}
