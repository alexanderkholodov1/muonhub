import * as T from "../vendor/three.js";
import { $, $$, RATE, calm, clamp, ease, lerp, liveFeed, loop, rest, rng, sectionAt, siteLinks, smooth, storm } from "../shared/kit.js";

/* The world: chart paper lies on y = 0 and runs along x. "Up the page" is -z. The particle falls at x = 0. */
const RED = "#ff3a17", INK = "#04382c", GREEN = "#0b8f63", RAD = Math.PI / 180, FONT = '"Sofia Sans", sans-serif';
const say = siteLinks();
const renderer = new T.WebGLRenderer({ canvas: $("#stage"), alpha: true, antialias: true, powerPreference: "high-performance" });
renderer.toneMapping = T.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(26, 1, 0.5, 160);
{
  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.75;
}
const sun = new T.DirectionalLight("#fff4e6", 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 1024);
sun.shadow.radius = 5; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 7, bottom: -7, near: 1, far: 40 });
scene.add(sun, sun.target);

const BASE = 1.35, MOUTH = 4.1, END = 80, HALF = 2.75;

/* ---------- Paper ---------- */
function picture(w, h, draw, scale = 160) {
  const c = document.createElement("canvas"); c.width = w * scale; c.height = h * scale;
  const g = c.getContext("2d"); g.scale(scale, scale); draw(g, w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
{
  const tile = picture(4, HALF * 2, (g, w, h) => {
    g.fillStyle = "#dcf6e8"; g.fillRect(0, 0, w, h);
    for (let i = 0; i <= 40; i++) { g.fillStyle = i % 5 ? "#8fd6b43d" : "#4fb98a66"; g.fillRect(i / 10 - 0.006, 0.42, i % 5 ? 0.01 : 0.014, h - 0.84); }
    for (let i = 0; i * 0.1 <= h - 0.84; i++) { g.fillStyle = i % 5 ? "#8fd6b43d" : "#4fb98a66"; g.fillRect(0, 0.42 + i / 10, w, i % 5 ? 0.01 : 0.014); }
    // Sprocket holes, as in the paper of a chart recorder.
    for (const y of [0.21, h - 0.21]) for (let i = 0; i < 8; i++) {
      g.fillStyle = "#7fbfa2"; g.beginPath(); g.arc(i / 2 + 0.25, y, 0.085, 0, 7); g.fill();
      g.fillStyle = "#eef8f2"; g.beginPath(); g.arc(i / 2 + 0.257, y + 0.014, 0.078, 0, 7); g.fill();
    }
  });
  tile.wrapS = T.RepeatWrapping; tile.repeat.set((END - MOUTH) / 4, 1);
  const paper = new T.Mesh(new T.PlaneGeometry(END - MOUTH, HALF * 2), new T.MeshStandardMaterial({ map: tile, roughness: 0.85 }));
  paper.rotation.x = -Math.PI / 2; paper.position.set((END + MOUTH) / 2, 0, 0); paper.receiveShadow = true;
  scene.add(paper);
  const floor = new T.Mesh(new T.PlaneGeometry(200, 60), new T.ShadowMaterial({ color: "#0a5c42", opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(40, -0.35, 0); floor.receiveShadow = true;
  scene.add(floor);
  const thick = new T.Mesh(new T.BoxGeometry(END - MOUTH, 0.05, HALF * 2), new T.MeshStandardMaterial({ color: "#bfe6d1" }));
  thick.position.set((END + MOUTH) / 2, -0.03, 0); thick.castShadow = true;
  scene.add(thick);
}
/** Something printed on the paper; x, z is its top left corner. */
function print(x, z, w, h, draw, scale = 160) {
  const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: picture(w, h, draw, scale), transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x + w / 2, 0.006, z + h / 2); m.renderOrder = 1;
  scene.add(m);
  return m;
}
const label = (g, s, x, y, size, weight = 700, color = INK, align = "left") => { g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = "alphabetic"; g.fillText(s, x, y); };

/* ---------- The detector and the box that writes ---------- */
const white = new T.MeshPhysicalMaterial({ color: "#f6fbf8", roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 });
const dark = new T.MeshStandardMaterial({ color: "#0b3c30", roughness: 0.45 });
const glass = new T.MeshPhysicalMaterial({ color: "#bff3d8", roughness: 0.06, transmission: 0.92, thickness: 1.1, ior: 1.58, attenuationColor: new T.Color("#4fd69a"), attenuationDistance: 2.2, emissive: new T.Color("#3affa0"), emissiveIntensity: 0, clearcoat: 1 });
const BLOCK = { y: 0.75, h: 0.56, w: 2.7 };
{
  const block = new T.Mesh(new T.RoundedBoxGeometry(BLOCK.w, BLOCK.h, BLOCK.w, 4, 0.05), glass);
  block.position.set(0, BLOCK.y, 0); block.castShadow = true;
  scene.add(block);
  const add = (geo, mat, x, y, z) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  add(new T.RoundedBoxGeometry(3.3, 0.24, 3.3, 3, 0.06), white, 0, -0.12, 0);
  for (const [x, z] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) add(new T.CylinderGeometry(0.1, 0.1, 0.5, 20), white, x, 0.22, z);
  add(new T.BoxGeometry(0.12, 0.5, 0.7), dark, 1.42, BLOCK.y, 0); // the light sensor
  const box = add(new T.RoundedBoxGeometry(1.5, 1.15, 5.9, 4, 0.12), white, 3.6, 0.35, 0);
  box.receiveShadow = true;
  add(new T.BoxGeometry(0.06, 0.16, 5.5), dark, 4.36, 0.02, 0);
  const name = new T.Mesh(new T.PlaneGeometry(4, 1), new T.MeshBasicMaterial({ map: picture(4, 1, (g) => label(g, "MuonHub", 2, 0.74, 0.78, 900, INK, "center")), transparent: true, toneMapped: false }));
  name.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); name.position.set(3.6, 0.931, 0.2); name.scale.setScalar(0.95);
  scene.add(name);
}

/* ---------- The line ---------- */
/** A tube through points, evenly by index, so sharp pulses keep their shape. */
class Path extends T.Curve {
  constructor(p) { super(); this.p = p; }
  getPoint(t, out = new T.Vector3()) { const n = this.p.length - 1, f = clamp(t) * n, i = Math.min(n - 1, Math.floor(f)); return out.lerpVectors(this.p[i], this.p[i + 1], f - i); }
  getPointAt(t, out) { return this.getPoint(t, out); }
  getTangentAt(t, out = new T.Vector3()) { const e = 0.6 / this.p.length; return out.copy(this.getPoint(clamp(t + e))).sub(this.getPoint(clamp(t - e))).normalize(); }
}
const R = 0.06, LIFT = R + 0.01;
const V = (x, y, z) => new T.Vector3(x, y, z);
const ink = new T.MeshPhysicalMaterial({ color: RED, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.15, emissive: RED, emissiveIntensity: 0.12 });
const tube = (pts, r = R, mat = ink, sides = 8) => { const m = new T.Mesh(new T.TubeGeometry(new Path(pts), pts.length - 1, r, sides), mat); m.castShadow = true; m.frustumCulled = false; scene.add(m); return m; };
/** Evenly spaced points along straight runs. */
const run = (pts, step = 0.12) => { const out = []; for (let i = 0; i < pts.length - 1; i++) { const n = Math.max(1, Math.round(pts[i].distanceTo(pts[i + 1]) / step)); for (let k = 0; k < n; k++) out.push(pts[i].clone().lerp(pts[i + 1], k / n)); } out.push(pts.at(-1).clone()); return out; };

const SKY = V(2.6, 19, 4.4), HIT = V(0, BLOCK.y, 0);
const fall = tube(run([SKY, HIT], 0.3), 0.055);
{ // The particle itself goes on through; the red line is what the detector learned from it.
  const through = tube(run([HIT, HIT.clone().add(HIT.clone().sub(SKY).multiplyScalar(0.1))], 0.3), 0.022, new T.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.45 }));
  through.castShadow = false;
}
/* The shower it came from: a collision high up, and its other particles. Illustrative directions. */
const shower = new T.Group();
{
  const r = rng(8), mat = new T.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0.3 });
  const p0 = SKY.clone().add(V(1.2, 7, 1.6));
  const first = new T.Mesh(new T.TubeGeometry(new Path([p0, SKY]), 1, 0.05, 6), new T.MeshBasicMaterial({ color: INK }));
  shower.add(first);
  const star = new T.Mesh(new T.SphereGeometry(0.2, 24, 16), ink); star.position.copy(SKY); shower.add(star);
  for (let i = 0; i < 46; i++) {
    const out = 1.5 + r.u() * 13, deep = r.normal() * 4, far = V(SKY.x - 1 + out * 0.5 + deep * 0.87, 7.5 + r.u() * 6, SKY.z - 3 + out * 0.87 - deep * 0.5), mid = SKY.clone().lerp(far, 0.25 + r.u() * 0.4);
    shower.add(new T.Mesh(new T.TubeGeometry(new Path([SKY, far]), 1, 0.014, 4), mat));
    if (r.u() < 0.7) shower.add(new T.Mesh(new T.TubeGeometry(new Path([mid, V(far.x + r.normal() * 2, far.y, far.z + r.normal() * 2)]), 1, 0.01, 4), mat));
  }
  scene.add(shower);
}

const PULSE = 7.6, ROW = 12, MIN = [24.6, 36.6], DAY = [43.6, 54.4], ALL = [57, 68], TAIL = 76.4;
const pulse = (x) => { const u = (x - PULSE) / 0.34; return u < 0 ? 0 : 3.1 * 1.9 * (1 - Math.exp(-u * 3)) * Math.exp(-u / 1.7); };
const start = [];
{
  start.push(...run([HIT, V(1.42, BLOCK.y, 0), V(2.3, BLOCK.y, 0), V(2.85, 0.45, 0)], 0.1));
  start.push(V(4.3, LIFT, 0), ...run([V(4.4, LIFT, 0), V(5.4, LIFT, BASE)], 0.1));
  for (let x = 5.45; x < DAY[0]; x += 0.03) start.push(V(x, LIFT, BASE - pulse(x)));
  start.push(V(DAY[0], LIFT, BASE));
}
const line = tube(start);

/* Printed: the pulse's scale, the raw line, the minute's ruler. */
print(6.6, -2.2, 5, 4.3, (g) => {
  g.strokeStyle = INK; g.lineWidth = 0.025;
  label(g, "light", 1.62, 0.62, 0.36); label(g, "time", 3.9, 3.95, 0.36);
});
print(ROW - 0.2, -0.55, 11.6, 1.8, (g) => {
  const cells = [["48 213", "event"], ["07:41:26.318", "time"], ["12.4 mV", "pulse"], ["768.2 hPa", "air"], ["21.4 °C", "temperature"]];
  let x = 0.2;
  for (const [v, k] of cells) { label(g, v, x, 1.42, 0.47, 760); label(g, k, x, 0.76, 0.28, 550, GREEN); g.font = `760 0.47px ${FONT}`; x += g.measureText(v).width + 0.42; }
});
print(MIN[0] - 0.4, BASE + 0.12, MIN[1] - MIN[0] + 0.9, 0.7, (g, w) => {
  for (let s = 0; s <= 60; s += 10) { const x = 0.4 + (s / 60) * (MIN[1] - MIN[0]); g.fillStyle = INK; g.fillRect(x - 0.015, 0.04, 0.03, 0.16); label(g, s === 60 ? "60 s" : String(s), x, 0.52, 0.3, 650, INK, "center"); }
});

/* The minute being counted now: one mark for each particle, where the clock says. */
const MARKS = 260, marks = new T.InstancedMesh(new T.BoxGeometry(0.035, 0.05, 1), ink, MARKS);
marks.castShadow = true; marks.frustumCulled = false; scene.add(marks);
const born = new Float32Array(MARKS), when = new Float32Array(MARKS), tall = new Float32Array(MARKS);
let count = 0;
const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3();
const nowPen = new T.Mesh(new T.SphereGeometry(0.13, 24, 16), white); nowPen.castShadow = true; scene.add(nowPen);

/* ---------- One day: the record as it came, and the line over it ---------- */
const BINS = 144, dayR = rng(31), DEAD = 0.12;
const raw = Array.from({ length: BINS }, () => { const live = 1 - DEAD - 0.012 * dayR.normal(), m = 150 * live * 10; return { live, v: (m + Math.sqrt(m) * dayR.normal()) / 10 }; });
const zOf = (v) => BASE + 0.35 - ((v - 116) / 46) * 3.6;
const xDay = (i) => lerp(DAY[0] + 0.35, DAY[1] - 0.35, i / (BINS - 1));
print(DAY[0] - 0.8, -HALF + 0.42, DAY[1] - DAY[0] + 0.8, HALF * 2 - 0.84, (g) => {
  for (const v of [120, 135, 150]) { const y = zOf(v) + HALF - 0.42; label(g, String(v), 0, y + 0.1, 0.27, 650, GREEN); g.fillStyle = "#0b8f6355"; g.fillRect(0.55, y - 0.008, 10.8, 0.016); }
  g.translate(0.8, 0);
  for (const i of [0, BINS - 1]) { g.fillStyle = "#0b8f6399"; g.fillRect(xDay(i) - DAY[0] - 0.012, zOf(156) + HALF - 0.42, 0.024, zOf(117) - zOf(156)); }
  raw.forEach((p, i) => { g.fillStyle = "#04382ccc"; g.beginPath(); g.arc(xDay(i) - DAY[0], zOf(p.v) + HALF - 0.42, 0.042, 0, 7); g.fill(); });
  for (const h of [0, 6, 12, 18, 24]) label(g, h === 24 ? "24 h" : String(h), lerp(0.35, DAY[1] - DAY[0] - 0.35, h / 24), 4.6, 0.28, 650, INK, "center");
}, 190);
const steps = [0, 0], shown = [0, 0];
const hourly = (f) => raw.map((_, i) => { const h = clamp((i - 2.5) / 6, 0, 23), a = Math.floor(h), b = Math.min(23, a + 1), m = (k) => { let s = 0; for (let j = 0; j < 6; j++) s += f(raw[k * 6 + j]); return s / 6; }; return lerp(m(a), m(b), smooth(h - a)); });
const asIs = (p) => p.v, busy = (p) => p.v / p.live, H0 = hourly(asIs), H1 = hourly(busy);
const dayPts = Array.from({ length: BINS * 2 + 15 }, () => V(0, 0, 0));
const dayLine = tube([V(0, 0, 0), V(1, 0, 0)]);
function drawDay() {
  const [a, b] = shown, up = LIFT + 0.07 * Math.max(a, b);
  const value = (f) => { const i = Math.min(BINS - 2, Math.floor(f)), u = f - i, at = (k) => lerp(lerp(raw[k].v, busy(raw[k]), a), lerp(H0[k], H1[k], a), b); return lerp(at(i), at(i + 1), u); };
  const n = BINS * 2;
  for (let i = 0; i < 8; i++) { const t = smooth(i / 8); dayPts[i].set(lerp(DAY[0], xDay(0), i / 8), lerp(LIFT, up, t), lerp(BASE, zOf(value(0)), t)); }
  for (let i = 0; i < n; i++) dayPts[8 + i].set(xDay((i / n) * (BINS - 1)), up, zOf(value((i / n) * (BINS - 1.001))) + up); // lowered by its own height, so from the reader's angle it reads true on the axis
  for (let i = 0; i < 7; i++) { const t = smooth((i + 1) / 7); dayPts[8 + n + i].set(lerp(xDay(BINS - 1), DAY[1], (i + 1) / 7), lerp(up, LIFT, t), lerp(zOf(value(BINS - 1.001)), 0.9, t)); }
  dayLine.geometry.dispose();
  dayLine.geometry = new T.TubeGeometry(new Path(dayPts), dayPts.length - 1, R * 0.82, 7);
}
const toggles = $$(".tog"), overSays = $("#overSays");
toggles.forEach((b, i) => b.addEventListener("click", () => {
  steps[i] ^= 1; b.setAttribute("aria-pressed", String(!!steps[i]));
  overSays.textContent = steps[0] && steps[1] ? "Both are written down with the result, so anyone can take them off." : steps[0] ? "The detector was busy 12% of the time. This estimates what it missed then." : steps[1] ? "Six points become one, and chance calms down." : "Simulated day, ten minutes a point.";
}));

/* ---------- Many lines, one storm ---------- */
let ownLine;
const ends = [];
{
  const greens = ["#0b8f63", "#04382c", "#2bb586", "#0f6f8f", "#6fae2e", "#04382c"], n = 150;
  const wave = (seed, amp) => { const r = rng(seed); let w = 0; return (u) => { w = 0.75 * w + r.normal() * amp; const d = u * 10; return -storm(d, { at: 4.4 }) * 34 + w; }; };
  const own = (() => { const f = wave(5, 0.022), pts = [V(DAY[1], LIFT, 0.9)]; for (let i = 1; i <= n; i++) { const u = i / n; pts.push(V(lerp(DAY[1], ALL[1], u), LIFT, lerp(0.9, 0.12, smooth(u * 2.5)) + f(u))); } return pts; })();
  // It then runs to the result, and hangs from a ring.
  own.push(...run([own.at(-1), V(TAIL - 1.2, LIFT, 0.12), V(TAIL, LIFT, 0.12)], 0.12).slice(1));
  ownLine = tube(own);
  greens.forEach((c, k) => {
    const f = wave(60 + k, 0.03), lane = [-1.75, -1.15, -0.5, 0.75, 1.3, 1.85][k], side = lane < 0 ? -1 : 1, x0 = DAY[1] + 0.6 + (k % 3) * 0.5, pts = [];
    // Each fell somewhere else and runs beside ours for a while before it joins.
    const z0 = side < 0 ? -3.02 - (2 - k) * 0.2 : 3.4 + (k - 3) * 0.4, x1 = side < 0 ? 39.9 + k * 0.2 : 40.2 + (k - 3) * 0.2;
    pts.push(...run([V(x1 + 3, 24, z0 - 4), V(x1, LIFT, z0), V(x0 - 0.1, LIFT, z0)], 0.3));
    for (let i = 0; i <= n; i++) { const u = i / n, x = lerp(x0, ALL[1], u), t = smooth((x - x0) / 2); pts.push(V(x, LIFT + Math.sin(t * Math.PI) * 0.35, lerp(z0, lane, t) + f((x - DAY[1]) / (ALL[1] - DAY[1])) * t)); }
    const z = pts.at(-1).z; // they gather into the bundle that makes the result
    for (let i = 1; i <= 24; i++) { const u = i / 24; pts.push(V(ALL[1] + u * 3, LIFT, lerp(z, 0.12 + (k - 2.5) * 0.075 + (k > 2 ? 0.07 : -0.07), smooth(u)))); }
    const mat = new T.MeshPhysicalMaterial({ color: c, roughness: 0.35, clearcoat: 0.5 });
    tube(pts, 0.042, mat, 7);
    ends.push(k);
    tube(run([pts.at(-1), V(TAIL - 1.5, LIFT, pts.at(-1).z)], 0.4), 0.042, mat, 6);
  });
  print(59.4, -2.3, 5, 0.6, (g) => label(g, "a storm on the Sun", 2.45, 0.42, 0.36, 700, INK, "center"));
}
print(70.4, -2.25, 5.6, 1.9, (g) => {
  label(g, "Result", 0.1, 0.42, 0.44, 850);
  [["Stations", "7, simulated"], ["Corrections", "listening time, hourly mean"], ["Originals", "kept, one click away"]].forEach(([a, b], i) => { label(g, a, 0.1, 0.9 + i * 0.4, 0.28, 600, GREEN); label(g, b, 1.95, 0.9 + i * 0.4, 0.28, 700); });
}, 200);
/* The ring to pull. */
const ring = new T.Group();
{
  const m = new T.Mesh(new T.TorusGeometry(0.62, 0.13, 20, 60), ink); m.rotation.x = Math.PI / 2; m.castShadow = true; m.position.x = 0.7; ring.add(m);
  ring.position.set(TAIL, 0.16, 0.12); scene.add(ring);
}

/* ---------- Beads: what the detector catches runs along the line ---------- */
const beads = Array.from({ length: 6 }, () => { const m = new T.Mesh(new T.SphereGeometry(0.15, 20, 14), new T.MeshBasicMaterial({ color: "#fff3b8", toneMapped: false })); m.visible = false; scene.add(m); return { m, t: -1 }; });
const route = [...run([SKY, HIT], 0.3), ...start.slice(1)];
const cum = [0]; for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + route[i].distanceTo(route[i - 1]));
const HITS = SKY.distanceTo(HIT), alongLine = (s, out) => { let a = 0, b = cum.length - 1; while (b - a > 1) { const m = (a + b) >> 1; cum[m] <= s ? (a = m) : (b = m); } return out.lerpVectors(route[a], route[b], clamp((s - cum[a]) / (cum[b] - cum[a] || 1))); };
let glow = 0;
const live = $("#live"), secs = $("#secs");
liveFeed({
  onParticle: () => { if (calm) { glow = 1; return; } const b = beads.find((q) => q.t < 0); if (b && Math.random() < 0.6) b.t = 0; else glow = 1; },
  onTick: ({ count: c, seconds }) => {
    if (c < count) count = 0;
    while (count < Math.min(c, MARKS)) { when[count] = count < c - 2 && born[0] === 0 ? -1 : seconds; tall[count] = 0.25 + Math.min(2.6, -0.55 * Math.log(1 - Math.random())); born[count] = performance.now(); count++; }
    // On arrival the marks already made are spread over the seconds gone by.
    if (when[0] === -1) for (let i = 0, n = count; i < n; i++) { when[i] = (seconds * (i + Math.random())) / n; born[i] = -1e4; }
    live.textContent = c; secs.textContent = Math.floor(seconds);
    nowPen.position.set(lerp(...MIN, seconds / 60), 0.13, BASE);
  },
});

/* ---------- Camera ---------- */
const sections = $$("main > .s");
let W = 1, H = 1, views = [];
// target x, y, z; distance; pitch and yaw in degrees; how far the picture moves down and right, in screens
function layout() {
  W = innerWidth; H = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  const tall = W <= 820, k = tall ? clamp(1.55 - camera.aspect * 0.6, 1, 1.5) : clamp(1.95 / camera.aspect, 0.85, 1.5);
  views = tall
    ? [[16, 0, 0, 58, 17, 72, -0.25, 0.34], [1.5, 0.2, 0, 32, 38, 6, -0.12, 0], [17.5, 0, 0, 55, 48, 0, 0.12, 0], [30.6, 0, 0, 33, 46, 0, 0.17, 0], [48.7, 0, 0, 56, 48, 0, 0.14, 0], [62.4, 0, 0, 31, 46, 0, 0.2, 0], [74, 0, 0, 38, 46, 0, 0.17, 0], [75, 0, 0, 34, 40, 0, 0.32, 0]]
    : [[16, 0, 0, 40 * k, 15, 70, 0.08, 0.19], [4.6, 0.3, 0, 15.5 * k, 36, 6, 0.17, 0.02], [17.6, 0, 0, 14.4 * k, 42, 0, 0.2, 0], [30.6, 0, 0, 16 * k, 42, 0, 0.21, 0], [48.9, 0, 0, 16 * k, 44, 0, 0.2, 0], [62.2, 0, 0, 14.5 * k, 44, 0, 0.21, 0], [73.2, 0, 0, 14 * k, 44, 0, 0.2, 0], [73, 0, 0, 24 * k, 34, -14, 0.3, 0]];
}
addEventListener("resize", layout);
const mouse = { x: 0, y: 0 }, tip = { x: 0, y: 0 };
addEventListener("pointermove", (e) => { mouse.x = e.clientX / W - 0.5; mouse.y = e.clientY / H - 0.5; });

/* Pulling the line: the page runs back to the particle. */
let pulling = false;
const pull = $("#pull");
function rewind() {
  if (pulling) return;
  if (calm) { scrollTo({ top: 0, behavior: "instant" }); return; }
  pulling = true;
  const from = scrollY, t0 = performance.now(), root = document.documentElement; root.style.scrollBehavior = "auto";
  const stop = () => { pulling = false; root.style.scrollBehavior = ""; removeEventListener("wheel", stop); removeEventListener("touchstart", stop); };
  addEventListener("wheel", stop, { passive: true }); addEventListener("touchstart", stop, { passive: true });
  const step = (now) => { if (!pulling) return; const t = (now - t0 - 450) / 5200; tug = Math.min(1, (now - t0) / 350) * (1 - smooth(t * 6)); if (t > 0) scrollTo(0, from * (1 - smooth(t))); if (t < 1) requestAnimationFrame(step); else { stop(); say("Back at the particle it all came from"); } };
  requestAnimationFrame(step);
}
let tug = 0;
pull.addEventListener("click", rewind);

/* ---------- Frame ---------- */
const v = new Array(8), at = new T.Vector3();
let intro = calm ? 1 : 0, warm = 0;
const FALL = fall.geometry.index.count, FS = FALL / fall.geometry.parameters.tubularSegments;
function frame(now, dt) {
  warm++;
  const sp = sectionAt(sections), p = rest(sp, pulling ? 0 : 0.16), i = Math.min(sections.length - 2, Math.floor(p)), t = p - i;
  for (let k = 0; k < 8; k++) v[k] = lerp(views[i][k], views[i + 1][k], t);
  if (W <= 820) v[0] += (nowPen.position.x - 1.8 - views[3][0]) * Math.max(0, 1 - Math.abs(p - 3)); // a narrow screen follows the pen
  tip.x = ease(tip.x, calm ? 0 : mouse.x, dt, 4); tip.y = ease(tip.y, calm ? 0 : mouse.y, dt, 4);
  const pitch = (v[4] + tip.y * 3) * RAD, yaw = (v[5] + tip.x * 5) * RAD;
  at.set(v[0], v[1], v[2]);
  camera.position.set(at.x - Math.sin(yaw) * Math.cos(pitch) * v[3], at.y + Math.sin(pitch) * v[3], at.z + Math.cos(yaw) * Math.cos(pitch) * v[3]);
  camera.lookAt(at);
  camera.setViewOffset(W, H, -v[7] * W, -v[6] * H, W, H);
  sun.position.set(v[0] - 7, 15, -6); sun.target.position.set(v[0], 0, 0);

  // On arrival the line falls and writes itself.
  if (intro < 1) {
    intro = Math.min(1, intro + dt / 3.4);
    const a = clamp(intro / 0.25), b = clamp((intro - 0.22) / 0.78) ** 1.6;
    fall.geometry.setDrawRange(0, Math.round((a * FALL) / FS) * FS); [[line, 0, 0.5], [dayLine, 0.5, 0.25], [ownLine, 0.75, 0.25]].forEach(([m, from, long]) => { const n = m.geometry.index.count, ring = n / m.geometry.parameters.tubularSegments; m.geometry.setDrawRange(0, Math.round((clamp((b - from) / long) * n) / ring) * ring); });
    if (a >= 1 && glow === 0 && intro < 0.4) glow = 1.4;
  }
  shower.visible = p < 0.6;
  glow = ease(glow, 0, dt, 6); glass.emissiveIntensity = glow * 0.9;
  for (const b of beads) {
    if (b.t < 0) { b.m.visible = false; continue; }
    const s0 = b.t * 34, s = s0 < HITS ? s0 : HITS + (s0 - HITS) * 0.42;
    if (s0 < HITS && (b.t + dt) * 34 >= HITS) glow = 1.2;
    b.t += dt; b.m.visible = intro > 0.3; alongLine(s, b.m.position);
    if (s > cum.at(-1) - 0.5 || b.t > 4.2) b.t = -1;
    b.m.scale.setScalar(s0 < HITS ? 1 : clamp(4.2 - b.t) );
  }
  if (sp > 1.6 && sp < 4.4) {
    const n = performance.now();
    for (let k = 0; k < MARKS; k++) { const h = k < count ? tall[k] * smooth((n - born[k]) / 260) : 0; M.compose(P.set(lerp(...MIN, when[k] / 60), LIFT, BASE - h / 2), Q, S.set(1, 1, Math.max(1e-4, h))); marks.setMatrixAt(k, M); }
    marks.instanceMatrix.needsUpdate = true;
  }
  let moved = warm < 2;
  for (let k = 0; k < 2; k++) { const q = calm ? steps[k] : ease(shown[k], steps[k], dt, 5); if (Math.abs(q - shown[k]) > 1e-3) moved = true; shown[k] = Math.abs(q - steps[k]) < 2e-3 ? steps[k] : q; }
  if (moved) drawDay();
  ring.position.x = TAIL + (calm ? 0 : Math.sin(now * 2) * 0.03) + tug * 0.9;
  renderer.render(scene, camera);
}
document.fonts.load(`700 20px ${FONT}`);
layout();
loop(frame);
