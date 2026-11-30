// The browser's private file storage (the Origin Private File System, OPFS):
// files only this site can see, kept on this device until the site's data is
// cleared. Used by ui/KeepStructures.js to keep the loaded structures across
// reloads. The file operations run in workers/opfsWorker.js (see there why a
// worker); this is their promise API.
//
// Paths are 'dir/name', one directory level. Every call rejects with the
// worker's error (QuotaExceededError when the browser's storage is full,
// SecurityError / InvalidStateError where OPFS is turned off, e.g. some
// private windows).

/** @type {Worker | null} */
let worker = null;
let nextId = 1;
/** @type {Map<number, {resolve: (v: any) => void, reject: (e: any) => void}>} */
const pending = new Map();

/** Whether this browser has the file storage at all (not whether it may be used: see opfsUsable). */
export function opfsSupported() {
  return typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function'
    && typeof Worker !== 'undefined';
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../workers/opfsWorker.js', import.meta.url));
  worker.onmessage = (event) => {
    const { id, ok, result, error } = event.data || {};
    const call = pending.get(id);
    if (!call) return;
    pending.delete(id);
    if (ok) call.resolve(result);
    else {
      const err = new Error(error?.message || 'file storage error');
      err.name = error?.name || 'Error';
      call.reject(err);
    }
  };
  worker.onerror = (event) => {
    const err = new Error(`file storage worker failed: ${event.message || 'unknown error'}`);
    for (const call of pending.values()) call.reject(err);
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function call(op, path, bytes = null, extra = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    const message = { id, op, path, ...(bytes ? { bytes } : {}), ...extra };
    try {
      ensureWorker().postMessage(message, bytes ? [bytes] : []);
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
}

/**
 * Write a whole file, replacing what was there. The buffer is handed over to
 * the worker (it is unusable here afterwards).
 * @param {string} path
 * @param {ArrayBuffer} bytes
 * @returns {Promise<number>} bytes written
 */
export function opfsWrite(path, bytes) {
  return call('write', path, bytes);
}

/** A whole file, or null when there is none. @returns {Promise<Uint8Array | null>} */
export async function opfsRead(path) {
  const buffer = await call('read', path);
  return buffer ? new Uint8Array(buffer) : null;
}

/** Remove a file (resolves also when there was none). */
export function opfsRemove(path) {
  return call('remove', path);
}

/** The files of a directory (size -1: being written by another tab). @returns {Promise<{name: string, size: number}[]>} */
export function opfsList(dir) {
  return call('list', dir);
}

/** Remove a directory with everything in it. */
export function opfsClear(dir) {
  return call('clear', dir);
}

/**
 * Write bytes at an offset of a file kept open between calls (a trajectory
 * written frame by frame). The buffer is handed over to the worker.
 * @param {string} path @param {number} at @param {ArrayBuffer} bytes
 * @returns {Promise<number>}
 */
export function opfsWriteAt(path, at, bytes) {
  return call('writeAt', path, bytes, { at });
}

/** A byte range of a file kept open between calls. @returns {Promise<ArrayBuffer>} */
export function opfsReadAt(path, at, length) {
  return call('readAt', path, null, { at, length });
}

/** Close a file kept open by opfsWriteAt / opfsReadAt. */
export function opfsCloseFile(path) {
  return call('close', path);
}

/** @type {Promise<boolean> | null} */
let usable = null;

/**
 * Whether the file storage can be written here: a small test file is
 * written and removed once per page. False where it is missing or turned
 * off (some private windows, some embedded browsers).
 * @returns {Promise<boolean>}
 */
export function opfsUsable() {
  if (!opfsSupported()) return Promise.resolve(false);
  usable ||= (async () => {
    try {
      const probe = new TextEncoder().encode('ok').buffer;
      await opfsWrite('probe/check', probe);
      await opfsClear('probe');
      return true;
    } catch (error) {
      console.warn('[storage] the browser file storage is not usable here:', error);
      return false;
    }
  })();
  return usable;
}

/**
 * How much the browser lets this site store and how much it uses (bytes), or
 * null where it does not say.
 * @returns {Promise<{quota: number, usage: number} | null>}
 */
export async function storageEstimate() {
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (!estimate || !Number.isFinite(estimate.quota)) return null;
    return { quota: estimate.quota, usage: Number.isFinite(estimate.usage) ? estimate.usage : 0 };
  } catch {
    return null;
  }
}

/**
 * Ask the browser not to clear this site's storage when space runs low
 * (Firefox asks the user; Chromium decides by itself). True when granted.
 * @returns {Promise<boolean>}
 */
export async function requestPersistentStorage() {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return !!(await navigator.storage?.persist?.());
  } catch {
    return false;
  }
}
