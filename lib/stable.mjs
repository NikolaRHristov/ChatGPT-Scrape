// Stable JSON: every object key alphabetical, every array of scalars sorted.
//
// The archive is diffed. An object whose keys come out in insertion order, or a
// list of URLs whose order depends on which fetch finished first, turns a
// one-line change into a whole-file diff. `stable()` rebuilds a value so the
// same content always serialises to the same bytes.
//
// Ordering that carries meaning is left alone: an array of objects (messages,
// exchanges, links with fields) keeps its order, because that order is the
// conversation. Only arrays of scalars are sorted.

const isScalarArray = (a) =>
	a.every(
		(x) =>
			x === null ||
			typeof x === "string" ||
			typeof x === "number" ||
			typeof x === "boolean",
	);

const sortScalars = (a) =>
	[...a].sort((x, y) => {
		const sx = String(x);
		const sy = String(y);
		return sx < sy ? -1 : sx > sy ? 1 : 0;
	});

/** Rebuild `value` with sorted keys and sorted scalar arrays. */
export function stable(value) {
	if (Array.isArray(value)) {
		return isScalarArray(value)
			? sortScalars(value)
			: value.map((v) => stable(v));
	}
	if (value && typeof value === "object") {
		return Object.keys(value)
			.sort()
			.reduce((acc, k) => {
				acc[k] = stable(value[k]);
				return acc;
			}, {});
	}
	return value;
}

/** `JSON.stringify` with `stable()` applied and two-space indent. */
export function stableJson(value, space = 2) {
	return JSON.stringify(stable(value), null, space);
}
