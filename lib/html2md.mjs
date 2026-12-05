// HTML -> Markdown, for captured ChatGPT answers.
//
// Why this exists: the capture stores the answer's DOM (`cap.html`) and its
// flattened `innerText`. innerText loses tables (tab-separated), loses fences,
// and glues a widget's values onto its labels. Serialising the stored HTML keeps
// structure: headings by tag, GFM tables, fenced code with the toolbar language,
// and `data-d-component` blocks mapped to their markdown equivalent.
//
// Deliberately dependency-free and forgiving: unknown tags contribute their text.

const VOID = new Set([
	"br",
	"img",
	"hr",
	"input",
	"meta",
	"link",
	"source",
	"use",
	"path",
	"circle",
	"rect",
	"line",
	"polygon",
	"polyline",
	"ellipse",
]);

/** Minimal tag tokenizer: [{type:'tag'|'text', name, attrs, text, close, self}] */
function tokenize(html) {
	const out = [];
	let i = 0;
	while (i < html.length) {
		const lt = html.indexOf("<", i);
		if (lt < 0) {
			out.push({ type: "text", text: html.slice(i) });
			break;
		}
		if (lt > i) out.push({ type: "text", text: html.slice(i, lt) });
		const gt = html.indexOf(">", lt);
		if (gt < 0) {
			out.push({ type: "text", text: html.slice(lt) });
			break;
		}
		const raw = html.slice(lt + 1, gt);
		if (raw.startsWith("!--")) {
			const end = html.indexOf("-->", lt);
			i = end < 0 ? html.length : end + 3;
			continue;
		}
		const close = raw.startsWith("/");
		const self = raw.endsWith("/");
		const body = raw.replace(/^\/+/, "").replace(/\/+$/, "").trim();
		const name = (body.match(/^([A-Za-z0-9:-]+)/) || [
			,
			"",
		])[1].toLowerCase();
		const attrs = {};
		for (const m of body.matchAll(
			/([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g,
		)) {
			attrs[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
		}
		out.push({
			type: "tag",
			name,
			attrs,
			close,
			self: self || VOID.has(name),
		});
		i = gt + 1;
	}
	return out;
}

const decode = (s) =>
	String(s)
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&#x([0-9a-f]+);/gi, (_, h) =>
			String.fromCodePoint(parseInt(h, 16)),
		)
		.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));

const CHROME =
	/(sr-only|aria-hidden|copy|feedback|toolbar|action-row|visually-hidden)/i;

function langOf(attrs) {
	const t = (attrs["data-language"] || attrs.lang || "").toLowerCase();
	if (t) return t;
	return "text";
}

/** Serialise an HTML fragment to Markdown. */
export function htmlToMarkdown(html, { maxChars = 400000 } = {}) {
	const src = String(html || "").slice(0, maxChars);
	if (!src.trim()) return "";

	const prepared = src
		.replace(
			/<math[^>]*>[\s\S]*?<annotation[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>[\s\S]*?<\/math>/g,
			(_, tex) => "\n\n$$\n" + decode(tex).trim() + "\n$$\n\n",
		)
		.replace(/<math[^>]*>[\s\S]*?<\/math>/g, "")
		.replace(/<span class="katex-html"[\s\S]*?<\/span><\/span><\/span>/g, "");

	const tokens = tokenize(prepared);
	const out = [];
	const stack = [];
	let listDepth = 0;
	let preDepth = 0;
	let codeBuf = null;
	let codeLang = "text";
	let table = null;
	let row = null;
	let cell = null;
	const comps = [];

	const push = (s) => {
		if (s) out.push(s);
	};
	const block = (s) => {
		if (!s) return;
		if (out.length && !out[out.length - 1].endsWith("\n\n")) push("\n\n");
		push(s);
		push("\n\n");
	};

	let skipDepth = 0;
	for (const tk of tokens) {
		if (tk.type === "text") {
			if (skipDepth > 0) continue;
			if (codeBuf !== null) {
				codeBuf += decode(tk.text);
				continue;
			}
			if (cell !== null) {
				cell.text += decode(tk.text);
				continue;
			}
			const t = decode(tk.text).replace(/[ \t]*\n[ \t]*/g, " ");
			if (t.trim()) push(t.replace(/\s+/g, " "));
			continue;
		}

		const { name, attrs, close, self } = tk;
		if (
			CHROME.test(attrs.class || "") ||
			CHROME.test(attrs["data-testid"] || "")
		)
			continue;

		if (self) {
			if (name === "br") {
				push(codeBuf !== null ? "\n" : "  \n");
				continue;
			}
			if (name === "hr") {
				block("---");
				continue;
			}
			if (name === "img") {
				const alt = attrs.alt || "";
				const srcUrl = attrs.src || "";
				if (srcUrl.startsWith("data:")) continue; // bytes live in assets/
				if (/^(https?:|\.\.\/|assets\/)/.test(srcUrl))
					push(`![${alt}](${srcUrl})`);
				continue;
			}
			continue;
		}

		if (close) {
			stack.pop();
			if (skipDepth > 0) { skipDepth--; continue; }
			// close the markdown marker for a component we opened
			const top = comps.length ? comps[comps.length - 1] : null;
			if (top && top.tag === name) {
				comps.pop();
				if (top.kind === "caption") push("*");
				if (
					top.kind === "title" ||
					top.kind === "text" ||
					top.kind === "box" ||
					top.kind === "row"
				)
					push("\n\n");
			}
			if (name === "code" && codeBuf !== null) continue;
			if (
				name === "pre" ||
				(name === "div" &&
					attrs["data-code-block-source"] !== undefined)
			) {
				if (codeBuf !== null) {
					const body = codeBuf.replace(/^\n+|\n+$/g, "");
					block("```" + codeLang + "\n" + body + "\n```");
					codeBuf = null;
					preDepth = Math.max(0, preDepth - 1);
				}
				continue;
			}
			if (name === "td" || name === "th") {
				if (cell !== null && row) row.cells.push(cell);
				cell = null;
				continue;
			}
			if (name === "tr") {
				if (row && row.cells.length) {
					if (!table) table = { head: null, rows: [] };
					if (!table.head && row.head) table.head = row.cells;
					else table.rows.push(row.cells);
				}
				row = null;
				continue;
			}
			if (name === "table") {
				if (table) {
					const cols =
						(table.head || table.rows[0] || []).length || 1;
					const fmt = (c) =>
						String(c.text || "")
							.replace(/\s+/g, " ")
							.replace(/\|/g, "\\|")
							.trim();
					const lines = [];
					if (table.head) {
						lines.push(
							"| " + table.head.map(fmt).join(" | ") + " |",
						);
						lines.push(
							"| " + Array(cols).fill("---").join(" | ") + " |",
						);
					} else {
						lines.push(
							"| " + Array(cols).fill("").join(" | ") + " |",
						);
						lines.push(
							"| " + Array(cols).fill("---").join(" | ") + " |",
						);
					}
					for (const r of table.rows)
						lines.push("| " + r.map(fmt).join(" | ") + " |");
					block(lines.join("\n"));
					table = null;
				}
				continue;
			}
			if (name === "li") {
				listDepth = Math.max(0, listDepth - 1);
				continue;
			}
			if (/^h[1-6]$/.test(name)) {
				push("\n\n");
				continue;
			}
			if (name === "p" || name === "blockquote" || name === "div") {
				push("\n\n");
				continue;
			}
			if (name === "strong" || name === "b") {
				push("**");
				continue;
			}
			if (name === "em" || name === "i") {
				push("*");
				continue;
			}
			if (name === "a") {
				push("]");
				continue;
			}
			continue;
		}

		// opening
		stack.push(name);
		if (/katex-html/i.test(attrs.class || "")) { skipDepth++; continue; }

		if (name === "pre" || attrs["data-code-block-source"] !== undefined) {
			preDepth++;
			codeBuf = "";
			codeLang = langOf(attrs);
			continue;
		}
		if (name === "code" && preDepth > 0) continue;
		if (name === "table") {
			table = { head: null, rows: [] };
			continue;
		}
		if (name === "tr") {
			row = { cells: [], head: false };
			continue;
		}
		if (name === "th") {
			cell = { text: "", head: true };
			if (row) row.head = true;
			continue;
		}
		if (name === "td") {
			cell = { text: "", head: false };
			continue;
		}
		if (name === "li") {
			listDepth++;
			push("\n" + "  ".repeat(Math.max(0, listDepth - 1)) + "- ");
			continue;
		}
		if (/^h([1-6])$/.test(name)) {
			push("\n\n" + "#".repeat(Number(name[1])) + " ");
			continue;
		}
		if (name === "blockquote") {
			push("\n\n> ");
			continue;
		}
		if (name === "strong" || name === "b") {
			push("**");
			continue;
		}
		if (name === "em" || name === "i") {
			push("*");
			continue;
		}
		if (name === "a" && attrs.href) {
			push("[");
			continue;
		}
		if (name === "code") {
			push("`");
			continue;
		}

		// component DSL: map the block kinds the renderer uses
		const comp = attrs["data-d-component"];
		if (comp) comps.push({ tag: name, kind: comp });
		if (comp === "title") {
			push("\n\n### ");
			continue;
		}
		if (comp === "caption") {
			push("\n\n*");
			continue;
		}
		if (comp === "divider") {
			block("---");
			continue;
		}
		if (comp === "list-item") {
			push("\n- ");
			continue;
		}
		if (comp === "text" || comp === "box" || comp === "row") {
			push("\n\n");
			continue;
		}
	}

	let md = out.join("");
	md = md
		.replace(/\n{3,}/g, "\n\n")
		.replace(/[ \t]+$/gm, "")
		.trim();
	// a caption closed by `*` needs its opener; drop unbalanced markers
	md = md.replace(/\*\s*\n/g, "\n");
	// a caption closing after a <strong> leaves `**text*`; balance the run
	md = md.replace(/\*\*([^*\n]+)\*(?!\*)/g, "**$1**");
	md = md.replace(/\*([^*\n]+)\*\*(?!\*)/g, "**$1**");
	// a caption around bold text would triple the marker; bold already says it
	md = md.replace(/\*\*\*/g, "**");
	// display math owns its line: KaTeX glyph spans can trail the closing $$
	md = md.replace(/(\$\$[\s\S]*?\$\$)[^\n]*/g, "$1");
	return md;
}
