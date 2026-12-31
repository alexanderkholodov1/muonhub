import { C, canvas, clock, day, fmt, frame, note, still, whileSeen } from "./figure.js";
import { feed, onFeed, recorded, shownNow } from "./feed.js";
import { grounds } from "./ground.js";
import { earth } from "./earth.js";
import { cases } from "./cases.js";
import { skyScreen } from "./sky.js";
import { timeScreen } from "./time.js";
import { benchScreen } from "./bench.js";
import { worldScreen } from "./world.js";
import { mount } from "./detector/detector.js";
import { live, recorded as replay } from "./detector/sources.js";

const el = (id) => document.getElementById(id);
const set = (id, text) => { if (el(id).textContent !== text) el(id).textContent = text; };
let toasting = 0;
function toast(text) { set("toast", text); el("toast").classList.add("on"); clearTimeout(toasting); toasting = setTimeout(() => el("toast").classList.remove("on"), 3200); }
function save(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`Saved ${name}`);
}

/* The bar: a scale of the page, and the last minute of the detector. */
const ruler = canvas(el("ruler"), (ctx, w, h) => {
  const page = document.documentElement.scrollHeight - innerHeight, at = page > 0 ? Math.min(1, scrollY / page) : 0, n = w > 900 ? 100 : 50;
  ctx.strokeStyle = C.ink; ctx.beginPath(); ctx.moveTo(0, h - 0.5); ctx.lineTo(w, h - 0.5);
  for (let i = 1; i < n; i++) { const x = Math.round((i / n) * w) + 0.5; ctx.moveTo(x, h); ctx.lineTo(x, h - (i % (n / 10) ? 4 : 8)); }
  ctx.stroke(); ctx.fillStyle = C.copper; ctx.fillRect(0, h - 3, at * w, 3);
});
addEventListener("scroll", () => ruler.draw(), { passive: true });

grounds();
new IntersectionObserver((e) => document.body.classList.toggle("at-top", e.at(-1).isIntersecting)).observe(el("plate")); // the same reading is never seen twice
earth(el("earth"), el("over"), el("stage"), el("plate"));

/* The last minute. */
const strip = canvas(el("strip"), (ctx, w, h) => {
  const now = shownNow(), span = w < 700 ? 30 : 60, end = now ?? 0;
  const f = frame(ctx, w, h, { pad: [2, 1, 25, 40], x: { min: end / 1000 - span, max: end / 1000, major: 10, minor: 1, label: (v) => (now === null ? "" : clock(v * 1000, true)) }, y: { min: 0.2, max: 100, log: true, major: 1, ticks: [1, 10], minorTicks: [0.3, 0.5, 2, 5, 20, 50], label: String }, grid: false });
  f.clip(() => {
    ctx.lineWidth = w < 700 ? 2 : 3;
    for (const e of feed.events) {
      const age = now - e.ts;
      if (e.mv === null || age < 0 || age > span * 1000) continue;
      const x = f.sx(e.ts / 1000), rise = still.matches ? 1 : Math.min(1, age / 250), y = f.sy(Math.max(0.21, e.mv));
      ctx.strokeStyle = age < 2500 ? C.copper : C.blue; ctx.beginPath(); ctx.moveTo(x, f.t + f.H); ctx.lineTo(x, f.t + f.H - (f.t + f.H - y) * rise); ctx.stroke();
    }
  });
  f.edge();
});
let slow = 0;
whileSeen(el("strip"), (t) => { if (!still.matches || t - slow > 1000) { slow = t; strip.draw(); } });

onFeed(() => {
  const last = feed.minutes.at(-1);
  document.body.classList.toggle("is-live", feed.live);
  if (!last) return;
  const when = clock(last.t * 1000), date = day(last.t * 1000), e = Math.round(Math.sqrt(last.c));
  document.querySelector("#tag span").textContent = feed.live ? "Recording now" : `Recorded on ${date}`;
  set("p-value", String(last.c)); set("p-err", `± ${e}`); set("p-time", `${when}, Quito`); set("p-hpa", last.hpa === null ? "not sent" : `${last.hpa.toFixed(1)} hPa`);
  set("bar-value", `${last.c} ± ${e}`); set("bar-unit", feed.live ? "counts in the last minute" : `counts in a minute, ${date}`);
  set("strip-say", feed.live ? "Each line is one detection, as tall as its pulse in mV. The directions on the Earth are illustrative." : `Recorded on ${date}${feed.state === "connecting" ? "; connecting to the detector" : feed.state === "quiet" ? "; the detector is not sending now" : "; the detector cannot be reached now"}. Each line is one detection, as tall as its pulse in mV.`);
});

cases(set);
skyScreen(set);
timeScreen(set, save);
benchScreen(set, save);
worldScreen();

/* The detector's own screen, as in the previous version of the platform. */
(async () => {
  const place = "USFQ, Quito", before = replay({ recent: "../alive/data/recent.json", history: "../alive/data/history.json", place, zone: "America/Guayaquil" });
  await before.ready;
  await mount(el("screen"), live({ url: "https://munhub-1-default-rtdb.firebaseio.com/profiles/hs_500a_2", place, before }), { range: 5 });
})();

recorded.then((r) => {
  set("n-counts", fmt(r.recordings.reduce((s, x) => s + x.counts, 0))); set("n-min", fmt(r.recordings.reduce((s, x) => s + x.minutes, 0))); set("n-rec", String(r.recordings.length));
});
el("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText("Kholodov, A. MuonHub, public recordings from January to December 2026, CC BY 4.0. https://github.com/alexanderkholodov1/MuonHub"); toast("Citation copied."); }
  catch { toast("Your browser did not allow copying."); }
});
document.querySelectorAll("[data-page]").forEach((b) => b.addEventListener("click", () => toast(`In the finished site this opens ${b.dataset.page}.`)));
