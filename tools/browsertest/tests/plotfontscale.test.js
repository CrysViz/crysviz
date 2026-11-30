// Font size of the Plotly charts (ui/plotFontScale.js): every plot card has a
// font-size slider in its button row, before the light/dark button, setting
// the tick labels' size in whole px (7–28, shown beside it as "13 px", with a
// reset to 11 px), and all of them set one size for every chart, remembered
// across a reload — so every chart, and every PNG exported from one, shares
// a font size.
//
// Real Plotly is needed (layout fonts, Plotly.react): the test is skipped
// when Plotly cannot load (offline, no CDN).
//   - scaleLayoutFonts: every *font size (axis titles, ticks, legend,
//     annotations) times the scale, axes get automargin, base font set; the
//     scale snaps to whole tick px, 7–28; the older size per plot keeps its
//     largest
//   - at 100 % every chart's card uses the same sizes (ticks 11 px, axis
//     titles 12 px): the histograms, Lattice, Trajectory, EOS, Phonon plots
//   - moving any chart's slider moves every slider and re-scales every chart
//     drawn; a chart drawn later opens at that size; a module's own redraw
//     (light/dark) keeps it
//   - exports carry the same fonts: a histogram's and an EOS chart's PNG are
//     rendered with the same tick size (no export-only enlargement)
//   - the slider sits level with the buttons beside it
//   - the px value follows every slider; the reset button (greyed at 11 px)
//     and a double-click on the A or the px value set every chart back to
//     11 px (a double-click on the track does not); a reload keeps the size
//   - more: plotfontscalewindows.test.js (closed windows, narrow rows, the
//     histograms at a large size, closing an expanded chart)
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

  // ---- 1. the pure scaler, the stored scale, the old per-plot sizes ------------------
  const pure = await page.evaluate(async () => {
    const { scaleLayoutFonts, setPlotFontScale, getPlotFontScale } = await import('./ui/plotFontScale.js');
    const { setPanelPref, getPanelPref } = await import('./ui/panels/PanelManager.js');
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
    const snap = [setPlotFontScale(0.123), setPlotFontScale(9), setPlotFontScale(1.26)];
    setPlotFontScale(1);
    // A browser that kept a size per chart: the largest becomes everyone's.
    setPanelPref('plotFontScales', { a: 1.4, b: 1.8 });
    const migrated = getPlotFontScale();
    const oldAfter = getPanelPref('plotFontScales');
    setPlotFontScale(1);
    return {
      sizes: [s.font.size, s.xaxis.title.font.size, s.xaxis.tickfont.size, s.yaxis2.tickfont.size, s.legend.font.size,
        s.legend.grouptitlefont.size, s.annotations[0].font.size],
      color: s.font.color, margin: s.margin.l, auto: [s.xaxis.automargin, s.yaxis2.automargin],
      untouched: layout.xaxis.tickfont.size, same: scaleLayoutFonts(layout, 1) === layout,
      noBase: noBase.font.size, snap, migrated, oldAfter, now: getPlotFontScale(),
    };
  });
  H.check('scaleLayoutFonts doubles every font size, keeps colours and margins, sets automargin',
    JSON.stringify(pure.sizes) === '[22,24,20,18,20,16,20]' && pure.color === '#fff' && pure.margin === 50
      && pure.auto.every(Boolean) && pure.untouched === 10 && pure.same, JSON.stringify(pure));
  H.check('a layout without a base size gets Plotly\'s 12 scaled', pure.noBase === 18, String(pure.noBase));
  const px = (scale) => Math.round(scale * 11 * 1e6) / 1e6;
  H.check('the scale snaps to whole tick px, 7 to 28 (0.123 → 7 px, 9 → 28 px, 1.26 → 14 px)',
    JSON.stringify(pure.snap.map(px)) === '[7,28,14]', JSON.stringify(pure.snap));
  H.check('the older size per plot becomes one size, the largest (1.8 → 20 px), and is cleared',
    px(pure.migrated) === 20 && JSON.stringify(pure.oldAfter) === '{}' && pure.now === 1, JSON.stringify(pure));

  const plotlyOk = await page.evaluate(async () => {
    try { await (await import('./utils/plotlyLoader.js')).loadPlotly(); return true; } catch { return false; }
  });
  if (!plotlyOk) {
    H.check('Plotly loads (offline: no charts to test)', false);
    await H.finish(browser);
    return;
  }

  /** The slider of a chart (its px), its readout and reset, and the chart's font sizes. */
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
      value: label?.querySelector('.plot-font-scale-value')?.textContent ?? null,
      resetDisabled: label?.querySelector('.plot-font-scale-reset')?.disabled ?? null,
      title: label?.title ?? '',
      beforeTheme: !!next && (next.matches('[data-split-action="theme"]') || next.matches('.trajPlotThemeBtn')),
      tick: L?.xaxis?.tickfont?.size ?? null,
      xTitle: L?.xaxis?.title?.font?.size ?? null,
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
  const TICK = 11;
  const TITLE = 12;
  /** Every listed chart's slider and readout at `px` and its ticks at px. */
  const allAt = async (ids, px) => {
    const charts = {};
    for (const id of ids) charts[id] = await chart(id);
    const ok = Object.values(charts).every((c) => c.slider === px && c.value === `${px} px` && near(c.tick, px));
    return { ok, charts };
  };

  // ---- 2. coordination histogram: the shared sizes at 100 %, a slider ---------------
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanel('bonds').expand());
  await page.waitForTimeout(300);
  await H.clickById(page, 'openCoordinationHistogram');
  const coord0 = await until(async () => ({ ...(await chart('coordinationHistogramPlot')), ok: (await chart('coordinationHistogramPlot')).drawn }));
  H.check('Coordination histogram: a slider at 11 px ("11 px", reset greyed) right before its light/dark button; ticks 11 px, titles 12 px as every chart',
    coord0.drawn && coord0.slider === 11 && coord0.value === '11 px' && coord0.resetDisabled === true && coord0.beforeTheme
      && /all plots: tick labels 11 px \(100 %\)/.test(coord0.title) && coord0.tick === TICK && coord0.xTitle === TITLE, JSON.stringify(coord0));
  await slide('coordinationHistogramPlot', 22);
  const coord2 = await until(async () => { const c = await chart('coordinationHistogramPlot'); return { ...c, ok: near(c.tick, 2 * TICK) }; });
  const pref = await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanelPref('plotFontScale'));
  H.check('slider at 22 px doubles the chart\'s fonts, reads "22 px" (200 %), reset enabled; one size is stored',
    near(coord2.tick, 2 * TICK) && near(coord2.base, 2 * coord0.base) && coord2.value === '22 px' && coord2.resetDisabled === false
      && /200 %/.test(coord2.title) && pref === 2, JSON.stringify([coord2, pref]));

  // ---- 3. a chart drawn later opens at the shared size ---------------------------------
  await H.clickById(page, 'openBondLengthHistogram');
  await page.waitForTimeout(600);
  await page.evaluate(() => document.getElementById('blh-card__All_Pairs')?.querySelector('.blh-collapse-toggle')?.click());
  const blh = await until(async () => { const c = await chart('bondLengthHistogramPlot__All_Pairs'); return { ...c, ok: c.drawn && c.slider !== null }; });
  H.check('Bond Length histogram card, drawn later: its slider at 22 px, its fonts too',
    blh.slider === 22 && blh.value === '22 px' && blh.beforeTheme && near(blh.tick, 2 * TICK), JSON.stringify(blh));

  // ---- 4. the module's own redraw keeps the size ---------------------------------------
  await page.evaluate(() => document.getElementById('coordinationHistogramPlot').closest('.split-item').querySelector('[data-split-action="theme"]').click());
  await page.waitForTimeout(1200);
  const themed = await chart('coordinationHistogramPlot');
  H.check('a light/dark redraw keeps the 200 % fonts', near(themed.tick, coord2.tick), JSON.stringify(themed));

  // ---- 5. lattice plots, trajectory plot: any slider moves every chart -----------------
  await page.evaluate(async ({ text }) => (await import('./core/crystal-viewer.js')).loadStructure(text, 'OUTCAR_fs'), { text: OUTCAR });
  await page.waitForTimeout(1200);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('latticeAnalysis'));
  await page.waitForTimeout(600);
  await H.clickById(page, 'laShowPlotsBtn');
  const lat0 = await until(async () => { const c = await chart('lattice-abc-plot'); return { ...c, ok: c.drawn && c.slider !== null }; });
  H.check('Lattice a/b/c card: a slider before light/dark, opened at the shared 22 px',
    lat0.beforeTheme && lat0.slider === 22 && near(lat0.tick, 2 * TICK) && near(lat0.xTitle, 2 * TITLE), JSON.stringify(lat0));
  await slide('lattice-abc-plot', 16);
  const ids1 = ['lattice-abc-plot', 'lattice-angles-plot', 'coordinationHistogramPlot', 'bondLengthHistogramPlot__All_Pairs'];
  const at16 = await until(() => allAt(ids1, 16));
  H.check('the Lattice slider at 16 px moves every slider, readout and chart: both Lattice cards and both histograms', at16.ok, JSON.stringify(at16.charts));

  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).openPanel('trajectory'));
  const traj0 = await until(async () => { const c = await chart('trajectoryPlotChart'); return { ...c, ok: c.drawn && c.slider !== null }; }, null, 20000);
  H.check('Trajectory plot: a slider before light/dark, at 16 px (ticks 16 px, as every chart)',
    traj0.beforeTheme && traj0.slider === 16 && traj0.value === '16 px' && near(traj0.tick, 16), JSON.stringify(traj0));
  await slide('trajectoryPlotChart', 20);
  const at20 = await until(() => allAt([...ids1, 'trajectoryPlotChart'], 20));
  H.check('the Trajectory slider at 20 px moves all of them', at20.ok, JSON.stringify(at20.charts));

  // ---- 6. EOS plots ----------------------------------------------------------------------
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
  H.check('EOS plots: both cards have a slider before light/dark, at 20 px',
    ev0.beforeTheme && pv0.beforeTheme && ev0.slider === 20 && near(pv0.tick, 20), JSON.stringify({ ev0, pv0 }));
  await slide('pv-plot', 15);
  const ids2 = [...ids1, 'trajectoryPlotChart', 'ev-plot', 'pv-plot'];
  const at15 = await until(() => allAt(ids2, 15));
  H.check('the P vs V slider at 15 px moves E vs V and every other chart', at15.ok, JSON.stringify(at15.charts));
  const pvAnno = await page.evaluate(() => document.getElementById('pv-plot').layout.annotations[0].font.size);
  H.check('the parameter box grows too (10 px annotation × 15/11)', near(pvAnno, 10 * 15 / 11), String(pvAnno));

  // The slider sits level with the buttons beside it (no label margins).
  const level = await page.evaluate(() => {
    const card = document.getElementById('pv-wrapper') ?? document.getElementById('pv-plot-wrapper');
    const mid = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
    const label = card.querySelector('.plot-font-scale');
    const toggles = [...card.querySelectorAll('.eos-mini-toggle .toggle_text')].map(mid);
    const button = card.querySelector('[data-split-action="theme"]').getBoundingClientRect();
    const t = card.querySelector('.eos-mini-toggle .toggle_text').getBoundingClientRect();
    return { slider: mid(label.querySelector('input')), A: mid(label.querySelector('.plot-font-scale-icon')),
      value: mid(label.querySelector('.plot-font-scale-value')), reset: mid(label.querySelector('.plot-font-scale-reset')),
      button: mid(card.querySelector('[data-split-action="theme"]')), toggles,
      sameLine: t.top < button.bottom && t.bottom > button.top, width: card.getBoundingClientRect().width };
  });
  const lv = (a, b) => Math.abs(a - b) < 1;
  H.check('the A, its slider, the px value and the reset are level with the buttons; the toggles level with each other (and with the buttons when on their line)',
    lv(level.slider, level.button) && lv(level.A, level.button) && lv(level.value, level.button) && lv(level.reset, level.button)
      && lv(level.toggles[0], level.toggles[1]) && (!level.sameLine || lv(level.toggles[0], level.button)), JSON.stringify(level));

  // Exports carry the same fonts: capture the tick size each export renders with.
  const exported = await page.evaluate(async () => {
    const Plotly = await (await import('./utils/plotlyLoader.js')).loadPlotly();
    const realToImage = Plotly.toImage;
    const seen = [];
    Plotly.toImage = async (id, opts) => {
      const el = typeof id === 'string' ? document.getElementById(id) : id;
      seen.push({ id: el.id, tick: el.layout.xaxis.tickfont.size, scale: opts.scale });
      return realToImage(id, opts);
    };
    try {
      await (await import('./ui/AnalysisPanels/histogramPlotly.js')).exportHistogramPNG('coordinationHistogramPlot');
      await (await import('./eos/eosPlots.js')).exportPlotAsPNG('pv-plot');
    } finally {
      Plotly.toImage = realToImage;
    }
    return seen;
  });
  H.check('a histogram\'s and an EOS chart\'s PNG render with the same tick size and pixel scale (no export-only enlargement)',
    exported.length === 2 && near(exported[0].tick, 15) && near(exported[1].tick, 15)
      && exported[0].scale === exported[1].scale, JSON.stringify(exported));

  // ---- 7. phonon band plot ---------------------------------------------------------------
  await page.evaluate(async ({ band }) => {
    const S = await import('./phonon/phononSession.js');
    S.setLengthUnit('angstrom');
    await (await import('./core/crystal-viewer.js')).loadStructure(band, 'band.yaml');
  }, { band: BAND_YAML });
  const ph0 = await until(async () => { const c = await chart('phonon-band-plot'); return { ...c, ok: c.drawn && c.slider !== null }; }, null, 20000);
  H.check('Phonon band plot: a slider before light/dark, at 15 px', ph0.beforeTheme && ph0.slider === 15 && near(ph0.base, 15),
    JSON.stringify(ph0));

  // ---- 8. reset; reload ------------------------------------------------------------------
  // The reset button (a real click), then a double-click after moving again.
  await page.click('#phonon-band-plot-wrapper .plot-font-scale-reset, .split-item:has(#phonon-band-plot) .plot-font-scale-reset');
  const reset = await until(async () => {
    const ph = await chart('phonon-band-plot');
    const others = await allAt(['pv-plot', 'ev-plot'], 11);
    return { ph, others: others.charts, ok: ph.slider === 11 && ph.value === '11 px' && ph.resetDisabled === true && near(ph.base, 11) && others.ok };
  });
  H.check('the reset button sets every slider, readout and chart back to 11 px, and greys out', reset.ok, JSON.stringify(reset));
  await slide('phonon-band-plot', 18);
  await until(async () => { const c = await chart('pv-plot'); return { ok: near(c.tick, 18) }; });
  // A double-click on the track is two clicks moving the slider: no reset.
  await page.evaluate(() => {
    document.querySelector('input[data-plot-font-scale="phonon-band-plot"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  const track = await allAt(['phonon-band-plot', 'pv-plot'], 18);
  H.check('a double-click on the slider\'s track leaves the size (18 px)', track.ok, JSON.stringify(track.charts));
  const group = (plotId) => `.plot-font-scale:has(input[data-plot-font-scale="${plotId}"])`;
  await page.dblclick(`${group('phonon-band-plot')} .plot-font-scale-value`);
  const dbl = await until(() => allAt(['phonon-band-plot', 'pv-plot', 'ev-plot'], 11));
  H.check('a double-click on the size readout resets every chart, as ↺ does', dbl.ok, JSON.stringify(dbl.charts));
  await slide('phonon-band-plot', 16);
  await until(async () => { const c = await chart('pv-plot'); return { ok: near(c.tick, 16) }; });
  await page.dblclick(`${group('phonon-band-plot')} .plot-font-scale-icon`);
  const dblA = await until(() => allAt(['phonon-band-plot', 'pv-plot', 'ev-plot'], 11));
  H.check('a double-click on the A does the same', dblA.ok, JSON.stringify(dblA.charts));
  const title = await page.evaluate((sel) => document.querySelector(sel).title, group('phonon-band-plot'));
  H.check('the slider\'s title names ↺ and a double-click on the A or the size', /↺, or a double-click on the A or the size/.test(title), title);
  await slide('phonon-band-plot', 14);
  await page.waitForTimeout(300);

  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(4000);
  await H.loadDefaultStructure(page);
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanel('bonds').expand());
  await page.waitForTimeout(300);
  await H.clickById(page, 'openCoordinationHistogram');
  const after = await until(async () => { const c = await chart('coordinationHistogramPlot'); return { ...c, ok: c.drawn && c.slider !== null }; });
  const prefAfter = await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanelPref('plotFontScale'));
  H.check('after a reload the charts open at the size last set (14 px)',
    after.slider === 14 && after.value === '14 px' && near(after.tick, 14) && near(prefAfter, 14 / 11), JSON.stringify({ after, prefAfter }));

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
