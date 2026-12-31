// From a minute to 46 days. Every minute recorded is one point on the graphics card, with its place as a minute, in its hour and in its
// day, so all of them are drawn, sharp, in every frame of a change of scale. The frame, the bars and the reading are drawn on top.
import { dates } from "./detector/dates.js";
import { C, canvas, clock, frame, mark, note, still, whileSeen } from "./figure.js";
import { feed, onFeed, recorded } from "./feed.js";
import { once } from "./motion.js";

const el = (id) => document.getElementById(id), root = Math.sqrt, MINUS = "−";
export const DAY0 = Date.UTC(2026, 10, 13, 5) / 86_400_000; // midnight at the first station
export const MEAN = 146.13;
const VIEWS = { last: { mix: [0, 0], y: [90, 210] }, 1: { mix: [0, 0], y: [90, 210] }, 60: { mix: [1, 0], y: [130, 162] }, 1440: { mix: [1, 1], y: [139, 153] } };
const NOTE = {
  last: "Each dot is one minute, with the ± that chance gives it. By chance alone, about two of every three fall inside the band.",
  1: "All 65,651 minutes, each one a dot, from 13 November to 29 December 2026.",
  60: "The same minutes, joined into hours. The pale cloud is the original. The scale of the counts is closer now.",
  1440: "The same minutes, joined into days, each with its ±. The original stays behind them.",
};

export const minutes = Promise.all([fetch("../figure/data/minutes.bin").then((r) => r.arrayBuffer()), recorded]).then(([raw, page]) => ({ c: new Uint8Array(raw), t0: page.first / 60 }));

export function timeScreen(set, save) {
  let data = null, view = "last", was = null, from = null, k = 1, began = 0, pick = null, f = null, old = null, gather = 1;
  const bins = {};
  const plot = { a: 0, b: 1, y0: 90, y1: 210, m0: 0, m1: 0 };
  const hourEnd = () => { const t = feed.minutes.at(-1)?.t; return t ? (t + 60) / 86_400 - DAY0 : 46.4; };
  const isFar = () => hourEnd() > 56; // long after the file ends, the hour is shown by itself
  const range = (v) => { const e = hourEnd(); return v === "last" ? [e - 61 / 1440, e + 1 / 1440] : [-0.3, (isFar() ? 46.5 : Math.max(46.5, e)) + 0.6]; };
  const target = (v) => { const [a, b] = range(v), V = VIEWS[v]; return { a, b, y0: V.y[0], y1: V.y[1], m0: V.mix[0], m1: V.mix[1] }; };
  Object.assign(plot, target("last"));

  /* The points. */
  const cloud = el("cloud"), gl = cloud.getContext("webgl2", { antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true }), u = {};
  let count = 0;
  if (gl) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, `#version 300 es
      in vec3 x, y; uniform vec4 range, box; uniform vec2 join; uniform float size;
      void main() {
        vec2 p = vec2(mix(mix(x.x, x.y, join.x), x.z, join.y), mix(mix(y.x, y.y, join.x), y.z, join.y));
        gl_Position = vec4(mix(box.xy, box.zw, (p - range.xz) / (range.yw - range.xz)), 0, 1); gl_PointSize = size + 1.;
      }`], [gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float; uniform vec4 ink; uniform float size; out vec4 colour;
      void main() { float a = ink.a * clamp((size + 1.) * (.5 - length(gl_PointCoord - .5)) , 0., 1.); colour = vec4(ink.rgb * a, a); }`]]) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program); gl.useProgram(program); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.SCISSOR_TEST);
    for (const n of ["range", "box", "join", "size", "ink"]) u[n] = gl.getUniformLocation(program, n);
    u.program = program;
  }
  minutes.then((d) => {
    data = d;
    for (const n of [1, 60, 1440]) {
      const start = Math.floor((d.t0 - 300) / n) * n + 300, sum = [], have = [];
      for (let i = 0; i < d.c.length; i++) if (d.c[i]) { const b = Math.floor((d.t0 + i - start) / n); sum[b] = (sum[b] ?? 0) + d.c[i]; have[b] = (have[b] ?? 0) + 1; }
      bins[n] = { n, sum, have, index: (i) => Math.floor((d.t0 + i - start) / n), x: (b) => (start + (b + 0.5) * n) / 1440 - DAY0 };
    }
    if (gl) {
      const v = new Float32Array(d.c.length * 6);
      for (let i = 0; i < d.c.length; i++) {
        if (!d.c[i]) continue;
        const h = bins[60].index(i), g = bins[1440].index(i);
        // A whole count is spread over its own unit, so the cloud does not show false stripes.
        v.set([bins[1].x(i), bins[60].x(h), bins[1440].x(g), d.c[i] + ((i * 0.618034) % 1) - 0.5, bins[60].sum[h] / bins[60].have[h], bins[1440].sum[g] / bins[1440].have[g]], count++ * 6);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v.subarray(0, count * 6), gl.STATIC_DRAW);
      ["x", "y"].forEach((n, i) => { const at = gl.getAttribLocation(u.program, n); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 24, i * 12); });
    }
    chart.draw(); tell();
  });
  function points(w, h) {
    if (!gl) return;
    const d = Math.min(devicePixelRatio || 1, 2), W = Math.round(w * d), H = Math.round(h * d);
    if (cloud.width !== W || cloud.height !== H) { cloud.width = W; cloud.height = H; }
    gl.viewport(0, 0, W, H); gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (!count) return;
    gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.round(f.l * d), Math.round((h - f.t - f.H) * d), Math.round(f.W * d), Math.round(f.H * d));
    gl.uniform4f(u.range, plot.a, plot.b, plot.y0, plot.y1);
    gl.uniform4f(u.box, (f.l / w) * 2 - 1, 1 - ((f.t + f.H) / h) * 2, ((f.l + f.W) / w) * 2 - 1, 1 - (f.t / h) * 2);
    const put = (hex, a, size, m0, m1) => { if (a <= 0) return; gl.uniform4f(u.ink, ...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), a); gl.uniform1f(u.size, size * d); gl.uniform2f(u.join, m0, m1); gl.drawArrays(gl.POINTS, 0, count); };
    put(C.pale, 0.34 * plot.m0, 1.5, 0, 0);
    put(C.blue, 0.46 * (1 - settled()), 1.6 + 1.5 * plot.m0, plot.m0, plot.m1);
  }
  const settled = () => (view === "60" || view === "1440" ? Math.max(0, k * 4 - 3) : 0);

  const TICKS = [[10, 1], [30, 10], [60, 10], [180, 60], [360, 60], [1440, 360], [2880, 1440], [10080, 1440]];
  const chart = canvas(el("chart-time"), (ctx, w, h) => {
    const wide = (plot.b - plot.a) * 1440, room = w - 104, [major, minor] = TICKS.find(([m]) => (m / wide) * room > 88) ?? TICKS.at(-1);
    const label = (v) => { const ms = (v + DAY0) * 86_400_000 + 500; return major < 1440 ? clock(ms) : dates("en-GB", { day: "numeric", month: "short", timeZone: "America/Guayaquil" }).format(ms); };
    const tall = plot.y1 - plot.y0, step = tall > 70 ? 20 : tall > 24 ? 10 : tall > 16 ? 5 : 2;
    f = frame(ctx, w, h, { pad: [6, 60, 28, 44], x: { min: plot.a, max: plot.b, major: major / 1440, minor: minor / 1440, label }, y: { min: plot.y0, max: plot.y1, major: step, minor: step / 4, label: String }, colours: C });
    points(w, h);
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = C.soft;
    const pc = tall > 70 ? 10 : tall > 24 ? 5 : 2;
    for (let p = -40; p <= 50; p += pc) { const v = MEAN * (1 + p / 100); if (v > plot.y0 + tall * 0.02 && v < plot.y1 - tall * 0.02) ctx.fillText(p ? `${p > 0 ? "+" : MINUS}${Math.abs(p)} %` : "mean", f.l + f.W + 7, f.sy(v)); }
    if (!data) note(ctx, "Loading 65,651 minutes", f.l + f.W / 2, f.t + f.H / 2, { align: "center" });
    f.clip(() => {
      const near = Math.max(0, Math.min(1, 1 - Math.log(wide / 62) / Math.log(12))), hour = feed.minutes; // 1 when single minutes can be told apart
      if (near > 0 && hour.length) {
        const mean = hour.reduce((s, m) => s + m.c, 0) / hour.length, e = root(mean);
        ctx.globalAlpha = near; ctx.fillStyle = "#d9e6f3a6"; ctx.fillRect(f.l, f.sy(mean + e), f.W, f.sy(mean - e) - f.sy(mean + e));
        ctx.strokeStyle = C.blue; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.l, f.sy(mean)); ctx.lineTo(f.l + f.W, f.sy(mean)); ctx.stroke(); ctx.globalAlpha = 1;
      }
      // The bars of the scale that is left fade while its points begin to move; those of the new one come when they have met.
      for (const [name, s] of [[was, Math.max(0, 1 - k * 5)], [view, settled()]]) {
        const B = bins[+name]; if (s <= 0 || !B || B.n === 1) continue;
        ctx.globalAlpha = s;
        B.sum.forEach((v, b) => { if (B.have[b] >= B.n * 0.1) mark(ctx, f.sx(B.x(b)), f.sy(v / B.have[b]), (root(v) / B.have[b]) * (f.sy(0) - f.sy(1)), { colour: C.blue, size: B.n === 60 ? 1.7 : 4.25, width: B.n === 60 ? 0.8 : 1.75 }); });
        ctx.globalAlpha = 1;
      }
      const y3 = f.sy(MEAN * 0.97);
      if (near < 1) {
        ctx.globalAlpha = 1 - near; ctx.setLineDash([7, 5]); ctx.strokeStyle = C.copper; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(f.l, y3); ctx.lineTo(f.l + f.W, y3); ctx.stroke(); ctx.setLineDash([]);
        note(ctx, "3 % lower than the mean", f.l + 14, y3 + 17, { ground: "#ffffffeb", colour: C.copper, weight: 640 }); ctx.globalAlpha = 1;
      }
      // The live hour: sixty dots when near, and one mark, their mean, after the 46 days when far.
      if (view === "last") hour.forEach((m, i) => {
        const x = f.sx((m.t + 30) / 86_400 - DAY0), on = i === (pick ?? hour.length - 1);
        if (on) { ctx.strokeStyle = C.copper; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + f.H); ctx.stroke(); }
        mark(ctx, x, f.sy(m.c), root(m.c) * (f.sy(0) - f.sy(1)), { colour: on ? C.copper : C.blue, size: on ? 4.7 : 3.4 });
      });
      else if (!isFar() && feed.live && hour.length) { const sum = hour.reduce((t, m) => t + m.c, 0); mark(ctx, f.sx(hourEnd() - 1 / 48), f.sy(sum / hour.length), (root(sum) / hour.length) * (f.sy(0) - f.sy(1)), { colour: C.copper, size: 4.5, width: 2 }); }
      const m = hour.at(-1);
      if (view === "last" && k >= 1 && gather < 1 && m) for (const e of feed.events) {
        const at = (e.ts / 1000 - m.t) / 60; if (at < 0 || at >= 1) continue;
        const g = Math.max(0, Math.min(1, gather * 1.5 - (1 - at) * 0.5)), q = g * g * (3 - 2 * g), x0 = f.l + at * f.W, y0 = f.t + 26;
        ctx.fillStyle = C.copper; ctx.beginPath(); ctx.arc(x0 + (f.sx((m.t + 30) / 86_400 - DAY0) - x0) * q, y0 + (f.sy(m.c) - y0) * q, 2.4, 0, 7); ctx.fill();
      }
      if (view !== "last" && k >= 1 && bins[+view]) {
        const B = bins[+view], p = pick !== null && B.have[pick] ? pick : steady(B), x = f.sx(B.x(p)), y = f.sy(B.sum[p] / B.have[p]);
        ctx.strokeStyle = C.copper; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + f.H); ctx.stroke(); mark(ctx, x, y, (root(B.sum[p]) / B.have[p]) * (f.sy(0) - f.sy(1)), { colour: C.copper, size: 5, width: 2 });
      }
    });
    f.edge();
    if (old && k < 0.4) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1 - k / 0.4; ctx.drawImage(old, 0, 0); ctx.restore(); } else if (k >= 0.4) old = null;
  });

  /* Scrolling down, the detections of the last minute meet in its point. */
  const box = el("time");
  const arrive = () => { const g = Math.max(0, Math.min(1, (innerHeight * 0.62 - box.getBoundingClientRect().top + 64) / (innerHeight * 0.6))), v = still.matches ? 1 : g; if (v !== gather) { gather = v; if (view === "last") chart.draw(); } };
  addEventListener("scroll", arrive, { passive: true }); arrive();

  const span = (b, B) => { const ms = (B.x(b) - B.n / 2880 + DAY0) * 86_400_000 + 500, d = dates("en-GB", { day: "numeric", month: "long", timeZone: "America/Guayaquil" }).format(ms); return B.n === 1440 ? d : `${d}, ${clock(ms)} to ${clock(ms + B.n * 60_000)}`; };
  function tell() {
    const said = { last: ["one minute", "The square root of the count: what chance alone changes from minute to minute."], 1: ["one minute", "The square root of the count: what chance alone changes from minute to minute."], 60: ["one hour", "Sixty times more particles, and chance is almost eight times smaller than in one minute."], 1440: ["one day", "Chance is now small enough to notice a change of 1 %."] }[view];
    set("time-note", view === "last" && feed.minutes.length && !feed.live ? `${NOTE.last} Recorded; the detector is not sending now.` : NOTE[view] + (view === "last" ? "" : " Clock of Quito."));
    set("time-tag", !feed.live ? "Recorded" : view === "last" ? "Recording now" : isFar() ? "" : "Copper dot at the right: the mean of the live hour");
    let v, e, when, what;
    if (view === "last") {
      const m = feed.minutes[pick ?? feed.minutes.length - 1]; if (!m) return;
      v = m.c; e = root(m.c); when = `${clock(m.t * 1000)} to ${clock(m.t * 1000 + 60_000)}`; what = "Every pulse the detector registered in this minute, as recorded.";
    } else {
      const B = bins[+view]; if (!B) return;
      const b = pick !== null && B.have[pick] ? pick : steady(B);
      v = B.sum[b] / B.have[b]; e = root(B.sum[b]) / B.have[b]; when = span(b, B); what = B.n === 1 ? "Every pulse the detector registered in this minute, as recorded." : `The mean of ${B.have[b].toLocaleString("en-US")} minutes, ${B.sum[b].toLocaleString("en-US")} detections, as recorded.`;
    }
    const n = view === "1440" ? 1 : view === "60" ? 1 : 0;
    set("r-value", v.toFixed(n)); set("r-err", `± ${e.toFixed(n)}`); set("r-what", what);
    set("r-e", `± ${((e / v) * 100).toFixed(1)} % by chance`); set("r-e-say", said[1]);
    set("r-time", when); set("r-time-say", `${said[0][0].toUpperCase()}${said[0].slice(1)}, on the clock of Quito.`);
  }
  const steady = (B) => (B.have[B.sum.length - 2] ? B.sum.length - 2 : B.have.findLastIndex((n) => n)); // the last whole one
  const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2), mix = (a, b, x) => a + (b - a) * x;
  function move(t) {
    const to = target(view);
    k = still.matches ? 1 : Math.min(1, (t - began) / 1500);
    if (k >= 1 || !from) { Object.assign(plot, to); from = null; return; }
    const zoom = ease(Math.min(1, k / 0.8)), w0 = from.b - from.a, w1 = to.b - to.a;
    if (Math.abs(Math.log(w1 / w0)) > 0.1) { const w = Math.exp(mix(Math.log(w0), Math.log(w1), zoom)), s = (w - w0) / (w1 - w0); plot.b = mix(from.b, to.b, s); plot.a = plot.b - w; } else { plot.a = mix(from.a, to.a, zoom); plot.b = mix(from.b, to.b, zoom); }
    const late = ease(Math.max(0, Math.min(1, (k - 0.12) / 0.68)));
    for (const n of ["y0", "y1", "m0", "m1"]) plot[n] = mix(from[n], to[n], late);
  }
  function go(v) {
    if (v === view) return;
    from = { ...plot }; was = view;
    if (!still.matches && (v === "last" || view === "last")) {
      // Between the live hour and the end of the 46 days nothing is recorded here: one picture dissolves into the other.
      old = document.createElement("canvas"); old.width = cloud.width; old.height = cloud.height; const o = old.getContext("2d"), d = cloud.width / cloud.clientWidth;
      o.beginPath(); o.rect(f.l * d, f.t * d, f.W * d, f.H * d); o.clip(); // only the picture: two sets of labels would be read together
      o.drawImage(cloud, 0, 0); o.drawImage(el("chart-time"), 0, 0);
      const to = target(v); from = v === "last" ? { ...to } : { ...to, a: to.b - 14 }; was = null;
    }
    view = v; pick = null; k = 0; began = performance.now();
    document.querySelectorAll("[data-scale]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.scale === v)));
    move(began); chart.draw(); tell();
  }
  const sw = document.querySelector("#time .switch");
  sw.addEventListener("click", (e) => { const b = e.target.closest("[data-scale]"); if (b) { stop(); go(b.dataset.scale); } });
  // Reached for the first time, it shows its idea by itself: minutes, hours, days. Any touch of the reader takes over.
  let playing = true; const stop = () => { playing = false; };
  for (const n of ["pointerdown", "keydown"]) box.addEventListener(n, stop, { capture: true });
  el("chart-time").addEventListener("pointermove", stop);
  if (!still.matches) once(box, () => minutes.then(() => ["1", "60", "1440"].forEach((v, i) => setTimeout(() => { if (playing) go(v); }, 1300 + i * 2900))), 0.7);
  whileSeen(el("chart-time"), (t) => { if (k < 1) { move(t); chart.draw(); } });
  onFeed(() => {
    if (view === "last" && k >= 1) Object.assign(plot, target("last"));
    chart.draw(); tell();
  });

  const near = (e) => {
    if (!f || k < 1) return;
    const x = f.value(e.clientX - el("chart-time").getBoundingClientRect().left); let best = null, gap = 1e9;
    if (view === "last") feed.minutes.forEach((m, i) => { const d = Math.abs((m.t + 30) / 86_400 - DAY0 - x); if (d < gap) { gap = d; best = i; } });
    else { const B = bins[+view]; if (!B) return; let b = Math.round((x - B.x(0)) / (B.n / 1440)); b = Math.max(0, Math.min(B.sum.length - 1, b)); for (let d = 0; d < B.sum.length && best === null; d++) best = B.have[b - d] ? b - d : B.have[b + d] ? b + d : null; }
    if (best !== pick) { pick = best; chart.draw(); tell(); }
  };
  const c = el("chart-time");
  c.addEventListener("pointermove", near); c.addEventListener("pointerdown", near);
  c.addEventListener("pointerleave", () => { pick = null; chart.draw(); tell(); });
  c.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault();
    const n = view === "last" ? feed.minutes.length : bins[+view]?.sum.length ?? 0; let p = pick ?? n - 1;
    do p += d; while (p > 0 && p < n - 1 && view !== "last" && !bins[+view].have[p]);
    pick = Math.max(0, Math.min(n - 1, p)); chart.draw(); tell();
  });
  el("save-time").addEventListener("click", () => {
    const iso = (d) => new Date(Math.round((d + DAY0) * 1440) * 60_000).toISOString().slice(0, 16) + "Z", B = bins[+view];
    const rows = view === "last" ? feed.minutes.map((m) => [new Date(m.t * 1000).toISOString().slice(0, 16) + "Z", 1, m.c, m.c, root(m.c).toFixed(2)]) : B.sum.map((s, b) => [iso(B.x(b) - B.n / 2880), B.have[b], s, (s / B.have[b]).toFixed(3), (root(s) / B.have[b]).toFixed(3)]).filter((r) => r);
    save(`muonhub-first-station-${{ last: "last-hour", 1: "minutes", 60: "hours", 1440: "days" }[view]}.csv`, ["start_utc,minutes_recorded,counts,counts_per_minute,uncertainty_sqrt_n", ...rows.map((r) => r.join(","))].join("\n") + "\n");
  });
}
