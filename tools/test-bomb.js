// Bomb Defusal solver test: reads the rule tables out of web/manual.html, solves bombs with an
// independent implementation of the manual's written rules (only using what is visible on the
// bomb), and checks the game accepts every answer - directly for hundreds of serials, and through
// injected table touches (both sides) for a few full games.
// Needs `python3 -m http.server 8765` running in web/.   Usage: node tools/test-bomb.js [outDir]
const { chromium } = require('playwright');
const OUT = process.argv[2] || '.';
const BASE = 'http://localhost:8765/';

// ---- the manual's rules, written from the manual's text (tables come from the manual page)
function solver(M) {
  const digits = (serial) => { const d = serial.split('-')[1].replace(/\D/g, ''); return { first: +d[0], last: +d[d.length - 1] }; };
  return {
    wire(v) { // -> wire number (1-based)
      for (let i = 1; i < v.wires.length; i++) if (v.wires[i] === v.wires[i - 1]) return i + 1;
      const total = v.wires.reduce((s, c) => s + M.wireValues[c], 0) + digits(v.serial).last;
      return (total % v.wires.length) + 1;
    },
    keys(v) {
      const col = v.ribbon === 'RED' || v.ribbon === 'GOLD' ? 'warm' : 'cool';
      return v.keypad.slice().sort((a, b) => M.symbols[a][col] - M.symbols[b][col]);
    },
    lights(v, stage) {
      const row = M.lightMap[Math.min(3, v.bells)];
      return v.flashes.slice(0, [2, 3, 4][stage]).map((c) => row[c]);
    },
    dial(v) {
      const { first, last } = digits(v.serial);
      let n = Math.abs(v.reading) + 3 * v.bells;
      n += v.reading < 0 ? first : -last;
      if (v.ribbon === 'SILVER') n += 4;
      while (n > 8) n -= 8;
      while (n < 1) n += 8;
      return n;
    },
  };
}
const SOLVER_SRC = solver.toString();

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let fails = 0;
  const check = (ok, msg) => { if (!ok) { fails++; console.log('FAIL', msg); } };

  // 1. read the manual
  const mp = await b.newPage({ viewport: { width: 390, height: 844 } });
  await mp.goto(BASE + 'manual.html');
  const M = await mp.evaluate(() => {
    const wireValues = {}, symbols = {}, lightMap = [], paths = {};
    document.querySelectorAll('#wire-values td[data-color]').forEach((td) => { wireValues[td.dataset.color] = +td.textContent; });
    document.querySelectorAll('#symbol-values tr[data-symbol]').forEach((tr) => {
      symbols[tr.dataset.symbol] = { warm: +tr.querySelector('.warm').textContent, cool: +tr.querySelector('.cool').textContent };
      paths[tr.dataset.symbol] = tr.querySelector('path').getAttribute('d');
    });
    document.querySelectorAll('#light-map tr[data-bells]').forEach((tr) => {
      const row = {};
      tr.querySelectorAll('td[data-flash]').forEach((td) => { row[td.dataset.flash] = td.textContent.trim(); });
      lightMap[+tr.dataset.bells] = row;
    });
    return { wireValues, symbols, lightMap, paths };
  });
  check(Object.keys(M.wireValues).length === 6 && Object.keys(M.symbols).length === 12 && M.lightMap.length === 4, 'manual tables found');
  await mp.close();

  // 2. the game page
  const p = await b.newPage({ viewport: { width: 1920, height: 982 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('counter-intelligence-config', JSON.stringify({ welcomeOn: false, transition: 'off', sound: false })));
  await p.goto(BASE + 'index.html?test=scenes/bomb.js');
  await p.waitForFunction(() => window.app && window.app.scene && window.app.scene.constructor.id === 'bomb');
  await p.evaluate(() => {
    const app = window.app;
    app.party.welcome = null;
    window.__touches = [];
    const f = app.field, orig = f.finish.bind(f);
    f.finish = function () { orig(); f.touches = window.__touches.map((t) => ({ x: t.x / app.W, y: t.y / app.H })); };
    window.__events = [];
    // record stats events without replacing the real stats object (main.js uses it every frame)
    if (!app.stats) app.stats = { event() {}, update() {} };
    const origEvent = app.stats.event.bind(app.stats);
    app.stats.event = (n, d) => { if (window.__mute) return; window.__events.push([n, d]); return origEvent(n, d); };
  });
  // symbol drawings in the manual match the game's
  const pathDiff = await p.evaluate(async (paths) => {
    const R = await import('./js/scenes/bomb-rules.js');
    return R.SYMBOLS.filter((s) => paths[s.id] !== (s.fill || s.stroke)).map((s) => s.id);
  }, M.paths);
  check(pathDiff.length === 0, 'manual symbol pictures differ: ' + pathDiff);

  // 3. many bombs, solved directly through scene.press()
  const res = await p.evaluate(({ M, src }) => {
    const S = (0, eval)('(' + src + ')')(M);
    window.__mute = true; // keep hundreds of test bombs out of the party stats
    const sc = window.app.scene, out = { ok: 0, bad: [], neg: 0 };
    const visible = () => ({ serial: sc.bomb.serial, bells: sc.bomb.bells, ribbon: sc.bomb.ribbon, wires: sc.bomb.wires, keypad: sc.bomb.keypad, flashes: sc.bomb.lights.seq, reading: sc.bomb.dial.reading });
    for (let i = 0; i < 400; i++) {
      sc.difficulty = i % 3 ? 'normal' : 'easy';
      sc.side = i % 2;
      sc.newBomb();
      sc.state = 'live';
      const v = visible(), mods = sc.bomb.modules;
      if (mods.includes('wires')) sc.press(`wire:${S.wire(v) - 1}`);
      if (mods.includes('keypad')) for (const k of S.keys(v)) sc.press(`key:${k}`);
      if (mods.includes('lights')) for (let st = 0; st < 3; st++) for (const c of S.lights(v, st)) sc.press(`light:${c}`);
      if (mods.includes('dial')) { const t = S.dial(v); let g = 0; while (sc.dialPos !== t && g++ < 10) sc.press('dial:right'); sc.press('dial:set'); }
      const nWant = sc.bomb.difficulty === 'easy' ? 3 : 4;
      if (sc.state === 'defused' && sc.strikes === 0 && mods.length === nWant) out.ok++; else out.bad.push(`${v.serial} ${sc.bomb.difficulty} modules=${mods.length} state=${sc.state} strikes=${sc.strikes} solved=${JSON.stringify(sc.solved)}`);
    }
    // a wrong answer is a strike
    for (let i = 0; i < 50; i++) {
      sc.difficulty = 'normal'; sc.newBomb(); sc.state = 'live';
      const v = visible(), w = S.wire(v) - 1, wrong = (w + 1) % v.wires.length;
      sc.press(`wire:${wrong}`);
      if (sc.strikes === 1 && !sc.solved.wires) out.neg++;
    }
    sc.reset();
    window.__mute = false;
    return out;
  }, { M, src: SOLVER_SRC });
  console.log(`direct: ${res.ok}/400 bombs defused with 0 strikes; wrong wire -> strike ${res.neg}/50`);
  res.bad.slice(0, 5).forEach((s) => console.log('  bad', s));
  check(res.ok === 400 && res.neg === 50, 'direct solving');

  // 4. full games through injected touches, defusers on each side
  const touchPress = async (id) => {
    const before = await p.evaluate(() => window.app.scene.presses || 0);
    const pos = await p.evaluate((id) => window.app.scene.controlPos(id), id);
    await p.evaluate((pos) => { window.__touches = [{ x: pos[0], y: pos[1] }]; }, pos);
    await p.waitForFunction((n) => (window.app.scene.presses || 0) > n || window.app.scene.state !== 'live', before, { timeout: 60000, polling: 30 });
    await p.evaluate(() => { window.__touches = []; });
    await p.waitForFunction((id) => { const c = window.app.scene.controls.find((q) => q.id === id); return !c || c.free > 0.2 || window.app.scene.state !== 'live'; }, id, { timeout: 60000, polling: 30 });
  };
  for (const [side, diff] of [[1, 'normal'], [0, 'easy']]) {
    await p.evaluate((d) => { window.app.scene.reset(); window.app.scene.difficulty = d; }, diff);
    const btn = await p.evaluate((s) => { const q = window.app.scene.sideBtns[s]; return [q.x, q.y]; }, side);
    await p.evaluate((pos) => { window.__touches = [{ x: pos[0], y: pos[1] }]; }, btn);
    await p.waitForFunction(() => window.app.scene.state === 'arm', null, { timeout: 60000 });
    await p.evaluate(() => { window.__touches = []; });
    await p.waitForFunction(() => window.app.scene.state === 'live', null, { timeout: 120000 });
    await p.evaluate(() => { window.app.scene.left = 9999; }); // slow headless frames: don't let the clock decide
    const v = await p.evaluate(() => { const sc = window.app.scene; return { serial: sc.bomb.serial, bells: sc.bomb.bells, ribbon: sc.bomb.ribbon, wires: sc.bomb.wires, keypad: sc.bomb.keypad, flashes: sc.bomb.lights.seq, reading: sc.bomb.dial.reading, modules: sc.bomb.modules }; });
    const S = solver(M);
    if (side === 1) await p.screenshot({ path: `${OUT}/bomb-touch-side1.png` });
    if (v.modules.includes('wires')) await touchPress(`wire:${S.wire(v) - 1}`);
    if (v.modules.includes('keypad')) for (const k of S.keys(v)) await touchPress(`key:${k}`);
    if (v.modules.includes('lights')) for (let st = 0; st < 3; st++) for (const c of S.lights(v, st)) await touchPress(`light:${c}`);
    if (v.modules.includes('dial')) {
      const t = S.dial(v);
      for (let g = 0; g < 8 && (await p.evaluate(() => window.app.scene.dialPos)) !== t; g++) await touchPress('dial:right');
      await touchPress('dial:set');
    }
    const st = await p.evaluate(() => [window.app.scene.state, window.app.scene.strikes]);
    console.log(`touch game: defusers side ${side}, ${diff}, serial ${v.serial}: ${st[0]}, strikes ${st[1]}`);
    check(st[0] === 'defused' && st[1] === 0, 'touch game ' + side);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${OUT}/bomb-defused-${side}.png` });
  }
  // 5. three wrong cuts by touch = boom
  await p.evaluate(() => { const sc = window.app.scene; sc.reset(); sc.difficulty = 'normal'; sc.side = 0; sc.newBomb(); sc.state = 'live'; sc.left = 9999; });
  const v = await p.evaluate(() => ({ serial: window.app.scene.bomb.serial, wires: window.app.scene.bomb.wires }));
  const right = solver(M).wire(v) - 1;
  for (let i = 0, n = 0; i < v.wires.length && n < 3; i++) if (i !== right) { await touchPress(`wire:${i}`); n++; }
  const boom = await p.evaluate(() => window.app.scene.state);
  check(boom === 'boom', 'three strikes -> boom');
  console.log('three wrong wires by touch ->', boom);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${OUT}/bomb-boom.png` });
  const ev = await p.evaluate(() => window.__events.map((e) => e[0] + ':' + (e[1].winner || e[1].text || '')));
  console.log('stats events:', ev.slice(-8).join(' | '));
  if (errs.length) { fails++; console.log('page errors:\n' + errs.join('\n')); }
  console.log(fails ? `${fails} FAILURE(S)` : 'ALL BOMB TESTS PASSED');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
