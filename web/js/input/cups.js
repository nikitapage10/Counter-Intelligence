// Tracks cup-shaped objects over time and emits events:
//   'cupAdded'   { id, x, y }
//   'cupRemoved' { id, x, y }   (cup lifted away - e.g. a sunk shot in pong)
// x, y are table-normalized.

// Cup size/height bands come from the config (set by the setup wizard, calibrate.js); the defaults
// below are the original hard-coded values, so an un-calibrated setup behaves exactly as before.
const DEF_CUP_DIAMETER_MM = 92; // footprint of a party cup seen from above
const DEF_CUP_MIN_MM = 50;
const DEF_CUP_MAX_MM = 200;

// k-means over the blob's cells (farthest-point start, a few iterations).
function splitBlob(field, blob, k) {
  const labels = field._labels, cols = field.cols, rows = field.rows;
  const x0 = Math.floor(blob.minX * cols), x1 = Math.ceil(blob.maxX * cols);
  const y0 = Math.floor(blob.minY * rows), y1 = Math.ceil(blob.maxY * rows);
  const pts = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (labels[y * cols + x] === blob.label) pts.push([x + 0.5, y + 0.5]);
  if (pts.length < k) return [blob];
  const cx = blob.x * cols, cy = blob.y * rows;
  let first = pts[0], fd = -1;
  for (const p of pts) { const d = (p[0] - cx) ** 2 + (p[1] - cy) ** 2; if (d > fd) { fd = d; first = p; } }
  const centers = [first.slice()];
  const dist = new Float32Array(pts.length).fill(Infinity);
  while (centers.length < k) {
    const c = centers[centers.length - 1];
    let best = 0;
    pts.forEach((p, i) => { dist[i] = Math.min(dist[i], (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2); if (dist[i] > dist[best]) best = i; });
    centers.push(pts[best].slice());
  }
  const assign = new Int32Array(pts.length);
  for (let it = 0; it < 8; it++) {
    pts.forEach((p, i) => {
      let b = 0, bd = Infinity;
      centers.forEach((c, j) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2; if (d < bd) { bd = d; b = j; } });
      assign[i] = b;
    });
    const acc = centers.map(() => [0, 0, 0]);
    pts.forEach((p, i) => { const a = acc[assign[i]]; a[0] += p[0]; a[1] += p[1]; a[2]++; });
    acc.forEach((a, j) => { if (a[2]) { centers[j][0] = a[0] / a[2]; centers[j][1] = a[1] / a[2]; } });
  }
  return centers.map(([x, y]) => ({ x: x / cols, y: y / rows, area: blob.area / k, height: blob.height }));
}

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
    const cupD = config.cupDiameterMm || DEF_CUP_DIAMETER_MM;
    const cupMin = config.cupMinMm || DEF_CUP_MIN_MM;
    const cupMax = config.cupMaxMm || DEF_CUP_MAX_MM;
    const cupArea = Math.PI * (cupD / 2) * (cupD / 2);
    const candidates = [];
    for (const o of field.objects) {
      if (o.height < cupMin || o.height > cupMax) continue;
      const areaMm = o.area * cellArea;
      const diameter = 2 * Math.sqrt(areaMm / Math.PI);
      if (diameter < cupD * (45 / 92)) continue;
      // Cups touching each other (a pong rack) merge into one blob: split it by expected cup size.
      const k = Math.round(areaMm / cupArea);
      if (diameter <= cupD * (150 / 92) && k < 2) candidates.push(o);
      else if (k >= 2 && k <= 24) candidates.push(...splitBlob(field, o, k));
    }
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
