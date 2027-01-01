// What would your detector add? The rigidity a cosmic ray needs to arrive at each place, over the real relief.
import { C, DARK, canvas, fmt, frame, note } from "./figure.js";
import { QUITO } from "./earth.js";

const el = (id) => document.getElementById(id), $ = (s) => document.querySelector(s);
const PLACES = [["Quito", QUITO.lat, QUITO.lon], ["Mexico City", 19.4, -99.1], ["Bogotá", 4.7, -74.1], ["São Paulo", -23.6, -46.6], ["Buenos Aires", -34.6, -58.4], ["Madrid", 40.4, -3.7], ["Nairobi", -1.3, 36.8], ["Bangkok", 13.8, 100.5]];
const SOUTH = -60, NORTH = 65;
let grid = null, spot = { name: "Mexico City", lat: 19.4, lon: -99.1 };
const relief = new Image();
relief.onload = () => map.draw();
relief.src = "../figure/relief.webp";
/** The rigidity at a place: a smooth curve (Catmull-Rom) through the values calculated every five degrees. */
function rigidity(lat, lon) {
  const u = (lat - grid.south) / grid.step, v = (((lon - grid.west) % 360) + 360) % 360 / grid.step, i = Math.floor(u), j = Math.floor(v);
  const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const cell = (r, c) => grid.rows[Math.max(0, Math.min(grid.rows.length - 1, r))][(c + 72) % 72];
  const row = (r) => cr(cell(r, j - 1), cell(r, j), cell(r, j + 1), cell(r, j + 2), v - j);
  return Math.max(0, cr(row(i - 1), row(i), row(i + 1), row(i + 2), u - i));
}
let field = null, mapFrame = null;
fetch("../figure/data/cutoff.json").then((r) => r.json()).then((g) => {
  grid = g;
  field = Array.from({ length: NORTH - SOUTH + 1 }, (_, a) => Array.from({ length: 361 }, (_, o) => rigidity(SOUTH + a, o - 180)));
  // The lines are drawn from means over 5 degrees, so that the calculation's own steps do not make false islands.
  for (let pass = 0; pass < 2; pass++) field = field.map((row, a) => row.map((_, o) => {
    let sum = 0, n = 0;
    for (let i = Math.max(0, a - 2); i <= Math.min(field.length - 1, a + 2); i++) for (let j = -2; j <= 2; j++) { sum += field[i][(o + j + 360) % 360]; n++; }
    return sum / n;
  }));
  map.draw(); tellSpot();
});
const map = canvas(el("chart-map"), (ctx, w, h) => {
  // On a narrow screen the map keeps its shape and is centred on the chosen place.
  const pad = [2, 2, 28, 46], W = w - 48, H = h - 30, wide = Math.min(360, (W / H) * (NORTH - SOUTH));
  const west = Math.max(-180, Math.min(180 - wide, spot.lon - wide / 2)), side = (v, p, n) => `${Math.abs(v)}°${v ? (v > 0 ? ` ${p}` : ` ${n}`) : ""}`;
  const f = (mapFrame = frame(ctx, w, h, { pad, x: { min: west, max: west + wide, major: 30, minor: 10, label: (v) => side(v, "E", "W") }, y: { min: SOUTH, max: NORTH, major: 20, minor: 5, label: (v) => side(v, "N", "S") }, colours: { ...DARK, ink: "#ffffffd9", soft: "#dfeaf6" }, grid: false }));
  f.clip(() => {
    if (relief.naturalWidth) {
      const k = relief.naturalWidth / 360;
      ctx.drawImage(relief, (west + 180) * k, (90 - NORTH) * k, wide * k, (NORTH - SOUTH) * k, f.l, f.t, f.W, f.H);
      ctx.fillStyle = "#0b2a5524"; ctx.fillRect(f.l, f.t, f.W, f.H);
    }
    const labels = [];
    if (field) {
      for (let level = 2; level <= 16; level += 2) {
        ctx.beginPath();
        for (let a = 0; a < NORTH - SOUTH; a++) for (let o = 0; o < 360; o++) {
          const p = [field[a][o], field[a][o + 1], field[a + 1][o + 1], field[a + 1][o]], cut = [];
          for (let s = 0; s < 4; s++) {
            const u = p[s], v = p[(s + 1) % 4];
            if (u < level === v < level) continue;
            const t = (level - u) / (v - u), [dx, dy] = [[t, 0], [1, t], [1 - t, 1], [0, 1 - t]][s];
            cut.push([f.sx(o - 180 + dx), f.sy(SOUTH + a + dy)]);
          }
          for (let c = 0; c + 1 < cut.length; c += 2) { ctx.moveTo(...cut[c]); ctx.lineTo(...cut[c + 1]); if ((o - 180) % 90 === (level % 4 ? -25 : 20)) labels.push([...cut[c], level]); }
        }
        ctx.strokeStyle = "#0b2a5580"; ctx.lineWidth = 3.2; ctx.stroke();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = level % 4 ? 0.9 : 1.6; ctx.stroke();
      }
    }
    const qx = f.sx(QUITO.lon), qy = f.sy(QUITO.lat), x = f.sx(spot.lon), y = f.sy(spot.lat);
    ctx.strokeStyle = C.copper; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + f.H); ctx.moveTo(f.l, y); ctx.lineTo(f.l + f.W, y); ctx.stroke();
    const put = [];
    for (const [lx, ly, level] of labels) if (put.every(([a, b]) => Math.hypot(a - lx, b - ly) > 20) && lx > f.l + 20 && lx < f.l + f.W - 20 && ly > f.t + 14 && ly < f.t + f.H - 14 && Math.hypot(lx - x, ly - y) > 24) {
      put.push([lx, ly]);
      note(ctx, String(level), lx, ly, { colour: "#fff", ground: "#123f7c", align: "center", weight: 640 });
    }
    ctx.fillStyle = C.copper; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(qx, qy, 6, 0, 7); ctx.fill(); ctx.stroke();
    if (spot.name !== "Quito") note(ctx, "USFQ", qx - 14, qy, { align: "right", colour: "#fff", ground: "#b05a26", weight: 640 });
    ctx.lineWidth = 2.5; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke();
  });
  f.edge();
});
function tellSpot() {
  if (!grid) return;
  const v = rigidity(spot.lat, spot.lon), R = Math.PI / 180, here = spot.name === "Quito";
  const far = 6371 * Math.acos(Math.min(1, Math.sin(spot.lat * R) * Math.sin(QUITO.lat * R) + Math.cos(spot.lat * R) * Math.cos(QUITO.lat * R) * Math.cos((spot.lon - QUITO.lon) * R)));
  const where = `${Math.abs(spot.lat).toFixed(1)}° ${spot.lat < 0 ? "S" : "N"}, ${Math.abs(spot.lon).toFixed(1)}° ${spot.lon < 0 ? "W" : "E"}`;
  const box = el("spot");
  box.classList.toggle("right", spot.lon < -80); // never over the chosen place
  box.innerHTML = `<h3></h3><p class="means"></p><p class="value"><b></b><span>GV</span></p><p class="unit">gigavolts a cosmic ray needs to reach the air from straight above</p><dl><div><dt>At USFQ, Quito</dt><dd>${grid.quito.toFixed(1)} GV</dd></div><div><dt>${here ? "Stations here" : "Nearest station"}</dt><dd>${here ? "USFQ, recording" : `${fmt(Math.round(far / 10) * 10)} km away`}</dd></div></dl>`;
  const gap = v - grid.quito;
  box.querySelector(".means").textContent = here ? "The first station is here. A second one nearby would let each check the other."
    : Math.abs(gap) < 1 ? "Almost the same cosmic rays arrive as in Quito, so two stations could check each other."
    : gap < 0 ? "Weaker cosmic rays arrive here that the Earth's field keeps away from Quito." : "The Earth's field lets even fewer cosmic rays through than in Quito. Only the stronger ones arrive.";
  box.querySelector("h3").textContent = spot.name ?? where;
  box.querySelector("b").textContent = v < 0.5 ? "under 0.5" : v.toFixed(1);
  document.querySelectorAll("#join .places button").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === spot.name)));
  map.draw();
}
let picked = false;
/** The place the visitor chose, once they have. */
export const chosen = () => (picked ? (spot.name ?? `${Math.abs(spot.lat).toFixed(0)}° ${spot.lat < 0 ? "S" : "N"}, ${Math.abs(spot.lon).toFixed(0)}° ${spot.lon < 0 ? "W" : "E"}`) : null);
const go = (lat, lon, name) => { picked = true; spot = { name, lat: Math.max(SOUTH, Math.min(NORTH, lat)), lon: ((lon + 540) % 360) - 180 }; tellSpot(); };
$("#join .places").append(...PLACES.map(([name, lat, lon]) => { const b = document.createElement("button"); b.textContent = name; b.onclick = () => go(lat, lon, name); return b; }));
el("chart-map").addEventListener("click", (e) => {
  const b = el("chart-map").getBoundingClientRect(), f = mapFrame, lon = f.value(e.clientX - b.left), lat = SOUTH + ((f.t + f.H - (e.clientY - b.top)) / f.H) * (NORTH - SOUTH);
  if (lat >= SOUTH && lat <= NORTH && e.clientX - b.left > f.l) go(lat, lon);
});
el("chart-map").addEventListener("keydown", (e) => {
  const d = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
  if (d) { e.preventDefault(); go(spot.lat + d[0] * 2, spot.lon + d[1] * 2); }
});
tellSpot();
