import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Cdp, listTabs } from "./lib/cdp.mjs";
import { NodeChatEngine } from "./lib/engines/chat.mjs";
import { NodeRailEngine } from "./lib/engines/rail.mjs";
import { makeObservationStore, readJournal } from "./lib/engines/store.mjs";
import { resolveFromArgv } from "./lib/target.mjs";

const out = path.dirname(fileURLToPath(import.meta.url));
const { target, convId } = resolveFromArgv(
	await listTabs(process.env.CDP || "http://127.0.0.1:9222"),
);
if (!target || !convId) throw Error("No matching conversation tab");
const cdp = await Cdp.attach(target);
try {
	// Respect an existing engine owner; never replace its epoch or seed over it.
	const existing = await cdp.eval("window.__scRailV2?.info() || null", {
		awaitPromise: false,
	});
	if (existing) {
		await cdp.eval("window.__scRailV2.show(true)", { awaitPromise: false });
	} else {
		const spine = JSON.parse(
			fs.readFileSync(path.join(out, "spine.json"), "utf8"),
		);
		if (spine.conversationId !== convId)
			throw Error("spine.json belongs to a different conversation");
		const store = makeObservationStore({
			initial: readJournal(path.join(out, "observations.jsonl")),
		});
		const chat = new NodeChatEngine(cdp, { store });
		const rail = new NodeRailEngine(cdp, spine);
		await chat.install();
		rail.ingest(store.list(), store.size);
		await chat.expect(rail.stats.expected);
		await rail.install();
	}
	console.log(
		JSON.stringify(
			{
				conversation: convId,
				rail: await cdp.eval("window.__scRailV2.info()", {
					awaitPromise: false,
				}),
			},
			null,
			2,
		),
	);
} finally {
	cdp.close();
}
