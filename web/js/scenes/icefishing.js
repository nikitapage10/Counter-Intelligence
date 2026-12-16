// ICE FISHING
// Clear black ice over a deep lake (ripple backdrop). Trout swim at different depths beneath the
// ice, rendered in 3D perspective: deep fish are smaller, bluer, blurrier and drift with parallax,
// shallow ones are sharp; their tails really bend as they swim. Touch the ice and nearby fish dart
// away. Cups cut fishing holes: fish gather and circle under them, the bobber twitches, and every so
// often a fish bites and LEAPS out of the hole in a full 3D arc with a splash. Bubbles rise from the
// deep and get trapped under the ice. Music: fish swim to the beat, bubbles burst on beats, and a
// drop sends the school into a whirl and fish leaping from every hole.
// Hands: HOVER a hand over the ice and a mittened hand appears holding a little jigging rod; a hole
// is drilled under its bobber and the nearest fish get curious, rise and circle it, nibbling.
// TOUCH = strike: the rod snaps back, a fish bursts out of the hole and dangles wriggling on the
// line while you hold; lift the hand and it drops back into the hole with a splash.

import { Sparkles, clamp, rand, textBothSides, loadImage } from '../fx.js';
import { sfx } from '../sfx.js';
import { proj, beatOf, makeCanvas, shadowSprite, sphereSprite, CAM_F } from './xmas-common.js';
import { Hands } from './hands.js';
import { isNye } from '../party.js';

const N_FISH = 15;
const HOLE_R = 112;
const AUGER_R = 50;           // the little hole drilled under a hovering hand's bobber
const BOB_LOCAL = [26, -215]; // bobber position relative to the hand (bottom-side frame, forward = -y)

export default class IceFishingScene {
  static id = 'icefishing';
  static cupArt = true;
  static title = 'Ice Fishing';
  static kind = 'ambient';
  static touchFx = { trails: false }; // the rod is the hand's feedback; no finger trails
  static backdrop = { image: 'bg-icefish.jpg', fx: 'ripple', refract: 0.75, snow: 0.22, veil: 0.32, atmos: [0.12, 0.22, 0.3], edgeFrost: 0.75, dim: 0.9 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.img = loadImage('fish.png');
    this.variants = null;
    this.fx = new Sparkles();
    this.reset();
  }

  reset() {
    this.time = 0;
    this.idle = 0;
    this.fish = Array.from({ length: N_FISH }, (_, i) => new Fish(this, i));
    this.holes = new Map();
    this.bubbles = [];
    this.trapped = [];
    this.cool = {};
    this.whirl = 0;
    this.hands = new Hands();
    this.rigs = new Map();   // hand id -> rod rig { hole, tip, strike, fish, ... }
    this.oldHoles = [];      // auger holes refreezing after the hand moved on
    this.catches = 0;
    this.toasts = [];
  }

  _sound(name, x, opts, cool) {
    if ((this.cool[name] || 0) > this.time) return;
    this.cool[name] = this.time + cool;
    sfx.play(name, { x, ...opts });
  }

  // Three looks for three depths: sharp, slightly soft + cool, deep (blurred, blue, dark).
  _makeVariants() {
    const img = this.img, S = 200;
    const mk = (blur, tint, a) => {
      const c = makeCanvas(S, S), g = c.getContext('2d');
      g.filter = blur ? `blur(${blur}px)` : 'none';
      g.drawImage(img, 10, 10, S - 20, S - 20);
      g.filter = 'none';
      if (tint) {
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = tint;
        g.globalAlpha = a;
        g.fillRect(0, 0, S, S);
      }
      return c;
    };
    this.variants = [mk(0, 'rgb(60,120,140)', 0.14), mk(1.5, 'rgb(40,90,110)', 0.35), mk(4, 'rgb(15,45,70)', 0.6)];
    this.leapImg = mk(0, null, 0);
  }

  update(dt, field) {
    this.time += dt;
    const { W, H } = this, beat = beatOf(this.app);
    if (!this.variants && this.img.ready) this._makeVariants();
    this.hands.update(dt, field, W, H);
    this.idle = this.hands.list.length ? 0 : this.idle + dt;
    this._updateRigs(dt);
    // fish only bolt from a hand that is down on the ice (not the rod hand's own hole)
    const touches = this.hands.list.filter((h) => h.state === 'touch').map((h) => ({ x: h.x, y: h.y }));

    if (beat.onBeat) {
      for (let k = 0; k < 3 + beat.bass * 6; k++) {
        const f = this.fish[Math.floor(Math.random() * this.fish.length)];
        this._bubble(f.x, f.y, f.z + 20, 3);
      }
      for (const b of this.trapped) b.pop = true;
    }
    if (beat.drop) {
      this.whirl = 4;
      for (const h of this.holes.values()) h.bite = 0.01;
      this._sound('splash', 0.5, { vol: 0.6, pitch: 0.8 }, 0.5);
    }
    this.whirl = Math.max(0, this.whirl - dt);

    for (const f of this.fish) f.update(dt, touches, beat);
    for (const t of this.toasts) t.t += dt;
    this.toasts = this.toasts.filter((t) => t.t < 1.8);

    // holes: bobber, bites
    for (const h of this.holes.values()) {
      h.grow = Math.min(1, h.grow + dt * 3);
      h.bob += dt;
      h.dip = Math.max(0, h.dip - dt * 2);
      h.bite -= dt;
      if (h.bite <= 0) {
        h.bite = rand(7, 15);
        // nearest free fish takes the bait
        let best = null, bd = 900;
        for (const f of this.fish) { const d = Math.hypot(f.x - h.x, f.y - h.y); if (f.state === 'swim' && d < bd) { bd = d; best = f; } }
        if (best) best.goBite(h);
        h.dip = 1;
      }
      if (Math.random() < dt * 0.8) h.dip = Math.max(h.dip, 0.35); // nibbles
    }
    for (const c of this.app.cups.cups) { const h = this.holes.get(c.id); if (h) { h.x = c.x * W; h.y = c.y * H; } }

    // bubbles rise from the deep; under the ice they spread out and stay a while
    if (Math.random() < dt * 2.5) { const f = this.fish[Math.floor(Math.random() * this.fish.length)]; this._bubble(f.x, f.y, f.z + 20, 1); }
    for (const b of this.bubbles) {
      b.z += b.vz * dt;
      b.x += Math.sin(this.time * 3 + b.w) * 12 * dt;
      if (b.z >= -6) { b.dead = true; this.trapped.push({ x: b.x, y: b.y, r: b.r, life: rand(4, 9), pop: false, a: 0 }); }
    }
    this.bubbles = this.bubbles.filter((b) => !b.dead);
    for (const b of this.trapped) {
      b.a = Math.min(1, b.a + dt * 3);
      b.life -= dt;
      if (b.pop) { b.life = 0; this.fx.ring(b.x, b.y, { color: '220,250,255', radius: 40 + b.r * 3, life: 0.4, width: 3 }); }
      for (const t of touches) if (Math.hypot(t.x - b.x, t.y - b.y) < 90) b.pop = true;
    }
    this.trapped = this.trapped.filter((b) => b.life > 0);
    if (this.trapped.length > 90) this.trapped.splice(0, this.trapped.length - 90);
    this.fx.update(dt);
  }

  // ---------------------------------------------------------------- the rod hands

  // a point given in the hand's own frame (forward, toward the table centre, = -y)
  _local(h, lx, ly) {
    const rot = rotOf(h), c = Math.cos(rot), s = Math.sin(rot);
    return [h.x + lx * c - ly * s, h.y + lx * s + ly * c];
  }

  _newHole(x, y, R) {
    const rim = Array.from({ length: 22 }, () => rand(0.9, 1.12));
    const chips = Array.from({ length: 16 }, () => ({ a: rand(0, 6.28), r: rand(1.1, 1.6), s: rand(5, 13) * (R === HOLE_R ? 1 : 0.6) }));
    return { x, y, R, grow: 0, bob: rand(0, 6), dip: 0, bite: rand(3, 7), rim, chips, ba: rand(0, 6.28), bobR: R === HOLE_R ? 0.66 : 0.12, freeze: 0, jig: 0 };
  }

  _retire(ho) {
    ho.noBob = true;
    if (!this.oldHoles.includes(ho)) this.oldHoles.push(ho);
  }

  _updateRigs(dt) {
    const { W } = this, live = new Set();
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      const here = !h.fade;
      live.add(h.id);
      let r = this.rigs.get(h.id);
      if (!r) { r = { hole: null, strike: 0, fish: null, jig: rand(0, 6), tipX: h.x, tipY: h.y, a: 0, holding: false }; this.rigs.set(h.id, r); }
      r.h = h;
      r.a = Math.max(h.hover, h.press);
      r.jig += dt;
      r.strike = Math.max(0, r.strike - dt * 1.4);
      r.holding = here && h.state === 'touch';
      // the hand jigs the rod gently while hovering (a real ice-fishing move); a strike snaps it back
      r.jigY = Math.sin(r.jig * 4.2) * 8 * h.hover;
      r.tipL = [30 - (r.fish ? 6 : 0), -168 + r.jigY + r.strike * 60];
      [r.tipX, r.tipY] = this._local(h, r.tipL[0], r.tipL[1]);
      const [bx, by] = this._local(h, BOB_LOCAL[0], BOB_LOCAL[1]);
      // drill a hole under the bobber once the hand is there; a fresh one when it moves on
      if (here && r.a > 0.3 && !r.fish) {
        const ho = r.hole;
        if (!ho || Math.hypot(ho.x - bx, ho.y - by) > 115) {
          if (ho) this._retire(ho);
          r.hole = this._newHole(bx, by, AUGER_R);
          this.fx.burst(bx, by, { count: 14, color: '235,248,255', speed: 160, size: 10, life: 0.5 });
          this._sound('ice', bx / W, { vol: 0.25, pitch: 1.5 }, 0.35);
        }
      }
      const ho = r.hole;
      if (ho) {
        ho.grow = Math.min(1, ho.grow + dt * 2.5);
        ho.bob += dt;
        ho.dip = Math.max(0, ho.dip - dt * 2.5);
        ho.jig = r.jigY;
        // nibbles: a curious fish right underneath tugs the bobber
        if (!r.fish && Math.random() < dt * 2 && this.fish.some((f) => f.lure === ho && Math.hypot(f.x - ho.x, f.y - ho.y) < 120)) {
          ho.dip = Math.max(ho.dip, rand(0.45, 0.9));
          this.fx.ring(ho.x, ho.y, { color: '210,240,255', radius: 60, life: 0.5, width: 2 });
        }
      }
      if (h.tapped) this._strike(r, bx, by);
    }
    for (const [id, r] of this.rigs) {
      if (live.has(id)) continue;
      r.holding = false;
      r.a = 0;
      if (r.hole && !r.fish) this._retire(r.hole);
      if (!r.fish) this.rigs.delete(id);
    }
    // abandoned holes freeze over
    for (const o of this.oldHoles) { o.freeze += dt / 3.5; o.bob += dt; }
    this.oldHoles = this.oldHoles.filter((o) => o.freeze < 1);
    // curiosity: the nearest free fish come up to look at each bobber
    for (const f of this.fish) f.lure = null;
    for (const r of this.rigs.values()) {
      if (!r.hole || r.fish || r.a < 0.2) continue;
      const ho = r.hole;
      this.fish.filter((f) => f.state === 'swim' && !f.lure && f.fear < 0.4)
        .map((f) => [f, Math.hypot(f.x - ho.x, f.y - ho.y)])
        .filter(([, d]) => d < 700)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 4)
        .forEach(([f]) => { f.lure = ho; });
    }
  }

  // touch: strike! the most curious fish (or the nearest) is hooked and pulled out of the hole
  _strike(r, bx, by) {
    r.strike = 1;
    if (!r.hole) { r.hole = this._newHole(bx, by, AUGER_R); r.hole.grow = 0.7; }
    const ho = r.hole;
    ho.dip = 1;
    if (r.fish) return;
    let best = null, bd = Infinity;
    for (const f of this.fish) {
      if (f.state !== 'swim' && f.state !== 'bite') continue;
      const d = Math.hypot(f.x - ho.x, f.y - ho.y) * (f.lure === ho ? 0.25 : 1);
      if (d < bd) { bd = d; best = f; }
    }
    this._sound('whoosh', ho.x / this.W, { vol: 0.35, pitch: 1.6 }, 0.15);
    if (!best) return;
    best.hook(r);
    r.fish = best;
    for (const f of this.fish) if (f !== best) f.scare(ho.x, ho.y, 260);
  }

  // the hooked fish broke the surface
  _caught(r) {
    const ho = r.hole;
    this.catches++;
    this.splash(ho.x, ho.y, 0.8);
    this._sound('chime', ho.x / this.W, { vol: 0.4, pitch: 1.2 + Math.random() * 0.3 }, 0.1);
    const nye = isNye(this.app.config);
    this.fx.burst(ho.x, ho.y, { count: 26, color: nye ? '255,215,120' : '255,245,200', speed: 300, size: 14, life: 1 });
    const [tx, ty] = this._local(r.h, 0, -360);
    const words = ['NICE CATCH!', 'FISH ON!', 'GOT ONE!', 'WHAT A TROUT!'];
    this.toasts.push({ x: tx, y: ty, rot: rotOf(r.h), t: 0, text: this.catches === 1 ? 'FIRST CATCH!' : words[this.catches % words.length] });
  }

  _renderRig(ctx, r) {
    const h = r.h, a = clamp(r.a, 0, 1);
    if (a < 0.02) return;
    const ho = r.hole, f = r.fish, rot = rotOf(h);
    // the fishing line: from the rod tip to the bobber, or taut to the hooked fish's mouth
    let lx = null, ly = null;
    if (f && f.state === 'caught' && f.stage !== 'dash' && f.headX != null) { lx = f.headX; ly = f.headY; }
    else if (ho && ho.bobX != null) { lx = ho.bobX; ly = ho.bobY; }
    ctx.save();
    ctx.globalAlpha = a;
    if (lx != null) {
      ctx.strokeStyle = 'rgba(245,250,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r.tipX, r.tipY);
      const slack = f ? 0 : 1, mx = (r.tipX + lx) / 2, my = (r.tipY + ly) / 2;
      ctx.quadraticCurveTo(mx + slack * 14, my + slack * 10, lx, ly);
      ctx.stroke();
    }
    // the rod: drawn in the hand's frame so it always points away from its owner
    const bend = r.strike * 22 + (f && f.state === 'caught' && f.stage === 'hang' ? 18 + Math.sin(f.ct * 9) * 6 : 0);
    const [tx, ty] = r.tipL;
    const rod = (ox, oy, dark, light) => {
      ctx.save();
      ctx.translate(h.x + ox, h.y + oy);
      ctx.rotate(rot);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(2, -64);
      ctx.quadraticCurveTo(10 + bend, (-64 + ty) / 2, tx, ty);
      ctx.strokeStyle = dark; ctx.lineWidth = 7; ctx.stroke();
      if (light) { ctx.strokeStyle = light; ctx.lineWidth = 2.5; ctx.stroke(); }
      ctx.restore();
    };
    // soft shadow on the ice (light from the upper left)
    ctx.globalAlpha = a * 0.25;
    rod(16, 20, '#000', null);
    ctx.drawImage(shadowSprite(), h.x - 60 + 16, h.y - 55 + 22, 120, 110);
    ctx.globalAlpha = a;
    rod(0, 0, '#1a2230', '#8a9bb8');
    ctx.translate(h.x, h.y);
    ctx.rotate(rot);
    ctx.fillStyle = '#ffcf5a';
    ctx.beginPath(); ctx.arc(tx, ty, 5, 0, 6.283); ctx.fill();
    const spr = mittenSprite(isNye(this.app.config));
    ctx.drawImage(spr, -spr.width / 2, -spr.height / 2 + 12);
    ctx.restore();
  }

  _bubble(x, y, z, n) {
    for (let i = 0; i < n; i++) this.bubbles.push({ x: x + rand(-15, 15), y: y + rand(-15, 15), z: Math.min(-40, z), vz: rand(120, 220), r: rand(4, 11), w: rand(0, 6) });
  }

  splash(x, y, big = 1) {
    this.app.backdrop.splash(x / this.W, y / this.H, 1.5 * big, 1.8 * big);
    this.fx.burst(x, y, { count: Math.round(40 * big), color: '210,240,255', speed: 380 * big, size: 20, life: 0.9 });
    this.fx.ring(x, y, { color: '210,240,255', radius: 180 * big, life: 0.8, width: 8 });
    this._sound('splash', x / this.W, { vol: 0.55 }, 0.15);
  }

  onEvent(name, e) {
    const { W, H } = this, x = (e.x ?? 0.5) * W, y = (e.y ?? 0.5) * H;
    if (name === 'cupAdded') {
      this.holes.set(e.id, this._newHole(x, y, HOLE_R));
      this.fx.burst(x, y, { count: 50, color: '230,248,255', speed: 300, size: 18, life: 0.8 });
      sfx.play('ice', { x: e.x, vol: 0.6, pitch: 0.7 });
    } else if (name === 'cupRemoved') {
      this.holes.delete(e.id);
      this.splash(x, y, 0.8);
    } else if (name === 'bounce') {
      this.splash(x, y, 0.7);
      for (const f of this.fish) f.scare(x, y, 400);
    }
  }

  render(ctx) {
    const { W, H } = this;
    // deep first; leaping fish are drawn after the ice details
    const sorted = [...this.fish].sort((a, b) => a.z - b.z);
    for (const b of this.bubbles) this._renderBubble(ctx, b);
    for (const f of sorted) if (f.state !== 'leap') f.render(ctx, W, H);
    // bubbles trapped under the ice
    ctx.save();
    for (const b of this.trapped) {
      ctx.globalAlpha = b.a * clamp(b.life, 0, 1) * 0.8;
      ctx.strokeStyle = 'rgba(225,245,255,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 1.6, 0, 6.283);
      ctx.stroke();
      ctx.fillStyle = 'rgba(200,235,255,0.25)';
      ctx.fill();
    }
    ctx.restore();
    for (const h of this.holes.values()) this._renderHole(ctx, h);
    for (const o of this.oldHoles) this._renderHole(ctx, o);
    for (const r of this.rigs.values()) if (r.hole) this._renderHole(ctx, r.hole);
    for (const f of sorted) if (f.state === 'leap' || f.state === 'caught') f.render(ctx, W, H);
    for (const r of this.rigs.values()) this._renderRig(ctx, r);
    this.fx.render(ctx);
    // catch toasts, facing the angler
    for (const t of this.toasts) {
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.rot);
      ctx.translate(0, -t.t * 40);
      const pop = 1 + Math.max(0, 0.25 - t.t) * 2;
      ctx.scale(pop, pop);
      ctx.globalAlpha = clamp(t.t * 6, 0, 1) * clamp((1.8 - t.t) * 2, 0, 1);
      ctx.font = '800 44px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(0,25,45,0.85)';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = isNye(this.app.config) ? '#ffd97a' : '#eaf8ff';
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }

    if (this.idle > 6 && this.time > 3) {
      const a = clamp((this.idle - 6) / 1.5, 0, 1) * (0.8 + 0.2 * Math.sin(this.time * 2));
      ctx.save();
      ctx.globalAlpha = a;
      const msg = Math.floor(this.time / 7) % 2 ? 'SET A CUP DOWN TO CUT A FISHING HOLE' : 'HOLD A HAND OVER THE ICE TO FISH · TOUCH TO STRIKE';
      textBothSides(ctx, msg, W / 2, H / 2, 372, { font: '700 32px system-ui, sans-serif', color: '#eaf8ff', glow: 'rgba(0,20,40,0.95)' });
      ctx.restore();
    }
  }

  _renderBubble(ctx, b) {
    const [x, y, k] = proj(this.W, this.H, b.x, b.y, b.z);
    ctx.save();
    ctx.globalAlpha = 0.25 + 0.5 * (1 + b.z / 600);
    ctx.strokeStyle = '#d8f4ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, b.r * k, 0, 6.283);
    ctx.stroke();
    ctx.restore();
  }

  _renderHole(ctx, h) {
    const { W, H } = this, fr = h.freeze || 0, R = (h.R || HOLE_R) * h.grow * (1 - fr * 0.35);
    if (R < 2) return;
    ctx.save();
    if (fr) ctx.globalAlpha = 1 - fr;
    // ice shavings piled around the hole
    for (const c of h.chips) {
      ctx.fillStyle = 'rgba(235,248,255,0.9)';
      ctx.beginPath();
      ctx.arc(h.x + Math.cos(c.a) * R * c.r, h.y + Math.sin(c.a) * R * c.r, c.s, 0, 6.283);
      ctx.fill();
    }
    // the cut: jagged rim
    const rimPath = new Path2D();
    h.rim.forEach((m, i) => {
      const a = (i / h.rim.length) * 6.283, px = h.x + Math.cos(a) * R * m, py = h.y + Math.sin(a) * R * m;
      i ? rimPath.lineTo(px, py) : rimPath.moveTo(px, py);
    });
    rimPath.closePath();
    ctx.lineWidth = 16;
    ctx.strokeStyle = 'rgba(240,250,255,0.95)';
    ctx.stroke(rimPath);
    ctx.save();
    ctx.clip(rimPath);
    // ice wall going down (the water sits 40px below, pulled toward the table centre)
    ctx.fillStyle = '#4b8aa0';
    ctx.fill(rimPath);
    const [wx, wy, wk] = proj(W, H, h.x, h.y, -60);
    const grd = ctx.createRadialGradient(wx, wy, 0, wx, wy, R * wk);
    grd.addColorStop(0, '#04161f');
    grd.addColorStop(0.75, '#0a3242');
    grd.addColorStop(1, '#1d5a70');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(wx, wy, R * wk * 0.96, 0, 6.283);
    ctx.fill();
    // slush and the bobber
    const bob = Math.sin(h.bob * 2.4) * 3 - h.dip * 10 + (h.jig || 0) * 0.6;
    const bR = h.bobR ?? 0.66, bx = wx + Math.cos(h.ba) * R * bR, by = wy + Math.sin(h.ba) * R * bR;
    h.bobX = bx; h.bobY = by + bob * 0.3;
    ctx.strokeStyle = `rgba(200,240,255,${0.35 + h.dip * 0.5})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, 16 + (h.bob * 30) % 26, 0, 6.283);
    ctx.stroke();
    ctx.restore();
    if (h.noBob) { ctx.restore(); return; }
    const s = 26 * (1 - h.dip * 0.4);
    ctx.drawImage(sphereSprite([230, 40, 40], 64, 0.7), bx - s / 2, by - s / 2 + bob * 0.3, s, s);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(bx, by + bob * 0.3, s * 0.2, 0, 6.283);
    ctx.fill();
    ctx.restore();
  }
}

const rotOf = (h) => h.edgeRot ?? h.rot;
const CAM_K = (z) => CAM_F / (CAM_F - z);

// A knitted mitten gripping a cork rod handle, seen from above, fingers toward -y. Cached.
const mittenCache = {};
function mittenSprite(nye) {
  const key = nye ? 'n' : 'x';
  if (mittenCache[key]) return mittenCache[key];
  const c = makeCanvas(140, 190), g = c.getContext('2d');
  g.translate(70, 95);
  const knit = nye ? '#1d2f63' : '#b3262e', knitD = nye ? '#121e44' : '#7d161c', cuff = nye ? '#e8c260' : '#f3efe6', cuffD = nye ? '#b48d2e' : '#c9c2b3';
  // cork handle passing through the fist
  g.fillStyle = '#c99a62';
  g.fillRect(-9, -80, 18, 150);
  g.fillStyle = 'rgba(110,70,30,0.5)';
  for (let i = 0; i < 40; i++) g.fillRect(-8 + Math.random() * 14, -78 + Math.random() * 146, 2, 2);
  // reel
  g.fillStyle = '#3a4252';
  g.beginPath(); g.arc(14, -56, 11, 0, 6.283); g.fill();
  g.fillStyle = '#9aa6bb';
  g.beginPath(); g.arc(14, -56, 5, 0, 6.283); g.fill();
  // mitten body
  g.lineWidth = 3;
  g.strokeStyle = knitD;
  g.fillStyle = knit;
  g.beginPath();
  g.ellipse(4, -2, 42, 50, 0, 0, 6.283);
  g.fill(); g.stroke();
  // thumb wrapping over the handle
  g.beginPath();
  g.ellipse(-30, -24, 15, 24, -0.5, 0, 6.283);
  g.fill(); g.stroke();
  // knit rows
  g.strokeStyle = 'rgba(0,0,0,0.22)';
  g.lineWidth = 2;
  for (let y = -40; y < 40; y += 10) {
    g.beginPath();
    for (let x = -32; x < 40; x += 8) { g.moveTo(x, y); g.lineTo(x + 4, y + 5); g.lineTo(x + 8, y); }
    g.stroke();
  }
  // snowflake / star motif
  g.strokeStyle = cuff;
  g.lineWidth = 3;
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI; g.beginPath(); g.moveTo(4 - Math.cos(a) * 13, -8 - Math.sin(a) * 13); g.lineTo(4 + Math.cos(a) * 13, -8 + Math.sin(a) * 13); g.stroke(); }
  // ribbed cuff toward the wrist
  g.fillStyle = cuff;
  g.strokeStyle = cuffD;
  g.beginPath();
  g.roundRect(-38, 38, 84, 34, 10);
  g.fill(); g.stroke();
  for (let x = -30; x < 44; x += 8) { g.beginPath(); g.moveTo(x, 42); g.lineTo(x, 68); g.stroke(); }
  // soft light from the upper left
  const hl = g.createRadialGradient(-14, -26, 4, -6, -10, 60);
  hl.addColorStop(0, 'rgba(255,255,255,0.28)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl;
  g.globalCompositeOperation = 'source-atop';
  g.fillRect(-70, -95, 140, 190);
  return (mittenCache[key] = c);
}

// ------------------------------------------------------------------ fish

class Fish {
  constructor(scene, i) {
    this.s = scene;
    const { W, H } = scene;
    this.x = rand(150, W - 150);
    this.y = rand(150, H - 150);
    this.depth = i < 5 ? rand(0.05, 0.3) : i < 10 ? rand(0.3, 0.6) : rand(0.6, 1);
    this.z = -60 - this.depth * 600;
    this.heading = rand(0, 6.28);
    this.base = rand(60, 95);
    this.speed = this.base;
    this.size = rand(205, 265);
    this.phase = rand(0, 6);
    this.state = 'swim';
    this.fear = 0;
    this.hole = null;
    this.orbit = Math.random() < 0.5 ? 1 : -1;
  }

  scare(x, y, r) {
    const dx = this.x - x, dy = this.y - y, d = Math.hypot(dx, dy) || 1;
    if (d > r || this.state === 'leap' || this.state === 'caught') return;
    this.heading = Math.atan2(dy, dx) + rand(-0.4, 0.4);
    this.fear = 1;
    if (this.state === 'bite') this.state = 'swim';
  }

  goBite(h) { this.state = 'bite'; this.target = h; }

  hook(rig) { this.state = 'caught'; this.stage = 'dash'; this.rig = rig; this.ct = 0; this.lure = null; this.fear = 0; }

  // where a hooked fish hangs: from the rod tip, body out beyond it (ahead of the hand, so the
  // hand never hides it). Returns the un-projected table point at height z whose projection lands there.
  _hang(z, sway) {
    const { W, H } = this.s, r = this.rig, h = r.h;
    const dx = r.tipX - h.x, dy = r.tipY - h.y, d = Math.hypot(dx, dy) || 1;
    const S = this.size * (CAM_K(z)) * 0.5;
    const px = r.tipX + (dx / d) * S * 0.8 + (-dy / d) * sway, py = r.tipY + (dy / d) * S * 0.8 + (dx / d) * sway;
    const k = CAM_K(z);
    return [W / 2 + (px - W / 2) / k, H / 2 + (py - H / 2) / k, Math.atan2(r.tipY - py, r.tipX - px)];
  }

  _caughtUpdate(dt) {
    const s = this.s, r = this.rig, ho = r.hole;
    this.ct += dt;
    this.phase += dt * 24; // frantic tail
    if (this.stage === 'dash') {
      // race to the hole under the ice
      const dx = ho.x - this.x, dy = ho.y - this.y, d = Math.hypot(dx, dy) || 1;
      this.heading = Math.atan2(dy, dx);
      const v = Math.min(d, 1400 * dt);
      this.x += (dx / d) * v; this.y += (dy / d) * v;
      this.z += (-40 - this.z) * Math.min(1, dt * 8);
      if (d < 24 || this.ct > 0.55) { this.stage = 'up'; this.ct = 0; this.ox = ho.x; this.oy = ho.y; s._caught(r); }
    } else if (this.stage === 'up') {
      // burst out of the hole, up onto the line
      const k = Math.min(1, this.ct / 0.5), e = 1 - (1 - k) ** 2;
      this.z = -40 + e * 260 + Math.sin(k * Math.PI) * 80;
      const [hx, hy, hd] = this._hang(this.z, 0);
      this.x = this.ox + (hx - this.ox) * e; this.y = this.oy + (hy - this.oy) * e;
      this.heading = hd;
      if (k >= 1) { this.stage = 'hang'; this.ct = 0; }
    } else if (this.stage === 'hang') {
      // dangling and wriggling on the line while the hand stays down
      this.z = 220;
      const sway = Math.sin(this.ct * 5) * 26 * Math.exp(-this.ct * 0.4) + Math.sin(this.ct * 13) * 6;
      [this.x, this.y, this.heading] = this._hang(this.z, sway);
      if (Math.random() < dt * 3) s.fx.burst(this.x, this.y, { count: 3, color: '220,245,255', speed: 120, size: 8, life: 0.5, gravity: 400 });
      if ((!r.holding && this.ct > 0.5) || this.ct > 3.5) { this.stage = 'drop'; this.ct = 0; this.ox = this.x; this.oy = this.y; }
    } else {
      // let go: tumble back into the hole
      const k = Math.min(1, this.ct / 0.45);
      this.x = this.ox + (ho.x - this.ox) * k; this.y = this.oy + (ho.y - this.oy) * k;
      this.z = 220 * (1 - k * k) - 40 * k;
      this.heading += dt * 9;
      if (k >= 1) {
        s.splash(ho.x, ho.y, 1);
        this.state = 'swim'; this.z = -90; this.fear = 1; this.heading = rand(0, 6.28);
        r.fish = null; this.rig = null;
      }
    }
  }

  update(dt, touches, beat) {
    const s = this.s, { W, H } = s;
    this.fear = Math.max(0, this.fear - dt * 0.8);
    const tailHz = beat.count ? 0 : 1;
    this.phase += dt * (3 + this.speed / 25) * tailHz;
    if (beat.count) this.beatPhase = beat.phase;

    if (this.state === 'caught') { this._caughtUpdate(dt); return; }
    if (this.state === 'leap') {
      this.lt += dt / 1.3;
      const k = this.lt;
      this.x = this.lx + this.ldx * k;
      this.y = this.ly + this.ldy * k;
      this.z = -40 + Math.sin(k * Math.PI) * 340;
      this.pitch = Math.cos(k * Math.PI);
      if (k >= 1) {
        s.splash(this.x, this.y, 0.9);
        this.state = 'swim';
        this.z = -80;
        this.fear = 0.5;
      }
      return;
    }

    for (const t of touches) this.scare(t.x, t.y, 300 - this.depth * 120);

    let want = this.heading + Math.sin(s.time * 0.5 + this.phase * 0.1) * 0.6 * dt * 5;
    if (this.state === 'bite' && !Array.from(s.holes.values()).includes(this.target)) this.state = 'swim';
    if (this.state === 'bite' && this.target) {
      const h = this.target, dx = h.x - this.x, dy = h.y - this.y, d = Math.hypot(dx, dy);
      want = Math.atan2(dy, dx);
      this.z += (-50 - this.z) * dt * 1.5;
      if (d < 40) {
        // leap out through the hole
        this.state = 'leap';
        this.lt = 0;
        this.lx = this.x; this.ly = this.y;
        this.ldx = Math.cos(this.heading) * 190; this.ldy = Math.sin(this.heading) * 190;
        s.splash(this.x, this.y, 1);
        s._sound('chime', this.x / W, { vol: 0.35, pitch: 1.3 }, 0.3);
        return;
      }
    } else {
      // circle under the nearest hole (a dangling bobber is the most interesting of all)
      let hole = this.lure, bd = 700;
      if (!hole) for (const h of s.holes.values()) { const d = Math.hypot(h.x - this.x, h.y - this.y); if (d < bd) { bd = d; hole = h; } }
      if (this.lure && this.fear < 0.3) {
        const dx = this.x - hole.x, dy = this.y - hole.y, d = Math.hypot(dx, dy) || 1;
        want = Math.atan2(dy, dx) + this.orbit * (Math.PI / 2 + clamp((d - 70) / 120, -1.2, 1.2));
      } else if (hole && this.fear < 0.3) {
        const dx = this.x - hole.x, dy = this.y - hole.y, d = Math.hypot(dx, dy) || 1;
        const rr = 150 + this.depth * 90;
        want = Math.atan2(dy, dx) + this.orbit * (Math.PI / 2 + clamp((d - rr) / 200, -0.9, 0.9));
      }
      if (s.whirl > 0) {
        const dx = this.x - W / 2, dy = this.y - H / 2;
        want = Math.atan2(dy, dx) + Math.PI / 2 + clamp((Math.hypot(dx, dy * 1.8) - 330) / 300, -0.8, 0.8);
      }
      // edges + spacing
      let sx = Math.cos(want), sy = Math.sin(want);
      const m = 140;
      if (this.x < m) sx += 1.5; if (this.x > W - m) sx -= 1.5; if (this.y < m) sy += 1.5; if (this.y > H - m) sy -= 1.5;
      for (const o of s.fish) { if (o === this || Math.abs(o.depth - this.depth) > 0.25) continue; const dx = this.x - o.x, dy = this.y - o.y, d = Math.hypot(dx, dy) || 1; if (d < 110) { sx += (dx / d) * 0.6; sy += (dy / d) * 0.6; } }
      want = Math.atan2(sy, sx);
      // curious fish rise toward the bobber
      const zt = this.lure ? -55 - this.depth * 90 : -60 - this.depth * 600;
      this.z += (zt - this.z) * dt * (this.lure ? 1.2 : 0.5);
    }
    let d = want - this.heading;
    while (d > Math.PI) d -= 6.283;
    while (d < -Math.PI) d += 6.283;
    this.heading += clamp(d, -2.4 * dt * (1 + this.fear * 2), 2.4 * dt * (1 + this.fear * 2));
    const pulse = beat.count ? 1 + Math.max(0, 1 - beat.phase * 3) * 0.8 : 1;
    this.speed = this.base * (1 + this.fear * 5) * pulse * (s.whirl > 0 ? 2 : 1) * (this.lure ? 0.85 : 1);
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.y += Math.sin(this.heading) * this.speed * dt;
  }

  render(ctx, W, H) {
    const v = this.s.variants, img = this.s.img;
    if (!img.ready) return;
    const leap = this.state === 'leap' || this.state === 'caught';
    const [x, y, k] = proj(W, H, this.x, this.y, this.z);
    const S = this.size * k;
    const vi = leap ? 0 : this.depth < 0.3 || this.lure ? 0 : this.depth < 0.6 ? 1 : 2;
    const src = v ? (leap ? this.s.leapImg : v[vi]) : img;
    // the tail beats: either free-running or locked to the music
    const ph = this.beatPhase != null && this.s.app.music ? this.beatPhase * 6.283 * 2 : this.phase;
    const bend = Math.sin(ph) * (0.22 + this.fear * 0.2 + (this.state === 'caught' ? 0.25 : 0));
    if (leap && this.z > -20) {
      // shadow on the ice below the jumping fish
      const sh = this.size * 0.8;
      ctx.drawImage(shadowSprite(), this.x - sh / 2 + this.z * 0.25, this.y - sh / 4 + this.z * 0.3, sh, sh / 2);
    }
    this.headX = x + Math.cos(this.heading) * S * 0.46;
    this.headY = y + Math.sin(this.heading) * S * 0.46;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.heading + Math.PI / 2);
    if (this.state === 'leap') ctx.scale(1 - Math.abs(this.pitch) * 0.25, 1);
    else if (leap) ctx.scale(0.85, 0.9);
    ctx.globalAlpha = leap ? 1 : 0.9 - this.depth * 0.45;
    const sw = src.width, sh2 = src.height;
    // front half (head at the top of the sprite)
    ctx.drawImage(src, 0, 0, sw, sh2 * 0.5, -S / 2, -S / 2, S, S * 0.5);
    // back half bends at the middle
    ctx.rotate(bend);
    ctx.drawImage(src, 0, sh2 * 0.5 - 1, sw, sh2 * 0.5 + 1, -S / 2, -1, S, S * 0.5 + 1);
    ctx.restore();
  }
}
