// ui/BackendPanel/symmetryElements.js in cells other than the conventional
// one: the cells a user can load and draw the elements in ("Draw in this
// cell"). A cubic crystal in a cell that keeps one of its 3-folds, a strained
// cell analysed at a raised tolerance, a supercell of a primitive cell with
// the conventional volume, sheared cells whose axes and planes have no short
// lattice vectors along them, supercells with odd factors.
//
// The expectations come from the group itself: the conventional cell's own
// elements (the reference settings of the tables), and a brute force over
// lattice translations with bounds worked out per operation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  symmetryElementsInCell, groupByLatticeTranslation, formatFraction, lettersInOwnAxes, letterAxes,
  centringVectors, isometryOperations,
} from '../../docs/ui/BackendPanel/symmetryElements.js';

// --- the tables' reference settings, and the same crystal in another cell ----

function parseXyz(text) {
  const rotation = [];
  const translation = [];
  for (const part of text.split(',')) {
    const coeff = [0, 0, 0];
    let shift = 0;
    for (const term of part.trim().replace(/-/g, '+-').split('+').filter(Boolean)) {
      const m = term.match(/^(-?)(\d*)([xyz])$/);
      if (m) {
        coeff['xyz'.indexOf(m[3])] += (m[1] ? -1 : 1) * (m[2] ? Number(m[2]) : 1);
      } else {
        const [num, den] = term.split('/');
        shift += Number(num) / (den ? Number(den) : 1);
      }
    }
    rotation.push(...coeff);
    translation.push(shift);
  }
  return { rotation, translation };
}

const TABLES = JSON.parse(readFileSync(new URL('../../docs/data/symmetry_basics.json', import.meta.url), 'utf8'));

/** The reference setting's operations (centrings included). */
function tableGroup(number) {
  const g = TABLES.spacegroups.find((s) => s.is_reference_setting && Number(s.it_number) === number);
  return g.symops_xyz.map(parseXyz);
}

const det3 = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
  + m[2] * (m[3] * m[7] - m[4] * m[6]);
const inverse3 = (m) => {
  const d = det3(m);
  return [(m[4] * m[8] - m[5] * m[7]) / d, (m[2] * m[7] - m[1] * m[8]) / d, (m[1] * m[5] - m[2] * m[4]) / d,
    (m[5] * m[6] - m[3] * m[8]) / d, (m[0] * m[8] - m[2] * m[6]) / d, (m[2] * m[3] - m[0] * m[5]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d, (m[1] * m[6] - m[0] * m[7]) / d, (m[0] * m[4] - m[1] * m[3]) / d];
};
const mul3 = (a, b) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j]
  + a[3 * i + 2] * b[6 + j]));
const apply3 = (m, v) => [0, 1, 2].map((i) => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
const wrap = (x) => { const r = x - Math.floor(x); return r > 1 - 1e-9 ? 0 : r; };
const isInt = (x, tol = 1e-6) => Math.abs(x - Math.round(x)) < tol;
const diag = (a, b, c) => [a, 0, 0, 0, b, 0, 0, 0, c];

/**
 * The crystal's operations in the cell x_conv = P x: those integral there,
 * each with every lattice translation the cell holds (the conventional
 * lattice's vectors and centrings seen through P^-1, modulo 1, closed under
 * addition).
 */
function cellOps(ops, P) {
  const inverse = inverse3(P);
  const convCentrings = ops.filter((o) => o.rotation.every((v, k) => v === [1, 0, 0, 0, 1, 0, 0, 0, 1][k]))
    .map((o) => o.translation.map(wrap));
  const generators = [...[0, 1, 2].map((i) => [inverse[i], inverse[3 + i], inverse[6 + i]]),
    ...convCentrings.map((c) => apply3(inverse, c))].map((v) => v.map(wrap));
  const centrings = [[0, 0, 0]];
  const known = (v) => centrings.some((u) => u.every((x, k) => isInt(x - v[k], 1e-7)));
  for (let i = 0; i < centrings.length; i += 1) {
    for (const g of generators) {
      const v = centrings[i].map((x, k) => wrap(x + g[k]));
      if (!known(v)) centrings.push(v);
    }
  }
  const out = new Map();
  for (const { rotation, translation } of ops) {
    const raw = mul3(inverse, mul3(rotation, P));
    if (!raw.every((v) => isInt(v, 1e-9))) continue;
    const W = raw.map((v) => Math.round(v) + 0);
    for (const c of centrings) {
      const t = apply3(inverse, translation).map((v, k) => wrap(v + c[k]));
      out.set(`${W.join()}|${t.map((v) => Math.round(v * 1e6)).join()}`, { rotation: W, translation: t });
    }
  }
  return [...out.values()];
}

const planes = (els) => els.filter((e) => e.family === 'planes');
const lettersOf = (els) => [...new Set(planes(els).map((e) => e.symbol))].sort().join(' ');

/** Per lattice-translation class: the conventional letter (planes) or the symbol, counted. */
function classSignature(els) {
  const counts = new Map();
  for (const c of groupByLatticeTranslation(els)) {
    const key = c.representative.conventionalSymbol ?? c.representative.symbol;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort().map(([k, n]) => `${k}:${n}`).join(' ');
}

const FCC_PRIMITIVE = [0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0];
const BCC_PRIMITIVE = [-0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5];
const columns = (a, b, c) => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
/** The hexagonal cell with c along the cube's [111]: a = (a_c - b_c)/2, b = (b_c - c_c)/2 for F. */
const FCC_HEXAGONAL = columns([0.5, -0.5, 0], [0, 0.5, -0.5], [1, 1, 1]);
const BCC_HEXAGONAL = columns([1, -1, 0], [0, 1, -1], [0.5, 0.5, 0.5]);

// --- a cubic crystal in a cell that keeps one 3-fold -------------------------

test('a cubic crystal in a cell that keeps one 3-fold: no plane is lettered by the hexagonal rule', () => {
  for (const [number, P, allowed] of [
    [225, FCC_HEXAGONAL, 'g m'], // Fm-3m: m and g across <1-10>, no hexagonal b
    [227, FCC_HEXAGONAL, 'g m'], // Fd-3m
    [229, BCC_HEXAGONAL, 'e m'], // Im-3m: the e of the I cell's diagonal planes
    [230, BCC_HEXAGONAL, 'd'], // Ia-3d: d, not the hexagonal rule's c and n
    [220, BCC_HEXAGONAL, 'd'], // I-43d
    [225, mul3(FCC_PRIMITIVE, diag(2, 1, 1)), 'g m'],
    [225, mul3(FCC_PRIMITIVE, diag(3, 1, 1)), 'g m'],
  ]) {
    const els = symmetryElementsInCell(cellOps(tableGroup(number), P), { conventional: P, hexagonal: false });
    assert.equal(lettersOf(els), allowed, `${number} ${P}`);
    for (const e of planes(els)) assert.equal(e.symbol, e.conventionalSymbol, `${number}: ${e.text}`);
  }
});

test('a cubic crystal keeps its letters whichever 3-fold the cell keeps; a hexagonal one keeps the hexagonal rule', () => {
  // Every plane's letter is the one the conventional cell gives the same plane.
  const conventional = new Map(planes(symmetryElementsInCell(tableGroup(230), { hexagonal: false }))
    .map((e) => [e.plane.h.join(), e.symbol]));
  const els = symmetryElementsInCell(cellOps(tableGroup(230), BCC_HEXAGONAL), { conventional: BCC_HEXAGONAL, hexagonal: false });
  const inverse = inverse3(BCC_HEXAGONAL);
  for (const e of planes(els)) {
    // h . x = d in this cell is (h P^-1) . x_conv = d there.
    const raw = [0, 1, 2].map((j) => e.plane.h[0] * inverse[j] + e.plane.h[1] * inverse[3 + j] + e.plane.h[2] * inverse[6 + j]);
    const scale = raw.find((v) => Math.abs(v) > 1e-9);
    const h = raw.map((v) => Math.round(v / scale) + 0);
    assert.ok(conventional.has(h.join()), `${e.text}: ${h}`);
  }
  // P6_3/mmc (194) in a 2x1x1 supercell lost its 3-fold, and still reads its
  // planes by the hexagonal rule: the conventional cell's b, c and n.
  const P = diag(2, 1, 1);
  const hexEls = symmetryElementsInCell(cellOps(tableGroup(194), P), { conventional: P, hexagonal: true });
  assert.equal(lettersOf(symmetryElementsInCell(tableGroup(194), { hexagonal: true })), 'b c m n');
  assert.equal(lettersOf(hexEls), 'b c m n');
  for (const e of planes(hexEls)) assert.equal(e.symbol, e.conventionalSymbol, e.text);
});

// --- one test of which operations the crystal has ----------------------------

test('filtered: operations already tested by the caller are not tested again', () => {
  // Pm-3m in a cell strained by 0.5 %: a symmetry search at a raised tolerance
  // keeps all 48 rotations (and so does the card's trueOperations); the fixed
  // relative test of isometryOperations would keep 16.
  const ops = tableGroup(221);
  const strained = [[3.905, 0, 0], [0, 3.925, 0], [0, 0, 3.905]];
  const rotations = (list) => new Set(list.map((o) => o.rotation.join())).size;
  assert.equal(rotations(isometryOperations(ops, strained)), 16, 'the inner test alone drops 32 rotations');
  const all = symmetryElementsInCell(ops);
  const filtered = symmetryElementsInCell(ops, { lattice: strained, filtered: true });
  assert.equal(filtered.length, all.length);
  assert.equal(filtered.length, 211);
  assert.ok(filtered.some((e) => e.symbol === '-3'), 'the -3 of the symbol is drawn');
  // Without `filtered` the lattice still drops what is no isometry of it.
  assert.ok(symmetryElementsInCell(ops, { lattice: strained }).length < all.length);
});

// --- own letters only for a re-setting ---------------------------------------

test('letters are the cell\'s own only when P is integral and unimodular', () => {
  const fcc221 = mul3(FCC_PRIMITIVE, diag(2, 2, 1));
  assert.ok(Math.abs(Math.abs(det3(fcc221)) - 1) < 1e-12, 'the conventional volume');
  assert.equal(lettersInOwnAxes(fcc221), false);
  assert.equal(lettersInOwnAxes(mul3(FCC_PRIMITIVE, diag(4, 1, 1))), false);
  assert.equal(lettersInOwnAxes(mul3(BCC_PRIMITIVE, diag(2, 1, 1))), false);
  assert.equal(lettersInOwnAxes([0, 1, 0, 1, 0, 0, 0, 0, -1]), true, 'axes swapped');
  assert.equal(lettersInOwnAxes([1, 0, 1, 0, 1, 0, 0, 0, 1]), true, 'another cell of the lattice');
  assert.equal(lettersInOwnAxes(null), true);
  for (const [number, P] of [[225, fcc221], [227, fcc221], [229, mul3(BCC_PRIMITIVE, diag(2, 1, 1))]]) {
    const ops = cellOps(tableGroup(number), P);
    assert.equal(letterAxes(P, ops).frame, 'conventional', `${number}`);
    const els = symmetryElementsInCell(ops, { conventional: P, hexagonal: false });
    for (const e of planes(els)) assert.equal(e.symbol, e.conventionalSymbol, `${number}: ${e.text}`);
  }
  // Diamond's d planes stay d (they read c and g in the cell's own axes).
  const si = symmetryElementsInCell(cellOps(tableGroup(227), fcc221), { conventional: fcc221, hexagonal: false });
  assert.equal(lettersOf(si), 'd g m');
});

// --- sheared cells ------------------------------------------------------------

/**
 * The 2-fold axes (2 and 2_1, alone or as the square of a 4 or 6) of the
 * operations that meet the cell, by brute force: every 2-fold combined with
 * every lattice translation in a box a few times as wide as its matrix.
 */
function twofoldLines(ops) {
  const lines = new Set();
  for (const { rotation: W, translation } of ops) {
    if (Math.round(det3(W)) !== 1 || W[0] + W[4] + W[8] !== -1) continue;
    const S = W.map((v, k) => v + [1, 0, 0, 0, 1, 0, 0, 0, 1][k]);
    let u = [0, 1, 2].map((j) => [S[j], S[3 + j], S[6 + j]]).find((c) => c.some((v) => v !== 0));
    const g = u.reduce((a, b) => { let [x, y] = [Math.abs(a), Math.abs(b)]; while (y) [x, y] = [y, x % y]; return x; }, 0);
    u = u.map((v) => v / g);
    if (u.find((v) => v !== 0) < 0) u = u.map((v) => -v);
    const reach = Math.max(...W.map(Math.abs)) + 3;
    for (let a = -reach; a <= reach; a += 1) {
      for (let b = -reach; b <= reach; b += 1) {
        for (let c = -reach; c <= reach; c += 1) {
          const w = translation.map((v, i) => v + [a, b, c][i]);
          const Ww = apply3(W, w);
          const x0 = w.map((v, i) => (v - (v + Ww[i]) / 2) / 2);
          let lo = -Infinity;
          let hi = Infinity;
          let inside = true;
          for (let i = 0; i < 3; i += 1) {
            if (u[i] === 0) { if (x0[i] < -1e-9 || x0[i] > 1 + 1e-9) inside = false; continue; }
            const p = -x0[i] / u[i];
            const q = (1 - x0[i]) / u[i];
            lo = Math.max(lo, Math.min(p, q));
            hi = Math.min(hi, Math.max(p, q));
          }
          if (!inside || !(hi - lo > 1e-6)) continue;
          const mid = x0.map((v, i) => v + u[i] * (lo + hi) / 2);
          lines.add(`${u.join()}|${mid.map((v) => v.toFixed(4)).join()}`);
        }
      }
    }
  }
  return lines;
}

/** The axes the code draws whose square is a 2-fold (2, 2_1, 4, 4_n, 6, 6_n), keyed as twofoldLines does. */
function codeTwofoldLines(els) {
  return new Set(els.filter((e) => e.family === 'axes' && e.order % 2 === 0).map((e) => {
    const mid = e.segment[0].map((v, i) => (v + e.segment[1][i]) / 2);
    return `${e.direction.join()}|${mid.map((v) => v.toFixed(4)).join()}`;
  }));
}

test('axes along directions with no unit component are all found ([3-20] of a sheared cell)', () => {
  for (const [number, P] of [
    [193, [0, -1, 0, 1, 1, 0, 0, 0, 1]], // P6_3/mcm with a' = b, b' = b - a
    [194, [0, -1, 0, 1, 1, 0, 0, 0, 1]],
    [47, [2, 3, 0, 1, 2, 0, 0, 0, 1]], // Pmmm with a' = 2a + b, b' = 3a + 2b
    [221, [2, 3, 0, 1, 2, 0, 0, 0, 1]],
  ]) {
    const ops = cellOps(tableGroup(number), P);
    const els = symmetryElementsInCell(ops, { conventional: P, hexagonal: number >= 143 && number <= 194 });
    const truth = twofoldLines(ops);
    const drawn = codeTwofoldLines(els);
    const missing = [...truth].filter((k) => !drawn.has(k));
    assert.deepEqual(missing, [], `${number} ${P}`);
    assert.ok([...truth].some((k) => k.startsWith('3,-2,0|')), 'the case has [3-20] axes');
  }
});

test('a re-set cell, however sheared, has the conventional cell\'s elements modulo lattice translations', () => {
  for (const P of [[2, 3, 0, 1, 2, 0, 0, 0, 1], [5, 7, 0, 2, 3, 0, 0, 0, 1], [0, -1, 0, 1, 1, 0, 0, 0, 1]]) {
    for (const number of [47, 51, 62, 64, 136, 193, 194]) {
      if (P[0] === 5 && number > 74) continue;
      const hexagonal = number >= 143 && number <= 194;
      const conventional = symmetryElementsInCell(tableGroup(number), { hexagonal });
      const els = symmetryElementsInCell(cellOps(tableGroup(number), P), { conventional: P, hexagonal });
      assert.equal(classSignature(els), classSignature(conventional), `${number} ${P}`);
    }
  }
});

test('mirrors in steep planes are mirrors; a plane with no short step does not throw', () => {
  for (const P of [[2, 3, 0, 1, 2, 0, 0, 0, 1], [5, 7, 0, 2, 3, 0, 0, 0, 1]]) {
    const els = symmetryElementsInCell(cellOps(tableGroup(47), P), { conventional: P });
    assert.equal(lettersOf(els), 'm', `Pmmm ${P}`);
    assert.ok(planes(els).some((e) => Math.max(...e.plane.h.map(Math.abs)) >= 3), 'a steep plane is there');
  }
  // Glides keep their conventional letters there too (Pnma: n, m, a).
  const P = [5, 7, 0, 2, 3, 0, 0, 0, 1];
  const pnma = symmetryElementsInCell(cellOps(tableGroup(62), P), { conventional: P });
  assert.equal([...new Set(planes(pnma).map((e) => e.conventionalSymbol))].sort().join(' '), 'a m n');
});

// --- supercells with odd factors ----------------------------------------------

test('screw axes and letters of a 5x1x1 or 7x1x1 supercell are the conventional cell\'s', () => {
  // P2_1/c (14): the 2_1 along b stays 2_1 in a 1x5x1 cell (its period is b/5,
  // one of the cell's five centrings).
  const P = diag(1, 5, 1);
  assert.equal(centringVectors(cellOps(tableGroup(14), P)).length, 5);
  const p21c = symmetryElementsInCell(cellOps(tableGroup(14), P), { conventional: P });
  const axes = p21c.filter((e) => e.family === 'axes');
  assert.ok(axes.length > 0 && axes.every((e) => e.symbol === '2_1'), axes.map((e) => e.text).join(' | '));
  for (const [number, Q] of [[62, diag(5, 1, 1)], [62, diag(7, 1, 1)], [136, diag(1, 1, 5)], [227, diag(5, 1, 1)]]) {
    // As the card says it: a 5x1x1 cell of Fd-3m keeps no 3-fold, and its
    // g₂ is still read in cubic axes.
    const crystal = { hexagonal: false, cubic: number >= 195 };
    const conventional = symmetryElementsInCell(tableGroup(number), crystal);
    const ops = cellOps(tableGroup(number), Q);
    const els = symmetryElementsInCell(ops, { conventional: Q, ...crystal });
    assert.equal(letterAxes(Q, ops).frame, 'reduced');
    // Every plane's letter (shown and conventional) is one the conventional cell has across that normal.
    const byNormal = new Map();
    for (const e of planes(conventional)) byNormal.set(e.direction.join(), (byNormal.get(e.direction.join()) ?? new Set()).add(e.symbol));
    for (const e of planes(els)) {
      const normal = e.direction.map((v, i) => v * Q[4 * i]);
      const g = normal.reduce((a, b) => { let [x, y] = [Math.abs(a), Math.abs(b)]; while (y) [x, y] = [y, x % y]; return x; }, 0);
      const key = normal.map((v) => v / g + 0).join();
      assert.ok(byNormal.get(key)?.has(e.conventionalSymbol), `${number} ${Q}: ${e.text} conventional ${e.conventionalSymbol}`);
      assert.equal(e.symbol, e.conventionalSymbol, `${number} ${Q}: ${e.text}`);
    }
  }
});

// --- formatFraction: one rule on the reduced fraction --------------------------

test('formatFraction: fractions in lowest terms; fifths, tenths and twentieths as their exact decimals', () => {
  // The tables' denominators, through noise.
  assert.equal(formatFraction(0.5), '½');
  assert.equal(formatFraction(1 / 3 + 5e-5), '⅓');
  assert.equal(formatFraction(-0.75), '-¾');
  assert.equal(formatFraction(1 / 24), '1/24');
  assert.equal(formatFraction(2), '2');
  assert.equal(formatFraction(-1), '-1');
  assert.equal(formatFraction(4e-5), '0');
  // Supercell denominators, only when nearly exact.
  assert.equal(formatFraction(1 / 9), '1/9');
  assert.equal(formatFraction(1 / 16), '1/16');
  assert.equal(formatFraction(1 / 7), '1/7');
  assert.equal(formatFraction(1 / 15), '1/15');
  assert.equal(formatFraction(1 / 9 + 5e-5), '0.1112');
  // Denominators 2^a 5^b: the exact decimal, however the value was reached (0.6 is 9/15 too).
  assert.equal(formatFraction(0.6), '0.6');
  assert.equal(formatFraction(0.2), '0.2');
  assert.equal(formatFraction(-0.6), '-0.6');
  assert.equal(formatFraction(1.2), '1.2');
  assert.equal(formatFraction(0.55), '0.55');
  assert.equal(formatFraction(0.1), '0.1');
  assert.equal(formatFraction(0.05), '0.05');
  assert.equal(formatFraction(0.6, { unicode: false }), '0.6');
  assert.equal(formatFraction(0.5, { unicode: false }), '1/2');
  // No small denominator: four decimals.
  assert.equal(formatFraction(0.0667), '0.0667');
  assert.equal(formatFraction(0.123456), '0.1235');
});
