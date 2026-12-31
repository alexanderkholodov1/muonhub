// The page's drawing language. A figure has no box and no marks: its labels, a base line and a few faint levels are enough to read it.
// A filled dot is a recorded value and its bar is ± the root of the count; an open square is a corrected value; a dashed
// line is calculated or illustrative, never recorded. Copper is what is arriving now; blue is what has been recorded.
export const C = {
  ink: "#0d2036", soft: "#52647a", line: "#9db0c5", grid: "#154a8c1c", blue: "#154a8c", pale: "#8fb4da", mist: "#d9e6f3",
  copper: "#b05a26", paper: "#ffffff",
};
export const DARK = {
  ink: "#f1f6fb", soft: "#a9bfd8", line: "#5f81a8", grid: "#1b4070", blue: "#a9cdf2", pale: "#5d8fc4", mist: "#1d4577",
  copper: "#eda070", paper: "#0b2a55",
};
export const FONT = '500 13px Archivo, "Segoe UI", sans-serif';
export const still = matchMedia("(prefers-reduced-motion: reduce)");

export const fmt = (n) => n.toLocaleString("en-US");
const clocks = {};
export function clock(ms, seconds = false) {
  const f = (clocks[seconds] ??= new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", ...(seconds && { second: "2-digit" }), timeZone: "America/Guayaquil" }));
  return f.format(ms);
}
const days = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "America/Guayaquil" });
export const day = (ms) => days.format(ms);

/** A canvas that knows its size in CSS pixels and is drawn again when it changes. */
export function canvas(el, draw, sharp = 2) { // `sharp`: the most pixels for each one of the page; large moving pictures without words need fewer
  const ctx = el.getContext("2d");
  const box = { ctx, w: 0, h: 0, draw: () => box.w && render() };
  function render() {
    const d = Math.min(devicePixelRatio || 1, sharp);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, box.w, box.h);
    ctx.font = FONT;
    draw(ctx, box.w, box.h);
  }
  new ResizeObserver(() => {
    const d = Math.min(devicePixelRatio || 1, sharp);
    box.w = el.clientWidth;
    box.h = el.clientHeight;
    el.width = Math.round(box.w * d);
    el.height = Math.round(box.h * d);
    box.draw();
  }).observe(el);
  document.fonts?.ready.then(box.draw);
  return box;
}

/** Runs `step(now)` each frame while the element is on screen and the page is visible. */
export function whileSeen(el, step) {
  let seen = false, id = 0;
  const loop = (t) => { id = 0; step(t); plan(); };
  const plan = () => { if (!id && seen && !document.hidden) id = requestAnimationFrame(loop); };
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; plan(); }).observe(el);
  document.addEventListener("visibilitychange", plan);
}

/**
 * Prepares a figure and returns its scales. `x` and `y`: { min, max, major, label(v) }.
 */
export function frame(ctx, w, h, { pad, x, y, colours = C, grid = true, base = true }) {
  const [t, r, b, l] = pad, W = w - l - r, H = h - t - b;
  const sx = (v) => l + ((v - x.min) / (x.max - x.min)) * W;
  const sy = (v) => t + H - ((v - y.min) / (y.max - y.min)) * H;
  const at = (axis, step) => {
    const out = [];
    for (let v = Math.ceil(axis.min / step - 1e-9) * step; v <= axis.max + step * 1e-6; v += step) out.push(+v.toFixed(6));
    return out;
  };
  const X = x.major ? at(x, x.major) : [], Y = at(y, y.major);
  ctx.lineWidth = 1;
  if (grid) {
    ctx.strokeStyle = colours.grid;
    ctx.beginPath();
    for (const v of Y) { const p = Math.round(sy(v)) + 0.5; ctx.moveTo(l, p); ctx.lineTo(l + W, p); }
    ctx.stroke();
  }
  const edge = () => {
    if (base) { ctx.strokeStyle = colours.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(l, t + H - 0.5); ctx.lineTo(l + W, t + H - 0.5); ctx.stroke(); }
    ctx.fillStyle = colours.soft;
    ctx.font = FONT;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    if (y.label) Y.forEach((v) => { const s = y.label(v); if (s !== "") ctx.fillText(s, l - 8, sy(v)); });
    ctx.textBaseline = "top";
    if (x.label) X.forEach((v) => {
      const s = x.label(v), p = sx(v), half = ctx.measureText(s).width / 2;
      ctx.textAlign = "center";
      if (s !== "" && p + half <= w + 1 && p - half >= -1) ctx.fillText(s, p, t + H + 8);
    });
  };
  const clip = (fn) => { ctx.save(); ctx.beginPath(); ctx.rect(l + 1, t + 1, W - 2, H - 2); ctx.clip(); fn(); ctx.restore(); };
  return { sx, sy, l, t, W, H, edge, clip, value: (px) => x.min + ((px - l) / W) * (x.max - x.min) };
}

/** A recorded value: a filled dot with its uncertainty. A corrected one: an open square. */
export function mark(ctx, x, y, e, { colour, size = 3, open = false, paper = C.paper, width = 1.25 }) {
  ctx.strokeStyle = ctx.fillStyle = colour;
  ctx.lineWidth = width;
  if (e > size) { ctx.beginPath(); ctx.moveTo(x, y - e); ctx.lineTo(x, y + e); ctx.stroke(); }
  if (open) {
    ctx.fillStyle = paper;
    ctx.fillRect(x - size, y - size, size * 2, size * 2);
    ctx.strokeRect(x - size, y - size, size * 2, size * 2);
  } else { ctx.beginPath(); ctx.arc(x, y, size, 0, 7); ctx.fill(); }
}

/** A short text on the figure, with the figure's own ground behind it. */
export function note(ctx, text, x, y, { colour = C.soft, ground = null, align = "left", weight = 500 } = {}) {
  ctx.font = FONT.replace("500", weight);
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  if (ground?.length === 9) { ctx.strokeStyle = ground; ctx.lineWidth = 5; ctx.lineJoin = "round"; ctx.strokeText(text, x, y); } // a halo, over other marks
  else if (ground) {
    const w = ctx.measureText(text).width, l = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    ctx.fillStyle = ground; ctx.beginPath(); ctx.roundRect(l - 7, y - 11, w + 14, 22, 11); ctx.fill();
  }
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
  ctx.font = FONT;
}
