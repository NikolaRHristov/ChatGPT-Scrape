// HTML -> Markdown, for captured ChatGPT answers.
//
// Why this exists: the capture stores the answer's DOM (`cap.html`) and its
// flattened `innerText`. innerText loses tables (tab-separated), loses fences,
// and glues a widget's values onto its labels. Serialising the stored HTML keeps
// structure: headings by tag, GFM tables, fenced code with the toolbar language,
// and `data-d-component` blocks mapped to their markdown equivalent.
//
// The walk is over a tree, not a stream of tokens with a cell cursor: an inline
// marker (`**`, `*`, `` ` ``, `[`) belongs to the element that opened it, and a
// cell owns its whole subtree. A positional cursor loses exactly that - a
// `<strong>` inside a `<td>` pushes its opener into the document while the text
// lands in the cell, so the table reads empty and the transcript grows stray
// `**` lines.
//
// Nothing here matches a pattern. Every rule that used to be a regular
// expression - the tag tokeniser, the entity decoder, the tidy passes - is a
// character scan, because a pattern is a second grammar that has to agree with
// the walk, and the places where the two disagreed were the bugs.
//
// Deliberately dependency-free and forgiving: unknown tags contribute their text.

import {
	countRun,
	hasAny,
	isAlnum,
	isAlpha,
	isDigit,
	lower,
	scanTag,
	splitLines,
	stripLineEnds,
} from "./scan.mjs";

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

/**
 * JavaScript's `\s`: the scanner primitives only know ASCII space, but the text
 * being tidied can carry a no-break space from the page. A `\s` class that
 * quietly differs from this set is how a trailing space survives a tidy pass.
 */
const WS = new Set([
	" ",
	"\t",
	"\n",
	"\r",
	"\f",
	"\v",
	"\u00a0",
	"\u1680",
	"\u2000",
	"\u2001",
	"\u2002",
	"\u2003",
	"\u2004",
	"\u2005",
	"\u2006",
	"\u2007",
	"\u2008",
	"\u2009",
	"\u200a",
	"\u2028",
	"\u2029",
	"\u202f",
	"\u205f",
	"\u3000",
	"\ufeff",
]);

const isWs = (c) => WS.has(c);
const isHexDigit = (c) =>
	isDigit(c) || (c >= "a" && c <= "f") || (c >= "A" && c <= "F");

/**
 * Attributes that carry a value, and only those.
 *
 * A valueless attribute was invisible to the tokeniser this replaced, so
 * `attr(n, "hidden")` never saw a bare `hidden` and a bare `data-d-strong`
 * never bolded. That blind spot is reproduced rather than repaired: the
 * archive's bytes are the contract, and a boolean attribute the capture should
 * have written as `hidden=""` is a capture problem, not a writer problem.
 */
function scanAttrs(body) {
	const attrs = {};
	const n = body.length;
	let i = 0;
	while (i < n) {
		const c = body[i];
		if (!(isAlpha(c) || c === "_" || c === ":")) {
			i++;
			continue;
		}
		let j = i + 1;
		while (
			j < n &&
			(isAlnum(body[j]) ||
				body[j] === "-" ||
				body[j] === "_" ||
				body[j] === ":" ||
				body[j] === ".")
		)
			j++;
		const name = body.slice(i, j).toLowerCase();
		let k = j;
		while (k < n && isWs(body[k])) k++;
		if (body[k] !== "=") {
			i = j;
			continue;
		}
		k++;
		while (k < n && isWs(body[k])) k++;
		const q = body[k];
		if (q === '"' || q === "'") {
			const from = k + 1;
			let e = from;
			while (e < n && body[e] !== q) e++;
			if (e >= n) {
				i = j;
				continue;
			}
			attrs[name] = body.slice(from, e);
			i = e + 1;
			continue;
		}
		const from = k;
		while (k < n && !isWs(body[k]) && body[k] !== ">") k++;
		if (k === from) {
			i = j;
			continue;
		}
		attrs[name] = body.slice(from, k);
		i = k;
	}
	return attrs;
}

/** A tag body with its leading and trailing `/` runs removed, as the archive's
 *  tokeniser read `</div>` and `<br/>`. */
function stripSlashes(s) {
	let a = 0;
	let b = s.length;
	while (a < b && s[a] === "/") a++;
	while (b > a && s[b - 1] === "/") b--;
	return s.slice(a, b);
}

/** The tag name as `[A-Za-z0-9:-]+` from the start of the body, lowercased. */
function legacyName(body) {
	let j = 0;
	while (
		j < body.length &&
		(isAlnum(body[j]) || body[j] === ":" || body[j] === "-")
	)
		j++;
	return lower(body.slice(0, j));
}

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
		// scanTag finds the closing `>` that is not inside a quoted value.
		const tag = scanTag(html, lt);
		if (tag && tag.comment) {
			i = tag.end;
			continue;
		}
		// When it cannot name the tag - an unterminated quote, a doctype, `<>` -
		// the archive's reading stands: the tag runs to the next `>` at all.
		const end = tag ? tag.end : html.indexOf(">", lt) + 1;
		if (end <= lt + 1) {
			out.push({ type: "text", text: html.slice(lt) });
			break;
		}
		const raw = html.slice(lt + 1, end - 1);
		// The body is read the way the archive read it - slashes off, trimmed -
		// because a `_` or `.` in a custom element name used to end the name,
		// and `<h1_x>` therefore rendered as a heading. Reproduced, not fixed:
		// the bytes are the contract.
		const body = stripSlashes(raw).trim();
		const name = legacyName(body);
		out.push({
			type: "tag",
			name,
			attrs: scanAttrs(body),
			close: raw.startsWith("/"),
			self: raw.endsWith("/") || VOID.has(name),
		});
		i = end;
	}
	return out;
}

/** Replace every occurrence of the literal `needle`. */
function replaceAll(s, needle, value) {
	let out = "";
	let i = 0;
	for (;;) {
		const at = s.indexOf(needle, i);
		if (at < 0) return out + s.slice(i);
		out += s.slice(i, at) + value;
		i = at + needle.length;
	}
}

/** Decode `&#NN;` / `&#xHH;`. `base` picks the digit class. */
function decodeNumeric(s, base) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf("&#", i);
		if (at < 0) {
			out += s.slice(i);
			break;
		}
		out += s.slice(i, at);
		let j = at + 2;
		if (base === 16) {
			if (s[j] === "x" || s[j] === "X") j++;
			else {
				out += s[at];
				i = at + 1;
				continue;
			}
		}
		const from = j;
		while (j < s.length && (base === 16 ? isHexDigit(s[j]) : isDigit(s[j])))
			j++;
		if (j === from || s[j] !== ";") {
			out += s[at];
			i = at + 1;
			continue;
		}
		const digits = s.slice(from, j);
		out += String.fromCodePoint(parseInt(digits, base));
		i = j + 1;
	}
	return out;
}

// The passes run in this order, one after the other: `&amp;lt;` decodes to `&`
// then to `<`, and a single left-to-right pass over the whole entity table would
// stop at `&lt;`. Reproducing the chain, not the intent, is what keeps the
// archive's bytes still.
const decode = (s) => {
	let out = String(s);
	out = replaceAll(out, "&nbsp;", " ");
	out = replaceAll(out, "&amp;", "&");
	out = replaceAll(out, "&lt;", "<");
	out = replaceAll(out, "&gt;", ">");
	out = replaceAll(out, "&quot;", '"');
	out = replaceAll(out, "&#39;", "'");
	out = decodeNumeric(out, 16);
	out = decodeNumeric(out, 10);
	return out;
};

const CHROME = [
	"sr-only",
	"aria-hidden",
	"copy",
	"feedback",
	"toolbar",
	"action-row",
	"visually-hidden",
];

/** Elements whose whole subtree is chrome or paint, never prose. */
const DROP = new Set([
	"script",
	"style",
	"svg",
	"path",
	"use",
	"defs",
	"g",
	"mask",
	"symbol",
	"head",
	"meta",
	"link",
	"noscript",
	"template",
	"button",
	"input",
	"select",
	"textarea",
]);

/** Tags rendered as inline markdown, never as their own block. */
const INLINE = new Set([
	"a",
	"b",
	"strong",
	"i",
	"em",
	"code",
	"span",
	"sub",
	"sup",
	"mark",
	"small",
	"s",
	"u",
	"del",
	"br",
	"img",
	"abbr",
	"kbd",
	"q",
	"cite",
	"var",
	"time",
]);

const BOLD_ATTRS = ["data-d-default-strong", "data-d-strong"];

/** The first `language-<run>` in a class list, or "". */
function classLang(cls) {
	let i = cls.indexOf("language-");
	while (i >= 0) {
		const from = i + 9;
		let j = from;
		while (
			j < cls.length &&
			(isAlnum(cls[j]) ||
				cls[j] === "_" ||
				cls[j] === "+" ||
				cls[j] === "#" ||
				cls[j] === "-")
		)
			j++;
		if (j > from) return cls.slice(from, j);
		i = cls.indexOf("language-", i + 1);
	}
	return "";
}

function langOf(attrs) {
	const t = (
		attrs["data-language"] ||
		attrs.lang ||
		classLang(attrs.class || "") ||
		""
	).toLowerCase();
	if (!t) return "text";
	if (t === "plain text" || t === "plaintext" || t === "plain") return "text";
	return t;
}

/** Build a node tree from tokens. Stray closes are ignored, unclosed tags close
 *  at the end: a captured DOM is a snapshot, not a guaranteed well-formed doc. */
function buildTree(tokens) {
	const root = { name: "#root", attrs: {}, children: [] };
	const stack = [root];
	for (const tk of tokens) {
		if (tk.type === "text") {
			stack[stack.length - 1].children.push({
				name: "#text",
				attrs: {},
				children: [],
				text: tk.text,
			});
			continue;
		}
		if (tk.close) {
			for (let i = stack.length - 1; i > 0; i--) {
				if (stack[i].name === tk.name) {
					stack.length = i;
					break;
				}
			}
			continue;
		}
		const node = {
			name: tk.name,
			attrs: tk.attrs,
			children: [],
			parent: stack[stack.length - 1],
		};
		stack[stack.length - 1].children.push(node);
		if (!tk.self) stack.push(node);
	}
	return root;
}

const isText = (n) => n.name === "#text";
const attr = (n, k) => n.attrs?.[k];
const comp = (n) => attr(n, "data-d-component") || "";

// Asset markers. The page agent records every <img> and <svg> of a message in
// two passes - all images first, then all svgs - and the assembler turns the
// ⟦A:n⟧ markers into `![](assets/...)`. The numbering therefore has to cover every
// asset node in document order, including ones inside chrome the renderer will
// skip: counting only what gets rendered would shift every later index.
let assetCtx = null;
const markerFor = (n) =>
	assetCtx && n.__asset !== undefined
		? "\u27e6A:" + n.__asset + "\u27e7"
		: null;

/** Number img then svg in document order, matching the agent's two passes. */
function annotateAssets(root) {
	let imgs = 0;
	let svgs = 0;
	const mark = (n) => {
		if (n.name === "img") n.__asset = imgs++;
		else if (n.name === "svg") n.__asset = -svgs++ - 1;
		for (const c of n.children || []) mark(c);
	};
	mark(root);
	const base = imgs;
	const shift = (n) => {
		if (n.__asset !== undefined && n.__asset < 0)
			n.__asset = base - n.__asset - 1;
		for (const c of n.children || []) shift(c);
	};
	shift(root);
	return root;
}

function dropped(n) {
	if (isText(n)) return false;
	if (DROP.has(n.name)) return true;
	if (hasAny(lower(attr(n, "class") || ""), CHROME)) return true;
	if (hasAny(lower(attr(n, "data-testid") || ""), CHROME)) return true;
	if (attr(n, "aria-hidden") === "true") return true;
	if (attr(n, "hidden") !== undefined) return true;
	return false;
}

/** Every whitespace run becomes one space, leading and trailing included. */
function squeezeWs(s) {
	let out = "";
	let space = false;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (isWs(c)) {
			space = true;
			continue;
		}
		if (space) out += " ";
		space = false;
		out += c;
	}
	if (space) out += " ";
	return out;
}

/** A line break and the padding around it are one space, then every other
 *  whitespace run collapses too. */
function collapse(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const c = s[i];
		if (c === "\n") {
			let k = out.length;
			while (k > 0 && (out[k - 1] === " " || out[k - 1] === "\t")) k--;
			out = out.slice(0, k) + " ";
			i++;
			while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
			continue;
		}
		out += c;
		i++;
	}
	return squeezeWs(out);
}

/** Raw text of a subtree, newlines kept: the content of a code block. */
function rawText(n) {
	if (isText(n)) return decode(n.text);
	if (dropped(n)) return "";
	if (n.name === "br") return "\n";
	if (n.name === "img") return "";
	let s = "";
	for (const c of n.children) s += rawText(c);
	return s;
}

function find(n, pred) {
	if (pred(n)) return n;
	for (const c of n.children) {
		const r = find(c, pred);
		if (r) return r;
	}
	return null;
}

function findAll(n, pred, out = []) {
	if (pred(n)) out.push(n);
	for (const c of n.children) findAll(c, pred, out);
	return out;
}

/** Does `s` carry `word` as a whitespace-delimited class token? */
function hasWord(s, word) {
	let i = 0;
	for (;;) {
		const at = s.indexOf(word, i);
		if (at < 0) return false;
		const before = at === 0 || isWs(s[at - 1]);
		const after =
			at + word.length === s.length || isWs(s[at + word.length]);
		if (before && after) return true;
		i = at + 1;
	}
}

/** The language label lives in the block's toolbar, outside the source node. */
function codeLangOf(wrapper, source) {
	const direct = langOf(wrapper.attrs);
	if (direct !== "text") return direct;
	const inner = source && langOf(source.attrs);
	if (inner && inner !== "text") return inner;
	const labelled = find(
		wrapper,
		(x) => !isText(x) && attr(x, "data-language") !== undefined,
	);
	if (labelled) {
		const l = langOf(labelled.attrs);
		if (l !== "text") return l;
	}
	// ChatGPT's own toolbar label: <div class="min-w-0 truncate flex-1">Rust</div>
	const toolbar = find(wrapper, (x) =>
		hasWord(attr(x, "class") || "", "truncate"),
	);
	if (toolbar) {
		const t = rawText(toolbar).trim();
		if (t && t.length <= 20) return langOf({ "data-language": t });
	}
	return "text";
}

/** Is `node` inside `root`? */
function inside(node, root) {
	if (!root) return false;
	for (let n = node; n; n = n.parent) if (n === root) return true;
	return false;
}

/** The body of a code block: the marked source div, or the `<pre>` it renders
 *  into. Both shapes occur in one thread; a `<pre>` with no marker is the
 *  ordinary one for highlighted code. */
function codeSource(n) {
	return (
		find(n, (x) => attr(x, "data-code-block-source") !== undefined) ||
		find(n, (x) => x.name === "pre") ||
		null
	);
}

/** Longest run of `ch` anywhere in `s`. */
function longestRun(s, ch) {
	let best = 0;
	let i = 0;
	while (i < s.length) {
		if (s[i] !== ch) {
			i++;
			continue;
		}
		const n = countRun(s, i, ch);
		if (n > best) best = n;
		i += n;
	}
	return best;
}

function fenceFor(body) {
	return "`".repeat(Math.max(3, longestRun(body, "`") + 1));
}

function codeBlock(wrapper, source) {
	let body = source ? rawText(source) : rawText(wrapper);
	let i = 0;
	while (i < body.length && body[i] === "\n") i++;
	body = body.slice(i);
	let end = body.length;
	while (end > 0 && isWs(body[end - 1])) end--;
	body = body.slice(0, end);
	if (!body.trim()) return "";
	const fence = fenceFor(body);
	return fence + codeLangOf(wrapper, source) + "\n" + body + "\n" + fence;
}

function inlineCode(n) {
	const body = squeezeWs(rawText(n)).trim();
	if (!body) return "";
	// inline code needs the shortest run that cannot close early: one backtick
	// unless the content itself carries backticks. Three is a *block* fence, and
	// using it inline turned every identifier into ```InvokeViaNode```.
	const fence = "`".repeat(longestRun(body, "`") + 1);
	const pad = body.startsWith("`") || body.endsWith("`") ? " " : "";
	return fence + pad + body + pad + fence;
}

function tableOf(n) {
	const rows = [];
	for (const tr of findAll(n, (x) => x.name === "tr")) {
		const cells = tr.children.filter(
			(c) => c.name === "td" || c.name === "th",
		);
		if (!cells.length) continue;
		rows.push({
			head: cells.some((c) => c.name === "th"),
			cells: cells.map((c) => cellText(c)),
		});
	}
	if (!rows.length) return "";
	const cols = Math.max(...rows.map((r) => r.cells.length));
	const pad = (r) => {
		const c = r.cells.slice(0, cols);
		while (c.length < cols) c.push("");
		return c;
	};
	const lines = [];
	const header = rows[0].head ? pad(rows.shift()) : null;
	const body = rows.filter((r) => r.cells.some((c) => c.trim()));
	if (!header && !body.length) return "";
	lines.push("| " + (header || Array(cols).fill("")).join(" | ") + " |");
	lines.push("| " + Array(cols).fill("---").join(" | ") + " |");
	for (const r of body) lines.push("| " + pad(r).join(" | ") + " |");
	return lines.join("\n");
}

/** Escape every `|` so a cell cannot open a new column. */
function escapePipes(s) {
	let out = "";
	for (let i = 0; i < s.length; i++) out += s[i] === "|" ? "\\|" : s[i];
	return out;
}

/** A cell is inline by definition: one line, no block breaks, `|` escaped. */
function cellText(n) {
	let s = "";
	for (const c of n.children) s += renderInline(c);
	return escapePipes(collapse(s)).trim();
}

/** Drop every `**`; bold inside bold would otherwise double the marker. */
function stripDoubleStars(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		if (s[i] === "*" && s[i + 1] === "*") {
			i += 2;
			continue;
		}
		out += s[i];
		i++;
	}
	return out;
}

/** Drop every `*`. */
function stripStars(s) {
	let out = "";
	for (let i = 0; i < s.length; i++) if (s[i] !== "*") out += s[i];
	return out;
}

/** Drop the leading and the trailing run of `*`. */
function stripEdgeStars(s) {
	let from = 0;
	while (from < s.length && s[from] === "*") from++;
	let to = s.length;
	while (to > from && s[to - 1] === "*") to--;
	return s.slice(from, to);
}

/** Is this an absolute or archive-local image URL? */
function isImageSrc(src) {
	return (
		src.startsWith("http:") ||
		src.startsWith("https:") ||
		src.startsWith("../") ||
		src.startsWith("assets/")
	);
}

function renderInline(n) {
	if (isText(n)) return decode(n.text);
	// an asset node becomes a marker before any chrome rule can drop it: the
	// assembler turns the marker into `![](assets/...)`, and the agent already
	// recorded the bytes
	const mark = markerFor(n);
	if (mark) return mark;
	if (dropped(n)) return "";
	const kind = comp(n);
	if (n.name === "br") return " ";
	if (n.name === "img") {
		const src = attr(n, "src") || "";
		const alt = attr(n, "alt") || "";
		if (isImageSrc(src)) return `![${alt}](${src})`;
		return "";
	}
	const inner = () => n.children.map(renderInline).join("");

	if (n.name === "code") return inlineCode(n);
	if (n.name === "strong" || n.name === "b") {
		const t = inner().trim();
		return t ? `**${stripDoubleStars(t)}**` : "";
	}
	if (n.name === "em" || n.name === "i") {
		const t = inner().trim();
		if (!t) return "";
		if (t.includes("**")) return t;
		return `*${stripStars(t)}*`;
	}
	if (n.name === "a") {
		const href = attr(n, "href") || "";
		const t = inner().trim();
		if (!href || !t) return t;
		return `[${t}](${href})`;
	}
	if (n.name === "td" || n.name === "th") return cellText(n);
	if (n.name === "table") return collapse(tableOf(n));

	if (kind === "caption") {
		const t = inner().trim();
		if (!t) return "";
		if (t.startsWith("**") && t.endsWith("**")) return t;
		return `*${stripEdgeStars(t)}*`;
	}
	if (kind === "badge") {
		const t = inner().trim();
		return t ? `\`${t}\`` : "";
	}
	if (kind === "icon") return "";
	if (kind === "code") return inlineCode(n);
	if (kind === "link") {
		const href = attr(n, "href") || attr(n, "data-href") || "";
		const t = inner().trim();
		return href && t ? `[${t}](${href})` : t;
	}
	if (kind === "title" || kind === "text" || kind === "box") {
		const t = inner().trim();
		if (BOLD_ATTRS.some((k) => attr(n, k) !== undefined)) {
			return t ? `**${stripDoubleStars(t)}**` : "";
		}
		return t;
	}
	if (BOLD_ATTRS.some((k) => attr(n, k) !== undefined)) {
		const t = inner().trim();
		return t ? `**${stripDoubleStars(t)}**` : "";
	}
	if (
		attr(n, "data-d-weight") === "semibold" ||
		attr(n, "data-d-weight") === "bold"
	) {
		const t = inner().trim();
		return t ? `**${stripDoubleStars(t)}**` : "";
	}
	return inner();
}

function listOf(n, depth) {
	const ordered = n.name === "ol";
	let i = 0;
	const lines = [];
	for (const c of n.children) {
		if (c.name !== "li") continue;
		i++;
		const marker = ordered ? `${i}. ` : "- ";
		const parts = [];
		for (const k of c.children) {
			if (k.name === "ul" || k.name === "ol")
				parts.push("\n" + listOf(k, depth + 1));
			else parts.push(renderInline(k));
		}
		const text = collapseNewlines(parts.join(""), 1).trim();
		const indent = "  ".repeat(depth);
		const [first, ...rest] = text.split("\n");
		lines.push(indent + marker + first.trim());
		for (const r of rest) lines.push(indent + "  " + r.trim());
	}
	return lines.join("\n");
}

/** Children of a block container: consecutive inline nodes form one paragraph,
 *  block children stand alone. Without this, a `<strong>` inside a `<p>` is
 *  pushed onto its own line and the sentence breaks around it. */
function renderChildren(n) {
	const blocks = [];
	let run = "";
	const flush = () => {
		const t = collapse(run).trim();
		if (t) blocks.push(t);
		run = "";
	};
	for (const c of n.children) {
		if (isText(c) || INLINE.has(c.name)) run += renderInline(c);
		else {
			flush();
			const b = renderBlock(c);
			if (b) blocks.push(b);
		}
	}
	flush();
	return blocks.join("\n\n");
}

function isHeading(name) {
	return (
		name.length === 2 && name[0] === "h" && name[1] >= "1" && name[1] <= "6"
	);
}

function renderBlock(n) {
	if (isText(n)) {
		const t = collapse(decode(n.text)).trim();
		return t;
	}
	const mark = markerFor(n);
	if (mark) return mark;
	if (dropped(n)) return "";
	const kind = comp(n);
	const kids = () => renderChildren(n);

	if (n.name === "br") return "";
	if (n.name === "hr") return "---";
	if (n.name === "img") return renderInline(n);
	if (isHeading(n.name)) {
		const level = Number(n.name[1]);
		const t = collapse(n.children.map(renderInline).join("")).trim();
		return t ? "#".repeat(level) + " " + t : "";
	}
	if (n.name === "pre") return codeBlock(n, n);
	if (attr(n, "data-code-block-source") !== undefined) return codeBlock(n, n);
	if (attr(n, "data-code-block") !== undefined) {
		const source = codeSource(n);
		return source ? codeBlock(n, source) : kids();
	}
	if (attr(n, "data-client-defined-widget") !== undefined) {
		const block = find(
			n,
			(x) =>
				attr(x, "data-code-block") !== undefined ||
				attr(x, "data-code-block-source") !== undefined,
		);
		if (block) return codeBlock(block, codeSource(block) || block);
		return kids();
	}
	if (n.name === "table") return tableOf(n);
	if (n.name === "ul" || n.name === "ol") return listOf(n, 0);
	if (n.name === "li") {
		const t = collapse(n.children.map(renderInline).join("")).trim();
		return t ? "- " + t : "";
	}
	if (n.name === "blockquote") {
		const t = kids();
		return t
			? t
					.split("\n")
					.map((l) => (l ? "> " + l : ">"))
					.join("\n")
			: "";
	}
	if (INLINE.has(n.name)) {
		const t = renderInline(n);
		return t.trim();
	}

	if (kind === "title") {
		const t = collapse(n.children.map(renderInline).join("")).trim();
		return t ? "### " + t : "";
	}
	if (kind === "caption") {
		const t = collapse(n.children.map(renderInline).join("")).trim();
		if (!t) return "";
		if (t.startsWith("**") && t.endsWith("**")) return t;
		return `*${stripEdgeStars(t)}*`;
	}
	if (kind === "divider") return "---";
	if (kind === "list-item") {
		const t = collapse(n.children.map(renderInline).join("")).trim();
		return t ? "- " + t : "";
	}
	if (kind === "icon") return "";
	if (kind === "badge") return renderInline(n);
	if (kind === "code") return inlineCode(n);
	if (kind === "spacer") return "";
	return kids();
}

/** `\r\n` and a lone `\r` both become `\n`. */
function normalizeNewlines(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		if (s[i] === "\r") {
			out += "\n";
			i++;
			if (s[i] === "\n") i++;
			continue;
		}
		out += s[i];
		i++;
	}
	return out;
}

/** A run of `n` newlines keeps at most `max` of them. */
function collapseNewlines(s, max = 2) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		if (s[i] !== "\n") {
			out += s[i];
			i++;
			continue;
		}
		const n = countRun(s, i, "\n");
		out += "\n".repeat(Math.min(n, max));
		i += n;
	}
	return out;
}

/** A line that is nothing but one to three `*`: a stranded emphasis opener. */
function starsOnly(line) {
	if (!line.length || line.length > 3) return false;
	for (let i = 0; i < line.length; i++) if (line[i] !== "*") return false;
	return true;
}

/** One to three `*`, then only spaces and tabs, then the line break. */
function starMarkerLine(line) {
	let i = 0;
	while (i < line.length && i < 3 && line[i] === "*") i++;
	if (i === 0) return false;
	if (i < line.length && line[i] === "*") return false;
	while (i < line.length && (line[i] === " " || line[i] === "\t")) i++;
	return i === line.length;
}

function dropStarOnlyLines(s) {
	const lines = splitLines(s);
	for (let k = 0; k < lines.length; k++)
		if (starsOnly(lines[k])) lines[k] = "";
	return lines.join("\n");
}

/** The whole line goes, including its break - not just the marker. */
function dropStarMarkerLines(s) {
	const lines = splitLines(s);
	const out = [];
	for (let k = 0; k < lines.length; k++) {
		if (k < lines.length - 1 && starMarkerLine(lines[k])) continue;
		out.push(lines[k]);
	}
	return out.join("\n");
}

/** `***text***` is bold that was already bold: two markers say it once. */
function tripleStarBold(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		if (s[i] !== "*") {
			out += s[i];
			i++;
			continue;
		}
		const run = countRun(s, i, "*");
		if (run < 3) {
			out += s.slice(i, i + run);
			i += run;
			continue;
		}
		// The match can only start at the last three of the run: a start one
		// star earlier would need `[^*\n]+` to begin on a star.
		const start = i + run - 3;
		let j = start + 3;
		const textStart = j;
		while (j < s.length && s[j] !== "*" && s[j] !== "\n") j++;
		if (j > textStart && countRun(s, j, "*") >= 3) {
			out += s.slice(i, start) + "**" + s.slice(textStart, j) + "**";
			i = j + 3;
			continue;
		}
		out += s.slice(i, i + run);
		i += run;
	}
	return out;
}

/** Every three `*` in a run shrink to two; the remainder stays. */
function shrinkTripleStars(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		if (s[i] !== "*") {
			out += s[i];
			i++;
			continue;
		}
		const run = countRun(s, i, "*");
		out += "**".repeat(Math.floor(run / 3)) + "*".repeat(run % 3);
		i += run;
	}
	return out;
}

/** Where an all-empty table row that starts at `p` ends, or -1.
 *  The row may span line breaks: the whitespace between two `|` is `\s`, so a
 *  column of empty cells reads as one match. */
function emptyRowEnd(s, p) {
	let q = p + 1;
	let end = -1;
	for (;;) {
		let r = q;
		while (r < s.length && isWs(s[r])) r++;
		if (s[r] !== "|") break;
		q = r + 1;
		if (q === s.length || s[q] === "\n") end = q;
	}
	return end;
}

/** Drop table rows whose every cell is empty. */
function dropEmptyRows(s) {
	let out = "";
	let i = 0;
	let copied = 0;
	while (i < s.length) {
		if (s[i] === "|" && (i === 0 || s[i - 1] === "\n")) {
			const end = emptyRowEnd(s, i);
			if (end > i) {
				out += s.slice(copied, i);
				i = end;
				copied = end;
				continue;
			}
		}
		const nl = s.indexOf("\n", i);
		if (nl < 0) break;
		i = nl + 1;
	}
	return out + s.slice(copied);
}

function tidy(md) {
	let s = normalizeNewlines(md);
	s = stripLineEnds(s);
	s = collapseNewlines(s);
	s = dropStarOnlyLines(s);
	s = dropStarMarkerLines(s);
	s = tripleStarBold(s);
	s = shrinkTripleStars(s);
	s = dropEmptyRows(s);
	s = collapseNewlines(s).trim();
	return s;
}

/** The TeX of a `<math>` element, or null: the `<annotation>` that carries it is
 *  nested under markup the walk would otherwise drop. */
function mathTexAt(s, at) {
	const tagEnd = s.indexOf(">", at + 5);
	if (tagEnd < 0) return null;
	let from = tagEnd + 1;
	for (;;) {
		const p = s.indexOf("<annotation", from);
		if (p < 0) return null;
		const e = s.indexOf(">", p + 11);
		if (e < 0) return null;
		if (!s.slice(p, e).includes('encoding="application/x-tex"')) {
			from = p + 1;
			continue;
		}
		const close = s.indexOf("</annotation>", e + 1);
		if (close < 0) return null;
		const mathClose = s.indexOf("</math>", close + 13);
		if (mathClose < 0) return null;
		return { end: mathClose + 7, tex: s.slice(e + 1, close) };
	}
}

/** Lift each `<math>` block out as a `$$` fence, in place. */
function liftMath(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf("<math", i);
		if (at < 0) {
			out += s.slice(i);
			break;
		}
		const m = mathTexAt(s, at);
		if (!m) {
			out += s.slice(i, at + 1);
			i = at + 1;
			continue;
		}
		out += s.slice(i, at) + "\n\n$$\n" + decode(m.tex).trim() + "\n$$\n\n";
		i = m.end;
	}
	return out;
}

/** A `<math>` with no TeX annotation contributes nothing but its markup. */
function stripMath(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf("<math", i);
		if (at < 0) {
			out += s.slice(i);
			break;
		}
		const tagEnd = s.indexOf(">", at + 5);
		if (tagEnd < 0) {
			out += s.slice(i);
			break;
		}
		const close = s.indexOf("</math>", tagEnd + 1);
		if (close < 0) {
			out += s.slice(i, at + 1);
			i = at + 1;
			continue;
		}
		out += s.slice(i, at);
		i = close + 7;
	}
	return out;
}

/** KaTeX paints the formula twice: the MathML copy and a styled span tree. */
const KATEX_OPEN = '<span class="katex-html"';
const KATEX_CLOSE = "</span></span></span>";

function stripKatexHtml(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf(KATEX_OPEN, i);
		if (at < 0) {
			out += s.slice(i);
			break;
		}
		const end = s.indexOf(KATEX_CLOSE, at + KATEX_OPEN.length);
		if (end < 0) {
			out += s.slice(i);
			break;
		}
		out += s.slice(i, at);
		i = end + KATEX_CLOSE.length;
	}
	return out;
}

/** Serialise an HTML fragment to Markdown.
 *
 *  The cap exists to bound a pathological capture, not to trim a long answer:
 *  at 400k it silently cut the tail of the eight largest answers in the
 *  archive - 8.7% of prose lines, a whole "Scope and limitations" section.
 *  Eight million characters is above anything the capture produces, so the
 *  default keeps the document whole; a caller that still wants a bound gets
 *  the cut marked in the output rather than hidden. */
export function htmlToMarkdown(html, { maxChars = 8_000_000 } = {}) {
	const full = String(html || "");
	const cut = full.length > maxChars;
	const src = cut ? full.slice(0, maxChars) : full;
	if (!src.trim()) return "";

	const prepared = stripKatexHtml(stripMath(liftMath(src)));

	const tree = buildTree(tokenize(prepared));
	annotateAssets(tree);
	assetCtx = true;
	let md;
	try {
		md = tidy(renderBlock(tree));
	} finally {
		assetCtx = null;
	}
	if (!cut) return md;
	return md + "\n\n<!-- truncated at " + maxChars + " chars -->";
}
