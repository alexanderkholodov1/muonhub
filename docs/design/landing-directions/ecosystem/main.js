import { C, DARK, canvas, clock as hourOf, day, fmt, frame, mark, note, still, whileSeen } from "./figure.js";
import { feed, onFeed, recorded, shownNow } from "./feed.js";
import { earth } from "./earth.js";
import { light } from "./light.js";
import { sky } from "./sky.js";
import { precision } from "./precision.js";
import { bench } from "./bench.js";
import { clock } from "./clock.js";
import { volcano } from "./volcano.js";
import { chosen } from "./place.js";
import { mount } from "../alive/detector/detector.js";
import { live, recorded as replay } from "../alive/detector/sources.js";

const el = (id) => document.getElementById(id), $ = (s) => document.querySelector(s), root = Math.sqrt;
const set = (id, text) => { if (el(id).textContent !== text) el(id).textContent = text; };
let toasting = 0;
function toast(text) { set("toast", text); el("toast").classList.add("on"); clearTimeout(toasting); toasting = setTimeout(() => el("toast").classList.remove("on"), 3200); }

/* The light: [on the left, on the right, where it changes, how wide], from paper (0) to the night above the air (1). */
const all = [...document.querySelectorAll("main>section")];
const L = (...at) => ({ at }), alive = (...at) => ({ at, alive: true }), flat = (o) => ({ ...o, tall: [o.at[0], o.at[1], o.at[2], o.at[3]] });
light(all, [{ ...alive(0.0, 0.95, 0.60, 0.62), tall: [0, 0.16, 0.9, 0.9] }, flat(alive(0.99, 0.8, 0.8, 0.9)), L(0.05, 0.4, 0.95, 0.8), L(0.02, 0.22, 0.9, 0.8), L(0.03, 0.26, 0.85, 0.9), flat(alive(0.97, 0.76, 0.7, 1)), alive(0.0, 0.62, 0.92, 0.9), L(0.02, 0.24, 0.8, 0.9), L(0.03, 0.26, 0.95, 0.8), flat(L(0.93, 0.83, 0.7, 1)), flat(alive(0.98, 0.64, 0.80, 0.9))]);

/* The bar: a scale of the page. */
const ruler = canvas(el("ruler"), (ctx, w, h) => {
  const page = document.documentElement.scrollHeight - innerHeight, at = page > 0 ? Math.min(1, scrollY / page) : 0, n = w > 900 ? 100 : 50;
  ctx.strokeStyle = C.ink; ctx.beginPath(); ctx.moveTo(0, h - 0.5); ctx.lineTo(w, h - 0.5);
  for (let i = 1; i < n; i++) { const x = Math.round((i / n) * w) + 0.5; ctx.moveTo(x, h); ctx.lineTo(x, h - (i % (n / 10) ? 4 : 7)); }
  ctx.stroke(); ctx.fillStyle = C.copper; ctx.fillRect(0, h - 3, at * w, 3);
});
addEventListener("scroll", () => ruler.draw(), { passive: true });
const links = new Map([...document.querySelectorAll(".bar nav a:not(.button)")].map((a) => [a.hash.slice(1), a]));
const where = new IntersectionObserver((e) => { for (const v of e) if (v.isIntersecting) links.forEach((a, id) => a.classList.toggle("here", id === v.target.id)); }, { rootMargin: "-50% 0px -49% 0px" });
all.forEach((s) => where.observe(s));

/* The first screen: the Earth, and the last minute of the detector rising from its night. */
earth(el("earth"), el("over"), el("stage"));
let touched = null;
const strip = canvas(el("strip"), (ctx, w, h) => {
  const now = shownNow(), span = w < 700 ? 30 : 60, l = 34, base = h - 24, W = w - l - 2, H = base - 6;
  const lo = Math.log10(0.22), hi = Math.log10(120), y = (mv) => base - ((Math.log10(Math.max(0.23, Math.min(120, mv))) - lo) / (hi - lo)) * H;
  for (const v of [1, 10, 100]) { ctx.strokeStyle = "#ffffff2b"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(l, Math.round(y(v)) + 0.5); ctx.lineTo(l + W, Math.round(y(v)) + 0.5); ctx.stroke(); note(ctx, String(v), l - 7, y(v), { colour: "#dce9f7", align: "right" }); }
  note(ctx, "mV", l - 7, base - 3, { colour: "#dce9f7", align: "right" });
  let hot = null;
  if (now !== null) {
    const sx = (ts) => l + W - ((now - ts) / (span * 1000)) * W;
    ctx.save(); ctx.beginPath(); ctx.rect(l, 0, W + 2, h); ctx.clip(); ctx.lineCap = "round";
    for (const e of feed.events) {
      const age = now - e.ts; if (e.mv === null || age < 0 || age > span * 1000) continue;
      const x = sx(e.ts), top = y(e.mv), young = still.matches ? 0 : Math.max(0, 1 - age / 3000), grow = still.matches ? 1 : Math.min(1, age / 220);
      if (touched !== null && Math.abs(x - touched) < 7 && (!hot || Math.abs(x - touched) < Math.abs(hot.x - touched))) hot = { x, top, e };
      const g = ctx.createLinearGradient(0, base, 0, top), c = young > 0 ? `255,${Math.round(200 + 30 * (1 - young))},${Math.round(150 + 90 * (1 - young))}` : "214,234,255";
      g.addColorStop(0, `rgba(${c},.25)`); g.addColorStop(1, `rgba(${c},1)`);
      ctx.strokeStyle = g; ctx.lineWidth = 2.6 + 2 * young; ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, base + (top - base) * grow); ctx.stroke();
    }
    ctx.strokeStyle = "#ffffffcc"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(l, base + 0.5); ctx.lineTo(l + W, base + 0.5);
    const first = Math.ceil((now - span * 1000) / 1000) * 1000; for (let t = first; t < now; t += 1000) { const x = sx(t); ctx.moveTo(x, base); ctx.lineTo(x, base + (t % 10000 ? 3 : 7)); } ctx.stroke(); ctx.restore();
    for (let t = Math.ceil(first / 10000) * 10000; t < now; t += 10000) { const x = sx(t); if (x > l + 24 && x < l + W - 26) note(ctx, hourOf(t, true), x, base + 16, { colour: "#dce9f7", align: "center" }); }
  }
  if (hot) { ctx.strokeStyle = "#ffb27f"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(hot.x, base); ctx.lineTo(hot.x, hot.top); ctx.stroke(); const right = hot.x > w * 0.7; note(ctx, `${hot.e.mv} mV at ${hourOf(hot.e.ts, true)}`, hot.x + (right ? -12 : 12), Math.min(base - 14, hot.top + 12), { colour: "#0a1b33", ground: "#fff", weight: 680, align: right ? "right" : "left" }); }
});
const hero = $(".hero");
hero.addEventListener("pointermove", (e) => { const b = el("strip").getBoundingClientRect(); touched = e.clientY > b.top - 8 && e.clientY < b.bottom ? e.clientX - b.left : null; });
hero.addEventListener("pointerleave", () => { touched = null; });
let slow = 0;
whileSeen(el("strip"), (t) => { if (t - slow > (still.matches ? 1000 : 32)) { slow = t; strip.draw(); } });

const latest = sky(el("chart-sky"), el("chart-block"), el("row"));
onFeed(() => {
  const last = feed.minutes.at(-1);
  document.body.classList.toggle("is-live", feed.live);
  if (!last) return;
  const from = hourOf(last.t * 1000), date = day(last.t * 1000), e = `± ${Math.round(root(last.c))}`;
  set("tag", feed.live ? "Recording now at USFQ" : `Recorded, ${date}`);
  set("p-value", String(last.c)); set("p-err", e);
  set("p-time", `${from} to ${hourOf(last.t * 1000 + 60_000)} in Quito`);
  set("bar-value", `${last.c} ${e}`);
  set("bar-unit", feed.live ? `counts in the minute from ${from}` : `counts in one minute, ${date}`);
  set("strip-say", { live: "The last minute. Each line is one detection, as tall as its pulse, shown some seconds later.", connecting: `Each line is one detection, as tall as its pulse. Recorded on ${date}, while the live detector answers.`, quiet: `Each line is one detection, as tall as its pulse. Recorded on ${date}; the detector is resting now.`, unavailable: `Each line is one detection, as tall as its pulse. Recorded on ${date}.` }[feed.state]);
  latest();
});

precision(el("chart-long"), $("#precision .switch"), el("j-err"), el("j-say"));
bench(el("chart-bench"), $("#bench .tools"), el("recipe"), el("bench-say"), el("save-view"), toast);
clock(el("clock"), $("#ecosystem .moments>div"), el("clock-say"));
volcano(el("use"), el("volcano"), el("weeks"), (w) => set("weeks-say", w < 1 ? "The first days" : w < 1.95 ? "1 week" : `${Math.floor(w + 0.05)} weeks`), () => innerWidth * (innerWidth > 900 ? 0.68 : 0.5));

/* The end: the station that records now, and the line that waits for the visitor's. */
const next = canvas(el("next"), (ctx, w, h) => {
  const now = shownNow(), small = w < 700, l = small ? 2 : 210, row = h / 2, span = small ? 30 : 60, name = chosen();
  const line = (y, dash) => { ctx.setLineDash(dash); ctx.strokeStyle = dash.length ? "#9cc4ee" : "#ffffffb3"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(l, y); ctx.lineTo(w, y); ctx.stroke(); ctx.setLineDash([]); };
  const base = row - 6, wait = h - 8; line(base, []); line(wait, [7, 6]);
  if (now !== null) { ctx.lineCap = "round"; ctx.lineWidth = 2.6; for (const e of feed.events) { const age = now - e.ts; if (e.mv === null || age < 0 || age > span * 1000) continue; const x = w - (age / (span * 1000)) * (w - l), tall = Math.min(1, Math.log10(Math.max(0.25, e.mv) / 0.2) / 2.4) * (row - (small ? 34 : 14)); ctx.strokeStyle = age < 3000 ? "#ffb27f" : "#cfe6ff"; ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, base - tall); ctx.stroke(); } }
  const say = (y, a, b, c) => { note(ctx, a, 0, small ? y - row + 20 : y - 24, { colour: "#fff", weight: 680, ground: small ? "#0d2358" : undefined }); if (!small) note(ctx, b, 0, y - 4, { colour: c }); };
  say(base, "USFQ, Quito", feed.live ? "recording now" : "recorded", "#ffb27f"); say(wait, name ? `Yours, ${name}` : "Yours", "waiting for its first count", "#cfe6ff");
});
let later = 0; whileSeen(el("next"), (t) => { if (t - later > (still.matches ? 1000 : 32)) { later = t; next.draw(); } });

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
document.querySelectorAll("[data-page]").forEach((b) => b.addEventListener("click", () => toast(`In the finished site this opens ${b.dataset.page}.`)));

/* The instrument's own screen, prepared in a quiet moment and never on arrival. */
// Until its numbers arrive the screen says what it is doing, instead of empty scales.
const filled = new MutationObserver(() => { if ([...el("screen").querySelectorAll(".d-stats b")].some((b) => /\d/.test(b.textContent))) { filled.disconnect(); setTimeout(() => el("screen").classList.remove("reading"), 120); } });
filled.observe(el("screen"), { childList: true, subtree: true, characterData: true });
const quiet = window.requestIdleCallback ?? ((f) => setTimeout(f, 300));
setTimeout(() => quiet(async () => {
  const place = "USFQ, Quito", before = replay({ recent: "../alive/data/recent.json", history: "../alive/data/history.json", place, zone: "America/Guayaquil" });
  await before.ready;
  await mount(el("screen"), live({ url: "https://munhub-1-default-rtdb.firebaseio.com/profiles/hs_500a_2", place, before }), { range: 5 });
}, { timeout: 500 }), 350);

/* Each section settles into place once. Nothing waits invisible, and nothing above starts again. */
if (!still.matches) {
  document.documentElement.classList.add("motion");
  const seen = new IntersectionObserver((e) => { for (const v of e) if (v.isIntersecting || v.boundingClientRect.top < 0) { v.target.classList.add("in"); seen.unobserve(v.target); } }, { threshold: 0.06 });
  all.forEach((v) => seen.observe(v));
}

/* The menu of a narrow screen closes when a section is chosen. */
$(".menu").addEventListener("click", (e) => { if (e.target.closest("a")) $(".menu").open = false; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $(".menu").open) { $(".menu").open = false; $(".menu summary").focus(); } });
document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".menu")) $(".menu").open = false; });
