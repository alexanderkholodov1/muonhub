import { earth } from "./earth.js";
import { light } from "./light.js";
import { still } from "./seen.js";
import { storm } from "./storm.js";
import { volcano } from "./volcano.js";
import { mount } from "./detector/detector.js";
import { live, recorded } from "./detector/sources.js";

const el = (id) => document.getElementById(id);
const root = document.documentElement;
const place = "USFQ, Quito";
const source = live({
  url: "https://munhub-1-default-rtdb.firebaseio.com/profiles/hs_500a_2", place,
  before: recorded({ recent: "data/recent.json", history: "data/history.json", place, zone: "America/Guayaquil" }),
});

/* The light: each colour stands at a height of the page, between the parts it belongs to. */
const at = (id, k) => { const b = el(id).getBoundingClientRect(); return b.top + scrollY + b.height * k; };
light(el("light"), () => [
  [0, "#030d24", 1], [at("sky", 0.45), "#08265a", 1], [at("sky", 1), "#17498a", 0.7],
  [at("instrument", 0.3), "#123c76", 0.45], [at("screen", 0.85), "#2a68a8", 0.4],
  [at("reading", 1), "#2f6fae", 0.6], [at("mountain", 0.09), "#dfeaf5", 0.8], [at("view", 0.02), "#e9eff6", 0.8], [at("view", 0.42), "#ffdcc0", 0.7],
  [at("view", 1), "#f1f5fa", 0.5], [document.body.scrollHeight, "#dbe8f5", 0.8],
]);

/* The sky. */
earth(el("earth"), el("over"), el("stage"), el("plate"), source, () => {});
let state = null, counted = 0, upTo = null;
source.on(() => {
  if (!source.label) return; // nothing to show yet
  el("station").textContent = source.label;
  document.body.dataset.state = source.state;
  if (state === source.state) return;
  state = source.state; counted = 0; upTo = null;
  el("count-say").textContent = state === "live" ? "detections in Quito while you read this" : `detections in Quito, ${source.label.replace("Recorded on", "played again from")}`;
});
const count = el("count");
setInterval(() => {
  if (document.hidden || !source.events.length) return;
  const now = source.now();
  if (upTo === null || now < upTo) { upTo = now; count.textContent = String(counted); return; }
  let n = 0;
  for (const e of source.events) if (e.ts > upTo && e.ts <= now) n++;
  upTo = now;
  if (!n) return;
  counted += n;
  count.textContent = counted.toLocaleString("en-US");
  if (!still.matches) count.animate([{ textShadow: "0 0 34px rgba(255,170,110,.95)" }, { textShadow: "0 0 34px rgba(255,170,110,0)" }], { duration: 700, easing: "ease-out" });
}, 120);

/* Words that carry light: the spot follows the pointer, late and softly. */
const spot = { x: 0.7, y: 0.4, tx: 0.7, ty: 0.4 }, lit = el("lit");
if (matchMedia("(pointer: fine)").matches && !still.matches) {
  let id = 0;
  const step = () => { spot.x += (spot.tx - spot.x) * 0.07; spot.y += (spot.ty - spot.y) * 0.07; lit.style.setProperty("--x", `${spot.x * 100}%`); lit.style.setProperty("--y", `${spot.y * 100}%`); id = Math.abs(spot.tx - spot.x) + Math.abs(spot.ty - spot.y) > 0.002 ? requestAnimationFrame(step) : 0; };
  el("sky").addEventListener("pointermove", (e) => { const b = lit.getBoundingClientRect(); spot.tx = Math.max(-0.3, Math.min(1.3, (e.clientX - b.left) / b.width)); spot.ty = Math.max(-1, Math.min(2, (e.clientY - b.top) / b.height)); id ||= requestAnimationFrame(step); });
}

/* Each part comes in its own way, once. Without motion everything is simply there. */
if (!still.matches) {
  root.classList.add("motion");
  const seen = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) { e.target.classList.add("in"); seen.unobserve(e.target); } }, { threshold: 0.18, rootMargin: "0px 0px -6% 0px" });
  document.querySelectorAll("[data-in]").forEach((e) => seen.observe(e));
}
const bar = el("bar"), pale = () => bar.classList.toggle("pale", el("mountain").getBoundingClientRect().top < 70) || bar.classList.toggle("dusk", scrollY > 60);
addEventListener("scroll", pale, { passive: true }); pale();

/* The instrument is prepared shortly before it is reached. */
new IntersectionObserver(async (e, me) => {
  if (!e.at(-1).isIntersecting) return;
  me.disconnect();
  await source.before.ready;
  const module = await mount(el("screen"), source, { range: 5 });
  let kept = null;
  document.querySelectorAll("[data-mark]").forEach((b) => {
    const on = (k) => { module.emphasise(k); document.querySelectorAll("[data-mark]").forEach((x) => x.classList.toggle("on", x.dataset.mark === k)); };
    b.addEventListener("pointerenter", (ev) => ev.pointerType !== "touch" && on(b.dataset.mark));
    b.addEventListener("pointerleave", (ev) => ev.pointerType !== "touch" && on(kept));
    b.addEventListener("click", () => { kept = kept === b.dataset.mark ? null : b.dataset.mark; module.range(5).then(() => on(kept)); });
  });
}, { rootMargin: "500px" }).observe(el("screen"));

storm(el("storm"));
volcano(el("view"), el("volcano"), el("weeks"), (w) => { el("weeks-say").textContent = w < 1 ? "The first days" : w < 1.95 ? "1 week" : `${Math.floor(w + 0.05)} weeks`; });
