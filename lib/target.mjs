import fs from "node:fs";

// Target resolution: never hardcode a project id. A conversation lives at
// https://chatgpt.com/g/g-p-<project>/c/<conversation>, and the project segment
// changes per thread, so pick by conversation id or URL prefix - or fall back to
// the tab the person is actually looking at.

/** A conversation id is 36 characters of hex and dashes. */
const isIdChar = (c) =>
	(c >= "0" && c <= "9") ||
	(c >= "a" && c <= "f") ||
	(c >= "A" && c <= "F") ||
	c === "-";

/** The scheme/host every conversation tab shares - matched case-sensitively. */
const isChatUrl = (s) => s.startsWith("https://chatgpt.com/");

export function argOf(name, argv = process.argv) {
	const i = argv.indexOf("--" + name);
	return i >= 0 ? argv[i + 1] || "" : "";
}

export function convIdOf(url) {
	// `/c/<36 chars>`, with the `c` case-insensitive (a tab may carry /C/). The
	// scan takes the leftmost `/c/` that has 36 id characters after it, so a
	// path segment that fails does not hide a later conversation.
	const s = String(url || "");
	for (let i = 0; i + 3 <= s.length; i++) {
		if (s[i] !== "/") continue;
		if (s[i + 1] !== "c" && s[i + 1] !== "C") continue;
		if (s[i + 2] !== "/") continue;
		const from = i + 3;
		if (from + 36 > s.length) continue;
		let ok = true;
		for (let k = 0; k < 36; k++)
			if (!isIdChar(s[from + k])) {
				ok = false;
				break;
			}
		if (ok) return s.slice(from, from + 36);
	}
	return "";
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
		isChatUrl(t.url || "") &&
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
	const chat = pages.filter((t) => isChatUrl(t.url || ""));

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
	return pages.find((t) => (t.url || "").startsWith("https:")) || null;
}

/** Resolve target + conversation identity from argv in one call. */
export function resolveFromArgv(tabs, argv = process.argv, prefer = []) {
	const url = argOf("url", argv) || process.env.SCRAPE_URL || "";
	const conv = argOf("conv", argv) || process.env.SCRAPE_CONV || "";
	const target = resolveTarget(tabs, { url, conv, prefer });
	// A requested id wins over the tab's id: `--url <thread>` must fetch that
	// thread even when the open tab is on another one, or the payload phase
	// silently re-fetches whatever the tab happens to be showing.
	const id = conv || convIdOf(url) || (target ? convIdOf(target.url) : "");
	const prefix =
		(url && convPrefixOf(url)) || (target ? convPrefixOf(target.url) : "");
	return { url, conv, target, convId: id, prefix };
}
