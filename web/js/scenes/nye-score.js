// NYE Ball Drop Show soundtrack: an original score synthesised live with WebAudio (no files).
//
//   import { NyeScore } from './nye-score.js';
//   const score = new NyeScore(app);
//   score.update(msToMidnight);      // every frame (negative after midnight)
//   score.level / score.beat / score.bar / score.section / score.accent   // read for visuals
//   score.stop();                    // ~1 s fade out, releases everything
//
// Timeline (song time s = 900 - ms/1000, so s = 0 at 15:00 to go and s = 900 at midnight; 120 BPM,
// one bar = 2 s exactly, so bars, beats and countdown seconds all line up with the real clock):
//   intro     15:00 - 5:00  warm pads, FM bells and arpeggios, a hook; shaker, bass and a soft kick
//                           come in around 10:00; breakdowns every few phrases (32 s phrases)
//   build      5:00 - 1:00  claps, open hats, brighter filters, denser arps, rolls and risers
//   final      1:00 - 0:00  drone + heartbeat, timpani, riser, a big stab on every second from 10
//   midnight   0:00 - 0:20  impact, crowd roar, air horns, a triumphant fanfare
//   celebrate  after 0:20   "Auld Lang Syne" (trad.) on bells and strings, then a dance groove (loops)
//
// Everything is scheduled from the clock with a lookahead sequencer on the AudioContext timeline,
// so it is exact at any frame rate and can start (or be re-targeted) at any point. With sfx.enabled
// off it stays silent (no nodes created) but beat / bar / section keep advancing for the visuals.

import { sfx } from '../sfx.js';

const BPM = 120, SPB = 60 / BPM, STEP = SPB / 4;   // 0.5 s beats, 0.125 s sixteenths
const MID = 900;                                    // song time of midnight
const FINAL = 840, CELEB = 920, CELEB_BAR = 460;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// deterministic per-step randomness (so the arrangement is identical whenever you start)
function hash(a, b = 0) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function mulberry(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- harmony (key of F major)
const CH = {
  F: { root: 41, pad: [57, 60, 65, 69], tones: [65, 69, 72] },
  Dm: { root: 38, pad: [57, 62, 65, 69], tones: [62, 65, 69] },
  Bb: { root: 46, pad: [58, 62, 65, 70], tones: [58, 62, 65] },
  C: { root: 36, pad: [55, 60, 64, 67], tones: [60, 64, 67] },
  Csus: { root: 36, pad: [55, 60, 65, 67], tones: [60, 65, 67] },
  Gm: { root: 43, pad: [55, 62, 65, 70], tones: [62, 67, 70] },
  Am: { root: 45, pad: [57, 60, 64, 69], tones: [60, 64, 69] },
  Bbmaj7: { root: 46, pad: [57, 62, 65, 69], tones: [62, 65, 69] },
  Gm7: { root: 43, pad: [53, 58, 62, 65], tones: [62, 65, 70] },
  Am7: { root: 45, pad: [55, 60, 64, 67], tones: [60, 64, 67] },
  Fc: { root: 36, pad: [57, 60, 65, 72], tones: [65, 69, 72] },   // F/C
};
const PROGS = {
  A: ['F', 'Dm', 'Bb', 'C', 'F', 'Dm', 'Bb', 'Csus'],
  B: ['Bb', 'F', 'Gm', 'C', 'Bb', 'F', 'Gm7', 'C'],
  C: ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Fc', 'C'],
  D: ['Gm7', 'Am7', 'Bbmaj7', 'C', 'Gm7', 'Am7', 'Bbmaj7', 'Csus'],
};
// one entry per 32 s phrase (phrase p starts at bar 4 + 16p); final starts at bar 420 = phrase 26
const PLAN = 'AABACADACBACADABCDAACDABCDA';
const BREAKS = new Set([3, 12, 16, 20, 24]);

// original hook over progression A (eighth-note durations), two 8-bar halves
const HOOK1 = [[72, 2], [77, 2], [76, 2], [77, 2], [81, 4], [79, 2], [77, 2], [74, 2], [77, 2], [81, 2], [84, 6], [81, 2], [79, 2],
  [82, 4], [81, 2], [79, 2], [77, 4], [74, 4], [76, 4], [77, 2], [79, 2], [72, 8]];
const HOOK2 = [[72, 2], [77, 2], [76, 2], [77, 2], [81, 4], [79, 2], [77, 2], [74, 2], [77, 2], [81, 2], [84, 6], [81, 2], [79, 2],
  [82, 4], [84, 2], [86, 2], [84, 4], [82, 4], [79, 4], [81, 2], [79, 2], [76, 8]];

// "Auld Lang Syne" (traditional, public domain), key of F, eighth-note durations. Starts with the
// one-beat pickup; 16 bars + pickup loop exactly (128 eighths).
const ALS_NOTES = [
  [72, 2],                                                       // Should
  [77, 3], [77, 1], [77, 2], [81, 2], [79, 3], [77, 1], [79, 2], [81, 2], [77, 3], [77, 1], [81, 2], [84, 2], [86, 6], [86, 2],
  [84, 3], [81, 1], [81, 2], [77, 2], [79, 3], [77, 1], [79, 2], [81, 2], [77, 3], [74, 1], [74, 2], [72, 2], [77, 6], [86, 2],
  [84, 3], [81, 1], [81, 2], [77, 2], [79, 3], [77, 1], [79, 2], [86, 2], [84, 3], [81, 1], [81, 2], [84, 2], [86, 6], [89, 2],
  [84, 3], [81, 1], [81, 2], [77, 2], [79, 3], [77, 1], [79, 2], [81, 1], [79, 1], [77, 3], [74, 1], [74, 2], [72, 2], [77, 6],
];
const ALS = new Map();  // eighth offset (pickup at -2) -> [midi, eighths]
{ let e = -2; for (const [n, d] of ALS_NOTES) { ALS.set(e, [n, d]); e += d; } }
// harmony per melody bar (two chords per bar where the tune turns)
const ALS_CH = [['F'], ['C'], ['F'], ['Bb'], ['F'], ['C'], ['Dm', 'C'], ['F'], ['F'], ['Gm'], ['F'], ['Bb'], ['F'], ['C'], ['Dm', 'C'], ['F']];

// midnight fanfare (beats) over F C Dm Bb F C Bb C F, bars 451..459
const FAN_CH = ['F', 'C', 'Dm', 'Bb', 'F', 'C', 'Bb', 'C', 'F'];
const FANFARE = [
  [[72, 1], [77, 1], [81, 2]], [[79, 1.5], [77, 0.5], [76, 1], [72, 1]], [[74, 1], [77, 1], [81, 1], [86, 1]], [[84, 3], [82, 1]],
  [[81, 1.5], [79, 0.5], [77, 1], [81, 1]], [[79, 4]], [[77, 1], [79, 1], [81, 1], [82, 1]], [[84, 2], [86, 1], [88, 1]], [[89, 4]],
];
// countdown stabs: C major triads climbing from C3 to C6 over the last 10 seconds
const STAB_LOW = [48, 52, 55, 60, 64, 67, 72, 76, 79, 84];
const CMAJ = [0, 4, 7];
const triadFrom = (m) => { const out = []; for (let n = m; out.length < 3; n++) if (CMAJ.includes(((n % 12) + 12) % 12)) out.push(n); return out; };

export function sectionAt(s) {
  const T = MID - s;
  return T > 300 ? 'intro' : T > 60 ? 'build' : T > 0 ? 'final' : T > -20 ? 'midnight' : 'celebrate';
}

export class NyeScore {
  // opts (tests): { ac, out } render into another context (e.g. OfflineAudioContext) / node.
  constructor(app, opts = {}) {
    this.app = app;
    this.opts = opts;
    this.level = 0; this.beat = 0; this.bar = 0; this.section = 'intro'; this.accent = 0;
    this.stopped = false;
    this.ac = null;            // set while sound is live
    this.nextStep = null;      // next 16th to schedule (song steps)
    this.off = 0;              // AudioContext time = song time + off
    this.maxDt = 0.016;
    this._lastNow = 0;
    this._voices = { bell: [], lead: [], bass: [], pad: [] };
    this._duck = null;
    this._file = null;
  }

  // ------------------------------------------------------------------ public API
  update(ms) {
    if (this.stopped) return;
    const tIn = performance.now();
    let s = MID - ms / 1000;
    this._fields(s);
    const want = this.opts.ac || (sfx.enabled && sfx.ensure() && sfx.ac);
    if (want && !this.opts.ac && want.state !== 'running') { want.resume && want.resume().catch(() => {}); this._mute(); return; }
    if (!want) { this._mute(); return; }
    if (!this.ac) this._build(want);
    s += (performance.now() - tIn) / 1000;   // building buffers can take a few ms: keep the clock exact
    this._duckOthers();
    const ac = this.ac, now = ac.currentTime;
    const wall = performance.now() / 1000, dt = this._lastWall ? wall - this._lastWall : 0.016;
    this._lastWall = wall;
    this.maxDt = Math.max(dt, this.maxDt * 0.97);
    const lat = clamp((ac.baseLatency || 0) + (ac.outputLatency || 0), 0, 0.3);
    const raw = now - s - lat;
    if (this.nextStep == null || Math.abs(raw - this.off) > 0.08) this.off = raw;
    else this.off += (raw - this.off) * 0.02;
    const k = Math.ceil(s / STEP - 1e-6);
    // first call, a jump in time (re-targeted clock, tab asleep) or coming back from mute: resync
    if (this.nextStep == null || this.nextStep > k + 16 || this.nextStep < k - 8) this._resync(s, k);
    this._macro(s, now);
    const look = clamp(this.maxDt * 1.5 + 0.1, 0.15, 0.6);
    this._pump(s + look, now);
    this._work(1);
  }

  _work(n) {   // advance background synthesis by n slices (Infinity: finish everything)
    while (n-- > 0 && this._jobs.length) if (this._jobs[0].next().done) this._jobs.shift();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this._unduck();
    if (!this.ac) return;
    const ac = this.ac, t = ac.currentTime, g = this.outGain.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 1);
    const nodes = this._busNodes;
    setTimeout(() => { for (const n of nodes) { try { n.stop ? n.stop() : 0; } catch (e) { /* done */ } try { n.disconnect(); } catch (e) { /* gone */ } } }, 1300);
    this.ac = null;
  }

  // Offline rendering for tests: schedule song time [s0, s1) into an OfflineAudioContext.
  renderRange(s0, s1) {
    const ac = this.opts.ac;
    if (!this.ac) this._build(ac);
    this._work(Infinity);
    this.off = -s0;
    this._resync(s0, Math.ceil(s0 / STEP - 1e-6));
    for (let s = s0; s < s1; s += 0.25) this._macro(s, s - s0);
    this._pump(s1, 0);
  }

  // ------------------------------------------------------------------ visuals fields
  _fields(s) {
    const T = MID - s;
    this.section = sectionAt(s);
    this.bar = Math.floor(s / 2);
    // pulse grid: beats, except the heartbeat part of the final minute (one per second)
    const grid = T > 30 && T <= 60 ? 1 : SPB;
    const ph = ((s % grid) + grid) % grid;
    this.beat = Math.exp(-ph * 7);
    // accents: countdown stabs and the midnight impact
    let acc = 0;
    if (T <= 10 && T > 0) { const fr = ((s % 1) + 1) % 1; acc = Math.exp(-fr * 3) * (0.6 + 0.4 * (10 - Math.ceil(T)) / 9); }
    if (T <= 0 && T > -4) acc = Math.exp(-(-T) * 0.9);
    this.accent = acc;
    let base;
    if (T > 600) base = 0.25 + 0.1 * (900 - T) / 300;
    else if (T > 300) base = 0.35 + 0.15 * (600 - T) / 300;
    else if (T > 60) base = 0.5 + 0.2 * (300 - T) / 240;
    else if (T > 0) base = 0.6 + 0.3 * (60 - T) / 60;
    else if (T > -20) base = 1 - 0.15 * (-T / 20);
    else base = 0.8;
    const p = Math.floor((this.bar - 4) / 16);
    if (T > 60 && BREAKS.has(p) && ((this.bar - 4) % 16) < 12) base *= 0.75;
    this.level = clamp(base * (0.82 + 0.18 * this.beat) + acc * 0.2, 0, 1);
  }

  // ------------------------------------------------------------------ audio graph
  _build(ac) {
    this.ac = ac;
    const nodes = this._busNodes = [];
    const G = (v = 1) => { const g = ac.createGain(); g.gain.value = v; nodes.push(g); return g; };
    const out = this.outGain = G(0);
    // safety soft-clip: unity gain for quiet signals, rounds off peaks (0 dBFS in -> -2.8 dBFS out)
    const sh = ac.createWaveShaper(); nodes.push(sh);
    const curve = new Float32Array(2049);
    for (let i = 0; i < 2049; i++) { const x = i / 1024 - 1; curve[i] = 0.9 * Math.tanh(x / 0.9); }
    sh.curve = curve;
    out.connect(sh).connect(this.opts.out || sfx.master || ac.destination);
    this.mix = G(1); this.mix.connect(out);
    // reverb (generated impulse response: 2.6 s decorrelated noise, darkening as it decays)
    this.rev = ac.createConvolver(); nodes.push(this.rev);
    this.rev.buffer = this._impulse(ac, 2.6);
    this.revIn = G(1); this.revIn.connect(this.rev);
    const revOut = G(0.55); this.rev.connect(revOut).connect(this.mix);
    // ping-pong delay (dotted eighths) with a dark feedback loop
    const merger = ac.createChannelMerger(2); nodes.push(merger);
    const dl = ac.createDelay(1), dr = ac.createDelay(1), fb = G(0.38), dlp = ac.createBiquadFilter();
    nodes.push(dl, dr, dlp);
    dl.delayTime.value = 0.375; dr.delayTime.value = 0.375;
    dlp.type = 'lowpass'; dlp.frequency.value = 3200;
    this.dlyIn = G(1);
    this.dlyIn.connect(dl); dl.connect(merger, 0, 0); dl.connect(dr); dr.connect(merger, 0, 1);
    dr.connect(dlp).connect(fb).connect(dl);
    const dOut = G(0.5); merger.connect(dOut).connect(this.mix); dOut.connect(this.revIn);
    // stereo chorus for pads / strings
    const cm = ac.createChannelMerger(2); nodes.push(cm);
    this.chIn = G(1);
    for (let i = 0; i < 2; i++) {
      const d = ac.createDelay(0.05), lfo = ac.createOscillator(), lg = G(0.0025);
      nodes.push(d, lfo);
      d.delayTime.value = 0.014 + i * 0.005;
      lfo.frequency.value = i ? 0.31 : 0.47;
      lfo.connect(lg).connect(d.delayTime); lfo.start();
      this.chIn.connect(d); d.connect(cm, 0, i);
    }
    const chOut = G(0.8); cm.connect(chOut).connect(this.mix);
    // buses
    const bus = (dry, rev, dly = 0, chorus = 0) => {
      const g = G(1);
      if (dry) g.connect(G(dry)).connect(this.mix);
      if (rev) g.connect(G(rev)).connect(this.revIn);
      if (dly) g.connect(G(dly)).connect(this.dlyIn);
      if (chorus) g.connect(G(chorus)).connect(this.chIn);
      return g;
    };
    // pad: shared lowpass (opens with the build) + sidechain-style duck from the kick
    this.padDuck = G(1);
    this.padLP = ac.createBiquadFilter(); nodes.push(this.padLP);
    this.padLP.type = 'lowpass'; this.padLP.frequency.value = 700; this.padLP.Q.value = 0.6;
    this.padIn = G(1);
    this.padIn.connect(this.padLP).connect(this.padDuck).connect(bus(0.5, 0.5, 0, 0.7));
    this.bellBus = bus(0.7, 0.45, 0.32);
    this.leadBus = bus(1, 0.45, 0.28);
    this.drumBus = bus(0.4, 0.035);
    this.bassBus = bus(1, 0.03);
    this.fxBus = bus(0.55, 0.3);
    this.brassBus = bus(0.8, 0.4, 0, 0.3);
    this.strBus = bus(0.45, 0.6, 0, 0.6);
    this.panners = {};
    for (const k of [-0.6, -0.3, 0.3, 0.6]) {
      const p = ac.createStereoPanner(); nodes.push(p); p.pan.value = k; this.panners[k] = p;
    }
    this.bellPan = [-0.6, -0.3, 0.3, 0.6].map((k) => { const g = G(3.5); g.connect(this.panners[k]); return g; });
    for (const k of [-0.6, -0.3, 0.3, 0.6]) this.panners[k].connect(this.bellBus);
    // tests: opts.solo = 'drumBus' | 'bellBus' | ... renders one stem
    if (this.opts.solo) for (const k of ['padIn', 'bellBus', 'leadBus', 'drumBus', 'bassBus', 'fxBus', 'brassBus', 'strBus']) if (k !== this.opts.solo) this[k].gain.value = 0;
    // waves and samples
    this.warm = this._wave(ac, 40, 1.25);
    this.bright = this._wave(ac, 60, 1);
    this.noise = this._noiseBuf(ac, 2);
    this.smp = {};
    this._jobs = [this._drums(ac), this._crowd(ac)];   // run a slice per frame (see _work)
  }

  _wave(ac, n, roll) {
    const re = new Float32Array(n + 1), im = new Float32Array(n + 1);
    for (let i = 1; i <= n; i++) im[i] = (i % 2 ? 1 : -1) / Math.pow(i, roll);
    return ac.createPeriodicWave(re, im);
  }

  _noiseBuf(ac, sec) {
    const b = ac.createBuffer(2, Math.floor(ac.sampleRate * sec), ac.sampleRate), r = mulberry(7);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }
    return b;
  }

  _impulse(ac, sec) {
    const sr = ac.sampleRate, n = Math.floor(sr * sec), b = ac.createBuffer(2, n, sr), r = mulberry(99);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, pre = t < 0.018 ? 0 : 1;
        const a = 0.25 + 0.7 * Math.min(1, t / sec);       // damping grows: highs die first
        lp += (r() * 2 - 1 - lp) * (1 - a);
        d[i] = pre * lp * Math.exp(-t * 6.9 / sec) * (1 + (t < 0.08 ? 1.5 : 0));
      }
    }
    return b;
  }

  // sampled-from-synthesis drums (computed once in JS, then played as buffers: cheap)
  // a generator: builds one sound per call to next(), so the work is spread over frames
  *_drums(ac) {
    const S = this.smp, full = ac.sampleRate, half = Math.round(full / 2), r = mulberry(1234);
    let sr = half;
    const mk = function* (sec, ch, fn) {
      const n = Math.floor(sec * sr), b = ac.createBuffer(ch, n, sr);
      for (let c = 0; c < ch; c++) { fn(b.getChannelData(c), c, n); yield; }
      let pk = 0;
      for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i])); }
      if (pk > 0) for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] /= pk; }
      return b;
    };
    const hp = (d, f) => { const a = Math.exp(-2 * Math.PI * f / sr); let x1 = 0, y1 = 0; for (let i = 0; i < d.length; i++) { const y = a * (y1 + d[i] - x1); x1 = d[i]; d[i] = y1 = y; } };
    const lp = (d, f) => { const a = Math.exp(-2 * Math.PI * f / sr); let y = 0; for (let i = 0; i < d.length; i++) d[i] = y = d[i] * (1 - a) + y * a; };
    const metal = (d, n) => {   // six detuned square waves (808-style cymbal) + noise
      const inc = [2, 3, 4.16, 5.43, 6.79, 8.21].map((k) => k * 41 / sr), ph = [0, 0, 0, 0, 0, 0];
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let j = 0; j < 6; j++) { let p = ph[j] + inc[j]; if (p >= 1) p -= 1; ph[j] = p; v += p < 0.5 ? 1 : -1; }
        d[i] = v / 6 + (r() * 2 - 1) * 0.5;
      }
    };
    S.kick = yield* mk(0.5, 1, (d, c, n) => {
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, f = 47 + 115 * Math.exp(-t * 26) + 400 * Math.exp(-t * 180);
        ph += 2 * Math.PI * f / sr;
        const env = Math.min(1, t / 0.0015) * Math.exp(-t * 5.5);
        d[i] = Math.tanh(1.7 * (Math.sin(ph) * env + (t < 0.004 ? (r() * 2 - 1) * 0.3 * (1 - t / 0.004) : 0)));
      }
    });
    yield;
    S.softkick = yield* mk(0.45, 1, (d, c, n) => {
      let ph = 0;
      for (let i = 0; i < n; i++) { const t = i / sr; ph += 2 * Math.PI * (50 + 55 * Math.exp(-t * 22)) / sr; d[i] = Math.sin(ph) * Math.min(1, t / 0.004) * Math.exp(-t * 7); }
    });
    yield;
    S.snare = yield* mk(0.4, 1, (d, c, n) => {
      const nz = new Float32Array(n); for (let i = 0; i < n; i++) nz[i] = r() * 2 - 1; hp(nz, 1200);
      let ph = 0;
      for (let i = 0; i < n; i++) { const t = i / sr; ph += 2 * Math.PI * 190 * (1 + 0.35 * Math.exp(-t * 40)) / sr; d[i] = Math.sin(ph) * Math.exp(-t * 20) * 0.7 + nz[i] * Math.exp(-t * 13) * 0.8; }
    });
    yield;
    S.clap = yield* mk(0.4, 1, (d, c, n) => {
      for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
      hp(d, 700); lp(d, 3200);
      for (let i = 0; i < n; i++) {
        const t = i / sr; let e = 0;
        for (const t0 of [0, 0.011, 0.023]) if (t >= t0) e = Math.max(e, Math.exp(-(t - t0) * 190));
        if (t >= 0.034) e = Math.max(e, Math.exp(-(t - 0.034) * 15));
        d[i] *= e;
      }
    });
    yield;
    sr = full;
    S.hat = yield* mk(0.09, 1, (d, c, n) => { metal(d, n); hp(d, 6500); hp(d, 6500); for (let i = 0; i < n; i++) d[i] *= Math.exp(-(i / sr) * 60); });
    yield;
    S.ohat = yield* mk(0.5, 1, (d, c, n) => { metal(d, n); hp(d, 6000); hp(d, 6000); for (let i = 0; i < n; i++) d[i] *= Math.exp(-(i / sr) * 8); });
    yield;
    S.crash = yield* mk(2.6, 2, (d, c, n) => {
      metal(d, n); for (let i = 0; i < n; i++) d[i] = d[i] * 0.5 + (r() * 2 - 1);
      hp(d, 3500); hp(d, 2500);
      const k1 = Math.exp(-1.5 / sr), k2 = Math.exp(-12 / sr), att = 0.003 * sr; let e1 = 0.8, e2 = 0.6;
      for (let i = 0; i < n; i++) { d[i] *= Math.min(1, i / att) * (e1 + e2); e1 *= k1; e2 *= k2; }
    });
    yield;
    sr = half;
    S.timp = yield* mk(2.2, 1, (d, c, n) => {
      const parts = [[1, 1, 2.2], [1.5, 0.45, 3], [1.99, 0.3, 4], [2.44, 0.16, 5.5]], ph = [0, 0, 0, 0];
      const nz = new Float32Array(n); for (let i = 0; i < n; i++) nz[i] = r() * 2 - 1; lp(nz, 350); lp(nz, 350);
      for (let i = 0; i < n; i++) {
        const t = i / sr, bend = 1 + 0.035 * Math.exp(-t * 18); let v = 0;
        parts.forEach(([k, a, dec], j) => { ph[j] += 2 * Math.PI * 98 * k * bend / sr; v += Math.sin(ph[j]) * a * Math.exp(-t * dec); });
        d[i] = Math.tanh(1.3 * (v * Math.min(1, t / 0.003) + nz[i] * 6 * Math.exp(-t * 35)));
      }
    });
    yield;
    S.heart = yield* mk(0.65, 1, (d, c, n) => {
      const nz = new Float32Array(n); for (let i = 0; i < n; i++) nz[i] = r() * 2 - 1; lp(nz, 180); lp(nz, 180);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr; let v = 0;
        for (const [t0, f, a] of [[0, 50, 1], [0.24, 60, 0.7]]) if (t >= t0) { const u = t - t0; v += a * Math.min(1, u / 0.012) * Math.exp(-u * 16) * (Math.sin(2 * Math.PI * f * u * (1 + 0.3 * Math.exp(-u * 30))) + nz[i] * 3); }
        ph += 0; d[i] = Math.tanh(1.5 * v);
      }
    });
    yield;
    S.boom = yield* mk(1.6, 1, (d, c, n) => {
      let ph = 0;
      for (let i = 0; i < n; i++) { const t = i / sr; ph += 2 * Math.PI * (36 + 70 * Math.exp(-t * 7)) / sr; d[i] = Math.tanh(2 * Math.sin(ph) * Math.min(1, t / 0.002) * Math.exp(-t * 2.6)); }
    });
    yield;
    S.impact = yield* mk(5, 2, (d, c, n) => {
      const nz = new Float32Array(n); for (let i = 0; i < n; i++) nz[i] = r() * 2 - 1;
      const hi = Float32Array.from(nz); hp(hi, 3000);
      let y = 0, ph = 0, a = 0, eS = 1, eN = 2.2, eH = 0.35, eF = 1;
      const kS = Math.exp(-0.75 / sr), kN = Math.exp(-1.8 / sr), kH = Math.exp(-0.9 / sr), kF = Math.exp(-1.6 / sr), kA = Math.exp(-3 * 32 / sr);
      let eA = 1;
      for (let i = 0; i < n; i++) {
        if ((i & 31) === 0) { a = Math.exp(-2 * Math.PI * (200 + 3000 * eA) / sr); eA *= kA; }
        y = nz[i] * (1 - a) + y * a;
        ph += 2 * Math.PI * (27 + 62 * eF) / sr; eF *= kF;
        const sub = Math.sin(ph) * eS * Math.min(1, i / (0.003 * sr));
        d[i] = Math.tanh(1.6 * (sub + y * eN + hi[i] * eH));
        eS *= kS; eN *= kN; eH *= kH;
      }
    });
    yield;
  }

  // crowd roar: ~26 yelling voices (formant-filtered noise with syllable envelopes), applause, whistles
  *_crowd(ac) {
    const sr = Math.round(ac.sampleRate / 2), sec = 8, n = Math.floor(sr * sec), b = ac.createBuffer(2, n, sr), r = mulberry(2027);
    const L = b.getChannelData(0), R = b.getChannelData(1), tmp = new Float32Array(n);
    const env = (t) => Math.min(1, t / 0.5) * (t < 4 ? 1 : 0.35 + 0.65 * Math.exp(-(t - 4) * 0.35)) * (t > sec - 1 ? (sec - t) : 1);
    const bp = (f, q) => { const w = 2 * Math.PI * f / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al; return [al / a0, 0, -al / a0, -2 * Math.cos(w) / a0, (1 - al) / a0]; };
    const NZ = new Float32Array(65536); for (let i = 0; i < 65536; i++) NZ[i] = r() * 2 - 1;
    yield;
    for (let v = 0; v < 16; v++) {
      const [b0, b1, b2, a1, a2] = bp(350 + r() * 2400, 2 + r() * 5), pan = r(), rate = 2 + r() * 5, phs = r() * 7;
      const i0 = Math.floor(r() * 0.4 * sr), no = (r() * 65536) | 0;
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0, gg = 0;
      for (let i = i0; i < n; i++) {
        const x = NZ[(i + no) & 65535], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y;
        if ((i & 31) === 0) { const t = i / sr; gg = (0.35 + 0.65 * Math.max(0, Math.sin(2 * Math.PI * rate * t + phs + Math.sin(t * 1.3 + v)))) * env(t) * 1.2; }
        const g = y * gg;
        L[i] += g * (1 - pan); R[i] += g * pan;
      }
      yield;
    }
    // broad roar bed
    let y = 0, e = 0; for (let i = 0; i < n; i++) { y += (NZ[(i * 7) & 65535] - y) * 0.12; tmp[i] = y; }
    for (let i = 0; i < n; i++) { if ((i & 31) === 0) e = env(i / sr) * 1.4; L[i] += tmp[i] * e; R[i] += tmp[(i + 4801) % n] * e; }
    yield;
    // applause: lots of short band-limited clicks
    for (let c = 0; c < 700; c++) {
      const t0 = 0.3 + Math.pow(r(), 1.3) * (sec - 1.5), i0 = Math.floor(t0 * sr), len = Math.floor(sr * 0.012), pan = r(), a = 0.4 * env(t0) * (0.4 + r());
      let z = 0, e = a; const k = Math.exp(-4 / len), no = (r() * 65536) | 0;
      for (let i = 0; i < len && i0 + i < n; i++) { z += (NZ[(i + no) & 65535] - z) * 0.5; const g = z * e; e *= k; L[i0 + i] += g * (1 - pan); R[i0 + i] += g * pan; }
    }
    yield;
    // two-finger whistles and "woo"s
    for (let w = 0; w < 7; w++) {
      const t0 = 0.3 + r() * 4.5, dur = 0.5 + r() * 0.8, f0 = w < 4 ? 2200 + r() * 900 : 380 + r() * 250, up = w < 4 ? 1 + r() * 0.25 : 1.6, pan = r();
      const i0 = Math.floor(t0 * sr), len = Math.floor(dur * sr); let ph = 0;
      for (let i = 0; i < len && i0 + i < n; i++) {
        const u = i / len, f = f0 * (1 + (up - 1) * Math.sin(Math.PI * u * 0.8)) * (1 + 0.01 * Math.sin(i / sr * 2 * Math.PI * 6));
        ph += 2 * Math.PI * f / sr;
        const s = w < 4 ? Math.sin(ph) : Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph);
        const g = s * Math.sin(Math.PI * u) * (w < 4 ? 0.18 : 0.12);
        L[i0 + i] += g * (1 - pan); R[i0 + i] += g * pan;
      }
      yield;
    }
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
    for (let i = 0; i < n; i++) { L[i] /= pk; R[i] /= pk; }
    this.crowd = b;
  }

  // ------------------------------------------------------------------ helpers (all take AudioContext time t)
  _canVoice(kind, t, end, cap) {
    const v = this._voices[kind];
    for (let i = v.length - 1; i >= 0; i--) if (v[i] < t) v.splice(i, 1);
    if (v.length >= cap) return false;
    v.push(end); return true;
  }

  _smp(name, t, gain, out, rate = 1, offset = 0) {
    if (this.opts.log) this.opts.log.push([name, t, rate, gain]);
    const buf = this.smp[name] || this[name];
    if (!buf) return null;   // still being synthesised (first few frames only)
    const ac = this.ac, src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = buf;
    src.playbackRate.value = rate;
    g.gain.value = gain;
    src.connect(g).connect(out || this.drumBus);
    src.start(t, offset);
    return g;
  }

  bell(t, m, vel, dur = 1.3, ratio = 3.5, pan = -1) {
    if (!this._canVoice('bell', t, t + dur, 14)) return;
    if (this.opts.log) this.opts.log.push(['bell', t, m, vel]);
    const ac = this.ac, f = mtof(m), c = ac.createOscillator(), mo = ac.createOscillator(), mg = ac.createGain(), g = ac.createGain();
    c.frequency.value = f; mo.frequency.value = f * ratio;
    mg.gain.setValueAtTime(f * 1.8, t); mg.gain.exponentialRampToValueAtTime(f * 0.08, t + dur * 0.6);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    mo.connect(mg).connect(c.frequency);
    c.connect(g).connect(this.bellPan[pan < 0 ? (m * 7) % 4 : pan]);
    c.start(t); mo.start(t); c.stop(t + dur + 0.02); mo.stop(t + dur + 0.02);
  }

  pad(t, notes, dur, vel, fadeIn = 0.9, wave = this.warm, out = this.padIn) {
    const ac = this.ac, g = ac.createGain(), rel = 1.4;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel, t + fadeIn);
    g.gain.setValueAtTime(vel, t + Math.max(fadeIn, dur - 0.2)); g.gain.linearRampToValueAtTime(0.0001, t + dur + rel);
    g.connect(out);
    for (const m of notes) for (const det of [-9, 9]) {
      const o = ac.createOscillator();
      o.setPeriodicWave(wave); o.frequency.value = mtof(m); o.detune.value = det + (hash(m, det) - 0.5) * 4;
      o.connect(g); o.start(t); o.stop(t + dur + rel + 0.05);
    }
  }

  bass(t, m, dur, vel, cut = 500) {
    if (!this._canVoice('bass', t, t + dur, 4)) return;
    const ac = this.ac, o = ac.createOscillator(), sub = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.setPeriodicWave(this.bright); o.frequency.value = mtof(m); sub.frequency.value = mtof(m - 12);
    f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(cut * 2.5, t); f.frequency.exponentialRampToValueAtTime(cut * 0.6, t + Math.min(dur, 0.35));
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel, t + 0.006);
    g.gain.setValueAtTime(vel * 0.8, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const sg = ac.createGain(); sg.gain.value = 0.75;
    o.connect(f).connect(g); sub.connect(sg).connect(g); g.connect(this.bassBus);
    o.start(t); sub.start(t); o.stop(t + dur + 0.02); sub.stop(t + dur + 0.02);
  }

  lead(t, m, dur, vel, bright = 1) {
    if (!this._canVoice('lead', t, t + dur + 0.3, 4)) return;
    if (this.opts.log) this.opts.log.push(['lead', t, m, vel]);
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'lowpass'; f.Q.value = 1.5;
    f.frequency.setValueAtTime(900 + 3200 * bright, t); f.frequency.exponentialRampToValueAtTime(700 + 900 * bright, t + 0.35);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel, t + 0.01);
    g.gain.setTargetAtTime(vel * 0.55, t + 0.05, 0.2); g.gain.setTargetAtTime(0.0001, t + dur, 0.09);
    f.connect(g).connect(this.leadBus);
    for (const det of [-11, 11]) {
      const o = ac.createOscillator(); o.setPeriodicWave(this.bright); o.frequency.value = mtof(m); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.6);
    }
  }

  brass(t, notes, dur, vel, peak = 2600) {
    if (this.opts.log) this.opts.log.push(['brass', t, notes.join(' '), vel]);
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'lowpass'; f.Q.value = 1;
    f.frequency.setValueAtTime(350, t); f.frequency.exponentialRampToValueAtTime(peak, t + 0.09); f.frequency.exponentialRampToValueAtTime(peak * 0.55, t + 0.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel, t + 0.04);
    g.gain.setTargetAtTime(vel * 0.7, t + 0.1, 0.25); g.gain.setTargetAtTime(0.0001, t + dur, 0.12);
    f.connect(g).connect(this.brassBus);
    for (const m of notes) for (const det of [-7, 7]) {
      const o = ac.createOscillator(); o.setPeriodicWave(this.bright); o.frequency.setValueAtTime(mtof(m) * 0.985, t);
      o.frequency.exponentialRampToValueAtTime(mtof(m), t + 0.06); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.7);
    }
  }

  strings(t, notes, dur, vel, fadeIn = 0.35) { this.pad(t, notes, dur, vel, fadeIn, this.warm, this.strBus); }

  horn(t, dur, vel, base = 58) {
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain(), pan = ac.createStereoPanner();
    f.type = 'lowpass'; f.frequency.value = 2400; f.Q.value = 3;
    pan.pan.value = hash(Math.floor(t * 10)) * 1.4 - 0.7;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel, t + 0.025);
    g.gain.setValueAtTime(vel, t + dur - 0.06); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(pan).connect(this.fxBus);
    for (const [k, det] of [[0, -6], [0, 6], [7, 0], [12, 3]]) {
      const o = ac.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(mtof(base + k) * 0.93, t); o.frequency.exponentialRampToValueAtTime(mtof(base + k), t + 0.05);
      o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + 0.02);
    }
  }

  // noise sweep (risers / whooshes); t0 song-time aware so it can join half way
  sweep(t, dur, f0, f1, vel, q = 1.5, from = 0) {
    const ac = this.ac, src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = this.noise; src.loop = true;
    const fs = f0 * Math.pow(f1 / f0, from), rem = dur * (1 - from);
    f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(fs, t); f.frequency.exponentialRampToValueAtTime(f1, t + rem);
    g.gain.setValueAtTime(Math.max(0.0001, vel * from * from), t); g.gain.linearRampToValueAtTime(vel, t + rem);
    g.gain.linearRampToValueAtTime(0.0001, t + rem + 0.06);
    src.connect(f).connect(g).connect(this.fxBus);
    src.start(t, hash(Math.floor(t)) * 1.5); src.stop(t + rem + 0.1);
  }

  // ------------------------------------------------------------------ scheduling
  _mute() {
    if (this.ac && !this.opts.ac) {
      const t = this.ac.currentTime, g = this.outGain.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 0.3);
    }
    this.nextStep = null;   // resync (and catch up long sounds) when sound comes back
    this._outT = null;
    this._unduck();
  }

  _macro(s, now) {
    const T = MID - s, I = clamp(s / FINAL, 0, 1);
    const target = T > 300 ? 0.62 + 0.1 * I : T > 60 ? 0.74 + 0.08 * (300 - T) / 240 : T > 0 ? 0.84 : T > -20 ? 0.95 : 0.85;
    const g = this.outGain.gain, q = Math.round(target * 100) / 100;
    if (this._outT !== q) {
      g.cancelScheduledValues(now); g.setValueAtTime(g.value, now);
      g.setTargetAtTime(q, now, this._outT == null ? 0.25 : 1.5); this._outT = q;
    }
    // pad filter opens with intensity (stepped every 0.5 s of song time to keep automation light)
    const cut = T > 60 ? 600 + 3600 * Math.pow(I, 1.6) : T > 0 ? 1200 : 3000;
    if (!this._cutT || Math.abs(this._cutT - cut) > 30) {
      const f = this.padLP.frequency; f.cancelScheduledValues(now); f.setValueAtTime(f.value, now); f.setTargetAtTime(cut, now, 0.8); this._cutT = cut;
    }
  }

  _resync(s, k) {
    this.nextStep = k;
    this._voices = { bell: [], lead: [], bass: [], pad: [] };
    const t = Math.max(this.ac.currentTime, s + this.off) + 0.02;
    this._catchUp(s, t);
  }

  // join long sounds that are already under way at song time s
  _catchUp(s, t) {
    const T = MID - s, b = Math.floor(s / 2);
    if (s < FINAL) {
      const cs = Math.floor(s / 4) * 4, left = cs + 4 - s;
      if (left > 0.8) { const ch = CH[this._chordAt(b)]; this.pad(t, ch.pad, left, this._padVel(s), 0.6); }
    } else if (s < MID) {
      if (MID - s > 2) this._drone(t, MID - s, (s - FINAL) / 60);
      if (s > 860 && s < 899.5) this._riser(t, s);
    } else if (s < MID + 7.5) {
      const off = s - (MID + 0.1);
      if (off > 0 && this._getCrowd()) this._smp('crowd', t, 0.62, this.fxBus, 1, off);
    }
    if (T < -20 && b >= CELEB_BAR && b < CELEB_BAR + 32) {   // half-time strings
      const hb = Math.floor((b - CELEB_BAR) / 2) * 2 + CELEB_BAR, left = hb * 2 + 4 - s;
      if (left > 0.8) this.strings(t, CH[this._alsChord(b, 0)].pad, left, 0.075, 0.5);
    }
  }

  _pump(sEnd, now) {
    const ac = this.ac;
    while (this.nextStep * STEP < sEnd) {
      const k = this.nextStep++, t = k * STEP + this.off;
      if (t < now - 0.03) continue;              // missed (shouldn't happen with the adaptive lookahead)
      try { this._step(k, Math.max(t, now), now); } catch (e) { /* never let the score break the show */ if (this.opts.ac) throw e; if (!this._warned) { this._warned = 1; console.warn('NyeScore:', e); } }
    }
    void ac;
  }

  _chordAt(b) {
    if (b < 4) return 'F';
    const p = Math.floor((b - 4) / 16), inP = (b - 4) % 16;
    return PROGS[PLAN[clamp(p, 0, PLAN.length - 1)]][(inP >> 1) % 8];
  }
  _padVel(s) { return 0.05 + 0.02 * clamp(s / FINAL, 0, 1); }

  _step(k, t, now) {
    const s = k * STEP;
    if (s < FINAL) this._stepBuild(k, s, t);
    else if (s < MID) this._stepFinal(k, s, t);
    else if (s < CELEB - 1) this._stepMidnight(k, s, t);
    if (s >= CELEB - 1) this._stepCelebrate(k, s, t);
    void now;
  }

  // ---------------------------------------------- 15:00 -> 1:00
  _stepBuild(k, s, t) {
    const b = Math.floor(k / 16), st = ((k % 16) + 16) % 16, I = clamp(s / FINAL, 0, 1);
    const pb = b - 4, p = pb < 0 ? -1 : Math.floor(pb / 16), inP = pb < 0 ? pb + 4 : pb % 16;
    const prog = p < 0 ? 'A' : PLAN[Math.min(p, PLAN.length - 1)];
    const chName = this._chordAt(b), ch = CH[chName];
    const brk = BREAKS.has(p), brkQuiet = brk && inP < 12, brkRoll = brk && inP >= 12;
    const kickOn = p >= 9 && !brkQuiet, build = p >= 18;
    const r = (salt) => hash(k, salt);

    // pads on every chord change (2 bars)
    if (st === 0 && b % 2 === 0) this.pad(t, ch.pad, 4, this._padVel(s) * (brkQuiet ? 1.25 : 1), p < 0 ? 3 : 0.7);
    // gentle intro swell and a glitter run into each phrase
    if (inP === 15 && st === 8 && p >= 0) for (let i = 0; i < 6; i++) this.bell(t + i * STEP / 2, ch.tones[i % 3] + 24 - (i > 2 ? 0 : 12), 0.05 + 0.03 * I, 0.9, 2);
    // arpeggio
    const arpOn = p >= 1 || (p === 0 && inP >= 8);
    if (arpOn) {
      const pats = [[0, -1, 1, -1, 2, -1, 4, -1, 3, -1, 2, -1, 5, -1, 4, -1], [0, 2, 4, 2, 1, 3, 5, 3, 2, 4, 0, 4, 3, 5, 1, 5], [5, -1, -1, 3, -1, -1, 4, -1, -1, 2, -1, -1, 1, -1, 0, -1]];
      const pat = pats[(Math.max(p, 0) + (p >> 2)) % 3], idx = pat[st];
      const dens = 0.35 + 0.65 * I;
      if (idx >= 0 && (st % 2 === 0 || r(1) < dens)) {
        const tones = [...ch.tones.map((n) => n + 12), ...ch.tones.map((n) => n + 24)];
        const accent = st % 4 === 0 ? 1 : 0.7;
        this.bell(t, tones[idx], (0.035 + 0.04 * I) * accent * (brkQuiet ? 0.8 : 1), 0.7 + 0.6 * (1 - I), st % 2 ? 2 : 3.5);
      }
    }
    // hook (progression A phrases) on bells, doubled by the pluck lead once the build starts
    if (prog === 'A' && p >= 2 && st % 2 === 0) {
      const e = (inP % 8) * 8 + st / 2, hook = inP < 8 ? HOOK1 : HOOK2;
      let acc = 0;
      for (const [m, d] of hook) {
        if (acc === e) {
          const dur = d * STEP * 2;
          this.bell(t, m, 0.09 + 0.05 * I, Math.max(1.2, dur + 0.4), 3.5, 1 + (k & 1));
          if (p >= 13) this.lead(t, m - 12, dur * 0.9, 0.05 + 0.05 * I, I);
          if (p >= 21) this.lead(t, m, dur * 0.9, 0.03, I);
          break;
        }
        acc += d;
      }
    }
    // drums
    if (kickOn && st % 4 === 0) {
      const g = build ? 0.55 + 0.1 * (p - 18) / 7 : 0.45 + 0.15 * (p - 9) / 9;
      this._smp(build ? 'kick' : 'softkick', t, g * 0.9);
      this._duckPad(t, build ? 0.5 : 0.75);
    }
    if (kickOn && st === 0 && inP === 0 && p >= 9) this._smp('crash', t, 0.22 + 0.15 * I);
    if (p >= 7 && !brkQuiet) {   // shaker 16ths
      const acc2 = st % 4 === 2 ? 1 : st % 2 ? 0.45 : 0.6;
      this._smp('hat', t, (0.14 + 0.12 * I) * acc2 * (0.85 + 0.3 * r(3)));
    }
    if (build && !brkQuiet && st % 4 === 2) this._smp('ohat', t, 0.16 + 0.08 * I);
    if (build && !brkQuiet && (st === 4 || st === 12)) this._smp('clap', t, 0.32);
    if (p >= 14 && !build && !brkQuiet && (st === 4 || st === 12) && inP % 2 === 1) this._smp('snare', t, 0.12);
    // rolls into the next phrase: breakdown phrases build from bar 12, build phrases roll the last bar
    if (brkRoll || (build && inP === 15)) {
      const into = brkRoll ? (inP - 12) * 16 + st : st + 48, dense = into >= 32 ? 1 : into >= 16 ? 2 : 4;
      if (st % dense === 0) this._smp('snare', t, 0.07 + 0.25 * (into / 64));
      if (brkRoll && inP === 12 && st === 0) this.sweep(t, 8, 250, 7000, 0.12 + 0.12 * I, 1.8);
    }
    if (inP === 0 && st === 0 && p > 0 && BREAKS.has(p - 1)) this._smp('boom', t, 0.5);
    // bass
    if (p >= 8 && !brkQuiet) {
      const root = ch.root + 12, cut = 260 + 900 * I;
      if (p < 13) { if (st === 0) this.bass(t, root, 1.9, 0.18, cut); if (st === 8 && (b % 2)) this.bass(t, root, 0.9, 0.14, cut); }
      else if (!build) { if (st % 4 === 2 || st === 0) this.bass(t, root, 0.22, 0.17, cut); }
      else if (st % 4 === 2 || (st === 0 && b % 2 === 0)) this.bass(t, st === 14 && b % 4 === 3 ? root + 12 : root, 0.22, 0.19, cut);
    }
  }

  _duckPad(t, depth) {
    const g = this.padDuck.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(depth, t); g.setTargetAtTime(1, t + 0.02, 0.12);
  }

  // ---------------------------------------------- the last minute
  _drone(t, dur, from) {
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain(), trem = ac.createOscillator(), tg = ac.createGain();
    f.type = 'lowpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(220 * Math.pow(18, from), t); f.frequency.exponentialRampToValueAtTime(4000, t + dur);
    const a = Math.min(1.2, dur * 0.3);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.085 + 0.08 * from, t + a); g.gain.linearRampToValueAtTime(0.17, t + Math.max(a, dur - 0.3));
    g.gain.linearRampToValueAtTime(0.0001, t + dur - 0.05);
    trem.frequency.setValueAtTime(4 + 4 * from, t); trem.frequency.linearRampToValueAtTime(8, t + dur);
    tg.gain.value = 0.35;
    const amp = ac.createGain(); amp.gain.value = 0.65;
    trem.connect(tg).connect(amp.gain);
    f.connect(amp).connect(g).connect(this.strBus);
    trem.start(t); trem.stop(t + dur);
    for (const m of [36, 48, 55, 60, 67]) for (const det of [-8, 8]) {
      const o = ac.createOscillator(); o.setPeriodicWave(this.warm); o.frequency.value = mtof(m); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur);
    }
  }

  _riser(t, s) {
    const from = clamp((s - 860) / 39.75, 0, 1), dur = 39.75;
    this.sweep(t, dur, 200, 9000, 0.2, 2.5, from);
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain(), rem = dur * (1 - from);
    f.type = 'lowpass'; f.frequency.setValueAtTime(400 + 3000 * from, t); f.frequency.exponentialRampToValueAtTime(5000, t + rem);
    g.gain.setValueAtTime(0.02 + 0.05 * from, t); g.gain.linearRampToValueAtTime(0.08, t + rem); g.gain.linearRampToValueAtTime(0.0001, t + rem + 0.05);
    f.connect(g).connect(this.fxBus);
    for (const [m, det] of [[48, -10], [48, 10], [55, 0]]) {
      const o = ac.createOscillator(); o.setPeriodicWave(this.bright);
      o.frequency.setValueAtTime(mtof(m) * Math.pow(4, from), t); o.frequency.exponentialRampToValueAtTime(mtof(m) * 4, t + rem);
      o.detune.value = det; o.connect(f); o.start(t); o.stop(t + rem + 0.1);
    }
  }

  _stepFinal(k, s, t) {
    const st = ((k % 16) + 16) % 16, T = MID - s, frac = s - Math.floor(s);
    if (k === FINAL * 8) { this._smp('crash', t, 0.45); this._smp('boom', t, 0.7); this._drone(t, 60, 0); this.bell(t, 84, 0.12, 3, 2); this.bell(t, 72, 0.12, 3, 2); }
    if (k === 860 * 8) this._riser(t, 860);
    // heartbeat each second (60 -> 10 s), getting louder
    if (frac === 0 && T > 10 && T < 60) this._smp('heart', t, 0.5 + 0.6 * (60 - T) / 50, this.drumBus);
    // ticking clock: quiet 8th-note hats from 50 s
    if (T <= 50 && T > 10 && st % 2 === 0) this._smp('hat', t, (st % 4 === 0 ? 0.11 : 0.06) * (1 + (50 - T) / 40));
    // timpani on every beat from 30 s, crescendo; a roll in the last 3 s before the countdown
    if (T <= 30 && T > 10 && st % 4 === 0) this._smp('timp', t, 0.18 + 0.4 * (30 - T) / 20, this.drumBus, 0.667);
    if (T <= 13 && T > 10 && st % 4 !== 0) this._smp('timp', t, 0.12 + 0.2 * (13 - T) / 3, this.drumBus, 0.667);
    // countdown: a stab exactly on every second, 10 ... 1
    if (frac === 0 && T <= 10 && T >= 1) {
      const i = 10 - T, lowN = STAB_LOW[i], notes = [...new Set([36, 48, ...triadFrom(lowN)])];
      this.brass(t, notes, 0.55, 0.075 + 0.006 * i, 1800 + 450 * i);
      this._smp('boom', t, 0.55 + 0.03 * i);
      this._smp('snare', t, 0.35 + 0.03 * i);
      this._smp('timp', t, 0.5, this.drumBus, 0.667 * Math.pow(2, i / 12));
      if (T <= 3) this._smp('crash', t, 0.2 + 0.1 * (3 - T));
      this.bell(t, triadFrom(lowN)[2] + 12, 0.08, 1, 2);
    }
    // 5..1: little 16th pickups climbing between the stabs
    if (T <= 5 && T > 0.5 && st % 2 === 1 && frac >= 0.5) this._smp('hat', t, 0.12);
  }

  // ---------------------------------------------- midnight
  _stepMidnight(k, s, t) {
    const b = Math.floor(k / 16), st = ((k % 16) + 16) % 16, u = s - MID;
    if (k === MID * 8) {
      this._smp('impact', t, 1.0, this.fxBus);
      this._smp('crash', t, 0.6); this._smp('kick', t, 1); this._smp('boom', t, 0.9);
      this.brass(t, [29, 41, 53, 57, 60, 65, 69, 72, 77], 3.2, 0.06, 3400);
      this.strings(t, [53, 60, 65, 69, 72, 77], 5, 0.06, 0.05);
      for (const m of [89, 93, 96, 101]) this.bell(t + 0.02, m, 0.07, 3.5, 2);
    }
    if (k === MID * 8 + 1 && this._getCrowd()) this._smp('crowd', t, 0.62, this.fxBus);
    // air horns: BWAAAA ... bwa-bwa-BWAAAA ... BWAAAA
    for (const [at, d, base] of [[0.5, 1.2, 58], [2.25, 0.2, 58], [2.5, 0.2, 58], [2.75, 1.0, 58], [5, 1.5, 60], [7.5, 0.3, 58], [8, 1.2, 62]]) {
      if (Math.abs(u - at) < 1e-6) this.horn(t, d, 0.07, base);
    }
    // fanfare bars 451..459
    if (b >= 451 && b <= 459) {
      const i = b - 451, ch = CH[FAN_CH[i]];
      if (st === 0) {
        this.brass(t, ch.pad, 1.9, 0.045, 2200);
        this.strings(t, ch.pad.map((n) => n + 12), 2, 0.045);
        this.bass(t, ch.root + 12, 1.8, 0.2, 500);
        if (i % 2 === 0) this._smp('crash', t, 0.3);
      }
      let beat = 0;
      for (const [m, d] of FANFARE[i]) {
        if (Math.abs(st / 4 - beat) < 1e-6) { this.lead(t, m, d * SPB * 0.95, 0.085, 0.9); this.bell(t, m + 12, 0.06, 1.5, 3.5, 2); }
        beat += d;
      }
      if (st % 4 === 0) { this._smp('kick', t, 0.85); this._duckPad(t, 0.6); }
      if (st === 4 || st === 12) this._smp('snare', t, 0.38);
      if (st % 4 === 2) this._smp('ohat', t, 0.12);
      if (i === 7 && st >= 8) this._smp('timp', t, 0.25 + 0.04 * (st - 8), this.drumBus, 0.891);
      if (i === 8 && st === 0) this._smp('timp', t, 0.6, this.drumBus, 0.891);
    }
  }

  // ---------------------------------------------- after midnight: Auld Lang Syne (loops forever)
  _passAt(b) {
    if (b < CELEB_BAR + 32) return { kind: 'half', start: CELEB_BAR, speed: 4, len: 32 };
    const n = Math.floor((b - CELEB_BAR - 32) / 16);
    return { kind: ['groove', 'lead', 'light'][n % 3], start: CELEB_BAR + 32 + n * 16, speed: 2, len: 16 };
  }
  _alsChord(b, half) {
    const ps = this._passAt(b), mb = ps.kind === 'half' ? Math.floor((b - ps.start) / 2) : b - ps.start;
    const chs = ALS_CH[mb % 16];
    return chs[Math.min(chs.length - 1, ps.kind === 'half' ? ((b - ps.start) % 2) : half)];
  }

  _stepCelebrate(k, s, t) {
    const b = Math.floor(k / 16), st = ((k % 16) + 16) % 16;
    // melody of this pass, plus the one-beat pickup of the next pass
    const cur = this._passAt(b), nxt = this._passAt(cur.start + cur.len);
    for (const ps of [cur, nxt]) {
      const o = k - ps.start * 16;
      if (o % ps.speed !== 0) continue;
      const e = o / ps.speed;
      if (e < 0 && e !== -2) continue;
      if (e >= 0 && ps !== cur) continue;
      const n = ALS.get(e);
      if (!n) continue;
      const [m, d] = n, dur = d * ps.speed * STEP;
      if (ps.kind === 'half') {
        this.bell(t, m, 0.12, Math.max(1.6, dur + 0.6), 3.5, 1 + (e & 1));
        this.bell(t, m - 12, 0.05, Math.max(1.4, dur + 0.4), 2, (e & 1) ? 0 : 3);
      } else {
        this.bell(t, m, ps.kind === 'light' ? 0.11 : 0.08, Math.max(1, dur + 0.3), 3.5, 1 + (e & 1));
        this.lead(t, m - 12, dur * 0.92, ps.kind === 'lead' ? 0.085 : 0.06, 0.8);
        if (ps.kind === 'lead') this.lead(t, m, dur * 0.9, 0.035, 1);
      }
    }
    if (s < CELEB) return;   // the pickup plays over the end of the fanfare
    const ps = this._passAt(b), inPass = b - ps.start, half = st >= 8 ? 1 : 0;
    const chName = this._alsChord(b, half), ch = CH[chName];
    const chChange = st === 0 || (st === 8 && ALS_CH[(ps.kind === 'half' ? Math.floor(inPass / 2) : inPass) % 16].length > 1 && ps.kind !== 'half');
    if (ps.kind === 'half') {
      if (st === 0 && inPass % 2 === 0) {
        const two = ALS_CH[Math.floor(inPass / 2) % 16].length > 1;
        this.strings(t, ch.pad, two ? 2 : 4, 0.075);
        this.bass(t, ch.root + 12, two ? 1.9 : 3.8, 0.11, 300);
      }
      if (st === 0 && inPass % 2 === 1 && ALS_CH[Math.floor(inPass / 2) % 16].length > 1) {
        this.strings(t, ch.pad, 2, 0.075); this.bass(t, ch.root + 12, 1.9, 0.11, 300);
      }
      // soft sparkle arps, a heartbeat-slow kick in the second half to lead into the groove
      if (st % 4 === 2) this.bell(t, ch.tones[(st >> 2) % 3] + 24, 0.03, 0.8, 2);
      if (inPass >= 24 && st % 8 === 0) this._smp('softkick', t, 0.4 + 0.05 * (inPass - 24));
      if (inPass === 31 && st >= 8) this._smp('snare', t, 0.08 + 0.04 * (st - 8));
      return;
    }
    const light = ps.kind === 'light';
    if (chChange) {
      const len = ALS_CH[inPass % 16].length > 1 ? 1 : 2;
      this.strings(t, ch.pad.map((n) => n + 12), len - 0.05, light ? 0.06 : 0.045);
      this.pad(t, ch.pad, len, 0.045, 0.05);
    }
    if (inPass === 0 && st === 0) this._smp('crash', t, 0.35);
    if (st % 4 === 0) { this._smp('kick', t, light ? 0.7 : 0.9); this._duckPad(t, 0.45); }
    if (!light || inPass >= 8) { if (st === 4 || st === 12) this._smp('clap', t, 0.34); }
    if (!light && st % 4 === 2) this._smp('ohat', t, 0.13);
    if (!light) this._smp('hat', t, (st % 4 === 2 ? 0.06 : st % 2 ? 0.07 : 0.1) * (0.85 + 0.3 * hash(k, 5)));
    if (st % 4 === 2 || (!light && st % 4 === 3 && hash(k, 6) < 0.3)) this.bass(t, ch.root + 12 + (st % 4 === 3 ? 12 : 0), 0.22, 0.19, 650);
    if (ps.kind === 'lead' && st % 2 === 0) {
      const tones = [...ch.tones.map((n) => n + 12), ...ch.tones.map((n) => n + 24)];
      this.bell(t, tones[[0, 2, 4, 2, 1, 3, 5, 3][st >> 1]], 0.035, 0.6, 2, (st >> 1) % 4);
    }
    if (inPass === 15 && st >= 8 && st % 2 === 0) this._smp('snare', t, 0.1 + 0.03 * (st - 8));
  }

  // ------------------------------------------------------------------ crowd buffer (built lazily, off the critical path)
  _getCrowd() {   // normally built in the background long before midnight; finish now if not
    if (!this.crowd) this._work(Infinity);
    return this.crowd;
  }

  // ------------------------------------------------------------------ play nicely with the rest of the app
  _duckOthers() {
    const app = this.app;
    const bed = app && app.ambience && app.ambience.bed;
    if (bed && bed !== this._duck && sfx.ac) {
      const t = sfx.ac.currentTime, g = bed.gain.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 1.5);
      this._duck = bed;
    }
  }
  _unduck() {
    const app = this.app, bed = this._duck;
    this._duck = null;
    if (bed && app && app.ambience && app.ambience.bed === bed && sfx.ac) {
      const t = sfx.ac.currentTime, g = bed.gain.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.35, t + 2.5);
    }
  }
}
