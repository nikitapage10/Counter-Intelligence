// DROP PAD
// A giant DJ launchpad. Each half of the island has a 4x4 grid of big glowing pads (the right grid
// is the left one turned 180 degrees, so people on both long sides get the same layout). Every pad
// plays a sound synthesised live with WebAudio - kick, clap, hat, snare, bass stabs, chords,
// a crowd "HEY!", an airhorn, a laser zap and a noise sweep - and throws a matching burst of
// colour across the table. The round BUILD-UP pad in the middle starts an 8-second riser with an
// accelerating snare roll and a countdown, ending in a DROP with a big (photosensitivity-safe:
// one soft flash, no strobing) explosion.
// Two states: a hand HOVERING over a pad arms it - the pad rises, half-lights and corner brackets
// pulse in its colour; only a TOUCH plays it.
// Audio starts on the first touch/click (browser autoplay rules) and runs through a compressor.

import { Sparkles, glowSprite, textBothSides, clamp, rand } from '../fx.js';
import { drawBeam } from './audio-common.js';
import { hoverFrame } from './arcade-common.js';

const TAU = Math.PI * 2;
const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';
const PAD = 178, GAP = 14, GRID = PAD * 4 + GAP * 3;
const BUILD_LEN = 8;

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
// Rows as seen by the player standing at that grid: the far row first, drums nearest.
const LAYOUT = [
  [['CHORD', 'Am', '170,90,255', 'chord', [57, 60, 64]], ['CHORD', 'F', '130,110,255', 'chord', [53, 57, 60]], ['CHORD', 'C', '90,130,255', 'chord', [55, 60, 64]], ['CHORD', 'G', '150,80,240', 'chord', [55, 59, 62]]],
  [['BASS', 'A', '0,220,255', 'bass', 33], ['BASS', 'C', '0,255,210', 'bass', 36], ['BASS', 'D', '0,200,255', 'bass', 38], ['BASS', 'E', '0,255,170', 'bass', 40]],
  [['HEY!', '', '255,170,0', 'hey'], ['HORN', '', '255,220,40', 'horn'], ['LASER', '', '120,255,60', 'laser'], ['SWEEP', '', '255,130,60', 'sweep']],
  [['KICK', '', '255,40,80', 'kick'], ['CLAP', '', '255,80,170', 'clap'], ['HAT', '', '255,120,200', 'hat'], ['SNARE', '', '255,60,120', 'snare']],
];

// ------------------------------------------------------------------------- synthesiser

class Synth {
  constructor() {
    this.ac = null;
    const wake = () => this.ensure();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
  }

  ensure() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      const ac = (this.ac = new AC());
      this.bus = ac.createGain();
      this.bus.gain.value = 0.7;
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 8;
      comp.ratio.value = 10;
      comp.attack.value = 0.002;
      comp.release.value = 0.2;
      this.master = ac.createGain();
      this.master.gain.value = 0.6;
      this.analyser = ac.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.6;
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
      this.bus.connect(comp).connect(this.master).connect(ac.destination);
      this.master.connect(this.analyser);
      const len = ac.sampleRate * 2;
      this.noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ac.state === 'suspended') this.ac.resume().catch(() => {});
    return this.ac;
  }

  get now() { return this.ac.currentTime + 0.005; }

  _gain(v = 0, dest = this.bus) {
    const g = this.ac.createGain();
    g.gain.value = v;
    g.connect(dest);
    return g;
  }

  _noise(t, dur, dest) {
    const s = this.ac.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    s.connect(dest);
    s.start(t, Math.random());
    s.stop(t + dur);
    return s;
  }

  _osc(type, f, t, dur, dest, detune = 0) {
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(t + dur);
    return o;
  }

  _filter(type, f, q, dest) {
    const b = this.ac.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(dest);
    return b;
  }

  // simple attack / exponential-decay envelope on a gain param
  _env(p, t, peak, attack, decay) {
    p.setValueAtTime(0.0001, t);
    p.exponentialRampToValueAtTime(peak, t + attack);
    p.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  kick(t = this.now, vel = 1) {
    const g = this._gain();
    this._env(g.gain, t, vel, 0.002, 0.45);
    const o = this._osc('sine', 160, t, 0.5, g);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    const c = this._gain();
    this._env(c.gain, t, 0.3 * vel, 0.001, 0.02);
    this._noise(t, 0.03, this._filter('highpass', 3000, 0.7, c));
  }

  clap(t = this.now) {
    const g = this._gain();
    g.gain.setValueAtTime(0, t);
    for (let i = 0; i < 3; i++) {
      g.gain.setValueAtTime(0.8, t + i * 0.011);
      g.gain.exponentialRampToValueAtTime(0.08, t + i * 0.011 + 0.009);
    }
    g.gain.setValueAtTime(0.7, t + 0.034);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    this._noise(t, 0.3, this._filter('bandpass', 1300, 0.9, g));
  }

  hat(t = this.now, vel = 1) {
    const g = this._gain();
    this._env(g.gain, t, 0.35 * vel, 0.001, 0.07);
    this._noise(t, 0.1, this._filter('highpass', 7500, 0.8, g));
  }

  snare(t = this.now, vel = 1, pitch = 1) {
    const g = this._gain();
    this._env(g.gain, t, 0.6 * vel, 0.001, 0.18);
    this._noise(t, 0.22, this._filter('bandpass', 1900 * pitch, 0.7, g));
    const b = this._gain();
    this._env(b.gain, t, 0.45 * vel, 0.001, 0.1);
    const o = this._osc('triangle', 200 * pitch, t, 0.14, b);
    o.frequency.exponentialRampToValueAtTime(140 * pitch, t + 0.1);
  }

  bass(note, t = this.now) {
    const f = midi(note);
    const g = this._gain();
    this._env(g.gain, t, 0.5, 0.004, 0.5);
    const lp = this._filter('lowpass', 2600, 7, g);
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(160, t + 0.35);
    for (const dt of [-9, 9]) this._osc('sawtooth', f * 2, t, 0.6, lp, dt);
    this._osc('sine', f, t, 0.6, g);
  }

  chord(notes, t = this.now) {
    const g = this._gain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    const lp = this._filter('lowpass', 4500, 2, g);
    lp.frequency.setValueAtTime(5000, t);
    lp.frequency.exponentialRampToValueAtTime(1100, t + 0.8);
    for (const n of notes) for (const d of [-14, 0, 14]) this._osc('sawtooth', midi(n + 12), t, 1.6, lp, d + rand(-3, 3));
  }

  // A crowd shouting "HEY!": breathy 'h' then three voices through gliding vowel formants (eh -> ee).
  hey(t = this.now) {
    const out = this._gain(1);
    const h = this._gain();
    this._env(h.gain, t, 0.35, 0.01, 0.07);
    this._noise(t, 0.1, this._filter('bandpass', 1600, 1.2, h));
    const v = this._gain();
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(1, t + 0.06);
    v.gain.setValueAtTime(1, t + 0.22);
    v.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    const formants = [[600, 330, 1], [1850, 2300, 0.55], [2600, 3000, 0.3]];
    const src = this.ac.createGain();
    for (const [f0, f1, amp] of formants) {
      const bp = this.ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 9;
      bp.frequency.setValueAtTime(f0, t + 0.05);
      bp.frequency.linearRampToValueAtTime(f1, t + 0.36);
      const a = this.ac.createGain();
      a.gain.value = amp * 2.2;
      src.connect(bp).connect(a).connect(v);
    }
    v.connect(out);
    for (const p of [175, 215, 262]) {
      const o = this._osc('sawtooth', p * 1.08, t, 0.45, src, rand(-15, 15));
      o.frequency.exponentialRampToValueAtTime(p * 0.85, t + 0.4);
    }
  }

  // Classic airhorn: three blasts of a detuned saw stack with a little pitch scoop.
  horn(t = this.now) {
    const blasts = [[0, 0.12], [0.16, 0.12], [0.32, 0.6]];
    for (const [o, len] of blasts) {
      const s = t + o;
      const g = this._gain();
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.22, s + 0.015);
      g.gain.setValueAtTime(0.22, s + len - 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, s + len);
      const bp = this._filter('peaking', 1400, 1, g);
      bp.gain.value = 8;
      for (const f of [466, 470, 698, 702]) {
        const osc = this._osc('sawtooth', f * 0.94, s, len + 0.02, bp);
        osc.frequency.exponentialRampToValueAtTime(f, s + 0.05);
      }
    }
  }

  laser(t = this.now) {
    for (let i = 0; i < 3; i++) {
      const s = t + i * 0.13, g = this._gain();
      this._env(g.gain, s, 0.22 * Math.pow(0.55, i), 0.002, 0.25);
      const o = this._osc('square', 2200, s, 0.3, this._filter('lowpass', 5000, 1, g));
      o.frequency.exponentialRampToValueAtTime(110, s + 0.26);
    }
  }

  sweep(t = this.now, len = 1.3) {
    const g = this._gain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.6, t + len * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    const bp = this._filter('bandpass', 400, 4, g);
    bp.frequency.setValueAtTime(400, t);
    bp.frequency.exponentialRampToValueAtTime(7000, t + len);
    this._noise(t, len + 0.05, bp);
  }

  // 8-second build: noise riser + pitch riser + accelerating snare roll, then the drop.
  buildUp(t = this.now) {
    const L = BUILD_LEN;
    const ng = this._gain();
    ng.gain.setValueAtTime(0.02, t);
    ng.gain.linearRampToValueAtTime(0.45, t + L - 0.05);
    ng.gain.linearRampToValueAtTime(0, t + L);
    const hp = this._filter('highpass', 300, 1, ng);
    hp.frequency.setValueAtTime(300, t);
    hp.frequency.exponentialRampToValueAtTime(9000, t + L);
    this._noise(t, L, hp);
    const pg = this._gain();
    pg.gain.setValueAtTime(0.03, t);
    pg.gain.linearRampToValueAtTime(0.14, t + L - 0.05);
    pg.gain.linearRampToValueAtTime(0, t + L);
    const lp = this._filter('lowpass', 600, 3, pg);
    lp.frequency.setValueAtTime(600, t);
    lp.frequency.exponentialRampToValueAtTime(7000, t + L);
    for (const d of [-12, 12]) this._osc('sawtooth', 110, t, L, lp, d).frequency.exponentialRampToValueAtTime(880, t + L);
    for (let s = 0; s < L - 0.02;) {
      const k = s / L;
      this.snare(t + s, 0.3 + 0.6 * k, 1 + k * 0.6);
      s += s < 2 ? 0.5 : s < 4 ? 0.25 : s < 6 ? 0.125 : 0.0625;
    }
    this.drop(t + L);
  }

  drop(t) {
    this.kick(t, 1.2);
    const g = this._gain();
    this._env(g.gain, t, 0.9, 0.005, 1.8);
    const o = this._osc('sine', 62, t, 2, g);
    o.frequency.exponentialRampToValueAtTime(38, t + 1.6);
    const c = this._gain();
    this._env(c.gain, t, 0.4, 0.002, 2.2);
    this._noise(t, 2.3, this._filter('highpass', 4000, 0.6, c));
    this.chord([57, 60, 64], t);
    this.bass(33, t);
    this.horn(t + 0.05);
    for (let i = 1; i < 8; i++) { this.kick(t + i * 0.484, 1); this.hat(t + i * 0.484 + 0.242, 0.8); }
  }

  levels() {
    if (!this.analyser) return null;
    this.analyser.getByteFrequencyData(this.bins);
    return this.bins;
  }
}

let synth = null; // one AudioContext for the app, shared by every Drop Pad instance

// ------------------------------------------------------------------------- scene

export default class LaunchpadScene {
  static id = 'launchpad';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Drop Pad';
  static kind = 'game';
  // Hybrid: wet neon warehouse floor under GPU ripples (dimmed so the pads pop).
  static backdrop = { image: 'bg-warehouse.jpg', fx: 'ripple', dim: 0.55, snow: 0, refract: 0.7, vignette: 0.5, veil: 0.5, atmos: [0.04, 0.03, 0.08] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    synth ||= new Synth();
    this.synth = synth;
    this.fx = new Sparkles();
    this._buildPads();
    this.reset();
  }

  reset() {
    this.time = 0;
    this.idle = 99;
    this.waves = [];
    this.texts = [];
    this.lasers = [];
    this.streaks = [];
    this.bgPulse = 0;
    this.tint = '120,90,255';
    this.build = null; // seconds into the build-up, or null
    this.dropT = 99; // seconds since the drop
    this.flash = 0;
    for (const p of this.pads) { p.flash = 0; p.hot = 0; p.free = 9; p.since = 9; p.delay = -1; }
    this.buildBtn.flash = 0;
  }

  _buildPads() {
    const { W, H } = this;
    const x0 = 40, y0 = (H - GRID) / 2;
    this.pads = [];
    LAYOUT.forEach((row, r) => row.forEach((def, c) => {
      const [label, sub, rgb, type, arg] = def;
      const x = x0 + c * (PAD + GAP) + PAD / 2, y = y0 + r * (PAD + GAP) + PAD / 2;
      const img = this._padImages(label, sub, rgb);
      // left grid faces the bottom side; right grid is the same grid turned 180 degrees
      this.pads.push({ x, y, rot: 0, label, rgb, type, arg, img });
      this.pads.push({ x: W - x, y: H - y, rot: Math.PI, label, rgb, type, arg, img });
    }));
    this.buildBtn = { x: W / 2, y: H / 2, r: 138, flash: 0, hot: 0, free: 9, since: 9 };
  }

  _padImages(label, sub, rgb) {
    const m = 4, s = PAD + m * 2;
    const mk = (on) => {
      const c = document.createElement('canvas');
      c.width = c.height = s;
      const g = c.getContext('2d');
      const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
      if (on) {
        const grd = g.createRadialGradient(s / 2, s / 2, 10, s / 2, s / 2, s * 0.7);
        grd.addColorStop(0, '#fff');
        grd.addColorStop(0.35, `rgb(${rgb})`);
        grd.addColorStop(1, `rgba(${rgb},0.75)`);
        g.fillStyle = grd;
      } else {
        g.fillStyle = `rgba(${rgb},0.16)`;
      }
      rr(m, m, PAD, PAD, 22);
      g.fill();
      g.lineWidth = 5;
      g.strokeStyle = on ? '#fff' : `rgba(${rgb},0.85)`;
      rr(m + 2.5, m + 2.5, PAD - 5, PAD - 5, 20);
      g.stroke();
      g.fillStyle = on ? 'rgba(0,0,0,0.75)' : '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `900 ${label.length > 4 ? 40 : 46}px ${FONT}`;
      g.fillText(label, s / 2, sub ? s / 2 - 16 : s / 2);
      if (sub) {
        g.font = `800 42px ${FONT}`;
        g.fillStyle = on ? 'rgba(0,0,0,0.6)' : `rgb(${rgb})`;
        g.fillText(sub, s / 2, s / 2 + 30);
      }
      return c;
    };
    return { off: mk(false), on: mk(true), size: s };
  }

  // translucent dark housings behind each grid so the pads read on the busy photo
  _drawHousings(ctx) {
    const { W, H } = this;
    ctx.save();
    for (const x of [40, W - 40 - GRID]) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath(); ctx.roundRect(x - 18, (H - GRID) / 2 - 18, GRID + 36, GRID + 36, 30); ctx.fill();
      ctx.strokeStyle = 'rgba(200,170,255,0.3)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // centre strip behind the meters and the BUILD-UP pad
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(W / 2 - 150, 0, 300, H);
    ctx.restore();
  }

  _tintFloor(rgb) {
    const t = rgb.split(',').map((v) => 0.75 + 0.35 * (v / 255));
    this.app.backdrop?.tweak({ tint: t });
  }

  // ---- input

  _press(obj, field, inside, dt) {
    obj.since += dt;
    const touched = field.touches.some(inside);
    const near = touched || field.hovers.some(inside);
    obj.hot += ((near ? 1 : 0) - obj.hot) * Math.min(1, dt * 10);
    obj.hov = (obj.hov || 0) + ((near && !touched ? 1 : 0) - (obj.hov || 0)) * Math.min(1, dt * 9);
    let pressed = false;
    if (touched) {
      if (obj.free >= 0.1 && obj.since >= 0.18) { pressed = true; obj.since = 0; }
      obj.free = 0;
    } else obj.free += dt;
    return pressed;
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.idle += dt;
    const half = PAD / 2 + 8;
    for (const p of this.pads) {
      const inside = (b) => Math.abs(b.x * W - p.x) < half && Math.abs(b.y * H - p.y) < half;
      if (this._press(p, field, inside, dt)) this._play(p);
      p.flash = Math.max(0, p.flash - dt * 2.5);
      if (p.delay >= 0) { p.delay -= dt; if (p.delay < 0) p.flash = 1; }
    }
    const b = this.buildBtn;
    const inB = (t) => (t.x * W - b.x) ** 2 + (t.y * H - b.y) ** 2 < (b.r + 20) ** 2;
    if (this._press(b, field, inB, dt) && this.build === null && this.dropT > 1.5) this._startBuild();
    b.flash = Math.max(0, b.flash - dt * 2);

    if (this.build !== null) {
      this.build += dt;
      const k = this.build / BUILD_LEN;
      // streaks rushing toward the centre, more and faster as the build rises
      const n = Math.floor(dt * (30 + 260 * k * k) + Math.random());
      for (let i = 0; i < n && this.streaks.length < 500; i++) {
        const a = Math.random() * TAU, r = rand(900, 1200);
        this.streaks.push({ a, r, v: rand(300, 500) * (1 + k * 3), c: this.tintFor(i) });
      }
      if (this.build >= BUILD_LEN) this._drop();
    }
    for (let i = this.streaks.length - 1; i >= 0; i--) {
      const s = this.streaks[i];
      s.r -= s.v * dt;
      if (s.r < 140) this.streaks.splice(i, 1);
    }
    this.dropT += dt;
    this.flash = Math.max(0, this.flash - dt * 0.9);
    this.bgPulse = Math.max(0, this.bgPulse - dt * 3);

    for (const w of this.waves) w.t += dt;
    this.waves = this.waves.filter((w) => w.t < w.life);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < t.life);
    for (const l of this.lasers) l.t += dt;
    this.lasers = this.lasers.filter((l) => l.t < l.life);
    this.fx.update(dt);
  }

  tintFor(i) { return ['255,60,160', '120,90,255', '0,220,255', '255,200,60'][i % 4]; }

  _play(p) {
    this.idle = 0;
    p.flash = 1;
    const s = this.synth.ensure() ? this.synth : null;
    const { x, y, rgb, rot } = p;
    const dir = rot ? -1 : 1; // which way "across the table" is for this player
    switch (p.type) {
      case 'kick':
        s?.kick();
        this.bgPulse = 1;
        this.app.backdrop?.splash(x / this.W, y / this.H, 0.7, 1.2);
        this.waves.push({ x, y, t: 0, life: 0.9, c: rgb, r: 900, w: 60 });
        break;
      case 'clap':
        s?.clap();
        this.fx.burst(x, y, { count: 50, color: '255,220,240', speed: 700, size: 20, life: 0.8 });
        this.waves.push({ x, y, t: 0, life: 0.6, c: rgb, r: 450, w: 20 });
        break;
      case 'hat':
        s?.hat();
        this.fx.burst(x, y, { count: 24, color: '255,255,255', speed: 900, size: 12, life: 0.5 });
        break;
      case 'snare':
        s?.snare();
        this.fx.burst(x, y, { count: 36, color: rgb, speed: 650, size: 18, life: 0.7 });
        this.waves.push({ x, y, t: 0, life: 0.7, c: rgb, r: 600, w: 26 });
        break;
      case 'bass':
        s?.bass(p.arg);
        this.waves.push({ band: true, x, y, t: 0, life: 1.2, c: rgb, dir });
        break;
      case 'chord':
        s?.chord(p.arg);
        this.tint = rgb;
        this._tintFloor(rgb);
        this.waves.push({ x, y, t: 0, life: 1.6, c: rgb, r: 2100, w: 220 });
        break;
      case 'hey':
        s?.hey();
        this.texts.push({ txt: 'HEY!', x: x + dir * 40, y: y - dir * 150, rot, t: 0, life: 0.9, c: rgb, size: 130 });
        this.fx.burst(x, y, { count: 40, color: rgb, speed: 600 });
        break;
      case 'horn':
        s?.horn();
        this.texts.push({ txt: 'BWAAAP!', x: x + dir * 200, y: y - dir * 120, rot, t: 0, life: 1.1, c: rgb, size: 110 });
        for (let i = 0; i < 3; i++) this.waves.push({ x, y, t: -i * 0.16, life: 1 + i * 0.16, c: rgb, r: 700 + i * 200, w: 30 });
        break;
      case 'laser': {
        s?.laser();
        const a0 = rot ? Math.PI : 0;
        for (let i = 0; i < 9; i++) this.lasers.push({ x, y, a: a0 + (i / 8 - 0.5) * 1.6, t: -i * 0.02, life: 0.9, c: i % 2 ? rgb : '255,255,255' });
        break;
      }
      case 'sweep':
        s?.sweep();
        for (let i = 0; i < 6; i++) this.waves.push({ band: true, x, y, t: -i * 0.12, life: 1.4, c: rgb, dir });
        break;
    }
  }

  _startBuild() {
    this.idle = 0;
    this.build = 0;
    this.buildBtn.flash = 1;
    if (this.synth.ensure()) this.synth.buildUp();
  }

  _drop() {
    this.build = null;
    this.dropT = 0;
    const { W, H } = this;
    // one soft flash (no strobe), shockwaves, a huge burst, and a ripple of pads lighting outward
    this.flash = 0.45;
    this.app.backdrop?.splash(0.5, 0.5, 2, 3);
    this._tintFloor('255,90,200');
    for (const [c, r, w, life] of [['255,255,255', 1300, 40, 1.4], ['255,60,160', 1100, 30, 1.6], ['0,220,255', 900, 24, 1.8], ['255,200,60', 700, 18, 2]]) {
      this.waves.push({ x: W / 2, y: H / 2, t: 0, life, c, r, w });
    }
    for (const c of ['255,60,160', '0,220,255', '255,220,90']) this.fx.burst(W / 2, H / 2, { count: 140, color: c, speed: 1500, size: 32, life: 1.8 });
    for (let i = 0; i < 24; i++) this.lasers.push({ x: W / 2, y: H / 2, a: (i / 24) * TAU, t: 0, life: 1.8, c: this.tintFor(i), big: true });
    for (const p of this.pads) p.delay = Math.hypot(p.x - W / 2, p.y - H / 2) / 1400;
    this.texts.push({ txt: 'DROP!', both: true, t: 0, life: 2.2, c: '255,255,255', size: 230 });
  }

  onEvent(name, e) {
    if (name === 'bounce' && this.build === null && this.dropT > 1.5) this._startBuild();
  }

  // ---- drawing

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    this._drawHousings(ctx);
    const bk = this.build !== null ? this.build / BUILD_LEN : 0;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // ambient tint + kick pulse + build glow
    const amb = 0.1 + 0.1 * this.bgPulse + 0.35 * bk * bk + (this.dropT < 2 ? 0.3 * (1 - this.dropT / 2) : 0);
    ctx.globalAlpha = amb;
    ctx.drawImage(glowSprite(this.tint, 128), W / 2 - W * 0.6, H / 2 - W * 0.6, W * 1.2, W * 1.2);
    ctx.globalAlpha = 1;

    // waves: rings and bands
    for (const w of this.waves) {
      if (w.t < 0) continue;
      const k = w.t / w.life;
      if (w.band) {
        const bx = w.x + w.dir * (k * 2200 - 100);
        const g = ctx.createLinearGradient(bx - 120, 0, bx + 120, 0);
        g.addColorStop(0, `rgba(${w.c},0)`);
        g.addColorStop(0.5, `rgba(${w.c},${0.45 * (1 - k)})`);
        g.addColorStop(1, `rgba(${w.c},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(bx - 120, 0, 240, H);
      } else {
        const e = 1 - Math.pow(1 - k, 3);
        ctx.strokeStyle = `rgba(${w.c},${0.55 * (1 - k)})`;
        ctx.lineWidth = w.w * (1 - k * 0.6);
        ctx.beginPath();
        ctx.arc(w.x, w.y, 20 + w.r * e, 0, TAU);
        ctx.stroke();
      }
    }

    // build-up streaks converging on the centre
    for (const s of this.streaks) {
      const x = W / 2 + Math.cos(s.a) * s.r, y = H / 2 + Math.sin(s.a) * s.r;
      drawBeam(ctx, x, y, s.a + Math.PI, -60 - bk * 120, 10, s.c, 0.7);
    }

    // lasers
    for (const l of this.lasers) {
      if (l.t < 0) continue;
      const k = l.t / l.life;
      const len = (l.big ? 400 : 200) + (1 - Math.pow(1 - Math.min(1, k * 2), 2)) * 2000;
      drawBeam(ctx, l.x, l.y, l.a + (l.big ? k * 0.5 : 0), len, l.big ? 50 : 30, l.c, (1 - k) * 0.6);
      drawBeam(ctx, l.x, l.y, l.a + (l.big ? k * 0.5 : 0), len, 8, l.c, 1 - k);
    }

    // pad glows (additive)
    for (const p of this.pads) {
      const a = 0.12 + 0.25 * p.hot + 0.8 * p.flash + this._idleShimmer(p) * 0.25;
      const g = PAD * (1.6 + p.flash * 1.4);
      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(glowSprite(p.rgb, 128), p.x - g / 2, p.y - g / 2, g, g);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // EQ meters in the centre strip, from the real audio output
    this._drawMeters(ctx);

    // pads
    for (const p of this.pads) {
      const hv = p.hov || 0;
      const sc = 1 - p.flash * 0.05 + hv * 0.05;
      const s = p.img.size * sc;
      if (hv > 0.02) hoverFrame(ctx, p.x, p.y, p.img.size, p.img.size, hv, { rgb: p.rgb, t: this.time, rot: p.rot, r: 24 });
      ctx.save();
      ctx.translate(p.x, p.y);
      if (p.rot) ctx.rotate(p.rot);
      ctx.drawImage(p.img.off, -s / 2, -s / 2, s, s);
      const on = Math.max(p.flash, p.hot * 0.15, hv * (0.3 + 0.12 * Math.sin(this.time * 8)), this._idleShimmer(p) * 0.3);
      if (on > 0.01) {
        ctx.globalAlpha = on;
        ctx.drawImage(p.img.on, -s / 2, -s / 2, s, s);
      }
      ctx.restore();
    }

    this._drawBuildButton(ctx, bk);

    // popup texts
    for (const tx of this.texts) {
      const k = tx.t / tx.life;
      const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.5 : 1.1 - (k - 0.15) * 0.15;
      const a = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      ctx.save();
      ctx.globalAlpha = a;
      if (tx.both) {
        textBothSides(ctx, tx.txt, W / 2, H / 2, 230, { font: `900 ${Math.round(tx.size * pop)}px ${FONT}`, color: '#fff', glow: 'rgba(255,80,200,1)' });
      } else {
        ctx.translate(tx.x, tx.y);
        ctx.rotate(tx.rot);
        ctx.font = `900 ${Math.round(tx.size * pop)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 10;
        ctx.strokeStyle = `rgba(${tx.c},0.9)`;
        ctx.strokeText(tx.txt, 0, 0);
        ctx.fillStyle = '#fff';
        ctx.fillText(tx.txt, 0, 0);
      }
      ctx.restore();
    }

    this.fx.render(ctx);

    // hint / countdown along both long edges
    const edge = H / 2 - 50;
    if (this.build !== null) {
      const n = Math.max(1, Math.ceil(BUILD_LEN - this.build));
      textBothSides(ctx, `BUILD-UP  ${n}`, W / 2, H / 2, edge, { font: `900 ${74 + bk * 16}px ${FONT}`, color: '#fff', glow: 'rgba(255,60,160,1)' });
    } else if (this.dropT > 2.2) {
      const a = this.idle > 12 ? 0.75 + 0.25 * Math.sin(t * 3) : 0.4;
      textBothSides(ctx, 'HIT THE PADS  ·  BUILD-UP FOR THE DROP', W / 2, H / 2, edge, { font: `800 40px ${FONT}`, color: `rgba(230,220,255,${a})` });
    }

    // the single soft drop flash
    if (this.flash > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,240,255,${this.flash})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  // slow diagonal colour wave across idle pads (attract mode)
  _idleShimmer(p) {
    if (this.idle < 12) return 0;
    const fade = clamp((this.idle - 12) / 2, 0, 1);
    const u = (p.x + (p.rot ? this.H - p.y : p.y)) / 600;
    return fade * Math.max(0, Math.sin(this.time * 2.2 - u * 2)) ** 6;
  }

  _drawMeters(ctx) {
    const { W, H } = this;
    const bins = this.synth.levels();
    const n = 8, bw = 26, gap = 10;
    const x0 = W / 2 - (n * bw + (n - 1) * gap) / 2;
    const maxH = H / 2 - 170 - 30;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      let v = bins ? bins[2 + Math.floor(Math.pow(i / n, 1.6) * 60)] / 255 : 0;
      v = Math.max(v, 0.06 + 0.04 * Math.sin(this.time * 2 + i));
      const h = maxH * v;
      const c = i < 3 ? '255,60,160' : i < 6 ? '120,90,255' : '0,220,255';
      ctx.fillStyle = `rgba(${c},0.85)`;
      const x = x0 + i * (bw + gap);
      // bottom meter grows downward from the BUILD pad, top meter grows upward (mirrored)
      ctx.fillRect(x, H / 2 + 170, bw, h);
      ctx.fillRect(W - x - bw, H / 2 - 170 - h, bw, h);
    }
    ctx.restore();
  }

  _drawBuildButton(ctx, bk) {
    const b = this.buildBtn, t = this.time;
    const building = this.build !== null;
    const r = b.r * (1 + b.flash * 0.06 + (building ? 0.04 * Math.sin(t * (6 + bk * 20)) * bk : 0));
    const c = '255,60,160';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = r * (3 + 2 * bk);
    ctx.globalAlpha = 0.35 + 0.3 * b.hot + 0.5 * bk + 0.3 * Math.sin(t * 3) * (building ? 0 : 0.3);
    ctx.drawImage(glowSprite(c, 128), b.x - g / 2, b.y - g / 2, g, g);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const grd = ctx.createRadialGradient(b.x, b.y, r * 0.1, b.x, b.y, r);
    grd.addColorStop(0, `rgba(255,${120 + 135 * bk},${200 + 55 * bk},${0.35 + 0.5 * bk + b.flash * 0.4})`);
    grd.addColorStop(1, `rgba(${c},${0.18 + 0.2 * b.hot})`);
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = `rgba(${c},0.95)`;
    ctx.stroke();
    // progress ring during the build; rotating dashes when idle
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    if (building) {
      ctx.strokeStyle = '#fff';
      ctx.beginPath(); ctx.arc(b.x, b.y, r + 22, -Math.PI / 2, -Math.PI / 2 + bk * TAU); ctx.stroke();
    } else {
      ctx.setLineDash([22, 20]);
      ctx.lineDashOffset = -t * 50;
      ctx.lineWidth = 5;
      ctx.strokeStyle = `rgba(${c},0.7)`;
      ctx.beginPath(); ctx.arc(b.x, b.y, r + 20, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    if (building) {
      const n = Math.max(1, Math.ceil(BUILD_LEN - this.build));
      textBothSides(ctx, String(n), b.x, b.y, 54, { font: `900 ${96 + 22 * (1 - (this.build % 1))}px ${FONT}`, color: '#fff', glow: `rgb(${c})` });
    } else {
      textBothSides(ctx, 'BUILD-UP', b.x, b.y, 38, { font: `900 44px ${FONT}`, color: '#fff', glow: `rgb(${c})` });
    }
  }
}
