// BALL DROP SHOW: the crystal ball.
// A geodesic sphere (icosphere, 1280 triangular crystal facets) rendered with WebGL into its own
// small offscreen canvas in ONE draw call, then drawn into the scene's 2D canvas (with a cheap
// bloom: the same canvas scaled down to a tiny canvas and back up additively).
// Each facet has its own flat normal, so it catches the fake environment (the crowd's gold phone
// lights around the horizon, a navy sky, three sweeping searchlights) as a whole facet, like cut
// crystal: specular glints, a Fresnel rim, a faint dispersion tint, dark bevel lines between facets.
// Behind the crystal every facet has an "LED" whose colour comes from a mix of programs:
//   gold      twinkling champagne gold (the resting look)
//   rainbow   hue sweeps around the ball
//   ripple    rings rippling out from the centre (rose / electric blue)
//   text      "2027" spelled across the facets (upright for the bottom side, flipped for the top)
//   strobe    a white flash on every beat (set from the soundtrack's beat pulse)
// If WebGL is not available, a 2D lit sphere with twinkles stands in (same API).
//
//   const ball = new CrystalBall(560);
//   ball.update(dt, { gold, rainbow, ripple, text, strobe, spin })   // program weights 0..1
//   ball.draw(ctx, x, y, radius, { glow, alpha })                       // into a 2D context

import { clamp, glowSprite } from '../fx.js';
import { canvas, sphereSprite, TAU } from './colorado-common.js';
import { nextYear } from './midnight.js';
import { FONT } from './games-common.js';

const VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aBary; attribute float aRnd;
uniform mat3 uRot;
varying vec3 vN; varying vec3 vBary; varying float vRnd; varying vec3 vP;
void main(){
  vec3 p = uRot * aPos;
  vN = uRot * aNrm; vP = p; vBary = aBary; vRnd = aRnd;
  gl_Position = vec4(p.xy * 0.94, -p.z * 0.5, 1.0);
}`;

const FS = `
precision mediump float;
varying vec3 vN; varying vec3 vBary; varying float vRnd; varying vec3 vP;
uniform float uT, uGold, uRainbow, uRipple, uText, uStrobe, uBright;
uniform vec3 uL0, uL1, uL2;
uniform sampler2D uTex;
vec3 hue(float h){ return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
float h1(float n){ return fract(sin(n) * 43758.5453); }
vec3 env(vec3 r){
  // r.z = toward the camera (the sky above the plaza); r.z ~ 0 = the crowd around the horizon
  float a = atan(r.y, r.x);
  float hor = exp(-r.z * r.z * 9.0);
  float lights = pow(0.5 + 0.5 * sin(a * 23.0 + 1.3) * sin(a * 37.0 + uT * 0.3), 5.0);
  vec3 crowd = vec3(1.0, 0.62, 0.24) * (0.12 + 1.3 * lights) + vec3(0.25, 0.45, 1.0) * 0.45 * pow(0.5 + 0.5 * sin(a * 7.0 - uT * 0.2), 10.0);
  vec3 sky = mix(vec3(0.02, 0.03, 0.09), vec3(0.06, 0.08, 0.2), r.z);
  return sky + crowd * hor;
}
void main(){
  vec3 N = normalize(vN);
  float ndv = clamp(N.z, 0.0, 1.0);
  vec3 R = reflect(vec3(0.0, 0.0, -1.0), N);
  float fres = 0.18 + 0.82 * pow(1.0 - ndv, 3.0);
  vec3 refl = env(R);
  // searchlight / key light glints: a whole facet flashes when it lines up
  float g = pow(max(dot(R, uL0), 0.0), 120.0) * 2.2 + pow(max(dot(R, uL1), 0.0), 160.0) * 1.8 + pow(max(dot(R, uL2), 0.0), 90.0) * 1.4;
  // random facet sparkles
  float tw = step(0.985, h1(vRnd * 91.7 + floor(uT * 7.0 + vRnd * 13.0))) * (0.6 + 0.4 * sin(uT * 30.0));
  // LED programs
  float twk = 0.10 + 0.9 * pow(0.5 + 0.5 * sin(uT * (1.4 + vRnd * 2.6) + vRnd * 60.0), 10.0);
  vec3 gold = mix(vec3(1.0, 0.58, 0.16), vec3(1.0, 0.86, 0.55), h1(vRnd * 7.3)) * (twk * 1.5 + 0.18);
  vec3 rain = hue(fract(atan(N.y, N.x) / 6.2832 + uT * 0.12 + N.z * 0.25)) * (0.55 + 0.45 * twk);
  float rw = pow(0.5 + 0.5 * sin(length(N.xy) * 11.0 - uT * 4.5), 3.0);
  vec3 rip = mix(vec3(0.25, 0.45, 1.0), vec3(1.0, 0.45, 0.7), 0.5 + 0.5 * sin(uT * 0.7 + length(N.xy) * 4.0)) * (0.04 + 0.9 * rw);
  float txt = texture2D(uTex, N.xy * 0.5 + 0.5).a;
  vec3 led = gold * uGold + rain * uRainbow + rip * uRipple;
  led *= 1.0 - uText * 0.8;
  led += vec3(1.0, 0.86, 0.55) * txt * uText * 1.9;
  led += vec3(1.0, 0.95, 0.9) * uStrobe * (0.5 + 0.5 * h1(vRnd * 3.1));
  // the crystal: dark glass + reflection + light from inside + dispersion
  vec3 disp = hue(fract(vRnd * 3.0 + R.x * 0.6 + R.y * 0.4)) * 0.045 * (0.3 + fres);
  vec3 col = vec3(0.015, 0.018, 0.04) + refl * fres * 0.8 + led * (0.85 - fres * 0.45) * uBright + disp;
  col += vec3(1.0, 0.95, 0.85) * (g + tw * 1.6);
  // bevel lines between facets, with a thin bright inner edge
  float e = min(min(vBary.x, vBary.y), vBary.z);
  col *= 0.35 + 0.65 * smoothstep(0.0, 0.07, e);
  col += vec3(1.0, 0.9, 0.7) * (1.0 - smoothstep(0.07, 0.13, e)) * smoothstep(0.03, 0.07, e) * (0.10 + g * 0.5);
  // limb darkening + rim light
  col *= 0.55 + 0.45 * pow(ndv, 0.5);
  col += vec3(0.9, 0.75, 0.5) * pow(1.0 - ndv, 6.0) * 0.6;
  gl_FragColor = vec4(col, 1.0);
}`;

// ------------------------------------------------------------------ geometry
function icosphere(level) {
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const norm = (p) => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; };
  v = v.map(norm);
  let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let l = 0; l < level; l++) {
    const cache = new Map(), nf = [];
    const mid = (a, b) => {
      const k = a < b ? a + '_' + b : b + '_' + a;
      if (cache.has(k)) return cache.get(k);
      const p = norm([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2]);
      v.push(p);
      cache.set(k, v.length - 1);
      return v.length - 1;
    };
    for (const [a, b, c] of f) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    f = nf;
  }
  // flat facets: 3 vertices per face, facet normal, barycentrics, a random per facet
  const data = new Float32Array(f.length * 3 * 10);
  let o = 0;
  for (const [a, b, c] of f) {
    const A = v[a], B = v[b], C = v[c];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    let n = norm([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]);
    const cx = A[0] + B[0] + C[0], cy = A[1] + B[1] + C[1], cz = A[2] + B[2] + C[2];
    if (n[0] * cx + n[1] * cy + n[2] * cz < 0) n = [-n[0], -n[1], -n[2]];
    const r = Math.random();
    const bary = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    [A, B, C].forEach((p, i) => {
      data.set([p[0], p[1], p[2], n[0], n[1], n[2], bary[i][0], bary[i][1], bary[i][2], r], o);
      o += 10;
    });
  }
  return { data, count: f.length * 3 };
}

function mat3(spin, tilt, roll) {
  // R = Rz(roll) * Rx(tilt) * Ry(spin)   (column-major for WebGL)
  const cs = Math.cos(spin), ss = Math.sin(spin), ct = Math.cos(tilt), st = Math.sin(tilt), cr = Math.cos(roll), sr = Math.sin(roll);
  const Ry = [[cs, 0, ss], [0, 1, 0], [-ss, 0, cs]];
  const Rx = [[1, 0, 0], [0, ct, -st], [0, st, ct]];
  const Rz = [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]];
  const mul = (A, B) => A.map((row, i) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
  const M = mul(Rz, mul(Rx, Ry));
  return new Float32Array([M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2]]);
}

// "2027" twice: upright in the lower half (bottom side), upside-down in the upper half (top side)
function textCanvas(year) {
  const c = canvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 66px ${FONT}`;
  g.fillText(String(year), 128, 128 + 46);
  g.save();
  g.translate(128, 128 - 46);
  g.rotate(Math.PI);
  g.fillText(String(year), 0, 0);
  g.restore();
  return c;
}

// a 4-point star flare (cached)
let starSpr = null;
function starSprite() {
  if (starSpr) return starSpr;
  const s = 128, c = canvas(s, s), g = c.getContext('2d');
  const h = s / 2;
  const glow = g.createRadialGradient(h, h, 0, h, h, h * 0.45);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.2, 'rgba(255,240,210,0.6)');
  glow.addColorStop(1, 'rgba(255,220,170,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, s, s);
  for (const [w, len, a] of [[3, h, 0.95], [7, h * 0.55, 0.35]]) {
    for (const rot of [0, Math.PI / 2]) {
      g.save();
      g.translate(h, h);
      g.rotate(rot);
      const lg = g.createLinearGradient(-len, 0, len, 0);
      lg.addColorStop(0, 'rgba(255,240,210,0)');
      lg.addColorStop(0.5, `rgba(255,255,255,${a})`);
      lg.addColorStop(1, 'rgba(255,240,210,0)');
      g.fillStyle = lg;
      g.fillRect(-len, -w / 2, len * 2, w);
      g.restore();
    }
  }
  starSpr = c;
  return c;
}
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export class CrystalBall {
  constructor(size = 560, level = 4) {
    this.size = size;
    this.t = 0;
    this.spin = 0;
    this.p = { gold: 1, rainbow: 0, ripple: 0, text: 0, strobe: 0, bright: 1 };
    this.cv = canvas(size, size);
    this.bloom = canvas(128, 128);
    this.bctx = this.bloom.getContext('2d');
    this.blurOK = 'filter' in this.bctx;
    this.year = nextYear();
    this.level = level;
    this.gl = null;
    try { this.initGL(); } catch (e) { this.gl = null; }
    if (!this.gl) this.fallback = sphereSprite('40,44,70', 256, { spec: 0.6, rim: 0.5 });
  }

  get webgl() { return !!this.gl; }

  initGL() {
    const gl = this.cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: false });
    if (!gl) return;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    const geo = icosphere(this.level);
    this.count = geo.count;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, geo.data, gl.STATIC_DRAW);
    const attr = (name, n, off) => {
      const l = gl.getAttribLocation(pr, name);
      if (l < 0) return;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, off * 4);
    };
    attr('aPos', 3, 0); attr('aNrm', 3, 3); attr('aBary', 3, 6); attr('aRnd', 1, 9);
    this.u = {};
    for (const n of ['uRot', 'uT', 'uGold', 'uRainbow', 'uRipple', 'uText', 'uStrobe', 'uBright', 'uL0', 'uL1', 'uL2', 'uTex']) this.u[n] = gl.getUniformLocation(pr, n);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textCanvas(this.year));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.u.uTex, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.viewport(0, 0, this.size, this.size);
    gl.clearColor(0, 0, 0, 0);
    this.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; this.fallback = sphereSprite('40,44,70', 256, { spec: 0.6, rim: 0.5 }); });
    this.gl = gl;
  }

  // weights: { gold, rainbow, ripple, text, strobe, bright, spin (rad/s) }
  update(dt, w = {}) {
    this.t += dt;
    for (const k of ['gold', 'rainbow', 'ripple', 'text', 'bright']) {
      if (w[k] === undefined) continue;
      this.p[k] += (w[k] - this.p[k]) * Math.min(1, dt * 2.5);   // programs cross-fade
    }
    this.p.strobe = w.strobe || 0;
    this.spin += dt * (w.spin ?? 0.35);
    this.dirty = true;
  }

  renderGL() {
    const gl = this.gl, u = this.u, t = this.t, p = this.p;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(u.uRot, false, mat3(this.spin, 0.62 + 0.08 * Math.sin(t * 0.21), 0.3 + 0.12 * Math.sin(t * 0.13)));
    gl.uniform1f(u.uT, t);
    gl.uniform1f(u.uGold, p.gold);
    gl.uniform1f(u.uRainbow, p.rainbow);
    gl.uniform1f(u.uRipple, p.ripple);
    gl.uniform1f(u.uText, p.text);
    gl.uniform1f(u.uStrobe, p.strobe);
    gl.uniform1f(u.uBright, p.bright);
    // three searchlights sweeping round, tilted toward the camera
    const L = (a, el) => { const c = Math.cos(el); return [Math.cos(a) * c, Math.sin(a) * c, Math.sin(el)]; };
    gl.uniform3fv(u.uL0, L(t * 0.9, 0.55 + 0.25 * Math.sin(t * 0.7)));
    gl.uniform3fv(u.uL1, L(-t * 0.63 + 2.1, 0.35 + 0.2 * Math.sin(t * 0.5 + 1)));
    gl.uniform3fv(u.uL2, L(t * 0.41 + 4.2, 0.8));
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
  }

  // Draw the ball centred at (x, y) with the given screen radius.
  draw(ctx, x, y, r, { glow = 1, alpha = 1, haloRGB = '255,205,120' } = {}) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    // soft halo behind the ball
    if (glow > 0) {
      ctx.globalCompositeOperation = 'lighter';
      const hs = r * 4.2;
      ctx.globalAlpha = alpha * 0.32 * glow;
      ctx.drawImage(glowSprite(haloRGB, 128), x - hs / 2, y - hs / 2, hs, hs);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = alpha;
    }
    // contact shadow / dark disc to separate it from the plaza
    ctx.globalAlpha = alpha * 0.7;
    const ds = r * 2.5;
    ctx.drawImage(glowSprite('0,0,6', 64), x - ds / 2, y - ds / 2, ds, ds);
    ctx.globalAlpha = alpha;
    const s = (r * 2) / 0.94;   // the sphere fills 94 % of the canvas
    if (this.gl) {
      if (this.dirty) { this.renderGL(); this.dirty = false; }
      ctx.drawImage(this.cv, x - s / 2, y - s / 2, s, s);
      if (glow > 0) {
        // bloom: tiny copy, blown up additively
        const b = this.bctx;
        b.clearRect(0, 0, 128, 128);
        if (this.blurOK) b.filter = 'blur(7px)';
        b.drawImage(this.cv, 20, 20, 88, 88);
        if (this.blurOK) b.filter = 'none';
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha * Math.min(0.9, 0.5 * glow);
        const bs = s * (128 / 88) * 1.12;
        ctx.drawImage(this.bloom, x - bs / 2, y - bs / 2, bs, bs);
      }
    } else {
      this.draw2D(ctx, x, y, r, alpha);
    }
    // star flares glinting off random facets
    ctx.globalCompositeOperation = 'lighter';
    const star = starSprite(), n = 7, t = this.t * (1.1 + this.p.strobe);
    for (let i = 0; i < n; i++) {
      const ph = t + i / n, k = ph % 1, id = Math.floor(ph) * 31 + i * 17;
      const a = hash(id) * TAU, d = Math.sqrt(hash(id + 1)) * r * 0.86;
      const sz = r * (0.35 + 0.5 * hash(id + 2)) * Math.sin(k * Math.PI);
      ctx.globalAlpha = alpha * Math.sin(k * Math.PI) * 0.9;
      ctx.drawImage(star, x + Math.cos(a) * d - sz / 2, y + Math.sin(a) * d - sz / 2, sz, sz);
    }
    ctx.restore();
  }

  // fallback: a lit dark sphere with twinkling gold facets
  draw2D(ctx, x, y, r, alpha) {
    const t = this.t, p = this.p;
    if (!this.fallback) this.fallback = sphereSprite('40,44,70', 256, { spec: 0.6, rim: 0.5 });
    ctx.drawImage(this.fallback, x - r, y - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'lighter';
    const n = 70;
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + this.spin, d = Math.sqrt((i + 0.5) / n) * r * 0.92;
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.98;
      const tw = 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin(t * (1.5 + (i % 7) * 0.4) + i), 4);
      const col = p.rainbow > 0.5 ? `${(Math.sin(i + t) * 127 + 128) | 0},${(Math.sin(i + t + 2) * 127 + 128) | 0},${(Math.sin(i + t + 4) * 127 + 128) | 0}` : '255,210,130';
      const s = r * 0.22 * (1 - d / r * 0.4);
      ctx.globalAlpha = alpha * clamp(tw + p.strobe, 0, 1);
      ctx.drawImage(glowSprite(col, 32), px - s / 2, py - s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
  }
}

export { TAU };
