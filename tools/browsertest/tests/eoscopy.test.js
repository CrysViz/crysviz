// EOS Fitting's copy buttons (ui/EOSPanel.js eosCopyText, eos/eosCopyText.js),
// as the Files window's Parameters blocks have: a ⧉ beside the P-V Fit and
// E-V Fit headings copies that fit as a space-separated table (parameter
// value error unit) — the tables' values rounded to 0.01 Å³, 0.01 GPa, 0.01
// in K0', 0.1 meV — and flashes; "Copy all" adds what was fitted, the
// reference fit and every point (V E P at full precision); the two-branch
// view's ⧉ copies both branches and the transition. The status line keeps what it says about the fit; with no
// clipboard it says so instead.
// Needs SciPy in Pyodide from jsdelivr; offline, point CRYSVIZ_PYODIDE_DIR at
// an unpacked Pyodide 0.25.0 (harness.js).
'use strict';
const H = require('../harness');

const A3_GPA_TO_EV = 0.006241509;
const bm3E = (V, E0, V0, K0, K0P) => {
  const eta = (V0 / V) ** (2 / 3);
  return E0 + (9 * V0 * K0 / 16) * A3_GPA_TO_EV * ((eta - 1) ** 3 * K0P + (eta - 1) ** 2 * (6 - 4 * eta));
};
const bm3P = (V, V0, K0, K0P) => {
  const r = V0 / V;
  return 1.5 * K0 * (r ** (7 / 3) - r ** (5 / 3)) * (1 + 0.75 * (K0P - 4) * (r ** (2 / 3) - 1));
};
const VOLUMES = [33, 34.5, 36, 37.5, 39, 40.5, 42, 43.5, 45, 46.5];
const DATA = ['# V E P', ...VOLUMES.map((V, i) => `${V} ${(bm3E(V, -10, 40, 100, 4.5) + (i % 3 - 1) * 2e-4).toFixed(10)} ${(bm3P(V, 40, 100, 4.5) + (i % 2 ? 0.05 : -0.05)).toFixed(10)}`)].join('\n');
const REF = ['# P V err', ...[35, 38, 41, 44].map((V) => `${(bm3P(V, 40, 100, 4.5) + 0.2).toFixed(8)} ${V} 0.3`)].join('\n');
// Two phases (as tests/test_eos_analysis.py): a dense one below 35 Å³, an open one above 38 Å³.
const DENSE = [30, 31, 32, 33, 34, 35];
const OPEN = [38, 39, 40, 41, 42, 43, 44];
const TWO = ['# V E P',
  ...DENSE.map((V) => `${V} ${bm3E(V, -9.6, 34, 160, 4.2).toFixed(10)} ${bm3P(V, 34, 160, 4.2).toFixed(10)}`),
  ...OPEN.map((V) => `${V} ${bm3E(V, -10, 40, 100, 4.5).toFixed(10)} ${bm3P(V, 40, 100, 4.5).toFixed(10)}`)].join('\n');

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  await page.waitForTimeout(600);
  // Capture what goes to the clipboard (headless Chromium has none to read back).
  await page.evaluate(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async (text) => { window.__copied.push(text); } },
    });
  });

  const drop = (id, name, text) => page.evaluate(({ id, name, text }) => {
    const input = document.getElementById(id);
    const dt = new DataTransfer();
    dt.items.add(new File([text], name));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { id, name, text });
  const status = () => page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? '');
  const waitFor = async (fn, timeout = 90000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const v = await page.evaluate(fn);
      if (v || Date.now() > deadline) return v;
      await page.waitForTimeout(300);
    }
  };
  // Click a copy button; resolve to the text it copied and whether it flashed.
  const copy = (selector) => page.evaluate(async (selector) => {
    const btn = document.querySelector(selector);
    if (!btn) return { missing: true };
    const n = window.__copied.length;
    btn.click();
    await new Promise((r) => setTimeout(r, 50));
    return { text: window.__copied.length > n ? window.__copied[window.__copied.length - 1] : null, flashed: btn.classList.contains('eos-copied') };
  }, selector);

  await drop('eosFileInput', 'bm3.dat', DATA);
  await waitFor(() => /^Fit complete/.test(document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? ''));
  const st = await status();
  if (/unavailable offline/.test(st)) {
    H.check('SciPy (Pyodide) loads — offline, set CRYSVIZ_PYODIDE_DIR', false, st);
    await H.finish(browser);
    return;
  }
  const buttons = await page.evaluate(() => ({
    pv: !!document.querySelector('.eos-pv-results .eos-block-head [data-eos-copy="pv"]'),
    ev: !!document.querySelector('.eos-ev-results .eos-block-head [data-eos-copy="ev"]'),
    all: document.getElementById('eosCopyAllBtn')?.textContent ?? null,
  }));
  H.check('a ⧉ beside the P-V Fit and E-V Fit headings, and Copy all beside Create EOS trajectory',
    buttons.pv && buttons.ev && buttons.all === 'Copy all', JSON.stringify(buttons));

  // A copied table's rows (no comment lines), split on whitespace; a table
  // cell "40.001884 ± 0.010425 Å³" as [value, error] rounded to `d` decimals.
  const cells = (text) => (text ?? '').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.trim().split(/\s+/));
  const rounded = (cell, d) => cell.split('±').map((x) => parseFloat(x).toFixed(d));
  const table = await page.evaluate(() => Object.fromEntries(
    ['pv-V0', 'pv-K0', 'pv-K0Prime', 'pv-rms', 'pv-maxres', 'ev-E0', 'ev-V0', 'ev-K0', 'ev-K0Prime', 'ev-rms', 'ev-maxres']
      .map((k) => [k, document.getElementById(`eos-${k}`)?.textContent ?? ''])));
  const pv = await copy('[data-eos-copy="pv"]');
  H.check('P-V ⧉ copies the fit as a table: the window\'s values to 0.01 Å³, 0.01 GPa, 0.01 in K₀′; flashes',
    pv.flashed && /^# P-V fit: Birch–Murnaghan \(3rd order\), 10 points\n# parameter +value +error +unit\n/.test(pv.text ?? '')
      && JSON.stringify(cells(pv.text)) === JSON.stringify([
        ['V₀', ...rounded(table['pv-V0'], 2), 'Å³'], ['K₀', ...rounded(table['pv-K0'], 2), 'GPa'],
        ['K₀′', ...rounded(table['pv-K0Prime'], 2), '-'],
        ['RMS', rounded(table['pv-rms'], 2)[0], '-', 'GPa'], ['max_residual', rounded(table['pv-maxres'], 2)[0], '-', 'GPa'],
      ]), JSON.stringify(pv));
  const ev = await copy('[data-eos-copy="ev"]');
  H.check('E-V ⧉ copies E₀ (0.1 meV), V₀, K₀, K₀′ and the residuals in eV',
    ev.flashed && /^# E-V fit: Birch–Murnaghan \(3rd order\), 10 points\n/.test(ev.text ?? '')
      && JSON.stringify(cells(ev.text)) === JSON.stringify([
        ['E₀', ...rounded(table['ev-E0'], 4), 'eV'], ['V₀', ...rounded(table['ev-V0'], 2), 'Å³'],
        ['K₀', ...rounded(table['ev-K0'], 2), 'GPa'], ['K₀′', ...rounded(table['ev-K0Prime'], 2), '-'],
        ['RMS', rounded(table['ev-rms'], 4)[0], '-', 'eV'], ['max_residual', rounded(table['ev-maxres'], 4)[0], '-', 'eV'],
      ]), JSON.stringify(ev));
  H.check('the status line still says what it said about the fit', (await status()) === st, await status());

  await page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-collapsible:last-of-type')?.setAttribute('open', ''));
  await drop('eosRefFileInput', 'ref.dat', REF);
  await waitFor(() => /Reference data loaded/.test(document.querySelector('#cvPanelBody-eos .eos-status')?.textContent ?? ''));
  const all = await copy('#eosCopyAllBtn');
  const lines = (all.text ?? '').split('\n');
  const headIdx = lines.findIndex((l) => /^# +V\(Å³\) +E\(eV\) +P\(GPa\)$/.test(l));
  const rows = headIdx >= 0 ? lines.slice(headIdx + 1).filter(Boolean).map((l) => l.trim().split(/\s+/).map(Number)) : [];
  H.check('Copy all: the form, what was fitted, both fits, the reference fit',
    all.flashed && lines[0] === '# EOS fit: Birch–Murnaghan (3rd order)' && /^# .*bm3\.dat/.test(lines[1])
      && all.text.includes(`${pv.text}\n\n${ev.text}`) && /\n# Reference P-V fit \(ref\.dat\): Birch–Murnaghan \(3rd order\), 4 points\n# parameter.*\nV₀ +\d/.test(all.text),
    all.text);
  H.check('Copy all ends with every point, V E P space-separated at full precision in volume order',
    rows.length === VOLUMES.length && rows.every((r, i) => r.length === 3 && Math.abs(r[0] - VOLUMES[i]) < 1e-9)
      && Math.abs(rows[0][2] - (bm3P(33, 40, 100, 4.5) - 0.05)) < 1e-5, JSON.stringify(rows.slice(0, 2)));

  // A jump: Fit two branches, then its ⧉.
  await drop('eosFileInput', 'two.dat', TWO);
  const found = await waitFor(() => !!document.getElementById('eosFitBranchesBtn'), 120000);
  H.check('two phases: the checks offer Fit two branches', !!found);
  await page.click('#eosFitBranchesBtn');
  await waitFor(() => !!document.querySelector('.eos-checks [data-eos-copy="branches"]'), 20000);
  const head = await page.evaluate(() => document.querySelector('.eos-checks .eos-block-head h4')?.textContent ?? '');
  const br = await copy('.eos-checks [data-eos-copy="branches"]');
  H.check('the two-branch table has a "Two branches" heading whose ⧉ copies both fits and the transition',
    head === 'Two branches' && br.flashed && /^# Low-volume branch \(E-V fit, 6 points\)\n# parameter.*\nE₀ +-9\.6000 /.test(br.text ?? '')
      && /\n# High-volume branch \(E-V fit, 7 points\)\n/.test(br.text) && /\n# Transition \(where the enthalpies cross\)\n/.test(br.text)
      && /\nP_transition +\d+\.\d\d +- +GPa\nΔV +\d+\.\d\d +- +Å³$/.test(br.text),
    JSON.stringify(br));
  const all2 = await copy('#eosCopyAllBtn');
  H.check('Copy all carries the two branches too', (all2.text ?? '').includes(br.text), all2.text);

  // No clipboard: say so, copy nothing.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
  await page.click('[data-eos-copy="pv"]');
  H.check('without a clipboard the status line says so', /Clipboard is not available/.test(await status()), await status());

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
