// The Earth: relief and sea floor on one exact sphere, lit by the Sun where it is now. No library: one shader draws the
// sphere, its edge and its grid of degrees at the resolution of the screen.
import { canvas, whileSeen, still } from "./seen.js";

const RAD = Math.PI / 180;
export const QUITO = { lat: -0.2, lon: -78.4 }; // the public, approximate position: 0.1 degrees
const HOME = { lat: -30, lon: -66 };

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 centre; uniform float radius; uniform mat3 view; uniform vec3 sun; uniform sampler2D relief;
out vec4 colour;
const float PI = 3.14159265;
float line(float v, float step, float width) {
  float f = fwidth(v); float d = abs(fract(v / step - .5) - .5) * step;
  return 1. - smoothstep(width * .5 * f, (width * .5 + 1.) * f, d);
}
void main() {
  vec2 p = (gl_FragCoord.xy - centre) / radius; float r = length(p), px = 1. / radius;
  vec3 rim = normalize(vec3(p / max(r, 1e-3), .12)); float side = smoothstep(-.35, .6, dot(view * rim, sun));
  float h = max(r - 1., 0.), halo = (exp(-h * 46.) * .75 + exp(-h * 9.) * .26) * smoothstep(1.5, 1.05, r) * (.25 + .75 * side);
  vec3 tint = mix(vec3(.98, .62, .38), vec3(.46, .74, 1.), smoothstep(.1, .75, side));
  vec4 air = vec4(tint * halo, halo * .55);
  if (r > 1. + px) { colour = air; return; }
  vec2 q = r > .9995 ? p * .9995 / r : p;
  vec3 n = vec3(q, sqrt(1. - dot(q, q))); vec3 g = view * n;
  float lat = asin(clamp(g.y, -1., 1.)), a = atan(g.x, g.z), b = atan(-g.x, -g.z);
  float lon = fwidth(a) <= fwidth(b) + 1e-6 ? a : b + PI;
  vec2 uv = vec2(lon / (2. * PI) + .5, .5 - lat / PI);
  vec2 du = dFdx(uv), dv = dFdy(uv);
  vec3 c = textureGrad(relief, uv, du, dv).rgb;
  float lonDeg = degrees(lon), latDeg = degrees(lat);
  float grid = max(line(latDeg, 15., .6), line(lonDeg, 15., .6) * smoothstep(82., 74., abs(latDeg))) * .07;
  grid = max(grid, (1. - smoothstep(.4, 1.5, abs(latDeg) / fwidth(latDeg))) * .12);
  c = mix(c, vec3(1.), grid);
  float day = smoothstep(-.12, .22, dot(g, sun));
  c *= mix(vec3(.10, .17, .34), vec3(1.10, 1.05, .98), day);
  float s0 = dot(g, sun); c += vec3(.55, .24, .08) * exp(-pow((s0 - .03) / .13, 2.)) * .35;
  float sea = smoothstep(.05, .25, c.b - c.r); vec3 half_ = normalize(sun + view[2]);
  c += vec3(1., .86, .68) * pow(max(dot(g, half_), 0.), 46.) * sea * .5 * day;
  c *= .55 + .45 * pow(n.z, .4);
  c += tint * pow(1. - n.z, 3.2) * (.18 + .62 * side);
  float edge = 1. - smoothstep(1. - px, 1. + px, r);
  colour = mix(air, vec4(c, 1.), edge);
}`;

/** Where the Sun is overhead now (accurate to about a degree). */
export function sunAt(ms) {
  const d = ms / 86_400_000 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD, gmst = (18.697374558 + 24.06570982441908 * d) * 15;
  return { lat: Math.asin(Math.sin(e) * Math.sin(L)) / RAD, lon: (((ra - gmst) % 360) + 540) % 360 - 180 };
}
const vector = (lat, lon) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];

/** `source` says what has been detected; `landed` is called as each detection arrives. */
export function earth(glCanvas, overlay, stage, plate, source, landed) {
  const at = { ...HOME };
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
    for (const u of ["centre", "radius", "view", "sun"]) uniforms[u] = gl.getUniformLocation(program, u);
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
    image.src = "relief.webp";
  }

  const up = vector(QUITO.lat, QUITO.lon), o = QUITO.lon * RAD;
  const east = [Math.cos(o), 0, -Math.sin(o)], north = [0, 1, 0];
  const falls = [];
  let lastShown = null, warm = 0;

  const top = canvas(overlay, (ctx, w, h) => {
    if (!M.length) return;
    const [x, y, z] = screen(up);
    if (z > 0.02) {
      const now = performance.now();
      for (let i = falls.length - 1; i >= 0; i--) {
        const f = falls[i], k = (now - f.t0) / 900;
        if (k > 1.6) { falls.splice(i, 1); continue; }
        const head = Math.max(0, 1 - k), tail = Math.min(1, Math.max(0, 1.6 - k));
        const p = (s) => screen(up.map((u, j) => u + f.d[j] * s * 0.85));
        const [hx, hy] = p(head), [tx, ty] = p(tail);
        const g = ctx.createLinearGradient(hx, hy, tx, ty);
        g.addColorStop(0, "rgba(255,196,150,1)");
        g.addColorStop(1, "rgba(255,160,100,0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
        if (k > 1) { ctx.strokeStyle = `rgba(255,255,255,${(1.6 - k) / 0.6})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 6 + (k - 1) * 22, 0, 7); ctx.stroke(); }
      }
      // The leader from the station to its reading.
      const box = plate.getBoundingClientRect(), mine = overlay.getBoundingClientRect();
      const px = box.right - mine.left, py = box.top - mine.top;
      if (px < x && innerWidth > 900 && !drag) {
        ctx.lineWidth = 1; ctx.strokeStyle = "#ffffffb0"; ctx.beginPath(); ctx.moveTo(px, py + 0.5); ctx.lineTo(px + 26, py + 0.5); ctx.lineTo(x - 8, y); ctx.stroke();
      }
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 26 + warm * 26);
      glow.addColorStop(0, `rgba(255,170,110,${0.35 + warm * 0.5})`); glow.addColorStop(1, "rgba(255,170,110,0)");
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, 60, 0, 7); ctx.fill();
      ctx.fillStyle = "#e0824a"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 5.5, 0, 7); ctx.fill(); ctx.stroke();
    }
  });

  function draw() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w) return;
    if (w > 900) { geo.r = Math.min(w * 0.36, h * 0.74); geo.x = w - geo.r * 0.78; geo.y = h * 0.92; }
    else { geo.r = w * 0.62; geo.x = w * 0.66; geo.y = geo.r + 34; }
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
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    top.draw();
  }
  new ResizeObserver(draw).observe(stage);

  // Dragging turns it; a moment after, it goes back to the station.
  let drag = null, freed = -1e9;
  overlay.addEventListener("pointerdown", (e) => {
    const b = overlay.getBoundingClientRect();
    if (Math.hypot(e.clientX - b.left - geo.x, e.clientY - b.top - geo.y) > geo.r) return;
    drag = [e.clientX, e.clientY];
    overlay.setPointerCapture(e.pointerId);
  });
  overlay.addEventListener("pointermove", (e) => {
    const b = overlay.getBoundingClientRect();
    overlay.style.cursor = drag ? "grabbing" : Math.hypot(e.clientX - b.left - geo.x, e.clientY - b.top - geo.y) < geo.r ? "grab" : "";
    if (!drag) return;
    at.lon -= ((e.clientX - drag[0]) / geo.r) * 57;
    at.lat = Math.max(-75, Math.min(75, at.lat + ((e.clientY - drag[1]) / geo.r) * 57));
    drag = [e.clientX, e.clientY];
    if (still.matches) draw();
  });
  const free = () => { if (drag) { drag = null; freed = performance.now(); } };
  overlay.addEventListener("pointerup", free);
  overlay.addEventListener("pointercancel", free);

  whileSeen(stage, (t) => {
    if (still.matches) { const n = source.now(); if (lastShown !== null && n - lastShown < 5000) for (const e of source.events) if (e.ts > lastShown && e.ts <= n) landed(); lastShown = n; if (!drag && t - freed > 4000 && (at.lat !== HOME.lat || at.lon !== HOME.lon)) { Object.assign(at, HOME); draw(); } return; }
    if (!drag && t - freed > 2500) {
      const turn = ((at.lon - HOME.lon + 540) % 360) - 180;
      at.lon -= turn * 0.03;
      at.lat += (HOME.lat - at.lat) * 0.03;
    }
    const now = source.now() + 900; // a detection leaves the sky so that it lands at its own instant
    warm *= 0.94;
    if (lastShown !== null && now > lastShown && now - lastShown < 2000)
      for (const e of source.events) if (e.ts > lastShown && e.ts <= now && falls.length < 24) {
        const z = Math.acos(Math.pow(Math.random(), 0.25)), a = Math.random() * 6.283; // cos² of the zenith; illustrative
        falls.push({ t0: t, d: up.map((u, j) => u * Math.cos(z) + (east[j] * Math.cos(a) + north[j] * Math.sin(a)) * Math.sin(z)) });
        setTimeout(() => { warm = 1; landed(); }, 900);
      }
    lastShown = now;
    draw();
  });
  still.addEventListener("change", draw);
}
