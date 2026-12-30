// Cotopaxi, and what counting muons through it would show. The rock along each line of sight is real; the opening is
// invented. The picture inside the lens is built as an instrument would: a count in every cell, with its chance.
import { canvas, still, whileSeen } from "./seen.js";

const CONDUIT = { x: 0.551, top: 0.40, end: 0.72, thin: 0.008, wide: 0.017, metres: 250 };
// The muons that keep going after `m` metres of rock, against open sky: energy lost on the way (standard rock) and how
// fast their number falls with energy near the horizon. Approximate.
const through = (m) => { const water = 2.65 * m, lose = 0.22, more = 3.5e-4; return ((lose / more) * (Math.exp(more * water) - 1) / 30 + 1) ** -1.9; };
// The detector it is calculated for: 10 square metres. The picture spans 35 degrees, so one of its 75 columns sees 8.1 mrad.
// 1.4 per square metre, second and steradian makes the muons left behind 300 to 1,000 m of rock agree with a sea-level spectrum at 5 to 9 degrees. Approximate.
const COLUMNS = 75, CELL = (35 * Math.PI) / 180 / COLUMNS, PER_WEEK = 10 * 1.4 * CELL ** 2 * 604_800;

export function volcano(stage, canvasEl, slider, say, xOf) {
  const pictures = Promise.all(["../alive/data/volcano.webp", "../alive/data/volcano-rock.png"].map((src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; })));
  let relief = null, W = 0, H = 0, expected, real, chance, inside = document.createElement("canvas"), cut = document.createElement("canvas"), weeks = 0, touched = false, box = { x: 0, y: 0, w: 1, h: 1 };
  const lens = { x: CONDUIT.x, y: 0.53, tx: CONDUIT.x, ty: 0.53, r: 0 };

  pictures.then(([a, rock]) => {
    // Copper means more muons, so the light on the slopes is told in blue.
    relief = document.createElement("canvas"); relief.width = a.width; relief.height = a.height;
    const rg = relief.getContext("2d"); rg.drawImage(a, 0, 0); const im = rg.getImageData(0, 0, a.width, a.height), q = im.data;
    for (let i = 0; i < q.length; i += 4) { const t = Math.min(1, Math.max(0, (q[i] - q[i + 2] + 70) / 70)); if (!t || !q[i + 3]) continue; const v = 0.3 * q[i] + 0.59 * q[i + 1] + 0.11 * q[i + 2]; q[i] += (v * 0.72 - q[i]) * t; q[i + 1] += (v * 0.98 - q[i + 1]) * t; q[i + 2] += (Math.min(255, v * 1.38) - q[i + 2]) * t; }
    rg.putImageData(im, 0, 0);
    W = COLUMNS; H = Math.round((rock.height * W) / rock.width);
    inside.width = W; inside.height = H;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(rock, 0, 0, W, H);
    const px = g.getImageData(0, 0, W, H).data;
    let s = 11; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
    expected = new Float32Array(W * H); real = new Float32Array(W * H); chance = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const m = px[i * 4] * 40, x = (i % W) / W, y = Math.floor(i / W) / H, k = (y - CONDUIT.top) / (CONDUIT.end - CONDUIT.top);
      const half = CONDUIT.wide + (CONDUIT.thin - CONDUIT.wide) * Math.min(1, Math.max(0, k) * 2.2) + (k > 0.72 ? (k - 0.72) * 0.10 : 0);
      const open = k > 0 && k < 1 ? Math.min(1, Math.max(0, (half - Math.abs(x - CONDUIT.x - 0.004 * Math.sin(y * 40))) / 0.004)) * CONDUIT.metres : 0;
      expected[i] = m < 60 ? 0 : through(m) * PER_WEEK;
      real[i] = m < 60 ? 0 : through(Math.max(0, m - Math.min(open, m * 0.6))) * PER_WEEK;
      chance[i] = Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.2832 * rnd());
    }
    count(); view.draw();
  });

  function count() {
    if (!real) return;
    const g = inside.getContext("2d"), out = g.createImageData(W, H), d = out.data;
    for (let i = 0; i < W * H; i++) {
      if (!expected[i]) continue;
      const should = expected[i] * weeks, n = Math.max(0, Math.round(real[i] * weeks + Math.sqrt(real[i] * weeks) * chance[i]));
      // How far each count is from what whole rock gives, in units of its chance: one is common, five is an opening.
      const v = Math.max(-1, Math.min(1.5, (n - should) / Math.sqrt(Math.max(1, should)) / 5));
      const hot = Math.max(0, v), cold = Math.max(0, -v), base = 0.55 + 0.45 * Math.min(1, expected[i] / 300);
      // Blue where the rock is whole, copper where more arrive, amber where many more do.
      const p = Math.min(1, hot / 0.7), q = Math.min(1, Math.max(0, hot - 0.7) / 0.8), mix = (a, b, c) => (a + (b - a) * p) + (c - b) * q;
      d[i * 4] = mix(18 * base, 226, 255) - 8 * cold;
      d[i * 4 + 1] = mix(62 * base, 104, 176) - 30 * cold;
      d[i * 4 + 2] = mix(134 * base, 40, 84) - 60 * cold;
      d[i * 4 + 3] = 255;
    }
    g.putImageData(out, 0, 0);
    say(weeks);
  }
  const view = canvas(canvasEl, (ctx, w, h) => {
    if (!relief) return;
    const k = Math.max((w / relief.width) * 1.2, (h * 0.74) / relief.height), iw = relief.width * k, ih = relief.height * k;
    box = { x: Math.min(0, Math.max(w - iw, xOf() - iw * CONDUIT.x)), y: h - ih * 0.97, w: iw, h: ih };
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(relief, box.x, box.y, iw, ih);
    const R = Math.min(h * 0.21, w * 0.27) * lens.r, x = box.x + lens.x * iw, y = box.y + lens.y * ih;
    if (R < 2) return;
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.clip();
    const D = Math.ceil(R * 2), c = cut.getContext("2d"); // only where there is mountain
    if (cut.width !== D) cut.width = cut.height = D; else { c.globalCompositeOperation = "source-over"; c.clearRect(0, 0, D, D); }
    c.imageSmoothingQuality = "high"; c.drawImage(inside, box.x - x + R, box.y - y + R, iw, ih); c.globalCompositeOperation = "destination-in"; c.drawImage(relief, box.x - x + R, box.y - y + R, iw, ih);
    ctx.clearRect(x - R, y - R, D, D); ctx.drawImage(cut, x - R, y - R);
    const edge = ctx.createRadialGradient(x, y, R * 0.72, x, y, R);
    edge.addColorStop(0, "rgba(6,20,48,0)"); edge.addColorStop(1, "rgba(6,20,48,.55)");
    ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = edge; ctx.fillRect(x - R, y - R, R * 2, R * 2);
    ctx.restore();
    ctx.lineWidth = 1.5; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.stroke();
    ctx.strokeStyle = "rgba(13,32,54,.45)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, R + 1.5, 0, 7);
    for (let i = 0; i < 72; i++) { const a = (i / 72) * 6.2832, l = i % 6 ? 5 : 10; ctx.moveTo(x + Math.cos(a) * (R + 4), y + Math.sin(a) * (R + 4)); ctx.lineTo(x + Math.cos(a) * (R + 4 + l), y + Math.sin(a) * (R + 4 + l)); }
    ctx.stroke();
  });

  const aim = (e) => { const b = canvasEl.getBoundingClientRect(); lens.tx = Math.min(0.97, Math.max(0.03, (e.clientX - b.left - box.x) / box.w)); lens.ty = Math.min(0.92, Math.max(0.36, (e.clientY - b.top - box.y) / box.h)); };
  canvasEl.addEventListener("pointermove", aim); canvasEl.addEventListener("pointerdown", aim);
  canvasEl.addEventListener("pointerleave", () => { lens.tx = CONDUIT.x; lens.ty = 0.53; });
  canvasEl.addEventListener("keydown", (e) => { const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key]; if (d) { e.preventDefault(); lens.tx = Math.min(0.97, Math.max(0.03, lens.tx + d[0])); lens.ty = Math.min(0.92, Math.max(0.36, lens.ty + d[1])); } });
  slider.addEventListener("input", () => { touched = true; weeks = +slider.value; count(); });
  let last = 0, begun = false;
  new IntersectionObserver((e) => { if (e.at(-1).isIntersecting) begun = true; }, { threshold: 0.12 }).observe(stage);
  whileSeen(canvasEl, (t) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (!relief) return;
    if (begun) {
      lens.r = still.matches ? 1 : lens.r + (1 - lens.r) * Math.min(1, dt * 6);
      if (!touched && weeks < 8) { weeks = still.matches ? 8 : Math.min(8, weeks + dt * (0.5 + weeks * 0.35)); slider.value = weeks; count(); }
    }
    lens.x += (lens.tx - lens.x) * Math.min(1, dt * 6); lens.y += (lens.ty - lens.y) * Math.min(1, dt * 6);
    view.draw();
  });
}
