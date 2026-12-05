// Payload text is not clean markdown: the model writes Pandoc-style heading
// attributes ({#anchor}), a component DSL (<box><title><caption>...), and HTML
// entities. The rendered DOM is clean but only exists for what was on screen, so
// the payload path is normalised here.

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

export function decodeEntities(s) {
	return String(s || "").replace(/&[a-z#0-9]+;/gi, (m) =>
		ENTITIES[m.toLowerCase()] !== undefined ? ENTITIES[m.toLowerCase()] : m,
	);
}

function dslTable(body) {
	const rows = [];
	const rowRx = /<table-row[^>]*>([\s\S]*?)<\/table-row>/gi;
	let rm;
	while ((rm = rowRx.exec(body))) {
		const cells = [];
		const cellRx = /<table-cell[^>]*>([\s\S]*?)<\/table-cell>/gi;
		let cm;
		while ((cm = cellRx.exec(rm[1])))
			cells.push(cm[1].replace(/\s+/g, " ").trim().replace(/\|/g, "\\|"));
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

/** Normalise one prose segment (never called on code). */
function cleanProse(text) {
	let s = String(text || "");
	if (!s.trim()) return s;

	s = s.replace(/\{#([^}]*)\}/g, ""); // heading anchors
	s = s.replace(
		/<table[^>]*>([\s\S]*?)<\/table>/gi,
		(m, body) => "\n\n" + dslTable(body) + "\n\n",
	);
	s = s.replace(
		/<title[^>]*>([\s\S]*?)<\/title>/gi,
		(m, x) => "\n\n### " + x.trim() + "\n\n",
	);
	s = s.replace(
		/<caption[^>]*>([\s\S]*?)<\/caption>/gi,
		(m, x) => "\n\n*" + x.trim() + "*\n\n",
	);
	s = s.replace(
		/<list-item[^>]*>([\s\S]*?)<\/list-item>/gi,
		(m, x) => "\n- " + x.trim(),
	);
	s = s.replace(
		/<badge[^>]*>([\s\S]*?)<\/badge>/gi,
		(m, x) => "`" + x.trim() + "`",
	);
	s = s.replace(/<divider[^>]*\/?>(?:<\/divider>)?/gi, "\n\n---\n\n");
	s = s.replace(/<icon[^>]*\/?>(?:<\/icon>)?/gi, "");
	s = s.replace(/<spacer[^>]*\/?>(?:<\/spacer>)?/gi, "");
	// any remaining DSL/HTML tag: drop the tag, keep the text
	s = s.replace(
		/<\/?(?:box|row|grid|grid-item|flow|card|text|label|list|table-row|table-cell|pressable|segmented-control|radio-group|select|link|svg|path|circle|rect|text|use|g|span|div|p|br|strong|em|code|pre)\b[^>]*>/gi,
		(m) => (/^<br\b/i.test(m) ? "\n" : "\n"),
	);
	s = decodeEntities(s);
	s = s
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
	return s;
}

/**
 * Normalise payload text into readable markdown, leaving code untouched.
 * A fenced block or inline span can contain Svelte/JSX/HTML that looks exactly
 * like the DSL — stripping it there destroys the code (it turned a <card><svg>
 * example into `{#each …} {a.n} {a.s}` fragments). Prose is cleaned; code is
 * passed through byte for byte.
 */
export function cleanPayload(text) {
	const s = String(text || "");
	if (!s.trim()) return s;
	const parts = s.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/g);
	return parts.map((p, i) => (i % 2 === 1 ? p : cleanProse(p))).join("");
}
