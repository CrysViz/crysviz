// EOS window, data and reference files (eos/eosMath.js detectColumns,
// parseReferenceData; ui/EOSPanel.js): every way of writing the same BM3
// table with a header gives the same fit — names with units and digits,
// comment headers, .csv, tabs, CRLF, an E-V-only file; a file without a
// header, or whose header does not name its columns, is not fitted but
// answered with a notice asking for one (columns are never guessed from
// their values); and a reference file of two columns (no errors) or a .csv
// draws its points and fit, while one with no rows says so instead of
// drawing a flat line.
'use strict';
const H = require('../harness');
const L = require('../eosHelpers');

const VOL = [34, 36, 38, 40, 42, 44, 46];
const value = (V, c) => (c === 'V' ? V : c === 'E' ? L.bmE(V) : L.bmP(V)).toFixed(6);
const table = (cols, header, sep = ' ', eol = '\n') =>
  [...(header === null ? [] : [header]), ...VOL.map((V) => cols.map((c) => value(V, c)).join(sep))].join(eol) + eol;
// The notice a data file without named columns brings up (ui/ConfirmModal.js).
const notice = (page) => page.evaluate(() => {
  const modal = document.getElementById('confirmModal');
  return modal && !modal.hidden ? {
    title: document.getElementById('confirmModalTitle')?.textContent,
    message: document.getElementById('confirmModalMessage')?.textContent,
  } : null;
});
const dismiss = (page) => page.evaluate(() => document.getElementById('confirmModalOk')?.click());

(async () => {
  const { browser, page, errors } = await H.launchApp();
  const h = L.helpers(page);
  await h.openEOS();
  await page.waitForTimeout(600);

  const both = [
    ['# V E P', table(['V', 'E', 'P'], '# V E P')],
    ['Volume(A^3) Energy(eV) Pressure(GPa)', table(['V', 'E', 'P'], 'Volume(A^3) Energy(eV) Pressure(GPa)')],
    ['# Volume[A3] Energy[eV] Pressure[GPa]', table(['V', 'E', 'P'], '# Volume[A3] Energy[eV] Pressure[GPa]')],
    ['V [A^3]  E [eV]  P [GPa]', table(['V', 'E', 'P'], 'V [A^3]  E [eV]  P [GPa]')],
    ['P(GPa) V(A3) E(eV)', table(['P', 'V', 'E'], 'P(GPa) V(A3) E(eV)')],
    ['.csv', table(['V', 'E', 'P'], 'V,E,P', ',')],
    ['CRLF', table(['V', 'E', 'P'], '# V E P', ' ', '\r\n')],
    ['tabs', table(['V', 'E', 'P'], 'V\tE\tP', '\t')],
  ];
  for (const [label, text] of both) {
    await h.dataFile(text, 'data.dat');
    await page.waitForTimeout(300);
    const r = await h.settled((s) => /^Fit complete/.test(s.status ?? ''), 30000);
    const ok = r.evShown && r.pvShown && r.ev.n === 7 && L.near(r.ev.V0, 40, 1e-3) && L.near(r.ev.K0, 100, 0.05)
      && r.pv.n === 7 && L.near(r.pv.V0, 40, 1e-3);
    H.check(`data file "${label}": both fits give V0 = 40, K0 = 100`, ok,
      JSON.stringify({ status: r.status, info: r.info, ev: r.ev, pv: r.pv }));
  }

  // No header: a notice, no fit; the fit shown stays and says so.
  await h.dataFile(table(['V', 'E', 'P'], null), 'bare.dat');
  await page.waitForTimeout(600);
  let n = await notice(page);
  let r = await h.read();
  H.check('a file without a header: a notice asks for one ("# V E P"), nothing is fitted, the previous fit stays',
    n?.title === 'No column header found' && /# V E P/.test(n?.message ?? '') && /bare\.dat: no column header — not fitted\. The fit shown is still of the previous data/.test(r.status ?? ''),
    JSON.stringify({ n, status: r.status }));
  await dismiss(page);
  await page.waitForTimeout(300);
  H.check('...and OK closes the notice', (await notice(page)) === null);
  await h.dataFile(table(['V', 'E', 'P'], 'a b c'), 'names.dat');
  await page.waitForTimeout(600);
  n = await notice(page);
  H.check('a header that names no volume column: a notice too', n?.title === 'Columns not named' && /no volume/.test(n?.message ?? ''), JSON.stringify(n));
  await dismiss(page);
  await page.waitForTimeout(300);

  await h.dataFile(table(['V', 'E'], 'V E'), 'ev.dat');
  await page.waitForTimeout(300);
  r = await h.settled((s) => /^Fit complete/.test(s.status ?? ''), 30000);
  H.check('an E-V file: the E-V fit, no P-V fit, and the window says E-V only',
    r.evShown && !r.pvShown && L.near(r.ev.V0, 40, 1e-3) && /E-V only/.test(r.info ?? ''), JSON.stringify({ info: r.info, ev: r.ev, pvShown: r.pvShown }));

  await h.dataFile('V E P X\n40 -10.1 5\n42 -10.3 1\n', 'short.dat');
  await page.waitForTimeout(600);
  r = await h.read();
  H.check('a file that cannot be read (rows shorter than its header): an error naming the file, the previous fit kept and said so',
    /short\.dat could not be read/.test(r.status ?? '') && /still of the previous data/.test(r.status ?? '') && (await notice(page)) === null, r.status);

  // Reference files over a fit of the table.
  await h.dataFile(table(['V', 'E', 'P'], '# V E P'), 'main.dat');
  await h.settled((s) => /^Fit complete/.test(s.status ?? ''), 30000);
  const refs = [
    ['P V err', ['P V err', ...VOL.map((V) => `${L.bmP(V).toFixed(4)} ${V} 0.1`)].join('\n')],
    ['P V (no errors)', ['P V', ...VOL.map((V) => `${L.bmP(V).toFixed(4)} ${V}`)].join('\n')],
    ['P,V,err (.csv)', ['P,V,err', ...VOL.map((V) => `${L.bmP(V).toFixed(4)},${V},0.1`)].join('\n')],
  ];
  for (const [label, text] of refs) {
    await h.dataFile(text, 'ref.dat', 'eosRefFileInput');
    await page.waitForTimeout(1500);
    const s = await h.settled((x) => /^Reference data loaded/.test(x.status ?? ''), 30000);
    const pts = s.pvTraces.find((t) => t.name === 'Reference');
    const fit = s.pvTraces.find((t) => t.name === 'Reference Fit');
    H.check(`reference "${label}": its 7 points and its fit drawn`, pts?.n === 7 && !!fit && /7 points/.test(s.status),
      JSON.stringify({ status: s.status, traces: s.pvTraces }));
  }
  await h.dataFile('# P V\n# nothing here\n', 'empty_ref.dat', 'eosRefFileInput');
  await page.waitForTimeout(800);
  r = await h.read();
  H.check('a reference file without rows: an error, and the reference shown before stays',
    /Error loading reference: no rows/.test(r.status ?? '') && r.pvTraces.some((t) => t.name === 'Reference' && t.n === 7), JSON.stringify({ status: r.status }));

  H.check('no page errors', errors.filter((e) => !/No data rows|no rows|could not be read/.test(e)).length === 0, errors.slice(0, 4).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
