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
