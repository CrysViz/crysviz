// Showroom window (ui/ShowroomPanel.js, render/ShowroomModule.js): opened
// from Download ▸ Video…; Preview turns the view about the screen's vertical
// axis and Stop restores the exact start camera; a grab on the canvas ends
// the preview; Record (through the crop overlay's region path) downloads a
// real MP4 whose frames turn the structure, with the camera restored
// afterwards; Cancel stops a recording without a download; the generic
// recorder falls back to WebM (VP9) without H.264 and to MediaRecorder
// without WebCodecs; a free recording (Start, a scripted camera drag, Stop
// or Esc) downloads a valid clip of about the recorded length. While it runs
// the window folds up, the REC pill can be dragged, Download ▸ Image… (and
// an API capture) is refused, and Esc only stops it when no field, dialog,
// palette or menu wants the key; an encoder failure stops it at once and
// saves what was encoded (or says nothing could be). A keyboard pan ends the
// preview, and auto-rotation turned off during one stays off. Sizes: "½ of
// screen" and 480p record the expected frame sizes, and Quality sets the
// encoder's bitrate (and the file size). Detail: Fine (360° only, raster
// here) renders each frame — structure and overlays — at 2× and the clip
// keeps the 1× size; Normal renders at the video's size; the choice
// persists, is hidden in free recording, and the ray-tracing warning
// points to it. A free recording draws the
// overlays as a PNG export of the same area and size does: the same texts
// at the same places (a floating colour bar's Min/Max and ticks, the axes
// legend), the gizmo rendered in the same box, and the decoded frame's
// pixels agree with the PNG there; Structure only draws none of them, and
// the live gizmo is left as it was. Containers are checked by signature
// ('ftyp' box / EBML header) and, where ffprobe exists, by frame count and
// duration.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const H = require('../harness');

const ARTIFACTS = path.join(__dirname, '..', 'artifacts');

// The full view state the turntable must put back.
const cameraState = (page) => page.evaluate(async () => {
  const { app } = await import('./state/store.js');
  const c = app.camera;
  return {
    p: c.position.toArray(), q: c.quaternion.toArray(), up: c.up.toArray(), zoom: c.zoom,
    t: app.controls.target.toArray(), pan: [app.cameraPan.x, app.cameraPan.y],
  };
});

/** The camera once it has stopped moving (a drag's damping coasts on). */
async function settledCamera(page) {
  let prev = await cameraState(page);
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(250);
    const next = await cameraState(page);
    if (maxDiff(next, prev) === 0) return next;
    prev = next;
  }
  return prev;
}

const maxDiff = (a, b) => {
  let m = 0;
  for (const k of ['p', 'q', 'up', 't', 'pan']) a[k].forEach((v, i) => { m = Math.max(m, Math.abs(v - b[k][i])); });
  return Math.max(m, Math.abs(a.zoom - b.zoom));
};

const signature = (file) => {
  const b = fs.readFileSync(file);
  if (b.length >= 8 && b.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  return `unknown(${b.subarray(0, 8).toString('hex')})`;
};

let ffprobeOk = null;
function probe(file) {
  if (ffprobeOk === false) return null;
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,width,height,nb_read_frames:format=duration', '-of', 'json', file],
    { encoding: 'utf8', timeout: 60000 });
    ffprobeOk = true;
    const j = JSON.parse(out);
    const s = j.streams?.[0] || {};
    return { codec: s.codec_name, width: s.width, height: s.height, frames: Number(s.nb_read_frames), duration: Number(j.format?.duration) };
  } catch (e) {
    if (ffprobeOk === null && e.code === 'ENOENT') { ffprobeOk = false; console.log('  [info] no ffprobe: container checks by signature only'); }
    else console.log(`  [info] ffprobe failed: ${e.message}`);
    return null;
  }
}

/** Mean absolute RGB difference between frames of a video, decoded by
 *  ffmpeg (null without it). */
function frameDiffs(file, width, height, pairs) {
  let raw;
  try {
    raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
      { maxBuffer: 1 << 30, timeout: 60000 });
  } catch { return null; }
  const size = width * height * 3;
  const frame = (i) => raw.subarray(i * size, (i + 1) * size);
  return pairs.map(([a, b]) => {
    const fa = frame(a);
    const fb = frame(b);
    let sum = 0;
    for (let k = 0; k < size; k++) sum += Math.abs(fa[k] - fb[k]);
    return sum / size;
  });
}

/** Raw RGB of an image or of a video's last frame, decoded by ffmpeg (null
 *  without it). */
function rgbOf(file, { lastFrame = false, width = 0, height = 0 } = {}) {
  try {
    const raw = execFileSync('ffmpeg', ['-v', 'error', ...(lastFrame ? ['-sseof', '-0.5'] : []), '-i', file,
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 30, timeout: 60000 });
    return lastFrame ? raw.subarray(raw.length - width * height * 3) : raw;
  } catch { return null; }
}

/** The pixels of `rect` (output pixels, in width-wide RGB images) where
 *  `png` has ink — differs from the plain background `bg` — and how far
 *  `frame` is from it there, against how far the ink is from the
 *  background: an overlay missing from the frame, moved or drawn otherwise
 *  makes the two about equal. */
function inkAgreement(frame, png, bg, width, rect) {
  let n = 0;
  let diff = 0;
  let ink = 0;
  for (let y = Math.max(0, Math.floor(rect.y)); y < Math.floor(rect.y + rect.height); y++) {
    for (let x = Math.max(0, Math.floor(rect.x)); x < Math.min(width, Math.floor(rect.x + rect.width)); x++) {
      const i = (y * width + x) * 3;
      let fromBg = 0;
      let d = 0;
      for (let c = 0; c < 3; c++) {
        fromBg += Math.abs(png[i + c] - bg[c]);
        d += Math.abs(frame[i + c] - png[i + c]);
      }
      if (fromBg < 60) continue;
      n++;
      diff += d / 3;
      ink += fromBg / 3;
    }
  }
  return { pixels: n, diff: n ? +(diff / n).toFixed(2) : NaN, ink: n ? +(ink / n).toFixed(2) : NaN };
}

/** Mean absolute RGB difference from the colour `bg` inside `rect`. */
function meanDiffFrom(img, bg, width, rect) {
  let sum = 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(rect.y)); y < Math.floor(rect.y + rect.height); y++) {
    for (let x = Math.max(0, Math.floor(rect.x)); x < Math.min(width, Math.floor(rect.x + rect.width)); x++) {
      const i = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) sum += Math.abs(img[i + c] - bg[c]);
      n += 3;
    }
  }
  return n ? sum / n : NaN;
}

/** Run `action` and return the download it triggers. */
async function downloadOf(page, action, timeout = 120000) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout }), action()]);
  const file = path.join(ARTIFACTS, `showroom-${download.suggestedFilename()}`);
  await download.saveAs(file);
  return { name: download.suggestedFilename(), file, size: fs.statSync(file).size };
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  if (!(await H.webglAvailable(page))) {
    H.check('WebGL2 available', false);
    return H.finish(browser);
  }
  await H.loadDefaultStructure(page, 'defaultPOSCAR', 'YBCO');

  // --- open from Download ▸ Video… ---------------------------------------
  await H.clickById(page, 'downloadButton');
  await page.click('#saveVideoButton');
  await page.waitForSelector('#showroomPreviewBtn', { state: 'visible', timeout: 10000 });
  const opened = await page.evaluate(async () => {
    const { getPanel } = await import('./ui/panels/PanelManager.js');
    const p = getPanel('showroom');
    return { open: !!p && !p.closed && p.el.isConnected, info: document.getElementById('showroomInfo')?.textContent || '' };
  });
  H.check('Download ▸ Video… opens the Showroom window', opened.open);
  await H.waitFor(page, () => !document.getElementById('showroomInfo').textContent.startsWith('…'), { timeout: 10000, interval: 200 });
  const info = await page.evaluate(() => document.getElementById('showroomInfo').textContent);
  H.check('the window names the format it will produce', /MP4 \(H\.264\)|WebM/.test(info), info);
  // Each mode has its own Size: the free recording samples the live view, so
  // it starts at "As on screen"; the 360° turn at 1080p.
  const sizes = await page.evaluate(() => {
    const res = () => document.getElementById('showroomResolution').value;
    const turn0 = res();
    document.getElementById('showroomModeFree').click();
    const free0 = res();
    document.getElementById('showroomModeTurntable').click();
    return { turn0, free0, turn1: res() };
  });
  H.check('Size per mode: 360° 1080p, free recording "As on screen"',
    sizes.turn0 === '1080p' && sizes.free0 === 'screen' && sizes.turn1 === '1080p', JSON.stringify(sizes));
  await page.screenshot({ path: path.join(ARTIFACTS, 'showroom-window.png') });

  // --- Preview: turns about the screen vertical, Stop restores exactly ----
  await H.setSelect(page, 'showroomAxis', 'screen-v');
  await H.setSelect(page, 'showroomDirection', 'ccw');
  await page.evaluate(() => {
    const s = document.getElementById('showroomSeconds');
    s.value = '4';
    s.dispatchEvent(new Event('change'));
  });
  const start = await settledCamera(page);
  const screenUp0 = await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    const THREE = await import('./external/three/three.module.js');
    app.camera.updateMatrixWorld(true);
    return new THREE.Vector3().setFromMatrixColumn(app.camera.matrixWorld, 1).toArray();
  });
  await page.click('#showroomPreviewBtn');
  await page.waitForTimeout(700);
  const mid = await cameraState(page);
  const midUp = await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    const THREE = await import('./external/three/three.module.js');
    app.camera.updateMatrixWorld(true);
    return new THREE.Vector3().setFromMatrixColumn(app.camera.matrixWorld, 1).toArray();
  });
  const turned = maxDiff(mid, start);
  H.check('Preview turns the camera', turned > 1e-3, `max change ${turned.toExponential(2)}`);
  const upDrift = Math.max(...midUp.map((v, i) => Math.abs(v - screenUp0[i])));
  H.check('turntable keeps the screen vertical fixed', upDrift < 1e-6, `drift ${upDrift.toExponential(2)}`);
  H.check('Preview button now stops', (await page.textContent('#showroomPreviewBtn')).includes('Stop'));
  await page.click('#showroomPreviewBtn');
  await page.waitForTimeout(150);
  const after = await cameraState(page);
  H.check('Stop restores the exact start camera', maxDiff(after, start) < 1e-9, `diff ${maxDiff(after, start).toExponential(2)}`);

  // --- a drag on the canvas ends the preview where it is --------------------
  await page.click('#showroomPreviewBtn');
  await page.waitForTimeout(400);
  const box = await page.evaluate(() => {
    const r = document.getElementById('view').getBoundingClientRect();
    return { x: r.left + r.width * 0.45, y: r.top + r.height * 0.55 };
  });
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 10, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  H.check('a drag on the canvas stops the preview',
    (await page.textContent('#showroomPreviewBtn')).includes('Preview') && !(await page.textContent('#showroomPreviewBtn')).includes('Stop'));
  await page.waitForTimeout(600); // let the drag's damping settle

  // --- a keyboard pan (app.cameraPan) takes the view over too, and is kept ----
  await settledCamera(page);
  await page.click('#showroomPreviewBtn');
  await page.waitForTimeout(300);
  // What a pan does (ui/GestureArbiter.js applyPanDelta): the camera moves in
  // its own plane and app.cameraPan keeps the offset.
  const panBy = (d) => page.evaluate(async (dx) => {
    const { app } = await import('./state/store.js');
    const THREE = await import('./external/three/three.module.js');
    app.camera.updateMatrixWorld(true);
    const right = new THREE.Vector3().setFromMatrixColumn(app.camera.matrixWorld, 0);
    app.cameraPan.x += dx;
    app.camera.position.addScaledVector(right, dx);
    app.camera.updateMatrixWorld(true);
    return app.cameraPan.x;
  }, d);
  const panTo = await panBy(0.5);
  await page.waitForTimeout(300);
  const panned = await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    return { pan: app.cameraPan.x, btn: document.getElementById('showroomPreviewBtn').textContent };
  });
  H.check('a pan during the preview ends it and is kept', !/Stop/.test(panned.btn) && panned.pan === panTo, JSON.stringify(panned));
  await panBy(-0.5);
  await settledCamera(page);

  // --- auto-rotation: resumed after the preview, unless turned off meanwhile ---
  const autoRot = await page.evaluate(async () => {
    const { app, general } = await import('./state/store.js');
    const THREE = await import('./external/three/three.module.js');
    const btn = document.getElementById('showroomPreviewBtn');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const turnOn = () => { general.autoRandomEnabled = true; app.angularVelocity = new THREE.Vector3(0, 0.2, 0); };
    const turnOff = () => { general.autoRandomEnabled = false; app.angularVelocity = null; }; // the toggle's own off
    turnOn();
    btn.click();
    await wait(200);
    const pausedDuring = app.angularVelocity == null;
    btn.click(); // Stop preview
    const resumed = app.angularVelocity != null;
    btn.click();
    await wait(200);
    turnOff();
    btn.click();
    const stayedOff = app.angularVelocity == null;
    turnOff();
    return { pausedDuring, resumed, stayedOff };
  });
  H.check('auto-rotation pauses for the preview and resumes after it', autoRot.pausedDuring && autoRot.resumed, JSON.stringify(autoRot));
  H.check('auto-rotation turned off during the preview stays off', autoRot.stayedOff, JSON.stringify(autoRot));
  await page.waitForTimeout(300);

  // --- Record through the region selector ----------------------------------
  // A small remembered region (the crop overlay starts there) and "As on
  // screen" keep SwiftShader's work small; 2 s per turn at 24 fps = 48 frames.
  await page.evaluate(() => {
    sessionStorage.setItem('crysviz.videoRegion.v1', JSON.stringify({ x0: 0.3, y0: 0.3, x1: 0.62, y1: 0.48, aspect: (0.32 * document.getElementById('view').clientWidth) / (0.18 * document.getElementById('view').clientHeight) }));
  });
  await H.setSelect(page, 'showroomArea', 'free');
  await H.setSelect(page, 'showroomResolution', 'screen');
  await H.setSelect(page, 'showroomFps', '24');
  await page.evaluate(() => {
    const s = document.getElementById('showroomSeconds');
    s.value = '2';
    s.dispatchEvent(new Event('change'));
  });
  // A second click while the region is being framed starts nothing.
  await page.click('#showroomRecordBtn');
  await page.waitForSelector('.cv-crop-overlay .cv-crop-confirm', { timeout: 10000 });
  const reentry = await page.evaluate(() => {
    document.getElementById('showroomRecordBtn').click();
    document.getElementById('showroomPreviewBtn').click();
    return {
      overlays: document.querySelectorAll('.cv-crop-overlay').length,
      disabled: document.getElementById('showroomRecordBtn').disabled,
    };
  });
  H.check('Record is locked while its region is being chosen', reentry.overlays === 1 && reentry.disabled, JSON.stringify(reentry));
  await page.click('.cv-crop-cancel');
  await page.waitForTimeout(200);
  H.check('cancelling the region unlocks Record',
    await page.evaluate(() => !document.getElementById('showroomRecordBtn').disabled && !document.querySelector('.cv-crop-overlay')));

  const beforeRecord = await settledCamera(page);
  await page.click('#showroomRecordBtn');
  await page.waitForSelector('.cv-crop-overlay .cv-crop-confirm', { timeout: 10000 });
  const confirmText = await page.textContent('.cv-crop-confirm');
  H.check('Record opens the image export\'s region selector', /Record/.test(confirmText), confirmText);
  const rec = await downloadOf(page, () => page.click('.cv-crop-confirm'));
  const sig = signature(rec.file);
  H.check('Record downloads <name>_showroom.<ext>', /^YBCO_showroom\.(mp4|webm)$/.test(rec.name), rec.name);
  H.check('the clip is a real container', rec.size > 1000 && (sig === 'mp4' || sig === 'webm'), `${sig} ${rec.size} B`);
  H.check('MP4 where H.264 can be encoded', !/MP4/.test(info) || sig === 'mp4', sig);
  await page.waitForTimeout(300);
  const afterRecord = await cameraState(page);
  H.check('camera restored exactly after recording', maxDiff(afterRecord, beforeRecord) < 1e-9,
    `diff ${maxDiff(afterRecord, beforeRecord).toExponential(2)}`);
  const meta = probe(rec.file);
  if (meta) {
    H.check('one turn = 48 frames, 2 s', meta.frames === 48 && Math.abs(meta.duration - 2) < 0.1, JSON.stringify(meta));
    H.check('even frame size from the region', meta.width % 2 === 0 && meta.height % 2 === 0 && meta.width < 600, `${meta.width}x${meta.height}`);
    // The 360° frame is left out: the last frame (352.5°) differs from the
    // first by one ordinary step — were 360° included, it would repeat
    // frame 0 and the loop would stutter.
    const d = frameDiffs(rec.file, meta.width, meta.height, [[0, 1], [46, 47], [47, 0], [0, 24]]);
    if (d) {
      const [d01, dLast, dWrap, dHalf] = d;
      H.check('loop seam: last → first is one ordinary step (no 360° frame)',
        dWrap > 0.4 * Math.min(d01, dLast) && dWrap < 2.5 * Math.max(d01, dLast) && dHalf > dWrap,
        `step ${d01.toFixed(2)} / ${dLast.toFixed(2)}, seam ${dWrap.toFixed(2)}, half turn ${dHalf.toFixed(2)}`);
    }
  }
  H.check('status reports the saved file', /Saved YBCO_showroom/.test(await page.textContent('#showroomStatus')));

  // --- Detail: Fine renders at 2× and scales down --------------------------------
  // The whole view (so the axes gizmo is drawn) at "½ of screen", one 2 s
  // turn at 24 fps, Normal then Fine. A spy on the renderer's size and on
  // the painter that draws the gizmo sees what each frame is rendered at;
  // ffprobe sees what is encoded.
  await H.setSelect(page, 'showroomArea', 'view');
  await H.setSelect(page, 'showroomResolution', 'half');
  const detail0 = await page.evaluate(() => {
    const sel = document.getElementById('showroomDetail');
    return { value: sel.value, visible: sel.closest('.showroom-field').getClientRects().length > 0,
      options: [...sel.options].map((o) => o.textContent) };
  });
  H.check('Detail: Normal by default, shown in the 360° mode, Normal / Fine (2×)',
    detail0.value === 'normal' && detail0.visible && detail0.options.join('|') === 'Normal|Fine (2×)', JSON.stringify(detail0));
  await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    const { CanvasPainter } = await import('./render/exportPainters.js');
    const setSize = app.renderer.setSize;
    const { image } = CanvasPainter.prototype;
    app.renderer.setSize = function spySetSize(w, h, ...rest) {
      window.__detailSpy?.sizes.push(`${w}x${h}`);
      return setSize.call(this, w, h, ...rest);
    };
    CanvasPainter.prototype.image = function spyImage(el, x, y, w, h) {
      if (window.__detailSpy && el === app.gizmoRenderer?.domElement) {
        window.__detailSpy.gizmo.push({ canvas: [this.ctx.canvas.width, this.ctx.canvas.height], rect: [x, y, w, h] });
      }
      return image.call(this, el, x, y, w, h);
    };
    window.__undoDetailSpy = () => {
      app.renderer.setSize = setSize;
      CanvasPainter.prototype.image = image;
    };
  });
  const recordDetail = async (detail) => {
    await H.setSelect(page, 'showroomDetail', detail);
    await H.waitFor(page, () => /Mbit\/s/.test(document.getElementById('showroomInfo').textContent), { timeout: 10000, interval: 100 });
    const infoText = await page.textContent('#showroomInfo');
    const before = await settledCamera(page);
    await page.evaluate(() => { window.__detailSpy = { sizes: [], gizmo: [] }; });
    const clip = await downloadOf(page, () => page.click('#showroomRecordBtn'));
    // Both clips download under one name: keep each.
    const kept = path.join(ARTIFACTS, `showroom-detail-${detail}.${clip.name.split('.').pop()}`);
    fs.renameSync(clip.file, kept);
    clip.file = kept;
    await page.waitForTimeout(300);
    const spy = await page.evaluate(() => {
      const v = document.getElementById('view');
      const out = window.__detailSpy;
      window.__detailSpy = null;
      // The export puts the renderer back to the view's size after each frame.
      const view = `${v.clientWidth}x${v.clientHeight}`;
      return { renders: [...new Set(out.sizes.filter((sz) => sz !== view))], gizmo: out.gizmo };
    });
    const after = await cameraState(page);
    return { clip, spy, infoText, status: await page.textContent('#showroomStatus'), meta: probe(clip.file),
      restored: maxDiff(after, before) };
  };
  const normal = await recordDetail('normal');
  const fine = await recordDetail('fine');
  await page.evaluate(() => window.__undoDetailSpy());
  const [vw, vh] = (normal.infoText.match(/(\d+)×(\d+)/) || []).slice(1).map(Number);
  H.check('Fine: the format line says it renders at 2× (~4× the time), the video size stays',
    new RegExp(`${vw}×${vh} .*Fine: rendered at ${2 * vw}×${2 * vh}, ~4× the time`).test(fine.infoText)
    && !/Fine/.test(normal.infoText), `${normal.infoText} | ${fine.infoText}`);
  const dims = (sz) => sz.split('x').map(Number);
  const [nW, nH] = dims(normal.spy.renders[0] || '0x0');
  const [fW, fH] = dims(fine.spy.renders[0] || '0x0');
  H.check('Fine renders the structure at twice the size Normal does',
    normal.spy.renders.length === 1 && fine.spy.renders.length === 1 && nW > 0
    && Math.abs(fW - 2 * nW) <= 2 && Math.abs(fH - 2 * nH) <= 2, `${normal.spy.renders} → ${fine.spy.renders}`);
  const gz = (run) => run.spy.gizmo[0];
  H.check('Normal: frames and overlays at the video\'s size (as before)',
    normal.spy.gizmo.length > 0 && gz(normal).canvas.join('x') === `${vw}x${vh}`, JSON.stringify(gz(normal)));
  H.check('Fine: the overlays are drawn on the 2× frame, the gizmo at twice the size and place',
    fine.spy.gizmo.length > 0 && gz(fine).canvas.join('x') === `${2 * vw}x${2 * vh}`
    && gz(fine).rect.every((v, i) => Math.abs(v - 2 * gz(normal).rect[i]) <= 1), `${JSON.stringify(gz(normal))} → ${JSON.stringify(gz(fine))}`);
  H.check('status: Fine says it rendered at 2×, Normal does not',
    /Saved YBCO_showroom.*rendered at 2× in/.test(fine.status) && /Saved YBCO_showroom/.test(normal.status) && !/at 2×/.test(normal.status),
    `${normal.status} | ${fine.status}`);
  H.check('camera restored exactly after a Fine recording', fine.restored < 1e-9 && normal.restored < 1e-9,
    `${normal.restored.toExponential(2)} / ${fine.restored.toExponential(2)}`);
  if (normal.meta && fine.meta) {
    H.check('Fine is encoded at the video\'s size, Normal too: 48 frames each',
      fine.meta.width === vw && fine.meta.height === vh && normal.meta.width === vw && normal.meta.height === vh
      && fine.meta.frames === 48 && normal.meta.frames === 48, `${JSON.stringify(normal.meta)} | ${JSON.stringify(fine.meta)}`);
    // The same picture, smoother: frame 0 of both differs only at edges.
    const a = rgbOf(normal.clip.file);
    const b = rgbOf(fine.clip.file);
    if (a && b) {
      const n = vw * vh * 3;
      let sum = 0;
      for (let k = 0; k < n; k++) sum += Math.abs(a[k] - b[k]);
      const d = sum / n;
      H.check('Fine shows the same picture as Normal (frame 0 differs only in the edges)', d > 0 && d < 6, `mean diff ${d.toFixed(2)}`);
    }
  }
  // Persisted: the window rebuilt from the stored settings shows Fine; the
  // free recording has no Detail.
  const persisted = await page.evaluate(async () => {
    const pm = await import('./ui/panels/PanelManager.js');
    pm.closePanel('showroom');
    pm.rebuildPanel('showroom');
    pm.openPanel('showroom');
    const field = () => document.getElementById('showroomDetail').closest('.showroom-field');
    const value = document.getElementById('showroomDetail').value;
    document.getElementById('showroomModeFree').click();
    const free = { hidden: field().hidden, shown: field().getClientRects().length > 0 };
    document.getElementById('showroomModeTurntable').click();
    return { value, stored: pm.getPanelPref('showroom')?.detail, free, back: field().getClientRects().length > 0 };
  });
  H.check('Detail persists: reopened, the window shows Fine', persisted.value === 'fine' && persisted.stored === 'fine', JSON.stringify(persisted));
  H.check('free recording hides Detail (it samples the live view); the 360° mode shows it again',
    persisted.free.hidden && !persisted.free.shown && persisted.back, JSON.stringify(persisted));
  await H.setSelect(page, 'showroomDetail', 'normal');
  await H.setSelect(page, 'showroomArea', 'free');
  await H.setSelect(page, 'showroomResolution', 'screen');

  // --- Cancel ------------------------------------------------------------------
  await page.evaluate(() => {
    const s = document.getElementById('showroomSeconds');
    s.value = '60';
    s.dispatchEvent(new Event('change'));
  });
  const beforeCancel = await settledCamera(page);
  let cancelDownload = false;
  const onDownload = () => { cancelDownload = true; };
  page.on('download', onDownload);
  await page.click('#showroomRecordBtn');
  await page.waitForSelector('.cv-crop-overlay .cv-crop-confirm', { timeout: 10000 });
  await page.click('.cv-crop-confirm');
  await page.waitForSelector('.showroom-progress:not([hidden])', { timeout: 10000 });
  await H.waitFor(page, () => /Frame [1-9]/.test(document.getElementById('showroomProgressText').textContent), { timeout: 30000, interval: 100 });
  H.check('Download ▸ Image… is off during a 360° recording', await page.evaluate(() => document.getElementById('saveImageButton').disabled));
  await page.click('#showroomCancelBtn');
  const cancelled = await H.waitFor(page, () => /cancelled/i.test(document.getElementById('showroomStatus').textContent), { timeout: 30000, interval: 200 });
  await page.waitForTimeout(500);
  page.off('download', onDownload);
  H.check('Cancel stops the recording without a download', !!cancelled && !cancelDownload);
  H.check('Download ▸ Image… is back after it', await page.evaluate(() => !document.getElementById('saveImageButton').disabled));
  const afterCancel = await cameraState(page);
  H.check('camera restored after Cancel', maxDiff(afterCancel, beforeCancel) < 1e-9, `diff ${maxDiff(afterCancel, beforeCancel).toExponential(2)}`);
  H.check('controls usable again after Cancel', await page.evaluate(async () => (await import('./state/store.js')).app.controls.enabled === true));

  // --- an encoder error mid-recording: reported, camera still restored -----------
  await page.evaluate(() => {
    const s = document.getElementById('showroomSeconds');
    s.value = '2';
    s.dispatchEvent(new Event('change'));
    const original = VideoEncoder.prototype.encode;
    let calls = 0;
    VideoEncoder.prototype.encode = function failingEncode(...args) {
      calls += 1;
      if (calls === 5) {
        VideoEncoder.prototype.encode = original;
        throw new Error('injected encoder failure');
      }
      return original.apply(this, args);
    };
  });
  const beforeError = await settledCamera(page);
  let errorDownload = false;
  const onErrorDownload = () => { errorDownload = true; };
  page.on('download', onErrorDownload);
  await page.click('#showroomRecordBtn');
  await page.waitForSelector('.cv-crop-overlay .cv-crop-confirm', { timeout: 10000 });
  await page.click('.cv-crop-confirm');
  const failed = await H.waitFor(page, () => /failed/i.test(document.getElementById('showroomStatus').textContent), { timeout: 60000, interval: 200 });
  await page.waitForTimeout(300);
  page.off('download', onErrorDownload);
  H.check('an encoder error is reported, without a download', !!failed && !errorDownload,
    await page.textContent('#showroomStatus'));
  const afterError = await cameraState(page);
  H.check('camera restored after an encoder error', maxDiff(afterError, beforeError) < 1e-9,
    `diff ${maxDiff(afterError, beforeError).toExponential(2)}`);
  // The window logs the failure (console.error) — expected here, not a page error.
  for (let i = errors.length - 1; i >= 0; i--) if (/injected encoder failure|recording failed/.test(errors[i])) errors.splice(i, 1);

  // --- fallbacks of the generic recorder ---------------------------------------
  const fallbacks = await page.evaluate(async () => {
    const { recordFrames } = await import('./render/index.js');
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    const renderFrame = async (i) => {
      ctx.fillStyle = '#123';
      ctx.fillRect(0, 0, 160, 96);
      ctx.fillStyle = '#fc3';
      ctx.fillRect(10 + i * 12, 30, 20, 20);
      return canvas;
    };
    const head = async (blob) => Array.from(new Uint8Array(await blob.slice(0, 8).arrayBuffer()));
    const original = VideoEncoder.isConfigSupported;
    VideoEncoder.isConfigSupported = async (cfg) => (cfg.codec.startsWith('avc1') ? { supported: false, config: cfg } : original.call(VideoEncoder, cfg));
    let webm;
    try {
      const r = await recordFrames({ frameCount: 10, fps: 10, width: 160, height: 96, renderFrame });
      webm = { label: r.format.label, type: r.blob.type, size: r.blob.size, head: await head(r.blob) };
    } finally {
      VideoEncoder.isConfigSupported = original;
    }
    const VE = window.VideoEncoder;
    let mr;
    try {
      window.VideoEncoder = undefined;
      const r = await recordFrames({ frameCount: 6, fps: 10, width: 160, height: 96, renderFrame });
      mr = { label: r.format.label, method: r.format.method, size: r.blob.size, head: await head(r.blob) };
    } finally {
      window.VideoEncoder = VE;
    }
    return { webm, mr };
  });
  const isEbml = (h) => h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3;
  const isFtyp = (h) => String.fromCharCode(...h.slice(4, 8)) === 'ftyp';
  H.check('no H.264: WebM (VP9) with an EBML header', /VP9/.test(fallbacks.webm.label) && isEbml(fallbacks.webm.head) && fallbacks.webm.size > 100,
    JSON.stringify(fallbacks.webm));
  H.check('no WebCodecs: MediaRecorder still records a clip',
    fallbacks.mr.method === 'mediarecorder' && fallbacks.mr.size > 100 && (isEbml(fallbacks.mr.head) || isFtyp(fallbacks.mr.head)),
    JSON.stringify(fallbacks.mr));

  // --- Free recording: Start, a scripted drag, Stop --------------------------------
  await page.click('#showroomModeFree');
  H.check('free mode shows Start and hides Preview',
    await page.isVisible('#showroomStartBtn') && !(await page.isVisible('#showroomPreviewBtn')));
  const freeStart = await cameraState(page);
  await page.click('#showroomStartBtn');
  await page.waitForSelector('.cv-crop-overlay .cv-crop-confirm', { timeout: 10000 });
  H.check('Start goes through the same region selector', /Start/.test(await page.textContent('.cv-crop-confirm')));
  await page.click('.cv-crop-confirm');
  await page.waitForSelector('#showroomRecIndicator', { timeout: 10000 });
  const t0 = Date.now();
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(box.x + i * 12, box.y + i * 3);
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  await page.waitForTimeout(900);
  const moved = maxDiff(await cameraState(page), freeStart);
  H.check('the view stays interactive while recording', moved > 1e-3, `camera change ${moved.toExponential(2)}`);
  const indicatorTime = await page.textContent('#showroomRecIndicator .showroom-rec-time');
  const free = await downloadOf(page, () => page.click('#showroomRecStopBtn'));
  const freeMs = Date.now() - t0;
  const freeSig = signature(free.file);
  H.check('Stop downloads <name>_recording.<ext>', /^YBCO_recording\.(mp4|webm)$/.test(free.name), free.name);
  H.check('free recording is a real container', free.size > 1000 && (freeSig === 'mp4' || freeSig === 'webm'), `${freeSig} ${free.size} B ${indicatorTime}`);
  H.check('indicator gone after Stop', !(await page.$('#showroomRecIndicator')));
  const freeMeta = probe(free.file);
  if (freeMeta) {
    H.check('free clip lasts about as long as recorded', Math.abs(freeMeta.duration - freeMs / 1000) < 1.0 && freeMeta.frames >= 10,
      `${JSON.stringify(freeMeta)} wall ${freeMs} ms`);
  }

  // --- while recording: window folded, pill draggable, image export refused ---------
  await H.setSelect(page, 'showroomArea', 'view');
  // A text field, and a note of every Escape that reaches the page's own
  // (document) handlers.
  await page.evaluate(() => {
    window.__escSeen = 0;
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__escSeen += 1; });
    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'showroomTestField';
    input.style.cssText = 'position: fixed; left: 8px; bottom: 8px; z-index: 5000;';
    document.body.appendChild(input);
  });
  const panelState = () => page.evaluate(async () => {
    const { getPanel } = await import('./ui/panels/PanelManager.js');
    const p = getPanel('showroom');
    const img = document.getElementById('saveImageButton');
    return {
      collapsed: p.collapsed, status: p.statusEl && !p.statusEl.hidden ? p.statusEl.textContent : '',
      imageDisabled: img.disabled, imageTitle: img.title,
    };
  });
  await page.click('#showroomStartBtn');
  await page.waitForSelector('#showroomRecIndicator', { timeout: 10000 });
  const during = await panelState();
  H.check('the window folds up to its title bar while recording, showing REC', during.collapsed && /REC/.test(during.status), JSON.stringify(during));
  H.check('Download ▸ Image… is off while recording, saying why', during.imageDisabled && /recording/i.test(during.imageTitle), during.imageTitle);
  const apiCapture = await page.evaluate(async () => {
    const { captureSceneToPng, captureSceneToSvg } = await import('./render/index.js');
    const codes = [];
    for (const capture of [captureSceneToPng, captureSceneToSvg]) {
      try { await capture({ width: 64, height: 64 }); codes.push('captured'); } catch (e) { codes.push(e.code || e.message); }
    }
    return codes;
  });
  H.check('an image capture from elsewhere (the API) is refused while recording',
    apiCapture.every((c) => c === 'VIDEO_RECORDING_IN_PROGRESS'), apiCapture.join(', '));
  await page.screenshot({ path: path.join(ARTIFACTS, 'showroom-recording.png') });

  const pillBox = () => page.evaluate(() => {
    const r = document.getElementById('showroomRecIndicator').getBoundingClientRect();
    return { x: r.left, y: r.top, h: r.height };
  });
  const p0 = await pillBox();
  await page.mouse.move(p0.x + 14, p0.y + p0.h / 2); // on the dot, not the Stop button
  await page.mouse.down();
  await page.mouse.move(p0.x + 14 - 180, p0.y + p0.h / 2 + 140, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(600); // past the indicator's placement tick
  const p1 = await pillBox();
  H.check('the REC pill can be dragged elsewhere, and stays there',
    Math.abs(p1.x - (p0.x - 180)) < 2 && Math.abs(p1.y - (p0.y + 140)) < 2 && !!(await page.$('#showroomRecIndicator')),
    `${JSON.stringify(p0)} → ${JSON.stringify(p1)}`);

  // --- Esc: only when nothing else wants it -------------------------------------------
  await page.focus('#showroomTestField');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  H.check('Esc while typing in a field does not stop the recording', !!(await page.$('#showroomRecIndicator')));
  await page.evaluate(() => document.getElementById('showroomTestField').blur());
  await page.evaluate(async () => {
    const { confirmDialog } = await import('./ui/ConfirmModal.js');
    window.__confirmed = confirmDialog('A question', { title: 'Test dialog' });
  });
  await page.waitForSelector('#confirmModal:not([hidden])', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const afterDialogEsc = await page.evaluate(() => ({
    dialogClosed: document.getElementById('confirmModal').hidden, recording: !!document.getElementById('showroomRecIndicator'),
  }));
  H.check('Esc with a dialog open closes the dialog, not the recording', afterDialogEsc.dialogClosed && afterDialogEsc.recording, JSON.stringify(afterDialogEsc));
  await page.evaluate(async () => (await import('./ui/FeatureSearch.js')).openFeatureSearch());
  await page.waitForSelector('#featureSearchOverlay:not([hidden])', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const afterPaletteEsc = await page.evaluate(() => ({
    paletteClosed: document.getElementById('featureSearchOverlay').hidden, recording: !!document.getElementById('showroomRecIndicator'),
  }));
  H.check('Esc in the search palette closes it, not the recording', afterPaletteEsc.paletteClosed && afterPaletteEsc.recording, JSON.stringify(afterPaletteEsc));
  // A window's ≡ menu: it closes itself on Esc in the capture phase, so the
  // recording must look before it does.
  await page.click('#cvPanelBody-showroom >> xpath=.. >> .cv-panel-menu-btn');
  await page.waitForSelector('.cv-panel-menu', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const afterMenuEsc = await page.evaluate(() => ({
    menuClosed: !document.querySelector('.cv-panel-menu'), recording: !!document.getElementById('showroomRecIndicator'),
  }));
  H.check('Esc with a window menu open closes the menu, not the recording', afterMenuEsc.menuClosed && afterMenuEsc.recording, JSON.stringify(afterMenuEsc));

  await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
  const escSeenBefore = await page.evaluate(() => window.__escSeen);
  const esc = await downloadOf(page, () => page.keyboard.press('Escape'));
  H.check('Esc with nothing open stops the free recording and downloads it', esc.size > 1000 && ['mp4', 'webm'].includes(signature(esc.file)), `${esc.name} ${esc.size} B`);
  H.check('the Esc that stops it goes no further', await page.evaluate(() => window.__escSeen) === escSeenBefore);
  await page.waitForTimeout(200);
  const afterStop = await panelState();
  H.check('the window unfolds after the recording', !afterStop.collapsed && !afterStop.status, JSON.stringify(afterStop));
  H.check('Download ▸ Image… is back after the recording', !afterStop.imageDisabled && !/recording/i.test(afterStop.imageTitle), JSON.stringify(afterStop));

  // --- an encoder failure mid free-recording: stops at once, saves what came before ---
  const injectEncodeFailure = (atCall) => page.evaluate((n) => {
    const original = VideoEncoder.prototype.encode;
    let calls = 0;
    VideoEncoder.prototype.encode = function failingEncode(...args) {
      calls += 1;
      if (calls === n) {
        VideoEncoder.prototype.encode = original;
        throw new Error('injected encoder failure');
      }
      return original.apply(this, args);
    };
  }, atCall);
  await injectEncodeFailure(12);
  const tFail = Date.now();
  const salvaged = await downloadOf(page, () => page.click('#showroomStartBtn'), 30000);
  const failMs = Date.now() - tFail;
  await page.waitForTimeout(200);
  const failStatus = await page.textContent('#showroomStatus');
  H.check('an encoder failure stops the free recording by itself, and says why',
    /encoder failed \(injected encoder failure\)/.test(failStatus) && /Saved/.test(failStatus) && failMs < 15000, `${failStatus} (${failMs} ms)`);
  H.check('what was encoded before the failure is a real clip', salvaged.size > 500 && ['mp4', 'webm'].includes(signature(salvaged.file)),
    `${salvaged.name} ${salvaged.size} B`);
  const salvagedMeta = probe(salvaged.file);
  if (salvagedMeta) H.check('the saved clip holds the frames before the failure', salvagedMeta.frames >= 5 && salvagedMeta.frames <= 11, JSON.stringify(salvagedMeta));
  const afterFail = await panelState();
  H.check('after the failure: pill gone, window unfolded, Image… back, Start ready',
    !(await page.$('#showroomRecIndicator')) && !afterFail.collapsed && !afterFail.imageDisabled
    && /Start/.test(await page.textContent('#showroomStartBtn')), JSON.stringify(afterFail));

  await injectEncodeFailure(1);
  let failDownload = false;
  const onFailDownload = () => { failDownload = true; };
  page.on('download', onFailDownload);
  await page.click('#showroomStartBtn');
  const nothing = await H.waitFor(page, () => /Nothing could be saved/.test(document.getElementById('showroomStatus').textContent), { timeout: 15000, interval: 100 });
  await page.waitForTimeout(500);
  page.off('download', onFailDownload);
  H.check('a failure before any frame: stopped, nothing downloaded, and the window says so',
    !!nothing && !failDownload && !(await page.$('#showroomRecIndicator')), await page.textContent('#showroomStatus'));
  for (let i = errors.length - 1; i >= 0; i--) if (/injected encoder failure|recording failed/.test(errors[i])) errors.splice(i, 1);

  // --- Size and Quality: ½ of screen, 480p; the bitrate follows Quality ---------------
  await H.setSelect(page, 'showroomArea', 'view');
  const viewPx = await page.evaluate(async () => (await import('./render/index.js')).viewRegionPixels(null));
  const even = (n) => Math.max(2, 2 * Math.floor(n / 2));
  const wantHalf = { width: even(viewPx.width / 2), height: even(viewPx.height / 2) };
  const want480 = viewPx.width >= viewPx.height
    ? { width: even((480 * viewPx.width) / viewPx.height), height: 480 }
    : { width: 480, height: even((480 * viewPx.height) / viewPx.width) };
  const infoAt = async (size, quality) => {
    await H.setSelect(page, 'showroomResolution', size);
    await H.setSelect(page, 'showroomQuality', quality);
    await H.waitFor(page, () => /Mbit\/s/.test(document.getElementById('showroomInfo').textContent), { timeout: 10000, interval: 100 });
    const text = await page.textContent('#showroomInfo');
    const [, w, h] = text.match(/(\d+)×(\d+)/) || [];
    return { text, width: Number(w), height: Number(h), mbps: Number((text.match(/~([\d.]+) Mbit\/s/) || [])[1]) };
  };
  const half = await infoAt('half', 'balanced');
  H.check('"½ of screen" is half the view\'s pixels each way, even', half.width === wantHalf.width && half.height === wantHalf.height,
    `${half.text} want ${wantHalf.width}×${wantHalf.height} (view ${viewPx.width}×${viewPx.height})`);
  const sd = await infoAt('480p', 'balanced');
  H.check('480p sets the short side to 480', sd.width === want480.width && sd.height === want480.height, `${sd.text} want ${want480.width}×${want480.height}`);
  const small = await infoAt('480p', 'small');
  const high = await infoAt('480p', 'high');
  H.check('Quality sets the bitrate: Small file 0.4×, High 2× Balanced',
    Math.abs(small.mbps / sd.mbps - 0.4) < 0.05 && Math.abs(high.mbps / sd.mbps - 2) < 0.1,
    `${small.mbps} / ${sd.mbps} / ${high.mbps} Mbit/s`);
  H.check('the free recording\'s line estimates the size per minute', /up to ≈[\d.]+ (MB|kB)\/min/.test(high.text), high.text);
  const quality360 = await page.evaluate(() => {
    document.getElementById('showroomModeTurntable').click();
    const q = document.getElementById('showroomQuality').value;
    document.getElementById('showroomModeFree').click();
    return { turn: q, free: document.getElementById('showroomQuality').value };
  });
  H.check('each mode keeps its own Quality', quality360.turn === 'balanced' && quality360.free === 'high', JSON.stringify(quality360));
  // The same motion (auto-rotation) at Small file and at High.
  const setAutoRotation = (on) => page.evaluate(async (spin) => {
    const { app, general } = await import('./state/store.js');
    const THREE = await import('./external/three/three.module.js');
    general.autoRandomEnabled = spin;
    app.angularVelocity = spin ? new THREE.Vector3(0.1, 0.6, 0) : null;
  }, on);
  await setAutoRotation(true);
  const spinSizes = {};
  for (const q of ['small', 'high']) {
    await H.setSelect(page, 'showroomResolution', 'half');
    await H.setSelect(page, 'showroomQuality', q);
    await page.click('#showroomStartBtn');
    await page.waitForSelector('#showroomRecIndicator', { timeout: 10000 });
    await page.waitForTimeout(2500);
    const clip = await downloadOf(page, () => page.click('#showroomRecStopBtn'));
    const m = probe(clip.file);
    spinSizes[q] = { bytes: clip.size, frames: m?.frames };
    await page.waitForTimeout(300);
  }
  await setAutoRotation(false);
  await settledCamera(page);
  // The encoder gets 5x the bitrate at High (checked exactly below); how much
  // of it lands in the file is the encoder's: H.264 in Chromium tracks it
  // (~4.7x), VP9 in Firefox at software GL's ~8 fps gives ~1.6-1.9x. Two
  // clips at the same Quality differ by up to ~1.1x, so 1.3x tells them apart.
  H.check('a moving view at High makes a clearly bigger file than at Small file', spinSizes.high.bytes > 1.3 * spinSizes.small.bytes,
    JSON.stringify(spinSizes));

  // --- a free recording draws the overlays as the image export does ------------------
  // A floating colour bar (forces 0 .. 0.011 eV/Å, ticks 0.0025 …) next to
  // the gizmo and its axes legend: the frame and a PNG export of the same
  // area at the same size draw the same texts at the same places and the
  // gizmo in the same box (a spy on the canvas painter both draw with), and
  // the decoded frame's pixels agree with the PNG's there.
  const FORCES = [
    '5', 'Lattice="8 0 0 0 8 0 0 0 8" Properties=species:S:1:pos:R:3:forces:R:3',
    'Na 1 1 1   0.0001 0 0', 'Cl 4 1 1   0 0.002 0', 'Na 1 4 1   0 0 0.0084', 'Cl 4 4 1   0.003 0 0', 'Na 1 1 4   0 0 0',
  ].join('\n');
  await page.evaluate(async (text) => (await import('./core/crystal-viewer.js')).loadStructure(text, 'small.xyz'), FORCES);
  await page.waitForTimeout(1200);
  await page.evaluate(() => { const t = document.getElementById('showForcesToggle'); if (!t.checked) t.click(); });
  await page.waitForTimeout(500);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('forces'));
  await page.waitForTimeout(500);
  await H.setSelect(page, 'forceColorMapSelect', 'viridis');
  await page.evaluate(async () => {
    const { listActiveColorBars } = await import('./ui/ColorBarRegistry.js');
    listActiveColorBars().find((b) => b.id === 'force').instance.floatAtAnchor({ edgeX: 'left', offsetX: 60, edgeY: 'bottom', offsetY: 200 });
    (await import('./ui/panels/PanelManager.js')).closePanel('forces');
  });
  await page.waitForTimeout(600);
  // Everything the canvas painter draws, while window.__paintLog is a list.
  await page.evaluate(async () => {
    const { CanvasPainter } = await import('./render/exportPainters.js');
    const { app } = await import('./state/store.js');
    const P = CanvasPainter.prototype;
    const r = (v) => Math.round(v * 100) / 100;
    const log = (entry) => { if (window.__paintLog) window.__paintLog.push(entry); };
    const { text, richText, image, gradientRect } = P;
    P.text = function spyText(str, x, y, opts = {}) {
      log(`text ${str} @${r(x)},${r(y)} ${r(opts.fontPx || 0)}px`);
      return text.call(this, str, x, y, opts);
    };
    P.richText = function spyRichText(raw, x, y, opts = {}) {
      log(`legend ${raw} @${r(x)},${r(y)}`);
      return richText.call(this, raw, x, y, opts);
    };
    P.gradientRect = function spyGradient(x, y, w, h, rad, opts) {
      log(`bar @${r(x)},${r(y)} ${r(w)}×${r(h)}`);
      return gradientRect.call(this, x, y, w, h, rad, opts);
    };
    P.image = function spyImage(el, x, y, w, h) {
      log(`image ${el === app.gizmoRenderer?.domElement ? 'gizmo' : el.className} @${r(x)},${r(y)} ${r(w)}×${r(h)}`);
      return image.call(this, el, x, y, w, h);
    };
    window.__videoConfigs = [];
    const configure = VideoEncoder.prototype.configure;
    VideoEncoder.prototype.configure = function spyConfigure(cfg) {
      // The codec the app settled on (Firefox without an H.264 encoder: VP9).
      const codec = cfg.codec.startsWith('avc1') ? 'avc' : cfg.codec.startsWith('vp09') ? 'vp9' : 'vp8';
      window.__videoConfigs.push({ width: cfg.width, height: cfg.height, bitrate: cfg.bitrate, codec });
      return configure.call(this, cfg);
    };
  });
  const liveGizmo = () => page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    const c = app.gizmoRenderer.domElement;
    return { w: c.width, h: c.height, css: `${c.style.width}×${c.style.height}`, pr: app.gizmoRenderer.getPixelRatio() };
  });
  const gizmoBefore = await liveGizmo();
  await H.setSelect(page, 'showroomResolution', 'half');
  await H.setSelect(page, 'showroomQuality', 'high');
  await page.evaluate(() => { window.__paintLog = []; window.__videoConfigs.length = 0; });
  await page.click('#showroomStartBtn');
  await page.waitForSelector('#showroomRecIndicator', { timeout: 10000 });
  await page.waitForTimeout(1500);
  const overlayRec = await downloadOf(page, () => page.click('#showroomRecStopBtn'));
  const freeRun = await page.evaluate(async () => {
    const { pickBitrate } = await import('./render/index.js');
    const log = window.__paintLog;
    window.__paintLog = null;
    const cfg = window.__videoConfigs[0];
    const fps = Number(document.getElementById('showroomFps').value);
    return { log, cfg, want: cfg && pickBitrate({ width: cfg.width, height: cfg.height, fps, codec: cfg.codec, quality: 'high' }) };
  });
  await page.waitForTimeout(300);
  const gizmoAfter = await liveGizmo();
  H.check('the live gizmo is left at its own size after the recording', JSON.stringify(gizmoAfter) === JSON.stringify(gizmoBefore),
    `${JSON.stringify(gizmoBefore)} → ${JSON.stringify(gizmoAfter)}`);
  H.check('½ of screen, High: the encoder gets half the view at the High bitrate',
    !!freeRun.cfg && freeRun.cfg.bitrate === freeRun.want && freeRun.cfg.width === wantHalf.width && freeRun.cfg.height === wantHalf.height,
    JSON.stringify(freeRun.cfg));
  const overlayMeta = probe(overlayRec.file);
  if (overlayMeta) {
    H.check('"½ of screen" records half the view\'s pixels', overlayMeta.width === wantHalf.width && overlayMeta.height === wantHalf.height,
      `${overlayMeta.width}×${overlayMeta.height}`);
  }
  const W = freeRun.cfg?.width ?? wantHalf.width;
  const Hh = freeRun.cfg?.height ?? wantHalf.height;
  const exported = await page.evaluate(async ({ w, h }) => {
    const { captureSceneToPng } = await import('./render/index.js');
    const { cropToOutputRect, viewFraction, gizmoOutputRect, colorToCss } = await import('./render/ImageExportModule.js');
    const { listActiveColorBars } = await import('./ui/ColorBarRegistry.js');
    const { app } = await import('./state/store.js');
    window.__paintLog = [];
    const blob = await captureSceneToPng({ width: w, height: h });
    const log = window.__paintLog;
    window.__paintLog = null;
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const viewRect = document.getElementById('view').getBoundingClientRect();
    const full = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const bar = listActiveColorBars().find((b) => b.id === 'force').instance;
    const s = bar.getSettings();
    const bg = colorToCss(app.scene.background);
    return {
      log, png: btoa(bin),
      labels: [s.minText, s.maxText, ...s.ticks.map((t) => t.label)],
      barRect: cropToOutputRect(viewFraction(bar.getVisualRect(), viewRect), full, w, h),
      gizmoRect: gizmoOutputRect(w, h, full, viewRect),
      bg: [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)),
    };
  }, { w: W, h: Hh });
  const uniq = (l) => [...new Set(l || [])].sort();
  const freeSet = uniq(freeRun.log);
  const exportSet = uniq(exported.log);
  H.check('the frame draws what the PNG export draws, at the same places (texts, colour bar, gizmo box)',
    freeSet.length > 0 && JSON.stringify(freeSet) === JSON.stringify(exportSet),
    JSON.stringify({ onlyVideo: freeSet.filter((e) => !exportSet.includes(e)), onlyPng: exportSet.filter((e) => !freeSet.includes(e)) }));
  H.check('the colour bar\'s Min/Max and ticks are in the video (0 … 0.011, 0.0025 …)',
    exported.labels.includes('0.011') && exported.labels.includes('0.0025')
    && exported.labels.every((l) => freeSet.some((e) => e.startsWith(`text ${l} @`))), JSON.stringify(exported.labels));
  H.check('the gizmo is drawn into the video, rendered as the export renders it', freeSet.some((e) => e.startsWith('image gizmo @')),
    freeSet.filter((e) => e.startsWith('image')).join(' | '));
  const pngFile = path.join(ARTIFACTS, 'showroom-overlay-export.png');
  fs.writeFileSync(pngFile, Buffer.from(exported.png, 'base64'));
  const frameRgb = rgbOf(overlayRec.file, { lastFrame: true, width: W, height: Hh });
  const pngRgb = rgbOf(pngFile);
  if (frameRgb && pngRgb && exported.barRect && exported.gizmoRect) {
    try {
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-sseof', '-0.5', '-i', overlayRec.file, '-update', '1', path.join(ARTIFACTS, 'showroom-overlay-frame.png')]);
    } catch { /* the comparison below does not need it */ }
    const out = {};
    for (const [name, rect] of [['colour bar', exported.barRect], ['gizmo', exported.gizmoRect]]) {
      out[name] = inkAgreement(frameRgb, pngRgb, exported.bg, W, rect);
    }
    H.check('decoded frame and PNG export agree pixel by pixel over the colour bar and the gizmo',
      Object.values(out).every(({ pixels, diff, ink }) => pixels > 40 && diff < ink / 2.5), JSON.stringify(out));
  }

  // Structure only: none of it, in the frame or drawn at all.
  await page.evaluate(() => { const c = document.getElementById('showroomStructureOnly'); if (!c.checked) c.click(); });
  await H.setSelect(page, 'showroomResolution', '480p');
  await H.setSelect(page, 'showroomQuality', 'small');
  await page.evaluate(() => { window.__paintLog = []; window.__videoConfigs.length = 0; });
  await page.click('#showroomStartBtn');
  await page.waitForSelector('#showroomRecIndicator', { timeout: 10000 });
  await page.waitForTimeout(1000);
  const bareRec = await downloadOf(page, () => page.click('#showroomRecStopBtn'));
  const bareRun = await page.evaluate(async () => {
    const { pickBitrate } = await import('./render/index.js');
    const { gizmoOutputRect } = await import('./render/ImageExportModule.js');
    const log = window.__paintLog;
    window.__paintLog = null;
    const cfg = window.__videoConfigs[0];
    const fps = Number(document.getElementById('showroomFps').value);
    const viewRect = document.getElementById('view').getBoundingClientRect();
    return {
      log, cfg, want: cfg && pickBitrate({ width: cfg.width, height: cfg.height, fps, codec: cfg.codec, quality: 'small' }),
      gizmoRect: cfg && gizmoOutputRect(cfg.width, cfg.height, { x0: 0, y0: 0, x1: 1, y1: 1 }, viewRect),
    };
  });
  H.check('Structure only: no gizmo, colour bar or legend drawn into the video', Array.isArray(bareRun.log) && bareRun.log.length === 0,
    (bareRun.log || []).slice(0, 4).join(' | '));
  H.check('480p, Small file: the encoder gets 480p at the Small-file bitrate (0.4× Balanced)',
    !!bareRun.cfg && bareRun.cfg.width === want480.width && bareRun.cfg.height === want480.height && bareRun.cfg.bitrate === bareRun.want,
    JSON.stringify(bareRun.cfg));
  const bareMeta = probe(bareRec.file);
  if (bareMeta) H.check('480p records 480 rows', bareMeta.width === want480.width && bareMeta.height === want480.height, `${bareMeta.width}×${bareMeta.height}`);
  const bareRgb = bareRun.cfg && rgbOf(bareRec.file, { lastFrame: true, width: bareRun.cfg.width, height: bareRun.cfg.height });
  if (bareRgb && bareRun.gizmoRect) {
    const d = meanDiffFrom(bareRgb, exported.bg, bareRun.cfg.width, bareRun.gizmoRect);
    H.check('Structure only: the gizmo\'s corner is plain background in the frame', d < 4, `mean diff from background ${d.toFixed(2)}`);
  }
  await page.evaluate(() => { const c = document.getElementById('showroomStructureOnly'); if (c.checked) c.click(); });

  // --- ray / path tracing: a warning; free recording is off ------------------
  // Only the render style is switched — nothing waits for a trace to converge,
  // so this stays cheap without a GPU.
  const tracerState = () => page.evaluate(() => {
    const w = document.getElementById('showroomTracerWarning');
    const start = document.getElementById('showroomStartBtn');
    return { warning: !w.hidden && w.getClientRects().length > 0, text: w.textContent, startDisabled: start.disabled, startTitle: start.title };
  });
  await page.evaluate(async () => { (await import('./state/store.js')).general.rtResolutionScale = 0.3; });
  await page.click('#showroomModeTurntable');
  await H.setSelect(page, 'renderPipelineMenu', 'raytrace');
  await page.waitForTimeout(300);
  let tr = await tracerState();
  H.check('ray tracing: the 360° mode shows a warning (slow; Detail: Fine and Quality: High for sharpness)',
    tr.warning && /Ray tracing is on/.test(tr.text) && /Detail: Fine/.test(tr.text) && /Quality: High/.test(tr.text), tr.text);
  // With Fine chosen it says what that costs (only the setting changes:
  // nothing is traced).
  await H.setSelect(page, 'showroomDetail', 'fine');
  tr = await tracerState();
  H.check('ray tracing at Detail: Fine: the warning says each frame is traced at 2×, about 4× the time',
    tr.warning && /at 2× \(Detail: Fine, about 4× the time/.test(tr.text) && /Quality: High/.test(tr.text), tr.text);
  await H.setSelect(page, 'showroomDetail', 'normal');
  await page.click('#showroomModeFree');
  await page.waitForTimeout(200);
  tr = await tracerState();
  H.check('ray tracing: free recording is off, with the reason', tr.warning && tr.startDisabled
    && /Free recording is off/.test(tr.text) && /Free recording is off/.test(tr.startTitle), JSON.stringify(tr).slice(0, 200));
  await H.setSelect(page, 'renderPipelineMenu', 'forward');
  await page.waitForTimeout(300);
  tr = await tracerState();
  H.check('back to a raster style: no warning, Start enabled', !tr.warning && !tr.startDisabled, JSON.stringify(tr).slice(0, 160));
  // Switching to ray tracing during a free recording stops it and saves it.
  await H.setSelect(page, 'showroomArea', 'view');
  const switched = await downloadOf(page, async () => {
    await page.click('#showroomStartBtn');
    await page.waitForSelector('#showroomRecIndicator', { timeout: 10000 });
    await page.waitForTimeout(800);
    await H.setSelect(page, 'renderPipelineMenu', 'raytrace');
  }, 60000);
  const switchedStatus = await page.textContent('#showroomStatus');
  H.check('switching to ray tracing mid-recording stops it, saves the file and says why',
    switched.size > 0 && /ray or path tracing was switched on/.test(switchedStatus) && !(await page.isVisible('#showroomRecIndicator')),
    `${switched.size} B · ${switchedStatus.slice(0, 120)}`);
  await H.setSelect(page, 'renderPipelineMenu', 'forward');

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
