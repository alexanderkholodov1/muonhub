export const still = matchMedia("(prefers-reduced-motion: reduce)");

// While the page goes by fast nobody can see a picture change: it keeps its last frame and scrolling has the machine.
let fast = 0, lastY = scrollY, lastT = 0;
addEventListener("scroll", () => { const t = performance.now(); if (Math.abs(scrollY - lastY) / Math.max(8, t - lastT) > 1) fast = t + 160; lastY = scrollY; lastT = t; }, { passive: true });
export const busy = () => performance.now() < fast;

/** A canvas that knows its size in CSS pixels and is drawn again when it changes. */
export function canvas(el, draw) {
  const ctx = el.getContext("2d"), box = { ctx, w: 0, h: 0, draw: () => box.w && render() }, ratio = () => Math.min(devicePixelRatio || 1, 1.75);
  const render = () => { const d = ratio(); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, box.w, box.h); draw(ctx, box.w, box.h); };
  new ResizeObserver(() => { const d = ratio(), w = el.clientWidth, h = el.clientHeight; if (w === box.w && h === box.h) return; box.w = w; box.h = h; el.width = Math.round(w * d); el.height = Math.round(h * d); box.draw(); }).observe(el);
  return box;
}
/** Runs `step(now)` each frame while the element is on screen, the page is visible and nobody is scrolling fast. */
export function whileSeen(el, step) {
  let seen = false, id = 0;
  const plan = () => { if (!id && seen && !document.hidden) id = requestAnimationFrame((t) => { id = 0; if (!busy()) step(t); plan(); }); };
  new IntersectionObserver((e) => { seen = e.at(-1).isIntersecting; plan(); }).observe(el);
  document.addEventListener("visibilitychange", plan);
}
export function program(gl, fragment) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, "#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p,0,1); }"], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p); gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(gl.getAttribLocation(p, "p"), 2, gl.FLOAT, false, 0, 0);
  const at = {}; return (n) => (at[n] ??= gl.getUniformLocation(p, n));
}
