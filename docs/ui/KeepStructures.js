// Keep the loaded structures across reloads: Settings ▸ Storage ▸ "Keep
// structures after reload". Off by default, and the choice is remembered (the
// panel pref KEEP_PREF), as storing someone's structures is theirs to ask for.
//
// While it is on, every row of the Files list (except the start-up example
// while it is untouched) is stored as a .crysviz session — what Files ▸
// Download ▸ CrysViz writes: all frames with their energies, forces, stress
// and spins, the colours and styles, fields, planes, run settings and the MD
// plot — in the browser's private file storage on this device
// (io/opfsStore.js). The next start-up loads them back by itself, in the same
// order, with the same row and frame selected, then the view as it was
// (display settings, camera, measurements). A share link or a file to open
// loads first and stays the one shown, its view untouched; the kept
// structures then come back below it. Nothing is stored while it is off, and
// what was stored is deleted when it is switched off or "Clear local data" is
// pressed.
//
// When: a check every TICK_MS compares each row with what is stored (a
// fingerprint: its name, frame count, run records and plot, and the user's
// changes — atoms, colours, sizes, arrows, planes, focus regions). A changed
// row is stored once it has held still for one check, so dragging a slider
// stores it once at the end; the trajectory a running MD or relaxation fills
// is stored when the run ends (what the row was before a Continue MD stays
// kept until then). Hiding the page (switching tabs, closing it) and a
// keyboard reload (ui/LeaveGuard.js) store everything at once.
//
// Limit: LIMIT_BYTES for all kept structures together, of every tab (and
// whatever the browser grants the site). A row that would pass it, or is too
// large to write as one session (the browser's longest string, ~0.5–1 GB), is
// not kept; the Storage section and the reload warning name it.
//
// Several tabs: every CrysViz tab keeps its own list. The tabs talk through
// the storage itself and Web Locks:
//   - A tab's list has an id kept in its sessionStorage (LIST_KEY), which a
//     reload keeps, and the tab holds the Web Lock LIST_LOCK + id while it is
//     open. A reload gets its own list back; a duplicated tab (same
//     sessionStorage, the lock still held by the original) starts a list of
//     its own.
//   - A list whose lock nobody holds belongs to a closed tab. A tab that
//     starts without a list of its own (a new tab, also after the browser was
//     closed) asks whether to open their structures (before anything is
//     drawn; after a link or file it opened). Taken in, its list names them
//     and their own lists are deleted; "Not now" leaves them for the next new
//     tab; "Stop keeping structures" turns keeping off everywhere. A tab
//     can also take them in with "Open them here" (the Storage section).
//   - Each tab re-reads the other lists every few checks, and at once when a
//     tab posts on the BroadcastChannel CHANNEL that its list changed: the
//     Storage section counts them, the limit includes them, and the frames
//     files they name are left alone.
//   - Switching keeping on or off, and "Clear local data", reach every tab
//     (the storage event); off deletes the lists of all tabs.
//   - The lock FILES_LOCK is shared while a tab writes its files and list,
//     and exclusive while a starting tab removes files no list names (left by
//     a tab closed between writing a file and its list).
// Without Web Locks (Safari before 15.4) a starting tab cannot tell open tabs
// from closed ones: one without a list offers every list.
//
// In the storage, directory DIR:
//   list-<list>-a.json, list-<list>-b.json  one tab's list (rows in order,
//     the selected row and frame, the view). Written to the two in turn with
//     a sequence number, the higher wins: a write cut short by a closing tab
//     leaves the previous list. (index-a/b.json: the one list of the version
//     before several tabs, taken in like a closed tab's.)
//   <id>-<n>.crysviz  one row; a changed row is written to a new file, and
//     the old one removed once the list names the new one.

import { structureShip, fileBrowser } from '../state/store.js';
import { filesTableRows } from './filesTable.js';
import { getPanelPref, setPanelPref, syncPanelPref } from './panels/PanelManager.js';
import { captureStateAsync, captureViewState, applyViewState } from './ShareModule.js';
import { selectStructure } from './FileBrowswerPanel.js';
import { setLoadStep } from './BootProgress.js';
import { choiceDialog } from './ConfirmModal.js';
import { createToggleRow } from './ToggleSwitch.js';
import { makeSectionHeadline } from './panels/sectionHeadline.js';
import { structureAtStake } from './LeaveGuard.js';
import { structuresSignature } from '../state/exampleSignature.js';
import { onClearLocalData } from '../state/structurePrefs.js';
import { keepStatus, updateKeepStatus, registerKeepFlush, registerKeepRowsRemoved, onKeepStatus } from '../state/keepState.js';
import { JOBS_CHANGED, runningJob } from '../host/jobs.js';
import { isExperimentalMode } from '../debug/experimentalMode.js';
import {
  opfsSupported, opfsUsable, opfsWrite, opfsRead, opfsRemove, opfsList, opfsClear, requestPersistentStorage,
} from '../io/opfsStore.js';
import { isDiskFrameStore, collectRunFiles } from '../io/diskFrameStore.js';
import { holdRendering } from '../render/index.js';

export const KEEP_PREF = 'keepStructures';
const DIR = 'kept';
const INDEX_FORMAT = 'crysviz-kept';
const TICK_MS = 2000;
const LIMIT_BYTES = 5e9;
/** sessionStorage: this tab's list id. */
const LIST_KEY = 'crysvizKeepList';
const LIST_LOCK = 'crysviz-keep-list:';
/** The list of the version before several tabs, and the lock its tab held. */
const LEGACY_LIST = 'legacy';
const LEGACY_LOCK = 'crysviz-keep-structures';
const FILES_LOCK = 'crysviz-keep-files';
const CHANNEL = 'crysviz-keep';
/** How long a reloaded tab waits for its old page to let go of its list. */
const RELOAD_WAIT_MS = 1500;
/** Checks between re-reading the other tabs' lists (besides their messages). */
const OTHERS_EVERY = 5;

let limitBytes = LIMIT_BYTES;

/**
 * One row as the keeper knows it.
 * @typedef {{
 *   id: string, container: any,
 *   file: string | null, bytes: number, gen: number,
 *   savedSig: string | null, prevSig: string | null, sig: string | null,
 *   content: string | null, fpStep: number | null, fpLive: string | null, edits: number,
 *   rejected: {sig: string, reason: string} | null,
 * }} Entry
 */
/** @type {Map<any, Entry>} container -> entry */
const entries = new Map();
/** Files to remove once the list no longer names them. @type {Set<string>} */
const staleFiles = new Set();
/** The row files the stored list names. @type {Set<string>} */
let savedFiles = new Set();
let indexSeq = 0;
let indexSlot = 0;
let savedIndexSig = /** @type {string | null} */ (null);
let prevIndexSig = /** @type {string | null} */ (null);
let savedRowsSig = /** @type {string | null} */ (null);
let timer = /** @type {any} */ (null);
let running = /** @type {Promise<void> | null} */ (null);
let installed = false;
let restoreDone = false;
let restoring = false;
/** The row the start-up restore selected (the front kept structure), or
 *  null: it was not the user's pick (EOSPanel.js: its saved EOS does not take
 *  the window until the selection moves). */
let restoreSelection = null;

/** Whether kept structures are being restored right now. */
export function isRestoringKeptStructures() {
  return restoring;
}

/** The container the start-up restore selected, or null. */
export function keptRestoreSelection() {
  return restoreSelection;
}
let passes = 0;
let othersDirty = true;
/** A row left the list, or its frames file was closed: look for frames files no list names. */
let runFilesDirty = false;
/** This tab's list id, once claimed. @type {string | null} */
let myList = null;
/** @type {Promise<string> | null} */
let claiming = null;
/** @type {((content: string, fileName: string, isDefault: boolean, format: string, options?: object) => Promise<any>) | null} */
let loadStructureFn = null;
/** @type {BroadcastChannel | null} */
let channel = null;

/**
 * The other tabs' lists as last read: open tabs (alive) and closed ones.
 * @type {Map<string, {rows: number, bytes: number, savedAt: number, runFiles: string[], alive: boolean}>}
 */
const otherLists = new Map();

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// ---------------------------------------------------------------------------
// Lists and locks
// ---------------------------------------------------------------------------

/** The two files of a list. */
function indexNames(list) {
  return list === LEGACY_LIST ? ['index-a.json', 'index-b.json'] : [`list-${list}-a.json`, `list-${list}-b.json`];
}

/** The list a file is one of the two files of, or null. */
function listOfIndexName(name) {
  if (/^index-[ab]\.json$/.test(name)) return LEGACY_LIST;
  return /^list-([0-9a-z]+)-[ab]\.json$/.exec(name)?.[1] ?? null;
}

function listLockName(list) {
  return list === LEGACY_LIST ? LEGACY_LOCK : `${LIST_LOCK}${list}`;
}

function newListId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `l${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

const locksApi = () => /** @type {any} */ (navigator).locks ?? null;

/**
 * Take a Web Lock and hold it until the returned function is called (or the
 * page goes). Null when another tab holds it: at once, or after waitMs.
 * Without Web Locks every lock is free.
 * @param {string} name
 * @param {number} [waitMs]
 * @returns {Promise<(() => void) | null>}
 */
function takeLock(name, waitMs = 0) {
  const locks = locksApi();
  if (!locks?.request) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    const controller = waitMs > 0 && typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), waitMs) : null;
    const options = controller ? { signal: controller.signal } : { ifAvailable: true };
    locks.request(name, options, (/** @type {any} */ lock) => {
      if (timeout) clearTimeout(timeout);
      if (!lock) {
        resolve(null);
        return undefined;
      }
      return new Promise((release) => { resolve(() => release(undefined)); });
    }).catch(() => {
      if (timeout) clearTimeout(timeout);
      resolve(null);
    });
  });
}

/** The lists whose tab is open (their lock is held), or null where that cannot be told. */
async function openLists() {
  const locks = locksApi();
  if (!locks?.query) return null;
  try {
    const { held = [] } = await locks.query();
    const out = new Set();
    for (const lock of held) {
      if (lock?.name === LEGACY_LOCK) out.add(LEGACY_LIST);
      else if (typeof lock?.name === 'string' && lock.name.startsWith(LIST_LOCK)) out.add(lock.name.slice(LIST_LOCK.length));
    }
    return out;
  } catch {
    return null;
  }
}

/** Run fn holding FILES_LOCK ('shared' to write, 'exclusive' to clean up). */
function withFilesLock(mode, fn) {
  const locks = locksApi();
  if (!locks?.request) return fn();
  return locks.request(FILES_LOCK, { mode }, () => fn());
}

/**
 * This tab's list: the one its sessionStorage names, when this tab may have
 * it (a reload: its old page lets go of it), else a new one.
 * @returns {Promise<string>}
 */
function claimList() {
  claiming ||= (async () => {
    let stored = null;
    try { stored = sessionStorage.getItem(LIST_KEY); } catch { /* no session storage */ }
    if (stored && /^l[0-9a-f]{12}$/.test(stored) && await takeLock(listLockName(stored), RELOAD_WAIT_MS)) {
      myList = stored;
      return stored;
    }
    const list = newListId();
    await takeLock(listLockName(list));
    try { sessionStorage.setItem(LIST_KEY, list); } catch { /* no session storage */ }
    myList = list;
    return list;
  })();
  return claiming;
}

/** The lists in the storage (from their files). @returns {Promise<Set<string>>} */
async function storedLists() {
  const lists = new Set();
  for (const { name } of await opfsList(DIR)) {
    const list = listOfIndexName(name);
    if (list) lists.add(list);
  }
  return lists;
}

/** A list's newest readable version, or null. @returns {Promise<{index: any, slot: number} | null>} */
async function readIndexOf(list) {
  const names = indexNames(list);
  let best = null;
  for (let slot = 0; slot < names.length; slot++) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const bytes = await opfsRead(`${DIR}/${names[slot]}`);
        if (bytes) {
          const index = JSON.parse(decoder.decode(bytes));
          if (index?.format === INDEX_FORMAT && Array.isArray(index.rows) && Number.isFinite(index.seq)
            && (!best || index.seq > best.index.seq)) best = { index, slot };
        }
        break;
      } catch (error) {
        // Its tab is writing it right now: once more. Otherwise a torn write
        // (the other file holds the list).
        if (error?.name === 'NoModificationAllowedError' && attempt === 0) { await delay(60); continue; }
        break;
      }
    }
  }
  return best;
}

/** Tell the other tabs that this tab's list changed. */
function announce() {
  try { channel?.postMessage({ type: 'changed', list: myList }); } catch { /* channel closed */ }
}

/** Re-read the other tabs' lists: their size for the limit and the status, their frames files. */
async function refreshOthers() {
  if (!myList) return;
  let lists;
  try { lists = await storedLists(); } catch { return; }
  lists.delete(myList);
  const open = await openLists();
  const seen = new Map();
  for (const list of lists) {
    const found = await readIndexOf(list);
    if (!found) {
      const before = otherLists.get(list);
      if (before) seen.set(list, before);
      continue;
    }
    const rows = found.index.rows.filter((r) => typeof r?.file === 'string');
    seen.set(list, {
      rows: rows.length,
      bytes: rows.reduce((sum, r) => sum + (Number.isFinite(r.bytes) ? r.bytes : 0), 0),
      savedAt: Number(found.index.savedAt) || 0,
      runFiles: rows.map((r) => r.runFile).filter((f) => typeof f === 'string'),
      alive: open ? open.has(list) : true,
    });
  }
  otherLists.clear();
  for (const [list, info] of seen) otherLists.set(list, info);
  othersDirty = false;
  publishOthers();
}

function publishOthers() {
  let otherRows = 0; let otherBytes = 0; let closedRows = 0; let closedBytes = 0;
  for (const info of otherLists.values()) {
    if (info.alive) { otherRows += info.rows; otherBytes += info.bytes; } else { closedRows += info.rows; closedBytes += info.bytes; }
  }
  updateKeepStatus({ otherRows, otherBytes, closedRows, closedBytes });
}

const othersBytes = () => [...otherLists.values()].reduce((sum, info) => sum + info.bytes, 0);

/**
 * The lists of closed tabs, each held (its lock taken) until it is settled:
 * oldest first.
 * @returns {Promise<{list: string, index: any, release: () => void}[]>}
 */
async function claimClosedLists() {
  let lists;
  try { lists = await storedLists(); } catch { return []; }
  if (myList) lists.delete(myList);
  const out = [];
  for (const list of lists) {
    const release = await takeLock(listLockName(list));
    if (!release) continue; // its tab is open
    const found = await readIndexOf(list);
    if (!found) { release(); continue; }
    out.push({ list, index: found.index, release });
  }
  out.sort((a, b) => (Number(a.index.savedAt) || 0) - (Number(b.index.savedAt) || 0));
  return out;
}

/**
 * Closed tabs' lists taken in: once this tab's stored list names their rows,
 * their lists are deleted. One whose rows it does not all name (the list
 * could not be written) stays held by this tab, so no other tab takes it in
 * a second time.
 * @param {{list: string, index: any, release: () => void}[]} adopted
 * @param {Set<string>} failed row files that could not be loaded
 */
async function settleAdopted(adopted, failed) {
  if (!adopted.length) return;
  await flushKeptStructures();
  for (const { list, index, release } of adopted) {
    const named = index.rows.every((r) => typeof r?.file !== 'string' || savedFiles.has(r.file) || failed.has(r.file));
    if (!named) continue;
    for (const name of indexNames(list)) {
      try { await opfsRemove(`${DIR}/${name}`); } catch { /* removed at the next clean-up */ }
    }
    release();
  }
  announce();
}

/**
 * At start-up: remove the files no list names (left by a tab closed between
 * writing a row and its list), and the frames files of MD runs no list names
 * and no tab has open.
 */
async function cleanUpStore() {
  try {
    await withFilesLock('exclusive', async () => {
      const files = await opfsList(DIR);
      const lists = new Set();
      for (const { name } of files) {
        const list = listOfIndexName(name);
        if (list) lists.add(list);
      }
      const named = new Set();
      const runFiles = new Set();
      for (const list of lists) {
        const found = await readIndexOf(list);
        for (const row of found?.index?.rows ?? []) {
          if (typeof row?.file === 'string') named.add(row.file);
          if (typeof row?.runFile === 'string') runFiles.add(row.runFile);
        }
      }
      for (const entry of entries.values()) if (entry.file) named.add(entry.file);
      for (const { name } of files) {
        if (listOfIndexName(name) || named.has(name)) continue;
        await opfsRemove(`${DIR}/${name}`);
      }
      for (const entry of entries.values()) {
        if (isDiskFrameStore(entry.container.store)) runFiles.add(entry.container.store.file);
      }
      await collectRunFiles(runFiles);
    });
  } catch (error) {
    console.warn('[keep] cleaning up the storage failed', error);
  }
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------


// A tab without ?experimental keeps nothing, but it writes its whole panel
// prefs object (with keepStructures as it read it at its start) whenever any
// setting changes: it follows the other tabs' value, so a stale one can never
// turn keeping off (deleting what is kept) or on in a tab that keeps.
if (typeof window !== 'undefined' && !isExperimentalMode()) {
  window.addEventListener('storage', (event) => {
    if (event.key !== 'panelPrefs') return;
    try { syncPanelPref(KEEP_PREF, JSON.parse(event.newValue || '{}')?.[KEEP_PREF] === true); } catch { /* malformed */ }
  });
}

/** Whether the user turned keeping on (remembered in this browser). Keeping
 *  is experimental for now: off without ?experimental on the address
 *  (debug/experimentalMode.js), whatever the switch was left at. */
export function isKeepEnabled() {
  return isExperimentalMode() && getPanelPref(KEEP_PREF) === true;
}

/** Tests: a smaller limit for all kept structures together (bytes); null for the default. */
export function setKeepLimit(bytes) {
  limitBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : LIMIT_BYTES;
  for (const entry of entries.values()) entry.rejected = null;
  updateKeepStatus({ limitBytes });
}

/** "12.4 MB", "5 GB". */
export function formatBytes(bytes) {
  if (!(bytes > 0)) return '0 MB';
  if (bytes >= 1e9) return `${Number((bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1))} GB`;
  if (bytes >= 1e5) return `${Number((bytes / 1e6).toFixed(1))} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} kB`;
}

function newId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `k${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

function entryFor(container) {
  let entry = entries.get(container);
  if (!entry) {
    entry = {
      id: newId(), container, file: null, bytes: 0, gen: 0, savedSig: null, prevSig: null, sig: null,
      content: null, fpStep: null, fpLive: null, edits: 0, rejected: null,
    };
    entries.set(container, entry);
  }
  return entry;
}

/** The step a row shows (its step field, 1-based in the table). */
function rowStep(rowIndex) {
  const input = /** @type {HTMLInputElement | null} */ (
    filesTableRows()[rowIndex]?.querySelector('input[type="number"]'));
  const step = parseInt(input?.value ?? '1', 10) - 1;
  return Number.isFinite(step) && step >= 0 ? step : 0;
}

/** What identifies a row's stored content apart from the user's edits. */
function baseSignature(c) {
  const series = c.plotSeries
    ? Object.entries(c.plotSeries).map(([k, v]) => `${k}:${Array.isArray(v) ? v.length : 0}`).join(',')
    : '';
  return `${c.fileName}|${c.frameCount}|${c.runs?.length ?? 0}|${c.dataSource ?? ''}|${series}`;
}

/** The user's changes to a row, recomputed (see TrajectoryContainer.editFingerprint). */
function contentSignature(entry) {
  const c = entry.container;
  if (typeof c.editFingerprint === 'function') {
    const fp = c.editFingerprint();
    // Same frame shown as at the last check, but its changes differ: an edit.
    if (entry.fpLive !== null && entry.fpStep === fp.step && entry.fpLive !== fp.live) entry.edits += 1;
    entry.fpStep = fp.step;
    entry.fpLive = fp.live;
    return `${fnv1a(fp.digest)}#${entry.edits}`;
  }
  return structuresSignature(c);
}

/** A row's fingerprint; its edits are looked at again only when `full`. */
function signature(entry, full) {
  if (full || entry.content === null) entry.content = contentSignature(entry);
  return `${baseSignature(entry.container)}|${entry.content}`;
}

/** The frame a row shows, as a Structure (read from disk first for a trajectory kept there). */
async function shownStructure(container, rowIndex) {
  if (rowIndex === fileBrowser.selectedRowIndex && fileBrowser.selectedStructure) return fileBrowser.selectedStructure;
  if (container._live) return container._live;
  return (await container.frameAt?.(Math.min(rowStep(rowIndex), Math.max(0, container.frameCount - 1)))) ?? null;
}

const keptEntries = () => [...entries.values()].filter((e) => e.file);

/** Store one row; on failure it is marked not kept, with the reason. */
async function storeEntry(entry, sig, rowIndex) {
  const c = entry.container;
  const structure = await shownStructure(c, rowIndex);
  if (!structure) return;
  let bytes;
  // A trajectory whose frames are in a file on disk (io/diskFrameStore.js) is
  // kept by naming that file: its frames are not copied.
  const disk = isDiskFrameStore(c.store) ? c.store : null;
  if (disk?.writeError) {
    entry.rejected = { sig, reason: 'its frames could not all be written to disk' };
    return;
  }
  try {
    const state = await captureStateAsync({
      includeFrames: true, includeFields: true, structure, container: c, includeMeasurements: false,
      diskFramesByReference: true,
    });
    if (!state) return;
    bytes = encoder.encode(JSON.stringify({ format: 'crysviz', ...state }));
  } catch (error) {
    entry.rejected = {
      sig,
      reason: error instanceof RangeError ? 'too large to store as one session' : `could not be stored (${error.message})`,
    };
    return;
  }
  // Every tab's kept structures count.
  const others = keptEntries().reduce((sum, e) => sum + (e === entry ? 0 : e.bytes), 0) + othersBytes();
  const needs = bytes.byteLength + (disk ? disk.fileBytes : 0);
  if (others + needs > limitBytes) {
    entry.rejected = {
      sig,
      reason: `needs ${formatBytes(needs)}${others > 0 ? ` with ${formatBytes(others)} kept already` : ''}; `
        + `all kept structures together may take ${formatBytes(limitBytes)}`,
    };
    return;
  }
  const file = `${entry.id}-${entry.gen + 1}.crysviz`;
  const size = needs; // the buffer is handed to the worker below
  try {
    await opfsWrite(`${DIR}/${file}`, bytes.buffer);
  } catch (error) {
    entry.rejected = {
      sig,
      reason: error?.name === 'QuotaExceededError' ? 'the browser storage for this site is full' : `could not be written (${error.message})`,
    };
    opfsRemove(`${DIR}/${file}`).catch(() => {});
    return;
  }
  if (entry.file) staleFiles.add(entry.file);
  entry.file = file;
  entry.gen += 1;
  entry.bytes = size;
  entry.savedSig = sig;
  entry.rejected = null;
}

function buildIndex(rows, view) {
  const selectedEntry = entries.get(structureShip.container[fileBrowser.selectedRowIndex]);
  const selected = selectedEntry?.file ? rows.findIndex((r) => r.id === selectedEntry.id) : -1;
  return {
    format: INDEX_FORMAT,
    version: 1,
    savedAt: Date.now(),
    rows,
    selected,
    frame: selected >= 0 ? rowStep(fileBrowser.selectedRowIndex) : 0,
    ...(view ? { view } : {}),
  };
}

async function writeIndex(index) {
  indexSeq += 1;
  indexSlot = 1 - indexSlot;
  await opfsWrite(`${DIR}/${indexNames(myList)[indexSlot]}`, encoder.encode(JSON.stringify({ ...index, seq: indexSeq })).buffer);
}

/** One pass: store what changed, then the list, then drop what it no longer names. */
async function syncOnce({ flush = false } = {}) {
  if (!keepStatus.enabled || keepStatus.available !== true || restoring || !myList) return;
  passes += 1;
  if (othersDirty || passes % OTHERS_EVERY === 0) await refreshOthers();
  await withFilesLock('shared', () => syncHeld(flush));
}

async function syncHeld(flush) {
  const containers = structureShip.container || [];
  // A running MD or relaxation's trajectory (host/jobs.js; AtomisticPanels
  // sets it): stored once the run has ended.
  const runContainer = runningJob()?.container ?? null;
  const present = new Set(containers);
  // Rows removed from the list.
  let freed = false;
  for (const [container, entry] of entries) {
    if (present.has(container)) continue;
    if (entry.file) { staleFiles.add(entry.file); freed = true; }
    entries.delete(container);
  }
  // Room was made: a row that did not fit is tried again.
  if (freed) for (const entry of entries.values()) entry.rejected = null;
  // A frames file closed since the last pass, or a row gone: the frames files
  // no list names are looked for once the list is written.
  const collectRuns = runFilesDirty || freed;
  runFilesDirty = false;
  /** @type {{name: string, reason: string}[]} */
  const notKept = [];
  /** @type {{name: string, reason: string}[]} */
  const unsaved = [];
  for (let i = 0; i < containers.length; i++) {
    const c = containers[i];
    if (!structureAtStake(c)) {
      // The untouched example: nothing to keep (a row once kept and back to
      // as-loaded stays kept, which loses nothing).
      if (!entries.get(c)?.file) continue;
    }
    const entry = entryFor(c);
    const full = i === fileBrowser.selectedRowIndex || entry.content === null;
    const sig = signature(entry, full);
    const stable = flush || sig === entry.prevSig;
    entry.prevSig = sig;
    entry.sig = sig;
    if (sig === entry.savedSig) continue;
    if (c === runContainer) {
      unsaved.push({ name: c.fileName, reason: 'stored when its run ends' });
      continue;
    }
    if (entry.rejected?.sig === sig) {
      notKept.push({ name: c.fileName, reason: entry.rejected.reason });
      unsaved.push({ name: c.fileName, reason: entry.rejected.reason });
      continue;
    }
    if (!stable) {
      unsaved.push({ name: c.fileName, reason: 'not stored yet' });
      continue;
    }
    await storeEntry(entry, sig, i);
    if (entry.rejected?.sig === sig) {
      notKept.push({ name: c.fileName, reason: entry.rejected.reason });
      unsaved.push({ name: c.fileName, reason: entry.rejected.reason });
    }
  }
  // The list: rows in order, the selection, the view.
  const rows = containers.map((c) => entries.get(c)).filter((e) => e?.file)
    .map((e) => ({
      id: e.id, file: e.file, name: e.container.fileName, bytes: e.bytes,
      ...(isDiskFrameStore(e.container.store) ? { runFile: e.container.store.file } : {}),
    }));
  let view = null;
  try { view = captureViewState(); } catch (err) { console.warn('[keep] capturing the view failed', err); }
  const index = buildIndex(rows, view);
  const rowsSig = JSON.stringify({ rows: index.rows, selected: index.selected, frame: index.frame });
  const indexSig = `${rowsSig}|${fnv1a(JSON.stringify(view ?? null))}`;
  // A removed row is written at once: there is nothing to wait for, unlike
  // an edit still going on, and a reload in between brought it back.
  const indexStable = flush || freed || indexSig === prevIndexSig;
  prevIndexSig = indexSig;
  if (indexSig !== savedIndexSig && indexStable) {
    try {
      await writeIndex(index);
      savedIndexSig = indexSig;
      savedFiles = new Set(rows.map((r) => r.file));
      const rowsChanged = savedRowsSig !== rowsSig;
      savedRowsSig = rowsSig;
      if (rowsChanged) announce();
      if (rowsChanged || collectRuns) await collectUnnamedRunFiles(rows);
    } catch (error) {
      updateKeepStatus({ error: `The list of kept structures could not be written (${error.message}).` });
    }
  } else if (collectRuns && savedRowsSig === rowsSig) {
    // The list is as stored (the row deleted was never in it: a run's
    // trajectory deleted while the run went on), but its frames file may
    // now be free to remove.
    await collectUnnamedRunFiles(rows);
  } else if (collectRuns) {
    runFilesDirty = true; // once the list is written
  }
  // Files the stored list no longer names.
  if (savedRowsSig === rowsSig && staleFiles.size) {
    const named = new Set(rows.map((r) => r.file));
    for (const file of [...staleFiles]) {
      if (named.has(file)) { staleFiles.delete(file); continue; }
      try { await opfsRemove(`${DIR}/${file}`); staleFiles.delete(file); } catch { /* next pass */ }
    }
  }
  const kept = keptEntries();
  updateKeepStatus({
    keptRows: kept.length,
    keptBytes: kept.reduce((sum, e) => sum + e.bytes, 0),
    notKept,
    unsaved,
    inSync: unsaved.length === 0 && savedRowsSig === rowsSig,
  });
}

/**
 * Frames files of trajectories no list names (this tab's or another one's),
 * nor open anywhere. @param {{runFile?: string}[]} rows this tab's stored list
 */
async function collectUnnamedRunFiles(rows) {
  await refreshOthers();
  const named = new Set(rows.map((r) => r.runFile).filter(Boolean));
  for (const info of otherLists.values()) for (const f of info.runFiles) named.add(f);
  await collectRunFiles(named);
}

/** Run a pass, one at a time. */
function sync(opts) {
  if (running) {
    if (!opts?.flush) return running;
    return running.then(() => sync(opts));
  }
  running = syncOnce(opts)
    .catch((error) => {
      console.warn('[keep] storing the structures failed', error);
      updateKeepStatus({ error: `Storing the structures failed (${error.message}).` });
    })
    .finally(() => { running = null; });
  return running;
}

/**
 * Rows left the Files list, or a deleted row's frames file was closed
 * (state/keepState.js keptRowsRemoved): a pass now, after the one running.
 * Until it is done the status says not in sync, so a reload pressed
 * meanwhile stores first (ui/LeaveGuard.js).
 */
function rowsRemoved() {
  if (!keepStatus.enabled || keepStatus.available !== true) return;
  runFilesDirty = true;
  updateKeepStatus({ inSync: false });
  void (running ?? Promise.resolve()).then(() => sync());
}

/** Store everything now, held-still or not (a hidden page, a reload). */
export function flushKeptStructures() {
  return sync({ flush: true });
}

function startTicking() {
  if (timer) return;
  timer = setInterval(() => { sync(); }, TICK_MS);
}

function stopTicking() {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Forget what was stored (the storage itself is cleared by the caller). */
function forgetStored() {
  for (const entry of entries.values()) {
    entry.file = null;
    entry.bytes = 0;
    entry.savedSig = null;
    entry.rejected = null;
  }
  staleFiles.clear();
  savedFiles = new Set();
  savedIndexSig = null;
  savedRowsSig = null;
  prevIndexSig = null;
  otherLists.clear();
  publishOthers();
}

async function wipeStore() {
  stopTicking();
  if (running) await running.catch(() => {});
  forgetStored();
  if (opfsSupported()) {
    try { await opfsClear(DIR); } catch (error) { console.warn('[keep] clearing the storage failed', error); }
  }
  updateKeepStatus({ keptRows: 0, keptBytes: 0, notKept: [], unsaved: [], inSync: true, error: null });
}

/** Stop keeping in this tab: another tab switched it off (and deleted the storage). */
function stopHere() {
  stopTicking();
  forgetStored();
  updateKeepStatus({ enabled: false, keptRows: 0, keptBytes: 0, notKept: [], unsaved: [], inSync: true });
}

/** Keep in this tab from now on (it was switched on here or in another tab). */
async function startHere() {
  const available = await opfsUsable();
  if (!available) {
    updateKeepStatus({ enabled: false, available: false });
    return false;
  }
  await claimList();
  updateKeepStatus({ enabled: true, available: true, error: null, limitBytes });
  requestPersistentStorage().then((persisted) => updateKeepStatus({ persisted }));
  startTicking();
  await refreshOthers();
  await flushKeptStructures();
  return true;
}

function install() {
  if (installed) return;
  installed = true;
  registerKeepFlush(flushKeptStructures);
  registerKeepRowsRemoved(rowsRemoved);
  // "Clear local data" wipes the remembered choice with the rest of
  // localStorage: the stored structures go with it.
  onClearLocalData(() => {
    updateKeepStatus({ enabled: false });
    void wipeStore();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && keepStatus.enabled) void flushKeptStructures();
  });
  // Another tab switched keeping on or off, or cleared the local data (which
  // deleted the storage): this tab follows. Its copy of the choice follows
  // too, so a pref it saves later does not undo the other tab's.
  window.addEventListener('storage', (event) => {
    let on = false;
    if (event.key === 'panelPrefs') {
      try { on = JSON.parse(event.newValue || '{}')?.[KEEP_PREF] === true; } catch { on = false; }
    } else if (event.key !== null) {
      return;
    }
    if (on === isKeepEnabled() && on === keepStatus.enabled) return;
    syncPanelPref(KEEP_PREF, on);
    if (on && !keepStatus.enabled) void startHere();
    else if (!on && keepStatus.enabled) stopHere();
  });
  // Another tab's list changed (or the tab closed): count it again.
  try {
    channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
    if (channel) {
      // Read once soon, and once more after a closing tab has let go of its
      // lock (which tells it apart from an open one).
      channel.onmessage = () => {
        othersDirty = true;
        for (const ms of [200, 1500]) {
          setTimeout(() => { if (keepStatus.enabled && myList && !restoring) void refreshOthers(); }, ms);
        }
      };
    }
  } catch { channel = null; }
  window.addEventListener('pagehide', () => { if (keepStatus.enabled) announce(); });
  // A run that ended: its trajectory can be stored now.
  document.addEventListener(JOBS_CHANGED, () => {
    if (!runningJob() && keepStatus.enabled) setTimeout(() => { void sync(); }, 300);
  });
}

/**
 * Turn keeping on (stores everything now) or off (deletes what is stored, in
 * every tab). Off asks first when structures are stored. Resolves to whether
 * it is on.
 * @param {boolean} on
 * @returns {Promise<boolean>}
 */
export async function setKeepEnabled(on) {
  install();
  if (on) {
    const available = await opfsUsable();
    if (!available) {
      updateKeepStatus({ enabled: false, available: false });
      return false;
    }
    setPanelPref(KEEP_PREF, true);
    return startHere();
  }
  const n = keepStatus.keptRows + keepStatus.otherRows + keepStatus.closedRows;
  if (n > 0) {
    const elsewhere = keepStatus.otherRows + keepStatus.closedRows > 0;
    const choice = await choiceDialog(
      `${n === 1 ? 'The kept structure is' : `The ${n} kept structures are`} deleted from this browser`
        + `${elsewhere ? ', also those of other CrysViz tabs' : ''}. `
        + 'The structures open now stay open; a reload then loses them.',
      {
        title: 'Stop keeping structures?',
        choices: [
          { value: 'cancel', label: 'Cancel', id: 'keepOffCancel' },
          { value: 'off', label: 'Delete and turn off', id: 'keepOffConfirm' },
        ],
        cancelValue: 'cancel',
      },
    );
    if (choice !== 'off') return true;
  }
  setPanelPref(KEEP_PREF, false);
  updateKeepStatus({ enabled: false });
  await wipeStore();
  return false;
}

/**
 * Start-up: load the kept structures back — this tab's own list after a
 * reload; in a tab without one, the lists of closed tabs if the user says
 * so (asked first; after a link or file, once it is shown). Off: clears
 * anything left in the storage. Resolves to the number of structures
 * restored.
 * @param {{ loadStructure: (content: string, fileName: string, isDefault: boolean, format: string, options?: object) => Promise<any>,
 *   behind?: boolean }} deps behind: a share link or file to open was loaded
 *   first; it stays selected, with its view, and the kept ones go below it
 * @returns {Promise<number>}
 */
export async function restoreKeptStructures({ loadStructure, behind = false }) {
  // Experimental: without ?experimental the browser storage is left as it
  // is — nothing restored, nothing cleared, no keeping installed.
  if (!isExperimentalMode()) return 0;
  if (restoreDone) return 0;
  restoreDone = true;
  loadStructureFn = loadStructure;
  install();
  const enabled = isKeepEnabled();
  updateKeepStatus({ enabled, limitBytes });
  if (!enabled) {
    // Nothing may be stored while keeping is off (it was switched off in
    // another tab, or the choice was cleared): remove what is left, and the
    // frames files earlier runs left behind (not those another tab uses).
    if (opfsSupported()) {
      opfsClear(DIR).catch(() => {});
      collectRunFiles(new Set()).catch(() => {});
    }
    return 0;
  }
  const available = await opfsUsable();
  updateKeepStatus({ available });
  if (!available) return 0;
  await claimList();
  requestPersistentStorage().then((persisted) => updateKeepStatus({ persisted }));

  restoring = true;
  /** @type {{list: string, index: any, release: () => void}[]} */
  let adopted = [];
  let own = null;
  try {
    own = await readIndexOf(myList);
    if (own) {
      indexSeq = own.index.seq;
      indexSlot = own.slot;
    } else if (!behind) {
      // A new tab asks first whether to open the structures of closed tabs
      // (before anything is drawn: "Not now" gets the example).
      const closed = await claimClosedLists();
      const choice = closed.length ? await askAboutClosedTabs(closed) : 'later';
      if (choice === 'open') adopted = closed;
      else if (closed.length) {
        for (const { release } of closed) release();
        announce(); // the other tabs count them as closed tabs' again
      }
      if (choice === 'off') {
        await stopKeepingEverywhere();
        return 0;
      }
    }
  } finally {
    restoring = false;
  }

  restoring = true;
  // Drawn once, when every kept structure and the view are back.
  const releaseRendering = holdRendering();
  let result = { restored: 0, failed: new Set() };
  try {
    const sources = [own?.index, ...adopted.map((a) => a.index)].filter(Boolean);
    result = await restoreRows(loadStructure, sources, { behind });
  } finally {
    releaseRendering();
    restoring = false;
    startTicking();
  }
  await settleAdopted(adopted, result.failed);
  await cleanUpStore();
  await refreshOthers();
  void sync();
  // A new tab that opened a link or file first: asked once that is shown.
  if (!own && behind) void offerClosedTabs();
  return result.restored;
}

/** How many structures `lists` name. @param {{index: any}[]} lists */
const rowsIn = (lists) => lists.reduce((n, { index }) => n + index.rows.filter((r) => typeof r?.file === 'string').length, 0);

/**
 * Ask whether to open the structures kept from closed tabs in this tab.
 * @param {{index: any}[]} closed their lists
 * @returns {Promise<'open'|'later'|'off'>}
 */
async function askAboutClosedTabs(closed) {
  const n = rowsIn(closed);
  if (!n) return 'open'; // empty lists: taken in (deleted), nothing to show
  const them = n === 1 ? 'it' : 'them';
  return choiceDialog(
    `${n === 1 ? 'One structure was' : `${n} structures were`} kept from CrysViz tabs that have been closed. `
      + `Open ${them} in this tab?`,
    {
      title: 'Structures from closed tabs',
      choices: [
        { value: 'open', label: `Open ${them}`, id: 'keepClosedOpen' },
        {
          value: 'later',
          label: 'Not now',
          description: `${n === 1 ? 'It stays' : 'They stay'} kept: Settings ▸ Storage ▸ Open them here opens ${them} later, `
            + 'and the next new tab asks again.',
          id: 'keepClosedLater',
        },
        {
          value: 'off',
          label: 'Stop keeping structures',
          description: 'Deletes every kept structure in this browser, also those of open tabs, and turns keeping off. '
            + 'Settings ▸ Storage turns it on again.',
          id: 'keepClosedOff',
        },
      ],
      cancelValue: 'later',
    },
  );
}

/** Turn keeping off in every tab and delete what is stored (asked already). */
async function stopKeepingEverywhere() {
  setPanelPref(KEEP_PREF, false);
  updateKeepStatus({ enabled: false });
  await wipeStore();
}

/**
 * A new tab that opened a link or file: once that is shown, ask about the
 * structures of closed tabs; "Open" brings them in below it.
 */
async function offerClosedTabs() {
  if (!keepStatus.enabled || restoring || !myList) return;
  const closed = await claimClosedLists();
  if (!closed.length) return;
  const choice = await askAboutClosedTabs(closed);
  if (choice === 'open' && keepStatus.enabled) {
    await openClosedTabsHere({ claimed: closed });
    return;
  }
  for (const { release } of closed) release();
  announce();
  if (choice === 'off' && keepStatus.enabled) await stopKeepingEverywhere();
  else await refreshOthers();
}

/**
 * The Storage section's "Open them here": load the structures of closed tabs
 * into this one, below its own. Resolves to how many came.
 * @param {{claimed?: {list: string, index: any, release: () => void}[]}} [options]
 *   claimed: the closed tabs' lists, already taken (offerClosedTabs)
 * @returns {Promise<number>}
 */
export async function openClosedTabsHere({ claimed } = {}) {
  if (!keepStatus.enabled || keepStatus.available !== true || !myList || restoring) {
    for (const { release } of claimed ?? []) release();
    return 0;
  }
  if (running) await running.catch(() => {});
  restoring = true;
  const releaseRendering = holdRendering();
  /** @type {{list: string, index: any, release: () => void}[]} */
  let adopted = [];
  let result = { restored: 0, failed: new Set() };
  try {
    adopted = claimed ?? await claimClosedLists();
    const load = loadStructureFn ?? (await import('../core/crystal-viewer.js')).loadStructure;
    if (adopted.length) result = await restoreRows(load, adopted.map((a) => a.index), { behind: true });
  } finally {
    releaseRendering();
    restoring = false;
  }
  await settleAdopted(adopted, result.failed);
  await refreshOthers();
  return result.restored;
}

/**
 * Load the rows of `sources` (lists), in order. The row and frame selected
 * and the view are those of the newest list; with `behind`, what is shown
 * now stays shown, with its view, and the rows go below it.
 * @returns {Promise<{restored: number, failed: Set<string>}>}
 */
async function restoreRows(loadStructure, sources, { behind = false } = {}) {
  // What a link or file opened first (or this tab shows): shown again once the kept ones are in.
  const front = behind && fileBrowser.selectedStructure ? {
    container: structureShip.container[fileBrowser.selectedRowIndex],
    step: rowStep(fileBrowser.selectedRowIndex),
    view: captureViewState(),
  } : null;
  const queue = [];
  for (const index of sources) for (const row of index.rows) queue.push({ row, index });
  /** @type {Set<string>} */
  const failed = new Set();
  const failedNames = [];
  /** @type {{entry: Entry, row: any, index: any}[]} */
  const restored = [];
  for (let i = 0; i < queue.length; i++) {
    const { row, index } = queue[i];
    if (typeof row?.file !== 'string' || typeof row?.id !== 'string') continue;
    const name = typeof row.name === 'string' && row.name ? row.name : 'kept.crysviz';
    setLoadStep(`Restoring the kept structures: ${i + 1} of ${queue.length} (${name})…`);
    const before = structureShip.container.length;
    try {
      const bytes = await opfsRead(`${DIR}/${row.file}`);
      if (!bytes) throw new Error('its file is missing');
      const result = await loadStructure(decoder.decode(bytes), name, false, 'crysviz', { keptFrames: true });
      if (!result?.ok || structureShip.container.length <= before) throw new Error('it did not load');
    } catch (error) {
      console.warn(`[keep] could not restore ${name}:`, error);
      failedNames.push(name);
      failed.add(row.file);
      staleFiles.add(row.file);
      continue;
    }
    const container = structureShip.container[structureShip.container.length - 1];
    const entry = entryFor(container);
    entry.id = row.id;
    entry.file = row.file;
    entry.bytes = Number.isFinite(row.bytes) ? row.bytes : 0;
    const gen = Number(String(row.file).match(/-(\d+)\.crysviz$/)?.[1]);
    entry.gen = Number.isFinite(gen) ? gen : 0;
    restored.push({ entry, row, index });
  }

  if (front && restored.length && structureShip.container.includes(front.container)) {
    // Its measurements never left the screen (they are not the rows'): only
    // the display, style and camera go back to what it had.
    const { measurements: _measured, ...view } = front.view ?? {};
    restoreSelection = front.container;
    await applyViewState(view, () => { selectStructure(structureShip.container.indexOf(front.container), front.step); });
  } else if (restored.length && !front) {
    const newest = sources.reduce((a, b) => ((Number(b.savedAt) || 0) >= (Number(a?.savedAt) || 0) ? b : a), null);
    const chosen = newest?.rows?.[newest.selected];
    const pick = restored.find((r) => r.row === chosen) ?? restored[restored.length - 1];
    const rowIndex = Math.max(0, structureShip.container.indexOf(pick.entry.container));
    const frame = pick.row === chosen ? Math.max(0, Number(newest.frame) || 0) : 0;
    restoreSelection = structureShip.container[rowIndex] ?? null;
    await applyViewState(newest?.view, () => { selectStructure(rowIndex, frame); });
  }
  // As stored: the rows' fingerprints now are what the files hold.
  for (const { entry } of restored) {
    const sig = signature(entry, true);
    entry.savedSig = sig;
    entry.prevSig = sig;
  }
  if (failedNames.length) {
    updateKeepStatus({ error: `Could not restore ${failedNames.join(', ')}; ${failedNames.length === 1 ? 'it is' : 'they are'} no longer kept.` });
  }
  return { restored: restored.length, failed };
}

/** "3 structures". */
const count = (n) => `${n === 1 ? '1 structure' : `${n} structures`}`;

/** The Storage section's status line. */
export function keepStatusText(status = keepStatus) {
  if (status.available === false) {
    return 'Not available here: this browser does not let pages store files (private windows often do not).';
  }
  if (!status.enabled) return 'Off: loaded structures are lost when the page is reloaded or closed.';
  const n = status.keptRows;
  const others = status.otherRows ?? 0;
  const closed = status.closedRows ?? 0;
  const parts = [];
  if (!others && !closed) {
    parts.push(`${count(n)} kept in this browser (${formatBytes(status.keptBytes)} of ${formatBytes(status.limitBytes)}).`);
  } else {
    const total = status.keptBytes + (status.otherBytes ?? 0) + (status.closedBytes ?? 0);
    const listed = [`${count(n)} kept from this tab (${formatBytes(status.keptBytes)})`];
    if (others) listed.push(`${others} from other open CrysViz tabs (${formatBytes(status.otherBytes)})`);
    if (closed) listed.push(`${closed} from closed tabs (${formatBytes(status.closedBytes)})`);
    parts.push(`${listed.join(', ')}: ${formatBytes(total)} of ${formatBytes(status.limitBytes)} together.`);
    if (closed) parts.push('A new CrysViz tab offers to open the structures of closed tabs; Open them here opens them in this one.');
  }
  if (status.notKept.length) {
    parts.push(`Not kept: ${status.notKept.map((r) => `${r.name} (${r.reason})`).join('; ')}.`);
  }
  const pending = (status.unsaved ?? []).filter((r) => !status.notKept.some((k) => k.name === r.name));
  if (pending.length) parts.push(`Waiting: ${pending.map((r) => `${r.name} (${r.reason})`).join('; ')}.`);
  if (status.persisted === false) parts.push('The browser may clear them when the disk runs low.');
  if (status.error) parts.push(status.error);
  return parts.join(' ');
}

/**
 * The Settings window's Storage section: the switch and what is kept.
 * @param {HTMLElement} body
 */
export function buildKeepStructuresSettings(body) {
  install();
  body.appendChild(makeSectionHeadline('Storage'));
  let busy = false; // a switch the user just flipped, until setKeepEnabled answers
  const group = document.createElement('div');
  group.className = 'toggle_group';
  const { row, input } = createToggleRow({
    id: 'keepStructuresToggle',
    label: 'Keep structures after reload',
    checked: isKeepEnabled(),
    onChange: async (on) => {
      busy = true;
      try {
        input.checked = await setKeepEnabled(on);
      } finally {
        busy = false;
        render();
      }
    },
  });
  row.title = 'Store the loaded structures (all frames, colours, run settings) in this browser, '
    + `up to ${formatBytes(LIMIT_BYTES)} together, and load them back when CrysViz starts. Each tab keeps its own. `
    + 'Nothing leaves this device.';
  group.appendChild(row);
  body.appendChild(group);
  const status = document.createElement('p');
  status.id = 'keepStructuresStatus';
  status.className = 'cv-keep-status';
  status.setAttribute('aria-live', 'polite');
  body.appendChild(status);
  const openHere = document.createElement('button');
  openHere.type = 'button';
  openHere.id = 'keepOpenClosedBtn';
  openHere.className = 'btn-mini';
  openHere.textContent = 'Open them here';
  openHere.title = 'Load the structures kept from closed CrysViz tabs into this tab, below its own';
  openHere.hidden = true;
  openHere.addEventListener('click', async () => {
    openHere.disabled = true;
    try { await openClosedTabsHere(); } finally { openHere.disabled = false; render(); }
  });
  body.appendChild(openHere);
  const render = () => {
    status.textContent = keepStatusText();
    if (!busy && input.checked !== keepStatus.enabled) input.checked = keepStatus.enabled;
    openHere.hidden = !(keepStatus.enabled && keepStatus.available === true && (keepStatus.closedRows ?? 0) > 0);
  };
  // The status before start-up has checked the storage: what the choice says.
  if (!keepStatus.enabled && isKeepEnabled()) updateKeepStatus({ enabled: true });
  render();
  const unsubscribe = onKeepStatus(() => {
    if (!status.isConnected) { unsubscribe(); return; }
    render();
  });
}
