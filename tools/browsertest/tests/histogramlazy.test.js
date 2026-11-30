// A window nobody is looking at must cost nothing.
//
// The bond-length and coordination histograms are pushed from every bond
// rebuild — during MD, from every topology refresh. Their redraw was already
// skipped while closed, but the DATA behind them (a walk over every bond,
// building per-pair arrays keyed by instance id) was computed unconditionally
// and thrown away. Now the producer bails when both windows are closed, and a
// window fills the data in for itself on the way open.
//
// The shared `bondLengths` map in the store is the honest witness for both
// halves: empty while closed, populated once something is looking.
'use strict';
const H = require('../harness');

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);

  const res = await page.evaluate(async () => {
    const { createSupercell } = await import('./ui/SuperCellModule.js');
    const { bondLengths, coordinationNumbers } = await import('./state/store.js');
    const bondHist = await import('./ui/AnalysisPanels/BondLengthHistogram.js');
    const { updateVisualization } = await import('./core/crystal-viewer.js');
    const { fileBrowser } = await import('./state/store.js');

    // A supercell build renders bonds several times over, with both histogram
    // windows closed throughout.
    createSupercell(2, 2, 2);
    await new Promise((r) => setTimeout(r, 700));
    const closed = {
      open: bondHist.isBondLengthHistogramOpen(),
      bondKeys: Object.keys(bondLengths).length,
      coordKeys: Object.keys(coordinationNumbers).length,
      bonds: fileBrowser.selectedStructure.bonds?.length ?? 0,
    };

    // Another rebuild, still closed — still nothing.
    updateVisualization({ bondsUpdate: true, reRenderBonds: true });
    await new Promise((r) => setTimeout(r, 600));
    const stillClosed = Object.keys(bondLengths).length;

    // Open it: the data it skipped has to appear.
    bondHist.addBondLengthHistogramPanel();
    await new Promise((r) => setTimeout(r, 700));
    const afterOpen = {
      open: bondHist.isBondLengthHistogramOpen(),
      bondKeys: Object.keys(bondLengths).length,
    };

    // And a rebuild while open must keep it current and drawn. The panel now
    // builds one card per bond pair plus a combined "All Pairs" card, each with
    // its own plot div, and every card starts COLLAPSED - a collapsed card is
    // deliberately not rendered, so the combined card is expanded first and it
    // is that card's chart which must be drawn.
    updateVisualization({ bondsUpdate: true, reRenderBonds: true });
    await new Promise((r) => setTimeout(r, 700));
    /** @type {HTMLElement} */ (
      document.getElementById('blh-card__All_Pairs').querySelector('.blh-collapse-toggle')).click();
    // Its first chart loads Plotly (about a second on a busy machine): wait
    // for the draw, up to 10 s.
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (document.getElementById('bondLengthHistogramPlot__All_Pairs')?.children.length) break;
    }
    const host = document.getElementById('bondLengthHistogramPlot__All_Pairs');
    const afterRebuild = {
      bondKeys: Object.keys(bondLengths).length,
      cards: document.querySelectorAll('.blh-pair-card').length,
      drawn: host ? host.children.length > 0 : false,
    };

    return { closed, stillClosed, afterOpen, afterRebuild };
  });

  console.log(`  ${res.closed.bonds} bonds — closed: ${res.closed.bondKeys} pair groups,`
    + ` open: ${res.afterOpen.bondKeys}, after rebuild: ${res.afterRebuild.bondKeys}`);

  H.check('the structure really does have bonds to histogram',
    res.closed.bonds > 0, String(res.closed.bonds));
  H.check('building bonds with both windows closed computes no histogram data',
    res.closed.bondKeys === 0 && res.closed.coordKeys === 0,
    `bond=${res.closed.bondKeys} coord=${res.closed.coordKeys}`);
  H.check('a further rebuild while closed still computes nothing',
    res.stillClosed === 0, String(res.stillClosed));
  H.check('opening the window fills in the data it skipped',
    res.afterOpen.open === true && res.afterOpen.bondKeys > 0,
    JSON.stringify(res.afterOpen));
  H.check('a rebuild while open keeps the data current, with a card per pair',
    res.afterRebuild.bondKeys > 0
      // one card per pair group, plus the combined "All Pairs" card
      && res.afterRebuild.cards === res.afterRebuild.bondKeys + 1,
    JSON.stringify(res.afterRebuild));
  H.check('an expanded card draws its chart',
    res.afterRebuild.drawn === true, JSON.stringify(res.afterRebuild));

  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
