// Three published results. The pyramid and the volcano are drawn from their published measures and the storm from open data.
import { dates } from "./detector/dates.js";
import { C, canvas, frame, mark, note, still, whileSeen } from "./figure.js";
import { flux } from "./physics.js";
import { once, run } from "./motion.js";

const MINUS = "−", el = (id) => document.getElementById(id);
const link = (doi, text) => `<a href="https://doi.org/${doi}">${text}</a>`;
const TEXT = {
  pyramid: {
    big: "At least 30 m long", unit: "a space no one had seen, found without moving a stone",
    say: "Stone stops most muons. Where a hollow lies in their way, more get through. Detectors in the Queen’s Chamber counted more muons than expected from one direction, and two other kinds of detector confirmed it.",
    aria: "Section of Khufu's pyramid with the published space, and the muons that reach the detector from each direction.",
    note: `Drawn from the measures in ${link("10.1038/nature24647", "Morishima et al., Nature, 2017")}. The place of the space is approximate. The counts are calculated here, not the original data: the excess is set to the size published, with simulated chance. The Grand Gallery lies to one side.`,
  },
  volcano: {
    big: "30–40 % less dense", unit: "than the solid rock around it",
    say: "A detector of about one square metre faced the crater for five months. More muons crossed the crater area than solid rock would let through, so that part holds looser material, left by the collapses of past eruptions.",
    aria: "Stromboli seen from the north-west, with the metres of rock along each level line.",
    note: `Zone placed approximately, from ${link("10.1038/s41598-019-43131-8", "Tioukov et al., Scientific Reports, 2019")} (CC BY 4.0). Relief: Terrain Tiles. Rock measured here along level lines from the north-west; the detector stood north of the craters, at 640 m, and looked up.`,
  },
  storm: {
    big: `3.6 % fewer`, unit: "particles in the lowest hour",
    say: "From 22 June 2015, clouds of gas and magnetic field thrown out by the Sun reached the Earth and turned some cosmic rays away. The Pierre Auger Observatory, in Argentina, counted fewer particles for about a week.",
    aria: "Particles counted at the Pierre Auger Observatory in June 2015, hour by hour, as a difference from the days before.",
    note: `Counts corrected for air pressure: ${link("10.5281/zenodo.10488964", "Pierre Auger Collaboration, Open Data")}, joined by the hour, CC BY-SA 4.0. The storm: ${link("10.1007/s11207-018-1290-9", "Samara et al., Solar Physics, 2018")}.`,
  },
};

/* The pyramid, in metres: x from north to south through the middle, h above the ground. */
const HALF = 115, HIGH = 139, EYE = 21, SPACE = { x: -20, h: 62, long: 30, high: 8.6 }, ASIDE = 0.17;
const inside = (tx, ty) => (HALF * (1 - EYE / HIGH)) / (Math.max(Math.abs(tx), Math.abs(ty)) + HALF / HIGH); // height climbed before leaving the stone
/** How much of the climb along `tx` runs inside the space. */
function hollow(tx) {
  let a = SPACE.h - SPACE.high / 2 - EYE, b = a + SPACE.high;
  const w = SPACE.x - SPACE.long / 2, e = SPACE.x + SPACE.long / 2;
  if (Math.abs(tx) < 1e-6) return 0;
  const p = [w / tx, e / tx].sort((u, v) => u - v);
  return Math.max(0, Math.min(b, p[1]) - Math.max(a, p[0]));
}
const DENSITY = 2.2, TRACKS = 4.4e6, DAYS = 98, BIN = 0.05;
const bins = Array.from({ length: 40 }, (_, i) => {
  const t = -1 + (i + 0.5) * BIN, slant = Math.sqrt(1 + t * t + ASIDE * ASIDE), rock = inside(t, ASIDE) * slant;
  let gap = 0; for (let k = 0; k < 9; k++) gap += (0.4 * hollow(t + (k / 8 - 0.5) * BIN) * slant) / 9; // set so that the excess matches the published 5 to 13 %
  return { t, rock, gap, solid: flux(rock * DENSITY, 1 / slant), real: flux((rock - gap) * DENSITY, 1 / slant), weight: slant ** -3 };
});
// All the tracks of the published run, shared among the directions of the view.
let whole = 0;
for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) { const x = -0.975 + i * 0.05, y = -0.975 + j * 0.05, s = Math.sqrt(1 + x * x + y * y); whole += flux(inside(x, y) * s * DENSITY, 1 / s) * s ** -3; }
let seed = 5; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.2832 * rnd());
for (const b of bins) { b.n = (TRACKS * b.solid * b.weight) / whole; b.z = gauss(); }

export function cases(set) {
  let fresh = null, halt = () => {}, now = "storm", aim = -0.45, days = DAYS, spot = { x: -130, h: 725 }, hourAt = null, old = null, turned = -1e9, over = false;
  const storm = { data: null }, rockPic = { data: null };
  fetch("data/storm.json").then((r) => r.json()).then((d) => { storm.data = d; view.draw(); });
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    rockPic.w = c.width; rockPic.h = c.height; rockPic.data = Float32Array.from({ length: c.width * c.height }, (_, i) => px[i * 4] * 256 + px[i * 4 + 1] - 1000);
    paintRock(); view.draw();
  };
  img.src = "img/stromboli.png";
  /** Metres of rock at `x` metres across and `h` metres up. */
  const rockAt = (x, h) => Math.max(0, raw(x, h));
  const raw = (x, h) => {
    if (!rockPic.data) return 0;
    const u = Math.max(0, Math.min(rockPic.w - 1.001, (x + 1900) / 5 - 0.5)), v = Math.max(0, Math.min(rockPic.h - 1.001, (1000 - h) / 2.5 - 0.5)), i = u | 0, j = v | 0, a = u - i, b = v - j, W = rockPic.w, d = rockPic.data;
    return (d[j * W + i] * (1 - a) + d[j * W + i + 1] * a) * (1 - b) + (d[(j + 1) * W + i] * (1 - a) + d[(j + 1) * W + i + 1] * a) * b;
  };
  const RAMP = [[0, [238, 245, 251]], [150, [214, 228, 242]], [400, [182, 207, 232]], [750, [142, 179, 215]], [1300, [94, 141, 189]], [2100, [50, 100, 156]], [3500, [18, 58, 110]]];
  const tint = (m) => { let i = 0; while (i < RAMP.length - 2 && m > RAMP[i + 1][0]) i++; const [a, p] = RAMP[i], [b, q] = RAMP[i + 1], k = Math.min(1, (m - a) / (b - a)); return p.map((v, c) => v + (q[c] - v) * k); };
  let face = null;
  function paintRock() {
    // Painted once, at twice the size it was measured, with a line every 200 m of rock and the light of the page on its slopes.
    const K = 2, W = 840 * K, H = 400 * K, c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"), out = g.createImageData(W, H), d = out.data, at = (i, j) => raw(-1900 + ((i + 0.5) / K) * 5, 1000 - ((j + 0.5) / K) * 2.5);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const m = at(i, j); if (m < -20) continue;
      const dx = at(i + 1, j) - m, dy = at(i, j + 1) - m, slope = Math.hypot(dx, dy) + 1e-3, near = Math.abs(((m / 200 + 0.5) % 1) - 0.5) * 200, line = m > 100 ? Math.max(0, 1 - near / slope / 1.1) * 0.5 : 0;
      const lit = 1 + Math.max(-0.16, Math.min(0.16, -dx * 0.02 + dy * 0.004)) * Math.max(0, Math.min(1, (m - 15) / 90)), // no shade on the very edge, where the ground is one pixel deep
        t = tint(Math.max(0, m)), o = (j * W + i) * 4;
      for (let k = 0; k < 3; k++) d[o + k] = Math.min(255, t[k] * lit * (1 - line) + 255 * line);
      d[o + 3] = Math.max(0, Math.min(255, 128 + m * 12));
    }
    g.putImageData(out, 0, 0); face = c;
  }

  const tracks = [];
  let shape = {};
  const draw = {
    pyramid(ctx, w, h) {
      const L = w * 0.6, k = Math.min((L - 30) / (HALF * 2), (h - 70) / HIGH), cx = 14 + HALF * k, gy = h - 34, X = (x) => cx + x * k, Y = (v) => gy - v * k;
      shape = { cx, k, gy, L };
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, L + 6, h); ctx.clip();
      const sky = ctx.createLinearGradient(0, 0, 0, gy); sky.addColorStop(0, "#d6e5f4"); sky.addColorStop(1, "#fbf3ea"); ctx.fillStyle = sky; ctx.fillRect(0, 0, L, gy);
      const stone = ctx.createLinearGradient(X(-HALF), 0, X(HALF), Y(HIGH) * 0.4);
      stone.addColorStop(0, "#c79a74"); stone.addColorStop(0.5, "#dcb694"); stone.addColorStop(1, "#efd6bd");
      ctx.fillStyle = stone; ctx.beginPath(); ctx.moveTo(X(-HALF), gy); ctx.lineTo(X(0), Y(HIGH)); ctx.lineTo(X(HALF), gy); ctx.fill();
      // Courses of stone, only as a texture.
      ctx.strokeStyle = "#9b6b4629"; ctx.lineWidth = 1; ctx.beginPath();
      for (let v = 6; v < HIGH - 2; v += 6) { const half = HALF * (1 - v / HIGH); ctx.moveTo(X(-half), Y(v)); ctx.lineTo(X(half), Y(v)); } ctx.stroke();
      const poly = (pts, fill) => { ctx.fillStyle = fill; ctx.beginPath(); pts.forEach((p) => ctx.lineTo(X(p[0]), Y(p[1]))); ctx.closePath(); ctx.fill(); };
      const box = (x, v, a, b, fill) => poly([[x, v], [x + a, v], [x + a, v + b], [x, v + b]], fill);
      const dark = "#a87c5b"; // the rooms already known, quieter than the new one
      poly([[-38, 21.7], [3.8, 42.5], [3.8, 51.1], [-38, 30.3]], dark); // Grand Gallery
      box(-2.6, 21, 5.2, 5.5, dark); box(8.5, 43, 5.2, 19, dark); // the Queen's Chamber; the King's, with the spaces above it
      ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1.2, k * 1.1); ctx.beginPath(); ctx.moveTo(X(-38), Y(21.8)); ctx.lineTo(X(-2), Y(21.8)); ctx.moveTo(X(-38), Y(22)); ctx.lineTo(X(-86), Y(-1)); ctx.moveTo(X(3), Y(43)); ctx.lineTo(X(9), Y(43)); ctx.stroke();
      ctx.save(); ctx.fillStyle = "#b9571d"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.75; ctx.setLineDash([5, 3]); ctx.beginPath(); ctx.roundRect(X(SPACE.x - SPACE.long / 2), Y(SPACE.h + SPACE.high / 2), SPACE.long * k, SPACE.high * k, 5); ctx.fill(); ctx.stroke(); ctx.restore();
      // Muons on their way to the detector; those that cross the space are copper.
      for (const t of tracks) {
        const far = 175, p = (s) => [X(t.tx * s), Y(EYE + s)], a = Math.max(0, far * (1 - t.k)), b = Math.min(far, a + 46), g = ctx.createLinearGradient(...p(a), ...p(b));
        const c = t.gap ? "176,90,38" : "21,74,140", fade = t.k > 1 ? Math.max(0, 1 - (t.k - 1) * 3) : 1;
        g.addColorStop(0, `rgba(${c},${0.9 * fade})`); g.addColorStop(1, `rgba(${c},0)`);
        ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(...p(a)); ctx.lineTo(...p(b)); ctx.stroke();
      }
      // The direction being read.
      const out = inside(aim, 0), gap = hollow(aim);
      ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(0), Y(EYE)); ctx.lineTo(X(aim * 170), Y(EYE + 170)); ctx.stroke();
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(X(aim * out), Y(EYE + out), 3.5, 0, 7); ctx.fill();
      if (gap) { const w0 = SPACE.h - SPACE.high / 2 - EYE; ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; ctx.beginPath(); let s0 = null, s1 = 0; for (let s = w0; s <= w0 + SPACE.high; s += 0.2) if (Math.abs(aim * s - SPACE.x) <= SPACE.long / 2) { s0 ??= s; s1 = s; } if (s0 !== null) { ctx.moveTo(X(aim * s0), Y(EYE + s0)); ctx.lineTo(X(aim * s1), Y(EYE + s1)); ctx.stroke(); } }
      ctx.fillStyle = C.blue; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(0), Y(EYE), 6, 0, 7); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, gy + 0.5); ctx.lineTo(L, gy + 0.5); ctx.stroke();
      // Labels stand outside the stone, joined to what they name.
      const name = (s, tx, ty, x, y, colour = C.ink, align = "left") => { ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(tx + (align === "left" ? -4 : 4), ty); ctx.lineTo(x, y); ctx.stroke(); note(ctx, s, tx, ty, { colour, weight: 640, align }); };
      name("The space", X(-62), Y(112), X(SPACE.x - 6), Y(SPACE.h + 4), C.copper, "right");
      name("Detector", X(62), Y(103), X(1.5), Y(EYE + 1.5), C.blue);
      name("Grand Gallery,", X(-66), Y(88), X(-30), Y(31), C.ink, "right"); note(ctx, "to one side", X(-66) - 7, Y(88) + 16, { align: "right" });
      note(ctx, "North", X(-HALF) + 2, gy + 17); note(ctx, "South", X(HALF) - 2, gy + 17, { align: "right" }); note(ctx, "230 m", X(0), gy + 17, { align: "center" });
      ctx.restore();
      // What the detector counts, against solid stone.
      const l = L + 62, live = days / DAYS, reach = Math.min(60, Math.max(20, 6 / Math.sqrt(live))); // fewer days, more scatter, a wider scale
      const f = (shape.f = frame(ctx, w, h, { pad: [46, 2, 34, l], x: { min: -45, max: 45, major: 15, minor: 5, label: (v) => (v ? `${Math.abs(v)}°` : "up") }, y: { min: 100 - reach * 0.75, max: 100 + reach, major: reach > 40 ? 20 : 10, minor: 5, label: (v) => `${v} %` } }));
      note(ctx, "Muons counted, against solid stone", l, 14, { colour: C.ink, weight: 640 }); note(ctx, "By direction, from north to south", l, 32);
      const deg = (t) => (Math.atan(t) * 180) / Math.PI;
      f.clip(() => {
        ctx.fillStyle = "#d9e6f3a6"; ctx.beginPath();
        bins.forEach((b) => ctx.lineTo(f.sx(deg(b.t)), f.sy(100 * (1 + 1 / Math.sqrt(b.n * live))))); bins.slice().reverse().forEach((b) => ctx.lineTo(f.sx(deg(b.t)), f.sy(100 * (1 - 1 / Math.sqrt(b.n * live))))); ctx.fill();
        ctx.strokeStyle = C.blue; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.25; ctx.beginPath(); ctx.moveTo(f.l, f.sy(100)); ctx.lineTo(f.l + f.W, f.sy(100)); ctx.stroke(); ctx.setLineDash([]);
        const ax = f.sx(deg(aim)); ctx.strokeStyle = C.ink; ctx.beginPath(); ctx.moveTo(ax, f.t); ctx.lineTo(ax, f.t + f.H); ctx.stroke();
        for (const b of bins) { const e = 100 / Math.sqrt(b.n * live), v = (100 * b.real) / b.solid + b.z * e; mark(ctx, f.sx(deg(b.t)), f.sy(v), e * (f.sy(0) - f.sy(1)), { colour: b.gap > 1 ? C.copper : C.blue, size: 3 }); }
      });
      f.edge();
      const b = bins[Math.max(0, Math.min(39, Math.floor((aim + 1) / BIN)))], more = (b.real / b.solid - 1) * 100;
      say(more > 0.5 ? `Through the space: about ${more.toFixed(0)} % more muons than solid stone would let in.` : `Solid stone, ${b.rock.toFixed(0)} m of it: the count expected.`);
    },
    volcano(ctx, w, h) {
      const split = Math.round(h * 0.58), pad = [30, 2, h - split, 58], x = { min: -1000, max: 1200 };
      const f = (shape.f = frame(ctx, w, h, { pad, x: { ...x, major: 200, minor: 50 }, y: { min: 400, max: 1000, major: 100, minor: 50, label: (v) => `${v} m` }, grid: false }));
      note(ctx, "Rock along each level line, from the north-west", f.l, 12, { colour: C.ink, weight: 640 });
      f.clip(() => {
        const sky = ctx.createLinearGradient(0, f.t, 0, f.t + f.H); sky.addColorStop(0, "#eef4fa"); sky.addColorStop(1, "#fbf1e7"); ctx.fillStyle = sky; ctx.fillRect(f.l, f.t, f.W, f.H);
        if (face) { ctx.imageSmoothingQuality = "high"; ctx.drawImage(face, f.sx(-1900), f.sy(1000), f.sx(2300) - f.sx(-1900), f.sy(0) - f.sy(1000)); }
        ctx.lineWidth = 2; ctx.fillStyle = "#c2632acc"; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.ellipse(f.sx(-130), f.sy(725), f.sx(100) - f.sx(0), f.sy(0) - f.sy(25), 0, 0, 7); ctx.fill(); ctx.stroke();
        const y = f.sy(spot.h), sx = f.sx(spot.x);
        ctx.strokeStyle = C.ink; ctx.lineWidth = 1.25; ctx.beginPath(); ctx.moveTo(f.l, y); ctx.lineTo(f.l + f.W, y); ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, y, 5, 0, 7); ctx.fill(); ctx.stroke();
      });
      ctx.strokeStyle = C.copper; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.sx(-215), f.sy(738)); ctx.lineTo(f.sx(-480), f.sy(920)); ctx.stroke();
      note(ctx, "30–40 % less dense", f.sx(-480) - 6, f.sy(920), { colour: C.copper, weight: 640, align: "right" });
      f.edge();
      const key = f.l + f.W - 250; for (let i = 0; i < 160; i++) { const [r, g, b] = tint((i / 160) * 3000); ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(key + 45 + i, 6, 1.5, 11); } note(ctx, "0", key + 38, 12, { align: "right" }); note(ctx, "3 km", key + 211, 12);
      const g = frame(ctx, w, h, { pad: [split + 42, 2, 26, 58], x: { ...x, major: 200, minor: 50, label: (v) => (v ? `${Math.abs(v)} m${Math.abs(v) === 800 ? (v < 0 ? " NE" : " SW") : ""}` : "0") }, y: { min: 0, max: 2400, major: 600, minor: 200, label: (v) => `${v} m` } });
      note(ctx, `Rock at ${Math.round(spot.h / 5) * 5} m above the sea`, g.l, split + 27, { colour: C.ink, weight: 640 });
      g.clip(() => {
        const at = (v) => rockAt(v, spot.h), line = () => { ctx.beginPath(); for (let v = x.min; v <= x.max; v += 8) ctx.lineTo(g.sx(v), g.sy(at(v))); };
        line(); ctx.lineTo(g.l + g.W, g.t + g.H); ctx.lineTo(g.l, g.t + g.H); ctx.fillStyle = "#154a8c26"; ctx.fill(); line(); ctx.strokeStyle = C.blue; ctx.lineWidth = 2; ctx.stroke();
        const half = 100 * Math.sqrt(Math.max(0, 1 - ((spot.h - 725) / 25) ** 2)); // the part of this level that lies in the zone
        if (half > 5) { ctx.beginPath(); ctx.moveTo(g.sx(-130 - half), g.sy(0)); for (let v = -130 - half; v <= -130 + half; v += 4) ctx.lineTo(g.sx(v), g.sy(at(v))); ctx.lineTo(g.sx(-130 + half), g.sy(0)); ctx.fillStyle = "#c2632a99"; ctx.fill(); }
        const sx = g.sx(spot.x); ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(sx, g.t); ctx.lineTo(sx, g.t + g.H); ctx.stroke(); mark(ctx, sx, g.sy(at(spot.x)), 0, { colour: C.copper, size: 5 });
      });
      g.edge();
      const m = rockAt(spot.x, spot.h), light = Math.hypot((spot.x + 130) / 100, (spot.h - 725) / 25) < 1;
      say(m < 10 ? "Open sky: no rock on the way." : light ? `${Math.round(m / 10) * 10} m of rock on this level line. The detector looked up through much less.` : m > 600 ? `${Math.round(m / 10) * 10} m of rock: too much for that detector to see through.` : `${Math.round(m / 10) * 10} m of rock on the way.`);
    },
    storm(ctx, w, h) {
      const d = storm.data, hours = d?.percent.length ?? 336;
      const f = (shape.f = frame(ctx, w, h, { pad: [30, 2, 28, 58], x: { min: 0, max: hours, major: 48, minor: 24, label: (v) => `${18 + v / 24 > 30 ? 18 + v / 24 - 30 : 18 + v / 24} ${18 + v / 24 > 30 ? "July" : "June"}` }, y: { min: -5, max: 2, major: 1, minor: 0.5, label: (v) => (v ? `${v > 0 ? "+" : MINUS}${Math.abs(v)} %` : "0") } }));
      note(ctx, "Particles counted each hour, against the four days before", f.l, 12, { colour: C.ink, weight: 640 });
      if (!d) return f.edge();
      const at = Math.max(0, Math.min(hours - 1, hourAt ?? d.percent.indexOf(Math.min(...d.percent)))), v = d.percent[at];
      f.clip(() => {
        ctx.fillStyle = "#d9e6f3a6"; ctx.fillRect(f.l, f.sy(d.scatter), f.W, f.sy(-d.scatter) - f.sy(d.scatter));
        const line = () => { ctx.beginPath(); d.percent.forEach((p, i) => ctx.lineTo(f.sx(i + 0.5), f.sy(p))); };
        line(); ctx.lineTo(f.sx(hours), f.sy(0)); ctx.lineTo(f.sx(0), f.sy(0)); ctx.fillStyle = "#b05a2633"; ctx.fill();
        ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.l, f.sy(0)); ctx.lineTo(f.l + f.W, f.sy(0)); ctx.stroke();
        line(); ctx.strokeStyle = C.blue; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
        const x = f.sx(at + 0.5); ctx.strokeStyle = C.copper; ctx.lineWidth = 1.25; ctx.beginPath(); ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + f.H); ctx.stroke(); mark(ctx, x, f.sy(v), 0, { colour: C.copper, size: 5.5 });
        ctx.strokeStyle = C.blue; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.sx(30), f.sy(1.12)); ctx.lineTo(f.sx(30), f.sy(d.scatter)); ctx.stroke(); note(ctx, `Band: ±${d.scatter.toFixed(1)} %, where two of three quiet hours fall`, f.l + 14, f.sy(1.32), { colour: C.blue });
      });
      f.edge();
      const when = dates("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format((d.start + at * 3600) * 1000);
      say(`${when} UTC: ${v < 0 ? MINUS : "+"}${Math.abs(v).toFixed(1)} %, where one hour usually varies by ±${d.scatter.toFixed(1)} %.`);
    },
  };
  const say = (t) => set("case-read", t);
  const view = canvas(el("case"), (ctx, w, h) => {
    const k = (performance.now() - turned) / 380;
    ctx.save(); if (old && k < 1) ctx.globalAlpha = k; if (!old) draw[now](ctx, w, h); else { fresh ??= document.createElement("canvas"); const c = el("case"), g = fresh.getContext("2d"); fresh.width = c.width; fresh.height = c.height; g.setTransform(ctx.getTransform()); g.font = ctx.font; draw[now](g, w, h); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(fresh, 0, 0); } ctx.restore();
    if (old && k < 1) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1 - k; ctx.drawImage(old, 0, 0); ctx.restore(); } else old = null;
  });
  function show(name) {
    if (name !== now && !still.matches) { old = document.createElement("canvas"); old.width = el("case").width; old.height = el("case").height; old.getContext("2d").drawImage(el("case"), 0, 0); turned = performance.now(); }
    now = name;
    const t = TEXT[name];
    el("case-text").innerHTML = `<p class="answer"><b>${t.big}</b><span>${t.unit}</span></p><p>${t.say}</p>`;
    el("case-note").innerHTML = t.note; el("case").setAttribute("aria-label", t.aria);
    el("case-slide").hidden = name !== "pyramid"; el("case-slide").style.display = name === "pyramid" ? "" : "none";
    document.querySelectorAll("[data-case]").forEach((b) => { b.setAttribute("aria-selected", String(b.dataset.case === name)); b.tabIndex = b.dataset.case === name ? 0 : -1; });
    view.draw(); if (reached) scan();
  }
  /* The reading goes once through the case and stops where the result is; the pointer takes it at any moment. */
  let reached = false;
  function scan() {
    halt(); if (still.matches) return;
    if (now === "storm" && storm.data) { const low = storm.data.percent.indexOf(Math.min(...storm.data.percent)); halt = run(3200, (k) => { hourAt = Math.round(low * k); view.draw(); }); }
    if (now === "volcano") halt = run(2200, (k) => { spot = { x: -620 + 490 * k, h: 560 + 165 * k }; view.draw(); });
    if (now === "pyramid") halt = run(2600, (k) => { aim = 0.75 - 1.2 * k; view.draw(); });
  }
  once(el("case"), () => { reached = true; scan(); });
  document.querySelectorAll("[data-case]").forEach((b, i, all) => {
    b.addEventListener("click", () => show(b.dataset.case));
    b.addEventListener("keydown", (e) => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); const n = all[(i + d + all.length) % all.length]; n.focus(); show(n.dataset.case); } });
  });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const point = (e) => {
    const b = el("case").getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, f = shape.f;
    over = true; halt();
    if (now === "pyramid") { if (x > shape.L + 30) aim = clamp(Math.tan((clamp(f.value(x), -44.9, 44.9) * Math.PI) / 180), -0.99, 0.99); else { const up = (shape.gy - y) / shape.k - EYE; if (up > 6) aim = clamp((x - shape.cx) / shape.k / up, -0.99, 0.99); } }
    if (now === "volcano") { spot.x = clamp(f.value(x), -995, 1195); if (y < f.t + f.H + 10) spot.h = clamp(400 + ((f.t + f.H - y) / f.H) * 600, 405, 940); }
    if (now === "storm") hourAt = Math.floor(f.value(x));
    view.draw();
  };
  el("case").addEventListener("pointermove", point); el("case").addEventListener("pointerdown", point);
  el("case").addEventListener("pointerleave", () => { over = false; });
  el("case").addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return; e.preventDefault(); halt();
    if (now === "pyramid") aim = clamp(aim + d[0] * BIN, -0.99, 0.99); if (now === "volcano") { spot.x = clamp(spot.x + d[0] * 50, -995, 1195); spot.h = clamp(spot.h + d[1] * 10, 405, 940); } if (now === "storm") hourAt = (hourAt ?? 112) + d[0];
    view.draw();
  });
  el("case-days").addEventListener("input", (e) => {
    days = Math.exp(Math.log(1) + (Math.log(DAYS) * e.target.value) / 100);
    set("case-days-say", days < 1.5 ? "1 day" : `${Math.round(days)} days`); view.draw();
  });
  let last = 0, due = 0;
  whileSeen(el("case"), (t) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (old) return view.draw();
    if (now !== "pyramid" || still.matches) return;
    due -= dt;
    if (due < 0) { due = 0.28; let r = Math.random() * bins.reduce((s, b) => s + b.real * b.weight, 0); const b = bins.find((v) => (r -= v.real * v.weight) < 0) ?? bins[20], tx = b.t + (Math.random() - 0.5) * BIN; tracks.push({ tx, k: 0, gap: hollow(tx) > 1 }); }
    for (const p of tracks) p.k += dt * 0.95;
    while (tracks.length && tracks[0].k > 1.4) tracks.shift();
    view.draw();
  });
  show("storm");
}
