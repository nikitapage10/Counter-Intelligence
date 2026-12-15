// PARTY STATS
// The night in numbers, for the end of the party: a slideshow drawn for both sides of the island
// (upright on the near half, turned on the far half). Slides: tonight so far, most played, champions,
// MVPs, best moments, fun counters, guest book (messages + photos). Numbers count up as a slide comes
// in, fireworks pop now and then, and a tap on the table skips to the next slide.
// Data comes from app.stats (web/js/stats.js).

import { Sparkles, rand, clamp, glowSprite } from '../fx.js';
import { sfx } from '../sfx.js';

const FONT = 'system-ui, "Segoe UI", Arial, "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
const f = (px, w = 800) => `${w} ${Math.round(px)}px ${FONT}`;
const SLIDE = 9;
const BOX = { w: 1560, h: 330 };
const GOLD = '#ffd36a';
const COLS = ['255,90,110', '90,230,150', '110,180,255', '255,205,80', '200,140,255', '255,150,80'];

function fmtDur(sec) {
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}
function fmtClock(ms) {
  const d = new Date(ms);
  let h = d.getHours();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${ap}`;
}
function ellipsize(ctx, s, maxW) {
  s = String(s);
  if (ctx.measureText(s).width <= maxW) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

export default class PartyStatsScene {
  static id = 'partystats';
  static title = 'Party Stats';
  static kind = 'ambient';
  static backdrop = { image: 'bg-fireworks.jpg', fx: 'lantern', night: 0.5, dim: 1, snow: 0.05, veil: 0.32, atmos: [0.04, 0.03, 0.08], vignette: 0.55, glow: [1.1, 1, 0.95] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.fx = new Sparkles();
    this.glow = glowSprite('255,220,150', 128);
    this.reset();
  }

  reset() {
    this.time = 0;
    this.slides = this.build();
    this.i = 0;
    this.slideT = 0;
    this.prev = null; // { slide, t } fading out
    this.nextPop = 1.2;
    this.tapCool = 0;
    this.wasTouching = false;
  }

  // ---------------------------------------------------------------- data -> slides

  build() {
    const st = this.app.stats;
    if (!st) return [{ kind: 'empty' }];
    const t = st.totals(), out = [];
    const tiles = [
      { n: t.partySec, label: 'of party', fmt: fmtDur, always: true },
      { n: t.games, label: 'games played' },
      { n: t.cupsSunk, label: 'cups sunk (Pong)' },
      { n: t.taps, label: 'table taps', always: true },
      { n: t.messages, label: 'guest messages' },
      { n: t.photos, label: 'photos shared' },
      { n: t.scenesSeen, label: 'scenes visited' },
      { n: Math.round(t.musicSec / 60), label: 'minutes of beats' },
    ].filter((x) => x.always || x.n > 0).slice(0, 6);
    out.push({ kind: 'tonight', title: `TONIGHT · SINCE ${fmtClock(t.start)}`, tiles });
    const top = st.topScenes(5);
    if (top.length >= 2) out.push({ kind: 'bars', title: 'MOST PLAYED', rows: top });
    const res = st.d.results.slice(-5).reverse();
    if (res.length) out.push({ kind: 'champs', title: 'CHAMPIONS', rows: res.map((r) => ({ game: st.titleOf(r.game), winner: r.winner, detail: r.detail })), teams: st.topTeams(3) });
    const mvp = st.topPlayers(3);
    if (mvp.length) out.push({ kind: 'mvp', title: 'MVPs OF THE NIGHT', rows: mvp });
    const hl = st.d.highlights.slice();
    if (hl.length) {
      // the newest moment plus two random older ones
      const pick = [hl.pop()];
      while (pick.length < 3 && hl.length) pick.push(hl.splice(Math.floor(Math.random() * hl.length), 1)[0]);
      out.push({ kind: 'moments', title: 'BEST MOMENTS', rows: pick.map((h) => ({ text: h.text, game: st.titleOf(h.game) })) });
    }
    const counters = Object.values(st.d.counters || {}).filter((c) => c.n > 0).sort((a, b) => b.n - a.n).slice(0, 4);
    if (counters.length) out.push({ kind: 'tonight', title: 'BY THE NUMBERS', tiles: counters.map((c) => ({ n: c.n, label: c.label })) });
    const net = this.app.net;
    const msgs = net ? net.messages.slice(-2).reverse() : [];
    const pics = net ? net.photos.filter((p) => p.img).slice(-5) : [];
    if (t.messages || t.photos || msgs.length || pics.length) {
      out.push({ kind: 'guests', title: 'GUEST BOOK', msgs, pics, senders: st.topSenders(1), counts: [Math.max(t.messages, net ? net.messages.length : 0), Math.max(t.photos, net ? net.photos.length : 0)] });
    }
    if (out.length === 1 && st.empty) return [{ kind: 'empty', tiles }];
    return out;
  }

  // ---------------------------------------------------------------- update

  update(dt, field) {
    this.time += dt;
    this.slideT += dt;
    this.tapCool -= dt;
    if (this.prev) { this.prev.t += dt; if (this.prev.t > 0.45) this.prev = null; }
    const touching = field && field.touches.length > 0;
    if (touching && !this.wasTouching && this.tapCool <= 0) {
      const p = field.touches[0];
      this.fx.burst(p.x * this.W, p.y * this.H, { count: 40, color: COLS[Math.floor(rand(0, COLS.length))], speed: 420, life: 1, size: 20 });
      if (this.slideT > 1.5) this.advance();
      this.tapCool = 1.2;
    }
    this.wasTouching = touching;
    if (this.slideT > SLIDE) this.advance();
    // fireworks between the two halves of the table, louder with the music
    this.nextPop -= dt * (this.app.music ? 1 + this.app.music.bass * 2 : 1);
    if (this.nextPop <= 0) {
      this.nextPop = rand(0.8, 2.2);
      this.pop(rand(120, this.W - 120), rand(this.H * 0.38, this.H * 0.62));
    }
    this.fx.update(dt);
  }

  pop(x, y) {
    const c = COLS[Math.floor(rand(0, COLS.length))];
    this.fx.burst(x, y, { count: 60, color: c, speed: 520, life: 1.4, size: 22, gravity: 160 });
    this.fx.ring(x, y, { color: c, radius: 200, life: 0.8, width: 6 });
    this.app.backdrop?.splash(x / this.W, y / this.H, 0.8, 1.5);
    sfx.play('pop', { x: x / this.W, vol: 0.15, pitch: rand(0.7, 1.2) });
  }

  advance() {
    this.prev = { slide: this.slides[this.i], t: 0, k: this.slideT };
    this.i++;
    if (this.i >= this.slides.length) { this.slides = this.build(); this.i = 0; }
    this.slideT = 0;
    sfx.play('whoosh', { vol: 0.25 });
  }

  // ---------------------------------------------------------------- render

  render(ctx) {
    const { W, H } = this;
    // soft dark band behind each half so text reads on the photo
    ctx.save();
    for (const y of [H * 0.25, H * 0.75]) {
      const g = ctx.createLinearGradient(0, y - 230, 0, y + 230);
      g.addColorStop(0, 'rgba(5,6,18,0)'); g.addColorStop(0.25, 'rgba(5,6,18,0.55)'); g.addColorStop(0.75, 'rgba(5,6,18,0.55)'); g.addColorStop(1, 'rgba(5,6,18,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y - 230, W, 460);
    }
    ctx.restore();
    this.fx.render(ctx);
    const cur = this.slides[this.i];
    for (const side of [0, 1]) {
      ctx.save();
      if (side === 0) ctx.translate(W / 2, H * 0.75 - 12);
      else { ctx.translate(W / 2, H * 0.25 + 12); ctx.rotate(Math.PI); }
      if (this.prev) {
        const a = 1 - this.prev.t / 0.45;
        ctx.save(); ctx.globalAlpha = clamp(a, 0, 1); ctx.translate(-120 * (1 - a), 0);
        this.drawSlide(ctx, this.prev.slide, this.prev.k);
        ctx.restore();
      }
      const a = clamp((this.slideT - 0.3) / 0.5, 0, 1), e = 1 - (1 - a) ** 3;
      ctx.save(); ctx.globalAlpha = a; ctx.translate(140 * (1 - e), 0);
      this.drawSlide(ctx, cur, this.slideT);
      ctx.restore();
      ctx.restore();
    }
    // progress dots on each side
    const n = this.slides.length;
    if (n > 1) {
      for (const side of [0, 1]) {
        ctx.save();
        if (side === 0) ctx.translate(W / 2, H * 0.75 + BOX.h / 2 + 12); else { ctx.translate(W / 2, H * 0.25 - BOX.h / 2 - 12); ctx.rotate(Math.PI); }
        for (let k = 0; k < n; k++) {
          ctx.fillStyle = k === this.i ? GOLD : 'rgba(255,255,255,0.3)';
          ctx.beginPath(); ctx.arc((k - (n - 1) / 2) * 22, 0, k === this.i ? 6 : 4, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  // one slide in local coords: (0,0) is the middle of a BOX.w x BOX.h area, text upright
  drawSlide(ctx, s, t) {
    if (!s) return;
    const hw = BOX.w / 2, top = -BOX.h / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (s.title || s.kind === 'empty') {
      ctx.font = f(34, 900);
      ctx.fillStyle = GOLD;
      ctx.shadowColor = 'rgba(255,190,80,0.7)'; ctx.shadowBlur = 18;
      const title = s.kind === 'empty' ? 'PARTY STATS' : s.title;
      ctx.fillText(title.split('').join(String.fromCharCode(8202)), 0, top + 24);
      ctx.shadowBlur = 0;
    }
    const count = (n) => Math.round(n * clamp((t - 0.3) / 1.3, 0, 1) ** 0.6);
    if (s.kind === 'tonight' || s.kind === 'empty') {
      const tiles = s.tiles || [];
      const n = Math.max(1, tiles.length), w = Math.min(300, BOX.w / n);
      tiles.forEach((tile, k) => {
        const x = (k - (n - 1) / 2) * w, rgb = COLS[k % COLS.length];
        const pop = clamp((t - 0.15 * k) / 0.5, 0, 1);
        ctx.save();
        ctx.translate(x, 30);
        ctx.scale(0.7 + 0.3 * pop, 0.7 + 0.3 * pop);
        ctx.globalAlpha *= pop;
        ctx.fillStyle = `rgba(${rgb},0.14)`;
        ctx.strokeStyle = `rgba(${rgb},0.75)`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.roundRect(-w / 2 + 14, -110, w - 28, 220, 26); ctx.fill(); ctx.stroke();
        const v = tile.fmt ? tile.fmt(count(tile.n)) : count(tile.n).toLocaleString();
        ctx.fillStyle = '#fff';
        ctx.shadowColor = `rgba(${rgb},0.9)`; ctx.shadowBlur = 22;
        ctx.font = f(String(v).length > 5 ? 52 : 70, 900);
        ctx.fillText(v, 0, -22);
        ctx.shadowBlur = 0;
        ctx.font = f(24, 700);
        ctx.fillStyle = 'rgba(235,240,255,0.88)';
        ctx.fillText(ellipsize(ctx, tile.label, w - 50), 0, 62);
        ctx.restore();
      });
      if (s.kind === 'empty') {
        ctx.font = f(26, 600); ctx.fillStyle = 'rgba(235,240,255,0.8)';
        ctx.fillText('Play some games: winners, MVPs and best moments show up here', 0, BOX.h / 2 - 6);
      }
    } else if (s.kind === 'bars') {
      const max = s.rows[0].sec, rh = 52, y0 = top + 82;
      s.rows.forEach((r, k) => {
        const y = y0 + k * rh, rgb = COLS[k % COLS.length];
        const grow = clamp((t - 0.2 - k * 0.12) / 0.9, 0, 1), e = 1 - (1 - grow) ** 3;
        ctx.textAlign = 'right'; ctx.font = f(30, 800); ctx.fillStyle = '#fff';
        ctx.fillText(ellipsize(ctx, r.title, 380), -hw + 420, y);
        const bw = (BOX.w - 640) * (r.sec / max) * e;
        const g = ctx.createLinearGradient(-hw + 440, 0, -hw + 440 + bw, 0);
        g.addColorStop(0, `rgba(${rgb},0.55)`); g.addColorStop(1, `rgba(${rgb},1)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.roundRect(-hw + 440, y - 17, Math.max(8, bw), 34, 17); ctx.fill();
        ctx.textAlign = 'left'; ctx.font = f(26, 700); ctx.fillStyle = 'rgba(235,240,255,0.9)';
        ctx.fillText(fmtDur(Math.max(60, r.sec)), -hw + 456 + bw, y + 1);
      });
    } else if (s.kind === 'champs') {
      const rows = s.rows.slice(0, s.teams.length ? 4 : 5), rh = 50, y0 = top + 80;
      const listW = s.teams.length ? BOX.w - 420 : BOX.w;
      const lx = -hw + 10;
      rows.forEach((r, k) => {
        const y = y0 + k * rh, a = clamp((t - 0.2 - k * 0.15) / 0.5, 0, 1);
        ctx.save(); ctx.globalAlpha *= a;
        ctx.textAlign = 'left';
        ctx.font = f(28, 700); ctx.fillStyle = 'rgba(235,240,255,0.75)';
        ctx.fillText(ellipsize(ctx, r.game, 330), lx, y);
        ctx.font = f(32, 900); ctx.fillStyle = '#fff';
        const win = r.winner && r.winner !== 'tie' ? `🏆 ${r.winner}` : 'Tie game';
        ctx.fillText(ellipsize(ctx, win, 420), lx + 350, y);
        ctx.font = f(26, 600); ctx.fillStyle = 'rgba(255,215,130,0.9)';
        ctx.fillText(ellipsize(ctx, r.detail || '', listW - 800), lx + 790, y + 1);
        ctx.restore();
      });
      if (s.teams.length) {
        const x = hw - 200;
        ctx.textAlign = 'center';
        ctx.font = f(24, 800); ctx.fillStyle = 'rgba(235,240,255,0.7)';
        ctx.fillText('MOST WINS', x, top + 80);
        s.teams.forEach((tm, k) => {
          ctx.font = f(k ? 32 : 42, 900); ctx.fillStyle = k ? '#fff' : GOLD;
          ctx.fillText(ellipsize(ctx, `${tm.name} · ${count(tm.wins)}`, 380), x, top + 132 + k * 54);
        });
      }
    } else if (s.kind === 'mvp') {
      const medals = ['🥇', '🥈', '🥉'], order = s.rows.length === 3 ? [1, 0, 2] : s.rows.map((_, k) => k);
      const w = 440;
      order.forEach((k, slot) => {
        const r = s.rows[k];
        if (!r) return;
        const x = (slot - (order.length - 1) / 2) * w, lift = k === 0 ? -26 : 0;
        const a = clamp((t - 0.3 - (2 - k) * 0.35) / 0.5, 0, 1);
        ctx.save(); ctx.globalAlpha *= a; ctx.translate(x, 40 + lift + 30 * (1 - a));
        ctx.font = f(k === 0 ? 84 : 66, 400); ctx.fillText(medals[k], 0, -70);
        ctx.font = f(k === 0 ? 50 : 40, 900); ctx.fillStyle = k === 0 ? GOLD : '#fff';
        ctx.shadowColor = 'rgba(255,200,90,0.6)'; ctx.shadowBlur = k === 0 ? 20 : 0;
        ctx.fillText(ellipsize(ctx, r.name, w - 40), 0, 12);
        ctx.shadowBlur = 0;
        ctx.font = f(26, 700); ctx.fillStyle = 'rgba(235,240,255,0.85)';
        const bits = [];
        if (r.pts) bits.push(`${count(r.pts)} pts`);
        if (r.wins) bits.push(`${count(r.wins)} win${r.wins === 1 ? '' : 's'}`);
        ctx.fillText(bits.join(' · '), 0, 62);
        ctx.restore();
      });
    } else if (s.kind === 'moments') {
      const rows = s.rows, rh = rows.length > 2 ? 82 : 100, y0 = top + 96;
      rows.forEach((r, k) => {
        const y = y0 + k * rh, a = clamp((t - 0.3 - k * 0.6) / 0.6, 0, 1);
        ctx.save(); ctx.globalAlpha *= a; ctx.translate(0, 16 * (1 - a));
        ctx.font = f(k === 0 ? 36 : 31, 800); ctx.fillStyle = '#fff';
        ctx.fillText(ellipsize(ctx, r.text.includes('"') ? r.text : `“${r.text}”`, BOX.w - 60), 0, y);
        ctx.font = f(22, 700); ctx.fillStyle = 'rgba(255,215,130,0.85)';
        ctx.fillText(r.game.toUpperCase(), 0, y + 34);
        ctx.restore();
      });
    } else if (s.kind === 'guests') {
      const [nm, np] = s.counts;
      ctx.font = f(30, 800); ctx.fillStyle = '#fff';
      const head = [nm ? `${count(nm)} message${nm === 1 ? '' : 's'}` : '', np ? `${count(np)} photo${np === 1 ? '' : 's'}` : '', s.senders[0] && s.senders[0].n > 1 ? `chattiest: ${s.senders[0].name}` : ''].filter(Boolean).join('  ·  ');
      ctx.fillText(head, 0, top + 74);
      const hasPics = s.pics.length > 0, msgW = hasPics ? BOX.w * 0.52 : BOX.w - 80;
      const mx = hasPics ? -hw + msgW / 2 + 10 : 0;
      s.msgs.forEach((m, k) => {
        const y = top + 140 + k * 86, a = clamp((t - 0.4 - k * 0.5) / 0.5, 0, 1);
        ctx.save(); ctx.globalAlpha *= a;
        ctx.font = f(30, 700); ctx.fillStyle = '#fff';
        ctx.fillText(ellipsize(ctx, `“${m.text}”`, msgW), mx, y);
        ctx.font = f(22, 700); ctx.fillStyle = 'rgba(255,215,130,0.9)';
        ctx.fillText(`— ${m.name || 'Guest'}`, mx, y + 32);
        ctx.restore();
      });
      if (hasPics) {
        const n = s.pics.length, ph = 190, x0 = hw - 330;
        s.pics.forEach((p, k) => {
          const a = clamp((t - 0.3 - k * 0.25) / 0.5, 0, 1);
          const img = p.img; if (!img || !img.naturalWidth) return;
          const ar = img.naturalWidth / img.naturalHeight, pw = ph * Math.min(1.4, Math.max(0.7, ar));
          const x = x0 + (k - (n - 1) / 2) * 70, y = 60 + (k % 2 ? 10 : -10), rot = (k - (n - 1) / 2) * 0.12;
          ctx.save(); ctx.globalAlpha *= a; ctx.translate(x, y); ctx.rotate(rot + (1 - a) * 0.4);
          ctx.fillStyle = '#fbf7ee'; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 16;
          ctx.fillRect(-pw / 2 - 8, -ph / 2 - 8, pw + 16, ph + 30);
          ctx.shadowBlur = 0;
          // cover-crop the photo into its frame
          const sw = img.naturalWidth, sh = img.naturalHeight, tr = pw / ph;
          let cw = sw, chh = sh;
          if (sw / sh > tr) cw = sh * tr; else chh = sw / tr;
          ctx.drawImage(img, (sw - cw) / 2, (sh - chh) / 2, cw, chh, -pw / 2, -ph / 2, pw, ph);
          ctx.restore();
        });
      }
    }
  }
}
