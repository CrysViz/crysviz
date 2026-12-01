// Show Polyhedra turned off by something other than its switch takes the
// drawn polyhedra away (core/crystal-viewer.js updateVisualization):
//   - Open a .crysviz with polyhedra on, then one with them off (the Shared
//     view default): the first one's polyhedra do not stay in the scene, over
//     the second structure nor over the start-up structure selected after it
//     (they used to fill the view, a 2×2×1 YBCO's around the small C3N4 cell)
//   - with polyhedra on again, a row switch draws the new row's own polyhedra
//   - the Polyhedron Inspector turns them on while open and back off on close:
//     none left after it either
// Scene state, not pixels: every polyhedra group in the scene, and which
// structure its table was built for.
'use strict';
const path = require('path');
const H = require('../harness');

const EXAMPLES = path.join(__dirname, '..', '..', '..', 'docs', 'examples');
const POLY_ON = path.join(EXAMPLES, 'YBa2Cu3O7-polyhedra.crysviz'); // display.showPolyhedra: true
const POLY_OFF = path.join(EXAMPLES, 'SrB3C3-clathrate.crysviz'); // display.showPolyhedra: false

/** Every polyhedra group in the scene (the current one or a stale one) and
 *  the structure each was built for. */
async function sceneState(page) {
  return page.evaluate(async () => {
    const { app, general, fileBrowser } = await import('./state/store.js');
    const selected = fileBrowser.selectedStructure;
    const groups = [];
    app.scene.traverse((o) => {
      const table = o.userData?.polyTable;
      if (!table) return;
      groups.push({ n: table.n, objects: o.children.length, forSelected: table.topo?.structure === selected,
        atoms: table.topo?.structure?.atoms?.length ?? null });
    });
    return {
      on: general.showPolyhedra, row: document.querySelector('#objectTable tbody tr.selected .name-inner')?.textContent.trim() ?? null,
      atoms: selected?.atoms?.length ?? null, groups,
    };
  });
}

const none = (s) => s.groups.length === 0;
const ownOnly = (s) => s.groups.length === 1 && s.groups[0].n > 0 && s.groups[0].forSelected;

async function openFile(page, file) {
  const name = path.basename(file);
  await page.setInputFiles('#fileInput', file);
  await page.waitForFunction((n) => document.querySelector('#objectTable tbody tr.selected .name-inner')?.textContent.trim() === n,
    name, { timeout: 60000, polling: 300 });
  await page.waitForTimeout(2500);
}

async function selectRow(page, name) {
  await page.evaluate((n) => [...document.querySelectorAll('#objectTable tbody tr')]
    .find((tr) => tr.querySelector('.name-inner')?.textContent.trim() === n)?.querySelector('.name-cell')?.click(), name);
  await page.waitForTimeout(2500);
}

/** Polyhedra are computed off the main thread: wait for them to land. */
async function waitPolyhedra(page) {
  await H.waitFor(page, async () => {
    const { groups } = await import('./state/store.js');
    return (groups.polyhedraGroup?.userData?.polyTable?.n ?? 0) > 0;
  });
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  const start = (await sceneState(page)).row;

  // ---- a session with polyhedra, then one without ---------------------------
  await openFile(page, POLY_ON);
  await waitPolyhedra(page);
  const on = await sceneState(page);
  H.check('setup: the first session draws its polyhedra', on.on && ownOnly(on), JSON.stringify(on));

  await openFile(page, POLY_OFF);
  const off = await sceneState(page);
  H.check('a session with Show Polyhedra off leaves none of the previous polyhedra in the scene',
    !off.on && none(off), JSON.stringify(off));
  await H.shotCanvas(page, 'polyhedraoff-session');

  await selectRow(page, start);
  const back = await sceneState(page);
  H.check('switching to the start-up structure shows no polyhedra of the first session',
    back.row === start && none(back), JSON.stringify(back));
  await H.shotCanvas(page, 'polyhedraoff-startup');

  // ---- on again: each row gets its own polyhedra -----------------------------
  await H.clickById(page, 'showPolyhedra');
  await waitPolyhedra(page);
  await selectRow(page, path.basename(POLY_ON));
  await H.waitFor(page, async () => {
    const { groups, fileBrowser } = await import('./state/store.js');
    return groups.polyhedraGroup?.userData?.polyTable?.topo?.structure === fileBrowser.selectedStructure;
  });
  const again = await sceneState(page);
  H.check('with polyhedra on, a row switch draws that row\'s own polyhedra only', again.on && ownOnly(again), JSON.stringify(again));
  await H.clickById(page, 'showPolyhedra');
  const toggledOff = await sceneState(page);
  H.check('the switch still clears them', !toggledOff.on && none(toggledOff), JSON.stringify(toggledOff));

  // ---- the Polyhedron Inspector turns them on and back off -------------------
  await page.evaluate(async () => (await import('./ui/AnalysisPanels/PolyhedronInspector.js')).addPolyhedronInspectorPanel());
  await waitPolyhedra(page);
  const inspecting = await sceneState(page);
  H.check('setup: the Polyhedron Inspector draws the polyhedra', inspecting.on && ownOnly(inspecting), JSON.stringify(inspecting));
  await page.evaluate(async () => (await import('./ui/AnalysisPanels/PolyhedronInspector.js')).removePolyhedronInspectorPanel());
  await page.waitForTimeout(1500);
  const closed = await sceneState(page);
  H.check('closing it with Show Polyhedra off leaves none drawn', !closed.on && none(closed), JSON.stringify(closed));

  H.check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
