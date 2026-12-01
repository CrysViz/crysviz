// ui/BackendPanel/symmetryFrame.js: which of moyo's operations are true
// symmetries of the cell on screen (fast, the same answer as the plain
// search), and what that cell is next to its conventional cell.
//
// Structures are generated from the International Tables' reference settings
// (symmetry_basics.json) with two general sites, recelled as a user could load
// them; moyo analyses them as the Symmetry window does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  trueOperations, trueCellOperations, cellFrame, describeCell,
} from '../../docs/ui/BackendPanel/symmetryFrame.js';
import { rowMajorOperations, conventionalTransform } from '../../docs/ui/BackendPanel/symmetryElements.js';

const moyo = await import('../../docs/external/moyo-test/moyo_wasm.js');
moyo.initSync({ module: readFileSync(new URL('../../docs/external/moyo-test/moyo_wasm_bg.wasm', import.meta.url)) });
const TABLES = JSON.parse(readFileSync(new URL('../../docs/data/symmetry_basics.json', import.meta.url), 'utf8'));

// --- structures ------------------------------------------------------------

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

const SYMBOL = { 14: 'Si', 8: 'O', 12: 'Mg', 6: 'C', 11: 'Na', 17: 'Cl' };
const structureOf = (s) => ({
  lattice: s.L, atoms: s.pos.map((position) => ({ position })), elements: s.num.map((n) => SYMBOL[n] ?? String(n)),
});
const hexL = (a, c) => [[a, 0, 0], [-a / 2, a * Math.sqrt(3) / 2, 0], [0, 0, c]];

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
  let standardCalls = 0;
  const frame = cellFrame(P, {
    operations,
    lattice: s.L,
    tolerance,
    all: () => rowMajorOperations(result.operations),
    linear: result.std_linear,
    originShift: result.std_origin_shift,
    standard: () => {
      standardCalls += 1;
      const std = { positions: result.positions, lattice: { basis: result.lattice.flat() }, numbers: result.numbers };
      return rowMajorOperations(moyo.analyze_cell(JSON.stringify(std), tolerance, 'Standard').operations);
    },
  });
  return { P, frame, description: describeCell(frame, operations), standardCalls, operations, result };
}

// --- the plain search, as the reference -------------------------------------

/** The card's trueOperations before the spatial hash (every atom against every atom, every operation). */
function plainTrueOperations(operations, structure, tolerance) {
  const L = structure.lattice;
  const G = [0, 1, 2].map((i) => [0, 1, 2].map((j) => L[i][0] * L[j][0] + L[i][1] * L[j][1] + L[i][2] * L[j][2]));
  const longest = Math.sqrt(Math.max(G[0][0], G[1][1], G[2][2]));
  const metricTol = 4 * tolerance * longest + 1e-6;
  const atomTol = 2 * tolerance + 1e-6;
  const atoms = (structure.atoms ?? []).map((atom, i) => ({ atom, species: structure.elements?.[i] }))
    .filter(({ atom }) => !atom.hidden && atom.position?.every(Number.isFinite));
  const cartesian = (f) => [0, 1, 2].map((k) => f[0] * L[0][k] + f[1] * L[1][k] + f[2] * L[2][k]);
  return operations.filter(({ rotation: W, translation: w }) => {
    if (Math.abs(Math.abs(det3(W)) - 1) > 1e-6) return false;
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        let g = 0;
        for (let k = 0; k < 3; k += 1) for (let l = 0; l < 3; l += 1) g += W[3 * k + i] * G[k][l] * W[3 * l + j];
        if (Math.abs(g - G[i][j]) > metricTol) return false;
      }
    }
    return atoms.every(({ atom, species }) => {
      const x = atom.position;
      const y = [0, 1, 2].map((r) => W[3 * r] * x[0] + W[3 * r + 1] * x[1] + W[3 * r + 2] * x[2] + w[r]);
      return atoms.some((other) => {
        if (other.species !== species) return false;
        const d = y.map((v, k) => v - other.atom.position[k]).map((v) => v - Math.round(v));
        return Math.hypot(...cartesian(d)) <= atomTol;
      });
    });
  });
}

/** Indices of the kept operations, to compare two filters. */
const keptIndices = (all, kept) => kept.map((op) => all.indexOf(op));

let seed = 12345;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

// --- trueOperations ----------------------------------------------------------

test('trueOperations keeps exactly what the plain search keeps, supercells and their rounded matrices included', () => {
  const fcc = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
  const nacl = { L: cell(5.64, 5.64, 5.64, 90, 90, 90), pos: [...fcc, ...fcc.map((p) => p.map((v) => mod1(v + 0.5)))], num: [11, 11, 11, 11, 17, 17, 17, 17] };
  // The audit's counts: moyo's rounded matrices for a NaCl 3×1×1 cell are 240, 192 of them true; 3×2×1: 480 and 192.
  for (const [n, raw, kept] of [[[3, 1, 1], 240, 192], [[3, 2, 1], 480, 192]]) {
    const s = recell(nacl, D(...n));
    const ops = rowMajorOperations(analyse(s).operations);
    assert.equal(ops.length, raw);
    assert.equal(trueOperations(ops, structureOf(s), 0.01).length, kept);
    assert.deepEqual(keptIndices(ops, trueOperations(ops, structureOf(s), 0.01)), keptIndices(ops, plainTrueOperations(ops, structureOf(s), 0.01)));
  }
  const cases = [
    ['P6_3/mmc 2x1x1', recell(generated(194), D(2, 1, 1))],
    ['P6_3/mmc 3x2x1, shifted', recell(generated(194), D(3, 2, 1), [0.1, 0.2, 0.3])],
    ['Pnma 2x2x1', recell(generated(62), D(2, 2, 1))],
    ['R-3m primitive 2x1x1', recell(generated(166), mul([2 / 3, -1 / 3, -1 / 3, 1 / 3, 1 / 3, -2 / 3, 1 / 3, 1 / 3, 1 / 3], D(2, 1, 1)))],
    ['P-1 2x1x1', recell(generated(2), D(2, 1, 1))],
    ['I4_1/amd sqrt2 x sqrt2', recell(generated(141), [1, -1, 0, 1, 1, 0, 0, 0, 1])],
    ['Pm-3m orthohexagonal-ish [110] cell', recell(generated(221), [1, 0, 0, 1, 1, 0, 0, 0, 1])],
  ];
  for (const [name, s] of cases) {
    const structure = structureOf(s);
    const ops = rowMajorOperations(analyse(s).operations);
    const fast = trueOperations(ops, structure, 0.01);
    const plain = plainTrueOperations(ops, structure, 0.01);
    assert.deepEqual(keptIndices(ops, fast), keptIndices(ops, plain), name);
  }
});

test('trueOperations at the tolerance edge: noisy atoms, hidden atoms, species, oblique cells', () => {
  for (const [tolerance, noise] of [[0.01, 0.002], [0.01, 0.004], [0.1, 0.02], [0.05, 0.012]]) {
    for (const number of [194, 62, 2, 166, 129]) {
      const s = recell(generated(number), number === 2 ? D(1, 2, 1) : D(2, 1, 1));
      const noisy = { ...s, pos: s.pos.map((p) => p.map((v) => v + noise * (random() - 0.5))) };
      let ops;
      try {
        ops = rowMajorOperations(analyse(noisy, tolerance).operations);
      } catch {
        continue;
      }
      const structure = structureOf(noisy);
      // A few atoms hidden: they are not matched, nor matched to.
      structure.atoms.forEach((a, i) => { a.hidden = i % 7 === 3; });
      assert.deepEqual(keptIndices(ops, trueOperations(ops, structure, tolerance)),
        keptIndices(ops, plainTrueOperations(ops, structure, tolerance)), `${number} tol ${tolerance} noise ${noise}`);
    }
  }
  // Every cubic rotation with random translations on an oblique cell: most fail.
  const s = recell(generated(2), [1, 1, 0, 0, 1, 0, 0, 1, 1]);
  const rotations = TABLES.spacegroups.find((x) => x.it_number === 221 && x.is_reference_setting).symops_xyz.map(parseXyz);
  const ops = rotations.flatMap(({ rotation }) => [0, 1, 2].map(() => ({ rotation, translation: [random(), random(), random()] })))
    .concat([{ rotation: I, translation: [0, 0, 0] }, { rotation: I, translation: [1, 0, 0] }]);
  const structure = structureOf(s);
  for (const tolerance of [0.01, 0.5, 3]) {
    assert.deepEqual(keptIndices(ops, trueOperations(ops, structure, tolerance)),
      keptIndices(ops, plainTrueOperations(ops, structure, tolerance)), `random operations, tol ${tolerance}`);
  }
  // Species: swapping the two species' roles is no symmetry.
  const swapped = { ...structureOf(generated(225)) };
  const ops225 = rowMajorOperations(analyse(generated(225)).operations);
  swapped.elements = swapped.elements.map((e) => (e === 'Si' ? 'O' : 'Si'));
  assert.equal(trueOperations(ops225, swapped, 0.01).length, plainTrueOperations(ops225, swapped, 0.01).length);
});

test('a big supercell is matched about once per rotation and translation: diamond 4×4×4 (512 atoms, 12288 operations) quickly', () => {
  const base = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5], [0.25, 0.25, 0.25], [0.75, 0.75, 0.25], [0.75, 0.25, 0.75], [0.25, 0.75, 0.75]];
  const diamond = (n) => {
    const pos = [];
    for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) for (let k = 0; k < n; k += 1) for (const p of base) pos.push([(p[0] + i) / n, (p[1] + j) / n, (p[2] + k) / n]);
    return { L: [[5.43 * n, 0, 0], [0, 5.43 * n, 0], [0, 0, 5.43 * n]], pos, num: pos.map(() => 14) };
  };
  // Fd-3m origin choice 1 puts the atoms of diamond at 0,0,0 and 1/4,1/4,1/4.
  const choice1 = (number) => TABLES.spacegroups.find((x) => x.it_number === number && x.it_coordinate_system_code === '1');
  assert.ok(choice1(227), 'Fd-3m origin choice 1 in the tables');
  const ops1 = (n) => {
    const g = choice1(227);
    const list = [{ rotation: I, translation: [0, 0, 0] }, ...g.symops_xyz.map(parseXyz)];
    const out = [];
    for (const { rotation, translation } of list) {
      for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) for (let k = 0; k < n; k += 1) {
        out.push({ rotation, translation: [translation[0] + i, translation[1] + j, translation[2] + k].map((v) => mod1(v / n)) });
      }
    }
    return out;
  };
  const small = diamond(2);
  const smallOps = ops1(2);
  assert.deepEqual(keptIndices(smallOps, trueOperations(smallOps, structureOf(small), 0.01)),
    keptIndices(smallOps, plainTrueOperations(smallOps, structureOf(small), 0.01)));
  const big = diamond(4);
  const bigOps = ops1(4);
  const t0 = performance.now();
  const kept = trueOperations(bigOps, structureOf(big), 0.01);
  const ms = performance.now() - t0;
  assert.equal(kept.length, bigOps.length);
  assert.ok(ms < 3000, `${ms.toFixed(0)} ms`);
  // An atom moved off its site: every operation that needs it there goes.
  const moved = structureOf(big);
  moved.atoms[5].position = moved.atoms[5].position.map((v) => v + 0.01);
  const keptMoved = trueOperations(bigOps, moved, 0.01);
  assert.ok(keptMoved.length < bigOps.length && keptMoved.length > 0);
  // (the plain search on all 12288 is minutes; check a sample of them against it)
  const sample = bigOps.filter((_, i) => i % 97 === 0);
  assert.deepEqual(keptIndices(sample, trueOperations(sample, moved, 0.01)), keptIndices(sample, plainTrueOperations(sample, moved, 0.01)));
});

test('trueCellOperations: one pass per moyo run and structure; a new list, tolerance or edit recomputes', () => {
  const s = recell(generated(225), D(2, 1, 1));
  const structure = structureOf(s);
  const raw = analyse(s).operations;
  const first = trueCellOperations(raw, structure, 0.01);
  assert.equal(trueCellOperations(raw, structure, 0.01), first, 'the same list, the same structure: remembered');
  assert.notEqual(trueCellOperations([...raw], structure, 0.01), first, 'another moyo run');
  const again = trueCellOperations(raw, structure, 0.01);
  assert.notEqual(trueCellOperations(raw, structure, 0.02), again, 'another tolerance');
  const before = trueCellOperations(raw, structure, 0.01);
  structure.atoms[0].position = structure.atoms[0].position.map((v) => v + 0.05);
  const after = trueCellOperations(raw, structure, 0.01);
  assert.notEqual(after, before, 'an edited structure');
  assert.ok(after.length < before.length);
});

// --- the cell's frame and its description ---------------------------------

test('reference-setting cells moyo hands back turned are conventional cells, read in their own axes', () => {
  // moyo's standard frame differs from these by a map of the group onto
  // itself: a and b swapped (Pban, Pmmm), another monoclinic cell with the
  // same symbol (P2_1/c, C2/c), another triclinic cell.
  for (const number of [1, 2, 3, 5, 9, 14, 15, 16, 19, 22, 24, 35, 47, 50, 56, 59, 69, 70, 73]) {
    const { frame, description, P } = frameOf(generated(number));
    assert.ok(P && !P.every((v, k) => v === I[k]), `${number}: moyo's frame is turned (${P})`);
    assert.equal(frame.setting, 'same', String(number));
    assert.deepEqual(frame.conventional, I, String(number));
    assert.equal(description, 'a conventional cell of its group', String(number));
  }
});

test('hexagonal cells with the origin elsewhere or relaxed atoms are the conventional cell; their supercells n1×n2×n3', () => {
  const hcp = { L: hexL(3.209, 5.211), pos: [[1 / 3 + 0.1, 2 / 3 + 0.2, 1 / 4 + 0.3], [2 / 3 + 0.1, 1 / 3 + 0.2, 3 / 4 + 0.3]], num: [12, 12] };
  const shifted = frameOf(hcp);
  assert.equal(shifted.description, 'the conventional cell with its origin elsewhere');
  assert.deepEqual(shifted.frame.conventional, I);
  const relaxed = frameOf({ L: hexL(3.209, 5.211), pos: [[1 / 3 + 2e-4, 2 / 3 - 1e-4, 1 / 4 + 1e-4], [2 / 3 - 1e-4, 1 / 3 + 2e-4, 3 / 4]], num: [12, 12] });
  assert.equal(relaxed.frame.setting, 'same');
  assert.equal(relaxed.description, 'a conventional cell of its group');
  const graphite = frameOf({ L: hexL(2.464, 6.711), pos: [[0, 0, 0], [0, 0, 0.5], [1 / 3, 2 / 3, 0], [2 / 3, 1 / 3, 0.5]], num: [6, 6, 6, 6] });
  assert.equal(graphite.description, 'the conventional cell with its origin elsewhere');
  const big = frameOf(recell(hcp, D(2, 2, 3)));
  assert.equal(big.description, 'a 2×2×3 supercell of the conventional cell');
  assert.deepEqual(big.frame.conventional, D(2, 2, 3));
  assert.equal(big.standardCalls, 0, 'the cell keeps the 3-fold moyo turned its frame by');
  // A 2×1×1 cell keeps no 3-fold: the whole group, from moyo's standard cell, tells.
  const lost = frameOf(recell(generated(194), D(2, 1, 1)));
  assert.equal(lost.description, 'a 2×1×1 supercell of the conventional cell');
  assert.deepEqual(lost.frame.conventional, D(2, 1, 1));
});

test('a cell in another setting, cell choice or centring stays one', () => {
  // Pnma with its axes cycled (Pmcn in cab): another setting.
  const cab = frameOf(recell(generated(62), [0, 1, 0, 0, 0, 1, 1, 0, 0]));
  assert.equal(cab.frame.setting, 'other');
  assert.equal(cab.description, 'the conventional cell with its axes in another order or direction');
  assert.ok(!cab.frame.conventional.every((v, k) => v === I[k]));
  // P2_1/c in cell choice 2 is P2_1/n.
  const choice2 = frameOf(recell(generated(14), [1, 0, 1, 0, 1, 0, 0, 0, 1]));
  assert.equal(choice2.frame.setting, 'other');
  assert.equal(choice2.description, 'not in the conventional setting');
  // R-3c in the reverse setting: the centring is not the obverse one.
  const reverse = frameOf(recell(generated(167), [-1, 0, 0, 0, -1, 0, 0, 0, 1]));
  assert.notEqual(reverse.frame.setting, 'same');
  assert.equal(reverse.description, 'not in the conventional setting');
  // A supercell of a cell in another setting.
  const cabSuper = frameOf(recell(generated(62), mul([0, 1, 0, 0, 0, 1, 1, 0, 0], D(2, 1, 1))));
  assert.equal(cabSuper.frame.setting, 'other');
  // A primitive cell of the F lattice.
  const primitive = frameOf(recell(generated(225), [0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0]));
  assert.equal(primitive.frame.setting, null);
  assert.equal(primitive.description, 'a primitive cell of the centred lattice');
  // The conventional cell, shifted.
  assert.equal(frameOf(recell(generated(225), I, [0.1, 0.2, 0.3])).description, 'the conventional cell with its origin elsewhere');
  // A cubic crystal 3×1×1 and 2×2×2: moyo may turn the frame by a cubic rotation the supercell lost.
  assert.equal(frameOf(recell(generated(221), D(3, 1, 1))).description, 'a 3×1×1 supercell of the conventional cell');
  assert.equal(frameOf(recell(generated(227), D(1, 2, 1))).description, 'a 1×2×1 supercell of the conventional cell');
});

test('describeCell without a frame test (no moyo frame data) keeps the old reading', () => {
  const P = [0, 1, 0, 1, 0, 0, 0, 0, -1];
  assert.equal(describeCell({ conventional: P, setting: null, divisions: null, origin: null }, []),
    'the conventional cell with its axes in another order or direction');
  assert.equal(describeCell({ conventional: P, setting: null, divisions: null, origin: null }, [{ rotation: P, translation: [0, 0, 0] }]),
    'the conventional cell with its origin elsewhere');
  assert.equal(describeCell({ conventional: D(2, 2, 1), setting: null, divisions: null, origin: null }, []),
    'a 2×2×1 supercell of the conventional cell');
  assert.equal(describeCell(null, []), 'not in the conventional setting');
  assert.equal(describeCell({ conventional: [1, 1, 0, -1, 1, 0, 0, 0, 1], setting: 'other', divisions: null, origin: null }, []),
    'a supercell, 2 times the conventional cell');
});
