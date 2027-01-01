import * as T from "../vendor/three.js";
import { LAND } from "../vendor/land.js";
import { CUTOFF } from "./cutoff.js";
import { $, $$, calm, clamp, ease, lerp, liveFeed, loop, rest, rng, sectionAt, siteLinks, smooth } from "../shared/kit.js";
import { BINS, DAYS, HOURS, SIGMA, SLOTS, five, sample, together } from "./record.js";

const ROSE = "#e6006f", INK = "#04253d", TAU = Math.PI * 2;
const say = siteLinks();
const canvas = $("#stage");
const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
renderer.toneMapping = T.NeutralToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene();
const FOV = 22, camera = new T.PerspectiveCamera(FOV, 1, 1, 60), FAR = 16;
camera.position.z = FAR;
{
  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.55;
}
const sun = new T.DirectionalLight("#fff6ea", 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.radius = 7;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.012;
Object.assign(sun.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 0.5, far: 8 });

/* ---------- The dial: an enamel plate in a rim, with the Earth set in its middle ---------- */
const dial = new T.Group();
scene.add(dial);
dial.add(sun, sun.target);
sun.position.set(-1.7, 2.4, 3.6);

const enamel = new T.MeshPhysicalMaterial({ color: "#f7fbfd", roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.25 });
const metal = new T.MeshPhysicalMaterial({ color: "#eef5f9", roughness: 0.2, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 });
{
  const plate = new T.Mesh(new T.RingGeometry(0.445, 1.005, 160, 1), enamel);
  plate.receiveShadow = true;
  // A rim with a rounded section, and the collar the Earth sits in.
  const rim = new T.Mesh(new T.TorusGeometry(1.035, 0.042, 24, 200), metal);
  rim.castShadow = rim.receiveShadow = true;
  const body = new T.Mesh(new T.CylinderGeometry(1.02, 1.05, 0.14, 160, 1, false), metal);
  body.rotation.x = Math.PI / 2;
  body.position.z = -0.09;
  const collar = new T.Mesh(new T.TorusGeometry(0.452, 0.012, 16, 160), metal);
  collar.castShadow = collar.receiveShadow = true;
  dial.add(plate, rim, body, collar);
  const under = new T.Mesh(new T.PlaneGeometry(3.4, 3.4), new T.MeshBasicMaterial({ map: blot(), transparent: true, depthWrite: false }));
  under.position.set(0.1, -0.2, -0.5);
  dial.add(under);
}
function blot() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d"), r = g.createRadialGradient(128, 128, 62, 128, 128, 112);
  r.addColorStop(0, "#04416b88"); r.addColorStop(0.5, "#04416b33"); r.addColorStop(1, "#04416b00");
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return new T.CanvasTexture(c);
}

/* Angles run clockwise from the top, with a gap there for the scale. */
const GAP = 0.13, angle = (t) => GAP + t * (TAU - 2 * GAP);
const at = (a, r) => [Math.sin(a) * r, Math.cos(a) * r];
const FACE = 2048;
function face(draw) {
  const c = document.createElement("canvas"); c.width = c.height = FACE;
  const g = c.getContext("2d");
  g.translate(FACE / 2, FACE / 2);
  const k = FACE / 2;
  const tick = (a, r0, r1, w, color = INK) => {
    const [x0, y0] = at(a, r0 * k), [x1, y1] = at(a, r1 * k);
    g.strokeStyle = color; g.lineWidth = w * k; g.beginPath(); g.moveTo(x0, -y0); g.lineTo(x1, -y1); g.stroke();
  };
  const ring = (r, w, color, a0 = 0, a1 = TAU) => { g.strokeStyle = color; g.lineWidth = w * k; g.beginPath(); g.arc(0, 0, r * k, a0 - Math.PI / 2, a1 - Math.PI / 2); g.stroke(); };
  /** Text along the ring, upright: the lower half reads from the inside. */
  const text = (s, a, r, size, weight = 500, color = INK) => {
    g.font = `${weight} ${size * k}px Geologica, sans-serif`; g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle";
    const low = Math.cos(a) < -0.05, widths = [...s].map((ch) => g.measureText(ch).width), full = widths.reduce((p, q) => p + q, 0);
    let b = a - ((low ? -1 : 1) * full) / 2 / (r * k);
    [...s].forEach((ch, i) => {
      const step = (low ? -1 : 1) * (widths[i] / 2 / (r * k));
      b += step;
      const [x, y] = at(b, r * k);
      g.save(); g.translate(x, -y); g.rotate(b + (low ? Math.PI : 0)); g.fillText(ch, 0, 0); g.restore();
      b += step;
    });
  };
  draw({ g, k, tick, ring, text });
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  const m = new T.Mesh(new T.CircleGeometry(1, 128), new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.position.z = 0.002;
  m.visible = false;
  dial.add(m);
  return m;
}
const BASE = 0.755, GAIN = 5; // radius of "no change" and radius per unit of change
const HAIR = "#0a6fb82e";
let faces;
function makeFaces() {
  const days = (scale) => ({ tick, ring, text, g, k }) => {
    for (let i = 0; i <= DAYS * 24; i++) {
      const day = i % 24 === 0, six = i % 6 === 0;
      tick(angle(i / (DAYS * 24)), day ? 0.905 : six ? 0.94 : 0.952, 0.975, day ? 0.006 : 0.0025, day || six ? INK : "#04253d88");
      if (day && i < DAYS * 24) tick(angle(i / (DAYS * 24)), 0.5, 0.9, 0.0018, HAIR);
    }
    for (let d = 0; d < DAYS; d++) text(d ? String(d + 1) : "day 1", angle((d + 0.5) / DAYS), 0.925, 0.046, 540);
    if (scale) for (const v of [-0.04, -0.02, 0, 0.02]) {
      ring(BASE + GAIN * v, v ? 0.0018 : 0.003, v ? HAIR : "#0a6fb870", GAP, TAU - GAP);
      g.font = `540 ${0.032 * k}px Geologica`; g.fillStyle = "#0b3f63"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(v ? `${v > 0 ? "+" : "−"}${Math.abs(v * 100)}%` : "usual", 0, -(BASE + GAIN * v) * k);
    }
    else for (let r = 0.55; r < 0.9; r += 0.05) ring(r, 0.0018, HAIR, GAP, TAU - GAP);
  };
  faces = [
    face(days(true)),
    face(({ tick, ring, text }) => {
      for (let i = 0; i <= 180; i++) {
        const whole = i % 10 === 0, five = i % 50 === 0;
        tick(gvAngle(i / 10), five ? 0.84 : whole ? 0.88 : 0.93, 0.965, five ? 0.012 : whole ? 0.006 : 0.0025, INK);
      }
      for (const v of [0, 5, 10, 15]) text(String(v), gvAngle(v), 0.765, 0.105, 420);
      text("GV", Math.PI, 0.72, 0.075, 420);
      ring(0.965, 0.004, INK, gvAngle(0), gvAngle(18));
      text("weak rays enter", gvAngle(2.4), 0.6, 0.042, 480, "#0b3f63");
      text("only strong rays", gvAngle(15.4), 0.6, 0.042, 480, "#0b3f63");
    }),
    face(days(false)),
    face(days(true)),
    face(({ text }) => text("a storm on the Sun", angle(0.485), 0.555, 0.05, 600, ROSE)),
  ];
}
const gvAngle = (gv) => lerp(-2.3, 2.3, gv / 18);

/* ---------- The Earth ---------- */
const globe = new T.Group();
globe.scale.setScalar(0.44);
dial.add(globe);
function map(w, h, paint) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d");
  const land = () => { g.beginPath(); for (const p of LAND) { for (let i = 0; i < p.length; i += 2) { const x = ((p[i] + 1800) / 3600) * w, y = ((900 - p[i + 1]) / 1800) * h; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); } };
  paint(g, land, w, h);
  const t = new T.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}
const color = map(4096, 2048, (g, land, w, h) => {
  const sea = g.createLinearGradient(0, 0, 0, h);
  sea.addColorStop(0, "#5cc6f0"); sea.addColorStop(0.5, "#0b86cf"); sea.addColorStop(1, "#5cc6f0");
  g.fillStyle = sea; g.fillRect(0, 0, w, h);
  g.strokeStyle = "#ffffff30"; g.lineWidth = 2;
  for (let i = 1; i < 24; i++) { g.beginPath(); g.moveTo((i * w) / 24, 0); g.lineTo((i * w) / 24, h); g.stroke(); }
  for (let i = 1; i < 12; i++) { g.beginPath(); g.moveTo(0, (i * h) / 12); g.lineTo(w, (i * h) / 12); g.stroke(); }
  land(); g.lineJoin = "round"; g.strokeStyle = "#ffffff38"; g.lineWidth = 16; g.stroke();
  g.fillStyle = "#fdfefe"; g.fill("evenodd");
});
color.colorSpace = T.SRGBColorSpace;
const relief = map(2048, 1024, (g, land, w, h) => { g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.filter = "blur(1.5px)"; land(); g.fillStyle = "#fff"; g.fill("evenodd"); });
const ball = new T.Mesh(new T.SphereGeometry(1, 128, 96), new T.MeshPhysicalMaterial({ map: color, bumpMap: relief, bumpScale: 3, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.2 }));
ball.castShadow = ball.receiveShadow = true;
globe.add(ball);

/** Cutoff rigidity at a place, from the grid traced every ten degrees. */
function cutoffAt(lat, lon) {
  const y = clamp((lat + 80) / 10, 0, 15.999), x = (((lon + 180) % 360) + 360) % 360 / 10, j = Math.floor(y), i = Math.floor(x), u = smooth(x - i) * 0.35 + (x - i) * 0.65, v = y - j;
  const f = (r, c) => CUTOFF[r * 36 + (c % 36)];
  return lerp(lerp(f(j, i), f(j, i + 1), u), lerp(f(j + 1, i), f(j + 1, i + 1), u), v);
}
const shield = (() => {
  const stops = [[0, 214, 243, 255], [4, 112, 206, 245], [8, 22, 140, 214], [12, 60, 60, 190], [15, 170, 20, 140], [18, 236, 0, 104]];
  const t = map(1440, 720, (g, land, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = cutoffAt(90 - ((y + 0.5) / h) * 180, ((x + 0.5) / w) * 360 - 180);
      const q = Math.floor(v) + 0.5; // one tone for each GV, like the contours of a map
      let s = 0; while (s < stops.length - 2 && q > stops[s + 1][0]) s++;
      const [a, r0, g0, b0] = stops[s], [b, r1, g1, b1] = stops[s + 1], k = clamp((q - a) / (b - a)), o = (y * w + x) * 4;
      im.data[o] = lerp(r0, r1, k); im.data[o + 1] = lerp(g0, g1, k); im.data[o + 2] = lerp(b0, b1, k); im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    land(); g.strokeStyle = "#ffffffe6"; g.lineWidth = 2; g.stroke(); g.fillStyle = "#ffffff30"; g.fill("evenodd");
  });
  t.colorSpace = T.SRGBColorSpace;
  const m = new T.Mesh(new T.SphereGeometry(1.004, 128, 96), new T.MeshPhysicalMaterial({ map: t, transparent: true, opacity: 0, roughness: 0.45, clearcoat: 0.7, clearcoatRoughness: 0.2 }));
  globe.add(m);
  return m;
})();

const RAD = Math.PI / 180;
const place = (lat, lon, r = 1) => new T.Vector3(Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.sin(lat * RAD), -Math.cos(lat * RAD) * Math.sin(lon * RAD)).multiplyScalar(r);
const inside = (lon, lat) => {
  let hit = false; const X = lon * 10, Y = lat * 10;
  for (const p of LAND) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (p[i + 1] > Y !== p[j + 1] > Y && X < ((p[j] - p[i]) * (Y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  return hit;
};

/* Detectors: pins on the Earth. The first is the real station; the others are simulated. */
const QUITO = [-0.2, -78.43], MAX = 1000;
const spots = [QUITO];
{
  const r = rng(12);
  // A few near the first station, so the instrument is seen growing from it.
  while (spots.length < 14) { const q = [QUITO[0] + r.normal() * 14, QUITO[1] + r.normal() * 13]; if (inside(q[1], q[0])) spots.push(q); }
  while (spots.length < MAX) { const q = [Math.asin(r.u() * 1.72 - 0.8) / RAD, r.u() * 360 - 180]; if (q[0] > -56 && q[0] < 72 && inside(q[1], q[0])) spots.push(q); }
}
const pinGeo = new T.SphereGeometry(1, 14, 10);
const pins = new T.InstancedMesh(pinGeo, new T.MeshStandardMaterial({ color: ROSE, roughness: 0.35, emissive: ROSE, emissiveIntensity: 0.25 }), MAX + 40);
pins.instanceMatrix.setUsage(T.DynamicDrawUsage);
globe.add(pins);
const size = new Float32Array(MAX + 40), flash = new Float32Array(MAX + 40), where = spots.map((s) => place(...s, 1.004));
const M = new T.Matrix4(), Q = new T.Quaternion(), S = new T.Vector3();
let planted = 0;
/** Rays that reach a pin when it counts. */
const RAYS = 90, rayPos = new Float32Array(RAYS * 6), rays = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: ROSE, transparent: true, opacity: 0.85 }));
rays.geometry.setAttribute("position", new T.BufferAttribute(rayPos, 3).setUsage(T.DynamicDrawUsage));
rays.frustumCulled = pins.frustumCulled = false;
globe.add(rays);
const falling = [];

/* ---------- The needle and the reticle ---------- */
const needle = new T.Group();
{
  const s = new T.Shape(); s.moveTo(-0.014, 0.47); s.lineTo(-0.005, 0.93); s.lineTo(0.005, 0.93); s.lineTo(0.014, 0.47);
  const m = new T.Mesh(new T.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: false }), new T.MeshStandardMaterial({ color: ROSE, roughness: 0.4 }));
  m.position.z = 0.05; m.castShadow = true;
  needle.add(m);
  dial.add(needle);
}
const reticle = new T.Mesh(new T.RingGeometry(0.034, 0.041, 48), new T.MeshBasicMaterial({ color: "#fff", transparent: true, toneMapped: false, depthTest: false }));
reticle.position.z = 0.46; reticle.renderOrder = 5;
dial.add(reticle);

/* ---------- Traces: ribbons of ink on the plate ---------- */
function ribbon(points, color, z) {
  const g = new T.BufferGeometry(), pos = new Float32Array(points * 12), idx = [];
  for (let i = 0; i < points - 1; i++) { const o = i * 4; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
  g.setAttribute("position", new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage)); g.setIndex(idx);
  const mat = new T.MeshBasicMaterial({ color, transparent: true, toneMapped: false, side: T.DoubleSide });
  const m = new T.Mesh(g, mat), sh = new T.Mesh(g, new T.MeshBasicMaterial({ color: "#04416b", transparent: true, opacity: 0.16, side: T.DoubleSide, depthWrite: false }));
  m.position.z = z; sh.position.set(0.006, -0.009, 0.003);
  m.frustumCulled = sh.frustumCulled = false; m.renderOrder = 2; sh.renderOrder = 1;
  dial.add(sh, m);
  return {
    set(n, radius, width, t0 = 0, t1 = 1) {
      let k = 0, px, py;
      for (let i = 0; i < n; i++) {
        const a = angle(lerp(t0, t1, i / (n - 1))), r = radius(i), x = Math.sin(a) * r, y = Math.cos(a) * r;
        if (i) {
          let dx = x - px, dy = y - py; const l = Math.hypot(dx, dy) || 1; dx = (dx / l) * width / 2; dy = (dy / l) * width / 2;
          const e = 0.35;
          pos.set([px - dy - dx * e, py + dx - dy * e, 0, px + dy - dx * e, py - dx - dy * e, 0, x - dy + dx * e, y + dx + dy * e, 0, x + dy + dx * e, y - dx + dy * e, 0], k); k += 12;
        }
        px = x; py = y;
      }
      g.setDrawRange(0, Math.max(0, n - 1) * 6);
      g.attributes.position.needsUpdate = true;
    },
    alpha(a) { mat.opacity = a; sh.material.opacity = 0.16 * a; m.visible = sh.visible = a > 0.01; },
  };
}
const main = ribbon(BINS, ROSE, 0.012);
const FIVE_COLORS = ["#e6006f", "#0a6fb8", "#04253d", "#00a3b8", "#8a4fd0"];
const lines = FIVE_COLORS.map((c, i) => ribbon(SLOTS, c, 0.01 + i * 0.001));
const piece = ribbon(HOURS, ROSE, 0.014), whole = ribbon(HOURS, "#7fb2cf", 0.01);
const wedge = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ color: ROSE, transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false }));
wedge.position.z = 0.004;
dial.add(wedge);

/* ---------- 1. Together ---------- */
const many = $("#many"), nOut = $("#n"), nWord = $("#nWord"), nSays = $("#nSays");
const toN = (v) => Math.round(1000 ** (v / 1000));
let n = 1, drawn = -1, touched = calm, demo = 0;
const values = new Float32Array(BINS);
if (calm) many.value = 880;
function showN() {
  n = toN(+many.value);
  nOut.textContent = n.toLocaleString("en"); nWord.textContent = n === 1 ? "detector" : "detectors";
  const spread = (SIGMA / Math.sqrt(n)) * 100;
  nSays.textContent = (n < 12 ? (n === 1 ? "Alone, it hears mostly chance" : "Chance begins to cancel out") : n < 120 ? "Something is there, near day 5" : "A storm on the Sun passed by, and all of them felt it") + `. ±${spread < 0.1 ? spread.toFixed(2) : spread.toFixed(1)}%`;
}
many.addEventListener("input", () => { touched = true; showN(); });
showN();

/* ---------- 2. Places ---------- */
const CITIES = [["Quito", ...QUITO], ["São Paulo", -23.5, -46.6], ["Mexico City", 19.4, -99.1], ["Oslo", 59.9, 10.8], ["Nairobi", -1.3, 36.8], ["Bangkok", 13.8, 100.5]];
const look = { lat: 6, lon: -70 }, aim = { lat: 6, lon: -70 };
let turned = false, city = null;
const cityBox = $("#cities");
CITIES.forEach(([name, lat, lon], i) => {
  const b = document.createElement("button");
  b.textContent = name; b.setAttribute("aria-pressed", "false");
  b.addEventListener("click", () => { aim.lat = lat; aim.lon = look.lon + ((((lon - look.lon) % 360) + 540) % 360) - 180; city = i; turned = true; marks(); });
  cityBox.append(b);
});
const marks = () => [...cityBox.children].forEach((b, i) => b.setAttribute("aria-pressed", String(i === city)));
let gv = 12.4;
const gvOut = $("#gv"), gvSays = $("#gvSays");
function showGv() {
  const lat = look.lat, lon = look.lon, now = cutoffAt(lat, lon);
  gv = now;
  gvOut.textContent = now.toFixed(1);
  const name = city !== null && Math.abs(lat - CITIES[city][1]) < 0.6 ? CITIES[city][0] : null;
  gvSays.textContent = `is the least a ray needs to get through ${name ? `above ${name}` : "here"}. ${now > 12 ? "One of the strongest shields on Earth." : now > 6 ? "The weaker ones are turned away." : now > 1.5 ? "Many weaker rays get in too." : "Almost everything gets in."}`;
}

/* ---------- 3. One ruler ---------- */
const buttons = $$(".steps button"), on = [0, 0, 0], shown = [0, 0, 0], rulerSays = $("#rulerSays");
const RAW = five([0, 0]), LIVE = five([1, 0]), AIR = five([0, 1]), BOTH = five([1, 1]);
const rulerText = () => { const k = on.reduce((a, b) => a + b, 0); rulerSays.textContent = k === 3 ? "Now they tell the same story, storm included." : k === 0 ? "Straight from the detectors, in counts a minute." : on[2] ? "Same scale. Some of the wobble is still each detector’s own." : on[0] && on[1] ? "Busy moments and weather are out. Their sizes still differ." : on[0] ? "Each busy moment is counted back in. Their sizes still differ." : "The weather is out. It was a small part, their sizes still differ."; };
buttons.forEach((b, i) => b.addEventListener("click", () => { on[i] ^= 1; b.setAttribute("aria-pressed", String(!!on[i])); rulerText(); }));
rulerText();
const rawRadius = (v) => 0.5 + 0.4 * clamp(Math.log(v / 70) / Math.log(330 / 70));
function drawFive() {
  lines.forEach((l, k) => l.set(SLOTS, (i) => {
    const [a, b, c] = shown;
    const v = lerp(lerp(RAW[k].v[i], LIVE[k].v[i], a), lerp(AIR[k].v[i], BOTH[k].v[i], a), b);
    const m = lerp(lerp(RAW[k].mean, LIVE[k].mean, a), lerp(AIR[k].mean, BOTH[k].mean, a), b);
    return lerp(rawRadius(v), clamp(BASE - 0.02 + 5 * (v / m - 1), 0.5, 0.9), smooth(c));
  }, 0.0085));
}

/* ---------- 4. A piece of the record ---------- */
const from = $("#from"), to = $("#to"), cite = $("#cite");
const mean = sample.reduce((a, s) => a + s.counts / s.live, 0) / HOURS;
const sampleR = (h) => BASE + GAIN * (sample[h].counts / sample[h].live / mean - 1);
const cut = { a: 66, b: 150 };
const day = (h) => `day ${Math.floor(h / 24) + 1}, ${String(h % 24).padStart(2, "0")}:00`;
function showCut() {
  let a = +from.value, b = +to.value;
  if (b - a < 6) { if (document.activeElement === from) a = Math.max(0, b - 6); else b = Math.min(240, a + 6); }
  if (b - a < 6) { a = 0; b = Math.max(6, b); }
  from.value = a; to.value = b; cut.a = a; cut.b = b;
  cite.textContent = `Sample station, MuonHub, data from ${day(a)} to ${b === 240 ? "day 10, 24:00" : day(b)}, licensed CC BY 4.0.`;
  piece.set(b - a, (i) => sampleR(a + i), 0.013, a / (HOURS - 1), (b - 1) / (HOURS - 1));
  wedge.geometry.dispose();
  wedge.geometry = new T.RingGeometry(0.47, 0.965, 96, 1, Math.PI / 2 - angle(b / 240), angle(b / 240) - angle(a / 240));
}
from.addEventListener("input", showCut); to.addEventListener("input", showCut);
$("#copy").addEventListener("click", async () => { try { await navigator.clipboard.writeText(cite.textContent); say("Citation copied"); } catch { getSelection().selectAllChildren(cite); say("The citation is selected, copy it with Ctrl C"); } });
$("#save").addEventListener("click", () => {
  const rows = ["# Simulated sample record, not a measurement. Charged-particle counts as recorded.", "hour,counts,live_seconds", ...sample.slice(cut.a, cut.b).map((s) => `${s.hour},${s.counts},${s.live}`)];
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" })), download: "muonhub-sample-simulated.csv" });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  say(`${cut.b - cut.a} hours downloaded`);
});

/* ---------- Where the dial stands in each section ---------- */
const sections = $$("main > .s");
let W = 1, H = 1, poses = [];
function layout() {
  W = innerWidth; H = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  const tall = W <= 820;
  const d = tall ? Math.min(W * 0.88, H * 0.44) : Math.min(H * 0.86, W * 0.5);
  // x, y of the centre, diameter (px), tilt about x and y
  poses = tall
    ? [[W / 2, H * 0.31, d, 0, 0], [W / 2, H * 0.31, d, 0, 0], [W / 2, H * 0.31, d, 0, 0], [W / 2, H * 0.31, d, 0, 0], [W / 2, H * 0.27, d, 0, 0]]
    : [[W * 0.695, H * 0.51, d, -0.1, -0.2], [W * 0.3, H * 0.52, d, -0.08, 0.2], [W * 0.7, H * 0.52, d, -0.1, -0.16], [W * 0.29, H * 0.52, d, -0.08, 0.2], [W * 0.75, H * 0.6, d * 1.28, -0.12, -0.24]];
}
addEventListener("resize", layout);
const pose = [0, 0, 1, 0, 0], tip = { x: 0, y: 0 };

/* ---------- Touching the dial ---------- */
const caster = new T.Raycaster(), mouse = new T.Vector2();
const under = (e, thing) => { mouse.set((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2); caster.setFromCamera(mouse, camera); return caster.intersectObject(thing)[0]; };
let drag = null;
addEventListener("pointermove", (e) => {
  tip.x = e.clientX / W - 0.5; tip.y = e.clientY / H - 0.5;
  if (drag) {
    const px = (0.44 * pose[2]) / 2;
    aim.lon = drag.lon - ((e.clientX - drag.x) / px / RAD) * 0.9;
    aim.lat = clamp(drag.lat + ((e.clientY - drag.y) / px / RAD) * (e.pointerType === "touch" ? 0 : 0.9), -78, 78);
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) { drag.moved = true; city = null; marks(); turned = true; }
  } else if (e.target === document.body || e.target.closest?.("main,canvas")) document.body.style.cursor = !e.target.closest("button,a,input,p,h1,h2,blockquote") && under(e, ball) ? "grab" : "";
});
addEventListener("pointerdown", (e) => {
  if (e.target.closest("button,a,input,label,p,h1,h2,ol,blockquote,header,footer")) return;
  if (under(e, ball)) { drag = { x: e.clientX, y: e.clientY, lat: aim.lat, lon: aim.lon, moved: false }; if (e.pointerType !== "touch") e.preventDefault(); }
});
addEventListener("pointercancel", () => (drag = null));
addEventListener("pointerup", (e) => {
  if (drag && !drag.moved && (scenePos < 0.5 || scenePos > 3.5)) plant(e);
  drag = null;
});
/** A press on the Earth sets a detector there. */
function plant(e) {
  const hit = under(e, ball);
  if (!hit) return;
  const p = globe.worldToLocal(hit.point.clone()).normalize(), i = MAX + (planted++ % 40);
  where[i] = p.multiplyScalar(1.004); size[i] = 0.001; flash[i] = 1.6;
  if (scenePos < 0.5) { touched = true; many.value = Math.min(1000, +many.value + 60); showN(); }
  else say("Your station would stand here");
}

/* ---------- Frame ---------- */
let scenePos = 0, spin = 0, warm = 0, told = 0, seen = 1;
const live = $("#live");
liveFeed({ onParticle: () => { flash[0] = 1; ray(0); }, onTick: ({ count }) => { live.textContent = count; } });
function ray(i) {
  if (falling.length >= RAYS || !where[i]) return;
  const v = where[i].clone().normalize(), s = v.clone().add(new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.55)).normalize();
  falling.push({ i, to: v, dir: s, t: 0 });
}
function drawPins(dt, amount) {
  for (let i = 0; i < where.length; i++) {
    if (!where[i]) continue;
    const mine = i >= MAX, goal = (mine || i < amount) ? (i === 0 ? 0.03 : mine ? 0.026 : lerp(0.021, 0.013, clamp(Math.log10(Math.max(1, amount)) / 3))) : 0;
    if (Math.abs(size[i] - goal) < 1e-5 && flash[i] < 0.01 && warm > 4) continue;
    size[i] = ease(size[i], goal, dt, 9); flash[i] = ease(flash[i], 0, dt, 5);
    M.compose(where[i], Q, S.setScalar(Math.max(1e-6, size[i] * (1 + flash[i] * 1.3)))); pins.setMatrixAt(i, M);
  }
  pins.count = MAX + 40; pins.instanceMatrix.needsUpdate = true;
}
for (let i = 0; i < MAX + 40; i++) { M.makeScale(1e-6, 1e-6, 1e-6); pins.setMatrixAt(i, M); }

function frame(now, dt) {
  warm++;
  scenePos = sectionAt(sections);
  const p = rest(scenePos), i = Math.min(sections.length - 2, Math.floor(p)), t = p - i;
  for (let k = 0; k < 5; k++) pose[k] = lerp(poses[i][k], poses[i + 1][k], t);
  const unit = (2 * FAR * Math.tan((FOV / 2) * RAD)) / H;
  dial.position.set((pose[0] - W / 2) * unit, (H / 2 - pose[1]) * unit, 0);
  dial.scale.setScalar(((pose[2] / 2) * unit) / 1.08);
  dial.rotation.set(pose[3] + (calm ? 0 : tip.y * 0.1), pose[4] + (calm ? 0 : tip.x * 0.14), 0);
  const show = (k) => clamp(1.25 - Math.abs(p - k) * 2.5);
  const s = [show(0), show(1), show(2), show(3), show(4)];

  // Scene 1: it grows by itself once, until someone takes the slider.
  if (!touched && scenePos < 0.4) {
    demo += dt;
    if (demo > 1.4) { many.value = 880 * smooth((demo - 1.4) / 7.5); showN(); if (demo > 9) touched = true; }
  }
  const first = Math.max(s[0], s[4]);
  main.alpha(first);
  // The last scene shows the instrument as it can become.
  seen = scenePos > 2 ? Math.max(n, 437) : n;
  if (first > 0.01 && drawn !== seen) { together(seen, values); main.set(BINS, (b) => clamp(BASE + GAIN * values[b], 0.475, 0.9), seen < 30 ? 0.0042 : lerp(0.0042, 0.0135, clamp(Math.log10(seen / 30) / 1.2))); drawn = seen; }

  faces[0].material.opacity = first; faces[1].material.opacity = s[1]; faces[2].material.opacity = s[2] * (1 - shown[2]); faces[3].material.opacity = Math.max(s[3], s[2] * shown[2]);
  told = ease(told, seen > 40 ? 1 : 0, dt, 3); faces[4].material.opacity = Math.max(first * told, s[2] * smooth(Math.min(...shown)));
  for (const f of faces) f.visible = f.material.opacity > 0.01;

  // Scene 2: the needle reads the place under the reticle.
  shield.material.opacity = s[1]; shield.visible = s[1] > 0.01;
  needle.visible = reticle.visible = s[1] > 0.05; needle.scale.setScalar(Math.max(0.01, smooth(s[1]))); reticle.material.opacity = s[1];
  if (s[1] > 0.02) { showGv(); needle.rotation.z = ease(needle.rotation.z, -gvAngle(gv), dt, 9); }

  // Scene 3
  let moved = false;
  for (let k = 0; k < 3; k++) { const v = calm ? on[k] : ease(shown[k], on[k], dt, 4.5); if (Math.abs(v - shown[k]) > 1e-4) moved = true; shown[k] = v; }
  if (moved || warm < 3) drawFive();
  lines.forEach((l) => l.alpha(s[2]));

  // Scene 4
  whole.alpha(s[3]); piece.alpha(s[3]); wedge.material.opacity = 0.13 * s[3]; wedge.visible = s[3] > 0.01;

  // The Earth turns slowly, faces Quito in the scenes that speak of it, and follows the hand.
  if (!drag) {
    if (!calm && !turned) { spin += dt; }
    const home = p > 0.5 && p < 3.5;
    if (!turned) { aim.lon = home ? -78.4 : -70 + Math.sin(spin * 0.07) * 26; aim.lat = home ? -0.2 : 8; }
    if (!turned && home && city === null && p < 1.6) { city = 0; marks(); }
    if (turned && (p < 0.5 || p > 1.7) ) { turned = false; city = null; aim.lon = ((aim.lon + 540) % 360) - 180; look.lon = ((look.lon + 540) % 360) - 180; }
  }
  look.lat = ease(look.lat, aim.lat, dt, drag ? 14 : 3); look.lon = ease(look.lon, aim.lon, dt, drag ? 14 : 3);
  globe.rotation.x = look.lat * RAD;
  for (const c of globe.children) c.rotation.y = (-90 - look.lon) * RAD;

  drawPins(dt, s[1] > 0.5 || s[3] > 0.5 ? 1 : s[2] > 0.5 ? 5 : seen);
  if (!calm && Math.random() < dt * Math.min(26, 1.2 * Math.sqrt(seen)) && first > 0.5) { const k = 1 + Math.floor(Math.random() * (seen - 1)); if (k < seen) { flash[k] = 1; ray(k); } }
  for (let k = falling.length - 1; k >= 0; k--) if ((falling[k].t += dt / 0.32) > 1.5) falling.splice(k, 1);
  for (let k = 0; k < RAYS; k++) {
    const f = falling[k];
    if (!f) { rayPos.fill(0, k * 6, k * 6 + 6); continue; }
    const h0 = Math.max(0, 1 - f.t) * 1.1, h1 = Math.max(0, 1.5 - f.t) * 0.55 + h0 * 0.6;
    for (let c = 0; c < 3; c++) { const d = "xyz"[c]; rayPos[k * 6 + c] = f.to[d] * 1.01 + f.dir[d] * h0; rayPos[k * 6 + 3 + c] = f.to[d] * 1.01 + f.dir[d] * h1; }
  }
  rays.geometry.attributes.position.needsUpdate = true;
  renderer.render(scene, camera);
}

layout();
document.fonts.load("500 20px Geologica").finally(() => {
  makeFaces();
  whole.set(HOURS, sampleR, 0.006);
  showCut();
  loop(frame);
});
