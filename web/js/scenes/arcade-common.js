// Shared helpers for Cup Curling, Reaction Slam and Hot Potato:
// text and buttons that face ONE player position (a long side or an end of the island),
// round touch buttons drawn in that orientation, hold-to-confirm pads, and screen shake.
//
// Orientation: `rot` is the rotation that makes text upright for a reader standing at that edge.
//   bottom 0 · top PI · left end PI/2 · right end -PI/2
// In the rotated frame +x is the reader's right and +y points toward the reader.

import { glowSprite, clamp } from '../fx.js';

export const ROT = { bottom: 0, top: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };
export const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';
export const font = (px, weight = 900) => `${weight} ${Math.round(px)}px ${FONT}`;

// Draw fn(ctx) in a frame centred on (x, y) facing a reader with rotation `rot`.
export function face(ctx, x, y, rot, fn) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  fn(ctx);
  ctx.restore();
}

// Local (lx, ly) in a frame at (x, y) with rotation rot -> canvas px.
export function toCanvas(x, y, rot, lx, ly) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [x + lx * c - ly * s, y + lx * s + ly * c];
}

// Text with a dark outline (reads on any photo) and an optional coloured glow.
export function label(ctx, text, x, y, { size = 40, weight = 900, color = '#fff', glow = null, align = 'center', outline = 0.16, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = font(size, weight);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (outline > 0) {
    ctx.lineWidth = Math.max(4, size * outline);
    ctx.strokeStyle = 'rgba(0,0,0,0.78)';
    ctx.strokeText(text, x, y);
  }
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = Math.min(26, size * 0.45); }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// Same text facing several readers: list of [x, y, rot].
export function labelAt(ctx, text, spots, opts) {
  for (const [x, y, rot] of spots) face(ctx, x, y, rot, (g) => label(g, text, 0, 0, opts));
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

// Dark glassy panel (local frame), with an optional coloured rim.
export function panel(ctx, x, y, w, h, { rgb = '160,210,255', alpha = 0.78, r = 26, rim = 0.55 } = {}) {
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = `rgba(4,8,18,${alpha})`;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = `rgba(${rgb},${rim})`;
  ctx.stroke();
  ctx.restore();
}

// --------------------------------------------------------------------------- touch buttons
// A round on-table button. Press = a touch blob enters it after it was empty (plus a cooldown),
// so a hand resting on it never repeats. `hold` > 0 makes it a hold-to-confirm button instead.
export class Btn {
  constructor(x, y, r, { cooldown = 0.6, hold = 0 } = {}) {
    Object.assign(this, { x, y, r, cooldown, hold });
    this.held = false;
    this.cool = 0;
    this.hot = 0;
    this.flash = 0;
    this.holdT = 0;
    this.enabled = true;
  }

  at(x, y) { this.x = x; this.y = y; return this; }

  update(dt, field, W, H) {
    this.cool -= dt;
    this.flash = Math.max(0, this.flash - dt * 2.5);
    const rr = (this.r + 22) ** 2;
    const inside = (b) => (b.x * W - this.x) ** 2 + (b.y * H - this.y) ** 2 < rr;
    const touched = field.touches.some(inside);
    const near = touched || field.hovers.some(inside);
    this.hot += ((touched ? 1 : near ? 0.5 : 0) - this.hot) * Math.min(1, dt * 10);
    let pressed = false;
    if (this.hold > 0) {
      this.holdT = touched && this.enabled ? this.holdT + dt : Math.max(0, this.holdT - dt * 3);
      if (this.holdT >= this.hold && this.cool <= 0) { pressed = true; this.holdT = 0; this.cool = this.cooldown + 0.6; this.flash = 1; }
    } else if (touched && !this.held && this.cool <= 0 && this.enabled) {
      pressed = true;
      this.cool = this.cooldown;
      this.flash = 1;
    }
    this.held = touched;
    return pressed;
  }
}

// Draw a Btn facing `rot`. lines: one or two short strings.
export function drawBtn(ctx, b, lines, { rgb = '255,215,90', rot = 0, t = 0, size = 0.3, alpha = 1 } = {}) {
  if (typeof lines === 'string') lines = [lines];
  const pulse = 0.5 + 0.5 * Math.sin(t * 3 + b.x * 0.01);
  const r = b.r * (1 + b.flash * 0.1 + b.hot * 0.05);
  ctx.save();
  ctx.globalAlpha = alpha;
  // glow
  ctx.globalCompositeOperation = 'lighter';
  const g = r * (3 + pulse * 0.3 + b.flash * 1.4);
  ctx.globalAlpha = alpha * (0.3 + 0.25 * b.hot + 0.5 * b.flash);
  ctx.drawImage(glowSprite(rgb, 128), b.x - g / 2, b.y - g / 2, g, g);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alpha;
  // body
  ctx.fillStyle = 'rgba(4,8,18,0.82)';
  ctx.beginPath();
  ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(${rgb},${0.18 + 0.2 * b.hot + 0.5 * b.flash})`;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = `rgba(${rgb},${0.8 + 0.2 * pulse})`;
  ctx.stroke();
  // hold progress / dashed ring
  if (b.hold > 0 && b.holdT > 0) {
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(b.x, b.y, r + 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(b.holdT / b.hold, 0, 1));
    ctx.stroke();
  } else {
    ctx.setLineDash([16, 14]);
    ctx.lineDashOffset = -t * 36;
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(${rgb},0.55)`;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r + 13, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  face(ctx, b.x, b.y, rot, (c) => {
    const px = b.r * size;
    const lh = px * 1.08;
    lines.forEach((l, i) => label(c, l, 0, (i - (lines.length - 1) / 2) * lh, { size: px, color: '#fff', glow: `rgb(${rgb})`, alpha, outline: 0.12 }));
  });
}

// --------------------------------------------------------------------------- shake
// Screen shake for the 2D layer: call kick(amount px), then apply(ctx) at the start of render.
export class Shake {
  constructor() { this.a = 0; this.x = 0; this.y = 0; }
  kick(px) { this.a = Math.max(this.a, px); }
  update(dt) {
    this.a *= Math.exp(-dt * 6);
    if (this.a < 0.3) this.a = 0;
    this.x = (Math.random() * 2 - 1) * this.a;
    this.y = (Math.random() * 2 - 1) * this.a;
  }
  apply(ctx) { if (this.a) ctx.translate(this.x, this.y); }
}

// Music helper: 0..1 "bump" that peaks on each beat (0 when music is off).
export function beatBump(music) {
  if (!music) return 0;
  return Math.pow(1 - (music.phase || 0), 3) * (0.5 + 0.5 * (music.bass || 0));
}
