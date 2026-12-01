// EOS trajectory (ui/EOSPanel.js "Create EOS trajectory…", eos/eosRecord.js,
// the .crysviz `eos` key in ui/ShareModule.js): a fit of loaded structures
// becomes a trajectory of those structures carrying the fit, which a .crysviz
// session saves and a load restores.
//
// Five two-step relaxations on an exact Birch–Murnaghan EOS (as in
// eosstructures.test.js), fitted in BM2 so the record must keep K0' fixed.
//   - the button is disabled for a data-file fit (no structures), enabled
//     for a fit of structures; it opens the name popup with a default name
//   - Cancel makes nothing; Create makes one selected row with the five
//     relaxed frames in volume order, their energies and stresses intact,
//     and the record (form, points, both fits, K0' fixed, point names)
//   - reference data loaded in the window (a conventional cell: volumes ×2,
//     "divide by" 2) go into the record: points as read, divisor, file name,
//     their own fit; the popup and status say so
//   - Download ▸ CrysViz saves the record under `eos`; the frames as always
//   - loading that file restores the row with its record and shows the
//     saved fit in the EOS window at once (values, "4 (fixed)", plots,
//     clicks show the loaded row's frames), the reference data too (cleared
//     before: back with its divisor, its line and both reference traces);
//     a form switch refits its points
//   - "Show saved EOS" appears only on an EOS trajectory row and shows its fit
//   - a record that does not match its frames is dropped, a session without
//     one loads as before, and the frames of an EOS trajectory refit from
//     Selected trajectory to the same EOS
//   - deleting a fitted row disables the button
//   - the host commands (MCP / Python): build_eos_trajectory refuses without
//     a fit or for a data file's fit (NO_EOS_FIT, an outcome) and a bad name,
//     else makes the row and reports the fit; export_structure crysviz writes
//     the session with its eos, and refuses frame/frames
// Needs SciPy in Pyodide from jsdelivr; offline, point CRYSVIZ_PYODIDE_DIR at
// an unpacked Pyodide 0.25.0 (harness.js).
'use strict';
const H = require('../harness');

const V0 = 40;
const K0 = 100;
const K0P = 4; // BM2 data: K0' is 4
const E0 = -10;
const A3_GPA_TO_EV = 0.006241509;
const bmE = (V) => {
  const eta = (V0 / V) ** (2 / 3);
  return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * ((eta - 1) ** 3 * K0P + (eta - 1) ** 2 * (6 - 4 * eta));
};
const bmP = (V) => {
  const r = V0 / V;
  return 1.5 * K0 * (r ** (7 / 3) - r ** (5 / 3)) * (1 + 0.75 * (K0P - 4) * (r ** (2 / 3) - 1));
};
const STEP = (V, toten, pkb) => {
  const a = Math.cbrt(V);
  return [
    '  direct lattice vectors                 reciprocal lattice vectors',
    ...[[a, 0, 0], [0, a, 0], [0, 0, a]].map((row) => `     ${row.map((v) => v.toFixed(9)).join('  ')}     0.250000000  0.000000000  0.000000000`),
    '',
    ' POSITION                                       TOTAL-FORCE (eV/Angst)',
    ' -----------------------------------------------------------------------------------',
    '      0.00000      0.00000      0.00000         0.000000      0.000000      0.000000',
    `      ${(a / 2).toFixed(5)}      0.00000      0.00000         0.000000      0.000000      0.000000`,
    ' -----------------------------------------------------------------------------------',
    '    total drift:                                0.000000      0.000000      0.000000',
    '',
    `  in kB      ${pkb.toFixed(5)}     ${pkb.toFixed(5)}     ${pkb.toFixed(5)}      0.00      0.00      0.00`,
    '',
    '  FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
    '  ---------------------------------------------------',
    `  free  energy   TOTEN  =      ${toten.toFixed(8)} eV`,
    '',
  ];
};
const HEADER = [' vasp.6.4.2 20Jul23 complex', ' POTCAR:    PAW_PBE Na_pv 19Sep2006', ' POTCAR:    PAW_PBE Cl 06Sep2000', '   ions per type =               1   1', ''];
const relaxation = (V) => [...HEADER, ...STEP(V * 1.06, bmE(V) + 0.3, -5), ...STEP(V, bmE(V), 10 * bmP(V))].join('\n');
const VOLUMES = [36, 38, 40, 42, 44];
const NAMES = { 36: 'relax_a', 38: 'relax_b', 40: 'relax_c', 42: 'relax_d', 44: 'relax_e' };

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await page.evaluate(async ({ files }) => {
    const cv = await import('./core/crystal-viewer.js');
    for (const [name, text] of files) await cv.loadStructure(text, name);
  }, { files: [40, 36, 44, 38, 42].map((V) => [NAMES[V], relaxation(V)]) });
  await page.waitForTimeout(1500);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  await page.waitForTimeout(600);

  const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  const read = () => page.evaluate(async () => {
    const body = document.getElementById('cvPanelBody-eos');
    const btn = body.querySelector('#eosCreateTrajBtn');
    const stored = body.querySelector('#eosShowStoredBtn');
    const num = (id) => parseFloat(document.getElementById(id)?.textContent ?? '');
    const ev = document.getElementById('ev-plot');
    const dataTrace = (ev?.data ?? []).find((t) => t.name === 'Data');
    const { fileBrowser } = await import('./state/store.js');
    return {
      status: body.querySelector('.eos-status').textContent,
      info: body.querySelector('.eos-column-info').textContent,
      shown: !body.querySelector('.eos-results').hidden,
      createDisabled: btn?.disabled ?? null, createTitle: btn?.title ?? '',
      storedHidden: stored?.hidden ?? null,
      evTitle: document.getElementById('eos-ev-title')?.textContent ?? '',
      ev: { V0: num('eos-ev-V0'), K0: num('eos-ev-K0'), E0: num('eos-ev-E0'), K0PText: document.getElementById('eos-ev-K0Prime')?.textContent ?? '', n: num('eos-ev-points') },
      pv: { V0: num('eos-pv-V0'), K0: num('eos-pv-K0'), K0PText: document.getElementById('eos-pv-K0Prime')?.textContent ?? '' },
      evX: dataTrace?.x ?? null, evText: dataTrace?.text ?? null,
      refTraces: (document.getElementById('pv-plot')?.data ?? []).map((t) => t.name),
      selectedRow: fileBrowser.selectedRow?.querySelector('.name-inner')?.textContent ?? null,
      rows: [...document.querySelectorAll('#objectTable tbody tr .name-inner')].map((e) => e.textContent),
    };
  });
  const settled = async (pred, timeout = 90000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await read();
      if (pred(last) && !/Fitting|Loading|Reading/.test(last.status)) return last;
      if (Date.now() > deadline) return last;
      await page.waitForTimeout(300);
    }
  };
  const until = async (fn, pred, timeout = 30000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await fn();
      if (pred(last) || Date.now() > deadline) return last;
      await page.waitForTimeout(300);
    }
  };
  const setChecked = (names, on) => page.evaluate(({ names, on }) => {
    for (const row of document.querySelectorAll('#objectTable tbody tr')) {
      const box = row.querySelector('input[type="checkbox"]');
      if (names.includes(row.querySelector('.name-inner')?.textContent) && box.checked !== on) box.click();
    }
  }, { names, on });
  const selectRow = (name, step = null) => page.evaluate(async ({ name, step }) => {
    const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
    const { structureShip } = await import('./state/store.js');
    const rows = [...document.querySelectorAll('#objectTable tbody tr')];
    const i = rows.findIndex((r) => r.querySelector('.name-inner')?.textContent === name);
    selectStructure(i, step ?? structureShip.container[i].structures.length - 1);
  }, { name, step });

  const host = (command, args) => page.evaluate(({ command, args }) => window.crysvizHost.dispatch({ command, args }), { command, args });
  const noFit = await host('build_eos_trajectory', {});
  // NO_EOS_FIT is an outcome (the situation refused the call): applied false, with the reason.
  H.check('host build_eos_trajectory with no fit: not applied, NO_EOS_FIT saying what to do',
    noFit.ok && noFit.result.applied === false && noFit.result.code === 'NO_EOS_FIT'
      && /run run_eos, or fit loaded structures/.test(noFit.result.reason), JSON.stringify(noFit));

  // ---- 1. a data-file fit cannot become a trajectory ----------------------------
  await H.setSelect(page, 'eosForm', 'bm2');
  await page.evaluate(({ text }) => {
    const input = document.getElementById('eosFileInput');
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'eos.dat'));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { text: ['# V E P', ...VOLUMES.map((V) => `${V} ${bmE(V)} ${bmP(V)}`)].join('\n') });
  const fileFit = await settled((r) => r.shown && /eos\.dat/.test(r.info));
  if (/unavailable offline/.test(fileFit.status)) {
    H.check('SciPy (Pyodide) loads — offline, set CRYSVIZ_PYODIDE_DIR', false, fileFit.status);
    await H.finish(browser);
    return;
  }
  const fileNoFit = await host('build_eos_trajectory', { name: 'x' });
  H.check('host build_eos_trajectory on a data file\'s fit: not applied, NO_EOS_FIT (no structures)',
    fileNoFit.result?.applied === false && fileNoFit.result.code === 'NO_EOS_FIT' && /data file/.test(fileNoFit.result.reason), JSON.stringify(fileNoFit));
  H.check('a data-file fit: Create EOS trajectory is disabled and says why',
    fileFit.createDisabled === true && /data file has no structures/.test(fileFit.createTitle), JSON.stringify(fileFit));

  // ---- 2. a fit of structures: the popup, Cancel, Create --------------------------
  await setChecked(Object.values(NAMES), true);
  await H.clickById(page, 'eosStructFitBtn');
  const fit = await settled((r) => r.shown && /5 checked structures/.test(r.info) && r.ev.n === 5);
  H.check('a BM2 fit of the five relaxations: Create EOS trajectory enabled',
    fit.createDisabled === false && fit.ev.K0PText === '4 (fixed)' && near(fit.ev.V0, V0, 1e-3) && near(fit.ev.K0, K0, 1e-2)
      && /\.crysviz/.test(fit.createTitle), JSON.stringify(fit));

  const popup = async () => page.evaluate(() => {
    const overlay = document.querySelector('.combine-name-popup-overlay');
    return overlay ? {
      prompt: overlay.querySelector('.cv-fb-popup-label')?.textContent ?? '',
      value: overlay.querySelector('input')?.value ?? '',
      buttons: [...overlay.querySelectorAll('button')].map((b) => b.textContent),
    } : null;
  });
  // Reference data of a conventional cell (two formula units: volumes ×2),
  // shown with "divide by" 2.
  await page.evaluate(({ text }) => {
    const input = document.getElementById('eosRefFileInput');
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'ref.dat'));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { text: ['# P V err', ...[37, 39, 41, 43].map((V) => `${bmP(V).toFixed(8)} ${2 * V} 0.1`)].join('\n') });
  await settled((r) => /Reference data loaded/.test(r.status));
  await page.evaluate(() => {
    const el = document.getElementById('eosRefVolumeDivisor');
    el.value = '2';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  const refState = await settled((r) => /Reference data loaded/.test(r.status) && r.refTraces.includes('Reference Fit'));
  const refInfo = await page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-ref-info').textContent);
  H.check('the reference line names the file and its points', refInfo === 'Reference: ref.dat (4 points)', refInfo);

  await H.clickById(page, 'eosCreateTrajBtn');
  const pop = await popup();
  H.check('the button opens the name popup: what is made, a default name, Cancel and Create',
    pop && pop.value === 'eos_bm2_5_structures' && /5 frames/.test(pop.prompt) && /Birch–Murnaghan \(2nd order\) fit and the reference data/.test(pop.prompt)
      && JSON.stringify(pop.buttons) === '["Cancel","Create"]', JSON.stringify(pop));
  const rowsBefore = (await read()).rows.length;
  await page.evaluate(() => [...document.querySelectorAll('.combine-name-popup-overlay button')].find((b) => b.textContent === 'Cancel').click());
  await page.waitForTimeout(400);
  const cancelled = await read();
  H.check('Cancel closes the popup and makes nothing', !(await popup()) && cancelled.rows.length === rowsBefore, JSON.stringify(cancelled.rows));

  await H.clickById(page, 'eosCreateTrajBtn');
  await page.evaluate(() => {
    const input = document.querySelector('.combine-name-popup-overlay input');
    input.value = 'eos_test';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const created = await settled((r) => r.rows.includes('eos_test') && /^Created eos_test/.test(r.status));
  H.check('Enter in the popup creates the row eos_test, selected, and the status says how to save it',
    created.selectedRow === 'eos_test' && created.rows.length === rowsBefore + 1
      && /^Created eos_test: 5 frames with the Birch–Murnaghan \(2nd order\) fit and the reference data\. Download ▸ CrysViz/.test(created.status), JSON.stringify(created));

  const made = await page.evaluate(async () => {
    const { structureShip, fileBrowser } = await import('./state/store.js');
    const { latticePointSeries } = await import('./lattice/latticeSeries.js');
    const c = structureShip.container[fileBrowser.selectedRowIndex];
    const pts = Array.from({ length: c.structures.length }, (_, step) => ({ container: c, step }));
    const s = await latticePointSeries(pts);
    return { frames: c.structures.length, volume: s.volume, energy: s.energy, pressure: s.pressure, eos: c.eos };
  });
  H.check('its five frames are the relaxed structures in volume order, energies and stresses intact',
    made.frames === 5 && made.volume.every((v, i) => near(v, VOLUMES[i], 1e-6))
      && made.energy.every((e, i) => near(e, bmE(VOLUMES[i]), 1e-6)) && made.pressure.every((p, i) => near(p, bmP(VOLUMES[i]), 1e-4)),
    JSON.stringify(made));
  const rec = made.eos;
  H.check('it carries the record: BM2, the points, both fits with K0\' fixed, the point names and source',
    rec?.version === 1 && rec.form === 'bm2' && rec.formLabel === 'Birch–Murnaghan (2nd order)'
      && rec.points.volumes.length === 5 && near(rec.energyVolume.V0, V0, 1e-3) && near(rec.energyVolume.K0, K0, 1e-2)
      && rec.energyVolume.K0Prime === 4 && JSON.stringify(rec.energyVolume.fixed) === '["K0Prime"]'
      && JSON.stringify(rec.pressureVolume.fixed) === '["K0Prime"]' && rec.points.names[0] === 'relax_a · frame 2'
      && rec.source === '5 checked structures, each at its last frame', JSON.stringify(rec));
  const rr = rec?.reference;
  H.check('the record keeps the reference data: as read, the divisor, the file name and its BM2 fit',
    rr?.name === 'ref.dat' && rr.volumeDivisor === 2 && JSON.stringify(rr.points.volumes) === '[74,78,82,86]'
      && rr.points.errors.every((e) => e === 0.1) && rr.form === 'bm2' && near(rr.fit.V0, V0, 1e-3) && near(rr.fit.K0, K0, 0.05)
      && JSON.stringify(rr.fit.fixed) === '["K0Prime"]', JSON.stringify({ rr, refState: refState.refTraces }));

  // ---- 3. Download ▸ CrysViz saves it -----------------------------------------------
  const download = page.waitForEvent('download', { timeout: 15000 });
  await H.clickById(page, 'saveCrysvizButton');
  const file = await download;
  const text = require('fs').readFileSync(await file.path(), 'utf8');
  const saved = JSON.parse(text);
  H.check('Download ▸ CrysViz writes the five frames and the record under eos',
    file.suggestedFilename() === 'eos_test.crysviz' && saved.format === 'crysviz' && saved.frames.length === 5
      && saved.eos?.form === 'bm2' && JSON.stringify(saved.eos) === JSON.stringify(rec)
      && saved.frames.every((f, i) => near(f.energy, bmE(VOLUMES[i]), 1e-6)), file.suggestedFilename());

  // ---- 3b. the same through the host commands (MCP / Python) ----------------------------
  const badName = await host('build_eos_trajectory', { name: '' });
  H.check('host build_eos_trajectory refuses an empty name', badName.error?.code === 'INVALID_ARGS', JSON.stringify(badName.error));
  const built = await host('build_eos_trajectory', { name: 'eos_mcp' });
  const b = built.result;
  H.check('host build_eos_trajectory makes the selected row and reports the fit, points and reference',
    built.ok && b.name === 'eos_mcp' && b.frames === 5 && b.activeFrame !== null && b.eos.eos === 'bm2'
      && b.eos.form === 'Birch–Murnaghan (2nd order)' && near(b.eos.energyVolume.V0, V0, 1e-3) && near(b.eos.energyVolume.B0GPa, K0, 0.01)
      && b.eos.energyVolume.B0PrimeFixed === true && b.eos.points === 5 && b.eos.reference === 4
      && (await read()).selectedRow === 'eos_mcp', JSON.stringify(built));
  const exported = await host('export_structure', { format: 'crysviz' });
  const session = exported.ok ? JSON.parse(exported.result.text) : null;
  H.check('host export_structure crysviz writes the session of the row on show with its eos',
    exported.ok && exported.result.frames === 5 && exported.result.eos?.points === 5 && exported.result.eos.reference === true
      && session?.format === 'crysviz' && session.frames.length === 5 && session.eos.form === 'bm2'
      && session.eos.reference.name === 'ref.dat', JSON.stringify({ ...exported.result, text: undefined }));
  const withFrame = await host('export_structure', { format: 'crysviz', frame: 0 });
  H.check('host export_structure crysviz refuses frame (it writes every frame)', withFrame.error?.code === 'INVALID_ARGS', JSON.stringify(withFrame.error));

  // ---- 4. loading the session shows the saved fit ------------------------------------
  await H.clickById(page, 'eosRefResetBtn');
  await settled((r) => /Reference data cleared/.test(r.status));
  await H.clickById(page, 'eosResetFitBtn');
  await page.waitForTimeout(500);
  await page.evaluate(async ({ text }) => (await import('./core/crystal-viewer.js')).loadStructure(text, 'eos_test.crysviz'), { text });
  const loaded = await settled((r) => /the EOS saved with this trajectory/.test(r.info) && r.shown);
  H.check('loading it restores the row and shows the saved BM2 fit at once (no refit)',
    /^Saved Birch–Murnaghan \(2nd order\) fit shown/.test(loaded.status) && loaded.ev.K0PText === '4 (fixed)'
      && loaded.pv.K0PText === '4 (fixed)' && near(loaded.ev.V0, rec.energyVolume.V0, 1e-5) && near(loaded.ev.K0, rec.energyVolume.K0, 1e-4)
      && /2nd order/.test(loaded.evTitle) && JSON.stringify(loaded.evText) === JSON.stringify(rec.points.names)
      && /5 checked structures, each at its last frame/.test(loaded.info), JSON.stringify(loaded));
  const refBack = await page.evaluate(() => ({
    info: document.querySelector('#cvPanelBody-eos .eos-ref-info').textContent,
    divisor: document.getElementById('eosRefVolumeDivisor').value,
    traces: (document.getElementById('pv-plot')?.data ?? []).map((t) => t.name),
    refX: (document.getElementById('pv-plot')?.data ?? []).find((t) => t.name === 'Reference')?.x ?? null,
  }));
  H.check('the saved reference data come back: its line, divisor 2, the points (÷2) and the reference fit drawn',
    refBack.info === 'Reference: ref.dat (4 points)' && refBack.divisor === '2' && refBack.traces.includes('Reference')
      && refBack.traces.includes('Reference Fit') && JSON.stringify(refBack.refX) === '[37,39,41,43]'
      && /reference ref\.dat, 4 points/.test(loaded.info), JSON.stringify(refBack));
  const loadedRow = loaded.selectedRow;
  const clicked = await page.evaluate(async () => {
    document.getElementById('ev-plot').emit?.('plotly_click', { points: [{ customdata: 2 }] });
    await new Promise((r) => setTimeout(r, 900));
    const { fileBrowser } = await import('./state/store.js');
    return { row: fileBrowser.selectedRow?.querySelector('.name-inner')?.textContent, step: fileBrowser.selectedRow?.querySelector('input[type="number"]')?.value, emit: typeof document.getElementById('ev-plot').emit };
  });
  if (clicked.emit === 'function') {
    H.check('a click on point 3 shows frame 3 of the loaded row', clicked.row === loadedRow && clicked.step === '3', JSON.stringify(clicked));
  } else {
    await selectRow(loadedRow, 2);
  }

  await H.setSelect(page, 'eosForm', 'vinet');
  const refit = await settled((r) => /Vinet/.test(r.evTitle));
  H.check('switching the form refits the saved points (Vinet: K0\' fitted again)',
    /^Fit complete\./.test(refit.status) && refit.ev.K0PText !== '4 (fixed)' && near(refit.ev.V0, V0, 0.2), JSON.stringify(refit.ev));

  // ---- 5. Show saved EOS -----------------------------------------------------------------
  await selectRow('relax_a');
  await page.waitForTimeout(900);
  const onPlain = await read();
  await selectRow(loadedRow);
  await page.waitForTimeout(900);
  const onEosRow = await read();
  H.check('"Show saved EOS" only on an EOS trajectory row', onPlain.storedHidden === true && onEosRow.storedHidden === false,
    JSON.stringify({ plain: onPlain.storedHidden, eos: onEosRow.storedHidden }));
  await H.clickById(page, 'eosShowStoredBtn');
  const again = await settled((r) => /^Saved Birch–Murnaghan \(2nd order\) fit shown/.test(r.status));
  H.check('it shows the saved fit again, in its own form', again.ev.K0PText === '4 (fixed)' && near(again.ev.K0, rec.energyVolume.K0, 1e-4),
    JSON.stringify(again.ev));
  const formNow = await page.evaluate(() => document.getElementById('eosForm').value);
  H.check('and the select follows the saved form', formNow === 'bm2', formNow);

  // ---- 5b. a selected row with a saved EOS shows it ----------------------------------------
  // Rows carrying one now: the EOS trajectory made in 2. (first), the host's
  // build_eos_trajectory row, and the session loaded in 4. (last). The
  // Compare list lists them in that order.
  const savedIdx = await page.evaluate(async () => {
    const { structureShip } = await import('./state/store.js');
    return structureShip.container.map((c, i) => (c?.eos ? i : -1)).filter((i) => i >= 0);
  });
  const selectIdx = (i) => page.evaluate(async (i) => (await import('./ui/FileBrowswerPanel.js')).selectStructure(i, 0), i);
  const shownMark = () => page.evaluate(() => [...document.querySelectorAll('#cvPanelBody-eos .eos-compare-row')]
    .findIndex((r) => r.querySelector('.eos-compare-shown')));
  // every status line from here on (a refit would show "Fitting with SciPy…")
  await page.evaluate(() => {
    window.__eosStatuses = [];
    new MutationObserver(() => {
      const t = document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? '';
      if (window.__eosStatuses.at(-1) !== t) window.__eosStatuses.push(t);
    }).observe(document.getElementById('cvPanelBody-eos'), { subtree: true, childList: true, characterData: true });
  });
  const statuses = () => page.evaluate(() => window.__eosStatuses.splice(0));
  const savedShown = (r) => /^Saved Birch–Murnaghan \(2nd order\) fit shown/.test(r.status) && r.shown && r.ev.K0PText === '4 (fixed)';
  const madeIdx = savedIdx[0], loadedIdx = savedIdx.at(-1);
  const madeMark = 0, loadedMark = savedIdx.length - 1;
  H.check('the rows with a saved EOS: the trajectory made, the host\'s, the session loaded', savedIdx.length === 3, JSON.stringify(savedIdx));

  await selectRow('relax_a');
  await page.waitForTimeout(900);
  await selectIdx(loadedIdx);
  const backAgain = await settled(savedShown);
  const backMark = await until(shownMark, (m) => m === loadedMark);
  const backStatuses = await statuses();
  H.check('the session\'s EOS row, another row, then it again: its fit is shown, no refit',
    savedShown(backAgain) && backMark === loadedMark && backAgain.info.startsWith('eos_test.crysviz:')
      && !backStatuses.some((t) => /Fitting/.test(t)), JSON.stringify({ status: backAgain.status, info: backAgain.info, backMark, backStatuses }));

  await selectIdx(madeIdx);
  const other = await settled((r) => savedShown(r) && r.info.startsWith('eos_test:'));
  const otherMark = await until(shownMark, (m) => m === madeMark);
  H.check('selecting the other saved row replaces the saved fit shown at once (its own, no refit)',
    savedShown(other) && otherMark === madeMark && !(await statuses()).some((t) => /Fitting/.test(t)), JSON.stringify({ info: other.info, otherMark }));

  // the window closed: a selected saved row waits; opening the window shows it
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanel('eos').collapse());
  await page.waitForTimeout(300);
  await selectIdx(loadedIdx);
  await page.waitForTimeout(1200);
  const whileClosed = await shownMark();
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanel('eos').expand());
  const opened = await until(shownMark, (m) => m === loadedMark);
  H.check('a saved row selected while the EOS window is closed: its fit shows when the window opens',
    whileClosed === madeMark && opened === loadedMark && savedShown(await read()), JSON.stringify({ whileClosed, opened }));

  // a fit of the user's own stays: the status offers the saved EOS
  await page.evaluate(({ text }) => {
    const input = document.getElementById('eosFileInput');
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'mine.dat'));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { text: ['# V E P', ...VOLUMES.map((V) => `${V} ${bmE(V)} ${bmP(V)}`)].join('\n') });
  await settled((r) => r.shown && /mine\.dat/.test(r.info) && /^Fit complete/.test(r.status));
  await selectIdx(madeIdx);
  const offered = await until(() => page.evaluate(() => ({
    info: document.querySelector('#cvPanelBody-eos .eos-column-info').textContent,
    status: document.querySelector('#cvPanelBody-eos .eos-status').textContent,
    offer: document.getElementById('eosShowOfferedBtn')?.textContent ?? '',
    mark: [...document.querySelectorAll('#cvPanelBody-eos .eos-compare-row')].findIndex((r) => r.querySelector('.eos-compare-shown')),
  })), (o) => !!o.offer);
  H.check('a data-file fit shown, a saved row selected: the data-file fit stays and the status offers the saved EOS',
    /mine\.dat/.test(offered.info) && /has a saved EOS; the fit shown stays/.test(offered.status)
      && offered.offer === 'Show eos_test\'s saved EOS' && offered.mark === -1, JSON.stringify(offered));
  await H.clickById(page, 'eosShowOfferedBtn');
  const taken = await settled((r) => savedShown(r) && r.info.startsWith('eos_test:'));
  H.check('one click shows it', savedShown(taken) && (await shownMark()) === madeMark, JSON.stringify({ status: taken.status, info: taken.info }));

  // ---- 6. robustness and compatibility ---------------------------------------------------
  const compat = await page.evaluate(async ({ text }) => {
    const cv = await import('./core/crystal-viewer.js');
    const { structureShip } = await import('./state/store.js');
    const s = JSON.parse(text);
    const bad = { ...s, eos: { ...s.eos, points: { ...s.eos.points, volumes: s.eos.points.volumes.slice(0, 4) } } };
    await cv.loadStructure(JSON.stringify(bad), 'bad_eos.crysviz');
    const badRow = structureShip.container.at(-1);
    const old = { ...s };
    delete old.eos;
    await cv.loadStructure(JSON.stringify(old), 'old.crysviz');
    const oldRow = structureShip.container.at(-1);
    return { badEos: badRow.eos, badFrames: badRow.structures.length, oldEos: oldRow.eos, oldFrames: oldRow.structures.length };
  }, { text });
  H.check('a record that does not match its frames is dropped; the frames still load',
    compat.badEos === null && compat.badFrames === 5, JSON.stringify(compat));
  H.check('a session without eos (as older versions write) loads as before', compat.oldEos === null && compat.oldFrames === 5, JSON.stringify(compat));

  // The EOS trajectory's own frames refit (Selected trajectory) to the same EOS.
  await selectRow(loadedRow);
  await H.setSelect(page, 'eosForm', 'bm2');
  await H.setSelect(page, 'eosStructSource', 'trajectory');
  await H.clickById(page, 'eosStructFitBtn');
  const own = await settled((r) => r.shown && new RegExp(`^${loadedRow}: 5 frames`).test(r.info));
  H.check('Selected trajectory on the EOS trajectory refits its frames to the same EOS',
    near(own.ev.V0, rec.energyVolume.V0, 1e-4) && near(own.ev.K0, rec.energyVolume.K0, 1e-3), JSON.stringify(own.ev));

  // ---- 7. a deleted source row disables the button ---------------------------------------
  await H.setSelect(page, 'eosStructSource', 'selected');
  const back = await settled((r) => r.shown && /5 checked structures/.test(r.info) && r.ev.n === 5);
  const deleted = await page.evaluate(async () => {
    const row = [...document.querySelectorAll('#objectTable tbody tr')].find((r) => r.querySelector('.name-inner')?.textContent === 'relax_c');
    row.querySelector('td.icon.delete')?.click();
    await new Promise((r) => setTimeout(r, 900));
    return [...document.querySelectorAll('#objectTable tbody tr .name-inner')].map((e) => e.textContent).includes('relax_c');
  });
  const afterDelete = await settled((r) => r.ev.n === 4 || !r.shown || r.createDisabled === true, 30000);
  H.check('deleting a fitted row: the fit follows (4 points) or the button turns off — never a trajectory of a gone row',
    deleted === false && (afterDelete.ev.n === 4 || afterDelete.createDisabled === true), JSON.stringify({ deleted, back: back.ev.n, afterDelete }));

  // A saved fit shown (not followed), then its row deleted: the button
  // turns off and says why.
  await selectRow(loadedRow);
  await page.waitForTimeout(600);
  await H.clickById(page, 'eosShowStoredBtn');
  await settled((r) => /^Saved Birch–Murnaghan/.test(r.status));
  const beforeDel = await read();
  await page.evaluate((name) => {
    const row = [...document.querySelectorAll('#objectTable tbody tr')].find((r) => r.querySelector('.name-inner')?.textContent === name);
    row.querySelector('td.icon.delete')?.click();
  }, loadedRow);
  const gone = await settled((r) => r.createDisabled === true, 15000);
  H.check('the row of a shown saved fit deleted: Create EOS trajectory turns off, saying the structures are gone',
    beforeDel.createDisabled === false && gone.createDisabled === true && /no longer loaded/.test(gone.createTitle)
      && !gone.rows.includes(loadedRow), JSON.stringify({ before: beforeDel.createDisabled, gone: gone.createTitle }));

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
