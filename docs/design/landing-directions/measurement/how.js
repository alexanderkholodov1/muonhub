// How MuonHub works, told by the detections themselves: each one that the first station registers leaves the detector, becomes a row of
// the original, is counted by the visitor's analysis if its filter lets it through, and reaches the people the visitor chose.
import { C, canvas, clock, note, still, whileSeen } from "./figure.js";
import { feed, shownNow } from "./feed.js";
import { arrive, run } from "./motion.js";

const el = (id) => document.getElementById(id);
const OUT = 1100, READ = 350, OVER = 900, ON = 900; // milliseconds: detector to row, in the row, row to bar, bar to people
const BIN = 10_000, BINS = 12, GOLDEN = 2.39996;

export function howScreen(set) {
  let cut = 0, who = 2, spread = 1, halt = () => {}, mine = false, heard = null, rowsAt = null, anchors = null;
  let flying = [], waves = []; // detections on their way, and their arrival to people
  const path = canvas(el("c-path"), (ctx, w, h) => {
    if (!anchors) return;
    const now = performance.now(), { a, b, c, d, e, f } = anchors;
    const legs = [[a, b], [c, d], [e, f]].map(([p, q]) => { const m = (q[0] - p[0]) * 0.5; return (t) => { const u = 1 - t, x1 = p[0] + m, x2 = q[0] - m; return [u ** 3 * p[0] + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * q[0], (u ** 3 + 3 * u * u * t) * p[1] + (3 * u * t * t + t ** 3) * q[1]]; }; });
    ctx.lineCap = "round";
    for (const leg of legs) { ctx.strokeStyle = "#b05a2652"; ctx.lineWidth = 2; ctx.beginPath(); for (let t = 0; t <= 1.001; t += 0.05) ctx.lineTo(...leg(t)); ctx.stroke(); }
    for (const p of flying) {
      const t = now - p.at, k = [t / OUT, (t - OUT - READ) / OVER, (t - OUT - READ - OVER) / ON], i = k.findLastIndex((v) => v >= 0);
      if (i < 0 || k[i] > 1) continue;
      if (i === 2 && p.mv < cut) continue; // the filter kept it out of the analysis; the original has it
      const s = k[i] * k[i] * (3 - 2 * k[i]), leg = legs[i];
      ctx.strokeStyle = "#c8642a66"; ctx.lineWidth = 6; ctx.beginPath(); for (let q = 4; q >= 0; q--) ctx.lineTo(...leg(Math.max(0, s - q * 0.035))); ctx.stroke();
      const [x, y] = leg(s); ctx.fillStyle = "#c8642a"; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x - 1.5, y - 1.5, 2, 0, 7); ctx.fill();
    }
  }, 1.25);

  /* The original: one row for each detection, the newest on top. */
  const keep = canvas(el("c-keep"), (ctx, w, h) => {
    const at = shownNow(); if (at === null) return;
    const seen = feed.events.filter((v) => v.ts <= at - OUT).slice(-14).reverse(), R = 27;
    const enter = still.matches || !seen.length ? 1 : Math.min(1, (at - OUT - seen[0].ts) / 260), push = (1 - (1 - (1 - enter)) ** 3) * -R;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
    seen.forEach((v, i) => {
      const y = 15 + i * R + push, fresh = Math.max(0, 1 - (at - OUT - v.ts) / 1400), fade = Math.min(1, Math.max(0, (h - y) / 60));
      if (y > h + R) return;
      ctx.globalAlpha = fade; ctx.fillStyle = `rgba(200,100,42,${0.2 * fresh})`; ctx.beginPath(); ctx.roundRect(0, y - 12, w, 24, 8); ctx.fill();
      note(ctx, `${clock(v.ts, true)}.${String(v.ts % 1000).padStart(3, "0")}`, 10, y, { colour: C.ink, weight: 560 });
      note(ctx, v.mv === null ? "not sent" : `${v.mv.toFixed(1)} mV`, w - 10, y, { colour: fresh > 0.1 ? C.copper : C.soft, align: "right", weight: 600 });
    });
    ctx.restore();
  });

  /* The analysis, on top: every ten seconds counted, all of them behind and what the filter lets through in front. */
  const study = canvas(el("c-study"), (ctx, w, h) => {
    const at = shownNow(); if (at === null) return;
    const now = at - OUT - READ - OVER, first = Math.floor(now / BIN) - BINS + 1, all = Array(BINS).fill(0), pass = Array(BINS).fill(0), base = h - 4, top = 44;
    for (const v of feed.events) { if (v.ts > now) continue; const i = Math.floor(v.ts / BIN) - first; if (i < 0 || i >= BINS) continue; all[i]++; if ((v.mv ?? 0) >= cut) pass[i]++; }
    const last = feed.events.filter((v) => v.ts > now - 60_000 && v.ts <= now), n = last.filter((v) => (v.mv ?? 0) >= cut).length, W = w / BINS, y = (v) => base - (v / 42) * (base - top);
    for (let i = 0; i < BINS; i++) {
      const bar = (v, colour) => { if (!v) return; ctx.fillStyle = colour; ctx.beginPath(); ctx.roundRect(i * W + 2, y(v), W - 4, base - y(v), [5, 5, 0, 0]); ctx.fill(); };
      bar(all[i], "#154a8c26"); bar(pass[i], i === BINS - 1 ? "#c8642a" : "#2a6fbd");
    }
    // On the right, away from the path that comes in from the left.
    const unit = cut > 0 ? `of ${last.length} in one minute` : "in one minute";
    note(ctx, unit, w - 2, 19, { colour: C.soft, align: "right" }); const wide = ctx.measureText(unit).width;
    ctx.textBaseline = "alphabetic"; ctx.fillStyle = C.ink; ctx.font = '620 30px Archivo, sans-serif'; ctx.fillText(String(n), w - wide - 11, 27);
  });

  /* The people: you, your team or everyone. */
  const PEOPLE = [1, 6, 44].map((n, k) => Array.from({ length: n }, (_, i) => ({ a: k === 1 ? (i * Math.PI) / 3 + 0.4 : i * GOLDEN - 0.8, r: k === 0 ? 0.5 : k === 1 ? 0.62 : 0.3 + 0.7 * Math.sqrt((i + 0.5) / n) })));
  const share = canvas(el("c-share"), (ctx, w, h) => {
    const x = w / 2, y = h / 2, R = Math.min(w * 0.46, h * 0.46), now = performance.now(), sx = Math.min(1.25, (w * 0.46) / R);
    const near = Math.max(0, ...waves.map((t) => 1 - Math.abs((now - t) / 220 - 0.4)));
    // Everything of one colour is one stroke.
    const spokes = new Path2D(), dots = new Path2D(), people = new Path2D(), lit = [];
    for (const p of PEOPLE[who]) {
      const r = p.r * R * spread, px = x + Math.cos(p.a) * r * sx, py = y + Math.sin(p.a) * r, size = [11, 9, 5.5][who];
      let glow = 0;
      for (const t of waves) { const k = (now - t) / 800; if (k > 0 && k < p.r) { const q = k / p.r; dots.rect(x + (px - x) * q - 2, y + (py - y) * q - 2, 4, 4); } glow = Math.max(glow, k > 0 ? 1 - Math.abs(k - p.r) * 3.2 : 0); }
      spokes.moveTo(x, y); spokes.lineTo(px, py); people.moveTo(px + size, py); people.arc(px, py, size * Math.max(0.2, spread), 0, 7);
      if (glow > 0.05) lit.push([px, py, size * (1 + glow * 0.35), glow]);
    }
    ctx.strokeStyle = "#154a8c1f"; ctx.lineWidth = 1; ctx.stroke(spokes); ctx.fillStyle = "#c8642a"; ctx.fill(dots); ctx.fillStyle = "#2a6fbd"; ctx.fill(people);
    ctx.fillStyle = "#c8642a"; for (const level of [0.35, 0.7, 1]) { const group = lit.filter((v) => v[3] > level - 0.35 && v[3] <= level); if (!group.length) continue; ctx.globalAlpha = level; ctx.beginPath(); for (const [px, py, size] of group) { ctx.moveTo(px + size, py); ctx.arc(px, py, size, 0, 7); } ctx.fill(); } ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 15 + near * 3, 0, 7); ctx.fill(); ctx.fillStyle = C.copper; ctx.beginPath(); ctx.arc(x, y, 9 + near * 3, 0, 7); ctx.fill();
  }, 1.5);

  const measure = () => {
    const o = el("path").getBoundingClientRect(), at = (id) => { const r = el(id).getBoundingClientRect(); return { l: r.left - o.left, r: r.right - o.left, t: r.top - o.top, b: r.bottom - o.top, h: r.height, w: r.width }; };
    const s = at("s-connect"), k = at("c-keep"), kp = at("s-keep"), c = at("c-study"), cp = at("s-study"), p = at("c-share");
    anchors = kp.l < s.r ? null : { a: [s.l + s.w * 0.55, s.t + s.h * 0.46], b: [k.l + 2, k.t + 15], c: [kp.r - 12, k.t + 15], d: [c.r - c.w / 24, c.t + c.h * 0.48], e: [cp.r - 8, c.t + c.h * 0.48], f: [p.l + p.w / 2, p.t + p.h / 2] };
    path.draw();
  };
  new ResizeObserver(measure).observe(el("path")); document.fonts?.ready.then(measure);

  const filter = (v) => { cut = v; el("cut").value = v; el("cut").style.setProperty("--at", `${(v / 3) * 100}%`); set("cut-say", `${v.toFixed(1)} mV`); if (still.matches) study.draw(); };
  let wait = 0;
  el("cut").addEventListener("pointerdown", () => { mine = true; clearTimeout(wait); halt(); });
  el("cut").addEventListener("input", (e) => { mine = true; clearTimeout(wait); halt(); filter(+e.target.value); });
  const choose = (n) => { who = n; document.querySelectorAll("[data-who]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.who === n))); run(520, (k) => { spread = k; share.draw(); }); };
  document.querySelectorAll("[data-who]").forEach((b) => b.addEventListener("click", () => choose(+b.dataset.who)));
  // On arrival the filter shows once what it does, unless the visitor has already used it.
  arrive(el("path"), () => { if (!mine && !still.matches) wait = setTimeout(() => { halt = run(3800, (k) => filter(+(1.4 * Math.sin(Math.PI * k)).toFixed(1))); }, 2600); }, () => { clearTimeout(wait); halt(); if (!mine) filter(0); });

  let odd = false;
  whileSeen(el("path"), () => {
    const now = shownNow(), t = performance.now();
    if (now !== null) {
      if (heard !== null && now > heard && now - heard < 2000) for (const v of feed.events) if (v.ts > heard && v.ts <= now) flying.push({ at: t, mv: v.mv ?? 0, told: false });
      heard = now;
    }
    for (const p of flying) if (!p.told && t - p.at > OUT + READ + OVER + ON) { p.told = true; if (p.mv >= cut && t - (waves.at(-1) ?? 0) > 180) waves.push(t); } // two that arrive together leave together
    flying = flying.filter((p) => !p.told); waves = waves.filter((v) => t - v < 1400);
    if (still.matches) { if (rowsAt !== Math.floor((now ?? 0) / 1000)) { rowsAt = Math.floor((now ?? 0) / 1000); keep.draw(); study.draw(); share.draw(); } return; }
    path.draw(); if ((odd = !odd)) { share.draw(); study.draw(); } else keep.draw();
  });
  filter(0);
}
