// Party network: guest messages/photos from phones and the host's phone remote, through the internet.
//
// Phones open small pages on GitHub Pages (docs/guest.html, docs/remote.html in this repo) and talk to
// the table through ntfy.sh, a free public publish/subscribe relay (no account, no setup):
//   ci-<room>            guests publish here: {type:'msg', name, text} or a photo attachment {type:'photo', name}
//   ci-<room>-<hostKey>  the phone remote: {type:'cmd', cmd, arg}, {type:'hide', id, hidden}, {type:'hello'};
//                        the table publishes {type:'state', ...} here while the remote is in use
// The room and host key are random, made once and saved in the config (config.partyRoom / partyHostKey).
// Anyone with the guest link can post; only the remote link (it carries the host key) can control the table.
// With no internet the table just shows "guest wall paused" and keeps retrying quietly.
//
//   const net = new Net(app)   // also sets app.net
//   net.update(dt)             // every frame; never throws
//   net.available              // true while connected to the relay (ntfy.sh)
//   net.guestUrl, net.remoteUrl// links for the QR codes (remoteUrl is for the host only)
//   net.lanUrl                 // the phone pages' base URL (lanUrl + 'manual.html' is the bomb manual)
//   net.messages, net.photos   // visible feed items, oldest first:
//                              //   { id, type: 'message'|'photo', name, text?, url?, t, hidden, img? }
//                              //   photos get .img (a loaded <img>) once ready; only the ~60 newest keep it
//   net.on('item', fn)         // a new visible item (photos: once the image has loaded)
//   net.on('hide', fn)         // an item was hidden by the host
//   net.on('cmd', fn)          // a command from the phone remote ({ cmd, arg }), after app.remoteCommand ran
//   net.qr(text)               // canvas with a QR code (white quiet zone, dark modules), cached
//   net.mock(items)            // inject test items: [{ type, name, text } | { type:'photo', name, url | img }]
//   net.mask(text)             // the profanity mask
//   net.quota                  // { remaining, limit } ntfy messages left today for this internet connection
//   net.newRoom()              // fresh links (old QR codes stop working), clears the wall
//
// Remote commands are delivered to app.remoteCommand(cmd, arg) when it exists (a small built-in fallback
// handles the basics otherwise). The state sent to the remote comes from app.remoteState() merged over
// a default { scene, title, scenes, music, autopilot, ... }.
//
// Privacy: posts travel through ntfy.sh's public servers, protected only by the unguessable room id; ntfy
// keeps messages 12 h and photos 3 h. The table keeps its own copy (localStorage + IndexedDB).

import { qrCanvas } from './lib/qrcode.js';

export const NTFY = 'https://ntfy.sh';

// True in a hosted preview (like the Claude artifact demo), whose sandbox blocks outside connections:
// phones only work in the real app (start.bat on the laptop serves it from localhost).
export const PREVIEW = typeof location !== 'undefined' && !/^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(location.hostname) && !/(github\.io|azurestaticapps\.net)$/.test(location.hostname);
export const PHONE_BASE = 'https://nikitapage10.github.io/Counter-Intelligence/';

const HISTORY = '12h';            // ntfy.sh keeps messages 12 h
const MAX_DECODED = 60;
const KEEP_MESSAGES = 1500;
const KEEP_PHOTOS = 600;
const STALL_MS = 130000;          // ntfy sends a keepalive about every 45 s
const REMOTE_ACTIVE_MS = 20 * 60 * 1000;
const STATE_GAP_MS = 2500;
const QUOTA_EVERY_MS = 10 * 60 * 1000;
const MAX_PHOTO_BYTES = 2.5 * 1024 * 1024;
const ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789'; // 5 bits a character, no look-alikes

// Keep in sync with docs/guest.html (which shows guests what the table will show)
const BAD = /\b(f+u+c+k\w*|f+u+k+\w*|f+c+k+\w*|motherf\w*|sh+i+t+\w*|bullshit\w*|bitch\w*|cunt\w*|c+o+c+k+s*u+c+k\w*|cocks?|dicks?|dickhead\w*|pussy|pussies|ass+hole\w*|arse+hole\w*|bastard\w*|slut\w*|whore\w*|fag+s?|fag+ot\w*|nigg\w*|retard\w*|twat\w*|wank\w*|douche\w*|jackass\w*|tits?|titties|boob\w*|porn\w*|rape\w*|kys)\b/gi;
export function maskProfanity(s) {
  return String(s == null ? '' : s).replace(BAD, (w) => w[0] + '*'.repeat(w.length - 1));
}

export function randomId(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  let s = '';
  for (let i = 0; i < n; i++) s += ID_CHARS[b[i] & 31];
  return s;
}

// Whitespace squashed, control characters dropped, cut to max without splitting an emoji.
function clean(s, max) {
  let r = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (r.length > max) {
    let cut = max;
    const c = r.charCodeAt(cut - 1);
    if (c >= 0xd800 && c <= 0xdbff) cut--;
    r = r.slice(0, cut).trim();
  }
  return r;
}

// ---- IndexedDB photo cache (photos outlive ntfy's 3 h attachment expiry and page reloads)
const DB_NAME = 'counter-intelligence-party';
let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { try { req.result.createObjectStore('photos'); } catch (e) { /* exists */ } };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  return dbPromise;
}
async function idb(mode, fn) {
  const d = await db();
  if (!d) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = d.transaction('photos', mode);
      const req = fn(tx.objectStore('photos'));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = tx.onabort = () => resolve(undefined);
    } catch (e) { resolve(undefined); }
  });
}
const idbGet = (key) => idb('readonly', (s) => s.get(key));
const idbPut = (key, val) => idb('readwrite', (s) => s.put(val, key));

export class Net {
  constructor(app) {
    this.app = app;
    if (app) app.net = this;
    const c = (app && app.config) || {};
    this.available = false;
    this.messages = [];
    this.photos = [];
    this.items = new Map(); // id -> item (visible or hidden)
    this.hidden = new Set();
    this.quota = null;
    this._handlers = {};
    this._qr = new Map();
    this._decoded = [];
    this._seenHost = new Set();
    this._mockSeq = 0;
    this._lastServerT = 0;   // newest ntfy message time seen (s), to resume after a reconnect
    this._offset = 0;        // local clock - ntfy clock (ms)
    this._liveFrom = 0;      // ntfy time (s) from which remote commands are live (not history)
    this._remoteSeen = 0;
    this._stateAt = 0;
    this._stateSig = '';
    this._quotaAt = 0;
    this._conn = null;
    this._nextConnect = 0;
    this._fails = 0;
    this._dl = [];           // photo download queue
    this._dlBusy = 0;
    this.server = String(c.ntfyServer || NTFY).replace(/\/+$/, '');
    this.base = String(c.phoneBase || PHONE_BASE).replace(/\/*$/, '/');
    this.enabled = c.partyNet !== false && typeof fetch === 'function' && typeof crypto !== 'undefined' &&
      typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
    try { this._ensureRoom(); } catch (e) { this.enabled = false; }
    this._loadCache();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => { this._nextConnect = 0; });
      window.addEventListener('offline', () => { this.available = false; this._drop(); this._nextConnect = Date.now() + 5000; });
    }
  }

  // ---- room and links
  _ensureRoom() {
    const c = (this.app && this.app.config) || {};
    let changed = false;
    if (!/^[a-z0-9]{16,40}$/.test(c.partyRoom || '')) { c.partyRoom = randomId(20); changed = true; }
    if (!/^[a-z0-9]{12,40}$/.test(c.partyHostKey || '')) { c.partyHostKey = randomId(16); changed = true; }
    this.room = c.partyRoom;
    this.hostKey = c.partyHostKey;
    if (changed && this.app && this.app.saveConfig) this.app.saveConfig();
  }

  get guestTopic() { return 'ci-' + this.room; }
  get hostTopic() { return 'ci-' + this.room + '-' + this.hostKey; }
  get guestUrl() { return this.base + 'guest.html#' + this.room; }
  get remoteUrl() { return this.base + 'remote.html#' + this.room + '.' + this.hostKey; }
  get lanUrl() { return this.base; } // compatibility: lanUrl + 'manual.html' etc.
  get pin() { return null; }         // compatibility: the remote link carries the key, no PIN

  // New links: old QR codes stop working and the wall starts empty.
  newRoom() {
    const c = (this.app && this.app.config) || {};
    c.partyRoom = randomId(20);
    c.partyHostKey = randomId(16);
    if (this.app && this.app.saveConfig) this.app.saveConfig(true);
    this._ensureRoom();
    this._drop();
    for (const it of this.items.values()) it.img = null;
    this.items.clear(); this.hidden.clear(); this._seenHost.clear();
    this.messages.length = 0; this.photos.length = 0; this._decoded.length = 0; this._dl.length = 0;
    this._lastServerT = 0;
    this._loadCache();
    this._nextConnect = 0;
  }

  // Clear the photo wall: hides every photo and note received so far (same QR code keeps working;
  // anything sent after this still shows up). Undo with unhideAll().
  clearWall() {
    const n = this.photos.length + this.messages.length;
    for (const id of [...this.items.keys()]) this._setHidden(id, true);
    this._emit('cleared', n);
    return n;
  }

  unhideAll() {
    for (const id of [...this.hidden]) this._setHidden(id, false);
  }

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
    if (!this.enabled) return;
    const now = Date.now();
    if (!this._conn) {
      if (now >= this._nextConnect) this._connect();
      return;
    }
    if (now - this._lastData > STALL_MS) { this._drop(); this._nextConnect = now + 1000; return; } // silent stall
    if (!this.available) return;
    if (now - this._remoteSeen < REMOTE_ACTIVE_MS && now - this._stateAt > STATE_GAP_MS) this._publishState(now);
    if (now - this._quotaAt > QUOTA_EVERY_MS) { this._quotaAt = now; this._fetchQuota(); }
  }

  // ---- the subscription: one long-lived JSON stream for the guest and host topics
  _connect() {
    if (typeof AbortController === 'undefined') { this.enabled = false; return; }
    const ctl = new AbortController();
    const conn = { ctl, opened: 0 };
    this._conn = conn;
    this._lastData = Date.now();
    const since = this._lastServerT ? String(Math.max(0, this._lastServerT - 30)) : HISTORY;
    const url = `${this.server}/${this.guestTopic},${this.hostTopic}/json?since=${since}`;
    fetch(url, { signal: ctl.signal, cache: 'no-store', credentials: 'omit' }).then(async (res) => {
      if (!res.ok) { conn.status = res.status; throw new Error('HTTP ' + res.status); }
      if (!res.body || !res.body.getReader) throw new Error('no stream');
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done || this._conn !== conn) break;
        this._lastData = Date.now();
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (line.trim()) this._onLine(line, conn);
        }
        if (buf.length > 1 << 20) buf = ''; // garbage protection
      }
    }).catch(() => { /* handled below */ }).then(() => {
      if (this._conn !== conn) return; // dropped on purpose
      this._conn = null;
      const lasted = conn.opened ? Date.now() - conn.opened : 0;
      if (lasted > 20000) { this._fails = 0; this._nextConnect = Date.now() + 1500; return; } // normal re-open
      this.available = false;
      this._fails++;
      let wait = Math.min(60000, 4000 * Math.pow(2, Math.min(this._fails - 1, 4)));
      if (conn.status === 429) wait = 120000;
      this._nextConnect = Date.now() + wait;
    });
  }

  _drop() {
    const c = this._conn;
    this._conn = null;
    if (c) try { c.ctl.abort(); } catch (e) { /* ignore */ }
  }

  _onLine(line, conn) {
    let ev;
    try { ev = JSON.parse(line); } catch (e) { return; }
    if (!ev || typeof ev !== 'object') return;
    if (ev.event === 'open') {
      conn.opened = Date.now();
      if (typeof ev.time === 'number') {
        this._offset = Date.now() - ev.time * 1000;
        if (!this._liveFrom) this._liveFrom = ev.time - 2;
      }
      if (!this._liveFrom) this._liveFrom = Math.floor(Date.now() / 1000) - 2;
      this.available = true;
      this._fails = 0;
      return;
    }
    if (ev.event !== 'message' || !ev.id) return;
    if (typeof ev.time === 'number' && ev.time > this._lastServerT) { this._lastServerT = ev.time; this._saveSoon(); }
    if (ev.topic === this.guestTopic) this._guestEvent(ev);
    else if (ev.topic === this.hostTopic) this._hostEvent(ev);
  }

  _localT(ev) { return typeof ev.time === 'number' ? Math.round(ev.time * 1000 + this._offset) : Date.now(); }

  _guestEvent(ev) {
    if (this.items.has(ev.id)) return;
    let p = null;
    try { p = JSON.parse(ev.message); } catch (e) { p = null; }
    if (p && typeof p !== 'object') p = null;
    const att = ev.attachment;
    const name = clean(p && p.name, 24) || 'Guest';
    if (att && /^image\//.test(att.type || '') && typeof att.url === 'string' && att.url.startsWith(this.server + '/file/')) {
      if (att.size > MAX_PHOTO_BYTES) return;
      const caption = clean(p && p.text, 100); // optional caption written on the polaroid
      this._ingest({ id: ev.id, type: 'photo', name, ...(caption ? { text: caption } : {}), url: att.url, expires: (att.expires || 0) * 1000, t: this._localT(ev) });
      return;
    }
    if (att) return; // some other file
    const text = clean(p ? p.text : ev.message, 140);
    if (!text || (p && p.type && p.type !== 'msg')) return;
    this._ingest({ id: ev.id, type: 'message', name, text, t: this._localT(ev) });
  }

  _hostEvent(ev) {
    if (this._seenHost.has(ev.id)) return;
    this._seenHost.add(ev.id);
    let p = null;
    try { p = JSON.parse(ev.message); } catch (e) { return; }
    if (!p || typeof p !== 'object') return;
    const live = typeof ev.time === 'number' && this._liveFrom && ev.time >= this._liveFrom;
    if (p.type === 'hide' && typeof p.id === 'string') { this._setHidden(p.id, p.hidden !== false); return; }
    if (!live) return; // old commands from before this page loaded are history, not orders
    if (p.type === 'hello') { this._remoteSeen = Date.now(); this._stateSig = ''; this._stateAt = 0; return; }
    if (p.type === 'cmd' && typeof p.cmd === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(p.cmd)) {
      this._remoteSeen = Date.now();
      this._command(p.cmd, p.arg === undefined ? null : p.arg);
      this._stateAt = Date.now() - STATE_GAP_MS + 900; // answer soon with the new state
    }
  }

  _command(cmd, arg) {
    const app = this.app;
    try {
      if (app && typeof app.remoteCommand === 'function') app.remoteCommand(cmd, arg);
      else fallbackCommand(app, cmd, arg);
    } catch (e) { /* ignore */ }
    this._emit('cmd', { cmd, arg });
  }

  // ---- publishing (plain-text POST: a "simple" CORS request, no preflight)
  _publish(topic, obj) {
    let body;
    try { body = JSON.stringify(obj); } catch (e) { return Promise.resolve(false); }
    return fetch(`${this.server}/${topic}`, { method: 'POST', body, cache: 'no-store', credentials: 'omit' })
      .then((r) => r.ok, () => false);
  }

  _publishState(now) {
    let st;
    try { st = this._state(); } catch (e) { return; }
    const sig = JSON.stringify(st);
    if (sig === this._stateSig) return;
    if (sig.length > 3800) { // ntfy turns messages over 4 KB into attachments: drop the titles
      st.scenes = (st.scenes || []).map((s) => [s[0], '', s[2]]);
    }
    this._stateSig = sig;
    this._stateAt = now;
    this._publish(this.hostTopic, { type: 'state', t: Date.now(), ...st });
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
        scenes: list.map((C) => [C.id, C.title, C.kind === 'game' ? 1 : 0]), // compact: ntfy messages are <= 4 KB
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
    if (typeof base.status === 'string' && /fps$/.test(base.status)) delete base.status; // changes every second
    if (this.quota) base.quota = this.quota;
    return base;
  }

  async _fetchQuota() {
    try {
      const r = await fetch(`${this.server}/v1/account`, { cache: 'no-store', credentials: 'omit' });
      if (!r.ok) return;
      const d = await r.json();
      const lim = d && d.limits, st = d && d.stats;
      if (lim && st && typeof st.messages_remaining === 'number') this.quota = { remaining: st.messages_remaining, limit: lim.messages };
    } catch (e) { /* not important */ }
  }

  // ---- feed items
  _ingest(raw, fromCache) {
    if (!raw || !raw.id) return;
    let it = this.items.get(raw.id);
    if (it) return;
    it = {
      id: raw.id, type: raw.type === 'photo' ? 'photo' : 'message',
      name: maskProfanity(raw.name || 'Guest'), t: raw.t || Date.now(), hidden: this.hidden.has(raw.id) || !!raw.hidden,
      _raw: raw,
    };
    if (raw.text != null) it.text = maskProfanity(raw.text);
    if (raw.url) it.url = raw.url;
    if (raw.expires) it.expires = raw.expires;
    this.items.set(it.id, it);
    if (!fromCache) this._saveSoon();
    if (it.hidden) return;
    this._show(it);
  }

  _show(it) {
    const list = it.type === 'photo' ? this.photos : this.messages;
    if (list.includes(it)) return;
    let i = list.length;
    while (i > 0 && list[i - 1].t > it.t) i--; // oldest first by time
    list.splice(i, 0, it);
    const max = it.type === 'photo' ? KEEP_PHOTOS : KEEP_MESSAGES;
    while (list.length > max) { const old = list.shift(); this.items.delete(old.id); old.img = null; }
    if (it.type === 'photo') this._loadImg(it, true);
    else this._emit('item', it);
  }

  _setHidden(id, hidden) {
    if (hidden) this.hidden.add(id); else this.hidden.delete(id);
    this._saveSoon();
    const it = this.items.get(id);
    if (!it || it.hidden === hidden) return;
    it.hidden = hidden;
    if (hidden) {
      const list = it.type === 'photo' ? this.photos : this.messages;
      const i = list.indexOf(it);
      if (i >= 0) list.splice(i, 1);
      this._emit('hide', it);
    } else {
      this._show(it);
    }
  }

  // Photos: IndexedDB copy first, else download the ntfy attachment (and keep a copy), 2 at a time.
  _loadImg(it, announce) {
    if (it.img) { if (announce) this._emit('item', it); return; }
    if (it._loading || it.gone) return;
    it._loading = true;
    it._announce = it._announce || announce;
    this._dl.push(it);
    this._pump();
  }

  _pump() {
    while (this._dlBusy < 2 && this._dl.length) {
      const it = this._dl.shift();
      this._dlBusy++;
      this._fetchPhoto(it).catch(() => null).then((blob) => {
        this._dlBusy--;
        this._showBlob(it, blob);
        this._pump();
      });
    }
  }

  async _fetchPhoto(it) {
    if (it._src) return null; // mock / direct URL
    const key = this.room + '/' + it.id;
    const cached = await idbGet(key);
    if (cached && cached.blob) return cached.blob;
    if (!it.url) return null;
    if (it.expires && Date.now() > it.expires + 60000) return null;
    const r = await fetch(it.url, { cache: 'force-cache', credentials: 'omit' });
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!/^image\//.test(blob.type || 'image/jpeg') || blob.size > MAX_PHOTO_BYTES) return null;
    idbPut(key, { blob, t: it.t, room: this.room });
    return blob;
  }

  _showBlob(it, blob) {
    const src = blob ? URL.createObjectURL(blob) : it._src;
    if (!src) { it._loading = false; this._gone(it); return; }
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => {
      it._loading = false;
      if (blob) URL.revokeObjectURL(src);
      if (it.hidden || !this.items.has(it.id)) return;
      it.img = im;
      this._decoded.push(it);
      // bound memory: only the newest MAX_DECODED photos keep their decoded image
      while (this._decoded.length > MAX_DECODED) {
        const old = this._decoded.shift();
        if (old !== it) old.img = null;
      }
      if (it._announce) { it._announce = false; this._emit('item', it); }
    };
    im.onerror = () => { it._loading = false; if (blob) URL.revokeObjectURL(src); this._gone(it); };
    im.src = src;
  }

  // A photo we can't get any more (ntfy's copy expired before the table saw it): take it off the list.
  _gone(it) {
    it.gone = true;
    const i = this.photos.indexOf(it);
    if (i >= 0) this.photos.splice(i, 1);
  }

  // Re-load a photo whose image was dropped to save memory (e.g. a slideshow going back in time).
  ensureImg(it) { if (it && it.type === 'photo' && !it.img) this._loadImg(it, false); return it && it.img; }

  // ---- table-side cache: messages + hidden ids in localStorage (photos are in IndexedDB)
  get _cacheKey() { return 'ci-party-' + this.room; }

  _loadCache() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(this._cacheKey) || 'null'); } catch (e) { d = null; }
    if (!d || typeof d !== 'object') return;
    if (Array.isArray(d.hidden)) for (const id of d.hidden) if (typeof id === 'string') this.hidden.add(id);
    if (typeof d.lastT === 'number') this._lastServerT = d.lastT;
    if (Array.isArray(d.items)) for (const raw of d.items) if (raw && typeof raw.id === 'string') this._ingest(raw, true);
  }

  _saveSoon() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => { this._saveTimer = 0; this._save(); }, 1500);
  }

  _save() {
    const items = [];
    for (const it of this.items.values()) if (it._raw && !it._mock && !it.gone) items.push(it._raw);
    items.sort((a, b) => a.t - b.t);
    const d = { v: 1, lastT: this._lastServerT, hidden: [...this.hidden].slice(-2000), items };
    try { localStorage.setItem(this._cacheKey, JSON.stringify(d)); } catch (e) { /* storage full: ntfy still has 12 h */ }
  }

  // Inject test items without the internet.
  mock(items) {
    for (const m of [].concat(items || [])) {
      const id = m.id || 'mock' + (++this._mockSeq);
      const type = m.type || (m.url || m.img ? 'photo' : 'message');
      const raw = { id, type, name: m.name || 'Guest', text: m.text, t: m.t || Date.now(), hidden: !!m.hidden };
      if (type === 'photo' && m.img) {
        const it = { ...raw, name: maskProfanity(raw.name), img: m.img, _mock: true };
        this.items.set(id, it);
        if (!it.hidden) { this.photos.push(it); this._emit('item', it); }
        continue;
      }
      this._ingest(raw, true);
      const it = this.items.get(id);
      if (it) {
        it._mock = true;
        if (type === 'photo' && m.url && !it.img) { it._src = m.url; it.url = m.url; this._loadImg(it, true); }
      }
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
    case 'scene': {
      const i = Number.isFinite(+arg) ? +arg : app.sceneList.findIndex((S) => S.id === arg);
      if (n && i >= 0) app.setScene(i % n);
      break;
    }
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
