// A running MD or relaxation and the Files table (NEP): the run animates and
// records its own working copy of the structure it started from, whatever
// row is selected meanwhile, and stops when its own row is deleted.
//
//   A. MD from its window: selecting another row mid-run leaves that row as
//      it was (the run used to move it, give it velocities and record it);
//      deleting the MD row stops the run ("Stopped at step N. Its trajectory
//      was deleted."), the source row is left as it was — one frame, no
//      velocities — and the next MD from it starts a new trajectory (it used
//      to be taken for a Continue MD of a single structure and fail).
//   B. The host's run_relax (from the 216-atom row, the 8-atom one selected
//      mid-run): the same — the row selected mid-run is left alone, deleting
//      the relax row stops the job (stopped, trajectoryDeleted).
//   C. The host's run_md: the same.
'use strict';
const H = require('../harness');

const SI = (name, n, jitter) => {
  const basis = [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0],
    [0.25, 0.25, 0.25], [0.25, 0.75, 0.75], [0.75, 0.25, 0.75], [0.75, 0.75, 0.25]];
  const pos = [];
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) for (let k = 0; k < n; k += 1) {
    basis.forEach((b) => pos.push([(b[0] + i) / n, (b[1] + j) / n, (b[2] + k) / n]));
  }
  const moved = pos.map((p, i) => p.map((x, k) => x + jitter * Math.sin(3 * i + 5 * k + 1)));
  const a = 5.43 * n;
  return `${name}\n1.0\n${a} 0 0\n0 ${a} 0\n0 0 ${a}\nSi\n${pos.length}\ndirect\n${moved.map((p) => p.join(' ')).join('\n')}\n`;
};

/** A row's state: frames, first frame's positions, velocities, energy, forces. */
const rowState = (page, name) => page.evaluate(async (n) => {
  const { structureShip } = await import('./state/store.js');
  const c = structureShip.container.find((x) => x.fileName === n);
  if (!c) return null;
  const s = c.structures?.[0] ?? c._live;
  return {
    frames: c.frameCount ?? c.structures.length,
    positions: s.atoms.map((a) => a.position.map((v) => v.toFixed(10)).join(',')).join(';'),
    velocities: !!s.velocities,
    energy: s.energy ?? null,
    forces: s.forces?.length ?? 0,
  };
}, name);
const names = (page) => page.evaluate(async () => (await import('./state/store.js')).structureShip.container.map((c) => c.fileName));
const clickRow = (page, name) => page.evaluate(async (n) => {
  const { structureShip } = await import('./state/store.js');
  const i = structureShip.container.findIndex((c) => c.fileName === n);
  document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.name-cell').click();
}, name);
const deleteRow = (page, pattern) => page.evaluate(async (p) => {
  const { structureShip } = await import('./state/store.js');
  const i = structureShip.container.findIndex((c) => new RegExp(p).test(c.fileName));
  if (i < 0) return false;
  document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.delete').click();
  return true;
}, pattern);
/** The run's row: frames and atoms of its last frame. */
const runRow = (page, pattern) => page.evaluate(async (p) => {
  const { structureShip } = await import('./state/store.js');
  const c = structureShip.container.find((x) => new RegExp(p).test(x.fileName));
  if (!c) return null;
  const last = await c.frameAt(c.frameCount - 1);
  return { name: c.fileName, frames: c.frameCount, atoms: last?.atoms?.length ?? null };
}, pattern);
const statusText = (page) => page.evaluate(() => document.querySelector('[data-role="source-state"]')?.textContent ?? '');
const same = (a, b) => a && b && a.frames === b.frames && a.positions === b.positions && a.velocities === b.velocities
  && a.energy === b.energy && a.forces === b.forces;

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await page.evaluate(async ({ a, b }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(a, 'SiA');
    await cv.loadStructure(b, 'SiB');
    const { openPanel } = await import('./ui/panels/PanelManager.js');
    openPanel('backend');
  }, { a: SI('SiA', 1, 0.03), b: SI('SiB', 3, 0.05) });
  await page.waitForTimeout(1500);
  const a0 = await rowState(page, 'SiA');
  const b0 = await rowState(page, 'SiB');

  // ---- A. MD from its window ----------------------------------------------------------
  await clickRow(page, 'SiA');
  await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('#BackendModeSwitch button[data-mode="md"]')?.click());
  await page.waitForTimeout(400);
  const start = (steps, stride) => page.evaluate(({ steps, stride }) => {
    document.getElementById('mdStepsInput').value = String(steps);
    document.getElementById('mdSaveStrideInput').value = String(stride);
    document.getElementById('mdTemperatureInput').value = '300';
    document.getElementById('mdStartBtn').click();
  }, { steps, stride });
  const running = () => page.waitForFunction(() => /step \d+ \//.test(document.querySelector('[data-role="source-state"]')?.textContent ?? ''),
    null, { timeout: 120000 });
  const ended = () => page.waitForFunction(() => {
    const text = document.querySelector('[data-role="source-state"]')?.textContent ?? '';
    return /^(Finished|Stopped) at step \d+\.|MD failed/.test(text) && !document.getElementById('mdStartBtn')?.disabled;
  }, null, { timeout: 120000 });
  await start(200000, 5);
  await running();
  await page.waitForTimeout(800);
  await clickRow(page, 'SiB');
  await page.waitForTimeout(2500);
  const mdMid = await runRow(page, '^md_');
  const bMid = await rowState(page, 'SiB');
  H.check('MD: another row selected mid-run is left as it was', same(bMid, b0), JSON.stringify({ before: b0, after: bMid }).slice(0, 400));
  H.check('MD: the run goes on recording its own structure', mdMid?.frames > 2 && mdMid.atoms === 8, JSON.stringify(mdMid));
  const framesBefore = mdMid?.frames ?? 0;
  await page.waitForTimeout(1500);
  H.check('MD: ...and keeps recording while another row is shown', ((await runRow(page, '^md_'))?.frames ?? 0) > framesBefore);
  await deleteRow(page, '^md_');
  await ended();
  const stopText = await statusText(page);
  H.check('MD: deleting its row stops the run, which says why', /^Stopped at step \d+\. Its trajectory was deleted\.$/.test(stopText)
    && !(await names(page)).some((n) => n.startsWith('md_')), `${stopText} ${JSON.stringify(await names(page))}`);
  H.check('MD: the source row is left as it was (one frame, no velocities)', same(await rowState(page, 'SiA'), a0),
    JSON.stringify({ before: a0, after: await rowState(page, 'SiA') }).slice(0, 400));
  H.check('MD: the selected row is left as it was', same(await rowState(page, 'SiB'), b0));
  await clickRow(page, 'SiA');
  await page.waitForTimeout(500);
  await start(30, 5);
  await ended();
  const again = await runRow(page, '^md_');
  H.check('MD: the next MD from the source starts a new trajectory and finishes',
    /^Finished at step 30\./.test(await statusText(page)) && again?.frames >= 2 && (await rowState(page, 'SiA')).frames === 1,
    `${await statusText(page)} ${JSON.stringify(again)}`);
  await deleteRow(page, '^md_');
  await page.waitForTimeout(500);

  // ---- B, C. the host's run_relax and run_md ----------------------------------------------
  // The relaxation starts from the 216-atom SiB, rattled and pressed, with
  // tolerances it cannot meet soon (SiA's 8 atoms relax within a second or
  // two), and the row is deleted soon after.
  for (const [command, args, pattern, source, other, waitMs] of [
    ['run_relax', { fmax: 1e-9, pressureGPa: 20, pressureTolGPa: 1e-9, maxSteps: 100000, waitS: 0 }, '^relax_', 'SiB', 'SiA', 1000],
    ['run_md', { steps: 100000, saveStride: 5, waitS: 0 }, '^md_', 'SiA', 'SiB', 2500],
  ]) {
    const otherBefore = other === 'SiA' ? a0 : b0;
    const atoms = source === 'SiA' ? 8 : 216;
    await clickRow(page, source);
    await page.waitForTimeout(500);
    const jobId = await page.evaluate(async ({ command, args }) => {
      const host = (c, a) => window.crysvizHost.dispatch({ command: c, args: a });
      const job = (await host(command, args)).result;
      for (let i = 0; i < 300 && (await host('wait_job', { jobId: job.jobId, waitS: 0 })).result.progress?.step == null; i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      return job.jobId;
    }, { command, args });
    await page.waitForTimeout(300);
    await clickRow(page, other);
    await page.waitForTimeout(waitMs);
    const mid = await runRow(page, pattern);
    H.check(`${command}: another row selected mid-run is left as it was`, same(await rowState(page, other), otherBefore),
      JSON.stringify(await rowState(page, other)).slice(0, 300));
    H.check(`${command}: the run records its own structure`, mid?.frames > 1 && mid.atoms === atoms, JSON.stringify(mid));
    await deleteRow(page, pattern);
    const job = await page.evaluate(async (id) => (await window.crysvizHost.dispatch({ command: 'wait_job', args: { jobId: id, waitS: 25 } })).result, jobId);
    H.check(`${command}: deleting its row stops the job, which says so`,
      job.status !== 'running' && job.result?.stopped === true && job.result?.trajectoryDeleted === true,
      JSON.stringify({ status: job.status, result: job.result }).slice(0, 300));
    H.check(`${command}: source and selected rows are left as they were`,
      same(await rowState(page, 'SiA'), a0) && same(await rowState(page, 'SiB'), b0) && !(await names(page)).some((n) => new RegExp(pattern).test(n)),
      JSON.stringify(await names(page)));
  }

  const pageErrors = errors.filter((e) => !/esm\.sh|plotly|Failed to load resource|net::/i.test(e));
  H.check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
