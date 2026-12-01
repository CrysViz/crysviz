// Compare EOS (ui/EOSPanel.js, eos/eosCompare.js, eos/eosPlots.js plotDH):
// saved EOS (EOS trajectory rows) drawn on top of the fit shown.
//   - two phases relaxed at several volumes: a dense one in a 4-atom cell, an
//     open one in a 2-atom cell; each fitted and made an EOS trajectory, so
//     the Compare EOS list shows both rows
//   - ticking the dense row draws its points and curve, in its colour, on
//     both plots; the cells differ, so everything is per atom (automatic):
//     the axes say Å³/atom, the fit shown's points are halved, the dense
//     phase's quartered; the table lists both fits per atom
//   - Per cell draws them as fitted, and says the cells differ
//   - Show ΔH(P): a ΔH vs P card with the dense phase's enthalpy against the
//     open one, crossing zero where an independent search finds the
//     enthalpies equal; the crossing in the table and in the copied table
//   - V vs P flips the overlays too; unticking removes them and the ΔH card
//     (a normalisation picked by hand stays)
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
// Per 2 atoms (the open phase's cell); the dense phase's cell has 4 atoms.
const OPEN = [-10.0, 40.0, 100.0, 4.5];
const DENSE = [-9.6, 34.0, 160.0, 4.2];
const OPEN_V = [34, 36, 38, 40, 42, 44];
const DENSE_V = [30, 31, 32, 33, 34, 35];

/** A one-step OUTCAR: a cubic cell of `atoms` (2 or 4) atoms at volume V
 *  per 2 atoms × atoms/2, with the per-2-atom EOS scaled to the cell. */
const outcar = (V2, [E0, V0, K0, K0P], atoms) => {
  const k = atoms / 2;
  const a = Math.cbrt(V2 * k);
  const pkb = 10 * bmP(V2, V0, K0, K0P);
  const positions = atoms === 2 ? [[0, 0, 0], [a / 2, 0, 0]] : [[0, 0, 0], [a / 2, 0, 0], [0, a / 2, 0], [0, 0, a / 2]];
  return [
    ' vasp.6.4.2 20Jul23 complex', ' POTCAR:    PAW_PBE Na_pv 19Sep2006', ' POTCAR:    PAW_PBE Cl 06Sep2000',
    `   ions per type =               ${k}   ${k}`, '',
    '  direct lattice vectors                 reciprocal lattice vectors',
    ...[[a, 0, 0], [0, a, 0], [0, 0, a]].map((row) => `     ${row.map((v) => v.toFixed(9)).join('  ')}     0.250000000  0.000000000  0.000000000`),
    '',
    ' POSITION                                       TOTAL-FORCE (eV/Angst)',
    ' -----------------------------------------------------------------------------------',
    ...positions.map((p) => `      ${p.map((v) => v.toFixed(5)).join('      ')}         0.000000      0.000000      0.000000`),
    ' -----------------------------------------------------------------------------------',
    '    total drift:                                0.000000      0.000000      0.000000',
    '',
    `  in kB      ${pkb.toFixed(5)}     ${pkb.toFixed(5)}     ${pkb.toFixed(5)}      0.00      0.00      0.00`,
    '',
    '  FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
    '  ---------------------------------------------------',
    `  free  energy   TOTEN  =      ${(k * bmE(V2, E0, V0, K0, K0P)).toFixed(8)} eV`,
    '',
  ].join('\n');
};

/** The pressure where the two phases' enthalpies per 2 atoms are equal, by a
 *  brute-force scan (independent of eosCompare.js). */
function transitionPressure() {
  const H2 = ([E0, V0, K0, Kp], p) => {
    let best = null;
    for (let V = 25; V <= 50; V += 0.0005) {
      const dp = Math.abs(bmP(V, V0, K0, Kp) - p);
      if (!best || dp < best.dp) best = { dp, V };
    }
    return bmE(best.V, E0, V0, K0, Kp) + p * best.V * A3_GPA_TO_EV;
  };
  let best = null;
  for (let p = 5; p <= 20; p += 0.02) {
    const d = Math.abs(H2(DENSE, p) - H2(OPEN, p));
    if (!best || d < best.d) best = { p, d };
  }
  return best.p;
}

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
      if (names.includes(name) && box.checked !== on) box.click();
    }
  }, { names, on });
  const status = () => page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? '');
  const waitFit = async (n, timeout = 120000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const st = await page.evaluate(() => ({
        status: document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? '',
        points: document.getElementById('eos-ev-points')?.textContent ?? '',
      }));
      if (/^Fit complete/.test(st.status) && st.points === String(n)) return st;
      if (Date.now() > deadline) return st;
      await page.waitForTimeout(300);
    }
  };
  const plots = () => page.evaluate(() => {
    const pick = (id) => {
      const el = document.getElementById(id);
      return {
        traces: (el?.data ?? []).map((t) => ({ name: t.name, x: [...(t.x ?? [])], y: [...(t.y ?? [])], color: t.line?.color ?? t.marker?.color ?? null, mode: t.mode })),
        xTitle: el?.layout?.xaxis?.title?.text ?? null, yTitle: el?.layout?.yaxis?.title?.text ?? null,
        anno: el?.layout?.annotations?.[0]?.text ?? null,
      };
    };
    return { ev: pick('ev-plot'), pv: pick('pv-plot'), dh: pick('dh-plot'), dhShown: !document.getElementById('dh-plot-wrapper')?.hidden };
  });
  const compareUI = () => page.evaluate(() => {
    const box = document.querySelector('#cvPanelBody-eos .eos-compare-body');
    return {
      count: document.querySelector('#cvPanelBody-eos .eos-compare-count')?.textContent ?? '',
      rows: [...box.querySelectorAll('.eos-compare-row')].map((r) => ({
        name: r.querySelector('.eos-compare-name').textContent, meta: r.querySelector('.eos-compare-meta').textContent,
        checked: r.querySelector('input').checked, swatch: r.querySelector('.eos-compare-swatch').style.background,
      })),
      active: box.querySelector('[data-eos-norm].active')?.dataset.eosNorm ?? null,
      auto: box.querySelector('.eos-norm-auto')?.textContent ?? '',
      note: box.querySelector('.eos-compare-note')?.textContent ?? '',
      tableShown: !box.querySelector('.eos-compare-params').hidden,
      table: [...box.querySelectorAll('.eos-compare-table tr')].map((tr) => [...tr.children].map((c) => c.textContent)),
    };
  });
  const until = async (fn, pred, timeout = 30000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await fn();
      if (pred(last) || Date.now() > deadline) return last;
      await page.waitForTimeout(300);
    }
  };
  const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  const same = (a, b, tol = 1e-6) => a.length === b.length && a.every((v, i) => near(v, b[i], tol));

  // ---- two phases, each fitted and saved as an EOS trajectory -------------------------
  const denseNames = DENSE_V.map((V) => `dense_${V}`);
  const openNames = OPEN_V.map((V) => `open_${V}`);
  await load(DENSE_V.map((V, i) => [denseNames[i], outcar(V, DENSE, 4)]));
  await load(OPEN_V.map((V, i) => [openNames[i], outcar(V, OPEN, 2)]));
  await page.waitForTimeout(800);

  await setChecked(denseNames, true);
  await H.clickById(page, 'eosStructFitBtn');
  const denseFit = await waitFit(6);
  if (/unavailable offline/.test(denseFit.status)) {
    H.check('SciPy (Pyodide) loads — offline, set CRYSVIZ_PYODIDE_DIR', false, denseFit.status);
    await H.finish(browser);
    return;
  }
  await page.evaluate(async () => (await import('./ui/EOSPanel.js')).createEOSTrajectory('dense (4 atoms)'));
  await setChecked(denseNames, false);
  await setChecked(openNames, true);
  await page.waitForTimeout(600);
  await H.clickById(page, 'eosStructFitBtn');
  await waitFit(6);
  await page.evaluate(async () => (await import('./ui/EOSPanel.js')).createEOSTrajectory('open (2 atoms)'));
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-compare')?.setAttribute('open', ''));

  const ui0 = await until(compareUI, (u) => u.rows.length === 2);
  H.check('Compare EOS lists both saved EOS rows, with form, atoms and points; none ticked, no table',
    ui0.count === ' (2 saved)' && ui0.rows.map((r) => r.name).join('|') === 'dense (4 atoms)|open (2 atoms)'
      && ui0.rows[0].meta === 'BM3 · 4 atoms · 6 points' && ui0.rows[1].meta === 'BM3 · 2 atoms · 6 points'
      && ui0.rows.every((r) => !r.checked) && !ui0.tableShown, JSON.stringify(ui0));
  const p0 = await plots();
  H.check('before: the fit shown (the open phase) per cell, no overlays',
    p0.ev.xTitle === 'Volume (Å³)' && !p0.ev.traces.some((t) => t.name === 'dense (4 atoms)') && !p0.dhShown, JSON.stringify(p0.ev.traces.map((t) => t.name)));

  // ---- tick the dense phase: overlay, per atom ------------------------------------------
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos [data-eos-compare-row="0"]').click());
  const p1 = await until(plots, (p) => p.ev.traces.some((t) => t.name === 'dense (4 atoms)'));
  const ui1 = await compareUI();
  const denseCurveE = p1.ev.traces.find((t) => t.name === 'dense (4 atoms)' && t.mode === 'lines');
  const densePtsE = p1.ev.traces.find((t) => t.name === 'dense (4 atoms)' && t.mode === 'markers');
  const mainPts = p1.ev.traces.find((t) => t.name === 'Data');
  H.check('ticked: the dense phase\'s points and curve on the E-V plot, in its colour (also its swatch)',
    !!denseCurveE && !!densePtsE && denseCurveE.color === '#8338ec' && /131, 56, 236|8338ec/i.test(ui1.rows[0].swatch),
    JSON.stringify([denseCurveE?.color, ui1.rows[0].swatch]));
  H.check('the cells differ (4 and 2 atoms): per atom, automatically; axes in Å³/atom and eV/atom',
    ui1.active === 'atom' && ui1.auto === 'automatic' && p1.ev.xTitle === 'Volume (Å³/atom)' && p1.ev.yTitle === 'Energy (eV/atom)'
      && p1.pv.xTitle === null && /Per atom: the fits have different numbers of atoms per cell/.test(ui1.note), JSON.stringify([ui1, p1.ev.xTitle]));
  H.check('per atom: the open phase\'s points halved, the dense phase\'s quartered (the same per-atom volumes as per 2 atoms / 2)',
    same(mainPts.x, OPEN_V.map((V) => V / 2)) && same(densePtsE.x, DENSE_V.map((V) => V / 2))
      && same(densePtsE.y, DENSE_V.map((V) => bmE(V, ...DENSE) / 2), 1e-6), JSON.stringify([mainPts.x, densePtsE.x]));
  const densePtsP = p1.pv.traces.find((t) => t.name === 'dense (4 atoms)' && t.mode === 'markers');
  H.check('the P-V plot shows it too (pressures as they are)',
    !!densePtsP && same(densePtsP.y, DENSE_V.map((V) => bmP(V, DENSE[1], DENSE[2], DENSE[3])), 1e-4), JSON.stringify(densePtsP?.y));
  H.check('the parameter box of the fit shown is per atom: V₀ = 20.00 Å³/atom', /V₀ = 20\.00 Å³\/atom/.test(p1.ev.anno ?? ''), p1.ev.anno);
  const tbl = ui1.table;
  H.check('the table: the fit shown and the dense phase per atom (V₀ 20.00 and 17.00, K₀ 100 and 160, E₀ -5.0000 and -4.8000)',
    ui1.tableShown && tbl[0].slice(1).join('|') === 'V₀ (Å³/atom)|K₀ (GPa)|K₀′|E₀ (eV/atom)'
      && tbl[1][0] === 'Fit shown' && tbl[1][1] === '20.00' && near(parseFloat(tbl[1][2]), 100, 0.05) && tbl[1][4] === '-5.0000'
      && tbl[2][0] === 'dense (4 atoms)' && tbl[2][1] === '17.00' && near(parseFloat(tbl[2][2]), 160, 0.05) && tbl[2][4] === '-4.8000',
    JSON.stringify(tbl));

  // ---- per cell -------------------------------------------------------------------------
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos [data-eos-norm="cell"]').click());
  const p2 = await until(plots, (p) => p.ev.xTitle === 'Volume (Å³)');
  const ui2 = await compareUI();
  const densePerCell = p2.ev.traces.find((t) => t.name === 'dense (4 atoms)' && t.mode === 'markers');
  H.check('Per cell: drawn as fitted (the dense cell\'s volumes doubled), and the note says the cells differ',
    ui2.active === 'cell' && ui2.auto === '' && same(densePerCell.x, DENSE_V.map((V) => 2 * V)) && /cells differ in atoms/.test(ui2.note),
    JSON.stringify([densePerCell?.x, ui2.note]));
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos #eosCompareDH').click());
  const ui2b = await until(compareUI, (u) => /different numbers of atoms per cell — switch to per atom/.test(u.note));
  H.check('ΔH per cell with different cells: not drawn, the note says to switch to per atom',
    /switch to per atom/.test(ui2b.note) && !(await plots()).dhShown, ui2b.note);

  // ---- per atom, ΔH ----------------------------------------------------------------------
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos [data-eos-norm="atom"]').click());
  const p3 = await until(plots, (p) => p.dhShown && p.dh.traces.length > 0);
  const ui3 = await compareUI();
  const truth = transitionPressure();
  const cross = p3.dh.traces.find((t) => t.name === 'ΔH = 0');
  H.check('Show ΔH(P): a ΔH vs P card, meV/atom against pressure, the dense phase\'s line in its colour',
    p3.dhShown && p3.dh.xTitle === 'Pressure (GPa)' && p3.dh.yTitle === 'ΔH (meV/atom)'
      && p3.dh.traces.some((t) => t.name === 'dense (4 atoms)' && t.color === '#8338ec'), JSON.stringify([p3.dh.xTitle, p3.dh.yTitle]));
  H.check(`it crosses zero where the enthalpies are equal (independently ${truth.toFixed(2)} GPa), within the points of both`,
    !!cross && cross.x.length === 1 && near(cross.x[0], truth, 0.05), JSON.stringify(cross?.x));
  H.check('the table lists the crossing pressure', ui3.table[0].at(-1) === 'ΔH = 0 (GPa)'
    && near(parseFloat(ui3.table[2].at(-1)), truth, 0.05) && !/\*/.test(ui3.table[2].at(-1)), JSON.stringify(ui3.table));
  const copied = await page.evaluate(async () => (await import('./ui/EOSPanel.js')).eosCopyText('compare'));
  const lines = copied.split('\n');
  H.check('⧉ copies the table: per atom, one row per fit, the crossing, the name last',
    /^# EOS comparison, per atom; P_ΔH=0/.test(lines[0]) && /^# +V₀\(Å³\/atom\) +K₀\(GPa\) +K₀′ +E₀\(eV\/atom\) +P_ΔH=0\(GPa\) +name$/.test(lines[1])
      && /^ +20\.00 +100\.\d\d +4\.\d\d +-5\.0000 +- +Fit shown$/.test(lines[2])
      && new RegExp(`^ +17\\.00 +160\\.\\d\\d +4\\.\\d\\d +-4\\.8000 +${truth.toFixed(1).replace('.', '\\.')}\\d +dense \\(4 atoms\\)$`).test(lines[3]),
    copied);

  // ---- flipped, unticked -----------------------------------------------------------------
  await page.evaluate(() => document.getElementById('eosFlipPVToggle')?.click());
  const flipped = await until(plots, (p) => p.pv.yTitle === 'Volume (Å³/atom)');
  const flipPts = flipped.pv.traces.find((t) => t.name === 'dense (4 atoms)' && t.mode === 'markers');
  H.check('V vs P flips the overlay too (pressure across, volume per atom up)',
    !!flipPts && same(flipPts.y, DENSE_V.map((V) => V / 2)), JSON.stringify(flipPts?.y));
  await page.evaluate(() => document.getElementById('eosFlipPVToggle')?.click());

  await page.evaluate(() => document.querySelector('#cvPanelBody-eos [data-eos-compare-row="0"]').click());
  const p4 = await until(plots, (p) => !p.ev.traces.some((t) => t.name === 'dense (4 atoms)') && !p.dhShown);
  const ui4 = await compareUI();
  H.check('unticked: the overlay and the ΔH card are gone, the table hidden; Per atom, picked by hand, stays',
    !p4.dhShown && !p4.ev.traces.some((t) => t.name === 'dense (4 atoms)') && !ui4.tableShown
      && ui4.active === 'atom' && ui4.auto === '' && p4.ev.xTitle === 'Volume (Å³/atom)', JSON.stringify([p4.ev.xTitle, ui4.active, ui4.auto]));

  // ---- the saved EOS shown as the main fit: marked, never drawn twice ------------------
  const rowsUI = () => page.evaluate(() => [...document.querySelectorAll('#cvPanelBody-eos .eos-compare-row')].map((r) => ({
    name: r.querySelector('.eos-compare-name').textContent, shown: !!r.querySelector('.eos-compare-shown'),
    disabled: r.querySelector('input').disabled, checked: r.querySelector('input').checked, title: r.title,
  })));
  const selectRow = (name) => page.evaluate(async ({ name }) => {
    const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
    const rows = [...document.querySelectorAll('#objectTable tbody tr')];
    selectStructure(rows.findIndex((r) => r.querySelector('.name-inner')?.textContent === name), 0);
  }, { name });
  const overlaid = (p, name) => p.ev.traces.some((t) => t.name === name);
  // the open phase ticked while its own (followed) fit is shown: an overlay
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos [data-eos-compare-row="1"]').click());
  await until(plots, (p) => overlaid(p, 'open (2 atoms)'));
  // selecting its row offers its saved EOS (a fit of the user's own is shown)
  await selectRow('open (2 atoms)');
  const offer = await until(() => page.evaluate(() => document.getElementById('eosShowOfferedBtn')?.textContent ?? ''), (t) => !!t);
  await H.clickById(page, 'eosShowOfferedBtn');
  const m1 = await until(rowsUI, (rows) => rows[1]?.shown);
  const p5 = await until(plots, (p) => !overlaid(p, 'open (2 atoms)'));
  H.check('the shown saved EOS is tagged "shown", its tick box disabled, "already shown as the main fit"',
    offer === "Show open (2 atoms)'s saved EOS" && m1[1].shown && m1[1].disabled && !m1[1].checked
      && m1[1].title === 'already shown as the main fit' && !m1[0].shown && !m1[0].disabled, JSON.stringify({ offer, m1 }));
  H.check('ticked before, it is not drawn a second time as an overlay', !overlaid(p5, 'open (2 atoms)'),
    JSON.stringify(p5.ev.traces.map((t) => t.name)));
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos [data-eos-compare-row="0"]').click());
  const p6 = await until(plots, (p) => overlaid(p, 'dense (4 atoms)'));
  H.check('another saved row is still drawn as an overlay', overlaid(p6, 'dense (4 atoms)') && !overlaid(p6, 'open (2 atoms)'),
    JSON.stringify(p6.ev.traces.map((t) => t.name)));

  // the main fit changes to the dense row's saved EOS: the mark moves
  await selectRow('dense (4 atoms)');
  const m2 = await until(rowsUI, (rows) => rows[0]?.shown);
  const p7 = await until(plots, (p) => overlaid(p, 'open (2 atoms)') && !overlaid(p, 'dense (4 atoms)'));
  H.check('another saved row selected: it replaces the fit at once, the mark moves, and the open phase (still ticked) is an overlay again',
    m2[0].shown && !m2[1].shown && m2[1].checked && !m2[1].disabled && overlaid(p7, 'open (2 atoms)') && !overlaid(p7, 'dense (4 atoms)'),
    JSON.stringify({ m2, traces: p7.ev.traces.map((t) => t.name) }));

  // rename: the mark follows; delete: it goes
  await page.evaluate(async () => {
    const fb = await import('./ui/FileBrowswerPanel.js');
    const row = [...document.querySelectorAll('#objectTable tbody tr')].find((r) => r.querySelector('.name-inner')?.textContent === 'dense (4 atoms)');
    fb.renameRow(row, 'dense phase');
  });
  const m3 = await until(rowsUI, (rows) => rows[0]?.name === 'dense phase');
  H.check('the shown row renamed: the mark follows it', m3[0].name === 'dense phase' && m3[0].shown, JSON.stringify(m3));
  // deleted while another (plain) row is selected: the selection stays put
  // (deleting the selected row would select the next one — the open phase's
  // saved row, which would then show)
  await selectRow(openNames[0]);
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('#objectTable tbody tr')].find((r) => r.querySelector('.name-inner')?.textContent === 'dense phase');
    row.querySelector('.delete').click();
  });
  const m4 = await until(rowsUI, (rows) => rows.length === 1);
  H.check('the shown row deleted: the mark goes with it', m4.length === 1 && m4[0].name === 'open (2 atoms)' && !m4[0].shown && !m4[0].disabled,
    JSON.stringify(m4));

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
