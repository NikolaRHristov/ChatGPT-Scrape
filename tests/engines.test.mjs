import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Cdp, listTabs, sleep } from "../lib/cdp.mjs";
import { NodeRailEngine } from "../lib/engines/rail.mjs";
import { makeObservationStore, readJournal } from "../lib/engines/store.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const msg = (id, role, text, rendered = true) => ({
	messageId: id,
	role,
	text,
	rendered,
});
const spine = {
	messages: [
		msg("u1", "user", "Prompt"),
		msg("a1", "assistant", "Answer"),
		msg("t1", "tool", "", false),
		msg("u2", "user", "Next"),
		msg("a2", "assistant", "Other"),
	],
};

test("append-only journal retains revisions, HTML/assets and recovers a torn tail", async (t) => {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "engines-journal-"));
	t.after(() => fs.rm(dir, { recursive: true, force: true }));
	const file = path.join(dir, "obs.jsonl");
	const st = makeObservationStore({ file });
	assert.equal(
		st.absorbDetailed([
			{
				key: "a",
				text: "ab",
				html: "<b>ab</b>",
				assets: [{ i: 0, id: "z", data: "abc" }],
			},
		]).inserted,
		1,
	);
	assert.equal(
		st.absorbDetailed([
			{ key: "a", text: "cd", assets: [{ i: 0, id: "z" }] },
		]).updated,
		1,
	);
	assert.equal(st.store.get("a").text, "cd");
	assert.equal(st.store.get("a").assets[0].data, "abc");
	assert.equal(
		st.absorbDetailed([{ key: "a", text: "cd" }]).changedRecords.length,
		0,
	);
	await fs.appendFile(file, '{"key":');
	const resumed = makeObservationStore({ file });
	assert.equal(resumed.size, 1);
	resumed.absorb([{ key: "b", text: "next" }]);
	assert.equal(readJournal(file).length, 2);
	resumed.compact();
	assert.equal(
		(await fs.readFile(file, "utf8")).trim().split("\n").length,
		2,
	);
});
test("rail matches exact identity, never paints payload availability as captured", () => {
	const rail = new NodeRailEngine(null, spine);
	assert.deepEqual(
		rail.bands.map((b) => b.state),
		[1, 1, 0, 1, 1],
	);
	rail.ingest(
		[
			{ key: "k1", msgId: "a1", role: "assistant", text: "Answer" },
			{ key: "k2", role: "user", text: "Prompt" },
			{ key: "k3", role: "assistant", text: "Other" },
		],
		3,
	);
	assert.equal(rail.stats.captured, 2);
	assert.equal(rail.stats.unmatched, 1);
	assert.deepEqual(
		[...rail.dirty],
		[
			[1, 3],
			[0, 3],
		],
	);
});
test(
	"real Chromium: four engines, ack replay, revision deltas, local rail, recovery",
	{ timeout: 30000 },
	async (t) => {
		const dir = await fs.mkdtemp(
			path.join(os.tmpdir(), "engines-browser-"),
		);
		t.after(() => fs.rm(dir, { recursive: true, force: true }));
		await fs.cp(path.join(root, "lib"), path.join(dir, "lib"), {
			recursive: true,
		});
		await fs.cp(path.join(root, "page"), path.join(dir, "page"), {
			recursive: true,
		});
		await fs.copyFile(
			path.join(root, "tests/agent.fixture.js"),
			path.join(dir, "page/agent.js"),
		);
		const { NodeChatEngine } = await import(
			pathToFileURL(path.join(dir, "lib/engines/chat.mjs"))
		);
		const browser = spawn(
			process.env.CHROMIUM || "chromium",
			[
				"--headless",
				"--no-sandbox",
				"--disable-dev-shm-usage",
				"--no-proxy-server",
				"--remote-debugging-port=0",
				`--user-data-dir=${path.join(dir, "profile")}`,
				"about:blank",
			],
			{ stdio: "ignore" },
		);
		t.after(() => browser.kill());
		let port;
		for (let i = 0; i < 100 && !port; i++) {
			try {
				port = (
					await fs.readFile(
						path.join(dir, "profile/DevToolsActivePort"),
						"utf8",
					)
				).split("\n")[0];
			} catch {
				await sleep(100);
			}
		}
		assert.ok(port, "Chromium launched");
		const endpoint = `http://127.0.0.1:${port}`;
		let target;
		for (let i = 0; i < 100 && !target; i++) {
			target = (await listTabs(endpoint)).find(
				(t) => t.type === "page" && t.url === "about:blank",
			);
			if (!target) await sleep(100);
		}
		assert.ok(target);
		const cdp = await Cdp.attach(target);
		t.after(() => cdp.close());
		await cdp.eval(
			'new Promise(r=>document.readyState==="complete"?r():addEventListener("load",r,{once:true}))',
		);
		await cdp.eval(
			`document.body.innerHTML='<div class="thread-scroll-container" style="height:600px;overflow:auto"><div style="height:12000px"><div data-message-id="a1" style="margin-top:1000px">Answer</div></div></div>'; void 0`,
		);
		const chat = new NodeChatEngine(cdp, {
			file: path.join(dir, "observations.jsonl"),
		});
		await chat.install();
		const rail = new NodeRailEngine(cdp, {
			messages: Array.from({ length: 3572 }, (_, i) =>
				msg("m" + i, i % 100 === 0 ? "user" : "assistant", "x" + i),
			),
		});
		chat.store.subscribe((delta) =>
			rail.ingest(delta.changedRecords, chat.store.size),
		);
		await rail.install();
		assert.equal((await rail.info()).bands, 3572);
		assert.equal((await rail.info()).states[1], 3572);
		await cdp.eval(
			`window.__fixture.setRecords([{key:'a',role:'assistant',msgId:'m1',text:'ab'}])`,
		);
		const packet = await cdp.eval("window.__scChatV2.pull()");
		const replay = await cdp.eval("window.__scChatV2.pull()");
		assert.deepEqual(packet, replay);
		assert.equal((await chat.harvestOnce()).inserted, 1);
		await rail.flush();
		assert.equal((await rail.info()).states[3], 1);
		const conflicting = await cdp.eval(
			`window.__scRailV2.patch({epoch:${JSON.stringify(rail.epoch)},base:0,revision:1,changes:[[4,3]]})`,
		);
		assert.equal(conflicting.ok, false);
		assert.equal((await chat.harvestOnce()).changedRecords.length, 0);
		await cdp.eval(
			`window.__fixture.setRecords([{key:'a',role:'assistant',msgId:'m1',text:'cd'}])`,
		);
		assert.equal((await chat.harvestOnce()).updated, 1);
		assert.equal(
			readJournal(path.join(dir, "observations.jsonl"))[0].text,
			"cd",
		);
		const before = await rail.info();
		await cdp.eval(
			'document.querySelector(".thread-scroll-container").scrollTop=9000; void 0',
		);
		await sleep(150);
		const after = await rail.info();
		assert.notEqual(before.markerTransform, after.markerTransform);
		assert.equal(before.revision, after.revision);
		// Corrupt the receiver revision; next delta must reset the authoritative model.
		const rejected = await cdp.eval(
			`window.__scRailV2.patch({epoch:${JSON.stringify(rail.epoch)},base:999,revision:1000,changes:[[2,3]]})`,
		);
		assert.equal(rejected.ok, false);
		await cdp.eval(
			`window.__scRailV2.reset({epoch:'foreign',revision:0,bands:[],stats:{}})`,
		);
		rail.markQueued([2]);
		await rail.flush();
		const recovered = await rail.info();
		assert.equal(recovered.bands, 3572);
		assert.equal(recovered.states[2], 1);
		await chat.flushAck();
	},
);
