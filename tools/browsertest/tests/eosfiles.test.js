// EOS window, data and reference files (eos/eosMath.js detectColumns,
// parseReferenceData; ui/EOSPanel.js): every way of writing the same BM3
// table gives the same fit — headers with units and digits, comment
// headers, no header (columns told by their values, energies not taken for
// pressures), .csv, tabs, CRLF, an E-V-only file — and a reference file of
// two columns (no errors) or a .csv draws its points and fit, while one
// with no rows says so instead of drawing a flat line.
'use strict';
const H = require('../harness');
const L = require('../eosHelpers');

const VOL = [34, 36, 38, 40, 42, 44, 46];
const value = (V, c) => (c === 'V' ? V : c === 'E' ? L.bmE(V) : L.bmP(V)).toFixed(6);
const table = (cols, header, sep = ' ', eol = '\n') =>
  [...(header === null ? [] : [header]), ...VOL.map((V) => cols.map((c) => value(V, c)).join(sep))].join(eol) + eol;
// Compression only: every pressure positive (two all-positive columns).
const SQUEEZED = [30, 31, 32, 33, 34, 35, 36];
const squeezed = SQUEEZED.map((V) => `${V} ${L.bmE(V).toFixed(6)} ${L.bmP(V).toFixed(6)}`).join('\n');

(async () => {
  const { browser, page, errors } = await H.launchApp();
  const h = L.helpers(page);
  await h.openEOS();
  await page.waitForTimeout(600);

  const both = [
    ['# V E P', table(['V', 'E', 'P'], '# V E P')],
    ['no header', table(['V', 'E', 'P'], null)],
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

  await h.dataFile(squeezed, 'squeezed.dat');
  await page.waitForTimeout(300);
  let r = await h.settled((s) => /^Fit complete/.test(s.status ?? ''), 30000);
  H.check('no header, every pressure positive: volume, energy and pressure columns still told apart',
    /Volume: 1, Energy: 2, Pressure: 3/.test(r.info ?? '') && L.near(r.pv.V0, 40, 0.01), JSON.stringify({ info: r.info, pv: r.pv }));

  await h.dataFile(table(['V', 'E'], 'V E'), 'ev.dat');
  await page.waitForTimeout(300);
  r = await h.settled((s) => /^Fit complete/.test(s.status ?? ''), 30000);
  H.check('an E-V file: the E-V fit, no P-V fit, and the window says E-V only',
    r.evShown && !r.pvShown && L.near(r.ev.V0, 40, 1e-3) && /E-V only/.test(r.info ?? ''), JSON.stringify({ info: r.info, ev: r.ev, pvShown: r.pvShown }));

  await h.dataFile('40\n42\n44\n', 'one.dat');
  await page.waitForTimeout(600);
  r = await h.read();
  H.check('a file whose columns cannot be told apart: an error naming the file, the previous fit kept and said so',
    /one\.dat could not be read/.test(r.status ?? '') && /still of the previous data/.test(r.status ?? ''), r.status);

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

  H.check('no page errors', errors.filter((e) => !/could not be read|Could not tell|no rows/.test(e)).length === 0, errors.slice(0, 4).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
