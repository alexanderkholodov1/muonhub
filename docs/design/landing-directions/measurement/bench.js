// Work with the data: a question, the days chosen on the original, and an answer worked out here, with its steps.
import { dates } from "./detector/dates.js";
import { C, canvas, frame, mark, note } from "./figure.js";
import { arrive, run, settle } from "./motion.js";

const DAY0 = Date.UTC(2026, 10, 13, 5) / 86_400_000; // midnight at the first station
const el = (id) => document.getElementById(id), root = Math.sqrt, MINUS = "−", fmt = (n) => n.toLocaleString("en-US");
const signed = (v, d) => `${v < 0 ? MINUS : "+"}${Math.abs(v).toFixed(d)}`;
const table = (path) => fetch(path).then((r) => r.text()).then((t) => { const [head, ...rows] = t.trim().split(/\r?\n/).map((l) => l.split(",")); return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); });
const dayName = (d) => dates("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format((DAY0 + Math.floor(d)) * 86_400_000 + 1000);
const YEAR = Date.UTC(2026, 0, 1) / 86_400_000, PUBLISHED = [-0.085, -0.24];

export function benchScreen(set, save) {
  let ask = "hour", hours = null, all = null, sel = { from: 0, to: 47 }, out = null, of = null;
  let g = 0, halt = () => {}, reached = false; // g: 0, the points as they were recorded; 1, where the question puts them
  const mix = (a, b) => a + (b - a) * g;
  const play = () => { halt(); g = 0; chart.draw(); halt = run(1500, (k) => { g = k; chart.draw(); }); };
  const year = () => ask === "compare";
  const limit = () => (year() ? 365 : 47);
  Promise.all([table("../figure/data/usfq-hourly.csv"), table("../figure/data/all-hourly.csv")]).then(([a, b]) => {
    hours = a.map((v) => ({ x: Date.parse(v.hour_start_utc) / 86_400_000 + 1 / 48 - DAY0, start: v.hour_start_utc, n: +v.minutes_recorded, c: +v.counts, hpa: v.pressure_hpa ? +v.pressure_hpa : null, dead: v.dead_time_fraction ? +v.dead_time_fraction : null }));
    all = Object.values(Object.groupBy(b, (v) => v.recording)).map((rows) => ({ name: rows[0].recording, rows: rows.map((v) => ({ x: Date.parse(v.hour_start_utc) / 86_400_000 - 5 / 24 - YEAR, n: +v.minutes_recorded, c: +v.counts })) }));
    work();
  });
  const within = () => hours.filter((h) => h.x >= sel.from && h.x < sel.to);

  /* The questions: each returns what to draw, what to say, the steps and the rows to download. */
  const kept = (list, all_) => `Kept ${dayName(sel.from)} to ${dayName(sel.to - 0.01)}: ${fmt(list.length)} of ${fmt(all_)} hours, with 30 minutes or more.`;
  const QUESTIONS = {
    pressure() {
      const use = within().filter((h) => h.n >= 30 && h.hpa);
      if (use.length < 24) return null;
      const w = use.reduce((s, h) => s + h.c, 0), mx = use.reduce((s, h) => s + h.c * h.hpa, 0) / w, my = use.reduce((s, h) => s + h.c * Math.log(h.c / h.n), 0) / w;
      const xx = use.reduce((s, h) => s + h.c * (h.hpa - mx) ** 2, 0), b = use.reduce((s, h) => s + h.c * (h.hpa - mx) * (Math.log(h.c / h.n) - my), 0) / xx;
      const chi = use.reduce((s, h) => s + h.c * (Math.log(h.c / h.n) - my - b * (h.hpa - mx)) ** 2, 0) / (use.length - 2), e = root(Math.max(1, chi) / xx), beta = b * 100, err = e * 100;
      const off = (beta - PUBLISHED[0]) / err, seen = off < 2;
      return {
        mx, my, beta, err, use, value: `${signed(beta, 2)} ± ${err.toFixed(2)} %`, unit: "change of the count for each hPa",
        say: seen ? `These days are too few to tell this detector from those published, or from no effect at all.` : `Heavier air should let fewer particles through, as other detectors have measured. This one does not show it. Natural radioactivity may hide it; no one has checked yet.`,
        steps: [kept(use, hours.length), "Fitted a line to the logarithm of the weighted counts.", `± from chance alone (χ²/ν ${chi.toFixed(2)}). Temperature and dead time not corrected.`],
        rows: [["hour_start_utc", "pressure_hpa", "counts_per_minute", "uncertainty", "fitted"], ...use.map((h) => [h.start, h.hpa, (h.c / h.n).toFixed(3), (root(h.c) / h.n).toFixed(3), Math.exp(my + b * (h.hpa - mx)).toFixed(3)])],
      };
    },
    hour() {
      const use = within().filter((h) => h.n >= 30), bins = Array.from({ length: 24 }, () => ({ c: 0, n: 0 }));
      if (use.length < 48) return null;
      for (const h of use) { const v = bins[Math.floor((((h.x % 1) + 1) % 1) * 24)]; v.c += h.c; v.n += h.n; }
      if (bins.some((v) => !v.n)) return null;
      const c = bins.reduce((s, v) => s + v.c, 0), mean = c / bins.reduce((s, v) => s + v.n, 0);
      let a = 0, s = 0; bins.forEach((v, i) => { const d = v.c / v.n / mean - 1, w = ((i + 0.5) * Math.PI) / 12; a += (d * Math.cos(w)) / 12; s += (d * Math.sin(w)) / 12; });
      const wave = (h) => a * Math.cos((h * Math.PI) / 12) + s * Math.sin((h * Math.PI) / 12);
      const chi = bins.reduce((q, v, i) => q + ((v.c / v.n / mean - 1 - wave(i + 0.5)) * root(v.c)) ** 2, 0) / 21, size = Math.hypot(a, s) * 100, err = root(2 / c) * root(Math.max(1, chi)) * 100;
      const top = Math.round(((((Math.atan2(s, a) * 12) / Math.PI) % 24) + 24) % 24) % 24, seen = size > 3 * err;
      return {
        bins, mean, wave, seen, value: seen ? `${size.toFixed(2)} ± ${err.toFixed(2)} %` : "Not seen yet", unit: seen ? `above the mean at its highest, near ${String(top).padStart(2, "0")}:00` : `any daily change is hidden by chance (± ${err.toFixed(2)} %)`,
        say: seen ? "A small change that repeats every day. Temperature and pressure also follow the hour, so the next step is to separate them." : "These days are too few to tell. Take more of them and look again.",
        steps: [kept(use, hours.length), "Joined the hours of every day by their hour in Quito.", "Fitted one wave of 24 hours to them. ± from chance, widened by the scatter around the wave."],
        rows: [["hour_in_quito", "counts", "minutes", "change_from_mean_percent", "uncertainty_percent"], ...bins.map((v, i) => [i, v.c, v.n, ((v.c / v.n / mean - 1) * 100).toFixed(3), (100 / root(v.c)).toFixed(3)])],
      };
    },
    compare() {
      const every = all.map((r) => {
        const days = new Map();
        for (const h of r.rows) if (h.x >= sel.from && h.x < sel.to) { const d = Math.floor(h.x), v = days.get(d) ?? { d, n: 0, c: 0 }; v.n += h.n; v.c += h.c; days.set(d, v); }
        const list = [...days.values()].filter((v) => v.n >= 180), n = list.reduce((s, v) => s + v.n, 0), c = list.reduce((s, v) => s + v.c, 0), mean = c / n;
        const chi = list.reduce((s, v) => s + ((v.c / v.n - mean) / (root(v.c) / v.n)) ** 2, 0) / Math.max(1, list.length - 1);
        return { name: r.name, list, mean, c, chi };
      }).filter((s) => s.list.length), sets = every.filter((s) => s.list.length > 5), short = every.length - sets.length;
      if (!sets.length) return null;
      const calm = [...sets].sort((a, b) => a.chi - b.chi)[0];
      return {
        sets, value: calm.name === "HS-500A_2" ? "The first station" : calm.name, unit: sets.length > 1 ? `is the steadiest of ${sets.length}, each against its own mean` : "is the only one with enough days in this choice",
        say: `Each is compared only with itself. The days that stand apart are where to look.`,
        steps: ["Joined the hours into days. Kept days of three hours or more, in recordings of over five days.", "Divided each day by the mean of its recording.", `Corrected nothing.${short ? ` Left out, with five days or fewer: ${short}.` : ""}`],
        rows: [["recording", "day", "counts", "minutes", "ratio_to_own_mean", "uncertainty"], ...sets.flatMap((s) => s.list.map((v) => [s.name, new Date((YEAR + v.d) * 86_400_000).toISOString().slice(0, 10), v.c, v.n, (v.c / v.n / s.mean).toFixed(5), (1 / root(v.c)).toFixed(5)]))],
      };
    },
  };

  /* The original, never touched: the days outside the choice are only covered. */
  const orig = canvas(el("chart-orig"), (ctx, w, h) => {
    const y = year(), months = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    const f = (of = frame(ctx, w, h, { pad: [2, 2, 22, 56], x: y ? { min: 0, max: 365 } : { min: 0, max: 47, major: 7, minor: 1, label: dayName }, y: y ? { min: 0, max: 6, major: 99 } : { min: 136, max: 156, major: 10, minor: 2, label: String }, grid: false }));
    if (hours) f.clip(() => {
      if (y) all.forEach((r, i) => { const row = f.H / all.length; ctx.fillStyle = i ? C.pale : C.blue; const seen = new Set(); for (const v of r.rows) { const d = Math.floor(v.x); if (!seen.has(d)) { seen.add(d); ctx.fillRect(f.sx(d), f.t + row * i + 1.5, f.sx(1) - f.sx(0) + 0.4, row - 3); } } });
      else { ctx.strokeStyle = C.blue; ctx.lineWidth = 1; ctx.lineJoin = "round"; ctx.beginPath(); let before = -9; for (const v of hours) { if (v.n < 10) continue; const x = f.sx(v.x), at = f.sy(v.c / v.n); if (v.x - before > 0.1) ctx.moveTo(x, at); else ctx.lineTo(x, at); before = v.x; } ctx.stroke(); }
      ctx.fillStyle = "#e4ebf2cc"; ctx.fillRect(f.l, f.t, f.sx(sel.from) - f.l, f.H); ctx.fillRect(f.sx(sel.to), f.t, f.l + f.W - f.sx(sel.to), f.H);
    });
    f.edge();
    if (y) months.forEach((m, i) => note(ctx, "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[i], f.sx(m + 15), f.t + f.H + 13, { align: "center" }));
    for (const v of [sel.from, sel.to]) { const x = Math.max(f.l + 1, Math.min(f.l + f.W - 1, f.sx(v))); ctx.fillStyle = C.copper; ctx.fillRect(x - 1, f.t, 2, f.H); ctx.beginPath(); ctx.roundRect(x - 5, f.t + f.H / 2 - 12, 10, 24, 3); ctx.fill(); ctx.fillStyle = "#fff"; ctx.fillRect(x - 1.5, f.t + f.H / 2 - 6, 1, 12); ctx.fillRect(x + 0.5, f.t + f.H / 2 - 6, 1, 12); }
  });

  const DRAW = {
    pressure(ctx, w, h) {
      const f = frame(ctx, w, h, { pad: [30, 2, 30, 56], x: { min: 760, max: 770, major: 2, minor: 0.5, label: (v) => `${v} hPa` }, y: { min: 140, max: 152, major: 2, minor: 0.5, label: String } });
      note(ctx, "Counts per minute in each hour, against the air pressure", f.l, 12, { colour: C.ink, weight: 640 });
      f.clip(() => {
        const at = (beta, p) => Math.exp(out.my + (beta / 100) * (p - out.mx)), curve = (beta) => { for (let p = 760; p <= 770; p += 0.5) ctx.lineTo(f.sx(p), f.sy(at(beta, p))); };
        ctx.fillStyle = "#b05a2624"; ctx.beginPath(); for (let p = 760; p <= 770; p += 0.5) ctx.lineTo(f.sx(p), f.sy(at(PUBLISHED[0], p))); for (let p = 770; p >= 760; p -= 0.5) ctx.lineTo(f.sx(p), f.sy(at(PUBLISHED[1], p))); ctx.fill();
        ctx.setLineDash([6, 4]); ctx.strokeStyle = C.copper; ctx.lineWidth = 1.5; for (const b of PUBLISHED) { ctx.beginPath(); curve(b); ctx.stroke(); } ctx.setLineDash([]);
        ctx.globalAlpha = 0.5; const span = Math.max(1, sel.to - sel.from); for (const v of out.use) mark(ctx, mix(f.l + ((v.x - sel.from) / span) * f.W, f.sx(v.hpa)), f.sy(v.c / v.n), 0, { colour: C.pale, size: 2 }); ctx.globalAlpha = 1;
        const group = new Map(); for (const v of out.use) { const g = Math.round(v.hpa), q = group.get(g) ?? { c: 0, n: 0, p: 0 }; q.c += v.c; q.n += v.n; q.p += v.hpa * v.n; group.set(g, q); }
        ctx.strokeStyle = C.blue; ctx.lineWidth = 2.25; ctx.beginPath(); curve(out.beta * g); ctx.stroke(); ctx.globalAlpha = Math.max(0, g * 3 - 2);
        for (const q of group.values()) { mark(ctx, f.sx(q.p / q.n), f.sy(q.c / q.n), (root(q.c) / q.n) * (f.sy(0) - f.sy(1)), { colour: C.blue, size: 4.5, width: 1.75 }); hits.push([f.sx(q.p / q.n), f.sy(q.c / q.n), `${(q.p / q.n).toFixed(1)} hPa, ${(q.c / q.n).toFixed(1)} ± ${(root(q.c) / q.n).toFixed(1)} a minute`]); } ctx.globalAlpha = 1;
      });
      note(ctx, "this detector", f.l + 14, f.t + 18, { colour: C.blue, weight: 640, ground: "#ffffffd9" }); note(ctx, "range of published values", f.l + f.W - 14, f.t + f.H - 18, { colour: C.copper, weight: 640, align: "right", ground: "#ffffffd9" });
      f.edge();
    },
    hour(ctx, w, h) {
      const f = frame(ctx, w, h, { pad: [30, 2, 30, 62], x: { min: 0, max: 24, major: 3, label: (v) => `${String(v % 24).padStart(2, "0")}:00` }, y: { min: -0.8, max: 0.8, major: 0.4, label: (v) => (v ? `${signed(v, 1)} %` : "mean") } });
      note(ctx, "Counts at each hour of the day in Quito, against the mean", f.l, 12, { colour: C.ink, weight: 640 });
      // Night, from six to six: near the equator it hardly changes in the year.
      for (const [a, z] of [[0, 6], [18, 24]]) { const n = ctx.createLinearGradient(f.sx(a), 0, f.sx(z), 0); n.addColorStop(a ? 0 : 1, "#154a8c00"); n.addColorStop(a ? 1 : 0, "#154a8c2e"); ctx.fillStyle = n; ctx.fillRect(f.sx(a), f.t, f.sx(z) - f.sx(a), f.H); }
      note(ctx, "night", f.l + 14, f.t + f.H - 16, { colour: C.blue }); note(ctx, "night", f.l + f.W - 14, f.t + f.H - 16, { colour: C.blue, align: "right" });
      f.clip(() => {
        ctx.beginPath(); for (let t = 0; t <= 24.01; t += 0.2) ctx.lineTo(f.sx(t), f.sy(out.wave(t) * 100 * g));
        ctx.strokeStyle = C.copper; ctx.globalAlpha = out.seen ? 1 : 0.35; ctx.lineWidth = 3; ctx.stroke(); ctx.globalAlpha = 1;
        out.bins.forEach((v, i) => { const y = v.c / v.n / out.mean - 1, x = f.sx(i + 0.5), at = f.sy(y * 100 * g); mark(ctx, x, at, (100 / root(v.c)) * (f.sy(0) - f.sy(1)), { colour: C.blue, size: 4.5, width: 1.75 }); hits.push([x, at, `${String(i).padStart(2, "0")}:00 to ${String(i + 1).padStart(2, "0")}:00, ${signed(y * 100, 2)} ± ${(100 / root(v.c)).toFixed(2)} %`]); });
      });
      f.edge();
    },
    compare(ctx, w, h) {
      const L = 128, n = out.sets.length, row = (h - 56) / n; let f;
      note(ctx, "Counts each day, from 6 % below to 6 % above its own mean", L, 12, { colour: C.ink, weight: 640 });
      out.sets.forEach((s, i) => {
        const last = i === n - 1;
        f = frame(ctx, w, h, { pad: [28 + row * i, 78, h - 28 - row * (i + 1) + (last ? 0 : 4), L], x: { min: sel.from, max: Math.max(sel.from + 1, sel.to) }, y: { min: 94, max: 106, major: 6 }, base: false });
        f.clip(() => { for (const v of s.list) {
          const x = f.sx(v.d + 0.5), at = (100 * v.c) / v.n / s.mean;
          if (at > 94 && at < 106) mark(ctx, x, f.sy(mix(100, at)), (100 / root(v.c)) * (f.sy(0) - f.sy(1)), { colour: C.blue, size: 2 });
          if (at > 94 && at < 106) hits.push([x, f.sy(at), `${dates("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format((YEAR + v.d) * 86_400_000)}, ${signed(at - 100, 1)} %`]);
          else { const up = at > 100 ? 1 : -1, tip = up > 0 ? f.t + 3 : f.t + f.H - 3; ctx.fillStyle = C.copper; ctx.beginPath(); ctx.moveTo(x, tip); ctx.lineTo(x - 5, tip + 9 * up); ctx.lineTo(x + 5, tip + 9 * up); ctx.fill(); note(ctx, `${at > 100 ? "+" : MINUS}${Math.abs(at - 100).toFixed(0)} %`, x + 9, tip + 7 * up, { colour: C.copper, weight: 640 }); }
        } });
        f.edge();
        note(ctx, s.name === "HS-500A_2" ? "First station" : s.name, L - 10, f.t + f.H / 2, { align: "right", colour: C.ink, weight: 620 }); note(ctx, `${s.mean.toFixed(1)}/min`, f.l + f.W + 8, f.t + f.H / 2);
      });
      [sel.from, (sel.from + sel.to) / 2, sel.to].forEach((d, i) => note(ctx, dates("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format((YEAR + Math.min(364, Math.floor(d))) * 86_400_000), f.sx(d), h - 12, { align: ["left", "center", "right"][i] }));
    },
  };
  let hits = [], pointer = null; // what can be read under the pointer
  arrive(el("work"), () => { reached = true; play(); }, () => { reached = false; halt(); g = 0; chart.draw(); });
  const chart = canvas(el("chart-work"), (ctx, w, h) => {
    hits = [];
    if (out) {
      DRAW[ask](ctx, w, h);
      const near = pointer && hits.map((v) => [Math.hypot(v[0] - pointer.x, (v[1] - pointer.y) * 0.35), v]).sort((a, b) => a[0] - b[0])[0];
      if (near?.[0] < 40) { const [x, y, text] = near[1], left = x > w * 0.6; ctx.strokeStyle = C.copper; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.stroke(); note(ctx, text, x + (left ? -18 : 18), y - 24 < 30 ? y + 24 : y - 24, { align: left ? "right" : "left", colour: "#fff", ground: C.ink.slice(0, 7), weight: 600 }); }
      return;
    }
    const f = frame(ctx, w, h, { pad: [30, 2, 30, 56], x: { min: 0, max: 1 }, y: { min: 0, max: 1, major: 9 } }); f.edge();
    note(ctx, hours ? "Too few days for this question. Widen the choice above." : "Loading the original", f.l + f.W / 2, f.t + f.H / 2, { align: "center", colour: C.ink });
  });
  el("chart-work").addEventListener("pointermove", (e) => { const b = el("chart-work").getBoundingClientRect(); pointer = { x: e.clientX - b.left, y: e.clientY - b.top }; chart.draw(); });
  el("chart-work").addEventListener("pointerleave", () => { pointer = null; chart.draw(); });
  function work() {
    if (!hours) return;
    out = QUESTIONS[ask]();
    set("w-value", out?.value ?? "Not enough days"); set("w-unit", out?.unit ?? "Choose more of them on the original.");
    set("w-say", out?.say ?? "");
    el("w-save").disabled = !out; el("chart-work").setAttribute("aria-label", out ? `${out.value}, ${out.unit}. ${out.say}` : "");
    const o = el("chart-orig"); o.setAttribute("aria-valuemax", limit()); o.setAttribute("aria-valuenow", Math.round(sel.from)); o.setAttribute("aria-valuetext", `day ${Math.round(sel.from) + 1} to day ${Math.round(sel.to)}`);
    orig.draw(); chart.draw();
  }
  const tabs = [...document.querySelectorAll("[data-ask]")];
  const choose = (name) => {
    const was = year(); ask = name; if (was !== year()) sel = { from: 0, to: limit() };
    tabs.forEach((b) => { b.setAttribute("aria-selected", String(b.dataset.ask === name)); b.tabIndex = b.dataset.ask === name ? 0 : -1; }); work(); if (reached) play(); settle(el("w-value"));
  };
  tabs.forEach((b, i) => {
    b.addEventListener("click", () => choose(b.dataset.ask));
    b.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); choose(n.dataset.ask); } });
  });
  /* Drag an edge, or the whole choice from its middle. */
  let hold = null; const c = el("chart-orig");
  const dayAt = (e) => of.value(e.clientX - c.getBoundingClientRect().left);
  c.addEventListener("pointerdown", (e) => { const d = dayAt(e), near = (14 / of.W) * limit(); hold = Math.abs(d - sel.from) < near ? "from" : Math.abs(d - sel.to) < near ? "to" : d > sel.from && d < sel.to && sel.to - sel.from < limit() ? { d, ...sel } : d < (sel.from + sel.to) / 2 ? "from" : "to"; c.setPointerCapture(e.pointerId); drag(e); });
  const drag = (e) => {
    if (!hold) return;
    const d = Math.round(Math.max(0, Math.min(limit(), dayAt(e))));
    if (hold === "from") sel.from = Math.min(d, sel.to - 1); else if (hold === "to") sel.to = Math.max(d, sel.from + 1);
    else { const by = Math.round(Math.max(-hold.from, Math.min(limit() - hold.to, dayAt(e) - hold.d))); sel = { from: hold.from + by, to: hold.to + by }; }
    work();
  };
  c.addEventListener("pointermove", drag); for (const n of ["pointerup", "pointercancel"]) c.addEventListener(n, () => { hold = null; });
  c.addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); if (e.shiftKey) sel.to = Math.max(sel.from + 1, Math.min(limit(), sel.to + d)); else sel.from = Math.max(0, Math.min(sel.to - 1, sel.from + d)); work(); });
  el("w-save").addEventListener("click", () => {
    if (!out) return;
    save(`muonhub-${ask}.csv`, [`# MuonHub, CC BY 4.0. ${document.querySelector(`[data-ask=${ask}]`).textContent}`, `# Result: ${out.value}, ${out.unit}`, ...out.steps.map((s, i) => `# Step ${i + 1}: ${s}`), ...out.rows.map((r) => r.join(","))].join("\n") + "\n");
  });
}
