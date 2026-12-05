import fs from "node:fs";
import path from "node:path";

import { Cdp, listTabs } from "./lib/cdp.mjs";
import { argOf, resolveFromArgv } from "./lib/target.mjs";

const ENDPOINT = process.env.CDP || "http://127.0.0.1:9222";
const tabs = await listTabs(ENDPOINT);
const { target, convId } = resolveFromArgv(tabs);
if (!target) {
	console.error(
		"blocker: no chatgpt tab on " +
			ENDPOINT +
			" (pass --url <thread url> or --conv <id>)",
	);
	process.exit(2);
}
const cdp = await Cdp.attach(target);

// Harvest the mounted turns with the already-installed agent (no install, no wait).
const OUT = path.resolve(new URL("./", import.meta.url).pathname);
const alive = await cdp.eval("!!(window.__sc && window.__sc.version)");
if (!alive) {
	console.log(
		JSON.stringify({ ok: false, reason: "page agent not installed" }),
	);
	process.exit(2);
}
const snap = await cdp.eval("window.__sc.snapshot()", { timeoutMs: 30000 });
const batch = await cdp.eval(
	"window.__sc.peekMounted ? window.__sc.peekMounted(true) : window.__sc.harvest([], true, true)",
	{ timeoutMs: 90000 },
);
fs.writeFileSync(
	path.join(OUT, "tail.jsonl"),
	batch.map((r) => JSON.stringify(r)).join("\n") + "\n",
);
console.log(
	JSON.stringify({
		conversation: convId,
		mounted: snap.mounted,
		scroll: [snap.scrollTop, snap.scrollHeight],
		records: batch.length,
	}),
);
cdp.close();
