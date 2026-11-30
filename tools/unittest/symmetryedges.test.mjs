// render/symmetrySymbols.js: a plane's outline, edge by edge, read against
// the plane's own lattice (Table 1.4.1 in ITA Vol. A, chapter 1.4).
//
// The Table states a plane's glide "in units of lattice translation vectors
// parallel and normal to the projection plane": the lattice's vectors, not
// the cell's edges. In a primitive cell of a centred lattice the edges of an
// outline need not span the lattice vectors in the plane, and read against
// the edges an e of Fm-3m came out dash-dot-dot everywhere, a d of Ia-3d got
// an arrow of either sense, and some g planes lost a glide along the view.
// These pin the Table's reading there, and elementCentrings, which hands
// the drawing the lattice translations of a cell that is not primitive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { edgeLineStyle, elementCentrings, planeEdgeStyles } from '../../docs/render/symmetrySymbols.js';
import { centringVectors, symmetryElementsInCell } from '../../docs/ui/BackendPanel/symmetryElements.js';

const styles = (out) => out.map((s) => s.style);
const arrows = (out) => out.map((s) => s.arrow);

// Cells, x_conv = P x: P's columns are the cell's vectors in the conventional cell.
const PRIMITIVE_F = [[0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]];
const PRIMITIVE_I = [[-0.5, 0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, -0.5]];
/** The cell P of a cubic crystal of edge a: its vectors as rows, Cartesian. */
const cubicCell = (P, a) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a * P[j][i]));
const F = [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]];
const I = [[0, 0, 0], [0.5, 0.5, 0.5]];

test('an e of Fm-3m: dash-dot-dot seen down the cube, dash-dot across its primitive cell', () => {
  // z = 1/4 of the conventional cell, glides a/2 and b/2: each edge has a
  // glide along it and one along the view - the Table's e.
  const square = [[0, 0, 0.25], [1, 0, 0.25], [1, 1, 0.25], [0, 1, 0.25]];
  const conventional = planeEdgeStyles(square, [[0.5, 0, 0], [0, 0.5, 0]], cubicCell([[1, 0, 0], [0, 1, 0], [0, 0, 1]], 5.4),
    false, { centrings: F });
  assert.deepEqual(styles(conventional), Array(4).fill('dash-dot-dot'));
  // The same plane in the primitive cell is x + y = 1/2, its edges along
  // [1-10] and [001] - the face diagonals a/2 - b/2 and a/2 + b/2 - and those
  // span its lattice: a/2 there is half of one plus half of the other, one
  // glide with both parts. The Table's line for that is n's, on every edge.
  const plane = [[0.5, 0, 0], [0, 0.5, 0], [0, 0.5, 1], [0.5, 0, 1]];
  const primitive = planeEdgeStyles(plane, [[-0.5, 0.5, 0.5], [0.5, -0.5, 0.5]], cubicCell(PRIMITIVE_F, 5.4), false);
  assert.deepEqual(styles(primitive), Array(4).fill('dash-dot'));
  assert.deepEqual(arrows(primitive), [0, 0, 0, 0]);
});

test('an e of Im-3m across its primitive cell: dashed along one edge, dotted along the other', () => {
  // y - z = -1/2, edges along [011] and [100]: its glides (0, ½, ½) and
  // (-1, -½, -½) differ by a lattice vector in it, so they are one glide
  // there, half the lattice vector along [011].
  const plane = [[0, 0, 0.5], [0, 0.5, 1], [1, 0.5, 1], [1, 0, 0.5]];
  const out = planeEdgeStyles(plane, [[0, 0.5, 0.5], [-1, -0.5, -0.5]], cubicCell(PRIMITIVE_I, 5.1), false);
  assert.deepEqual(styles(out), ['dashed', 'dotted', 'dashed', 'dotted']);
});

test('a d of Ia-3d: arrows in the conventional cell, both ways across the primitive one', () => {
  // y = z in the conventional cell, glide (¼, ¼, ¼): a quarter of [100] and
  // a quarter of [011], and twice it is the I centring - the Table's d, the
  // arrow along each edge the way whose part along the view is positive.
  const square = [[0, 0, 0], [0, 1, 1], [1, 1, 1], [1, 0, 0]];
  const cube = cubicCell([[1, 0, 0], [0, 1, 0], [0, 0, 1]], 12);
  const conventional = planeEdgeStyles(square, [[0.25, 0.25, 0.25]], cube, true, { centrings: I });
  assert.deepEqual(styles(conventional), Array(4).fill('dash-dot'));
  assert.deepEqual(arrows(conventional), [1, 1, -1, -1], 'edges run +[011], +[100], -[011], -[100]');
  // Twice a glide is a lattice vector, so the centring is known from the
  // glide alone.
  assert.deepEqual(planeEdgeStyles(square, [[0.25, 0.25, 0.25]], cube, true), conventional);
  // The same plane in the primitive cell is y = z with edges along [011]
  // and [100] there, which span its lattice; its glide (½, ½, ½) is half of
  // each, as is (½, -½, -½) + a lattice vector: both ways along the line
  // have a glide whose part along the view is positive. The cell leaves the
  // sense open: arrows both ways (2), so the line still reads as a d.
  const plane = [[0, 0, 0], [0, 1, 1], [1, 1, 1], [1, 0, 0]];
  const primitive = planeEdgeStyles(plane, [[0.5, 0.5, 0.5]], cubicCell(PRIMITIVE_I, 12), true);
  assert.deepEqual(styles(primitive), Array(4).fill('dash-dot'));
  assert.deepEqual(arrows(primitive), [2, 2, 2, 2]);
  // Not known to be a d (null): never both ways, so an n stays plain.
  assert.ok(arrows(planeEdgeStyles(plane, [[0.5, 0.5, 0.5]], cubicCell(PRIMITIVE_I, 12), null)).every((a) => a !== 2));
});

test('a g of Fm-3m across its primitive cell: a glide along the line and one along the view', () => {
  // x + y + 2z = const, glide (0, -1, ½) = -½ [021̄]. Seen along [021̄]
  // down [2̄01] it also holds (1, 0, -½) = -½ [2̄01], by the lattice vector
  // (1, 1, -1) in the plane, which those two edges do not span: dash-dot-dot.
  assert.deepEqual(edgeLineStyle([[0, -1, 0.5]], [0, 2, -1], [-2, 0, 1]), { style: 'dash-dot-dot', arrow: 0 });
  assert.deepEqual(edgeLineStyle([[0, -1, 0.5]], [-2, 0, 1], [0, 2, -1]), { style: 'dash-dot-dot', arrow: 0 });
  // Along [1̄10] down [021̄] only the view has one.
  assert.deepEqual(edgeLineStyle([[0, -1, 0.5]], [-1, 1, 0], [0, 2, -1]), { style: 'dotted', arrow: 0 });
});

// --- the cell's centrings, as the drawing gets them ------------------------------

function parseXyz(text) {
  const rotation = [];
  const translation = [];
  for (const part of text.split(',')) {
    const coeff = [0, 0, 0];
    let shift = 0;
    for (const term of part.trim().replace(/-/g, '+-').split('+').filter(Boolean)) {
      const m = term.match(/^(-?)([xyz])$/);
      if (m) coeff['xyz'.indexOf(m[2])] += m[1] ? -1 : 1;
      else shift += Number(term.split('/')[0]) / Number(term.split('/')[1] ?? 1);
    }
    rotation.push(...coeff);
    translation.push(shift);
  }
  return { rotation, translation };
}

const wrap = (v) => {
  const r = v - Math.floor(v);
  return r > 1 - 1e-9 ? 0 : r;
};
const apply = (W, v) => [0, 1, 2].map((i) => W[3 * i] * v[0] + W[3 * i + 1] * v[1] + W[3 * i + 2] * v[2]);
const opKey = (o) => `${o.rotation.join()}|${o.translation.map((v) => Math.round(wrap(v) * 48) % 48).join()}`;

/** The space group generated by ITA's generators, modulo the cell's integer translations. */
function group(...generators) {
  const ops = new Map();
  for (const op of [parseXyz('x,y,z'), ...generators.map(parseXyz)]) ops.set(opKey(op), op);
  for (let grew = true; grew;) {
    grew = false;
    for (const a of [...ops.values()]) {
      for (const b of [...ops.values()]) {
        const rotation = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a.rotation[3 * i] * b.rotation[j]
          + a.rotation[3 * i + 1] * b.rotation[3 + j] + a.rotation[3 * i + 2] * b.rotation[6 + j]));
        const translation = apply(a.rotation, b.translation).map((v, i) => wrap(v + a.translation[i]));
        const c = { rotation, translation };
        if (!ops.has(opKey(c))) { ops.set(opKey(c), c); grew = true; }
      }
    }
  }
  return [...ops.values()];
}

/**
 * The group in the cell x_conv = P x: the operations whose matrix that cell
 * keeps integral, each with every lattice translation the cell holds.
 */
function inCell(ops, P) {
  const flat = P.flat();
  const [a, b, c, d, e, f, g, h, k] = flat;
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
  const inv = [e * k - f * h, c * h - b * k, b * f - c * e, f * g - d * k, a * k - c * g, c * d - a * f,
    d * h - e * g, b * g - a * h, a * e - b * d].map((x) => x / det);
  const mul = (A, B) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j]
    + A[3 * i + 2] * B[6 + j]));
  const translations = new Map();
  for (const t of centringVectors(ops)) {
    for (let x = -2; x <= 2; x += 1) for (let y = -2; y <= 2; y += 1) for (let z = -2; z <= 2; z += 1) {
      const v = apply(inv, [t[0] + x, t[1] + y, t[2] + z]).map(wrap);
      translations.set(v.map((u) => Math.round(u * 48) % 48).join(), v);
    }
  }
  const out = new Map();
  for (const op of ops) {
    const W = mul(inv, mul(op.rotation, flat)).map((x) => Math.round(x) + 0);
    if (mul(flat, W).some((x, i) => Math.abs(x - mul(op.rotation, flat)[i]) > 1e-9)) continue;
    const w = apply(inv, op.translation);
    for (const t of translations.values()) {
      const o = { rotation: W, translation: w.map((x, i) => wrap(x + t[i])) };
      out.set(opKey(o), o);
    }
  }
  return [...out.values()];
}

const sameSet = (a, b) => a.length === b.length && a.every((u) => b.some((v) => u.every((x, i) => {
  const dx = x - v[i];
  return Math.abs(dx - Math.round(dx)) < 1e-6;
})));

const Fm3m = group('x,y+1/2,z+1/2', 'x+1/2,y,z+1/2', '-y,x,z', 'z,x,y', '-x,-y,-z');
const F43m = group('x,y+1/2,z+1/2', 'x+1/2,y,z+1/2', '-x,-y,z', '-x,y,-z', 'z,x,y', 'y,x,z');
const Ia3d = group('x+1/2,y+1/2,z+1/2', 'z,x,y', '-x+1/2,-y,z+1/2', '-x,y+1/2,-z+1/2', 'y+3/4,x+1/4,-z+1/4',
  '-x,-y,-z');
const Pnma = group('-x+1/2,-y,z+1/2', '-x,y+1/2,-z', '-x,-y,-z');
const Cmce = group('x+1/2,y+1/2,z', '-x,-y+1/2,z+1/2', '-x,y+1/2,-z+1/2', '-x,-y,-z');

test('elementCentrings: the lattice translations the elements prove, and no others', () => {
  const cells = {
    'Fm-3m': Fm3m,
    'Fm-3m primitive': inCell(Fm3m, PRIMITIVE_F),
    'Ia-3d': Ia3d,
    'Ia-3d primitive': inCell(Ia3d, PRIMITIVE_I),
    'Cmce': Cmce,
    'Pnma 2x1x1': inCell(Pnma, [[2, 0, 0], [0, 1, 0], [0, 0, 1]]),
    // R3m is all this cell keeps of F-43m, and its supercell translation
    // takes every plane and axis to an integer translate of itself, but a 3
    // to a 3₁: the axes' own operations prove it.
    'F-43m primitive 1x1x2': inCell(F43m, PRIMITIVE_F.map((r) => [r[0], r[1], 2 * r[2]])),
  };
  const sizes = {};
  for (const [name, ops] of Object.entries(cells)) {
    const derived = elementCentrings(symmetryElementsInCell(ops));
    assert.ok(sameSet(derived, centringVectors(ops)), `${name}: ${JSON.stringify(derived)}`);
    sizes[name] = derived.length;
  }
  assert.deepEqual(sizes, {
    'Fm-3m': 4, 'Fm-3m primitive': 1, 'Ia-3d': 2, 'Ia-3d primitive': 1, 'Cmce': 2, 'Pnma 2x1x1': 2,
    'F-43m primitive 1x1x2': 2,
  });
  assert.deepEqual(elementCentrings([]), [[0, 0, 0]]);
});

test('every plane, drawn with the centrings the elements prove, as with the cell\'s own', () => {
  for (const [name, ops] of Object.entries({
    'Fm-3m primitive': inCell(Fm3m, PRIMITIVE_F),
    'Ia-3d primitive': inCell(Ia3d, PRIMITIVE_I),
    'Cmce': Cmce,
    'F-43m primitive 1x1x2': inCell(F43m, PRIMITIVE_F.map((r) => [r[0], r[1], 2 * r[2]])),
  })) {
    const elements = symmetryElementsInCell(ops);
    const derived = elementCentrings(elements);
    for (const e of elements.filter((x) => x.family === 'planes')) {
      const glides = e.kind === 'mirror' ? [] : e.glides;
      const diamond = e.symbol === 'd';
      assert.deepEqual(planeEdgeStyles(e.polygon, glides, null, diamond, { centrings: derived, normal: e.plane.h }),
        planeEdgeStyles(e.polygon, glides, null, diamond, { centrings: centringVectors(ops), normal: e.plane.h }),
        `${name}: ${e.text}`);
    }
  }
});
