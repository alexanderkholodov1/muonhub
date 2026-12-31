// Particles rain from the sky: showers that never stop, each from where the visitor points, and one particle in each that crosses the
// detector. The flash becomes a pulse that runs along the ground. Everything here is illustrative and says so.
import { canvas, note, still, whileSeen } from "./figure.js";

const el = (id) => document.getElementById(id);
const TOP = 26, HIT = 18, FLOOR = 2.4, FALL = 4200, REST = 1500; // km; milliseconds of a fall and of the rest after it
function shower(seed) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const out = { light: [], core: [], muon: [] };
  const cascade = (x, y, wide, left) => { if (left < 0 || y < FLOOR) return; for (let i = 0; i < 2; i++) { const ny = Math.max(FLOOR, y - 0.7 - rnd() * 1.5), nx = x + g() * wide; out.light.push([x, y, nx, ny]); if (rnd() < 0.84) cascade(nx, ny, wide * 0.96, left - 1); } };
  let x = 0, y = HIT; out.core.push([0, TOP + 3, 0, HIT]);
  for (let i = 0; i < 8 && y > 3; i++) {
    const ny = y - 1.3 - rnd() * 1.4, nx = x + g() * 0.02; out.core.push([x, y, nx, ny]);
    for (let k = 0; k < (i < 4 ? 6 : 3); k++) { const hit = i === 1 && k === 0, turn = y - 0.4 - rnd(), slope = hit ? -x / (y - FLOOR) : g() * 0.045, end = hit || rnd() < 0.8 ? FLOOR : 5 + rnd() * 5, at = (km) => x + (y - km) * slope; out.core.push([x, y, at(turn), turn]); out.muon.push([at(turn), turn, at(end), end]); }
    if (i < 6) for (let c = 0; c < 2; c++) cascade(x + g() * 0.01, y - 0.2, 0.085, i < 4 ? 5 : 4);
    x = nx; y = ny;
  }
  return out;
}
const INK = { light: ["147,197,253", 1.1, 0.34, 0.95], core: ["240,160,112", 2, 0.55, 1], muon: ["255,255,255", 1.7, 0.42, 1] };

export function skyScreen() {
  let old = shower(11), now = shower(7), seed = 7, began = performance.now() - 1500, lean = 0.3, want = 0.3, last = 0, moved = 0;
  const pulses = [];
  const y0 = 84, geometry = (h) => { const floor = h - Math.max(96, h * 0.15); return { floor, y: (km) => floor - ((km - FLOOR) / (TOP - FLOOR)) * (floor - y0) }; };
  const sky = canvas(el("c-sky"), (ctx, w, h) => {
    const { floor, y } = geometry(h), X = w * (w > 900 ? 0.66 : 0.5), unit = Math.min(w * 0.62, 900), t = still.matches ? FALL + REST * 0.5 : performance.now() - began;
    const front = TOP + 2 - (Math.min(1, t / FALL)) * (TOP + 2 - FLOOR), px = (x, km) => X + x * unit + lean * (floor - y(km));
    // One stroke for each kind; the light that falls is in its colour: before the front the last shower fades, behind it the new one stays.
    const total = floor - y(TOP + 3), at = (km) => Math.max(0, Math.min(1, (y(km) - y(TOP + 3)) / total));
    const draw = (set, stops) => { for (const k of ["light", "core", "muon"]) { const [rgb, width, rest, peak] = INK[k], g = ctx.createLinearGradient(0, y(TOP + 3), 0, floor); for (const [km, v] of stops) g.addColorStop(at(km), `rgba(${rgb},${v < 0 ? 0 : v <= 1 ? rest * v : peak * (v - 1)})`); ctx.strokeStyle = g; ctx.lineWidth = width; ctx.beginPath(); for (const s of set[k]) { ctx.moveTo(px(s[0], s[1]), y(s[1])); ctx.lineTo(px(s[2], s[3]), y(s[3])); } ctx.stroke(); } };
    ctx.save(); ctx.lineCap = "round"; ctx.beginPath(); ctx.rect(0, 0, w, floor); ctx.clip();
    if (front > FLOOR + 0.01) draw(old, [[TOP + 3, -1], [front, -1], [Math.max(FLOOR, front - 9), 0.6], [FLOOR, 0.6]]);
    const glow = Math.max(0, 1 - Math.max(0, t - FALL) / 900);
    draw(now, [[TOP + 3, 1], [Math.min(TOP + 3, front + 9), 1], [Math.min(TOP + 3, front + 4), 1 + glow], [Math.min(TOP + 3, front + 2.2), front > FLOOR + 0.1 ? 1.45 : 1 + glow], [front, front > FLOOR + 0.1 ? -1 : 1 + glow]]);
    ctx.restore();
    // The ray that is coming, and where it strikes.
    const hx = px(0, HIT), hy = y(HIT), burst = Math.max(0, 1 - Math.abs(front - HIT + 0.6) / 1.6);
    if (burst > 0) { const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, 90); g.addColorStop(0, `rgba(255,214,186,${burst})`); g.addColorStop(0.25, `rgba(240,160,112,${burst * 0.45})`); g.addColorStop(1, "rgba(240,160,112,0)"); ctx.fillStyle = g; ctx.fillRect(hx - 90, hy - 90, 180, 180); }
    // The ground is the line on which the pulse travels.
    const soil = ctx.createLinearGradient(0, floor, 0, h); soil.addColorStop(0, "#0a2a63a6"); soil.addColorStop(1, "#0a2a6300"); ctx.fillStyle = soil; ctx.fillRect(0, floor, w, h - floor);
    const wave = (d) => (d < 0 ? 0 : (1 - Math.exp(-d / 7)) * Math.exp(-d / 55)), R = X + 58;
    ctx.beginPath(); ctx.moveTo(0, floor); ctx.lineTo(X - 50, floor); ctx.strokeStyle = "#a9cdf280"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(R, floor); for (let x = R; x <= w; x += 2) { let v = 0; for (const p of pulses) v += wave(p.x - (x - R)) * p.size; ctx.lineTo(x, floor - v * 92); } ctx.strokeStyle = "#f0a070"; ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.stroke();
    // The detector: a block of plastic that lights up, and its sensor.
    const hit = still.matches ? 0.4 : t > FALL ? Math.max(0, 1 - (t - FALL) / 900) : 0;
    if (hit) { const g = ctx.createRadialGradient(X, floor - 14, 0, X, floor - 14, 120); g.addColorStop(0, `rgba(190,222,255,${0.8 * hit})`); g.addColorStop(1, "rgba(120,180,255,0)"); ctx.fillStyle = g; ctx.fillRect(X - 120, floor - 134, 240, 240); }
    ctx.fillStyle = `rgba(${150 + 105 * hit},${195 + 55 * hit},255,${0.45 + 0.55 * hit})`; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(X - 46, floor - 28, 92, 28, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#f0a070"; ctx.beginPath(); ctx.roundRect(X + 47, floor - 21, 11, 21, 3); ctx.fill();
    note(ctx, "The detector", X, floor + 22, { colour: "#fff", align: "center", weight: 620 });
    if (w > 900) { for (const [km, s] of [[20, "20 km up"], [11, "airliners, 11 km"], [FLOOR, "first station, 2.4 km"]]) note(ctx, s, w - 44, y(km) + (km === FLOOR ? 22 : 0), { colour: "#c5daf2", align: "right" }); }
    note(ctx, "Illustrative. The width is not to scale.", parseFloat(getComputedStyle(el("sky")).paddingLeft) || 44, h - 26, { colour: "#c5daf2" });
    const told = front > HIT - 1 ? 0 : front > FLOOR + 0.8 ? 1 : 2; [...el("falls").children].forEach((li, i) => li.classList.toggle("on", still.matches || i === told));
  }, 1.3);
  // Each sentence stands at the height of what it tells.
  const place = () => { const h = el("sky").clientHeight, { y } = geometry(h), wide = innerWidth > 900 && h > 600; for (const li of el("falls").children) li.style.top = wide ? `${y(+li.dataset.km)}px` : ""; };
  new ResizeObserver(place).observe(el("sky"));
  const next = () => { old = now; now = shower((seed = (seed * 48271 + 11) % 2147483647)); began = performance.now(); };
  el("sky").addEventListener("pointermove", (e) => { const w = el("sky").clientWidth, h = el("sky").clientHeight, { floor } = geometry(h); want = Math.max(-0.5, Math.min(0.6, (e.clientX - w * 0.66) / Math.max(160, floor - (e.clientY - el("sky").getBoundingClientRect().top)))); moved = performance.now(); if (still.matches) { lean = want; sky.draw(); } });
  el("sky").addEventListener("click", next);
  let flashed = false;
  whileSeen(el("sky"), (t) => {
    if (still.matches) return;
    const dt = Math.min(50, t - last); last = t;
    if (t - moved > 5000) want = 0.42 * Math.sin(t / 4300);
    lean += (want - lean) * (1 - Math.exp(-dt / 180));
    const age = performance.now() - began;
    if (age < FALL) flashed = false; else if (!flashed) { flashed = true; pulses.push({ x: 0, size: 0.55 + Math.random() * 0.45 }); }
    if (age > FALL + REST) next();
    for (const p of pulses) p.x += dt * 0.32; while (pulses.length && pulses[0].x > 1700) pulses.shift();
    sky.draw();
  });
}
