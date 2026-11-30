// Font size of the Plotly charts (ui/plotFontScale.js): every plot card has a
// font-size slider in its button row, before the light/dark button, and each
// slider sets the size of its own chart only, remembered across a reload.
//
// Real Plotly is needed (layout fonts, Plotly.react): the test is skipped
// when Plotly cannot load (offline, no CDN).
//   - scaleLayoutFonts: every *font size (axis titles, ticks, legend,
//     annotations) times the scale, axes get automargin, base font set
//   - Coordination Number histogram: the slider is there, before the
//     light/dark button; 2.0 doubles the chart's fonts; the pref holds it
//   - each chart its own: the Bond Length histogram's All Pairs card keeps
//     100 % while the coordination chart is at 200 %
//   - Lattice plots (a/b/c card), EOS plots (both cards), the Trajectory
//     plot and the Phonon band plot all get a slider and follow it
//   - a redraw by the module (light/dark toggle) keeps the size
//   - double-click resets to 100 %; the slider snaps to 0.6–2.5 in 0.1 steps
//   - after a reload the coordination chart opens at 200 % again
'use strict';
const H = require('../harness');
const fs = require('fs');
const path = require('path');

// The phonon test's band.yaml (1 Ar atom, 12 q-points).
const phononSrc = fs.readFileSync(path.join(__dirname, 'phonon.test.js'), 'utf8');
const BAND_YAML = phononSrc.match(/const BAND_YAML = String\.raw`([\s\S]*?)`;/)[1];

// A 3-step OUTCAR trajectory (lattice test's format): a trajectory for the
// Lattice plots and the Trajectory plot.
const STEP = (a, toten, pkb) => [
  '  direct lattice vectors                 reciprocal lattice vectors',
  ...[[a, 0, 0], [0, a, 0], [0, 0, a]].map((row) => `     ${row.map((v) => v.toFixed(9)).join('  ')}     0.250000000  0.000000000  0.000000000`),
  '',
  ' POSITION                                       TOTAL-FORCE (eV/Angst)',
  ' -----------------------------------------------------------------------------------',
  '      0.00000      0.00000      0.00000         0.000000      0.000000      0.000000',
  `      ${(a / 2).toFixed(5)}      0.00000      0.00000         0.010000      0.000000      0.000000`,
  ' -----------------------------------------------------------------------------------',
  '    total drift:                                0.000000      0.000000      0.000000',
  '',
  `  in kB      ${pkb.toFixed(2)}     ${pkb.toFixed(2)}     ${pkb.toFixed(2)}      0.00      0.00      0.00`,
  '',
  '  FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
  '  ---------------------------------------------------',
  `  free  energy   TOTEN  =      ${toten.toFixed(8)} eV`,
  '',
];
const OUTCAR = [
  ' vasp.6.4.2 20Jul23 complex', ' POTCAR:    PAW_PBE Na_pv 19Sep2006', ' POTCAR:    PAW_PBE Cl 06Sep2000',
  '   ions per type =               1   1', '',
  ...[[3.30, -9.9, 30], [3.42, -10.0, 0], [3.55, -9.92, -20], [3.65, -9.8, -35]].flatMap(([a, e, p]) => STEP(a, e, p)),
].join('\n');

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);

  // ---- 1. the pure scaler -----------------------------------------------------
  const pure = await page.evaluate(async () => {
    const { scaleLayoutFonts, setPlotFontScale, getPlotFontScale } = await import('./ui/plotFontScale.js');
    const layout = {
      font: { color: '#fff', size: 11 },
      xaxis: { title: { text: 'V', font: { size: 12 } }, tickfont: { size: 10 } },
      yaxis2: { tickfont: { size: 9 } },
      legend: { font: { size: 10 }, grouptitlefont: { size: 8 } },
      annotations: [{ text: 'a', font: { size: 10 } }],
      margin: { l: 50 },
    };
    const s = scaleLayoutFonts(layout, 2);
    const noBase = scaleLayoutFonts({ xaxis: {} }, 1.5);
    const snap = [setPlotFontScale('__t', 0.123), setPlotFontScale('__t', 9), setPlotFontScale('__t', 1.26)];
    setPlotFontScale('__t', 1);
    return {
      sizes: [s.font.size, s.xaxis.title.font.size, s.xaxis.tickfont.size, s.yaxis2.tickfont.size, s.legend.font.size,
        s.legend.grouptitlefont.size, s.annotations[0].font.size],
      color: s.font.color, margin: s.margin.l, auto: [s.xaxis.automargin, s.yaxis2.automargin],
      untouched: layout.xaxis.tickfont.size, same: scaleLayoutFonts(layout, 1) === layout,
      noBase: noBase.font.size, snap, gone: getPlotFontScale('__t'),
    };
  });
  H.check('scaleLayoutFonts doubles every font size, keeps colours and margins, sets automargin',
    JSON.stringify(pure.sizes) === '[22,24,20,18,20,16,20]' && pure.color === '#fff' && pure.margin === 50
      && pure.auto.every(Boolean) && pure.untouched === 10 && pure.same, JSON.stringify(pure));
  H.check('a layout without a base size gets Plotly\'s 12 scaled', pure.noBase === 18, String(pure.noBase));
  H.check('the scale snaps to the slider: 0.6 to 2.5 in 0.1 steps; the default leaves no entry',
    JSON.stringify(pure.snap) === '[0.6,2.5,1.3]' && pure.gone === 1, JSON.stringify(pure.snap));

  const plotlyOk = await page.evaluate(async () => {
    try { await (await import('./utils/plotlyLoader.js')).loadPlotly(); return true; } catch { return false; }
  });
  if (!plotlyOk) {
    H.check('Plotly loads (offline: no charts to test)', false);
    await H.finish(browser);
    return;
  }

  /** The slider of a chart and the chart's x-axis tick font size. */
  const chart = (plotId) => page.evaluate((plotId) => {
    const el = document.getElementById(plotId);
    const card = el?.closest('.split-item, .trajPlot');
    const input = card?.querySelector(`input[data-plot-font-scale="${plotId}"]`);
    const label = input?.closest('.plot-font-scale');
    const next = label?.nextElementSibling;
    const L = el?.layout;
    return {
      drawn: !!(el && el.data),
      slider: input ? Number(input.value) : null,
      title: label?.title ?? '',
      beforeTheme: !!next && (next.matches('[data-split-action="theme"]') || next.matches('.trajPlotThemeBtn')),
      tick: L?.xaxis?.tickfont?.size ?? null,
      base: L?.font?.size ?? null,
    };
  }, plotId);
  const slide = (plotId, value) => page.evaluate(({ plotId, value }) => {
    const input = document.querySelector(`input[data-plot-font-scale="${plotId}"]`);
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, { plotId, value });
  const until = async (fn, arg, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await fn(arg);
      if (last.ok || Date.now() > deadline) return last;
      await page.waitForTimeout(250);
    }
  };
  const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-6;

  // ---- 2. coordination histogram: slider, scaling, pref -------------------------
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanel('bonds').expand());
  await page.waitForTimeout(300);
  await H.clickById(page, 'openCoordinationHistogram');
  const coord0 = await until(async () => ({ ...(await chart('coordinationHistogramPlot')), ok: (await chart('coordinationHistogramPlot')).drawn }));
  H.check('Coordination histogram: a slider at 100 % right before its light/dark button',
    coord0.drawn && coord0.slider === 1 && coord0.beforeTheme && /100 %/.test(coord0.title), JSON.stringify(coord0));
  await slide('coordinationHistogramPlot', 2);
  const coord2 = await until(async () => { const c = await chart('coordinationHistogramPlot'); return { ...c, ok: near(c.tick, 2 * coord0.tick) }; });
  const pref = await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanelPref('plotFontScales'));
  H.check('slider at 2.0 doubles the chart\'s fonts and says 200 %',
    near(coord2.tick, 2 * coord0.tick) && near(coord2.base, 2 * coord0.base) && /200 %/.test(coord2.title), JSON.stringify([coord0, coord2]));
  H.check('the size is remembered per plot id', pref?.coordinationHistogramPlot === 2 && Object.keys(pref).length === 1, JSON.stringify(pref));

  // ---- 3. each chart its own -------------------------------------------------------
  await H.clickById(page, 'openBondLengthHistogram');
  await page.waitForTimeout(600);
  await page.evaluate(() => document.getElementById('blh-card__All_Pairs')?.querySelector('.blh-collapse-toggle')?.click());
  const blh = await until(async () => { const c = await chart('bondLengthHistogramPlot__All_Pairs'); return { ...c, ok: c.drawn && c.slider !== null }; });
  H.check('Bond Length histogram card: its own slider at 100 %, unaffected by the coordination chart',
    blh.slider === 1 && blh.beforeTheme && Number.isFinite(blh.tick), JSON.stringify(blh));

  // ---- 4. the module's own redraw keeps the size ---------------------------------
  await page.evaluate(() => document.getElementById('coordinationHistogramPlot').closest('.split-item').querySelector('[data-split-action="theme"]').click());
  await page.waitForTimeout(1200);
  const themed = await chart('coordinationHistogramPlot');
  H.check('a light/dark redraw keeps the 200 % fonts', near(themed.tick, coord2.tick), JSON.stringify(themed));

  // ---- 5. lattice plots, trajectory plot -------------------------------------------
  await page.evaluate(async ({ text }) => (await import('./core/crystal-viewer.js')).loadStructure(text, 'OUTCAR_fs'), { text: OUTCAR });
  await page.waitForTimeout(1200);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('latticeAnalysis'));
  await page.waitForTimeout(600);
  await H.clickById(page, 'laShowPlotsBtn');
  const lat0 = await until(async () => { const c = await chart('lattice-abc-plot'); return { ...c, ok: c.drawn && c.slider !== null }; });
  await slide('lattice-abc-plot', 1.5);
  const lat1 = await until(async () => { const c = await chart('lattice-abc-plot'); return { ...c, ok: near(c.tick, 1.5 * lat0.tick) }; });
  const latOther = await chart('lattice-angles-plot');
  H.check('Lattice a/b/c card: slider before light/dark, 1.5 scales its fonts; the angles card stays at 100 %',
    lat0.beforeTheme && near(lat1.tick, 1.5 * lat0.tick) && latOther.slider === 1, JSON.stringify({ lat0, lat1, latOther }));

  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('trajectory'));
  const traj0 = await until(async () => { const c = await chart('trajectoryPlotChart'); return { ...c, ok: c.drawn && c.slider !== null }; }, null, 20000);
  await slide('trajectoryPlotChart', 1.8);
  const traj1 = await until(async () => { const c = await chart('trajectoryPlotChart'); return { ...c, ok: near(c.base, 1.8 * traj0.base) }; });
  H.check('Trajectory plot: a slider before its light/dark button, 1.8 scales its fonts',
    traj0.beforeTheme && near(traj1.base, 1.8 * traj0.base), JSON.stringify({ traj0, traj1 }));

  // ---- 6. EOS plots --------------------------------------------------------------
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('eos'));
  await page.waitForTimeout(500);
  // Draw the EOS charts straight from the plot module (no SciPy needed).
  await page.evaluate(async () => {
    const { openPanel } = await import('./ui/panels/PanelManager.js');
    openPanel('eosPlots');
    await new Promise((r) => setTimeout(r, 400));
    const P = await import('./eos/eosPlots.js');
    const volumes = [36, 38, 40, 42, 44];
    await P.plotEV('ev-plot', { volumes, energies: [-9.9, -9.97, -10, -9.98, -9.93], evParams: [-10, 40, 100, 4.5] });
    await P.plotPV('pv-plot', { volumes, pressures: [12, 5, 0, -4, -7], pvParams: [40, 100, 4.5], evParams: [-10, 40, 100, 4.5], showErrorPlots: false });
  });
  const ev0 = await chart('ev-plot');
  const pv0 = await chart('pv-plot');
  await slide('pv-plot', 1.4);
  const pv1 = await until(async () => { const c = await chart('pv-plot'); return { ...c, ok: near(c.tick, 1.4 * pv0.tick) }; });
  const ev1 = await chart('ev-plot');
  H.check('EOS plots: both cards have a slider before light/dark; P vs V at 1.4, E vs V untouched',
    ev0.beforeTheme && pv0.beforeTheme && near(pv1.tick, 1.4 * pv0.tick) && near(ev1.tick, ev0.tick), JSON.stringify({ ev0, pv0, pv1, ev1 }));
  const pvAnno = await page.evaluate(() => document.getElementById('pv-plot').layout.annotations[0].font.size);
  H.check('the parameter box grows too (10 px annotation × 1.4)', near(pvAnno, 14), String(pvAnno));

  // ---- 7. phonon band plot ---------------------------------------------------------
  await page.evaluate(async ({ band }) => {
    const S = await import('./phonon/phononSession.js');
    S.setLengthUnit('angstrom');
    await (await import('./core/crystal-viewer.js')).loadStructure(band, 'band.yaml');
  }, { band: BAND_YAML });
  const ph0 = await until(async () => { const c = await chart('phonon-band-plot'); return { ...c, ok: c.drawn && c.slider !== null }; }, null, 20000);
  await slide('phonon-band-plot', 1.6);
  const ph1 = await until(async () => { const c = await chart('phonon-band-plot'); return { ...c, ok: near(c.base, 1.6 * ph0.base) }; });
  H.check('Phonon band plot: a slider before light/dark, 1.6 scales its fonts',
    ph0.beforeTheme && near(ph1.base, 1.6 * ph0.base), JSON.stringify({ ph0, ph1 }));

  // ---- 8. reset; reload ------------------------------------------------------------
  await page.evaluate(() => {
    const label = document.querySelector('input[data-plot-font-scale="phonon-band-plot"]').closest('.plot-font-scale');
    label.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
  const phReset = await until(async () => { const c = await chart('phonon-band-plot'); return { ...c, ok: c.slider === 1 && near(c.base, ph0.base) }; });
  H.check('double-click resets the slider and the chart to 100 %', phReset.ok, JSON.stringify(phReset));

  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(4000);
  await H.loadDefaultStructure(page);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanel('bonds').expand());
  await page.waitForTimeout(300);
  await H.clickById(page, 'openCoordinationHistogram');
  const after = await until(async () => { const c = await chart('coordinationHistogramPlot'); return { ...c, ok: c.drawn && c.slider !== null }; });
  const prefAfter = await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanelPref('plotFontScales'));
  H.check('after a reload the coordination chart opens at 200 % again (and the others as left)',
    after.slider === 2 && near(after.tick, coord2.tick) && prefAfter.coordinationHistogramPlot === 2
      && prefAfter['lattice-abc-plot'] === 1.5 && prefAfter['pv-plot'] === 1.4 && prefAfter['phonon-band-plot'] === undefined,
    JSON.stringify({ after, prefAfter }));

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
