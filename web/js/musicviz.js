// Music-mode visual styles, drawn over every scene when music mode is on.
// Styles are layers: switch on one (solo) or several (stacked) in the Music menu or the on-table menu.
// Random solo / Random mix ignore the picks and change the layer(s) every 32 beats or on a drop.
// Extras run in every style: rings that pulse around cups, drop effects (frost cracks, snow burst,
// a little camera shake) and, optionally, switching to the next ambient scene on a big drop.

import { rand } from './fx.js';

export const STYLES = {
  glow: 'Rim glow',
  lasers: 'Lasers',
  eq: 'EQ bars',
  border: 'Border spectrum',
  shock: 'Shockwaves',
  spots: 'Spotlights',
  warp: 'Warp speed',
  wave: 'Waveform',
};
export const RANDOM_MODES = { off: 'Use my picks', solo: 'Random solo', mix: 'Random mix' };
const REAL = Object.keys(STYLES);
const TAU = Math.PI * 2;

export class MusicViz {
  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.t = 0;
    this.alpha = Object.fromEntries(REAL.map((k) => [k, 0])); // each layer fades in/out on its own
    this.randomSet = null;
    this.beats = 0;
    this.waves = [];
    this.cracks = [];
    this.flakes = [];
    this.streaks = [];
    this.caps = new Float32Array(32);
    this.laserMode = 0;
    this.shake = 0;
  }

  // the layers that should be showing right now
  active(beat) {
    const cfg = this.app.config, mode = cfg.musicRandom || 'off';
    if (mode === 'off') {
      this.randomSet = null;
      const picks = (cfg.musicStyles || ['glow']).filter((k) => STYLES[k]);
      return picks.length ? picks : ['glow'];
    }
    const n = mode === 'mix' ? 2 + (Math.random() < 0.35 ? 1 : 0) : 1;
    const due = beat.onBeat && ++this.beats >= 32;
    if (!this.randomSet || this.randomSet.mode !== mode || due || beat.drop) {
      this.beats = 0;
      const pool = REAL.filter((k) => !(this.randomSet && this.randomSet.list.length === 1 && this.randomSet.list[0] === k));
      const list = [];
      while (list.length < n) { const k = pool[Math.floor(Math.random() * pool.length)]; if (!list.includes(k)) list.push(k); }
      this.randomSet = { mode, list };
    }
    return this.randomSet.list;
  }

  toggle(style) {
    const cfg = this.app.config, set = new Set(cfg.musicStyles || ['glow']);
    set.has(style) ? set.delete(style) : set.add(style);
    cfg.musicStyles = REAL.filter((k) => set.has(k));
    cfg.musicRandom = 'off';
    this.app.saveConfig();
  }

  solo(style) {
    this.app.config.musicStyles = [style];
    this.app.config.musicRandom = 'off';
    this.app.saveConfig();
  }

  update(dt, beat) {
    this.t += dt;
    const on = this.active(beat);
    for (const k of REAL) this.alpha[k] = Math.max(0, Math.min(1, this.alpha[k] + (on.includes(k) ? dt * 1.5 : -dt * 1.2)));

    const { W, H } = this;
    if (beat.onBeat) {
      this.laserMode = (this.laserMode + (beat.count % 4 === 0 ? 1 : 0)) % 4;
      // shockwaves: from a cup if there are any, otherwise a random spot
      const cups = this.app.cups.cups;
      const c = cups.length && Math.random() < 0.6 ? cups[Math.floor(Math.random() * cups.length)] : null;
      this.waves.push({ x: c ? c.x * W : rand(0.15, 0.85) * W, y: c ? c.y * H : rand(0.2, 0.8) * H, t: 0, k: 0.5 + beat.bass * 0.7 });
    }
    if (beat.drop) this.onDrop();
    this.waves = this.waves.filter((w) => (w.t += dt) < 1.6);
    this.cracks = this.cracks.filter((c) => (c.t += dt) < 3);
    for (const f of this.flakes) { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 0.97; f.vy *= 0.97; f.t += dt; }
    this.flakes = this.flakes.filter((f) => f.t < f.life);
    // warp streaks
    const speed = 300 + beat.level * 1400 + beat.bass * 1200;
    while (this.streaks.length < 90) this.streaks.push({ a: Math.random() * TAU, r: rand(20, 500), z: rand(0.4, 1) });
    for (const s of this.streaks) { s.r += speed * s.z * dt * (0.3 + s.r / 600); if (s.r > 1300) { s.r = rand(10, 80); s.a = Math.random() * TAU; } }
    // EQ peak caps fall slowly
    const sp = beat.spectrum;
    for (let i = 0; i < 32; i++) this.caps[i] = Math.max(sp[i], this.caps[i] - dt * 0.6);
    // camera shake (CSS translate composes with the warp's transform)
    this.shake *= Math.exp(-dt * 6);
    const sx = this.shake > 0.3 ? `${rand(-1, 1) * this.shake}px ${rand(-1, 1) * this.shake}px` : '';
    if (sx !== this._sx) { this._sx = sx; for (const c of [this.app.canvas, this.app.backdrop.canvas]) c.style.translate = sx; }
  }

  onDrop() {
    const { W, H } = this, app = this.app;
    this.shake = 14;
    // frost cracks shooting in from the edges
    for (let k = 0; k < 6; k++) {
      const side = k % 4, pts = [];
      let x = side === 0 ? rand(0.1, 0.9) * W : side === 1 ? W : side === 2 ? rand(0.1, 0.9) * W : 0;
      let y = side === 0 ? 0 : side === 1 ? rand(0.1, 0.9) * H : side === 2 ? H : rand(0.1, 0.9) * H;
      let a = Math.atan2(H / 2 - y, W / 2 - x) + rand(-0.5, 0.5);
      pts.push([x, y]);
      for (let i = 0; i < 14; i++) { a += rand(-0.6, 0.6); x += Math.cos(a) * rand(25, 55); y += Math.sin(a) * rand(25, 55); pts.push([x, y]); }
      this.cracks.push({ pts, t: 0 });
    }
    // snow burst from the middle
    for (let i = 0; i < 160; i++) {
      const a = Math.random() * TAU, v = rand(200, 1100);
      this.flakes.push({ x: W / 2, y: H / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: rand(1.2, 2.6), r: rand(2, 5) });
    }
    // optional: jump to the next ambient scene (never in the middle of a game)
    if (app.config.musicAutoSwitch && (app.scene.constructor.kind || 'ambient') !== 'game') {
      const list = app.sceneList, amb = list.map((S, i) => i).filter((i) => (list[i].kind || 'ambient') === 'ambient');
      const next = amb[(amb.indexOf(app.sceneIndex) + 1) % amb.length];
      if (next !== undefined) setTimeout(() => app.setScene(next), 50);
    }
  }

  // ---------------------------------------------------------------- drawing
  render(ctx, beat, colors, glow, pulse) {
    const game = (this.app.scene.constructor.kind || 'ambient') === 'game';
    const level = { low: 1, med: 1.7, high: 2.5 }[this.app.config.musicIntensity || 'med'] * (game ? 0.65 : 1);
    const cs = colors.map((c) => c.map((v) => v | 0).join(','));
    const s = { beat, cs, glow: glow.map((v) => v | 0).join(','), pulse, level };
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // stacked layers share the light, so each gets a bit dimmer the more are on
    const n = REAL.filter((k) => this.alpha[k] > 0).length;
    s.level *= n > 1 ? 1 / Math.sqrt(n * 0.8) : 1;
    for (const k of REAL) {
      if (this.alpha[k] <= 0) continue;
      ctx.globalAlpha = this.alpha[k];
      this.draw(ctx, k, s);
    }
    ctx.globalAlpha = 1;
    this.drawCups(ctx, s);
    this.drawDrop(ctx, s);
    ctx.restore();
  }

  draw(ctx, style, s) {
    const fn = this['draw_' + style];
    if (fn) fn.call(this, ctx, s);
  }

  // pulsing rings around every cup, in every style
  drawCups(ctx, { beat, glow, level }) {
    const r0 = (47 / this.app.config.tableLengthMm) * this.W;
    for (const c of this.app.cups.cups) {
      const x = c.x * this.W, y = c.y * this.H, k = beat.bass;
      ctx.strokeStyle = `rgba(${glow},${(0.25 + 0.5 * k) * level})`;
      ctx.lineWidth = 3 + k * 5;
      ctx.beginPath(); ctx.arc(x, y, r0 * (1.25 + k * 0.5), 0, TAU); ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = `rgba(${glow},${0.15 * level})`;
      ctx.beginPath(); ctx.arc(x, y, r0 * (1.25 + k * 0.5) + 10 + beat.phase * 30, 0, TAU); ctx.stroke();
    }
  }

  drawDrop(ctx, { glow, level }) {
    for (const c of this.cracks) {
      const n = Math.min(c.pts.length, Math.floor(c.t * 40) + 1), a = Math.min(1, (3 - c.t)) * 0.8 * level;
      for (const [w, al] of [[7, 0.15], [2, 1]]) {
        ctx.strokeStyle = `rgba(210,235,255,${a * al})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        c.pts.slice(0, n).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
    }
    for (const f of this.flakes) {
      ctx.fillStyle = `rgba(240,248,255,${(1 - f.t / f.life) * 0.9})`;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU); ctx.fill();
    }
  }

  draw_glow(ctx, { pulse, glow, level }) {
    if (pulse < 0.02) return;
    const { W, H } = this, d = 160 + pulse * 120, col = `rgba(${glow},`;
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, 0, d, 0, 0, W, d], [0, H, 0, H - d, 0, H - d, W, d], [0, 0, d, 0, 0, 0, d, H], [W, 0, W - d, 0, W - d, 0, d, H]]) {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, col + (0.36 * pulse * level) + ')');
      g.addColorStop(1, col + '0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    }
  }

  // sweeping beams from the corners and the middle of each long edge; the pattern changes every bar
  draw_lasers(ctx, { beat, cs, level }) {
    const { W, H } = this, t = this.t, sw = Math.sin(beat.phase * Math.PI);
    const em = [[0, 0, 0.25], [W, 0, 0.75], [W, H, 1.25], [0, H, 1.75], [W / 2, 0, 0.5], [W / 2, H, 1.5]];
    const flash = 0.45 + beat.bass * 0.55;
    em.forEach(([x, y, base], i) => {
      const n = this.laserMode === 1 ? 5 : 3;
      for (let j = 0; j < n; j++) {
        const spread = (j - (n - 1) / 2) * (this.laserMode === 2 ? 0.08 : 0.22);
        let a = base * Math.PI + spread;
        if (this.laserMode === 0) a += Math.sin(t * 1.6 + i) * 0.45;
        if (this.laserMode === 1) a += (sw - 0.5) * 0.7 * (i % 2 ? 1 : -1);
        if (this.laserMode === 2) a += Math.sin(t * 3 + j) * 0.6;
        if (this.laserMode === 3) a += Math.sin(t * 0.9 + i * 1.3) * 0.9;
        const col = cs[(i + j) % cs.length], L = 2400;
        const x2 = x + Math.cos(a) * L, y2 = y + Math.sin(a) * L;
        for (const [w, al] of [[18, 0.08], [7, 0.25], [3, 0.9]]) {
          ctx.strokeStyle = `rgba(${col},${al * flash * level})`;
          ctx.lineWidth = w;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
        }
      }
      const g = ctx.createRadialGradient(x, y, 0, x, y, 60);
      g.addColorStop(0, `rgba(255,255,255,${0.5 * flash * level})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 60, y - 60, 120, 120);
    });
  }

  // spectrum bars rising from both long edges (each side of the island sees its own, the right way up)
  draw_eq(ctx, { beat, cs, level }) {
    const { W, H } = this, sp = beat.spectrum, n = 32, gap = 6, bw = (W - 80) / n - gap, maxH = 150;
    for (const top of [false, true]) {
      for (let i = 0; i < n; i++) {
        const idx = top ? n - 1 - i : i, v = sp[idx], h = 8 + v * maxH, x = 40 + i * (bw + gap);
        const col = cs[Math.floor((idx / n) * cs.length) % cs.length];
        const y0 = top ? 0 : H, dir = top ? 1 : -1;
        const g = ctx.createLinearGradient(0, y0, 0, y0 + dir * h);
        g.addColorStop(0, `rgba(${col},${0.55 * level})`);
        g.addColorStop(1, `rgba(${col},${0.12 * level})`);
        ctx.globalCompositeOperation = 'source-over'; // dark backing so bars read on bright scenes
        ctx.fillStyle = `rgba(0,0,0,${Math.min(0.5, 0.25 * level)})`;
        ctx.fillRect(x - 2, top ? 0 : H - h - 2, bw + 4, h + 2);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = g;
        ctx.fillRect(x, top ? 0 : H - h, bw, h);
        const cap = 8 + this.caps[idx] * maxH;
        ctx.fillStyle = `rgba(255,255,255,${0.6 * level})`;
        ctx.fillRect(x, top ? cap + 4 : H - cap - 8, bw, 4);
      }
    }
  }

  // the spectrum running all the way round the rim, slowly rotating
  draw_border(ctx, { beat, cs, level }) {
    const { W, H } = this, per = 2 * (W + H), n = 96, sp = beat.spectrum, off = (this.t * 60) % per;
    for (let i = 0; i < n; i++) {
      const v = sp[Math.abs(((i % 32) - 16)) * 2 % 32];
      const d = (i / n) * per + off, len = 10 + v * 90, col = cs[i % cs.length];
      let p = d % per, x, y, nx, ny;
      if (p < W) { x = p; y = 0; nx = 0; ny = 1; } else if ((p -= W) < H) { x = W; y = p; nx = -1; ny = 0; } else if ((p -= H) < W) { x = W - p; y = H; nx = 0; ny = -1; } else { p -= W; x = 0; y = H - p; nx = 1; ny = 0; }
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `rgba(0,0,0,${Math.min(0.5, 0.25 * level)})`;
      ctx.lineWidth = 20;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + nx * (len + 3), y + ny * (len + 3)); ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${col},${(0.25 + v * 0.55) * level})`;
      ctx.lineWidth = 14;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + nx * len, y + ny * len); ctx.stroke();
    }
  }

  draw_shock(ctx, { cs, level }) {
    this.waves.forEach((w, i) => {
      const k = w.t / 1.6, r = 40 + k * 700 * w.k, col = cs[i % cs.length];
      for (const [lw, al, dr] of [[18, 0.08, 0], [5, 0.45, 0], [2, 0.3, -40]]) {
        ctx.strokeStyle = `rgba(${col},${al * (1 - k) * level})`;
        ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(w.x, w.y, Math.max(1, r + dr * (1 - k)), 0, TAU); ctx.stroke();
      }
    });
  }

  // soft moving spotlights that jump to new spots on the downbeat
  draw_spots(ctx, { beat, cs, level }) {
    const { W, H } = this, t = this.t;
    if (!this.spotSeeds || beat.onBeat && beat.count % 4 === 0) this.spotSeeds = [0, 1, 2, 3].map(() => [Math.random() * 10, Math.random() * 10]);
    this.spotSeeds.forEach(([a, b], i) => {
      const x = W * (0.5 + 0.38 * Math.sin(t * 0.5 + a)), y = H * (0.5 + 0.34 * Math.sin(t * 0.63 + b)), r = 220 + beat.bass * 90;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${cs[i % cs.length]},${(0.22 + beat.bass * 0.25) * level})`);
      g.addColorStop(0.7, `rgba(${cs[i % cs.length]},${0.08 * level})`);
      g.addColorStop(1, `rgba(${cs[i % cs.length]},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }

  // star streaks rushing out from the middle; faster when it's louder
  draw_warp(ctx, { beat, cs, level }) {
    const cx = this.W / 2, cy = this.H / 2;
    this.streaks.forEach((s, i) => {
      const len = 20 + s.r * 0.12 * (0.5 + beat.level), c = Math.cos(s.a), sn = Math.sin(s.a);
      ctx.strokeStyle = `rgba(${cs[i % cs.length]},${Math.min(1, s.r / 400) * 0.55 * s.z * level})`;
      ctx.lineWidth = 1.5 + s.z * 2.5;
      ctx.beginPath(); ctx.moveTo(cx + c * s.r, cy + sn * s.r); ctx.lineTo(cx + c * (s.r + len), cy + sn * (s.r + len)); ctx.stroke();
    });
  }

  // an oscilloscope line along the table, mirrored, built from the spectrum
  draw_wave(ctx, { beat, cs, level }) {
    const { W, H } = this, sp = beat.spectrum, t = this.t;
    for (let line = 0; line < 3; line++) {
      const col = cs[line % cs.length];
      for (const [w, al] of [[16, -0.35], [12, 0.1], [3, 0.6]]) {
        ctx.globalCompositeOperation = al < 0 ? 'source-over' : 'lighter';
        ctx.strokeStyle = al < 0 ? `rgba(0,0,0,${Math.min(0.5, -al * level / 1.7)})` : `rgba(${col},${al * level})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (let x = 0; x <= W; x += 12) {
          let y = 0;
          for (let i = 0; i < 8; i++) y += sp[i * 4] * Math.sin(x * (0.004 + i * 0.003) + t * (2 + i) + line * 2) * (60 - i * 5);
          const yy = H / 2 + y * (0.6 + line * 0.25) * (1 + beat.bass);
          x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy);
        }
        ctx.stroke();
      }
    }
  }
}
