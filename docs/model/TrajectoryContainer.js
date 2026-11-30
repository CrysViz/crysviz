/**
 * A StructureContainer that renders a whole trajectory through ONE Structure.
 *
 * Frame physics lives compactly in a TrajectoryFrameStore (flat typed arrays,
 * ~76 MB for a 110 MB / 1790-frame MD OUTCAR where eager per-frame Structures
 * measured ~1.8 GB). Exactly one live Structure exists for rendering; showing
 * another frame PARKS the current one — its user deviations are extracted
 * into a sparse per-frame style record (model/materializeFrame.js) — then
 * writes the new frame's physics into the same objects and re-applies that
 * frame's stored record. Per-frame styling therefore survives with no frame
 * kept resident and no frame-to-frame comparison anywhere; an untouched
 * frame stores nothing at all.
 *
 * `structures` is kept as a SPARSE array of frameCount slots whose single
 * occupied slot is the live Structure at its current step. That invariant is
 * what keeps the rest of the app working unaudited: length-only consumers
 * (slider maxima, `available()` predicates) and identity consumers
 * (`structures.includes(...)` for structure->container lookups) read correct
 * values for free, while the sites that index or iterate frames go through
 * the frame seam on StructureContainer.
 *
 * The frame source is duck-typed: any object exposing the
 * TrajectoryFrameStore accessor surface works. A source whose
 * getFramePhysics returns a Promise (frames read from the file on disk)
 * makes frameAt and friends return Promises too — the callers tolerate that.
 */

import { StructureContainer } from './StructureContainer.js';
import { TrajectoryFrameStore } from './TrajectoryFrameStore.js';
import { pressureGPa } from './Stress.js';
import { siteSpeciesRecord } from './siteSpecies.js';
import { general } from '../state/store.js';
import {
  materializeFrame, deferFramePhysics, hasPendingFramePhysics, peekAtoms, extractFrameStyles, applyFrameStyles,
  extractSharedStyles, applySharedStyles, mergeSharedStyles,
} from './materializeFrame.js';

/** @typedef {import('./Structure.js').Structure} Structure */
/** @typedef {import('./TrajectoryFrameStore.js').FramePhysics} FramePhysics */
/** @typedef {import('./materializeFrame.js').FrameStyleRecord} FrameStyleRecord */
/** @typedef {import('./materializeFrame.js').SharedStyleRecord} SharedStyleRecord */

/**
 * Duck-typed asynchrony test with narrowing: a frame source backed by the
 * file on disk returns Promises where the RAM store returns values.
 * @param {any} value
 * @returns {value is Promise<any>}
 */
function isPending(value) {
  return !!value && typeof value.then === 'function';
}

/**
 * Same composition? Reference-first (frames of one file intern their
 * elements array), content fallback (frames from different sources).
 * @param {string[] | null} a @param {string[]} b
 */
function sameElements(a, b) {
  if (a === b) return true;
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Largest per-atom displacement between consecutive frames (Å) that still
 * counts as ONE system in motion. MD/relax steps move atoms by hundredths of
 * an Ångström; unrelated structures packed into one file (AIRSS candidates, a
 * combined dataset) jump by bond lengths. Only motion may take the render
 * fast path, which keeps the periodic-image set and bond pairs frozen between
 * full rebuilds.
 */
export const MOTION_MAX_STEP = 1.0;

/**
 * Largest minimum-image displacement of any atom from frame `a` to frame `b`
 * (same composition), in Å, measured in `b`'s cell.
 * @param {FramePhysics} a @param {FramePhysics} b
 */
export function maxDisplacement(a, b) {
  const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = b.lattice;
  const pa = a.positions, pb = b.positions;
  let maxSq = 0;
  for (let i = 0; i < pb.length; i += 3) {
    // Fractional delta wrapped into [-0.5, 0.5]: an atom leaving through one
    // face and re-entering at the other is motion, not a jump.
    let d0 = pb[i] - pa[i]; d0 -= Math.round(d0);
    let d1 = pb[i + 1] - pa[i + 1]; d1 -= Math.round(d1);
    let d2 = pb[i + 2] - pa[i + 2]; d2 -= Math.round(d2);
    const x = d0 * ax + d1 * bx + d2 * cx;
    const y = d0 * ay + d1 * by + d2 * cy;
    const z = d0 * az + d1 * bz + d2 * cz;
    const sq = x * x + y * y + z * z;
    if (sq > maxSq) maxSq = sq;
  }
  return Math.sqrt(maxSq);
}

export class TrajectoryContainer extends StructureContainer {
  /**
   * @param {{fileName?: string,
   *          store: import('./TrajectoryFrameStore.js').TrajectoryFrameStore}} init
   */
  constructor({ fileName = null, store }) {
    super({ fileName, structures: [] });
    this.store = store;
    /** Sparse: one occupied slot — the live Structure at its current step. */
    this.structures = new Array(store.frameCount);
    /** @type {Structure | null} the one Structure used for rendering */
    this._live = null;
    this._liveStep = -1;
    /** @type {string[] | null} composition the live Structure was built for */
    this._liveElements = null;
    /** @type {Map<number, FrameStyleRecord>} step -> that frame's deviations */
    this._frameStyles = new Map();
    /**
     * The styles that apply to EVERY frame (category styles, element
     * materials, polyhedra settings: materializeFrame.SHARED_STYLE_DICTS),
     * null while all are at default. The live Structure keeps them from
     * frame to frame; this record follows it (_syncShared) and is what a
     * freshly built frame gets. Never counts as a per-frame style
     * (hasFrameStyles), so it never holds playback off the fast path.
     * @type {SharedStyleRecord | null}
     */
    this._sharedStyles = null;
    /**
     * Does the live Structure possibly carry a style deviation that a frame
     * switch must clear? False only right after a pristine (null-record) style
     * pass; set by a non-null record, a parked user edit, or a park that could
     * not run. Lets _showFrame skip the O(N) applyFrameStyles reset between two
     * unstyled frames — the common playback case.
     */
    this._liveStyled = false;
    /** Frame-switch counters for the Debug window (debug/memoryAccounting.js).
     *  `styled` counts switches that ran the O(N) style reset (stays 0 across
     *  a run of unstyled frames — the skip is working). */
    this.debugStats = { shown: 0, reused: 0, rebuilt: 0, detached: 0, pristine: 0, styled: 0 };
    /**
     * How the Trajectory player renders playback frames: 'auto' takes the
     * render fast path when motionProfile() says 'trajectory'; 'full' forces
     * the exact rebuild on every frame.
     * @type {'auto' | 'full'}
     */
    this.playbackMode = 'auto';
    /** @type {{kind: 'trajectory' | 'dataset', maxStep: number, frames: number} | null} */
    this._motionProfile = null;
  }

  /**
   * Keep only these frames (ascending steps) of a freshly parsed trajectory
   * that is not shown yet — the memory limit's "every n-th frame" / "first
   * frames" (io/trajectoryLoadPlan.js). Their per-frame records and plot
   * values move with them; the dropped frames' memory is released.
   * @param {number[]} steps
   */
  keepFrames(steps) {
    // The trajectory-wide styles outlive the live Structure dropped below.
    this._syncShared();
    const styles = new Map();
    steps.forEach((step, i) => {
      const rec = this._frameStyles.get(step);
      if (rec) styles.set(i, rec);
    });
    this.store.frames = steps.map((step) => this.store.frames[step]);
    this._frameStyles = styles;
    if (this.plotSeries) {
      for (const key of Object.keys(this.plotSeries)) {
        const series = this.plotSeries[key];
        if (Array.isArray(series)) this.plotSeries[key] = steps.map((step) => series[step]);
      }
    }
    this.structures = new Array(this.store.frameCount);
    this._live = null;
    this._liveStep = -1;
    this._liveElements = null;
    this._liveStyled = false;
    this._motionProfile = null;
  }

  /**
   * Build a store-backed trajectory from ready Structures (a parsed
   * multi-frame file, combined/copied rows, a finished run): each frame's
   * physics is packed and its user deviations from defaults become that
   * frame's sparse record; the Structures themselves are then droppable.
   * Frames may differ in composition — equal consecutive compositions share
   * one interned elements array.
   * @param {string} fileName
   * @param {Structure[]} structures
   * @returns {TrajectoryContainer}
   */
  static fromStructures(fileName, structures) {
    /** @type {Map<string, string[]>} one interned array per distinct composition */
    const interned = new Map();
    const frames = [];
    const records = new Map();
    /** @type {SharedStyleRecord | null} */
    let sharedStyles = null;
    structures.forEach((structure, i) => {
      const ph = TrajectoryFrameStore.packStructure(structure);
      const key = ph.elements.join('\0');
      const shared = interned.get(key);
      if (shared) ph.elements = shared;
      else interned.set(key, ph.elements);
      frames.push(ph);
      const rec = extractFrameStyles(structure, ph);
      if (rec) records.set(i, rec);
      // Frames that each carry their own category styles (combined rows):
      // the first frame to carry a given one sets it for the trajectory.
      sharedStyles = mergeSharedStyles(sharedStyles, extractSharedStyles(structure));
    });
    const container = new TrajectoryContainer({
      fileName, store: new TrajectoryFrameStore({ frames }),
    });
    container._frameStyles = records;
    container._sharedStyles = sharedStyles;
    return container;
  }

  /**
   * A trajectory over a given frame source (io/diskFrameStore.js: frames in
   * a file), with `structures` appended to it first (a run's seed frame).
   * @param {string} fileName
   * @param {any} store
   * @param {Structure[]} [structures]
   * @returns {TrajectoryContainer}
   */
  static onStore(fileName, store, structures = []) {
    const container = new TrajectoryContainer({ fileName, store });
    for (const structure of structures) container.appendFrame(structure);
    return container;
  }

  /**
   * Move every frame into another source (a run continued onto disk:
   * io/diskFrameStore.js), keeping the per-frame records. The live frame is
   * left as it is; it shows the same physics from the new source.
   * @param {any} store an empty frame source
   */
  moveFramesTo(store) {
    for (let i = 0; i < this.frameCount; i++) {
      const ph = this.store.getFramePhysics(i);
      if (isPending(ph)) throw new Error('moveFramesTo: frames must be in memory');
      store.append({ ...ph });
    }
    this.store = store;
    this._motionProfile = null;
  }

  /**
   * A trajectory straight from frame physics (a .crysviz session's plain
   * frames, ui/ShareModule.js): no Structure is built per frame. Frames of
   * equal composition share one elements array. `velocities`: the MD
   * velocities of the frames that have them (the last one).
   * @param {string} fileName
   * @param {FramePhysics[]} frames
   * @param {Map<number, number[][]>} [velocities]
   * @returns {TrajectoryContainer}
   */
  static fromPhysics(fileName, frames, velocities = new Map()) {
    /** @type {Map<string, string[]>} */
    const interned = new Map();
    for (const ph of frames) {
      const key = ph.elements.join('\0');
      const shared = interned.get(key);
      if (shared) ph.elements = shared;
      else interned.set(key, ph.elements);
    }
    const container = new TrajectoryContainer({ fileName, store: new TrajectoryFrameStore({ frames }) });
    for (const [step, v] of velocities) {
      if (step >= 0 && step < frames.length) container._frameStyles.set(step, { attached: { velocities: v } });
    }
    return container;
  }

  /**
   * Append one frame — the live-run path (MD/relax steps, symmetrised
   * variants): pack the physics, keep only the deviations, drop the
   * Structure. The sparse `structures` array grows so every length-only
   * consumer (sliders, row counters) keeps reading the true frame count.
   * @param {Structure} structure
   * @returns {number} the new frame's index
   */
  appendFrame(structure) {
    // Frames kept in a file whose row was deleted (io/diskFrameStore.js
    // dispose): nothing more is kept, and reading the last frame back below
    // would fail.
    const disk = /** @type {any} */ (this.store);
    if (disk.closing || disk.closed) return this.frameCount - 1;
    const ph = TrajectoryFrameStore.packStructure(structure);
    const prev = this.frameCount ? this.store.getFramePhysics(this.frameCount - 1) : null;
    if (prev && sameElements(prev.elements, ph.elements)) ph.elements = prev.elements;
    this.store.append(ph);
    const step = this.frameCount - 1;
    const rec = extractFrameStyles(structure, ph);
    if (rec) this._frameStyles.set(step, rec);
    // A frame arriving from a run never resets what the trajectory already
    // has (a category hidden during the run stays hidden): it only fills
    // what is still at default.
    this._syncShared();
    const before = this._sharedStyles;
    this._sharedStyles = mergeSharedStyles(before, extractSharedStyles(structure));
    if (this._live && this._sharedStyles !== before) applySharedStyles(this._live, this._sharedStyles);
    this.structures.length = this.frameCount;
    return step;
  }

  get frameCount() {
    return this.store.frameCount;
  }

  /** Frame `step`'s MD velocities (the shown Structure's, or its record's), or null. @param {number} step */
  frameVelocities(step) {
    if (step === this._liveStep && this._live) return this._live.velocities ?? null;
    return /** @type {any} */ (this._frameStyles.get(step))?.attached?.velocities ?? null;
  }

  /** Give frame `step` MD velocities (a kept trajectory read back). @param {number} step @param {number[][]} velocities */
  setFrameVelocities(step, velocities) {
    const rec = /** @type {any} */ (this._frameStyles.get(step) ?? {});
    rec.attached = { ...(rec.attached ?? {}), velocities };
    this._frameStyles.set(step, rec);
    if (step === this._liveStep && this._live) this._live.velocities = velocities;
  }

  /**
   * Drop frame `step`'s MD velocities from its record. Only a trajectory's
   * last frame needs them (Continue MD goes on from there), and kept on every
   * frame they are about half of what an MD frame takes. Also off the shown
   * Structure when it shows that frame (Continue MD starts from the shown
   * tip, on a copy), or leaving the frame would park them back.
   * @param {number} step
   */
  dropFrameVelocities(step) {
    if (step === this._liveStep && this._live) this._live.velocities = null;
    const rec = /** @type {any} */ (this._frameStyles.get(step));
    if (!rec?.attached?.velocities) return;
    delete rec.attached.velocities;
    if (!Object.keys(rec.attached).length) delete rec.attached;
    if (!Object.keys(rec).length) this._frameStyles.delete(step);
  }

  /**
   * Is this one system in motion ('trajectory': fixed composition, no atom
   * moves more than MOTION_MAX_STEP between consecutive frames) or a set of
   * unrelated structures ('dataset')? Answered from the typed arrays without
   * materialising a frame, and cached until the frame count changes. A frame
   * source that cannot be read synchronously is classified 'dataset' — the
   * exact path is always correct. A growing trajectory (a live run appending
   * frames; the Debug sampler asks every tick) only scans the new frames.
   * @returns {{kind: 'trajectory' | 'dataset', maxStep: number, frames: number}}
   */
  motionProfile() {
    const frames = this.frameCount;
    // A source that knows how its frames move (io/diskFrameStore.js measures
    // it as frames are appended) answers without reading every frame back.
    const hint = /** @type {any} */ (this.store).motionHint?.();
    if (hint) {
      this._motionProfile = { kind: hint.kind, maxStep: hint.maxStep, frames };
      return this._motionProfile;
    }
    const cached = this._motionProfile;
    if (cached?.frames === frames) return cached;
    // Appending frames never turns a dataset back into motion.
    if (cached && cached.frames < frames && cached.kind === 'dataset') {
      this._motionProfile = { ...cached, frames };
      return this._motionProfile;
    }
    const extend = cached && cached.frames > 0 && cached.frames < frames && cached.kind === 'trajectory';
    let kind = /** @type {'trajectory' | 'dataset'} */ ('trajectory');
    let maxStep = extend ? cached.maxStep : 0;
    const from = extend ? cached.frames - 1 : 0;
    /** @type {FramePhysics | null} */
    let prev = null;
    for (let f = from; f < frames; f++) {
      const ph = this.store.getFramePhysics(f);
      if (isPending(ph)) { kind = 'dataset'; maxStep = NaN; break; }
      if (prev) {
        if (!sameElements(prev.elements, ph.elements)) { kind = 'dataset'; maxStep = Infinity; break; }
        maxStep = Math.max(maxStep, maxDisplacement(prev, ph));
      }
      prev = ph;
    }
    if (maxStep > MOTION_MAX_STEP) kind = 'dataset';
    this._motionProfile = { kind, maxStep, frames };
    return this._motionProfile;
  }

  /**
   * Does frame `step` carry a per-frame style record? A frame switch between
   * two unstyled frames changes physics only, which is what lets playback
   * move instances in place instead of rebuilding. The trajectory-wide
   * styles (_sharedStyles) are not per frame and never count here: the live
   * Structure keeps them across the switch.
   * @param {number} step
   */
  hasFrameStyles(step) {
    return this._frameStyles.has(step);
  }

  /**
   * The styles that apply to every frame, as the live Structure has them now
   * (null: all at default). By reference: callers must not mutate it.
   * @returns {SharedStyleRecord | null}
   */
  sharedStyles() {
    this._syncShared();
    return this._sharedStyles;
  }

  /**
   * Change the trajectory-wide styles once, with no walk over the frames:
   * on the live Structure when one is shown (its styles are the record),
   * else on the record itself. `fn` must touch only those fields.
   * @param {(holder: any) => void} fn
   */
  updateSharedStyles(fn) {
    if (this._live) {
      fn(this._live);
      this._syncShared();
      return;
    }
    /** @type {any} */
    const holder = {};
    applySharedStyles(holder, this._sharedStyles, { copy: true });
    fn(holder);
    this._sharedStyles = extractSharedStyles(holder);
  }

  /** Take the trajectory-wide styles from the live Structure (O(1)). */
  _syncShared() {
    if (this._live) this._sharedStyles = extractSharedStyles(this._live);
  }

  /**
   * Extract the live frame's deviations into its sparse record (or clear the
   * record if it has none). Called before the live Structure moves on and
   * before anything reads per-frame data of the shown frame from records.
   * @param {FramePhysics} ph the LIVE step's physics
   */
  _parkLive(ph) {
    if (!this._live || this._liveStep < 0) return;
    // The trajectory-wide styles need no per-atom read: always taken.
    this._syncShared();
    // Still deferred (see deferFramePhysics): nothing has read the shown
    // frame's atoms since it was switched to, so nothing can have edited them
    // — its record is what it was — and its objects still hold the previous
    // frame's positions, which extracting would mistake for position edits.
    if (hasPendingFramePhysics(this._live)) return;
    if (this._live.atoms.length !== ph.elements.length) {
      // A structural edit (atoms added/removed on the shown frame) has no
      // per-index representation against this frame's physics.
      console.warn('Trajectory: the structure was edited structurally (atom count '
        + 'changed); switching frames rebuilds it and the edit is dropped.');
      return;
    }
    const rec = extractFrameStyles(this._live, ph);
    if (rec) {
      this._frameStyles.set(this._liveStep, rec);
      // The live objects hold these deviations; the next switch must clear
      // them even when the incoming frame has no record of its own.
      this._liveStyled = true;
    } else {
      this._frameStyles.delete(this._liveStep);
    }
  }

  /**
   * @param {number} step
   * @param {FramePhysics} ph
   * @returns {Structure}
   */
  _showFrame(step, ph) {
    this.debugStats.shown += 1;
    this._syncShared();
    if (this._live && this._liveStep >= 0 && this._liveStep !== step) {
      const livePh = this.store.getFramePhysics(this._liveStep);
      // A sync source (the RAM store) always parks; an async source that
      // cannot provide the outgoing physics synchronously cannot detect
      // position edits at park time — style deviations still park fine.
      if (!isPending(livePh)) this._parkLive(/** @type {FramePhysics} */(livePh));
      // Unparked edits are invisible here: assume the live objects are styled.
      else this._liveStyled = true;
    }
    // The live Structure's objects can be reused only while the composition
    // is unchanged; a frame with different elements (heterogeneous
    // trajectory) rebuilds it — the normal path there, not an error.
    let rebuilt = false;
    if (this._live && sameElements(this._liveElements, ph.elements)
      && peekAtoms(this._live).length === ph.elements.length) {
      // Per-atom part applied on first read: a playback frame that the fast
      // path moves straight from ph.positions never builds them.
      deferFramePhysics(this._live, ph);
      this.debugStats.reused += 1;
    } else {
      this._live = materializeFrame(this.store, ph);
      // A new live Structure: it takes the trajectory-wide styles over (by
      // reference, as the one it replaces had them).
      applySharedStyles(this._live, this._sharedStyles);
      this.debugStats.rebuilt += 1;
      rebuilt = true;
    }
    this._liveElements = ph.elements;
    const rec = this._frameStyles.get(step) ?? null;
    // Atoms coloured by force hold a derived a.color that extractFrameStyles
    // deliberately does not record, so in that mode the reset is never
    // skipped (it is what returns a.color to the element default).
    const derivedColors = general.atomsColor === 'force';
    if (rec !== null || derivedColors || (!rebuilt && this._liveStyled)) {
      applyFrameStyles(this._live, rec);
      this.debugStats.styled += 1;
      this._liveStyled = rec !== null || derivedColors;
    } else {
      // Pristine already (a fresh materialisation, or reused objects that were
      // themselves unstyled): the per-atom/arrow reset would be a no-op. The
      // derived-state invalidation applyFrameStyles always does still applies.
      this._live.polyhedra = null;
    }
    this._installLazyAsLoaded(this._live, step);

    if (this._liveStep >= 0) delete this.structures[this._liveStep];
    this.structures[step] = this._live;
    this._liveStep = step;
    return this._live;
  }

  /**
   * `original`/`originalSpins` must reflect the SHOWN frame's as-loaded
   * state (every reset path reads them), but most frame switches never touch
   * them — so they are lazy: first access materialises a pristine copy of
   * this frame from the store (correct regardless of any edits made since
   * the switch) and caches its snapshots until the next switch.
   * @param {Structure} live @param {number} step
   */
  _installLazyAsLoaded(live, step) {
    const store = this.store;
    const stats = this.debugStats;
    for (const name of ['original', 'originalSpins']) {
      Object.defineProperty(live, name, {
        configurable: true,
        enumerable: true,
        get() {
          stats.pristine += 1;
          const pristine = materializeFrame(store,
            /** @type {FramePhysics} */(store.getFramePhysics(step)));
          Object.defineProperty(live, 'original', {
            value: pristine.original, configurable: true, enumerable: true, writable: true,
          });
          Object.defineProperty(live, 'originalSpins', {
            value: pristine.originalSpins, configurable: true, enumerable: true, writable: true,
          });
          return name === 'original' ? pristine.original : pristine.originalSpins;
        },
      });
    }
  }

  /**
   * @param {number} step
   * @returns {Structure | Promise<Structure> | undefined}
   */
  frameAt(step) {
    if (!(step >= 0 && step < this.frameCount)) return undefined;
    if (step === this._liveStep && this._live) return this._live;
    const physics = this.store.getFramePhysics(step);
    if (isPending(physics)) {
      return physics.then(ph => this._showFrame(step, ph));
    }
    return this._showFrame(step, physics);
  }

  /**
   * An independent Structure for overlay/comparison rendering or copying —
   * a fresh materialisation carrying that frame's stored styles, so what the
   * user styled on the frame is what gets overlaid/copied. Never the live
   * object, never retained here.
   * @param {number} step
   * @returns {Structure | Promise<Structure> | undefined}
   */
  frameAtDetached(step) {
    if (!(step >= 0 && step < this.frameCount)) return undefined;
    this.debugStats.detached += 1;
    if (step === this._liveStep && this._live) {
      // The live frame's record may be stale relative to on-screen edits.
      const livePh = this.store.getFramePhysics(step);
      if (!isPending(livePh)) this._parkLive(/** @type {FramePhysics} */(livePh));
    }
    this._syncShared();
    const physics = this.store.getFramePhysics(step);
    const build = (/** @type {FramePhysics} */ ph) => {
      const frame = materializeFrame(this.store, ph);
      // Copies: the detached frame leaves the trajectory (overlay, copied row).
      applySharedStyles(frame, this._sharedStyles, { copy: true });
      applyFrameStyles(frame, this._frameStyles.get(step) ?? null);
      return frame;
    };
    return isPending(physics) ? physics.then(build) : build(physics);
  }

  /**
   * Full Structures for [start, end) — clone/combine operations, each an
   * independent copy carrying its frame's stored styles.
   * @param {number} [start] @param {number} [end]
   * @returns {Structure[] | Promise<Structure[]>}
   */
  framesSlice(start = 0, end = this.frameCount) {
    const s = Math.max(0, start), e = Math.min(this.frameCount, end);
    const out = [];
    let async = false;
    for (let i = s; i < e; i++) {
      const frame = this.frameAtDetached(i);
      if (isPending(frame)) async = true;
      out.push(frame);
    }
    return async ? Promise.all(out) : /** @type {Structure[]} */ (out);
  }

  /**
   * Visit every frame as a mutable Structure — the propagation primitive
   * behind "apply/reset whole trajectory". Non-shown frames are reproduced
   * from their records, mutated by `fn`, and re-parked; only the deviations
   * `fn` actually created are kept. A change `fn` makes to the trajectory-wide
   * styles (SHARED_STYLE_DICTS, polyhedra settings) on any frame becomes the
   * trajectory's (and the live Structure's) — there is one of them.
   * @param {(frame: Structure, index: number) => void} fn
   * @param {{skip?: Structure}} [opts]
   * @returns {Promise<void> | void}
   */
  forEachFrameMaterialized(fn, opts = {}) {
    /** @type {Promise<void> | null} */
    let chain = null;
    this._syncShared();
    // Content key of the shared record, to notice a change `fn` makes to it
    // on a throwaway frame (whose dicts are copies). Small: category dicts.
    const sharedKey = (/** @type {SharedStyleRecord | null} */ r) => JSON.stringify(r);
    let sharedNow = sharedKey(this._sharedStyles);
    for (let step = 0; step < this.frameCount; step++) {
      const stepNow = step;
      const visit = (/** @type {FramePhysics} */ ph) => {
        if (stepNow === this._liveStep && this._live) {
          if (this._live !== opts.skip) {
            fn(this._live, stepNow);
            this._syncShared();
            sharedNow = sharedKey(this._sharedStyles);
          }
          return;
        }
        const frame = materializeFrame(this.store, ph);
        applySharedStyles(frame, this._sharedStyles, { copy: true });
        applyFrameStyles(frame, this._frameStyles.get(stepNow) ?? null);
        fn(frame, stepNow);
        const rec = extractFrameStyles(frame, ph);
        if (rec) this._frameStyles.set(stepNow, rec);
        else this._frameStyles.delete(stepNow);
        const shared = extractSharedStyles(frame);
        const key = sharedKey(shared);
        if (key !== sharedNow) {
          this._sharedStyles = shared;
          sharedNow = key;
          if (this._live) applySharedStyles(this._live, shared);
        }
      };
      const physics = this.store.getFramePhysics(stepNow);
      if (isPending(physics)) {
        chain = (chain ?? Promise.resolve()).then(() => physics).then(visit);
      } else {
        visit(physics);
      }
    }
    if (chain) return chain.then(() => undefined);
  }

  frameIndexOf(structure) {
    return structure === this._live ? this._liveStep : -1;
  }

  ownsStructure(structure) {
    return structure === this._live;
  }

  energySeries() {
    return this.store.energySeries();
  }

  /**
   * Answered from the frame physics, never from the sparse `structures`
   * array: before the first frame is shown that array has no occupied slot,
   * so the base implementation would report a loaded trajectory as empty
   * (and the load path would reject the file as "no atoms found").
   */
  hasAtoms() {
    for (let i = 0; i < this.frameCount; i++) {
      const ph = this.store.getFramePhysics(i);
      // An async source (frames read from the file on disk) cannot be
      // inspected synchronously; it has frames, which is all this can say.
      if (isPending(ph)) return true;
      if (ph.elements.length > 0) return true;
    }
    return false;
  }

  hasSpins() {
    return this.store.hasSpins;
  }

  hasForces() {
    return this.store.hasForces;
  }

  /**
   * Per-frame {etotEv, meanForce, pressure} series straight from the typed
   * arrays — the store-backed answer to the Trajectory panel's "Compute step
   * stats", without building a single frame. Formulas match the panel's
   * eager path: mean per-atom |F|, and the pressure in GPa (model/Stress.js).
   * @returns {{etotEv: number[], meanForce: number[] | null, pressure: number[] | null}}
   */
  stepStatsSeries() {
    const fc = this.frameCount;
    const etotEv = this.store.energySeries();
    const meanForce = new Array(fc).fill(NaN);
    const pressure = new Array(fc).fill(NaN);
    let anyForce = false, anyStress = false;
    for (let f = 0; f < fc; f++) {
      const ph = this.store.getFramePhysics(f);
      if (isPending(ph)) continue;
      const n = ph.elements.length;
      if (ph.forces && n) {
        let sum = 0;
        for (let a = 0; a < n; a++) {
          sum += Math.hypot(ph.forces[a * 3], ph.forces[a * 3 + 1], ph.forces[a * 3 + 2]);
        }
        meanForce[f] = sum / n;
        anyForce = true;
      }
      if (ph.stress) {
        pressure[f] = pressureGPa(ph.stress);
        anyStress = true;
      }
    }
    return {
      etotEv,
      meanForce: anyForce ? meanForce : null,
      pressure: anyStress ? pressure : null,
    };
  }

  /**
   * What the user changed on this trajectory, for ui/KeepStructures.js to
   * tell when it must be stored again — without materialising frames, and
   * without moving when another frame is shown:
   *   digest: per frame with changes, their extent (how many atoms, arrows,
   *     style tables, ...), the shown frame's taken live (its record is only
   *     written when the frame is left);
   *   live: the shown frame's changes in full (velocities and other attached
   *     data left out), to catch an edit that keeps the extent, such as a new
   *     colour on an atom already coloured; `step` says which frame that is.
   * @returns {{ digest: string, live: string, step: number }}
   */
  editFingerprint() {
    const extent = (/** @type {any} */ rec) => (rec
      ? [rec.atoms?.size ?? 0, rec.spins?.size ?? 0, rec.forces?.size ?? 0,
        Object.keys(rec.dicts ?? {}).join(','), rec.lattice ? 'L' : '', rec.polyhedraSettings ? 'P' : '',
        rec.attached?.planes?.length ?? 0, rec.attached?.volumetricFields ? 'F' : ''].join(':')
      : '');
    /** @type {any} */
    let live = null;
    if (this._live && this._liveStep >= 0) {
      const ph = this.store.getFramePhysics(this._liveStep);
      if (!isPending(ph)) live = extractFrameStyles(this._live, /** @type {FramePhysics} */ (ph));
    }
    /** @type {[number, string][]} */
    const parts = [];
    for (const [step, rec] of this._frameStyles) {
      if (step === this._liveStep) continue;
      const e = extent(rec);
      if (e && e !== '0:0:0::::0:') parts.push([step, e]);
    }
    const liveExtent = extent(live);
    if (liveExtent && liveExtent !== '0:0:0::::0:') parts.push([this._liveStep, liveExtent]);
    parts.sort((a, b) => a[0] - b[0]);
    const liveText = live
      ? JSON.stringify({ ...live, attached: undefined },
        (_key, value) => (value instanceof Map ? [...value.entries()] : value))
      : '';
    // The trajectory-wide styles (category colours, materials, polyhedra
    // settings) are not per frame: their state, in full, is part of it.
    const shared = JSON.stringify(this.sharedStyles() ?? null);
    return { digest: `${parts.map(([step, e]) => `${step}=${e}`).join(';')}|shared=${shared}`, live: liveText, step: this._liveStep };
  }

  /**
   * Serialisation reads physics straight from the store; a frame's stored
   * position/lattice edits (and the live frame's current state, parked
   * first) take precedence so a user's edits serialise faithfully.
   */
  framePhysicsList() {
    if (this._live && this._liveStep >= 0) {
      const livePh = this.store.getFramePhysics(this._liveStep);
      if (!isPending(livePh)) this._parkLive(/** @type {FramePhysics} */(livePh));
    }
    const out = [];
    for (let i = 0; i < this.frameCount; i++) {
      const ph = this.store.getFramePhysics(i);
      if (isPending(ph)) {
        return this._framePhysicsListAsync(out, i);
      }
      out.push(this._physicsEntry(i, ph));
    }
    return out;
  }

  /** @param {Array<object>} head entries built so far @param {number} from */
  async _framePhysicsListAsync(head, from) {
    const out = head;
    for (let i = from; i < this.frameCount; i++) {
      out.push(this._physicsEntry(i, await this.store.getFramePhysics(i)));
    }
    return out;
  }

  /** @param {number} step @param {FramePhysics} ph */
  _physicsEntry(step, ph) {
    const n = ph.elements.length;
    const rec = this._frameStyles.get(step);
    const positions = [];
    for (let a = 0; a < n; a++) {
      const override = /** @type {any} */ (rec?.atoms?.get(a))?.position;
      positions.push(override
        ? [...override]
        : [ph.positions[a * 3], ph.positions[a * 3 + 1], ph.positions[a * 3 + 2]]);
    }
    const arrows = (/** @type {Float64Array | null} */ flat,
      /** @type {Map<number, any> | undefined} */ m,
      /** @type {boolean} */ isSpin) => {
      if (!flat) return null;
      const list = [];
      for (let a = 0; a < n; a++) {
        const d = m?.get(a);
        list.push({
          vector: [flat[a * 3], flat[a * 3 + 1], flat[a * 3 + 2]],
          scaling: 1.0,
          userColor: d?.userColor ?? null,
          userMaterial: d?.userMaterial ?? null,
          hidden: d?.hidden ?? false,
          ...(isSpin ? {
            rawVector: [ph.spinRaw[a * 3], ph.spinRaw[a * 3 + 1], ph.spinRaw[a * 3 + 2]],
          } : {}),
        });
      }
      return list;
    };
    return {
      elements: [...ph.elements],
      lattice: (rec?.lattice ?? ph.lattice).map(r => [...r]),
      positions,
      forces: arrows(ph.forces, rec?.forces, false),
      spins: ph.spinRaw ? arrows(ph.spinVectors, rec?.spins, true) : null,
      // A frame's mixed sites live in its style record (extractFrameStyles
      // keeps the species of every non-plain site).
      species: siteSpeciesRecord(Array.from({ length: n },
        (_, a) => /** @type {any} */ (rec?.atoms?.get(a))?.species ?? null)),
      energy: Number.isFinite(ph.energy) ? ph.energy : null,
      stress: ph.stress ? ph.stress.map(r => [...r]) : null,
      dataSource: ph.dataSource ?? null,
      velocities: /** @type {any} */ (rec)?.attached?.velocities ?? null,
    };
  }
}
