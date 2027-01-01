(function () {
  "use strict";
  const P = window.Physics;
  const $ = (id) => document.getElementById(id);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rgb = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.substr(i, 2), 16) / 255, 1));
  const WOOL = rgb("#fff0d9"), GOLD = rgb("#ffb21a"), BLUE = rgb("#3a4ac8"), RED = rgb("#e0213f"), DEEP = rgb("#232e8c");
  const DYE = { red: rgb("#b9102f"), gold: rgb("#f7a400"), blue: rgb("#1c2678") };
  const view = $("view"), track = $("track"), canvas = $("yarn"), bar = $("bar");
  const sections = [...document.querySelectorAll(".p")];

  let toastTimer;
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a"); if (!a) return;
    if (a.hasAttribute("data-site")) {
      e.preventDefault(); $("toast").textContent = "“" + a.textContent + "” opens in the full site. This is a design prototype.";
      $("toast").classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("on"), 2600);
    } else if (a.hasAttribute("data-to")) { e.preventDefault(); go(document.querySelector(a.getAttribute("href"))); }
  });

  // ---------- the page travels sideways along the main cord
  let W = 0, H = 0, DPR = 1, total = 0, X = 0, panels = [];
  const go = (el) => scrollTo({ top: Math.min(el.offsetLeft, total - W), behavior: still ? "auto" : "smooth" });
  addEventListener("wheel", (e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) scrollBy(0, e.deltaX); }, { passive: true });
  addEventListener("focusin", (e) => {
    view.scrollLeft = 0;
    if (!track.contains(e.target)) return;
    const r = e.target.getBoundingClientRect();
    if (r.left < 20 || r.right > W - 20) scrollTo({ top: clamp(r.left + X - W * 0.3, 0, total - W), behavior: "auto" });
  });
  addEventListener("keydown", (e) => {
    if (e.target.matches("input,[role=radio]")) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") scrollBy({ top: (e.key === "ArrowRight" ? 1 : -1) * W * 0.4, behavior: still ? "auto" : "smooth" });
  });

  // ---------- the main cord: a line of points that carries waves
  const STEP = 14;
  let mu = new Float32Array(1), mv = new Float32Array(1), keys = [], bigKnots = [], endX = 0;
  function rest(x) {
    let i = 0; while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
    const [x0, y0] = keys[i], [x1, y1] = keys[i + 1], t = clamp((x - x0) / (x1 - x0), 0, 1), s = t * t * (3 - 2 * t);
    return lerp(y0, y1, s);
  }
  const mainY = (x) => { const k = clamp(x / STEP, 0, mu.length - 2), i = Math.floor(k); return rest(x) + lerp(mu[i], mu[i + 1], k - i); };
  function pull(x, amount) { const c = Math.round(x / STEP); for (let i = -4; i <= 4; i++) if (mv[c + i] !== undefined) mv[c + i] += amount * Math.exp(-(i * i) / 5); }

  // ---------- hanging cords
  const cords = [];
  function hang(o) {
    const n = o.n || 15;
    const c = Object.assign({ n, p: new Float32Array(n * 2), q: new Float32Array(n * 2), grab: -1, end: null, a: WOOL, b: GOLD, r: 6, count: null, alive: 1 }, o);
    const y = rest(c.x);
    for (let i = 0; i < n; i++) { c.p[i * 2] = c.q[i * 2] = c.x + (still ? 0 : Math.sin(i * 0.5) * i * 0.4); c.p[i * 2 + 1] = c.q[i * 2 + 1] = y + (c.L * i) / (n - 1); }
    cords.push(c);
    return c;
  }
  const mouse = { x: -1e4, y: -1e4, vx: 0, vy: 0, down: false, cord: null };
  function sway(c, dt, time) {
    const seg = c.L / (c.n - 1), p = c.p, q = c.q;
    for (let i = 1; i < c.n; i++) {
      const j = i * 2, vx = (p[j] - q[j]) * 0.986, vy = (p[j + 1] - q[j + 1]) * 0.986;
      q[j] = p[j]; q[j + 1] = p[j + 1];
      p[j] += vx + (still ? 0 : Math.sin(time * 0.9 + c.x * 0.011) * 0.006 * i); p[j + 1] += vy + 0.42;
      if (!mouse.down && !still) {
        const dx = p[j] - mouse.x, dy = p[j + 1] - mouse.y, d = dx * dx + dy * dy;
        if (d < 1500) { const f = 1 - d / 1500; p[j] += clamp(mouse.vx, -22, 22) * 0.24 * f; p[j + 1] += clamp(mouse.vy, -22, 22) * 0.08 * f; }
      }
    }
    for (let k = 0; k < 14; k++) {
      p[0] = c.x; p[1] = mainY(c.x);
      if (c.grab > 0) { p[c.grab * 2] = mouse.x; p[c.grab * 2 + 1] = mouse.y; }
      if (c.end) { p[c.n * 2 - 2] = c.end[0]; p[c.n * 2 - 1] = c.end[1]; }
      for (let i = 1; i < c.n; i++) {
        const a = i * 2 - 2, b = i * 2, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], l = Math.hypot(dx, dy) || 1, f = (l - seg) / l;
        const wa = i === 1 ? 0 : 0.5, wb = i === 1 ? 1 : 0.5;
        p[a] += dx * f * wa; p[a + 1] += dy * f * wa; p[b] -= dx * f * wb; p[b + 1] -= dy * f * wb;
      }
    }
    p[0] = c.x; p[1] = mainY(c.x);
  }
  // Smooth line through the points of a cord.
  function curve(p, n, step) {
    const out = [];
    for (let i = 0; i < n - 1; i++) {
      const a = Math.max(0, i - 1) * 2, b = i * 2, c = (i + 1) * 2, d = Math.min(n - 1, i + 2) * 2;
      const m = Math.max(2, Math.round(Math.hypot(p[c] - p[b], p[c + 1] - p[b + 1]) / step));
      for (let k = 0; k < m + (i === n - 2 ? 1 : 0); k++) {
        const t = k / m, t2 = t * t, t3 = t2 * t;
        for (let e = 0; e < 2; e++) out.push(0.5 * (2 * p[b + e] + (p[c + e] - p[a + e]) * t + (2 * p[a + e] - 5 * p[b + e] + 4 * p[c + e] - p[d + e]) * t2 + (3 * p[b + e] - p[a + e] - 3 * p[c + e] + p[d + e]) * t3));
      }
    }
    return out;
  }
  /* A number tied the way a khipu ties it: single knots for hundreds and tens, one long knot
     whose turns are the ones (a lone one is a figure of eight), nothing for zero. */
  const PLACES = [0.17, 0.46, 0.8];
  function knots(count, L, r) {
    const k = [], d = [Math.floor(count / 100) % 10, Math.floor(count / 10) % 10, count % 10];
    const gap = Math.min(r * 2.15, (L * 0.27) / 9);
    for (let g = 0; g < 2; g++) for (let i = 0; i < d[g]; i++) k.push([PLACES[g] * L + (i - (d[g] - 1) / 2) * gap, gap * 0.56, 1.02, 0]);
    if (d[2] === 1) k.push([PLACES[2] * L - gap * 0.5, gap * 0.5, 0.9, 0], [PLACES[2] * L + gap * 0.5, gap * 0.5, 0.9, 0]);
    else if (d[2]) k.push([PLACES[2] * L, (d[2] * r * 1.085) / 2, 0.75, 1]);
    return k;
  }
  function shaper(ks, r, L) {
    return (s) => {
      let R = r, c = 0;
      for (const [at, half, amp, long] of ks) {
        const d = Math.abs(s - at);
        if (d > half + r) continue;
        const f = long ? 1 - clamp((d - half) / (r * 0.5), 0, 1) : Math.sqrt(Math.max(0, 1 - Math.pow(d / (half * 1.05), 2.4)));
        if (r * (1 + amp * f) > R) R = r * (1 + amp * f);
        if (f > 0.05) c = 1;
      }
      if (s > L - r * 1.5) R *= Math.sqrt(clamp((L * 1.012 - s) / (r * 1.5), 0.02, 1));
      return [R, c];
    };
  }

  // ---------- live minute (simulated until the laboratory's feed is connected here)
  const feed = { start: performance.now() - 31000, next: performance.now(), n: Math.round(2.4 * 31) };
  let minutes = [];
  function arrive(t, fresh) {
    feed.n++;
    const c = minutes[minutes.length - 1];
    if (c) { c.count = feed.n; if (!still && fresh) { c.p[c.n * 2 - 2] += (Math.random() - 0.5) * 9; c.p[c.n + 1] += 1; pull(c.x, 0.7); } }
  }
  // Every arrival has its own time, so a slow or hidden page never leaves a false zero.
  function pump(now) {
    const skip = Math.floor((now - feed.next) / 60000) - 20;
    if (skip > 0) { feed.next += skip * 60000; feed.start += skip * 60000; }
    while (feed.next <= now) {
      while (feed.next >= feed.start + 60000) { feed.start += 60000; turnMinute(); }
      arrive(feed.next, now - feed.next < 300);
      feed.next += P.wait(P.RATE) * 1000;
    }
    while (now >= feed.start + 60000) { feed.start += 60000; turnMinute(); }
    $("now").textContent = feed.n;
  }
  setInterval(() => { if (W) { pump(performance.now()); if (still) wake(); } }, 250);
  function turnMinute() {
    for (let i = 0; i < minutes.length - 1; i++) minutes[i].count = minutes[i + 1].count;
    feed.n = 0; minutes[minutes.length - 1].count = 0;
  }

  // ---------- reading a cord
  let big = null, showN = 144;
  function read(n, chance) {
    showN = n; if (big) { big.count = n; if (!still) for (let i = 8; i < big.n; i++) big.p[i * 2] += 5 * Math.sin(i); }
    const d = [Math.floor(n / 100), Math.floor(n / 10) % 10, n % 10];
    const words = [["hundreds", "hundred"], ["tens", "ten"], ["ones, one turn each", "one, tied as an eight"]];
    d.forEach((v, i) => { const el = $("d" + (2 - i)); el.children[0].textContent = v; el.children[1].textContent = v === 0 ? "no knot" : words[i][v === 1 ? 1 : 0]; });
    $("nOut").textContent = chance ? "Simulated, " + n + " this time. The next minute will differ, because particles arrive by chance." : "Slide to tie another number.";
  }
  $("n").addEventListener("input", (e) => read(+e.target.value));
  $("chance").addEventListener("click", () => { const n = P.minute(); $("n").value = n; read(n, true); });

  // ---------- a particle through the whole chain
  let pulse = null, chain = null, tally = 138;
  $("send").addEventListener("click", () => {
    if (pulse) return;
    const t = [...document.querySelectorAll(".tags article")];
    const xs = t.map((a) => $("how").offsetLeft + a.offsetLeft + a.offsetWidth / 2).concat(chain.x);
    t[0].classList.add("on"); $("sendOut").textContent = "It crossed the plastic.";
    pulse = { x: xs[0], xs, k: 0, wait: 0.5 };
    if (still) { pulse = null; chain.count = ++tally; $("sendOut").textContent = done(); setTimeout(() => t[0].classList.remove("on"), 600); }
    if (innerWidth <= 760) go2(xs[0]);
  });
  const go2 = (x) => scrollTo({ top: clamp(x - W / 2, 0, total - W), behavior: "auto" });
  const done = () => "Simulated count, " + (tally % 10 === 0 ? tally + ". Ten turns became one knot higher up." : tally + ". One more turn on the last cord.");
  function runPulse(dt) {
    if (!pulse) return;
    if (pulse.wait > 0) { pulse.wait -= dt; return; }
    const to = pulse.xs[pulse.k + 1];
    pulse.x += dt * Math.max(520, W * 0.5);
    pull(pulse.x, -0.5);
    if (innerWidth <= 760) scrollTo({ top: clamp(pulse.x - W / 2, 0, total - W), behavior: "auto" });
    if (pulse.x < to) return;
    pulse.k++; pulse.wait = 0.45;
    $("sendOut").textContent = ["", "The agent saved it.", "It belongs to the stream."][pulse.k] || "";
    if (pulse.k === 3) {
      chain.count = ++tally; pull(chain.x, 5); for (let i = 4; i < chain.n; i++) chain.p[i * 2] += (i - 4) * 1.6;
      $("sendOut").textContent = done(); document.querySelector(".tags article").classList.remove("on"); pulse = null;
    }
  }
  const glow = (x) => (pulse ? 1.5 * Math.exp(-Math.pow((x - pulse.x) / 46, 2)) : 0);

  // ---------- a thread, a rope
  const time = { m: 1, log: 0 };
  const turns = [...document.querySelectorAll(".turns button")];
  function pick(b) {
    turns.forEach((t) => { t.setAttribute("aria-checked", t === b); t.tabIndex = t === b ? 0 : -1; });
    time.m = +b.dataset.m; if (still) time.log = Math.log(time.m);
    const e = P.error(time.m) * 100;
    $("err").textContent = "± " + (e >= 1 ? e.toFixed(1) : e.toFixed(2)) + " %";
    $("errText").textContent = time.m === 1 ? "Chance hides everything smaller than this." : time.m === 60 ? "About as wide as the change itself." : "Now a change of 1 % would show, once air pressure is corrected.";
  }
  turns.forEach((b, i) => {
    b.addEventListener("click", () => pick(b));
    b.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); const n = turns[(i + d + 3) % 3]; n.focus(); pick(n); } });
  });
  const waver = (x, t) => { const s = Math.sin(x * 0.0131 + t * 0.5) + 0.9 * Math.sin(x * 0.0307 - t * 0.37 + 2) + 0.75 * Math.sin(x * 0.0619 + t * 0.71 + 5) + 0.5 * Math.sin(x * 0.121 - t * 0.9); return 1.5 * Math.tanh((s / 1.13) / 1.5); };

  // ---------- the map
  const spot = (la, lo) => map && [map.x + (lo + 118) * map.k, map.y + (33.5 - la) * map.k];
  let map = null, loose = null, stitches = [];
  function drawMap() {
    const s = $("network"), phone = W <= 760;
    const k = phone ? Math.min((W * 0.94) / 84, (H * 0.7) / 90) : (H * 0.77) / 90;
    const left = s.offsetLeft + (phone ? W * 0.06 : W * 0.085), top = H * 0.2;
    map = { x: left, y: top, k };
    stitches = [];
    const L = window.LATAM, a = k * 0.42;
    for (let i = 0; i < L.length; i += 2) { const [x, y] = spot(L[i] / 10, L[i + 1] / 10); stitches.push([x - a, y - a, x, y, x + a, y + a], [x + a, y - a, x, y, x - a, y + a]); }
    const q = spot(-0.2, -78.4), l = $("quito").style;
    l.right = "calc(100% - " + (q[0] - s.offsetLeft - 20) + "px)"; l.top = q[1] - 14 + "px";
  }
  function tieAt(x, y) {
    const L = window.LATAM; let best = null, bd = 1e9;
    for (let i = 0; i < L.length; i += 2) { const [a, b] = spot(L[i] / 10, L[i + 1] / 10), d = Math.hypot(a - x, b - y); if (d < bd) { bd = d; best = [a, b]; } }
    if (bd > 34) return false;
    loose.end = best; loose.L = Math.hypot(best[0] - loose.x, best[1] - mainY(loose.x)) * 1.05;
    $("tieNote").innerHTML = "<b>There it hangs.</b> It lives only on this screen until you register it.";
    return true;
  }
  $("tie").addEventListener("click", () => { const L = window.LATAM, i = Math.floor(Math.random() * (L.length / 2)) * 2, [a, b] = spot(L[i] / 10, L[i + 1] / 10); tieAt(a, b); if (W <= 760) go($("network")); wake(); });

  // ---------- layout
  function layout() {
    W = innerWidth; H = view.clientHeight; DPR = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    total = sections.reduce((s, e) => s + e.offsetWidth, 0);
    $("scroller").style.height = total - W + H + "px";
    panels = sections.map((s) => ({ x: s.offsetLeft, w: s.offsetWidth, dye: DYE[s.dataset.dye] }));
    const o = (id) => $(id).offsetLeft, w = W, phone = W <= 760, top = phone ? 92 : 108;
    const lis = [...document.querySelectorAll(".f li")], fl = $("join").offsetLeft, ol = document.querySelector(".f ol");
    bigKnots = lis.map((l) => fl + ol.offsetLeft + l.offsetLeft + 30);
    const low = ol.offsetTop - 52;
    keys = [[-80, top - 26], [w * 0.3, top + 16], [w * 0.62, top], [w * 0.92, top + 14], [o("read") + 10, top - 14], [o("read") + w * 0.58, top + 12], [o("how"), top + 4], [o("how") + w * 0.5, top + 38], [o("time"), top - 10], [o("time") + w * 0.6, top - 16], [o("network"), top - 10], [o("network") + w * 0.45, top + 4], [phone ? fl + w * 0.8 : fl - 60, top + 10], [bigKnots[0] - 40, low], [bigKnots[1], low + 6], [bigKnots[2], low - 2], [bigKnots[3] + 80, low]];
    endX = bigKnots[3] + (phone ? 250 : 210);
    mu = new Float32Array(Math.ceil((total + 200) / STEP)); mv = new Float32Array(mu.length);

    const old = minutes.map((c) => c.count), tied = loose && loose.end;
    cords.length = 0; minutes = [];
    const N = phone ? 15 : 18, span = phone ? 1.82 : 0.94;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), x = w * (0.035 + u * span), rel = x / w;
      let L = phone ? (rel < 1.02 ? H * 0.21 : H * 0.58) : rel < 0.655 ? H * 0.205 + (i % 3) * 9 : rel < 0.8 ? H * 0.74 - (i % 2) * 34 : H * 0.55 - (N - i) * 7;
      if (i === N - 1) L = phone ? H * 0.58 : H * 0.55;
      const c = hang({ x, L, r: clamp(L / 74, 2.6, 6.6), a: [WOOL, GOLD, WOOL, BLUE, GOLD][i % 5], b: [WOOL, GOLD, GOLD, BLUE, WOOL][i % 5], count: old[i] !== undefined ? old[i] : P.minute(), n: L > 250 ? 16 : 9 });
      minutes.push(c);
    }
    minutes[N - 1].count = feed.n;
    big = hang({ x: o("read") + w * (phone ? 1.28 : 0.585), L: H * 0.8, r: phone ? 11 : H / 49, a: DEEP, b: RED, count: showN, n: 22, big: true });
    PLACES.forEach((p, i) => ($("d" + (2 - i)).style.top = rest(big.x) + big.L * p + "px"));
    document.querySelectorAll(".tags article").forEach((a) => { for (const f of [0.12, 0.88]) { const x = o("how") + a.offsetLeft + a.offsetWidth * f; hang({ x, L: a.offsetTop + 16 - rest(x), r: 5.5, a: GOLD, b: WOOL, n: 5, end: [x, a.offsetTop + 16], tag: true }); } });
    chain = hang({ x: o("how") + w * (phone ? 3.17 : 0.955), L: H * 0.66, r: 8, a: WOOL, b: RED, count: tally, n: 16 });
    drawMap();
    const q = spot(-0.2, -78.4);
    hang({ x: q[0] + 6, L: q[1] - rest(q[0]) + 4, r: 5.5, a: WOOL, b: WOOL, n: 10, end: q, pin: true });
    const lx = map.x + 84 * map.k + (phone ? -24 : 26);
    loose = hang({ x: lx, L: H * 0.5, r: 6.5, a: RED, b: WOOL, n: 18, loose: true });
    if (tied) tieAt(...spot(-15, -60));
    const y0 = H * 0.765; document.querySelector(".band").style.top = y0 + 24 + "px";
    document.querySelector(".band").style.bottom = "auto";
    X = clamp(scrollY, 0, total - W);
    for (let i = 0; i < 160; i++) cords.forEach((c) => sway(c, 0.016, 0));
  }

  // ---------- drawing
  let yarn = null;
  try { yarn = window.Yarn(canvas); } catch (err) { console.error(err); }
  if (!yarn) document.body.classList.add("nogl");
  let last = 0, running = false, awake = 0, prev = 0;
  function wake() { awake = performance.now() + 700; if (!running && W && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); } }

  function drawTime(t) {
    const s = $("time"), a = Math.max(s.offsetLeft, X - 40), b = Math.min(s.offsetLeft + s.offsetWidth, X + W + 40);
    if (b <= a) return;
    const y0 = H * 0.765, grow = clamp(time.log / Math.log(720), 0, 1), err = P.error(Math.exp(time.log)) * 1200, r = lerp(2.4, 9.5, Math.pow(grow, 0.8)), lim = s.offsetLeft;
    // The stitches that mark a change of one per cent.
    for (const side of [-1, 1]) for (let x = Math.ceil(a / 26) * 26; x < b - 14; x += 26) yarn.cord([x, y0 + side * 12, x + 7, y0 + side * 12, x + 14, y0 + side * 12], WOOL, WOOL, () => [1.6, 0]);
    const join = lim + W * 0.24;
    if (grow > 0.03) for (let k = 0; k < 9; k++) {
      const pts = [], spread = (k - 4) * 17;
      for (let x = Math.max(lim - 4, a); x < Math.min(join, b); x += 7) { const u = clamp((x - lim) / (join - lim), 0, 1), e = 1 - u * u * (3 - 2 * u); pts.push(x, y0 + spread * e * grow + waver(x + k * 900, t) * 16 * e); }
      yarn.cord(pts, k % 3 ? WOOL : GOLD, WOOL, () => [2.3, 0]);
    }
    const pts = []; const from = grow > 0.03 ? Math.max(a, lerp(lim, join - 30, clamp(grow * 3, 0, 1))) : a;
    for (let x = Math.floor(from / 6) * 6; x < b; x += 6) if (x >= lim - 6) pts.push(x, y0 + waver(x, t) * err * clamp((x - lim) / (W * 0.62), 0.12, 1));
    yarn.cord(pts, WOOL, GOLD, () => [r, 0], null, "x");
  }

  function frame(now) {
    if (document.hidden) { running = false; return; }
    const dt = Math.min((now - last) / 1000, 0.05), t = still ? 0 : now / 1000; last = now;
    const to = clamp(scrollY, 0, total - W);
    X = still || Math.abs(to - X) < 0.3 ? to : lerp(X, to, 1 - Math.exp(-dt * 13));
    track.style.transform = "translate3d(" + -X + "px,0,0)";
    const moved = clamp(X - prev, -60, 60); prev = X;

    // waves on the main cord
    for (let k = 0; k < 2; k++) {
      for (let i = 1; i < mu.length - 1; i++) mv[i] = (mv[i] + (mu[i - 1] + mu[i + 1] - 2 * mu[i]) * 0.3 - mu[i] * 0.004) * 0.984;
      for (let i = 1; i < mu.length - 1; i++) mu[i] += mv[i];
    }
    runPulse(dt);
    time.log = still ? time.log : lerp(time.log, Math.log(time.m), 1 - Math.exp(-dt * 3.4));
    pump(now);

    const seen = cords.filter((c) => c.x > X - 260 && c.x < X + W + 260 || c === mouse.cord);
    for (const c of seen) {
      if (!still && moved) for (let i = 1; i < c.n; i++) c.p[i * 2] -= moved * 0.02 * (i / c.n);
      sway(c, dt, t); if (!still || c.grab > 0) sway(c, dt, t);
    }
    mouse.vx *= 0.7; mouse.vy *= 0.7;

    if (yarn) {
      yarn.begin();
      drawTime(t);
      if (X + W > map.x && X < map.x + 84 * map.k) { const w = Math.max(1, map.k * 0.19), f = () => [w, 0]; for (let i = 0; i < stitches.length; i++) yarn.cord(stitches[i], i % 2 ? BLUE : DEEP, DEEP, f); }
      for (const c of seen) {
        const ks = c.count === null ? (c.loose || c.pin ? [[c.L - c.r * 2.2, c.r * 1.5, 1.05, 0]] : []) : knots(c.count, c.L, c.r);
        yarn.cord(curve(c.p, c.n, c.big ? 3.2 : 2.6), c.a, c.b, shaper(ks, c.r, c.L));
      }
      // main cord, with the big knots of the last panel
      const pts = []; const drooped = X + W + 60 > endX; const x0 = Math.floor((X - 60) / 6) * 6, x1 = Math.min(X + W + 60, endX);
      for (let x = x0; x <= x1; x += 6) pts.push(x, mainY(Math.max(x, 0)));
      if (x1 === endX && X + W + 60 > endX) { const y = pts[pts.length - 1]; for (let k = 1; k < 26; k++) { const a = k / 25; pts.push(endX + 46 * Math.sin(a * 1.5), y + a * a * 120); } }
      if (pts.length > 4) yarn.cord(pts, WOOL, RED, (s, f) => {
        let R = W <= 760 ? 8.5 : 11, c = 0;
        if (f > 0.9 && drooped) R *= Math.sqrt(clamp((1.002 - f) * pts.length / 5, 0.03, 1));
        for (const k of bigKnots) { const d = Math.abs(s - k); if (d < 34) { R *= 1 + 1.35 * Math.sqrt(1 - Math.pow(d / 34, 2.4)); c = 1; } }
        return [R, c];
      }, glow, "x");
      // each hanging cord loops once over the main one
      for (const c of seen) {
        const y = mainY(c.x), k = (W <= 760 ? 8.5 : 11) + 5, w = Math.max(c.r * 1.05, 4.4);
        for (const side of [-0.95, 0.95]) {
          const p = []; for (let i = 0; i <= 8; i++) { const u = i / 4 - 1; p.push(c.x + side * w * (1 + 0.25 * (1 - u * u)), y + u * k); }
          yarn.cord(p, c.a, c.b, (s, f) => [w * Math.sqrt(Math.max(0.03, 1 - Math.pow(Math.abs(2 * f - 1), 5))), 0]);
        }
      }
      yarn.end(X, DPR, panels);
    }
    const mid = panels.filter((p) => p.x < X + W * 0.12).length - 1;
    bar.classList.toggle("dark", sections[mid].dataset.dye === "gold");
    if (still && now > awake && !pulse) { running = false; return; }
    requestAnimationFrame(frame);
  }

  // ---------- touching the cords
  const near = (x, y, max) => {
    let best = null, bd = max * max;
    for (const c of cords) { if (c.tag || c.pin || Math.abs(c.x - x) > c.L + 60) continue; for (let i = 1; i < c.n; i++) { const d = (c.p[i * 2] - x) ** 2 + (c.p[i * 2 + 1] - y) ** 2; if (d < bd || (c.loose && d < 4900)) { bd = d; best = [c, i]; if (c.loose) return best; } } }
    return best;
  };
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left + X, e.clientY - r.top]; };
  // A finger that lands on a cord moves the cord; anywhere else it moves the page.
  canvas.addEventListener("touchstart", (e) => { const [x, y] = at(e.touches[0]); if (near(x, y, 44)) e.preventDefault(); }, { passive: false });
  canvas.addEventListener("pointerdown", (e) => {
    const [x, y] = at(e), hit = near(x, y, e.pointerType === "touch" ? 44 : 30);
    mouse.x = x; mouse.y = y; mouse.down = true;
    if (hit) { mouse.cord = hit[0]; hit[0].grab = hit[0].loose ? hit[0].n - 1 : hit[1]; if (hit[0].loose) hit[0].end = null; canvas.setPointerCapture(e.pointerId); }
    else if (Math.abs(y - mainY(x)) < 26) pull(x, 7);
    wake();
  });
  canvas.addEventListener("pointermove", (e) => {
    const [x, y] = at(e);
    mouse.vx = x - mouse.x; mouse.vy = y - mouse.y; mouse.x = x; mouse.y = y;
    const c = mouse.cord;
    if (c) { const d = Math.hypot(x - c.x, y - mainY(c.x)); if (c.loose) c.L = Math.max(H * 0.5, d * 1.06); else if (d > c.L * 0.96) { const k = (c.L * 0.96) / d; mouse.x = c.x + (x - c.x) * k; mouse.y = mainY(c.x) + (y - mainY(c.x)) * k; } }
    else if (!mouse.down && Math.abs(y - mainY(x)) < 16 && Math.abs(mouse.vy) > 2) pull(x, clamp(mouse.vy, -12, 12) * 0.5);
    const h = c ? [c, 1] : near(x, y, 24), tip = $("tip");
    canvas.style.cursor = c ? "grabbing" : h ? "grab" : "default";
    if (h && minutes.includes(h[0])) { const live = h[0] === minutes[minutes.length - 1]; tip.hidden = false; tip.textContent = h[0].count + (live ? " so far" : " particles"); tip.style.transform = "translate(" + Math.min(x + 18, X + W - 150) + "px," + (y - 46) + "px)"; } else tip.hidden = true;
    wake();
  });
  const drop = () => {
    const c = mouse.cord; mouse.down = false; mouse.cord = null;
    if (!c) return;
    c.grab = -1;
    if (c.loose && !tieAt(mouse.x, mouse.y)) { c.L = H * 0.5; $("tieNote").innerHTML = "<b>Tie it on the land.</b> Take the red cord again and drop its end on the map."; }
    else if (!c.loose) pull(c.x, -5);
    wake();
  };
  canvas.addEventListener("pointerup", drop);
  canvas.addEventListener("pointercancel", drop);
  canvas.addEventListener("pointerleave", () => { if (!mouse.cord) { mouse.x = mouse.y = -1e4; $("tip").hidden = true; } });

  addEventListener("scroll", wake, { passive: true });
  let sizing; addEventListener("resize", () => { clearTimeout(sizing); sizing = setTimeout(() => { if (W) { layout(); wake(); } }, 120); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });
  document.addEventListener("click", wake); document.addEventListener("input", wake);

  document.fonts.load("20px Caprasimo").catch(() => {}).then(() => { layout(); read(144); pick(turns[0]); $("now").textContent = feed.n; wake(); document.documentElement.dataset.ready = "1"; });
})();
