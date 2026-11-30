// ui/BackendPanel/symmetryElements.js on structures that are not exact:
// relaxed, noisy, their coordinates given to four decimals. A symmetry search
// finds the right rotations there, but translations off by up to the
// tolerance - an exact group seen from an origin that is a little off - and
// the elements on the cell's faces went wrong with them: copies on one face
// only, positions read as 1 instead of 0, slivers of planes along an edge,
// "x0" in the operations. With the Symmetry card's tolerance the operations
// are made exact first (idealOperations), so such a structure must give the
// elements of the exact one, and a structure whose origin really is
// elsewhere keeps it, its elements exact relative to each other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  symmetryElementsInCell, groupByLatticeTranslation, formatFraction, idealOperations, rowMajorOperations, letterAxes,
  beyondRounding,
} from '../../docs/ui/BackendPanel/symmetryElements.js';
import { trueCellOperations, trueCellDeviation } from '../../docs/ui/BackendPanel/symmetryFrame.js';

const moyo = await import('../../docs/external/moyo-test/moyo_wasm.js');
moyo.initSync({ module: readFileSync(new URL('../../docs/external/moyo-test/moyo_wasm_bg.wasm', import.meta.url)) });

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
const SETTINGS = TABLES.spacegroups.map((g) => ({
  setting: g.setting_it_nc, number: Number(g.it_number), reference: g.is_reference_setting, ops: g.symops_xyz.map(parseXyz),
}));
const tableGroup = (number) => SETTINGS.find((s) => s.reference && s.number === number).ops;

const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const d2r = Math.PI / 180;
function cell(a, b, c, al, be, ga) {
  const ca = Math.cos(al * d2r); const cb = Math.cos(be * d2r); const cg = Math.cos(ga * d2r); const sg = Math.sin(ga * d2r);
  const cx = c * cb; const cy = c * (ca - cb * cg) / sg;
  return [[a, 0, 0], [b * cg, b * sg, 0], [cx, cy, Math.sqrt(c * c - cx * cx - cy * cy)]];
}
/** A cell of the right shape for group `number` (its settings' axes included: the lengths are what matter here). */
function latticeFor(number, setting = '') {
  if (setting.endsWith(':R')) return cell(6.1, 6.1, 6.1, 71, 71, 71);
  if (number <= 2) return cell(5.1, 6.3, 7.2, 81, 96, 103);
  if (number <= 74) return cell(5.1, 6.3, 7.2, 90, 90, 90);
  if (number <= 142) return cell(5.1, 5.1, 7.2, 90, 90, 90);
  if (number <= 194) return cell(5.1, 5.1, 7.2, 90, 90, 120);
  return cell(5.1, 5.1, 5.1, 90, 90, 90);
}
const cardOptions = (number, lattice, tolerance = 0.01) => ({
  hexagonal: number >= 143 && number <= 194, cubic: number >= 195, lattice, filtered: true, tolerance,
});

/** The operations seen from an origin moved by s: (W, w + (I - W) s), as moyo's are for a structure that is a little off. */
function moved(ops, s) {
  return ops.map(({ rotation: W, translation: w }) => ({
    rotation: W,
    translation: w.map((v, i) => v + s[i] - (W[3 * i] * s[0] + W[3 * i + 1] * s[1] + W[3 * i + 2] * s[2])),
  }));
}
function rng(seed) {
  let x = seed >>> 0;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
}
const symbols = (els) => {
  const c = {};
  for (const e of els) c[e.symbol] = (c[e.symbol] ?? 0) + 1;
  return c;
};
const MALFORMED = /[xyz]0|[+-]0(?![.\d/])/;

// --- the defect's own cases ---------------------------------------------------

test('P-1 with its centre 2e-6 off: all 27 centres, listed at (0, 0, 0), not (1, 0, 0)', () => {
  const lattice = cell(5, 5, 6, 90, 90, 90);
  const exact = symmetryElementsInCell([{ rotation: I, translation: [0, 0, 0] }, { rotation: I.map((v) => -v), translation: [0, 0, 0] }], { lattice, tolerance: 0.01 });
  const off = [{ rotation: I, translation: [0, 0, 0] }, { rotation: I.map((v) => -v), translation: [-4e-6, 0, 0] }];
  const els = symmetryElementsInCell(off, { lattice, tolerance: 0.01, filtered: true });
  assert.equal(els.length, 27);
  assert.deepEqual(els, exact);
  const listed = groupByLatticeTranslation(els).map((c) => c.representative.text);
  assert.ok(listed.includes('-1 at (0, 0, 0)'), listed.join(' | '));
  assert.ok(!listed.some((t) => t.includes('(1,')), listed.join(' | '));
});

test('P4mm with its origin moved by (-3e-6, 2e-6, 0): the 21 elements of the exact one, well-formed operations', () => {
  const ops = ['x,y,z', '-x,-y,z', '-y,x,z', 'y,-x,z', 'x,-y,z', '-x,y,z', '-y,-x,z', 'y,x,z'].map(parseXyz);
  const lattice = cell(5, 5, 6, 90, 90, 90);
  const exact = symmetryElementsInCell(ops, { lattice, tolerance: 0.01 });
  assert.equal(exact.length, 21);
  const off = moved(ops, [-3e-6, 2e-6, 0]);
  assert.deepEqual(symmetryElementsInCell(off, { lattice, tolerance: 0.01 }), exact);
  // Without the tolerance the operations are taken as they are, but their
  // text is still well formed: no "y0", "x+0", "-x0".
  const bare = symmetryElementsInCell(off);
  for (const e of bare) for (const op of e.operations) assert.doesNotMatch(op, MALFORMED, `${e.text}: ${op}`);
  for (const e of bare) assert.doesNotMatch(e.locus, MALFORMED, e.text);
});

// --- every setting --------------------------------------------------------------

test('every setting, its origin a little off (a quarter of the tolerance): the exact elements, byte for byte', () => {
  const rand = rng(11);
  let checked = 0;
  for (const { setting, number, ops } of SETTINGS) {
    const lattice = latticeFor(number, setting);
    const options = cardOptions(number, lattice);
    const exact = symmetryElementsInCell(ops, options);
    // Up to a quarter of the tolerance along each axis, in fractions of it: a
    // symmetry search's origin for a relaxed structure is off by under a
    // tenth of it (an average over the atoms).
    const s = lattice.map((r) => (rand() - 0.5) * 0.5 * 0.01 / Math.hypot(...r));
    const off = moved(ops, s);
    assert.deepEqual(symmetryElementsInCell(off, options), exact, setting);
    checked += 1;
  }
  assert.equal(checked, 527);
});

test('exact rational operations come back as they are, to the bit', () => {
  for (const { setting, number, ops } of SETTINGS) {
    const ideal = idealOperations(ops, latticeFor(number, setting), 0.01);
    ideal.forEach((op, k) => assert.deepEqual(op.translation, ops[k].translation, `${setting} #${k}`));
  }
});

test('operations that are no exact group up to a common origin are left as they are', () => {
  const ops = tableGroup(62);
  const lattice = latticeFor(62);
  // One operation off on its own by 0.05 of a cell edge (0.3 Å): no common origin explains it.
  const odd = ops.map((op, k) => (k === 3 ? { ...op, translation: op.translation.map((v, i) => (i === 0 ? v + 0.05 : v)) } : op));
  assert.equal(idealOperations(odd, lattice, 0.01), odd);
  // A rotation that is no integer matrix.
  const bent = [...ops, { rotation: [0.5, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0] }];
  assert.equal(idealOperations(bent, lattice, 0.01), bent);
  // No tolerance or no lattice: nothing to read "a little off" by.
  assert.equal(idealOperations(ops, null, 0.01), ops);
  assert.equal(idealOperations(ops, lattice, 0), ops);
});

// --- an origin that really is elsewhere ------------------------------------------

test('an origin moved on purpose stays where it is; the elements are exact relative to each other', () => {
  const ops = ['x,y,z', '-x,-y,z', '-y,x,z', 'y,-x,z', 'x,-y,z', '-x,y,z', '-y,-x,z', 'y,x,z'].map(parseXyz);
  const lattice = cell(5, 5, 6, 90, 90, 90);
  const options = { lattice, tolerance: 0.01 };
  // 0.137 is no fraction of the cell within 0.01 Å (5/36 is 0.0095 Å away on a finer grid than the cell's).
  const exact = symmetryElementsInCell(moved(ops, [0.137, 0.2113, 0]), options);
  const noisy = symmetryElementsInCell(moved(ops, [0.137 + 3e-5, 0.2113 - 2e-5, 0]), options);
  assert.deepEqual(symbols(noisy), symbols(exact));
  const texts = noisy.map((e) => e.text);
  assert.ok(texts.includes('4 ∥ [001] at x=0.137, y=0.2113'), texts.join(' | '));
  // The 4-fold and the 2-fold it contains on one line, each mirror through it.
  for (const e of noisy) assert.doesNotMatch(e.text, /\d\/\d/, e.text);
  const fourfold = noisy.find((e) => e.symbol === '4');
  for (const e of noisy.filter((x) => x.family === 'planes' && x.plane.h[2] === 0)) {
    const d = e.plane.h[0] * fourfold.point[0] + e.plane.h[1] * fourfold.point[1] - e.plane.d;
    assert.ok(Math.abs(d - Math.round(d * 2) / 2) < 1e-12, `${e.text} vs ${fourfold.text}`);
  }
  // Along the polar axis the origin is anything: P4mm moved by z = 0.137 is P4mm.
  assert.deepEqual(symmetryElementsInCell(moved(ops, [-2e-4, 1e-4, 0.137]), options), symmetryElementsInCell(ops, options));
});

test('an origin moved by tenths, or anywhere, is moved by no more than half the tolerance', () => {
  const cartesian = (L, f) => Math.hypot(...[0, 1, 2].map((k) => f[0] * L[0][k] + f[1] * L[1][k] + f[2] * L[2][k]));
  for (const { setting, number, ops, reference } of SETTINGS) {
    if (!reference) continue;
    const lattice = latticeFor(number, setting);
    for (const s of [[0.1, 0.2, 0.3], [0.137, 0.211, 0.303]]) {
      const given = moved(ops, s);
      const ideal = idealOperations(given, lattice, 0.01);
      let worst = 0;
      given.forEach((op, k) => {
        const d = op.translation.map((v, i) => ideal[k].translation[i] - v).map((v) => v - Math.round(v));
        worst = Math.max(worst, cartesian(lattice, d));
      });
      // A translation moves by twice its element's move at most (a 2-fold's (I - W) = 2).
      assert.ok(worst <= 0.01 + 1e-9, `${setting} moved by ${s}: translations changed by ${worst.toFixed(5)} Å`);
      // Tenths are no point of the cell's grid in any direction: nothing moves.
      if (s[0] === 0.1) assert.ok(worst < 1e-9, `${setting} moved by tenths: ${worst}`);
    }
  }
});

test('an origin moved along x only keeps y exact: the mirrors at y = 0 are on both faces', () => {
  const ops = ['x,y,z', '-x,-y,z', '-y,x,z', 'y,-x,z', 'x,-y,z', '-x,y,z', '-y,-x,z', 'y,x,z'].map(parseXyz);
  const lattice = cell(5, 5, 6, 90, 90, 90);
  const els = symmetryElementsInCell(moved(ops, [0.137, 2e-4, 0]), { lattice, tolerance: 0.01 });
  const loci = els.filter((e) => e.symbol === 'm' && e.direction.join() === '0,1,0').map((e) => e.locus).sort();
  assert.deepEqual(loci, ['y=0', 'y=1', 'y=½']);
  assert.ok(els.some((e) => e.text === '4 ∥ [001] at x=0.137, y=0'));
});

test('an origin moved obliquely keeps exact what is rational: R3m in rhombohedral axes, y - z', () => {
  const g = SETTINGS.find((s) => s.setting === '160:R');
  const lattice = latticeFor(160, '160:R');
  const options = { ...cardOptions(160, lattice), tolerance: 0.01 };
  const exact = symmetryElementsInCell(moved(g.ops, [0.137, 0, 0.25]), options);
  const noisy = symmetryElementsInCell(moved(g.ops, [0.137 + 4e-5, 3e-5, 0.25 - 2e-5]), options);
  const planes = (els) => els.filter((e) => e.family === 'planes' && e.direction.join() === '0,1,-1').map((e) => e.text).sort();
  assert.deepEqual(planes(noisy), planes(exact));
  assert.ok(planes(noisy).some((t) => /y-z=¼/.test(t)), planes(noisy).join(' | '));
});

test('a supercell: the pure translations set the grid (fifths of a 5×1×1 cell)', () => {
  const ops = [];
  for (let k = 0; k < 5; k += 1) {
    ops.push({ rotation: I, translation: [k / 5, 0, 0] }, { rotation: I.map((v) => -v), translation: [k / 5, 0, 0] });
  }
  const lattice = cell(25, 5, 6, 90, 90, 90);
  const exact = symmetryElementsInCell(ops, { lattice, tolerance: 0.01 });
  assert.equal(exact.filter((e) => e.symbol === '-1').length, 11 * 3 * 3);
  const noisy = symmetryElementsInCell(moved(ops, [-1.5e-4, 3e-4, -2e-4]), { lattice, tolerance: 0.01 });
  assert.deepEqual(noisy, exact);
  assert.ok(exact.some((e) => e.text === '-1 at (0.1, 0, 0)'));
});

test('formatFraction: a coordinate a hair from 3/22 is no 3/22; a supercell\'s ninths still are', () => {
  assert.equal(formatFraction(3 / 22 - 3e-6), '0.1364');
  assert.equal(formatFraction(1 / 9 + 1e-13), '1/9');
  assert.equal(formatFraction(1 / 3 + 5e-5), '⅓');
});

// --- moyo on structures that are a little off ---------------------------------------

/** Two general sites of group `number`, in its reference setting. */
function generated(number) {
  const ops = tableGroup(number);
  const pos = [];
  const num = [];
  const mod1 = (v) => v - Math.floor(v);
  for (const [Z, x] of [[14, [0.1371, 0.3513, 0.4127]], [8, [0.3319, 0.0823, 0.2291]]]) {
    for (const { rotation: W, translation: w } of ops) {
      const p = [0, 1, 2].map((i) => mod1(W[3 * i] * x[0] + W[3 * i + 1] * x[1] + W[3 * i + 2] * x[2] + w[i]));
      if (!pos.some((q, k) => num[k] === Z && q.every((v, i) => Math.abs(mod1(v - p[i] + 0.5) - 0.5) < 1e-6))) {
        pos.push(p);
        num.push(Z);
      }
    }
  }
  return { L: latticeFor(number), pos, num };
}
const toCartesian = (L, f) => [0, 1, 2].map((k) => f[0] * L[0][k] + f[1] * L[1][k] + f[2] * L[2][k]);
function toFractional(L, x) {
  const m = L.flat();
  const det = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const inv = [(m[4] * m[8] - m[5] * m[7]) / det, (m[2] * m[7] - m[1] * m[8]) / det, (m[1] * m[5] - m[2] * m[4]) / det,
    (m[5] * m[6] - m[3] * m[8]) / det, (m[0] * m[8] - m[2] * m[6]) / det, (m[2] * m[3] - m[0] * m[5]) / det,
    (m[3] * m[7] - m[4] * m[6]) / det, (m[1] * m[6] - m[0] * m[7]) / det, (m[0] * m[4] - m[1] * m[3]) / det];
  return [0, 1, 2].map((k) => x[0] * inv[k] + x[1] * inv[3 + k] + x[2] * inv[6 + k]);
}
/** Every atom moved by up to `amplitude` Å. */
function noisy(s, amplitude, seed) {
  const rand = rng(seed);
  return { ...s, pos: s.pos.map((p) => toFractional(s.L, toCartesian(s.L, p).map((v) => v + (rand() - 0.5) * 2 * amplitude / Math.sqrt(3)))) };
}
/** Cell and Cartesian coordinates written to four decimals, as an xyz file would. */
function fourDecimals(s) {
  const r = (v) => Math.round(v * 1e4) / 1e4;
  const L = s.L.map((row) => row.map(r));
  return { L, num: s.num, pos: s.pos.map((p) => toFractional(L, toCartesian(s.L, p).map(r))) };
}
function elementsOf(s, number, tolerance = 0.01) {
  const ds = moyo.analyze_cell(JSON.stringify({ positions: s.pos, lattice: { basis: s.L.flat() }, numbers: s.num }), tolerance, 'Standard');
  assert.equal(ds.number, number);
  return symmetryElementsInCell(rowMajorOperations(ds.operations), cardOptions(number, s.L, tolerance));
}

test('moyo on relaxed and rounded structures: the exact structure\'s elements, every copy on both faces', () => {
  for (const number of [62, 136, 141, 167, 194, 227]) {
    const s = generated(number);
    const exact = elementsOf(s, number);
    const listing = (els) => groupByLatticeTranslation(els).map((c) => c.representative.text).sort();
    for (const [what, cellOf] of [['1e-3 Å noise', noisy(s, 1e-3, number)], ['3e-3 Å noise', noisy(s, 3e-3, number + 1)], ['four decimals', fourDecimals(s)]]) {
      const els = elementsOf(cellOf, number);
      assert.deepEqual(symbols(els), symbols(exact), `${number}, ${what}`);
      assert.deepEqual(els.map((e) => e.text).sort(), exact.map((e) => e.text).sort(), `${number}, ${what}`);
      assert.deepEqual(listing(els), listing(exact), `${number}, ${what}`);
      for (const e of els) for (const op of e.operations) assert.doesNotMatch(op, MALFORMED, `${number}, ${what}: ${e.text}: ${op}`);
    }
  }
});

// --- the finder says when it symmetrised (the card's note) ------------------------------

/** symmetryElementsInCell's Symmetrisation for these operations. */
function symmetrisationOf(ops, options) {
  const report = { translations: -1, lattice: -1, symmetrised: null };
  symmetryElementsInCell(ops, { ...options, symmetrisation: report });
  return report;
}

test('symmetrisation: nothing for exact operations, in every setting and with an origin moved on purpose', () => {
  for (const { setting, number, ops } of SETTINGS) {
    const options = cardOptions(number, latticeFor(number, setting));
    const report = symmetrisationOf(ops, options);
    assert.equal(report.symmetrised, false, setting);
    assert.ok(report.translations < 1e-12 && report.lattice < 1e-12, `${setting}: ${JSON.stringify(report)}`);
    // An origin off the grid stays where it is: nothing was moved.
    assert.equal(symmetrisationOf(moved(ops, [0.1, 0.2, 0.3]), options).symmetrised, false, `${setting} moved by tenths`);
  }
  // Without a tolerance nothing is made exact, so nothing is reported either.
  const report = symmetrisationOf(moved(tableGroup(62), [1e-4, 0, 0]), { lattice: latticeFor(62) });
  assert.deepEqual(report, { translations: 0, lattice: 0, symmetrised: false });
});

test('symmetrisation: an origin a little off, and how far the operations were moved', () => {
  const lattice = latticeFor(62);
  // 2e-4 of 5.1 Å along x: the inversion's translation moves by twice that.
  const report = symmetrisationOf(moved(tableGroup(62), [2e-4, 0, 0]), cardOptions(62, lattice));
  assert.equal(report.symmetrised, true);
  assert.ok(Math.abs(report.translations - 2 * 2e-4 * 5.1) < 1e-9, JSON.stringify(report));
  assert.ok(report.lattice < 1e-12, JSON.stringify(report));
});

test('symmetrisation: a slightly strained cell read as the higher group', () => {
  // P4/mmm's rotations on a cell with b 0.002 Å longer than a: exact operations, but the 4-fold maps the
  // cell onto one 0.002 Å off.
  const ops = tableGroup(123);
  const report = symmetrisationOf(ops, cardOptions(123, cell(3.905, 3.907, 3.905, 90, 90, 90)));
  assert.equal(report.symmetrised, true);
  assert.equal(report.translations, 0);
  assert.ok(Math.abs(report.lattice - 0.002) < 1e-4, JSON.stringify(report));
  assert.equal(symmetrisationOf(ops, cardOptions(123, cell(3.905, 3.905, 3.905, 90, 90, 90))).symmetrised, false);
});

test('the card\'s note through moyo: exact structures none, relaxed and rounded ones all', () => {
  // As computeSymmetryElements decides it: the finder moved something, or
  // moyo's operations miss the atoms by more than float rounding
  // (trueCellDeviation) - moyo's own are exact for a relaxed structure whose
  // origin is off the grid, where the finder keeps the origin and moves
  // nothing.
  const noteOf = (s, number) => {
    const ds = moyo.analyze_cell(JSON.stringify({ positions: s.pos, lattice: { basis: s.L.flat() }, numbers: s.num }), 0.01, 'Standard');
    assert.equal(ds.number, number);
    const structure = { lattice: s.L, atoms: s.pos.map((position) => ({ position })), elements: s.num };
    const report = symmetrisationOf(trueCellOperations(ds.operations, structure, 0.01), cardOptions(number, s.L));
    const atoms = trueCellDeviation(ds.operations, structure, 0.01);
    return { ...report, atoms, note: report.symmetrised || beyondRounding(atoms, s.L) };
  };
  // An odd cell, so that rounding its Cartesian coordinates breaks the
  // symmetry (a 5.1 Å one's x and 2.55 - x round alike: still exact).
  const odd = (s) => ({ ...s, L: s.L.map((row) => row.map((v) => v * 1.0123457)) });
  const shifted = (s) => ({ ...s, pos: s.pos.map((p) => p.map((v, i) => v + [0.1, 0.2, 0.3][i])) });
  let atomsOnly = 0;
  for (const number of [62, 136, 141, 167, 194, 227]) {
    for (const [what, s] of [['', generated(number)], [' moved by tenths', shifted(generated(number))]]) {
      const exact = noteOf(s, number);
      assert.equal(exact.note, false, `${number}${what} exact: ${JSON.stringify(exact)}`);
      assert.ok(exact.atoms < 1e-12, `${number}${what} exact: ${JSON.stringify(exact)}`);
      for (const [how, cellOf] of [['1e-3 Å noise', noisy(s, 1e-3, number)], ['four decimals', fourDecimals(odd(s))]]) {
        const report = noteOf(cellOf, number);
        assert.equal(report.note, true, `${number}${what}, ${how}: ${JSON.stringify(report)}`);
        assert.ok(report.translations < 0.01 && report.lattice < 0.01 && report.atoms < 0.02,
          `${number}${what}, ${how}: ${JSON.stringify(report)}`);
        if (!report.symmetrised) atomsOnly += 1;
      }
    }
  }
  assert.ok(atomsOnly > 0, 'some only by the atoms');
});

// --- other cells of a hexagonal-family crystal ---------------------------------------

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
const wrap = (x) => {
  const r = x - Math.floor(x);
  return r > 1 - 1e-9 ? 0 : r;
};
const isInt = (x, tol = 1e-6) => Math.abs(x - Math.round(x)) < tol;

/** The crystal's operations in the cell x_conv = P x (as symmetrygsub.test.mjs builds them). */
function cellOps(ops, P) {
  const inverse = inverse3(P);
  const convCentrings = ops.filter((o) => o.rotation.every((v, k) => v === I[k])).map((o) => o.translation.map(wrap));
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

/** The planes' letters, shown/conventional, counted. */
function letterPairs(els) {
  const counts = new Map();
  for (const e of els.filter((x) => x.family === 'planes')) {
    const key = `${e.symbol}/${e.conventionalSymbol}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort().map(([k, n]) => `${k}:${n}`).join(' ');
}
const hexagonalCard = { hexagonal: true, cubic: false };
/** Rhombohedral axes of an R lattice (obverse): x_hex = RP x_rh. */
const RP = [2 / 3, -1 / 3, -1 / 3, 1 / 3, 1 / 3, -2 / 3, 1 / 3, 1 / 3, 1 / 3];
/** Another primitive cell of it, (a_r, b_r - a_r, c_r + a_r): the 3-fold still along [111], no longer permuting the axes. */
const SKEWED = mul3(RP, [1, -1, 1, 0, 1, 0, 0, 0, 1]);
/** A hexagonal cell sheared to (a, b, a+b+c): the 3-fold along [-1-11]. */
const SHEARED = [1, 0, 1, 0, 1, 1, 0, 0, 1];
const R_GROUPS = [146, 148, 155, 160, 161, 166, 167];
const DOUBLE = [2, 0, 0, 0, 2, 0, 0, 0, 2];

test('rhombohedral axes are told by the 3-fold permuting the axes, not by its direction', () => {
  for (const number of R_GROUPS) {
    const ops = tableGroup(number);
    // The Tables' rhombohedral axes, and a 2×2×2 supercell of them: their own letters.
    assert.equal(letterAxes(RP, cellOps(ops, RP)).frame, 'own', `${number} rhombohedral axes`);
    assert.equal(letterAxes(mul3(RP, DOUBLE), cellOps(ops, mul3(RP, DOUBLE))).frame, 'reduced', `${number} rhombohedral 2×2×2`);
    // A skewed primitive cell (and a 2×2×2 of it) with the 3-fold along [111]: the conventional cell's letters.
    for (const [what, P] of [['skewed primitive', SKEWED], ['skewed 2×2×2', mul3(SKEWED, DOUBLE)]]) {
      const cellOperations = cellOps(ops, P);
      assert.equal(letterAxes(P, cellOperations).frame, 'conventional', `${number} ${what}`);
      const els = symmetryElementsInCell(cellOperations, { conventional: P, ...hexagonalCard });
      for (const e of els.filter((x) => x.family === 'planes')) assert.equal(e.symbol, e.conventionalSymbol, `${number} ${what}: ${e.text}`);
    }
  }
  // R-3c: n and a/b/c in rhombohedral axes (ITA Table 1.3.1, footnote to c); c and n in any other primitive cell.
  assert.equal(letterPairs(symmetryElementsInCell(cellOps(tableGroup(167), RP), { conventional: RP, ...hexagonalCard })),
    'a/n:2 b/n:2 c/n:2 n/c:3');
  assert.equal(letterPairs(symmetryElementsInCell(SETTINGS.find((s) => s.setting === '167:R').ops, hexagonalCard)),
    'a/n:2 b/n:2 c/n:2 n/c:3');
  assert.equal(letterPairs(symmetryElementsInCell(cellOps(tableGroup(167), SKEWED), { conventional: SKEWED, ...hexagonalCard })),
    'c/c:5 n/n:8');
});

test('a hexagonal cell sheared so that its 3-fold runs along [-1-11] keeps the hexagonal rule', () => {
  for (let number = 143; number <= 194; number += 1) {
    const cellOperations = cellOps(tableGroup(number), SHEARED);
    assert.equal(letterAxes(SHEARED, cellOperations).frame, 'own', `${number}`);
    const els = symmetryElementsInCell(cellOperations, { conventional: SHEARED, ...hexagonalCard });
    for (const e of els.filter((x) => x.family === 'planes')) assert.equal(e.symbol, e.conventionalSymbol, `${number}: ${e.text}`);
  }
  assert.equal(letterPairs(symmetryElementsInCell(cellOps(tableGroup(167), SHEARED), { conventional: SHEARED, ...hexagonalCard })),
    'c/c:9 n/n:12');
});

test('a 6/m point whose axis only grazes the cell keeps its -1: no "-3" these groups list nowhere else', () => {
  const inversionSymbols = (els) => [...new Set(els.filter((e) => e.family === 'inversion').map((e) => e.symbol))].sort().join(' ');
  for (let number = 143; number <= 194; number += 1) {
    const sheared = symmetryElementsInCell(cellOps(tableGroup(number), SHEARED), { conventional: SHEARED, ...hexagonalCard });
    assert.equal(inversionSymbols(sheared), inversionSymbols(symmetryElementsInCell(tableGroup(number), hexagonalCard)), `${number}`);
  }
  for (const number of [175, 191, 192]) {
    const els = symmetryElementsInCell(cellOps(tableGroup(number), SHEARED), { conventional: SHEARED, ...hexagonalCard });
    const corners = els.filter((e) => e.family === 'inversion' && e.point.every((x) => isInt(x, 1e-9)));
    // -1 at all eight corners, lattice translates of one point; the -6 where its axis crosses the cell.
    assert.equal(corners.filter((e) => e.symbol === '-1').length, 8, `${number}`);
    assert.deepEqual(corners.filter((e) => e.symbol !== '-1').map((e) => e.text).sort(),
      ['-6 ∥ [11-1] at (0, 0, 1)', '-6 ∥ [11-1] at (1, 1, 0)'], `${number}`);
    assert.ok(!els.some((e) => e.centreOnly), `${number}`);
  }
});

// --- steep forms ---------------------------------------------------------------------

test('a 2×1×1 cell of an F primitive cell, its origin moved by tenths: drawn where it is, not on a steep form\'s fine grid', () => {
  // Its 3-folds run along [3-2-2]: on the planes 3x - 2y - 2z = const the
  // cell's grid is 0.014 Å apart, so every origin is within the tolerance of
  // one; such forms do not tell a rational origin.
  const P = mul3([0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0], [2, 0, 0, 0, 1, 0, 0, 0, 1]);
  const conventional = latticeFor(225);
  const lattice = [0, 1, 2].map((i) => [0, 1, 2].map((k) => P[i] * conventional[0][k] + P[3 + i] * conventional[1][k] + P[6 + i] * conventional[2][k]));
  for (const number of [196, 202, 203, 209, 210, 216, 219, 225, 226, 227, 228]) {
    const ops = moved(cellOps(tableGroup(number), P), [0.1, 0.2, 0.3]);
    const options = { conventional: P, hexagonal: false, cubic: true, lattice, filtered: true };
    const texts = (els) => els.map((e) => e.text).sort();
    assert.deepEqual(texts(symmetryElementsInCell(ops, { ...options, tolerance: 0.01 })), texts(symmetryElementsInCell(ops, options)), `${number}`);
  }
});

test('a cell that keeps reflections of one orientation only, its origin a little off: brought back, no sliver on an edge', () => {
  // The operations see one direction, x + 2y (or 2x - 3y): no cell axis, no
  // polar plane - the row itself is what is put on the grid. Off by 1e-5 of
  // the cell, a plane through the cell's edge cut a sliver of it and was listed.
  for (const [number, P] of [[156, [2, 1, 0, -1, 1, 0, 0, 0, 1]], [158, [2, 1, 0, -1, 1, 0, 0, 0, 1]],
    [161, [1, 0, 0, 0, 3, 0, 0, 0, 1]], [161, [3, 0, 0, 0, 1, 0, 0, 0, 1]]]) {
    const conventional = latticeFor(number);
    const lattice = [0, 1, 2].map((i) => [0, 1, 2].map((k) => P[i] * conventional[0][k] + P[3 + i] * conventional[1][k]
      + P[6 + i] * conventional[2][k]));
    const options = { conventional: P, hexagonal: true, cubic: false, lattice, tolerance: 0.01 };
    const ops = cellOps(tableGroup(number), P);
    const exact = symmetryElementsInCell(ops, options);
    assert.equal(new Set(exact.filter((e) => e.family === 'planes').map((e) => e.direction.join())).size, 1, `${number} ${P}`);
    for (const s of [[3e-5, -2e-5, 1e-5], [-4e-5, 1e-5, 0]]) {
      assert.deepEqual(symmetryElementsInCell(moved(ops, s), options), exact, `${number} ${P} moved by ${s}`);
    }
  }
});

// --- an origin off the grid: the cell's faces and edges decided with the tolerance ------------

/** Lattice rows of the cell x_conv = P x of a conventional cell. */
const cellLattice = (P, conventional) => [0, 1, 2].map((i) => [0, 1, 2].map((k) => P[i] * conventional[0][k]
  + P[3 + i] * conventional[1][k] + P[6 + i] * conventional[2][k]));
/** Elements counted by symbol and direction, and the stubs among them: a part inside the cell under 0.01 Å. */
function shape(els, lattice) {
  const cart = (v) => toCartesian(lattice, v);
  const length = (a, b) => Math.hypot(...cart(a.map((x, i) => x - b[i])));
  const stubs = els.filter((e) => {
    if (e.segment && length(e.segment[0], e.segment[1]) < 0.01) return true;
    if (!e.polygon) return false;
    // the least width of the polygon, in Å
    const c = e.polygon.map(cart);
    let width = Infinity;
    c.forEach((p, i) => {
      const side = c[(i + 1) % c.length].map((x, k) => x - p[k]);
      const len = Math.hypot(...side);
      if (len < 1e-12) return;
      width = Math.min(width, Math.max(...c.map((q) => {
        const v = q.map((x, k) => x - p[k]);
        return Math.hypot(side[1] * v[2] - side[2] * v[1], side[2] * v[0] - side[0] * v[2], side[0] * v[1] - side[1] * v[0]) / len;
      })));
    });
    return width < 0.01;
  });
  const counts = {};
  for (const e of els) counts[`${e.symbol} ${e.direction ?? ''}`] = (counts[`${e.symbol} ${e.direction ?? ''}`] ?? 0) + 1;
  return { counts: Object.entries(counts).sort().map(([k, n]) => `${k}:${n}`).join(' '), stubs: stubs.map((e) => e.text) };
}

test('an origin moved by tenths, then relaxed: the exact twin\'s elements, no sliver along an edge, no stub at a corner', () => {
  // Off the grid, the origin stays where the noisy structure has it, so the
  // elements are only known to within the noise. A plane through a cell edge
  // in the exact twin (2x - y = -1 of P6_3/mmc moved by (0.1, 0.2, 0.3))
  // left a sliver inside the cell, or none; a 3-fold of a primitive F cell
  // passing a corner a stub 2e-4 of the cell long. Within the tolerance of
  // an edge or a face is on it; thinner or shorter than it inside the cell
  // only touches the cell.
  const FP = [0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0];
  const rand = rng(29);
  for (const [number, P] of [[192, I], [193, I], [194, I], [167, I], [219, FP], [225, FP], [227, FP]]) {
    const lattice = cellLattice(P, latticeFor(number));
    const options = { conventional: P === I ? null : P, hexagonal: number >= 143 && number <= 194, cubic: number >= 195, lattice,
      filtered: true, tolerance: 0.01 };
    const ops = cellOps(tableGroup(number), P);
    const s = [0.1, 0.2, 0.3];
    const exact = shape(symmetryElementsInCell(moved(ops, s), options), lattice);
    assert.deepEqual(exact.stubs, [], `${number} exact`);
    for (let k = 0; k < 6; k += 1) {
      // The origin off by up to 3e-4 Å along each axis, as a relaxed structure's is.
      const noise = lattice.map((r) => (rand() - 0.5) * 6e-4 / Math.hypot(...r));
      const noisy = shape(symmetryElementsInCell(moved(ops, s.map((v, i) => v + noise[i])), options), lattice);
      assert.equal(noisy.counts, exact.counts, `${number} ${P} off by ${noise}`);
      assert.deepEqual(noisy.stubs, [], `${number} ${P} off by ${noise}`);
    }
  }
});

test('an element a hair outside a face is on it: drawn on both faces, as the exact one is', () => {
  // Pmmm with its origin at x = -0.0015 (0.008 Å: too far to be put on the
  // grid, and y and z are off it anyway): the mirrors x = 0 and x = 1, the
  // 2-folds along [010] and [001] on both faces, the centres on them - as
  // with the origin at x = 0 (the mirror between stays where it is).
  const ops = tableGroup(47);
  const lattice = latticeFor(47);
  const options = { lattice, filtered: true, tolerance: 0.01 };
  const at = (x) => symmetryElementsInCell(moved(ops, [x, 0.137, 0.211]), options);
  const counts = (els) => shape(els, lattice).counts;
  assert.equal(counts(at(-0.0015)), counts(at(0)));
  assert.equal(counts(at(0.0013)), counts(at(0)));
  const mirrors = (els) => els.filter((e) => e.symbol === 'm' && e.direction.join() === '1,0,0').map((e) => e.locus).sort();
  assert.deepEqual(mirrors(at(-0.0015)), ['x=0', 'x=0.4985', 'x=1']);
  assert.deepEqual(mirrors(at(0.0013)), ['x=0', 'x=0.5013', 'x=1']);
});

test('exact operations: the same elements with the tolerance as without, every setting', () => {
  for (const { setting, number, ops } of SETTINGS) {
    const lattice = latticeFor(number, setting);
    const options = cardOptions(number, lattice);
    assert.deepEqual(symmetryElementsInCell(ops, options), symmetryElementsInCell(ops, { ...options, tolerance: null }), setting);
  }
});

test('a large tolerance never takes two grid positions for one: Fd-3m\'s d glides at ⅛ of a 4 Å cell stay there', () => {
  // ⅛ of 4 Å is 0.5 Å: within a tolerance of 0.6 Å of the face, but the face
  // only reaches a quarter of the grid's step (1/96 of the cell) for that.
  const ops = tableGroup(227);
  const lattice = cell(4, 4, 4, 90, 90, 90);
  const options = { cubic: true, hexagonal: false, lattice, filtered: true };
  const texts = (els) => els.map((e) => e.text).sort();
  assert.deepEqual(texts(symmetryElementsInCell(ops, { ...options, tolerance: 0.6 })), texts(symmetryElementsInCell(ops, options)));
});
