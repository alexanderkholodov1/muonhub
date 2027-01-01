// The shower: every track is drawn once, whole, in three layers of light, one for each kind of particle. Afterwards only the light of the
// layers changes, when the reader asks for one kind, and a soft glint follows the particle that reaches the detector. Illustrative.
import { canvas, note, still, whileSeen } from "../measurement/figure.js";
import { light } from "./ground.js";

const el = (id) => document.getElementById(id), TOP = 25, HIT = 18, FLOOR = 2.4;
const KINDS = ["light", "core", "muon"];
// A shower is not a tree: it is thousands of fine tracks that start all along its axis, thickest some way down, and open as they fall.
const tracks = (() => {
  let s = 20261; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647), g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.2832 * rnd());
  const out = { light: [], core: [], muon: [] }, axis = (km) => 0.0011 * (HIT - km); // each track: strength, then x and km of its points; x in heights of the panel
  const birth = (mean) => { let km; do km = HIT - mean * (-Math.log(rnd() * rnd() * rnd()) / 3); while (km < FLOOR + 0.2); return km; }; // from the first collision down
  for (let i = 0; i < 5200; i++) {
    let y = birth(7.2), deep = HIT - y, x = axis(y) + g() * 0.0052 * deep, slope = g() * (0.007 + 0.0008 * deep) + (x - axis(y)) * 0.05, left = -Math.log(rnd()) * 1.5 + 0.35; const t = [0.35 + 0.65 * rnd(), x, y];
    while (left > 0 && y > FLOOR) { const step = Math.min(0.55, left, y - FLOOR); x += slope * step; y -= step; slope += g() * 0.0045; left -= 0.55; t.push(x, y); }
    out.light.push(t);
  }
  for (let i = 0; i < 420; i++) { let y = birth(4.6), deep = HIT - y, x = axis(y) + g() * 0.0026 * deep; const slope = g() * 0.011, long = 0.5 + rnd() * 2.2, end = Math.max(FLOOR, y - long); out.core.push([0.4 + 0.6 * rnd(), x, y, x + slope * (y - end), end]); }
  for (let i = 0; i < 130; i++) { const y = birth(4.8), x = axis(y) + g() * 0.001 * (HIT - y), slope = g() * 0.0105, end = rnd() < 0.85 ? FLOOR : FLOOR + rnd() * 6; out.muon.push([0.35 + 0.65 * rnd(), x, y, x + slope * (y - end), Math.min(y, end)]); }
  return out;
})();
const INK = { light: ["112,176,255", 0.6, 0.075], core: ["255,150,88", 0.8, 0.2], muon: ["236,246,255", 0.8, 0.26] };
const WAY = [[0.085, TOP + 3], [0, HIT], [0.002, 16.4], [0.062, FLOOR]]; // the ray, and the particle that is detected

export function skyPanel() {
  const layers = {}, now = { light: 1, core: 1, muon: 1 }, want = { ...now };
  let size = "", clock = 1.2, last = 0;
  const place = (w, h) => { const floor = h - (w > 900 ? 128 : 150), top = 26, unit = h * (w > 900 ? 1.5 : 0.9), X = w > 900 ? w * 0.36 : w * 0.5; return { floor, x: (v) => X + v * unit, y: (km) => floor - ((km - FLOOR) / (TOP - FLOOR)) * (floor - top) }; };
  function build(w, h, d) {
    const { x, y } = place(w, h);
    for (const kind of KINDS) {
      const c = document.createElement("canvas"); c.width = Math.round(w * d); c.height = Math.round(h * d);
      const ctx = c.getContext("2d"), [rgb, width, alpha] = INK[kind]; ctx.setTransform(d, 0, 0, d, 0, 0); ctx.lineCap = "round"; ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = width;
      const all = kind === "core" ? [[1.8, WAY[0][0], WAY[0][1], 0, HIT], ...tracks.core] : kind === "muon" ? [[2, WAY[2][0], WAY[2][1], WAY[3][0], FLOOR], ...tracks.muon] : tracks.light;
      for (const t of all) { ctx.strokeStyle = `rgba(${rgb},${Math.min(1, alpha * t[0])})`; ctx.beginPath(); for (let p = 1; p < t.length; p += 2) ctx.lineTo(x(t[p]), y(t[p + 1])); ctx.stroke(); }
      // The same light again, out of focus: it is what makes the tracks shine.
      const glow = document.createElement("canvas"); glow.width = c.width; glow.height = c.height; const q = glow.getContext("2d"); q.filter = `blur(${10 * d}px)`; q.drawImage(c, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.4; ctx.drawImage(glow, 0, 0);
      layers[kind] = c;
    }
  }
  const box = canvas(el("c-sky"), (ctx, w, h) => {
    const d = Math.min(devicePixelRatio || 1, 2), { floor, x, y } = place(w, h);
    if (size !== `${w}x${h}x${d}`) { size = `${w}x${h}x${d}`; build(w, h, d); }
    const air = ctx.createLinearGradient(0, 0, 0, floor); air.addColorStop(0, "#020a1d"); air.addColorStop(0.5, "#051b43"); air.addColorStop(0.85, "#0a3672"); air.addColorStop(1, "#14559f");
    ctx.fillStyle = air; ctx.fillRect(0, 0, w, h);
    // The ground: the Earth's own curve, with the air shining over it.
    const R = w * 3.4, cy = floor + R, rim = ctx.createRadialGradient(w * 0.42, cy, R - 4, w * 0.42, cy, R + 150); rim.addColorStop(0, "#9fd0ff99"); rim.addColorStop(0.1, "#5fa8ee59"); rim.addColorStop(1, "#4b9cf000"); ctx.fillStyle = rim; ctx.fillRect(0, 0, w, h);
    const soil = ctx.createLinearGradient(0, floor, 0, h + 60); soil.addColorStop(0, "#0e3f80"); soil.addColorStop(0.5, "#06214c"); soil.addColorStop(1, "#031230");
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    for (const kind of KINDS) { ctx.globalAlpha = now[kind]; const lag = { light: 5, core: 2, muon: 8 }[kind]; ctx.drawImage(layers[kind], -light.x * lag, 0, w, h); }
    ctx.restore();
    ctx.fillStyle = soil; ctx.beginPath(); ctx.arc(w * 0.42, cy, R, Math.PI, 0); ctx.fill();
    // The glint: it slows where the ray strikes, and is gone when the plastic has shone.
    const t = clock % 6.4, fall = Math.min(1, t / 3.1), km = TOP + 3 - (TOP + 3 - FLOOR) * fall ** 1.15, i = WAY.findIndex((v) => v[1] <= km + 1e-6), b = WAY[Math.max(1, i)], a = WAY[Math.max(1, i) - 1];
    const at = a[0] + ((b[0] - a[0]) * (a[1] - km)) / (a[1] - b[1]), flash = still.matches ? 0.6 : t < 3.1 ? 0 : Math.exp(-(t - 3.1) * 1.5) * Math.min(1, (t - 3.1) * 14), shine = (px, py, r, rgb, k) => { const g = ctx.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(${rgb},${k})`); g.addColorStop(0.3, `rgba(${rgb},${k * 0.35})`); g.addColorStop(1, `rgba(${rgb},0)`); ctx.fillStyle = g; ctx.fillRect(px - r, py - r, r * 2, r * 2); };
    const shift = light.x * -6;
    if (!still.matches && fall < 1) { const k = Math.sin(Math.PI * Math.min(1, fall * 1.04)) ** 0.4; shine(x(at) + shift, y(km), 26, "255,236,220", 0.95 * k); }
    const X = x(WAY[3][0]), Y = y(FLOOR) + 2; shine(X, Y, 130, "150,205,255", 0.25 + 0.75 * flash);
    const slab = ctx.createLinearGradient(0, Y - 9, 0, Y + 9); slab.addColorStop(0, `rgba(255,255,255,${0.75 + 0.25 * flash})`); slab.addColorStop(1, `rgba(150,205,255,${0.55 + 0.45 * flash})`);
    ctx.fillStyle = slab; ctx.beginPath(); ctx.roundRect(X - 30, Y - 8, 60, 16, 4); ctx.fill(); ctx.fillStyle = "#f0a070"; ctx.beginPath(); ctx.roundRect(X + 31, Y - 5, 7, 10, 2); ctx.fill();
    note(ctx, "Detector in Quito, 2,400 m", X, Y + 26, { colour: "#fff", align: "center", weight: 620 });
    if (w > 900) for (const [v, s] of [[20, "20 km up"], [11, "airliners, 11 km"]]) note(ctx, s, w - 466, y(v), { colour: "#c5daf2", align: "right" });
  });
  let moving = true;
  whileSeen(el("c-sky"), (t) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t; moving = false;
    for (const k of KINDS) { const v = want[k] - now[k]; if (Math.abs(v) > 0.002) { now[k] += still.matches ? v : v * (1 - Math.exp(-dt * 6)); moving = true; } }
    if (!still.matches) { clock += dt; box.draw(); } else if (moving) box.draw();
  });
  return (kind) => KINDS.forEach((k) => (want[k] = kind === "all" || kind === k ? 1 : 0.07));
}
