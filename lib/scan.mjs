// Character scanning primitives.
//
// There are no regular expressions in this toolkit. Structure is read by walking
// characters, so a quoting rule, a nesting rule or a fence rule is a small state
// machine that the tokeniser and the writer can share. A pattern is a second
// grammar that has to agree with the first one, and the places where they
// disagreed were the bugs: a heading stripped because it started with a digit, a
// cell emptied because a marker was pushed past it.
//
// Everything here is total: given any index it either returns a value or -1/null,
// never throws.

export const isSpace = (c) =>
	c === " " ||
	c === "\t" ||
	c === "\n" ||
	c === "\r" ||
	c === "\f" ||
	c === "\v";

export const isDigit = (c) => c >= "0" && c <= "9";

export const isAlpha = (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z");

export const isAlnum = (c) => isAlpha(c) || isDigit(c);

/** Characters allowed in a tag name or an attribute name. */
export const isNameChar = (c) =>
	isAlnum(c) || c === "_" || c === "-" || c === ":" || c === ".";

export const isIdentChar = (c) => isAlnum(c) || c === "_" || c === "$";

export const lower = (s) => String(s ?? "").toLowerCase();

export const splitLines = (s) => String(s ?? "").split("\n");

/** Skip spaces and tabs (not newlines). */
export function skipInlineSpace(s, i) {
	while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
	return i;
}

/** Skip every kind of whitespace. */
export function skipSpace(s, i) {
	while (i < s.length && isSpace(s[i])) i++;
	return i;
}

export function countRun(s, i, ch) {
	let n = 0;
	while (s[i + n] === ch) n++;
	return n;
}

/** Leading whitespace width of a line, in characters. */
export function indentOf(line) {
	let i = 0;
	while (i < line.length && (line[i] === " " || line[i] === "\t")) i++;
	return i;
}

/** Collapse every whitespace run to one space. */
export function collapseSpace(s) {
	let out = "";
	let space = false;
	for (const c of String(s ?? "")) {
		if (isSpace(c)) {
			space = out.length > 0;
			continue;
		}
		if (space) out += " ";
		space = false;
		out += c;
	}
	return out;
}

/** Collapse runs of blank lines to `max` newlines, keeping single newlines. */
export function collapseBlankRuns(s, max = 2) {
	const lines = splitLines(s);
	const out = [];
	let blanks = 0;
	for (const line of lines) {
		if (line.trim() === "") {
			blanks++;
			if (blanks <= max) out.push("");
			continue;
		}
		blanks = 0;
		out.push(line);
	}
	return out.join("\n");
}

export function stripLineEnds(s) {
	return splitLines(s)
		.map((line) => {
			let end = line.length;
			while (end > 0 && (line[end - 1] === " " || line[end - 1] === "\t"))
				end--;
			return line.slice(0, end);
		})
		.join("\n");
}

/** Does `s` contain `needle` at or after `from`? */
export const has = (s, needle, from = 0) =>
	String(s ?? "").indexOf(needle, from) >= 0;

/** Is any of `needles` present? */
export function hasAny(s, needles) {
	for (const n of needles) if (has(s, n)) return true;
	return false;
}

/** Read a word: letters, digits, `_`, `-`, `:`. */
export function readWord(s, i) {
	let j = i;
	while (j < s.length && isNameChar(s[j])) j++;
	return { word: s.slice(i, j), end: j };
}

/** Read an identifier: letters, digits, `_`, `$`. */
export function readIdent(s, i) {
	let j = i;
	while (j < s.length && isIdentChar(s[j])) j++;
	return { word: s.slice(i, j), end: j };
}

/** Index of `ch` at or after `from`, or -1. */
export const indexOfChar = (s, ch, from = 0) =>
	String(s ?? "").indexOf(ch, from);

/**
 * End index (exclusive) of the tag that starts at `i`, or -1 when unterminated.
 * Quoted attribute values may contain `>`, which is what a naive scan gets wrong.
 */
export function scanTagEnd(s, i) {
	let j = i + 1;
	let quote = "";
	while (j < s.length) {
		const c = s[j];
		if (quote) {
			if (c === quote) quote = "";
			j++;
			continue;
		}
		if (c === '"' || c === "'") {
			quote = c;
			j++;
			continue;
		}
		if (c === ">") return j + 1;
		j++;
	}
	return -1;
}

/** Parse `a="1" b='2' c=3` into an object. Quotes are respected, no regex. */
export function parseAttrs(body) {
	const attrs = {};
	let i = 0;
	const n = body.length;
	while (i < n) {
		while (i < n && isSpace(body[i])) i++;
		if (i >= n) break;
		const start = i;
		while (i < n && body[i] !== "=" && body[i] !== ">" && !isSpace(body[i]))
			i++;
		const name = body.slice(start, i);
		while (i < n && isSpace(body[i])) i++;
		if (body[i] !== "=") {
			if (name) attrs[name.toLowerCase()] = "";
			continue;
		}
		i++;
		while (i < n && isSpace(body[i])) i++;
		const q = body[i];
		if (q === '"' || q === "'") {
			i++;
			const from = i;
			while (i < n && body[i] !== q) i++;
			attrs[name.toLowerCase()] = body.slice(from, i);
			i++;
			continue;
		}
		const from = i;
		while (i < n && !isSpace(body[i]) && body[i] !== ">") i++;
		attrs[name.toLowerCase()] = body.slice(from, i);
	}
	return attrs;
}

/**
 * Scan the tag at `i`. Returns
 * `{ name, attrs, close, self, end }`, or null when this is not a tag.
 * Comments are skipped and reported as `{ comment: true, end }`.
 */
export function scanTag(s, i) {
	if (s[i] !== "<") return null;
	if (s.startsWith("<!--", i)) {
		const end = s.indexOf("-->", i + 4);
		return { comment: true, end: end < 0 ? s.length : end + 3 };
	}
	const end = scanTagEnd(s, i);
	if (end < 0) return null;
	let j = i + 1;
	let close = false;
	if (s[j] === "/") {
		close = true;
		j++;
	}
	while (j < end - 1 && isSpace(s[j])) j++;
	const nameStart = j;
	while (j < end - 1 && isNameChar(s[j])) j++;
	const name = lower(s.slice(nameStart, j));
	if (!name) return null;
	let self = false;
	let k = end - 2;
	while (k > j && isSpace(s[k])) k--;
	if (s[k] === "/") self = true;
	const attrs = close ? {} : parseAttrs(s.slice(j, end - 1));
	return { name, attrs, close, self, end };
}

/** Split `text` into prose and code segments: ``` fences, ~~~ fences, `spans`. */
export function splitCodeSegments(text) {
	const s = String(text ?? "");
	const parts = [];
	let prose = "";
	let i = 0;
	const flush = () => {
		if (prose) parts.push({ code: false, text: prose });
		prose = "";
	};
	while (i < s.length) {
		const c = s[i];
		if (c === "`" || c === "~") {
			const run = countRun(s, i, c);
			if (run >= 3) {
				const fence = c.repeat(run);
				const close = s.indexOf(fence, i + run);
				const end = close < 0 ? s.length : close + run;
				flush();
				parts.push({ code: true, text: s.slice(i, end) });
				i = end;
				continue;
			}
			if (c === "`" && run === 1) {
				const close = s.indexOf("`", i + 1);
				if (close > 0) {
					flush();
					parts.push({ code: true, text: s.slice(i, close + 1) });
					i = close + 1;
					continue;
				}
			}
			prose += s.slice(i, i + run);
			i += run;
			continue;
		}
		prose += c;
		i++;
	}
	flush();
	return parts;
}

/** A whole string that is a single value: `$1,204.50`, `-3%`, `42k`, `▲`. */
export function isValueToken(text) {
	const s = String(text ?? "").trim();
	if (!s) return false;
	let i = 0;
	if (
		s[i] === "$" ||
		s[i] === "\u20ac" ||
		s[i] === "\u00a3" ||
		s[i] === "\u00a5"
	)
		i++;
	if (s[i] === "-" || s[i] === "\u2212" || s[i] === "\u2013") i++;
	const digits = i;
	while (i < s.length && (isDigit(s[i]) || s[i] === "," || s[i] === ".")) i++;
	if (i === digits) {
		// an arrow or a bare glyph is a value too
		return (
			s.length === 1 &&
			(s === "\u25bc" ||
				s === "\u25b2" ||
				s === "\u2191" ||
				s === "\u2193")
		);
	}
	while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
	if (i < s.length) {
		const unit = s[i];
		if (unit === "%" || unit === "+") i++;
		else if (unit === "k" || unit === "K" || unit === "m" || unit === "M")
			i++;
		else if (unit === "b" || unit === "B") i++;
		else return false;
	}
	while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
	return i === s.length;
}

/** Does the line start with a value (currency, digit, arrow)? */
export function startsWithValue(line) {
	let i = 0;
	while (i < line.length && (line[i] === " " || line[i] === "\t")) i++;
	const c = line[i];
	if (c === "$" || c === "\u20ac" || c === "\u00a3" || c === "\u00a5")
		return true;
	if (c === "-" || c === "\u2212" || c === "\u2013")
		return isDigit(line[i + 1] || "");
	if (c === "\u25bc" || c === "\u25b2") return true;
	return isDigit(c || "");
}

/** Index of the first character of `line` that is not whitespace, or -1. */
export function firstNonSpace(line) {
	const i = indentOf(line);
	return i < line.length ? i : -1;
}

/** `line` after its leading whitespace. */
export const afterIndent = (line) => line.slice(indentOf(line));

/** Does the trimmed line start with `prefix`? */
export function trimmedStartsWith(line, prefix) {
	const i = indentOf(line);
	return line.startsWith(prefix, i);
}

/** Words of a line, split on whitespace. */
export function words(line) {
	const out = [];
	let i = 0;
	while (i < line.length) {
		while (i < line.length && isSpace(line[i])) i++;
		const start = i;
		while (i < line.length && !isSpace(line[i])) i++;
		if (i > start) out.push(line.slice(start, i));
	}
	return out;
}

/** Is `word` one of `list`? */
export const oneOf = (word, list) => list.includes(word);
