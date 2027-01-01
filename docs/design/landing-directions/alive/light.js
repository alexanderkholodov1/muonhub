// The light of the page. Its colour belongs to each height of the document, so it scrolls with the text; over it, veils
// of light drift slowly, lean around the pointer and carry a soft wave from each press. It is drawn small and enlarged,
// because light has no edges: a frame costs little.
import { still } from "./seen.js";

const N = 12;
const SHADER = `#version 300 es
precision highp float;
uniform vec2 size; uniform float time, top, scale; uniform float at[${N}]; uniform vec4 stop_[${N}]; uniform vec3 pointer; uniform vec3 waves[4];
out vec4 colour;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
void main() {
  vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) * scale; float y = px.y + top;
  vec4 c = stop_[0];
  for (int i = 1; i < ${N}; i++) c = mix(c, stop_[i], smoothstep(at[i - 1], at[i], y));
  vec2 p = px / 760.; vec2 q = p;
  // The pointer bends what is near it; nothing far away moves.
  vec2 d = p - pointer.xy; float near = exp(-dot(d, d) * 9.) * pointer.z;
  q += vec2(-d.y, d.x) * near * .55 + d * near * -.35;
  float swell = 0.;
  for (int i = 0; i < 4; i++) { float age = waves[i].z; if (age < 0.) continue; vec2 e = p - waves[i].xy; float r = length(e), f = (r - age * .55) * 6.;
    float s = exp(-f * f) * exp(-age * 1.7); swell += s; q += e / max(r, .05) * s * .10; }
  q.y += top / 760. * .35; // farther than the text, it goes by more slowly
  float bend = noise(vec2(q.y * 1.1, time * .035)) * .9 + noise(vec2(q.y * 2.3 + 7., time * .05)) * .35;
  float a = noise(vec2(q.x * 1.5 + bend * 1.3 - time * .018, q.y * .35 + time * .012));
  float b = noise(vec2(q.x * 4.2 + bend * 2.6 + time * .03, q.y * .5 - time * .02));
  float veil = smoothstep(.30, .86, a) * (.35 + 1.0 * b);
  float side = mix(.42, 1., smoothstep(.20, .60, px.x / (size.x * scale)));
  float k = c.a * side;
  vec3 light = mix(vec3(.20, .52, 1.), vec3(1., .56, .32), smoothstep(.35, .85, noise(q * 1.1 + 3. + time * .01)) * .75);
  vec3 base = c.rgb; float dark = 1. - smoothstep(.35, .8, dot(base, vec3(.3, .6, .1)));
  vec3 up = base + light * veil * k * .62 + light * (near * .24 + swell * .22) * c.a;
  vec3 down = base - (1. - light) * (veil * k * .34 + (near * .12 + swell * .10) * c.a);
  vec3 o = mix(down, up, dark);
  o += (hash(gl_FragCoord.xy + fract(time)) - .5) / 420.;
  colour = vec4(o, 1.);
}`;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** `stops()` returns [[y in the document, colour, strength of the veils 0..1], …] from top to bottom, at most ${N}. */
export function light(el, stops) {
  const gl = el.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return { wave() {} };
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, "#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p,0,1); }"], [gl.FRAGMENT_SHADER, SHADER]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(program, n), U = Object.fromEntries(["size", "time", "top", "scale", "at", "stop_", "pointer", "waves"].map((n) => [n, u(n)]));
  const SCALE = 5, pointer = { x: 0, y: 0, sx: 0, sy: 0, on: 0, here: false }, waves = [];
  let time = 40, last = 0, id = 0;
  const measure = () => {
    el.width = Math.ceil(innerWidth / SCALE); el.height = Math.ceil(innerHeight / SCALE);
    gl.viewport(0, 0, el.width, el.height);
    const s = stops(); while (s.length < N) s.push([s.at(-1)[0] + 1, s.at(-1)[1], s.at(-1)[2]]);
    gl.uniform1fv(U.at, s.map((v) => v[0])); gl.uniform4fv(U.stop_, s.flatMap((v) => [...rgb(v[1]), v[2]]));
    gl.uniform2f(U.size, el.width, el.height); gl.uniform1f(U.scale, SCALE);
    ask();
  };
  const frame = (now) => {
    id = 0;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!still.matches) time += dt;
    pointer.on += ((pointer.here ? 1 : 0) - pointer.on) * Math.min(1, dt * 2.5);
    pointer.sx += (pointer.x - pointer.sx) * Math.min(1, dt * 3.5); pointer.sy += (pointer.y - pointer.sy) * Math.min(1, dt * 3.5);
    for (const w of waves) w[2] += dt;
    while (waves[0]?.[2] > 3) waves.shift();
    gl.uniform1f(U.time, time); gl.uniform1f(U.top, scrollY);
    gl.uniform3f(U.pointer, pointer.sx / 760, pointer.sy / 760, still.matches ? 0 : pointer.on);
    gl.uniform3fv(U.waves, [0, 1, 2, 3].flatMap((i) => waves[i] ?? [0, 0, -1]));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!still.matches) ask();
  };
  const ask = () => { if (!id && !document.hidden) id = requestAnimationFrame(frame); };
  const wave = (x, y) => { if (still.matches) return; if (waves.length > 3) waves.shift(); waves.push([x / 760, y / 760, 0]); };
  addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; if (!pointer.here && pointer.on < 0.02) { pointer.sx = e.clientX; pointer.sy = e.clientY; } pointer.x = e.clientX; pointer.y = e.clientY; pointer.here = true; }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { pointer.here = false; });
  addEventListener("pointerdown", (e) => { if (!e.target.closest(".detector, a, button, input")) wave(e.clientX, e.clientY); }, { passive: true });
  addEventListener("scroll", ask, { passive: true }); document.addEventListener("visibilitychange", ask); still.addEventListener("change", ask);
  new ResizeObserver(measure).observe(document.body); addEventListener("resize", measure);
  measure();
  return { wave };
}
