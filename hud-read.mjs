import { Cdp, listTabs } from "./lib/cdp.mjs";
import { resolveFromArgv } from "./lib/target.mjs";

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
const info = await cdp.eval(
	"window.__sc && window.__sc.hudInfo ? window.__sc.hudInfo() : { mounted: false }",
);
const rail = await cdp.eval("window.__scRailV2?.info() || null", {
	awaitPromise: false,
});
console.log(JSON.stringify({ conversation: convId, hud: info, rail }, null, 1));
cdp.close();
