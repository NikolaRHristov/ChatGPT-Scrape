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

// node jump.mjs [--to top|bottom]
const where = argOf("to") || "bottom";
const expr =
	where === "top"
		? "(() => { const s = document.querySelector('.thread-scroll-container') || document.scrollingElement; s.scrollTop = 0; return [Math.round(s.scrollTop), s.scrollHeight]; })()"
		: "(() => { const s = document.querySelector('.thread-scroll-container') || document.scrollingElement; s.scrollTop = s.scrollHeight; return [Math.round(s.scrollTop), s.scrollHeight]; })()";
const r = await cdp.eval(expr);
console.log(
	JSON.stringify({
		conversation: convId,
		where,
		scrollTop: r[0],
		scrollHeight: r[1],
	}),
);
cdp.close();
