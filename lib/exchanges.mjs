// Payload structure: the chain is linearised into exchanges - one user prompt and
// everything that answered it. Grouping comes from the payload, never from the DOM.
//
// The two normalisers below are the archive's fingerprint: baseline.mjs hashes
// their output over the captured conversation, so they are character walks that
// reproduce the patterns they replaced byte for byte - including the JS `\s` set
// (wider than ASCII) and `String.prototype.trim`'s idea of whitespace.

/** JS `\s`: the whitespace class the old patterns matched, not just ASCII. */
const isWs = (c) =>
	c === " " ||
	c === "\t" ||
	c === "\n" ||
	c === "\r" ||
	c === "\f" ||
	c === "\v" ||
	c === "\u00a0" ||
	c === "\u1680" ||
	(c >= "\u2000" && c <= "\u200a") ||
	c === "\u2028" ||
	c === "\u2029" ||
	c === "\u202f" ||
	c === "\u205f" ||
	c === "\u3000" ||
	c === "\ufeff";

/** Line terminators: `.` never crossed one, so neither may these scans. */
const isLineTerm = (c) =>
	c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029";

const isLowerAlnum = (c) => (c >= "a" && c <= "z") || (c >= "0" && c <= "9");

const isDigit = (c) => c >= "0" && c <= "9";

/** `needle` at `i`, ASCII case-insensitive - what the `i` flag actually folded. */
function eqAt(s, i, needle) {
	if (i < 0 || i + needle.length > s.length) return false;
	for (let k = 0; k < needle.length; k++) {
		let a = s[i + k];
		let b = needle[k];
		if (a === b) continue;
		if (a >= "A" && a <= "Z") a = String.fromCharCode(a.charCodeAt(0) + 32);
		if (b >= "A" && b <= "Z") b = String.fromCharCode(b.charCodeAt(0) + 32);
		if (a !== b) return false;
	}
	return true;
}

/** Strip a trailing run of `-`: the slug tail `-+$` removed. */
function trimTailDashes(s) {
	let end = s.length;
	while (end > 0 && s[end - 1] === "-") end--;
	return s.slice(0, end);
}

export function slugify(s, max = 48) {
	// `[^a-z0-9]+` -> "-", then `^-+|-+$` -> "": one dash per gap, never at an
	// edge. Emitting the dash only when something precedes it is that strip.
	const src = String(s || "").toLowerCase();
	let base = "";
	let gap = false;
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (isLowerAlnum(c)) {
			if (gap && base) base += "-";
			gap = false;
			base += c;
			continue;
		}
		gap = true;
	}
	return trimTailDashes((base || "conversation").slice(0, max));
}

/**
 * First `[label](target)` at `i`, or null. `.*?` grew to the next `]` when the
 * short close was not followed by `(`, and neither group could cross a newline.
 */
function linkAt(s, i) {
	let j = i + 1;
	while (j < s.length && !isLineTerm(s[j])) {
		if (s[j] !== "]" || s[j + 1] !== "(") {
			j++;
			continue;
		}
		let k = j + 2;
		while (k < s.length && s[k] !== ")" && !isLineTerm(s[k])) k++;
		if (k < s.length && s[k] === ")")
			return { label: s.slice(i + 1, j), end: k + 1 };
		j++;
	}
	return null;
}

/** `[label](target)` -> `label`, left to right, never overlapping. */
function unwrapLinks(s) {
	let out = "";
	let at = 0;
	let i = 0;
	while (i < s.length) {
		if (s[i] !== "[") {
			i++;
			continue;
		}
		const hit = linkAt(s, i);
		if (!hit) {
			i++;
			continue;
		}
		out += s.slice(at, i) + hit.label;
		at = hit.end;
		i = hit.end;
	}
	return out + s.slice(at);
}

/** Markdown punctuation that is noise for fingerprinting. */
const MD_PUNCT = "#*_`>~|";

// Fingerprinting ignores markdown syntax, whitespace and leading list markers so
// rendered innerText can be matched against payload markdown.
export function normText(s) {
	let t = String(s || "");

	// 1. drop the "ChatGPT said:" speaker label the DOM prefix carries
	let i = 0;
	while (i < t.length && isWs(t[i])) i++;
	if (eqAt(t, i, "ChatGPT said:")) i += 13;
	while (i < t.length && isWs(t[i])) i++;
	if (i) t = t.slice(i);

	// 2. markdown punctuation becomes whitespace
	let out = "";
	for (let k = 0; k < t.length; k++)
		out += MD_PUNCT.includes(t[k]) ? " " : t[k];
	t = out;

	// 3. links keep their label only
	t = unwrapLinks(t);

	// 4. collapse every whitespace run to one space; 5. that also trims both ends
	out = "";
	let space = false;
	for (let k = 0; k < t.length; k++) {
		if (isWs(t[k])) {
			space = out.length > 0;
			continue;
		}
		if (space) out += " ";
		space = false;
		out += t[k];
	}
	t = out;

	// 6. a leading "1. " / "1) " ordinal is not part of the text
	let k = 0;
	while (k < t.length && isDigit(t[k])) k++;
	if (k > 0 && (t[k] === "." || t[k] === ")")) {
		let m = k + 1;
		while (m < t.length && isWs(t[m])) m++;
		if (m > k + 1) t = t.slice(m);
	}

	// 7. nor is a leading bullet
	if (t[0] === "-" || t[0] === "*" || t[0] === "\u2022") {
		let m = 1;
		while (m < t.length && isWs(t[m])) m++;
		if (m > 1) t = t.slice(m);
	}
	return t;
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
