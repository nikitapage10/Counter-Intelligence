// GUEST WALL
// Messages guests send from their phones (web/guest.html, through the bridge: app.net) float over
// a night lake as glowing paper lanterns. Two lanes drift in opposite directions: the lane near the
// bottom edge reads upright for that side, the lane near the top edge is turned for the other side.
// Each message visits both lanes over time; newest messages come round more often. A brand-new
// message rises out of the water at both edges with sparkles and a chime. Hands nudge lanterns (they
// glow, bob and ripple the water). A QR card in two corners invites guests to send a message.
// With no messages yet, three friendly placeholder lanterns keep the lake lively.
//
// Also exported for other scenes:
//   drawQrCards(ctx, app, title, t)   the "send to the table" QR card in two corners
//   drawGuestTicker(ctx, app, t)      a slim "latest message" ribbon along one long edge

import { Sparkles, glowSprite, clamp, rand, groove } from '../fx.js';
import { sfx } from '../sfx.js';

const EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"';
export const TEXT_FONT = `system-ui, "Segoe UI", Arial, ${EMOJI}, sans-serif`;
export const HAND_FONT = `"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", ${EMOJI}, cursive`;

const LW = 380; // lantern width
const GAP = 60; // min gap between lanterns in a lane
const SPEED = 24; // drift px/s
const PER_LANE = 4;
const CARD = { w: 300, h: 410, m: 22 }; // QR card size and margin from the corner
const RELEASE = CARD.m + CARD.w + 30; // lanterns float away before reaching the QR card

const PLACEHOLDERS = [
  { id: 'ph1', name: 'The Table', text: 'Happy holidays! 🎄', ph: true },
  { id: 'ph2', name: 'The Table', text: 'Scan the code in the corner and send a message to the table!', ph: true },
  { id: 'ph3', name: 'The Table', text: 'Cheers to good friends ✨', ph: true },
];

const PAPERS = [
  ['#fff6d2', '#ffc860', '#e57a24'], // amber
  ['#ffeedd', '#ff9b6a', '#cf3d36'], // red
  ['#fff4dc', '#ffd27a', '#d99a2a'], // gold
  ['#fff0e6', '#ffa58c', '#d65a5a'], // rose
];

// ------------------------------------------------------------------------------- text helpers

let segmenter = null;
function graphemes(s) {
  try {
    if (!segmenter && typeof Intl !== 'undefined' && Intl.Segmenter) segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    if (segmenter) return Array.from(segmenter.segment(s), (x) => x.segment);
  } catch (e) { /* fall through */ }
  return Array.from(s);
}

// Word wrap that also breaks words too long for a line (URLs, "aaaaaaaa...") and keeps emoji whole.
export function wrapLines(ctx, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width <= maxW) { line = test; continue; }
    if (ctx.measureText(w).width <= maxW) { if (line) lines.push(line); line = w; continue; }
    // long word: fill the current line, then keep breaking it by characters
    if (line) line += ' ';
    for (const g of graphemes(w)) {
      if (ctx.measureText(line + g).width > maxW && line.trim()) { lines.push(line.trimEnd()); line = g; } else line += g;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Largest font size (max..min) whose wrapped block fits maxW x maxH; truncates with an ellipsis at min.
export function fitBlock(ctx, text, maxW, maxH, { max = 40, min = 26, weight = 700, family = TEXT_FONT, lh = 1.2 } = {}) {
  for (let s = max; s >= min; s -= 2) {
    ctx.font = `${weight} ${s}px ${family}`;
    const lines = wrapLines(ctx, text, maxW);
    if (lines.length * s * lh <= maxH) return { lines, size: s, font: ctx.font, lh: s * lh };
  }
  ctx.font = `${weight} ${min}px ${family}`;
  let lines = wrapLines(ctx, text, maxW);
  const n = Math.max(1, Math.floor(maxH / (min * lh)));
  if (lines.length > n) {
    lines = lines.slice(0, n);
    let l = lines[n - 1];
    while (l && ctx.measureText(l + '…').width > maxW) l = graphemes(l).slice(0, -1).join('');
    lines[n - 1] = l + '…';
  }
  return { lines, size: min, font: ctx.font, lh: min * lh };
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const msgItems = (net) => (net && Array.isArray(net.messages) ? net.messages.filter((m) => m && !m.hidden && m.text) : []);
const displayUrl = (u) => String(u).replace(/^https?:\/\//, '');

// ------------------------------------------------------------------------------- QR card

const qrCache = new Map();
function qrFor(net, url) {
  if (qrCache.has(url)) return qrCache.get(url);
  let c = null;
  try { c = net.qr(url); } catch (e) { console.warn('QR failed', e); }
  qrCache.set(url, c);
  return c;
}

// One card, drawn in its own frame with (0,0) at its top-left corner, upright.
function drawCard(ctx, app, title, t) {
  const net = app.net;
  const { w, h } = CARD;
  ctx.save();
  // glow + glass panel
  ctx.globalAlpha = 0.5 + 0.12 * Math.sin(t * 1.3);
  ctx.drawImage(glowSprite('255,190,100', 128), -70, -70, w + 140, h + 140);
  ctx.globalAlpha = 1;
  rrect(ctx, 0, 0, w, h, 26);
  ctx.fillStyle = 'rgba(12,14,30,0.86)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,205,120,0.85)';
  ctx.stroke();
  // title
  ctx.fillStyle = '#fff3d6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tb = fitBlock(ctx, title, w - 36, 76, { max: 30, min: 24, weight: 800 });
  ctx.font = tb.font;
  const ty = 52 - ((tb.lines.length - 1) * tb.lh) / 2;
  tb.lines.forEach((l, i) => ctx.fillText(l, w / 2, ty + i * tb.lh));
  // QR area
  const q = 216, qx = (w - q) / 2, qy = 100;
  const url = net && net.lanUrl ? net.lanUrl.replace(/\/?$/, '/') + 'guest.html' : null;
  const qr = net && net.available && url && typeof net.qr === 'function' ? qrFor(net, url) : null;
  if (qr) {
    ctx.fillStyle = '#fff';
    rrect(ctx, qx, qy, q, q, 12);
    ctx.fill();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, qx + 12, qy + 12, q - 24, q - 24);
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = '#bfe3ff';
    const u = displayUrl(url);
    let s = 22;
    do { ctx.font = `700 ${s}px ${TEXT_FONT}`; s -= 1; } while (ctx.measureText(u).width > w - 24 && s > 13);
    ctx.fillText(u, w / 2, qy + q + 36);
    ctx.font = `600 20px ${TEXT_FONT}`;
    ctx.fillStyle = 'rgba(255,240,215,0.8)';
    ctx.fillText('On the party Wi-Fi? Scan!', w / 2, qy + q + 70);
  } else {
    rrect(ctx, qx - 10, qy, q + 20, q + 70, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = 'rgba(190,225,255,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
    const msg = !net || !net.available
      ? 'Open the app with start.bat on the laptop to let guests send messages'
      : 'Run setup-party-wifi.bat once (as admin) so phones can connect';
    const b = fitBlock(ctx, msg, q - 10, q + 40, { max: 26, min: 18, weight: 700 });
    ctx.font = b.font;
    ctx.fillStyle = '#dcefff';
    const y0 = qy + (q + 70) / 2 - ((b.lines.length - 1) * b.lh) / 2;
    b.lines.forEach((l, i) => ctx.fillText(l, w / 2, y0 + i * b.lh));
  }
  ctx.restore();
}

// The QR card in the bottom-left corner (for the bottom side) and the top-right corner (turned
// for the top side). Each sits clear of the menu pills in the middle of the long edges.
export function drawQrCards(ctx, app, title, t = 0) {
  const { W, H } = app;
  ctx.save();
  ctx.translate(CARD.m, H - CARD.m - CARD.h);
  drawCard(ctx, app, title, t);
  ctx.restore();
  ctx.save();
  ctx.translate(W - CARD.m, CARD.m + CARD.h);
  ctx.rotate(Math.PI);
  drawCard(ctx, app, title, t + 1.7);
  ctx.restore();
}

// The two QR card rectangles (canvas px), for scenes that keep things out of them.
export function qrCardRects(W, H) {
  return [
    { x: CARD.m, y: H - CARD.m - CARD.h, w: CARD.w, h: CARD.h },
    { x: W - CARD.m - CARD.w, y: CARD.m, w: CARD.w, h: CARD.h },
  ];
}

// ------------------------------------------------------------------------------- lantern art

function makeLantern(item, paper) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const textW = LW - 64;
  const body = fitBlock(g, item.text, textW, 200, { max: 40, min: 26, weight: 700 });
  const nameH = 34;
  const h = Math.round(clamp(40 + body.lines.length * body.lh + 14 + nameH + 34, 200, 330));
  const padX = 20, padTop = 16, tassel = 56;
  c.width = LW + padX * 2;
  c.height = h + padTop + tassel;
  g.translate(padX, padTop);
  // paper body: lit from inside
  const grd = g.createRadialGradient(LW / 2, h * 0.48, 10, LW / 2, h * 0.5, LW * 0.62);
  grd.addColorStop(0, paper[0]);
  grd.addColorStop(0.55, paper[1]);
  grd.addColorStop(1, paper[2]);
  rrect(g, 0, 8, LW, h - 16, 46);
  g.fillStyle = grd;
  g.fill();
  // ribs (curved, suggesting a round lantern)
  g.save();
  rrect(g, 0, 8, LW, h - 16, 46);
  g.clip();
  g.strokeStyle = 'rgba(120,40,10,0.16)';
  g.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    const x = (i / 8) * LW;
    const bow = (x - LW / 2) * 0.12;
    g.beginPath();
    g.moveTo(x, 0);
    g.quadraticCurveTo(x + bow, h / 2, x, h);
    g.stroke();
  }
  // edge shading
  const sh = g.createLinearGradient(0, 0, LW, 0);
  sh.addColorStop(0, 'rgba(90,20,0,0.25)');
  sh.addColorStop(0.18, 'rgba(90,20,0,0)');
  sh.addColorStop(0.82, 'rgba(90,20,0,0)');
  sh.addColorStop(1, 'rgba(90,20,0,0.25)');
  g.fillStyle = sh;
  g.fillRect(0, 0, LW, h);
  g.restore();
  // caps
  for (const y of [0, h - 18]) {
    const cg = g.createLinearGradient(0, y, 0, y + 18);
    cg.addColorStop(0, '#7a3b1c');
    cg.addColorStop(0.5, '#a65a2a');
    cg.addColorStop(1, '#4c210e');
    rrect(g, 34, y, LW - 68, 18, 8);
    g.fillStyle = cg;
    g.fill();
  }
  // tassel
  g.strokeStyle = '#b3261e';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(LW / 2, h);
  g.lineTo(LW / 2, h + 18);
  g.stroke();
  g.fillStyle = '#d4a23a';
  g.beginPath();
  g.arc(LW / 2, h + 20, 6, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#c0302a';
  g.lineWidth = 2;
  for (let i = -3; i <= 3; i++) {
    g.beginPath();
    g.moveTo(LW / 2 + i, h + 24);
    g.lineTo(LW / 2 + i * 2.2, h + 50);
    g.stroke();
  }
  // message
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = body.font;
  g.fillStyle = '#3d1604';
  g.shadowColor = 'rgba(255,250,220,0.8)';
  g.shadowBlur = 6;
  const blockH = body.lines.length * body.lh;
  const top = (h - 16 - nameH - blockH) / 2 + 6;
  body.lines.forEach((l, i) => g.fillText(l, LW / 2, top + body.lh * (i + 0.5)));
  // name
  const nm = fitBlock(g, '— ' + (item.name || 'A guest'), textW, nameH, { max: 27, min: 20, weight: 700, family: HAND_FONT, lh: 1.1 });
  g.font = nm.font;
  g.fillStyle = '#7a2a08';
  g.fillText(nm.lines[0], LW / 2, top + blockH + 8 + nameH / 2);
  return { canvas: c, w: LW, h, ox: padX + LW / 2, oy: padTop + h / 2 };
}

// ------------------------------------------------------------------------------- scene

export default class GuestWallScene {
  static id = 'guestwall';
  static title = 'Guest Wall';
  static kind = 'ambient';
  static backdrop = { image: 'bg-aurora.jpg', fx: 'ripple', refract: 0.5, dim: 0.55, snow: 0.12, veil: 0.22, atmos: [0.02, 0.03, 0.08], vignette: 0.45, edgeFrost: 0.25 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.fx = new Sparkles();
    this.motes = Array.from({ length: 34 }, () => ({ x: rand(0, this.W), y: rand(0, this.H), s: rand(5, 16), v: rand(4, 14), ph: rand(0, 6.28) }));
    this.reset();
  }

  reset() {
    this.time = 0;
    this.lanterns = [];
    this.known = null; // ids seen so far (null until the first look at the feed)
    this.lastShown = new Map();
    this.pending = []; // delayed arrivals [{item, lane, at}]
    this.paperN = 0;
    this.cool = 0;
    this._artCache = new Map();
    this._fill();
  }

  laneY(lane) { return lane === 0 ? this.H * 0.69 : this.H * 0.31; }

  _pool() {
    // fewer than three messages: friendly placeholders fill in (oldest first, so messages stay newest)
    const m = msgItems(this.app.net);
    return m.length >= 3 ? m : PLACEHOLDERS.slice(0, 3 - m.length).concat(m);
  }

  _art(item) {
    const key = item.id + '|' + item.text + '|' + item.name;
    let a = this._artCache.get(key);
    if (!a) {
      a = makeLantern(item, PAPERS[this.paperN++ % PAPERS.length]);
      this._artCache.set(key, a);
      if (this._artCache.size > 80) this._artCache.delete(this._artCache.keys().next().value);
    }
    return a;
  }

  _make(item, lane, x, mode = 'drift') {
    const art = this._art(item);
    const L = {
      item, lane, art, x, w: art.w, h: art.h,
      yOff: 0, vy: 0, vx: 0, spin: 0, spinV: 0,
      alpha: mode === 'drift' ? 0 : 1, state: mode, st: 0,
      glow: 0, newT: mode === 'rise' ? 1 : 0, seed: rand(0, 100), jit: rand(-26, 26), cool: 0,
    };
    this.lastShown.set(item.id, this.time);
    this.lanterns.push(L);
    return L;
  }

  // Next message for a lane: mostly the least recently shown, sometimes one of the newest four.
  _pick(lane) {
    const pool = this._pool();
    const inLane = new Set(this.lanterns.filter((l) => l.lane === lane && l.state !== 'out').map((l) => l.item.id));
    const cands = pool.filter((m) => !inLane.has(m.id));
    if (!cands.length) return null;
    const seen = (m) => this.lastShown.get(m.id) ?? -1e9;
    if (Math.random() < 0.4) {
      const newest = cands.slice(-4).sort((a, b) => seen(a) - seen(b));
      if (newest.length) return newest[0];
    }
    return cands.slice().sort((a, b) => seen(a) - seen(b))[0];
  }

  // Start with each lane already populated.
  _fill() {
    for (const lane of [0, 1]) {
      for (let i = 0; i < PER_LANE - 1; i++) {
        const item = this._pick(lane);
        if (!item) break;
        const off = RELEASE + LW / 2 + 40 + i * (LW + GAP) + lane * 200;
        const x = lane === 0 ? off : this.W - off;
        const L = this._make(item, lane, x, 'drift');
        L.st = -i * 0.4;
      }
    }
  }

  // A brand-new message: rises out of the lake at both long edges.
  _arrive(item) {
    this.pending.push({ item, lane: 0, at: this.time });
    this.pending.push({ item, lane: 1, at: this.time + 1.3 });
  }

  _rise(item, lane) {
    const ours = this.lanterns.filter((l) => l.lane === lane && l.state !== 'out');
    if (ours.length >= PER_LANE) {
      // release the one closest to the end of its trip
      ours.sort((a, b) => (lane === 0 ? a.x - b.x : b.x - a.x));
      ours[0].state = 'out';
      ours[0].st = 0;
    }
    const best = this._gapX(lane);
    const L = this._make(item, lane, best.x, 'rise');
    sfx.play('chime', { x: best.x / this.W, vol: 0.9, pitch: lane === 0 ? 1 : 1.25 });
    setTimeout(() => sfx.play('sparkle', { x: best.x / this.W, vol: 0.6 }), 250);
    return L;
  }

  // x of the widest free spot along a lane
  _gapX(lane) {
    const lo = RELEASE + LW / 2 + 140, hi = this.W - LW / 2 - 20;
    const xs = this.lanterns.filter((l) => l.lane === lane && l.state !== 'out').map((l) => l.x);
    let best = (lo + hi) / 2, bestD = -1;
    for (let x = lo; x <= hi; x += 40) {
      const xx = lane === 0 ? x : this.W - x;
      const d = xs.length ? Math.min(...xs.map((v) => Math.abs(v - xx))) : 1e9;
      if (d > bestD) { bestD = d; best = xx; }
    }
    return { x: best, d: bestD };
  }

  _syncFeed() {
    const net = this.app.net;
    const msgs = msgItems(net);
    const ids = new Set(msgs.map((m) => m.id));
    if (this.known === null) {
      if (net) this.known = new Set(ids);
    } else {
      for (const m of msgs) if (!this.known.has(m.id)) { this.known.add(m.id); this._arrive(m); }
    }
    // hidden by the host, gone, or a placeholder no longer needed: float away
    const pool = new Set(this._pool().map((m) => m.id));
    for (const l of this.lanterns) if (!pool.has(l.item.id) && l.state !== 'out') { l.state = 'out'; l.st = 0; }
    this.pending = this.pending.filter((p) => ids.has(p.item.id) || p.item.ph);
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.fx.update(dt);
    this._syncFeed();

    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (this.time >= p.at) { this.pending.splice(i, 1); this._rise(p.item, p.lane); }
    }

    // spawn at each lane's entry edge when there's room
    for (const lane of [0, 1]) {
      const ours = this.lanterns.filter((l) => l.lane === lane && l.state !== 'out');
      if (ours.length >= PER_LANE) continue;
      const crowded = ours.some((l) => (lane === 0 ? l.x + l.w / 2 > W - 40 : l.x - l.w / 2 < 40));
      if (!crowded) {
        const item = this._pick(lane);
        if (item) this._make(item, lane, lane === 0 ? W + LW / 2 : -LW / 2, 'drift');
        continue;
      }
      // sparse lake (e.g. the set of messages just changed): fade one in at the widest gap
      this.fillT = (this.fillT || 0) - dt;
      if (ours.length < PER_LANE - 1 && this.fillT <= 0) {
        const g = this._gapX(lane);
        const item = g.d > LW + GAP && this._pick(lane);
        if (item) { this._make(item, lane, g.x, 'drift'); this.fillT = 0.8; }
      }
    }

    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    const hovers = field.hovers.map((t) => ({ x: t.x * W, y: t.y * H }));
    const bass = groove.on ? groove.bass : 0;

    for (let i = this.lanterns.length - 1; i >= 0; i--) {
      const L = this.lanterns[i];
      L.st += dt;
      L.cool -= dt;
      L.glow = Math.max(0, L.glow - dt * 0.7);
      L.newT = Math.max(0, L.newT - dt / 25);
      const dir = L.lane === 0 ? -1 : 1;
      L.vx *= Math.exp(-1.6 * dt);
      L.x += (dir * SPEED + L.vx) * dt;
      // springy vertical offset (nudges), springy spin
      L.vy += -L.yOff * 5 * dt;
      L.vy *= Math.exp(-1.8 * dt);
      L.yOff += L.vy * dt;
      L.spinV += -L.spin * 6 * dt;
      L.spinV *= Math.exp(-2.5 * dt);
      L.spin += L.spinV * dt;

      if (L.state === 'drift') {
        L.alpha = clamp(L.st / 1.5, 0, 1);
        const pastEnd = L.lane === 0 ? L.x - L.w / 2 < RELEASE : L.x + L.w / 2 > W - RELEASE;
        if (pastEnd) { L.state = 'out'; L.st = 0; }
      } else if (L.state === 'rise') {
        L.alpha = 1;
        if (L.st < 2.4 && Math.random() < dt * 30) {
          const p = this._pos(L);
          this.fx.burst(p.x + rand(-L.w / 2, L.w / 2), p.y + rand(-L.h / 2, L.h / 2), { count: 3, color: '255,220,140', speed: 90, life: 1, size: 22 });
        }
        if (L.st >= 2.4 && !L.landed) {
          L.landed = true;
          const p = this._pos(L);
          this.fx.ring(p.x, p.y, { color: '255,210,130', radius: 300, life: 1.1, width: 8 });
          this.fx.burst(p.x, p.y, { count: 40, color: '255,225,150', speed: 320, life: 1.3, size: 26 });
          if (this.app.backdrop) this.app.backdrop.splash(p.x / W, p.y / H, 1.2, 2);
          L.glow = 1;
        }
        if (L.st >= 2.4) L.state = 'drift', L.st = 2;
      } else if (L.state === 'out') {
        L.alpha = Math.max(0, 1 - L.st / 1.8);
        if (L.alpha <= 0 || L.x < -LW || L.x > W + LW) { this.lanterns.splice(i, 1); continue; }
      }

      // hands
      const p = this._pos(L);
      const hit = (b) => Math.abs(b.x - p.x) < L.w / 2 + 30 && Math.abs(b.y - p.y) < L.h / 2 + 30;
      for (const b of touches) {
        if (!hit(b)) continue;
        const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1;
        L.vx += (dx / d) * 260 * dt;
        L.vy += (dy / d) * 260 * dt;
        L.spinV += (dx > 0 ? 1 : -1) * 0.6 * dt;
        L.glow = Math.min(1, L.glow + dt * 4);
        if (L.cool <= 0) {
          L.cool = 1.4;
          L.vy += (L.lane === 0 ? -1 : 1) * 60;
          sfx.play('chime', { x: p.x / W, vol: 0.35, pitch: rand(1.3, 1.8) });
          this.fx.burst(p.x, p.y, { count: 14, color: '255,220,150', speed: 200, life: 0.9, size: 20 });
          if (this.app.backdrop) this.app.backdrop.splash(b.x / W, b.y / H, 0.7, 1.2);
        }
      }
      if (hovers.some(hit)) L.glow = Math.max(L.glow, 0.35);
      L.bass = bass;
    }

    // keep lanterns in a lane from overlapping
    for (const lane of [0, 1]) {
      const ours = this.lanterns.filter((l) => l.lane === lane && l.state !== 'out').sort((a, b) => a.x - b.x);
      for (let k = 1; k < ours.length; k++) {
        const a = ours[k - 1], b = ours[k];
        const over = a.w / 2 + b.w / 2 + GAP * 0.6 - (b.x - a.x);
        if (over > 0) { const s = Math.min(over, 200 * dt) / 2; a.x -= s; b.x += s; }
      }
    }

    for (const m of this.motes) {
      m.y -= m.v * dt;
      m.x += Math.sin(this.time * 0.3 + m.ph) * 6 * dt;
      if (m.y < -20) { m.y = H + 20; m.x = rand(0, W); }
    }
  }

  _pos(L) {
    const t = this.time;
    const base = this.laneY(L.lane) + L.jit;
    let y = base + Math.sin(t * 0.7 + L.seed) * 9 + L.yOff;
    let scale = 1;
    if (L.state === 'rise') {
      const k = clamp(L.st / 2.4, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      const from = L.lane === 0 ? this.H + L.h : -L.h;
      y = from + (y - from) * e;
      scale = 0.45 + 0.55 * e;
    }
    if (L.state === 'out') scale = 1 - 0.35 * clamp(L.st / 1.8, 0, 1);
    // music: bob on the beat (alternating lanterns bob opposite ways)
    if (L.bass) {
      y += (L.seed % 2 < 1 ? -1 : 1) * L.bass * 14;
      scale *= 1 + L.bass * 0.03;
    }
    return { x: L.x, y, scale };
  }

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    // drifting sky-lantern motes far below (tiny warm lights on the lake)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const mspr = glowSprite('255,170,80', 64);
    for (const m of this.motes) {
      ctx.globalAlpha = 0.25 + 0.2 * Math.sin(t * 2 + m.ph);
      ctx.drawImage(mspr, m.x - m.s, m.y - m.s, m.s * 2, m.s * 2);
    }
    ctx.restore();

    const order = this.lanterns.slice().sort((a, b) => (a.state === 'rise') - (b.state === 'rise'));
    // glows first (additive), then lantern bodies on top
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const gs = glowSprite('255,170,70', 128);
    for (const L of order) {
      const p = this._pos(L);
      const flick = 0.55 + 0.08 * Math.sin(t * 7.3 + L.seed) + 0.05 * Math.sin(t * 13.1 + L.seed * 2);
      ctx.globalAlpha = L.alpha * clamp(flick + L.glow * 0.4 + L.newT * 0.3 + (L.bass || 0) * 0.35, 0, 1);
      const r = (L.w * 0.95 + L.glow * 60) * p.scale;
      ctx.drawImage(gs, p.x - r, p.y - r * 0.85, r * 2, r * 1.7);
    }
    ctx.restore();

    for (const L of order) {
      const p = this._pos(L);
      const a = L.art;
      ctx.save();
      ctx.globalAlpha = L.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate((L.lane === 0 ? 0 : Math.PI) + Math.sin(t * 0.45 + L.seed) * 0.035 + L.spin);
      ctx.scale(p.scale, p.scale);
      // soft shadow on the water
      ctx.save();
      ctx.globalAlpha *= 0.55;
      ctx.drawImage(glowSprite('0,0,0', 64), -L.w * 0.62 + 22, -L.h * 0.7 + 30, L.w * 1.24, L.h * 1.4);
      ctx.restore();
      ctx.drawImage(a.canvas, -a.ox, -a.oy);
      if (L.glow > 0.02 || L.newT > 0) {
        // inner flare when nudged / new
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = L.alpha * clamp(L.glow * 0.35 + L.newT * 0.12, 0, 0.5);
        ctx.drawImage(glowSprite('255,230,170', 128), -L.w / 2, -L.h / 2, L.w, L.h);
      }
      ctx.restore();
      if (L.newT > 0.5 && L.state !== 'rise') {
        // "new" star sparkle above the lantern
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = (L.newT - 0.5) * 2 * (0.6 + 0.4 * Math.sin(t * 5));
        const sy = p.y + (L.lane === 0 ? -1 : 1) * (L.h / 2 + 6);
        ctx.drawImage(glowSprite('255,240,190', 64), p.x + L.w / 2 - 56, sy - 28, 56, 56);
        ctx.restore();
      }
    }
    this.fx.render(ctx);
    drawQrCards(ctx, this.app, 'Send a message to the table', t);
  }

  onEvent() {}
}

// ------------------------------------------------------------------------------- ticker

const tick = { id: null, start: -1, side: 0, dur: 10, k: 0, lastT: -1 };

// A slim "latest message" ribbon along one long edge (alternating edges), fading in and out.
// It sits on the LEFT part of the edge as seen from that side, clear of the menu pill in the middle.
// Safe to call every frame from any scene; draws nothing without messages.
export function drawGuestTicker(ctx, app, t) {
  const msgs = msgItems(app && app.net);
  if (!msgs.length) return;
  const { W, H } = app;
  const x0 = 34, x1 = W / 2 - 350, cy = H - 46, rh = 58;
  const pad = 18, icon = 40;
  const textX = x0 + pad + icon + 10, textW = x1 - pad - textX;
  if (t < tick.lastT || tick.start < 0) { tick.start = t; tick.k = 0; tick.id = null; }
  tick.lastT = t;
  // choose the message for this run (cycles the latest three, newest first)
  const pickMsg = () => msgs[msgs.length - 1 - (Math.floor(tick.k / 2) % Math.min(3, msgs.length))];
  let m = msgs.find((x) => x.id === tick.id);
  if (!m || t - tick.start > tick.dur) {
    if (m) { tick.k++; tick.start = t; }
    m = pickMsg();
    tick.id = m.id;
    tick.side = tick.k % 2;
    ctx.save();
    ctx.font = `800 28px ${TEXT_FONT}`;
    const nameW = ctx.measureText((m.name || 'Guest') + ':  ').width;
    ctx.font = `600 28px ${TEXT_FONT}`;
    const full = nameW + ctx.measureText(m.text).width;
    ctx.restore();
    tick.over = Math.max(0, full - textW);
    tick.dur = Math.max(10, 2.5 + tick.over / 60 + 3);
  }
  const lt = t - tick.start;
  const a = clamp(Math.min(lt / 0.8, (tick.dur - lt) / 0.8), 0, 1);
  if (a <= 0) return;
  const scroll = tick.over > 0 ? clamp((lt - 2) * 60, 0, tick.over) : 0;

  ctx.save();
  if (tick.side === 1) { ctx.translate(W, H); ctx.rotate(Math.PI); }
  ctx.globalAlpha = a;
  ctx.translate(0, (1 - a) * 20);
  // ribbon
  const grd = ctx.createLinearGradient(x0, 0, x1, 0);
  grd.addColorStop(0, 'rgba(40,18,6,0.88)');
  grd.addColorStop(1, 'rgba(14,12,30,0.88)');
  rrect(ctx, x0, cy - rh / 2, x1 - x0, rh, rh / 2);
  ctx.fillStyle = grd;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,200,120,0.75)';
  ctx.stroke();
  // little lantern icon
  const ix = x0 + pad + icon / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = a * (0.7 + 0.2 * Math.sin(t * 6));
  ctx.drawImage(glowSprite('255,170,70', 64), ix - 34, cy - 34, 68, 68);
  ctx.restore();
  rrect(ctx, ix - 12, cy - 16, 24, 32, 9);
  ctx.fillStyle = '#ffc560';
  ctx.fill();
  ctx.fillStyle = '#7a3b1c';
  ctx.fillRect(ix - 8, cy - 18, 16, 4);
  ctx.fillRect(ix - 8, cy + 14, 16, 4);
  // text (clipped, scrolls when long)
  ctx.save();
  ctx.beginPath();
  ctx.rect(textX, cy - rh / 2, textW, rh);
  ctx.clip();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const name = (m.name || 'Guest') + ':  ';
  ctx.font = `800 28px ${TEXT_FONT}`;
  const nameW = ctx.measureText(name).width;
  ctx.fillStyle = '#ffd27a';
  ctx.fillText(name, textX - scroll, cy + 1);
  ctx.font = `600 28px ${TEXT_FONT}`;
  ctx.fillStyle = '#fff6e6';
  ctx.fillText(m.text, textX - scroll + nameW, cy + 1);
  ctx.restore();
  ctx.restore();
}
