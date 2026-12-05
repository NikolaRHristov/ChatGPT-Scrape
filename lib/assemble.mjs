// Assembly orchestrator: payload spine + DOM observations -> one conversation tree.
//
//   conversations/<slug>/
//     conversation.json  index.json  thread.md
//     assets/            one content-addressed copy of every image/svg/icon + manifest.json
//     exchanges/NNN-.../   prompt.md  prompt.source.md  answer.md  answer.source.md  steps.md
//     messages/          flat, deduplicated per-message files
//
// The tree is built in a sibling `.building` directory and swapped in only after
// it is proven complete, so a failed run can never delete a good archive.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
	AssetStore,
	countMarkers,
	inlineAssets,
	savePayloadImages,
} from "./asset-store.mjs";
import {
	answerNodes,
	buildExchanges,
	normText,
	slugify,
} from "./exchanges.mjs";
import { fenceCodeBlocks, tidyRendered } from "./fences.mjs";
import { htmlToMarkdown } from "./html2md.mjs";
import { collectLinks, linksMarkdown } from "./links.mjs";
import { cleanPayload } from "./payload.mjs";
import { createBus, createQueue } from "./pipe.mjs";
import { stableJson } from "./stable.mjs";
import {
	buildThread,
	collapseRuns,
	fenceFor,
	langFor,
	splitToolText,
	stripLineNumbers,
} from "./thread.mjs";

const argOf = (name) => {
	const i = process.argv.indexOf("--" + name);
	return i >= 0 ? process.argv[i + 1] || "" : "";
};

const sha1 = (s) => crypto.createHash("sha1").update(s).digest("hex");

/**
 * Point every `](assets/...` at the exchange's own assets folder. The needle is a
 * literal, so a split/join is the whole rule - no pattern grammar involved.
 */
const rebaseAssets = (text, prefix) =>
	text.split("](assets/").join("](" + prefix + "/assets/");

export async function assembleConversation({
	out,
	spine,
	observations,
	url,
	convId,
}) {
	const slug =
		convId.slice(0, 8) + "-" + slugify(spine.title || "conversation");
	const finalRoot = path.join(out, "conversations", slug);
	const root = path.join(out, "conversations", "." + slug + ".building");
	const exchangesDir = path.join(root, "exchanges");
	const messagesDir = path.join(root, "messages");

	fs.rmSync(root, { recursive: true, force: true });
	for (const d of [root, exchangesDir, messagesDir])
		fs.mkdirSync(d, { recursive: true });

	const skipped = [];
	const store = new AssetStore({
		conversationRoot: root,
		cacheDir: path.join(out, "cache", "assets"),
		log: (m) => skipped.push(m),
	});

	// ---- payload index ----
	const idxById = new Map();
	spine.messages.forEach((m, i) => {
		if (m.messageId && !idxById.has(m.messageId))
			idxById.set(m.messageId, i);
	});
	const byRole = { user: [], assistant: [] };
	spine.messages.forEach((m, i) => {
		if (byRole[m.role]) byRole[m.role].push({ i, n: normText(m.text) });
	});

	// ---- dedupe + match the DOM observations ----
	const seenKeys = new Set();
	const byIndex = new Map();
	const dedupe = { byKey: 0, byPayloadIndex: 0, byText: 0 };
	const unmatched = [];
	const usedUser = new Set();

	for (const r of observations) {
		if (seenKeys.has(r.key)) {
			dedupe.byKey++;
			continue;
		}
		seenKeys.add(r.key);

		let i = null;
		let how = "none";
		if (r.msgId && idxById.has(r.msgId)) {
			i = idxById.get(r.msgId);
			how = "id";
		} else {
			const head = normText(r.text).slice(0, 60);
			if (head.length >= 16) {
				for (const c of byRole[r.role] || []) {
					if (r.role === "user" && usedUser.has(c.i)) continue;
					if (
						c.n.startsWith(head) ||
						c.n.slice(0, 60) === head ||
						c.n.includes(head)
					) {
						i = c.i;
						how = "fingerprint";
						if (r.role === "user") usedUser.add(c.i);
						break;
					}
				}
			}
		}
		if (i === null) {
			unmatched.push(r);
			continue;
		}
		const prev = byIndex.get(i);
		if (prev) {
			dedupe.byPayloadIndex++;
			if (r.text.length > prev.text.length)
				byIndex.set(i, { ...prev, ...r, idx: i, how });
		} else {
			byIndex.set(i, { ...r, idx: i, how });
		}
	}

	// a shorter capture of an already-matched message is a partial duplicate
	const matchedByRole = { user: [], assistant: [] };
	for (const r of byIndex.values())
		if (matchedByRole[r.role]) matchedByRole[r.role].push(normText(r.text));
	for (let k = unmatched.length - 1; k >= 0; k--) {
		const u = unmatched[k];
		const head = normText(u.text).slice(0, 120);
		const pool = matchedByRole[u.role] || [];
		if (
			head.length >= 40 &&
			pool.some(
				(t) => t.startsWith(head) || head.startsWith(t.slice(0, 120)),
			)
		) {
			dedupe.byText++;
			unmatched.splice(k, 1);
		}
	}

	// ---- exchanges ----
	const exchanges = buildExchanges(spine);
	const index = {
		conversationId: convId,
		url,
		title: spine.title,
		slug,
		createTime: spine.createTime,
		updateTime: spine.updateTime,
		model: spine.defaultModelSlug,
		counts: {
			payloadNodes: spine.messages.length,
			payloadRendered: spine.messages.filter((m) => m.rendered).length,
			captured: byIndex.size,
			unmatched: unmatched.length,
			exchanges: exchanges.length,
			assets: 0,
		},
		dedupe,
		exchanges: [],
		messages: [],
	};

	const writeMsg = (dir, name, fm, body) => {
		const p = path.join(dir, name);
		const head = Object.entries(fm)
			.map(([k, v]) => `${k}: ${v}`)
			.join("\n");
		fs.writeFileSync(p, `---\n${head}\n---\n\n${body}\n`);
		return p;
	};

	const payloadMd = new Map(); // payload index -> payload text with local image links (root-relative)
	const usedText = new Set();
	const seenIds = new Set(); // gather-stage ids already handed to the store
	let assetMarkers = 0;

	// A tool message is machine output wrapped in the page's chrome; the message
	// file is the raw record, so it keeps every byte but drops the framing and the
	// viewport line numbers, and unwraps the JSON envelope when it is one.
	const messageText = (m) => {
		if (m.role !== "tool") return fenceCodeBlocks(m.text.trim());
		const { meta, body } = splitToolText(m.text);
		const cleaned = stripLineNumbers(body).trim();
		let title = "";
		let code = cleaned;
		let lang = "text";
		let parsed = null;
		if (cleaned.startsWith("{") || cleaned.startsWith("[")) {
			try {
				parsed = JSON.parse(cleaned);
			} catch {
				parsed = null;
			}
		}
		if (
			parsed &&
			typeof parsed === "object" &&
			typeof parsed.content === "string"
		) {
			title = parsed.display_title || "";
			code = parsed.content;
			lang = langFor(title || parsed.display_url || "");
			const inner = code.trim();
			if (
				lang === "text" &&
				(inner.startsWith("{") || inner.startsWith("["))
			) {
				try {
					code = JSON.stringify(JSON.parse(inner), null, 2);
					lang = "json";
				} catch {
					/* not JSON: keep it as it came */
				}
			}
		} else if (parsed) {
			code = JSON.stringify(parsed, null, 2);
			lang = "json";
		}
		const head = [];
		if (title) head.push(`**${title}**`);
		if (parsed && parsed.display_url) head.push(parsed.display_url);
		if (parsed && parsed.sha)
			head.push("sha `" + String(parsed.sha).slice(0, 12) + "`");
		if (meta.length) head.push(meta.join(" · "));
		const fence = fenceFor(code);
		return (
			(head.length ? head.join(" · ") + "\n\n" : "") +
			fence +
			lang +
			"\n" +
			code +
			"\n" +
			fence
		);
	};

	const pushMessage = (m, i, cap, role) => {
		const key = role + "|" + sha1(normText(m.text));
		if (usedText.has(key)) {
			dedupe.byText++;
			return null;
		}
		usedText.add(key);
		const f = path.join(
			messagesDir,
			`${String(i).padStart(4, "0")}-${role}-${(m.messageId || "").slice(0, 8) || "noid"}.md`,
		);
		fs.writeFileSync(
			f,
			`---\npayload_index: ${i}\nmessage_id: ${m.messageId || ""}\nrole: ${role}\ncontent_type: ${m.contentType}\nchars: ${m.chars}\ncaptured_chars: ${cap ? cap.text.length : 0}\nmatch: ${cap ? cap.how : "none"}\n---\n\n${messageText(m)}\n`,
		);
		return path.relative(root, f);
	};

	// Parallel over exchanges, bounded by --parallel (default 4). The asset store is
	// shared mutable state, so every store mutation goes through one promise chain;
	// everything else - rendering, slugging, file writes per exchange - runs at once.
	const bus = createBus();
	const PARALLEL = Math.max(1, Math.min(16, Number(argOf("parallel")) || 4));
	const queue = createQueue({ concurrency: PARALLEL });
	let mutex = Promise.resolve();
	const serialize = (fn) => {
		const run = mutex.then(fn, fn);
		mutex = run.then(
			() => {},
			() => {},
		);
		return run;
	};
	const assetMarkersList = [];
	bus.emit("run:start", { exchanges: exchanges.length, parallel: PARALLEL });

	const renderExchange = async (ex) => {
		const userText = ex.user ? ex.user.m.text : "";
		const label = userText ? normText(userText).slice(0, 40) : "preamble";
		const exDir = path.join(
			exchangesDir,
			String(ex.index).padStart(3, "0") + "-" + slugify(label, 40),
		);
		fs.mkdirSync(exDir, { recursive: true });
		const where = path.basename(exDir);

		const finals = answerNodes(ex);
		const last = finals.length ? finals[finals.length - 1] : null;
		const answerText = finals
			.map((n) => n.m.text.trim())
			.join("\n\n---\n\n");
		const answerChars = finals.reduce((a, n) => a + n.m.chars, 0);
		const answerCapturedChars = finals.reduce(
			(a, n) => a + (byIndex.get(n.i) ? byIndex.get(n.i).text.length : 0),
			0,
		);

		let promptFile = null;
		let promptAssets = 0;
		if (ex.user) {
			const cap = byIndex.get(ex.user.i);
			let body = ex.user.m.text.trim();
			if (cap && cap.text) {
				const map = await serialize(() =>
					store.addAll(cap.assets || [], exDir, seenIds),
				);
				for (const rel of map.values()) store.markUsedByRel(rel, where);
				promptAssets = map.size;
				assetMarkersList.push(countMarkers(cap.text));
				body = inlineAssets(cap.text, map).trim() || body;
			}
			promptFile = writeMsg(
				exDir,
				"prompt.md",
				{
					payload_index: ex.user.i,
					message_id: ex.user.m.messageId || "",
					role: "user",
					chars: ex.user.m.chars,
					captured_chars: cap ? cap.text.length : 0,
					assets: promptAssets,
					match: cap ? cap.how : "none",
				},
				body,
			);
			if (cap && cap.text) {
				const pi = await serialize(() =>
					savePayloadImages(
						cleanPayload(ex.user.m.text),
						store,
						exDir,
					),
				);
				const prefix = path.relative(root, exDir);
				payloadMd.set(ex.user.i, rebaseAssets(pi.text, prefix));
				fs.writeFileSync(
					path.join(exDir, "prompt.source.md"),
					pi.text.trim() + "\n",
				);
			}
		}

		let answerFile = null;
		let htmlFile = null;
		let answerAssets = 0;
		if (last) {
			const capNode =
				[...finals].reverse().find((n) => byIndex.get(n.i)) || null;
			const cap = capNode ? byIndex.get(capNode.i) : byIndex.get(last.i);

			let body = answerText;
			const renderedParts = [];
			for (const n of finals) {
				const c = byIndex.get(n.i);
				if (!c || !c.text) continue;
				const map = await store.addAll(c.assets || [], exDir, seenIds);
				for (const rel of map.values()) store.markUsedByRel(rel, where);
				answerAssets += map.size;
				assetMarkers += countMarkers(c.text);
				// the answer body is serialised from its DOM when the capture kept one
				const source =
					c.html && c.html.trim() ? htmlToMarkdown(c.html) : c.text;
				renderedParts.push(inlineAssets(source, map).trim());
			}
			if (renderedParts.length)
				body =
					renderedParts.filter(Boolean).join("\n\n---\n\n") || body;

			// the turn's activity disclosure ("Worked for 2m 23s") - captured from the
			// turn, not the answer body - goes above the answer as a collapsible block
			const acts = (cap && cap.activity ? cap.activity : []).filter(
				(a) => a && a.text && a.text.trim(),
			);
			if (acts.length) {
				const blocks = acts.map(
					(a) =>
						"<details>\n<summary>" +
						(a.label || "Activity") +
						"</summary>\n\n" +
						a.text.trim() +
						"\n\n</details>",
				);
				body = blocks.join("\n\n") + "\n\n" + body;
			}

			// widget output arrives as flattened chrome (headings around single glyphs,
			// bold split mid-value); tidy it before it becomes markdown
			body = tidyRendered(body);

			answerFile = writeMsg(
				exDir,
				"answer.md",
				{
					payload_index: finals.map((n) => n.i).join(","),
					message_id: finals
						.map((n) => n.m.messageId || "")
						.join(","),
					role: "assistant",
					nodes: finals.length,
					chars: answerChars,
					captured_chars: answerCapturedChars,
					assets: answerAssets,
					activity:
						cap && cap.activity
							? cap.activity.filter(
									(a) => a && a.text && a.text.trim(),
								).length
							: 0,
					match: finals
						.map((n) =>
							byIndex.get(n.i) ? byIndex.get(n.i).how : "none",
						)
						.join(","),
				},
				body,
			);
			if (renderedParts.length) {
				const pi = await serialize(() =>
					savePayloadImages(cleanPayload(answerText), store, exDir),
				);
				const prefix = path.relative(root, exDir);
				for (const n of finals)
					payloadMd.set(n.i, rebaseAssets(pi.text, prefix));
				fs.writeFileSync(
					path.join(exDir, "answer.source.md"),
					tidyRendered(fenceCodeBlocks(pi.text.trim())) + "\n",
				);
			}
			if (cap && cap.html) {
				htmlFile = path.join(exDir, "answer.html");
				fs.writeFileSync(htmlFile, cap.html);
			}
		}

		const steps = ex.nodes.filter(
			(n) => n.m.text.trim().length && (!last || n.i !== last.i),
		);
		if (steps.length) {
			const entries = collapseRuns(
				steps.map((n) => ({
					node: n,
					text: n.m.text,
					kind:
						n.m.contentType === "text"
							? n.m.role
							: `${n.m.role}/${n.m.contentType}`,
				})),
			);
			const body = entries
				.map((e) => {
					const n = e.node;
					const clean = cleanPayload(e.text).trim();
					// tool results are raw fetched pages (HTML and all): keep the bytes, but
					// fence them so the markup stays inert in the markdown
					const block =
						n.m.role === "tool"
							? "```text\n" + clean + "\n```"
							: fenceCodeBlocks(clean);
					const rep = e.count > 1 ? ` ×${e.count}` : "";
					return `### [${n.i}] ${e.kind} - ${n.m.chars} chars${rep}\n\n${block}${e.count > 1 ? "\n\n*[repeated " + e.count + " times]*" : ""}`;
				})
				.join("\n\n---\n\n");
			writeMsg(
				exDir,
				"steps.md",
				{
					nodes: steps.length,
					collapsed: entries.length,
					chars: steps.reduce((a, n) => a + n.m.chars, 0),
				},
				body,
			);
		}

		index.exchanges.push({
			index: ex.index,
			dir: path.relative(root, exDir),
			user: ex.user
				? {
						payloadIndex: ex.user.i,
						messageId: ex.user.m.messageId || "",
						chars: ex.user.m.chars,
						file: promptFile && path.relative(root, promptFile),
					}
				: null,
			answer: last
				? {
						payloadIndex: finals.map((n) => n.i),
						messageId: finals.map((n) => n.m.messageId || ""),
						chars: answerChars,
						capturedChars: answerCapturedChars,
						file: answerFile && path.relative(root, answerFile),
						html: htmlFile && path.relative(root, htmlFile),
						captured: answerCapturedChars > 0,
					}
				: null,
			assets: answerAssets + promptAssets,
			steps: steps.length,
			nodes: ex.nodes.length,
			capturedNodes: ex.nodes.filter((n) => byIndex.has(n.i)).length,
		});

		if (ex.user) {
			const rel = pushMessage(
				ex.user.m,
				ex.user.i,
				byIndex.get(ex.user.i),
				"user",
			);
			if (rel)
				index.messages.push({
					payloadIndex: ex.user.i,
					role: "user",
					file: rel,
				});
		}
		for (const n of ex.nodes) {
			if (!n.m.text.trim().length) continue;
			const rel = pushMessage(n.m, n.i, byIndex.get(n.i), n.m.role);
			if (rel)
				index.messages.push({
					payloadIndex: n.i,
					role: n.m.role,
					file: rel,
				});
		}
	};

	await queue.run(exchanges, renderExchange);
	assetMarkers = assetMarkersList.reduce((a, b) => a + b, 0);
	bus.emit("run:done", { exchanges: exchanges.length, assetMarkers });

	// ---- transcript: rendered text where captured, payload text otherwise ----
	const threadMaps = new Map();
	for (const [i, cap] of byIndex) {
		if (!cap.assets || !cap.assets.length) continue;
		const m = await serialize(() =>
			store.addAll(cap.assets, root, seenIds),
		);
		for (const rel of m.values()) store.markUsedByRel(rel, "thread.md");
		threadMaps.set(i, m);
	}
	const render = (i, fallback) => {
		const cap = byIndex.get(i);
		// serialise the stored DOM: innerText flattens tables and drops fences
		if (cap && cap.html && cap.html.trim()) {
			const text = inlineAssets(
				htmlToMarkdown(cap.html),
				threadMaps.get(i) || new Map(),
			).trim();
			if (text) return { text: fenceCodeBlocks(text), src: "dom" };
		}
		if (cap && cap.text && cap.text.trim()) {
			const text = inlineAssets(
				cap.text,
				threadMaps.get(i) || new Map(),
			).trim();
			if (text) return { text: fenceCodeBlocks(text), src: "rendered" };
		}
		return {
			text: fenceCodeBlocks(
				(payloadMd.get(i) || cleanPayload(fallback)).trim(),
			),
			src: "payload",
		};
	};
	fs.writeFileSync(
		path.join(root, "thread.md"),
		buildThread({ spine, exchanges, url, convId, render }),
	);

	// ---- links + machine-readable export ----
	const { links, safeOnly } = collectLinks({ spine, byIndex });
	// `stable()` keeps arrays of objects in their given order, because for
	// messages that order is the conversation. A link list has no such order, so
	// it is sorted by url here.
	const byUrl = (a, b) => {
		const x = String(a && a.url ? a.url : a);
		const y = String(b && b.url ? b.url : b);
		return x < y ? -1 : x > y ? 1 : 0;
	};
	fs.writeFileSync(
		path.join(root, "links.json"),
		stableJson({
			conversationId: convId,
			links: [...links].sort(byUrl),
			safeOnly,
		}),
	);
	fs.writeFileSync(
		path.join(root, "links.md"),
		linksMarkdown({ links, safeOnly, convId }),
	);

	const jsonl = [];
	spine.messages.forEach((m, i) => {
		if (!m.text || !m.text.trim()) return;
		const cap = byIndex.get(i);
		const assets =
			cap && threadMaps.get(i)
				? [
						...new Set(
							[...threadMaps.get(i).values()].map((r) =>
								path.basename(r),
							),
						),
					]
				: [];
		const text =
			cap && cap.text && cap.text.trim()
				? inlineAssets(cap.text, threadMaps.get(i) || new Map())
				: cleanPayload(m.text);
		const msgLinks = links
			.filter((l) => l.messages.includes(i))
			.map((l) => l.url);
		jsonl.push(
			JSON.stringify({
				conversationId: convId,
				payloadIndex: i,
				messageId: m.messageId || "",
				role: m.role,
				contentType: m.contentType,
				chars: m.chars,
				captured: Boolean(cap && cap.text),
				text: text.trim(),
				assets,
				links: msgLinks,
			}),
		);
	});
	fs.writeFileSync(
		path.join(root, "messages.jsonl"),
		jsonl.join("\n") + "\n",
	);

	// ---- assets manifest + index ----
	const manifest = store.writeManifest();
	const unique = store.unique;
	index.counts.assets = manifest.length;
	index.assets = {
		unique: unique.files,
		bytes: unique.bytes,
		manifest: "assets/manifest.json",
	};
	index.links = {
		unique: links.length,
		hosts: new Set(links.map((l) => l.host)).size,
		safeOnly: safeOnly.length,
		files: ["links.json", "links.md"],
	};
	index.exports = { messages: "messages.jsonl", rows: jsonl.length };
	index.skippedAssets = skipped.slice(0, 200);

	fs.writeFileSync(path.join(root, "index.json"), stableJson(index));
	fs.writeFileSync(
		path.join(root, "conversation.json"),
		stableJson({
			id: convId,
			url,
			title: spine.title,
			slug,
			createTime: spine.createTime,
			updateTime: spine.updateTime,
			model: spine.defaultModelSlug,
			roles: spine.roles,
			counts: index.counts,
			dedupe,
			assets: index.assets,
			skippedAssets: index.skippedAssets,
			safeUrls: spine.safeUrls,
		}),
	);

	// A build with no captured DOM is not a thinner archive, it is the wrong one:
	// assembling without a capture rebuilds from the payload alone and drops every
	// rendered body, silently. Refuse it and keep the tree that still has them.
	if (index.counts.payloadRendered > 0 && index.counts.captured === 0)
		throw new Error(
			"blocker: no captured DOM matched this conversation (" +
				index.counts.payloadRendered +
				" rendered messages, 0 observations) - run capture first; keeping the previous tree",
		);
	// A partial set is Degraded, not complete: name the exchanges with no body so
	// the caller can report it instead of shipping a thinner archive.
	const noBody = index.exchanges
		.filter((e) => !(e.answer && e.answer.captured))
		.map((e) => e.index);
	if (noBody.length) {
		index.degraded = { exchanges: noBody };
		// index.json was written before this check; rewrite it so the flag is on disk.
		fs.writeFileSync(path.join(root, "index.json"), stableJson(index));
	}

	// ---- swap, only after proving the build is complete ----
	for (const need of ["index.json", "thread.md", "conversation.json"]) {
		if (!fs.existsSync(path.join(root, need)))
			throw new Error(
				"blocker: build incomplete (" +
					root +
					"), keeping the previous tree",
			);
	}
	fs.rmSync(finalRoot, { recursive: true, force: true });
	fs.renameSync(root, finalRoot);

	return {
		root: path.relative(out, finalRoot),
		exchanges: exchanges.length,
		degraded: noBody.length ? { exchanges: noBody } : null,
		captured: byIndex.size,
		unmatched: unmatched.length,
		dedupe,
		assets: manifest.length,
		assetMarkers,
		skipped: skipped.length,
		files: index.messages.length,
	};
}
