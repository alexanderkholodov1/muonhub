// From the sky to a number: the whole path is always drawn; scrolling carries the front of the shower down it, and then the pulse to its row.
import { DARK, canvas, clock, day, frame, note, still, whileSeen } from "./figure.js";
import { feed, onFeed, shownNow } from "./feed.js";

const el = (id) => document.getElementById(id);
const TOP = 25, HIT = 17.5, FLOOR = 2.4;
const shower = (() => {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const out = [], lean = (km) => (km - FLOOR) * 0.011; // { kind, a: [across, km], b: [across, km] }, across 0 is above the detector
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
      const hit = i === 1 && k === 0, angle = g() * 0.034 - 0.010, end = hit ? FLOOR : rnd() < 0.8 ? 0 : 3 + rnd() * 5, turn = y - 0.5 - rnd();
      const at = (km) => (hit ? x * ((km - FLOOR) / (y - FLOOR)) : x + (y - km) * angle);
      out.push({ kind: "core", a: [x, y], b: [at(turn), turn] }, { kind: "muon", a: [at(turn), turn], b: [at(end), end] });
    }
    if (i < 6) for (let c = 0; c < 2; c++) cascade(x + g() * 0.01, y - 0.2, 0.062, i < 4 ? 5 : 4);
    x = nx; y = ny;
  }
  return { out, start: [lean(TOP) + 0.12, TOP], hit: [lean(HIT), HIT] };
})();
const KIND = { light: ["#cfe4fa", 0.9, 0.42], core: ["#eda070", 1.5, 0.75], muon: ["#ffffff", 1.4, 0.72] };

export function skyScreen(set) {
  const section = el("sky"), steps = [...section.querySelectorAll(".steps li")], photo = section.querySelector(".photo");
  let at = 0, to = 0; // how far down the path, 0 to 1
  const read = () => { const b = section.getBoundingClientRect(), room = b.height - section.firstElementChild.clientHeight; to = Math.max(0, Math.min(1, (64 - b.top) / room)); };
  addEventListener("scroll", read, { passive: true }); addEventListener("resize", read); read(); at = to;
  const part = (a, b) => Math.max(0, Math.min(1, (at - a) / (b - a)));

  const sky = canvas(el("chart-sky"), (ctx, w, h) => {
    const m = parseFloat(getComputedStyle(section.querySelector(".sky")).paddingLeft), l = Math.max(m, (w - 1536) / 2) + 46;
    const T = 24, B = h - 40, H = B - T, W = w * 0.42 - l, y = (km) => B - (km / TOP) * H;
    // The air: denser towards the ground, with the glow of the shower's side.
    const air = ctx.createLinearGradient(0, 0, 0, h);
    for (let i = 0; i <= 12; i++) { const p = i / 12, km = Math.max(0, TOP * (1 - (p * h - T) / H)), d = Math.exp(-km / 8); air.addColorStop(p, `rgb(${7 + 44 * d},${30 + 78 * d},${70 + 100 * d})`); }
    ctx.fillStyle = air; ctx.fillRect(0, 0, w, h);
    const f = frame(ctx, w, h, { pad: [T, w - l - W, 40, l], x: { min: 0, max: 1 }, y: { min: 0, max: TOP, major: 5, minor: 1, label: (v) => (v ? `${v} km` : "sea level") }, colours: { ...DARK, ink: "#ffffffb8", soft: "#dfeaf6" }, grid: false, ground: false });
    const X = l + W * 0.47, unit = Math.min(w * 0.5, 820), sx = (v) => X + v * unit;
    ctx.save(); ctx.beginPath(); ctx.rect(l + 1, T + 1, W - 2, H - 2); ctx.clip();
    ctx.fillStyle = "#ffffff12"; ctx.fillRect(l, y(20), W, y(15) - y(20));
    ctx.lineCap = "round";
    const line = (a, b, colour, width, alpha) => { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.beginPath(); ctx.moveTo(sx(a[0]), y(a[1])); ctx.lineTo(sx(b[0]), y(b[1])); ctx.stroke(); };
    line(shower.start, shower.hit, "#eda070", 2.4, 0.85);
    for (const s of shower.out) line(s.a, s.b, ...KIND[s.kind]);
    const front = TOP - 1.5 - part(0, 0.52) * (TOP - FLOOR), tail = 6;
    if (!still.matches && part(0.5, 0.6) < 1) for (const s of [{ kind: "core", a: shower.start, b: shower.hit }, ...shower.out]) {
      const hi = Math.min(s.a[1], front + tail), lo = Math.max(s.b[1], front);
      if (hi <= lo) continue;
      const p = (km) => { const k = (s.a[1] - km) / (s.a[1] - s.b[1]); return [s.a[0] + (s.b[0] - s.a[0]) * k, km]; };
      // Brightest in its middle and fading both ways, so that it has no edge.
      for (let q = lo; q < hi - 1e-6; q += 0.35) { const e = Math.min(hi, q + 0.35), left = Math.sin((Math.PI * ((q + e) / 2 - front)) / tail) ** 2 * (1 - part(0.5, 0.6)); line(p(e), p(q), KIND[s.kind][0], KIND[s.kind][1] + (s.kind === "light" ? 0.7 : 1.7) * left, KIND[s.kind][2] + (1 - KIND[s.kind][2]) * left); }
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0b2a55"; ctx.fillRect(l, y(FLOOR), W, B - y(FLOOR)); ctx.strokeStyle = "#ffffffb8"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(l, y(FLOOR) + 0.5); ctx.lineTo(l + W, y(FLOOR) + 0.5); ctx.stroke();
    note(ctx, "Ground at the first station, 2,400 m", l + 16, y(FLOOR) + 20, { colour: "#dfeaf6" });
    note(ctx, "A typical first collision", l + 16, y(20) + 15, { colour: "#dfeaf6" });
    ctx.setLineDash([5, 4]); ctx.strokeStyle = "#ffffff8c"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(l + 12, y(11)); ctx.lineTo(l + 120, y(11)); ctx.stroke(); ctx.setLineDash([]);
    note(ctx, "Airliners, 11 km", l + 16, y(11) - 13, { colour: "#dfeaf6" });
    [["core", "protons, neutrons, pions"], ["light", "electrons and gamma rays"], ["muon", "muons"]].forEach(([k, s], i) => {
      const ky = y(24.2) + i * 21; ctx.globalAlpha = k === "light" ? 0.75 : 1; ctx.strokeStyle = KIND[k][0]; ctx.lineWidth = k === "light" ? 1.2 : 2.4; ctx.beginPath(); ctx.moveTo(l + 16, ky); ctx.lineTo(l + 38, ky); ctx.stroke(); ctx.globalAlpha = 1; note(ctx, s, l + 46, ky, { colour: "#dfeaf6" });
    });
    ctx.restore();
    f.edge();
    note(ctx, "Illustrative shower; its width is not to scale.", l, B + 20, { colour: "#dfeaf6" });
    // The detector on the ground, joined to its photograph.
    const dx = X, dy = y(FLOOR), box = photo.getBoundingClientRect(), mine = el("chart-sky").getBoundingClientRect(), px = box.left - mine.left;
    ctx.strokeStyle = "#ffffffd9"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(dx + 12, dy - 3); ctx.lineTo(Math.round((l + W + px) / 2) + 0.5, dy - 3); ctx.lineTo(Math.round((l + W + px) / 2) + 0.5, Math.round(box.top - mine.top + box.height * 0.35) + 0.5); ctx.lineTo(px, Math.round(box.top - mine.top + box.height * 0.35) + 0.5); ctx.stroke();
    ctx.fillStyle = part(0.46, 0.52) > 0.5 ? "#eda070" : "#fff"; ctx.fillRect(dx - 10, dy - 6, 20, 6);
  });

  const block = canvas(el("chart-block"), (ctx, w, h) => {
    const cm = Math.min(26, w * 0.055), bw = cm * 5, bx = 6, by = h / 2 - cm / 2 - 6, crossed = still.matches ? 1 : part(0.52, 0.62), drawn = still.matches ? 1 : part(0.58, 0.8), glow = still.matches ? 0.8 : Math.min(1, crossed * 2) * (0.45 + 0.55 * (1 - drawn));
    ctx.fillStyle = "#ffffff24"; ctx.fillRect(bx, by, bw, cm);
    const hitX = bx + bw * 0.42, g = ctx.createRadialGradient(hitX, by + cm / 2, 0, hitX, by + cm / 2, bw * 0.6);
    g.addColorStop(0, `rgba(207,228,250,${0.95 * glow})`); g.addColorStop(1, "rgba(207,228,250,0)"); ctx.fillStyle = g; ctx.fillRect(bx, by, bw, cm);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, bw, cm);
    ctx.fillStyle = "#eda070"; ctx.fillRect(bx + bw + 1, by + cm * 0.2, 6, cm * 0.6);
    const track = (k) => [hitX + 14 - 26 * k, 2 + (h - 18) * k];
    ctx.lineWidth = 1.5; ctx.strokeStyle = "#ffffff73"; ctx.beginPath(); ctx.moveTo(...track(0)); ctx.lineTo(...track(1)); ctx.stroke();
    ctx.lineWidth = 2.5; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(...track(Math.max(0, crossed - 0.5))); ctx.lineTo(...track(crossed)); ctx.stroke();
    note(ctx, "5 cm", bx, by + cm + 15, { colour: "#dfeaf6" }); note(ctx, "sensor", bx + bw + 14, by + cm / 2, { colour: "#eda070" });
    const f = frame(ctx, w, h, { pad: [4, 1, 24, bx + bw + 74], x: { min: 0, max: 300, major: 100, minor: 20, label: (v) => (v ? `${v} µs` : "0") }, y: { min: 0, max: 1.2, major: 2, minor: 0.2 }, colours: { ...DARK, ink: "#ffffffb8", soft: "#dfeaf6" }, grid: false, ground: false });
    const v = (t) => (t < 30 ? 0 : (1 - Math.exp(-(t - 30) / 6)) * Math.exp(-(t - 30) / 100)), curve = (end) => { ctx.beginPath(); for (let t = 0; t <= end; t += 2) ctx.lineTo(f.sx(t), f.sy(v(t))); ctx.stroke(); };
    f.clip(() => { ctx.setLineDash([5, 3]); ctx.strokeStyle = "#eda070"; ctx.lineWidth = 1.5; curve(300); ctx.setLineDash([]); ctx.lineWidth = 2.75; curve(300 * drawn); });
    note(ctx, "Pulse, illustrative", f.l + f.W - 10, f.t + 14, { colour: "#dfeaf6", align: "right" });
    f.edge();
  });

  function latest() {
    const now = shownNow() ?? Infinity, e = feed.events.filter((v) => v.ts <= now).at(-1) ?? feed.events.at(-1);
    if (!e) return;
    const m = feed.minutes.at(-1), cells = section.querySelector("#row tbody tr").children, from = Math.floor(e.ts / 60_000) * 60_000;
    [`${clock(e.ts, true)}.${String(e.ts % 1000).padStart(3, "0")}`, e.mv === null ? "not sent" : `${e.mv} mV`, `${(e.hpa ?? m?.hpa)?.toFixed(1) ?? "not sent"} hPa`, `${(e.temp ?? m?.temp)?.toFixed(1) ?? "not sent"} °C`].forEach((s, i) => { if (cells[i].textContent !== s) cells[i].textContent = s; });
    const n = feed.events.filter((v) => v.ts >= from && v.ts <= e.ts).length;
    set("row-say", feed.live ? (feed.events[0].ts < from ? `The latest from the first station: number ${n} of its minute.` : "The latest from the first station.") : `Recorded by the first station on ${day(e.ts)}.`);
  }
  onFeed(latest); setInterval(() => { if (!document.hidden) latest(); }, 1000);
  let last = 0, shown = -1;
  whileSeen(section.firstElementChild, (t) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    at = still.matches ? 1 : at + (to - at) * (1 - Math.exp(-dt * 9));
    if (Math.abs(at - shown) < 0.0004) return;
    shown = at;
    sky.draw(); block.draw();
    const on = at < 0.2 ? 0 : at < 0.5 ? 1 : at < 0.78 ? 2 : 3;
    steps.forEach((s, i) => s.classList.toggle("on", still.matches || i === on));
  });
}
