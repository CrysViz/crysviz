// symmetrySymbol.js
//
// The symmetry elements a space-group symbol names: what the Symmetry card's
// Representatives view (one element per part of the symbol) draws first, and the directions its "along a direction"
// views draw everything along.
//
// The full Hermann-Mauguin symbol writes, for each symmetry direction of the
// crystal system, the axis along it and the plane across it: P4_2/mnm in full
// is P 4_2/m 2_1/n 2/m, so along [001] a 4_2 axis and a mirror normal to it,
// along [100] a 2_1 axis and an n-glide, along [1-10] a 2-fold axis and a
// mirror. One element of each, the copy nearest the cell centre, is a picture
// of the group that a student can read against its symbol; everything along
// one of those directions is what the International Tables draw looking down
// it (axes along it as their symbols, planes containing it as lines).
//
// The symmetry directions, per position of the symbol (ITA Table 2.1.3.1),
// in the conventional cell; one representative each:
//   triclinic      -
//   monoclinic     [100] [010] [001]   (the full symbol, P 1 2_1/c 1)
//   orthorhombic   [100] [010] [001]
//   tetragonal     [001] [100] [1-10]
//   trigonal       [001] [100] [1-10]  (R in hexagonal axes: [001] [100])
//   hexagonal      [001] [100] [1-10]
//   cubic          [001] [111] [1-10]  (the <100> set by [001], upright on screen)
//
// Elements drawn in another cell (a supercell, a primitive cell, other axes:
// the card's "Draw in this cell") are in that cell's axes, and the symbol's
// directions are taken there through x_conv = P x (conventionalTransform).
// The symbol is the conventional cell's, so its plane letters are matched
// against each plane's conventional letter (conventionalSymbol): in a Pbnm
// cell the a of P 2_1/n 2_1/m 2_1/a is the plane its own axes call b ⊥ [100].
//
// Pure arithmetic: node imports it (tools/unittest/symmetryelements.test.mjs).

/**
 * The full Hermann-Mauguin symbol of each space group, by number, in its
 * standard setting (moyo's 'Standard' cell): the reference settings' hm_full
 * of data/symmetry_basics.json, screws written n_m, except Nos. 47-74, which
 * that table gives in short form - there the full symbols of the
 * International Tables (Vol. A, Table 4.3.2.1) are used - and Nos. 108 and
 * 140, where the table writes "I 4 c c" and "I 4/m 2/c 2/c": across [1-10]
 * these groups have mirrors (and the double glide e between them), no c, and
 * the tables' symbols are I 4 c m and I 4/m 2/c 2/m.
 */
export const FULL_SYMBOLS = [
  "P 1", "P -1", "P 1 2 1", "P 1 2_1 1", "C 1 2 1", "P 1 m 1",
  "P 1 c 1", "C 1 m 1", "C 1 c 1", "P 1 2/m 1", "P 1 2_1/m 1", "C 1 2/m 1",
  "P 1 2/c 1", "P 1 2_1/c 1", "C 1 2/c 1", "P 2 2 2", "P 2 2 2_1", "P 2_1 2_1 2",
  "P 2_1 2_1 2_1", "C 2 2 2_1", "C 2 2 2", "F 2 2 2", "I 2 2 2", "I 2_1 2_1 2_1",
  "P m m 2", "P m c 2_1", "P c c 2", "P m a 2", "P c a 2_1", "P n c 2",
  "P m n 2_1", "P b a 2", "P n a 2_1", "P n n 2", "C m m 2", "C m c 2_1",
  "C c c 2", "A m m 2", "A e m 2", "A m a 2", "A e a 2", "F m m 2",
  "F d d 2", "I m m 2", "I b a 2", "I m a 2", "P 2/m 2/m 2/m", "P 2/n 2/n 2/n",
  "P 2/c 2/c 2/m", "P 2/b 2/a 2/n", "P 2_1/m 2/m 2/a", "P 2/n 2_1/n 2/a", "P 2/m 2/n 2_1/a", "P 2_1/c 2/c 2/a",
  "P 2_1/b 2_1/a 2/m", "P 2_1/c 2_1/c 2/n", "P 2/b 2_1/c 2_1/m", "P 2_1/n 2_1/n 2/m", "P 2_1/m 2_1/m 2/n", "P 2_1/b 2/c 2_1/n",
  "P 2_1/b 2_1/c 2_1/a", "P 2_1/n 2_1/m 2_1/a", "C 2/m 2/c 2_1/m", "C 2/m 2/c 2_1/e", "C 2/m 2/m 2/m", "C 2/c 2/c 2/m",
  "C 2/m 2/m 2/e", "C 2/c 2/c 2/e", "F 2/m 2/m 2/m", "F 2/d 2/d 2/d", "I 2/m 2/m 2/m", "I 2/b 2/a 2/m",
  "I 2_1/b 2_1/c 2_1/a", "I 2_1/m 2_1/m 2_1/a", "P 4", "P 4_1", "P 4_2", "P 4_3",
  "I 4", "I 4_1", "P -4", "I -4", "P 4/m", "P 4_2/m",
  "P 4/n", "P 4_2/n", "I 4/m", "I 4_1/a", "P 4 2 2", "P 4 2_1 2",
  "P 4_1 2 2", "P 4_1 2_1 2", "P 4_2 2 2", "P 4_2 2_1 2", "P 4_3 2 2", "P 4_3 2_1 2",
  "I 4 2 2", "I 4_1 2 2", "P 4 m m", "P 4 b m", "P 4_2 c m", "P 4_2 n m",
  "P 4 c c", "P 4 n c", "P 4_2 m c", "P 4_2 b c", "I 4 m m", "I 4 c m",
  "I 4_1 m d", "I 4_1 c d", "P -4 2 m", "P -4 2 c", "P -4 2_1 m", "P -4 2_1 c",
  "P -4 m 2", "P -4 c 2", "P -4 b 2", "P -4 n 2", "I -4 m 2", "I -4 c 2",
  "I -4 2 m", "I -4 2 d", "P 4/m 2/m 2/m", "P 4/m 2/c 2/c", "P 4/n 2/b 2/m", "P 4/n 2/n 2/c",
  "P 4/m 2_1/b 2/m", "P 4/m 2_1/n 2/c", "P 4/n 2_1/m 2/m", "P 4/n 2_1/c 2/c", "P 4_2/m 2/m 2/c", "P 4_2/m 2/c 2/m",
  "P 4_2/n 2/b 2/c", "P 4_2/n 2/n 2/m", "P 4_2/m 2_1/b 2/c", "P 4_2/m 2_1/n 2/m", "P 4_2/n 2_1/m 2/c", "P 4_2/n 2_1/c 2/m",
  "I 4/m 2/m 2/m", "I 4/m 2/c 2/m", "I 4_1/a 2/m 2/d", "I 4_1/a 2/c 2/d", "P 3", "P 3_1",
  "P 3_2", "R 3", "P -3", "R -3", "P 3 1 2", "P 3 2 1",
  "P 3_1 1 2", "P 3_1 2 1", "P 3_2 1 2", "P 3_2 2 1", "R 3 2", "P 3 m 1",
  "P 3 1 m", "P 3 c 1", "P 3 1 c", "R 3 m", "R 3 c", "P -3 1 2/m",
  "P -3 1 2/c", "P -3 2/m 1", "P -3 2/c 1", "R -3 2/m", "R -3 2/c", "P 6",
  "P 6_1", "P 6_5", "P 6_2", "P 6_4", "P 6_3", "P -6",
  "P 6/m", "P 6_3/m", "P 6 2 2", "P 6_1 2 2", "P 6_5 2 2", "P 6_2 2 2",
  "P 6_4 2 2", "P 6_3 2 2", "P 6 m m", "P 6 c c", "P 6_3 c m", "P 6_3 m c",
  "P -6 m 2", "P -6 c 2", "P -6 2 m", "P -6 2 c", "P 6/m 2/m 2/m", "P 6/m 2/c 2/c",
  "P 6_3/m 2/c 2/m", "P 6_3/m 2/m 2/c", "P 2 3", "F 2 3", "I 2 3", "P 2_1 3",
  "I 2_1 3", "P 2/m -3", "P 2/n -3", "F 2/m -3", "F 2/d -3", "I 2/m -3",
  "P 2_1/a -3", "I 2_1/a -3", "P 4 3 2", "P 4_2 3 2", "F 4 3 2", "F 4_1 3 2",
  "I 4 3 2", "P 4_3 3 2", "P 4_1 3 2", "I 4_1 3 2", "P -4 3 m", "F -4 3 m",
  "I -4 3 m", "P -4 3 n", "F -4 3 c", "I -4 3 d", "P 4/m -3 2/m", "P 4/n -3 2/n",
  "P 4_2/m -3 2/n", "P 4_2/n -3 2/m", "F 4/m -3 2/m", "F 4/m -3 2/c", "F 4_1/d -3 2/m", "F 4_1/d -3 2/c",
  "I 4/m -3 2/m", "I 4_1/a -3 2/d",
];

/** The full symbol of space group `number` (1-230), or null. */
export function fullSymbol(number) {
  return FULL_SYMBOLS[number - 1] ?? null;
}

/** @param {number} number @returns {string} */
export function crystalSystem(number) {
  if (number <= 2) return 'triclinic';
  if (number <= 15) return 'monoclinic';
  if (number <= 74) return 'orthorhombic';
  if (number <= 142) return 'tetragonal';
  if (number <= 167) return 'trigonal';
  if (number <= 194) return 'hexagonal';
  return 'cubic';
}

/** The symmetry direction of each position of the symbol, in the conventional cell (see the header). */
export function symbolDirections(number) {
  switch (crystalSystem(number)) {
    case 'monoclinic':
    case 'orthorhombic': return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    case 'tetragonal':
    case 'trigonal':
    case 'hexagonal': return [[0, 0, 1], [1, 0, 0], [1, -1, 0]];
    case 'cubic': return [[0, 0, 1], [1, 1, 1], [1, -1, 0]];
    default: return [];
  }
}

/**
 * One position of a symbol: '4_2/m' -> axis '4_2', plane 'm'; 'n' -> plane
 * only; '-3' -> axis only; '1' -> nothing along that direction.
 * @param {string} text
 * @returns {{text: string, axis: string | null, plane: string | null}}
 */
export function parseSymbolPart(text) {
  const m = /^(-?[1-6](?:_[1-6])?)?(?:\/?([a-z]))?$/.exec(text);
  if (!m || (!m[1] && !m[2])) return { text, axis: null, plane: null };
  return { text, axis: m[1] && m[1] !== '1' ? m[1] : null, plane: m[2] ?? null };
}

/**
 * A symbol's lattice letter and positions. Spaced as moyo and the table
 * write them ("P 4_2/m n m"); an unspaced short symbol is split too.
 * @param {string} symbol
 * @returns {{lattice: string, parts: string[]}}
 */
export function splitSymbol(symbol) {
  const text = String(symbol ?? '').trim();
  if (!text) return { lattice: '', parts: [] };
  if (/\s/.test(text)) {
    const [lattice, ...parts] = text.split(/\s+/);
    return { lattice, parts };
  }
  const lattice = text[0];
  const parts = text.slice(1).match(/-?[1-6](?:_[1-6])?(?:\/[a-z])?|[a-z]/g) ?? [];
  return { lattice, parts };
}

// --- small vector helpers ----------------------------------------------------

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);

/** Fractional -> Cartesian with a row-major lattice. */
function cart(f, lattice) {
  return [0, 1, 2].map((k) => f[0] * lattice[0][k] + f[1] * lattice[1][k] + f[2] * lattice[2][k]);
}

/** A lattice direction [uvw] as a Cartesian vector (not normalised). */
export function cartesianDirection(direction, lattice) {
  return cart(direction, lattice);
}

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) [x, y] = [y, x % y];
  return x;
}

/** Row-major 3x3 inverse. */
function inverse3(m) {
  const d = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  return [
    (m[4] * m[8] - m[5] * m[7]) / d, (m[2] * m[7] - m[1] * m[8]) / d, (m[1] * m[5] - m[2] * m[4]) / d,
    (m[5] * m[6] - m[3] * m[8]) / d, (m[0] * m[8] - m[2] * m[6]) / d, (m[2] * m[3] - m[0] * m[5]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d, (m[1] * m[6] - m[0] * m[7]) / d, (m[0] * m[4] - m[1] * m[3]) / d,
  ];
}

/**
 * A conventional-cell direction in the axes of the cell the elements are in,
 * x_conv = P x: u = P^-1 d, as the shortest integer vector along it, its
 * first non-zero component positive (a direction and its opposite are one
 * symmetry direction: [0-10] is written [010]). P null: the same axes.
 * @param {number[]} direction
 * @param {number[] | null} P row-major
 * @returns {number[]}
 */
export function directionInCell(direction, P) {
  if (!P) return [...direction];
  const inv = inverse3(P);
  const v = [0, 1, 2].map((i) => inv[3 * i] * direction[0] + inv[3 * i + 1] * direction[1] + inv[3 * i + 2] * direction[2]);
  for (let scale = 1; scale <= 48; scale += 1) {
    const w = v.map((c) => c * scale);
    if (!w.every((c) => Math.abs(c - Math.round(c)) < 1e-6)) continue;
    const ints = w.map((c) => Math.round(c));
    const g = ints.reduce((acc, c) => gcd(acc, c), 0) || 1;
    const sign = (ints.find((c) => c !== 0) ?? 1) < 0 ? -1 : 1;
    return ints.map((c) => (sign * c) / g + 0);
  }
  return v;
}

/**
 * The same symmetry direction as the cell's operations see it, written as the
 * tables write it when the cell allows: a supercell whose frame swaps a and b
 * of a tetragonal cell puts the symbol's [100] on the cell's [010], an
 * equivalent direction - and its own [100] is one too.
 * @param {number[]} direction in the cell
 * @param {number[]} wanted the conventional direction
 * @param {Array<{rotation: number[]}>} operations the cell's, row-major
 */
function preferredDirection(direction, wanted, operations) {
  if (direction.every((c, k) => c === wanted[k])) return direction;
  for (const { rotation: W } of operations) {
    const v = [0, 1, 2].map((i) => W[3 * i] * direction[0] + W[3 * i + 1] * direction[1] + W[3 * i + 2] * direction[2]);
    if (v.every((c, k) => c === wanted[k]) || v.every((c, k) => -c === wanted[k])) return [...wanted];
  }
  return direction;
}

/** Whether two lattice directions are (anti)parallel in Cartesian space. */
function parallel(a, b, lattice) {
  const u = cart(a, lattice);
  const v = cart(b, lattice);
  return norm(cross(u, v)) <= 1e-6 * norm(u) * norm(v);
}

/** Whether two lattice directions are perpendicular in Cartesian space. */
function perpendicular(a, b, lattice) {
  const u = cart(a, lattice);
  const v = cart(b, lattice);
  return Math.abs(dot(u, v)) <= 1e-6 * norm(u) * norm(v);
}

/** Cartesian distance from the point `c` (fractional) to an element's locus. */
function distanceTo(element, c, lattice) {
  const C = cart(c, lattice);
  if (element.family === 'planes' && element.polygon?.length >= 3) {
    const Q = element.polygon.map((p) => cart(p, lattice));
    const n = cross(sub(Q[1], Q[0]), sub(Q[2], Q[0]));
    return Math.abs(dot(n, sub(C, Q[0]))) / norm(n);
  }
  if (element.family === 'axes' && element.segment) {
    const a = cart(element.segment[0], lattice);
    const u = sub(cart(element.segment[1], lattice), a);
    return norm(cross(u, sub(C, a))) / norm(u);
  }
  return norm(sub(cart(element.point, lattice), C));
}

/** The element nearest the cell centre; ties to the lower locus, then id, so the pick is stable. */
function nearestCentre(list, lattice) {
  let best = null;
  let bestDistance = Infinity;
  for (const e of list) {
    const d = distanceTo(e, [0.5, 0.5, 0.5], lattice);
    if (best && Math.abs(d - bestDistance) <= 1e-6) {
      if ((e.locus < best.locus) || (e.locus === best.locus && e.id < best.id)) best = e;
    } else if (d < bestDistance) {
      best = e;
      bestDistance = d;
    }
  }
  return best;
}

/** Whether a line element passes through the fractional point p. */
function passesThrough(axis, p, lattice) {
  return distanceTo(axis, p, lattice) < 1e-6 * Math.max(1, norm(cart([1, 1, 1], lattice)));
}

/** The proper rotation axis along a rotoinversion's line: 3 for -3 and -6, 2 for -4. */
const ROTOINVERSION_AXIS = { '-3': '3', '-4': '2', '-6': '3' };

/**
 * Whether an element belongs to a direction: an axis or rotoinversion along
 * it, or a plane that contains it. Inversion centres belong to none.
 * @param {any} element
 * @param {number[]} direction in the elements' cell
 * @param {number[][]} lattice that cell's, row-major
 */
export function isAlongDirection(element, direction, lattice) {
  if (!element.direction) return false;
  if (element.family === 'planes') return perpendicular(element.direction, direction, lattice);
  if (element.kind === 'rotoinversion' && element.centreOnly) return false;
  return parallel(element.direction, direction, lattice);
}

/**
 * @typedef {object} SymbolPart
 * @property {string} text        the position as the full symbol writes it, e.g. '4_2/m', '-3', '1'
 * @property {string | null} axis  its axis symbol ('4_2', '-3', ...), or null
 * @property {string | null} plane its plane letter, or null
 * @property {number[] | null} direction  its symmetry direction in the elements' cell
 * @property {number[] | null} conventionalDirection  the same in the conventional cell
 * @property {string[]} ids       the elements drawn for it: its axis (and a rotoinversion's
 *   proper axis) and its plane, one copy each, nearest the cell centre
 * @property {string[]} copies    every copy in the cell of what `ids` draws: the same
 *   symbol in the same orientation (a rotoinversion's proper axes through any of its
 *   points), what hovering the part lights in a view that draws the whole cell
 * @property {string[]} along     everything along its direction: axes and rotoinversions
 *   along it, planes containing it, every copy in the cell (empty without a direction)
 * @property {string[]} missing   what the symbol names but the elements lack (an unknown frame)
 */

/**
 * @typedef {object} SymbolView
 * @property {string} lattice   the lattice letter, 'P', 'F', 'R', ...
 * @property {string} full      the full symbol, e.g. 'P 4_2/m 2_1/n 2/m'
 * @property {SymbolPart[]} parts
 * @property {string[]} ids     every element any part draws
 */

/**
 * What the symbol names, picked from the elements of one cell.
 *
 * @param {any[]} elements from symmetryElementsInCell
 * @param {object} options
 * @param {number} options.number   space-group number
 * @param {number[][]} options.lattice  the elements' cell, row-major
 * @param {number[] | null} [options.conventional]  x_conv = P x for a cell that is
 *   not the conventional one (the elements are in its axes); null: they are
 * @param {string} [options.short]  moyo's symbol, used only for a number the table lacks
 * @param {Array<{rotation: number[]}>} [options.operations]  the cell's own, row-major:
 *   with them a direction the frame put on an equivalent one is written as the tables do
 * @returns {SymbolView}
 */
export function symbolView(elements, { number, lattice, conventional = null, short = '', operations = [] }) {
  const { lattice: letter, parts: texts } = splitSymbol(fullSymbol(number) ?? short);
  const directions = symbolDirections(number);
  const parts = texts.map((text, k) => {
    const { axis, plane } = parseSymbolPart(text);
    const conventionalDirection = directions[k] ?? null;
    const direction = conventionalDirection
      ? preferredDirection(directionInCell(conventionalDirection, conventional), conventionalDirection, operations)
      : null;
    /** @type {string[]} */
    const ids = [];
    /** @type {string[]} */
    const missing = [];
    /** @type {any[]} */
    const copies = [];
    const along = (e) => !!direction && isAlongDirection(e, direction, lattice);
    if (axis === '-1') {
      const centres = elements.filter((e) => e.symbol === '-1' || (e.kind === 'rotoinversion' && e.centre));
      const centre = nearestCentre(centres, lattice);
      if (centre) {
        ids.push(centre.id);
        copies.push(...centres.filter((e) => e.symbol === centre.symbol));
      } else {
        missing.push(axis);
      }
    } else if (axis) {
      const axes = elements.filter((e) => e.symbol === axis && e.family !== 'planes' && along(e));
      const found = nearestCentre(axes, lattice);
      if (found) {
        ids.push(found.id);
        copies.push(...axes);
        // A rotoinversion's point with its proper axis through it, so the line shows.
        const proper = ROTOINVERSION_AXIS[axis];
        if (proper) {
          const lines = elements.filter((e) => e.symbol === proper && along(e));
          const line = nearestCentre(lines.filter((e) => passesThrough(e, found.point, lattice)), lattice);
          if (line) ids.push(line.id);
          copies.push(...lines.filter((e) => axes.some((a) => passesThrough(e, a.point, lattice))));
        }
      } else {
        missing.push(axis);
      }
    }
    if (plane) {
      const planes = elements.filter((e) => e.family === 'planes' && direction
        && parallel(e.direction, direction, lattice));
      // Exactly the symbol's letter, read where the symbol is (the conventional
      // cell): a plane of another letter is another element, so none of it is
      // missing rather than stood in for.
      const named = planes.filter((e) => (e.conventionalSymbol ?? e.symbol) === plane);
      const found = nearestCentre(named, lattice);
      if (found) {
        ids.push(found.id);
        copies.push(...named);
      } else {
        missing.push(plane);
      }
    }
    const alongIds = direction ? elementsAlong(elements, direction, lattice) : [];
    return {
      text, axis, plane, direction, conventionalDirection, ids,
      copies: [...new Set(copies.map((e) => e.id))], along: alongIds, missing,
    };
  });
  return { lattice: letter, full: [letter, ...texts].join(' '), parts, ids: [...new Set(parts.flatMap((p) => p.ids))] };
}

/**
 * The elements belonging to one direction: axes and rotoinversions along it
 * and the planes containing it, every copy in the cell.
 * @param {any[]} elements
 * @param {number[]} direction in the elements' cell
 * @param {number[][]} lattice
 * @returns {string[]} ids
 */
export function elementsAlong(elements, direction, lattice) {
  return elements.filter((e) => isAlongDirection(e, direction, lattice)).map((e) => e.id);
}
