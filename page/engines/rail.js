(() => {
	"use strict";
	globalThis.__scRailV2?.dispose();
	const host = document.createElement("div");
	host.id = "__sc_rail_v2";
	const root = host.attachShadow({ mode: "open" });
	root.innerHTML = `<style>
    :host{position:fixed;inset:0;z-index:2147483646;display:block;pointer-events:none;contain:layout style paint;color:#e5e7eb;font:10px ui-monospace,monospace;}
    :host([hidden]){display:none!important} #rail{position:absolute;left:0;top:0;bottom:0;width:60px;padding:8px;display:flex;flex-direction:column;background:#111827f2;border-right:1px solid #475569;overflow:hidden;box-sizing:border-box;pointer-events:auto;} #rail[hidden],#panel[hidden]{display:none!important}
    button{color:inherit;background:transparent;border:0;cursor:pointer;font:inherit;min-height:23px} button:hover{background:#334155} #track{flex:1;min-height:0;position:relative;overflow:hidden;cursor:pointer;touch-action:none} canvas{width:100%;height:100%;display:block} #marker{position:absolute;top:0;left:0;right:0;height:12px;box-sizing:border-box;border:2px solid #93c5fd;border-radius:3px;pointer-events:none;will-change:transform} #stats{text-align:center;padding:3px 0;white-space:pre-line} #label{font-size:9px;color:#cbd5e1;text-align:center;padding:2px}
    #panel{position:absolute;right:12px;bottom:12px;width:320px;max-width:calc(100vw - 90px);padding:10px 12px;border:1px solid #475569;background:#111827f2;border-radius:10px;pointer-events:auto;box-sizing:border-box} #panelhead{display:flex;justify-content:space-between;margin-bottom:8px;color:#cbd5e1} #cells{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 14px} .cell,.row{display:flex;justify-content:space-between;gap:8px;min-width:0} .cell span,.row span{color:#94a3b8} .cell b,.row b{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis} #rows{margin-top:7px;border-top:1px solid #475569;padding-top:5px} .row[data-state="queued"]{color:#fbbf24} .row[data-state="done"]{color:#22c55e} #hover{white-space:pre-wrap;margin:6px 0 0;color:#cbd5e1} #progress{height:3px;background:#334155;margin:6px 0} #progress i{display:block;height:100%;background:#22c55e;width:0} #badges{position:absolute;inset:0;pointer-events:none} .badge{position:absolute;padding:2px 4px;background:#111827;color:#cbd5e1;border-radius:3px;font-size:10px}
    </style><div id="rail"><button id="up" aria-label="Top">▲</button><div id="track" tabindex="0" role="slider" aria-label="Conversation rail (approximate navigation)" aria-valuemin="0"><canvas></canvas><div id="marker"></div></div><div id="stats">0/0</div><div id="label">approx.</div><button id="down" aria-label="Bottom">▼</button></div><div id="panel"><div id="panelhead"><b>SCRAPE</b><span id="sync"></span></div><div id="progress"><i></i></div><div id="cells"></div><div id="rows"></div><pre id="hover" hidden></pre></div><div id="badges"></div>`;
	document.documentElement.append(host);
	const $ = (id) => root.getElementById(id),
		track = $("track"),
		canvas = root.querySelector("canvas"),
		ctx = canvas.getContext("2d"),
		marker = $("marker");
	const abort = new AbortController(),
		opts = { signal: abort.signal };
	let bands = [],
		stats = {},
		epoch = null,
		rev = 0,
		lastPatch = null,
		frame = 0,
		sc = null,
		visible = true,
		hudVisible = true,
		selected = -1,
		start = 0,
		lastPaint = "",
		dirty = true,
		legacyStyle = null,
		manualStart = null,
		lastFrac = null;
	let panelDirty = true,
		pendingDirty = true,
		queuedIds = new Set(),
		hoverTarget = null,
		unsub = () => {},
		disposed = false;
	const cfg = {
		idMode: "tid",
		showChars: true,
		showKeys: true,
		showDeltas: true,
		badges: false,
		blockH: 6,
	};
	let pitch = 8;
	const colors = ["#394150", "#64748b", "#d99a32", "#22c55e"];
	function hideLegacyRail() {
		const r = document.getElementById("__sc_hud_host")?.shadowRoot;
		if (r && !r.querySelector("#__sc_rail_v2_hide")) {
			legacyStyle = document.createElement("style");
			legacyStyle.id = "__sc_rail_v2_hide";
			legacyStyle.textContent =
				".sc-bands,.sc-marker{visibility:hidden!important;pointer-events:none!important}";
			r.append(legacyStyle);
		}
	}
	function restoreLegacy() {
		legacyStyle?.remove();
		legacyStyle = null;
	}
	const panel = $("panel"),
		rows = $("rows"),
		cells = $("cells"),
		cellMap = new Map(),
		rowPool = new Map();
	for (const name of [
		"scroll",
		"mounted",
		"visible",
		"pending",
		"keys",
		"events",
		"coverage",
		"loading",
	]) {
		const el = document.createElement("div");
		el.className = "cell";
		const label = document.createElement("span"),
			value = document.createElement("b");
		label.textContent = name;
		el.append(label, value);
		cells.append(el);
		cellMap.set(name, value);
	}
	const setText = (el, v) => {
		v = String(v);
		if (el.textContent !== v) el.textContent = v;
	};
	const chat = () => globalThis.__scChatV2 || globalThis.__sc;
	function updateShift() {
		let style = document.getElementById("__sc_rail_v2_shift");
		if (hudVisible && visible) {
			if (!style) {
				style = document.createElement("style");
				style.id = "__sc_rail_v2_shift";
				style.textContent =
					"html.__sc_rail_shift,html.__sc_rail_shift body{overflow-x:hidden!important}html.__sc_rail_shift #root{transform:translateX(60px)!important}";
				document.head.append(style);
			}
			document.documentElement.classList.add("__sc_rail_shift");
		} else {
			document.documentElement.classList.remove("__sc_rail_shift");
			style?.remove();
		}
	}
	function schedule() {
		if (hudVisible && !disposed && !frame)
			frame = requestAnimationFrame(draw);
	}
	function invalidate() {
		panelDirty = true;
		pendingDirty = true;
		schedule();
	}
	function paintPanel() {
		if (!panelDirty || !hudVisible) return;
		panelDirty = false;
		const d = chat()?.diagnostics?.();
		if (!d) return;
		const frac = Math.max(
			0,
			Math.min(
				1,
				d.scrollTop / Math.max(1, d.scrollHeight - d.clientHeight),
			),
		);
		// One rendered turn is not one payload node: an answer spans dozens of nodes,
		// so captured/expected could never exceed ~4%. Count turns instead, which is
		// what the capture actually produces and what the bar is reporting.
		const turnCount = Math.max(1, (stats.exchangeCount || 0) * 2),
			coverage = Math.min(
				100,
				Math.round(((stats.captured || 0) * 100) / turnCount),
			);
		const data = {
			scroll:
				d.scrollTop.toLocaleString() +
				" · " +
				Math.round(frac * 100) +
				"%",
			mounted: d.mounted,
			visible: d.visible,
			pending: d.pending,
			keys: (stats.captured || 0) + "/" + turnCount,
			events: d.seq,
			coverage: coverage + "%",
			loading: d.loading ? "yes" : "no",
		};
		for (const [k, v] of Object.entries(data)) setText(cellMap.get(k), v);
		setText(
			$("sync"),
			d.aborted ? "aborted" : d.syncOn ? "sync on" : "sync off",
		);
		$("progress").firstChild.style.width = coverage + "%";
		const keep = new Set();
		for (const row of d.rows || []) {
			keep.add(row.tid);
			let el = rowPool.get(row.tid);
			if (!el) {
				el = document.createElement("div");
				el.className = "row";
				el.append(
					document.createElement("span"),
					document.createElement("b"),
				);
				rowPool.set(row.tid, el);
			}
			const label =
				cfg.idMode === "uid"
					? row.uid.slice(0, 8) || "t" + row.tid
					: cfg.idMode === "key"
						? row.key.slice(0, 12) || "t" + row.tid
						: "t" + row.tid;
			setText(el.firstChild, label);
			setText(
				el.lastChild,
				(cfg.showChars
					? row.chars == null
						? ""
						: row.chars + " ch"
					: "") +
					(cfg.showDeltas && row.delta
						? " " + (row.delta > 0 ? "+" : "") + row.delta
						: ""),
			);
			if (el.dataset.state !== row.state) el.dataset.state = row.state;
			if (el.parentNode !== rows) rows.append(el);
		}
		for (const [tid, el] of rowPool)
			if (!keep.has(tid)) {
				el.remove();
				rowPool.delete(tid);
			}
		const inspection = hoverTarget?.isConnected
			? chat()?.inspectAt?.(hoverTarget)
			: null;
		$("hover").hidden = !inspection;
		if (inspection)
			setText(
				$("hover"),
				"t" +
					inspection.tid +
					" · " +
					inspection.state +
					"\nprompt " +
					inspection.promptChars +
					" ch · answer " +
					inspection.answerChars +
					" ch" +
					(cfg.showKeys && inspection.key
						? "\n" + inspection.key
						: "") +
					(inspection.uid
						? "\nuid " + inspection.uid.slice(0, 8)
						: ""),
			);
		const badgeRoot = $("badges");
		if (badgeRoot.childElementCount) badgeRoot.replaceChildren();
		if (cfg.badges) {
			for (const el of document.querySelectorAll(
				"[data-virtualized-turn]",
			)) {
				const box = el.getBoundingClientRect();
				if (box.bottom <= 0 || box.top >= innerHeight) continue;
				const row = chat()?.inspectAt?.(el);
				if (!row) continue;
				const badge = document.createElement("span");
				badge.className = "badge";
				badge.style.left = Math.max(62, box.left + 3) + "px";
				badge.style.top = Math.max(0, box.top + 2) + "px";
				badge.textContent = "t" + row.tid + " " + row.state;
				badgeRoot.append(badge);
			}
		}
	}
	function config(patch = {}) {
		if (["tid", "uid", "key"].includes(patch.idMode))
			cfg.idMode = patch.idMode;
		for (const k of ["showChars", "showKeys", "showDeltas", "badges"])
			if (typeof patch[k] === "boolean") cfg[k] = patch[k];
		if (Number.isFinite(patch.blockH)) {
			cfg.blockH = Math.max(2, Math.min(24, Math.round(patch.blockH)));
			pitch = cfg.blockH + 2;
			dirty = true;
		}
		invalidate();
		return { ...cfg };
	}
	function showHud(on = true) {
		hudVisible = !!on;
		host.hidden = !hudVisible;
		updateShift();
		if (hudVisible) invalidate();
		else if (frame) {
			cancelAnimationFrame(frame);
			frame = 0;
		}
		return hudVisible;
	}
	function refreshPending() {
		if (!pendingDirty) return;
		pendingDirty = false;
		const next = new Set(chat()?.pendingIdentities?.() || []);
		if (
			next.size !== queuedIds.size ||
			[...next].some((id) => !queuedIds.has(id))
		) {
			queuedIds = next;
			dirty = true;
		}
	}

	const resize = new ResizeObserver(schedule);
	resize.observe(track);
	function attachScroller() {
		const n =
			document.querySelector(".thread-scroll-container") ||
			document.scrollingElement;
		if (n !== sc) {
			if (sc) resize.unobserve(sc);
			sc = n;
			if (sc) resize.observe(sc);
		}
		return sc;
	}
	function draw() {
		frame = 0;
		if (!hudVisible || disposed) return;
		paintPanel();
		refreshPending();
		if (!visible) return;
		const s = attachScroller(),
			h = track.clientHeight,
			w = track.clientWidth;
		if (!s || !h || !w) return;
		// a short thread should still fill the strip: scale the pitch to the track
		const basePitch = cfg.blockH + 2;
		pitch = bands.length
			? Math.max(basePitch, Math.floor(h / bands.length))
			: basePitch;
		const dpr = devicePixelRatio || 1,
			cw = Math.round(w * dpr),
			ch = Math.round(h * dpr);
		if (canvas.width !== cw || canvas.height !== ch) {
			canvas.width = cw;
			canvas.height = ch;
			dirty = true;
		}
		const frac = Math.max(
			0,
			Math.min(
				1,
				s.scrollTop / Math.max(1, s.scrollHeight - s.clientHeight),
			),
		);
		// Map scroll to exchange, not raw payload ordinal; still an approximation.
		const x = frac * Math.max(1, stats.exchangeCount || 1),
			ex = Math.min(
				Math.max(0, (stats.exchangeCount || 1) - 1),
				Math.floor(x),
			);
		const lowerBound = (n) => {
			let lo = 0,
				hi = bands.length;
			while (lo < hi) {
				const m = (lo + hi) >> 1;
				if (bands[m].exchange < n) lo = m + 1;
				else hi = m;
			}
			return lo;
		};
		const low = lowerBound(ex),
			high = lowerBound(ex + 1),
			focus = Math.min(
				Math.max(0, bands.length - 1),
				low + Math.floor(Math.max(0, high - low - 1) * (x - ex)),
			);
		if (lastFrac !== null && Math.abs(frac - lastFrac) > 0.000001)
			manualStart = null;
		lastFrac = frac;
		start = Math.max(
			0,
			Math.min(
				Math.max(0, bands.length * pitch - h),
				manualStart ?? focus * pitch - h / 2,
			),
		);
		const token = [start, w, h, dpr, selected].join(":");
		if (dirty || token !== lastPaint) {
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, w, h);
			const first = Math.floor(start / pitch),
				end = Math.min(bands.length, Math.ceil((start + h) / pitch));
			for (let i = first; i < end; i++) {
				const b = bands[i],
					y = i * pitch - start;
				const liveState =
					b.state === 1 && queuedIds.has(b.messageId) ? 2 : b.state;
				ctx.fillStyle = colors[liveState] || colors[0];
				ctx.fillRect(4, y, w - 8, cfg.blockH);
				ctx.fillStyle =
					b.role === "user"
						? "#60a5fa"
						: b.role === "tool"
							? "#a78bfa"
							: "#94a3b8";
				ctx.fillRect(4, y, 3, cfg.blockH);
				if (i === selected) {
					ctx.strokeStyle = "#fff";
					ctx.strokeRect(4.5, y + 0.5, w - 9, cfg.blockH - 1);
				}
			}
			lastPaint = token;
			dirty = false;
		}
		const transform = `translateY(${Math.round(frac * Math.max(0, h - 12))}px)`;
		if (marker.style.transform !== transform)
			marker.style.transform = transform;
		track.setAttribute("aria-valuenow", String(focus));
		track.setAttribute(
			"aria-valuemax",
			String(Math.max(0, bands.length - 1)),
		);
		const text = `${stats.captured || 0}/${stats.expected || 0}\n${Math.round(frac * 100)}%`;
		if ($("stats").textContent !== text) $("stats").textContent = text;
	}
	function select(i) {
		if (!bands.length) return;
		selected = Math.max(0, Math.min(bands.length - 1, i));
		const b = bands[selected];
		const result = globalThis.__scChatV2?.navigate({
			messageId: b.messageId,
			exchange: b.exchange,
			exchangeCount: stats.exchangeCount,
		});
		$("label").textContent = result?.exact ? "exact" : "approx.";
		dirty = true;
		schedule();
		return result;
	}
	track.addEventListener(
		"click",
		(e) =>
			select(
				Math.floor(
					(start + e.clientY - track.getBoundingClientRect().top) /
						pitch,
				),
			),
		opts,
	);
	track.addEventListener(
		"wheel",
		(e) => {
			e.preventDefault();
			manualStart = Math.max(
				0,
				Math.min(
					Math.max(0, bands.length * pitch - track.clientHeight),
					(manualStart ?? start) +
						e.deltaY *
							(e.deltaMode === 1
								? pitch
								: e.deltaMode === 2
									? track.clientHeight
									: 1),
				),
			);
			schedule();
		},
		{ passive: false, ...opts },
	);
	track.addEventListener(
		"keydown",
		(e) => {
			if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
				e.preventDefault();
				select(
					e.key === "Home"
						? 0
						: e.key === "End"
							? bands.length - 1
							: Math.max(0, selected) +
								(e.key === "ArrowUp" ? -1 : 1),
				);
			}
		},
		opts,
	);
	$("up").addEventListener(
		"click",
		() => {
			const s = attachScroller();
			if (s) s.scrollTop = 0;
			schedule();
		},
		opts,
	);
	$("down").addEventListener(
		"click",
		() => {
			const s = attachScroller();
			if (s) s.scrollTop = s.scrollHeight;
			schedule();
		},
		opts,
	);
	document.addEventListener(
		"scroll",
		() => {
			panelDirty = true;
			schedule();
		},
		{ capture: true, passive: true, ...opts },
	);
	window.addEventListener("resize", invalidate, opts);
	document.addEventListener(
		"pointerover",
		(e) => {
			if (hoverTarget === e.target) return;
			hoverTarget = e.target;
			panelDirty = true;
			schedule();
		},
		opts,
	);
	unsub = chat()?.subscribe?.(invalidate) || (() => {});
	// Ignore our own host and the legacy HUD; schedule only on chat DOM changes.
	// Hovering a turn mutates the chat (tooltips, copy buttons, code overlays), and
	// the old guard scheduled a full repaint for every one of those records, which
	// is what made the rail flicker under the pointer. Only structural changes to
	// the thread matter, they are coalesced to one frame, and anything inside our
	// own host is ignored outright.
	let mutationTimer = 0;
	const observer = new MutationObserver((records) => {
		if (!sc || !sc.isConnected) {
			attachScroller();
			schedule();
			return;
		}
		const structural = records.some((r) => {
			if (r.type !== "childList") return false;
			const t = r.target;
			if (t === host || (t.nodeType === 1 && t.closest("#__sc_rail_v2")))
				return false;
			return t === sc || (t.nodeType === 1 && sc.contains(t));
		});
		if (!structural || mutationTimer) return;
		mutationTimer = setTimeout(() => {
			mutationTimer = 0;
			attachScroller();
			schedule();
		}, 120);
	});
	if (!chat()?.diagnostics?.())
		observer.observe(document.documentElement, {
			childList: true,
			subtree: true,
			characterData: true,
		});
	function reset({ epoch: e, revision = 0, bands: b, stats: s }) {
		if (!Array.isArray(b)) throw Error("invalid bands");
		epoch = e;
		rev = revision;
		lastPatch = null;
		bands = b.map((x) => ({ ...x }));
		stats = { ...s };
		selected = -1;
		manualStart = null;
		dirty = true;
		invalidate();
		return { ok: true, epoch, revision: rev };
	}
	function patch({
		epoch: e,
		base,
		revision,
		changes = [],
		append = [],
		stats: s = {},
	}) {
		if (e !== epoch)
			return { ok: false, reason: "epoch", epoch, revision: rev };
		const fingerprint = JSON.stringify([
			base,
			revision,
			changes,
			append,
			s,
		]);
		if (revision === rev)
			return fingerprint === lastPatch
				? { ok: true, epoch, revision: rev }
				: {
						ok: false,
						reason: "conflicting-replay",
						epoch,
						revision: rev,
					};
		if (
			base !== rev ||
			revision !== rev + 1 ||
			!Array.isArray(changes) ||
			!Array.isArray(append) ||
			append.some(
				(b, i) =>
					!b ||
					!Number.isInteger(b.state) ||
					b.state < 0 ||
					b.state > 3 ||
					!Number.isInteger(b.exchange) ||
					b.exchange <
						(i
							? append[i - 1].exchange
							: (bands.at(-1)?.exchange ?? 0)),
			) ||
			changes.some(
				(pair) =>
					!Array.isArray(pair) ||
					!Number.isInteger(pair[0]) ||
					pair[0] < 0 ||
					pair[0] >= bands.length ||
					!Number.isInteger(pair[1]) ||
					pair[1] < 0 ||
					pair[1] > 3,
			)
		)
			return {
				ok: false,
				reason: "revision-or-range",
				epoch,
				revision: rev,
			};
		if (append.length) {
			for (const b of append) bands.push({ ...b });
			dirty = true;
		}
		for (const [i, state] of changes) {
			bands[i].state = state;
			if (
				i * pitch + pitch >= start &&
				i * pitch <= start + track.clientHeight
			)
				dirty = true;
		}
		Object.assign(stats, s);
		rev = revision;
		lastPatch = fingerprint;
		panelDirty = true;
		schedule();
		return { ok: true, epoch, revision: rev };
	}
	function show(on = true) {
		visible = !!on;
		$("rail").hidden = !visible;
		if (visible) {
			hideLegacyRail();
			showHud(true);
		} else {
			restoreLegacy();
			updateShift();
			invalidate();
		}
		return visible;
	}
	function info() {
		return {
			mounted: host.isConnected && hudVisible,
			visible: visible && hudVisible,
			epoch,
			revision: rev,
			config: { ...cfg },
			cells: [...cellMap.values()].map((x) => x.textContent),
			rows: [...rows.children].map((x) => x.textContent),
			queuedLive: bands.filter(
				(b) => b.state === 1 && queuedIds.has(b.messageId),
			).length,
			bands: bands.length,
			stats: { ...stats },
			selected,
			start,
			markerTransform: marker.style.transform,
			renderedCanvas: 1,
			states: bands.reduce(
				(a, b) => ((a[b.state] = (a[b.state] || 0) + 1), a),
				{},
			),
		};
	}
	globalThis.__scRailV2 = {
		version: 3,
		reset,
		patch,
		show,
		showHud,
		config,
		info,
		select,
		invalidate,
		dispose() {
			disposed = true;
			unsub();
			abort.abort();
			observer.disconnect();
			resize.disconnect();
			if (frame) cancelAnimationFrame(frame);
			hudVisible = false;
			updateShift();
			restoreLegacy();
			host.remove();
		},
	};
	hideLegacyRail();
	updateShift();
	schedule();
	return { ok: true };
})();
