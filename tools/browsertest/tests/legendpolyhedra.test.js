// The Composition legend with polyhedra (ui/CompositionLegendWidget.js,
// ui/PolyhedronSymbol.js) and the sublattice colour maps
// (render/PolyhedraFrameModule.js sublatticePaletteColours), on LaH10 2×2×2
// conventional cells (32 H32 cages) under Colour by ▸ Sublattice:
//   1. a long press → Show… opens a chooser of three picture tiles (Atoms,
//      Polyhedra, Both), the current one pressed
//   2. Polyhedra: one row per sublattice (La 1 … La 4, LaH32 below), each a
//      painted symbol; Both: the atoms first, then the polyhedra
//   3. the rows follow the drawn colours: a pick makes the rest's rows light,
//      a grey rest merges them into one row; Style shows the category
//   4. the export repaints the symbols at its own resolution
//   5. Colours offers the colour maps, sampled to one colour per sublattice;
//      a palette with fewer colours than asked adds distinct shades; Custom
//      copies a colour map and Reset goes back to it
//   6. Show… ▸ Merge similar colours: shades of one hue share a row (the
//      symbol in the strongest colour over a strip of all), the light rest
//      of a pick shares one row
'use strict';
const H = require('../harness');

const WIDGET = '.comp-legend-widget.cv-colorbar-floating';
const A = 5.09, X = 0.12053, N = 2;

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

/** The legend's rows: label, sub, whether a symbol, its key, painted pixels. */
const rowsOf = (page) => page.evaluate((sel) => [...document.querySelectorAll(`${sel} .comp-legend-row`)].map((row) => {
  const canvas = row.querySelector('canvas');
  let painted = 0, alphaSum = 0;
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  for (let k = 3; k < data.length; k += 4) if (data[k] > 0) { painted++; alphaSum += data[k]; }
  return {
    label: row.querySelector('.comp-legend-label')?.textContent ?? '',
    sub: row.querySelector('.comp-legend-sub')?.textContent ?? '',
    symbol: canvas.classList.contains('comp-legend-symbol'),
    key: canvas.dataset.polyKey ?? '',
    group: row.classList.contains('comp-legend-row-group'),
    painted: painted / (canvas.width * canvas.height),
    meanAlpha: painted ? alphaSum / painted / 255 : 0,
  };
}), WIDGET);

/** The rows once `ok(rows)` holds, or after `ms` (software GL draws slowly:
 *  the rows follow the drawn colours a frame later). */
async function rowsWhen(page, ok, ms = 8000) {
  const end = Date.now() + ms;
  let rows = await rowsOf(page);
  while (!ok(rows) && Date.now() < end) {
    await page.waitForTimeout(250);
    rows = await rowsOf(page);
  }
  return rows;
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await page.evaluate(async ({ session }) => {
    const sm = await import('./ui/ShareModule.js');
    const { fileBrowser } = await import('./state/store.js');
    const { openPanel, setPanelPref } = await import('./ui/panels/PanelManager.js');
    const L = await import('./ui/CompositionLegendWidget.js');
    const settle = (ms) => new Promise((res) => setTimeout(res, ms));
    setPanelPref('legendContent', 'atoms');
    await sm.loadCrysvizFile(session, 'LaH10.crysviz');
    for (let t = 0; t < 300 && !(fileBrowser.selectedStructure?.polyhedra?.polyhedra?.length); t++) await settle(200);
    await settle(1500);
    openPanel('polyhedra');
    for (let i = 0; i < 25 && !document.getElementById('polyhedraColorBy'); i++) await settle(200);
    const el = document.getElementById('polyhedraColorBy');
    el.value = 'sublattice';
    el.dispatchEvent(new Event('change'));
    await settle(800);
    if (!L.isCompositionLegendOpen()) L.toggleCompositionLegend();
    await settle(800);
  }, { session: lah10Session() });

  const atomsOnly = await rowsOf(page);
  H.check('the legend opens with the atoms (La, H) and no polyhedra',
    atomsOnly.map((r) => r.label).join() === 'La,H' && atomsOnly.every((r) => !r.symbol), JSON.stringify(atomsOnly));

  const choose = async (content) => {
    const p = await page.evaluate((sel) => {
      const r = document.querySelector(sel).querySelector('.comp-legend-body').getBoundingClientRect();
      return { x: r.left + 6, y: r.top + 6 };
    }, WIDGET);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.locator(`${WIDGET} .cv-colorbar-menu-item`).filter({ hasText: /^Show: / }).click();
    await page.waitForTimeout(300);
    const chooser = await page.evaluate(() => {
      const panel = document.getElementById('compositionLegendChooser');
      return panel ? {
        tiles: [...panel.querySelectorAll('.comp-legend-chooser-tile')].map((t) => ({
          content: t.dataset.content, pressed: t.getAttribute('aria-pressed'),
          icons: [...t.querySelectorAll('canvas')].length,
        })),
      } : null;
    });
    await page.locator(`#compositionLegendChooser .comp-legend-chooser-tile[data-content="${content}"]`).click();
    await page.waitForTimeout(700);
    const closed = await page.evaluate(() => !document.getElementById('compositionLegendChooser'));
    return { chooser, closed };
  };

  // 1./2. Show… → Polyhedra
  const c1 = await choose('polyhedra');
  H.check('Show… opens a chooser: Atoms, Polyhedra, Both with picture icons, the current one pressed; a tile closes it',
    JSON.stringify(c1.chooser?.tiles.map((t) => t.content)) === '["atoms","polyhedra","both"]'
      && c1.chooser.tiles[0].pressed === 'true' && c1.chooser.tiles[1].pressed === 'false'
      && c1.chooser.tiles.map((t) => t.icons).join() === '1,1,2' && c1.closed,
    JSON.stringify(c1));
  const polyRows = await rowsOf(page);
  H.check('Polyhedra: La 1 … La 4 (LaH₃₂ below, subscript counts), each a painted symbol',
    polyRows.map((r) => r.label).join() === 'La 1,La 2,La 3,La 4' && polyRows.every((r) => r.symbol && r.sub === 'LaH₃₂'
      && r.painted > 0.15 && r.painted < 0.9),
    JSON.stringify(polyRows));
  const pref = await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).getPanelPref('legendContent'));
  H.check('the choice is kept (panel preference)', pref === 'polyhedra', String(pref));

  const c2 = await choose('both');
  const both = await rowsOf(page);
  H.check('Both: the atoms first, then the polyhedra (a gap before them)',
    both.map((r) => r.label).join() === 'La,H,La 1,La 2,La 3,La 4' && both[2].group && !both[1].group
      && c2.chooser.tiles[1].pressed === 'true',
    JSON.stringify(both));

  // 3. the rows follow the drawn colours
  await page.click('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-pick >> nth=0');
  const picked = await rowsWhen(page, (rows) => rows.some((r) => r.label === 'La 2' && /:0\.20:rest$/.test(r.key)));
  const p1 = picked.find((r) => r.label === 'La 1'), p2 = picked.find((r) => r.label === 'La 2');
  H.check('a pick: the rest sublattices\' rows turn light (their drawn opacity), La 1 stays',
    p1 && p2 && /:0\.50$/.test(p1.key) && /:0\.20:rest$/.test(p2.key) && p2.sub === 'LaH₃₂ · rest' && p2.meanAlpha < p1.meanAlpha,
    JSON.stringify(picked));
  await page.evaluate(() => {
    const el = document.getElementById('polyhedraSublatticeRest');
    el.value = 'grey';
    el.dispatchEvent(new Event('change'));
  });
  const grey = await rowsWhen(page, (rows) => rows.some((r) => r.label === 'La 2, La 3, La 4'));
  H.check('a grey rest: its sublattices share one row (La 2, La 3, La 4)',
    grey.filter((r) => r.symbol).map((r) => r.label).join('|') === 'La 1|La 2, La 3, La 4', JSON.stringify(grey));
  await page.evaluate(async () => {
    const el = document.getElementById('polyhedraSublatticeRest');
    el.value = 'tinted';
    el.dispatchEvent(new Event('change'));
    document.getElementById('polyhedraSublatticeShowAll').click();
    (await import('./ui/SelectAndHighlightModule.js')).clearAllHighlights();
    const by = document.getElementById('polyhedraColorBy');
    by.value = 'style';
    by.dispatchEvent(new Event('change'));
  });
  const style = await rowsWhen(page, (rows) => rows.filter((r) => r.symbol).map((r) => r.label).join() === 'LaH₃₂');
  H.check('Style: one row for the cage category (LaH₃₂), in its style colour',
    style.filter((r) => r.symbol).map((r) => r.label).join() === 'LaH₃₂', JSON.stringify(style));

  // 4. export repaint
  const exp = await page.evaluate(async () => {
    const L = await import('./ui/CompositionLegendWidget.js');
    const canvas = document.querySelector('.comp-legend-symbol');
    const before = canvas.width;
    const restore = L.repaintSwatchesForExport(240);
    const during = canvas.width;
    const data = canvas.getContext('2d').getImageData(0, 0, during, during).data;
    let painted = 0;
    for (let k = 3; k < data.length; k += 4) if (data[k] > 0) painted++;
    restore();
    return { before, during, after: canvas.width, painted: painted / (during * during) };
  });
  H.check('the export repaints a symbol at its own resolution, then restores it',
    exp.during === 240 && exp.after === exp.before && exp.painted > 0.15, JSON.stringify(exp));

  // 5. colour maps
  const maps = await page.evaluate(async () => {
    const R = await import('./render/index.js');
    const { general } = await import('./state/store.js');
    const settle = (ms) => new Promise((res) => setTimeout(res, ms));
    const by = document.getElementById('polyhedraColorBy');
    by.value = 'sublattice';
    by.dispatchEvent(new Event('change'));
    await settle(700);
    const out = {};
    const sel = document.getElementById('polyhedraSublatticePalette');
    out.mapOptions = [...sel.querySelectorAll('optgroup[label="Colour maps"] option')].map((o) => o.value);
    sel.value = 'map:viridis';
    sel.dispatchEvent(new Event('change'));
    await settle(600);
    const info = R.polyhedraSublatticeInfo();
    out.viridis = info.colours.map((c) => c.hex);
    out.viridisExpected = R.sublatticePaletteColours('map:viridis', 4);
    out.twelveFixed = new Set(R.sublatticePaletteColours('twoHues', 12)).size;
    out.twelveMap = new Set(R.sublatticePaletteColours('map:batlow', 12)).size;
    out.firstEightKept = JSON.stringify(R.sublatticePaletteColours('twoHues', 12).slice(0, 8)) === JSON.stringify(R.SUBLATTICE_PALETTES.twoHues.colours);
    // Custom from a colour map, Reset back to it
    document.querySelectorAll('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-swatch')[2].click();
    await settle(200);
    const panel = document.querySelector('.cv-swatch-picker-panel');
    const hexIn = panel?.querySelector('input[placeholder="#ffcc00"]');
    if (hexIn) { hexIn.value = '#00ff00'; hexIn.dispatchEvent(new Event('change')); }
    await settle(300);
    out.custom = general.polyhedraSublatticeCustom;
    out.customFrom = general.polyhedraSublatticeCustomFrom;
    [...(panel?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Reset')?.click();
    await settle(300);
    out.afterReset = R.polyhedraSublatticeInfo().colours.map((c) => c.hex);
    sel.value = 'twoHues';
    sel.dispatchEvent(new Event('change'));
    by.value = 'style';
    by.dispatchEvent(new Event('change'));
    return out;
  });
  H.check('Colours lists the colour maps', maps.mapOptions.length >= 6 && maps.mapOptions.includes('map:viridis'), JSON.stringify(maps.mapOptions));
  H.check('a colour map gives one distinct colour per sublattice, sampled from the map',
    JSON.stringify(maps.viridis) === JSON.stringify(maps.viridisExpected) && new Set(maps.viridis).size === 4, JSON.stringify(maps));
  H.check('more colours than a palette has: its own first, then distinct shades',
    maps.twelveFixed === 12 && maps.twelveMap === 12 && maps.firstEightKept, JSON.stringify(maps));
  H.check('Custom copies the colour map (one colour per sublattice); Reset goes back to it',
    maps.custom?.length === 4 && /^#00ff00$/i.test(maps.custom[2]) && maps.customFrom === 'map:viridis'
      && JSON.stringify(maps.afterReset) === JSON.stringify(maps.viridisExpected),
    JSON.stringify(maps));

  // 6. Merge similar colours
  await page.evaluate(() => {
    const by = document.getElementById('polyhedraColorBy');
    by.value = 'sublattice';
    by.dispatchEvent(new Event('change'));
  });
  await page.waitForTimeout(700);
  const openChooser = async () => {
    const p = await page.evaluate((sel) => {
      const r = document.querySelector(sel).querySelector('.comp-legend-body').getBoundingClientRect();
      return { x: r.left + 6, y: r.top + 6 };
    }, WIDGET);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.locator(`${WIDGET} .cv-colorbar-menu-item`).filter({ hasText: /^Show: / }).click();
    await page.waitForTimeout(300);
  };
  await openChooser();
  const mergeBox = await page.evaluate(() => {
    const box = document.getElementById('compositionLegendMerge');
    return box ? { enabled: !box.disabled, checked: box.checked, text: box.parentElement.textContent.trim() } : null;
  });
  await page.click('#compositionLegendMerge');
  await page.keyboard.press('Escape');
  const merged = await rowsWhen(page, (rows) => rows.some((r) => r.label === 'La 1, La 2'));
  const colours = await page.evaluate(() => [...document.querySelectorAll('.comp-legend-symbol')].map((c) => c.dataset.colours ?? ''));
  const two = await page.evaluate(async () => (await import('./render/index.js')).SUBLATTICE_PALETTES.twoHues.colours);
  H.check('Show… has "Merge similar colours" (polyhedra shown), off at first', mergeBox?.enabled && !mergeBox.checked && mergeBox.text === 'Merge similar colours',
    JSON.stringify(mergeBox));
  H.check('merged: the blue shades share a row, the brown ones another, each over a strip of both colours (strongest first)',
    merged.filter((r) => r.symbol).map((r) => r.label).join('|') === 'La 1, La 2|La 3, La 4'
      && colours.length === 2 && colours[0] === `${two[0]} ${two[1]}`.toLowerCase() && colours[1] === `${two[2]} ${two[3]}`.toLowerCase(),
    JSON.stringify({ rows: merged.map((r) => r.label), colours }));
  await page.click('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-pick >> nth=0');
  const mergedPick = await rowsWhen(page, (rows) => rows.some((r) => r.label === 'La 2, La 3, La 4'));
  H.check('a pick, the rest tinted: the light rest shares one row ("· rest"), La 1 keeps its own',
    mergedPick.filter((r) => r.symbol).map((r) => `${r.label}/${r.sub}`).join('|') === 'La 1/LaH₃₂|La 2, La 3, La 4/LaH₃₂ · rest',
    JSON.stringify(mergedPick.map((r) => [r.label, r.sub])));
  const mergedExport = await page.evaluate(async () => {
    const L = await import('./ui/CompositionLegendWidget.js');
    const canvas = [...document.querySelectorAll('.comp-legend-symbol')].find((c) => c.dataset.colours);
    const restore = L.repaintSwatchesForExport(200);
    const ctx = canvas.getContext('2d');
    const px = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
    const strip = [px(40, 180), px(160, 180)];
    restore();
    return { w: canvas.width, strip };
  });
  H.check('the export repaints a merged row with its strip', mergedExport.strip.every((p) => p[3] > 200)
    && JSON.stringify(mergedExport.strip[0]) !== JSON.stringify(mergedExport.strip[1]), JSON.stringify(mergedExport));
  // From selection: the one cage kept is a row of its own (its sublattice,
  // in full colour), not part of the rest
  const fromSel = await page.evaluate(async () => {
    document.getElementById('polyhedraSublatticeShowAll').click();
    const R = await import('./render/index.js');
    const S = await import('./ui/SelectAndHighlightModule.js');
    const t = R.polyhedraTable();
    const i = [...Array(t.n).keys()].find((k) => t.faceCount[k] && t.topo.sublattice.colour[k] === 1);
    S.selectPolyhedraDirect([t.key[i]]);
    await new Promise((r) => setTimeout(r, 500));
    document.getElementById('polyhedraSublatticeFromSelection').click();
    await new Promise((r) => setTimeout(r, 300));
    S.clearAllHighlights();
    return { colour: 1 };
  });
  const selMerged = await rowsWhen(page, (rows) => rows.some((r) => r.label === 'La 2' && r.sub === 'LaH₃₂'));
  H.check('From selection, merged: the kept cage is its own row (La 2, full colour), the rest one row',
    selMerged.filter((r) => r.symbol).map((r) => `${r.label}/${r.sub}`).join('|') === 'La 2/LaH₃₂|La 1, La 2, La 3, La 4/LaH₃₂ · rest',
    JSON.stringify({ fromSel, rows: selMerged.map((r) => [r.label, r.sub]) }));
  await openChooser();
  await page.click('#compositionLegendMerge');
  await page.keyboard.press('Escape');
  const selRows = await rowsWhen(page, (rows) => rows.filter((r) => r.symbol).length === 5);
  H.check('From selection, a row per colour: the kept cage first, then each sublattice\'s rest ("· rest")',
    selRows.filter((r) => r.symbol).map((r) => `${r.label}/${r.sub}`).join('|')
      === 'La 2/LaH₃₂|La 1/LaH₃₂ · rest|La 2/LaH₃₂ · rest|La 3/LaH₃₂ · rest|La 4/LaH₃₂ · rest',
    JSON.stringify(selRows.map((r) => [r.label, r.sub])));
  await page.evaluate(() => document.getElementById('polyhedraSublatticeShowAll').click());
  const unmerged = await rowsWhen(page, (rows) => rows.filter((r) => r.symbol).length === 4);
  H.check('merging off: a row per colour again', unmerged.filter((r) => r.symbol).length === 4, JSON.stringify(unmerged.map((r) => r.label)));
  await page.evaluate(async () => {
    document.getElementById('polyhedraSublatticeShowAll')?.click();
    (await import('./ui/SelectAndHighlightModule.js')).clearAllHighlights();
  });

  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
