// Shared helpers for the party GAMES (hockey, flakes, flipcup):
// team colours, debounced touch buttons, glowing button drawing, confetti, racing lights and timers.
// Two-team games split the island into a LEFT half and a RIGHT half (teams stand around their end).

import { glowSprite, textBothSides, clamp, rand } from '../fx.js';
import { hoverHalo, easeHover } from './arcade-common.js';
export { shade } from './cards-common.js'; // soft dark halo for UI on photo backdrops
export { hoverHalo, hoverFrame, aimLine, hoverReticle, easeHover } from './arcade-common.js'; // two-state (hover / touch) feedback

export const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';
export const TEAMS = [
  { name: 'LEFT', rgb: '255,70,95', hex: '#ff465f' },
  { name: 'RIGHT', rgb: '60,235,140', hex: '#3ceb8c' },
];

export const font = (px, weight = 900) => `${weight} ${Math.round(px)}px ${FONT}`;
export const fmtTime = (s) => {
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
};

// Touch blobs in canvas pixels.
export function touchesPx(field, W, H) {
  return field.touches.map((t) => ({ x: t.x * W, y: t.y * H, area: t.area }));
}

// A round touch target. A press is "a touch blob inside the target" that only counts when the
// target has been released for `rearm` seconds AND `cooldown` seconds have passed since the last
// press - so one slap is one action even with flickery Kinect blobs.
export class TouchButton {
  constructor(x, y, r, { cooldown = 0.6, rearm = 0.12, pad = 25 } = {}) {
    Object.assign(this, { x, y, r, cooldown, rearm, pad });
    this.since = 99; // time since last press
    this.free = 99; // time since nothing touched it
    this.hot = 0; // 0..1 smoothed "a hand is near / on it"
    this.hov = 0; // 0..1 hovering above it without touching (pre-glow)
    this.flash = 0; // 1 right after a press, decays
    this.enabled = true;
  }

  update(dt, field, W, H) {
    this.since += dt;
    this.flash = Math.max(0, this.flash - dt * 2.2);
    const rr = (this.r + this.pad) ** 2;
    const inside = (b) => (b.x * W - this.x) ** 2 + (b.y * H - this.y) ** 2 < rr;
    const touched = field.touches.some(inside);
    const near = touched || field.hovers.some(inside);
    this.hot += ((near ? 1 : 0) - this.hot) * Math.min(1, dt * 10);
    this.hov = easeHover(this.hov, near && !touched && this.enabled, dt);
    let pressed = false;
    if (touched) {
      if (this.enabled && this.free >= this.rearm && this.since >= this.cooldown) {
        pressed = true;
        this.since = 0;
        this.flash = 1;
      }
      this.free = 0;
    } else this.free += dt;
    return pressed;
  }
}

// Glowing round button with its label readable from both long sides.
export function drawButton(ctx, b, label, { rgb = '255,255,255', t = 0, size = 0.3, sub = null, alpha = 1, icon = false } = {}) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 3);
  const hov = b.hov || 0;
  const r = b.r * (1 + b.flash * 0.08 + b.hot * 0.04 + hov * 0.05);
  if (hov > 0.02) hoverHalo(ctx, b.x, b.y, r, hov * alpha, { rgb, t });
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'lighter';
  const g = r * (3.2 + pulse * 0.4 + b.flash * 1.5);
  ctx.globalAlpha = alpha * (0.35 + 0.25 * b.hot + 0.5 * b.flash);
  ctx.drawImage(glowSprite(rgb, 128), b.x - g / 2, b.y - g / 2, g, g);
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'source-over';
  const grd = ctx.createRadialGradient(b.x, b.y, r * 0.2, b.x, b.y, r);
  grd.addColorStop(0, `rgba(${rgb},${0.35 + b.flash * 0.5})`);
  grd.addColorStop(1, `rgba(${rgb},${0.12 + b.hot * 0.15})`);
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = `rgba(${rgb},${0.85 + 0.15 * pulse})`;
  ctx.shadowColor = `rgb(${rgb})`;
  ctx.shadowBlur = 25;
  ctx.stroke();
  // rotating dashed outer ring
  ctx.shadowBlur = 0;
  ctx.setLineDash([18, 16]);
  ctx.lineDashOffset = -t * 40;
  ctx.lineWidth = 4;
  ctx.strokeStyle = `rgba(${rgb},0.6)`;
  ctx.beginPath();
  ctx.arc(b.x, b.y, r + 16, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  if (icon) {
    textBothSides(ctx, label, b.x, b.y, 0, { font: font(r * 1.3), color: '#fff', glow: `rgb(${rgb})` });
  } else if (sub) {
    textBothSides(ctx, label, b.x, b.y, r * 0.3, { font: font(r * size), color: '#fff', glow: `rgb(${rgb})` });
  } else {
    textBothSides(ctx, label, b.x, b.y, r * 0.28, { font: font(r * size), color: '#fff', glow: `rgb(${rgb})` });
  }
}

// Detects "someone touched the table anywhere" (fresh touch after none, plus a cooldown).
export class TapAnywhere {
  constructor(cooldown = 0.5) { this.cooldown = cooldown; this.free = 0; this.since = 0; }
  update(dt, field) {
    this.since += dt;
    if (field.touches.length) {
      const ok = this.free > 0.12 && this.since > this.cooldown;
      this.free = 0;
      if (ok) { this.since = 0; return true; }
    } else this.free += dt;
    return false;
  }
}

// Top-down confetti: bursts out, flutters, settles on the table and fades.
const CONFETTI = ['255,70,95', '60,235,140', '255,215,80', '120,190,255', '255,255,255', '255,130,220'];
export class Confetti {
  constructor() { this.p = []; }
  burst(x, y, n = 160, speed = 900, colors = CONFETTI) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * rand(0.2, 1);
      this.p.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: rand(0, 6.28), vr: rand(-12, 12), z: rand(0.6, 1.4),
        w: rand(10, 20), h: rand(5, 10), c: colors[(Math.random() * colors.length) | 0], life: rand(3, 5), ph: rand(0, 6.28) });
    }
    if (this.p.length > 1500) this.p.splice(0, this.p.length - 1500);
  }
  update(dt) {
    for (let i = this.p.length - 1; i >= 0; i--) {
      const q = this.p[i];
      q.life -= dt;
      if (q.life <= 0) { this.p.splice(i, 1); continue; }
      const drag = Math.exp(-2.4 * dt);
      q.vx *= drag; q.vy *= drag;
      q.x += q.vx * dt; q.y += q.vy * dt;
      q.vr *= Math.exp(-0.8 * dt);
      q.rot += q.vr * dt;
      q.ph += dt * 9;
    }
  }
  render(ctx) {
    ctx.save();
    for (const q of this.p) {
      ctx.globalAlpha = clamp(q.life, 0, 1);
      ctx.fillStyle = `rgb(${q.c})`;
      ctx.setTransform(1, 0, 0, 1, q.x, q.y);
      ctx.rotate(q.rot);
      const s = q.z * (0.3 + 0.7 * Math.abs(Math.cos(q.ph)));
      ctx.fillRect(-q.w / 2, (-q.h / 2) * s, q.w, q.h * s);
    }
    ctx.restore();
  }
}

// Countdown timer ring with the seconds readable from both sides.
export function drawTimerRing(ctx, x, y, r, frac, label, { rgb = '160,220,255', warn = false, t = 0 } = {}) {
  const col = warn ? `255,${Math.round(90 + 60 * Math.sin(t * 12))},90` : rgb;
  ctx.save();
  ctx.fillStyle = 'rgba(0,8,20,0.75)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.stroke();
  ctx.strokeStyle = `rgb(${col})`;
  ctx.shadowColor = `rgb(${col})`;
  ctx.shadowBlur = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(frac, 0, 1));
  ctx.stroke();
  ctx.restore();
  textBothSides(ctx, label, x, y, r * 0.4, { font: font(r * 0.52), color: '#fff', glow: `rgb(${col})` });
}

// Formula-1 style starting lights: `lit` red lights on (0..n), or all green when `go`.
export function drawRaceLights(ctx, cx, cy, n, lit, go, t = 0) {
  const gap = 150, r = 52;
  const w = (n - 1) * gap;
  ctx.save();
  ctx.fillStyle = 'rgba(10,12,18,0.92)';
  roundRect(ctx, cx - w / 2 - 95, cy - 90, w + 190, 180, 40);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    const x = cx - w / 2 + i * gap;
    const on = go || i < lit;
    const rgb = go ? '60,255,120' : '255,40,40';
    if (on) {
      ctx.globalCompositeOperation = 'lighter';
      const g = 330 + (go ? 60 * Math.sin(t * 20) : 0);
      ctx.drawImage(glowSprite(rgb, 128), x - g / 2, cy - g / 2, g, g);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.fillStyle = on ? `rgb(${rgb})` : 'rgba(70,70,80,0.9)';
    ctx.beginPath();
    ctx.arc(x, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (on) {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.arc(x - r * 0.25, cy - r * 0.25, r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }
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

// Big pop-in text (e.g. "3", "GO!", "GOAL!") on both sides; k = 0..1 progress through its life.
export function popText(ctx, text, x, y, gap, k, px, { color = '#fff', glow = '#fff' } = {}) {
  const s = k < 0.15 ? 0.4 + (k / 0.15) * 0.75 : 1.15 - Math.min(0.15, (k - 0.15) * 0.5);
  const a = k > 0.8 ? (1 - k) / 0.2 : 1;
  ctx.save();
  ctx.globalAlpha = clamp(a, 0, 1);
  ctx.translate(x, y);
  ctx.scale(s, s);
  textBothSides(ctx, text, 0, 0, gap / s, { font: font(px), color, glow });
  ctx.restore();
}

// Dim vignette for overlays.
export function dim(ctx, W, H, a) {
  ctx.fillStyle = `rgba(0,4,12,${a})`;
  ctx.fillRect(0, 0, W, H);
}
