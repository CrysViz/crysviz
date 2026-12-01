// Polyhedra window ▸ Colour: colour the polyhedra by a per-polyhedron
// property (distortion, angle variance, elongation, volume, tilts), with a
// colour bar, recomputed on every MD / trajectory frame
// (render/PolyhedraFrameModule.js does the work; this is the UI).
//
// The bar follows the Colors window's Atoms-by-force bar (ColorPanel.js):
// docked under the controls, floatable over the scene, its layout kept in
// `general` across window rebuilds, listed for image export through
// ColorBarRegistry. The range is the render module's: fitted to the data
// when a property is chosen (and on Auto Range) — over the frames of a
// trajectory, a note under the bar says how many — then kept so frames stay
// comparable; typed limits on the bar replace it.
//
// Taking the Polyhedra window out of the sidebar (the feature store's
// remove, not a collapse or a structure switch's rebuild) switches the
// colouring off: Colour by goes back to Style, with the style colours.

import { general, savePolyhedraColorPrefs } from '../state/store.js';
import {
  updatePolyhedraColors, polyhedraTiltFrameInfo, polyhedraColorMapName, polyhedraColorRangeInfo,
  SUBLATTICE_PALETTES, SUBLATTICE_COLOR_MAPS, sublatticePaletteColours, polyhedraSublatticeInfo, restylePolyhedraSublattice,
  requestRender, polyhedraTable, notifyPolyhedraShownColors, setPolyhedraSublatticeHover,
} from '../render/index.js';
import { getSelectionViewSets } from './SelectAndHighlightModule.js';
import { getPolyhedraProperty, isOrientationProperty } from '../model/polyhedraProperties.js';
import { createColorBar } from './ColorBarWidget.js';
import { registerColorBarSource } from './ColorBarRegistry.js';
import { makeSectionHeadline } from './panels/sectionHeadline.js';
import { onFeatureStoreChange } from './panels/featureStore.js';
import { createToggleRow } from './ToggleSwitch.js';
import { openSwatchColorPicker } from './SwatchColorPicker.js';

const FLOATING_ID = 'polyhedraColorBarFloating';

// Menu order. The wording is the registry's (label, and its description as
// the option's tooltip), the same names the colour bar and the Polyhedron
// Inspector show.
const COLOR_BY = [
  { value: 'style', text: 'Style', title: 'The category colours (per centre element and coordination)' },
  {
    value: 'sublattice', text: 'Sublattice',
    title: "Polyhedra that share a face never share a colour, in as few colours as the crystal allows: its sublattices (LaH10's four fcc sublattices)",
  },
  ...['bld', 'angleVariance', 'quadraticElongation', 'volume', 'tiltA', 'tiltB', 'tiltC', 'rotation'].map((id) => {
    const def = /** @type {NonNullable<ReturnType<typeof getPolyhedraProperty>>} */ (getPolyhedraProperty(id));
    return { value: id, text: def.label, title: def.description };
  }),
];
const COLOR_MAPS = [
  { value: 'auto', text: 'Automatic' },
  { value: 'viridis', text: 'Viridis' },
  { value: 'managua', text: 'Managua' },
  { value: 'spectralR', text: 'Spectral R' },
  { value: 'batlow', text: 'Batlow' },
  { value: 'hawaii', text: 'Hawaii' },
  { value: 'plasma', text: 'Plasma' },
  { value: 'heatmap', text: 'Heatmap' },
  { value: 'jet', text: 'Jet' },
];
const EDGE_MODES = [
  { value: 'grey', text: 'Grey', title: 'A neutral grey, darker than the grey of the polyhedra without a value' },
  { value: 'property', text: 'Property', title: "Each polyhedron's edges in its face colour" },
  { value: 'style', text: 'Style', title: 'The edge colours of the polyhedra styles' },
];
const SUBLATTICE_PALETTE_OPTIONS = [
  ...Object.entries(SUBLATTICE_PALETTES).map(([value, p]) => ({ value, text: p.label })),
  { value: 'custom', text: 'Custom', title: 'Your colours: click a swatch in the list below to change one' },
  // the app's colour maps, sampled to as many colours as there are sublattices
  ...Object.entries(SUBLATTICE_COLOR_MAPS).map(([name, text]) => ({
    value: `map:${name}`, text, group: 'Colour maps', title: `${text}, evenly sampled: one colour per sublattice`,
  })),
];
const SUBLATTICE_RESTS = [
  { value: 'tinted', text: 'Tinted', title: "Each cage's own colour, mixed towards white" },
  { value: 'grey', text: 'Grey', title: 'One light grey' },
];
const TILT_FRAMES = [
  { value: 'auto', text: 'Automatic', title: 'Per polyhedron type, the mean orientation of its polyhedra (the untilted pseudo-cubic axes in any cell setting)' },
  { value: 'cell', text: 'Cell axes', title: "a, b made orthogonal to a (b'), and c' = a × b'" },
  { value: 'matrix', text: 'Matrix', title: 'Two axes typed in terms of a, b, c; the third is their cross product' },
];

let colorBar = null;
let barProperty = null;
/** @type {{ root: HTMLElement, select: HTMLSelectElement, mapRow: HTMLElement, greyRow: HTMLElement,
 *   edgesRow: HTMLElement, tiltRow: HTMLElement, matrix: HTMLElement, info: HTMLElement,
 *   barHost: HTMLElement, rangeNote: HTMLElement, paletteRow: HTMLElement, legend: HTMLElement,
 *   restRow: HTMLElement, restFacesRow: HTMLElement, restLinesRow: HTMLElement,
 *   pickActions: HTMLElement, showAll: HTMLElement, pickWarn: HTMLElement } | null} */
let ui = null;

registerColorBarSource('polyhedra', 'Polyhedra', () => colorBar);

function selectRow(id, label, options, value, onChange) {
  const row = document.createElement('div');
  row.className = 'control-row';
  const lab = document.createElement('label');
  lab.htmlFor = id;
  lab.textContent = label;
  const select = document.createElement('select');
  select.id = id;
  const groups = new Map(); // option.group → <optgroup>
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.text;
    if (opt.title) o.title = opt.title;
    let parent = select;
    if (opt.group) {
      if (!groups.has(opt.group)) {
        const g = document.createElement('optgroup');
        g.label = opt.group;
        select.appendChild(g);
        groups.set(opt.group, g);
      }
      parent = groups.get(opt.group);
    }
    parent.appendChild(o);
  }
  select.value = value;
  // The chosen option's tooltip, also on the closed menu.
  const syncTitle = () => { select.title = options.find((o) => o.value === select.value)?.title ?? ''; };
  syncTitle();
  select.addEventListener('change', () => { syncTitle(); onChange(select.value); });
  row.append(lab, select);
  return row;
}

/** A 0–100 % slider row (label with the value, range input) for a 0–1
 *  setting; onInput gets the fraction on every move. */
function percentRow(id, label, value, onInput) {
  const row = document.createElement('div');
  row.className = 'control-row cv-polyhedra-percent-row';
  const lab = document.createElement('label');
  lab.htmlFor = id;
  const shown = document.createElement('span');
  shown.className = 'slider-value';
  lab.append(`${label} `, shown);
  const input = document.createElement('input');
  input.type = 'range';
  input.id = id;
  input.min = '0';
  input.max = '100';
  input.step = '5';
  input.value = String(Math.round(value * 100));
  const sync = () => { shown.textContent = `${input.value} %`; };
  sync();
  input.addEventListener('input', () => { sync(); onInput(Number(input.value) / 100); });
  input.addEventListener('cv-synced', sync);
  row.append(lab, input);
  return row;
}

/** Legend for the bar: the property's name and unit. */
function legendFor(id) {
  const def = getPolyhedraProperty(id);
  const name = def?.label ?? id;
  return def?.unit ? `${name} (${def.unit})` : name;
}

function captureBarState() {
  if (!colorBar) return;
  const settings = colorBar.getSettings();
  general.polyColorBarOrientation = settings.orientation;
  general.polyColorBarFlipSide = settings.flipSide;
  general.colorBarSize = settings.size;
  general.polyColorLegendText = barProperty ? { id: barProperty, text: settings.legend } : null;
  general.polyColorBarFloating = colorBar.isFloating();
  if (general.polyColorBarFloating) general.polyColorBarFloatPos = colorBar.getAnchor();
}

function removeBar() {
  captureBarState();
  colorBar?.remove();
  colorBar = null;
  barProperty = null;
}

/** Recolour with the current settings (the render module refits a null
 *  range to the data). */
function recolor() {
  updatePolyhedraColors();
  syncInfo();
}

/** Make the bar match the mode: present for a property while polyhedra are
 *  shown, with that property's legend, map and range. */
function syncBar() {
  const id = general.polyhedraColor;
  const wanted = ui && id && id !== 'style' && !!getPolyhedraProperty(id) && general.showPolyhedra;
  if (!wanted) { removeBar(); return; }
  const cmap = polyhedraColorMapName(id);
  if (colorBar && barProperty === id && colorBar.getSettings().colormap === cmap) {
    syncRange();
    return;
  }
  removeBar();
  const saved = general.polyColorLegendText;
  const min = Number.isFinite(general.polyhedraColorMin) ? general.polyhedraColorMin : 0;
  const max = Number.isFinite(general.polyhedraColorMax) ? general.polyhedraColorMax : 1;
  colorBar = createColorBar(ui.barHost, cmap, min, max, {
    floatingId: FLOATING_ID,
    fallbackMin: min,
    fallbackMax: max,
    legend: saved?.id === id ? saved.text : legendFor(id),
    orientation: general.polyColorBarOrientation,
    flipSide: general.polyColorBarFlipSide,
    size: general.colorBarSize,
    isLocked: () => general.polyColorBarLocked,
    onLockChange: (locked) => { general.polyColorBarLocked = locked; },
    onLimitsCommit: (lo, hi) => {
      general.polyhedraColorMin = lo;
      general.polyhedraColorMax = hi;
      updatePolyhedraColors();
      syncRangeNote();
    },
    onAutoRange: () => {
      general.polyhedraColorMin = null;
      general.polyhedraColorMax = null;
      updatePolyhedraColors();
    },
  });
  barProperty = id;
  if (general.polyColorBarFloating && general.polyColorBarFloatPos) colorBar.floatAtAnchor(general.polyColorBarFloatPos);
}

function syncRange() {
  syncRangeNote();
  if (!colorBar) return;
  const { polyhedraColorMin: lo, polyhedraColorMax: hi } = general;
  if (Number.isFinite(lo) && Number.isFinite(hi)) colorBar.setRange(lo, hi);
}

/** Under the bar, on a trajectory: how many of its frames the fitted range
 *  read (or that it is being read). Not for typed limits. */
function syncRangeNote() {
  if (!ui) return;
  const id = general.polyhedraColor;
  const info = polyhedraColorRangeInfo();
  const fitted = info.pending
    || (info.min === general.polyhedraColorMin && info.max === general.polyhedraColorMax);
  const on = !!colorBar && id && id !== 'style' && info.of > 1 && fitted;
  ui.rangeNote.style.display = on ? '' : 'none';
  if (!on) return;
  ui.rangeNote.textContent = info.pending
    ? `Range of this frame; reading the trajectory (${info.of} frames)…`
    : info.frames >= info.of ? `Range over all ${info.of} frames`
      : info.frames > 1 ? `Range over ${info.frames} of ${info.of} frames, evenly spaced`
        : 'Range of this frame';
}

/** Pseudo-cubic axes of the automatic frame, e.g. "TiO6: 45° from a, b;
 *  along c". */
function describeAutoFrame() {
  const info = polyhedraTiltFrameInfo();
  if (!info.length) return 'Automatic: the mean orientation of each polyhedron type (no octahedra or tetrahedra to average yet).';
  const parts = info.map(({ label, axes }) => {
    const groups = new Map();
    for (const { axis, angle } of axes) {
      const deg = Math.round(angle);
      const key = deg < 1 ? 'along' : `${deg}° from`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(axis);
    }
    const text = [...groups].map(([k, list]) => `${k} ${list.join(', ')}`).join('; ');
    return info.length > 1 ? `${label}: ${text}` : text;
  });
  return `Pseudo-cubic axes ${parts.join(' · ')}`;
}

/** The Sublattice legend: a row per colour (swatch, kind and number, how
 *  many polyhedra on screen have it) and a line on what was found. */
function syncSublatticeLegend() {
  if (!ui) return;
  const legend = ui.legend;
  legend.replaceChildren();
  const info = polyhedraSublatticeInfo();
  const note = document.createElement('div');
  note.className = 'cv-polyhedra-mode-note';
  if (!info) {
    note.textContent = 'Shown once polyhedra are drawn.';
    legend.appendChild(note);
    return;
  }
  const perKind = new Map();
  const anyPicked = info.colours.some((c) => c.picked);
  info.colours.forEach((c, ci) => {
    const k = (perKind.get(c.kind) ?? 0) + 1;
    perKind.set(c.kind, k);
    const name = `${c.kind} ${k}`;
    const row = document.createElement('div');
    row.className = 'cv-polyhedra-sublattice-row';
    row.classList.toggle('is-rest', anyPicked && !c.picked);
    // The swatch is the colour itself (a data colour, inline) and opens the
    // CrysViz colour picker.
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'cv-polyhedra-sublattice-swatch';
    sw.style.background = c.hex;
    sw.dataset.hex = c.hex;
    sw.title = `Change the colour of ${name}`;
    sw.setAttribute('aria-label', `Colour of ${name}`);
    sw.addEventListener('click', (e) => {
      e.stopPropagation();
      openSwatchColorPicker(sw, sw.dataset.hex, (hex) => setSublatticeColour(ci, hex), {
        onReset: () => {
          const hex = resetSublatticeColour(ci);
          if (hex) { sw.style.background = hex; sw.dataset.hex = hex; }
        },
      });
    });
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'cv-polyhedra-sublattice-pick';
    pick.textContent = name;
    pick.setAttribute('aria-pressed', String(c.picked));
    pick.title = c.picked
      ? 'Picked: click to drop it (with none picked, every sublattice is in colour)'
      : 'Pick: only the picked sublattices stay in colour, the rest is drawn light (hover: its edges light up in the view)';
    pick.addEventListener('click', () => toggleSublatticePick(ci));
    row.addEventListener('mouseenter', () => hoverSublattice(ci));
    const count = document.createElement('span');
    count.className = 'cv-polyhedra-sublattice-count';
    count.textContent = String(c.count);
    count.title = 'Polyhedra on screen in this colour';
    row.append(sw, pick, count);
    legend.appendChild(row);
  });
  const n = info.colours.length;
  const found = !info.links
    ? 'No polyhedra share a face: one colour per kind.'
    : info.regular
      ? `${n} colours: polyhedra sharing a face never share one (sublattices of the crystal lattice).`
      : `${n} colours: polyhedra sharing a face never share one. The structure repeats only with its cell, so the colours follow the polyhedra of the cell.`;
  const single = info.pickedPolyhedra
    ? ` Picked from the selection: ${info.pickedPolyhedra} polyhedr${info.pickedPolyhedra === 1 ? 'on' : 'a'}.` : '';
  note.textContent = `${found}${single} ${anyPicked ? 'Click a name again to drop it.' : 'Click a name to pick it; click a swatch to change its colour.'}`;
  legend.appendChild(note);
}

/** The note under From selection (the .pi-warn banner of the inspectors),
 *  or hide it with null. */
function pickNote(text) {
  if (!ui) return;
  ui.pickWarn.textContent = text ?? '';
  ui.pickWarn.hidden = !text;
}

/** From selection: the selected polyhedra (picked in the view, or those of
 *  the selected atoms) are the pick, kept as they are; everything else is
 *  the rest. It takes the selection as it is: with "Link colors of periodic
 *  copies" on, a selected polyhedron stands for all its copies, and the
 *  note says how many copies came along. Nothing selected: a warning, the
 *  pick stays. */
function pickFromSelection() {
  const table = polyhedraTable();
  const rows = getSelectionViewSets().polyhedra.filter((i) => table?.faceCount?.[i]);
  const keys = [...new Set(rows.map((i) => table.key[i]).filter(Boolean))];
  if (!ui) return;
  if (!keys.length) {
    pickNote('⚠ No polyhedron selected: double-click one in the view first (Shift+double-click adds more), or select atoms to use their polyhedra.');
    return;
  }
  const groups = new Set(rows.map((i) => table.groupKey[i] ?? table.key[i]));
  const copies = general.linkPeriodicCopies !== false ? rows.length - groups.size : 0;
  pickNote(copies > 0
    ? `⚠ Periodic copies are linked: ${copies} periodic cop${copies === 1 ? 'y' : 'ies'} of the selected polyhedra ${copies === 1 ? 'is' : 'are'} kept too. Switch off “Link colors of periodic copies” (Structure window) to keep only the ones you clicked.`
    : null);
  general.polyhedraSublatticePickKeys = keys;
  general.polyhedraSublatticePick = [];
  recolor();
  requestRender();
}

/** Show all: drop every pick (sublattices and single polyhedra). */
function clearSublatticePick() {
  general.polyhedraSublatticePick = [];
  general.polyhedraSublatticePickKeys = [];
  pickNote(null);
  recolor();
  requestRender();
}

/** A legend swatch changed colour c: the palette becomes Custom (copied
 *  from the palette in use the first time), recoloured without a restyle. */
function setSublatticeColour(c, hex) {
  const n = Math.max(c + 1, polyhedraSublatticeInfo()?.colours.length ?? 0);
  if (general.polyhedraSublatticePalette !== 'custom' || !Array.isArray(general.polyhedraSublatticeCustom)) {
    const from = general.polyhedraSublatticePalette === 'custom' ? 'twoHues' : general.polyhedraSublatticePalette;
    general.polyhedraSublatticeCustomFrom = from;
    general.polyhedraSublatticeCustom = sublatticePaletteColours(from, n);
    general.polyhedraSublatticePalette = 'custom';
    const select = /** @type {HTMLSelectElement | null} */ (ui?.paletteRow.querySelector('select') ?? null);
    if (select) select.value = 'custom';
  }
  // one entry per colour: as many as this structure has
  const custom = sublatticePaletteColours('custom', n);
  custom[c] = hex;
  general.polyhedraSublatticeCustom = custom;
  savePolyhedraColorPrefs();
  if (restylePolyhedraSublattice()) { requestRender(); notifyPolyhedraShownColors(); }
}

/** Reset of a swatch: colour c back to the palette Custom was copied from.
 *  Returns that colour (null when the palette is not Custom). */
function resetSublatticeColour(c) {
  if (general.polyhedraSublatticePalette !== 'custom' || !Array.isArray(general.polyhedraSublatticeCustom)) return null;
  const n = Math.max(c + 1, polyhedraSublatticeInfo()?.colours.length ?? 0);
  const hex = sublatticePaletteColours(general.polyhedraSublatticeCustomFrom ?? 'twoHues', n)[c];
  setSublatticeColour(c, hex);
  return hex;
}

/** Pick or drop sublattice (colour) c: the picked sublattices stay in
 *  colour, the rest is light. A pick, not a selection: nothing glows, and
 *  the selection (bar, Structure window) stays as it was. */
function toggleSublatticePick(c) {
  const pick = new Set(general.polyhedraSublatticePick);
  if (pick.has(c)) pick.delete(c); else pick.add(c);
  general.polyhedraSublatticePick = [...pick].sort((a, b) => a - b);
  pickNote(null);
  recolor();
  requestRender();
}

/** Hovering a legend row: that sublattice's polyhedra get the focus-peaking
 *  cyan edges (c null: none). */
function hoverSublattice(c) {
  if (setPolyhedraSublatticeHover(c)) requestRender();
}

/** The rest's settings changed (Tinted/Grey, face and line opacity). */
function restyleRest() {
  savePolyhedraColorPrefs();
  if (restylePolyhedraSublattice()) { requestRender(); notifyPolyhedraShownColors(); }
}

/** The controls' values from the settings (a session or share link can set
 *  them while the window stays built). */
function syncControlValues(sublattice) {
  const setValue = (id, value) => {
    const el = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (ui?.root.querySelector(`#${id}`));
    if (el && value != null && el.value !== String(value)) {
      el.value = String(value);
      el.dispatchEvent(new Event('cv-synced')); // labels that show the value follow (percentRow)
    }
  };
  if (ui.select.value !== general.polyhedraColor) {
    ui.select.value = general.polyhedraColor;
    ui.select.title = ui.select.selectedOptions[0]?.title ?? '';
  }
  setValue('polyhedraSublatticePalette', general.polyhedraSublatticePalette);
  setValue('polyhedraSublatticeRest', general.polyhedraSublatticeRest);
  setValue('polyhedraSublatticeRestFaces', Math.round(general.polyhedraSublatticeRestFaces * 100));
  setValue('polyhedraSublatticeRestLines', Math.round(general.polyhedraSublatticeRestLines * 100));
  setValue('polyhedraColorEdges', sublattice ? general.polyhedraSublatticeEdges : general.polyhedraColorEdges);
  // "Property" is the face colour: under Sublattice that is the sublattice's
  const prop = ui.edgesRow.querySelector('option[value="property"]');
  if (prop) prop.textContent = sublattice ? 'Sublattice colour' : 'Property';
}

function syncInfo() {
  if (!ui) return;
  const id = general.polyhedraColor;
  const sublattice = id === 'sublattice';
  const property = id && id !== 'style' && !sublattice;
  syncControlValues(sublattice);
  // display, not [hidden]: .control-row sets display: grid, which wins
  // over the attribute.
  const show = (el, on) => { el.style.display = on ? '' : 'none'; };
  show(ui.mapRow, property);
  show(ui.greyRow, property);
  show(ui.edgesRow, property || sublattice);
  show(ui.paletteRow, sublattice);
  show(ui.legend, sublattice);
  if (sublattice) syncSublatticeLegend();
  const picking = sublattice && !!polyhedraSublatticeInfo()?.picking;
  show(ui.pickActions, sublattice);
  show(ui.showAll, picking);
  if (!sublattice) {
    ui.pickWarn.hidden = true;
    setPolyhedraSublatticeHover(null);
  }
  show(ui.restRow, picking);
  show(ui.restFacesRow, picking);
  show(ui.restLinesRow, picking);
  const tilt = property && isOrientationProperty(id);
  show(ui.tiltRow, tilt);
  show(ui.matrix, tilt && general.polyhedraTiltFrame === 'matrix');
  syncMatrixNote();
  const auto = tilt && general.polyhedraTiltFrame === 'auto';
  show(ui.info, auto);
  if (auto) ui.info.textContent = describeAutoFrame();
  syncBar();
  syncRangeNote();
}

/** The two matrix rows used, as numbers (missing entries 0). */
function matrixRows() {
  const M = general.polyhedraTiltMatrix;
  return [0, 1].map((r) => [0, 1, 2].map((c) => Number(M?.[r]?.[c]) || 0));
}

/** Under the matrix: what the third axis is, or why the rows give no frame. */
function syncMatrixNote() {
  const note = ui?.matrix.querySelector('.cv-polyhedra-matrix-note');
  if (!note) return;
  const [u, v] = matrixRows();
  // Parallel (or zero) rows in a, b, c are parallel in Å too: no frame.
  const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const ok = Math.hypot(...cross) > 1e-9;
  note.textContent = ok
    ? 'Axis 2 is made orthogonal to axis 1, and axis 3 = axis 1 × axis 2: always right-handed. A left-handed set cannot be typed; to turn axis 3 round, swap rows 1 and 2 or negate one of them.'
    : 'Rows 1 and 2 are parallel or zero: no reference axes, so the tilts are not shown.';
  note.classList.toggle('cv-polyhedra-matrix-warn', !ok);
}

/**
 * The Matrix frame's input. Only two axes are typed (rows in terms of a, b,
 * c, as in the lattice transformation): the reference frame takes axis 1,
 * makes axis 2 orthogonal to it and sets axis 3 = axis 1 × axis 2
 * (cellReferenceFrame), so a typed third row would be ignored — it is shown
 * as computed instead. The stored matrix keeps three rows; the third is
 * left as it is.
 */
function matrixInput() {
  const table = document.createElement('table');
  table.className = 'lsc-transform-table';
  table.id = 'polyhedraTiltMatrix';
  table.title = 'Reference axes 1 and 2 as rows, in terms of the cell vectors a, b, c (as the lattice transformation); axis 3 is their cross product';
  const head = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const text of ['', 'a', 'b', 'c']) {
    const th = document.createElement('th');
    th.className = 'cv-polyhedra-matrix-head';
    th.textContent = text;
    hr.appendChild(th);
  }
  head.appendChild(hr);
  table.appendChild(head);
  const body = document.createElement('tbody');
  const M = general.polyhedraTiltMatrix;
  const rowLabel = (text) => {
    const th = document.createElement('th');
    th.scope = 'row';
    th.className = 'cv-polyhedra-matrix-head';
    th.textContent = text;
    return th;
  };
  for (let r = 0; r < 2; r++) {
    const tr = document.createElement('tr');
    tr.appendChild(rowLabel(`Axis ${r + 1}`));
    for (let c = 0; c < 3; c++) {
      const td = document.createElement('td');
      td.className = 'lsc-transform-cell';
      const input = document.createElement('input');
      input.type = 'number';
      input.step = '0.5';
      input.className = 'lsc-transform-input';
      input.id = `polyhedraTiltMatrix_${r}_${c}`;
      input.setAttribute('aria-label', `Tilt axis ${r + 1}, component along ${'abc'[c]}`);
      input.value = String(M?.[r]?.[c] ?? (r === c ? 1 : 0));
      input.addEventListener('change', () => {
        const next = general.polyhedraTiltMatrix.map((row) => [...row]);
        const v = Number(input.value);
        next[r][c] = Number.isFinite(v) ? v : 0;
        general.polyhedraTiltMatrix = next;
        // New axes: the values mean something else, so fit the range
        // again, as a change of Tilt axes does.
        general.polyhedraColorMin = null;
        general.polyhedraColorMax = null;
        savePolyhedraColorPrefs();
        recolor();
      });
      td.appendChild(input);
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  const tr = document.createElement('tr');
  tr.appendChild(rowLabel('Axis 3'));
  const td = document.createElement('td');
  td.colSpan = 3;
  td.className = 'lsc-transform-cell cv-polyhedra-matrix-computed';
  td.id = 'polyhedraTiltMatrixAxis3';
  td.textContent = 'axis 1 × axis 2 (computed)';
  tr.appendChild(td);
  body.appendChild(tr);
  table.appendChild(body);
  const note = document.createElement('div');
  note.className = 'cv-polyhedra-mode-note cv-polyhedra-matrix-note';
  const wrap = document.createElement('div');
  wrap.className = 'lsc-transform-matrix-container';
  wrap.append(table, note);
  return wrap;
}

/**
 * Build the Colour section into `container` (the Polyhedra window body). A
 * rebuild (structure switch) replaces the previous one; the bar's layout
 * carries over.
 * @param {HTMLElement} container
 */
export function buildPolyhedraColorControls(container) {
  removeBar();
  const root = document.createElement('div');
  root.id = 'polyhedraColorSection';
  root.className = 'cv-polyhedra-color-section';
  root.appendChild(makeSectionHeadline('Colour'));
  const byRow = selectRow('polyhedraColorBy', 'Colour by', COLOR_BY, general.polyhedraColor, (value) => {
    general.polyhedraColor = value;
    general.polyhedraColorMin = null; // fit the new property's range
    general.polyhedraColorMax = null;
    savePolyhedraColorPrefs();
    recolor();
  });
  root.appendChild(byRow);
  const mapRow = selectRow('polyhedraColorMap', 'Colour map', COLOR_MAPS, general.polyhedraColorMap || 'auto', (value) => {
    general.polyhedraColorMap = value;
    savePolyhedraColorPrefs();
    recolor();
  });
  mapRow.title = 'Automatic: a diverging map centred at 0 for the tilts, Viridis otherwise';
  root.appendChild(mapRow);
  const greyRow = createToggleRow({
    id: 'polyhedraColorGreyOthers',
    label: 'Grey the rest',
    checked: general.polyhedraColorGreyOthers !== false,
    onChange: (checked) => {
      general.polyhedraColorGreyOthers = checked;
      savePolyhedraColorPrefs();
      recolor();
    },
  }).row;
  greyRow.title = 'Polyhedra the property does not apply to (cages for the distortions, CN 8 for the tilts) in grey; off: in their style colour';
  root.appendChild(greyRow);
  // One Edges row, two settings: a property's (grey by default) and
  // Sublattice's (the style's, black by default); syncInfo shows the active one.
  const edgesRow = selectRow('polyhedraColorEdges', 'Edges', EDGE_MODES, general.polyhedraColorEdges || 'grey', (value) => {
    if (general.polyhedraColor === 'sublattice') general.polyhedraSublatticeEdges = value;
    else general.polyhedraColorEdges = value;
    savePolyhedraColorPrefs();
    recolor();
  });
  edgesRow.title = 'Edge colour of the coloured polyhedra (Sublattice keeps its own: the style\'s by default)';
  root.appendChild(edgesRow);
  const paletteRow = selectRow('polyhedraSublatticePalette', 'Colours', SUBLATTICE_PALETTE_OPTIONS,
    general.polyhedraSublatticePalette || 'twoHues', (value) => {
      general.polyhedraSublatticePalette = value;
      savePolyhedraColorPrefs();
      recolor();
    });
  paletteRow.title = 'The colours of the sublattices. Two hues: a dark and a light shade per hue, so a layer of two sublattices is a checkerboard of one hue. Colour maps: sampled to one colour per sublattice. A palette with fewer colours than sublattices adds lighter and darker shades';
  root.appendChild(paletteRow);
  const legend = document.createElement('div');
  legend.id = 'polyhedraSublatticeLegend';
  legend.className = 'cv-polyhedra-sublattice-legend';
  // the rows come and go (rebuilt on every recolour): the hover ends when
  // the pointer leaves the list, not a row
  legend.addEventListener('mouseleave', () => hoverSublattice(null));
  root.appendChild(legend);
  const pickActions = document.createElement('div');
  pickActions.className = 'cv-polyhedra-pick-actions';
  const fromSelection = document.createElement('button');
  fromSelection.type = 'button';
  fromSelection.id = 'polyhedraSublatticeFromSelection';
  fromSelection.className = 'btn-mini';
  fromSelection.textContent = 'From selection';
  fromSelection.title = 'Keep the selected polyhedra (double-click one in the view; Shift+double-click adds more) as they are and draw the rest light';
  fromSelection.addEventListener('click', pickFromSelection);
  const showAll = document.createElement('button');
  showAll.type = 'button';
  showAll.id = 'polyhedraSublatticeShowAll';
  showAll.className = 'btn-mini';
  showAll.textContent = 'Show all';
  showAll.title = 'Drop the pick: every polyhedron in its colour again';
  showAll.addEventListener('click', clearSublatticePick);
  pickActions.append(fromSelection, showAll);
  root.appendChild(pickActions);
  const pickWarn = document.createElement('div');
  pickWarn.id = 'polyhedraSublatticePickWarn';
  pickWarn.className = 'pi-warn';
  pickWarn.setAttribute('role', 'note');
  pickWarn.hidden = true;
  root.appendChild(pickWarn);
  const restRow = selectRow('polyhedraSublatticeRest', 'The rest', SUBLATTICE_RESTS,
    general.polyhedraSublatticeRest || 'tinted', (value) => {
      general.polyhedraSublatticeRest = value;
      restyleRest();
    });
  restRow.title = 'How the sublattices that are not picked are drawn';
  root.appendChild(restRow);
  const restFacesRow = percentRow('polyhedraSublatticeRestFaces', 'Faces', general.polyhedraSublatticeRestFaces, (v) => {
    general.polyhedraSublatticeRestFaces = v;
    restyleRest();
  });
  restFacesRow.title = 'Face opacity of the sublattices that are not picked';
  root.appendChild(restFacesRow);
  const restLinesRow = percentRow('polyhedraSublatticeRestLines', 'Lines', general.polyhedraSublatticeRestLines, (v) => {
    general.polyhedraSublatticeRestLines = v;
    restyleRest();
  });
  restLinesRow.title = 'Edge opacity of the sublattices that are not picked';
  root.appendChild(restLinesRow);
  const tiltRow = selectRow('polyhedraTiltFrame', 'Tilt axes', TILT_FRAMES, general.polyhedraTiltFrame, (value) => {
    general.polyhedraTiltFrame = value;
    general.polyhedraColorMin = null;
    general.polyhedraColorMax = null;
    savePolyhedraColorPrefs();
    recolor();
  });
  tiltRow.title = 'The reference axes of the tilts and the total rotation. Automatic: per polyhedron type, the mean orientation of its polyhedra (the untilted pseudo-cubic axes in any cell setting)';
  root.appendChild(tiltRow);
  const matrix = matrixInput();
  root.appendChild(matrix);
  const info = document.createElement('div');
  info.id = 'polyhedraTiltAutoInfo';
  info.className = 'cv-polyhedra-mode-note';
  root.appendChild(info);
  const barHost = document.createElement('div');
  barHost.className = 'cv-polyhedra-color-bar';
  root.appendChild(barHost);
  const rangeNote = document.createElement('div');
  rangeNote.id = 'polyhedraColorRangeNote';
  rangeNote.className = 'cv-polyhedra-mode-note';
  root.appendChild(rangeNote);
  container.appendChild(root);
  const select = /** @type {HTMLSelectElement} */ (byRow.querySelector('select'));
  ui = {
    root, select, mapRow, greyRow, edgesRow, tiltRow, matrix, info, barHost, rangeNote, paletteRow, legend,
    restRow, restFacesRow, restLinesRow, pickActions, showAll, pickWarn,
  };
  syncInfo();
}

/** The section's window is gone: drop the bar with it. */
export function removePolyhedraColorControls() {
  removeBar();
  ui = null;
}

/** The Polyhedra window was taken out of the sidebar: the colouring goes
 *  with it — back to Style (the style colours), no bar. */
export function resetPolyhedraColoring() {
  if (general.polyhedraColor !== 'style') {
    general.polyhedraColor = 'style';
    general.polyhedraColorMin = null;
    general.polyhedraColorMax = null;
    savePolyhedraColorPrefs();
    updatePolyhedraColors();
  }
  // the shelved window keeps its content: show it at Style
  if (ui) {
    ui.select.value = 'style';
    ui.select.title = ui.select.selectedOptions[0]?.title ?? '';
  }
  syncInfo();
  removeBar();
}

onFeatureStoreChange((id, inSidebar) => {
  if (id === 'polyhedra' && !inSidebar) resetPolyhedraColoring();
});

// A rebuild recomputed the property (and the automatic frame); the render
// module fitted a new range. Keep the bar and the frame line in step.
document.addEventListener('crysviz:polyhedra-rebuilt', () => {
  if (ui && !ui.root.isConnected) { removePolyhedraColorControls(); return; }
  syncInfo();
});
document.addEventListener('crysviz:polyhedra-color-range', syncRange);

/** For tests: the live bar (or null). */
export function polyhedraColorBar() {
  return colorBar;
}
