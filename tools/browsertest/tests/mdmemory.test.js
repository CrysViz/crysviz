// MD trajectories and memory (NEP):
//
//   1. A run whose saved frames would pass the trajectory memory limit
//      (Settings ▸ Memory) asks first: Cancel starts nothing, "Save every
//      n-th step" raises the save stride to fit and runs.
//   2. Only the trajectory's last frame keeps the MD velocities (all Continue
//      MD needs); they used to be kept on every frame, about half of an MD
//      frame's memory.
//   3. Continue MD from that last frame still goes on with its velocities,
//      in the same trajectory, and again only the new last frame has them.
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
const containerNames = (page) => page.evaluate(async () => (await import('./state/store.js')).structureShip.container.map((c) => c.fileName));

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

/** Frames of an MD row that hold velocities (records and the shown frame). */
const velocityFrames = (page, name) => page.evaluate(async (n) => {
  const { structureShip } = await import('./state/store.js');
  const c = structureShip.container.find((x) => x.fileName === n);
  const steps = new Set();
  for (const [step, rec] of c._frameStyles) if (rec?.attached?.velocities) steps.add(step);
  if (c._live?.velocities && c._liveStep >= 0) steps.add(c._liveStep);
  return { frames: c.frameCount, steps: [...steps].sort((a, b) => a - b) };
}, name);

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await page.evaluate(async (t) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(t, 'SiM');
    const { setPanelPref } = await import('./ui/panels/PanelManager.js');
    setPanelPref('trajectoryMemoryGiB', 0.5);
  }, SI8);
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('#BackendModeSwitch button[data-mode="md"]')?.click());
  await page.waitForTimeout(400);

  // ---- 1. above the limit: asked first ---------------------------------------
  // 8 atoms: 8·48 + 1024 = 1408 B a frame; 2 000 001 frames ≈ 2.6 GiB > 0.5 GiB.
  await clickStart(page, { steps: 2000000, stride: 1 });
  await page.waitForSelector('#runMemCancel', { timeout: 10000 });
  const message = await page.evaluate(() => document.getElementById('confirmModalMessage')?.textContent
    ?? document.querySelector('.lock-confirm-modal')?.textContent ?? '');
  const diskOffered = await page.evaluate(() => !!document.getElementById('runMemDisk'));
  await H.clickById(page, 'runMemCancel');
  await page.waitForTimeout(800);
  H.check('without ?experimental the dialog does not offer frames on disk', !diskOffered);
  H.check('the dialog names the limit', /trajectory memory limit of 0\.5 GiB/.test(message), message.slice(0, 200));
  H.check('Cancel starts nothing', /MD not started/.test(await statusText(page))
    && !(await containerNames(page)).some((n) => n.startsWith('md_')), await statusText(page));

  // budget 2^29 B: room = floor(2^29 / 1408) - 1 (seed) - 1 = 381 297 frames → every 6th step.
  await clickStart(page, { steps: 2000000, stride: 1 });
  await page.waitForSelector('#runMemStride', { timeout: 10000 });
  const strideLabel = await page.evaluate(() => document.getElementById('runMemStride')?.textContent ?? '');
  await H.clickById(page, 'runMemStride');
  await page.waitForFunction(() => /step \d+ \//.test(document.querySelector('[data-role="source-state"]')?.textContent ?? ''), null, { timeout: 120000 });
  const strideNow = await page.evaluate(() => document.getElementById('mdSaveStrideInput').value);
  H.check('"Save every n-th step" raises the stride to fit', strideNow === '6' && /every 6th step/.test(strideLabel), `${strideLabel} → ${strideNow}`);
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.getElementById('mdStopBtn').click());
  await waitForRunEnd(page);
  const mdName = (await containerNames(page)).find((n) => n.startsWith('md_'));
  const run1 = await page.evaluate(async (n) => {
    const { structureShip } = await import('./state/store.js');
    const c = structureShip.container.find((x) => x.fileName === n);
    return { frames: c.frameCount, steps: c.plotSeries.step.slice(0, 4) };
  }, mdName);
  H.check('the run saved every 6th step', run1.frames > 3 && run1.steps[1] === 6 && run1.steps[2] === 12, JSON.stringify(run1));

  // ---- 2. velocities on the last frame only ----------------------------------
  const v1 = await velocityFrames(page, mdName);
  H.check('only the last frame keeps the velocities', JSON.stringify(v1.steps) === JSON.stringify([v1.frames - 1]), JSON.stringify(v1));

  // ---- 3. Continue MD from the tip ---------------------------------------------
  await page.evaluate(async (n) => {
    const { structureShip } = await import('./state/store.js');
    const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
    const i = structureShip.container.findIndex((x) => x.fileName === n);
    selectStructure(i, structureShip.container[i].frameCount - 1);
  }, mdName);
  await page.waitForTimeout(800);
  await clickStart(page, { steps: 40, stride: 4 });
  await waitForRunEnd(page);
  const names = await containerNames(page);
  const v2 = await velocityFrames(page, mdName);
  // 40 steps saved every 4th: 10 frames, and the final step when it falls off the stride.
  H.check('Continue MD grows the same trajectory', names.filter((n) => n.startsWith('md_')).length === 1
    && v2.frames >= v1.frames + 10 && v2.frames <= v1.frames + 11,
    `${v1.frames} → ${v2.frames} frames; rows ${JSON.stringify(names)}`);
  H.check('…and again only its last frame keeps the velocities', JSON.stringify(v2.steps) === JSON.stringify([v2.frames - 1]), JSON.stringify(v2));

  const pageErrors = errors.filter((e) => !/esm\.sh|plotly|Failed to load resource|net::/i.test(e));
  H.check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
