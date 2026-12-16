// BALL DROP SHOW: the 3D stage.
// One WebGL context renders a small 3D world seen by a moving camera (CameraRig):
//   sky      night gradient, city glow on the horizon, stars (only drawn when the camera can see up)
//   ground   the aerial photo of the packed plaza (the scene's backdrop image) as a ground plane, the
//            plaza's dark circle exactly under the pole; past the crowd it gives way to dark asphalt
//            with lit kerbs along a 10-unit street grid. Extras in the same shader: a glowing street
//            grid + light streaks ("city" shot), the ball's shadow and light pool, the moving-head
//            pools, firework light, a shockwave ring when the ball lands, distance haze.
//   city     ~300 towers on the blocks round the plaza (ONE instanced draw): lit windows, a few
//            abstract LED screens (moving colour only, no text), a warm glow from the street.
//   crowd    ~5000 low-poly people (body, head, arms; ONE instanced draw, 1800 in lite mode) on the
//            ring round the plaza, the open space and the four avenues. The vertex shader animates
//            them: sway, a bounce on the beat, hands going up with the music, a wave that runs round
//            the ring, the midnight jump. Phones and glow sticks twinkle at the raised hands
//            (one instanced point each).
//   pole     the mast (23.4 units: the ball starts at 22) with chasing LED bands, a tiered crown and
//            a blinking guide light on top.
//   beams    six moving heads on light towers throwing coloured pools that sweep the crowd, four
//            searchlights crossing in the sky, two warm beams locked on the ball (additive cones;
//            brightness follows the room's music).
//   fireworks  Fireworks3D: shells rise and burst over the plaza (peony, willow, crossette, ring,
//            strobe) as additive point sprites with trails; each burst lights crowd, city and sky.
//   ball     a geodesic crystal sphere (icosphere, 1280 flat facets) in ONE draw call, rendered in a
//            second pass into a square corner of the same canvas, then drawn at its projected centre
//            and radius (plus a cheap bloom: a tiny blurred copy added back).
// The crowd, city, beams and fireworks need ANGLE_instanced_arrays (has3D); without it the stage is
// the photo ground + pole + ball as before.
// Everything else (photo cards, confetti, text) is drawn by the scene in 2D at points projected
// with the same camera, so it all moves together in 3D.
// Ball facets catch a fake environment (gold crowd lights around the horizon, a navy sky) in world
// space plus the real beams aimed at the ball, so tilting the camera changes what they reflect.
// Behind the crystal every facet has an "LED" mixing programs:
//   gold      twinkling champagne gold (the resting look)
//   rainbow   hue sweeps around the ball
//   ripple    rings rippling out from the centre (rose / electric blue)
//   text      "2027" spelled across the facets (upright for the bottom side, flipped for the top)
//   strobe    a white flash on every beat (set from the music's beat pulse)
// If WebGL is not available, everything 3D is skipped (the backdrop image under the canvas shows
// instead) and a 2D lit sphere with twinkles stands in for the ball (same API).
//
//   const cam = new CameraRig(W, H); cam.set({ tx, ty, tz, dist, el, az, roll, fov });
//   const stage = new Stage(W, H, { lite });
//   stage.update(dt, { gold, rainbow, ripple, text, strobe, bright, spin, glint, beat, level, ballZ, calm })
//   stage.drawWorld(ctx, cam, { ballZ, poleTop, city, shock, shockA, beat, alpha, crowd: { wave, jump, hands }, lite })
//   stage.drawBall(ctx, cam, x, y, z, { glow, alpha, scale })
//   stage.fw3.launch({ at: [x, y, z], type, size }) / stage.fw3.salvo(n)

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
uniform vec3 uL0, uL1, uL2, uC0, uC1, uC2;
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
  // the real beams in the world (two aimed at the ball, one sweeping searchlight): a soft coloured
  // sheen where a facet half faces one, and the whole facet flashes when it lines up
  float d0 = max(dot(Rw, uL0), 0.0), d1 = max(dot(Rw, uL1), 0.0), d2 = max(dot(Rw, uL2), 0.0);
  refl += (uC0 * pow(d0, 14.0) + uC1 * pow(d1, 14.0) + uC2 * pow(d2, 10.0)) * 0.7;
  float g0 = pow(d0, 120.0) * 2.2, g1 = pow(d1, 160.0) * 1.8, g2 = pow(d2, 90.0) * 1.4;
  float g = (g0 + g1 + g2) * uGlint;
  vec3 gc = (uC0 * g0 + uC1 * g1 + uC2 * g2) * uGlint;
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
  col += gc * 0.6 + vec3(1.0, 0.95, 0.85) * (g * 0.5 + tw * 1.6);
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

// shared by the ground, the crowd and the buildings: the moving-head pools sweeping the plaza,
// the light of the latest firework burst, and distance haze
const LIGHT_GLSL = `
uniform vec4 uSpot[6];   // pool centre xy, radius, intensity
uniform vec3 uSpotC[6];
uniform vec4 uFl;        // firework flash: position, intensity
uniform vec3 uFlC;
uniform vec3 uEye;
vec3 stageLight(vec3 p, vec3 n){
  vec3 L = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    vec2 d = p.xy - uSpot[i].xy;
    float q = length(d) / uSpot[i].z;
    float k = smoothstep(1.0, 0.55, q) * 0.75 + exp(-q * q * 1.5) * 0.4;
    L += uSpotC[i] * uSpot[i].w * k * (0.55 + 0.45 * max(n.z, 0.0));
  }
  vec3 fd = uFl.xyz - p;
  float fl = uFl.w / (1.0 + dot(fd, fd) * 0.0035);
  L += uFlC * fl * (0.35 + 0.65 * max(dot(n, normalize(fd)), 0.0));
  return L;
}
vec3 haze(vec3 col, vec3 p){
  float d = length(p - uEye);
  return mix(col, vec3(0.022, 0.026, 0.07), smoothstep(30.0, 130.0, d) * 0.92);
}`;

const GROUND_FS = `
precision mediump float;
varying vec2 vW;
uniform sampler2D uImg;
uniform vec2 uC, uS;
uniform float uT, uDim, uCity, uShock, uShockA, uBeat, uBallZ, uAlpha, uPool;
${LIGHT_GLSL}
float h1(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  vec2 w = vW;
  float r = length(w);
  vec3 col = texture2D(uImg, uC + vec2(w.x, -w.y) * uS).rgb * uDim;
  // the 3D crowd stands on the ring: the photo under it steps back a little
  col *= 1.0 - 0.28 * smoothstep(4.6, 5.4, r);
  // beyond the crowd the photo gives way to the 3D city: dark asphalt, lit kerbs along the streets
  float o = smoothstep(14.0, 20.0, r);
  if (o > 0.0) {
    vec2 sg = abs(mod(w + 5.0, 10.0) - 5.0);
    float m = min(sg.x, sg.y);
    float street = smoothstep(1.75, 1.45, m);
    vec3 city = mix(vec3(0.028, 0.03, 0.045), vec3(0.075, 0.062, 0.06), street);
    city += vec3(1.0, 0.68, 0.36) * exp(-(m - 1.55) * (m - 1.55) * 40.0) * 0.22;
    city += vec3(1.0, 0.8, 0.55) * street * pow(0.5 + 0.5 * sin((w.x + w.y) * 1.3), 12.0) * 0.08;
    col = mix(col, city, o);
  }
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
  // moving-head pools and firework light
  vec3 L = stageLight(vec3(w, 0.0), vec3(0.0, 0.0, 1.0));
  col += col * L * 2.2 + L * 0.07;
  // shockwave when the ball lands
  float sd = r - uShock;
  col += vec3(1.0, 0.92, 0.75) * uShockA * (exp(-sd * sd * 3.0) + 0.35 * exp(-sd * sd * 0.2) * step(sd, 0.0));
  col = haze(col, vec3(w, 0.0));
  col = mix(col, vec3(0.02, 0.024, 0.065), smoothstep(70.0, 160.0, r));
  gl_FragColor = vec4(col * uAlpha, uAlpha);
}`;

const POLE_VS = `
attribute vec3 aPos; attribute vec3 aNrm;
uniform mat4 uVP; uniform float uH, uRad, uZ0;
varying vec3 vN, vP; varying float vZ;
void main(){
  vec3 p = vec3(aPos.xy * uRad, uZ0 + aPos.z * uH);
  vN = aNrm; vZ = p.z; vP = p;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const POLE_FS = `
precision mediump float;
varying vec3 vN, vP; varying float vZ;
uniform float uT, uBeat, uAlpha, uCrown, uBallZ, uTrail;
uniform vec3 uEyeDir, uEye;
void main(){
  // the stretch of pole right by the lens (a camera looking down the pole) is left out
  if (length(vP - uEye) < 2.5) discard;
  vec3 N = normalize(vN);
  float dif = 0.25 + 0.75 * max(dot(N, normalize(vec3(0.4, 0.3, 0.85))), 0.0);
  float rim = pow(1.0 - abs(dot(N, uEyeDir)), 3.0);
  vec3 col = vec3(0.12, 0.12, 0.16) * dif + vec3(0.9, 0.75, 0.5) * rim * 0.5;
  // LED bands chasing down toward the ground (the crown: a steady gold ring of light)
  float band = smoothstep(0.82, 0.95, fract(vZ * 0.9 + uT * 0.8));
  col += vec3(1.0, 0.78, 0.42) * mix(band * (0.5 + 0.8 * uBeat), 0.55 + 0.35 * uBeat, uCrown);
  // the way the ball has already come down glows warm, with a mark every 2 units, so its progress
  // down the pole reads at any angle
  float done = step(uBallZ + 1.05, vZ) * (1.0 - uCrown) * uTrail;
  float mark = smoothstep(0.9, 0.97, fract(vZ * 0.5));
  col += vec3(1.0, 0.62, 0.28) * done * (0.35 + 0.25 * uBeat) + vec3(1.0, 0.9, 0.7) * mark * (0.25 + 0.5 * done) * uTrail;
  gl_FragColor = vec4(col * uAlpha, uAlpha);
}`;

// night sky (only drawn when the camera can see above the horizon): gradient, city glow on the
// horizon, stars, a tint from the fireworks
const SKY_VS = `
attribute vec2 aXY;
varying vec2 vNdc;
void main(){ vNdc = aXY; gl_Position = vec4(aXY, 0.999, 1.0); }`;

const SKY_FS = `
precision mediump float;
varying vec2 vNdc;
uniform vec3 uF, uS, uU;
uniform vec2 uTan;
uniform float uT, uAlpha;
uniform vec4 uFl;
uniform vec3 uFlC;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec3 d = normalize(uF + uS * vNdc.x * uTan.x + uU * vNdc.y * uTan.y);
  float z = d.z;
  vec3 col = mix(vec3(0.085, 0.06, 0.1), vec3(0.01, 0.014, 0.045), smoothstep(-0.02, 0.5, z));
  col += vec3(0.42, 0.22, 0.1) * exp(-max(z, 0.0) * 12.0) * 0.45;
  vec2 sp = vec2(atan(d.y, d.x) * 48.0, z * 60.0);
  vec2 c = floor(sp), fr = fract(sp) - 0.5;
  float h = h2(c);
  float star = step(0.9, h) * smoothstep(0.22, 0.0, length(fr + (vec2(h2(c + 3.1), h2(c + 7.7)) - 0.5) * 0.5)) * smoothstep(0.1, 0.35, z);
  col += vec3(0.8, 0.86, 1.0) * star * (0.35 + 0.35 * sin(uT * 1.7 + h * 60.0));
  col += uFlC * uFl.w * 0.06 * (0.4 + 0.6 * smoothstep(-0.1, 0.4, z));
  gl_FragColor = vec4(col * uAlpha, uAlpha);
}`;

// the crowd: thousands of tiny low-poly people (body, head, two arms) drawn as ONE instanced call.
// Everything that moves (sway, the beat bounce, raised hands, the wave running round the ring,
// the midnight jump) happens in the vertex shader from a few uniforms.
const CROWD_GLSL = `
attribute vec4 aI0;      // x, y, facing, height
attribute vec4 aI1;      // clothes rgb, random
attribute vec4 aI2;      // hair / hat rgb, light (0 none, 1 phone, 2+ glow stick hue)
uniform float uT, uBeat, uLevel, uWaveA, uWave, uJump, uHands;
uniform vec3 uEyeV;
float hsh(float n){ return fract(sin(n) * 43758.5453); }
float wrp(float a){ return mod(a + 3.14159, 6.28318) - 3.14159; }
float armsUp(){
  float rnd = aI1.w;
  float wv = wrp(atan(aI0.y, aI0.x) - uWaveA);
  float w = exp(-wv * wv * 7.0) * uWave;
  float cyc = uT * 0.28 + rnd * 5.0, k = fract(cyc);
  float on = step(0.88 - 0.42 * uHands, hsh(floor(cyc) * 1.7 + rnd * 91.0));
  float g = on * smoothstep(0.0, 0.12, k) * smoothstep(1.0, 0.82, k);
  return clamp(max(max(w, g), uJump * step(0.15, rnd)), 0.0, 1.0);
}
float lift(){
  float rnd = aI1.w;
  float b = uBeat * (0.035 + 0.09 * uLevel) * (0.5 + fract(rnd * 3.7));
  return b + uJump * 0.32 * abs(sin(uT * 6.5 + rnd * 6.2831));
}
// local (person) space -> world
vec3 place(vec3 p){
  float rnd = aI1.w;
  p.x += sin(uT * 1.15 + rnd * 6.2831) * 0.045 * p.z;
  // people right under a low camera sink away instead of filling the picture
  p *= aI0.w * smoothstep(3.0, 7.0, length(vec3(aI0.xy, 0.9) - uEyeV));
  float c = cos(aI0.z), s = sin(aI0.z);
  return vec3(aI0.x + c * p.x - s * p.y, aI0.y + s * p.x + c * p.y, p.z + lift());
}
// the arm's rotation: hangs down (0) .. up and a little out (~2.75), waving when up
float armAng(float up, float sgn){
  return mix(0.12, 2.7, up) + sin(uT * 4.2 + aI1.w * 40.0 + sgn) * 0.22 * up;
}`;

const CROWD_VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute float aPart;
uniform mat4 uVP;
${CROWD_GLSL}
varying vec3 vP, vN, vCol;
void main(){
  vec3 p = aPos, n = aNrm;
  if (aPart > 1.5) {
    float sgn = aPart > 2.5 ? 1.0 : -1.0;
    float th = -sgn * armAng(armsUp(), sgn);
    float c = cos(th), s = sin(th);
    p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z) + vec3(sgn * 0.205, 0.0, 0.64);
    n = vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
  }
  vec3 w = place(p);
  float cf = cos(aI0.z), sf = sin(aI0.z);
  vN = vec3(cf * n.x - sf * n.y, sf * n.x + cf * n.y, n.z);
  vP = w;
  vCol = aPart > 0.5 && aPart < 1.5 ? aI2.rgb : aI1.rgb;
  gl_Position = uVP * vec4(w, 1.0);
}`;

const CROWD_FS = `
precision mediump float;
varying vec3 vP, vN, vCol;
uniform float uAmb;
${LIGHT_GLSL}
void main(){
  vec3 n = normalize(vN);
  float key = 0.25 + 0.4 * max(n.z, 0.0) + 0.2 * max(dot(n, normalize(vec3(-vP.xy, 1.2))), 0.0);
  vec3 L = stageLight(vP, n);
  vec3 col = vCol * (key * uAmb + L * 1.4) + L * 0.03;
  // warm bounce from the lit plaza in the middle
  col += vCol * vec3(1.0, 0.7, 0.4) * 0.35 * max(dot(n, normalize(vec3(-vP.xy, 0.2))), 0.0) * exp(-length(vP.xy) * 0.08);
  gl_FragColor = vec4(haze(col, vP), 1.0);
}`;

// phone screens and glow sticks: one point per person who has one, at the raised hand
const GLOW_VS = `
attribute float aV;
uniform mat4 uVP; uniform float uPx, uMax;
${CROWD_GLSL}
varying vec4 vC;
vec3 hue(float h){ return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
void main(){
  if (aI2.w < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec4(0.0); return; }
  float up = armsUp();
  float th = -armAng(up, 1.0);
  float c = cos(th), s = sin(th);
  vec3 tip = vec3(s * -0.5, 0.06, c * -0.5) + vec3(0.205, 0.0, 0.64 + aV * 0.0001);
  vec3 w = place(tip);
  gl_Position = uVP * vec4(w, 1.0);
  float phone = step(aI2.w, 1.5);
  float sz = phone > 0.5 ? 0.16 : 0.2;
  float px = uPx * sz / max(gl_Position.w, 0.1);
  gl_PointSize = clamp(px, 1.0, uMax);
  float tw = phone > 0.5 ? 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uT * 2.3 + aI1.w * 60.0), 6.0) : 0.6 + 0.4 * sin(uT * 3.0 + aI1.w * 20.0);
  vec3 col = phone > 0.5 ? vec3(0.85, 0.92, 1.0) : hue(fract(aI2.w)) * 1.2 + 0.15;
  vC = vec4(col, (0.25 + 0.75 * up) * tw * (0.7 + 0.5 * uBeat) * min(1.0, px * px * 0.5));
}`;

// sprites: fireworks, their trails, beacons and lamp glows (gl.POINTS, additive)
const PTS_VS = `
attribute vec4 aP;       // xyz, world size
attribute vec4 aC;       // rgb, intensity
uniform mat4 uVP; uniform float uPx, uMax;
varying vec4 vC;
void main(){
  gl_Position = uVP * vec4(aP.xyz, 1.0);
  float px = uPx * aP.w / max(gl_Position.w, 0.1);
  gl_PointSize = clamp(px, 1.0, uMax);
  vC = vec4(aC.rgb, aC.a * min(1.0, px * px * 0.4) * smoothstep(0.4, 2.5, gl_Position.w));
}`;

const PTS_FS = `
precision mediump float;
varying vec4 vC;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  a = a * a * 0.55 + smoothstep(0.35, 0.0, d) * 0.6;
  gl_FragColor = vec4(vC.rgb * a * vC.a, 0.0);
}`;

// buildings round the plaza: instanced boxes; lit windows, a few abstract LED screens, a warm glow
// from the street at their feet. seed < 0: a dark metal truss (light towers, the pole's plinth).
const BLD_VS = `
attribute vec3 aPos; attribute vec3 aNrm;
attribute vec4 aB0;      // x, y, w, d
attribute vec2 aB1;      // h, seed
uniform mat4 uVP;
varying vec3 vP, vN; varying float vSeed;
void main(){
  vec3 p = vec3(aB0.xy + aPos.xy * aB0.zw, aPos.z * aB1.x);
  vP = p; vN = aNrm; vSeed = aB1.y;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const BLD_FS = `
precision mediump float;
varying vec3 vP, vN; varying float vSeed;
uniform float uT, uBeat;
${LIGHT_GLSL}
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec3 n = normalize(vN);
  float seed = vSeed;
  vec3 L = stageLight(vP, n);
  vec3 col;
  if (seed < 0.0) {
    col = vec3(0.07, 0.07, 0.09) * (0.5 + 0.5 * max(n.z, 0.0)) + L * 0.25;
    col += vec3(1.0, 0.75, 0.4) * 0.5 * smoothstep(0.92, 1.0, fract(vP.z * 1.3));
  } else if (n.z > 0.5) {
    vec2 g = fract(vP.xy * 0.7 + seed * 13.0);
    col = vec3(0.032, 0.034, 0.048) + vec3(0.02) * step(0.8, h2(floor(vP.xy * 0.7 + seed * 13.0)));
    col *= 0.8 + 0.2 * step(0.1, g.x) * step(0.1, g.y);
    col += L * 0.08;
  } else {
    float u = dot(vP.xy, vec2(-n.y, n.x));
    vec2 g = vec2(u / 0.42, vP.z / 0.7);
    vec2 c = floor(g), f = fract(g);
    float win = step(0.24, f.x) * step(f.x, 0.76) * step(0.3, f.y) * step(f.y, 0.72);
    float h = h2(c + seed * 97.0);
    float lit = step(0.42 + 0.3 * fract(seed * 7.0), h);
    vec3 wc = mix(vec3(1.0, 0.74, 0.42), vec3(0.72, 0.84, 1.0), step(0.72, fract(h * 13.0)));
    float far = smoothstep(45.0, 110.0, length(vP - uEye));
    float wl = mix(win * lit * (0.25 + 0.75 * fract(h * 29.0)), 0.12, far);
    col = vec3(0.04, 0.045, 0.065) * (0.55 + 0.45 * abs(n.x)) + wc * wl * 0.75;
    // abstract LED screens (just moving colour) on some of the buildings, a band above the street
    if (fract(seed * 3.3) < 0.14) {
      float z0 = 1.0 + 1.5 * fract(seed * 5.1), z1 = z0 + 1.2 + 1.6 * fract(seed * 9.7);
      float band = step(z0, vP.z) * step(vP.z, z1);
      vec3 sc = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) * 0.5 + u * 0.03 + vP.z * 0.05 + uT * 0.05 + seed));
      float scan = 0.75 + 0.25 * step(0.5, fract(vP.z * 6.0));
      col = mix(col, sc * scan * (0.22 + 0.18 * uBeat), band * 0.85);
    }
    col += vec3(1.0, 0.65, 0.35) * 0.16 * exp(-vP.z * 0.45);
    col += L * 0.55;
  }
  gl_FragColor = vec4(haze(col, vP), 1.0);
}`;

// light beams: soft additive cones (moving heads over the crowd, searchlights into the sky, two
// warm beams on the ball). Brightest along the axis and near the source, fading with length.
const BEAM_VS = `
attribute vec3 aC;       // cos, sin, along (0 at the source .. 1)
uniform mat4 uVP;
uniform vec3 uBase, uDir, uR, uU, uEye;
uniform float uLen, uSpread, uR0;
varying float vV, vFace, vNear;
void main(){
  float v = aC.z;
  float rad = mix(uR0, uLen * uSpread, v);
  vec3 radial = uR * aC.x + uU * aC.y;
  vec3 p = uBase + uDir * (v * uLen) + radial * rad;
  vec3 n = normalize(radial - uDir * uSpread);
  vFace = abs(dot(n, normalize(uEye - p)));
  vNear = smoothstep(3.0, 12.0, length(uEye - p));   // a beam passing the lens must not wash the picture
  vV = v;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const BEAM_FS = `
precision mediump float;
varying float vV, vFace, vNear;
uniform vec3 uCol;
uniform float uI;
void main(){
  float a = (pow(vFace, 2.2) * 0.8 + pow(vFace, 10.0) * 0.6) * pow(1.0 - vV, 1.5) * uI * vNear;
  gl_FragColor = vec4(uCol * a, 0.0);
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

// an open-bottomed box as flat triangles: [x, y, z, nx, ny, nz, (part)] per vertex
function boxTris(x0, x1, y0, y1, z0, z1, part, out) {
  const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const faces = [[[4, 5, 6, 7], [0, 0, 1]], [[0, 1, 5, 4], [0, -1, 0]], [[1, 2, 6, 5], [1, 0, 0]], [[2, 3, 7, 6], [0, 1, 0]], [[3, 0, 4, 7], [-1, 0, 0]]];
  for (const [q, n] of faces) {
    for (const i of [q[0], q[1], q[2], q[0], q[2], q[3]]) {
      out.push(P[i][0], P[i][1], P[i][2], n[0], n[1], n[2]);
      if (part !== null) out.push(part);
    }
  }
}

// one person (~0.9 tall): body, head, and two arms modelled hanging from the shoulder pivot
function personMesh() {
  const d = [];
  boxTris(-0.17, 0.17, -0.11, 0.11, 0, 0.68, 0, d);
  boxTris(-0.1, 0.1, -0.1, 0.1, 0.69, 0.9, 1, d);
  boxTris(-0.045, 0.045, -0.045, 0.045, -0.47, 0, 2, d);
  boxTris(-0.045, 0.045, -0.045, 0.045, -0.47, 0, 3, d);
  return new Float32Array(d);
}

// a cone mantle for the beams: (cos, sin, along) per vertex
function coneMesh(n) {
  const d = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    d.push(c0, s0, 0, c1, s1, 0, c1, s1, 1, c0, s0, 0, c1, s1, 1, c0, s0, 1);
  }
  return new Float32Array(d);
}

// seeded random so the city and the crowd are the same every night
function rng(seed) {
  let x = seed >>> 0;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

// The plaza's surroundings. Streets on a 10-unit grid (centred on the axes); blocks of towers
// beyond ~16 units; six light towers carrying the moving heads round the crowd.
export const SPOT_R = 8.9, SPOT_Z = 8.6;
function cityLayout() {
  const R = rng(2027), b = [];
  for (let i = -7; i <= 6; i++) for (let j = -5; j <= 4; j++) {
    const x0 = i * 10 + 1.7, x1 = i * 10 + 8.3, y0 = j * 10 + 1.7, y1 = j * 10 + 8.3;
    const nx = Math.max(x0, Math.min(0, x1)), ny = Math.max(y0, Math.min(0, y1));
    const near = Math.hypot(nx, ny);
    if (near < 15.5 || near > 72) continue;
    // split the block into 1-4 towers
    const sx = R() < 0.6 ? 2 : 1, sy = R() < 0.6 ? 2 : 1;
    for (let a = 0; a < sx; a++) for (let c = 0; c < sy; c++) {
      const w = (x1 - x0) / sx, d = (y1 - y0) / sy;
      const cx = x0 + w * (a + 0.5), cy = y0 + d * (c + 0.5);
      const r = Math.hypot(cx, cy);
      let h = 4 + (r - 15) * 0.22 + R() * 7;
      if (R() < 0.18) h += 8 + R() * 10;          // the odd tall tower
      h = Math.min(h, 7 + (r - 15) * 0.7);        // nearer ones stay low so they don't fill the view
      b.push(cx, cy, w - 0.5 - R() * 0.6, d - 0.5 - R() * 0.6, h, R());
    }
  }
  // light towers (dark metal) and the pole's plinth
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + 0.26;
    b.push(Math.cos(a) * SPOT_R, Math.sin(a) * SPOT_R, 0.34, 0.34, SPOT_Z - 0.2, -1);
  }
  b.push(0, 0, 1.5, 1.5, 0.9, -1);
  return new Float32Array(b);
}

function isBlock(x, y) {
  const fx = ((x % 10) + 10) % 10, fy = ((y % 10) + 10) % 10;
  if (fx < 1.3 || fx > 8.7 || fy < 1.3 || fy > 8.7) return false;
  const i = Math.floor(x / 10), j = Math.floor(y / 10);
  const x0 = i * 10 + 1.7, x1 = i * 10 + 8.3, y0 = j * 10 + 1.7, y1 = j * 10 + 8.3;
  const nx = Math.max(x0, Math.min(0, x1)), ny = Math.max(y0, Math.min(0, y1));
  return Math.hypot(nx, ny) >= 15.5;
}

// winter coats (mostly dark, some colour) and hair / hats seen from above
const CLOTHES = [[0.06, 0.06, 0.075], [0.09, 0.1, 0.15], [0.04, 0.04, 0.05], [0.06, 0.06, 0.075], [0.26, 0.05, 0.07], [0.26, 0.26, 0.3], [0.07, 0.12, 0.25], [0.17, 0.12, 0.07], [0.3, 0.22, 0.06], [0.1, 0.16, 0.11], [0.22, 0.06, 0.17], [0.1, 0.1, 0.12], [0.05, 0.05, 0.06]];
const HAIR = [[0.05, 0.035, 0.03], [0.12, 0.07, 0.04], [0.24, 0.17, 0.09], [0.02, 0.02, 0.02], [0.05, 0.035, 0.03], [0.03, 0.03, 0.035], [0.4, 0.05, 0.07], [0.45, 0.45, 0.47], [0.5, 0.37, 0.1], [0.06, 0.12, 0.3]];

// people (shuffled, so any prefix is an even thinner crowd): ring round the plaza, the open space
// out to the first blocks, and the four avenues
function crowdLayout(max) {
  const R = rng(1231), pts = [], pitch = 0.5;
  for (let x = -46; x <= 46; x += pitch) for (let y = -46; y <= 46; y += pitch) {
    const px = x + (R() - 0.5) * pitch * 0.7, py = y + (R() - 0.5) * pitch * 0.7;
    const r = Math.hypot(px, py);
    if (r < 4.95) continue;
    const avenue = (Math.abs(px) < 1.35 || Math.abs(py) < 1.35) && r < 46;
    if (!(r < 21 || avenue) || isBlock(px, py)) continue;
    let near = false;
    for (let k = 0; k < 6 && !near; k++) { const a = (k / 6) * TAU + 0.26; near = Math.hypot(px - Math.cos(a) * SPOT_R, py - Math.sin(a) * SPOT_R) < 0.45; }
    if (near || R() > (r < 13 ? 1 : 0.8)) continue;
    pts.push([px, py]);
  }
  for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = pts[i]; pts[i] = pts[j]; pts[j] = t; }
  const n = Math.min(max, pts.length), d = new Float32Array(n * 12);
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i];
    const face = Math.atan2(x, -y) + (R() - 0.5) * 0.9;     // turned toward the ball, roughly
    const cl = CLOTHES[Math.floor(R() * CLOTHES.length)], hr = HAIR[Math.floor(R() * HAIR.length)], v = 0.7 + R() * 0.5;
    const lr = R(), light = lr < 0.16 ? 1 : lr < 0.3 ? 2 + R() : 0;
    d.set([x, y, face, 0.88 + R() * 0.22, cl[0] * v, cl[1] * v, cl[2] * v, R(), hr[0], hr[1], hr[2], light], i * 12);
  }
  return { data: d, count: n };
}

const smooth01 = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };

// ------------------------------------------------------------------ 3D fireworks
// Shells rise from behind the crowd and burst over the plaza: peony (a sphere of stars), willow
// (gold, long drooping trails), crossette (stars that split into four), ring (a tilted ring) and
// strobe (white glitter). Positions are world units; drawn as additive point sprites with short
// trails. Each burst also lights the crowd, the buildings and the sky for a moment.
const FW_COLS = [[1, 0.78, 0.35], [1, 0.3, 0.45], [0.35, 0.65, 1], [0.6, 1, 0.55], [0.85, 0.45, 1], [1, 0.95, 0.85], [1, 0.55, 0.2]];
export class Fireworks3D {
  constructor(max = 3000) {
    this.max = max;
    this.p = [];
    this.shells = [];
    this.flash = { x: 0, y: 0, z: 20, i: 0, c: [1, 0.8, 0.5] };
    this.onBurst = null;
    this.onLaunch = null;
  }

  // a random spot over the plaza / crowd (around the ball, not on it)
  spot(big = false) {
    const a = Math.random() * TAU, r = 9 + Math.random() * (big ? 22 : 16);
    return [Math.cos(a) * r, Math.sin(a) * r, 13 + Math.random() * (big ? 20 : 13)];
  }

  launch({ at = null, type = null, col = null, delay = 0, size = 1 } = {}) {
    if (this.shells.length > 40) return;
    const [x, y, z] = at || this.spot(size > 1);
    const types = ['peony', 'peony', 'willow', 'crossette', 'ring', 'strobe'];
    const a = Math.random() * TAU, off = 1.5 + Math.random() * 3;
    this.shells.push({
      x0: x + Math.cos(a) * off, y0: y + Math.sin(a) * off, x, y, z, t: -delay, dur: 1.2 + z * 0.035 + Math.random() * 0.3,
      type: type || types[Math.floor(Math.random() * types.length)],
      col: col || FW_COLS[Math.floor(Math.random() * FW_COLS.length)], col2: FW_COLS[Math.floor(Math.random() * FW_COLS.length)],
      size, cx: 0, cy: 0, cz: 0, started: false,
    });
  }

  salvo(n = 6, spread = 1.6, size = 1) {
    for (let i = 0; i < n; i++) this.launch({ delay: (i / n) * spread + Math.random() * 0.2, size });
  }

  add(q) { if (this.p.length < this.max) this.p.push(q); }

  burst(sh) {
    const { x, y, z, type, col, col2, size } = sh;
    const room = this.max - this.p.length;
    const n = Math.min(room, Math.round((type === 'willow' ? 90 : type === 'ring' ? 70 : 110) * size));
    const v0 = (type === 'willow' ? 5.5 : 7.5) * (0.85 + 0.3 * Math.random()) * Math.sqrt(size);
    // a random tilt for rings
    const ta = Math.random() * TAU, tb = 0.4 + Math.random() * 0.9;
    for (let i = 0; i < n; i++) {
      let dx, dy, dz;
      if (type === 'ring') {
        const a = (i / n) * TAU;
        const rx = Math.cos(a), ry = Math.sin(a);
        dx = rx * Math.cos(ta) - ry * Math.sin(ta) * Math.cos(tb); dy = rx * Math.sin(ta) + ry * Math.cos(ta) * Math.cos(tb); dz = ry * Math.sin(tb);
      } else {
        const u = Math.random() * 2 - 1, a = Math.random() * TAU, rr = Math.sqrt(1 - u * u);
        dx = rr * Math.cos(a); dy = rr * Math.sin(a); dz = u;
      }
      const sp = v0 * (type === 'ring' ? 1 : 0.8 + 0.2 * Math.random());
      const c = type === 'willow' ? [1, 0.72, 0.3] : type === 'strobe' ? [1, 1, 0.95] : (i % 3 === 0 ? col2 : col);
      this.add({ x, y, z, vx: dx * sp, vy: dy * sp, vz: dz * sp, t: 0,
        life: type === 'willow' ? 2.6 + Math.random() * 0.9 : 1.4 + Math.random() * 0.6,
        drag: type === 'willow' ? 2.2 : 1.5, g: type === 'willow' ? 1.6 : 2.6, c, s: type === 'willow' ? 0.55 : 0.75,
        kind: type === 'crossette' ? 1 : type === 'strobe' ? 2 : 0, trail: type === 'willow' ? 6 : 4 });
    }
    const f = this.flash;
    f.x = x; f.y = y; f.z = z; f.i = Math.min(1.3, f.i + 0.7 * size); f.c = type === 'willow' ? [1, 0.72, 0.3] : col;
    if (this.onBurst) this.onBurst(sh);
  }

  update(dt) {
    for (const sh of this.shells) {
      sh.t += dt;
      if (sh.t < 0) continue;
      if (!sh.started) { sh.started = true; if (this.onLaunch) this.onLaunch(sh); }
      const k = Math.min(1, sh.t / sh.dur), e = 1 - (1 - k) * (1 - k);
      sh.cx = sh.x0 + (sh.x - sh.x0) * e; sh.cy = sh.y0 + (sh.y - sh.y0) * e; sh.cz = sh.z * e;
      if (Math.random() < 0.7) this.add({ x: sh.cx, y: sh.cy, z: sh.cz, vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6, vz: -0.5, t: 0, life: 0.5, drag: 1, g: 1, c: [1, 0.75, 0.45], s: 0.2, kind: 0, trail: 0 });
      if (k >= 1) { sh.done = true; this.burst(sh); }
    }
    if (this.shells.length) this.shells = this.shells.filter((s) => !s.done);
    const kids = [];
    for (const q of this.p) {
      q.t += dt;
      const dr = Math.exp(-q.drag * dt);
      q.vx *= dr; q.vy *= dr; q.vz = q.vz * dr - q.g * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.kind === 1 && q.t > 0.55) {
        q.kind = 0;
        for (let j = 0; j < 4; j++) {
          const a = (j / 4) * TAU + q.t;
          kids.push({ x: q.x, y: q.y, z: q.z, vx: q.vx * 0.3 + Math.cos(a) * 3, vy: q.vy * 0.3 + Math.sin(a) * 3, vz: q.vz * 0.3 + (j % 2 ? 1 : -1), t: 0, life: 0.8, drag: 1.4, g: 2.5, c: q.c, s: 0.3, kind: 0, trail: 1 });
        }
        q.t = q.life;
      }
    }
    for (const k of kids) this.add(k);
    this.p = this.p.filter((q) => q.t < q.life && q.z > -0.5);
    this.flash.i *= Math.exp(-dt * 3.5);
  }

  get busy() { return this.p.length > 0 || this.shells.length > 0; }

  // write point sprites (x, y, z, size, r, g, b, a) into buf from offset o (in points); returns the new offset
  fill(buf, o, cap, trails = true, t = 0) {
    for (const sh of this.shells) {
      if (sh.t < 0 || o >= cap) continue;
      buf.set([sh.cx, sh.cy, sh.cz, 0.35, 1, 0.85, 0.6, 1.2], o * 8); o++;
    }
    for (const q of this.p) {
      if (o >= cap) break;
      const k = q.t / q.life;
      let a = (1 - k * k) * (q.t < 0.08 ? 1.6 : 1);
      if (q.kind === 2) a *= Math.random() < 0.5 ? 1.4 : 0.1;
      const hot = Math.max(0, 1 - q.t * 3);
      const r = q.c[0] + hot * 0.6, g = q.c[1] + hot * 0.6, b = q.c[2] + hot * 0.6;
      buf.set([q.x, q.y, q.z, q.s * (1 + hot * 0.6), r, g, b, a * 1.4], o * 8); o++;
      const nt = trails ? q.trail : Math.min(1, q.trail);
      for (let j = 1; j <= nt && o < cap; j++) {
        const back = 0.045 * j, f = 1 - j / (nt + 1);
        buf.set([q.x - q.vx * back, q.y - q.vy * back, q.z - q.vz * back + 0.03 * j, q.s * (0.35 + 0.5 * f), r, g * (0.7 + 0.3 * f), b * (0.5 + 0.5 * f), a * 0.7 * f], o * 8); o++;
      }
    }
    return o;
  }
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
    this.lite = lite;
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
    this.fw3 = new Fireworks3D(lite ? 1100 : 3000);
    this.m = { beat: 0, level: 0.4, ballZ: 10, calm: 0, lights: 1, focus: 0, pulse: 0 };
    this.rig = { spots: [], sky: [], ball: [] };
    this.stats = { crowd: 0, buildings: 0, points: 0, beams: 0 };
    try { this.initGL(); } catch (e) { this.gl = null; }
    if (!this.gl) this.fallback = sphereSprite('40,44,70', 256, { spec: 0.6, rim: 0.5 });
    this.updateRig(0);
  }

  get webgl() { return !!this.gl; }
  // true when the 3D ground replaces the backdrop picture
  get hasGround() { return !!this.gl && this.texReady; }
  // the crowd, the city, the beams and the 3D fireworks need instancing
  get has3D() { return this.hasGround && !!this.inst; }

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
    const prog = (vs, fs, uniforms, attrs, inst = null) => {
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(pr, 0, attrs[0][0]);   // a per-vertex attribute on 0 (instancing needs one)
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      const u = {};
      for (const n of uniforms) u[n] = gl.getUniformLocation(pr, n);
      const a = attrs.map(([name, size, off]) => [gl.getAttribLocation(pr, name), size, off]);
      const ia = inst ? inst.map(([name, size, off]) => [gl.getAttribLocation(pr, name), size, off]) : null;
      return { pr, u, a, ia };
    };
    const buf = (data, P, stride) => {
      P.stride = stride;
      P.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, P.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, data instanceof Float32Array ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
    };
    const LIGHT_U = ['uSpot', 'uSpotC', 'uFl', 'uFlC', 'uEye'];
    // ball
    const geo = icosphere(this.level);
    this.count = geo.count;
    this.ballP = prog(BALL_VS, BALL_FS, ['uRot', 'uInv', 'uT', 'uGold', 'uRainbow', 'uRipple', 'uText', 'uStrobe', 'uBright', 'uGlint', 'uL0', 'uL1', 'uL2', 'uC0', 'uC1', 'uC2', 'uTex'],
      [['aPos', 3, 0], ['aNrm', 3, 3], ['aBary', 3, 6], ['aRnd', 1, 9]]);
    buf(geo.data, this.ballP, 40);
    // ground
    this.groundP = prog(GROUND_VS, GROUND_FS, ['uVP', 'uImg', 'uC', 'uS', 'uT', 'uDim', 'uCity', 'uShock', 'uShockA', 'uBeat', 'uBallZ', 'uAlpha', 'uPool', ...LIGHT_U], [['aXY', 2, 0]]);
    const G = 400;
    buf(new Float32Array([-G, -G, G, -G, G, G, -G, -G, G, G, -G, G]), this.groundP, 8);
    // sky
    this.skyP = prog(SKY_VS, SKY_FS, ['uF', 'uS', 'uU', 'uTan', 'uT', 'uAlpha', 'uFl', 'uFlC'], [['aXY', 2, 0]]);
    buf(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), this.skyP, 8);
    // pole
    this.poleP = prog(POLE_VS, POLE_FS, ['uVP', 'uH', 'uRad', 'uZ0', 'uT', 'uBeat', 'uAlpha', 'uEyeDir', 'uCrown', 'uBallZ', 'uTrail', 'uEye'], [['aPos', 3, 0], ['aNrm', 3, 3]]);
    const cyl = cylinder(16);
    this.poleN = cyl.length / 6;
    buf(cyl, this.poleP, 24);
    // the instanced extras: crowd, city, beams, sprites
    const ext = gl.getExtension('ANGLE_instanced_arrays');
    if (ext) {
      try { this.initExtras(gl, prog, buf, ext, LIGHT_U); } catch (e) { this.inst = null; }
    }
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
    this.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; this.inst = null; this.fallback = sphereSprite('40,44,70', 256, { spec: 0.6, rim: 0.5 }); });
    this.gl = gl;
    this.loadPlaza();
  }

  initExtras(gl, prog, buf, ext, LIGHT_U) {
    const CU = ['uVP', 'uT', 'uBeat', 'uLevel', 'uWaveA', 'uWave', 'uJump', 'uHands', 'uEyeV'];
    const IA = [['aI0', 4, 0], ['aI1', 4, 4], ['aI2', 4, 8]];
    // crowd
    const crowd = crowdLayout(6000);
    this.crowdN = crowd.count;
    const mesh = personMesh();
    this.crowdP = prog(CROWD_VS, CROWD_FS, [...CU, 'uAmb', ...LIGHT_U], [['aPos', 3, 0], ['aNrm', 3, 3], ['aPart', 1, 6]], IA);
    buf(mesh, this.crowdP, 28);
    this.crowdP.verts = mesh.length / 7;
    this.crowdBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.crowdBuf);
    gl.bufferData(gl.ARRAY_BUFFER, crowd.data, gl.STATIC_DRAW);
    this.crowdP.ibuf = this.crowdBuf; this.crowdP.istride = 48;
    // phones / glow sticks: same instances, one point each
    this.glowP = prog(GLOW_VS, PTS_FS, [...CU, 'uPx', 'uMax'], [['aV', 1, 0]], IA);
    buf(new Float32Array([0]), this.glowP, 4);
    this.glowP.ibuf = this.crowdBuf; this.glowP.istride = 48;
    // buildings
    const bl = cityLayout();
    this.bldN = bl.length / 6;
    const box = [];
    boxTris(-0.5, 0.5, -0.5, 0.5, 0, 1, null, box);
    this.bldP = prog(BLD_VS, BLD_FS, ['uVP', 'uT', 'uBeat', ...LIGHT_U], [['aPos', 3, 0], ['aNrm', 3, 3]], [['aB0', 4, 0], ['aB1', 2, 4]]);
    buf(new Float32Array(box), this.bldP, 24);
    this.bldP.verts = box.length / 6;
    this.bldP.ibuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bldP.ibuf);
    gl.bufferData(gl.ARRAY_BUFFER, bl, gl.STATIC_DRAW);
    this.bldP.istride = 24;
    // beams
    const cone = coneMesh(22);
    this.beamP = prog(BEAM_VS, BEAM_FS, ['uVP', 'uBase', 'uDir', 'uR', 'uU', 'uEye', 'uLen', 'uSpread', 'uR0', 'uCol', 'uI'], [['aC', 3, 0]]);
    buf(cone, this.beamP, 12);
    this.beamP.verts = cone.length / 3;
    // sprites
    this.ptsCap = this.lite ? 3000 : 16000;
    this.ptsData = new Float32Array(this.ptsCap * 8);
    this.ptsP = prog(PTS_VS, PTS_FS, ['uVP', 'uPx', 'uMax'], [['aP', 4, 0], ['aC', 4, 4]]);
    this.ptsP.stride = 32;
    this.ptsP.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ptsP.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.ptsData.byteLength, gl.DYNAMIC_DRAW);
    const pr = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
    this.maxPt = Math.max(8, Math.min(pr ? pr[1] : 64, 72));
    this.inst = ext;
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
    const gl = this.gl, ext = this.inst;
    gl.useProgram(P.pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, P.buf);
    for (let i = 0; i < 8; i++) { gl.disableVertexAttribArray(i); if (ext) ext.vertexAttribDivisorANGLE(i, 0); }
    for (const [l, n, off] of P.a) {
      if (l < 0) continue;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, P.stride, off * 4);
    }
    if (P.ia && ext) {
      gl.bindBuffer(gl.ARRAY_BUFFER, P.ibuf);
      for (const [l, n, off] of P.ia) {
        if (l < 0) continue;
        gl.enableVertexAttribArray(l);
        gl.vertexAttribPointer(l, n, gl.FLOAT, false, P.istride, off * 4);
        ext.vertexAttribDivisorANGLE(l, 1);
      }
    }
  }

  // weights: { gold, rainbow, ripple, text, strobe, bright, glint, spin (rad/s) }
  // music / world: { beat, level, ballZ, calm (0..1: slower, softer lights), lights (0..1) }
  update(dt, w = {}) {
    this.t += dt;
    for (const k of ['gold', 'rainbow', 'ripple', 'text', 'bright', 'glint']) {
      if (w[k] === undefined) continue;
      this.p[k] += (w[k] - this.p[k]) * Math.min(1, dt * 2.5);   // programs cross-fade
    }
    this.p.strobe = w.strobe || 0;
    this.spin += dt * (w.spin ?? 0.35);
    const m = this.m;
    for (const k of ['beat', 'level', 'ballZ', 'pulse']) if (w[k] !== undefined) m[k] = w[k];
    for (const k of ['calm', 'lights', 'focus']) if (w[k] !== undefined) m[k] += (w[k] - m[k]) * Math.min(1, dt * 1.5);
    this.updateRig(dt);
    this.fw3.update(dt);
  }

  // The light show: six moving heads on towers round the crowd throw coloured pools that sweep the
  // people and the plaza; four searchlights at the ends of the avenues sweep and cross in the sky;
  // two warm beams from the crowd stay locked on the ball (its facets flash as it turns).
  updateRig(dt) {
    const t = this.t, m = this.m, lv = m.level, calm = m.calm, on = m.lights, fo = m.focus;
    const beat = Math.max(m.beat, m.pulse * 0.9);   // countdown ticks flash the lights too
    const sp = 1 - 0.65 * calm, zb = m.ballZ;
    const PAL = [[1, 0.25, 0.7], [0.25, 0.7, 1], [1, 0.62, 0.2], [0.92, 0.92, 1], [0.62, 0.32, 1], [0.3, 1, 0.75]];
    const rig = this.rig;
    rig.spots.length = 0; rig.sky.length = 0; rig.ball.length = 0;
    const phr = Math.floor(t / 8);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + 0.26;
      const bx = Math.cos(a) * SPOT_R, by = Math.sin(a) * SPOT_R;
      const ta = a + 0.75 * Math.sin(t * 0.21 * sp + k * 1.7) + 0.25 * Math.sin(t * 0.53 * sp + k);
      const tr = 10 + 5.5 * Math.sin(t * 0.29 * sp + k * 2.3);
      const tx = Math.cos(ta) * tr, ty = Math.sin(ta) * tr;
      const c = PAL[(k + phr) % PAL.length];
      const i = on * (0.42 + 0.5 * beat + 0.15 * lv) * (1 - 0.35 * calm * (1 - fo));
      // focus: the heads swing round onto the ball as midnight nears
      const ax = tx * (1 - fo), ay = ty * (1 - fo), az = zb * fo;
      const len = Math.hypot(ax - bx, ay - by, az - SPOT_Z);
      // aimed at the ball they stop at its surface (no cone running on past it into the lens)
      const ln = len - 1.1 * smooth01(fo * 2);
      rig.spots.push({ base: [bx, by, SPOT_Z], dir: [(ax - bx) / len, (ay - by) / len, (az - SPOT_Z) / len], len: ln, spread: 0.12 - 0.08 * fo, c, i: i * (1 - 0.45 * fo), tx, ty, r: 0.6 + Math.hypot(tx - bx, ty - by, SPOT_Z) * 0.12, pool: 1 - fo });
    }
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU;
      const bx = Math.cos(a) * 24, by = Math.sin(a) * 24;
      const az = a + Math.PI + 0.9 * Math.sin(t * 0.16 * sp + k * 1.9);
      const el = 0.95 + 0.3 * Math.sin(t * 0.23 * sp + k * 1.1);
      let d = [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
      if (fo > 0) {
        const v = [-bx, -by, zb - 0.4], l = Math.hypot(v[0], v[1], v[2]), f = fo * 0.85;
        d = [d[0] * (1 - f) + v[0] / l * f, d[1] * (1 - f) + v[1] / l * f, d[2] * (1 - f) + v[2] / l * f];
        const dl = Math.hypot(d[0], d[1], d[2]); d = [d[0] / dl, d[1] / dl, d[2] / dl];
      }
      const toBall = Math.hypot(bx, by, zb - 0.4) - 1.2;
      rig.sky.push({ base: [bx, by, 0.4], dir: d, len: 95 + (toBall - 95) * smooth01(fo * 1.5), spread: 0.034, c: [0.78, 0.85, 1], i: on * (0.24 + 0.1 * lv + 0.1 * beat) });
    }
    for (let k = 0; k < 2; k++) {
      const a = 0.7 + k * Math.PI + 0.25 * Math.sin(t * 0.07);
      const b = [Math.cos(a) * 13, Math.sin(a) * 13, 0.4];
      const v = [-b[0], -b[1], zb - b[2]], L = Math.hypot(v[0], v[1], v[2]);
      rig.ball.push({ base: b, dir: [v[0] / L, v[1] / L, v[2] / L], len: L - 1.1, spread: 0.05, c: k ? [1, 0.9, 0.7] : [1, 0.8, 0.55], i: on * (0.16 + 0.3 * beat + 0.08 * lv) });
    }
  }

  setLight(u) {
    const gl = this.gl, rig = this.rig, f = this.fw3.flash;
    const S = this._spotU || (this._spotU = new Float32Array(24)), C = this._spotC || (this._spotC = new Float32Array(18));
    for (let k = 0; k < 6; k++) {
      const s = rig.spots[k];
      S.set([s.tx, s.ty, s.r, s.i * s.pool], k * 4);
      C.set(s.c, k * 3);
    }
    gl.uniform4fv(u.uSpot, S);
    gl.uniform3fv(u.uSpotC, C);
    gl.uniform4f(u.uFl, f.x, f.y, f.z, f.i);
    gl.uniform3f(u.uFlC, f.c[0], f.c[1], f.c[2]);
    if (this._eye) gl.uniform3f(u.uEye, this._eye[0], this._eye[1], this._eye[2]);
  }

  // ground, city, crowd, pole, beams, fireworks: full screen. Returns false when there is nothing
  // to draw (no WebGL / no picture yet).
  // o: { ballZ, poleTop, city, shock, shockA, beat, alpha, dim, pool, crowd: { wave, waveA, jump, hands }, lite }
  drawWorld(ctx, cam, o = {}) {
    const gl = this.gl;
    if (!gl || !this.texReady || (o.alpha ?? 1) <= 0.01) return false;
    const a = o.alpha ?? 1, ext = this.inst, t = this.t;
    const beat = o.beat || 0;
    this._eye = cam.eye;
    gl.viewport(0, 0, this.cw, this.ch);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const asp = this.W / this.H, th = cam.tanH;
    // the sky, when the camera can see above the horizon
    const zMax = cam.f[2] + Math.abs(cam.s[2]) * th * asp + Math.abs(cam.u[2]) * th;
    let P, u;
    if (zMax > -0.1) {
      gl.disable(gl.DEPTH_TEST);
      P = this.skyP; u = P.u;
      this.use(P);
      gl.uniform3fv(u.uF, cam.f); gl.uniform3fv(u.uS, cam.s); gl.uniform3fv(u.uU, cam.u);
      gl.uniform2f(u.uTan, th * asp, th);
      gl.uniform1f(u.uT, t);
      gl.uniform1f(u.uAlpha, a);
      const f = this.fw3.flash;
      gl.uniform4f(u.uFl, f.x, f.y, f.z, f.i);
      gl.uniform3f(u.uFlC, f.c[0], f.c[1], f.c[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.enable(gl.DEPTH_TEST);
    P = this.groundP; u = P.u;
    this.use(P);
    gl.uniformMatrix4fv(u.uVP, false, cam.vp);
    gl.uniform2f(u.uC, PLAZA_UV[0], PLAZA_UV[1]);
    gl.uniform2f(u.uS, 1 / IMG_W, 1 / IMG_H);
    gl.uniform1f(u.uT, t);
    gl.uniform1f(u.uDim, o.dim ?? 0.8);
    gl.uniform1f(u.uCity, o.city || 0);
    gl.uniform1f(u.uShock, o.shock || 0);
    gl.uniform1f(u.uShockA, o.shockA || 0);
    gl.uniform1f(u.uBeat, beat);
    gl.uniform1f(u.uBallZ, o.ballZ ?? 10);
    gl.uniform1f(u.uPool, o.pool ?? 1);
    gl.uniform1f(u.uAlpha, a);
    this.setLight(u);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    const full = ext && a > 0.98;
    if (full) {
      // the city
      P = this.bldP; u = P.u;
      this.use(P);
      gl.uniformMatrix4fv(u.uVP, false, cam.vp);
      gl.uniform1f(u.uT, t);
      gl.uniform1f(u.uBeat, beat);
      this.setLight(u);
      ext.drawArraysInstancedANGLE(gl.TRIANGLES, 0, P.verts, this.bldN);
    }
    if (o.poleTop > 0) {
      P = this.poleP; u = P.u;
      this.use(P);
      gl.uniformMatrix4fv(u.uVP, false, cam.vp);
      gl.uniform1f(u.uT, t);
      gl.uniform1f(u.uBeat, beat);
      gl.uniform1f(u.uAlpha, a);
      gl.uniform3f(u.uEyeDir, -cam.f[0], -cam.f[1], -cam.f[2]);
      gl.uniform1f(u.uBallZ, o.ballZ ?? 0); gl.uniform1f(u.uTrail, o.trail || 0);
      gl.uniform3fv(u.uEye, cam.eye);
      gl.uniform1f(u.uH, o.poleTop); gl.uniform1f(u.uRad, 0.17); gl.uniform1f(u.uZ0, 0); gl.uniform1f(u.uCrown, 0);
      gl.drawArrays(gl.TRIANGLES, 0, this.poleN);
      // the crown on top: four tiers narrowing to the guide light (skipped while the camera looks
      // down on the ball: it would sit in front of the ball, which is drawn over the world)
      gl.uniform1f(u.uCrown, 1);
      const crown = this.crownOn = cam.f[2] > -0.55 || (o.ballZ ?? 0) < o.poleTop - 3;
      for (let k = 0; k < (crown ? 4 : 0); k++) {
        gl.uniform1f(u.uH, 0.13); gl.uniform1f(u.uRad, 0.36 - k * 0.08); gl.uniform1f(u.uZ0, o.poleTop + k * 0.13);
        gl.drawArrays(gl.TRIANGLES, 0, this.poleN);
      }
    }
    const cr = o.crowd || {};
    const nCrowd = full ? Math.min(this.crowdN, o.lite ? 1800 : 6000) : 0;
    const CU = (u) => {
      gl.uniformMatrix4fv(u.uVP, false, cam.vp);
      gl.uniform1f(u.uT, t);
      gl.uniform1f(u.uBeat, beat);
      gl.uniform1f(u.uLevel, this.m.level);
      gl.uniform1f(u.uWaveA, cr.waveA ?? t * 0.9);
      gl.uniform1f(u.uWave, cr.wave || 0);
      gl.uniform1f(u.uJump, cr.jump || 0);
      gl.uniform1f(u.uHands, cr.hands ?? 0.3);
      gl.uniform3fv(u.uEyeV, cam.eye);
    };
    if (nCrowd) {
      P = this.crowdP; u = P.u;
      this.use(P);
      CU(u);
      gl.uniform1f(u.uAmb, o.amb ?? 0.75);
      this.setLight(u);
      ext.drawArraysInstancedANGLE(gl.TRIANGLES, 0, P.verts, nCrowd);
    }
    this.stats.crowd = nCrowd;
    this.stats.buildings = full ? this.bldN : 0;
    if (full) {
      // additive: beams, then sprites
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      P = this.beamP; u = P.u;
      this.use(P);
      gl.uniformMatrix4fv(u.uVP, false, cam.vp);
      gl.uniform3fv(u.uEye, cam.eye);
      const rig = this.rig, lst = o.lite ? [...rig.spots.slice(0, 4), ...rig.sky.slice(0, 2), ...rig.ball] : [...rig.spots, ...rig.sky, ...rig.ball];
      let nb = 0;
      for (const b of lst) {
        if (b.i < 0.01) continue;
        const d = b.dir;
        // two axes across the beam
        let r = Math.abs(d[2]) < 0.9 ? [d[1], -d[0], 0] : [1, 0, 0];
        const rl = Math.hypot(r[0], r[1], r[2]); r = [r[0] / rl, r[1] / rl, r[2] / rl];
        const up = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
        gl.uniform3fv(u.uBase, b.base); gl.uniform3fv(u.uDir, d); gl.uniform3fv(u.uR, r); gl.uniform3fv(u.uU, up);
        gl.uniform1f(u.uLen, b.len); gl.uniform1f(u.uSpread, b.spread); gl.uniform1f(u.uR0, 0.12);
        // a cone the camera is in or right next to would flood the picture: fade it by the camera's
        // distance from the beam (outside its radius there)
        const e = cam.eye, ex = e[0] - b.base[0], ey = e[1] - b.base[1], ez = e[2] - b.base[2];
        const along = Math.max(0, Math.min(b.len, ex * d[0] + ey * d[1] + ez * d[2]));
        const off = Math.hypot(ex - d[0] * along, ey - d[1] * along, ez - d[2] * along) - (0.12 + along * b.spread);
        const nearF = smooth01((off - 1) / 6);
        if (nearF <= 0.01) continue;
        gl.uniform3fv(u.uCol, b.c); gl.uniform1f(u.uI, b.i * nearF);
        gl.drawArrays(gl.TRIANGLES, 0, P.verts);
        nb++;
      }
      this.stats.beams = nb;
      const px = cam.focal * this.scale;
      if (nCrowd) {
        P = this.glowP; u = P.u;
        this.use(P);
        CU(u);
        gl.uniform1f(u.uPx, px); gl.uniform1f(u.uMax, this.maxPt);
        ext.drawArraysInstancedANGLE(gl.POINTS, 0, 1, nCrowd);
      }
      // sprites: lamps on the rig, the beacon on the crown, the fireworks
      const B = this.ptsData, cap = this.ptsCap;
      let n = 0;
      const put = (x, y, z, s, r, g, b2, i) => { if (n < cap) { B.set([x, y, z, s, r, g, b2, i], n * 8); n++; } };
      for (const s of rig.spots) put(s.base[0], s.base[1], s.base[2], 0.9, s.c[0], s.c[1], s.c[2], 0.5 + s.i);
      for (const s of rig.sky) put(s.base[0], s.base[1], s.base[2] + 0.3, 1.4, 0.85, 0.9, 1, 0.9);
      for (const s of rig.ball) put(s.base[0], s.base[1], s.base[2] + 0.3, 1.2, 1, 0.85, 0.6, 0.8 + beat * 0.5);
      if (o.poleTop > 0 && this.crownOn) {
        const z = o.poleTop;
        put(0, 0, z + 0.62, 1.1, 1, 0.25, 0.2, Math.sin(t * 3.2) > 0 ? 1.4 : 0.25);        // the guide light
        put(0, 0, z + 0.7, 2.6, 1, 0.8, 0.5, 0.25 + 0.2 * beat);
        for (let k = 0; k < 10; k++) {
          const ak = (k / 10) * TAU + t * 0.8;
          put(Math.cos(ak) * 0.55, Math.sin(ak) * 0.55, z + 0.18, 0.32, 1, 0.85, 0.55, 0.5 + 0.5 * Math.sin(t * 6 - k));
        }
      }
      n = this.fw3.fill(B, n, cap, !o.lite, t);
      this.stats.points = n;
      if (n) {
        P = this.ptsP; u = P.u;
        this.use(P);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, B.subarray(0, n * 8));
        gl.uniformMatrix4fv(u.uVP, false, cam.vp);
        gl.uniform1f(u.uPx, px); gl.uniform1f(u.uMax, this.maxPt);
        gl.drawArrays(gl.POINTS, 0, n);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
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
    // the facets reflect the real beams: the two locked on the ball and a sweeping searchlight
    // (without the rig: three lights sweeping round the sky)
    const L = (a, el) => { const c = Math.cos(el); return [Math.cos(a) * c, Math.sin(a) * c, Math.sin(el)]; };
    const rig = this.rig, zb = this.m.ballZ;
    const toward = (b) => { const v = [b.base[0], b.base[1], b.base[2] - zb], l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    if (this.inst && rig.ball.length === 2) {
      gl.uniform3fv(u.uL0, toward(rig.ball[0]));
      gl.uniform3fv(u.uL1, toward(rig.ball[1]));
      gl.uniform3fv(u.uC0, rig.ball[0].c.map((c) => c * (0.6 + 1.5 * rig.ball[0].i)));
      gl.uniform3fv(u.uC1, rig.ball[1].c.map((c) => c * (0.6 + 1.5 * rig.ball[1].i)));
    } else {
      gl.uniform3fv(u.uL0, L(t * 0.9, 0.55 + 0.25 * Math.sin(t * 0.7)));
      gl.uniform3fv(u.uL1, L(-t * 0.63 + 2.1, 0.35 + 0.2 * Math.sin(t * 0.5 + 1)));
      gl.uniform3fv(u.uC0, [1, 0.95, 0.85]);
      gl.uniform3fv(u.uC1, [1, 0.95, 0.85]);
    }
    gl.uniform3fv(u.uL2, L(t * 0.41 + 4.2, 0.8));
    const sc = this.inst && rig.spots.length ? rig.spots[Math.floor(t / 4) % 6].c : [1, 0.95, 0.85];
    gl.uniform3fv(u.uC2, sc);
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
