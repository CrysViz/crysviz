// EOS checks (ui/EOSPanel.js runChecks, eos/eos_analysis.py analyze_eos,
// eos/eosStructureChecks.js): after every fit, in the background, the window
// lists warnings, points that do not fit, a jump (two branches) and
// structural changes, marks them on the plots, and offers Fit two branches
// and Show in Lattice Analysis.
//   - a clean fit of five relaxations: "No outliers, …", notes why the
//     outlier and jump checks need more points, no marks, no buttons
//   - a data file with one bad point: flagged by name of its volume, marked
//     with an open diamond on both plots; no Lattice button (no structures)
//   - twelve relaxations through a transition (a cubic open phase, a denser
//     phase with c/a 1.1): two branches found with the enthalpy crossing,
//     the volume gap shaded, the c/a jump and the space-group change listed;
//     Fit two branches draws both branches and their table, Back to one fit
//     removes them; Show in Lattice Analysis opens it on the same 12 points
//   - a too soft material: the TOO_SOFT warning
//   - 160 points: the costly checks wait for "Check for jumps", which runs them
// Needs SciPy in Pyodide from jsdelivr; offline, point CRYSVIZ_PYODIDE_DIR at
// an unpacked Pyodide 0.25.0 (harness.js).
'use strict';
const H = require('../harness');

const A3_GPA_TO_EV = 0.006241509;
const bmE = (V, E0, V0, K0, K0P) => {
  const eta = (V0 / V) ** (2 / 3);
  return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * ((eta - 1) ** 3 * K0P + (eta - 1) ** 2 * (6 - 4 * eta));
};
const bmP = (V, V0, K0, K0P) => {
  const r = V0 / V;
  return 1.5 * K0 * (r ** (7 / 3) - r ** (5 / 3)) * (1 + 0.75 * (K0P - 4) * (r ** (2 / 3) - 1));
};
const OPEN = [-10.0, 40.0, 100.0, 4.5];
const DENSE = [-9.6, 34.0, 160.0, 4.2];

/** A one-step OUTCAR of a 2-atom cell (a, a, c) with its energy and stress. */
const outcar = (V, cOverA, [E0, V0, K0, K0P]) => {
  const a = Math.cbrt(V / cOverA);
  const c = a * cOverA;
  const pkb = 10 * bmP(V, V0, K0, K0P);
  return [
    ' vasp.6.4.2 20Jul23 complex', ' POTCAR:    PAW_PBE Na_pv 19Sep2006', ' POTCAR:    PAW_PBE Cl 06Sep2000',
    '   ions per type =               1   1', '',
    '  direct lattice vectors                 reciprocal lattice vectors',
    ...[[a, 0, 0], [0, a, 0], [0, 0, c]].map((row) => `     ${row.map((v) => v.toFixed(9)).join('  ')}     0.250000000  0.000000000  0.000000000`),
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
    `  free  energy   TOTEN  =      ${bmE(V, E0, V0, K0, K0P).toFixed(8)} eV`,
    '',
  ].join('\n');
};

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  await page.waitForTimeout(600);

  const load = (files) => page.evaluate(async ({ files }) => {
    const cv = await import('./core/crystal-viewer.js');
    for (const [name, text] of files) await cv.loadStructure(text, name);
  }, { files });
  const setChecked = (names, on) => page.evaluate(({ names, on }) => {
    for (const row of document.querySelectorAll('#objectTable tbody tr')) {
      const box = row.querySelector('input[type="checkbox"]');
      const name = row.querySelector('.name-inner')?.textContent;
      if ((names === 'all' ? name !== 'oP28-C3N4' : names.includes(name)) && box.checked !== on) box.click();
    }
  }, { names, on });
  const dropFile = (name, text) => page.evaluate(({ name, text }) => {
    const input = document.getElementById('eosFileInput');
    const dt = new DataTransfer();
    dt.items.add(new File([text], name));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { name, text });
  const read = () => page.evaluate(() => {
    const box = document.querySelector('#cvPanelBody-eos .eos-checks');
    const traces = (id) => (document.getElementById(id)?.data ?? []).map((t) => t.name);
    const shapes = (id) => (document.getElementById(id)?.layout?.shapes ?? []).filter((s) => s.type === 'rect').map((s) => [s.x0, s.x1]);
    const flagged = (id) => (document.getElementById(id)?.data ?? []).find((t) => t.name === 'Does not fit')?.x ?? [];
    return {
      status: document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? '',
      title: box?.querySelector('.eos-checks-title')?.textContent ?? null,
      listHidden: !!box?.hidden,
      ignore: document.getElementById('eosIgnoreWarnings')?.checked ?? null,
      running: /Checking the fit/.test(box?.textContent ?? ''),
      items: [...(box?.querySelectorAll('.eos-check-list li') ?? [])].map((li) => ({ kind: li.className.replace('eos-check eos-check-', ''), text: li.textContent })),
      buttons: [...(box?.querySelectorAll('.eos-check-actions button') ?? [])].map((b) => b.id),
      branchTable: [...(box?.querySelectorAll('.eos-branch-table tr') ?? [])].map((tr) => [...tr.children].map((c) => c.textContent)),
      branchNote: box?.querySelector('.eos-branch-note')?.textContent ?? '',
      evTraces: traces('ev-plot'), pvTraces: traces('pv-plot'),
      evBands: shapes('ev-plot'), pvBands: shapes('pv-plot'),
      evFlagged: flagged('ev-plot'), pvFlagged: flagged('pv-plot'),
    };
  });
  const settled = async (pred, timeout = 120000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await read();
      if (pred(last) && !last.running && !/Fitting|Loading|Reading/.test(last.status)) return last;
      if (Date.now() > deadline) return last;
      await page.waitForTimeout(300);
    }
  };
  const has = (r, re) => r.items.some((i) => re.test(i.text));

  // ---- 1. a clean fit of five relaxations ----------------------------------------
  const five = [36, 38, 40, 42, 44].map((V) => [`clean_${V}`, outcar(V, 1, OPEN)]);
  await load(five);
  await page.waitForTimeout(1200);
  await setChecked(five.map(([n]) => n), true);
  await H.clickById(page, 'eosStructFitBtn');
  const clean = await settled((r) => r.items.length > 0);
  if (/unavailable offline/.test(clean.status)) {
    H.check('SciPy (Pyodide) loads — offline, set CRYSVIZ_PYODIDE_DIR', false, clean.status);
    await H.finish(browser);
    return;
  }
  H.check('a clean fit: the Checks list says nothing is wrong, and why the outlier and jump checks did not run',
    clean.title === 'Checks' && clean.items[0]?.kind === 'ok' && /No outliers, jumps or unusual parameters \(5 points\)/.test(clean.items[0].text)
      && has(clean, /^Not tested for outliers: needs 6 points, has 5\.$/) && has(clean, /^Not tested for jumps: needs 10 points \(5 per branch for the P–V fit\), has 5\.$/)
      && !clean.items.some((i) => i.kind === 'warn'), JSON.stringify(clean.items));
  H.check('the status line says what was not tested, and why',
    clean.status === 'Fit complete. Too few points to test for outliers (needs 6) or jumps (needs 10).', clean.status);
  H.check('a clean fit: no marks on the plots, no buttons', !clean.evBands.length && !clean.evFlagged.length && !clean.buttons.length,
    JSON.stringify(clean));
  await setChecked(five.map(([n]) => n), false);

  // ---- 2. a data file with one bad point -----------------------------------------
  const vols = [34, 35.5, 37, 38.5, 40, 41.5, 43, 44.5, 46, 47.5];
  const rows = vols.map((V, i) => {
    let e = bmE(V, ...OPEN) + (i % 2 ? 1e-4 : -1e-4);
    let p = bmP(V, OPEN[1], OPEN[2], OPEN[3]) + (i % 3 ? 0.01 : -0.01);
    if (i === 6) { e += 0.08; p += 4; } // the stuck one
    return `${V} ${e.toFixed(8)} ${p.toFixed(6)}`;
  });
  await dropFile('bad_point.dat', ['# V E P', ...rows].join('\n'));
  const bad = await settled((r) => r.items.some((i) => /does not fit/.test(i.text)));
  H.check('with enough points everything is tested: the status line is just the fit\'s', bad.status === 'Fit complete.', bad.status);
  H.check('a bad point in a data file: flagged by its volume, for its energy and its pressure',
    has(bad, /^the point at V = 43\.00 Å³ does not fit: left out, its energy misses the curve by/)
      && has(bad, /^the point at V = 43\.00 Å³ does not fit: left out, its pressure misses/), JSON.stringify(bad.items));
  H.check('the volume step next to the bad point is not said again', !has(bad, /volume step/), JSON.stringify(bad.items));
  H.check('it is marked with an open diamond on both plots', JSON.stringify(bad.evFlagged) === '[43]' && JSON.stringify(bad.pvFlagged) === '[43]',
    JSON.stringify([bad.evFlagged, bad.pvFlagged]));
  H.check('no Show in Lattice Analysis for a data file (no structures)', !bad.buttons.includes('eosShowLatticeBtn'), JSON.stringify(bad.buttons));

  // Ignore warnings: no diamonds, no list; off again brings both back.
  const ignore = (on) => page.evaluate((on) => {
    const input = document.getElementById('eosIgnoreWarnings');
    if (input.checked !== on) input.click();
  }, on);
  H.check('Ignore warnings: a switch at the top of the results, off by default', bad.ignore === false && !bad.listHidden, JSON.stringify(bad.ignore));
  await ignore(true);
  const quiet = await settled((r) => r.listHidden && !r.evFlagged.length && !r.pvFlagged.length);
  H.check('Ignore warnings on: no diamonds on either plot, the Checks list hidden, the fit as before',
    quiet.ignore && quiet.listHidden && !quiet.evFlagged.length && !quiet.pvFlagged.length && quiet.evTraces.includes('Fit')
      && quiet.status === 'Fit complete.', JSON.stringify(quiet));
  await ignore(false);
  const loud = await settled((r) => !r.listHidden && r.evFlagged.length > 0);
  H.check('off again: the diamonds and the list are back', JSON.stringify(loud.evFlagged) === '[43]' && has(loud, /does not fit/),
    JSON.stringify(loud.evFlagged));

  // ---- 3. twelve relaxations through a transition ----------------------------------
  const dense = [30, 31, 32, 33, 34, 35].map((V) => [`dense_${V}`, outcar(V, 1.1, DENSE)]);
  const open = [38, 39, 40, 41, 42, 43].map((V) => [`open_${V}`, outcar(V, 1.0, OPEN)]);
  await load([...open, ...dense]);
  await page.waitForTimeout(1500);
  await setChecked([...dense, ...open].map(([n]) => n), true);
  await H.clickById(page, 'eosStructFitBtn');
  const tr = await settled((r) => r.items.some((i) => /Two branches/.test(i.text)));
  const jump = tr.items.find((i) => /Two branches/.test(i.text))?.text ?? '';
  H.check('two branches are found between dense_35 and open_38, with the enthalpy crossing and the volume collapse',
    /^Two branches, a jump between dense_35 \(V = 35\.00 Å³\) and open_38 \(V = 38\.00 Å³\)/.test(jump)
      && /enthalpies cross at -?\d+\.\d\d GPa, with a volume collapse of \d+\.\d\d Å³\.$/.test(jump), jump);
  H.check('the volume gap is shaded on both plots', tr.evBands.some(([a, b]) => Math.abs(a - 35) < 1e-6 && Math.abs(b - 38) < 1e-6)
    && tr.pvBands.some(([a, b]) => Math.abs(a - 35) < 1e-6 && Math.abs(b - 38) < 1e-6), JSON.stringify([tr.evBands, tr.pvBands]));
  H.check('the c/a jump between the two phases is listed', has(tr, /^c\/a jumps between dense_35 \(V = 35\.00 Å³\) and open_38 \(V = 38\.00 Å³\) \(1\.1000 → 1\.0000, 100\+× the typical step\)/),
    JSON.stringify(tr.items.map((i) => i.text)));
  H.check('the space-group change is listed, at all three tolerances',
    has(tr, /^The space group changes between dense_35 \(V = 35\.00 Å³\) \(.+, \d+\) and open_38 \(V = 38\.00 Å³\) \(.+, \d+\), at all three tolerances/),
    JSON.stringify(tr.items.map((i) => i.text)));
  H.check('the single curve\'s parameter warnings fold into one note (they follow from the jump)',
    has(tr, /^The single curve's parameters are not meaningful across the jump \(\d+ warnings? about them left out\)/)
      && !has(tr, /K0' = .* is outside|unusually soft/), JSON.stringify(tr.items.map((i) => i.text)));
  H.check('buttons: Show in Lattice Analysis and Fit two branches',
    tr.buttons.includes('eosShowLatticeBtn') && tr.buttons.includes('eosFitBranchesBtn'), JSON.stringify(tr.buttons));

  await H.clickById(page, 'eosFitBranchesBtn');
  const br = await settled((r) => r.branchTable.length > 0);
  const v0 = (row) => parseFloat(row);
  H.check('Fit two branches: the table of both branches, V0 34 and 40 Å³, six points each',
    JSON.stringify(br.branchTable[0]) === '["","Low volume","High volume"]'
      && Math.abs(v0(br.branchTable[1][1]) - 34) < 0.05 && Math.abs(v0(br.branchTable[1][2]) - 40) < 0.05
      && JSON.stringify(br.branchTable.at(-1)) === '["Points","6","6"]' && /hysteresis/.test(br.branchNote), JSON.stringify(br.branchTable));
  H.check('both branches are drawn on both plots, instead of the one curve',
    ['Low-volume branch', 'High-volume branch'].every((n) => br.evTraces.includes(n) && br.pvTraces.includes(n)) && br.buttons.includes('eosOneFitBtn')
      && !br.evTraces.includes('Fit') && !br.pvTraces.includes('P-V Fit') && !br.pvTraces.includes('P Diff'),
    JSON.stringify([br.evTraces, br.pvTraces]));
  // Ignore warnings in the two-branch view: one clean curve, no shaded jump;
  // off again: the branches and the shading are back. New data keep it on.
  await ignore(true);
  const plain = await settled((r) => r.listHidden && !r.evBands.length && !r.pvBands.length);
  H.check('Ignore warnings on the two-branch view: the one curve again, no branches, no shaded jump, no list',
    plain.listHidden && !plain.evBands.length && !plain.pvBands.length && plain.evTraces.includes('Fit')
      && !plain.evTraces.includes('Low-volume branch') && !plain.pvTraces.includes('High-volume branch'), JSON.stringify([plain.evTraces, plain.evBands]));
  const copied = await page.evaluate(async () => (await import('./ui/EOSPanel.js')).eosCopyText('all'));
  H.check('Copy all leaves the ignored branches out', !/branch/.test(copied) && /# P-V fit/.test(copied), copied.slice(0, 200));
  await ignore(false);
  const back = await settled((r) => !r.listHidden && r.evBands.length > 0 && r.evTraces.includes('Low-volume branch'));
  H.check('off again: the branches, the shading and the list are back',
    back.evTraces.includes('Low-volume branch') && back.evBands.length > 0 && back.branchTable.length > 0, JSON.stringify(back.evTraces));

  await H.clickById(page, 'eosOneFitBtn');
  const one = await settled((r) => !r.branchTable.length);
  H.check('Back to one fit removes them and brings the one curve back', !one.evTraces.includes('Low-volume branch') && one.evTraces.includes('Fit')
    && one.buttons.includes('eosFitBranchesBtn'), JSON.stringify(one.evTraces));

  await H.clickById(page, 'eosShowLatticeBtn');
  const lattice = await H.waitFor(page, () => {
    const body = document.getElementById('cvPanelBody-latticeAnalysis');
    const abc = document.getElementById('lattice-abc-plot');
    return body && abc?.data ? {
      source: body.querySelector('#laSource')?.value, name: body.querySelector('#laSourceName')?.textContent,
      sort: body.querySelector('#laSortBy')?.value, n: (abc.data.find((t) => t.mode === 'lines+markers')?.x ?? []).length,
      xTitle: abc.layout?.xaxis?.title?.text,
    } : null;
  }, { timeout: 20000, interval: 500 });
  H.check('Show in Lattice Analysis opens it on the same 12 structures, against pressure',
    lattice && lattice.source === 'eos' && lattice.name === '12 EOS points' && lattice.sort === 'pressure' && lattice.n === 12
      && lattice.xTitle === 'Pressure (GPa)', JSON.stringify(lattice));

  // ---- 4. too soft ----------------------------------------------------------------
  const soft = [36, 38, 40, 42, 44].map((V) => `${V} ${bmE(V, -10, 40, 8, 4.5).toFixed(8)} ${bmP(V, 40, 8, 4.5).toFixed(6)}`);
  await dropFile('soft.dat', ['# V E P', ...soft].join('\n'));
  const softR = await settled((r) => r.items.some((i) => /unusually soft/.test(i.text)));
  H.check('a too soft material: the volume loss from 0 to 10 GPa is called unusually soft, once for both fits',
    has(softR, /^E-V and P-V: the volume shrinks by 3\d % from 0 to 10 GPa \(more than 30 %\): unusually soft/)
      && softR.items.filter((i) => /unusually soft/.test(i.text)).length === 1, JSON.stringify(softR.items));

  // ---- 5. many points: the costly checks wait for a click -----------------------------
  const many = Array.from({ length: 160 }, (_, i) => 34 + 12 * i / 159)
    .map((V) => `${V.toFixed(6)} ${bmE(V, ...OPEN).toFixed(8)} ${bmP(V, OPEN[1], OPEN[2], OPEN[3]).toFixed(6)}`);
  await dropFile('many.dat', ['# V E P', ...many].join('\n'));
  const waiting = await settled((r) => r.buttons.includes('eosRunJumpsBtn'));
  H.check('160 points: the outlier and jump checks wait for Check for jumps, and the status line says so',
    has(waiting, /wait for a click with 160 points/) && waiting.buttons.includes('eosRunJumpsBtn')
      && waiting.status === 'Fit complete. Outliers and jumps not tested yet (160 points): press Check for jumps.', JSON.stringify([waiting.status, waiting.items]));
  await H.clickById(page, 'eosRunJumpsBtn');
  const ran = await settled((r) => !r.buttons.includes('eosRunJumpsBtn') && r.items.length > 0, 180000);
  H.check('Check for jumps runs them, and the status line drops the note', /No outliers, jumps or unusual parameters \(160 points\)/.test(ran.items[0]?.text ?? '')
    && !has(ran, /wait for a click/) && ran.status === 'Fit complete.', JSON.stringify([ran.status, ran.items]));

  // ---- 6. Reset fit takes the checks down too ---------------------------------------
  await H.clickById(page, 'eosResetFitBtn');
  await page.waitForTimeout(1500);
  const afterReset = await page.evaluate(() => ({
    status: document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? null,
    checks: [...document.querySelectorAll('#cvPanelBody-eos .eos-checks li, #cvPanelBody-eos .eos-checks .eos-check')].map((e) => e.textContent),
  }));
  H.check('Reset fit: no Checks list is left (its findings stayed under "Fit cleared.")',
    afterReset.status === 'Fit cleared.' && afterReset.checks.length === 0, JSON.stringify(afterReset));

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
