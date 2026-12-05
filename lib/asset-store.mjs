// Asset store: one content-addressed folder per conversation, not one copy per
// exchange. Files are written once and referenced from wherever they are used,
// so 413 duplicated files collapse to the number of distinct assets.
//
// Dedupe happens twice:
//   - gather stage: the page agent tags every asset with a stable id and stops
//     re-sending a payload it has already sent (see page/agent.js);
//   - collection stage: this store keys by that id, falling back to the content
//     sha256, and never writes the same bytes twice.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { pool } from "./concurrency.mjs";
import { isAlnum, isDigit, lower } from "./scan.mjs";

/** Assets in flight at once: network-bound, so a handful beats one-at-a-time. */
const ASSET_CONCURRENCY = Number(process.env.SC_ASSET_CONCURRENCY) || 6;

// The asset marker is ⟦A:<n>⟧. It is scanned, not matched: the same walk serves
// both the writer (inlineAssets) and the counter, so the two can never disagree
// about where a marker starts.
const MARK_OPEN = "\u27e6A:";
const MARK_CLOSE = "\u27e7";

/** Every marker in `src`, in order: `{ start, end, index }`. */
function scanMarkers(src) {
	const out = [];
	let from = 0;
	for (;;) {
		const at = src.indexOf(MARK_OPEN, from);
		if (at < 0) return out;
		const digits = at + MARK_OPEN.length;
		let j = digits;
		while (j < src.length && isDigit(src[j])) j++;
		// a marker needs at least one digit and its closing bracket; otherwise the
		// scan resumes one character on, exactly as the pattern did
		if (j > digits && src[j] === MARK_CLOSE) {
			out.push({
				start: at,
				end: j + 1,
				index: Number(src.slice(digits, j)),
			});
			from = j + 1;
		} else from = at + 1;
	}
}

export const MIME_EXT = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/jpg": "jpg",
	"image/gif": "gif",
	"image/webp": "webp",
	"image/svg+xml": "svg",
	"image/avif": "avif",
	"image/bmp": "bmp",
	"image/x-icon": "ico",
	"image/vnd.microsoft.icon": "ico",
};

/** `http:` / `https:` at the start, any case. */
function startsHttp(s) {
	if (s.length < 5) return false;
	const h = s.slice(0, 4).toLowerCase();
	if (h !== "http") return false;
	const s4 = s[4];
	return s4 === ":" || ((s4 === "s" || s4 === "S") && s[5] === ":");
}

/** Image extensions a URL can end in, in the order the pattern tried them. */
const URL_EXTS = [
	"png",
	"jpeg",
	"jpg",
	"gif",
	"webp",
	"svg",
	"avif",
	"bmp",
	"ico",
];

export function extFromUrl(url) {
	// the leftmost dot that is followed by a known extension and then a `?`, `#`
	// or the end of the string; anything else (`.pngx`) is not an extension
	const s = String(url || "");
	for (let i = 0; i < s.length; i++) {
		if (s[i] !== ".") continue;
		for (const ext of URL_EXTS) {
			const stop = i + 1 + ext.length;
			if (stop > s.length) continue;
			if (lower(s.slice(i + 1, stop)) !== ext) continue;
			if (stop < s.length && s[stop] !== "?" && s[stop] !== "#") continue;
			return ext === "jpeg" ? "jpg" : ext;
		}
	}
	return "";
}

/** Line terminators: `.` stopped at one, and so does `stripFromPlus`. */
const isLineTerm = (c) =>
	c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029";

/** `svg+xml` -> `svg`: drop the tail from the first `+` that stays on one line. */
function stripFromPlus(s) {
	for (let i = 0; i < s.length; i++) {
		if (s[i] !== "+") continue;
		let line = true;
		for (let k = i; k < s.length; k++)
			if (isLineTerm(s[k])) {
				line = false;
				break;
			}
		if (line) return s.slice(0, i);
	}
	return s;
}

// data:<mediatype>[;param=value]*[;base64],<data> - a MIME parameter such as
// ;charset=utf-8 sits between the type and the comma, so split on the FIRST
// comma and read the metadata segments.
export function decodeDataUri(src) {
	// `^data:` was case-sensitive: a DATA: URI is not one of ours
	const s = String(src);
	if (!s.startsWith("data:")) return null;
	const comma = s.indexOf(",", 5);
	if (comma < 0) return null;
	const data = s.slice(comma + 1);
	const meta = s
		.slice(5, comma)
		.split(";")
		.map((x) => x.trim());
	const mime = (meta[0] || "").toLowerCase();
	const isB64 = meta.some((x) => x.toLowerCase() === "base64");
	const ext =
		MIME_EXT[mime] ||
		(mime.startsWith("image/") ? stripFromPlus(mime.slice(6)) : "bin");
	let buf;
	try {
		buf = isB64
			? Buffer.from(data, "base64")
			: Buffer.from(decodeURIComponent(data), "utf8");
	} catch {
		buf = Buffer.from(data, "utf8");
	}
	return { buf, ext: ext === "svg+xml" ? "svg" : ext };
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

/** JS `\s`: the whitespace class the old attribute patterns allowed before a name. */
const isWs = (c) =>
	c === " " ||
	c === "	" ||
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

/** `\w`: what `\b` counted as a word character after a tag name. */
const isWord = (c) => isAlnum(c) || c === "_";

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

/** First `<svg ...>`: case-insensitive, and `\b` means a longer name is not it. */
function svgOpen(s) {
	for (let i = 0; i + 4 <= s.length; i++) {
		if (s[i] !== "<") continue;
		if (lower(s.slice(i + 1, i + 4)) !== "svg") continue;
		if (i + 4 < s.length && isWord(s[i + 4])) continue;
		const close = s.indexOf(">", i + 4);
		if (close < 0) continue;
		return { start: i, end: close + 1, tag: s.slice(i, close + 1) };
	}
	return null;
}

/** `name="value"` anywhere in `s`; `allowEmpty` covers `[^"]*` rather than `+`. */
function attrQuoted(s, name, allowEmpty) {
	const n = name.length;
	for (let i = 0; i + n + 2 <= s.length; i++) {
		if (s[i + n] !== "=" || s[i + n + 1] !== '"') continue;
		if (!eqAt(s, i, name)) continue;
		const from = i + n + 2;
		let j = from;
		while (j < s.length && s[j] !== '"') j++;
		if (j >= s.length) continue;
		if (!allowEmpty && j === from) continue;
		return { start: i, end: j + 1, value: s.slice(from, j) };
	}
	return null;
}

/** `\sname="value"`: the match starts at the whitespace, which the rewrite eats. */
function attrSpaced(s, name) {
	const n = name.length;
	for (let i = 0; i < s.length; i++) {
		if (!isWs(s[i])) continue;
		const at = i + 1;
		if (s[at + n] !== "=" || s[at + n + 1] !== '"') continue;
		if (!eqAt(s, at, name)) continue;
		const from = at + n + 2;
		let j = from;
		while (j < s.length && s[j] !== '"') j++;
		if (j >= s.length) continue;
		return { start: i, end: j + 1, value: s.slice(from, j) };
	}
	return null;
}

/**
 * `split(/[\s,]+/)` over the viewBox value: runs of whitespace and commas are
 * one separator, and an edge separator still yields the empty token split keeps.
 */
function splitNumberList(s) {
	const out = [];
	let token = "";
	let i = 0;
	while (i < s.length) {
		if (!isWs(s[i]) && s[i] !== ",") {
			token += s[i];
			i++;
			continue;
		}
		out.push(token);
		token = "";
		while (i < s.length && (isWs(s[i]) || s[i] === ",")) i++;
	}
	out.push(token);
	return out;
}

/** Replace the first `<svg` (any case) with `text`, exactly as `out.replace(/<svg/i, ...)` did. */
function replaceSvgName(s, text) {
	for (let i = 0; i + 4 <= s.length; i++) {
		if (s[i] !== "<") continue;
		if (lower(s.slice(i + 1, i + 4)) !== "svg") continue;
		return s.slice(0, i) + text + s.slice(i + 4);
	}
	return s;
}

/** Replace the span `m` of `s` with `text`. */
const spliceSpan = (s, m, text) => s.slice(0, m.start) + text + s.slice(m.end);

/** Replace the first `\sname="..."` in `s`, re-locating it in the current string. */
function replaceSpaced(s, name, text) {
	const m = attrSpaced(s, name);
	return m ? spliceSpan(s, m, text) : s;
}

/** Is `name` present anywhere, case-insensitively? */
function hasName(s, name) {
	for (let i = 0; i + name.length <= s.length; i++)
		if (eqAt(s, i, name)) return true;
	return false;
}

// A standalone SVG needs an intrinsic size: these carry viewBox + width="100%"
// and no height, so an <img> gets a default box and the drawing crops to nothing.
export function normalizeSvg(text) {
	const s = String(text || "");
	const open = svgOpen(s);
	if (!open) return s;
	const tag = open.tag;
	const vb = attrQuoted(tag, "viewBox", false);
	if (!vb) return s;
	const nums = splitNumberList(vb.value.trim()).map(Number);
	if (nums.length !== 4 || !(nums[2] > 0) || !(nums[3] > 0)) return s;
	let out = tag;
	const w = attrSpaced(out, "width");
	const h = attrSpaced(out, "height");
	const pct = (v) => !v || v[v.length - 1] === "%";
	if (pct(w && w.value))
		out = w
			? spliceSpan(out, w, ' width="' + nums[2] + '"')
			: replaceSvgName(out, '<svg width="' + nums[2] + '"');
	if (pct(h && h.value))
		out = h
			? replaceSpaced(out, "height", ' height="' + nums[3] + '"')
			: replaceSvgName(out, '<svg height="' + nums[3] + '"');
	if (!hasName(out, "preserveAspectRatio="))
		out = replaceSvgName(out, '<svg preserveAspectRatio="xMidYMid meet"');
	// `s.replace(tag, out)` hit the first occurrence, which is the one just found
	return s.slice(0, open.start) + out + s.slice(open.end);
}
const sha1 = (s) => crypto.createHash("sha1").update(String(s)).digest("hex");

export class AssetStore {
	constructor({
		conversationRoot,
		cacheDir,
		log = () => {},
		maxBytes = 20 * 1024 * 1024,
	}) {
		this.dir = path.join(conversationRoot, "assets");
		this.cacheDir = cacheDir;
		this.log = log;
		this.maxBytes = maxBytes;
		this.byKey = new Map(); // asset id (or sha) -> { file, kind, bytes, sha, src, alt, usedBy:Set }
		fs.mkdirSync(this.dir, { recursive: true });
	}

	/** Register one asset; returns the stored entry (or null when unreachable). */
	async add(a) {
		const id = a.id || sha1((a.kind || "") + "|" + (a.svg || a.src || ""));
		const known = this.byKey.get(id);
		if (known) return known;

		let buf = null;
		let ext = "bin";
		let src = a.src || "";

		const cacheBin = this.cacheDir
			? path.join(this.cacheDir, sha1(String(src)) + ".bin")
			: "";
		const cacheMeta = this.cacheDir
			? path.join(this.cacheDir, sha1(String(src)) + ".json")
			: "";

		try {
			if (a.svg) {
				buf = Buffer.from(normalizeSvg(a.svg), "utf8");
				ext = "svg";
				src = "inline-svg:" + sha1(a.svg).slice(0, 12);
			} else if (
				cacheBin &&
				fs.existsSync(cacheBin) &&
				fs.existsSync(cacheMeta)
			) {
				buf = fs.readFileSync(cacheBin);
				ext =
					JSON.parse(fs.readFileSync(cacheMeta, "utf8")).ext || "bin";
			} else if (src.startsWith("data:")) {
				const d = decodeDataUri(src);
				if (!d) {
					this.log("asset: undecodable data uri");
					return null;
				}
				buf =
					d.ext === "svg"
						? Buffer.from(
								normalizeSvg(d.buf.toString("utf8")),
								"utf8",
							)
						: d.buf;
				ext = d.ext;
			} else if (startsHttp(src)) {
				// One retry. A single transient failure used to drop an asset, which
				// moved the archive hash between two runs that were otherwise
				// identical - the only nondeterminism left in the pipeline.
				let res = await fetch(src, {
					signal: AbortSignal.timeout(20000),
				}).catch(() => null);
				if (!res || !res.ok) {
					this.log(
						"asset retry " +
							(res ? res.status : "network") +
							" " +
							src.slice(0, 90),
					);
					res = await fetch(src, {
						signal: AbortSignal.timeout(20000),
					}).catch(() => null);
				}
				if (!res || !res.ok) {
					this.log(
						"asset http " +
							(res ? res.status : "network") +
							" " +
							src.slice(0, 90),
					);
					return null;
				}
				buf = Buffer.from(await res.arrayBuffer());
				ext =
					MIME_EXT[
						(res.headers.get("content-type") || "")
							.split(";")[0]
							.trim()
							.toLowerCase()
					] ||
					extFromUrl(src) ||
					"bin";
			} else {
				this.log(
					"asset skipped (unreachable source): " +
						String(src).slice(0, 60),
				);
				return null;
			}

			if (!buf || !buf.length) return null;
			// one place, whatever the source (inline markup, data: URI, HTTP, or cache):
			// an SVG on disk must carry an intrinsic size
			if (ext === "svg" && buf && buf.length)
				buf = Buffer.from(normalizeSvg(buf.toString("utf8")), "utf8");

			if (buf.length > this.maxBytes) {
				this.log(
					"asset too large (" +
						buf.length +
						"B): " +
						String(src).slice(0, 60),
				);
				return null;
			}

			if (cacheBin) {
				fs.mkdirSync(this.cacheDir, { recursive: true });
				fs.writeFileSync(cacheBin, buf);
				fs.writeFileSync(
					cacheMeta,
					JSON.stringify({ ext, src: String(src).slice(0, 400) }),
				);
			}

			const sha = sha256(buf);
			const short = sha.slice(0, 12);
			const prefix =
				a.kind === "icon" ? "icon-" : ext === "svg" ? "svg-" : "img-";
			const file = prefix + short + "." + ext;
			const abs = path.join(this.dir, file);
			if (!fs.existsSync(abs)) fs.writeFileSync(abs, buf);

			const entry = {
				file,
				kind: a.kind || "img",
				bytes: buf.length,
				sha,
				src: String(src).slice(0, 400),
				alt: a.alt || "",
				usedBy: new Set(),
			};
			this.byKey.set(id, entry);
			// a second key (content sha) so the same bytes under a different source collapse too
			if (!this.byKey.has(sha)) this.byKey.set(sha, entry);
			return entry;
		} catch (e) {
			this.log("asset failed: " + e.message);
			return null;
		}
	}

	/** Map marker index -> path relative to a file in `baseDir`. */
	async addAll(assets, baseDir, seenIds, concurrency = ASSET_CONCURRENCY) {
		const out = new Map();
		const todo = [];
		// resolve cache hits first, so the pool only carries real fetches
		for (const a of assets || []) {
			const id = a.id || null;
			if (id && seenIds && seenIds.has(id)) {
				const hit = this.byKey.get(id);
				if (hit) {
					out.set(
						a.i,
						path.relative(baseDir, path.join(this.dir, hit.file)),
					);
					continue;
				}
			}
			todo.push(a);
		}
		// assets are independent network fetches: run them through a bounded pool
		// instead of one at a time, which is where most of the wall clock went
		// two messages can reference the same asset: share one in-flight fetch
		// instead of racing two downloads for the same bytes
		const inflight = new Map();
		const keyOf = (a) => a.id || a.sha || a.src || null;
		const entries = await pool(todo, concurrency, (a) => {
			const k = keyOf(a);
			if (k && inflight.has(k)) return inflight.get(k);
			const p = this.add(a);
			if (k) inflight.set(k, p);
			return p;
		});
		for (let k = 0; k < todo.length; k++) {
			const a = todo[k];
			const entry = entries[k];
			if (!entry) continue;
			if (a.id && seenIds) seenIds.add(a.id);
			out.set(
				a.i,
				path.relative(baseDir, path.join(this.dir, entry.file)),
			);
		}
		return out;
	}

	use(entry, where) {
		if (entry && entry.usedBy) entry.usedBy.add(where);
	}

	/** Record that `where` references `rel` (a path relative to the markdown file). */
	markUsedByRel(rel, where) {
		if (!rel) return;
		const file = path.basename(rel);
		for (const e of this.byKey.values()) {
			if (e.file === file) {
				e.usedBy.add(where);
				return;
			}
		}
	}

	get unique() {
		const seen = new Set();
		let bytes = 0;
		for (const e of this.byKey.values()) {
			if (seen.has(e.file)) continue;
			seen.add(e.file);
			bytes += e.bytes;
		}
		return { files: seen.size, bytes };
	}

	writeManifest() {
		const seen = new Set();
		const rows = [];
		for (const e of this.byKey.values()) {
			if (seen.has(e.file)) continue;
			seen.add(e.file);
			rows.push({
				file: e.file,
				kind: e.kind,
				bytes: e.bytes,
				sha256: e.sha,
				alt: e.alt,
				src: e.src,
				usedBy: [...(e.usedBy || [])].sort(),
			});
		}
		rows.sort((x, y) => x.file.localeCompare(y.file));
		fs.writeFileSync(
			path.join(this.dir, "manifest.json"),
			JSON.stringify(rows, null, 2),
		);
		return rows;
	}
}

/** Replace ⟦A:n⟧ markers with markdown image links (unknown markers are dropped). */
export function inlineAssets(text, map) {
	const src = String(text || "");
	const hits = scanMarkers(src);
	if (!hits.length) return src;
	let out = "";
	let at = 0;
	for (const h of hits) {
		out += src.slice(at, h.start);
		const rel = map.get(h.index);
		if (rel) {
			out += "![](" + rel + ")";
			// a marker wedged against a word would weld the link to it
			if (isAlnum(src.charAt(h.end))) out += " ";
		}
		at = h.end;
	}
	return out + src.slice(at);
}

export function countMarkers(text) {
	return scanMarkers(String(text || "")).length;
}

/** Characters a data: image media type may carry (`[a-zA-Z0-9.+-]`). */
const isMimeChar = (c) => isAlnum(c) || c === "." || c === "+" || c === "-";

/** Image extensions the URL branch accepted, in the order the pattern tried them. */
const IMG_EXTS = ["png", "jpeg", "jpg", "gif", "webp", "svg", "avif"];

/**
 * `data:image/<type>[;charset=...][;base64],<data>)` at `k`. Returns the index
 * past the closing `)` or -1. The optional segments are greedy, as before: a
 * `;charset=` that starts but does not fit cannot be skipped either, because
 * what follows it would still have to begin with `,`.
 */
function dataImageAt(s, k) {
	if (!s.startsWith("data:image/", k)) return -1;
	let p = k + 11;
	const typeFrom = p;
	while (p < s.length && isMimeChar(s[p])) p++;
	if (p === typeFrom) return -1;
	if (s.startsWith(";charset=", p)) {
		let q = p + 9;
		const from = q;
		while (q < s.length && s[q] !== "," && s[q] !== ";") q++;
		if (q > from) p = q;
	}
	if (s.startsWith(";base64", p)) p += 7;
	if (s[p] !== ",") return -1;
	p++;
	const from = p;
	while (p < s.length && s[p] !== ")" && !isWs(s[p])) p++;
	if (p === from || s[p] !== ")") return -1;
	return p + 1;
}

/**
 * `http(s)://...<ext>[?query])` at `k`. Returns the index past the closing `)` or
 * -1. The body was a greedy run of non-`)`/non-space characters that had to end
 * at a `)`, so the pattern backtracked to the LAST dot whose extension finishes
 * at that `)` (or is followed by `?`) - a dot inside the query string wins.
 */
function httpImageAt(s, k) {
	let runFrom;
	if (s.startsWith("http://", k)) runFrom = k + 7;
	else if (s.startsWith("https://", k)) runFrom = k + 8;
	else return -1;
	let end = runFrom;
	while (end < s.length && s[end] !== ")" && !isWs(s[end])) end++;
	if (end === runFrom || s[end] !== ")") return -1;
	for (let q = end - 1; q > runFrom; q--) {
		if (s[q] !== ".") continue;
		for (const ext of IMG_EXTS) {
			const stop = q + 1 + ext.length;
			if (stop > end) continue;
			if (s.slice(q + 1, stop) !== ext) continue;
			if (stop === end || s[stop] === "?") return end + 1;
		}
	}
	return -1;
}

/** `![alt](src)` at `i` where src is an image, or null. */
function payloadImageAt(s, i) {
	if (s[i] !== "!" || s[i + 1] !== "[") return null;
	let j = i + 2;
	while (j < s.length && s[j] !== "]") j++;
	if (j >= s.length || s[j + 1] !== "(") return null;
	const alt = s.slice(i + 2, j);
	const from = j + 2;
	// the data: branch is tried first, exactly as the alternation ordered them
	let end = dataImageAt(s, from);
	if (end < 0) end = httpImageAt(s, from);
	if (end < 0) return null;
	return { alt, src: s.slice(from, end - 1), raw: s.slice(i, end) };
}

/** Every payload image in `src`, left to right. */
function scanPayloadImages(src) {
	const out = [];
	let i = 0;
	while (i < src.length) {
		const at = src.indexOf("!", i);
		if (at < 0) return out;
		const hit = payloadImageAt(src, at);
		if (hit) {
			out.push(hit);
			i = at + hit.raw.length;
			continue;
		}
		i = at + 1;
	}
	return out;
}

/** Images that exist only in the payload markdown (the DOM renders them as components). */
export async function savePayloadImages(text, store, baseDir) {
	const src = String(text || "");
	const found = scanPayloadImages(src);
	if (!found.length) return { text: src, saved: 0 };

	let saved = 0;
	let out = src;
	for (const f of found) {
		const entry = await store.add({
			kind: "payload",
			src: f.src,
			alt: f.alt,
			w: 0,
			h: 0,
		});
		if (!entry) continue;
		saved++;
		out = out
			.split(f.raw)
			.join(
				"![" +
					f.alt +
					"](" +
					path.relative(baseDir, path.join(store.dir, entry.file)) +
					")",
			);
	}
	return { text: out, saved };
}
