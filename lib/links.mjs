// Link inventory. In this product the model writes real markdown links rather
// than citation chips (there is no citation metadata in the payload), so the
// useful artefact is an inventory: every URL in the conversation, deduplicated,
// with a tracking-free form, its host, and the messages that carry it.

/** JS `\s`: the whitespace class the old pattern stopped at, wider than ASCII. */
const isWs = (c) =>
	c === " " ||
	c === "\t" ||
	c === "\n" ||
	c === "\r" ||
	c === "\f" ||
	c === "\v" ||
	c === "\u00a0" ||
	c === "\u1680" ||
	(c >= "\u2000" && c <= "\u200a") ||
	c === "\u2028" ||
	c === "\u2029" ||
	c === "\u202f" ||
	c === "\u205f" ||
	c === "\u3000" ||
	c === "\ufeff";

/** A URL ends at whitespace, a bracket, a quote or an angle bracket. */
const isUrlStop = (c) =>
	isWs(c) ||
	c === ")" ||
	c === "]" ||
	c === '"' ||
	c === "'" ||
	c === "<" ||
	c === ">";

/**
 * Call `fn` with every bare http(s) URL in `text`, left to right. The scheme is
 * lowercase-only and the body needs at least one character, as before; the scan
 * resumes after each match so a URL is never reported twice.
 */
function eachUrl(text, fn) {
	const s = String(text ?? "");
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf("http", i);
		if (at < 0) return;
		let from = -1;
		if (s.startsWith("http://", at)) from = at + 7;
		else if (s.startsWith("https://", at)) from = at + 8;
		if (from < 0) {
			i = at + 1;
			continue;
		}
		let j = from;
		while (j < s.length && !isUrlStop(s[j])) j++;
		if (j === from) {
			i = at + 1;
			continue;
		}
		fn(s.slice(at, j));
		i = j;
	}
}

/** `http:` / `https:` at the start, any case. */
function startsHttp(s) {
	if (s.length < 5) return false;
	const h = s.slice(0, 4).toLowerCase();
	if (h !== "http") return false;
	const s4 = s[4];
	return s4 === ":" || ((s4 === "s" || s4 === "S") && s[5] === ":");
}

/** Trailing sentence punctuation is not part of the URL. */
function trimUrlTail(s) {
	let end = s.length;
	while (end > 0) {
		const c = s[end - 1];
		if (c !== "." && c !== "," && c !== ";" && c !== ":") break;
		end--;
	}
	return s.slice(0, end);
}

export function stripTracking(url) {
	try {
		const u = new URL(url);
		for (const k of [
			"utm_source",
			"utm_medium",
			"utm_campaign",
			"utm_term",
			"utm_content",
		])
			u.searchParams.delete(k);
		return u.toString();
	} catch {
		return url;
	}
}

export function collectLinks({ spine, byIndex }) {
	const map = new Map(); // clean url -> record
	const add = (url, where, index) => {
		const raw = trimUrlTail(String(url));
		if (!startsHttp(raw)) return;
		const clean = stripTracking(raw);
		const rec = map.get(clean) || {
			url: clean,
			raw: new Set(),
			host: "",
			count: 0,
			messages: new Set(),
		};
		try {
			rec.host = new URL(clean).host;
		} catch {
			rec.host = "";
		}
		rec.raw.add(raw);
		rec.count++;
		if (index !== undefined && index !== null) rec.messages.add(index);
		if (where) rec.messages.add(where);
		map.set(clean, rec);
	};

	// every URL in the payload text, with the message that carries it
	spine.messages.forEach((m, i) => {
		eachUrl(m.text || "", (u) => add(u, null, i));
	});

	// the rendered text can add hrefs the payload never spelled out (links in
	// components, footnotes the markdown lost)
	for (const [i, cap] of byIndex || []) {
		eachUrl((cap && cap.text) || "", (u) => add(u, null, i));
	}

	const safe = new Set((spine.safeUrls || []).map((u) => stripTracking(u)));
	const links = [...map.values()]
		.map((r) => ({
			url: r.url,
			host: r.host,
			count: r.count,
			messages: [...r.messages].sort((a, b) => a - b),
			inSafeUrls: safe.has(r.url),
			raw: [...r.raw],
		}))
		.sort((a, b) => b.count - a.count || a.url.localeCompare(b.url));

	const cited = new Set(links.map((l) => l.url));
	const safeOnly = [...safe].filter((u) => !cited.has(u));

	return { links, safeOnly };
}

export function linksMarkdown({ links, safeOnly, convId }) {
	const head = [
		`# Link inventory - ${convId}`,
		"",
		`- unique links in text: **${links.length}**`,
		`- hosts: **${new Set(links.map((l) => l.host)).size}**`,
		`- in \`safe_urls\` but never in text: **${safeOnly.length}**`,
		"",
		"| # | host | uses | link |",
		"|---|---|---|---|",
	];
	const rows = links.map(
		(l, i) => `| ${i + 1} | ${l.host} | ${l.count} | <${l.url}> |`,
	);
	const tail = safeOnly.length
		? [
				"",
				"## Seen by the page but never linked in text",
				"",
				...safeOnly.map((u) => `- <${u}>`),
			]
		: [];
	return head.concat(rows, tail).join("\n") + "\n";
}
