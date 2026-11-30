// The Symmetry elements card's words about a cell: what the key says a and b
// mean (render/symmetrySymbols.js, meaningContextOf) and what the cell is
// (ui/BackendPanel/symmetryFrame.js, describeCell), for cells in
// rhombohedral axes and their supercells.
//
// Structures are generated from the International Tables' reference settings
// (symmetry_basics.json) with two general sites, recelled as a user could load
// them; moyo analyses them as the Symmetry window does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  trueCellOperations, cellFrame, describeCell, rhombohedralDivisions,
} from '../../docs/ui/BackendPanel/symmetryFrame.js';
import {
  rowMajorOperations, conventionalTransform,
} from '../../docs/ui/BackendPanel/symmetryElements.js';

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

/** The Symmetry window's conventionalFrameOf and describeCell, on a structure. */
function frameOf(s, tolerance = 0.01) {
  const structure = structureOf(s);
  const result = analyse(s, tolerance);
  const operations = trueCellOperations(result.operations, structure, tolerance);
  const P = conventionalTransform(s.L, result.lattice, result.std_rotation, operations);
  const frame = cellFrame(P, {
    operations,
    lattice: s.L,
    tolerance,
    all: () => rowMajorOperations(result.operations),
    linear: result.std_linear,
    originShift: result.std_origin_shift,
    standard: () => {
      const std = { positions: result.positions, lattice: { basis: result.lattice.flat() }, numbers: result.numbers };
      return rowMajorOperations(moyo.analyze_cell(JSON.stringify(std), tolerance, 'Standard').operations);
    },
  });
  return { P, frame, description: describeCell(frame, operations), operations, result };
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
