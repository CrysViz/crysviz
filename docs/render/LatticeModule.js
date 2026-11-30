import * as THREE from '../external/three/three.module.js';

import {app, groups, fileBrowser, general} from '../state/store.js';
import {getLatticeVisSettings} from '../defaults/color_texture_defaults.js'
import {getElementRadius} from '../defaults/radii_defaults.js'
import {acquirePersistentMaterial} from './MaterialStyles.js'

import {disposeGroup} from '../ui/WindowAndSceneControls.js'
import {getBondCutoff} from './BondsFracUpdateModule.js'
import {
  fracToCart,
  cartToFrac,
  transpose3x3,
  invert3x3,
} from '../math/index.js';

import init, { periodic_wrapped } from '../compiled/periodic_wasm.js';
import {
  initPeriodicWasm, periodicWrapped as wasmPeriodicWrapped,
  buildBondTable, buildFragmentTable, fragmentMaxRing,
} from '../compiled/periodicWasm.js';
import { completeFragments } from './FragmentCompletion.js';

// Runs once when the module is first imported, before anything else
await initPeriodicWasm(
  init,
  periodic_wrapped,
  new URL('../compiled/periodic_wasm_bg.wasm', import.meta.url)
);

export {
  fracToCart,
  cartToFrac,
  transpose3x3,
  invert3x3,
  multiplyMatVec,
} from '../math/index.js';

export function periodicWrapped(general, frac, elements, lattice) {
  if (general.useWasmPeriodic) {
    return wasmPeriodicWrapped(general, frac, elements, lattice);
  }
  return periodicWrappedJS(general, frac, elements, lattice);
}

export function createLatticeLines(color = general.currentLatticeColor) {
  const group = new THREE.Group();
  // The outline is drawn as thin cylinders instead of THREE.Line: WebGL
  // ignores LineBasicMaterial.linewidth, while the cylinder radius gives the
  // user-adjustable cell line width (general.latticeLineWidth, world units).
  const settings = getLatticeVisSettings(color);
  const radius = general.latticeLineWidth ?? 0.015;
  // Reused across rebuilds (the box is rebuilt on every trajectory frame):
  // a fresh MeshBasicMaterial per rebuild was one of the three shader
  // recompiles per frame. disposeGroup leaves persistent materials alone.
  const material = acquirePersistentMaterial('lattice',
    JSON.stringify([String(settings.color), settings.transparent, settings.opacity]),
    () => new THREE.MeshBasicMaterial({
      color: settings.color,
      transparent: settings.transparent,
      opacity: settings.opacity,
    }));
  const UP = new THREE.Vector3(0, 1, 0);

  const lattice = fileBrowser.selectedStructure.lattice.map(r => [...r]);

  // Define unit cell vertices
  const vertices = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lattice[0][0], lattice[0][1], lattice[0][2]),
    new THREE.Vector3(lattice[1][0], lattice[1][1], lattice[1][2]),
    new THREE.Vector3(lattice[2][0], lattice[2][1], lattice[2][2]),
    new THREE.Vector3(lattice[0][0] + lattice[1][0], lattice[0][1] + lattice[1][1], lattice[0][2] + lattice[1][2]),
    new THREE.Vector3(lattice[0][0] + lattice[2][0], lattice[0][1] + lattice[2][1], lattice[0][2] + lattice[2][2]),
    new THREE.Vector3(lattice[1][0] + lattice[2][0], lattice[1][1] + lattice[2][1], lattice[1][2] + lattice[2][2]),
    new THREE.Vector3(lattice[0][0] + lattice[1][0] + lattice[2][0], lattice[0][1] + lattice[1][1] + lattice[2][1], lattice[0][2] + lattice[1][2] + lattice[2][2])
  ];

  // Define edges of unit cell
  const edges = [
    [0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4], [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7]
  ];

  edges.forEach(edge => {
    const start = vertices[edge[0]];
    const dir = new THREE.Vector3().subVectors(vertices[edge[1]], start);
    const length = dir.length();
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 8), material);
    cyl.position.copy(start).addScaledVector(dir, 0.5);
    cyl.quaternion.setFromUnitVectors(UP, dir.normalize());
    group.add(cyl);
  });

  return group;
}

/**
 * Keep the cell lines at least about a pixel wide on screen: their radius
 * is in world units (general.latticeLineWidth), so zoomed out they fell
 * below a pixel and showed as broken, stair-stepped lines. Called every
 * frame before the render (AnimateModule.js); scales the cylinders'
 * cross-section, never their length.
 * @param {any} camera
 * @param {any} renderer
 */
export function syncLatticeLineWidth(camera, renderer) {
  const group = groups.latticeGroup;
  if (!group || !camera || !renderer) return;
  const radius = general.latticeLineWidth ?? 0.015;
  if (!(radius > 0)) return;
  // The frame's height in pixels: an image export's tile (three's
  // setViewOffset, render/ImageExportModule.js) draws only view.height of
  // view.fullHeight of it across the whole drawing buffer.
  const view = camera.view;
  const h = renderer.domElement.height * (view?.enabled && view.height > 0 ? view.fullHeight / view.height : 1);
  let pxPerWorld;
  if (camera.isOrthographicCamera) {
    pxPerWorld = (h * camera.zoom) / (camera.top - camera.bottom);
  } else {
    const dist = app.controls ? camera.position.distanceTo(app.controls.target) : 1;
    pxPerWorld = h / (2 * Math.tan((camera.fov * Math.PI / 180) / 2) * Math.max(dist, 1e-3));
  }
  const MIN_RADIUS_PX = 0.6;
  const factor = Math.max(1, MIN_RADIUS_PX / (radius * pxPerWorld));
  if (Math.abs((group.userData.lineWidthFactor ?? 1) - factor) < 1e-3) return;
  group.userData.lineWidthFactor = factor;
  for (const cyl of group.children) {
    if (cyl.isMesh) cyl.scale.set(factor, 1, factor);
  }
}

export function updateLattice(color = general.currentLatticeColor) {
  disposeGroup(groups.latticeGroup);
  if (!fileBrowser.selectedStructure) {
    groups.latticeGroup = null;
    return;
  }
  if (general.showLattice) {
    groups.latticeGroup = createLatticeLines(color);
    app.scene.add(groups.latticeGroup);
  }
}

// Cached normalized lattice directions for performance; recompute on structure change
let cachedLatticeDirs = {
  a: new THREE.Vector3(1,0,0),
  b: new THREE.Vector3(0,1,0),
  c: new THREE.Vector3(0,0,1)
};



export function recomputeLatticeDirs() {
  const L = fileBrowser.selectedStructure.lattice.map(r => [...r]);
  cachedLatticeDirs = {
    a: new THREE.Vector3(L[0][0], L[0][1], L[0][2]).normalize(),
    b: new THREE.Vector3(L[1][0], L[1][1], L[1][2]).normalize(),
    c: new THREE.Vector3(L[2][0], L[2][1], L[2][2]).normalize()
  };
}
export function latticeDirsNorm() { return cachedLatticeDirs; }


// Normalize the (possibly partial / user-edited) periodicBounds object into a
// [[xmin,xmax],[ymin,ymax],[zmin,zmax]] array of finite numbers with min<=max.
// Defaults to the classic unit cell [0,1] per axis. Shared by the JS wrapper,
// the WASM caller, and the hash so all three agree.
export function normalizePeriodicBounds(b) {
  /** @returns {[number, number]} */
  const axis = (lo, hi) => {
    let a = Number.isFinite(lo) ? lo : 0;
    let z = Number.isFinite(hi) ? hi : 1;
    if (a > z) { const t = a; a = z; z = t; }   // tolerate swapped inputs
    return [a, z];
  };
  b = b || {};
  return [
    axis(b.xmin, b.xmax),
    axis(b.ymin, b.ymax),
    axis(b.zmin, b.zmax),
  ];
}

// The display boundary actually in force: general.periodicBounds while "Show
// Periodic Images" is on, the plain unit cell otherwise (no boundary applies
// to the atoms then either, so nothing else should follow one).
export function activePeriodicBounds() {
  return normalizePeriodicBounds(general.showPeriodic ? general.periodicBounds : null);
}

function periodicWrappedJS(general, frac, elements, lattice) {
  const newElements = [];
  const newFcrds = [];
  const newCcrds = [];
  const newSrcIndex = [];

  if (!general.showPeriodic) {
    return {
      elements: elements,
      frac: frac,
      cart: fracToCart(frac, lattice),
      srcIndex: elements.map((_, index) => index),
    };
  }

  const faceTol = general.periodicFaceTol ?? 1e-3;
  const bounds = normalizePeriodicBounds(general.periodicBounds);

  for (let i = 0; i < frac.length; i++) {
    const f = frac[i];
    const atm = elements[i];
    // Boundary display (VESTA-style): wrap each axis into [0,1), then emit every
    // integer image n whose wrapped coordinate lands inside the display bounds
    // [min,max] (widened by faceTol so an atom sitting exactly on a face still
    // mirrors). The offset stored is (wrappedCoord + n) - f[a], always an
    // integer, so the image sits at the true periodic position f[a] + offset.
    //
    // The default bounds [0,1] per axis reproduce the classic face-mirror
    // behaviour exactly: a corner atom lands on all 8 corners, an edge atom on
    // all 4 edges, a face atom on both faces, an interior atom stays single.
    // Widening a max (e.g. xmax = 1.2) reveals atoms up to 0.2 of a cell past
    // the boundary; lowering a min reveals atoms before it.
    const offsets = [null, null, null];
    for (let a = 0; a < 3; a++) {
      const wf = f[a] - Math.floor(f[a]);          // wrapped into [0,1)
      const base = wf - f[a];                       // integer: -floor(f[a])
      const nLo = Math.ceil(bounds[a][0] - faceTol - wf);
      const nHi = Math.floor(bounds[a][1] + faceTol - wf);
      const axisOffs = [];
      for (let n = nLo; n <= nHi; n++) axisOffs.push(base + n);
      offsets[a] = axisOffs;
    }
    for (const dx of offsets[0]) {
      for (const dy of offsets[1]) {
        for (const dz of offsets[2]) {
          const m = [f[0] + dx, f[1] + dy, f[2] + dz];
          newElements.push(atm);
          newFcrds.push(m);
          newCcrds.push(fracToCart([m], lattice)[0]);
          newSrcIndex.push(i);
        }
      }
    }
  }

  // The boundary set: what the cell and its display bounds show. Neighbour
  // Bonds grows from these atoms only, so turning Complete Rings & Fragments on does
  // not change which ghosts it adds.
  const baseLen = newCcrds.length;

  // Complete Rings & Fragments: the atoms that fragments and small rings cut by a face
  // need from the neighbouring cells (render/FragmentCompletion.js).
  if (general.completeFragments) {
    const { table: bondTable, nElem, elementToIdx } = buildBondTable(
      elements, general.bondLengths, general.bondVisibility);
    const fragmentTable = buildFragmentTable(general, bondTable, nElem, elementToIdx);
    const elemIdx = Uint32Array.from(elements, el => elementToIdx.get(el) ?? 0);
    const seedShift = newFcrds.map((m, k) => {
      const f = frac[newSrcIndex[k]];
      return [Math.round(m[0] - f[0]), Math.round(m[1] - f[1]), Math.round(m[2] - f[2])];
    });
    const added = completeFragments(
      frac, elemIdx, lattice, fragmentTable, nElem,
      newSrcIndex, seedShift, fragmentMaxRing(general));
    for (let k = 0; k < added.src.length; k++) {
      const src = added.src[k], t = added.shift[k], f = frac[src];
      const m = [f[0] + t[0], f[1] + t[1], f[2] + t[2]];
      newElements.push(elements[src]);
      newFcrds.push(m);
      newCcrds.push(fracToCart([m], lattice)[0]);
      newSrcIndex.push(src);
    }
  }

  if (general.showPBCBonds) {
    // A pair whose Bonds-tab checkbox is off contributes no bond, so it must
    // not size the neighbour (PBC-ghost) search either — skip hidden pairs.
    // (The per-atom test below uses getBondCutoff, which already returns 0 for
    // hidden pairs; this keeps the search shell/grid consistent with that.)
    const maxCutoff = Math.max(0.0, ...Object.entries(general.bondLengths || {})
      .filter(([pair]) => general.bondVisibility?.[pair] !== false)
      .map(([, v]) => (typeof v === 'number' ? v : (v?.max ?? 0))), 0.0);
    if (maxCutoff > 1e-6) {
      const latticeInverse = invert3x3(transpose3x3(lattice));
      // Atoms drawn so far (boundary set + completed fragments) already have
      // their Cartesian coords in newCcrds (flat [x,y,z] arrays). Snapshot the
      // count before we append ghosts.
      const wrappedCart = newCcrds;
      const wrappedLen = wrappedCart.length;
      // Pre-build shift vectors as scalar arrays (no per-iteration allocations).
      const a = lattice[0], b = lattice[1], c = lattice[2];
      const alen = Math.hypot(a[0], a[1], a[2]);
      const blen = Math.hypot(b[0], b[1], b[2]);
      const clen = Math.hypot(c[0], c[1], c[2]);
      const ax = Math.max(1, Math.min(2, Math.ceil(maxCutoff / Math.max(alen, 1e-6))));
      const by = Math.max(1, Math.min(2, Math.ceil(maxCutoff / Math.max(blen, 1e-6))));
      const cz = Math.max(1, Math.min(2, Math.ceil(maxCutoff / Math.max(clen, 1e-6))));
      const shifts = [];
      for (let dx = -ax; dx <= ax; dx++)
        for (let dy = -by; dy <= by; dy++)
          for (let dz = -cz; dz <= cz; dz++)
            if (dx !== 0 || dy !== 0 || dz !== 0)
              shifts.push([a[0]*dx + b[0]*dy + c[0]*dz, a[1]*dx + b[1]*dy + c[1]*dz, a[2]*dx + b[2]*dy + c[2]*dz]);

      const origCart = frac.map(f => fracToCart([f], lattice)[0]);

      // Spatial grid (cell list) over the boundary atoms; cell size = maxCutoff,
      // so any bonding partner of a query point sits in its cell or a neighbour.
      // Turns the ghost search from O(wrapped × atoms × shifts) into roughly
      // O(atoms × shifts × neighbours-per-cell).
      const invCell = 1.0 / maxCutoff;
      const grid = new Map();
      for (let i = 0; i < baseLen; i++) {
        const p = wrappedCart[i];
        const k = `${Math.floor(p[0]*invCell)},${Math.floor(p[1]*invCell)},${Math.floor(p[2]*invCell)}`;
        let bucket = grid.get(k);
        if (!bucket) { bucket = []; grid.set(k, bucket); }
        bucket.push(i);
      }
      const minD2 = 0.005 * 0.005;

      // Positions already emitted as boundary atoms (mm-rounded key). A wide
      // display boundary can already show the very atom a cross-cell bond would
      // reach; without this a coincident PBC ghost would be added on top of it,
      // producing overlapping duplicate instances (and duplicate bonds). Keyed
      // on rounded Cartesian since a ghost and its boundary twin are both whole-
      // cell translations of the same source atom, so they coincide exactly.
      const posKey = (x, y, z) =>
        `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
      const emittedPos = new Set();
      for (let i = 0; i < wrappedLen; i++) {
        const p = wrappedCart[i];
        emittedPos.add(posKey(p[0], p[1], p[2]));
      }

      // Each (j, shift) candidate is visited once → add a ghost iff it bonds to
      // any wrapped atom (one match is enough; no dedup set needed).
      for (let j = 0; j < frac.length; j++) {
        const ej = elements[j];
        const fj = origCart[j];
        for (const sv of shifts) {
          const qx = fj[0] + sv[0], qy = fj[1] + sv[1], qz = fj[2] + sv[2];
          const cx = Math.floor(qx*invCell), cy = Math.floor(qy*invCell), cz0 = Math.floor(qz*invCell);
          let bonded = false;
          for (let gx = cx - 1; gx <= cx + 1 && !bonded; gx++)
            for (let gy = cy - 1; gy <= cy + 1 && !bonded; gy++)
              for (let gz = cz0 - 1; gz <= cz0 + 1 && !bonded; gz++) {
                const bucket = grid.get(`${gx},${gy},${gz}`);
                if (!bucket) continue;
                for (const i of bucket) {
                  const cutoff = getBondCutoff(newElements[i], ej);
                  if (cutoff <= 0.01) continue;
                  const p = wrappedCart[i];
                  const ddx = p[0] - qx, ddy = p[1] - qy, ddz = p[2] - qz;
                  const d2 = ddx*ddx + ddy*ddy + ddz*ddz;
                  if (d2 <= cutoff*cutoff && d2 >= minD2) { bonded = true; break; }
                }
              }
          if (bonded) {
            const key = posKey(qx, qy, qz);
            if (emittedPos.has(key)) continue; // already shown as a boundary atom
            emittedPos.add(key);
            newElements.push(ej);
            newFcrds.push(cartToFrac([qx, qy, qz], lattice, latticeInverse));
            newCcrds.push([qx, qy, qz]);
            newSrcIndex.push(j);
          }
        }
      }
    }
  }

  return {
    elements: newElements,
    frac: newFcrds,
    cart: newCcrds,
    srcIndex: newSrcIndex,
  };
}

// Per-instance integer cell offset: wrapped.frac[i] - frac[srcIndex[i]]. Both a
// face mirror and a PBC-bond ghost are their source atom translated by whole
// cells, so this is exact; anything else (a wrapping built for different
// coordinates) yields a non-integer and disables the fast path rather than
// rendering atoms in the wrong place.
function imageShiftsOf(wrapped, frac) {
  const { srcIndex, frac: wfrac } = wrapped
  if (!srcIndex || !wfrac) return null
  const n = srcIndex.length
  const shifts = new Int8Array(n * 3)
  for (let i = 0; i < n; i++) {
    const src = frac[srcIndex[i]]
    if (!src) return null
    for (let k = 0; k < 3; k++) {
      const delta = wfrac[i][k] - src[k]
      const rounded = Math.round(delta)
      if (Math.abs(delta - rounded) > 1e-6 || Math.abs(rounded) > 3) return null
      shifts[i * 3 + k] = rounded
    }
  }
  return shifts
}

function flatFrac(frac) {
  const out = new Float64Array(frac.length * 3)
  for (let i = 0; i < frac.length; i++) {
    const p = frac[i]
    if (!p) return null
    out[i * 3] = p[0]
    out[i * 3 + 1] = p[1]
    out[i * 3 + 2] = p[2]
  }
  return out
}

export function runPeriodicWrapped(periodic, frac, elements,lattice) {

    let bondLenghts = general.bondLengths
    let showPBCBonds = general.showBonds && general.showPBCBonds
    let showPeriodic = general.showPeriodic
    let faceTol = general.periodicFaceTol

    let bounds = normalizePeriodicBounds(general.periodicBounds)

    // Complete Rings & Fragments and its two settings, as one small integer: 0 = off.
    let fragments = general.completeFragments
      ? 1 + (general.fragmentIgnoreMetalBonds !== false ? 1 : 0) + 2 * fragmentMaxRing(general)
      : 0

    let inputHash = hashInputFast(
      frac, elements, lattice, bondLenghts,
      showPeriodic, showPBCBonds, general.completePolyhedra, faceTol, bounds,
      general.bondVisibility, fragments
    )

    if (periodic.hash != inputHash){
      periodic.wrapped = periodicWrapped({ ...general, showPBCBonds }, frac, elements,lattice)
      // Number of base atoms (periodic-image + PBC-bond ghosts), before any "Complete
      // Polyhedra" atoms which updatePolyhedra() appends. Polyhedra centers use only these.
      periodic.wrapped.baseCount = periodic.wrapped.elements.length
      // Integer lattice translation of each rendered instance from its source
      // atom. Recorded here, where `frac` and the wrapping are by construction
      // consistent — deriving it later (once the atoms have moved) would round
      // to the wrong cell for an atom that has since crossed a face. The MD /
      // relax render fast path replays these to move every instance without
      // re-deriving the image set (see render/FastFrameModule.js).
      periodic.wrapped.imageShifts = imageShiftsOf(periodic.wrapped, frac)
      // The source positions this wrapping was built from: where the fast
      // path starts tracking face crossings (an atom that crosses between the
      // rebuild and the first fast frame must be counted too).
      periodic.wrapped.buildAtomFrac = flatFrac(frac)
      periodic.hash = inputHash
    }
    return periodic
}

// ── Fast structural hash — no string / JSON allocation ────────────────────────
//
// Numeric djb2-style rolling hash (multiply-by-33 + XOR) over the raw inputs.
// Replaces the old JSON.stringify(serializeMap(...)) path, which allocated a
// multi-kB string over every frac position on every MD/relax step. Floats are
// folded in via their exact 64-bit IEEE representation (two 32-bit words) so a
// sub-ULP perturbation (e.g. 1e-6) changes the hash. MUST change whenever any of
// the previous hashInput inputs change (frac, elements, lattice, bondLengths,
// showPeriodic, showPBCBonds, completePolyhedra, faceTol), and with the
// Complete Rings & Fragments settings.
const _hashF64 = new Float64Array(1);
const _hashU32 = new Uint32Array(_hashF64.buffer);

function hashFloat(h, x) {
  _hashF64[0] = x;
  h = (Math.imul(h, 33) ^ _hashU32[0]) >>> 0;
  h = (Math.imul(h, 33) ^ _hashU32[1]) >>> 0;
  return h;
}

function hashString(h, s) {
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  }
  // Length-sensitive separator so ["ab","c"] != ["a","bc"].
  return (Math.imul(h, 33) ^ 0x1f) >>> 0;
}

function hashInputFast(frac, elements, lattice, bondLengths, showPeriodic, showPBCBonds, completePolyhedra, faceTol, bounds, bondVisibility, fragments) {
  let h = 5381 >>> 0;
  h = (Math.imul(h, 33) ^ (showPeriodic ? 1 : 0)) >>> 0;
  h = (Math.imul(h, 33) ^ (showPBCBonds ? 1 : 0)) >>> 0;
  h = (Math.imul(h, 33) ^ (fragments | 0)) >>> 0;
  h = (Math.imul(h, 33) ^ (completePolyhedra ? 1 : 0)) >>> 0;
  h = hashFloat(h, faceTol ?? 1e-3);
  // Display bounds (VESTA-style boundary) — changing any of the 6 values must
  // recompute the wrapped set. Only meaningful when showPeriodic is on, but
  // folded in unconditionally (cheap, and keeps the hash total-order stable).
  if (bounds) {
    for (let a = 0; a < 3; a++) { h = hashFloat(h, bounds[a][0]); h = hashFloat(h, bounds[a][1]); }
  }

  for (let i = 0; i < frac.length; i++) {
    const f = frac[i];
    h = hashFloat(h, f[0]); h = hashFloat(h, f[1]); h = hashFloat(h, f[2]);
  }
  for (let i = 0; i < elements.length; i++) {
    h = hashString(h, elements[i]);
  }
  for (let i = 0; i < lattice.length; i++) {
    const r = lattice[i];
    h = hashFloat(h, r[0]); h = hashFloat(h, r[1]); h = hashFloat(h, r[2]);
  }

  // bondLengths: object keyed by "El-El" -> {min, max} (or a bare number). Hash in
  // sorted-key order so it is deterministic regardless of insertion order.
  // Each pair's per-pair visibility is folded in alongside its cutoff: a hidden
  // pair contributes cutoff 0 to the neighbour (PBC-ghost) search (getBondCutoff
  // returns 0 for it), so toggling a pair's Bonds-tab checkbox must invalidate
  // the cached wrapped set the same way editing its cutoff does — otherwise
  // runPeriodicWrapped's hash guard would reuse a stale ghost set.
  const bl = bondLengths || {};
  const keys = Object.keys(bl).sort();
  for (let k = 0; k < keys.length; k++) {
    const key = keys[k];
    h = hashString(h, key);
    const v = bl[key];
    if (typeof v === 'number') {
      h = hashFloat(h, v);
    } else {
      h = hashFloat(h, v?.min ?? 0);
      h = hashFloat(h, v?.max ?? 0);
    }
    h = (Math.imul(h, 33) ^ (bondVisibility?.[key] === false ? 1 : 0)) >>> 0;
  }
  return h >>> 0;
}


export function getCellCenterAndDist() {
  const L = fileBrowser.selectedStructure.lattice.map(r => [...r]);
  const a = new THREE.Vector3(L[0][0], L[0][1], L[0][2]);
  const b = new THREE.Vector3(L[1][0], L[1][1], L[1][2]);
  const c = new THREE.Vector3(L[2][0], L[2][1], L[2][2]);
  const corner = a.clone().add(b).add(c);
  const center = corner.clone().multiplyScalar(0.5);

  // Bounding radius: the farthest of the 8 parallelepiped vertices from the
  // center. Using just the diagonal corner (corner.length()/2) under-covers
  // oblique/skewed cells, where e.g. a+b or a alone can reach farther than
  // the main diagonal.
  const vertices = [
    new THREE.Vector3(0, 0, 0), a, b, c,
    a.clone().add(b), a.clone().add(c), b.clone().add(c), corner,
  ];
  let radius = 0;
  for (const v of vertices) radius = Math.max(radius, v.distanceTo(center));
  radius = Math.max(radius, 1); // guard a degenerate/zero-size cell

  // Atoms are drawn as spheres, and periodic images sit exactly on the cell
  // faces/corners, so the true drawn extent can exceed the cell-vertex radius
  // above by up to one atom radius. Grow radius to cover it — falls back to
  // the cell-vertex radius when there's no atom data yet (early load, some
  // orthographic-camera paths).
  const wrapped = fileBrowser.selectedStructure.periodic?.visibleWrapped;
  if (wrapped?.cart?.length) {
    const atomSize = general.atomSize ?? 1;
    for (let i = 0; i < wrapped.cart.length; i++) {
      const drawnRadius = getElementRadius(wrapped.elements[i]) * atomSize;
      radius = Math.max(radius, new THREE.Vector3(...wrapped.cart[i]).distanceTo(center) + drawnRadius);
    }
  }

  // Distance so the bounding sphere fits entirely inside the perspective
  // camera's frustum (45° vertical FOV, matching switchCameraType's
  // PerspectiveCamera), with a small margin. A wide (landscape) viewport's
  // horizontal FOV is always more generous than its vertical one, so fitting
  // to the vertical half-angle alone is enough — but a narrow (portrait)
  // viewport, e.g. an embedded iframe, has a TIGHTER horizontal FOV than
  // vertical, and fitting only to vertical would leave the structure
  // overflowing the sides. Use whichever half-angle is smaller.
  const view = document.getElementById('view');
  const w = view?.clientWidth || window.innerWidth;
  const h = view?.clientHeight || window.innerHeight;
  const aspect = w / h;
  const halfFovV = (45 / 2) * Math.PI / 180;
  const halfFovH = Math.atan(Math.tan(halfFovV) * aspect);
  const halfFov = Math.min(halfFovV, halfFovH);
  // Floor is radius*1.5, not an absolute constant: an absolute floor (the
  // old code used 20) overshoots small real cells (AMDB structures are
  // typically radius 4-9) into a needlessly zoomed-out start. radius*1.5
  // still guarantees no near-plane clipping regardless of cell size — near
  // is 0.1 and radius is floored at 1 above, so dist - radius >= 0.5*radius
  // >= 0.5, comfortably clear of the 0.1 near plane.
  const fitDist = Math.max((radius / Math.sin(halfFov)) * 1.1, radius * 1.5);
  // defaultZoomScale is a user zoom preference: it may pull the camera
  // further OUT, but never zooms in past the distance that guarantees the
  // whole structure is visible.
  const dist = fitDist * Math.max(1, app.defaultZoomScale);
  return { center, dist, radius };
}

export function latticeDirs() {
  const L = fileBrowser.selectedStructure.lattice.map(r => [...r]);
  return {
    a: [L[0][0], L[0][1], L[0][2]],
    b: [L[1][0], L[1][1], L[1][2]],
    c: [L[2][0], L[2][1], L[2][2]],
  };
}


export function isOutsideUnitCell(cart, lattice, eps = 1e-6) {
  const f = cartToFrac(cart, lattice);
  return (f[0] < -eps || f[0] >= 1 + eps ||
          f[1] < -eps || f[1] >= 1 + eps ||
          f[2] < -eps || f[2] >= 1 + eps);
}
