// Showroom window (ui/ShowroomPanel.js, render/ShowroomModule.js): opened
// from Download ▸ Video…; Preview turns the view about the screen's vertical
// axis and Stop restores the exact start camera; a grab on the canvas ends
// the preview; Record (through the crop overlay's region path) downloads a
// real MP4 whose frames turn the structure, with the camera restored
// afterwards; Cancel stops a recording without a download; the generic
// recorder falls back to WebM (VP9) without H.264 and to MediaRecorder
// without WebCodecs; a free recording (Start, a scripted camera drag, Stop
// or Esc) downloads a valid clip of about the recorded length. Containers are
// checked by signature ('ftyp' box / EBML header) and, where ffprobe exists,
// by frame count and duration.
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
  await page.click('#showroomCancelBtn');
  const cancelled = await H.waitFor(page, () => /cancelled/i.test(document.getElementById('showroomStatus').textContent), { timeout: 30000, interval: 200 });
  await page.waitForTimeout(500);
  page.off('download', onDownload);
  H.check('Cancel stops the recording without a download', !!cancelled && !cancelDownload);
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

  // --- Esc stops (and saves) too ----------------------------------------------------
  await H.setSelect(page, 'showroomArea', 'view');
  await page.click('#showroomStartBtn');
  await page.waitForSelector('#showroomRecIndicator', { timeout: 10000 });
  await page.waitForTimeout(700);
  const esc = await downloadOf(page, () => page.keyboard.press('Escape'));
  H.check('Esc stops the free recording and downloads it', esc.size > 1000 && ['mp4', 'webm'].includes(signature(esc.file)), `${esc.name} ${esc.size} B`);

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
