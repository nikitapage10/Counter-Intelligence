// Usage: node tools/test-scene.js <module path relative to web/js, e.g. scenes/village.js> <outPrefix>
// Serves web/ (needs `python3 -m http.server 8765` running in web/), opens the app,
// switches to the scene by pressing its number key, simulates some drags, cups and a bounce,
// takes screenshots, and prints any page errors.
const { chromium } = require('playwright');
(async () => {
  const [key, out] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404|WebSocket/.test(m.text())) errs.push('console: ' + m.text()); });
  await p.goto('http://localhost:8765/?test=' + key);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${out}-1.png` });
  await p.mouse.move(400, 360); await p.mouse.down();
  for (let i = 0; i < 40; i++) { await p.mouse.move(400 + i * 12, 360 + Math.sin(i / 5) * 100); await p.waitForTimeout(20); }
  await p.mouse.up();
  await p.mouse.click(640, 360);
  await p.waitForTimeout(300);
  await p.mouse.click(300, 250, { button: 'right' });
  await p.mouse.click(980, 450, { button: 'right' });
  await p.keyboard.press('b');
  await p.waitForTimeout(2000);
  await p.screenshot({ path: `${out}-2.png` });
  console.log(errs.join('\n') || 'no errors');
  await b.close();
})();
