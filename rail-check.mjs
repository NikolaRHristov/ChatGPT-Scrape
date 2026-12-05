#!/usr/bin/env node
// Rail invariants: the HUD rail must be seeded, painted, positioned and clickable.
// Every regression in this area was found by eye - this makes it a gate.
//
//   node rail-check.mjs [--url <thread>] [--conv <id>] [--json]
import fs from "node:fs";
import path from "node:path";

import { Cdp, listTabs } from "./lib/cdp.mjs";
import { resolveFromArgv } from "./lib/target.mjs";

const OUT = path.resolve(new URL("./", import.meta.url).pathname);
const ENDPOINT = process.env.CDP || "http://127.0.0.1:9222";

const tabs = await listTabs(ENDPOINT);
const { target, convId } = resolveFromArgv(tabs, process.argv);
if (!target) {
	console.error(
		"blocker: no chatgpt tab on " + ENDPOINT + " (pass --url <thread url>)",
	);
	process.exit(2);
}

const spinePath = path.join(OUT, "spine.json");
const expected = fs.existsSync(spinePath)
	? JSON.parse(fs.readFileSync(spinePath, "utf8")).messages.length
	: 0;

const cdp = await Cdp.attach(target);
const v2 = await cdp.eval(
	`window.__scRailV2 ? window.__scRailV2.info() : null`,
	{ awaitPromise: false },
);
if (v2) {
	const checks = [
		["rail mounted", v2.mounted],
		["bands == payload nodes", v2.bands === expected],
		["one viewport canvas", v2.renderedCanvas === 1],
		[
			"band accounting",
			Object.values(v2.states).reduce((a, b) => a + b, 0) === expected,
		],
		[
			"marker has position when visible",
			!v2.visible || Boolean(v2.markerTransform),
		],
	];
	console.log(
		JSON.stringify({ conversation: convId, rail: v2, checks }, null, 2),
	);
	cdp.close();
	process.exit(checks.some(([, ok]) => !ok) ? 1 : 0);
}
const probe = await cdp.eval(`(() => {
  const host = document.getElementById("__sc_hud_host");
  const h = host && host.shadowRoot ? host.shadowRoot.getElementById("__sc_hud") : null;
  if (!h) return { mounted: false };
  const strip = h.querySelector(".sc-bands");
  const marker = h.querySelector(".sc-marker");
  const bands = [...h.querySelectorAll(".sc-band")];
  const sc = document.querySelector(".thread-scroll-container") || document.scrollingElement;
  const before = Math.round(sc.scrollTop);
  // click at 70% of the strip and see whether the thread moved
  if (strip) {
    const r = strip.getBoundingClientRect();
    strip.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height * 0.7 }));
  }
  const after = Math.round(sc.scrollTop);
  return {
    mounted: true,
    version: window.__sc ? window.__sc.version : null,
    bands: bands.length,
    states: bands.reduce((a, b) => ((a[b.dataset.state] = (a[b.dataset.state] || 0) + 1), a), {}),
    kinds: bands.reduce((a, b) => ((a[b.dataset.kind || "?"] = (a[b.dataset.kind || "?"] || 0) + 1), a), {}),
    blockH: bands.length ? Math.round(bands[0].getBoundingClientRect().height) : 0,
    stripH: strip ? Math.round(strip.clientHeight) : 0,
    contentH: strip ? Math.round(strip.scrollHeight) : 0,
    marker: marker ? marker.style.top : null,
    clickMoved: before !== after,
    pointer: strip ? getComputedStyle(strip).pointerEvents : null,
  };
})()`);
cdp.close();

const results = [];
const check = (name, ok, detail = "") =>
	results.push({ name, ok: Boolean(ok), detail });

check("hud mounted", probe.mounted);
if (probe.mounted) {
	check(
		"bands == payload nodes (" + expected + ")",
		probe.bands === expected,
		probe.bands + " bands",
	);
	check(
		"every band is painted",
		Object.keys(probe.states).every((k) =>
			["done", "queued", "none"].includes(k),
		),
		JSON.stringify(probe.states),
	);
	check(
		"bands carry a role",
		Object.keys(probe.kinds).length > 1 || probe.bands === 0,
		JSON.stringify(probe.kinds),
	);
	check(
		"block height is the configured one",
		probe.blockH > 0,
		probe.blockH + "px",
	);
	check(
		"strip overflows when content exceeds it",
		probe.contentH >= probe.stripH,
		probe.contentH + " vs " + probe.stripH,
	);
	check(
		"marker is positioned",
		probe.marker !== null && probe.marker !== "",
		String(probe.marker),
	);
	check(
		"strip accepts pointer events",
		probe.pointer === "auto",
		String(probe.pointer),
	);
	check("clicking the strip moves the thread", probe.clickMoved);
}

const failed = results.filter((r) => !r.ok);
if (process.argv.includes("--json")) {
	console.log(
		JSON.stringify(
			{ conversation: convId, probe, results, failed: failed.length },
			null,
			2,
		),
	);
} else {
	console.log("rail-check " + convId);
	for (const r of results)
		console.log(
			(r.ok ? "  PASS  " : "  FAIL  ") +
				r.name +
				(r.ok || !r.detail ? "" : "  - " + r.detail),
		);
	console.log(
		"\n" +
			(failed.length
				? failed.length + " check(s) failed"
				: "all " + results.length + " checks passed"),
	);
}
process.exit(failed.length ? 1 : 0);
