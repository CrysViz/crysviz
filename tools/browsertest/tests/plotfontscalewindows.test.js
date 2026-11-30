// The plot font size (ui/plotFontScale.js) across windows that close, cards
// that are narrow or short, and expanded charts closed every way:
//   - a plot window closed while the size changes (here: closed by a
//     structure switch, as the Phonon and Lattice plots are) comes back with
//     its slider and its chart at the new size, and its chart follows its
//     own slider afterwards (it used to stay at the old size for good)
//   - the histograms at 28 px: count labels apart, axis titles clear of the
//     tick labels, a compact Bond Length card keeps its plot area
//   - an expanded chart closed with its ✕, a click on the backdrop or Escape
//     goes back to the card's sizes (the backdrop used to leave the expanded
//     view's large fonts in the card)
//   - the Trajectory plot's "Compute step stats" stays on one line at the
//     main dock's default width, and in a narrow side dock no slider or
//     button runs out of its card
//
// Real Plotly is needed: the test is skipped when Plotly cannot load.
'use strict';
const H = require('../harness');
const fs = require('fs');
const path = require('path');

const phononSrc = fs.readFileSync(path.join(__dirname, 'phonon.test.js'), 'utf8');
const BAND_YAML = phononSrc.match(/const BAND_YAML = String\.raw`([\s\S]*?)`;/)[1];

// The 4-step OUTCAR trajectory of plotfontscale.test.js (Lattice plots,
// Trajectory plot).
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
  await H.loadDefaultStructure(page); // row 1: YBCO (row 0 is the start-up structure)

  const plotlyOk = await page.evaluate(async () => {
    try { await (await import('./utils/plotlyLoader.js')).loadPlotly(); return true; } catch { return false; }
  });
  if (!plotlyOk) {
    H.check('Plotly loads (offline: no charts to test)', false);
    await H.finish(browser);
    return;
  }

  /** A chart's slider (px), the base and tick font sizes it is drawn with. */
  const chart = (plotId) => page.evaluate((plotId) => {
    const el = document.getElementById(plotId);
    const card = el?.closest('.split-item, .trajPlot');
    const input = card?.querySelector(`input[data-plot-font-scale="${plotId}"]`);
    return {
      drawn: !!(el && el.data), expanded: !!card?.classList.contains('expanded'),
      slider: input ? Number(input.value) : null,
      value: input?.closest('.plot-font-scale')?.querySelector('.plot-font-scale-value')?.textContent ?? null,
      tick: el?.layout?.xaxis?.tickfont?.size ?? null, base: el?.layout?.font?.size ?? null,
    };
  }, plotId);
  const slide = (plotId, value) => page.evaluate(({ plotId, value }) => {
    const input = document.querySelector(`input[data-plot-font-scale="${plotId}"]`);
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, { plotId, value });
  const until = async (fn, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    let last;
    for (;;) {
      last = await fn();
      if (last.ok || Date.now() > deadline) return last;
      await page.waitForTimeout(250);
    }
  };
  const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-6;
  const select = (row) => page.evaluate(async (row) => (await import('./ui/FileBrowswerPanel.js')).selectStructure(row), row);
  const open = (id) => page.evaluate(async (id) => (await import('./ui/panels/PanelManager.js')).openPanel(id), id);

  // ---- set-up: histograms (YBCO), phonon plots (row 2), Lattice + Trajectory plots (row 3) ----
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanel('bonds').expand());
  await page.waitForTimeout(300);
  await H.clickById(page, 'openCoordinationHistogram');
  await until(async () => ({ ok: (await chart('coordinationHistogramPlot')).drawn }));
  await page.evaluate(async ({ band }) => {
    (await import('./phonon/phononSession.js')).setLengthUnit('angstrom');
    await (await import('./core/crystal-viewer.js')).loadStructure(band, 'band.yaml');
  }, { band: BAND_YAML });
  await until(async () => ({ ok: (await chart('phonon-band-plot')).drawn }), 20000);
  await page.evaluate(async ({ text }) => (await import('./core/crystal-viewer.js')).loadStructure(text, 'OUTCAR_fs'), { text: OUTCAR });
  await page.waitForTimeout(1200);
  await open('latticeAnalysis');
  await page.waitForTimeout(500);
  await H.clickById(page, 'laShowPlotsBtn');
  await until(async () => ({ ok: (await chart('lattice-abc-plot')).drawn }));
  await open('trajectory');
  await until(async () => ({ ok: (await chart('trajectoryPlotChart')).drawn }), 20000);

  // ---- 1. windows closed while the size changes ---------------------------------------------
  await select(1);
  await page.waitForTimeout(1500);
  const closed = await page.evaluate(async () => {
    const PM = await import('./ui/panels/PanelManager.js');
    return ['phononPlots', 'latticePlots'].map((id) => PM.getPanel(id)?.closed);
  });
  await open('coordinationHistogram');
  await page.waitForTimeout(300);
  await slide('coordinationHistogramPlot', 20);
  await until(async () => ({ ok: near((await chart('coordinationHistogramPlot')).tick, 20) }));
  await select(2);
  const ph = await until(async () => { const c = await chart('phonon-band-plot'); return { ...c, ok: c.slider === 20 && near(c.base, 20) }; });
  H.check('Phonon plots closed by a structure switch while the size went to 20 px: back with its slider ("20 px") and chart at 20 px',
    closed.every(Boolean) && ph.ok && ph.value === '20 px', JSON.stringify({ closed, ph }));
  await slide('phonon-band-plot', 14);
  const ph14 = await until(async () => { const c = await chart('phonon-band-plot'); return { ...c, ok: near(c.base, 14) }; });
  H.check('...and its chart follows its own slider afterwards (14 px)', ph14.ok, JSON.stringify(ph14));
  await select(3);
  const lat = await until(async () => { const c = await chart('lattice-abc-plot'); return { ...c, ok: c.drawn && c.slider === 14 && near(c.tick, 14) }; });
  H.check('Lattice plots, closed meanwhile, back with slider and chart at 14 px', lat.ok, JSON.stringify(lat));

  // ---- 2. the Trajectory plot's toolbar at the main dock's default width ----------------------
  const toolbar = await page.evaluate(() => {
    const btn = document.querySelector('.trajPlotComputeBtn');
    const bar = document.querySelector('.trajPlotToolbar');
    const r = bar.getBoundingClientRect();
    const out = [...bar.children].filter((e) => e.offsetParent).filter((e) => {
      const q = e.getBoundingClientRect();
      return q.left < r.left - 1 || q.right > r.right + 1;
    }).map((e) => e.className);
    // One line of text plus its padding: under two lines' height (it was
    // three lines, 67 px, squeezed beside the slider).
    const h = btn.getBoundingClientRect().height;
    return { hidden: btn.hidden, h: Math.round(h), oneLine: h < 2 * parseFloat(getComputedStyle(btn).fontSize) + 12, barW: Math.round(r.width), outside: out };
  });
  H.check('Trajectory plot at the main dock\'s width: "Compute step stats" on one line, nothing outside the toolbar',
    !toolbar.hidden && toolbar.oneLine && !toolbar.outside.length, JSON.stringify(toolbar));

  // ---- 3. expanded charts closed with ✕, the backdrop, Escape ----------------------------------
  const expandAndClose = async (plotId, how) => {
    await page.evaluate((plotId) => {
      const el = document.getElementById(plotId);
      const card = el.closest('.split-item, .trajPlot');
      (card.querySelector(`[data-split-action="expand"][data-split-item="${plotId}"]`)
        ?? card.querySelector('[data-split-action="expand"]')).click();
    }, plotId);
    const big = await until(async () => { const c = await chart(plotId); return { ...c, ok: c.expanded && c.tick > 14.5 }; });
    if (how === 'escape') await page.keyboard.press('Escape');
    else if (how === 'backdrop') {
      // A real click on the backdrop, beside the expanded chart.
      const at = await page.evaluate(() => {
        const ov = document.getElementById('splitPaneOverlay');
        for (const [x, y] of [[6, 6], [innerWidth - 6, 6], [6, innerHeight - 6], [innerWidth - 6, innerHeight - 6]]) {
          if (document.elementFromPoint(x, y) === ov) return { x, y };
        }
        return null;
      });
      if (at) await page.mouse.click(at.x, at.y);
      else await page.evaluate(() => document.getElementById('splitPaneOverlay').click());
    } else {
      await page.evaluate((plotId) => document.getElementById(plotId).closest('.split-item, .trajPlot').querySelector(':scope > .split-item-close-btn').click(), plotId);
    }
    const back = await until(async () => { const c = await chart(plotId); return { ...c, ok: !c.expanded && near(c.tick, 14) }; });
    return { big, back };
  };
  for (const [plotId, how] of [['lattice-abc-plot', 'backdrop'], ['lattice-abc-plot', 'escape'], ['trajectoryPlotChart', 'backdrop'],
    ['trajectoryPlotChart', 'close']]) {
    const r = await expandAndClose(plotId, how);
    H.check(`${plotId}: expanded (ticks ${r.big.tick?.toFixed?.(1)} px), closed by ${how}: back to the card's 14 px`,
      r.big.ok && r.back.ok, JSON.stringify(r));
  }
  await select(1);
  await page.waitForTimeout(1500);
  await open('coordinationHistogram');
  await page.waitForTimeout(300);
  for (const how of ['backdrop', 'escape']) {
    const r = await expandAndClose('coordinationHistogramPlot', how);
    H.check(`Coordination histogram: expanded, closed by ${how}: back to the card's 14 px`, r.big.ok && r.back.ok, JSON.stringify(r));
  }

  // ---- 4. histograms at 28 px ---------------------------------------------------------------------
  await H.clickById(page, 'openBondLengthHistogram');
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    for (const t of document.querySelectorAll('.blh-pair-card.collapsed .blh-collapse-toggle')) {
      t.click();
      await new Promise((r) => setTimeout(r, 150));
    }
  });
  await until(async () => ({ ok: (await chart('bondLengthHistogramPlot__All_Pairs')).drawn }));
  await slide('bondLengthHistogramPlot__All_Pairs', 28);
  const big = await until(() => page.evaluate(() => {
    const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const cards = [];
    for (const card of document.querySelectorAll('.blh-pair-card')) {
      const plot = card.querySelector('.js-plotly-plot');
      if (!plot?.layout) continue;
      const yt = [...plot.querySelectorAll('.ytick text')].map((t) => t.getBoundingClientRect()).filter((r) => r.height);
      const xt = [...plot.querySelectorAll('.xtick text')].map((t) => t.getBoundingClientRect()).filter((r) => r.width);
      const xTitle = plot.querySelector('.g-xtitle text')?.getBoundingClientRect();
      cards.push({
        id: card.id, tick: plot.layout.xaxis.tickfont.size,
        yLabelsApart: yt.every((r, i) => i === 0 || !overlap(yt[i - 1], r)),
        titleClear: !xTitle || !xt.some((r) => overlap(r, xTitle)),
        plotArea: Math.round(plot._fullLayout.yaxis._length),
      });
    }
    return { cards, ok: cards.length > 2 && cards.every((c) => Math.abs(c.tick - 28) < 1e-6 && c.yLabelsApart && c.titleClear && c.plotArea >= 50) };
  }));
  H.check('Bond Length histograms at 28 px: count labels apart, x titles clear of the ticks, plot areas kept (>= 50 px)',
    big.ok, JSON.stringify(big.cards));

  // ---- 5. a narrow side dock: no slider or button runs out of its card ------------------------------
  await page.evaluate(async () => {
    const PM = await import('./ui/panels/PanelManager.js');
    PM.openPanel('eos');
    await new Promise((r) => setTimeout(r, 400));
    PM.openPanel('eosPlots');
    await new Promise((r) => setTimeout(r, 400));
    const P = await import('./eos/eosPlots.js');
    const volumes = [36, 38, 40, 42, 44];
    await P.plotEV('ev-plot', { volumes, energies: [-9.9, -9.97, -10, -9.98, -9.93], evParams: [-10, 40, 100, 4.5] });
    await P.plotPV('pv-plot', { volumes, pressures: [12, 5, 0, -4, -7], pvParams: [40, 100, 4.5], evParams: [-10, 40, 100, 4.5], showErrorPlots: false });
    const SD = await import('./ui/panels/SideDock.js');
    SD.applySideDockLayout({ ...SD.getSideDockLayout(), fraction: 0.17 });
    document.documentElement.style.setProperty('--split-pane-fraction', '0.17');
    window.dispatchEvent(new Event('resize'));
  });
  await page.waitForTimeout(1500);
  const rows = await page.evaluate(() => {
    const out = [];
    for (const group of document.querySelectorAll('.plot-font-scale')) {
      const card = group.closest('.split-item, .trajPlot');
      if (!card?.offsetParent) continue;
      const c = card.getBoundingClientRect();
      const row = group.parentElement.closest('.split-item-actions, .trajPlotToolbar') ?? group.parentElement;
      const outside = [...row.querySelectorAll('button, input, .plot-font-scale-icon, .plot-font-scale-value')]
        .filter((e) => e.offsetParent)
        .filter((e) => { const r = e.getBoundingClientRect(); return r.left < c.left - 1 || r.right > c.right + 1; })
        .map((e) => e.className || e.tagName);
      out.push({ plot: group.querySelector('input').dataset.plotFontScale, cardW: Math.round(c.width), outside });
    }
    return out;
  });
  H.check('a narrow side dock (EOS cards ~220 px): every slider and button stays inside its card',
    rows.some((r) => r.plot === 'ev-plot' && r.cardW < 260) && rows.every((r) => !r.outside.length), JSON.stringify(rows));

  H.check('no page errors', errors.length === 0, errors.join('\n').slice(0, 1500));
  await H.finish(browser);
})().catch(H.crash);
