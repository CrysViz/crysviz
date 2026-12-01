// Polyhedra ▸ Colour by ▸ Sublattice used as a whole, through the real
// controls in the order a figure is made — the pick by name, a polyhedron
// selected in the view (double-click), From selection, the rest's Faces /
// Lines / Tinted-Grey, the palette, the selection bar's Alpha, a Structure
// window row's editor, Show all — on LaH10 (2×2×2, 32 cages). After every
// step the drawn polyhedra and every control are checked against the rules:
//   - a picked polyhedron (its sublattice named, or From selection) keeps its
//     style; with a pick, every other one is the rest at Faces / Lines;
//     without one, all keep their style;
//   - a polyhedron's own alpha (the selection bar, a row's Edit) wins;
//   - the controls show the settings (sliders, their labels, Tinted/Grey,
//     the names pressed, the rest's rows only while something is picked,
//     the note's "Picked from the selection: n");
//   - the selection bar's Alpha and an open row editor's Alpha show the
//     selected polyhedron AS DRAWN — also after a Faces change, which does
//     not touch the selection (they used to keep the old value, and dragging
//     them then fixed it as the polyhedron's own).
'use strict';
const H = require('../harness');

const A0 = 5.09, X = 0.12053, N = 2;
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
  const t = A0 * N / 2, v = [7.95, -12.83, 6.67];
  return JSON.stringify({
    format: 'crysviz', version: '2.17',
    frames: [{ elements, lattice: [[A0 * N, 0, 0], [0, A0 * N, 0], [0, 0, A0 * N]], positions }],
    selectedFrameIndex: 0,
    colors: { atomColors: {}, elementColors: {}, useDefaultColors: true, atomOpacities: {}, atomRadiusScales: {} },
    display: { showAtoms: false, showBonds: false, showLattice: false, showPeriodic: false, showPolyhedra: true, completePolyhedra: true, showAxes: false },
    camera: { position: v.map((x) => t + 1.45 * x), target: [t, t, t], up: [0, 0, 1], pan: [0, 0], zoom: 1, orthographic: false },
  });
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await page.evaluate(async ({ content }) => {
    const sm = await import('./ui/ShareModule.js'); const { fileBrowser, general } = await import('./state/store.js');
    const { openPanel } = await import('./ui/panels/PanelManager.js');
    general.linkPeriodicCopies = true;
    await sm.loadCrysvizFile(content, 'LaH10.crysviz');
    for (let t = 0; t < 300 && !(fileBrowser.selectedStructure?.polyhedra?.polyhedra?.length); t++) await new Promise((r) => setTimeout(r, 200));
    await new Promise((r) => setTimeout(r, 1500));
    openPanel('info'); openPanel('polyhedra');
    for (let i = 0; i < 25 && !document.getElementById('polyhedraColorBy'); i++) await new Promise((r) => setTimeout(r, 200));
    const el = document.getElementById('polyhedraColorBy'); el.value = 'sublattice'; el.dispatchEvent(new Event('change'));
  }, { content: lah10Session() });
  await page.waitForTimeout(2000);
  const BAR = 'selectionActionBar';

  // two cages on screen: A the nearest, B another one apart from it
  const targets = await page.evaluate(async () => {
    const THREE = await import('./external/three/three.module.js');
    const { app } = await import('./state/store.js'); const R = await import('./render/index.js');
    const t = R.polyhedraTable(); const rect = app.renderer.domElement.getBoundingClientRect();
    const list = [];
    for (let i = 0; i < t.n; i++) {
      if (!t.faceCount[i]) continue;
      const p = new THREE.Vector3(t.center[3 * i], t.center[3 * i + 1], t.center[3 * i + 2]);
      const s = p.clone().project(app.camera);
      const x = rect.left + (s.x + 1) / 2 * rect.width, y = rect.top + (1 - s.y) / 2 * rect.height;
      if (x < rect.left + 80 || x > rect.right - 80 || y < rect.top + 80 || y > rect.bottom - 80) continue;
      list.push({ i, key: t.key[i], d: p.distanceTo(app.camera.position), x, y, colour: t.topo.sublattice.colour[i] });
    }
    list.sort((a, b) => a.d - b.d);
    const A = list[0];
    const B = list.find((c) => Math.hypot(c.x - A.x, c.y - A.y) > 140 && c.colour !== A.colour);
    return { A, B };
  });

  const snap = (label) => page.evaluate(async ({ label, A, B, BAR }) => {
    const { general, fileBrowser } = await import('./state/store.js');
    const R = await import('./render/index.js'); const S = await import('./ui/SelectAndHighlightModule.js');
    const t = R.polyhedraTable(); const col = t.topo?.sublattice?.colour;
    const st = fileBrowser.selectedStructure; const own = st.polyhedraUserStyles ?? {};
    const drawn = [...Array(t.n).keys()].filter((i) => t.faceCount[i]);
    const keys = new Set(general.polyhedraSublatticePickKeys ?? []);
    const pickC = new Set(general.polyhedraSublatticePick ?? []);
    const keyHit = drawn.some((i) => keys.has(t.key[i]));
    const picking = pickC.size > 0 || keyHit;
    const problems = [];
    const near = (a, b) => Math.abs(a - b) < 1e-4;
    for (const i of drawn) {
      const f = t.focus[i];
      const mine = own[t.key[i]] ?? {};
      const isPicked = pickC.has(col?.[i]) || keys.has(t.key[i]);
      const expF = mine.alpha ?? (picking && !isPicked ? general.polyhedraSublatticeRestFaces : t.baseOpacity[i]);
      const expE = mine.edgeAlpha ?? (picking && !isPicked ? general.polyhedraSublatticeRestLines : t.baseEdgeOpacity[i]);
      if (!near(t.opacity[i], expF * f)) problems.push(`row ${i} face alpha ${t.opacity[i].toFixed(3)} != ${expF}`);
      if (!near(t.edgeOpacity[i], expE * f) && !(t.edgeColor[3 * i] < 0.01 && t.edgeColor[3 * i + 2] > 0.99)) problems.push(`row ${i} edge alpha ${t.edgeOpacity[i].toFixed(3)} != ${expE}`);
    }
    const ctrl = (id) => document.getElementById(id);
    const shown = (id) => ctrl(id)?.closest('.control-row')?.style.display !== 'none';
    if (shown('polyhedraSublatticeRestFaces') !== picking) problems.push(`rest controls shown=${shown('polyhedraSublatticeRestFaces')} while picking=${picking}`);
    if (Number(ctrl('polyhedraSublatticeRestFaces')?.value) !== Math.round(general.polyhedraSublatticeRestFaces * 100)) problems.push('Faces slider != setting');
    if (Number(ctrl('polyhedraSublatticeRestLines')?.value) !== Math.round(general.polyhedraSublatticeRestLines * 100)) problems.push('Lines slider != setting');
    const facesLabel = ctrl('polyhedraSublatticeRestFaces')?.closest('.control-row')?.querySelector('.slider-value')?.textContent;
    if (facesLabel !== `${Math.round(general.polyhedraSublatticeRestFaces * 100)} %`) problems.push(`Faces label "${facesLabel}"`);
    if (ctrl('polyhedraSublatticeRest')?.value !== general.polyhedraSublatticeRest) problems.push('rest select != setting');
    const pressed = [...document.querySelectorAll('#polyhedraSublatticeLegend .cv-polyhedra-sublattice-pick')].map((b, k) => (b.getAttribute('aria-pressed') === 'true' ? k : -1)).filter((k) => k >= 0);
    if (JSON.stringify(pressed) !== JSON.stringify([...pickC].sort())) problems.push(`names pressed ${JSON.stringify(pressed)} != pick ${JSON.stringify([...pickC])}`);
    // the selection bar's polyhedra Alpha against the first selected row as drawn
    const sel = S.getSelectionViewSets().polyhedra;
    const alphaRow = [...document.querySelectorAll('.si-row')].find((r) => r.querySelector('.si-row-label')?.textContent === 'Alpha' && r.closest('#' + BAR));
    const barAlpha = alphaRow ? Number(alphaRow.querySelector('input[type="number"]').value) : null;
    const summary = document.querySelector('.si-selbar-summary')?.textContent ?? '';
    if (sel.length && barAlpha !== null) {
      const r0 = sel[0];
      const drawnAlpha = t.focus[r0] > 0 ? t.opacity[r0] / t.focus[r0] : null;
      if (drawnAlpha !== null && Math.abs(barAlpha - drawnAlpha) > 0.006) problems.push(`selection bar Alpha ${barAlpha} != drawn ${drawnAlpha.toFixed(2)} (row ${r0})`);
    }
    // an open Structure-window editor of a polyhedron: its alpha as drawn
    for (const ed of document.querySelectorAll('.individual-polyhedron-row .poly-color-editor')) {
      if (ed.hidden) continue;
      const rowEl = ed.closest('.individual-polyhedron-row');
      const k = R.polyhedronIndexOfKey(rowEl.dataset.polyKey);
      const num = ed.querySelector('input[type="number"]');
      if (k >= 0 && num && t.focus[k] > 0 && Math.abs(Number(num.value) - t.opacity[k] / t.focus[k]) > 0.006) {
        problems.push(`row editor Alpha ${num.value} != drawn ${(t.opacity[k] / t.focus[k]).toFixed(2)} (row ${k})`);
      }
    }
    const note = document.querySelector('#polyhedraSublatticeLegend .cv-polyhedra-mode-note')?.textContent ?? '';
    const nKeys = drawn.filter((i) => keys.has(t.key[i])).length;
    if (nKeys && !new RegExp(`Picked from the selection: ${nKeys} polyhedr`).test(note)) problems.push(`note does not say ${nKeys} picked: "${note.slice(0, 120)}"`);
    if (!nKeys && /Picked from the selection/.test(note)) problems.push('note still names a selection pick');
    return {
      label, picking, pick: [...pickC], keys: nKeys, faces: general.polyhedraSublatticeRestFaces, lines: general.polyhedraSublatticeRestLines,
      A: { op: +(t.opacity[A.i] / t.focus[A.i]).toFixed(3), own: own[t.key[A.i]] ?? null }, B: { op: +(t.opacity[B.i] / t.focus[B.i]).toFixed(3), own: own[t.key[B.i]] ?? null },
      selected: sel.length, summary, barAlpha, problems,
    };
  }, { label, A: targets.A, B: targets.B, BAR });

  const slider = (id, v) => page.evaluate(({ id, v }) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input')); }, { id, v });
  const select = (id, v) => page.evaluate(({ id, v }) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change')); }, { id, v });
  const barAlpha = (v) => page.evaluate(({ v, BAR }) => {
    const row = [...document.querySelectorAll('.si-row')].find((r) => r.querySelector('.si-row-label')?.textContent === 'Alpha' && r.closest('#' + BAR));
    if (!row) return false;
    const s = row.querySelector('input[type="range"]'); s.value = String(v); s.dispatchEvent(new Event('input')); return true;
  }, { v, BAR });
  const openEditor = () => page.evaluate(() => {
    const row = document.querySelector('.individual-polyhedron-row.is-highlighted');
    const ed = row?.querySelector('.poly-color-editor');
    if (ed?.hidden) row.querySelector('[data-editor-button="color"]')?.click();
    return !!row && !row.querySelector('.poly-color-editor').hidden;
  });
  const steps = [];
  const step = async (label, fn, expect = () => true) => {
    const got = await fn();
    await page.waitForTimeout(800);
    const s = await snap(label);
    s.got = got;
    steps.push(s);
    H.check(`${label}: drawn, controls and selection bar agree${s.problems.length ? '' : ''}`, s.problems.length === 0 && expect(s),
      JSON.stringify({ A: s.A, B: s.B, bar: s.barAlpha, pick: s.pick, keys: s.keys, problems: s.problems.slice(0, 4), got }));
    return s;
  };

  // ---- 1. one cage selected and kept; the rest's sliders; the selection bar --------
  await step('select cage A', () => page.mouse.dblclick(targets.A.x, targets.A.y), (s) => s.selected === 1 && s.barAlpha === 0.5);
  await step('From selection', () => page.click('#polyhedraSublatticeFromSelection'), (s) => s.keys === 1 && s.A.op === 0.5 && s.B.op === 0.2);
  await step('Faces 35 %', () => slider('polyhedraSublatticeRestFaces', 35), (s) => s.B.op === 0.35);
  await step('Lines 70 %', () => slider('polyhedraSublatticeRestLines', 70));
  await step('select cage B (rest)', () => page.mouse.dblclick(targets.B.x, targets.B.y), (s) => s.barAlpha === 0.35);
  await step('Faces 15 %: the selection bar follows B as drawn', () => slider('polyhedraSublatticeRestFaces', 15), (s) => s.B.op === 0.15 && s.barAlpha === 0.15);
  await step('the bar\'s Alpha 0.9 on B: its own alpha', () => barAlpha(0.9), (s) => s.got === true && s.B.op === 0.9 && s.B.own?.alpha === 0.9);
  await step('Faces 30 %: B keeps its own alpha', () => slider('polyhedraSublatticeRestFaces', 30), (s) => s.B.op === 0.9);
  await step('a name adds its sublattice to the pick', () => page.click(`#polyhedraSublatticeLegend .cv-polyhedra-sublattice-pick >> nth=${targets.B.colour}`),
    (s) => JSON.stringify(s.pick) === `[${targets.B.colour}]` && s.keys === 1);
  await step('The rest: Grey', () => select('polyhedraSublatticeRest', 'grey'));
  await step('From selection with B selected: the pick is B', () => page.click('#polyhedraSublatticeFromSelection'), (s) => s.pick.length === 0 && s.keys === 1 && s.A.op === 0.3);
  await step('Show all', () => page.click('#polyhedraSublatticeShowAll'), (s) => !s.picking && s.A.op === 0.5);

  // ---- 2. the figure: a sublattice picked by name, a cage made solid ----------------
  await page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    fileBrowser.selectedStructure.polyhedraUserStyles = {};
    (await import('./ui/SelectAndHighlightModule.js')).clearAllHighlights();
    (await import('./render/index.js')).updatePolyhedraColors();
    const el = document.getElementById('polyhedraSublatticeRest'); el.value = 'tinted'; el.dispatchEvent(new Event('change'));
  });
  await step('pick A\'s sublattice by name: nothing selected', () => page.click(`#polyhedraSublatticeLegend .cv-polyhedra-sublattice-pick >> nth=${targets.A.colour}`),
    (s) => s.selected === 0 && s.A.op === 0.5 && s.B.op === 0.3);
  await step('select A', () => page.mouse.dblclick(targets.A.x, targets.A.y), (s) => s.barAlpha === 0.5);
  await step('the bar\'s Alpha 1: A solid', () => barAlpha(1), (s) => s.A.op === 1 && s.barAlpha === 1);
  await step('Faces 40 %', () => slider('polyhedraSublatticeRestFaces', 40), (s) => s.A.op === 1 && s.B.op === 0.4);
  await step('select B and open its row editor', async () => { await page.mouse.dblclick(targets.B.x, targets.B.y); await page.waitForTimeout(800); return openEditor(); },
    (s) => s.got === true && s.barAlpha === 0.4);
  await step('Faces 10 %: the bar and B\'s open editor follow', () => slider('polyhedraSublatticeRestFaces', 10), (s) => s.B.op === 0.1 && s.barAlpha === 0.1);
  await step('Lines 25 %', () => slider('polyhedraSublatticeRestLines', 25));
  await step('Grey', () => select('polyhedraSublatticeRest', 'grey'));
  await step('palette Earth tones', () => select('polyhedraSublatticePalette', 'earth'));
  await step('From selection (B)', () => page.click('#polyhedraSublatticeFromSelection'), (s) => s.keys === 1 && s.pick.length === 0 && s.B.op === 0.5 && s.A.op === 1);
  await step('Show all', () => page.click('#polyhedraSublatticeShowAll'), (s) => !s.picking);
  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
