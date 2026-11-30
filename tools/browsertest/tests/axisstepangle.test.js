// View window step angle (ui/AxisStepAngle.js): the ▲/▼ arrows turn by the
// one step set in the toolbar's step field or the ≡ menu's "Step" row. Sets
// 15° and 2.5°, clicks ▲ on a world axis (x) and a lattice axis (a), and
// checks the view turned by exactly that angle about that axis (same view-
// space measurement as axisrotate.test.js); then invalid entries revert to
// the last valid step, Escape undoes an edit, ↑/↓ step whole degrees, the
// two inputs stay in sync, the value survives a reload, and the field shows
// exactly when the arrows do (On / Off / Long press). The parsing rules
// themselves are unit-tested (tools/unittest/axisstep.test.mjs).
'use strict';
const H = require('../harness');

const measure = async (page) => page.evaluate(async () => {
  const { app, fileBrowser } = await import('./state/store.js');
  const THREE = await import('./external/three/three.module.js');
  app.camera.updateMatrixWorld(true);
  const L = fileBrowser.selectedStructure.lattice;
  const view = (arr) => new THREE.Vector3(arr[0], arr[1], arr[2])
    .transformDirection(app.camera.matrixWorldInverse).toArray();
  return {
    a: view(L[0]), b: view(L[1]),
    x: view([1, 0, 0]), y: view([0, 1, 0]),
  };
});

const deg = (u, v) => {
  const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const n = (w) => Math.hypot(w[0], w[1], w[2]);
  return Math.acos(Math.max(-1, Math.min(1, dot / (n(u) * n(v))))) * 180 / Math.PI;
};

/** Residual (degrees) between `after[moving]` and `before[moving]` turned by
 *  ±angle about the view direction of `before[fixed]`. */
const rotationResidual = (page, before, after, fixed, moving, angle) => page.evaluate(
  async ({ before, after, fixed, moving, angle }) => {
    const THREE = await import('./external/three/three.module.js');
    const v = (arr) => new THREE.Vector3(arr[0], arr[1], arr[2]).normalize();
    const axis = v(before[fixed]);
    const rad = angle * Math.PI / 180;
    const got = v(after[moving]);
    return Math.min(
      v(before[moving]).applyAxisAngle(axis, rad).angleTo(got),
      v(before[moving]).applyAxisAngle(axis, -rad).angleTo(got),
    ) * 180 / Math.PI;
  }, { before, after, fixed, moving, angle });

const stepState = (page) => page.evaluate(async () => {
  const { getPanelPref } = await import('./ui/panels/PanelManager.js');
  const field = document.getElementById('axisStepInput');
  const menu = /** @type {HTMLInputElement|null} */ (document.getElementById('axisStepMenuInput'));
  return {
    pref: getPanelPref('axisStepDeg'),
    field: field?.value ?? null,
    fieldVisible: !!field && getComputedStyle(field).visibility === 'visible',
    menu: menu ? menu.value : null,
    xUpTitle: document.getElementById('xUp')?.title,
    aDownTitle: document.getElementById('aDown')?.title,
    stored: JSON.parse(localStorage.getItem('panelPrefs') || '{}').axisStepDeg,
  };
});

async function toggleViewMenu(page) {
  await page.evaluate(() => {
    document.querySelector('.cv-panel[data-panel-id="view"] .cv-panel-menu-btn').click();
  });
}

async function chooseMenuItem(page, label) {
  await page.evaluate((label) => {
    [...document.querySelectorAll('.cv-panel-menu-item')]
      .find((item) => item.textContent === label)?.click();
  }, label);
}

async function setMode(page, label) {
  await toggleViewMenu(page);
  await chooseMenuItem(page, label);
}

async function longPressAxis(page, axis) {
  const point = await page.evaluate((axis) => {
    const rect = document.getElementById(`view${axis.toUpperCase()}`).getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, axis);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

(async () => {
  const { browser, page, errors } = await H.launchApp();
  if (!(await H.webglAvailable(page))) {
    H.check('WebGL2 available', false);
    return H.finish(browser);
  }
  // Triclinic, so a/b/c are not the world axes (a lattice click that fell
  // back to a world axis would show).
  await H.loadDefaultStructure(page, 'defaultPOSCAR3', 'AlSeCl');

  let s = await stepState(page);
  H.check('default step is 5° in pref, field and tooltips',
    s.pref === 5 && s.field === '5' && s.xUpTitle === 'Rotate about X (+5°)' && s.aDownTitle === 'Rotate about a (−5°)',
    JSON.stringify(s));
  H.check('Long press (default): field hidden until arrows are revealed', !s.fieldVisible, JSON.stringify(s));

  await setMode(page, 'On');
  s = await stepState(page);
  H.check('On: field visible with the arrows', s.fieldVisible, JSON.stringify(s));

  // Generic orientation first, so no axis lines up with camera.up.
  await H.clickById(page, 'yUp');
  await H.clickById(page, 'cDown');

  // ---- 15° from the toolbar field, about world x -------------------------
  await page.fill('#axisStepInput', '15');
  await page.press('#axisStepInput', 'Enter');
  s = await stepState(page);
  H.check('toolbar field sets 15° (pref, storage, tooltips)',
    s.pref === 15 && s.stored === 15 && s.xUpTitle === 'Rotate about X (+15°)' && s.aDownTitle === 'Rotate about a (−15°)',
    JSON.stringify(s));
  let before = await measure(page);
  await H.clickById(page, 'xUp');
  let after = await measure(page);
  H.check('xUp keeps world x fixed on screen', deg(before.x, after.x) < 0.05,
    `drift=${deg(before.x, after.x).toFixed(4)}°`);
  let residual = await rotationResidual(page, before, after, 'x', 'y', 15);
  H.check('xUp turned y by exactly 15° about x', residual < 0.05, `residual=${residual.toFixed(4)}°`);

  // ---- 2.5° from the menu row, about lattice a ---------------------------
  await toggleViewMenu(page);
  s = await stepState(page);
  H.check('menu row shows the current step', s.menu === '15', JSON.stringify(s));
  await page.fill('#axisStepMenuInput', '2.5');
  s = await stepState(page);
  H.check('typing in the menu row updates the toolbar field live',
    s.pref === 2.5 && s.field === '2.5', JSON.stringify(s));
  await page.press('#axisStepMenuInput', 'Enter');
  await toggleViewMenu(page); // closes it
  s = await stepState(page);
  H.check('menu closed, 2.5° kept', s.menu === null && s.pref === 2.5 && s.field === '2.5', JSON.stringify(s));
  before = await measure(page);
  await H.clickById(page, 'aUp');
  after = await measure(page);
  H.check('aUp keeps lattice a fixed on screen', deg(before.a, after.a) < 0.05,
    `drift=${deg(before.a, after.a).toFixed(4)}°`);
  residual = await rotationResidual(page, before, after, 'a', 'b', 2.5);
  H.check('aUp turned b by exactly 2.5° about a', residual < 0.05, `residual=${residual.toFixed(4)}°`);

  // ---- the toolbar field feeds an open menu row too ----------------------
  await toggleViewMenu(page);
  await page.focus('#axisStepInput'); // keyboard focus: no outside press closing the menu
  await page.keyboard.press('Control+A');
  await page.keyboard.type('7,5');
  s = await stepState(page);
  H.check('toolbar field updates the open menu row; comma decimals accepted',
    s.pref === 7.5 && s.menu === '7.5', JSON.stringify(s));
  await page.keyboard.press('Enter');
  s = await stepState(page);
  H.check('Enter tidies the typed text', s.field === '7.5', JSON.stringify(s));
  await toggleViewMenu(page);

  // ---- invalid entries revert to the last valid step ---------------------
  for (const bad of ['abc', '0', '-3', '200', '', '1e3']) {
    await page.fill('#axisStepInput', bad);
    await page.evaluate(() => document.getElementById('axisStepInput').blur());
    s = await stepState(page);
    H.check(`invalid "${bad}" reverts to 7.5°`, s.pref === 7.5 && s.field === '7.5' && s.stored === 7.5,
      JSON.stringify(s));
  }
  // Typed key by key, "200" passes through 20 and "12x" through 12 (valid,
  // applied live); left invalid they go back to the 7.5 at focus, not to
  // the valid prefix typed on the way.
  for (const typed of ['200', '12x']) {
    await page.fill('#axisStepInput', '');
    await page.focus('#axisStepInput');
    await page.keyboard.type(typed);
    await page.evaluate(() => document.getElementById('axisStepInput').blur());
    s = await stepState(page);
    H.check(`typed "${typed}" reverts to the 7.5° at focus`, s.pref === 7.5 && s.field === '7.5' && s.stored === 7.5,
      JSON.stringify(s));
  }
  // Enter commits and leaves the field (the reveal can time out, shortcuts
  // work again); the committed step is what a later Escape returns to.
  await page.fill('#axisStepInput', '12');
  await page.press('#axisStepInput', 'Enter');
  s = await stepState(page);
  const focusAfterEnter = await page.evaluate(() => document.activeElement?.id || '');
  H.check('Enter commits 12° and leaves the field', s.pref === 12 && s.field === '12' && focusAfterEnter !== 'axisStepInput',
    JSON.stringify({ s, focusAfterEnter }));
  // Escape undoes the whole edit, back to the step at focus; and it stays
  // with the field (no document-level Escape handler sees it).
  await page.evaluate(() => {
    window.__escapesSeen = 0;
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__escapesSeen += 1; });
  });
  await page.fill('#axisStepInput', '30');
  await page.press('#axisStepInput', 'Escape');
  s = await stepState(page);
  const escapesSeen = await page.evaluate(() => window.__escapesSeen);
  H.check('Escape undoes the edit (30° typed, 12° back)', s.pref === 12 && s.field === '12', JSON.stringify(s));
  H.check('Escape in the field does not reach document handlers', escapesSeen === 0, `seen=${escapesSeen}`);
  // ↑/↓ step on whole degrees (Shift: tens).
  await page.focus('#axisStepInput');
  await page.keyboard.press('ArrowUp');
  s = await stepState(page);
  H.check('↑ from 12 gives 13', s.pref === 13 && s.field === '13', JSON.stringify(s));
  await page.keyboard.press('Shift+ArrowUp');
  s = await stepState(page);
  H.check('Shift+↑ from 13 gives 20', s.pref === 20 && s.field === '20', JSON.stringify(s));
  await page.fill('#axisStepInput', '0.1');
  await page.keyboard.press('ArrowUp');
  s = await stepState(page);
  H.check('↑ from 0.1 snaps to 1', s.pref === 1 && s.field === '1', JSON.stringify(s));
  // Digits typed in the field are not shortcuts (KeyboardShortcuts.js
  // skips text inputs): the view must not move while typing.
  const camBefore = await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    return [...app.camera.position.toArray(), ...app.camera.up.toArray()];
  });
  await page.fill('#axisStepInput', '');
  await page.keyboard.type('7.5');
  await page.press('#axisStepInput', 'Enter');
  const camAfter = await page.evaluate(async () => {
    const { app } = await import('./state/store.js');
    return [...app.camera.position.toArray(), ...app.camera.up.toArray()];
  });
  H.check('typing a step does not move the camera',
    camBefore.every((v, i) => Math.abs(v - camAfter[i]) < 1e-9), JSON.stringify({ camBefore, camAfter }));
  s = await stepState(page);
  H.check('back to 7.5°', s.pref === 7.5 && s.field === '7.5', JSON.stringify(s));

  // ---- visibility follows the Stepwise buttons mode ----------------------
  await setMode(page, 'Off');
  s = await stepState(page);
  H.check('Off: field hidden', !s.fieldVisible, JSON.stringify(s));
  await setMode(page, 'Long press');
  s = await stepState(page);
  H.check('Long press: field hidden at rest', !s.fieldVisible, JSON.stringify(s));
  await longPressAxis(page, 'x');
  s = await stepState(page);
  H.check('Long press: field shown with the revealed arrows', s.fieldVisible, JSON.stringify(s));
  // Pressing in the field is not an outside press, and focus in it holds the
  // reveal past its 2.5 s timeout.
  const box = await page.evaluate(() => {
    const r = document.getElementById('axisStepInput').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
  await page.waitForTimeout(3500);
  const held = await page.evaluate(() => ({
    focused: document.activeElement?.id,
    revealed: document.querySelectorAll('#cameraTools .camera-axis-stack.camera-axis-revealed').length,
    xUp: getComputedStyle(document.getElementById('xUp')).visibility,
  }));
  s = await stepState(page);
  H.check('focus in the field keeps the arrows and field revealed',
    held.focused === 'axisStepInput' && held.revealed === 1 && held.xUp === 'visible' && s.fieldVisible,
    JSON.stringify({ held, s }));
  await page.keyboard.press('Control+A');
  await page.keyboard.type('12');
  await H.clickById(page, 'xUp'); // no Enter: the typed step already applies
  s = await stepState(page);
  H.check('typed step applies without Enter', s.pref === 12 && s.xUpTitle === 'Rotate about X (+12°)', JSON.stringify(s));
  await page.evaluate(() => document.getElementById('axisStepInput').blur());
  await page.waitForTimeout(3500);
  s = await stepState(page);
  H.check('blurred: the reveal times out again, field hidden', !s.fieldVisible, JSON.stringify(s));

  // Switching to Off while a long-press reveal is up (via the API, so no
  // outside press closes it first) leaves neither arrows nor field shown.
  await longPressAxis(page, 'y');
  s = await stepState(page);
  H.check('re-revealed before switching mode', s.fieldVisible, JSON.stringify(s));
  await page.evaluate(async () => {
    const { setAxisStepButtonsMode } = await import('./render/index.js');
    setAxisStepButtonsMode('off');
  });
  await page.waitForTimeout(300);
  let shown = await page.evaluate(() => ({
    revealed: document.querySelectorAll('#cameraTools .camera-axis-stack.camera-axis-revealed').length,
    yUp: getComputedStyle(document.getElementById('yUp')).visibility,
    stepsShown: document.getElementById('cameraTools').classList.contains('camera-axis-steps-shown'),
  }));
  s = await stepState(page);
  H.check('Off while revealed: arrows and field hidden at once',
    shown.revealed === 0 && shown.yUp === 'hidden' && !shown.stepsShown && !s.fieldVisible,
    JSON.stringify({ shown, s }));
  await page.waitForTimeout(3000); // the reveal's pending timeout must not bring anything back
  shown = await page.evaluate(() => ({
    revealed: document.querySelectorAll('#cameraTools .camera-axis-stack.camera-axis-revealed').length,
    stepsShown: document.getElementById('cameraTools').classList.contains('camera-axis-steps-shown'),
  }));
  H.check('Off: still nothing shown after the old reveal timed out',
    shown.revealed === 0 && !shown.stepsShown, JSON.stringify(shown));
  await page.evaluate(async () => {
    const { setAxisStepButtonsMode } = await import('./render/index.js');
    setAxisStepButtonsMode('longpress');
  });

  // ---- persists across reload ---------------------------------------------
  await page.reload({ waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(5000);
  await H.loadDefaultStructure(page, 'defaultPOSCAR3', 'AlSeCl');
  s = await stepState(page);
  H.check('12° persists across reload (pref, field, tooltips)',
    s.pref === 12 && s.field === '12' && s.xUpTitle === 'Rotate about X (+12°)', JSON.stringify(s));
  await toggleViewMenu(page);
  s = await stepState(page);
  H.check('menu row shows the persisted step', s.menu === '12', JSON.stringify(s));
  await toggleViewMenu(page);

  H.check('no console/page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
