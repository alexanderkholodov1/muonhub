// The light of the page is the height above the ground. One field runs from the first screen to the last, read through
// one ramp from the paper of a report to the night above the air: the page starts in space, comes down to the laboratory
// and goes up again. Where a light section meets a dark one, the field crosses the whole ramp along a curved horizon.
// No colour is ever laid over another. Each section keeps its last finished picture, so scrolling waits for nothing.
import { program, still, whileSeen } from "./seen.js";

const RAMP = [[0, "#fcfdff"], [0.14, "#eef5fc"], [0.3, "#c9e4f7"], [0.44, "#86c5ef"], [0.57, "#3f93e0"], [0.69, "#1f63c0"], [0.8, "#173f93"], [0.9, "#0d2358"], [1, "#050e26"]];
const N = 512;
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const lab = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)), l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b); return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]; };
const rgb = ([L, a, b]) => { const l = (L + 0.3963 * a + 0.2158 * b) ** 3, m = (L - 0.1056 * a - 0.0639 * b) ** 3, s = (L - 0.0895 * a - 1.2915 * b) ** 3; return [4.0767 * l - 3.3077 * m + 0.231 * s, -1.2685 * l + 2.6098 * m - 0.3413 * s, -0.0042 * l - 0.7034 * m + 1.7076 * s].map((v) => gam(Math.min(1, Math.max(0, v)))); };
function ramp() {
  const out = [], L = RAMP.map(([t, h]) => [t, lab(h)]), at = (k) => L[Math.max(0, Math.min(L.length - 1, k))];
  for (let i = 0, k = 1; i < N; i++) {
    const t = i / (N - 1); while (k < L.length - 1 && L[k][0] < t) k++;
    const [a, A] = L[k - 1], [b, B] = L[k], u = (t - a) / (b - a), Z = at(k - 2)[1], D = at(k + 1)[1];
    out.push(...rgb(A.map((p, j) => p + 0.5 * u * (B[j] - Z[j] + u * (2 * Z[j] - 5 * p + 4 * B[j] - D[j] + u * (3 * (p - B[j]) + D[j] - Z[j]))))), 1); // smooth through every colour
  }
  return out;
}

// look: [v on the left, v on the right, where the change is centred (0 left, 1 right), how wide it is]
const SHADER = (n) => `#version 300 es
precision highp float;
uniform vec2 size; uniform float t, k0, aspect, hero; uniform vec4 look[${n}]; uniform vec3 pointer; uniform sampler2D ramp; out vec4 colour;
float at(int k, float x, float y, float Y) {
  vec4 l = look[clamp(k, 0, ${n - 1})];
  float bend = .11 * sin(Y * 2.3 + .7 + .3 * sin(t * .10)) + .05 * sin(Y * 5.1 + x * 2.4 + t * .07);
  if (k == 1) return clamp(1.02 - .40 * smoothstep(.10, 1.15, y + .10 * (x - .5) + bend * .5), 0., 1.); // the air: night above, light near the ground
  float s = (x + bend - l.z) / l.w;                       // the fold: soft before its crest, quicker after it
  float v = mix(l.x, l.y, smoothstep(-.5, .5, s));
  float crest = s < .18 ? exp(-pow((.18 - s) / .55, 1.6)) : exp(-pow((s - .18) / .13, 1.5));
  return v - crest * (l.y - l.x) * .30 + .02 * sin(x * 4. + Y * 3.);
}
void main() {
  vec2 q = gl_FragCoord.xy / size, p = q - .5; p.x *= aspect;
  vec2 e = p - pointer.xy; p -= e * exp(-dot(e, e) * 6.) * .30 * pointer.z;
  float x = p.x / aspect + .5, y = .5 - p.y; int k = int(k0 + .5); float Y = k0 + y;
  float v = at(k, x, y, Y);
  // The horizon with the section above and below: a wide arc, so every edge of the page is curved ground, not a cut.
  float arc = .055 * (1. - pow(abs(x * 2. - 1.), 2.)) + .012 * sin(x * 3.5 + t * .08);
  float up = y + .040 - arc, down = 1. - y - .012 + arc * .5;
  if (k > 0) { float o = k == 1 ? .97 : at(k - 1, x, 1., k0); v = mix(mix(o, v, .5), v, smoothstep(-.05, .11, up)); }
  if (k < ${n - 1}) { float o = at(k + 1, x, 0., k0 + 1.); v = mix(mix(o, v, .5), v, smoothstep(-.03, .05, down)); }
  if (k == 0) { // the first screen: the night around the Earth comes round under the words, and the record stands on it
    float edge = y - (aspect > 1. ? .735 - .11 * smoothstep(.15, .85, x) + .022 * sin(x * 5. + .6 + t * .09) : .655 + .012 * sin(x * 4. + .6 + t * .09));
    v = mix(v, .97, smoothstep(aspect > 1. ? -.17 : -.10, aspect > 1. ? .075 : .045, edge));
  }
  colour = vec4(texture(ramp, vec2(clamp(v, 0., 1.) * .998 + .001, .5)).rgb, 1.);
}`;

export function light(sections, looks) {
  const n = looks.length, off = document.createElement("canvas"), gl = off.getContext("webgl2", { antialias: false, alpha: false });
  const noise = document.createElement("canvas"); noise.width = noise.height = 256;
  const x = noise.getContext("2d"), im = x.createImageData(256, 256);
  for (let i = 0; i < im.data.length; i += 4) { const g = Math.random() + Math.random() - 1, v = g < 0 ? 0 : 255; im.data.set([v, v, v, Math.abs(g) * 9], i); }
  x.putImageData(im, 0, 0); const url = `url(${noise.toDataURL()})`, px = 256 / Math.min(devicePixelRatio || 1, 2);
  if (!gl) return;
  const u = program(gl, SHADER(n));
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, N, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(ramp()));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const at = { x: 0, y: 0, sx: 0, sy: 0, on: 0, here: false };
  addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; at.x = e.clientX; at.y = e.clientY; if (!at.here && at.on < 0.02) { at.sx = at.x; at.sy = at.y; } at.here = true; }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { at.here = false; });

  sections.forEach((sec, k) => {
    const c = document.createElement("canvas"), g = document.createElement("i"); c.className = "ground"; g.className = "grain"; g.style.background = `${url} 0 0/${px}px`; sec.prepend(c, g);
    const ctx = c.getContext("2d", { alpha: false }), alive = looks[k].alive; let last = 0;
    const paint = (now) => {
      const w = sec.clientWidth, h = sec.clientHeight, W = Math.min(900, Math.round(w * 0.9)), H = Math.round((W * h) / w);
      if (!W || !H) return;
      if (off.width !== W || off.height !== H) { off.width = W; off.height = H; } if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const b = sec.getBoundingClientRect(), tall = w / h < 1;
      gl.viewport(0, 0, W, H); gl.uniform2f(u("size"), W, H); gl.uniform1f(u("t"), still.matches ? 0 : now / 1000); gl.uniform1f(u("k0"), k); gl.uniform1f(u("aspect"), w / h);
      gl.uniform4fv(u("look"), looks.flatMap((l) => (tall ? l.tall ?? [l.at[0], l.at[0] + (l.at[1] - l.at[0]) * 0.35, l.at[2], l.at[3]] : l.at)));
      gl.uniform3f(u("pointer"), (at.sx - w / 2) / h, 0.5 - (at.sy - b.top) / h, still.matches ? 0 : at.on);
      gl.drawArrays(gl.TRIANGLES, 0, 3); ctx.drawImage(off, 0, 0);
    };
    paint(performance.now());
    new ResizeObserver(() => paint(performance.now())).observe(sec);
    // Painted again while still a screen away, so nobody sees it change on arrival.
    new IntersectionObserver((e) => { if (e.at(-1).isIntersecting) paint(performance.now()); }, { rootMargin: "100% 0px" }).observe(sec);
    whileSeen(sec, (now) => {
      if (still.matches || now - last < 48) return;
      const dt = Math.min(0.06, (now - last) / 1000), want = at.here ? 1 : 0, moving = Math.abs(want - at.on) > 0.01 || Math.hypot(at.x - at.sx, at.y - at.sy) > 1;
      last = now;
      if (!alive && !moving) return; // where someone reads and works, the light moves only with them
      at.on += (want - at.on) * dt * 2.5; at.sx += (at.x - at.sx) * dt * 4; at.sy += (at.y - at.sy) * dt * 4; paint(now);
    });
  });
}
