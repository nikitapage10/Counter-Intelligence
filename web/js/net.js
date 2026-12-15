// Party network: guest messages/photos from phones and the host's phone remote, through the
// bridge's HTTP API (bridge/Bridge.cs; tools/mock-bridge.js for testing).
//
//   const net = new Net(app)   // also sets app.net
//   net.update(dt)             // every frame; never throws
//   net.available              // true while the bridge answers (false on a static server / preview)
//   net.lanUrl, net.lanUrls    // "http://192.168.1.23:8080/" for phones (null when phones can't connect)
//   net.guestUrl, net.remoteUrl// lanUrl + "guest.html" / "remote.html"
//   net.lanBlocked             // bridge is up but only listening on localhost (run setup-party-wifi.bat)
//   net.pin                    // 4-digit PIN for the phone remote
//   net.messages, net.photos   // visible feed items, oldest first:
//                              //   { seq, id, type: 'message'|'photo', name, text?, url?, t, hidden, img? }
//                              //   photos get .img (a loaded <img>) once ready; only the ~60 newest keep it
//   net.on('item', fn)         // a new visible item (photos: once the image has loaded)
//   net.on('hide', fn)         // an item was hidden by the host
//   net.qr(text)               // canvas with a QR code (white quiet zone, dark modules), cached
//   net.mock(items)            // inject test items without a bridge: [{ type, name, text } | { type:'photo', name, url }]
//   net.mask(text)             // the profanity mask
//
// Remote commands from the host phone are delivered to app.remoteCommand(cmd, arg) when it exists
// (a small built-in fallback handles the basics otherwise). The app's state for the phone comes
// from app.remoteState() when it exists, merged over a default { scene, sceneIndex, title, scenes, ... }.

import { qrCanvas } from './lib/qrcode.js';

const FEED_EVERY = 2.5;
const POLL_EVERY = 0.5;
const STATE_EVERY = 1;
const STATUS_RETRY = 5;
const MAX_DECODED = 60;

// Keep in sync with bridge/Bridge.cs and tools/mock-bridge.js
const BAD = /\b(f+u+c+k\w*|f+u+k+\w*|f+c+k+\w*|motherf\w*|sh+i+t+\w*|bullshit\w*|bitch\w*|cunt\w*|c+o+c+k+s*u+c+k\w*|cocks?|dicks?|dickhead\w*|pussy|pussies|ass+hole\w*|arse+hole\w*|bastard\w*|slut\w*|whore\w*|fag+s?|fag+ot\w*|nigg\w*|retard\w*|twat\w*|wank\w*|douche\w*|jackass\w*|tits?|titties|boob\w*|porn\w*|rape\w*|kys)\b/gi;
export function maskProfanity(s) {
  return String(s == null ? '' : s).replace(BAD, (w) => w[0] + '*'.repeat(w.length - 1));
}

export class Net {
  constructor(app) {
    this.app = app;
    if (app) app.net = this;
    this.available = false;
    this.lanBlocked = false;
    this.lanUrl = null;
    this.lanUrls = [];
    this.pin = null;
    this.messages = [];
    this.photos = [];
    this.items = new Map(); // id -> item (visible or hidden)
    this.seq = 0;
    this._handlers = {};
    this._qr = new Map();
    this._decoded = []; // photo items holding a decoded img, oldest first
    this._busy = {};
    this._fails = 0;
    this._t = { status: 0, feed: 0, poll: 0, state: 0 };
    this._mockSeq = -1;
    // Only try when the page came from a web server (not file://). A plain static server answers
    // 404 and we stop asking; a bridge that is restarting is retried quietly every few seconds.
    this._dead = !(typeof location !== 'undefined' && /^https?:$/.test(location.protocol));
  }

  get guestUrl() { return this.lanUrl ? this.lanUrl + 'guest.html' : null; }
  get remoteUrl() { return this.lanUrl ? this.lanUrl + 'remote.html' : null; }

  on(name, fn) { (this._handlers[name] ||= []).push(fn); return () => this.off(name, fn); }
  off(name, fn) { const l = this._handlers[name]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
  _emit(name, data) {
    for (const fn of (this._handlers[name] || []).slice()) { try { fn(data); } catch (e) { /* a listener's bug is not ours */ } }
  }

  mask(s) { return maskProfanity(s); }

  update(dt) { // eslint-disable-line no-unused-vars
    try { this._update(); } catch (e) { /* never break the frame loop */ }
  }

  _update() {
    if (this._dead) return;
    // Real time, not the frame dt (the app caps dt at 50 ms, which would slow polling at low fps).
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = this._last ? Math.min(5, Math.max(0, (now - this._last) / 1000)) : 0;
    this._last = now;
    const t = this._t;
    if (!this.available) {
      t.status -= dt;
      if (t.status <= 0 && !this._busy.status) { t.status = STATUS_RETRY; this._status(); }
      return;
    }
    t.status -= dt; t.feed -= dt; t.poll -= dt; t.state -= dt;
    if (t.status <= 0) { t.status = 15; this._status(); } // LAN address can change (Wi-Fi switch)
    if (t.feed <= 0) { t.feed = FEED_EVERY; this._feed(); }
    if (t.poll <= 0) { t.poll = POLL_EVERY; this._poll(); }
    if (t.state <= 0) { t.state = STATE_EVERY; this._postState(); }
  }

  // ---- HTTP helpers: one request per channel at a time, quiet failures
  async _req(key, url, opts) {
    if (this._busy[key]) return undefined;
    this._busy[key] = true;
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 6000) : 0;
    try {
      const res = await fetch(url, { cache: 'no-store', ...(opts || {}), signal: ctl ? ctl.signal : undefined });
      if (res.status === 404 && key === 'status') { this._dead = true; return undefined; } // static server
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const ct = res.headers.get('content-type') || '';
      const out = ct.includes('json') ? await res.json() : null;
      this._fails = 0;
      return out;
    } catch (e) {
      if (++this._fails >= 4 && this.available) { this.available = false; this._t.status = STATUS_RETRY; }
      return undefined;
    } finally {
      clearTimeout(timer);
      this._busy[key] = false;
    }
  }

  async _status() {
    const s = await this._req('status', '/api/status');
    if (!s || typeof s !== 'object' || s.type !== 'status') return;
    if (s.pin === undefined) { this._dead = true; return; } // not the host (shouldn't happen on the laptop)
    const was = this.available;
    this.available = true;
    this.pin = s.pin;
    this.lanUrls = Array.isArray(s.lanUrls) ? s.lanUrls : [];
    this.lanUrl = this.lanUrls[0] || null;
    this.lanBlocked = s.lan === false;
    if (!was) { this._t.feed = 0; this._t.poll = 0; this._t.state = 0; }
  }

  async _feed() {
    const d = await this._req('feed', '/api/guest/feed?since=' + this.seq);
    if (!d || !Array.isArray(d.items)) return;
    if (typeof d.seq === 'number' && d.seq < this.seq) { this._reset(); return; } // feed was wiped
    for (const it of d.items) this._ingest(it);
    if (typeof d.seq === 'number') this.seq = Math.max(this.seq, d.seq);
  }

  _reset() {
    this.seq = 0;
    for (const it of this.items.values()) if (it.img) it.img = null;
    this.items.clear();
    this.messages.length = 0;
    this.photos.length = 0;
    this._decoded.length = 0;
  }

  async _poll() {
    const d = await this._req('poll', '/api/remote/poll');
    if (!d || !Array.isArray(d.cmds)) return;
    for (const c of d.cmds) if (c && typeof c.cmd === 'string') this._command(c.cmd, c.arg);
  }

  _command(cmd, arg) {
    const app = this.app;
    this._emit('cmd', { cmd, arg });
    try {
      if (app && typeof app.remoteCommand === 'function') { app.remoteCommand(cmd, arg); return; }
      fallbackCommand(app, cmd, arg);
    } catch (e) { /* ignore */ }
  }

  _postState() {
    let st;
    try { st = this._state(); } catch (e) { st = null; }
    if (!st) return;
    let body;
    try { body = JSON.stringify(st); } catch (e) { return; }
    this._req('state', '/api/remote/state', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
  }

  _state() {
    const app = this.app || {};
    const S = app.scene && app.scene.constructor;
    const base = { scene: S ? S.id : null };
    try {
      const list = app.sceneList || [];
      Object.assign(base, {
        sceneIndex: app.sceneIndex,
        title: S ? S.title : '',
        kind: S ? S.kind || 'ambient' : '',
        scenes: list.map((C, i) => ({ i, id: C.id, title: C.title, kind: C.kind || 'ambient' })),
      });
      const c = app.config || {};
      Object.assign(base, {
        music: !!c.musicMode, autopilot: !!c.autopilot, sound: c.sound !== false,
        border: c.border || 'off', transition: c.transition || 'random',
        welcome: !!(app.party && app.party.welcome),
        guests: { messages: this.messages.length, photos: this.photos.length },
      });
    } catch (e) { /* minimal is fine */ }
    if (typeof app.remoteState === 'function') {
      try { const extra = app.remoteState(); if (extra && typeof extra === 'object') Object.assign(base, extra); } catch (e) { /* ignore */ }
    }
    return base;
  }

  // ---- feed items
  _ingest(raw) {
    if (!raw || !raw.id) return;
    const it = this.items.get(raw.id) || { id: raw.id };
    const wasVisible = this.items.has(raw.id) && !it.hidden;
    Object.assign(it, {
      seq: raw.seq, type: raw.type === 'photo' ? 'photo' : 'message',
      name: maskProfanity(raw.name || 'Guest'), t: raw.t || Date.now(), hidden: !!raw.hidden,
    });
    if (raw.text != null) it.text = maskProfanity(raw.text);
    if (raw.url) it.url = raw.url;
    this.items.set(it.id, it);
    const list = it.type === 'photo' ? this.photos : this.messages;
    if (it.hidden) {
      if (wasVisible) {
        const i = list.indexOf(it);
        if (i >= 0) list.splice(i, 1);
        this._emit('hide', it);
      }
      return;
    }
    if (!wasVisible) {
      // keep oldest-first by time (an unhidden item goes back where it was)
      let i = list.length;
      while (i > 0 && list[i - 1].t > it.t) i--;
      list.splice(i, 0, it);
      if (it.type === 'photo') this._loadImg(it, true);
      else this._emit('item', it);
    }
  }

  _loadImg(it, announce) {
    if (it.img || it._loading || !it.url) { if (announce && it.img) this._emit('item', it); return; }
    it._loading = true;
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => {
      it._loading = false;
      if (it.hidden || !this.items.has(it.id)) return;
      it.img = im;
      this._decoded.push(it);
      // bound memory: only the newest MAX_DECODED photos keep their decoded image
      while (this._decoded.length > MAX_DECODED) {
        const old = this._decoded.shift();
        if (old !== it) old.img = null;
      }
      if (announce) this._emit('item', it);
    };
    im.onerror = () => { it._loading = false; };
    im.src = it.url;
  }

  // Re-load a photo whose image was dropped to save memory (e.g. a slideshow going back in time).
  ensureImg(it) { if (it && it.type === 'photo' && !it.img) this._loadImg(it, false); return it && it.img; }

  // Inject test items without a bridge.
  mock(items) {
    for (const m of [].concat(items || [])) {
      const id = m.id || 'mock' + (-this._mockSeq);
      this._mockSeq--;
      const raw = { seq: this._mockSeq, id, type: m.type || (m.url || m.img ? 'photo' : 'message'), name: m.name || 'Guest', text: m.text, url: m.url, t: m.t || Date.now(), hidden: !!m.hidden };
      if (m.img && !m.url) {
        // an <img>/<canvas> given directly
        const it = { ...raw, name: maskProfanity(raw.name), img: m.img };
        this.items.set(id, it);
        if (!it.hidden) { this.photos.push(it); this._emit('item', it); }
        continue;
      }
      this._ingest(raw);
    }
  }

  qr(text) {
    text = String(text || '');
    let c = this._qr.get(text);
    if (!c) {
      try { c = qrCanvas(text, { scale: 8, margin: 4, dark: '#0b0f1a', light: '#ffffff', ecl: 'M' }); } catch (e) { return null; }
      this._qr.set(text, c);
    }
    return c;
  }
}

// Used only when the app has no remoteCommand(cmd, arg) of its own.
function fallbackCommand(app, cmd, arg) {
  if (!app) return;
  const n = app.sceneList ? app.sceneList.length : 0;
  switch (cmd) {
    case 'scene': if (n && Number.isFinite(+arg)) app.setScene(((+arg % n) + n) % n); break;
    case 'next': if (n) app.setScene(app.sceneIndex + 1); break;
    case 'prev': if (n) app.setScene(app.sceneIndex - 1); break;
    case 'music': if (app.toggleMusic) app.toggleMusic(); break;
    case 'autopilot': if (app.toggleAutopilot) app.toggleAutopilot(); break;
    case 'sound': if (app.toggleSound) app.toggleSound(); break;
    case 'welcome': if (app.toggleWelcome) app.toggleWelcome(); break;
    case 'reset': if (app.scene && app.scene.reset) app.scene.reset(); break;
    default: break;
  }
}

export default Net;
