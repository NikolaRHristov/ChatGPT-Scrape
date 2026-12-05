import fs from "node:fs";
import path from "node:path";

import { Cdp, listTabs } from "./lib/cdp.mjs";
import { resolveFromArgv } from "./lib/target.mjs";

const OUT = path.resolve(new URL("./", import.meta.url).pathname);
const tabs = await listTabs(process.env.CDP || "http://127.0.0.1:9222");
const { target, convId } = resolveFromArgv(tabs);
if (!target) {
	console.error("blocker: no chatgpt tab");
	process.exit(2);
}
const cdp = await Cdp.attach(target);

// Never reseed a live V2 rail from a separate utility connection.
const v2 = await cdp.eval("!!window.__scRailV2", { awaitPromise: false });
if (!v2)
	try {
		const dir = path.join(OUT, "conversations");
		for (const slug of fs.existsSync(dir)
			? fs.readdirSync(dir).filter((d) => !d.startsWith("."))
			: []) {
			const p = path.join(dir, slug, "index.json");
			if (!fs.existsSync(p)) continue;
			const idx = JSON.parse(fs.readFileSync(p, "utf8"));
			await cdp.eval(
				"window.__sc.seed(" +
					JSON.stringify({
						keys: idx.counts.captured,
						turns: idx.exchanges.length,
						bands: (() => {
							const sp = path.join(OUT, "spine.json");
							if (!fs.existsSync(sp)) return [];
							const spine = JSON.parse(
								fs.readFileSync(sp, "utf8"),
							);
							return (spine.messages || []).map((m, i) => ({
								ord: i,
								state: m.rendered ? "done" : "none",
								kind: m.role,
							}));
						})(),
					}) +
					")",
			);
			await cdp.eval(
				"window.__sc.expect(" + idx.counts.payloadRendered + ")",
			);
			await cdp
				.eval("window.__sc.railTry ? window.__sc.railTry() : 0")
				.catch(() => {});
			break;
		}
	} catch (e) {}

await new Promise((r) => setTimeout(r, 400));
await cdp.send("Page.enable");
const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
const file = path.join(OUT, "hud.png");
fs.writeFileSync(file, Buffer.from(shot.data, "base64"));
console.log(
	JSON.stringify({
		conversation: convId,
		file,
		bytes: fs.statSync(file).size,
	}),
);
cdp.close();
