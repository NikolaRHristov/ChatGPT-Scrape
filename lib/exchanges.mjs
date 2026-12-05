// Payload structure: the chain is linearised into exchanges - one user prompt and
// everything that answered it. Grouping comes from the payload, never from the DOM.

export function slugify(s, max = 48) {
	const base = String(s || "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return (base || "conversation").slice(0, max).replace(/-+$/, "");
}

// Fingerprinting ignores markdown syntax, whitespace and leading list markers so
// rendered innerText can be matched against payload markdown.
export function normText(s) {
	return String(s || "")
		.replace(/^\s*ChatGPT said:\s*/i, "")
		.replace(/[#*_`>~|]/g, " ")
		.replace(/\[(.*?)\]\((.*?)\)/g, "$1")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/^\d+[.)]\s+/, "")
		.replace(/^[-*•]\s+/, "");
}

export function buildExchanges(spine) {
	const out = [];
	let cur = null;
	spine.messages.forEach((m, i) => {
		if (m.role === "user") {
			cur = { index: out.length + 1, user: { m, i }, nodes: [] };
			out.push(cur);
		} else {
			if (!cur) {
				cur = { index: out.length + 1, user: null, nodes: [] };
				out.push(cur);
			}
			cur.nodes.push({ m, i });
		}
	});
	return out;
}

/** The answer is the trailing run of consecutive assistant text nodes. */
export function answerNodes(ex) {
	const finals = [];
	for (let k = ex.nodes.length - 1; k >= 0; k--) {
		const n = ex.nodes[k];
		if (
			n.m.role === "assistant" &&
			n.m.rendered &&
			n.m.contentType === "text" &&
			n.m.text.trim().length
		)
			finals.unshift(n);
		else break;
	}
	if (!finals.length) {
		const rendered = ex.nodes.filter(
			(n) =>
				n.m.rendered &&
				n.m.text.trim().length &&
				n.m.role === "assistant",
		);
		if (rendered.length) finals.push(rendered[rendered.length - 1]);
	}
	return finals;
}
