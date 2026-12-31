// How the page moves: one lens of glass slides to what is chosen, a figure that changes settles into place, and a screen plays its idea
// once when it is reached. Nothing starts from an empty picture.
import { still } from "./figure.js";

/** A lens that lies under the chosen item of a group and slides to the next one. `chosen` finds it. */
export function lens(group, chosen) {
  const i = document.createElement("i"); i.className = "lens"; i.setAttribute("aria-hidden", "true"); group.prepend(i);
  let first = true;
  const go = () => {
    const on = group.querySelector(chosen);
    i.classList.toggle("off", !on);
    if (!on) return;
    if (first || i.classList.contains("jump")) { i.style.transition = "none"; }
    let x = 0, y = 0; for (let e = on; e && e !== group; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
    i.style.transform = `translate(${x}px,${y}px)`; i.style.width = `${on.offsetWidth}px`; i.style.height = `${on.offsetHeight}px`;
    if (first) { i.offsetWidth; i.style.transition = ""; first = false; }
  };
  new MutationObserver(go).observe(group, { subtree: true, attributes: true, attributeFilter: ["aria-selected", "aria-pressed", "aria-current", "class"] });
  new ResizeObserver(go).observe(group);
  document.fonts?.ready.then(go);
  go();
}

/** A figure that changes settles into its new value; it is never blank on the way. */
export function settle(el) {
  if (still.matches) return;
  el.animate([{ transform: "translateY(.16em) scale(.97)", filter: "blur(5px)" }, { transform: "none", filter: "blur(0)" }], { duration: 420, easing: "cubic-bezier(.2,.8,.3,1)" });
}

/** Calls `play` every time the element is reached, and `leave` once it is out of sight, so whoever comes back sees it again. */
export function arrive(el, play, leave = () => {}) {
  let here = false;
  new IntersectionObserver((e) => { const r = e.at(-1).intersectionRatio; if (!here && r >= 0.7) { here = true; play(); } else if (here && r < 0.05) { here = false; leave(); } }, { threshold: [0, 0.05, 0.7] }).observe(el);
}

/** Calls `play` the first time most of the element is on screen. */
export function once(el, play, share = 0.55) {
  const o = new IntersectionObserver((e) => { if (e.at(-1).intersectionRatio >= share) { o.disconnect(); play(); } }, { threshold: [share] });
  o.observe(el);
}

export const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
/** Runs `draw(progress)` from 0 to 1 in `ms`; returns a function that stops it. */
export function run(ms, draw, done) {
  if (still.matches) { draw(1); done?.(); return () => {}; }
  let id = 0; const t0 = performance.now();
  const step = (t) => { const k = Math.max(0, Math.min(1, (t - t0) / ms)); draw(ease(k)); if (k < 1) id = requestAnimationFrame(step); else done?.(); };
  id = requestAnimationFrame(step);
  return () => cancelAnimationFrame(id);
}

/** One gesture of the wheel, one screen: it always comes to rest on a whole one. Keys, touch and the scroll bar rest there by the page's own snap. */
export function pages(screens) {
  const wide = matchMedia("(min-width: 1100px) and (min-height: 640px)"), root = document.documentElement;
  let moving = false, before = 0, when = -1e9, held = null;
  const stops = () => [...screens.map((s) => s.offsetTop), root.scrollHeight - innerHeight];
  // A list inside the page takes the wheel only after the reader has clicked in it: otherwise it would hold the page.
  addEventListener("pointerdown", (e) => { held = null; for (let n = e.target; n instanceof Element && n !== document.body; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) { held = n; break; } }, { passive: true });
  addEventListener("wheel", (e) => {
    if (e.ctrlKey || !wide.matches || document.querySelector("dialog[open]")) return;
    if (held?.contains(e.target) && (e.deltaY > 0 ? held.scrollTop + held.clientHeight < held.scrollHeight - 1 : held.scrollTop > 0)) return;
    e.preventDefault();
    // A trackpad goes on sending after the fingers leave it: a new gesture is one after a silence, or clearly stronger. A mouse sends whole notches, each a gesture.
    const size = Math.abs(e.deltaY), now = performance.now(), turn = Math.abs(e.wheelDeltaY ?? 0), notch = turn >= 120 && turn % 120 === 0;
    const fresh = notch || now - when > 150 || (size > 24 && size > before * 1.6);
    before = size; when = now;
    if (moving || !fresh || size < 1) return;
    const list = stops(), next = e.deltaY > 0 ? list.find((t) => t > scrollY + 8) : list.findLast((t) => t < scrollY - 8);
    if (next === undefined) return;
    if (still.matches) { scrollTo({ top: next, behavior: "instant" }); return; }
    const from = scrollY; moving = true; root.style.scrollSnapType = "none";
    run(Math.abs(next - from) < 300 ? 380 : 820, (k) => scrollTo({ top: from + (next - from) * k, behavior: "instant" }), () => { root.style.scrollSnapType = ""; moving = false; });
  }, { passive: false });
}
