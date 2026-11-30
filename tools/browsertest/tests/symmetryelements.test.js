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
// the chips the user set.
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

async function toggle(page, id) {
  await H.clickById(page, id);
  await page.waitForTimeout(1500); // a symmetrise rebuilds the panel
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
  // Pmmm: mirrors at 0, ½, 1 along each axis = 9 planes, all of them m.
  H.check('Pmmm draws its 9 mirror planes', p.byFamily.planes === 9, String(p.byFamily.planes));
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
  H.check('Pm-3m starts with its screw axes hidden, and the card says so',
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

  // --- P1: nothing to draw, said in words -----------------------------------
  await load(page, TRICLINIC, 'P1_test');
  await openSymmetry(page);
  await toggle(page, 'symElPlanesChk');
  const p1 = await state(page);
  H.check('P1: the card says there is nothing to draw', p1.hm === 'P1' && !p1.boxHidden
    && /nothing to draw/.test(p1.text) && p1.drawn === 0, `${p1.hm}: ${p1.text}`);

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
