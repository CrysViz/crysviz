// Settings ▸ Storage ▸ "Keep structures after reload" (ui/KeepStructures.js):
// the loaded structures stored in the browser's private file storage (OPFS)
// and loaded back at start-up. Experimental: only with ?experimental.
//
//   0. Without ?experimental: no switch, nothing stored or restored, even
//      with the setting left on.
//   1. Off by default: nothing is stored, a reload brings back only the
//      start-up example.
//   2. On: every row is stored (the untouched example is not); after a reload
//      the rows come back in order with their frames, colours, the MD plot
//      series and last-frame velocities, the selected row and frame, and the
//      view's display settings; the switch stays on.
//   2b. Several tabs: a second tab keeps its own list (the limit counts both),
//      a reload brings back each tab's own, a closed tab's structures are
//      counted as such; the next new tab asks first ("Not now" leaves them,
//      "Open them" takes them in), and "Open them here" takes them into an
//      open one.
//   2c. A share link loads first, the kept rows below it.
//   3. A removed row is removed from the storage too.
//   4. A row over the limit for all kept structures is not kept, and says so.
//   5. A keyboard reload stores the latest edit first.
//   5b. A delete is stored at once: a reload soon after it (the reload
//      button; the reload key with every row deleted) does not bring it back.
//   6. Turning it off asks, then deletes the storage; on and off reach the
//      other tabs; a reload brings back the example only.
//   7. "Clear local data" turns it off and deletes the storage too.
//   8. "Stop keeping structures" in a new tab's question: off in every tab,
//      everything deleted.
'use strict';
const H = require('../harness');

const SI = (name, n = 1, jitter = 0) => {
  const basis = [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0],
    [0.25, 0.25, 0.25], [0.25, 0.75, 0.75], [0.75, 0.25, 0.75], [0.75, 0.75, 0.25]];
  const pos = [];
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) for (let k = 0; k < n; k += 1) {
    basis.forEach((b) => pos.push([(b[0] + i) / n, (b[1] + j) / n, (b[2] + k) / n]));
  }
  const moved = pos.map((p, i) => p.map((x, k) => x + jitter * Math.sin(3 * i + 5 * k + 1)));
  const a = 5.43 * n;
  return `${name}\n1.0\n${a} 0 0\n0 ${a} 0\n0 0 ${a}\nSi\n${pos.length}\ndirect\n${moved.map((p) => p.join(' ')).join('\n')}\n`;
};

// Two ionic steps, Fe + O, with forces (as clearlocaldata.test.js).
const STEP = (oX, toten) => [
  '  direct lattice vectors                 reciprocal lattice vectors',
  '     4.000000000  0.000000000  0.000000000     0.250000000  0.000000000  0.000000000',
  '     0.000000000  4.000000000  0.000000000     0.000000000  0.250000000  0.000000000',
  '     0.000000000  0.000000000  4.000000000     0.000000000  0.000000000  0.250000000',
  '',
  ' POSITION                                       TOTAL-FORCE (eV/Angst)',
  ' -----------------------------------------------------------------------------------',
  '      0.00000      0.00000      0.00000         0.800000      0.100000      0.000000',
  `      ${oX.toFixed(5)}      2.00000      2.00000        -0.300000      0.000000      0.200000`,
  ' -----------------------------------------------------------------------------------',
  '    total drift:                                0.000000      0.000000      0.000000',
  '',
  `  free  energy   TOTEN  =      ${toten.toFixed(8)} eV`,
  '',
];
const OUTCAR = [
  ' vasp.6.4.2 20Jul23 complex',
  ' POTCAR:    PAW_PBE Fe 06Sep2000',
  ' POTCAR:    PAW_PBE O 08Apr2002',
  '   ions per type =               1   1',
  '',
  ...STEP(2.0, -10.0), ...STEP(1.9, -11.0),
].join('\n');

const rows = (page) => page.evaluate(async () => {
  const { structureShip, fileBrowser } = await import('./state/store.js');
  const tr = document.querySelectorAll('#objectTable tbody tr')[fileBrowser.selectedRowIndex];
  return {
    names: structureShip.container.map((c) => c.fileName),
    frames: structureShip.container.map((c) => c.frameCount),
    selected: fileBrowser.selectedRowIndex,
    step: Number(tr?.querySelector('input[type="number"]')?.value ?? 0),
  };
});
const keptFiles = (page) => page.evaluate(async () => {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('kept');
    const out = [];
    for await (const [name] of dir.entries()) out.push(name);
    return out.sort();
  } catch {
    return [];
  }
});
const status = (page) => page.evaluate(async () => JSON.parse(JSON.stringify((await import('./state/keepState.js')).keepStatus)));
const statusLine = (page) => page.evaluate(() => document.getElementById('keepStructuresStatus')?.textContent ?? '');
const flush = (page) => page.evaluate(async () => { await (await import('./ui/KeepStructures.js')).flushKeptStructures(); });
const toggleChecked = (page) => page.evaluate(() => !!document.getElementById('keepStructuresToggle')?.checked);
const rowIndexOf = (page, name) => page.evaluate(async (n) => (await import('./state/store.js')).structureShip.container.findIndex((c) => c.fileName === n), name);
const select = (page, index, step = 0) => page.evaluate(async ({ i, s }) => (await import('./ui/FileBrowswerPanel.js')).selectStructure(i, s), { i: index, s: step });
const colorOf = (page, name, atom) => page.evaluate(async ({ n, a }) => {
  const { structureShip } = await import('./state/store.js');
  const c = structureShip.container.find((x) => x.fileName === n);
  const s = c?.structures?.[0] ?? c?._live;
  return s?.atoms?.[a]?.color ?? null;
}, { n: name, a: atom });
const setColor = (page, name, atom, hex) => page.evaluate(async ({ n, a, h }) => {
  const { structureShip } = await import('./state/store.js');
  const { selectStructure } = await import('./ui/FileBrowswerPanel.js');
  const { updateAtoms } = await import('./render/index.js');
  const i = structureShip.container.findIndex((x) => x.fileName === n);
  selectStructure(i, 0);
  const { fileBrowser } = await import('./state/store.js');
  fileBrowser.selectedStructure.atoms[a].setColor(h);
  updateAtoms();
}, { n: name, a: atom, h: hex });

/** Poll a node-side condition until it holds (or the time is up). */
async function until(page, fn, { timeout = 15000, interval = 500 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > deadline) return false;
    await page.waitForTimeout(interval);
  }
}

async function openSettings(page) {
  await page.evaluate(async () => {
    const { getPanel, openPanel } = await import('./ui/panels/PanelManager.js');
    openPanel?.('settings');
    getPanel('settings')?.expand();
  });
  await page.waitForTimeout(400);
}

async function clickToggle(page) {
  await page.locator('label:has(#keepStructuresToggle)').click();
}

/** A new tab, not opened from `page` (its own session storage), loaded. */
async function newTab(page, url = null) {
  const [p] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 30000 }),
    page.evaluate((u) => { window.open(u ?? window.location.href.split('#')[0], '_blank', 'noopener'); }, url),
  ]);
  await p.waitForLoadState('load', { timeout: 90000 });
  return p;
}

async function reload(page) {
  await page.reload({ waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(6000);
}

const ENV_ERRORS = /esm\.sh|plotly|Failed to load resource|ERR_|net::/i;

(async () => {
  const { browser, page, errors } = await H.launchApp();
  page.on('dialog', (d) => d.accept());

  // 0. Experimental: without ?experimental there is no Storage section and
  //    nothing is kept or restored, even with the switch left on.
  await openSettings(page);
  const plain = await page.evaluate(async () => {
    const { setPanelPref } = await import('./ui/panels/PanelManager.js');
    const { isKeepEnabled } = await import('./ui/KeepStructures.js');
    setPanelPref('keepStructures', true);
    return { toggle: !!document.getElementById('keepStructuresToggle'), enabled: isKeepEnabled() };
  });
  H.check('without ?experimental: no Keep structures switch, keeping off even when the setting says on',
    !plain.toggle && plain.enabled === false, JSON.stringify(plain));
  await page.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiPlain'); }, SI('SiPlain'));
  await page.waitForTimeout(3000);
  H.check('without ?experimental: nothing is written to the browser storage', (await keptFiles(page)).length === 0,
    JSON.stringify(await keptFiles(page)));
  await reload(page);
  H.check('without ?experimental: a reload restores nothing', !(await rows(page)).names.includes('SiPlain'),
    JSON.stringify((await rows(page)).names));
  await page.evaluate(async () => (await import('./ui/panels/PanelManager.js')).setPanelPref('keepStructures', false));
  // The rest runs at ?experimental (new tabs open the same address).
  await page.goto(`${page.url().split(/[?#]/)[0]}?experimental`, { waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(6000);

  // 1. Off by default.
  await openSettings(page);
  H.check('the switch starts off', (await toggleChecked(page)) === false);
  H.check('the status says it is off', /^Off/.test(await statusLine(page)), await statusLine(page));
  await page.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiA'); }, SI('SiA'));
  await page.waitForTimeout(3000);
  H.check('off: nothing is stored', (await keptFiles(page)).length === 0, JSON.stringify(await keptFiles(page)));
  await reload(page);
  let r = await rows(page);
  H.check('off: a reload brings back the example only', r.names.length === 1 && r.names[0] !== 'SiA', JSON.stringify(r.names));

  // 2. On: every row stored, and back after a reload.
  await page.evaluate(async ({ a, b, o }) => {
    const cv = await import('./core/crystal-viewer.js');
    await cv.loadStructure(a, 'SiA');
    await cv.loadStructure(b, 'SiB');
    await cv.loadStructure(o, 'OUTCAR');
  }, { a: SI('SiA'), b: SI('SiB', 2, 0.01), o: OUTCAR });
  await page.waitForTimeout(1500);
  await setColor(page, 'SiB', 3, '#ff0000');
  const redBefore = await colorOf(page, 'SiB', 3);
  // An MD-like trajectory: its plot series and the last frame's velocities.
  const iOut = await rowIndexOf(page, 'OUTCAR');
  await select(page, iOut, 1);
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const { structureShip, fileBrowser } = await import('./state/store.js');
    const c = structureShip.container[fileBrowser.selectedRowIndex];
    c.plotSeries = { step: [0, 4], temperatureK: [NaN, 301.5] };
    fileBrowser.selectedStructure.velocities = [[0.001, 0.002, 0.003], [-0.004, 0.005, -0.006]];
    const bonds = document.getElementById('showBonds');
    bonds.checked = false;
    bonds.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await openSettings(page);
  await clickToggle(page);
  await until(page, async () => (await status(page)).keptRows === 3, { timeout: 20000, interval: 500 });
  await flush(page);
  let st = await status(page);
  H.check('on: the three loaded rows are kept (not the untouched example)', st.enabled && st.keptRows === 3, JSON.stringify(st));
  H.check('on: the status line counts them', /^3 structures kept in this browser/.test(await statusLine(page)), await statusLine(page));
  let files = await keptFiles(page);
  H.check('on: one session file per row and the list', files.filter((f) => f.endsWith('.crysviz')).length === 3
    && files.some((f) => /^list-l[0-9a-f]{12}-[ab]\.json$/.test(f)), JSON.stringify(files));
  const before = await rows(page);
  await reload(page);
  r = await rows(page);
  H.check('reload: the kept rows come back in order, without the example',
    JSON.stringify(r.names) === JSON.stringify(['SiA', 'SiB', 'OUTCAR']), JSON.stringify(r.names));
  H.check('reload: with their frames', JSON.stringify(r.frames) === JSON.stringify([1, 1, 2]), JSON.stringify(r.frames));
  H.check('reload: the selected row and frame', r.names[r.selected] === before.names[before.selected] && r.step === 2,
    `${JSON.stringify(before)} -> ${JSON.stringify(r)}`);
  const extras = await page.evaluate(async () => {
    const { structureShip, fileBrowser, general } = await import('./state/store.js');
    const c = structureShip.container.find((x) => x.fileName === 'OUTCAR');
    return {
      series: c.plotSeries ? { step: c.plotSeries.step, t: c.plotSeries.temperatureK.map((v) => (Number.isFinite(v) ? v : 'NaN')) } : null,
      velocities: fileBrowser.selectedStructure?.velocities ?? null,
      forces: fileBrowser.selectedStructure?.forces?.length ?? 0,
      showBonds: general.showBonds,
    };
  });
  H.check('reload: the MD plot series', JSON.stringify(extras.series) === JSON.stringify({ step: [0, 4], t: ['NaN', 301.5] }), JSON.stringify(extras.series));
  H.check('reload: the last frame keeps its velocities', JSON.stringify(extras.velocities) === JSON.stringify([[0.001, 0.002, 0.003], [-0.004, 0.005, -0.006]]), JSON.stringify(extras.velocities));
  H.check('reload: the forces', extras.forces === 2, String(extras.forces));
  H.check('reload: the view settings (bonds off)', extras.showBonds === false, String(extras.showBonds));
  H.check('reload: the atom colour', (await colorOf(page, 'SiB', 3)) === redBefore, `${redBefore} -> ${await colorOf(page, 'SiB', 3)}`);
  await openSettings(page);
  H.check('reload: the switch is still on', await toggleChecked(page));
  await until(page, async () => (await status(page)).inSync, { timeout: 15000, interval: 500 });
  st = await status(page);
  H.check('reload: nothing to store again', st.inSync && st.keptRows === 3 && (await keptFiles(page)).filter((f) => f.endsWith('.crysviz')).length === 3,
    JSON.stringify({ st, files: await keptFiles(page) }));

  // 2b. Several tabs: each keeps its own list.
  // A tab opened from this one (same browser: same storage and locks) gets a
  // copy of this tab's session storage, as a duplicated tab does: it starts a
  // list of its own, without this tab's rows.
  const selectedBefore = (await rows(page)).names[(await rows(page)).selected];
  const [page2] = await Promise.all([
    page.waitForEvent('popup', { timeout: 30000 }),
    page.evaluate(() => { window.open(window.location.href.split('#')[0], '_blank'); }),
  ]);
  page2.on('dialog', (d) => d.accept());
  await page2.waitForLoadState('load', { timeout: 90000 });
  await page2.waitForTimeout(7000);
  const r2 = await rows(page2);
  H.check('second tab: starts as usual, without the first tab\'s rows', r2.names.length === 1 && !['SiA', 'SiB', 'OUTCAR'].includes(r2.names[0]),
    JSON.stringify(r2.names));
  await openSettings(page2);
  const disabled2 = await page2.evaluate(() => !!document.getElementById('keepStructuresToggle')?.disabled);
  H.check('second tab: keeping is on there too, its switch usable', (await status(page2)).enabled && !disabled2 && await toggleChecked(page2),
    JSON.stringify(await status(page2)));
  await page2.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiZ'); }, SI('SiZ'));
  await until(page2, async () => (await status(page2)).keptRows === 1 && (await status(page2)).inSync, { timeout: 20000 });
  H.check('second tab: keeps what it loads, in a list of its own', (await status(page2)).keptRows === 1
    && (await keptFiles(page)).filter((f) => /^list-.*-[ab]\.json$/.test(f)).length >= 3, JSON.stringify(await keptFiles(page)));
  await until(page, async () => (await status(page)).otherRows === 1, { timeout: 20000 });
  st = await status(page);
  H.check('first tab: keeps its own three and counts the other tab\'s one', st.keptRows === 3 && st.otherRows === 1 && st.closedRows === 0
    && /^3 structures kept from this tab .*, 1 from other open CrysViz tabs/.test(await statusLine(page)), `${JSON.stringify(st)} ${await statusLine(page)}`);
  // The limit counts every tab: the second tab has room for its own and the first tab's, not one more.
  const both = await status(page2);
  await page2.evaluate(async (limit) => { (await import('./ui/KeepStructures.js')).setKeepLimit(limit); }, both.keptBytes + both.otherBytes + 500);
  await page2.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiY'); }, SI('SiY', 2));
  await until(page2, async () => (await status(page2)).notKept.length === 1, { timeout: 20000 });
  const st2 = await status(page2);
  H.check('the limit counts the structures of every tab', st2.notKept[0]?.name === 'SiY' && /kept already/.test(st2.notKept[0]?.reason),
    JSON.stringify(st2.notKept));
  await page2.evaluate(async () => { (await import('./ui/KeepStructures.js')).setKeepLimit(null); });
  await page2.evaluate(async () => {
    const { structureShip } = await import('./state/store.js');
    const i = structureShip.container.findIndex((x) => x.fileName === 'SiY');
    document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.delete').click();
  });
  await until(page2, async () => (await status(page2)).notKept.length === 0 && (await status(page2)).inSync, { timeout: 20000 });
  await reload(page2);
  const r2b = await rows(page2);
  H.check('second tab, reloaded: its own structure back, not the first tab\'s', JSON.stringify(r2b.names) === JSON.stringify(['SiZ']),
    JSON.stringify(r2b.names));
  // Closed: its list stays, counted as a closed tab's.
  await page2.close();
  await until(page, async () => (await status(page)).closedRows === 1, { timeout: 25000 });
  await openSettings(page);
  st = await status(page);
  const openHereShown = await page.evaluate(() => !document.getElementById('keepOpenClosedBtn')?.hidden);
  H.check('a closed tab\'s structure stays kept, counted as such, with Open them here', st.closedRows === 1 && st.otherRows === 0
    && /1 from closed tabs/.test(await statusLine(page)) && openHereShown, `${JSON.stringify(st)} ${await statusLine(page)}`);
  // A new tab (not opened from this one: its own session storage) asks first.
  const askText = async (p) => {
    await p.waitForSelector('#keepClosedOpen', { timeout: 60000 });
    return p.evaluate(() => document.getElementById('confirmModalMessage')?.textContent ?? '');
  };
  const page3a = await newTab(page);
  const asked = await askText(page3a);
  const offOffered = await page3a.evaluate(() => !!document.getElementById('keepClosedOff'));
  H.check('a new tab asks first whether to open the closed tab\'s structure (Open, Not now, Stop keeping)',
    /^One structure was kept from CrysViz tabs that have been closed\. Open it in this tab\?$/.test(asked) && offOffered, asked);
  await H.clickById(page3a, 'keepClosedLater');
  await page3a.waitForTimeout(5000);
  const r3a = await rows(page3a);
  await until(page, async () => (await status(page)).closedRows === 1, { timeout: 20000 });
  H.check('Not now: the new tab shows the example, the structure stays a closed tab\'s',
    r3a.names.length === 1 && r3a.names[0] !== 'SiZ' && (await status(page)).closedRows === 1,
    `${JSON.stringify(r3a.names)} ${JSON.stringify(await status(page))}`);
  await page3a.close();
  const page3 = await newTab(page);
  await askText(page3);
  await H.clickById(page3, 'keepClosedOpen');
  await page3.waitForTimeout(6000);
  const r3 = await rows(page3);
  H.check('Open them: the next new tab takes in the closed tab\'s structures', JSON.stringify(r3.names) === JSON.stringify(['SiZ']), JSON.stringify(r3.names));
  await until(page, async () => (await status(page)).closedRows === 0 && (await status(page)).otherRows === 1, { timeout: 20000 });
  H.check('…and they are that tab\'s now: nothing left from closed tabs', (await status(page)).closedRows === 0
    && (await status(page)).otherRows === 1, JSON.stringify(await status(page)));
  await page3.close();
  await until(page, async () => (await status(page)).closedRows === 1, { timeout: 25000 });
  // "Open them here": below this tab's rows, the selection kept.
  await H.clickById(page, 'keepOpenClosedBtn');
  await until(page, async () => (await status(page)).keptRows === 4 && (await status(page)).closedRows === 0 && (await status(page)).inSync,
    { timeout: 25000 });
  r = await rows(page);
  H.check('Open them here: the closed tab\'s structure comes in below, the selection stays',
    JSON.stringify(r.names) === JSON.stringify(['SiA', 'SiB', 'OUTCAR', 'SiZ']) && r.names[r.selected] === selectedBefore
      && (await status(page)).closedRows === 0, `${JSON.stringify(r)} ${JSON.stringify(await status(page))}`);
  // Back to the three rows the steps below expect.
  await page.evaluate(async () => {
    const { structureShip } = await import('./state/store.js');
    const i = structureShip.container.findIndex((x) => x.fileName === 'SiZ');
    document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.delete').click();
  });
  await until(page, async () => (await status(page)).keptRows === 3 && (await status(page)).inSync);
  await select(page, await rowIndexOf(page, selectedBefore), 1);

  // 2c. A share link with structures kept: the link loads first and stays the
  //     one shown, with its own view; the kept rows come back below it.
  const linkUrl = await page.evaluate(async () => {
    const { captureState } = await import('./ui/ShareModule.js');
    const { bytesToB64URL } = await import('./io/share/shareEnvelope.js');
    const state = captureState();
    state.display.showBonds = true; // the kept view has bonds off
    const b64 = bytesToB64URL(new TextEncoder().encode(JSON.stringify(state)));
    return `${window.location.origin}${window.location.pathname}?experimental&state=${b64}`;
  });
  await page.goto(linkUrl, { waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(7000);
  r = await rows(page);
  const linkView = await page.evaluate(async () => (await import('./state/store.js')).general.showBonds);
  H.check('link: it loads first and stays selected, the kept rows below it',
    JSON.stringify(r.names) === JSON.stringify(['shared.vasp', 'SiA', 'SiB', 'OUTCAR']) && r.selected === 0, JSON.stringify(r));
  H.check('link: its own view (bonds on), not the kept one', linkView === true, String(linkView));
  H.check('link: the link is gone from the address', !/state=/.test(page.url()), page.url());
  await until(page, async () => (await status(page)).keptRows === 4 && (await status(page)).inSync);
  H.check('link: what it opened is kept too', (await status(page)).keptRows === 4, JSON.stringify(await status(page)));
  // Back to the three rows the steps below expect.
  await page.evaluate(() => document.querySelectorAll('#objectTable tbody tr')[0].querySelector('.delete').click());
  await until(page, async () => (await status(page)).keptRows === 3 && (await status(page)).inSync);

  // 3. A removed row leaves the storage too.
  await page.evaluate(async () => {
    const { structureShip } = await import('./state/store.js');
    const i = structureShip.container.findIndex((x) => x.fileName === 'SiA');
    document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.delete').click();
  });
  await page.waitForTimeout(500);
  await until(page, async () => (await status(page)).keptRows === 2, { timeout: 15000, interval: 500 });
  await page.waitForTimeout(2500);
  files = await keptFiles(page);
  H.check('remove: its file is gone', files.filter((f) => f.endsWith('.crysviz')).length === 2, JSON.stringify(files));

  // 4. Over the limit: not kept, and said so.
  const kept = (await status(page)).keptBytes;
  await page.evaluate(async (limit) => { (await import('./ui/KeepStructures.js')).setKeepLimit(limit); }, kept + 2000);
  await page.evaluate(async (c) => { await (await import('./core/crystal-viewer.js')).loadStructure(c, 'SiC'); }, SI('SiC', 3));
  await until(page, async () => (await status(page)).notKept.length === 1, { timeout: 15000, interval: 500 });
  st = await status(page);
  H.check('limit: the row that does not fit is not kept', st.keptRows === 2 && st.notKept[0]?.name === 'SiC' && /all kept structures together may take/.test(st.notKept[0]?.reason),
    JSON.stringify(st));
  H.check('limit: the status line names it', /Not kept: SiC/.test(await statusLine(page)), await statusLine(page));
  await page.evaluate(async () => { (await import('./ui/KeepStructures.js')).setKeepLimit(null); });
  await until(page, async () => (await status(page)).keptRows === 3, { timeout: 15000, interval: 500 });
  H.check('limit: kept once there is room', (await status(page)).keptRows === 3 && (await status(page)).notKept.length === 0, JSON.stringify(await status(page)));

  // 5. A keyboard reload stores the latest edit first.
  await setColor(page, 'SiB', 5, '#00ff00');
  const greenBefore = await colorOf(page, 'SiB', 5);
  await Promise.all([
    page.waitForNavigation({ timeout: 60000 }),
    page.keyboard.press('Control+R'),
  ]);
  await page.waitForTimeout(6000);
  H.check('keyboard reload: the edit made just before it is kept', (await colorOf(page, 'SiB', 5)) === greenBefore, `${greenBefore} -> ${await colorOf(page, 'SiB', 5)}`);

  // 5b. A delete is stored at once: a reload soon after it does not bring
  //     the row back — the browser's reload button, and the reload key with
  //     every row deleted (nothing left to lose, but the list still names
  //     them: the guard stores first). Both used to wait for two checks.
  await page.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiR'); }, SI('SiR'));
  await until(page, async () => (await status(page)).inSync && (await rows(page)).names.includes('SiR')
    && (await keptFiles(page)).filter((f) => f.endsWith('.crysviz')).length === (await rows(page)).names.length, { timeout: 20000 });
  const beforeDelete = (await rows(page)).names;
  await page.evaluate(async () => {
    const { structureShip } = await import('./state/store.js');
    const i = structureShip.container.findIndex((x) => x.fileName === 'SiR');
    document.querySelectorAll('#objectTable tbody tr')[i].querySelector('.delete').click();
  });
  await page.waitForTimeout(400);
  await reload(page);
  r = await rows(page);
  H.check('delete, then the reload button soon after: the row stays gone, the others come back',
    JSON.stringify(r.names) === JSON.stringify(beforeDelete.filter((n) => n !== 'SiR')), `${JSON.stringify(beforeDelete)} -> ${JSON.stringify(r.names)}`);
  await page.evaluate(() => {
    for (let k = document.querySelectorAll('#objectTable tbody tr').length; k > 0; k -= 1) {
      document.querySelector('#objectTable tbody tr .delete').click();
    }
  });
  const navigated = page.waitForNavigation({ timeout: 60000 }).catch(() => null);
  const taken = await page.evaluate(() => {
    const e = new KeyboardEvent('keydown', { key: 'F5', code: 'F5', bubbles: true, cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  // Not taken, the browser would reload at once.
  if (taken) await navigated; else await page.reload({ waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(6000);
  r = await rows(page);
  H.check('every row deleted, then the reload key at once: it stores first, and none comes back',
    taken && !r.names.some((n) => beforeDelete.includes(n)), `taken ${taken}: ${JSON.stringify(r.names)}`);
  // Something kept again for 6.
  await page.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiB'); }, SI('SiB', 2, 0.01));
  await until(page, async () => (await status(page)).keptRows >= 1 && (await status(page)).inSync, { timeout: 20000 });

  // 6. Off: asks, then deletes everything.
  await openSettings(page);
  await clickToggle(page);
  await page.waitForSelector('#keepOffConfirm', { timeout: 5000 });
  await H.clickById(page, 'keepOffConfirm');
  await until(page, async () => !(await status(page)).enabled, { timeout: 10000, interval: 300 });
  await page.waitForTimeout(500);
  H.check('off: the storage is empty', (await keptFiles(page)).length === 0, JSON.stringify(await keptFiles(page)));
  H.check('off: the status says so', /^Off/.test(await statusLine(page)), await statusLine(page));
  // On and off reach the other tabs.
  const [page4] = await Promise.all([
    page.waitForEvent('popup', { timeout: 30000 }),
    page.evaluate(() => { window.open(window.location.href.split('#')[0], '_blank'); }),
  ]);
  await page4.waitForLoadState('load', { timeout: 90000 });
  await page4.waitForTimeout(6000);
  await openSettings(page4);
  H.check('another tab: off there too', !(await status(page4)).enabled && !(await toggleChecked(page4)));
  await openSettings(page);
  await clickToggle(page);
  const onThere = await until(page4, async () => (await status(page4)).enabled && await toggleChecked(page4), { timeout: 15000 });
  H.check('switched on in one tab: on in the other', onThere, JSON.stringify(await status(page4)));
  await page4.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiQ'); }, SI('SiQ'));
  await until(page4, async () => (await status(page4)).keptRows === 1 && (await status(page4)).inSync, { timeout: 20000 });
  H.check('…and that tab keeps what it loads', (await status(page4)).keptRows === 1, JSON.stringify(await status(page4)));
  await page4.evaluate(async () => { window.__off = (await import('./ui/KeepStructures.js')).setKeepEnabled(false); });
  await page4.waitForSelector('#keepOffConfirm', { timeout: 10000 });
  const offText = await page4.evaluate(() => document.getElementById('confirmModalMessage')?.textContent ?? '');
  await H.clickById(page4, 'keepOffConfirm');
  await page4.evaluate(async () => { await window.__off; });
  const offHere = await until(page, async () => !(await status(page)).enabled && !(await toggleChecked(page)), { timeout: 15000 });
  await page.waitForTimeout(500);
  H.check('switched off in one tab: off in the other, everything deleted', offHere && (await keptFiles(page)).length === 0
    && /also those of other CrysViz tabs/.test(offText), `${offText} ${JSON.stringify(await keptFiles(page))}`);
  await page4.close();
  await reload(page);
  r = await rows(page);
  H.check('off: a reload brings back the example only', r.names.length === 1 && !['SiA', 'SiB', 'OUTCAR', 'SiC'].includes(r.names[0]), JSON.stringify(r.names));

  // 7. "Clear local data" turns it off and deletes the storage.
  await page.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiD'); }, SI('SiD'));
  await openSettings(page);
  await clickToggle(page);
  await until(page, async () => (await status(page)).keptRows === 1, { timeout: 15000, interval: 500 });
  H.check('clear: kept before', (await keptFiles(page)).some((f) => f.endsWith('.crysviz')));
  await H.clickById(page, 'clearLocalDataButton');
  await page.waitForTimeout(1500);
  st = await status(page);
  H.check('clear: keeping is off and the storage empty', !st.enabled && (await keptFiles(page)).length === 0,
    JSON.stringify({ st, files: await keptFiles(page) }));
  await reload(page);
  r = await rows(page);
  H.check('clear: a reload brings back the example only', r.names.length === 1 && r.names[0] !== 'SiD', JSON.stringify(r.names));

  // 8. A new tab opened with a share link asks once the link is shown;
  //    "Open them" brings the closed tab's structures in below it. A new
  //    tab's "Stop keeping structures": off in every tab, everything deleted,
  //    the new tab shows the example.
  await openSettings(page);
  await clickToggle(page);
  await until(page, async () => (await status(page)).enabled, { timeout: 10000 });
  const page5 = await newTab(page);
  await page5.waitForTimeout(6000);
  await page5.evaluate(async (a) => { await (await import('./core/crystal-viewer.js')).loadStructure(a, 'SiE'); }, SI('SiE'));
  await until(page5, async () => (await status(page5)).keptRows === 1 && (await status(page5)).inSync, { timeout: 20000 });
  await page5.close();
  await until(page, async () => (await status(page)).closedRows === 1, { timeout: 25000 });
  const link = await page.evaluate(async () => {
    const { captureState } = await import('./ui/ShareModule.js');
    const { bytesToB64URL } = await import('./io/share/shareEnvelope.js');
    const b64 = bytesToB64URL(new TextEncoder().encode(JSON.stringify(captureState())));
    return `${window.location.origin}${window.location.pathname}?experimental&state=${b64}`;
  });
  const pageL = await newTab(page, link);
  await askText(pageL);
  const linkFirst = await rows(pageL);
  await H.clickById(pageL, 'keepClosedOpen');
  await until(pageL, async () => (await rows(pageL)).names.length === 2, { timeout: 20000 });
  const rL = await rows(pageL);
  H.check('a new tab with a link: asked once the link is shown, Open them puts them below it',
    JSON.stringify(linkFirst.names) === JSON.stringify(['shared.vasp'])
      && JSON.stringify(rL.names) === JSON.stringify(['shared.vasp', 'SiE']) && rL.selected === 0,
    `${JSON.stringify(linkFirst)} ${JSON.stringify(rL)}`);
  await until(pageL, async () => (await status(pageL)).keptRows === 2 && (await status(pageL)).inSync, { timeout: 20000 });
  await pageL.close();
  await until(page, async () => (await status(page)).closedRows === 2, { timeout: 25000 });
  const page6 = await newTab(page);
  const asked6 = await askText(page6);
  H.check('the question counts the structures', /^2 structures were kept .*Open them in this tab\?$/.test(asked6), asked6);
  await H.clickById(page6, 'keepClosedOff');
  const offAll = await until(page, async () => !(await status(page)).enabled && !(await toggleChecked(page)), { timeout: 15000 });
  await page6.waitForTimeout(5000);
  const r6 = await rows(page6);
  H.check('Stop keeping structures: off in every tab, everything deleted, the example shown',
    offAll && !(await status(page6)).enabled && (await keptFiles(page)).length === 0
      && r6.names.length === 1 && r6.names[0] !== 'SiE',
    `${JSON.stringify(await status(page6))} ${JSON.stringify(await keptFiles(page))} ${JSON.stringify(r6.names)}`);
  await page6.close();

  const pageErrors = errors.filter((e) => !ENV_ERRORS.test(e));
  H.check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
