// MEMORY LANE (was Party Photos + Guest Wall)
// Photos and notes guests send from their phones (docs/guest.html over the internet: app.net) become
// polaroids and handwritten note cards circling the table on two slow carousels that turn opposite ways, each photo slowly
// spinning and bobbing, so everyone round the island sees every photo come past. Each photo appears
// several times (fewer copies as more photos arrive) so the table is always full. Nothing enlarges by
// itself: a hand hovering over a polaroid makes it grow, a tap expands it big in the middle (sender's
// name on the strip), and tapping it again closes it. New photos pop in at the edge with a flash.
// QR cards in two corners invite guests to send photos. Up to 40 polaroids stay on the table.

import { Sparkles, glowSprite, textBothSides, clamp, rand, groove } from '../fx.js';
import { sfx } from '../sfx.js';
import { drawQrCards, qrCardRects, HAND_FONT, TEXT_FONT, fitBlock } from './guestwall.js';

const MAX_ON_TABLE = 40;
const HOLD = 9; // seconds a tapped photo stays expanded (tap it again to close)
const MOVE = 0.9; // glide in / out time
const BIG = 590; // featured photo square size (px)

const isReady = (img) => !!(img && img.complete && img.naturalWidth > 0);
const isNote = (item) => item && item.type === 'message';
const itemReady = (item) => isNote(item) || isReady(item.img);
// photos and guest notes together, oldest first
const photoItems = (net) => {
  if (!net) return [];
  const ph = Array.isArray(net.photos) ? net.photos : [], ms = Array.isArray(net.messages) ? net.messages : [];
  return ph.concat(ms.map((m) => (m.type ? m : { ...m, type: 'message' }))).filter((p) => p && !p.hidden).sort((a, b) => (a.t || 0) - (b.t || 0));
};
// Notes and captions: a clean italic serif (the handwriting fonts differ a lot between machines).
const NOTE_FONT = 'Georgia, "Times New Roman", serif';
const NOTE_PAPERS = [['#fff6dc', '#f3dfa8', '#b07a1c'], ['#fdeef0', '#f2c9d2', '#a2455b'], ['#eef5ff', '#c9dcf5', '#3d5f92'], ['#f4f0ff', '#d9cff5', '#5d4b9a']];

// A handwritten note card the same size as a polaroid: tinted paper, a strip of gold tape, the message
// in a handwriting font, and the sender's name at the bottom.
function makeNote(text, name, size, seed = 0) {
  const m = Math.round(size * 0.06), strip = Math.round(size * 0.27);
  const w = size + m * 2, h = size + m + strip;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const P = NOTE_PAPERS[Math.abs(seed) % NOTE_PAPERS.length];
  const paper = g.createLinearGradient(0, 0, w, h);
  paper.addColorStop(0, P[0]); paper.addColorStop(1, P[1]);
  g.fillStyle = paper; g.fillRect(0, 0, w, h);
  // faint ruled lines
  g.strokeStyle = 'rgba(80,90,130,0.12)'; g.lineWidth = Math.max(1, size / 220);
  for (let y = m + size * 0.2; y < h - strip * 0.6; y += size * 0.12) { g.beginPath(); g.moveTo(m, y); g.lineTo(w - m, y); g.stroke(); }
  // gold tape
  g.save(); g.translate(w / 2, m * 0.6); g.rotate(-0.05);
  g.fillStyle = 'rgba(232,190,90,0.75)'; g.fillRect(-size * 0.2, -m * 0.7, size * 0.4, m * 1.6); g.restore();
  // the message
  g.fillStyle = P[2]; g.textAlign = 'center'; g.textBaseline = 'middle';
  const b = fitBlock(g, `\u201c${text}\u201d`, size * 0.86, size * 0.86, { max: Math.round(size * 0.15), min: Math.round(size * 0.075), weight: 'italic 700', family: NOTE_FONT, lh: 1.2 });
  g.font = b.font;
  const y0 = m + size / 2 - ((b.lines.length - 1) * b.lh) / 2 + size * 0.03;
  b.lines.forEach((l, i) => g.fillText(l, w / 2, y0 + i * b.lh));
  g.font = `italic 700 ${Math.round(strip * 0.4)}px Georgia, serif`;
  g.fillStyle = 'rgba(40,40,60,0.8)';
  g.fillText('\u2014 ' + (name || 'A guest'), w / 2, h - strip * 0.45);
  return c;
}

// Cover-crop an image into a square canvas.
function coverSquare(img, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = Math.min(iw, ih);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (iw - s) / 2, (ih - s) / 2, s, s, 0, 0, size, size);
  return c;
}

// Which way to turn something so it reads upright for the person at the nearest table edge
// (bottom 0, top PI, left end +PI/2, right end -PI/2). The short ends win only when the hand is
// clearly closer to them than to a long side.
function edgeRot(x, y, W, H) {
  const dL = x, dR = W - x, dT = y, dB = H - y;
  const dEnd = Math.min(dL, dR), dSide = Math.min(dT, dB);
  if (dEnd < dSide * 0.8) return dL < dR ? Math.PI / 2 : -Math.PI / 2;
  return dB <= dT ? 0 : Math.PI;
}

// A polaroid: white card, square photo (or a frosty blank for placeholders), name on the strip.
function makePolaroid(photo, name, size, { frost = false, caption = '' } = {}) {
  const m = Math.round(size * 0.06), strip = Math.round(size * (caption ? 0.44 : 0.27));
  const w = size + m * 2, h = size + m + strip;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const paper = g.createLinearGradient(0, 0, w, h);
  paper.addColorStop(0, frost ? 'rgba(235,245,255,0.82)' : '#fbf8f1');
  paper.addColorStop(1, frost ? 'rgba(200,222,245,0.78)' : '#ece5d6');
  g.fillStyle = paper;
  g.fillRect(0, 0, w, h);
  if (frost) {
    const fg = g.createLinearGradient(m, m, m + size, m + size);
    fg.addColorStop(0, 'rgba(150,190,230,0.55)');
    fg.addColorStop(1, 'rgba(80,120,170,0.55)');
    g.fillStyle = fg;
    g.fillRect(m, m, size, size);
    // frost crystals
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = Math.max(1.5, size / 120);
    for (let i = 0; i < 22; i++) {
      const x = m + Math.random() * size, y = m + Math.random() * size, r = size * rand(0.03, 0.09);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI + Math.random() * 0.2;
        g.beginPath();
        g.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
        g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        g.stroke();
      }
    }
    // camera glyph
    g.fillStyle = 'rgba(255,255,255,0.85)';
    const cx = m + size / 2, cy = m + size / 2, s = size * 0.2;
    g.beginPath();
    g.roundRect ? g.roundRect(cx - s, cy - s * 0.65, s * 2, s * 1.4, s * 0.25) : g.rect(cx - s, cy - s * 0.65, s * 2, s * 1.4);
    g.fill();
    g.fillRect(cx - s * 0.4, cy - s * 0.85, s * 0.8, s * 0.3);
    g.fillStyle = 'rgba(90,130,180,0.9)';
    g.beginPath();
    g.arc(cx, cy + s * 0.05, s * 0.45, 0, Math.PI * 2);
    g.fill();
  } else if (photo) {
    g.drawImage(photo, m, m, size, size);
    // slight inner shadow + gloss
    const gl = g.createLinearGradient(m, m, m + size, m + size);
    gl.addColorStop(0, 'rgba(255,255,255,0.10)');
    gl.addColorStop(0.5, 'rgba(255,255,255,0)');
    gl.addColorStop(1, 'rgba(0,0,0,0.12)');
    g.fillStyle = gl;
    g.fillRect(m, m, size, size);
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = 1.5;
    g.strokeRect(m, m, size, size);
  }
  if (caption) {
    // a written caption on the strip, signed underneath
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.translate(w / 2, size + m + strip * 0.4);
    g.rotate(-0.02);
    const cb = fitBlock(g, caption, size * 0.94, strip * 0.56, { max: Math.round(size * 0.085), min: Math.round(size * 0.05), weight: 'italic 700', family: NOTE_FONT, lh: 1.15 });
    g.font = cb.font;
    g.fillStyle = '#1d2a52';
    cb.lines.forEach((l, i) => g.fillText(l, 0, (i - (cb.lines.length - 1) / 2) * cb.lh));
    g.font = `italic 600 ${Math.round(size * 0.055)}px ${NOTE_FONT}`;
    g.fillStyle = 'rgba(29,42,82,0.75)';
    g.fillText('\u2014 ' + (name || 'A guest'), 0, strip * 0.4);
    g.restore();
  } else if (name) {
    g.save();
    g.translate(w / 2, size + m + strip * 0.52);
    g.rotate(-0.025);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const fb = fitBlock(g, name, size * 0.92, strip * 0.8, { max: Math.round(strip * 0.6), min: Math.round(strip * 0.3), weight: 700, family: HAND_FONT, lh: 1.05 });
    g.font = fb.font;
    g.fillStyle = frost ? 'rgba(40,70,110,0.85)' : '#1d2a52';
    g.fillText(fb.lines[0], 0, 0);
    g.restore();
  }
  return c;
}

export default class PhotoGlobeScene {
  static id = 'photoglobe';
  static title = 'Memory Lane';
  static kind = 'ambient';
  static backdrop = { image: 'bg-gifts.jpg', fx: 'still', dim: 0.55, snow: 0.12, veil: 0.3, atmos: [0.16, 0.09, 0.04], vignette: 0.55, edgeFrost: 0.2 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.fx = new Sparkles();
    this.bokeh = Array.from({ length: 26 }, () => ({ x: rand(0, this.W), y: rand(0, this.H), r: rand(14, 40), ph: rand(0, 6.28), v: rand(0.3, 0.9) }));
    // keep out of the QR cards and the menu / rules pills in the middle of each long edge
    this.zones = qrCardRects(this.W, this.H).concat([
      { x: this.W / 2 - 330, y: 0, w: 660, h: 110 },
      { x: this.W / 2 - 330, y: this.H - 110, w: 660, h: 110 },
    ]);
    this.reset();
  }

  reset() {
    // New Year's: photos circle over a night-sky fireworks backdrop instead of the gift-wrap table.
    const nye = (this.app.config.theme || 'newyear') !== 'christmas';
    if (nye !== this.nye) {
      this.nye = nye;
      const B = PhotoGlobeScene.backdrop;
      this.app.backdrop?.tweak?.(nye ? { image: 'bg-fireworks.jpg', dim: 0.5, veil: 0.35, atmos: [0.08, 0.06, 0.1] } : { image: B.image, dim: B.dim, veil: B.veil, atmos: B.atmos });
    }
    this.time = 0;
    this.cards = [];
    this.known = null;
    this.feat = null; // { card, t, rot, from }
    this.returning = []; // featured cards gliding back
    this.side = 0;
    this.flash = 0;
    this.touchCool = 0;
    this.placeholders = [];
    this.lastFeat = new Map();
    this.queue = [];
  }

  // ---------------------------------------------------------------- cards

  _cardSize() {
    const n = Math.max(1, this.cards.length);
    return clamp(Math.sqrt((this.W * this.H * 0.3) / (n * 1.25)), 130, 215);
  }

  _spawnPos() {
    for (let k = 0; k < 30; k++) {
      const x = rand(160, this.W - 160), y = rand(150, this.H - 150);
      if (!this._inZone(x, y, 120)) return { x, y };
    }
    return { x: this.W / 2, y: this.H / 2 };
  }

  _inZone(x, y, pad) {
    return this.zones.some((z) => x > z.x - pad && x < z.x + z.w + pad && y > z.y - pad && y < z.y + z.h + pad);
  }

  _addCard(item, fresh) {
    const p = this._spawnPos();
    const card = {
      item, id: item.id, x: p.x, y: p.y, vx: rand(-10, 10), vy: rand(-10, 10),
      rot: (this.cards.length % 2 ? Math.PI : 0) + rand(-0.25, 0.25), spinV: rand(-0.02, 0.02),
      art: null, size: 0, born: this.time, ph: rand(0, 6.28), dwell: 0, appear: fresh ? 0 : 1,
    };
    this.cards.push(card);
    // keep the table to MAX_ON_TABLE: drop the least recently featured older photo
    const base = this.cards.filter((c) => !c.dup);
    if (base.length > MAX_ON_TABLE) {
      const newest = new Set(base.slice(-8).map((c) => c.id));
      const victims = base.filter((c) => !newest.has(c.id) && (!this.feat || this.feat.card.id !== c.id));
      victims.sort((a, b) => (this.lastFeat.get(a.id) ?? a.born) - (this.lastFeat.get(b.id) ?? b.born));
      if (victims[0]) { const id = victims[0].id; this.cards = this.cards.filter((c) => c.id !== id); }
    }
    return card;
  }

  _art(card, size) {
    if (!card.art || Math.abs(card.size - size) > 30) {
      if (!itemReady(card.item)) return null;
      if (isNote(card.item)) card.art = makeNote(card.item.text || '', card.item.name, Math.round(size), (card.copy || 0) + String(card.id).length);
      else {
        card.photo = card.photo || coverSquare(card.item.img, 360);
        card.art = makePolaroid(card.photo, card.item.name || 'A guest', Math.round(size), { caption: card.item.text || '' });
      }
      card.size = size;
    }
    return card.art;
  }

  _bigArt(card) {
    if (!card.big) {
      if (!itemReady(card.item)) return null;
      card.big = isNote(card.item) ? makeNote(card.item.text || '', card.item.name, BIG, String(card.id).length) : makePolaroid(coverSquare(card.item.img, BIG), card.item.name || 'A guest', BIG, { caption: card.item.text || '' });
    }
    return card.big;
  }

  // ---------------------------------------------------------------- feed

  _syncFeed() {
    const net = this.app.net;
    const photos = photoItems(net);
    const ids = new Set(photos.map((p) => p.id));
    // hidden by the host / gone
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (!ids.has(c.id)) {
        if (this.feat && this.feat.card === c) this.feat = null;
        this.returning = this.returning.filter((r) => r.back !== c);
        this.cards.splice(i, 1);
      }
    }
    if (this.known === null) {
      if (!net) return;
      this.known = new Set();
      // initial table: the newest MAX_ON_TABLE photos, no fanfare
      for (const p of photos) this.known.add(p.id);
      for (const p of photos.slice(-MAX_ON_TABLE)) this.queue.push({ item: p, fresh: false });
    } else {
      for (const p of photos) if (!this.known.has(p.id)) { this.known.add(p.id); this.queue.push({ item: p, fresh: true }); }
    }
    // add photos once their image has loaded (fresh ones get the flash)
    let built = 0;
    for (let i = 0; i < this.queue.length && built < 2; i++) {
      const q = this.queue[i];
      if (!ids.has(q.item.id)) { this.queue.splice(i--, 1); continue; }
      if (!itemReady(q.item)) continue;
      this.queue.splice(i--, 1);
      built++;
      const card = this._addCard(q.item, q.fresh);
      if (q.fresh) this._arrive(card);
    }
    this._dupes();
  }

  // Copies of each photo so the rings stay full: about 18 cards in all, at most 4 of one photo, 40 total.
  _dupes() {
    const base = this.cards.filter((c) => !c.dup);
    const n = base.length;
    const copies = n ? clamp(Math.ceil(18 / n), 1, Math.max(1, Math.min(4, Math.floor(40 / n)))) : 0;
    const ids = new Set(base.map((c) => c.id));
    const before = this.cards.length;
    this.cards = this.cards.filter((c) => !c.dup || (ids.has(c.id) && c.copy < copies));
    let changed = this.cards.length !== before;
    for (const b of base) for (let k = 1; k < copies; k++) {
      if (this.cards.some((c) => c.id === b.id && c.copy === k)) continue;
      const p = this._spawnPos();
      this.cards.push({ item: b.item, id: b.id, dup: true, copy: k, born: b.born, x: p.x, y: p.y, vx: 0, vy: 0, rot: rand(0, 6.28), ph: rand(0, 6.28), art: null, size: 0, appear: 0, dwell: 0, hov: 0 });
      changed = true;
    }
    if (changed) {
      // copies of one photo end up spread round the rings, not side by side
      this.cards.sort((a, b) => (a.copy || 0) - (b.copy || 0) || a.born - b.born);
      if (this.feat && !this.cards.includes(this.feat.card)) this.feat = null;
      this.returning = this.returning.filter((r) => this.cards.includes(r.back));
    }
  }

  _arrive(card) {
    // pops in at a long edge with a flash and flies into the rings (nothing enlarges by itself)
    const side = Math.random() < 0.5 ? 0 : 1;
    card.x = rand(400, this.W - 400); card.y = side ? -120 : this.H + 120; card.vx = 0; card.vy = 0;
    this.flash = Math.max(this.flash, 0.6);
    sfx.play('pop', { x: card.x / this.W, vol: 0.7, pitch: 1.6 });
    sfx.play('sparkle', { x: card.x / this.W, vol: 0.5 });
    this.fx.burst(card.x, side ? 40 : this.H - 40, { count: 36, color: '255,250,230', speed: 380, life: 0.9, size: 26 });
  }

  _feature(card, from = null, by = null) {
    if (this.feat && this.feat.card === card) return;
    if (this.feat) this.returning.push({ ...this._featPose(), t: 0, back: this.feat.card });
    this.returning = this.returning.filter((r) => r.back !== card);
    // face whoever tapped it (the hand's side of the table); new arrivals alternate sides
    let rot;
    if (by) rot = edgeRot(by.x, by.y, this.W, this.H);
    else { rot = this.side === 0 ? 0 : Math.PI; this.side ^= 1; }
    const s0 = (card.size || this._cardSize()) / BIG;
    this.feat = { card, t: 0, rot, from: from || { x: card.x, y: card.y, rot: card.rot, s: s0 } };
    this.lastFeat.set(card.id, this.time);
  }

  // Current pose of the featured photo (centre, scale relative to BIG, rotation).
  _featPose() {
    const f = this.feat;
    if (!f) return null;
    const k = clamp(f.t / MOVE, 0, 1);
    const e = 1 - Math.pow(1 - k, 3);
    let dr = f.rot - f.from.rot;
    dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    const pulse = groove.on ? 1 + groove.bass * 0.025 : 1;
    return {
      x: f.from.x + (this.W / 2 - f.from.x) * e,
      y: f.from.y + (this.H / 2 - f.from.y) * e,
      rot: f.from.rot + dr * e,
      s: (f.from.s + (1 - f.from.s) * e) * pulse,
    };
  }

  // ---------------------------------------------------------------- update

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.fx.update(dt);
    this.flash = Math.max(0, this.flash - dt * 1.8);
    this.touchCool -= dt;
    this._syncFeed();
    const size = this._cardSize();
    const empty = this.cards.length === 0;

    // placeholders (frosty blank frames) only while the table is empty
    if (empty && !this.placeholders.length) {
      for (let i = 0; i < 5; i++) {
        const p = this._spawnPos();
        this.placeholders.push({ x: p.x, y: p.y, vx: rand(-12, 12), vy: rand(-8, 8), rot: (i % 2 ? Math.PI : 0) + rand(-0.3, 0.3), spinV: rand(-0.03, 0.03), ph: rand(0, 6), art: makePolaroid(null, i % 2 ? 'your photo here' : 'snap & send!', 200, { frost: true }), a: 0 });
      }
    }
    for (const p of this.placeholders) p.a = clamp(p.a + (empty ? dt : -dt * 1.5), 0, 1);
    if (!empty && this.placeholders.every((p) => p.a <= 0)) this.placeholders = [];

    // featured cycle
    // a featured photo (new arrival or touched) stays big for a moment, then flies back to its ring
    if (this.feat) {
      this.feat.t += dt;
      if (this.feat.t > HOLD) {
        this.returning.push({ ...this._featPose(), t: 0, back: this.feat.card });
        this.feat = null;
      }
    }
    for (let i = this.returning.length - 1; i >= 0; i--) {
      this.returning[i].t += dt;
      if (this.returning[i].t >= MOVE) this.returning.splice(i, 1);
    }

    // touches: tap a polaroid to expand it; tap the expanded one to close it
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    const half = size * 0.6;
    if (this.feat && this.feat.t > 0.8 && this.touchCool <= 0 && touches.some((b) => Math.abs(b.x - W / 2) < BIG * 0.55 && Math.abs(b.y - H / 2) < BIG * 0.6)) {
      this.returning.push({ ...this._featPose(), t: 0, back: this.feat.card });
      this.feat = null;
      this.touchCool = 0.8;
      sfx.play('whoosh', { x: 0.5, vol: 0.4 });
    }
    // hover: a hand above a polaroid makes it grow (and slows its spin)
    const hands = field.hovers.concat(field.touches).map((t) => ({ x: t.x * W, y: t.y * H }));
    for (const c of this.cards) {
      const near = hands.some((b) => (b.x - c.x) ** 2 + (b.y - c.y) ** 2 < (size * 0.65) ** 2);
      c.hov = clamp((c.hov || 0) + (near ? dt * 4 : -dt * 2.5), 0, 1);
    }
    for (const c of this.cards) {
      let hit = false;
      for (const b of touches) {
        const dx = b.x - c.x, dy = b.y - c.y;
        if (dx * dx + dy * dy < (half + 20) ** 2) {
          hit = true;
          const d = Math.hypot(dx, dy) || 1;
          c.vx -= (dx / d) * 30 * dt;
          c.vy -= (dy / d) * 30 * dt;
        }
      }
      c.dwell = hit ? c.dwell + dt : Math.max(0, c.dwell - dt * 2);
      if (hit && !c.tapBy) c.tapBy = touches.reduce((m, b) => ((b.x - c.x) ** 2 + (b.y - c.y) ** 2 < (m.x - c.x) ** 2 + (m.y - c.y) ** 2 ? b : m));
      if (!hit && c.dwell <= 0) c.tapBy = null;
      // a quick tap is enough (a click or a fingertip touch lasts ~0.1 s)
      if (c.dwell > 0.05 && this.touchCool <= 0 && (!this.feat || this.feat.card !== c)) {
        this.touchCool = 1.0;
        const by = c.tapBy; c.tapBy = null;
        c.dwell = 0;
        sfx.play('pop', { x: c.x / W, vol: 0.7 });
        this.fx.burst(c.x, c.y, { count: 24, color: '255,230,170', speed: 260, life: 0.9, size: 24 });
        this._feature(c, null, by);
      }
    }

    // carousels: every photo has a slot on one of two rings that turn opposite ways; it springs
    // toward its moving slot, spins slowly and bobs. (Placeholders below keep the old gentle drift.)
    this._orbit(dt, size);

    // drift: gentle wander, spread apart, stay on the table and off the QR cards
    const all = this.placeholders;
    for (const c of all) {
      c.vx += Math.sin(this.time * 0.13 + c.ph * 3) * 4 * dt;
      c.vy += Math.cos(this.time * 0.11 + c.ph * 5) * 4 * dt;
      if (c.appear !== undefined && c.appear < 1) c.appear = Math.min(1, c.appear + dt / 1.2);
    }
    const minD = size * 1.0;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 < minD * minD && d2 > 0.01) {
          const d = Math.sqrt(d2), f = (1 - d / minD) * 40 * dt;
          a.vx -= (dx / d) * f; a.vy -= (dy / d) * f;
          b.vx += (dx / d) * f; b.vy += (dy / d) * f;
        }
      }
    }
    const mx = size * 0.55, my = size * 0.65;
    for (const c of all) {
      if (c.x < mx) c.vx += (mx - c.x) * 0.8 * dt;
      if (c.x > W - mx) c.vx -= (c.x - (W - mx)) * 0.8 * dt;
      if (c.y < my) c.vy += (my - c.y) * 0.8 * dt;
      if (c.y > H - my) c.vy -= (c.y - (H - my)) * 0.8 * dt;
      for (const z of this.zones) {
        const pad = size * 0.55;
        if (c.x > z.x - pad && c.x < z.x + z.w + pad && c.y > z.y - pad && c.y < z.y + z.h + pad) {
          const zx = z.x + z.w / 2, zy = z.y + z.h / 2;
          c.vx += Math.sign(c.x - zx) * 30 * dt;
          c.vy += Math.sign(c.y - zy) * 30 * dt;
        }
      }
      const sp = Math.hypot(c.vx, c.vy), max = 26;
      if (sp > max) { c.vx *= max / sp; c.vy *= max / sp; }
      c.vx *= Math.exp(-0.25 * dt);
      c.vy *= Math.exp(-0.25 * dt);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.spinV * dt;
    }
  }

  _orbit(dt, size) {
    const { W, H } = this, n = this.cards.length;
    if (!n) return;
    this.spinA = (this.spinA || 0) + dt * 0.045;
    this.spinB = (this.spinB || 0) - dt * 0.07;
    // outer ring takes most photos; the inner ring starts once there are 5+
    const inner = n >= 5 ? Math.round(n * 0.35) : 0, outer = n - inner;
    const breathe = 1 + 0.03 * Math.sin(this.time * 0.2);
    this.cards.forEach((c, i) => {
      const onInner = i >= outer, k = onInner ? i - outer : i, m = onInner ? inner : outer;
      const a = (k / m) * Math.PI * 2 + (onInner ? this.spinB + 0.5 : this.spinA);
      const rx = (onInner ? W * 0.19 : W * 0.38) * breathe, ry = (onInner ? H * 0.14 : H * 0.31) * breathe;
      const bob = Math.sin(this.time * 0.6 + c.ph) * 10;
      const tx = W / 2 + Math.cos(a) * rx, ty = H / 2 + Math.sin(a) * ry + bob;
      // spring toward the slot (so new or returning photos fly in smoothly)
      const kx = tx - c.x, ky = ty - c.y;
      c.vx += (kx * 2.2 - c.vx * 2.4) * dt;
      c.vy += (ky * 2.2 - c.vy * 2.4) * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      // a slow full turn now and then, so both sides of the table get the right way up
      c.spin = c.spin || (Math.random() < 0.5 ? -1 : 1) * rand(0.12, 0.22);
      c.rot += c.spin * dt * (1 - 0.85 * (c.hov || 0));
      if (c.appear !== undefined && c.appear < 1) c.appear = Math.min(1, c.appear + dt / 1.2);
    });
  }

  // ---------------------------------------------------------------- render

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    const size = this._cardSize();

    // warm fairy-light bokeh
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const bs = glowSprite('255,190,110', 64);
    for (const b of this.bokeh) {
      ctx.globalAlpha = 0.1 + 0.08 * Math.sin(t * b.v + b.ph) + (groove.on ? groove.bass * 0.12 : 0);
      ctx.drawImage(bs, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
    }
    ctx.restore();

    // placeholders
    for (const p of this.placeholders) {
      if (p.a <= 0) continue;
      this._drawCard(ctx, p.art, p.x, p.y, p.rot + Math.sin(t * 0.4 + p.ph) * 0.03, 1, p.a * 0.85, 0);
    }

    // table polaroids (featured / returning ones are drawn later)
    const busy = new Set(this.returning.map((r) => r.back).filter(Boolean));
    if (this.feat) busy.add(this.feat.card);
    const order = this.cards.slice().sort((a, b) => (a.hov || 0) - (b.hov || 0));
    for (const c of order) {
      if (busy.has(c)) continue;
      const art = this._art(c, size * 1.5); // drawn sharper than needed so a hovered card stays crisp
      if (!art) continue;
      const pulse = groove.on ? 1 + groove.bass * 0.05 * (0.5 + 0.5 * Math.sin(c.ph * 7)) : 1;
      const k = c.appear ?? 1;
      const h = c.hov || 0, grow = 1 + 0.6 * h * h * (3 - 2 * h);
      const s = (size / c.size) * pulse * (0.6 + 0.4 * k) * grow;
      this._drawCard(ctx, art, c.x, c.y, c.rot, s, k, Math.max(c.dwell / 0.18, h * 0.6));
    }

    // cards gliding back to the table
    for (const r of this.returning) {
      const c = r.back;
      if (!c) continue;
      const art = this._art(c, size);
      if (!art) continue;
      const k = clamp(r.t / MOVE, 0, 1), e = k * k * (3 - 2 * k);
      const big = this._bigArt(c);
      // shrink the big polaroid from the centre to the card's place
      const s1 = (size + size * 0.12) / (big ? big.width : 1);
      const x = r.x + (c.x - r.x) * e, y = r.y + (c.y - r.y) * e;
      let dr = c.rot - r.rot;
      dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      const rot = r.rot + dr * e;
      if (big) this._drawCard(ctx, big, x, y, rot, r.s + (s1 - r.s) * e, 1, 0);
    }

    // featured
    if (this.feat) {
      const f = this.feat;
      const p = this._featPose();
      const big = this._bigArt(f.card);
      const k = clamp(f.t / MOVE, 0, 1);
      // dim the table around it
      ctx.save();
      ctx.globalAlpha = 0.55 * k;
      ctx.drawImage(glowSprite('0,0,0', 128), W / 2 - 620, H / 2 - 620, 1240, 1240);
      ctx.restore();
      if (big) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 * k + (groove.on ? groove.bass * 0.2 : 0);
        const gr = 520 * p.s;
        ctx.drawImage(glowSprite('255,215,150', 128), p.x - gr, p.y - gr, gr * 2, gr * 2);
        ctx.restore();
        this._drawCard(ctx, big, p.x, p.y, p.rot, p.s, 1, 0);
      }
    }

    // empty-state invitation
    if (this.placeholders.length && this.cards.length === 0) {
      const a = Math.max(...this.placeholders.map((p) => p.a));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite('0,0,0', 128), W / 2 - 560, H / 2 - 330, 1120, 660);
      textBothSides(ctx, 'Send your party photos!', W / 2, H / 2, 125, { font: `800 64px ${TEXT_FONT}`, color: '#fff3dc', glow: 'rgba(255,170,80,0.9)' });
      textBothSides(ctx, 'Scan the code in the corner 📸', W / 2, H / 2, 48, { font: `600 34px ${TEXT_FONT}`, color: '#ffd9a0' });
      ctx.restore();
    }

    this.fx.render(ctx);
    drawQrCards(ctx, this.app, 'Send a photo or a note to the table', t);

    if (this.flash > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.flash * this.flash * 0.7;
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  _drawCard(ctx, art, x, y, rot, s, alpha, hot) {
    const w = art.width * s, h = art.height * s;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);
    // shadow
    ctx.save();
    ctx.globalAlpha = alpha * 0.6;
    ctx.drawImage(glowSprite('0,0,0', 64), -w * 0.62 + w * 0.05, -h * 0.62 + h * 0.06, w * 1.24, h * 1.24);
    ctx.restore();
    if (hot > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, hot) * 0.8;
      ctx.drawImage(glowSprite('255,220,140', 64), -w * 0.75, -h * 0.75, w * 1.5, h * 1.5);
      ctx.restore();
    }
    ctx.drawImage(art, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  onEvent() {}
}
