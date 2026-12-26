/* A small ray tracer for blocks of fluorescent plastic on a printed table.
   Refraction, absorption by path length, glowing edges and coloured shadows are computed per pixel. */
(function () {
  "use strict";
  const MAX = 7;
  const TRACKS = 5;

  const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

  const FRAG = `#version 300 es
precision highp float;
#define N ${MAX}
#define TR ${TRACKS}
out vec4 outColor;
uniform vec2 uRes, uShift;
uniform vec3 uCam, uRight, uUp, uFwd;
uniform float uFov, uTime, uMix, uAA, uSheet;
uniform vec3 uC[N], uH[N], uCol[N];
uniform vec2 uRot[N];
uniform float uKind[N];
uniform float uGlow[N];
uniform vec3 uTa[TR], uTb[TR];
uniform vec2 uTi[TR];
uniform sampler2D uTexA, uTexB;
uniform float uSpan, uPix;
uniform int uCount;
const vec3 UV = vec3(.30, .16, 1.);
const float IOR = 1.49;
const vec3 HORIZON = vec3(.80,.90,.955);

vec3 toLocal(vec3 v, int k){ vec2 r = uRot[k]; return vec3(r.x*v.x - r.y*v.z, v.y, r.y*v.x + r.x*v.z); }
vec3 toWorld(vec3 v, int k){ vec2 r = uRot[k]; return vec3(r.x*v.x + r.y*v.z, v.y, -r.y*v.x + r.x*v.z); }

vec2 box(vec3 ro, vec3 rd, vec3 h){
  vec3 m = 1./(rd + vec3(equal(rd, vec3(0.)))*1e-6);
  vec3 n = m*ro, k = abs(m)*h;
  vec3 a = -n - k, b = -n + k;
  float tn = max(max(a.x,a.y),a.z), tf = min(min(b.x,b.y),b.z);
  if (tn > tf || tf < 0.) return vec2(-1.);
  return vec2(tn, tf);
}
vec3 bevel(vec3 p, vec3 h){
  float b = min(.10, .4*min(h.x, min(h.y, h.z)));
  vec3 q = abs(p);
  vec3 f = smoothstep(h - b, h, q);
  return normalize(sign(p)*f*f + 1e-5);
}
vec3 env(vec3 d){
  float up = d.y*.5 + .5;
  vec3 c = mix(vec3(.60,.60,.76), vec3(.97,.97,1.), smoothstep(.2, .9, up));
  float a = smoothstep(.10, .0, abs(d.x*.8 + d.z*.35 - .28) - .17) * smoothstep(.15, .45, d.y);
  float b = smoothstep(.05, .0, abs(d.x - .15*d.z + .55) - .05) * smoothstep(.0, .3, d.y);
  return c + vec3(2.6)*a + vec3(1.5)*b;
}
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }

vec3 ink(vec2 xz, float lod){
  vec2 uv = xz/(2.*uSpan) + .5;
  if (uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return vec3(1.);
  return mix(textureLod(uTexA, uv, lod).rgb, textureLod(uTexB, uv, lod).rgb, uMix);
}
float gSeed = 0.;
vec3 table(vec3 p, float far){
  vec3 L0 = normalize(vec3(-.55, 1.05, -.42));
  vec3 lit = vec3(0.);
  float j = fract(52.9829189*fract(dot(gl_FragCoord.xy+gSeed, vec2(.06711056,.00583715))));
  for (int s=0; s<8; s++){
    float a = float(s)*2.399 + j*6.283;
    float r = .15*sqrt((float(s)+j)/8.);
    vec3 l = normalize(L0 + vec3(cos(a)*r, 0., sin(a)*r));
    vec3 tr = vec3(1.);
    for (int k=0;k<N;k++){
      if (k >= uCount) break;
      if (uKind[k] < .5) continue;
      vec3 o = toLocal(p-uC[k], k), d = toLocal(l, k);
      vec2 t = box(o, d, uH[k]);
      if (t.y > 0.){
        float len = t.y - max(t.x, 0.);
        if (uKind[k] > 1.5) tr *= .10;
        else {
          vec3 q = abs(o + d*max(t.x,0.)); vec3 h = uH[k];
          float e = min(h.x-q.x, h.z-q.z);
          tr *= mix(vec3(1.), pow(uCol[k], vec3(.35 + len*.62)), smoothstep(0.,.05,len)) * (1. - .22*smoothstep(.16,.0,e));
        }
      }
    }
    lit += tr;
  }
  lit /= 8.;
  vec3 glow = vec3(0.); float occ = 1.;
  for (int k=0;k<N;k++){
    if (k >= uCount) break;
      if (uKind[k] < .5) continue;
    vec3 o = toLocal(p-uC[k], k);
    vec2 q = abs(o.xz) - uH[k].xz;
    float dist = length(max(q,0.));
    float hgt = max(uC[k].y - uH[k].y, 0.);
    occ *= 1. - .30*exp(-dist*2.2)*exp(-hgt*1.1);
    if (uKind[k] > 1.5) continue;
    float g = exp(-dist*1.25)*exp(-hgt*.42);
    float rim = exp(-abs(max(q.x,q.y))*5.)*exp(-hgt*1.5);
    glow += uCol[k]*uCol[k]*(g*.10 + rim*.32);
    glow += UV*uGlow[k]*exp(-dist*.55)*exp(-hgt*.22)*.85;
  }
  vec3 paper = vec3(.985,.975,.985);
  vec2 v = p.xz*.055;
  paper *= mix(vec3(1.03,1.03,1.02), vec3(.66,.83,.95), smoothstep(.1, 1.5, length(v - vec2(-.15,-.1))));
  vec3 base = paper*mix(vec3(.10,.09,.16), vec3(1.), lit)*occ;
  vec3 k = ink(p.xz, max(log2(length(p-uCam)*uPix) + .1, 0.));
  vec3 c = base*k + glow*(.35+.65*k);
  return mix(c, HORIZON, far);
}

vec3 trackLight(vec3 a, vec3 d, float len){
  vec3 g = vec3(0.);
  for (int i=0;i<TR;i++){
    if (uTi[i].x < .01) continue;
    vec3 A = uTa[i], B = mix(uTa[i], uTb[i], uTi[i].y), e = B-A;
    float el = max(length(e), 1e-4); e /= el;
    vec3 w = a - A; float b = dot(d,e), dd = dot(d,w), ee = dot(e,w), den = max(1.-b*b, 1e-4);
    float t = clamp((b*ee-dd)/den, 0., len);
    float s = clamp(ee + b*t, 0., el);
    float r = length(a + d*t - A - e*s);
    g += (vec3(1.)*.9*exp(-r*r*900.) + UV*1.2*exp(-r*9.) )*uTi[i].x;
  }
  return g;
}

vec3 trace(vec3 ro, vec3 rd){
  vec3 col = vec3(0.), thr = vec3(1.), gp = vec3(0.);
  bool ground = false;
  for (int step=0; step<7; step++){
    float tm = 1e5; int hit = -1; vec2 th = vec2(0.);
    for (int k=0;k<N;k++){
      if (k >= uCount) break;
      if (uKind[k] < .5) continue;
      vec2 t = box(toLocal(ro-uC[k],k), toLocal(rd,k), uH[k]);
      if (t.x > .0005 && t.x < tm){ tm = t.x; hit = k; th = t; }
    }
    float tf = rd.y < -1e-3 ? -ro.y/rd.y : 1e5;
    if (hit < 0 || tf < tm){
      if (tf < 1e4){
        gp = ro + rd*tf; ground = true;
      } else {
        col += thr*mix(HORIZON, vec3(.97,.99,1.), smoothstep(0.,.5,rd.y));
      }
      break;
    }
    vec3 lo = toLocal(ro-uC[hit],hit), ld = toLocal(rd,hit), h = uH[hit];
    vec3 p = lo + ld*th.x, n = bevel(p, h);
    vec3 wn = toWorld(n,hit);
    float F = .04 + .96*pow(1. - clamp(-dot(ld,n),0.,1.), 5.);
    if (uKind[hit] > 1.5){
      vec3 r = env(reflect(rd,wn));
      float br = .8 + .2*hash(floor(p.xz*vec2(3.,60.)));
      col += thr*(vec3(.17,.17,.21)*(.6+.5*wn.y)*br + r*(.10+F*.5)*vec3(.8,.82,.95));
      break;
    }
    col += thr*F*env(reflect(rd,wn));
    vec3 di = refract(ld, n, 1./IOR);
    vec3 c = uCol[hit];
    bool side = abs(p.y) < h.y*.985 && (abs(p.x) > h.x*.995 || abs(p.z) > h.z*.995);
    vec3 q = p; vec3 T = vec3(1.); vec3 em = vec3(0.);
    if (side) em += c*c*(.42 + .28*smoothstep(-h.y,h.y,p.y));
    vec3 dout = ld; vec3 pe = p;
    for (int b=0;b<3;b++){
      vec2 ti = box(q - di*1e-3, di, h);
      float len = max(ti.y - 1e-3, 0.);
      pe = q + di*len;
      vec3 wa = toWorld(q,hit)+uC[hit];
      em += T*trackLight(wa, toWorld(di,hit), len);
      T *= pow(c, vec3(.28 + len*.55)/(b==0?1.:1.6));
      vec3 e = h - abs(pe);
      float es = min(e.x,e.z);
      em += T*c*(.30*exp(-es*9.)*uSheet);
      vec3 ne = bevel(pe, h);
      vec3 o = refract(di, -ne, IOR);
      if (dot(o,o) > .01){ dout = o; break; }
      em += T*c*.10;
      di = reflect(di, -ne); q = pe + di*1e-3; dout = reflect(ld, vec3(0.,1.,0.));
      dout = di;
    }
    em += UV*uGlow[hit]*(.35 + (side ? 1.1 : .25)) + vec3(1.)*uGlow[hit]*(side?.35:.04);
    col += thr*em;
    thr *= T*(1.-F);
    ro = toWorld(pe,hit) + uC[hit];
    rd = normalize(toWorld(dout,hit));
    ro += rd*.002;
    if (max(thr.r,max(thr.g,thr.b)) < .015) break;
  }
  if (ground) col += thr*table(gp, smoothstep(16., 70., length(gp.xz)));
  return col;
}
void main(){
  vec3 c = vec3(0.);
  int n = int(uAA);
  for (int i=0;i<n;i++){
    vec2 o = n==1 ? vec2(0.) : (i==0 ? vec2(.25,.25) : vec2(-.25,-.25));
    vec2 uv = (2.*(gl_FragCoord.xy+o) - uRes)/uRes.y;
    uv -= uShift*vec2(uRes.x/uRes.y,1.);
    vec3 rd = normalize(uFwd*uFov + uRight*uv.x + uUp*uv.y);
    gSeed = float(i)*37.;
    vec3 s = trace(uCam, rd);
    for (int k=0;k<TR;k++){           // the particle outside the plastic
      if (uTi[k].x < .01) continue;
      vec3 A = uTa[k], B = mix(uTa[k],uTb[k],uTi[k].y), e = B-A; float el=length(e); if(el<.01) continue; e/=el;
      vec3 w = uCam-A; float b=dot(rd,e), dd=dot(rd,w), ee=dot(e,w), den=max(1.-b*b,1e-4);
      float t=max((b*ee-dd)/den,0.), q=clamp(ee+b*t,0.,el);
      float r=length(uCam+rd*t-A-e*q)/max(t,.1);
      float a = smoothstep(.0016,.0006,r)*uTi[k].x*step(.42,fract(q*3.2));
      s = mix(s, vec3(.16,.08,.62), a*.85);
    }
    c += s;
  }
  c /= float(n);
  c = c/(1.+max(c-.92,0.)*.8);
  c += (hash(gl_FragCoord.xy+fract(uTime))-.5)*.012;
  outColor = vec4(c, 1.);
}`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  }

  window.PlasticGL = function (canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "high-performance" });
    if (!gl) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    const par = gl.getExtension("KHR_parallel_shader_compile");
    let ready = false;
    function finish() {
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || gl.getShaderInfoLog(gl.getAttachedShaders(prog)[1]));
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "p");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      ready = true;
    }
    const cache = {};
    const u = (n) => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(prog, n)));
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

    const buf = {
      c: new Float32Array(MAX * 3), h: new Float32Array(MAX * 3), col: new Float32Array(MAX * 3),
      rot: new Float32Array(MAX * 2), kind: new Float32Array(MAX), glow: new Float32Array(MAX),
      ta: new Float32Array(TRACKS * 3), tb: new Float32Array(TRACKS * 3), ti: new Float32Array(TRACKS * 2),
    };

    return {
      gl, MAX, TRACKS,
      // True once the driver has compiled the shader; the page stays responsive meanwhile.
      ready() {
        if (!ready && (!par || gl.getProgramParameter(prog, par.COMPLETION_STATUS_KHR))) finish();
        return ready;
      },
      texture(source) {
        const t = gl.createTexture();
        this.update(t, source);
        return t;
      },
      update(t, source) {
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      },
      draw(s) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(u("uRes"), canvas.width, canvas.height);
        gl.uniform2f(u("uShift"), s.shift[0], s.shift[1]);
        gl.uniform3fv(u("uCam"), s.cam.pos);
        gl.uniform3fv(u("uRight"), s.cam.right);
        gl.uniform3fv(u("uUp"), s.cam.up);
        gl.uniform3fv(u("uFwd"), s.cam.fwd);
        gl.uniform1f(u("uFov"), s.fov);
        gl.uniform1f(u("uTime"), s.time);
        gl.uniform1f(u("uAA"), s.aa);
        gl.uniform1f(u("uSheet"), 1);
        gl.uniform1f(u("uSpan"), s.span);
        gl.uniform1f(u("uPix"), (2 / (canvas.height * s.fov)) * (2048 / (2 * s.span)) * 0.75);
        let count = 0;
        s.boxes.forEach((b, i) => { if (b.on) count = i + 1; });
        gl.uniform1i(u("uCount"), count);
        gl.uniform1f(u("uMix"), s.mix);
        for (let i = 0; i < MAX; i++) {
          const b = s.boxes[i];
          buf.kind[i] = b && b.on ? b.kind : 0;
          if (!b) continue;
          buf.c.set(b.c, i * 3); buf.h.set(b.h, i * 3); buf.col.set(b.col, i * 3);
          buf.rot[i * 2] = Math.cos(b.yaw); buf.rot[i * 2 + 1] = Math.sin(b.yaw);
          buf.glow[i] = b.glow;
        }
        for (let i = 0; i < TRACKS; i++) {
          const t = s.tracks[i];
          buf.ti[i * 2] = t ? t.i : 0;
          if (!t) continue;
          buf.ti[i * 2 + 1] = t.head;
          buf.ta.set(t.a, i * 3); buf.tb.set(t.b, i * 3);
        }
        gl.uniform3fv(u("uC"), buf.c); gl.uniform3fv(u("uH"), buf.h); gl.uniform3fv(u("uCol"), buf.col);
        gl.uniform2fv(u("uRot"), buf.rot); gl.uniform1fv(u("uKind"), buf.kind); gl.uniform1fv(u("uGlow"), buf.glow);
        gl.uniform3fv(u("uTa"), buf.ta); gl.uniform3fv(u("uTb"), buf.tb); gl.uniform2fv(u("uTi"), buf.ti);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.texA); gl.uniform1i(u("uTexA"), 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, s.texB); gl.uniform1i(u("uTexB"), 1);
        gl.activeTexture(gl.TEXTURE2);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  };
})();
