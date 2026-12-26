(function () {
  "use strict";
  const P = window.Physics;
  const $ = (id) => document.getElementById(id);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const phone = () => innerWidth <= 760;

  // ---------- links that exist only in the full site
  let toastTimer;
  function toast(text) {
    $("toast").textContent = text;
    $("toast").classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("on"), 2600);
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-site]");
    if (!a) return;
    e.preventDefault();
    toast("“" + a.textContent + "” opens in the full site. This is a design prototype.");
  });

  // ---------- what is printed on the table
  const SPAN = 13;
  const PX = 2048;
  const K = PX / (2 * SPAN);
  const INK = "#160f2e";
  function sheet(draw, size) {
    const c = document.createElement("canvas");
    c.width = c.height = size || PX;
    const g = c.getContext("2d");
    const paint = () => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      const s = c.width / PX;
      g.setTransform(K * s, 0, 0, K * s, c.width / 2, c.width / 2);
      draw(g);
    };
    paint();
    return { c, paint };
  }
  function grid(g, r, step) {
    g.strokeStyle = "rgba(22,15,46,.22)";
    g.lineWidth = 0.025;
    g.beginPath();
    for (let i = -r; i <= r; i += step) { g.moveTo(i, -r); g.lineTo(i, r); g.moveTo(-r, i); g.lineTo(r, i); }
    g.stroke();
  }
  const print = {
    word: (g) => {
      g.fillStyle = INK;
      g.textAlign = "center";
      g.textBaseline = "alphabetic";
      g.font = "900 7.1px Unbounded";
      g.letterSpacing = "-0.45px";
      g.fillText("MUON", -0.2, -1.1);
      g.fillText("HUB", -0.2, 5.1);
    },
    ruler: (g) => {
      grid(g, 7, 1);
      g.strokeStyle = INK; g.lineWidth = 0.07;
      for (const r of [4, 5.4, 6.8]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
      g.fillStyle = INK; g.font = "800 .8px Unbounded"; g.textAlign = "left";
      g.fillText("5 × 5 cm", -2.45, 3.65);
      g.lineWidth = 0.09; g.beginPath(); g.moveTo(-7.4, 0); g.lineTo(7.4, 0); g.moveTo(0, -7.4); g.lineTo(0, 7.4); g.stroke();
    },
    plain: (g) => {
      grid(g, 6, 1);
      g.fillStyle = INK;
      for (let i = -6; i <= 6; i += 3) for (let j = -6; j <= 6; j += 3) { g.beginPath(); g.arc(i, j, 0.12, 0, 7); g.fill(); }
    },
    map: (g) => {
      const L = window.LATAM;
      g.fillStyle = INK;
      for (let i = 0; i < L.length; i += 2) {
        const [x, z] = place(L[i] / 10, L[i + 1] / 10);
        g.beginPath(); g.arc(x, z, 0.135, 0, 7); g.fill();
      }
      const [qx, qz] = place(-0.2, -78.4);
      g.strokeStyle = "#ff3c00"; g.lineWidth = 0.09;
      for (const r of [0.9, 1.35]) { g.beginPath(); g.arc(qx, qz, r, 0, 7); g.stroke(); }
      g.fillStyle = INK; g.font = "800 .72px Unbounded"; g.textAlign = "right";
      g.fillText("USFQ, Quito", qx - 1.6, qz + 0.25);
      g.strokeStyle = "rgba(22,15,46,.35)"; g.lineWidth = 0.035; g.setLineDash([0.25, 0.2]);
      const [, ez] = place(0, 0); g.beginPath(); g.moveTo(-12, ez); g.lineTo(12, ez); g.stroke(); g.setLineDash([]);
      g.font = "600 .5px Rethink"; g.textAlign = "right"; g.fillText("Equator", 11.8, ez - 0.2);
    },
  };
  function place(lat, lng) { return [(lng + 74) * 0.262, (-lat - 13) * 0.262]; }

  // ---------- the simulated day under the sheets
  const day = (() => {
    const n = 96, raw = [], live = [], press = [], phase = 1.1;
    for (let i = 0; i < n; i++) {
      const h = i / 4;
      const p = 1.5 * Math.cos((2 * Math.PI * (h - 10)) / 12) + 0.5 * Math.cos((2 * Math.PI * (h - 5)) / 24 + phase);
      const truth = 144 * Math.exp((-0.2 / 100) * p);
      const seen = truth / (1 + (truth / 60) * 0.05);
      const c = seen * 15 + P.normal() * Math.sqrt(seen * 15);
      raw.push(c / 15); live.push(1 - (c / 900) * 0.05); press.push(p);
    }
    return { raw, live, press };
  })();
  const on = [false, false, false];
  let shown = day.raw.slice(), target = day.raw.slice();
  function view() {
    let v = day.raw.map((r, i) => (on[0] ? r / day.live[i] : r));
    if (on[2]) v = v.map((r, i) => r * Math.exp((0.2 / 100) * day.press[i]));
    if (on[1]) v = v.map((_, i) => { const a = i - (i % 4); return (v[a] + v[a + 1] + v[a + 2] + v[a + 3]) / 4; });
    return v;
  }
  function chart(g) {
    const X = (i) => -10.4 + (i / 95) * 20.8;
    const Y = (v) => 3.6 - ((v - 115) / 40) * 9;
    g.textBaseline = "middle"; g.font = "700 .62px Rethink"; g.fillStyle = INK; g.textAlign = "left";
    for (let v = 120; v <= 150; v += 10) {
      g.strokeStyle = "rgba(22,15,46,.25)"; g.lineWidth = 0.03; g.beginPath(); g.moveTo(-10.4, Y(v)); g.lineTo(10.4, Y(v)); g.stroke();
      g.fillText(String(v), -11.9, Y(v));
    }
    g.textAlign = "center";
    for (let h = 0; h <= 24; h += 6) g.fillText(h + " h", -10.4 + (h / 24) * 20.8, 4.6);
    g.textAlign = "left"; g.font = "800 .78px Unbounded";
    g.fillText("Counts per minute, one day", -10.4, -6.3);
    const any = on.some(Boolean);
    g.fillStyle = any ? "rgba(22,15,46,.55)" : INK;
    day.raw.forEach((v, i) => { g.beginPath(); g.arc(X(i), Y(v), 0.13, 0, 7); g.fill(); });
    if (any) {
      g.strokeStyle = INK; g.lineWidth = 0.26; g.lineJoin = "round"; g.beginPath();
      shown.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v))));
      g.stroke();
    }
    g.font = "700 .62px Rethink"; g.fillStyle = INK;
    g.fillText("●  raw record", 1.6, 5.8);
    if (any) g.fillText("▬  your view", 6.6, 5.8);
  }

  // ---------- blocks
  const ORANGE = [1.0, 0.36, 0.05], LEMON = [0.88, 0.99, 0.06], VIOLET = [0.38, 0.28, 1.0], GREY = [0.3, 0.3, 0.35];
  const boxes = Array.from({ length: 7 }, () => ({ on: false, kind: 1, c: [0, 20, 0], h: [2.5, 0.5, 2.5], col: ORANGE.slice(), yaw: 0, glow: 0, to: null }));
  const S = { angle: 30, gap: 4, lead: false, mine: null, yaw: 0, pitch: 0 };
  const Q = place(-0.2, -78.4);

  const b = (c, h, col, yaw, kind) => ({ c, h, col, yaw: yaw || 0, kind: kind || 1 });
  const scenes = {
    hero: () => ({
      tex: "word", cam: [0.2, 0.86, 24, 0, 1.6, 0], fov: 2.5, shift: phone() ? [0, 0.36] : [0.3, 0.17],
      boxes: [b([0.3, 0.9, 1.5], [2.7, 0.52, 2.7], VIOLET, 0.22), b([1.0, 2.7, 1.1], [2.7, 0.52, 2.7], ORANGE, -0.16), b([0.6, 4.5, 1.4], [2.7, 0.52, 2.7], LEMON, 0.34)],
    }),
    flash: () => ({
      tex: "ruler", cam: [-0.35, 0.42, 19, 0, 1.9, 0], fov: 2.6, shift: phone() ? [0, 0.5] : [-0.36, 0],
      boxes: [b([0, 2.4, 0], [2.5, 0.5, 2.5], LEMON, 0)],
    }),
    live: () => ({
      tex: "plain", cam: [0.7, 0.62, 19, 0, 0.6, 0], fov: 2.6, shift: phone() ? [0, 0.68] : [0.4, 0],
      boxes: [b([0, 0.52, 0], [2.5, 0.5, 2.5], ORANGE, 0)],
    }),
    pair: () => ({
      tex: "ruler", cam: [-0.5, 0.3, 28, 0, 5.4, 0], fov: 2.6, shift: phone() ? [0, 0.62] : [-0.36, 0.02],
      boxes: [b([0, 1.4, 0], [2.5, 0.5, 2.5], ORANGE, 0), b([0, 1.4 + S.gap, 0], [2.5, 0.5, 2.5], LEMON, 0), null,
        S.lead ? b([0, 1.4 + S.gap / 2, 0], [2.9, 0.26, 2.9], GREY, 0, 2) : null],
    }),
    sheets: () => ({
      tex: "chart", cam: [0.16, 0.98, 31, 0, 0, -0.6], fov: 2.6, shift: phone() ? [0, 0.52] : [0.36, 0],
      boxes: [on[1] ? b([0.9, 0.62, -0.7], [9.4, 0.07, 4.1], [1, 0.6, 0.34], -0.05) : b([24, 1.6, 2], [9.4, 0.07, 4.1], [1, 0.6, 0.34], -0.5),
        on[0] ? b([-0.6, 0.34, -1.5], [9.4, 0.07, 4.1], [0.94, 1, 0.42], 0.06) : b([20, 1, -16], [9.4, 0.07, 4.1], [0.94, 1, 0.42], 0.7),
        on[2] ? b([0.2, 0.92, -0.2], [9.4, 0.07, 4.1], [0.74, 0.68, 1], 0.02) : b([22, 2, 14], [9.4, 0.07, 4.1], [0.74, 0.68, 1], 0.4)],
    }),
    map: () => ({
      tex: "map", cam: [-0.2, 0.86, 31, 0, 0, 0], fov: 2.6, shift: phone() ? [0, 0.5] : [-0.34, 0],
      boxes: [b([Q[0], 0.46, Q[1]], [0.55, 0.45, 0.55], ORANGE, 0.4), S.mine ? b([S.mine[0], 0.46, S.mine[1]], [0.55, 0.45, 0.55], LEMON, -0.3) : null],
    }),
    join: () => ({
      tex: "map", cam: [0.3, 0.7, 26, 0, 0, 0], fov: 2.6, shift: [0, 0],
      boxes: [b([Q[0], 0.46, Q[1]], [0.55, 0.45, 0.55], ORANGE, 0.4), S.mine ? b([S.mine[0], 0.46, S.mine[1]], [0.55, 0.45, 0.55], LEMON, -0.3) : null],
    }),
  };
  let scene = "hero";
  const cam = { v: null, fov: 2.5, shift: [0, 0] };

  function aim(first) {
    const t = scenes[scene]();
    for (let i = 0; i < boxes.length; i++) {
      const to = t.boxes[i], x = boxes[i];
      if (!to) { x.to = null; if (first) x.on = false; continue; }
      if (!x.on || first) {
        x.on = true;
        x.c = first ? to.c.slice() : [to.c[0], to.c[1] + 9, to.c[2]];
        x.h = to.h.slice(); x.yaw = first ? to.yaw : to.yaw + 1.4; x.col = to.col.slice();
      }
      x.kind = to.kind; x.to = to;
    }
    if (first) { cam.v = t.cam.slice(); cam.fov = t.fov; cam.shift = t.shift.slice(); }
    return t;
  }

  // ---------- particles in the scene
  const tracks = [];
  const local = (x, p) => {
    const c = Math.cos(x.yaw), s = Math.sin(x.yaw);
    return [c * p[0] - s * p[2], p[1], s * p[0] + c * p[2]];
  };
  function cross(x, o, d) {
    const lo = local(x, [o[0] - x.c[0], o[1] - x.c[1], o[2] - x.c[2]]), ld = local(x, d);
    let t0 = -1e9, t1 = 1e9;
    for (let i = 0; i < 3; i++) {
      const v = Math.abs(ld[i]) < 1e-6 ? 1e-6 : ld[i];
      const a = (-x.h[i] - lo[i]) / v, z = (x.h[i] - lo[i]) / v;
      t0 = Math.max(t0, Math.min(a, z)); t1 = Math.min(t1, Math.max(a, z));
    }
    return t1 > t0 && t1 > 0 ? [t0, t1] : null;
  }
  // Sends a particle through point p along d. Returns which blocks it crosses.
  function send(p, d, force, slow) {
    const up = Math.min(9 / Math.max(-d[1], 0.25), 14);
    const a = [p[0] - d[0] * up, p[1] - d[1] * up, p[2] - d[2] * up];
    let len = a[1] / Math.max(-d[1], 0.05);
    const hits = [];
    let stop = false;
    boxes.map((x, i) => ({ i, x, t: x.on && x.to ? cross(x, a, d) : null })).filter((h) => h.t).sort((m, n) => m.t[0] - n.t[0]).forEach((h) => {
      if (stop) return;
      if (h.x.kind === 2) { if (force === "stop") { stop = true; len = h.t[0]; } return; }
      hits.push({ i: h.i, at: h.t[0], path: h.t[1] - h.t[0] });
    });
    len = Math.min(len, 40);
    const tr = { a, b: [a[0] + d[0] * len, a[1] + d[1] * len, a[2] + d[2] * len], len, hits, head: still ? 1 : 0, i: 1, speed: slow || 46, power: slow ? 1 : 0.62, done: 0 };
    if (tracks.length >= 5) tracks.shift();
    tracks.push(tr);
    if (still) { hits.forEach((h) => (boxes[h.i].glow = 0.8)); wake(); }
    return hits;
  }

  // ---------- section: one flash
  const scope = $("scope").getContext("2d");
  let pulse = { amp: 0, t: 1 };
  function drawScope() {
    const g = scope, W = 640, H = 220;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = "rgba(22,15,46,.18)"; g.lineWidth = 2; g.beginPath();
    for (let y = 30; y <= 190; y += 40) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    const end = pulse.t * W, A = pulse.amp * 44;
    const f = (x) => { const u = (x - 90) / 60; return u < 0 ? 0 : A * 1.6 * (1 - Math.exp(-u * 5)) * Math.exp(-u / 2.2); };
    if (pulse.amp > 0) {
      const gr = g.createLinearGradient(0, 30, 0, 190); gr.addColorStop(0, "rgba(69,36,255,.75)"); gr.addColorStop(1, "rgba(69,36,255,.06)");
      g.beginPath(); g.moveTo(0, 190); for (let x = 0; x <= end; x += 3) g.lineTo(x, 190 - f(x)); g.lineTo(end, 190); g.fillStyle = gr; g.fill();
    }
    g.strokeStyle = "#4524ff"; g.lineWidth = 6; g.lineJoin = "round"; g.beginPath(); g.moveTo(0, 190);
    for (let x = 0; x <= end; x += 3) g.lineTo(x, 190 - f(x));
    g.stroke();
  }
  function readAngle() {
    S.angle = +$("tilt").value;
    const p = 1 / Math.cos((S.angle * Math.PI) / 180);
    $("tiltOut").textContent = S.angle + "°";
    $("path").textContent = p.toFixed(2) + " cm";
    $("energy").textContent = (2 * p).toFixed(1) + " MeV";
    return p;
  }
  function fire() {
    const p = readAngle(), a = (S.angle * Math.PI) / 180;
    send([0, boxes[0].c[1], 0], [Math.sin(a), -Math.cos(a), 0], null, 15);
    pulse = { amp: p, t: still ? 1 : 0, wait: still ? 0 : 0.62 };
    drawScope(); wake();
  }
  $("tilt").addEventListener("input", readAngle);
  $("tilt").addEventListener("change", fire);
  $("fire").addEventListener("click", fire);

  // ---------- section: live (simulated until the real feed is connected here)
  const feed = { times: [], start: performance.now() - 23000, next: performance.now() };
  for (let t = -60; t < 0; t += P.wait(P.RATE)) feed.times.push(performance.now() + t * 1000);
  const bars = $("bars").getContext("2d");
  function drawBars(now) {
    const g = bars, W = 720, H = 150, n = 60, bin = new Array(n).fill(0);
    feed.times.forEach((t) => { const k = Math.floor((now - t) / 1000); if (k >= 0 && k < n) bin[n - 1 - k]++; });
    g.clearRect(0, 0, W, H);
    bin.forEach((v, i) => {
      g.fillStyle = i === n - 1 ? "#4524ff" : i > n - 12 ? "#ff560a" : "#ff8a3d";
      if (!v) { g.fillStyle = "rgba(22,15,46,.18)"; g.fillRect(i * 12, H - 4, 9, 4); return; }
      for (let j = 0; j < v; j++) g.fillRect(i * 12, H - 15 - j * 15, 9, 12);
    });
  }
  function onCount(t, fresh) {
    feed.times.push(t);
    while (feed.times[0] < t - 61000) feed.times.shift();
    if (fresh && !still && camera && (scene === "live" || scene === "hero")) {
      const top = scene === "hero" ? boxes[2] : boxes[0];
      if (top.to) send([top.c[0] + (Math.random() - 0.5) * 2 * top.h[0] * 0.9, top.c[1], top.c[2] + (Math.random() - 0.5) * 2 * top.h[2] * 0.9], P.direction());
    }
  }
  // Every arrival has its own time, so a slow or hidden page never leaves a false zero.
  function pump(now) {
    const skip = Math.floor((now - feed.next) / 60000) - 20;
    if (skip > 0) { feed.next += skip * 60000; feed.start += skip * 60000; }
    while (feed.next <= now) {
      onCount(feed.next, now - feed.next < 300);
      feed.next += P.wait(P.RATE) * 1000;
    }
  }
  setInterval(() => { const n = performance.now(); pump(n); if (still && scene === "live") live(n); }, 250);
  function live(now) {
    while (now - feed.start >= 60000) feed.start += 60000;
    $("count").textContent = feed.times.filter((t) => t >= feed.start).length;
    $("secs").textContent = Math.floor((now - feed.start) / 1000);
    drawBars(now);
  }

  // ---------- section: two pieces
  const tally = $("tally");
  for (let i = 0; i < 100; i++) tally.appendChild(document.createElement("i"));
  let volley = null;
  function expected() {
    S.gap = +$("gap").value;
    $("gapOut").textContent = S.gap + " cm";
    aim();
    const s = Math.round(P.shared(S.gap, 20000) * 100);
    if (!volley) $("pairOut").innerHTML = "At this distance, about <b>" + s + " of every 100</b> particles that cross the upper piece point at the lower one too.";
  }
  $("gap").addEventListener("input", () => { clearVolley(); expected(); wake(); });
  $("lead").addEventListener("change", (e) => {
    S.lead = e.target.checked;
    $("leadNote").textContent = S.lead ? "Lead stops electrons. What crosses it and flashes both pieces is almost always a muon." : "Without lead, any charged particle can cross both.";
    clearVolley(); aim(); expected(); wake();
  });
  function clearVolley() { volley = null; [...tally.children].forEach((c) => (c.className = "")); }
  $("hundred").addEventListener("click", () => { clearVolley(); volley = { n: 0, two: 0, stop: 0, next: 0 }; $("pairOut").textContent = "Counting…"; wake(); });
  function shoot(visible) {
    const x = Math.random() * 5 - 2.5, z = Math.random() * 5 - 2.5, d = P.direction();
    const top = boxes[1], k = S.gap / -d[1];
    const inside = Math.abs(x + d[0] * k) < 2.5 && Math.abs(z + d[2] * k) < 2.5;
    // The share of electrons is illustrative: it depends on the place.
    const stopped = S.lead && inside && Math.random() < 0.25;
    if (visible) send([x, top.c[1], z], d, stopped ? "stop" : null);
    const c = tally.children[volley.n++];
    c.className = stopped ? "stop" : inside ? "two" : "one";
    if (stopped) volley.stop++; else if (inside) volley.two++;
    if (volley.n === 100) {
      $("pairOut").innerHTML = "Simulated. <b>" + volley.two + " flashed both</b>, in violet. The rest flashed only the upper one" + (volley.stop ? ", and lead stopped " + volley.stop + " of them (illustrative share)." : ".");
      volley = null;
    }
  }

  // ---------- section: sheets
  const says = ["This is the raw record, untouched. Lay a sheet over it.", "Your view", " The raw record underneath did not change."];
  function sheetText() {
    const v = view(), m = v.reduce((x, y) => x + y, 0) / v.length;
    $("sheetOut").innerHTML = on.some(Boolean) ? "Your view averages <b>" + m.toFixed(0) + " a minute</b>. The raw record underneath stays at " + (day.raw.reduce((x, y) => x + y, 0) / 96).toFixed(0) + "." : says[0];
  }
  document.querySelectorAll("[data-sheet]").forEach((el) => el.addEventListener("click", () => {
    const i = +el.dataset.sheet;
    if (!on.some(Boolean)) shown = day.raw.slice();
    on[i] = !on[i];
    el.setAttribute("aria-pressed", on[i]);
    target = view(); morph = 1; if (still) shown = target.slice();
    aim(); sheetText(); wake();
  }));
  let morph = 0;

  // ---------- drawing loop
  const canvas = $("stage");
  let gl = null;
  try { gl = window.PlasticGL(canvas); } catch (err) { console.error(err); }
  if (!gl) $("fallback").hidden = false;
  const tex = {};
  let texNow = "word", texOld = "word", mix = 1;
  let scale = Math.min(devicePixelRatio || 1, 1.5), aa = 2, slow = 0, fast = 0;
  function size() {
    canvas.width = Math.round(canvas.clientWidth * scale);
    canvas.height = Math.round(canvas.clientHeight * scale);
    wake();
  }
  addEventListener("resize", () => { if (cam.v) { aim(); size(); } });

  let camera = null, lit = false;
  function look() {
    const [y0, p0, dist, tx, ty, tz] = cam.v;
    const yaw = y0 + S.yaw, pitch = clamp(p0 + S.pitch, 0.12, 1.45);
    const zoom = phone() ? (scene === "pair" ? 2.5 : scene === "live" ? 1.9 : 1.62) : 1 + Math.max(0, 1.75 - innerWidth / innerHeight) * 0.5;
    const cp = Math.cos(pitch), pos = [tx + dist * zoom * Math.sin(yaw) * cp, ty + dist * zoom * Math.sin(pitch), tz + dist * zoom * Math.cos(yaw) * cp];
    const f = [tx - pos[0], ty - pos[1], tz - pos[2]], l = Math.hypot(...f), fwd = f.map((v) => v / l);
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
    return { pos, fwd, right, up };
  }
  function ray(px, py) {
    const c = camera, a = innerWidth / canvas.clientHeight;
    const x = ((2 * px - canvas.clientWidth) / canvas.clientHeight) - cam.shift[0] * a;
    const y = (canvas.clientHeight - 2 * py) / canvas.clientHeight - cam.shift[1];
    const d = [0, 1, 2].map((i) => c.fwd[i] * cam.fov + c.right[i] * x + c.up[i] * y), l = Math.hypot(...d);
    return { o: c.pos, d: d.map((v) => v / l) };
  }

  let last = performance.now(), awake = 0, running = false;
  function wake() { awake = performance.now() + 900; if (cam.v && !running && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  let shownSecond = -1;
  function frame(now) {
    if (document.hidden) { running = false; return; }
    const dt = Math.min((now - last) / 1000, 0.05), gapMs = now - last;
    last = now;
    const e = still ? 1 : 1 - Math.exp(-dt * 4.2);
    const t = scenes[scene]();
    for (let i = 0; i < 6; i++) cam.v[i] = lerp(cam.v[i], t.cam[i], e);
    cam.fov = lerp(cam.fov, t.fov, e);
    cam.shift = [lerp(cam.shift[0], t.shift[0], e), lerp(cam.shift[1], t.shift[1], e)];
    if (!drag) { S.yaw *= Math.exp(-dt * 0.9); S.pitch *= Math.exp(-dt * 0.9); }

    boxes.forEach((x, i) => {
      if (!x.on) return;
      if (x.to) {
        const bob = still || scene !== "hero" ? 0 : Math.sin(now / 1400 + i * 1.7) * 0.13;
        for (let k = 0; k < 3; k++) { x.c[k] = lerp(x.c[k], x.to.c[k] + (k === 1 ? bob : 0), e); x.h[k] = lerp(x.h[k], x.to.h[k], e); x.col[k] = lerp(x.col[k], x.to.col[k], e); }
        x.yaw = lerp(x.yaw, x.to.yaw + (still || scene !== "hero" ? 0 : Math.sin(now / 2600 + i) * 0.07), e);
      } else {
        x.c[1] += dt * 16; if (x.c[1] > 14 || still) x.on = false;
      }
      x.glow *= Math.exp(-dt * 5.5);
      if (x.glow < 0.004) x.glow = 0;
    });

    for (let i = tracks.length - 1; i >= 0; i--) {
      const r = tracks[i], was = r.head * r.len;
      r.head = Math.min(1, r.head + (dt * r.speed) / r.len);
      const is = r.head * r.len;
      r.hits.forEach((h) => { if (was <= h.at && is > h.at) boxes[h.i].glow = Math.min(0.8, boxes[h.i].glow + r.power * (0.55 + 0.15 * h.path)); });
      if (r.head >= 1) { r.done += dt; r.i = Math.max(0, 1 - r.done * 1.6); }
      if (r.i <= 0) tracks.splice(i, 1);
    }

    pump(now);
    if (scene === "live") { const s = Math.floor(now / 120); if (s !== shownSecond) { shownSecond = s; live(now); } }
    if (volley && now > volley.next && boxes[1].to) { shoot(!still); if (volley) { volley.next = still ? 0 : now + 55; } }
    if (pulse.t < 1 && scene === "flash") { pulse.wait -= dt; if (pulse.wait <= 0) pulse.t = Math.min(1, pulse.t + dt * 1.3); drawScope(); }
    if (morph > 0 && gl) {
      morph = still ? 0 : Math.max(0, morph - dt * 1.3);
      shown = shown.map((v, i) => lerp(v, target[i], still || morph === 0 ? 1 : 1 - Math.exp(-dt * 7)));
      prints.chart.paint(); gl.update(tex.chart, prints.chart.c);
    }
    if (mix < 1) mix = still ? 1 : Math.min(1, mix + dt * 1.8);

    const covered = joinTop() < 0;
    if (gl && gl.ready() && !covered) {
      if (!lit) { lit = true; canvas.classList.add("lit"); }
      camera = look();
      gl.draw({ shift: cam.shift, cam: camera, fov: cam.fov, time: now / 1000, aa, span: SPAN, mix, boxes, tracks, texA: tex[texOld], texB: tex[texNow] });
      // Keep it smooth on slower graphics: first drop the second sample, then the resolution.
      if (gapMs > 24) slow++; else if (gapMs < 19) { fast++; slow = Math.max(0, slow - 1); }
      if (slow > 22) { slow = 0; if (aa > 1) aa = 1; else if (scale > 0.6) { scale = Math.max(0.6, scale * 0.8); size(); } }
    } else if (!camera) camera = look();
    if (still && now > awake && !volley && (lit || !gl)) { running = false; return; }
    requestAnimationFrame(frame);
  }
  const joinTop = () => $("join").getBoundingClientRect().top + 80;
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });

  // ---------- which section is on stage
  const parts = [...document.querySelectorAll("[data-scene]")];
  function choose() {
    if (!cam.v) return;
    const mid = innerHeight * 0.55;
    let best = parts[0];
    for (const p of parts) if (p.getBoundingClientRect().top < mid) best = p;
    if (best.dataset.scene !== scene) {
      scene = best.dataset.scene;
      tracks.length = 0; S.yaw = S.pitch = 0;
      const t = aim();
      if (t.tex !== texNow) { texOld = texNow; texNow = t.tex; mix = 0; }
      if (scene === "flash" && !pulse.amp) setTimeout(() => scene === "flash" && fire(), still ? 0 : 1100);
      if (scene === "pair") expected();
      if (scene === "live") live(performance.now());
    }
    wake();
  }
  addEventListener("scroll", choose, { passive: true });

  // ---------- pointer: press to send, drag to walk around
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, yaw: S.yaw, pitch: S.pitch, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    if (drag.moved) { S.yaw = drag.yaw - dx * 0.006; S.pitch = e.pointerType === "touch" ? 0 : drag.pitch + dy * 0.004; wake(); }
  });
  canvas.addEventListener("pointercancel", () => (drag = null));
  canvas.addEventListener("pointerup", (e) => {
    const was = drag; drag = null;
    if (!was || was.moved || !camera) return;
    const r = ray(e.clientX, e.clientY);
    const floor = r.d[1] < 0 ? [r.o[0] - (r.d[0] * r.o[1]) / r.d[1], 0, r.o[2] - (r.d[2] * r.o[1]) / r.d[1]] : null;
    if (scene === "map" && floor) {
      if (Math.hypot(floor[0], floor[2]) > 12.5) return;
      S.mine = [floor[0], floor[2]]; boxes[1].on = false; aim(); boxes[1].glow = 1;
      $("mapNote").innerHTML = "<b>There it stands.</b> It lives only on this screen until you register it.";
      wake(); return;
    }
    let near = null;
    boxes.forEach((x) => { if (x.on && x.to && x.kind === 1) { const h = cross(x, r.o, r.d); if (h && (!near || h[0] < near)) near = h[0]; } });
    const p = near ? r.o.map((v, i) => v + r.d[i] * (near + 0.4)) : floor;
    if (!p) return;
    const d = P.direction();
    const hits = send(p, d, null, 26);
    if (scene === "hero") $("heroHint").innerHTML = hits.length > 1 ? "<b>" + (hits.length === 2 ? "Two" : "Three") + " pieces flashed at once.</b> One particle crossed them " + (hits.length === 2 ? "both." : "all.") : hits.length ? "<b>One piece flashed.</b> Press again, each path is different." : "<b>It missed the plastic.</b> Press on a piece.";
    wake();
  });

  // ---------- start once the lettering for the table is ready
  let prints = {};
  document.fonts.load("900 40px Unbounded").then(() => document.fonts.load("700 20px Rethink")).catch(() => {}).then(() => {
    prints = { word: sheet(print.word), ruler: sheet(print.ruler, 1024), plain: sheet(print.plain, 1024), map: sheet(print.map), chart: sheet(chart, 1536) };
    if (gl) for (const k in prints) tex[k] = gl.texture(prints[k].c);
    aim(true); readAngle(); drawScope(); sheetText(); size(); choose(); live(performance.now());
    document.documentElement.dataset.ready = "1";
  });
})();
