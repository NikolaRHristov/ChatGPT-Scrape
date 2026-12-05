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

// node hud-config.mjs [--ids tid|uid|key] [--chars on|off] [--keys on|off] [--deltas on|off]
const patch = {};
const ids = argOf("ids");
if (ids) patch.idMode = ids;
for (const k of ["chars", "keys", "deltas", "badges"]) {
	const v = argOf(k);
	if (!v) continue;
	const key =
		k === "chars"
			? "showChars"
			: k === "keys"
				? "showKeys"
				: k === "deltas"
					? "showDeltas"
					: "badges";
	patch[key] = v === "on";
}
const bh = Number(argOf("block-height"));
if (bh > 0) patch.blockH = bh;

if (!Object.keys(patch).length) {
	console.log(
		JSON.stringify({
			conversation: convId,
			config: await cdp.eval("window.__sc.hudConfig()"),
		}),
	);
} else {
	console.log(
		JSON.stringify({
			conversation: convId,
			applied: patch,
			config: await cdp.eval(
				"window.__sc.hudConfig(" + JSON.stringify(patch) + ")",
			),
		}),
	);
}
cdp.close();
