// The contribution registry: what a bus installs, as a walk instead of a body.
//
// `PageBus.install()` used to be a list of statements - force focus emulation,
// force the lifecycle, inject the page agent - and `NodeChatEngine.install()`
// appended one more. Adding a capability meant editing install(), and removing
// one meant editing it again; a capability that had to be torn down (the
// injection, the rail, a detached overlay) had no lifecycle at all, only a
// one-off script.
//
// Here a capability is an entry: a name, an order, an `install` and a `detach`.
// Installing is an async walk over the entries, so a contribution may await its
// own I/O and may register another entry while the walk is running. Detaching is
// the same walk in reverse, so a contribution is torn down before whatever it
// depends on.
//
// Three rules this class exists to enforce:
//   - A walk is a snapshot. Registering or unregistering during a walk must not
//     skip the entry after the one that changed, so each walk takes its list up
//     front and re-checks membership before yielding.
//   - Order is total. `order`, then name, so two contributions that tie are
//     still deterministic.
//   - A failure is not a log line. `install` collects every failing entry and
//     throws one blocker naming all of them; the bus never half-installs and
//     reports success.

const byOrder = (a, b) => a.order - b.order || a.name.localeCompare(b.name);

export class ContributionRegistry {
	#entries = new Map();
	#version = 0;

	/**
	 * Add a contribution. Returns a handle that unregisters it.
	 * `install` and `detach` receive whatever context `install`/`detach` is given.
	 */
	register({ name, order = 0, install, detach } = {}) {
		if (!name) throw new Error("blocker: a contribution needs a name");
		this.#entries.set(name, {
			name,
			order,
			install,
			detach,
			installed: false,
		});
		this.#version++;
		return () => this.unregister(name);
	}

	unregister(name) {
		const had = this.#entries.delete(name);
		if (had) this.#version++;
		return had;
	}

	get size() {
		return this.#entries.size;
	}

	/** Names in walk order, for diagnostics and tests. */
	names() {
		return [...this.#entries.values()].sort(byOrder).map((e) => e.name);
	}

	/** A contribution by name, or null. */
	entry(name) {
		return this.#entries.get(name) || null;
	}

	/**
	 * The walk. Yields entries that are not installed yet, in order, from a
	 * snapshot taken when the walk started; an entry unregistered mid-walk is
	 * skipped rather than yielded from a stale copy.
	 */
	async *[Symbol.asyncIterator]() {
		const snapshot = [...this.#entries.values()]
			.filter((e) => !e.installed)
			.sort(byOrder);
		for (const e of snapshot) {
			if (!this.#entries.has(e.name)) continue;
			yield e;
		}
	}

	/**
	 * Install every entry, awaiting each. `force` (the default) re-runs entries
	 * that are already installed, which is what a bus needs after a navigation
	 * has replaced the document underneath it.
	 */
	async install(ctx = {}, { force = true } = {}) {
		if (force) for (const e of this.#entries.values()) e.installed = false;
		const failed = [];
		for await (const e of this) {
			try {
				await e.install?.(ctx);
				e.installed = true;
			} catch (error) {
				failed.push({ name: e.name, error: error && error.message });
			}
		}
		if (failed.length)
			throw new Error(
				"blocker: install failed for " +
					failed.map((f) => f.name + " (" + f.error + ")").join(", "),
			);
		return this.size;
	}

	/** Tear down every installed entry, in reverse order. */
	async detach(ctx = {}) {
		const installed = [...this.#entries.values()]
			.filter((e) => e.installed)
			.sort(byOrder)
			.reverse();
		const failed = [];
		for (const e of installed) {
			try {
				await e.detach?.(ctx);
			} catch (error) {
				failed.push({ name: e.name, error: error && error.message });
			}
			e.installed = false;
		}
		if (failed.length)
			throw new Error(
				"blocker: detach failed for " +
					failed.map((f) => f.name + " (" + f.error + ")").join(", "),
			);
		return installed.length;
	}
}
