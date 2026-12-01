// Examples gallery: a grid of the curated .crysviz sessions in docs/examples/
// (io/ExampleCatalog.js loads them; docs/examples/README.md says how to add
// one). A card shows the example's thumbnail, title and one-line
// description; choosing it closes the gallery and opens the session as a new
// row in the Files list, with the load progress overlay while it downloads
// and builds, and the load-error dialog if it fails.
//
// Everything that opens the gallery calls openExamplesCatalog(), so moving the
// button is a change at the call site only: today the Files window's
// "Browse examples →" link (ui/StructureInputModule.js) and the feature
// search's "Examples" action (ui/FeatureSearch.js).
//
// The manifest is fetched the first time the gallery opens, not at start-up.
// Keyboard: Tab and the arrow keys move between the cards, Enter or Space
// opens one, Escape closes; focus stays inside the dialog while it is open
// and goes back to the opener when it closes. Reuses the modal card styles
// (.png-export-modal, the feature store's head and close button); its own
// rules are in styles/examplesCatalog.css.

import { fetchExampleCatalog, exampleAssetUrl, openExample } from '../io/ExampleCatalog.js';
import { isCompactViewport, closeMobilePanel } from './MobileMenu.js';

let modal = null;
/** @type {HTMLElement|null} */
let gridEl = null;
/** @type {HTMLElement|null} */
let statusEl = null;
let previousFocus = null;
/** The catalogue has been rendered into the grid. */
let rendered = false;

function build() {
  if (modal) return;
  modal = document.createElement('div');
  modal.id = 'examplesCatalogModal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="png-export-modal examples-modal" role="dialog" aria-modal="true" aria-labelledby="examplesCatalogTitle" aria-describedby="examplesCatalogNote">
      <div class="feature-store-head">
        <h3 id="examplesCatalogTitle">Examples</h3>
        <button type="button" class="feature-store-close" id="examplesCatalogClose" aria-label="Close" title="Close">×</button>
      </div>
      <p class="png-note" id="examplesCatalogNote">Ready-made CrysViz sessions: structure, colours, view and data.
        Opening one adds it to the Files list; your structures stay.</p>
      <div class="examples-status" id="examplesCatalogStatus" role="status"></div>
      <ul class="examples-grid" id="examplesCatalogGrid" aria-labelledby="examplesCatalogTitle"></ul>
    </div>
  `;
  document.body.appendChild(modal);
  gridEl = /** @type {HTMLElement} */ (modal.querySelector('#examplesCatalogGrid'));
  statusEl = /** @type {HTMLElement} */ (modal.querySelector('#examplesCatalogStatus'));

  modal.addEventListener('click', (e) => { if (e.target === modal) closeExamplesCatalog(); });
  modal.querySelector('#examplesCatalogClose')?.addEventListener('click', () => closeExamplesCatalog());
  // Capture phase on the document, ahead of the app's own key handling
  // (ui/KeyboardShortcuts.js listens on window, bubbling): Escape closes this
  // dialog, and no plain key reaches a shortcut behind it.
  document.addEventListener('keydown', onKeydown, true);
  gridEl.addEventListener('click', (e) => {
    const card = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('.examples-card'));
    if (card?.dataset.exampleId) chooseExample(card.dataset.exampleId);
  });
}

/** The dialog's focusable controls, in tab order. */
function focusables() {
  return /** @type {HTMLElement[]} */ ([...modal.querySelectorAll('button:not([disabled])')])
    .filter((el) => !el.closest('[hidden]'));
}

function onKeydown(/** @type {KeyboardEvent} */ e) {
  if (!modal || modal.hidden) return;
  // A dialog opened on top (the feature search's Ctrl+F, the reload
  // confirm) owns its keys: Escape closes it, not the gallery underneath.
  const target = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null);
  if (target && !modal.contains(target) && target.closest('[role="dialog"], dialog, [aria-modal="true"]')) return;
  // A single key ("x", an arrow) would otherwise also run its shortcut on
  // the view underneath; Ctrl/Cmd combinations (search, reload) pass.
  if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
  if (e.key === 'Escape') {
    e.stopPropagation();
    e.preventDefault();
    closeExamplesCatalog();
    return;
  }
  if (e.key === 'Tab') {
    // Keep focus in the dialog (aria-modal promises it): wrap at both ends.
    const list = focusables();
    if (!list.length) return;
    const i = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    const next = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i === list.length - 1 || i < 0 ? 0 : i + 1);
    e.preventDefault();
    list[next].focus();
    return;
  }
  const card = /** @type {HTMLElement|null} */ (document.activeElement?.closest?.('.examples-card') ?? null);
  if (card && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
    e.preventDefault();
    moveFocus(card, e.key);
  }
}

/** Arrow keys over the grid: left/right step through the cards, up/down
 *  go to the nearest card in the row above or below (the column count
 *  follows the dialog's width, so it is read from the layout). */
function moveFocus(card, key) {
  const cards = /** @type {HTMLElement[]} */ ([...gridEl.querySelectorAll('.examples-card')]);
  const i = cards.indexOf(card);
  let target = null;
  if (key === 'Home') target = cards[0];
  else if (key === 'End') target = cards[cards.length - 1];
  else if (key === 'ArrowLeft') target = cards[i - 1];
  else if (key === 'ArrowRight') target = cards[i + 1];
  else {
    const here = card.getBoundingClientRect();
    const down = key === 'ArrowDown';
    let best = Infinity;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      const dy = down ? r.top - here.bottom : here.top - r.bottom;
      if (dy < -1) continue; // not in that direction
      const score = dy * 4 + Math.abs(r.left - here.left);
      if (c !== card && score < best) { best = score; target = c; }
    }
  }
  target?.focus();
  target?.scrollIntoView({ block: 'nearest' });
}

function setStatus(text, { retry = false } = {}) {
  statusEl.replaceChildren();
  statusEl.hidden = !text;
  if (!text) return;
  const span = document.createElement('span');
  span.textContent = text;
  statusEl.appendChild(span);
  if (retry) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'examples-retry';
    btn.textContent = 'Try again';
    btn.addEventListener('click', () => { void renderCatalog(); });
    statusEl.appendChild(btn);
  }
}

/** @param {import('../io/ExampleCatalog.js').ExampleEntry} entry */
function buildCard(entry) {
  const li = document.createElement('li');
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'examples-card';
  card.dataset.exampleId = entry.id;

  const img = document.createElement('img');
  img.className = 'examples-thumb';
  // loading/decoding before src: setting src starts the fetch, so lazy
  // set afterwards would come too late.
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = ''; // the title beside it names the card
  img.width = 320;
  img.height = 200;
  img.src = exampleAssetUrl(entry.thumbnail);
  // A missing thumbnail leaves a plain tile rather than a broken-image icon.
  img.addEventListener('error', () => img.classList.add('examples-thumb-missing'), { once: true });

  const text = document.createElement('span');
  text.className = 'examples-card-text';
  const title = document.createElement('span');
  title.className = 'examples-card-title';
  title.textContent = entry.title;
  text.appendChild(title);
  if (entry.description) {
    const desc = document.createElement('span');
    desc.className = 'examples-card-desc';
    desc.textContent = entry.description;
    text.appendChild(desc);
  }
  if (entry.tags?.length) {
    const tags = document.createElement('span');
    tags.className = 'examples-card-tags';
    for (const t of entry.tags) {
      const tag = document.createElement('span');
      tag.className = 'examples-tag';
      tag.textContent = t;
      tags.appendChild(tag);
    }
    text.appendChild(tags);
  }
  if (entry.credit) {
    const credit = document.createElement('span');
    credit.className = 'examples-card-credit';
    credit.textContent = entry.credit;
    text.appendChild(credit);
  }
  card.append(img, text);
  li.appendChild(card);
  return li;
}

/** Fetch the manifest (the first time) and fill the grid. */
async function renderCatalog() {
  setStatus('Loading the examples…');
  /** @type {import('../io/ExampleCatalog.js').ExampleEntry[]} */
  let entries;
  try {
    entries = await fetchExampleCatalog();
  } catch (error) {
    console.warn('Could not load the examples catalogue:', error);
    setStatus(`The examples could not be loaded. ${error?.message ?? ''}`.trim(), { retry: true });
    /** @type {HTMLElement|null} */ (statusEl.querySelector('.examples-retry'))?.focus();
    return;
  }
  gridEl.replaceChildren(...entries.map(buildCard));
  rendered = true;
  setStatus(entries.length ? '' : 'No examples yet.');
  if (!modal.hidden) focusFirstCard();
}

function focusFirstCard() {
  const first = /** @type {HTMLElement|null} */ (gridEl.querySelector('.examples-card'));
  (first ?? /** @type {HTMLElement|null} */ (modal.querySelector('#examplesCatalogClose')))?.focus({ preventScroll: true });
}

/** True while an example is being opened: a held Enter (key repeat)
 *  would otherwise reopen the gallery from the link and open the first card
 *  again, loading the same example twice. */
let opening = false;

async function chooseExample(id) {
  if (opening) return;
  const entry = (await fetchExampleCatalog()).find((e) => e.id === id);
  if (!entry) return;
  // Close first: the progress overlay over the view is the loading
  // indicator, and on a phone the side sheet makes way for the view (focus
  // stays out of the folded sheet there).
  const compact = isCompactViewport();
  closeExamplesCatalog({ restoreFocus: !compact });
  if (compact) closeMobilePanel();
  opening = true;
  try {
    await openExample(entry);
  } finally {
    opening = false;
  }
}

/**
 * Open the gallery. The one entry point: see the header.
 * @param {{ returnFocus?: HTMLElement|null }} [options] where focus goes when
 *   the gallery closes; default, what has focus now. A button passes itself:
 *   a click does not focus a button in every browser (Safari).
 */
export async function openExamplesCatalog({ returnFocus = null } = {}) {
  build();
  if (!modal.hidden || opening) return;
  previousFocus = returnFocus ?? document.activeElement;
  modal.hidden = false;
  if (rendered) focusFirstCard();
  else {
    /** @type {HTMLElement|null} */ (modal.querySelector('#examplesCatalogClose'))?.focus({ preventScroll: true });
    await renderCatalog();
  }
}

/** Close the gallery; focus goes back to what opened it. */
export function closeExamplesCatalog({ restoreFocus = true } = {}) {
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  // What opened it may be gone by now (the feature search's input hides when
  // it runs an action): fall back to the Browse examples link.
  const opener = /** @type {HTMLElement|null} */ (previousFocus);
  previousFocus = null;
  const visible = (/** @type {HTMLElement|null} */ el) => !!el && el.isConnected && el.getClientRects().length > 0;
  const target = visible(opener) ? opener : /** @type {HTMLElement|null} */ (document.getElementById('examplesButton'));
  if (restoreFocus && target && typeof target.focus === 'function') target.focus({ preventScroll: true });
}

export function isExamplesCatalogOpen() {
  return !!modal && !modal.hidden;
}
