// The EOS record of an EOS trajectory (docs/eos/eosRecord.js): what a
// .crysviz session carries under `eos`, and the checks a loader makes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eosRecordFromFit, eosRecordToFit, sanitizeEOSRecord, EOS_RECORD_VERSION } from '../../docs/eos/eosRecord.js';

const volumes = [36, 38, 40, 42, 44];
const energies = [-9.9, -9.97, -10, -9.98, -9.93];
const pressures = [12, 5, 0, -4, -7];
const evResult = {
  params: [-10, 40, 100, 4], errors: [1e-4, 2e-3, 0.5, null], fitStats: { rms: 1e-5, maxRes: 2e-5, nPoints: 5 },
  failed: null, form: 'bm2', fixed: [false, false, false, true],
};
const pvResult = {
  params: [40.01, 99.5, 4], errors: [3e-3, 0.4, null], fitStats: { rms: 0.01, maxRes: 0.02, nPoints: 5 },
  failed: null, form: 'bm2', fixed: [false, false, true],
};
const fit = { form: 'bm2', volumes, energies, pressures, evResult, pvResult, names: ['a', 'b', 'c', 'd', 'e'], source: '5 checked structures', createdAt: 'T' };

test('the record names everything, with units, and survives JSON', () => {
  const r = JSON.parse(JSON.stringify(eosRecordFromFit(fit)));
  assert.equal(r.version, EOS_RECORD_VERSION);
  assert.equal(r.form, 'bm2');
  assert.equal(r.formLabel, 'Birch–Murnaghan (2nd order)');
  assert.equal(r.units.K0, 'GPa');
  assert.deepEqual(r.points.volumes, volumes);
  assert.deepEqual(r.points.names, ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(r.energyVolume, {
    E0: -10, V0: 40, K0: 100, K0Prime: 4, errors: { E0: 1e-4, V0: 2e-3, K0: 0.5, K0Prime: null },
    fixed: ['K0Prime'], rms: 1e-5, maxRes: 2e-5, nPoints: 5, failed: null,
  });
  assert.equal(r.pressureVolume.K0, 99.5);
  assert.equal(r.source, '5 checked structures');
});

test('round trip: the fit comes back in fitEOS\'s shape', () => {
  const back = eosRecordToFit(JSON.parse(JSON.stringify(eosRecordFromFit(fit))), 5);
  assert.equal(back.form, 'bm2');
  assert.deepEqual(back.evResult, evResult);
  assert.deepEqual(back.pvResult, pvResult);
  assert.deepEqual(back.energies, energies);
  assert.deepEqual(back.names, ['a', 'b', 'c', 'd', 'e']);
});

test('an E–V-only record (no stress) keeps pressures and the P–V fit null', () => {
  const r = eosRecordFromFit({ ...fit, pressures: null, pvResult: null });
  assert.equal(r.points.pressures, null);
  assert.equal(r.pressureVolume, null);
  const back = eosRecordToFit(r, 5);
  assert.equal(back.pvResult, null);
  assert.deepEqual(back.evResult.params, [-10, 40, 100, 4]);
});

test('a record that does not fit its frames, or is malformed or unknown, is refused', () => {
  const good = eosRecordFromFit(fit);
  assert.ok(eosRecordToFit(good, 5));
  assert.equal(eosRecordToFit(good, 6), null, 'frame count differs');
  assert.equal(eosRecordToFit({ ...good, form: 'murnaghan' }, 5), null, 'unknown form');
  assert.equal(eosRecordToFit({ ...good, version: 0 }, 5), null, 'no version');
  assert.equal(eosRecordToFit({ ...good, points: { ...good.points, volumes: [36, 38, 'x', 42, 44] } }, 5), null);
  assert.equal(eosRecordToFit({ ...good, points: { ...good.points, energies: [1, 2] } }, 5), null);
  assert.equal(eosRecordToFit({ ...good, energyVolume: { ...good.energyVolume, K0: 'big' }, pressureVolume: null }, 5), null);
  assert.equal(eosRecordToFit(null, 5), null);
  assert.equal(eosRecordToFit('eos', 5), null);
});

test('sanitizeEOSRecord keeps a copy of a usable record, drops the rest', () => {
  const good = eosRecordFromFit(fit);
  const kept = sanitizeEOSRecord(good, 5);
  assert.deepEqual(kept, JSON.parse(JSON.stringify(good)));
  assert.notEqual(kept, good);
  assert.equal(sanitizeEOSRecord(good, 4), null);
});

const reference = {
  name: 'exp.dat',
  points: { pressures: [10.5, 5.2, 0.1], volumes: [76, 80, 84], errors: [0.1, 0.2, NaN] },
  volumeDivisor: 2,
  fit: { params: [41.9, 98, 4.4], errors: [0.1, 2, 0.3], fitStats: { rms: 0.05, maxRes: 0.08, nPoints: 3 }, failed: 'no-errors', form: 'vinet', fixed: [false, false, false] },
};

test('the reference data ride along: points as read, the divisor, the file name and its own fit', () => {
  const r = JSON.parse(JSON.stringify(eosRecordFromFit({ ...fit, reference })));
  assert.deepEqual(r.reference.points, { pressures: [10.5, 5.2, 0.1], volumes: [76, 80, 84], errors: [0.1, 0.2, null] });
  assert.equal(r.reference.volumeDivisor, 2);
  assert.equal(r.reference.name, 'exp.dat');
  assert.equal(r.reference.form, 'vinet');
  assert.equal(r.reference.fit.K0, 98);
  const back = eosRecordToFit(r, 5);
  assert.deepEqual(back.reference.points.errors, [0.1, 0.2, 0], 'a missing error reads as 0, as the window draws it');
  assert.equal(back.reference.volumeDivisor, 2);
  assert.deepEqual(back.reference.fit.params, [41.9, 98, 4.4]);
  assert.equal(back.reference.fit.form, 'vinet');
  assert.equal(back.reference.fit.failed, 'no-errors');
});

test('no reference, or a malformed one, never spoils the record', () => {
  assert.equal(eosRecordFromFit(fit).reference, undefined);
  assert.equal(eosRecordToFit(eosRecordFromFit(fit), 5).reference, null);
  const r = eosRecordFromFit({ ...fit, reference });
  const broken = { ...r, reference: { ...r.reference, points: { ...r.reference.points, volumes: [76, 'x', 84] } } };
  const back = eosRecordToFit(broken, 5);
  assert.ok(back, 'the fit itself still loads');
  assert.equal(back.reference, null);
  const noFit = eosRecordToFit({ ...r, reference: { ...r.reference, fit: null, form: null } }, 5);
  assert.deepEqual(noFit.reference.points.volumes, [76, 80, 84]);
  assert.equal(noFit.reference.fit, null, 'points without a fit: the window refits them');
});
