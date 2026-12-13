// Kinect setup wizard: a guided ~5 minute setup, drawn ON the table (facing the bottom long side)
// with keyboard / mouse fallback on the laptop.
//
//   1 Fit       drag the 4 corners so the picture sits on the island (reuses warp.js handles)
//   2 Empty     clear the table -> average the empty-table depth image (kinect.captureBackground)
//   3 Align     touch 4 corner dots (+1 check dot) -> homography Kinect depth px -> table (config.depthToTable)
//   4 Cups      measure a cup and a hand -> touch / hover / object / cup thresholds
//   5 Test      live dots + cup rings + swipe-speed meter, then a summary screen with redo buttons
//
// Without a Kinect (no bridge, sensor missing or stalled) every step still runs as a "practice" with
// simulated input from the mouse (drag = finger, right-click = cup). Practice results are shown
// but never saved, so they can't overwrite a real calibration. The projector fit is always real.
//
// Wiring (main.js): app.calib = new Calibrator(app); key U / the on-table "Kinect setup" button call
// app.calib.start(). While `open`, frame() runs the input sources + cup tracker as usual, then
// calib.update(dt, field) + calib.render(ctx) INSTEAD of the scene / backdrop / table UI, and onKey()
// sees keys first (it lets F, T, D, M through).

import { solveHomography, applyH, invertH, isConvexQuad } from './math/homography.js';
import { sfx } from './sfx.js';

const GOLD = '255,206,84';
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const STEP_NAMES = ['Fit', 'Empty table', 'Line up', 'Hands & cups', 'Test'];
const CALIB_KEYS = ['fit', 'empty', 'align', 'objects', 'test'];
// Alignment dots (table-normalized). The first four solve the mapping, the fifth checks it.
const TARGETS = [[0.1, 0.15], [0.9, 0.15], [0.9, 0.85], [0.1, 0.85], [0.5, 0.22]];
const CIRCLE = { x: 0.5, y: 0.27, rMm: 110 };
const HOLD_SEC = 1.2;
const DETECT_STEP = 1; // depth pixels per detection cell (1 = full 512x424 resolution)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = Float32Array.from(arr).sort();
  return s[clamp(Math.round(p * (s.length - 1)), 0, s.length - 1)];
};
const median = (arr) => pct(arr, 0.5);
const fmt = (n) => Math.round(n).toLocaleString('en-US');

// Pretend Kinect for practice mode: a mirrored, slightly rotated / keystoned view of the table in a
// 512x424 depth image, so the alignment maths runs exactly as it would on a real sensor.
const SIM_H = solveHomography([[0, 0], [1, 0], [1, 1], [0, 1]], [[478, 52], [38, 64], [58, 386], [462, 372]]);

function wrap(ctx, text, maxW) {
  const out = [];
  let line = '';
  for (const word of String(text).split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(t).width > maxW) { out.push(line); line = word; } else line = t;
  }
  if (line) out.push(line);
  return out;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

export class Calibrator {
  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this._open = false;
    this.step = 0;
    this.phase = '';
    this.pt = 0; // seconds in the current phase
    this.time = 0;
    this.s = {}; // per-step state
    this.res = {}; // this session's results per step: { ok, sim, skipped, ... }
    this.btns = [];
    this.prev = [];
    this.cool = 0;
    this._thumb = null;
    this._thumbFrame = -1;
    // Mouse fallback for the on-table buttons when the mouse simulator is switched off (M).
    window.addEventListener('pointerdown', (e) => {
      if (!this._open || this.app.mouse.enabled || e.button !== 0) return;
      const p = this.app.screenToTable(e.clientX, e.clientY);
      this.tapAt(p.x * this.W, p.y * this.H);
    });
  }

  get open() { return this._open; }

  start(step = 0) {
    this._open = true;
    this.res = {};
    this.prev = [];
    this.cool = 0.4;
    this.lastStatus = this.app.kinect.status;
    this.enter(step);
    sfx.play('whoosh', { vol: 0.5 });
  }

  close() {
    this.leave();
    this._open = false;
    this.app.saveConfig(true);
  }

  // ---------------------------------------------------------------- step flow
  get kStatus() { return this.app.kinect.status; }

  enter(step) {
    if (this._open) this.leave();
    this.step = clamp(step, 0, 5);
    this.s = {};
    this.msg = '';
    this.sim = this.kStatus !== 'ok';
    this.setPhase('');
    [this.enterFit, this.enterEmpty, this.enterAlign, this.enterObjects, this.enterTest, this.enterDone][this.step].call(this);
  }

  leave() {
    this.app.warp.setVisible(false);
    if (this.app.kinect.capturing) this.app.kinect.cancelCapture();
  }

  setPhase(p) { this.phase = p; this.pt = 0; }
  next() { this.enter(this.step + 1); }
  back() { this.enter(Math.max(0, this.step - 1)); }
  skip() {
    if (this.step < 5 && !this.res[this.step]) this.res[this.step] = { skipped: true };
    this.next();
  }

  // Store a step's result: always in this session; in config.calib only when it was real.
  record(data, real = !this.sim) {
    this.res[this.step] = { ok: true, sim: !real, ...data };
    if (!real) return;
    const c = this.app.config;
    c.calib = { ...(c.calib || {}), [CALIB_KEYS[this.step]]: { at: Date.now(), ...data } };
    this.app.saveConfig(true);
  }

  primary() {
    const p = this.phase;
    switch (this.step) {
      case 0: this.finishFit(); break;
      case 1:
        if (p === 'countdown') this.startCapture();
        else if (p === 'error') this.enter(1);
        else if (p === 'done') this.next();
        break;
      case 2:
        if (p === 'result') this.next();
        else if (p === 'bad' || p === 'need-bg') this.enter(p === 'need-bg' ? 1 : 2);
        break;
      case 3:
        if (p === 'result') this.saveObjects();
        else if (p === 'need-align') this.enter(2);
        break;
      case 4: this.finishTest(); break;
      case 5: this.close(); break;
    }
  }

  // ---------------------------------------------------------------- input
  tapAt(x, y) {
    if (this.cool > 0) return false;
    const b = this.btns.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    if (!b) return false;
    this.cool = 0.35;
    this.flash = { id: b.label, t: 0.2 };
    sfx.play('click', { x: x / this.W });
    b.press();
    return true;
  }

  inButton(x, y) {
    return this.btns.some((b) => x >= b.x - 10 && x <= b.x + b.w + 10 && y >= b.y - 10 && y <= b.y + b.h + 10);
  }

  // Returns true while open: the wizard takes all input (scenes / menu shouldn't react).
  update(dt, field) {
    if (!this._open) return false;
    this.time += dt;
    this.pt += dt;
    this.cool -= dt;
    if (this.flash) this.flash.t -= dt;

    const pts = field.touches.map((t) => [t.x * this.W, t.y * this.H]);
    const fresh = pts.filter(([x, y]) => !this.prev.some(([px, py]) => Math.hypot(px - x, py - y) < 70));
    this.prev = pts;
    for (const [x, y] of fresh) if (this.tapAt(x, y)) break;

    // A Kinect that appears while practising: redo the sensor step for real.
    const st = this.kStatus;
    if (st !== this.lastStatus) {
      if (st === 'ok' && this.sim && this.step >= 1 && this.step <= 3) this.enter(this.step);
      this.lastStatus = st;
    }

    if (this.step === 1) this.updateEmpty(dt);
    else if (this.step === 2) this.updateAlign(dt, field);
    else if (this.step === 3) this.updateObjects(dt, field);
    else if (this.step === 4) this.updateTest(dt, field);
    return true;
  }

  onKey(e) {
    if (!this._open) return false;
    const k = e.key, lk = k.toLowerCase();
    if (lk === 'f' || lk === 't' || lk === 'd' || lk === 'm') return false; // fullscreen, tuning, debug, mouse
    if (k === 'Escape' || lk === 'u') { this.close(); return true; }
    if (this.step === 0) {
      const warp = this.app.warp, step = e.shiftKey ? 10 : 1;
      if (k === 'Tab') { e.preventDefault(); warp.selected = (warp.selected + 1) % 4; warp.refreshHandles(); return true; }
      if (k === 'ArrowLeft') { warp.nudge(-step, 0); return true; }
      if (k === 'ArrowRight') { warp.nudge(step, 0); return true; }
      if (k === 'ArrowUp') { e.preventDefault(); warp.nudge(0, -step); return true; }
      if (k === 'ArrowDown') { e.preventDefault(); warp.nudge(0, step); return true; }
      if (k === '0') { warp.reset(); return true; }
    }
    if (k === 'Enter' || k === ' ') { e.preventDefault(); this.primary(); return true; }
    if (k === 'Backspace' || k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); this.back(); return true; }
    if (k === 'ArrowRight' || k === 'PageDown' || lk === 'n') { this.skip(); return true; }
    if (lk === 'r') { this.enter(this.step); return true; }
    if (k >= '1' && k <= '6') { this.enter(+k - 1); return true; }
    return true; // swallow everything else so scenes don't switch underneath
  }

  // ================================================================ 1. projector fit
  enterFit() {
    this.sim = false; // no sensor involved
    this.app.warp.setVisible(true);
  }

  finishFit() {
    this.app.saveConfig(true);
    this.record({}, true);
    this.next();
  }

  // ================================================================ 2. empty table
  enterEmpty() {
    this.setPhase('countdown');
    this.s.count = this.sim ? 3 : 5;
    this.s.prevSample = null;
    this.s.frame = this.app.kinect.frameCount;
  }

  newFrame() {
    const fc = this.app.kinect.frameCount;
    if (fc === this.s.frame) return false;
    this.s.frame = fc;
    return true;
  }

  // Something moving over the table? (compares a sparse sample of consecutive depth frames)
  motion() {
    const f = this.app.kinect.frame, step = 13, prev = this.s.prevSample;
    const next = new Uint16Array(Math.ceil(f.length / step));
    let changed = 0, valid = 0;
    for (let i = 0, j = 0; i < f.length; i += step, j++) {
      const v = f[i];
      next[j] = v;
      if (prev && v && prev[j]) { valid++; if (Math.abs(v - prev[j]) > 40) changed++; }
    }
    this.s.prevSample = next;
    return valid > 100 && changed / valid > 0.015;
  }

  startCapture() {
    const k = this.app.kinect;
    this.setPhase('capturing');
    sfx.play('tick');
    if (this.sim) return;
    k.captureBackground(60).then(
      () => {
        if (this.step !== 1 || this.phase !== 'capturing') return;
        this.setPhase('noise');
        this.s.noise = [];
        this.s.noiseFrames = 0;
      },
      (err) => { if (this.step === 1) { this.setPhase('error'); this.msg = err.message; } });
  }

  updateEmpty(dt) {
    const k = this.app.kinect;
    const fresh = !this.sim && this.newFrame();
    if (this.phase === 'countdown') {
      if (fresh && this.motion()) { this.pt = 0; this.s.moving = 0.8; }
      this.s.moving = (this.s.moving || 0) - dt;
      if (!this.sim && this.kStatus !== 'ok') this.pt = 0;
      if (this.pt >= this.s.count) this.startCapture();
    } else if (this.phase === 'capturing') {
      if (this.sim) { if (this.pt >= 1.6) { this.setPhase('noise'); } }
      else if (this.pt > 10) { k.cancelCapture(); this.setPhase('error'); this.msg = 'The Kinect stopped sending pictures during the capture.'; }
    } else if (this.phase === 'noise') {
      if (this.sim) {
        if (this.pt > 0.5) { this.s.noiseMm = 3; this.record({ noiseMm: 3 }); this.setPhase('done'); sfx.play('chime'); }
      } else if (fresh) {
        // Table noise: how much an empty-table pixel wobbles from frame to frame.
        const f = k.frame, bg = k.background;
        for (let i = (this.s.noiseFrames * 3) % 11; i < f.length; i += 11) if (f[i] && bg[i]) this.s.noise.push(Math.abs(bg[i] - f[i]));
        if (++this.s.noiseFrames >= 20) {
          const n = Math.round(pct(this.s.noise, 0.98) * 10) / 10;
          this.s.noiseMm = n;
          this.s.noise = null;
          this.app.config.depthNoiseMm = n;
          this.record({ noiseMm: n });
          this.setPhase('done');
          sfx.play('chime');
        }
      }
    } else if (this.phase === 'done' && this.pt > 2.5) {
      this.next(); // the table can't be tapped yet (no Kinect mapping), so move on by itself
    }
  }

  // ================================================================ 3. Kinect -> table alignment
  enterAlign() {
    const k = this.app.kinect;
    this.s = { i: 0, pts: [], samples: [], hold: 0, last: null, gone: 0, free: 0, frame: k.frameCount, det: null };
    this.setPhase(!this.sim && !k.background ? 'need-bg' : 'touch');
  }

  // Where is a fingertip touching? Returns [x, y] in Kinect depth pixels, or null.
  detect(field) {
    if (this.sim) {
      const t = field.touches.filter((t) => !this.inButton(t.x * this.W, t.y * this.H)).sort((a, b) => b.area - a.area)[0];
      if (!t) return null;
      const [x, y] = applyH(SIM_H, t.x, t.y);
      return [x + (Math.random() - 0.5) * 0.6, y + (Math.random() - 0.5) * 0.6];
    }
    if (this.newFrame()) this.s.det = this.detectDepthTouch();
    return this.s.det;
  }

  // Touch-band blob in raw depth space (no mapping needed).
  // The tip is the end of the blob pointing away from the arm (the higher cells around it).
  detectDepthTouch() {
    const k = this.app.kinect, f = k.frame, bg = k.background, w = k.width, h = k.height;
    if (!f || !bg || bg.length !== f.length) return null;
    const S = DETECT_STEP, gw = Math.floor(w / S), gh = Math.floor(h / S), n = gw * gh;
    let b = this._buf;
    if (!b || b.n !== n) b = this._buf = { n, cls: new Uint8Array(n), mask: new Uint8Array(n), lab: new Int32Array(n), stack: new Int32Array(n) };
    const { cls, mask, lab, stack } = b;
    cls.fill(0);
    mask.fill(0);
    lab.fill(0);
    const cfg = this.app.config, noise = cfg.depthNoiseMm || 3;
    const tMin = Math.max(5, noise * 1.5 + 2), tMax = Math.max(cfg.touchMaxMm, 50);
    for (let gy = 1; gy < gh - 1; gy++) {
      for (let gx = 1; gx < gw - 1; gx++) {
        const p = gy * S * w + gx * S, d = f[p], z = bg[p];
        if (!d || !z) continue;
        const ht = z - d;
        if (ht >= tMin && ht <= tMax) cls[gy * gw + gx] = 1;
        else if (ht > tMax && ht <= 450) cls[gy * gw + gx] = 2;
      }
    }
    // Erode: drop thin rims of "flying pixels" around raised arms.
    for (let i = gw; i < n - gw; i++) {
      if (cls[i] !== 1) continue;
      const c = (cls[i - 1] === 1) + (cls[i + 1] === 1) + (cls[i - gw] === 1) + (cls[i + gw] === 1);
      if (c >= 3) mask[i] = 1;
    }
    // Largest connected component.
    let best = null, label = 0;
    for (let s0 = 0; s0 < n; s0++) {
      if (!mask[s0] || lab[s0]) continue;
      label++;
      let sp = 0, area = 0, sx = 0, sy = 0;
      stack[sp++] = s0;
      lab[s0] = label;
      while (sp) {
        const i = stack[--sp], x = i % gw, y = (i - x) / gw;
        area++; sx += x; sy += y;
        for (const j of [i - 1, i + 1, i - gw, i + gw]) if (j >= 0 && j < n && mask[j] && !lab[j]) { lab[j] = label; stack[sp++] = j; }
      }
      if (area >= 16 / (S * S) && (!best || area > best.area)) best = { label, area, cx: sx / area, cy: sy / area };
    }
    if (!best) return null;
    // Arm direction: centroid of raised cells near the blob.
    const R = 90 / S, x0 = Math.max(0, Math.floor(best.cx - R)), x1 = Math.min(gw - 1, Math.ceil(best.cx + R));
    const y0 = Math.max(0, Math.floor(best.cy - R)), y1 = Math.min(gh - 1, Math.ceil(best.cy + R));
    let ax = 0, ay = 0, an = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (cls[y * gw + x] === 2) { ax += x; ay += y; an++; }
    let tx = best.cx, ty = best.cy;
    if (an >= 40 / (S * S)) {
      let dx = best.cx - ax / an, dy = best.cy - ay / an;
      const len = Math.hypot(dx, dy);
      if (len > 2 / S) {
        dx /= len; dy /= len;
        let maxS = -Infinity;
        const cells = [];
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          if (lab[y * gw + x] !== best.label) continue;
          const s = (x - best.cx) * dx + (y - best.cy) * dy;
          cells.push([x, y, s]);
          if (s > maxS) maxS = s;
        }
        let sx = 0, sy = 0, sn = 0;
        for (const [x, y, s] of cells) if (s >= maxS - 3 / S) { sx += x; sy += y; sn++; }
        if (sn) { tx = sx / sn; ty = sy / sn; }
      }
    }
    this.s.blobArea = best.area;
    return [tx * S + (S - 1) / 2, ty * S + (S - 1) / 2];
  }

  updateAlign(dt, field) {
    const s = this.s;
    if (this.phase !== 'touch' && this.phase !== 'release') {
      if (this.phase === 'result' && s.quality !== 'poor' && this.pt > 3.5) this.next();
      return;
    }
    const p = this.detect(field);
    if (this.phase === 'release') {
      const lastPt = s.pts[s.pts.length - 1];
      if (!p || Math.hypot(p[0] - lastPt[0], p[1] - lastPt[1]) > 25) s.free += dt; else s.free = 0;
      if (s.free > 0.3) { this.setPhase('touch'); s.hold = 0; s.samples = []; s.last = null; }
      return;
    }
    if (p) {
      s.gone = 0;
      if (s.last && Math.hypot(p[0] - s.last[0], p[1] - s.last[1]) < 7) { s.hold += dt; s.samples.push(p); }
      else { s.hold = 0; s.samples = [p]; }
      s.last = p;
    } else {
      s.gone += dt;
      if (s.gone > 0.25) { s.hold = 0; s.samples = []; s.last = null; }
    }
    if (s.hold >= HOLD_SEC) {
      s.pts.push([median(s.samples.map((q) => q[0])), median(s.samples.map((q) => q[1]))]);
      s.i++;
      sfx.play('chime', { x: TARGETS[s.i - 1][0] });
      if (s.i >= TARGETS.length) this.solveAlign();
      else { this.setPhase('release'); s.free = 0; }
    }
  }

  solveAlign() {
    const s = this.s, cfg = this.app.config, k = this.app.kinect;
    const src = s.pts.slice(0, 4), dst = TARGETS.slice(0, 4);
    const H = isConvexQuad(src) ? solveHomography(src, dst) : null;
    const inv = H && invertH(H);
    if (!H || !inv) {
      this.setPhase('bad');
      this.msg = "Those four touches don't make a proper rectangle. Touch the dots in order, one at a time.";
      sfx.play('buzz');
      return;
    }
    const [cx, cy] = applyH(H, ...s.pts[4]);
    const err = Math.hypot((cx - TARGETS[4][0]) * cfg.tableLengthMm, (cy - TARGETS[4][1]) * cfg.tableWidthMm);
    // Can the Kinect see the whole island?
    const w = this.sim ? 512 : k.width, h = this.sim ? 424 : k.height;
    const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
    const outside = [[0, 0], [1, 0], [1, 1], [0, 1]].map((q, j) => {
      const [x, y] = applyH(inv, q[0], q[1]);
      return x < 0 || y < 0 || x >= w || y >= h ? names[j] : null;
    }).filter(Boolean);
    s.err = err;
    s.outside = outside;
    s.quality = err < 15 ? 'great' : err < 35 ? 'ok' : 'poor';
    if (!this.sim) {
      cfg.depthToTable = H;
      k.buildLut();
    }
    this.record({ checkErrMm: Math.round(err), outside });
    this.setPhase('result');
  }

  // ================================================================ 4. hands vs cups
  enterObjects() {
    const k = this.app.kinect;
    this.s = { stable: 0, lastTop: 0, acc: null, accN: 0, gone: 0, hand: [], handT: 0 };
    this.setPhase(!this.sim && !k.calibrated ? 'need-align' : 'cup');
  }

  circleCells() {
    const f = this.app.field, cfg = this.app.config;
    const key = `${f.cols}x${f.rows}x${cfg.tableLengthMm}x${cfg.tableWidthMm}`;
    if (this._cells && this._cellsKey === key) return this._cells;
    const out = [];
    for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
      const dx = ((c + 0.5) / f.cols - CIRCLE.x) * cfg.tableLengthMm, dy = ((r + 0.5) / f.rows - CIRCLE.y) * cfg.tableWidthMm;
      if (dx * dx + dy * dy <= CIRCLE.rMm * CIRCLE.rMm) out.push(r * f.cols + c);
    }
    this._cellsKey = key;
    return (this._cells = out);
  }

  cellAreaMm() {
    const f = this.app.field, cfg = this.app.config;
    return (cfg.tableLengthMm / f.cols) * (cfg.tableWidthMm / f.rows);
  }

  // Height above the table (mm) of every cell in the circle; NaN where unknown.
  circleHeights(field) {
    const cells = this.circleCells(), out = new Float32Array(cells.length);
    if (this.sim) {
      cells.forEach((i, j) => {
        if (field.object[i] > 0.5) out[j] = field.objHeight[i] * (0.97 + Math.random() * 0.06);
        else if (field.touch[i] > 0.5) out[j] = 12 + field.touch[i] * 14 + Math.random() * 6;
        else out[j] = Math.random() * 2.5;
      });
      return out;
    }
    const k = this.app.kinect;
    cells.forEach((i, j) => { out[j] = k.valid && k.valid[i] ? k.h[i] : NaN; });
    return out;
  }

  updateObjects(dt, field) {
    const s = this.s, cfg = this.app.config;
    if (this.phase === 'need-align' || this.phase === 'result') return;
    if (!this.sim && this.app.kinect.stale) return;
    const hs = this.circleHeights(field), cellA = this.cellAreaMm();
    const noise = this.sim ? 3 : cfg.depthNoiseMm || 3;
    const tall = Math.max(12, noise * 3);
    const cupCells = [];
    for (const v of hs) if (v > tall && v < 400) cupCells.push(v);
    const cupAreaMin = Math.PI * 20 * 20; // something at least 40 mm across

    if (this.phase === 'cup') {
      const present = cupCells.length * cellA >= cupAreaMin;
      const top = present ? pct(cupCells, 0.9) : 0;
      if (present && Math.abs(top - s.lastTop) < 10) s.stable += dt; else s.stable = 0;
      s.lastTop = top;
      if (s.stable > 1.0) {
        if (!s.acc) { s.acc = new Float64Array(hs.length); s.accN = new Uint16Array(hs.length); s.accT = 0; }
        hs.forEach((v, j) => { if (v === v) { s.acc[j] += v; s.accN[j]++; } });
        s.accT += dt;
        if (s.accT > 0.8) {
          s.cup = Array.from(s.acc, (v, j) => (s.accN[j] ? v / s.accN[j] : 0));
          s.cupTop = pct(s.cup.filter((v) => v > tall), 0.9);
          this.setPhase('cup-lift');
          sfx.play('chime');
        }
      } else if (s.acc) { s.acc = null; }
    } else if (this.phase === 'cup-lift') {
      if (cupCells.length * cellA < cupAreaMin * 0.25) s.gone += dt; else s.gone = 0;
      if (s.gone > 0.5) this.setPhase('hand');
    } else if (this.phase === 'hand') {
      const lo = Math.max(4, noise * 1.5), handCells = [];
      for (const v of hs) if (v > lo && v < 250) handCells.push(v);
      if (handCells.length * cellA >= Math.PI * 15 * 15) {
        s.handT += dt;
        if (s.handT > 0.6) s.hand.push(...handCells);
        if (s.handT > 2.1) this.finishObjects();
      } else { s.handT = 0; s.hand = []; }
    }
  }

  finishObjects() {
    const s = this.s, cfg = this.app.config, cellA = this.cellAreaMm();
    const noise = this.sim ? 3 : cfg.depthNoiseMm || 3;
    const handLo = pct(s.hand, 0.1), handHi = pct(s.hand, 0.75);
    const touchMin = Math.round(clamp(Math.max(noise * 1.5, 4), 3, Math.max(3, handLo - 2)));
    const touchMax = Math.round(clamp(handHi + 12, touchMin + 10, 120));
    const hoverMax = Math.round(clamp(Math.max(cfg.hoverMaxMm, touchMax + 120), 60, 800));
    // Cup cells above the object threshold, the same way the cup tracker will see it.
    const objCap = Math.max(15, s.cupTop * 0.5);
    const objectMin = Math.round(clamp(Math.max(20, handHi + 8), 15, objCap));
    const cupHs = s.cup.filter((v) => v > objectMin && v < 400);
    const cupMean = cupHs.length ? cupHs.reduce((a, b) => a + b, 0) / cupHs.length : s.cupTop;
    const cupDiam = 2 * Math.sqrt((cupHs.length * cellA) / Math.PI);
    const cupMin = Math.round(clamp(cupMean * 0.6, 20, 200));
    const cupMax = Math.round(clamp(s.cupTop * 1.5 + 20, cupMin + 30, 400));
    s.meas = { cupTopMm: Math.round(s.cupTop), cupDiamMm: Math.round(cupDiam), handLoMm: Math.round(handLo), handHiMm: Math.round(handHi), noiseMm: noise };
    s.th = { touchMinMm: touchMin, touchMaxMm: touchMax, hoverMaxMm: hoverMax, objectMinMm: objectMin, cupMinMm: cupMin, cupMaxMm: cupMax, cupDiameterMm: Math.round(clamp(cupDiam, 40, 160)) };
    this.setPhase('result');
    sfx.play('chime');
  }

  saveObjects() {
    if (!this.sim) Object.assign(this.app.config, this.s.th);
    this.record({ ...this.s.meas, ...this.s.th });
    this.next();
  }

  // ================================================================ 5. live test + swipe speed
  enterTest() {
    this.s = { dots: [], stroke: null, last: null, best: 0 };
  }

  updateTest(dt, field) {
    const s = this.s, now = this.time;
    const pts = field.touches.map((t) => [t.x * this.W, t.y * this.H]);
    for (const p of pts) s.dots.push({ x: p[0], y: p[1], t: now });
    s.dots = s.dots.filter((d) => now - d.t < 1.2).slice(-600);
    let st = s.stroke;
    if (pts.length) {
      const p = st ? pts.reduce((a, b) => (Math.hypot(b[0] - st.pos[0], b[1] - st.pos[1]) < Math.hypot(a[0] - st.pos[0], a[1] - st.pos[1]) ? b : a)) : pts[0];
      if (!st) st = s.stroke = { pos: p, samples: [[now, p]], dist: 0, gaps: 0, gap: 0 };
      else {
        if (st.gap > 0) st.gaps++;
        st.dist += Math.hypot(p[0] - st.pos[0], p[1] - st.pos[1]);
        st.pos = p;
        st.samples.push([now, p]);
        st.gap = 0;
      }
    } else if (st) {
      st.gap += dt;
      if (st.gap > 0.15) { this.endStroke(st); s.stroke = null; }
    }
  }

  endStroke(st) {
    const sm = st.samples;
    if (st.dist < 250 || sm.length < 3) return;
    let peak = 0;
    for (let i = 1, j = 0; i < sm.length; i++) {
      while (j < i - 1 && sm[i][0] - sm[j + 1][0] >= 0.06) j++;
      const dt = sm[i][0] - sm[j][0];
      if (dt >= 0.06) peak = Math.max(peak, Math.hypot(sm[i][1][0] - sm[j][1][0], sm[i][1][1] - sm[j][1][1]) / dt);
    }
    const dur = sm[sm.length - 1][0] - sm[0][0];
    if (!peak && dur > 0) peak = st.dist / dur;
    const mPerPx = this.app.config.tableLengthMm / this.W / 1000;
    this.s.last = { peak, avg: dur > 0 ? st.dist / dur : 0, gaps: st.gaps, ms: peak * mPerPx };
    this.s.best = Math.max(this.s.best, peak);
    sfx.play('tick');
  }

  finishTest() {
    this.record({ bestPxPerSec: Math.round(this.s.best) }, !this.sim && this.s.best > 0);
    this.next();
  }

  // ================================================================ done
  enterDone() {
    const c = this.app.config;
    if (Object.values(this.res).some((r) => r.ok && !r.sim)) {
      c.calib = { ...(c.calib || {}), doneAt: Date.now() };
      this.app.saveConfig(true);
    }
    sfx.play('win', { vol: 0.5 });
  }

  stepStatus(i) {
    const r = this.res[i], saved = this.app.config.calib && this.app.config.calib[CALIB_KEYS[i]];
    if (r && r.skipped) return { text: 'skipped', col: 'rgba(235,240,255,0.5)' };
    if (r && r.sim) return { text: 'practised (not saved)', col: 'rgba(130,190,255,0.95)' };
    if (r && r.ok) return { text: 'done ✓', col: `rgb(${GOLD})` };
    if (saved) return { text: `done earlier (${new Date(saved.at).toLocaleDateString()})`, col: 'rgba(235,240,255,0.75)' };
    return { text: 'not done', col: 'rgba(255,140,120,0.9)' };
  }

  // ================================================================ rendering
  render(ctx) {
    if (!this._open) return;
    const { W, H } = this;
    ctx.save();
    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, W, H);
    // Faint grid + white border: shows where the picture lands on the island at every step.
    ctx.strokeStyle = this.step === 0 ? 'rgba(120,200,255,0.55)' : 'rgba(120,170,255,0.10)';
    ctx.lineWidth = 2;
    for (let k = 1; k < 10; k++) {
      ctx.beginPath(); ctx.moveTo((W * k) / 10, 0); ctx.lineTo((W * k) / 10, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, (H * k) / 10); ctx.lineTo(W, (H * k) / 10); ctx.stroke();
    }
    ctx.strokeStyle = this.step === 0 ? '#fff' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = this.step === 0 ? 10 : 4;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    this.btns = [];
    [this.renderFit, this.renderEmpty, this.renderAlign, this.renderObjects, this.renderTest, this.renderDone][this.step].call(this, ctx);
    ctx.restore();
  }

  // Generic instruction panel (dark glass, gold accent) facing the bottom long side.
  panel(ctx, o) {
    const { W } = this;
    const w = o.w || 1120, x = (o.x ?? W / 2) - w / 2;
    ctx.save();
    ctx.font = `500 33px ${FONT}`;
    const lines = (o.lines || []).flatMap((l) => wrap(ctx, l, w - 80));
    ctx.font = `750 34px ${FONT}`;
    const status = o.status ? wrap(ctx, o.status, w - 80) : [];
    const lh = 44, hasBtns = o.buttons && o.buttons.length;
    const h = 70 + 70 + lines.length * lh + (status.length ? 8 + status.length * 46 : 0) + (hasBtns ? 112 : 16) + 20;
    const y = o.y ?? this.H * 0.42;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 40;
    ctx.fillStyle = 'rgba(12,16,28,0.94)';
    rr(ctx, x, y, w, h, 34); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    rr(ctx, x, y, w, h, 34); ctx.stroke();
    ctx.fillStyle = `rgba(${GOLD},0.9)`;
    rr(ctx, x + 40, y, 120, 6, 3); ctx.fill();
    // step pills
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `700 22px ${FONT}`;
    let px = x + 40;
    const py = y + 44;
    STEP_NAMES.forEach((name, i) => {
      const label = `${i + 1} ${name}`, pw = ctx.measureText(label).width + 30;
      const cur = i === this.step, done = this.res[i] && this.res[i].ok;
      ctx.fillStyle = cur ? `rgba(${GOLD},0.95)` : done ? `rgba(${GOLD},0.16)` : 'rgba(255,255,255,0.06)';
      rr(ctx, px, py - 19, pw, 38, 19); ctx.fill();
      ctx.fillStyle = cur ? '#14110a' : done ? `rgb(${GOLD})` : 'rgba(235,240,255,0.6)';
      ctx.fillText(label, px + 15, py + 1);
      px += pw + 10;
    });
    // Kinect status chip, sitting on the panel's top edge (right)
    if (this.step !== 0) {
      const chip = this.statusChip();
      ctx.font = `700 24px ${FONT}`;
      const cw = ctx.measureText(chip.text).width + 50, chx = x + w - 30 - cw, chy = y - 26;
      ctx.fillStyle = 'rgba(12,16,28,0.96)';
      rr(ctx, chx, chy - 21, cw, 42, 21); ctx.fill();
      ctx.fillStyle = chip.bg;
      rr(ctx, chx, chy - 21, cw, 42, 21); ctx.fill();
      ctx.fillStyle = chip.dot;
      ctx.beginPath(); ctx.arc(chx + 22, chy, 8, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#eef3ff';
      ctx.fillText(chip.text, chx + 38, chy + 1);
    }
    // title + lines
    let ty = y + 70 + 40;
    ctx.fillStyle = '#fff';
    ctx.font = `800 52px ${FONT}`;
    ctx.fillText(o.title, x + 40, ty);
    ty += 66;
    ctx.font = `500 33px ${FONT}`;
    ctx.fillStyle = 'rgba(225,232,250,0.88)';
    for (const line of lines) { ctx.fillText(line, x + 40, ty); ty += lh; }
    if (status.length) {
      ty += 8;
      ctx.fillStyle = o.statusColor || `rgb(${GOLD})`;
      ctx.font = `750 34px ${FONT}`;
      for (const line of status) { ctx.fillText(line, x + 40, ty); ty += 46; }
    }
    if (hasBtns) this.buttonRow(ctx, o.buttons, x + w / 2, y + h - 34 - 84, w - 80);
    ctx.restore();
    return { x, y, w, h, lineY: y + 70 + 40 + 66 };
  }

  buttonRow(ctx, buttons, cx, y, maxW) {
    ctx.font = `750 32px ${FONT}`;
    const bh = 84, gap = 18;
    const widths = buttons.map((b) => Math.max(b.minW || 190, ctx.measureText(b.label).width + 70));
    let total = widths.reduce((a, b) => a + b, 0) + gap * (buttons.length - 1);
    const scale = total > maxW ? maxW / total : 1;
    total *= scale;
    let bx = cx - total / 2;
    buttons.forEach((b, i) => {
      const bw = widths[i] * scale - (scale < 1 ? gap * (1 - scale) : 0);
      const pressed = this.flash && this.flash.t > 0 && this.flash.id === b.label;
      ctx.fillStyle = b.accent ? `rgba(${GOLD},${pressed ? 0.7 : 0.95})` : pressed ? `rgba(${GOLD},0.3)` : 'rgba(255,255,255,0.08)';
      rr(ctx, bx, y, bw, bh, 26); ctx.fill();
      if (!b.accent) { ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2; rr(ctx, bx, y, bw, bh, 26); ctx.stroke(); }
      ctx.fillStyle = b.accent ? '#14110a' : 'rgba(240,244,255,0.92)';
      ctx.textAlign = 'center';
      let fs = 32;
      ctx.font = `750 ${fs}px ${FONT}`;
      while (fs > 18 && ctx.measureText(b.label).width > bw - 24) ctx.font = `750 ${--fs}px ${FONT}`;
      ctx.fillText(b.label, bx + bw / 2, y + bh / 2 + 1);
      this.btns.push({ x: bx, y, w: bw, h: bh, label: b.label, press: b.press });
      bx += bw + gap * scale + (scale < 1 ? gap * (1 - scale) : 0);
    });
    ctx.textAlign = 'left';
  }

  statusChip() {
    if (this.step === 0) return { text: 'Projector', bg: 'rgba(255,255,255,0.06)', dot: 'rgba(235,240,255,0.6)' };
    const st = this.kStatus;
    if (st === 'ok') return { text: this.sim ? 'Kinect connected - press R to redo for real' : `Kinect OK · ${this.app.kinect.fps.toFixed(0)} fps`, bg: 'rgba(80,200,120,0.18)', dot: '#5fd38a' };
    const text = { 'no-bridge': 'Kinect not connected · mouse practice', 'no-kinect': 'Kinect not detected · mouse practice', stale: 'Kinect stalled · mouse practice' }[st];
    return { text, bg: 'rgba(255,120,90,0.18)', dot: '#ff7a5a' };
  }

  // Help text for the current Kinect problem (shown in practice mode).
  kinectHelp() {
    const st = this.kStatus;
    if (st === 'no-bridge') return 'Kinect not connected: start the app with start.bat (it runs the Kinect bridge).';
    if (st === 'no-kinect') return this.app.kinect.kinectCompiled ? 'Kinect not detected: check its power brick and the blue USB 3 port.' : 'Kinect SDK 2.0 not found: install it, then run start.bat again.';
    if (st === 'stale') return 'The Kinect stopped sending pictures: unplug its USB, wait 5 s, plug it back in.';
    return '';
  }

  ring(ctx, x, y, r, frac, label, sub) {
    ctx.save();
    ctx.lineWidth = 22;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke();
    ctx.strokeStyle = `rgb(${GOLD})`;
    ctx.lineCap = 'round';
    if (frac > 0) { ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + 6.283 * clamp(frac, 0, 1)); ctx.stroke(); }
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(r * 0.5)}px ${FONT}`;
    ctx.fillText(label, x, y - (sub ? r * 0.12 : 0));
    if (sub) { ctx.font = `600 ${Math.round(r * 0.17)}px ${FONT}`; ctx.fillStyle = 'rgba(225,232,250,0.8)'; ctx.fillText(sub, x, y + r * 0.32); }
    ctx.restore();
  }

  // Small live picture from the Kinect (helps diagnose a badly aimed sensor).
  // Gold = touch height, blue = hand / arm height, grey = table, dark red = no reading.
  depthThumb(ctx, x, y, w, mark) {
    const k = this.app.kinect;
    if (this.sim || !k.frame) return;
    const h = Math.round((w * 424) / 512);
    ctx.save();
    ctx.fillStyle = 'rgba(12,16,28,0.94)';
    rr(ctx, x - 12, y - 12, w + 24, h + 66, 22); ctx.fill();
    if (!this.sim && k.frame) {
      if (!this._thumb || this._thumb.width !== k.width) {
        this._thumb = document.createElement('canvas');
        this._thumb.width = k.width;
        this._thumb.height = k.height;
      }
      if (this._thumbFrame !== k.frameCount) {
        this._thumbFrame = k.frameCount;
        const g = this._thumb.getContext('2d'), img = g.createImageData(k.width, k.height), d = img.data;
        const f = k.frame, bg = k.background && k.background.length === f.length ? k.background : null;
        const cfg = this.app.config, tMin = Math.max(5, (cfg.depthNoiseMm || 3) * 1.5 + 2), tMax = Math.max(cfg.touchMaxMm, 50);
        for (let i = 0; i < f.length; i++) {
          const o = i * 4, v = f[i];
          let r, gg, b;
          if (!v) { r = 70; gg = 12; b = 18; }
          else if (bg && bg[i]) {
            const ht = bg[i] - v;
            if (ht >= tMin && ht <= tMax) { r = 255; gg = 206; b = 84; }
            else if (ht > tMax) { const t = clamp(ht / 600, 0, 1); r = 60 + 80 * t; gg = 150 + 80 * t; b = 255; }
            else { r = gg = b = 55; }
          } else { const t = 1 - clamp((v - 500) / 4000, 0, 1); r = gg = b = 30 + 200 * t; }
          d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255;
        }
        g.putImageData(img, 0, 0);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._thumb, x, y, w, h);
      if (mark) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
        for (const [mx, my] of mark) { ctx.beginPath(); ctx.arc(x + (mx / k.width) * w, y + (my / k.height) * h, 8, 0, 6.283); ctx.stroke(); }
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(235,240,255,0.45)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 24px ${FONT}`;
      ctx.fillText('no Kinect picture', x + w / 2, y + h / 2);
    }
    ctx.fillStyle = 'rgba(225,232,250,0.7)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `600 22px ${FONT}`;
    ctx.fillText('Kinect view (gold = touching)', x, y + h + 28);
    ctx.restore();
  }

  navButtons(extra = [], { back = true, skip = true } = {}) {
    const out = [];
    if (back && this.step > 0) out.push({ label: '◀ Back', press: () => this.back(), minW: 170 });
    out.push({ label: 'Redo', press: () => this.enter(this.step), minW: 150 });
    if (skip) out.push({ label: 'Skip', press: () => this.skip(), minW: 150 });
    return out.concat(extra);
  }

  // ---------------------------------------------------------------- per step
  renderFit(ctx) {
    const { W, H } = this, sel = this.app.warp.selected;
    ctx.save();
    ctx.font = `800 64px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    [[60, 60], [W - 60, 60], [W - 60, H - 60], [60, H - 60]].forEach(([x, y], k) => {
      ctx.fillStyle = k === sel ? `rgb(${GOLD})` : '#fff';
      ctx.fillText(String(k + 1), x, y);
    });
    ctx.restore();
    this.panel(ctx, {
      y: H * 0.2,
      title: 'Fit the picture to the island',
      lines: [
        'On the laptop, drag the 4 numbered corner handles so the white border sits exactly on the edges of the island.',
        `Keys: Tab = next corner (now ${sel + 1}) · arrows = nudge (Shift = faster) · 0 = reset`,
      ],
      status: 'Already lined up? Tap Done.',
      buttons: [
        { label: 'Reset corners', press: () => this.app.warp.reset(), minW: 230 },
        { label: 'Skip', press: () => this.skip(), minW: 150 },
        { label: 'Done ✓', accent: true, press: () => this.finishFit(), minW: 220 },
      ],
    });
  }

  renderEmpty(ctx) {
    const { W, H } = this, k = this.app.kinect, p = this.phase;
    let frac = 0, label = '', sub = '', status = '', statusColor;
    if (p === 'countdown') {
      const left = Math.max(0, this.s.count - this.pt);
      frac = this.pt / this.s.count;
      label = String(Math.ceil(left) || 1);
      sub = 'starting';
      if (this.s.moving > 0) { status = 'Something is moving - please step back from the island.'; statusColor = '#ff9a7a'; }
      else if (!this.sim && this.kStatus !== 'ok') { status = 'Waiting for the Kinect...'; statusColor = '#ff9a7a'; }
      else status = 'Keep hands, cups and phones off the table.';
    } else if (p === 'capturing') {
      frac = this.sim ? this.pt / 1.6 : k.captureProgress;
      label = `${Math.round(frac * 100)}%`;
      sub = 'capturing';
      status = 'Hold still - learning what the empty table looks like.';
    } else if (p === 'noise') {
      frac = 1; label = '...'; sub = 'checking';
      status = 'Measuring sensor noise.';
    } else if (p === 'done') {
      frac = 1; label = '✓'; sub = 'done';
      status = `Got it. Table noise about ±${this.s.noiseMm} mm${this.sim ? ' (practice, not saved)' : ''}. Next step in a moment...`;
    } else if (p === 'error') {
      frac = 0; label = '!'; sub = 'problem';
      status = this.msg || 'The capture failed.'; statusColor = '#ff9a7a';
    }
    this.ring(ctx, W / 2, H * 0.2, 130, frac, label, sub);
    const lines = ['Take everything off the island and step back.',
      'The Kinect learns the empty surface; anything above it later counts as a hand or a cup.'];
    if (this.sim) lines.push(this.kinectHelp());
    const pr = this.panel(ctx, {
      title: 'Clear the table',
      lines, status, statusColor,
      buttons: this.navButtons(p === 'countdown' ? [{ label: 'Start now', accent: true, press: () => this.startCapture(), minW: 220 }]
        : p === 'error' ? [{ label: 'Try again', accent: true, press: () => this.enter(1), minW: 220 }]
          : p === 'done' ? [{ label: 'Next ▶', accent: true, press: () => this.next(), minW: 200 }] : []),
    });
    this.depthThumb(ctx, pr.x + pr.w + 36, pr.y + 12, 240);
  }

  renderAlign(ctx) {
    const { W, H } = this, s = this.s, p = this.phase;
    const cfg = this.app.config;
    // Dots
    TARGETS.forEach(([tx, ty], i) => {
      const x = tx * W, y = ty * H, done = i < s.i, cur = i === s.i && (p === 'touch' || p === 'release');
      ctx.save();
      if (cur) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 5);
        ctx.strokeStyle = `rgba(${GOLD},${0.35 + 0.4 * pulse})`;
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(x, y, 70 + pulse * 10, 0, 6.283); ctx.stroke();
        if (p === 'touch' && s.hold > 0) {
          ctx.strokeStyle = `rgb(${GOLD})`; ctx.lineWidth = 14; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(x, y, 52, -Math.PI / 2, -Math.PI / 2 + 6.283 * clamp(s.hold / HOLD_SEC, 0, 1)); ctx.stroke();
        }
      }
      ctx.fillStyle = done ? `rgba(${GOLD},0.9)` : cur ? '#fff' : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(x, y, done ? 20 : 26, 0, 6.283); ctx.fill();
      ctx.strokeStyle = cur ? '#fff' : 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - 44, y); ctx.lineTo(x + 44, y); ctx.moveTo(x, y - 44); ctx.lineTo(x, y + 44); ctx.stroke();
      ctx.fillStyle = done ? `rgb(${GOLD})` : 'rgba(235,240,255,0.8)';
      ctx.font = `800 30px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(done ? '✓' : i === 4 ? 'check' : String(i + 1), x, y + (ty > 0.5 || i === 4 ? -105 : 105));
      ctx.restore();
    });
    // After solving: where the check touch actually landed.
    if (p === 'result' && s.pts.length === 5 && !this.sim && cfg.depthToTable) {
      const [cx, cy] = applyH(cfg.depthToTable, ...s.pts[4]);
      ctx.strokeStyle = '#7fd0ff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx * W, cy * H, 16, 0, 6.283); ctx.stroke();
    }
    let title = 'Line up touches', status = '', statusColor, lines;
    const n = Math.min(s.i + 1, 5);
    const buttons = this.navButtons();
    if (p === 'need-bg') {
      lines = ['This step needs the empty-table picture from step 2.'];
      status = 'Do step 2 first.'; statusColor = '#ff9a7a';
      buttons.push({ label: 'Go to step 2', accent: true, press: () => this.enter(1), minW: 240 });
    } else if (p === 'touch' || p === 'release') {
      lines = [
        `Press ONE fingertip on dot ${n === 5 ? '"check"' : n} and hold it there until the ring fills.`,
        'Keep the rest of your hand lifted. Dots go 1 → 4 around the corners, then the check dot.',
      ];
      if (this.sim) lines.push('Practice: hold the mouse button down on the dot.');
      status = p === 'release' ? 'Got it - lift your finger.' : s.hold > 0 ? 'Hold still...' : `Touch dot ${n === 5 ? '"check"' : n} of 5`;
      if (!this.sim && p === 'touch' && !s.last && this.pt > 10) { status = "Not seeing a finger: in the Kinect view your fingertip should turn gold."; statusColor = '#ff9a7a'; }
    } else if (p === 'bad') {
      lines = [this.msg];
      status = 'Try again.'; statusColor = '#ff9a7a';
      buttons.push({ label: 'Try again', accent: true, press: () => this.enter(2), minW: 220 });
    } else if (p === 'result') {
      const q = { great: 'Great', ok: 'Good', poor: 'Poor - redo recommended' }[s.quality];
      lines = [`Touches now land within about ${Math.round(s.err)} mm of your finger (${q}).`];
      if (s.outside.length) lines.push(`Warning: the Kinect can't see the ${s.outside.join(', ')} corner(s) - aim it to cover the whole island.`);
      if (this.sim) lines.push('Practice only - the Kinect mapping was not changed.');
      status = s.quality === 'poor' ? 'Tap Redo to try again, or Next to keep it.' : this.sim ? 'Next step in a moment...' : 'Saved. Next step in a moment...';
      statusColor = s.quality === 'poor' ? '#ff9a7a' : undefined;
      buttons.push({ label: 'Next ▶', accent: true, press: () => this.next(), minW: 200 });
    }
    const pr = this.panel(ctx, { y: H * 0.36, title, lines, status, statusColor, buttons });
    const marks = s.det && !this.sim ? [...s.pts, s.det] : s.pts;
    this.depthThumb(ctx, pr.x + pr.w + 36, pr.y + 12, 240, this.sim ? null : marks);
  }

  renderObjects(ctx) {
    const { W, H } = this, s = this.s, p = this.phase, cfg = this.app.config;
    const cx = CIRCLE.x * W, cy = CIRCLE.y * H, r = (CIRCLE.rMm / cfg.tableLengthMm) * W;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
    if (p !== 'need-align') {
      ctx.save();
      ctx.setLineDash([18, 14]);
      ctx.strokeStyle = `rgba(${GOLD},${0.55 + 0.35 * pulse})`;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(${GOLD},0.07)`;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.fill();
      // progress arc while measuring
      let frac = 0;
      if (p === 'cup') frac = s.stable > 1 ? clamp((s.accT || 0) / 0.8, 0, 1) * 0.5 + 0.5 : clamp(s.stable, 0, 1) * 0.5;
      if (p === 'hand') frac = clamp(s.handT / 2.1, 0, 1);
      if (frac > 0) {
        ctx.strokeStyle = `rgb(${GOLD})`; ctx.lineWidth = 14; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(cx, cy, r + 22, -Math.PI / 2, -Math.PI / 2 + 6.283 * frac); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(235,240,255,0.85)';
      ctx.font = `800 30px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lbl = p === 'cup' ? 'CUP HERE' : p === 'hand' ? 'HAND HERE' : p === 'cup-lift' ? 'REMOVE CUP' : '';
      if (lbl) ctx.fillText(lbl, cx, cy - r - 52);
      ctx.restore();
      this.drawSimCups(ctx);
    }
    let title = 'Hands vs cups', lines, status = '', statusColor;
    const buttons = this.navButtons();
    const simNote = this.sim ? 'Practice: right-click the circle to place a pretend cup; hold the mouse button down in it to be a hand.' : null;
    if (p === 'need-align') {
      lines = ['This step needs the Kinect lined up (steps 2 and 3).'];
      status = 'Do step 3 first.'; statusColor = '#ff9a7a';
      buttons.push({ label: 'Go to step 3', accent: true, press: () => this.enter(2), minW: 240 });
    } else if (p === 'cup') {
      lines = ['Place an empty party cup (right way up) in the middle of the circle, then take your hand away.'];
      if (simNote) lines.push(simNote);
      status = s.stable > 0 ? 'Measuring the cup... keep your hands away.' : 'Waiting for a cup...';
    } else if (p === 'cup-lift') {
      lines = [`The cup is ${Math.round(s.cupTop)} mm tall.`, 'Now take the cup away.'];
      if (simNote) lines.push('Practice: right-click the pretend cup to remove it.');
      status = 'Waiting for the circle to be empty...';
    } else if (p === 'hand') {
      lines = ['Lay your hand flat on the circle, the way you would touch the table, and hold it still for 2 seconds.'];
      if (simNote) lines.push('Practice: hold the mouse button down inside the circle.');
      status = s.handT > 0 ? 'Measuring your hand... hold still.' : 'Waiting for a hand...';
    } else if (p === 'result') {
      const m = s.meas, t = s.th;
      title = 'Measured';
      lines = [
        `Cup: ${m.cupTopMm} mm tall, ${m.cupDiamMm} mm across.   Hand on table: ${m.handLoMm}-${m.handHiMm} mm.`,
        `Touch = ${t.touchMinMm}-${t.touchMaxMm} mm above the table · hover up to ${t.hoverMaxMm} mm`,
        `Objects above ${t.objectMinMm} mm · cups ${t.cupMinMm}-${t.cupMaxMm} mm high, about ${t.cupDiameterMm} mm wide`,
      ];
      status = this.sim ? 'Practice values - nothing will be saved.' : 'Tap Save to use these settings (fine-tune later with T).';
      buttons.push({ label: this.sim ? 'Next ▶' : 'Save ✓', accent: true, press: () => this.saveObjects(), minW: 200 });
    }
    this.panel(ctx, { y: H * 0.43, title, lines, status, statusColor, buttons });
  }

  drawSimCups(ctx) {
    const m = this.app.mouse;
    if (!this.sim || !m.enabled) return;
    const r = (46 / this.app.config.tableLengthMm) * this.W;
    for (const c of m.cups) {
      ctx.save();
      ctx.fillStyle = '#c8202a'; ctx.beginPath(); ctx.arc(c.x * this.W, c.y * this.H, r, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#f2f2f2'; ctx.beginPath(); ctx.arc(c.x * this.W, c.y * this.H, r * 0.8, 0, 6.283); ctx.fill();
      ctx.restore();
    }
  }

  renderTest(ctx) {
    const { W, H } = this, s = this.s, f = this.app.field, cfg = this.app.config, now = this.time;
    this.drawSimCups(ctx);
    ctx.save();
    // hovers: faint circles
    ctx.strokeStyle = 'rgba(160,200,255,0.5)'; ctx.lineWidth = 3;
    for (const h of f.hovers) { ctx.beginPath(); ctx.arc(h.x * W, h.y * H, 40, 0, 6.283); ctx.stroke(); }
    // objects that aren't cups: blue boxes
    ctx.strokeStyle = 'rgba(90,160,255,0.8)';
    const cupsNow = this.app.cups.cups;
    for (const o of f.objects) if (!cupsNow.some((c) => c.x >= o.minX && c.x <= o.maxX && c.y >= o.minY && c.y <= o.maxY)) ctx.strokeRect(o.minX * W, o.minY * H, (o.maxX - o.minX) * W, (o.maxY - o.minY) * H);
    // touch trail + dots
    for (const d of s.dots) {
      const a = 1 - (now - d.t) / 1.2;
      ctx.fillStyle = `rgba(${GOLD},${a * 0.5})`;
      ctx.beginPath(); ctx.arc(d.x, d.y, 10 + 8 * a, 0, 6.283); ctx.fill();
    }
    for (const t of f.touches) {
      ctx.fillStyle = `rgb(${GOLD})`;
      ctx.beginPath(); ctx.arc(t.x * W, t.y * H, 26, 0, 6.283); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(t.x * W, t.y * H, 38, 0, 6.283); ctx.stroke();
    }
    // cups: rings
    const cr = ((cfg.cupDiameterMm || 92) / 2 / cfg.tableLengthMm) * W;
    ctx.font = `800 26px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const c of this.app.cups.cups) {
      ctx.strokeStyle = '#5fd38a'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(c.x * W, c.y * H, cr + 16, 0, 6.283); ctx.stroke();
      ctx.fillStyle = '#5fd38a';
      ctx.fillText(`cup ${c.id}`, c.x * W, c.y * H + cr + 44);
    }
    ctx.restore();
    const L = s.last;
    const speed = L ? `Last swipe ${fmt(L.peak)} px/s (${L.ms.toFixed(1)} m/s)${L.gaps ? ` · ${L.gaps} tracking gap${L.gaps > 1 ? 's' : ''}` : ''} · best ${fmt(s.best)} px/s`
      : 'Swipe your hand fast across the table to measure speed.';
    this.panel(ctx, {
      y: H - 470, w: 1240,
      title: 'Test it',
      lines: [
        'Touch anywhere: a gold dot should appear right under your finger.',
        `Put cups down: each gets a green ring.   Now: ${f.touches.length} touch${f.touches.length === 1 ? '' : 'es'} · ${this.app.cups.cups.length} cup${this.app.cups.cups.length === 1 ? '' : 's'}`,
      ],
      status: speed,
      buttons: [
        { label: '◀ Back', press: () => this.back(), minW: 170 },
        { label: 'Redo a step', press: () => this.enter(5), minW: 220 },
        { label: 'Finish ✓', accent: true, press: () => this.finishTest(), minW: 220 },
      ],
    });
  }

  renderDone(ctx) {
    const { H } = this;
    const lines = STEP_NAMES.map((n, i) => `${i + 1}. ${n}`);
    const pr = this.panel(ctx, {
      y: H * 0.08,
      title: Object.values(this.res).some((r) => r.sim) ? 'Practice finished' : 'All set!',
      lines,
      status: this.kStatus === 'ok' ? 'Settings are saved and survive a reload. Tap a step to redo it.' : 'Kinect not connected: run the sensor steps again once it is plugged in.',
      buttons: [
        ...STEP_NAMES.map((n, i) => ({ label: `Redo ${i + 1}`, press: () => this.enter(i), minW: 150 })),
        { label: 'Close ✓', accent: true, press: () => this.close(), minW: 200 },
      ],
    });
    // status column next to each step line
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `700 33px ${FONT}`;
    STEP_NAMES.forEach((n, i) => {
      const st = this.stepStatus(i);
      ctx.fillStyle = st.col;
      ctx.fillText(st.text, pr.x + 420, pr.lineY + i * 44);
    });
    ctx.restore();
  }
}
