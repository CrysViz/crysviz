// EOS Fitting's "Equation of state" select (eos/eosMath.js EOS_FORMS,
// eos/eosFit.js): Birch–Murnaghan 3rd order (default), 2nd order (K0' held
// at 4) and Vinet, on a data file of exact Vinet numbers (V0 = 40 Å³,
// K0 = 100 GPa, K0' = 4.5, E0 = -10 eV):
//   - the default BM3 fit is close but not exact on Vinet data
//   - switching to Vinet refits the data shown and lands on the truth, in
//     both fits; the result headings and the plot boxes name the form
//   - BM2 shows K0' as "4 (fixed)" in both tables and plots, with V0 and K0
//     still fitted
//   - loaded reference data are refitted in the chosen form
//   - the choice survives a rebuild of the window
//   - run_eos refuses an unknown eos before starting anything
// Needs SciPy in Pyodide from jsdelivr; offline, point CRYSVIZ_PYODIDE_DIR at
// an unpacked Pyodide 0.25.0 (harness.js).
'use strict';
const H = require('../harness');

const V0 = 40;
const K0 = 100;
const K0P = 4.5;
const E0 = -10;
const A3_GPA_TO_EV = 0.006241509;
const vinetE = (V) => {
  const x = Math.cbrt(V / V0);
  return E0 + (2 * K0 * V0 / (K0P - 1) ** 2) * A3_GPA_TO_EV * (2 - (5 + 3 * K0P * (x - 1) - 3 * x) * Math.exp(-1.5 * (K0P - 1) * (x - 1)));
};
const vinetP = (V) => {
  const x = Math.cbrt(V / V0);
  return 3 * K0 * ((1 - x) / (x * x)) * Math.exp(1.5 * (K0P - 1) * (1 - x));
};
const VOLUMES = [33, 34.5, 36, 37.5, 39, 40.5, 42, 43.5, 45, 46.5];
const DATA = ['# V E P', ...VOLUMES.map((V) => `${V} ${vinetE(V).toFixed(10)} ${vinetP(V).toFixed(10)}`)].join('\n');
// Reference P-V data with 0.1 GPa errors, also on the Vinet curve.
const REF = ['# P V err', ...[35, 38, 41, 44].map((V) => `${vinetP(V).toFixed(8)} ${V} 0.1`)].join('\n');

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  await page.waitForTimeout(600);

  const drop = (id, name, text) => page.evaluate(({ id, name, text }) => {
    const input = document.getElementById(id);
    const dt = new DataTransfer();
    dt.items.add(new File([text], name));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  }, { id, name, text });

  const read = () => page.evaluate(async () => {
    const { getEOSForm } = await import('./ui/EOSPanel.js');
    const body = document.getElementById('cvPanelBody-eos');
    const num = (id) => parseFloat(document.getElementById(id)?.textContent ?? '');
    const txt = (id) => document.getElementById(id)?.textContent ?? '';
    const anno = (id) => document.getElementById(id)?.layout?.annotations?.[0]?.text ?? '';
    return {
      form: getEOSForm(),
      select: body.querySelector('#eosForm')?.value ?? null,
      options: [...body.querySelectorAll('#eosForm option')].map((o) => `${o.value}:${o.textContent}`),
      status: body.querySelector('.eos-status').textContent,
      pvTitle: txt('eos-pv-title'), evTitle: txt('eos-ev-title'),
      pv: { V0: num('eos-pv-V0'), K0: num('eos-pv-K0'), K0P: num('eos-pv-K0Prime'), K0PText: txt('eos-pv-K0Prime') },
      ev: { V0: num('eos-ev-V0'), K0: num('eos-ev-K0'), K0P: num('eos-ev-K0Prime'), E0: num('eos-ev-E0'), K0PText: txt('eos-ev-K0Prime') },
      evAnno: anno('ev-plot'), pvAnno: anno('pv-plot'),
      refName: (document.getElementById('pv-plot')?.data ?? []).some((t) => t.name === 'Reference Fit'),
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
  const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  const exact = (r) => near(r.V0, V0, 1e-3) && near(r.K0, K0, 1e-2) && near(r.K0P, K0P, 1e-3);

  const start = await read();
  H.check('the select offers the three forms and starts on Birch–Murnaghan 3rd order',
    start.form === 'bm3' && start.select === 'bm3' && JSON.stringify(start.options)
      === JSON.stringify(['bm3:Birch–Murnaghan (3rd order)', 'bm2:Birch–Murnaghan (2nd order)', 'vinet:Vinet']), JSON.stringify(start));

  await drop('eosFileInput', 'vinet.dat', DATA);
  const bm3 = await settled((r) => /Birch–Murnaghan \(3rd order\)/.test(r.evTitle) && Number.isFinite(r.ev.V0));
  if (/unavailable offline/.test(bm3.status)) {
    H.check('SciPy (Pyodide) loads — offline, set CRYSVIZ_PYODIDE_DIR', false, bm3.status);
    await H.finish(browser);
    return;
  }
  H.check('BM3 on Vinet data: close to the truth, not on it',
    near(bm3.ev.V0, V0, 0.2) && near(bm3.ev.K0, K0, 5) && !exact(bm3.ev)
      && bm3.pvTitle === 'P-V Fit (Birch–Murnaghan (3rd order))', JSON.stringify(bm3));

  await H.setSelect(page, 'eosForm', 'vinet');
  const vinet = await settled((r) => /Vinet/.test(r.evTitle) && /Vinet/.test(r.pvTitle));
  H.check('switching to Vinet refits the data shown: both fits land on V0, K0, K0\'',
    vinet.form === 'vinet' && exact(vinet.ev) && exact(vinet.pv) && near(vinet.ev.E0, E0, 1e-5), JSON.stringify(vinet));
  H.check('the plot boxes name the form', /^Vinet<br>V₀ = 40\.00/.test(vinet.evAnno) && /^Vinet<br>/.test(vinet.pvAnno),
    JSON.stringify([vinet.evAnno, vinet.pvAnno]));

  await H.setSelect(page, 'eosForm', 'bm2');
  const bm2 = await settled((r) => /2nd order/.test(r.evTitle) && /2nd order/.test(r.pvTitle));
  H.check('BM2: K0\' is "4 (fixed)" in both tables, V0 and K0 still fitted',
    bm2.ev.K0PText === '4 (fixed)' && bm2.pv.K0PText === '4 (fixed)' && near(bm2.ev.V0, V0, 0.5) && near(bm2.ev.K0, K0, 15)
      && !near(bm2.ev.K0, K0, 1e-3), JSON.stringify(bm2));
  H.check('BM2: the plot boxes say K₀′ = 4 (fixed)', /^BM2<br>.*K₀′ = 4 \(fixed\)$/.test(bm2.evAnno) && /K₀′ = 4 \(fixed\)$/.test(bm2.pvAnno),
    JSON.stringify([bm2.evAnno, bm2.pvAnno]));

  // Reference data are refitted in the form chosen.
  await H.setSelect(page, 'eosForm', 'vinet');
  await settled((r) => /Vinet/.test(r.evTitle));
  await page.evaluate(() => document.querySelector('#cvPanelBody-eos .eos-collapsible:last-of-type')?.setAttribute('open', ''));
  await drop('eosRefFileInput', 'ref.dat', REF);
  await settled((r) => r.refName && /Reference data loaded/.test(r.status));
  const refForm = async () => page.evaluate(async () => {
    const pv = document.getElementById('pv-plot');
    return (pv?.data ?? []).find((t) => t.name === 'Reference Fit') ?? null;
  });
  const refVinet = await refForm();
  // The reference points lie on the Vinet curve: its fitted reference curve
  // through them must match the main Vinet curve at 38 Å³.
  const curveAt = (trace, V) => {
    if (!trace) return NaN;
    let best = 0;
    for (let i = 0; i < trace.x.length; i++) if (Math.abs(trace.x[i] - V) < Math.abs(trace.x[best] - V)) best = i;
    return trace.y[best];
  };
  H.check('reference data are fitted in Vinet: the reference curve lies on the Vinet truth',
    near(curveAt(refVinet, 38), vinetP(38), 0.05), String(curveAt(refVinet, 38)));
  await H.setSelect(page, 'eosForm', 'bm2');
  await settled((r) => /2nd order/.test(r.evTitle));
  await page.waitForTimeout(1500);
  const refInBm2 = await page.evaluate(async () => {
    // The panel's module state: the reference fit carries its form.
    const pv = document.getElementById('pv-plot');
    return { hasRef: (pv?.data ?? []).some((t) => t.name === 'Reference Fit') };
  });
  const formOfRef = await page.evaluate(async () => {
    const m = await import('./ui/EOSPanel.js');
    return m.getEOSForm();
  });
  H.check('switching the form refits the reference too (curve still drawn, form followed)',
    refInBm2.hasRef && formOfRef === 'bm2' && Math.abs(curveAt(await refForm(), 38) - curveAt(refVinet, 38)) > 1e-4,
    JSON.stringify({ refInBm2, formOfRef }));

  // The choice survives a rebuild (a structure switch rebuilds the window).
  await page.evaluate(async () => {
    const { getPanel } = await import('./ui/panels/PanelManager.js');
    const p = getPanel('eos');
    p.collapse(); p.expand();
  });
  await page.waitForTimeout(800);
  const rebuilt = await read();
  H.check('after a rebuild the select still shows BM2, with the BM2 results',
    rebuilt.select === 'bm2' && rebuilt.ev.K0PText === '4 (fixed)', JSON.stringify(rebuilt));

  const bad = await page.evaluate(async () => {
    const r = await window.crysvizHost.dispatch({ command: 'run_eos', args: { eos: 'murnaghan', volumeRangePct: 3 } });
    return { ok: r.ok, code: r.error?.code, message: r.error?.message };
  });
  H.check('run_eos refuses an unknown eos with INVALID_ARGS naming the forms',
    bad.ok === false && bad.code === 'INVALID_ARGS' && /bm3, bm2, vinet/.test(bad.message), JSON.stringify(bad));

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
