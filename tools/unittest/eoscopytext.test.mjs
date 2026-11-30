// The EOS window's copy texts (docs/eos/eosCopyText.js): each fit as the
// result tables show it, BM2's fixed K0', the reference fit, the two branches
// of a jump and the tab-separated points, and "Copy all" with all of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitText, referenceText, branchesText, pointsText, allText } from '../../docs/eos/eosCopyText.js';

const pv = {
  form: 'bm3', params: [40.0012, 99.93, 4.501], errors: [0.0021, 0.12, 0.01], fixed: [false, false, false],
  fitStats: { rms: 0.012345, maxRes: 0.034567, nPoints: 10 },
};
const ev = {
  form: 'bm3', params: [-10.5, 40.0, 100.1, 4.48], errors: [1e-5, 0.002, 0.3, 0.02], fixed: [false, false, false, false],
  fitStats: { rms: 0.0002, maxRes: 0.0005, nPoints: 10 },
};

test('a P-V fit: heading with form and points, value ± error with units, residuals in GPa', () => {
  assert.equal(fitText('pv', pv), [
    '# P-V fit: Birch–Murnaghan (3rd order), 10 points',
    'V₀ = 40.001200 ± 0.002100 Å³',
    'K₀ = 99.930000 ± 0.120000 GPa',
    'K₀′ = 4.501000 ± 0.010000',
    'RMS error = 0.012345 GPa',
    'Max residual = 0.034567 GPa',
  ].join('\n'));
});

test('an E-V fit starts with E0, residuals in eV', () => {
  const text = fitText('ev', ev);
  assert.match(text, /^# E-V fit: Birch–Murnaghan \(3rd order\), 10 points\nE₀ = -10\.500000 ± 0\.000010 eV\nV₀ = 40\.000000/);
  assert.match(text, /RMS error = 0\.000200 eV\nMax residual = 0\.000500 eV$/);
});

test('BM2: K0\' is "4 (fixed)", as in the table; Vinet names its form', () => {
  const bm2 = { ...pv, form: 'bm2', params: [40, 100, 4], errors: [0.01, 0.2, 0], fixed: [false, false, true] };
  assert.match(fitText('pv', bm2), /^# P-V fit: Birch–Murnaghan \(2nd order\)[\s\S]*\nK₀′ = 4 \(fixed\)\n/);
  assert.match(fitText('pv', { ...pv, form: 'vinet' }), /^# P-V fit: Vinet, 10 points/);
});

test('no fit, no text; a missing error leaves the value alone; a non-finite statistic is N/A', () => {
  assert.equal(fitText('pv', null), '');
  const t = fitText('pv', { ...pv, errors: [undefined, 0.12, 0.01], fitStats: { rms: NaN, maxRes: 0.1, nPoints: 3 } });
  assert.match(t, /\nV₀ = 40\.001200 Å³\n/);
  assert.match(t, /\nRMS error = N\/A\n/);
});

test('the reference fit names its file and points', () => {
  assert.equal(referenceText({ form: 'bm3', params: [40.1, 98, 4.6], errors: [0.1, 2, 0.3], fixed: [false, false, false] },
    { name: 'ref.dat', nPoints: 4 }).split('\n')[0], '# Reference P-V fit (ref.dat): Birch–Murnaghan (3rd order), 4 points');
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

test('the two branches: each branch\'s fit, the transition pressure and the volume collapse', () => {
  const t = branchesText(transition);
  assert.match(t, /^# Low-volume branch \(E-V fit, 6 points\)\nE₀ = -9\.600000/);
  assert.match(t, /\n# High-volume branch \(E-V fit, 7 points\)\n/);
  assert.match(t, /\nTransition pressure = 4\.5679 GPa \(where the enthalpies cross\)\nVolume collapse = 2\.5000 Å³$/);
  assert.equal(branchesText({ found: false }), '');
  const pvOnly = { ...transition, pressure_method: 'gap', branches: {
    low_volume: { pressure_volume: { params: [34, 160, 4.2], errors: [0.01, 1, 0.1], fixed: [false, false, false] } },
    high_volume: { pressure_volume: { params: [40, 100, 4.5], errors: [0.01, 1, 0.1], fixed: [false, false, false] } },
  } };
  assert.match(branchesText(pvOnly), /^# Low-volume branch \(P-V fit, 6 points\)\nV₀ = 34\.000000/);
  assert.match(branchesText(pvOnly), /\(between the neighbouring points\)/);
});

test('the points: tab-separated, only the columns the data have, the structure last', () => {
  assert.equal(pointsText([36, 40], [-10.1, -10.2], [5.5, 0], ['a.vasp', 'b.vasp']),
    '# V (Å³)\tE (eV)\tP (GPa)\tstructure\n36.000000\t-10.100000\t5.500000\ta.vasp\n40.000000\t-10.200000\t0.000000\tb.vasp');
  assert.equal(pointsText([36, 40], null, [5.5, 0]), '# V (Å³)\tP (GPa)\n36.000000\t5.500000\n40.000000\t0.000000');
  assert.equal(pointsText([], null, null), '');
});

test('Copy all: what was fitted, both fits, the reference, the branches, the points, blank lines between', () => {
  const text = allText({
    form: 'bm3', info: '10 points from bm3.dat', pv, ev,
    reference: { fit: { form: 'bm3', params: [40.1, 98, 4.6], errors: [0.1, 2, 0.3], fixed: [false, false, false] }, name: 'ref.dat', nPoints: 4 },
    transition, points: { volumes: [36, 40], energies: [-10.1, -10.2], pressures: [5.5, 0], labels: null },
  });
  const heads = text.split('\n').filter((l) => l.startsWith('# '));
  assert.deepEqual(heads, [
    '# EOS fit: Birch–Murnaghan (3rd order)', '# 10 points from bm3.dat',
    '# P-V fit: Birch–Murnaghan (3rd order), 10 points', '# E-V fit: Birch–Murnaghan (3rd order), 10 points',
    '# Reference P-V fit (ref.dat): Birch–Murnaghan (3rd order), 4 points',
    '# Low-volume branch (E-V fit, 6 points)', '# High-volume branch (E-V fit, 7 points)',
    '# V (Å³)\tE (eV)\tP (GPa)',
  ]);
  assert.match(text, /GPa\n\n# E-V fit/);
  assert.ok(text.endsWith('40.000000\t-10.200000\t0.000000\n'));
  // Without the optional parts only the fits remain.
  assert.equal(allText({ form: 'vinet', pv: null, ev: { ...ev, form: 'vinet' } }).split('\n\n').length, 2);
});
