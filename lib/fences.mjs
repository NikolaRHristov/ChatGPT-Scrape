// Text shaping for the archive.
//
// Two problems, both about markdown swallowing content:
//
// 1. Component DSL (`<box ...>`, `{#each}`, `{/if}`, `{@body ...}`, `<Cite refs={...}/>`)
//    appears inside model answers. Unfenced, markdown reads it as broken HTML.
// 2. Rendered widgets (sliders, gauges, dashboards) arrive as flattened chrome:
//    headings around single glyphs, bold split mid-value, tick labels glued on.
//
// Nothing here matches a pattern. The line-shape predicates, the tag scan and
// the heading rewrites are character walks, because a pattern is a second
// grammar that has to agree with the writer, and the places where the two
// disagreed were the bugs.

import {
	isAlnum,
	isAlpha,
	isDigit,
	isNameChar,
	lower,
	scanTagEnd,
	splitLines,
} from "./scan.mjs";

/**
 * JavaScript's `\s`: the scanner primitives only know ASCII space, but rendered
 * text carries no-break spaces from the page. A `\s` class that quietly differs
 * from this set is how a value keeps a trailing space.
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
const isWordChar = (c) => isAlnum(c) || c === "_";
const isCurrency = (c) =>
	c === "$" || c === "\u20ac" || c === "\u00a3" || c === "\u00a5";
const isMinus = (c) => c === "-" || c === "\u2212" || c === "\u2013";
const isUnit = (c) =>
	c === "k" ||
	c === "K" ||
	c === "m" ||
	c === "M" ||
	c === "b" ||
	c === "B" ||
	c === "%";
const isArrow = (c) => c === "\u25bc" || c === "\u25b2";

function skipWs(s, i) {
	while (i < s.length && isWs(s[i])) i++;
	return i;
}

// --- line shape --------------------------------------------------------------

const JS_KEYWORDS = [
	"const",
	"let",
	"var",
	"function",
	"export",
	"import",
	"return",
	"if",
	"for",
	"while",
];

const BLOCK_KEYWORDS = [
	"each",
	"if",
	"else",
	"await",
	"key",
	"snippet",
	"body",
	"const",
	"html",
	"debug",
	"render",
];

const ATTR_NEEDLES = [
	"={",
	"/>",
	"</",
	"className=",
	"fillOpacity=",
	"strokeOpacity=",
	"viewBox=",
];

/** `^\s*<` followed by a name, `</` or `<!`. */
function startsWithMarkup(line) {
	let i = skipWs(line, 0);
	if (line[i] !== "<") return false;
	i++;
	if (line[i] === "!") return true;
	if (line[i] === "/") return isAlpha(line[i + 1] || "");
	return isAlpha(line[i] || "");
}

/** `^\s*\{\s*[#:/]` */
function startsWithSvelteTag(line) {
	let i = skipWs(line, 0);
	if (line[i] !== "{") return false;
	i = skipWs(line, i + 1);
	const c = line[i];
	return c === "#" || c === ":" || c === "/";
}

/** `^\s*\{@\s*[A-Za-z]` */
function startsWithAtTag(line) {
	let i = skipWs(line, 0);
	if (line[i] !== "{") return false;
	if (line[i + 1] !== "@") return false;
	i = skipWs(line, i + 2);
	return isAlpha(line[i] || "");
}

/** `^\s*\{[A-Za-z_$][\w$.[\]]*\}\s*[,;]?\s*$` */
function isWholeExpression(line) {
	let i = skipWs(line, 0);
	if (line[i] !== "{") return false;
	const c = line[i + 1];
	if (!isAlpha(c || "") && c !== "_" && c !== "$") return false;
	let j = i + 2;
	while (j < line.length) {
		const d = line[j];
		if (
			!isAlnum(d) &&
			d !== "_" &&
			d !== "$" &&
			d !== "." &&
			d !== "[" &&
			d !== "]"
		)
			break;
		j++;
	}
	if (line[j] !== "}") return false;
	j = skipWs(line, j + 1);
	if (line[j] === "," || line[j] === ";") j++;
	j = skipWs(line, j);
	return j === line.length;
}

/** `^\s*(const|let|...)\b` */
function startsWithJsKeyword(line) {
	const i = skipWs(line, 0);
	for (const kw of JS_KEYWORDS) {
		if (!line.startsWith(kw, i)) continue;
		if (!isWordChar(line[i + kw.length])) return true;
	}
	return false;
}

/** `[;{]\s*$` */
function endsWithStatement(line) {
	let e = line.length;
	while (e > 0 && isWs(line[e - 1])) e--;
	return line[e - 1] === ";" || line[e - 1] === "{";
}

/** `\{\s*[#:/@]\s*(each|if|...)\b` anywhere on the line. */
function hasBlockKeyword(line) {
	let i = 0;
	while (i < line.length) {
		const at = line.indexOf("{", i);
		if (at < 0) return false;
		let j = skipWs(line, at + 1);
		const c = line[j];
		if (c === "#" || c === ":" || c === "/" || c === "@") {
			j = skipWs(line, j + 1);
			for (const kw of BLOCK_KEYWORDS) {
				if (!line.startsWith(kw, j)) continue;
				if (!isWordChar(line[j + kw.length])) return true;
			}
		}
		i = at + 1;
	}
	return false;
}

/** `\{[A-Za-z_$][\w$]*\s*:` and a `}` somewhere. */
function hasKeyValuePair(line) {
	if (line.indexOf("}") < 0) return false;
	let i = 0;
	while (i < line.length) {
		const at = line.indexOf("{", i);
		if (at < 0) return false;
		const c = line[at + 1];
		if (isAlpha(c || "") || c === "_" || c === "$") {
			let j = at + 2;
			while (
				j < line.length &&
				(isAlnum(line[j]) || line[j] === "_" || line[j] === "$")
			)
				j++;
			j = skipWs(line, j);
			if (line[j] === ":") return true;
		}
		i = at + 1;
	}
	return false;
}

/** True when a single line reads as code rather than prose. */
export function looksLikeCode(line) {
	if (!line.trim()) return false;
	if (startsWithMarkup(line)) return true;
	if (startsWithSvelteTag(line)) return true;
	if (startsWithAtTag(line)) return true;
	if (isWholeExpression(line)) return true;
	if (startsWithJsKeyword(line) && endsWithStatement(line)) return true;
	if (hasBlockKeyword(line)) return true;
	if (hasKeyValuePair(line)) return true;
	let attrs = false;
	for (const n of ATTR_NEEDLES) if (line.indexOf(n) >= 0) attrs = true;
	return attrs && line.trim().length > 12;
}

// --- tag and block scan ------------------------------------------------------

/** Names of every `</name ...>` on the line. */
function closeTagNames(line) {
	const out = [];
	let i = 0;
	while (i < line.length) {
		const at = line.indexOf("</", i);
		if (at < 0) break;
		let j = at + 2;
		if (!isAlpha(line[j] || "")) {
			i = at + 2;
			continue;
		}
		const from = j;
		while (j < line.length && isNameChar(line[j])) j++;
		const k = skipWs(line, j);
		if (line[k] === ">") {
			out.push(line.slice(from, j));
			i = k + 1;
			continue;
		}
		i = at + 2;
	}
	return out;
}

/** Names of every `<name ...>` on the line. Quoted `>` does not end the tag. */
function openTagNames(line) {
	const out = [];
	let i = 0;
	while (i < line.length) {
		const at = line.indexOf("<", i);
		if (at < 0) break;
		if (line[at + 1] === "/" || !isAlpha(line[at + 1] || "")) {
			i = at + 1;
			continue;
		}
		const end = scanTagEnd(line, at);
		if (end < 0) break; // no `>` anywhere after: no tag can close
		let j = at + 1;
		const from = j;
		while (j < end - 1 && isNameChar(line[j])) j++;
		out.push(line.slice(from, j));
		i = end;
	}
	return out;
}

/**
 * Does the line close `name`?
 *
 * The filter is built by string concatenation (`"</" + name + "\s*>"`), so a
 * dot in a tag name is a wildcard there, not a literal: `<a.b>` counts as
 * closed when `</aXb>` appears. That is a quirk of the original filter and it
 * decides which openers reach the nesting stack, so it is kept.
 */
function hasClosingTag(line, name) {
	let i = 0;
	while (i < line.length) {
		const at = line.indexOf("</", i);
		if (at < 0) return false;
		let j = at + 2;
		let k = 0;
		while (k < name.length && line[j] !== undefined) {
			const want = name[k];
			if (want !== "." && line[j] !== want) break;
			j++;
			k++;
		}
		if (k === name.length) {
			j = skipWs(line, j);
			if (line[j] === ">") return true;
		}
		i = at + 2;
	}
	return false;
}

/** Names opened by `{#name` or `{:name`. */
function blockOpenNames(line) {
	const out = [];
	let i = 0;
	while (i < line.length) {
		const at = line.indexOf("{", i);
		if (at < 0) break;
		let j = skipWs(line, at + 1);
		if (line[j] === "#" || line[j] === ":") {
			j = skipWs(line, j + 1);
			const from = j;
			while (j < line.length && isAlpha(line[j])) j++;
			if (j > from) {
				out.push(line.slice(from, j));
				i = j;
				continue;
			}
		}
		i = at + 1;
	}
	return out;
}

/** Names closed by `{/name}`. */
function blockCloseNames(line) {
	const out = [];
	let i = 0;
	while (i < line.length) {
		const at = line.indexOf("{", i);
		if (at < 0) break;
		let j = skipWs(line, at + 1);
		if (line[j] === "/") {
			j = skipWs(line, j + 1);
			const from = j;
			while (j < line.length && isAlpha(line[j])) j++;
			if (j > from) {
				const k = skipWs(line, j);
				if (line[k] === "}") {
					out.push(line.slice(from, j));
					i = k + 1;
					continue;
				}
			}
		}
		i = at + 1;
	}
	return out;
}

/** `^\s*``` */
function isFenceLine(line) {
	const i = skipWs(line, 0);
	return line.startsWith("```", i);
}

/**
 * Wrap DSL and code runs in fences, tracking nesting so a block stays whole.
 * A blank line ends the fence only when prose follows it.
 */
export function fenceCodeBlocks(text, lang = "svelte") {
	const src = String(text || "");
	if (!src) return src;

	const lines = splitLines(src);
	const out = [];
	const stack = [];
	let inFence = false;
	let inBlock = false;

	const open = () => {
		out.push("```" + lang);
		inBlock = true;
	};
	const close = () => {
		while (out.length && inBlock && out[out.length - 1].trim() === "")
			out.pop();
		out.push("```");
		inBlock = false;
	};
	const nextNonBlank = (from) => {
		for (let k = from; k < lines.length; k++)
			if (lines[k].trim()) return lines[k];
		return "";
	};

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];

		if (isFenceLine(line)) {
			if (inBlock) close();
			inFence = !inFence;
			stack.length = 0;
			out.push(line);
			continue;
		}
		if (inFence) {
			out.push(line);
			continue;
		}

		const closers = closeTagNames(line);
		const openers = openTagNames(line).filter(
			(n) => !hasClosingTag(line, n),
		);
		const blockOpens = blockOpenNames(line);
		const blockCloses = blockCloseNames(line);
		const selfClosing = line.indexOf("/>") >= 0;

		for (const c of [...closers, ...blockCloses]) {
			const at = stack.lastIndexOf(c);
			if (at >= 0) stack.splice(at, 1);
		}
		if (!selfClosing) for (const o of openers) stack.push(o);
		for (const o of blockOpens) stack.push(o);

		const structural =
			openers.length > 0 ||
			closers.length > 0 ||
			blockOpens.length > 0 ||
			blockCloses.length > 0;
		const code = structural || looksLikeCode(line) || stack.length > 0;

		if (code) {
			if (!inBlock) open();
			out.push(line);
			continue;
		}

		if (inBlock) {
			const next = nextNonBlank(i + 1);
			if (
				line.trim() === "" &&
				(looksLikeCode(next) || startsWithLt(next))
			) {
				out.push(line);
				continue;
			}
			close();
		}
		out.push(line);
	}

	if (inBlock) close();
	return out.join("\n");
}

// --- rendered widget output ---------------------------------------------------

/** `^\s*<` */
function startsWithLt(line) {
	const i = skipWs(line, 0);
	return line[i] === "<";
}

/** `^\s*([$\u20ac\u00a3\u00a5]|[--\u2212\u2013]?[\d\u25bc\u25b2])` */
function startsWithStat(line) {
	const i = skipWs(line, 0);
	const c = line[i];
	if (c === undefined) return false;
	if (isCurrency(c)) return true;
	if (isMinus(c)) return isDigit(line[i + 1] || "") || isArrow(line[i + 1]);
	return isDigit(c) || isArrow(c);
}

/**
 * `^\s*($?\d+[kKmM]?){2,}\s*$` - two or more tick groups.
 *
 * `\d+` can give digits back, so `100200` splits into `10020` + `0` and is a
 * tick run; the check is therefore a reachability walk over the digits, not a
 * greedy read of one group.
 */
function isTickRun(s) {
	let i = skipWs(s, 0);
	let end = s.length;
	while (end > i && isWs(s[end - 1])) end--;
	const n = end - i;
	if (n <= 0) return false;

	const endsOfGroup = (k) => {
		let p = i + k;
		if (s[p] === "$") p++;
		if (p >= end || !isDigit(s[p])) return [];
		const ends = [];
		while (p < end && isDigit(s[p])) {
			p++;
			ends.push(p);
			if (
				p < end &&
				(s[p] === "k" || s[p] === "K" || s[p] === "m" || s[p] === "M")
			)
				ends.push(p + 1);
		}
		return ends;
	};

	const many = new Array(n + 1).fill(false);
	let frontier = [0];
	let first = true;
	while (frontier.length) {
		const next = [];
		for (const k of frontier) {
			for (const j of endsOfGroup(k)) {
				if (first) {
					next.push(j);
					continue;
				}
				if (!many[j]) {
					many[j] = true;
					next.push(j);
				}
			}
		}
		first = false;
		frontier = next;
	}
	return many[n];
}

/** `^\s*_[^_\n]{3,}_\s*$` */
function isSingleItalicLine(line) {
	const i = skipWs(line, 0);
	if (line[i] !== "_") return false;
	let j = i + 1;
	const from = j;
	while (j < line.length && line[j] !== "_" && line[j] !== "\n") j++;
	if (j - from < 3 || line[j] !== "_") return false;
	return skipWs(line, j + 1) === line.length;
}

/** `^\s*\*[^*]+\*\s*$` */
function isBoldLabelLine(line) {
	const i = skipWs(line, 0);
	if (line[i] !== "*") return false;
	let j = i + 1;
	while (j < line.length && line[j] !== "*") j++;
	if (j === i + 1 || line[j] !== "*") return false;
	return skipWs(line, j + 1) === line.length;
}

/** `^[A-Z][^.!?]{2,60}$` on the trimmed line (a trailing dot is already excluded). */
function isTitleCaseLine(t) {
	if (t.length < 3 || t.length > 61) return false;
	if (!(t[0] >= "A" && t[0] <= "Z")) return false;
	for (let i = 1; i < t.length; i++) {
		const c = t[i];
		if (c === "." || c === "!" || c === "?") return false;
	}
	return true;
}

/** `\*[^*]{3,}\*` or `_[^_\n]{3,}_` */
function hasItalicSpan(s) {
	for (let i = 0; i < s.length; i++) {
		if (s[i] !== "*") continue;
		let j = i + 1;
		while (j < s.length && s[j] !== "*") j++;
		// the run needs a closing `*`, not just three characters after one
		if (j < s.length && j - (i + 1) >= 3) return true;
		i = j - 1;
	}
	for (let i = 0; i < s.length; i++) {
		if (s[i] !== "_") continue;
		let j = i + 1;
		while (j < s.length && s[j] !== "_" && s[j] !== "\n") j++;
		if (j - (i + 1) >= 3 && s[j] === "_") return true;
		i = j - 1;
	}
	return false;
}

/** Index of a lower-case `needle` inside `[from, limit)`, or -1. */
function findIn(t, needle, from, limit) {
	for (let i = from; i + needle.length <= limit; i++) {
		let k = 0;
		while (k < needle.length && t[i + k] === needle[k]) k++;
		if (k === needle.length) return i;
	}
	return -1;
}

const WIDGET_WORDS = [
	"reset simulation",
	"update dynamically",
	"assumed",
	"estimated",
	"modelled",
	"slider",
	"collateral",
	"loan-to-value",
];

/** `Reset simulation|Adjust .* to see|update dynamically|...`, case-insensitive. */
function hasWidgetWords(s) {
	const t = lower(s);
	for (const w of WIDGET_WORDS) if (t.indexOf(w) >= 0) return true;
	// `Adjust .* to see`: the gap may not cross a newline, so the tail has to be
	// found on the same line as the head.
	let i = t.indexOf("adjust ");
	while (i >= 0) {
		const nl = t.indexOf("\n", i);
		const stop = nl < 0 ? t.length : nl;
		if (findIn(t, " to see", i + 7, stop) >= 0) return true;
		i = t.indexOf("adjust ", i + 1);
	}
	return false;
}

/** `!\[[^\]]*\]\([^)]*\)` */
function hasImage(line) {
	let i = 0;
	while (i < line.length) {
		const at = line.indexOf("![", i);
		if (at < 0) return false;
		let j = at + 2;
		while (j < line.length && line[j] !== "]") j++;
		if (line[j] === "]") {
			const k = j + 1;
			if (line[k] === "(") {
				let m = k + 1;
				while (m < line.length && line[m] !== ")") m++;
				if (line[m] === ")") return true;
			}
		}
		i = at + 2;
	}
	return false;
}

/** `\s+$` */
function stripTrailingWs(line) {
	let end = line.length;
	while (end > 0 && isWs(line[end - 1])) end--;
	return line.slice(0, end);
}

/** Split on runs of two or more newlines (the separator is dropped). */
function splitParagraphs(s) {
	const parts = [];
	let i = 0;
	let from = 0;
	while (i < s.length) {
		if (s[i] !== "\n") {
			i++;
			continue;
		}
		let j = i;
		while (s[j] === "\n") j++;
		if (j - i >= 2) {
			parts.push(s.slice(from, i));
			from = j;
		}
		i = j;
	}
	parts.push(s.slice(from));
	return parts;
}

// --- heading rewrites --------------------------------------------------------

/** `#{1,6}` at a line start, then the whitespace run that follows it. */
function headingPrefix(s, i, inline) {
	let j = i;
	while (s[j] === "#") j++;
	const hashes = j - i;
	if (hashes < 1 || hashes > 6) return null;
	let k = j;
	if (inline) {
		while (k < s.length && (s[k] === " " || s[k] === "\t")) k++;
	} else {
		// `\s+` may cross a newline: `#` alone on a line still heads the value
		// on the next one.
		while (k < s.length && isWs(s[k])) k++;
	}
	if (k === j) return null;
	return { start: k, wsFrom: j };
}

/**
 * The tail `\*\*\s*$`. `$` matches before a newline, so the greedy `\s*` gives
 * back to the last newline it swallowed instead of eating it.
 */
function boldTail(s, e) {
	if (s[e] !== "*" || s[e + 1] !== "*") return -1;
	const from = e + 2;
	const wsEnd = skipWs(s, from);
	if (wsEnd === s.length) return wsEnd;
	let k = wsEnd;
	while (k > from && s[k] !== "\n") k--;
	return s[k] === "\n" ? k : -1;
}

/** `\s*$` after a value. */
function valueTail(s, e) {
	const wsEnd = skipWs(s, e);
	if (wsEnd === s.length) return wsEnd;
	let k = wsEnd;
	while (k > e && s[k] !== "\n") k--;
	return s[k] === "\n" ? k : -1;
}

/**
 * Group 1 of `([$...][^*\n]*?\d[^*\n]*|[-...]?\d[\d,.\s]*[kKmMbB%]?\+?)`.
 * Returns the index of the closing `**`, or -1.
 */
function boldValueEnd(s, p) {
	if (isCurrency(s[p])) {
		// lazy up to the first digit, then greedy up to the next `*`
		let q = p + 1;
		while (q < s.length && s[q] !== "*" && s[q] !== "\n") {
			if (isDigit(s[q])) {
				let r = q + 1;
				while (r < s.length && s[r] !== "*" && s[r] !== "\n") r++;
				if (s[r] === "*" && s[r + 1] === "*") return r;
			}
			q++;
		}
	}
	let q = p;
	if (isMinus(s[q])) q++;
	if (!isDigit(s[q] || "")) return -1;
	q++;
	while (
		q < s.length &&
		(isDigit(s[q]) || s[q] === "," || s[q] === "." || isWs(s[q]))
	)
		q++;
	if (isUnit(s[q])) q++;
	if (s[q] === "+") q++;
	return s[q] === "*" && s[q + 1] === "*" ? q : -1;
}

/** `^#{1,6}\s+\*\*(VALUE)\*\*\s*$` */
function matchBoldHeading(s, i) {
	const pre = headingPrefix(s, i, false);
	if (!pre) return null;
	for (let p = pre.start; p > pre.wsFrom; p--) {
		if (s[p] !== "*" || s[p + 1] !== "*") continue;
		const g = boldValueEnd(s, p + 2);
		if (g < 0) continue;
		const end = boldTail(s, g);
		if (end < 0) continue;
		return { end, value: s.slice(p + 2, g) };
	}
	return null;
}

/**
 * `^#{1,6}\s+(\$?\d[\d,.]*\s*[kKmMbB%]?)\s*$`.
 *
 * The group's `\s*` is greedy and may swallow newlines, and the outer `\s*`
 * gives back to the last newline it swallowed. When the greedy group leaves no
 * newline for `$` to land on, the group has to hand one back - so the value can
 * end in whitespace (`# 42\r\n` keeps the `\r`).
 */
function matchPlainHeading(s, i) {
	const pre = headingPrefix(s, i, false);
	if (!pre) return null;
	let q = pre.start;
	if (s[q] === "$") q++;
	if (!isDigit(s[q] || "")) return null;
	q++;
	while (q < s.length && (isDigit(s[q]) || s[q] === "," || s[q] === ".")) q++;
	let g = q;
	while (g < s.length && isWs(s[g])) g++;
	for (let e = g; e >= q; e--) {
		const valueEnd = isUnit(s[e]) ? e + 1 : e;
		const end = valueTail(s, valueEnd);
		if (end >= 0) return { end, value: s.slice(pre.start, valueEnd) };
	}
	return null;
}

/**
 * `^#{1,6}[ \t]+($?[-]?\d[\d,.]*[ \t]*[kKmMbB%]?\+?|\u25bc|\u25b2)[ \t]*$`.
 * `[ \t]` never crosses a newline, so a CRLF line does not match.
 */
function matchValueHeading(s, i) {
	const pre = headingPrefix(s, i, true);
	if (!pre) return null;
	const p = pre.start;
	if (isArrow(s[p])) {
		const k = skipWsInline(s, p + 1);
		if (k !== s.length && s[k] !== "\n") return null;
		return { end: k, value: s[p] };
	}
	let q = p;
	if (isCurrency(s[q])) q++;
	if (isMinus(s[q])) q++;
	if (!isDigit(s[q] || "")) return null;
	q++;
	while (q < s.length && (isDigit(s[q]) || s[q] === "," || s[q] === ".")) q++;
	let e = q;
	while (e < s.length && (s[e] === " " || s[e] === "\t")) e++;
	if (isUnit(s[e])) e++;
	if (s[e] === "+") e++;
	const k = skipWsInline(s, e);
	if (k !== s.length && s[k] !== "\n") return null;
	return { end: k, value: s.slice(p, e) };
}

function skipWsInline(s, i) {
	while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
	return i;
}

/** Apply `matcher` at every line start, replacing a match with its value. */
function rewriteHeadingLines(s, matcher) {
	let out = "";
	let from = 0;
	let i = 0;
	while (i < s.length) {
		if (i === 0 || s[i - 1] === "\n") {
			const m = matcher(s, i);
			if (m) {
				out += s.slice(from, i) + m.value;
				from = m.end;
				i = m.end;
				continue;
			}
		}
		i++;
	}
	return out + s.slice(from);
}

/** `****` -> nothing, then `***` -> `**`: a run of n stars keeps `n % 4`. */
function collapseStarRuns(s) {
	let out = "";
	let i = 0;
	while (i < s.length) {
		if (s[i] !== "*") {
			out += s[i];
			i++;
			continue;
		}
		let j = i;
		while (s[j] === "*") j++;
		const m = (j - i) % 4;
		out += "**".repeat(Math.floor(m / 3)) + "*".repeat(m % 3);
		i = j;
	}
	return out;
}

export function rejoinSplitValues(text) {
	let s = String(text || "");
	s = collapseStarRuns(s);
	// A heading is chrome only when its whole content is a value; a numbered
	// section title (`## 1. The problem`) is a real heading and keeps its marker.
	// Requiring the end of the line is what separates `# 42%` from
	// `## 1. The existing architectural problem`.
	s = rewriteHeadingLines(s, matchBoldHeading);
	s = rewriteHeadingLines(s, matchPlainHeading);
	s = rewriteHeadingLines(s, matchValueHeading);
	return s;
}

/**
 * Rendered answer text -> readable markdown.
 * Only stat-dense paragraphs are fenced; prose keeps its markdown. Adjacent
 * widget paragraphs merge, and images are lifted out so they still render.
 */
export function tidyRendered(text) {
	const rejoined = rejoinSplitValues(text);
	const blocks = splitParagraphs(rejoined);

	const isWidgetBlock = (b) => {
		if (b.indexOf("$$") >= 0) return false;
		const lines = b.split("\n").filter((l) => l.trim());
		if (!lines.length) return false;
		const stats = lines.filter(
			(l) => startsWithStat(l) || isTickRun(l),
		).length;
		if (isTickRun(b.trim())) return true;
		if (lines.length === 1 && isSingleItalicLine(lines[0])) return true;
		if (stats >= 2 && stats / lines.length >= 0.5) return true;
		if (hasWidgetWords(b) && stats >= 1 && stats / lines.length >= 0.34)
			return true;
		const labelish =
			lines.some((l) => isBoldLabelLine(l)) ||
			lines.some((l) => isTitleCaseLine(l.trim()));
		const hasItalic = hasItalicSpan(b);
		return stats >= 1 && lines.length <= 3 && (labelish || hasItalic);
	};

	const out = [];
	let fence = [];
	const flush = () => {
		if (!fence.length) return;
		const images = [];
		const body = [];
		for (const block of fence) {
			for (const line of block.split("\n")) {
				if (hasImage(line)) {
					images.push(line.trim());
					continue;
				}
				body.push(stripTrailingWs(line));
			}
		}
		const trimmed = collapseNewlines(body.join("\n"), 2).trim();
		if (trimmed) out.push("```text", trimmed, "```");
		if (images.length) out.push("", ...images);
		fence = [];
	};

	for (const block of blocks) {
		if (isWidgetBlock(block)) {
			fence.push(block);
			continue;
		}
		if (block.trim() === "---" && fence.length) {
			fence.push(block);
			continue;
		}
		flush();
		out.push(block);
	}
	flush();
	return out.join("\n\n");
}

/** Collapse runs of more than `max` newlines down to `max`. */
function collapseNewlines(s, max) {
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
