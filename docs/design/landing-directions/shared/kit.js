// What the pages of round 2 share: seeded chance, the detector's model, the simulated live count, links and motion.
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
/** Moves `now` towards `goal` at the same pace whatever the frame rate. */
export const ease = (now, goal, dt, pace = 5) => goal + (now - goal) * Math.exp(-pace * dt);
export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const $ = (q, r = document) => r.querySelector(q);
export const $$ = (q, r = document) => [...r.querySelectorAll(q)];

export function rng(seed) {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { u, normal: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
}

/** Charged particles a second through 25 cm2 of plastic: about 144 a minute (THEORETICAL-FOUNDATION §10). */
export const RATE = 2.4;

/** A solar storm as a detector could see it: a sudden drop of the rate that heals over days (fraction of the rate). */
export const storm = (day, { at = 4.1, depth = 0.025, heal = 1.7 } = {}) =>
  day < at ? 0 : -depth * smooth((day - at) / 0.35) * Math.exp(-Math.max(0, day - at - 0.35) / heal);

/**
 * Simulated live count of one detector. It stands where the laboratory's feed will be connected:
 * replace this function and keep its two calls. Arrivals are random (Poisson); the minute follows the clock.
 */
export function liveFeed({ onParticle, onTick }) {
  let minute = -1, times = [], next = 0;
  const wait = () => (-Math.log(1 - Math.random()) / RATE) * 1000;
  const fill = (from, to) => { let t = from + wait(); while (t < to) { times.push(t); t += wait(); } next = t; };
  const step = () => {
    const now = Date.now(), m = Math.floor(now / 60000);
    if (m !== minute) { minute = m; times = []; fill(m * 60000, now); }
    else while (next <= now) { times.push(next); if (now - next < 500) onParticle?.(times.length); next += wait(); }
    onTick?.({ count: times.length, seconds: (now - m * 60000) / 1000 });
  };
  step();
  setInterval(() => { if (!document.hidden) step(); }, 100);
}

/** Links to pages of the full site say where they would go; this is a prototype of one page. */
export function siteLinks() {
  const toast = Object.assign(document.createElement("div"), { id: "toast" });
  toast.setAttribute("role", "status");
  document.body.append(toast);
  let timer;
  const say = (text) => {
    toast.textContent = text;
    toast.classList.add("on");
    clearTimeout(timer);
    timer = setTimeout(() => toast.classList.remove("on"), 2600);
  };
  for (const a of $$("a[data-site]"))
    a.addEventListener("click", (e) => { e.preventDefault(); say(`On the full site this opens ${a.dataset.site || a.textContent.trim()}`); });
  return say;
}

/** Runs `frame(seconds, dt)` while the page is visible. */
export function loop(frame) {
  let last = 0, id = 0;
  const run = (ms) => {
    id = requestAnimationFrame(run);
    const dt = Math.min(0.05, Math.max(0.001, (ms - last) / 1000));
    last = ms;
    frame(ms / 1000, dt);
  };
  const set = () => {
    cancelAnimationFrame(id);
    if (!document.hidden) { last = performance.now(); id = requestAnimationFrame(run); }
  };
  document.addEventListener("visibilitychange", set);
  set();
}

/** Position in the page as a number of sections: 0 at the first, 1.5 halfway from the second to the third. */
export function sectionAt(sections) {
  const mid = innerHeight / 2;
  let prev = null;
  for (let i = 0; i < sections.length; i++) {
    const r = sections[i].getBoundingClientRect();
    const c = r.top + r.height / 2;
    if (c > mid) return prev === null ? 0 : i - 1 + (mid - prev) / (c - prev);
    prev = c;
  }
  return sections.length - 1;
}

/** Holds near each whole number, so a scene rests while its section is read. */
export const rest = (p, hold = 0.22) => {
  const i = Math.floor(p);
  return i + smooth((p - i - hold) / (1 - 2 * hold));
};
