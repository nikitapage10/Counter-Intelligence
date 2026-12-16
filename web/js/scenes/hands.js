// Two-state hand input for scenes: HOVER (a hand held a little above the table: aim / preview)
// and TOUCH (the hand comes down onto the table: act). One tracker per scene instance.
//
//   import { Hands } from './hands.js';
//   this.hands = new Hands();                     // in constructor / reset()
//   this.hands.update(dt, field, W, H);           // first thing in update()
//   for (const h of this.hands.list) {            // every hand currently over the table
//     h.x, h.y        smoothed position in canvas px (follows the hand without jitter)
//     h.state         'hover' | 'touch'
//     h.hover         0..1 eased presence while hovering (use it to fade hover visuals in/out)
//     h.press         0..1 eased presence while touching
//     h.tapped        true on the one frame the hand came down (touch start) -> do the action
//     h.released      true on the frame it lifted again
//     h.hoverTime     seconds it has hovered without touching (charge-ups, "aim" effects)
//     h.side          'bottom' | 'top': which long side the hand most likely comes from
//     h.rot           0 for the bottom side, Math.PI for the top (draw hand-held props with it)
//     h.edge          'bottom' | 'top' | 'left' | 'right': nearest edge incl. the short ends
//     h.edgeRot       0 / PI / +PI/2 / -PI/2: turn a featured item to face h.edge's person
//     h.vx, h.vy      smoothed velocity px/s
//     h.id            stable id while the hand stays
//   }
//   this.hands.fading -> hands that just left, still fading out (draw them with h.hover/h.press)
//
// Hands are matched frame to frame by distance, kept for a short grace time so a flicker in the
// Kinect does not restart animations, and their side is learned from where they entered the table.

const MATCH = 190;      // px: a blob within this of a hand is the same hand
const GRACE = 0.18;     // s a hand survives without a blob
const SMOOTH = 18;      // position smoothing rate (1/s)

let nextId = 1;

export class Hands {
  constructor() {
    this.list = [];
    this.fading = [];
  }

  update(dt, field, W, H) {
    const blobs = [];
    for (const b of field.touches) blobs.push({ x: b.x * W, y: b.y * H, touch: true });
    for (const b of field.hovers) blobs.push({ x: b.x * W, y: b.y * H, touch: false });
    // a touch sits inside its own hover halo: drop hovers that overlap a touch
    const tch = blobs.filter((b) => b.touch);
    const pts = blobs.filter((b) => b.touch || !tch.some((t) => (t.x - b.x) ** 2 + (t.y - b.y) ** 2 < 120 ** 2));

    const used = new Set();
    for (const h of this.list) {
      h.tapped = false; h.released = false;
      let best = null, bd = MATCH * MATCH;
      for (const p of pts) {
        if (used.has(p)) continue;
        const d = (p.x - h.tx) ** 2 + (p.y - h.ty) ** 2;
        if (d < bd) { bd = d; best = p; }
      }
      if (best) {
        used.add(best);
        h.miss = 0;
        h.tx = best.x; h.ty = best.y;
        const was = h.state;
        h.state = best.touch ? 'touch' : 'hover';
        if (h.state === 'touch' && was !== 'touch') h.tapped = true;
        if (h.state === 'hover' && was === 'touch') h.released = true;
      } else {
        h.miss += dt;
      }
    }
    // new hands
    for (const p of pts) {
      if (used.has(p)) continue;
      const side = p.y >= H / 2 ? 'bottom' : 'top';
      this.list.push({
        id: nextId++, x: p.x, y: p.y, tx: p.x, ty: p.y, vx: 0, vy: 0,
        state: p.touch ? 'touch' : 'hover', hover: 0, press: 0, hoverTime: 0, miss: 0,
        tapped: !!p.touch, released: false, side, rot: side === 'bottom' ? 0 : Math.PI, edge: side, edgeRot: side === 'bottom' ? 0 : Math.PI, age: 0,
      });
    }
    // move, ease, expire
    const k = 1 - Math.exp(-SMOOTH * dt);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const h = this.list[i];
      h.age += dt;
      const nx = h.x + (h.tx - h.x) * k, ny = h.y + (h.ty - h.y) * k;
      if (dt > 0) { h.vx += ((nx - h.x) / dt - h.vx) * 0.3; h.vy += ((ny - h.y) / dt - h.vy) * 0.3; }
      h.x = nx; h.y = ny;
      const hov = h.state === 'hover' && h.miss === 0, prs = h.state === 'touch' && h.miss === 0;
      h.hover += ((hov ? 1 : 0) - h.hover) * Math.min(1, dt * 9);
      h.press += ((prs ? 1 : 0) - h.press) * Math.min(1, dt * 14);
      h.hoverTime = h.state === 'hover' ? h.hoverTime + dt : 0;
      // side: learned in the first moments (a hand reaches in from its own edge)
      if (h.age < 0.4) {
        h.side = h.y >= H / 2 ? 'bottom' : 'top'; h.rot = h.side === 'bottom' ? 0 : Math.PI;
        const dEnd = Math.min(h.x, W - h.x), dSide = Math.min(h.y, H - h.y);
        h.edge = dEnd < dSide * 0.8 ? (h.x < W / 2 ? 'left' : 'right') : h.side;
        h.edgeRot = { bottom: 0, top: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[h.edge];
      }
      if (h.miss > GRACE) {
        this.list.splice(i, 1);
        if (h.state === 'touch') h.released = true;
        h.fade = 1;
        this.fading.push(h);
      }
    }
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const h = this.fading[i];
      h.tapped = false;
      h.fade -= dt * 4;
      h.hover *= Math.max(0, 1 - dt * 8); h.press *= Math.max(0, 1 - dt * 8);
      if (h.fade <= 0) this.fading.splice(i, 1);
    }
  }

  // nearest live hand to a point (or null)
  nearest(x, y, maxD = Infinity) {
    let best = null, bd = maxD * maxD;
    for (const h of this.list) { const d = (h.x - x) ** 2 + (h.y - y) ** 2; if (d < bd) { bd = d; best = h; } }
    return best;
  }
}
