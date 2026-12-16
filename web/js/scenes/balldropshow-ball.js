// BALL DROP SHOW: the 3D stage.
// One WebGL context renders a small 3D world seen by a moving camera (CameraRig):
//   ground   the aerial photo of the packed plaza (the scene's backdrop image) as a ground plane, the
//            plaza's dark circle exactly under the pole; it fades to night with distance. Extras in
//            the same shader: a glowing street grid + light streaks running into the centre ("city"
//            shot), the ball's shadow and light pool, a shockwave ring when the ball lands.
//   pole     the mast the ball comes down (from the plaza up into the ball), chasing LED bands.
//   ball     a geodesic crystal sphere (icosphere, 1280 flat facets) in ONE draw call, rendered in a
//            second pass into a square corner of the same canvas, then drawn at its projected centre
//            and radius (plus a cheap bloom: a tiny blurred copy added back).
// Everything else (photo cards, confetti, text) is drawn by the scene in 2D at points projected
// with the same camera, so it all moves together in 3D.
// Ball facets catch a fake environment (gold crowd lights around the horizon, a navy sky, three
// sweeping searchlights) in world space, so tilting the camera changes what they reflect. Behind
// the crystal every facet has an "LED" mixing programs:
//   gold      twinkling champagne gold (the resting look)
//   rainbow   hue sweeps around the ball
//   ripple    rings rippling out from the centre (rose / electric blue)
//   text      "2027" spelled across the facets (upright for the bottom side, flipped for the top)
//   strobe    a white flash on every beat (set from the soundtrack's beat pulse)
// If WebGL is not available, the ground and pole are skipped (the backdrop image under the canvas
// shows instead) and a 2D lit sphere with twinkles stands in for the ball (same API).
//
//   const cam = new CameraRig(W, H); cam.set({ tx, ty, tz, dist, el, az, roll, fov });
//   const stage = new Stage(W, H, { lite });
//   stage.update(dt, { gold, rainbow, ripple, text, strobe, bright, spin, glint })
//   stage.drawWorld(ctx, cam, { ballZ, poleTop, city, shock, shockA, beat, alpha })
//   stage.drawBall(ctx, cam, x, y, z, { glow, alpha, scale })

import { clamp, glowSprite } from '../fx.js';
import { canvas, sphereSprite, TAU } from './colorado-common.js';
import { nextYear } from './midnight.js';
import { FONT } from './games-common.js';

// The plaza photo: where its dark circle sits (uv), and how big it is in world units
// (ball radius = 1). Measured on bg-balldropshow.jpg (1536 x 786): the circle is centred at
// (768, 382) px, about 10 px ABOVE the image centre, radius ~150 px.
export const PLAZA_IMG = 'bg-balldropshow.jpg';
const PLAZA_UV = [768 / 1536, 382 / 786];
const WORLD_PER_PX = 0.025;
const IMG_W = 1536 * WORLD_PER_PX, IMG_H = 786 * WORLD_PER_PX;
export const PLAZA_R = 150 * WORLD_PER_PX;    // the plaza circle's radius in world units

// ------------------------------------------------------------------ camera
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// A spherical camera rig: looks at (tx, ty, tz) from `dist` away, at elevation `el` (PI/2 = straight
// down) and azimuth `az`; `roll` turns the picture about the view axis. With roll 0 the far side of
// the world is at the top of the screen (upright for the people on the bottom long side); roll PI
// makes it upright for the top side. Every shot is a set of these numbers, so shots blend smoothly.
export class CameraRig {
  constructor(W, H) {
    this.W = W; this.H = H;
    this.vp = new Float32Array(16);
    this.view3 = new Float32Array(9);
    this.inv3 = new Float32Array(9);
    this.set({ tx: 0, ty: 0, tz: 0, dist: 10, el: Math.PI / 2, az: -Math.PI / 2, roll: 0, fov: 0.87 });
  }

  set(p) {
    this.p = p;
    const ce = Math.cos(p.el), se = Math.sin(p.el), ca = Math.cos(p.az), sa = Math.sin(p.az);
    const tgt = [p.tx, p.ty, p.tz];
    const e = [p.tx + p.dist * ce * ca, p.ty + p.dist * ce * sa, p.tz + p.dist * se];
    const f = norm(sub(tgt, e));
    let s = [-sa, ca, 0];                 // right: independent of elevation (works straight down)
    let u = cross(s, f);
    const cr = Math.cos(p.roll || 0), sr = Math.sin(p.roll || 0);
    const s2 = [cr * s[0] + sr * u[0], cr * s[1] + sr * u[1], cr * s[2] + sr * u[2]];
    const u2 = [cr * u[0] - sr * s[0], cr * u[1] - sr * s[1], cr * u[2] - sr * s[2]];
    s = s2; u = u2;
    this.eye = e; this.f = f; this.s = s; this.u = u;
    this.tanH = Math.tan(p.fov / 2);
    this.focal = (this.H / 2) / this.tanH;
    // view (rows s, u, -f) and projection, column-major
    const n = 0.05, fa = 800, asp = this.W / this.H, k = 1 / this.tanH;
    const view = [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, e), -dot(u, e), dot(f, e), 1];
    const P = [k / asp, 0, 0, 0, 0, k, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, (2 * fa * n) / (n - fa), 0];
    const out = this.vp;
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let i = 0; i < 4; i++) v += P[i * 4 + r] * view[c * 4 + i];
      out[c * 4 + r] = v;
    }
    const v3 = this.view3, i3 = this.inv3;
    v3[0] = s[0]; v3[1] = u[0]; v3[2] = -f[0]; v3[3] = s[1]; v3[4] = u[1]; v3[5] = -f[1]; v3[6] = s[2]; v3[7] = u[2]; v3[8] = -f[2];
    i3[0] = s[0]; i3[1] = s[1]; i3[2] = s[2]; i3[3] = u[0]; i3[4] = u[1]; i3[5] = u[2]; i3[6] = -f[0]; i3[7] = -f[1]; i3[8] = -f[2];
    return this;
  }

  // world point -> screen { x, y, d (depth), k (px per world unit there) }; out is reused
  project(x, y, z, out = {}) {
    const e = this.eye, dx = x - e[0], dy = y - e[1], dz = z - e[2];
    const d = dx * this.f[0] + dy * this.f[1] + dz * this.f[2];
    const vx = dx * this.s[0] + dy * this.s[1] + dz * this.s[2];
    const vy = dx * this.u[0] + dy * this.u[1] + dz * this.u[2];
    out.d = d;
    if (d < 0.05) { out.x = out.y = -1e5; out.k = 0; return out; }
    out.k = this.focal / d;
    out.x = this.W / 2 + vx * out.k;
    out.y = this.H / 2 - vy * out.k;
    return out;
  }

  // the screen radius of a sphere of radius R centred at (x, y, z)
  sphereR(x, y, z, R = 1) {
    const e = this.eye, D = Math.hypot(x - e[0], y - e[1], z - e[2]);
    return this.focal * R / Math.sqrt(Math.max(1e-4, D * D - R * R));
  }

  // the world point at screen (sx, sy) and depth d
  unproject(sx, sy, d) {
    const vx = (sx - this.W / 2) / this.focal * d, vy = -(sy - this.H / 2) / this.focal * d;
    const e = this.eye, f = this.f, s = this.s, u = this.u;
    return [e[0] + f[0] * d + s[0] * vx + u[0] * vy, e[1] + f[1] * d + s[1] * vx + u[1] * vy, e[2] + f[2] * d + s[2] * vx + u[2] * vy];
  }
}

// the camera distance at which a radius-1 ball fills `frac` of the screen height (diameter)
export function distForFrac(frac, fov) {
  const t = Math.tan(fov / 2);
  return Math.sqrt(Math.pow(1 / (frac * t), 2) + 1);
}

// ------------------------------------------------------------------ shaders
const BALL_VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aBary; attribute float aRnd;
uniform mat3 uRot;
varying vec3 vN; varying vec3 vBary; varying float vRnd;
void main(){
  vec3 p = uRot * aPos;
  vN = uRot * aNrm; vBary = aBary; vRnd = aRnd;
  gl_Position = vec4(p.xy * 0.94, -p.z * 0.5, 1.0);
}`;

const BALL_FS = `
precision mediump float;
varying vec3 vN; varying vec3 vBary; varying float vRnd;
uniform float uT, uGold, uRainbow, uRipple, uText, uStrobe, uBright, uGlint;
uniform vec3 uL0, uL1, uL2;
uniform mat3 uInv;
uniform sampler2D uTex;
vec3 hue(float h){ return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
float h1(float n){ return fract(sin(n) * 43758.5453); }
vec3 env(vec3 r){
  // world space: r.z = up (the sky); r.z ~ 0 = the crowd and the buildings around the horizon
  float a = atan(r.y, r.x);
  float hor = exp(-r.z * r.z * 9.0);
  float lights = pow(0.5 + 0.5 * sin(a * 23.0 + 1.3) * sin(a * 37.0 + uT * 0.3), 5.0);
  vec3 crowd = vec3(1.0, 0.62, 0.24) * (0.12 + 1.3 * lights) + vec3(0.25, 0.45, 1.0) * 0.45 * pow(0.5 + 0.5 * sin(a * 7.0 - uT * 0.2), 10.0);
  vec3 sky = mix(vec3(0.02, 0.03, 0.09), vec3(0.06, 0.08, 0.2), clamp(r.z, 0.0, 1.0));
  vec3 ground = vec3(0.05, 0.035, 0.02) * (1.0 + 2.0 * lights);
  return (r.z > 0.0 ? sky : ground) + crowd * hor;
}
void main(){
  vec3 N = normalize(vN);
  float ndv = clamp(N.z, 0.0, 1.0);
  vec3 R = reflect(vec3(0.0, 0.0, -1.0), N);
  vec3 Rw = uInv * R;
  float fres = 0.18 + 0.82 * pow(1.0 - ndv, 3.0);
  vec3 refl = env(Rw);
  // searchlight glints: a whole facet flashes when it lines up
  float g = (pow(max(dot(Rw, uL0), 0.0), 120.0) * 2.2 + pow(max(dot(Rw, uL1), 0.0), 160.0) * 1.8 + pow(max(dot(Rw, uL2), 0.0), 90.0) * 1.4) * uGlint;
  float tw = step(0.985 - 0.01 * uGlint, h1(vRnd * 91.7 + floor(uT * 7.0 + vRnd * 13.0))) * (0.6 + 0.4 * sin(uT * 30.0));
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
  vec3 disp = hue(fract(vRnd * 3.0 + R.x * 0.6 + R.y * 0.4)) * 0.045 * (0.3 + fres);
  vec3 col = vec3(0.015, 0.018, 0.04) + refl * fres * 0.8 + led * (0.85 - fres * 0.45) * uBright + disp;
  col += vec3(1.0, 0.95, 0.85) * (g + tw * 1.6);
  float e = min(min(vBary.x, vBary.y), vBary.z);
  col *= 0.35 + 0.65 * smoothstep(0.0, 0.07, e);
  col += vec3(1.0, 0.9, 0.7) * (1.0 - smoothstep(0.07, 0.13, e)) * smoothstep(0.03, 0.07, e) * (0.10 + g * 0.5);
  col *= 0.55 + 0.45 * pow(ndv, 0.5);
  col += vec3(0.9, 0.75, 0.5) * pow(1.0 - ndv, 6.0) * 0.6;
  gl_FragColor = vec4(col, 1.0);
}`;

const GROUND_VS = `
attribute vec2 aXY;
uniform mat4 uVP;
varying vec2 vW;
void main(){ vW = aXY; gl_Position = uVP * vec4(aXY, 0.0, 1.0); }`;

const GROUND_FS = `
precision mediump float;
varying vec2 vW;
uniform sampler2D uImg;
uniform vec2 uC, uS;
uniform float uT, uDim, uCity, uShock, uShockA, uBeat, uBallZ, uAlpha, uPool;
float h1(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  vec2 w = vW;
  float r = length(w);
  vec3 col = texture2D(uImg, uC + vec2(w.x, -w.y) * uS).rgb * uDim;
  // the ball's shadow (sharper and darker as it comes down) and the warm light pool around it
  float sh = 0.9 + uBallZ * 0.07;
  col *= 1.0 - 0.6 * exp(-r * r / (sh * sh)) * (1.0 - smoothstep(10.0, 18.0, uBallZ) * 0.5);
  col += vec3(1.0, 0.7, 0.35) * uPool * exp(-r * r / 30.0) * (0.06 + 0.06 * uBeat);
  // city: a glowing street grid and light streaks running into the centre
  if (uCity > 0.01) {
    vec2 gq = abs(fract(w / 2.4) - 0.5);
    float line = smoothstep(0.035, 0.0, min(gq.x, gq.y)) * smoothstep(2.0, 5.0, r);
    col += vec3(1.0, 0.72, 0.38) * line * uCity * (0.22 + 0.12 * uBeat);
    float a = atan(w.y, w.x) / 6.2832 * 36.0;
    float id = floor(a), fr = fract(a) - 0.5, hs = h1(id * 12.9898);
    float dash = pow(fract(r * 0.09 + uT * (0.35 + hs * 0.5) + hs), 12.0);
    col += mix(vec3(1.0, 0.8, 0.5), vec3(0.5, 0.7, 1.0), step(0.7, hs)) * exp(-fr * fr * 160.0) * dash * uCity * smoothstep(1.4, 4.0, r) * 1.6;
  }
  // shockwave when the ball lands
  float sd = r - uShock;
  col += vec3(1.0, 0.92, 0.75) * uShockA * (exp(-sd * sd * 3.0) + 0.35 * exp(-sd * sd * 0.2) * step(sd, 0.0));
  // night fog with distance
  col = mix(col, vec3(0.008, 0.01, 0.035), smoothstep(13.0, 40.0, r));
  gl_FragColor = vec4(col * uAlpha, uAlpha);
}`;

const POLE_VS = `
attribute vec3 aPos; attribute vec3 aNrm;
uniform mat4 uVP; uniform float uH, uRad;
varying vec3 vN; varying float vZ;
void main(){
  vec3 p = vec3(aPos.xy * uRad, aPos.z * uH);
  vN = aNrm; vZ = p.z;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const POLE_FS = `
precision mediump float;
varying vec3 vN; varying float vZ;
uniform float uT, uBeat, uAlpha;
uniform vec3 uEyeDir;
void main(){
  vec3 N = normalize(vN);
  float dif = 0.25 + 0.75 * max(dot(N, normalize(vec3(0.4, 0.3, 0.85))), 0.0);
  float rim = pow(1.0 - abs(dot(N, uEyeDir)), 3.0);
  vec3 col = vec3(0.12, 0.12, 0.16) * dif + vec3(0.9, 0.75, 0.5) * rim * 0.5;
  // LED bands chasing down toward the ground
  float band = smoothstep(0.82, 0.95, fract(vZ * 0.9 + uT * 0.8));
  col += vec3(1.0, 0.78, 0.42) * band * (0.5 + 0.8 * uBeat);
  gl_FragColor = vec4(col * uAlpha, uAlpha);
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


function cylinder(n) {
  const d = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
    const p = (a, z) => [Math.cos(a), Math.sin(a), z, Math.cos(a), Math.sin(a), 0];
    d.push(...p(a0, 0), ...p(a1, 0), ...p(a1, 1), ...p(a0, 0), ...p(a1, 1), ...p(a0, 1));
  }
  return new Float32Array(d);
}

// spin about the pole (world z) with a fixed tilt so the facets don't line up with the pole
function modelMat(spin) {
  const c = Math.cos(spin), s = Math.sin(spin), t = 0.38, ct = Math.cos(t), st = Math.sin(t);
  // M = Rz(spin) * Rx(t), row-major
  return [[c, -s * ct, s * st], [s, c * ct, -c * st], [0, st, ct]];
}

export class Stage {
  constructor(W, H, { lite = false } = {}) {
    this.W = W; this.H = H;
    this.scale = lite ? 0.5 : 0.75;
    this.cw = Math.round(W * this.scale);
    this.ch = Math.round(H * this.scale);
    this.t = 0;
    this.spin = 0;
    this.p = { gold: 1, rainbow: 0, ripple: 0, text: 0, strobe: 0, bright: 1, glint: 1 };
    this.cv = canvas(this.cw, this.ch);
    this.bloom = canvas(128, 128);
    this.bctx = this.bloom.getContext('2d');
    this.blurOK = 'filter' in this.bctx;
    this.year = nextYear();
    this.level = lite ? 3 : 4;
    this.gl = null;
    this.texReady = false;
    try { this.initGL(); } catch (e) { this.gl = null; }
    if (!this.gl) this.fallback = sphereSprite('40,44,70', 256, { spec: 0.6, rim: 0.5 });
  }

  get webgl() { return !!this.gl; }
  // true when the 3D ground replaces the backdrop picture
  get hasGround() { return !!this.gl && this.texReady; }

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
    const prog = (vs, fs, uniforms, attrs) => {
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      const u = {};
      for (const n of uniforms) u[n] = gl.getUniformLocation(pr, n);
      const a = attrs.map(([name, size, off]) => [gl.getAttribLocation(pr, name), size, off]);
      return { pr, u, a };
    };
    // ball
    const geo = icosphere(this.level);
    this.count = geo.count;
    this.ballP = prog(BALL_VS, BALL_FS, ['uRot', 'uInv', 'uT', 'uGold', 'uRainbow', 'uRipple', 'uText', 'uStrobe', 'uBright', 'uGlint', 'uL0', 'uL1', 'uL2', 'uTex'],
      [['aPos', 3, 0], ['aNrm', 3, 3], ['aBary', 3, 6], ['aRnd', 1, 9]]);
    this.ballP.stride = 40;
    this.ballP.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ballP.buf);
    gl.bufferData(gl.ARRAY_BUFFER, geo.data, gl.STATIC_DRAW);
    // ground
    this.groundP = prog(GROUND_VS, GROUND_FS, ['uVP', 'uImg', 'uC', 'uS', 'uT', 'uDim', 'uCity', 'uShock', 'uShockA', 'uBeat', 'uBallZ', 'uAlpha', 'uPool'], [['aXY', 2, 0]]);
    this.groundP.stride = 8;
    this.groundP.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.groundP.buf);
    const G = 400;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-G, -G, G, -G, G, G, -G, -G, G, G, -G, G]), gl.STATIC_DRAW);
    // pole
    this.poleP = prog(POLE_VS, POLE_FS, ['uVP', 'uH', 'uRad', 'uT', 'uBeat', 'uAlpha', 'uEyeDir'], [['aPos', 3, 0], ['aNrm', 3, 3]]);
    this.poleP.stride = 24;
    this.poleP.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.poleP.buf);
    const cyl = cylinder(14);
    this.poleN = cyl.length / 6;
    gl.bufferData(gl.ARRAY_BUFFER, cyl, gl.STATIC_DRAW);
    // textures: 0 = "2027" for the facets, 1 = the plaza photo
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textCanvas(this.year));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.useProgram(this.ballP.pr);
    gl.uniform1i(this.ballP.u.uTex, 0);
    gl.useProgram(this.groundP.pr);
    gl.uniform1i(this.groundP.u.uImg, 1);
    gl.clearColor(0, 0, 0, 0);
    this.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; this.fallback = sphereSprite('40,44,70', 256, { spec: 0.6, rim: 0.5 }); });
    this.gl = gl;
    this.loadPlaza();
  }

  loadPlaza() {
    const im = new Image();
    im.onload = () => {
      const gl = this.gl;
      if (!gl) return;
      // power-of-two copy so the edges can mirror-repeat
      const c = canvas(2048, 1024);
      c.getContext('2d').drawImage(im, 0, 0, 2048, 1024);
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      gl.activeTexture(gl.TEXTURE0);
      this.texReady = true;
    };
    im.src = new URL(`../../assets/${PLAZA_IMG}`, import.meta.url).href;
  }

  use(P) {
    const gl = this.gl;
    gl.useProgram(P.pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, P.buf);
    for (let i = 0; i < 6; i++) gl.disableVertexAttribArray(i);
    for (const [l, n, off] of P.a) {
      if (l < 0) continue;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, P.stride, off * 4);
    }
  }

  // weights: { gold, rainbow, ripple, text, strobe, bright, glint, spin (rad/s) }
  update(dt, w = {}) {
    this.t += dt;
    for (const k of ['gold', 'rainbow', 'ripple', 'text', 'bright', 'glint']) {
      if (w[k] === undefined) continue;
      this.p[k] += (w[k] - this.p[k]) * Math.min(1, dt * 2.5);   // programs cross-fade
    }
    this.p.strobe = w.strobe || 0;
    this.spin += dt * (w.spin ?? 0.35);
  }

  // ground + pole, full screen. Returns false when there is nothing to draw (no WebGL / no picture yet).
  drawWorld(ctx, cam, o = {}) {
    const gl = this.gl;
    if (!gl || !this.texReady || (o.alpha ?? 1) <= 0.01) return false;
    const a = o.alpha ?? 1;
    gl.viewport(0, 0, this.cw, this.ch);
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    let P = this.groundP, u = P.u;
    this.use(P);
    gl.uniformMatrix4fv(u.uVP, false, cam.vp);
    gl.uniform2f(u.uC, PLAZA_UV[0], PLAZA_UV[1]);
    gl.uniform2f(u.uS, 1 / IMG_W, 1 / IMG_H);
    gl.uniform1f(u.uT, this.t);
    gl.uniform1f(u.uDim, o.dim ?? 0.8);
    gl.uniform1f(u.uCity, o.city || 0);
    gl.uniform1f(u.uShock, o.shock || 0);
    gl.uniform1f(u.uShockA, o.shockA || 0);
    gl.uniform1f(u.uBeat, o.beat || 0);
    gl.uniform1f(u.uBallZ, o.ballZ ?? 10);
    gl.uniform1f(u.uPool, o.pool ?? 1);
    gl.uniform1f(u.uAlpha, a);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (o.poleTop > 0) {
      P = this.poleP; u = P.u;
      this.use(P);
      gl.uniformMatrix4fv(u.uVP, false, cam.vp);
      gl.uniform1f(u.uH, o.poleTop);
      gl.uniform1f(u.uRad, 0.13);
      gl.uniform1f(u.uT, this.t);
      gl.uniform1f(u.uBeat, o.beat || 0);
      gl.uniform1f(u.uAlpha, a);
      gl.uniform3f(u.uEyeDir, -cam.f[0], -cam.f[1], -cam.f[2]);
      gl.drawArrays(gl.TRIANGLES, 0, this.poleN);
    }
    ctx.drawImage(this.cv, 0, 0, this.W, this.H);
    return true;
  }

  renderBall(cam, S) {
    const gl = this.gl, P = this.ballP, u = P.u, t = this.t, p = this.p;
    gl.viewport(0, 0, S, S);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, S, S);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    this.use(P);
    // uRot = view * model, column-major
    const V = cam.view3, M = modelMat(this.spin);
    const Vr = [[V[0], V[3], V[6]], [V[1], V[4], V[7]], [V[2], V[5], V[8]]];
    const R = new Float32Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[c * 3 + r] = Vr[r][0] * M[0][c] + Vr[r][1] * M[1][c] + Vr[r][2] * M[2][c];
    gl.uniformMatrix3fv(u.uRot, false, R);
    gl.uniformMatrix3fv(u.uInv, false, cam.inv3);
    gl.uniform1f(u.uT, t);
    gl.uniform1f(u.uGold, p.gold);
    gl.uniform1f(u.uRainbow, p.rainbow);
    gl.uniform1f(u.uRipple, p.ripple);
    gl.uniform1f(u.uText, p.text);
    gl.uniform1f(u.uStrobe, p.strobe);
    gl.uniform1f(u.uBright, p.bright);
    gl.uniform1f(u.uGlint, p.glint);
    // three searchlights sweeping round the sky
    const L = (a, el) => { const c = Math.cos(el); return [Math.cos(a) * c, Math.sin(a) * c, Math.sin(el)]; };
    gl.uniform3fv(u.uL0, L(t * 0.9, 0.55 + 0.25 * Math.sin(t * 0.7)));
    gl.uniform3fv(u.uL1, L(-t * 0.63 + 2.1, 0.35 + 0.2 * Math.sin(t * 0.5 + 1)));
    gl.uniform3fv(u.uL2, L(t * 0.41 + 4.2, 0.8));
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    gl.disable(gl.SCISSOR_TEST);
  }

  // Draw the ball at world (x, y, z) (radius 1 x scale) as seen by cam. Returns { x, y, r } on screen.
  drawBall(ctx, cam, x, y, z, { glow = 1, alpha = 1, scale = 1, haloRGB = '255,205,120' } = {}) {
    const c = cam.project(x, y, z, this._pc || (this._pc = {}));
    const r = cam.sphereR(x, y, z, scale);
    this.last = { x: c.x, y: c.y, r };
    if (alpha <= 0.01 || c.d <= scale * 1.05) return this.last;
    const cx = c.x, cy = c.y;
    ctx.save();
    if (glow > 0) {
      ctx.globalCompositeOperation = 'lighter';
      // a big (near) ball must not wash the whole table: the halo and bloom ease off with size
      const hs = r * 4.2;
      ctx.globalAlpha = alpha * 0.32 * Math.min(glow, 1.6) * clamp(230 / r, 0.3, 1);
      ctx.drawImage(glowSprite(haloRGB, 128), cx - hs / 2, cy - hs / 2, hs, hs);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = alpha * 0.6;
    const ds = r * 2.4;
    ctx.drawImage(glowSprite('0,0,6', 64), cx - ds / 2, cy - ds / 2, ds, ds);
    ctx.globalAlpha = alpha;
    const s = (r * 2) / 0.94;   // the sphere fills 94 % of its square
    if (this.gl) {
      const S = Math.max(32, Math.min(this.ch, Math.ceil(s * this.scale)));
      this.renderBall(cam, S);
      ctx.drawImage(this.cv, 0, this.ch - S, S, S, cx - s / 2, cy - s / 2, s, s);
      if (glow > 0) {
        const b = this.bctx;
        b.clearRect(0, 0, 128, 128);
        if (this.blurOK) b.filter = 'blur(7px)';
        b.drawImage(this.cv, 0, this.ch - S, S, S, 20, 20, 88, 88);
        if (this.blurOK) b.filter = 'none';
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha * Math.min(0.8, 0.5 * glow) * clamp(280 / r, 0.4, 1);
        const bs = s * (128 / 88) * 1.12;
        ctx.drawImage(this.bloom, cx - bs / 2, cy - bs / 2, bs, bs);
      }
    } else {
      this.draw2D(ctx, cx, cy, r, alpha);
    }
    // star flares glinting off random facets
    ctx.globalCompositeOperation = 'lighter';
    const star = starSprite(), n = 7, t = this.t * (1.1 + this.p.strobe);
    for (let i = 0; i < n; i++) {
      const ph = t + i / n, k = ph % 1, id = Math.floor(ph) * 31 + i * 17;
      const a = hash(id) * TAU, d = Math.sqrt(hash(id + 1)) * r * 0.86;
      const sz = r * (0.35 + 0.5 * hash(id + 2)) * Math.sin(k * Math.PI) * (0.7 + 0.3 * this.p.glint);
      ctx.globalAlpha = alpha * Math.sin(k * Math.PI) * 0.9;
      ctx.drawImage(star, cx + Math.cos(a) * d - sz / 2, cy + Math.sin(a) * d - sz / 2, sz, sz);
    }
    ctx.restore();
    return this.last;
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
