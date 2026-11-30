// Structural signals of a jump in an EOS series (docs/eos/eosStructureChecks.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spaceGroupChanges, cellShapeSteps } from '../../docs/eos/eosStructureChecks.js';

const g = (number, hm) => ({ number, hm });
const FM3M = g(225, 'F m -3 m');
const P4MMM = g(123, 'P 4/m m m');
const I4MMM = g(139, 'I 4/m m m');

test('a space-group change that holds at every tolerance is a change', () => {
  const groups = [[FM3M, FM3M, FM3M], [FM3M, FM3M, FM3M], [P4MMM, P4MMM, P4MMM], [P4MMM, P4MMM, P4MMM]];
  const r = spaceGroupChanges(groups);
  assert.deepEqual(r.changes, [{ between: [1, 2], from: FM3M, to: P4MMM }]);
  assert.deepEqual(r.sensitive, []);
});

test('a group that depends on the tolerance is reported, never counted as a change', () => {
  // Point 2 reads tetragonal at a tight tolerance and cubic at a loose one.
  const groups = [[FM3M, FM3M, FM3M], [FM3M, FM3M, FM3M], [I4MMM, I4MMM, FM3M], [FM3M, FM3M, FM3M]];
  const r = spaceGroupChanges(groups);
  assert.deepEqual(r.changes, []);
  assert.deepEqual(r.sensitive.map((s) => s.index), [2]);
});

test('a point moyo could not read is neither a change nor sensitive', () => {
  const r = spaceGroupChanges([[FM3M, FM3M, FM3M], [null, null, null], [P4MMM, P4MMM, P4MMM]]);
  assert.deepEqual(r, { changes: [], sensitive: [] });
});

const cubicSeries = (cOverA, gammas = null) => {
  const n = cOverA.length;
  const a = Array.from({ length: n }, (_, i) => 3.3 + 0.03 * i);
  return {
    a, b: a.slice(), c: a.map((x, i) => x * cOverA[i]),
    alpha: Array(n).fill(90), beta: Array(n).fill(90), gamma: gammas ?? Array(n).fill(90),
  };
};

test('a jump in c/a among smooth steps is flagged with its size', () => {
  const s = cubicSeries([1.0, 1.002, 1.004, 1.006, 1.18, 1.182, 1.184]);
  const steps = cellShapeSteps(s);
  assert.equal(steps.length, 1);
  assert.deepEqual(steps[0].between, [3, 4]);
  assert.equal(steps[0].key, 'c/a');
  assert.ok(Math.abs(steps[0].from - 1.006) < 1e-12 && Math.abs(steps[0].to - 1.18) < 1e-12);
  assert.ok(steps[0].ratio > 50);
});

test('an angle jump is flagged; a cell that does not change flags nothing', () => {
  const s = cubicSeries([1, 1, 1, 1, 1], [90, 90, 90, 95, 95]);
  const steps = cellShapeSteps(s);
  assert.deepEqual(steps.map((x) => [x.key, x.between]), [['gamma', [2, 3]]]);
  assert.deepEqual(cellShapeSteps(cubicSeries([1, 1, 1, 1, 1])), []);
});

test('noise below the floors is no step; fewer than four points are not checked', () => {
  assert.deepEqual(cellShapeSteps(cubicSeries([1, 1.0001, 1, 1.004, 1.0001])), []);
  assert.deepEqual(cellShapeSteps(cubicSeries([1, 1.2, 1.4])), []);
});
