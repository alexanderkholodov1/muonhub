/* Draws dyed cloth and twisted cord. Each cord is a ribbon whose fragments are shaded as a round,
   plied yarn: strands, fibres, coils where it is knotted, and a soft shadow on the cloth. */
(function () {
  "use strict";
  const CLOTH = `#version 300 es
precision highp float;
#define MAXP 8
out vec4 o;
uniform vec2 uRes; uniform float uX, uDpr;
uniform float uEdge[MAXP]; uniform vec3 uDye[MAXP]; uniform int uN;
float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec2 s = vec2(gl_FragCoord.x, uRes.y-gl_FragCoord.y)/uDpr;
  vec2 p = vec2(s.x+uX, s.y);
  vec3 c = uDye[0]; float seam = 1e4;
  for(int i=0;i<uN;i++){ if(p.x > uEdge[i]) c = uDye[i]; if(i>0) { float d=p.x-uEdge[i]; if(abs(d)<abs(seam)) seam=d; } }
  // weave: threads over and under
  vec2 q = p/3.4; vec2 id = floor(q); vec2 f = fract(q)-.5;
  float over = mod(id.x+id.y,2.);
  float th = over>.5 ? (1.-3.2*f.y*f.y) : (1.-3.2*f.x*f.x);
  float slub = n(vec2(p.x*.02, id.y*.9))*.5 + n(vec2(id.x*.9, p.y*.02))*.5;
  float fold = n(vec2(p.x*.0032, p.y*.0011+3.))*.65 + n(vec2(p.x*.009+7., p.y*.002))*.35;
  float light = .74 + .34*th*.55 + (slub-.5)*.30 + (fold-.5)*.46;
  light *= mix(1.16,.70, smoothstep(0.,1.15,length((s/(uRes/uDpr)-vec2(.34,.18))*vec2(1.,.95))));
  c = c*light + c*c*.12*(fold);
  // the seam between two cloths, sewn by hand
  float fs = smoothstep(9.,0.,abs(seam-3.));
  c *= 1. - .55*smoothstep(7.,0.,abs(seam+1.));
  c += c*.35*smoothstep(8.,0.,abs(seam-8.));
  float y = mod(p.y, 26.); float wob = n(vec2(floor(p.y/26.), 2.))*5.-2.5;
  float sl = (seam - 0. - wob) - (y-9.)*.45;
  float st = smoothstep(2.6,1.6,abs(sl))*smoothstep(0.,2.,y)*smoothstep(18.,16.,y);
  c = mix(c, vec3(1.,.93,.82)*(.72+.3*(1.-abs(sl)/2.6)), st);
  o = vec4(c,1.);
}`;
  const VS = `#version 300 es
in vec2 aP, aT; in vec4 aS; in vec3 aA, aB; in float aG;
uniform vec2 uRes, uOff; uniform float uX, uDpr, uGrow;
out vec2 vT; out vec4 vS; out vec3 vA, vB; out float vG;
void main(){
  vec2 nrm = vec2(-aT.y, aT.x);
  float lift = clamp(aS.z/5., .15, 1.);
  float w = aS.z*1.12 + uGrow*lift;
  vec2 p = aP + nrm*aS.x*w + uOff*lift*(1.+aS.z*.05) - vec2(uX,0.);
  vT=aT; vS=vec4(aS.x*w/aS.z, aS.yzw); vA=aA; vB=aB; vG=aG;
  gl_Position = vec4(p*uDpr/uRes*2.-1., 0., 1.); gl_Position.y *= -1.;
}`;
  const FS = `#version 300 es
precision highp float;
in vec2 vT; in vec4 vS; in vec3 vA, vB; in float vG; out vec4 o;
uniform float uShadow, uDpr;
float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){
  float v=vS.x, s=vS.y, r=vS.z, k=vS.w;
  if(uShadow>.5){ float a=smoothstep(1.+8.*clamp(r/5.,.15,1.)/r,.15,abs(v)); o=vec4(.09,0.,.05,a*.52); return; }
  float fuzz = n(vec2(s*.55, v*3.))*.6 + n(vec2(s*1.7, v*5.))*.4;
  float edge = abs(v) + (fuzz-.5)*min(.30, 2.4/r);
  float px = 1./(r*uDpr);
  float a = smoothstep(1.+px*1.3, 1.-px*1.3, edge);
  if(a<.01) discard;
  float vv=clamp(v,-.995,.995); float th=asin(vv), z=sqrt(1.-vv*vv);
  // plied strands along the cord; coils across it where it is knotted
  float ply = th*3./3.14159 + s/(r*2.1);
  float coil = s/(r*.62) + vv*.35 + th*.12;
  float u = mix(ply, coil, k);
  float f = fract(u)*2.-1., id=floor(u);
  float hgt = sqrt(max(1.-f*f,0.)); float fine = smoothstep(3.,9.,r*uDpr);
  vec2 dir = mix(normalize(vec2(.62,.78)), vec2(.10,1.), k); // slope of the strand in (across, along)
  float fib = n(vec2(u*9., (s*dir.x - vv*r*dir.y)*.16))*.6 + n(vec2(u*21., s*.35+vv*4.))*.4;
  fib = mix(.5, fib, fine);
  vec3 nl = normalize(vec3(vv*.95 + f*dir.x*.62, f*dir.y*.75, z*.9+.18));
  vec2 pr=vec2(-vT.y,vT.x);
  vec3 N = vec3(pr*nl.x + vT*nl.y, nl.z);
  vec3 L = normalize(vec3(-.5,-.62,.72));
  float d = dot(N,L)*.5+.5;
  float occ = mix(.30,1.,smoothstep(0.,.75,hgt))*mix(.52,1.,smoothstep(0.,.8,z));
  vec3 c = mod(id,3.)<.5 ? vB : vA;
  c = mix(c, vA, k*.75);
  c *= (.22 + 1.05*d*d)*occ*(.80+.42*fib);
  c += (c*.6+.10)*pow(max(dot(reflect(-L,N),vec3(0.,0.,1.)),0.),9.)*.55*hgt;
  c += vec3(1.,.82,.35)*vG*(.55+.6*fib);
  o = vec4(c,1.)*a; o.a=a;
}`;
  const STRIDE = 15;
  window.Yarn = function (canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true });
    if (!gl) return null;
    const make = (v, f, attrs) => {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); }
      attrs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const c = {}; return { p, u: (n) => (n in c ? c[n] : (c[n] = gl.getUniformLocation(p, n))) };
    };
    const cloth = make("#version 300 es\nin vec2 aP; void main(){ gl_Position=vec4(aP,0.,1.); }", CLOTH, ["aP"]);
    const yarn = make(VS, FS, ["aP", "aT", "aS", "aA", "aB", "aG"]);
    const quadA = gl.createVertexArray(); gl.bindVertexArray(quadA);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const va = gl.createVertexArray(); gl.bindVertexArray(va);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    let off = 0; [2, 2, 4, 3, 3, 1].forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, off * 4); off += n; });
    let data = new Float32Array(STRIDE * 60000), len = 0;
    const push = (x, y, tx, ty, v, s, r, k, a, b, g) => {
      if ((len + 1) * STRIDE > data.length) return;
      let i = len++ * STRIDE;
      data[i++] = x; data[i++] = y; data[i++] = tx; data[i++] = ty; data[i++] = v; data[i++] = s; data[i++] = r; data[i++] = k;
      data[i++] = a[0]; data[i++] = a[1]; data[i++] = a[2]; data[i++] = b[0]; data[i++] = b[1]; data[i++] = b[2]; data[i] = g;
    };
    return {
      begin() { len = 0; },
      /* pts: [x,y,...] close together. shape(s) gives [radius, coil 0..1]; glow(x,y) optional. */
      cord(pts, a, b, shape, glow, s0) {
        const n = pts.length / 2; if (n < 2) return;
        const byX = s0 === "x"; let s = byX ? pts[0] : s0 || 0;
        for (let i = 0; i < n; i++) {
          const p = Math.max(0, i - 1), q = Math.min(n - 1, i + 1);
          let tx = pts[q * 2] - pts[p * 2], ty = pts[q * 2 + 1] - pts[p * 2 + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
          if (byX) s = pts[i * 2]; else if (i) s += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
          const [r, k] = shape(s, i / (n - 1), i), g = glow ? glow(pts[i * 2], pts[i * 2 + 1]) : 0, x = pts[i * 2], y = pts[i * 2 + 1];
          if (i === 0) push(x, y, tx, ty, -1, s, r, k, a, b, g);
          push(x, y, tx, ty, -1, s, r, k, a, b, g); push(x, y, tx, ty, 1, s, r, k, a, b, g);
          if (i === n - 1) push(x, y, tx, ty, 1, s, r, k, a, b, g);
        }
      },
      end(x, dpr, panels) {
        const W = canvas.width, H = canvas.height;
        gl.viewport(0, 0, W, H); gl.disable(gl.BLEND);
        gl.useProgram(cloth.p); gl.bindVertexArray(quadA);
        gl.uniform2f(cloth.u("uRes"), W, H); gl.uniform1f(cloth.u("uX"), x); gl.uniform1f(cloth.u("uDpr"), dpr);
        const e = new Float32Array(8), d = new Float32Array(24); panels.forEach((p, i) => { e[i] = i ? p.x : -1e5; d.set(p.dye, i * 3); });
        gl.uniform1fv(cloth.u("uEdge"), e); gl.uniform3fv(cloth.u("uDye"), d); gl.uniform1i(cloth.u("uN"), panels.length);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.enable(gl.BLEND);
        gl.useProgram(yarn.p); gl.bindVertexArray(va); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, len * STRIDE), gl.DYNAMIC_DRAW);
        gl.uniform2f(yarn.u("uRes"), W, H); gl.uniform1f(yarn.u("uX"), x); gl.uniform1f(yarn.u("uDpr"), dpr);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(yarn.u("uShadow"), 1); gl.uniform2f(yarn.u("uOff"), 11, 17); gl.uniform1f(yarn.u("uGrow"), 8);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, len);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(yarn.u("uShadow"), 0); gl.uniform2f(yarn.u("uOff"), 0, 0); gl.uniform1f(yarn.u("uGrow"), 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, len);
      },
    };
  };
})();
