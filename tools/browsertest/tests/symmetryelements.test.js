// Symmetry elements (ui/BackendPanel/symmetryElements.js,
// render/SymmetryElementsModule.js, the Symmetry panel's card).
//
// The arithmetic is pinned against the International Tables in
// tools/unittest/symmetryelements.test.mjs. This covers what only a browser
// can: the card switching families on (running moyo, symmetrising to the
// conventional cell first like the asymmetric unit), the scene group holding
// what the list says, hover/click highlighting, the elements going when the
// structure does, and - the part that would be quietly wrong otherwise - that
// the drawn elements belong to the atoms ON SCREEN: every operation an element
// carries maps the displayed structure onto itself, and atoms on special
// positions sit on the elements the tables put there. Also the drawing's
// economy: a cubic group with everything on is a handful of merged meshes,
// chips and toggles re-merge without recomputing, and a new tolerance keeps
// the chips the user set - also when it means a new group and a newly
// symmetrised cell. And the parts that explain and pick: the key lists exactly
// the group's symbols with the scene's glyphs, the chips and entries say the
// same in their tooltips, "Show only checked" draws just the ticked entries,
// and the legend option puts a legend on the scene that PNG and SVG exports
// draw (and only then).
//
// What is drawn first: the symbol view - one element for each part of the
// full Hermann-Mauguin symbol, the copy nearest the cell centre (P 2/m 2/m
// 2/m: three mirrors and three 2-folds through the middle of the cell). A part
// of the symbol draws everything along its direction instead (axes along it,
// planes containing it), View down turns the camera down that direction,
// Everything draws the whole cell (a busy one without its screws), and The
// symbol goes back; a new structure starts at the symbol again. In a cell that
// is not the conventional one, the parts still sit on the right directions.
//
// A structure that is not its conventional cell is not symmetrised behind the
// user's back: a 2x2x1 supercell asks, and Draw in this cell draws the group's
// elements through the supercell (every operation still maps the structure on
// screen onto itself, the glide letters still the conventional cell's), Make
// the conventional cell adds the sym_conv_ row as before, Cancel draws nothing.
// And the elements and the wedge belong to the atoms they were found for: a
// moved, hidden or deleted atom hides both (scene, legend, PNG and SVG) with a
// note and Recompute in the cards; the atoms back exactly brings them back,
// also on a fixed-cell trajectory, frame by frame, cheaply and without the
// note blinking; a changed cell still drops them.
'use strict';
const path = require('path');
const fs = require('fs');
const H = require('../harness');

const SRTIO3 = `SrTiO3 perovskite
1.0
3.905 0 0
0 3.905 0
0 0 3.905
Sr Ti O
1 1 3
Direct
0 0 0
0.5 0.5 0.5
0.5 0.5 0
0.5 0 0.5
0 0.5 0.5
`;

// fcc Cu as its one-atom primitive cell: has to be symmetrised to the
// four-atom cube before anything is drawn.
const CU_PRIMITIVE = `Cu fcc primitive
1.0
0 1.805 1.805
1.805 0 1.805
1.805 1.805 0
Cu
1
Direct
0 0 0
`;

// Rutile, P4_2/mnm: screw axes, an n-glide, -4 points - a key with every family.
const RUTILE = `TiO2 rutile
1.0
4.594 0 0
0 4.594 0
0 0 2.959
Ti O
2 4
Direct
0 0 0
0.5 0.5 0.5
0.305 0.305 0
0.695 0.695 0
0.805 0.195 0.5
0.195 0.805 0.5
`;

// Rutile as a 2x2x1 supercell: not its conventional cell, so the user is asked.
const RUTILE_221 = (() => {
  const sites = RUTILE.trim().split('\n').slice(8).map((line) => line.trim().split(/\s+/).map(Number));
  const ti = [];
  const o = [];
  for (const i of [0, 1]) {
    for (const j of [0, 1]) {
      sites.forEach((p, k) => (k < 2 ? ti : o).push([(p[0] + i) / 2, (p[1] + j) / 2, p[2]]));
    }
  }
  return ['TiO2 rutile 2x2x1', '1.0', '9.188 0 0', '0 9.188 0', '0 0 2.959', 'Ti O', `${ti.length} ${o.length}`,
    'Direct', ...[...ti, ...o].map((p) => p.map((v) => v.toFixed(6)).join(' ')), ''].join('\n');
})();

// SrTiO3 as a fixed-cell trajectory: frame 0 as loaded, frame 1 with Ti moved
// along c, frame 2 exactly frame 0 again (extended XYZ, Cartesian).
const SRTIO3_TRAJ = (() => {
  const a = 3.905;
  const frame = (tiZ) => ['5', `Lattice="${a} 0 0 0 ${a} 0 0 0 ${a}" Properties=species:S:1:pos:R:3`,
    'Sr 0 0 0', `Ti ${a / 2} ${a / 2} ${(tiZ * a).toFixed(6)}`, `O ${a / 2} ${a / 2} 0`, `O ${a / 2} 0 ${a / 2}`,
    `O 0 ${a / 2} ${a / 2}`].join('\n');
  return [frame(0.5), frame(0.55), frame(0.5), frame(0.56)].join('\n') + '\n';
})();

// fcc Cu written as its body-centred tetragonal cell, c a little longer than
// a√2: I4/mmm at a tight tolerance (and already its conventional cell), Fm-3m
// at a loose one - whose conventional cell is the 4-atom cube, so the
// tolerance change symmetrises to a new structure.
const CU_BCT = `Cu bct
1.0
2.553 0 0
0 2.553 0
0 0 3.625
Cu
2
Direct
0 0 0
0.5 0.5 0.5
`;

// Three different atoms at general positions: P1.
const TRICLINIC = `P1 test
1.0
4.1 0.2 0.3
0.4 5.2 0.1
0.2 0.3 6.3
C N O
1 1 1
Direct
0.11 0.23 0.37
0.52 0.71 0.13
0.83 0.42 0.66
`;

const SHOTS = process.env.CRYSVIZ_SYMEL_SHOTS || '';
const SHOT_PREFIX = process.env.CRYSVIZ_SYMEL_SHOT_PREFIX || '';

async function openSymmetry(page) {
  await page.evaluate(async () => {
    const pm = await import('./ui/panels/PanelManager.js');
    pm.openPanel('symmetry');
  });
  await page.waitForTimeout(1500); // wasm init + rebuild of the panel body
}

async function load(page, text, name) {
  await page.evaluate(async ({ text, name }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(text, name);
  }, { text, name });
  await page.waitForTimeout(2000);
}

/** The open "which cell?" question, or null. */
async function cellDialog(page) {
  return page.evaluate(() => {
    const modal = document.getElementById('confirmModal');
    if (!modal || modal.hidden) return null;
    return {
      title: document.getElementById('confirmModalTitle')?.textContent ?? '',
      message: document.getElementById('confirmModalMessage')?.textContent ?? '',
      choices: [...document.querySelectorAll('#confirmModalActions button')].map((b) => b.id),
    };
  });
}

/**
 * Click a family's switch. A structure that is not its conventional cell
 * asks first; `answer` is the button to press then (by default today's
 * behaviour before the question existed: make the conventional cell).
 */
async function toggle(page, id, { answer = 'symCellConventional' } = {}) {
  await H.clickById(page, id);
  await page.waitForTimeout(300);
  if (answer && await cellDialog(page)) await H.clickById(page, answer);
  await page.waitForTimeout(1500); // a symmetrise rebuilds the panel
}

/** "Show": 'symbol' (The symbol) or 'all' (Everything). */
async function showView(page, kind) {
  await page.evaluate((kind) => document.querySelector(`#symElResult [data-view="${kind}"]`).click(), kind);
  await page.waitForTimeout(300);
}

/** Click part `k` of the symbol: everything along its direction (again: back to the symbol). */
async function clickPart(page, k) {
  await page.evaluate((k) => document.querySelector(`#symElResult .sym-el-part[data-part="${k}"]`).click(), k);
  await page.waitForTimeout(300);
}

async function rowCount(page) {
  return page.evaluate(() => document.querySelectorAll('#objectTable tbody tr').length);
}

async function view(page, dir) {
  await page.evaluate(async (dir) => {
    const v = await import('./ui/WindowAndSceneControls.js');
    v.setViewDirection(dir, { refit: true });
    (await import('./render/index.js')).requestRender();
  }, dir);
  await page.waitForTimeout(600);
}

// Screenshots for a human to look at (CRYSVIZ_SYMEL_SHOTS=<dir>): small atoms
// and a closer camera, so the elements rather than the atoms fill the frame,
// plus the Symmetry window itself.
async function shot(page, name, { zoom = 1.3 } = {}) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await H.setSlider(page, 'atomSize', 0.2);
  const bonds = await page.evaluate(() => document.getElementById('showBonds')?.checked);
  if (bonds) await H.clickById(page, 'showBonds');
  await page.evaluate(async (zoom) => {
    const { app } = await import('./state/store.js');
    app.camera.zoom *= zoom;
    app.camera.updateProjectionMatrix();
    (await import('./render/index.js')).requestRender();
  }, zoom);
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `${SHOT_PREFIX}${name}.png`), clip: H.CANVAS_CLIP });
  const panel = await page.$('.cv-panel[data-panel-id="symmetry"]');
  if (panel) {
    await page.evaluate(() => document.getElementById('symElCard')?.scrollIntoView({ block: 'start' }));
    await panel.screenshot({ path: path.join(SHOTS, `${SHOT_PREFIX}${name}_panel.png`) });
  }
  await page.evaluate(async (zoom) => {
    const { app } = await import('./state/store.js');
    app.camera.zoom /= zoom;
    app.camera.updateProjectionMatrix();
  }, zoom);
  if (bonds) await H.clickById(page, 'showBonds');
}

/** What the card and the scene say right now. */
async function state(page) {
  return page.evaluate(async () => {
    const { groups, app, fileBrowser } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const group = groups.symmetryElementsGroup;
    const checks = ['symElPlanesChk', 'symElAxesChk', 'symElInversionChk']
      .map((id) => !!document.getElementById(id)?.checked);
    const box = document.getElementById('symElResult');
    const drawnIds = render.drawnSymmetryElements();
    const familyOf = new Map((model?.elements ?? []).map((e) => [e.id, e.family]));
    const byFamily = {};
    for (const id of drawnIds) byFamily[familyOf.get(id)] = (byFamily[familyOf.get(id)] || 0) + 1;
    return {
      hasModel: !!model,
      hm: model?.info?.hm ?? null,
      inScene: !!group && app.scene.children.includes(group),
      drawn: drawnIds.length,
      byFamily,
      stats: render.symmetryElementsDrawStats(),
      families: render.symmetryElementFamilies(),
      checks,
      boxHidden: box?.hidden ?? true,
      rows: box ? box.querySelectorAll('.sym-el-row').length : 0,
      rowIds: box ? [...box.querySelectorAll('.sym-el-row')].reduce((n, r) => n + r.dataset.ids.split(' ').length, 0) : 0,
      groupsListed: box ? [...box.querySelectorAll('.sym-el-group')].map((g) => g.dataset.family) : [],
      text: box ? box.textContent.replace(/\s+/g, ' ').trim() : '',
      entries: box ? [...box.querySelectorAll('.sym-el-row')].map((r) => `${r.querySelector('.sym-el-symbol')
        .textContent} ${r.querySelector('.sym-el-locus').textContent}`) : [],
      chips: box ? [...box.querySelectorAll('.sym-el-chip')].map((c) => `${c.textContent.trim()}:${c.getAttribute('aria-pressed')}`) : [],
      status: document.getElementById('calcResult')?.textContent.trim() ?? '',
      structureName: fileBrowser.fileData[fileBrowser.selectedRowIndex]?.name ?? '',
      atoms: fileBrowser.selectedStructure?.atoms?.length ?? 0,
      view: render.symmetryView(),
      full: model?.symbol?.full ?? null,
      tiles: box ? [...box.querySelectorAll('.sym-el-part')].map((t) => t.querySelector('.sym-el-part-text').textContent) : [],
      pressedTile: box ? [...box.querySelectorAll('.sym-el-part[aria-pressed="true"]')].map((t) => t.dataset.part) : [],
      viewPressed: box ? [...box.querySelectorAll('[data-view][aria-pressed="true"]')].map((b) => b.dataset.view) : [],
      parts: (model?.symbol?.parts ?? []).map((part) => ({
        text: part.text, direction: part.direction, ids: part.ids, along: part.along,
      })),
      drawnIds: [...drawnIds].sort(),
    };
  });
}

/**
 * Every operation of every drawn element maps the structure on screen onto
 * itself, and the named special positions coincide with element points.
 * Returns failures as strings.
 */
async function elementsFitAtoms(page) {
  return page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const s = fileBrowser.selectedStructure;
    const wrap = (v) => ((v % 1) + 1) % 1;
    const same = (a, b) => a.every((v, k) => { const d = wrap(v - b[k] + 1e-7); return d < 2e-4 || d > 1 - 2e-4; });
    const parse = (xyz) => xyz.split(',').map((part) => {
      const c = [0, 0, 0];
      let t = 0;
      for (const term of part.replace(/-/g, '+-').split('+').filter(Boolean)) {
        const m = term.match(/^(-?)(\d*)([xyz])$/);
        if (m) c['xyz'.indexOf(m[3])] += (m[1] ? -1 : 1) * (m[2] ? Number(m[2]) : 1);
        else { const [n, d] = term.split('/'); t += Number(n) / (d ? Number(d) : 1); }
      }
      return { c, t };
    });
    const failures = [];
    let checked = 0;
    for (const e of model.elements) {
      for (const xyz of e.operations) {
        const rows = parse(xyz);
        s.atoms.forEach((atom, i) => {
          const p = atom.position;
          const q = rows.map(({ c, t }) => c[0] * p[0] + c[1] * p[1] + c[2] * p[2] + t);
          const hit = s.atoms.some((other, j) => s.elements[j] === s.elements[i] && same(other.position, q));
          checked += 1;
          if (!hit && failures.length < 5) failures.push(`${e.text}: ${xyz} sends atom ${i} nowhere`);
        });
      }
    }
    return { failures, checked };
  });
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  await H.loadDefaultStructure(page);
  await openSymmetry(page);

  // --- the card -------------------------------------------------------------
  const card = await page.evaluate(() => {
    const titles = [...document.querySelectorAll('#cvPanelBody-symmetry .sym-card-title')]
      .map((t) => t.textContent.trim());
    return {
      titles,
      labels: ['symElPlanesChk', 'symElAxesChk', 'symElInversionChk']
        .map((id) => document.querySelector(`label[for="${id}"]`)?.textContent.replace(/\s+/g, ' ').trim()),
      opacity: Number(document.getElementById('symElOpacityInput')?.value),
    };
  });
  H.check('Symmetry panel has a "Symmetry elements" card', card.titles.includes('Symmetry elements'),
    card.titles.join(' | '));
  H.check('one toggle per family', card.labels.join(' / ')
    === 'Mirror & glide planes / Rotation & screw axes / Inversion centres & rotoinversions', card.labels.join(' / '));
  const s0 = await state(page);
  H.check('everything starts off: no model, no group, list hidden',
    !s0.hasModel && !s0.inScene && s0.checks.every((c) => !c) && s0.boxHidden, JSON.stringify(s0.checks));
  H.check('plane opacity slider starts at the stored value', Math.abs(card.opacity - 0.16) < 1e-9, String(card.opacity));

  const blank = await H.shotCanvas(page, 'symel_off');

  // --- YBCO (Pmmm): planes first ------------------------------------------
  await toggle(page, 'symElPlanesChk');
  const p = await state(page);
  H.check('switching planes on runs moyo and holds Pmmm elements', p.hasModel && p.hm === 'Pmmm', p.hm);
  H.check('YBCO is symmetrised to the conventional cell first, and the status says so',
    /^sym_conv_/.test(p.structureName) && /symmetris/i.test(p.status), `${p.structureName} / ${p.status}`);
  H.check('only the planes family is drawn, and its box is ticked',
    p.inScene && p.families.planes && !p.families.axes && p.checks[0] && !p.checks[1]
      && Object.keys(p.byFamily).join() === 'planes', JSON.stringify(p.byFamily));
  // The start: the symbol, in full P 2/m 2/m 2/m - with only the planes on,
  // its three mirrors, the ones through the middle of the cell.
  H.check('it starts at the symbol: P 2/m 2/m 2/m as three parts, "The symbol" pressed',
    p.view.kind === 'symbol' && p.full === 'P 2/m 2/m 2/m' && p.tiles.join(' ') === '2/m 2/m 2/m'
      && p.viewPressed.join() === 'symbol' && /in full is P 2\/m 2\/m 2\/m/.test(p.text),
    JSON.stringify({ view: p.view, full: p.full, tiles: p.tiles, pressed: p.viewPressed }));
  const symbolPlanes = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const byId = new Map(model.elements.map((e) => [e.id, e]));
    return render.drawnSymmetryElements().map((id) => byId.get(id).text).sort();
  });
  H.check('...drawing one mirror per part, through the cell centre (3 of the 9)',
    p.drawn === 3 && symbolPlanes.join(' | ') === 'm ⊥ [001] at z=½ | m ⊥ [010] at y=½ | m ⊥ [100] at x=½',
    symbolPlanes.join(' | '));
  await showView(page, 'all');
  const pAll = await state(page);
  // Pmmm: mirrors at 0, ½, 1 along each axis = 9 planes, all of them m.
  H.check('Everything: Pmmm draws its 9 mirror planes', pAll.byFamily.planes === 9 && pAll.view.kind === 'all'
    && pAll.viewPressed.join() === 'all', String(pAll.byFamily.planes));
  Object.assign(p, pAll);
  H.check('the list has one entry per distinct plane, covering every drawn copy',
    p.rows === 6 && p.rowIds === p.drawn && p.groupsListed.join() === 'planes', `${p.rows} rows / ${p.rowIds} ids`);
  H.check('and names them as the tables do', p.entries.includes('m ⊥ [001] at z=0') && /×2/.test(p.text),
    p.entries.join(' | '));

  const planeMeshes = await page.evaluate(async () => {
    const { groups } = await import('./state/store.js');
    return groups.symmetryElementsGroup.children.filter((m) => m.isMesh).map((m) => ({
      part: m.userData.symPart, tint: m.userData.symTint, ids: m.userData.symIds.length,
      tris: m.geometry.getAttribute('position').count / 3,
      opacity: m.material.opacity, transparent: m.material.transparent, depthWrite: m.material.depthWrite,
    }));
  });
  const face = planeMeshes.find((m) => m.part === 'face');
  H.check('planes: ONE translucent face mesh that does not write depth, plus one opaque outline mesh',
    planeMeshes.length === 2 && !!face && face.ids === 9 && face.tris >= 18 && face.transparent
      && face.depthWrite === false && planeMeshes.some((m) => m.part === 'solid' && m.opacity === 1 && m.ids === 9),
    JSON.stringify(planeMeshes));

  // --- axes and inversion ----------------------------------------------------
  await toggle(page, 'symElAxesChk');
  await toggle(page, 'symElInversionChk');
  const all = await state(page);
  H.check('all three families drawn and listed',
    all.byFamily.planes === 9 && all.byFamily.axes > 0 && all.byFamily.inversion > 0
      && all.groupsListed.join() === 'planes,axes,inversion' && all.checks.every(Boolean), JSON.stringify(all.byFamily));
  H.check('Pmmm: 2-fold axes and 27 inversion centres',
    all.entries.some((e) => e.startsWith('2 ∥ [001] at')) && all.byFamily.inversion === 27,
    `${all.byFamily.inversion} centres`);
  H.check('a quiet group hides nothing: every chip pressed', all.chips.length > 0
    && all.chips.every((c) => c.endsWith(':true')), all.chips.join(' '));
  H.check('no second symmetrised copy for the second and third family',
    all.structureName === p.structureName, all.structureName);

  // --- the three views on YBCO, every family on -------------------------------
  await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    window.__symelCamera = { position: app.camera.position.clone(), up: app.camera.up.clone(),
      target: app.controls.target.clone(), zoom: app.camera.zoom };
  });
  await showView(page, 'symbol');
  const sym = await state(page);
  const partOk = sym.parts.length === 3 && sym.parts.every((part) => part.ids.length === 2);
  H.check('The symbol: one element per part - its 2-fold axis and its mirror - six in all, nothing else',
    sym.view.kind === 'symbol' && partOk && sym.drawn === 6
      && sym.drawnIds.join() === sym.parts.flatMap((part) => part.ids).sort().join()
      && sym.byFamily.planes === 3 && sym.byFamily.axes === 3 && !sym.byFamily.inversion,
    JSON.stringify({ drawn: sym.drawn, byFamily: sym.byFamily, parts: sym.parts.map((x) => x.ids.length) }));
  const symLegend = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const legend = await import('./ui/SymmetryLegendWidget.js');
    legend.setSymmetryLegendEnabled(true);
    const rows = [...document.querySelectorAll('.symel-legend-row')].map((r) => r.dataset.symbol);
    const drawn = render.drawnSymmetrySymbols();
    legend.setSymmetryLegendEnabled(false);
    return { rows, drawn };
  });
  H.check('...and the legend lists just what it draws', symLegend.rows.join(' ') === 'm 2'
    && symLegend.rows.join(' ') === symLegend.drawn.join(' '), JSON.stringify(symLegend));
  const zPart = sym.parts.findIndex((part) => part.direction.join() === '0,0,1');
  await clickPart(page, zPart);
  const along = await state(page);
  const alongKinds = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const byId = new Map(model.elements.map((e) => [e.id, e]));
    return render.drawnSymmetryElements().map((id) => byId.get(id))
      .map((e) => (e.family === 'planes' ? `m⊥${e.direction.join('')}` : `${e.symbol}∥${e.direction.join('')}`));
  });
  H.check('a part of the symbol: everything along its direction - the 2-folds along [001], the planes containing it',
    along.view.kind === 'direction' && along.view.part === zPart && along.pressedTile.join() === String(zPart)
      && along.viewPressed.length === 0 && along.drawn === 15
      && along.drawnIds.join() === [...along.parts[zPart].along].sort().join()
      && alongKinds.every((k) => k === '2∥001' || k === 'm⊥100' || k === 'm⊥010')
      && /Along \[001\]/.test(along.text) && /Not drawn here: 2 planes and 8 axes across it, and the inversion centres/.test(along.text),
    JSON.stringify({ view: along.view, drawn: along.drawn, kinds: [...new Set(alongKinds)], text: along.text.slice(0, 400) }));
  const cameraDown = await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const before = app.camera.zoom;
    document.querySelector('#symElResult [data-action="view-down"]').click();
    const dir = app.camera.position.clone().sub(app.controls.target).normalize();
    const c = model.lattice[2];
    const len = Math.hypot(...c);
    return { cos: (dir.x * c[0] + dir.y * c[1] + dir.z * c[2]) / len, zoomKept: app.camera.zoom === before };
  });
  H.check('View down [001] turns the camera to look straight down c, keeping the zoom',
    cameraDown.cos > 0.9999 && cameraDown.zoomKept, JSON.stringify(cameraDown));
  if (SHOTS) await shot(page, 'pmmm_ybco_down_001', { zoom: 1 });
  await clickPart(page, zPart);
  const backToSymbol = await state(page);
  H.check('the same part again goes back to the symbol', backToSymbol.view.kind === 'symbol'
    && backToSymbol.drawn === 6 && backToSymbol.pressedTile.length === 0, JSON.stringify(backToSymbol.view));
  await showView(page, 'all');
  const everything = await state(page);
  H.check('Everything draws the whole cell again: 9 planes, every axis and centre',
    everything.view.kind === 'all' && everything.drawn === all.drawn && everything.byFamily.planes === 9
      && everything.byFamily.inversion === 27, `${everything.drawn} vs ${all.drawn}`);
  // The camera back where it was before View down.
  await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    const saved = window.__symelCamera;
    app.camera.position.copy(saved.position);
    app.camera.up.copy(saved.up);
    app.controls.target.copy(saved.target);
    app.camera.zoom = saved.zoom;
    app.camera.updateProjectionMatrix();
    app.controls.update();
    (await import('./render/index.js')).requestRender();
  });
  await page.waitForTimeout(600);

  const fit = await elementsFitAtoms(page);
  H.check('every operation of every element maps the structure on screen onto itself',
    fit.failures.length === 0 && fit.checked > 0, `${fit.checked} checks; ${fit.failures.join(' | ')}`);

  const withElements = await H.shotCanvas(page, 'symel_on');
  H.check('the elements draw something on the canvas',
    H.nonUniformFraction(withElements) > H.nonUniformFraction(blank),
    `${H.nonUniformFraction(blank).toFixed(4)} -> ${H.nonUniformFraction(withElements).toFixed(4)}`);
  await view(page, [1, 0.6, 0.45]);
  await shot(page, 'pmmm_ybco_all', { zoom: 1 });

  // --- hover / click highlight ---------------------------------------------
  const hover = await page.evaluate(async () => {
    const { groups } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const row = [...document.querySelectorAll('#symElResult .sym-el-row')]
      .find((r) => r.closest('.sym-el-group')?.dataset.family === 'axes');
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const ids = row.dataset.ids.split(' ');
    const highlighted = render.highlightedSymmetryElements();
    // The base meshes dim; the picked elements are merged into an overlay
    // drawn at full strength on top.
    const root = groups.symmetryElementsGroup;
    const overlay = root.userData.overlay.children;
    const lit = overlay.filter((m) => m.userData.symPart === 'solid').map((m) => m.material.opacity);
    const litIds = [...new Set(overlay.flatMap((m) => m.userData.symIds))].sort();
    const dim = root.children.filter((m) => m.isMesh && m.userData.symPart === 'solid').map((m) => m.material.opacity);
    const overlayExact = litIds.join(' ') === [...ids].sort().join(' ');
    row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    const after = render.highlightedSymmetryElements().length;
    // A click pins it past the pointer leaving. A second click releases the
    // pin (the pointer is still on the entry, so it stays lit until it leaves).
    row.click();
    row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    const pinned = render.highlightedSymmetryElements().join(' ') === ids.join(' ')
      && row.classList.contains('is-pinned');
    row.click();
    row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    const released = render.highlightedSymmetryElements().length === 0 && !row.classList.contains('is-pinned');
    return { ids, highlighted, lit, dim, after, pinned, released, overlayExact };
  });
  H.check('hovering an entry highlights exactly its elements',
    hover.highlighted.join(' ') === hover.ids.join(' '), `${hover.highlighted.length} of ${hover.ids.length}`);
  H.check('...drawn at full strength in an overlay holding exactly them, while the rest dim',
    hover.lit.length > 0 && hover.lit.every((o) => o === 1) && hover.dim.length > 0 && hover.dim.every((o) => o < 0.5)
      && hover.overlayExact, `lit ${hover.lit.slice(0, 3)} dim ${hover.dim.slice(0, 3)} exact ${hover.overlayExact}`);
  H.check('leaving the entry clears the highlight', hover.after === 0, String(hover.after));
  H.check('a click pins the highlight, a second click releases it', hover.pinned && hover.released,
    JSON.stringify({ pinned: hover.pinned, released: hover.released }));

  await page.evaluate(() => {
    const row = [...document.querySelectorAll('#symElResult .sym-el-row')]
      .find((r) => r.closest('.sym-el-group')?.dataset.family === 'axes');
    row.click();
  });
  await page.waitForTimeout(400);
  await shot(page, 'pmmm_ybco_highlight', { zoom: 1 });
  await page.evaluate(() => {
    const row = document.querySelector('#symElResult .sym-el-row.is-pinned');
    row?.click();
    row?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
  });

  // --- plane opacity --------------------------------------------------------
  await H.setSlider(page, 'symElOpacityInput', 0.5);
  const opacity = await page.evaluate(async () => {
    const { groups, general } = await import('./state/store.js');
    const faces = groups.symmetryElementsGroup.children.filter((m) => m.isMesh && m.userData.symPart === 'face');
    return { stored: general.symmetryPlaneOpacity, faces: [...new Set(faces.map((m) => m.material.opacity))] };
  });
  H.check('the opacity slider repaints the plane faces in place',
    opacity.stored === 0.5 && opacity.faces.length === 1 && opacity.faces[0] === 0.5, JSON.stringify(opacity));
  await H.setSlider(page, 'symElOpacityInput', 0.16);

  // --- vector SVG export: the elements as vector shapes ----------------------
  const svg = await page.evaluate(async () => {
    const { captureSceneToSvg } = await import('./render/index.js');
    try {
      const text = await (await captureSceneToSvg({ width: 640, height: 480, structure: 'vector' })).text();
      const count = (re) => (text.match(re) || []).length;
      return {
        ok: true, svg: text.startsWith('<?xml') || text.includes('<svg'), atoms: count(/class="atom/g),
        faces: count(/class="symel-face"/g), lines: count(/class="symel-line"/g),
        glyphs: count(/class="symel-glyph"/g), balls: count(/class="symel-ball"/g),
        labelled: /inkscape:label="m ⊥ \[001\] at z=0"/.test(text),
      };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  });
  H.check('vector SVG export draws the elements: plane faces, outlines and axes, symbols, centres',
    svg.ok && svg.svg && svg.atoms > 0 && svg.faces >= 9 && svg.lines > 0 && svg.glyphs > 0 && svg.balls > 0
      && svg.labelled, JSON.stringify(svg));

  // --- family off -------------------------------------------------------------
  await toggle(page, 'symElPlanesChk');
  const noPlanes = await state(page);
  H.check('switching a family off removes it from scene and list, keeps the others',
    !noPlanes.byFamily.planes && noPlanes.byFamily.axes > 0 && noPlanes.groupsListed.join() === 'axes,inversion',
    JSON.stringify(noPlanes.byFamily));

  // --- a cubic structure: elements go with the structure they belong to ------
  await load(page, SRTIO3, 'SrTiO3');
  await page.evaluate(async () => (await import('./core/crystal-viewer.js')).updateVisualization({}));
  await openSymmetry(page);
  const switched = await state(page);
  H.check('loading another structure drops the elements, unticks the boxes and hides the list',
    !switched.hasModel && !switched.inScene && switched.checks.every((c) => !c) && switched.boxHidden,
    JSON.stringify({ model: switched.hasModel, scene: switched.inScene, checks: switched.checks }));

  await toggle(page, 'symElAxesChk');
  const cubicStart = await state(page);
  H.check('a new structure starts at the symbol again: P 4/m -3 2/m, its 4, 3 and 2 through the cell centre',
    cubicStart.view.kind === 'symbol' && cubicStart.full === 'P 4/m -3 2/m'
      && cubicStart.tiles.join(' ') === '4/m -3 2/m' && cubicStart.drawn === 3 && cubicStart.byFamily.axes === 3,
    JSON.stringify({ view: cubicStart.view, full: cubicStart.full, drawn: cubicStart.drawn }));
  H.check('...the busy-cell rule leaves the symbol alone: no chip off, no "Hidden" note',
    cubicStart.chips.every((c) => c.endsWith(':true')) && !/Hidden:/.test(cubicStart.text), cubicStart.chips.join(' '));
  await showView(page, 'all');
  const cubic = await state(page);
  const cubicCounts = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const els = render.symmetryElementsModel().elements;
    const count = (pred) => els.filter(pred).length;
    return {
      four: count((e) => e.symbol === '4'),
      three: count((e) => e.symbol === '3'),
      twos: count((e) => e.symbol === '2'),
      twoOne: count((e) => e.symbol === '2_1'),
      mirrors: count((e) => e.symbol === 'm'),
    };
  });
  H.check('SrTiO3 is Pm-3m with 15 four-fold and 4 three-fold axes in the cell',
    cubic.hm === 'Pm-3m' && cubicCounts.four === 15 && cubicCounts.three === 4, JSON.stringify({ hm: cubic.hm, ...cubicCounts }));
  const cubicFit = await elementsFitAtoms(page);
  H.check('Pm-3m elements fit the perovskite on screen', cubicFit.failures.length === 0, cubicFit.failures.join(' | '));

  // A cubic cell is busy: its screw axes start hidden, said in words, and one
  // chip brings a kind back.
  H.check('Everything leaves out a busy cell\'s screw axes, and the card says so',
    cubic.chips.includes('2₁:false') && cubic.chips.includes('3₁:false') && cubic.chips.includes('4:true')
      && /Hidden: .*2₁/.test(cubic.text), cubic.chips.join(' '));
  H.check('only the shown kinds are drawn', cubic.drawn === cubicCounts.four + cubicCounts.three
    + cubicCounts.twos, `${cubic.drawn} drawn`);
  // A hidden kind's entry has nothing on screen: hovering it lights nothing
  // and dims nothing.
  const hiddenHover = await page.evaluate(async () => {
    const { groups } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const row = [...document.querySelectorAll('#symElResult .sym-el-row.is-hidden')]
      .find((r) => r.querySelector('.sym-el-symbol').textContent === '2₁');
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const root = groups.symmetryElementsGroup;
    const out = {
      found: !!row,
      highlighted: render.highlightedSymmetryElements().length,
      overlay: root.userData.overlay.children.length,
      base: root.children.filter((m) => m.isMesh).map((m) => m.material.opacity),
    };
    row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    return out;
  });
  H.check('hovering the entry of a chip-hidden kind lights nothing and dims nothing',
    hiddenHover.found && hiddenHover.highlighted === 0 && hiddenHover.overlay === 0
      && hiddenHover.base.every((o) => o === 1), JSON.stringify(hiddenHover));

  // Chips only re-merge what is already worked out: the elements stay the
  // same objects, and an element's shape is built once, however often its
  // chip goes off and on.
  const chip = async (label) => {
    await page.evaluate((label) => [...document.querySelectorAll('#symElResult .sym-el-chip')]
      .find((c) => c.textContent.trim() === label).click(), label);
    await page.waitForTimeout(300);
  };
  await page.evaluate(async () => {
    window.__symelElements = (await import('./render/index.js')).symmetryElementsModel().elements;
  });
  await chip('2₁');
  const withScrews = await state(page);
  H.check('clicking a hidden chip draws that kind', withScrews.chips.includes('2₁:true')
    && withScrews.drawn === cubic.drawn + cubicCounts.twoOne, `${cubic.drawn} -> ${withScrews.drawn}`);
  H.check('...with its subscripts in a text mesh of its own tint',
    await page.evaluate(async () => {
      const { groups } = await import('./state/store.js');
      const text = groups.symmetryElementsGroup.children.find((m) => m.userData.symPart === 'text'
        && m.userData.symTint === 'axis');
      const els = (await import('./render/index.js')).symmetryElementsModel().elements;
      return !!text && text.userData.symIds.every((id) => els.find((e) => e.id === id).screw > 0);
    }));
  await chip('2₁');
  await chip('2₁');
  await chip('2₁');
  const reuse = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    return { same: render.symmetryElementsModel().elements === window.__symelElements,
      stats: render.symmetryElementsDrawStats() };
  });
  H.check('chips re-merge without recomputing: same elements, no shape built twice',
    reuse.same && reuse.stats.shapeBuilds === withScrews.stats.shapeBuilds
      && reuse.stats.merges === withScrews.stats.merges + 3, JSON.stringify({ before: withScrews.stats, after: reuse.stats }));

  // A new tolerance recomputes (it can mean a new group) - once, with the
  // families and the user's own chip choices kept.
  await chip('4');
  const tolBefore = await state(page);
  await page.evaluate(() => {
    const input = document.getElementById('symTolInput');
    window.__symelTol = input.value;
    input.value = String(Number(input.value) * 2);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(800);
  const tolAfter = await state(page);
  H.check('a tolerance change keeps the families and the chips the user set, in one rebuild',
    tolAfter.hm === 'Pm-3m' && tolAfter.chips.join(' ') === tolBefore.chips.join(' ') && tolAfter.chips.includes('4:false')
      && JSON.stringify(tolAfter.families) === JSON.stringify(tolBefore.families)
      && tolAfter.stats.merges === tolBefore.stats.merges + 1 && tolAfter.drawn === tolBefore.drawn,
    JSON.stringify({ chips: tolAfter.chips, merges: [tolBefore.stats.merges, tolAfter.stats.merges] }));
  const hiddenListed = (tolAfter.text.match(/Hidden: ([^—;]*)/)?.[1] ?? '').split(',').map((t) => t.trim());
  H.check('...and the note lists it with the busy-cell defaults',
    hiddenListed.includes('4') && hiddenListed.includes('3₁') && /busy cell/.test(tolAfter.text),
    tolAfter.text.slice(0, 200));
  await page.evaluate(() => {
    const input = document.getElementById('symTolInput');
    input.value = window.__symelTol;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(800);
  await chip('4');
  // Colours come from the theme (ThemeManager mirrors --symel-*), not from
  // literals in the module.
  const tint = await page.evaluate(async () => {
    const { groups } = await import('./state/store.js');
    const token = getComputedStyle(document.documentElement).getPropertyValue('--symel-axis-color').trim();
    const axis = groups.symmetryElementsGroup.children.find((m) => m.isMesh && m.userData.symTint === 'axis');
    return { token: token.toLowerCase(), hex: `#${axis.material.color.getHexString()}` };
  });
  H.check('axes are painted the theme\'s --symel-axis-color', !!tint.token && tint.hex === tint.token,
    `${tint.token} vs ${tint.hex}`);

  await view(page, [1, 0.62, 0.42]);
  await shot(page, 'pm3m_srtio3_axes');
  if (SHOTS) {
    await page.evaluate(async () => (await import('./ui/ThemeManager.js')).applyTheme('default', 'dark'));
    await page.waitForTimeout(1500);
    await toggle(page, 'symElPlanesChk');
    await toggle(page, 'symElInversionChk');
    await shot(page, 'pm3m_srtio3_dark');
    await toggle(page, 'symElPlanesChk');
    await toggle(page, 'symElInversionChk');
    await page.evaluate(async () => (await import('./ui/ThemeManager.js')).applyTheme('default', 'light'));
    await page.waitForTimeout(1000);
  }
  await toggle(page, 'symElPlanesChk');
  await toggle(page, 'symElInversionChk');
  await shot(page, 'pm3m_srtio3_all');
  await view(page, [0.0001, 0.0001, 1]);
  await toggle(page, 'symElPlanesChk');
  await shot(page, 'pm3m_srtio3_down_c');

  // --- a primitive cell: symmetrised, then elements on the conventional one --
  await load(page, CU_PRIMITIVE, 'Cu_fcc_primitive');
  await openSymmetry(page);
  await toggle(page, 'symElInversionChk');
  const cu = await state(page);
  H.check('fcc Cu primitive: symmetrised to the 4-atom cube, Fm-3m',
    cu.hm === 'Fm-3m' && cu.atoms === 4 && /^sym_conv_/.test(cu.structureName), `${cu.hm} ${cu.atoms} ${cu.structureName}`);
  const cuSites = await page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const points = render.symmetryElementsModel().elements.filter((e) => e.symbol === '-3').map((e) => e.point);
    const wrap = (v) => ((v % 1) + 1) % 1;
    return fileBrowser.selectedStructure.atoms.every((a) => points.some((q) =>
      q.every((v, k) => { const d = wrap(v - a.position[k] + 1e-7); return d < 1e-4 || d > 1 - 1e-4; })));
  });
  H.check('every Cu atom sits on a -3 centre (4a, m-3m)', cuSites);
  const cuFit = await elementsFitAtoms(page);
  H.check('Fm-3m elements fit the symmetrised structure', cuFit.failures.length === 0, cuFit.failures.join(' | '));

  // Everything on: hundreds of elements, a handful of draw calls. (One mesh
  // per element part used to be ~780 here.)
  await toggle(page, 'symElPlanesChk');
  await toggle(page, 'symElAxesChk');
  await showView(page, 'all');
  const cuDefault = await state(page);
  for (const label of cuDefault.chips.filter((c) => c.endsWith(':false')).map((c) => c.split(':')[0])) {
    await page.evaluate((label) => [...document.querySelectorAll('#symElResult .sym-el-chip')]
      .find((c) => c.textContent.trim() === label).click(), label);
    await page.waitForTimeout(200);
  }
  const cuAll = await state(page);
  const cuHover = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const row = [...document.querySelectorAll('#symElResult .sym-el-row')]
      .find((r) => r.querySelector('.sym-el-symbol').textContent === '4₂');
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const stats = render.symmetryElementsDrawStats();
    row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    return stats;
  });
  H.check('Fm-3m with every family and every chip on draws in at most 10 meshes',
    cuAll.drawn > 500 && cuAll.chips.every((c) => c.endsWith(':true')) && cuAll.stats.drawCalls <= 10,
    `${cuAll.drawn} elements in ${cuAll.stats.drawCalls} meshes (busy default: ${cuDefault.drawn} in ${cuDefault.stats.drawCalls})`);
  H.check('...and a highlight adds a small overlay, not a mesh per element',
    cuHover.overlay > 0 && cuHover.overlay <= 4 && cuHover.base === cuAll.stats.base, JSON.stringify(cuHover));
  console.log(`  [info] Fm-3m draw calls: busy default ${cuDefault.stats.drawCalls} for ${cuDefault.drawn} elements, `
    + `all chips ${cuAll.stats.drawCalls} for ${cuAll.drawn}`);

  // --- rutile: the key, the tooltips, picking, the legend --------------------
  await load(page, RUTILE, 'rutile');
  await openSymmetry(page);
  await toggle(page, 'symElPlanesChk');
  await toggle(page, 'symElAxesChk');
  await toggle(page, 'symElInversionChk');
  const rutileStart = await state(page);
  H.check('rutile starts at P 4₂/m 2₁/n 2/m: 4₂ and m, 2₁ and n, 2 and m, one each',
    rutileStart.view.kind === 'symbol' && rutileStart.tiles.join(' ') === '4₂/m 2₁/n 2/m' && rutileStart.drawn === 6
      && rutileStart.parts.map((part) => part.direction.join('')).join(' ') === '001 100 1-10',
    JSON.stringify({ tiles: rutileStart.tiles, drawn: rutileStart.drawn }));
  // Hovering a part of the symbol lights what it names: its one of each in The
  // symbol, every drawn copy in Everything (both n-glides across [100]).
  const hoverTile = () => page.evaluate(async () => {
    const render = await import('./render/index.js');
    const els = new Map(render.symmetryElementsModel().elements.map((e) => [e.id, e]));
    const tile = document.querySelector('#symElResult .sym-el-part[data-part="1"]');
    tile.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const lit = render.highlightedSymmetryElements().map((id) => els.get(id));
    tile.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    const named = (e) => e.direction?.join() === '1,0,0' && (e.symbol === 'n' || e.symbol === '2_1');
    const drawnNamed = render.drawnSymmetryElements().filter((id) => named(els.get(id)));
    return {
      lit: lit.map((e) => e.text).sort(),
      planes: lit.filter((e) => e.family === 'planes').length,
      exact: lit.length === drawnNamed.length && lit.every(named),
      after: render.highlightedSymmetryElements().length,
    };
  });
  const tileInSymbol = await hoverTile();
  await showView(page, 'all');
  const tileInAll = await hoverTile();
  H.check('hovering 2₁/n in The symbol lights its 2₁ and its n, one each',
    tileInSymbol.lit.length === 2 && tileInSymbol.planes === 1 && tileInSymbol.exact && tileInSymbol.after === 0,
    tileInSymbol.lit.join(', '));
  H.check('...in Everything every drawn copy: both n-glides across [100] and the 2₁ axes along it',
    tileInAll.planes === 2 && tileInAll.lit.length > 2 && tileInAll.exact && tileInAll.after === 0,
    tileInAll.lit.join(', '));
  const key = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const symbols = await import('./render/symmetrySymbols.js');
    const els = render.symmetryElementsModel().elements;
    const box = document.getElementById('symElResult');
    const details = box.querySelector('details.sym-el-key');
    const rows = [...box.querySelectorAll('.sym-el-key-row')];
    const chip = box.querySelector('.sym-el-chip[data-symbol="4_2"]');
    const entry = [...box.querySelectorAll('.sym-el-row')].find((r) => r.querySelector('.sym-el-symbol').textContent === 'n');
    return {
      hm: render.symmetryElementsModel().info.hm,
      open: !!details?.open,
      summary: details?.querySelector('summary')?.textContent.trim(),
      intro: details?.querySelector('.sym-el-key-intro')?.textContent.replace(/\s+/g, ' ') ?? '',
      listed: rows.map((r) => r.dataset.symbol),
      expected: symbols.sortSymbols(new Set(els.map((e) => e.symbol))),
      glyphs: rows.every((r) => {
        const tint = symbols.symbolMeaning(r.dataset.symbol).tint;
        return !!r.querySelector(`svg.sym-glyph .sym-glyph-${tint}`);
      }),
      screwLine: [...(rows.find((r) => r.dataset.symbol === '4_2')?.querySelectorAll('span') ?? [])]
        .map((span) => span.textContent).join(' '),
      rules: [...box.querySelectorAll('.sym-el-key-rule')].map((p) => p.textContent),
      chipTitle: chip?.title ?? '',
      entryTitle: entry?.title ?? '',
      meaning42: symbols.symbolMeaning('4_2').line,
      meaningN: symbols.symbolMeaning('n').line,
    };
  });
  H.check('rutile is P4_2/mnm with all three families drawn', key.hm === 'P4_2/mnm', key.hm);
  H.check('the key is open the first time and lists exactly the group\'s symbols, in key order',
    key.open && key.summary === 'Graphical symbols of symmetry elements'
      && /International Tables \(Vol\. A, 2\.1\.2\)/.test(key.intro) && key.listed.join(' ') === key.expected.join(' ')
      && key.listed.includes('4_2') && key.listed.includes('-4'), `${key.listed.join(' ')} vs ${key.expected.join(' ')}`);
  H.check('...each with its glyph in its own tint, and one plain line',
    key.glyphs && key.screwLine === '4₂ fourfold screw axis: turn 90° and move ½ along the axis (two barbs)',
    key.screwLine);
  H.check('...and how to read a screw symbol and a plane outline, once each',
    key.rules.length === 2 && /n\/gcd\(n, m\) barbs/.test(key.rules[0]) && /dash-dot/.test(key.rules[1]), key.rules.join(' | '));
  H.check('chips and list entries say the same meaning in their tooltips',
    key.chipTitle.startsWith(key.meaning42) && key.entryTitle.startsWith(key.meaningN)
      && /glide \(/.test(key.entryTitle), `${key.chipTitle} || ${key.entryTitle.split('\n').slice(0, 2).join(' / ')}`);

  // The key's open state is remembered across rebuilds and panel builds.
  const keyState = await page.evaluate(async () => {
    const pm = await import('./ui/panels/PanelManager.js');
    const details = document.querySelector('#symElResult details.sym-el-key');
    details.open = false;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const stored = pm.getPanelPref('symmetryKeyOpen');
    document.querySelector('#symElResult .sym-el-chip').click(); // rebuilds the card
    document.querySelector('#symElResult .sym-el-chip').click();
    const after = document.querySelector('#symElResult details.sym-el-key').open;
    document.querySelector('#symElResult details.sym-el-key').open = true;
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { stored, after, back: pm.getPanelPref('symmetryKeyOpen') };
  });
  H.check('closing the key is remembered through a rebuild, and opening it again too',
    keyState.stored === false && keyState.after === false && keyState.back === true, JSON.stringify(keyState));

  // --- picking: tick two entries, show only those ----------------------------
  const pickState = async () => page.evaluate(async () => {
    const { groups } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const box = document.getElementById('symElResult');
    const items = [...box.querySelectorAll('.sym-el-item')];
    const meshIds = new Set((groups.symmetryElementsGroup?.children ?? [])
      .filter((m) => m.isMesh).flatMap((m) => m.userData.symIds));
    return {
      drawn: render.drawnSymmetryElements().sort(),
      meshIds: [...meshIds].sort(),
      checked: render.checkedSymmetryElements().sort(),
      only: render.isSymmetryShowOnlyChecked(),
      ticked: items.filter((li) => li.querySelector('.sym-el-pick').checked)
        .flatMap((li) => li.querySelector('.sym-el-row').dataset.ids.split(' ')).sort(),
      visibleRows: items.filter((li) => !li.querySelector('.sym-el-row').classList.contains('is-hidden')).length,
      rows: items.length,
      pressed: [...box.querySelectorAll('[data-only]')].map((b) => `${b.dataset.only}:${b.getAttribute('aria-pressed')}`),
      onlyDisabled: !!box.querySelector('[data-only="true"]')?.disabled,
      count: box.querySelector('.sym-el-pickcount')?.textContent.trim(),
      symbols: render.drawnSymmetrySymbols(),
    };
  });
  const allPicked = await pickState();
  H.check('every entry has a box to tick, none ticked, and "Show only checked" waits for a tick',
    allPicked.rows > 10 && allPicked.checked.length === 0 && allPicked.onlyDisabled && allPicked.count === '0 checked'
      && allPicked.pressed.join() === 'true:false', JSON.stringify({ ...allPicked, drawn: allPicked.drawn.length }));
  const tick = async (symbol, nth = 0) => {
    await page.evaluate(({ symbol, nth }) => {
      const pick = [...document.querySelectorAll('#symElResult .sym-el-item')]
        .filter((li) => li.querySelector('.sym-el-symbol').textContent === symbol)[nth].querySelector('.sym-el-pick');
      pick.click();
    }, { symbol, nth });
    await page.waitForTimeout(200);
  };
  await tick('4₂');
  await tick('m');
  const ticked = await pickState();
  H.check('ticking entries changes nothing Everything draws until "Show only checked"',
    ticked.checked.length === 2 && ticked.drawn.join() === allPicked.drawn.join() && ticked.count === '2 checked'
      && !ticked.onlyDisabled, JSON.stringify({ checked: ticked.checked, count: ticked.count }));
  await page.evaluate(() => document.querySelector('#symElResult [data-only="true"]').click());
  await page.waitForTimeout(300);
  const only = await pickState();
  H.check('"Show only checked" draws exactly the ticked entries, every copy of each, and hides the rest',
    only.only && only.drawn.join() === only.ticked.join() && only.meshIds.join() === only.ticked.join()
      && only.drawn.length >= 2 && only.drawn.length < allPicked.drawn.length && only.visibleRows === 2,
    `${only.drawn.length} drawn of ${allPicked.drawn.length}; ${only.visibleRows} rows visible`);
  H.check('...and the drawn symbols are just theirs', only.symbols.join(' ') === 'm 4_2', only.symbols.join(' '));
  const pickHover = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const rows = [...document.querySelectorAll('#symElResult .sym-el-row')];
    const visible = rows.find((r) => !r.classList.contains('is-hidden'));
    const hidden = rows.find((r) => r.classList.contains('is-hidden'));
    hidden.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const onHidden = render.highlightedSymmetryElements().length;
    hidden.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    visible.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const onVisible = render.highlightedSymmetryElements().join(' ') === visible.dataset.ids;
    visible.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    return { onHidden, onVisible };
  });
  H.check('hover still picks out a shown entry, and an entry hidden by the filter lights nothing',
    pickHover.onHidden === 0 && pickHover.onVisible, JSON.stringify(pickHover));
  // Ticks survive families and chips; families and chips still apply on top.
  await toggle(page, 'symElPlanesChk');
  const pickNoPlanes = await pickState();
  await page.evaluate(() => document.querySelector('#symElResult .sym-el-chip[data-symbol="4_2"]').click());
  await page.waitForTimeout(300);
  const no42 = await pickState();
  await page.evaluate(() => document.querySelector('#symElResult .sym-el-chip[data-symbol="4_2"]').click());
  await toggle(page, 'symElPlanesChk');
  const back = await pickState();
  H.check('families and chips apply on top of the ticks, which survive both',
    pickNoPlanes.symbols.join(' ') === '4_2' && no42.symbols.length === 0 && no42.drawn.length === 0
      && back.only && back.checked.join() === only.checked.join() && back.drawn.join() === only.drawn.join(),
    JSON.stringify({ noPlanes: pickNoPlanes.symbols, no42: no42.symbols, back: back.drawn.length }));
  if (SHOTS) {
    await view(page, [1, 0.6, 0.45]);
    await shot(page, 'p42mnm_rutile_picked', { zoom: 1 });
  }

  // --- the legend: on the scene, in a PNG and an SVG, only when asked --------
  const exportPng = async () => page.evaluate(async () => {
    const { captureSceneToPng } = await import('./render/index.js');
    const legend = await import('./ui/SymmetryLegendWidget.js');
    const view = document.getElementById('view').getBoundingClientRect();
    const blob = await captureSceneToPng({ width: Math.round(view.width), height: Math.round(view.height) });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    window.__symelPng = window.__symelPng ?? [];
    window.__symelPng.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    return legend.lastSymmetryLegendExport();
  });
  const legendOff = await page.evaluate(async () => {
    const legend = await import('./ui/SymmetryLegendWidget.js');
    return { enabled: legend.isSymmetryLegendEnabled(), shown: legend.isSymmetryLegendShown(),
      checkbox: document.getElementById('symElLegendChk').checked,
      widget: !!document.querySelector('.symel-legend-widget') };
  });
  H.check('the legend option starts off: no legend on the scene',
    !legendOff.enabled && !legendOff.shown && !legendOff.checkbox && !legendOff.widget, JSON.stringify(legendOff));
  const pngOff = await exportPng();
  await H.clickById(page, 'symElLegendChk');
  await page.waitForTimeout(500);
  const legendOn = await page.evaluate(async () => {
    const pm = await import('./ui/panels/PanelManager.js');
    const widget = document.querySelector('.symel-legend-widget.cv-colorbar-floating');
    const view = document.getElementById('view').getBoundingClientRect();
    const r = widget?.getBoundingClientRect();
    return {
      stored: pm.getPanelPref('symmetryLegendInExports'),
      rows: widget ? [...widget.querySelectorAll('.symel-legend-row')].map((row) => row.dataset.symbol) : [],
      title: widget?.querySelector('.symel-legend-title')?.textContent ?? '',
      glyphs: widget ? widget.querySelectorAll('svg.sym-glyph').length : 0,
      inView: !!r && r.left >= view.left && r.right <= view.right && r.top >= view.top && r.bottom <= view.bottom,
      rect: r ? { x: r.left - view.left, y: r.top - view.top, w: r.width, h: r.height } : null,
    };
  });
  H.check('switched on, a legend sits on the scene listing just what is drawn, and the choice is stored',
    legendOn.stored === true && legendOn.rows.join(' ') === 'm 4_2' && legendOn.glyphs === 2 && legendOn.inView
      && /P4₂\/mnm/.test(legendOn.title), JSON.stringify(legendOn));
  const pngOn = await exportPng();
  const pngDiff = await page.evaluate(({ x, y, w, h }) => {
    const [off, on] = window.__symelPng;
    let inside = 0;
    let outside = 0;
    let insideN = 0;
    let outsideN = 0;
    for (let py = 0; py < on.height; py += 2) {
      for (let px = 0; px < on.width; px += 2) {
        const k = (py * on.width + px) * 4;
        const d = Math.abs(on.data[k] - off.data[k]) + Math.abs(on.data[k + 1] - off.data[k + 1])
          + Math.abs(on.data[k + 2] - off.data[k + 2]);
        const within = px >= x && px < x + w && py >= y && py < y + h;
        if (within) { insideN += 1; if (d > 30) inside += 1; } else { outsideN += 1; if (d > 30) outside += 1; }
      }
    }
    return { inside: inside / Math.max(1, insideN), outside: outside / Math.max(1, outsideN) };
  }, legendOn.rect);
  H.check('a PNG export draws the legend only when the option is on, where it sits on screen',
    pngOff.rows === 0 && pngOn.rows === 2 && pngOn.symbols.join(' ') === 'm 4_2'
      && pngDiff.inside > 0.3 && pngDiff.outside < 0.01, JSON.stringify({ pngOff, pngOn, pngDiff }));
  const svgLegend = await page.evaluate(async () => {
    const { captureSceneToSvg } = await import('./render/index.js');
    const text = await (await captureSceneToSvg({ width: 640, height: 480, structure: 'vector' })).text();
    const layer = text.match(/inkscape:label="Symmetry legend"[\s\S]*?\n\s*<\/g>/)?.[0] ?? '';
    return {
      layer: !!layer,
      texts: [...layer.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]),
      polygons: (layer.match(/<polygon /g) || []).length,
      panel: /inkscape:label="Symmetry legend panel"/.test(layer),
    };
  });
  H.check('an SVG export draws it as vector shapes and editable text in a layer of its own',
    svgLegend.layer && svgLegend.panel && svgLegend.polygons > 4 && svgLegend.texts.includes('4₂')
      && svgLegend.texts.includes('m') && svgLegend.texts.some((t) => /fourfold screw axis/.test(t)),
    JSON.stringify(svgLegend));
  // "Show only checked" off again (back to Everything): the legend follows what is drawn.
  await page.evaluate(() => document.querySelector('#symElResult [data-only="true"]').click());
  await page.waitForTimeout(400);
  const legendAll = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    return { rows: [...document.querySelectorAll('.symel-legend-row')].map((row) => row.dataset.symbol),
      drawn: render.drawnSymmetrySymbols() };
  });
  H.check('switching "Show only checked" off goes back to Everything, every drawn symbol back on the legend',
    legendAll.rows.length > 2 && legendAll.rows.join(' ') === legendAll.drawn.join(' '), legendAll.rows.join(' '));
  if (SHOTS) await shot(page, 'p42mnm_rutile_legend', { zoom: 1 });

  // --- the legend resizes like the composition legend and the colour bars ----
  // Where a PNG export draws it: the box of pixels that differ from the same
  // export without it (window.__symelBase).
  const legendBox = async (base) => page.evaluate(async (base) => {
    const { captureSceneToPng } = await import('./render/index.js');
    const view = document.getElementById('view').getBoundingClientRect();
    const blob = await captureSceneToPng({ width: Math.round(view.width), height: Math.round(view.height) });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (base) { window.__symelBase = img; return null; }
    const ref = window.__symelBase;
    let x0 = Infinity; let y0 = Infinity; let x1 = -1; let y1 = -1;
    for (let y = 0; y < img.height; y += 1) {
      for (let x = 0; x < img.width; x += 1) {
        const k = (y * img.width + x) * 4;
        const d = Math.abs(img.data[k] - ref.data[k]) + Math.abs(img.data[k + 1] - ref.data[k + 1])
          + Math.abs(img.data[k + 2] - ref.data[k + 2]);
        if (d <= 30) continue;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
    }
    const r = document.querySelector('.symel-legend-body').getBoundingClientRect();
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1,
      widget: { x: r.left - view.left, y: r.top - view.top, w: r.width, h: r.height } };
  }, base);
  // Room to grow: drag it near the view's top-left corner first.
  await page.evaluate(() => {
    const body = document.querySelector('.symel-legend-body');
    const view = document.getElementById('view').getBoundingClientRect();
    const r = body.getBoundingClientRect();
    const at = (x, y) => ({ bubbles: true, pointerId: 40, pointerType: 'mouse', button: 0, clientX: x, clientY: y });
    const [sx, sy] = [r.left + 10, r.top + 10];
    const [tx, ty] = [view.left + 40, view.top + 110];
    body.dispatchEvent(new PointerEvent('pointerdown', at(sx, sy)));
    body.dispatchEvent(new PointerEvent('pointermove', at(sx + 12, sy)));
    body.dispatchEvent(new PointerEvent('pointermove', at(tx, ty)));
    body.dispatchEvent(new PointerEvent('pointerup', at(tx, ty)));
  });
  await page.waitForTimeout(200);
  await H.clickById(page, 'symElLegendChk');
  await page.waitForTimeout(300);
  await legendBox(true);
  await H.clickById(page, 'symElLegendChk');
  await page.waitForTimeout(400);
  const small = await legendBox(false);
  const resized = await page.evaluate(async () => {
    const legend = await import('./ui/SymmetryLegendWidget.js');
    const body = document.querySelector('.symel-legend-body');
    const handle = document.querySelector('.symel-legend-widget .cv-colorbar-resize-handle');
    const glyph = () => body.querySelector('svg.sym-glyph').getBoundingClientRect().width;
    const font = () => parseFloat(getComputedStyle(body.querySelector('.symel-legend-text')).fontSize);
    const before = { w: body.offsetWidth, glyph: glyph(), font: font() };
    const r = handle.getBoundingClientRect();
    const at = (dx) => ({ bubbles: true, pointerId: 41, pointerType: 'mouse', button: 0,
      clientX: r.left + r.width / 2 + dx, clientY: r.top + r.height / 2 });
    handle.dispatchEvent(new PointerEvent('pointerdown', at(0)));
    handle.dispatchEvent(new PointerEvent('pointermove', at(before.w)));
    handle.dispatchEvent(new PointerEvent('pointerup', at(before.w)));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return {
      before, after: { w: body.offsetWidth, glyph: glyph(), font: font() }, scale: legend.symmetryLegendScale(),
      handleClass: handle.className,
    };
  });
  H.check('dragging the legend\'s corner handle scales it, text and glyphs together (×2 for its own width)',
    Math.abs(resized.scale - 2) < 1e-6 && Math.abs(resized.after.glyph / resized.before.glyph - 2) < 0.05
      && Math.abs(resized.after.font / resized.before.font - 2) < 0.05
      && resized.after.w > 1.6 * resized.before.w, JSON.stringify(resized));
  const big = await legendBox(false);
  H.check('a PNG export draws it at its new size, where it sits',
    small.w > 0 && big.w > 1.6 * small.w && big.h > 1.6 * small.h
      && Math.abs(big.w - big.widget.w) < 8 && Math.abs(big.x - big.widget.x) < 8 && Math.abs(big.y - big.widget.y) < 8,
    JSON.stringify({ small, big }));
  // Off and on again (the widget is rebuilt): the size and the place stay.
  await H.clickById(page, 'symElLegendChk');
  await page.waitForTimeout(300);
  await H.clickById(page, 'symElLegendChk');
  await page.waitForTimeout(400);
  const kept = await page.evaluate(() => {
    const view = document.getElementById('view').getBoundingClientRect();
    const r = document.querySelector('.symel-legend-body').getBoundingClientRect();
    return { w: r.width, x: r.left - view.left, y: r.top - view.top,
      scale: document.querySelector('.symel-legend-body').style.getPropertyValue('--legend-scale') };
  });
  H.check('...and keeps that size and place when switched off and on (a new widget)',
    Number(kept.scale) === 2 && Math.abs(kept.w - big.widget.w) < 2 && Math.abs(kept.x - big.widget.x) < 2
      && Math.abs(kept.y - big.widget.y) < 2, JSON.stringify({ kept, was: big.widget }));
  // The long-press menu: what the composition legend's offers, where it makes sense.
  const menu = await page.evaluate(async () => {
    const legend = await import('./ui/SymmetryLegendWidget.js');
    const body = document.querySelector('.symel-legend-body');
    const r = body.getBoundingClientRect();
    const at = { bubbles: true, pointerId: 42, pointerType: 'mouse', button: 0, clientX: r.left + 6, clientY: r.top + 6 };
    body.dispatchEvent(new PointerEvent('pointerdown', at));
    await new Promise((done) => setTimeout(done, 650));
    body.dispatchEvent(new PointerEvent('pointerup', at));
    // The click a real release makes, which the long press swallows (utils/LongPress.js).
    body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: at.clientX, clientY: at.clientY }));
    const open = document.querySelector('.symel-legend-widget .cv-colorbar-menu.cv-colorbar-menu-open');
    const items = open ? [...open.querySelectorAll('.cv-colorbar-menu-item')].map((b) => b.textContent) : [];
    const click = (text) => [...document.querySelectorAll('.symel-legend-widget .cv-colorbar-menu-item')]
      .find((b) => b.textContent === text).click();
    click('Lock');
    const locked = document.querySelector('.symel-legend-widget').classList.contains('cv-colorbar-locked');
    click('Unlock');
    click('Reset size');
    const reset = { scale: legend.symmetryLegendScale(), w: body.offsetWidth };
    return { items, locked, reset };
  });
  H.check('a long press opens its menu: transparent background, reset size and position, lock, close',
    menu.items.join('|') === 'Transparent background|Reset size|Reset position|Lock|Close' && menu.locked
      && menu.reset.scale === 1 && Math.abs(menu.reset.w - resized.before.w) < 2, JSON.stringify(menu));
  await H.clickById(page, 'symElLegendChk');
  await page.waitForTimeout(300);
  H.check('switched off, the legend goes', await page.evaluate(() => !document.querySelector('.symel-legend-widget')));

  // --- a tolerance that changes the group symmetrises again: chips and ticks stay
  await load(page, CU_BCT, 'Cu_bct');
  await openSymmetry(page);
  await page.evaluate(() => {
    const input = document.getElementById('symTolInput');
    input.value = '0.001';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await toggle(page, 'symElPlanesChk');
  await toggle(page, 'symElAxesChk');
  await showView(page, 'all');
  const tight = await state(page);
  await page.evaluate(() => document.querySelector('#symElResult .sym-el-chip[data-symbol="4"]').click());
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const pick = [...document.querySelectorAll('#symElResult .sym-el-item')]
      .find((li) => li.querySelector('.sym-el-symbol').textContent === 'm'
        && li.querySelector('.sym-el-locus').textContent.includes('[001] at z=0')).querySelector('.sym-el-pick');
    pick.click();
  });
  await page.waitForTimeout(300);
  const before = await state(page);
  const beforeChecked = await page.evaluate(async () => (await import('./render/index.js')).checkedSymmetryElements());
  await page.evaluate(() => {
    const input = document.getElementById('symTolInput');
    input.value = '0.05';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(300);
  // Fm-3m's conventional cell is the cube, not this cell: asked, and told to make it.
  const looseAsked = await cellDialog(page);
  if (looseAsked) await H.clickById(page, 'symCellConventional');
  await page.waitForTimeout(1500);
  const loose = await state(page);
  H.check('...a new group keeps the view it had (Everything)', loose.view.kind === 'all', JSON.stringify(loose.view));
  const after = await page.evaluate(async (ticked) => {
    const render = await import('./render/index.js');
    const els = render.symmetryElementsModel().elements;
    return {
      hidden: render.hiddenSymmetrySymbols(),
      checked: render.checkedSymmetryElements(),
      // The ticked mirror is still an element of the new cell (the cube's z=0 face).
      stillThere: els.some((e) => e.classKey === ticked && e.symbol === 'm'),
      only: render.isSymmetryShowOnlyChecked(),
    };
  }, beforeChecked[0]);
  H.check('bct Cu: I4/mmm at 0.001 Å on the cell as loaded, Fm-3m at 0.05 Å, which symmetrises to the cube',
    !!looseAsked && tight.hm === 'I4/mmm' && tight.structureName === 'Cu_bct' && loose.hm === 'Fm-3m'
      && /^sym_conv_/.test(loose.structureName) && loose.atoms === 4,
    `${tight.hm} ${tight.structureName} -> ${loose.hm} ${loose.structureName} (${loose.atoms} atoms)`);
  H.check('...and the chip the user switched off stays off through the re-symmetrise',
    before.chips.includes('4:false') && loose.chips.includes('4:false') && after.hidden.includes('4')
      && JSON.stringify(loose.families) === JSON.stringify(before.families), loose.chips.join(' '));
  const oldSymbols = new Set(before.chips.map((c) => c.split(':')[0]));
  const newScrews = loose.chips.filter((c) => /[₁-₅]:/.test(c) && !oldSymbols.has(c.split(':')[0]));
  H.check('...Everything stays on, and leaves out the busy cube\'s new screw axes; the old ones keep the user\'s state',
    newScrews.length > 0 && newScrews.every((c) => c.endsWith(':false'))
      && before.chips.filter((c) => /[₁-₅]:/.test(c)).every((c) => loose.chips.includes(c)),
    JSON.stringify({ before: before.chips, after: loose.chips }));
  H.check('...and the tick carries over where its element still is',
    beforeChecked.length === 1 && after.stillThere && after.checked.join() === beforeChecked.join(),
    JSON.stringify({ before: beforeChecked, after: after.checked, stillThere: after.stillThere }));

  // --- P1: nothing to draw, said in words -----------------------------------
  await load(page, TRICLINIC, 'P1_test');
  await openSymmetry(page);
  await toggle(page, 'symElPlanesChk');
  const p1 = await state(page);
  H.check('P1: the card says there is nothing to draw', p1.hm === 'P1' && !p1.boxHidden
    && /nothing to draw/.test(p1.text) && p1.drawn === 0, `${p1.hm}: ${p1.text}`);
  H.check('a structure switch drops the ticks with the rest of the card', await page.evaluate(async () => {
    const render = await import('./render/index.js');
    return render.checkedSymmetryElements().length === 0 && !render.isSymmetryShowOnlyChecked();
  }));

  // --- a supercell: asked before anything is made ------------------------------
  await load(page, RUTILE_221, 'rutile_221');
  await openSymmetry(page);
  const rowsBeforeAsk = await rowCount(page);
  await H.clickById(page, 'symElPlanesChk');
  await page.waitForTimeout(300);
  const asked = await cellDialog(page);
  H.check('a 2×2×1 supercell: switching a family on asks first, and says what the cell is',
    !!asked && /2×2×1 supercell of the conventional cell/.test(asked.message)
      && asked.choices.join() === 'symCellHere,symCellConventional,symCellCancel', JSON.stringify(asked));
  await H.clickById(page, 'symCellCancel');
  await page.waitForTimeout(600);
  const cancelled = await state(page);
  H.check('Cancel: nothing drawn, no new structure, the switch goes back off',
    !cancelled.hasModel && !cancelled.inScene && !cancelled.checks[0] && cancelled.structureName === 'rutile_221'
      && await rowCount(page) === rowsBeforeAsk, JSON.stringify({ checks: cancelled.checks, name: cancelled.structureName }));
  await H.clickById(page, 'symElPlanesChk');
  await page.waitForTimeout(300);
  const askedAgain = await cellDialog(page);
  H.check('a Cancel is not remembered: switching on asks again', !!askedAgain);
  await H.clickById(page, 'symCellHere');
  await page.waitForTimeout(1200);
  await toggle(page, 'symElAxesChk', { answer: null });
  const askedThird = await cellDialog(page);
  await toggle(page, 'symElInversionChk', { answer: null });
  const hereSymbol = await state(page);
  const hereSymbolKinds = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const byId = new Map(model.elements.map((e) => [e.id, e]));
    return model.symbol.parts.map((part) => part.ids.map((id) => {
      const e = byId.get(id);
      return `${e.symbol}${e.family === 'planes' ? '⊥' : '∥'}${e.direction.join('')}`;
    }).join(' '));
  });
  H.check('in the supercell the symbol\'s parts sit on the cell\'s own [001], [100] and [1-10], letters kept',
    hereSymbol.view.kind === 'symbol' && hereSymbol.tiles.join(' ') === '4₂/m 2₁/n 2/m'
      && hereSymbolKinds.join(' | ') === '4_2∥001 m⊥001 | 2_1∥100 n⊥100 | 2∥1-10 m⊥1-10' && hereSymbol.drawn === 6,
    hereSymbolKinds.join(' | '));
  await showView(page, 'all');
  const here = await state(page);
  H.check('Draw in this cell: no new structure, the group drawn on the 24-atom supercell',
    here.hasModel && here.inScene && here.hm === 'P4_2/mnm' && here.structureName === 'rutile_221'
      && here.atoms === 24 && await rowCount(page) === rowsBeforeAsk
      && here.byFamily.planes > 0 && here.byFamily.axes > 0 && here.byFamily.inversion > 0,
    JSON.stringify({ hm: here.hm, name: here.structureName, atoms: here.atoms, byFamily: here.byFamily }));
  H.check('the choice is remembered: the next families do not ask', askedThird === null && !(await cellDialog(page)));
  H.check('the card names the cell and whose the letters are',
    /this cell \(a 2×2×1 supercell of the conventional cell\)/.test(here.text)
      && /glide letters are those of the conventional cell/.test(here.text), here.text.slice(0, 260));
  const hereSymbols = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const symbols = await import('./render/symmetrySymbols.js');
    return symbols.sortSymbols(new Set(render.symmetryElementsModel().elements.map((e) => e.symbol)));
  });
  H.check('...the same symbols as rutile in its conventional cell: the n-glide is still an n',
    hereSymbols.join(' ') === key.expected.join(' ') && hereSymbols.includes('n'),
    `${hereSymbols.join(' ')} vs ${key.expected.join(' ')}`);
  const hereFit = await elementsFitAtoms(page);
  H.check('...and every operation of every element maps the supercell on screen onto itself',
    hereFit.failures.length === 0 && hereFit.checked > 0, `${hereFit.checked} checks; ${hereFit.failures.join(' | ')}`);
  const hereUse = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const legend = await import('./ui/SymmetryLegendWidget.js');
    const row = document.querySelector('#symElResult .sym-el-row:not(.is-hidden)');
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const lit = render.highlightedSymmetryElements().join(' ') === row.dataset.ids;
    row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    legend.setSymmetryLegendEnabled(true);
    const rows = [...document.querySelectorAll('.symel-legend-row')].map((r) => r.dataset.symbol);
    const drawn = render.drawnSymmetrySymbols();
    legend.setSymmetryLegendEnabled(false);
    return { lit, rows, drawn, keyRows: document.querySelectorAll('#symElResult .sym-el-key-row').length };
  });
  H.check('...with the key, picking and the legend working on it',
    hereUse.lit && hereUse.keyRows === key.expected.length && hereUse.rows.length > 0
      && hereUse.rows.join(' ') === hereUse.drawn.join(' '), JSON.stringify(hereUse));
  if (SHOTS) await shot(page, 'p42mnm_rutile_221_here', { zoom: 1 });

  // YBCO as loaded is Pmmm with a and b the other way round from moyo's
  // conventional cell: drawn in it, each part sits on the cell axis it is
  // along there, and its mirror is the one across that axis.
  await H.loadDefaultStructure(page);
  await openSymmetry(page);
  await toggle(page, 'symElPlanesChk', { answer: 'symCellHere' });
  const ybcoHere = await state(page);
  const ybcoParts = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const model = render.symmetryElementsModel();
    const byId = new Map(model.elements.map((e) => [e.id, e]));
    return model.symbol.parts.map((part) => ({
      direction: part.direction.join(''),
      planes: part.ids.map((id) => byId.get(id)).filter((e) => e.family === 'planes').map((e) => e.direction.join('')),
    }));
  });
  H.check('YBCO in its own cell (axes in another order): each part on the cell axis it is along, its mirror across it',
    !!ybcoHere.hasModel && /this cell/.test(ybcoHere.text) && ybcoHere.view.kind === 'symbol' && ybcoHere.drawn === 3
      && ybcoParts.map((x) => x.direction).sort().join() === '001,010,100'
      && ybcoParts.every((x) => x.planes.length === 1 && x.planes[0] === x.direction)
      && ybcoHere.tiles.join(' ') === '2/m 2/m 2/m',
    JSON.stringify({ parts: ybcoParts, text: ybcoHere.text.slice(0, 160) }));
  await toggle(page, 'symElPlanesChk', { answer: null });

  await load(page, RUTILE_221, 'rutile_221b');
  await openSymmetry(page);
  const rowsBeforeConv = await rowCount(page);
  await toggle(page, 'symElPlanesChk', { answer: 'symCellConventional' });
  const made = await state(page);
  H.check('Make the conventional cell: a new sym_conv_ row, the 6-atom cell, as before',
    made.hasModel && made.hm === 'P4_2/mnm' && /^sym_conv_/.test(made.structureName) && made.atoms === 6
      && await rowCount(page) === rowsBeforeConv + 1 && /symmetris/i.test(made.status),
    JSON.stringify({ name: made.structureName, atoms: made.atoms, status: made.status }));
  await toggle(page, 'symElPlanesChk');

  // --- atoms that change under the elements and the wedge ----------------------
  // SrTiO3 is its own conventional cell, and so is every structure below
  // (P4/mmm without one O, P4mm with Ti moved along c), so nothing asks.
  const waitForWedge = (wanted) => H.waitFor(page, `(async () => {
    const { groups } = await import('./state/store.js');
    return ${wanted ? '!!groups.asuGroup' : '!groups.asuGroup'};
  })()`, { timeout: 60000, interval: 500 });
  const overlays = async () => page.evaluate(async () => {
    const { groups, fileBrowser } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const legend = await import('./ui/SymmetryLegendWidget.js');
    const visible = (id) => { const el = document.getElementById(id); return !!el && !el.hidden; };
    return {
      elements: !!groups.symmetryElementsGroup,
      drawn: render.drawnSymmetryElements().length,
      wedge: !!groups.asuGroup,
      elementsStale: render.isSymmetryElementsStale(),
      wedgeStale: render.isAsymmetricUnitStale(),
      elementsNote: visible('symElStale'),
      wedgeNote: visible('asuStale'),
      list: visible('symElResult'),
      asuResult: visible('asuResult'),
      checks: ['symElPlanesChk', 'symElAxesChk', 'symElInversionChk'].map((id) => document.getElementById(id).checked),
      asuButton: document.getElementById('showAsuBtn').textContent.trim(),
      legend: legend.isSymmetryLegendShown(),
      hm: render.symmetryElementsModel()?.info?.hm ?? null,
      chips: [...document.querySelectorAll('#symElResult .sym-el-chip')].map((c) => `${c.dataset.symbol}:${c.getAttribute('aria-pressed')}`),
      name: fileBrowser.fileData[fileBrowser.selectedRowIndex]?.name ?? '',
      atoms: fileBrowser.selectedStructure.atoms.length,
    };
  });
  // Pixels of the overlays' own colours in a PNG export, the legend rows it
  // drew, and whether an SVG export has any element or wedge in it.
  const exported = async () => page.evaluate(async () => {
    const render = await import('./render/index.js');
    const { general } = await import('./state/store.js');
    const legend = await import('./ui/SymmetryLegendWidget.js');
    const view = document.getElementById('view').getBoundingClientRect();
    const blob = await render.captureSceneToPng({ width: Math.round(view.width), height: Math.round(view.height) });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const rgb = (hex) => { const n = parseInt(String(hex).trim().slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const tints = ['mirror', 'glide', 'axis', 'inversion'].map((t) => rgb(render.symmetryTintColor(t)))
      .concat([rgb(general.asuColor || '#a05cd6')]);
    let hits = 0;
    for (let k = 0; k < data.length; k += 4) {
      if (tints.some(([r, g, b]) => Math.abs(data[k] - r) + Math.abs(data[k + 1] - g) + Math.abs(data[k + 2] - b) < 24)) hits += 1;
    }
    const pngLegendRows = legend.lastSymmetryLegendExport().rows;
    const svg = await (await render.captureSceneToSvg({ width: 640, height: 480, structure: 'vector' })).text();
    return {
      hits, pngLegendRows, svgOverlay: /class="(symel-|asu-)/.test(svg), svgLegend: /Symmetry legend panel/.test(svg),
    };
  });
  // The cards re-read STALE_SETTLE_MS after a change; wait past it.
  const settle = () => page.waitForTimeout(450);

  await load(page, SRTIO3, 'SrTiO3_stale');
  await openSymmetry(page);
  await toggle(page, 'symElPlanesChk', { answer: null });
  await toggle(page, 'symElAxesChk', { answer: null });
  await H.clickById(page, 'showAsuBtn');
  await waitForWedge(true);
  await H.clickById(page, 'symElLegendChk');
  await settle();
  const fresh = await overlays();
  const freshOut = await exported();
  H.check('SrTiO3 with planes, axes, the wedge and the legend on, all drawn and exported',
    fresh.elements && fresh.wedge && fresh.legend && !fresh.elementsNote && !fresh.wedgeNote && fresh.list
      && fresh.asuResult && fresh.hm === 'Pm-3m' && freshOut.hits > 50 && freshOut.pngLegendRows > 0 && freshOut.svgOverlay
      && freshOut.svgLegend,
    JSON.stringify({ fresh, freshOut }));

  const expectStale = (label, o, out) => {
    H.check(`${label}: both are hidden, the legend with them, the switches stay on`,
      !o.elements && o.drawn === 0 && !o.wedge && o.elementsStale && o.wedgeStale && !o.legend
        && o.checks[0] && o.checks[1] && o.asuButton === 'Hide Asymmetric Unit', JSON.stringify(o));
    H.check(`${label}: each card says why and offers Recompute, in place of its result`,
      o.elementsNote && o.wedgeNote && !o.list && !o.asuResult, JSON.stringify(o));
    H.check(`${label}: a PNG export draws neither, nor the legend; an SVG neither`,
      out.hits < Math.max(10, freshOut.hits * 0.02) && out.pngLegendRows === 0 && !out.svgOverlay && !out.svgLegend,
      JSON.stringify(out));
  };
  const expectBack = (label, o) => H.check(`${label}: both are drawn again, without a click, notes gone`,
    o.elements && o.drawn === fresh.drawn && o.wedge && !o.elementsStale && !o.wedgeStale && o.legend
      && !o.elementsNote && !o.wedgeNote && o.list && o.asuResult && o.chips.join() === fresh.chips.join(),
    JSON.stringify(o));

  // Moved, as the Modify Structure window moves an atom.
  const moveTi = (z) => page.evaluate(async (z) => {
    const { fileBrowser } = await import('./state/store.js');
    const commit = await import('./ui/addToStructureModule/CommitAtoms.js');
    const editor = await import('./ui/addToStructureModule/StructureEditorPanel.js');
    const s = fileBrowser.selectedStructure;
    const positions = s.atoms.map((atom, i) => (i === 1 ? [0.5, 0.5, z] : [...atom.position]));
    commit.setAtomGeometry(s, editor.structureToTableAtoms(s), { positions });
  }, z);
  await moveTi(0.55);
  await settle();
  expectStale('Ti moved along c', await overlays(), await exported());
  await moveTi(0.5);
  await settle();
  expectBack('Ti moved back exactly', await overlays());

  // Hidden and shown again, as Hide mode does.
  const hideO = (hide) => page.evaluate(async (hide) => {
    const scene = await import('./ui/SceneInteraction.js');
    scene.commitHideRestore(hide ? [2] : [], hide ? [] : [2]);
  }, hide);
  await hideO(true);
  await settle();
  expectStale('an O hidden', await overlays(), await exported());
  await hideO(false);
  await settle();
  expectBack('shown again', await overlays());

  // Deleted, then Recompute: the new, lower symmetry, the user's settings kept.
  await page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    const commit = await import('./ui/addToStructureModule/CommitAtoms.js');
    const s = fileBrowser.selectedStructure;
    commit.commitRemovedAtoms(s, [s.atoms[2].uuid]);
  });
  await settle();
  const deleted = await overlays();
  expectStale('an O deleted', deleted, await exported());
  const rowsBeforeRecompute = await rowCount(page);
  await H.clickById(page, 'symElRecomputeBtn');
  await page.waitForTimeout(800);
  await H.clickById(page, 'asuRecomputeBtn');
  await waitForWedge(true);
  await settle();
  const recomputed = await overlays();
  H.check('Recompute: both drawn again with the new symmetry (P4/mmm), families and legend kept, no question, no new row',
    recomputed.elements && recomputed.wedge && recomputed.hm === 'P4/mmm' && recomputed.checks[0] && recomputed.checks[1]
      && !recomputed.checks[2] && recomputed.legend && !recomputed.elementsNote && !recomputed.wedgeNote
      && recomputed.atoms === 4 && !(await cellDialog(page)) && await rowCount(page) === rowsBeforeRecompute,
    JSON.stringify(recomputed));
  const recomputedFit = await elementsFitAtoms(page);
  H.check('...elements that fit the atoms now on screen', recomputedFit.failures.length === 0 && recomputedFit.checked > 0,
    recomputedFit.failures.join(' | '));

  // Stale, then the cell changes: dropped, as a cell change always did.
  await moveTi(0.55);
  await settle();
  const staleAgain = await overlays();
  await page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    const cv = await import('./core/crystal-viewer.js');
    const s = fileBrowser.selectedStructure;
    s.lattice = s.lattice.map((row, i) => row.map((v) => (i === 2 ? v * 1.04 : v)));
    cv.updateVisualization({ reRenderLattice: true });
  });
  await settle();
  const cellChanged = await overlays();
  H.check('a cell change still drops both: switches off, Show again, and no note',
    staleAgain.elementsStale && staleAgain.wedgeStale && !cellChanged.elements && !cellChanged.wedge
      && cellChanged.hm === null && cellChanged.checks.every((c) => !c) && cellChanged.asuButton === 'Show Asymmetric Unit'
      && !cellChanged.elementsNote && !cellChanged.wedgeNote && !cellChanged.legend, JSON.stringify(cellChanged));
  if (SHOTS) {
    await moveTi(0.5);
    await page.waitForTimeout(300);
  }

  // --- a fixed-cell trajectory: frame by frame, cheap, no blinking note ------
  await page.evaluate(async (text) => {
    const cv = await import('./core/crystal-viewer.js');
    const { structureShip } = await import('./state/store.js');
    const before = structureShip.container.length;
    await cv.loadStructure(text, 'SrTiO3_traj.xyz');
    while (structureShip.container.length === before) await new Promise((r) => setTimeout(r, 100));
  }, SRTIO3_TRAJ);
  await page.waitForTimeout(1500);
  await openSymmetry(page);
  await page.evaluate(async () => {
    const { structureShip } = await import('./state/store.js');
    const { showTrajectoryFrame } = await import('./ui/TrajectoryPanel.js');
    const c = structureShip.container[structureShip.container.length - 1];
    showTrajectoryFrame(0, c, { full: true });
  });
  await toggle(page, 'symElAxesChk', { answer: null });
  await H.clickById(page, 'showAsuBtn');
  await waitForWedge(true);
  await settle();
  const traj0 = await overlays();
  const play = (frames, gap = 0) => page.evaluate(async ({ frames, gap }) => {
    const { structureShip } = await import('./state/store.js');
    const { showTrajectoryFrame } = await import('./ui/TrajectoryPanel.js');
    const mf = await import('./model/materializeFrame.js');
    const trace = await import('./debug/debugTrace.js');
    const c = structureShip.container[structureShip.container.length - 1];
    c.playbackMode = 'auto';
    const note = document.getElementById('symElStale');
    const asuNote = document.getElementById('asuStale');
    let flips = 0;
    const observer = new MutationObserver((records) => { flips += records.length; });
    observer.observe(note, { attributes: true, attributeFilter: ['hidden'] });
    observer.observe(asuNote, { attributes: true, attributeFilter: ['hidden'] });
    const flush0 = mf.deferredFlushCount();
    const fast0 = trace.counters().playbackFast || 0;
    for (const f of frames) {
      showTrajectoryFrame(f, c, { full: false, playback: { forceFull: false }, recenter: false });
      if (gap) await new Promise((r) => setTimeout(r, gap));
    }
    const flushes = mf.deferredFlushCount() - flush0;
    const fast = (trace.counters().playbackFast || 0) - fast0;
    await new Promise((r) => setTimeout(r, 450));
    observer.disconnect();
    return { flushes, fast, flips };
  }, { frames, gap });
  const toMoved = await play([1]);
  const trajStale = await overlays();
  H.check('trajectory: a frame with Ti moved hides both and says why',
    traj0.elements && traj0.wedge && !trajStale.elements && !trajStale.wedge && trajStale.elementsNote && trajStale.wedgeNote,
    JSON.stringify({ traj0: [traj0.elements, traj0.wedge], trajStale }));
  const toSame = await play([2]);
  const trajBack = await overlays();
  H.check('trajectory: the frame that equals the analysed one draws both again',
    trajBack.elements && trajBack.wedge && !trajBack.elementsNote && !trajBack.wedgeNote, JSON.stringify(trajBack));
  // Played through the analysed frame and on: drawn on that frame only, and
  // the notes do not blink with it.
  const through = await play([3, 2, 3, 1, 3], 16);
  const trajThrough = await overlays();
  H.check('playing through it: the notes do not blink (one change at most, to stale), and end stale',
    through.flips <= 2 && !trajThrough.elements && trajThrough.elementsNote && trajThrough.wedgeNote,
    JSON.stringify({ through, trajThrough }));
  H.check('per frame it is a comparison: fast frames build no per-atom positions for it',
    toMoved.fast + toSame.fast + through.fast === 0
      || (toMoved.flushes === 0 && toSame.flushes === 0 && through.flushes === 0),
    JSON.stringify({ toMoved, toSame, through }));

  // --- moyo failing: reported, nothing ticked --------------------------------
  await load(page, SRTIO3, 'SrTiO3_broken');
  await openSymmetry(page);
  await page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    fileBrowser.selectedStructure.elements[0] = 'Xq';
  });
  await toggle(page, 'symElAxesChk');
  const failed = await state(page);
  H.check('a moyo failure is reported in the status line and leaves the box unticked',
    !failed.hasModel && !failed.checks[1] && /Symmetry analysis failed/.test(failed.status), failed.status);

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
