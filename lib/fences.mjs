// Text shaping for the archive.
//
// Two problems, both about markdown swallowing content:
//
// 1. Component DSL (`<box …>`, `{#each}`, `{/if}`, `{@body …}`, `<Cite refs={…}/>`)
//    appears inside model answers. Unfenced, markdown reads it as broken HTML.
// 2. Rendered widgets (sliders, gauges, dashboards) arrive as flattened chrome:
//    headings around single glyphs, bold split mid-value, tick labels glued on.

const TAG_OPEN = /<([A-Za-z][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/;
const TAG_CLOSE = /<\/([A-Za-z][\w.:-]*)\s*>/;
const BLOCK_OPEN = /\{\s*[#:]\s*([A-Za-z]+)/;
const BLOCK_CLOSE = /\{\s*\/\s*([A-Za-z]+)\s*\}/;

const MARKUP = /^\s*<([A-Za-z][\w.:-]*|\/[A-Za-z]|!)/;
const SVELTE = /^\s*\{\s*[#:/]/;
const AT_TAG = /^\s*\{@\s*[A-Za-z]/;
const EXPR = /^\s*\{[A-Za-z_$][\w$.[\]]*\}\s*[,;]?\s*$/;
const JS = /^\s*(const|let|var|function|export|import|return|if|for|while)\b/;
const ATTR = /(=\{|\/>|<\/|className=|fillOpacity=|strokeOpacity=|viewBox=)/;

/** True when a single line reads as code rather than prose. */
export function looksLikeCode(line) {
	if (!line.trim()) return false;
	if (MARKUP.test(line)) return true;
	if (SVELTE.test(line)) return true;
	if (AT_TAG.test(line)) return true;
	if (EXPR.test(line)) return true;
	if (JS.test(line) && /[;{]\s*$/.test(line)) return true;
	if (
		/\{\s*[#:/@]\s*(each|if|else|await|key|snippet|body|const|html|debug|render)\b/.test(
			line,
		)
	)
		return true;
	if (/\{[A-Za-z_$][\w$]*\s*:/.test(line) && /\}/.test(line)) return true;
	return ATTR.test(line) && line.trim().length > 12;
}

/**
 * Wrap DSL and code runs in fences, tracking nesting so a block stays whole.
 * A blank line ends the fence only when prose follows it.
 */
export function fenceCodeBlocks(text, lang = "svelte") {
	const src = String(text || "");
	if (!src) return src;

	const lines = src.split("\n");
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

		if (/^\s*```/.test(line)) {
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

		const closers = [
			...line.matchAll(new RegExp(TAG_CLOSE.source, "g")),
		].map((m) => m[1]);
		const openers = [...line.matchAll(new RegExp(TAG_OPEN.source, "g"))]
			.map((m) => m[1])
			.filter((n) => !new RegExp(`</${n}\\s*>`).test(line));
		const blockOpens = [
			...line.matchAll(new RegExp(BLOCK_OPEN.source, "g")),
		].map((m) => m[1]);
		const blockCloses = [
			...line.matchAll(new RegExp(BLOCK_CLOSE.source, "g")),
		].map((m) => m[1]);
		const selfClosing = /\/>/.test(line);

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
				(looksLikeCode(next) || /^\s*</.test(next))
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

const STAT_VALUE =
	/^\s*([$\u20ac\u00a3\u00a5]|[-\u2212\u2013]?\d[\d,.]*\s*[kKmMbB%]?\s*$|[\u25bc\u25b2])/;
const STAT_START =
	/^\s*([$\u20ac\u00a3\u00a5]|[-\u2212\u2013]?[\d\u25bc\u25b2])/;
const WIDGET_TICKS = /^\s*(\$?\d+[kKmM]?){2,}\s*$/;
const WIDGET_WORDS =
	/(Reset simulation|Adjust .* to see|update dynamically|assumed|estimated|modelled|slider|collateral|loan-to-value)/i;
const IMAGE = /!\[[^\]]*\]\([^)]*\)/;

export function rejoinSplitValues(text) {
	return (
		String(text || "")
			.replace(/\*\*\*\*/g, "")
			// a caption wrapping bold leaves `***`; bold already says it
			.replace(/\*\*\*/g, "**")
			// only a *value* in bold loses its heading marker; a real title keeps it
			.replace(
				/^#{1,6}\s+\*\*([$\u20ac\u00a3\u00a5][^*\n]*?\d[^*\n]*|[-\u2212\u2013]?\d[\d,.\s]*[kKmMbB%]?\+?)\*\*\s*$/gm,
				"$1",
			)
			.replace(/^#{1,6}\s+(\$?\d[\d,.]*\s*[kKmMbB%]?)\s*$/gm, "$1")
			.replace(
				/^#{1,6}\s+(?=([$\u20ac\u00a3\u00a5]|[-\u2212\u2013]?[\d\u25bc\u25b2]))/gm,
				"",
			)
	);
}

/**
 * Rendered answer text -> readable markdown.
 * Only stat-dense paragraphs are fenced; prose keeps its markdown. Adjacent
 * widget paragraphs merge, and images are lifted out so they still render.
 */
export function tidyRendered(text) {
	const rejoined = rejoinSplitValues(text);
	const blocks = rejoined.split(/\n{2,}/);

	const isWidgetBlock = (b) => {
	  if (/\$\$/.test(b)) return false;
		const lines = b.split("\n").filter((l) => l.trim());
		if (!lines.length) return false;
		const stats = lines.filter(
			(l) => STAT_START.test(l) || WIDGET_TICKS.test(l),
		).length;
		if (WIDGET_TICKS.test(b.trim())) return true;
		if (lines.length === 1 && /^\s*_[^_\n]{3,}_\s*$/.test(lines[0]))
			return true;
		if (stats >= 2 && stats / lines.length >= 0.5) return true;
		if (WIDGET_WORDS.test(b) && stats >= 1 && stats / lines.length >= 0.34)
			return true;
		const labelish =
			lines.some((l) => /^\s*\*[^*]+\*\s*$/.test(l)) ||
			lines.some(
				(l) =>
					/^[A-Z][^.!?]{2,60}$/.test(l.trim()) &&
					!/[.]$/.test(l.trim()),
			);
		const hasItalic = /\*[^*]{3,}\*|_[^_\n]{3,}_/.test(b);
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
				if (IMAGE.test(line)) {
					images.push(line.trim());
					continue;
				}
				body.push(line.replace(/\s+$/, ""));
			}
		}
		const trimmed = body
			.join("\n")
			.replace(/\n{3,}/g, "\n\n")
			.trim();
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
