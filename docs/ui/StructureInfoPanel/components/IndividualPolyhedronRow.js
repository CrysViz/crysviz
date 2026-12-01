import { fileBrowser } from '../../../state/store.js';
import { colorHexToCss, hexToRgba } from '../../../utils/ColorModule.js';
import { createColorPicker } from '../../ColorPickerModule.js';
import { setPolyhedronStyles, updatePolyhedraColors, polyhedronShownStyle, POLYHEDRA_SHOWN_COLORS } from '../../../render/index.js';
import { elementAtomNumber, clampOpacity, applyToOtherTrajectoryFrames, wirePressHoldPopup } from './utils.js';
import { selectPolyhedronFromRow } from '../../SelectAndHighlightModule.js';
import { createMaterialEditor } from './MaterialEditor.js';

// Helper: Ensure color is always a valid CSS hex string
function safeColor(color) {
  if (!color || color === '#') return '#808080';
  if (typeof color === 'number') return colorHexToCss(color);
  if (typeof color === 'string' && !color.startsWith('#')) return `#${color}`;
  return color;
}

// Each row's "Edit" button swatch previews the polyhedron's live face color,
// but a global recolor (atom color-map dropdown, mode switch, color-bar
// limits) never rebuilds these rows — refresh in place on the same event,
// mirroring createIndividualAtomRow/createIndividualBondRow's registries.
const polyRowSwatchUpdateFunctions = {};
const refreshPolyRowSwatches = () => Object.values(polyRowSwatchUpdateFunctions).forEach((updateFn) => updateFn());
document.addEventListener('crysviz:colors-changed', refreshPolyRowSwatches);
// Colour by ▸ Sublattice recolours without a style edit (render/PolyhedraModule.js)
document.addEventListener(POLYHEDRA_SHOWN_COLORS, refreshPolyRowSwatches);

/**
 * Creates a row for one individual polyhedron inside an expanded Poly-tab
 * category (the polyhedron analog of createIndividualBondRow): label like
 * "CuO6 #3" with the center atom (or cage info), a per-polyhedron color/alpha
 * editor, and click-to-highlight in the 3D view.
 * @param {any} poly - the Polyhedron object (from structure.polyhedra.polyhedra);
 *   the group's representative when options.linkedPolyIndexes is given
 * @param {number} polyIndex - its index into structure.polyhedra.polyhedra
 * @param {number} displayNumber - 1-based position within its category
 * @param {{linkedPolyIndexes?: number[], groupKey?: string}} [options] -
 *   linked mode ("Link periodic copies" on): linkedPolyIndexes lists ALL
 *   periodic-image copies of this physical polyhedron (incl. polyIndex);
 *   edits and Reset then fan out to every member.
 * @returns {HTMLElement}
 */
export function createIndividualPolyhedronRow(poly, polyIndex, displayNumber, options = {}) {
  const structure = fileBrowser.selectedStructure;
  const key = poly.key;
  const catKey = poly.catKey;
  const linked = Array.isArray(options.linkedPolyIndexes) && options.linkedPolyIndexes.length
    ? options.linkedPolyIndexes : null;
  const groupKey = linked ? (options.groupKey ?? null) : null;
  const memberKeys = (linked ?? [polyIndex])
    .map((i) => structure.polyhedra?.polyhedra?.[i]?.key)
    .filter(Boolean);

  const row = document.createElement('div');
  row.className = 'individual-polyhedron-row';
  row.dataset.polyKey = key; // representative's key (capture/restore keeps working)
  if (groupKey) row.dataset.polyGroupKey = groupKey;
  row.dataset.catKey = catKey;

  // --- Name + meta ---
  const nameContainer = document.createElement('div');
  nameContainer.className = 'ipr-name-container';

  const name = document.createElement('span');
  name.textContent = `${poly.catLabel} #${displayNumber}`;
  name.className = 'ipr-name';

  const metaDisplay = document.createElement('span');
  metaDisplay.className = 'poly-meta';
  const copySuffix = linked && linked.length > 1 ? ` · ×${linked.length}` : '';
  if (poly.type === 'centered' && Number.isInteger(poly.centerIndex)) {
    const n = elementAtomNumber(poly.centerElement, poly.centerIndex);
    metaDisplay.textContent = `center ${poly.centerElement}${n}${copySuffix}`;
  } else {
    metaDisplay.textContent = `cage · CN ${poly.numVertices}${copySuffix}`;
  }
  if (copySuffix) {
    metaDisplay.title = `${linked.length} periodic copies — edits apply to all`;
  }

  nameContainer.appendChild(name);
  nameContainer.appendChild(metaDisplay);
  row.appendChild(nameContainer);

  // Write style fields into every member's persistent record (survives
  // rebuilds) and redraw. In linked mode this fans the edit out to all periodic copies.
  const setMemberStyles = (patch) => setPolyhedronStyles(structure, memberKeys, patch);

  // --- Color/alpha editor button ("Edit", swatch previews the face color) ---
  const colorBtn = document.createElement('button');
  colorBtn.textContent = 'Edit';
  colorBtn.className = 'atom-editor-button';
  colorBtn.dataset.editorButton = 'color';
  colorBtn.title = `Edit color and alpha for ${poly.catLabel} #${displayNumber}`;
  // The swatch and the editor show the polyhedron as drawn (Colour by
  // included: its colour map or sublattice palette, the light rest); an edit
  // here is the polyhedron's own style, which wins over Colour by.
  /** @type {null | (() => void)} */
  let syncEditor = null;
  function updateColorBtnSwatch() {
    syncEditor?.();
    const style = polyhedronShownStyle(
      fileBrowser.selectedStructure, key, catKey, poly.type, poly.centerIndex, poly.colorElem);
    colorBtn.style.background = hexToRgba(safeColor(style.color), 0.8);
  }
  updateColorBtnSwatch();
  polyRowSwatchUpdateFunctions[groupKey ?? key] = updateColorBtnSwatch;

  const buttonContainer = document.createElement('div');
  buttonContainer.className = 'ipr-buttons';
  buttonContainer.appendChild(colorBtn);
  row.appendChild(buttonContainer);

  // --- Hidden editor panel ---
  // Built on first open (ensureEditor below), not with the row: a selection
  // in the 3D view reveals its row, which builds the whole list (up to 1000
  // rows, or a page of a longer one), and two canvas colour pickers plus a
  // material editor per row made picking one polyhedron take over a second on
  // a 5000-atom cell. The empty shell is there from the start, so everything
  // reading `.poly-color-editor`'s .hidden (General.js's UI-state capture)
  // sees a closed editor as before.
  const editor = document.createElement('div');
  editor.className = 'poly-color-editor';
  editor.hidden = true; // read back via .hidden in General.js's UI-state capture
  editor.onclick = (e) => e.stopPropagation();
  row.appendChild(editor);

  let editorBuilt = false;
  function ensureEditor() {
    if (editorBuilt) return;
    editorBuilt = true;
    buildEditor();
  }
  // General.js's UI-state restore reopens an editor that was open before a
  // panel rebuild: it builds the contents through this first.
  /** @type {any} */ (row)._ensureEditors = ensureEditor;

  function buildEditor() {
    // Read when the editor opens, not when the row was built: the swatch kept
    // up with recolours since (crysviz:colors-changed), and so must the editor.
    const resolved = polyhedronShownStyle(
      structure, key, catKey, poly.type, poly.centerIndex, poly.colorElem);
    const currentColor = safeColor(resolved.color);
    const currentAlpha = clampOpacity(resolved.opacity);

    const picker = createColorPicker(currentColor, (hex) => {
      // Persist across polyhedra rebuilds (structure.polyhedraUserStyles survives
      // them); restyle in place — no geometry recompute needed.
      setMemberStyles({ color: hex });
      colorBtn.style.background = hexToRgba(hex, 0.8);
    });

    // Alpha row (same layout as the atom/bond editors)
    const alphaRow = document.createElement('div');
    alphaRow.className = 'si-row';
    const alphaLabel = document.createElement('span');
    alphaLabel.textContent = 'Alpha';
    alphaLabel.className = 'si-row-label';
    const alphaSlider = document.createElement('input');
    alphaSlider.type = 'range';
    alphaSlider.min = '0';
    alphaSlider.max = '1';
    alphaSlider.step = '0.01';
    alphaSlider.value = String(currentAlpha);
    const alphaValue = document.createElement('input');
    alphaValue.type = 'number';
    alphaValue.min = '0';
    alphaValue.max = '1';
    alphaValue.step = '0.01';
    alphaValue.value = currentAlpha.toFixed(2);
    alphaRow.appendChild(alphaLabel);
    alphaRow.appendChild(alphaSlider);
    alphaRow.appendChild(alphaValue);

    function applyPolyAlpha(rawValue) {
      const value = clampOpacity(rawValue);
      alphaSlider.value = String(value);
      alphaValue.value = value.toFixed(2);
      setMemberStyles({ alpha: value });
    }
    alphaSlider.oninput = (e) => applyPolyAlpha(/** @type {any} */ (e.target).value);
    alphaValue.oninput = (e) => applyPolyAlpha(/** @type {any} */ (e.target).value);
    // The editor follows the polyhedron as drawn (Colour by ▸ Sublattice's
    // rest, a pick) while open — not the control being dragged.
    const busy = () => [alphaSlider, alphaValue].includes(/** @type {any} */ (document.activeElement));
    syncEditor = () => {
      if (!row.isConnected || busy()) return;
      const now = polyhedronShownStyle(structure, key, catKey, poly.type, poly.centerIndex, poly.colorElem);
      const a = clampOpacity(now.opacity);
      alphaSlider.value = String(a);
      alphaValue.value = a.toFixed(2);
    };

    // --- Edge styling (color + alpha for this polyhedron's edge lines) ---
    const edgeHeader = document.createElement('div');
    edgeHeader.textContent = 'Edge';
    edgeHeader.className = 'poly-edge-header';

    const edgePicker = createColorPicker(safeColor(resolved.edgeColor), (hex) => {
      setMemberStyles({ edgeColor: hex });
    });

    const currentEdgeAlpha = clampOpacity(resolved.edgeOpacity);
    const edgeAlphaRow = document.createElement('div');
    edgeAlphaRow.className = 'si-row';
    const edgeAlphaLabel = document.createElement('span');
    edgeAlphaLabel.textContent = 'Edge alpha';
    edgeAlphaLabel.className = 'si-row-label si-row-label--wide';
    const edgeAlphaSlider = document.createElement('input');
    edgeAlphaSlider.type = 'range';
    edgeAlphaSlider.min = '0';
    edgeAlphaSlider.max = '1';
    edgeAlphaSlider.step = '0.01';
    edgeAlphaSlider.value = String(currentEdgeAlpha);
    const edgeAlphaValue = document.createElement('input');
    edgeAlphaValue.type = 'number';
    edgeAlphaValue.min = '0';
    edgeAlphaValue.max = '1';
    edgeAlphaValue.step = '0.01';
    edgeAlphaValue.value = currentEdgeAlpha.toFixed(2);
    function applyPolyEdgeAlpha(rawValue) {
      const value = clampOpacity(rawValue);
      edgeAlphaSlider.value = String(value);
      edgeAlphaValue.value = value.toFixed(2);
      setMemberStyles({ edgeAlpha: value });
    }
    edgeAlphaSlider.oninput = (e) => applyPolyEdgeAlpha(/** @type {any} */ (e.target).value);
    edgeAlphaValue.oninput = (e) => applyPolyEdgeAlpha(/** @type {any} */ (e.target).value);
    // the edge alpha follows the drawing too (Sublattice's rest Lines)
    const syncFace = syncEditor;
    syncEditor = () => {
      syncFace?.();
      if (!row.isConnected || [edgeAlphaSlider, edgeAlphaValue].includes(/** @type {any} */ (document.activeElement))) return;
      const now = polyhedronShownStyle(structure, key, catKey, poly.type, poly.centerIndex, poly.colorElem);
      const a = clampOpacity(now.edgeOpacity);
      edgeAlphaSlider.value = String(a);
      edgeAlphaValue.value = a.toFixed(2);
    };
    edgeAlphaRow.appendChild(edgeAlphaLabel);
    edgeAlphaRow.appendChild(edgeAlphaSlider);
    edgeAlphaRow.appendChild(edgeAlphaValue);

    const applyBtn = document.createElement('button');
    applyBtn.textContent = 'Apply';
    applyBtn.className = 'btn-mini highlight si-action-btn-narrow';
    applyBtn.title = `Click: close. Press and hold: copy ${poly.catLabel} #${displayNumber}'s color/alpha to every trajectory frame.`;
    wirePressHoldPopup(applyBtn, {
      holdLabel: 'Apply to Trajectory',
      onPress: (e) => {
        e.stopPropagation();
        editor.hidden = true;
      },
      onConfirm: (e) => {
        e.stopPropagation();
        // Same keys, directly transplanted onto every other frame's own
        // polyhedraUserStyles — matching how flushStylesToAllStructures already
        // treats these keys (index/geometry-derived, tolerated staleness).
        const entries = memberKeys.map((k) => [k, { ...structure.polyhedraUserStyles[k] }]);
        applyToOtherTrajectoryFrames(structure, (frame) => {
          frame.polyhedraUserStyles ??= {};
          for (const [k, style] of entries) frame.polyhedraUserStyles[k] = { ...style };
        });
      },
    });

    const resetBtn = document.createElement('button');
    resetBtn.textContent = 'Reset';
    resetBtn.className = 'btn-mini si-action-btn-narrow';
    resetBtn.title = `Remove the custom color and alpha for ${poly.catLabel} #${displayNumber}.\nClick: this frame. Press and hold: whole trajectory.`;
    wirePressHoldPopup(resetBtn, {
      holdLabel: 'Reset Trajectory',
      onPress: (e) => {
        e.stopPropagation();
        for (const k of memberKeys) delete structure.polyhedraUserStyles[k];
        updatePolyhedraColors(); // in-place restyle; no rebuild needed
        // Refresh the (expanded) list so swatches reflect the reverted style.
        /** @type {any} */ (row.closest('.individual-polyhedra'))?._populatePolyhedronRows?.(true);
      },
      onConfirm: (e) => {
        e.stopPropagation();
        for (const k of memberKeys) delete structure.polyhedraUserStyles[k];
        applyToOtherTrajectoryFrames(structure, (frame) => {
          for (const k of memberKeys) delete frame.polyhedraUserStyles?.[k];
        });
        updatePolyhedraColors();
        /** @type {any} */ (row.closest('.individual-polyhedra'))?._populatePolyhedronRows?.(true);
      },
    });

    const editorButtonRow = document.createElement('div');
    editorButtonRow.className = 'ipr-button-row';
    editorButtonRow.appendChild(resetBtn);
    editorButtonRow.appendChild(applyBtn);

    // Per-polyhedron ray/path-tracing material override (wins over the
    // category entry); fans out to every linked member's style record.
    const materialEditor = createMaterialEditor(
      () => structure.polyhedraUserStyles?.[key]?.material,
      (material) => {
        for (const k of memberKeys) {
          const entry = (structure.polyhedraUserStyles[k] ??= {});
          if (material) entry.material = material;
          else delete entry.material;
        }
      });

    editor.appendChild(picker.element);
    editor.appendChild(alphaRow);
    editor.appendChild(edgeHeader);
    editor.appendChild(edgePicker.element);
    editor.appendChild(edgeAlphaRow);
    editor.appendChild(materialEditor);
    editor.appendChild(editorButtonRow);
  }

  colorBtn.onclick = (e) => {
    e.stopPropagation();
    ensureEditor();
    editor.hidden = !editor.hidden;
  };

  // --- Selection / hover ---
  // Hover tint is plain CSS (:hover, structureInfoPanel.css) — a selected row
  // gets its amber highlight from .is-highlighted (SelectAndHighlightModule.js
  // highlightAtomRow), declared after the :hover rule at the same
  // specificity, so hovering a selected row never overwrites its highlight.
  row.addEventListener('click', (e) => {
    e.stopPropagation();
    selectPolyhedronFromRow(key, row);
  });

  return row;
}
