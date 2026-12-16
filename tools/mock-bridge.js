#!/usr/bin/env node
// Mock of the Windows bridge (bridge/Bridge.cs) for testing on any OS: serves web/ plus
// /api/status and /api/config (kept in memory). No Kinect, no /ws.
// Phones don't use the bridge any more (they go through ntfy.sh, see web/js/net.js).
//
//   node tools/mock-bridge.js [port=8080]
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const port = parseInt(process.argv.slice(2).find((a) => /^\d+$/.test(a)) || '8080', 10);
const WEB = path.resolve(__dirname, '..', 'web');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2', '.woff': 'font/woff',
};
let config = '{}';

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (p === '/api/status') return send(res, 200, JSON.stringify({ type: 'status', version: 'mock', kinectCompiled: false, kinect: false }));
  if (p === '/api/config') {
    if (req.method === 'GET') return send(res, 200, config);
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { config = body || '{}'; send(res, 200, '{"ok":true}'); });
    return undefined;
  }
  if (p.startsWith('/api/')) return send(res, 404, '{"ok":false,"error":"Not found"}');
  let rel = decodeURIComponent(p).replace(/^\/+/, '');
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(WEB, rel);
  if (!file.startsWith(WEB + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Not found', 'text/plain');
  return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
}).listen(port, '127.0.0.1', () => console.log(`mock bridge: http://localhost:${port}/`));
