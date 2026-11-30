// Symmetry elements (ui/BackendPanel/symmetryElements.js,
// render/SymmetryElementsModule.js, the Symmetry panel's card).
//
// The arithmetic is pinned against the International Tables in
// tools/unittest/symmetryelements.test.mjs. This covers what only a browser
// can: the card's one switch drawing every family (running moyo, symmetrising
// to the conventional cell first like the asymmetric unit), the scene group
// holding what the list says, hover/click highlighting, the elements going
// when the structure does, and - the part that would be quietly wrong
// otherwise - that the drawn elements belong to the atoms ON SCREEN: every
// operation an element carries maps the displayed structure onto itself, and
// atoms on special positions sit on the elements the tables put there. Also
// the drawing's economy: a cubic group with everything on is a handful of
// merged meshes, the key's ticks re-merge without recomputing, and a new
// tolerance keeps the ticks the user set - also when it means a new group and
// a newly symmetrised cell. And the parts that explain and pick: the key lists
// exactly the group's symbols with the scene's glyphs and is where kinds are
// switched (a family tick, a symbol tick, hover to find), the key rows and the
// list say the same in their tooltips, the single-element list has a line per
// symbol and orientation with its positions as toggles, Checked draws just the
// ticked ones, and the legend option puts a legend on the scene that PNG and
// SVG exports draw (and only then).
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

// Rutile as a 2x1x1 supercell: less symmetry than the crystal (no 4-fold
// fits its lattice), so some elements cannot be drawn in it.
const RUTILE_211 = (() => {
  const sites = RUTILE.trim().split('\n').slice(8).map((line) => line.trim().split(/\s+/).map(Number));
  const ti = [];
  const o = [];
  for (const i of [0, 1]) sites.forEach((p, k) => (k < 2 ? ti : o).push([(p[0] + i) / 2, p[1], p[2]]));
  return ['TiO2 rutile 2x1x1', '1.0', '9.188 0 0', '0 4.594 0', '0 0 2.959', 'Ti O', `${ti.length} ${o.length}`,
    'Direct', ...[...ti, ...o].map((p) => p.map((v) => v.toFixed(6)).join(' ')), ''].join('\n');
})();

// A P3_121 crystal (quartz-like) given with left-handed axes (c -> -c, z -> -z):
// the same crystal, so the same group, P3_121, with its 3_1 axes.
const QUARTZ_LEFT = `quartz left-handed axes
1.0
4.913000 0.000000 0.000000
-2.456500 4.254783 0.000000
0.000000 0.000000 -5.405000
Si O
3 6
Direct
0.530300 0.530300 0.000000
0.000000 0.469700 0.333333
0.469700 0.000000 0.666667
0.853400 0.586500 0.119233
0.586500 0.853400 0.880767
0.733100 0.146600 0.452567
0.413500 0.266900 0.785900
0.146600 0.733100 0.547433
0.266900 0.413500 0.214100
`;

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
// Diamond Si (Fd-3m): F 4_1/d -3 2/m in full, a busy cubic cell.
const SI_DIAMOND = `Si diamond
1.0
5.431 0 0
0 5.431 0
0 0 5.431
Si
8
Direct
0 0 0
0 0.5 0.5
0.5 0 0.5
0.5 0.5 0
0.25 0.25 0.25
0.25 0.75 0.75
0.75 0.25 0.75
0.75 0.75 0.25
`;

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
 * Click a toggle (the card's "Show Symmetry Elements" button, #symElShowBtn). A
 * structure that is not its conventional cell asks first; `answer` is the
 * button to press then (by default today's behaviour before the question
 * existed: make the conventional cell).
 */
async function toggle(page, id, { answer = 'symCellConventional' } = {}) {
  await H.clickById(page, id);
  await page.waitForTimeout(300);
  if (answer && await cellDialog(page)) await H.clickById(page, answer);
  await page.waitForTimeout(1500); // a symmetrise rebuilds the panel
}

/** The view: 'symbol' (Representatives), 'all' (Everything) or 'checked' (Checked). */
async function showView(page, kind) {
  await page.evaluate((kind) => document.querySelector(`#symElResult [data-view="${kind}"]`).click(), kind);
  await page.waitForTimeout(300);
}

/** Click a family's tick in the key ('planes', 'axes', 'inversion'): all its symbols on, or all off. */
async function familyTick(page, family) {
  await page.evaluate((family) => document
    .querySelector(`#symElResult .sym-el-family-tick[data-family="${family}"]`).click(), family);
  await page.waitForTimeout(300);
}

/** Click one symbol's tick in the key ('m', '2_1', '-4', ...). */
async function keyTick(page, symbol) {
  await page.evaluate((symbol) => document
    .querySelector(`#symElResult .sym-el-key-tick[data-symbol="${symbol}"]`).click(), symbol);
  await page.waitForTimeout(300);
}

/** Open "Pick single elements" (closed by default; remembered once opened). */
async function openPicks(page) {
  await page.evaluate(() => { document.querySelector('#symElResult details.sym-el-picks').open = true; });
  await page.waitForTimeout(200);
}

/** Click the position toggle of one element, by its full text ('m ⊥ [001] at z=0'). */
async function clickPos(page, text) {
  await page.evaluate((text) => [...document.querySelectorAll('#symElResult .sym-el-pos')]
    .find((p) => p.title.split('\n')[0].replace(/ \(\d+ copies in the cell\)$/, '') === text).click(), text);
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
    const box = document.getElementById('symElResult');
    const drawnIds = render.drawnSymmetryElements();
    const familyOf = new Map((model?.elements ?? []).map((e) => [e.id, e.family]));
    const byFamily = {};
    for (const id of drawnIds) byFamily[familyOf.get(id)] = (byFamily[familyOf.get(id)] || 0) + 1;
    const all = (selector) => (box ? [...box.querySelectorAll(selector)] : []);
    const keyRows = all('.sym-el-key-row');
    const positions = all('.sym-el-pos');
    const idCount = (els) => els.reduce((n, el) => n + el.dataset.ids.split(' ').length, 0);
    const checkedBtn = box?.querySelector('[data-view="checked"]');
    return {
      hasModel: !!model,
      hm: model?.info?.hm ?? null,
      inScene: !!group && app.scene.children.includes(group),
      drawn: drawnIds.length,
      total: model?.elements?.length ?? 0,
      byFamily,
      stats: render.symmetryElementsDrawStats(),
      families: render.symmetryElementFamilies(),
      // The card's one switch.
      show: document.getElementById('symElShowBtn')?.getAttribute('aria-pressed') === 'true',
      showText: document.getElementById('symElShowBtn')?.textContent.trim() ?? '',
      showActive: !!document.getElementById('symElShowBtn')?.classList.contains('sym-btn-active'),
      boxHidden: box?.hidden ?? true,
      // The single elements: a line per symbol and orientation, a toggle per position.
      lines: all('.sym-el-item').length,
      positions: positions.length,
      posIds: idCount(positions),
      posIdsByFamily: Object.fromEntries(all('.sym-el-group').map((g) => [g.dataset.family,
        idCount([...g.querySelectorAll('.sym-el-pos')])])),
      positionsByFamily: Object.fromEntries(all('.sym-el-group').map((g) => [g.dataset.family,
        g.querySelectorAll('.sym-el-pos').length])),
      linesByFamily: Object.fromEntries(all('.sym-el-group').map((g) => [g.dataset.family,
        g.querySelectorAll('.sym-el-item').length])),
      // Families with something on screen in the list.
      groupsListed: all('.sym-el-group').filter((g) => g.querySelector('.sym-el-item:not(.is-hidden)'))
        .map((g) => g.dataset.family),
      text: box ? box.textContent.replace(/\s+/g, ' ').trim() : '',
      note: box?.querySelector('.sym-el-view-note')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      // Each position's full element text ('m ⊥ [001] at z=0'), from its tooltip.
      entries: positions.map((p) => p.title.split('\n')[0].replace(/ \(\d+ copies in the cell\)$/, '')),
      // The key: per symbol its label and tick, rows switched off, and each family's tick.
      keys: keyRows.map((r) => `${r.querySelector('.sym-el-key-symbol').textContent}:${r.querySelector('.sym-el-key-tick').checked}`),
      keysOff: keyRows.filter((r) => r.classList.contains('is-off')).map((r) => r.dataset.symbol),
      familyTicks: Object.fromEntries(all('.sym-el-family-tick').map((i) => [i.dataset.family,
        (i.indeterminate && 'mixed') || (i.checked ? 'on' : 'off')])),
      // What the old card had and this one must not: a box per family, chips, "Show only checked".
      oldControls: document.querySelectorAll('#symElPlanesChk, #symElAxesChk, #symElInversionChk, '
        + '#symElCard .sym-el-chip, #symElCard [data-only], #symElCard .sym-el-hidden-note').length,
      checkedButton: checkedBtn ? { disabled: checkedBtn.disabled, label: checkedBtn.textContent.trim() } : null,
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
    const card = document.getElementById('symElCard');
    return {
      titles,
      showLabel: document.getElementById('symElShowBtn')?.textContent.trim(),
      showIsButton: document.getElementById('symElShowBtn')?.matches('button.calcButton') ?? false,
      // Only the legend option; no box per family.
      boxes: [...card.querySelectorAll('input[type="checkbox"]')].map((i) => i.id),
      opacity: Number(document.getElementById('symElOpacityInput')?.value),
    };
  });
  H.check('Symmetry panel has a "Symmetry elements" card', card.titles.includes('Symmetry elements'),
    card.titles.join(' | '));
  H.check('one green Show button for every family, no box per family',
    card.showLabel === 'Show Symmetry Elements' && card.showIsButton
    && card.boxes.join() === 'symElLegendChk', `${card.showLabel} / ${card.boxes.join()}`);
  const s0 = await state(page);
  H.check('everything starts off: no model, no group, list hidden',
    !s0.hasModel && !s0.inScene && !s0.show && s0.boxHidden, JSON.stringify({ show: s0.show, box: s0.boxHidden }));
  H.check('plane opacity slider starts at the stored value', Math.abs(card.opacity - 0.16) < 1e-9, String(card.opacity));

  const blank = await H.shotCanvas(page, 'symel_off');

  // --- YBCO (Pmmm): the switch, then planes only ---------------------------
  // YBCO as loaded is a conventional cell of Pmmm (a and b the other way round
  // from moyo's): drawn in as it is, without the question (toggle would answer
  // it with Make the conventional cell); the card's own button symmetrises.
  await toggle(page, 'symElShowBtn');
  const inPlace = await state(page);
  H.check('YBCO, a conventional cell of Pmmm, is drawn in as it is, without asking, and the card offers the standard cell',
    inPlace.hasModel && inPlace.hm === 'Pmmm' && !/^sym_conv_/.test(inPlace.structureName)
      && /this cell \(a conventional cell of its group\)/.test(inPlace.text)
      && /Drawn in this cell, a conventional cell of Pmmm\./.test(inPlace.text)
      && /Make the conventional cell adds the symmetrised standard cell as a new structure/.test(inPlace.text),
    `${inPlace.structureName}: ${inPlace.text.slice(0, 300)}`);
  await page.evaluate(() => document.querySelector('#symElResult [data-action="make-conventional"]').click());
  await page.waitForTimeout(1500);
  const shown = await state(page);
  H.check('switching on runs moyo and holds Pmmm elements', shown.hasModel && shown.hm === 'Pmmm', shown.hm);
  H.check('Make the conventional cell symmetrises YBCO to the standard cell, and the status says so',
    /^sym_conv_/.test(shown.structureName) && /symmetris/i.test(shown.status), `${shown.structureName} / ${shown.status}`);
  H.check('the one switch draws all three families: every family and every symbol ticked in the key',
    shown.show && shown.inScene && shown.families.planes && shown.families.axes && shown.families.inversion
      && JSON.stringify(shown.familyTicks) === '{"planes":"on","axes":"on","inversion":"on"}'
      && shown.keys.length > 0 && shown.keys.every((k) => k.endsWith(':true')) && shown.keysOff.length === 0
      && shown.byFamily.planes === 3 && shown.byFamily.axes === 3,
    JSON.stringify({ families: shown.families, ticks: shown.familyTicks, keys: shown.keys, byFamily: shown.byFamily }));
  H.check('...and the button turns into Hide Symmetry Elements, active, as Show Asymmetric Unit does',
    shown.showText === 'Hide Symmetry Elements' && shown.showActive, `${shown.showText} ${shown.showActive}`);
  H.check('...and the card has no family checkboxes, no chips and no "Show only checked"; Checked waits for a tick',
    shown.oldControls === 0 && JSON.stringify(shown.checkedButton) === '{"disabled":true,"label":"Checked"}',
    JSON.stringify({ old: shown.oldControls, checked: shown.checkedButton }));
  // Planes only: the other two families unticked in the key.
  await familyTick(page, 'axes');
  await familyTick(page, 'inversion');
  const p = await state(page);
  H.check('unticking a family in the key leaves only the planes drawn, its tick on and the others off',
    p.inScene && Object.keys(p.byFamily).join() === 'planes'
      && JSON.stringify(p.familyTicks) === '{"planes":"on","axes":"off","inversion":"off"}'
      && p.keysOff.length > 0 && p.keys.filter((k) => k.endsWith(':true')).join() === 'm:true',
    JSON.stringify({ byFamily: p.byFamily, ticks: p.familyTicks, keys: p.keys }));
  // The start: the symbol, in full P 2/m 2/m 2/m - with only the planes
  // ticked, its three mirrors, the ones through the middle of the cell.
  H.check('it starts at Representatives: P 2/m 2/m 2/m as three parts, its button pressed',
    p.view.kind === 'symbol' && p.full === 'P 2/m 2/m 2/m' && p.tiles.join(' ') === '2/m 2/m 2/m'
      && p.viewPressed.join() === 'symbol' && /in full is P 2\/m 2\/m 2\/m/.test(p.text),
    JSON.stringify({ view: p.view, full: p.full, tiles: p.tiles, pressed: p.viewPressed }));
  const label = await page.evaluate(() => document.querySelector('#symElResult [data-view="symbol"]')?.textContent.trim());
  H.check('...the view is named Representatives', label === 'Representatives', label);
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
  // The single elements: closed at first; opened, it stays open through a rebuild.
  const picks = await page.evaluate(async () => {
    const pm = await import('./ui/panels/PanelManager.js');
    const details = () => document.querySelector('#symElResult details.sym-el-picks');
    const first = { open: details().open, summary: details().querySelector('summary').textContent.trim() };
    details().open = true;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const stored = pm.getPanelPref('symmetryPicksOpen');
    document.querySelector('#symElResult [data-view="all"]').click(); // rebuilds the card
    return { first, stored, after: details().open };
  });
  H.check('"Pick single elements" is closed at first, counts the classes, and stays open once opened',
    picks.first.open === false && picks.first.summary === 'Pick single elements (6 planes, 12 axes, 8 points)'
      && picks.stored === true && picks.after === true, JSON.stringify(picks));
  const line001 = await page.evaluate(() => {
    const li = [...document.querySelectorAll('#symElResult .sym-el-item')]
      .find((item) => item.dataset.line === 'm|⊥ [001]');
    return li ? {
      name: `${li.querySelector('.sym-el-row .sym-el-symbol').textContent} ${li.querySelector('.sym-el-locus').textContent}`,
      values: [...li.querySelectorAll('.sym-el-pos')].map((pos) => pos.textContent.trim()),
      z0: [...li.querySelectorAll('.sym-el-pos')].find((pos) => pos.textContent.trim() === '0')?.title ?? '',
    } : null;
  });
  H.check('the list has a line per orientation, a position per distinct plane, covering every drawn copy',
    p.linesByFamily.planes === 3 && p.positionsByFamily.planes === 6 && p.posIdsByFamily.planes === p.drawn
      && p.groupsListed.join() === 'planes',
    JSON.stringify({ lines: p.linesByFamily, positions: p.positionsByFamily, ids: p.posIdsByFamily, listed: p.groupsListed }));
  H.check('and names them as the tables do: "m ⊥ [001] z = 0 ½", the copies in the tooltip',
    p.entries.includes('m ⊥ [001] at z=0') && !!line001 && line001.name === 'm ⊥ [001] z ='
      && line001.values.join(' ') === '0 ½' && /^m ⊥ \[001\] at z=0 \(2 copies in the cell\)\n/.test(line001.z0),
    JSON.stringify(line001));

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
  await familyTick(page, 'axes');
  await familyTick(page, 'inversion');
  const all = await state(page);
  H.check('all three families drawn and listed, each family ticked again',
    all.byFamily.planes === 9 && all.byFamily.axes > 0 && all.byFamily.inversion > 0
      && all.groupsListed.join() === 'planes,axes,inversion'
      && JSON.stringify(all.familyTicks) === '{"planes":"on","axes":"on","inversion":"on"}', JSON.stringify(all.byFamily));
  H.check('Pmmm: 2-fold axes and 27 inversion centres',
    all.entries.some((e) => e.startsWith('2 ∥ [001] at')) && all.byFamily.inversion === 27,
    `${all.byFamily.inversion} centres`);
  H.check('a quiet group hides nothing: every symbol ticked in the key', all.keys.length > 0
    && all.keys.every((c) => c.endsWith(':true')) && all.keysOff.length === 0, all.keys.join(' '));
  H.check('no second symmetrised copy for the other families',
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
  H.check('Representatives: one element per part - its 2-fold axis and its mirror - six in all, nothing else',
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
  H.check('the same part again goes back to Representatives', backToSymbol.view.kind === 'symbol'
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
    const sorted = (ids) => [...ids].sort().join(' ');
    const lit = () => sorted(render.highlightedSymmetryElements());
    const leave = (el) => el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    // A line with more than one position: '2 ∥ [001] x, y = 0, 0  0, ½ ...'.
    const item = [...document.querySelectorAll('#symElResult .sym-el-item')]
      .find((li) => li.closest('.sym-el-group')?.dataset.family === 'axes' && li.querySelectorAll('.sym-el-pos').length > 1);
    const row = item.querySelector('.sym-el-row');
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const ids = row.dataset.ids.split(' ');
    const highlighted = render.highlightedSymmetryElements();
    // The base meshes dim; the picked elements are merged into an overlay
    // drawn at full strength on top.
    const root = groups.symmetryElementsGroup;
    const overlay = root.userData.overlay.children;
    const litOpacity = overlay.filter((m) => m.userData.symPart === 'solid').map((m) => m.material.opacity);
    const litIds = [...new Set(overlay.flatMap((m) => m.userData.symIds))].sort();
    const dim = root.children.filter((m) => m.isMesh && m.userData.symPart === 'solid').map((m) => m.material.opacity);
    const overlayExact = litIds.join(' ') === sorted(ids);
    leave(row);
    const after = render.highlightedSymmetryElements().length;
    // One position: just its copies.
    const pos = item.querySelectorAll('.sym-el-pos')[1];
    pos.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const posLit = lit() === sorted(pos.dataset.ids.split(' ')) && pos.dataset.ids.split(' ').length < ids.length;
    leave(pos);
    const posAfter = render.highlightedSymmetryElements().length;
    // Focus on the line (its tick): every position on it.
    const lineTick = item.querySelector('.sym-el-line-tick');
    lineTick.focus();
    const focusLit = document.activeElement === lineTick && lit() === sorted(ids);
    lineTick.blur();
    const blurAfter = render.highlightedSymmetryElements().length;
    // A click pins it past the pointer leaving. A second click releases the
    // pin (the pointer is still on the entry, so it stays lit until it leaves).
    row.click();
    leave(row);
    const pinned = lit() === sorted(ids) && row.classList.contains('is-pinned');
    row.click();
    leave(row);
    const released = render.highlightedSymmetryElements().length === 0 && !row.classList.contains('is-pinned');
    return { ids, highlighted, lit: litOpacity, dim, after, pinned, released, overlayExact, posLit, posAfter, focusLit, blurAfter };
  });
  H.check('hovering a line highlights exactly its elements, every position on it',
    [...hover.highlighted].sort().join(' ') === [...hover.ids].sort().join(' '),
    `${hover.highlighted.length} of ${hover.ids.length}`);
  H.check('...drawn at full strength in an overlay holding exactly them, while the rest dim',
    hover.lit.length > 0 && hover.lit.every((o) => o === 1) && hover.dim.length > 0 && hover.dim.every((o) => o < 0.5)
      && hover.overlayExact, `lit ${hover.lit.slice(0, 3)} dim ${hover.dim.slice(0, 3)} exact ${hover.overlayExact}`);
  H.check('leaving the line clears the highlight', hover.after === 0, String(hover.after));
  H.check('hovering one position lights just its copies; focusing the line\'s tick lights the whole line',
    hover.posLit && hover.posAfter === 0 && hover.focusLit && hover.blurAfter === 0,
    JSON.stringify({ pos: hover.posLit, posAfter: hover.posAfter, focus: hover.focusLit, blur: hover.blurAfter }));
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
        glyphs: count(/class="symel-glyph"/g), balls: count(/class="symel-ball"/g), rings: count(/class="symel-ring"/g),
        labelled: /inkscape:label="m ⊥ \[001\] at z=0"/.test(text),
      };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  });
  H.check('vector SVG export draws the elements: plane faces, outlines and axes, symbols, centres',
    svg.ok && svg.svg && svg.atoms > 0 && svg.faces >= 9 && svg.lines > 0 && svg.glyphs > 0 && svg.rings > 0
      && svg.labelled, JSON.stringify(svg));

  // --- family off -------------------------------------------------------------
  await familyTick(page, 'planes');
  const noPlanes = await state(page);
  const greyed = await page.evaluate(() => {
    const box = document.getElementById('symElResult');
    const planesGroup = box.querySelector('.sym-el-group[data-family="planes"]');
    return {
      keyRowsOff: [...box.querySelectorAll('.sym-el-key-family[data-family="planes"] + .sym-el-key-list .sym-el-key-row')]
        .every((r) => r.classList.contains('is-off')),
      linesHidden: [...planesGroup.querySelectorAll('.sym-el-item')].every((li) => li.classList.contains('is-hidden')),
    };
  });
  H.check('unticking a family in the key removes it from scene and list, keeps the others',
    !noPlanes.byFamily.planes && noPlanes.byFamily.axes > 0 && noPlanes.groupsListed.join() === 'axes,inversion'
      && noPlanes.familyTicks.planes === 'off' && greyed.keyRowsOff && greyed.linesHidden,
    JSON.stringify({ byFamily: noPlanes.byFamily, ticks: noPlanes.familyTicks, greyed }));

  // --- the switch off and on again: the key's choices stay, nothing recomputed --
  await toggle(page, 'symElShowBtn');
  const switchedOff = await state(page);
  H.check('switching off draws nothing and hides the result, but keeps the elements',
    !switchedOff.show && !switchedOff.inScene && switchedOff.drawn === 0 && switchedOff.boxHidden && switchedOff.hasModel
      && !switchedOff.families.planes && !switchedOff.families.axes && !switchedOff.families.inversion,
    JSON.stringify({ show: switchedOff.show, families: switchedOff.families, box: switchedOff.boxHidden }));
  H.check('...and the button says Show Symmetry Elements again', switchedOff.showText === 'Show Symmetry Elements'
    && !switchedOff.showActive, switchedOff.showText);
  await toggle(page, 'symElShowBtn');
  const switchedOn = await state(page);
  H.check('...and on again: every family back, the planes still unticked, no recompute',
    switchedOn.show && switchedOn.drawnIds.join() === noPlanes.drawnIds.join() && switchedOn.familyTicks.planes === 'off'
      && switchedOn.stats.shapeBuilds === noPlanes.stats.shapeBuilds && switchedOn.structureName === noPlanes.structureName
      && switchedOn.view.kind === noPlanes.view.kind,
    JSON.stringify({ drawn: [noPlanes.drawn, switchedOn.drawn], ticks: switchedOn.familyTicks,
      builds: [noPlanes.stats.shapeBuilds, switchedOn.stats.shapeBuilds] }));

  // --- a cubic structure: elements go with the structure they belong to ------
  await load(page, SRTIO3, 'SrTiO3');
  await page.evaluate(async () => (await import('./core/crystal-viewer.js')).updateVisualization({}));
  await openSymmetry(page);
  const switched = await state(page);
  H.check('loading another structure drops the elements, unticks the switch and hides the list',
    !switched.hasModel && !switched.inScene && !switched.show && switched.boxHidden,
    JSON.stringify({ model: switched.hasModel, scene: switched.inScene, show: switched.show }));

  // Axes only: the switch, then the planes and the points unticked in the key.
  await toggle(page, 'symElShowBtn');
  await familyTick(page, 'planes');
  await familyTick(page, 'inversion');
  const cubicStart = await state(page);
  H.check('a new structure starts at the symbol again: P 4/m -3 2/m, its 4, 3 and 2 through the cell centre',
    cubicStart.view.kind === 'symbol' && cubicStart.full === 'P 4/m -3 2/m'
      && cubicStart.tiles.join(' ') === '4/m -3 2/m' && cubicStart.drawn === 3 && cubicStart.byFamily.axes === 3,
    JSON.stringify({ view: cubicStart.view, full: cubicStart.full, drawn: cubicStart.drawn }));
  const axesKeys = (s) => s.keys.filter((k) => /^[2346]/.test(k));
  H.check('...the busy-cell rule leaves the symbol alone: every axis ticked in the key, no busy-cell note',
    axesKeys(cubicStart).length > 3 && axesKeys(cubicStart).every((c) => c.endsWith(':true'))
      && cubicStart.familyTicks.axes === 'on' && !/busy cell/.test(cubicStart.text), axesKeys(cubicStart).join(' '));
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
  // tick in the key brings a kind back.
  H.check('Everything leaves out a busy cell\'s screw axes: unticked in the key, the axes tick part-ticked',
    cubic.keys.includes('2₁:false') && cubic.keys.includes('3₁:false') && cubic.keys.includes('4:true')
      && cubic.keysOff.includes('2_1') && cubic.familyTicks.axes === 'mixed', cubic.keys.join(' '));
  H.check('...and the card says so, once, pointing at the key',
    /^Every element in the cell, but a busy cell starts without its [^:]*2₁[^:]*: tick them in the key\.$/.test(cubic.note)
      && (cubic.text.match(/busy cell/g) || []).length === 1, cubic.note);
  H.check('only the shown kinds are drawn', cubic.drawn === cubicCounts.four + cubicCounts.three
    + cubicCounts.twos, `${cubic.drawn} drawn`);
  // A hidden kind's entry has nothing on screen: hovering it lights nothing
  // and dims nothing.
  const hiddenHover = await page.evaluate(async () => {
    const { groups } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const item = [...document.querySelectorAll('#symElResult .sym-el-item.is-hidden')]
      .find((li) => li.querySelector('.sym-el-row .sym-el-symbol').textContent === '2₁');
    const row = item?.querySelector('.sym-el-row.is-hidden');
    const pos = item?.querySelector('.sym-el-pos.is-hidden');
    const root = groups.symmetryElementsGroup;
    const probe = (el) => {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const out = {
        highlighted: render.highlightedSymmetryElements().length,
        overlay: root.userData.overlay.children.length,
        dimmed: root.children.filter((m) => m.isMesh).some((m) => m.material.opacity !== 1),
      };
      el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      return out;
    };
    return { found: !!row && !!pos, row: row ? probe(row) : null, pos: pos ? probe(pos) : null };
  });
  H.check('hovering the line or a position of a kind unticked in the key lights nothing and dims nothing',
    hiddenHover.found && [hiddenHover.row, hiddenHover.pos].every((o) => o.highlighted === 0 && o.overlay === 0 && !o.dimmed),
    JSON.stringify(hiddenHover));

  // Key ticks only re-merge what is already worked out: the elements stay the
  // same objects, and an element's shape is built once, however often its
  // tick goes off and on.
  await page.evaluate(async () => {
    window.__symelElements = (await import('./render/index.js')).symmetryElementsModel().elements;
  });
  await keyTick(page, '2_1');
  const withScrews = await state(page);
  H.check('ticking a busy-hidden kind in the key draws it', withScrews.keys.includes('2₁:true')
    && !withScrews.keysOff.includes('2_1') && withScrews.drawn === cubic.drawn + cubicCounts.twoOne,
  `${cubic.drawn} -> ${withScrews.drawn}`);
  H.check('...with its subscripts in a text mesh of its own tint',
    await page.evaluate(async () => {
      const { groups } = await import('./state/store.js');
      const text = groups.symmetryElementsGroup.children.find((m) => m.userData.symPart === 'text'
        && m.userData.symTint === 'axis');
      const els = (await import('./render/index.js')).symmetryElementsModel().elements;
      return !!text && text.userData.symIds.every((id) => els.find((e) => e.id === id).screw > 0);
    }));
  await keyTick(page, '2_1');
  await keyTick(page, '2_1');
  await keyTick(page, '2_1');
  const reuse = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    return { same: render.symmetryElementsModel().elements === window.__symelElements,
      stats: render.symmetryElementsDrawStats() };
  });
  H.check('key ticks re-merge without recomputing: same elements, no shape built twice',
    reuse.same && reuse.stats.shapeBuilds === withScrews.stats.shapeBuilds
      && reuse.stats.merges === withScrews.stats.merges + 3, JSON.stringify({ before: withScrews.stats, after: reuse.stats }));

  // A new tolerance recomputes (it can mean a new group) - once, with the
  // families and the user's own key ticks kept.
  await keyTick(page, '4');
  const tolBefore = await state(page);
  await page.evaluate(() => {
    const input = document.getElementById('symTolInput');
    window.__symelTol = input.value;
    input.value = String(Number(input.value) * 2);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(800);
  const tolAfter = await state(page);
  H.check('a tolerance change keeps the families and the key ticks the user set, in one rebuild',
    tolAfter.hm === 'Pm-3m' && tolAfter.keys.join(' ') === tolBefore.keys.join(' ') && tolAfter.keys.includes('4:false')
      && JSON.stringify(tolAfter.families) === JSON.stringify(tolBefore.families)
      && JSON.stringify(tolAfter.familyTicks) === JSON.stringify(tolBefore.familyTicks)
      && tolAfter.stats.merges === tolBefore.stats.merges + 1 && tolAfter.drawn === tolBefore.drawn,
    JSON.stringify({ keys: tolAfter.keys, merges: [tolBefore.stats.merges, tolAfter.stats.merges] }));
  // The note names only the busy-cell defaults; the user's own 4 shows as off in the key.
  const busyListed = (tolAfter.note.match(/busy cell starts without its ([^:]*):/)?.[1] ?? '').split(',').map((t) => t.trim());
  H.check('...the key keeps 4 off, and the note still names the busy-cell defaults (not the user\'s 4)',
    tolAfter.keysOff.includes('4') && busyListed.includes('3₁') && !busyListed.includes('4') && !busyListed.includes('2₁'),
    tolAfter.note);
  await page.evaluate(() => {
    const input = document.getElementById('symTolInput');
    input.value = window.__symelTol;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(800);
  await keyTick(page, '4');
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
    await familyTick(page, 'planes');
    await familyTick(page, 'inversion');
    await shot(page, 'pm3m_srtio3_dark');
    await familyTick(page, 'planes');
    await familyTick(page, 'inversion');
    await page.evaluate(async () => (await import('./ui/ThemeManager.js')).applyTheme('default', 'light'));
    await page.waitForTimeout(1000);
  }
  await familyTick(page, 'planes');
  await familyTick(page, 'inversion');
  await shot(page, 'pm3m_srtio3_all');
  await view(page, [0.0001, 0.0001, 1]);
  await familyTick(page, 'planes');
  await shot(page, 'pm3m_srtio3_down_c');

  // --- a primitive cell: symmetrised, then elements on the conventional one --
  await load(page, CU_PRIMITIVE, 'Cu_fcc_primitive');
  await openSymmetry(page);
  await toggle(page, 'symElShowBtn');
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
  await showView(page, 'all');
  const cuDefault = await state(page);
  H.check('Fm-3m Everything: the busy cell starts without its screws, says so, and the axes tick is part-ticked',
    cuDefault.note === 'Every element in the cell, but a busy cell starts without its 4₂, 3₁, 3₂, 2₁, -4: tick them in the key.'
      && cuDefault.familyTicks.axes === 'mixed' && cuDefault.keysOff.includes('4_2') && cuDefault.keysOff.includes('2_1'),
    JSON.stringify({ note: cuDefault.note, ticks: cuDefault.familyTicks, off: cuDefault.keysOff }));
  H.check('Fm-3m: one line per symbol and orientation, far fewer than the positions on them',
    cuDefault.lines > 10 && cuDefault.lines * 3 < cuDefault.positions && cuDefault.posIds === cuDefault.total,
    `${cuDefault.lines} lines, ${cuDefault.positions} positions, ${cuDefault.posIds} of ${cuDefault.total} elements`);
  // The positions sit in a column beside their line and wrap there; the
  // group counts positions both ways (listed, drawn), the copies in its tooltip.
  const cuLayout = await page.evaluate(() => {
    const box = document.getElementById('symElResult');
    const picks = box.querySelector('details.sym-el-picks');
    picks.open = true;
    const items = [...picks.querySelectorAll('.sym-el-item')];
    const beside = items.every((li) => {
      const row = li.querySelector('.sym-el-row').getBoundingClientRect();
      return [...li.querySelectorAll('.sym-el-pos')].every((b) => b.getBoundingClientRect().left >= row.right - 1);
    });
    const counts = [...picks.querySelectorAll('.sym-el-group-title .sym-el-count')].map((c) => {
      const m = c.textContent.match(/^(\d+) listed · (\d+) drawn$/);
      return { listed: Number(m?.[1]), drawn: Number(m?.[2]), title: c.title };
    });
    picks.open = false;
    return { beside, counts, wrapped: items.some((li) => li.querySelector('.sym-el-positions').getBoundingClientRect().height > 30) };
  });
  H.check('...positions sit beside their line, wrapping there; counts compare positions with positions',
    cuLayout.beside && cuLayout.wrapped && cuLayout.counts.length === 3
      && cuLayout.counts.every((c) => c.drawn <= c.listed && /positions listed are drawn/.test(c.title)),
    JSON.stringify(cuLayout));
  // Hovering a symbol in the key lights every drawn element of it, and nothing
  // for a kind the busy cell leaves out.
  const keyHover = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const els = render.symmetryElementsModel().elements;
    const hover = (symbol) => {
      const row = document.querySelector(`#symElResult .sym-el-key-row[data-symbol="${symbol}"]`);
      row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const lit = render.highlightedSymmetryElements().sort().join(' ');
      row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      return lit;
    };
    const drawnOf = (symbol) => els.filter((e) => e.symbol === symbol && render.isSymmetryElementDrawn(e))
      .map((e) => e.id).sort().join(' ');
    return {
      four: hover('4') === drawnOf('4') && drawnOf('4').length > 0,
      screw: hover('4_2'),
      after: render.highlightedSymmetryElements().length,
    };
  });
  H.check('hovering a key row lights exactly the drawn elements of its symbol, and a busy-hidden one nothing',
    keyHover.four && keyHover.screw === '' && keyHover.after === 0, JSON.stringify(keyHover));
  // A part-ticked family's tick shows every symbol of it, the busy cell's too.
  for (const [family, tick] of Object.entries(cuDefault.familyTicks)) {
    if (tick === 'mixed') await familyTick(page, family);
  }
  const cuAll = await state(page);
  H.check('ticking a part-ticked family shows every symbol of it, the busy cell\'s screws included',
    JSON.stringify(cuAll.familyTicks) === '{"planes":"on","axes":"on","inversion":"on"}' && cuAll.keysOff.length === 0
      && cuAll.keys.includes('4₂:true') && cuAll.keys.includes('2₁:true') && cuAll.note === 'Every element in the cell.'
      && cuAll.drawn === cuAll.posIds, JSON.stringify({ ticks: cuAll.familyTicks, keys: cuAll.keys, note: cuAll.note }));
  const cuHover = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const row = [...document.querySelectorAll('#symElResult .sym-el-row')]
      .find((r) => r.querySelector('.sym-el-symbol').textContent === '4₂');
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const stats = render.symmetryElementsDrawStats();
    row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    return stats;
  });
  H.check('Fm-3m with every family and every symbol on draws in at most 10 meshes',
    cuAll.drawn > 500 && cuAll.keys.every((c) => c.endsWith(':true')) && cuAll.stats.drawCalls <= 10,
    `${cuAll.drawn} elements in ${cuAll.stats.drawCalls} meshes (busy default: ${cuDefault.drawn} in ${cuDefault.stats.drawCalls})`);
  H.check('...and a highlight adds a small overlay, not a mesh per element',
    cuHover.overlay > 0 && cuHover.overlay <= 4 && cuHover.base === cuAll.stats.base, JSON.stringify(cuHover));
  console.log(`  [info] Fm-3m draw calls: busy default ${cuDefault.stats.drawCalls} for ${cuDefault.drawn} elements, `
    + `all ticked ${cuAll.stats.drawCalls} for ${cuAll.drawn}`);

  // --- rutile: the key, the tooltips, picking, the legend --------------------
  await load(page, RUTILE, 'rutile');
  await openSymmetry(page);
  await toggle(page, 'symElShowBtn');
  const rutileStart = await state(page);
  H.check('rutile starts at P 4₂/m 2₁/n 2/m: 4₂ and m, 2₁ and n, 2 and m, one each',
    rutileStart.view.kind === 'symbol' && rutileStart.tiles.join(' ') === '4₂/m 2₁/n 2/m' && rutileStart.drawn === 6
      && rutileStart.parts.map((part) => part.direction.join('')).join(' ') === '001 100 1-10',
    JSON.stringify({ tiles: rutileStart.tiles, drawn: rutileStart.drawn }));
  // Hovering a part of the symbol previews what clicking it draws: lit over
  // the view drawn (drawn now or not), the rest dimmed; the view, what is
  // drawn and the card stay as they are, and leaving ends the preview.
  const hoverTile = (k) => page.evaluate(async (k) => {
    const render = await import('./render/index.js');
    const { groups } = await import('./state/store.js');
    const tile = document.querySelector(`#symElResult .sym-el-part[data-part="${k}"]`);
    const snap = () => JSON.stringify({ view: render.symmetryView(), drawn: render.drawnSymmetryElements().length });
    const before = snap();
    tile.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const preview = render.previewedSymmetryElements().sort();
    const root = groups.symmetryElementsGroup;
    const overlayIds = [...new Set(root.userData.overlay.children.flatMap((m) => m.userData.symIds))].sort();
    const solids = root.children.filter((m) => m.isMesh && m.userData.symPart === 'solid');
    const dimmed = solids.length > 0 && solids.every((m) => m.material.opacity < 0.5);
    const unchanged = snap() === before && document.contains(tile);
    tile.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    const after = render.previewedSymmetryElements().length + render.highlightedSymmetryElements().length;
    return { preview, overlayExact: overlayIds.join(' ') === preview.join(' '), dimmed, unchanged, after };
  }, k);
  const drawnNow = async () => (await page.evaluate(async () => (await import('./render/index.js'))
    .drawnSymmetryElements())).sort();
  const fromSymbol = await hoverTile(1);
  await clickPart(page, 1);
  const along100 = await drawnNow();
  const onPressed = await hoverTile(1);
  await clickPart(page, 1);
  // The pointer is still on the part just clicked (the card was rebuilt under
  // it): no preview of the next click until it has left.
  const rightAfter = await hoverTile(1);
  const backAgain = await hoverTile(1);
  await showView(page, 'all');
  const fromAll = await hoverTile(1);
  const ok = (h) => h.overlayExact && h.dimmed && h.unchanged && h.after === 0;
  const none = (h) => h.preview.length === 0 && !h.dimmed && h.unchanged && h.after === 0;
  H.check('hovering 2₁/n [100] in Representatives previews exactly what clicking it draws (everything along [100])',
    fromSymbol.preview.join() === along100.join() && along100.length > 2 && ok(fromSymbol),
    `${fromSymbol.preview.length} previewed vs ${along100.length} drawn on click; ${JSON.stringify({ ...fromSymbol, preview: undefined })}`);
  H.check('...the pressed part previews nothing: what it draws is on screen', none(onPressed),
    JSON.stringify({ ...onPressed, preview: onPressed.preview.length }));
  H.check('...a part just clicked previews nothing until the pointer has left it, then again',
    none(rightAfter) && backAgain.preview.join() === along100.join() && ok(backAgain),
    `${rightAfter.preview.length} then ${backAgain.preview.length}`);
  H.check('...and from Everything the same [100] set, the rest dimmed, nothing switched',
    fromAll.preview.join() === along100.join() && ok(fromAll), `${fromAll.preview.length} vs ${along100.length}`);
  const key = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const symbols = await import('./render/symmetrySymbols.js');
    const els = render.symmetryElementsModel().elements;
    const box = document.getElementById('symElResult');
    const details = box.querySelector('details.sym-el-key:not(.sym-el-picks)');
    const rows = [...details.querySelectorAll('.sym-el-key-row')];
    const row42 = rows.find((r) => r.dataset.symbol === '4_2');
    const rulesBox = details.querySelector('details.sym-el-rules');
    const nLine = [...box.querySelectorAll('.sym-el-item')]
      .find((li) => li.querySelector('.sym-el-row .sym-el-symbol').textContent === 'n');
    const own42 = els.filter((e) => e.symbol === '4_2');
    return {
      hm: render.symmetryElementsModel().info.hm,
      where: box.querySelector('.sym-el-where')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      open: !!details?.open,
      summary: details?.querySelector('summary')?.textContent.trim(),
      intro: details?.querySelector('.sym-el-key-intro')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      listed: rows.map((r) => r.dataset.symbol),
      expected: symbols.sortSymbols(new Set(els.map((e) => e.symbol))),
      // Per family a header with its tick and how many it draws, then its symbols.
      families: [...details.querySelectorAll('.sym-el-key-family')].map((f) => ({
        family: f.dataset.family,
        tick: !!f.querySelector(`input.sym-el-family-tick[data-family="${f.dataset.family}"]`),
        count: f.querySelector('.sym-el-count')?.textContent.trim() ?? '',
        drawn: els.filter((e) => e.family === f.dataset.family && render.isSymmetryElementDrawn(e)).length,
        symbols: [...(f.nextElementSibling?.querySelectorAll('.sym-el-key-row') ?? [])]
          .every((r) => symbols.symbolMeaning(r.dataset.symbol).family === f.dataset.family),
      })),
      glyphs: rows.every((r) => {
        const tint = symbols.symbolMeaning(r.dataset.symbol).tint;
        return !!r.querySelector(`svg.sym-glyph .sym-glyph-${tint}`) && !!r.querySelector('input.sym-el-key-tick');
      }),
      screw: {
        symbol: row42?.querySelector('.sym-el-key-symbol')?.textContent,
        text: row42?.querySelector('.sym-el-key-text')?.textContent,
        count: row42?.querySelector('.sym-el-key-count')?.textContent,
        title: row42?.title ?? '',
      },
      count42: `${own42.filter((e) => render.isSymmetryElementDrawn(e)).length}/${own42.length}`,
      rules: [...details.querySelectorAll('.sym-el-key-rule')].map((p) => p.textContent),
      rulesInside: [...details.querySelectorAll('.sym-el-key-rule')].every((p) => rulesBox?.contains(p)),
      rulesSummary: rulesBox?.querySelector('summary')?.textContent.trim() ?? '',
      rulesOpen: !!rulesBox?.open,
      keyTitle: row42?.title ?? '',
      lineTitle: nLine?.querySelector('.sym-el-row')?.title ?? '',
      posTitle: nLine?.querySelector('.sym-el-pos')?.title ?? '',
      meaning42: symbols.symbolMeaning('4_2').line,
      meaningN: symbols.symbolMeaning('n').line,
    };
  });
  H.check('rutile is P4_2/mnm with all three families drawn', key.hm === 'P4_2/mnm', key.hm);
  H.check('the card names the group, the cell and the tolerance in one plain line',
    /^P4₂\/mnm \(136\), conventional cell, tolerance [\d.]+ Å\.$/.test(key.where), key.where);
  H.check('the key is open the first time and lists exactly the group\'s symbols, in key order',
    key.open && key.summary === 'Graphical symbols of symmetry elements'
      && key.intro.startsWith('Tick what to draw; hover a symbol to find it in 3D.')
      && /International Tables \(Vol\. A, 2\.1\.2\)/.test(key.intro) && key.listed.join(' ') === key.expected.join(' ')
      && key.listed.includes('4_2') && key.listed.includes('-4'), `${key.listed.join(' ')} vs ${key.expected.join(' ')}`);
  H.check('...grouped by family, each with its tick and how many it draws',
    key.families.map((f) => f.family).join() === 'planes,axes,inversion'
      && key.families.every((f) => f.tick && f.symbols && f.count === `${f.drawn} drawn`), JSON.stringify(key.families));
  H.check('...each symbol with its tick, its glyph in its own tint, a short name, drawn/total, the full line on hover',
    key.glyphs && key.screw.symbol === '4₂' && key.screw.text === 'fourfold screw axis, ½ shift'
      && key.screw.count === key.count42
      && key.screw.title.startsWith('4₂ — fourfold screw axis: turn 90° and move ½ along the axis (two barbs)'),
    JSON.stringify({ screw: key.screw, count: key.count42 }));
  H.check('...and how to read a screw symbol and a plane outline, once each, folded away',
    key.rules.length === 2 && /n\/gcd\(n, m\) barbs/.test(key.rules[0]) && /dash-dot/.test(key.rules[1])
      && key.rulesInside && key.rulesSummary === 'How to read screw axes and plane outlines' && !key.rulesOpen,
    key.rules.join(' | '));
  H.check('key rows and list lines say the same meaning in their tooltips',
    key.keyTitle.startsWith(key.meaning42) && key.lineTitle.startsWith(key.meaningN)
      && /glide \(/.test(key.posTitle), `${key.keyTitle} || ${key.lineTitle.split('\n')[0]} || ${key.posTitle.split('\n').slice(0, 2).join(' / ')}`);

  // The key's open state is remembered across rebuilds and panel builds.
  const keyState = await page.evaluate(async () => {
    const pm = await import('./ui/panels/PanelManager.js');
    const keyBox = () => document.querySelector('#symElResult details.sym-el-key:not(.sym-el-picks)');
    keyBox().open = false;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const stored = pm.getPanelPref('symmetryKeyOpen');
    document.querySelector('#symElResult .sym-el-key-tick[data-symbol="m"]').click(); // rebuilds the card
    document.querySelector('#symElResult .sym-el-key-tick[data-symbol="m"]').click();
    const after = keyBox().open;
    const ticked = document.querySelector('#symElResult .sym-el-key-tick[data-symbol="m"]').checked;
    keyBox().open = true;
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { stored, after, ticked, back: pm.getPanelPref('symmetryKeyOpen') };
  });
  H.check('closing the key is remembered through a rebuild, and opening it again too',
    keyState.stored === false && keyState.after === false && keyState.ticked && keyState.back === true,
    JSON.stringify(keyState));

  // --- picking: tick two positions, Checked draws only those -----------------
  await openPicks(page);
  const pickState = async () => page.evaluate(async () => {
    const { groups } = await import('./state/store.js');
    const render = await import('./render/index.js');
    const box = document.getElementById('symElResult');
    const items = [...box.querySelectorAll('.sym-el-item')];
    const positions = [...box.querySelectorAll('.sym-el-pos')];
    const meshIds = new Set((groups.symmetryElementsGroup?.children ?? [])
      .filter((m) => m.isMesh).flatMap((m) => m.userData.symIds));
    const checkedBtn = box.querySelector('[data-view="checked"]');
    return {
      drawn: render.drawnSymmetryElements().sort(),
      meshIds: [...meshIds].sort(),
      checked: render.checkedSymmetryElements().sort(),
      only: render.isSymmetryShowOnlyChecked(),
      view: render.symmetryView().kind,
      ticked: positions.filter((p) => p.getAttribute('aria-pressed') === 'true')
        .flatMap((p) => p.dataset.ids.split(' ')).sort(),
      visiblePositions: positions.filter((p) => !p.classList.contains('is-hidden')).length,
      visibleLines: items.filter((li) => !li.classList.contains('is-hidden')).length,
      lines: items.length,
      positions: positions.length,
      lineTicks: items.every((li) => li.querySelector('input.sym-el-pick.sym-el-line-tick')),
      // A line's tick against its positions: 'on', 'mixed' or 'off', by line.
      lineState: Object.fromEntries(items.map((li) => {
        const input = li.querySelector('.sym-el-line-tick');
        return [li.dataset.line, (input.indeterminate && 'mixed') || (input.checked ? 'on' : 'off')];
      })),
      pressed: [...box.querySelectorAll('[data-view]')].map((b) => `${b.dataset.view}:${b.getAttribute('aria-pressed')}`),
      checkedButton: checkedBtn ? { disabled: checkedBtn.disabled, label: checkedBtn.textContent.trim() } : null,
      count: box.querySelector('.sym-el-pickcount')?.textContent.trim() ?? null,
      clear: !!box.querySelector('[data-action="uncheck"]'),
      note: box.querySelector('.sym-el-view-note')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      symbols: render.drawnSymmetrySymbols(),
    };
  });
  const allPicked = await pickState();
  H.check('every line has a tick and every position a toggle, none ticked, and Checked waits for a tick',
    allPicked.positions > 10 && allPicked.lineTicks && allPicked.checked.length === 0 && allPicked.ticked.length === 0
      && JSON.stringify(allPicked.checkedButton) === '{"disabled":true,"label":"Checked"}' && allPicked.count === null
      && !allPicked.clear && allPicked.pressed.join() === 'symbol:false,all:true,checked:false',
    JSON.stringify({ ...allPicked, drawn: allPicked.drawn.length, meshIds: allPicked.meshIds.length }));
  // Click the nth position on the lines of a symbol.
  const tick = async (symbol, nth = 0) => {
    await page.evaluate(({ symbol, nth }) => {
      const pos = [...document.querySelectorAll('#symElResult .sym-el-item')]
        .filter((li) => li.querySelector('.sym-el-row .sym-el-symbol').textContent === symbol)
        .flatMap((li) => [...li.querySelectorAll('.sym-el-pos')])[nth];
      pos.click();
    }, { symbol, nth });
    await page.waitForTimeout(200);
  };
  await tick('4₂');
  await tick('m');
  const ticked = await pickState();
  H.check('ticking positions changes nothing Everything draws until Checked',
    ticked.checked.length === 2 && ticked.drawn.join() === allPicked.drawn.join() && ticked.count === '2 checked'
      && ticked.clear && JSON.stringify(ticked.checkedButton) === '{"disabled":false,"label":"Checked (2)"}',
    JSON.stringify({ checked: ticked.checked, count: ticked.count, button: ticked.checkedButton }));
  await showView(page, 'checked');
  const only = await pickState();
  H.check('Checked draws exactly the ticked positions, every copy of each, and hides the rest',
    only.only && only.view === 'checked' && only.drawn.join() === only.ticked.join() && only.meshIds.join() === only.ticked.join()
      && only.drawn.length >= 2 && only.drawn.length < allPicked.drawn.length && only.visiblePositions === 2
      && only.visibleLines === 2 && only.pressed.join() === 'symbol:false,all:false,checked:true'
      && only.note === 'Only the 2 checked elements, every copy in the cell.',
    `${only.drawn.length} drawn of ${allPicked.drawn.length}; ${only.visiblePositions} positions visible; ${only.note}`);
  H.check('...and the drawn symbols are just theirs', only.symbols.join(' ') === 'm 4_2', only.symbols.join(' '));
  const pickHover = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const lit = () => render.highlightedSymmetryElements().sort().join(' ');
    const over = (el) => el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const leave = (el) => el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    const rows = [...document.querySelectorAll('#symElResult .sym-el-row')];
    const visible = rows.find((r) => !r.classList.contains('is-hidden') && r.closest('.sym-el-item')
      .querySelector('.sym-el-pos.is-hidden'));
    const hidden = rows.find((r) => r.classList.contains('is-hidden'));
    // On the visible line, only its ticked position is drawn.
    const shownIds = [...visible.closest('.sym-el-item').querySelectorAll('.sym-el-pos:not(.is-hidden)')]
      .flatMap((p) => p.dataset.ids.split(' ')).sort().join(' ');
    const hiddenPos = visible.closest('.sym-el-item').querySelector('.sym-el-pos.is-hidden');
    over(hidden);
    const onHidden = lit();
    leave(hidden);
    over(visible);
    const onVisible = lit();
    leave(visible);
    over(hiddenPos);
    const onHiddenPos = lit();
    leave(hiddenPos);
    return { onHidden, onVisible: onVisible === shownIds && shownIds.length > 0, onHiddenPos };
  });
  H.check('hover still picks out a shown line (its drawn position), and a line or position hidden by the filter lights nothing',
    pickHover.onHidden === '' && pickHover.onVisible && pickHover.onHiddenPos === '', JSON.stringify(pickHover));
  // Ticks survive the key's family and symbol ticks, which still apply on top.
  await familyTick(page, 'planes');
  const pickNoPlanes = await pickState();
  await keyTick(page, '4_2');
  const no42 = await pickState();
  await keyTick(page, '4_2');
  await familyTick(page, 'planes');
  const back = await pickState();
  H.check('the key\'s family and symbol ticks apply on top of the picks, which survive both',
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
  // Back to Everything: the legend follows what is drawn.
  await showView(page, 'all');
  await page.waitForTimeout(100);
  const legendAll = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    return { rows: [...document.querySelectorAll('.symel-legend-row')].map((row) => row.dataset.symbol),
      drawn: render.drawnSymmetrySymbols() };
  });
  H.check('leaving Checked for Everything puts every drawn symbol back on the legend',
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

  // --- picking a line, a position; Clear ------------------------------------
  // Still Everything, with the 4₂ and the m from above ticked.
  await page.evaluate(() => document.querySelector('#symElResult [data-action="uncheck"]').click());
  await page.waitForTimeout(300);
  const cleared = await pickState();
  H.check('Clear unticks every position and disables Checked again',
    cleared.checked.length === 0 && cleared.ticked.length === 0 && cleared.count === null && !cleared.clear
      && JSON.stringify(cleared.checkedButton) === '{"disabled":true,"label":"Checked"}'
      && Object.values(cleared.lineState).every((v) => v === 'off'), JSON.stringify(cleared.checkedButton));
  // A line's tick: every position on it (the n-glides across [100], at x = ¼ and ¾).
  const nLine = 'n|⊥ [100]';
  const lineIds = await page.evaluate((line) => {
    const li = document.querySelector(`#symElResult .sym-el-item[data-line="${line}"]`);
    return {
      classes: li.querySelector('.sym-el-line-tick').dataset.classes.split(' ').sort(),
      positions: [...li.querySelectorAll('.sym-el-pos')].map((p) => ({ cls: p.dataset.class, ids: p.dataset.ids.split(' ') })),
    };
  }, nLine);
  await page.evaluate((line) => document.querySelector(`#symElResult .sym-el-item[data-line="${line}"] .sym-el-line-tick`)
    .click(), nLine);
  await page.waitForTimeout(300);
  const lineTicked = await page.evaluate((line) => {
    const li = document.querySelector(`#symElResult .sym-el-item[data-line="${line}"]`);
    return { pressed: [...li.querySelectorAll('.sym-el-pos')].map((p) => p.getAttribute('aria-pressed')) };
  }, nLine);
  const lineState = await pickState();
  H.check('ticking a line ticks every position on it',
    lineIds.positions.length === 2 && lineTicked.pressed.join() === 'true,true' && lineState.lineState[nLine] === 'on'
      && lineState.checked.join() === lineIds.classes.join() && lineState.count === '2 checked',
    JSON.stringify({ line: lineIds, pressed: lineTicked.pressed, checked: lineState.checked }));
  await showView(page, 'checked');
  const lineOnly = await pickState();
  const allLineIds = lineIds.positions.flatMap((p) => p.ids).sort();
  H.check('...and Checked then draws exactly those positions\' elements, said in the note',
    lineOnly.drawn.join() === allLineIds.join() && lineOnly.symbols.join() === 'n'
      && lineOnly.note === 'Only the 2 checked elements, every copy in the cell.', JSON.stringify({ drawn: lineOnly.drawn, note: lineOnly.note }));
  // One position clicked off: the line's tick is part-ticked, Checked draws the other.
  await page.evaluate((cls) => document.querySelector(`#symElResult .sym-el-pos[data-class="${cls}"]`).click(),
    lineIds.positions[0].cls);
  await page.waitForTimeout(300);
  const onePos = await pickState();
  const onePosPressed = await page.evaluate((line) => [...document
    .querySelectorAll(`#symElResult .sym-el-item[data-line="${line}"] .sym-el-pos`)].map((p) => p.getAttribute('aria-pressed')), nLine);
  H.check('clicking one position of a ticked line unticks just it: the line\'s tick goes part-ticked',
    onePos.lineState[nLine] === 'mixed' && onePosPressed.join() === 'false,true'
      && onePos.checked.join() === lineIds.positions[1].cls
      && onePos.drawn.join() === [...lineIds.positions[1].ids].sort().join(),
    JSON.stringify({ state: onePos.lineState[nLine], pressed: onePosPressed, drawn: onePos.drawn }));
  // Clear in Checked: nothing drawn, and the note says why.
  await page.evaluate(() => document.querySelector('#symElResult [data-action="uncheck"]').click());
  await page.waitForTimeout(300);
  const clearedInChecked = await pickState();
  H.check('Clear while showing Checked: nothing drawn, and the note says why',
    clearedInChecked.drawn.length === 0 && clearedInChecked.view === 'checked'
      && /^Nothing is checked, so nothing is drawn: /.test(clearedInChecked.note), clearedInChecked.note);
  await showView(page, 'all');

  // --- a symbol unticked in the key: gone from every view, greyed everywhere --
  await keyTick(page, 'n');
  const noN = await state(page);
  const noNList = await page.evaluate(() => {
    const box = document.getElementById('symElResult');
    const items = [...box.querySelectorAll('.sym-el-item')].filter((li) => li.dataset.line.startsWith('n|'));
    return {
      rowOff: box.querySelector('.sym-el-key-row[data-symbol="n"]').classList.contains('is-off'),
      linesHidden: items.length === 2 && items.every((li) => li.classList.contains('is-hidden')
        && li.querySelector('.sym-el-row').classList.contains('is-hidden')
        && [...li.querySelectorAll('.sym-el-pos')].every((p) => p.classList.contains('is-hidden'))),
      othersShown: [...box.querySelectorAll('.sym-el-item')].filter((li) => !li.dataset.line.startsWith('n|'))
        .every((li) => !li.classList.contains('is-hidden')),
    };
  });
  const nDrawn = async () => page.evaluate(async () => {
    const render = await import('./render/index.js');
    return render.symmetryElementsModel().elements.filter((e) => e.symbol === 'n' && render.isSymmetryElementDrawn(e)).length;
  });
  const nAll = await nDrawn();
  H.check('unticking a symbol in the key hides it in Everything, greys its key row and its lines',
    nAll === 0 && noN.keys.includes('n:false') && noNList.rowOff && noNList.linesHidden && noNList.othersShown
      && noN.familyTicks.planes === 'mixed', JSON.stringify({ nAll, noNList, ticks: noN.familyTicks }));
  await showView(page, 'symbol');
  const noNSymbol = await state(page);
  const nSymbol = await nDrawn();
  H.check('...and in Representatives: 2₁/n draws just its 2₁, five elements in all, the key row still off',
    nSymbol === 0 && noNSymbol.drawn === 5 && noNSymbol.keysOff.includes('n'), JSON.stringify({ nSymbol, drawn: noNSymbol.drawn }));
  await keyTick(page, 'n');
  // Hovering a symbol in the key (or focusing its tick) lights just the drawn
  // elements of it: in Representatives, its mirrors there, not every mirror in the cell.
  const keyRowHover = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const els = render.symmetryElementsModel().elements;
    const mine = els.filter((e) => e.symbol === 'm');
    const drawn = mine.filter((e) => render.isSymmetryElementDrawn(e)).map((e) => e.id).sort().join(' ');
    const row = document.querySelector('#symElResult .sym-el-key-row[data-symbol="m"]');
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const hovered = render.highlightedSymmetryElements().sort().join(' ');
    row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    const left = render.highlightedSymmetryElements().length;
    const input = row.querySelector('.sym-el-key-tick');
    input.focus();
    const focused = document.activeElement === input && render.highlightedSymmetryElements().sort().join(' ') === drawn;
    input.blur();
    return { drawnCount: drawn.split(' ').filter(Boolean).length, all: mine.length, exact: hovered === drawn, left, focused,
      blurred: render.highlightedSymmetryElements().length };
  });
  H.check('hovering or focusing a key row lights exactly the drawn elements of that symbol',
    keyRowHover.exact && keyRowHover.drawnCount === 2 && keyRowHover.all > 2 && keyRowHover.left === 0
      && keyRowHover.focused && keyRowHover.blurred === 0, JSON.stringify(keyRowHover));

  // --- a tolerance that changes the group symmetrises again: key and picks stay
  await load(page, CU_BCT, 'Cu_bct');
  await openSymmetry(page);
  await page.evaluate(() => {
    const input = document.getElementById('symTolInput');
    input.value = '0.001';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await toggle(page, 'symElShowBtn');
  await showView(page, 'all');
  const tight = await state(page);
  await keyTick(page, '4');
  await clickPos(page, 'm ⊥ [001] at z=0');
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
  H.check('...and the symbol the user unticked in the key stays off through the re-symmetrise',
    before.keys.includes('4:false') && loose.keys.includes('4:false') && after.hidden.includes('4')
      && loose.keysOff.includes('4') && JSON.stringify(loose.families) === JSON.stringify(before.families),
    loose.keys.join(' '));
  const oldSymbols = new Set(before.keys.map((c) => c.split(':')[0]));
  // A screw is a digit with a subscript (4₂); the cube's g₂ is a glide plane, and stays on.
  const isScrew = (c) => /^[2346][₁-₅]:/.test(c);
  const newScrews = loose.keys.filter((c) => isScrew(c) && !oldSymbols.has(c.split(':')[0]));
  H.check('...Everything stays on, and leaves out the busy cube\'s new screw axes; the old ones keep the user\'s state',
    newScrews.length > 0 && newScrews.every((c) => c.endsWith(':false'))
      && before.keys.filter(isScrew).every((c) => loose.keys.includes(c)),
    JSON.stringify({ before: before.keys, after: loose.keys }));
  H.check('...and the tick carries over where its element still is',
    beforeChecked.length === 1 && after.stillThere && after.checked.join() === beforeChecked.join(),
    JSON.stringify({ before: beforeChecked, after: after.checked, stillThere: after.stillThere }));

  // --- P1: nothing to draw, said in words -----------------------------------
  await load(page, TRICLINIC, 'P1_test');
  await openSymmetry(page);
  await toggle(page, 'symElShowBtn');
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
  await H.clickById(page, 'symElShowBtn');
  await page.waitForTimeout(300);
  const asked = await cellDialog(page);
  H.check('a 2×2×1 supercell: switching on asks first, and says what the cell is',
    !!asked && /2×2×1 supercell of the conventional cell/.test(asked.message)
      && asked.choices.join() === 'symCellHere,symCellConventional,symCellCancel', JSON.stringify(asked));
  await H.clickById(page, 'symCellCancel');
  await page.waitForTimeout(600);
  const cancelled = await state(page);
  H.check('Cancel: nothing drawn, no new structure, the switch goes back off',
    !cancelled.hasModel && !cancelled.inScene && !cancelled.show && cancelled.structureName === 'rutile_221'
      && await rowCount(page) === rowsBeforeAsk, JSON.stringify({ show: cancelled.show, name: cancelled.structureName }));
  await H.clickById(page, 'symElShowBtn');
  await page.waitForTimeout(300);
  const askedAgain = await cellDialog(page);
  H.check('a Cancel is not remembered: switching on asks again', !!askedAgain);
  await H.clickById(page, 'symCellHere');
  await page.waitForTimeout(1200);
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
  // The choice is remembered: a recompute (a new tolerance) draws in this cell
  // again without asking; and back.
  const tolHere = await page.evaluate(() => document.getElementById('symTolInput').value);
  await page.evaluate((tol) => {
    const input = document.getElementById('symTolInput');
    input.value = String(Number(tol) * 0.8);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, tolHere);
  await page.waitForTimeout(800);
  const askedThird = await cellDialog(page);
  const retol = await state(page);
  if (askedThird) await H.clickById(page, 'symCellCancel');
  await page.evaluate((tol) => {
    const input = document.getElementById('symTolInput');
    input.value = tol;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, tolHere);
  await page.waitForTimeout(800);
  H.check('the choice is remembered: a recompute draws in this cell again without asking',
    askedThird === null && retol.hasModel && retol.inScene && retol.structureName === 'rutile_221'
      && retol.drawn === here.drawn && !(await cellDialog(page)),
    JSON.stringify({ asked: askedThird, name: retol.structureName, drawn: [here.drawn, retol.drawn] }));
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
    const lit = render.highlightedSymmetryElements().sort().join(' ') === row.dataset.ids.split(' ').sort().join(' ');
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
  await toggle(page, 'symElShowBtn', { answer: 'symCellHere' });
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
    !!ybcoHere.hasModel && /this cell/.test(ybcoHere.text) && ybcoHere.view.kind === 'symbol' && ybcoHere.drawn === 6
      && ybcoHere.byFamily.planes === 3 && ybcoHere.byFamily.axes === 3
      && ybcoParts.map((x) => x.direction).sort().join() === '001,010,100'
      && ybcoParts.every((x) => x.planes.length === 1 && x.planes[0] === x.direction)
      && ybcoHere.tiles.join(' ') === '2/m 2/m 2/m',
    JSON.stringify({ parts: ybcoParts, byFamily: ybcoHere.byFamily, text: ybcoHere.text.slice(0, 160) }));
  await toggle(page, 'symElShowBtn', { answer: null });

  await load(page, RUTILE_221, 'rutile_221b');
  await openSymmetry(page);
  const rowsBeforeConv = await rowCount(page);
  await toggle(page, 'symElShowBtn', { answer: 'symCellConventional' });
  const made = await state(page);
  H.check('Make the conventional cell: a new sym_conv_ row, the 6-atom cell, as before',
    made.hasModel && made.hm === 'P4_2/mnm' && /^sym_conv_/.test(made.structureName) && made.atoms === 6
      && await rowCount(page) === rowsBeforeConv + 1 && /symmetris/i.test(made.status),
    JSON.stringify({ name: made.structureName, atoms: made.atoms, status: made.status }));
  await toggle(page, 'symElShowBtn');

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
      show: document.getElementById('symElShowBtn').getAttribute('aria-pressed') === 'true',
      families: render.symmetryElementFamilies(),
      familyTicks: Object.fromEntries([...document.querySelectorAll('#symElResult .sym-el-family-tick')]
        .map((i) => [i.dataset.family, (i.indeterminate && 'mixed') || (i.checked ? 'on' : 'off')])),
      asuButton: document.getElementById('showAsuBtn').textContent.trim(),
      legend: legend.isSymmetryLegendShown(),
      hm: render.symmetryElementsModel()?.info?.hm ?? null,
      keys: [...document.querySelectorAll('#symElResult .sym-el-key-tick')].map((c) => `${c.dataset.symbol}:${c.checked}`),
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
  // Planes and axes: the switch, then the points unticked in the key.
  await toggle(page, 'symElShowBtn', { answer: null });
  await familyTick(page, 'inversion');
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
        && o.show && o.asuButton === 'Hide Asymmetric Unit', JSON.stringify(o));
    H.check(`${label}: each card says why and offers Recompute, in place of its result`,
      o.elementsNote && o.wedgeNote && !o.list && !o.asuResult, JSON.stringify(o));
    H.check(`${label}: a PNG export draws neither, nor the legend; an SVG neither`,
      out.hits < Math.max(10, freshOut.hits * 0.02) && out.pngLegendRows === 0 && !out.svgOverlay && !out.svgLegend,
      JSON.stringify(out));
  };
  const expectBack = (label, o) => H.check(`${label}: both are drawn again, without a click, notes gone`,
    o.elements && o.drawn === fresh.drawn && o.wedge && !o.elementsStale && !o.wedgeStale && o.legend
      && !o.elementsNote && !o.wedgeNote && o.list && o.asuResult && o.keys.join() === fresh.keys.join()
      && JSON.stringify(o.familyTicks) === JSON.stringify(fresh.familyTicks),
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
  H.check('Recompute: both drawn again with the new symmetry (P4/mmm), the key\'s choices and the legend kept, no question, no new row',
    recomputed.elements && recomputed.wedge && recomputed.hm === 'P4/mmm' && recomputed.show
      && JSON.stringify(recomputed.familyTicks) === '{"planes":"on","axes":"on","inversion":"off"}'
      && recomputed.legend && !recomputed.elementsNote && !recomputed.wedgeNote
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
      && cellChanged.hm === null && !cellChanged.show && cellChanged.asuButton === 'Show Asymmetric Unit'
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
  await toggle(page, 'symElShowBtn', { answer: null });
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

  // --- a cell with less symmetry than the crystal: said, and a way out ---------
  await load(page, RUTILE_211, 'rutile_211');
  await openSymmetry(page);
  await toggle(page, 'symElShowBtn', { answer: 'symCellHere' });
  const thin = await page.evaluate(async () => {
    const render = await import('./render/index.js');
    const box = document.getElementById('symElResult');
    return {
      note: box.querySelector('.sym-el-partial-note')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      button: !!box.querySelector('.sym-el-partial [data-action="make-conventional"]'),
      partial: [...box.querySelectorAll('.sym-el-part.is-partial')].map((t) => t.title.replace(/\s+/g, ' ')),
      symbols: [...new Set(render.symmetryElementsModel().elements.map((e) => e.symbol))].sort().join(' '),
    };
  });
  H.check('a 2×1×1 rutile cell drawn in itself says what it cannot hold: 8 of 16 rotations, the 4₂ of [001]',
    /only 8 of the 16 rotations of P4₂\/mnm fit its lattice/.test(thin.note) && /the 4₂ of \[001\]/.test(thin.note)
      && thin.button && !/4_2|-4/.test(thin.symbols), `${thin.note} / ${thin.symbols}`);
  H.check('...and marks the 4₂/m part as found in part', thin.partial.length === 1
    && /Not in this cell: 4₂/.test(thin.partial[0]), JSON.stringify(thin.partial));
  const rowsBeforeThin = await rowCount(page);
  await page.evaluate(() => document.querySelector('#symElResult [data-action="make-conventional"]').click());
  await page.waitForTimeout(3000);
  const full = await state(page);
  const fullSymbols = await page.evaluate(async () => [...new Set((await import('./render/index.js'))
    .symmetryElementsModel().elements.map((e) => e.symbol))].sort().join(' '));
  H.check('...Make the conventional cell adds the sym_conv_ row and draws every element there (4₂, −4 too)',
    /^sym_conv_/.test(full.structureName) && await rowCount(page) === rowsBeforeThin + 1
      && /4_2/.test(fullSymbols) && /-4/.test(fullSymbols) && !/less symmetry/.test(full.text),
    `${full.structureName}: ${fullSymbols}`);

  // --- left-handed axes: the crystal's own group, not its mirror image --------
  await load(page, QUARTZ_LEFT, 'quartz_left');
  await openSymmetry(page);
  await toggle(page, 'symElShowBtn', { answer: 'symCellHere' });
  const quartz = await state(page);
  const quartzSymbols = await page.evaluate(async () => [...new Set((await import('./render/index.js'))
    .symmetryElementsModel().elements.map((e) => e.symbol))].sort().join(' '));
  H.check('a P3₁21 crystal in left-handed axes is named P3₁21 (152) with its 3₁ axes, nothing missing',
    /^P3₁21 \(152\)/.test(quartz.text.replace(/^.*?(P3)/, '$1')) && quartz.tiles.join(' ') === '3₁ 2 1'
      && /3_1/.test(quartzSymbols) && !/3_2/.test(quartzSymbols), `${quartz.tiles.join(' ')} / ${quartzSymbols} / ${quartz.text.slice(0, 80)}`);

  // --- the busy rule keeps what the symbol names -------------------------------
  await load(page, SI_DIAMOND, 'Si_diamond');
  await openSymmetry(page);
  await toggle(page, 'symElShowBtn');
  await showView(page, 'all');
  const si = await state(page);
  H.check('Fd-3m Everything: the busy cell keeps its 4₁ (named in F 4₁/d -3 2/m) and starts without 4₃',
    si.full === 'F 4_1/d -3 2/m' && si.keys.includes('4₁:true') && si.keysOff.includes('4_3')
      && !/without its [^:]*4₁/.test(si.note) && /without its [^:]*4₃/.test(si.note),
    JSON.stringify({ full: si.full, off: si.keysOff, note: si.note }));

  // --- moyo failing: reported, nothing ticked --------------------------------
  await load(page, SRTIO3, 'SrTiO3_broken');
  await openSymmetry(page);
  await page.evaluate(async () => {
    const { fileBrowser } = await import('./state/store.js');
    fileBrowser.selectedStructure.elements[0] = 'Xq';
  });
  await toggle(page, 'symElShowBtn');
  const failed = await state(page);
  H.check('a moyo failure is reported in the status line and leaves the switch off',
    !failed.hasModel && !failed.show && /Symmetry analysis failed/.test(failed.status), failed.status);

  H.check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
