// Shared helpers for the EDM / rave pack (rave.js, redrocks.js, launchpad.js).
//
// `beat` - a singleton music analyser. It listens through the microphone (laptop mic or the
// Kinect's mic array) and does energy-based bass onset detection with an adaptive threshold,
// estimates BPM from inter-onset intervals and runs a small phase-locked loop so beat.phase /
// beat.onBeat stay steady even when a kick is missed. If the mic is unavailable, denied, or hears
// no beat, it falls back to a simulated 124 BPM track (with breakdowns, build-ups and drops), so
// scenes always have something to dance to.
//
//   beat.update()   call once per frame from any scene (extra calls in the same frame are ignored)
//   beat.level      0..1 overall loudness          beat.bass   0..1 bass energy (punchy)
//   beat.onBeat     true on the frame a beat lands  beat.bpm    tempo estimate
//   beat.phase      0..1 within the current beat    beat.count  beats so far
//   beat.drop       true on the frame a drop hits (after a breakdown / build-up)
//   beat.build      0..1 how far into a build-up we are (simulated only; 0 otherwise)
//   beat.source     'mic' | 'computer' | 'file' | 'simulated'
//   beat.listen(kind, file)  switch input: 'mic' | 'computer' | 'file' | 'demo'
//
// Also: beam drawing helpers (soft laser beams as stretched additive sprites, much cheaper than
// shadowBlur) and a few festival palettes.

import { clamp } from '../fx.js';

const SIM_BPM = 124;

class Beat {
  constructor() {
    this.level = 0;
    this.bass = 0;
    this.onBeat = false;
    this.onset = false;
    this.drop = false;
    this.build = 0;
    this.bpm = SIM_BPM;
    this.phase = 0;
    this.count = 0;
    this.spectrum = new Float32Array(32); // 0..1 per log-spaced band, 40 Hz..12 kHz (live or simulated)
    this._bandPeak = new Float32Array(32).fill(0.2);
    this.source = 'simulated';
    this._last = 0;
    this._started = false;
    this._simT = 0;
    this._lastBeatAt = 0;
    // mic analysis state
    this._an = null;
    this._bins = null;
    this._hist = [];
    this._onsets = [];
    this._lastOnset = -9;
    this._quietSince = 0;
    this._rawLevel = 0;
    this._now = 0;
  }

  // Default input: the microphone, asked for the first time anybody uses the beat.
  _start() {
    this._started = true;
    if (this.want === 'demo' || this._an) return;
    this.listen(this.want || 'mic').catch(() => { /* denied / no mic: stay simulated */ });
  }

  // Choose what to listen to: 'mic' | 'computer' (screen share with system audio) | 'file' (a File) | 'demo'.
  // Resolves when listening; rejects with a readable message.
  async listen(kind, file) {
    this.want = kind;
    this._detach();
    if (kind === 'demo') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = this._ac && this._ac.state !== 'closed' ? this._ac : new AC();
    this._ac = ac;
    const md = navigator.mediaDevices;
    let src;
    if (kind === 'mic') {
      if (!md || !md.getUserMedia) throw new Error('No microphone access in this browser');
      let stream;
      try {
        stream = await md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      } catch (e) {
        if (/policy|not allowed in this document|disallowed/i.test(e.message || '')) throw new Error('the online preview blocks the microphone. It works in the real app on your laptop: use Music file here');
        if (e.name === 'NotAllowedError') throw new Error('microphone permission was denied');
        if (e.name === 'NotFoundError') throw new Error('no microphone found');
        throw e;
      }
      this._stream = stream;
      src = ac.createMediaStreamSource(stream);
    } else if (kind === 'computer') {
      if (!md || !md.getDisplayMedia) throw new Error('This browser cannot capture computer audio');
      // Chrome only shares audio along with a screen/tab; we drop the video straight away.
      let stream;
      try {
        stream = await md.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false }, systemAudio: 'include', selfBrowserSurface: 'exclude' });
      } catch (e) {
        if (/policy|not allowed in this document|disallowed/i.test(e.message || '')) throw new Error('the online preview blocks computer audio. It works in the real app on your laptop: use Music file here');
        if (e.name === 'NotAllowedError') throw new Error('sharing was cancelled or blocked');
        throw e;
      }
      stream.getVideoTracks().forEach((t) => t.stop());
      if (!stream.getAudioTracks().length) {
        const mac = /Mac/.test(navigator.platform);
        throw new Error(mac ? 'no audio shared. On a Mac, share the Chrome TAB that is playing the music and tick "Share tab audio"' : 'no audio shared. Pick "Entire screen" and tick "Share system audio"');
      }
      stream.getAudioTracks()[0].addEventListener('ended', () => { if (this._kind === 'computer') this._detach(); });
      this._stream = stream;
      src = ac.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    } else if (kind === 'file') {
      const el = new Audio(URL.createObjectURL(file));
      el.loop = true;
      this._el = el;
      src = ac.createMediaElementSource(el);
      src.connect(ac.destination); // a file is also played out loud
      await el.play();
    }
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0.2;
    src.connect(an); // analysis only (mic / computer audio are never routed to the speakers)
    this._src = src;
    this._an = an;
    this._kind = kind;
    this._bins = new Uint8Array(an.frequencyBinCount);
    this._binHz = ac.sampleRate / an.fftSize;
    this._hist = []; this._onsets = []; this._lastOnset = -9;
    const resume = () => ac.state !== 'running' && ac.resume().catch(() => {});
    resume();
    if (!this._resumeHooked) {
      this._resumeHooked = true;
      window.addEventListener('pointerdown', () => this._ac && this._ac.state !== 'running' && this._ac.resume().catch(() => {}));
      window.addEventListener('keydown', () => this._ac && this._ac.state !== 'running' && this._ac.resume().catch(() => {}));
    }
  }

  // One line for the Music menu: what we're hearing right now.
  status() {
    if (this.want === 'demo') return 'Demo beat (no audio input)';
    if (!this._an) return this.want ? 'Not connected: using the demo beat' : 'Not listening yet';
    if (this._ac.state !== 'running') return 'Audio paused: click anywhere to start';
    const name = { mic: 'Microphone', computer: 'Computer audio', file: 'Music file' }[this._kind] || this._kind;
    const meter = '▮'.repeat(Math.round(this._rawLevel * 10)).padEnd(10, '▯');
    if (this.source !== 'simulated') return `${name}: hearing the beat, ${Math.round(this.bpm)} BPM  ${meter}`;
    return this._rawLevel < 0.01 ? `${name}: connected but silent  ${meter}` : `${name}: listening, finding the beat…  ${meter}`;
  }

  _detach() {
    if (this._stream) this._stream.getTracks().forEach((t) => t.stop());
    if (this._el) { this._el.pause(); URL.revokeObjectURL(this._el.src); }
    if (this._src) try { this._src.disconnect(); } catch (e) { /* already gone */ }
    this._stream = this._el = this._src = this._an = null;
  }

  update() {
    const now = performance.now();
    if (now - this._last < 4) return this; // already updated this frame
    const dt = this._last ? Math.min(0.1, (now - this._last) / 1000) : 1 / 60;
    this._last = now;
    this._now = now / 1000;
    if (!this._started) this._start();

    this.onBeat = false;
    this.onset = false;
    this.drop = false;
    const live = this._an && this._ac.state === 'running';
    if (live) this._analyse(dt);
    // Use the live input only while it is actually hearing a beat; otherwise simulate.
    const hearing = live && this._now - this._lastOnset < 4 && this._onsets.length >= 4;
    if (hearing) {
      this.source = this._kind === 'mic' ? 'mic' : this._kind;
      this._pll(dt);
    } else {
      this.source = 'simulated';
      this._simulate(dt);
      if (!live) this._simSpectrum(dt);
    }
    return this;
  }

  // --- microphone: bass energy, adaptive-threshold onsets, BPM from inter-onset intervals
  _analyse(dt) {
    const an = this._an, bins = this._bins;
    an.getByteFrequencyData(bins);
    const hz = this._binHz;
    const b0 = Math.max(1, Math.floor(40 / hz)), b1 = Math.max(b0 + 1, Math.ceil(140 / hz));
    let bass = 0, all = 0;
    for (let i = b0; i <= b1; i++) bass += bins[i];
    bass /= (b1 - b0 + 1) * 255;
    const top = Math.min(bins.length, Math.ceil(8000 / hz));
    for (let i = 1; i < top; i++) all += bins[i];
    all /= top * 255;
    this._rawLevel = Math.min(1, all * 4);

    const h = this._hist;
    h.push(bass);
    if (h.length > 45) h.shift(); // ~0.75 s of history
    let mean = 0;
    for (const v of h) mean += v;
    mean /= h.length;
    let varc = 0;
    for (const v of h) varc += (v - mean) ** 2;
    const sd = Math.sqrt(varc / h.length);
    const thresh = mean + Math.max(0.04, 1.3 * sd);

    // auto-gain so quiet rooms still give lively 0..1 values
    this._peak = Math.max((this._peak || 0.2) * Math.exp(-dt / 6), bass, 0.12);
    this._lpeak = Math.max((this._lpeak || 0.1) * Math.exp(-dt / 6), all, 0.06);
    const bassN = clamp(bass / this._peak, 0, 1);
    this.level += (clamp(all / this._lpeak, 0, 1) - this.level) * Math.min(1, dt * 8);
    this._liveSpectrum(dt);
    this.bass = Math.max(bassN ** 2, this.bass * Math.exp(-dt * 7));

    const t = this._now;
    const rising = bass > (this._prevBass || 0);
    this._prevBass = bass;
    if (bass > thresh && bass > Math.max(0.025, this._peak * 0.3) && rising && t - this._lastOnset > 0.28) {
      const gap = t - this._lastOnset;
      // a beat after >3 s of nothing is a drop
      if (gap > 3 && this.level > 0.5 && this._onsets.length > 0) this.drop = true;
      this._lastOnset = t;
      this.onset = true;
      this._onsets.push(t);
      if (this._onsets.length > 24) this._onsets.shift();
      this._estimateBpm();
    }
  }

  // 32 log-spaced bands with per-band auto gain; rise fast, fall slowly (like a real EQ display)
  _liveSpectrum(dt) {
    const bins = this._bins, hz = this._binHz, sp = this.spectrum, n = sp.length;
    for (let i = 0; i < n; i++) {
      const f0 = 40 * Math.pow(300, i / n), f1 = 40 * Math.pow(300, (i + 1) / n);
      const a = Math.max(1, Math.floor(f0 / hz)), b = Math.max(a, Math.min(bins.length - 1, Math.floor(f1 / hz)));
      let v = 0;
      for (let k = a; k <= b; k++) v = Math.max(v, bins[k]);
      v /= 255;
      this._bandPeak[i] = Math.max(this._bandPeak[i] * Math.exp(-dt / 5), v, 0.08);
      this._setBand(i, clamp(v / this._bandPeak[i], 0, 1) ** 1.5, dt);
    }
  }

  _setBand(i, v, dt) {
    const sp = this.spectrum;
    sp[i] = v > sp[i] ? sp[i] + (v - sp[i]) * Math.min(1, dt * 30) : sp[i] * Math.exp(-dt * 5);
  }

  _simSpectrum(dt) {
    const t = this._now, n = this.spectrum.length;
    for (let i = 0; i < n; i++) {
      const k = i / n;
      const low = this.bass * Math.exp(-i / 3.5);
      const mid = this.level * (0.35 + 0.3 * Math.sin(t * (1.3 + k * 4) + i * 1.7) * Math.sin(t * 0.7 + i));
      const hat = (this.phase % 0.5) < 0.08 && k > 0.6 ? 0.5 * this.level : 0;
      this._setBand(i, clamp(low + mid * (1 - k * 0.55) + hat + Math.random() * 0.06, 0, 1), dt);
    }
  }

  _estimateBpm() {
    const o = this._onsets;
    if (o.length < 4) return;
    // fold each interval (and pairs of intervals) into 85..175 BPM and vote in 1-BPM buckets
    const votes = new Float32Array(200);
    for (let i = 1; i < o.length; i++) {
      for (let k = 1; k <= 2 && i - k >= 0; k++) {
        let bpm = 60 / ((o[i] - o[i - k]) / k);
        if (!isFinite(bpm) || bpm <= 0) continue;
        while (bpm < 85) bpm *= 2;
        while (bpm > 175) bpm /= 2;
        const b = Math.round(bpm);
        votes[b] += 1; votes[b - 1] += 0.5; votes[b + 1] += 0.5;
      }
    }
    let best = 0, bi = this.bpm;
    for (let b = 85; b <= 175; b++) if (votes[b] > best) { best = votes[b]; bi = b; }
    this.bpm += (bi - this.bpm) * 0.35;
  }

  // phase-locked loop: phase runs at bpm and is nudged towards each detected kick
  _pll(dt) {
    this._advance(dt * this.bpm / 60);
    if (this.onset) {
      const err = this.phase > 0.5 ? this.phase - 1 : this.phase; // -0.5..0.5, 0 = on the beat
      if (Math.abs(err) < 0.3) this.phase -= err * 0.45;
      else { this.phase = 0; this._beat(); }
      if (this.phase < 0) this.phase += 1;
    }
    this.build = 0;
  }

  _advance(dPhase) {
    this.phase += dPhase;
    if (this.phase >= 1) {
      this.phase -= Math.floor(this.phase);
      this._beat();
    }
  }

  _beat() {
    if (this._now - this._lastBeatAt < 0.2) return;
    this._lastBeatAt = this._now;
    this.onBeat = true;
    this.count++;
  }

  // --- simulated 124 BPM track: 64-beat cycle = 48 beats groove, 8 breakdown, 8 build, then DROP
  _simulate(dt) {
    this.bpm += (SIM_BPM - this.bpm) * Math.min(1, dt * 2);
    const before = this.count;
    this._advance(dt * this.bpm / 60);
    const pos = this.count % 64;
    if (this.count !== before && pos === 0 && this.count > 0) this.drop = true;
    const p = this.phase;
    let target, bassAmp;
    if (pos < 48) { // groove: accent every 4 beats, a little variety per bar
      const bar = Math.floor(pos / 4);
      bassAmp = (pos % 4 === 0 ? 1 : 0.8) * (0.85 + 0.15 * Math.sin(bar * 1.7));
      target = 0.7 + 0.15 * Math.sin(this.count * 0.37) + (pos < 4 ? 0.15 : 0);
      this.build = 0;
    } else if (pos < 56) { // breakdown: kick drops out
      bassAmp = 0.12;
      target = 0.35 + 0.05 * Math.sin(this._now * 2);
      this.build = 0;
    } else { // build-up: rising level, kicks come back faster
      const k = (pos - 56 + p) / 8;
      this.build = k;
      bassAmp = 0.3 + 0.4 * k;
      target = 0.4 + 0.55 * k;
      if (k > 0.5 && (p % 0.5) < 0.12) this.bass = Math.max(this.bass, bassAmp); // 8th-note roll
    }
    this.bass = Math.max(bassAmp * Math.exp(-p * 7), this.bass * Math.exp(-dt * 9));
    this.level += (clamp(target + this.bass * 0.15, 0, 1) - this.level) * Math.min(1, dt * 6);
  }
}

export const beat = new Beat();

// ------------------------------------------------------------------ visual helpers

// Festival palettes (rgb strings), cycled by the scenes.
export const PALETTES = [
  ['0,255,140', '0,200,255', '120,90,255'], // green / cyan / violet
  ['255,40,120', '255,170,0', '255,255,80'], // magenta / amber / yellow
  ['80,140,255', '255,60,200', '255,255,255'], // blue / pink / white
  ['255,40,40', '255,140,30', '255,230,180'], // red / orange / warm white
  ['0,255,255', '180,80,255', '0,255,120'], // cyan / purple / green
  ['255,255,255', '0,180,255', '255,0,90'], // white / azure / hot pink
];

// Soft beam sprite: bright along its spine, gaussian falloff across, fading along its length.
const beamCache = new Map();
export function beamSprite(rgb) {
  if (beamCache.has(rgb)) return beamCache.get(rgb);
  const w = 256, h = 32;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  const [r, gg, b] = rgb.split(',').map(Number);
  for (let y = 0; y < h; y++) {
    const d = (y + 0.5 - h / 2) / (h / 2);
    const across = Math.exp(-d * d * 9) * 0.75 + Math.exp(-d * d * 120) * 0.6;
    for (let x = 0; x < w; x++) {
      const along = 1 - 0.75 * (x / w);
      const a = clamp(across * along, 0, 1);
      const core = Math.exp(-d * d * 160); // white-hot centre line
      const o = (y * w + x) * 4;
      img.data[o] = r + (255 - r) * core * 0.7;
      img.data[o + 1] = gg + (255 - gg) * core * 0.7;
      img.data[o + 2] = b + (255 - b) * core * 0.7;
      img.data[o + 3] = 255 * a;
    }
  }
  g.putImageData(img, 0, 0);
  beamCache.set(rgb, c);
  return c;
}

// Draw a beam from (x, y) at angle a. Call inside a 'lighter' composite for proper glow.
export function drawBeam(ctx, x, y, a, len, width, rgb, alpha = 1) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.drawImage(beamSprite(rgb), 0, -width / 2, len, width);
  ctx.restore();
}

// Beam between two points.
export function drawBeamTo(ctx, x0, y0, x1, y1, width, rgb, alpha = 1) {
  drawBeam(ctx, x0, y0, Math.atan2(y1 - y0, x1 - x0), Math.hypot(x1 - x0, y1 - y0), width, rgb, alpha);
}

// Small corner badge saying where the beat comes from (drawn in two opposite corners).
export function drawBeatBadge(ctx, W, H, t = 0) {
  const txt = beat.source === 'simulated' ? 'demo beat' : 'listening to the music';
  ctx.save();
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.globalAlpha = 0.38 + 0.12 * (1 - beat.phase);
  ctx.fillStyle = '#cfd8ff';
  const dot = (x, y) => { ctx.beginPath(); ctx.arc(x, y, 5 + 3 * beat.bass, 0, 6.283); ctx.fill(); };
  ctx.textAlign = 'right';
  ctx.fillText(txt, W - 26, H - 22);
  dot(W - 34 - ctx.measureText(txt).width, H - 22);
  ctx.translate(26, 22);
  ctx.rotate(Math.PI);
  ctx.fillText(txt, 0, 0);
  dot(-8 - ctx.measureText(txt).width, 0);
  ctx.restore();
}
