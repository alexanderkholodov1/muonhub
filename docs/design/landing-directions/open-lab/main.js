import { C, canvas, clock, day, fmt, frame, mark, note, still, whileSeen } from "../measurement/figure.js";
import { feed, onFeed, recorded, shownNow } from "../measurement/feed.js";
import { lens } from "../measurement/motion.js";
import { mount } from "../measurement/detector/detector.js";
import { live, recorded as replay } from "../measurement/detector/sources.js";
import { QUITO, earth } from "./earth.js";
import { ground } from "./ground.js";
import { longChart } from "./long.js";
import { skyPanel } from "./sky.js";

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], el = (id) => document.getElementById(id);
const set = (id, text) => { if (el(id).textContent !== text) el(id).textContent = text; };
const root = Math.sqrt, hundredths = (v, n) => String(v).padStart(n, "0");
/** One of a group is chosen, and the lens goes to it. */
function choice(group, attribute, chosen) {
  const buttons = [...group.querySelectorAll("button")];
  group.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; buttons.forEach((o) => o.setAttribute("aria-pressed", String(o === b))); chosen(b.dataset[attribute]); });
}
let toasting = 0;
function toast(text) { set("toast", text); el("toast").classList.add("on"); clearTimeout(toasting); toasting = setTimeout(() => el("toast").classList.remove("on"), 3200); }

ground(el("ground"));
earth(el("earth"), el("over"), el("stage"), el("plate"));

/* What the detector says now, wherever it is written. */
onFeed(() => {
  const last = feed.minutes.at(-1);
  document.body.classList.toggle("is-live", feed.live);
  if (!last) return;
  const when = clock(last.t * 1000), date = day(last.t * 1000), error = `± ${Math.round(root(last.c))}`;
  $("#tag span").textContent = feed.live ? "Recording now" : `Recorded on ${date}`;
  set("p-value", String(last.c)); set("p-err", error); set("p-time", when); set("p-hpa", last.hpa === null ? "not sent" : `${last.hpa.toFixed(1)} hPa`);
  set("bar-value", `${last.c} ${error}`); set("bar-unit", feed.live ? "counts in the last minute" : `counts in a minute, ${date}`);
  set("hour-tag", feed.live ? "Recording now" : `Recorded on ${date}`);
  set("keep-say", feed.live ? "The latest detections" : `Detections of ${date}`); set("row-say", feed.live ? "The latest one from Quito." : `One from Quito, on ${date}.`);
  hour.draw(); study.draw(); read(picked); year.draw();
});
/* The bar names the station once its reading has left the screen. */
new IntersectionObserver((e) => $(".bar").classList.toggle("told", !e.at(-1).isIntersecting), { rootMargin: "-80px 0px 0px" }).observe(el("plate"));

/* How it works: four steps and a window that shows each one, with the detector's own data. */
const steps = $$(".steps button");
function open(b, focus) {
  steps.forEach((o) => { const on = o === b; o.setAttribute("aria-selected", String(on)); o.tabIndex = on ? 0 : -1; el(o.getAttribute("aria-controls")).classList.toggle("on", on); });
  if (focus) b.focus();
}
steps.forEach((b, i) => { b.addEventListener("click", () => open(b)); b.addEventListener("keydown", (e) => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); open(steps[(i + d + 4) % 4], true); } }); });
const moment = (ts) => `${clock(ts, true)}.${hundredths(ts % 1000, 3)}`, sent = (v, unit, digits = 1) => (v === null || v === undefined ? "not sent" : `${v.toFixed(digits)} ${unit}`);
el("rows").innerHTML = "<tr><td>…</td><td></td><td></td><td></td></tr>".repeat(9);
let newest = 0;
function latest() {
  const now = shownNow(); if (now === null || document.hidden) return;
  const i = feed.events.findLastIndex((v) => v.ts <= now), list = feed.events.slice(Math.max(0, i - 8), i + 1).reverse(), m = feed.minutes.at(-1);
  if (!list.length || list[0].ts === newest) return;
  const added = Math.max(1, list.findIndex((v) => v.ts === newest)); newest = list[0].ts;
  const text = (e) => [moment(e.ts), sent(e.mv, "mV"), sent(e.hpa ?? m?.hpa, "hPa"), sent(e.temp ?? m?.temp, "°C")];
  list.forEach((e, r) => text(e).forEach((s, c) => { el("rows").rows[r].cells[c].textContent = s; }));
  // The list moves down by what arrived: the same rows, one place lower.
  if (!still.matches && el("w-keep").classList.contains("on")) el("rows").animate([{ transform: `translateY(${-el("rows").rows[0].offsetHeight * Math.min(3, added)}px)` }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.2,.7,.2,1)" });
  const t = text(list[0]); set("row-time", t[0]); set("row-mv", t[1]); set("row-hpa", t[2]);
}
setInterval(latest, 500);

const LOW = 0.2, HIGH = 50, BINS = 22, lg = Math.log10, size = (k) => LOW * (HIGH / LOW) ** k;
const study = canvas(el("c-study"), (ctx, w, h) => {
  const cut = size(el("cut").value / 100), all = feed.events.filter((e) => e.mv !== null), n = Array(BINS).fill(0), f = { l: 4, r: 4, t: 8, b: 26 }, W = w - f.l - f.r, H = h - f.t - f.b;
  for (const e of all) n[Math.max(0, Math.min(BINS - 1, Math.floor((lg(e.mv / LOW) / lg(HIGH / LOW)) * BINS)))]++;
  const top = Math.max(...n, 1), at = (v) => f.l + (lg(v / LOW) / lg(HIGH / LOW)) * W, line = at(cut), bar = (i) => { const x = f.l + (i / BINS) * W; return [x + 1.5, f.t + H - (n[i] / top) * H, W / BINS - 3, (n[i] / top) * H]; };
  const fill = (colour) => { ctx.fillStyle = colour; for (let i = 0; i < BINS; i++) if (n[i]) { const b = bar(i); ctx.beginPath(); ctx.roundRect(...b, [Math.min(4, b[3]), Math.min(4, b[3]), 0, 0]); ctx.fill(); } };
  fill("#c9dcf0");
  const blue = ctx.createLinearGradient(0, f.t, 0, f.t + H); blue.addColorStop(0, "#3d8fe2"); blue.addColorStop(1, "#154a8c");
  ctx.save(); ctx.beginPath(); ctx.rect(line, 0, w - line, h); ctx.clip(); fill(blue); ctx.restore();
  ctx.fillStyle = C.copper; ctx.fillRect(line - 1, f.t, 2, H);
  ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.l, f.t + H + 0.5); ctx.lineTo(w - f.r, f.t + H + 0.5); ctx.stroke();
  for (const [v, a] of [[0.2, "left"], [1, "center"], [10, "center"], [50, "right"]]) note(ctx, v === HIGH ? "50 mV or more" : `${v} mV`, at(v), h - 9, { align: a });
  set("cut-say", `${cut < 1 ? cut.toFixed(2) : cut.toFixed(1)} mV`); set("cut-n", all.length ? `${fmt(all.filter((e) => e.mv > cut).length)} of ${fmt(all.length)}` : "…");
});
el("cut").addEventListener("input", () => { el("cut").style.setProperty("--at", `${el("cut").value}%`); study.draw(); }); el("cut").style.setProperty("--at", `${el("cut").value}%`);
const WHO = { private: ["Only you, and whoever you invite by name.", "You", "Not shown"], institution: ["Everyone in your institution, once they sign in.", "Your institution", "Shown to your institution"], public: ["Anyone in the world, without an account.", "Everyone", "Approximate, as you choose"] };
const share = (k) => { set("who", WHO[k][0]); set("s-data", WHO[k][1]); set("s-place", WHO[k][2]); };
choice($("#w-share .switch"), "who", share); share("public");

choice($(".kinds"), "kind", skyPanel());

/* The last hour. */
let picked = null, hourFrame = null;
const hour = canvas(el("chart-hour"), (ctx, w, h) => {
  const t1 = (feed.minutes.at(-1)?.t ?? 0) / 60 + 1, f = (hourFrame = frame(ctx, w, h, { pad: [10, 4, 28, 40], x: { min: t1 - 60, max: t1 + 1, major: w < 600 ? 20 : 10, label: (v) => (feed.minutes.length ? clock(v * 60_000) : "") }, y: { min: 80, max: 220, major: 20, label: String } }));
  if (!feed.minutes.length) return f.edge();
  const mean = feed.minutes.reduce((s, m) => s + m.c, 0) / feed.minutes.length, e = root(mean), chosen = picked ?? feed.minutes.length - 1;
  const band = ctx.createLinearGradient(f.l, 0, f.l + f.W, 0); band.addColorStop(0, "#9cc6f033"); band.addColorStop(1, "#6fb1ef59");
  ctx.fillStyle = band; ctx.beginPath(); ctx.roundRect(f.l, f.sy(mean + e), f.W, f.sy(mean - e) - f.sy(mean + e), 8); ctx.fill();
  ctx.strokeStyle = "#154a8c80"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.l, f.sy(mean)); ctx.lineTo(f.l + f.W, f.sy(mean)); ctx.stroke();
  feed.minutes.forEach((m, i) => {
    const x = f.sx(m.t / 60 + 0.5), on = i === chosen;
    if (on) { const g = ctx.createLinearGradient(0, f.t, 0, f.t + f.H); g.addColorStop(0, "#b05a2600"); g.addColorStop(1, "#b05a2640"); ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x - 9, f.t, 18, f.H, 6); ctx.fill(); }
    mark(ctx, x, f.sy(m.c), root(m.c) * (f.sy(0) - f.sy(1)), { colour: on ? C.copper : C.blue, size: on ? 5.5 : 3.5, width: on ? 2 : 1.25 });
  });
  note(ctx, w < 600 ? `mean of the hour, ${mean.toFixed(0)}` : `The band is the mean of the hour, ${mean.toFixed(0)}, and its chance`, f.l + 10, f.t + 16, { colour: C.blue, weight: 620 });
  f.edge();
});
function read(i) {
  const old = picked; picked = i; const m = feed.minutes[i ?? feed.minutes.length - 1]; if (!m) return;
  set("r-value", String(m.c)); set("r-err", `± ${Math.round(root(m.c))}`); set("r-e", `± ${Math.round(root(m.c))}`); set("r-time", `${clock(m.t * 1000)} to ${clock(m.t * 1000 + 60_000)}`);
  if (old !== i) hour.draw();
}
const ch = el("chart-hour"), pick = (e) => {
  if (!hourFrame || !feed.minutes.length) return;
  const t = Math.floor(hourFrame.value(e.clientX - ch.getBoundingClientRect().left)); let best = 0;
  feed.minutes.forEach((m, i) => { if (Math.abs(m.t / 60 - t) < Math.abs(feed.minutes[best].t / 60 - t)) best = i; });
  read(best);
};
ch.addEventListener("pointermove", pick); ch.addEventListener("pointerdown", pick); ch.addEventListener("pointerleave", () => read(null));
ch.addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); read(Math.max(0, Math.min(feed.minutes.length - 1, (picked ?? feed.minutes.length - 1) + d))); });
el("save-hour").addEventListener("click", () => {
  if (!feed.minutes.length) return toast("The hour is still loading.");
  const rows = feed.minutes.map((m) => [new Date(m.t * 1000).toISOString().slice(0, 16) + "Z", m.c, root(m.c).toFixed(2), m.hpa?.toFixed(2) ?? "", m.temp ?? ""].join(",")), a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([["minute_start_utc,counts,uncertainty_sqrt_n,pressure_hpa,temperature_c", ...rows].join("\n") + "\n"], { type: "text/csv" })); a.download = "muonhub-usfq-last-hour.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`${feed.minutes.length} minutes saved, as recorded.`);
});

/* The detector's own screen, as in the previous version of the platform. Its list takes the wheel only after a click in it. */
(async () => {
  const place = "USFQ, Quito", before = replay({ recent: "../alive/data/recent.json", history: "../alive/data/history.json", place, zone: "America/Guayaquil" });
  await before.ready;
  await mount(el("screen"), live({ url: "https://munhub-1-default-rtdb.firebaseio.com/profiles/hs_500a_2", place, before }), { range: 5, slots: ["events", "sipm", "temp", "terminal"] });
  el("screen").addEventListener("pointerdown", () => el("screen").classList.add("held")); el("screen").addEventListener("pointerleave", () => el("screen").classList.remove("held"));
})();

/* Count longer. */
const SAY = [["± 8.3 %", "by chance in each minute"], ["± 1.1 %", "by chance in each hour"], ["± 0.2 %", "by chance in each day"]], join = longChart(recorded);
const joinBy = (v) => { join(+v); set("j-err", SAY[v][0]); set("j-say", SAY[v][1]); }, byHand = $("#precision .switch");
choice(byHand, "join", joinBy);
/* The first time it is reached it joins them by itself, minute to hour to day; the first touch stops it. */
if (!still.matches) {
  const timers = [], stop = () => timers.forEach(clearTimeout), self = (v) => { byHand.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.join === v))); joinBy(v); };
  byHand.addEventListener("pointerdown", stop); byHand.addEventListener("keydown", stop);
  const o = new IntersectionObserver((e) => { if (e.at(-1).intersectionRatio >= 0.75) { o.disconnect(); if (byHand.querySelector("[aria-pressed=true]").dataset.join === "0") timers.push(setTimeout(self, 1100, "1"), setTimeout(self, 3600, "2")); } }, { threshold: [0.75] }); o.observe($(".long"));
}

/* The question: pressure and counts over the same mean day, read together. */
let page = null, at = null, foldX = null;
const fold = canvas(el("fold"), (ctx, w, h) => {
  const half = Math.round(h * 0.42), hours = { min: 0, max: 24, major: 6, label: (v) => (v === 24 ? "" : `${hundredths(v, 2)}:00`) };
  const a = frame(ctx, w, h, { pad: [30, 8, h - half, 44], x: { ...hours, label: undefined }, y: { min: 762, max: 768, major: 2, label: String }, base: false }), b = (foldX = frame(ctx, w, h, { pad: [half + 42, 8, 28, 44], x: hours, y: { min: 144, max: 148, major: 1, label: String } }));
  note(ctx, "Air pressure, hPa", a.l, 12, { colour: C.ink, weight: 640 }); note(ctx, "Counts per minute", b.l, half + 24, { colour: C.ink, weight: 640 });
  if (page) {
    const n = page.fold.reduce((s, p) => s + p.n, 0), mean = page.fold.reduce((s, p) => s + p.rate * p.n, 0) / n, mid = page.fold.reduce((s, p) => s + p.hpa * p.n, 0) / n;
    const curve = (beta) => page.fold.map((p, i) => [b.sx(i + 0.5), b.sy(mean * Math.exp((beta / 100) * (p.hpa - mid)))]), lo = curve(-0.085), hi = curve(-0.24);
    if (at !== null) { ctx.fillStyle = "#154a8c14"; ctx.beginPath(); ctx.roundRect(b.sx(at) + 2, a.t, b.sx(1) - b.sx(0) - 4, b.t + b.H - a.t, 7); ctx.fill(); }
    const under = ctx.createLinearGradient(0, a.t, 0, a.t + a.H); under.addColorStop(0, "#3d8fe238"); under.addColorStop(1, "#3d8fe200");
    const line = page.fold.map((p, i) => [a.sx(i + 0.5), a.sy(p.hpa)]); ctx.fillStyle = under; ctx.beginPath(); ctx.moveTo(line[0][0], a.t + a.H); line.forEach((p) => ctx.lineTo(...p)); ctx.lineTo(line.at(-1)[0], a.t + a.H); ctx.fill();
    ctx.strokeStyle = C.blue; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.beginPath(); line.forEach((p) => ctx.lineTo(...p)); ctx.stroke();
    ctx.fillStyle = "#b05a2633"; ctx.beginPath(); [...lo, ...hi.slice().reverse()].forEach((p) => ctx.lineTo(...p)); ctx.fill();
    page.fold.forEach((p, i) => mark(ctx, b.sx(i + 0.5), b.sy(p.rate), p.sigma * (b.sy(0) - b.sy(1)), { colour: C.blue, size: i === at ? 6 : 4, width: 1.75 }));
    if (at !== null) { const p = page.fold[at]; mark(ctx, line[at][0], line[at][1], 0, { colour: C.blue, size: 5 }); note(ctx, `${w < 520 ? "" : `${hundredths(at, 2)}:00   `}${p.hpa.toFixed(1)} hPa   ${p.rate.toFixed(1)} ± ${p.sigma.toFixed(1)}`, w - 10, 12, { align: "right", colour: C.copper, weight: 640 }); }
    else note(ctx, w < 520 ? "expected" : "expected from the pressure", b.l + b.W - 4, half + 24, { align: "right", colour: C.copper, weight: 640 });
  }
  a.edge(); b.edge();
});
const hover = (i) => { if (i !== at) { at = i; fold.draw(); } };
el("fold").addEventListener("pointermove", (e) => { const v = Math.floor(foldX.value(e.clientX - el("fold").getBoundingClientRect().left)); hover(v >= 0 && v < 24 ? v : null); }); el("fold").addEventListener("pointerleave", () => hover(null));
el("fold").addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); hover(((at ?? (d > 0 ? -1 : 24)) + d + 24) % 24); } });

/* Everything recorded. */
const year = canvas(el("chart-year"), (ctx, w, h) => {
  const narrow = w < 700, L = narrow ? 112 : 132, R = narrow ? 2 : 104, months = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365], n = page?.recordings.length ?? 6, H = h - 24, row = H / n, x = (d) => L + (d / 365) * (w - L - R);
  page?.recordings.forEach((r, i) => {
    const y = row * i, tall = Math.min(20, row - 9), g = ctx.createLinearGradient(0, y, 0, y + row); g.addColorStop(0, i ? "#3d8fe2" : "#d9793f"); g.addColorStop(1, i ? "#154a8c" : "#a24f1f");
    ctx.fillStyle = "#154a8c12"; ctx.beginPath(); ctx.roundRect(x(0), y + (row - tall) / 2, x(365) - x(0), tall, tall / 2); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.roundRect(x(0), y + (row - tall) / 2, x(365) - x(0), tall, tall / 2); ctx.clip();
    ctx.fillStyle = g; r.days.forEach((p, d) => { if (p) { const s = Math.max(2, (p / 100) * tall); ctx.fillRect(x(d), y + (row + tall) / 2 - s, x(1) - x(0) + 0.4, s); } }); ctx.restore();
    note(ctx, i ? r.name : feed.live ? "USFQ, recording" : "USFQ, Quito", 0, y + row / 2, { colour: i ? C.ink : C.copper, weight: 620 });
    if (!narrow) note(ctx, `${(r.counts / 1e6).toFixed(r.counts < 1e6 ? 2 : 1)} million`, w, y + row / 2, { colour: C.soft, align: "right" });
  });
  "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").forEach((s, i) => note(ctx, narrow ? s[0] : s, x((months[i] + months[i + 1]) / 2), h - 8, { align: "center" }));
});
recorded.then((r) => { page = r; set("n-counts", fmt(r.recordings.reduce((s, v) => s + v.counts, 0))); set("n-min", fmt(r.recordings.reduce((s, v) => s + v.minutes, 0))); set("n-rec", String(r.recordings.length)); fold.draw(); year.draw(); });
el("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText("Kholodov, A. MuonHub, public recordings from January to December 2026, CC BY 4.0. https://github.com/alexanderkholodov1/MuonHub"); toast("Citation copied."); } catch { toast("Your browser did not allow copying."); }
});

/* The map: the first station, the visitor's place and the way between them. */
const PLACES = [["Mexico City", 19.4, -99.1], ["São Paulo", -23.6, -46.6], ["Madrid", 40.4, -3.7], ["Nairobi", -1.3, 36.8], ["Delhi", 28.6, 77.2], ["Tokyo", 35.7, 139.7]], RAD = Math.PI / 180;
let spot = { name: "Madrid", lat: 40.4, lon: -3.7 }, seen = { lat: 40.4, lon: -3.7 }, view = null, grid = null;
const relief = new Image(); relief.onload = () => map.draw(); relief.src = "../figure/relief.webp";
const map = canvas(el("chart-map"), (ctx, w, h) => {
  // The map fills its pane; where the pane is narrower than the world, it follows the chosen place.
  const north = 72, wide = Math.min(360, (w / h) * 125), tall = (h / w) * wide, south = north - tall, west = Math.max(-180, Math.min(180 - wide, (seen.lon + QUITO.lon) / 2 - wide / 2)), sx = (v) => ((v - west) / wide) * w, sy = (v) => ((north - v) / tall) * h;
  view = { lon: (x) => west + (x / w) * wide, lat: (y) => north - (y / h) * tall };
  ctx.fillStyle = "#0b2a55"; ctx.fillRect(0, 0, w, h);
  if (relief.naturalWidth) { const k = relief.naturalWidth / 360; ctx.imageSmoothingQuality = "high"; ctx.drawImage(relief, (west + 180) * k, (90 - north) * k, wide * k, tall * k, 0, 0, w, h); }
  const dusk = ctx.createLinearGradient(0, h * 0.45, 0, h); dusk.addColorStop(0, "#06214f00"); dusk.addColorStop(1, "#06214f80"); ctx.fillStyle = dusk; ctx.fillRect(0, 0, w, h);
  const v = (p) => [Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)], a = v(QUITO), b = v(seen), angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  if (angle > 0.02) {
    const way = Array.from({ length: 97 }, (_, i) => { const t = i / 96, s = Math.sin(angle), m = Math.sin((1 - t) * angle) / s, n = Math.sin(t * angle) / s, p = a.map((q, j) => q * m + b[j] * n); return [sx(Math.atan2(p[1], p[0]) / RAD), sy(Math.asin(p[2]) / RAD)]; });
    const line = (from, to) => { ctx.beginPath(); for (let i = from; i <= to; i++) i > from && Math.abs(way[i][0] - way[i - 1][0]) < w / 2 ? ctx.lineTo(...way[i]) : ctx.moveTo(...way[i]); ctx.stroke(); };
    ctx.lineCap = ctx.lineJoin = "round"; ctx.strokeStyle = "#ffffff26"; ctx.lineWidth = 7; line(0, 96); ctx.strokeStyle = "#ffd2b4"; ctx.lineWidth = 2; line(0, 96);
  }
  const spotAt = (p, colour, label, ring) => { const x = sx(p.lon), y = sy(p.lat), g = ctx.createRadialGradient(x, y, 0, x, y, 34); g.addColorStop(0, `${ring}99`); g.addColorStop(1, `${ring}00`); ctx.fillStyle = g; ctx.fillRect(x - 34, y - 34, 68, 68); ctx.fillStyle = colour; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); ctx.stroke(); note(ctx, label, x, y + 24, { align: "center", colour: "#fff", ground: "#0b2a55", weight: 640 }); };
  spotAt(QUITO, C.copper, "First station", "#ffb488"); if (angle > 0.02) spotAt(seen, "#2f82dc", "Yours", "#bfe0ff");
});
/** The least rigidity a cosmic ray needs to arrive, between the values calculated every five degrees. */
const rigidity = (lat, lon) => { const u = Math.max(0, Math.min(grid.rows.length - 1.001, (lat - grid.south) / grid.step)), v = ((((lon - grid.west) % 360) + 360) % 360) / grid.step, i = Math.floor(u), j = Math.floor(v), q = (r, c) => grid.rows[r][c % grid.rows[r].length], a = u - i, b = v - j; return (q(i, j) * (1 - b) + q(i, j + 1) * b) * (1 - a) + (q(i + 1, j) * (1 - b) + q(i + 1, j + 1) * b) * a; };
function tell() {
  const far = 6371 * Math.acos(Math.min(1, Math.sin(spot.lat * RAD) * Math.sin(QUITO.lat * RAD) + Math.cos(spot.lat * RAD) * Math.cos(QUITO.lat * RAD) * Math.cos((spot.lon - QUITO.lon) * RAD)));
  set("j-name", spot.name ?? `${Math.abs(spot.lat).toFixed(1)}° ${spot.lat < 0 ? "S" : "N"}, ${Math.abs(spot.lon).toFixed(1)}° ${spot.lon < 0 ? "W" : "E"}`); set("j-far", fmt(Math.round(far / 10) * 10));
  if (grid) { const gap = rigidity(spot.lat, spot.lon) - grid.quito; set("spot-say", far < 300 ? "Close enough for the two to check each other." : Math.abs(gap) < 1 ? "Almost the same cosmic rays arrive as in Quito, so each can check the other." : gap < 0 ? "Weaker cosmic rays arrive here that the Earth’s magnetic field keeps away from Quito." : "Only stronger cosmic rays arrive here than in Quito: the Earth’s magnetic field turns the rest away."); }
  $$(".places button").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === spot.name)));
}
const go = (lat, lon, name) => { spot = { name, lat: Math.max(-58, Math.min(70, lat)), lon: ((lon + 540) % 360) - 180 }; tell(); if (still.matches) { seen = { ...spot }; map.draw(); } };
whileSeen(el("chart-map"), () => { const dy = spot.lat - seen.lat, dx = ((spot.lon - seen.lon + 540) % 360) - 180; if (Math.abs(dx) + Math.abs(dy) < 0.02) return; seen = { lat: seen.lat + dy * 0.12, lon: seen.lon + dx * 0.12 }; map.draw(); });
$(".places").append(...PLACES.map(([name, lat, lon]) => { const b = document.createElement("button"); b.textContent = name; b.onclick = () => go(lat, lon, name); return b; }));
el("chart-map").addEventListener("click", (e) => { const b = el("chart-map").getBoundingClientRect(); go(view.lat(e.clientY - b.top), view.lon(e.clientX - b.left)); });
el("chart-map").addEventListener("keydown", (e) => { const d = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; if (d) { e.preventDefault(); go(spot.lat + d[0] * 2, spot.lon + d[1] * 2); } });
fetch("../figure/data/cutoff.json").then((r) => r.json()).then((g) => { grid = g; tell(); }); tell();

/* The lens lies under what is chosen; in the bar it says which part is being read. */
const links = $$(".bar nav a:not(.button)"), here = new IntersectionObserver((e) => { for (const v of e) if (v.isIntersecting) links.forEach((a) => (a.hash === `#${v.target.id}` ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"))); }, { rootMargin: "-45% 0px -54% 0px" });
$$("main > section").forEach((s) => here.observe(s));
lens($(".bar nav"), "[aria-current]"); lens($(".steps"), "[aria-selected=true]"); $$(".switch").forEach((s) => lens(s, "[aria-pressed=true]"));
$$("[data-page]").forEach((b) => b.addEventListener("click", () => toast(`In the finished site this opens ${b.dataset.page}.`)));
