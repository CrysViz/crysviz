// Makes the thumbnails of the examples catalogue (docs/examples/catalog.json).
// Not a test (no .test.js suffix, so `make browsertest` never runs it):
//
//   tools/browsertest/run.sh gen_example_thumbnails.js
//
// For each entry whose thumbnail file does not exist yet it opens the app at
// `#example=<id>` (the same path a shared example link takes), lets the
// session draw, and renders the view with the app's own image export
// (render/ImageExportModule.js captureSceneToPng, structure only: no axes or
// colour bars) at THUMB_W x THUMB_H — 16:10, 1.5x the card's ~320px so it
// stays sharp on a HiDPI screen — then writes it as WebP where catalog.json
// says. The session's own camera direction and zoom are kept; the image is
// cropped to the structure with a small margin, so every card is framed
// alike whatever the window the session was saved from.
//
// EXAMPLES=id1,id2 remakes just those (overwriting); FORCE=1 remakes all.
// CRYSVIZ_BROWSER=chromium where Playwright's Firefox is not installed.
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');

const EXAMPLES_DIR = path.join(__dirname, '..', '..', 'docs', 'examples');
const THUMB_W = 480;
const THUMB_H = 300;
const BASE = process.env.CRYSVIZ_URL || 'http://localhost:8123/index.html';

(async () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, 'catalog.json'), 'utf8'));
  const only = (process.env.EXAMPLES || '').split(',').map((s) => s.trim()).filter(Boolean);
  const force = process.env.FORCE === '1';
  const todo = catalog.examples.filter((e) => (only.length
    ? only.includes(e.id)
    : force || !fs.existsSync(path.join(EXAMPLES_DIR, e.thumbnail))));
  if (!todo.length) {
    console.log('All thumbnails exist (FORCE=1 or EXAMPLES=<id,...> to remake).');
    return;
  }

  const { browser, page, errors } = await H.launchApp({ navigate: false });
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const entry of todo) {
    await page.goto('about:blank'); // a real load each time, not a hash change
    await page.goto(`${BASE}#example=${encodeURIComponent(entry.id)}`, { waitUntil: 'load', timeout: 90000 });
    // Its row is in the Files list and selected, and the progress card is gone.
    await page.waitForFunction((name) => {
      const row = document.querySelector('#objectTable tbody tr.selected');
      const progress = document.getElementById('bootProgress');
      return !!row && row.textContent.includes(name) && (!progress || progress.hidden || progress.classList.contains('is-done'));
    }, entry.file.split('/').pop(), { timeout: 60000, polling: 500 });
    // Fold the side panel away: more of the view for the crop below.
    await page.evaluate(() => document.getElementById('mobileMenuToggle')?.click());
    await page.waitForTimeout(3000); // polyhedra workers, the resize, the last frame
    const b64 = await page.evaluate(async ({ w, h }) => {
      const { captureSceneToPng, computeContentScreenBox } = await import('./render/index.js');
      // Frame the structure, not the view: its on-screen box plus a margin,
      // widened to the thumbnail's 16:10 and kept inside the view (the
      // export's crop is in fractions of #view).
      const view = document.getElementById('view');
      const vw = view.clientWidth;
      const vh = view.clientHeight;
      const box = computeContentScreenBox({ structureOnly: true }) ?? { left: 0, top: 0, width: vw, height: vh };
      let cw = box.width * 1.15;
      let ch = box.height * 1.15;
      if (cw / ch > w / h) ch = cw / (w / h); else cw = ch * (w / h);
      const fit = Math.min(1, vw / cw, vh / ch);
      cw *= fit;
      ch *= fit;
      const x0 = Math.min(Math.max(box.left + box.width / 2 - cw / 2, 0), vw - cw);
      const y0 = Math.min(Math.max(box.top + box.height / 2 - ch / 2, 0), vh - ch);
      const crop = { x0: x0 / vw, y0: y0 / vh, x1: (x0 + cw) / vw, y1: (y0 + ch) / vh };
      const png = await captureSceneToPng({ width: w, height: h, structureOnly: true, crop });
      const bitmap = await createImageBitmap(png);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
      const webp = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86));
      const bytes = new Uint8Array(await webp.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, { w: THUMB_W, h: THUMB_H });
    const out = path.join(EXAMPLES_DIR, entry.thumbnail);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(b64, 'base64'));
    console.log(`${entry.id}: ${path.relative(process.cwd(), out)} (${fs.statSync(out).size} bytes)`);
  }
  if (errors.length) console.log(`console errors:\n  ${errors.join('\n  ')}`);
  await H.finish(browser);
})().catch(H.crash);
