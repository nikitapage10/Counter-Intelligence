// Tracks cup-shaped objects over time and emits events:
//   'cupAdded'   { id, x, y }
//   'cupRemoved' { id, x, y }   (cup lifted away - e.g. a sunk shot in pong)
// x, y are table-normalized.

export class CupTracker {
  constructor(events) {
    this.events = events;
    this.cups = []; // confirmed cups
    this.pending = []; // candidates waiting to be confirmed
    this.nextId = 1;
  }

  update(dt, field, config) {
    const mmX = config.tableLengthMm;
    const mmY = config.tableWidthMm;
    const cellArea = (mmX / field.cols) * (mmY / field.rows);
    const candidates = field.objects.filter((o) => {
      const diameter = 2 * Math.sqrt((o.area * cellArea) / Math.PI);
      return o.height >= 50 && o.height <= 200 && diameter >= 45 && diameter <= 150;
    });
    const used = new Set();
    const distMm = (a, b) => Math.hypot((a.x - b.x) * mmX, (a.y - b.y) * mmY);
    const nearest = (p, maxMm) => {
      let best = -1, bestD = maxMm;
      candidates.forEach((c, k) => {
        if (used.has(k)) return;
        const d = distMm(p, c);
        if (d < bestD) { bestD = d; best = k; }
      });
      return best;
    };

    // Confirmed cups
    for (let i = this.cups.length - 1; i >= 0; i--) {
      const cup = this.cups[i];
      const k = nearest(cup, 70);
      if (k >= 0) {
        used.add(k);
        cup.x += (candidates[k].x - cup.x) * 0.5;
        cup.y += (candidates[k].y - cup.y) * 0.5;
        cup.missing = 0;
      } else {
        // Don't count the time when someone's head/arm blocks the view of the cup.
        const ci = Math.min(field.rows - 1, Math.floor(cup.y * field.rows)) * field.cols + Math.min(field.cols - 1, Math.floor(cup.x * field.cols));
        if (!field.occluded[ci]) cup.missing += dt;
        if (cup.missing > 0.7) {
          this.cups.splice(i, 1);
          this.events.emit('cupRemoved', { id: cup.id, x: cup.x, y: cup.y });
        }
      }
    }

    // Candidates -> pending -> confirmed
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      const k = nearest(p, 70);
      if (k >= 0) {
        used.add(k);
        p.x = candidates[k].x;
        p.y = candidates[k].y;
        p.age += dt;
        p.missing = 0;
        if (p.age > 0.5) {
          this.pending.splice(i, 1);
          const cup = { id: this.nextId++, x: p.x, y: p.y, missing: 0 };
          this.cups.push(cup);
          this.events.emit('cupAdded', { id: cup.id, x: cup.x, y: cup.y });
        }
      } else {
        p.missing += dt;
        if (p.missing > 0.3) this.pending.splice(i, 1);
      }
    }
    candidates.forEach((c, k) => {
      if (!used.has(k)) this.pending.push({ x: c.x, y: c.y, age: 0, missing: 0 });
    });
  }
}
