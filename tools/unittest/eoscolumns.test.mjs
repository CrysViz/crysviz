// EOS data files: column detection (docs/eos/eosMath.js detectColumns).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectColumns, parseReferenceData, DataHeaderError } from '../../docs/eos/eosMath.js';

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

test('a plain header line works; a file without a header is refused, not guessed', () => {
  assert.deepEqual(detectColumns(['V E P', ...rows]).pressures, [5, 1, -1.5]);
  assert.throws(() => detectColumns(rows), (e) => e instanceof DataHeaderError && e.code === 'NO_HEADER' && /# V E P/.test(e.message));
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

// Files that used to be read wrongly without a word (the energies taken for
// pressures, V and E swapped, a header read as data), or not at all.
const roles = (out) => [out.columnInfo.v, out.columnInfo.e, out.columnInfo.p];

test('no header: refused whatever the values (a remark is no header either)', () => {
  const noHeader = (e) => e instanceof DataHeaderError && e.code === 'NO_HEADER';
  assert.throws(() => detectColumns(['40.0 -10.10 30', '42.0 -10.30 15', '44.0 -10.25 5']), noHeader);
  assert.throws(() => detectColumns(['0.5 44', '10 40', '20 37']), noHeader);
  assert.throws(() => detectColumns(['# EOS scan of Si', ...rows]), noHeader);
});

test('header names with units and digits name the columns', () => {
  for (const header of ['Volume(A^3) Energy(eV) Pressure(GPa)', 'V(A3) E(eV) P(kbar)', '# Volume[A3] Energy[eV] Pressure[GPa]',
    'V [A^3]  E [eV]  P [GPa]', '# cell_volume total_energy pressure', 'vol etot press', 'V TOTEN P']) {
    const out = detectColumns([header, ...rows]);
    assert.deepEqual(roles(out), [0, 1, 2], header);
    assert.equal(out.columnInfo.hasHeaders, true, header);
    assert.deepEqual(out.pressures, [5, 1, -1.5], header);
  }
  const reordered = detectColumns(['# P(GPa) V(A^3) E(eV)', '5.0 40.0 -10.10', '1.0 42.0 -10.30']);
  assert.deepEqual([reordered.volumes, reordered.pressures], [[40, 42], [5, 1]]);
});

test('an E–V file has no pressures; a P–V file no energies', () => {
  const ev = detectColumns(['# V E', '40 -10.1', '42 -10.3', '44 -10.25']);
  assert.deepEqual([ev.energies, ev.pressures, ev.columnInfo.hasPressure], [[-10.1, -10.3, -10.25], null, false]);
  const pv = detectColumns(['V P', '40 5', '42 1', '44 -1.5']);
  assert.deepEqual([pv.pressures, pv.energies, pv.columnInfo.hasEnergy], [[5, 1, -1.5], null, false]);
});

test('csv, semicolons, trailing remarks, Fortran exponents and a Unicode minus', () => {
  const csv = detectColumns(['V,E,P', '40.0,-10.10,5.0', '42.0,-10.30,1.0', '44.0,-10.25,-1.5']);
  assert.deepEqual(csv.pressures, [5, 1, -1.5]);
  const semi = detectColumns(['V;E;P', '40.0;-10.10;5.0', '42.0;-10.30;1.0']);
  assert.deepEqual(semi.energies, [-10.1, -10.3]);
  const odd = detectColumns(['# V E P', '40.0 -1.010D+01 5.0  # first', '42.0 −10.30 1.0', '44.0 -10.25 NA']);
  assert.deepEqual([odd.volumes, odd.energies], [[40, 42], [-10.1, -10.3]]);
  assert.equal(odd.columnInfo.skipped, 1);
});

test('a header that does not name a volume and a pressure or energy is refused', () => {
  const unnamed = (e) => e instanceof DataHeaderError && e.code === 'HEADER_NAMES';
  assert.throws(() => detectColumns(['a b c', ...rows]), unnamed);
  assert.throws(() => detectColumns(['V H S', ...rows]), (e) => unnamed(e) && /pressure or energy/.test(e.message));
  assert.throws(() => detectColumns(['E P X', ...rows]), (e) => unnamed(e) && /no volume/.test(e.message));
  // Columns it does not name are left out.
  assert.deepEqual(detectColumns(['V E P H', '40 -10.1 5 1', '42 -10.3 1 2']).columnInfo.e, 1);
});

test('reference data: two columns (no errors), csv, units of their own, bad rows skipped', () => {
  const two = parseReferenceData(['P V', '10.5 38.0', '5.2 41.0']);
  assert.deepEqual([two.pressures, two.volumes, two.errors, two.hasHeaders], [[10.5, 5.2], [38, 41], [null, null], true]);
  const vp = parseReferenceData(['# V P', '38.0 10.5', '41.0 5.2']);
  assert.deepEqual([vp.pressures, vp.volumes], [[10.5, 5.2], [38, 41]]);
  const bare = parseReferenceData(['10.5 38.0', '5.2 41.0']);
  assert.deepEqual([bare.pressures, bare.errors], [[10.5, 5.2], [null, null]]);
  const csv = parseReferenceData(['P,V,err', '10.5,38.0,0.1', '5.2,41.0,0.2']);
  assert.deepEqual([csv.volumes, csv.errors], [[38, 41], [0.1, 0.2]]);
  const units = parseReferenceData(['P [GPa]  V [A^3]  err', '10.5 38.0 0.1', '5.2 41.0 0.2']);
  assert.deepEqual([units.pressures, units.volumes, units.errors], [[10.5, 5.2], [38, 41], [0.1, 0.2]]);
  const bad = parseReferenceData(['# P V err', '10.5 38.0 0.1', 'NA 40.0 0.1', '5.2 41.0', 'n/a x 0.1']);
  assert.deepEqual([bad.pressures, bad.volumes, bad.errors], [[10.5, 5.2], [38, 41], [0.1, null]]);
});
