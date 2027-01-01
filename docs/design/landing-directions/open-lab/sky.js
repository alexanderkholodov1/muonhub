// The shower: every track is drawn once, whole, in three layers of light, one for each kind of particle. Afterwards only the light of the
// layers changes, when the reader asks for one kind, and a soft glint follows the particle that reaches the detector. Illustrative.
import { canvas, note, still, whileSeen } from "../measurement/figure.js";
import { light } from "./ground.js";

const el = (id) => document.getElementById(id), TOP = 25, HIT = 18, FLOOR = 2.4;
const KINDS = ["light", "core", "muon"];
// A shower is thousands of fine tracks that start along its axis, thickest some way down, and open as they fall. It comes in at a slant, and
// in strands: each early collision sends its own small shower a little to one side, so no two sides are alike.
const SLANT = 0.0155, lean = (km) => SLANT * (km - FLOOR); // x in heights of the panel, from where the axis meets the ground
const tracks = (() => {
  let s = 48213; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647), g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.2832 * rnd());
  const out = { light: [], core: [], muon: [] }; // each track: strength, then x and km of its points
  const strands = [{ from: HIT, x: 0, go: 0, much: 1 }];
  for (let i = 0; i < 13; i++) { const on = strands[Math.floor(rnd() * Math.min(strands.length, 5))], from = Math.max(6, on.from - 0.8 - rnd() * 3.4); strands.push({ from, x: on.x + on.go * (on.from - from), go: on.go + g() * 0.0068, much: 0.25 + 0.75 * rnd() }); }
  // The strands lean to both sides of the axis alike, so the shower stays around the particle that is detected.
  const aside = strands.reduce((a, v) => a + v.much * (v.x + v.go * (v.from - FLOOR)), 0) / strands.reduce((a, v) => a + v.much, 0) / (HIT - FLOOR);
  for (const v of strands) { v.x -= aside * (HIT - v.from); v.go -= aside; }
  const total = strands.reduce((a, v) => a + v.much, 0), pick = () => { let r = rnd() * total; return strands.find((v) => (r -= v.much) <= 0) ?? strands[0]; };
  const birth = (v, mean) => { let km, n = 0; do km = v.from + 0.2 * rnd() - mean * (-Math.log(rnd() * rnd() * rnd()) / 3); while (km < FLOOR + 0.2 && ++n < 50); return Math.max(FLOOR + 0.2, km); };
  const put = (t, x, y) => t.push(x + lean(y), y);
  for (let i = 0; i < 4200; i++) {
    const v = pick(); let y = birth(v, 5.6), deep = v.from - y, off = g() * (0.0016 + 0.0034 * Math.max(0, deep)), x = v.x + v.go * deep + off, slope = v.go + g() * (0.006 + 0.0006 * deep) + off * 0.05, left = -Math.log(rnd()) * 1.4 + 0.3; const t = [0.3 + 0.7 * rnd()]; put(t, x, y);
    while (left > 0 && y > FLOOR) { const step = Math.min(0.5, left, y - FLOOR); x += slope * step; y -= step; slope += g() * 0.0045; left -= 0.5; put(t, x, y); }
    out.light.push(t);
  }
  const straight = (v, mean, wide, long) => { const y = birth(v, mean), x = v.x + v.go * (v.from - y), slope = v.go + Math.max(-1.7, Math.min(1.7, g())) * wide, end = Math.max(FLOOR, y - long), t = [0.35 + 0.65 * rnd()]; put(t, x, y); put(t, x + slope * (y - end), end); return t; };
  { const t = [1.6]; put(t, 0, HIT); put(t, 0, HIT - 5); out.core.push(t); }
  for (const v of strands.slice(1)) { const t = [1.5]; put(t, v.x, v.from); put(t, v.x + v.go * 2, v.from - 2); out.core.push(t); }
  for (let i = 0; i < 260; i++) out.core.push(straight(pick(), 4, 0.008, 0.5 + rnd() * 2));
  for (let i = 0; i < 95; i++) out.muon.push(straight(pick(), 4, 0.0085, rnd() < 0.85 ? 99 : 3 + rnd() * 6));
  out.muon = out.muon.filter((t) => t.at(-2) < 0.16); // none strays alone
  return out;
})();
const INK = { light: ["96,164,255", 0.6, 0.085], core: ["255,150,88", 0.8, 0.26], muon: ["232,243,255", 0.8, 0.3] };
const WAY = [[lean(TOP + 3), TOP + 3], [lean(HIT), HIT], [lean(16.4), 16.4], [0.03, FLOOR]]; // the ray, and the particle that is detected

/** Draws the shower and says which of the four steps the light has reached. */
export function skyPanel(reached) {
  const layers = {}, front = document.createElement("canvas"), now = { light: 1, core: 1, muon: 1 }, want = { ...now };
  let size = "", clock = 1.2, last = 0, step = -1;
  const place = (w, h) => { const floor = h - (w > 900 ? 128 : 150), top = 26, unit = h * (w > 900 ? 1.5 : 0.85), X = w > 900 ? w * 0.29 : w * 0.34; return { floor, x: (v) => X + v * unit, y: (km) => floor - ((km - FLOOR) / (TOP - FLOOR)) * (floor - top) }; };
  function build(w, h, d) {
    const { x, y } = place(w, h);
    for (const kind of KINDS) {
      const c = document.createElement("canvas"); c.width = Math.round(w * d); c.height = Math.round(h * d);
      const ctx = c.getContext("2d"), [rgb, width, alpha] = INK[kind]; ctx.setTransform(d, 0, 0, d, 0, 0); ctx.lineCap = "round"; ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = width;
      const all = kind === "core" ? [[2.4, ...WAY[0], ...WAY[1]], ...tracks.core] : kind === "muon" ? [[2, WAY[2][0], WAY[2][1], WAY[3][0], FLOOR], ...tracks.muon] : tracks.light;
      all.forEach((t, n) => { ctx.lineWidth = n ? width : kind === "light" ? width : 1.5; ctx.strokeStyle = `rgba(${rgb},${Math.min(1, alpha * t[0])})`; ctx.beginPath(); for (let p = 1; p < t.length; p += 2) ctx.lineTo(x(t[p]), y(t[p + 1])); ctx.stroke(); });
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
    const t = clock % 6.4, fall = Math.min(1, t / 3.1), km = TOP + 3 - (TOP + 3 - FLOOR) * fall ** 1.15;
    const phase = still.matches ? -1 : t > 5.9 || km > HIT ? 0 : t < 3.1 ? 1 : t < 3.9 ? 2 : 3; if (phase !== step) { step = phase; reached(phase); }
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    for (const kind of KINDS) { const lag = -light.x * { light: 5, core: 2, muon: 8 }[kind], c = layers[kind]; ctx.globalAlpha = now[kind] * (still.matches ? 0.95 : 0.5 + 0.38 * (fall < 1 ? fall ** 3 : Math.max(0, Math.cos(((t - 3.1) / 3.3) * 1.5708)))); ctx.drawImage(c, lag, 0, w, h);
    }
    // The front of the shower: the same tracks, brighter while it passes. It keeps its pace into the ground, so its light leaves and is never cut.
    if (!still.matches) {
      const head = y(km) + Math.max(0, t - 3.1) * 215, from = Math.max(0, Math.round((head - 170) * d)), to = Math.min(Math.round((floor + 12) * d), Math.round((head + 40) * d)), tall = to - from;
      if (tall > 1) {
        const q = front.getContext("2d"); if (front.width !== Math.round(w * d)) { front.width = Math.round(w * d); front.height = Math.round(210 * d) + 2; }
        q.globalCompositeOperation = "source-over"; q.globalAlpha = 1; q.clearRect(0, 0, front.width, front.height); q.globalCompositeOperation = "lighter";
        for (const kind of KINDS) { q.globalAlpha = now[kind]; q.drawImage(layers[kind], 0, from, front.width, tall, 0, 0, front.width, tall); }
        const veil = q.createLinearGradient(0, (head - 170) * d - from, 0, (head + 40) * d - from); for (const [at, v] of [[0, 0], [0.3, 0.1], [0.55, 0.38], [0.74, 0.8], [0.8, 0.85], [0.88, 0.5], [0.95, 0.12], [1, 0]]) veil.addColorStop(at, `rgba(0,0,0,${v})`);
        q.globalAlpha = 1; q.globalCompositeOperation = "destination-in"; q.fillStyle = veil; q.fillRect(0, 0, front.width, front.height);
        ctx.globalAlpha = 1; ctx.drawImage(front, 0, 0, front.width, tall, -light.x * 5, from / d, w, tall / d);
      }
    }
    ctx.restore();
    ctx.fillStyle = soil; ctx.beginPath(); ctx.arc(w * 0.42, cy, R, Math.PI, 0); ctx.fill();
    // The glint: it slows where the ray strikes, and is gone when the plastic has shone.
    const i = WAY.findIndex((v) => v[1] <= km + 1e-6), b = WAY[Math.max(1, i)], a = WAY[Math.max(1, i) - 1];
    const at = a[0] + ((b[0] - a[0]) * (a[1] - km)) / (a[1] - b[1]), flash = still.matches ? 0.6 : t < 3.1 ? 0 : Math.exp(-(t - 3.1) * 1.5) * Math.min(1, (t - 3.1) * 14), shine = (px, py, r, rgb, k) => { const g = ctx.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(${rgb},${k})`); g.addColorStop(0.3, `rgba(${rgb},${k * 0.35})`); g.addColorStop(1, `rgba(${rgb},0)`); ctx.fillStyle = g; ctx.fillRect(px - r, py - r, r * 2, r * 2); };
    const shift = light.x * -6;
    if (!still.matches && fall < 1) { const k = Math.sin(Math.PI * Math.min(1, fall * 1.04)) ** 0.4; shine(x(at) + shift, y(km), 26, "255,236,220", 0.95 * k); }
    const X = x(WAY[3][0]), Y = y(FLOOR) + 2; shine(X, Y, 130, "150,205,255", 0.25 + 0.75 * flash);
    if (flash) { shine(X, Y, 62, "236,246,255", 0.95 * flash); shine(X, Y, 240, "120,185,255", 0.32 * flash); }
    const slab = ctx.createLinearGradient(0, Y - 9, 0, Y + 9); slab.addColorStop(0, `rgba(255,255,255,${0.75 + 0.25 * flash})`); slab.addColorStop(1, `rgba(150,205,255,${0.55 + 0.45 * flash})`);
    ctx.fillStyle = slab; ctx.beginPath(); ctx.roundRect(X - 30, Y - 8, 60, 16, 4); ctx.fill(); ctx.fillStyle = "#f0a070"; ctx.beginPath(); ctx.roundRect(X + 31, Y - 5, 7, 10, 2); ctx.fill();
    note(ctx, "Detector in Quito, 2,400 m", X, Y + 26, { colour: "#fff", align: "center", weight: 620 });
    note(ctx, w > 900 ? "First collision, some 18 km up" : "18 km up", x(WAY[1][0]) + 14, y(HIT) + 4, { colour: "#c5daf2" });
  });
  let moving = true;
  whileSeen(el("c-sky"), (t) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t; moving = false;
    for (const k of KINDS) { const v = want[k] - now[k]; if (Math.abs(v) > 0.002) { now[k] += still.matches ? v : v * (1 - Math.exp(-dt * 6)); moving = true; } }
    if (!still.matches) { clock += dt; box.draw(); } else if (moving) box.draw();
  });
  return (kind) => KINDS.forEach((k) => (want[k] = kind === "all" || kind === k ? 1 : 0.07));
}
