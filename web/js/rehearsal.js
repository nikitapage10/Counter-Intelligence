// Rehearsal mode (Y key, Party tab or phone remote): an unattended dress rehearsal on the real laptop.
// Plays every scene and game in turn for about 10 minutes, with pretend hands and cups and the demo
// beat for part of each scene, while measuring:
//   frame rate (average, worst 5 %), long frames, errors, memory over time, lite mode switches,
// and taking a small picture of each scene as the laptop drew it.
// At the end it shows a summary on the table and saves rehearsal-report-<time>.html to Downloads
// (send that file to Claude). A caption strip on screen says which scene is running, so a phone
// video of the rehearsal can be matched to the report.

import { beat } from './scenes/audio-common.js';

const PER_SCENE = 15;   // seconds per scene (39 scenes ≈ 10 minutes)
const THUMB_W = 384;

export class Rehearsal {
  constructor(app) {
    this.app = app;
    this.run = null;
    this.errors = [];
    const note = (msg) => { if (this.run) this.run.errors.push({ t: this.run.t, scene: this.app.scene.constructor.id, msg: String(msg).slice(0, 300) }); };
    window.addEventListener('error', (e) => note(e.message + (e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : '')));
    window.addEventListener('unhandledrejection', (e) => note('promise: ' + (e.reason && e.reason.message || e.reason)));
    const ce = console.error.bind(console);
    console.error = (...a) => { note(a.map((x) => (x && x.message) || x).join(' ')); ce(...a); };
  }

  get active() { return !!(this.run && !this.run.done); }

  start(perScene = PER_SCENE) {
    const app = this.app;
    if (this.active) return this.stop();
    app.tableui.close();
    if (app.party.welcome) app.party.welcome = null;
    const list = app.sceneList;
    this.run = {
      t: 0, sceneT: 0, i: -1, perScene, list, done: false,
      scenes: [], errors: [], mem: [],
      saved: { scene: app.sceneIndex, autopilot: app.config.autopilot, music: app.config.musicMode, source: app.config.musicSource, cups: app.mouse.cups.slice(), border: app.config.border },
      fingers: [], started: new Date(),
    };
    app.config.autopilot = false;
    app.mouse.cups.length = 0;
    app.ui.toast('Rehearsal started: about ' + Math.round(list.length * perScene / 60) + ' minutes. Press Y to stop.');
    this.next();
  }

  stop() {
    if (!this.run) return;
    this.finish(true);
  }

  next() {
    const r = this.run, app = this.app;
    if (r.cur) this.closeScene();
    r.i++;
    if (r.i >= r.list.length) return this.finish(false);
    r.sceneT = 0;
    app.mouse.cups.length = 0;
    app.setScene(r.i);
    const S = r.list[r.i];
    r.cur = { id: S.id, title: S.title, kind: S.kind || 'ambient', dts: [], long: 0, errors: 0, thumb: null, thumbMusic: null, lite: false, start: r.t };
    // different borders / transitions get exercised along the way
    if (r.i % 6 === 3) app.config.border = ['glow', 'lights', 'frost', 'gold', 'neon'][(r.i / 6 | 0) % 5];
  }

  closeScene() {
    const r = this.run, c = r.cur, app = this.app;
    c.lite = app.lite;
    c.errors = r.errors.filter((e) => e.scene === c.id).length;
    const d = c.dts.slice().sort((a, b) => a - b);
    const n = d.length;
    c.frames = n;
    c.avgFps = n ? Math.round(n / d.reduce((a, b) => a + b, 0)) : 0;
    c.p95Fps = n ? Math.round(1 / d[Math.min(n - 1, Math.floor(n * 0.95))]) : 0;
    c.worstMs = n ? Math.round(d[n - 1] * 1000) : 0;
    delete c.dts;
    r.scenes.push(c);
    r.cur = null;
  }

  // pretend input: wandering fingertips and cups placed / lifted, so games and touch effects run
  inject(f, dt) {
    if (!this.active) return;
    const r = this.run, s = r.sceneT, game = r.cur && r.cur.kind === 'game';
    if (s > 1.5 && (game ? Math.random() < dt * 0.9 : Math.random() < dt * 0.5) && r.fingers.length < 2) {
      r.fingers.push({ x: 0.15 + Math.random() * 0.7, y: 0.2 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.4, vy: (Math.random() - 0.5) * 0.3, life: 0.4 + Math.random() * 1.6 });
    }
    for (const p of r.fingers) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    r.fingers = r.fingers.filter((p) => p.life > 0 && p.x > 0.03 && p.x < 0.97 && p.y > 0.12 && p.y < 0.88);
    if (r.fingers.length) f.touches = f.touches.concat(r.fingers.map((p) => ({ x: p.x, y: p.y })));
    // cups: add 2-4 a few seconds in, lift one later
    const cups = this.app.mouse.cups;
    if (s > 3 && s - dt <= 3) for (let k = 0; k < 2 + (Math.random() * 3 | 0); k++) cups.push({ x: 0.2 + Math.random() * 0.6, y: 0.25 + Math.random() * 0.5 });
    if (s > 9 && s - dt <= 9 && cups.length) cups.splice(Math.random() * cups.length | 0, 1);
  }

  update(gameDt) {
    if (!this.active) return;
    const r = this.run, app = this.app;
    // real time, not the (capped) game clock, so a slow laptop still finishes on schedule
    const dt = Math.min(0.5, app._rawDt || gameDt);
    r.t += dt;
    r.sceneT += dt;
    if (r.cur && r.sceneT > 1.2) {
      const raw = dt;
      r.cur.dts.push(raw);
      if (raw > 0.05) r.cur.long++;
    }
    // music: demo beat with layers for the middle third of each scene
    const third = r.perScene / 3;
    if (r.sceneT > third && r.sceneT - dt <= third) app.setMusicSource('demo');
    if (r.sceneT > third * 2 && r.sceneT - dt <= third * 2) app.setMusicSource('off');
    if (Math.floor(r.t / 5) !== Math.floor((r.t - dt) / 5)) {
      const m = performance.memory;
      r.mem.push({ t: Math.round(r.t), mb: m ? Math.round(m.usedJSHeapSize / 1048576) : null, fps: Math.round(app.fps) });
    }
    if (r.sceneT > r.perScene) this.next();
  }

  // called right after the frame is drawn: grab pictures (once without music, once with)
  afterRender() {
    if (!this.active || !this.run.cur) return;
    const r = this.run, c = r.cur, third = r.perScene / 3;
    if (!c.thumb && r.sceneT > third * 0.8) c.thumb = this.snap();
    if (!c.thumbMusic && r.sceneT > third * 1.8) c.thumbMusic = this.snap();
  }

  snap() {
    const app = this.app, h = Math.round(THUMB_W * app.H / app.W);
    const c = this._snap || (this._snap = document.createElement('canvas'));
    c.width = THUMB_W; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, THUMB_W, h);
    try { if (app.backdrop.active) g.drawImage(app.backdrop.canvas, 0, 0, THUMB_W, h); } catch (e) { /* ignore */ }
    g.drawImage(app.canvas, 0, 0, THUMB_W, h);
    try { return c.toDataURL('image/jpeg', 0.7); } catch (e) { return null; }
  }

  // on-screen caption for filming: one strip on the near side
  render(ctx) {
    const r = this.run;
    if (!r) return;
    const app = this.app, W = app.W, H = app.H;
    ctx.save();
    if (!r.done) {
      const mm = Math.floor(r.t / 60), ss = String(Math.floor(r.t % 60)).padStart(2, '0');
      const text = `REHEARSAL ${mm}:${ss}  ·  ${r.i + 1}/${r.list.length}  ${r.cur ? r.cur.title : ''}  ·  ${Math.round(app.fps)} fps${app.lite ? ' · lite' : ''}${app.music ? ' · ♪' : ''}`;
      ctx.font = '700 22px system-ui, sans-serif'; ctx.textAlign = 'left';
      const w = ctx.measureText(text).width + 40;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.beginPath(); ctx.roundRect(40, H - 150, w, 44, 22); ctx.fill();
      ctx.fillStyle = '#ffd54a';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 60, H - 127);
      ctx.fillStyle = 'rgba(255,213,74,0.8)';
      ctx.fillRect(40, H - 102, w * Math.min(1, r.t / (r.list.length * r.perScene)), 4);
    } else if (r.summaryUntil > r.t) {
      this.renderSummary(ctx);
    }
    ctx.restore();
  }

  renderSummary(ctx) {
    const r = this.run, W = this.app.W, H = this.app.H;
    const slow = r.scenes.filter((s) => s.avgFps < 45), errs = r.errors.length;
    ctx.fillStyle = 'rgba(6,10,20,0.92)';
    ctx.beginPath(); ctx.roundRect(W / 2 - 520, H / 2 - 200, 1040, 400, 30); ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 40px system-ui, sans-serif';
    ctx.fillText(r.stopped ? 'Rehearsal stopped' : 'Rehearsal finished', W / 2, H / 2 - 120);
    ctx.font = '500 28px system-ui, sans-serif';
    const avg = Math.round(r.scenes.reduce((a, s) => a + s.avgFps, 0) / Math.max(1, r.scenes.length));
    const lines = [
      `${r.scenes.length} scenes · average ${avg} fps`,
      slow.length ? `Slower than 45 fps: ${slow.map((s) => s.title).slice(0, 4).join(', ')}${slow.length > 4 ? '…' : ''}` : 'Every scene ran smoothly',
      errs ? `${errs} error${errs > 1 ? 's' : ''} logged` : 'No errors',
      'Report saved to Downloads: send it to Claude',
    ];
    lines.forEach((l, k) => {
      ctx.fillStyle = k === 3 ? '#ffd54a' : k === 2 && errs ? '#ff8a8a' : '#dfe8f8';
      ctx.fillText(l, W / 2, H / 2 - 40 + k * 56);
    });
  }

  finish(stopped) {
    const r = this.run, app = this.app;
    if (!r || r.done) return;
    if (r.cur) this.closeScene();
    r.done = true;
    r.stopped = stopped;
    r.summaryUntil = r.t + 25;
    const sv = r.saved;
    app.config.autopilot = sv.autopilot;
    app.config.border = sv.border;
    app.mouse.cups.length = 0;
    sv.cups.forEach((c) => app.mouse.cups.push(c));
    app.setMusicSource(sv.music ? sv.source || 'mic' : 'off');
    app.setScene(sv.scene);
    this.download();
    // keep the summary up for a while, ticking on its own clock
    const tick = () => { if (!this.run || this.run !== r) return; r.t += 0.25; if (r.t < r.summaryUntil) setTimeout(tick, 250); };
    tick();
  }

  // ------------------------------------------------------------------ report
  report() {
    const r = this.run, app = this.app;
    let gpu = 'unknown';
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) gpu = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    } catch (e) { /* ignore */ }
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const col = (f) => (f >= 50 ? '#3c9a4c' : f >= 40 ? '#c79100' : '#c0392b');
    const rows = r.scenes.map((s) => `<tr><td>${s.thumb ? `<img src="${s.thumb}">` : ''}</td><td>${s.thumbMusic ? `<img src="${s.thumbMusic}">` : ''}</td>
<td><b>${esc(s.title)}</b><br><small>${s.id} · ${s.kind}</small></td>
<td style="color:${col(s.avgFps)}"><b>${s.avgFps}</b></td><td style="color:${col(s.p95Fps)}">${s.p95Fps}</td><td>${s.worstMs} ms</td><td>${s.long}</td>
<td>${s.lite ? 'lite' : ''}</td><td style="color:${s.errors ? '#c0392b' : 'inherit'}">${s.errors || ''}</td></tr>`).join('');
    const errs = r.errors.map((e) => `<li><b>${esc(e.scene)}</b> @${Math.round(e.t)}s: ${esc(e.msg)}</li>`).join('') || '<li>none</li>';
    const mem = r.mem.map((m) => `${m.t}s: ${m.mb ?? '?'} MB, ${m.fps} fps`).join(' · ');
    const c = app.config;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Counter Intelligence rehearsal ${r.started.toISOString()}</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;color:#1b2333}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #dde3ee;padding:6px 8px;text-align:left;vertical-align:middle}
img{width:220px;border-radius:6px;display:block}h1{margin:0 0 4px}.meta{color:#5b6680;margin-bottom:16px}code{background:#f1f4f9;padding:2px 4px;border-radius:4px}</style></head><body>
<h1>Rehearsal report</h1><div class="meta">${r.started.toLocaleString()} · ${r.stopped ? 'stopped early' : 'complete'} · ${Math.round(r.t)} s<br>
GPU: <code>${esc(gpu)}</code> · CPU threads: ${navigator.hardwareConcurrency} · screen ${screen.width}×${screen.height} @${devicePixelRatio}x · window ${innerWidth}×${innerHeight}<br>
Kinect: ${esc(app.kinect.status || '?')} · lite scenes: ${esc(Object.keys(c.lite || {}).join(', ') || 'none')} · ${esc(navigator.userAgent)}</div>
<h2>Scenes</h2><table><tr><th>Picture</th><th>With music</th><th>Scene</th><th>Avg fps</th><th>Worst 5% fps</th><th>Slowest frame</th><th>Frames &gt;50 ms</th><th>Mode</th><th>Errors</th></tr>${rows}</table>
<h2>Errors</h2><ul>${errs}</ul><h2>Memory / fps every 5 s</h2><p>${mem}</p></body></html>`;
  }

  download() {
    try {
      const html = this.report();
      const blob = new Blob([html], { type: 'text/html' });
      const a = document.createElement('a');
      const d = this.run.started;
      a.download = `rehearsal-report-${d.getMonth() + 1}-${d.getDate()}-${d.getHours()}${String(d.getMinutes()).padStart(2, '0')}.html`;
      a.href = URL.createObjectURL(blob);
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
      try { localStorage.setItem('counter-intelligence-last-rehearsal', html.length < 4.5e6 ? html : ''); } catch (e) { /* too big */ }
    } catch (e) { console.warn('report failed', e); }
  }
}

void beat;
