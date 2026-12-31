// What a detector would add at each place: the cutoff rigidity of the Earth's field, over its relief.
import { C, DARK, canvas, fmt, frame, note, still, whileSeen } from "./figure.js";
import { feed, shownNow } from "./feed.js";
import { QUITO } from "./earth.js";
import { run, settle } from "./motion.js";

const el = (id) => document.getElementById(id);
const PLACES = [["Mexico City", 19.4, -99.1], ["São Paulo", -23.6, -46.6], ["Madrid", 40.4, -3.7], ["Nairobi", -1.3, 36.8], ["Delhi", 28.6, 77.2], ["Bangkok", 13.8, 100.5], ["Tokyo", 35.7, 139.7], ["Sydney", -33.9, 151.2]];
const SOUTH = -60, NORTH = 65;
export function worldScreen() {
  let kept = null, labels = [], here = null, halt = () => {}, rings = [], heard = null, drift = 0, grid = null, field = null, mapFrame = null, spot = { name: "Nairobi", lat: -1.3, lon: 36.8 };
  const relief = new Image(); relief.onload = () => { kept = null; map.draw(); }; relief.src = "../figure/relief.webp";
  /** The rigidity at a place: a smooth curve (Catmull-Rom) through the values calculated every five degrees. */
  function rigidity(lat, lon) {
    const u = (lat - grid.south) / grid.step, v = ((((lon - grid.west) % 360) + 360) % 360) / grid.step, i = Math.floor(u), j = Math.floor(v);
    const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    const cell = (r, c) => grid.rows[Math.max(0, Math.min(grid.rows.length - 1, r))][(c + 72) % 72], row = (r) => cr(cell(r, j - 1), cell(r, j), cell(r, j + 1), cell(r, j + 2), v - j);
    return Math.max(0, cr(row(i - 1), row(i), row(i + 1), row(i + 2), u - i));
  }
  fetch("../figure/data/cutoff.json").then((r) => r.json()).then((g) => {
    grid = g;
    field = Array.from({ length: NORTH - SOUTH + 1 }, (_, a) => Array.from({ length: 361 }, (_, o) => rigidity(SOUTH + a, o - 180)));
    // The lines are drawn from means over 5 degrees, so that the calculation's own steps do not make false islands.
    for (let pass = 0; pass < 2; pass++) field = field.map((row, a) => row.map((_, o) => { let sum = 0, n = 0; for (let i = Math.max(0, a - 2); i <= Math.min(field.length - 1, a + 2); i++) for (let j = -2; j <= 2; j++) { sum += field[i][(o + j + 360) % 360]; n++; } return sum / n; }));
    kept = null; tell();
  });
  /** The part of the map that does not change: the relief and the lines of equal rigidity. */
  function ground(ctx, f, west, wide) {
    if (relief.naturalWidth) { const k = relief.naturalWidth / 360; ctx.imageSmoothingQuality = "high"; ctx.drawImage(relief, (west + 180) * k, (90 - NORTH) * k, wide * k, (NORTH - SOUTH) * k, f.l, f.t, f.W, f.H); ctx.fillStyle = "#0b2a5524"; ctx.fillRect(f.l, f.t, f.W, f.H); }
    labels = [];
    if (field) for (let level = 2; level <= 16; level += 2) {
      ctx.beginPath();
      for (let a = 0; a < NORTH - SOUTH; a++) for (let o = 0; o < 360; o++) {
        const p = [field[a][o], field[a][o + 1], field[a + 1][o + 1], field[a + 1][o]], cut = [];
        for (let s = 0; s < 4; s++) { const u = p[s], v = p[(s + 1) % 4]; if (u < level === v < level) continue; const t = (level - u) / (v - u), [dx, dy] = [[t, 0], [1, t], [1 - t, 1], [0, 1 - t]][s]; cut.push([f.sx(o - 180 + dx), f.sy(SOUTH + a + dy)]); }
        for (let c = 0; c + 1 < cut.length; c += 2) { ctx.moveTo(...cut[c]); ctx.lineTo(...cut[c + 1]); if ((o - 180) % 90 === (level % 4 ? -25 : 20)) labels.push([...cut[c], level]); }
      }
      ctx.strokeStyle = "#0b2a5580"; ctx.lineWidth = 3.2; ctx.stroke(); ctx.strokeStyle = "#fff"; ctx.lineWidth = level % 4 ? 0.9 : 1.6; ctx.stroke();
    }
  }
  const map = canvas(el("chart-map"), (ctx, w, h) => {
    const W = w - 48, H = h - 30, wide = w > 700 ? 360 : Math.min(360, (W / H) * (NORTH - SOUTH)), west = wide > 355 ? -180 : Math.max(-180, Math.min(180 - wide, spot.lon - wide / 2)), side = (v, p, n) => `${Math.abs(v)}°${v ? ` ${v > 0 ? p : n}` : ""}`;
    const f = (mapFrame = frame(ctx, w, h, { pad: [2, 2, 28, 46], x: { min: west, max: west + wide, major: 30, minor: 10, label: (v) => side(v, "E", "W") }, y: { min: SOUTH, max: NORTH, major: 20, minor: 5, label: (v) => side(v, "N", "S") }, colours: { ...DARK, soft: "#dfeaf6" }, grid: false, base: false }));
    const d = ctx.canvas.width / w, sign = `${w}x${h}x${west}`;
    if (kept?.sign !== sign) { kept = document.createElement("canvas"); kept.sign = sign; kept.width = ctx.canvas.width; kept.height = ctx.canvas.height; const g = kept.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); ground(g, f, west, wide); }
    const at = here ?? spot;
    ctx.save(); ctx.beginPath(); ctx.roundRect(f.l, f.t, f.W, f.H, 18); ctx.clip(); ctx.drawImage(kept, 0, 0, w, h);
    {
      const qx = f.sx(QUITO.lon), qy = f.sy(QUITO.lat), x = f.sx(at.lon), y = f.sy(at.lat);
      // The shortest way over the Earth between the two, with a light that travels it.
      const v = (p) => { const la = (p.lat * Math.PI) / 180, lo = (p.lon * Math.PI) / 180; return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]; }, A = v(QUITO), B = v(at), angle = Math.acos(Math.min(1, A.reduce((q, e, i) => q + e * B[i], 0)));
      if (angle > 0.05) {
        const way = Array.from({ length: 73 }, (_, i) => { const t = i / 72, p = A.map((e, j) => (Math.sin((1 - t) * angle) * e + Math.sin(t * angle) * B[j]) / Math.sin(angle)); return [f.sx((Math.atan2(p[1], p[0]) * 180) / Math.PI), f.sy((Math.asin(p[2]) * 180) / Math.PI)]; });
        const line = (from, to) => { ctx.beginPath(); for (let i = from; i <= to; i++) i > from && Math.abs(way[i][0] - way[i - 1][0]) < f.W / 2 ? ctx.lineTo(...way[i]) : ctx.moveTo(...way[i]); ctx.stroke(); };
        ctx.lineCap = "round"; ctx.strokeStyle = "#04163a8c"; ctx.lineWidth = 5; line(0, 72); ctx.strokeStyle = "#ffc4a0"; ctx.lineWidth = 2; line(0, 72);
        if (!still.matches) { const p = Math.floor(72 - ((drift * 26) % 90)); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3.5; if (p < 72) line(Math.max(0, p), Math.min(72, Math.max(0, p) + 7)); }
      }
      for (const r of rings) { const k = (performance.now() - r) / 1500; if (k < 1) { ctx.strokeStyle = `rgba(255,226,206,${1 - k})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(qx, qy, 7 + (1 - (1 - k) ** 3) * 26, 0, 7); ctx.stroke(); } }
      const put = [];
      for (const [lx, ly, level] of labels) if (put.every(([a, b]) => Math.hypot(a - lx, b - ly) > 20) && lx > f.l + 20 && lx < f.l + f.W - 20 && ly > f.t + 14 && ly < f.t + f.H - 14 && Math.hypot(lx - x, ly - y) > 24) { put.push([lx, ly]); note(ctx, String(level), lx, ly, { colour: "#fff", ground: "#123f7c", align: "center", weight: 640 }); }
      ctx.fillStyle = C.copper; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(qx, qy, 6.5, 0, 7); ctx.fill(); ctx.stroke();
      const inner = qx < f.l + 130; note(ctx, "First station", qx + (inner ? 14 : -14), qy, { align: inner ? "left" : "right", colour: "#fff", ground: "#9d4d1e", weight: 640 });
      ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke();
      const right = x > f.l + f.W - 160; note(ctx, spot.name ? `${spot.name}?` : "Yours?", x + (right ? -18 : 18), y - 16, { colour: C.ink, ground: "#fff", weight: 640, align: right ? "right" : "left" });
    }
    ctx.restore();
    f.edge();
  });
  function tell() {
    if (!grid) return map.draw();
    const v = rigidity(spot.lat, spot.lon), R = Math.PI / 180, far = 6371 * Math.acos(Math.min(1, Math.sin(spot.lat * R) * Math.sin(QUITO.lat * R) + Math.cos(spot.lat * R) * Math.cos(QUITO.lat * R) * Math.cos((spot.lon - QUITO.lon) * R)));
    const box = el("spot"), gap = v - grid.quito;
    box.innerHTML = `<h2></h2><p class="means"></p><p class="value"><b></b><span>GV</span></p><p class="unit">the least a cosmic ray needs to reach the air from straight above</p><dl><div><dt>At the first station</dt><dd>${grid.quito.toFixed(1)} GV</dd></div><div><dt>Nearest station</dt><dd>${fmt(Math.round(far / 10) * 10)} km away</dd></div></dl>`;
    box.querySelector(".means").textContent = far < 300 ? "Close to the first station: the two could check each other." : Math.abs(gap) < 1 ? "Almost the same cosmic rays arrive as at the first station, so the two could check each other from far apart." : gap < 0 ? "Weaker cosmic rays arrive here that hardly reach the first station. Yours would be the first public MuonHub station to record them." : "Only stronger cosmic rays than at the first station arrive here. A detector would show how the count changes without the weaker ones.";
    box.querySelector("h2").textContent = spot.name ?? `${Math.abs(spot.lat).toFixed(1)}° ${spot.lat < 0 ? "S" : "N"}, ${Math.abs(spot.lon).toFixed(1)}° ${spot.lon < 0 ? "W" : "E"}`;
    box.querySelector("b").textContent = v < 0.5 ? "under 0.5" : v.toFixed(1);
    document.querySelectorAll(".places button").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === spot.name)));
    map.draw();
  }
  // Each detection of the first station is a ring at its place, at its own moment.
  whileSeen(el("chart-map"), (t) => {
    if (still.matches) return;
    drift = t / 1000; const now = shownNow();
    if (now !== null) { if (heard !== null && now > heard && now - heard < 2000) for (const e of feed.events) if (e.ts > heard && e.ts <= now) rings.push(performance.now()); heard = now; }
    rings = rings.filter((r) => performance.now() - r < 1500);
    map.draw();
  });
  const go = (lat, lon, name) => { const from = here ?? spot; halt(); spot = { name, lat: Math.max(SOUTH, Math.min(NORTH, lat)), lon: ((lon + 540) % 360) - 180 }; here = { ...from }; halt = run(900, (k) => { here = { lat: from.lat + (spot.lat - from.lat) * k, lon: from.lon + (spot.lon - from.lon) * k }; }, () => { here = null; map.draw(); }); tell(); settle(el("spot").querySelector(".value")); };
  document.querySelector(".places").append(...PLACES.map(([name, lat, lon]) => { const b = document.createElement("button"); b.textContent = name; b.onclick = () => go(lat, lon, name); return b; }));
  el("chart-map").addEventListener("click", (e) => { const b = el("chart-map").getBoundingClientRect(), f = mapFrame, lat = SOUTH + ((f.t + f.H - (e.clientY - b.top)) / f.H) * (NORTH - SOUTH); if (lat >= SOUTH && lat <= NORTH && e.clientX - b.left > f.l) go(lat, f.value(e.clientX - b.left)); });
  el("chart-map").addEventListener("keydown", (e) => { const d = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; if (d) { e.preventDefault(); go(spot.lat + d[0] * 2, spot.lon + d[1] * 2); } });
  tell();
}
