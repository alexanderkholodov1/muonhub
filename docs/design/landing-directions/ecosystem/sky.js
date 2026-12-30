// From the sky to a number: one shower against its real altitude, over a real section of the Andes.
import { DARK, canvas, clock, frame, note, still, whileSeen } from "./figure.js";
import { feed, shownNow } from "./feed.js";

const TOP = 25, HIT = 17.5, FLOOR = 2.4;
const shower = (() => {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const out = []; // { kind, a: [across, km], b: [across, km] }, across 0 is above the detector
  const lean = (km) => (km - FLOOR) * 0.011;
  const cascade = (x, y, spread, left) => {
    if (left < 0 || y < 1) return;
    for (let i = 0; i < 2; i++) {
      const ny = y - 0.6 - rnd() * 1.3, nx = x - 0.010 + g() * spread;
      out.push({ kind: "light", a: [x, y], b: [nx, ny] });
      if (rnd() < 0.86) cascade(nx, ny, spread * 0.94, left - 1);
    }
  };
  let x = lean(HIT), y = HIT;
  for (let i = 0; i < 8 && y > 1; i++) {
    const ny = y - 1.3 - rnd() * 1.4, nx = x - (y - ny) * 0.011 + g() * 0.012;
    out.push({ kind: "core", a: [x, y], b: [nx, ny] });
    for (let k = 0; k < (i < 4 ? 5 : 2); k++) {
      const angle = g() * 0.034 - 0.010, end = i === 1 && k === 0 ? FLOOR : rnd() < 0.8 ? 0 : 3 + rnd() * 5, turn = y - 0.5 - rnd();
      const at = (km) => (i === 1 && k === 0 ? x * ((km - FLOOR) / (y - FLOOR)) : x + (y - km) * angle);
      out.push({ kind: "core", a: [x, y], b: [at(turn), turn] }, { kind: "muon", a: [at(turn), turn], b: [at(end), end] });
    }
    if (i < 6) for (let c = 0; c < 2; c++) cascade(x + g() * 0.01, y - 0.2, 0.062, i < 4 ? 5 : 4);
    x = nx; y = ny;
  }
  for (let i = 0, p = [lean(9) + 0.05, 9]; i < 5; i++) {
    const km = 9 - ((i + 1) / 5) * (9 - FLOOR), q = [i === 4 ? 0.006 : lean(km) + 0.05 * (1 - (i + 1) / 5) + g() * 0.02, km];
    out.push({ kind: "light", a: p, b: q });
    p = q;
  }
  return { out, start: [lean(TOP) + 0.12, TOP], hit: [lean(HIT), HIT] };
})();
const KIND = { light: ["#d6ebff", 0.9, 0.5], core: ["#f0a878", 1.6, 0.9], muon: ["#ffffff", 1.6, 0.9] };
const PERIOD = 6;

export function sky(el, blockEl, row) {
  let ground = null, time = 1.8, last = 0, kept = null, keptKey = "";
  fetch("../figure/data/profile.json").then((r) => r.json()).then((p) => { ground = p; keptKey = ""; view.draw(); });

  const plan = (w, h) => {
    const m = parseFloat(getComputedStyle(el.parentElement).paddingLeft), narrow = w <= 900;
    const l = narrow ? 46 : Math.max(w * 0.42, m + 520), T = narrow ? 100 : 26, B = narrow ? h * 0.55 : h - 30, W = w - l - (narrow ? 12 : m), H = B - T;
    const y = (km) => B - (km / TOP) * H, X = ground ? l + ((-78.43 - ground.west) / (ground.east - ground.west)) * W : l + W * 0.3, unit = narrow ? W * 1.15 : Math.min(W * 0.95, H * 1.35);
    return { narrow, l, T, B, W, H, y, X, sx: (v) => X + v * unit };
  };
  const stroke = (ctx, g, a, b, colour, width, alpha) => { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.beginPath(); ctx.moveTo(g.sx(a[0]), g.y(a[1])); ctx.lineTo(g.sx(b[0]), g.y(b[1])); ctx.stroke(); };

  // What does not move is painted once; each frame adds only the front that comes down.
  function still_(w, h, d) {
    const c = (kept ??= document.createElement("canvas")), g = plan(w, h);
    c.width = Math.round(w * d); c.height = Math.round(h * d);
    const ctx = c.getContext("2d"); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.lineCap = "round";
    const f = frame(ctx, w, g.B + 2, { pad: [g.T, w - g.l - g.W, 2, g.l], x: { min: 0, max: 1 }, y: { min: 0, max: TOP, major: 5, minor: 1, label: (v) => `${v} km` }, colours: { ...DARK, ink: "#ffffffc4", soft: "#e3eefa" }, grid: false, ground: false });
    f.clip(() => {
      const start = [shower.start[0], TOP];
      stroke(ctx, g, start, shower.hit, "#f0a878", 2.6, 1);
      for (const s of shower.out) stroke(ctx, g, s.a, s.b, ...KIND[s.kind]);
      ctx.globalAlpha = 1;
      if (ground) {
        const shape = () => { ctx.beginPath(); ctx.moveTo(g.l, g.B); ground.metres.forEach((v, i) => ctx.lineTo(g.l + (i / (ground.metres.length - 1)) * g.W, g.y(v / 1000))); ctx.lineTo(g.l + g.W, g.B); };
        const e = ctx.createLinearGradient(0, g.y(5), 0, g.y(0));
        e.addColorStop(0, "#f3ede4"); e.addColorStop(0.22, "#c39a75"); e.addColorStop(0.6, "#7d5a45"); e.addColorStop(1, "#33303f");
        ctx.fillStyle = e; shape(); ctx.fill();
      }
      ctx.setLineDash([5, 4]); ctx.strokeStyle = "#ffffff9c"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(g.l + g.W - (g.narrow ? 60 : 150), g.y(11)); ctx.lineTo(g.l + g.W - 12, g.y(11)); ctx.stroke(); ctx.setLineDash([]);
      note(ctx, g.narrow ? "Airliners" : "Airliners fly at 11 km", g.l + g.W - 14, g.y(11) - 13, { colour: "#e3eefa", align: "right" });
      ctx.fillStyle = "#fff"; ctx.fillRect(g.X - 9, g.y(FLOOR) - 5, 18, 5);
      ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(g.X + 14, g.y(FLOOR) - 3); ctx.lineTo(g.X + (g.narrow ? 40 : 110), g.y(FLOOR) - 3); ctx.stroke();
      note(ctx, "USFQ, 2,400 m", g.X + (g.narrow ? 46 : 117), g.y(FLOOR) - 3, { colour: "#0a1b33", weight: 660, ground: "#fff" });
      const keys = [["core", "protons, neutrons, pions"], ["light", "electrons and gamma rays"], ["muon", "muons"]];
      if (g.narrow || innerHeight <= 700) note(ctx, "illustrative shower", g.l + 16, g.T + 83, { colour: "#e3eefa" }); // the note below is hidden there
      keys.forEach(([k, s], i) => {
        const kx = g.l + 16, ky = g.T + 20 + i * 21;
        ctx.strokeStyle = KIND[k][0]; ctx.lineWidth = k === "light" ? 1.3 : 2.6; ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(kx + 22, ky); ctx.stroke();
        note(ctx, s, kx + 30, ky, { colour: "#e3eefa" });
      });
    });
    f.edge();
  }
  const view = canvas(el, (ctx, w, h) => {
    const d = Math.min(devicePixelRatio || 1, 1.75), key = [w, h, d, !!ground, document.fonts?.status].join();
    if (key !== keptKey) { keptKey = key; still_(w, h, d); }
    ctx.drawImage(kept, 0, 0, w, h);
    if (still.matches) return;
    const g = plan(w, h), front = TOP + 2 - ((time % PERIOD) / 2.8) * (TOP + 2);
    ctx.save(); ctx.beginPath(); ctx.rect(g.l + 1, g.T, g.W - 2, g.H); ctx.clip(); ctx.lineCap = "round";
    for (const s of [{ kind: "core", a: shower.start, b: shower.hit }, ...shower.out]) {
      const hi = Math.min(s.a[1], front + 1.7), lo = Math.max(s.b[1], front, FLOOR * 0.4);
      if (hi <= lo) continue;
      const p = (km) => { const k = (s.a[1] - km) / (s.a[1] - s.b[1]); return [s.a[0] + (s.b[0] - s.a[0]) * k, km]; };
      stroke(ctx, g, p(hi), p(lo), KIND[s.kind][0], s.kind === "light" ? 1.8 : 3.4, 1);
    }
    ctx.restore();
  });

  const block = canvas(blockEl, (ctx, w, h) => {
    const k = still.matches ? 0.3 : (time % PERIOD) - 2.5, cm = Math.min(28, w * 0.072, h * 0.32), bw = cm * 5, bx = 2, by = h / 2 - cm / 2 - 4, glow = k > 0 ? Math.max(0, 1 - k / 1.8) : 0, hitX = bx + bw * 0.4;
    ctx.fillStyle = "#ffffff24"; ctx.fillRect(bx, by, bw, cm);
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0, `rgba(160,210,255,${0.3 * glow})`); g.addColorStop(0.4, `rgba(235,247,255,${0.98 * glow})`); g.addColorStop(1, `rgba(160,210,255,${0.35 * glow})`);
    ctx.fillStyle = g; ctx.fillRect(bx, by, bw, cm);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, bw, cm);
    ctx.fillStyle = "#f0a878"; ctx.fillRect(bx + bw + 1, by + cm * 0.2, 6, cm * 0.6);
    ctx.lineWidth = 2; ctx.strokeStyle = "#ffffffc4"; ctx.beginPath(); ctx.moveTo(hitX + 13, 2); ctx.lineTo(hitX - 11, h - 14); ctx.stroke();
    note(ctx, "5 cm", bx + bw, by + cm + 13, { colour: "#e3eefa", align: "right" });
    note(ctx, "sensor", bx + bw + 12, by + cm / 2, { colour: "#f0a878" });
    const f = frame(ctx, w, h, { pad: [4, 1, 23, bx + bw + 78], x: { min: 0, max: 300, major: 100, minor: 20, label: (v) => (v ? `${v} µs` : "0") }, y: { min: 0, max: 1.2, major: 2 }, colours: { ...DARK, ink: "#ffffffb8", soft: "#e3eefa" }, grid: false, ground: false });
    f.clip(() => {
      ctx.setLineDash([5, 3]); ctx.strokeStyle = "#f0a878"; ctx.lineWidth = 2; ctx.beginPath();
      for (let t = 0; t <= 300; t += 2) { const v = t < 30 ? 0 : (1 - Math.exp(-(t - 30) / 6)) * Math.exp(-(t - 30) / 100); ctx.lineTo(f.sx(t), f.sy(v)); }
      ctx.stroke(); ctx.setLineDash([]);
    });
    if (f.W > 120) note(ctx, "illustrative", f.l + f.W - 9, f.t + 13, { colour: "#e3eefa", align: "right" });
    f.edge();
  });

  whileSeen(el, (t) => { if (still.matches) return; const dt = (t - last) / 1000; if (dt < 0.03) return; time += Math.min(0.06, dt || 0); last = t; if (time % PERIOD < 5) { view.draw(); block.draw(); } });

  const cells = row.querySelector("tbody tr").children;
  const latest = () => {
    const now = shownNow() ?? Infinity, e = feed.events.findLast((v) => v.ts <= now) ?? feed.events.at(-1), m = feed.minutes.at(-1);
    if (!e) return;
    [`${clock(e.ts, true)}.${String(e.ts % 1000).padStart(3, "0")}`, e.mv === null ? "not sent" : `${e.mv} mV`, `${(e.hpa ?? m?.hpa)?.toFixed(1) ?? "not sent"} hPa`, `${(e.temp ?? m?.temp)?.toFixed(1) ?? "not sent"} °C`].forEach((s, i) => { if (cells[i].textContent !== s) cells[i].textContent = s; });
  };
  setInterval(() => { if (!document.hidden) latest(); }, 1000);
  return latest;
}
