// APRÈS DISCO — a 70s ski-lodge disco floor seen from above (photo backdrop: black glass tiles,
// wood and orange shag at the edges). A 16 x 8 light-up floor plays patterns that change every bar
// and chase on every beat (an internal 112 BPM groove, or the real music in Music mode: EQ bars from
// the spectrum, rings, diagonals, snakes, sparkles). Hands light the tiles they touch and send colour
// ripples rolling outward. A real 3D mirror ball (rotating faceted sphere, lit per facet) hangs over
// the middle and sweeps a field of light specks across the floor; neon tubes and marquee bulbs
// chase around the edge.
// BUILD: tap a tile to pin a note on it. A playhead sweeps the floor (one column per half beat) and
// every pinned tile it crosses flashes, ripples and plays its note (rows = a pentatonic scale), so
// guests compose a loop together on the floor. Tap a pinned tile again to clear it.
// HOVER: the mirror ball finds your hand (a spot and a swirl of light specks), and the tile under
// your fingertips shows a ghost of the note a tap would pin (its colour, a breathing frame) or, on a
// pinned tile, a ghost cross for "tap to clear".
// Cups become spotlights sweeping coloured beams across the tiles.
// Drop: an 8-beat strobe of alternating colour checkers (never white, at most ~3 changes a second).

import { clamp, rand, glowSprite } from '../fx.js';
import { sfx } from '../sfx.js';
import { TouchTracker, BeatClock, haloTextBoth, canvas, TAU } from './colorado-common.js';
import { Hands } from './hands.js';

const COLS = 16, ROWS = 8;
const X0 = 70, X1 = 1850, Y0 = 96, Y1 = 886;
const PW = (X1 - X0) / COLS, PH = (Y1 - Y0) / ROWS;
const PAL = [[255, 120, 30], [255, 50, 160], [170, 70, 255], [40, 220, 255], [255, 225, 40], [120, 255, 80], [255, 60, 60], [60, 110, 255]];
const SETS = [[0, 1, 4], [3, 2, 1], [5, 3, 7], [6, 0, 4], [1, 2, 3], [4, 5, 0]];
const PATTERNS = ['checker', 'eq', 'rings', 'diag', 'snake', 'sparkle', 'chevron', 'eq', 'columns'];
const NOTES = [2.0, 1.667, 1.5, 1.25, 1.125, 1.0, 0.833, 0.75];

export default class DiscoScene {
  static id = 'disco';
  static cupArt = true;
  static title = 'Après Disco';
  static kind = 'ambient';
  static backdrop = { image: 'bg-disco.jpg', fx: 'still', dim: 0.55, snow: 0, veil: 0.22, atmos: [0.06, 0.03, 0.08], vignette: 0.45, glow: [1, 0.6, 0.9] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.tracker = new TouchTracker(this.W, this.H);
    this.clock = new BeatClock(112);
    this.tileSpr = PAL.map(makeTile);
    this.baseTile = makeBaseTile();
    this.frame = makeNeonFrame(this.W, this.H);
    this.facets = makeFacets();
    this.specks = Array.from({ length: 150 }, () => ({ a: rand(0, TAU), r: rand(140, 1050), s: rand(12, 26), tw: rand(0, TAU), c: Math.random() < 0.75 ? '255,255,255' : null }));
    this.bulbs = makeBulbs(this.H);
    this.reset();
  }

  reset() {
    this.time = 0;
    this.light = new Float32Array(COLS * ROWS);
    this.lightC = new Uint8Array(COLS * ROWS);
    this.pinned = new Int8Array(COLS * ROWS).fill(-1);
    this.flash = new Float32Array(COLS * ROWS);
    this.ripples = [];
    this.pattern = 'checker';
    this.set = SETS[0];
    this.bar = 0;
    this.step = -1;
    this.strobe = 0;
    this.strobeFlip = 0;
    this.lastFlip = -9;
    this.rot = 0;
    this.chase = 0;
    this.sparkle = new Float32Array(COLS * ROWS);
    this.handTile = new Map();
    this.titleT = 0;
    this.hands = new Hands();
  }

  tileAt(x, y) {
    const c = Math.floor((x - X0) / PW), r = Math.floor((y - Y0) / PH);
    return c >= 0 && c < COLS && r >= 0 && r < ROWS ? [c, r] : null;
  }

  ripple(c, r, ci, { life = 1.4, speed = 9, amt = 1 } = {}) {
    this.ripples.push({ c, r, ci, t: 0, life, speed, amt });
    if (this.ripples.length > 24) this.ripples.shift();
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.hands.update(dt, field, W, H);
    const beat = this.clock.update(dt, this.app.music);
    const music = beat.music;
    this.rot += dt * (0.35 + beat.bass * 0.6 + (this.strobe > 0 ? 0.8 : 0));

    if (beat.onBeat) {
      this.chase++;
      if (beat.count % 4 === 0) {
        this.bar++;
        this.pattern = PATTERNS[this.bar % PATTERNS.length];
        if (this.bar % 4 === 0) this.set = SETS[(this.bar / 4) % SETS.length];
      }
      if (this.strobe > 0) this.strobe--;
      for (let k = 0; k < (music ? 10 : 4); k++) this.sparkle[(Math.random() * COLS * ROWS) | 0] = 1;
    }
    if (beat.drop) { this.strobe = 8; sfx.play('cheer', { vol: 0.35 }); for (let k = 0; k < 4; k++) this.ripple((Math.random() * COLS) | 0, (Math.random() * ROWS) | 0, this.set[k % 3], { life: 2, speed: 12 }); }
    if (this.strobe > 0 && beat.onBeat && this.time - this.lastFlip > 0.34) { this.strobeFlip ^= 1; this.lastFlip = this.time; }

    // ---- sequencer playhead: one column per half beat
    const step = Math.floor((beat.count + beat.phase) * 2) % COLS;
    if (step !== this.step) {
      this.step = step;
      let notes = 0;
      for (let r = 0; r < ROWS; r++) {
        const i = r * COLS + step;
        if (this.pinned[i] < 0) continue;
        this.flash[i] = 1;
        this.ripple(step, r, this.pinned[i], { life: 0.7, speed: 7, amt: 0.8 });
        if (notes++ < 3) sfx.play(r < 4 ? 'chime' : 'pop', { x: (X0 + (step + 0.5) * PW) / W, vol: music ? 0.18 : 0.28, pitch: NOTES[r] });
      }
    }

    // ---- touches: taps pin/unpin, hands light tiles and ripple
    const tracked = this.tracker.update(dt, field.touches);
    const seen = new Set();
    for (const t of tracked) {
      const tile = this.tileAt(t.x, t.y);
      seen.add(t.id);
      if (!tile) continue;
      const [c, r] = tile, i = r * COLS + c;
      const ci = this.set[(c + r) % 3];
      if (t.down) {
        if (this.pinned[i] >= 0) { this.pinned[i] = -1; sfx.play('tick', { x: t.x / W, vol: 0.4 }); }
        else { this.pinned[i] = ci; this.flash[i] = 1; sfx.play(r < 4 ? 'chime' : 'pop', { x: t.x / W, vol: 0.35, pitch: NOTES[r] }); }
      }
      const prev = this.handTile.get(t.id);
      if (prev !== i) { this.handTile.set(t.id, i); this.ripple(c, r, ci, { amt: 0.9 }); }
      this.light[i] = 1;
      this.lightC[i] = ci;
    }
    for (const id of this.handTile.keys()) if (!seen.has(id)) this.handTile.delete(id);
    for (const h of this.hands.list) {
      h.tile = h.state === 'hover' ? this.tileAt(h.x, h.y) : null;
      if (h.tile) { const [c, r] = h.tile, i = r * COLS + c; this.light[i] = Math.max(this.light[i], 0.4 * h.hover); this.lightC[i] = this.set[(c + r) % 3]; }
    }
    // cups: spotlights light the tiles under their sweeping spot
    for (const cup of this.app.cups.cups) {
      const [sx, sy] = this.spotPos(cup);
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const tx = X0 + (c + 0.5) * PW, ty = Y0 + (r + 0.5) * PH;
        const q = 1 - Math.hypot(tx - sx, ty - sy) / 150;
        if (q > 0) { const i = r * COLS + c; if (q > this.light[i]) { this.light[i] = q; this.lightC[i] = this.cupColor(cup); } }
      }
    }

    const dec = Math.exp(-dt * 3.5);
    for (let i = 0; i < this.light.length; i++) { this.light[i] *= dec; this.flash[i] *= Math.exp(-dt * 5); this.sparkle[i] *= Math.exp(-dt * 4); }
    for (const rp of this.ripples) rp.t += dt;
    this.ripples = this.ripples.filter((rp) => rp.t < rp.life);
    this.titleT += dt;
  }

  cupColor(cup) {
    const n = typeof cup.id === 'number' ? cup.id : String(cup.id).length;
    return [1, 3, 4, 2][Math.abs(n) % 4];
  }

  spotPos(cup) {
    const a = this.time * 1.3 + (typeof cup.id === 'number' ? cup.id : 0) * 1.7 + this.chase * (this.clock.music ? 0.4 : 0);
    return [cup.x * this.W + Math.cos(a) * 200, cup.y * this.H + Math.sin(a) * 150];
  }

  // pattern brightness + colour for a tile
  patternAt(c, r) {
    const b = this.clock, n = this.chase, p = this.pattern, set = this.set;
    const cc = c - (COLS - 1) / 2, rr = r - (ROWS - 1) / 2;
    if (this.strobe > 0) return [(c + r + this.strobeFlip) % 2 ? 0.95 : 0.08, set[(c + r + this.strobeFlip) % 2 ? 0 : 1]];
    switch (p) {
      case 'checker': return [(c + r + n) % 2 ? 0.8 : 0.05, set[n % 3]];
      case 'diag': { const k = ((c + r - n * 2) % 8 + 8) % 8; return [k < 2 ? 0.9 : k < 3 ? 0.3 : 0, set[(c + r) % 3]]; }
      case 'rings': { const d = Math.round(Math.hypot(cc, rr * 1.5)); return [d % 4 === n % 4 ? 0.9 : 0.04, set[d % 3]]; }
      case 'eq': {
        // bars grow from both long edges toward the middle, so both sides read them
        const v = b.spectrum[Math.min(31, c * 2)] || 0, hgt = v * (ROWS / 2 + 0.5);
        const fromEdge = r < ROWS / 2 ? r : ROWS - 1 - r;
        return [fromEdge < hgt ? 0.9 : 0.03, fromEdge >= 3 ? set[2] : fromEdge >= 2 ? set[1] : set[0]];
      }
      case 'snake': { const N = COLS * ROWS, s = r * COLS + (r % 2 ? COLS - 1 - c : c), d = ((n * 6) % N - s + N) % N; return [d < 10 ? 1 - d / 10 : 0, set[(s >> 3) % 3]]; }
      case 'sparkle': return [this.sparkle[r * COLS + c], set[(c * 7 + r) % 3]];
      case 'chevron': { const k = ((Math.abs(rr) * 2 + c - n * 2) % 6 + 6) % 6; return [k < 2 ? 0.85 : 0.02, set[k % 3]]; }
      case 'columns': return [(c % 4) === (n % 4) || (COLS - 1 - c) % 4 === (n % 4) ? 0.85 * (1 - b.phase * 0.5) : 0.03, set[c % 3]];
      default: return [0, 0];
    }
  }

  onEvent(name, e) {
    if (name === 'cupAdded') sfx.play('whoosh', { x: e.x, vol: 0.3, pitch: 1.4 });
    if (name === 'bounce') { this.strobe = 4; }
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this;
    const beat = this.clock;
    const amp = beat.music ? 1 : 0.72;
    const pulse = 1 - beat.phase * 0.35;

    // dark glass tiles
    ctx.save();
    ctx.globalAlpha = 0.8;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) ctx.drawImage(this.baseTile, X0 + c * PW, Y0 + r * PH, PW, PH);
    ctx.restore();

    // lit tiles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      let [v, ci] = this.patternAt(c, r);
      v *= amp * (this.strobe > 0 ? 1 : pulse);
      for (const rp of this.ripples) {
        const d = Math.hypot(c - rp.c, (r - rp.r) * 1.1), front = rp.t * rp.speed;
        const q = 1 - Math.abs(d - front) / 0.9;
        if (q > 0) { const a = q * rp.amt * (1 - rp.t / rp.life); if (a > v) { v = a; ci = rp.ci; } }
      }
      if (this.light[i] > v) { v = this.light[i]; ci = this.lightC[i]; }
      if (this.pinned[i] >= 0) {
        const pv = 0.45 + this.flash[i] * 0.55 + (c === this.step ? 0.2 : 0);
        if (pv >= v) { v = pv; ci = this.pinned[i]; }
      }
      if (v < 0.02) continue;
      ctx.globalAlpha = clamp(v, 0, 1);
      ctx.drawImage(this.tileSpr[ci], X0 + c * PW - 14, Y0 + r * PH - 14, PW + 28, PH + 28);
    }
    // playhead column
    const px = X0 + (this.step + 0.5) * PW;
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = 'rgb(255,240,220)';
    ctx.fillRect(px - PW / 2 + 4, Y0, PW - 8, Y1 - Y0);
    ctx.globalAlpha = 0.95;
    ctx.fillRect(px - PW / 2 + 10, Y0 - 12, PW - 20, 6);
    ctx.fillRect(px - PW / 2 + 10, Y1 + 6, PW - 20, 6);
    ctx.restore();

    // pinned-note markers (a crisp white inner frame so they read as "yours")
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    for (let i = 0; i < this.pinned.length; i++) {
      if (this.pinned[i] < 0) continue;
      const c = i % COLS, r = (i / COLS) | 0;
      const s = 1 + this.flash[i] * 0.15;
      const w = PW * 0.5 * s, h = PH * 0.5 * s;
      ctx.strokeRect(X0 + (c + 0.5) * PW - w / 2, Y0 + (r + 0.5) * PH - h / 2, w, h);
    }
    ctx.restore();

    // neon frame + marquee bulbs
    ctx.save();
    ctx.globalAlpha = 0.75 + beat.bass * 0.25;
    ctx.drawImage(this.frame, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    const bulb = glowSprite('255,200,120', 32), dim = glowSprite('120,70,40', 32);
    this.bulbs.forEach(([x, y], k) => {
      const on = (k + this.chase) % 3 === 0;
      ctx.globalAlpha = on ? 1 : 0.5;
      const s = on ? 26 : 16;
      ctx.drawImage(on ? bulb : dim, x - s / 2, y - s / 2, s, s);
    });
    ctx.restore();

    // spotlight beams from cups
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const cup of this.app.cups.cups) {
      const [sx, sy] = this.spotPos(cup), cx = cup.x * W, cy = cup.y * H;
      const [R, G, B] = PAL[this.cupColor(cup)];
      const a = Math.atan2(sy - cy, sx - cx), n = [-Math.sin(a), Math.cos(a)];
      ctx.fillStyle = `rgba(${R},${G},${B},0.16)`;
      ctx.beginPath();
      ctx.moveTo(cx + n[0] * 12, cy + n[1] * 12);
      ctx.lineTo(sx + n[0] * 120, sy + n[1] * 120);
      ctx.lineTo(sx - n[0] * 120, sy - n[1] * 120);
      ctx.lineTo(cx - n[0] * 12, cy - n[1] * 12);
      ctx.fill();
      ctx.globalAlpha = 0.6;
      ctx.drawImage(glowSprite(`${R},${G},${B}`, 64), sx - 160, sy - 160, 320, 320);
      ctx.globalAlpha = 0.9;
      ctx.drawImage(glowSprite('255,255,255', 32), cx - 40, cy - 40, 80, 80);
    }
    ctx.restore();

    // mirror ball specks sweeping the floor
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cx = W / 2, cy = H / 2, set = this.set;
    for (const s of this.specks) {
      const a = s.a + this.rot;
      const x = cx + Math.cos(a) * s.r, y = cy + Math.sin(a) * s.r * 0.5;
      if (x < 20 || x > W - 20 || y < 20 || y > H - 20) continue;
      const tw = 0.55 + 0.45 * Math.sin(this.time * 5 + s.tw);
      ctx.globalAlpha = (0.35 + beat.bass * 0.4) * tw;
      const col = s.c || PAL[set[(s.tw * 3 | 0) % 3]].join(',');
      ctx.drawImage(glowSprite(col, 32), x - s.s / 2, y - s.s / 2, s.s, s.s);
    }
    ctx.restore();

    this.renderHands(ctx, cx, cy);
    this.renderBall(ctx, cx, cy, 78 * (1 + beat.bass * 0.04));

    // title + hint while the floor has no notes yet
    const pinnedCount = this.pinned.reduce((s, v) => s + (v >= 0 ? 1 : 0), 0);
    if (pinnedCount === 0) {
      const a = 0.65 + 0.3 * Math.sin(this.time * 2);
      haloTextBoth(ctx, 'APRÈS DISCO', W / 2, H / 2, 210, { font: 'italic 900 60px Georgia, serif', color: '#ff7ad9', halo: 'rgba(20,0,30,0.85)', width: 14, alpha: a });
      haloTextBoth(ctx, 'TAP THE TILES TO MAKE A BEAT', W / 2, H / 2, 290, { font: 'bold 36px system-ui, sans-serif', color: '#9ff3ff', halo: 'rgba(0,0,20,0.85)', width: 12, alpha: a });
    }
  }

  renderHands(ctx, cx, cy) {
    const t = this.time;
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.03) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // a shaft from the mirror ball and a spot with orbiting specks
      const ang = Math.atan2(h.y - cy, h.x - cx), len = Math.hypot(h.x - cx, h.y - cy);
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      const grd = ctx.createLinearGradient(0, 0, len, 0);
      grd.addColorStop(0, 'rgba(255,240,255,0)'); grd.addColorStop(1, `rgba(255,240,255,${0.16 * a})`);
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.moveTo(60, -8); ctx.lineTo(len, -70); ctx.lineTo(len, 70); ctx.lineTo(60, 8); ctx.closePath(); ctx.fill();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = a * 0.45;
      ctx.drawImage(glowSprite('255,235,255', 64), h.x - 120, h.y - 120, 240, 240);
      for (let k = 0; k < 10; k++) {
        const q = t * (1.2 + (k % 3) * 0.4) + k * 0.628, r = 70 + (k % 4) * 22;
        const col = PAL[this.set[k % 3]].join(',');
        ctx.globalAlpha = a * (0.55 + 0.45 * Math.sin(t * 6 + k));
        ctx.drawImage(glowSprite(k % 2 ? '255,255,255' : col, 32), h.x + Math.cos(q) * r - 10, h.y + Math.sin(q) * r * 0.8 - 10, 20, 20);
      }
      ctx.restore();
      if (!h.tile) continue;
      // ghost of what a tap does on this tile
      const [c, r] = h.tile, i = r * COLS + c;
      const x = X0 + (c + 0.5) * PW, y = Y0 + (r + 0.5) * PH;
      ctx.save();
      ctx.globalAlpha = a * (0.6 + 0.3 * Math.sin(t * 7));
      ctx.lineWidth = 4;
      ctx.setLineDash([9, 7]);
      ctx.lineDashOffset = -t * 30;
      if (this.pinned[i] >= 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        const d = PH * 0.22;
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x - d, y - d); ctx.lineTo(x + d, y + d); ctx.moveTo(x + d, y - d); ctx.lineTo(x - d, y + d); ctx.stroke();
      } else {
        const col = PAL[this.set[(c + r) % 3]].join(',');
        const s = 1 + 0.08 * Math.sin(t * 7);
        ctx.strokeStyle = `rgb(${col})`;
        ctx.strokeRect(x - PW * 0.25 * s, y - PH * 0.25 * s, PW * 0.5 * s, PH * 0.5 * s);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.strokeRect(x - PW * 0.4, y - PH * 0.4, PW * 0.8, PH * 0.8);
      }
      ctx.restore();
    }
  }

  // Real 3D mirror ball: lat/long facets on a rotating, tilted sphere; orthographic from above,
  // each facet lit by a key light plus a coloured glint that sparkles as it turns.
  renderBall(ctx, x, y, R) {
    const rot = this.rot * 1.6, tilt = 0.5;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    ctx.save();
    ctx.drawImage(glowSprite('0,0,0', 64), x - R * 1.9 + 18, y - R * 1.9 + 22, R * 3.8, R * 3.8);
    ctx.fillStyle = '#1a1a22';
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    const L = [-0.45, -0.5, 0.74];
    const tf = (lat, lon) => {
      const cl = Math.cos(lat);
      let px = cl * Math.cos(lon + rot), py = Math.sin(lat), pz = cl * Math.sin(lon + rot);
      // tilt the axis toward the viewer (camera looks down -z)
      const y2 = py * ct - pz * st, z2 = py * st + pz * ct;
      return [px, y2, z2];
    };
    for (const f of this.facets) {
      const n = tf(f.lat, f.lon);
      if (n[2] <= 0.05) continue;
      const p = [tf(f.lat - f.dl, f.lon - f.dn), tf(f.lat - f.dl, f.lon + f.dn), tf(f.lat + f.dl, f.lon + f.dn), tf(f.lat + f.dl, f.lon - f.dn)];
      const diff = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
      const glint = Math.pow(Math.max(0, diff), 24) + (Math.sin(this.time * 7 + f.seed) > 0.97 ? 0.6 : 0);
      const v = 60 + diff * 140 + glint * 120;
      const tint = f.tint >= 0 ? PAL[this.set[f.tint]] : null;
      const rr = tint ? (v * 0.5 + tint[0] * 0.5) : v, gg = tint ? (v * 0.5 + tint[1] * 0.5) : v, bb = tint ? (v * 0.5 + tint[2] * 0.5) : v + 10;
      ctx.fillStyle = `rgb(${Math.min(255, rr) | 0},${Math.min(255, gg) | 0},${Math.min(255, bb) | 0})`;
      ctx.beginPath();
      ctx.moveTo(x + p[0][0] * R, y + p[0][1] * R);
      for (let k = 1; k < 4; k++) ctx.lineTo(x + p[k][0] * R, y + p[k][1] * R);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 + this.clock.bass * 0.4;
    ctx.drawImage(glowSprite('255,255,255', 64), x - R * 0.9, y - R * 0.95, R * 0.9, R * 0.9);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- pre-rendered pieces

function makeTile([r, g, b]) {
  const w = Math.ceil(PW) + 28, h = Math.ceil(PH) + 28, c = canvas(w, h), x = c.getContext('2d');
  // outer glow
  x.drawImage(glowSprite(`${r},${g},${b}`, 64), -w * 0.15, -h * 0.15, w * 1.3, h * 1.3);
  // the lit glass
  const grd = x.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, Math.max(w, h) * 0.55);
  grd.addColorStop(0, `rgba(${Math.min(255, r + 100)},${Math.min(255, g + 100)},${Math.min(255, b + 100)},1)`);
  grd.addColorStop(0.6, `rgba(${r},${g},${b},0.95)`);
  grd.addColorStop(1, `rgba(${r * 0.6 | 0},${g * 0.6 | 0},${b * 0.6 | 0},0.9)`);
  x.fillStyle = grd;
  roundRect(x, 18, 18, w - 36, h - 36, 8);
  x.fill();
  return c;
}

function makeBaseTile() {
  const w = Math.ceil(PW), h = Math.ceil(PH), c = canvas(w, h), x = c.getContext('2d');
  x.fillStyle = 'rgba(10,6,14,0.75)';
  roundRect(x, 4, 4, w - 8, h - 8, 8);
  x.fill();
  x.strokeStyle = 'rgba(255,255,255,0.08)';
  x.lineWidth = 2;
  x.stroke();
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, 'rgba(255,255,255,0.07)');
  g.addColorStop(0.5, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fill();
  return c;
}

function makeNeonFrame(W, H) {
  const c = canvas(W, H), x = c.getContext('2d');
  const tube = (pad, col) => {
    for (const [w, a] of [[16, 0.12], [9, 0.25], [3.5, 1]]) {
      x.strokeStyle = `rgba(${col},${a})`;
      x.lineWidth = w;
      roundRect(x, X0 - pad, Y0 - pad, X1 - X0 + pad * 2, Y1 - Y0 + pad * 2, 18 + pad * 0.3);
      x.stroke();
    }
  };
  tube(12, '255,80,200');
  tube(34, '80,230,255');
  // keep the app's HOLD FOR MENU buttons clear
  x.clearRect(830, 0, 260, 95);
  x.clearRect(830, H - 95, 260, 95);
  return c;
}

function makeBulbs(H) {
  const pts = [], pad = 54, x0 = X0 - pad, x1 = X1 + pad, y0 = Y0 - pad + 8, y1 = Y1 + pad - 8;
  const step = 58;
  for (let x = x0; x <= x1; x += step) { pts.push([x, y0]); pts.push([x, y1]); }
  for (let y = y0 + step; y < y1; y += step) { pts.push([x0, y]); pts.push([x1, y]); }
  return pts.filter(([x, y]) => !(x > 820 && x < 1100 && (y < 100 || y > H - 100)) && y > 8 && y < H - 8);
}

function makeFacets() {
  const out = [], NL = 14;
  for (let i = 0; i < NL; i++) {
    const lat = -Math.PI / 2 + (i + 0.5) * (Math.PI / NL), dl = Math.PI / NL / 2 * 0.86;
    const n = Math.max(6, Math.round(26 * Math.cos(lat)));
    for (let j = 0; j < n; j++) out.push({ lat, lon: (j / n) * TAU, dl, dn: (TAU / n / 2) * 0.86, seed: rand(0, 100), tint: Math.random() < 0.15 ? (Math.random() * 3) | 0 : -1 });
  }
  return out;
}

function roundRect(x, a, b, w, h, r) {
  x.beginPath();
  x.moveTo(a + r, b);
  x.arcTo(a + w, b, a + w, b + h, r);
  x.arcTo(a + w, b + h, a, b + h, r);
  x.arcTo(a, b + h, a, b, r);
  x.arcTo(a, b, a + w, b, r);
  x.closePath();
}
