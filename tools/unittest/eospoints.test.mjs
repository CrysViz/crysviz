// EOS from loaded structures: the dataset builder (docs/eos/eosPoints.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eosDatasetFromSeries } from '../../docs/eos/eosPoints.js';

const series = (volume, energy, pressure, nAtoms = volume.map(() => 2)) => ({ volume, energy, pressure, nAtoms });

test('points are sorted by volume and order maps them back to the source', () => {
  const out = eosDatasetFromSeries(series([44, 40, 42], [-10.25, -10.1, -10.3], [-1.5, 5, 1]));
  assert.deepEqual(out.order, [1, 2, 0]);
  assert.deepEqual(out.volumes, [40, 42, 44]);
  assert.deepEqual(out.energies, [-10.1, -10.3, -10.25]);
  assert.deepEqual(out.pressures, [5, 1, -1.5]);
  assert.equal(out.error, null);
  assert.deepEqual(out.notes, []);
});

test('a point without a cell is left out, and said so', () => {
  const out = eosDatasetFromSeries(series([40, NaN, 42, 44], [-10.1, -9, -10.3, -10.25], [5, 0, 1, -1.5]));
  assert.deepEqual(out.order, [0, 2, 3]);
  assert.equal(out.error, null);
  assert.equal(out.notes[0], 'Left out without a cell: point 2.');
});

test('a structure with neither energy nor stress is left out by name, the rest fitted', () => {
  const out = eosDatasetFromSeries(
    series([40, 50, 42, 44], [-10.1, NaN, -10.3, -10.25], [5, NaN, 1, -1.5]),
    { names: ['relax_a', 'POSCAR', 'relax_b', 'relax_c'] },
  );
  assert.deepEqual(out.order, [0, 2, 3]);
  assert.deepEqual(out.energies, [-10.1, -10.3, -10.25]);
  assert.deepEqual(out.pressures, [5, 1, -1.5]);
  assert.equal(out.error, null);
  assert.deepEqual(out.notes, ['Left out with neither an energy nor a stress: POSCAR.']);
  const many = eosDatasetFromSeries(series([1, 2, 3, 4, 5, 6, 7], [NaN, NaN, NaN, NaN, 1, 2, 3], [NaN, NaN, NaN, NaN, 1, 2, 3]),
    { names: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] });
  assert.equal(many.notes[0], 'Left out with neither an energy nor a stress: a, b and 2 more.');
});

test('no stress anywhere: E–V only; no energy anywhere: P–V only', () => {
  const ev = eosDatasetFromSeries(series([40, 42, 44], [-10.1, -10.3, -10.25], [NaN, NaN, NaN]));
  assert.equal(ev.pressures, null);
  assert.deepEqual(ev.energies, [-10.1, -10.3, -10.25]);
  assert.ok(ev.notes.some((n) => /no stress: E–V fit only/.test(n)));
  const pv = eosDatasetFromSeries(series([40, 42, 44], [NaN, NaN, NaN], [5, 1, -1.5]));
  assert.equal(pv.energies, null);
  assert.deepEqual(pv.pressures, [5, 1, -1.5]);
  assert.ok(pv.notes.some((n) => /no energy: P–V fit only/.test(n)));
});

test('a quantity missing at some points is dropped for all, with a count', () => {
  const out = eosDatasetFromSeries(series([40, 42, 44, 46], [-10.1, -10.3, NaN, -10.2], [5, 1, -1.5, -3]));
  assert.equal(out.energies, null);
  assert.deepEqual(out.pressures, [5, 1, -1.5, -3]);
  assert.ok(out.notes.some((n) => /1 of 4 points carry no energy/.test(n)));
});

test('nothing to fit, and too few points, are errors', () => {
  assert.match(eosDatasetFromSeries(series([40, 42, 44], [NaN, NaN, NaN], [NaN, NaN, NaN])).error, /neither energies nor stresses/);
  assert.match(eosDatasetFromSeries(series([40, 42, 44], [1, NaN, 2], [NaN, 3, 4])).error, /energy at 2, stress at 2 of 3/);
  assert.match(eosDatasetFromSeries(series([40, 42], [1, 2], [3, 4])).error, /^Too few structures available: an EOS fit needs at least 3 with a cell and an energy or a stress; there are 2\.$/);
  assert.match(eosDatasetFromSeries(series([40, 42, 44, 46], [1, 2, NaN, NaN], [3, 4, NaN, NaN])).error, /there are 2\.$/);
  assert.match(eosDatasetFromSeries(series([], [], [])).error, /there are none/);
});

test('mixed atom counts are refused, naming the structures per count', () => {
  const out = eosDatasetFromSeries(
    series([40, 42, 88, 44], [-10.1, -10.3, -20.5, -10.2], [5, 1, -1, -2], [2, 2, 4, 2]),
    { names: ['relax_a', 'relax_b', 'conventional', 'relax_c'] },
  );
  assert.equal(out.energies, null);
  assert.equal(out.pressures, null);
  assert.equal(out.error, 'Not fitted: the structures have different numbers of atoms '
    + '(2 atoms: relax_a, relax_b and relax_c; 4 atoms: conventional). '
    + 'Energies and volumes are per cell, so every point must be the same cell. Untick the ones that differ.');
  // An unknown atom count does not count as different.
  assert.equal(eosDatasetFromSeries(series([40, 42, 44], [1, 2, 3], [3, 2, 1], [2, NaN, 2])).error, null);
});
