import fs from "node:fs";

// Target resolution: never hardcode a project id. A conversation lives at
// https://chatgpt.com/g/g-p-<project>/c/<conversation>, and the project segment
// changes per thread, so pick by conversation id or URL prefix - or fall back to
// the tab the person is actually looking at.

export function argOf(name, argv = process.argv) {
	const i = argv.indexOf("--" + name);
	return i >= 0 ? argv[i + 1] || "" : "";
}

export function convIdOf(url) {
	const m = String(url || "").match(/\/c\/([0-9a-f-]{36})/i);
	return m ? m[1] : "";
}

/** Conversation ids already present under conversations/ (first 8 chars are the dir prefix). */
export function archivedConversationIds(dir) {
	try {
		return fs
			.readdirSync(dir)
			.filter((d) => !d.startsWith("."))
			.map((d) => d.slice(0, 8));
	} catch {
		return [];
	}
}

/** Everything up to and including /c/<id>, without query or trailing segments. */
export function convPrefixOf(url) {
	const id = convIdOf(url);
	const s = String(url || "");
	const i = s.indexOf("/c/" + id);
	return id && i >= 0 ? s.slice(0, i + 3 + id.length) : "";
}

export function isConversationTab(t) {
	return (
		t &&
		t.type === "page" &&
		/^https:\/\/chatgpt\.com\//.test(t.url || "") &&
		Boolean(convIdOf(t.url))
	);
}

/**
 * Pick the tab to attach to.
 *   url  - exact prefix to match (most specific wins)
 *   conv - conversation id to match
 *   none - the deepest conversation tab, then any chatgpt tab, then any https page
 */
export function resolveTarget(tabs, { url = "", conv = "", prefer = [] } = {}) {
	const pages = (tabs || []).filter(
		(t) => t.type === "page" && t.webSocketDebuggerUrl,
	);
	const chat = pages.filter((t) =>
		/^https:\/\/chatgpt\.com\//.test(t.url || ""),
	);

	if (url) {
		const exact = chat.filter((t) => t.url.startsWith(url));
		if (exact.length)
			return exact.sort((a, b) => b.url.length - a.url.length)[0];
	}
	if (conv) {
		const hit = chat.find((t) => t.url.includes("/c/" + conv));
		if (hit) return hit;
	}
	const convTabs = chat
		.filter(isConversationTab)
		.sort((a, b) => (b.url || "").length - (a.url || "").length);
	// several conversations can be open in the same project: prefer one already archived
	if (prefer.length && convTabs.length > 1) {
		const hit = convTabs.find((t) =>
			prefer.some((id) => id && t.url.includes(id)),
		);
		if (hit) return hit;
	}
	if (convTabs.length) return convTabs[0];
	if (chat.length) return chat[0];
	return pages.find((t) => /^https:/.test(t.url || "")) || null;
}

/** Resolve target + conversation identity from argv in one call. */
export function resolveFromArgv(tabs, argv = process.argv, prefer = []) {
	const url = argOf("url", argv) || process.env.SCRAPE_URL || "";
	const conv = argOf("conv", argv) || process.env.SCRAPE_CONV || "";
	const target = resolveTarget(tabs, { url, conv, prefer });
	const id = conv || (target ? convIdOf(target.url) : "") || convIdOf(url);
	const prefix =
		(url && convPrefixOf(url)) || (target ? convPrefixOf(target.url) : "");
	return { url, conv, target, convId: id, prefix };
}
