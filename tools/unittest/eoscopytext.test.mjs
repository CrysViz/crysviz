// The EOS window's copy texts (docs/eos/eosCopyText.js): each fit as a
// space-separated table (parameter value error unit), rounded to 0.01 Å³,
// 0.01 GPa, 0.01 in K0' and 0.1 meV; BM2's fixed K0'; the reference fit; the
// two branches of a jump; every point at full precision; "Copy all" with all
// of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitText, referenceText, branchesText, pointsText, allText, COPY_DIGITS } from '../../docs/eos/eosCopyText.js';

const pv = {
  form: 'bm3', params: [40.001884, 99.926759, 4.496618], errors: [0.010425, 0.214403, 0.033371], fixed: [false, false, false],
  fitStats: { rms: 0.049143, maxRes: 0.061579, nPoints: 10 },
};
const ev = {
  form: 'bm3', params: [-10.5, 40.0, 100.1, 4.48], errors: [1e-5, 0.002, 0.3, 0.02], fixed: [false, false, false, false],
  fitStats: { rms: 0.000157, maxRes: 0.00024, nPoints: 10 },
};
// A table's rows (no comment lines), split on whitespace.
const cells = (text) => text.split('\n').filter((l) => !l.startsWith('#')).map((l) => l.trim().split(/\s+/));

test('rounding: 0.01 Å³, 0.01 GPa, 0.01 in K0\', 0.1 meV', () => {
  assert.deepEqual({ ...COPY_DIGITS }, { volume: 2, pressure: 2, k0prime: 2, energy: 4 });
});

test('a P-V fit: heading with form and points, then an aligned space-separated table', () => {
  assert.equal(fitText('pv', pv), [
    '# P-V fit: Birch–Murnaghan (3rd order), 10 points',
    '# parameter   value  error  unit',
    'V₀            40.00   0.01  Å³',
    'K₀            99.93   0.21  GPa',
    'K₀′            4.50   0.03  -',
    'RMS            0.05      -  GPa',
    'max_residual   0.06      -  GPa',
  ].join('\n'));
});

test('every row splits into four words: parameter, value, error, unit', () => {
  for (const text of [fitText('pv', pv), fitText('ev', ev)]) {
    for (const row of cells(text)) assert.equal(row.length, 4, row.join('|'));
  }
});

test('an E-V fit starts with E0 at 0.1 meV, residuals in eV', () => {
  assert.deepEqual(cells(fitText('ev', ev)), [
    ['E₀', '-10.5000', '0.0000', 'eV'], ['V₀', '40.00', '0.00', 'Å³'], ['K₀', '100.10', '0.30', 'GPa'],
    ['K₀′', '4.48', '0.02', '-'], ['RMS', '0.0002', '-', 'eV'], ['max_residual', '0.0002', '-', 'eV'],
  ]);
});

test('BM2: K0\' has "fixed" as its error; Vinet names its form', () => {
  const bm2 = { ...pv, form: 'bm2', params: [40, 100, 4], errors: [0.01, 0.2, 0], fixed: [false, false, true] };
  assert.match(fitText('pv', bm2), /^# P-V fit: Birch–Murnaghan \(2nd order\)/);
  assert.deepEqual(cells(fitText('pv', bm2))[2], ['K₀′', '4.00', 'fixed', '-']);
  assert.match(fitText('pv', { ...pv, form: 'vinet' }), /^# P-V fit: Vinet, 10 points/);
});

test('no fit, no text; a missing error is "-"; a non-finite statistic is nan', () => {
  assert.equal(fitText('pv', null), '');
  const rows = cells(fitText('pv', { ...pv, errors: [undefined, 0.12, 0.01], fitStats: { rms: NaN, maxRes: 0.1, nPoints: 3 } }));
  assert.deepEqual(rows[0], ['V₀', '40.00', '-', 'Å³']);
  assert.deepEqual(rows[3], ['RMS', 'nan', '-', 'GPa']);
});

test('the reference fit names its file and points', () => {
  const text = referenceText({ form: 'bm3', params: [40.1, 98, 4.6], errors: [0.1, 2, 0.3], fixed: [false, false, false] },
    { name: 'ref.dat', nPoints: 4 });
  assert.equal(text.split('\n')[0], '# Reference P-V fit (ref.dat): Birch–Murnaghan (3rd order), 4 points');
  assert.deepEqual(cells(text)[1], ['K₀', '98.00', '2.00', 'GPa']);
  assert.equal(referenceText(null), '');
});

const transition = {
  found: true, pressure: 4.56789, pressure_method: 'enthalpy', delta_volume: 2.5,
  split: { low_volume: [7, 8, 9, 10, 11, 12], high_volume: [0, 1, 2, 3, 4, 5, 6] },
  branches: {
    low_volume: { energy_volume: { params: [-9.6, 34, 160, 4.2], errors: [1e-4, 0.01, 1, 0.1], fixed: [false, false, false, false] } },
    high_volume: { energy_volume: { params: [-10, 40, 100, 4.5], errors: [1e-4, 0.01, 1, 0.1], fixed: [false, false, false, false] } },
  },
};

test('the two branches: each branch\'s fit, then the transition pressure and the volume collapse', () => {
  const t = branchesText(transition);
  assert.match(t, /^# Low-volume branch \(E-V fit, 6 points\)\n# parameter/);
  assert.match(t, /\n\n# High-volume branch \(E-V fit, 7 points\)\n/);
  assert.match(t, /\n\n# Transition \(where the enthalpies cross\)\n/);
  const rows = cells(t);
  assert.deepEqual(rows.slice(-2), [['P_transition', '4.57', '-', 'GPa'], ['ΔV', '2.50', '-', 'Å³']]);
  assert.equal(branchesText({ found: false }), '');
  const pvOnly = { ...transition, pressure_method: 'gap', branches: {
    low_volume: { pressure_volume: { params: [34, 160, 4.2], errors: [0.01, 1, 0.1], fixed: [false, false, false] } },
    high_volume: { pressure_volume: { params: [40, 100, 4.5], errors: [0.01, 1, 0.1], fixed: [false, false, false] } },
  } };
  assert.match(branchesText(pvOnly), /^# Low-volume branch \(P-V fit, 6 points\)\n# parameter.*\nV₀ /);
  assert.match(branchesText(pvOnly), /# Transition \(between the neighbouring points\)/);
});

test('a value that rounds to zero reads 0.00, never -0.00; other rounding unchanged', () => {
  const rows = cells(fitText('pv', { ...pv, params: [40.004, 100.0, -0.004], errors: [0.001, 0.2, 0.001],
    fitStats: { rms: 0.0004, maxRes: -0.001, nPoints: 10 } }));
  assert.deepEqual(rows.map((r) => r.slice(0, 3)), [
    ['V₀', '40.00', '0.00'], ['K₀', '100.00', '0.20'], ['K₀′', '0.00', '0.00'], ['RMS', '0.00', '-'], ['max_residual', '0.00', '-'],
  ]);
  const e = cells(fitText('ev', { ...ev, params: [-0.00004, 40, 100, -0.006], fitStats: { rms: -0, maxRes: 0.00004, nPoints: 10 } }));
  assert.deepEqual(e.map((r) => r[1]), ['0.0000', '40.00', '100.00', '-0.01', '0.0000', '0.0000']);
  assert.deepEqual(cells(pointsText([40], [-0.0000004], [-0.0000001])), [['40.000000', '0.000000', '0.000000']]);
  assert.match(branchesText({ found: true, pressure: -0.001, pressure_method: 'gap', delta_volume: 1,
    branches: { low_volume: null, high_volume: null } }), /P_transition +0\.00 /);
});

test('the points: space-separated at full precision, only the columns the data have, the structure last', () => {
  assert.equal(pointsText([36, 40], [-10.1, -10.2], [5.5, 0], ['a.vasp', 'b.vasp']), [
    '#     V(Å³)       E(eV)    P(GPa)  structure',
    '  36.000000  -10.100000  5.500000  a.vasp',
    '  40.000000  -10.200000  0.000000  b.vasp',
  ].join('\n'));
  assert.deepEqual(cells(pointsText([36, 40], null, [5.5, 0])), [['36.000000', '5.500000'], ['40.000000', '0.000000']]);
  assert.equal(pointsText([], null, null), '');
});

test('Copy all: what was fitted, both fits, the reference, the branches, the points, blank lines between', () => {
  const text = allText({
    form: 'bm3', info: '10 points from bm3.dat', pv, ev,
    reference: { fit: { form: 'bm3', params: [40.1, 98, 4.6], errors: [0.1, 2, 0.3], fixed: [false, false, false] }, name: 'ref.dat', nPoints: 4 },
    transition, points: { volumes: [36, 40], energies: [-10.1, -10.2], pressures: [5.5, 0], labels: null },
  });
  const heads = text.split('\n').filter((l) => l.startsWith('# ') && !l.startsWith('# parameter'));
  assert.deepEqual(heads, [
    '# EOS fit: Birch–Murnaghan (3rd order)', '# 10 points from bm3.dat',
    '# P-V fit: Birch–Murnaghan (3rd order), 10 points', '# E-V fit: Birch–Murnaghan (3rd order), 10 points',
    '# Reference P-V fit (ref.dat): Birch–Murnaghan (3rd order), 4 points',
    '# Low-volume branch (E-V fit, 6 points)', '# High-volume branch (E-V fit, 7 points)',
    '# Transition (where the enthalpies cross)',
    '#     V(Å³)       E(eV)    P(GPa)',
  ]);
  assert.ok(text.includes(`${fitText('pv', pv)}\n\n${fitText('ev', ev)}`));
  assert.ok(text.endsWith('  40.000000  -10.200000  0.000000\n'));
  // Without the optional parts only the fits remain.
  assert.equal(allText({ form: 'vinet', pv: null, ev: { ...ev, form: 'vinet' } }).split('\n\n').length, 2);
});
