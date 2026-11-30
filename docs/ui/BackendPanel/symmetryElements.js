// symmetryElements.js
//
// The symmetry ELEMENTS of a space group - the mirror and glide planes,
// rotation and screw axes, inversion centres and rotoinversion points that a
// space-group diagram draws - worked out from its symmetry OPERATIONS.
//
// Every operation (W, w) has a geometric element: the set of points it leaves
// fixed once its intrinsic (screw or glide) translation is taken off.
//
//   type      from det(W) and trace(W): 1, 2, 3, 4, 6 (proper) and
//             -1, m (= -2), -3, -4, -6 (improper)
//   intrinsic w_intr = (1/k) sum_{j<k} W^j w, k the order of W. Along the
//             axis for a rotation (the screw part), in the plane for a
//             reflection (the glide part), zero for the rest.
//   location  the solutions of (I - W) x = w - w_intr: a line, a plane or a
//             point.
//
// One coset representative per operation is not enough to draw a cell's worth
// of elements: a 2-fold axis at x = 0 and another at x = 1/2 are the same
// operation combined with different lattice translations. So every operation
// is combined with a box of lattice translations t, every result that meets
// the unit cell is clipped to it, and the duplicates - the same element type on
// the same geometric locus - are merged. A line carrying a 2 and a parallel
// line carrying a 2_1 are different loci, so they stay apart.
//
// Pure arithmetic: no DOM and no three.js, so node can import it
// (tools/unittest/symmetryelements.test.mjs). Everything is in FRACTIONAL
// coordinates of the cell the operations are expressed in; the render module
// pushes the finished geometry through the lattice. The Symmetry panel
// normally hands this the conventional cell's operations (see MoyoWASM.js),
// which is also what the glide letters and axis directions are named against.
// Asked to draw in the cell on screen instead (a supercell, a primitive cell
// of a centred lattice, another setting), it hands that cell's own operations
// - a supercell's extra lattice translations among them, which come out as
// centring vectors and so tile the elements through it - with the map to the
// conventional cell. Directions and positions are in the cell's own axes, and
// so are the glide letters of another setting of the same lattice (Pbnm's
// b ⊥ [100]); a supercell that divides into conventional cells reads them in
// such a cell with the axes on screen, any other cell in the conventional
// cell (letterAxes, letterFrames). Each plane also carries its conventional
// cell's letter, which the symbol is written in.

/**
 * A Seitz operation in the cell's fractional coordinates.
 * `rotation` is a flat ROW-major 3x3 integer matrix: x' = W x + w.
 * moyo serialises column-major; rowMajorOperations() converts.
 * @typedef {{rotation: number[], translation: number[]}} SeitzOperation
 */

/**
 * @typedef {object} SymmetryElement
 * @property {string} id           unique key of this element in this cell
 * @property {string} classKey     shared by the lattice translates of one element
 * @property {'planes'|'axes'|'inversion'} family
 * @property {'mirror'|'glide'|'rotation'|'screw'|'inversion'|'rotoinversion'} kind
 * @property {string} symbol       ASCII: m a b c n d e g g_1 g_2, 2 2_1 3 3_1 ... 6_5, -1 -3 -4 -6
 * @property {string} label        display form: subscripted screws (2₁) and cubic general glides (g₁)
 * @property {number} order        n of the n-fold axis (2 for planes and -1)
 * @property {number} screw        screw index (0 for a pure rotation)
 * @property {number[]|null} glide canonical glide vector (planes; zero for m)
 * @property {number[][]|null} glides every glide the plane's letter names, the
 *   first equal to `glide`: two for the double glide plane e (a/2 and b/2, or
 *   c/2 and (a+b)/2), one otherwise; null for axes and points
 * @property {string|null} conventionalSymbol a plane's letter read in the
 *   conventional cell, the one the space-group symbol is written in: `symbol`
 *   unless the cell is another setting whose own axes name it differently, or
 *   a supercell read in a conventional cell with the axes on screen while the
 *   conventional cell has them turned (letterAxes); null for axes and points
 * @property {number[]|null} direction integer axis direction, or the plane
 *   normal as a lattice direction; null for -1
 * @property {{h: number[], d: number}|null} plane  h . x = d (planes)
 * @property {number[]} point      the inversion point (points); a point on the
 *   locus otherwise
 * @property {number[][]|null} segment  the axis clipped to the cell (axes and
 *   rotoinversions), fractional end points
 * @property {number[][]|null} polygon  the plane clipped to the cell (planes),
 *   fractional vertices in order around the polygon
 * @property {string} locus        where, e.g. "x=¼, y=0", "y=¼", "(0, 0, 0)"
 * @property {string} text         symbol + direction + locus, e.g.
 *   "2₁ ∥ [001] at x=¼, y=0"
 * @property {boolean} centre     a -3 whose point is also the inversion centre
 *   there (always, for -3): the -1 is folded into it rather than listed apart
 * @property {boolean} centreOnly a -3 whose axis only grazes the cell at its
 *   point: just the centre is drawn there (its segment is null)
 * @property {string[]} operations the operations the element carries, in xyz
 *   form with their translation reduced along the element
 */

/** Fractional tolerance for "on the boundary" and for merging duplicates. */
const EPS = 1e-6;

/** A clipped axis shorter than this (fractional, per unit of its direction) only touches the cell. */
const MIN_SEGMENT = 1e-4;

/** A clipped plane of smaller area (fractional) only touches the cell. */
const MIN_AREA = 1e-6;

/** Element order by rotation type. Rotoinversions: -3 and -6 are order 6. */
const ORDER = { 1: 1, 2: 2, 3: 3, 4: 4, 6: 6, '-1': 2, '-2': 2, '-3': 6, '-4': 4, '-6': 6 };

const SUBSCRIPT = ['₀', '₁', '₂', '₃', '₄', '₅', '₆'];
const AXIS_NAMES = ['x', 'y', 'z'];
const GLIDE_AXIAL = ['a', 'b', 'c'];
const FAMILY_ORDER = { planes: 0, axes: 1, inversion: 2 };

// ---------------------------------------------------------------------------
// Small linear algebra on flat row-major 3x3 matrices
// ---------------------------------------------------------------------------

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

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
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function det3(m) {
  return m[0] * (m[4] * m[8] - m[5] * m[7])
    - m[1] * (m[3] * m[8] - m[5] * m[6])
    + m[2] * (m[3] * m[7] - m[4] * m[6]);
}

function row(m, i) { return [m[3 * i], m[3 * i + 1], m[3 * i + 2]]; }
function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function scale3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function norm3(a) { return Math.hypot(a[0], a[1], a[2]); }

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/** Inverse of an invertible 3x3 (adjugate over determinant). */
function inverse3(m) {
  const d = det3(m);
  return [
    (m[4] * m[8] - m[5] * m[7]) / d, (m[2] * m[7] - m[1] * m[8]) / d, (m[1] * m[5] - m[2] * m[4]) / d,
    (m[5] * m[6] - m[3] * m[8]) / d, (m[0] * m[8] - m[2] * m[6]) / d, (m[2] * m[3] - m[0] * m[5]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d, (m[1] * m[6] - m[0] * m[7]) / d, (m[0] * m[4] - m[1] * m[3]) / d,
  ];
}

/** [min, max] of c . x over the unit cube, its faces moved out by `widen` (per axis, fractional). */
function cubeRange(c, widen = null) {
  let lo = 0;
  let hi = 0;
  c.forEach((v, i) => {
    if (v < 0) lo += v;
    else hi += v;
    if (widen) {
      lo -= Math.abs(v) * widen[i];
      hi += Math.abs(v) * widen[i];
    }
  });
  return [lo, hi];
}

/** The integers in [lo, hi], widened by the boundary tolerance. */
function integersIn(lo, hi) {
  const out = [];
  for (let n = Math.ceil(lo - 1e-4); n <= Math.floor(hi + 1e-4); n += 1) out.push(n);
  return out;
}

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) [x, y] = [y, x % y];
  return x;
}

/** [g, x, y] with a x + b y = g = gcd(a, b) >= 0 (integers). */
function extendedGcd(a, b) {
  let [r0, r1] = [a, b];
  let [x0, x1] = [1, 0];
  let [y0, y1] = [0, 1];
  while (r1 !== 0) {
    const q = Math.trunc(r0 / r1);
    [r0, r1] = [r1, r0 - q * r1];
    [x0, x1] = [x1, x0 - q * x1];
    [y0, y1] = [y1, y0 - q * y1];
  }
  return r0 < 0 ? [-r0, -x0, -y0] : [r0, x0, y0];
}

/** An integer vector divided by its gcd, first non-zero component positive. */
function primitiveDirection(v) {
  const ints = v.map((c) => Math.round(c));
  const g = ints.reduce((acc, c) => gcd(acc, c), 0) || 1;
  const first = ints.find((c) => c !== 0) ?? 1;
  const sign = first < 0 ? -1 : 1;
  return ints.map((c) => (c / g) * sign + 0);
}

/** Two rows of an integer rank-2 matrix that are independent, and their cross product. */
function independentRows(m) {
  for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
    const c = cross3(row(m, i), row(m, j));
    if (Math.abs(c[0]) + Math.abs(c[1]) + Math.abs(c[2]) > 0.5) return { i, j, cross: c };
  }
  return null;
}

/** Positive remainder in [0, 1), with values a hair below an integer folded to 0. */
function mod1(x) {
  const r = x - Math.floor(x);
  return r > 1 - EPS ? 0 : r + 0;
}

function nearlyInteger(x, tol = 1e-4) {
  return Math.abs(x - Math.round(x)) < tol;
}

/** Round for a dedup key: well inside EPS, well outside float noise. */
function keyNum(x) {
  return String(Math.round(x * 1e5) + 0);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const VULGAR = {
  '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/6': '⅙', '5/6': '⅚',
  '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞',
};

/** The denominators of a cell's coordinates: a group's own, and those an n×n×n supercell divides them into. */
const CRYSTALLOGRAPHIC_DENOMINATORS = new Set([1, 2, 3, 4, 6, 8, 12, 24]);
const DENOMINATORS = [...Array.from({ length: 24 }, (_, i) => i + 1), 36, 48, 72];

/** Whether p/q in lowest terms is a short exact decimal that is no binary fraction: q = 2^a 5^b, b >= 1. */
function decimalDenominator(q) {
  let rest = q;
  while (rest % 2 === 0) rest /= 2;
  if (rest % 5 !== 0) return false;
  while (rest % 5 === 0) rest /= 5;
  return rest === 1;
}

/**
 * A coordinate as a fraction - ½, ¼, 1/12 - when it is one with a small
 * denominator, else a short decimal. One rule, on the fraction in lowest
 * terms p/q (q one of 1-24, 36, 48, 72):
 *
 *   - q one of the tables' own denominators (1, 2, 3, 4, 6, 8, 12, 24): read
 *     through the noise a symmetry search leaves on its translations (1e-4);
 *   - any other q - 1/9 and 1/18 of a 3×1×1 supercell, 1/16 of a 2×2×2 one,
 *     1/15 - only when exact but for float rounding (1e-7), so an
 *     arbitrary decimal is not passed off as one (an origin really at
 *     z = 0.13636 is no 3/22; the Symmetry card's operations are made exact
 *     first, idealOperations, so a supercell's ninths are exact);
 *   - but a q of the form 2^a 5^b with b >= 1 (5, 10, 20, 40, ...) is written
 *     as the exact decimal it is: 0.1, 0.6, 0.55 (an origin moved by a
 *     tenth), whichever multiple of q the value was found with;
 *   - no such q: a decimal to four places.
 * @param {number} x
 * @param {{unicode?: boolean}} [options] unicode: vulgar-fraction glyphs (½)
 *   rather than "1/2"
 * @returns {string}
 */
export function formatFraction(x, { unicode = true } = {}) {
  if (Math.abs(x) <= 1e-4) return '0';
  for (const den of DENOMINATORS) {
    const num = Math.round(x * den);
    // Lowest terms only: the rule below reads the reduced denominator, and a
    // fraction that reduces was already tried at its own (smaller) one.
    if (gcd(num, den) !== 1) continue;
    if (Math.abs(num / den - x) > (CRYSTALLOGRAPHIC_DENOMINATORS.has(den) ? 1e-4 : 1e-7)) continue;
    if (den === 1) return `${num}`;
    if (decimalDenominator(den)) return String(Number((num / den).toFixed(6)));
    const plain = `${Math.abs(num)}/${den}`;
    return (num < 0 ? '-' : '') + (unicode ? (VULGAR[plain] ?? plain) : plain);
  }
  return String(Number(x.toFixed(4)));
}

/** "[1-10]" for a direction. */
export function formatDirection(v) {
  return `[${v.map((c) => String(c)).join('')}]`;
}

/** "-x+y+1/2" for one row of an operation in xyz notation. */
function xyzComponent(rowValues, shift) {
  let out = '';
  rowValues.forEach((c, j) => {
    if (c === 0) return;
    const name = AXIS_NAMES[j];
    const mag = Math.abs(c) === 1 ? name : `${Math.abs(c)}${name}`;
    out += c < 0 ? `-${mag}` : (out ? `+${mag}` : mag);
  });
  // A shift that is written as 0 is left out, rather than giving "y0" or
  // "x+0": the same reading as every other number shown.
  const f = Math.abs(shift) > EPS ? formatFraction(shift, { unicode: false }) : '0';
  if (f !== '0') out += f.startsWith('-') ? f : (out ? `+${f}` : f);
  return out || '0';
}

/**
 * An operation in the usual xyz notation, e.g. "-y+1/2,x,z+1/4".
 * @param {number[]} rotation row-major
 * @param {number[]} translation
 * @returns {string}
 */
export function operationToXyz(rotation, translation) {
  return [0, 1, 2].map((i) => xyzComponent(row(rotation, i), translation[i])).join(',');
}

/** "x−y" style left-hand side of a plane equation. */
function linearForm(h) {
  let out = '';
  h.forEach((c, j) => {
    if (c === 0) return;
    const mag = Math.abs(c) === 1 ? AXIS_NAMES[j] : `${Math.abs(c)}${AXIS_NAMES[j]}`;
    out += c < 0 ? `-${mag}` : (out ? `+${mag}` : mag);
  });
  return out;
}

/** "(0, ½, 0)" */
function formatPoint(p) {
  return `(${p.map((c) => formatFraction(c)).join(', ')})`;
}

/**
 * Where a line is. An axial line names its two fixed coordinates ("x=¼, y=0");
 * any other is written as its points in terms of one free coordinate, the way
 * the tables write it ("x, x+½, x").
 */
function formatLine(direction, point) {
  const nonzero = direction.map((c, i) => (c !== 0 ? i : -1)).filter((i) => i >= 0);
  if (nonzero.length === 1) {
    return [0, 1, 2].filter((i) => i !== nonzero[0])
      .map((i) => `${AXIS_NAMES[i]}=${formatFraction(point[i])}`).join(', ');
  }
  const free = lineParameterIndex(direction);
  const name = AXIS_NAMES[free];
  return [0, 1, 2].map((i) => {
    if (direction[i] === 0) return formatFraction(point[i]);
    const ratio = direction[i] / direction[free];
    const offset = point[i] - ratio * point[free];
    let coeff;
    if (Math.abs(ratio - 1) < EPS) coeff = name;
    else if (Math.abs(ratio + 1) < EPS) coeff = `-${name}`;
    else coeff = `${formatFraction(ratio)}${name}`;
    const f = Math.abs(offset) < EPS ? '0' : formatFraction(offset);
    if (f === '0') return coeff;
    return f.startsWith('-') ? `${coeff}${f}` : `${coeff}+${f}`;
  }).join(', ');
}

function formatPlane(h, d) {
  const nonzero = h.filter((c) => c !== 0);
  if (nonzero.length === 1 && Math.abs(nonzero[0]) === 1) {
    const i = h.findIndex((c) => c !== 0);
    return `${AXIS_NAMES[i]}=${formatFraction(d * h[i])}`;
  }
  return `${linearForm(h)}=${formatFraction(d)}`;
}

function screwLabel(order, screw) {
  return screw ? `${order}${SUBSCRIPT[screw]}` : String(order);
}

/** A plane's letter as written: g_1 -> g₁. */
function letterLabel(letter) {
  return letter.replace(/_(\d)/, (_, d) => SUBSCRIPT[Number(d)]);
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

/**
 * moyo's operations (column-major rotations, as serialised by nalgebra) in the
 * row-major form everything here reads.
 * @param {Array<{rotation: number[], translation: number[]}>} operations
 * @returns {SeitzOperation[]}
 */
export function rowMajorOperations(operations) {
  return (operations ?? []).map((op) => {
    const m = op.rotation;
    return {
      rotation: [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]].map((v) => Math.round(v)),
      translation: [...op.translation],
    };
  });
}

/**
 * The rotation type of W: 1, 2, 3, 4, 6 for a proper rotation, -1, -2 (a
 * mirror), -3, -4, -6 for an improper one; null for a matrix that is not a
 * crystallographic rotation. Determinant and trace alone would let through
 * matrices that are none - a shear has det 1 and trace 3 - so W must also
 * return to the identity after as many steps as its type says.
 * @param {number[]} W row-major
 * @returns {number|null}
 */
export function rotationType(W) {
  if (!W || W.length !== 9 || !W.every((v) => nearlyInteger(v, 1e-6))) return null;
  const det = Math.round(det3(W));
  const trace = Math.round(W[0] + W[4] + W[8]);
  let type = null;
  if (det === 1) type = ({ 3: 1, '-1': 2, 0: 3, 1: 4, 2: 6 })[trace] ?? null;
  else if (det === -1) type = ({ '-3': -1, 1: -2, 0: -3, '-1': -4, '-2': -6 })[trace] ?? null;
  if (type === null) return null;
  let power = W;
  for (let k = 1; k < ORDER[type]; k += 1) power = mul3(power, W);
  return power.every((v, k) => Math.abs(v - IDENTITY[k]) < 1e-6) ? type : null;
}

/** The metric G = L L^T of a cell with rows a, b, c, flat row-major. */
function metricOf(lattice) {
  return [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => dot3(lattice[i], lattice[j])));
}

/**
 * Whether W (row-major, fractional, in the cell's basis) is an isometry of
 * the metric G: an integer matrix with det W = ±1 and W^T G W = G, each entry
 * within `tolerance` relative to sqrt(G_ii G_jj).
 */
function isIsometry(W, G, tolerance) {
  if (W?.length !== 9 || !W.every((v) => nearlyInteger(v, 1e-6))) return false;
  if (Math.abs(Math.abs(det3(W)) - 1) > 1e-6) return false;
  const transposed = [W[0], W[3], W[6], W[1], W[4], W[7], W[2], W[5], W[8]];
  const image = mul3(transposed, mul3(G, W));
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      const scale = Math.sqrt(Math.abs(G[4 * i] * G[4 * j])) || 1;
      if (Math.abs(image[3 * i + j] - G[3 * i + j]) > tolerance * scale) return false;
    }
  }
  return true;
}

/**
 * The operations that are symmetries of the cell's lattice at all: those whose
 * rotation W (row-major, fractional, in the cell's basis) has det W = ±1 and
 * keeps the metric, W^T G W = G with G = L L^T (L: rows a, b, c), within a
 * relative tolerance. A symmetry search can hand back rounded matrices that
 * are none for a cell whose lattice lacks part of the crystal's symmetry (a
 * 3×2×1 supercell of a hexagonal crystal): singular ones, det ±2, or
 * unimodular ones that are no isometry ([-1,0,0, -2,1,0, 0,0,-1] is even an
 * involution). Filter them out before conventionalTransform and
 * symmetryElementsInCell, or the elements of operations the crystal does not
 * have are drawn.
 * @param {SeitzOperation[]} operations row-major
 * @param {number[][]} lattice rows a, b, c of the cell (Cartesian)
 * @param {{tolerance?: number}} [options] tolerance: relative, on each entry
 *   of the metric (default 1e-2; a wrong matrix misses by order 1)
 * @returns {SeitzOperation[]}
 */
export function isometryOperations(operations, lattice, { tolerance = 1e-2 } = {}) {
  const list = operations ?? [];
  if (!lattice || lattice.length !== 3) return [...list];
  const G = metricOf(lattice);
  return list.filter(({ rotation }) => isIsometry(rotation, G, tolerance));
}

// ---------------------------------------------------------------------------
// Ideal operations: the exact group behind a relaxed structure's operations
// ---------------------------------------------------------------------------

/** The most a cell axis is divided into by the pure translations idealOperations reads (a 48×1×1 supercell). */
const MAX_CELL_DIVISION = 48;

/** The finest grid idealOperations trusts: finer, and noise could round to the wrong point. */
const MAX_GRID = 24 * MAX_CELL_DIVISION * 8;

function lcm(a, b) {
  return (a / gcd(a, b)) * b;
}

/** The adjugate of a 3x3 (row-major): integers for an integer matrix, A adj(A) = det(A) I. */
function adjugate3(m) {
  return [
    m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
  ];
}

/** The smallest q <= max with x within tol of a multiple of 1/q, or 0 when there is none. */
function denominatorWithin(x, tol, max) {
  for (let q = 1; q <= max; q += 1) {
    if (Math.abs(x - Math.round(x * q) / q) <= tol) return q;
  }
  return 0;
}

/**
 * What idealOperations needs of a rotation W, whatever the translation.
 * @typedef {{type: number | null, IminusW: number[], rank: number, S: number[] | null}} RotationParts
 */

/**
 * @param {number[]} W integer, row-major
 * @returns {RotationParts} S = sum of W^j, j < order, for the intrinsic part
 */
function rotationParts(W) {
  const type = rotationType(W);
  const IminusW = IDENTITY.map((v, k) => v - W[k] + 0);
  if (type === null) return { type, IminusW, rank: rank3(IminusW), S: null };
  let S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let power = IDENTITY;
  for (let j = 0; j < ORDER[type]; j += 1) {
    S = S.map((v, k) => v + power[k]);
    power = mul3(power, W);
  }
  return { type, IminusW, rank: rank3(IminusW), S };
}

/** The rank of an integer 3x3: how many independent rows. */
function rank3(m) {
  if (det3(m) !== 0) return 3;
  const rows = [row(m, 0), row(m, 1), row(m, 2)];
  if (rows.some((p, i) => rows.some((q, j) => j > i && cross3(p, q).some((v) => v !== 0)))) return 2;
  return rows.some((p) => p.some((v) => v !== 0)) ? 1 : 0;
}

/**
 * Three equations a_k . s = b_k for an origin s (idealOperations) that is a
 * point of the elements themselves, so that for a structure with a rational
 * origin it is one of the special points of the tables (small denominators):
 * rows a_k of the integer matrices I - W, each with the matching component of
 * the operation's translation less its intrinsic (screw or glide) part, the
 * operation whose element is a point first (an inversion centre or a
 * rotoinversion point: s is that point), then an axis, then a plane, short
 * rows first. What no I - W sees (a polar axis: an origin moved along it
 * changes no operation) is completed by unit rows with b = 0, the one that
 * keeps |det A| least: s is then the axis's point where a coordinate whose
 * direction component is +/-1 is zero.
 * @param {{w: number[], info: RotationParts}[]} ops one per rotation: any
 *   will do, they differ by lattice translations
 * @returns {{A: number[], b: number[]}} A row-major, integer, invertible
 */
function originEquations(ops) {
  /** @type {{a: number[], b: number, rank: number, size: number}[]} */
  const candidates = [];
  for (const { w, info: { type, IminusW, rank, S } } of ops) {
    if (!rank || type === null) continue;
    const located = sub3(w, scale3(apply3(S, w), 1 / ORDER[type]));
    for (let i = 0; i < 3; i += 1) {
      const a = row(IminusW, i);
      const size = Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(a[2]);
      if (size) candidates.push({ a, b: located[i], rank, size });
    }
  }
  candidates.sort((p, q) => (q.rank - p.rank) || (p.size - q.size));
  /** @type {number[][]} */
  const rows = [];
  /** @type {number[]} */
  const values = [];
  const independent = (a) => {
    if (rows.length === 0) return true;
    if (rows.length === 1) return cross3(rows[0], a).some((v) => v !== 0);
    return det3([...rows[0], ...rows[1], ...a]) !== 0;
  };
  for (const { a, b } of candidates) {
    if (rows.length === 3) break;
    if (independent(a)) {
      rows.push(a);
      values.push(b);
    }
  }
  while (rows.length < 3) {
    const units = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].filter(independent);
    // Two rows: the unit row's determinant is the kernel's component there.
    const weight = (e) => (rows.length === 2 ? Math.abs(det3([...rows[0], ...rows[1], ...e])) : 0);
    units.sort((p, q) => weight(p) - weight(q));
    rows.push(units[0]);
    values.push(0);
  }
  return { A: rows.flat(), b: values };
}

/**
 * The operations of a relaxed or rounded structure made exact: the group the
 * idealised structure has, in the same cell, with the same origin up to the
 * noise.
 *
 * A symmetry search on a structure that is not exact - relaxed, noisy, its
 * coordinates given to four decimals - finds the right rotations but
 * translations off by up to the tolerance (1e-6 to 1e-3 of a cell edge):
 * moyo's operations are an exact group seen from an origin that is off by
 * that much, w = w0 + (I - W) s with every w0 a rational of small denominator.
 * The elements of such operations are off by as much, which the cell's faces
 * cannot tolerate: an inversion centre at x = -2e-6 is not on the face x = 0,
 * so only its copy at x = 1 - 2e-6 is drawn, and planes graze cell edges.
 *
 * So the common origin s is taken out and what is left rounded to the grid
 * of the cell's denominators - 24, the tables' (halves, thirds, quarters,
 * sixths, eighths), times what the pure translations divide the cell into (a
 * 3×1×1 supercell's thirds) and the denominators solving for s brings in: s
 * is a point of the elements, solving three of the equations (I - W) s = w -
 * w_intr (originEquations), so every operation's remainder w - (I - W) s is
 * on that grid, exactly. Then s itself goes onto the cell's own grid in every
 * direction where that moves it by no more than the tolerance (idealOrigin).
 * A structure whose origin is a rational point gets exactly the elements of
 * the ideal one; one whose origin really is elsewhere (moved on purpose, or
 * along a polar axis, which no operation sees) keeps that offset in the
 * coordinates it shows - exact in the directions where it is rational - and
 * its elements are exact relative to each other: a 4-fold and the 2-fold it
 * contains on one line, glides and screws exactly a half or a quarter.
 *
 * The operations come back unchanged when they are not an exact group up to
 * a common origin within the tolerance (a remainder off the grid by more than
 * a quarter of a step or by more than the tolerance), when a pure translation
 * is no fraction of the cell with a denominator up to 48, or when a rotation
 * is not an integer matrix. Exact rational operations come back as they are.
 * @param {SeitzOperation[]} operations row-major, the cell's
 * @param {number[][]} lattice rows a, b, c of the cell (Cartesian, Å)
 * @param {number} tolerance Å, the symmetry search's
 * @returns {SeitzOperation[]}
 */
export function idealOperations(operations, lattice, tolerance) {
  return idealise(operations, lattice, tolerance).operations;
}

/**
 * idealOperations, with what the element finder needs to know besides.
 * @typedef {object} Idealised
 * @property {SeitzOperation[]} operations
 * @property {number} grid the grid positions are on, per cell edge: 24 times
 *   what the pure translations divide it into (24 when that is not known)
 * @property {number} moved Å, the most an operation's translation changed
 *   (modulo the lattice); 0 when they came back as they are
 */

/**
 * @param {SeitzOperation[]} operations
 * @param {number[][]} lattice
 * @param {number} tolerance
 * @returns {Idealised}
 */
function idealise(operations, lattice, tolerance) {
  const list = operations ?? [];
  /** @type {Idealised} */
  const unchanged = { operations: list, grid: 24, moved: 0 };
  if (!list.length || lattice?.length !== 3 || !(tolerance > 0)) return unchanged;
  const lengths = lattice.map((r) => norm3(r));
  if (!lengths.every((l) => Number.isFinite(l) && l > 0)) return unchanged;
  const integral = ({ rotation, translation }) => rotation?.length === 9 && translation?.length === 3
    && rotation.every((v) => nearlyInteger(v, 1e-6)) && translation.every(Number.isFinite);
  if (!list.every(integral)) return unchanged;
  // What depends on the rotation alone, once per rotation (a supercell has
  // hundreds of operations per rotation).
  /** @type {Map<string, RotationParts>} */
  const byRotation = new Map();
  const ops = list.map(({ rotation, translation }) => {
    const W = rotation.map((v) => Math.round(v) + 0);
    const key = W.join();
    let info = byRotation.get(key);
    if (!info) {
      info = rotationParts(W);
      byRotation.set(key, info);
    }
    return { W, w: translation, info };
  });
  // How far the tolerance reaches along each axis, in fractions of it.
  const reach = lengths.map((l) => tolerance / l);
  const cartesian = (v) => norm3([0, 1, 2].map((k) => v[0] * lattice[0][k] + v[1] * lattice[1][k] + v[2] * lattice[2][k]));

  let divisions = 1;
  for (const { W, w } of ops) {
    if (W.some((v, k) => v !== IDENTITY[k])) continue;
    for (let i = 0; i < 3; i += 1) {
      const q = denominatorWithin(w[i], reach[i], MAX_CELL_DIVISION);
      if (!q) return unchanged;
      divisions = lcm(divisions, q);
    }
  }
  if (divisions > MAX_CELL_DIVISION) return unchanged;
  const natural = 24 * divisions;
  /** @type {Idealised} */
  const asGiven = { operations: list, grid: natural, moved: 0 };

  /** @type {Map<RotationParts, {w: number[], info: RotationParts}>} */
  const firstOf = new Map();
  for (const op of ops) if (!firstOf.has(op.info)) firstOf.set(op.info, op);
  const { A, b } = originEquations([...firstOf.values()]);
  const det = Math.round(det3(A));
  if (!det) return asGiven;
  const adjugate = adjugate3(A);
  let extra = 1;
  for (const v of adjugate) extra = lcm(extra, Math.abs(det) / gcd(v, det));
  const grid = 24 * divisions * extra;
  if (grid > MAX_GRID) return asGiven;
  const origin = apply3(adjugate, b).map((v) => v / det);

  /** @type {({IminusW: number[], rest: number[]} | null)[]} */
  const parts = [];
  for (const { w, info: { type, IminusW } } of ops) {
    // No crystallographic rotation (a shear): no element either
    // (symmetryElementsInCell skips it), so it is left as it is.
    if (type === null) {
      parts.push(null);
      continue;
    }
    const remainder = sub3(w, apply3(IminusW, origin));
    const rest = remainder.map((v) => Math.round(v * grid) / grid);
    const off = sub3(remainder, rest);
    if (off.some((v) => Math.abs(v) > 0.25 / grid) || cartesian(off) > tolerance) return asGiven;
    parts.push({ IminusW, rest });
  }

  const kept = [...byRotation.values()].filter((info) => info.type !== null).map((info) => info.IminusW);
  const shift = idealOrigin(kept, origin, natural, lattice, tolerance);
  const exact = shift.grid ? lcm(grid, shift.grid) : 0;
  let moved = 0;
  const ideal = list.map((op, n) => {
    if (!parts[n]) return op;
    const { IminusW, rest } = parts[n];
    let translation = add3(rest, apply3(IminusW, shift.point));
    // A rational origin makes every translation a grid point: written as the
    // nearest double to it, as an exact operation's is.
    if (exact && exact <= MAX_GRID * 64) translation = translation.map((v) => Math.round(v * exact) / exact + 0);
    moved = Math.max(moved, cartesian(sub3(translation, op.translation).map((v) => v - Math.round(v))));
    return { ...op, translation };
  });
  return { operations: ideal, grid: natural, moved };
}

/**
 * Where idealOperations puts the common origin s: every direction in which
 * the structure's origin is a rational point is moved onto the cell's own
 * grid (1/24 of a cell edge times its divisions), and no other. A direction
 * is a linear form a . s with small integer a that the operations see - in
 * the row space of the matrices I - W (an origin moved along a polar axis
 * changes no operation): the cell axes x, y, z, the short forms across a
 * polar axis, the row itself when the operations see one direction only (a
 * cell that keeps just the mirror x + 2y = 0 of a hexagonal crystal), then
 * the short rows of the I - W (x - y, y - z: a plane's position). Longer
 * rows are no simplest form of anything and would only make more arbitrary
 * origins look rational. Each counts as rational when the planes a . x = const it moves
 * stay within half the tolerance, and within a tenth of the grid's step in
 * that direction: a symmetry search's origin for a relaxed structure is an
 * average over its atoms, off by a small part of the tolerance (under a
 * tenth, measured), while a steep form's grid is so fine that every origin
 * would seem rational. An origin moved along x by 0.137 keeps y and z exact;
 * one moved by a tenth of a cell, or anywhere off the grid, stays.
 *
 * When those directions are all there are - the structure's origin is a
 * rational point - s is solved exactly and `grid` says which grid every
 * translation is then on; otherwise s moves by the least that puts the
 * rational directions on the grid, and `grid` is 0. Either way no plane of
 * the operations moves by more than half the tolerance, or nothing moves.
 * @param {number[][]} IminusWs the operations' I - W, integer, one per rotation
 * @param {number[]} s an origin with every remainder on the grid (originEquations)
 * @param {number} natural the cell's own grid, 24 times its divisions
 * @param {number[][]} lattice rows a, b, c (Å)
 * @param {number} tolerance Å
 * @returns {{point: number[], grid: number}}
 */
function idealOrigin(IminusWs, s, natural, lattice, tolerance) {
  const size = (a) => Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(a[2]);
  /** @type {Map<string, number[]>} */
  const distinct = new Map();
  for (const M of IminusWs) {
    for (let i = 0; i < 3; i += 1) {
      const a = row(M, i);
      if (a.every((v) => v === 0)) continue;
      const g = a.reduce((acc, v) => gcd(acc, v), 0);
      const first = a.find((v) => v !== 0);
      const primitive = a.map((v) => (v / g) * Math.sign(first) + 0);
      distinct.set(primitive.join(), primitive);
    }
  }
  const rows = [...distinct.values()].sort((p, q) => size(p) - size(q));
  /** @type {number[][]} */
  const basis = [];
  const independentOf = (set, a) => {
    if (set.length === 0) return a.some((v) => v !== 0);
    if (set.length === 1) return cross3(set[0], a).some((v) => v !== 0);
    if (set.length === 2) return det3([...set[0], ...set[1], ...a]) !== 0;
    return false;
  };
  for (const a of rows) if (independentOf(basis, a)) basis.push(a);
  const rank = basis.length;
  if (!rank) return { point: [0, 0, 0], grid: natural };
  const polar = rank === 2 ? primitiveDirection(cross3(basis[0], basis[1])) : null;
  const seen = (a) => {
    if (rank === 3) return true;
    if (rank === 2) return dot3(a, polar) === 0;
    return !cross3(a, basis[0]).some((v) => v !== 0);
  };

  // a . f changes by |L^-1 a| per Å along the normal of the planes a . x = const.
  const inverse = inverse3(lattice.flat());
  const perAngstrom = (a) => norm3(apply3(inverse, a));
  // The simplest forms of what the operations see first: the cell axes, the
  // polar plane's basis, the one row of a cell that keeps reflections of one
  // orientation only (x + 2y of a √3×√3 cell's mirror); then short rows.
  const forms = [[1, 0, 0], [0, 1, 0], [0, 0, 1], ...(polar ? exactPlaneBasis(polar) : []), ...(rank === 1 ? basis : []),
    ...rows.filter((a) => size(a) <= 2)];
  /** @type {number[][]} */
  const chosen = [];
  /** @type {number[]} */
  const targets = [];
  for (const a of forms) {
    if (chosen.length === rank) break;
    if (!seen(a) || !independentOf(chosen, a)) continue;
    const value = dot3(a, s);
    const target = Math.round(value * natural) / natural;
    const step = 1 / (natural * perAngstrom(a));
    if (Math.abs(value - target) / perAngstrom(a) <= Math.min(tolerance / 2, step / 10)) {
      chosen.push(a);
      targets.push(target);
    }
  }
  if (!chosen.length) return { point: s, grid: 0 };

  /** @type {{point: number[], grid: number}} */
  let ideal;
  if (chosen.length === rank) {
    // A rational origin: solved exactly. Along what no operation sees it
    // stays (its component there enters no translation).
    const A = [...chosen];
    const b = [...targets];
    for (const e of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
      if (A.length === 3) break;
      if (!independentOf(A, e)) continue;
      A.push(e);
      b.push(dot3(e, s));
    }
    const flat = A.flat();
    const det = Math.round(det3(flat));
    ideal = { point: apply3(adjugate3(flat), b).map((v) => v / det), grid: natural * Math.abs(det) };
  } else {
    // Partly rational: the least move that puts the chosen directions on the
    // grid, delta = C^T (C C^T)^-1 (t - C s), C at most two rows here.
    const miss = chosen.map((a, k) => targets[k] - dot3(a, s));
    let delta;
    if (chosen.length === 1) {
      delta = scale3(chosen[0], miss[0] / dot3(chosen[0], chosen[0]));
    } else {
      const [p, q] = chosen;
      const pp = dot3(p, p);
      const pq = dot3(p, q);
      const qq = dot3(q, q);
      const d = pp * qq - pq * pq;
      const x = (qq * miss[0] - pq * miss[1]) / d;
      const y = (pp * miss[1] - pq * miss[0]) / d;
      delta = add3(scale3(p, x), scale3(q, y));
    }
    ideal = { point: add3(s, delta), grid: 0 };
  }
  // How far the operations' planes move (the polar component of the move
  // enters none): within half the tolerance, or the origin stays.
  const delta = sub3(ideal.point, s);
  const moved = Math.max(...rows.map((a) => Math.abs(dot3(a, delta)) / perAngstrom(a)));
  return moved <= tolerance / 2 ? ideal : { point: s, grid: 0 };
}

/**
 * The pure translations among the operations, reduced to [0,1): the lattice
 * centring vectors of the cell (just [0,0,0] for a primitive cell).
 * @param {SeitzOperation[]} operations
 * @returns {number[][]}
 */
export function centringVectors(operations) {
  /** @type {number[][]} */
  const out = [[0, 0, 0]];
  for (const op of operations) {
    if (op.rotation.some((v, k) => v !== IDENTITY[k])) continue;
    const t = op.translation.map(mod1);
    if (out.some((c) => c.every((v, k) => Math.abs(v - t[k]) < EPS))) continue;
    out.push(t);
  }
  return out;
}

/** Whether v lies in the lattice spanned by the integers and the centrings. */
function inLattice(v, centrings) {
  return centrings.some((c) => v.every((x, k) => nearlyInteger(x - c[k], 1e-5)));
}

/**
 * What analyseRotation knows about one rotation part. Only `type` is set for
 * the identity and for a matrix that is no crystallographic rotation.
 * @typedef {object} RotationInfo
 * @property {number|null} type        rotationType(W)
 * @property {'point'|'line'|'plane'} [kind] shape of the fixed-point set
 * @property {number} [order]
 * @property {number[]} [S]            sum of W^j, j < order
 * @property {number[]} [IminusW]
 * @property {number[]} [W]
 * @property {number[]} [direction]    axis, or the plane normal as a lattice direction
 * @property {number[]} [inverse]      solves for the point (points) or the line's anchor (lines)
 * @property {number[]} [h]            plane: h . x = d
 * @property {number} [planeRow]
 * @property {number} [planeScale]
 * @property {number[]} [step]        plane: an integer e with h . e = 1 (unitStep)
 * @property {{i: number, j: number, cross: number[]}} [lineRows]
 * @property {number} [sense]          line: +1/-1 rotation sense about direction, 0 for 2-folds
 * @property {number} [i0]             line: the parameter coordinate
 * @property {number[]} [free]         line: the other two
 * @property {number[][]} [tRows]
 */

/**
 * Everything about W that does not depend on the translation, computed once
 * per distinct rotation part.
 * @param {number[]} W
 * @param {number} handedness
 * @returns {RotationInfo}
 */
function analyseRotation(W, handedness) {
  const type = rotationType(W);
  if (type === null || type === 1) return { type };
  const order = ORDER[type];
  let S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let power = IDENTITY;
  for (let j = 0; j < order; j += 1) {
    S = S.map((v, k) => v + power[k]);
    power = mul3(power, W);
  }
  const IminusW = IDENTITY.map((v, k) => v - W[k]);
  const info = { type, order, S, IminusW, W };

  if (type === -1) return { ...info, kind: 'point', inverse: inverse3(IminusW) };

  // The axis (or the mirror normal, as a lattice direction) is the eigenvector
  // for +1 of a proper W and for -1 of an improper one; W -/+ I has rank 2, so
  // the cross product of two independent rows spans its kernel.
  const eps = type > 0 ? 1 : -1;
  const M = W.map((v, k) => v - eps * IDENTITY[k]);
  const rows = independentRows(M);
  const direction = primitiveDirection(rows ? rows.cross : [0, 0, 1]);

  if (type === -2) {
    // (I - W) has rank 1 for a reflection: every row is a multiple of the
    // plane's h, so the largest one fixes h . x = d.
    let best = 0;
    let bestSize = -1;
    for (let i = 0; i < 3; i += 1) {
      const size = Math.abs(IminusW[3 * i]) + Math.abs(IminusW[3 * i + 1]) + Math.abs(IminusW[3 * i + 2]);
      if (size > bestSize) { best = i; bestSize = size; }
    }
    const raw = row(IminusW, best);
    const g = raw.reduce((acc, c) => gcd(acc, c), 0) || 1;
    const first = raw.find((c) => c !== 0) ?? 1;
    const scale = (first < 0 ? -1 : 1) / g;
    const h = raw.map((c) => c * scale + 0);
    // A lattice translation t moves the plane by h . t / 2 and nothing else
    // that matters (its in-plane part changes the glide by a lattice vector),
    // so one t per value of h . t is enough: multiples of an e with h . e = 1.
    return { ...info, kind: 'plane', direction, h, planeRow: best, planeScale: scale, step: unitStep(h) };
  }

  if (type < 0) return { ...info, kind: 'point', direction, inverse: inverse3(IminusW) };

  // A proper rotation: the axis is a line. Its rows are orthogonal to the
  // direction (the kernel), so two independent rows plus the direction itself
  // make an invertible system for the point of the line nearest the origin.
  const lineRows = independentRows(IminusW);
  const inverse = inverse3([...row(IminusW, lineRows.i), ...row(IminusW, lineRows.j), ...direction]);

  // Translations along the axis only change the coset representative, so the
  // parameter coordinate's component of t only matters modulo the
  // direction's component there, u_i0: any t is one with t_i0 in
  // 0 .. |u_i0| - 1 plus a multiple of the direction (just t_i0 = 0 when
  // u_i0 = +/-1, as it is in every conventional cell; a sheared cell can have
  // axes along [3-20]). The other two then follow from (I - W) x - w - t
  // being parallel to the axis for a point x of the cell: t_j = c_j . x +
  // o_j, with c_j below.
  const i0 = lineParameterIndex(direction);
  const free = [0, 1, 2].filter((k) => k !== i0);
  const tRows = free.map((j) => sub3(row(IminusW, j), scale3(row(IminusW, i0), direction[j] / direction[i0])));

  // Rotation sense for the screw handedness: the sign of the triple product
  // [u, x, Wx] for any x off the axis. Mirrored by a left-handed basis.
  let sense = 0;
  if (order > 2) {
    const smallest = direction.map(Math.abs).indexOf(Math.min(...direction.map(Math.abs)));
    const x = [0, 0, 0];
    x[smallest] = 1;
    sense = Math.sign(dot3(direction, cross3(x, apply3(W, x)))) * (handedness < 0 ? -1 : 1);
  }
  return { ...info, kind: 'line', direction, lineRows, inverse, sense, i0, free, tRows };
}

// ---------------------------------------------------------------------------
// Clipping to the cell [0,1]^3
// ---------------------------------------------------------------------------

/**
 * Where the cell's faces are for an element near them, when the operations
 * came with the symmetry search's tolerance (symmetryElementsInCell's
 * `tolerance`): an element within it of a face or an edge is on it - drawn
 * there, on every face and edge it touches, as an exact one is - and a plane
 * or an axis whose part inside the cell is thinner or shorter than it only
 * touches the cell and is not drawn. A relaxed structure whose origin is off
 * the grid (moved on purpose) has elements exact relative to each other, but
 * where they are is only known to within the noise: decided at float
 * rounding, a plane through a cell edge came and went with it (a sliver
 * inside the cell, or none), an axis passing a corner left a stub, and the
 * exact structure and its relaxed twin showed different elements. Never more
 * than a quarter of the grid's step across a face, so two grid positions (a d
 * glide's eighths in a small cell at a large tolerance) are never taken for
 * one. Without a tolerance (null) all of this is decided at EPS.
 * @typedef {object} Bounds
 * @property {number} reach Å: within this of a face is on it, thinner than this only touches
 * @property {number[]} face per axis, fractional: within this of x_i = 0 or 1 is on that face (at least EPS)
 * @property {(h: number[]) => number} perAngstrom how much h . x changes per Å across the planes h . x = const
 * @property {(v: number[]) => number[]} cartesian a fractional vector in Å
 */

/**
 * @param {number[][]} lattice rows a, b, c (Å)
 * @param {number} tolerance Å
 * @param {number} grid the grid positions are on, per cell edge (idealise)
 * @returns {Bounds | null} null for a cell that is no cell (flat, or not finite)
 */
function cellBounds(lattice, tolerance, grid) {
  const flat = lattice.flat();
  const det = det3(flat);
  if (!(Math.abs(det) > 0) || !Number.isFinite(det) || !(tolerance > 0)) return null;
  const inverse = inverse3(flat);
  const perAngstrom = (h) => norm3(apply3(inverse, h));
  const across = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(perAngstrom);
  const reach = Math.min(tolerance, ...across.map((n) => 1 / (4 * grid * n)));
  return {
    reach,
    face: across.map((n) => Math.max(EPS, reach * n)),
    perAngstrom,
    cartesian: (v) => [0, 1, 2].map((k) => v[0] * lattice[0][k] + v[1] * lattice[1][k] + v[2] * lattice[2][k]),
  };
}

/** How near a face x_i = 0 or 1 is on it: EPS, or the tolerance's reach. */
function faceReach(bounds, i) {
  return bounds ? bounds.face[i] : EPS;
}

function pointInCell(p, bounds = null) {
  return p.every((c, i) => c >= -faceReach(bounds, i) && c <= 1 + faceReach(bounds, i));
}

// Onto a face exactly when on it. Everything passed here was accepted with
// the boundary widened as much, so without a tolerance this only tidies float
// noise at the faces.
function snap(p, bounds = null) {
  return p.map((c, i) => {
    if (c < faceReach(bounds, i)) return 0;
    if (c > 1 - faceReach(bounds, i)) return 1;
    return c;
  });
}

/**
 * A line's point with each coordinate the line runs along a face in (u_i =
 * 0) moved onto that face when it is within the tolerance of it, as `snap`
 * puts a point there; one already there but for float rounding is left as
 * it is, as without a tolerance.
 */
function lineOnFaces(p, u, bounds) {
  if (!bounds) return p;
  return p.map((c, i) => {
    if (u[i] !== 0) return c;
    if (Math.abs(c) <= bounds.face[i] && Math.abs(c) > EPS) return 0;
    if (Math.abs(c - 1) <= bounds.face[i] && Math.abs(c - 1) > EPS) return 1;
    return c;
  });
}

/**
 * h . x = d moved onto a corner of the cell it passes within the tolerance
 * of (through an edge: both its corners), as lineOnFaces does for a line.
 */
function planeOnCorners(h, d, bounds) {
  if (!bounds) return d;
  const k = Math.round(d);
  const off = Math.abs(d - k);
  if (off <= EPS * norm3(h) || off > bounds.reach * bounds.perAngstrom(h)) return d;
  return CORNERS.some((c) => dot3(h, c) === k) ? k : d;
}

/** The part of the line p + s u inside the cell, or null if it misses or only touches it. */
function clipLine(p, u, bounds = null) {
  // The ends are the exact face crossings: widening the faces there and
  // snapping afterwards would move one coordinate of an end and not the
  // others, nudging it off the line. The boundary's reach only decides
  // whether a line lying along a face counts as inside, and puts it there.
  let lo = -Infinity;
  let hi = Infinity;
  const q = [...p];
  for (let i = 0; i < 3; i += 1) {
    if (u[i] === 0) {
      const near = faceReach(bounds, i);
      if (p[i] < -near || p[i] > 1 + near) return null;
      if (bounds) q[i] = p[i] < near ? 0 : (p[i] > 1 - near ? 1 : p[i]);
      continue;
    }
    const a = -q[i] / u[i];
    const b = (1 - q[i]) / u[i];
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  const widest = Math.max(...u.map(Math.abs));
  if (!(hi - lo > MIN_SEGMENT / widest)) return null;
  // Shorter than the tolerance inside the cell: it passes an edge or a corner.
  if (bounds && !((hi - lo) * norm3(bounds.cartesian(u)) > bounds.reach)) return null;
  return [snap(add3(q, scale3(u, lo))), snap(add3(q, scale3(u, hi)))];
}

const CORNERS = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1],
  [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];
const EDGES = [
  [0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4],
  [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7],
];

/** The polygon where the plane h . x = d cuts the cell, ordered around itself, or null. */
function clipPlane(h, d, bounds = null) {
  /** @type {number[][]} */
  const points = [];
  const push = (p) => {
    if (!points.some((q) => Math.abs(q[0] - p[0]) < EPS && Math.abs(q[1] - p[1]) < EPS
      && Math.abs(q[2] - p[2]) < EPS)) points.push(snap(p));
  };
  // A corner within EPS of the plane is on it, or within the tolerance's
  // reach, in the same (fractional, normalised) measure.
  const scale = norm3(h);
  const near = bounds ? Math.max(EPS, (bounds.reach * bounds.perAngstrom(h)) / scale) : EPS;
  for (const [ia, ib] of EDGES) {
    const a = CORNERS[ia];
    const b = CORNERS[ib];
    const fa = (dot3(h, a) - d) / scale;
    const fb = (dot3(h, b) - d) / scale;
    if (Math.abs(fa) < near) push(a);
    if (Math.abs(fb) < near) push(b);
    if ((fa < -near && fb > near) || (fa > near && fb < -near)) {
      push(add3(a, scale3(sub3(b, a), fa / (fa - fb))));
    }
  }
  if (points.length < 3) return null;

  // Cyclic order around the centroid. Angular order of a convex polygon's
  // vertices survives any affine map, so ordering them in fractional space is
  // ordering them on screen.
  const centroid = scale3(points.reduce((acc, p) => add3(acc, p), [0, 0, 0]), 1 / points.length);
  const n = scale3(h, 1 / scale);
  const helper = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1 = cross3(n, helper);
  const e2 = cross3(n, e1);
  points.sort((p, q) => {
    const dp = sub3(p, centroid);
    const dq = sub3(q, centroid);
    return Math.atan2(dot3(dp, e2), dot3(dp, e1)) - Math.atan2(dot3(dq, e2), dot3(dq, e1));
  });
  let area = 0;
  for (let i = 1; i + 1 < points.length; i += 1) {
    area += norm3(cross3(sub3(points[i], points[0]), sub3(points[i + 1], points[0]))) / 2;
  }
  if (!(area > MIN_AREA)) return null;
  // Thinner than the tolerance: it passes an edge or a corner.
  return !bounds || polygonWidth(points.map(bounds.cartesian)) > bounds.reach ? points : null;
}

/** The least width of a convex polygon (in order): over its sides, the farthest vertex from that side's line. */
function polygonWidth(points) {
  let width = Infinity;
  points.forEach((p, i) => {
    const side = sub3(points[(i + 1) % points.length], p);
    const length = norm3(side);
    if (length < 1e-12) return;
    width = Math.min(width, Math.max(...points.map((q) => norm3(cross3(side, sub3(q, p))) / length)));
  });
  return Number.isFinite(width) ? width : 0;
}

// ---------------------------------------------------------------------------
// Glide classification
// ---------------------------------------------------------------------------

/**
 * An integer e with h . e = 1, h a primitive integer normal: a short one from
 * a small box when there is one, else Bezout's (a steep plane of a sheared
 * cell, h = [5, 7, 0], has none in the box).
 * @param {number[]} h
 * @returns {number[]}
 */
function unitStep(h) {
  for (let x = -2; x <= 2; x += 1) {
    for (let y = -2; y <= 2; y += 1) {
      for (let z = -2; z <= 2; z += 1) {
        if (x * h[0] + y * h[1] + z * h[2] === 1) return [x, y, z];
      }
    }
  }
  // g = gcd(h0, h1) = a h0 + b h1, and 1 = gcd(g, h2) = c g + d h2.
  const [g, a, b] = extendedGcd(h[0], h[1]);
  const [, c, d] = extendedGcd(g, h[2]);
  return [c * a + 0, c * b + 0, d + 0];
}

/**
 * A reduced basis of the integer vectors in the plane h . x = 0 (h primitive),
 * worked out rather than searched for: with g = gcd(h0, h1) = a h0 + b h1,
 * (h1, -h0, 0)/g and (a h2, b h2, -g) span it (their cross product is h, the
 * plane lattice's covolume), then Lagrange-Gauss reduction makes the pair
 * short and nearly orthogonal (in fractional length, as the box search ranks
 * them).
 * @param {number[]} h
 * @returns {number[][]}
 */
function exactPlaneBasis(h) {
  let u;
  let v;
  if (h[0] === 0 && h[1] === 0) {
    u = [1, 0, 0];
    v = [0, 1, 0];
  } else {
    const [g, a, b] = extendedGcd(h[0], h[1]);
    u = [h[1] / g, -h[0] / g, 0];
    v = [a * h[2], b * h[2], -g];
  }
  for (;;) {
    if (dot3(v, v) < dot3(u, u)) [u, v] = [v, u];
    const mu = Math.round(dot3(u, v) / dot3(u, u));
    if (mu === 0) break;
    const shorter = sub3(v, scale3(u, mu));
    if (dot3(shorter, shorter) >= dot3(v, v)) break;
    v = shorter;
  }
  return [u.map((c) => c + 0), v.map((c) => c + 0)];
}

// Per plane normal: an integer basis of the lattice vectors lying in the plane
// and the centrings that can be brought into it. Small and reused for every
// plane of that orientation.
function planeLattice(h, centrings, cache) {
  const key = h.join(',');
  const hit = cache.get(key);
  if (hit) return hit;

  // The integer vectors in the plane form a 2D lattice of covolume |h| (h
  // primitive). Among the short ones, the pair whose cross product is +/-h is
  // a basis of it; a steep plane of a sheared cell can have none that short,
  // and gets the reduced basis worked out instead (exactPlaneBasis).
  /** @type {number[][]} */
  const candidates = [];
  for (let x = -2; x <= 2; x += 1) {
    for (let y = -2; y <= 2; y += 1) {
      for (let z = -2; z <= 2; z += 1) {
        if ((x || y || z) && x * h[0] + y * h[1] + z * h[2] === 0) candidates.push([x, y, z]);
      }
    }
  }
  candidates.sort((p, q) => dot3(p, p) - dot3(q, q));
  let basis = null;
  outer: for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const c = cross3(candidates[i], candidates[j]);
      const off = cross3(c, h);
      if (off.every((v) => v === 0) && dot3(c, c) === dot3(h, h)) {
        basis = [candidates[i], candidates[j]];
        break outer;
      }
    }
  }
  if (!basis) basis = exactPlaneBasis(h);

  // A centring vector c is in the plane's direction space iff h . c is an
  // integer; then c + n lies in the plane for some integer n: a small one
  // when there is one, else n = -(h . c) e with h . e = 1.
  /** @type {number[][]} */
  const inPlane = [];
  for (const c of centrings) {
    const hc = dot3(h, c);
    if (!nearlyInteger(hc, 1e-5)) continue;
    let found = null;
    for (const x of [0, -1, 1]) {
      for (const y of [0, -1, 1]) {
        for (const z of [0, -1, 1]) {
          const v = add3(c, [x, y, z]);
          if (!found && Math.abs(dot3(h, v)) < 1e-5) found = v;
        }
      }
    }
    inPlane.push(found ?? sub3(c, scale3(unitStep(h), Math.round(hc))));
  }
  const value = { basis, inPlane };
  cache.set(key, value);
  return value;
}

const RANK = { m: 0, axial: 1, n: 2, d: 3, g: 4 };

/**
 * The letter of one glide vector g, read in the cell's own basis the way the
 * tables define the letters (ITA Table 2.1.2.1):
 *
 *   a, b, c  half a single cell vector, whatever the plane's orientation
 *   n        a plane normal to a cell axis: half the sum of the two in-plane
 *            cell vectors, (a+b)/2 for z = const. A diagonal plane (x,x,z):
 *            only (a+b+c)/2-type, half of all three.
 *   d        the same with quarters: (a+b)/4-type, (a+b+c)/4-type
 *   g        anything else - (a+b)/2 in x,x,z (P4bm), the glides an R or F
 *            centring makes on the diagonal planes (in cubic axes the
 *            Tables call some of those g₁ and g₂: cubicGeneralGlide)
 *
 * `axial` says the plane is normal to a cell axis (h has one non-zero
 * component); the diagonal planes need all three components for n and d.
 */
function glideClass(g, axial) {
  const mags = g.map(Math.abs);
  const nonzero = mags.map((m, i) => (m > 1e-5 ? i : -1)).filter((i) => i >= 0);
  if (!nonzero.length) return { kind: 'm', letter: 'm' };
  const is = (m, target) => Math.abs(m - target) < 1e-4;
  if (nonzero.length === 1 && is(mags[nonzero[0]], 0.5)) {
    return { kind: 'axial', letter: GLIDE_AXIAL[nonzero[0]] };
  }
  const enough = axial ? nonzero.length >= 2 : nonzero.length === 3;
  if (enough && nonzero.every((i) => is(mags[i], 0.5))) return { kind: 'n', letter: 'n' };
  if (enough && nonzero.every((i) => is(mags[i], 0.25) || is(mags[i], 0.75))) {
    return { kind: 'd', letter: 'd' };
  }
  return { kind: 'g', letter: 'g' };
}

/** Exactly two components of magnitude 1/2: (a+b)/2-type. */
function halfOfTwo(g) {
  const mags = g.map(Math.abs).filter((m) => m > 1e-5);
  return mags.length === 2 && mags.every((m) => Math.abs(m - 0.5) < 1e-4);
}

/** v with float noise folded to 0 (and -0 to 0). */
function tidy(v) {
  return v.map((x) => (Math.abs(x) < 1e-9 ? 0 : x + 0));
}

/**
 * The glide letter of a reflection with glide part g (in the plane), the
 * representative of g modulo the in-plane lattice the letter was read from,
 * and every glide the letter names (`glides`, its first entry `vector`).
 *
 * The letter belongs to the glide vector modulo lattice vectors IN THE PLANE,
 * centrings included, so every representative is tried and the most specific
 * name wins: m, then a/b/c, then n, then d, then the general g. A plane that
 * carries two glides at once - they differ by an in-plane centring vector - is
 * the double glide plane e, and `glides` holds both: a/2 and b/2 on z = const
 * (Cmce), and on a diagonal plane of an I cell c/2 together with (a+b)/2
 * (Im-3m, I4/mcm). The planes that contain a hexagonal or rhombohedral
 * lattice's 3-fold axis are read by hexagonalGlide instead, and a general
 * glide g in cubic axes may be one of the Tables' g₁ and g₂
 * (cubicGeneralGlide).
 * @param {number[]} g
 * @param {number[]} h
 * @param {LetterContext} context
 * @returns {{letter: string, vector: number[], glides: number[][]}}
 */
function classifyGlide(g, h, context) {
  const { basis, inPlane } = planeLattice(h, context.centrings, context.cache);
  const axial = h.filter((c) => c !== 0).length === 1;
  /** @type {number[][]} */
  const starts = [];
  for (const c of inPlane) {
    let v = add3(g, c);
    if (basis) {
      // Reduce the coefficients on the in-plane basis to [-1/2, 1/2].
      const n = cross3(basis[0], basis[1]);
      const nn = dot3(n, n);
      const alpha = dot3(cross3(v, basis[1]), n) / nn;
      const beta = dot3(cross3(basis[0], v), n) / nn;
      v = sub3(v, add3(scale3(basis[0], Math.round(alpha)), scale3(basis[1], Math.round(beta))));
    }
    starts.push(v);
  }
  let best = null;
  // The shortest a/2, b/2 or c/2 on the plane, by letter, and an (a+b)/2-type
  // vector on a diagonal plane: the glides of a double glide plane.
  /** @type {Map<string, number[]>} */
  const axialGlides = new Map();
  let diagonalHalf = null;
  for (const start of starts) {
    for (let i = -1; i <= 1; i += 1) {
      for (let j = -1; j <= 1; j += 1) {
        const v = basis
          ? add3(start, add3(scale3(basis[0], i), scale3(basis[1], j)))
          : start;
        const cls = glideClass(v, axial);
        const size = dot3(v, v);
        if (cls.kind === 'axial') {
          const known = axialGlides.get(cls.letter);
          if (!known || size < dot3(known, known) - 1e-9) axialGlides.set(cls.letter, tidy(v));
        }
        if (!axial && !diagonalHalf && halfOfTwo(v)) diagonalHalf = tidy(v);
        const rank = RANK[cls.kind];
        if (!best || rank < best.rank || (rank === best.rank && size < best.size - 1e-9)) {
          best = { rank, size, letter: cls.letter, vector: tidy(v) };
        }
      }
    }
  }
  if (best.letter === 'm') return { letter: 'm', vector: best.vector, glides: [best.vector] };
  const hexagonal = hexagonalGlide(g, h, context);
  if (hexagonal) return hexagonal;
  if (best.rank === RANK.axial && (axialGlides.size >= 2 || diagonalHalf)) {
    const other = [...axialGlides].find(([letter]) => letter !== best.letter)?.[1] ?? diagonalHalf;
    return { letter: 'e', vector: best.vector, glides: [best.vector, other] };
  }
  const letter = best.letter === 'g' && context.cubic ? cubicGeneralGlide(best.vector, h) : best.letter;
  return { letter, vector: best.vector, glides: [best.vector] };
}

/**
 * The name of a general glide g in cubic axes, as the extended symbols of
 * the International Tables give it (Vol. A, Table 4.3.2.1, cubic groups):
 * "The glide planes g, g₁ and g₂ have the glide components g(½,½,0),
 * g₁(¼,¼,0) and g₂(¼,¼,½)." They are the glides on the planes normal to a
 * <110> direction - Pm-3m's 2₁/g, F-43m's g₂, Fm-3c's 2₁/g₁ - so on such a
 * plane, with v the shortest glide of its coset (classifyGlide's), up to
 * signs and the order of the axes (x - y = d: (¼,¼,0); y + z = d:
 * (0,¼,-¼)):
 *
 *   g₁ ('g_1')  ¼ of the face diagonal in the plane, (¼,¼,0)
 *   g₂ ('g_2')  that and half the cell edge in the plane, (¼,¼,½)
 *   g           (½,½,0), and any general glide the Tables give no name
 *
 * Only an F lattice has the quarters (½(a+b) is a lattice vector in the
 * plane there), and only in cubic groups do the Tables write them so; the
 * caller asks only in cubic axes (LetterContext.cubic).
 * @param {number[]} v the glide, in the plane
 * @param {number[]} h the plane's primitive normal
 * @returns {'g' | 'g_1' | 'g_2'}
 */
function cubicGeneralGlide(v, h) {
  const diagonal = [0, 1, 2].filter((i) => h[i] !== 0);
  const edge = [0, 1, 2].find((i) => h[i] === 0);
  if (diagonal.length !== 2 || edge === undefined || !diagonal.every((i) => Math.abs(h[i]) === 1)) return 'g';
  const is = (x, target) => Math.abs(Math.abs(x) - target) < 1e-4;
  if (!diagonal.every((i) => is(v[i], 0.25))) return 'g';
  if (is(v[edge], 0)) return 'g_1';
  return is(v[edge], 0.5) ? 'g_2' : 'g';
}

/**
 * The letter of a plane that contains the 3-fold axis of a hexagonal or
 * rhombohedral lattice, one letter for every plane of a set of symmetry-
 * equivalent ones, as the extended symbols of the International Tables give
 * it (Vol. A, Table 4.3.2.1; P6mm: b across <100>, a across <1-10>).
 *
 * Read in hexagonal axes the glides of such a set differ from plane to plane:
 * across [120], [210] and [1-10] P31m's are a/2, b/2 and (a+b)/2, and across
 * [100] P3m1's are (a+2b)/2, none of a, b, n. The tables read them in the
 * C-centred orthohexagonal cell A = a_i, B ⊥ A in the plane of the a-axes,
 * the cell their extended symbols share with the orthohexagonal subgroup
 * (P6mm's "b a" is Cmm2's, P6_3cm's "n a" is Ccm2_1's): a plane across an
 * a-axis is across A and glides along B, a "b"; a plane containing an a-axis
 * is across B and glides along A, an "a". Every plane of the set gets the
 * cell of its own a-axis, so all of them carry the same letter, in any cell
 * of the lattice: the shortest lattice vector u along the plane's horizontal
 * line is an a-axis exactly when (u - W u)/3, W the 3-fold, is no lattice
 * vector (for u = a_1 - a_2 it is -a_2).
 *
 *   c   half the shortest lattice vector along the axis (hexagonal c)
 *   a   u/2, u an a-axis in the plane          (tertiary, across <1-10>)
 *   b   u/2, the plane across an a-axis        (secondary, across <100>)
 *   n   (u + c)/2
 *   e   both u/2 and c/2 (no group has it; for completeness)
 *
 * With the lattice's own vectors and centrings these cover every glide such
 * a plane can have, an R centring's g(1/6,-1/6,1/3) of R3m among them (it is
 * (a-b)/2 modulo the centring in the plane). Null for any other plane, and
 * for a cell without exactly one 3-fold axis direction (cubic has four).
 * @param {number[]} g
 * @param {number[]} h
 * @param {LetterContext} context
 */
function hexagonalGlide(g, h, { trigonal, centrings }) {
  if (!trigonal || Math.abs(dot3(h, trigonal.axis)) > 1e-9) return null;
  const inCoset = (v) => Math.abs(dot3(h, v)) < 1e-5 && inLattice(sub3(v, g), centrings);
  const c = scale3(trigonal.axis, axisPeriod(trigonal.axis, centrings));
  const along = primitiveDirection(cross3(h, trigonal.k));
  const u = scale3(along, axisPeriod(along, centrings));
  const acrossAxis = inLattice(scale3(sub3(u, apply3(trigonal.W, u)), 1 / 3), centrings);
  const halfC = tidy(scale3(c, 0.5));
  const halfU = tidy(scale3(u, 0.5));
  const hasC = inCoset(halfC);
  const hasU = inCoset(halfU);
  if (hasC && hasU) return { letter: 'e', vector: halfC, glides: [halfC, halfU] };
  if (hasC) return { letter: 'c', vector: halfC, glides: [halfC] };
  if (hasU) return { letter: acrossAxis ? 'b' : 'a', vector: halfU, glides: [halfU] };
  const diagonal = tidy(add3(halfU, halfC));
  if (inCoset(diagonal)) return { letter: 'n', vector: diagonal, glides: [diagonal] };
  return null;
}

/**
 * What the glide letters of one cell are read against.
 * @typedef {object} LetterContext
 * @property {number[][]} centrings  the cell's centring vectors
 * @property {{W: number[], axis: number[], k: number[]} | null} trigonal  its 3-fold
 *   rotation, the axis, and the row k with k . v = 0 for the vectors across it,
 *   when the cell has exactly one 3-fold axis direction (hexagonal and
 *   rhombohedral lattices); null otherwise
 * @property {boolean} cubic  the letters are read in cubic axes, where the
 *   Tables name general glides g₁ and g₂ (cubicAxes, cubicGeneralGlide)
 * @property {Map<string, any>} cache  planeLattice's, per plane orientation
 */

/**
 * What the caller knows of the crystal, which the rotations a cell keeps
 * need not show (symmetryElementsInCell's options of the same names).
 * @typedef {{hexagonal?: boolean, cubic?: boolean}} CrystalFamily
 */

/**
 * @param {number[][]} rotations the cell's rotation parts, row-major
 * @param {number[][]} centrings
 * @param {CrystalFamily} crystal
 *   hexagonal: the crystal is hexagonal or trigonal. False: no plane is read
 *   by the hexagonal rule, whatever 3-folds the rotations keep (a cubic
 *   crystal in a cell that keeps one of its four, the hexagonal (111) cell
 *   of an fcc metal). Left out: a cell whose rotations hold 3-folds about
 *   one axis only is taken for hexagonal.
 *   cubic: the crystal is cubic (cubicAxes). False: no glide is named g₁ or
 *   g₂. Left out: a cell whose rotations hold 3-folds about more than one
 *   axis is taken for cubic.
 * @param {boolean} [forSymbol]
 * @returns {LetterContext}
 */
function letterContext(rotations, centrings, { hexagonal, cubic } = {}, forSymbol = false) {
  const trigonal = hexagonal === false ? null : trigonalAxis(rotations);
  return {
    centrings,
    trigonal: forSymbol ? trigonal : hexagonalAxes(trigonal),
    cubic: cubicAxes(rotations, cubic),
    cache: new Map(),
  };
}

/**
 * Whether a frame's letters are read in cubic axes, where a general glide
 * can be the Tables' g₁ or g₂: the crystal is cubic (`cubic`; left out,
 * rotations about more than one 3-fold axis say so) and every rotation the
 * frame holds is a signed permutation of its axes, so that they are the
 * cube's edges - the conventional cell, the same cell with its axes swapped
 * or turned, or the conventional cell a supercell is read in. Not the axes of
 * a primitive cell of an F lattice, or of a sheared cell of the lattice, where
 * the 3-folds are no signed permutations and a plane x - y = d is no plane
 * normal to a <110> of the cube.
 * @param {number[][]} rotations the frame's, row-major
 * @param {boolean | undefined} cubic
 */
function cubicAxes(rotations, cubic) {
  if (cubic === false || !rotations.every(signedPermutation)) return false;
  return cubic ?? threefoldDirections(rotations) > 1;
}

/** How many 3-fold axis directions the rotations hold: one in a hexagonal or rhombohedral lattice, four in a cubic one. */
function threefoldDirections(rotations) {
  const axes = new Set();
  for (const W of rotations) {
    if (rotationType(W) !== 3) continue;
    const rows = independentRows(W.map((v, k) => v - IDENTITY[k]));
    if (rows) axes.add(primitiveDirection(rows.cross).join());
  }
  return axes.size;
}

/**
 * The 3-fold to read planes by the hexagonal rule with, or null in
 * rhombohedral axes: there the International Tables letter a plane by its
 * glide in those axes (Vol. A, Table 1.3.1, footnote to c: R3c's c glide, ½c
 * in hexagonal axes, is ½(a+b+c) in rhombohedral axes, an n), as for any
 * other cell. The space-group symbol still refers to hexagonal axes
 * (`forSymbol` in letterContext).
 *
 * Rhombohedral axes are the Tables' a = b = c, α = β = γ, up to the order and
 * signs of the axes: the 3-fold permutes them (x, y, z cycled, with signs; a
 * signed permutation matrix). Its direction alone, [111] or a sign variant,
 * does not say so: a skewed primitive cell of the lattice (a_r, b_r - a_r,
 * c_r + a_r) keeps the 3-fold along [111] without permuting its axes, and a
 * hexagonal cell sheared to (a, b, a+b+c) has it along [-1-11]; both are
 * read by the hexagonal rule (or in the conventional cell).
 * @param {{W: number[], axis: number[], k: number[]} | null} trigonal
 */
function hexagonalAxes(trigonal) {
  return trigonal && signedPermutation(trigonal.W) ? null : trigonal;
}

/** The 3-fold rotation of the rotations, if they hold 3-folds about one axis only. */
function trigonalAxis(rotations) {
  let found = null;
  for (const W of rotations) {
    if (rotationType(W) !== 3) continue;
    const rows = independentRows(W.map((v, k) => v - IDENTITY[k]));
    if (!rows) continue;
    const axis = primitiveDirection(rows.cross);
    if (!found) found = { W, axis };
    else if (found.axis.some((v, k) => v !== axis[k])) return null;
  }
  if (!found) return null;
  // 1 + W + W^2 kills every vector across the axis and has rank 1: its rows
  // are multiples of k.
  const square = mul3(found.W, found.W);
  const sum = IDENTITY.map((v, i) => v + found.W[i] + square[i]);
  const rowK = [0, 1, 2].map((i) => row(sum, i)).sort((p, q) => dot3(q, q) - dot3(p, p))[0];
  return { ...found, k: primitiveDirection(rowK) };
}

/**
 * Whether glide letters are read in the drawn cell's own axes, given the map
 * x_conv = P x to its conventional cell (symmetryElementsInCell's
 * `conventional`). They are when the cell is a re-setting of the conventional
 * one - P and P^-1 integral (P integral with |det P| = 1): the same lattice
 * with the axes in another order or direction, the origin elsewhere, another
 * cell of it (P2_1/n for P2_1/c) - so that a Pbnm cell lists "b ⊥ [100]"
 * where its conventional Pnma has a ⊥ [001]. Any other cell has glides that
 * are no half lattice vector of its own, or centrings it does not show: a
 * supercell, a primitive cell of a centred lattice, and a supercell of a
 * primitive cell that happens to have the conventional volume (|det P| = 1
 * with P not integral: 2×2×1 of an fcc primitive cell). There the letters are
 * read in a conventional cell: the one the supercell's axes divide into when
 * there is one, else the conventional cell itself (letterAxes). Without P
 * (the cell is the conventional one, or it is not known) the letters are the
 * cell's own.
 * @param {number[] | null | undefined} conventional row-major P
 * @returns {boolean}
 */
export function lettersInOwnAxes(conventional) {
  if (!conventional) return true;
  return conventional.every((v) => nearlyInteger(v, 1e-6)) && Math.abs(Math.abs(det3(conventional)) - 1) < 1e-6;
}

/** This cell's rotations as another frame sees them, x_frame = P x: P W P^-1, the integral ones. */
function conjugatedRotations(P, rotations) {
  const inverse = inverse3(P);
  return rotations.map((W) => mul3(P, mul3(W, inverse)))
    .filter((W) => W.every((v) => nearlyInteger(v, 1e-6))).map((W) => W.map((v) => Math.round(v) + 0));
}

/**
 * How to read glide letters in another frame than the cell's own: the
 * conventional cell, or (letterFrames) a conventional cell with the axes on
 * screen. P takes this cell's fractional coordinates to the frame's, x_frame
 * = P x (+ an origin shift, which neither a glide vector nor a plane's
 * orientation sees). The frame's centrings are this cell's lattice vectors
 * and centrings seen through P, modulo 1: a supercell's extra translations
 * become whole vectors there, a primitive cell's vectors the centrings it
 * hides. Its rotations are P W P^-1.
 *
 * A supercell can keep only a subgroup without the 3-fold (an orthohexagonal
 * or 2×1×1 cell of a hexagonal crystal): `threefold`, the lattice's 3-fold in
 * the frame's axes, then still reads its planes by the hexagonal rule. A cell
 * of a cubic crystal can keep exactly one of its 3-folds (the hexagonal (111)
 * cell of fcc): `hexagonal` false keeps the hexagonal rule off there, and
 * `cubic` true names its general glides g₁ and g₂ in a frame with the cube's
 * axes, whatever 3-folds the cell keeps.
 * @param {number[]} P row-major
 * @param {number[][]} centrings this cell's
 * @param {number[][]} rotations this cell's, row-major
 * @param {number[] | null} threefold row-major, in the frame's axes
 * @param {number[] | null} metric this cell's G = L L^T, to tell the shortest glide
 * @param {CrystalFamily} crystal whether the crystal is hexagonal or trigonal,
 *   or cubic; left out, the 3-folds the rotations keep decide (letterContext)
 */
function letterFrame(P, centrings, rotations, threefold, metric, crystal) {
  const inverse = inverse3(P);
  // The lattice seen through P, modulo 1: the group the images of this cell's
  // axes and centrings generate. (A box of small translations is not enough:
  // a frame as oblique as moyo's monoclinic cells can be needs long ones.)
  const generators = [...[0, 1, 2].map((i) => [P[i], P[3 + i], P[6 + i]]), ...centrings.map((c) => apply3(P, c))]
    .map((v) => v.map(mod1)).filter((v) => v.some((x) => x > 1e-5 && x < 1 - 1e-5));
  /** @type {number[][]} */
  const frameCentrings = [[0, 0, 0]];
  const known = (v) => frameCentrings.some((u) => u.every((w, k) => Math.abs(w - v[k]) < 1e-5 || Math.abs(Math.abs(w - v[k]) - 1) < 1e-5));
  for (let i = 0; i < frameCentrings.length && frameCentrings.length <= 512; i += 1) {
    for (const g of generators) {
      const v = add3(frameCentrings[i], g).map(mod1);
      if (!known(v)) frameCentrings.push(v);
    }
  }
  const context = letterContext(conjugatedRotations(P, rotations), frameCentrings, crystal);
  if (!context.trigonal && threefold && crystal.hexagonal !== false) context.trigonal = hexagonalAxes(trigonalAxis([threefold]));
  return { P, inverse, context, metric, shortest: true };
}

/** 3+ about [001] in hexagonal axes: -y, x-y, z. */
const HEXAGONAL_THREEFOLD = [0, -1, 0, 1, -1, 0, 0, 0, 1];

/** Whether each row of W holds a single +/-1. */
function signedPermutation(W) {
  return [0, 1, 2].every((i) => row(W, i).map(Math.abs).sort().join() === '0,0,1');
}

/**
 * Per axis of the cell, the largest n with a_i / n a lattice vector of the
 * crystal (its centrings are the translations the cell's operations hold):
 * 2 along each axis of a 2×2×2 supercell, 1 for a cell whose axes are
 * primitive lattice vectors.
 * @param {number[][]} centrings
 * @returns {number[]}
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
 * Which frame each plane's letters are read in, given x_conv = P x
 * (symmetryElementsInCell's `conventional`).
 *
 *   own           P absent, or |det P| = 1: the conventional cell in another
 *                 setting (lettersInOwnAxes) - its own axes.
 *   reduced       a supercell whose axes, divided by the largest n_i that
 *                 leave lattice vectors (axisDivisions), span a conventional
 *                 cell, |det(P diag(1/n))| = 1: a 2×2×2 supercell of the cell
 *                 on screen, whatever turn the conventional frame was given.
 *                 Its letters are that cell's, in the axes on screen, so a
 *                 glide along the on-screen b is b (and a quarter of it).
 *   conventional  any other cell (a primitive cell of a centred lattice, an
 *                 orthohexagonal or √2×√2 supercell): the conventional cell.
 * @param {number[] | null | undefined} P row-major
 * @param {SeitzOperation[]} operations the cell's, row-major (its centrings
 *   are the translations among them)
 * @returns {{frame: 'own' | 'reduced' | 'conventional', divisions: number[]}}
 */
export function letterAxes(P, operations) {
  return letterAxesOf(P, centringVectors(operations ?? []), (operations ?? []).map((op) => op.rotation));
}

/**
 * @param {number[] | null | undefined} P
 * @param {number[][]} centrings
 * @param {number[][]} [rotations] the cell's, row-major
 * @returns {{frame: 'own' | 'reduced' | 'conventional', divisions: number[]}}
 */
function letterAxesOf(P, centrings, rotations = []) {
  const divisions = axisDivisions(centrings);
  if (lettersInOwnAxes(P)) return { frame: 'own', divisions };
  const scaled = Math.abs(det3(P)) / (divisions[0] * divisions[1] * divisions[2]);
  // Rhombohedral axes of an R lattice (a third of its hexagonal cell, the
  // 3-fold permuting the axes: hexagonalAxes), or a supercell of them with
  // equal multiples: the Tables' other description of an R group, read in
  // its own axes. Any other primitive cell of it reads the conventional
  // cell's letters.
  const uniform = divisions.every((n) => n === divisions[0]);
  const threefold = trigonalAxis(rotations);
  if (uniform && Math.abs(scaled - 1 / 3) < 1e-6 && threefold && !hexagonalAxes(threefold)) {
    return { frame: divisions[0] > 1 ? 'reduced' : 'own', divisions };
  }
  const reduced = divisions.some((n) => n > 1) && Math.abs(scaled - 1) < 1e-6;
  return { frame: reduced ? 'reduced' : 'conventional', divisions };
}

/**
 * Every frame the letters of one cell are read in (see letterAxes): the cell's
 * own, the conventional cell's (each plane's conventionalSymbol, which the
 * space-group symbol is matched against), and the one its letters are shown
 * in. `crystal.hexagonal`: the crystal is hexagonal or trigonal, which
 * decides whether planes containing a 3-fold axis are read by the hexagonal
 * rule in every frame; `crystal.cubic`: it is cubic, which names general
 * glides g₁ and g₂ in every frame with the cube's axes; either undefined is
 * guessed from the rotations the cell keeps.
 * `symbol`: in rhombohedral axes without P, the context the space-group
 * symbol's letters are read in (hexagonal axes').
 * @param {CrystalFamily} crystal
 * @returns {{own: LetterContext, frame: any, shown: any, symbol?: LetterContext | null}}
 */
function letterFrames(rotations, centrings, P, crystal, metric) {
  const { hexagonal } = crystal;
  const own = letterContext(rotations, centrings, crystal);
  if (!P) {
    // Rhombohedral axes as the conventional cell: shown by the plain rule,
    // matched to the symbol (whose letters are hexagonal axes') by the
    // hexagonal one.
    const symbol = letterContext(rotations, centrings, crystal, true);
    return { own, frame: null, shown: null, symbol: symbol.trigonal !== own.trigonal ? symbol : null };
  }
  // In the conventional cell, a standard setting, only hexagonal axes have
  // rotations that are no signed permutation (x-y, -y, -z): without being
  // told, a cell that kept one of those is hexagonal, and its 3-fold is the
  // axes' own 3+ about [001]. An orthohexagonal cell can keep none of them
  // (only y,x,z and its kin), which is why the caller should say.
  const isHexagonal = hexagonal ?? conjugatedRotations(P, rotations).some((W) => !signedPermutation(W));
  const frame = letterFrame(P, centrings, rotations, isHexagonal ? HEXAGONAL_THREEFOLD : null, metric, crystal);
  const { frame: axes, divisions } = letterAxesOf(P, centrings, rotations);
  if (axes === 'own') return { own, frame, shown: null };
  if (axes === 'conventional') return { own, frame, shown: frame };
  // x_reduced = N x, N = diag(n); the conventional frame is x_conv = P N^-1 x_reduced.
  const N = [divisions[0], 0, 0, 0, divisions[1], 0, 0, 0, divisions[2]];
  let threefold = null;
  if (isHexagonal) {
    const toConventional = mul3(P, inverse3(N));
    const W = mul3(inverse3(toConventional), mul3(HEXAGONAL_THREEFOLD, toConventional));
    if (W.every((v) => nearlyInteger(v, 1e-6))) threefold = W.map((v) => Math.round(v) + 0);
  }
  return { own, frame, shown: { ...letterFrame(N, centrings, rotations, threefold, metric, crystal), shortest: false } };
}

/**
 * The map from a cell's fractional coordinates to its conventional cell's,
 * x_conv = P x, from moyo's standardisation of it: the conventional lattice
 * and the rotation R (std_rotation_matrix) taking the cell's Cartesian frame
 * to the conventional cell's, so P = (L_conv^T)^-1 R L^T. Rounded to twelfths
 * and then checked rather than trusted: every rotation of the cell's own
 * operations must be an integer matrix in the conventional cell (P W P^-1).
 * R is tried as given and transposed, since its layout is moyo's. Null when
 * neither fits (a cell moyo had to idealise a lot, say).
 * @param {number[][]} lattice rows a, b, c of the cell
 * @param {number[][]} conventionalLattice rows of its conventional cell
 * @param {number[]} rotation flat 3x3
 * @param {SeitzOperation[]} operations row-major, in the cell's basis
 * @returns {number[] | null} row-major P
 */
export function conventionalTransform(lattice, conventionalLattice, rotation, operations) {
  if (!lattice || !conventionalLattice || rotation?.length !== 9) return null;
  const columns = (rows) => [0, 1, 2].flatMap((i) => [rows[0][i], rows[1][i], rows[2][i]]);
  const cell = columns(lattice);
  const toConventional = inverse3(columns(conventionalLattice));
  const transposed = [0, 1, 2].flatMap((i) => [rotation[i], rotation[3 + i], rotation[6 + i]]);
  for (const R of [rotation, transposed]) {
    const raw = mul3(toConventional, mul3(R, cell));
    if (!raw.every((v) => Number.isFinite(v) && nearlyInteger(v * 12, 0.05))) continue;
    const P = raw.map((v) => Math.round(v * 12) / 12 + 0);
    if (Math.abs(det3(P)) < 1e-6) continue;
    const back = inverse3(P);
    if (operations.every(({ rotation: W }) => mul3(P, mul3(W, back)).every((v) => nearlyInteger(v, 1e-6)))) return P;
  }
  return null;
}

/** A plane normal h of this cell as the conventional cell's primitive integer normal, or null. */
function conventionalNormal(h, frame) {
  // h . x = d with x = P^-1 (x_conv - p): the row vector h P^-1, which is
  // parallel to h adj(P). P's entries are twelfths (conventionalTransform),
  // so 144 adj(P) is an integer matrix whatever P^-1's denominators are (the
  // fifths of a 5×1×1 supercell's).
  const P = frame.P;
  const adjugate = [
    P[4] * P[8] - P[5] * P[7], P[2] * P[7] - P[1] * P[8], P[1] * P[5] - P[2] * P[4],
    P[5] * P[6] - P[3] * P[8], P[0] * P[8] - P[2] * P[6], P[2] * P[3] - P[0] * P[5],
    P[3] * P[7] - P[4] * P[6], P[1] * P[6] - P[0] * P[7], P[0] * P[4] - P[1] * P[3],
  ];
  const scaled = [0, 1, 2].map((j) => 144 * (h[0] * adjugate[j] + h[1] * adjugate[3 + j] + h[2] * adjugate[6 + j]));
  if (!scaled.every((v) => nearlyInteger(v, 1e-3)) || scaled.every((v) => Math.abs(v) < 0.5)) return null;
  return primitiveDirection(scaled);
}

// ---------------------------------------------------------------------------
// Axes: lattice period along a direction
// ---------------------------------------------------------------------------

/**
 * Smallest f in (0, 1] with f u a lattice vector (centrings included). Every
 * such f u is a centring c plus integers, so its largest component k fixes
 * f = (c_k + n) / u_k: those candidates are all there is to try, whatever the
 * cell (1/5 along the long axis of a 5×1×1 supercell). f is then given as the
 * fraction it is (num/den), clear of the noise on the centrings.
 */
function axisPeriod(direction, centrings) {
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(direction[i]) > Math.abs(direction[m]) ? i : m), 0);
  const uk = direction[k];
  let best = 1;
  for (const c of centrings) {
    for (let n = Math.ceil(Math.min(0, uk) - c[k]); n <= Math.floor(Math.max(0, uk) - c[k]); n += 1) {
      const f = (c[k] + n) / uk;
      if (f < 1e-6 || f >= best - 1e-6) continue;
      if (direction.every((x, i) => nearlyInteger(f * x - c[i], 1e-5))) best = f;
    }
  }
  if (best === 1) return 1;
  for (let den = 2; ; den += 1) {
    const num = Math.round(best * den);
    if (Math.abs(num / den - best) < 1e-5) return num / den;
  }
}

/** The coordinate a line is parametrised by: one where the direction is +/-1, so its lattice translates stay integral. */
function lineParameterIndex(direction) {
  const unit = direction.findIndex((c) => Math.abs(c) === 1);
  return unit >= 0 ? unit : direction.findIndex((c) => c !== 0);
}

/** The point of the line where the parameter coordinate is zero. */
function lineAnchor(direction, point) {
  const i0 = lineParameterIndex(direction);
  return sub3(point, scale3(direction, point[i0] / direction[i0]));
}

/**
 * How far symmetryElementsInCell moved what it was given (with `tolerance`)
 * to draw the elements of an exact structure: a relaxed or rounded one, or a
 * slightly strained cell the search read as the higher group, is drawn as
 * the symmetrised structure.
 * @typedef {object} Symmetrisation
 * @property {number} translations Å, the most an operation's translation
 *   was moved: rounded onto the cell's grid, the origin put on it where it
 *   is rational (idealOperations); 0 for exact operations, and for ones
 *   taken as they are
 * @property {number} lattice Å, how far the cell is from one its rotations
 *   map onto itself: the most a rotation changes the scalar product of two
 *   cell edges, divided by their summed length (of an edge with itself: how
 *   much its length changes)
 * @property {boolean} symmetrised either is more than float rounding (1e-9
 *   of the longest cell edge): the elements drawn are not quite the
 *   structure's own
 */

/** Float rounding in a Symmetrisation, as a part of the longest cell edge. */
const ROUNDING = 1e-9;

/**
 * Whether a structure that much off its symmetry (Å) is off it at all, not
 * just by float rounding: more than 1e-9 of the cell's longest edge.
 * @param {number} amount Å
 * @param {number[][]} lattice rows a, b, c (Å)
 * @returns {boolean}
 */
export function beyondRounding(amount, lattice) {
  return amount > ROUNDING * Math.max(...lattice.map(norm3));
}

/**
 * @param {Idealised | null} ideal
 * @param {number[][]} rotations the distinct rotations drawn
 * @param {number[][] | null} lattice
 * @returns {Symmetrisation}
 */
function symmetrisationOf(ideal, rotations, lattice) {
  if (!ideal || !lattice) return { translations: 0, lattice: 0, symmetrised: false };
  const G = metricOf(lattice);
  const lengths = lattice.map(norm3);
  let strain = 0;
  for (const W of rotations) {
    const image = mul3([W[0], W[3], W[6], W[1], W[4], W[7], W[2], W[5], W[8]], mul3(G, W));
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        strain = Math.max(strain, Math.abs(image[3 * i + j] - G[3 * i + j]) / (lengths[i] + lengths[j]));
      }
    }
  }
  return {
    translations: ideal.moved,
    lattice: strain,
    symmetrised: beyondRounding(ideal.moved, lattice) || beyondRounding(strain, lattice),
  };
}

// ---------------------------------------------------------------------------
// Enumeration
// ---------------------------------------------------------------------------

/**
 * Every symmetry element of the group that meets the unit cell [0,1]^3
 * (closed: an element on a cell face is drawn on both opposite faces, as a
 * space-group diagram draws it at every corner).
 *
 * @param {SeitzOperation[]} operations row-major, in the cell's own basis,
 *   centring translations included (moyo's operations for a conventional cell;
 *   for any other cell, its extra lattice translations too)
 * @param {{handedness?: number, conventional?: number[] | null, hexagonal?: boolean,
 *   cubic?: boolean, lattice?: number[][] | null, filtered?: boolean, tolerance?: number | null,
 *   symmetrisation?: Symmetrisation | null}} [options]
 *   handedness: the sign of the lattice's determinant. A left-handed basis
 *   mirrors the screw senses. conventional: for a cell that is not the
 *   conventional one, the row-major P with x_conv = P x. The glide letters of
 *   another setting are then read in its own axes, those of a supercell that
 *   divides into conventional cells in such a cell with the axes on screen,
 *   those of any other cell in the conventional cell (letterAxes); every
 *   plane's conventionalSymbol is read in the conventional cell.
 *   hexagonal: the crystal is hexagonal or trigonal (space groups 143-194),
 *   so planes containing its 3-fold axis are lettered by the hexagonal rule
 *   even in a cell that keeps no 3-fold; false (any other group): never by
 *   the hexagonal rule, even in a cell of a cubic crystal that keeps just one
 *   of its 3-folds. Left out, it is guessed from the rotations the cell
 *   keeps, which an orthohexagonal cell and a cubic crystal's hexagonal cell
 *   can defeat.
 *   cubic: the crystal is cubic (space groups 195-230), so a general glide
 *   read in the cube's axes is named g₁ or g₂ where the Tables' extended
 *   symbols name it so (cubicGeneralGlide), even in a cell that keeps fewer
 *   than two of its 3-folds; false: never. Left out, it is guessed from the
 *   rotations the cell keeps (3-folds about more than one axis).
 *   lattice: the cell's rows a, b, c (Cartesian). Operations that are no
 *   isometry of it are dropped (isometryOperations), and a glide read in
 *   another frame is given as its shortest vector; without it, the shortest
 *   in that frame's fractional coordinates.
 *   filtered: the operations are already the structure's true ones, tested
 *   by the caller at its own tolerance (the Symmetry card's trueOperations):
 *   no second isometry test, so the elements drawn and the rotations the
 *   caller counts come from one set of operations. `lattice` then only
 *   measures the glides.
 *   tolerance: the symmetry search's, in Å, with `lattice`: the operations
 *   are made exact first (idealOperations), so a relaxed or rounded
 *   structure gets the elements of the ideal one - every copy on a cell
 *   face on both faces, no position read as 1 instead of 0, no sliver of a
 *   plane along an edge. Where its origin is off the grid (moved on
 *   purpose), what is on a face or an edge and what only touches the cell
 *   is decided with the tolerance too (Bounds). Without it the operations
 *   are taken as they are, and all of that decided to float rounding.
 *   symmetrisation: an object the finder fills in with how far it moved
 *   what it was given to draw it exactly (Symmetrisation), so the caller can
 *   say the elements are the symmetrised structure's.
 * @returns {SymmetryElement[]}
 */
export function symmetryElementsInCell(operations, {
  handedness = 1, conventional = null, hexagonal = undefined, cubic = undefined, lattice = null, filtered = false,
  tolerance = null, symmetrisation = null,
} = {}) {
  const kept = lattice && !filtered ? isometryOperations(operations, lattice) : operations;
  const ideal = lattice && tolerance ? idealise(kept, lattice, tolerance) : null;
  const usable = ideal ? ideal.operations : kept;
  // Near a face, or thin inside the cell: decided with the tolerance (Bounds).
  const bounds = ideal ? cellBounds(lattice, tolerance, ideal.grid) : null;
  const centrings = centringVectors(usable);
  /** @type {Map<string, any>} */
  const byRotation = new Map();
  for (const op of usable) {
    // A matrix that is no crystallographic rotation (rotationType null) is
    // no operation of a crystal: leave it out of everything, letters included.
    if (rotationType(op.rotation) === null) continue;
    const key = op.rotation.join(',');
    if (!byRotation.has(key)) byRotation.set(key, { W: op.rotation, translations: [] });
    const entry = byRotation.get(key);
    const t = op.translation.map(mod1);
    if (!entry.translations.some((u) => u.every((v, k) => Math.abs(v - t[k]) < EPS))) {
      entry.translations.push(t);
    }
  }

  const rotations = [...byRotation.values()].map(({ W }) => W);
  if (symmetrisation) Object.assign(symmetrisation, symmetrisationOf(ideal, rotations, lattice));
  const letters = letterFrames(rotations, centrings, conventional, { hexagonal, cubic }, lattice ? metricOf(lattice) : null);

  /** @type {Map<string, any>} */
  const found = new Map();
  const periods = new Map();

  for (const { W, translations } of byRotation.values()) {
    const info = analyseRotation(W, handedness);
    if (info.type === null || info.type === 1) continue;

    // Each operation is combined with exactly the lattice translations whose
    // element can meet the cell - the ranges come from the fixed-point
    // equation with x running over the cell, so they are tight rather than a
    // guessed box (see analyseRotation for each kind).
    for (const w0 of translations) {
      for (const t of translationsReachingCell(info, w0, bounds)) {
        const w = add3(w0, t);
        const intrinsic = scale3(apply3(info.S, w), 1 / info.order);
        const located = sub3(w, intrinsic);
        if (info.kind === 'point') {
          collectPoint(found, info, apply3(info.inverse, located), bounds);
        } else if (info.kind === 'line') {
          collectLine(found, info, located, intrinsic, centrings, periods, bounds);
        } else {
          collectPlane(found, info, located, intrinsic, letters, bounds);
        }
      }
    }
  }

  mergeCentresIntoBar3(found);
  const elements = [...found.values()].map((raw) => finishElement(raw, bounds));
  elements.sort(compareElements);
  return elements;
}

/**
 * The lattice translations t for which the element of (W, w0 + t) can meet the
 * cell, one per distinct element.
 *
 *   point  (I - W) x = w0 + t, so t_i = row_i . x - w0_i over the cell.
 *   line   t's component in the axis's parameter coordinate runs over
 *          0 .. |u_i0| - 1 (only 0 for a unit u_i0); the other two range
 *          over c_j . x + o_j (analyseRotation's tRows).
 *   plane  only h . t moves the plane: t = m e with h . e = 1, and
 *          h . x = (h . w0 + m) / 2 bounds m.
 */
function translationsReachingCell(info, w0, bounds) {
  // Elements within the tolerance outside a face are on it (Bounds).
  const widen = bounds?.face ?? null;
  /** @type {number[][]} */
  const out = [];
  if (info.kind === 'point') {
    const ranges = [0, 1, 2].map((i) => {
      const [lo, hi] = cubeRange(row(info.IminusW, i), widen);
      return integersIn(lo - w0[i], hi - w0[i]);
    });
    for (const a of ranges[0]) for (const b of ranges[1]) for (const c of ranges[2]) out.push([a, b, c]);
    return out;
  }
  if (info.kind === 'line') {
    const u = info.direction;
    for (let r = 0; r < Math.abs(u[info.i0]); r += 1) {
      const ranges = info.free.map((j, n) => {
        const [lo, hi] = cubeRange(info.tRows[n], widen);
        const offset = -w0[j] + (w0[info.i0] + r) * u[j] / u[info.i0];
        return integersIn(lo + offset, hi + offset);
      });
      for (const a of ranges[0]) {
        for (const b of ranges[1]) {
          const t = [0, 0, 0];
          t[info.i0] = r;
          t[info.free[0]] = a;
          t[info.free[1]] = b;
          out.push(t);
        }
      }
    }
    return out;
  }
  const [lo, hi] = cubeRange(info.h, widen);
  const hw = dot3(info.h, w0);
  for (const m of integersIn(2 * lo - hw, 2 * hi - hw)) out.push(scale3(info.step, m));
  return out;
}

/**
 * A -3 point is always an inversion centre ((-3)^3 = -1 there), and the
 * tables' -3 symbol already carries that centre. Listing and drawing the -1
 * as an element of its own would put two markers and two entries on one
 * point, so the -1 folds into the -3 element(s) through it: they carry its
 * operation, and the renderer draws the centre with them. Several -3 can share
 * a centre (four body diagonals at a cubic corner); each carries it.
 *
 * Where every -3 through the point only grazes the cell (collectPoint drops
 * those: garnet's Ia-3d and diamond's Fd-3m at (0,0,1)), the -1 still becomes
 * a copy of the -3 - same class, so the list counts it with the -3 it is a
 * lattice translate of - drawn as the centre alone, without the axis that
 * leaves the cell there. Either way the result does not depend on where the
 * origin puts the points relative to the cell faces.
 */
function mergeCentresIntoBar3(found) {
  for (const element of found.values()) {
    if (element.type !== -3) continue;
    const centreId = `I|${element.pointKey}`;
    const centre = found.get(centreId);
    if (!centre) continue;
    for (const op of centre.ops) element.ops.add(op);
    element.centre = true;
  }
  for (const element of [...found.values()]) {
    if (element.type === -3 && element.centre) found.delete(`I|${element.pointKey}`);
  }
  /** @type {Map<string, any> | undefined} */
  const grazing = found[GRAZING];
  if (!grazing) return;
  // One -3 per point: the first direction in a fixed order, so the -1 joins
  // the same class however the operations were listed.
  const entries = [...grazing.values()].sort((a, b) => a.direction.join(',').localeCompare(b.direction.join(',')));
  for (const entry of entries) {
    // A 6/m point: its -6 outranks the -3 there, as where the axis crosses
    // the cell (collectPoint), so the -1 stays a -1 of its own.
    if (entry.sixfold) continue;
    const centreId = `I|${entry.pointKey}`;
    const centre = found.get(centreId);
    if (!centre) continue;
    found.delete(centreId);
    const id = `R|${entry.direction.join(',')}|${entry.pointKey}`;
    found.set(id, {
      ...centre,
      id,
      kind: 'rotoinversion',
      type: -3,
      rank: 3,
      order: 3,
      direction: entry.direction,
      classKey: entry.classKey,
      ops: new Set([...centre.ops, ...entry.ops]),
      centre: true,
      centreOnly: true,
    });
  }
}

// Grazing -3s, by exact point: not elements of this cell, but the -1 at that
// point belongs to them - unless a -6 grazes there too (`sixfold`: a 6/m
// point keeps its -1). Kept on the side of `found` under a key no element
// uses.
const GRAZING = Symbol('grazing -3');

function rememberGrazingBar3(found, info, point, pointKey) {
  if (!found[GRAZING]) found[GRAZING] = new Map();
  const byDirection = found[GRAZING];
  const key = `${pointKey}|${info.direction.join(',')}`;
  let entry = byDirection.get(key);
  if (!entry) {
    entry = {
      pointKey,
      point,
      direction: info.direction,
      classKey: `R|${info.direction.join(',')}|${point.map((c) => keyNum(mod1(c))).join(',')}`,
      ops: new Set(),
      sixfold: false,
    };
    byDirection.set(key, entry);
  }
  if (info.type === -6) entry.sixfold = true;
  else entry.ops.add(operationToXyz(info.W, apply3(info.IminusW, point)));
}

function collectPoint(found, info, rawPoint, bounds) {
  if (!pointInCell(rawPoint, bounds)) return;
  const point = snap(rawPoint, bounds);
  const isInversion = info.type === -1;
  // A rotoinversion is its point AND its axis. One whose axis only grazes the
  // cell at that point (a -3 at a corner along a diagonal that leaves at once)
  // belongs to the neighbouring cell's picture, and drawing it would stack
  // four -3 symbols on every corner of a cubic cell.
  const pointKey = point.map(keyNum).join(',');
  if (!isInversion && !clipLine(point, info.direction, bounds)) {
    // Its -1 is still there and still in the cell, and it is still this -3's
    // centre: mergeCentresIntoBar3 needs to know, or the cell would show a
    // stray "-1" that a shifted origin (moving the point inside) does not.
    // Unless the point is a 6/m one: there the -6 outranks the -3, grazing
    // or not, and the -1 stays a -1 - as at the lattice translates of the
    // point where the axis does cross the cell.
    if (info.type === -3 || info.type === -6) rememberGrazingBar3(found, info, point, pointKey);
    return;
  }
  const id = isInversion ? `I|${pointKey}` : `R|${info.direction.join(',')}|${pointKey}`;
  // Before -n replaces a lower rotoinversion on the same point (6/m carries
  // both -6 and -3 there), keep the higher one.
  const existing = found.get(id);
  const rank = -info.type;
  if (existing && existing.rank >= rank) {
    existing.ops.add(operationToXyz(info.W, apply3(info.IminusW, point)));
    return;
  }
  const ops = existing?.ops ?? new Set();
  ops.add(operationToXyz(info.W, apply3(info.IminusW, point)));
  found.set(id, {
    id,
    family: 'inversion',
    kind: isInversion ? 'inversion' : 'rotoinversion',
    type: info.type,
    rank,
    pointKey,
    order: isInversion ? 2 : -info.type,
    screw: 0,
    direction: isInversion ? null : info.direction,
    point,
    classKey: isInversion
      ? `I|${point.map((c) => keyNum(mod1(c))).join(',')}`
      : `R|${info.direction.join(',')}|${point.map((c) => keyNum(mod1(c))).join(',')}`,
    ops,
  });
}

function collectLine(found, info, given, intrinsic, centrings, periods, bounds) {
  const u = info.direction;
  const [i, j] = [info.lineRows.i, info.lineRows.j];
  const off = apply3(info.inverse, [given[i], given[j], 0]);
  // Along a face within the tolerance: on it, and the operation with it.
  const raw = lineOnFaces(off, u, bounds);
  const located = raw.some((c, k) => c !== off[k]) ? apply3(info.IminusW, raw) : given;
  const segment = clipLine(raw, u, bounds);
  if (!segment) return;

  const anchor = lineAnchor(u, raw);
  const i0 = lineParameterIndex(u);
  const anchorKey = anchor.map((c, k) => (k === i0 ? '0' : keyNum(c))).join(',');
  const id = `A|${u.join(',')}|${anchorKey}`;

  const dirKey = u.join(',');
  if (!periods.has(dirKey)) periods.set(dirKey, axisPeriod(u, centrings));
  const period = periods.get(dirKey);

  // The screw part in units of the shortest lattice vector along the axis,
  // measured in the operation's own positive sense (an op that turns by
  // -360/n about u turns by +360/n about -u).
  const along = dot3(intrinsic, u) / (period * dot3(u, u));
  const signed = info.sense < 0 ? -along : along;
  const screw = ((Math.round(info.order * signed) % info.order) + info.order) % info.order;

  // The operation with its translation reduced along the axis, for listing.
  const reduced = add3(located, scale3(u, period * mod1(along)));
  const op = operationToXyz(info.W, reduced);

  const existing = found.get(id);
  if (existing) {
    existing.ops.add(op);
    if (info.order <= existing.order) return;
  }
  const ops = existing?.ops ?? new Set([op]);
  found.set(id, {
    id,
    family: 'axes',
    kind: screw ? 'screw' : 'rotation',
    type: info.type,
    order: info.order,
    screw,
    direction: u,
    point: anchor.map((c, k) => (k === i0 ? 0 : c)),
    segment,
    classKey: `A|${dirKey}|${lineClassAnchor(u, anchor, i0)}`,
    ops,
  });
}

/**
 * The anchor of a line, as a key shared by its lattice translates: the other
 * two coordinates of its point at x_i0 = 0, modulo 1. A translation t moves
 * that point by t - u t_i0 / u_i0, so with a unit u_i0 the key is just those
 * coordinates mod 1; otherwise the translates also shift it by r u / u_i0,
 * r = 0 .. |u_i0| - 1, and the least of those keys stands for all.
 */
function lineClassAnchor(u, anchor, i0) {
  let best = null;
  for (let r = 0; r < Math.abs(u[i0]); r += 1) {
    const key = anchor.map((c, k) => (k === i0 ? '0' : keyNum(mod1(c - (r * u[k]) / u[i0])))).join(',');
    if (best === null || key < best) best = key;
  }
  return best;
}

/**
 * A reflection's plane, its letter read in the frame the cell shows its
 * letters in (letterFrames: its own axes, a conventional cell with the axes on
 * screen, or the conventional cell), and the conventional letter as well.
 * @param {{own: LetterContext, frame: any, shown: any, symbol?: LetterContext | null}} letters
 */
function collectPlane(found, info, given, intrinsic, letters, bounds) {
  const h = info.h;
  const off = given[info.planeRow] * info.planeScale;
  // Through a corner or an edge within the tolerance: through it, and the
  // operation with it (step e, h . e = 1, moves h . x by its multiple).
  const d = planeOnCorners(h, off, bounds);
  const located = d === off ? given : add3(given, scale3(apply3(info.IminusW, info.step), d - off));
  const polygon = clipPlane(h, d, bounds);
  if (!polygon) return;
  const id = `P|${h.join(',')}|${keyNum(d)}`;
  const existing = found.get(id);
  if (existing) {
    return;
  }
  const own = classifyGlide(intrinsic, h, letters.own);
  const conventional = letters.frame ? conventionalGlide(intrinsic, h, letters.frame) : null;
  let glide = own;
  if (letters.shown === letters.frame) glide = conventional ?? own;
  else if (letters.shown) glide = conventionalGlide(intrinsic, h, letters.shown) ?? own;
  const op = operationToXyz(info.W, add3(located, glide.vector));
  found.set(id, {
    id,
    family: 'planes',
    kind: glide.letter === 'm' ? 'mirror' : 'glide',
    type: -2,
    order: 2,
    screw: 0,
    letter: glide.letter,
    conventionalLetter: letters.symbol ? classifyGlide(intrinsic, h, letters.symbol).letter : (conventional ?? own).letter,
    glide: glide.vector,
    glides: glide.glides,
    direction: info.direction,
    plane: { h, d },
    polygon,
    point: scale3(polygon.reduce((acc, p) => add3(acc, p), [0, 0, 0]), 1 / polygon.length),
    classKey: `P|${h.join(',')}|${keyNum(mod1(d))}`,
    ops: new Set([op]),
  });
}

/**
 * classifyGlide in another frame (letterFrame): the glide vector and the
 * plane's normal taken there, the letter read there, the vectors it names
 * brought back into this cell. Null when the normal does not map to a lattice
 * plane there (P was not a cell transformation).
 *
 * The letter names the glide modulo the lattice vectors in the plane, and its
 * canonical vector there can be a long one in this cell - (u + c)/2 of a
 * hexagonal-rule n is 3/2 of a rhombohedral axis - so in the conventional
 * frame of a cell with other axes each vector is given as the shortest of its
 * coset (shortestGlide). The two glides of a double glide plane e differ by a
 * centring vector in the plane, so theirs are only shortened by the frame's
 * whole vectors, or both would become one. A supercell that reads its letters
 * in a conventional cell with its own axes (frame.shortest false) shows that
 * cell's canonical vectors, as the conventional cell would.
 */
function conventionalGlide(g, h, frame) {
  const hc = conventionalNormal(h, frame);
  if (!hc) return null;
  const glide = classifyGlide(apply3(frame.P, g), hc, frame.context);
  const back = (v) => tidy(apply3(frame.inverse, frame.shortest ? shortestGlide(v, hc, frame, glide.letter !== 'e') : v));
  return { letter: glide.letter, vector: back(glide.vector), glides: glide.glides.map(back) };
}

/**
 * The shortest vector of v's coset modulo the frame's lattice vectors lying in
 * the plane h (its centrings too, unless `withCentrings` is false): Cartesian
 * length when the frame knows the cell's metric, else the frame's fractional
 * one. v itself on a tie, so a canonical vector that is already shortest
 * (a/2, c/2, (a+b)/2) stays.
 * @param {number[]} v in the frame
 * @param {number[]} h the plane's primitive normal in the frame
 * @param {{inverse: number[], context: LetterContext, metric: number[] | null}} frame
 * @param {boolean} withCentrings
 */
function shortestGlide(v, h, frame, withCentrings) {
  if (v.every((c) => Math.abs(c) < 1e-9)) return v;
  const lattice = planeLattice(h, frame.context.centrings, frame.context.cache);
  const basis = lattice.basis;
  const inPlane = withCentrings ? lattice.inPlane : [[0, 0, 0]];
  const size = (w) => {
    if (!frame.metric) return dot3(w, w);
    const x = apply3(frame.inverse, w);
    return dot3(x, apply3(frame.metric, x));
  };
  let best = v;
  let bestSize = size(v);
  const steps = basis ? [-2, -1, 0, 1, 2] : [0];
  for (const c of inPlane) {
    for (const i of steps) {
      for (const j of steps) {
        const w = basis ? add3(add3(v, c), add3(scale3(basis[0], i), scale3(basis[1], j))) : add3(v, c);
        const s = size(w);
        if (s < bestSize - 1e-9 * Math.max(1, bestSize)) {
          best = w;
          bestSize = s;
        }
      }
    }
  }
  return best;
}

function finishElement(raw, bounds) {
  /** @type {SymmetryElement} */
  const element = {
    id: raw.id,
    classKey: raw.classKey,
    family: raw.family,
    kind: raw.kind,
    symbol: '',
    label: '',
    order: raw.order,
    screw: raw.screw,
    glide: raw.glide ?? null,
    glides: raw.glides ?? null,
    conventionalSymbol: raw.conventionalLetter ?? null,
    direction: raw.direction,
    plane: raw.plane ?? null,
    point: raw.point,
    segment: raw.segment ?? null,
    polygon: raw.polygon ?? null,
    locus: '',
    text: '',
    operations: [...raw.ops].sort(),
    centre: !!raw.centre,
    centreOnly: !!raw.centreOnly,
  };
  if (raw.family === 'planes') {
    element.symbol = raw.letter;
    element.label = letterLabel(raw.letter);
    element.locus = formatPlane(raw.plane.h, raw.plane.d);
    element.text = `${element.label} ⊥ ${formatDirection(raw.direction)} at ${element.locus}`;
  } else if (raw.family === 'axes') {
    element.symbol = raw.screw ? `${raw.order}_${raw.screw}` : String(raw.order);
    element.label = screwLabel(raw.order, raw.screw);
    element.locus = formatLine(raw.direction, raw.point);
    element.text = `${element.label} ∥ ${formatDirection(raw.direction)} at ${element.locus}`;
  } else if (raw.kind === 'inversion') {
    element.symbol = '-1';
    element.label = '-1';
    element.locus = formatPoint(raw.point);
    element.text = `-1 at ${element.locus}`;
  } else {
    // A rotoinversion's element is its axis AND the point on it, and the
    // axis passes through the point, so the point says where both are.
    element.symbol = `-${raw.order}`;
    element.label = `-${raw.order}`;
    element.locus = formatPoint(raw.point);
    element.text = `${element.label} ∥ ${formatDirection(raw.direction)} at ${element.locus}`;
    // Its axis through the cell, for drawing the stub the symbol sits on.
    element.segment = clipLine(raw.point, raw.direction, bounds);
  }
  return element;
}

const KIND_ORDER = { mirror: 0, glide: 1, rotation: 0, screw: 0, inversion: 0, rotoinversion: 1 };

function compareElements(a, b) {
  return (FAMILY_ORDER[a.family] - FAMILY_ORDER[b.family])
    || (KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
    || (b.order - a.order)
    || (a.screw - b.screw)
    || a.symbol.localeCompare(b.symbol)
    || (a.direction ?? []).join(',').localeCompare((b.direction ?? []).join(','))
    || a.classKey.localeCompare(b.classKey)
    || a.id.localeCompare(b.id);
}

/** How far an element sits from the origin, to pick the copy a listing names. */
function originDistance(element) {
  if (element.plane) return Math.abs(element.plane.d);
  return dot3(element.point, element.point);
}

/**
 * The elements grouped by lattice translation: one entry per distinct element
 * of the space group, with every copy of it the cell holds. This is what a
 * listing wants - "4 ∥ [001] at x=0, y=0" once, not once per cell edge. The
 * entry is named after the copy nearest the origin, which is always one that
 * is drawn (a copy reduced mod 1 can be one that only touches the cell).
 *
 * @param {SymmetryElement[]} elements
 * @returns {Array<{classKey: string, family: string, representative: SymmetryElement, ids: string[]}>}
 */
export function groupByLatticeTranslation(elements) {
  /** @type {Map<string, {classKey: string, family: string, representative: SymmetryElement, ids: string[]}>} */
  const classes = new Map();
  for (const element of elements) {
    const entry = classes.get(element.classKey);
    if (!entry) {
      classes.set(element.classKey, {
        classKey: element.classKey, family: element.family, representative: element, ids: [element.id],
      });
      continue;
    }
    entry.ids.push(element.id);
    const here = originDistance(element);
    const there = originDistance(entry.representative);
    if (here < there - EPS || (Math.abs(here - there) <= EPS && element.id < entry.representative.id)) {
      entry.representative = element;
    }
  }
  return [...classes.values()];
}

/**
 * Counts per family, for the card's summary line.
 * @param {SymmetryElement[]} elements
 * @returns {{planes: number, axes: number, inversion: number}}
 */
export function countByFamily(elements) {
  const counts = { planes: 0, axes: 0, inversion: 0 };
  for (const element of elements) counts[element.family] += 1;
  return counts;
}
