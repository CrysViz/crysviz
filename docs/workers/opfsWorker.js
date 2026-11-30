// File operations in the browser's private file storage (the Origin Private
// File System, OPFS) for io/opfsStore.js. A worker because writing goes
// through FileSystemSyncAccessHandle, which only workers get, and which every
// current engine has (Chromium 102+, Firefox 111+, Safari 15.2+), unlike the
// main thread's createWritable(). A classic worker with no imports.
//
// Messages in: { id, op, path, bytes? }, path = 'dir/name' (one level).
//   write  bytes (ArrayBuffer, transferred) -> result: bytes written
//   read   -> result: ArrayBuffer (transferred), or null when there is no file
//   remove -> result: true (also when there was nothing to remove)
//   list   -> result: [{ name, size }] of the directory's files ([] when none)
//   clear  -> result: true; removes the whole directory
// A file written piece by piece (a trajectory's frames, io/diskFrameStore.js)
// keeps one access handle open between messages, as opening one is the slow
// part and the handle locks the file for this worker:
//   writeAt  { at, bytes } -> result: bytes written at that offset
//   readAt   { at, length } -> result: ArrayBuffer of that range (transferred)
//   close    -> result: true; closes the open handle (remove closes it too)
// Messages out: { id, ok: true, result } or { id, ok: false, error: { name, message } }.

'use strict';

/** @type {Promise<FileSystemDirectoryHandle> | null} */
let rootPromise = null;
const root = () => (rootPromise ||= navigator.storage.getDirectory());

function split(path) {
  const parts = String(path).split('/').filter(Boolean);
  if (parts.length < 1 || parts.length > 2 || parts.some((p) => p === '.' || p === '..')) {
    throw new TypeError(`bad path: ${path}`);
  }
  return parts.length === 2 ? { dir: parts[0], name: parts[1] } : { dir: null, name: parts[0] };
}

async function directory(dir, create) {
  const top = await root();
  return dir ? top.getDirectoryHandle(dir, { create }) : top;
}

const isMissing = (error) => error && (error.name === 'NotFoundError' || error.name === 'TypeMismatchError');

async function write(path, bytes) {
  const { dir, name } = split(path);
  const handle = await (await directory(dir, true)).getFileHandle(name, { create: true });
  const access = await handle.createSyncAccessHandle();
  try {
    const view = new Uint8Array(bytes);
    access.truncate(0);
    let at = 0;
    while (at < view.length) {
      const written = access.write(view.subarray(at), { at });
      if (!(written > 0)) throw new Error('write made no progress');
      at += written;
    }
    access.flush();
    return at;
  } finally {
    access.close();
  }
}

/** @type {Map<string, Promise<any>>} path -> open FileSystemSyncAccessHandle */
const openHandles = new Map();

function openHandle(path) {
  let handle = openHandles.get(path);
  if (!handle) {
    handle = (async () => {
      const { dir, name } = split(path);
      const file = await (await directory(dir, true)).getFileHandle(name, { create: true });
      return file.createSyncAccessHandle();
    })();
    openHandles.set(path, handle);
    handle.catch(() => openHandles.delete(path));
  }
  return handle;
}

async function closeHandle(path) {
  const handle = openHandles.get(path);
  if (!handle) return true;
  openHandles.delete(path);
  try { (await handle).close(); } catch { /* already closed */ }
  return true;
}

async function writeAt(path, at, bytes) {
  const access = await openHandle(path);
  const view = new Uint8Array(bytes);
  let done = 0;
  while (done < view.length) {
    const written = access.write(view.subarray(done), { at: at + done });
    if (!(written > 0)) throw new Error('write made no progress');
    done += written;
  }
  return done;
}

async function readAt(path, at, length) {
  const access = await openHandle(path);
  const out = new Uint8Array(length);
  let done = 0;
  while (done < length) {
    const got = access.read(out.subarray(done), { at: at + done });
    if (!(got > 0)) throw new Error(`read past the end of ${path}`);
    done += got;
  }
  return out.buffer;
}

async function read(path) {
  const { dir, name } = split(path);
  try {
    const handle = await (await directory(dir, false)).getFileHandle(name);
    return await (await handle.getFile()).arrayBuffer();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function remove(path) {
  await closeHandle(path);
  const { dir, name } = split(path);
  try {
    await (await directory(dir, false)).removeEntry(name);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  return true;
}

async function list(dir) {
  let handle;
  try {
    handle = await directory(dir, false);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const out = [];
  for await (const [name, entry] of /** @type {any} */ (handle).entries()) {
    if (entry.kind !== 'file') continue;
    // A file another tab is writing right now cannot be opened (its size is unknown then).
    let size = -1;
    try { size = (await entry.getFile()).size; } catch { /* being written */ }
    out.push({ name, size });
  }
  return out;
}

async function clear(dir) {
  for (const path of [...openHandles.keys()]) {
    if (path.startsWith(`${dir}/`)) await closeHandle(path);
  }
  try {
    await (await root()).removeEntry(dir, { recursive: true });
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  return true;
}

self.onmessage = async (event) => {
  const { id, op, path, bytes, at, length } = event.data || {};
  try {
    let result = null;
    const transfer = [];
    if (op === 'write') result = await write(path, bytes);
    else if (op === 'read') {
      result = await read(path);
      if (result) transfer.push(result);
    } else if (op === 'remove') result = await remove(path);
    else if (op === 'list') result = await list(path);
    else if (op === 'clear') result = await clear(path);
    else if (op === 'writeAt') result = await writeAt(path, at, bytes);
    else if (op === 'readAt') {
      result = await readAt(path, at, length);
      transfer.push(result);
    } else if (op === 'close') result = await closeHandle(path);
    else throw new TypeError(`unknown op: ${op}`);
    self.postMessage({ id, ok: true, result }, transfer);
  } catch (error) {
    self.postMessage({ id, ok: false, error: { name: error?.name || 'Error', message: error?.message || String(error) } });
  }
};
