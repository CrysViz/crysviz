// View window step angle (docs/ui/axisStepValue.js): which typed or stored
// values are a valid ▲/▼ step, and where the field's ↑/↓ keys move it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AXIS_STEP_MIN_DEG, AXIS_STEP_MAX_DEG, AXIS_STEP_DEFAULT_DEG,
  parseAxisStepDeg, storedAxisStepDeg, nudgeAxisStepDeg,
} from '../../docs/ui/axisStepValue.js';

test('range and default', () => {
  assert.equal(AXIS_STEP_MIN_DEG, 0.1);
  assert.equal(AXIS_STEP_MAX_DEG, 180);
  assert.equal(AXIS_STEP_DEFAULT_DEG, 5);
});

test('plain, decimal, comma-decimal and degree-sign entries parse', () => {
  assert.equal(parseAxisStepDeg('15'), 15);
  assert.equal(parseAxisStepDeg('2.5'), 2.5);
  assert.equal(parseAxisStepDeg('2,5'), 2.5);
  assert.equal(parseAxisStepDeg('15°'), 15);
  assert.equal(parseAxisStepDeg(' 7.5 ° '), 7.5);
  assert.equal(parseAxisStepDeg('.5'), 0.5);
  assert.equal(parseAxisStepDeg('3.'), 3);
  assert.equal(parseAxisStepDeg('+4'), 4);
  assert.equal(parseAxisStepDeg(12), 12);
});

test('the range ends are inclusive', () => {
  assert.equal(parseAxisStepDeg('0.1'), 0.1);
  assert.equal(parseAxisStepDeg('180'), 180);
  assert.equal(parseAxisStepDeg('180.0004'), 180); // rounds to 0.001° first
});

test('out of range, signed, non-finite and junk entries are rejected', () => {
  for (const bad of ['0', '0.09', '181', '180.01', '-5', '-0', '1e3', '1e-7', 'Infinity', 'NaN',
    'abc', '12x', '1.2.3', '1,000.5', '', '   ', '°', '0x10']) {
    assert.equal(parseAxisStepDeg(bad), null, `"${bad}"`);
  }
  for (const bad of [0, 181, -5, NaN, Infinity, 1e-7]) {
    assert.equal(parseAxisStepDeg(bad), null, String(bad));
  }
});

test('kept to 0.001°', () => {
  assert.equal(parseAxisStepDeg('0.33333'), 0.333);
  assert.equal(parseAxisStepDeg('2.4996'), 2.5);
});

test('a stored step that is not usable falls back to the default', () => {
  assert.equal(storedAxisStepDeg(12.5), 12.5);
  assert.equal(storedAxisStepDeg('12.5'), 12.5);
  for (const garbage of [undefined, null, 0, -3, 500, NaN, 'abc', {}, [], true]) {
    assert.equal(storedAxisStepDeg(garbage), AXIS_STEP_DEFAULT_DEG, String(garbage));
  }
});

test('↑/↓ move to the next whole degree, Shift to the next multiple of 10', () => {
  assert.equal(nudgeAxisStepDeg(5, 1), 6);
  assert.equal(nudgeAxisStepDeg(5, -1), 4);
  assert.equal(nudgeAxisStepDeg(0.1, 1), 1);
  assert.equal(nudgeAxisStepDeg(2.5, 1), 3);
  assert.equal(nudgeAxisStepDeg(2.5, -1), 2);
  assert.equal(nudgeAxisStepDeg(7.5, 1, true), 10);
  assert.equal(nudgeAxisStepDeg(10, 1, true), 20);
  assert.equal(nudgeAxisStepDeg(15, -1, true), 10);
});

test('↑/↓ stay inside the range', () => {
  assert.equal(nudgeAxisStepDeg(1, -1), 0.1);
  assert.equal(nudgeAxisStepDeg(0.1, -1), 0.1);
  assert.equal(nudgeAxisStepDeg(5, -1, true), 0.1);
  assert.equal(nudgeAxisStepDeg(179.5, 1), 180);
  assert.equal(nudgeAxisStepDeg(180, 1), 180);
  assert.equal(nudgeAxisStepDeg(175, 1, true), 180);
});
