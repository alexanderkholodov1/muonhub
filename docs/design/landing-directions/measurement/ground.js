// One ground for the whole page: sheets of coloured light that lie one over another, each with a clear edge that shades the one beneath.
// All take their colour from one ramp. The ground never scrolls and has no seams: going from a screen to the next, its ramp and
// its sheets become those of the next. The sheets sway, and the nearer ones follow the pointer further.
import { still } from "./figure.js";

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, light; uniform float time; uniform vec3 ramp[5]; uniform vec4 form; out vec4 colour;
vec3 tone(float v) { v = clamp(v, 0., 1.) * 4.; vec3 c = ramp[0]; for (int i = 0; i < 4; i++) c = mix(c, ramp[i + 1], smoothstep(0., 1., v - float(i))); return c; }
// form: angle, where the first sheet begins, the distance between sheets, how much they shade.
void main() {
  vec2 p = (vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) - .5 * size) / size.y; float s = sin(form.x), k = cos(form.x);
  vec2 q = mat2(k, s, -s, k) * p; float px = 1.5 / size.y;
  vec3 c = tone(.10 * smoothstep(-1., 1., q.x + .4 * q.y));
  for (float i = 0.; i < 4.; i++) {
    float sway = .17 * sin(q.y * 1.7 + i * 1.3 + time * .23) + .05 * sin(q.y * 3.7 - i * 2.1 - time * .31);
    float e = q.x - (form.y + i * form.z + sway * (1. - .12 * i)) + dot(light, vec2(.016, .010)) * (i + 1.);
    float v = .10 + i * .19 + .42 * smoothstep(0., form.z * 2.2, e) + .05 * sin(q.y * 1.4 + i + time * .12);
    vec3 sheet = tone(v) + .10 * exp(-e / .035) * step(0., e) * (.4 + tone(.6));
    c *= mix(vec3(1.), mix(ramp[4], ramp[3], .5) / max(max(ramp[3].r, ramp[3].g), ramp[3].b), form.w * exp(min(e, 0.) / .13)); // its shadow is of its own colour
    c = mix(c, sheet, smoothstep(-px, px, e));
  }
  colour = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .016, 1.);
}`;
const LOOK = {
  what: { ramp: ["#f8fbff", "#dcecfc", "#8ec5f6", "#2f82dc", "#10438f"], form: [0.42, 0.06, 0.3, 0.22] },
  how: { ramp: ["#f3f8fe", "#e2effc", "#bfdcf8", "#7fb9f0", "#3f8fe0"], form: [1.15, 0.02, 0.2, 0.1] },
  sky: { ramp: ["#030b1f", "#05173b", "#082b66", "#0f4699", "#2f79d0"], form: [-1.25, -0.1, 0.24, 0.3] },
  detector: { ramp: ["#04112c", "#08275c", "#0e4597", "#1f6fd0", "#6db4f5"], form: [-0.5, -0.35, 0.42, 0.34] },
  bench: { ramp: ["#f6fafe", "#e4f0fc", "#c4dff9", "#8ac0f3", "#4797e4"], form: [-0.75, 0.2, 0.26, 0.1] },
  join: { ramp: ["#030b1f", "#061c47", "#0b3780", "#185fbd", "#4b9cf0"], form: [0.35, 0.1, 0.36, 0.34] },
};
const BLUE = [0.22, 0.5, 0.88];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
/** The light, shared by the ground, the glass and the sea: -1 to 1 on each axis, 0 at rest. */
export const light = { x: 0, y: 0, tx: 0, ty: 0 };
addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { light.tx = (e.clientX / innerWidth) * 2 - 1; light.ty = (e.clientY / innerHeight) * 2 - 1; } }, { passive: true });
document.documentElement.addEventListener("pointerleave", () => { light.tx = light.ty = 0; });

export function ground(canvas, sections) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false }), at = {};
  const looks = sections.map((s) => { const l = LOOK[s.id]; return [...l.ramp.flatMap(rgb), ...l.form]; });
  if (gl) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, "#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p,0,1); }"], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program); gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
    for (const u of ["size", "light", "time", "ramp", "form"]) at[u] = gl.getUniformLocation(program, u);
  }
  let clock = 12, last = 0, odd = false, drawn = -1, tops = [];
  function paint() {
    const y = scrollY; let i = tops.findLastIndex((t) => t <= y + 1); i = Math.max(0, i);
    const n = Math.min(i + 1, looks.length - 1), f = n === i ? 0 : (y - tops[i]) / (tops[n] - tops[i]), k = Math.max(0, Math.min(1, (f - 0.2) / 0.6)), m = k * k * (3 - 2 * k);
    // Between a clear screen and a dark one the colours go through blue, never through grey.
    const now = looks[i].map((v, j) => { const c = v + (looks[n][j] - v) * m; return j < 15 ? c + (BLUE[j % 3] - c) * 2.6 * m * (1 - m) * Math.min(1, Math.abs(looks[n][1] - looks[i][1]) * 1.4) : c; });
    drawn = y;
    if (!gl) { canvas.style.background = `rgb(${now.slice(3, 6).map((v) => v * 255)})`; return; }
    gl.uniform2f(at.size, canvas.width, canvas.height); gl.uniform2f(at.light, light.x, light.y); gl.uniform1f(at.time, clock);
    gl.uniform3fv(at.ramp, now.slice(0, 15)); gl.uniform4fv(at.form, now.slice(15)); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const fit = () => { canvas.width = Math.round(canvas.clientWidth * 0.8); canvas.height = Math.round(canvas.clientHeight * 0.8); gl?.viewport(0, 0, canvas.width, canvas.height); tops = sections.map((s) => s.offsetTop); paint(); };
  new ResizeObserver(fit).observe(canvas); new ResizeObserver(fit).observe(document.body);
  const step = (t) => {
    requestAnimationFrame(step);
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (document.hidden) return;
    if (still.matches) { if (drawn !== scrollY) paint(); return; }
    const k = 1 - Math.exp(-dt * 3.2), move = Math.abs(light.tx - light.x) + Math.abs(light.ty - light.y);
    light.x += (light.tx - light.x) * k; light.y += (light.ty - light.y) * k; clock += dt;
    if (move > 0.004) { document.body.style.setProperty("--lx", light.x.toFixed(3)); document.body.style.setProperty("--ly", light.y.toFixed(3)); }
    if ((odd = !odd) || drawn !== scrollY) paint();
  };
  requestAnimationFrame(step);
}
