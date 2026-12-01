// Polyhedra ▸ Colour by ▸ Sublattice (model/polyhedraSublattice.js, render/
// PolyhedraFrameModule.js applySublatticeColors, ui/PolyhedraColorControls.js)
// on LaH10, 2×2×2 conventional cells (32 H32 cages, each sharing a hexagon
// with its 12 neighbours):
//   1. the menu entry colours the cages in the crystal's 4 fcc sublattices,
//      8 cages each, and the legend lists them
//   2. no two cages that share a face are drawn in the same colour
//   3. Colours switches the palette (table and legend)
//   4. back to Style: the legend goes, the style colours return
'use strict';
const H = require('../harness');

const A = 5.09, X = 0.12053, N = 2; // LaH10 Fm-3m: a near 172 GPa, H on 8c and 32f (x)

function lah10Session() {
  const fcc = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
  const conv = fcc.map((t) => ['La', t]);
  for (const x of [0.25, 0.75]) for (const y of [0.25, 0.75]) for (const z of [0.25, 0.75]) conv.push(['H', [x, y, z]]);
  const f32 = new Set();
  for (const t of fcc) for (const dx of [X, -X]) for (const dy of [X, -X]) for (const dz of [X, -X]) {
    f32.add([0.5 + t[0] + dx, 0.5 + t[1] + dy, 0.5 + t[2] + dz].map((v) => (((v % 1) + 1) % 1).toFixed(6)).join(','));
  }
  for (const k of [...f32].sort()) conv.push(['H', k.split(',').map(Number)]);
  const elements = [], positions = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    for (const [el, p] of conv) { elements.push(el); positions.push([(p[0] + i) / N, (p[1] + j) / N, (p[2] + k) / N]); }
  }
  return JSON.stringify({
    format: 'crysviz', version: '2.17',
    frames: [{ elements, lattice: [[A * N, 0, 0], [0, A * N, 0], [0, 0, A * N]], positions }],
    selectedFrameIndex: 0,
    colors: { atomColors: {}, elementColors: {}, useDefaultColors: true, atomOpacities: {}, atomRadiusScales: {} },
    display: {
      showAtoms: false, showBonds: false, showLattice: false, showPeriodic: false,
      showPolyhedra: true, completePolyhedra: true, showAxes: false,
    },
  });
}

(async () => {
  const { browser, page, errors } = await H.launchApp();

  const r = await page.evaluate(async ({ session }) => {
    const sm = await import('./ui/ShareModule.js');
    const { fileBrowser, general } = await import('./state/store.js');
    const { openPanel } = await import('./ui/panels/PanelManager.js');
    const R = await import('./render/index.js');
    const settle = (ms) => new Promise((res) => setTimeout(res, ms));
    await sm.loadCrysvizFile(session, 'LaH10.crysviz');
    for (let t = 0; t < 300 && !(fileBrowser.selectedStructure?.polyhedra?.polyhedra?.length); t++) await settle(200);
    await settle(2000);
    openPanel('polyhedra');
    for (let i = 0; i < 25 && !document.getElementById('polyhedraColorBy'); i++) await settle(200);
    const set = (id, value) => { const el = document.getElementById(id); el.value = value; el.dispatchEvent(new Event('change')); };
    const out = { cages: fileBrowser.selectedStructure.polyhedra.polyhedra.length };

    set('polyhedraColorBy', 'sublattice');
    await settle(800);
    const info = R.polyhedraSublatticeInfo();
    out.counts = info?.colours.map((c) => c.count);
    out.legendRows = document.querySelectorAll('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-row').length;
    out.legendShown = document.getElementById('polyhedraSublatticeLegend')?.style.display !== 'none';
    out.paletteShown = document.getElementById('polyhedraSublatticePalette')?.closest('.control-row')?.style.display !== 'none';
    out.mapHidden = document.getElementById('polyhedraColorMap')?.closest('.control-row')?.style.display === 'none';
    out.note = document.querySelector('#polyhedraSublatticeLegend .cv-polyhedra-mode-note')?.textContent ?? '';

    // 2. face-sharing pairs (3+ shared corner positions) have different colours
    const t = R.polyhedraTable();
    const keyOf = (v) => [0, 1, 2].map((k) => Math.round(t.vertXYZ[3 * v + k] * 1000)).join(',');
    const rows = [...Array(t.n).keys()].filter((i) => t.faceCount[i]);
    const corners = new Map(rows.map((i) => [i, new Set(Array.from({ length: t.cn[i] }, (_, k) => keyOf(t.vertStart[i] + k)))]));
    const colourOf = (i) => [0, 1, 2].map((k) => t.color[3 * i + k].toFixed(4)).join(',');
    let pairs = 0, sameColour = 0;
    for (let a = 0; a < rows.length; a++) for (let b = a + 1; b < rows.length; b++) {
      let shared = 0;
      for (const c of corners.get(rows[a])) if (corners.get(rows[b]).has(c)) shared++;
      if (shared < 3) continue;
      pairs++;
      if (colourOf(rows[a]) === colourOf(rows[b])) sameColour++;
    }
    out.pairs = pairs;
    out.sameColour = sameColour;
    out.distinctColours = new Set(rows.map(colourOf)).size;

    // 3. palette
    const before = colourOf(rows[0]);
    const swatchBefore = document.querySelector('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-swatch')?.style.background;
    set('polyhedraSublatticePalette', 'earth');
    await settle(500);
    out.paletteChangedTable = colourOf(rows[0]) !== before;
    out.paletteChangedLegend = document.querySelector('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-swatch')?.style.background !== swatchBefore;
    out.palettePref = general.polyhedraSublatticePalette;
    set('polyhedraSublatticePalette', 'twoHues');

    // 4. back to Style
    set('polyhedraColorBy', 'style');
    await settle(500);
    out.infoAfterStyle = R.polyhedraSublatticeInfo();
    out.legendHiddenAfterStyle = document.getElementById('polyhedraSublatticeLegend')?.style.display === 'none';
    out.distinctAfterStyle = new Set(rows.map(colourOf)).size;
    return out;
  }, { session: lah10Session() });

  H.check('LaH10: 32 cages', r.cages === 32, String(r.cages));
  H.check('Sublattice: 4 colours, 8 cages each', JSON.stringify(r.counts) === '[8,8,8,8]', JSON.stringify(r.counts));
  H.check('the legend lists the 4 colours; palette shown, colour map hidden',
    r.legendRows === 4 && r.legendShown && r.paletteShown && r.mapHidden && /4 colours/.test(r.note), JSON.stringify(r));
  // pairs among the 32 cages on screen (no periodic images: 108 of the
  // crystal's 192 per 2×2×2 cell)
  H.check('no two face-sharing cages on screen share a colour', r.pairs === 108 && r.sameColour === 0 && r.distinctColours === 4,
    JSON.stringify({ pairs: r.pairs, same: r.sameColour, distinct: r.distinctColours }));
  H.check('Colours switches the palette (table and legend, kept as a preference)',
    r.paletteChangedTable && r.paletteChangedLegend && r.palettePref === 'earth', JSON.stringify(r));
  H.check('back to Style: no legend, the style colours (one per element) return',
    r.infoAfterStyle === null && r.legendHiddenAfterStyle && r.distinctAfterStyle === 1, JSON.stringify(r));
  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
