// Shared look for the on-table chrome: menus, pills, banners, toasts and QR cards.
// One font stack, one palette, one radius scale, and cached shadow/glow sprites (no per-frame
// shadowBlur), so everything drawn over the scenes looks like it belongs to the same app.
//
//   import { UI, font, glassPanel, chip, banner, pillBox, spring } from './ui-style.js';
//   glassPanel(ctx, x, y, w, h, { r: UI.r.lg })               dark glass card with a gold hairline
//   chip(ctx, x, y, w, h, { label, icon, state, press, hover })  a pill button (idle / hover / on / accent / pressed)
//   banner(ctx, cx, cy, text, { tone: 'gold' | 'warn' })      a centred message pill sized to its text
//   pressScale(t), openSpring(t), easeOut(k)                   motion curves for presses and panels
//
// Everything here draws in whatever transform the caller set up (rotated copies for the far side etc).

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const font = (size, weight = 700) => `${weight} ${Math.round(size)}px ${FONT}`;

// Palette. RGB triplets (for rgba() with any alpha) plus ready-made colours.
export const UI = {
  gold: '245,200,75',          // the accent
  goldHi: '255,228,150',       // highlights / sparkles
  goldDeep: '214,160,40',
  champagne: '247,231,198',
  white: '255,252,244',
  ink: '#1a1306',              // text on gold
  pink: '255,128,170',         // warnings
  green: '140,236,170',
  glass: '11,10,18',           // panel fill (near-black, a touch of navy)
  glassTop: '24,22,34',
  text: '#fbf6ea',
  textDim: 'rgba(247,231,198,0.62)',
  textFaint: 'rgba(247,231,198,0.42)',
  r: { xs: 8, sm: 14, md: 20, lg: 30, xl: 40 },   // corner radius scale
};

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOut = (k) => 1 - (1 - clamp01(k)) ** 3;
export const easeInOut = (k) => { k = clamp01(k); return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; };
export const easeOutBack = (k, s = 1.7) => { k = clamp01(k) - 1; return 1 + (s + 1) * k * k * k + s * k * k; };
// Damped spring from 0 to 1 with a small overshoot (about 6 %), settled after ~0.45 s.
export const openSpring = (t) => (t <= 0 ? 0 : 1 - Math.exp(-t * 11) * Math.cos(t * 15));
// Button press: a quick squash to ~0.9, then a spring back past 1 and settle (t = seconds since the press).
export const pressScale = (t, depth = 0.1) => (t < 0 || t > 0.6 ? 1 : 1 - depth * Math.exp(-t * 9) * Math.cos(t * 24));

export function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
}

// ------------------------------------------------------------------ cached soft shadow / glow
// A blurred rounded square, drawn once, then stretched as a 9-slice to any size.
const softCache = new Map();
function softSprite(color, r, blur) {
  const key = color + '|' + r + '|' + blur;
  let s = softCache.get(key);
  if (s) return s;
  const c = r + blur * 2, size = c * 2 + 4, off = 4000;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  g.shadowColor = `rgba(${color},1)`;
  g.shadowBlur = blur;
  g.shadowOffsetX = off;
  g.fillStyle = '#000';
  g.beginPath();
  g.roundRect(blur * 2 - off, blur * 2, size - blur * 4, size - blur * 4, r);
  g.fill();
  s = { cv, c, pad: blur * 2 };
  softCache.set(key, s);
  return s;
}

// Draw the soft shape around (x, y, w, h). alpha scales the whole thing.
export function soft(ctx, x, y, w, h, { color = '0,0,0', r = 20, blur = 18, alpha = 0.5, dy = 0, spread = 0 } = {}) {
  if (alpha <= 0.003) return;
  r = Math.round(Math.max(2, Math.min(r, w / 2, h / 2)));
  const s = softSprite(color, r, blur), c = s.c, p = s.pad, src = s.cv.width;
  x -= p + spread; y -= p + spread - dy; w += 2 * (p + spread); h += 2 * (p + spread);
  const mw = w - 2 * c, mh = h - 2 * c, sm = src - 2 * c;
  const ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * alpha;
  const d = (sx, sy, sw, sh, dx, dy2, dw, dh) => { if (dw > 0.5 && dh > 0.5) ctx.drawImage(s.cv, sx, sy, sw, sh, dx, dy2, dw, dh); };
  if (mw < 0 || mh < 0) { ctx.drawImage(s.cv, x, y, w, h); ctx.globalAlpha = ga; return; }
  d(0, 0, c, c, x, y, c, c); d(c, 0, sm, c, x + c, y, mw, c); d(src - c, 0, c, c, x + w - c, y, c, c);
  d(0, c, c, sm, x, y + c, c, mh); d(c, c, sm, sm, x + c, y + c, mw, mh); d(src - c, c, c, sm, x + w - c, y + c, c, mh);
  d(0, src - c, c, c, x, y + h - c, c, c); d(c, src - c, sm, c, x + c, y + h - c, mw, c); d(src - c, src - c, c, c, x + w - c, y + h - c, c, c);
  ctx.globalAlpha = ga;
}

// ------------------------------------------------------------------ glass panel
// Dark translucent fill, subtle top highlight, thin gold hairline, soft drop shadow (+ optional gold glow).
export function glassPanel(ctx, x, y, w, h, { r = UI.r.lg, alpha = 0.88, line = 0.5, lineWidth = 1.5, shadow = 0.55, glow = 0, tint = null } = {}) {
  if (shadow) soft(ctx, x, y, w, h, { r, blur: 22, alpha: shadow, dy: 10 });
  if (glow) soft(ctx, x, y, w, h, { color: UI.gold, r, blur: 16, alpha: glow, spread: 2 });
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, `rgba(${tint || UI.glassTop},${alpha})`);
  g.addColorStop(1, `rgba(${UI.glass},${Math.min(1, alpha + 0.04)})`);
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = g;
  ctx.fill();
  // top sheen
  const hh = Math.min(h * 0.55, 140);
  const hl = ctx.createLinearGradient(0, y, 0, y + hh);
  hl.addColorStop(0, 'rgba(255,240,210,0.10)');
  hl.addColorStop(1, 'rgba(255,240,210,0)');
  ctx.fillStyle = hl;
  ctx.fill();
  if (line) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = `rgba(${UI.gold},${line})`;
    ctx.stroke();
  }
}

// ------------------------------------------------------------------ pills / chips
// state: 'idle' | 'on' (selected) | 'accent' (primary gold) | 'quiet' (no border)
// press: seconds since it was pressed (or -1), hover: 0..1 (a hand above it), solid: true for pills that
// sit straight on a scene (darker glass so they read on any background).
export function chip(ctx, x, y, w, h, { label = '', icon = '', state = 'idle', press = -1, hover = 0, solid = false, size = 0, weight = 700, r = null, dim = false, sub = '' } = {}) {
  const sc = pressScale(press), lift = hover * 3;
  const rad = r == null ? h / 2 : r;
  ctx.save();
  if (sc !== 1 || lift) {
    ctx.translate(x + w / 2, y + h / 2 - lift);
    ctx.scale(sc + hover * 0.02, sc + hover * 0.02);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  }
  if (dim) ctx.globalAlpha *= 0.3;
  const pressed = press >= 0 && press < 0.25, flashK = pressed ? 1 - press / 0.25 : 0;
  if (state === 'accent') {
    soft(ctx, x, y, w, h, { color: UI.gold, r: rad, blur: 14, alpha: 0.35 + hover * 0.25 + flashK * 0.3, spread: 1 });
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#ffe39a');
    g.addColorStop(0.55, `rgb(${UI.gold})`);
    g.addColorStop(1, '#e0a92e');
    rr(ctx, x, y, w, h, rad);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,246,214,0.8)';
    ctx.stroke();
  } else {
    if (solid) soft(ctx, x, y, w, h, { r: rad, blur: 12, alpha: 0.5, dy: 4 });
    const acc = state === 'warn' ? UI.pink : UI.gold, lit = state === 'on' || state === 'warn';
    if (hover > 0.01 || lit) soft(ctx, x, y, w, h, { color: acc, r: rad, blur: 12, alpha: (lit ? 0.22 : 0) + hover * 0.3 + flashK * 0.3, spread: 1 });
    rr(ctx, x, y, w, h, rad);
    ctx.fillStyle = lit ? `rgba(${acc},${0.17 + flashK * 0.2})`
      : solid ? `rgba(${UI.glass},${0.8 + hover * 0.1})` : `rgba(255,246,226,${0.065 + hover * 0.05 + flashK * 0.12})`;
    ctx.fill();
    if (solid) {
      const hl = ctx.createLinearGradient(0, y, 0, y + h);
      hl.addColorStop(0, 'rgba(255,240,210,0.12)');
      hl.addColorStop(0.5, 'rgba(255,240,210,0)');
      ctx.fillStyle = hl;
      ctx.fill();
    }
    if (state !== 'quiet') {
      ctx.lineWidth = lit ? 2 : 1.5;
      ctx.strokeStyle = lit ? `rgba(${acc},0.95)` : `rgba(${UI.gold},${(solid ? 0.5 : 0.16) + hover * 0.4})`;
      ctx.stroke();
    }
  }
  if (label || icon) {
    const txt = (icon ? icon + '  ' : '') + label;
    let fs = size || Math.min(26, h * 0.38);
    ctx.font = font(fs, weight);
    while (fs > 14 && ctx.measureText(txt).width > w - 28) ctx.font = font(--fs, weight);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = state === 'accent' ? UI.ink : state === 'on' ? `rgb(${UI.goldHi})` : state === 'warn' ? `rgb(${UI.white})` : UI.text;
    ctx.fillText(txt, x + w / 2, y + h / 2 + (sub ? -fs * 0.35 : 1));
    if (sub) {
      ctx.font = font(fs * 0.62, 600);
      ctx.fillStyle = state === 'accent' ? 'rgba(26,19,6,0.7)' : UI.textDim;
      ctx.fillText(sub, x + w / 2, y + h / 2 + fs * 0.55);
    }
  }
  ctx.restore();
}

// ------------------------------------------------------------------ banner
// A message pill centred on (cx, cy), sized to the text. tone: 'gold' | 'warn' | 'info'.
// pulse 0..1 brightens the border glow. Returns the box it drew.
export function banner(ctx, cx, cy, text, { tone = 'gold', size = 30, weight = 800, h = 0, padX = 34, pulse = 0, maxW = 0, icon = '' } = {}) {
  const txt = icon ? icon + '  ' + text : text;
  let fs = size;
  ctx.font = font(fs, weight);
  if (maxW) while (fs > 16 && ctx.measureText(txt).width + padX * 2 > maxW) ctx.font = font(--fs, weight);
  const tw = ctx.measureText(txt).width, bh = h || Math.round(fs * 1.9), bw = tw + padX * 2;
  const x = cx - bw / 2, y = cy - bh / 2;
  const acc = tone === 'warn' ? UI.pink : tone === 'info' ? UI.champagne : UI.gold;
  soft(ctx, x, y, bw, bh, { r: bh / 2, blur: 20, alpha: 0.55, dy: 8 });
  soft(ctx, x, y, bw, bh, { color: acc, r: bh / 2, blur: 16, alpha: 0.25 + pulse * 0.45, spread: 1 });
  glassPanel(ctx, x, y, bw, bh, { r: bh / 2, alpha: 0.9, line: 0, shadow: 0, tint: tone === 'warn' ? '44,14,30' : null });
  ctx.lineWidth = 2;
  ctx.strokeStyle = `rgba(${acc},${0.7 + pulse * 0.3})`;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = tone === 'warn' ? `rgb(${UI.white})` : tone === 'info' ? UI.text : `rgb(${UI.goldHi})`;
  ctx.fillText(txt, cx, cy + 1);
  return { x, y, w: bw, h: bh };
}

// A small round badge (numbered rule, "?" icon...): gold disc with ink text.
export function badge(ctx, cx, cy, r, text) {
  soft(ctx, cx - r, cy - r, r * 2, r * 2, { color: UI.gold, r, blur: 8, alpha: 0.35 });
  const g = ctx.createLinearGradient(0, cy - r, 0, cy + r);
  g.addColorStop(0, '#ffe39a');
  g.addColorStop(1, '#e0a92e');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.fill();
  ctx.fillStyle = UI.ink;
  ctx.font = font(r * 1.15, 800);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + r * 0.06);
}

// ------------------------------------------------------------------ toast
// The app's toast as a banner: both long sides when nothing is open, else one copy (see TableUI).
// k: 0..1 visibility (eased by the caller's timing). Slides in from the edge with a spring.
export function toastAt(ctx, cx, cy, text, inT, outK, maxW = 1100) {
  const a = clamp01(inT / 0.18) * (1 - easeOut(outK));
  if (a <= 0) return;
  const s = 0.9 + 0.1 * openSpring(inT);
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.translate(cx, cy + (1 - clamp01(inT / 0.25)) * 26 + easeOut(outK) * 14);
  ctx.scale(s, s);
  banner(ctx, 0, 0, text, { tone: 'info', size: 26, weight: 700, maxW, icon: '' });
  ctx.restore();
}

// ------------------------------------------------------------------ QR card
// A white plate under a QR code (keeps it black-on-white and scannable) with a fine gold rim.
export function qrPlate(ctx, x, y, s, { r = UI.r.md, pad = 14 } = {}) {
  soft(ctx, x, y, s, s, { r, blur: 16, alpha: 0.45, dy: 6 });
  rr(ctx, x, y, s, s, r);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = `rgba(${UI.gold},0.9)`;
  ctx.stroke();
  return { x: x + pad, y: y + pad, s: s - pad * 2 };
}
