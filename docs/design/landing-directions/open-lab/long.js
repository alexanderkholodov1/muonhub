// 46 days, minute by minute: each of the 65,651 minutes knows three places, its own, its hour's and its day's, and the graphics card moves
// them all at once from one to another. Nothing is erased: the minutes stay behind, pale, as the original.
import { C, canvas, frame, mark, note, still, whileSeen } from "../measurement/figure.js";
import { shaders } from "./ground.js";

const el = (id) => document.getElementById(id), DAY0 = Date.UTC(2026, 10, 13, 5) / 86_400_000, MEAN = 146.13, PAD = [8, 62, 28, 44]; // DAY0: midnight in Quito
const VERTEX = `#version 300 es
in vec2 a; in vec2 b; in vec2 c; uniform vec3 how; uniform vec4 box; uniform float dot;
void main() { vec2 p = a * how.x + b * how.y + c * how.z; gl_Position = vec4(box.xy + p * box.zw, 0., 1.); gl_PointSize = dot; }`;
const FRAGMENT = `#version 300 es
precision mediump float; uniform vec4 ink; out vec4 colour;
void main() { float r = length(gl_PointCoord - .5); colour = ink * (1. - smoothstep(.32, .5, r)); }`;

export function longChart(first) {
  const dots = el("long-dots"), gl = dots.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  let n = 0, groups = [], join = 0, how = [1, 0, 0], from = how, began = 0, k = 1, made = null;
  const X = { min: 0, max: 47, major: 7, label: (d) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format((DAY0 + d) * 86_400_000) }, Y = { min: 90, max: 200, major: 20, label: String };
  Promise.all([fetch("../figure/data/minutes.bin").then((r) => r.arrayBuffer()), first]).then(([raw, page]) => {
    const c = new Uint8Array(raw), t0 = page.first / 60, flat = [];
    groups = [1, 60, 1440].map((size) => {
      const start = Math.floor((t0 - 300) / size) * size + 300, sum = [], have = [], at = (i) => Math.floor((t0 + i - start) / size); // whole hours and days of Quito
      for (let i = 0; i < c.length; i++) if (c[i]) { const b = at(i); sum[b] = (sum[b] ?? 0) + c[i]; have[b] = (have[b] ?? 0) + 1; }
      return { size, sum, have, at, x: (b) => (start + (b + 0.5) * size) / 1440 - DAY0 };
    });
    // A whole count is spread over its own unit, so the cloud shows no false stripes.
    for (let i = 0; i < c.length; i++) if (c[i]) { n++; for (const g of groups) { const b = g.at(i), v = g.size === 1 ? c[i] + ((i * 0.618034) % 1) - 0.5 : g.sum[b] / g.have[b]; flat.push(g.x(b) / 47, (v - Y.min) / (Y.max - Y.min)); } }
    if (gl) {
      made = shaders(gl, VERTEX, FRAGMENT, ["how", "box", "dot", "ink"]);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(flat), gl.STATIC_DRAW);
      ["a", "b", "c"].forEach((name, i) => { const p = gl.getAttribLocation(made.program, name); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 24, i * 8); });
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    draw();
  });
  const over = canvas(el("long-over"), (ctx, w, h) => {
    const f = frame(ctx, w, h, { pad: PAD, x: { ...X, major: w < 700 ? 14 : 7 }, y: Y });
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = C.soft;
    for (const p of [-20, 0, 20]) ctx.fillText(p ? `${p > 0 ? "+" : "−"}${Math.abs(p)} %` : "mean", f.l + f.W + 10, f.sy(MEAN * (1 + p / 100)));
    if (!n) note(ctx, "Loading 65,651 minutes", f.l + f.W / 2, f.t + f.H / 2, { align: "center" });
    const g = groups[join], show = join ? Math.max(0, k * 3 - 2) : 0;
    if (g && show) f.clip(() => { ctx.globalAlpha = show; g.sum.forEach((s, b) => { if (g.have[b] >= g.size * 0.5) mark(ctx, f.sx(g.x(b)), f.sy(s / g.have[b]), (Math.sqrt(s) / g.have[b]) * (f.sy(0) - f.sy(1)), { colour: C.blue, size: join === 1 ? 1.7 : 4.5, width: join === 1 ? 0.8 : 1.5 }); }); ctx.globalAlpha = 1; });
    const y = f.sy(MEAN * 0.97); ctx.setLineDash([7, 5]); ctx.strokeStyle = C.copper; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(f.l, y); ctx.lineTo(f.l + f.W, y); ctx.stroke(); ctx.setLineDash([]);
    note(ctx, "3 % lower", f.l + f.W - 12, y + 20, { align: "right", ground: "#ffffff", colour: C.copper, weight: 640 });
    f.edge();
  });
  function draw() {
    over.draw();
    if (!made) return;
    const d = Math.min(devicePixelRatio || 1, 2), w = dots.clientWidth, h = dots.clientHeight, W = Math.round(w * d), H = Math.round(h * d);
    if (dots.width !== W || dots.height !== H) { dots.width = W; dots.height = H; }
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const [t, r, b, l] = PAD; gl.uniform4f(made.at.box, (2 * l) / w - 1, (2 * b) / h - 1, (2 * (w - l - r)) / w, (2 * (h - t - b)) / h);
    const cloud = (weights, rgb, alpha, size) => { gl.uniform3fv(made.at.how, weights); gl.uniform4f(made.at.ink, ...rgb.map((v) => v * alpha), alpha); gl.uniform1f(made.at.dot, size * d); gl.drawArrays(gl.POINTS, 0, n); };
    const apart = 1 - how[0]; if (apart > 0) cloud([1, 0, 0], [0.45, 0.66, 0.88], 0.26 * apart, 2);
    const gone = join ? Math.max(0, k * 3 - 2) : 0; if (gone < 1) cloud(how, [0.082, 0.33, 0.62], 0.42 * (1 - gone), 2);
  }
  new ResizeObserver(draw).observe(dots);
  whileSeen(dots, (t) => {
    if (k >= 1) return;
    k = still.matches ? 1 : Math.min(1, (t - began) / 1300); const e = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2, to = [0, 1, 2].map((i) => +(i === join));
    how = from.map((v, i) => v + (to[i] - v) * e); draw();
  });
  return (next) => { if (next === join) return; from = how; join = next; k = 0; began = performance.now(); };
}
