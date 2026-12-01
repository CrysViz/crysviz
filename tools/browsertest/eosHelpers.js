'use strict';
// Helpers of the EOS window tests (tests/eosfiles.test.js, tests/eosrows.test.js):
// synthetic BM3 data, VASP OUTCARs of single points and trajectories on it,
// and page actions (load, tick, delete, rename, select rows; feed a data or
// reference file; read the window's state; wait until it settles).
const A3_GPA_TO_EV = 0.006241509;
const bmE = (V, E0 = -10, V0 = 40, K0 = 100, K0P = 4.5) => {
  const eta = (V0 / V) ** (2 / 3);
  return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * ((eta - 1) ** 3 * K0P + (eta - 1) ** 2 * (6 - 4 * eta));
};
const bmP = (V, V0 = 40, K0 = 100, K0P = 4.5) => {
  const r = V0 / V;
  return 1.5 * K0 * (r ** (7 / 3) - r ** (5 / 3)) * (1 + 0.75 * (K0P - 4) * (r ** (2 / 3) - 1));
};
const HEADER = (k = 1) => [' vasp.6.4.2 20Jul23 complex', ' POTCAR:    PAW_PBE Na_pv 19Sep2006', ' POTCAR:    PAW_PBE Cl 06Sep2000', `   ions per type =               ${k}   ${k}`, ''];
/** One ionic step of a cubic cell of 2k atoms at volume V; energy/pkb null: line omitted. */
const STEP = (V, toten, pkb, atoms = 2) => {
  const a = Math.cbrt(V);
  const positions = atoms === 2 ? [[0, 0, 0], [a / 2, 0, 0]] : [[0, 0, 0], [a / 2, 0, 0], [0, a / 2, 0], [0, 0, a / 2]];
  return [
    '  direct lattice vectors                 reciprocal lattice vectors',
    ...[[a, 0, 0], [0, a, 0], [0, 0, a]].map((row) => `     ${row.map((v) => v.toFixed(9)).join('  ')}     0.250000000  0.000000000  0.000000000`),
    '',
    ' POSITION                                       TOTAL-FORCE (eV/Angst)',
    ' -----------------------------------------------------------------------------------',
    ...positions.map((p) => `      ${p.map((v) => v.toFixed(5)).join('      ')}         0.000000      0.000000      0.000000`),
    ' -----------------------------------------------------------------------------------',
    '    total drift:                                0.000000      0.000000      0.000000',
    '',
    ...(pkb === null ? [] : [`  in kB      ${pkb.toFixed(5)}     ${pkb.toFixed(5)}     ${pkb.toFixed(5)}      0.00      0.00      0.00`, '']),
    ...(toten === null ? [] : ['  FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)', '  ---------------------------------------------------', `  free  energy   TOTEN  =      ${toten.toFixed(8)} eV`, '']),
  ];
};
/** Single-step OUTCAR at V (per 2 atoms) on the EOS; atoms 2 or 4. */
const outcar = (V, { atoms = 2, stress = true, energy = true, eos = [-10, 40, 100, 4.5], dE = 0 } = {}) => {
  const k = atoms / 2;
  const [E0, V0, K0, K0P] = eos;
  return [...HEADER(k), ...STEP(V * k, energy ? k * bmE(V, E0, V0, K0, K0P) + dE : null, stress ? 10 * bmP(V, V0, K0, K0P) : null, atoms)].join('\n');
};
/** Multi-frame trajectory OUTCAR, one frame per volume. */
const trajectory = (volumes, { stress = true, eos = [-10, 40, 100, 4.5] } = {}) => {
  const [E0, V0, K0, K0P] = eos;
  return [...HEADER(1), ...volumes.flatMap((V) => STEP(V, bmE(V, E0, V0, K0, K0P), stress ? 10 * bmP(V, V0, K0, K0P) : null))].join('\n');
};

function helpers(page) {
  const load = (files) => page.evaluate(async ({ files }) => {
    const cv = await import('./core/crystal-viewer.js');
    for (const [name, text] of files) await cv.loadStructure(text, name);
  }, { files });
  const setChecked = (names, on) => page.evaluate(({ names, on }) => {
    for (const row of document.querySelectorAll('#objectTable tbody tr')) {
      const name = row.querySelector('.name-inner')?.textContent ?? '';
      const box = row.querySelector('input[type="checkbox"]');
      if (names.includes(name) && box.checked !== on) box.click();
    }
  }, { names, on });
  const rowNames = () => page.evaluate(() => [...document.querySelectorAll('#objectTable tbody tr')].map((r) => r.querySelector('.name-inner')?.textContent));
  const deleteRow = (name) => page.evaluate(({ name }) => {
    for (const row of document.querySelectorAll('#objectTable tbody tr')) {
      if (row.querySelector('.name-inner')?.textContent === name) { row.querySelector('.delete').click(); return true; }
    }
    return false;
  }, { name });
  const renameRow = (name, to) => page.evaluate(async ({ name, to }) => {
    const fb = await import('./ui/FileBrowswerPanel.js');
    for (const row of document.querySelectorAll('#objectTable tbody tr')) {
      if (row.querySelector('.name-inner')?.textContent === name) { fb.renameRow(row, to); return true; }
    }
    return false;
  }, { name, to });
  const selectRow = (name, step = null) => page.evaluate(async ({ name, step }) => {
    const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
    const { structureShip } = await import('./state/store.js');
    const rows = [...document.querySelectorAll('#objectTable tbody tr')];
    const i = rows.findIndex((r) => r.querySelector('.name-inner')?.textContent === name);
    selectStructure(i, step ?? structureShip.container[i].structures.length - 1);
  }, { name, step });
  const dataFile = (text, name = 'data.dat', id = 'eosFileInput') => page.evaluate(({ text, name, id }) => {
    const input = document.getElementById(id);
    const dt = new DataTransfer();
    dt.items.add(new File([text], name));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { text, name, id });
  const read = () => page.evaluate(async () => {
    const { getPanel } = await import('./ui/panels/PanelManager.js');
    const body = document.getElementById('cvPanelBody-eos');
    const num = (id) => parseFloat(document.getElementById(id)?.textContent ?? '');
    const tr = (id) => {
      const el = document.getElementById(id);
      return (el?.data ?? []).map((t) => ({ name: t.name, n: (t.x ?? []).length, x0: t.x?.[0], mode: t.mode }));
    };
    return {
      status: body?.querySelector('.eos-status')?.textContent ?? null,
      info: body?.querySelector('.eos-column-info')?.textContent ?? null,
      pyo: body?.querySelector('.eos-pyodide-status')?.textContent ?? null,
      plotsOpen: !getPanel('eosPlots')?.closed,
      shown: body?.querySelector('.eos-results') ? !body.querySelector('.eos-results').hidden : null,
      pvShown: body?.querySelector('.eos-pv-results') ? !body.querySelector('.eos-pv-results').hidden : null,
      evShown: body?.querySelector('.eos-ev-results') ? !body.querySelector('.eos-ev-results').hidden : null,
      ev: { V0: num('eos-ev-V0'), K0: num('eos-ev-K0'), K0P: num('eos-ev-K0Prime'), E0: num('eos-ev-E0'), n: num('eos-ev-points'), title: document.getElementById('eos-ev-title')?.textContent },
      pv: { V0: num('eos-pv-V0'), K0: num('eos-pv-K0'), K0P: num('eos-pv-K0Prime'), n: num('eos-pv-points'), title: document.getElementById('eos-pv-title')?.textContent },
      form: document.getElementById('eosForm')?.value,
      checks: [...(body?.querySelectorAll('.eos-checks li, .eos-checks .eos-check') ?? [])].map((li) => li.textContent.slice(0, 160)),
      checkBtns: [...(body?.querySelectorAll('.eos-checks button') ?? [])].map((b) => b.id || b.textContent),
      evTraces: tr('ev-plot'), pvTraces: tr('pv-plot'), dhTraces: tr('dh-plot'),
      evHidden: document.getElementById('ev-plot-wrapper')?.hidden, dhHidden: document.getElementById('dh-plot-wrapper')?.hidden,
      createDisabled: body?.querySelector('#eosCreateTrajBtn')?.disabled,
      fitBtn: body?.querySelector('#eosStructFitBtn')?.textContent,
      source: body?.querySelector('#eosStructSource')?.value,
    };
  });
  const settled = async (pred = () => true, timeout = 60000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await read();
      if (pred(last) && !/Fitting|Loading|Reading|Checking/.test(`${last.status} ${last.checks.join(' ')}`)) return last;
      if (Date.now() > deadline) return { ...last, TIMEOUT: true };
      await page.waitForTimeout(300);
    }
  };
  const openEOS = () => page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  const closeEOS = () => page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).closePanel('eos'));
  const mod = (fn, arg) => page.evaluate(async ({ fn, arg }) => {
    const m = await import('./ui/EOSPanel.js');
    return new Function('m', 'arg', `return (${fn})(m, arg);`)(m, arg);
  }, { fn: fn.toString(), arg });
  return { load, setChecked, rowNames, deleteRow, renameRow, selectRow, dataFile, read, settled, openEOS, closeEOS, mod };
}
const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
module.exports = { bmE, bmP, outcar, trajectory, helpers, near, A3_GPA_TO_EV };
