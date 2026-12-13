// Shared visual effects: sparkle bursts, shockwave rings, falling snow, soft sprites.

export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// Music mode groove, updated by the app every frame (on=false when music mode is off).
// Scenes and shared helpers read it so characters bob, lights chase and curtains sway with the beat.
export const groove = { on: false, bass: 0, phase: 0, count: 0, level: 0 };
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Pre-rendered radial glow sprite, cached per colour.
const spriteCache = new Map();
export function glowSprite(color = '255,255,255', size = 64) {
  const key = color + size;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, `rgba(${color},1)`);
  grd.addColorStop(0.25, `rgba(${color},0.6)`);
  grd.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  spriteCache.set(key, c);
  return c;
}

// Value noise (smooth random field), handy for procedural textures.
export function makeNoise(seed = 1) {
  const perm = new Uint8Array(512);
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const vals = Float32Array.from({ length: 256 }, () => rnd());
  const fade = (t) => t * t * (3 - 2 * t);
  const n2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const a = vals[perm[(xi & 255) + perm[yi & 255]]];
    const b = vals[perm[((xi + 1) & 255) + perm[yi & 255]]];
    const c = vals[perm[(xi & 255) + perm[(yi + 1) & 255]]];
    const d = vals[perm[((xi + 1) & 255) + perm[(yi + 1) & 255]]];
    const u = fade(xf), v = fade(yf);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  };
  // Fractal sum, roughly 0..1
  return (x, y, octaves = 4) => {
    let amp = 0.5, freq = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += n2(x * freq, y * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  };
}

// --------------------------------------------------------------------------- Sparkles

export class Sparkles {
  constructor() {
    this.parts = [];
    this.rings = [];
  }

  burst(x, y, { count = 40, color = '200,230,255', speed = 260, life = 1.2, size = 18, gravity = 0 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * rand(0.6, 1), max: life, size: size * rand(0.5, 1.2), color, gravity });
    }
  }

  ring(x, y, { color = '200,235,255', radius = 260, life = 0.9, width = 10 } = {}) {
    this.rings.push({ x, y, t: 0, life, radius, color, width });
  }

  update(dt) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.vx *= 1 - 2.2 * dt;
      p.vy *= 1 - 2.2 * dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      if (r.t >= r.life) this.rings.splice(i, 1);
    }
  }

  render(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const k = Math.min(1, Math.max(0, r.t / r.life));
      const e = 1 - Math.pow(1 - k, 3);
      ctx.strokeStyle = `rgba(${r.color},${(1 - k) * 0.8})`;
      ctx.lineWidth = r.width * (1 - k * 0.7);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius * e, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of this.parts) {
      const k = p.life / p.max;
      const s = p.size * (0.4 + k * 0.6);
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.drawImage(glowSprite(p.color), p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.restore();
  }
}

// --------------------------------------------------------------------------- Snowfall
// Seen from above, falling snow is flakes that start big (close to you) and shrink as they
// drift down to the table, then land. onLand(x, y) lets a scene add the flake to its snow.

export class Snowfall {
  constructor(W, H, count = 220) {
    this.W = W;
    this.H = H;
    this.wind = { x: 18, y: 6 };
    this.flakes = Array.from({ length: count }, () => this._spawn(Math.random()));
  }

  _spawn(z = 1) {
    return { x: Math.random() * this.W, y: Math.random() * this.H, z, speed: rand(0.12, 0.25), wob: Math.random() * 6.28, vx: 0, vy: 0 };
  }

  update(dt, t, repel, onLand) {
    for (const f of this.flakes) {
      f.z -= f.speed * dt;
      f.wob += dt * 1.7;
      let vx = this.wind.x + Math.sin(f.wob) * 14;
      let vy = this.wind.y + Math.cos(f.wob * 0.8) * 10;
      if (repel) {
        for (const r of repel) {
          const dx = f.x - r.x, dy = f.y - r.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < r.r * r.r && d2 > 1) {
            const d = Math.sqrt(d2);
            const push = (1 - d / r.r) * 900;
            f.vx += (dx / d) * push * dt;
            f.vy += (dy / d) * push * dt;
          }
        }
      }
      f.vx *= 1 - 3 * dt;
      f.vy *= 1 - 3 * dt;
      f.x += (vx + f.vx) * dt * (0.5 + f.z);
      f.y += (vy + f.vy) * dt * (0.5 + f.z);
      if (f.z <= 0) {
        if (onLand) onLand(f.x, f.y);
        Object.assign(f, this._spawn(1));
      }
      if (f.x < -20) f.x += this.W + 40;
      if (f.x > this.W + 20) f.x -= this.W + 40;
      if (f.y < -20) f.y += this.H + 40;
      if (f.y > this.H + 20) f.y -= this.H + 40;
    }
  }

  render(ctx, alpha = 1) {
    const spr = glowSprite('255,255,255');
    ctx.save();
    for (const f of this.flakes) {
      const s = 4 + f.z * 22;
      ctx.globalAlpha = alpha * (0.35 + 0.65 * Math.min(1, (1 - f.z) * 3)) * (0.5 + f.z * 0.5);
      ctx.drawImage(spr, f.x - s / 2, f.y - s / 2, s, s);
    }
    ctx.restore();
  }
}

// --------------------------------------------------------------------------- Text & images

// People stand on BOTH long sides of the island, so important text is drawn twice:
// once upright near the bottom edge and once upside-down near the top edge.
// (cx, cy) is the centre; `gap` is how far each copy sits from the centre line.
export function textBothSides(ctx, text, cx, cy, gap, { font = 'bold 64px system-ui, sans-serif', color = '#fff', glow = null, align = 'center' } = {}) {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 24; }
  ctx.fillText(text, cx, cy + gap);
  ctx.translate(cx, cy - gap);
  ctx.rotate(Math.PI);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

// Load an image from web/assets/. Returns an <img>; check img.ready before drawing.
const imageCache = new Map();
export function loadImage(name) {
  if (imageCache.has(name)) return imageCache.get(name);
  const img = new Image();
  img.ready = false;
  img.onload = () => { img.ready = true; };
  img.src = new URL(`../assets/${name}`, import.meta.url).href;
  imageCache.set(name, img);
  return img;
}
