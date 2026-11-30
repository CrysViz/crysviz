// The examples catalogue (docs/examples/, io/ExampleCatalog.js,
// ui/ExamplesCatalog.js):
//   - Files ▸ Browse examples → (a link-styled button in its own row under
//     the file buttons) opens the gallery, from the keyboard too: one card
//     per catalog.json entry, each with its title and a thumbnail that loads
//   - the arrow keys move between the cards; Escape closes the gallery and
//     focus goes back to the link
//   - clicking a card opens that session as a new, selected row; the rows
//     already there stay; an untouched example does not arm the reload guard
//   - the polyhedra in the scene are always the selected row's own: the YBCO
//     example's (Show Polyhedra on) go with the next example (off), and none
//     are over the start-up structure on going back to it
//   - the feature search finds "examples" and opens the gallery
//   - `#example=<id>` opens that example at start-up, instead of the start-up
//     structure, and leaves the address clean
//   - an unknown id, or none, says so in the load-error dialog, and CrysViz
//     starts as usual (the start-up structure, no boot error)
//   - no console errors throughout
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../harness');

const BASE = process.env.CRYSVIZ_URL || 'http://localhost:8123/index.html';
const CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'examples', 'catalog.json'), 'utf8')).examples;
const fileName = (e) => e.file.split('/').pop();

async function rowNames(page) {
  return page.evaluate(() => [...document.querySelectorAll('#objectTable tbody tr')]
    .map((tr) => tr.querySelector('.name-inner')?.textContent.trim() ?? ''));
}

async function selectedName(page) {
  return page.evaluate(() => document.querySelector('#objectTable tbody tr.selected .name-inner')?.textContent.trim() ?? null);
}

async function openGallery(page, { keyboard = false } = {}) {
  if (keyboard) {
    await page.focus('#examplesButton');
    await page.keyboard.press('Enter');
  } else {
    await page.click('#examplesButton');
  }
  await page.waitForFunction(() => document.querySelectorAll('#examplesCatalogGrid .examples-card').length > 0,
    null, { timeout: 30000 });
}

/** Wait for a row named `name` to be the selected one, and the load to end. */
async function waitSelected(page, name) {
  await page.waitForFunction((n) => {
    const row = document.querySelector('#objectTable tbody tr.selected');
    const progress = document.getElementById('bootProgress');
    return !!row && row.textContent.includes(n) && (!progress || progress.hidden || progress.classList.contains('is-done'));
  }, name, { timeout: 60000, polling: 300 });
  await page.waitForTimeout(800);
}

/** Every polyhedra group in the scene and whether its table was built for
 *  the selected structure; Show Polyhedra's state. */
async function polyhedraState(page) {
  return page.evaluate(async () => {
    const { app, general, fileBrowser } = await import('./state/store.js');
    const groups = [];
    app.scene.traverse((o) => {
      const table = o.userData?.polyTable;
      if (table) groups.push({ n: table.n, own: table.topo?.structure === fileBrowser.selectedStructure });
    });
    return { on: general.showPolyhedra, groups };
  });
}
/** None with Show Polyhedra off, else only the selected structure's own. */
const polyhedraOwnOnly = (p) => (p.on ? p.groups.every((g) => g.own) : p.groups.length === 0);

async function fresh(page, hash) {
  await page.goto('about:blank'); // a real load, not a same-document hash change
  await page.goto(`${BASE}${hash}`, { waitUntil: 'load', timeout: 90000 });
}

(async () => {
  const { browser, page, errors } = await H.launchApp();

  // A structure of the user's own, which the examples must not replace.
  await H.loadDefaultStructure(page);
  const before = await rowNames(page);
  H.check('setup: start-up example and the user structure in the list', before.length === 2, JSON.stringify(before));

  // ---- the link, and the gallery from it ------------------------------------
  const link = await page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect().toJSON();
    const a = box(document.querySelector('#uploadSection .file-actions'));
    const l = box(document.getElementById('examplesButton'));
    return { a, l, tag: document.getElementById('examplesButton').tagName, paste: !!document.querySelector('.file-actions > #pasteTextButton') };
  });
  H.check('the link is a button in its own row under the file buttons, at their right end',
    link.tag === 'BUTTON' && link.l.width > 0 && link.l.top >= link.a.bottom - 1
      && link.l.right <= link.a.right + 1 && link.l.right > link.a.right - 16, JSON.stringify(link));
  H.check('Paste Text is still a button of the file row', link.paste);

  await openGallery(page, { keyboard: true });
  const cards = await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('#examplesCatalogGrid .examples-card img')];
    await Promise.all(imgs.map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; }))));
    return [...document.querySelectorAll('#examplesCatalogGrid .examples-card')].map((c) => ({
      id: c.dataset.exampleId,
      title: c.querySelector('.examples-card-title')?.textContent,
      desc: c.querySelector('.examples-card-desc')?.textContent ?? '',
      thumb: c.querySelector('img')?.naturalWidth ?? 0,
    }));
  });
  H.check('one card per catalogue entry, in order', JSON.stringify(cards.map((c) => c.id)) === JSON.stringify(CATALOG.map((e) => e.id)),
    JSON.stringify(cards.map((c) => c.id)));
  H.check('every card shows its title and description',
    cards.every((c, i) => c.title === CATALOG[i].title && c.desc === CATALOG[i].description));
  H.check('every thumbnail loads', cards.every((c) => c.thumb > 0), JSON.stringify(cards.map((c) => c.thumb)));
  H.check('the dialog is modal and labelled', await page.evaluate(() => {
    const d = document.querySelector('#examplesCatalogModal [role="dialog"]');
    return d?.getAttribute('aria-modal') === 'true' && !!document.getElementById(d.getAttribute('aria-labelledby'));
  }));

  // Keyboard: the first card has focus; ArrowRight moves to the next one.
  const focus0 = await page.evaluate(() => document.activeElement?.dataset?.exampleId ?? document.activeElement?.id);
  await page.keyboard.press('ArrowRight');
  const focus1 = await page.evaluate(() => document.activeElement?.dataset?.exampleId ?? null);
  H.check('the first card has focus, ArrowRight moves to the second',
    focus0 === CATALOG[0].id && focus1 === CATALOG[1]?.id, `${focus0} → ${focus1}`);

  await page.keyboard.press('Escape');
  const afterEsc = await page.evaluate(() => ({
    hidden: document.getElementById('examplesCatalogModal').hidden,
    focus: document.activeElement?.id,
  }));
  H.check('Escape closes the gallery', afterEsc.hidden, JSON.stringify(afterEsc));
  H.check('focus goes back to the link', afterEsc.focus === 'examplesButton', afterEsc.focus);
  H.check('Escape did not load anything', JSON.stringify(await rowNames(page)) === JSON.stringify(before));

  // ---- each example opens as a new row --------------------------------------
  let expected = [...before];
  for (const entry of CATALOG) {
    await openGallery(page);
    await page.click(`#examplesCatalogGrid .examples-card[data-example-id="${entry.id}"]`);
    await waitSelected(page, fileName(entry));
    expected = [...expected, fileName(entry)];
    const names = await rowNames(page);
    H.check(`${entry.id}: opens as a new row, selected, the other rows kept`,
      JSON.stringify(names) === JSON.stringify(expected) && await selectedName(page) === fileName(entry), JSON.stringify(names));
    const state = await page.evaluate(async () => {
      const { structureShip } = await import('./state/store.js');
      const { structureAtStake } = await import('./ui/LeaveGuard.js');
      const c = structureShip.container.at(-1);
      return { atStake: structureAtStake(c), frames: c.frameCount, gallery: !document.getElementById('examplesCatalogModal').hidden };
    });
    H.check(`${entry.id}: the gallery closed; the untouched example is nothing a reload would lose`,
      !state.gallery && state.atStake === false, JSON.stringify(state));
    const poly = await polyhedraState(page);
    H.check(`${entry.id}: no polyhedra of an earlier row stay in the scene`, polyhedraOwnOnly(poly), JSON.stringify(poly));
  }
  // Back to the start-up structure after the examples (YBCO's polyhedra on,
  // then the others' off): none of their polyhedra over it.
  await page.evaluate(() => document.querySelector('#objectTable tbody tr .name-cell').click());
  await waitSelected(page, 'oP28-C3N4');
  const backPoly = await polyhedraState(page);
  H.check('back on the start-up structure, no polyhedra of an example remain', polyhedraOwnOnly(backPoly), JSON.stringify(backPoly));
  const si = CATALOG.find((e) => e.id === 'si-vibration');
  if (si) {
    const frames = await page.evaluate(async () => {
      const { structureShip } = await import('./state/store.js');
      return structureShip.container.at(-1).frameCount;
    });
    H.check('the trajectory example keeps its frames', frames === 12, String(frames));
  }

  // ---- the feature search finds the gallery ---------------------------------
  const found = await page.evaluate(async () => {
    const fs = await import('./ui/FeatureSearch.js');
    fs.openFeatureSearch('examples');
    await new Promise((r) => requestAnimationFrame(() => r()));
    return [...document.querySelectorAll('#featureSearchResults .feature-search-result')]
      .map((li) => `${li.dataset.type}:${li.querySelector('.feature-search-label').textContent}`);
  });
  H.check('searching "examples" offers the Examples action first', found[0] === 'action:Examples', JSON.stringify(found.slice(0, 3)));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.getElementById('examplesCatalogModal')?.hidden, null, { timeout: 10000 }).catch(() => {});
  H.check('choosing it opens the gallery', await page.evaluate(() => !document.getElementById('examplesCatalogModal').hidden));
  await page.keyboard.press('Escape');
  const demo = await page.evaluate(async () => {
    const fs = await import('./ui/FeatureSearch.js');
    fs.openFeatureSearch('demo');
    await new Promise((r) => requestAnimationFrame(() => r()));
    const first = document.querySelector('#featureSearchResults .feature-search-result .feature-search-label')?.textContent;
    fs.closeFeatureSearch();
    return first;
  });
  H.check('"demo" finds it too', demo === 'Examples', String(demo));

  // ---- #example=<id> at start-up --------------------------------------------
  const target = CATALOG[CATALOG.length - 1];
  await fresh(page, `#example=${target.id}`);
  await waitSelected(page, fileName(target));
  const linked = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('#objectTable tbody tr')].length,
    hash: location.hash,
    modal: !!document.getElementById('loadErrorModal') && !document.getElementById('loadErrorModal').hidden,
  }));
  H.check('#example=<id> opens that example instead of the start-up structure',
    linked.rows === 1 && await selectedName(page) === fileName(target), JSON.stringify(linked));
  H.check('#example=<id> leaves a clean address and no error', linked.hash === '' && !linked.modal, JSON.stringify(linked));

  // ---- an unknown id, and none ----------------------------------------------
  for (const [label, hash, words] of [['unknown id', '#example=no-such-example', 'no-such-example'], ['empty id', '#example=', 'names no example']]) {
    await fresh(page, hash);
    await page.waitForFunction(() => !!document.querySelector('#objectTable tbody tr.selected')
      && !!document.getElementById('loadErrorModal') && !document.getElementById('loadErrorModal').hidden,
    null, { timeout: 60000, polling: 300 }).catch(() => {});
    const r = await page.evaluate(() => ({
      title: document.getElementById('loadErrorTitle')?.textContent ?? null,
      message: document.getElementById('loadErrorMessage')?.textContent ?? '',
      modal: !!document.getElementById('loadErrorModal') && !document.getElementById('loadErrorModal').hidden,
      rows: [...document.querySelectorAll('#objectTable tbody tr .name-inner')].map((el) => el.textContent.trim()),
      status: document.getElementById('status')?.textContent ?? '',
      hash: location.hash,
    }));
    H.check(`${label}: a clear "Example not found" message`, r.modal && r.title === 'Example not found' && r.message.includes(words), JSON.stringify(r));
    H.check(`${label}: CrysViz starts as usual with the start-up structure`,
      r.rows.length === 1 && r.rows[0] === 'oP28-C3N4' && !/boot failed|Error:/i.test(r.status) && r.hash === '', JSON.stringify(r));
    await page.click('#loadErrorOk');
  }

  H.check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await H.finish(browser);
})().catch(H.crash);
