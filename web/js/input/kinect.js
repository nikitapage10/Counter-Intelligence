// Receives Kinect depth frames from the bridge and turns them into touch / hover / object
// information on the InteractionField.
//
// How it works: we remember what the EMPTY table looks like (the "background" depth image).
// Anything closer to the camera than that background is sticking up from the table, and how
// far it sticks up tells us what it is:
//   touchMin..touchMax mm  -> touching (a hand on the surface)
//   touchMax..hoverMax mm  -> hovering
//   above hoverMax         -> head/body: ignored (marked occluded)
//   still for a while      -> an object (cup, plate)

import { applyH, invertH } from '../math/homography.js';
import { decodeUint16, encodeUint16 } from '../config.js';

export class KinectSource {
  constructor(app) {
    this.app = app;
    this.connected = false; // websocket to bridge
    this.kinect = false; // sensor reported available
    this.kinectCompiled = false;
    this.frame = null; // latest Uint16Array depth (mm)
    this.width = 512;
    this.height = 424;
    this.frameCount = 0;
    this.fps = 0;
    this._fpsCount = 0;
    this._fpsTime = performance.now();
    this.background = null; // Float32Array mm
    this._capture = null;
    this.lut = null; // field cell -> depth pixel index
    this._newFrame = false;
    this.lastFrameAt = 0; // performance.now() of the latest binary depth frame
    this.loadFromConfig();
    this.connect();
  }

  get calibrated() {
    return !!(this.app.config.depthToTable && this.background && this.lut);
  }

  get active() {
    return this.connected && this.kinect && this.frame !== null;
  }

  // No depth frame for over a second (Kinect stalled / USB hiccup). update() then stops writing
  // the frozen frame into the field so touches and cups don't stick; it resumes on the next frame.
  get stale() {
    return !this.frame || performance.now() - this.lastFrameAt > 1000;
  }

  // 'ok' | 'stale' | 'no-kinect' | 'no-bridge' - for a small status indicator.
  get status() {
    if (!this.connected) return 'no-bridge';
    if (!this.kinect) return 'no-kinect';
    return this.stale ? 'stale' : 'ok';
  }

  // 0..1 while captureBackground() is running.
  get captureProgress() {
    return this._capture ? this._capture.frames / this._capture.target : 0;
  }

  connect() {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    let ws;
    try {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    } catch (e) {
      return;
    }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      this.connected = true;
    };
    ws.onclose = () => {
      const was = this.connected;
      this.connected = false;
      this.kinect = false;
      // Keep retrying only if a bridge was there before (no bridge = static preview).
      if (was || this._retry) setTimeout(() => this.connect(), 1500);
    };
    ws.onerror = () => {};
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'hello' || msg.type === 'status') {
            this.kinect = !!msg.kinect;
            this.kinectCompiled = !!msg.kinectCompiled;
            this._retry = true;
          }
        } catch (e) {
          /* ignore */
        }
        return;
      }
      const buf = ev.data;
      const header = new DataView(buf, 0, 8);
      if (header.getUint8(0) !== 1) return;
      this.width = header.getUint16(2, true);
      this.height = header.getUint16(4, true);
      this.frame = new Uint16Array(buf, 8, this.width * this.height);
      this.lastFrameAt = performance.now();
      this.kinect = true;
      this._newFrame = true;
      this.frameCount++;
      this._fpsCount++;
      const now = performance.now();
      if (now - this._fpsTime > 1000) {
        this.fps = (this._fpsCount * 1000) / (now - this._fpsTime);
        this._fpsCount = 0;
        this._fpsTime = now;
      }
      if (this._capture) this._accumulateCapture();
    };
    this.ws = ws;
  }

  // ---------------------------------------------------------------- background

  // Average ~N frames of the empty table. Returns a promise.
  captureBackground(frames = 45) {
    return new Promise((resolve, reject) => {
      if (!this.frame) {
        reject(new Error('No depth frames from the Kinect yet.'));
        return;
      }
      const n = this.width * this.height;
      this._capture = { sum: new Float64Array(n), count: new Uint16Array(n), frames: 0, target: frames, resolve };
    });
  }

  _accumulateCapture() {
    const c = this._capture;
    const f = this.frame;
    for (let i = 0; i < f.length; i++) {
      const d = f[i];
      if (d > 0) {
        c.sum[i] += d;
        c.count[i]++;
      }
    }
    c.frames++;
    if (c.frames >= c.target) {
      const bg = new Float32Array(f.length);
      for (let i = 0; i < f.length; i++) bg[i] = c.count[i] > c.target * 0.3 ? c.sum[i] / c.count[i] : 0;
      fillHoles(bg, this.width, this.height);
      this.background = bg;
      this._capture = null;
      const cfg = this.app.config;
      const u16 = new Uint16Array(bg.length);
      for (let i = 0; i < bg.length; i++) u16[i] = Math.round(bg[i]);
      cfg.background = encodeUint16(u16);
      cfg.backgroundWidth = this.width;
      cfg.backgroundHeight = this.height;
      this.app.saveConfig(true);
      this._resetState();
      c.resolve();
    }
  }

  // Abandon a running captureBackground() (e.g. the Kinect stalled or the wizard was closed).
  cancelCapture() {
    this._capture = null;
  }

  get capturing() {
    return !!this._capture;
  }

  loadFromConfig() {
    const cfg = this.app.config;
    if (cfg.background && cfg.backgroundWidth) {
      try {
        const u16 = decodeUint16(cfg.background);
        this.background = Float32Array.from(u16);
        this.width = cfg.backgroundWidth;
        this.height = cfg.backgroundHeight;
      } catch (e) {
        this.background = null;
      }
    }
    this.buildLut();
  }

  // Precompute, for every field cell, which depth pixel lies under it.
  buildLut() {
    const cfg = this.app.config;
    const field = this.app.field;
    this.lut = null;
    if (!cfg.depthToTable) return;
    const inv = invertH(cfg.depthToTable);
    if (!inv) return;
    const lut = new Int32Array(field.cols * field.rows);
    for (let r = 0; r < field.rows; r++) {
      for (let c = 0; c < field.cols; c++) {
        const [dx, dy] = applyH(inv, (c + 0.5) / field.cols, (r + 0.5) / field.rows);
        const px = Math.round(dx);
        const py = Math.round(dy);
        lut[r * field.cols + c] = px >= 1 && py >= 1 && px < this.width - 1 && py < this.height - 1 ? py * this.width + px : -1;
      }
    }
    this.lut = lut;
    this._resetState();
  }

  _resetState() {
    const n = this.app.field.cols * this.app.field.rows;
    this.h = new Float32Array(n); // smoothed height above table (mm)
    this.hSlow = new Float32Array(n);
    this.still = new Float32Array(n); // seconds the height has been steady
    this.valid = new Uint8Array(n);
    this.tRef = null; // terrain stillness (field.height), made on first use by a wantsHeight scene
    this.tStill = null;
  }

  // ------------------------------------------------------------------ per frame

  update(dt, field) {
    if (!this.active || !this.calibrated || this.stale) return;
    const cfg = this.app.config;
    if (!this.h || this.h.length !== field.cols * field.rows) this._resetState();
    const f = this.frame;
    const bg = this.background;
    const w = this.width;
    const lut = this.lut;
    const fresh = this._newFrame;
    this._newFrame = false;
    const tMin = cfg.touchMinMm, tMax = cfg.touchMaxMm, hMax = cfg.hoverMaxMm;
    const oMin = cfg.objectMinMm, oStill = cfg.objectStillSec;
    // Terrain height (field.height) only for scenes that ask for it (static wantsHeight = true).
    const wantH = !!(this.app.scene && this.app.scene.constructor.wantsHeight);
    if (wantH && (!this.tStill || !this._wantH)) { this.tRef = new Float32Array(lut.length); this.tStill = new Float32Array(lut.length); }
    this._wantH = wantH;
    const fh = field.height, hk = Math.min(1, dt * 6);

    for (let i = 0; i < lut.length; i++) {
      const p = lut[i];
      if (p < 0) continue;
      if (fresh) {
        // Median-ish of the pixel and its 4 neighbours, ignoring invalid (0) readings.
        const raw = robustDepth(f, p, w);
        const b = bg[p];
        if (raw > 0 && b > 0) {
          const height = b - raw;
          if (!this.valid[i]) {
            this.h[i] = height;
            this.hSlow[i] = height;
            this.valid[i] = 1;
          } else {
            this.h[i] += (height - this.h[i]) * 0.6;
          }
          if (Math.abs(this.h[i] - this.hSlow[i]) < Math.max(8, this.hSlow[i] * 0.08)) this.still[i] += 1 / 30;
          else this.still[i] = 0;
          this.hSlow[i] += (this.h[i] - this.hSlow[i]) * 0.15;
          if (wantH) {
            // stricter stillness than objects use: hands drift more than a few mm, cups don't
            if (Math.abs(this.h[i] - this.tRef[i]) < Math.max(6, this.tRef[i] * 0.05)) { this.tStill[i] += 1 / 30; this.tRef[i] += (this.h[i] - this.tRef[i]) * 0.05; }
            else { this.tStill[i] = 0; this.tRef[i] = this.h[i]; }
          }
        }
      }
      if (!this.valid[i]) continue;
      const h = this.h[i];
      if (h > hMax) {
        field.occluded[i] = 1; // a head / body above: keep the terrain as it was
        continue;
      }
      if (wantH) {
        // settle toward the real height once still: 0.5 s for objects, 0.25 s to go down (a cup lifted),
        // 2 s in the touch band (a resting finger is not a hill); +-8 mm of sensor noise reads as flat
        const tgt = h < 8 ? 0 : h, cur = fh[i];
        const need = tgt < cur - 4 ? 0.25 : h <= tMax ? 2 : 0.5;
        if (this.tStill[i] > need) fh[i] = cur + (tgt - cur) * (tgt < cur ? Math.min(1, hk * 2) : hk);
      }
      const isObject = h > oMin && this.still[i] > oStill;
      if (isObject) {
        field.object[i] = 1;
        field.objHeight[i] = h;
      } else if (h >= tMin && h <= tMax) {
        field.touch[i] = 1;
      } else if (h > tMax) {
        field.hover[i] = Math.max(field.hover[i], 1);
      }
    }
    if (wantH) field.heightAt = performance.now();
  }

  // Touch-band mask in raw depth space (used by calibration before a mapping exists).
  depthSpaceMask(minMm, maxMm) {
    if (!this.frame || !this.background) return null;
    const n = this.width * this.height;
    const mask = new Float32Array(n);
    const f = this.frame, bg = this.background;
    for (let i = 0; i < n; i++) {
      if (f[i] === 0 || bg[i] === 0) continue;
      const h = bg[i] - f[i];
      if (h >= minMm && h <= maxMm) mask[i] = 1;
    }
    return mask;
  }
}

function robustDepth(f, p, w) {
  const a = f[p], b = f[p - 1], c = f[p + 1], d = f[p - w], e = f[p + w];
  // Average the valid samples that are within 30mm of the middle value.
  const vals = [a, b, c, d, e].filter((v) => v > 0);
  if (vals.length === 0) return 0;
  vals.sort((x, y) => x - y);
  const med = vals[vals.length >> 1];
  let s = 0, n = 0;
  for (const v of vals) if (Math.abs(v - med) < 30) { s += v; n++; }
  return s / n;
}

// Fill zero pixels in the background with the nearest valid value along the row.
function fillHoles(bg, w, h) {
  for (let y = 0; y < h; y++) {
    let last = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (bg[i] > 0) last = bg[i];
      else if (last > 0) bg[i] = last;
    }
    last = 0;
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (bg[i] > 0) last = bg[i];
      else if (last > 0) bg[i] = last;
    }
  }
}
