// View window ▸ the angle one ▲/▼ step-rotate click turns: one value for all
// six axes (x y z, a b c), stored as the 'axisStepDeg' panel pref and pushed
// to render/cameraAngleControl.js, whose click handlers read it per click.
//
// Edited in two places that always show the same value:
//   - the toolbar's step field (initAxisStepAngle), in the arrows' row under
//     Reset | Lock and shown whenever the arrows are: always in On mode,
//     with a long-press reveal in Long press mode (cameraAngleControl.js
//     keeps the reveal up while the field has focus), never in Off;
//   - the "Step" row under "Stepwise buttons" in the View window's ≡ menu
//     (axisStepMenuItem), reachable in every mode.
// Every input carries .axis-step-input; a change in one is written into the
// others, so neither place needs to know the other exists.

import { setAxisStepDeg } from '../render/index.js';
import { getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { AXIS_STEP_MIN_DEG, AXIS_STEP_MAX_DEG, parseAxisStepDeg, storedAxisStepDeg, nudgeAxisStepDeg } from './axisStepValue.js';

const STEP_TITLE = `Step angle of the ▲/▼ rotate buttons, all axes (${AXIS_STEP_MIN_DEG}–${AXIS_STEP_MAX_DEG}°). ↑/↓ step by whole degrees, Shift by 10°.`;

/** The step the arrows turn by now (the stored one, validated). */
export function getAxisStepDeg() {
  return storedAxisStepDeg(getPanelPref('axisStepDeg'));
}

/**
 * Store a (valid) step, hand it to the arrows and show it in every step
 * input except `source`, the one being typed in — rewriting that one would
 * move the caret mid-edit.
 * @param {number} deg
 * @param {HTMLInputElement|null} [source]
 */
function setAxisStepDegPref(deg, source = null) {
  setPanelPref('axisStepDeg', deg);
  setAxisStepDeg(deg);
  document.querySelectorAll('input.axis-step-input').forEach((el) => {
    if (el !== source) /** @type {HTMLInputElement} */ (el).value = String(deg);
  });
}

/**
 * A step-angle text box. A valid number takes effect while it is typed, so a
 * ▲/▼ click right after typing (no Enter) already turns by it; Enter or
 * leaving the box tidies the text. Anything invalid at that point goes back
 * to the step the box had when it was focused, not to a valid prefix typed
 * on the way ("200" passes through 20, which must not stick). Enter also
 * leaves the box, so a long-press reveal can time out and the app's
 * shortcuts work again. Escape undoes the whole edit the same way.
 * Text, not type=number: a number input reads "2,5" as empty in a
 * point-decimal locale and draws spinners the toolbar has no room for.
 * Typing here never reaches the app's shortcuts: KeyboardShortcuts.js
 * skips keys aimed at text inputs.
 * @param {string} id
 * @returns {HTMLInputElement}
 */
function createStepInput(id) {
  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.id = id;
  input.className = 'axis-step-input';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = String(getAxisStepDeg());
  input.setAttribute('aria-label', 'Step angle (degrees)');
  let atFocus = getAxisStepDeg();
  // Valid → that step; anything else → the step at focus, re-shown. The
  // committed value is the new starting point for the next Escape.
  const commit = () => {
    setAxisStepDegPref(parseAxisStepDeg(input.value) ?? atFocus);
    atFocus = getAxisStepDeg();
  };
  input.addEventListener('focus', () => { atFocus = getAxisStepDeg(); });
  input.addEventListener('input', () => {
    const deg = parseAxisStepDeg(input.value);
    if (deg !== null) setAxisStepDegPref(deg, input);
  });
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      commit();
      input.blur();
    } else if (e.key === 'Escape') {
      // This Escape belongs to the field: keep it from the document-level
      // Escape handlers (closing an expanded side-dock item, ...). The ≡
      // menu's own capture-phase handler still closes the menu first.
      e.preventDefault();
      e.stopPropagation();
      setAxisStepDegPref(atFocus);
      input.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const from = parseAxisStepDeg(input.value) ?? getAxisStepDeg();
      setAxisStepDegPref(nudgeAxisStepDeg(from, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey));
    }
  });
  return input;
}

/**
 * Hand the stored step to the arrows and build the toolbar's step field into
 * the Reset | Lock stack, which anchors it (styles.css places it under the
 * pair, in the arrows' row). Where and when it shows is pure CSS, keyed on
 * the classes cameraAngleControl.js puts on #cameraTools. Call once, after
 * setupCameraButtons built that stack.
 */
export function initAxisStepAngle() {
  setAxisStepDeg(getAxisStepDeg());
  const panel = document.getElementById('cameraPanel');
  if (!panel || panel.querySelector('.axis-step-field')) return;
  // A <label> around the box, so a tap anywhere on the field (the caption,
  // the °, the padding) lands in the box: the box alone is a small target.
  const field = document.createElement('label');
  field.className = 'axis-step-field';
  field.title = STEP_TITLE;
  const caption = document.createElement('span');
  caption.className = 'axis-step-caption';
  caption.textContent = 'step';
  const value = document.createElement('span');
  value.className = 'axis-step-value';
  const unit = document.createElement('span');
  unit.className = 'axis-step-unit';
  unit.textContent = '°';
  unit.setAttribute('aria-hidden', 'true');
  value.append(createStepInput('axisStepInput'), unit);
  field.append(caption, value);
  (panel.querySelector('.camera-reset-stack') || panel).appendChild(field);
}

/** The ≡ menu row: "Step [ 5 ]°", for the View window's "Stepwise buttons"
 *  section (ui/panels/defaultPanels.js). Built fresh each time the menu opens.
 *  @returns {{element: HTMLElement}} */
export function axisStepMenuItem() {
  const row = document.createElement('div');
  row.className = 'cv-panel-menu-row axis-step-menu-row';
  row.title = STEP_TITLE;
  const label = document.createElement('label');
  label.htmlFor = 'axisStepMenuInput';
  label.textContent = 'Step';
  const unit = document.createElement('span');
  unit.textContent = '°';
  unit.setAttribute('aria-hidden', 'true');
  row.append(label, createStepInput('axisStepMenuInput'), unit);
  return { element: row };
}
