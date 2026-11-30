// symmetryFrame.js
//
// The cell on screen next to its conventional cell, for the Symmetry window's
// "which cell" question and for drawing symmetry elements in the cell on
// screen (MoyoWASM.js):
//
//   trueOperations      which of moyo's operations really are symmetries of
//                       the cell on screen (a supercell that breaks the
//                       lattice's symmetry gets rounded matrices that are
//                       none). Atoms are matched through a spatial hash, and
//                       an operation that is a checked one followed by a
//                       checked lattice translation is kept without matching
//                       its atoms again, so a big supercell costs about one
//                       atom match per rotation and per lattice translation
//                       rather than one per operation.
//   trueCellOperations  the same, remembered per structure and moyo run, so
//                       the card's three uses and the asymmetric unit's share
//                       one pass.
//   cellFrame           x_conv = P x, taken to the cell's own axes when they
//                       already are a conventional cell of the group in the
//                       same setting (moyo may hand back the conventional
//                       frame turned by a symmetry of the crystal, or by
//                       another map of the group onto itself, such as a and b
//                       swapped in Pban), or a supercell n1×n2×n3 of one.
//   describeCell        what the cell is, as a phrase after "This structure is".
//
// Pure arithmetic: no DOM, no moyo, so node can import it
// (tools/unittest/symmetryframe.test.mjs).

import { rowMajorOperations } from './symmetryElements.js';

/**
 * @typedef {{rotation: number[], translation: number[]}} SeitzOperation
 *   rotation: flat ROW-major 3x3, fractional, in the cell's basis
 */

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** Fractional tolerance for comparing translations of exact group operations. */
const GROUP_EPS = 1e-4;

function mul3(a, b) {
  const out = new Array(9);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      out[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
    }
  }
  return out;
}

function apply3(m, v) {
  return [0, 1, 2].map((i) => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
}

function det3(m) {
  return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
    + m[2] * (m[3] * m[7] - m[4] * m[6]);
}

function inverse3(m) {
  const d = det3(m);
  return [
    (m[4] * m[8] - m[5] * m[7]) / d, (m[2] * m[7] - m[1] * m[8]) / d, (m[1] * m[5] - m[2] * m[4]) / d,
    (m[5] * m[6] - m[3] * m[8]) / d, (m[0] * m[8] - m[2] * m[6]) / d, (m[2] * m[3] - m[0] * m[5]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d, (m[1] * m[6] - m[0] * m[7]) / d, (m[0] * m[4] - m[1] * m[3]) / d,
  ];
}

function transpose3(m) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

function isIntegral(m, tolerance = 1e-6) {
  return m.every((v) => Number.isFinite(v) && Math.abs(v - Math.round(v)) < tolerance);
}

function rounded(m) {
  return m.map((v) => Math.round(v) + 0);
}

const isIdentity = (W) => W.every((v, k) => v === IDENTITY[k]);
const frac = (x) => x - Math.round(x);
const mod1 = (x) => x - Math.floor(x);

// --- which operations are true symmetries of the cell ------------------------------

/**
 * Finds, for a point, the atoms of one species within `atomTol` (Å) of it
 * modulo the cell: the atoms are binned on a grid of the fractional
 * coordinates, about one per bin, and a point looks only in the bins that a
 * sphere of that radius around it can reach. The distance is the one the
 * plain search measured - the Cartesian length of the fractional difference
 * reduced to (-½, ½] component by component - so a match is found exactly
 * when the plain search would find it: the sphere reaches no further than
 * atomTol / h_k along axis k (h_k the spacing of the lattice planes across
 * it), and every bin within that is looked in.
 */
function atomMatcher(L, positions, species, atomTol) {
  const n = positions.length;
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const volume = Math.abs(L[0][0] * (L[1][1] * L[2][2] - L[1][2] * L[2][1])
    - L[0][1] * (L[1][0] * L[2][2] - L[1][2] * L[2][0]) + L[0][2] * (L[1][0] * L[2][1] - L[1][1] * L[2][0]));
  const faces = [cross(L[1], L[2]), cross(L[2], L[0]), cross(L[0], L[1])].map((v) => Math.hypot(v[0], v[1], v[2]));
  const heights = faces.map((area) => volume / area);
  const usable = volume > 0 && heights.every((h) => Number.isFinite(h) && h > 0);
  // Fractional half-width of the search along each axis, with room for rounding.
  const reach = heights.map((h) => (usable ? atomTol / h + 1e-9 : 1));
  // About one atom per bin: the edge of the cube each atom has to itself.
  const share = Math.cbrt(volume / Math.max(n, 1));
  const counts = heights.map((h) => (usable && share > 0 ? Math.max(1, Math.min(1024, Math.floor(h / share))) : 1));
  const [n0, n1, n2] = counts;
  const binOf = (f, k) => {
    const b = Math.floor(mod1(f) * counts[k]);
    return b >= counts[k] ? counts[k] - 1 : Math.max(0, b);
  };
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const pz = new Float64Array(n);
  const kind = new Int32Array(n);
  const bins = new Int32Array(n);
  const start = new Int32Array(n0 * n1 * n2 + 1);
  for (let i = 0; i < n; i += 1) {
    const p = positions[i];
    px[i] = p[0];
    py[i] = p[1];
    pz[i] = p[2];
    kind[i] = species[i];
    bins[i] = (binOf(p[0], 0) * n1 + binOf(p[1], 1)) * n2 + binOf(p[2], 2);
    start[bins[i] + 1] += 1;
  }
  for (let b = 0; b < n0 * n1 * n2; b += 1) start[b + 1] += start[b];
  const members = new Int32Array(n);
  const fill = start.slice(0, n0 * n1 * n2);
  for (let i = 0; i < n; i += 1) members[fill[bins[i]]++] = i;

  const [L0, L1, L2] = L;
  // The bins along each axis that the search around a point reaches, first
  // and last (taken modulo the count), or every bin when it wraps round.
  const lows = new Int32Array(3);
  const highs = new Int32Array(3);
  const reachOf = (f, k) => {
    const count = counts[k];
    const g = mod1(f);
    let lo = Math.floor((g - reach[k]) * count);
    let hi = Math.floor((g + reach[k]) * count);
    if (hi - lo + 1 >= count) {
      lo = 0;
      hi = count - 1;
    }
    lows[k] = lo;
    highs[k] = hi;
  };
  const wrap = (b, count) => (b < 0 ? b + count : b >= count ? b - count : b);
  /** The distance from y to the nearest atom of species s within atomTol, or Infinity. */
  const nearest = (y0, y1, y2, s) => {
    reachOf(y0, 0);
    reachOf(y1, 1);
    reachOf(y2, 2);
    let best = Infinity;
    for (let a0 = lows[0]; a0 <= highs[0]; a0 += 1) {
      const b0 = wrap(a0, n0);
      for (let a1 = lows[1]; a1 <= highs[1]; a1 += 1) {
        const b1 = wrap(a1, n1);
        for (let a2 = lows[2]; a2 <= highs[2]; a2 += 1) {
          const b = (b0 * n1 + b1) * n2 + wrap(a2, n2);
          for (let m = start[b]; m < start[b + 1]; m += 1) {
            const j = members[m];
            if (kind[j] !== s) continue;
            let d0 = y0 - px[j];
            let d1 = y1 - py[j];
            let d2 = y2 - pz[j];
            d0 -= Math.round(d0);
            d1 -= Math.round(d1);
            d2 -= Math.round(d2);
            const distance = Math.hypot(
              d0 * L0[0] + d1 * L1[0] + d2 * L2[0],
              d0 * L0[1] + d1 * L1[1] + d2 * L2[1],
              d0 * L0[2] + d1 * L1[2] + d2 * L2[2],
            );
            if (distance <= atomTol && distance < best) best = distance;
          }
        }
      }
    }
    return best;
  };
  return {
    /**
     * How far (Å) the operation moves the atoms from atoms of their species:
     * the largest of the distances to the nearest one, or Infinity when some
     * atom has none within atomTol.
     */
    deviation(W, w) {
      let worst = 0;
      for (let i = 0; i < n; i += 1) {
        const x0 = px[i];
        const x1 = py[i];
        const x2 = pz[i];
        const d = nearest(
          W[0] * x0 + W[1] * x1 + W[2] * x2 + w[0],
          W[3] * x0 + W[4] * x1 + W[5] * x2 + w[1],
          W[6] * x0 + W[7] * x1 + W[8] * x2 + w[2],
          kind[i],
        );
        if (d === Infinity) return Infinity;
        if (d > worst) worst = d;
      }
      return worst;
    },
    /**
     * A sum of two moves, each under atomTol, keeps every component of the
     * fractional difference inside (-½, ½): the reduction then adds nothing
     * and the triangle inequality bounds the sum (see trueOperations).
     */
    composable: usable && reach.every((r) => 2 * r < 0.5),
  };
}

/** A key for a translation modulo the lattice: a number, on a grid of 2^-17 per axis. */
const KEY_GRID = 131072;
function translationKey(t0, t1, t2) {
  const r = (v) => {
    const k = Math.round(mod1(v) * KEY_GRID);
    return k >= KEY_GRID ? 0 : k;
  };
  return (r(t0) * KEY_GRID + r(t1)) * KEY_GRID + r(t2);
}

/**
 * The operations that really are symmetry operations of the structure. For a
 * supercell that breaks the lattice's symmetry (a 3×1×1 cell of a cubic
 * crystal, say) moyo reports rounded matrices that are none: singular ones,
 * det ±2 ones, unimodular ones that are no isometry of the cell. None of them
 * may draw an element, count as a rotation or decide a letter. Kept: W with
 * det ±1 and Wᵀ G W = G (G the cell's metric, within 4·tolerance·longest
 * axis), mapping every atom moyo saw (the visible ones) to within 2·tolerance
 * of an atom of its species.
 *
 * The metric test depends on W alone, so it runs once per rotation. The
 * atoms are matched through a spatial hash (atomMatcher). And an operation
 * (W, w0 + t) whose (W, w0) and pure translation (I, t) were both matched,
 * moving the atoms by at most D0 and Dt, moves them by at most D0 + Dt: it is
 * kept unmatched when that is within the tolerance, so a supercell's
 * operations, one per rotation and lattice translation, are matched about
 * once per rotation plus once per translation. Anything that bound does not
 * cover is matched on its own; the result is the plain search's.
 * @param {SeitzOperation[]} operations row-major, fractional, the cell's
 * @param {any} structure
 * @param {number} tolerance moyo's, in Å
 * @returns {SeitzOperation[]} the kept ones, in their order
 */
export function trueOperations(operations, structure, tolerance) {
  return matchedOperations(operations, structure, tolerance).kept;
}

/**
 * trueOperations, and how far the kept operations move the atoms: the most
 * one of those matched on their own (every pure translation, at least one
 * per rotation; the rest differ from them by a lattice translation) moves an
 * atom from the nearest atom of its species, in Å. Float rounding for an
 * exact structure; a relaxed or rounded one's noise - also where moyo hands
 * back operations that are exact, as it does for a structure only a little
 * off.
 * @param {SeitzOperation[]} operations
 * @param {any} structure
 * @param {number} tolerance
 * @returns {{kept: SeitzOperation[], deviation: number}}
 */
function matchedOperations(operations, structure, tolerance) {
  const L = structure.lattice;
  const G = [0, 1, 2].map((i) => [0, 1, 2].map((j) => L[i][0] * L[j][0] + L[i][1] * L[j][1] + L[i][2] * L[j][2]));
  const longest = Math.sqrt(Math.max(G[0][0], G[1][1], G[2][2]));
  const metricTol = 4 * tolerance * longest + 1e-6;
  const atomTol = 2 * tolerance + 1e-6;
  const atoms = (structure.atoms ?? []).map((atom, i) => ({ atom, species: structure.elements?.[i] }))
    .filter(({ atom }) => !atom.hidden && atom.position?.every(Number.isFinite));
  const speciesIds = new Map();
  const species = atoms.map(({ species: s }) => {
    if (!speciesIds.has(s)) speciesIds.set(s, speciesIds.size);
    return speciesIds.get(s);
  });
  const matcher = atomMatcher(L, atoms.map(({ atom }) => atom.position), species, atomTol);
  const cartesianLength = (f0, f1, f2) => Math.hypot(
    f0 * L[0][0] + f1 * L[1][0] + f2 * L[2][0],
    f0 * L[0][1] + f1 * L[1][1] + f2 * L[2][1],
    f0 * L[0][2] + f1 * L[1][2] + f2 * L[2][2],
  );

  /** Whether W is an isometry of the cell's lattice (depends on W alone). */
  const isometry = new Map();
  const isIsometry = (W) => {
    const key = W.join(',');
    if (isometry.has(key)) return isometry.get(key);
    let ok = Math.abs(Math.abs(det3(W)) - 1) <= 1e-6;
    for (let i = 0; ok && i < 3; i += 1) {
      for (let j = 0; ok && j < 3; j += 1) {
        let g = 0;
        for (let k = 0; k < 3; k += 1) for (let l = 0; l < 3; l += 1) g += W[3 * k + i] * G[k][l] * W[3 * l + j];
        if (Math.abs(g - G[i][j]) > metricTol) ok = false;
      }
    }
    isometry.set(key, ok);
    return ok;
  };

  /** Matched pure translations, by translationKey: {t, deviation}. */
  const translations = new Map();
  /** Per rotation, a few matched operations: {w, deviation}. */
  const matched = new Map();
  const keep = new Array(operations.length).fill(false);
  let worst = 0;
  // Pure translations first: the others lean on them.
  const indices = operations.map((_, i) => i);
  const order = [
    ...indices.filter((i) => isIdentity(operations[i].rotation)),
    ...indices.filter((i) => !isIdentity(operations[i].rotation)),
  ];
  for (const i of order) {
    const { rotation: W, translation: w } = operations[i];
    if (!isIsometry(W)) continue;
    const key = W.join(',');
    const known = matched.get(key) ?? [];
    // How far it moves the atoms at most: a bound from a matched operation and
    // a matched translation, else matched itself.
    let deviation = Infinity;
    if (matcher.composable) {
      for (const base of known) {
        const s0 = w[0] - base.w[0];
        const s1 = w[1] - base.w[1];
        const s2 = w[2] - base.w[2];
        const lattice = translations.get(translationKey(s0, s1, s2));
        if (!lattice) continue;
        const { t } = lattice;
        const bound = base.deviation + lattice.deviation
          + cartesianLength(frac(s0 - t[0]), frac(s1 - t[1]), frac(s2 - t[2]));
        if (bound <= atomTol - 1e-9) {
          deviation = bound;
          break;
        }
      }
    }
    const own = deviation === Infinity;
    if (own) deviation = matcher.deviation(W, w);
    if (!(deviation <= atomTol)) continue;
    keep[i] = true;
    // How far off the structure is: from the operations matched on their own
    // (every pure translation, one or more per rotation), not the bounds.
    if (own) worst = Math.max(worst, deviation);
    if (isIdentity(W)) {
      const tkey = translationKey(w[0], w[1], w[2]);
      if (!translations.has(tkey) || translations.get(tkey).deviation > deviation) translations.set(tkey, { t: w, deviation });
    }
    if (known.length < 4) {
      known.push({ w, deviation });
      matched.set(key, known);
    }
  }
  return { kept: operations.filter((_, i) => keep[i]), deviation: worst };
}

/**
 * A fingerprint of what trueOperations reads from a structure: the cell, and
 * each atom's species, visibility and position.
 */
function structureFingerprint(structure) {
  const atoms = (structure.atoms ?? []).map((a, i) => `${structure.elements?.[i]}${a.hidden ? '!' : ''}:${a.position?.join(',')}`);
  return `${(structure.lattice ?? []).flat().join(',')}|${atoms.join(';')}`;
}

/** @type {WeakMap<object, {raw: any, tolerance: number, fingerprint: string, kept: SeitzOperation[], deviation: number}>} */
const trueOperationsCache = new WeakMap();

/**
 * trueOperations for one moyo run on a structure: `raw` is moyo's operations
 * list (column-major, as moyo hands it), and the result is remembered until
 * another list, tolerance or edit of the structure comes along. The card asks
 * for it up to three times per click (the cell's frame, its description, the
 * elements) and the asymmetric unit once.
 * @param {any[]} raw moyo's operations (column-major)
 * @param {any} structure
 * @param {number} tolerance moyo's, in Å
 * @returns {SeitzOperation[]} row-major; do not modify
 */
export function trueCellOperations(raw, structure, tolerance) {
  return trueCellMatch(raw, structure, tolerance).kept;
}

/**
 * How far the structure is from its exact symmetry, as one moyo run's true
 * operations see it (trueCellOperations): the most one of them moves an atom
 * from the nearest atom of its species, in Å (matchedOperations). The card
 * says the elements are the symmetrised structure's when this is more than
 * float rounding, also where moyo's operations themselves are exact.
 * @param {any[]} raw moyo's operations (column-major)
 * @param {any} structure
 * @param {number} tolerance moyo's, in Å
 * @returns {number}
 */
export function trueCellDeviation(raw, structure, tolerance) {
  return trueCellMatch(raw, structure, tolerance).deviation;
}

function trueCellMatch(raw, structure, tolerance) {
  const fingerprint = structureFingerprint(structure);
  const hit = trueOperationsCache.get(structure);
  if (hit && hit.raw === raw && hit.tolerance === tolerance && hit.fingerprint === fingerprint) return hit;
  const { kept, deviation } = matchedOperations(rowMajorOperations(raw ?? []), structure, tolerance);
  const entry = { raw, tolerance, fingerprint, kept, deviation };
  trueOperationsCache.set(structure, entry);
  return entry;
}

// --- groups up to an origin shift -------------------------------------------------

/**
 * A space group as its translation lattice and one operation per rotation:
 * `centrings` the pure translations modulo 1 ([0,0,0] first), `cosets` per
 * rotation key its W and one translation w (the rest are w + the lattice).
 * @param {SeitzOperation[]} operations row-major
 */
function groupOf(operations) {
  /** @type {number[][]} */
  const centrings = [[0, 0, 0]];
  /** @type {Map<string, {W: number[], w: number[]}>} */
  const cosets = new Map();
  for (const { rotation, translation } of operations) {
    const W = rounded(rotation);
    const key = W.join(',');
    if (!cosets.has(key)) cosets.set(key, { W, w: [...translation] });
    if (isIdentity(W)) {
      const t = translation.map(mod1);
      if (!centrings.some((c) => c.every((v, k) => Math.abs(frac(v - t[k])) < GROUP_EPS))) centrings.push(t);
    }
  }
  return { centrings, cosets };
}

/** Whether v is a lattice translation of the group (an integer vector plus a centring). */
function inLattice(v, centrings) {
  return centrings.some((c) => v.every((x, k) => Math.abs(frac(x - c[k])) < GROUP_EPS));
}

/** The group as another frame sees it, x' = A x + a: (A W A⁻¹, A w + (I - A W A⁻¹) a). */
function transformedGroup(operations, A, a = [0, 0, 0]) {
  const inverse = inverse3(A);
  return operations.map(({ rotation, translation }) => {
    const W = mul3(A, mul3(rotation, inverse));
    const Aw = apply3(A, translation);
    const Wa = apply3(W, a);
    return { rotation: W, translation: [0, 1, 2].map((k) => Aw[k] + a[k] - Wa[k]) };
  });
}

/**
 * Whether two groups, in the same axes, are the same set of operations: the
 * same rotations and lattice, and translations that differ by a lattice
 * translation - within `near` (a test of the difference less the nearest
 * lattice translation), exactly by default.
 */
function sameGroup(g, h, near = (d) => d.every((x) => Math.abs(x) < GROUP_EPS)) {
  if (g.cosets.size !== h.cosets.size || g.centrings.length !== h.centrings.length) return false;
  if (!g.centrings.every((c) => inLattice(c, h.centrings))) return false;
  for (const [key, { w }] of g.cosets) {
    const other = h.cosets.get(key);
    if (!other) return false;
    const d = [0, 1, 2].map((k) => w[k] - other.w[k]);
    if (!h.centrings.some((c) => near(d.map((x, k) => frac(x - c[k]))))) return false;
  }
  return true;
}

/**
 * A basis of the lattice the integer vectors and the centrings generate, as
 * the columns of a 3x3 matrix, or null (centrings with a denominator above 24).
 */
function latticeBasis(centrings) {
  const scale = [1, 2, 3, 4, 6, 8, 12, 24].find((s) => centrings.every((c) => c.every((v) => Math.abs(frac(v * s)) < 1e-3)));
  if (!scale) return null;
  let vectors = [[scale, 0, 0], [0, scale, 0], [0, 0, scale], ...centrings.map((c) => c.map((v) => Math.round(v * scale)))];
  /** @type {number[][]} */
  const basis = [];
  for (let k = 0; k < 3; k += 1) {
    // Euclid on component k until one vector keeps it.
    for (;;) {
      const live = vectors.filter((v) => v[k] !== 0).sort((u, v) => Math.abs(u[k]) - Math.abs(v[k]));
      if (live.length <= 1) break;
      const pivot = live[0];
      for (const v of live.slice(1)) {
        const q = Math.trunc(v[k] / pivot[k]);
        for (let i = 0; i < 3; i += 1) v[i] -= q * pivot[i];
      }
    }
    const pivot = vectors.find((v) => v[k] !== 0);
    if (!pivot) return null;
    basis.push(pivot);
    vectors = vectors.filter((v) => v !== pivot && v.some((x) => x !== 0));
  }
  return [0, 1, 2].flatMap((i) => basis.map((v) => v[i] / scale));
}

/**
 * A real u with A u ≡ b modulo integer vectors (A: rows of three integers),
 * or null when there is none. A is diagonalised by unimodular row and column
 * operations (the Smith form, without its divisibility): U A V = D. Then
 * D z ≡ U b solves row by row, u = V z, and a row of D that is zero asks
 * (U b) to be an integer there.
 */
function solveModulo(A, b) {
  const m = A.length;
  const S = A.map((r) => [...r]);
  const y = [...b];
  const V = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let rank = 0;
  for (let t = 0; t < Math.min(3, m); t += 1) {
    let found = true;
    for (;;) {
      let pi = -1;
      let pj = -1;
      for (let i = t; i < m; i += 1) {
        for (let j = t; j < 3; j += 1) {
          if (S[i][j] !== 0 && (pi < 0 || Math.abs(S[i][j]) < Math.abs(S[pi][pj]))) {
            pi = i;
            pj = j;
          }
        }
      }
      if (pi < 0) {
        found = false;
        break;
      }
      [S[t], S[pi]] = [S[pi], S[t]];
      [y[t], y[pi]] = [y[pi], y[t]];
      if (pj !== t) {
        for (const r of S) [r[t], r[pj]] = [r[pj], r[t]];
        for (let i = 0; i < 3; i += 1) [V[3 * i + t], V[3 * i + pj]] = [V[3 * i + pj], V[3 * i + t]];
      }
      let clean = true;
      for (let i = t + 1; i < m; i += 1) {
        const q = Math.trunc(S[i][t] / S[t][t]);
        if (q) {
          for (let j = t; j < 3; j += 1) S[i][j] -= q * S[t][j];
          y[i] -= q * y[t];
        }
        if (S[i][t] !== 0) clean = false;
      }
      for (let j = t + 1; j < 3; j += 1) {
        const q = Math.trunc(S[t][j] / S[t][t]);
        if (q) {
          for (let i = t; i < m; i += 1) S[i][j] -= q * S[i][t];
          for (let i = 0; i < 3; i += 1) V[3 * i + j] -= q * V[3 * i + t];
        }
        if (S[t][j] !== 0) clean = false;
      }
      if (clean) break;
    }
    if (!found) break;
    rank = t + 1;
  }
  for (let i = rank; i < m; i += 1) if (Math.abs(frac(y[i])) > 1e-4) return null;
  const z = [0, 0, 0];
  for (let t = 0; t < rank; t += 1) z[t] = y[t] / S[t][t];
  return apply3(V, z);
}

/** A few rotations of the group that generate all of them. */
function generators(cosets) {
  const all = [...cosets.values()].map(({ W }) => W);
  /** @type {number[][]} */
  const gens = [];
  const reached = new Set([IDENTITY.join(',')]);
  for (const W of all) {
    if (reached.has(W.join(','))) continue;
    gens.push(W);
    // Close what is reached under multiplication by the generators.
    const queue = [...reached].map((k) => k.split(',').map(Number));
    for (let q = 0; q < queue.length; q += 1) {
      for (const g of gens) {
        const next = mul3(queue[q], g);
        const key = next.join(',');
        if (!reached.has(key)) {
          reached.add(key);
          queue.push(next);
        }
      }
    }
  }
  return gens;
}

/**
 * Whether some (M, u) maps the group onto itself (M W M⁻¹, M w + (I - M W M⁻¹) u
 * is again an operation of it): then axes M of the group's own frame show it
 * with the same symbol, in the same setting, only with another origin. M:
 * row-major, integral, det ±1.
 * @param {{centrings: number[][], cosets: Map<string, {W: number[], w: number[]}>}} group
 * @param {number[]} M
 * @returns {boolean}
 */
function normalises(group, M) {
  const { centrings, cosets } = group;
  if (!centrings.every((c) => inLattice(apply3(M, c), centrings))) return false;
  const inverse = rounded(inverse3(M));
  /** The image of each rotation, and the shift u must make up for. */
  const image = new Map();
  for (const [key, { W, w }] of cosets) {
    const W2 = mul3(M, mul3(W, inverse));
    const target = cosets.get(W2.join(','));
    if (!target) return false;
    const Mw = apply3(M, w);
    image.set(key, { W2, delta: [0, 1, 2].map((k) => target.w[k] - Mw[k]) });
  }
  const B = latticeBasis(centrings);
  if (!B) return false;
  const Binverse = inverse3(B);
  // (I - W') u ≡ delta modulo the lattice, for each generator; in the
  // lattice's own basis, where that is modulo integer vectors.
  const rows = [];
  const rhs = [];
  for (const W of generators(cosets)) {
    const { W2, delta } = image.get(W.join(','));
    const A = mul3(Binverse, mul3(IDENTITY.map((v, k) => v - W2[k]), B));
    if (!isIntegral(A, 1e-6)) return false;
    const a = rounded(A);
    rows.push(a.slice(0, 3), a.slice(3, 6), a.slice(6, 9));
    rhs.push(...apply3(Binverse, delta));
  }
  const solution = rows.length ? solveModulo(rows, rhs) : [0, 0, 0];
  if (!solution) return false;
  const u = apply3(B, solution);
  for (const { W2, delta } of image.values()) {
    const moved = apply3(IDENTITY.map((v, k) => v - W2[k]), u);
    if (!inLattice([0, 1, 2].map((k) => moved[k] - delta[k]), centrings)) return false;
  }
  return true;
}

// --- the cell's frame ----------------------------------------------------------

/**
 * Per axis of the cell, the largest n with a_i / n a lattice translation of
 * the crystal (the pure translations among the cell's operations).
 */
function axisDivisions(centrings) {
  return [0, 1, 2].map((i) => {
    let best = 1;
    for (let n = 2; n <= centrings.length; n += 1) {
      const v = [0, 0, 0];
      v[i] = 1 / n;
      if (inLattice(v, centrings)) best = n;
    }
    return best;
  });
}

/**
 * @typedef {object} CellFrame
 * @property {number[] | null} conventional x_conv = P x, row-major; the
 *   cell's own axes (diag(n), the identity for the cell itself) when
 *   `setting` is 'same'
 * @property {'same' | 'other' | null} setting 'same': the cell, or the cell
 *   its axes divide into (n_i along axis i), is a conventional cell of the
 *   group in its own setting - the same symbol in its own axes; 'other': it is
 *   not; null: not known
 * @property {number[] | null} divisions n_i, for 'same'
 * @property {'same' | 'elsewhere' | null} origin for the cell itself in the
 *   same setting: whether its operations are the standard cell's (the
 *   elements at the same places), or only up to a shift of the origin
 */

/**
 * The cell's frame: moyo's x_conv = P x, unless the cell's own axes (or the
 * cell its axes divide into) are a conventional cell of the group in the same
 * setting. Moyo may hand back its conventional frame turned by a map of the
 * group onto itself: the crystal's own 3-fold for a hexagonal cell with its
 * origin elsewhere, a and b swapped for a Pban or Pmmm cell, another of the
 * monoclinic cells that keep the symbol. Then the map to moyo's standard cell
 * is M N with N = diag(n), n_i the largest divisions of the axes into lattice
 * vectors, and M unimodular and such a map - some (M, u) takes the group onto
 * itself - and the cell is read in its own axes: P becomes N.
 *
 * The test runs in moyo's own frame, x_std = A (x - p) with A the inverse of
 * std_linear (moyo's matrices come column-major), which P may differ from by
 * a rotation of the crystal; in P's when moyo's is not given.
 *
 * @param {number[] | null} P from conventionalTransform
 * @param {object} cell
 * @param {SeitzOperation[]} cell.operations the cell's true operations (trueOperations)
 * @param {number[][]} cell.lattice the cell's rows a, b, c (Cartesian)
 * @param {number} cell.tolerance moyo's, in Å
 * @param {(() => SeitzOperation[]) | null} [cell.all] all of moyo's
 *   operations, row-major: for a cell of the conventional volume they are the
 *   group's, also any a strained cell fails the isometry test with
 * @param {number[] | null} [cell.linear] moyo's std_linear (flat)
 * @param {number[] | null} [cell.originShift] moyo's std_origin_shift p
 * @param {(() => SeitzOperation[] | null) | null} [cell.standard] the
 *   group's operations in the standard cell, row-major (moyo on it), asked
 *   for only when a supercell needs the whole group
 * @returns {CellFrame}
 */
export function cellFrame(P, {
  operations, lattice, tolerance, all = null, linear = null, originShift = null, standard = null,
}) {
  const unknown = { conventional: P ?? null, setting: null, divisions: null, origin: null };
  if (!P) return unknown;
  const volume = Math.abs(det3(P));
  // A cell of the conventional volume holds the whole group; a supercell can
  // hold only part of it.
  const own = Math.abs(volume - 1) < 1e-6;
  if (volume < 1 - 1e-6) return unknown;
  const cell = groupOf(operations);
  const divisions = own ? [1, 1, 1] : axisDivisions(cell.centrings);
  const Ninverse = [1 / divisions[0], 0, 0, 0, 1 / divisions[1], 0, 0, 0, 1 / divisions[2]];
  const unimodular = (m) => isIntegral(m) && Math.abs(Math.abs(det3(rounded(m))) - 1) < 1e-6;
  // moyo's frame when it has the same volume and splits the same way.
  const A = linear?.length === 9 ? inverse3(transpose3(linear)) : null;
  const moyoFrame = !!A && A.every(Number.isFinite) && Math.abs(Math.abs(det3(A)) - volume) < 1e-6
    && unimodular(mul3(A, Ninverse));
  const F = moyoFrame ? A : P;
  const M = mul3(F, Ninverse);
  if (!unimodular(M)) return unknown;
  const Mi = rounded(M);
  const cellGroup = own ? (all?.() ?? operations) : operations;
  const Finverse = inverse3(F);
  if (!cellGroup.every(({ rotation }) => isIntegral(mul3(F, mul3(rotation, Finverse))))) return unknown;
  const shift = moyoFrame && originShift?.length === 3 ? apply3(A, originShift).map((v) => -v) : null;
  /** The whole group in F's frame, with the standard origin when it is known. */
  const standardOf = () => {
    if (own) return transformedGroup(cellGroup, F, shift ?? [0, 0, 0]);
    return moyoFrame ? (standard?.() ?? null) : null;
  };

  /** @type {'same' | 'other'} */
  let setting;
  const distinct = [...cell.cosets.values()].map(({ W, w }) => ({ rotation: W, translation: w }));
  const rotationsSeen = new Set(transformedGroup(distinct, F).map(({ rotation }) => rounded(rotation).join(',')));
  if (isIdentity(Mi) || rotationsSeen.has(Mi.join(','))) {
    // M is a rotation of the crystal: (M, its translation) is an operation.
    setting = 'same';
  } else {
    const ops = standardOf();
    if (!ops?.length) return unknown;
    setting = normalises(groupOf(ops), Mi) ? 'same' : 'other';
  }
  if (setting !== 'same') return { ...unknown, setting };
  const N = [divisions[0], 0, 0, 0, divisions[1], 0, 0, 0, divisions[2]];
  /** @type {'same' | 'elsewhere' | null} */
  let origin = null;
  if (own && shift) {
    // The standard cell's operations, the translations within what moving
    // the origin by the tolerance changes ((I - W) s, |s| <= tolerance).
    const L = lattice;
    const near = (d) => Math.hypot(...[0, 1, 2].map((k) => d[0] * L[0][k] + d[1] * L[1][k] + d[2] * L[2][k]))
      <= 2 * tolerance + 1e-6;
    origin = sameGroup(groupOf(cellGroup), groupOf(standardOf()), near) ? 'same' : 'elsewhere';
  }
  return { conventional: N, setting, divisions: own ? null : divisions, origin };
}

/**
 * Of the conventional frames moyo's could have been, the one whose axes line
 * up best with the cell on screen: x_conv = R P x, R a proper rotation of the
 * group in the conventional frame. (R, r) is an operation of the group, so
 * the turned frame describes the same group in the same setting with the
 * same symbol, its origin moved by r, which neither a glide letter nor a
 * direction sees; but moyo may hand back any of them, and the letters a cell
 * reads in its conventional cell (and the symbol's directions) follow the one
 * it picked - a √2×√2×1 cell of Pm-3n listed a glide along its own c, a cube
 * edge, as an a. Best: the most cell axes parallel (either way) to the
 * conventional axis of the same index, then the largest sum of |cos| between
 * the two, then of cos (pointing the same way, so a glide along the cell's c
 * reads +½c); moyo's own frame unless another is better by more than rounding,
 * and when no turn lines up any axis (a primitive cell of a centred cubic
 * lattice, a cell in rhombohedral axes, the (111) cell of a cubic crystal:
 * no conventional axis lies along any of their axes), whatever their cosines.
 * Only rotations of the group itself, never a swap of axes that is no
 * symmetry of it (Pa-3's a and b), and only proper ones, so the frame keeps
 * its hand.
 * @param {number[] | null} P x_conv = P x, row-major
 * @param {object} cell
 * @param {number[][]} cell.lattice the cell's rows a, b, c (Cartesian)
 * @param {number[][] | null} [cell.rotations] the group's rotations in the
 *   conventional frame, row-major (moyo's standard cell's operations)
 * @param {number[][]} [cell.cellRotations] the cell's own, row-major: seen
 *   through P (P W P^-1), the rotations to try when `rotations` is not known
 *   (a supercell may keep only some of the group's)
 * @returns {number[] | null} R P, or P itself when no turn lines up better
 */
export function alignedConventional(P, { lattice, rotations = null, cellRotations = [] }) {
  if (!P || P.length !== 9 || !P.every(Number.isFinite) || !lattice?.length) return P;
  const Pinverse = inverse3(P);
  if (!Pinverse.every(Number.isFinite)) return P;
  const candidates = rotations ?? cellRotations.map((W) => mul3(P, mul3(W, Pinverse)));
  // Conventional axis i in the cell's axes: column i of (R P)^-1 = P^-1 R^-1;
  // parallel to cell axis i when it has no other component (exactly, whatever
  // the metric), its cosine with it from the cell's rows.
  const score = (Rinverse) => {
    const M = mul3(Pinverse, Rinverse);
    let parallel = 0;
    let sum = 0;
    let signed = 0;
    for (let i = 0; i < 3; i += 1) {
      const column = [M[i], M[3 + i], M[6 + i]];
      if (column.every((v, j) => j === i || Math.abs(v) < 1e-9)) parallel += 1;
      const axis = [0, 1, 2].map((k) => column[0] * lattice[0][k] + column[1] * lattice[1][k] + column[2] * lattice[2][k]);
      const cell = lattice[i];
      const cos = (axis[0] * cell[0] + axis[1] * cell[1] + axis[2] * cell[2]) / (Math.hypot(...axis) * Math.hypot(...cell));
      sum += Math.abs(cos);
      signed += cos;
    }
    return { parallel, sum, signed };
  };
  let best = { R: null, ...score(IDENTITY) };
  const seen = new Set([IDENTITY.join(',')]);
  for (const rotation of candidates) {
    if (!isIntegral(rotation)) continue;
    const R = rounded(rotation);
    const key = R.join(',');
    if (seen.has(key) || Math.abs(det3(R) - 1) > 1e-6) continue;
    seen.add(key);
    const s = score(inverse3(R));
    // A turn that lines up no axis at all is no better than moyo's.
    const better = s.parallel > best.parallel || (s.parallel === best.parallel && s.parallel > 0
      && (s.sum > best.sum + 1e-6 || (s.sum > best.sum - 1e-6 && s.signed > best.signed + 1e-6)));
    if (better) best = { R, ...s };
  }
  return best.R ? mul3(best.R, P) : P;
}

/**
 * Whether W is a 3-fold rotation about [111] or a sign variant of it - x, y, z
 * permuted cyclically, with signs - as in rhombohedral axes.
 * @param {number[]} W row-major
 */
function isRhombohedralThreefold(W) {
  const trace = W[0] + W[4] + W[8];
  if (Math.abs(det3(W) - 1) > 1e-6 || Math.abs(trace) > 1e-6) return false;
  // trace 0 and det 1: a 3-fold; signed permutation: about a body diagonal.
  return [0, 1, 2].every((i) => [W[3 * i], W[3 * i + 1], W[3 * i + 2]].filter((v) => Math.abs(v) > 1e-6)
    .every((v, _k, all) => all.length === 1 && Math.abs(Math.abs(v) - 1) < 1e-6));
}

/** 3+ about [001] in hexagonal axes: -y, x-y, z. */
const HEXAGONAL_THREEFOLD = [0, -1, 0, 1, -1, 0, 0, 0, 1];

/**
 * Whether the cell is in rhombohedral axes, or is an n1×n2×n3 supercell of a
 * cell in them: its axes divided by the largest n_i that leave lattice
 * vectors (axisDivisions) span a third of the R lattice's hexagonal cell,
 * |det(P diag(1/n))| = 1/3 - its primitive cell - with the lattice's 3-fold
 * (3+ about the hexagonal c, which P's frame is in) along [111] or a sign
 * variant of it there. Read from P, not from the cell's rotations: a 2×1×1
 * supercell keeps no 3-fold. The n_i, or null.
 * @param {number[] | null | undefined} P x_conv = P x, row-major
 * @param {SeitzOperation[]} operations the cell's true ones (their pure translations divide the axes)
 * @returns {number[] | null}
 */
export function rhombohedralDivisions(P, operations) {
  if (!P || P.length !== 9 || !P.every(Number.isFinite)) return null;
  const divisions = axisDivisions(groupOf(operations ?? []).centrings);
  const M = mul3(P, [1 / divisions[0], 0, 0, 0, 1 / divisions[1], 0, 0, 0, 1 / divisions[2]]);
  if (Math.abs(Math.abs(det3(M)) - 1 / 3) > 1e-6) return null;
  const W = mul3(inverse3(M), mul3(HEXAGONAL_THREEFOLD, M));
  return isIntegral(W) && isRhombohedralThreefold(rounded(W)) ? divisions : null;
}

/**
 * Whether the cell itself is a conventional cell of its group: the same
 * setting in its own axes (cellFrame), not a supercell of one, with the
 * group's elements where the standard cell has them (`origin` 'same'). Moyo's
 * standard cell may still differ from it - turned, its axes swapped by a map
 * of the group onto itself (Pban), its atoms symmetrised - which is why the
 * cell on screen is not "displayed" as it (isConventionalCellDisplayed); the
 * elements are drawn in it as it is, without asking (MoyoWASM.js).
 * @param {CellFrame | null | undefined} frame cellFrame's
 * @returns {boolean}
 */
export function isConventionalCellOfGroup(frame) {
  const P = frame?.conventional;
  if (!P || frame.setting !== 'same' || frame.origin !== 'same') return false;
  return !(frame.divisions && Math.abs(det3(P)) > 1 + 1e-6);
}

/**
 * What the cell on screen is, next to its conventional cell, as a phrase that
 * follows "This structure is": "a 2×2×1 supercell of the conventional cell",
 * "a primitive cell of the centred lattice", ...
 * @param {CellFrame | null} frame cellFrame's
 * @param {SeitzOperation[]} operations the cell's true ones
 * @returns {string}
 */
export function describeCell(frame, operations) {
  const P = frame?.conventional ?? null;
  if (!P) return 'not in the conventional setting';
  const det = Math.abs(det3(P));
  if (frame.setting === 'same') {
    if (isConventionalCellOfGroup(frame)) return 'a conventional cell of its group';
    if (frame.divisions && det > 1 + 1e-6) return `a ${frame.divisions.join('×')} supercell of the conventional cell`;
    return 'the conventional cell with its origin elsewhere';
  }
  // The International Tables' rhombohedral axes (a third of an R lattice's
  // hexagonal cell, the 3-fold along its [111]), or a supercell of that cell:
  // named from it, not as a fraction or multiple of the hexagonal cell.
  const rhombohedral = rhombohedralDivisions(P, operations);
  if (rhombohedral) {
    return rhombohedral.every((n) => n === 1)
      ? 'in rhombohedral axes (the primitive cell of its R lattice)'
      : `a ${rhombohedral.join('×')} supercell of the rhombohedral cell (rhombohedral axes)`;
  }
  // Column i is where this cell's axis i lands in the conventional cell.
  const columns = [0, 1, 2].map((i) => [P[i], P[3 + i], P[6 + i]]);
  const whole = P.every((v) => Math.abs(v - Math.round(v)) < 1e-6);
  const axisAligned = whole && columns.every((c) => c.filter((v) => Math.abs(v) > 1e-6).length === 1);
  const ratio = (x) => (Math.abs(x - Math.round(x)) < 1e-3 ? String(Math.round(x)) : x.toFixed(2));
  if (axisAligned && det > 1.5) {
    return `a ${columns.map((c) => Math.round(Math.max(...c.map(Math.abs)))).join('×')} supercell of the conventional cell`;
  }
  if (det > 1.01) return `a supercell, ${ratio(det)} times the conventional cell`;
  if (det < 0.99) {
    const translations = (operations ?? []).some((op) => isIdentity(op.rotation)
      && op.translation.some((t) => Math.abs(t - Math.round(t)) > 1e-6));
    return translations
      ? `a cell 1/${ratio(1 / det)} the size of the conventional one`
      : 'a primitive cell of the centred lattice';
  }
  // Not known to keep the setting (no frame data to tell): a rotation of the
  // crystal as P still only moves the origin.
  const isSymmetry = frame.setting === null
    && (operations ?? []).some((op) => op.rotation.every((v, k) => Math.abs(v - P[k]) < 1e-6));
  if (axisAligned && (P.every((v, k) => v === IDENTITY[k]) || isSymmetry)) {
    return 'the conventional cell with its origin elsewhere';
  }
  if (axisAligned) return 'the conventional cell with its axes in another order or direction';
  return 'not in the conventional setting';
}
