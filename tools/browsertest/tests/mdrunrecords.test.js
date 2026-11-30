// What a run was run with, kept on its trajectory (model/runRecords.js), with NEP:
//
//   1. An MD run records its settings (steps, time step, ensemble, temperature,
//      thermostat, potential) and how it ended; Continue MD as NPT adds a second
//      record with the target pressure and the barostat.
//   2. A relaxation records its tolerances, target pressure and outcome.
//   3. Files ▸ Parameters shows them on a Run tab (only for such a trajectory).
//   4. A .crysviz session (state 2.18) saves them and loads them back.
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
const rowIndexOf = (page, prefix) => page.evaluate(async (p) => {
  const { structureShip } = await import('./state/store.js');
  return structureShip.container.findIndex((c) => c.fileName.startsWith(p));
}, prefix);
const runsOf = (page, index) => page.evaluate(async (i) => {
  const { structureShip } = await import('./state/store.js');
  return JSON.parse(JSON.stringify(structureShip.container[i]?.runs ?? null));
}, index);

async function startMD(page, { steps, npt = false, pressure = 0 }) {
  await page.evaluate(({ steps, npt, pressure }) => {
    document.querySelector(`#mdEnsembleSwitch button[data-ensemble="${npt ? 'npt' : 'nvt'}"]`).click();
    document.getElementById('mdStepsInput').value = String(steps);
    document.getElementById('mdTimestepInput').value = '1';
    document.getElementById('mdTemperatureInput').value = '300';
    document.getElementById('mdSaveStrideInput').value = '5';
    document.getElementById('mdTauTInput').value = '50';
    document.getElementById('mdTauPInput').value = '500';
    document.getElementById('mdPressureInput').value = String(pressure);
    document.getElementById('mdStartBtn').click();
  }, { steps, npt, pressure });
}

async function waitForMDEnd(page) {
  await page.waitForFunction(() => {
    const text = document.querySelector('[data-role="source-state"]')?.textContent ?? '';
    return /^(Finished|Stopped) at step \d+\.|MD failed/.test(text) && !document.getElementById('mdStartBtn')?.disabled;
  }, null, { timeout: 180000 });
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await page.evaluate(async (t) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(t, 'Si8');
  }, SI8);
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('#BackendModeSwitch button[data-mode="md"]')?.click());
  await page.waitForTimeout(400);

  // ---- 1. an NVT run, then Continue MD as NPT ------------------------------------
  await startMD(page, { steps: 20 });
  await waitForMDEnd(page);
  const mdIndex = await rowIndexOf(page, 'md_');
  const first = await runsOf(page, mdIndex);
  const r0 = first?.[0] ?? {};
  H.check('an MD run records what it was run with and how it ended',
    first?.length === 1 && r0.kind === 'md' && r0.steps === 20 && r0.dtFs === 1 && r0.ensemble === 'NVT'
      && r0.temperatureK === 300 && r0.thermostatTauFs === 50 && r0.startStep === 0 && r0.endStep === 20
      && r0.stopped === false && /NEP/.test(r0.potential) && r0.atoms === 8 && typeof r0.version === 'string'
      && !('pressureGPa' in r0 && r0.pressureGPa !== null),
    JSON.stringify(first));

  await page.evaluate(async (i) => {
    const { structureShip } = await import('./state/store.js');
    const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
    selectStructure(i, structureShip.container[i].frameCount - 1);
  }, mdIndex);
  await page.waitForTimeout(800);
  await startMD(page, { steps: 10, npt: true, pressure: 2 });
  await waitForMDEnd(page);
  const both = await runsOf(page, mdIndex);
  const r1 = both?.[1] ?? {};
  H.check('Continue MD as NPT adds a second record with the target pressure and barostat',
    both?.length === 2 && r1.ensemble === 'NPT' && r1.cell === 'volume' && r1.pressureGPa === 2
      && r1.barostatTauFs === 500 && r1.startStep === 20 && r1.endStep === 30 && r1.startVelocities === 'continued',
    JSON.stringify(both));

  // ---- 2. a relaxation ---------------------------------------------------------
  await page.evaluate(() => document.querySelectorAll('#objectTable tbody tr')[0].click());
  await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('#BackendModeSwitch button[data-mode="relax"]')?.click());
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    document.getElementById('relaxMaxStepsInput').value = '15';
    document.getElementById('relaxForceTolInput').value = '0.02';
    document.getElementById('relaxTargetPressureInput').value = '1';
    document.getElementById('relaxStressTolInput').value = '0.5';
    document.getElementById('relaxBtn').click();
  });
  await page.waitForFunction(() => /^(Converged|Stopped) after \d+ steps|Relax failed/
    .test(document.querySelector('[data-role="source-state"]')?.textContent ?? ''), null, { timeout: 180000 });
  const relaxIndex = await rowIndexOf(page, 'relax_');
  const relaxRuns = await runsOf(page, relaxIndex);
  const rr = relaxRuns?.[0] ?? {};
  H.check('a relaxation records its tolerances, target pressure and outcome',
    relaxRuns?.length === 1 && rr.kind === 'relax' && rr.maxSteps === 15 && rr.forceTolEvA === 0.02
      && rr.pressureGPa === 1 && rr.stressTolGPa === 0.5 && Number.isFinite(rr.endStep)
      && typeof rr.converged === 'boolean' && /NEP/.test(rr.potential),
    `${JSON.stringify(relaxRuns)} — ${await statusText(page)}`);

  // ---- 3. Files ▸ Parameters ▸ Run ----------------------------------------------
  const runTab = await page.evaluate(async (index) => {
    document.querySelectorAll('#objectTable tbody tr')[index].click();
    await new Promise((r) => setTimeout(r, 400));
    const details = document.getElementById('fileStructureSummary');
    if (details && !details.open) {
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
      await new Promise((r) => setTimeout(r, 300));
    }
    const tabs = document.getElementById('fssTabs');
    const tabsShown = !!tabs && !tabs.hidden;
    tabs?.querySelector('button[data-fss-tab="run"]')?.click();
    await new Promise((r) => setTimeout(r, 200));
    const pane = document.getElementById('fssRunPane');
    const titles = [...(pane?.querySelectorAll('.fss-block-head span') ?? [])].map((s) => s.textContent);
    const rows = [...(pane?.querySelectorAll('tr') ?? [])].map((tr) => [...tr.children].map((td) => td.textContent));
    const paneShown = !!pane && !pane.hidden;
    const structureHidden = document.getElementById('fssStructurePane')?.hidden;
    // Back on the plain structure the tab row goes away.
    document.querySelectorAll('#objectTable tbody tr')[0].click();
    await new Promise((r) => setTimeout(r, 400));
    const tabsOnPlain = !document.getElementById('fssTabs').hidden;
    return { tabsShown, titles, rows, paneShown, structureHidden, tabsOnPlain };
  }, mdIndex);
  const row = (label) => runTab.rows.filter((r) => r[0] === label).map((r) => r[1]);
  H.check('Parameters gets a Run tab listing each part of the MD run',
    runTab.tabsShown && runTab.paneShown && runTab.structureHidden
      && JSON.stringify(runTab.titles) === JSON.stringify(['MD run 1 (NVT)', 'MD run 2 (NPT)'])
      && row('Timestep').every((v) => v === '1 fs') && row('Timestep').length === 2
      && row('Thermostat').some((v) => /Bussi/.test(v) && /50 fs/.test(v))
      && row('Pressure').includes('2 GPa') && row('Barostat').some((v) => /500 fs/.test(v))
      && row('Potential').every((v) => /NEP/.test(v)),
    JSON.stringify(runTab).slice(0, 600));
  H.check('…and no tabs for a structure that was not made by a run', !runTab.tabsOnPlain, '');

  // ---- 4. .crysviz save and load -------------------------------------------------
  const roundTrip = await page.evaluate(async (index) => {
    const { structureShip, fileBrowser } = await import('./state/store.js');
    document.querySelectorAll('#objectTable tbody tr')[index].click();
    await new Promise((r) => setTimeout(r, 400));
    const share = await import('./ui/ShareModule.js');
    const state = JSON.parse(JSON.stringify(await share.captureStateAsync({ includeFrames: true })));
    share.applySharedState(state, 'roundtrip.crysviz');
    await new Promise((r) => setTimeout(r, 800));
    const loaded = structureShip.container[fileBrowser.selectedRowIndex];
    return { version: state.version, saved: state.runs, loaded: loaded?.runs, frames: loaded?.frameCount };
  }, mdIndex);
  H.check('a .crysviz session (2.18) saves the run settings and loads them back',
    roundTrip.version === '2.18' && roundTrip.saved?.length === 2 && roundTrip.saved[1].pressureGPa === 2
      && JSON.stringify(roundTrip.loaded) === JSON.stringify(roundTrip.saved),
    JSON.stringify(roundTrip).slice(0, 400));

  const pageErrors = errors.filter((e) => !/esm\.sh|plotly|Failed to load resource|net::/i.test(e));
  H.check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
