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

/** Assets in flight at once: network-bound, so a handful beats one-at-a-time. */
const ASSET_CONCURRENCY = Number(process.env.SC_ASSET_CONCURRENCY) || 6;

const MARK = /\u27e6A:(\d+)\u27e7/g;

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

export function extFromUrl(url) {
	const m = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)(?:[?#]|$)/i.exec(
		url || "",
	);
	return m ? m[1].toLowerCase().replace("jpeg", "jpg") : "";
}

// data:<mediatype>[;param=value]*[;base64],<data> - a MIME parameter such as
// ;charset=utf-8 sits between the type and the comma, so split on the FIRST
// comma and read the metadata segments.
export function decodeDataUri(src) {
	const m = /^data:([^,]*),([\s\S]*)$/.exec(src);
	if (!m) return null;
	const meta = m[1].split(";").map((x) => x.trim());
	const mime = (meta[0] || "").toLowerCase();
	const isB64 = meta.some((x) => x.toLowerCase() === "base64");
	const ext =
		MIME_EXT[mime] ||
		(mime.startsWith("image/")
			? mime.slice(6).replace(/\+.*$/, "")
			: "bin");
	let buf;
	try {
		buf = isB64
			? Buffer.from(m[2], "base64")
			: Buffer.from(decodeURIComponent(m[2]), "utf8");
	} catch {
		buf = Buffer.from(m[2], "utf8");
	}
	return { buf, ext: ext === "svg+xml" ? "svg" : ext };
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

// A standalone SVG needs an intrinsic size: these carry viewBox + width="100%"
// and no height, so an <img> gets a default box and the drawing crops to nothing.
export function normalizeSvg(text) {
	const s = String(text || "");
	const open = /<svg\b[^>]*>/i.exec(s);
	if (!open) return s;
	const tag = open[0];
	const vb = /viewBox="([^"]+)"/i.exec(tag);
	if (!vb) return s;
	const nums = vb[1]
		.trim()
		.split(/[\s,]+/)
		.map(Number);
	if (nums.length !== 4 || !(nums[2] > 0) || !(nums[3] > 0)) return s;
	let out = tag;
	const w = /\swidth="([^"]*)"/i.exec(out);
	const h = /\sheight="([^"]*)"/i.exec(out);
	const pct = (v) => !v || /%$/.test(v);
	if (pct(w && w[1]))
		out = w
			? out.replace(/\swidth="[^"]*"/i, ' width="' + nums[2] + '"')
			: out.replace(/<svg/i, '<svg width="' + nums[2] + '"');
	if (pct(h && h[1]))
		out = h
			? out.replace(/\sheight="[^"]*"/i, ' height="' + nums[3] + '"')
			: out.replace(/<svg/i, '<svg height="' + nums[3] + '"');
	if (!/preserveAspectRatio=/i.test(out))
		out = out.replace(/<svg/i, '<svg preserveAspectRatio="xMidYMid meet"');
	return s.replace(tag, out);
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
			} else if (/^https?:/i.test(src)) {
				const res = await fetch(src, {
					signal: AbortSignal.timeout(20000),
				});
				if (!res.ok) {
					this.log(
						"asset http " + res.status + " " + src.slice(0, 90),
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
	return src.replace(MARK, (m, n, offset) => {
		const rel = map.get(Number(n));
		if (!rel) return "";
		const next = src.charAt(offset + m.length);
		return "![](" + rel + ")" + (/[A-Za-z0-9]/.test(next) ? " " : "");
	});
}

export function countMarkers(text) {
	const m = String(text || "").match(MARK);
	return m ? m.length : 0;
}

const PAYLOAD_IMG =
	/!\[([^\]]*)\]\((data:image\/[a-zA-Z0-9.+-]+(?:;charset=[^,;]+)?(?:;base64)?,[^)\s]+|https?:\/\/[^)\s]+\.(?:png|jpe?g|gif|webp|svg|avif)(?:\?[^)\s]*)?)\)/g;

/** Images that exist only in the payload markdown (the DOM renders them as components). */
export async function savePayloadImages(text, store, baseDir) {
	const src = String(text || "");
	const found = [];
	let m;
	PAYLOAD_IMG.lastIndex = 0;
	while ((m = PAYLOAD_IMG.exec(src)))
		found.push({ alt: m[1], src: m[2], raw: m[0] });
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
