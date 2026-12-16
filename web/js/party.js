// Party features that keep the night running by itself:
// - Autopilot: rotates ambient scenes every few minutes, never while people are touching or playing a game.
// - Transitions between scenes (dissolve, frost wipe, blizzard, gold shimmer, confetti burst, random).
// - Border styles around the table (edge glow, string lights, frost frame, gold frame, neon).
// - Welcome screen ("Happy New Year / from Nikita", or "Happy Holidays" in the Christmas theme) made of
//   twinkling lights; touch to start.
// - New Year's Eve: from 23:00 a "Ball Drop in MM:SS" timer shows on both sides over whatever is playing,
//   with warnings from 23:30 that the table locks at 23:45. At 23:45 the table LOCKS into the Ball Drop
//   Show (menu, autopilot and phone-remote scene changes blocked) through midnight; ~6 min after midnight
//   it unlocks and shows the Party Stats. Preview it any time from the Party tab (fakes the clock).
// - Cup buddies: little characters that keep cups company in ambient scenes that don't use cups.
// - Speed check: runs every scene, measures fps, and switches slow ones to a lighter mode.
// - Watchdog: a scene that keeps running slowly is made lighter automatically; a scene that throws
//   errors is skipped; Calm mode (P) drops everything to a quiet scene in one press.

import { sfx } from './sfx.js';
import { glowSprite, rand, textBothSides, loadImage, groove } from './fx.js';
import { UI, font, glassPanel, banner, easeOut, easeInOut, easeOutBack, clamp01 } from './ui-style.js';

// Scenes the autopilot only shows on cue (new guest posts, end of night), never in the normal rotation.
export const SPECIAL = new Set(['guestwall', 'photoglobe', 'partystats', 'midnight', 'balldropshow']);
const LOCK_AT = 15 * 60e3;      // the table locks this long before midnight
const UNLOCK_AFTER = 6 * 60e3;  // ...and opens again this long after

// Scenes that only make sense in the Christmas theme: still in the menu, but the autopilot skips them on New Year's.
export const XMAS_ONLY = new Set(['workshop', 'gingerbread', 'presents']);

// The theme: 'newyear' (default) or 'christmas'.
export const isNye = (cfg) => (cfg.theme || 'newyear') !== 'christmas';

export const TRANSITIONS = { dissolve: 'Dissolve', frost: 'Frost wipe', blizzard: 'Blizzard', shimmer: 'Gold shimmer', confetti: 'Confetti burst', random: 'Random', off: 'Cut' };
const RANDOM_POOL = ['dissolve', 'frost', 'blizzard', 'shimmer', 'confetti'];
// The transition in use: the saved choice, else Gold shimmer on New Year's Eve and Random at Christmas.
export const transitionOf = (cfg) => cfg.transition || (isNye(cfg) ? 'shimmer' : 'random');
export const BORDERS = { off: 'No border', glow: 'Edge glow', lights: 'String lights', frost: 'Frost', gold: 'Gold frame', neon: 'Neon' };
const TRANS_TIME = 1.3;
const XMAS_BULBS = ['255,70,70', '80,230,120', '255,205,80', '90,160,255', '255,255,255'];
const NYE_BULBS = ['255,205,90', '255,255,255', '255,160,190', '255,225,150', '120,170,255'];

export class Party {
  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.idle = 0;          // seconds since anyone touched the table
    this.sceneTime = 0;
    this.trans = null;      // { snap, t, style, flakes }
    this.welcome = null;    // { t, out, dots }
    this.buddies = new Map();
    this.slowFor = 0;
    this.errors = [];
    this.bench = null;
    this.time = 0;
    const c = app.config;
    if (c.welcomeOn !== false) this.showWelcome();
    app.events.on('cupRemoved', (e) => { const b = this.buddies.get(e.id); if (b) b.gone = 0.001; });
  }

  get cfg() { return this.app.config; }

  // ---------------------------------------------------------------- per frame
  update(dt, field) {
    this.time += dt;
    this.sceneTime += dt;
    const touching = field.touches.length > 0;
    this.idle = touching ? 0 : this.idle + dt;
    if (this.welcome) this.updateWelcome(dt, field);
    if (this.trans && (this.trans.t += dt) > (this.trans.dur || TRANS_TIME)) this.trans = null;
    this.updateMidnight();
    this.updateAutopilot();
    this.updateWatchdog(dt);
    this.updateBench(dt);
    this.updateBuddies(dt);
  }

  // ---------------------------------------------------------------- autopilot
  updateAutopilot() {
    const app = this.app, c = this.cfg;
    if (this.locked) return;
    if (!c.autopilot || this.bench || this.welcome || app.tableui.open || (app.calib && app.calib.open)) return;
    const kind = app.scene.constructor.kind || 'ambient';
    const every = (c.autopilotMin || 4) * 60;
    const id = app.scene.constructor.id;
    // guest scenes (wall, photos, stats) come up on their own, stay about a minute, then the rotation goes on
    if (id === 'midnight') {
      // the celebration runs about four minutes past midnight, then the night goes on
      if (Date.now() > (app.midnightTarget || 0) + 4 * 60e3 && this.sceneTime > 90 && this.idle > 10) this.nextAmbient();
      return;
    }
    if (SPECIAL.has(id)) {
      if (this.sceneTime > (id === 'partystats' ? 120 : 75) && this.idle > 10) this.nextAmbient();
      return;
    }
    if (kind === 'ambient' && !this.trans && this.sceneTime > 15 && this.idle > 8 && this.time - (this.lastGuestShow || -1e9) > 150) {
      const pick = (sid) => app.sceneList.findIndex((S) => S.id === sid);
      const photos = pick('photoglobe');
      const p = app.guestPending || 0, ph = app.photoPending || 0;
      // late in the night the stats come up now and then (after 3 hours, every ~30 min)
      const stats = pick('partystats'), st = app.stats;
      if (stats >= 0 && st && st.d.partySec > 3 * 3600 && this.time - (this.lastStatsShow || -1e9) > 1800 && !st.empty) {
        this.lastStatsShow = this.time; this.lastGuestShow = this.time; this.lastAmbient = app.sceneIndex; app.setScene(stats); return;
      }
      // Memory Lane (photos + notes) comes up for a new note or a few new photos, or now and then for one photo
      const target = photos < 0 ? -1 : p > 0 || ph >= 3 ? photos : ph > 0 && this.time - (this.lastGuestShow || -1e9) > 600 ? photos : -1;
      if (target >= 0) { this.lastGuestShow = this.time; this.lastAmbient = app.sceneIndex; app.setScene(target); return; }
    }
    if (kind === 'ambient' && this.sceneTime > every && this.idle > 20) this.nextAmbient();
    // a game nobody has touched for 10 minutes goes back to the ambient rotation
    if (kind === 'game' && this.idle > 600 && this.sceneTime > 600) this.nextAmbient();
  }

  nextAmbient() {
    const app = this.app, list = app.sceneList, perf = this.cfg.perf || {};
    const nye = isNye(this.cfg);
    const ok = list.map((S, i) => i).filter((i) => (list[i].kind || 'ambient') === 'ambient' && !SPECIAL.has(list[i].id) && !(perf[list[i].id] < 24) && !(nye && XMAS_ONLY.has(list[i].id)));
    if (!ok.length) return;
    let cur = ok.indexOf(app.sceneIndex);
    if (cur < 0 && this.lastAmbient != null) cur = ok.indexOf(this.lastAmbient);
    app.setScene(ok[(cur + 1) % ok.length]);
  }

  // ---------------------------------------------------------------- New Year's Eve
  // Milliseconds until the next local midnight if that midnight starts a new year (Dec 31 only), else null.
  // ?midnight=<minutes> in the URL fakes the clock for testing.
  msToMidnight() {
    if (!isNye(this.cfg)) return null;
    const now = Date.now();
    if (this.preview && this._fakeMid) return this._fakeMid - now;
    if (this._fakeMid == null) { const q = new URLSearchParams(location.search).get('midnight'); this._fakeMid = q != null && q !== '' ? now + +q * 60e3 : 0; }
    if (this._fakeMid) return this._fakeMid - now;
    const d = new Date(now);
    // just after midnight on Jan 1 the countdown is negative (the show and the unlock need that)
    if (d.getMonth() === 0 && d.getDate() === 1 && d.getHours() === 0) return -(d.getMinutes() * 60e3 + d.getSeconds() * 1e3 + d.getMilliseconds());
    if (d.getMonth() !== 11 || d.getDate() !== 31) return null;
    return new Date(d.getFullYear() + 1, 0, 1).getTime() - now;
  }

  // At 23:59:00 whatever is on (even a game) hands over to the Midnight Countdown. Starting the app late (up
  // to a couple of minutes after midnight) still shows the celebration.
  updateMidnight() {
    const app = this.app;
    const to = this.msToMidnight();
    const show = app.sceneIndexOf('balldropshow');
    // unlock ~6 min after midnight: Party Stats if there's anything to show, else the rotation
    if (this.locked && (to == null || to < -UNLOCK_AFTER)) {
      this.locked = false;
      this.showMusicOff();
      if (this.preview) { this.preview = false; this._fakeMid = 0; }
      const st = app.stats, ps = app.sceneIndexOf('partystats');
      if (ps >= 0 && st && !st.empty) { this.lastStatsShow = this.time; app.setScene(ps); } else this.nextAmbient();
      return;
    }
    if (this.cfg.midnightOn === false || this.bench || (app.calib && app.calib.open) || (app.rehearsal && app.rehearsal.active)) return;
    if (to == null) return;
    const target = Math.round((Date.now() + to) / 1000) * 1000;
    if (show >= 0) {
      // 23:45 (or a late start, up to 2.5 min after midnight): lock into the Ball Drop Show
      if (to <= LOCK_AT && to > -150e3 && this.lockDone !== target && !this.unlockedBy) {
        this.lockDone = target;
        this.locked = true;
        app.midnightTarget = target;
        if (this.welcome) this.welcome = null;
        if (app.tableui.open) app.tableui.close();
        if (this.calm) this.toggleCalm();
        // the show has no soundtrack of its own: it dances to the room's music through the mic
        this.showMusicOn();
        if (app.scene.constructor.id !== 'balldropshow') { this.lastAmbient = app.sceneIndex; app.setScene(show); }
        app.ui.toast('Ball Drop: the table is locked until after midnight');
      }
      // the host unlocked by hand: still bring the show back for the last minute
      if (this.unlockedBy && to <= 60e3 && to > 0 && app.scene.constructor.id !== 'balldropshow' && this.lastMinute !== target) {
        this.lastMinute = target; app.midnightTarget = target; app.setScene(show);
      }
      return;
    }
    // no Ball Drop Show (older setup): the Midnight Countdown takes the last minute
    if (to > 60e3 || to < -150e3 || this.midnightDone === target) return;
    this.startMidnight(target);
  }

  // Ball Drop show: listen to the room (music mode on, microphone unless the host picked another
  // input). If we switched it on, switch it back off when the table unlocks.
  showMusicOn() {
    const app = this.app;
    if (app.config.musicMode) return;
    this._showTurnedMusicOn = true;
    app.setMusicSource(app.config.musicSource || 'mic');
  }

  showMusicOff() {
    if (!this._showTurnedMusicOn) return;
    this._showTurnedMusicOn = false;
    if (this.app.config.musicMode) this.app.setMusicSource('off');
  }

  // Host override (phone remote 'unlock', or L on the keyboard): the table works normally again.
  unlock() {
    if (!this.locked) return;
    this.locked = false;
    this.unlockedBy = true;
    this.showMusicOff();
    this.app.ui.toast('Table unlocked');
  }

  // Preview the whole New Year's sequence by faking the clock: 'lock' starts 70 s before the 23:45 lock
  // (warnings, lock, the show from its start); 'final' starts 90 s before midnight. 'end' stops it.
  startPreview(mode) {
    if (mode === 'end') {
      this._fakeMid = 0; this.preview = false; this.unlockedBy = false; this.lockDone = null;
      if (this.locked) { this.locked = false; this.showMusicOff(); this.nextAmbient(); }
      this.app.ui.toast('Preview ended');
      return;
    }
    this.preview = true; this.unlockedBy = false; this.lockDone = null; this.locked = false;
    this._fakeMid = Date.now() + (mode === 'final' ? 90e3 : LOCK_AT + 70e3);
    if (this.app.tableui.open) this.app.tableui.close();
    this.app.ui.toast(mode === 'final' ? 'Preview: the last 90 seconds of 2026' : 'Preview: 70 s before the 11:45 lock');
  }

  // Also the "Test countdown" button and the remote's 'midnight' command (a minute from now).
  startMidnight(target = Date.now() + 60e3) {
    const app = this.app, i = app.sceneIndexOf('midnight');
    this.midnightDone = target;
    if (i < 0) return;
    app.midnightTarget = target;
    if (this.welcome) this.welcome = null;
    if (app.tableui.open) app.tableui.close();
    if (app.scene.constructor.id !== 'midnight') this.lastAmbient = app.sceneIndex;
    app.setScene(i);
  }

  // 23:00-23:45: a "BALL DROP IN" timer on both long sides over whatever is playing; from 23:30 a warning
  // that the table locks at 23:45 (every 2 min), and in the last minute before the lock a big banner.
  renderMidnightClock(ctx) {
    const to = this.msToMidnight();
    if (to == null || this.locked || this.welcome || this.unlockedBy) return;
    const toLock = to - LOCK_AT;
    if (to > 60 * 60e3 || toLock <= 0) return;
    const id = this.app.scene.constructor.id;
    if (id === 'midnight' || id === 'balldropshow') return;
    const { W, H } = this, t = this.time;
    const mm = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const final = toLock <= 60e3, warn = toLock <= 15 * 60e3;
    // a soft glow pulse on every second tick
    const tick = Math.exp(-(1 - ((toLock / 1000) % 1)) * 5);
    for (const top of [false, true]) {
      ctx.save();
      if (top) { ctx.translate(W, H); ctx.rotate(Math.PI); }
      if (final) {
        // last minute before the lock: a wide pulsing banner along each long edge
        const pulse = 0.5 + 0.5 * Math.sin(t * 6), s = 1 + 0.012 * Math.sin(t * 6);
        ctx.translate(W / 2, H - 150);
        ctx.scale(s, s);
        banner(ctx, 0, 0, `TABLE LOCKS IN ${mm(toLock)} · WRAP UP YOUR GAME!`, { tone: 'gold', size: 44, weight: 900, h: 92, padX: 56, pulse, maxW: W - 200 });
        ctx.restore();
        continue;
      }
      // the timer pill (left of each side's menu pill)
      banner(ctx, 330, H - 46, `BALL DROP IN ${mm(toLock)}`, { tone: 'gold', size: 26, weight: 800, h: 52, padX: 26, pulse: (warn ? 0.35 : 0.15) * tick });
      // every 2 minutes from 23:30: a 12-second warning springs up above the pill
      if (warn) {
        const ph = (toLock / 1000) % 120;
        if (ph > 108) {
          const kin = clamp01((120 - ph) / 0.5), kout = clamp01((ph - 108) / 0.4);
          const k = Math.min(kin, kout);
          ctx.globalAlpha = easeOut(k);
          const y = H - 122 + (kin < 1 ? (1 - easeOutBack(kin)) * 40 : (1 - kout) * 20);
          banner(ctx, W / 2, y, 'At 11:45 the table locks for the Ball Drop. Finish your game!', { tone: 'warn', size: 30, weight: 800, h: 62, pulse: 0.5 + 0.5 * Math.sin(t * 4) });
        }
      }
      ctx.restore();
    }
  }

  onSceneStart() {
    this.sceneTime = 0;
    this.slowFor = 0;
    this.buddies.clear();
  }

  // ---------------------------------------------------------------- transitions
  // Called by the app right after the old scene has been drawn (so both canvases hold its last frame).
  capture() {
    const c = transitionOf(this.cfg);
    if (c === 'off') return;
    const style = c === 'random' || !TRANSITIONS[c] ? RANDOM_POOL[Math.floor(Math.random() * RANDOM_POOL.length)] : c;
    const snap = this._snap || (this._snap = document.createElement('canvas'));
    snap.width = this.W; snap.height = this.H;
    const g = snap.getContext('2d');
    g.clearRect(0, 0, this.W, this.H);
    try { if (this.app.backdrop.active) g.drawImage(this.app.backdrop.canvas, 0, 0, this.W, this.H); } catch (e) { /* ignore */ }
    g.drawImage(this.app.canvas, 0, 0);
    const flakes = style === 'blizzard' ? Array.from({ length: 260 }, () => ({ x: rand(-200, this.W), y: rand(0, this.H), v: rand(900, 2000), r: rand(2, 7), d: rand(-0.3, 0.3) })) : null;
    this.trans = { snap, t: 0, style, flakes, seed: Math.random() * 10, dur: style === 'shimmer' ? 1.25 : TRANS_TIME };
    if (style === 'confetti') {
      this.trans.parts = this.makeConfetti();
      sfx.play('pop', { x: 0.05, pitch: 0.55, vol: 0.5 });
      setTimeout(() => sfx.play('pop', { x: 0.95, pitch: 0.6, vol: 0.5 }), 40);
    }
    if (style === 'shimmer') { this.trans.parts = []; sfx.play('sparkle', { vol: 0.35 }); }
  }

  // Confetti for the 'confetti' transition: four cannons, two at each short end, fire across the table.
  // Pieces are sorted by colour so drawing changes fillStyle only a few times a frame.
  makeConfetti() {
    const { W, H } = this, out = [];
    const cols = [UI.gold, UI.goldHi, UI.white, '255,140,185', '196,204,224', '232,168,52'];
    for (const side of [0, 1]) for (const cy of [0.27, 0.73]) {
      for (let i = 0; i < 150; i++) {
        // fast pieces meet in the middle about 0.4 s in; slow ones fill the ends
        const a = (side ? Math.PI : 0) + rand(-0.62, 0.62) + (cy < 0.5 ? 0.1 : -0.1) * (side ? -1 : 1), v = 800 + 2600 * Math.sqrt(Math.random());
        out.push({ x: side ? W + 10 : -10, y: H * cy + rand(-30, 30), vx: Math.cos(a) * v, vy: Math.sin(a) * v, delay: rand(0, 0.3) ** 1.5 * 1.8,
          w: rand(12, 26), h: rand(6, 12), rot: rand(0, 6.283), spin: rand(-11, 11), flip: rand(0, 6.283), fs: rand(7, 17), c: (Math.random() * cols.length) | 0, wob: rand(0, 6.283) });
      }
    }
    out.sort((p, q) => p.c - q.c);
    out.cols = cols;
    return out;
  }

  renderTransition(ctx) {
    const tr = this.trans;
    if (!tr) return;
    const k = Math.min(1, tr.t / TRANS_TIME), { W, H } = this;
    ctx.save();
    if (tr.style === 'dissolve') {
      ctx.globalAlpha = 1 - k * k * (3 - 2 * k);
      ctx.drawImage(tr.snap, 0, 0);
    } else if (tr.style === 'frost') {
      // the old scene frosts over from the rim inward... then the new one is revealed from the centre out
      const tmp = this._tmp || (this._tmp = document.createElement('canvas'));
      tmp.width = W; tmp.height = H;
      const g = tmp.getContext('2d');
      g.drawImage(tr.snap, 0, 0);
      const R = Math.hypot(W, H) / 2, r = k * R * 1.15;
      g.globalCompositeOperation = 'destination-out';
      const grad = g.createRadialGradient(W / 2, H / 2, Math.max(0, r - 140), W / 2, H / 2, r + 1);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(W / 2, H / 2, r + 1, 0, 6.283); g.fill();
      ctx.drawImage(tmp, 0, 0);
      // frosty crystal ring at the edge of the reveal
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(220,240,255,${0.55 * (1 - k)})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 90; i++) {
        const a = (i / 90) * 6.283 + tr.seed, rr = r - 70 + ((i * 37) % 60);
        const x = W / 2 + Math.cos(a) * rr, y = H / 2 + Math.sin(a) * rr, l = 18 + ((i * 13) % 26);
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a + 0.6) * l, y + Math.sin(a + 0.6) * l);
        ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a - 0.6) * l, y + Math.sin(a - 0.6) * l);
        ctx.stroke();
      }
    } else if (tr.style === 'blizzard') {
      ctx.globalAlpha = k < 0.5 ? 1 : 1 - (k - 0.5) * 2;
      ctx.drawImage(tr.snap, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(235,244,255,${Math.sin(k * Math.PI) * 0.55})`;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      const dt = this.app._dt || 0.016;
      for (const f of tr.flakes) {
        f.x += f.v * dt; f.y += f.v * f.d * dt;
        if (f.x > W + 50) { f.x = -50; f.y = rand(0, H); }
        ctx.globalAlpha = Math.sin(k * Math.PI);
        ctx.fillRect(f.x, f.y, f.r * 4, f.r);
      }
    } else if (tr.style === 'shimmer') {
      this.renderShimmer(ctx, tr, k);
    } else if (tr.style === 'confetti') {
      this.renderConfetti(ctx, tr, k);
    }
    ctx.restore();
  }

  // Gold shimmer: a diagonal sweep of gold light crosses the table; the new scene is behind it, the old
  // one ahead of it, and glitter peels off the band. One clip, two stretched sprites, ~150 small glows.
  renderShimmer(ctx, tr, k) {
    const { W, H } = this, dt = this.app._dt || 0.016;
    const a = 0.42, ca = Math.cos(a), sa = Math.sin(a), BW = 340;
    const span = W * ca + H * sa, vMin = -W * sa, vMax = H * ca;
    const p = -BW * 0.6 + (span + BW * 1.2) * easeInOut(k);
    // old scene: only the part the band hasn't reached yet
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.rect(p, vMin - 50, span + BW * 2, vMax - vMin + 100);
    ctx.rotate(-a);
    ctx.clip();
    ctx.drawImage(tr.snap, 0, 0);
    ctx.restore();
    // the band of light
    const band = this.shimmerBand();
    const fade = Math.min(1, k * 8, (1 - k) * 6);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.rotate(a);
    ctx.globalAlpha = 0.35 * fade;
    ctx.drawImage(band, p - BW * 1.6, vMin - 50, BW * 3.2, vMax - vMin + 100);
    ctx.globalAlpha = 0.9 * fade;
    ctx.drawImage(band, p - BW / 2, vMin - 50, BW, vMax - vMin + 100);
    ctx.restore();
    // glitter shed by the band, drifting forward and twinkling out
    const parts = tr.parts;
    if (k < 0.97) for (let i = 0; i < 9; i++) {
      const u = p + rand(-BW * 0.45, BW * 0.15), v = rand(vMin, vMax);
      const x = u * ca - v * sa, y = u * sa + v * ca;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const sp = rand(40, 220);
      parts.push({ x, y, vx: ca * sp + rand(-30, 30), vy: sa * sp + rand(-30, 30), life: rand(0.45, 0.9), age: 0, s: rand(6, 20), star: Math.random() < 0.3, tw: rand(0, 6.283) });
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const spr = glowSprite('255,214,120', 32), core = glowSprite('255,248,225', 16);
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i];
      q.age += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.97; q.vy *= 0.97;
      if (q.age > q.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
      const al = (1 - q.age / q.life) * (0.6 + 0.4 * Math.sin(q.tw + q.age * 30));
      ctx.globalAlpha = al;
      ctx.drawImage(spr, q.x - q.s, q.y - q.s, q.s * 2, q.s * 2);
      if (q.star) {
        const l = q.s * 1.3;
        ctx.drawImage(core, q.x - l, q.y - 1.2, l * 2, 2.4);
        ctx.drawImage(core, q.x - 1.2, q.y - l, 2.4, l * 2);
      }
    }
    ctx.restore();
  }

  // a soft gold-to-white band (cached), stretched across the table by renderShimmer
  shimmerBand() {
    if (this._band) return this._band;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 4;
    const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 256, 0);
    gr.addColorStop(0, 'rgba(245,190,70,0)');
    gr.addColorStop(0.3, 'rgba(245,190,70,0.35)');
    gr.addColorStop(0.47, 'rgba(255,236,180,0.9)');
    gr.addColorStop(0.5, 'rgba(255,252,240,1)');
    gr.addColorStop(0.56, 'rgba(255,226,150,0.75)');
    gr.addColorStop(0.75, 'rgba(240,180,60,0.22)');
    gr.addColorStop(1, 'rgba(240,180,60,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 4);
    return (this._band = c);
  }

  // Confetti burst: cannons at both ends fire; the old scene holds, then fades under the thickest
  // part of the confetti with a warm flash, and the pieces flutter down onto the new scene.
  renderConfetti(ctx, tr, k) {
    const { W, H } = this, dt = this.app._dt || 0.016, t = tr.t;
    const oldA = 1 - clamp01((k - 0.3) / 0.25);
    if (oldA > 0) { ctx.globalAlpha = oldA * oldA * (3 - 2 * oldA); ctx.drawImage(tr.snap, 0, 0); }
    ctx.globalCompositeOperation = 'lighter';
    // muzzle flashes
    if (t < 0.45) {
      const m = 1 - t / 0.45;
      ctx.globalAlpha = m;
      const spr = glowSprite('255,214,130', 64);
      for (const [x, y] of [[0, 0.27], [0, 0.73], [W, 0.27], [W, 0.73]]) ctx.drawImage(spr, x - 160, H * y - 160, 320, 320);
    }
    // warm flash covering the cut
    const fl = Math.max(0, 1 - Math.abs(k - 0.42) / 0.15);
    if (fl > 0) { ctx.globalAlpha = 0.22 * fl; ctx.fillStyle = 'rgb(255,214,150)'; ctx.fillRect(0, 0, W, H); }
    ctx.globalCompositeOperation = 'source-over';
    const fadeOut = 1 - clamp01((k - 0.72) / 0.28);
    ctx.globalAlpha = fadeOut;
    const parts = tr.parts, cols = parts.cols;
    let cur = -1;
    const drag = Math.exp(-1.7 * dt);
    for (const q of parts) {
      if (t < q.delay) continue;
      q.vx *= drag; q.vy *= drag;
      q.x += q.vx * dt + Math.cos(q.wob + t * 5) * 18 * dt;
      q.y += q.vy * dt + Math.sin(q.wob + t * 4) * 18 * dt;
      q.rot += q.spin * dt; q.flip += q.fs * dt;
      if (q.c !== cur) { cur = q.c; ctx.fillStyle = `rgb(${cols[cur]})`; }
      const c = Math.cos(q.rot), s = Math.sin(q.rot), sy = Math.cos(q.flip);
      ctx.setTransform(c, s, -s * sy, c * sy, q.x, q.y);
      ctx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---------------------------------------------------------------- borders
  renderBorder(ctx) {
    const style = this.cfg.border || 'off';
    if (style === 'off') return;
    const { W, H } = this, t = this.time, beat = groove.on ? groove.bass : 0;
    ctx.save();
    if (style === 'glow') {
      const a = this.app.backdrop.spec && this.app.backdrop.spec.atmos || [0.55, 0.66, 0.8], m = Math.max(...a, 0.01);
      const col = a.map((v) => Math.round((v / m) * 235)).join(',');
      const d = 70 + beat * 40, al = 0.32 + 0.08 * Math.sin(t * 1.3) + beat * 0.25;
      ctx.globalCompositeOperation = 'lighter';
      for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, 0, d, 0, 0, W, d], [0, H, 0, H - d, 0, H - d, W, d], [0, 0, d, 0, 0, 0, d, H], [W, 0, W - d, 0, W - d, 0, d, H]]) {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, `rgba(${col},${al})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(rx, ry, rw, rh);
      }
      ctx.strokeStyle = `rgba(${col},${0.6 + beat * 0.4})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(10, 10, W - 20, H - 20);
    } else if (style === 'lights') {
      this.renderLights(ctx, t, beat);
    } else if (style === 'frost') {
      ctx.drawImage(this.frostFrame(), 0, 0);
    } else if (style === 'gold') {
      ctx.drawImage(this.goldFrame(), 0, 0);
      // a slow sheen running around the frame
      const per = 2 * (W + H), p = ((t * 260) % per);
      let x, y;
      if (p < W) { x = p; y = 22; } else if (p < W + H) { x = W - 22; y = p - W; } else if (p < 2 * W + H) { x = W - (p - W - H); y = H - 22; } else { x = 22; y = H - (p - 2 * W - H); }
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glowSprite('255,230,160', 96), x - 70, y - 70, 140, 140);
    } else if (style === 'neon') {
      const cols = ['255,60,200', '60,220,255'];
      const flick = Math.random() < 0.01 ? 0.5 : 1;
      ctx.globalCompositeOperation = 'lighter';
      cols.forEach((c, i) => {
        const inset = 18 + i * 16;
        for (const [w, a] of [[22, 0.08], [10, 0.25], [3, 0.95]]) {
          ctx.strokeStyle = `rgba(${c},${a * flick * (0.85 + beat * 0.4)})`;
          ctx.lineWidth = w;
          ctx.beginPath(); ctx.roundRect(inset, inset, W - inset * 2, H - inset * 2, 40); ctx.stroke();
        }
      });
    }
    ctx.restore();
  }

  renderLights(ctx, t, beat) {
    const { W, H } = this, inset = 16, step = 46, per = 2 * (W + H - 4 * inset);
    ctx.strokeStyle = 'rgba(20,30,20,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    // the wire sags a little between bulbs
    const pts = [];
    for (let d = 0; d < per; d += step) pts.push(this.perim(d, inset));
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    const chase = groove.on ? groove.count : Math.floor(t * 2);
    const BULBS = isNye(this.cfg) ? NYE_BULBS : XMAS_BULBS;
    pts.forEach(([x, y], i) => {
      const c = BULBS[i % BULBS.length];
      const tw = 0.6 + 0.4 * Math.sin(t * 3 + i * 1.7);
      const on = groove.on ? ((i + chase) % 3 === 0 ? 1 : 0.35) + beat * 0.5 : tw;
      const s = 34 + on * 26;
      ctx.globalAlpha = Math.min(1, on);
      ctx.drawImage(glowSprite(c, 64), x - s / 2, y - s / 2, s, s);
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(${c},1)`;
      ctx.beginPath(); ctx.ellipse(x, y, 5, 7, 0, 0, 6.283); ctx.fill();
    });
  }

  perim(d, inset) {
    const { W, H } = this, w = W - 2 * inset, h = H - 2 * inset;
    d %= 2 * (w + h);
    if (d < w) return [inset + d, inset];
    if ((d -= w) < h) return [W - inset, inset + d];
    if ((d -= h) < w) return [W - inset - d, H - inset];
    d -= w;
    return [inset, H - inset - d];
  }

  frostFrame() {
    if (this._frost) return this._frost;
    const { W, H } = this, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, 0, 90, 0, 0, W, 90], [0, H, 0, H - 90, 0, H - 90, W, 90], [0, 0, 90, 0, 0, 0, 90, H], [W, 0, W - 90, 0, W - 90, 0, 90, H]]) {
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, 'rgba(235,245,255,0.75)');
      gr.addColorStop(1, 'rgba(235,245,255,0)');
      g.fillStyle = gr;
      g.fillRect(rx, ry, rw, rh);
    }
    // ice crystals growing in from the edges
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 1.5;
    const branch = (x, y, a, len, depth) => {
      if (depth <= 0 || len < 4) return;
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
      branch(x2, y2, a + rand(0.4, 0.9), len * 0.6, depth - 1);
      branch(x2, y2, a - rand(0.4, 0.9), len * 0.6, depth - 1);
      branch(x2, y2, a + rand(-0.2, 0.2), len * 0.7, depth - 1);
    };
    for (let i = 0; i < 70; i++) {
      const side = i % 4, u = Math.random();
      const [x, y, a] = side === 0 ? [u * W, 0, Math.PI / 2] : side === 1 ? [W, u * H, Math.PI] : side === 2 ? [u * W, H, -Math.PI / 2] : [0, u * H, 0];
      branch(x, y, a + rand(-0.5, 0.5), rand(25, 55), 4);
    }
    return (this._frost = c);
  }

  goldFrame() {
    if (this._gold) return this._gold;
    const { W, H } = this, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const gold = (x0, y0, x1, y1) => {
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, '#8a6a1f'); gr.addColorStop(0.3, '#f7dc8a'); gr.addColorStop(0.5, '#c9a243');
      gr.addColorStop(0.7, '#fff0b8'); gr.addColorStop(1, '#8a6a1f');
      return gr;
    };
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, 0, W, 12); g.fillRect(0, H - 12, W, 12); g.fillRect(0, 0, 12, H); g.fillRect(W - 12, 0, 12, H);
    for (const [inset, w] of [[14, 6], [30, 2]]) {
      g.strokeStyle = gold(0, 0, W, H);
      g.lineWidth = w;
      g.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    }
    // corner flourishes
    for (const [cx, cy, sx, sy] of [[0, 0, 1, 1], [W, 0, -1, 1], [W, H, -1, -1], [0, H, 1, -1]]) {
      g.save();
      g.translate(cx, cy); g.scale(sx, sy);
      g.strokeStyle = gold(0, 0, 120, 120);
      g.fillStyle = gold(0, 0, 120, 120);
      g.lineWidth = 4;
      g.beginPath(); g.arc(30, 30, 16, 0, 6.283); g.stroke();
      g.beginPath(); g.arc(30, 30, 6, 0, 6.283); g.fill();
      for (const [a, b] of [[1, 0], [0, 1]]) {
        g.beginPath();
        g.moveTo(30 + a * 16, 30 + b * 16);
        g.bezierCurveTo(30 + a * 60, 30 + b * 60 - a * 30 + b * 0, 30 + a * 90 + b * 20, 30 + b * 90 + a * 20, 30 + a * 120 + b * 6, 30 + b * 120 + a * 6);
        g.stroke();
      }
      g.restore();
    }
    return (this._gold = c);
  }

  // ---------------------------------------------------------------- welcome
  showWelcome() {
    const c = this.cfg, text = welcomeText(c), from = c.welcomeFrom || 'FROM NIKITA';
    this.welcome = { t: 0, out: 0, hold: 0, text, from, nye: isNye(c), dots: this.sampleText(text, isNye(c)), snow: [], sparks: [] };
  }

  hideWelcome() {
    const w = this.welcome;
    if (!w || w.out) return;
    w.out = 0.001;
    sfx.play('sparkle');
    sfx.play('whoosh', { vol: 0.6 });
    // a burst of sparks from the letters
    w.sparks = Array.from({ length: 260 }, () => {
      const d = w.dots[(Math.random() * w.dots.length) | 0], a = Math.random() * 6.283, v = rand(150, 750);
      return { x: d.x, y: d.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: d.c };
    });
    this.app.backdrop.splash(0.5, 0.5, 2.5, 3);
  }

  // Points of light that spell the text, twice: one copy facing each long side.
  // They are drawn once into three layers that twinkle out of step, so a frame costs three image draws.
  sampleText(text, nye) {
    const { W, H } = this, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    let fs = 150;
    const font = (n) => `900 ${n}px Georgia, "Times New Roman", serif`;
    g.font = font(fs);
    while (fs > 60 && g.measureText(text).width > W - 260) g.font = font(--fs);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(text, W / 2, H / 2 + 175);
    g.save(); g.translate(W / 2, H / 2 - 175); g.rotate(Math.PI); g.fillText(text, 0, 0); g.restore();
    const data = g.getImageData(0, 0, W, H).data, dots = [], step = 7;
    for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
      if (data[(y * W + x) * 4 + 3] > 140) dots.push({ x, y, c: nye
        ? (Math.random() < 0.22 ? '255,255,255' : Math.random() < 0.15 ? '255,170,200' : '255,210,110')
        : (Math.random() < 0.2 ? '255,90,90' : Math.random() < 0.25 ? '120,255,160' : '255,220,140') });
    }
    this._welcomeLayers = [0, 1, 2].map((k) => {
      const L = document.createElement('canvas');
      L.width = W; L.height = H;
      const lg = L.getContext('2d');
      lg.globalCompositeOperation = 'lighter';
      dots.forEach((d, i) => {
        if (i % 3 !== k) return;
        lg.drawImage(glowSprite(d.c, 32), d.x - 8, d.y - 8, 16, 16);
        lg.fillStyle = `rgba(${d.c},1)`;
        lg.beginPath(); lg.arc(d.x, d.y, 2.3, 0, 6.283); lg.fill();
      });
      return L;
    });
    return dots;
  }

  updateWelcome(dt, field) {
    const w = this.welcome;
    w.t += dt;
    if (w.out) {
      for (const s of w.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.97; s.vy *= 0.97; }
      if ((w.out += dt) > 1.4) this.welcome = null;
      return;
    }
    w.hold = field.touches.length ? w.hold + dt : 0;
    if (w.hold > 0.25 && w.t > 0.8) this.hideWelcome();
    if (Math.random() < 0.6) w.snow.push({ x: rand(0, this.W), y: -10, v: rand(40, 110), r: rand(1.5, 4), s: rand(0, 6) });
    for (const f of w.snow) { f.y += f.v * dt; f.x += Math.sin(this.time + f.s) * 15 * dt; }
    w.snow = w.snow.filter((f) => f.y < this.H + 10);
  }

  renderWelcome(ctx) {
    const w = this.welcome;
    if (!w) return;
    const { W, H } = this, out = w.out, k = out ? Math.min(1, out / 1.4) : 0;
    const a = out ? 1 - k : Math.min(1, w.t / 1.0);
    ctx.save();
    ctx.globalAlpha = a * 0.88;
    ctx.fillStyle = '#04070f';
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = a;
    if (w.nye) {
      // gold and silver glitter tumbling instead of snow
      for (const f of w.snow) {
        ctx.fillStyle = f.s > 3 ? 'rgba(255,214,120,0.9)' : 'rgba(235,235,250,0.85)';
        const fl = Math.abs(Math.sin(this.time * 4 + f.s * 3));
        ctx.fillRect(f.x - f.r * 1.4, f.y - f.r * fl, f.r * 2.8, f.r * 2 * fl + 0.6);
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      for (const f of w.snow) { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill(); }
    }
    ctx.globalCompositeOperation = 'lighter';
    // lights switch on from left to right, then twinkle in three groups; on exit they zoom and fade
    const reveal = out ? W : Math.min(1, w.t / 1.4) * W;
    const z = 1 + k * 0.25, beat = groove.on ? groove.bass * 0.5 : 0;
    this._welcomeLayers.forEach((L, i) => {
      ctx.globalAlpha = a * Math.min(1, 0.6 + 0.4 * Math.sin(this.time * 2.4 + i * 2.1) + beat);
      if (reveal < 2) return;
      const sw = reveal;
      ctx.drawImage(L, 0, 0, sw, H, W / 2 - (W / 2) * z, H / 2 - (H / 2) * z, sw * z, H * z);
    });
    if (out) {
      ctx.globalAlpha = 1 - k;
      for (const s of w.sparks) ctx.drawImage(glowSprite(s.c, 32), s.x - 7, s.y - 7, 14, 14);
    }
    ctx.globalAlpha = a;
    ctx.globalCompositeOperation = 'source-over';
    textBothSides(ctx, w.from.toUpperCase(), W / 2, H / 2, 70, { font: 'italic 700 46px Georgia, serif', color: '#ffe6a8', glow: 'rgba(255,200,90,0.9)' });
    ctx.globalAlpha = a * (0.55 + 0.45 * Math.sin(this.time * 3));
    textBothSides(ctx, 'touch anywhere to start', W / 2, H / 2, 330, { font: '600 26px system-ui, sans-serif', color: 'rgba(230,240,255,0.9)' });
    ctx.restore();
  }

  // ---------------------------------------------------------------- cup buddies
  // In ambient scenes that don't draw anything for cups (no static cupArt), each cup gets a little
  // friend that sits beside it, bops to the music, and waves goodbye when the cup is picked up.
  updateBuddies(dt) {
    const S = this.app.scene.constructor;
    if (S.cupArt || (S.kind || 'ambient') !== 'ambient' || this.cfg.cupBuddies === false) { this.buddies.clear(); return; }
    for (const c of this.app.cups.cups) {
      if (!this.buddies.has(c.id)) {
        const sprites = ['snowman.png', 'penguin.png', 'penguin-chick.png'];
        this.buddies.set(c.id, { id: c.id, img: loadImage(sprites[c.id % sprites.length]), x: c.x, y: c.y, t: 0, gone: 0, side: c.y < 0.5 ? -1 : 1 });
        sfx.play('pop', { x: c.x, vol: 0.3, pitch: 1.4 });
      }
    }
    for (const [id, b] of this.buddies) {
      b.t += dt;
      const c = this.app.cups.cups.find((q) => q.id === id);
      if (c) { b.x = c.x; b.y = c.y; }
      if (b.gone && (b.gone += dt) > 1.2) this.buddies.delete(id);
    }
  }

  renderBuddies(ctx) {
    for (const b of this.buddies.values()) {
      if (!b.img.ready) continue;
      const x = b.x * this.W + 78, y = b.y * this.H, k = Math.min(1, b.t * 4);
      const hop = groove.on ? groove.bass * 14 : Math.abs(Math.sin(b.t * 2.2)) * 4;
      const leave = b.gone ? b.gone / 1.2 : 0;
      const s = 80 * k * (1 + leave * 0.6);
      ctx.save();
      ctx.globalAlpha = 1 - leave;
      ctx.translate(x, y - hop * (b.side > 0 ? 1 : -1) - leave * 60 * b.side);
      ctx.rotate(b.side > 0 ? 0 : Math.PI); // feet toward the nearest long side
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(4, 6 + hop, s * 0.35, s * 0.18, 0, 0, 6.283); ctx.fill();
      ctx.drawImage(b.img, -s / 2, -s / 2, s, s);
      if (b.gone) {
        ctx.fillStyle = '#fff';
        ctx.font = '900 34px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('bye!', 0, -s * 0.7);
      }
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------- watchdog + speed check
  updateWatchdog(dt) {
    const app = this.app;
    if (this.bench || this.trans || this.sceneTime < 4 || document.hidden) return;
    this.slowFor = app.fps < 32 ? this.slowFor + dt : Math.max(0, this.slowFor - dt * 2);
    if (this.slowFor > 6 && !app.lite) {
      const id = app.scene.constructor.id;
      (this.cfg.lite ||= {})[id] = true;
      app.saveConfig();
      app.applyLite();
      app.ui.toast('Running this scene lighter so it stays smooth');
      this.slowFor = 0;
    }
  }

  // A scene threw: remember it; three errors within 5 s skips to the next ambient scene.
  sceneError(err) {
    const now = this.time;
    this.errors = this.errors.filter((t) => now - t < 5);
    this.errors.push(now);
    if (this.errors.length === 1) console.error('Scene error:', err);
    if (this.errors.length >= 3) {
      this.errors = [];
      this.app.ui.toast(`${this.app.scene.constructor.title} hit a problem: moving on`);
      this.nextAmbient();
    }
  }

  startBench() {
    const app = this.app;
    this.bench = { i: 0, t: 0, frames: 0, sum: 0, results: {}, prev: app.sceneIndex, prevLite: { ...(this.cfg.lite || {}) } };
    this.cfg.lite = {};
    app._applyScene(0);
  }

  updateBench(dt) {
    const b = this.bench;
    if (!b || b.done) return;
    const app = this.app;
    b.t += dt;
    if (b.t > 1.2) { b.frames++; b.sum += app._rawDt || dt; }
    if (b.t > 4.2) {
      const fps = b.frames / Math.max(0.001, b.sum);
      b.results[app.sceneList[b.i].id] = Math.round(fps);
      b.i++; b.t = 0; b.frames = 0; b.sum = 0;
      if (b.i >= app.sceneList.length) return this.finishBench();
      app._applyScene(b.i);
    }
  }

  finishBench() {
    const b = this.bench, app = this.app, lite = {};
    for (const [id, fps] of Object.entries(b.results)) if (fps < 45) lite[id] = true;
    this.cfg.perf = b.results;
    this.cfg.lite = lite;
    app.saveConfig();
    b.done = true;
    b.shownAt = this.time;
    app._applyScene(b.prev);
  }

  renderBench(ctx) {
    const b = this.bench;
    if (!b) return;
    const app = this.app, { W, H } = this;
    ctx.save();
    if (!b.done) {
      glassPanel(ctx, W / 2 - 330, H / 2 - 70, 660, 140, { r: UI.r.lg });
      ctx.fillStyle = UI.text;
      ctx.font = font(34, 800);
      ctx.textAlign = 'center';
      ctx.fillText(`Speed check ${b.i + 1} / ${app.sceneList.length}`, W / 2, H / 2 - 12);
      ctx.font = font(24, 500);
      ctx.fillStyle = UI.textDim;
      ctx.fillText(app.sceneList[b.i] ? app.sceneList[b.i].title : '', W / 2, H / 2 + 30);
      ctx.fillStyle = 'rgba(255,246,226,0.1)';
      ctx.beginPath(); ctx.roundRect(W / 2 - 280, H / 2 + 48, 560, 8, 4); ctx.fill();
      ctx.fillStyle = `rgb(${UI.gold})`;
      ctx.beginPath(); ctx.roundRect(W / 2 - 280, H / 2 + 48, Math.max(8, 560 * ((b.i + b.t / 4.2) / app.sceneList.length)), 8, 4); ctx.fill();
    } else {
      const res = Object.entries(b.results), slow = res.filter(([, f]) => f < 45);
      glassPanel(ctx, W / 2 - 520, 90, 1040, H - 180, { r: UI.r.xl, alpha: 0.93 });
      ctx.fillStyle = UI.text;
      ctx.textAlign = 'left';
      ctx.font = font(36, 800);
      ctx.fillText('Speed check results', W / 2 - 480, 150);
      ctx.font = font(22, 500);
      ctx.fillStyle = UI.textDim;
      ctx.fillText(slow.length ? `${slow.length} scene${slow.length > 1 ? 's' : ''} below 45 fps now run in lite mode. Touch or press any key to close.` : 'Everything runs smoothly. Touch or press any key to close.', W / 2 - 480, 188);
      res.forEach(([id, fps], i) => {
        const S = app.sceneList.find((q) => q.id === id), col = i % 3, row = Math.floor(i / 3);
        const x = W / 2 - 480 + col * 330, y = 232 + row * 41;
        ctx.fillStyle = fps >= 50 ? `rgb(${UI.green})` : fps >= 40 ? `rgb(${UI.gold})` : `rgb(${UI.pink})`;
        ctx.font = font(22, 800);
        ctx.fillText(`${fps}`, x, y);
        ctx.fillStyle = UI.text;
        ctx.font = font(22, 500);
        ctx.fillText(S ? S.title : id, x + 56, y);
      });
    }
    ctx.restore();
  }

  closeBench() { if (this.bench && this.bench.done) this.bench = null; }

  // ---------------------------------------------------------------- calm mode
  toggleCalm() {
    const app = this.app;
    if (this.calm) {
      const c = this.calm;
      this.calm = null;
      if (c.music) app.setMusicSource(app.config.musicSource || 'mic');
      app._applyScene(c.scene);
      app.ui.toast('Calm mode off');
      return;
    }
    this.calm = { scene: app.sceneIndex, music: !!app.config.musicMode };
    if (app.config.musicMode) app.setMusicSource('off');
    const i = app.sceneList.findIndex((S) => S.id === (app.config.calmScene || 'aurora'));
    if (i >= 0) app._applyScene(i);
    app.tableui.close();
    app.ui.toast('Calm mode: press P again to go back');
  }
}

// The welcome message: the saved one, or the theme's default (an old saved "HAPPY HOLIDAYS" follows the theme).
export function welcomeText(c) {
  const nye = isNye(c), t = (c.welcomeText || '').trim();
  if (!t || (nye && t.toUpperCase() === 'HAPPY HOLIDAYS') || (!nye && t.toUpperCase() === 'HAPPY NEW YEAR')) return nye ? 'HAPPY NEW YEAR' : 'HAPPY HOLIDAYS';
  return t;
}
