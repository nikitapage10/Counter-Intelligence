// Ambient soundscapes: a quiet bed of sound under each ambient scene when music mode is off.
// Everything is synthesised from noise and oscillators (no files, works offline).
// Beds: wind, fire (crackle), water (stream), crowd (stadium murmur), city (station hum), chimes, night (crickets).

import { sfx } from './sfx.js';

const BEDS = {
  snow: 'wind', mountain: 'wind', aurora: 'chimes', pond: 'wind', village: 'chimes', presents: 'chimes',
  hearth: 'fire', gingerbread: 'fire', workshop: 'fire', snowglobe: 'chimes', icefishing: 'wind',
  hotsprings: 'water', stargaze: 'night', redrocks: 'night', fireworks: 'night', champagne: 'city',
  unionstation: 'city', coorsfield: 'crowd', milehigh: 'crowd', flakes: 'wind', launchpad: 'night',
};

export class Ambience {
  constructor(app) {
    this.app = app;
    this.bed = null;     // { name, gain, nodes, timer }
    this.next = 0;       // time of the next one-shot (crackle, chime, cheer...)
  }

  update(dt) {
    const app = this.app, S = app.scene.constructor;
    const want = app.config.ambience !== false && sfx.enabled && !app.config.musicMode && (S.kind || 'ambient') === 'ambient'
      ? BEDS[S.id] || null : null;
    if ((this.bed && this.bed.name) !== want) this.switchTo(want);
    if (this.bed && sfx.ac) this.oneShots(sfx.ac.currentTime);
  }

  switchTo(name) {
    const old = this.bed;
    this.bed = null;
    if (old) {
      const t = sfx.ac.currentTime;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setValueAtTime(old.gain.gain.value, t);
      old.gain.gain.linearRampToValueAtTime(0, t + 1.5);
      setTimeout(() => old.nodes.forEach((n) => { try { n.stop ? n.stop() : n.disconnect(); } catch (e) { /* gone */ } }), 1800);
    }
    if (!name || !sfx.ensure() || sfx.ac.state !== 'running') return;
    const ac = sfx.ac, gain = ac.createGain(), nodes = [];
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(0.35, ac.currentTime + 2.5);
    gain.connect(sfx.master);
    const loop = (type, f, q, g, lfoRate = 0, lfoDepth = 0) => {
      const src = ac.createBufferSource(), flt = ac.createBiquadFilter(), amp = ac.createGain();
      src.buffer = sfx.noiseBuf; src.loop = true;
      flt.type = type; flt.frequency.value = f; flt.Q.value = q;
      amp.gain.value = g;
      src.connect(flt).connect(amp).connect(gain);
      src.start();
      nodes.push(src);
      if (lfoRate) {
        const lfo = ac.createOscillator(), lg = ac.createGain();
        lfo.frequency.value = lfoRate; lg.gain.value = lfoDepth;
        lfo.connect(lg).connect(flt.frequency);
        lfo.start();
        nodes.push(lfo);
      }
    };
    if (name === 'wind') { loop('bandpass', 420, 0.8, 0.5, 0.07, 260); loop('bandpass', 900, 2, 0.15, 0.11, 400); }
    if (name === 'fire') loop('lowpass', 380, 0.5, 0.35);
    if (name === 'water') { loop('bandpass', 1400, 0.6, 0.25, 0.9, 500); loop('lowpass', 300, 0.5, 0.25); }
    if (name === 'crowd') { loop('bandpass', 600, 0.7, 0.55, 0.05, 150); loop('bandpass', 1500, 1.2, 0.18); }
    if (name === 'city') { loop('lowpass', 180, 0.7, 0.45); loop('bandpass', 1100, 1, 0.08, 0.2, 300); }
    if (name === 'night') loop('lowpass', 250, 0.5, 0.18, 0.05, 80);
    if (name === 'chimes') loop('bandpass', 500, 0.8, 0.12, 0.06, 200);
    this.bed = { name, gain, nodes };
    this.next = ac.currentTime + 1;
  }

  // occasional sounds layered on the bed
  oneShots(now) {
    if (now < this.next) return;
    const b = this.bed, ac = sfx.ac, out = b.gain, r = Math.random;
    if (b.name === 'fire') {
      for (let i = 0; i < 1 + (r() * 3 | 0); i++) sfx.noise(out, now + r() * 0.2, { dur: 0.03 + r() * 0.04, type: 'highpass', f: 1500 + r() * 3000, gain: 0.25 + r() * 0.4 });
      this.next = now + 0.15 + r() * 0.7;
    } else if (b.name === 'chimes' || b.name === 'wind') {
      if (b.name === 'chimes' || r() < 0.3) {
        const notes = [523, 587, 659, 784, 880, 1047];
        sfx.tone(out, now, { f: notes[r() * notes.length | 0] * 2, dur: 2.5, gain: 0.06 + r() * 0.06, type: 'sine' });
      }
      this.next = now + 1.2 + r() * 3.5;
    } else if (b.name === 'night') {
      // crickets: quick chirp pairs
      for (let i = 0; i < 3; i++) sfx.tone(out, now + i * 0.06, { f: 4200 + r() * 300, dur: 0.035, gain: 0.03, type: 'sine' });
      this.next = now + 0.5 + r() * 1.6;
    } else if (b.name === 'crowd') {
      if (r() < 0.25) sfx.noise(out, now, { dur: 2.2, type: 'bandpass', f: 900, q: 0.6, gain: 0.5, attack: 0.5 }); // a swell
      this.next = now + 3 + r() * 6;
    } else if (b.name === 'water') {
      sfx.tone(out, now, { f: 600 + r() * 900, f2: 1600 + r() * 1200, dur: 0.06, gain: 0.05 }); // bubbles
      this.next = now + 0.2 + r() * 0.9;
    } else if (b.name === 'city') {
      if (r() < 0.2) { sfx.tone(out, now, { f: 659, dur: 1.4, gain: 0.05 }); sfx.tone(out, now + 0.45, { f: 523, dur: 1.6, gain: 0.05 }); }
      this.next = now + 5 + r() * 8;
    } else this.next = now + 2;
    void ac;
  }
}
