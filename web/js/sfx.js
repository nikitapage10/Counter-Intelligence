// Sound effects, synthesised live with WebAudio (no files, works offline).
//   import { sfx } from '../sfx.js';
//   sfx.play('splash', { x: 0.3, vol: 0.8, pitch: 1.2 });   // x (0..1 across the table) pans left/right
// Sounds: click tick tap pop plunk clink splash whoosh chime sparkle cheer horn fire boom card dice ice win buzz
// The app toggles sfx.enabled (S key / Sound button). Browsers only allow audio after a click or key
// press, unless Chrome runs with --autoplay-policy=no-user-gesture-required (start.bat does that).

class Sfx {
  constructor() {
    this.enabled = true;
    this.volume = 0.7;
    this.ac = null;
    this.last = {};
    const unlock = () => this.ensure() && this.ac.state === 'suspended' && this.ac.resume();
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', unlock, { capture: true });
      window.addEventListener('keydown', unlock, { capture: true });
    }
  }

  ensure() {
    if (this.ac) return true;
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    try {
      this.ac = new AC();
    } catch (e) { return false; }
    const ac = this.ac;
    this.comp = ac.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.ratio.value = 6;
    this.master = ac.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.comp).connect(ac.destination);
    const len = ac.sampleRate * 2;
    this.noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  play(name, { vol = 1, pitch = 1, x = 0.5 } = {}) {
    if (!this.enabled || !SOUNDS[name] || !this.ensure()) return;
    const ac = this.ac;
    if (ac.state === 'suspended') ac.resume();
    const now = ac.currentTime;
    if (this.last[name] && now - this.last[name] < 0.04) return; // don't stack identical sounds
    this.last[name] = now;
    this.master.gain.value = this.volume;
    const out = ac.createGain();
    out.gain.value = vol;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.max(-1, Math.min(1, (x - 0.5) * 1.6)); out.connect(pan).connect(this.master); } else out.connect(this.master);
    SOUNDS[name](this, out, now, pitch);
  }

  // ---- building blocks
  tone(out, t, { f = 440, f2 = null, dur = 0.2, type = 'sine', gain = 0.5, attack = 0.005, curve = 'exp' } = {}) {
    const ac = this.ac, o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    else g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  noise(out, t, { dur = 0.3, type = 'bandpass', f = 1000, f2 = null, q = 1, gain = 0.5, attack = 0.005 } = {}) {
    const ac = this.ac, src = ac.createBufferSource(), flt = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = this.noiseBuf;
    flt.type = type;
    flt.frequency.setValueAtTime(f, t);
    if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
    flt.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g).connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
    return g;
  }
}

const r = (a, b) => a + Math.random() * (b - a);

const SOUNDS = {
  click: (s, o, t, p) => s.tone(o, t, { f: 1800 * p, dur: 0.035, type: 'square', gain: 0.12 }),
  tick: (s, o, t, p) => { s.tone(o, t, { f: 1250 * p, dur: 0.05, type: 'triangle', gain: 0.3 }); },
  tap: (s, o, t, p) => { // soft UI tap: a rounded glassy blip with a whisper of click
    s.tone(o, t, { f: 1320 * p, f2: 980 * p, dur: 0.07, gain: 0.13, attack: 0.002 });
    s.tone(o, t, { f: 2640 * p, dur: 0.035, type: 'triangle', gain: 0.035, attack: 0.001 });
    s.noise(o, t, { dur: 0.018, type: 'highpass', f: 5200, gain: 0.04, attack: 0.001 });
  },
  pop: (s, o, t, p) => s.tone(o, t, { f: 700 * p, f2: 180 * p, dur: 0.12, gain: 0.5 }),
  plunk: (s, o, t, p) => { // ping-pong ball on the counter
    s.tone(o, t, { f: 1400 * p, f2: 900 * p, dur: 0.07, gain: 0.45 });
    s.noise(o, t, { dur: 0.03, type: 'highpass', f: 3000, gain: 0.25 });
  },
  clink: (s, o, t, p) => { // cup / glass set down
    for (const [f, g] of [[2350, 0.25], [3120, 0.16], [4700, 0.08]]) s.tone(o, t, { f: f * p, dur: 0.35, gain: g });
  },
  splash: (s, o, t, p) => {
    s.tone(o, t, { f: 420 * p, f2: 90 * p, dur: 0.18, gain: 0.55 });
    s.noise(o, t, { dur: 0.5, f: 1600 * p, f2: 380, q: 0.8, gain: 0.45 });
    s.noise(o, t + 0.05, { dur: 0.35, type: 'highpass', f: 4000, gain: 0.12 });
  },
  whoosh: (s, o, t, p) => s.noise(o, t, { dur: 0.5, f: 300 * p, f2: 2600 * p, q: 2, gain: 0.35, attack: 0.15 }),
  chime: (s, o, t, p) => { // soft bell
    const f = 880 * p;
    for (const [k, g, d] of [[1, 0.3, 1.4], [2.76, 0.1, 0.9], [5.4, 0.05, 0.5]]) s.tone(o, t, { f: f * k, dur: d, gain: g });
  },
  sparkle: (s, o, t, p) => {
    const notes = [1568, 2093, 2349, 2637, 3136];
    for (let i = 0; i < 6; i++) s.tone(o, t + i * 0.055, { f: notes[(Math.random() * notes.length) | 0] * p, dur: 0.35, gain: 0.12 });
  },
  cheer: (s, o, t, p) => { // crowd roar + whistles
    const ac = s.ac, g = s.noise(o, t, { dur: 2.2, f: 1100, q: 0.5, gain: 0.5, attack: 0.25 });
    const lfo = ac.createOscillator(), lg = ac.createGain();
    lfo.frequency.value = 7; lg.gain.value = 0.15;
    lfo.connect(lg).connect(g.gain); lfo.start(t); lfo.stop(t + 2.2);
    s.noise(o, t, { dur: 2, type: 'lowpass', f: 500, gain: 0.35, attack: 0.3 });
    for (let i = 0; i < 3; i++) { const w = t + r(0.2, 1.2); s.tone(o, w, { f: r(1800, 2600) * p, f2: r(2600, 3400) * p, dur: 0.35, gain: 0.06 }); }
  },
  horn: (s, o, t, p) => { // arena goal horn
    const ac = s.ac, lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(o);
    for (const f of [155, 196, 233, 311]) s.tone(lp, t, { f: f * p, dur: 1.6, type: 'sawtooth', gain: 0.16, attack: 0.04, curve: 'lin' });
  },
  fire: (s, o, t, p) => { // whoosh + crackle
    s.noise(o, t, { dur: 0.9, type: 'lowpass', f: 300, f2: 1200, gain: 0.5, attack: 0.05 });
    for (let i = 0; i < 14; i++) s.noise(o, t + r(0, 0.9), { dur: 0.02, type: 'highpass', f: r(2000, 6000), gain: r(0.1, 0.35) });
  },
  boom: (s, o, t, p) => {
    s.tone(o, t, { f: 120 * p, f2: 35, dur: 0.8, gain: 0.8 });
    s.noise(o, t, { dur: 0.6, type: 'lowpass', f: 900, f2: 120, gain: 0.5 });
  },
  card: (s, o, t, p) => { // flick + slap
    s.noise(o, t, { dur: 0.05, type: 'highpass', f: 2500 * p, gain: 0.35 });
    s.noise(o, t + 0.06, { dur: 0.07, f: 1200 * p, q: 1.5, gain: 0.3 });
  },
  dice: (s, o, t, p) => {
    for (let i = 0; i < 7; i++) s.noise(o, t + i * r(0.05, 0.09) + i * 0.02, { dur: 0.03, f: r(1800, 3200) * p, q: 3, gain: 0.4 * (1 - i / 9) });
  },
  ice: (s, o, t, p) => { // ice cracking
    for (let i = 0; i < 6; i++) { const w = t + i * r(0.02, 0.06); s.noise(o, w, { dur: 0.06, f: r(2500, 5000) * p, f2: 800, q: 4, gain: 0.25 }); }
    s.tone(o, t, { f: 180 * p, f2: 60, dur: 0.25, gain: 0.25 });
  },
  win: (s, o, t, p) => { // fanfare
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => s.tone(o, t + i * 0.11, { f: f * p, dur: i === 5 ? 0.9 : 0.2, type: 'triangle', gain: 0.3 }));
  },
  buzz: (s, o, t, p) => s.tone(o, t, { f: 110 * p, dur: 0.3, type: 'square', gain: 0.18, curve: 'lin' }),
};

export const sfx = new Sfx();
