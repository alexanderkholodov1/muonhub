// The ground of the whole page: wide sheets of light lying one over another, always clear, so the page has no seams and its words are
// always read on a light tone. It goes by more slowly than the page, which is what gives it depth; the nearer sheets follow the pointer further.
import { still } from "../measurement/figure.js";

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, light; uniform float time, travel, calm; out vec4 colour;
const vec3 A = vec3(.976,.988,1.), B = vec3(.875,.933,.992), C = vec3(.600,.800,.972), D = vec3(.235,.545,.890);
vec3 tone(float v) { v = clamp(v, 0., 1.) * 3.; return v < 1. ? mix(A, B, smoothstep(0., 1., v)) : v < 2. ? mix(B, C, smoothstep(0., 1., v - 1.)) : mix(C, D, smoothstep(0., 1., v - 2.)); }
void main() {
  vec2 p = (vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) - .5 * size) / size.y;
  float s = sin(.42), k = cos(.42), px = 1.5 / size.y; vec2 q = mat2(k, s, -s, k) * p;
  vec3 c = tone(.10 * smoothstep(-1., 1., q.x + .4 * q.y));
  for (float i = 0.; i < 4.; i++) {
    float y = q.y + travel * (.30 + .09 * i); // nearer sheets go by faster
    float sway = .15 * sin(y * 1.7 + i * 1.3 + time * .16) + .05 * sin(y * 3.7 - i * 2.1 - time * .22) + .30 * sin(y * .55 + i * .5) * smoothstep(0., 1.2, travel);
    float e = q.x - (.06 + i * .30 + sway * (1. - .12 * i)) + dot(light, vec2(.016, .010)) * (i + 1.);
    float v = .08 + i * .17 + .46 * smoothstep(0., .66, e) + .05 * sin(y * 1.4 + i);
    vec3 sheet = tone(v * mix(1., .62, calm)) + vec3(.06, .08, .10) * exp(-e / .035) * step(0., e);
    c *= mix(vec3(1.), vec3(.55, .74, .98), mix(.24, .15, calm) * exp(min(e, 0.) / .13)); // its shadow, of its own colour
    c = mix(c, sheet, smoothstep(-px, px, e));
  }
  colour = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .014, 1.);
}`;
/** The light, shared by the ground, the glass and the sea: -1 to 1 on each axis, 0 at rest. */
export const light = { x: 0, y: 0, tx: 0, ty: 0 };
addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { light.tx = (e.clientX / innerWidth) * 2 - 1; light.ty = (e.clientY / innerHeight) * 2 - 1; } }, { passive: true });
document.documentElement.addEventListener("pointerleave", () => { light.tx = light.ty = 0; });

export function shaders(gl, vertex, fragment, names) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  gl.linkProgram(program); gl.useProgram(program);
  return { program, at: Object.fromEntries(names.map((u) => [u, gl.getUniformLocation(program, u)])) };
}
export const FLAT = "#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p,0,1); }";

export function ground(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!gl) return; // the page's own colour stays
  const { program, at } = shaders(gl, FLAT, FRAGMENT, ["size", "light", "time", "travel", "calm"]);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, "p"); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  let clock = 12, last = 0, odd = false, drawn = -1;
  function paint() {
    const go = scrollY / innerHeight; drawn = scrollY;
    gl.uniform2f(at.size, canvas.width, canvas.height); gl.uniform2f(at.light, light.x, light.y); gl.uniform1f(at.time, clock);
    gl.uniform1f(at.travel, go); gl.uniform1f(at.calm, Math.min(1, Math.max(0, go * 1.1 - 0.1))); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  new ResizeObserver(() => { canvas.width = Math.round(canvas.clientWidth * 0.8); canvas.height = Math.round(canvas.clientHeight * 0.8); gl.viewport(0, 0, canvas.width, canvas.height); paint(); }).observe(canvas);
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
