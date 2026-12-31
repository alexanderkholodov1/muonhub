import { clock, day, fmt, whileSeen } from "./figure.js";
import { feed, onFeed, recorded, shownNow } from "./feed.js";
import { ground } from "./ground.js";
import { lens, pages, settle } from "./motion.js";
import { earth } from "./earth.js";
import { cases } from "./cases.js";
import { skyScreen } from "./sky.js";
import { howScreen } from "./how.js";
import { benchScreen } from "./bench.js";
import { joinScreen } from "./join.js";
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

const screens = [...document.querySelectorAll("main > section")];
ground(el("ground"), screens);
pages(screens);

/* The passage from one screen to the next costs nothing while the page rests. */
let resting = 0;
addEventListener("scroll", () => { document.documentElement.classList.add("going"); clearTimeout(resting); resting = setTimeout(() => { if (screens.some((s) => Math.abs(s.offsetTop - scrollY) < 3) || scrollY + innerHeight > document.documentElement.scrollHeight - 3) document.documentElement.classList.remove("going"); }, 160); }, { passive: true });

/* One Earth, for the first screen and the last: it goes to the nearer one while neither is seen. */
const globe = earth(el("earth"), el("over"), el("stage"), el("plate")), join = joinScreen(set, globe);
const nearer = () => {
  const last = scrollY + innerHeight / 2 > (el("how").offsetTop + el("join").offsetTop) / 2 + innerHeight / 2;
  if (last === (el("stage").parentElement === el("join"))) return;
  if (last) { globe.move(el("join"), el("spot"), (lat, lon) => join.go(lat, lon)); join.open(); } else globe.move(el("what"), el("plate"), null);
};
addEventListener("scroll", nearer, { passive: true }); nearer();

/* The minute that is being recorded: every detection so far, at its own moment. */
let told = -1, minute = 0;
whileSeen(el("plate"), () => {
  const now = shownNow(); if (now === null) return;
  const from = Math.floor(now / 60_000) * 60_000, whole = feed.events.length && feed.events[0].ts <= from;
  if (from !== minute) { minute = from; reading(); }
  const n = whole ? feed.events.filter((e) => e.ts >= from && e.ts <= now - 620).length : -2; // counted when it reaches the reading
  if (n === told) return; told = n;
  set("p-now", n < 0 ? "…" : String(n));
});

function reading() {
  const now = shownNow(), last = feed.minutes.filter((m) => m.t * 1000 + 60_000 <= now).at(-1) ?? feed.minutes.at(-1);
  document.body.classList.toggle("is-live", feed.live);
  if (!last) return;
  const date = day(last.t * 1000);
  el("live-mark").hidden = !feed.live; set("see-live", feed.live ? "See it live" : "See its record");
  document.querySelector("#tag span").textContent = feed.live ? "Recording now, in Quito" : `Recorded on ${date}`;
  if (el("p-value").textContent !== String(last.c)) { set("p-value", String(last.c)); settle(el("p-value").parentElement); }
  set("p-err", `± ${Math.round(Math.sqrt(last.c))}`); set("p-unit", feed.live ? "counts in the last minute" : `counts in the minute of ${clock(last.t * 1000)}`);
  set("how-say", feed.live ? "Follow the copper points: each is a detection the first station has just made." : `Follow the copper points: each is a detection the first station made on ${date}.`);
  set("live-say", feed.live ? "It is recording now, in Quito. Every public station opens like this." : "It is not sending now: this is what it recorded last. Every public station opens like this.");
}
onFeed(reading);

howScreen(set);
skyScreen();
benchScreen(set, save);
cases(set);
el("others").addEventListener("click", () => el("cases").showModal());
el("close-cases").addEventListener("click", () => el("cases").close());
el("cases").addEventListener("click", (e) => { if (e.target === el("cases")) el("cases").close(); });

/* The bar takes the tone of the screen, and its lens marks where one is. */
const links = [...document.querySelectorAll(".bar nav a:not(.button)")];
const here = new IntersectionObserver((e) => { for (const v of e) if (v.isIntersecting) { document.querySelector(".bar").classList.toggle("dark", v.target.classList.contains("dark")); links.forEach((a) => (a.hash === `#${v.target.id}` ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"))); } }, { rootMargin: "-49% 0px -50% 0px" });
screens.forEach((s) => here.observe(s));
lens(document.querySelector(".bar nav"), "[aria-current]");
for (const s of document.querySelectorAll(".switch, .places")) lens(s, "[aria-pressed=true]");
for (const s of document.querySelectorAll(".tabs")) lens(s, "[aria-selected=true]");

/* The detector's own screen, as in the previous version of the platform. */
(async () => {
  const place = "USFQ, Quito", before = replay({ recent: "../alive/data/recent.json", history: "../alive/data/history.json", place, zone: "America/Guayaquil" });
  await before.ready;
  await mount(el("screen"), live({ url: "https://munhub-1-default-rtdb.firebaseio.com/profiles/hs_500a_2", place, before }), { range: 5, slots: ["events", "sipm", "temp", "terminal"] });
})();

recorded.then((r) => set("n-counts", fmt(r.recordings.reduce((s, x) => s + x.counts, 0))));
el("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText("Kholodov, A. MuonHub, public recordings from January to December 2026, CC BY 4.0. https://github.com/alexanderkholodov1/MuonHub"); toast("Citation copied."); }
  catch { toast("Your browser did not allow copying."); }
});
document.querySelectorAll("[data-page]").forEach((b) => b.addEventListener("click", () => toast(`In the finished site this opens ${b.dataset.page}.`)));
