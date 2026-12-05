#!/usr/bin/env node
// Self-check: assert the archive is internally consistent and exit non-zero when
// it is not. Every bug found by hand during development is a check here.
//
//   node verify.mjs [--dir conversations/<slug>] [--json]
import fs from "node:fs";
import path from "node:path";

import { isAlnum, isDigit } from "./lib/scan.mjs";

const OUT = path.resolve(new URL("./", import.meta.url).pathname);
const argOf = (n) => {
	const i = process.argv.indexOf("--" + n);
	return i >= 0 ? process.argv[i + 1] || "" : "";
};

function pickDir() {
	const explicit = argOf("dir");
	if (explicit) return path.resolve(OUT, explicit);
	const base = path.join(OUT, "conversations");
	if (!fs.existsSync(base)) return null;
	const dirs = fs
		.readdirSync(base)
		.filter((d) => !d.startsWith("."))
		.map((d) => ({ d, t: fs.statSync(path.join(base, d)).mtimeMs }))
		.sort((a, b) => b.t - a.t);
	return dirs.length ? path.join(base, dirs[0].d) : null;
}

const root = pickDir();
const results = [];
const check = (name, ok, detail = "") =>
	results.push({ name, ok: Boolean(ok), detail });

if (!root || !fs.existsSync(root)) {
	console.error(
		"blocker: no conversation directory found under " +
			path.join(OUT, "conversations"),
	);
	process.exit(2);
}

const rel = (p) => path.relative(root, p);
const walk = (dir) => {
	const out = [];
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) out.push(...walk(p));
		else out.push(p);
	}
	return out;
};
const files = walk(root);
const mds = files.filter((f) => f.endsWith(".md"));

// 1. required files
for (const need of [
	"index.json",
	"conversation.json",
	"thread.md",
	"links.json",
	"links.md",
	"messages.jsonl",
]) {
	check("exists " + need, fs.existsSync(path.join(root, need)));
}
const index = JSON.parse(
	fs.readFileSync(path.join(root, "index.json"), "utf8"),
);
const manifestPath = path.join(root, "assets", "manifest.json");
check("exists assets/manifest.json", fs.existsSync(manifestPath));
const manifest = fs.existsSync(manifestPath)
	? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
	: [];

// 2. every image reference resolves, relative to the file that carries it
// `![alt](target)`: the alt may not contain `]`, the target may not contain `)`.
// Scanning it keeps the check reading the same markdown the writer emits.
const imageRefs = (text) => {
	const out = [];
	let i = 0;
	while (i < text.length) {
		const at = text.indexOf("![", i);
		if (at < 0) break;
		const close = text.indexOf("]", at + 2);
		if (close < 0) break;
		if (text[close + 1] !== "(") {
			i = at + 1;
			continue;
		}
		const end = text.indexOf(")", close + 2);
		if (end < 0) break;
		out.push(text.slice(close + 2, end));
		i = end + 1;
	}
	return out;
};
let refs = 0;
const broken = [];
for (const md of mds) {
	const text = fs.readFileSync(md, "utf8");
	for (const target of imageRefs(text)) {
		refs++;
		const resolved = path.resolve(path.dirname(md), target);
		if (!fs.existsSync(resolved)) broken.push(rel(md) + " -> " + target);
	}
}
check(
	"image references resolve (" + refs + ")",
	broken.length === 0,
	broken.slice(0, 5).join("; "),
);

// 3. no unresolved asset markers anywhere
const withMarkers = mds.filter((f) =>
	fs.readFileSync(f, "utf8").includes("\u27e6A:"),
);
check(
	"no unresolved \u27e6A:n\u27e7 markers",
	withMarkers.length === 0,
	withMarkers.slice(0, 3).map(rel).join(", "),
);

// 4. every svg on disk has an intrinsic size
// The first `<svg` tag in the file, read up to its first `>` (a `>` inside an
// attribute value still ends the tag, which is what the old pattern did too).
const firstSvgTag = (text) => {
	for (let at = text.indexOf("<"); at >= 0; at = text.indexOf("<", at + 1)) {
		if (!matchesSvgAt(text, at)) continue;
		const end = text.indexOf(">", at + 4);
		if (end >= 0) return text.slice(at, end + 1);
	}
	return "";
};
const matchesSvgAt = (text, at) => {
	const word = "<svg";
	for (let k = 0; k < word.length; k++) {
		const c = text[at + k];
		if (c === undefined || c.toLowerCase() !== word[k]) return false;
	}
	// `\b` after `svg`: the next character must not be a word character, so
	// `<svgfoo` is not a match but `<svg-x` is.
	const next = text[at + 4] || "";
	return !(isAlnum(next) || next === "_");
};
// `height="` followed by a digit, at a word boundary: `height="20"` counts,
// `line-height="20"` does not.
const hasPixelHeight = (tag) => {
	for (
		let at = tag.indexOf('height="');
		at >= 0;
		at = tag.indexOf('height="', at + 1)
	) {
		const before = at === 0 ? "" : tag[at - 1];
		if (before && (isAlnum(before) || before === "_")) continue;
		if (isDigit(tag[at + 8] || "")) return true;
	}
	return false;
};
const svgs = files.filter((f) => f.endsWith(".svg"));
const unsized = [];
for (const f of svgs) {
	const tag = firstSvgTag(fs.readFileSync(f, "utf8"));
	if (!tag) continue;
	if (!hasPixelHeight(tag) || tag.includes('width="100%"'))
		unsized.push(rel(f));
}
check(
	"svg intrinsic size (" + svgs.length + ")",
	unsized.length === 0,
	unsized.slice(0, 5).join(", "),
);

// 5. manifest matches disk
const onDisk = new Set(
	files
		.filter((f) => path.dirname(f) === path.join(root, "assets"))
		.map((f) => path.basename(f)),
);
const missingFiles = manifest
	.filter((r) => !onDisk.has(r.file))
	.map((r) => r.file);
const unlisted = [...onDisk].filter(
	(f) => f !== "manifest.json" && !manifest.some((r) => r.file === f),
);
check(
	"manifest matches assets/ (" + manifest.length + " rows)",
	missingFiles.length === 0 && unlisted.length === 0,
	missingFiles.concat(unlisted).slice(0, 5).join(", "),
);

// 6. index consistency
check(
	"captured <= payloadRendered",
	index.counts.captured <= index.counts.payloadRendered,
	JSON.stringify(index.counts),
);
const exchangeDirs = fs.existsSync(path.join(root, "exchanges"))
	? fs
			.readdirSync(path.join(root, "exchanges"))
			.filter((d) => !d.startsWith(".")).length
	: 0;
check(
	"exchange dirs == index.exchanges (" + exchangeDirs + ")",
	exchangeDirs === index.exchanges.length,
);

// 7. every recorded exchange file exists
const missing = [];
for (const ex of index.exchanges) {
	if (
		ex.user &&
		ex.user.file &&
		!fs.existsSync(path.join(root, ex.user.file))
	)
		missing.push(ex.user.file);
	if (
		ex.answer &&
		ex.answer.file &&
		!fs.existsSync(path.join(root, ex.answer.file))
	)
		missing.push(ex.answer.file);
	if (
		ex.answer &&
		ex.answer.html &&
		!fs.existsSync(path.join(root, ex.answer.html))
	)
		missing.push(ex.answer.html);
}
check(
	"recorded exchange files exist",
	missing.length === 0,
	missing.slice(0, 5).join(", "),
);

// 8. machine-readable export covers every rendered message
const rows = fs
	.readFileSync(path.join(root, "messages.jsonl"), "utf8")
	.split("\n")
	.filter(Boolean)
	.map((l) => JSON.parse(l));
check(
	"messages.jsonl rows == rendered payload",
	rows.length === index.counts.payloadRendered,
	rows.length + " vs " + index.counts.payloadRendered,
);
const noText = rows.filter((r) => !r.text || !r.text.trim());
check(
	"every exported message has text",
	noText.length === 0,
	String(noText.length),
);

// 9. no leftover build directory
const leftovers = fs
	.readdirSync(path.join(OUT, "conversations"))
	.filter((d) => d.startsWith("."));
check("no .building leftovers", leftovers.length === 0, leftovers.join(", "));

// 10. links inventory is present and non-empty
const links = JSON.parse(
	fs.readFileSync(path.join(root, "links.json"), "utf8"),
);
check(
	"link inventory non-empty (" + links.links.length + ")",
	links.links.length > 0,
);

// report
const failed = results.filter((r) => !r.ok);
if (process.argv.includes("--json")) {
	console.log(
		JSON.stringify(
			{ root: rel(root) || root, results, failed: failed.length },
			null,
			2,
		),
	);
} else {
	console.log("verify " + root);
	for (const r of results)
		console.log(
			(r.ok ? "  PASS  " : "  FAIL  ") +
				r.name +
				(r.ok || !r.detail ? "" : "  - " + r.detail),
		);
	console.log(
		"\n" +
			(failed.length
				? failed.length + " check(s) failed"
				: "all " + results.length + " checks passed"),
	);
}
process.exit(failed.length ? 1 : 0);
