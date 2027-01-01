import { dates } from "./dates.js";
// The detector's screen as version 5 of the platform shows it, as a module for any page:
//   import { mount } from "./detector.js";  mount(element, source, { range: 5 })
// `source` is any of sources.js. Colours, sizes, ranges, chart types and the live bars over the minutes are those of v5
// (public/js/chart-manager.js, config.js). Two labels differ, because the originals named something else: "Muons/min" is
// the count of coincidences, and "Dead Time %" is the mean dead time of one detection, in seconds.
const here = new URL(".", import.meta.url);
const COLOURS = {
  events: ["#40c4aa", "#f0c040"], sipm: ["#5090e0", "#e07050", "#9070e0"], temp: ["#e07050", "#9070e0"], deadtime: ["#d4a020"],
  rt: { events: ["#80f0c0", "#f09040"], sipm: ["#70b8f0"], temp: ["#f09040", "#c090f0"], deadtime: ["#f0d060"] },
};
const TYPES = { line: "Line + Dots", "line-only": "Line Only", smooth: "Smooth + Dots", "smooth-no-dots": "Smooth Curve", bar: "Bar Chart", scatter: "Scatter" };
const RANGES = [[1, "1m"], [5, "5m"], [15, "15m"], [30, "30m"], [60, "1h"], [360, "6h"], [720, "12h"], [1440, "24h"], [4320, "3d"], [10080, "7d"], [20160, "14d"], [43200, "30d"], ["all", "ALL"], ["custom", "CUSTOM"]];
const WHAT = {
  events: ["Event Rate", ["Events/min", "Coincidences/min"], ["RT Events/s", "RT Coincidences/s"], "How many pulses the detector registered in each minute. Coincidences are pulses seen by two detectors at once; a detector working alone has none. In 1m and 5m, the bars count each second."],
  sipm: ["SiPM Signal", ["Avg mV", "Max mV", "Min mV"], ["RT SiPM"], "The height of the pulses from the light sensor, in millivolts: the mean, the highest and the lowest of each minute. In 1m and 5m, each bar is one detection."],
  temp: ["Temperature & Pressure", ["°C", "hPa"], ["RT °C", "RT hPa"], "The temperature inside the detector and the pressure of the air around it. Both can change what it counts."],
  deadtime: ["Dead Time", ["Dead time per detection, s"], ["RT Dead Time"], "After each detection the electronics need a moment and cannot register another. This is how long, in seconds, as the detector reports it."],
  terminal: ["Terminal", [], [], "Each detection as it arrives, one line each."],
};
const NAMES = { events: "Event Rate", sipm: "SiPM Signal", temp: "Temp & Pressure", deadtime: "Dead Time", terminal: "Terminal" };
const GAP = 120, MAX = 500;
const icon = (d) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${d}</svg>`;
const script = (src) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = new URL(src, here); s.onload = ok; s.onerror = no; document.head.append(s); });
let library = null;
const charts = () => (library ??= script("../../alive/detector/vendor/chart.umd.min.js").then(() => script("../../alive/detector/vendor/chartjs-adapter-date-fns.bundle.min.js")));
const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;

export async function mount(root, source, { range = 5, theme = "dark", slots = ["events", "sipm", "temp", "deadtime"] } = {}) {
  root.classList.add("detector");
  root.dataset.theme = theme;
  const look = { dot: 3, bar: 4, tension: 0.4 };
  const state = { range, stacked: false, custom: null, global: "line", rt: "bar", emphasis: null };
  const panel = slots.map((what) => ({ what, type: "line", rt: "bar", chart: null }));
  root.innerHTML = `
    <div class="d-top"><div class="d-name"><b></b><span class="d-status" role="status"><i></i><span></span></span></div>
      <div class="d-ranges" role="group" aria-label="Time range">${RANGES.map(([v, s]) => `<button data-range="${v}">${s}</button>`).join("")}</div>
      <button class="d-mode" role="switch" aria-checked="false" title="Accurate keeps the gaps in time. Stacked closes them."><span>ACCURATE</span><i></i><span>STACKED</span></button>
      <button class="d-btn d-theme" title="Light or dark" aria-label="Light or dark">${icon('<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/>')}</button></div>
    <form class="d-custom" hidden><label>From <input type="datetime-local" name="a" required></label><label>To <input type="datetime-local" name="b" required></label><button class="d-btn">Show</button></form>
    <div class="d-stats">${[["ec", "Events/min"], ["cc", "Coincidences/min"], ["sm", "SiPM Avg"], ["tp", "Temp"], ["pr", "Pressure"], ["t", "Last Update"]].map(([k, s]) => `<div><span>${s}</span><b data-stat="${k}">—</b></div>`).join("")}
      <div class="d-right"><button class="d-btn" data-all="type">Line + Dots</button><button class="d-btn" data-all="look">⚙ Colors</button><button class="d-btn" data-all="rt">RT: Bar Chart</button></div></div>
    <div class="d-grid">${panel.map((p, i) => `<section class="d-panel" data-slot="${i}"><header><h3></h3><div>
      <select aria-label="What this chart shows">${Object.entries(NAMES).map(([k, s]) => `<option value="${k}"${k === p.what ? " selected" : ""}>${s}</option>`).join("")}</select>
      <button class="d-btn" data-do="type" title="Change chart type" aria-label="Change chart type">${icon('<path d="M3 17l5-6 4 4 8-9"/>')}</button>
      <button class="d-btn" data-do="look" title="Color settings" aria-label="Color settings">${icon('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>')}</button>
      <button class="d-btn" data-do="rt" title="Realtime chart type" aria-label="Realtime chart type">${icon('<path d="M5 20V10M12 20V4M19 20v-7"/>')}</button>
      <button class="d-btn" data-do="save" title="Download data" aria-label="Download data">↓</button>
      <button class="d-btn d-i" data-do="info" title="What is this?" aria-label="What is this?">i</button></div></header>
      <div class="d-plot"><canvas role="img"></canvas><div class="d-lines" hidden></div></div></section>`).join("")}</div>
    <div class="d-pop" hidden></div>`;
  const $ = (q) => root.querySelector(q), $$ = (q) => [...root.querySelectorAll(q)];
  $(".d-name b").textContent = source.place;
  // The buttons are there before the charts are: a range chosen meanwhile is kept, not lost.
  const early = (e) => { const r = e.target.closest("[data-range]")?.dataset.range; if (r) range = isNaN(r) ? r : +r; };
  root.addEventListener("click", early);
  await charts();
  root.removeEventListener("click", early);
  const { Chart } = window;
  const css = (n) => getComputedStyle(root).getPropertyValue(n).trim();
  const live = () => state.range === 1 || state.range === 5;

  function style(d, type) {
    const c = d.borderColor;
    Object.assign(d, { type: type === "bar" ? "bar" : type === "scatter" ? "scatter" : "line", pointRadius: 0, pointStyle: false, pointHoverRadius: 0, pointHitRadius: 0, showLine: type !== "scatter", tension: 0, borderWidth: 1.5, backgroundColor: rgba(c, 0.5) });
    delete d.barThickness;
    if (["line", "smooth", "scatter"].includes(type)) Object.assign(d, { pointRadius: look.dot, pointStyle: "circle", pointHoverRadius: look.dot + 2, pointHitRadius: look.dot + 4, pointBackgroundColor: c, pointBorderColor: c });
    if (type.startsWith("smooth")) Object.assign(d, { tension: look.tension, borderWidth: 2 });
    if (type === "line-only") d.borderWidth = 2;
    if (type === "bar") Object.assign(d, { borderWidth: 1, barThickness: look.bar, minBarLength: 2, backgroundColor: rgba(c, 0.7) });
  }
  function build(i) {
    const p = panel[i], box = $(`[data-slot="${i}"]`), [title, names, rtNames] = WHAT[p.what];
    box.querySelector("h3").textContent = title;
    p.chart?.destroy(); p.chart = null;
    const term = p.what === "terminal";
    box.querySelector("canvas").hidden = term; box.querySelector(".d-lines").hidden = !term;
    box.querySelectorAll('[data-do="type"],[data-do="look"],[data-do="save"]').forEach((b) => (b.hidden = term));
    box.querySelector('[data-do="rt"]').hidden = term || state.range !== 5;
    if (term) return;
    box.querySelector("canvas").setAttribute("aria-label", `${title}, ${names.join(", ")}`);
    const tick = css("--soft"), grid = css("--rule"), two = p.what === "temp";
    const axis = (text, color = tick, more = {}) => ({ ticks: { color, font: { size: 11 } }, grid: { color: grid }, title: text ? { display: true, text, color, font: { size: 11 } } : { display: false }, ...more });
    const set = (label, c, k, rt) => { const d = { label, data: [], borderColor: c, rt, yAxisID: two && k ? "y1" : "y", order: rt ? 10 : 0, spanGaps: false, clip: 4 }; style(d, rt ? p.rt : p.type); if (!rt && p.what === "sipm" && k) Object.assign(d, { borderWidth: 1, borderDash: [3, 2] }); return d; };
    p.colours ??= {};
    p.colours[p.what] ??= [...COLOURS[p.what]];
    p.chart = new Chart(box.querySelector("canvas"), {
      type: "line",
      data: { datasets: [...names.map((n, k) => set(state.range === 1 && p.what === "events" ? n.replace("/min", "/s") : n, p.colours[p.what][k], k, false)), ...(state.range === 5 ? rtNames.map((n, k) => set(n, COLOURS.rt[p.what][k], k, true)) : [])] },
      options: {
        locale: "en-GB", responsive: true, maintainAspectRatio: false, devicePixelRatio: Math.min(devicePixelRatio || 1, 2), animation: false, interaction: { intersect: false, mode: "index" },
        plugins: { legend: { position: "top", labels: { boxWidth: 12, padding: 8, font: { size: 11 }, color: tick } }, tooltip: { callbacks: { title: (c) => (c[0] ? stamp(c[0].raw.real ?? c[0].parsed.x, true) : "") } } },
        scales: { x: { type: "time", time: {}, ticks: { color: tick, font: { size: 11 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, grid: { color: grid } }, y: two ? axis("°C", COLOURS.temp[0], { beginAtZero: false }) : axis({ sipm: "mV", deadtime: "s" }[p.what] ?? "", tick, state.range <= 5 && p.what === "events" ? { beginAtZero: true } : {}), ...(two && { y1: { ...axis("hPa", COLOURS.temp[1], { beginAtZero: false }), position: "right", grid: { display: false } } }) },
      },
    });
  }
  const zone = source.zone; // the clock of the place; without one, the reader's
  const wall = (ms) => dates("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone: zone }).format(ms).replace(" ", "T");
  const instant = (v) => { const t = Date.parse(`${v}:00Z`); return t - (Date.parse(`${wall(t)}:00Z`) - t); };
  const stamp = (ms, long) => dates("en-GB", { hour: "2-digit", minute: "2-digit", ...((long || live()) && { second: "2-digit" }), ...(long && { day: "numeric", month: "short" }), timeZone: zone, hour12: false }).format(ms);

  let hours = null, wanted = "", drawing = false;
  function window_() {
    const now = source.now();
    if (state.range === "all" && hours?.length) return [hours[0].t * 1000, Math.max(now, hours.at(-1).t * 1000)];
    if (state.range === "custom" && state.custom) return state.custom;
    const r = typeof state.range === "number" ? state.range : 15;
    return [now - r * 60_000, now];
  }
  function rows(a, b) {
    const span = b - a, use = span > 86_460_000 && hours ? hours : source.minutes;
    const edge = use === hours ? 3_600_000 : 120_000;
    return { step: use === hours ? 3600 : 60, list: use.filter((m) => m.t * 1000 >= a - edge && m.t * 1000 <= b + edge) };
  }
  const thin = (list) => {
    if (list.length <= MAX) return list;
    const n = Math.ceil(list.length / MAX), out = [];
    for (let i = 0; i < list.length; i += n) {
      const g = list.slice(i, i + n), mean = (k) => g.reduce((s, m) => s + m[k], 0) / g.length;
      out.push({ t: g[0].t, last: g.at(-1).t, ec: mean("ec"), cc: mean("cc"), sm: mean("sm"), sn: Math.min(...g.map((m) => m.sn)), sx: Math.max(...g.map((m) => m.sx)), tp: mean("tp"), pr: mean("pr"), dt: mean("dt") });
    }
    return out;
  };
  // Bars closer than their own width cover each other: only the highest of each column can be seen.
  const columns = (list, a, b, w) => { const cell = ((b - a) * look.bar) / Math.max(200, w), top = new Map(); for (const v of list) { const k = Math.floor(v.x / cell); if (v.y != null && !(top.get(k)?.y >= v.y)) top.set(k, { x: (k + 0.5) * cell, y: v.y, real: v.x }); } return [...top.values()]; };
  let queue = [], all = true, turn = 0;
  function draw() {
    drawing = false;
    const [a, b] = window_(), { list, step } = rows(a, b), events = live() ? source.events.filter((e) => e.ts >= a - 2000 && e.ts <= b) : [];
    const use = thin(list), at = [];
    use.forEach((m, i) => {
      if (i && !state.stacked && m.t - (use[i - 1].last ?? use[i - 1].t) > Math.max(GAP, step * 2)) at.push({ gap: true, x: use[i - 1].t * 1000 + 1 });
      at.push({ m, x: state.stacked ? i * 1000 : m.t * 1000, real: m.t * 1000 });
    });
    const col = (k, f = (v) => v) => at.map((r) => ({ x: r.x, y: r.gap || r.m[k] == null ? null : f(r.m[k]), real: r.real }));
    const each = (k, f = (v) => v) => events.map((e) => ({ x: e.ts, y: e[k] == null ? null : f(e[k]) }));
    const hpa = (v) => v / 100, seconds = new Map();
    for (const e of events) { const s = Math.floor(e.ts / 1000) * 1000, v = seconds.get(s) ?? [0, 0]; v[0]++; v[1] += e.coincident ? 1 : 0; seconds.set(s, v); }
    const second = (k) => [...seconds].map(([x, v]) => ({ x, y: v[k] }));
    const M = { events: () => [col("ec"), col("cc")], sipm: () => [col("sm"), col("sx"), col("sn")], temp: () => [col("tp"), col("pr", hpa)], deadtime: () => [col("dt")] };
    const R = { events: () => [second(0), second(1)], sipm: () => [each("sipm")], temp: () => [each("temp"), each("pressure", hpa)], deadtime: () => [each("deadtime")] };
    const each_ = (p) => {
      if (!p.chart) return;
      let sets = state.range === 1 ? R[p.what]() : M[p.what]();
      if (state.range === 5) sets = [...sets, ...R[p.what]()];
      p.chart.data.datasets.forEach((d, i) => {
        d.data = sets[i] ?? [];
        const dim = state.emphasis && (state.emphasis === "second") !== !!d.rt, c = d.rt ? COLOURS.rt[p.what][i - WHAT[p.what][1].length] : p.colours[p.what][i];
        d.borderColor = d.pointBorderColor = d.pointBackgroundColor = dim ? rgba(c, 0.13) : c;
        d.backgroundColor = rgba(c, dim ? 0.08 : state.emphasis && d.rt ? 1 : (d.type === "bar" ? 0.7 : 0.5));
      });
      const x = p.chart.options.scales.x;
      const flat = state.stacked && at.length > 1 && !live();
      x.type = flat ? "linear" : "time";
      x.min = flat ? 0 : a; x.max = flat ? (use.length - 1) * 1000 : b;
      x.time = { unit: b - a <= 300_000 ? "second" : b - a <= 3_600_000 ? "minute" : b - a <= 86_400_000 ? "hour" : "day" };
      x.ticks.callback = flat ? (v) => (use[Math.round(v / 1000)] ? stamp(use[Math.round(v / 1000)].t * 1000) : "") : (v) => (x.time.unit === "day" ? dates("en-GB", { day: "numeric", month: "short", timeZone: zone }).format(v) : stamp(v));
      if (state.range === 5) p.chart.data.datasets.forEach((d) => { if (d.rt && d.type === "bar") d.data = columns(d.data, a, b, p.chart.width); });
      p.chart.update("none");
    };
    const fresh = all; // new charts are filled at once; after that, one at a time
    if (all) { all = false; queue = [...panel]; } else if (!queue.length) queue = [...panel];
    if (fresh) { for (const p of queue) each_(p); queue = []; }
    const mine = ++turn; // a newer drawing cancels what an older one had left to draw
    const one = () => { if (mine !== turn) return; const p = queue.shift(); if (p) each_(p); if (queue.length) setTimeout(() => requestAnimationFrame(one), 480); }; one();
    const m = source.minutes.filter((v) => (v.t + 60) * 1000 <= source.now() + 1000).at(-1);
    const say = { ec: m?.ec, cc: m?.cc, sm: m && `${m.sm.toFixed(1)} mV`, tp: m && `${m.tp.toFixed(1)} °C`, pr: m && `${(m.pr / 100).toFixed(1)} hPa`, t: stamp(source.now(), false) };
    if (!live()) say.t = dates("en-GB", { timeStyle: "medium", timeZone: zone }).format(source.now());
    $$("[data-stat]").forEach((e) => { const v = String(say[e.dataset.stat] ?? "—"); if (e.textContent !== v) e.textContent = v; });
    if (panel.some((p) => p.what === "terminal")) {
      const last = source.events.filter((e) => e.ts <= source.now()).slice(-60).map((e) => `${dates("en-GB", { timeStyle: "medium", timeZone: zone }).format(e.ts)}.${String(e.ts % 1000).padStart(3, "0")}  ${String(e.sipm).padStart(6)} mV  ${(e.pressure / 100).toFixed(1)} hPa  ${e.temp} °C  ${e.deadtime?.toFixed(6)} s`).join("\n");
      $$(".d-lines:not([hidden])").forEach((d) => { if (d.textContent !== last) { const end = d.scrollHeight - d.scrollTop - d.clientHeight < 30; d.textContent = last; if (end) d.scrollTop = d.scrollHeight; } });
    }
  }
  const later = () => { if (!drawing && seen && !document.hidden) { drawing = true; requestAnimationFrame(draw); } };
  const whole = () => { all = true; later(); }; // what the reader asks for changes in every chart at once

  function controls() {
    $$("[data-range]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.range === String(state.range))));
    $('[data-all="rt"]').hidden = state.range !== 5;
    $('[data-all="type"]').textContent = TYPES[state.global]; $('[data-all="rt"]').textContent = `RT: ${TYPES[state.rt]}`;
    const s = $(".d-status"); s.dataset.state = source.state; const label = s.querySelector("span"); if (label.textContent !== source.label) label.textContent = source.label;
  }
  async function go(r) {
    state.range = r; state.emphasis = null;
    $(".d-custom").hidden = r !== "custom";
    if (r === "custom" && !state.custom) {
      const end = source.now(), f = $(".d-custom");
      f.a.value = wall(end - 2 * 86_400_000); f.b.value = wall(end);
      state.custom = [end - 2 * 86_400_000, end];
    }
    panel.forEach((_, i) => build(i)); controls(); whole();
    root.classList.add("d-busy");
    try {
      if (typeof r !== "number" || r > 1440) hours ??= await source.long();
      else await source.want(r);
    } catch { /* what is there stays on the charts */ }
    root.classList.remove("d-busy");
    whole();
  }
  const next = (t) => { const k = Object.keys(TYPES); return k[(k.indexOf(t) + 1) % k.length]; };
  const pop = $(".d-pop");
  const open = (at, html) => { const r = root.getBoundingClientRect(), b = at.getBoundingClientRect(); pop.innerHTML = html; pop.hidden = false; pop.style.top = `${b.bottom - r.top + 6}px`; pop.style.right = `${Math.max(8, Math.min(r.width - 268, r.right - b.right))}px`; };
  function settings(at, which) {
    const colour = which.length === 1 && which[0].chart ? WHAT[which[0].what][1].map((n, k) => `<label>${n}<input type="color" data-c="${k}" value="${which[0].colours[which[0].what][k]}"></label>`).join("") : "";
    open(at, `<h4>${colour ? "Colors" : "Style"}</h4>${colour}<label>Dot size<input type="range" data-l="dot" min="0" max="8" step="1" value="${look.dot}"></label><label>Bar width<input type="range" data-l="bar" min="1" max="12" step="1" value="${look.bar}"></label><label>Curve<input type="range" data-l="tension" min="0" max="1" step="0.1" value="${look.tension}"></label>`);
    pop.oninput = (e) => { const { c, l } = e.target.dataset; if (l) look[l] = +e.target.value; else which[0].colours[which[0].what][c] = e.target.value; panel.forEach((_, i) => build(i)); whole(); };
  }
  function save(p) {
    const [a, b] = window_(), { list } = rows(a, b), raw = state.range === 1;
    const text = raw ? ["time_utc,sipm_mv,temperature_c,pressure_pa,dead_time_s", ...source.events.filter((e) => e.ts >= a && e.ts <= b).map((e) => [new Date(e.ts).toISOString(), e.sipm, e.temp, e.pressure, e.deadtime].join(","))]
      : ["start_utc,events_per_min,coincidences_per_min,sipm_avg_mv,sipm_min_mv,sipm_max_mv,temperature_c,pressure_pa,dead_time_per_detection_s", ...list.map((m) => [new Date(m.t * 1000).toISOString(), m.ec, m.cc, m.sm, m.sn, m.sx, m.tp, m.pr, m.dt].join(","))];
    const l = document.createElement("a"); l.href = URL.createObjectURL(new Blob([(source.state === "synthetic" ? "# synthetic data\n" : "") + text.join("\n") + "\n"], { type: "text/csv" }));
    l.download = `detector-${p.what}-${state.range}.csv`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 4000);
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) { if (!e.target.closest(".d-pop")) pop.hidden = true; return; }
    const { range: r, all, do: act } = b.dataset;
    if (r) return go(isNaN(r) ? r : +r);
    if (b.classList.contains("d-mode")) { state.stacked = !state.stacked; b.setAttribute("aria-checked", String(state.stacked)); return whole(); }
    if (b.classList.contains("d-theme")) { root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark"; panel.forEach((_, i) => build(i)); return whole(); }
    if (all === "look") return pop.hidden ? settings(b, panel) : (pop.hidden = true);
    if (all) { const k = all === "rt" ? "rt" : "global"; state[k] = next(state[k]); panel.forEach((p, i) => { p[all === "rt" ? "rt" : "type"] = state[k]; build(i); }); controls(); return whole(); }
    if (!act) return;
    const i = +b.closest("[data-slot]").dataset.slot, p = panel[i];
    if (act === "type" || act === "rt") { p[act] = next(p[act]); build(i); return whole(); }
    if (act === "look") return pop.hidden ? settings(b, [p]) : (pop.hidden = true);
    if (act === "save") return save(p);
    if (act === "info") return pop.hidden ? open(b, `<h4>${WHAT[p.what][0]}</h4><p>${WHAT[p.what][3]}</p>`) : (pop.hidden = true);
  });
  root.addEventListener("change", (e) => { const box = e.target.closest("[data-slot]"); if (e.target.matches(".d-grid select")) { panel[+box.dataset.slot].what = e.target.value; build(+box.dataset.slot); whole(); } });
  root.addEventListener("keydown", (e) => { if (e.key === "Escape") pop.hidden = true; });
  $(".d-custom").addEventListener("submit", (e) => { e.preventDefault(); const f = e.target, a = instant(f.a.value), b = instant(f.b.value); if (a < b) { state.custom = [a, b]; whole(); } });

  let seen = false, was = source.state;
  new IntersectionObserver((x) => { seen = x.at(-1).isIntersecting; later(); }).observe(root);
  source.on(() => { controls(); if (was !== source.state) { was = source.state; all = true; if (typeof state.range === "number" && state.range <= 1440) source.want(state.range).then(() => { all = true; later(); }, () => {}); } later(); /* from recorded to live the charts stay and change together */ });
  setInterval(() => { if (live()) later(); }, 2000); // four charts, one at a time
  await go(range);
  return { range: go, /** "second", "minute" or null: lights one kind of mark and quiets the other. */ emphasise(kind) { state.emphasis = kind; later(); } };
}
