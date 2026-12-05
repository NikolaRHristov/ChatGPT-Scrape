#!/usr/bin/env node
// Report every regular expression in the toolkit's sources.
//
// The rule is absolute: no regex anywhere, including `new RegExp` and a regex
// argument to `replace`/`split`/`match`/`test`/`search`. This checker finds them
// by scanning characters, because a pattern that finds patterns has the same
// failure mode it is meant to prevent.
//
// Usage: node tools/no-regex.mjs [files...]   (default: every .mjs/.js here)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const SKIP = new Set([
	"node_modules",
	".git",
	"conversations",
	"cache",
	"raw",
	"assets",
]);

/** Characters after which a `/` begins a literal rather than a division. */
const EXPR_PREV = new Set([
	"",
	"(",
	",",
	"=",
	":",
	"[",
	"!",
	"&",
	"|",
	"?",
	"{",
	"}",
	";",
	"+",
	"-",
	"*",
	"%",
	"<",
	">",
	"~",
	"^",
	"return",
]);

function walk(dir, out = []) {
	for (const name of fs.readdirSync(dir)) {
		if (SKIP.has(name)) continue;
		const p = path.join(dir, name);
		const st = fs.statSync(p);
		if (st.isDirectory()) walk(p, out);
		else if (name.endsWith(".mjs") || name.endsWith(".js")) out.push(p);
	}
	return out;
}

function lineOf(src, index) {
	let line = 1;
	for (let i = 0; i < index && i < src.length; i++)
		if (src[i] === "\n") line++;
	return line;
}

/** Scan one file, returning `[{ line, kind, text }]`. */
function findRegexes(src) {
	const hits = [];
	// a shebang is not a literal: `#!/usr/bin/env node` starts with `#!`, not `/`
	let i = src.startsWith("#!") ? src.indexOf("\n") + 1 : 0;
	let prevToken = "";
	const n = src.length;

	const record = (kind, at, text) =>
		hits.push({ line: lineOf(src, at), kind, text });

	while (i < n) {
		const c = src[i];

		// strings: skip so a "/" inside them is not read as a literal
		if (c === '"' || c === "'" || c === "`") {
			const quote = c;
			i++;
			while (i < n) {
				if (src[i] === "\\") {
					i += 2;
					continue;
				}
				if (src[i] === quote) {
					i++;
					break;
				}
				i++;
			}
			prevToken = "str";
			continue;
		}

		// comments
		if (c === "/" && src[i + 1] === "/") {
			while (i < n && src[i] !== "\n") i++;
			continue;
		}
		if (c === "/" && src[i + 1] === "*") {
			i += 2;
			while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
			i += 2;
			continue;
		}

		if (c === "/") {
			if (EXPR_PREV.has(prevToken)) {
				// a literal: read to the closing slash on the same line
				let j = i + 1;
				let inClass = false;
				while (j < n && src[j] !== "\n") {
					if (src[j] === "\\") {
						j += 2;
						continue;
					}
					if (src[j] === "[") inClass = true;
					else if (src[j] === "]") inClass = false;
					else if (src[j] === "/" && !inClass) break;
					j++;
				}
				record("literal", i, src.slice(i, Math.min(j + 1, n)));
				i = j + 1;
				while (i < n && "gimsuyd".includes(src[i])) i++;
				prevToken = "regex";
				continue;
			}
			prevToken = "/";
			i++;
			continue;
		}

		if (c === "n" && src.startsWith("new RegExp", i)) {
			record("constructor", i, "new RegExp");
			i += 10;
			prevToken = "call";
			continue;
		}

		if (c === ".") {
			const rest = src.slice(i, i + 40);
			for (const m of [
				".replace(",
				".split(",
				".match(",
				".matchAll(",
				".test(",
				".search(",
			]) {
				if (rest.startsWith(m)) {
					let j = i + m.length;
					while (j < n && (src[j] === " " || src[j] === "\t")) j++;
					const arg = src[j];
					if (arg === "/") record("call", i, m.trim());
					break;
				}
			}
			prevToken = ".";
			i++;
			continue;
		}

		if (c === " " || c === "\t" || c === "\n" || c === "\r") {
			i++;
			continue;
		}

		if (isWordStart(c)) {
			let j = i;
			while (j < n && isWordChar(src[j])) j++;
			prevToken = src.slice(i, j);
			i = j;
			continue;
		}

		prevToken = c;
		i++;
	}
	return hits;
}

const isWordStart = (c) =>
	(c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_" || c === "$";
const isWordChar = (c) => isWordStart(c) || (c >= "0" && c <= "9");

const args = process.argv.slice(2);
const files = args.length ? args.map((f) => path.resolve(f)) : walk(ROOT);
let total = 0;
for (const file of files) {
	const src = fs.readFileSync(file, "utf8");
	const hits = findRegexes(src);
	for (const h of hits) {
		total++;
		console.log(
			`${path.relative(ROOT, file)}:${h.line}: ${h.kind} ${h.text.slice(0, 60)}`,
		);
	}
}
console.log(`\n${total} regular expression${total === 1 ? "" : "s"}`);
process.exit(total ? 1 : 0);
