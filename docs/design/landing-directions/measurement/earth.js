// The Earth: relief and sea floor on one exact sphere, lit by the Sun where it is now. No library: one shader draws the
// sphere, its edge and its grid of degrees at the resolution of the screen. Each detection is a ring at the station, at its own moment.
// The page opens and closes with it: the same Earth goes from the first screen to the last, where the visitor puts a detector on it.
// The pane that lies over it is glass: the same shader bends the Earth at the rim of the pane and softens it behind the words.
import { canvas, note, whileSeen, still, FONT } from "./figure.js";
import { feed, shownNow } from "./feed.js";
import { light } from "./ground.js";

const RAD = Math.PI / 180;
export const QUITO = { lat: -0.2, lon: -78.4 }; // the public, approximate position: 0.1 degrees
const HOME = { lat: 9, lon: -53 }; // the Americas, Africa and Europe, with the first station in sight

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 centre; uniform float radius; uniform mat3 view; uniform vec3 sun; uniform vec2 light; uniform vec4 pane; uniform float corner; uniform sampler2D relief;
out vec4 colour;
const float PI = 3.14159265;
float line(float v, float step, float width) {
  float f = fwidth(v); float d = abs(fract(v / step - .5) - .5) * step;
  return 1. - smoothstep(width * .5 * f, (width * .5 + 1.) * f, d);
}
vec4 scene(vec2 at, float soft) {
  vec2 p = (at - centre) / radius; float r = length(p), px = (1. + soft * 9.) / radius;
  float halo = exp(-max(r - 1., 0.) * 34.) * .34 * smoothstep(1.32, 1.05, r);
  // Its shadow on the ground behind, away from the light.
  float shade = .17 * smoothstep(1.16, .84, length(p + vec2(.13 + light.x * .05, .11 - light.y * .05))) * smoothstep(0., radius * .1, at.y); // it ends before the picture does
  vec4 air = vec4(vec3(.03, .17, .44) * shade * (1. - halo) + vec3(.50, .70, .90) * halo, shade * (1. - halo) + halo);
  if (r > 1. + px) return air;
  vec2 q = r > .9995 ? p * .9995 / r : p;
  vec3 n = vec3(q, sqrt(1. - dot(q, q))); vec3 g = view * n;
  float lat = asin(clamp(g.y, -1., 1.)), a = atan(g.x, g.z), b = atan(-g.x, -g.z);
  float lon = fwidth(a) <= fwidth(b) + 1e-6 ? a : b + PI;
  vec2 uv = vec2(lon / (2. * PI) + .5, .5 - lat / PI);
  float far = 1. + soft * 15.; vec2 du = dFdx(uv) * far, dv = dFdy(uv) * far;
  vec3 c = textureGrad(relief, uv, du, dv).rgb;
  float lonDeg = degrees(lon), latDeg = degrees(lat);
  float sea = smoothstep(.02, .16, c.b - c.r);
  float grid = max(line(latDeg, 15., .6), line(lonDeg, 15., .6) * smoothstep(82., 74., abs(latDeg))) * .20;
  grid = max(grid, (1. - smoothstep(.4, 1.5, abs(latDeg) / fwidth(latDeg))) * .55);
  c = mix(c, vec3(1.), grid * (1. - soft));
  float day = smoothstep(-.12, .22, dot(g, sun));
  c *= mix(vec3(.36, .46, .66), vec3(1.), day);
  c *= .70 + .30 * pow(n.z, .45);
  c += vec3(.35, .55, .80) * pow(1. - n.z, 3.5) * .55;
  // The light on the page shines on the sea; day and night are the real ones.
  vec3 l = normalize(vec3(.46 + light.x * .34, .44 - light.y * .30, .78));
  c += vec3(1., .88, .74) * (pow(max(dot(n, l), 0.), 26.) * .30 + pow(max(dot(n, l), 0.), 6.) * .10) * sea * day;
  float edge = 1. - smoothstep(1. - px, 1. + px, r);
  return mix(air, vec4(c, 1.), edge);
}
void main() {
  // pane: its centre and half its size. How far inside its rim, and the way out of it.
  vec2 q = gl_FragCoord.xy - pane.xy, a = abs(q) - pane.zw + corner, way = max(a, 0.);
  float d = length(way) + min(max(a.x, a.y), 0.) - corner, rim = corner * .95;
  vec2 out2 = (length(way) > 0. ? normalize(way) : (a.x > a.y ? vec2(1., 0.) : vec2(0., 1.))) * sign(q);
  float inside = step(d, 0.), k = pow(clamp(1. + d / rim, 0., 1.), 2.) * inside;
  colour = scene(gl_FragCoord.xy - out2 * k * rim * .5, inside);
}`;

/** Where the Sun is overhead now (accurate to about a degree). */
export function sunAt(ms) {
  const d = ms / 86_400_000 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD, gmst = (18.697374558 + 24.06570982441908 * d) * 15;
  return { lat: Math.asin(Math.sin(e) * Math.sin(L)) / RAD, lon: (((ra - gmst) % 360) + 540) % 360 - 180 };
}
const vector = (lat, lon) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];

export function earth(glCanvas, overlay, stage, plate) {
  const at = { ...HOME };
  let home = HOME, mine = null, shown = null, pick = null; // where it rests; the visitor's place, and as it moves there; who is told of a new one
  const geo = { x: 0, y: 0, r: 1 };
  let M = [];
  // Rows of M are the screen's axes (right, up, towards the viewer) in the Earth's own axes.
  const aim = () => {
    const a = at.lat * RAD, o = at.lon * RAD;
    M = [[Math.cos(o), 0, -Math.sin(o)], [-Math.sin(a) * Math.sin(o), Math.cos(a), -Math.sin(a) * Math.cos(o)], vector(at.lat, at.lon)];
  };
  const project = (v) => M.map((m) => m[0] * v[0] + m[1] * v[1] + m[2] * v[2]);
  const screen = (v) => { const [x, y, z] = project(v); return [geo.x + x * geo.r, geo.y - y * geo.r, z]; };

  const gl = glCanvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  let ready = false, uniforms = {};
  if (gl) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, "#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p,0,1); }"], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
    for (const u of ["centre", "radius", "view", "sun", "light", "pane", "corner"]) uniforms[u] = gl.getUniformLocation(program, u);
    const image = new Image();
    image.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      ready = true;
      glCanvas.classList.add("ready");
      draw();
    };
    image.src = "../figure/relief.webp";
  }

  const up = vector(QUITO.lat, QUITO.lon);
  const rings = [];
  let lastShown = null;

  const top = canvas(overlay, (ctx, w, h) => {
    if (!M.length) return;
    // Nothing sharp is written behind the pane.
    const pane = plate.getBoundingClientRect(), own = overlay.getBoundingClientRect(); ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.roundRect(pane.left - own.left, pane.top - own.top, pane.width, pane.height, 30); ctx.clip("evenodd");
    // Degrees along the equator and one meridian.
    ctx.font = FONT.replace("13px", "12px");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffffd9";
    for (const [lat, lon, s] of [[0, -30, "30° W"], [0, 0, "0°"], [30, -60, "30° N"], [-30, -30, "30° S"], [60, -45, "60° N"], [0, -105, "105° W"], [30, 60, "30° N"], [0, 90, "90° E"], [0, 150, "150° E"], [-30, 75, "30° S"]]) {
      const [x, y, z] = screen(vector(lat, lon));
      const beside = x + own.left + 24 < pane.left || x + own.left - 24 > pane.right || y + own.top < pane.top || y + own.top - 18 > pane.bottom; // never half behind the pane
      if (z > 0.3 && beside) ctx.fillText(s, x, y - 9);
    }
    const [x, y, z] = screen(up), now = performance.now();
    if (shown) {
      // The way over the Earth between the two stations, raised above it, with a light that travels it.
      const B = vector(shown.lat, shown.lon), angle = Math.acos(Math.max(-1, Math.min(1, up[0] * B[0] + up[1] * B[1] + up[2] * B[2])));
      if (angle > 0.03) {
        const way = Array.from({ length: 81 }, (_, i) => { const t = i / 80, s = Math.sin(angle), a = Math.sin((1 - t) * angle) / s, b = Math.sin(t * angle) / s, high = 1 + Math.min(0.32, angle * 0.22) * Math.sin(Math.PI * t), p = screen(up.map((v, j) => (v * a + B[j] * b) * high)); return [...p, p[2] > 0 || Math.hypot(p[0] - geo.x, p[1] - geo.y) > geo.r]; });
        const line = (from, to) => { ctx.beginPath(); for (let i = from; i <= to; i++) (i > from && way[i][3] && way[i - 1][3] ? ctx.lineTo(way[i][0], way[i][1]) : ctx.moveTo(way[i][0], way[i][1])); ctx.stroke(); };
        ctx.lineCap = "round"; ctx.strokeStyle = "#ffc4a0b3"; ctx.lineWidth = 2; line(0, 80);
        if (!still.matches) { const p = Math.floor(80 - ((now / 22) % 100)); ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; if (p < 80) line(Math.max(0, p), Math.min(80, Math.max(0, p) + 8)); }
      }
      const [mx, my, mz] = screen(B);
      if (mz > 0.02) {
        const k = (now / 1800) % 1; ctx.strokeStyle = `rgba(255,255,255,${1 - k})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mx, my, 8 + k * 24, 0, 7); ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.strokeStyle = "#154a8c"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(mx, my, 8, 0, 7); ctx.fill(); ctx.stroke();
        note(ctx, "Yours", mx, my - 26, { colour: "#0d2036", ground: "#ffffff", align: "center", weight: 640 });
      }
    }
    if (z > 0.02) {
      for (let i = rings.length - 1; i >= 0; i--) {
        const k = (now - rings[i]) / 1500;
        if (k > 1) { rings.splice(i, 1); continue; }
        const out = 1 - (1 - k) ** 3;
        ctx.strokeStyle = `rgba(255,196,160,${(1 - k) * 0.95})`; ctx.lineWidth = 2.2 * (1 - k) + 0.4;
        ctx.beginPath(); ctx.arc(x, y, 6 + out * 40, 0, 7); ctx.stroke();
      }
      // The line from the station to its reading.
      const box = pane, mine = own, px = box.right - mine.left;
      if (!shown && px < x - 12 && y > box.top - mine.top + 16 && y < box.bottom - mine.top - 16) { const g = ctx.createLinearGradient(px, 0, x, 0); g.addColorStop(0, "#ffffff66"); g.addColorStop(1, "#ffffff"); ctx.strokeStyle = g; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(x - 8, y); ctx.stroke();
        // Each detection goes to the reading, where it is counted.
        for (const r of rings) { const k = Math.min(1, (now - r) / 620); if (k < 1) { const q = x - 8 - (x - 8 - px) * k * k * (3 - 2 * k); ctx.fillStyle = "#ffd9c2"; ctx.beginPath(); ctx.arc(q, y, 4.5, 0, 7); ctx.fill(); } } }
      ctx.fillStyle = "#b05a26"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 5.5, 0, 7); ctx.fill(); ctx.stroke();
    }
    const clear = x + own.left - 56 > pane.right || y + own.top + 12 > pane.bottom || y + own.top + 40 < pane.top;
    if (shown && z > 0.02 && clear) note(ctx, "First station", x, y + 26, { colour: "#ffffff", ground: "#9d4d1e", align: "center", weight: 640 });
    ctx.restore();
  });

  function draw() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w) return;
    const head = 78, room = h - head - 14; // under the bar
    geo.r = Math.min(w * 0.42, room * 0.5);
    geo.x = w - geo.r * 1.02 - parseFloat(getComputedStyle(stage.parentElement).paddingRight);
    if (w < 560) geo.x = w / 2;
    geo.y = head + room / 2;
    aim();
    if (ready) {
      const d = Math.min(devicePixelRatio || 1, 2), W = Math.round(w * d), H = Math.round(h * d);
      if (glCanvas.width !== W || glCanvas.height !== H) { glCanvas.width = W; glCanvas.height = H; }
      gl.viewport(0, 0, W, H);
      gl.uniform2f(uniforms.centre, geo.x * d, H - geo.y * d);
      gl.uniform1f(uniforms.radius, geo.r * d);
      gl.uniformMatrix3fv(uniforms.view, false, M.flat());
      const sun = sunAt(Date.now());
      gl.uniform3fv(uniforms.sun, vector(sun.lat, sun.lon));
      gl.uniform2f(uniforms.light, light.x, light.y);
      const b = plate.getBoundingClientRect(), s = stage.getBoundingClientRect();
      gl.uniform4f(uniforms.pane, ((b.left + b.right) / 2 - s.left) * d, H - ((b.top + b.bottom) / 2 - s.top) * d, (b.width / 2) * d, (b.height / 2) * d);
      gl.uniform1f(uniforms.corner, 30 * d);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    top.draw();
  }
  new ResizeObserver(draw).observe(stage);

  // Dragging turns it; a moment after, it goes back to the station.
  let drag = null, freed = -1e9, moved = 0;
  overlay.addEventListener("pointerdown", (e) => {
    const b = overlay.getBoundingClientRect();
    if (Math.hypot(e.clientX - b.left - geo.x, e.clientY - b.top - geo.y) > geo.r) return;
    drag = [e.clientX, e.clientY]; moved = 0;
    overlay.setPointerCapture(e.pointerId);
  });
  overlay.addEventListener("pointermove", (e) => {
    const b = overlay.getBoundingClientRect();
    overlay.style.cursor = drag ? "grabbing" : pick && Math.hypot(e.clientX - b.left - geo.x, e.clientY - b.top - geo.y) < geo.r ? "crosshair" : Math.hypot(e.clientX - b.left - geo.x, e.clientY - b.top - geo.y) < geo.r ? "grab" : "";
    if (!drag) return;
    moved += Math.abs(e.clientX - drag[0]) + Math.abs(e.clientY - drag[1]);
    at.lon -= ((e.clientX - drag[0]) / geo.r) * 57;
    at.lat = Math.max(-75, Math.min(75, at.lat + ((e.clientY - drag[1]) / geo.r) * 57));
    drag = [e.clientX, e.clientY];
    if (still.matches) draw();
  });
  // A touch without a drag chooses the place.
  overlay.addEventListener("pointerup", (e) => {
    if (!drag || moved > 6 || !pick) return;
    const b = overlay.getBoundingClientRect(), x = (e.clientX - b.left - geo.x) / geo.r, y = -(e.clientY - b.top - geo.y) / geo.r, q = 1 - x * x - y * y; if (q < 0) return;
    const p = [x, y, Math.sqrt(q)], g = [0, 1, 2].map((i) => M[0][i] * p[0] + M[1][i] * p[1] + M[2][i] * p[2]);
    pick(Math.asin(g[1]) / RAD, Math.atan2(g[0], g[2]) / RAD);
  });
  const free = () => { if (drag) { drag = null; freed = performance.now(); } };
  overlay.addEventListener("pointerup", free);
  overlay.addEventListener("pointercancel", free);

  whileSeen(stage, (t) => {
    if (still.matches) { if (!drag && t - freed > 4000 && (at.lat !== home.lat || at.lon !== home.lon)) { Object.assign(at, home); draw(); } return; }
    if (!drag && t - freed > 2500) {
      const turn = ((((at.lon - home.lon + 180) % 360) + 360) % 360) - 180;
      at.lon -= (turn - 7 * Math.sin(t / 4200)) * 0.035;
      at.lat += (home.lat - at.lat) * 0.035;
    }
    const now = shownNow();
    if (now !== null) {
      if (lastShown !== null && now > lastShown && now - lastShown < 2000)
        for (const e of feed.events) if (e.ts > lastShown && e.ts <= now && rings.length < 24) rings.push(performance.now());
      lastShown = now;
    }
    draw();
  });
  still.addEventListener("change", draw);

  /** Shows the visitor's place and rests where both stations are seen. */
  function show(lat, lon) {
    const A = up, B = vector(lat, lon), mid = A.map((v, i) => v * 1.1 + B[i]), l = Math.hypot(...mid);
    home = l > 0.45 ? { lat: Math.asin(mid[1] / l) / RAD, lon: Math.atan2(mid[0], mid[2]) / RAD - 7 } : { lat, lon };
    if (l > 0.45 && A[0] * B[0] + A[1] * B[1] + A[2] * B[2] < -0.35) home = { lat, lon: lon + (home.lon > lon ? 25 : -25) };
    mine = { lat, lon }; shown = mine; freed = -1e9; if (still.matches) Object.assign(at, home); draw();
  }
  /** Moves the Earth to another screen, beside another pane. `choose` is told of each place touched; without it, places cannot be chosen. */
  return {
    show,
    move(section, pane, choose) { if (stage.parentElement === section) return; section.prepend(stage); plate = pane; pick = choose; if (choose) shown = mine; else { shown = null; home = HOME; } draw(); },
  };
}
