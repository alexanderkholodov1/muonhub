// The ground of each screen, under one light that comes from the upper right, the side that lights the Earth. On the cover it is a
// single wide form that goes from blue, through a pale tone, to copper. The others are quiet and their own: plain light where one
// reads, a fold behind the published cases, ruled paper on the workbench. The pointer moves the light, slowly. One shader paints
// them all, whole each time: a ground is never empty and never a lower quality while it moves.
import { still } from "./figure.js";

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, light; uniform float time, rule; uniform vec3 back[2], form[3], shadow, rim; uniform vec4 shape;
out vec4 colour;
float edge(float x) { return shape.x + shape.y * (x - .98) + shape.z * sin(x * 1.75 + shape.w + time * .05) + shape.z * .28 * sin(x * 3.7 - shape.w + time * .031); }
void main() {
  vec2 q = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y), p = q / size.y; float u = p.x / (size.x / size.y);
  float glow = smoothstep(1.35, .0, length((vec2(u, p.y) - vec2(.86 + light.x * .12, .02 + light.y * .12)) * vec2(1.15, .9)));
  vec3 c = mix(back[0], back[1], glow);
  if (shape.x < 1.5) {
    float line = edge(p.x), slope = (edge(p.x + .01) - line) * 100., d = (p.y - line) / sqrt(1. + slope * slope);
    float under = edge(p.x + .05 + light.x * .03) - .02 - light.y * .015;
    c = mix(c, c * shadow, .55 * exp(-max(under - p.y, 0.) * 7.));
    float turn = clamp(u + .10 * sin(p.x * 1.4 + time * .04) + d * .22 + light.x * .05, 0., 1.);
    vec3 f = turn < .5 ? mix(form[0], form[1], smoothstep(0., 1., turn * 2.)) : mix(form[1], form[2], smoothstep(0., 1., turn * 2. - 1.));
    f = mix(f, rim, .8 * exp(-max(d, 0.) * 9.) * smoothstep(-.1, .9, u + light.x * .1));
    f = mix(f, f * shadow, .30 * smoothstep(.12, .75, d));
    c = mix(c, f, smoothstep(-.9, .9, d * size.y));
  }
  if (rule > 0.) {
    // Millimetre paper: a line every 8 pixels of the page, stronger every 5.
    vec2 m = abs(fract(q / (8. * rule) + .5) - .5) * 8. * rule, k = abs(fract(q / (40. * rule) + .5) - .5) * 40. * rule;
    c = mix(c, shadow, .12 * max(1. - min(m.x, 1.), 1. - min(m.y, 1.)) + .16 * max(1. - min(k.x, 1.), 1. - min(k.y, 1.)));
  }
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  colour = vec4(c + grain * .012, 1.);
}`;
// back: away from the light, and near it. form: the colours of the wide form, from left to right; shape.x above 1.5 means none.
const NONE = [2, 0, 0, 0], GROUNDS = {
  dawn: { back: ["#edf3f9", "#ffffff"], form: ["#a9cbea", "#dfe9f3", "#e2ad89"], rim: "#ffffff", shadow: "#b3c6de", shape: [0.60, -0.27, 0.05, 2.2] },
  sand: { back: ["#e9f0f7", "#ffffff"], form: ["#d8e5f1", "#eef0f0", "#f5dfcf"], rim: "#ffffff", shadow: "#bccce0", shape: [0.64, 0.24, 0.06, 3.4] },
  blue: { back: ["#0a2c60", "#1d579b"], form: ["#0c3672", "#164c8d", "#2362a8"], rim: "#3b7cc2", shadow: "#6f8cb5", shape: [0.40, -0.20, 0.07, 2.4] },
  paper: { back: ["#e6eef6", "#ffffff"], form: NONE, rim: "#ffffff", shadow: "#ffffff", shape: NONE },
  bench: { back: ["#cfdfef", "#f3f7fb"], form: NONE, rim: "#ffffff", shadow: "#3f74ad", shape: NONE, rule: 1 },
  world: { back: ["#06193a", "#0f3a72"], form: ["#0a2a58", "#0f3a74", "#1b5697"], rim: "#3b78b8", shadow: "#5f7ba3", shape: [0.72, -0.30, 0.08, 0.6] },
};
const hex = (list) => (typeof list[0] === "number" ? ["#000000", "#000000", "#000000"] : list).flatMap((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
/** The light, shared by the grounds, the sheets' shadows and the sea: -1 to 1 on each axis, 0 at rest. */
export const light = { x: 0, y: 0, tx: 0, ty: 0 };
addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { light.tx = (e.clientX / innerWidth) * 2 - 1; light.ty = (e.clientY / innerHeight) * 2 - 1; } }, { passive: true });
document.documentElement.addEventListener("pointerleave", () => { light.tx = light.ty = 0; });

export function grounds() {
  const work = document.createElement("canvas"), gl = work.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return; // the plain colour of each section stays
  const program = gl.createProgram(), at = {};
  for (const [type, source] of [[gl.VERTEX_SHADER, "#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p,0,1); }"], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  for (const u of ["size", "light", "time", "rule", "back", "form", "shape", "shadow", "rim"]) at[u] = gl.getUniformLocation(program, u);

  const all = [...document.querySelectorAll("canvas[data-ground]")].map((el) => ({ el, ctx: el.getContext("2d", { alpha: false }), g: GROUNDS[el.dataset.ground], seen: false }));
  let clock = 20;
  function paint(v) {
    const W = v.el.width, H = v.el.height;
    if (!W || !H) return;
    if (work.width < W || work.height < H) { work.width = Math.max(work.width, W); work.height = Math.max(work.height, H); }
    gl.viewport(0, 0, W, H);
    gl.uniform2f(at.size, W, H); gl.uniform2f(at.light, light.x, light.y);
    gl.uniform1f(at.time, clock); gl.uniform1f(at.rule, (v.g.rule ?? 0) * v.d);
    gl.uniform3fv(at.back, hex(v.g.back)); gl.uniform3fv(at.form, hex(v.g.form)); gl.uniform3fv(at.rim, hex([v.g.rim])); gl.uniform3fv(at.shadow, hex([v.g.shadow])); gl.uniform4fv(at.shape, v.g.shape);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    v.ctx.drawImage(work, 0, work.height - H, W, H, 0, 0, W, H);
  }
  for (const v of all) {
    new ResizeObserver(() => { const d = (v.d = Math.min(devicePixelRatio || 1, v.g.rule ? 2 : 1.25)); v.el.width = Math.round(v.el.clientWidth * d); v.el.height = Math.round(v.el.clientHeight * d); paint(v); }).observe(v.el);
    new IntersectionObserver((e) => { v.seen = e.at(-1).isIntersecting; }, { rootMargin: "120px" }).observe(v.el);
  }
  let last = 0, odd = false;
  const step = (t) => {
    requestAnimationFrame(step);
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (document.hidden || still.matches) return;
    const k = 1 - Math.exp(-dt * 2.6), move = Math.abs(light.tx - light.x) + Math.abs(light.ty - light.y);
    light.x += (light.tx - light.x) * k; light.y += (light.ty - light.y) * k; clock += dt;
    if (move > 0.004) for (const v of all) if (v.seen) { v.el.parentElement.style.setProperty("--lx", (-light.x).toFixed(3)); v.el.parentElement.style.setProperty("--ly", (-light.y).toFixed(3)); }
    if ((odd = !odd)) for (const v of all) if (v.seen) paint(v);
  };
  requestAnimationFrame(step);
}
