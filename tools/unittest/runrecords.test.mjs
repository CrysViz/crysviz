// Run records (docs/model/runRecords.js): what an MD run or relaxation was run
// with, kept on its trajectory, shown in Files ▸ Parameters ▸ Run and saved in
// .crysviz sessions. A session is outside input, so the sanitizer keeps only
// known fields of the right kind; the rows leave out what a run did not have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRunRecords, runRecordRows, runRecordText, runRecordTitle } from '../../docs/model/runRecords.js';

const md = {
  kind: 'md', version: '0.11.0', potential: 'NEP89', seed: 4242, startStep: 0, steps: 500, endStep: 500,
  dtFs: 1, ensemble: 'NPT', cell: 'shape+volume', temperatureK: 300, anneal: null, pressureGPa: 0,
  thermostatTauFs: 20, barostatTauFs: 200, bulkModulusGPa: 106.5, bulkModulusSource: 'estimated',
  potentialExtra: 'dropped', stopped: false, wyckoffLock: false, atoms: 64, econsDriftMeVPerAtomPerPs: 0.0012,
};

test('sanitize keeps known fields of the right kind and drops the rest', () => {
  const [out] = sanitizeRunRecords([md]);
  assert.equal(out.seed, 4242);
  assert.equal(out.cell, 'shape+volume');
  assert.equal(out.stopped, false);
  assert.equal('potentialExtra' in out, false);
  assert.equal('anneal' in out, false); // null, not an object of numbers
});

test('sanitize rejects what is not a record', () => {
  assert.deepEqual(sanitizeRunRecords(null), []);
  assert.deepEqual(sanitizeRunRecords('x'), []);
  assert.deepEqual(sanitizeRunRecords([{ kind: 'other', seed: 1 }, 5, null, []]), []);
  const [out] = sanitizeRunRecords([{ kind: 'md', seed: 'not a number', steps: Infinity, potential: '<b>' + 'x'.repeat(200) }]);
  assert.equal('seed' in out, false);
  assert.equal('steps' in out, false);
  assert.equal(out.potential.length, 80);
});

test('an annealing schedule survives when it is complete', () => {
  const anneal = { minTemperatureK: 100, maxTemperatureK: 1200, peakFraction: 0.3 };
  assert.deepEqual(sanitizeRunRecords([{ kind: 'md', anneal }])[0].anneal, anneal);
  assert.equal('anneal' in sanitizeRunRecords([{ kind: 'md', anneal: { minTemperatureK: 1 } }])[0], false);
});

test('MD rows: settings and outcome, NPT parts only for NPT', () => {
  const rows = Object.fromEntries(runRecordRows(md));
  assert.equal(rows.Steps, '1–500 of 500 asked (finished)');
  assert.equal(rows.Ensemble, 'NPT, cell: shape + volume');
  assert.equal(rows['Bulk modulus'], '106.5 GPa (estimated)');
  assert.equal(rows.Seed, '4242');
  assert.match(rows.Barostat, /flexible cell, τ = 200 fs/);
  const nvt = Object.fromEntries(runRecordRows({ ...md, ensemble: 'NVT', cell: 'fixed' }));
  assert.equal(nvt.Barostat, undefined);
  assert.equal(nvt.Pressure, undefined);
});

test('relaxation rows say how it ended', () => {
  const relax = { kind: 'relax', maxSteps: 200, endStep: 59, converged: true, forceTolEvA: 0.01, pressureGPa: 0, stressTolGPa: 0.2 };
  assert.equal(Object.fromEntries(runRecordRows(relax)).Steps, '59 of at most 200 (converged)');
  assert.equal(Object.fromEntries(runRecordRows({ ...relax, converged: false, stopped: true })).Steps, '59 of at most 200 (stopped)');
});

test('titles number the runs of a continued trajectory', () => {
  assert.equal(runRecordTitle(md, 0, 1), 'MD run (NPT)');
  assert.equal(runRecordTitle(md, 1, 2), 'MD run 2 (NPT)');
  assert.match(runRecordText(md, 0, 1), /^MD run \(NPT\)\nSteps: 1–500/);
});

test('start velocities: the choice and what it came to', () => {
  const row = (r) => Object.fromEntries(runRecordRows({ ...md, ...r }))['Start velocities'];
  assert.equal(row({ startVelocities: 'auto', startTemperatureFactor: 2, startMaxForceEvA: 0.0086 }),
    'drawn at 2 × 300 K (auto: relaxed start, max force 0.0086 eV/Å)');
  assert.equal(row({ startVelocities: 'auto', startTemperatureFactor: 1, startMaxForceEvA: 1.2 }),
    'drawn at 300 K (auto: not relaxed, max force 1.2 eV/Å)');
  assert.equal(row({ startVelocities: '2T', startTemperatureFactor: 2 }), 'drawn at 2 × 300 K');
  assert.equal(row({ startVelocities: 'continued' }), 'continued from the previous run');
  assert.equal(row({}), undefined);
});
