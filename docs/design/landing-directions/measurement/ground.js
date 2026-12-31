// The ground of each screen: one wide form, like light through moving water, and one ramp of colour that runs through it. It flows by
// itself, answers the pointer and moves with the page. Where a screen is read, the form gives way to a calm tone. One shader paints
// them all, whole each time: a ground is never empty and never a lower quality while it moves.
import { still } from "./figure.js";

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, light; uniform float time, flow, fall; uniform vec3 ramp[5], base; uniform vec4 form, calm;
out vec4 colour;
vec3 tone(float v) {
  v = clamp(v, 0., 1.) * 4.; vec3 c = ramp[0];
  for (int i = 0; i < 4; i++) c = mix(c, ramp[i + 1], smoothstep(0., 1., v - float(i)));
  return c;
}
// form: angle, scale, how far it bends, how much it shines.
vec2 bend(vec2 p) {
  float s = sin(form.x), c = cos(form.x); p = mat2(c, s, -s, c) * p * form.y;
  for (float i = 1.; i < 4.; i++) {
    p.x += form.z / i * sin(i * 1.55 * p.y + time * .22 + i * 1.7 + flow * 1.3);
    p.y += form.z / i * cos(i * 1.25 * p.x - time * .17 + i * .9 + light.x * .35);
  }
  return p;
}
float height(vec2 p) { p = bend(p); return .5 + .5 * sin(p.y * 1.7 + p.x * .55 + light.y * .3); }
void main() {
  vec2 q = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y), uv = q / size, p = (q - .5 * size) / size.y;
  float v = height(p), e = .012; vec2 slope = vec2(height(p + vec2(e, 0.)) - v, height(p + vec2(0., e)) - v) / e;
  vec3 n = normalize(vec3(-slope * .55, 1.)), l = normalize(vec3(.55 + light.x * .5, -.6 + light.y * .5, .75));
  float lit = dot(n, l), shine = pow(max(lit, 0.), 22.);
  vec3 c = tone(mix(v, uv.y + (v - .5) * .22, fall));
  c *= 1. + (lit - .72) * .16; c += shine * form.w;
  float rest = 1. - smoothstep(calm.z, calm.w, length((uv - calm.xy) * vec2(1., .72)));
  c = mix(c, base, rest);
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  colour = vec4(c + grain * .008, 1.);
}`;
// ramp: the colours the form goes through. base and calm: the tone where one reads, its centre, and where it begins and ends to give way.
const GROUNDS = {
  dawn: { ramp: ["#3f8bdc", "#a5cff3", "#f4f9fe", "#fbdcc4", "#dd8f5b"], form: [-0.42, 1.05, 0.62, 0.16], base: "#f3f8fd", calm: [0.12, 0.42, 0.16, 0.62] },
  sky: { ramp: ["#04112b", "#08275a", "#0f4488", "#2467b0", "#3a80c8"], form: [0.2, 1.1, 0.5, 0.05], base: "#08275a", calm: [9, 9, 0, 1], fall: 0.86 },
  blue: { ramp: ["#051a3f", "#0b3a7c", "#1560b4", "#0c3f86", "#2f83d6"], form: [0.5, 1.0, 0.7, 0.10], base: "#0b3676", calm: [0.55, 0.12, 0.25, 0.7] },
  paper: { ramp: ["#8fc1ef", "#d3e7f9", "#f7fbff", "#fdeee2", "#f0bd97"], form: [0.75, 0.95, 0.6, 0.14], base: "#f0f6fc", calm: [0.5, 0.12, 0.3, 0.8] },
  bench: { ramp: ["#5fa3e6", "#a9d0f4", "#eaf4fd", "#fdf5ee", "#f3c5a3"], form: [-0.7, 1.0, 0.66, 0.14], base: "#e3eef9", calm: [0.5, 0.1, 0.36, 0.85] },
  sand: { ramp: ["#e2a273", "#f7d9c1", "#fdf8f3", "#d9e9f8", "#8dbcea"], form: [0.35, 1.0, 0.6, 0.14], base: "#f8f8f8", calm: [0.12, 0.45, 0.16, 0.62] },
  world: { ramp: ["#030f28", "#082a5e", "#114c93", "#0a3470", "#1a5aa6"], form: [-0.35, 0.95, 0.72, 0.03], base: "#08295c", calm: [0.1, 0.3, 0.05, 0.5] },
};
const hex = (list) => list.flatMap((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
/** The light, shared by the grounds, the glass and the sea: -1 to 1 on each axis, 0 at rest. */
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
  for (const u of ["size", "light", "time", "flow", "fall", "ramp", "base", "form", "calm"]) at[u] = gl.getUniformLocation(program, u);

  const all = [...document.querySelectorAll("canvas[data-ground]")].map((el) => ({ el, ctx: el.getContext("2d", { alpha: false }), g: GROUNDS[el.dataset.ground], seen: false }));
  let clock = 20;
  function paint(v) {
    const W = v.el.width, H = v.el.height;
    if (!W || !H) return;
    if (work.width < W || work.height < H) { work.width = Math.max(work.width, W); work.height = Math.max(work.height, H); }
    gl.viewport(0, 0, W, H);
    gl.uniform2f(at.size, W, H); gl.uniform2f(at.light, light.x, light.y);
    gl.uniform1f(at.time, clock); gl.uniform1f(at.fall, v.g.fall ?? 0);
    gl.uniform1f(at.flow, still.matches ? 0 : v.el.getBoundingClientRect().top / innerHeight);
    gl.uniform3fv(at.ramp, hex(v.g.ramp)); gl.uniform3fv(at.base, hex([v.g.base])); gl.uniform4fv(at.form, v.g.form); gl.uniform4fv(at.calm, v.g.calm);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    v.ctx.drawImage(work, 0, work.height - H, W, H, 0, 0, W, H);
  }
  // Nothing here is finer than a wide gradient: half the pixels of the page draw it whole, and leave the graphics card for the rest.
  for (const v of all) {
    new ResizeObserver(() => { v.el.width = Math.ceil(v.el.clientWidth / 2); v.el.height = Math.ceil(v.el.clientHeight / 2); paint(v); }).observe(v.el);
    new IntersectionObserver((e) => { v.seen = e.at(-1).isIntersecting; }, { rootMargin: "120px" }).observe(v.el);
  }
  let last = 0, odd = false;
  const step = (t) => {
    requestAnimationFrame(step);
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (document.hidden || still.matches) return;
    const k = 1 - Math.exp(-dt * 2.6), move = Math.abs(light.tx - light.x) + Math.abs(light.ty - light.y);
    light.x += (light.tx - light.x) * k; light.y += (light.ty - light.y) * k; clock += dt;
    if (move > 0.004) for (const v of all) if (v.seen) { v.el.parentElement.style.setProperty("--lx", light.x.toFixed(3)); v.el.parentElement.style.setProperty("--ly", light.y.toFixed(3)); }
    if ((odd = !odd)) for (const v of all) if (v.seen) paint(v);
  };
  requestAnimationFrame(step);
}
