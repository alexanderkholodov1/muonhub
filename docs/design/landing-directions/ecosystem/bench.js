// The bench: analyses that run here, on the detector's record, and leave it as it was.
import { C, canvas, clock, day, fmt, frame, mark, note } from "./figure.js";
import { feed, onFeed } from "./feed.js";
import { minutes } from "./precision.js";

const root = Math.sqrt;
const deadOf = (m) => (m.dead === null ? null : (m.c * m.dead) / 60);

export function bench(el, tools, recipe, say, button, toast) {
  let tool = "raw", pick = null, spot = null, all = null, older = [], box = null, count = 0;
  minutes.then(({ c }) => { all = new Array(256).fill(0); for (const v of c) if (v) all[v]++; view.draw(); });
  fetch("../alive/data/recent.json").then((r) => r.json()).then((r) => { older = r.events.map((e) => ({ ts: e[0], mv: e[1] })); view.draw(); });
  const span = () => { const t1 = (feed.minutes.at(-1)?.t ?? 0) / 60 + 1; return [t1 - 60, t1]; };
  const source = () => (feed.live ? "The last hour at USFQ" : `An hour of ${day((feed.minutes.at(-1)?.t ?? 0) * 1000)}`);
  const pulses = () => { const from = feed.events[0]?.ts ?? Infinity; return [...older.filter((e) => e.ts < from), ...feed.events].filter((e) => e.mv > 0); };
  const tip = (ctx, f, x, y, text) => { const right = x > f.l + f.W * 0.7; note(ctx, text, x + (right ? -13 : 13), Math.max(f.t + 16, y), { align: right ? "right" : "left", ground: "#fff", colour: C.ink, weight: 680 }); };

  function hour(ctx, w, h, fix) {
    const [a, b] = span(), M = feed.minutes, use = fix ? M.filter((m) => m.dead !== null) : M;
    const value = (m) => (fix && m.dead !== null ? m.c / (1 - deadOf(m)) : m.c), scale = (m) => value(m) / m.c || 1;
    const f = (box = frame(ctx, w, h, { pad: [6, 2, 26, 40], x: { min: a, max: b + 1, major: w < 600 ? 20 : 10, minor: 1, label: (v) => (M.length ? clock(v * 60_000) : "") }, y: { min: 90, max: 220, major: 20, minor: 5, label: String }, ground: false }));
    if (use.length) f.clip(() => {
      const n = use.length, total = use.reduce((s, m) => s + m.c, 0) / n, mean = use.reduce((s, m) => s + value(m), 0) / n, e = root(total) * (mean / total);
      ctx.fillStyle = "#9cc4ee59"; ctx.fillRect(f.l, f.sy(mean + e), f.W, f.sy(mean - e) - f.sy(mean + e));
      ctx.strokeStyle = C.blue; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(f.l, f.sy(mean)); ctx.lineTo(f.l + f.W, f.sy(mean)); ctx.stroke();
      const chosen = pick === null ? null : use.reduce((m, v) => (Math.abs(v.t / 60 + 0.5 - pick) < Math.abs(m.t / 60 + 0.5 - pick) ? v : m));
      for (const m of use) {
        const x = f.sx(m.t / 60 + 0.5), hot = m === chosen;
        if (fix) { mark(ctx, x, f.sy(m.c), 0, { colour: C.pale, size: 2.6 }); ctx.strokeStyle = "#8fb4da80"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, f.sy(m.c)); ctx.lineTo(x, f.sy(value(m))); ctx.stroke(); }
        mark(ctx, x, f.sy(value(m)), root(m.c) * scale(m) * (f.sy(0) - f.sy(1)), { colour: hot ? C.copper : C.blue, size: hot ? 5 : 3.6, width: 1.6, open: fix });
      }
      note(ctx, `mean ${mean.toFixed(1)} ± ${(e / root(n)).toFixed(1)}`, f.l + f.W - 14, f.t + 18, { align: "right", ground: "#fffffff0", colour: C.blue, weight: 680 });
      if (chosen) tip(ctx, f, f.sx(chosen.t / 60 + 0.5), f.sy(value(chosen) + root(chosen.c) * 1.4) - 12, `${clock(chosen.t * 1000)}   ${Math.round(value(chosen))} ± ${Math.round(root(chosen.c) * scale(chosen))}`);
    });
    f.edge(); count = use.length;
  }
  const TOOLS = {
    raw: {
      steps: () => [source(), "As recorded"],
      say: "Counts per minute. By chance alone, about two of every three minutes fall inside the band. The detector counts charged particles and gamma rays, and many may come from natural radioactivity.",
      draw: (ctx, w, h) => hour(ctx, w, h, false),
      csv: () => ["minute_start_utc,counts,uncertainty_sqrt_n,pressure_hpa,temperature_c", ...feed.minutes.map((m) => [new Date(m.t * 1000).toISOString().slice(0, 16) + "Z", m.c, root(m.c).toFixed(2), m.hpa?.toFixed(2) ?? "", m.temp ?? ""].join(","))],
      name: "last-hour",
    },
    dead: {
      steps: () => [source(), "Dead time, as the detector reports it", "Corrected view"],
      say: "After each detection the electronics are busy for a moment. The squares estimate what it would have counted while always listening; the pale dots are the original. The reported dead time is still to be verified.",
      draw: (ctx, w, h) => hour(ctx, w, h, true),
      csv: () => ["minute_start_utc,counts_recorded,dead_time_fraction,counts_corrected,uncertainty", ...feed.minutes.filter((m) => m.dead !== null).map((m) => { const d = deadOf(m); return [new Date(m.t * 1000).toISOString().slice(0, 16) + "Z", m.c, d.toFixed(4), (m.c / (1 - d)).toFixed(2), (root(m.c) / (1 - d)).toFixed(2)].join(","); })],
      name: "last-hour-dead-time",
    },
    chance: {
      steps: () => ["46 days at USFQ, as recorded", "Group equal counts", "Against pure chance"],
      say: "How many minutes held each count. The dashed line is calculated: what pure chance gives for the same mean. The record follows it closely, so most of what changes from minute to minute is chance.",
      draw(ctx, w, h) {
        const f = (box = frame(ctx, w, h, { pad: [6, 2, 26, 52], x: { min: 98, max: 196, major: 10, minor: 2, label: String }, y: { min: 0, max: 2500, major: 500, minor: 100, label: fmt }, ground: false }));
        if (all) f.clip(() => {
          const N = all.reduce((s, v) => s + v, 0), mean = all.reduce((s, v, i) => s + v * i, 0) / N, P = [Math.exp(-mean)];
          for (let i = 1; i < 256; i++) P[i] = (P[i - 1] * mean) / i;
          const g = ctx.createLinearGradient(0, f.t, 0, f.t + f.H); g.addColorStop(0, "#1f63c0"); g.addColorStop(1, "#86c5ef");
          const i0 = pick === null ? -1 : Math.round(pick);
          for (let i = 98; i <= 196; i++) { ctx.fillStyle = i === i0 ? C.copper : g; const x = f.sx(i - 0.5); ctx.fillRect(x + 0.6, f.sy(all[i]), f.sx(i + 0.5) - x - 1.2, f.t + f.H - f.sy(all[i])); }
          ctx.setLineDash([7, 5]); ctx.strokeStyle = C.copper; ctx.lineWidth = 2.5; ctx.beginPath(); for (let i = 96; i <= 198; i++) ctx.lineTo(f.sx(i), f.sy(P[i] * N)); ctx.stroke(); ctx.setLineDash([]);
          note(ctx, "pure chance, calculated", f.sx(166), f.sy(1000), { colour: C.copper, weight: 680 });
          if (all[i0]) tip(ctx, f, f.sx(i0), f.sy(Math.max(all[i0], P[i0] * N)) - 14, `${i0} counts   ${fmt(all[i0])} minutes, ${fmt(Math.round(P[i0] * N))} by chance`);
        });
        f.edge(); count = 99;
      },
      csv: () => ["counts_per_minute,minutes", ...(all ?? []).map((v, i) => [i, v]).filter(([, v]) => v).map((v) => v.join(","))],
      name: "distribution",
    },
    pulses: {
      steps: () => ["The latest detections at USFQ", "Group by height", "Pulses per 0.1 mV"],
      say: () => `The height of the latest ${fmt(pulses().length)} pulses, in millivolts, both scales logarithmic. Most are small; a rare one is a hundred times higher. Telling which particle made a pulse takes more than one sensor.`,
      draw(ctx, w, h) {
        const f = (box = frame(ctx, w, h, { pad: [6, 2, 26, 52], x: { min: -0.6, max: 3, major: 1, minor: 0.5, label: (v) => `${fmt(10 ** v)} mV` }, y: { min: 0.001, max: 1000, log: true, major: 1, ticks: [0.001, 0.01, 0.1, 1, 10, 100, 1000], minorTicks: [], label: String }, ground: false }));
        // The detector writes heights in steps of 0.1 mV: every group holds whole steps, and is divided by how many it holds.
        const edges = [3]; while (edges.at(-1) < 10000) edges.push(Math.max(edges.at(-1) + 1, Math.round(edges.at(-1) * 1.32)));
        const bins = edges.slice(1).map((b, i) => ({ a: edges[i], b, n: 0 })), group = (mv) => bins.find((v) => Math.round(mv * 10) < v.b && Math.round(mv * 10) >= v.a), at = (v) => f.sx(Math.log10((v - 0.5) / 10));
        for (const e of pulses()) { const v = group(e.mv); if (v) v.n++; }
        f.clip(() => {
          const g = ctx.createLinearGradient(0, f.t, 0, f.t + f.H); g.addColorStop(0, "#1f63c0"); g.addColorStop(1, "#86c5ef");
          const p = pick === null ? null : bins.find((v) => pick >= Math.log10((v.a - 0.5) / 10) && pick < Math.log10((v.b - 0.5) / 10));
          for (const v of bins) { if (!v.n) continue; const x = at(v.a), wide = at(v.b) - x, k = v.b - v.a, n = v.n / k, e = root(v.n) / k; ctx.fillStyle = v === p ? C.copper : g; ctx.fillRect(x + 1, f.sy(n), wide - 2, f.t + f.H - f.sy(n)); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x + wide / 2, f.sy(n + e)); ctx.lineTo(x + wide / 2, f.sy(Math.max(0.001, n - e))); ctx.stroke(); }
          if (p?.n) tip(ctx, f, (at(p.a) + at(p.b)) / 2, f.sy((p.n + root(p.n)) / (p.b - p.a)) - 14, `${p.b - p.a > 1 ? `${(p.a / 10).toFixed(1)} to ` : ""}${((p.b - 1) / 10).toFixed(1)} mV   ${p.n} ${p.n === 1 ? "pulse" : "pulses"}`);
          note(ctx, "pulses for each 0.1 mV", f.l + f.W - 14, f.t + 18, { align: "right", ground: "#fffffff0", colour: C.blue, weight: 680 });
        });
        f.edge(); count = 30;
      },
      csv: () => ["time_utc,pulse_mv", ...pulses().map((e) => `${new Date(e.ts).toISOString()},${e.mv}`)],
      name: "pulses",
    },
  };
  const view = canvas(el, (ctx, w, h) => TOOLS[tool].draw(ctx, w, h));
  const tell = () => {
    const t = TOOLS[tool], s = typeof t.say === "string" ? t.say : t.say(), steps = [...t.steps(), "Original unchanged"];
    if (say.textContent !== s) say.textContent = s;
    if (recipe.textContent !== steps.join("")) recipe.replaceChildren(...steps.map((v, i) => Object.assign(document.createElement("li"), { textContent: v, className: i === steps.length - 1 ? "kept" : "" })));
  };
  tools.addEventListener("click", (e) => { const b = e.target.closest("[data-tool]"); if (!b) return; tool = b.dataset.tool; pick = spot = null; tools.querySelectorAll("button").forEach((v) => v.setAttribute("aria-pressed", String(v === b))); tell(); view.draw(); });
  const aim = (e) => { spot = e.clientX - el.getBoundingClientRect().left; pick = box.value(spot); view.draw(); };
  el.addEventListener("pointermove", aim); el.addEventListener("pointerdown", aim);
  el.addEventListener("pointerleave", () => { pick = spot = null; view.draw(); });
  el.addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d || !box) return; e.preventDefault(); spot = Math.max(box.l + 1, Math.min(box.l + box.W - 1, (spot ?? box.l + box.W / 2) + (d * box.W) / Math.max(20, count))); pick = box.value(spot); view.draw(); });
  button.addEventListener("click", () => {
    const t = TOOLS[tool], rows = t.csv(); if (rows.length < 2) return toast("The data are still loading.");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.join("\n") + "\n"], { type: "text/csv" })); a.download = `muonhub-usfq-${t.name}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`${fmt(rows.length - 1)} rows saved.`);
  });
  onFeed(() => { tell(); if (view.w) view.draw(); });
}
