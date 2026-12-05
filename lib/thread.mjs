// The transcript: payload order, rendered markdown where the DOM showed the node,
// payload text (marked as such) where it did not. Images are inlined with paths
// relative to the transcript file itself.
//
// Tool nodes are the one shape that cannot be printed inline: a single tool
// result is often 13 KB of escaped JSON wrapped in the page's own UI chrome
// ("Page: turn2", "Showing 2 of 13 lines."), and a long agent thread holds
// hundreds of them. They are kept in full - every byte - but collapsed into a
// `<details>` block with the chrome lifted to one meta line, so the transcript
// reads as a conversation and the machine output is one click away.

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

/** The page's own chrome around a tool result, not the result. */
const CHROME = ["Page: ", "Showing ", "Response output was truncated"];

/** `Citation Marker:` lines carry invisible-use glyphs, not text. */
const isCitationMarker = (t) => t.startsWith("Citation Marker:");

/**
 * Split a tool node's payload text into its chrome and its body. The chrome is
 * the page's framing and belongs on one line; everything else is the result and
 * is kept byte for byte.
 */
export function splitToolText(text) {
	const meta = [];
	const body = [];
	let started = false;
	for (const line of String(text ?? "").split("\n")) {
		if (!started) {
			const t = line.trim();
			if (!t) continue;
			if (isCitationMarker(t)) continue;
			let chrome = false;
			for (const p of CHROME) {
				if (t.startsWith(p)) {
					meta.push(t);
					chrome = true;
					break;
				}
			}
			if (chrome) continue;
			started = true;
		}
		body.push(line);
	}
	return { meta, body: body.join("\n").trim() };
}

/** Longest run of backticks in `s`, so a fence can never be closed early. */
function longestBacktickRun(s) {
	let best = 0;
	let run = 0;
	for (const c of String(s ?? "")) {
		run = c === "`" ? run + 1 : 0;
		if (run > best) best = run;
	}
	return best;
}

/** A fence longer than anything inside the block. */
export function fenceFor(s) {
	return "`".repeat(Math.max(3, longestBacktickRun(s) + 1));
}

function toolBlock({ node, text, src, rep }) {
	const label = `${node.m.role}/${node.m.contentType}`;
	const { meta, body } = splitToolText(text);
	const fence = fenceFor(body);
	const out = [
		"",
		`### 🧰 ${label}`,
		"",
		`<!-- payload #${node.i} | ${node.m.chars} chars | ${src}${rep} -->`,
		"",
	];
	if (meta.length) out.push(`*${meta.join(" · ")}*`, "");
	out.push(
		"<details><summary>tool output</summary>",
		"",
		fence + "text",
		body,
		fence,
		"",
		"</details>",
	);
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
			const rep = e.count > 1 ? ` | ×${e.count}` : "";
			if (e.node.m.role === "tool") {
				body.push(
					...toolBlock({
						node: e.node,
						text: e.text,
						src: e.src,
						rep,
					}),
				);
			} else {
				const who =
					e.node.m.role === "assistant"
						? "### 🤖 Assistant"
						: `### ${e.node.m.role}/${e.node.m.contentType}`;
				body.push(
					"",
					who,
					"",
					`<!-- payload #${e.node.i} | ${e.node.m.chars} chars | ${e.src}${rep} -->`,
					"",
					e.text,
				);
			}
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
