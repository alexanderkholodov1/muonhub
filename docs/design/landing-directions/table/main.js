import * as T from "../vendor/three.js";
import { LAND } from "../vendor/land.js";
import { $, $$, RATE, calm, clamp, ease, lerp, loop, rest, rng, sectionAt, siteLinks, smooth, storm } from "../shared/kit.js";

/* The world: every five degrees of land is a table 30 units wide, with a hole every half unit. Ours is Quito's, at 0, 0. */
const TEAL = "#00a59b", DEEP = "#04696a", AMBER = "#ffb300", INK = "#06302f", RAD = Math.PI / 180, FONT = "Gabarito, sans-serif";
const SIZE = 30, PITCH = 30.7, STEP = 5, HOLE = 0.5;
const say = siteLinks();
const renderer = new T.WebGLRenderer({ canvas: $("#stage"), antialias: true, powerPreference: "high-performance" });
renderer.toneMapping = T.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene(), FOV = 24, camera = new T.PerspectiveCamera(FOV, 1, 1, 9000);
scene.background = new T.Color("#dff5f1");
scene.fog = new T.Fog("#dff5f1", 60, 200);
{
  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.6;
}
const sun = new T.DirectionalLight("#fffaf2", 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 1, far: 60 });
scene.add(sun, sun.target);

/* ---------- Tables ---------- */
const X = (lon) => ((lon + 77.5) / STEP) * PITCH, Z = (lat) => (-(lat + 2.5) / STEP) * PITCH;
const cells = [];
{
  // A place gets a table when land covers part of its square.
  const inside = (lon, lat) => { let hit = false; const x = lon * 10, y = lat * 10; for (const p of LAND) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit; return hit; };
  for (let lat = -52.5; lat <= 77.5; lat += STEP) for (let lon = -177.5; lon < 180; lon += STEP) {
    let k = 0; for (const a of [-1.5, 0, 1.5]) for (const b of [-1.5, 0, 1.5]) if (inside(lon + a, lat + b)) k++;
    if (k >= 4 || (lon === -77.5 && lat === -2.5) || (lon === -82.5 && Math.abs(lat + 2.5) < 6)) cells.push({ lat, lon, x: X(lon), z: Z(lat) });
  }
}
const top = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, 128, 128);
  const r = g.createRadialGradient(64, 58, 2, 64, 64, 15); r.addColorStop(0, "#4d8783"); r.addColorStop(0.75, "#86b3af"); r.addColorStop(1, "#c4dedb");
  g.fillStyle = "#d9ebe8"; g.beginPath(); g.arc(64, 64, 18, 0, 7); g.fill(); g.fillStyle = r; g.beginPath(); g.arc(64, 64, 14, 0, 7); g.fill();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(SIZE / HOLE, SIZE / HOLE); t.anisotropy = 16;
  return t;
})();
const enamel = new T.MeshStandardMaterial({ map: top, roughness: 0.42 }), edge = new T.MeshStandardMaterial({ color: "#bfeae5", roughness: 0.5 });
const tables = new T.InstancedMesh(new T.BoxGeometry(SIZE, 0.6, SIZE), [edge, edge, enamel, edge, edge, edge], cells.length);
tables.receiveShadow = true; tables.frustumCulled = false;
scene.add(tables);
const lift = new Float32Array(cells.length), wish = new Float32Array(cells.length), WHITE = new T.Color("#ffffff"), GOLD = new T.Color("#ffb300"), tint = new T.Color();
const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(1, 1, 1);
const home = cells.findIndex((c) => c.x === 0 && c.z === 0);
function setTable(i) { const c = cells[i]; M.compose(P.set(c.x, -0.3 + lift[i] * 26, c.z), Q, S.set(1, 1 + lift[i] * 88, 1)); if (i === home) M.makeTranslation(0, -0.3, 0); tables.setMatrixAt(i, M); tables.setColorAt(i, tint.copy(WHITE).lerp(GOLD, i === home ? homeGold : clamp(lift[i] * 1.2))); }
let homeGold = 0;
cells.forEach((_, i) => setTable(i));
const sea = new T.Mesh(new T.PlaneGeometry(12000, 9000), new T.MeshStandardMaterial({ color: "#12b5aa", roughness: 0.6 }));
sea.rotation.x = -Math.PI / 2; sea.position.y = -0.7; scene.add(sea);

// Seen from above, tables throw a shadow on the sea, and the ones in use send out rings.
const shade = new T.InstancedMesh(new T.BoxGeometry(SIZE, 0.1, SIZE), new T.MeshBasicMaterial({ color: "#07877f", transparent: true, opacity: 0 }), cells.length);
cells.forEach((c, i) => shade.setMatrixAt(i, M.makeTranslation(c.x + 9, -0.6, c.z + 12)));
shade.frustumCulled = false; scene.add(shade);
const RINGS = 24, rings = new T.InstancedMesh(new T.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.8, depthWrite: false, depthTest: false }), RINGS);
rings.frustumCulled = false; scene.add(rings);

/* ---------- Materials and small parts ---------- */
const mat = (color, more = {}) => new T.MeshPhysicalMaterial({ color, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25, ...more });
const white = mat("#f8fcfb"), ink = mat("#0b3f3e"), teal = mat(TEAL), amber = mat(AMBER), steel = mat("#c9dcd9", { metalness: 0.5, roughness: 0.3 });
const part = (parent, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
const box = (w, h, d, r = 0.08) => new T.RoundedBoxGeometry(w, h, d, 3, r), rod = (r, h, n = 32) => new T.CylinderGeometry(r, r, h, n);
/** The piece of plastic that flashes; each has its own glow. */
const slab = (g, x, y, z, w = 1.7, h = 0.34) => part(g, box(w, h, w, 0.05), new T.MeshPhysicalMaterial({ color: "#ffc53d", roughness: 0.12, transparent: true, opacity: 0.86, clearcoat: 1, emissive: "#ff9d00", emissiveIntensity: 0.12 }), x, y, z);

const build = {
  detector(g) { // a CosmicWatch-type counter: electronics below, the plastic above
    part(g, box(2.1, 0.62, 2.1), white, 0, 0.33, 0);
    part(g, new T.PlaneGeometry(0.95, 0.36), ink, -0.32, 0.34, 1.056);
    const led = part(g, new T.SphereGeometry(0.075, 16, 12), new T.MeshStandardMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 0.2 }), 0.7, 0.34, 1.05);
    for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) part(g, rod(0.06, 0.24, 12), steel, x, 0.72, z);
    const s = slab(g, 0, 1.0, 0);
    return { slabs: [s], led, h: 1.2, color: "#e58f00", name: "Particles" };
  },
  muograph(g) { // two crossed grids that see where each particle comes from
    part(g, box(3.3, 0.3, 1.5), ink, 0, 0.16, 0);
    g.rotation.y = -0.85;
    const head = new T.Group(); head.position.set(0, 1.95, 0); head.rotation.z = 0.42; g.add(head);
    part(g, rod(0.16, 1.5), steel, 0, 0.95, 0);
    part(head, rod(0.09, 2.6), steel, 0, 0, 0, 0, 0, Math.PI / 2);
    const slabs = [];
    for (const x of [-1.15, 1.15]) {
      for (const [w, h, y, z] of [[0.2, 0.14, 1.08, 0], [0.2, 0.14, -1.08, 0]]) part(head, box(w, h, 2.3, 0.04), white, x, y, z);
      for (const z of [-1.08, 1.08]) part(head, box(0.2, 2.3, 0.14, 0.04), white, x, 0, z);
      for (let i = 0; i < 5; i++) { part(head, box(0.09, 2.1, 0.27, 0.02), teal, x - 0.05, 0, -0.8 + i * 0.4); part(head, box(0.09, 0.27, 2.1, 0.02), amber, x + 0.05, -0.8 + i * 0.4, 0); }
    }
    return { slabs, h: 2, head, color: DEEP, name: "Directions" };
  },
  ground(g) { // a seismometer
    for (let i = 0; i < 3; i++) part(g, rod(0.11, 0.2, 16), steel, Math.cos(i * 2.094) * 0.8, 0.1, Math.sin(i * 2.094) * 0.8);
    part(g, rod(1.05, 0.24, 48), ink, 0, 0.3, 0); part(g, rod(0.86, 0.9, 48), teal, 0, 0.85, 0); part(g, new T.SphereGeometry(0.86, 40, 16, 0, 7, 0, Math.PI / 2), teal, 0, 1.3, 0).scale.y = 0.35;
    part(g, new T.TorusGeometry(0.3, 0.06, 12, 32, Math.PI), steel, 0, 1.56, 0);
    return { slabs: [], h: 1.6, color: TEAL, name: "Ground" };
  },
  air(g) { // a barometer
    part(g, box(1.5, 0.24, 1.2), ink, 0, 0.13, 0);
    const f = new T.Group(); f.position.set(0, 1.15, 0); f.rotation.x = -0.32; g.add(f);
    part(f, rod(0.92, 0.36, 48), white, 0, 0, 0, Math.PI / 2); part(f, new T.TorusGeometry(0.88, 0.07, 14, 48), steel, 0, 0, 0.18);
    for (let i = 0; i <= 10; i++) { const a = -2.2 + i * 0.44; part(f, new T.BoxGeometry(0.04, 0.16, 0.02), ink, Math.sin(a) * 0.68, Math.cos(a) * 0.68, 0.19, 0, 0, -a); }
    const needle = new T.Group(); needle.position.z = 0.22; f.add(needle); part(needle, new T.BoxGeometry(0.07, 0.72, 0.03), amber, 0, 0.25, 0); part(f, rod(0.1, 0.1, 20), ink, 0, 0, 0.22, Math.PI / 2);
    return { slabs: [], h: 1.6, needle, color: INK, name: "Air pressure" };
  },
};

/** An instrument on its coloured mat, with a cable to a panel. */
const things = [];
function thing(kind, x, z, matColor, panel) {
  const g = new T.Group(); g.position.set(x, 0, z); scene.add(g);
  const pad = part(g, box(3, 0.1, 3, 0.05), mat(matColor), 0, 0.05, 0);
  const body = new T.Group(); body.position.y = 0.1; g.add(body);
  const t = { kind, g, body, pad, ...build[kind](body), at: { x, z }, y: 0, up: 0, shake: 0, panel, data: [], rand: rng(200 + things.length), w: 0 };
  body.traverse((o) => (o.userData.t = t)); pad.userData.t = t;
  const c = new T.Mesh(new T.BufferGeometry(), mat(matColor)); c.castShadow = true; c.frustumCulled = false; scene.add(c); t.cable = c;
  things.push(t);
  return t;
}
/** Cables follow the holes, with rounded corners. */
function route(t) {
  const p = t.panel, a = { x: t.g.position.x, z: t.g.position.z }, pts = [];
  const nx = clamp(a.x, p.x - p.w / 2 + 0.6, p.x + p.w / 2 - 0.6), nz = clamp(a.z, p.z - p.d / 2 + 0.6, p.z + p.d / 2 - 0.6);
  const outX = Math.abs(a.x - p.x) - p.w / 2, outZ = Math.abs(a.z - p.z) - p.d / 2, y = 0.09;
  if (outX > outZ) { const ex = p.x + Math.sign(a.x - p.x) * (p.w / 2 - 0.1), m = (a.x + ex) / 2 + Math.sign(a.x - p.x) * 0.5; pts.push([a.x, a.z], [m, a.z], [m, nz], [ex, nz]); }
  else { const ez = p.z + Math.sign(a.z - p.z) * (p.d / 2 - 0.1), m = (a.z + ez) / 2 + Math.sign(a.z - p.z) * 0.5; pts.push([a.x, a.z], [a.x, m], [nx, m], [nx, ez]); }
  const v = [], R = 0.4;
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i]; if (!i || i === pts.length - 1) { v.push(new T.Vector3(x, y, z)); continue; }
    const cut = (q) => { const l = Math.hypot(q[0] - x, q[1] - z), r = Math.min(R, l / 2) / (l || 1); return [x + (q[0] - x) * r, z + (q[1] - z) * r]; };
    const s = cut(pts[i - 1]), e = cut(pts[i + 1]);
    for (let k = 0; k <= 6; k++) { const u = k / 6; v.push(new T.Vector3((1 - u) ** 2 * s[0] + 2 * u * (1 - u) * x + u * u * e[0], y, (1 - u) ** 2 * s[1] + 2 * u * (1 - u) * z + u * u * e[1])); }
  }
  const clean = v.filter((q, i) => !i || q.distanceTo(v[i - 1]) > 0.01);
  t.path = clean; t.cable.geometry.dispose();
  if (clean.length < 2) return;
  const curve = new (class extends T.Curve { getPoint(u, o = new T.Vector3()) { const n = clean.length - 1, f = clamp(u) * n, i = Math.min(n - 1, Math.floor(f)); return o.lerpVectors(clean[i], clean[i + 1], f - i); } getPointAt(u, o) { return this.getPoint(u, o); } })();
  t.cable.geometry = new T.TubeGeometry(curve, (clean.length - 1) * 2, 0.085, 8); t.curve = curve;
}

/* ---------- Panels: where every reading lands on the same clock ---------- */
function makePanel(x, z, w, d, title) {
  const c = document.createElement("canvas"); c.width = 1280; c.height = Math.round((1280 * d) / w);
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
  const g = new T.Group(); g.position.set(x, 0, z); scene.add(g);
  part(g, box(w + 0.5, 0.36, d + 0.5, 0.12), ink, 0, 0.18, 0);
  const face = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshBasicMaterial({ map: tex, toneMapped: false })); face.rotation.x = -Math.PI / 2; face.position.y = 0.371; g.add(face);
  return { x, z, w: w + 0.5, d: d + 0.5, g, tex, c, ctx: c.getContext("2d"), title, rows: [] };
}
const SPAN = 180; // samples across
function drawPanel(p, extra) {
  const { ctx: g, c } = p, W = c.width, Hh = c.height, n = Math.max(1, p.rows.length), head = p.title ? 92 : 34, rh = (Hh - head - 20) / n;
  g.fillStyle = "#fbfffe"; g.fillRect(0, 0, W, Hh);
  if (p.title) { g.fillStyle = INK; g.font = `850 58px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left"; g.fillText(p.title, 40, 56); g.font = `560 34px ${FONT}`; g.textAlign = "right"; g.fillStyle = DEEP; g.fillText("the same clock for all", W - 40, 58); }
  const L = 270, R = W - 40;
  g.fillStyle = "#0469691c"; for (let i = 0; i <= 12; i++) g.fillRect(lerp(L, R, i / 12) - 1, head, 2, Hh - head - 20);
  p.rows.forEach((t, k) => {
    const y0 = head + k * rh, mid = y0 + rh / 2;
    g.fillStyle = "#04696930"; g.fillRect(40, y0 + rh - 1, W - 80, 2);
    g.fillStyle = t.color; g.font = `720 ${Math.min(38, rh * 0.42)}px ${FONT}`; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(t.name, 40, mid);
    g.strokeStyle = g.fillStyle = t.color; g.lineWidth = 5; g.lineJoin = "round";
    const at = (i) => lerp(L, R, i / (SPAN - 1));
    if (t.kind === "detector" || t.kind === "muograph") { for (let i = 0; i < SPAN; i++) { const v = t.data[i]; if (v) g.fillRect(at(i) - 3, y0 + rh * 0.88 - v * rh * 0.74, 6, v * rh * 0.74); } }
    else { g.beginPath(); for (let i = 0; i < SPAN; i++) { const y = mid - (t.data[i] ?? 0) * rh * 0.42; i ? g.lineTo(at(i), y) : g.moveTo(at(i), y); } g.stroke(); }
    extra?.(g, t, k, y0, rh, at);
  });
  p.tex.needsUpdate = true;
}
const shared = makePanel(3.2, 1.1, 7.6, 4.3, "MuonHub");
const hero = [
  thing("detector", -3.4, 0.2, "#7fd8cf", shared), thing("muograph", 0.6, -4.6, AMBER, shared),
  thing("ground", 5.2, -4.8, "#7fd8cf", shared), thing("air", 9.8, -2.2, AMBER, shared),
];
shared.rows = [...hero];

/* ---------- Scene 2: a detector and its neighbour ---------- */
const BX = -1.5, BZ = 9.6, bench = makePanel(BX + 0.2, BZ + 3.1, 6.2, 2.3, "");
const A = thing("detector", BX - 1.8, BZ - 1.2, "#7fd8cf", bench), mates = [thing("detector", BX + 2, BZ - 1.2, AMBER, bench), thing("ground", BX + 2, BZ - 1.2, AMBER, bench), thing("air", BX + 2, BZ - 1.2, AMBER, bench)];
A.name = "Above"; mates[0].name = "Below"; 
let mate = 0, both = [], pressure = 0, pressGoal = 0, stamped = [];
const pairSays = $("#pairSays"), pairFine = $("#pairFine"), act = $("#act"), pairButtons = $$("#pairs .chips button");
const PAIRS = [
  ["Put one over the other. When both flash at the same instant, it was almost surely one particle, and now we know roughly where it came from.", "Send 20 particles", "Times closer than the clocks can tell apart may also be chance, and MuonHub estimates how many are. Simulated."],
  ["A truck goes by and everything shakes. The ground sensor feels it, so MuonHub marks that moment instead of trusting it blindly.", "Stamp on the floor", "It is a check on the detector. It does not predict earthquakes. Simulated."],
  ["More air above means fewer particles arrive. With the barometer beside it, that effect can be measured and taken out.", "Raise the pressure", "Simulated, and exaggerated to be seen. The real one is around 0.1 or 0.2% for each hPa."],
];
function choose(k) {
  mate = k; both = []; stamped = []; pressGoal = 0;
  pairButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === k)));
  [pairSays.textContent, act.textContent, pairFine.textContent] = PAIRS[k];
  mates.forEach((m, i) => { m.on = i === k; if (i === k) m.y = calm ? 0 : 7; });
  A.name = k ? "Particles" : "Above"; bench.rows = [A, mates[k]]; pressure = 0;
  // The paper already holds a while of record, so a change is seen against it.
  A.data = Array.from({ length: SPAN }, () => (k && Math.random() < (k === 2 ? 0.5 : 0.18) ? 0.3 + Math.random() * 0.65 : 0)); mates[k].data = Array(SPAN).fill(k === 2 ? -0.7 : 0);
}
pairButtons.forEach((b, i) => b.addEventListener("click", () => choose(i)));
let burst = 0;
act.addEventListener("click", () => {
  if (mate === 0) burst = 20;
  else if (mate === 1) { A.shake = mates[1].shake = 1; stamped.push(SPAN); }
  else { pressGoal = pressGoal > 0.5 ? 0 : 1; act.textContent = pressGoal ? "Let it fall" : "Raise the pressure"; }
});
choose(0);

/* ---------- Scene 3: a detector nobody has described yet ---------- */
const YX = 10.4, YZ = 10.4, desk = makePanel(YX + 0.1, YZ + 3.2, 6, 1.7, "");
const mine = (() => {
  build.yours = (g) => {
    const bodyM = mat("#b9c6c4", { clearcoat: 0.1, roughness: 0.7 });
    const parts = [part(g, box(1.05, 1.1, 1.05), bodyM.clone(), -0.55, 0.56, -0.55), part(g, box(1.05, 1.1, 1.05), bodyM.clone(), 0.55, 0.56, -0.55), part(g, box(1.05, 1.1, 1.05), bodyM.clone(), -0.55, 0.56, 0.55), part(g, box(1.05, 1.1, 1.05), bodyM.clone(), 0.55, 0.56, 0.55)];
    part(g, rod(0.32, 1.5), steel, 0, 1.5, 0); part(g, new T.SphereGeometry(0.32, 24, 16), steel, 0, 2.25, 0);
    return { slabs: [], parts, h: 2.2, color: "#e58f00", name: "Yours" };
  };
  return thing("yours", YX, YZ - 1.6, "#cfdcda", desk);
})();
desk.rows = [mine];
const NUMBERS = [["10482", "time"], ["12.4", "pulse"], ["21.6", "temperature"], ["768.2", "air pressure"]], MEANINGS = ["time", "pulse", "temperature", "air pressure"], cols = $("#cols"), yoursSays = $("#yoursSays"), given = [null, null, null, null];
NUMBERS.forEach(([n], i) => {
  const l = document.createElement("label"), s = document.createElement("span"), q = document.createElement("select");
  s.textContent = n; q.setAttribute("aria-label", `What ${n} means`); q.append(new Option("means…", ""), ...MEANINGS.map((m) => new Option(m, m)));
  q.addEventListener("change", () => { given[i] = q.value || null; l.classList.toggle("ok", !!given[i]); if (given[i]) mine.shake = 0.35; tellYours(); });
  l.append(s, q); cols.append(l);
});
let known = 0;
function tellYours() {
  const k = given.filter(Boolean).length, twice = new Set(given.filter(Boolean)).size < k, odd = given.some((g, i) => g && g !== NUMBERS[i][1]);
  known = k === 4 && !twice ? 1 : 0;
  yoursSays.textContent = twice ? "Two numbers have the same meaning. Change one of them." : k === 0 ? "It sends these four numbers, again and again." : k < 4 ? `${k} of 4 described.` : odd ? "Connected. The values look unusual for those meanings, so it asks you to check." : "Connected. It speaks with the others now.";
}
tellYours();

/* ---------- Setting detectors down ---------- */
const FREE = [[-1.4, 6.4], [2.8, 6.4], [7, 6.4], [9.8, 2.4]], heroSays = $("#heroSays"), addButton = $("#add");
addButton.addEventListener("click", () => {
  const spot = FREE.find(([x, z]) => !things.some((t) => t.panel === shared && Math.hypot(t.at.x - x, t.at.z - z) < 3));
  if (!spot || shared.rows.length >= 8) { say("Your next one goes on another table. Scroll to see how many there are"); return; }
  const t = thing("detector", ...spot, shared.rows.length % 2 ? "#7fd8cf" : AMBER, shared); t.y = calm ? 0 : 9; t.landed = false; route(t);
  shared.rows.push(t);
  const n = shared.rows.length; heroSays.textContent = `${n} instruments, one table. Each reading joins the same clock. Simulated readings.`;
});

/* ---------- Particles ---------- */
const RAYS = 40, beam = new T.InstancedMesh(rod(0.028, 1, 6), new T.MeshBasicMaterial({ color: "#ff9d00", toneMapped: false }), RAYS), flying = [];
beam.frustumCulled = false; scene.add(beam);
const UP = new T.Vector3(0, 1, 0), dir = new T.Vector3(), tmp = new T.Vector3();
/** A direction from the sky, more likely from above (cos2). */
const fromSky = () => { const c = (1 - Math.random()) ** 0.25, s = Math.sqrt(1 - c * c), f = Math.random() * 6.283; return new T.Vector3(s * Math.cos(f), c, s * Math.sin(f)); };
function strike(t, d = fromSky(), spot = [Math.random() - 0.5, Math.random() - 0.5]) {
  const s = t.slabs[0]; if (!s || flying.length >= RAYS) return;
  s.getWorldPosition(tmp); flying.push({ at: tmp.clone().add(new T.Vector3(spot[0] * 1.6, 0, spot[1] * 1.6)), d, u: 0, t });
}
const heat = (t, v) => { t.hot = Math.max(t.hot || 0, v); t.next = 0.3 + Math.random() * 0.65; };

/* ---------- Moving instruments ---------- */
const caster = new T.Raycaster(), mouse = new T.Vector2(), ground = new T.Plane(UP, 0), hitP = new T.Vector3();
const aimAt = (e) => { mouse.set((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2); caster.setFromCamera(mouse, camera); };
const overUi = (e) => e.target.closest?.("button,a,input,select,label,p,h1,h2,ol,header,footer");
let held = null, tip = { x: 0, y: 0 };
const pick = (e) => { aimAt(e); const h = caster.intersectObjects(things.filter((t) => t.panel === shared).map((t) => t.g), true)[0]; return h?.object.userData.t; };
addEventListener("pointerdown", (e) => {
  if (overUi(e) || sp > 0.5) return;
  const t = pick(e); if (!t) return;
  caster.ray.intersectPlane(ground, hitP); held = { t, dx: t.at.x - hitP.x, dz: t.at.z - hitP.z, id: e.pointerId }; e.preventDefault(); document.body.style.cursor = "grabbing";
});
addEventListener("touchmove", (e) => { if (held) e.preventDefault(); }, { passive: false });
addEventListener("touchstart", (e) => { if (sp < 0.5 && !overUi(e) && pick(e.touches[0])) e.preventDefault(); }, { passive: false });
addEventListener("pointermove", (e) => {
  tip.x = e.clientX / W - 0.5; tip.y = e.clientY / H - 0.5;
  if (held) {
    aimAt(e); if (!caster.ray.intersectPlane(ground, hitP)) return;
    held.t.at.x = clamp(Math.round((hitP.x + held.dx) / HOLE) * HOLE, -13, 13); held.t.at.z = clamp(Math.round((hitP.z + held.dz) / HOLE) * HOLE, -13, 8);
  } else if (!overUi(e)) document.body.style.cursor = (sp < 0.5 && pick(e)) || (sp > 2.6 && sp < 3.5) ? (sp < 0.5 ? "grab" : "pointer") : "";
  else document.body.style.cursor = "";
});
const drop = () => {
  if (!held) return;
  const t = held.t, p = shared; // never on top of another one or of the panel
  const bad = () => Math.abs(t.at.x - p.x) < p.w / 2 + 1.5 && Math.abs(t.at.z - p.z) < p.d / 2 + 1.5 || things.some((o) => o !== t && o.panel === p && Math.abs(o.at.x - t.at.x) < 3 && Math.abs(o.at.z - t.at.z) < 3);
  for (let r = 0, x = t.at.x, z = t.at.z; bad() && r < 400; r++) { const a = r * 0.7, d = r * 0.05; t.at.x = clamp(Math.round((x + Math.cos(a) * d) * 2) / 2, -13, 13); t.at.z = clamp(Math.round((z + Math.sin(a) * d) * 2) / 2, -13, 8); }
  held = null; document.body.style.cursor = "";
};
addEventListener("pointerup", drop); addEventListener("pointercancel", drop);
/** In the world view a press sets a table in that place. */
const worldSays = $("#worldSays"); let set = 0;
addEventListener("click", (e) => {
  if (sp < 2.6 || sp > 3.6 || overUi(e)) return;
  aimAt(e); if (!caster.ray.intersectPlane(ground, hitP)) return;
  let best = -1, d = 40; cells.forEach((c, i) => { const q = Math.max(Math.abs(c.x - hitP.x), Math.abs(c.z - hitP.z)); if (q < d) { d = q; best = i; } });
  if (best < 0) { worldSays.textContent = "That is the sea. Try a place on land."; return; }
  if (best === home) { worldSays.textContent = "The first one. USFQ, beside Quito, at 2,400 m."; return; }
  const c = cells[best]; if (wish[best]) { worldSays.textContent = "There is already a table there."; return; }
  set++; wish[best] = 1;
  worldSays.textContent = `A table near ${Math.abs(c.lat)}° ${c.lat < 0 ? "S" : "N"}, ${Math.abs(c.lon)}° ${c.lon < 0 ? "W" : "E"}. ${set + 1} tables, one scale.`; places.push([c, best]); drawLines();
});

/* What the tables record, each against its own average: ten days, three-hour means, and one storm for all. */
const LONG = 80, places = [[cells[home], home]], paper = $("#lines"), LINE = ["#e58f00", "#04696a", "#00a59b", "#06302f", "#8a6a00"];
const tenDays = (k) => { const r = rng(400 + k), s = 100 / Math.sqrt(RATE * 3 * 3600); return Array.from({ length: LONG }, (_, i) => 100 + storm((i * 10) / LONG) * 100 + r.normal() * s); };
const nameOf = ([c, k]) => (k === home ? "Quito" : `${Math.abs(c.lat)}°${c.lat < 0 ? "S" : "N"} ${Math.abs(c.lon)}°${c.lon < 0 ? "W" : "E"}`);
function drawLines() {
  const g = paper.getContext("2d"), w = paper.width, h = paper.height, last = [places[0], ...places.slice(1).slice(-4)], rh = (h - 60) / last.length, L = 250, R = w - 30;
  g.clearRect(0, 0, w, h); g.textBaseline = "middle"; g.textAlign = "center"; g.font = `560 26px ${FONT}`;
  g.fillStyle = "#ffb30040"; g.fillRect(lerp(L, R, 0.41), 12, (R - L) * 0.16, h - 60);
  for (let d = 1; d <= 10; d++) { g.fillStyle = "#255856"; g.fillText(d === 1 ? "day 1" : String(d), lerp(L, R, (d - 0.5) / 10), h - 24); }
  last.forEach((p, k) => {
    const mid = 16 + (k + 0.4) * rh; g.strokeStyle = g.fillStyle = LINE[places.indexOf(p) % LINE.length]; g.textAlign = "left"; g.font = `720 32px ${FONT}`; g.fillText(nameOf(p), 28, mid);
    g.lineWidth = 5; g.lineJoin = "round"; g.beginPath(); tenDays(p[1]).forEach((y, i) => g[i ? "lineTo" : "moveTo"](lerp(L, R, i / (LONG - 1)), mid - (y - 100) * Math.min(18, rh * 0.2))); g.stroke();
  });
}
for (const [lat, lon] of [[42, -3], [-32, 148]]) { let b = 0, d = 1e9; cells.forEach((c, i) => { const q = Math.hypot(c.lat - lat, c.lon - lon); if (q < d) { d = q; b = i; } }); wish[b] = 1; places.push([cells[b], b]); set++; }
document.fonts.ready.then(drawLines);
$("#take").addEventListener("click", () => {
  const all = places.map((p) => tenDays(p[1])), rows = Array.from({ length: LONG }, (_, i) => [(i * 3), ...all.map((a) => a[i].toFixed(3))].join(","));
  const text = ["# MuonHub, simulated sample, CC BY 4.0. Percent of each table's own average, three-hour means.", ["hour", ...places.map(nameOf)].join(","), ...rows].join("\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: "muonhub-tables-simulated.csv" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  say("Saved, with its licence inside");
});

/* ---------- Views ---------- */
const sections = $$("main > .s");
let W = 1, H = 1, views = [], sp = 0;
// target x, z; distance; pitch; yaw (degrees); shift of the picture right and down (screens)
function layout() {
  W = innerWidth; H = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  const tall = W <= 820, k = clamp(1.95 / camera.aspect, 0.85, 1.6);
  views = tall
    ? [[3, -0.6, 74, 44, -22, 0, -0.25], [BX, BZ + 0.6, 38, 40, -16, 0, -0.25], [YX, YZ + 0.4, 38, 40, 16, 0, -0.24], [480, 0, 11600, 74, 0, 0, -0.2], [480, 0, 11600, 60, 0, 0, -0.27]]
    : [[3.2, -0.8, 34 * k, 40, -24, 0.2, 0.03], [BX, BZ + 0.6, 24 * k, 45, -16, 0.21, 0.03], [YX, YZ + 0.5, 23 * k, 45, 14, 0.21, 0.02], [520, -60, 4500 * k, 68, 0, 0.215, 0.02], [560, 0, 3900 * k, 44, 8, 0.24, 0.05]];
}
addEventListener("resize", layout);

/* ---------- Frame ---------- */
const v = new Array(7), soft = { x: 0, y: 0 }, target = new T.Vector3();
let tick = 0, warm = 0, wide = 0;
function sample() { // one step of the shared clock, about 12 a second
  for (const t of things) {
    let y = 0;
    if (t.kind === "detector" || t.kind === "muograph") { y = t.next || 0; t.next = 0; }
    else if (t.kind === "ground") { t.w = 0.6 * t.w + t.rand.normal() * 0.045; y = t.w + (t.shake > 0.03 ? Math.sin(warm * 2.1) * t.shake * 1.1 : 0); }
    else if (t.kind === "air") { t.w = 0.97 * t.w + t.rand.normal() * 0.03; y = t.on ? lerp(-0.7, 0.75, pressure) + t.w * 0.25 : clamp(t.w, -1, 1); }
    else if (t.kind === "yours") y = known ? Math.sin(warm * 0.11) * 0.35 + t.rand.normal() * 0.16 : 0;
    t.data.push(y); if (t.data.length > SPAN) t.data.shift();
  }
  both = both.map((b) => b - 1).filter((b) => b > 0); stamped = stamped.map((b) => b - 1).filter((b) => b > 0);
}
const short = (t) => { while (t.data.length < SPAN) t.data.unshift(0); };
function frame(now, dt) {
  warm++;
  sp = sectionAt(sections);
  const p = rest(sp, 0.2), i = Math.min(sections.length - 2, Math.floor(p)), t = p - i;
  for (let k = 0; k < 7; k++) v[k] = k === 2 ? Math.exp(lerp(Math.log(views[i][2]), Math.log(views[i + 1][2]), t)) : lerp(views[i][k], views[i + 1][k], k < 2 && i === 2 ? smooth(t) ** 6 : t);
  soft.x = ease(soft.x, calm ? 0 : tip.x, dt, 4); soft.y = ease(soft.y, calm ? 0 : tip.y, dt, 4);
  wide = ease(wide, Math.max(0, shared.rows.length - 4) * 0.055, dt, 3); v[2] *= 1 + wide * Math.max(0, 1 - p);
  const near = v[2] < 200, pitch = (v[3] + soft.y * 3) * RAD, yaw = (v[4] + soft.x * 6) * RAD;
  target.set(v[0], near ? 0.6 : 0, v[1]);
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * v[2], target.y + Math.sin(pitch) * v[2], target.z + Math.cos(yaw) * Math.cos(pitch) * v[2]);
  camera.lookAt(target); camera.near = v[2] * 0.1; camera.far = v[2] * 6 + 300; camera.setViewOffset(W, H, -v[5] * W, -v[6] * H, W, H);
  scene.fog.near = v[2] * 1.15; scene.fog.far = v[2] * 3.4;
  sun.position.set(target.x - 9, 22, target.z - 8); sun.target.position.copy(target); sun.castShadow = near;

  // Tables rise where someone set one; far away, Quito's turns gold.
  const far = smooth((Math.log(v[2]) - Math.log(120)) / 2); let dirty = Math.abs(far - homeGold) > 1e-3 || warm < 3; homeGold = far;
  if (dirty) setTable(home);
  for (let k = 0; k < cells.length; k++) if (Math.abs(lift[k] - wish[k]) > 1e-3) { lift[k] = calm ? wish[k] : ease(lift[k], wish[k], dt, 6); setTable(k); dirty = true; }
  if (dirty) { tables.instanceMatrix.needsUpdate = true; tables.instanceColor.needsUpdate = true; }
  shade.material.opacity = far * 0.5; shade.visible = rings.visible = far > 0.3;
  if (rings.visible) { let k = 0; for (let q = 0; q < cells.length && k < RINGS; q++) if (q === home || wish[q]) { const u = calm ? 0.4 : (now * 0.45 + q * 0.37) % 1, r = (20 + u * 130) * Math.min(1, (1 - u) * 6); M.compose(P.set(cells[q].x, 1, cells[q].z), Q.identity(), S.set(r, 1, r)); rings.setMatrixAt(k++, M); } rings.count = k; rings.instanceMatrix.needsUpdate = true; }
  tower.visible = far > 0.02; tower.scale.set(1, Math.max(0.01, far), 1);

  if (near) {
    pressure = ease(pressure, pressGoal, dt, 1.6);
    // Chance decides when each detector counts; the scene that is seen is the one that works.
    for (const q of things) {
      if (!q.slabs.length || (q.panel === bench ? sp < 0.6 || sp > 1.6 : sp > 0.6)) continue;
      if (q === mates[0]) continue;
      const rate = q.panel === bench ? (mate === 2 ? lerp(9, 2.6, pressure) : mate === 1 ? RATE : 1.2) : RATE * 0.7;
      if (!calm && Math.random() < dt * rate) cross(q);
    }
    if (hero[1] && sp < 0.6 && !calm && Math.random() < dt * 0.8) { heat(hero[1], 1); beamThrough(hero[1]); }
    if (burst > 0 && Math.random() < dt * 6) { burst--; cross(A); }
    if (mate === 0 && sp > 0.6 && sp < 1.6 && !calm && Math.random() < dt * 0.9) { // one that only the lower one sees
      const at = [Math.random() - 0.5, Math.random() - 0.5]; let d; do d = fromSky(); while (Math.abs(at[0] * 1.6 + (d.x / d.y) * 2.3) < 1.3 && Math.abs(at[1] * 1.6 + (d.z / d.y) * 2.3) < 1.3);
      strike(mates[0], d, at);
    }
    for (const q of things) {
      // Only what belongs to the scene stays on the table.
      const here = q.panel === shared ? p < 0.75 : q.panel === bench ? p > 0.25 && p < 1.75 : p > 1.25 && p < 2.6, shown = q.on === false || !here ? 0 : 1; q.vis = calm ? shown : ease(q.vis ?? shown, shown, dt, 9);
      q.g.visible = q.vis > 0.02; q.cable.visible = q.vis > 0.6 && q.y < 0.4 && q.up < 0.2; q.g.scale.setScalar(Math.max(0.01, q.vis));
      const lifted = held?.t === q ? 0.7 : 0;
      q.y = calm ? lifted : ease(q.y, lifted, dt, 9);
      const goalX = q === A ? (mate === 0 ? BX + 0.1 : BX - 1.8) : q === mates[0] ? BX + 0.1 : q.at.x, gx = calm ? goalX : ease(q.g.position.x, goalX, dt, 14), gz = calm ? q.at.z : ease(q.g.position.z, q.at.z, dt, 14);
      const goalUp = q === A && mate === 0 ? 1 : 0; q.up = calm ? goalUp : ease(q.up, goalUp, dt, 5);
      if (Math.abs(gx - q.g.position.x) + Math.abs(gz - q.g.position.z) > 1e-4 || !q.path) { q.g.position.x = gx; q.g.position.z = gz; route(q); }
      q.shake = ease(q.shake, 0, dt, 1.7); const j = q.shake > 0.02 && !calm ? Math.sin(now * 60) * q.shake * 0.09 : 0;
      q.g.position.y = q.y; q.body.position.set(j, 0.1 + q.up * 2.3, j * 0.6);
      q.hot = ease(q.hot || 0, 0, dt, 7);
      for (const s of q.slabs) s.material.emissiveIntensity = 0.12 + q.hot * 1.9;
      if (q.led) q.led.material.emissiveIntensity = 0.2 + q.hot * 3;
      if (q.needle) q.needle.rotation.z = -(q.on ? lerp(-1.5, 1.5, pressure) : clamp(q.w, -1, 1) * 1.6);
    }
    mine.parts.forEach((m, k) => m.material.color.lerp(tint.set(given[k] ? (k % 3 ? AMBER : TEAL) : "#b9c6c4"), calm ? 1 : 1 - Math.exp(-7 * dt)));
    for (const [q, a, b] of [[shared, -1, 0.75], [bench, 0.25, 1.75], [desk, 1.25, 2.6]]) { q.s = calm ? +(p > a && p < b) : ease(q.s ?? 1, +(p > a && p < b), dt, 9); q.g.visible = q.s > 0.02; q.g.scale.setScalar(Math.max(0.01, q.s)); }
    A.pad.visible = A.up < 0.5;
    stand.visible = A.up > 0.4 && A.vis > 0.5; stand.position.set(A.g.position.x, 0, A.g.position.z); stand.scale.y = A.up;
    mine.cable.visible = !!known;
    if ((tick += dt) > 0.08) { tick = 0; sample(); things.forEach(short); if (sp < 0.7) drawPanel(shared); else if (sp < 1.6) drawPanel(bench, extras); else drawPanel(desk); }
  }
  for (let k = flying.length - 1; k >= 0; k--) { const f = flying[k]; f.u += dt / 0.26; if (f.u >= 1 && !f.done) { f.done = 1; heat(f.t, 1); if (f.pair) { heat(f.pair, 1); both.push(SPAN); f.pair.next = f.t.next; } } if (f.u > 1.7) flying.splice(k, 1); }
  for (let k = 0; k < RAYS; k++) {
    const f = flying[k]; if (!f || !near) { M.makeScale(0, 0, 0); beam.setMatrixAt(k, M); continue; }
    const far = f.from ?? 11, head = lerp(far, f.pair ? -2.6 : -0.6, Math.min(1, f.u)), tail = lerp(far, f.pair ? -2.6 : -0.6, clamp(f.u - 0.7)), len = Math.max(0.01, tail - head);
    P.copy(f.at).addScaledVector(f.d, (head + tail) / 2); Q.setFromUnitVectors(UP, f.d); M.compose(P, Q, S.set(1, len, 1)); beam.setMatrixAt(k, M);
  }
  Q.identity(); beam.instanceMatrix.needsUpdate = true;
  renderer.render(scene, camera);
}
/** A particle through a detector; over a second one it may cross both. */
function cross(q) {
  const d = fromSky(), at = [Math.random() - 0.5, Math.random() - 0.5]; strike(q, d, at);
  const f = flying.at(-1); if (!f || q !== A || mate !== 0) return;
  const gap = 2.3, x = at[0] * 1.6 - (d.x / d.y) * gap, z = at[1] * 1.6 - (d.z / d.y) * gap;
  if (Math.abs(x) < 0.85 && Math.abs(z) < 0.85) f.pair = mates[0];
}
function beamThrough(q) { const d = new T.Vector3(1, 0, 0).transformDirection(q.head.matrixWorld); q.head.getWorldPosition(tmp); flying.push({ at: tmp.clone().add(new T.Vector3(0, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.6)).addScaledVector(d, 0.6), d, u: 0, t: q, from: 6 }); }
/** What two readings show together: one particle in both, or a moment to distrust. */
function extras(g, t, k, y0, rh, at) {
  if (mate === 0 && k === 1) { g.fillStyle = "#04696a"; for (const b of both) { const x = at(b - 1); g.fillRect(x - 2, y0 - rh * 0.9, 4, rh * 1.78); g.beginPath(); g.arc(x, y0, 9, 0, 7); g.fill(); } }
  if (mate === 1 && k === 0) for (const b of stamped) { const x = at(Math.max(0, b - 1)), w = Math.min(at(SPAN - 1) - x, at(22) - at(0)); g.fillStyle = "#ffb30055"; g.fillRect(x, y0, w, rh * 2); g.fillStyle = INK; g.font = `650 26px ${FONT}`; if (w > 90) { g.textAlign = "center"; g.fillText("marked", x + w / 2, y0 + 22); } }
}
/* Posts that hold the upper detector. */
const stand = new T.Group(); scene.add(stand);
for (const [x, z] of [[-1.25, -1.25], [1.25, -1.25], [-1.25, 1.25], [1.25, 1.25]]) part(stand, rod(0.08, 2.35, 16), steel, x, 1.2, z);
part(stand, box(2.8, 0.1, 2.8, 0.04), steel, 0, 2.36, 0);
/* Seen from far, the first table carries a gold column. */
const tower = new T.Mesh(new T.BoxGeometry(SIZE, 70, SIZE).translate(0, 35, 0), new T.MeshStandardMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 0.25, roughness: 0.4 })); tower.visible = false; scene.add(tower);

document.fonts.load(`700 20px ${FONT}`).finally(() => {
  layout();
  // The clock has been running for a while when someone arrives.
  for (let k = 0; k < SPAN; k++) { for (const t of things) if (t.slabs.length || t.kind === "muograph") t.next = Math.random() < 0.13 ? 0.3 + Math.random() * 0.65 : 0; warm++; sample(); }
  mates[0].data = mates[0].data.map(() => 0); A.data = A.data.map(() => 0);
  drawPanel(shared); drawPanel(bench, extras); drawPanel(desk); warm = 0;
  loop(frame);
});
