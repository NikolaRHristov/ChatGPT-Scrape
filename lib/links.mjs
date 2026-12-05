// Link inventory. In this product the model writes real markdown links rather
// than citation chips (there is no citation metadata in the payload), so the
// useful artefact is an inventory: every URL in the conversation, deduplicated,
// with a tracking-free form, its host, and the messages that carry it.

const URL_RX = /https?:\/\/[^\s)\]"'<>]+/g;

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
		const raw = String(url).replace(/[.,;:]+$/, "");
		if (!/^https?:/i.test(raw)) return;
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
		const t = m.text || "";
		let u;
		URL_RX.lastIndex = 0;
		while ((u = URL_RX.exec(t))) add(u[0], null, i);
	});

	// the rendered text can add hrefs the payload never spelled out (links in
	// components, footnotes the markdown lost)
	for (const [i, cap] of byIndex || []) {
		const t = (cap && cap.text) || "";
		let u;
		URL_RX.lastIndex = 0;
		while ((u = URL_RX.exec(t))) add(u[0], null, i);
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
