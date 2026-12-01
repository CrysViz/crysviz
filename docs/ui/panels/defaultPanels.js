// Default panel registrations: thin adapters that map the existing panel
// builders onto the unified panel/window system. All per-panel wiring for the
// migration is concentrated here; the builders themselves only need to build
// into the panel body they are given.

import { registerPanel, resetAllPanels, refreshPanelAvailability, revealPanel, getPanelPref, setPanelPref, setForcedIconMode } from './PanelManager.js';
import { handleStructurePanelToggle, setStructurePanelOpen } from '../StructureInfoPanel/General.js';
import { general, fileBrowser, structureShip } from '../../state/store.js';
import { clearLocalData } from '../../state/structurePrefs.js';
import { buildKeepStructuresSettings } from '../KeepStructures.js';
import { isExperimentalMode } from '../../debug/experimentalMode.js';
import { initFileListResize } from '../FileBrowswerPanel.js';
import { updateForces, removeForces, updateSpins, removeSpins, updateField, toggleFieldVisibility, setPolyEdgeWidth, requestRender, setAxisStepButtonsMode } from '../../render/index.js';
import { addCameraPanel } from '../CameraPanel.js';
import { initAxisStepAngle, axisStepMenuItem } from '../AxisStepAngle.js';
import { addColorPanel } from '../ColorPanel.js';
import { collapseAllAtomExpansions } from '../WindowAndSceneControls.js';
import { updateForceSpinWarning } from '../ForceSpinWarningBanner.js';
import { addTrajectoryPlayer, removeTrajectoryPlayer, isLivePlotActive } from '../TrajectoryPanel.js';
import { addComparisonOverlayPanel, removeComparisonOverlayPanel } from '../ComparisonOverlayPanel.js';
import { addForcePanel, removeForcePanel } from '../ForcePanel.js';
import { addSpinPanel, removeSpinPanel } from '../SpinPanel.js';
import { addFieldPanel, removeFieldPanel, fieldBrowser } from '../FieldPanel.js';
import { addPlanesPanel, removePlanesPanel, setPlanesVisible, planesData } from '../PlanesPanel.js';
import { addBondPanel, removeBondPanel } from '../BondPanel.js';
import { createToggleRow } from '../ToggleSwitch.js';
import { addLatticeAndSupercellPanel, removeLatticeAndSupercellPanel } from '../LatticeSupercellPanel.js';
import { addPolyhedraPanel, removePolyhedraPanel } from '../PolyhedraPanel.js';
import { createPolyhedraSearchRow } from '../PolyhedraSearchControl.js';
import { addMoyoPanel } from '../BackendPanel/MoyoWASM.js';
import { addEOSPanel, removeEOSPanel, eosWindowOpened } from '../EOSPanel.js';
import { addEOSPlotsPanel, removeEOSPlotsPanel } from '../EOSPlotsPanel.js';
import { addLatticeAnalysisPanel, removeLatticeAnalysisPanel, latticeAnalysisAvailable } from '../LatticeAnalysisPanel.js';
import { addLatticePlotsPanel, removeLatticePlotsPanel } from '../LatticePlotsPanel.js';
import { addFileStructureSummary } from '../FileStructureSummary.js';
import { addDummySplitPanel, removeDummySplitPanel } from '../DummySplitPanel.js';
import { addLandscapePanel, removeLandscapePanel, addLandscapePlotsPanel, removeLandscapePlotsPanel } from '../LandscapePanel.js';
import { addPhononPanel, removePhononPanel } from '../PhononPanel.js';
import { addPhononPlotsPanel, removePhononPlotsPanel } from '../PhononPlotsPanel.js';
import { phononAvailable } from '../../phonon/phononSession.js';
import { buildCustomUserSettingsPanel } from '../CustomUserSettingsPanel.js';
import { makeSectionHeadline } from './sectionHeadline.js';
import { buildMeasurementSettings, buildAtomLabelSettings } from '../MeasurementSettingsPanel.js';
import { createFeatureLockSwitch } from '../FeatureLockModule.js';
import { setCifErrorsShown } from '../CifErrorsDisplay.js';
import { structureHasFractionalOccupancy } from '../DisorderWarningBanner.js';
import { addFocusRegionsPanel, removeFocusRegionsPanel } from '../FocusRegionsPanel.js';
import { isDebugMode } from '../../debug/debugMode.js';
import { registerDebugPanel } from '../DebugPanel.js';
import { buildShowroomPanel, onShowroomClosed, SHOWROOM_PANEL_ID } from '../ShowroomPanel.js';

import { getFontScale, setFontScale, FONT_SCALE_MIN, FONT_SCALE_MAX } from '../FontScaleModule.js';
import {
  trajectoryMemoryGiB, TRAJECTORY_MEMORY_MIN_GIB, TRAJECTORY_MEMORY_MAX_GIB, TRAJECTORY_MEMORY_STEP_GIB,
} from '../TrajectoryMemoryLimit.js';
import { setBackgroundDotVisible, createBackgroundSwatch } from '../BackgroundPicker.js';
import { isPotentialCaveatCollapsed, setPotentialCaveatCollapsed, onPotentialChange } from '../../atomistic/potentialNotice.js';

// ---- static-row adoption ------------------------------------------------------
//
// The visibility toggles and size sliders are static <label> rows in the
// hidden #structureControls staging block, wired once by ControlsWiring.js.
// Feature windows adopt "their" rows into the top of their body; rebuild
// panels must stash them back before their body is cleared on rebuild, or the
// rows (and their listeners) would be destroyed.

/** Move the rows containing the given input ids into a .toggle_group at the
 *  top of the panel body (or appended, with atTop=false). Works for checkbox
 *  rows and bare slider labels. */
function adoptStaticRows(body, inputIds, atTop = true) {
  const group = document.createElement('div');
  group.className = 'toggle_group';
  for (const id of inputIds) {
    const input = document.getElementById(id);
    const row = input && input.closest('label');
    if (row) group.appendChild(row);
  }
  if (atTop) body.insertBefore(group, body.firstChild);
  else body.appendChild(group);
}

/** Adopt two static rows (a show-toggle and its width slider) onto ONE line. */
function makeAdoptedPairRow(toggleId, sliderId) {
  const pair = document.createElement('div');
  pair.className = 'control-row-pair';
  for (const id of [toggleId, sliderId]) {
    const input = document.getElementById(id);
    const row = input && input.closest('label');
    if (row) pair.appendChild(row);
  }
  return pair;
}

/** "Polyhedra Edge Width" slider row in the same idiom as the static size
 *  sliders (label text + live value span above a full-width range input). */
function makePolyEdgeSliderRow() {
  const label = document.createElement('label');
  label.append('Polyhedra Edge Width: ');
  const value = document.createElement('span');
  value.className = 'slider-value';
  value.textContent = String(general.polyEdgeWidth);
  label.appendChild(value);
  const input = document.createElement('input');
  input.type = 'range';
  input.id = 'polyEdgeWidth';
  input.min = '0'; // 0 = no edges
  input.max = '10';
  input.step = '0.5';
  input.value = String(general.polyEdgeWidth);
  input.addEventListener('input', () => {
    value.textContent = input.value;
    setPolyEdgeWidth(parseFloat(input.value));
    requestRender();
  });
  label.appendChild(input);
  return label;
}

/** A bordered box (styles.css .panel-section) grouping one section's
 *  headline + controls — used by the Visual panel, whose several stacked
 *  sections otherwise read as one long undifferentiated list (the Cell &
 *  Supercell panel applies the same .panel-section class directly).
 *  `id`, if given, lets a sub-builder (addColorPanel/addCameraPanel)
 *  target this box directly instead of appending to the shared body. */
function makePanelSection(title, id) {
  const section = document.createElement('div');
  section.className = 'panel-section';
  if (id) section.id = id;
  section.appendChild(makeSectionHeadline(title));
  return section;
}

/** Return adopted rows to the staging block (called from onDestroyContent,
 *  before the panel body is cleared). */
function stashStaticRows(inputIds) {
  const staging = document.querySelector('#structureControls .toggle_group')
    || document.getElementById('structureControls');
  if (!staging) return;
  for (const id of inputIds) {
    const input = document.getElementById(id);
    const row = input && input.closest('label');
    if (row) staging.appendChild(row);
  }
}

// (The size sliders and the cell/axes visibility toggles live in the Visual
// window; feature windows keep only their feature-specific rows. The Neighbour
// Bonds toggle lives in the Features window, next to Show Bonds.)
const CELL_ROWS = ['showPeriodic'];
const FEATURE_STATIC_ROWS = ['showAtoms', 'showBonds', 'showCharges', 'PBCBondToggle',
  'completeFragmentsToggle', 'showPolyhedra', 'completePolyhedraToggle'];

// ---- Features window toggle rows ---------------------------------------------

/** The static toggle row (label) containing the given input id, detached from
 *  the staging block. Returns null if absent. */
function detachStaticRow(inputId) {
  const input = document.getElementById(inputId);
  return input ? input.closest('label') : null;
}

/** Build a checkbox toggle row matching the static ones (toggle_styles.css). */
function makeToggleRow(id, labelText, checked, onChange) {
  return createToggleRow({ id, label: labelText, checked, onChange }).row;
}

/** Build the Features window body: master show-toggles for each feature, in a
 *  single toggle group. Static rows (atoms/bonds/polyhedra/complete) are moved
 *  from the staging block; the rest are new toggles driving the same state the
 *  in-panel toggles used to. */
function buildFeaturesBody(body) {
  const group = document.createElement('div');
  group.className = 'toggle_group';
  group.appendChild(createFeatureLockSwitch());

  const showAtoms = detachStaticRow('showAtoms');
  if (showAtoms) group.appendChild(showAtoms);

  const showBonds = detachStaticRow('showBonds');
  if (showBonds) group.appendChild(showBonds);

  // Wired in ControlsWiring.js (general.showCharges + rebuildChargeBadges());
  // this row just never made it out of the staging block into the actual
  // Features window, so the toggle existed but was permanently unreachable.
  const showCharges = detachStaticRow('showCharges');
  if (showCharges) group.appendChild(showCharges);

  const neighbourBonds = detachStaticRow('PBCBondToggle');
  if (neighbourBonds) group.appendChild(neighbourBonds);

  const completeFragments = detachStaticRow('completeFragmentsToggle');
  if (completeFragments) group.appendChild(completeFragments);

  // Turning a master toggle on re-greys/un-greys its feature panel; on ON it
  // also reveals that panel (restores a shrunk title bar + expands the body)
  // so the feature reappears rather than lingering as a greyed handle.
  const onToggle = (panelId, on) => {
    refreshPanelAvailability();
    if (on) revealPanel(panelId);
  };

  group.appendChild(makeToggleRow('showForcesToggle', 'Show Forces', !!general.forcesActive, (on) => {
    general.forcesActive = on;
    if (on && fileBrowser.selectedStructure?.forces?.length) updateForces(general.forceScale ?? 1.0);
    else removeForces();
    onToggle('forces', on);
    updateForceSpinWarning();
  }));

  group.appendChild(makeToggleRow('showSpinsToggle', 'Show Spins', !!general.spinsActive, (on) => {
    general.spinsActive = on;
    if (on && fileBrowser.selectedStructure?.spins?.length) updateSpins(general.spinScale ?? 1.0);
    else removeSpins();
    onToggle('spins', on);
    updateForceSpinWarning();
  }));

  // Show Polyhedra and, on the same line, right-aligned, the Fast | Auto |
  // Advanced polyhedra search (what runs now is in its tooltip). A wrapper,
  // not the <label> itself, holds the control, so a click on the control
  // never toggles the checkbox; on a very narrow window the control wraps
  // under the label (toggle_styles.css .cv-poly-toggle-line). The Bond
  // breaking tolerance lives in the Polyhedra window (PolyhedraPanel.js).
  const showPolyhedra = detachStaticRow('showPolyhedra');
  const polyLine = document.createElement('div');
  polyLine.className = 'cv-poly-toggle-line';
  polyLine.id = 'showPolyhedraLine';
  if (showPolyhedra) polyLine.appendChild(showPolyhedra);
  polyLine.appendChild(createPolyhedraSearchRow());
  group.appendChild(polyLine);

  const completePolyhedra = detachStaticRow('completePolyhedraToggle');
  if (completePolyhedra) group.appendChild(completePolyhedra);

  group.appendChild(makeToggleRow('showFieldToggle', 'Show Volumetric Field', general.fieldActive !== false, (on) => {
    general.fieldActive = on;
    if (fieldBrowser.selectedField) {
      fieldBrowser.selectedField.isVisible = on;
      toggleFieldVisibility(on);
      updateField();
    }
    onToggle('field', on);
  }));

  group.appendChild(makeToggleRow('showPlanesMasterToggle', 'Show Planes', planesData.showPlanes !== false, (on) => {
    setPlanesVisible(on);
    onToggle('planes', on);
  }));

  // The standard uncertainties read from a CIF (offered when one is loaded,
  // ui/CifSymmetryLoad.js), written after measured lengths and angles, in the
  // measurement labels and the inspectors: 2.3456(12) Å. Off hides them;
  // nothing is lost, on brings them back.
  const cifErrorsRow = makeToggleRow('showCifErrorsToggle', 'Show CIF Errors', general.showCifErrors !== false,
    (on) => setCifErrorsShown(on));
  cifErrorsRow.title = 'Write measured lengths and angles with the standard uncertainty (s.u.) the CIF gives, e.g. 2.3456(12) Å. Read when the CIF is loaded.';
  group.appendChild(cifErrorsRow);

  body.appendChild(group);

  // The moved static toggles (Show Bonds / Show Polyhedra) also grey/reveal
  // their feature panel; a second listener runs alongside ControlsWiring's own
  // onchange handler (which does the scene update).
  for (const [id, panelId] of [['showBonds', 'bonds'], ['showPolyhedra', 'polyhedra']]) {
    const cb = document.getElementById(id);
    if (cb) cb.addEventListener('change', () => onToggle(panelId, cb.checked));
  }
}

/** The selected row is a multi-frame trajectory (Trajectory window, and its
 *  feature-store suggestion). */
function trajectoryAvailable() {
  const container = structureShip.container[fileBrowser.selectedRowIndex];
  return !!container && container.structures.length > 1;
}

/** A per-atom vector list with any non-zero entry (parsers fill a structure
 *  without magnetic data with zero moments, which is no reason to suggest
 *  the Spins window). */
function hasNonZero(list) {
  if (!Array.isArray(list)) return false;
  return list.some((entry) => {
    // Spin entries are { rawVector, scaling, color } (io/outcarParse.js).
    const v = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry.rawVector : entry;
    return Array.isArray(v) ? v.some((x) => Number(x) !== 0) : v != null && Number(v) !== 0;
  });
}

/** The selected structure carries volumetric data. Gates on the CATALOG
 *  having entries, not on `fields` being non-empty: a WAVECAR's `fields` array
 *  is empty by design — its bands exist but none is expanded until the user
 *  asks — and gating on it would hide the only panel from which a band can be
 *  loaded. */
function fieldDataAvailable() {
  const container = fileBrowser.selectedStructure?.volumetricFields;
  return (container?.catalog?.nodes?.length ?? 0) > 0;
}

export function registerDefaultPanels() {
  // ---- debug window: only with ?debug on the URL ----------------------------
  // Registered first so it lands in the side dock before the tabbed windows
  // that default there; it is placed by `order`, so this is not load-bearing.
  if (isDebugMode()) registerDebugPanel();

  // ---- floating trio: measure / view / structure info -----------------------

  registerPanel({
    id: 'measure',
    title: 'Measure',
    keywords: ['distance', 'angle', 'hide atoms', 'restore atoms', 'ruler'],
    lifecycle: 'persistent',
    infoMd: './data/measureInfo.md',
    compactIcon: './data/icons/tool-icon.svg',
    compactLabel: 'Toggle Measurement Tools',
    compactAnchor: { right: 20, top: 20 }, // fixed anchor: top of the compact stack
    buildContent(body) {
      // Reparent the statically-defined toolbar (wired earlier by
      // MeasurementToolbar.js; moving the nodes preserves listeners and ids).
      const el = document.getElementById('measurementTools');
      if (el) body.appendChild(el);
    },
    // right: 20 — the toolbar's right edge lines up with the Structure window
    // (also right: 20) below it.
    defaults: { dock: false, anchor: { right: 20, top: 20 }, collapsed: false },
  });

  registerPanel({
    id: 'view',
    title: 'View',
    keywords: ['camera', 'axis', 'rotate', 'reset view', 'orientation'],
    lifecycle: 'persistent',
    infoMd: './data/viewInfo.md',
    compactIcon: './data/icons/camera-icon.svg',
    compactLabel: 'Toggle Camera Tools',
    compactStackAfter: 'measure', // dynamic anchor: pinned below Measure's live height
    buildContent(body) {
      const el = document.getElementById('cameraTools');
      if (el) body.appendChild(el);
    },
    // Radio-style choices for the View window's step-rotate arrows, then the
    // step angle they turn by (ui/AxisStepAngle.js).
    menuSections: () => {
      const current = getPanelPref('axisStepButtons');
      const mode = current === 'on' || current === 'off' ? current : 'longpress';
      return [{
        title: 'Stepwise buttons',
        items: [
          ...[
            { label: 'On', value: 'on' },
            { label: 'Off', value: 'off' },
            { label: 'Long press', value: 'longpress' },
          ].map(({ label, value }) => ({
            label,
            checked: mode === value,
            onSelect: () => {
              setPanelPref('axisStepButtons', value);
              setAxisStepButtonsMode(value);
            },
          })),
          axisStepMenuItem(),
        ],
      }];
    },
    // Base position (dock hidden) clears the dock-unhide menu button
    // (#mobileMenuToggle: left 12px + 58px wide) with the same 12px margin the
    // button keeps to the screen edge. While the dock occupies that column the
    // window is displaced to sit just right of it.
    defaults: { dock: false, anchor: { left: 82, top: 20 }, collapsed: false },
  });
  // setupScene wired the handlers earlier under the default mode; apply the
  // stored preference now that panel preferences have been loaded.
  setAxisStepButtonsMode(getPanelPref('axisStepButtons'));
  // ...and the stored step angle, with the toolbar field that edits it.
  initAxisStepAngle();
  // Same for the collapsed-bar handle style (Settings > "Always show small
  // drag handles") — a body class the CSS keys off.
  document.body.classList.toggle('cv-small-drag-handles', !!getPanelPref('smallDragHandles'));
  // ...and for the on-canvas background picker, which has to be applied even
  // if the Visual window carrying its toggle is never opened.
  setBackgroundDotVisible(!!getPanelPref('backgroundDot'));
  // Same for the measurement-toolbar labels — the Measure window shows the
  // icon-only buttons regardless of whether the Visual window is ever built.
  document.getElementById('measurementTools')
    ?.classList.toggle('show-tool-labels', !!getPanelPref('measureToolLabels'));

  registerPanel({
    id: 'info',
    title: 'Structure',
    keywords: ['formula', 'composition', 'atoms', 'wyckoff', 'elements'],
    lifecycle: 'persistent',
    infoMd: './data/structureInfo.md',
    // Unfolding this window in place fills a phone screen, so below the
    // compact breakpoint it moves into the side dock as a bottom sheet and is
    // raised by a round icon parked where the floating window used to sit.
    compactHome: {
      side: 'bottom',
      icon: './data/icons/info-icon.svg',
      label: 'Toggle Structure Info',
      anchor: { right: 20, bottom: 20 },
    },
    onCollapse() { collapseAllAtomExpansions(); },
    buildContent(body) {
      // Fixed width while floating, so the panel doesn't shrink-wrap to
      // whichever tab (Atoms/Bonds/Poly/Wyckoff) is currently widest and
      // visibly resize on tab switches. The width itself, and the docked
      // override that lets the body follow the dock's width instead, live in
      // styles/structureInfoPanel.css.
      body.classList.add('si-panel-body');

      // Adopt the formula header box (+/− expandable) and the composition
      // details it controls; wire the header (the old inline-script behavior).
      const el = document.getElementById('structureInfoContent');
      if (!el) return;
      body.appendChild(el);
      const toggle = document.getElementById('structureToggle');
      if (toggle) {
        toggle.addEventListener('click', handleStructurePanelToggle);
        toggle.addEventListener('keydown', (e) => {
          // Space is reserved globally as a keyboard-shortcut modifier
          // (ui/KeyboardShortcuts.js) — Enter alone toggles the formula box.
          if (e.key === 'Enter') {
            e.preventDefault();
            handleStructurePanelToggle();
          }
        });
      }
    },
    defaults: { dock: false, anchor: { right: 20, bottom: 20 }, collapsed: false },
  });

  // A restored share URL may ask for the formula box to start open
  // (utils/shareutils.js runs before the panels exist and leaves a marker).
  const comp = document.getElementById('composition');
  if (comp && comp.dataset.restoreOpen === '1') {
    delete comp.dataset.restoreOpen;
    setStructurePanelOpen(true);
  }

  // ---- docked panels ---------------------------------------------------------

  registerPanel({
    id: 'backend',
    title: 'Atomistic',
    store: { category: 'Simulation', blurb: 'Relaxation and molecular dynamics with machine-learned potentials: NEP and PET-MAD in your browser, or models on your own ASE server.' },
    keywords: ['relax', 'relaxation', 'md', 'molecular dynamics', 'nep', 'pet-mad', 'ase', 'mace', 'calculator', 'potential', 'simulation'],
    lifecycle: 'persistent',
    infoMd: './data/backendInfo.md',
    // Interatomic potentials/ML force fields need one definite species per
    // site (see DisorderWarningBanner.js) — grey the whole panel out for a
    // fractionally occupied structure instead of letting Relax/MD look usable
    // and only fail once clicked.
    available() { return !structureHasFractionalOccupancy(); },
    buildContent(body) {
      // Adopt the backend mode selector (Relax/MD) and the calc panel the
      // modes build into. (#uploadSection starts inside this group in the
      // HTML but is adopted by the Files panel.)
      const group = document.getElementById('backendControlGroup');
      if (group) body.appendChild(group);
    },
    defaults: { dock: 'left', order: -10, collapsed: true },
  });

  registerPanel({
    id: 'files',
    title: 'Files',
    keywords: ['upload', 'open', 'load', 'paste', 'download', 'export', 'save', 'poscar', 'cif', 'outcar'],
    lifecycle: 'persistent',
    infoMd: './data/uploadInfo.md',
    buildContent(body) {
      // Adopt the statically-defined upload section (file/paste tabs) and the
      // structure table (moving preserves listeners and ids). The upload
      // section stays visible in every mode (upload/paste/download are always
      // available from the Files panel).
      const upload = document.getElementById('uploadSection');
      if (upload) body.appendChild(upload);
      const table = document.getElementById('structureTablePanel');
      if (table) body.appendChild(table);
      initFileListResize();
      // (The Share button lives in #uploadSection's action row and moves with
      // it; see ShareModule.createShareButton.)
      // The selected structure's lattice / positions / Wyckoff positions,
      // copyable, with its own ✎ (ui/FileStructureSummary.js).
      addFileStructureSummary(body);
    },
    defaults: { dock: 'left', order: -20, collapsed: false, barCollapsed: true },
  });

  registerPanel({
    id: 'features',
    title: 'Features',
    store: { category: 'Display', essential: true, blurb: 'Master switches for atoms, bonds, charges, forces, spins, polyhedra, fields and planes.' },
    keywords: ['show', 'hide', 'toggle', 'visibility', 'lock'],
    lifecycle: 'persistent',
    hiddenUntilStructure: true,
    infoMd: './data/analysisInfo.md',
    buildContent: buildFeaturesBody,
    onDestroyContent() { stashStaticRows(FEATURE_STATIC_ROWS); },
    defaults: { dock: 'left', order: 2, collapsed: false },
  });

  //
  // Feature panels are lifecycle 'rebuild': their content is built lazily on
  // first expand and rebuilt when the selected structure changes. Each is
  // greyed out (available()=false) when its structure lacks the data OR its
  // "Show ..." master toggle in the Features window is off.

  registerPanel({
    id: 'trajectory',
    title: 'Trajectory',
    store: { category: 'Analysis', blurb: 'Play relaxations and MD runs back frame by frame.', suggest: () => trajectoryAvailable() },
    keywords: ['player', 'play', 'animation', 'frames', 'steps', 'outcar', 'md', 'movie'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/trajectoryInfo.md',
    available() {
      // Available for a multi-frame trajectory, OR while a live MD/relax run is
      // streaming (the MD container starts with one seed frame, so this is what
      // makes the panel pop up immediately for live feedback).
      if (isLivePlotActive()) return true;
      return trajectoryAvailable();
    },
    buildContent(body) { addTrajectoryPlayer(body.id); },
    onDestroyContent() { removeTrajectoryPlayer(); },
    // Main dock, but directly above Atomistic (order -10) rather than down at
    // 10 with the feature panels: this is the live MD/relax monitor, so it
    // belongs next to the controls that drive it instead of below a dozen
    // collapsed panels where it was easy to miss. Files (-20) stays on top.
    // A remembered layout still wins (registerPanel prefers `persisted.dock`
    // and the stored dock order), so moving it keeps your placement.
    defaults: { dock: 'left', order: -15, collapsed: true },
  });

  registerPanel({
    id: 'comparison',
    title: 'Structure Overlay & Comparison',
    store: { category: 'Structure', blurb: 'Overlay two structures, or compare them atom by atom.' },
    keywords: ['overlay', 'compare', 'difference', 'displacement'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/overlayInfo.md',
    // Available as soon as a structure is loaded (not gated on a comparison/
    // overlay structure already being chosen) — the panel hosts its own
    // "Enable ___" toggle and "please select a structure" error per tab.
    available() { return !!fileBrowser.selectedStructure; },
    buildContent(body) { addComparisonOverlayPanel(body); },
    onDestroyContent() { removeComparisonOverlayPanel(); },
    defaults: { dock: 'left', order: 20, collapsed: true },
  });

  registerPanel({
    id: 'forces',
    title: 'Forces',
    store: { category: 'Vectors & fields', blurb: 'Per-atom force arrows and their scale.', suggest: () => !!fileBrowser.selectedStructure?.forces?.length },
    keywords: ['force', 'arrows', 'vectors', 'outcar'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/forcesInfo.md',
    // Stays available even without force data: the window is where the user
    // enters/enables forces, so it must not grey out when a structure has none.
    available() { return true; },
    buildContent(body) {
      addForcePanel(body.id);
      // Re-apply the activation state after a rebuild (structure switch).
      if (general.forcesActive) {
        if (fileBrowser.selectedStructure?.forces?.length) updateForces(general.forceScale ?? 1.0);
        else removeForces();
      }
    },
    onDestroyContent() { removeForcePanel(); },
    defaults: { dock: 'left', order: 30, collapsed: true },
  });

  registerPanel({
    id: 'spins',
    title: 'Spins',
    store: { category: 'Vectors & fields', blurb: 'Magnetic-moment arrows and their scale.', suggest: () => hasNonZero(fileBrowser.selectedStructure?.spins) },
    keywords: ['spin', 'magnetic', 'moment', 'magnetisation', 'magnetization', 'arrows', 'mcif'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/spinsInfo.md',
    // Stays available even without spin data: the window is where the user
    // enters/enables spins, so it must not grey out when a structure has none.
    available() { return true; },
    buildContent(body) {
      addSpinPanel(body.id);
      if (general.spinsActive) {
        if (fileBrowser.selectedStructure?.spins?.length) updateSpins(general.spinScale ?? 1.0);
        else removeSpins();
      }
    },
    onDestroyContent() { removeSpinPanel(); },
    defaults: { dock: 'left', order: 40, collapsed: true },
  });

  registerPanel({
    id: 'field',
    title: 'Volumetric Field',
    store: { category: 'Vectors & fields', blurb: 'Isosurfaces of charge densities, ELF and wavefunctions (cube, CHGCAR, WAVECAR).', suggest: () => fieldDataAvailable() },
    keywords: ['volumetric', 'isosurface', 'chgcar', 'elfcar', 'wavecar', 'cube', 'charge density', 'elf', 'wavefunction'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/fieldInfo.md',
    available() {
      return fieldDataAvailable() && general.fieldActive !== false;
    },
    // Field meshes are managed by the Features "Show Volumetric Field" toggle
    // and the row/step switch logic (FileBrowswerPanel), not by panel teardown.
    buildContent(body) { addFieldPanel(body.id); },
    // The field list subscribes to its catalog: torn down with the window
    // (a structure without fields selected, its row deleted), or it kept the
    // last catalog — and its fields' grids — alive.
    onDestroyContent() { removeFieldPanel(); },
    defaults: { dock: 'left', order: 50, collapsed: true },
  });

  registerPanel({
    id: 'planes',
    title: 'Crystal Planes',
    store: { category: 'Display', blurb: 'Cut through the structure with crystallographic (hkl) planes.' },
    keywords: ['hkl', 'miller', 'cut', 'slice', 'slab', 'plane'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/planesInfo.md',
    available() { return !!fileBrowser.selectedStructure && planesData.showPlanes !== false; },
    buildContent(body) { addPlanesPanel(body.id); },
    onDestroyContent() { removePlanesPanel(); },
    defaults: { dock: 'left', order: 60, collapsed: true },
  });

  registerPanel({
    id: 'bonds',
    title: 'Bonds',
    store: { category: 'Display', blurb: 'Bond length ranges per element pair, bond colours and bond histograms.' },
    keywords: ['bond length', 'cutoff', 'histogram', 'coordination number', 'neighbours', 'neighbors'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/bondsInfo.md',
    available() { return !!fileBrowser.selectedStructure && general.showBonds !== false; },
    buildContent(body) {
      addBondPanel(body.id);
    },
    // The histogram windows (Bond Length / Coordination Number —
    // AnalysisPanels/*.js) are deliberately NOT torn down here: they are
    // independent windows kept live across structure switches by
    // refreshBondLengthHistogram/refreshCoordinationHistogram after every
    // rebuildBonds.
    onDestroyContent() { removeBondPanel(); },
    defaults: { dock: 'left', order: 70, collapsed: true },
  });

  registerPanel({
    id: 'cell',
    title: 'Cell & Supercell',
    store: { category: 'Structure', essential: true, blurb: 'Lattice vectors, supercells and lattice transformations.' },
    keywords: ['supercell', 'lattice', 'transform', 'matrix', 'unit cell', 'repeat'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/cellInfo.md',
    available() { return !!fileBrowser.selectedStructure; },
    buildContent(body) {
      addLatticeAndSupercellPanel(body.id);
      adoptStaticRows(body, CELL_ROWS);
    },
    onDestroyContent() {
      stashStaticRows(CELL_ROWS);
      removeLatticeAndSupercellPanel();
    },
    defaults: { dock: 'left', order: 80, collapsed: true },
  });

  registerPanel({
    id: 'symmetry',
    title: 'Symmetry',
    store: { category: 'Structure', blurb: 'Space-group detection and symmetrisation, running in your browser (Moyo).' },
    keywords: ['space group', 'spglib', 'moyo', 'primitive', 'conventional', 'symmetrize', 'symmetrise', 'wyckoff',
      'symmetry elements', 'mirror plane', 'glide plane', 'rotation axis', 'screw axis', 'inversion centre',
      'graphical symbols of symmetry elements', 'symmetry symbols', 'full symbol', 'symmetry direction',
      'space-group diagram', 'view down an axis'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/symmetryInfo.md',
    available() { return !!fileBrowser.selectedStructure; },
    // async builder: fills the body once the Moyo WASM module is ready.
    buildContent(body) { addMoyoPanel(body.id); },
    defaults: { dock: 'left', order: 85, collapsed: true },
  });

  registerPanel({
    id: 'focusRegions',
    title: 'Focus Regions',
    store: { category: 'Display', blurb: 'Make one atom, molecule or defect stand out in a large structure.' },
    keywords: ['defect', 'molecule', 'highlight', 'focus', 'region', 'selection'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/focusRegionsInfo.md',
    available() { return !!fileBrowser.selectedStructure; },
    buildContent(body) { addFocusRegionsPanel(body.id); },
    onDestroyContent() { removeFocusRegionsPanel(); },
    defaults: { dock: 'left', order: 87, collapsed: true },
  });

  registerPanel({
    id: 'polyhedra',
    title: 'Polyhedra',
    store: { category: 'Display', blurb: 'Coordination polyhedra, their colours, and the polyhedra analysis windows.' },
    keywords: ['octahedra', 'tetrahedra', 'coordination', 'polyhedron'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/polyhedraInfo.md',
    available() { return !!fileBrowser.selectedStructure && general.showPolyhedra !== false; },
    buildContent(body) { addPolyhedraPanel(body.id); },
    // The polyhedra analysis windows (Type/Inspector/Connectivity —
    // AnalysisPanels/*.js) are deliberately NOT torn down here: they are
    // independent windows kept live across structure switches by
    // polyhedraAnalysisHub's re-analysis fan-out.
    onDestroyContent() { removePolyhedraPanel(); },
    defaults: { dock: 'left', order: 90, collapsed: true },
  });

  registerPanel({
    id: 'visual',
    title: 'Visual',
    store: { category: 'Display', essential: true, blurb: 'Atom and bond sizes, unit cell and axes, background, rendering style, colours and camera.' },
    keywords: ['size', 'radius', 'background', 'render', 'ray tracing', 'path tracing', 'colour', 'color', 'camera', 'perspective', 'shading'],
    lifecycle: 'persistent',
    hiddenUntilStructure: true,
    infoMd: './data/visualInfo.md',
    buildContent(body) {
      // All appearance settings in one window, grouped by concern (Sizes /
      // Scene / Rendering+Colors / Camera), each in its own bordered
      // .panel-section box so the stacked sections read as distinct groups
      // rather than one long flat list. The feature-specific controls stay
      // in their feature windows.
      const sizesSection = makePanelSection('Sizes');
      body.appendChild(sizesSection);
      adoptStaticRows(sizesSection, ['atomSize', 'bondWidth'], false);
      // Polyhedra edge thickness belongs with the other size controls: since
      // the fat-lines change it applies in every render style, not only to
      // the cel hull-outline substitute it was introduced as.
      sizesSection.lastElementChild.appendChild(makePolyEdgeSliderRow());

      // Scene furniture: unit cell, cell axes (each show-toggle sharing a row
      // with its width slider) and the background picker.
      const sceneSection = makePanelSection('Scene');
      body.appendChild(sceneSection);
      const sceneGroup = document.createElement('div');
      sceneGroup.className = 'toggle_group';
      sceneGroup.appendChild(makeAdoptedPairRow('showLattice', 'latticeWidth'));
      sceneGroup.appendChild(makeAdoptedPairRow('showAxes', 'axesWidth'));
      // Background: toggle for the on-canvas picker dot, plus an in-panel
      // swatch opening the same picker (outside the toggle's label, so
      // clicking the swatch doesn't flip the checkbox).
      const bgRow = document.createElement('div');
      bgRow.className = 'control-row-pair';
      const bgToggle = makeToggleRow('backgroundDotToggle', 'Background picker on canvas',
        !!getPanelPref('backgroundDot'), (on) => {
          setPanelPref('backgroundDot', on);
          setBackgroundDotVisible(on);
        });
      bgToggle.classList.add('control-row-grow');
      bgRow.appendChild(bgToggle);
      bgRow.appendChild(createBackgroundSwatch());
      sceneGroup.appendChild(bgRow);
      // Restore the names under the Measure toolbar's icon-only buttons for
      // anyone who'd rather read them than lean on the tooltips.
      sceneGroup.appendChild(makeToggleRow('measureToolLabelsToggle', 'Measurement tool labels',
        !!getPanelPref('measureToolLabels'), (on) => {
          setPanelPref('measureToolLabels', on);
          document.getElementById('measurementTools')?.classList.toggle('show-tool-labels', on);
        }));
      // Fold the Measure/View toolbars to round icons at any size — the mobile
      // fold made available on demand. Never triggers the phone bottom-sheet.
      sceneGroup.appendChild(makeToggleRow('forceCompactIconsToggle', 'Icon-only toolbars',
        !!getPanelPref('forceCompactIcons'), (on) => setForcedIconMode(on)));
      sceneSection.appendChild(sceneGroup);

      // Rendering and Colors share one box: addColorPanel appends its own
      // internal 'Colors' sub-heading right after the rendering rows, into
      // this same section, rather than getting a second frame of its own.
      const renderingSection = makePanelSection('Rendering', 'visualRenderingSection');
      body.appendChild(renderingSection);
      addColorPanel(renderingSection.id);

      const cameraSection = makePanelSection('Camera', 'visualCameraSection');
      body.appendChild(cameraSection);
      addCameraPanel(cameraSection.id);
    },
    defaults: { dock: 'left', order: 5, collapsed: true },
  });

  // ---- controls + plots window pairs (Lattice Analysis, EOS, Energy Landscape) --
  //
  // Each feature is TWO ordinary windows: a controls window in the main dock
  // (like any feature window) and a plots window that DEFAULTS to the wide
  // side dock (ui/panels/SideDock.js) and starts closed. The plots window
  // is never opened by hand — the feature opens it when there is something
  // to show (EOSPanel.js on dataset load/re-fit, LandscapePanel.js when a
  // landscape JSON loads) — and, like any window, it can be dragged out to
  // float or into the main dock. Plots windows are 'persistent' +
  // closeMode:'hide': their content (fit data / loaded JSON) is independent
  // of the selected structure and survives both structure switches and
  // close/reopen; the build is simply deferred to first open.

  // Lattice Analysis: cell parameters (a, b, c, α, β, γ) of every frame of
  // the selected trajectory, plotted against the frame number or a custom
  // x axis. Same controls-plus-plots shape as EOS, but trajectory-bound like
  // the Trajectory player: both windows are available only while the
  // selected row has 2+ frames, so the plots window closes out of the side
  // dock on a single-frame structure and comes back with the next trajectory.
  // The controls window rebuilds on a structure switch (it follows the
  // selection) and opens the plots window whenever it has something to show.
  registerPanel({
    id: 'latticeAnalysis',
    title: 'Lattice Analysis',
    store: { category: 'Analysis', blurb: 'Plot a, b, c, α, β, γ across a trajectory or a series of files.', suggest: () => latticeAnalysisAvailable() },
    keywords: ['cell parameters', 'lattice parameters', 'angles', 'plot'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/latticeAnalysisInfo.md',
    available() { return latticeAnalysisAvailable(); },
    buildContent(body) { addLatticeAnalysisPanel(body.id); },
    onDestroyContent() { removeLatticeAnalysisPanel(); },
    defaults: { dock: 'left', order: 91, collapsed: true },
  });

  registerPanel({
    id: 'latticePlots',
    title: 'Lattice Plots',
    lifecycle: 'persistent',
    closable: true,
    closeMode: 'hide',
    infoMd: './data/latticeAnalysisInfo.md',
    available() { return latticeAnalysisAvailable(); },
    buildContent(body) { addLatticePlotsPanel(body.id); },
    onDestroyContent() { removeLatticePlotsPanel(); },
    defaults: { dock: 'right', closed: true, order: 91 },
  });

  registerPanel({
    id: 'eos',
    title: 'EOS Fitting',
    store: { category: 'Analysis', blurb: 'Fit an equation of state to loaded relaxations, a trajectory or energy–volume data.' },
    keywords: ['equation of state', 'birch', 'murnaghan', 'vinet', 'bulk modulus', 'volume', 'pressure', 'fit', 'relaxations', 'checked structures'],
    lifecycle: 'rebuild',
    hiddenUntilStructure: true,
    infoMd: './data/eosInfo.md',
    available() { return true; },
    buildContent(body) { addEOSPanel(body.id); },
    onDestroyContent() { removeEOSPanel(); },
    // Opened on a row with a saved EOS: its fit shows (EOSPanel.js).
    onExpand() { eosWindowOpened(); },
    defaults: { dock: 'left', order: 92, collapsed: true },
  });

  registerPanel({
    id: 'eosPlots',
    title: 'EOS Fit',
    lifecycle: 'persistent',
    closable: true,
    closeMode: 'hide',
    infoMd: './data/eosInfo.md',
    available() { return true; },
    buildContent(body) { addEOSPlotsPanel(body.id); },
    onDestroyContent() { removeEOSPlotsPanel(); },
    defaults: { dock: 'right', closed: true, order: 92 },
  });

  registerPanel({
    id: 'splitDemo',
    title: 'Side Dock Demo',
    lifecycle: 'persistent',
    closable: true,
    closeMode: 'hide',
    infoMd: './data/splitDemoInfo.md',
    available() { return true; },
    buildContent(body) { addDummySplitPanel(body.id); },
    onDestroyContent() { removeDummySplitPanel(); },
    // Minimal reference example of a side-dock-by-default window (open it
    // from the console/tests via openPanel('splitDemo')).
    defaults: { dock: 'right', closed: true, order: 93 },
  });

  registerPanel({
    id: 'landscape',
    title: 'Energy Landscape',
    store: { category: 'Analysis', blurb: 'Explore an energy landscape built from a set of related structures.' },
    keywords: ['energy surface', 'heatmap', 'scan', 'landscape'],
    lifecycle: 'persistent',
    infoMd: './data/landscapeInfo.md',
    available() { return true; },
    buildContent(body) { addLandscapePanel(body.id); },
    onDestroyContent() { removeLandscapePanel(); },
    defaults: { dock: 'left', order: 94, collapsed: true },
  });

  registerPanel({
    id: 'landscapePlots',
    title: 'Landscape Plots',
    lifecycle: 'persistent',
    closable: true,
    closeMode: 'hide',
    infoMd: './data/landscapeInfo.md',
    available() { return true; },
    buildContent(body) { addLandscapePlotsPanel(body.id); },
    onDestroyContent() { removeLandscapePlotsPanel(); },
    defaults: { dock: 'right', closed: true, order: 94 },
  });

  // Phonons: controls window (load phonopy output, pick/animate a mode, run a
  // mode map) + plots window (band structure / DOS, mode-map curve). Same
  // controls-plus-plots shape as EOS; the plots window opens when a phonopy
  // file loads (phonon/phononSession.js -> PhononPanel's open hook).
  registerPanel({
    id: 'phonon',
    title: 'Phonons',
    store: { category: 'Analysis', blurb: 'Phonopy band structures and DOS; animate modes on the atoms.', suggest: () => phononAvailable() },
    keywords: ['phonopy', 'band structure', 'dos', 'modes', 'vibration', 'frequencies'],
    lifecycle: 'persistent',
    infoMd: './data/phononInfo.md',
    // Both windows follow the selected row: they are available only while it
    // (or a row derived from it) carries phonopy data, so the plots window
    // closes out of the side dock on another structure and comes back with it.
    available() { return phononAvailable(); },
    buildContent(body) { addPhononPanel(body.id); },
    onDestroyContent() { removePhononPanel(); },
    defaults: { dock: 'left', order: 95, collapsed: true },
  });

  registerPanel({
    id: 'phononPlots',
    title: 'Phonon Plots',
    lifecycle: 'persistent',
    closable: true,
    closeMode: 'hide',
    infoMd: './data/phononInfo.md',
    available() { return phononAvailable(); },
    buildContent(body) { addPhononPlotsPanel(body.id); },
    onDestroyContent() { removePhononPlotsPanel(); },
    defaults: { dock: 'right', closed: true, order: 95 },
  });

  // Showroom: presentation videos (360° turntable, free recording). A small
  // floating window that starts closed; Download ▸ Video… and the search
  // open it (ui/ShowroomPanel.js openShowroom).
  registerPanel({
    id: SHOWROOM_PANEL_ID,
    title: 'Showroom',
    keywords: ['video', 'movie', 'mp4', 'webm', 'rotate', 'turntable', 'spin', 'presentation', 'showroom',
      'record', 'screen recording', 'animation'],
    lifecycle: 'persistent',
    closable: true,
    closeMode: 'hide',
    infoMd: './data/showroomInfo.md',
    buildContent(body) { buildShowroomPanel(body); },
    onClosed() { onShowroomClosed(); },
    defaults: { dock: false, closed: true, collapsed: false, barCollapsed: false, anchor: { right: 20, top: 150 } },
  });

  registerPanel({
    id: 'customSettings',
    title: 'Custom User Settings',
    store: { category: 'Customisation', blurb: 'Your own element colours, radii and bond lengths, from a file or the periodic table.' },
    keywords: ['colors', 'colours', 'radii', 'json', 'periodic table', 'element', 'shortcuts', 'keyboard'],
    lifecycle: 'persistent',
    infoMd: './data/customUserSettingsInfo.md',
    buildContent(body) { buildCustomUserSettingsPanel(body); },
    defaults: { docked: true, order: 96, collapsed: true },
  });

  registerPanel({
    id: 'settings',
    title: 'Settings',
    keywords: ['preferences', 'reset ui', 'font size', 'gpu memory', 'clear data', 'drag', 'keep structures', 'storage', 'reload'],
    lifecycle: 'persistent',
    hiddenUntilStructure: true,
    infoMd: './data/storageInfo.md',
    buildContent(body) {
      // Storage/share-URL options, then window drag behavior. Visual
      // settings live in the Visual window.
      // The None/Minimal/All-Settings storage-granularity toggle
      // (#StorageOptionSwitch in index.html) is hidden for now — it has no
      // wiring. Left in the DOM, just not adopted here, so it can return later.
      // Window drag behavior: dragging across the dock boundary docks/undocks.
      // How measurements are drawn (label size, atom highlight marker, accent
      // colours) — see ui/MeasurementSettingsPanel.js.
      buildMeasurementSettings(body);
      // The size of the atom labels (the Structure window's Aₓ switch).
      buildAtomLabelSettings(body);
      body.appendChild(makeSectionHeadline('Windows'));
      const dragGroup = document.createElement('div');
      dragGroup.className = 'toggle_group';
      dragGroup.appendChild(makeToggleRow('dragIntoDockToggle', 'Drag into dock',
        !!getPanelPref('dragIntoDock'), (on) => setPanelPref('dragIntoDock', on)));
      dragGroup.appendChild(makeToggleRow('dragOutOfDockToggle', 'Drag out of dock',
        !!getPanelPref('dragOutOfDock'), (on) => setPanelPref('dragOutOfDock', on)));
      dragGroup.appendChild(makeToggleRow('dragByHandleToggle', 'Only drag windows by handle',
        !!getPanelPref('dragByHandleOnly'), (on) => setPanelPref('dragByHandleOnly', on)));
      // Collapsed-bar drag handles: ON restores the early short-centered
      // strip (thin 2px, 64px, always visible — styles/panelWindow.css);
      // OFF keeps the current thicker hover-revealed handle.
      dragGroup.appendChild(makeToggleRow('smallDragHandlesToggle', 'Always show small drag handles',
        !!getPanelPref('smallDragHandles'), (on) => {
          setPanelPref('smallDragHandles', on);
          document.body.classList.toggle('cv-small-drag-handles', on);
        }));
      body.appendChild(dragGroup);
      // Warnings: the ray/path-tracing performance modal (shown on every
      // raster -> tracer switch unless suppressed). Unchecking re-enables it.
      body.appendChild(makeSectionHeadline('Warnings'));
      const warnGroup = document.createElement('div');
      warnGroup.className = 'toggle_group';
      warnGroup.appendChild(makeToggleRow('disableRaytraceWarningToggle',
        'Disable raytracing warning', !!getPanelPref('hideRaytraceWarning'),
        (on) => setPanelPref('hideRaytraceWarning', on)));
      // Cmd/Ctrl+R, F5 and leaving the page while structures are loaded
      // (ui/LeaveGuard.js).
      warnGroup.appendChild(makeToggleRow('disableLeaveWarningToggle',
        'Disable reload warning', !!getPanelPref('hideLeaveWarning'),
        (on) => setPanelPref('hideLeaveWarning', on)));
      // The machine-learned potentials' accuracy caveat in the Atomistic,
      // EOS, Order Structure and phonon windows, folded to a small ⚠ (its own
      // Collapse button and ⚠ set the same preference). NEP's high-pressure
      // warning always shows in full.
      const caveatRow = makeToggleRow('collapsePotentialCaveatToggle',
        'Collapse potential accuracy warning', isPotentialCaveatCollapsed(),
        (on) => setPotentialCaveatCollapsed(on));
      warnGroup.appendChild(caveatRow);
      // The notice's own buttons change the same preference while this
      // window stays built: keep the switch in step.
      const caveatInput = /** @type {HTMLInputElement|null} */ (caveatRow.querySelector('input'));
      if (caveatInput) onPotentialChange(() => { caveatInput.checked = isPotentialCaveatCollapsed(); });
      body.appendChild(warnGroup);
      // Storage: keep the loaded structures across reloads (opt-in,
      // ui/KeepStructures.js), with what is kept and how much. Experimental
      // for now: only with ?experimental on the address.
      if (isExperimentalMode()) buildKeepStructuresSettings(body);
      // Graphics: GPU memory the PNG export may allocate for its render
      // surface (render/ImageExportModule.js reads it live). WebGL cannot
      // query real GPU memory, so this is the user's promise about their
      // hardware: raising it lets big-GPU machines render larger/sharper
      // exports in one pass; the default is safe for integrated GPUs.
      body.appendChild(makeSectionHeadline('Graphics'));
      const gmRow = document.createElement('label');
      gmRow.className = 'toggle_row toggle_container cv-pref-slider-row';
      const gmText = document.createElement('span');
      gmText.className = 'toggle_text';
      gmText.textContent = 'Allocated GPU memory';
      const gmSlider = document.createElement('input');
      gmSlider.type = 'range';
      gmSlider.id = 'exportGpuMemorySlider';
      gmSlider.min = '0.25';
      gmSlider.max = '8';
      gmSlider.step = '0.25';
      gmSlider.value = String(getPanelPref('exportGpuMemoryGiB') || 1);
      const gmVal = document.createElement('span');
      gmVal.className = 'toggle_text cv-pref-slider-value';
      gmVal.textContent = `${gmSlider.value} GiB`;
      gmSlider.addEventListener('input', () => {
        setPanelPref('exportGpuMemoryGiB', parseFloat(gmSlider.value));
        gmVal.textContent = `${gmSlider.value} GiB`;
      });
      gmRow.appendChild(gmText);
      gmRow.appendChild(gmSlider);
      gmRow.appendChild(gmVal);
      body.appendChild(gmRow);
      // Memory: how much a loaded trajectory's frames may take. Above it a
      // load asks what to load (ui/TrajectoryMemoryLimit.js), whose "raise
      // the limit" answer moves this slider too.
      body.appendChild(makeSectionHeadline('Memory'));
      const tmRow = document.createElement('label');
      tmRow.className = 'toggle_row toggle_container cv-pref-slider-row';
      tmRow.title = 'A trajectory whose frames would take more memory asks what to load: every n-th frame, the first frames, or everything';
      const tmText = document.createElement('span');
      tmText.className = 'toggle_text';
      tmText.textContent = 'Trajectory memory';
      const tmSlider = document.createElement('input');
      tmSlider.type = 'range';
      tmSlider.id = 'trajectoryMemorySlider';
      tmSlider.min = String(TRAJECTORY_MEMORY_MIN_GIB);
      tmSlider.max = String(TRAJECTORY_MEMORY_MAX_GIB);
      tmSlider.step = String(TRAJECTORY_MEMORY_STEP_GIB);
      tmSlider.value = String(trajectoryMemoryGiB());
      const tmVal = document.createElement('span');
      tmVal.className = 'toggle_text cv-pref-slider-value';
      tmVal.textContent = `${tmSlider.value} GiB`;
      tmSlider.addEventListener('input', () => {
        setPanelPref('trajectoryMemoryGiB', parseFloat(tmSlider.value));
        tmVal.textContent = `${tmSlider.value} GiB`;
      });
      const onLimitRaised = () => {
        if (!tmSlider.isConnected) { document.removeEventListener('crysviz:trajectory-memory-changed', onLimitRaised); return; }
        tmSlider.value = String(trajectoryMemoryGiB());
        tmVal.textContent = `${tmSlider.value} GiB`;
      };
      document.addEventListener('crysviz:trajectory-memory-changed', onLimitRaised);
      tmRow.appendChild(tmText);
      tmRow.appendChild(tmSlider);
      tmRow.appendChild(tmVal);
      body.appendChild(tmRow);
      // Overall font scale: multiplies the window fonts (title bars, headlines,
      // labels) live via --cv-font-scale; persisted across sessions.
      body.appendChild(makeSectionHeadline('Text'));
      const fsRow = document.createElement('label');
      fsRow.className = 'toggle_row toggle_container cv-pref-slider-row';
      const fsText = document.createElement('span');
      fsText.className = 'toggle_text';
      fsText.textContent = 'Overall font scale';
      const fsSlider = document.createElement('input');
      fsSlider.type = 'range';
      fsSlider.id = 'fontScaleSlider';
      fsSlider.min = String(FONT_SCALE_MIN);
      fsSlider.max = String(FONT_SCALE_MAX);
      fsSlider.step = '0.05';
      fsSlider.value = String(getFontScale());
      fsSlider.addEventListener('input', () => setFontScale(parseFloat(fsSlider.value)));
      fsRow.appendChild(fsText);
      fsRow.appendChild(fsSlider);
      body.appendChild(fsRow);
      // Its own headline: the search files a control under the headline above
      // it (ui/search/controlHarvest.js), and under "Text" Reset UI and Clear
      // local data read as text settings.
      body.appendChild(makeSectionHeadline('Reset'));
      // Restore every window to its default placement.
      const resetRow = document.createElement('div');
      resetRow.className = 'cv-pref-btn-row';
      const resetBtn = document.createElement('button');
      resetBtn.id = 'resetUiButton';
      resetBtn.type = 'button';
      resetBtn.className = 'reset-btn';
      resetBtn.textContent = 'Reset UI';
      resetBtn.addEventListener('click', () => resetAllPanels());
      resetRow.appendChild(resetBtn);
      // Wipe every localStorage key the app uses (layout, prefs, theme, the
      // per-structure preferences, export prefs, font scale). No reload —
      // changes take effect next load. state/structurePrefs.js clearLocalData
      // also cancels the pending debounced saves so nothing is written back.
      const clearBtn = document.createElement('button');
      clearBtn.id = 'clearLocalDataButton';
      clearBtn.type = 'button';
      clearBtn.className = 'reset-btn reset-btn-danger';
      clearBtn.textContent = 'Clear local data';
      clearBtn.addEventListener('click', () => {
        if (confirm('Clear all saved local data?')) clearLocalData();
      });
      resetRow.appendChild(clearBtn);
      body.appendChild(resetRow);
    },
    // The very last window in the dock.
    defaults: { dock: 'left', order: 100, collapsed: true },
  });
}
