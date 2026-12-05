import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { Cdp, listTabs, sleep } from "../lib/cdp.mjs";
import { NodeChatEngine } from "../lib/engines/chat.mjs";
import { NodeRailEngine } from "../lib/engines/rail.mjs";

const msg = (id, role, text, rendered = true) => ({
	messageId: id,
	role,
	text,
	rendered,
});
// assert.match wants a RegExp and this toolkit has none: these are substring
// checks, so assert the substring and print the haystack when it is missing.
const hasText = (text, part) =>
	assert.ok(
		String(text).includes(part),
		"expected " +
			JSON.stringify(part) +
			" in " +
			JSON.stringify(String(text)),
	);
async function browser(t) {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "production-agent-"));
	const p = spawn(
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
	t.after(async () => {
		p.kill();
		await new Promise((r) => p.once("exit", r)).catch(() => {});
		await fs.rm(dir, { recursive: true, force: true });
	});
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
	return { cdp, dir };
}
test(
	"production extraction: dirty turn deltas, assets/activity, event waits, rail, remount",
	{ timeout: 30000 },
	async (t) => {
		const { cdp, dir } = await browser(t);
		const html = `<div id="root"><div class="thread-scroll-container" style="height:500px;overflow:auto">
   <div data-virtualized-turn data-turn-key="first" id="t1"><div data-user-message-bubble data-message-id="u1"><p>Prompt</p></div><div><button data-turn-disclosure-button aria-expanded="false">Worked for 2s</button></div><div id="activity"></div><div data-final-response><div data-response-body data-dil-message-id="a1"><p id="answer">ab</p><p><a id="link" href="https://example.com/a">link</a></p><svg width="48" height="48" viewBox="0 0 48 48" fill="red"><rect width="48" height="48"/></svg></div></div></div>
   <div style="height:1400px"></div><div data-virtualized-turn id="t2"><div data-user-message-bubble>Next</div><div data-response-body data-dil-message-id="a2"><p>Other</p></div></div><div style="height:1800px"></div></div></div>`;
		await cdp.eval(
			`document.body.innerHTML=${JSON.stringify(html)};document.querySelector('[data-turn-disclosure-button]').onclick=e=>{e.target.setAttribute('aria-expanded','true');document.querySelector('#activity').textContent='Expanded details';};void 0`,
		);
		const chat = new NodeChatEngine(cdp, {
			file: path.join(dir, "obs.jsonl"),
		});
		await chat.install();
		const rail = new NodeRailEngine(cdp, {
			messages: [
				msg("u1", "user", "Prompt"),
				msg("a1", "assistant", "ab"),
				msg("u2", "user", "Next"),
				msg("a2", "assistant", "Other"),
				...Array.from({ length: 3568 }, (_, i) =>
					msg("m" + i, "tool", "", false),
				),
			],
		});
		chat.store.subscribe((delta) =>
			rail.ingest(delta.changedRecords, chat.store.size),
		);
		await rail.install();
		await chat.idle(3);
		await sleep(50);
		assert.equal((await rail.info()).queuedLive, 3); // exact IDs from the dirty mounted turns
		const first = await chat.harvestInto(chat.store, true, false, {
			expand: true,
		});
		assert.equal(first.inserted, 4);
		await rail.flush();
		await chat.flushAck();
		const a = chat.store.store.get("a1");
		hasText(a.text, "ab");
		hasText(a.text, "[link](https://example.com/a)");
		assert.equal(a.assets.length, 1);
		assert.equal(a.assets[0].kind, "svg");
		hasText(a.activity[0].text, "Expanded details");
		assert.equal((await rail.info()).bands, 3572);
		assert.equal((await rail.info()).states[3], 4);
		assert.equal(
			await cdp.eval(
				'document.querySelectorAll("#__sc_hud_host").length',
			),
			0,
		);
		assert.equal(await cdp.eval("window.__sc.version"), 98);
		const n = await cdp.eval("window.__sc.metrics().extractedTurns"),
			nm = await cdp.eval("window.__sc.metrics().extractedMessages");
		assert.equal((await chat.harvestOnce()).changedRecords.length, 0);
		assert.equal(await cdp.eval("window.__sc.metrics().extractedTurns"), n);
		await cdp.eval(
			`document.querySelector('#answer').textContent='cd';void 0`,
		);
		let delta = await chat.harvestOnce();
		assert.equal(delta.updated, 1);
		hasText(chat.store.store.get("a1").text, "cd");
		assert.equal(
			await cdp.eval("window.__sc.metrics().extractedTurns"),
			n + 1,
		);
		assert.equal(
			await cdp.eval("window.__sc.metrics().extractedMessages"),
			nm + 1,
		);
		await cdp.eval(
			`document.querySelector('#link').href='https://example.com/b';void 0`,
		);
		delta = await chat.harvestOnce();
		assert.equal(delta.updated, 1);
		hasText(chat.store.store.get("a1").text, "example.com/b");
		await cdp.eval(
			`document.querySelector('svg').setAttribute('fill','blue');void 0`,
		);
		delta = await chat.harvestOnce();
		assert.equal(delta.updated, 1);
		hasText(chat.store.store.get("a1").assets[0].svg, 'fill="blue"');
		// Activity outside the answer body must still cause a revision.
		await cdp.eval(
			`document.querySelector('#activity').textContent='Changed details!';void 0`,
		);
		delta = await chat.harvestOnce();
		assert.equal(delta.updated, 1);
		hasText(
			chat.store.store.get("a1").activity[0].text,
			"Changed details!",
		);
		// A changed dirty turn is retained through removal until the packet is captured.
		await cdp.eval(
			`document.querySelector('#answer').textContent='ef';document.querySelector('#t1').remove();void 0`,
		);
		delta = await chat.harvestOnce();
		assert.ok(delta.updated >= 1);
		hasText(chat.store.store.get("a1").text, "ef");
		await chat.idle(3);
		await chat.drain();
		const idleFrames = await cdp.eval("window.__sc.metrics().idleFrames");
		const since = await cdp.eval("window.__sc.metrics().seq");
		const waiting = cdp.eval(`window.__sc.waitEvent(${since})`);
		await sleep(80);
		assert.equal(
			await cdp.eval("window.__sc.metrics().idleFrames"),
			idleFrames,
		);
		await cdp.eval('window.__sc.emit("test-wake")');
		assert.ok((await waiting).seq > since);
		let woke = false;
		const dirtyWait = chat.waitCapture().then((r) => {
			woke = true;
			return r;
		});
		await sleep(20);
		await cdp.eval(
			'document.querySelector(".thread-scroll-container").scrollTop=50;void 0',
		);
		await sleep(80);
		assert.equal(woke, false);
		await cdp.eval(
			`document.querySelector('#t2 [data-response-body] p').textContent='Newer';void 0`,
		);
		assert.ok((await dirtyWait).pending.length);
		assert.equal((await chat.harvestOnce()).updated, 1);
		const settled = await chat.idle(2, { guardFrames: 120 });
		assert.equal(Boolean(settled.guard), false);
		assert.equal(
			(
				await cdp.eval(
					`window.__scChatV2.navigate({messageId:'a2',exchange:1,exchangeCount:2})`,
				)
			).exact,
			true,
		);
		assert.equal(
			(
				await cdp.eval(
					`window.__scChatV2.navigate({messageId:'absent',exchange:0,exchangeCount:2})`,
				)
			).exact,
			false,
		);
		const pos = await rail.info();
		await cdp.eval(
			'document.querySelector(".thread-scroll-container").scrollTop=2200;void 0',
		);
		await sleep(100);
		const moved = await rail.info();
		assert.notEqual(pos.markerTransform, moved.markerTransform);
		assert.equal(pos.revision, moved.revision);
		await chat.hudConfig({ blockH: 10, showChars: false, idMode: "uid" });
		assert.equal((await rail.info()).config.blockH, 10);
		assert.equal((await rail.info()).config.showChars, false);
		await rail.show(false);
		assert.equal((await rail.info()).visible, false);
		assert.equal((await rail.info()).mounted, true);
		await cdp.eval("window.__sc.hudOff()");
		assert.equal((await rail.info()).mounted, false);
		await rail.show(true);
		assert.equal((await rail.info()).mounted, true);
		await cdp.eval(
			`document.querySelector('.thread-scroll-container').outerHTML='<div class="thread-scroll-container" style="height:400px;overflow:auto"><div data-virtualized-turn><div data-response-body data-dil-message-id="a3"><p>Replacement</p></div></div><div style="height:1200px"></div></div>';void 0`,
		);
		await chat.idle(3);
		assert.equal((await chat.harvestOnce()).inserted, 1);
		assert.equal(chat.store.store.get("a3").text, "Replacement");
		assert.equal((await chat.snapshot()).mounted.length, 1);
		const next = {
			messages: [
				...rail.messages,
				msg("u3", "user", "More"),
				msg("a3", "assistant", "Replacement"),
			],
		};
		assert.equal(rail.extendSpine(next).appended, 2);
		rail.ingest(chat.store.list(), chat.store.size);
		const calls = [],
			original = cdp.eval.bind(cdp);
		cdp.eval = (expr, opts) => {
			calls.push(expr);
			return original(expr, opts);
		};
		await rail.flush();
		cdp.eval = original;
		assert.equal((await rail.info()).bands, 3574);
		assert.equal((await rail.info()).states[3], 5);
		assert.equal(calls.length, 1);
		hasText(calls[0], ".patch(");
		hasText(calls[0], '"append":[');
		assert.throws(
			() => rail.extendSpine({ messages: [msg("wrong", "user", "bad")] }),
			(e) => String(e && e.message).includes("shortened"),
		);
		await chat.flushAck();
		await chat.abort("test");
		assert.equal(
			(await cdp.eval("window.__sc.waitEvent(999999)")).aborted,
			true,
		);
		await chat.install();
		assert.equal((await chat.snapshot()).aborted, null);
	},
);
