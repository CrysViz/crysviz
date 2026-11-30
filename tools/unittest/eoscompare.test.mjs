// Several EOS on top of each other (docs/eos/eosCompare.js): per-atom
// parameters give the per-cell curve divided by the atom count, per cell or
// per atom from the switch and the atom counts, V(P) inverts P(V), and the
// enthalpy difference of two phases crosses zero where an independent
// brute-force search finds H equal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eosForm, A3_GPA_TO_EV } from '../../docs/eos/eosMath.js';
import {
  evPerAtom, pvPerAtom, perAtomPlotContext, overlayOf, normalisation, volumeAtPressure, enthalpyAt,
  enthalpyDifference, headline, pressureRange,
} from '../../docs/eos/eosCompare.js';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
const DENSE = [-9.6, 34, 160, 4.2];
const OPEN = [-10, 40, 100, 4.5];

test('per atom: E(V) per atom is the cell\'s E(n v) / n; K0 and K0\' unchanged', () => {
  for (const form of ['bm3', 'bm2', 'vinet']) {
    const f = eosForm(form);
    const n = 4;
    const ev = form === 'bm2' ? [-10, 40, 100, 4] : OPEN;
    const per = evPerAtom(ev, n);
    for (const v of [8.5, 9.5, 10, 11]) {
      near(f.energy(v, ...per), f.energy(n * v, ...ev) / n, 1e-12, `${form} E at v = ${v}`);
      near(f.pressure(v, per[1], per[2], per[3]), f.pressure(n * v, ev[1], ev[2], ev[3]), 1e-9, `${form} P at v = ${v}`);
    }
    assert.deepEqual(pvPerAtom([40, 100, 4.5], 4), [10, 100, 4.5]);
  }
});

test('the plot context per atom: volumes, energies, fits, reference, marks and branches divided, pressures kept', () => {
  const ctx = {
    volumes: [36, 40], energies: [-9.9, -10], pressures: [5, 0], evParams: [-10, 40, 100, 4.5], pvParams: [40, 100, 4.5],
    referenceData: { volumes: [38], pressures: [2], errors: [0.1] }, referenceFit: { params: [40, 99, 4.4], form: 'bm3' },
    marks: { outliers: [1], bands: [[36, 40]] }, branches: [{ name: 'b', range: [36, 40], ev: [-10, 40, 100, 4.5], pv: null }],
  };
  const p = perAtomPlotContext(ctx, 2);
  assert.deepEqual(p.volumes, [18, 20]);
  assert.deepEqual(p.energies, [-4.95, -5]);
  assert.deepEqual(p.pressures, [5, 0]);
  assert.deepEqual(p.evParams, [-5, 20, 100, 4.5]);
  assert.deepEqual(p.pvParams, [20, 100, 4.5]);
  assert.deepEqual(p.referenceData.volumes, [19]);
  assert.deepEqual(p.referenceFit.params, [20, 99, 4.4]);
  assert.deepEqual(p.marks, { outliers: [1], bands: [[18, 20]] });
  assert.deepEqual(p.branches[0].range, [18, 20]);
  assert.equal(perAtomPlotContext(ctx, 1), ctx);
});

test('an overlay of a saved fit: per cell as saved, or per atom', () => {
  const fit = { form: 'bm3', volumes: [36, 40], energies: [-9.9, -10], pressures: [5, 0],
    evResult: { params: [-10, 40, 100, 4.5] }, pvResult: { params: [40, 101, 4.4] } };
  const cell = overlayOf(fit, { name: 'a', color: '#000', nAtoms: 2, perAtom: false });
  assert.deepEqual([cell.volumes, cell.ev, cell.pv], [[36, 40], [-10, 40, 100, 4.5], [40, 101, 4.4]]);
  const atom = overlayOf(fit, { name: 'a', color: '#000', nAtoms: 2, perAtom: true });
  assert.deepEqual([atom.volumes, atom.energies, atom.ev, atom.pv], [[18, 20], [-4.95, -5], [-5, 20, 100, 4.5], [20, 101, 4.4]]);
  assert.equal(overlayOf({ ...fit, evResult: null }, { name: 'a', color: '#000', nAtoms: 2, perAtom: true }).ev, null);
});

test('per cell or per atom: automatic is per atom when the counts differ; per atom needs every count', () => {
  assert.deepEqual(normalisation(null, [2, 2]), { mode: 'cell', perAtomPossible: true, countsDiffer: false });
  assert.deepEqual(normalisation(null, [2, 4]), { mode: 'atom', perAtomPossible: true, countsDiffer: true });
  assert.deepEqual(normalisation('cell', [2, 4]), { mode: 'cell', perAtomPossible: true, countsDiffer: true });
  assert.deepEqual(normalisation('atom', [2, 2]), { mode: 'atom', perAtomPossible: true, countsDiffer: false });
  assert.deepEqual(normalisation('atom', [null, 4]), { mode: 'cell', perAtomPossible: false, countsDiffer: false });
  assert.deepEqual(normalisation(null, [null, 2, 4]), { mode: 'cell', perAtomPossible: false, countsDiffer: true });
});

test('V(P) inverts P(V) on the compressed and the expanded side; out of reach is null', () => {
  const f = eosForm('bm3');
  for (const V of [30, 34, 40, 44, 48]) {
    const p = f.pressure(V, OPEN[1], OPEN[2], OPEN[3]);
    near(volumeAtPressure(OPEN, 'bm3', p), V, 1e-8, `V = ${V}`);
  }
  assert.equal(volumeAtPressure(OPEN, 'bm3', 1e5), null);
  assert.deepEqual(pressureRange(OPEN, [40, 40], 'bm3').map((x) => Math.abs(x) < 1e-12 ? 0 : x), [0, 0]);
});

test('ΔH of two phases changes sign where an independent search finds their enthalpies equal', () => {
  // Brute force: H(p) = E(V) + pV with V from a fine scan of P(V).
  const f = eosForm('bm3');
  const H = ([E0, V0, K0, Kp], p) => {
    let best = null;
    for (let V = 25; V <= 50; V += 0.0005) {
      const dp = Math.abs(f.pressure(V, V0, K0, Kp) - p);
      if (!best || dp < best.dp) best = { dp, V };
    }
    return f.energy(best.V, E0, V0, K0, Kp) + p * best.V * A3_GPA_TO_EV;
  };
  let bestP = null;
  for (let p = 0; p <= 20; p += 0.05) {
    const diff = Math.abs(H(DENSE, p) - H(OPEN, p));
    if (!bestP || diff < bestP.diff) bestP = { p, diff };
  }
  // Points that cover the crossing (~12.5 GPa) on both sides: not extrapolated.
  const wide = enthalpyDifference({ ev: OPEN, form: 'bm3', volumes: [34, 36, 38, 40, 42, 44] },
    { ev: DENSE, form: 'bm3', volumes: [30, 31, 32, 33, 34, 35, 36] });
  assert.equal(wide.crossings.length, 1, JSON.stringify(wide.crossings));
  near(wide.crossings[0].pressure, bestP.p, 0.06, 'crossing pressure');
  assert.equal(wide.crossings[0].extrapolated, false);
  // Below the crossing the open phase is lower (ΔH of dense > 0), above it higher.
  const k = wide.pressures.findIndex((p) => p > wide.crossings[0].pressure);
  assert.ok(wide.dh[k - 1] > 0 && wide.dh[k] < 0, `${wide.dh[k - 1]} → ${wide.dh[k]}`);
  // Each phase only near its own volumes: the same crossing, from extrapolation.
  const apart = enthalpyDifference({ ev: OPEN, form: 'bm3', volumes: [38, 40, 42, 44] },
    { ev: DENSE, form: 'bm3', volumes: [30, 31, 32, 33, 34, 35] });
  assert.equal(apart.crossings.length, 1);
  near(apart.crossings[0].pressure, wide.crossings[0].pressure, 1e-6, 'same crossing');
  assert.equal(apart.crossings[0].extrapolated, true);
  assert.ok(apart.inside.some(Boolean) && apart.inside.some((x) => !x), 'inside and outside parts');
  near(enthalpyAt(OPEN, 'bm3', 0), -10, 1e-9, 'H(0) = E0');
});

test('fits with no pressures in common: all extrapolated; headline parameters from E-V, else P-V', () => {
  // Points of the two at pressures far apart (-3..0 GPa and 350..450 GPa):
  // whatever is drawn between them is extrapolated, and said to be.
  const a = { ev: OPEN, form: 'bm3', volumes: [40, 42] };
  const b = { ev: [-9, 20, 2000, 4], form: 'bm3', volumes: [17, 17.5] };
  const d = enthalpyDifference(a, b);
  assert.ok(!d || (d.inside.every((x) => !x) && d.crossings.every((c) => c.extrapolated)), JSON.stringify(d?.crossings));
  assert.deepEqual(headline(OPEN, [41, 99, 4.4]), { V0: 40, K0: 100, K0Prime: 4.5, E0: -10 });
  assert.deepEqual(headline(null, [41, 99, 4.4]), { V0: 41, K0: 99, K0Prime: 4.4, E0: null });
  assert.equal(headline(null, null), null);
});

test('identical fits have no crossing; a crossing beyond 0.6 V0 (points squeezed further) is found', () => {
  const f = { ev: [-100, 40, 100, 4.5], form: 'bm3', volumes: [20, 25, 30, 35, 40, 42] };
  assert.equal(enthalpyDifference(f, { ...f }).crossings.length, 0);
  const o = { ev: [-97.5, 36, 120, 4.5], form: 'bm3', volumes: [18, 22, 26, 30, 34, 37.8] };
  const d = enthalpyDifference(f, o);
  assert.equal(d.crossings.length, 1, JSON.stringify(d.crossings));
  assert.ok(d.crossings[0].pressure > 200 && d.crossings[0].pressure < 250, String(d.crossings[0].pressure));
  assert.ok(Math.abs(volumeAtPressure(f.ev, 'bm3', eosForm('bm3').pressure(21, 40, 100, 4.5), f.volumes) - 21) < 1e-8);
});

test('an overlay of a fit that did not converge draws no curve', () => {
  const fit = { form: 'bm3', volumes: [36, 40], energies: [-9.9, -10], pressures: [5, 0],
    evResult: { params: [-10, 40, 100, 4.5], failed: 'not-converged' }, pvResult: { params: [40, 101, 4.4], failed: null } };
  const o = overlayOf(fit, { id: 'a', name: 'a', color: '#000', nAtoms: 2, perAtom: false });
  assert.equal(o.ev, null);
  assert.deepEqual(o.pv, [40, 101, 4.4]);
});
