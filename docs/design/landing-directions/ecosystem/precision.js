// One minute is never exact: 46 real days, joined by minute, hour or day.
import { C, canvas, frame, mark, note, still, whileSeen } from "./figure.js";
import { recorded } from "./feed.js";

const DAY0 = Date.UTC(2026, 10, 13, 5) / 86_400_000; // midnight in Quito
const MEAN = 146.13, MINUS = "−";
const SAY = { 1: ["± 8.3 %", "by chance in each minute"], 60: ["± 1.1 %", "by chance in each hour"], 1440: ["± 0.2 %", "by chance in each day"] };
/** The counts of every recorded minute; 0 is a minute that was not recorded. */
export const minutes = Promise.all([fetch("../figure/data/minutes.bin").then((r) => r.arrayBuffer()), recorded]).then(([raw, page]) => ({ c: new Uint8Array(raw), t0: page.first / 60 }));

export function precision(el, group, number, words) {
  let long = null, join = 1, before = 1, moved = 1, movedAt = 0, picked = null, box = null;
  const bins = {}, back = {}, front = {}, whole = {};
  minutes.then(({ c, t0 }) => {
    long = c;
    for (const n of [1, 60, 1440]) { // whole hours and days of Quito
      const start = Math.floor((t0 - 300) / n) * n + 300, sum = [], have = [];
      for (let i = 0; i < c.length; i++) if (c[i]) { const b = Math.floor((t0 + i - start) / n); sum[b] = (sum[b] ?? 0) + c[i]; have[b] = (have[b] ?? 0) + 1; }
      bins[n] = { sum, have, index: (i) => Math.floor((t0 + i - start) / n), x: (b) => (start + (b + 0.5) * n) / 1440 - DAY0 };
    }
    view.draw();
  });
  const name = (d) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format((DAY0 + d) * 86_400_000);
  const view = canvas(el, (ctx, w, h) => {
    const small = w < 700, f = (box = frame(ctx, w, h, { pad: [6, 58, 26, 40], x: { min: 0, max: 47, major: small ? 14 : 7, minor: 1, label: name }, y: { min: 90, max: 200, major: 20, minor: 5, label: String }, ground: false }));
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = C.soft;
    for (const p of [-30, -20, -10, 0, 10, 20, 30]) ctx.fillText(p ? `${p > 0 ? "+" : MINUS}${Math.abs(p)} %` : "mean", f.l + f.W + 7, f.sy(MEAN * (1 + p / 100)));
    if (!long) { note(ctx, "Loading 65,651 minutes", f.l + f.W / 2, f.t + f.H / 2, { align: "center" }); f.edge(); return; }
    f.clip(() => {
      const A = bins[before], B = bins[join], k = moved < 0.5 ? 4 * moved ** 3 : 1 - (2 - 2 * moved) ** 3 / 2, settle = join === 1 ? 0 : Math.max(0, moved * 4 - 3);
      // 65,651 points: their pixels are added up in memory and put down as one picture, kept while nothing changes.
      const cloud = (layer, alpha, colour, key, place, every = 1) => {
        const d = every > 1 ? 1 : Math.min(devicePixelRatio || 1, 1.75), W = Math.round(f.W * d), H = Math.round(f.H * d), id = [W, H, key].join();
        if (layer.id !== id) {
          layer.id = id; const c = (layer.canvas ??= document.createElement("canvas")); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
          const g = c.getContext("2d"), im = g.createImageData(W, H), px = new Uint32Array(im.data.buffer), clear = new Float32Array(W * H).fill(1), keep = 1 - alpha, size = Math.max(2, Math.round(1.5 * d)), at = [0, 0];
          const kx = W / 47, ky = H / 110, [r, gr, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)), rgb = (b << 16) | (gr << 8) | r;
          for (let i = 0; i < long.length; i += every) if (long[i]) {
            place(i, ((i * 0.618034) % 1) - 0.5, at);
            const x = Math.round(at[0] * kx), y = Math.round((200 - at[1]) * ky);
            if (x < 0 || y < 0 || x + size > W || y + size > H) continue;
            for (let v = 0; v < size; v++) for (let u = 0; u < size; u++) clear[(y + v) * W + x + u] *= keep;
          }
          for (let i = 0; i < px.length; i++) if (clear[i] < 1) px[i] = (Math.round((1 - clear[i]) * 255) << 24) | rgb;
          g.putImageData(im, 0, 0);
        }
        ctx.drawImage(layer.canvas, f.l, f.t, f.W, f.H);
      };
      const M = bins[1];
      // The minutes stay behind, pale: joining them does not replace them.
      { ctx.globalAlpha = join !== 1 ? 1 : before !== 1 ? 1 - moved : 0; cloud(back, small ? 0.12 : 0.3, C.pale, "", (i, j, o) => { o[0] = M.x(M.index(i)); o[1] = long[i] + j; }); }
      // At rest, every minute. On the way, one of every nine travels while the whole cloud fades out or in.
      const all = join === 1 ? (before === 1 ? 1 : moved) : before === 1 ? Math.max(0, 1 - moved * 2.5) : 0;
      if (all > 0) { ctx.globalAlpha = all; cloud(whole, small ? 0.2 : 0.5, C.blue, "", (i, j, o) => { o[0] = M.x(M.index(i)); o[1] = long[i] + j; }); }
      ctx.globalAlpha = 1 - settle;
      if (moved < 1 && settle < 1) cloud(front, 0.7, C.blue, [before, join, moved].join(), (i, j, o) => {
        const a = A.index(i), b = B.index(i), va = A.sum[a] / A.have[a] + (before === 1 ? j : 0), vb = B.sum[b] / B.have[b] + (join === 1 ? j : 0);
        o[0] = A.x(a) + (B.x(b) - A.x(a)) * k; o[1] = va + (vb - va) * k;
      }, 9);
      if (settle > 0) {
        ctx.globalAlpha = settle;
        B.sum.forEach((s, b) => { if (B.have[b] >= join * 0.5) mark(ctx, f.sx(B.x(b)), f.sy(s / B.have[b]), (Math.sqrt(s) / B.have[b]) * (f.sy(0) - f.sy(1)), { colour: C.blue, size: join === 60 ? 1.7 : small ? 3 : 5, width: join === 60 ? 0.8 : 1.5 }); });
      }
      ctx.globalAlpha = 1;
      ctx.setLineDash([7, 5]); ctx.strokeStyle = C.copper; ctx.lineWidth = 2;
      const y = f.sy(MEAN * 0.97); ctx.beginPath(); ctx.moveTo(f.l, y); ctx.lineTo(f.l + f.W, y); ctx.stroke(); ctx.setLineDash([]);
      note(ctx, "3 % lower", f.l + f.W - 14, y + 17, { align: "right", ground: "#fffffff0", colour: C.copper, weight: 660 });
      if (picked !== null) {
        const b = bins[join], i = b.index(picked), n = b.have[i];
        if (n) {
          const v = b.sum[i] / n, e = Math.sqrt(b.sum[i]) / n, x = f.sx(b.x(i)), py = f.sy(v), when = new Date((DAY0 + b.x(i)) * 86_400_000);
          const text = `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC", ...(join < 1440 && { hour: "2-digit", minute: "2-digit" }) }).format(when)}   ${v.toFixed(join === 1 ? 0 : 1)} ± ${e.toFixed(join === 1 ? 0 : 1)}`;
          ctx.strokeStyle = C.copper; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, f.t); ctx.lineTo(x, f.t + f.H); ctx.stroke();
          mark(ctx, x, py, e * (f.sy(0) - f.sy(1)), { colour: C.copper, size: 5, width: 2 });
          note(ctx, text, x + (x > f.l + f.W * 0.75 ? -14 : 14), f.t + 18, { align: x > f.l + f.W * 0.75 ? "right" : "left", ground: "#fff", colour: C.ink, weight: 660 });
        }
      }
    });
    f.edge();
  });
  el.addEventListener("pointermove", (e) => { if (!long || moved < 1) return; const t = box.value(e.clientX - el.getBoundingClientRect().left), i = Math.round((t - bins[1].x(0)) * 1440); picked = i >= 0 && i < long.length ? i : null; view.draw(); });
  el.addEventListener("pointerleave", () => { picked = null; view.draw(); });
  group.addEventListener("click", (e) => {
    const n = +e.target.dataset.join;
    if (!n || n === join) return;
    group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.target)));
    before = join; join = n; moved = still.matches ? 1 : 0; movedAt = performance.now(); picked = null;
    [number.textContent, words.textContent] = SAY[n];
    view.draw();
  });
  whileSeen(el, (t) => { if (moved < 1) { moved = Math.min(1, Math.max(0, t - movedAt) / 1100); view.draw(); } });
}
