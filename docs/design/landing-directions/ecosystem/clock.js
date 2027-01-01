// One ecosystem, one clock: every record on its own sheet, one behind another, all over the same hours. The sheets face
// the reader and share one scale of time, so an hour is one straight line; depth comes from their edges, light and order.
import { FONT, canvas, note, still, whileSeen } from "./figure.js";

const HOUR = 3600, DAY = 86400, WARM = "#ffb27f", PALE = "#cfe6ff", INK = "#f3f8fd", ZONE = "America/Guayaquil";
const when = (t, o) => new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, ...o }).format(t * 1000);
const long = (t) => when(t, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const sixth = (t) => { const h = +when(t - 3 * HOUR, { hour: "2-digit", hourCycle: "h23" }); return `${h} to ${h + 6} h`; };
const ease = (a, b, k) => a + (b - a) * k;

export function clock(el, buttons, say) {
  let data = null, last = 0, near = null, stale = true;
  const sheets = [
    { key: "rate", name: "Detections", from: "Detector at USFQ, Quito", unit: "per minute", lo: 141, hi: 151, ticks: [142, 146, 150], big: 2.5 },
    { key: "hpa", name: "Air pressure", from: "Same detector", unit: "hPa", lo: 760.5, hi: 770.5, ticks: [762, 765, 768], big: 1 },
    { key: "temp", name: "Temperature", from: "Of the detector itself", unit: "°C", lo: 26, hi: 36, ticks: [28, 31, 34], big: 1 },
    { key: "kp", name: "Magnetic activity", from: "Whole planet, GFZ Potsdam", unit: "Kp index", lo: 0, hi: 6.4, ticks: [0, 3, 6], big: 1 },
    { key: "quakes", name: "Earthquakes", from: "USGS, M 4 or more, to 1,000 km", unit: "magnitude", lo: 3.8, hi: 5.3, ticks: [4, 5], big: 1 },
    { key: "yours", name: "Yours", from: "Any instrument with a clock", big: 0.72 },
  ];
  const view = { a: 0, b: 1, at: 0.62, big: sheets.map((s) => s.big) }, want = { a: 0, b: 1, at: null, focus: 0 };
  let whole = [0, 1], moving = false;

  fetch("data/clock.json").then((r) => r.json()).then((d) => {
    data = { hours: d.hours.map(([t, rate, e, hpa, temp]) => ({ t: t + HOUR / 2, rate, e, hpa, temp })), kp: d.kp.map(([t, v]) => ({ t, v })), quakes: d.quakes.map(([t, m, km, place]) => ({ t, m, km, place })) };
    // Seen whole, the counts are joined by six hours; closer, each hour is its own point.
    const six = new Map(); for (const v of data.hours) { const k = Math.floor((v.t - 5 * HOUR) / (6 * HOUR)); six.set(k, [...(six.get(k) ?? []), v]); }
    data.six = [...six].filter(([, l]) => l.length >= 3).map(([k, l]) => ({ t: (k * 6 + 8) * HOUR, rate: l.reduce((s, v) => s + v.rate, 0) / l.length, e: Math.hypot(...l.map((v) => v.e)) / l.length }));
    whole = [data.hours[0].t - 6 * HOUR, data.hours.at(-1).t + 6 * HOUR];
    [view.a, view.b] = [want.a, want.b] = whole;
    view.at = ease(...whole, 0.62);
    // The sheet of the magnetic field holds the storm, so its line starts there.
    view.at = data.kp.reduce((m, k) => (k.v > m.v ? k : m)).t + 1.5 * HOUR;
    stale = true; paint.draw();
  });
  const closest = (list, t) => list.reduce((m, v) => (Math.abs(v.t - t) < Math.abs(m.t - t) ? v : m));

  function layout(w, h) {
    const small = w < 700, foot = 28, label = small ? 0 : 236, back = 0.022, sum = view.big.reduce((s, b, i) => s + b / (1 + back * i), 0), edge = (w - w / (1 + back * 5)) / 2, room = h - foot - 10, out = [];
    let y = h - foot;
    sheets.forEach((s, i) => {
      const k = 1 / (1 + back * i), W = w * k, H = (view.big[i] * k * room) / sum, x = (w - W) * 0.5;
      out.push({ x, y: y - H, W, H, k, l: edge + (small ? 10 : label + 40), r: w - edge - 12, small });
      y -= H;
    });
    return out;
  }
  const across = (g, t) => g.l + ((t - view.a) / (view.b - view.a)) * (g.r - g.l);
  // The sheets are painted once and kept; moving across them draws only the line and what it reads.
  const kept = document.createElement("canvas"); let keptKey = "";
  function paintSheets(w, h, d, L) {
    const kw = Math.round(w * d), kh = Math.round(h * d); if (kept.width !== kw || kept.height !== kh) { kept.width = kw; kept.height = kh; }
    const ctx = kept.getContext("2d"), px = across, spanDays = (view.b - view.a) / DAY; ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h);
    for (let i = sheets.length - 1; i >= 0; i--) {
      const s = sheets[i], g = L[i], gap = 7 * g.k, y0 = g.y + gap, y1 = g.y + g.H, deep = 26;
      const sy = (v) => y1 - 7 - ((v - s.lo) / (s.hi - s.lo)) * (y1 - y0 - (g.small ? 32 : 16)), empty = s.key === "yours", hot = near === i;
      // The sheet: glass that takes the light on its upper edge and darkens what is behind it.
      const shade = ctx.createLinearGradient(0, y0 - 24, 0, y0); shade.addColorStop(0, "rgba(2,8,26,0)"); shade.addColorStop(1, "rgba(2,8,26,.62)");
      if (i < sheets.length - 1) { ctx.fillStyle = shade; ctx.fillRect(L[i + 1].x, y0 - 24, L[i + 1].W, 24); }
      const glass = ctx.createLinearGradient(g.x, y0, g.x + g.W * 0.35, y1 + deep), far = i / sheets.length;
      glass.addColorStop(0, `rgba(${ease(38, 70, far)},${ease(92, 142, far)},${ease(176, 214, far)},${empty ? 0.32 : 0.94})`);
      glass.addColorStop(1, `rgba(${ease(9, 26, far)},${ease(30, 70, far)},${ease(84, 140, far)},${empty ? 0.2 : 0.96})`);
      ctx.fillStyle = glass; ctx.beginPath(); ctx.roundRect(g.x, y0, g.W, y1 - y0 + (i ? deep : 0), 5); ctx.fill();
      const rim = ctx.createLinearGradient(g.x, 0, g.x + g.W, 0);
      rim.addColorStop(0, "rgba(255,255,255,.95)"); rim.addColorStop(0.55, "rgba(180,216,255,.4)"); rim.addColorStop(1, "rgba(255,255,255,.75)");
      ctx.strokeStyle = rim; ctx.lineWidth = hot ? 2.4 : 1.2; if (empty) ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(g.x + 3, y0 + 0.5); ctx.lineTo(g.x + g.W - 3, y0 + 0.5); ctx.stroke(); ctx.setLineDash([]);

      const name = `680 ${Math.round(ease(17, 15, far))}px Archivo, sans-serif`;
      const title = (x, y) => {
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.font = name; ctx.fillStyle = i ? "#fff" : WARM; ctx.fillText(s.name, x, y);
        if (!g.small && (y1 - y0 > 40)) { ctx.font = FONT; ctx.fillStyle = "#d9e8f8"; ctx.fillText(s.from, x, y + 18); if (s.unit && y1 - y0 > 88) ctx.fillText(s.unit, x, y + 36); }
      };
      if (empty) {
        const m = (y0 + y1) / 2;
        title(L[5].x + 14, m + (g.small || y1 - y0 <= 40 ? 5 : -2));
        continue;
      }
      if (data) {
        if (!g.small) for (const v of y1 - y0 < 24 ? [] : y1 - y0 < 50 ? [s.ticks[0], s.ticks.at(-1)] : s.ticks) { const y = sy(v); note(ctx, String(v), g.l - 9, y, { colour: "#d9e8f8", align: "right" }); ctx.strokeStyle = "#ffffff1f"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(g.l, Math.round(y) + 0.5); ctx.lineTo(g.r, Math.round(y) + 0.5); ctx.stroke(); }
        ctx.save(); ctx.beginPath(); ctx.rect(g.l - 1, y0 + 1, g.r - g.l + 2, y1 - y0 - 2); ctx.clip();
        const shown = (v) => v.t > view.a - DAY / 2 && v.t < view.b + DAY / 2;
        if (s.key === "rate") {
          const e1 = sy(0) - sy(1), close = spanDays < 12, list = close ? data.hours : data.six;
          ctx.strokeStyle = close ? "rgba(255,178,127,.75)" : "rgba(255,178,127,.62)"; ctx.lineWidth = close ? 1.4 : 1.2; ctx.beginPath();
          for (const v of list) if (shown(v)) { const x = px(g, v.t), y = sy(v.rate); ctx.moveTo(x, y - v.e * e1); ctx.lineTo(x, y + v.e * e1); } ctx.stroke();
          ctx.fillStyle = "#ffd9bf"; const r = close ? 3 : g.small ? 1.5 : 2.4;
          ctx.beginPath(); for (const v of list) if (shown(v)) { const x = px(g, v.t), y = sy(v.rate); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 7); } ctx.fill();
        } else if (s.key === "kp") {
          for (const v of data.kp) if (shown(v)) { const x = px(g, v.t), y = sy(v.v), wide = Math.max(1, px(g, v.t + 3 * HOUR) - x - (spanDays < 12 ? 2 : 0.4)); ctx.fillStyle = v.v >= 4.6 ? "#fff" : PALE; ctx.globalAlpha = v.v >= 4.6 ? 1 : 0.72; ctx.fillRect(x, y, wide, sy(0) - y + 2); }
        } else if (s.key === "quakes") {
          for (const v of data.quakes) if (shown(v)) { const x = px(g, v.t), y = sy(v.m), r = ease(6.5, 2.5, v.km / 1000); ctx.strokeStyle = PALE; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y1); ctx.stroke(); ctx.fillStyle = v.km < 200 ? "#fff" : PALE; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
        } else {
          let prev = null; const path = new Path2D(), under = new Path2D(); let first = null;
          for (const v of data.hours) { if (!shown(v) || v[s.key] === null) continue; const x = px(g, v.t), y = sy(v[s.key]); if (prev && v.t - prev.t < 3.5 * HOUR) { path.lineTo(x, y); under.lineTo(x, y); } else { if (prev) under.lineTo(px(g, prev.t), y1); path.moveTo(x, y); under.moveTo(x, y1); under.lineTo(x, y); } prev = v; first ??= x; }
          if (prev) under.lineTo(px(g, prev.t), y1);
          const u = ctx.createLinearGradient(0, y0, 0, y1); u.addColorStop(0, "rgba(207,230,255,.42)"); u.addColorStop(1, "rgba(207,230,255,.03)");
          ctx.fillStyle = u; ctx.fill(under); ctx.strokeStyle = PALE; ctx.lineWidth = 1.6; ctx.stroke(path);
        }
        ctx.restore();
      }
      if (!g.small) title(L[5].x + 14, y0 + (y1 - y0 > 88 ? 30 : (y1 - y0) / 2));
    }
  }
  const paint = canvas(el, (ctx, w, h) => {
    const L = layout(w, h), px = across, spanDays = (view.b - view.a) / DAY, d = moving ? 1 : Math.min(devicePixelRatio || 1, 1.75); // lighter while it moves, sharp when it rests
    const key = [w, h, d, view.a, view.b, ...view.big, near, !!data, document.fonts?.status].join();
    if (key !== keptKey) { keptKey = key; paintSheets(w, h, d, L); }
    ctx.drawImage(kept, 0, 0, w, h);
    if (!data) return;
    // The hour being read, through every sheet.
    const t = Math.max(view.a, Math.min(view.b, view.at)), pts = L.map((g) => [px(g, t), g]), top = L[4];
    ctx.strokeStyle = WARM; ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(pts[0][0], L[0].y + L[0].H); ctx.lineTo(pts[0][0], top.y + 7 * top.k); ctx.stroke(); // it ends below the sheet that is still empty
    if (!L[5].small) note(ctx, "A second detector, a seismometer, a weather station. It joins on the same hours.", L[5].l, L[5].y + L[5].H / 2 + 3, { colour: "#fff", ground: "#17346e" });
    const g0 = L[0], read = {
      rate: () => { if (spanDays >= 12) { const v = closest(data.six, t); return Math.abs(v.t - t) <= 3 * HOUR ? `${v.rate.toFixed(1)} ± ${v.e.toFixed(1)}${g0.small ? "" : `, mean ${sixth(v.t)}`}` : "not recorded"; } const v = closest(data.hours, t); return Math.abs(v.t - t) <= HOUR / 2 ? `${v.rate.toFixed(1)} ± ${v.e.toFixed(1)}` : "not recorded"; },
      hpa: () => { const v = closest(data.hours, t); return Math.abs(v.t - t) <= HOUR / 2 && v.hpa ? `${v.hpa.toFixed(1)} hPa` : "not recorded"; },
      temp: () => { const v = closest(data.hours, t); return Math.abs(v.t - t) <= HOUR / 2 && v.temp ? `${v.temp.toFixed(1)} °C` : "not recorded"; },
      kp: () => { const v = data.kp.findLast((k) => k.t <= t) ?? data.kp[0]; return `Kp ${v.v.toFixed(1)}`; },
      quakes: () => { const v = closest(data.quakes, t); return Math.abs(v.t - t) < Math.max(3 * HOUR, (view.b - view.a) / 120) ? `M ${v.m.toFixed(1)}, ${v.km} km, ${when(v.t, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "none of M 4 or more"; },
    };
    pts.forEach(([x, g], i) => {
      const s = sheets[i]; if (!read[s.key]) return;
      if (g.small) { note(ctx, s.name, g.x + 11, g.y + 7 * g.k + 13, { colour: i ? "#fff" : WARM, weight: 680 }); note(ctx, read[s.key](), g.x + g.W - 11, g.y + 7 * g.k + 13, { colour: i ? "#fff" : WARM, ground: "#16376f", weight: 680, align: "right" }); return; }
      const right = x < g.l + (g.r - g.l) * 0.72, text = read[s.key]();
      note(ctx, text, x + (right ? 11 : -11), g.y + 7 * g.k + 14, { colour: "#0a1b33", ground: i ? "#fff" : "#ffd3b3", weight: 680, align: right ? "left" : "right" });
    });
    // Its date, on the scale all of them share.
    const g = L[0], y = g.y + g.H, step = spanDays > 20 ? 7 : spanDays > 6 ? 1 : 0.5, zero = Date.UTC(2026, 10, 13, 5) / 1000;
    ctx.strokeStyle = "#ffffffc4"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(g.l, y + 0.5); ctx.lineTo(g.r, y + 0.5);
    const dates = []; for (let d = Math.ceil((view.a - zero) / DAY / step) * step; zero + d * DAY <= view.b; d += step) { const x = px(g, zero + d * DAY); ctx.moveTo(x, y); ctx.lineTo(x, y + 6); dates.push([x, zero + d * DAY]); } ctx.stroke();
    const x = pts[0][0], label = long(t); ctx.font = FONT.replace("500", 680); const half = ctx.measureText(label).width / 2 + 8, lx = Math.max(half, Math.min(w - half, x));
    dates.forEach(([dx, d], i) => { if (Math.abs(dx - lx) > half + (step < 1 ? 58 : 32) && dx > (step < 1 ? 50 : 20) && dx < w - (step < 1 ? 50 : 20) && (w / dates.length > (step < 1 ? 120 : 62) || i % (w < 700 ? 3 : 2) === 0)) note(ctx, step < 1 ? when(d, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : when(d, { day: "numeric", month: "short" }), dx, y + 17, { colour: "#e3eefa", align: "center" }); });
    note(ctx, label, lx, y + 17, { colour: "#0a1b33", ground: "#ffd3b3", align: "center", weight: 680 });
  });

  const place = (e) => {
    const b = el.getBoundingClientRect(), L = layout(paint.w, paint.h), y = e.clientY - b.top, i = L.findIndex((g) => y >= g.y && y < g.y + g.H), g = L[Math.max(0, i)];
    return { i, t: view.a + ((e.clientX - b.left - g.l) / (g.r - g.l)) * (view.b - view.a) };
  };
  const reach = (i) => { want.focus = i; stale = true; };
  const hold = (t) => { want.at = Math.max(view.a, Math.min(view.b, t)); stale = true; };
  el.addEventListener("pointermove", (e) => { const p = place(e); near = p.i >= 0 && p.i < 5 ? p.i : null; hold(p.t); });
  el.addEventListener("pointerleave", () => { near = null; stale = true; });
  el.addEventListener("click", (e) => { const p = place(e); if (p.i >= 0 && p.i < 5) reach(p.i); });
  el.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], v = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (d) { e.preventDefault(); hold((want.at ?? view.at) + d * HOUR * (e.shiftKey ? 24 : 3)); }
    if (v) { e.preventDefault(); reach(Math.max(0, Math.min(4, want.focus + v))); }
  });
  const START = "Move across to read one hour in every sheet. Press a sheet to bring it closer.";
  const around = (t, days) => { [want.a, want.b] = [t - days * DAY, t + days * DAY]; };
  const MOMENTS = {
    storm() {
      const k = data.kp.reduce((m, v) => (v.v > m.v ? v : m)), h = closest(data.hours, k.t + 1.5 * HOUR), mean = data.hours.reduce((s, v) => s + v.rate, 0) / data.hours.length;
      const s = closest(data.six, h.t), off = (v) => Math.abs(v.rate - mean) / v.e, alike = data.six.filter((v) => off(v) >= off(s)).length;
      around(k.t, 4); want.at = k.t + 1.5 * HOUR; want.focus = 3;
      return `Wind from the Sun shook the Earth's magnetic field. The detector counted ${h.rate.toFixed(1)} ± ${h.e.toFixed(1)} per minute in that hour and ${s.rate.toFixed(1)} ± ${s.e.toFixed(1)} over its six, against a mean of ${mean.toFixed(1)}. ${alike} of ${data.six.length} six-hour means lie at least as far, about what chance gives.`;
    },
    quake() {
      const q = data.quakes.reduce((m, v) => (v.km < m.km ? v : m)), h = closest(data.hours, q.t), mean = data.hours.reduce((s, v) => s + v.rate, 0) / data.hours.length;
      around(q.t, 4); want.at = q.t; want.focus = 4;
      return `Magnitude ${q.m.toFixed(1)}, ${q.km} km from the detector, which counted ${h.rate.toFixed(1)} ± ${h.e.toFixed(1)} per minute. The mean is ${mean.toFixed(1)}, so chance is enough to explain it. Sharing an hour can be coincidence. This is a record of the past, not a forecast.`;
    },
    tide() {
      const t = Date.UTC(2026, 11, 9, 17) / 1000;
      around(t, 1.5); want.at = t; want.focus = 1;
      const p = data.hours.filter((v) => v.hpa && Math.abs(v.t - t) <= DAY / 2).map((v) => v.hpa);
      return `The pressure of the air rises and falls twice a day, like a tide. On this day the detector's own barometer moved ${(Math.max(...p) - Math.min(...p)).toFixed(1)} hPa.`;
    },
  };
  say.textContent = START;
  buttons.addEventListener("click", (e) => {
    const m = e.target.dataset.moment; if (!m || !data) return;
    const off = e.target.getAttribute("aria-pressed") === "true";
    buttons.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(!off && b === e.target)));
    if (off) { [want.a, want.b] = whole; want.focus = 0; say.textContent = START; } else say.textContent = MOMENTS[m]();
    stale = true;
  });
  whileSeen(el, (t) => {
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    if (!stale || !data) return;
    const k = still.matches ? 1 : 1 - Math.exp(-dt * 6), q = still.matches ? 1 : 1 - Math.exp(-dt * 14); let left = 0;
    for (const n of ["a", "b"]) { left += Math.abs(want[n] - view[n]) / DAY; view[n] = ease(view[n], want[n], k); }
    if (want.at !== null) { left += Math.abs(want.at - view.at) / HOUR; view.at = ease(view.at, want.at, q); }
    sheets.forEach((s, i) => { const b = s.key === "yours" ? 0.72 : i === want.focus ? 2.5 : 1; left += Math.abs(b - view.big[i]) * 10; view.big[i] = ease(view.big[i], b, k); });
    const zoom = Math.abs(want.a - view.a) + Math.abs(want.b - view.b) > 600 || sheets.some((s, i) => Math.abs((s.key === "yours" ? 0.72 : i === want.focus ? 2.5 : 1) - view.big[i]) > 0.004);
    if (!zoom) { view.a = want.a; view.b = want.b; sheets.forEach((s, i) => { view.big[i] = s.key === "yours" ? 0.72 : i === want.focus ? 2.5 : 1; }); }
    moving = zoom; paint.draw(); if (left < 0.02) stale = false;
  });
}
