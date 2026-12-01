// What "Keep structures after reload" (ui/KeepStructures.js) is doing, for
// the modules that only need to know: the reload guard (ui/LeaveGuard.js) and
// the Settings window's Storage section. Kept apart from KeepStructures.js so
// they need not import the session machinery.

/**
 * @typedef {object} KeepStatus
 * @property {boolean} enabled the user turned keeping on
 * @property {boolean | null} available the browser's file storage can be used (null: not checked yet)
 * @property {boolean} inSync everything that can be kept is stored as it is now
 * @property {number} keptRows structures stored
 * @property {number} keptBytes their size
 * @property {number} limitBytes the cap on all of them together
 * @property {{name: string, reason: string}[]} notKept loaded but not stored, and why
 * @property {{name: string, reason: string}[]} unsaved not stored as they are now: notKept,
 *   plus rows waiting to be stored (a run going on)
 * @property {number} otherRows structures other open CrysViz tabs keep (each tab keeps its own list)
 * @property {number} otherBytes their size
 * @property {number} closedRows structures kept from closed tabs (a new tab takes them in)
 * @property {number} closedBytes their size
 * @property {boolean | null} persisted the browser promised not to clear the storage
 * @property {string | null} error the last failure, in words
 */

/** @type {KeepStatus} */
export const keepStatus = {
  enabled: false,
  available: null,
  inSync: true,
  keptRows: 0,
  keptBytes: 0,
  limitBytes: 5e9,
  notKept: [],
  unsaved: [],
  otherRows: 0,
  otherBytes: 0,
  closedRows: 0,
  closedBytes: 0,
  persisted: null,
  error: null,
};

/** @type {Set<(status: KeepStatus) => void>} */
const listeners = new Set();

/** Change the status and tell the listeners. @param {Partial<KeepStatus>} patch */
export function updateKeepStatus(patch) {
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (JSON.stringify(keepStatus[key]) !== JSON.stringify(value)) {
      keepStatus[key] = value;
      changed = true;
    }
  }
  if (!changed) return;
  for (const fn of listeners) {
    try { fn(keepStatus); } catch (err) { console.warn('keep status listener failed', err); }
  }
}

/** Call fn on every status change. @returns {() => void} unsubscribe */
export function onKeepStatus(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Does a reload lose nothing, as far as the loaded structures go? */
export function keptCoversEverything() {
  return keepStatus.enabled && keepStatus.available === true
    && keepStatus.inSync && keepStatus.notKept.length === 0;
}

/** @type {(() => Promise<void>) | null} */
let flushFn = null;

/** KeepStructures.js registers how to store everything now. */
export function registerKeepFlush(fn) {
  flushFn = fn;
}

/** Store everything now (before a reload the user asked for); resolves when done. */
export async function flushKept() {
  if (flushFn && keepStatus.enabled) await flushFn();
}

/** @type {(() => void) | null} */
let rowsRemovedFn = null;

/** KeepStructures.js registers what to do when rows leave the Files list. */
export function registerKeepRowsRemoved(fn) {
  rowsRemovedFn = fn;
}

/**
 * Rows were deleted from the Files list, or a deleted row's frames file was
 * closed: the kept list is written at once rather than at the next checks
 * (a reload right after a delete brought the deleted rows back), and frames
 * files no list names any more are removed.
 */
export function keptRowsRemoved() {
  if (rowsRemovedFn && keepStatus.enabled) rowsRemovedFn();
}
