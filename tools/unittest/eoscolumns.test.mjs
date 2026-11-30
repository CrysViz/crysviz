// EOS data files: column detection (docs/eos/eosMath.js detectColumns).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectColumns, parseReferenceData } from '../../docs/eos/eosMath.js';

const rows = ['40.0 -10.10 5.0', '42.0 -10.30 1.0', '44.0 -10.25 -1.5'];

test('a "# V E P" comment header names the columns; its # is no column', () => {
  const out = detectColumns(['# V E P', ...rows]);
  assert.deepEqual(out.volumes, [40, 42, 44]);
  assert.deepEqual(out.energies, [-10.1, -10.3, -10.25]);
  assert.deepEqual(out.pressures, [5, 1, -1.5]);
  assert.equal(out.columnInfo.hasHeaders, true);
});

test('other comment lines are skipped; the last name row before the data is the header', () => {
  const out = detectColumns(['# EOS scan of Si', '# volume energy pressure', ...rows, '# end']);
  assert.equal(out.volumes.length, 3);
  assert.deepEqual(out.columnInfo.headers, ['volume', 'energy', 'pressure']);
});

test('a plain header line and a headerless file still work', () => {
  assert.deepEqual(detectColumns(['V E P', ...rows]).pressures, [5, 1, -1.5]);
  const bare = detectColumns(rows);
  assert.equal(bare.columnInfo.hasHeaders, false);
  assert.equal(bare.volumes.length, 3);
});

test('no data rows is an error, not an empty fit', () => {
  assert.throws(() => detectColumns(['# V E P']), /No data rows/);
  assert.throws(() => detectColumns(['V E P X', ...rows]), /No data rows with 4 numeric columns/);
});

test('reference data: a "# P V err" comment header names the columns; its # is no column', () => {
  const out = parseReferenceData(['# P V err', '10.5 38.0 0.1', '5.2 41.0 0.2', '# trailing note']);
  assert.deepEqual(out.pressures, [10.5, 5.2]);
  assert.deepEqual(out.volumes, [38, 41]);
  assert.deepEqual(out.errors, [0.1, 0.2]);
  assert.equal(out.hasHeaders, true);
});

test('reference data: a plain header, a reordered header and no header still work', () => {
  assert.deepEqual(parseReferenceData(['P V err', '10.5 38.0 0.1']).volumes, [38]);
  const reordered = parseReferenceData(['# V P err', '38.0 10.5 0.1']);
  assert.deepEqual([reordered.pressures, reordered.volumes], [[10.5], [38]]);
  const bare = parseReferenceData(['10.5 38.0 0.1', '5.2 41.0 0.2']);
  assert.equal(bare.hasHeaders, false);
  assert.deepEqual(bare.pressures, [10.5, 5.2]);
});

test('reference data: a descriptive comment is not taken for the header', () => {
  // A remark before the data: the conventional P V err order stays.
  const a = parseReferenceData(['# volumes and pressures of MgO', '0 70 0.1', '10 65 0.2']);
  assert.deepEqual([a.pressures, a.volumes, a.errors], [[0, 10], [70, 65], [0.1, 0.2]]);
  // A real header, then a remark: the header counts.
  const b = parseReferenceData(['# V(A3) P(GPa) sigP', '# MgO Speziale et al', '70 0 0.1', '65 10 0.2']);
  assert.deepEqual([b.volumes, b.pressures], [[70, 65], [0, 10]]);
});
