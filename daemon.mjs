#!/usr/bin/env node
// Four engines: Node owns durable capture + rail model; the page owns live capture + painting.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import { Cdp, listTabs, version } from "./lib/cdp.mjs";
import { NodeChatEngine } from "./lib/engines/chat.mjs";
import { NodeRailEngine } from "./lib/engines/rail.mjs";
import { words } from "./lib/scan.mjs";
import { archivedConversationIds, resolveFromArgv } from "./lib/target.mjs";
import { primeTop, walkDown } from "./lib/walk.mjs";

const OUT = path.dirname(fileURLToPath(import.meta.url)),
	ENDPOINT = process.env.CDP || "http://127.0.0.1:9222";
const say = (s) => process.stdout.write(s + "\n");
const log = (...a) => {
	const s = `[${new Date().toISOString()}] ${a.join(" ")}`;
	console.log(s);
	fs.appendFileSync(path.join(OUT, "daemon.log"), s + "\n");
};
const ctrl = new AbortController(),
	signal = ctrl.signal;
const [v, tabs] = await Promise.all([version(ENDPOINT), listTabs(ENDPOINT)]);
const { target, convId } = resolveFromArgv(
	tabs,
	process.argv,
	archivedConversationIds(path.join(OUT, "conversations")),
);
if (!target || !convId)
	throw Error("No matching conversation tab; pass --conv or --url");
let spine = JSON.parse(fs.readFileSync(path.join(OUT, "spine.json"), "utf8"));
if (spine.conversationId !== convId)
	throw Error(
		"spine.json belongs to a different conversation; run payload phase first",
	);
const cdp = await Cdp.attach(target);
const chat = new NodeChatEngine(cdp, {
		file: path.join(OUT, "observations.jsonl"),
	}),
	store = chat.store;
const rail = new NodeRailEngine(cdp, spine);
rail.ingest(store.list(), store.size);
await chat.install();
await chat.expect(rail.stats.expected, { signal });
await chat.sync(true, { signal });
await rail.install();
log("attached:", v.Browser, "|", target.url.slice(0, 100), "| four engines");
let chain = Promise.resolve(),
	watching = true,
	stop = false,
	wake = null,
	generation = 0;
const lock = (fn) => {
	const p = chain.then(fn, fn);
	chain = p.catch(() => {});
	return p;
};
function setWatching(on) {
	watching = on;
	if (wake) {
		wake();
		wake = null;
	}
}
async function flushRail() {
	try {
		await rail.flush();
	} catch (e) {
		log("rail delivery failed (retained for retry):", e.message);
	}
}
let railQueued = false;
function queueRail() {
	if (railQueued || stop) return;
	railQueued = true;
	setImmediate(() => {
		railQueued = false;
		void flushRail();
	});
}
store.subscribe((delta) => {
	rail.ingest(delta.changedRecords, store.size);
	queueRail();
});
async function harvestOnce(force = false) {
	const delta = force
		? await chat.harvestInto(store, true, true, { signal })
		: await chat.harvestOnce({ signal });
	if (delta.changedRecords.length)
		log(
			`capture: +${delta.inserted} revised=${delta.updated} keys=${store.size}`,
		);
	return delta;
}
async function watchLoop() {
	while (!stop) {
		const g = generation;
		try {
			if (!watching) {
				await new Promise((r) => (wake = r));
				continue;
			}
			await chat.waitCapture({ signal });
			if (stop || !watching || g !== generation) continue;
			await lock(() => (watching && !stop ? harvestOnce() : undefined));
		} catch (e) {
			if (stop || signal.aborted) break;
			if (g !== generation) continue;
			if (e.aborted || e.name === "AbortError") {
				setWatching(false);
				continue;
			}
			log("watch error:", e.message);
			await new Promise((r) => setTimeout(r, 300));
		}
	}
}
const commands = {
	async status() {
		const snap = await lock(() => chat.snapshot({ signal }));
		const r = await rail.info();
		say(
			JSON.stringify(
				{
					browser: v.Browser,
					conversation: convId,
					watching,
					chat: {
						keys: store.size,
						dupes: store.dupes,
						revision: store.revision,
						events: chat.seq,
						snapshot: snap,
					},
					rail: r,
				},
				null,
				2,
			),
		);
	},
	async watch(arg) {
		if (arg === "on" || arg === "off") {
			setWatching(arg === "on");
			await lock(() => chat.sync(watching, { signal }));
			if (watching) await lock(() => harvestOnce());
		}
		say("watch " + (watching ? "on" : "off"));
	},
	async harvest() {
		const d = await lock(() => harvestOnce(true));
		say(
			`harvested +${d.inserted}, revised ${d.updated}; keys=${store.size}`,
		);
	},
	async top() {
		await lock(() => primeTop(chat, { signal, log }));
		say("at top");
	},
	async capture() {
		say("capturing...");
		const expected =
			spine.messages.filter((m) => m.role === "user").length * 2;
		const r = await lock(() =>
			walkDown(chat, {
				signal,
				store,
				expected,
				log,
				onStep: ({ step, snap, delta }) => {
					if (step % 10 === 0)
						log(
							`step ${step} scroll=${snap.scrollTop}/${snap.scrollHeight} keys=${store.size} changed=${delta.changedRecords.length}`,
						);
				},
			}),
		);
		await flushRail();
		say(
			`capture done: steps=${r.step} keys=${store.size} dupes=${store.dupes}`,
		);
	},
	async assemble() {
		await lock(async () => {
			store.compact();
			await new Promise((resolve, reject) =>
				execFile(
					process.execPath,
					[
						path.join(OUT, "scrape.mjs"),
						"assemble",
						"--conv",
						convId,
					],
					{ cwd: OUT },
					(err, stdout, stderr) => {
						if (stdout) say(stdout.trim());
						if (err) reject(Error(err.message + " " + stderr));
						else resolve();
					},
				),
			);
		});
	},
	async expect(arg) {
		const n = Number(arg);
		if (!Number.isInteger(n) || n < 0 || !arg)
			return say("usage: expect N");
		await lock(async () => {
			await chat.expect(n, { signal });
			rail.setExpected(n);
			await flushRail();
		});
		say("expect " + n);
	},
	async hud(arg) {
		await lock(async () => {
			if (arg.startsWith("ids ")) {
				say(
					JSON.stringify(
						await chat.hudConfig(
							{ idMode: arg.slice(4).trim() },
							{ signal },
						),
					),
				);
				return;
			}
			for (const [prefix, key] of [
				["chars", "showChars"],
				["keys", "showKeys"],
				["deltas", "showDeltas"],
				["badges", "badges"],
			])
				if (arg.startsWith(prefix + " ")) {
					say(
						JSON.stringify(
							await chat.hudConfig(
								{ [key]: arg.endsWith("on") },
								{ signal },
							),
						),
					);
					return;
				}
			if (arg.startsWith("block ")) {
				const n = Number(arg.slice(6));
				if (!Number.isFinite(n)) throw Error("usage: hud block N");
				say(
					JSON.stringify(
						await chat.hudConfig({ blockH: n }, { signal }),
					),
				);
				return;
			}
			if (arg === "off") {
				await rail.show(false);
				await cdp.eval(
					"window.__sc.hudOff ? window.__sc.hudOff() : true",
				);
				say("hud off");
				return;
			}
			generation++;
			await chat.abort("reinstall").catch(() => {});
			await chat.install();
			await chat.expect(rail.stats.expected, { signal });
			await chat.sync(watching, { signal });
			rail.visible = true;
			await rail.install();
			say("hud on");
		});
	},
	async rail(arg) {
		if (arg === "refresh") {
			await lock(async () => {
				const next = JSON.parse(
					fs.readFileSync(path.join(OUT, "spine.json"), "utf8"),
				);
				if (next.conversationId !== convId)
					throw Error("spine belongs to a different conversation");
				const delta = rail.extendSpine(next);
				spine = next;
				rail.ingest(store.list(), store.size);
				await chat.expect(rail.stats.expected, { signal });
				await flushRail();
				say(JSON.stringify(delta));
			});
		} else if (arg === "sync") {
			await rail.install();
			say("rail resynchronized");
		} else if (arg === "on" || arg === "off") {
			await rail.show(arg === "on");
			say("rail " + arg);
		} else say(JSON.stringify(await rail.info(), null, 2));
	},
	async events(arg) {
		const n = Math.max(1, Math.min(40, Number(arg) || 10));
		await lock(() => chat.drain({ signal }));
		for (const e of chat.events.slice(-n))
			say(`${e.seq} ${e.type} ${JSON.stringify(e.data)}`);
	},
	async compact() {
		await lock(() => store.compact());
		say("journal compacted");
	},
	async abort() {
		setWatching(false);
		await chat.abort("repl");
		say("aborted; hud on re-arms, watch on resumes");
	},
	help() {
		say(
			"status | watch on/off | harvest | top | capture | assemble | expect N | hud on/off | hud ids tid/uid/key | hud chars/keys/deltas/badges on/off | hud block N | rail on/off/sync/refresh | events [N] | compact | abort | quit",
		);
	},
	async quit() {
		await shutdown();
	},
};
let closing = false;
async function shutdown() {
	if (closing) return;
	closing = true;
	stop = true;
	setWatching(false);
	ctrl.abort("shutdown");
	await chat.abort("shutdown").catch(() => {});
	await chain.catch(() => {});
	await chat.flushAck().catch(() => {});
	await flushRail();
	cdp.close();
	process.exitCode = 0;
	rl.close();
}
const rl = readline.createInterface({
	input: process.stdin,
	output: process.stdout,
	prompt: "scrape> ",
});
if (!process.argv.includes("--quiet"))
	say("Four-engine daemon attached. Type help.");
rl.prompt();
// Commands are serialized individually; watch lock is never held while waiting for events.
let commandChain = Promise.resolve();
rl.on("line", (line) => {
	// One command per line, split on whitespace. words() is the same split the
	// tokeniser uses, so an empty or blank line yields no command at all.
	const [cmd, ...args] = words(line);
	if (!cmd) {
		rl.prompt();
		return;
	}
	if (cmd === "abort" || cmd === "quit") {
		commands[cmd]().catch((e) => say("error: " + e.message));
		return;
	}
	commandChain = commandChain.then(async () => {
		try {
			if (commands[cmd]) await commands[cmd](args.join(" "));
			else say("unknown command: " + cmd);
		} catch (e) {
			say("error: " + e.message);
		} finally {
			if (!closing) rl.prompt();
		}
	});
});
rl.on("close", () => {
	shutdown().catch((e) => {
		console.error(e);
		cdp.close();
		process.exitCode = 1;
	});
});
process.on("SIGINT", () =>
	shutdown().catch((e) => {
		console.error(e);
		cdp.close();
		process.exitCode = 1;
	}),
);
watchLoop();
