// The View window's step angle as a value: what counts as a valid step, how
// a stored one is read back, and where the field's ↑/↓ keys move it. Pure
// (no DOM, no app state) so the rules are unit-tested in node
// (tools/unittest/axisstep.test.mjs); ui/AxisStepAngle.js is the UI.

export const AXIS_STEP_MIN_DEG = 0.1;
export const AXIS_STEP_MAX_DEG = 180;
export const AXIS_STEP_DEFAULT_DEG = 5;

// Kept to 0.001° so the field shows exactly the angle a click turns by.
const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Read a typed step angle: a plain decimal number of degrees (point or
 * comma, an optional trailing °) within [0.1, 180].
 * @param {unknown} raw text from the field, or a stored number
 * @returns {number|null} the angle, or null when it is not a valid step
 */
export function parseAxisStepDeg(raw) {
  let text = '';
  if (typeof raw === 'number') text = String(raw);
  else if (typeof raw === 'string') text = raw.trim().replace(/\s*°$/, '').replace(',', '.');
  if (!/^\+?(\d+\.?\d*|\.\d+)$/.test(text)) return null;
  const deg = round3(Number(text));
  return deg >= AXIS_STEP_MIN_DEG && deg <= AXIS_STEP_MAX_DEG ? deg : null;
}

/**
 * The stored preference as a usable step: anything invalid (hand-edited
 * storage, a value from an older range) falls back to the default.
 * @param {unknown} stored
 * @returns {number}
 */
export function storedAxisStepDeg(stored) {
  return parseAxisStepDeg(stored) ?? AXIS_STEP_DEFAULT_DEG;
}

/**
 * The step one ↑/↓ press in the field moves to: the next whole degree up or
 * down (the next multiple of 10 with Shift), so stepping from 0.1 or 2.5
 * lands on round values instead of carrying the fraction along. Clamped to
 * the valid range.
 * @param {number} from current step
 * @param {1|-1} direction ↑ = 1, ↓ = -1
 * @param {boolean} [coarse] Shift held: tens instead of ones
 * @returns {number}
 */
export function nudgeAxisStepDeg(from, direction, coarse = false) {
  const unit = coarse ? 10 : 1;
  const grid = from / unit;
  // A value already on the grid moves a whole unit; one between grid
  // points moves to the neighbouring point in that direction.
  const next = direction > 0 ? (Math.floor(grid + 1e-9) + 1) * unit : (Math.ceil(grid - 1e-9) - 1) * unit;
  return round3(Math.min(AXIS_STEP_MAX_DEG, Math.max(AXIS_STEP_MIN_DEG, next)));
}
