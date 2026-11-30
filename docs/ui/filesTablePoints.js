// The Files table's rows as analysis "points" — one frame of one container
// each — shared by the windows that read numbers off a set of loaded
// structures: Lattice Analysis (cell parameters) and EOS Fitting (volume,
// energy, pressure). Two kinds of set:
//   - every frame of a trajectory (a row with 2+ frames);
//   - the CHECKED rows, each at one frame: the one its step box shows, or
//     its last (a relaxation's end point).
// Reads the table's DOM for the checkboxes, step boxes and names; the frames
// themselves stay in their containers (structureShip).

import { fileBrowser, structureShip } from '../state/store.js';

/** @typedef {{container: object, step: number, rowIndex: number, name: string}} TablePoint */

/** The selected row's container when it is a trajectory (2+ frames), else null. */
export function selectedTrajectoryContainer() {
  const container = structureShip.container[fileBrowser.selectedRowIndex];
  return container && container.structures.length > 1 ? container : null;
}

/** A Files-table row's shown name. */
export function rowName(row) {
  return row?.querySelector('.name-inner')?.textContent?.trim() || 'structure';
}

/** The checked Files-table rows as points, in table order, each at the
 *  frame its step box shows (clamped into the row's frames), or with
 *  frame 'last' at its last frame.
 *  @param {{frame?: 'shown' | 'last'}} [options]
 *  @returns {TablePoint[]} */
export function checkedStructurePoints({ frame = 'shown' } = {}) {
  const rows = document.querySelectorAll('#objectTable tbody tr');
  /** @type {TablePoint[]} */
  const points = [];
  rows.forEach((row, rowIndex) => {
    if (!row.querySelector('input[type="checkbox"]')?.checked) return;
    const container = structureShip.container[rowIndex];
    if (!container || !container.structures.length) return;
    const last = container.structures.length - 1;
    let step = last;
    if (frame !== 'last') {
      const typed = parseInt(row.querySelector('input[type="number"]')?.value, 10);
      step = Math.max(0, Math.min(last, (Number.isFinite(typed) ? typed : 1) - 1));
    }
    points.push({ container, step, rowIndex, name: rowName(row) });
  });
  return points;
}

/** Every frame of `container` as a point, in frame order.
 *  @returns {TablePoint[]} */
export function trajectoryPoints(container) {
  const rowIndex = structureShip.container.indexOf(container);
  const name = rowName(document.querySelectorAll('#objectTable tbody tr')[rowIndex]);
  return Array.from({ length: container.structures.length }, (_, step) => ({ container, step, rowIndex, name }));
}
