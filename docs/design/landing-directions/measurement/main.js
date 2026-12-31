import { clock, day, fmt, whileSeen } from "./figure.js";
import { feed, onFeed, recorded, shownNow } from "./feed.js";
import { grounds } from "./ground.js";
import { lens, settle } from "./motion.js";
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

grounds();
new IntersectionObserver((e) => document.body.classList.toggle("at-top", e.at(-1).isIntersecting)).observe(el("plate")); // the same reading is never seen twice
earth(el("earth"), el("over"), el("stage"), el("plate"));

/* The minute that is being recorded: every detection so far, at its own moment. */
let told = -1, minute = 0;
whileSeen(el("plate"), () => {
  const now = shownNow(); if (now === null) return;
  const from = Math.floor(now / 60_000) * 60_000, whole = feed.events.length && feed.events[0].ts <= from;
  if (from !== minute) { minute = from; reading(); }
  const n = whole ? feed.events.filter((e) => e.ts >= from && e.ts <= now).length : -2;
  if (n === told) return; told = n;
  set("p-since", `Since ${clock(from)}`); set("p-now", n < 0 ? "…" : String(n));
});

function reading() {
  const now = shownNow(), last = feed.minutes.filter((m) => m.t * 1000 + 60_000 <= now).at(-1) ?? feed.minutes.at(-1);
  document.body.classList.toggle("is-live", feed.live);
  if (!last) return;
  const when = clock(last.t * 1000), date = day(last.t * 1000), e = Math.round(Math.sqrt(last.c));
  document.querySelector("#tag span").textContent = feed.live ? "Recording now" : `Recorded on ${date}`;
  if (el("p-value").textContent !== String(last.c)) { set("p-value", String(last.c)); settle(el("p-value").parentElement); }
  set("p-err", `± ${e}`); set("p-time", `${when}, Quito`); set("p-hpa", last.hpa === null ? "not sent" : `${last.hpa.toFixed(1)} hPa`);
  set("bar-value", `${last.c} ± ${e}`); set("bar-unit", feed.live ? "counts in the last minute" : `counts in a minute, ${date}`);
}
onFeed(reading);

skyScreen(set);
timeScreen(set, save);
benchScreen(set, save);
cases(set);
worldScreen();

/* The bar takes the tone of the screen behind it, and its lens marks where one is. */
const links = [...document.querySelectorAll(".bar nav a:not(.button)")];
const under = (band, tell) => { const o = new IntersectionObserver((e) => { for (const v of e) if (v.isIntersecting) tell(v.target); }, { rootMargin: band }); document.querySelectorAll("main > section").forEach((s) => o.observe(s)); };
under("-38px 0px -94% 0px", (s) => document.querySelector(".bar").classList.toggle("dark", s.classList.contains("dark")));
under("-45% 0px -50% 0px", (s) => links.forEach((a) => (a.hash === `#${s.id}` ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"))));
lens(document.querySelector(".bar nav"), "[aria-current]");
lens(document.querySelector("#time .switch"), "[aria-pressed=true]");
lens(document.querySelector("#cases .tabs"), "[aria-selected=true]");
lens(document.querySelector("#bench .tabs"), "[aria-selected=true]");
lens(document.querySelector(".places"), "[aria-pressed=true]");
lens(document.querySelector(".steps"), "li.on");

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
