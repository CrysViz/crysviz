// MD frames kept on disk (io/diskFrameStore.js), NEP:
//
//   1. A run above the trajectory memory limit offers "Keep the frames on
//      disk"; the run then writes its frames to a file in the browser's file
//      storage and memory holds only their small part.
//   2. Frames read back from the file (cache emptied) are the frames that
//      were saved; a .crysviz save reads them all.
//   3. Kept across a reload (Keep structures after reload), the trajectory
//      names its file instead of copying it, comes back over the same file,
//      and Continue MD goes on from its last frame.
//   4. Deleting the row removes its file once the kept list no longer names
//      it; with keeping off, a reload removes files nothing uses.
//   5. Deleting the row while its run fills it stops the run, with no errors
//      from the closed file and no file left behind (keeping on and off).
'use strict';
const H = require('../harness');

const SI8 = `Si8
1.0
5.43 0 0
0 5.43 0
0 0 5.43
Si
8
direct
0 0 0
0 0.5 0.5
0.5 0 0.5
0.5 0.5 0
0.25 0.25 0.25
0.25 0.75 0.75
0.75 0.25 0.75
0.75 0.75 0.25
`;

const statusText = (page) => page.evaluate(() => document.querySelector('[data-role="source-state"]')?.textContent ?? '');
const runFiles = (page) => page.evaluate(async () => {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('runs');
    const out = [];
    for await (const [name, handle] of dir.entries()) out.push({ name, size: (await handle.getFile()).size });
    return out;
  } catch {
    return [];
  }
});

async function clickStart(page, { steps, stride }) {
  await page.evaluate(({ steps, stride }) => {
    document.getElementById('mdStepsInput').value = String(steps);
    document.getElementById('mdSaveStrideInput').value = String(stride);
    document.getElementById('mdTemperatureInput').value = '300';
    document.getElementById('mdStartBtn').click();
  }, { steps, stride });
}

async function waitForRunEnd(page) {
  await page.waitForFunction(() => {
    const text = document.querySelector('[data-role="source-state"]')?.textContent ?? '';
    return /^(Finished|Stopped) at step \d+\.|MD failed/.test(text) && !document.getElementById('mdStartBtn')?.disabled;
  }, null, { timeout: 180000 });
}

async function until(page, fn, { timeout = 20000, interval = 500 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > deadline) return false;
    await page.waitForTimeout(interval);
  }
}

/** Positions of frame k of the MD row, read from the file (cache emptied first). */
const frameFromDisk = (page, k) => page.evaluate(async (k) => {
  const { structureShip } = await import('./state/store.js');
  const c = structureShip.container.find((x) => x.fileName.startsWith('md_'));
  c.store.cache.clear();
  const ph = await c.store.getFramePhysics(k);
  return Array.from(ph.positions);
}, k);

(async () => {
  const { browser, page, errors } = await H.launchApp();
  // Frames on disk are experimental: only with ?experimental on the address.
  await page.goto(`${page.url().split(/[?#]/)[0]}?experimental`, { waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(5000);
  await page.evaluate(async (t) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(t, 'SiD');
    const { setPanelPref } = await import('./ui/panels/PanelManager.js');
    setPanelPref('trajectoryMemoryGiB', 0.5);
  }, SI8);
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('#BackendModeSwitch button[data-mode="md"]')?.click());
  await page.waitForTimeout(400);

  // ---- 1. on disk ---------------------------------------------------------------
  await clickStart(page, { steps: 2000000, stride: 1 });
  const offered = await page.waitForSelector('#runMemDisk', { timeout: 10000 }).then(() => true, () => false);
  H.check('the dialog offers to keep the frames on disk', offered);
  if (!offered) { await H.finish(browser); return; }
  await H.clickById(page, 'runMemDisk');
  await page.waitForFunction(() => /step \d+ \//.test(document.querySelector('[data-role="source-state"]')?.textContent ?? ''), null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => document.getElementById('mdStopBtn').click());
  await waitForRunEnd(page);
  const info = await page.evaluate(async () => {
    const { structureShip } = await import('./state/store.js');
    const c = structureShip.container.find((x) => x.fileName.startsWith('md_'));
    await c.store.flush();
    return {
      disk: typeof c.store.describe === 'function', frames: c.frameCount, bytes: c.store.fileBytes,
      file: c.store.file, stride: document.getElementById('mdSaveStrideInput').value, name: c.fileName,
    };
  });
  let files = await runFiles(page);
  H.check('the run keeps its frames in a file', info.disk && info.frames > 20 && info.stride === '1', JSON.stringify(info));
  // 8 atoms: positions and forces, 8 · 48 B a frame; the seed frame has no forces (8 · 24 B).
  H.check('the file holds positions and forces of every frame',
    files.length === 1 && files[0].name === info.file && files[0].size === (info.frames - 1) * 8 * 48 + 8 * 24 && info.bytes === files[0].size,
    JSON.stringify({ files, frames: info.frames }));

  // ---- 2. read back --------------------------------------------------------------
  const k = Math.floor(info.frames / 2);
  const fromRun = await page.evaluate(async (k) => {
    const { structureShip } = await import('./state/store.js');
    const c = structureShip.container.find((x) => x.fileName.startsWith('md_'));
    return Array.from((await c.store.getFramePhysics(k)).positions);
  }, k);
  const fromDisk = await frameFromDisk(page, k);
  H.check('a frame read back from the file is the frame saved',
    fromDisk.length === 24 && fromDisk.every((v, i) => v === fromRun[i]), `${fromDisk.slice(0, 3)} vs ${fromRun.slice(0, 3)}`);
  const shown = await page.evaluate(async (k) => {
    const { structureShip, fileBrowser } = await import('./state/store.js');
    const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
    const i = structureShip.container.findIndex((x) => x.fileName.startsWith('md_'));
    structureShip.container[i].store.cache.clear();
    selectStructure(i, k);
    await new Promise((r) => setTimeout(r, 1500));
    return fileBrowser.selectedStructure.atoms.map((a) => a.position).flat();
  }, k);
  H.check('the player shows a frame read from the file', shown.length === 24 && shown.every((v, i) => Math.abs(v - fromRun[i]) < 1e-12),
    `${shown.slice(0, 3)} vs ${fromRun.slice(0, 3)}`);
  const saved = await page.evaluate(async () => {
    const { captureStateAsync } = await import('./ui/ShareModule.js');
    const state = await captureStateAsync({ includeFrames: true });
    return { frames: state.frames.length, mid: state.frames[Math.floor(state.frames.length / 2)].positions.flat() };
  });
  H.check('a .crysviz save reads every frame from the file', saved.frames === info.frames
    && saved.mid.every((v, i) => v === fromRun[i]), `${saved.frames} frames`);

  // ---- 3. kept across a reload -----------------------------------------------------
  await page.evaluate(async () => {
    const { structureShip } = await import('./state/store.js');
    const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
    const i = structureShip.container.findIndex((x) => x.fileName.startsWith('md_'));
    selectStructure(i, structureShip.container[i].frameCount - 1);
    const k = await import('./ui/KeepStructures.js');
    await k.setKeepEnabled(true);
    await k.flushKeptStructures();
  });
  const keptSession = await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('kept');
    const out = [];
    for await (const [name, handle] of dir.entries()) {
      if (!name.endsWith('.crysviz')) continue;
      const state = JSON.parse(await (await handle.getFile()).text());
      out.push({ name, size: (await handle.getFile()).size, disk: !!state.diskFrames, frames: state.frames?.length ?? 0 });
    }
    return out;
  });
  const mdSession = keptSession.find((x) => x.disk);
  H.check('kept by naming its file: the session holds no frames', keptSession.length === 2 && mdSession && mdSession.frames === 0
    && mdSession.size < info.frames * 500, JSON.stringify(keptSession));
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(7000);
  const back = await page.evaluate(async (name) => {
    const { structureShip, fileBrowser } = await import('./state/store.js');
    const c = structureShip.container.find((x) => x.fileName === name);
    return c ? {
      disk: typeof c.store.describe === 'function', frames: c.frameCount, file: c.store.file,
      selected: structureShip.container[fileBrowser.selectedRowIndex] === c,
      velocities: !!fileBrowser.selectedStructure?.velocities,
    } : null;
  }, info.name);
  H.check('after the reload the trajectory is back over the same file', back?.disk && back.frames === info.frames && back.file === info.file,
    JSON.stringify(back));
  const fromDiskAfter = await frameFromDisk(page, k);
  H.check('…with the same frames', fromDiskAfter.every((v, i) => v === fromRun[i]));
  H.check('…and its last frame shown with its velocities', back?.selected && back.velocities, JSON.stringify(back));
  await page.evaluate(() => document.querySelector('#BackendModeSwitch button[data-mode="md"]')?.click());
  await page.waitForTimeout(400);
  await clickStart(page, { steps: 20, stride: 4 });
  await waitForRunEnd(page);
  const continued = await page.evaluate(async (name) => {
    const { structureShip } = await import('./state/store.js');
    const rows = structureShip.container.filter((x) => x.fileName.startsWith('md_'));
    return { rows: rows.length, frames: rows[0]?.frameCount };
  }, info.name);
  H.check('Continue MD goes on in the same trajectory, on disk', continued.rows === 1 && continued.frames >= info.frames + 5,
    `${info.frames} → ${JSON.stringify(continued)}; ${await statusText(page)}`);

  // ---- 4. clean-up ------------------------------------------------------------------
  await page.evaluate(async (name) => {
    const { structureShip } = await import('./state/store.js');
    const i = structureShip.container.findIndex((x) => x.fileName === name);
    document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.delete').click();
  }, info.name);
  const removed = await until(page, async () => (await runFiles(page)).length === 0);
  H.check('deleting the row removes its file once the kept list drops it', removed, JSON.stringify(await runFiles(page)));

  // ---- 5. deleted while its run fills it ---------------------------------------------
  // The run stops; nothing reads the closed file (each saved frame used to
  // read the last one back: "read past the end" errors nobody handled, and an
  // empty file opened anew); its file goes — with keeping on (the row was
  // never in the kept list) and off.
  const deleteMidRun = async (label) => {
    await page.evaluate(async (t) => {
      await (await import('./core/crystal-viewer.js')).loadStructure(t, 'SiE');
    }, SI8);
    await page.waitForTimeout(800);
    await clickStart(page, { steps: 2000000, stride: 1 });
    await page.waitForSelector('#runMemDisk', { timeout: 10000 });
    await H.clickById(page, 'runMemDisk');
    await page.waitForFunction(() => /step \d+ \//.test(document.querySelector('[data-role="source-state"]')?.textContent ?? ''), null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    const before = await runFiles(page);
    const errorsBefore = errors.length;
    await page.evaluate(async () => {
      const { structureShip } = await import('./state/store.js');
      const i = structureShip.container.findIndex((x) => x.fileName.startsWith('md_'));
      document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.delete').click();
    });
    await waitForRunEnd(page);
    const status = await statusText(page);
    await page.waitForTimeout(1500); // frames the run computed meanwhile would have read the file
    const gone = await until(page, async () => (await runFiles(page)).length === 0);
    const names = await page.evaluate(async () => (await import('./state/store.js')).structureShip.container.map((c) => c.fileName));
    const fresh = errors.slice(errorsBefore).filter((e) => !/esm\.sh|plotly|Failed to load resource|net::/i.test(e));
    H.check(`${label}: deleting the row stops its run, which says why`, /^Stopped at step \d+\. Its trajectory was deleted\.$/.test(status)
      && !names.some((n) => n.startsWith('md_')), `${status} ${JSON.stringify(names)}`);
    H.check(`${label}: no errors from the closed frames file`, fresh.length === 0, fresh.slice(0, 2).join(' | '));
    H.check(`${label}: its frames file is removed`, before.length === 1 && gone, `${JSON.stringify(before)} → ${JSON.stringify(await runFiles(page))}`);
  };
  await deleteMidRun('keeping on');

  // A leftover file of an earlier session, keeping off: removed at start-up.
  await page.evaluate(async () => {
    const k = await import('./ui/KeepStructures.js');
    window.__keepOff = k.setKeepEnabled(false);
  });
  await page.waitForSelector('#keepOffConfirm', { timeout: 10000 });
  await H.clickById(page, 'keepOffConfirm');
  await page.evaluate(async () => { await window.__keepOff; });
  await deleteMidRun('keeping off');
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('runs', { create: true });
    const file = await dir.getFileHandle('0123456789abcdef.frames', { create: true });
    const w = await file.createWritable();
    await w.write(new Uint8Array(96));
    await w.close();
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(6000);
  H.check('keeping off: a reload removes frames files nothing uses', (await runFiles(page)).length === 0, JSON.stringify(await runFiles(page)));

  const pageErrors = errors.filter((e) => !/esm\.sh|plotly|Failed to load resource|net::/i.test(e));
  H.check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
