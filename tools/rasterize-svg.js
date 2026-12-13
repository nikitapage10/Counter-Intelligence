// Turns every .svg in a folder into a same-named .svg.png (fit inside SIZE px) using the
// preinstalled Chromium. Used by fetch-teams.py for NCAA.com's SVG logos.
// Usage: node tools/rasterize-svg.js <folder> <size>
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const [dir, size = '120'] = process.argv.slice(2);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.svg'));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<canvas id="c"></canvas>');
  for (const f of files) {
    const svg = fs.readFileSync(path.join(dir, f)).toString('base64');
    const png = await page.evaluate(async ({ svg, size }) => {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + svg;
      try { await img.decode(); } catch (e) { return null; }
      const w = img.naturalWidth || 300, h = img.naturalHeight || 300, k = size / Math.max(w, h);
      const c = document.getElementById('c');
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/png').split(',')[1];
    }, { svg, size: +size * 2 });
    if (png) fs.writeFileSync(path.join(dir, f + '.png'), Buffer.from(png, 'base64'));
  }
  await browser.close();
  console.log(`rasterized ${files.length} svg logos`);
})();
