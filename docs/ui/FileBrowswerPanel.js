import {app, general, structureShip, fileBrowser} from '../state/store.js';
import { isDiskFrameStore } from '../io/diskFrameStore.js';
import { filesTableBody, filesTableRows } from './filesTable.js';
import { keepStatus, keptRowsRemoved } from '../state/keepState.js';
import {updateVisualization, clearStructureView} from '../core/crystal-viewer.js';
import { refreshActivePanels, refreshPanelAvailability, rebuildPanel, getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { swallowClickAfterDrag } from './panels/PanelWindow.js';
import {createBondLengthControls} from './BondLengthPanel.js';
import {updateSpins} from '../render/index.js';
import {updateForces} from '../render/index.js';
import { ensureArrowRanges } from './ArrowRange.js';
import {fieldBrowser} from './FieldPanel.js';
import { setActiveField, updateField, deleteField, disposeOverlayMeshes, atomLabelTexts} from '../render/index.js';
import {updateLatticeComparisonPanel, removeLatticeComparisonPopup} from './LatticeComparisonPanel.js';
import { syncPlanesForSelectedStructure } from './PlanesPanel.js';
import {Atom, Structure, StructureContainer, TrajectoryContainer, FrameAverage, compositionMismatch, LARGE_DISPLACEMENT} from '../model/index.js';
import { refreshBackendTheme } from './BackendPanel/BackendTheme.js';
import { recenterCamera, captureCameraSnapshot, applyCameraSnapshot, fitCameraToCurrentStructure } from './WindowAndSceneControls.js';
import { notifyActiveStructureChange } from '../state/structures.js';
import { count as traceCount } from '../debug/debugTrace.js';
import { generateID, releaseIDs } from '../utils/index.js';
import { snapshotFeatureToggles, applyFeatureToggles, applyDefaultFeatureToggles } from './FeatureLockModule.js';
import { captureContainerSizes, applyContainerSizes } from './SizePrefs.js';
import { captureSelectionSnapshot, restoreSelectionSnapshot, highlightAtomsIn3D } from './SelectAndHighlightModule.js';
import { promptAverageMoves } from './AverageMovesModal.js';

const rowObjects = new WeakMap();

export function getRowObject(row) {
  return rowObjects.get(row) || null;
}

export function showError(message) {
  errorPanel.textContent = message;
  errorPanel.hidden = false;
  setTimeout(() => { errorPanel.hidden = true; }, 2000);
}

export function countChecked() {
  return [...(filesTableBody()?.querySelectorAll('input[type="checkbox"]') ?? [])]
    .filter((cb) => /** @type {HTMLInputElement} */ (cb).checked).length;
}

/** Selection changed. The ≡ selection menu is always openable and each of
 *  its items derives its own enabled state from the live selection when the
 *  menu is built, so there's nothing to toggle on the button itself. Kept as
 *  a stable hook for the many callers that fire on selection changes. */
export function updateCombineButtonState() {}

/** Check or uncheck every row, then re-derive the dependent UI (overlay /
 *  comparison) from the new selection. */
function setAllRowsChecked(checked) {
  (filesTableBody()?.querySelectorAll('input[type="checkbox"]') ?? [])
    .forEach((cb) => { /** @type {HTMLInputElement} */ (cb).checked = checked; });
  updateCombineButtonState();
  syncOverlayFromCheckboxes();
}

/** Default names of the rows the ≡ menu creates. */
const COMBINE_DEFAULT_NAME = 'Combined Trajectory';
const AVERAGE_DEFAULT_NAME = 'Average Structure';

/** Small centered modal asking for a name; calls onConfirm(name) if
 *  confirmed, else onCancel(). `prompt` labels the field, `defaultName`
 *  fills it and `confirmLabel` names the confirm button. */
export function openNamePopup({ prompt, defaultName, confirmLabel, onCancel = () => {} }, onConfirm) {
  const overlay = document.createElement('div');
  overlay.className = 'combine-name-popup-overlay';

  const popup = document.createElement('div');
  popup.className = 'cv-fb-popup cv-fb-popup--modal';

  const label = document.createElement('div');
  label.textContent = prompt;
  label.className = 'cv-fb-popup-label';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'combine-name-input cv-fb-popup-input';
  input.value = defaultName;

  const buttonRow = document.createElement('div');
  buttonRow.className = 'cv-fb-popup-btn-row';

  const confirmButton = document.createElement('button');
  confirmButton.textContent = confirmLabel;
  confirmButton.className = 'cv-fb-popup-btn';

  const cancelButton = document.createElement('button');
  cancelButton.textContent = 'Cancel';
  cancelButton.className = 'cv-fb-popup-btn';

  buttonRow.appendChild(cancelButton);
  buttonRow.appendChild(confirmButton);
  popup.appendChild(label);
  popup.appendChild(input);
  popup.appendChild(buttonRow);
  overlay.appendChild(popup);
  document.body.appendChild(overlay);

  input.focus();
  input.select();

  const close = () => overlay.remove();
  const cancel = () => { close(); onCancel(); };
  cancelButton.onclick = cancel;
  overlay.addEventListener('click', (e) => { if (e.target === overlay) cancel(); });
  const confirm = () => { onConfirm(input.value); close(); };
  confirmButton.onclick = confirm;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirm();
    if (e.key === 'Escape') cancel();
  });
}

/** The checked rows, in table order, and their containers — what the ≡
 *  menu's Make Trajectory and Average Structure act on. */
function checkedRowsAndContainers() {
  const tbody = filesTableBody();
  const rows = tbody ? Array.from(tbody.querySelectorAll('tr')) : [];
  const checkedRows = rows.filter((r) => r.querySelector('input[type="checkbox"]')?.checked);
  const containers = checkedRows.map((r) => structureShip.container[rows.indexOf(r)]).filter(Boolean);
  return { tbody, checkedRows, containers };
}

/** Append `container` as a new row after the existing rows (the sources are
 *  kept), uncheck the source rows, re-sync the UI derived from the checked
 *  rows (overlay / comparison) and select the new row. */
function appendResultRow(tbody, checkedRows, name, container) {
  const newRow = createRow({ name, traj: container.frameCount, step: 1 });
  tbody.appendChild(newRow);
  structureShip.len += 1;
  structureShip.container.push(container);

  checkedRows.forEach((r) => {
    const cb = r.querySelector('input[type="checkbox"]');
    if (cb) cb.checked = false;
  });
  updateCombineButtonState();
  syncOverlayFromCheckboxes();

  selectRow(newRow);
}

/** Classic Comparison mode expects exactly one checked row; acting on 3+
 *  rows while it's on would also trip its own "only one" error. Overlay mode
 *  has no such limit, so this only guards Comparison. True (and says why)
 *  when the action must not run. */
function blockedByComparison(hint) {
  if (countChecked() > 2 && general.compareModeOn) {
    showError(`Comparison only supports one structure — turn off Comparison, or ${hint}.`);
    return true;
  }
  return false;
}

/**
 * Concatenate every checked row's frames (in table order) into one new
 * store-backed trajectory row, appended after the existing rows (originals
 * are kept). Frames may differ in composition between the sources — the
 * per-frame store supports that.
 */
async function combineCheckedRows(name) {
  const { tbody, checkedRows, containers } = checkedRowsAndContainers();
  if (checkedRows.length < 2) return;

  const combinedStructures = [];
  for (const container of containers) {
    // framesSlice materialises store-backed trajectories (and may resolve
    // asynchronously when frames come from disk). The combined trajectory is
    // rebuilt from these frames below, so no cloning is needed — and unlike
    // the old cloneStructure (which shared Atom objects between copies!),
    // frames of the combined row are fully independent of their sources.
    const frames = await Promise.resolve(container.framesSlice());
    combinedStructures.push(...frames);
  }
  if (!combinedStructures.length) return;

  const combinedName = (name && name.trim()) ? name.trim() : COMBINE_DEFAULT_NAME;
  appendResultRow(tbody, checkedRows, combinedName,
    TrajectoryContainer.fromStructures(combinedName, combinedStructures));
}

/** Prompt for a name and combine the checked rows into one trajectory. */
function makeTrajectoryFromChecked() {
  if (countChecked() < 2) return; // guarded by the menu item's disabled state anyway
  if (blockedByComparison('check only two rows to combine')) return;
  openNamePopup({
    prompt: 'Name for the combined trajectory:',
    defaultName: COMBINE_DEFAULT_NAME,
    confirmLabel: 'Combine',
  }, (name) => combineCheckedRows(name));
}

/** Frame `i`'s per-atom elements when they are known without waiting, else
 *  undefined (a frame source that reads from disk; averageCheckedRows then
 *  checks it when it reads the frame). */
function frameElementsNow(container, i) {
  const store = container.store;
  if (store && typeof store.getFramePhysics === 'function') {
    const ph = store.getFramePhysics(i);
    return ph && typeof ph.then !== 'function' ? ph.elements : undefined;
  }
  return container.structures[i]?.elements;
}

/**
 * Whether the checked rows can be averaged: every frame of every checked row
 * is pooled, so a single trajectory row is enough; it takes two frames or
 * more, all with the same atoms in the same order (atoms are matched by
 * index). Cheap: frames of one file share their elements array.
 * @returns {{ frames: number, reason: string | null }} reason: why not, or null
 */
function averageAvailability(containers) {
  let frames = 0;
  let ref = null;
  for (const container of containers) {
    for (let i = 0; i < container.frameCount; i++) {
      const elements = frameElementsNow(container, i);
      if (!elements) continue;
      if (!ref) ref = elements;
      const why = compositionMismatch(ref, elements);
      if (why) return { frames, reason: why };
    }
    frames += container.frameCount;
  }
  if (frames < 2) {
    return { frames, reason: 'Check a trajectory, or two or more structures with the same atoms, to average them.' };
  }
  return { frames, reason: null };
}

/** A new Structure from a FrameAverage result: the mean positions and cell,
 *  with the first frame's site occupancies. No forces, spins, energy or
 *  stress — their mean is not the averaged structure's own. */
function averagedStructure(mean) {
  const atoms = mean.elements.map((element, i) => new Atom({
    element,
    position: mean.positions[i],
    uuid: generateID([element]),
    species: mean.species?.[i] ?? null,
  }));
  return new Structure({
    elements: mean.elements,
    uniqueElements: [...new Set(mean.elements)],
    lattice: mean.lattice,
    atoms,
    periodic: { hash: 'None', wrapped: {} },
    volumetricFields: null,
  });
}

/**
 * One pass over every frame of every checked row (in table order): the mean
 * (fractional positions and cell, each position taken at its nearest
 * periodic image of the first frame's, so an atom crossing a cell face is
 * averaged about its site) and each atom's largest move, tagged with the row
 * and step it happens in (model/averageFrames.js). Null, after saying why,
 * when the frames cannot be averaged.
 */
async function averageOfChecked() {
  const { tbody, checkedRows, containers } = checkedRowsAndContainers();
  const average = new FrameAverage();
  for (const container of containers) {
    // Plain per-frame elements, cell and positions (an atom the user moved
    // in a frame included) without building a Structure per frame; one row
    // at a time, so the peak is one row's frames, not all of them.
    const frames = await Promise.resolve(container.framePhysicsList());
    for (let step = 0; step < frames.length; step++) {
      const error = average.add(frames[step], { container, step });
      if (error) {
        showError(error);
        return null;
      }
    }
  }
  const mean = average.result();
  if (!mean || mean.frameCount < 2) {
    // The menu item is greyed out for this; frames that could not be read
    // when the menu opened end up here.
    showError('Average Structure needs two frames or more: check a trajectory, or two or more structures.');
    return null;
  }
  return { tbody, checkedRows, mean };
}

/** How many atoms the large-move warning names; the rest are counted. */
const MOVES_LISTED = 20;

/** "traj.xyz, frame 3" — a move's row (by its name now) and frame. */
function describeMoveFrame(where) {
  const container = where?.container;
  if (!container) return '';
  return container.frameCount > 1 ? `${container.fileName}, frame ${where.step + 1}` : container.fileName;
}

/**
 * Some atoms move more than LARGE_DISPLACEMENT of a cell axis between frames:
 * list them (ui/AverageMovesModal.js) and let the user look at each — its row
 * shown at the frame where it is farthest, the atom glowing as a click on its
 * row in the Structure window makes it glow. Closing the warning puts back
 * the row, steps and camera that were shown before.
 * @param {any} mean a FrameAverage result
 * @param {string[]} names the atoms' names, as the Structure window gives them
 * @returns {Promise<boolean>} true: average anyway
 */
function confirmLargeMoves(mean, names) {
  const rowAt = (i) => filesTableRows()[i];
  const stepBox = (row) => /** @type {HTMLInputElement | null} */ (row?.querySelector('input[type="number"]'));
  /** What to put back: the row shown, the camera, and every row's step box touched. */
  let before = null;
  const show = (index) => {
    const move = mean.moves[index];
    const rowIndex = structureShip.container.indexOf(move.where?.container);
    if (rowIndex < 0) return;
    if (!before) {
      before = { rowIndex: fileBrowser.selectedRowIndex, camera: captureCameraSnapshot(), steps: new Map() };
      const shown = rowAt(before.rowIndex);
      if (shown) before.steps.set(shown, stepBox(shown)?.value);
    }
    const row = rowAt(rowIndex);
    if (row && !before.steps.has(row)) before.steps.set(row, stepBox(row)?.value);
    selectStructure(rowIndex, move.where.step);
    recenterCamera();
    refreshActivePanels();
    highlightAtomsIn3D([move.atom]);
  };
  const restore = () => {
    if (!before) return;
    const { rowIndex, camera, steps } = before;
    before = null;
    for (const [row, value] of steps) {
      const box = stepBox(row);
      if (box && value != null) box.value = value;
    }
    const shown = rowAt(rowIndex);
    if (shown) selectStructure(rowIndex, (parseInt(stepBox(shown)?.value ?? '1', 10) || 1) - 1);
    if (camera) applyCameraSnapshot(camera);
    refreshActivePanels();
  };
  const items = mean.moves.map((move) => ({
    name: names[move.atom] ?? `atom ${move.atom + 1}`,
    distance: move.distance,
    fraction: move.fraction,
    axis: move.axis,
    where: describeMoveFrame(move.where),
  }));
  return promptAverageMoves({
    frameCount: mean.frameCount, threshold: LARGE_DISPLACEMENT, items, listed: MOVES_LISTED,
    onShow: show, onClose: restore,
  });
}

/**
 * ≡ ▸ Average Structure: average every frame of every checked row into one
 * new single-structure row, appended after the existing rows (originals are
 * kept). Atoms that move far between frames are shown first and the user
 * decides (confirmLargeMoves); then the name prompt, as for Make Trajectory.
 */
async function averageStructureFromChecked() {
  if (blockedByComparison('check at most two rows to average')) return;
  const computed = await averageOfChecked();
  if (!computed) return;
  const { tbody, checkedRows, mean } = computed;
  const structure = averagedStructure(mean);
  const discard = () => releaseIDs(structure.atoms);
  if (mean.moves.length && !(await confirmLargeMoves(mean, atomLabelTexts(structure)))) {
    discard();
    return;
  }
  openNamePopup({
    prompt: `Name for the average of ${mean.frameCount} frames:`,
    defaultName: AVERAGE_DEFAULT_NAME,
    confirmLabel: 'Average',
    onCancel: discard,
  }, (name) => {
    const averageName = (name && name.trim()) ? name.trim() : AVERAGE_DEFAULT_NAME;
    appendResultRow(tbody, checkedRows, averageName,
      new StructureContainer({ fileName: averageName, structures: [structure] }));
  });
}

/** The currently open ≡ selection dropdown's close fn, or null. Lets a second
 *  click on the ≡ button toggle the menu shut instead of stacking a new one. */
let closeSelectionMenu = null;

/** Build and show the ≡ selection dropdown anchored under `btn`. Same chrome
 *  as the window ≡ menu (panelWindow.css .cv-panel-menu*): portaled to
 *  <body> (position:fixed) so #ui's scroll container can't clip it, closed on
 *  outside click or Escape. Rebuilt on every open so item enable-state and
 *  the checked count are always live. */
function openSelectionMenu(btn) {
  const VIEWPORT_MARGIN = 8;
  const checked = countChecked();
  const menu = document.createElement('div');
  menu.className = 'cv-panel-menu';

  const close = () => {
    menu.remove();
    closeSelectionMenu = null;
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
  };
  closeSelectionMenu = close;
  const onOutside = (ev) => {
    const t = /** @type {Node} */ (ev.target);
    if (menu.contains(t) || btn.contains(t)) return;
    close();
  };
  const onKey = (ev) => { if (ev.key === 'Escape') close(); };

  const addItem = (label, disabled, onSelect, title = '') => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'cv-panel-menu-item';
    item.textContent = label;
    item.disabled = disabled;
    if (title) item.title = title;
    if (!disabled) {
      item.addEventListener('click', () => { close(); onSelect(); });
    }
    menu.appendChild(item);
  };
  const addSep = () => {
    const sep = document.createElement('div');
    sep.className = 'cv-panel-menu-sep';
    menu.appendChild(sep);
  };

  addItem('Deselect', checked === 0, () => setAllRowsChecked(false));
  addItem('Select all', false, () => setAllRowsChecked(true));
  addSep();
  addItem('Make Trajectory', checked < 2, makeTrajectoryFromChecked);
  // Greyed out with the reason as its tooltip: fewer than two frames, or
  // frames whose atoms differ (count or species order).
  const average = averageAvailability(checkedRowsAndContainers().containers);
  addItem('Average Structure', average.reason !== null, averageStructureFromChecked,
    average.reason ?? `Mean atom positions and cell over the ${average.frames} frames of the checked rows`);

  document.body.appendChild(menu);
  // Anchor under the ≡ button, kept inside the viewport (measure after append).
  const r = btn.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  menu.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(r.left, window.innerWidth - mw - VIEWPORT_MARGIN))}px`;
  menu.style.top = r.bottom + 4 + mh > window.innerHeight - VIEWPORT_MARGIN
    ? `${Math.max(VIEWPORT_MARGIN, r.top - 4 - mh)}px`
    : `${r.bottom + 4}px`;

  // Capture-phase so a click some panel handler swallows still closes the
  // menu; registered after this click finished bubbling.
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
}

/** Wire the static ≡ selection button (index.html) once at startup. */
export function initCombineTrajectoriesButton() {
  const btn = document.getElementById('combineTrajectoriesButton');
  if (!btn) return;
  btn.addEventListener('click', () => {
    // A second click on the ≡ button toggles the open menu shut. (The
    // outside-click handler ignores the button itself, so without this the
    // click would just stack a fresh menu on top.)
    if (closeSelectionMenu) closeSelectionMenu();
    else openSelectionMenu(btn);
  });
}

/** copy_<n>_<source>, n one past the highest copy of that source in the table. */
function nextCopyName(sourceName) {
  const suffix = `_${sourceName}`;
  let n = 0;
  for (const el of filesTableBody()?.querySelectorAll('tr .name-inner') ?? []) {
    const name = el.textContent ?? '';
    if (!name.startsWith('copy_') || !name.endsWith(suffix)) continue;
    const index = name.slice('copy_'.length, name.length - suffix.length);
    if (/^\d+$/.test(index)) n = Math.max(n, parseInt(index, 10));
  }
  return `copy_${n + 1}_${sourceName}`;
}

/** Insert a row holding copies of `structures` right after `row`, and select
 *  it. `step` is the frame the new row opens on. */
function insertCopyRow(row, structures, step = 1) {
  const rowIndex = Array.from(row.parentElement.children).indexOf(row);
  const name = nextCopyName(getRowObject(row)?.name ?? '');
  const newRow = createRow({ name, traj: structures.length, step: Math.min(step, structures.length) });
  row.insertAdjacentElement('afterend', newRow);
  structureShip.len += 1;
  // Multi-frame copies become store-backed trajectories (fromStructures packs
  // each frame's physics and keeps user styling as sparse records); a
  // single-frame copy stays an eager Structure — those get edited heavily.
  const container = structures.length > 1
    ? TrajectoryContainer.fromStructures(name, structures)
    : new StructureContainer({ fileName: name, structures });
  structureShip.container.splice(rowIndex + 1, 0, container);
  // The copy sits right after its source, not necessarily last in the table —
  // selectLastAddedRow() would pick whatever row is currently last instead.
  selectRow(newRow);
  return newRow;
}

/** Rename a row: the label, its row object and the container's fileName,
 *  which is what derived rows (relax_/md_/eos_/sym_/copy_) are named after. */
export function renameRow(row, name) {
  const trimmed = String(name ?? '').trim();
  const obj = getRowObject(row);
  if (!trimmed || !obj || trimmed === obj.name) return;
  const rowIndex = Array.from(row.parentElement.children).indexOf(row);
  const container = structureShip.container[rowIndex];
  if (container) container.fileName = trimmed;
  obj.name = trimmed;
  row.querySelector('.name-inner').textContent = trimmed;
  row.querySelector('.name-scroll').textContent = trimmed;
  for (const fn of rowRenameListeners) {
    try { fn(row, trimmed); } catch (err) { console.warn('row rename listener failed', err); }
  }
}

const rowRenameListeners = new Set();
/** Run fn(row, name) after a row of the Files table is renamed (panels that
 *  show row names re-label). */
export function onRowRename(fn) {
  rowRenameListeners.add(fn);
  return () => rowRenameListeners.delete(fn);
}

/** Inline rename: swap the name label for a text input until Enter/blur
 *  (commit) or Escape (cancel). */
function startRename(row) {
  const cell = row.querySelector('.name-cell');
  if (!cell || cell.classList.contains('is-editing')) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'cv-fb-rename';
  input.value = getRowObject(row)?.name ?? '';
  cell.classList.add('is-editing');
  cell.appendChild(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    if (commit) renameRow(row, input.value);
    input.remove();
    cell.classList.remove('is-editing');
  };
  input.addEventListener('keydown', (e) => {
    // Neither key may reach the app's shortcuts while a name is being typed.
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

// Function to create a new row in the table
export function createRow(obj) {
  const row = document.createElement("tr");
  row.classList.add("ftr");
  row.innerHTML = `
    <td class="ftd"><input type="checkbox"></td>
    <td class="ftd">
      <div class="name-cell">
        <span class="name-inner"></span>
        <span class="name-scroll"></span>
      </div>
    </td>
    <td class="ftd"></td>
    <td class="ftd"><input type="number" min="1" /></td>
    <td class="ftd icon copy">⧉</td>
    <td class="ftd icon delete">×</td>
  `;

  row.querySelector('.name-inner').textContent = String(obj.name ?? '');
  row.querySelector('.name-scroll').textContent = String(obj.name ?? '');
  const nameCell = row.querySelector('.name-cell');
  nameCell.title = 'Double-click to rename';
  nameCell.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    startRename(row);
  });
  const trajectoryCell = row.querySelector('td:nth-child(3)');
  trajectoryCell.textContent = String(obj.traj ?? '');
  const initialStepInput = row.querySelector('input[type="number"]');
  initialStepInput.max = String(obj.traj ?? '');
  initialStepInput.value = String(obj.step ?? '');

  // Plain multi-select checkbox: feeds both "combine into one trajectory"
  // (any number checked) and the Structure Overlay module — every checked row
  // becomes one overlay entry while general.compareModeOn is on (see
  // syncOverlayFromCheckboxes).
  const checkbox = row.querySelector('input[type="checkbox"]');
  checkbox.addEventListener("change", () => {
    updateCombineButtonState();
    syncOverlayFromCheckboxes();
  });

  // Step input handler (validation and updates)
  const stepInput = row.querySelector('input[type="number"]');
  stepInput.addEventListener("input", () => {
    const val = parseInt(stepInput.value, 10);
    const strucIndex = fileBrowser.selectedRow ? parseInt(fileBrowser.selectedRow.dataset.index, 10) : 0;
    if (val < 1 || val > obj.traj) {
      stepInput.setCustomValidity(`Step must be between 1 and ${obj.traj}`);
    } else {
      stepInput.setCustomValidity("");
      applyRowStepChange(strucIndex);
    }
  });

  // Row click handler (to select the row)
  row.addEventListener("click", (e) => {
    const t = /** @type {any} */ (e.target);
    if (t.tagName === "INPUT" || t.classList.contains("icon") || t.tagName === "IMG") return;

    if (fileBrowser.selectedRow) fileBrowser.selectedRow.classList.remove("selected");
    row.classList.add("selected");
    fileBrowser.selectedRow = row;

    const rowIndex = Array.from(row.parentElement.children).indexOf(row);
    row.dataset.index = String(rowIndex);
    fileBrowser.selectedRowIndex = rowIndex;
    updateStructureFromRowAndStep(rowIndex);

    recenterCamera(); // keep the user's rotation/zoom; only re-center on the new structure
    refreshActivePanels();
  });

  // Drag the row up or down to reorder the list (see onRowPointerDown).
  row.addEventListener('pointerdown', (e) => onRowPointerDown(row, e));


// Duplicate (copy) logic
row.querySelector(".copy").addEventListener("click", (e) => {
  const updatedObj = getRowObject(row);
  // Check if Command (Mac) or Ctrl (Windows/Linux) is pressed
  const isCommandClick = e.metaKey || e.ctrlKey;

  if (isCommandClick) {
    e.stopPropagation();
    e.preventDefault();

    // Copy current step, no popup. framesSlice materialises the frame for a
    // store-backed trajectory and may resolve asynchronously.
    const rowIndex = Array.from(row.parentElement.children).indexOf(row);
    const container = structureShip.container[rowIndex];
    const currentStep = parseInt(row.querySelector('input[type="number"]').value, 10) - 1;
    Promise.resolve(container.framesSlice(currentStep, currentStep + 1)).then((frames) => {
      if (frames.length) insertCopyRow(row, frames);
    });
    return;
  }

  // If not a Command+Click, show the popup
  e.stopPropagation();

  // Create a popup container with your custom styling
  const popup = document.createElement("div");
  popup.className = "cv-fb-popup cv-fb-popup--anchored";

  // Create a dropdown for copy options
  const select = document.createElement("select");
  select.className = "cv-fb-copy-select";
  select.innerHTML = `
    <option value="current">Copy Current Step</option>
    <option value="all">Copy All Steps</option>
    <option value="range">Copy Range of Steps</option>
  `;

  // Create a container for range inputs (hidden by default)
  const rangeContainer = document.createElement("div");
  rangeContainer.className = "cv-fb-copy-range";

  const startStepContainer = document.createElement("div");
  startStepContainer.className = "cv-fb-copy-step-row";

  const startStepLabel = document.createElement("label");
  startStepLabel.textContent = "Start Step:";
  startStepLabel.className = "cv-fb-copy-step-label";

  const startStepInput = document.createElement("input");
  startStepInput.type = "number";
  startStepInput.id = "startStep";
  startStepInput.min = "1";
  startStepInput.max = updatedObj.traj;
  startStepInput.value = "1";
  startStepInput.className = "cv-fb-copy-step-input";

  startStepContainer.appendChild(startStepLabel);
  startStepContainer.appendChild(startStepInput);

  const endStepContainer = document.createElement("div");
  endStepContainer.className = "cv-fb-copy-step-row";

  const endStepLabel = document.createElement("label");
  endStepLabel.textContent = "End Step:";
  endStepLabel.className = "cv-fb-copy-step-label";

  const endStepInput = document.createElement("input");
  endStepInput.type = "number";
  endStepInput.id = "endStep";
  endStepInput.min = "1";
  endStepInput.max = updatedObj.traj;
  endStepInput.value = updatedObj.traj;
  endStepInput.className = "cv-fb-copy-step-input";

  endStepContainer.appendChild(endStepLabel);
  endStepContainer.appendChild(endStepInput);

  rangeContainer.appendChild(startStepContainer);
  rangeContainer.appendChild(endStepContainer);

  // Create buttons for confirmation and cancellation
  const confirmButton = document.createElement("button");
  confirmButton.textContent = "Copy";
  confirmButton.className = "cv-fb-popup-btn cv-fb-popup-btn--compact";

  const cancelButton = document.createElement("button");
  cancelButton.textContent = "Cancel";
  cancelButton.className = "cv-fb-popup-btn cv-fb-popup-btn--compact";

  // Append all elements to the popup
  popup.appendChild(select);
  popup.appendChild(rangeContainer);
  popup.appendChild(confirmButton);
  popup.appendChild(cancelButton);

  // Position the popup near the copy button, then clamp it into the viewport.
  // Docked right/bottom (or the mobile sheet) puts the button near an edge, so
  // anchoring naively at its left/bottom would spill the popup off-screen; must
  // measure it in the DOM first, hence append before positioning.
  const rect = e.target.getBoundingClientRect();
  document.body.appendChild(popup);
  const pr = popup.getBoundingClientRect();
  const margin = 8;
  let left = rect.left;
  if (left + pr.width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - pr.width - margin);
  }
  let top = rect.bottom;
  if (top + pr.height > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - pr.height); // flip above the button
  }
  popup.style.left = `${left + window.scrollX}px`;
  popup.style.top = `${top + window.scrollY}px`;

  // Toggle range inputs based on selection
  select.addEventListener("change", () => {
    rangeContainer.classList.toggle("is-visible", select.value === "range");
  });

  // Function to close the popup
  const closePopup = () => {
    if (popup && popup.parentNode) {
      popup.remove();
    }
    document.removeEventListener("click", handleOutsideClick);
  };

  // Handle clicks outside the popup
  const handleOutsideClick = (event) => {
    if (!popup.contains(event.target)) {
      closePopup();
    }
  };

  // Add event listener to close popup when clicking outside
  setTimeout(() => {
    document.addEventListener("click", handleOutsideClick);
  }, 0);

  // Handle confirmation
  confirmButton.onclick = async () => {
    const option = select.value;
    const rowIndex = Array.from(row.parentElement.children).indexOf(row);
    const container = structureShip.container[rowIndex];
    const stepInput = row.querySelector('input[type="number"]');
    const currentStep = parseInt(stepInput.value, 10);
    // framesSlice materialises store-backed trajectories (possibly
    // asynchronously); copies are explicit requests for independent frames.
    let frames;
    if (option === 'all') {
      frames = await Promise.resolve(container.framesSlice());
    } else if (option === 'range') {
      const startStep = parseInt(startStepInput.value, 10) - 1;
      const endStep = parseInt(endStepInput.value, 10) - 1;
      frames = await Promise.resolve(container.framesSlice(startStep, endStep + 1));
    } else {
      frames = await Promise.resolve(container.framesSlice(currentStep - 1, currentStep));
    }
    closePopup();
    // "All" reopens on the source's current frame; the others start at 1.
    insertCopyRow(row, frames, option === 'all' ? currentStep : 1);
  };

  // Handle cancellation
  cancelButton.onclick = () => {
    closePopup();
  };
});




  // Delete logic
  row.querySelector(".delete").addEventListener("click", (e) => {
    e.stopPropagation();
    const rowIndex = Array.from(row.parentElement.children).indexOf(row);
    structureShip.len = structureShip.len - 1;
    const [removed] = structureShip.container.splice(rowIndex, 1);
    releaseContainerIDs(removed);
    releaseContainerFrames(removed);
    row.remove();
    selectLastAddedRow();
    // Rebuild the open panels for the new selection, as a row click does: the
    // Trajectory panel's transport handlers close over the shown container, so
    // left alone they kept driving (and kept alive) the deleted trajectory.
    refreshActivePanels();
    // The removed row may have been checked — re-derive combine/comparison state.
    updateCombineButtonState();
    syncOverlayFromCheckboxes();
    // Kept structures (ui/KeepStructures.js): the list without this row is
    // written now, not a few seconds later.
    keptRowsRemoved();
  });

  rowObjects.set(row, obj);
  return row;
}

/** Give a deleted row's registered atom and bond ids back to the global
 *  usedIDs registry, which otherwise keeps every id ever minted. A store-backed
 *  trajectory's frames are mostly unmaterialized holes; its live frame's atoms
 *  carry unregistered ids (a no-op here) but its bonds are registered. */
function releaseContainerIDs(container) {
  if (!container) return;
  const structures = [...(container.structures || [])];
  if (container._live) structures.push(container._live);
  for (const s of structures) {
    if (!s) continue;
    releaseIDs(s.atoms);
    releaseIDs(s.bonds);
  }
}

/** A deleted row's frames file on disk (io/diskFrameStore.js): closed, and
 *  removed — unless structures are being kept (ui/KeepStructures.js), which
 *  removes it once its list no longer names it. */
function releaseContainerFrames(container) {
  const store = container?.store;
  if (!isDiskFrameStore(store)) return;
  const keeping = keepStatus.enabled && keepStatus.available === true;
  // Once closed, a file no kept list names is removed (a run's trajectory
  // deleted while it ran was never in the list, so no list change would).
  void store.dispose({ keep: keeping }).then(() => { if (keeping) keptRowsRemoved(); });
}

/** Select a specific row element (its current position in the table decides
 *  its index) — used after inserting a row that isn't necessarily last,
 *  e.g. a copy inserted right after its source row. */
function selectRow(row) {
  if (!row) return;
  const previous = fileBrowser.selectedRow;
  const rowIndex = Array.from(row.parentElement.children).indexOf(row);
  if (fileBrowser.selectedRow) fileBrowser.selectedRow.classList.remove("selected");
  row.classList.add("selected");
  fileBrowser.selectedRow = row;
  row.dataset.index = String(rowIndex);
  fileBrowser.selectedRowIndex = rowIndex;
  updateStructureFromRowAndStep(rowIndex);
  rebuildWindowsIfRowChanged(previous, row);
}

/** A selection made in code (a plot point of Lattice Analysis, EOS or the
 *  phonon windows, the host's select_structure, Shift+↑/↓, a new copy) that
 *  lands on another row rebuilds the windows for it, as a row click does:
 *  the Trajectory player and the other rebuilt windows otherwise went on
 *  showing the row selected before. A frame change within the same row
 *  (playback, scrubbing, a plot point of the shown trajectory) rebuilds
 *  nothing. */
function rebuildWindowsIfRowChanged(previous, row) {
  if (row !== previous) refreshActivePanels();
}

export function selectLastAddedRow() {
  const tbody = filesTableBody();
  if (!tbody) return;
  const rows = tbody.querySelectorAll("tr");
  if (rows.length === 0) {
    showNoStructure();
    return;
  }
  const row = rows[rows.length - 1];
  if (fileBrowser.selectedRow) fileBrowser.selectedRow.classList.remove("selected");
  row.classList.add("selected");
  fileBrowser.selectedRow = row;
  const rowIndex = rows.length - 1;
  row.dataset.index = rowIndex;
  fileBrowser.selectedRowIndex = rowIndex;
  updateStructureFromRowAndStep(rowIndex);
}

/** The last row was deleted: nothing is selected any more. The view, the
 *  Structure window and the windows that follow the selection (EOS, Lattice
 *  Analysis, ...) went on showing the deleted structure; now the view is
 *  empty and they are told there is no active structure. The next structure
 *  loaded is selected as usual. */
function showNoStructure() {
  if (fileBrowser.selectedRow) fileBrowser.selectedRow.classList.remove('selected');
  fileBrowser.selectedRow = null;
  fileBrowser.selectedRowIndex = 0;
  fileBrowser.selectedStructure = null;
  // As at start-up: no structure shown before the next one (it held on to
  // the deleted one until another was shown).
  lastActiveContainer = null;
  ensureArrowRanges(null); // the force/spin colour ranges belong to no structure now
  fieldBrowser.setCatalog(null);
  deleteField();
  clearStructureView();
  refreshPanelAvailability();
  notifyActiveStructureChange();
}

/** Select the row of `container`, wherever it sits in the table now (the
 *  user may have dragged rows while a run was filling it). Returns false
 *  when the container is not in the list. */
export function selectContainer(container) {
  const index = structureShip.container.indexOf(container);
  const row = filesTableRows()[index];
  if (index < 0 || !row) return false;
  selectRow(row);
  return true;
}

// ---- drag a row to reorder ---------------------------------------------------
//
// The table rows and structureShip.container are parallel lists: a row's
// position IS its container's index everywhere else in the app. A drag moves
// the row live and, on release, moves the container to the same place, then
// re-derives the selected row's cached index. Mouse and pen only: a finger on
// the list scrolls it.

const ROW_DRAG_THRESHOLD = 4; // px of movement before a press becomes a drag
const ROW_DRAG_EDGE_PX = 24; // autoscroll band at the list's top/bottom edge
const rowOrderListeners = new Set();

/** Run fn() after the user reorders the Files table. */
export function onRowOrderChange(fn) {
  rowOrderListeners.add(fn);
  return () => rowOrderListeners.delete(fn);
}

function onRowPointerDown(row, e) {
  if (e.pointerType === 'touch' || e.button !== 0) return;
  const target = /** @type {HTMLElement} */ (e.target);
  if (target.closest('input, button, .icon')) return;
  const tbody = row.parentElement;
  const scroller = document.getElementById('structureTablePanel');
  const from = Array.from(tbody.children).indexOf(row);
  const startX = e.clientX;
  const startY = e.clientY;
  let dragging = false;

  const onMove = (mv) => {
    if (!dragging) {
      if (Math.abs(mv.clientX - startX) < ROW_DRAG_THRESHOLD
          && Math.abs(mv.clientY - startY) < ROW_DRAG_THRESHOLD) return;
      dragging = true;
      row.classList.add('cv-fb-row-dragging');
      tbody.classList.add('cv-fb-reordering');
      window.getSelection()?.removeAllRanges();
      // The row moves under the pointer: its release must not click the row
      // it lands on (that would select it).
      swallowClickAfterDrag();
    }
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      if (mv.clientY < r.top + ROW_DRAG_EDGE_PX) scroller.scrollTop -= 8;
      else if (mv.clientY > r.bottom - ROW_DRAG_EDGE_PX) scroller.scrollTop += 8;
    }
    // Before the first row whose midpoint is below the pointer.
    let before = null;
    for (const sib of tbody.children) {
      if (sib === row) continue;
      const r = sib.getBoundingClientRect();
      if (mv.clientY < r.top + r.height / 2) { before = sib; break; }
    }
    if (row.nextElementSibling !== before) tbody.insertBefore(row, before);
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (!dragging) return;
    row.classList.remove('cv-fb-row-dragging');
    tbody.classList.remove('cv-fb-reordering');
    const to = Array.from(tbody.children).indexOf(row);
    if (to === from) return;
    const [moved] = structureShip.container.splice(from, 1);
    structureShip.container.splice(to, 0, moved);
    const selected = fileBrowser.selectedRow;
    const selectedIndex = selected ? Array.from(tbody.children).indexOf(selected) : -1;
    if (selectedIndex >= 0) {
      fileBrowser.selectedRowIndex = selectedIndex;
      selected.dataset.index = String(selectedIndex);
    }
    for (const fn of rowOrderListeners) {
      try { fn(); } catch (err) { console.warn('row order listener failed', err); }
    }
  };

  // On window, not pointer capture: moving the row in the DOM drops capture.
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

// ---- list height ---------------------------------------------------------------
//
// The list grows with its rows up to a height the user sets by dragging the
// bar along its bottom edge (double-click: back to the default), then
// scrolls. Remembered in the panel prefs.

const LIST_MIN_PX = 80; // the header and about one row
const LIST_DEFAULT_PX = 240;

function applyFileListMaxHeight(px) {
  const list = document.getElementById('structureTablePanel');
  if (list) list.style.setProperty('--cv-fb-list-max', `${Math.round(px)}px`);
}

/** Wire the list's resize bar and apply the remembered height. Called once
 *  the Files window adopts the list (panels/defaultPanels.js). */
export function initFileListResize() {
  const list = document.getElementById('structureTablePanel');
  const bar = list?.querySelector('.cv-fb-list-resize');
  if (!list || !bar) return;
  applyFileListMaxHeight(getPanelPref('fileListMaxHeight') || LIST_DEFAULT_PX);
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = list.getBoundingClientRect().height;
    try { bar.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    let px = startH;
    const onMove = (mv) => {
      px = Math.min(Math.max(startH + (mv.clientY - startY), LIST_MIN_PX), window.innerHeight * 0.9);
      applyFileListMaxHeight(px);
    };
    const onUp = () => {
      bar.removeEventListener('pointermove', onMove);
      bar.removeEventListener('pointerup', onUp);
      bar.removeEventListener('pointercancel', onUp);
      if (px !== startH) setPanelPref('fileListMaxHeight', Math.round(px));
    };
    bar.addEventListener('pointermove', onMove);
    bar.addEventListener('pointerup', onUp);
    bar.addEventListener('pointercancel', onUp);
  });
  bar.addEventListener('dblclick', () => {
    applyFileListMaxHeight(LIST_DEFAULT_PX);
    setPanelPref('fileListMaxHeight', 0);
  });
}

// Checkboxes in the file browser are a plain multi-select (needed so several
// rows can be picked for "combine into one trajectory"). They drive
// fileBrowser.overlayEntries only when one of two mutually-exclusive modes is
// on: general.compareModeOn (classic Comparison panel — exactly one checked
// row, Main/Comp crossfade slider) or general.overlayModeOn (Multi-Structure
// Overlay panel — any number of checked rows, independent per-row controls).
// Both panels' own "Enable ___" toggle handlers turn the other mode off before
// calling syncOverlayFromCheckboxes() below, the single place that reconciles
// "what's checked" + "which mode is on" into fileBrowser.overlayEntries.

const DEFAULT_COMPARISON_OPACITY = 1.0; // classic Comparison: crossfade slider starts centered (both fully opaque)
const DEFAULT_OVERLAY_OPACITY = 0.6; // Multi-Structure Overlay: translucent by default, so overlaid structures are visible through each other

/** Name shown for an overlay entry in the Overlay panel's table and the
 *  lattice-overlay plots — the row's display name in the Files list. */
export function overlayEntryLabel(entry) {
  return entry.row?.querySelector('.name-inner')?.textContent || 'Structure';
}

/**
 * The rows ticked in the Files list (their checkboxes), whatever the
 * Comparison/Overlay mode — for views with their own comparison, like the
 * Selection Inspector's Compare. `step` is the row's shown step (0-based).
 * @returns {Array<{row: HTMLElement, rowIndex: number, name: string, step: number, steps: number}>}
 */
export function tickedStructureRows() {
  const rows = /** @type {HTMLElement[]} */ (filesTableRows());
  return rows.map((row, rowIndex) => ({ row, rowIndex }))
    .filter(({ row }) => /** @type {HTMLInputElement|null} */ (row.querySelector('input[type="checkbox"]'))?.checked)
    .map(({ row, rowIndex }) => ({
      row,
      rowIndex,
      name: row.querySelector('.name-inner')?.textContent || 'Structure',
      step: Math.max(0, (parseInt(/** @type {HTMLInputElement|null} */ (row.querySelector('input[type="number"]'))?.value ?? '1', 10) || 1) - 1),
      steps: structureShip.container[rowIndex]?.structures.length ?? 0,
    }));
}

/** The structure container behind a Files row (its frames: frameAtDetached). */
export function rowContainer(rowIndex) {
  return structureShip.container[rowIndex] ?? null;
}

/** The compared/overlaid structures changed (ticked, unticked, a frame
 *  arrived or was stepped) — for views that measure against them, like the
 *  Selection Inspector's comparison. */
function notifyComparisonChanged() {
  document.dispatchEvent(new CustomEvent('crysviz:comparison-changed'));
}

/** Drop every overlay entry's meshes and empty fileBrowser.overlayEntries. */
export function clearAllOverlayStructures() {
  if (!fileBrowser.overlayEntries.length) {
    refreshPanelAvailability();
    return;
  }
  for (const entry of fileBrowser.overlayEntries) disposeOverlayMeshes(entry.key);
  fileBrowser.overlayEntries = [];

  updateVisualization({
    atomsUpdate: true,
    bondsUpdate: true,
    SecondAtomsUpdate: false,
    SecondReRenderAtoms: false,
    SecondBondsUpdate: false,
    SecondReRenderBonds: false,
  });
  removeLatticeComparisonPopup();
  // No overlay structures anymore — grey out the Overlay panel.
  refreshPanelAvailability();
}

/** Show/hide a panel's persistent error line, if built. `elementId` differs
 *  per panel: Comparison uses 'comparisonErrorField', Overlay uses
 *  'overlayErrorField' (two separate DOM panels, see ComparisonPanel.js /
 *  OverlayPanel.js). */
function setErrorText(elementId, text) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = text || '';
  el.hidden = !text;
}

/** Push the main structure's lattice + every overlay entry's lattice into the
 *  (possibly multi-block) lattice-overlay popup, or remove it if there's
 *  nothing to show. No-op if the popup isn't toggled on. */
export function refreshOverlayLatticePlots() {
  if (!general.comparisonActive) return;
  if (!fileBrowser.selectedStructure || !fileBrowser.overlayEntries.length) {
    removeLatticeComparisonPopup();
    return;
  }
  const L1 = fileBrowser.selectedStructure.lattice.map((r) => [...r]);
  const comparisons = fileBrowser.overlayEntries.map((entry) => ({
    label: overlayEntryLabel(entry),
    lattice: entry.structure.lattice.map((r) => [...r]),
  }));
  updateLatticeComparisonPanel(L1, comparisons);
}

/** Build a fresh overlay entry for a newly-checked row and render its meshes. */
function addOverlayEntryForRow(row, defaultOpacity) {
  const rowIndex = Array.from(row.parentElement.children).indexOf(row);
  const stepInput = row.querySelector('input[type="number"]');
  const container = structureShip.container[rowIndex];
  const step = parseInt(stepInput.value, 10) - 1;
  if (!container || step < 0 || step >= container.structures.length) return;

  if (!row.dataset.overlayKey) row.dataset.overlayKey = generateID(['overlay']);
  const overlayKey = row.dataset.overlayKey;
  // frameAtDetached: an independent Structure for the second rendering, so a
  // container that materialises frames (or renders all steps through one
  // Structure) can overlay two steps of the same trajectory. May resolve
  // asynchronously for a disk-backed trajectory — the entry is then pushed on
  // arrival and its meshes rendered right after.
  const pushEntry = (structure, rerenderNow) => {
    if (!structure) return;
    fileBrowser.overlayEntries.push({
      key: overlayKey,
      row,
      structure,
      opacity: defaultOpacity,
      // Comparison mode has exactly one entry, so its "Show Comparison Bonds"
      // toggle default (general.showSecondBond) applies directly; Overlay mode
      // always starts with bonds shown (each row has its own toggle to turn off).
      showBonds: general.compareModeOn ? general.showSecondBond : true,
    });
    notifyComparisonChanged();
    if (rerenderNow) {
      updateVisualization({
        atomsUpdate: false,
        bondsUpdate: false,
        SecondAtomsUpdate: false,
        SecondReRenderAtoms: true,
        SecondBondsUpdate: false,
        SecondReRenderBonds: true,
      });
      refreshOverlayLatticePlots();
    }
  };
  const frameRef = container.frameAtDetached(step);
  if (frameRef && typeof frameRef.then === 'function') frameRef.then((s) => pushEntry(s, true));
  else pushEntry(frameRef, false);

  // Wire the step-input listener once per row (not once per check) — stacking
  // a new listener on every checkbox toggle would fire the update N times.
  if (!row.dataset.overlayStepWired) {
    row.dataset.overlayStepWired = "1";
    stepInput.addEventListener("input", () => {
      const entry = fileBrowser.overlayEntries.find((e) => e.row === row);
      if (!entry) return; // row is no longer overlaid
      const idx = Array.from(row.parentElement.children).indexOf(row);
      const cont = structureShip.container[idx];
      const newStep = parseInt(stepInput.value, 10) - 1;
      if (!cont || newStep < 0 || newStep >= cont.structures.length) return;
      // Same detached-frame contract (and possible asynchrony) as when the
      // entry was created.
      const applyFrame = (structure) => {
        if (!structure) return;
        entry.structure = structure;
        notifyComparisonChanged();
        updateVisualization({
          atomsUpdate: false,
          bondsUpdate: false,
          SecondAtomsUpdate: false,
          SecondReRenderAtoms: true,
          SecondBondsUpdate: false,
          SecondReRenderBonds: true,
        });
        refreshOverlayLatticePlots();
      };
      const nextFrame = cont.frameAtDetached(newStep);
      if (nextFrame && typeof nextFrame.then === 'function') nextFrame.then(applyFrame);
      else applyFrame(nextFrame);
    });
  }
}

/** Drop entries for rows that got unchecked (or deleted), add entries for
 *  newly-checked rows — shared by both modes below, only the default opacity
 *  for freshly-created entries differs. */
function reconcileOverlayEntries(checkedRows, defaultOpacity) {
  fileBrowser.overlayEntries = fileBrowser.overlayEntries.filter((entry) => {
    if (checkedRows.includes(entry.row)) return true;
    disposeOverlayMeshes(entry.key);
    return false;
  });

  const existingRows = new Set(fileBrowser.overlayEntries.map((e) => e.row));
  for (const row of checkedRows) {
    if (existingRows.has(row)) continue;
    addOverlayEntryForRow(row, defaultOpacity);
  }
}

/**
 * Reconcile "which rows are checked" + "which of the two mutually-exclusive
 * overlay modes is on" into fileBrowser.overlayEntries. Call this on every
 * checkbox change and whenever general.compareModeOn / general.overlayModeOn
 * changes. Rebuilds both panels' tables (whichever is open) so they always
 * reflect the result — neither panel calls this from its own build, which
 * would recurse back into rebuildPanel.
 */
export function syncOverlayFromCheckboxes() {
  const tbody = filesTableBody();
  const rows = tbody ? Array.from(tbody.querySelectorAll('tr')) : [];
  const checkedRows = rows.filter((r) => r.querySelector('input[type="checkbox"]')?.checked);

  const finish = () => {
    notifyComparisonChanged();
    refreshPanelAvailability();
    // Single unified panel now (both tabs live in the same DOM subtree) — see
    // ui/ComparisonOverlayPanel.js.
    rebuildPanel('comparison');
  };

  if (general.compareModeOn) {
    // Classic Comparison: exactly one checked row.
    setErrorText('overlayErrorField', null);
    if (checkedRows.length === 0) {
      clearAllOverlayStructures();
      setErrorText('comparisonErrorField', 'Please select a structure to compare to.');
      finish();
      return;
    }
    if (checkedRows.length > 1) {
      clearAllOverlayStructures();
      setErrorText('comparisonErrorField', 'Only one structure can be selected for comparison.');
      finish();
      return;
    }
    setErrorText('comparisonErrorField', null);
    reconcileOverlayEntries(checkedRows, DEFAULT_COMPARISON_OPACITY);
  } else if (general.overlayModeOn) {
    // Multi-Structure Overlay: any number of checked rows.
    setErrorText('comparisonErrorField', null);
    if (checkedRows.length === 0) {
      clearAllOverlayStructures();
      setErrorText('overlayErrorField', 'Check one or more structures below to overlay them.');
      finish();
      return;
    }
    setErrorText('overlayErrorField', null);
    reconcileOverlayEntries(checkedRows, DEFAULT_OVERLAY_OPACITY);
  } else {
    setErrorText('comparisonErrorField', null);
    setErrorText('overlayErrorField', null);
    clearAllOverlayStructures();
    finish();
    return;
  }

  updateVisualization({
    atomsUpdate: false,
    bondsUpdate: false,
    SecondAtomsUpdate: false,
    SecondReRenderAtoms: true,
    SecondBondsUpdate: false,
    SecondReRenderBonds: true,
  });
  refreshOverlayLatticePlots();
  finish();
}


// Function to update an existing row when the object (obj) changes
export function updateRow(row, obj) {
  const nameInner = row.querySelector('.name-inner');
  const nameScroll = row.querySelector('.name-scroll');
  if (nameInner) nameInner.textContent = obj.name;
  if (nameScroll) nameScroll.textContent = obj.name;
  const trajCell = row.querySelector('td:nth-child(3)');
  if (trajCell) trajCell.textContent = obj.traj;
  const stepInput = row.querySelector('input[type="number"]');
  if (stepInput) {
    stepInput.max = obj.traj;
    // Honor an explicit obj.step. Every caller is an MD/relax run that just
    // finished appending frames and passes the LAST one, wanting the row
    // parked there — but this used to only clamp downward, so the input kept
    // the 1 it was created with at the start of the run and a finished
    // 51-step relax opened on frame 1. selectLastAddedRow() reads this input
    // (via updateStructureFromRowAndStep), so setting it here is what puts
    // the viewer on the relaxed structure.
    if (obj.step !== undefined && obj.step !== null) {
      stepInput.value = String(Math.min(Math.max(1, obj.step), obj.traj));
    } else if (parseInt(stepInput.value, 10) > obj.traj) {
      stepInput.value = obj.traj;
    }
  }
  rowObjects.set(row, obj);
  if (stepInput) {
    stepInput.setCustomValidity("");
    stepInput.removeEventListener("input", stepInputValidation);
    stepInput.addEventListener("input", stepInputValidation);
  }
  const checkbox = row.querySelector('input[type="checkbox"]');
  if (checkbox) {
    checkbox.removeEventListener("change", checkboxLimitLogic);
    checkbox.addEventListener("change", checkboxLimitLogic);
  }
  function stepInputValidation() {
    const val = parseInt(stepInput.value, 10);
    const strucIndex = fileBrowser.selectedRow ? parseInt(fileBrowser.selectedRow.dataset.index, 10) : 0;
    if (val < 1 || val > obj.traj) {
      stepInput.setCustomValidity(`Step must be between 1 and ${obj.traj}`);
    } else {
      stepInput.setCustomValidity("");
      applyRowStepChange(strucIndex);
    }
  }
  function checkboxLimitLogic() {
    // Plain multi-select, same as createRow()'s checkbox handler — see
    // syncOverlayFromCheckboxes for how checked rows map to overlay entries
    // (only meaningful with the Overlay toggle on).
    updateCombineButtonState();
    syncOverlayFromCheckboxes();
  }
}

// Tracks the container behind the previously active row (by reference, not
// index — indices shift when rows are deleted/inserted, an object reference
// doesn't) so updateStructureFromRowAndStep can tell a genuine row switch
// apart from a same-row trajectory step change, and knows which container to
// save the outgoing camera/feature snapshot onto. Stays null until the first
// switch actually happens.
let lastActiveContainer = null;

// A frame typed or spin-clicked into a row's step box is a deliberate settle
// jump, exactly like the Trajectory player's own step buttons: the frame is
// properly loaded and the view re-centres on it. When the player is built it
// owns that jump (so its scrubber, frame label and plot cursor follow too) —
// it registers itself here, which also avoids importing TrajectoryPanel from
// this module (TrajectoryPanel already imports selectStructure from here).
// Without a player the box drives the frame change itself and re-centres.
let rowStepJumpHandler = null;
export function setRowStepJumpHandler(fn) {
  rowStepJumpHandler = typeof fn === 'function' ? fn : null;
}

function applyRowStepChange(rowIndex) {
  if (rowStepJumpHandler && rowStepJumpHandler(rowIndex) === true) return;
  updateStructureFromRowAndStep(rowIndex);
  recenterCamera(); // keep the user's rotation/zoom; only re-centre on the new frame
}

// Function to update structure data from a row and its step input
function updateStructureFromRowAndStep(rowIndex) {
  const stepInput = /** @type {HTMLInputElement} */ (filesTableRows()[rowIndex]?.querySelector('input[type="number"]'));
  const step = parseInt(stepInput.value, 10) - 1;
  const container = structureShip.container[rowIndex];
  fileBrowser.stepInput = step;

  if (!container || step < 0 || step >= container.structures.length) {
    if (!container) console.warn("Structure could not be selected: Container not found");
    if (step < 0) console.warn("Structure could not be selected: Step > 0");
    if (step >= container.structures.length) console.warn("Structure could not be selected: step >= container.structures.length");
    return;
  }

  // A genuine structure switch (different row/container), not just a
  // trajectory step change within the same one — the camera/feature locks
  // are deliberately per-structure, not per-step (see store.js's
  // cameraLocked/featuresLocked).
  const rowChanged = lastActiveContainer !== null && lastActiveContainer !== container;
  if (rowChanged) {
    if (!app.cameraLocked) lastActiveContainer.cameraSnapshot = captureCameraSnapshot();
    if (general.featuresLocked === false) lastActiveContainer.featureSnapshot = snapshotFeatureToggles();
    captureContainerSizes(lastActiveContainer); // sizes are per-structure, no lock
    // The atom selection is per structure too: its instance numbers mean
    // other atoms in another structure. Kept here, restored on the way back.
    lastActiveContainer.selectionSnapshot = captureSelectionSnapshot();
  }

  // The frame may need materialising (store-backed trajectory) and can even
  // arrive asynchronously (frames read back from the file on disk). Rapid
  // scrubbing overlaps resolutions, so only the newest request may finish
  // the switch.
  const frameRef = container.frameAt(step);
  if (frameRef && typeof frameRef.then === 'function') {
    const token = ++frameSwitchToken;
    frameRef.then((resolved) => {
      if (token !== frameSwitchToken || !resolved) return;
      finishFrameSwitch(container, step, resolved, rowChanged);
    });
    return;
  }
  if (!frameRef) return;
  frameSwitchToken++; // a sync switch supersedes any in-flight async one
  finishFrameSwitch(container, step, frameRef, rowChanged);
}

// Lets a late async frame resolution detect that a newer selection has
// superseded it (see updateStructureFromRowAndStep).
let frameSwitchToken = 0;

// The tail of a frame switch, once the frame exists as a Structure.
function finishFrameSwitch(container, step, structure, rowChanged) {
  void step;
  traceCount('frameApplied'); // Debug panel's playback counter (proper loads)
  fileBrowser.selectedStructure = structure;
  // Atom Size / Bond Diameter of the structure being entered (ui/SizePrefs.js),
  // before anything below rebuilds atoms or bonds with them.
  if (container !== lastActiveContainer) applyContainerSizes(container);
  syncPlanesForSelectedStructure();
  refreshBackendTheme();
  // The colour ranges belong to this structure before anything is coloured
  // (ui/ArrowRange.js): its stored range, else its Auto Range — not
  // whatever the previous structure (or the default 0 .. 2) left behind.
  ensureArrowRanges(structure);
  // Point the field browser at the newly selected structure's catalog. Going
  // through the catalog rather than the flat `fields` array matters for proxy
  // formats: a WAVECAR's `fields` is empty until a band is expanded, but the
  // catalog still lists everything the file offers, and switching back to that
  // structure must restore whatever the user had already loaded.
  const fieldCatalog = fileBrowser.selectedStructure.volumetricFields?.catalog ?? null;
  if (fieldCatalog && fieldCatalog.nodes.length > 0) {
    fieldBrowser.setCatalog(fieldCatalog);
    const selectedField = fieldBrowser.selectedField;
    if (selectedField) {
      // Honor the global "Show Volumetric Field" toggle (Features window).
      selectedField.isVisible = general.fieldActive;
      setActiveField(selectedField);
      updateField();
    } else {
      // A catalog with nothing expanded yet (a freshly-opened WAVECAR): there is
      // no isosurface to draw until the user picks a band.
      deleteField();
    }
  }
  else {
    fieldBrowser.setCatalog(null);
    deleteField();
  }
  //if (fileBrowser.selectedStructure.stress != null) stress = fileBrowser.selectedStructure.stress.map(r => r.tensor);
  createBondLengthControls();
  rebuildPanel('cell'); // lattice inputs follow the selected frame
  rebuildPanel('polyhedra');
  refreshOverlayLatticePlots(); // only updates if the lattice-overlay popup is on
  updateVisualization({reRenderAtoms: true, reRenderBonds: true, reRenderField: true, reRenderComposition: true});
  // Arrows after updateVisualization, which computes this frame's atom
  // positions (periodic.visibleWrapped): drawn before it, they sat where the
  // atoms were in the previously shown step.
  if (structure.spins?.length && general.spinsActive) updateSpins();
  if (structure.forces?.length && general.forcesActive) updateForces();

  if (rowChanged) {
    if (!app.cameraLocked) {
      // A container this row has already shown (while unlocked) restores its
      // own remembered view; one never shown before resets to the canonical
      // direction instead of keeping whatever direction is currently active
      // — that current direction could belong to a DIFFERENT structure's own
      // customization (e.g. duplicate a structure, unlock, rotate the copy,
      // then visit the original for the first time since unlocking), and
      // inheriting it would read as "the original moved too".
      if (container.cameraSnapshot) applyCameraSnapshot(container.cameraSnapshot);
      else fitCameraToCurrentStructure({ resetDirection: true });
    }
    if (general.featuresLocked === false) {
      // Same reasoning as the camera fallback above: a container never
      // individually saved falls back to the app's own declared defaults,
      // not whatever the checkboxes currently read (which may reflect a
      // DIFFERENT structure's customization made after unlocking).
      if (container.featureSnapshot) applyFeatureToggles(container.featureSnapshot);
      else applyDefaultFeatureToggles();
    }
    // This structure's own selection (none, the first time), now that its
    // atoms are drawn.
    restoreSelectionSnapshot(container.selectionSnapshot);
  }
  lastActiveContainer = container;

  // Every selection path funnels through here (row click, step change,
  // programmatic selectStructure, load) — re-evaluate panel availability here
  // too, not just in the row-click handler, so a panel gated on the selected
  // structure (e.g. Atomistic vs. fractional occupancy) can't be left stuck
  // greyed/un-greyed after a programmatic selection (selectLastAddedRow,
  // selectStructure) that skips that handler.
  refreshPanelAvailability();

  // Single choke point for every selection path (row click, step change,
  // programmatic selectStructure, load) — let subscribers (addons) react.
  notifyActiveStructureChange();
}

/**
 * Programmatically select a loaded structure — the same as a user clicking its
 * file-browser row (and setting its step). `rowIndex` is the container index
 * (see getContainers()/getStructures()); `step` is the 0-based frame within it.
 * Updates the browser highlight + 3D view and fires the active-structure
 * change; on another row, the windows are rebuilt for it as on a row click.
 * Returns false if the row/step is out of range. Intended for addons
 * that map their own UI (e.g. an EOS E–V point) to a loaded structure.
 */
export function selectStructure(rowIndex, step = 0) {
  const rows = filesTableRows();
  const container = structureShip.container[rowIndex];
  if (rowIndex < 0 || rowIndex >= rows.length || !container) return false;
  const clampedStep = Math.max(0, Math.min(step, container.structures.length - 1));
  const row = rows[rowIndex];
  const previous = fileBrowser.selectedRow;
  const stepInput = row.querySelector('input[type="number"]');
  if (stepInput) stepInput.value = String(clampedStep + 1); // step is 1-based in the UI
  if (fileBrowser.selectedRow) fileBrowser.selectedRow.classList.remove('selected');
  row.classList.add('selected');
  row.dataset.index = String(rowIndex);
  fileBrowser.selectedRow = row;
  fileBrowser.selectedRowIndex = rowIndex;
  updateStructureFromRowAndStep(rowIndex);
  rebuildWindowsIfRowChanged(previous, row);
  return true;
}

/**
 * Select the next/previous row in the Files table (delta = +1/-1), wrapping
 * around at either end. Keeps the current trajectory step (clamped by
 * selectStructure if the new structure has fewer frames). Used by the
 * Shift+Arrow keyboard shortcut. No-op if fewer than two structures are loaded.
 */
export function selectAdjacentStructure(delta) {
  const rows = filesTableRows();
  if (rows.length < 2) return false;
  const current = fileBrowser.selectedRowIndex ?? 0;
  const next = ((current + delta) % rows.length + rows.length) % rows.length;
  return selectStructure(next, fileBrowser.stepInput ?? 0);
}

/**
 * Step the CURRENTLY selected structure's trajectory frame by delta (+1/-1),
 * clamped to [1, traj] — unlike selectAdjacentStructure this does NOT wrap
 * (scrubbing past the last/first frame just stops, like a video scrubber).
 * Reuses the row's own step <input> and fires the same 'input' event a
 * manual edit would, so the existing stepInputValidation wiring (updateRow)
 * drives the actual structure update. No-op if the structure has one frame.
 */
export function selectAdjacentStep(delta) {
  const row = fileBrowser.selectedRow;
  const stepInput = row ? row.querySelector('input[type="number"]') : null;
  if (!stepInput) return false;
  const max = parseInt(stepInput.max, 10) || 1;
  if (max < 2) return false;
  const current = parseInt(stepInput.value, 10) || 1;
  const next = Math.min(Math.max(current + delta, 1), max);
  if (next === current) return false;
  stepInput.value = String(next);
  stepInput.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
