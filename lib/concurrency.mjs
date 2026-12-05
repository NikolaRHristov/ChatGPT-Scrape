// Bounded concurrency helpers.
//
// Why a pool and not Promise.all: asset fetches are network-bound and unbounded
// fan-out would open one socket per asset on a conversation with hundreds of
// them. `pool` keeps a fixed number in flight and preserves input order in the
// result array, so callers can zip results back onto their own keys.

/** Run `fn` over `items` with at most `limit` in flight. Preserves order. */
export async function pool(items, limit, fn) {
	const list = Array.from(items || []);
	const out = new Array(list.length);
	if (!list.length) return out;
	const width = Math.max(1, Math.min(limit || 1, list.length));
	let next = 0;

	const worker = async () => {
		for (;;) {
			const i = next++;
			if (i >= list.length) return;
			out[i] = await fn(list[i], i);
		}
	};

	await Promise.all(Array.from({ length: width }, worker));
	return out;
}
