// The InteractionField is the single thing scenes read: a low-resolution grid laid over the
// island (table space), filled each frame by the Kinect and/or the mouse simulator.
//
//   touch[i]    0..1  something is touching the surface here (hand, finger)
//   hover[i]    0..1  a hand is hovering a little above the surface
//   object[i]   0..1  a still object is standing here (cup, plate, phone...)
//   objHeight[i] mm   height of that object
//   occluded[i] 0/1   view blocked (head/body high above) - state is held, not trusted
//   height[i]    mm   settled height above the table (things that sat still ~0.5 s; hands left out).
//                     Only filled by the Kinect while the scene declares `static wantsHeight = true`;
//                     NOT cleared each frame. heightAt = performance.now() of its last update (0 = never).
//
// After the sources write, finish() extracts blobs: touches, hovers, objects (normalized 0..1 coords).

export class InteractionField {
  constructor(cols, rows) {
    this.resize(cols, rows);
    this.touches = [];
    this.hovers = [];
    this.objects = [];
  }

  resize(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    const n = cols * rows;
    this.touch = new Float32Array(n);
    this.hover = new Float32Array(n);
    this.object = new Float32Array(n);
    this.objHeight = new Float32Array(n);
    this.occluded = new Uint8Array(n);
    this.height = new Float32Array(n);
    this.heightAt = 0;
    this._labels = new Int32Array(n);
    this._stack = new Int32Array(n);
  }

  begin() {
    this.touch.fill(0);
    this.hover.fill(0);
    this.object.fill(0);
    this.objHeight.fill(0);
    this.occluded.fill(0);
  }

  finish() {
    this.touches = extractBlobs(this.touch, this.cols, this.rows, 0.5, 2, this._labels, this._stack, null, true);
    this.hovers = extractBlobs(this.hover, this.cols, this.rows, 0.5, 3, this._labels, this._stack, null, false);
    this.objects = extractBlobs(this.object, this.cols, this.rows, 0.5, 3, this._labels, this._stack, this.objHeight, false);
  }

  // Bilinear sample of one layer at normalized coords.
  sample(layer, x, y) {
    const fx = x * this.cols - 0.5;
    const fy = y * this.rows - 0.5;
    const x0 = Math.max(0, Math.min(this.cols - 1, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(this.rows - 1, Math.floor(fy)));
    const x1 = Math.min(this.cols - 1, x0 + 1);
    const y1 = Math.min(this.rows - 1, y0 + 1);
    const tx = Math.max(0, Math.min(1, fx - x0));
    const ty = Math.max(0, Math.min(1, fy - y0));
    const c = this.cols;
    const a = layer[y0 * c + x0] * (1 - tx) + layer[y0 * c + x1] * tx;
    const b = layer[y1 * c + x0] * (1 - tx) + layer[y1 * c + x1] * tx;
    return a * (1 - ty) + b * ty;
  }

  // Paint a soft disc into a layer (max-blend). Coords normalized; radius in normalized x units.
  paintDisc(layer, x, y, r, value = 1, aspect = 1) {
    const cx = x * this.cols;
    const cy = y * this.rows;
    const rc = r * this.cols;
    const rr = rc * aspect; // rows are scaled so discs stay round on the table
    const x0 = Math.max(0, Math.floor(cx - rc - 1));
    const x1 = Math.min(this.cols - 1, Math.ceil(cx + rc + 1));
    const y0 = Math.max(0, Math.floor(cy - rr - 1));
    const y1 = Math.min(this.rows - 1, Math.ceil(cy + rr + 1));
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        const dx = (xx + 0.5 - cx) / rc;
        const dy = (yy + 0.5 - cy) / rr;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d >= 1) continue;
        const v = value * Math.min(1, (1 - d) * 3);
        const i = yy * this.cols + xx;
        if (v > layer[i]) layer[i] = v;
      }
    }
  }
}

// Connected-component labelling (4-neighbour) on layer > thresh. Blobs smaller than minArea cells
// are dropped, and if `erase` is set they are also wiped from the layer (kills sensor speckle).
export function extractBlobs(layer, cols, rows, thresh, minArea, labels, stack, heights, erase) {
  labels.fill(0);
  const blobs = [];
  let next = 1;
  const n = cols * rows;
  for (let start = 0; start < n; start++) {
    if (labels[start] || layer[start] <= thresh) continue;
    const label = next++;
    let sp = 0;
    stack[sp++] = start;
    labels[start] = label;
    let area = 0, sx = 0, sy = 0, sh = 0, sw = 0;
    let minX = cols, minY = rows, maxX = 0, maxY = 0;
    const cells = [];
    while (sp > 0) {
      const i = stack[--sp];
      const x = i % cols;
      const y = (i - x) / cols;
      const w = layer[i];
      area++;
      sx += (x + 0.5) * w;
      sy += (y + 0.5) * w;
      sw += w;
      if (heights) sh += heights[i];
      if (erase) cells.push(i);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && !labels[i - 1] && layer[i - 1] > thresh) { labels[i - 1] = label; stack[sp++] = i - 1; }
      if (x < cols - 1 && !labels[i + 1] && layer[i + 1] > thresh) { labels[i + 1] = label; stack[sp++] = i + 1; }
      if (y > 0 && !labels[i - cols] && layer[i - cols] > thresh) { labels[i - cols] = label; stack[sp++] = i - cols; }
      if (y < rows - 1 && !labels[i + cols] && layer[i + cols] > thresh) { labels[i + cols] = label; stack[sp++] = i + cols; }
    }
    if (area < minArea) {
      if (erase) for (const i of cells) layer[i] = 0;
      continue;
    }
    blobs.push({
      label,
      x: sx / sw / cols,
      y: sy / sw / rows,
      area,
      height: heights ? sh / area : 0,
      minX: minX / cols,
      minY: minY / rows,
      maxX: (maxX + 1) / cols,
      maxY: (maxY + 1) / rows,
    });
  }
  return blobs;
}
