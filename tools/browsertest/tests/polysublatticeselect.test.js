// Polyhedra ▸ Colour by ▸ Sublattice with the selection and the Structure
// window, driven like a user (real mouse double-clicks in the 3D view) on
// LaH10, 2×2×2 conventional cells with the periodic copies on the cell
// boundary shown (63 cages; a corner cage has 8 copies) and Show Atoms off:
//   1. double-clicking a see-through cage selects the cage, not the hidden
//      La atom inside it (render/pickVisible.js skips hidden meshes)
//   2. From selection takes the selection as it is: "Link colors of periodic
//      copies" on keeps the copies too and says how many; off keeps the one
//   3. a sublattice name picks it without selecting anything; hovering its
//      row draws its polyhedra's edges in cyan (the focus-peaking colour)
//   4. an own style (the selection bar / the Structure window's Edit) wins
//      over the sublattice colour and over the light rest, and over a
//      property's colour map
//   5. the Structure window's row swatch shows the colour as drawn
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
  const t = A * N / 2, v = [7.95, -12.83, 6.67];
  return JSON.stringify({
    format: 'crysviz', version: '2.17',
    frames: [{ elements, lattice: [[A * N, 0, 0], [0, A * N, 0], [0, 0, A * N]], positions }],
    selectedFrameIndex: 0,
    colors: { atomColors: {}, elementColors: {}, useDefaultColors: true, atomOpacities: {}, atomRadiusScales: {} },
    display: {
      showAtoms: false, showBonds: false, showLattice: false, showPeriodic: true,
      showPolyhedra: true, completePolyhedra: true, showAxes: false,
    },
    camera: { position: v.map((x) => t + 1.45 * x), target: [t, t, t], up: [0, 0, 1], pan: [0, 0], zoom: 1, orthographic: false },
  });
}

(async () => {
  const { browser, page, errors } = await H.launchApp();

  await page.evaluate(async ({ session }) => {
    const sm = await import('./ui/ShareModule.js');
    const { fileBrowser, general } = await import('./state/store.js');
    const { openPanel } = await import('./ui/panels/PanelManager.js');
    const settle = (ms) => new Promise((res) => setTimeout(res, ms));
    general.linkPeriodicCopies = true;
    await sm.loadCrysvizFile(session, 'LaH10.crysviz');
    for (let t = 0; t < 300 && !(fileBrowser.selectedStructure?.polyhedra?.polyhedra?.length); t++) await settle(200);
    await settle(2000);
    openPanel('polyhedra');
    for (let i = 0; i < 25 && !document.getElementById('polyhedraColorBy'); i++) await settle(200);
    const el = document.getElementById('polyhedraColorBy');
    el.value = 'sublattice';
    el.dispatchEvent(new Event('change'));
    await settle(1000);
  }, { session: lah10Session() });

  // the front corner cage: the drawn cage nearest the camera, its centroid
  // on screen
  const target = await page.evaluate(async () => {
    const THREE = await import('./external/three/three.module.js');
    const { app } = await import('./state/store.js');
    const R = await import('./render/index.js');
    const t = R.polyhedraTable();
    const rect = app.renderer.domElement.getBoundingClientRect();
    let best = null;
    for (let i = 0; i < t.n; i++) {
      if (!t.faceCount[i]) continue;
      const p = new THREE.Vector3(t.center[3 * i], t.center[3 * i + 1], t.center[3 * i + 2]);
      const s = p.clone().project(app.camera);
      const x = rect.left + (s.x + 1) / 2 * rect.width, y = rect.top + (1 - s.y) / 2 * rect.height;
      if (x < rect.left + 60 || x > rect.right - 60 || y < rect.top + 60 || y > rect.bottom - 60) continue;
      const d = p.distanceTo(app.camera.position);
      if (!best || d < best.d) best = { i, d, x, y, key: t.key[i], group: t.groupKey[i] };
    }
    const copies = best ? [...Array(t.n).keys()].filter((j) => t.faceCount[j] && t.groupKey[j] === best.group).length : 0;
    return { ...best, copies, drawn: [...Array(t.n).keys()].filter((j) => t.faceCount[j]).length };
  });
  H.check('LaH10 2×2×2 with the boundary copies: 63 cages; the front cage has periodic copies',
    target.drawn === 63 && target.copies > 1, JSON.stringify(target));

  const state = () => page.evaluate(async () => {
    const { general } = await import('./state/store.js');
    const R = await import('./render/index.js');
    const S = await import('./ui/SelectAndHighlightModule.js');
    const t = R.polyhedraTable();
    const drawn = [...Array(t.n).keys()].filter((i) => t.faceCount[i]);
    const keys = new Set(general.polyhedraSublatticePickKeys);
    const warn = document.getElementById('polyhedraSublatticePickWarn');
    return {
      direct: S.getDirectSelection().kind,
      atoms: S.getSelectionViewSets().atoms.length,
      selected: S.getSelectionViewSets().polyhedra.length,
      glow: drawn.filter((i) => t.glow[i]).length,
      picked: drawn.filter((i) => keys.has(t.key[i])).length,
      rest: drawn.filter((i) => Math.abs(t.opacity[i] - general.polyhedraSublatticeRestFaces * t.focus[i]) < 1e-6).length,
      note: warn && !warn.hidden ? warn.textContent : '',
      noteClass: warn?.className ?? '',
      summary: document.querySelector('.si-selbar-summary')?.textContent ?? '',
    };
  });

  // 1. double-click the cage (atoms off): the cage is selected
  await page.mouse.dblclick(target.x, target.y);
  await page.waitForTimeout(1200);
  const s1 = await state();
  H.check('double-click on a see-through cage with Show Atoms off selects the cage, not the hidden atom inside',
    s1.direct === 'polyhedra' && s1.selected === target.copies && s1.glow === target.copies, JSON.stringify(s1));

  // 2. From selection, linked: the copies too, with a note
  await page.click('#polyhedraSublatticeFromSelection');
  await page.waitForTimeout(1200);
  const s2 = await state();
  H.check('From selection with linked copies keeps the copies and says how many',
    s2.picked === target.copies && s2.rest === target.drawn - target.copies
      && new RegExp(`${target.copies - 1} periodic cop`).test(s2.note) && /Link colors of periodic copies/.test(s2.note)
      && s2.noteClass.includes('pi-warn'),
    JSON.stringify(s2));

  // unlinked: the one clicked, no note
  await page.evaluate(async () => {
    const S = await import('./ui/SelectAndHighlightModule.js');
    const { general } = await import('./state/store.js');
    S.clearAllHighlights();
    general.linkPeriodicCopies = false;
  });
  await page.waitForTimeout(400);
  await page.mouse.dblclick(target.x, target.y);
  await page.waitForTimeout(1200);
  await page.click('#polyhedraSublatticeFromSelection');
  await page.waitForTimeout(1200);
  const s3 = await state();
  H.check('From selection with unlinked copies keeps only the clicked cage, no note',
    s3.selected === 1 && s3.picked === 1 && s3.rest === target.drawn - 1 && s3.note === '', JSON.stringify(s3));

  // nothing selected: the warning
  await page.evaluate(async () => { (await import('./ui/SelectAndHighlightModule.js')).clearAllHighlights(); });
  await page.waitForTimeout(400);
  await page.click('#polyhedraSublatticeFromSelection');
  await page.waitForTimeout(600);
  const s4 = await state();
  H.check('From selection with nothing selected warns and keeps the pick', s4.picked === 1 && /No polyhedron selected/.test(s4.note), JSON.stringify(s4));
  await page.click('#polyhedraSublatticeShowAll');
  await page.waitForTimeout(800);

  // 3. a sublattice name picks it (no selection); hovering its row lights
  //    its edges up in cyan
  await page.evaluate(async () => { (await import('./state/store.js')).general.linkPeriodicCopies = true; });
  await page.click('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-pick >> nth=1');
  await page.waitForTimeout(1500);
  const snap5 = () => page.evaluate(async () => {
    const R = await import('./render/index.js');
    const S = await import('./ui/SelectAndHighlightModule.js');
    const { general } = await import('./state/store.js');
    const t = R.polyhedraTable();
    const col = t.topo.sublattice.colour;
    const drawn = [...Array(t.n).keys()].filter((i) => t.faceCount[i]);
    const cyan = (i) => Math.abs(t.edgeColor[3 * i] - 0) < 0.01 && Math.abs(t.edgeColor[3 * i + 1] - 0.658) < 0.02 && Math.abs(t.edgeColor[3 * i + 2] - 1) < 0.01;
    return {
      pick: general.polyhedraSublatticePick, direct: S.getDirectSelection().kind, selected: S.getSelectionViewSets().polyhedra.length,
      glow: drawn.filter((i) => t.glow[i]).length,
      restOthers: drawn.filter((i) => col[i] !== 1).every((i) => Math.abs(t.opacity[i] - general.polyhedraSublatticeRestFaces) < 1e-6),
      cyan1: drawn.filter((i) => col[i] === 1).every((i) => cyan(i) && t.edgeOpacity[i] === t.focus[i]),
      cyanOthers: drawn.filter((i) => col[i] !== 1).some(cyan),
      anyCyan: drawn.some(cyan),
    };
  });
  const s5 = await snap5();
  // (the pointer is still on the La 2 row it clicked: its edges are the hover's cyan)
  H.check('a sublattice name picks it (the rest light) without selecting anything: no glow, no selection',
    JSON.stringify(s5.pick) === '[1]' && s5.direct === null && s5.selected === 0 && s5.glow === 0 && s5.restOthers
      && s5.cyan1 && !s5.cyanOthers,
    JSON.stringify(s5));
  const rowBox = await page.locator('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-row >> nth=2').boundingBox();
  await page.mouse.move(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2);
  await page.waitForTimeout(500);
  const hovered = await snap5();
  // the La 3 row (colour 2) hovered: now colour 1 is not cyan, colour 2 is
  const hov = await page.evaluate(async () => {
    const R = await import('./render/index.js');
    const t = R.polyhedraTable();
    const col = t.topo.sublattice.colour;
    const drawn = [...Array(t.n).keys()].filter((i) => t.faceCount[i]);
    const cyan = (i) => t.edgeColor[3 * i] < 0.01 && Math.abs(t.edgeColor[3 * i + 1] - 0.658) < 0.02 && t.edgeColor[3 * i + 2] > 0.99;
    return { two: drawn.filter((i) => col[i] === 2).every((i) => cyan(i) && t.edgeOpacity[i] === t.focus[i]), others: drawn.filter((i) => col[i] !== 2).some(cyan) };
  });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
  const left = await snap5();
  H.check('hovering a sublattice row draws its polyhedra\'s edges in cyan, fully; leaving the list takes it back',
    hov.two && !hov.others && !hovered.cyan1 && !left.anyCyan, JSON.stringify({ hov, left: left.anyCyan }));

  // 4./5. own styles win; the Structure window shows the drawn colour
  const s6 = await page.evaluate(async () => {
    const R = await import('./render/index.js');
    const S = await import('./ui/SelectAndHighlightModule.js');
    const { fileBrowser, general } = await import('./state/store.js');
    const settle = (ms) => new Promise((res) => setTimeout(res, ms));
    const st = fileBrowser.selectedStructure;
    const t = R.polyhedraTable();
    const col = t.topo.sublattice.colour;
    const drawn = [...Array(t.n).keys()].filter((i) => t.faceCount[i]);
    const kept = drawn.find((i) => col[i] === 1);
    const rest = drawn.find((i) => col[i] === 2);
    const out = {};
    const shown = (i) => {
      const p = st.polyhedra.polyhedra[i];
      return R.polyhedronShownStyle(st, p.key, p.catKey, p.type, p.centerIndex, p.colorElem);
    };
    out.shownKeptBefore = shown(kept).color.toLowerCase();
    out.drawnKeptBefore = R.polyhedronInfo(kept).color.toLowerCase();
    out.shownRestAlpha = shown(rest).opacity;
    // the selection bar's colour edit: own colour on the selected (kept) ones
    R.setPolyhedronStyles(st, [t.key[kept]], { color: '#ff0000' });
    // an own alpha on a rest cage
    R.setPolyhedronStyles(st, [t.key[rest]], { alpha: 0.9 });
    await settle(400);
    out.keptRed = R.polyhedronInfo(kept).color.toLowerCase() === '#ff0000';
    out.restOwnAlpha = Math.abs(t.opacity[rest] - 0.9 * t.focus[rest]) < 1e-6;
    out.shownKeptAfter = shown(kept).color.toLowerCase();
    out.shownRestAlphaAfter = shown(rest).opacity;
    // the row in the Structure window: double-click selects it and opens its row
    S.clearAllHighlights();
    S.selectPolyhedraDirect([t.key[kept]]);
    await settle(800);
    const row = [...document.querySelectorAll('.individual-polyhedron-row')]
      .find((r) => r.dataset.polyKey === t.key[kept] || r.dataset.polyGroupKey === t.groupKey[kept]);
    out.rowFound = !!row;
    out.rowSwatch = row?.querySelector('[data-editor-button="color"]')?.style.background ?? '';
    // a property's colour map: the own colour still wins
    const by = document.getElementById('polyhedraColorBy');
    by.value = 'volume';
    by.dispatchEvent(new Event('change'));
    await settle(800);
    const t2 = R.polyhedraTable();
    const k2 = t2.key.indexOf(t.key[kept]);
    out.volumeKeepsRed = R.polyhedronInfo(k2).color.toLowerCase() === '#ff0000';
    out.volumeOthersMapped = new Set(drawn.filter((i) => i !== k2).map((i) => R.polyhedronInfo(i).color)).size >= 1;
    // clean up
    R.setPolyhedronStyles(st, [t.key[kept]], { color: undefined });
    R.setPolyhedronStyles(st, [t.key[rest]], { alpha: undefined });
    by.value = 'style';
    by.dispatchEvent(new Event('change'));
    general.polyhedraSublatticePick = [];
    return out;
  });
  H.check('the Structure window shows the colour and alpha as drawn (sublattice colour, light rest)',
    s6.shownKeptBefore === s6.drawnKeptBefore && Math.abs(s6.shownRestAlpha - 0.2) < 1e-6, JSON.stringify(s6));
  H.check('an own colour wins over the sublattice colour, an own alpha over the light rest; the Structure window follows',
    s6.keptRed && s6.restOwnAlpha && s6.shownKeptAfter === '#ff0000' && Math.abs(s6.shownRestAlphaAfter - 0.9) < 1e-6, JSON.stringify(s6));
  H.check('the Structure window row swatch shows the drawn colour', s6.rowFound && /255, 0, 0/.test(s6.rowSwatch), JSON.stringify(s6));
  H.check("an own colour also wins over a property's colour map", s6.volumeKeepsRed, JSON.stringify(s6));
  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
