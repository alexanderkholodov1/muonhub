import { C, DARK, FONT, canvas, clock, day, fmt, frame, mark, note, still, whileSeen } from "./figure.js";
import { feed, onFeed, recorded, shownNow } from "./feed.js";
import { QUITO, earth } from "./earth.js";
import { sheets } from "./sheet.js";
import { volcano } from "./volcano.js";
import { mount } from "../alive/detector/detector.js";
import { live, recorded as replay } from "../alive/detector/sources.js";

const $ = (s) => document.querySelector(s);
const el = (id) => document.getElementById(id);
const set = (id, text) => { if (el(id).textContent !== text) el(id).textContent = text; };
const MINUS = "−";
const signed = (v, d = 0) => v.toFixed(d).replace("-", MINUS);
const root = Math.sqrt;

/* The bar: a scale of the page, and the last minute of the detector. */
const ruler = canvas(el("ruler"), (ctx, w, h) => {
  const page = document.documentElement.scrollHeight - innerHeight, at = page > 0 ? Math.min(1, scrollY / page) : 0;
  ctx.strokeStyle = C.ink;
  ctx.beginPath();
  ctx.moveTo(0, h - 0.5);
  ctx.lineTo(w, h - 0.5);
  const n = w > 900 ? 100 : 50;
  for (let i = 1; i < n; i++) { const x = Math.round((i / n) * w) + 0.5; ctx.moveTo(x, h); ctx.lineTo(x, h - (i % (n / 10) ? 4 : 8)); }
  ctx.stroke();
  ctx.fillStyle = C.copper;
  ctx.fillRect(0, h - 3, at * w, 3);
});
addEventListener("scroll", () => ruler.draw(), { passive: true });

/* The first screen. */
earth(el("earth"), el("over"), el("stage"), el("plate"));

const strip = canvas(el("strip"), (ctx, w, h) => {
  const now = shownNow(), span = w < 700 ? 30 : 60, end = now ?? 0;
  const f = frame(ctx, w, h, {
    pad: [2, 1, 25, 46],
    x: { min: end / 1000 - span, max: end / 1000, major: 10, minor: 1, label: (v) => (now === null ? "" : clock(v * 1000, true)) },
    y: { min: 0.2, max: 100, log: true, major: 1, ticks: [1, 10], minorTicks: [0.3, 0.5, 2, 5, 20, 50], label: (v) => String(v) },
    grid: false,
  });
  if (now === null) note(ctx, "Connecting to the detector in Quito", f.l + f.W / 2, f.t + f.H / 2, { align: "center" });
  f.clip(() => {
    ctx.lineWidth = w < 700 ? 2 : 3;
    for (const e of feed.events) {
      if (e.mv === null) continue;
      const age = now - e.ts;
      if (age < 0 || age > span * 1000) continue;
      const x = f.sx(e.ts / 1000), fresh = still.matches ? 0 : Math.max(0, 1 - age / 2500), y = f.sy(Math.max(0.21, e.mv));
      ctx.strokeStyle = age < 2500 ? C.copper : C.blue;
      ctx.beginPath();
      ctx.moveTo(x, f.t + f.H);
      ctx.lineTo(x, fresh > 0.9 ? y + (f.t + f.H - y) * ((fresh - 0.9) * 10) : y);
      ctx.stroke();
    }
  });
  f.edge();
});
let slow = 0;
whileSeen(el("strip"), (t) => { if (t - slow > (still.matches ? 1000 : 30)) { slow = t; strip.draw(); } });

const STATE = { connecting: "Connecting", live: "Recording now", quiet: "Recorded", unavailable: "Recorded" };
onFeed(() => {
  const last = feed.minutes.at(-1);
  document.body.classList.toggle("is-live", feed.live);
  if (!last) return;
  const when = clock(last.t * 1000), date = day(last.t * 1000);
  $("#tag span").textContent = feed.live ? STATE.live : `Recorded on ${date}`;
  set("p-value", String(last.c));
  set("p-err", `± ${Math.round(root(last.c))}`);
  set("p-time", when);
  set("p-hpa", last.hpa === null ? "not sent" : `${last.hpa.toFixed(1)} hPa`);
  set("bar-value", `${last.c} ± ${Math.round(root(last.c))}`);
  set("bar-unit", feed.live ? `counts in the minute from ${when}` : `counts in one minute, ${date}`);
  set("strip-say", feed.live ? "Each line is one detection, as tall as its pulse in mV, shown some seconds later." : `The detector ${feed.state === "quiet" ? "is not sending now" : "cannot be reached now"}. Recorded on ${date}, height in mV.`);
  set("hour-tag", feed.live ? "Recording now" : `Recorded on ${date}`);
  hour.draw();
  read(null);
  latest();
});

/* The last hour. */
let view = "raw", picked = null;
const deadOf = (m) => (m.dead === null ? null : (m.c * m.dead) / 60);
const corrected = (m) => view !== "raw" && m.dead !== null; // an unknown dead time is never taken as zero
const valueOf = (m) => (corrected(m) ? m.c / (1 - deadOf(m)) : m.c);
const errorOf = (m) => (corrected(m) ? root(m.c) / (1 - deadOf(m)) : root(m.c));
const span = () => { const t1 = (feed.minutes.at(-1)?.t ?? 0) / 60 + 1; return [t1 - 60, t1]; };
const minuteLabel = (v) => (feed.minutes.length ? clock(v * 60_000) : "");
let hourFrame = null;
const hour = canvas(el("chart-hour"), (ctx, w, h) => {
  const [a, b] = span();
  const f = (hourFrame = frame(ctx, w, h, { pad: [8, 2, 28, 44], x: { min: a, max: b + 1, major: w < 600 ? 20 : 10, minor: 1, label: minuteLabel }, y: { min: 80, max: 230, major: 20, minor: 5, label: String } }));
  if (feed.minutes.length) f.clip(() => {
    const used = feed.minutes.filter((m) => view === "raw" || corrected(m)), n = used.length || 1;
    const total = used.reduce((s, m) => s + m.c, 0) / n, mean = used.reduce((s, m) => s + valueOf(m), 0) / n, e = root(total) * (mean / total || 1);
    ctx.fillStyle = "#d9e6f3a6";
    ctx.fillRect(f.l, f.sy(mean + e), f.W, f.sy(mean - e) - f.sy(mean + e));
    ctx.strokeStyle = C.blue;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(f.l, f.sy(mean)); ctx.lineTo(f.l + f.W, f.sy(mean)); ctx.stroke();
    const chosen = picked ?? feed.minutes.length - 1;
    feed.minutes.forEach((m, i) => {
      const x = f.sx(m.t / 60 + 0.5);
      if (view !== "raw") mark(ctx, x, f.sy(m.c), 0, { colour: C.pale, size: 2.5 });
      if (i === chosen) { ctx.strokeStyle = C.copper; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + f.H); ctx.stroke(); }
      mark(ctx, x, f.sy(valueOf(m)), root(m.c) * (f.sy(0) - f.sy(1)) * (valueOf(m) / m.c || 1), { colour: i === chosen ? C.copper : C.blue, size: i === chosen ? 4.5 : 3.25, open: corrected(m) });
    });
    if (used.length) note(ctx, `mean ${mean.toFixed(1)} ± ${(e / root(n)).toFixed(1)}`, f.l + f.W - 16, f.t + 20, { align: "right", ground: "#fff", colour: C.blue, weight: 620 });
  });
  f.edge();
});
function read(i) {
  picked = i;
  const m = feed.minutes[i ?? feed.minutes.length - 1];
  if (!m) return;
  const v = Math.round(valueOf(m)), e = Math.round(errorOf(m)), fixed = corrected(m), f = ((deadOf(m) ?? 0) * 100).toFixed(1);
  set("r-value", String(v)); set("r-err", `± ${e}`); set("r-e", `± ${e}`);
  set("r-time", `${clock(m.t * 1000)} to ${clock(m.t * 1000 + 60_000)}`);
  set("r-state", fixed ? "Corrected for dead time" : view === "raw" ? "As recorded" : "Not corrected");
  set("r-state-say", fixed ? `The detector reports that it could not hear for ${f} % of this minute, a figure still to be verified. The pale dots are the original.` : view === "raw" ? "The original. MuonHub never writes over it." : "The detector did not send its dead time for this minute.");
  set("r-e-say", fixed ? "The square root of the original count, corrected in the same way." : "How much a minute varies by chance: the square root of the count.");
  set("r-what", fixed ? "An estimate of what it would have counted while always listening." : "Every pulse the detector registered.");
  hour.draw();
}
const pick = (e) => {
  if (!hourFrame || !feed.minutes.length) return;
  const t = Math.floor(hourFrame.value(e.clientX - el("chart-hour").getBoundingClientRect().left));
  let best = 0;
  feed.minutes.forEach((m, i) => { if (Math.abs(m.t / 60 - t) < Math.abs(feed.minutes[best].t / 60 - t)) best = i; });
  if (best !== picked) read(best);
};
el("chart-hour").addEventListener("pointermove", pick);
el("chart-hour").addEventListener("pointerdown", pick);
el("chart-hour").addEventListener("pointerleave", () => read(null));
el("chart-hour").addEventListener("keydown", (e) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step) return;
  e.preventDefault();
  read(Math.max(0, Math.min(feed.minutes.length - 1, (picked ?? feed.minutes.length - 1) + step)));
});
const choose = (box, button) => box.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
$("#hour .switch").addEventListener("click", (e) => {
  if (!e.target.dataset.view) return;
  view = e.target.dataset.view;
  choose(e.currentTarget, e.target);
  read(null);
});

function save(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
el("save-hour").addEventListener("click", () => {
  if (!feed.minutes.length) return toast("The hour is still loading.");
  const rows = feed.minutes.map((m) => [new Date(m.t * 1000).toISOString().slice(0, 16) + "Z", m.c, root(m.c).toFixed(2), m.hpa?.toFixed(2) ?? "", m.temp ?? "", deadOf(m)?.toFixed(4) ?? ""].join(","));
  save("muonhub-usfq-last-hour.csv", ["minute_start_utc,counts,uncertainty_sqrt_n,pressure_hpa,temperature_c,dead_time_fraction", ...rows].join("\n") + "\n");
  toast(`${feed.minutes.length} minutes saved, as recorded.`);
});

/* From the sky to a number. */
let ground = null;
fetch("../figure/data/profile.json").then((r) => r.json()).then((p) => { ground = p; sky.draw(); });
const TOP = 25, HIT = 17.5, FLOOR = 2.4;
const shower = (() => {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const out = []; // { kind, a: [across, km], b: [across, km] }, across 0 is above the detector
  const lean = (km) => (km - FLOOR) * 0.011;
  const cascade = (x, y, spread, left) => {
    if (left < 0 || y < 1) return;
    for (let i = 0; i < 2; i++) {
      const ny = y - 0.6 - rnd() * 1.3, nx = x - 0.010 + g() * spread;
      out.push({ kind: "light", a: [x, y], b: [nx, ny] });
      if (rnd() < 0.86) cascade(nx, ny, spread * 0.94, left - 1);
    }
  };
  let x = lean(HIT), y = HIT;
  for (let i = 0; i < 8 && y > 1; i++) {
    const ny = y - 1.3 - rnd() * 1.4, nx = x - (y - ny) * 0.011 + g() * 0.012;
    out.push({ kind: "core", a: [x, y], b: [nx, ny] });
    for (let k = 0; k < (i < 4 ? 5 : 2); k++) {
      const angle = g() * 0.034 - 0.010, end = i === 1 && k === 0 ? FLOOR : rnd() < 0.8 ? 0 : 3 + rnd() * 5, turn = y - 0.5 - rnd();
      const at = (km) => (i === 1 && k === 0 ? x * ((km - FLOOR) / (y - FLOOR)) : x + (y - km) * angle);
      out.push({ kind: "core", a: [x, y], b: [at(turn), turn] }, { kind: "muon", a: [at(turn), turn], b: [at(end), end], hit: i === 1 && k === 0 });
    }
    if (i < 6) for (let c = 0; c < 2; c++) cascade(x + g() * 0.01, y - 0.2, 0.062, i < 4 ? 5 : 4);
    x = nx; y = ny;
  }
  for (let i = 0, p = [lean(9) + 0.05, 9]; i < 5; i++) {
    const km = 9 - ((i + 1) / 5) * (9 - FLOOR), q = [i === 4 ? 0.006 : lean(km) + 0.05 * (1 - (i + 1) / 5) + g() * 0.02, km];
    out.push({ kind: "light", a: p, b: q });
    p = q;
  }
  return { out, start: [lean(TOP) + 0.12, TOP], hit: [lean(HIT), HIT] };
})();
const KIND = { light: ["#cfe4fa", 0.9, 0.46], core: ["#eda070", 1.5, 0.8], muon: ["#ffffff", 1.5, 0.8] };
let skyTime = 1.6;
const sky = canvas(el("chart-sky"), (ctx, w, h) => {
  const m = parseFloat(getComputedStyle($("#precision")).paddingLeft), narrow = w <= 900, l = narrow ? 48 : Math.max(m, (w - 1536) / 2) + 46;
  const T = 26, B = narrow ? 610 : h - 34, H = B - T, W = w - l - (narrow ? 14 : l - 46), y = (km) => B - (km / TOP) * H;
  const air = ctx.createLinearGradient(0, 0, 0, h);
  for (let i = 0; i <= 12; i++) {
    const p = i / 12, km = Math.max(0, TOP * (1 - (p * h - T) / H)), d = Math.exp(-km / 8);
    air.addColorStop(p, `rgb(${8 + 36 * d},${34 + 68 * d},${74 + 90 * d})`);
  }
  ctx.fillStyle = air;
  ctx.fillRect(0, 0, w, h);
  const f = frame(ctx, w, B + 2, { pad: [T, w - l - W, 2, l], x: { min: 0, max: 1 }, y: { min: 0, max: TOP, major: 5, minor: 1, label: (v) => `${v} km` }, colours: { ...DARK, ink: "#ffffffb8", soft: "#dfeaf6" }, grid: false, ground: false });
  const lon = (v) => l + ((v - (ground?.west ?? 0)) / ((ground?.east ?? 1) - (ground?.west ?? 0))) * W;
  const X = ground ? lon(-78.43) : l + W * 0.3, unit = narrow ? W * 1.2 : W * 0.66;
  const sx = (v) => X + v * unit;
  f.clip(() => {
    // Where showers start, and a height everyone knows.
    ctx.fillStyle = "#ffffff12";
    ctx.fillRect(l, y(20), W * (narrow ? 1 : 0.5), y(15) - y(20));
    ctx.lineCap = "round";
    const line = (a, b, colour, width, alpha) => { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.beginPath(); ctx.moveTo(sx(a[0]), y(a[1])); ctx.lineTo(sx(b[0]), y(b[1])); ctx.stroke(); };
    const start = [shower.start[0] + (narrow ? 0.24 : 0), TOP];
    line(start, shower.hit, "#eda070", 2.4, 1);
    for (const s of shower.out) line(s.a, s.b, ...KIND[s.kind]);
    if (!still.matches) {
      // The front of the shower comes down; behind it everything is already drawn.
      const front = TOP + 2 - ((skyTime % 5) / 2.6) * (TOP + 2);
      for (const s of [{ kind: "core", a: start, b: shower.hit }, ...shower.out]) {
        const hi = Math.min(s.a[1], front + 1.6), lo = Math.max(s.b[1], front);
        if (hi <= lo) continue;
        const p = (km) => { const k = (s.a[1] - km) / (s.a[1] - s.b[1]); return [s.a[0] + (s.b[0] - s.a[0]) * k, km]; };
        line(p(hi), p(lo), KIND[s.kind][0], s.kind === "light" ? 1.6 : 3.2, 1);
      }
    }
    ctx.globalAlpha = 1;
    if (ground) {
      const g = ctx.createLinearGradient(0, y(5), 0, y(0));
      g.addColorStop(0, "#c9ae92"); g.addColorStop(0.55, "#8d6a50"); g.addColorStop(1, "#5a4438");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(l, B);
      ground.metres.forEach((v, i) => ctx.lineTo(l + (i / (ground.metres.length - 1)) * W, y(v / 1000)));
      ctx.lineTo(l + W, B);
      ctx.fill();
    }
    const dx = X, dy = y(FLOOR);
    ctx.fillStyle = "#fff"; ctx.fillRect(dx - 9, dy - 5, 18, 5);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(dx + 14, dy - 3); ctx.lineTo(dx + (narrow ? 40 : 90), dy - 3); ctx.stroke();
    note(ctx, "USFQ, 2,400 m", dx + (narrow ? 46 : 97), dy - 3, { colour: "#fff", weight: 640, ground: "#1f4f8c" });
    note(ctx, "A typical first collision", l + 16, y(20) + 15, { colour: "#dfeaf6" });
    ctx.setLineDash([5, 4]); ctx.strokeStyle = "#ffffff8c"; ctx.beginPath(); ctx.moveTo(l + 12, y(11)); ctx.lineTo(l + (narrow ? 60 : 130), y(11)); ctx.stroke(); ctx.setLineDash([]);
    note(ctx, narrow ? "Airliners" : "Airliners, 11 km", l + 16, y(11) - 13, { colour: "#dfeaf6" });
  });
  f.edge();
  const keys = [["core", "protons, neutrons, pions"], ["light", "electrons and gamma rays"], ["muon", "muons"]];
  keys.forEach(([k, s], i) => {
    const kx = narrow ? 20 : l + 16, ky = (narrow ? B + 22 : y(9.2)) + i * 21;
    ctx.globalAlpha = k === "light" ? 0.75 : 1;
    ctx.strokeStyle = KIND[k][0]; ctx.lineWidth = k === "light" ? 1.2 : 2.4; ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(kx + 22, ky); ctx.stroke();
    ctx.globalAlpha = 1;
    note(ctx, s, kx + 30, ky, { colour: "#dfeaf6" });
  });
  if (!narrow) note(ctx, "Ground: a real section along 0.2° S, from the Pacific to the Amazon. The shower is illustrative; its width is not to scale.", l, B + 17, { colour: "#dfeaf6" });
});
let skyLast = 0;
whileSeen(el("chart-sky"), (t) => { if (still.matches) return; skyTime += Math.min(0.05, (t - skyLast) / 1000 || 0); skyLast = t; sky.draw(); block.draw(); });

const block = canvas(el("chart-block"), (ctx, w, h) => {
  const k = still.matches ? 1.4 : (skyTime % 5) - 2.4, cm = Math.min(30, w * 0.075), bw = cm * 5, bx = 30, by = h / 2 - cm / 2, seen = k > 0 ? Math.max(0, 1 - k / 1.6) : 0;
  const glow = still.matches ? 0.7 : seen;
  ctx.fillStyle = "#ffffff1f"; ctx.fillRect(bx, by, bw, cm);
  const hitX = bx + bw * 0.4;
  const g = ctx.createRadialGradient(hitX, by + cm / 2, 0, hitX, by + cm / 2, bw * 0.6);
  g.addColorStop(0, `rgba(207,228,250,${0.95 * glow})`); g.addColorStop(1, "rgba(207,228,250,0)");
  ctx.fillStyle = g; ctx.fillRect(bx, by, bw, cm);
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, bw, cm);
  ctx.fillStyle = "#eda070"; ctx.fillRect(bx + bw + 1, by + cm * 0.2, 6, cm * 0.6);
  ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(hitX + 14, 4); ctx.lineTo(hitX - 12, h - 6); ctx.strokeStyle = "#ffffffb8"; ctx.stroke();
  ctx.strokeStyle = "#ffffffb8"; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) { const x = Math.round(bx + i * cm) + 0.5; ctx.moveTo(x, by + cm + 8); ctx.lineTo(x, by + cm + 14); }
  ctx.moveTo(bx, by + cm + 14.5); ctx.lineTo(bx + bw + 1, by + cm + 14.5); ctx.stroke();
  note(ctx, "5 cm", bx + bw, by + cm + 27, { colour: "#dfeaf6", align: "right" });
  note(ctx, "sensor", bx + bw + 8, by - 9, { colour: "#eda070", align: "center" });
  const L = bx + bw + 62;
  const f = frame(ctx, w, h, { pad: [6, 1, 25, L], x: { min: 0, max: 300, major: 100, minor: 20, label: (v) => (v ? `${v} µs` : "0") }, y: { min: 0, max: 1.2, major: 2, minor: 0.2 }, colours: { ...DARK, ink: "#ffffffb8", soft: "#dfeaf6" }, grid: false, ground: false });
  f.clip(() => {
    ctx.setLineDash([5, 3]); ctx.strokeStyle = "#eda070"; ctx.lineWidth = 2; ctx.beginPath();
    for (let t = 0; t <= 300; t += 2) { const v = t < 30 ? 0 : (1 - Math.exp(-(t - 30) / 6)) * Math.exp(-(t - 30) / 100); ctx.lineTo(f.sx(t), f.sy(v)); }
    ctx.stroke(); ctx.setLineDash([]);
  });
  note(ctx, f.W > 215 ? "After the electronics, illustrative" : "Illustrative", f.l + f.W - 10, f.t + 14, { colour: "#dfeaf6", align: "right" });
  f.edge();
});
function latest() {
  const e = feed.events.findLast?.((v) => v.ts <= (shownNow() ?? Infinity)) ?? feed.events.at(-1);
  if (!e) return;
  const m = feed.minutes.at(-1), cells = $("#row tbody tr").children;
  [`${clock(e.ts, true)}.${String(e.ts % 1000).padStart(3, "0")}`, e.mv === null ? "not sent" : `${e.mv} mV`, `${(e.hpa ?? m?.hpa)?.toFixed(1) ?? "not sent"} hPa`, `${(e.temp ?? m?.temp)?.toFixed(1) ?? "not sent"} °C`].forEach((s, i) => { if (cells[i].textContent !== s) cells[i].textContent = s; });
  set("row-say", feed.live ? "This is the latest one from Quito, as it was recorded." : `This one was recorded in Quito on ${day(e.ts)}.`);
}
setInterval(() => { if (!document.hidden) latest(); }, 1000);

/* Count longer, see finer. */
const DAY0 = Date.UTC(2026, 10, 13, 5) / 86_400_000; // midnight in Quito
let long = null, join = 1, before = 1, moved = 1, movedAt = 0;
const bins = {};
Promise.all([fetch("../figure/data/minutes.bin").then((r) => r.arrayBuffer()), recorded]).then(([raw, page]) => {
  const c = new Uint8Array(raw), t0 = page.first / 60;
  long = { c, x: (i) => (t0 + i) / 1440 - DAY0 };
  for (const n of [1, 60, 1440]) {
    // Whole hours and days of Quito; a minute that was not recorded is not counted.
    const start = Math.floor((t0 - 300) / n) * n + 300, sum = [], have = [];
    for (let i = 0; i < c.length; i++) if (c[i]) { const b = Math.floor((t0 + i - start) / n); sum[b] = (sum[b] ?? 0) + c[i]; have[b] = (have[b] ?? 0) + 1; }
    bins[n] = { n, sum, have, index: (i) => Math.floor((t0 + i - start) / n), x: (b) => (start + (b + 0.5) * n) / 1440 - DAY0 };
  }
  longChart.draw();
});
const MEAN = 146.13;
const longChart = canvas(el("chart-long"), (ctx, w, h) => {
  const name = (d) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format((DAY0 + d) * 86_400_000);
  const f = frame(ctx, w, h, { pad: [8, 58, 28, 44], x: { min: 0, max: 47, major: w < 700 ? 14 : 7, minor: 1, label: name }, y: { min: 90, max: 200, major: 20, minor: 5, label: String } });
  ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = C.soft;
  for (const p of [-30, -20, -10, 0, 10, 20, 30]) ctx.fillText(p ? `${p > 0 ? "+" : MINUS}${Math.abs(p)} %` : "mean", f.l + f.W + 7, f.sy(MEAN * (1 + p / 100)));
  if (!long) { note(ctx, "Loading 65,651 minutes", f.l + f.W / 2, f.t + f.H / 2, { align: "center" }); f.edge(); return; }
  f.clip(() => {
    const A = bins[before], B = bins[join], k = moved < 0.5 ? 4 * moved ** 3 : 1 - (2 - 2 * moved) ** 3 / 2, settle = join === 1 ? 0 : Math.max(0, moved * 4 - 3);
    if (join !== 1 || before !== 1) {
      // The minutes stay behind, pale: joining them does not replace them.
      const M = bins[1];
      ctx.fillStyle = C.pale;
      ctx.globalAlpha = (w < 700 ? 0.1 : 0.26) * (join === 1 ? 1 - moved : 1);
      for (let i = 0; i < long.c.length; i++) if (long.c[i]) ctx.fillRect(f.sx(M.x(M.index(i))) - 0.75, f.sy(long.c[i] + ((i * 0.618034) % 1) - 0.5) - 0.75, 1.5, 1.5);
    }
    if (settle < 1) {
      ctx.fillStyle = C.blue;
      ctx.globalAlpha = (w < 700 ? 0.16 : 0.42) * (1 - settle);
      for (let i = 0; i < long.c.length; i++) {
        if (!long.c[i]) continue;
        const a = A.index(i), b = B.index(i), va = A.sum[a] / A.have[a], vb = B.sum[b] / B.have[b];
        // Whole counts are spread over their own unit, so the cloud does not show false stripes.
        const jitter = ((i * 0.618034) % 1) - 0.5, ja = before === 1 ? jitter : 0, jb = join === 1 ? jitter : 0;
        ctx.fillRect(f.sx(A.x(a) + (B.x(b) - A.x(a)) * k) - 0.75, f.sy(va + ja + (vb + jb - va - ja) * k) - 0.75, 1.5, 1.5);
      }
    }
    if (settle > 0) {
      ctx.globalAlpha = settle;
      B.sum.forEach((s, b) => { if (B.have[b] >= join * 0.5) mark(ctx, f.sx(B.x(b)), f.sy(s / B.have[b]), (root(s) / B.have[b]) * (f.sy(0) - f.sy(1)), { colour: C.blue, size: join === 60 ? 1.6 : 4, width: join === 60 ? 0.8 : 1.5 }); });
    }
    ctx.globalAlpha = 1;
    ctx.setLineDash([7, 5]); ctx.strokeStyle = C.copper; ctx.lineWidth = 2;
    const y = f.sy(MEAN * 0.97);
    ctx.beginPath(); ctx.moveTo(f.l, y); ctx.lineTo(f.l + f.W, y); ctx.stroke(); ctx.setLineDash([]);
    note(ctx, "3 % lower", f.l + f.W - 16, y + 17, { align: "right", ground: "#ffffffe6", colour: C.copper, weight: 640 });
  });
  f.edge();
});
const SAY = { 1: ["± 8.3 %", "by chance in each minute"], 60: ["± 1.1 %", "by chance in each hour"], 1440: ["± 0.2 %", "by chance in each day"] };
const setJoin = (n) => {
  if (n === join) return;
  before = join; join = n; moved = still.matches ? 1 : 0; movedAt = performance.now();
  set("j-err", SAY[n][0]); set("j-say", SAY[n][1]);
  longChart.draw();
};
$("#precision .switch").addEventListener("click", (e) => { if (e.target.dataset.join) { choose(e.currentTarget, e.target); setJoin(+e.target.dataset.join); } });
whileSeen(el("chart-long"), (t) => { if (moved < 1) { moved = Math.min(1, (t - movedAt) / 1100); longChart.draw(); } });

/* A question open to you. */
let page = null;
const hours = { min: 0, max: 24, major: 6, minor: 1 };
const foldHpa = canvas(el("fold-hpa"), (ctx, w, h) => {
  const f = frame(ctx, w, h, { pad: [8, 2, 8, 50], x: hours, y: { min: 762, max: 768, major: 2, minor: 0.5, label: String } });
  if (page) f.clip(() => {
    ctx.strokeStyle = C.pale; ctx.lineWidth = 1.5; ctx.beginPath();
    page.fold.forEach((p, i) => ctx.lineTo(f.sx(i + 0.5), f.sy(p.hpa))); ctx.stroke();
    page.fold.forEach((p, i) => mark(ctx, f.sx(i + 0.5), f.sy(p.hpa), 0, { colour: C.blue, size: 4 }));
  });
  f.edge();
  note(ctx, "Air pressure, hPa", f.l + 18, f.t + 18, { ground: "#fff", colour: C.ink, weight: 620 });
});
const foldRate = canvas(el("fold-rate"), (ctx, w, h) => {
  const f = frame(ctx, w, h, { pad: [8, 2, 28, 50], x: { ...hours, label: (v) => `${String(v).padStart(2, "0")}:00` }, y: { min: 144, max: 148, major: 1, minor: 0.2, label: String } });
  if (page) f.clip(() => {
    const n = page.fold.reduce((s, p) => s + p.n, 0), mean = page.fold.reduce((s, p) => s + p.rate * p.n, 0) / n, mid = page.fold.reduce((s, p) => s + p.hpa * p.n, 0) / n;
    const at = (beta) => page.fold.map((p, i) => [f.sx(i + 0.5), f.sy(mean * Math.exp((beta / 100) * (p.hpa - mid)))]);
    const lo = at(-0.085), hi = at(-0.24);
    ctx.fillStyle = "#b05a261f"; ctx.beginPath(); [...lo, ...hi.slice().reverse()].forEach((p) => ctx.lineTo(...p)); ctx.fill();
    ctx.setLineDash([6, 4]); ctx.strokeStyle = C.copper; ctx.lineWidth = 1.5;
    for (const c of [lo, hi]) { ctx.beginPath(); c.forEach((p) => ctx.lineTo(...p)); ctx.stroke(); }
    ctx.setLineDash([]);
    page.fold.forEach((p, i) => mark(ctx, f.sx(i + 0.5), f.sy(p.rate), p.sigma * (f.sy(0) - f.sy(1)), { colour: C.blue, size: 4 }));
  });
  f.edge();
  note(ctx, "Counts per minute", f.l + 18, f.t + 18, { ground: "#fff", colour: C.ink, weight: 620 });
  note(ctx, "expected from the pressure", f.l + f.W - 18, f.t + f.H - 20, { ground: "#fff", colour: C.copper, weight: 620, align: "right" });
});

/* Everything recorded. */
const year = canvas(el("chart-year"), (ctx, w, h) => {
  const L = w < 700 ? 126 : 148, months = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365], n = page?.recordings.length ?? 6;
  const f = frame(ctx, w, h, { pad: [2, w < 700 ? 2 : 118, 28, L], x: { min: 0, max: 365 }, y: { min: 0, max: n, major: 99 }, grid: false });
  ctx.lineWidth = 1; ctx.strokeStyle = C.grid; ctx.beginPath();
  for (const d of months) { const x = Math.round(f.sx(d)) + 0.5; ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + f.H); }
  for (let i = 1; i < n; i++) { const y = Math.round(f.sy(i)) + 0.5; ctx.moveTo(f.l, y); ctx.lineTo(f.l + f.W, y); }
  ctx.stroke();
  page?.recordings.forEach((r, i) => {
    const row = f.H / n, y = f.t + row * i, now = i === 0 && feed.live;
    ctx.fillStyle = i === 0 ? C.copper : C.blue;
    r.days.forEach((p, d) => { if (p) { const s = Math.max(1.5, (p / 100) * (row - 14)), x = f.sx(d); ctx.fillRect(x, y + row - 7 - s, Math.max(1.5, f.sx(d + 1) - x + 0.3), s); } });
    note(ctx, i === 0 ? `USFQ, ${r.name}` : r.name, L - 10, y + row / 2 - (i === 0 ? 8 : 0), { align: "right", colour: C.ink, weight: 620 });
    if (i === 0) note(ctx, now ? "recording now" : "Quito", L - 10, y + row / 2 + 9, { align: "right", colour: C.copper });
    if (w >= 700) note(ctx, `${(r.counts / 1e6).toFixed(r.counts < 1e6 ? 2 : 1)} million`, f.l + f.W + 12, y + row / 2, { colour: C.ink });
  });
  f.edge();
  ctx.strokeStyle = C.ink; ctx.beginPath();
  for (const d of months.slice(1, -1)) { const x = Math.round(f.sx(d)) + 0.5; ctx.moveTo(x, f.t + f.H); ctx.lineTo(x, f.t + f.H - 9); ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + 9); }
  ctx.stroke();
  "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").forEach((s, i) => note(ctx, w < 700 ? s[0] : s, f.sx((months[i] + months[i + 1]) / 2), f.t + f.H + 16, { align: "center" }));
});
recorded.then((r) => {
  page = r;
  set("n-counts", fmt(r.recordings.reduce((s, x) => s + x.counts, 0)));
  set("n-min", fmt(r.recordings.reduce((s, x) => s + x.minutes, 0)));
  set("n-rec", String(r.recordings.length));
  foldHpa.draw(); foldRate.draw(); year.draw();
});
onFeed(() => year.draw());
el("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(`${el("cite").textContent} Kholodov, A. MuonHub. https://github.com/alexanderkholodov1/MuonHub`); toast("Citation copied."); }
  catch { toast("Your browser did not allow copying. Select the text instead."); }
});

/* What would your detector add? */
const PLACES = [["Quito", QUITO.lat, QUITO.lon], ["Mexico City", 19.4, -99.1], ["Bogotá", 4.7, -74.1], ["São Paulo", -23.6, -46.6], ["Buenos Aires", -34.6, -58.4], ["Madrid", 40.4, -3.7], ["Nairobi", -1.3, 36.8], ["Bangkok", 13.8, 100.5]];
const SOUTH = -60, NORTH = 65;
let grid = null, spot = { name: "Mexico City", lat: 19.4, lon: -99.1 };
const relief = new Image();
relief.onload = () => map.draw();
relief.src = "../figure/relief.webp";
/** The rigidity at a place: a smooth curve (Catmull-Rom) through the values calculated every five degrees. */
function rigidity(lat, lon) {
  const u = (lat - grid.south) / grid.step, v = (((lon - grid.west) % 360) + 360) % 360 / grid.step, i = Math.floor(u), j = Math.floor(v);
  const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const cell = (r, c) => grid.rows[Math.max(0, Math.min(grid.rows.length - 1, r))][(c + 72) % 72];
  const row = (r) => cr(cell(r, j - 1), cell(r, j), cell(r, j + 1), cell(r, j + 2), v - j);
  return Math.max(0, cr(row(i - 1), row(i), row(i + 1), row(i + 2), u - i));
}
let field = null, mapFrame = null;
fetch("../figure/data/cutoff.json").then((r) => r.json()).then((g) => {
  grid = g;
  field = Array.from({ length: NORTH - SOUTH + 1 }, (_, a) => Array.from({ length: 361 }, (_, o) => rigidity(SOUTH + a, o - 180)));
  // The lines are drawn from means over 5 degrees, so that the calculation's own steps do not make false islands.
  for (let pass = 0; pass < 2; pass++) field = field.map((row, a) => row.map((_, o) => {
    let sum = 0, n = 0;
    for (let i = Math.max(0, a - 2); i <= Math.min(field.length - 1, a + 2); i++) for (let j = -2; j <= 2; j++) { sum += field[i][(o + j + 360) % 360]; n++; }
    return sum / n;
  }));
  map.draw(); tellSpot();
});
const map = canvas(el("chart-map"), (ctx, w, h) => {
  // On a narrow screen the map keeps its shape and is centred on the chosen place.
  const pad = [2, 2, 28, 46], W = w - 48, H = h - 30, wide = Math.min(360, (W / H) * (NORTH - SOUTH));
  const west = Math.max(-180, Math.min(180 - wide, spot.lon - wide / 2)), side = (v, p, n) => `${Math.abs(v)}°${v ? (v > 0 ? ` ${p}` : ` ${n}`) : ""}`;
  const f = (mapFrame = frame(ctx, w, h, { pad, x: { min: west, max: west + wide, major: 30, minor: 10, label: (v) => side(v, "E", "W") }, y: { min: SOUTH, max: NORTH, major: 20, minor: 5, label: (v) => side(v, "N", "S") }, colours: { ...DARK, ink: "#ffffffd9", soft: "#dfeaf6" }, grid: false }));
  f.clip(() => {
    if (relief.naturalWidth) {
      const k = relief.naturalWidth / 360;
      ctx.drawImage(relief, (west + 180) * k, (90 - NORTH) * k, wide * k, (NORTH - SOUTH) * k, f.l, f.t, f.W, f.H);
      ctx.fillStyle = "#0b2a5524"; ctx.fillRect(f.l, f.t, f.W, f.H);
    }
    const labels = [];
    if (field) {
      for (let level = 2; level <= 16; level += 2) {
        ctx.beginPath();
        for (let a = 0; a < NORTH - SOUTH; a++) for (let o = 0; o < 360; o++) {
          const p = [field[a][o], field[a][o + 1], field[a + 1][o + 1], field[a + 1][o]], cut = [];
          for (let s = 0; s < 4; s++) {
            const u = p[s], v = p[(s + 1) % 4];
            if (u < level === v < level) continue;
            const t = (level - u) / (v - u), [dx, dy] = [[t, 0], [1, t], [1 - t, 1], [0, 1 - t]][s];
            cut.push([f.sx(o - 180 + dx), f.sy(SOUTH + a + dy)]);
          }
          for (let c = 0; c + 1 < cut.length; c += 2) { ctx.moveTo(...cut[c]); ctx.lineTo(...cut[c + 1]); if ((o - 180) % 90 === (level % 4 ? -25 : 20)) labels.push([...cut[c], level]); }
        }
        ctx.strokeStyle = "#0b2a5580"; ctx.lineWidth = 3.2; ctx.stroke();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = level % 4 ? 0.9 : 1.6; ctx.stroke();
      }
    }
    const qx = f.sx(QUITO.lon), qy = f.sy(QUITO.lat), x = f.sx(spot.lon), y = f.sy(spot.lat);
    ctx.strokeStyle = C.copper; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + f.H); ctx.moveTo(f.l, y); ctx.lineTo(f.l + f.W, y); ctx.stroke();
    const put = [];
    for (const [lx, ly, level] of labels) if (put.every(([a, b]) => Math.hypot(a - lx, b - ly) > 20) && lx > f.l + 20 && lx < f.l + f.W - 20 && ly > f.t + 14 && ly < f.t + f.H - 14 && Math.hypot(lx - x, ly - y) > 24) {
      put.push([lx, ly]);
      note(ctx, String(level), lx, ly, { colour: "#fff", ground: "#123f7c", align: "center", weight: 640 });
    }
    ctx.fillStyle = C.copper; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(qx, qy, 6, 0, 7); ctx.fill(); ctx.stroke();
    if (spot.name !== "Quito") note(ctx, "USFQ", qx - 14, qy, { align: "right", colour: "#fff", ground: "#b05a26", weight: 640 });
    ctx.lineWidth = 2.5; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke();
  });
  f.edge();
});
function tellSpot() {
  if (!grid) return;
  const v = rigidity(spot.lat, spot.lon), R = Math.PI / 180, here = spot.name === "Quito";
  const far = 6371 * Math.acos(Math.min(1, Math.sin(spot.lat * R) * Math.sin(QUITO.lat * R) + Math.cos(spot.lat * R) * Math.cos(QUITO.lat * R) * Math.cos((spot.lon - QUITO.lon) * R)));
  const where = `${Math.abs(spot.lat).toFixed(1)}° ${spot.lat < 0 ? "S" : "N"}, ${Math.abs(spot.lon).toFixed(1)}° ${spot.lon < 0 ? "W" : "E"}`;
  const box = el("spot");
  box.classList.toggle("right", spot.lon < -80); // never over the chosen place
  box.innerHTML = `<h2></h2><p class="means"></p><p class="value"><b></b><span>GV</span></p><p class="unit">gigavolts a cosmic ray needs to reach the air from straight above</p><dl><div><dt>At USFQ, Quito</dt><dd>${grid.quito.toFixed(1)} GV</dd></div><div><dt>${here ? "Stations here" : "Nearest station"}</dt><dd>${here ? "USFQ, recording" : `${fmt(Math.round(far / 10) * 10)} km away`}</dd></div></dl>`;
  const gap = v - grid.quito;
  box.querySelector(".means").textContent = here ? "The first station is here. A second detector nearby would let each check the other."
    : Math.abs(gap) < 1 ? "Almost the same cosmic rays arrive as in Quito, so two stations could check each other."
    : gap < 0 ? "Weaker cosmic rays arrive here that the Earth's field keeps away from Quito." : "The Earth's field lets even fewer cosmic rays through than in Quito. Only the stronger ones arrive.";
  box.querySelector("h2").textContent = spot.name ?? where;
  box.querySelector("b").textContent = v < 0.5 ? "under 0.5" : v.toFixed(1);
  document.querySelectorAll(".places button").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === spot.name)));
  map.draw();
}
const go = (lat, lon, name) => { spot = { name, lat: Math.max(SOUTH, Math.min(NORTH, lat)), lon: ((lon + 540) % 360) - 180 }; tellSpot(); };
$(".places").append(...PLACES.map(([name, lat, lon]) => { const b = document.createElement("button"); b.textContent = name; b.onclick = () => go(lat, lon, name); return b; }));
el("chart-map").addEventListener("click", (e) => {
  const b = el("chart-map").getBoundingClientRect(), f = mapFrame, lon = f.value(e.clientX - b.left), lat = SOUTH + ((f.t + f.H - (e.clientY - b.top)) / f.H) * (NORTH - SOUTH);
  if (lat >= SOUTH && lat <= NORTH && e.clientX - b.left > f.l) go(lat, lon);
});
el("chart-map").addEventListener("keydown", (e) => {
  const d = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
  if (d) { e.preventDefault(); go(spot.lat + d[0] * 2, spot.lon + d[1] * 2); }
});
tellSpot();

let toasting = 0;
function toast(text) { set("toast", text); el("toast").classList.add("on"); clearTimeout(toasting); toasting = setTimeout(() => el("toast").classList.remove("on"), 3200); }
document.querySelectorAll("[data-page]").forEach((b) => b.addEventListener("click", () => toast(`In the finished site this opens ${b.dataset.page}.`)));


/* The ground of the page: calm blues, one fold of light in each section, always away from the words. */
const day_ = [[0, "#fcfdff"], [0.2, "#eef4fc"], [0.42, "#cfe1f6"], [0.62, "#94bdec"], [0.8, "#4f8fdb"], [0.92, "#2566b8"], [1, "#e9f3ff"]];
const night = [[0, "#061a38"], [0.35, "#0b2a55"], [0.65, "#154a8c"], [0.85, "#2f78c8"], [1, "#7db4ee"]];
const all = [...document.querySelectorAll("main>section")];
const fold = (angle, y, bend, wide, gain = 1, ramp = day_, shade = 0.5) => ({ angle, y, bend, wide, gain, ramp, shade });
sheets(all, [
  fold(0.95, 0.02, 0.5, 0.42, 0.74, day_, 0.8), fold(0.2, 0, 0.5, 0.4, 0.5), fold(-0.5, -0.05, 0.6, 0.6, 0.62, day_, 0.2), fold(0.8, -0.1, 0.55, 0.42, 0.55, day_, 0.3), fold(-0.7, 0.05, 0.6, 0.42, 0.55, day_, 0.3),
  fold(-0.55, 0.02, 0.45, 0.42, 0.72, day_, 0.8), fold(0.8, 0.05, 0.6, 0.42, 0.6, day_, 0.35), fold(-0.8, 0.05, 0.6, 0.42, 0.55, day_, 0.3), fold(0.5, 0.12, 0.6, 0.5, 0.7, night), fold(-0.4, -0.02, 0.7, 0.5, 0.74, night, 0.6),
]);

volcano(el("use"), el("volcano"), el("weeks"), (w) => set("weeks-say", w < 1 ? "The first days" : w < 1.95 ? "1 week" : `${Math.floor(w + 0.05)} weeks`), () => innerWidth * (innerWidth > 900 ? 0.68 : 0.5));

/* The instrument's own screen, prepared in a quiet moment and never on arrival. */
const quiet = window.requestIdleCallback ?? ((f) => setTimeout(f, 300));
setTimeout(() => quiet(async () => {
  const place = "USFQ, Quito", before = replay({ recent: "../alive/data/recent.json", history: "../alive/data/history.json", place, zone: "America/Guayaquil" });
  await before.ready;
  await mount(el("screen"), live({ url: "https://munhub-1-default-rtdb.firebaseio.com/profiles/hs_500a_2", place, before }), { range: 5 });
}), 1200);

/* Each section settles into place once. Nothing waits invisible, and nothing above starts again. */
if (!still.matches) {
  document.documentElement.classList.add("motion");
  const seen = new IntersectionObserver((e) => { for (const v of e) if (v.isIntersecting || v.boundingClientRect.top < 0) { v.target.classList.add("in"); seen.unobserve(v.target); } }, { threshold: 0.2 });
  all.forEach((v) => seen.observe(v));
}
