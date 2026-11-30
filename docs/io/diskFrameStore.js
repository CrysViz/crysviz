// A trajectory frame source whose frames live in a file in the browser's
// private file storage (io/opfsStore.js) instead of memory: an MD run or a
// relaxation whose frames would not fit the trajectory memory limit
// (ui/TrajectoryMemoryLimit.js planRunMemory, "Keep the frames on disk").
//
// It is a TrajectoryFrameStore look-alike (model/TrajectoryContainer.js takes
// any object with its accessor surface). What stays in memory per frame is
// the small part — the cell, energy, stress, source, element list (shared),
// and where the frame sits in the file, a few hundred bytes — plus a cache of
// recently read frames (CACHE_BYTES). Positions, forces and spins are in the
// file: per frame, n·3 doubles each, written once when the frame is appended
// and read back when it is shown. getFramePhysics answers at once for a
// cached frame or one still being written, and with a Promise otherwise (the
// container passes that on; its callers expect it).
//
// The file: runs/<id>.frames. Each open store holds a Web Lock named after
// it, so the clean-up of files nothing uses (collectRunFiles) never removes a
// file another tab is still filling. A kept trajectory (ui/KeepStructures.js)
// stores describe() in its session instead of the frames, and comes back
// through DiskFrameStore.restore, reading frames from the same file.

import { LruByteCache } from '../model/LruByteCache.js';
import { maxDisplacement, MOTION_MAX_STEP } from '../model/TrajectoryContainer.js';
import { opfsWriteAt, opfsReadAt, opfsCloseFile, opfsRemove, opfsList } from './opfsStore.js';

export const RUNS_DIR = 'runs';
const CACHE_BYTES = 256 * 2 ** 20;
const LOCK_PREFIX = 'crysviz-run:';

/** @typedef {import('../model/TrajectoryFrameStore.js').FramePhysics} FramePhysics */

/**
 * @typedef {{
 *   e: number,            // index into the elements table
 *   lattice: number[][],
 *   energy: number | null,
 *   stress: number[][] | null,
 *   dataSource?: string,
 *   saxis: number[],
 *   at: number, length: number,
 *   forces: boolean, spins: boolean,
 * }} FrameMeta
 */

/** @type {Set<DiskFrameStore>} the stores open in this page */
const openStores = new Set();

function newId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Hold the lock that marks a run file as in use in this tab, for as long as `release` is not called. */
function holdFileLock(name) {
  const locks = /** @type {any} */ (navigator).locks;
  if (!locks?.request) return () => {};
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise((resolve) => { release = () => resolve(undefined); });
  locks.request(LOCK_PREFIX + name, () => held).catch(() => {});
  return release;
}

export class DiskFrameStore {
  /**
   * @param {{ file?: string, elementsTable?: string[][], meta?: FrameMeta[], bytes?: number,
   *   motion?: {kind: 'trajectory' | 'dataset', maxStep: number} }} [init]
   *   file: the run file's name in RUNS_DIR (a new one when absent)
   */
  constructor({ file = `${newId()}.frames`, elementsTable = [], meta = [], bytes = 0, motion = null } = {}) {
    this.file = file;
    this.path = `${RUNS_DIR}/${file}`;
    /** @type {string[][]} distinct element lists, shared by the frames */
    this.elementsTable = elementsTable;
    /** @type {FrameMeta[]} */
    this.meta = meta;
    /** bytes written to the file so far (the next frame goes here) */
    this.bytes = bytes;
    this.cache = new LruByteCache({ budgetBytes: CACHE_BYTES });
    /** @type {Map<number, FramePhysics>} appended frames not yet written */
    this.pending = new Map();
    /** @type {Map<number, Promise<FramePhysics>>} reads under way */
    this.reads = new Map();
    /** @type {{kind: 'trajectory' | 'dataset', maxStep: number}} */
    this.motion = motion ?? { kind: 'trajectory', maxStep: 0 };
    /** @type {FramePhysics | null} the last appended frame (motion between appends) */
    this.last = null;
    /** @type {Error | null} the first write that failed (its frames stay in memory) */
    this.writeError = null;
    this.writes = Promise.resolve();
    /** dispose() has begun: no more frames are taken */
    this.closing = false;
    /** dispose() is done: the frames are gone from memory, the file is closed or removed */
    this.closed = false;
    this.releaseLock = holdFileLock(this.file);
    openStores.add(this);
  }

  /**
   * A store over a file written earlier (a kept trajectory): describe()'s
   * output. Throws on anything that does not add up (a session is outside
   * input).
   */
  static restore(described) {
    const d = described && typeof described === 'object' ? described : {};
    if (typeof d.file !== 'string' || !/^[0-9a-f]{16}\.frames$/.test(d.file)) throw new Error('bad trajectory file name');
    const table = Array.isArray(d.elementsTable) ? d.elementsTable : [];
    if (!table.every((list) => Array.isArray(list) && list.length > 0 && list.every((e) => typeof e === 'string'))) {
      throw new Error('bad element table');
    }
    const n = Number.isInteger(d.frames) && d.frames >= 0 ? d.frames : -1;
    const column = (name) => {
      if (!Array.isArray(d[name]) || d[name].length !== n) throw new Error(`bad ${name} column`);
      return d[name];
    };
    /** Values that change rarely: [[from frame, value], ...] in frame order. */
    const changes = (name, check) => {
      const list = Array.isArray(d[name]) ? d[name] : [];
      let previous = -1;
      for (const entry of list) {
        if (!Array.isArray(entry) || !Number.isInteger(entry[0]) || entry[0] <= previous || entry[0] >= n || !check(entry[1])) {
          throw new Error(`bad ${name} list`);
        }
        previous = entry[0];
      }
      if (n > 0 && list[0]?.[0] !== 0 && name !== 'source') throw new Error(`bad ${name} list`);
      return list;
    };
    const finite3x3 = (m) => Array.isArray(m) && m.length === 3
      && m.every((row) => Array.isArray(row) && row.length === 3 && row.every(Number.isFinite));
    const es = column('e');
    const flags = column('flags');
    const energies = column('energy');
    const stresses = column('stress');
    const lattices = changes('lattice', finite3x3);
    const saxes = changes('saxis', (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite));
    const sources = changes('source', (v) => v === null || (typeof v === 'string' && v.length <= 80));
    /** @type {FrameMeta[]} */
    const meta = [];
    let at = 0;
    let li = 0, si = 0, di = 0;
    let lattice = null, saxis = [0, 0, 1], source = null;
    for (let i = 0; i < n; i++) {
      while (li < lattices.length && lattices[li][0] === i) lattice = lattices[li++][1];
      while (si < saxes.length && saxes[si][0] === i) saxis = saxes[si++][1];
      while (di < sources.length && sources[di][0] === i) source = sources[di++][1];
      const atoms = table[es[i]]?.length;
      const stress = stresses[i];
      if (!(atoms > 0) || !Number.isInteger(flags[i]) || flags[i] < 0 || flags[i] > 3
        || !(energies[i] === null || Number.isFinite(energies[i]))
        || !(stress === null || (Array.isArray(stress) && stress.length === 9 && stress.every(Number.isFinite)))) {
        throw new Error('bad frame record');
      }
      const forces = (flags[i] & 1) !== 0;
      const spins = (flags[i] & 2) !== 0;
      const length = atoms * 24 * (1 + (forces ? 1 : 0) + (spins ? 2 : 0));
      meta.push({
        e: es[i],
        lattice,
        energy: energies[i],
        stress: stress ? [stress.slice(0, 3), stress.slice(3, 6), stress.slice(6, 9)] : null,
        ...(source ? { dataSource: source } : {}),
        saxis,
        at,
        length,
        forces,
        spins,
      });
      at += length;
    }
    const motion = d.motion?.kind === 'dataset' || d.motion?.kind === 'trajectory'
      ? { kind: d.motion.kind, maxStep: Number(d.motion.maxStep) || 0 } : null;
    return new DiskFrameStore({ file: d.file, elementsTable: table, meta, bytes: at, motion });
  }

  /**
   * What restore needs, as plain data for a session: per frame its element
   * list (an index into the table), whether it has forces / spins, its
   * energy and stress; the cell, spin axis and source only where they change
   * (an NVT run has one cell). Where each frame sits in the file follows.
   */
  describe() {
    const changes = (/** @type {(m: FrameMeta) => any} */ get) => {
      const out = [];
      let last = undefined;
      this.meta.forEach((m, i) => {
        const value = get(m);
        const key = JSON.stringify(value);
        if (key !== last) { out.push([i, value]); last = key; }
      });
      return out;
    };
    return {
      file: this.file,
      motion: this.motion,
      elementsTable: this.elementsTable,
      frames: this.meta.length,
      e: this.meta.map((m) => m.e),
      flags: this.meta.map((m) => (m.forces ? 1 : 0) | (m.spins ? 2 : 0)),
      energy: this.meta.map((m) => m.energy),
      stress: this.meta.map((m) => (m.stress ? m.stress.flat() : null)),
      lattice: changes((m) => m.lattice),
      saxis: changes((m) => m.saxis),
      source: changes((m) => m.dataSource ?? null),
    };
  }

  get frameCount() {
    return this.meta.length;
  }

  /** @param {string[]} elements */
  _elementsIndex(elements) {
    const last = this.elementsTable.length - 1;
    const same = (list) => list === elements || (list.length === elements.length && list.every((e, i) => e === elements[i]));
    if (last >= 0 && same(this.elementsTable[last])) return last;
    const found = this.elementsTable.findIndex(same);
    if (found >= 0) return found;
    this.elementsTable.push(elements);
    return this.elementsTable.length - 1;
  }

  /** @param {FrameMeta} m @param {ArrayBuffer} buffer @returns {FramePhysics} */
  _decode(m, buffer) {
    const elements = this.elementsTable[m.e];
    const n3 = elements.length * 3;
    const all = new Float64Array(buffer);
    let at = 0;
    const take = () => { const part = all.subarray(at, at + n3); at += n3; return part; };
    const positions = take();
    const forces = m.forces ? take() : null;
    const spinVectors = m.spins ? take() : null;
    const spinRaw = m.spins ? take() : null;
    return {
      elements,
      spinFrame: { fileSaxis: [...m.saxis] },
      lattice: m.lattice.map((row) => [...row]),
      positions, forces, spinVectors, spinRaw,
      energy: m.energy,
      stress: m.stress ? m.stress.map((row) => [...row]) : null,
      ...(m.dataSource ? { dataSource: m.dataSource } : {}),
    };
  }

  /**
   * @param {number} i
   * @returns {FramePhysics | Promise<FramePhysics>}
   */
  getFramePhysics(i) {
    const m = this.meta[i];
    if (!m) throw new Error(`DiskFrameStore: frame ${i} out of range 0..${this.frameCount - 1}`);
    // Its row was deleted: the frames are gone. Said here, at once — a read
    // went to the worker instead, which opened the removed file anew (an
    // empty file left behind) and failed with a rejection nobody handled.
    if (this.closed) throw new Error('DiskFrameStore: the trajectory was deleted, its frames file is closed');
    const pending = this.pending.get(i);
    if (pending) return pending;
    const cached = this.cache.get(String(i));
    if (cached) return cached;
    let read = this.reads.get(i);
    if (!read) {
      read = opfsReadAt(this.path, m.at, m.length).then((buffer) => {
        const ph = this._decode(m, buffer);
        this.cache.set(String(i), ph, m.length);
        return ph;
      }).finally(() => this.reads.delete(i));
      this.reads.set(i, read);
    }
    return read;
  }

  /** @param {FramePhysics} ph */
  append(ph) {
    // A run still filling a trajectory whose row was deleted: nothing to keep.
    if (this.closing || this.closed) return;
    const i = this.meta.length;
    const n3 = ph.elements.length * 3;
    const forces = !!ph.forces;
    const spins = !!ph.spinRaw && !!ph.spinVectors;
    const doubles = n3 * (1 + (forces ? 1 : 0) + (spins ? 2 : 0));
    const data = new Float64Array(doubles);
    let at = 0;
    const put = (/** @type {ArrayLike<number>} */ part) => { data.set(part, at); at += n3; };
    put(ph.positions);
    if (forces) put(ph.forces);
    if (spins) { put(ph.spinVectors); put(ph.spinRaw); }
    /** @type {FrameMeta} */
    const m = {
      e: this._elementsIndex(ph.elements),
      lattice: ph.lattice.map((row) => [...row]),
      energy: Number.isFinite(ph.energy) ? ph.energy : null,
      stress: ph.stress ? ph.stress.map((row) => [...row]) : null,
      ...(ph.dataSource ? { dataSource: ph.dataSource } : {}),
      saxis: [...(ph.spinFrame?.fileSaxis ?? [0, 0, 1])],
      at: this.bytes,
      length: data.byteLength,
      forces,
      spins,
    };
    this.meta.push(m);
    this.bytes += data.byteLength;
    // Frames of one composition share one elements array, as in the RAM store.
    ph.elements = this.elementsTable[m.e];
    this.pending.set(i, ph);
    // Motion between appended frames, so playback can take the fast path
    // without reading every frame back (TrajectoryContainer.motionProfile).
    if (this.last && this.motion.kind === 'trajectory') {
      if (this.last.elements !== ph.elements) this.motion = { kind: 'dataset', maxStep: Infinity };
      else {
        const step = maxDisplacement(this.last, ph);
        this.motion = step > MOTION_MAX_STEP ? { kind: 'dataset', maxStep: step } : { kind: 'trajectory', maxStep: Math.max(this.motion.maxStep, step) };
      }
    }
    this.last = ph;
    const offset = m.at;
    this.writes = this.writes.then(async () => {
      if (this.writeError || this.closed) return;
      try {
        await opfsWriteAt(this.path, offset, data.buffer);
        this.pending.delete(i);
        this.cache.set(String(i), ph, m.length);
      } catch (error) {
        // The frames stay in memory (pending) and the trajectory stays whole.
        this.writeError = error;
        console.warn('[runs] writing a trajectory frame failed; keeping the rest in memory:', error);
      }
    });
  }

  /** Resolves once every appended frame is in the file. */
  flush() {
    return this.writes;
  }

  /** Per-frame energies for plots; NaN where there is none. */
  energySeries() {
    return this.meta.map((m) => (Number.isFinite(m.energy) ? /** @type {number} */ (m.energy) : NaN));
  }

  get hasSpins() {
    return this.meta.some((m) => m.spins);
  }

  get hasForces() {
    return this.meta.some((m) => m.forces);
  }

  /** How the frames move, known from the appends (see TrajectoryContainer.motionProfile). */
  motionHint() {
    return this.motion;
  }

  /** Bytes the frames take in the file. */
  get fileBytes() {
    return this.bytes;
  }

  /**
   * Stop using the file: closes it, lets other tabs' clean-up see it as
   * unused, and removes it unless `keep` (a kept trajectory names it).
   * @param {{ keep?: boolean }} [opts]
   */
  async dispose({ keep = false } = {}) {
    if (this.closing || this.closed) return;
    // Frames a still running run appends from now on are not taken: their
    // writes would be skipped below, leaving frames that read past the end.
    this.closing = true;
    await this.flush();
    this.closed = true;
    openStores.delete(this);
    this.cache.clear();
    this.pending.clear();
    try {
      if (keep) await opfsCloseFile(this.path);
      else await opfsRemove(this.path);
    } catch (error) {
      console.warn('[runs] closing a trajectory file failed:', error);
    }
    this.releaseLock();
  }
}

/** Is `value` a store of this kind? */
export function isDiskFrameStore(value) {
  return value instanceof DiskFrameStore;
}

/** The stores open in this page. */
export function openDiskStores() {
  return [...openStores];
}

/**
 * Remove the run files nothing uses: not open in this page or another tab
 * (their lock is free) and not in `keep` (names a kept trajectory stores).
 * @param {Set<string>} [keep] file names to leave
 */
export async function collectRunFiles(keep = new Set()) {
  let files = [];
  try { files = await opfsList(RUNS_DIR); } catch { return; }
  const mine = new Set([...openStores].map((s) => s.file));
  const locks = /** @type {any} */ (navigator).locks;
  for (const { name } of files) {
    if (mine.has(name) || keep.has(name)) continue;
    let free = true;
    if (locks?.request) {
      free = await locks.request(LOCK_PREFIX + name, { ifAvailable: true }, (/** @type {any} */ lock) => !!lock).catch(() => false);
    }
    if (free) await opfsRemove(`${RUNS_DIR}/${name}`).catch(() => {});
  }
}
