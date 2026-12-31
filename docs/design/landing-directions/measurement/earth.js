// The Earth: relief and sea floor on one exact sphere, lit by the Sun where it is now. No library: one shader draws the
// sphere, its edge and its grid of degrees at the resolution of the screen.
import { canvas, whileSeen, still, FONT } from "./figure.js";
import { feed, shownNow } from "./feed.js";
import { light } from "./ground.js";

const RAD = Math.PI / 180;
export const QUITO = { lat: -0.2, lon: -78.4 }; // the public, approximate position: 0.1 degrees
const HOME = { lat: 9, lon: -47 }; // the Americas, Africa and Europe, with the first station in sight

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 centre; uniform float radius; uniform mat3 view; uniform vec3 sun; uniform vec2 light; uniform sampler2D relief;
out vec4 colour;
const float PI = 3.14159265;
float line(float v, float step, float width) {
  float f = fwidth(v); float d = abs(fract(v / step - .5) - .5) * step;
  return 1. - smoothstep(width * .5 * f, (width * .5 + 1.) * f, d);
}
void main() {
  vec2 p = (gl_FragCoord.xy - centre) / radius; float r = length(p), px = 1. / radius;
  float halo = exp(-max(r - 1., 0.) * 34.) * .34 * smoothstep(1.32, 1.05, r);
  // Its shadow on the ground behind, away from the light.
  float shade = .20 * smoothstep(1.16, .84, length(p + vec2(.13 + light.x * .05, .11 - light.y * .05)));
  vec4 air = vec4(vec3(.05, .13, .28) * shade * (1. - halo) + vec3(.50, .70, .90) * halo, shade * (1. - halo) + halo);
  if (r > 1. + px) { colour = air; return; }
  vec2 q = r > .9995 ? p * .9995 / r : p;
  vec3 n = vec3(q, sqrt(1. - dot(q, q))); vec3 g = view * n;
  float lat = asin(clamp(g.y, -1., 1.)), a = atan(g.x, g.z), b = atan(-g.x, -g.z);
  float lon = fwidth(a) <= fwidth(b) + 1e-6 ? a : b + PI;
  vec2 uv = vec2(lon / (2. * PI) + .5, .5 - lat / PI);
  vec2 du = dFdx(uv), dv = dFdy(uv);
  vec3 c = textureGrad(relief, uv, du, dv).rgb;
  float lonDeg = degrees(lon), latDeg = degrees(lat);
  float sea = smoothstep(.02, .16, c.b - c.r);
  float grid = max(line(latDeg, 15., .6), line(lonDeg, 15., .6) * smoothstep(82., 74., abs(latDeg))) * .20;
  grid = max(grid, (1. - smoothstep(.4, 1.5, abs(latDeg) / fwidth(latDeg))) * .55);
  c = mix(c, vec3(1.), grid);
  float day = smoothstep(-.12, .22, dot(g, sun));
  c *= mix(vec3(.36, .46, .66), vec3(1.), day);
  c *= .70 + .30 * pow(n.z, .45);
  c += vec3(.35, .55, .80) * pow(1. - n.z, 3.5) * .55;
  // The light on the page shines on the sea; day and night are the real ones.
  vec3 l = normalize(vec3(.46 + light.x * .34, .44 - light.y * .30, .78));
  c += vec3(1., .88, .74) * (pow(max(dot(n, l), 0.), 26.) * .30 + pow(max(dot(n, l), 0.), 6.) * .10) * sea * day;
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

export function earth(glCanvas, overlay, stage, plate) {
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
    for (const u of ["centre", "radius", "view", "sun", "light"]) uniforms[u] = gl.getUniformLocation(program, u);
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

  const up = vector(QUITO.lat, QUITO.lon), o = QUITO.lon * RAD;
  const east = [Math.cos(o), 0, -Math.sin(o)], north = [0, 1, 0];
  const falls = [];
  let lastShown = null;

  const top = canvas(overlay, (ctx, w, h) => {
    if (!M.length) return;
    // Degrees along the equator and one meridian.
    ctx.font = FONT.replace("13px", "12px");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffffd9";
    for (const [lat, lon, s] of [[0, -30, "30° W"], [0, 0, "0°"], [30, -60, "30° N"], [-30, -30, "30° S"], [60, -45, "60° N"], [0, -105, "105° W"], [30, 60, "30° N"], [0, 90, "90° E"], [0, 150, "150° E"], [-30, 75, "30° S"]]) {
      const [x, y, z] = screen(vector(lat, lon));
      if (z > 0.3) ctx.fillText(s, x, y - 9);
    }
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
        g.addColorStop(0, "rgba(176,90,38,.95)");
        g.addColorStop(1, "rgba(176,90,38,0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
        if (k > 1) { ctx.strokeStyle = `rgba(255,255,255,${(1.6 - k) / 0.6})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 6 + (k - 1) * 22, 0, 7); ctx.stroke(); }
      }
      // The leader from the station to its reading.
      const box = plate.getBoundingClientRect(), mine = overlay.getBoundingClientRect();
      const px = box.right - mine.left, py = box.top - mine.top;
      if (px < x && innerWidth > 900) {
        const out = Math.max(px + 1, geo.x - Math.sqrt(Math.max(0, geo.r ** 2 - (y - geo.y) ** 2)));
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#0d2036"; ctx.beginPath(); ctx.moveTo(px - 1, py + 0.5); ctx.lineTo(Math.round(px) + 12.5, py + 0.5); ctx.lineTo(Math.round(px) + 12.5, y); ctx.lineTo(Math.max(px + 12, out), y); ctx.stroke();
        ctx.strokeStyle = "#ffffff"; ctx.beginPath(); ctx.moveTo(out, y); ctx.lineTo(x - 8, y); ctx.stroke();
      }
      ctx.fillStyle = "#b05a26"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 5.5, 0, 7); ctx.fill(); ctx.stroke();
    }
  });

  function draw() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w) return;
    const room = h - 150; // below it, only its shadow
    geo.r = Math.min(w * 0.47, room * 0.49);
    geo.x = w - geo.r * 1.02 - parseFloat(getComputedStyle(stage.parentElement).paddingRight);
    if (w < 560) geo.x = w / 2;
    geo.y = room / 2;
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
    if (still.matches) { if (!drag && t - freed > 4000 && (at.lat !== HOME.lat || at.lon !== HOME.lon)) { Object.assign(at, HOME); draw(); } return; }
    if (!drag && t - freed > 2500) {
      const turn = ((at.lon - HOME.lon + 540) % 360) - 180;
      at.lon -= (turn - 7 * Math.sin(t / 9000)) * 0.03;
      at.lat += (HOME.lat - at.lat) * 0.03;
    }
    const now = shownNow();
    if (now !== null) {
      const ahead = now + 900; // it lands at the moment its line appears below
      if (lastShown !== null && ahead > lastShown && ahead - lastShown < 2000)
        for (const e of feed.events) if (e.ts > lastShown && e.ts <= ahead && falls.length < 24) {
          const z = Math.acos(Math.pow(Math.random(), 0.25)), a = Math.random() * 6.283; // cos² of the zenith; illustrative
          const way = (k) => up.map((u, j) => u * Math.cos(z) + (k * east[j] * Math.cos(a) + north[j] * Math.sin(a)) * Math.sin(z));
          let d = way(1); // none is drawn over the reading beside the Earth
          if (screen(up.map((u, j) => u + d[j] * 0.85))[0] < geo.x - geo.r * 0.98) d = way(-1);
          if (screen(up.map((u, j) => u + d[j] * 0.85))[0] >= geo.x - geo.r * 0.98) falls.push({ t0: t, d });
        }
      lastShown = ahead;
    }
    draw();
  });
  still.addEventListener("change", draw);
}
