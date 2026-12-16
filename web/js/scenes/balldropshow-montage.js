// BALL DROP SHOW: montage pieces (23:45 - 23:59) and the party content used at midnight.
// Everything is laid out in "side-local" coordinates: drawn as seen by the people on the bottom
// long side, and the same code draws the top side's copy rotated 180° about the table centre
// (onSide). Each side gets its own items (different photos / notes), not just mirror copies.
//
// Bottom-side layout (W 1920 x H 982, ball in the centre):
//   panels     two big panels per side in the band between the ball and the bottom edge (y ~ 745)
//   corners    bottom-left "2027 IN MM:SS" (scene), bottom-right segment title
//   kept free  x in W/2 ± 330 within 110 px of the edge (menu + rules pills)
// Cards that live in the 3D world (photos and notes on the ring, in the tunnel, the featured card)
// are drawn at projected points with drawCard; sideRot turns each one to face the nearer long side,
// spinning round as it crosses the middle of the table, so both sides get to read every card.

import { clamp, rand, glowSprite } from '../fx.js';
import { FONT } from './games-common.js';
import { UI } from '../ui-style.js';
import { canvas, TAU } from './colorado-common.js';
import { glowText, drawSprite } from './midnight.js';

export const SLOTS_X = [330, 655, 1265, 1590];
export const SLOT_Y = 748;
export const PANEL_X = [400, 1520];     // two big panels per side (stats, notes, invite)

export const ease = {
  out: (k) => 1 - Math.pow(1 - clamp(k, 0, 1), 3),
  inOut: (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); },
  back: (k) => { k = clamp(k, 0, 1); const c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); },
};

export function onSide(ctx, side, W, H, fn) {
  if (!side) { fn(); return; }
  ctx.save();
  ctx.translate(W, H);
  ctx.rotate(Math.PI);
  fn();
  ctx.restore();
}

// in / hold / out envelope for an item living from t0 to t1 (seconds)
export function env(t, t0, t1, fin = 0.9, fout = 0.8) {
  if (t < t0 || t > t1) return 0;
  return Math.min(clamp((t - t0) / fin, 0, 1), clamp((t1 - t) / fout, 0, 1));
}

// Big gold text drawn live (for numbers that change every frame; glowText caches static text)
export function bigText(ctx, text, x, y, px, { top = '#fff6d8', bottom = '#e7a93a', halo = 'rgba(10,5,0,0.8)', alpha = 1, weight = 900, align = 'center', bed = true } = {}) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${weight} ${Math.round(px)}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width;
  if (bed) {
    const bx = align === 'center' ? x : align === 'left' ? x + w / 2 : x - w / 2;
    ctx.globalAlpha = alpha * 0.55;
    ctx.drawImage(glowSprite('0,0,6', 64), bx - w * 0.75, y - px * 0.95, w * 1.5, px * 1.9);
    ctx.globalAlpha = alpha * 0.35;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite('255,180,70', 64), bx - w * 0.65, y - px * 0.8, w * 1.3, px * 1.6);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
  }
  ctx.lineJoin = 'round';
  ctx.strokeStyle = halo;
  ctx.lineWidth = Math.max(5, px * 0.08);
  ctx.strokeText(text, x, y);
  const g = ctx.createLinearGradient(0, y - px * 0.45, 0, y + px * 0.45);
  g.addColorStop(0, top); g.addColorStop(0.55, bottom); g.addColorStop(1, top);
  ctx.fillStyle = g;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function plainText(ctx, text, x, y, px, { color = '#fff', alpha = 1, weight = 800, align = 'center', halo = 'rgba(0,0,0,0.75)' } = {}) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${weight} ${Math.round(px)}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = halo;
  ctx.lineWidth = Math.max(4, px * 0.2);
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function wrap(g, text, maxW) {
  const words = String(text).split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

// ------------------------------------------------------------------ sprites

// A polaroid frame with the sender's name (the photo itself is drawn live, for the Ken Burns drift)
export const PW = 236, PH = 276, PIMG = { x: 13, y: 13, w: 210, h: 200 };
const frameCache = new Map();
export function polaroidFrame(name) {
  const key = String(name || '');
  let c = frameCache.get(key);
  if (c) return c;
  if (frameCache.size > 80) frameCache.clear();
  c = canvas(PW, PH);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, PW, PH);
  grd.addColorStop(0, '#fffdf6'); grd.addColorStop(1, '#ece6d8');
  g.fillStyle = grd;
  g.fillRect(0, 0, PW, PH);
  g.fillStyle = '#111';
  g.fillRect(PIMG.x, PIMG.y, PIMG.w, PIMG.h);
  g.fillStyle = '#2a2233';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let px = 30;
  const label = key ? key : 'a guest';
  do { g.font = `italic 700 ${px}px Georgia, 'Times New Roman', serif`; px -= 2; } while (g.measureText(label).width > PW - 26 && px > 16);
  g.fillText(label, PW / 2, PIMG.y + PIMG.h + 32);
  frameCache.set(key, c);
  return c;
}

// Photos are downscaled once to a small canvas, so the per-frame draws never touch a full-size
// phone photo (4000 px sources are slow to resample every frame).
const thumbs = new WeakMap();
export function thumb(img, max = 480) {
  if (!img) return null;
  let c = thumbs.get(img);
  if (c) return c;
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return null;
  const k = Math.min(1, max / Math.max(iw, ih));
  c = canvas(Math.max(1, Math.round(iw * k)), Math.max(1, Math.round(ih * k)));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  thumbs.set(img, c);
  return c;
}

// cover-crop with a slow Ken Burns drift (k = 0..1 through the item's life, seed varies the path)
export function drawKenBurns(ctx, img, x, y, w, h, k, seed = 0) {
  img = thumb(img);
  if (!img) return;
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const zoom = 1.04 + 0.14 * k;
  const ar = w / h;
  let sw = iw, sh = iw / ar;
  if (sh > ih) { sh = ih; sw = ih * ar; }
  sw /= zoom; sh /= zoom;
  const px = 0.5 + 0.35 * Math.sin(seed * 7.1) * (k - 0.5), py = 0.5 + 0.35 * Math.cos(seed * 5.3) * (k - 0.5);
  const sx = clamp((iw - sw) * px, 0, iw - sw), sy = clamp((ih - sh) * py, 0, ih - sh);
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

// a whole polaroid centred at the origin of the current transform
export function drawPolaroid(ctx, item, k, seed, alpha = 1) {
  ctx.globalAlpha = alpha * 0.6;
  ctx.drawImage(glowSprite('0,0,0', 64), -PW * 0.75, -PH * 0.68, PW * 1.5, PH * 1.5);
  ctx.globalAlpha = alpha;
  ctx.drawImage(polaroidFrame(item.name), -PW / 2, -PH / 2);
  const img = item.img;
  if (img && (img.complete === undefined || img.complete)) drawKenBurns(ctx, img, -PW / 2 + PIMG.x, -PH / 2 + PIMG.y, PIMG.w, PIMG.h, k, seed);
}

// Screen rotation for a card at (x, y): upright for the bottom side below the middle of the table,
// upside-down (for the top side) above it, turning through sideways as it crosses the middle, the
// way it is moving round (left half turns one way, right half the other: bottom edge faces out).
export function sideRot(x, y, W, H, band = 90) {
  const k = clamp((H / 2 - y) / band * 0.5 + 0.5, 0, 1);
  const e = k * k * (3 - 2 * k);
  return (x < W / 2 ? 1 : -1) * Math.PI * e;
}

// A photo (polaroid) or note (lantern card) at (x, y), rotated, `h` px tall on screen.
// card: { kind: 'p' | 'n', item, seed }; k = 0..1 drives the photo's Ken Burns drift.
export function drawCard(ctx, card, x, y, rot, h, alpha, k = 0.5) {
  if (alpha <= 0.01 || h < 4) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  if (card.kind === 'p') {
    const sc = h / PH;
    ctx.scale(sc, sc);
    drawPolaroid(ctx, card.item, k, card.seed || 0, alpha);
  } else {
    const spr = noteCard(card.item);
    const sc = h / (spr.height - 60);
    if (h > 60) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.3;
      ctx.drawImage(glowSprite('255,160,60', 64), -spr.width * sc * 0.7, -spr.height * sc * 0.75, spr.width * sc * 1.4, spr.height * sc * 1.5);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(spr, -spr.width * sc / 2, -spr.height * sc / 2, spr.width * sc, spr.height * sc);
  }
  ctx.restore();
}

// A guest note as a glowing lantern card
const noteCache = new Map();
export function noteCard(note) {
  const key = (note.id || '') + '|' + note.text + '|' + note.name;
  let c = noteCache.get(key);
  if (c) return c;
  if (noteCache.size > 80) noteCache.clear();
  const maxW = 470;
  const m = canvas(8, 8).getContext('2d');
  let px = 34, lines;
  for (;;) {
    m.font = `700 ${px}px ${FONT}`;
    lines = wrap(m, note.text, maxW);
    if (lines.length <= 3 || px <= 24) break;
    px -= 2;
  }
  lines = lines.slice(0, 5);
  const lh = px * 1.18;
  const w = maxW + 60, h = Math.ceil(lines.length * lh + 100);
  const pad = 40;
  c = canvas(w + pad * 2, h + pad * 2);
  const g = c.getContext('2d');
  // warm outer glow
  g.save();
  g.shadowColor = 'rgba(255,170,70,0.85)';
  g.shadowBlur = 34;
  const rr = (x, y, ww, hh, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + ww, y, x + ww, y + hh, r); g.arcTo(x + ww, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + ww, y, r); g.closePath(); };
  rr(pad, pad, w, h, 26);
  const grd = g.createLinearGradient(0, pad, 0, pad + h);
  grd.addColorStop(0, 'rgba(70,30,12,0.94)');
  grd.addColorStop(1, 'rgba(30,12,30,0.94)');
  g.fillStyle = grd;
  g.fill();
  g.restore();
  // inner light, like a lantern
  const ig = g.createRadialGradient(pad + w / 2, pad + h * 0.45, 10, pad + w / 2, pad + h * 0.45, w * 0.6);
  ig.addColorStop(0, 'rgba(255,190,100,0.28)');
  ig.addColorStop(1, 'rgba(255,190,100,0)');
  g.fillStyle = ig;
  rr(pad, pad, w, h, 26);
  g.fill();
  g.strokeStyle = 'rgba(255,215,140,0.9)';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = '#fff8ea';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${px}px ${FONT}`;
  lines.forEach((l, i) => g.fillText(l, pad + w / 2, pad + 38 + lh * (i + 0.5)));
  g.fillStyle = '#ffcf6e';
  g.font = `italic 700 28px Georgia, 'Times New Roman', serif`;
  g.fillText('— ' + (note.name || 'a guest'), pad + w / 2, pad + h - 34);
  noteCache.set(key, c);
  return c;
}

// A plain sky lantern (no text), for the midnight release
let lanternSpr = null;
export function lanternSprite() {
  if (lanternSpr) return lanternSpr;
  const s = 96, c = canvas(s, s), g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(255,240,200,1)');
  grd.addColorStop(0.22, 'rgba(255,190,90,0.95)');
  grd.addColorStop(0.45, 'rgba(255,130,40,0.45)');
  grd.addColorStop(1, 'rgba(255,100,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  g.fillStyle = 'rgba(255,220,150,0.9)';
  g.beginPath();
  g.moveTo(s / 2 - 13, s / 2 - 15); g.lineTo(s / 2 + 13, s / 2 - 15); g.lineTo(s / 2 + 10, s / 2 + 15); g.lineTo(s / 2 - 10, s / 2 + 15);
  g.closePath();
  g.fill();
  lanternSpr = c;
  return c;
}

// A QR code on a white card with a caption (the shared QR card look: white plate, gold rim, ink caption)
const qrCache = new Map();
export function qrCard(qr, caption) {
  const key = caption + '|' + (qr ? qr.width : 0);
  let c = qrCache.get(key);
  if (c) return c;
  const size = 230, pad = 22, m = 28; // m: room for the soft shadow around the card
  const cw = size + pad * 2, ch = size + pad + 84;
  c = canvas(cw + m * 2, ch + m * 2);
  const g = c.getContext('2d');
  g.translate(m, m);
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 22; g.shadowOffsetY = 8; // drawn once, cached
  g.beginPath(); g.roundRect(0, 0, cw, ch, UI.r.lg);
  g.fillStyle = '#ffffff';
  g.fill();
  g.restore();
  g.lineWidth = 3;
  g.strokeStyle = `rgb(${UI.gold})`;
  g.stroke();
  g.imageSmoothingEnabled = false;
  if (qr) g.drawImage(qr, pad, pad, size, size);
  // caption on a gold chip
  g.font = `900 30px ${FONT}`;
  const tw = g.measureText(caption).width + 40, cy = size + pad + 42;
  const gr = g.createLinearGradient(0, cy - 24, 0, cy + 24);
  gr.addColorStop(0, '#ffe39a'); gr.addColorStop(1, '#e0a92e');
  g.beginPath(); g.roundRect(cw / 2 - tw / 2, cy - 24, tw, 48, 24);
  g.fillStyle = gr;
  g.fill();
  g.fillStyle = UI.ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(caption, cw / 2, cy + 1);
  qrCache.set(key, c);
  return c;
}

// ------------------------------------------------------------------ fallback content

export const WISHES = [
  { name: 'The Island', text: 'More dancing in the kitchen in 2027' },
  { name: 'The Island', text: 'Call the people you love more often' },
  { name: 'The Island', text: 'Say yes to the trip' },
  { name: 'The Island', text: 'Less doomscrolling, more snowball fights' },
  { name: 'The Island', text: 'Learn one new recipe a month' },
  { name: 'The Island', text: 'Sunrise hike at least once' },
  { name: 'The Island', text: 'Here’s to everyone at this table' },
  { name: 'The Island', text: 'Be brave, be kind, be a little ridiculous' },
];

export const SAYINGS = ['WHAT A YEAR', 'THANK YOU, 2026', 'IT WAS A GOOD ONE', 'GRAB A GLASS', 'ONE LAST LOOK'];

export function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function fmtDur(sec) {
  sec = Math.max(0, sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m} min`;
}

// Stat cards from app.stats: [{ n (number to count up) | text, label, fmt? }]
export function statCards(stats) {
  const out = [];
  if (!stats) return out;
  try {
    if (stats.empty) return out;
    const t = stats.totals();
    const num = (n, label, fmt) => { if (n > 0) out.push({ n, label, fmt }); };
    num(t.partySec, 'OF PARTY', fmtDur);
    num(t.games, t.games === 1 ? 'GAME PLAYED' : 'GAMES PLAYED');
    num(t.taps, 'TAPS ON THE TABLE');
    num(t.cupLifts, 'CUPS LIFTED');
    num(t.cupsSunk, 'CUPS SUNK');
    num(t.photos, t.photos === 1 ? 'PHOTO SHARED' : 'PHOTOS SHARED');
    num(t.messages, t.messages === 1 ? 'NOTE SENT' : 'NOTES SENT');
    num(t.musicSec, 'OF MUSIC', fmtDur);
    const p = stats.topPlayers && stats.topPlayers(1)[0];
    if (p) out.push({ text: p.name, label: 'MVP OF THE NIGHT' });
    const tm = stats.topTeams && stats.topTeams(1)[0];
    if (tm) out.push({ text: tm.name, label: `CHAMPIONS · ${tm.wins} WIN${tm.wins > 1 ? 'S' : ''}` });
    const sc = stats.topScenes && stats.topScenes(1)[0];
    if (sc) out.push({ text: sc.title, label: 'MOST PLAYED' });
    const s = stats.topSenders && stats.topSenders(1)[0];
    if (s && s.n > 1) out.push({ text: s.name, label: 'TOP PHOTOGRAPHER / POET' });
    const hl = (stats.d && stats.d.highlights) || [];
    for (const h of shuffle(hl).slice(0, 3)) out.push({ quote: h.text, label: 'HIGHLIGHT' });
  } catch (e) { /* stats must never break the show */ }
  return out;
}

export { glowText, drawSprite, rand, TAU };
