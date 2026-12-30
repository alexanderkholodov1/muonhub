// The light of the page: one sheet, folded once in every section, read through one ramp of colours in the light
// sections and another in the dark ones. It is one field and one ramp; no colour is ever laid over another. The pointer bends the sheet.
// Each section keeps its own last picture, so scrolling moves finished pictures and waits for nothing.
import { program, still, whileSeen } from "./seen.js";

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const lab = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)), l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b); return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]; };
const rgb = ([L, a, b]) => { const l = (L + 0.3963 * a + 0.2158 * b) ** 3, m = (L - 0.1056 * a - 0.0639 * b) ** 3, s = (L - 0.0895 * a - 1.2915 * b) ** 3; return [4.0767 * l - 3.3077 * m + 0.231 * s, -1.2685 * l + 2.6098 * m - 0.3413 * s, -0.0042 * l - 0.7034 * m + 1.7076 * s].map((v) => gam(Math.min(1, Math.max(0, v)))); };
const N = 512;
function ramp(stops) {
  const out = [], L = stops.map(([t, h]) => [t, lab(h)]);
  for (let i = 0, k = 1; i < N; i++) { const t = i / (N - 1); while (k < L.length - 1 && L[k][0] < t) k++; const [a, A] = L[k - 1], [b, B] = L[k], u = Math.min(1, Math.max(0, (t - a) / (b - a))), f = u * 0.55 + u * u * (3 - 2 * u) * 0.45; out.push(...rgb(A.map((v, j) => v + (B[j] - v) * f)), 1); }
  return out;
}
const SHADER = (n) => `#version 300 es
precision highp float;
uniform vec2 size; uniform float t, k0, aspect; uniform vec4 fold[${n}]; uniform float gain[${n}], turn[${n}], shade[${n}], flow[${n}]; uniform vec3 pointer; uniform sampler2D ramp; out vec4 colour;
float sheet(int k, vec2 p) {
  if (k < 0 || k >= ${n}) return 0.;
  vec4 f = fold[k]; float s = sin(f.x), c = cos(f.x), w = f.z, u = t; float a1 = .6 + .45 * sin(u * .13), a2 = .7 * sin(u * .10 + 1.), a3 = 1.9 + .5 * sin(u * .09 + 2.), a4 = .8 + .6 * sin(u * .12 + 4.);
  float keep = 1. - smoothstep(.40, .62, abs(p.y)); if (keep <= 0.) return 0.;
  vec2 q = mat2(c, s, -s, c) * p;
  q.x += .35 * sin(q.y * 1.7 + a1); q.y += w * .42 * sin(q.x * 1.55 + a2 + turn[k]);
  q.x += .28 * sin(q.y * 2.6 + a3); q.y += w * .20 * sin(q.x * 2.9 + a4);
  float d = q.y - f.y, wide = f.w * (1. + .5 * sin(q.x * 1.2 + .4 * a2 + .4));
  float v = d < 0. ? exp(-pow(-d / (.14 + .16 * wide), 1.35)) : exp(-pow(d / (wide * 1.35), 1.25));
  return v * (.82 + .18 * sin(q.x * 2.1 + .5 + a2 * .5)) * (.94 + .06 * sin(q.y * 5. + q.x * 3.)) * keep * gain[k]
    * (1. - shade[k] * (aspect > 1. ? 1. - smoothstep(-.15 * aspect, .18 * aspect, p.x) : smoothstep(-.02, .22, p.y)));
}
// The light sections share one field, from the left edge to the right one and without a seam from section to section: it is
// a function of the height in the page. Two folds run down it, each with a soft side and a sharp one.
float crease(float d, float soft, float hard) { return d < 0. ? exp(-pow(-d / soft, 1.4)) : exp(-pow(d / hard, 1.4)); }
float river(vec2 p, float Y) {
  float a = .5 * sin(t * .11), b = .5 * sin(t * .08 + 2.), x = p.x / aspect + .5;
  float bend = .13 * sin(Y * 1.9 + .4 + a) + .06 * sin(Y * 4.3 + x * 2.2 + 1.2 + b);
  float s = x + bend + .05 * sin(x * 5. + Y * 1.3 + b);
  float v = smoothstep(.16, 1.22, s);
  v -= .30 * crease(s - .80 - .05 * sin(Y * 2.7 + b), .20, .035) * smoothstep(.3, .75, s);
  v += .10 * crease(s - .55 - .06 * sin(Y * 2.1 + 2. + a), .22, .05);
  return clamp(v, 0., 1.) * (aspect < 1. ? .56 : 1.); // on a phone the words cross the whole width
}
void main() {
  vec2 p = gl_FragCoord.xy / size - .5; p.x *= aspect;
  vec2 e = p - pointer.xy; p -= e * exp(-dot(e, e) * 7.) * .42 * pointer.z;
  int k = int(k0);
  float v = flow[k] > .5 ? river(p, k0 - p.y) : 1. - (1. - sheet(k, p)) * (1. - sheet(k - 1, p - vec2(0, 1))) * (1. - sheet(k + 1, p + vec2(0, 1)));
  colour = vec4(texture(ramp, vec2(v * .998 + .001, (k0 + .5) / ${n}.)).rgb, 1.);
}`;

/** `looks` has one entry for each section: { angle, y, bend, wide, gain, ramp: [[0..1, colour], …] }. */
export function sheets(sections, looks) {
  const n = looks.length, off = document.createElement("canvas"), gl = off.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false });
  const noise = document.createElement("canvas"); noise.width = noise.height = 192;
  const x = noise.getContext("2d"), im = x.createImageData(192, 192);
  for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() < 0.5 ? 0 : 255; im.data.set([v, v, v, Math.random() * 9], i); }
  x.putImageData(im, 0, 0); const url = `url(${noise.toDataURL()})`, px = 192 / Math.min(devicePixelRatio || 1, 2);
  if (!gl) return;
  const u = program(gl, SHADER(n));
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, N, n, 0, gl.RGBA, gl.FLOAT, new Float32Array(looks.flatMap((l) => ramp(l.ramp))));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.uniform4fv(u("fold"), looks.flatMap((l) => [l.angle, l.y, l.bend, l.wide])); gl.uniform1fv(u("gain"), looks.map((l) => l.gain ?? 1)); gl.uniform1fv(u("turn"), looks.map((l) => l.turn ?? 0)); gl.uniform1fv(u("flow"), looks.map((l) => (l.flow ? 1 : 0))); gl.uniform1fv(u("shade"), looks.map((l) => l.shade ?? 0.5)); // less light where the words are
  const at = { x: 0, y: 0, sx: 0, sy: 0, on: 0, here: false };
  addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; at.x = e.clientX; at.y = e.clientY; if (!at.here && at.on < 0.02) { at.sx = at.x; at.sy = at.y; } at.here = true; }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { at.here = false; });

  sections.forEach((sec, k) => {
    const c = document.createElement("canvas"), g = document.createElement("i"); c.className = "ground"; g.className = "grain"; g.style.background = `${url} 0 0/${px}px`; sec.prepend(c, g);
    const ctx = c.getContext("2d", { alpha: false }); let last = 0;
    const paint = (now) => {
      const w = sec.clientWidth, h = sec.clientHeight, W = Math.min(960, Math.round(w * 0.9)), H = Math.round((W * h) / w);
      if (off.width !== W || off.height !== H) { off.width = W; off.height = H; } if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const b = sec.getBoundingClientRect();
      gl.viewport(0, 0, W, H); gl.uniform2f(u("size"), W, H); gl.uniform1f(u("t"), still.matches ? 0 : now / 1000); gl.uniform1f(u("k0"), k); gl.uniform1f(u("aspect"), w / h);
      gl.uniform3f(u("pointer"), (at.sx - w / 2) / h, 0.5 - (at.sy - b.top) / h, still.matches ? 0 : at.on);
      gl.drawArrays(gl.TRIANGLES, 0, 3); ctx.drawImage(off, 0, 0);
    };
    paint(performance.now());
    new ResizeObserver(() => paint(performance.now())).observe(sec);
    // Painted again while still a screen away, so nobody sees it change on arrival.
    new IntersectionObserver((e) => { if (e.at(-1).isIntersecting) paint(performance.now()); }, { rootMargin: "100% 0px" }).observe(sec);
    whileSeen(sec, (now) => { if (still.matches) return; if (now - last < 45) return; const dt = Math.min(0.05, (now - last) / 1000); last = now; at.on += ((at.here ? 1 : 0) - at.on) * dt * 2.5; at.sx += (at.x - at.sx) * dt * 4; at.sy += (at.y - at.sy) * dt * 4; paint(now); });
  });
}
