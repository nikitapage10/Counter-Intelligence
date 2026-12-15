#!/usr/bin/env node
// Mock of the Windows bridge (bridge/Bridge.cs) for testing on any OS: serves web/ and the same
// HTTP API (guest messages/photos, feed, moderation, phone remote). No Kinect, no /ws.
//
//   node tools/mock-bridge.js [port=8080] [--pin 1234] [--data <dir>] [--bind 0.0.0.0]
//
// "Local" = a request from 127.0.0.1 / ::1. To test as a phone, connect through another address
// of this machine (e.g. http://<lan-ip>:<port>/guest.html); those requests count as LAN guests.
// party-data defaults to ../party-data next to web/ (same as the bridge).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const port = parseInt(args.find((a) => /^\d+$/.test(a)) || '8080', 10);
const WEB = path.resolve(__dirname, '..', 'web');
const PARTY = path.resolve(opt('--data', path.join(__dirname, '..', 'party-data')));
const PHOTOS = path.join(PARTY, 'photos');
const BIND = opt('--bind', '0.0.0.0');
const PIN = opt('--pin', String(crypto.randomInt(0, 10000)).padStart(4, '0'));

const LIMITS = { json: 64 * 1024, state: 512 * 1024, config: 32 * 1024 * 1024, photo: 5 * 1024 * 1024, name: 24, text: 140, msgEvery: 10, photoEvery: 20, feedMax: 3000, photosMax: 800, cmdsMax: 50 };

// Keep in sync with Bridge.cs and web/js/net.js
const BAD = /\b(f+u+c+k\w*|f+u+k+\w*|f+c+k+\w*|motherf\w*|sh+i+t+\w*|bullshit\w*|bitch\w*|cunt\w*|c+o+c+k+s*u+c+k\w*|cocks?|dicks?|dickhead\w*|pussy|pussies|ass+hole\w*|arse+hole\w*|bastard\w*|slut\w*|whore\w*|fag+s?|fag+ot\w*|nigg\w*|retard\w*|twat\w*|wank\w*|douche\w*|jackass\w*|tits?|titties|boob\w*|porn\w*|rape\w*|kys)\b/gi;
const mask = (s) => String(s || '').replace(BAD, (w) => w[0] + '*'.repeat(w.length - 1));

const feed = [];
let seq = 0;
const lastMsg = new Map(), lastPhoto = new Map(), badPins = new Map(), lockedUntil = new Map();
let cmds = [];
let state = null, stateAt = 0;
let config = '{}';

fs.mkdirSync(PHOTOS, { recursive: true });
const FEED_FILE = path.join(PARTY, 'feed.json');
try {
  const d = JSON.parse(fs.readFileSync(FEED_FILE, 'utf8'));
  seq = d.seq || 0;
  for (const it of d.items || []) if (it && it.id) { feed.push(it); seq = Math.max(seq, it.seq || 0); }
  feed.sort((a, b) => a.seq - b.seq);
} catch (e) { /* no feed yet */ }

function saveFeed() {
  const tmp = FEED_FILE + '.tmp';
  fs.writeFileSync(tmp, '{"seq":' + seq + ',"items":[\n' + feed.map((i) => JSON.stringify(i)).join(',\n') + '\n]}\n');
  fs.renameSync(tmp, FEED_FILE);
}

function lanUrls() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/virtual|vmware|vbox|docker|veth|br-|wsl|tailscale|zerotier/i.test(name)) continue;
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      out.push(`http://${a.address}:${port}/`);
    }
  }
  return out;
}

const remoteIp = (req) => (req.socket.remoteAddress || '?').replace(/^::ffff:/, '');
const isLocal = (req) => { const a = remoteIp(req); return a === '::1' || a.startsWith('127.'); };

function isHost(req, url) {
  if (isLocal(req)) return true;
  const given = req.headers['x-pin'] || url.searchParams.get('pin');
  if (!given) return false;
  const ip = remoteIp(req);
  if ((lockedUntil.get(ip) || 0) > Date.now()) return false;
  if (String(given).trim() === PIN) { badPins.delete(ip); return true; }
  const n = (badPins.get(ip) || 0) + 1;
  badPins.set(ip, n);
  if (n >= 5) { badPins.delete(ip); lockedUntil.set(ip, Date.now() + 60000); console.log(`remote: too many wrong PINs from ${ip} - locked for 60 s`); }
  return false;
}

function send(res, status, body, type = 'application/json', extra = {}) {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'no-store', ...extra });
  res.end(data);
}
const ok = (res) => send(res, 200, { ok: true });
const fail = (res, status, error, extra) => send(res, status, { ok: false, error, ...extra });

function readBody(req, max) {
  return new Promise((resolve) => {
    if (parseInt(req.headers['content-length'] || '0', 10) > max) { req.resume(); return resolve(null); }
    const chunks = []; let n = 0, over = false;
    req.on('data', (c) => { if (over) return; n += c.length; if (n > max) { over = true; chunks.length = 0; } else chunks.push(c); });
    req.on('end', () => resolve(over ? null : Buffer.concat(chunks)));
    req.on('error', () => resolve(null));
  });
}
async function readJson(req, max = LIMITS.json) {
  const b = await readBody(req, max);
  if (!b) return null;
  try { const v = JSON.parse(b.toString('utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { return null; }
}

function clean(s, max) {
  let r = String(s == null ? '' : s).replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
  if (r.length > max) { let cut = max; const c = r.charCodeAt(cut); if (c >= 0xdc00 && c <= 0xdfff) cut--; r = r.slice(0, cut).trimEnd(); }
  return r;
}
const cleanName = (s) => mask(clean(s, LIMITS.name)) || 'Guest';
const waitLeft = (map, ip, every) => { const t = map.get(ip); if (!t) return 0; const left = every - (Date.now() - t) / 1000; return left > 0 ? Math.ceil(left) : 0; };
const rateLimited = (res, wait) => fail(res, 429, `Easy, elf! Try again in ${wait} s`, { wait });
const randomId = (p) => p + crypto.randomBytes(8).toString('hex');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };

function serveFrom(req, res, root, rel) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  const full = path.resolve(root, rel);
  if (!full.startsWith(root + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return send(res, 404, 'Not found', 'text/plain');
  const data = fs.readFileSync(full);
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(req.method === 'HEAD' ? undefined : data);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  let p;
  try { p = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, 'Bad path', 'text/plain'); }
  const m = req.method;

  if (p === '/ws') return send(res, isHost(req, url) ? 501 : 403, 'The mock bridge has no Kinect stream', 'text/plain');

  if (p.startsWith('/api/')) {
    if (p === '/api/status') {
      const s = { type: 'status', version: 'mock', kinectCompiled: false, kinect: false };
      if (isHost(req, url)) Object.assign(s, { lan: true, lanUrls: lanUrls(), pin: PIN });
      return send(res, 200, s);
    }
    const ip = remoteIp(req);
    if (p === '/api/guest/message' && m === 'POST') {
      const d = await readJson(req);
      if (!d) return fail(res, 400, "Couldn't read that message");
      const text = clean(d.text, LIMITS.text);
      if (!text) return fail(res, 400, 'Write something first');
      const host = isHost(req, url);
      const wait = host ? 0 : waitLeft(lastMsg, ip, LIMITS.msgEvery);
      if (wait) return rateLimited(res, wait);
      if (feed.length >= LIMITS.feedMax) return fail(res, 507, 'The message wall is full');
      lastMsg.set(ip, Date.now());
      const it = { seq: ++seq, id: randomId('m'), type: 'message', name: cleanName(d.name), text: mask(text), t: Date.now(), hidden: false };
      feed.push(it); saveFeed();
      console.log(`guest message from ${it.name} (${ip})`);
      return ok(res);
    }
    if (p === '/api/guest/photo' && m === 'POST') {
      const host = isHost(req, url);
      const wait = host ? 0 : waitLeft(lastPhoto, ip, LIMITS.photoEvery);
      if (wait) { req.resume(); return rateLimited(res, wait); }
      if (feed.filter((i) => i.type === 'photo').length >= LIMITS.photosMax) { req.resume(); return fail(res, 507, 'The photo wall is full'); }
      lastPhoto.set(ip, Date.now());
      const type = String(req.headers['content-type'] || '').toLowerCase();
      const bad = (status, msg) => { lastPhoto.delete(ip); fail(res, status, msg); };
      if (!type.startsWith('image/jpeg') && !type.startsWith('image/jpg')) { req.resume(); return bad(415, 'Please send a JPEG photo'); }
      const data = await readBody(req, LIMITS.photo);
      if (!data) return bad(413, 'That photo is too big (5 MB max)');
      if (data.length < 100 || data[0] !== 0xff || data[1] !== 0xd8) return bad(415, "That doesn't look like a JPEG photo");
      let name = req.headers['x-name'] || '';
      try { name = decodeURIComponent(name); } catch (e) { /* keep raw */ }
      const id = randomId('p');
      const file = path.join(PHOTOS, id + '.jpg');
      fs.writeFileSync(file + '.tmp', data); fs.renameSync(file + '.tmp', file);
      const it = { seq: ++seq, id, type: 'photo', name: cleanName(name), url: `/party-data/photos/${id}.jpg`, t: Date.now(), hidden: false };
      feed.push(it); saveFeed();
      console.log(`guest photo from ${it.name} (${ip}, ${Math.round(data.length / 1024)} KB)`);
      return ok(res);
    }
    if (p === '/api/remote/poll' || (p === '/api/remote/state' && m === 'POST')) {
      if (!isLocal(req)) { req.resume(); return fail(res, 403, 'This laptop only'); }
      if (p === '/api/remote/poll') { const out = cmds; cmds = []; return send(res, 200, { cmds: out }); }
      const b = await readBody(req, LIMITS.state);
      if (!b) return fail(res, 413, 'Too big');
      let v; try { v = JSON.parse(b.toString('utf8')); } catch (e) { return fail(res, 400, 'Bad JSON'); }
      if (!v || typeof v !== 'object' || Array.isArray(v)) return fail(res, 400, 'Expected an object');
      state = v; stateAt = Date.now();
      return ok(res);
    }
    if (!isHost(req, url)) { req.resume(); return fail(res, 403, 'Wrong PIN'); }
    if (p === '/api/config') {
      if (m === 'GET') return send(res, 200, config);
      if (m === 'PUT' || m === 'POST') { const b = await readBody(req, LIMITS.config); if (!b) return fail(res, 413, 'Too big'); config = b.toString('utf8'); return ok(res); }
    }
    if (p === '/api/guest/feed' && m === 'GET') {
      const since = parseInt(url.searchParams.get('since') || '0', 10) || 0;
      return send(res, 200, { seq, items: feed.filter((i) => i.seq > since) });
    }
    if (p === '/api/host/hide' && m === 'POST') {
      const d = await readJson(req);
      if (!d) return fail(res, 400, 'Bad JSON');
      const it = feed.find((i) => i.id === d.id);
      if (!it) return fail(res, 404, 'Not found');
      it.hidden = d.hidden !== false;
      it.seq = ++seq;
      feed.sort((a, b) => a.seq - b.seq); saveFeed();
      return ok(res);
    }
    if (p === '/api/remote/cmd' && m === 'POST') {
      const d = await readJson(req);
      if (!d || typeof d.cmd !== 'string' || d.cmd.length > 32 || !/^[a-zA-Z0-9_-]+$/.test(d.cmd)) return fail(res, 400, 'Bad command');
      cmds.push({ cmd: d.cmd, arg: d.arg === undefined ? null : d.arg });
      if (cmds.length > LIMITS.cmdsMax) cmds.shift();
      return ok(res);
    }
    if (p === '/api/remote/state' && m === 'GET') return send(res, 200, { ok: true, age: state ? Date.now() - stateAt : -1, state });
    req.resume();
    return send(res, 404, 'Not found', 'text/plain');
  }

  if (p.startsWith('/party-data/')) {
    const rel = p.slice('/party-data/'.length);
    if (!/^photos\/[A-Za-z0-9_-]+\.jpg$/.test(rel) && !isHost(req, url)) return fail(res, 403, 'Host only');
    return serveFrom(req, res, PARTY, rel);
  }
  if ((p === '/' || p === '/index.html') && !isLocal(req) && !req.headers['x-pin']) {
    res.writeHead(302, { Location: '/guest.html' });
    return res.end();
  }
  return serveFrom(req, res, WEB, p === '/guest' || p === '/remote' ? p.slice(1) + '.html' : p.slice(1));
}

http.createServer((req, res) => {
  handle(req, res).catch((e) => { console.error('request error:', e.message); try { send(res, 500, 'error', 'text/plain'); } catch (e2) { /* closed */ } });
}).listen(port, BIND, () => {
  console.log(`Counter Intelligence MOCK bridge on http://localhost:${port}/  (party data: ${PARTY})`);
  for (const u of lanUrls()) console.log(`  phones    : ${u}guest.html  ·  ${u}remote.html`);
  console.log(`  remote PIN: ${PIN}`);
});
