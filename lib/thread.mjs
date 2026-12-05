// The transcript: payload order, rendered markdown where the DOM showed the node,
// payload text (marked as such) where it did not. Images are inlined with paths
// relative to the transcript file itself.
//
// Tool nodes are the one shape that cannot be printed raw: a single result is
// often a JSON envelope (`{content, encoding, sha, display_url, display_title}`)
// wrapped in the page's own chrome ("Page: turn18", "Showing 7 of 7 lines.") and
// prefixed with UI line numbers (`[L1]`, `[L2]`). Printed verbatim, one result is
// a page of escaped JSON and a long agent thread is megabytes of it. Here the
// envelope is unwrapped: the title becomes the heading, the link, sha and
// encoding become one meta line, and the content is emitted as a real code block
// in the language its extension names. Anything that is not that envelope is
// fenced as JSON or as text, and a block longer than `MAX_TOOL_LINES` says so and
// points at the message file that holds all of it.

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

/** Inline budget per tool result; the rest lives in the message file. */
export const MAX_TOOL_LINES = 80;

/** The page's own chrome around a tool result, not the result. */
const CHROME = ["Showing ", "Response output was truncated"];

/** `Citation Marker:` lines carry invisible-use glyphs, not text. */
const isCitationMarker = (t) => t.startsWith("Citation Marker:");

/** `Page: turnN` is the page's own counter and says nothing about the result. */
const isPageCounter = (t) => t.startsWith("Page: ");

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
			if (isCitationMarker(t) || isPageCounter(t)) continue;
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

/** Drop the page's `[L12] ` prefixes; they number a viewport, not the result. */
export function stripLineNumbers(s) {
	const out = [];
	for (const line of String(s ?? "").split("\n")) {
		if (line[0] === "[") {
			let i = 1;
			if (line[i] === "L") i++;
			const from = i;
			while (i < line.length && line[i] >= "0" && line[i] <= "9") i++;
			if (
				i > from &&
				line[i] === "]" &&
				(line[i + 1] === " " || i + 1 === line.length)
			) {
				out.push(line.slice(i + 2));
				continue;
			}
		}
		out.push(line);
	}
	return out.join("\n");
}

const LANGS = [
	[".sh", "sh"],
	[".bash", "sh"],
	[".zsh", "sh"],
	[".ts", "ts"],
	[".tsx", "tsx"],
	[".js", "js"],
	[".jsx", "jsx"],
	[".mjs", "js"],
	[".rs", "rust"],
	[".json", "json"],
	[".md", "md"],
	[".toml", "toml"],
	[".yml", "yaml"],
	[".yaml", "yaml"],
	[".py", "py"],
	[".css", "css"],
	[".scss", "scss"],
	[".html", "html"],
	[".svg", "xml"],
	[".xml", "xml"],
	[".c", "c"],
	[".h", "c"],
	[".cpp", "cpp"],
	[".go", "go"],
	[".java", "java"],
	[".kt", "kotlin"],
	[".rb", "ruby"],
	[".lua", "lua"],
	[".sql", "sql"],
	[".diff", "diff"],
	[".patch", "diff"],
];

/** Language from a file name, by suffix; `text` when nothing matches. */
export function langFor(name) {
	const s = String(name || "").toLowerCase();
	for (const [ext, lang] of LANGS) if (s.endsWith(ext)) return lang;
	return "text";
}

/** The message file that holds a node's full text. */
function messageFile(node) {
	const id = (node.m.messageId || "").slice(0, 8) || "noid";
	return `messages/${String(node.i).padStart(4, "0")}-${node.m.role}-${id}.md`;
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

/** A tool result: envelope unwrapped when it is one, capped and announced when long. */
function toolBlock({ node, rep }) {
	const label = `${node.m.role}/${node.m.contentType}`;
	const { meta, body } = splitToolText(node.m.text);
	const cleaned = stripLineNumbers(body).trim();

	let title = "";
	let code = cleaned;
	let lang = "text";
	const info = [...meta];

	let parsed = null;
	if (cleaned.startsWith("{") || cleaned.startsWith("[")) {
		try {
			parsed = JSON.parse(cleaned);
		} catch {
			parsed = null;
		}
	}
	if (
		parsed &&
		typeof parsed === "object" &&
		typeof parsed.content === "string"
	) {
		title = parsed.display_title || "";
		code = parsed.content;
		lang = langFor(title || parsed.display_url || "");
		// A tool result is often a JSON string inside a JSON envelope (a GitHub
		// tree listing, a search payload). Pretty-print it instead of emitting one
		// 13 KB escaped line.
		const inner = code.trim();
		if (
			lang === "text" &&
			(inner.startsWith("{") || inner.startsWith("["))
		) {
			try {
				code = JSON.stringify(JSON.parse(inner), null, 2);
				lang = "json";
			} catch {
				/* not JSON after all: keep the string as it came */
			}
		}
		if (parsed.display_url)
			info.unshift(
				`[${title || parsed.display_url}](${parsed.display_url})`,
			);
		if (parsed.encoding) info.push(parsed.encoding);
		if (parsed.sha)
			info.push("sha `" + String(parsed.sha).slice(0, 12) + "`");
		if (typeof parsed.size === "number") info.push(parsed.size + " B");
	} else if (parsed) {
		code = JSON.stringify(parsed, null, 2);
		lang = "json";
	}

	const lines = code.split("\n");
	let dropped = 0;
	if (lines.length > MAX_TOOL_LINES) {
		dropped = lines.length - MAX_TOOL_LINES;
		code = lines.slice(0, MAX_TOOL_LINES).join("\n");
	}
	const fence = fenceFor(code);

	const out = [
		"",
		`### 🧰 ${title || label}`,
		"",
		`<!-- payload #${node.i} | ${node.m.chars} chars | payload${rep} -->`,
	];
	if (info.length) out.push("", `*${info.join(" · ")}*`);
	out.push("", fence + lang, code, fence);
	if (dropped)
		out.push(
			"",
			`<!-- ${dropped} more line${dropped === 1 ? "" : "s"} of this tool result: ${messageFile(node)} -->`,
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
