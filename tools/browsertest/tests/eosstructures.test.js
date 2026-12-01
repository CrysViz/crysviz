// EOS Fitting from loaded structures (ui/EOSPanel.js "From loaded
// structures", eos/eosPoints.js): a set of relaxations, or a trajectory, is
// fitted straight from its frames, and the fit follows the Files table.
//
// The data are exact third-order Birch–Murnaghan numbers (V0 = 40 Å³,
// K0 = 100 GPa, K0' = 4.5, E0 = -10 eV), so a fit that takes the right frames
// lands on them. Five two-step "relaxation" OUTCARs: the first step is a
// stretched start (another volume, energy and stress), the last step the
// relaxed point on the EOS.
//   - the Source select counts the checked rows; Fit structures opens the
//     plots and fits the LAST frame of each checked row: V0, K0, K0' back
//   - hover labels are the row names in volume order; clicking a point shows
//     that row at its last frame and rings the point
//   - unticking a row refits on 4 points; ticking it again on 5
//   - Frame of each "Shown" with one row's step box on frame 1 takes the
//     stretched start of that row instead (the fit moves off the EOS)
//   - fewer than 3 rows ticked: an error and no fit; ticking again fits
//   - a 4-atom cell ticked with the 2-atom ones: refused, the structures
//     listed per atom count; unticking it fits again
//   - Selected trajectory: a 5-step OUTCAR whose steps are the EOS points
//   - the trajectory source follows the selection: loading (selecting)
//     another trajectory refits to it, a single-frame row leaves the fit,
//     selecting the first trajectory again refits back; a 2-frame
//     relaxation keeps the fit with a "too few structures" warning, which
//     clears when a full trajectory is selected again
//   - frames with energies but no stress: E–V fit only, the P–V card shows
//     the pressure the E–V fit implies, no P–V table
//   - Reset stops following: ticking rows afterwards fits nothing
//   - the data-file unit selectors leave structure data alone (in Å³ / eV /
//     GPa already), and still apply to the next data file: Ry picked before
//     a structure fit converts a Ry file dropped after it
// Needs SciPy in Pyodide from jsdelivr; offline, point CRYSVIZ_PYODIDE_DIR at
// an unpacked Pyodide 0.25.0 (harness.js).
'use strict';
const H = require('../harness');

const V0 = 40;
const K0 = 100;
const K0P = 4.5;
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

/** One ionic step of a cubic 2-atom cell of volume V. pkb null: no stress line. */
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
    ...(pkb === null ? [] : [`  in kB      ${pkb.toFixed(5)}     ${pkb.toFixed(5)}     ${pkb.toFixed(5)}      0.00      0.00      0.00`, '']),
    '  FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
    '  ---------------------------------------------------',
    `  free  energy   TOTEN  =      ${toten.toFixed(8)} eV`,
    '',
  ];
};
const HEADER = [
  ' vasp.6.4.2 20Jul23 complex',
  ' POTCAR:    PAW_PBE Na_pv 19Sep2006',
  ' POTCAR:    PAW_PBE Cl 06Sep2000',
  '   ions per type =               1   1',
  '',
];
const onEos = (V, withStress = true) => STEP(V, bmE(V), withStress ? 10 * bmP(V) : null); // GPa -> kB
const VOLUMES = [36, 38, 40, 42, 44];
// A relaxation ending on the EOS at V: started from a 6 % larger cell.
const relaxation = (V) => [...HEADER, ...STEP(V * 1.06, bmE(V) + 0.3, -5), ...onEos(V)].join('\n');
const scanTrajectory = (withStress) => [...HEADER, ...VOLUMES.flatMap((V) => onEos(V, withStress))].join('\n');
// The same EOS in a cell twice as large along a (4 atoms, twice the energy
// and volume): a "conventional cell" that must not be mixed in.
const relaxationDouble = (V) => {
  const a = Math.cbrt(V);
  const lines = onEos(V).map((line) => line
    .replace(/^ {5}([\d.]+)(\s+0\.0+\s+0\.0+)(\s+0\.25)/, (m, x, rest, tail) => `     ${(2 * Number(x)).toFixed(9)}${rest}${tail}`)
    .replace(/TOTEN  =\s+(-?[\d.]+)/, (m, e) => `TOTEN  =      ${(2 * Number(e)).toFixed(8)}`));
  const posEnd = lines.findIndex((l) => l.includes('total drift')) - 1;
  lines.splice(posEnd, 0,
    `      ${a.toFixed(5)}      0.00000      0.00000         0.000000      0.000000      0.000000`,
    `      ${(1.5 * a).toFixed(5)}      0.00000      0.00000         0.000000      0.000000      0.000000`);
  return [...HEADER.map((l) => l.replace('1   1', '2   2')), ...lines].join('\n');
};
// Row names deliberately not in volume order.
const RELAX_NAMES = { 40: 'relax_c', 36: 'relax_a', 44: 'relax_e', 38: 'relax_b', 42: 'relax_d' };

(async () => {
  const { browser, page, errors } = await H.launchApp();

  // Five relaxations, each its own row (loaded showing its last frame).
  await page.evaluate(async ({ files }) => {
    const cv = await import('./core/crystal-viewer.js');
    for (const [name, text] of files) await cv.loadStructure(text, name);
  }, { files: [40, 36, 44, 38, 42].map((V) => [RELAX_NAMES[V], relaxation(V)]) });
  await page.waitForTimeout(1500);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  await page.waitForTimeout(600);

  /** Tick (or untick) the Files-table rows with these names. */
  const setChecked = (names, on) => page.evaluate(({ names, on }) => {
    for (const row of document.querySelectorAll('#objectTable tbody tr')) {
      const name = row.querySelector('.name-inner')?.textContent ?? '';
      const box = row.querySelector('input[type="checkbox"]');
      if (names.includes(name) && box.checked !== on) box.click();
    }
  }, { names, on });

  const read = () => page.evaluate(async () => {
    const { getPanel } = await import('./ui/panels/PanelManager.js');
    const body = document.getElementById('cvPanelBody-eos');
    const ev = document.getElementById('ev-plot');
    const pv = document.getElementById('pv-plot');
    const dataOf = (el) => (el?.data ?? []).find((t) => t.name === 'Data') ?? null;
    const ringOf = (el) => (el?.data ?? []).find((t) => t.name === 'Shown') ?? null;
    const num = (id) => parseFloat(document.getElementById(id)?.textContent ?? '');
    return {
      status: body.querySelector('.eos-status').textContent,
      info: body.querySelector('.eos-column-info').textContent,
      sourceText: body.querySelector('#eosStructSource option[value="selected"]').textContent,
      sourceValue: body.querySelector('#eosStructSource').value,
      fitBtn: body.querySelector('#eosStructFitBtn').textContent,
      plotsOpen: !getPanel('eosPlots').closed,
      shown: !body.querySelector('.eos-results').hidden,
      pvShown: !body.querySelector('.eos-pv-results').hidden,
      evShown: !body.querySelector('.eos-ev-results').hidden,
      ev: { V0: num('eos-ev-V0'), K0: num('eos-ev-K0'), K0P: num('eos-ev-K0Prime'), E0: num('eos-ev-E0'), n: num('eos-ev-points') },
      pv: { V0: num('eos-pv-V0'), K0: num('eos-pv-K0'), K0P: num('eos-pv-K0Prime'), n: num('eos-pv-points') },
      evData: dataOf(ev) && { x: dataOf(ev).x, text: dataOf(ev).text, customdata: dataOf(ev).customdata },
      pvData: dataOf(pv) && { x: dataOf(pv).x },
      pvNames: (pv?.data ?? []).map((t) => t.name),
      pvAnno: pv?.layout?.annotations?.[0]?.text ?? '',
      ring: ringOf(ev)?.x ?? null,
      pvRing: ringOf(pv)?.x ?? null,
    };
  });

  /** Wait for a settled fit with `n` E–V points (or the status to match). */
  const settled = async (pred, timeout = 60000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await read();
      if (pred(last) && !/Fitting|Loading|Reading/.test(last.status)) return last;
      if (Date.now() > deadline) return last;
      await page.waitForTimeout(300);
    }
  };
  const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  const onTruth = (r) => near(r.V0, V0, 1e-3) && near(r.K0, K0, 1e-2) && near(r.K0P, K0P, 1e-3);

  // ---- 1. checked relaxations, last frame of each --------------------------------
  await setChecked(Object.values(RELAX_NAMES), true);
  await page.waitForTimeout(400);
  const before = await read();
  H.check('the Source select counts the checked rows and picks them', before.sourceText === 'Checked structures (5)'
    && before.sourceValue === 'selected' && before.fitBtn === 'Fit structures', JSON.stringify(before));
  H.check('ticking rows fits nothing until Fit structures is pressed', !before.shown && !before.plotsOpen, JSON.stringify(before));

  // A data-file unit picked beforehand must not rescale structure data.
  await H.setSelect(page, 'eosEnergyUnits', 'Ry');
  await H.clickById(page, 'eosStructFitBtn');
  const fit5 = await settled((r) => r.ev.n === 5);
  if (/unavailable offline/.test(fit5.status) || /unavailable offline/.test(await page.evaluate(() => document.querySelector('.eos-pyodide-status').textContent))) {
    H.check('SciPy (Pyodide) loads — offline, set CRYSVIZ_PYODIDE_DIR', false, fit5.status);
    await H.finish(browser);
    return;
  }
  H.check('Fit structures opens the plots and fits the five relaxed end points',
    /^Fit complete\./.test(fit5.status) && fit5.plotsOpen && fit5.shown && fit5.ev.n === 5 && fit5.pv.n === 5, JSON.stringify(fit5));
  H.check('E–V fit recovers V0, K0, K0\' and E0 of the EOS the end points lie on',
    onTruth(fit5.ev) && near(fit5.ev.E0, E0, 1e-4), JSON.stringify(fit5.ev));
  H.check('P–V fit (pressure from each frame\'s stress) recovers them too', onTruth(fit5.pv), JSON.stringify(fit5.pv));
  H.check('the data points are the end-point volumes, sorted, hovered by row name and frame',
    JSON.stringify(fit5.evData?.x?.map((v) => Math.round(v * 1000) / 1000)) === JSON.stringify(VOLUMES)
      && JSON.stringify(fit5.evData?.text) === JSON.stringify(['a', 'b', 'c', 'd', 'e'].map((x) => `relax_${x} · frame 2`))
      && JSON.stringify(fit5.evData?.customdata) === '[0,1,2,3,4]', JSON.stringify(fit5.evData));
  H.check('the window says what it fits and that it follows the Files window',
    /5 checked structures, each at its last frame \(follows the ticks in the Files window\)/.test(fit5.info) && fit5.fitBtn === 'Refit structures', fit5.info);

  // ---- 2. clicking a point shows that row's frame; the ring follows ---------------
  const clicked = await page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    const { latticeVolume } = await import('./math/index.js');
    document.getElementById('ev-plot').emit('plotly_click', { points: [{ customdata: 3 }] });
    await new Promise((r) => setTimeout(r, 900));
    return {
      row: fileBrowser.selectedRow?.querySelector('.name-inner')?.textContent ?? null,
      step: fileBrowser.selectedRow?.querySelector('input[type="number"]')?.value ?? null,
      volume: latticeVolume(fileBrowser.selectedStructure.lattice),
    };
  });
  const ringed = await settled((r) => Array.isArray(r.ring));
  H.check('clicking the 4th point shows relax_d at its last (relaxed) frame',
    clicked.row === 'relax_d' && clicked.step === '2' && near(clicked.volume, 42, 1e-6), JSON.stringify(clicked));
  H.check('the shown point is ringed in both plots, and the fit did not change',
    near(ringed.ring?.[0], 42, 1e-6) && near(ringed.pvRing?.[0], 42, 1e-6) && ringed.ev.n === 5 && onTruth(ringed.ev),
    JSON.stringify({ ring: ringed.ring, pvRing: ringed.pvRing, ev: ringed.ev }));

  // ---- 3. the fit follows the ticks ----------------------------------------------
  await setChecked(['relax_e'], false);
  const fit4 = await settled((r) => r.ev.n === 4);
  H.check('unticking a row refits on the remaining 4', fit4.ev.n === 4 && fit4.pv.n === 4 && onTruth(fit4.pv)
    && fit4.sourceText === 'Checked structures (4)' && !fit4.evData.text.includes('relax_e'), JSON.stringify(fit4));
  await setChecked(['relax_e'], true);
  const back5 = await settled((r) => r.ev.n === 5);
  H.check('ticking it again refits on 5', back5.ev.n === 5 && onTruth(back5.ev), JSON.stringify(back5.ev));

  // A structure with neither an energy nor a stress (the app's default
  // structure, loaded at start) ticked along: left out by name, the rest fit.
  const plainName = await page.evaluate(() => document.querySelector('#objectTable tbody tr .name-inner').textContent);
  await setChecked([plainName], true);
  const withPlain = await settled((r) => /Left out/.test(r.info) && r.ev.n === 5);
  H.check('a ticked structure with no energy or stress is left out by name; the rest still fit',
    /^Fit complete\./.test(withPlain.status) && withPlain.ev.n === 5 && onTruth(withPlain.ev)
      && withPlain.info.includes(`Left out with neither an energy nor a stress: ${plainName}.`), JSON.stringify(withPlain));
  await setChecked([plainName], false);
  await settled((r) => !/Left out/.test(r.info) && r.ev.n === 5);

  // A 4-atom cell among the 2-atom ones: refused, not fitted.
  await page.evaluate(async ({ text }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(text, 'relax_double');
  }, { text: relaxationDouble(40) });
  await page.waitForTimeout(1200);
  await setChecked(['relax_double'], true);
  const mixed = await settled((r) => /different numbers of atoms/.test(r.status));
  H.check('a 4-atom cell ticked with the 2-atom ones: not fitted, the structures listed per atom count',
    /^Not fitted: the structures have different numbers of atoms \(2 atoms: relax_a, relax_b and 3 more; 4 atoms: relax_double\)/.test(mixed.status)
      && /Untick the ones that differ\.$/.test(mixed.status) && !mixed.shown, JSON.stringify(mixed));
  await setChecked(['relax_double'], false);
  const unmixed = await settled((r) => r.ev.n === 5 && r.shown);
  H.check('unticking it fits the five again', /^Fit complete\./.test(unmixed.status) && onTruth(unmixed.ev), JSON.stringify(unmixed.ev));

  // ---- 4. Frame of each: last vs shown ---------------------------------------------
  await page.evaluate(() => {
    for (const row of document.querySelectorAll('#objectTable tbody tr')) {
      if (row.querySelector('.name-inner')?.textContent !== 'relax_a') continue;
      const box = row.querySelector('input[type="number"]');
      box.value = '1';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(1200);
  const stillLast = await read();
  H.check('with Frame of each "Last", a step-box edit leaves the fit alone',
    stillLast.ev.n === 5 && onTruth(stillLast.ev) && near(stillLast.evData.x[0], 36, 1e-6), JSON.stringify(stillLast.evData));
  await H.setSelect(page, 'eosStructFrame', 'shown');
  const shownFit = await settled((r) => Array.isArray(r.evData?.x) && r.evData.x.some((v) => near(v, 36 * 1.06, 1e-3)));
  H.check('with "Shown", relax_a takes its frame 1 (the stretched start), and the fit moves off the EOS',
    shownFit.evData.x.some((v) => near(v, 36 * 1.06, 1e-3)) && !shownFit.evData.x.some((v) => near(v, 36, 1e-6))
      && !onTruth(shownFit.ev) && /each at its shown frame/.test(shownFit.info), JSON.stringify({ x: shownFit.evData.x, ev: shownFit.ev }));
  await H.setSelect(page, 'eosStructFrame', 'last');
  const lastAgain = await settled((r) => Array.isArray(r.evData?.x) && near(r.evData.x[0], 36, 1e-6));
  H.check('back to "Last": the relaxed end points again', onTruth(lastAgain.ev), JSON.stringify(lastAgain.ev));

  // ---- 5. too few rows ------------------------------------------------------------
  await setChecked(['relax_a', 'relax_b', 'relax_c'], false);
  const few = await settled((r) => /Too few structures available/.test(r.status));
  H.check('two rows ticked: an error that says to tick more, and no fit shown',
    /^Too few structures available: an EOS fit needs at least 3 with a cell and an energy or a stress; there are 2\./.test(few.status) && /Tick the structures/.test(few.status) && !few.shown,
    JSON.stringify(few));
  await setChecked(['relax_a'], true);
  const three = await settled((r) => r.ev.n === 3);
  H.check('a third tick fits again', three.ev.n === 3 && three.shown, JSON.stringify(three.ev));

  // ---- 6. a trajectory whose frames are the EOS points ----------------------------
  await page.evaluate(async ({ text }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(text, 'scan_traj');
  }, { text: scanTrajectory(true) });
  await page.waitForTimeout(1200);
  await H.setSelect(page, 'eosStructSource', 'trajectory');
  const traj = await settled((r) => r.ev.n === 5 && /scan_traj/.test(r.info));
  H.check('Selected trajectory fits every frame of the selected row',
    traj.ev.n === 5 && onTruth(traj.ev) && onTruth(traj.pv) && /scan_traj: 5 frames \(follows the selected trajectory\)/.test(traj.info)
      && JSON.stringify(traj.evData.text) === '["frame 1","frame 2","frame 3","frame 4","frame 5"]', JSON.stringify(traj));
  H.check('the last frame (on screen after the load) is ringed', near(traj.ring?.[0], 44, 1e-6), JSON.stringify(traj.ring));

  // ---- 7. energies without stress: E–V only ---------------------------------------
  await page.evaluate(async ({ text }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(text, 'scan_nostress');
  }, { text: scanTrajectory(false) });
  // Loading selects it: the trajectory source refits to it, no button.
  const evOnly = await settled((r) => /scan_nostress/.test(r.info) && r.ev.n === 5 && r.shown);
  H.check('selecting another trajectory refits to it (no Fit press)', /^scan_nostress: 5 frames/.test(evOnly.info), evOnly.info);
  H.check('frames without stress: an E–V fit that recovers the EOS, no P–V table',
    /^Fit complete\./.test(evOnly.status) && onTruth(evOnly.ev) && evOnly.evShown && !evOnly.pvShown
      && /no stress: E–V fit only/.test(evOnly.info), JSON.stringify(evOnly));
  H.check('the P–V card shows the pressure the E–V fit implies, without data points',
    JSON.stringify(evOnly.pvNames) === '["P from E-V"]' && /^from E-V/.test(evOnly.pvAnno) && evOnly.pvData === null,
    JSON.stringify({ names: evOnly.pvNames, anno: evOnly.pvAnno }));

  /** Select the Files-table row with this name (at its last frame). */
  const selectRow = (name) => page.evaluate(async ({ name }) => {
    const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
    const { structureShip } = await import('./state/store.js');
    const rows = [...document.querySelectorAll('#objectTable tbody tr')];
    const i = rows.findIndex((r) => r.querySelector('.name-inner')?.textContent === name);
    selectStructure(i, structureShip.container[i].structures.length - 1);
  }, { name });
  await selectRow(plainName);
  await page.waitForTimeout(1500);
  const single = await read();
  H.check('selecting a single-frame row leaves the trajectory fit as it is',
    /^scan_nostress: 5 frames/.test(single.info) && single.shown && single.ev.n === 5 && single.ring === null,
    JSON.stringify({ info: single.info, ring: single.ring }));
  await selectRow('scan_traj');
  const backTraj = await settled((r) => /^scan_traj: 5 frames/.test(r.info) && r.shown && r.pvShown);
  H.check('selecting the first trajectory again refits back to it, P–V included',
    onTruth(backTraj.ev) && onTruth(backTraj.pv) && near(backTraj.ring?.[0], 44, 1e-6), JSON.stringify(backTraj.info));
  await selectRow('relax_a'); // two frames: too few for a fit
  const short = await settled((r) => /Too few structures available/.test(r.status));
  H.check('a 2-frame trajectory selected: warned, and the fit of scan_traj stays',
    short.status === 'Too few structures available: relax_a has only 2 frames, and an EOS fit needs 3 or more. The fit shown is still of scan_traj.'
      && short.shown && /^scan_traj: 5 frames/.test(short.info) && onTruth(short.pv) && short.ring === null, JSON.stringify(short));
  await selectRow('scan_traj');
  const cleared = await settled((r) => !/Too few/.test(r.status));
  H.check('selecting a full trajectory again clears the warning', /^Fit complete\./.test(cleared.status)
    && near(cleared.ring?.[0], 44, 1e-6), JSON.stringify({ status: cleared.status, ring: cleared.ring }));

  // ---- 8. Reset stops following -------------------------------------------------------
  await H.clickById(page, 'eosResetFitBtn');
  await page.waitForTimeout(500);
  await H.setSelect(page, 'eosStructSource', 'selected');
  await setChecked(['relax_b', 'relax_c'], true);
  await page.waitForTimeout(1500);
  const afterReset = await read();
  H.check('after Reset, ticking rows fits nothing', !afterReset.shown && afterReset.fitBtn === 'Fit structures'
    && afterReset.status === 'Fit cleared.', JSON.stringify(afterReset));

  // ---- 9. the file units still apply to the next data file ------------------------
  const RY = 13.605693;
  const ryFile = ['# V E P', ...VOLUMES.map((V) => `${V} ${(bmE(V) / RY).toFixed(10)} ${bmP(V).toFixed(8)}`)].join('\n');
  await page.evaluate(({ text }) => {
    const input = document.getElementById('eosFileInput');
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'eos_ry.dat'));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { text: ryFile });
  const ryFit = await settled((r) => /eos_ry\.dat/.test(r.info) && r.ev.n === 5 && r.shown);
  const unitShown = await page.evaluate(() => document.getElementById('eosEnergyUnits').value);
  H.check('the Ry selector, untouched by the structure fits, converts a Ry data file',
    unitShown === 'Ry' && onTruth(ryFit.ev) && near(ryFit.ev.E0, E0, 1e-3), JSON.stringify({ unitShown, ev: ryFit.ev }));

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
