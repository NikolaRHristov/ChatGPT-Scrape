// Payload text is not clean markdown: the model writes Pandoc-style heading
// attributes ({#anchor}), a component DSL (<box><title><caption>...), and HTML
// entities. The rendered DOM is clean but only exists for what was on screen, so
// the payload path is normalised here.
//
// Nothing here matches a pattern. Every rule that used to be a regular
// expression - the entity decoder, the element scanner, the whitespace tidies -
// is a character scan, because a pattern is a second grammar that has to agree
// with the writer, and the places where the two disagreed were the bugs.

import { isAlnum, isAlpha, isDigit, isNameChar, lower } from "./scan.mjs";

const ENTITIES = {
	"&quot;": '"',
	"&#34;": '"',
	"&#39;": "'",
	"&apos;": "'",
	"&amp;": "&",
	"&lt;": "<",
	"&gt;": ">",
	"&nbsp;": " ",
	"&mdash;": "-",
	"&ndash;": "-",
	"&hellip;": "...",
};

/**
 * JavaScript's `\s`: the scanner primitives only know ASCII space, but a payload
 * carries no-break spaces from the page. A `\s` class that quietly differs from
 * this set is how a table cell keeps a stray space.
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

/** Entity names are `[a-z#0-9]+` under the `i` flag: letters, digits, `#`. */
const isEntityChar = (c) => isAlpha(c) || isDigit(c) || c === "#";

/** Index of `needle` (already lower-case) at or after `from`, or -1. */
function findIgnoreCase(s, needle, from) {
	let i = from;
	while (i + needle.length <= s.length) {
		const at = s.indexOf(needle[0], i);
		if (at < 0 || at + needle.length > s.length) return -1;
		let k = 1;
		while (k < needle.length && lower(s[at + k]) === needle[k]) k++;
		if (k === needle.length) return at;
		i = at + 1;
	}
	return -1;
}

export function decodeEntities(s) {
	// `&name;` with an unknown name is left alone, so the scan has to hand the
	// `&` back and resume after it rather than swallowing the token.
	const src = String(s || "");
	let out = "";
	let i = 0;
	while (i < src.length) {
		const at = src.indexOf("&", i);
		if (at < 0) {
			out += src.slice(i);
			break;
		}
		out += src.slice(i, at);
		let j = at + 1;
		while (j < src.length && isEntityChar(src[j])) j++;
		if (j > at + 1 && src[j] === ";") {
			const token = src.slice(at, j + 1);
			const value = ENTITIES[token.toLowerCase()];
			out += value !== undefined ? value : token;
			i = j + 1;
		} else {
			out += "&";
			i = at + 1;
		}
	}
	return out;
}

/** Collapse every whitespace run to one space (JavaScript's `\s`, not ASCII). */
function collapseSpace(s) {
	let out = "";
	let space = false;
	for (const c of String(s ?? "")) {
		if (isWs(c)) {
			space = out.length > 0;
			continue;
		}
		if (space) out += " ";
		space = false;
		out += c;
	}
	return out;
}

/** `|` would end a markdown cell, so it is escaped before the row is built. */
function escapePipes(s) {
	let out = "";
	for (const c of s) out += c === "|" ? "\\|" : c;
	return out;
}

/**
 * Replace `<name ...>body</name>` with `fn(body)`, lazily and case-insensitively.
 *
 * The open tag is `<` + `name` + anything up to the first `>`, which means a
 * longer tag sharing the prefix also opens the match: `<table-row>` is read as a
 * `<table>` opener. That is the shape the payload path was hashed on, so it is
 * reproduced rather than corrected.
 */
function replaceElement(s, name, fn) {
	const open = "<" + name;
	const close = "</" + name + ">";
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = findIgnoreCase(s, open, i);
		if (at < 0) return out + s.slice(i);
		const gt = s.indexOf(">", at + open.length);
		if (gt < 0) return out + s.slice(i);
		const end = findIgnoreCase(s, close, gt + 1);
		if (end < 0) {
			// No closing tag: this opener is not an element. Step past its `<`
			// and keep scanning, which is what the pattern engine would do.
			out += s.slice(i, at + 1);
			i = at + 1;
			continue;
		}
		out += s.slice(i, at) + fn(s.slice(gt + 1, end));
		i = end + close.length;
	}
	return out;
}

/** Bodies of every `<name ...>body</name>` in order. */
function collectElements(s, name) {
	const out = [];
	replaceElement(s, name, (body) => {
		out.push(body);
		return "";
	});
	return out;
}

/**
 * `<name attrs/>` or `<name attrs>` plus an optional `</name>`. The attribute
 * run is greedy and already swallows the slash, so only the `>` matters.
 */
function replaceVoidElement(s, name, value) {
	const open = "<" + name;
	const close = "</" + name + ">";
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = findIgnoreCase(s, open, i);
		if (at < 0) return out + s.slice(i);
		const gt = s.indexOf(">", at + open.length);
		if (gt < 0) return out + s.slice(i);
		out += s.slice(i, at) + value;
		i = gt + 1;
		if (findIgnoreCase(s, close, i) === i) i += close.length;
	}
	return out;
}

function dslTable(body) {
	const rows = [];
	for (const row of collectElements(body, "table-row")) {
		const cells = collectElements(row, "table-cell").map((cell) =>
			escapePipes(collapseSpace(cell).trim()),
		);
		if (cells.length) rows.push(cells);
	}
	if (!rows.length) return "";
	const head = rows[0];
	return (
		"| " +
		head.join(" | ") +
		" |\n| " +
		head.map(() => "---").join(" | ") +
		" |" +
		(rows.length > 1
			? "\n" +
				rows
					.slice(1)
					.map((r) => "| " + r.join(" | ") + " |")
					.join("\n")
			: "")
	);
}

/** Layout tags whose whole element is chrome: drop the tag, keep the text. */
const DROP_TAGS = [
	"box",
	"row",
	"grid",
	"grid-item",
	"flow",
	"card",
	"text",
	"label",
	"list",
	"table-row",
	"table-cell",
	"pressable",
	"segmented-control",
	"radio-group",
	"select",
	"link",
	"svg",
	"path",
	"circle",
	"rect",
	"text",
	"use",
	"g",
	"span",
	"div",
	"p",
	"br",
	"strong",
	"em",
	"code",
	"pre",
];

const isWordChar = (c) => isAlnum(c) || c === "_";

/**
 * Does a tag name hit one of `DROP_TAGS` at a word boundary? The boundary is
 * what keeps `<boxx>` and `<p1>` out; `-`, `:` and `.` are name characters but
 * not word characters, so `<grid-item>` still matches `grid`.
 */
function matchesDroppable(name) {
	const n = lower(name);
	for (const tag of DROP_TAGS) {
		if (n.length < tag.length || n.slice(0, tag.length) !== tag) continue;
		if (n.length === tag.length) return true;
		if (!isWordChar(n[tag.length])) return true;
	}
	return false;
}

function dropKnownTags(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf("<", i);
		if (at < 0) return out + s.slice(i);
		let j = at + 1;
		if (s[j] === "/") j++;
		const from = j;
		while (j < s.length && isNameChar(s[j])) j++;
		const name = s.slice(from, j);
		if (name && matchesDroppable(name)) {
			const gt = s.indexOf(">", j);
			if (gt >= 0) {
				out += s.slice(i, at) + "\n";
				i = gt + 1;
				continue;
			}
		}
		out += s.slice(i, at + 1);
		i = at + 1;
	}
	return out;
}

/** `{#anchor}` on a heading: the anchor is Pandoc plumbing, not text. */
function stripHeadingAnchors(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf("{#", i);
		if (at < 0) {
			out += s.slice(i);
			break;
		}
		const end = s.indexOf("}", at + 2);
		if (end < 0) {
			out += s.slice(i);
			break;
		}
		out += s.slice(i, at);
		i = end + 1;
	}
	return out;
}

/** Drop spaces and tabs that sit immediately before a newline (never at EOF). */
function stripSpaceBeforeNewline(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const nl = s.indexOf("\n", i);
		if (nl < 0) {
			out += s.slice(i);
			break;
		}
		let end = nl;
		while (end > i && (s[end - 1] === " " || s[end - 1] === "\t")) end--;
		out += s.slice(i, end) + "\n";
		i = nl + 1;
	}
	return out;
}

/** Collapse runs of more than `max` newlines down to `max`. */
function collapseNewlineRuns(s, max) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf("\n", i);
		if (at < 0) {
			out += s.slice(i);
			break;
		}
		out += s.slice(i, at);
		let j = at;
		while (s[j] === "\n") j++;
		out += j - at > max ? "\n".repeat(max) : s.slice(at, j);
		i = j;
	}
	return out;
}

/** End index of the code span opening at `i`, or -1. */
function codeSpanEnd(s, i) {
	const c = s[i];
	if (c === "`" && s.startsWith("```", i)) {
		const close = s.indexOf("```", i + 3);
		return close < 0 ? -1 : close + 3;
	}
	if (c === "~" && s.startsWith("~~~", i)) {
		const close = s.indexOf("~~~", i + 3);
		return close < 0 ? -1 : close + 3;
	}
	if (c === "`") {
		// An inline span never crosses a newline: `[^`\n]*`.
		let j = i + 1;
		while (j < s.length && s[j] !== "`" && s[j] !== "\n") j++;
		if (s[j] === "`") return j + 1;
	}
	return -1;
}

/**
 * Split into prose and code, alternating and starting with prose.
 *
 * The three shapes are ``` fenced, ~~~ fenced and `inline`, tried in that order
 * at every position. A four-backtick fence is therefore read as a three-backtick
 * fence with a stray backtick left over - the split the archive was hashed on.
 */
function splitCodeAndProse(s) {
	const parts = [];
	let last = 0;
	let i = 0;
	while (i < s.length) {
		const end = codeSpanEnd(s, i);
		if (end > i) {
			parts.push(s.slice(last, i), s.slice(i, end));
			last = end;
			i = end;
			continue;
		}
		i++;
	}
	parts.push(s.slice(last));
	return parts;
}

// ---- component DSL: `{#each}` blocks ----
//
// A widget in a payload is a component tree with literal data: an `{#each}` over
// an array of objects, and a body that reads `{t.field}`. Dropped as tags it
// reads as glued text and stray braces, so the array is folded here and the body
// rendered once per item. This is a scan, not a template engine: anything it
// cannot read is left exactly as it came.

function skipString(s, i) {
	const q = s[i];
	if (q !== '"' && q !== "'") return -1;
	let j = i + 1;
	while (j < s.length) {
		if (s[j] === "\\") {
			j += 2;
			continue;
		}
		if (s[j] === q) return j + 1;
		j++;
	}
	return -1;
}

/** Index of the `close` matching the `open` at `openAt`, string-aware. */
function matchBracket(s, openAt, open, close) {
	let depth = 0;
	for (let i = openAt; i < s.length;) {
		const sk = skipString(s, i);
		if (sk > i) {
			i = sk;
			continue;
		}
		if (s[i] === open) depth++;
		else if (s[i] === close) {
			depth--;
			if (!depth) return i;
		}
		i++;
	}
	return -1;
}

/** Split on `sep` at depth 0, outside strings. */
function splitTop(s, sep) {
	const out = [];
	let depth = 0;
	let from = 0;
	for (let i = 0; i < s.length;) {
		const sk = skipString(s, i);
		if (sk > i) {
			i = sk;
			continue;
		}
		const c = s[i];
		if (c === "{" || c === "[" || c === "(") depth++;
		else if (c === "}" || c === "]" || c === ")") depth--;
		else if (c === sep && depth === 0) {
			out.push(s.slice(from, i));
			from = i + 1;
		}
		i++;
	}
	out.push(s.slice(from));
	return out;
}

/** `"a\"b"` -> `a"b`; anything else is returned trimmed. */
function unquote(v) {
	const s = v.trim();
	if (s.length < 2) return s;
	const q = s[0];
	if ((q !== '"' && q !== "'") || s[s.length - 1] !== q) return s;
	let out = "";
	for (let i = 1; i < s.length - 1; i++) {
		if (s[i] === "\\" && i + 1 < s.length - 1) {
			out += s[++i];
			continue;
		}
		out += s[i];
	}
	return out;
}

/** `{k:"v",n:2}` -> `{k:"v",n:"2"}`. */
function parseObjectLiteral(src) {
	const out = {};
	const open = src.indexOf("{");
	const close = src.lastIndexOf("}");
	if (open < 0 || close <= open) return out;
	for (const part of splitTop(src.slice(open + 1, close), ",")) {
		const c = part.indexOf(":");
		if (c < 0) continue;
		const k = part.slice(0, c).trim();
		if (!k) continue;
		out[k] = unquote(part.slice(c + 1));
	}
	return out;
}

/** Replace `{alias.field}` with the item's value, leaving unknown fields alone. */
function fillTemplate(tpl, alias, item) {
	let out = "";
	let i = 0;
	const open = "{" + alias + ".";
	while (i < tpl.length) {
		const at = tpl.indexOf(open, i);
		if (at < 0) {
			out += tpl.slice(i);
			break;
		}
		const end = tpl.indexOf("}", at);
		if (end < 0) {
			out += tpl.slice(i);
			break;
		}
		const key = tpl.slice(at + open.length, end).trim();
		out +=
			tpl.slice(i, at) +
			(item[key] !== undefined ? item[key] : tpl.slice(at, end + 1));
		i = end + 1;
	}
	return out;
}

/** Fold one `{#each [..] as x}body{/each}` block, or null when unreadable. */
function expandEachOnce(s) {
	const at = s.indexOf("{#each");
	if (at < 0) return null;
	const arrAt = s.indexOf("[", at);
	if (arrAt < 0) return null;
	const arrEnd = matchBracket(s, arrAt, "[", "]");
	if (arrEnd < 0) return null;
	const asAt = s.indexOf(" as ", arrEnd);
	if (asAt < 0) return null;
	let aliasEnd = asAt + 4;
	while (aliasEnd < s.length && (isAlnum(s[aliasEnd]) || s[aliasEnd] === "_"))
		aliasEnd++;
	const alias = s.slice(asAt + 4, aliasEnd);
	if (!alias) return null;
	const openEnd = s.indexOf("}", aliasEnd);
	if (openEnd < 0) return null;
	const closeAt = s.indexOf("{/each}", openEnd);
	if (closeAt < 0) return null;
	const tpl = s.slice(openEnd + 1, closeAt);
	const items = splitTop(s.slice(arrAt + 1, arrEnd), ",")
		.filter((x) => x.trim().startsWith("{"))
		.map(parseObjectLiteral);
	const text = items.map((it) => fillTemplate(tpl, alias, it)).join("\n");
	return { start: at, end: closeAt + 7, text };
}

/** Fold every readable `{#each}` block; unreadable ones are left as they came. */
function expandEach(s) {
	let out = s;
	for (let i = 0; i < 200; i++) {
		const hit = expandEachOnce(out);
		if (!hit) break;
		out = out.slice(0, hit.start) + hit.text + out.slice(hit.end);
	}
	return out;
}

/** Normalise one prose segment (never called on code). */
function cleanProse(text) {
	let s = String(text || "");
	if (!s.trim()) return s;

	s = expandEach(s);
	s = stripHeadingAnchors(s);
	s = replaceElement(s, "table", (body) => "\n\n" + dslTable(body) + "\n\n");
	s = replaceElement(s, "title", (x) => "\n\n### " + x.trim() + "\n\n");
	s = replaceElement(s, "caption", (x) => "\n\n*" + x.trim() + "*\n\n");
	s = replaceElement(s, "list-item", (x) => "\n- " + x.trim());
	s = replaceElement(s, "badge", (x) => "`" + x.trim() + "`");
	s = replaceVoidElement(s, "divider", "\n\n---\n\n");
	s = replaceVoidElement(s, "icon", "");
	s = replaceVoidElement(s, "spacer", "");
	s = dropKnownTags(s);
	s = decodeEntities(s);
	s = stripSpaceBeforeNewline(s);
	s = collapseNewlineRuns(s, 2);
	return s.trim();
}

/**
 * Normalise payload text into readable markdown, leaving code untouched.
 * A fenced block or inline span can contain Svelte/JSX/HTML that looks exactly
 * like the DSL - stripping it there destroys the code (it turned a <card><svg>
 * example into `{#each ...} {a.n} {a.s}` fragments). Prose is cleaned; code is
 * passed through byte for byte.
 */
export function cleanPayload(text) {
	const s = String(text || "");
	if (!s.trim()) return s;
	const parts = splitCodeAndProse(s);
	return parts.map((p, i) => (i % 2 === 1 ? p : cleanProse(p))).join("");
}
