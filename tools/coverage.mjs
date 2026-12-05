#!/usr/bin/env node
// Coverage audit: how much of the payload's prose actually reached answer.md.
//
// "Did we scrape everything" is not a byte count. A payload holds narration,
// tool output and component DSL that the page renders as cards, tables and
// diagrams, so a raw ratio reads as a shortfall when the archive is complete.
// This compares prose only: lines of eight words or more, skipping the shapes
// that are expected to differ (DSL, code, table source), and matches on a word
// shingle so markdown markers between words do not count as a miss.
//
//   node tools/coverage.mjs [--conv <slug>] [--verbose]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const at = argv.indexOf("--conv");
const verbose = argv.includes("--verbose");

const words = (s) => {
	const out = [];
	let cur = "";
	for (const ch of s) {
		const lower = ch.toLowerCase();
		const isWord = lower >= "a" && lower <= "z";
		const isDigit = lower >= "0" && lower <= "9";
		if (isWord || isDigit) cur += lower;
		else if (cur) {
			out.push(cur);
			cur = "";
		}
	}
	if (cur) out.push(cur);
	return out;
};

const isStructural = (line) => {
	const s = line.trim();
	if (!s) return true;
	const c = s[0];
	return (
		c === "<" ||
		c === "{" ||
		c === "|" ||
		c === "#" ||
		c === ">" ||
		s.startsWith("```") ||
		s.startsWith("~~~") ||
		s.startsWith("![")
	);
};

const spine = JSON.parse(
	fs.readFileSync(path.join(ROOT, "spine.json"), "utf8"),
);
const dir = path.join(ROOT, "conversations");
const slugs = fs
	.readdirSync(dir)
	.filter((d) => !d.startsWith("."))
	.sort();
const pick = at >= 0 ? argv[at + 1] : "";
// Default to the archive written most recently: `conversations/` holds several
// threads and the alphabetical last one is rarely the one just captured.
const newest = () => {
	let best = "";
	let bestAt = -1;
	for (const d of slugs) {
		const idx = path.join(dir, d, "index.json");
		if (!fs.existsSync(idx)) continue;
		const t = fs.statSync(idx).mtimeMs;
		if (t > bestAt) {
			bestAt = t;
			best = d;
		}
	}
	return best;
};
const slug = pick
	? slugs.find((d) => d.startsWith(pick)) || newest()
	: newest();
if (!slug) {
	console.error("no archive under conversations/");
	process.exit(2);
}
const base = path.join(dir, slug);
const index = JSON.parse(
	fs.readFileSync(path.join(base, "index.json"), "utf8"),
);

let total = 0;
let missing = 0;
const rows = [];
for (const ex of index.exchanges) {
	const file = path.join(base, ex.dir, "answer.md");
	const md = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
	const mdWords = words(md);
	const shingles = new Set();
	for (let i = 0; i + 8 <= mdWords.length; i++)
		shingles.add(mdWords.slice(i, i + 8).join(" "));

	const sources = (ex.answer.payloadIndex || [])
		.map((i) => spine.messages[i]?.text || "")
		.join("\n");
	const lines = sources
		.split("\n")
		.filter((l) => words(l).length >= 8 && !isStructural(l));

	let miss = 0;
	const examples = [];
	for (const line of lines) {
		const key = words(line).slice(0, 8).join(" ");
		if (!shingles.has(key)) {
			miss++;
			if (examples.length < 3) examples.push(line.trim().slice(0, 90));
		}
	}
	total += lines.length;
	missing += miss;
	rows.push({ n: ex.index, lines: lines.length, miss, examples });
}

console.log(`${slug}`);
console.log(
	`prose lines ${total} · missing ${missing} (${((100 * missing) / Math.max(total, 1)).toFixed(1)}%)`,
);
for (const r of rows) {
	if (!r.miss) continue;
	const pct = ((100 * r.miss) / Math.max(r.lines, 1)).toFixed(0);
	console.log(
		`  ex ${String(r.n).padStart(2, "0")}: ${r.miss}/${r.lines} (${pct}%)`,
	);
	if (verbose) for (const e of r.examples) console.log(`      ${e}`);
}
process.exit(missing ? 1 : 0);
