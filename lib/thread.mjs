// The transcript: payload order, rendered markdown where the DOM showed the node,
// payload text (marked as such) where it did not. Images are inlined with paths
// relative to the transcript file itself.

/** Collapse adjacent identical texts into one entry carrying a count. */
export function collapseRuns(entries) {
	const out = [];
	for (const e of entries) {
		const t = String(e.text || "").trim();
		const last = out[out.length - 1];
		if (t && last && String(last.text || "").trim() === t) {
			last.count++;
			continue;
		}
		out.push({ ...e, count: 1 });
	}
	return out;
}

export function buildThread({ spine, exchanges, url, convId, render }) {
	const head = [
		`# ${spine.title || "Conversation"}`,
		"",
		`- url: ${url}`,
		`- conversation: ${convId}`,
		`- created: ${spine.createTime ? new Date(spine.createTime * 1000).toISOString() : "unknown"}`,
		`- updated: ${spine.updateTime ? new Date(spine.updateTime * 1000).toISOString() : "unknown"}`,
		`- model: ${spine.defaultModelSlug || "unknown"}`,
		`- nodes: ${spine.messages.length} · exchanges: ${exchanges.length}`,
		"",
		"---",
		"",
	];

	const body = [];
	const emit = (entries) => {
		for (const e of collapseRuns(entries)) {
			const who =
				e.node.m.role === "assistant"
					? "### 🤖 Assistant"
					: `### ${e.node.m.role}/${e.node.m.contentType}`;
			const rep = e.count > 1 ? ` | ×${e.count}` : "";
			body.push(
				"",
				who,
				"",
				`<!-- payload #${e.node.i} | ${e.node.m.chars} chars | ${e.src}${rep} -->`,
				"",
				e.text,
			);
			if (e.count > 1) body.push("", `*[repeated ${e.count} times]*`);
		}
	};
	for (const ex of exchanges) {
		body.push(`## Exchange ${ex.index}`);
		if (ex.user) {
			const r = render(ex.user.i, ex.user.m.text);
			body.push(
				"",
				"### 👤 User",
				"",
				`<!-- payload #${ex.user.i} | ${ex.user.m.chars} chars | ${r.src} -->`,
				"",
				r.text,
			);
		}
		emit(
			ex.nodes
				.filter((n) => n.m.text.trim().length)
				.map((n) => ({ node: n, ...render(n.i, n.m.text) })),
		);
		body.push("", "---", "");
	}

	return head.join("\n") + body.join("\n");
}
