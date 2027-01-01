export const still = matchMedia("(prefers-reduced-motion: reduce)");

/** A canvas that knows its size in CSS pixels and is drawn again when it changes. */
export function canvas(el, draw) {
  const ctx = el.getContext("2d"), box = { ctx, w: 0, h: 0, draw: () => box.w && render() };
  const ratio = () => Math.min(devicePixelRatio || 1, 2);
  const render = () => { const d = ratio(); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, box.w, box.h); draw(ctx, box.w, box.h); };
  new ResizeObserver(() => { const d = ratio(); box.w = el.clientWidth; box.h = el.clientHeight; el.width = Math.round(box.w * d); el.height = Math.round(box.h * d); box.draw(); }).observe(el);
  return box;
}

/** Runs `step(now)` each frame while the element is on screen and the page is visible. */
export function whileSeen(el, step) {
  let seen = false, id = 0;
  const plan = () => { if (!id && seen && !document.hidden) id = requestAnimationFrame((t) => { id = 0; step(t); plan(); }); };
  new IntersectionObserver((e) => { seen = e.at(-1).isIntersecting; plan(); }).observe(el);
  document.addEventListener("visibilitychange", plan);
}
