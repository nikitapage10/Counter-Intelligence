// Shared helpers for the party games (partycards.js, spinner.js, dice.js):
// debounced touch buttons, a no-repeat shuffle deck, text wrapping, multi-line text readable
// from both long sides, a wintry pre-rendered backdrop, and an ornate snowflake drawer.

import { rand, clamp } from '../fx.js';

export const ICE = '150,215,255';
export const GOLD = '255,205,110';

// ------------------------------------------------------------------------------ PressTarget
// One press = one action. A press fires when a touch blob appears inside the target while the
// target was empty the frame before (so a held hand never re-fires), and never within
// `cooldown` seconds of the previous press. Set `enabled = false` to swallow presses (e.g.
// during animations) - the held state is still tracked, so a hand left resting on the target
// does not fire the moment it is re-enabled.
export class PressTarget {
  constructor(hit, cooldown = 0.6) {
    this.hit = hit; // (px, py) => bool, in canvas px
    this.cooldown = cooldown;
    this.timer = 0;
    this.held = false;
    this.enabled = true;
    this.hot = 0; // 0..1 hover/touch highlight for drawing
    this.where = null; // canvas px of the touch that is inside, if any
    this.heldTime = 0;
  }

  update(dt, field, W, H) {
    this.timer = Math.max(0, this.timer - dt);
    let inside = null;
    for (const t of field.touches) {
      const x = t.x * W, y = t.y * H;
      if (this.hit(x, y)) { inside = { x, y }; break; }
    }
    let hover = !!inside;
    if (!hover) for (const t of field.hovers) if (this.hit(t.x * W, t.y * H)) { hover = true; break; }
    this.hot += ((inside ? 1 : hover ? 0.5 : 0) - this.hot) * Math.min(1, dt * 10);
    const pressed = !!inside && !this.held && this.timer <= 0 && this.enabled;
    this.held = !!inside;
    this.heldTime = inside ? this.heldTime + dt : 0;
    this.where = inside;
    if (pressed) this.timer = this.cooldown;
    return pressed;
  }
}

export const circleHit = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
export const rectHit = (x0, y0, w, h) => (x, y) => x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h;

// ------------------------------------------------------------------------------------ Deck
// Shuffle bag: every item comes out once before anything repeats (and never twice in a row).
export class Deck {
  constructor(items) { this.items = items; this.pile = []; this.last = null; }
  draw() {
    if (!this.pile.length) {
      this.pile = this.items.slice();
      for (let i = this.pile.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.pile[i], this.pile[j]] = [this.pile[j], this.pile[i]];
      }
      if (this.pile.length > 1 && this.pile[this.pile.length - 1] === this.last) this.pile.unshift(this.pile.pop());
    }
    return (this.last = this.pile.pop());
  }
  get remaining() { return this.pile.length; }
}

// ------------------------------------------------------------------------------------ text

export function wrapText(ctx, text, maxW) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

// Fit text into a box: tries font sizes from `max` down until the wrapped block fits.
export function fitText(ctx, text, maxW, maxH, { max = 64, min = 28, weight = 'bold', family = 'system-ui, sans-serif', lh = 1.18 } = {}) {
  for (let s = max; s >= min; s -= 2) {
    ctx.font = `${weight} ${s}px ${family}`;
    const lines = wrapText(ctx, text, maxW);
    if (lines.length * s * lh <= maxH && lines.every((l) => ctx.measureText(l).width <= maxW)) return { lines, size: s, font: ctx.font, lh: s * lh };
  }
  ctx.font = `${weight} ${min}px ${family}`;
  return { lines: wrapText(ctx, text, maxW), size: min, font: ctx.font, lh: min * lh };
}

// Draw a block of lines centred on (0,0) in the current transform.
export function drawLines(ctx, lines, lh, { font, color = '#fff', glow = null, blur = 20 } = {}) {
  ctx.save();
  if (font) ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = blur; }
  const y0 = -((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, 0, y0 + i * lh));
  ctx.restore();
}

// Calls draw(ctx) twice: once upright centred at (cx, cy+gap), once rotated 180 deg at (cx, cy-gap).
export function bothSides(ctx, cx, cy, gap, draw) {
  ctx.save();
  ctx.translate(cx, cy + gap);
  draw(ctx);
  ctx.restore();
  ctx.save();
  ctx.translate(cx, cy - gap);
  ctx.rotate(Math.PI);
  draw(ctx);
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const easeOutBack = (t) => { const c = 1.7; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
export const easeOutCubic = (t) => 1 - (1 - t) ** 3;
export const easeInCubic = (t) => t * t * t;

// ------------------------------------------------------------------------------ snowflakes

// Ornate six-armed snowflake centred at (0,0), radius r, stroked with the current style.
export function snowflakePath(ctx, r, detail = 1) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const P = (u, v) => [u * c - v * s, u * s + v * c];
    const line = (u0, v0, u1, v1) => { const p = P(u0, v0), q = P(u1, v1); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); };
    line(0, 0, r, 0);
    const branches = detail > 0.5 ? [[0.32, 0.26], [0.55, 0.22], [0.76, 0.14]] : [[0.45, 0.25], [0.72, 0.15]];
    for (const [p, l] of branches) {
      line(r * p, 0, r * (p + l * 0.8), r * l);
      line(r * p, 0, r * (p + l * 0.8), -r * l);
    }
  }
}

// --------------------------------------------------------------------------- backgrounds

// Dark wintry backdrop: deep blue radial gradient, faint stars, scattered pale snowflakes,
// and a double gold/ice frame around the edge. Returns an offscreen canvas.
export function makeWinterBackdrop(W, H, { hue = 'blue', flakes = 26 } = {}) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.62);
  if (hue === 'green') { grd.addColorStop(0, '#0f3a33'); grd.addColorStop(1, '#030d12'); }
  else if (hue === 'purple') { grd.addColorStop(0, '#24184a'); grd.addColorStop(1, '#05040f'); }
  else { grd.addColorStop(0, '#132c55'); grd.addColorStop(1, '#040a19'); }
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  for (let k = 0; k < 220; k++) {
    g.fillStyle = `rgba(210,230,255,${rand(0.1, 0.5)})`;
    g.beginPath();
    g.arc(Math.random() * W, Math.random() * H, rand(0.8, 2.4), 0, 6.28);
    g.fill();
  }
  g.lineCap = 'round';
  for (let k = 0; k < flakes; k++) {
    const r = rand(18, 60);
    g.save();
    g.translate(Math.random() * W, Math.random() * H);
    g.rotate(Math.random() * 6.28);
    g.strokeStyle = `rgba(${ICE},${rand(0.05, 0.13)})`;
    g.lineWidth = r * 0.07;
    snowflakePath(g, r, 0);
    g.stroke();
    g.restore();
  }
  // frame
  g.save();
  g.shadowColor = `rgba(${GOLD},0.8)`;
  g.shadowBlur = 18;
  g.strokeStyle = `rgba(${GOLD},0.75)`;
  g.lineWidth = 5;
  roundRect(g, 22, 22, W - 44, H - 44, 30);
  g.stroke();
  g.shadowColor = `rgba(${ICE},0.8)`;
  g.strokeStyle = `rgba(${ICE},0.45)`;
  g.lineWidth = 2;
  roundRect(g, 38, 38, W - 76, H - 76, 22);
  g.stroke();
  g.restore();
  // corner snowflakes
  for (const [x, y] of [[70, 70], [W - 70, 70], [70, H - 70], [W - 70, H - 70]]) {
    g.save();
    g.translate(x, y);
    g.strokeStyle = `rgba(${GOLD},0.9)`;
    g.shadowColor = `rgba(${GOLD},0.9)`;
    g.shadowBlur = 12;
    g.lineWidth = 3;
    snowflakePath(g, 30, 0);
    g.stroke();
    g.restore();
  }
  return c;
}

// Gentle drifting sparkle motes for ambient life (cheap).
export class Motes {
  constructor(W, H, n = 60) {
    this.W = W; this.H = H;
    this.m = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: rand(-8, 8), vy: rand(-8, 8), ph: Math.random() * 6.28, s: rand(6, 16), gold: Math.random() < 0.3 }));
  }
  update(dt) {
    for (const p of this.m) {
      p.x = (p.x + p.vx * dt + this.W) % this.W;
      p.y = (p.y + p.vy * dt + this.H) % this.H;
      p.ph += dt * 2;
    }
  }
  render(ctx, spriteIce, spriteGold, alpha = 1) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.m) {
      ctx.globalAlpha = alpha * clamp(0.25 + 0.35 * Math.sin(p.ph), 0, 1);
      ctx.drawImage(p.gold ? spriteGold : spriteIce, p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    ctx.restore();
  }
}
