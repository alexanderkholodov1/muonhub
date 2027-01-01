// A storm on the Sun as three detectors far apart would tell it: their counts fall together and come back over days.
// Illustrative. The visitor brings the storm: it arrives where the pointer is.
import { canvas, still, whileSeen } from "./seen.js";

const PLACES = [["Quito", "#154a8c", 0.55, 0], ["Madrid", "#4f86bd", 0.85, 0.012], ["Bangkok", "#b05a26", 0.45, 0.02]];
export function storm(el) {
  let x = 0.45, to = 0.45, deep = 0, last = 0, time = 0, seen = false;
  const rough = (i, k) => Math.sin(i * 12.9898 + k * 78.233) * 43758.5453 % 1;
  const view = canvas(el, (ctx, w, h) => {
    const n = Math.round(w / 5), row = h / 3.6;
    PLACES.forEach(([name, colour, depth, late], k) => {
      const y0 = row * (0.5 + k * 0.82), y = (i) => {
        const u = i / n - x - late, fall = u < 0 ? 0 : (1 - Math.exp(-u * 60)) * Math.exp(-u * 4.2);
        return y0 + deep * fall * depth * h * 0.52 + rough(i, k) * 5 + Math.sin(i * 0.11 + k * 2 + time * 0.25) * 2.5;
      };
      ctx.beginPath(); ctx.moveTo(0, y(0));
      for (let i = 1; i <= n; i++) ctx.lineTo((i / n) * w, y(i));
      ctx.strokeStyle = colour; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
      const g = ctx.createLinearGradient(0, y0, 0, h); g.addColorStop(0, colour + "2e"); g.addColorStop(1, colour + "00");
      ctx.fillStyle = g; ctx.fill();
      ctx.fillStyle = colour; ctx.font = '600 14px Archivo, "Segoe UI", sans-serif'; ctx.textBaseline = "bottom"; ctx.fillText(name, w * 0.15, y0 - 9);
    });
    const g = ctx.createLinearGradient(x * w - 90, 0, x * w + 26, 0); g.addColorStop(0, "rgba(255,150,80,0)"); g.addColorStop(0.8, `rgba(255,150,80,${0.30 * deep})`); g.addColorStop(1, "rgba(255,150,80,0)");
    ctx.globalCompositeOperation = "destination-over"; ctx.fillStyle = g; ctx.fillRect(x * w - 90, 0, 116, h);
    const fade = ctx.createLinearGradient(0, 0, 0, h); fade.addColorStop(0, "transparent"); fade.addColorStop(0.14, "#000"); fade.addColorStop(0.7, "#000"); fade.addColorStop(1, "transparent");
    ctx.globalCompositeOperation = "destination-in"; ctx.fillStyle = fade; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = "source-over";
  });
  const aim = (e) => { const b = el.getBoundingClientRect(); to = Math.min(0.92, Math.max(0.22, (e.clientX - b.left) / b.width)); };
  el.addEventListener("pointermove", aim); el.addEventListener("pointerdown", (e) => { aim(e); x = to; deep = 0; });
  new IntersectionObserver((e) => { if (e.at(-1).isIntersecting) seen = true; }, { threshold: 0.6 }).observe(el);
  whileSeen(el, (t) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (still.matches) { deep = 1; x = to; } else { time += dt; if (seen) deep += (1 - deep) * Math.min(1, dt * 1.8); x += (to - x) * Math.min(1, dt * 4); }
    view.draw();
  });
}
