// The Symmetry elements card's words about a cell: what the key says a and b
// mean (render/symmetrySymbols.js, meaningContextOf) and what the cell is
// (ui/BackendPanel/symmetryFrame.js, describeCell), for cells in
// rhombohedral axes and their supercells; which cells are drawn in without
// the "which cell" question (isConventionalCellOfGroup); and which of the
// equivalent conventional frames a cell reads its letters in
// (alignedConventional).
//
// Structures are generated from the International Tables' reference settings
// (symmetry_basics.json) with two general sites, recelled as a user could load
// them; moyo analyses them as the Symmetry window does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  trueCellOperations, cellFrame, describeCell, rhombohedralDivisions, isConventionalCellOfGroup, alignedConventional,
} from '../../docs/ui/BackendPanel/symmetryFrame.js';
import {
  rowMajorOperations, conventionalTransform, letterAxes, symmetryElementsInCell,
} from '../../docs/ui/BackendPanel/symmetryElements.js';
import { symbolMeaning, meaningContextOf } from '../../docs/render/symmetrySymbols.js';

const moyo = await import('../../docs/external/moyo-test/moyo_wasm.js');
moyo.initSync({ module: readFileSync(new URL('../../docs/external/moyo-test/moyo_wasm_bg.wasm', import.meta.url)) });
const TABLES = JSON.parse(readFileSync(new URL('../../docs/data/symmetry_basics.json', import.meta.url), 'utf8'));

// --- structures (as tools/unittest/symmetryframe.test.mjs builds them) -------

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

const mod1 = (x) => {
  const r = x - Math.floor(x + 1e-9);
  return Math.abs(r) < 1e-9 ? 0 : r;
};
const apply = (m, v) => [0, 1, 2].map((i) => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
const det3 = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
function inverse3(m) {
  const d = det3(m);
  return [(m[4] * m[8] - m[5] * m[7]) / d, (m[2] * m[7] - m[1] * m[8]) / d, (m[1] * m[5] - m[2] * m[4]) / d,
    (m[5] * m[6] - m[3] * m[8]) / d, (m[0] * m[8] - m[2] * m[6]) / d, (m[2] * m[3] - m[0] * m[5]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d, (m[1] * m[6] - m[0] * m[7]) / d, (m[0] * m[4] - m[1] * m[3]) / d];
}
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const D = (a, b, c) => [a, 0, 0, 0, b, 0, 0, 0, c];
const mul = (a, b) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]));

const d2r = Math.PI / 180;
function cell(a, b, c, al, be, ga) {
  const ca = Math.cos(al * d2r); const cb = Math.cos(be * d2r); const cg = Math.cos(ga * d2r); const sg = Math.sin(ga * d2r);
  const cx = c * cb; const cy = c * (ca - cb * cg) / sg;
  return [[a, 0, 0], [b * cg, b * sg, 0], [cx, cy, Math.sqrt(c * c - cx * cx - cy * cy)]];
}
function latticeFor(n) {
  if (n <= 2) return cell(5.1, 6.3, 7.2, 81, 96, 103);
  if (n <= 15) return cell(5.1, 6.3, 7.2, 90, 107, 90);
  if (n <= 74) return cell(5.1, 6.3, 7.2, 90, 90, 90);
  if (n <= 142) return cell(5.1, 5.1, 7.2, 90, 90, 90);
  if (n <= 194) return cell(5.1, 5.1, 7.2, 90, 90, 120);
  return cell(5.1, 5.1, 5.1, 90, 90, 90);
}

/** Space group `number` in its reference setting, two general sites: {L, pos, num}. */
function generated(number) {
  const g = TABLES.spacegroups.find((x) => x.it_number === number && x.is_reference_setting);
  const ops = [{ rotation: I, translation: [0, 0, 0] }, ...g.symops_xyz.map(parseXyz)];
  const pos = [];
  const num = [];
  for (const [Z, x] of [[14, [0.1371, 0.3513, 0.4127]], [8, [0.3319, 0.0823, 0.2291]]]) {
    for (const op of ops) {
      const p = apply(op.rotation, x).map((v, i) => mod1(v + op.translation[i]));
      if (!pos.some((q, k) => num[k] === Z && q.every((v, i) => Math.abs(mod1(v - p[i] + 0.5) - 0.5) < 1e-6))) {
        pos.push(p);
        num.push(Z);
      }
    }
  }
  return { L: latticeFor(number), pos, num };
}

/** The same crystal in another cell: x_conv = P x + shift. */
function recell(s, P, shift = [0, 0, 0]) {
  const Pi = inverse3(P);
  const L = [0, 1, 2].map((i) => [0, 1, 2].map((k) => P[i] * s.L[0][k] + P[3 + i] * s.L[1][k] + P[6 + i] * s.L[2][k]));
  const pos = [];
  const num = [];
  const seen = new Set();
  for (let a = -4; a <= 4; a += 1) {
    for (let b = -4; b <= 4; b += 1) {
      for (let c = -4; c <= 4; c += 1) {
        s.pos.forEach((x, k) => {
          const p = apply(Pi, [x[0] + a - shift[0], x[1] + b - shift[1], x[2] + c - shift[2]]).map(mod1);
          const key = `${s.num[k]}:${p.map((v) => Math.round(v * 1e6) % 1000000).join(',')}`;
          if (!seen.has(key)) {
            seen.add(key);
            pos.push(p);
            num.push(s.num[k]);
          }
        });
      }
    }
  }
  return { L, pos, num };
}

const structureOf = (s) => ({
  lattice: s.L, atoms: s.pos.map((position) => ({ position })), elements: s.num.map(String),
});

/** moyo's analysis, as the Symmetry window's getConvUnit hands it on. */
function analyse(s, tolerance = 0.01) {
  const ds = moyo.analyze_cell(JSON.stringify({ positions: s.pos, lattice: { basis: s.L.flat() }, numbers: s.num }), tolerance, 'Standard');
  const flat = ds.std_cell.lattice.basis;
  return {
    number: ds.number,
    lattice: [flat.slice(0, 3), flat.slice(3, 6), flat.slice(6, 9)],
    positions: ds.std_cell.positions,
    numbers: ds.std_cell.numbers,
    operations: ds.operations,
    std_rotation: ds.std_rotation_matrix,
    std_linear: ds.std_linear,
    std_origin_shift: ds.std_origin_shift,
  };
}

/**
 * The Symmetry window's conventionalFrameOf and describeCell, on a structure:
 * moyo's frame P, and the frame the card uses - turned to line up with the
 * cell (alignedConventional) unless the cell is read in its own axes.
 */
function frameOf(s, tolerance = 0.01) {
  const structure = structureOf(s);
  const result = analyse(s, tolerance);
  const operations = trueCellOperations(result.operations, structure, tolerance);
  const P = conventionalTransform(s.L, result.lattice, result.std_rotation, operations);
  const standard = () => {
    const std = { positions: result.positions, lattice: { basis: result.lattice.flat() }, numbers: result.numbers };
    return rowMajorOperations(moyo.analyze_cell(JSON.stringify(std), tolerance, 'Standard').operations);
  };
  let frame = cellFrame(P, {
    operations,
    lattice: s.L,
    tolerance,
    all: () => rowMajorOperations(result.operations),
    linear: result.std_linear,
    originShift: result.std_origin_shift,
    standard,
  });
  const moyoFrame = frame;
  if (frame.setting !== 'same' && frame.conventional) {
    frame = {
      ...frame,
      conventional: alignedConventional(frame.conventional, {
        lattice: s.L, rotations: standard().map((op) => op.rotation), cellRotations: operations.map((op) => op.rotation),
      }),
    };
  }
  return { P, frame, moyoFrame, description: describeCell(frame, operations), operations, result };
}

// Hexagonal (obverse) to rhombohedral axes, ITA Table 5.1.3.1: a_r = (2a+b+c)/3, ...
const RHOMBOHEDRAL = [2 / 3, -1 / 3, -1 / 3, 1 / 3, 1 / 3, -2 / 3, 1 / 3, 1 / 3, 1 / 3];

// --- what the cell is ----------------------------------------------------------

test('a cell in rhombohedral axes and its supercells are named from the rhombohedral cell', () => {
  for (const number of [146, 148, 155, 160, 161, 166, 167]) {
    const rh = frameOf(recell(generated(number), RHOMBOHEDRAL));
    assert.equal(rh.description, 'in rhombohedral axes (the primitive cell of its R lattice)', String(number));
    assert.deepEqual(rhombohedralDivisions(rh.frame.conventional, rh.operations), [1, 1, 1], String(number));
  }
  // R-3c: every n1×n2×n3 the card can meet, uniform or not, smaller or larger than the hexagonal cell.
  const corundum = generated(167);
  for (const n of [[2, 1, 1], [1, 1, 2], [1, 2, 1], [2, 2, 1], [3, 1, 1], [2, 2, 2], [1, 2, 3], [3, 3, 3]]) {
    const { description, frame, operations } = frameOf(recell(corundum, mul(RHOMBOHEDRAL, D(...n))));
    assert.equal(description, `a ${n.join('×')} supercell of the rhombohedral cell (rhombohedral axes)`, n.join('×'));
    assert.deepEqual(rhombohedralDivisions(frame.conventional, operations), n, n.join('×'));
  }
  // Not rhombohedral axes: the hexagonal cell and its supercells, a primitive cell of the R lattice that is
  // no rhombohedral cell (a sheared one), the conventional cell of another lattice.
  assert.equal(frameOf(recell(corundum, D(2, 1, 1))).description, 'a 2×1×1 supercell of the conventional cell');
  const sheared = frameOf(recell(corundum, mul(RHOMBOHEDRAL, [1, 0, 0, 1, 1, 0, 0, 0, 1])));
  assert.equal(rhombohedralDivisions(sheared.frame.conventional, sheared.operations), null);
  assert.equal(sheared.description, 'a primitive cell of the centred lattice');
  const fcc = frameOf(recell(generated(225), [0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0]));
  assert.equal(rhombohedralDivisions(fcc.frame.conventional, fcc.operations), null);
  assert.equal(fcc.description, 'a primitive cell of the centred lattice');
});

// --- what the key says a and b mean ----------------------------------------------

/**
 * The card's computeSymmetryElements for a cell drawn "in this cell": its
 * elements and the info the key and the legend read (number, cell.letters,
 * cell.rhombohedral).
 */
function drawnHere(s, tolerance = 0.01) {
  const { P, frame, description, operations, result } = frameOf(s, tolerance);
  const n = result.number;
  const elements = symmetryElementsInCell(operations, {
    handedness: Math.sign(det3(s.L.flat())) || 1,
    conventional: frame.conventional,
    hexagonal: n >= 143 && n <= 194,
    cubic: n >= 195 && n <= 230,
    lattice: s.L,
    filtered: true,
  });
  const info = {
    number: n,
    cell: {
      description,
      letters: frame.conventional ? letterAxes(frame.conventional, operations).frame : 'cell',
      setting: frame.setting,
      rhombohedral: !!rhombohedralDivisions(frame.conventional, operations),
    },
  };
  return { P, elements, info };
}

/** The glide vector of each a and b plane, in the axes its letter is read in, against what the key says. */
function keyAgainstGlides(elements, info) {
  const context = meaningContextOf(info);
  const out = {};
  for (const e of elements.filter((x) => x.family === 'planes' && (x.symbol === 'a' || x.symbol === 'b'))) {
    out[e.symbol] = { short: symbolMeaning(e.symbol, context).short, glide: e.glide };
  }
  return out;
}

test('the key gives a and b their hexagonal meanings only when the letters are read in hexagonal axes', () => {
  // Corundum (R-3c) in rhombohedral axes: the list has b with (0,½,0) and a with (½,0,0) - the plain ½b, ½a.
  const rh = drawnHere(recell(generated(167), RHOMBOHEDRAL));
  assert.equal(rh.info.cell.letters, 'own');
  assert.equal(rh.info.cell.rhombohedral, true);
  assert.deepEqual(meaningContextOf(rh.info), { hexagonal: false });
  const seen = keyAgainstGlides(rh.elements, rh.info);
  assert.deepEqual(seen.a, { short: 'glide plane, ½a shift', glide: [0.5, 0, 0] });
  assert.deepEqual(seen.b, { short: 'glide plane, ½b shift', glide: [0, 0.5, 0] });
  // A uniform supercell of it reads its letters in the rhombohedral cell too.
  const rh222 = drawnHere(recell(generated(167), mul(RHOMBOHEDRAL, D(2, 2, 2))));
  assert.deepEqual([rh222.info.cell.letters, rh222.info.cell.rhombohedral], ['reduced', true]);
  assert.deepEqual(meaningContextOf(rh222.info), { hexagonal: false });
  // One with unequal multiples reads them in hexagonal axes: the orthohexagonal meanings.
  const rh211 = drawnHere(recell(generated(167), mul(RHOMBOHEDRAL, D(2, 1, 1))));
  assert.deepEqual([rh211.info.cell.letters, rh211.info.cell.rhombohedral], ['conventional', true]);
  assert.deepEqual(meaningContextOf(rh211.info), { hexagonal: true });
  // The hexagonal cell itself (drawn in the conventional cell: no cell info), and cells read in hexagonal axes.
  assert.deepEqual(meaningContextOf({ number: 167, cell: null }), { hexagonal: true });
  assert.deepEqual(meaningContextOf({ number: 194 }), { hexagonal: true });
  const hex211 = drawnHere(recell(generated(194), D(2, 1, 1)));
  assert.equal(hex211.info.cell.rhombohedral, false);
  assert.deepEqual(meaningContextOf(hex211.info), { hexagonal: true });
  const ortho = drawnHere(recell(generated(194), [1, 1, 0, 0, 2, 0, 0, 0, 1]));
  assert.deepEqual([ortho.info.cell.letters, meaningContextOf(ortho.info).hexagonal], ['conventional', true]);
  // Not a hexagonal group: the plain meanings, whatever the cell.
  assert.deepEqual(meaningContextOf({ number: 62, cell: null }), { hexagonal: false });
  assert.deepEqual(meaningContextOf(null), { hexagonal: false });
  assert.equal(symbolMeaning('b', meaningContextOf({ number: 167, cell: null })).short, 'glide plane, ½(a+2b)-type shift');
});

// --- which cells are drawn in without asking -------------------------------------

test('a conventional cell of its group is drawn in without asking; every other cell is asked about', () => {
  const unasked = (s) => {
    const { frame, description } = frameOf(s);
    return { unasked: isConventionalCellOfGroup(frame), description };
  };
  const yes = [
    ['Pban, moyo swaps a and b', generated(50)],
    ['P2_1/c, moyo takes another cell', generated(14)],
    ['P1', generated(1)],
    ['P-1', generated(2)],
    ['Pnma, relaxed atoms', (() => {
      const s = generated(62);
      return { ...s, pos: s.pos.map((p, i) => p.map((v, k) => v + 1e-4 * Math.sin(3 * i + k))) };
    })()],
    ['P6_3/mmc turned in space', (() => {
      const s = generated(194);
      const c = Math.cos(0.7);
      const n = Math.sin(0.7);
      return { ...s, L: s.L.map(([x, y, z]) => [c * x - n * y, n * x + c * y, z]) };
    })()],
  ];
  for (const [name, s] of yes) {
    const seen = unasked(s);
    assert.deepEqual(seen, { unasked: true, description: 'a conventional cell of its group' }, name);
  }
  const no = [
    ['origin elsewhere', recell(generated(194), I, [0.1, 0.2, 0.3]), 'the conventional cell with its origin elsewhere'],
    ['a supercell', recell(generated(62), D(2, 1, 1)), 'a 2×1×1 supercell of the conventional cell'],
    ['a primitive cell', recell(generated(225), [0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0]), 'a primitive cell of the centred lattice'],
    ['axes in another order', recell(generated(62), [0, 1, 0, 0, 0, 1, 1, 0, 0]),
      'the conventional cell with its axes in another order or direction'],
    ['rhombohedral axes', recell(generated(167), RHOMBOHEDRAL), 'in rhombohedral axes (the primitive cell of its R lattice)'],
    ['another cell choice', recell(generated(14), [1, 0, 1, 0, 1, 0, 0, 0, 1]), 'not in the conventional setting'],
  ];
  for (const [name, s, description] of no) {
    assert.deepEqual(unasked(s), { unasked: false, description }, name);
  }
  assert.equal(isConventionalCellOfGroup(null), false);
  assert.equal(isConventionalCellOfGroup({ conventional: I, setting: 'same', divisions: null, origin: 'elsewhere' }), false);
  assert.equal(isConventionalCellOfGroup({ conventional: D(2, 1, 1), setting: 'same', divisions: [2, 1, 1], origin: null }), false);
});

// --- which conventional frame a cell reads its letters in ------------------------

/** The elements drawn in a cell, as computeSymmetryElements finds them, with the frame `P`. */
function elementsIn(s, P, operations, number) {
  return symmetryElementsInCell(operations, {
    handedness: Math.sign(det3(s.L.flat())) || 1,
    conventional: P,
    hexagonal: number >= 143 && number <= 194,
    cubic: number >= 195 && number <= 230,
    lattice: s.L,
    filtered: true,
  });
}

/** The conventional axes' |cos| with the cell's of the same index, for x_conv = P x. */
function alignment(P, L) {
  const Pi = inverse3(P);
  return [0, 1, 2].map((i) => {
    const axis = [0, 1, 2].map((k) => Pi[i] * L[0][k] + Pi[3 + i] * L[1][k] + Pi[6 + i] * L[2][k]);
    return Math.abs(axis.reduce((t, v, k) => t + v * L[i][k], 0)) / (Math.hypot(...axis) * Math.hypot(...L[i]));
  });
}

test('a cell read in its conventional cell takes the frame lined up with it: Pm-3n √2×√2×1 lists its c glide as c', () => {
  // a' = a + b, b' = -a + b, c' = c: moyo hands back the cube with its a along c'.
  const s = recell(generated(223), [1, -1, 0, 1, 1, 0, 0, 0, 1]);
  const { P, frame, operations, result } = frameOf(s);
  assert.equal(result.number, 223);
  assert.equal(letterAxes(frame.conventional, operations).frame, 'conventional');
  // The conventional c along the cell's c, a and b along its diagonals.
  assert.deepEqual(alignment(frame.conventional, s.L).map((v) => +v.toFixed(4)), [0.7071, 0.7071, 1]);
  const glideAlongC = (els) => els.filter((e) => e.family === 'planes' && e.kind === 'glide'
    && e.glides?.length === 1 && e.glide.join() === '0,0,0.5').map((e) => e.symbol);
  const turned = glideAlongC(elementsIn(s, frame.conventional, operations, 223));
  assert.ok(turned.length > 0 && turned.every((x) => x === 'c'), JSON.stringify(turned));
  // moyo's own frame, for the record, read it as an a (the audit's case), had it not been turned.
  if (alignment(P, s.L)[2] < 0.5) {
    const moyos = glideAlongC(elementsIn(s, P, operations, 223));
    assert.ok(moyos.includes('a'), JSON.stringify(moyos));
  }
  // The group, its setting and symbol are the same: the turn is one of its own rotations.
  const R = mul(frame.conventional, inverse3(P)).map((v) => Math.round(v) + 0);
  assert.ok(result.operations.length > 0);
  const std = rowMajorOperations(moyo.analyze_cell(JSON.stringify({
    positions: result.positions, lattice: { basis: result.lattice.flat() }, numbers: result.numbers,
  }), 0.01, 'Standard').operations);
  assert.ok(std.some((op) => op.rotation.every((v, k) => Math.abs(v - R[k]) < 1e-9)), `R = ${R}`);
  assert.equal(det3(R), 1);
});

test('the turn leaves cells read in their own axes alone, and never uses a swap that is no symmetry of the group', () => {
  // Conventional cells of their group, supercells of them, and cells in rhombohedral axes: P is the cell's own
  // (setting 'same') or moyo's, untouched.
  for (const [name, s] of [
    ['Pban', generated(50)], ['P6_3/mmc 2×2×1', recell(generated(194), D(2, 2, 1))],
    ['Fd-3m', generated(227)], ['R-3c rhombohedral', recell(generated(167), RHOMBOHEDRAL)],
  ]) {
    const { frame, moyoFrame } = frameOf(s);
    assert.deepEqual(frame.conventional, moyoFrame.conventional, name);
  }
  // Pa-3 (205): a and b are no symmetry of the group (its glides are a, b, c on x, y, z in turn). A √2×√2×1 cell can
  // only be turned by the group's own rotations: the 3-folds and the 2-folds, never the 4-fold that swaps a and b.
  const pa3 = recell(generated(205), [1, -1, 0, 1, 1, 0, 0, 0, 1]);
  const { P, frame, result } = frameOf(pa3);
  assert.equal(result.number, 205);
  const R = mul(frame.conventional, inverse3(P)).map((v) => Math.round(v) + 0);
  const std = rowMajorOperations(moyo.analyze_cell(JSON.stringify({
    positions: result.positions, lattice: { basis: result.lattice.flat() }, numbers: result.numbers,
  }), 0.01, 'Standard').operations);
  assert.ok(R.every((v, k) => v === I[k]) || std.some((op) => op.rotation.every((v, k) => v === R[k])), `R = ${R}`);
  assert.ok(alignment(frame.conventional, pa3.L)[2] > 1 - 1e-6, 'its c along the cell\'s c');
});

test('alignedConventional on its own: the best of the group\'s proper rotations, moyo\'s frame on a tie', () => {
  const cube = [[4, 0, 0], [0, 4, 0], [0, 0, 4]];
  const rot = (W) => W;
  const C3 = [0, 0, 1, 1, 0, 0, 0, 1, 0];
  const C3i = [0, 1, 0, 0, 0, 1, 1, 0, 0];
  // A frame turned by a 3-fold, against the cube's own axes: turned back.
  const turned = mul(C3, I);
  assert.deepEqual(alignedConventional(turned, { lattice: cube, rotations: [I, C3, C3i].map(rot) }).map((v) => Math.round(v) + 0), I);
  // Only rotations the group has: without the 3-fold it stays as it is.
  assert.deepEqual(alignedConventional(turned, { lattice: cube, rotations: [I, D(-1, -1, 1)] }), turned);
  // No improper rotation, whatever it would line up (-C3^-1 would take every axis to minus a cell axis).
  assert.deepEqual(alignedConventional(turned, { lattice: cube, rotations: [C3i.map((v) => -v)] }), turned);
  // Parallel either way counts the same; then the axes pointing the same way win (a 2-fold of the group).
  assert.deepEqual(alignedConventional(D(-1, -1, 1), { lattice: cube, rotations: [I, D(-1, -1, 1)] }).map((v) => v + 0), I);
  // A tie keeps moyo's.
  assert.deepEqual(alignedConventional(I, { lattice: cube, rotations: [D(-1, -1, 1), D(1, -1, -1)] }), I);
  // No turn lines any axis up (a primitive cell of an F lattice): moyo's, whatever the cosines.
  const fccPrimitive = [0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0];
  const fccRows = [[0, 2, 2], [2, 0, 2], [2, 2, 0]];
  assert.deepEqual(alignedConventional(fccPrimitive, { lattice: fccRows, rotations: [C3, C3i] }), fccPrimitive);
  // Without the group's rotations, the cell's own seen through P.
  assert.deepEqual(alignedConventional(turned, { lattice: cube, rotations: null, cellRotations: [I, C3i, C3] })
    .map((v) => Math.round(v) + 0), I);
  assert.equal(alignedConventional(null, { lattice: cube, rotations: [] }), null);
});
