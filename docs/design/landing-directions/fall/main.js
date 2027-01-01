(function () {
  "use strict";
  const P = window.Physics;
  const $ = (id) => document.getElementById(id);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = (t) => t * t * (3 - 2 * t);
  const FIRE = "#ff5a2a", PALE = "#ffd9e0", SUN = "#ffdf3a", CREAM = "#fff3dc", PINE = "#052e29";

  let toastTimer;
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-site]"); if (!a) return;
    e.preventDefault(); $("toast").textContent = "“" + a.textContent + "” opens in the full site. This is a design prototype.";
    $("toast").classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("on"), 2600);
  });

  // ---------- the camera: height at the middle of the screen (km), screens per km, size of the relief
  const cams = { hero: [11.4, 0.05, 1, 0, 0], birth: [16.2, 0.15, 1, 0, 0.75], clock: [9.6, 0.0585, 1.04, 0, 1], land: [3.25, 0.32, 1.34, 1, 1] };
  const phoneCams = { birth: [14.2, 0.15, 1, 0, 0], clock: [-1.5, 0.0206, 1.04, 0, 0], land: [1.8, 0.32, 1.2, 1, 0] };
  const parts = [...document.querySelectorAll("[data-cam]")];
  const relief = [...document.querySelectorAll("#stage .relief")], NEAR = [0.5, 0.66, 0.83, 1];
  let W = 0, H = 0, DPR = 1, AD = 1, cam = cams.hero.slice(), stops = [], total = 0, reliefH = 0, cloudH = 0;
  const air = $("air"), g = air.getContext("2d");
  function size() {
    W = innerWidth; H = $("stage").clientHeight; DPR = Math.min(devicePixelRatio || 1, 1.5);
    AD = Math.min(DPR, 1.2); air.width = Math.round(W * AD); air.height = Math.round(H * AD);
    reliefH = relief[0].clientHeight; cloudH = $("cloudA").clientHeight;
    stops = parts.map((p) => [p.offsetTop, p.offsetHeight, (W <= 760 && phoneCams[p.dataset.cam]) || cams[p.dataset.cam]]); total = $("shield").offsetTop;
    globeSize(); drawNet(); wake();
  }
  function place() {
    const y = scrollY; let i = 0;
    while (i < stops.length - 1 && y > stops[i + 1][0] - H * 0.62) i++;
    // Between two sections the camera travels; inside one it holds almost still.
    const a = stops[Math.max(0, i - 1)][2], b = stops[i][2], from = stops[i][0] - H * 0.62, t = i ? ease(clamp((y - from) / (H * 0.78), 0, 1)) : 1;
    const k = Math.exp(lerp(Math.log(a[1]), Math.log(b[1]), t));
    return [lerp(a[0], b[0], t), k, lerp(a[2], b[2], t), lerp(a[3], b[3], t), lerp(a[4], b[4], t)];
  }
  const Y = (h) => H * 0.5 + (cam[0] - h) * cam[1] * H;
  const XX = (x) => W * 0.5 + x * cam[1] * H;
  function stage(now) {
    const c = place(), e = still ? 1 : 0.16;
    cam = cam.map((v, i) => lerp(v, c[i], e));
    const top = Y(23), bottom = Y(2);
    $("sky").style.transform = "translateY(" + top + "px) scaleY(" + (bottom - top) / H + ")";
    const ground = Y(P.GROUND), off = ground - H * 0.95;
    relief.forEach((r, i) => { r.style.transform = "translate3d(-50%," + (H * 1.03 - reliefH + off * NEAR[i]) + "px,0) scale(" + lerp(1, cam[2], NEAR[i]) + ")"; });
    $("soil").style.transform = "translateY(" + (ground - H * 0.2) + "px)";
    const drift = still ? 0 : now / 1000;
    const cs = clamp(cam[1] / 0.05, 0.8, 2.1);
    $("cloudA").style.transform = "translate3d(calc(-50% + " + (Math.sin(drift / 60) * 60 + W * 0.3) + "px)," + (Y(8.7) - cloudH) + "px,0) scale(" + cs * 0.62 + ")";
    $("cloudB").style.transform = "translate3d(calc(-50% + " + (Math.sin(drift / 45 + 2) * 120 + W * 0.2) + "px)," + (Y(12.4) - cloudH) + "px,0) scale(" + cs * 0.5 + ")";
    $("title").style.transform = "translateY(" + (Y(11.4) - H * 0.5) * 0.8 + "px)";
    $("title").style.opacity = clamp(1 - Math.abs(cam[1] - 0.05) * 60 - scrollY / H * 0.5, 0, 1);
    $("rig").style.opacity = cam[3]; const rw = $("rig").clientWidth;
    rig = [W * (W <= 760 ? 0.5 : 0.68), ground - H * 0.02]; $("rig").style.transform = "translate(" + (rig[0] - rw / 2) + "px," + (rig[1] - rw * 0.32) + "px)";
    $("scrim").style.opacity = W <= 760 ? 0 : cam[4]; $("scrim").classList.toggle("pine", cam[3] > 0.4);
    $("alt").firstChild.textContent = clamp(cam[0] - 0.85 * cam[3], 2.4, 20).toFixed(1);
    $("alt").style.opacity = scrollY < H * 0.3 || scrollY > total - H * 0.45 || camName() === "clock" || (W <= 760 && cam[3] > 0.5) ? 0 : 1;
  }
  let rig = [0, 0];

  // ---------- showers
  const showers = []; // {lines, t, speed, life, group}
  function drop(logE, x, slope, group) {
    const s = { lines: P.shower(logE, x, slope, W <= 760 ? 700 : 1150), t: still ? 99 : 0, group, hit: 0 };
    s.lines.sort((a, b) => a[0] === 2 ? 1 : b[0] === 2 ? -1 : 0);
    s.marks = s.lines.filter((l) => l[0] === 2 && l[4] <= P.GROUND + 0.01).map((l) => [l[3], Math.random()]);
    if (showers.filter((o) => o.group === group).length > 2) showers.splice(showers.findIndex((o) => o.group === group), 1);
    showers.push(s); wake();
    return s;
  }
  function drawShower(s) {
    const dt = s.t, front = 22 - dt * 13, end = (22 - P.GROUND) / 13, fade = still ? 1 : clamp(1 - (dt - end - (s.group === "birth" ? 60 : 1.6)) / 1.6, 0, 1);
    if (fade <= 0) return false;
    const u = cam[1] * H, wide = clamp(u / 38, 0.8, 2.3);
    for (const [kind, color, w, al] of [[1, PALE, 0.75, 0.62], [0, FIRE, 2.5, 1], [2, SUN, 1.7, 0.95]]) {
      g.beginPath();
      for (const l of s.lines) {
        if (l[0] !== kind || l[2] < front) continue;
        const h1 = Math.max(l[4], front), k = l[2] === l[4] ? 1 : (l[2] - h1) / (l[2] - l[4]), y0 = Y(l[2]), y1 = Y(h1);
        if (y1 < -20 || y0 > H + 20) continue;
        g.moveTo(XX(l[1]), y0); g.lineTo(XX(lerp(l[1], l[3], k)), y1);
      }
      g.globalAlpha = al * fade; g.strokeStyle = color; g.lineWidth = w * wide * (kind === 1 ? 1 : 1); g.stroke();
    }
    // where the first collision happened
    const f = s.lines.find((l) => l[2] === 22);
    if (f && front < f[4]) { const r = (still ? 1 : clamp((f[4] - front) / 1.2, 0, 1)) * 13 * wide; g.globalAlpha = fade; star(XX(f[3]), Y(f[4]), r, CREAM); star(XX(f[3]), Y(f[4]), r * 0.55, "#ff3b1d"); }
    // where muons touch the ground
    if (front < P.GROUND) { g.globalAlpha = fade; const a = clamp((P.GROUND - front) / 2, 0, 1); for (const [x, r] of s.marks) { const q = 3 + 7 * a; g.fillStyle = SUN; g.beginPath(); g.ellipse(XX(x), Y(P.GROUND) - H * 0.02 + r * H * 0.05, q, q * 0.4, 0, 0, 7); g.fill(); } }
    g.globalAlpha = 1;
    return true;
  }
  function star(x, y, r, c) { g.fillStyle = c; g.beginPath(); for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, q = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); }

  // Hold the sky, then let go.
  let hold = null, touched = false;
  const at = (e) => { const r = air.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  air.addEventListener("pointerdown", (e) => { const [x, y] = at(e); if (camName() === "land" || camName() === "clock") return; hold = { x, y, x0: x, t: performance.now() }; wake(); });
  addEventListener("pointermove", (e) => { if (hold) { hold.x = at(e)[0]; hold.y = at(e)[1]; } });
  addEventListener("pointercancel", () => (hold = null));
  const energy = (ms) => 12 + 3 * clamp(ms / 1500, 0, 1);
  const sup = (n) => String(n).replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d]);
  addEventListener("pointerup", () => {
    if (!hold) return;
    const E = energy(performance.now() - hold.t), x = (hold.x - W / 2) / (cam[1] * H), slope = clamp((hold.x - hold.x0) / 260, -0.6, 0.6) + (Math.random() - 0.5) * 0.16, top = cam[0] + 0.5 / cam[1];
    const name = camName() === "birth" ? "birth" : "hero"; touched = true; drop(E, x - slope * Math.max(0, 22 - top + 2), slope, name); hold = null;
    $("hint").innerHTML = "<b>10" + sup(Math.round(E)) + " electronvolts.</b> In yellow, the muons that reach the ground." + (E < 14.6 ? " Hold longer for more." : "");
  });
  function drawHold(now) {
    if (!hold) return;
    const k = clamp((now - hold.t) / 1500, 0, 1), r = 16 + k * 70;
    g.strokeStyle = SUN; g.lineWidth = 5; g.beginPath(); g.arc(hold.x, hold.y, r, -Math.PI / 2, -Math.PI / 2 + k * 2 * Math.PI); g.stroke();
    star(hold.x, hold.y, 10 + k * 26 + Math.sin(now / 60) * 3 * k, SUN);
    g.fillStyle = CREAM; g.font = "900 34px Shoulders"; g.textAlign = "center"; g.fillText("10" + sup(Math.round(energy(now - hold.t))) + " eV", hold.x, hold.y - r - 14);
  }
  $("again").addEventListener("click", () => { for (let i = showers.length - 1; i >= 0; i--) if (showers[i].group === "birth") showers.splice(i, 1); drop(13.4 + Math.random() * 1.4, birthX(), (Math.random() - 0.5) * 0.12, "birth"); });
  const birthX = () => (W <= 760 ? 0 : (W * 0.18) / (0.15 * H));

  // ---------- two clocks
  const clocks = [...document.querySelectorAll("[data-clock]")];
  let race = null;
  function run(rel) {
    clocks.forEach((c, i) => { c.setAttribute("aria-checked", i === rel); c.tabIndex = i === rel ? 0 : -1; });
    const from = W <= 760 ? 0.06 : 0.5, to = W <= 760 ? 0.94 : 0.86;
    race = { t: still ? 99 : -0.3, rel, all: Array.from({ length: 60 }, (_, i) => ({ x: lerp(from, to, (i + 0.2 + Math.random() * 0.6) / 60), s: (Math.random() - 0.5) * 0.05, d: P.reach(rel) })) };
    $("clockText").textContent = rel ? "Seen from the ground, its time runs almost 40 times slower. Each one that lands is proof of relativity." : "By this clock they are gone within the first kilometres.";
    wake();
  }
  clocks.forEach((c, i) => { c.addEventListener("click", () => run(i)); c.addEventListener("keydown", (e) => { if (/^Arrow/.test(e.key)) { e.preventDefault(); clocks[1 - i].focus(); run(1 - i); } }); });
  function drawRace() {
    const top = 15, len = top - P.GROUND, front = Math.max(0, race.t * 6.5); let landed = 0;
    g.lineWidth = 3; g.lineCap = "round";
    g.fillStyle = "#4a0e4a"; g.font = "800 18px Schibsted"; g.textAlign = "left"; { const l = "born here, 15 km", lx = race.all[0].x * W; g.fillStyle = SUN; g.fillRect(lx, Y(top) - 34, g.measureText(l).width + 20, 27); g.fillStyle = PINE; g.fillText(l, lx + 10, Y(top) - 14); }
    for (const m of race.all) {
      const go = Math.min(front, m.d, len), x0 = m.x * W, y0 = Y(top), x1 = x0 + m.s * go * cam[1] * H * 3, y1 = Y(top - go);
      g.strokeStyle = SUN; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      if (m.d < len && front >= m.d) { const a = clamp((front - m.d) / 1.2, 0, 1); star(x1, y1, 4 + 7 * a, CREAM); }
      else if (front >= len) { landed++; g.fillStyle = SUN; g.beginPath(); g.ellipse(x1, y1, 9, 4, 0, 0, 7); g.fill(); }
    }
    g.lineCap = "butt"; $("score").textContent = landed;
  }

  // ---------- the live detector (simulated until the laboratory's feed is connected here)
  const feed = { times: [], start: performance.now() - 26000, next: performance.now(), streaks: [], glow: 0 };
  for (let t = -60; t < 0; t += P.wait(P.RATE)) feed.times.push(performance.now() + t * 1000);
  const b = $("bars").getContext("2d");
  function arrive(t, fresh) {
    feed.times.push(t); while (feed.times[0] < t - 61000) feed.times.shift();
    const c = Math.pow(1 - Math.random(), 0.25), a = Math.acos(c) * (Math.random() < 0.5 ? -1 : 1);
    if (fresh && !still && cam[3] > 0.6) { feed.streaks.push({ x: (Math.random() - 0.5) * $("rig").clientWidth * 0.55, a: clamp(a, -1.25, 1.25), t: 0 }); }
  }
  let beat = 0;
  // Every arrival has its own time, so a slow or hidden page never leaves a false zero.
  function pump(now) {
    const skip = Math.floor((now - feed.next) / 60000) - 20;
    if (skip > 0) { feed.next += skip * 60000; feed.start += skip * 60000; }
    while (feed.next <= now) {
      arrive(feed.next, now - feed.next < 300);
      feed.next += P.wait(P.RATE) * 1000;
    }
  }
  setInterval(() => { const n = performance.now(); pump(n); if (still && W && camName() === "land") live(n); }, 250);
  function live(now) {
    while (now - feed.start > 60000) feed.start += 60000;
    $("count").textContent = feed.times.filter((t) => t >= feed.start).length;
    const bin = new Array(60).fill(0); feed.times.forEach((t) => { const k = Math.floor((now - t) / 1000); if (k >= 0 && k < 60) bin[59 - k]++; });
    b.clearRect(0, 0, 640, 110);
    bin.forEach((v, i) => { b.fillStyle = i === 59 ? "#ff3b1d" : "#0c5b40"; if (!v) { b.globalAlpha = 0.3; b.fillRect(i * 10.7, 107, 8, 3); b.globalAlpha = 1; } for (let k = 0; k < v; k++) { b.beginPath(); b.arc(i * 10.7 + 4.5, 103 - k * 11.5, 4.7, 0, 7); b.fill(); } });
  }
  function drawStreaks(dt) {
    feed.glow *= Math.exp(-dt * 7);
    for (let i = feed.streaks.length - 1; i >= 0; i--) {
      const s = feed.streaks[i], was = s.t; s.t += dt * 3.2;
      if (was < 1 && s.t >= 1) feed.glow = 1;
      const L = H * 1.1, k = clamp(s.t, 0, 1.25), x = rig[0] + s.x, y = rig[1] - $("rig").clientWidth * 0.06, dx = -Math.sin(s.a), dy = -Math.cos(s.a);
      g.globalAlpha = clamp(2 - s.t, 0, 1); g.strokeStyle = "#ff3b1d"; g.lineWidth = 5; g.beginPath(); g.moveTo(x + dx * L, y + dy * L); g.lineTo(x + dx * L * (1 - Math.min(k, 1)), y + dy * L * (1 - Math.min(k, 1))); g.stroke(); g.globalAlpha = 1;
      if (s.t > 2) feed.streaks.splice(i, 1);
    }
    $("flash").setAttribute("opacity", feed.glow.toFixed(2));
    if (feed.glow > 0.05) { g.globalAlpha = feed.glow; star(rig[0], rig[1] - $("rig").clientWidth * 0.07, $("rig").clientWidth * 0.5 * (1.2 - feed.glow * 0.4), CREAM); g.globalAlpha = 1; }
  }

  // ---------- the magnetic shield
  const gc = $("globe"), q = gc.getContext("2d"); let GW = 0, GH = 0, gx = 0, gy = 0, gr = 0;
  function globeSize() { GW = gc.clientWidth; GH = gc.clientHeight; planet = null; gc.width = GW * DPR; gc.height = GH * DPR; const ph = W <= 760; gr = ph ? GW * 0.24 : Math.min(GH * 0.31, GW * 0.15); gx = ph ? GW * 0.36 : GW * 0.2; gy = ph ? GH * 0.56 : GH * 0.53; }
  const rays = Array.from({ length: 9 }, (_, i) => ({ R: [2, 4, 7, 10, 14, 18, 24, 34, 60][i], o: ((i * 4) % 9) - 4, t: Math.random() }));
  let latNow = 0, planet = null;
  // The planet and its field never change, so they are drawn once.
  function drawPlanet(c) {
    // field lines of a dipole, thicker where the shield is thicker
    c.save(); c.translate(gx, gy);
    for (let k = 0; k < 5; k++) { const L = 1.3 + k * 0.3; c.strokeStyle = k % 2 ? "#ff8a1f" : "#ff6a3c"; c.lineWidth = 9 - k; c.setLineDash([2, 12]); c.lineCap = "round"; for (const s of [-1, 1]) { c.beginPath(); for (let a = -1.55; a <= 1.551; a += 0.05) { const r = gr * L * Math.cos(a) ** 2; c.lineTo(s * r * Math.cos(a), -r * Math.sin(a)); } c.stroke(); } }
    c.setLineDash([]); c.lineCap = "butt";
    // planet
    const pl = c.createRadialGradient(-gr * 0.4, -gr * 0.45, gr * 0.1, 0, 0, gr * 1.05); pl.addColorStop(0, "#2f9a5b"); pl.addColorStop(0.55, "#0c5b40"); pl.addColorStop(1, "#052e29");
    c.fillStyle = pl; c.beginPath(); c.arc(0, 0, gr, 0, 7); c.fill();
    c.save(); c.clip(); const cs = 7.2; for (let i = -gr; i < gr; i += cs) for (let j = -gr; j < gr; j += cs) { const x = i + ((Math.round((j + gr) / cs) % 2) * cs) / 2, d = (x * 0.62 + j * 0.62) / gr; const r = clamp(-d * 2.9 + 0.2, 0, 2.6); if (r > 0.3) { c.fillStyle = "#c5dc4a"; c.beginPath(); c.arc(x, j, r, 0, 7); c.fill(); } } c.restore();
    c.strokeStyle = "#ffdf3a"; c.lineWidth = 3; c.setLineDash([9, 8]); c.beginPath(); c.moveTo(-gr, 0); c.lineTo(gr, 0); c.stroke(); c.setLineDash([]);
    c.restore();
  }
  function drawGlobe(dt) {
    const c = q; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, GW, GH);
    latNow = still ? +$("lat").value : lerp(latNow, +$("lat").value, 1 - Math.exp(-dt * 7));
    const th = P.threshold(latNow), ang = (-latNow * Math.PI) / 180;
    if (!planet) { planet = document.createElement("canvas"); planet.width = gc.width; planet.height = gc.height; const p = planet.getContext("2d"); p.scale(DPR, DPR); drawPlanet(p); }
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(planet, 0, 0); c.restore();
    c.save(); c.translate(gx, gy);
    const sx = Math.cos(ang) * gr, sy = Math.sin(ang) * gr;
    // rays come from the right, towards the detector
    for (const r of rays) {
      if (!still) r.t += dt * 0.42; if (r.t > 1.25) { r.t = 0; }
      const pass = r.R > th, t = still ? 1 : clamp(r.t, 0, 1), nx = Math.cos(ang), ny = Math.sin(ang), tx = -ny, ty = nx, spread = r.o * gr * 0.13;
      const far = W <= 760 ? gr * 1.82 : Math.min(gr * 1.9, GW * 0.595 - gx - gr), near = pass ? 0 : gr * clamp(0.18 + 0.75 * (1 - r.R / th), 0.2, 0.9), side = r.o >= 0 ? 1 : -1;
      const p = (u) => { // u 0..1
        if (pass) { const d = far * (1 - u), bend = (th / r.R) * gr * 0.32 * Math.sin(u * Math.PI) * side; return [sx + nx * d + tx * (spread * (1 - u) + bend), sy + ny * d + ty * (spread * (1 - u) + bend)]; }
        const a = u * 2 - 1, d = near + (far - near) * a * a; return [sx + nx * d + tx * (spread + side * gr * 0.62 * (u + a * 0.25)), sy + ny * d + ty * (spread + side * gr * 0.62 * (u + a * 0.25))];
      };
      c.strokeStyle = pass ? "#e8181d" : "#c2185b"; c.lineWidth = pass ? 5 : 3; c.globalAlpha = still ? 1 : clamp((1.25 - r.t) * 4, 0, 1) * (pass ? 1 : 0.75);
      c.beginPath(); for (let u = 0; u <= t + 0.001; u += 0.025) c.lineTo(...p(u)); c.stroke();
      const e = p(t), z = p(Math.max(0, t - 0.03)), an = Math.atan2(e[1] - z[1], e[0] - z[0]), hs = pass ? 15 : 11; c.fillStyle = c.strokeStyle; c.beginPath(); c.moveTo(e[0] + Math.cos(an) * hs, e[1] + Math.sin(an) * hs); c.lineTo(e[0] + Math.cos(an + 2.4) * hs, e[1] + Math.sin(an + 2.4) * hs); c.lineTo(e[0] + Math.cos(an - 2.4) * hs, e[1] + Math.sin(an - 2.4) * hs); c.fill(); c.globalAlpha = 1;
    }
    c.fillStyle = "#fff3dc"; c.strokeStyle = PINE; c.lineWidth = 5; c.beginPath(); c.arc(sx, sy, 14, 0, 7); c.fill(); c.stroke();
    c.restore();
  }
  function lat() {
    const v = +$("lat").value; $("latOut").textContent = v === 0 ? "Quito, beside the equator" : v + "° from the equator";
    const th = P.threshold(v); $("gv").textContent = v === 0 ? "12–13 GV" : th < 1.5 ? "~1 GV or less" : "~" + th.toFixed(0) + " GV"; wake();
  }
  $("lat").addEventListener("input", lat);

  // ---------- how high is yours
  function hgt() {
    const m = +$("hgt").value; $("hgtOut").textContent = m.toLocaleString("en-US") + " m";
    $("air2").textContent = Math.round(P.below(m) * 100) + " %";
    // Higher up, the near slopes sink faster than the far peaks.
    document.querySelectorAll("#ruler img").forEach((r, i) => (r.style.translate = "0 " + ((m - 2400) / 2600) * [14, 48, 120][i] + "px"));
    $("airText").textContent = m === 2400 ? "That is the USFQ station. No two heights record the same rain." : m < 800 ? "Near the sea, most of the charged particles that land are muons." : m > 2400 ? "Up here more of each shower survives the trip." : "More air above you, so less of each shower survives.";
  }
  $("hgt").addEventListener("input", hgt);

  // ---------- the network: one real station, and room for more
  function drawNet() {
    const c = $("net"), w = c.clientWidth, h = c.clientHeight; if (!w) return;
    c.width = w * DPR; c.height = h * DPR; const n = c.getContext("2d"); n.scale(DPR, DPR);
    const L = window.LATAM, k = Math.min(w / 84, h / 90), at = (la, lo) => [w / 2 + (lo + 76) * k, (33.5 - la) * k];
    for (let i = 0; i < L.length; i += 2) { const [x, y] = at(L[i] / 10, L[i + 1] / 10), lit = clamp((x / w + y / h) / 1.5, 0, 1); n.fillStyle = lit < 0.5 ? "#c5dc4a" : "#5fae3f"; n.beginPath(); n.arc(x, y, k * lerp(0.62, 0.42, lit), 0, 7); n.fill(); }
    const [x, y] = at(-0.2, -78.4); n.strokeStyle = SUN; n.lineWidth = 3; n.beginPath(); n.arc(x, y, 19, 0, 7); n.stroke();
    n.fillStyle = "#ff3b1d"; n.beginPath(); n.arc(x, y, 9, 0, 7); n.fill();
    n.fillStyle = CREAM; n.font = "800 17px Schibsted"; n.textAlign = "right"; n.fillText("USFQ, Quito", x - 28, y + 6);
  }

  // ---------- loop
  let last = 0, running = false, awake = 0, was = "", auto = 0;
  const camName = () => { let n = parts[0]; for (const p of parts) if (p.offsetTop - H * 0.5 < scrollY) n = p; return n.dataset.cam; };
  function wake() { awake = performance.now() + 600; if (!running && W && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  function frame(now) {
    if (document.hidden) { running = false; return; }
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    pump(now);
    if (scrollY < total) {
      stage(now); g.setTransform(AD, 0, 0, AD, 0, 0); g.clearRect(0, 0, W, H);
      const name = camName();
      if (name !== was) {
        was = name;
        if (name === "birth" && !showers.some((s) => s.group === "birth")) drop(14, birthX(), -0.05, "birth");
        if (name === "clock") run(race ? race.rel : 0);
      }
      if (name === "hero" && !touched && now > auto) { auto = now + 5200; drop(14.4, (Math.random() * 0.5 + 0.02) * W / (0.05 * H), (Math.random() - 0.6) * 0.35, "hero"); }
      for (let i = showers.length - 1; i >= 0; i--) { const s = showers[i]; if (s.group !== (name === "birth" ? "birth" : "hero") || name === "land" || name === "clock") { if (s.group === "hero") showers.splice(i, 1); continue; } s.t += dt; if (!drawShower(s)) showers.splice(i, 1); }
      if (name === "clock" && race) { race.t += dt; drawRace(); }
      if (cam[3] > 0.5) drawStreaks(dt); else feed.streaks.length = 0;
      drawHold(now);
      if (name === "land" && now > beat) { beat = now + 130; live(now); }
    }
    else $("alt").style.opacity = 0;
    const bright = scrollY > $("shield").offsetTop - 40 && scrollY < $("join").offsetTop + 200;
    document.querySelector(".bar").classList.toggle("dark", bright || cam[3] > 0.6 && scrollY < total && W > 760);
    document.querySelector(".bar").classList.toggle("land", !bright);
    const r = gc.getBoundingClientRect(); if (r.top < H && r.bottom > 0) drawGlobe(dt);
    if (still && now > awake && !hold) { running = false; return; }
    requestAnimationFrame(frame);
  }
  addEventListener("scroll", wake, { passive: true }); addEventListener("resize", size); addEventListener("pointerdown", wake);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });

  Promise.all([document.fonts.load("900 40px Shoulders").catch(() => {}), ...[...document.images].map((i) => i.decode().catch(() => {}))]).then(() => { size(); cam = place(); lat(); hgt(); live(performance.now()); document.documentElement.dataset.ready = "1"; });
})();
