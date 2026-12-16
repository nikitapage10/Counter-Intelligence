// Offline check: proves the app runs with no internet.
//   1. Scans web/ for http(s) URLs in code (anything not localhost is reported).
//   2. Opens every scene in headless Chromium with all non-localhost requests blocked and
//      reports any blocked request or page error.
// Usage (from the repo root):  python -m http.server 8765 --directory web   (in another terminal)
//                              node tools/check-offline.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const WEB = path.join(__dirname, '..', 'web');
const BASE = process.env.BASE || 'http://localhost:8765/index.html';
// Optional online extras that degrade gracefully when offline: trivia top-up, and the guest wall /
// phone remote relay (ntfy.sh) + phone pages (GitHub Pages, only used in QR codes). Listed so they're visible.
const OPTIONAL = [/opentdb\.com/, /ntfy\.sh/, /github\.io/];

function scan(dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) scan(p, out);
    else if (/\.(js|html|css)$/.test(f)) {
      const lines = fs.readFileSync(p, 'utf8').split('\n');
      lines.forEach((l, i) => {
        for (const m of l.matchAll(/https?:\/\/[^\s'"`)]+/g)) {
          if (/localhost|127\.0\.0\.1|w3\.org/.test(m[0])) continue;
          if (/^\s*(\/\/|\*)/.test(l)) continue; // comments
          out.push({ file: path.relative(WEB, p), line: i + 1, url: m[0], optional: OPTIONAL.some((r) => r.test(m[0])) });
        }
      });
    }
  }
  return out;
}

(async () => {
  const urls = scan(WEB);
  console.log('Static scan:');
  if (!urls.length) console.log('  no external URLs in code');
  for (const u of urls) console.log(`  ${u.optional ? 'optional' : 'EXTERNAL'}  ${u.file}:${u.line}  ${u.url}`);

  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 982 } });
  const blocked = [], errors = [];
  await p.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (['localhost', '127.0.0.1'].includes(u.hostname) || u.protocol === 'data:' || u.protocol === 'blob:') return r.continue();
    blocked.push(u.href);
    return r.abort('internetdisconnected');
  });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/WebSocket|8080|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await p.addInitScript(() => { localStorage.clear(); localStorage.setItem('counter-intelligence-config', JSON.stringify({ welcomeOn: false, transition: 'off' })); });
  await p.goto(BASE);
  await p.waitForFunction(() => window.app && window.app.party, null, { timeout: 30000 });
  const n = await p.evaluate(() => { window.app.party.welcome = null; window.app.config.transition = 'off'; return window.app.sceneList.length; });
  for (let i = 0; i < n; i++) {
    const id = await p.evaluate((i) => { window.app.setScene(i); return window.app.scene.constructor.id; }, i);
    await p.waitForTimeout(1200);
    process.stdout.write(`\r  scene ${i + 1}/${n} ${id}          `);
  }
  console.log('\nBrowser run with the internet blocked:');
  const hard = blocked.filter((u) => !OPTIONAL.some((r) => r.test(u)));
  console.log(`  blocked requests: ${blocked.length} (${hard.length} not optional)`);
  [...new Set(blocked)].forEach((u) => console.log('   ', u));
  console.log(`  page errors: ${errors.length}`);
  errors.slice(0, 20).forEach((e) => console.log('   ', e));
  await b.close();
  const ok = !hard.length && !errors.length && !urls.some((u) => !u.optional);
  console.log(ok ? 'OFFLINE OK: everything runs from the ZIP.' : 'OFFLINE CHECK FOUND PROBLEMS (see above).');
  process.exit(ok ? 0 : 1);
})();
