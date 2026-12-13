// Shared helpers for the holiday scenes (gingerbread, hearth, snowglobe, icefishing, workshop).
//
//  Relief      a lit 3D height field (snow, icing, gingerbread walls...) rendered with its own small
//              WebGL2 context on an offscreen canvas: per-pixel normals, specular glints, sparkle and
//              soft cast shadows onto the photo backdrop. Scenes sculpt it with add()/stamp() on the CPU.
//  proj()      perspective projection for a camera straight above the table centre, so things with
//              height lean outward like a real overhead view (parallax).
//  drawBox()   a projected 3D box (presents, crates) with shaded sides, ribbon and bow.
//  sphereSprite() cached shaded ball (snowmen, gumdrops, marshmallows).
//  beatOf()    app.music or a silent stand-in, so scenes can read it without null checks.

import { clamp } from '../fx.js';

export const SILENT = { bass: 0, level: 0, onBeat: false, drop: false, phase: 0, count: 0, spectrum: new Float32Array(32) };
export const beatOf = (app) => app.music || SILENT;

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// ------------------------------------------------------------------ perspective
export const CAM_F = 2000; // camera height above the table, in canvas px
export function proj(W, H, x, y, z) {
  const k = CAM_F / (CAM_F - z);
  return [W / 2 + (x - W / 2) * k, H / 2 + (y - H / 2) * k, k];
}

// Light comes from the upper left, above the table (screen coords: x right, y down, z up).
export const LIGHT = (() => { const v = [-0.5, -0.55, 0.67], l = Math.hypot(...v); return v.map((a) => a / l); })();

const shade = (rgb, k) => `rgb(${clamp(rgb[0] * k, 0, 255) | 0},${clamp(rgb[1] * k, 0, 255) | 0},${clamp(rgb[2] * k, 0, 255) | 0})`;

// A box standing on the table at (x, y), footprint w x d, from height z0 to z0 + h, rotated by rot.
// opts: ribbon [r,g,b] (cross ribbon + bow), alpha.
export function drawBox(ctx, W, H, x, y, z0, w, d, h, rot, rgb, opts = {}) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const loc = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  const P = loc.map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
  const B = P.map(([px, py]) => proj(W, H, px, py, z0));
  const T = P.map(([px, py]) => proj(W, H, px, py, z0 + h));
  const cx = W / 2, cy = H / 2;
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
  ctx.lineJoin = 'round';
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const mx = (P[i][0] + P[j][0]) / 2, my = (P[i][1] + P[j][1]) / 2;
    const nx = mx - x, ny = my - y; // outward normal (unnormalised)
    if (nx * (cx - mx) + ny * (cy - my) <= 0) continue; // faces away from the camera
    const nl = Math.hypot(nx, ny) || 1;
    const k = 0.5 + 0.55 * Math.max(0, ((nx / nl) * LIGHT[0] + (ny / nl) * LIGHT[1]) / 0.74);
    ctx.fillStyle = shade(rgb, k);
    ctx.beginPath();
    ctx.moveTo(B[i][0], B[i][1]); ctx.lineTo(B[j][0], B[j][1]); ctx.lineTo(T[j][0], T[j][1]); ctx.lineTo(T[i][0], T[i][1]);
    ctx.closePath();
    ctx.fill();
    if (opts.ribbon) {
      ctx.strokeStyle = shade(opts.ribbon, k + 0.1);
      ctx.lineWidth = Math.min(w, d) * 0.14;
      ctx.beginPath();
      ctx.moveTo((B[i][0] + B[j][0]) / 2, (B[i][1] + B[j][1]) / 2);
      ctx.lineTo((T[i][0] + T[j][0]) / 2, (T[i][1] + T[j][1]) / 2);
      ctx.stroke();
    }
  }
  // top face with a soft highlight toward the light
  ctx.fillStyle = shade(rgb, 1.05);
  ctx.beginPath();
  T.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (opts.ribbon) {
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const r = opts.ribbon, lw = Math.min(w, d) * 0.14 * T[0][2];
    ctx.strokeStyle = shade(r, 1.1);
    ctx.lineWidth = lw;
    ctx.beginPath();
    let a = mid(T[0], T[1]), b = mid(T[2], T[3]);
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    a = mid(T[1], T[2]); b = mid(T[3], T[0]);
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    // bow: two loops + knot, raised a little above the lid
    const [bx, by, bk] = proj(W, H, x, y, z0 + h + 6);
    const L = Math.min(w, d) * 0.22 * bk;
    ctx.fillStyle = shade(r, 1.15);
    ctx.strokeStyle = shade(r, 0.6);
    ctx.lineWidth = 2;
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(bx + sgn * L * 0.7 * c, by + sgn * L * 0.7 * s, L * 0.75, L * 0.42, rot, 0, 6.283);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = shade(r, 1.3);
    ctx.beginPath();
    ctx.arc(bx, by, L * 0.3, 0, 6.283);
    ctx.fill();
  }
  ctx.restore();
}

// Shaded ball, lit from the upper left. rgb = [r,g,b].
const sphereCache = new Map();
export function sphereSprite(rgb, size = 128, gloss = 0.6) {
  const key = rgb.join(',') + size + gloss;
  if (sphereCache.has(key)) return sphereCache.get(key);
  const c = makeCanvas(size, size), g = c.getContext('2d'), r = size / 2;
  const grd = g.createRadialGradient(r * 0.62, r * 0.55, r * 0.05, r, r, r);
  grd.addColorStop(0, shade(rgb, 1.25));
  grd.addColorStop(0.45, shade(rgb, 0.95));
  grd.addColorStop(0.85, shade(rgb, 0.55));
  grd.addColorStop(1, shade(rgb, 0.35));
  g.fillStyle = grd;
  g.beginPath();
  g.arc(r, r, r - 1, 0, 6.283);
  g.fill();
  if (gloss > 0) {
    const sp = g.createRadialGradient(r * 0.6, r * 0.52, 0, r * 0.6, r * 0.52, r * 0.35);
    sp.addColorStop(0, `rgba(255,255,255,${gloss})`);
    sp.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sp;
    g.fillRect(0, 0, size, size);
  }
  sphereCache.set(key, c);
  return c;
}

// Soft dark contact shadow sprite (draw stretched, offset down-right, away from the light).
let shadowSpr = null;
export function shadowSprite() {
  if (shadowSpr) return shadowSpr;
  const s = 64, c = makeCanvas(s, s), g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(0,0,0,0.6)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.3)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  return (shadowSpr = c);
}

// Rotated + tinted copies of sprites, cached.
const tintCache = new Map();
export function tinted(img, key, fn, w = img.width, h = img.height) {
  const k = key + w + 'x' + h;
  if (tintCache.has(k)) return tintCache.get(k);
  const c = makeCanvas(w, h), g = c.getContext('2d');
  fn(g, img, w, h);
  tintCache.set(k, c);
  return c;
}

// ------------------------------------------------------------------ Relief (lit height field)

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0, 1); }`;
const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D T0, T1;
uniform vec3 L; uniform vec2 size; uniform float t, sparkle, ambient, shadowK, hscale;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y);}
void main(){
  vec2 s = vec2(uv.x, 1. - uv.y);
  vec4 a = texture(T0, s); vec4 c = texture(T1, s);
  float h = a.b * hscale;
  vec2 nxy = a.rg * 2. - 1.;
  vec3 n = normalize(vec3(nxy, sqrt(max(0.02, 1. - dot(nxy, nxy)))));
  vec2 dir = normalize(L.xy); float rise = L.z / length(L.xy);
  float sh = 0.;
  float j0 = hash(s * size) * 0.9;
  for (int i = 1; i <= 20; i++) {
    float d = (float(i) + j0) * 9.;
    vec2 q = clamp(s + dir * d / size, vec2(0.), vec2(1.));
    float hh = texture(T0, q).b * hscale;
    sh = max(sh, clamp((hh - (h + d * rise)) / 26., 0., 1.) * (1. - float(i) / 26.));
  }
  float diff = max(dot(n, L), 0.);
  vec3 H = normalize(L + vec3(0., 0., 1.));
  float spec = pow(max(dot(n, H), 0.), 36.) * c.a;
  float ao = mix(0.72, 1., clamp(h / 14., 0., 1.));
  float lit = ambient + (1. - ambient) * diff * (1. - sh * 0.75);
  vec3 col = c.rgb * lit * ao + spec * (1. - sh) * 0.9;
  vec2 cell = floor(s * size / 3.);
  float tw = step(0.9965, hash(cell + floor(t * 5. + hash(cell) * 5.)));
  col += tw * sparkle * diff * (1. - sh) * smoothstep(1., 6., h);
  float cov = smoothstep(0.3, 4.5, h);
  float sa = sh * shadowK * (1. - cov);
  o = vec4(col * cov, cov + sa);
}`;

export class Relief {
  // W,H canvas size; cell = px per grid cell. opts: ambient, sparkle, shadow (cast-shadow strength 0..1), maxH.
  constructor(W, H, cell = 4, opts = {}) {
    this.W = W;
    this.H = H;
    this.cell = cell;
    this.gw = Math.ceil(W / cell);
    this.gh = Math.ceil(H / cell);
    const n = this.gw * this.gh;
    this.h = new Float32Array(n);
    this.col = new Uint8Array(n * 4); // albedo rgb + gloss
    this.t0 = new Uint8Array(n * 4); // normal xy, height, unused
    this.ambient = opts.ambient ?? 0.42;
    this.sparkle = opts.sparkle ?? 0;
    this.shadow = opts.shadow ?? 0.55;
    this.maxH = opts.maxH ?? 255;
    this.time = 0;
    this._dirty(0, 0, this.gw - 1, this.gh - 1);
    this.canvas = makeCanvas(W / 2, H / 2);
    this._initGL();
  }

  _initGL() {
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) { this.gl = null; this.img2d = null; return; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    try {
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      this.prog = p;
    } catch (e) { console.warn('Relief shader', e); this.gl = null; return; }
    this.gl = gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const mk = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.tex0 = mk();
    this.tex1 = mk();
    gl.useProgram(this.prog);
    this.u = {};
    for (const k of ['T0', 'T1', 'L', 'size', 't', 'sparkle', 'ambient', 'shadowK', 'hscale']) this.u[k] = gl.getUniformLocation(this.prog, k);
    gl.uniform1i(this.u.T0, 0);
    gl.uniform1i(this.u.T1, 1);
  }

  _dirty(x0, y0, x1, y1) {
    if (!this.dz) this.dz = [x0, y0, x1, y1];
    else { const d = this.dz; d[0] = Math.min(d[0], x0); d[1] = Math.min(d[1], y0); d[2] = Math.max(d[2], x1); d[3] = Math.max(d[3], y1); }
  }

  clear() {
    this.h.fill(0);
    this._dirty(0, 0, this.gw - 1, this.gh - 1);
  }

  heightAt(px, py) {
    const x = clamp(Math.floor(px / this.cell), 0, this.gw - 1), y = clamp(Math.floor(py / this.cell), 0, this.gh - 1);
    return this.h[y * this.gw + x];
  }

  // Visit grid cells within radius r (px) of (px, py): fn(index, d 0..1, gx, gy).
  each(px, py, r, fn) {
    const c = this.cell, gw = this.gw;
    const x0 = Math.max(0, Math.floor((px - r) / c)), x1 = Math.min(gw - 1, Math.ceil((px + r) / c));
    const y0 = Math.max(0, Math.floor((py - r) / c)), y1 = Math.min(this.gh - 1, Math.ceil((py + r) / c));
    if (x1 < x0 || y1 < y0) return;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot((x + 0.5) * c - px, (y + 0.5) * c - py) / r;
        if (d < 1) fn(y * gw + x, d, x, y);
      }
    }
    this._dirty(x0, y0, x1, y1);
  }

  setColour(i, rgb, k, gloss) {
    const j = i * 4, cl = this.col;
    cl[j] += (rgb[0] - cl[j]) * k;
    cl[j + 1] += (rgb[1] - cl[j + 1]) * k;
    cl[j + 2] += (rgb[2] - cl[j + 2]) * k;
    if (gloss != null) cl[j + 3] += (gloss * 255 - cl[j + 3]) * k;
  }

  // Soft brush: adds `amount` px of height (smooth falloff). rgb tints the albedo where material lands.
  add(px, py, r, amount, rgb = null, gloss = null) {
    const h = this.h, max = this.maxH;
    this.each(px, py, r, (i, d) => {
      const w = (1 - d * d) * (1 - d * d);
      h[i] = clamp(h[i] + amount * w, 0, max);
      if (rgb) this.setColour(i, rgb, clamp(w * 2.2, 0, 1), gloss);
    });
  }

  // Dome brush: raises the surface to at least a rounded cap of height `top` above `base`.
  dome(px, py, r, top, rgb, gloss = 0.5, base = null) {
    const h = this.h, max = this.maxH;
    const b0 = base ?? this.heightAt(px, py);
    this.each(px, py, r, (i, d) => {
      const z = b0 + top * Math.sqrt(1 - d * d);
      if (z > h[i]) { h[i] = Math.min(max, z); this.setColour(i, rgb, 1, gloss); }
    });
  }

  // Sand-pile relaxation: material above the talus slope (px height per px) slides to neighbours.
  slump(talus = 0.6, rate = 0.25, region = null) {
    const { gw, gh, h } = this, lim = talus * this.cell;
    const [x0, y0, x1, y1] = region || [0, 0, gw - 1, gh - 1];
    for (let y = Math.max(0, y0); y <= Math.min(gh - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(gw - 1, x1); x++) {
        const i = y * gw + x;
        if (x < gw - 1) { const d = h[i] - h[i + 1]; if (d > lim) { const m = (d - lim) * rate; h[i] -= m; h[i + 1] += m; } else if (-d > lim) { const m = (-d - lim) * rate; h[i] += m; h[i + 1] -= m; } }
        if (y < gh - 1) {
          let j = i + gw, d = h[i] - h[j];
          if (d > lim) { const m = (d - lim) * rate; h[i] -= m; h[j] += m; } else if (-d > lim) { const m = (-d - lim) * rate; h[i] += m; h[j] -= m; }
          const ld = lim * 1.414;
          if (x < gw - 1) { j = i + gw + 1; d = h[i] - h[j]; if (d > ld) { const m = (d - ld) * rate * 0.7; h[i] -= m; h[j] += m; } else if (-d > ld) { const m = (-d - ld) * rate * 0.7; h[i] += m; h[j] -= m; } }
          if (x > 0) { j = i + gw - 1; d = h[i] - h[j]; if (d > ld) { const m = (d - ld) * rate * 0.7; h[i] -= m; h[j] += m; } else if (-d > ld) { const m = (-d - ld) * rate * 0.7; h[i] += m; h[j] -= m; } }
        }
      }
    }
    this._dirty(Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(gw - 1, x1 + 1), Math.min(gh - 1, y1 + 1));
  }

  // Free the GL context when the scene goes away (browsers cap live WebGL contexts).
  dispose() {
    const ext = this.gl && this.gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    this.gl = null;
  }

  touchAll() { this._dirty(0, 0, this.gw - 1, this.gh - 1); }

  _bake() {
    const d = this.dz;
    if (!d) return false;
    this.dz = null;
    const { gw, gh, h, t0, cell } = this;
    const k = 1 / (2 * cell);
    const x0 = Math.max(0, d[0] - 1), x1 = Math.min(gw - 1, d[2] + 1), y0 = Math.max(0, d[1] - 1), y1 = Math.min(gh - 1, d[3] + 1);
    const hs = 255 / this.maxH;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * gw + x;
        const l = h[x > 0 ? i - 1 : i], r = h[x < gw - 1 ? i + 1 : i], u = h[y > 0 ? i - gw : i], dn = h[y < gh - 1 ? i + gw : i];
        const nx = (l - r) * k, ny = (u - dn) * k, inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const j = i * 4;
        t0[j] = (nx * inv * 0.5 + 0.5) * 255;
        t0[j + 1] = (ny * inv * 0.5 + 0.5) * 255;
        t0[j + 2] = Math.min(255, h[i] * hs);
        t0[j + 3] = 255;
      }
    }
    return true;
  }

  render(ctx, dt = 1 / 60) {
    this.time += dt;
    const changed = this._bake();
    if (!this.gl) return this._render2d(ctx, changed);
    const gl = this.gl;
    if (changed) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.gw, this.gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.t0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.tex1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.gw, this.gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.col);
    }
    if (changed || this.sparkle > 0) {
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.tex1);
      gl.uniform3f(this.u.L, LIGHT[0], LIGHT[1], LIGHT[2]);
      gl.uniform2f(this.u.size, this.W, this.H);
      gl.uniform1f(this.u.t, this.time);
      gl.uniform1f(this.u.sparkle, this.sparkle);
      gl.uniform1f(this.u.ambient, this.ambient);
      gl.uniform1f(this.u.shadowK, this.shadow);
      gl.uniform1f(this.u.hscale, this.maxH);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    ctx.drawImage(this.canvas, 0, 0, this.W, this.H);
  }

  // Fallback without WebGL2: simple diffuse shading at grid resolution.
  _render2d(ctx, changed) {
    if (!this.c2) { this.c2 = makeCanvas(this.gw, this.gh); this.g2 = this.c2.getContext('2d'); this.id2 = this.g2.createImageData(this.gw, this.gh); }
    if (changed) {
      const o = this.id2.data, { t0, col, h } = this;
      for (let i = 0; i < h.length; i++) {
        const j = i * 4, nx = t0[j] / 127.5 - 1, ny = t0[j + 1] / 127.5 - 1, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const lit = this.ambient + (1 - this.ambient) * Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
        o[j] = col[j] * lit; o[j + 1] = col[j + 1] * lit; o[j + 2] = col[j + 2] * lit;
        o[j + 3] = clamp((h[i] - 0.4) / 1.8, 0, 1) * 255;
      }
      this.g2.putImageData(this.id2, 0, 0);
    }
    ctx.drawImage(this.c2, 0, 0, this.W, this.H);
  }
}
