// Polyhedra ▸ Colour by ▸ Sublattice (model/polyhedraSublattice.js, render/
// PolyhedraFrameModule.js applySublatticeColors, ui/PolyhedraColorControls.js)
// on LaH10, 2×2×2 conventional cells (32 H32 cages, each sharing a hexagon
// with its 12 neighbours):
//   1. the menu entry colours the cages in the crystal's 4 fcc sublattices,
//      8 cages each, and the legend lists them
//   2. no two cages that share a face are drawn in the same colour
//   3. Colours switches the palette (table and legend)
//   4. back to Style: the legend goes, the style colours return
//   5. a legend swatch opens the CrysViz colour picker: the colour goes to a
//      Custom palette, Reset takes it back
//   6. clicking a name picks that sublattice: its cages as before, the rest
//      light (tinted or grey) at their own face and line opacity
//   7. the rest's controls apply, and a focus-region update keeps them
//   8. more picks add; unpicking all shows every colour again
//   9. From selection: the selected polyhedra are the pick (a warning when
//      none is selected); Show all drops every pick
//  10. Sublattice keeps its own Edges (the style's, black, by default; a
//      property keeps grey); a .crysviz session keeps Colour by ▸ Sublattice
//      with its palette, rest and pick, and one without it changes nothing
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

  // 5–8: a colour of the legend changed with the CrysViz picker; picking
  // sublattices (the rest light, at its own opacities)
  const p = await page.evaluate(async () => {
    const { general } = await import('./state/store.js');
    const R = await import('./render/index.js');
    const settle = (ms) => new Promise((res) => setTimeout(res, ms));
    const set = (id, value, ev = 'change') => { const el = document.getElementById(id); el.value = value; el.dispatchEvent(new Event(ev)); };
    const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const hexLin = (hex) => { const v = parseInt(hex.slice(1), 16); return [16, 8, 0].map((s) => lin(((v >> s) & 255) / 255)); };
    const near = (a, b) => a.every((x, k) => Math.abs(x - b[k]) < 2e-3);
    const out = {};
    set('polyhedraColorBy', 'sublattice');
    await settle(800);
    const t = R.polyhedraTable();
    const col = t.topo.sublattice.colour;
    const rows = [...Array(t.n).keys()].filter((i) => t.faceCount[i] && col[i] >= 0);
    const rgb = (i) => [0, 1, 2].map((k) => t.color[3 * i + k]);
    const of = (c) => rows.filter((i) => col[i] === c);
    const two = R.SUBLATTICE_PALETTES.twoHues.colours;

    // 5. the swatch opens the CrysViz picker; a colour typed there goes to a
    //    Custom palette made from the one in use; Reset takes it back
    const swatch = () => document.querySelector('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-swatch');
    swatch().click();
    await settle(200);
    const panel = document.querySelector('.cv-swatch-picker-panel');
    out.pickerOpen = !!panel?.querySelector('.cv-colorpicker') && !document.querySelector('#polyhedraSublatticeLegend input[type=color]');
    const hexIn = panel?.querySelector('input[placeholder="#ffcc00"]');
    if (hexIn) { hexIn.value = '#ff0000'; hexIn.dispatchEvent(new Event('change')); }
    await settle(300);
    out.custom = general.polyhedraSublatticeCustom;
    out.paletteCustom = document.getElementById('polyhedraSublatticePalette').value === 'custom'
      && general.polyhedraSublatticePalette === 'custom';
    out.tableRed = of(0).every((i) => near(rgb(i), hexLin('#ff0000')));
    out.othersKept = of(1).every((i) => near(rgb(i), hexLin(two[1])));
    out.swatchRed = /255, 0, 0/.test(swatch().style.background);
    [...(panel?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Reset')?.click();
    await settle(300);
    out.resetBack = of(0).every((i) => near(rgb(i), hexLin(two[0])));
    out.swatchBack = !/255, 0, 0/.test(swatch().style.background);
    out.pickerClosed = !document.querySelector('.cv-swatch-picker-panel');

    // 6. pick La 1: its cages as before, the others light (tinted towards
    //    white) at the rest's face and line opacity
    const pickBtn = (k) => document.querySelectorAll('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-pick')[k];
    const restShown = () => ['polyhedraSublatticeRest', 'polyhedraSublatticeRestFaces', 'polyhedraSublatticeRestLines']
      .every((id) => document.getElementById(id)?.closest('.control-row')?.style.display !== 'none');
    out.restHiddenBefore = !restShown();
    pickBtn(0).click();
    await settle(500);
    out.pressed = pickBtn(0)?.getAttribute('aria-pressed') === 'true' && pickBtn(1)?.getAttribute('aria-pressed') === 'false';
    out.pick = [...general.polyhedraSublatticePick];
    out.restShown = restShown();
    const faces = general.polyhedraSublatticeRestFaces, lines = general.polyhedraSublatticeRestLines;
    out.restDefaults = { faces, lines, rest: general.polyhedraSublatticeRest };
    const isRest = (i, f = faces, l = lines) => Math.abs(t.opacity[i] - f) < 1e-6 && Math.abs(t.edgeOpacity[i] - l) < 1e-6;
    // as before: the style's opacity (× focus), whatever it is
    const asStyle = (i) => t.opacity[i] === t.baseOpacity[i] * t.focus[i] && t.edgeOpacity[i] === t.baseEdgeOpacity[i] * t.focus[i];
    out.styleOpacity = t.baseOpacity[of(0)[0]];
    out.pickedAsBefore = of(0).every((i) => asStyle(i) && near(rgb(i), hexLin(two[0])));
    out.restLight = rows.filter((i) => col[i] !== 0).every((i) => isRest(i));
    out.restTinted = [1, 2, 3].every((c) => of(c).every((i) => rgb(i).every((x, k) => x > hexLin(two[c])[k] - 1e-6))
      && !near(rgb(of(c)[0]), hexLin(two[c])));
    out.seeThroughDrawn = t.objects.faceT.visible === true && t.objects.edgeT.visible === true;

    // 7. the rest's sliders and Grey; a focus-region update keeps the rest
    set('polyhedraSublatticeRestFaces', '50', 'input');
    set('polyhedraSublatticeRestLines', '30', 'input');
    await settle(300);
    out.sliders = rows.filter((i) => col[i] !== 0).every((i) => isRest(i, 0.5, 0.3));
    set('polyhedraSublatticeRest', 'grey');
    await settle(300);
    out.grey = new Set(rows.filter((i) => col[i] !== 0).map((i) => rgb(i).map((x) => x.toFixed(4)).join())).size === 1
      && rows.filter((i) => col[i] !== 0).every((i) => { const [r, g, b] = rgb(i); return r === g && g === b; });
    R.applyFocusToPolyhedra();
    await settle(200);
    out.afterFocus = rows.filter((i) => col[i] !== 0).every((i) => isRest(i, 0.5, 0.3));

    // 8. a second pick adds; unpicking both shows every colour again
    pickBtn(1).click();
    await settle(400);
    out.twoPicks = JSON.stringify([...general.polyhedraSublatticePick].sort()) === '[0,1]'
      && of(1).every(asStyle) && of(2).every((i) => isRest(i, 0.5, 0.3));
    pickBtn(0).click();
    await settle(300);
    pickBtn(1).click();
    await settle(400);
    out.allBack = general.polyhedraSublatticePick.length === 0 && rows.every(asStyle)
      && [0, 1, 2, 3].every((c) => of(c).every((i) => near(rgb(i), hexLin(two[c])))) && !restShown();
    set('polyhedraSublatticeRest', 'tinted');
    set('polyhedraSublatticeRestFaces', String(Math.round(faces * 100)), 'input');
    set('polyhedraSublatticeRestLines', String(Math.round(lines * 100)), 'input');
    set('polyhedraSublatticePalette', 'twoHues');
    set('polyhedraColorBy', 'style');
    return out;
  });

  H.check('the swatch opens the CrysViz colour picker (not the browser one)', p.pickerOpen, JSON.stringify(p));
  H.check('a picked colour makes a Custom palette from the one in use, only that colour changes',
    p.paletteCustom && p.custom?.length === 4 && /^#ff0000$/i.test(p.custom[0]) && p.tableRed && p.othersKept && p.swatchRed,
    JSON.stringify({ custom: p.custom, paletteCustom: p.paletteCustom, tableRed: p.tableRed, othersKept: p.othersKept, swatchRed: p.swatchRed }));
  H.check('Reset takes the colour back to that palette and closes the picker', p.resetBack && p.swatchBack && p.pickerClosed, JSON.stringify(p));
  H.check('picking La 1: its cages as before, the rest light and tinted at the rest opacities',
    p.restHiddenBefore && p.pressed && JSON.stringify(p.pick) === '[0]' && p.restShown && p.pickedAsBefore && p.restLight
      && p.restTinted && p.seeThroughDrawn,
    JSON.stringify(p));
  H.check('rest defaults: tinted, faces 20 %, lines 50 %',
    p.restDefaults.rest === 'tinted' && p.restDefaults.faces === 0.2 && p.restDefaults.lines === 0.5, JSON.stringify(p.restDefaults));
  H.check('the rest sliders and Grey apply; a focus-region update keeps the rest', p.sliders && p.grey && p.afterFocus, JSON.stringify(p));
  H.check('a second pick adds; unpicking all shows every colour again', p.twoPicks && p.allBack, JSON.stringify(p));

  // 9. From selection: nothing selected warns and picks nothing; one selected
  //    polyhedron is kept as it is and every other one is the rest; Show all
  const q = await page.evaluate(async () => {
    const { general } = await import('./state/store.js');
    const R = await import('./render/index.js');
    const S = await import('./ui/SelectAndHighlightModule.js');
    const settle = (ms) => new Promise((res) => setTimeout(res, ms));
    const set = (id, value) => { const el = document.getElementById(id); el.value = value; el.dispatchEvent(new Event('change')); };
    const out = {};
    S.clearAllHighlights();
    set('polyhedraColorBy', 'sublattice');
    await settle(800);
    const t = R.polyhedraTable();
    const rows = [...Array(t.n).keys()].filter((i) => t.faceCount[i]);
    const asStyle = (i) => t.opacity[i] === t.baseOpacity[i] * t.focus[i] && t.edgeOpacity[i] === t.baseEdgeOpacity[i] * t.focus[i];
    const faces = general.polyhedraSublatticeRestFaces, lines = general.polyhedraSublatticeRestLines;
    const isRest = (i) => Math.abs(t.opacity[i] - faces) < 1e-6 && Math.abs(t.edgeOpacity[i] - lines) < 1e-6;
    const btn = () => document.getElementById('polyhedraSublatticeFromSelection');
    const warn = () => document.getElementById('polyhedraSublatticePickWarn');
    out.buttonShown = btn()?.parentElement?.style.display !== 'none';
    out.showAllHidden = document.getElementById('polyhedraSublatticeShowAll')?.style.display === 'none';
    btn().click();
    await settle(300);
    out.warned = !warn().hidden && /No polyhedron selected/.test(warn().textContent);
    out.nothingPicked = general.polyhedraSublatticePickKeys.length === 0 && rows.every(asStyle);

    const target = rows[5];
    S.selectPolyhedraDirect([t.key[target]]);
    await settle(500);
    out.selected = S.getSelectionViewSets().polyhedra.length;
    btn().click();
    await settle(600);
    const keys = new Set(general.polyhedraSublatticePickKeys);
    const picked = rows.filter((i) => keys.has(t.key[i]));
    out.picked = picked.length;
    out.targetPicked = picked.includes(target);
    out.pickedAsStyle = picked.every(asStyle);
    out.othersRest = rows.filter((i) => !keys.has(t.key[i])).every(isRest);
    out.warnGone = warn().hidden === true;
    out.restShown = document.getElementById('polyhedraSublatticeRest')?.closest('.control-row')?.style.display !== 'none';
    out.note = document.querySelector('#polyhedraSublatticeLegend .cv-polyhedra-mode-note')?.textContent ?? '';
    S.clearAllHighlights();
    await settle(300);
    out.keptAfterDeselect = picked.every(asStyle) && rows.filter((i) => !keys.has(t.key[i])).every(isRest);
    document.getElementById('polyhedraSublatticeShowAll').click();
    await settle(500);
    out.allBack = general.polyhedraSublatticePickKeys.length === 0 && rows.every(asStyle)
      && document.getElementById('polyhedraSublatticeShowAll').style.display === 'none';
    set('polyhedraColorBy', 'style');
    return out;
  });
  H.check('From selection with nothing selected: a warning, nothing picked',
    q.buttonShown && q.showAllHidden && q.warned && q.nothingPicked, JSON.stringify(q));
  H.check('From selection with one polyhedron selected: it stays as it is, all others are the rest',
    q.selected >= 1 && q.picked >= 1 && q.targetPicked && q.pickedAsStyle && q.othersRest && q.warnGone && q.restShown
      && /Picked from the selection: \d+ polyhedr/.test(q.note),
    JSON.stringify(q));
  H.check('the pick stays when the selection is cleared; Show all drops it', q.keptAfterDeselect && q.allBack, JSON.stringify(q));

  // 10. edges, sessions
  const e = await page.evaluate(async ({ plain }) => {
    const { general } = await import('./state/store.js');
    const R = await import('./render/index.js');
    const sm = await import('./ui/ShareModule.js');
    const S = await import('./ui/SelectAndHighlightModule.js');
    const settle = (ms) => new Promise((res) => setTimeout(res, ms));
    const set = (id, value, ev = 'change') => { const el = document.getElementById(id); el.value = value; el.dispatchEvent(new Event(ev)); };
    const out = {};
    set('polyhedraColorBy', 'sublattice');
    await settle(800);
    let t = R.polyhedraTable();
    const row = [...Array(t.n).keys()].find((i) => t.faceCount[i]);
    out.subEdges = { setting: general.polyhedraSublatticeEdges, select: document.getElementById('polyhedraColorEdges').value,
      black: [0, 1, 2].every((k) => t.edgeColor[3 * row + k] < 0.01),
      label: document.querySelector('#polyhedraColorEdges option[value="property"]').textContent };
    set('polyhedraColorBy', 'volume');
    await settle(800);
    out.propEdges = { setting: general.polyhedraColorEdges, select: document.getElementById('polyhedraColorEdges').value,
      label: document.querySelector('#polyhedraColorEdges option[value="property"]').textContent };
    // a session saved with Sublattice: Viridis, a grey rest at 30 % faces, La 2 picked
    set('polyhedraColorBy', 'sublattice');
    await settle(800);
    set('polyhedraSublatticePalette', 'map:viridis');
    await settle(300);
    document.querySelectorAll('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-pick')[1].click();
    await settle(500);
    set('polyhedraSublatticeRest', 'grey');
    set('polyhedraSublatticeRestFaces', '30', 'input');
    await settle(300);
    S.clearAllHighlights();
    const saved = JSON.stringify({ format: 'crysviz', ...(await sm.captureStateAsync({ includeFrames: true })) });
    out.block = JSON.parse(saved).polyhedraColor ?? null;
    // everything back to how a fresh window has it, then open the session
    set('polyhedraSublatticeRest', 'tinted');
    set('polyhedraSublatticeRestFaces', '20', 'input');
    document.getElementById('polyhedraSublatticeShowAll').click();
    set('polyhedraSublatticePalette', 'twoHues');
    set('polyhedraColorBy', 'style');
    await settle(600);
    await sm.loadCrysvizFile(saved, 'LaH10_sublattice.crysviz');
    for (let k = 0; k < 60 && !(R.polyhedraTable()?.topo?.sublattice); k++) await settle(250);
    await settle(1200);
    t = R.polyhedraTable();
    const col = t.topo?.sublattice?.colour;
    const rows = [...Array(t.n).keys()].filter((i) => t.faceCount[i] && col?.[i] >= 0);
    out.restored = {
      colorBy: general.polyhedraColor, palette: general.polyhedraSublatticePalette, rest: general.polyhedraSublatticeRest,
      faces: general.polyhedraSublatticeRestFaces, pick: general.polyhedraSublatticePick,
      select: document.getElementById('polyhedraColorBy')?.value, paletteSelect: document.getElementById('polyhedraSublatticePalette')?.value,
      facesSlider: document.getElementById('polyhedraSublatticeRestFaces')?.value,
      pickedAsStyle: rows.filter((i) => col[i] === 1).every((i) => t.opacity[i] === t.baseOpacity[i] * t.focus[i]),
      restLight: rows.filter((i) => col[i] !== 1).every((i) => Math.abs(t.opacity[i] - 0.3) < 1e-6),
      greyRest: rows.filter((i) => col[i] !== 1).every((i) => { const o = 3 * i; return t.color[o] === t.color[o + 1] && t.color[o + 1] === t.color[o + 2]; }),
      viridis: rows.filter((i) => col[i] === 1).every((i) => R.polyhedronInfo(i).color.toLowerCase() === R.sublatticePaletteColours('map:viridis', 4)[1].toLowerCase()),
    };
    // a session without the key: Colour by stays as it is
    set('polyhedraColorBy', 'style');
    await settle(400);
    await sm.loadCrysvizFile(plain, 'LaH10_plain.crysviz');
    await settle(2500);
    out.plainKeeps = general.polyhedraColor;
    // tidy up
    general.polyhedraSublatticePick = [];
    general.polyhedraSublatticePalette = 'twoHues';
    general.polyhedraSublatticeRest = 'tinted';
    general.polyhedraSublatticeRestFaces = 0.2;
    return out;
  }, { plain: lah10Session() });
  H.check('Sublattice edges: the style\'s (black) by default, the Edges row showing it; "Property" reads "Sublattice colour"',
    e.subEdges.setting === 'style' && e.subEdges.select === 'style' && e.subEdges.black && e.subEdges.label === 'Sublattice colour', JSON.stringify(e.subEdges));
  H.check('a property keeps its own edges (grey), the same row showing them', e.propEdges.setting === 'grey' && e.propEdges.select === 'grey'
    && e.propEdges.label === 'Property', JSON.stringify(e.propEdges));
  H.check('a session saved with Sublattice carries it: palette, rest, pick, edges',
    e.block?.colorBy === 'sublattice' && e.block.palette === 'map:viridis' && e.block.rest === 'grey' && Math.abs(e.block.restFaces - 0.3) < 1e-9
      && JSON.stringify(e.block.pick) === '[1]' && e.block.edges === 'style', JSON.stringify(e.block));
  H.check('opening it restores Colour by ▸ Sublattice: Viridis, La 2 picked, a grey rest at 30 %, and the window shows it',
    e.restored.colorBy === 'sublattice' && e.restored.palette === 'map:viridis' && e.restored.rest === 'grey' && Math.abs(e.restored.faces - 0.3) < 1e-9
      && JSON.stringify(e.restored.pick) === '[1]' && e.restored.select === 'sublattice' && e.restored.paletteSelect === 'map:viridis'
      && e.restored.facesSlider === '30' && e.restored.pickedAsStyle && e.restored.restLight && e.restored.greyRest && e.restored.viridis,
    JSON.stringify(e.restored));
  H.check('a session without it leaves Colour by as it is', e.plainKeeps === 'style', e.plainKeeps);
  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
